import {
  registerBlueprintDiagnostics,
  type BlueprintChannelStatus,
} from "../../lib/diagnosticsRegistry.ts";
import type { Member } from "../../domain/types";
import {
  createSupabaseBlueprintChannel,
  type BlueprintChannelCallbacks,
  type BlueprintChannelHandle,
  type BlueprintSyncSignal,
} from "./blueprintChannel.ts";
import {
  BLUEPRINT_ERROR_CODES,
  formatBlueprintError,
  type BlueprintFloorBodyPayload,
  type BlueprintFloorSnapshot,
  type BlueprintRadarPing,
  type BlueprintRepository,
  type BlueprintStoreSnapshot,
  type BlueprintToken,
  type BlueprintTokenDragPreview,
  type SaveBlueprintFloorMetaInput,
  type SaveBlueprintMapInput,
  type SaveBlueprintTokenInput,
} from "./types.ts";

const MAX_UNDO_STEPS = 40;
const FLOOR_REFRESH_THROTTLE_MS = 250;
const DRAG_GRACE_MS = 1500;
const PING_TTL_MS = 2600;
const MAX_ACTIVE_PINGS = 8;

export interface BlueprintStoreActor {
  id: string;
  name: string;
  role: Member["role"];
}

export interface CreateBlueprintStoreOptions {
  campaignId: string;
  repository: BlueprintRepository;
  actor: BlueprintStoreActor;
  demo?: boolean;
  channelFactory?: (
    campaignId: string,
    callbacks: BlueprintChannelCallbacks,
  ) => BlueprintChannelHandle;
  registerDiagnostics?: boolean;
  now?: () => number;
}

function cloneBody(body: BlueprintFloorBodyPayload): BlueprintFloorBodyPayload {
  return {
    walkableBitsB64: body.walkableBitsB64,
    revealedBitsB64: body.revealedBitsB64,
    doors: body.doors.map((d) => ({ ...d })),
    stamps: body.stamps.map((s) => ({ ...s })),
    labels: body.labels.map((l) => ({ ...l })),
  };
}

function extractBody(floor: BlueprintFloorSnapshot): BlueprintFloorBodyPayload {
  return cloneBody({
    walkableBitsB64: floor.walkableBitsB64,
    revealedBitsB64: floor.revealedBitsB64,
    doors: floor.doors,
    stamps: floor.stamps,
    labels: floor.labels,
  });
}

function initialSnapshot(): BlueprintStoreSnapshot {
  return {
    catalogRev: 0,
    floorRev: 0,
    maps: [],
    floorHeaders: [],
    activeMapId: null,
    activeFloorId: null,
    floor: null,
    loadingCatalog: false,
    loadingFloor: false,
    saving: false,
    pendingWriteCount: 0,
    canUndo: false,
    canRedo: false,
    previewAsPlayer: false,
    channelStatus: "IDLE",
    migrationMissing: false,
    error: "",
    notice: "",
    dragPreviews: {},
    pings: [],
  };
}

export function createBlueprintStore(options: CreateBlueprintStoreOptions) {
  const {
    campaignId,
    repository,
    demo = false,
    channelFactory,
    registerDiagnostics = true,
    now = () => Date.now(),
  } = options;
  let actor = { ...options.actor };
  let state: BlueprintStoreSnapshot = initialSnapshot();
  const listeners = new Set<() => void>();

  // GM 40-step structure undo/redo stack (floor-scoped, never touches tokens)
  let undoStack: BlueprintFloorBodyPayload[] = [];
  let redoStack: BlueprintFloorBodyPayload[] = [];

  // Single-flight serial + latest-dirty coalescing write queue
  let inFlightBodyWrite = false;
  let pendingDirtyWrite: {
    floorId: string;
    body: BlueprintFloorBodyPayload;
  } | null = null;
  let pendingWriteWaiters: Array<{
    resolve: () => void;
    reject: (err: unknown) => void;
  }> = [];

  // Trailing-edge floor refresh throttle (250 ms)
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let refreshScheduledFloorId: string | null = null;

  // Expiry cleanup timer for drag previews & pings
  let expiryTimer: ReturnType<typeof setTimeout> | null = null;

  // Realtime channel / local storage sync
  let channel: BlueprintChannelHandle | null = null;
  let unsubLocal: (() => void) | null = null;
  let disposed = false;
  let catalogTicket = 0;
  let floorTicket = 0;
  let localPingAt = 0;

  const emit = (patch: Partial<BlueprintStoreSnapshot>) => {
    if (disposed) return;
    state = {
      ...state,
      ...patch,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      pendingWriteCount:
        (inFlightBodyWrite ? 1 : 0) + (pendingDirtyWrite ? 1 : 0),
    };
    listeners.forEach((fn) => fn());
  };

  const isMigrationError = (cause: unknown): boolean => {
    const err = cause as { code?: string; message?: string } | null;
    return (
      err?.code === BLUEPRINT_ERROR_CODES.MIGRATION_REQUIRED ||
      /MIGRATION_REQUIRED|PGRST202/.test(String(err?.message ?? cause ?? ""))
    );
  };

  const clearUndoRedo = () => {
    undoStack = [];
    redoStack = [];
  };

  const scheduleExpirySweep = () => {
    if (expiryTimer !== null) {
      clearTimeout(expiryTimer);
      expiryTimer = null;
    }
    if (disposed) return;
    const ts = now();
    let nextAt = Infinity;
    for (const preview of Object.values(state.dragPreviews)) {
      if (preview.expiresAt > ts) nextAt = Math.min(nextAt, preview.expiresAt);
    }
    for (const ping of state.pings) {
      if (ping.expiresAt > ts) nextAt = Math.min(nextAt, ping.expiresAt);
    }
    if (!Number.isFinite(nextAt)) return;
    expiryTimer = setTimeout(() => {
      expiryTimer = null;
      if (disposed) return;
      const cur = now();
      const nextPreviews: Record<string, BlueprintTokenDragPreview> = {};
      let previewsChanged = false;
      for (const [id, item] of Object.entries(state.dragPreviews)) {
        if (item.expiresAt > cur) nextPreviews[id] = item;
        else previewsChanged = true;
      }
      const nextPings = state.pings.filter((p) => p.expiresAt > cur);
      const pingsChanged = nextPings.length !== state.pings.length;
      if (previewsChanged || pingsChanged) {
        emit({ dragPreviews: nextPreviews, pings: nextPings });
      }
      scheduleExpirySweep();
    }, Math.max(40, nextAt - ts + 16));
  };

  const clearRefreshTimer = () => {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    refreshScheduledFloorId = null;
  };

  async function loadFloor(
    floorId: string,
    opts: { preserveUndo?: boolean; asPlayer?: boolean } = {},
  ): Promise<BlueprintFloorSnapshot | null> {
    if (disposed) return null;
    const ticket = ++floorTicket;
    const floorChanged = state.activeFloorId !== floorId;
    if (floorChanged && !opts.preserveUndo) {
      clearUndoRedo();
      pendingDirtyWrite = null;
    }
    const header = state.floorHeaders.find((f) => f.id === floorId);
    emit({
      activeFloorId: floorId,
      activeMapId: header?.mapId ?? state.activeMapId,
      loadingFloor: true,
      error: "",
    });
    const effectiveAsPlayer =
      actor.role === "gm"
        ? (opts.asPlayer ?? state.previewAsPlayer)
        : false;
    try {
      const snap = await repository.getFloor(floorId, effectiveAsPlayer);
      if (disposed || ticket !== floorTicket) return null;
      // Clear stale drag previews for tokens whose authoritative snapshot just arrived
      const nextPreviews = { ...state.dragPreviews };
      for (const token of snap.tokens) {
        const prev = nextPreviews[token.id];
        if (prev && prev.floorId === floorId) {
          delete nextPreviews[token.id];
        }
      }
      const nextHeaders = state.floorHeaders.some((h) => h.id === snap.header.id)
        ? state.floorHeaders.map((h) =>
            h.id === snap.header.id ? snap.header : h,
          )
        : [...state.floorHeaders, snap.header];
      emit({
        floor: snap,
        floorRev: Math.max(state.floorRev, snap.floorRev),
        floorHeaders: nextHeaders,
        activeMapId: snap.header.mapId,
        activeFloorId: snap.header.id,
        loadingFloor: false,
        migrationMissing: false,
        error: "",
        dragPreviews: nextPreviews,
      });
      return snap;
    } catch (cause) {
      if (disposed || ticket !== floorTicket) return null;
      const msg = String(cause instanceof Error ? cause.message : cause);
      if (/BLUEPRINT_LOCKED|BLUEPRINT_NOT_FOUND/.test(msg)) {
        clearUndoRedo();
        emit({
          floor: null,
          activeFloorId: null,
          loadingFloor: false,
          error: formatBlueprintError(cause),
        });
        return null;
      }
      emit({
        loadingFloor: false,
        migrationMissing: isMigrationError(cause),
        error: formatBlueprintError(cause),
      });
      return null;
    }
  }

  async function refreshCatalog(opts: { reloadActiveFloor?: boolean } = {}) {
    if (disposed) return;
    const ticket = ++catalogTicket;
    emit({ loadingCatalog: true, error: "" });
    try {
      const catalog = await repository.listCatalog();
      if (disposed || ticket !== catalogTicket) return;

      let nextMapId = state.activeMapId;
      if (!nextMapId || !catalog.maps.some((m) => m.id === nextMapId)) {
        nextMapId = catalog.maps[0]?.id ?? null;
      }
      let nextFloorId = state.activeFloorId;
      if (
        !nextFloorId ||
        !catalog.floorHeaders.some(
          (f) => f.id === nextFloorId && f.mapId === nextMapId,
        )
      ) {
        const firstInMap = catalog.floorHeaders.find(
          (f) => f.mapId === nextMapId,
        );
        nextFloorId = firstInMap?.id ?? catalog.floorHeaders[0]?.id ?? null;
        if (nextFloorId) {
          nextMapId =
            catalog.floorHeaders.find((f) => f.id === nextFloorId)?.mapId ??
            nextMapId;
        }
      }

      const floorRemovedOrChanged = nextFloorId !== state.activeFloorId;
      if (floorRemovedOrChanged) {
        clearUndoRedo();
        pendingDirtyWrite = null;
      }

      emit({
        catalogRev: catalog.catalogRev,
        maps: catalog.maps,
        floorHeaders: catalog.floorHeaders,
        activeMapId: nextMapId,
        activeFloorId: nextFloorId,
        floor: nextFloorId ? (floorRemovedOrChanged ? null : state.floor) : null,
        loadingCatalog: false,
        migrationMissing: false,
        error: "",
      });

      if (
        nextFloorId &&
        (floorRemovedOrChanged || !state.floor || opts.reloadActiveFloor)
      ) {
        await loadFloor(nextFloorId, { preserveUndo: !floorRemovedOrChanged });
      }
    } catch (cause) {
      if (disposed || ticket !== catalogTicket) return;
      emit({
        loadingCatalog: false,
        migrationMissing: isMigrationError(cause),
        error: formatBlueprintError(cause),
      });
    }
  }

  function scheduleThrottledFloorRefresh(floorId: string) {
    refreshScheduledFloorId = floorId;
    if (refreshTimer !== null) return;
    refreshTimer = setTimeout(() => {
      const targetId = refreshScheduledFloorId;
      refreshTimer = null;
      refreshScheduledFloorId = null;
      if (
        !disposed &&
        targetId &&
        targetId === state.activeFloorId &&
        !inFlightBodyWrite &&
        !pendingDirtyWrite
      ) {
        void loadFloor(targetId, { preserveUndo: true });
      }
    }, FLOOR_REFRESH_THROTTLE_MS);
  }

  function handleSyncSignal(signal: BlueprintSyncSignal) {
    if (disposed) return;
    if (signal.catalogRev > state.catalogRev) {
      void refreshCatalog({ reloadActiveFloor: true });
      return;
    }
    if (
      signal.floorRev > state.floorRev &&
      signal.updatedFloorId &&
      signal.updatedFloorId === state.activeFloorId
    ) {
      if (inFlightBodyWrite || pendingDirtyWrite) return;
      scheduleThrottledFloorRefresh(signal.updatedFloorId);
    }
  }

  function connectChannel() {
    if (disposed) return;
    if (demo) {
      emit({ channelStatus: "SUBSCRIBED" });
      if (!unsubLocal && repository.subscribeLocal) {
        unsubLocal = repository.subscribeLocal(() => {
          void refreshCatalog({ reloadActiveFloor: true });
        });
      }
      return;
    }
    if (channel) return;
    const factory = channelFactory ?? createSupabaseBlueprintChannel;
    channel = factory(campaignId, {
      onSyncSignal: handleSyncSignal,
      onTokenDrag(packet) {
        if (disposed) return;
        if (
          !state.floor ||
          packet.floorId !== state.floor.header.id ||
          !state.floor.tokens.some((t) => t.id === packet.tokenId)
        ) {
          return;
        }
        const existing = state.dragPreviews[packet.tokenId];
        if (
          existing &&
          existing.senderId === packet.senderId &&
          packet.seq < existing.seq
        ) {
          return;
        }
        const ts = now();
        emit({
          dragPreviews: {
            ...state.dragPreviews,
            [packet.tokenId]: {
              ...packet,
              expiresAt: ts + DRAG_GRACE_MS,
            },
          },
        });
        scheduleExpirySweep();
      },
      onRadarPing(packet) {
        if (disposed) return;
        if (!state.floor || packet.floorId !== state.floor.header.id) return;
        const ts = now();
        const ping: BlueprintRadarPing = {
          id: `${packet.senderId}:${packet.createdAt}:${Math.random().toString(36).slice(2, 6)}`,
          floorId: packet.floorId,
          x: packet.x,
          y: packet.y,
          senderId: packet.senderId,
          senderName: packet.senderName,
          createdAt: ts,
          expiresAt: ts + PING_TTL_MS,
        };
        const active = [...state.pings.filter((p) => p.expiresAt > ts), ping].slice(
          -MAX_ACTIVE_PINGS,
        );
        emit({ pings: active });
        scheduleExpirySweep();
      },
      onStatusChange(status: BlueprintChannelStatus) {
        if (!disposed) emit({ channelStatus: status });
      },
      onReconnect() {
        if (!disposed) {
          void refreshCatalog({ reloadActiveFloor: true });
        }
      },
    });
  }

  async function flushBodyQueue() {
    if (inFlightBodyWrite || !pendingDirtyWrite || disposed) return;
    inFlightBodyWrite = true;
    emit({ saving: true });

    while (pendingDirtyWrite && !disposed) {
      const batch = pendingDirtyWrite;
      pendingDirtyWrite = null;
      const waiters = pendingWriteWaiters;
      pendingWriteWaiters = [];
      emit({ saving: true });

      const currentFloor = state.floor;
      if (!currentFloor || currentFloor.header.id !== batch.floorId) {
        waiters.forEach((w) => w.resolve());
        continue;
      }
      const expectedRev = currentFloor.header.revision;
      try {
        const saved = await repository.saveFloorBody(
          batch.floorId,
          expectedRev,
          batch.body,
        );
        if (!disposed && state.floor?.header.id === batch.floorId) {
          const updatedHeader = {
            ...state.floor.header,
            revision: saved.revision,
          };
          emit({
            floorRev: Math.max(state.floorRev, saved.floorRev),
            floor: {
              ...state.floor,
              floorRev: saved.floorRev,
              header: updatedHeader,
            },
            floorHeaders: state.floorHeaders.map((h) =>
              h.id === batch.floorId ? updatedHeader : h,
            ),
            error: "",
          });
        }
        waiters.forEach((w) => w.resolve());
      } catch (cause) {
        const msg = String(cause instanceof Error ? cause.message : cause);
        pendingDirtyWrite = null;
        if (/BLUEPRINT_CONFLICT/.test(msg)) {
          clearUndoRedo();
          emit({
            notice: "检测到并发修改，已重新同步最新权威蓝图。",
            error: "",
          });
          await loadFloor(batch.floorId, { preserveUndo: false });
        } else {
          emit({
            migrationMissing: isMigrationError(cause),
            error: formatBlueprintError(cause),
          });
        }
        waiters.forEach((w) => w.resolve());
      }
    }

    inFlightBodyWrite = false;
    if (!disposed) emit({ saving: false });
  }

  function enqueueBodySave(
    floorId: string,
    body: BlueprintFloorBodyPayload,
  ): Promise<void> {
    pendingDirtyWrite = { floorId, body: cloneBody(body) };
    const promise = new Promise<void>((resolve, reject) => {
      pendingWriteWaiters.push({ resolve, reject });
    });
    emit({ saving: true });
    void flushBodyQueue();
    return promise;
  }

  function commitFloorBodyEdit(
    mutator: (current: BlueprintFloorBodyPayload) => BlueprintFloorBodyPayload | null,
  ): Promise<void> {
    if (actor.role !== "gm") {
      return Promise.reject(new Error("CAMPAIGN_ROLE_REQUIRED"));
    }
    if (state.previewAsPlayer) {
      return Promise.reject(new Error("PL 预览模式下禁止编辑，请先关闭预览。"));
    }
    const floor = state.floor;
    if (!floor) return Promise.resolve();
    const before = extractBody(floor);
    const next = mutator(cloneBody(before));
    if (!next) return Promise.resolve();

    undoStack = [...undoStack.slice(-(MAX_UNDO_STEPS - 1)), before];
    redoStack = [];

    emit({
      floor: {
        ...floor,
        ...cloneBody(next),
      },
      notice: "",
      error: "",
    });
    return enqueueBodySave(floor.header.id, next);
  }

  function undo(): Promise<void> {
    if (actor.role !== "gm" || state.previewAsPlayer || !state.floor) {
      return Promise.resolve();
    }
    const prev = undoStack.pop();
    if (!prev) return Promise.resolve();
    const current = extractBody(state.floor);
    redoStack.push(current);
    emit({
      floor: { ...state.floor, ...cloneBody(prev) },
      notice: "",
      error: "",
    });
    return enqueueBodySave(state.floor.header.id, prev);
  }

  function redo(): Promise<void> {
    if (actor.role !== "gm" || state.previewAsPlayer || !state.floor) {
      return Promise.resolve();
    }
    const next = redoStack.pop();
    if (!next) return Promise.resolve();
    const current = extractBody(state.floor);
    undoStack.push(current);
    emit({
      floor: { ...state.floor, ...cloneBody(next) },
      notice: "",
      error: "",
    });
    return enqueueBodySave(state.floor.header.id, next);
  }

  if (registerDiagnostics) {
    registerBlueprintDiagnostics(() => ({
      mapId: state.activeMapId,
      floorId: state.activeFloorId,
      revision: state.floor?.header.revision ?? null,
      channelStatus: state.channelStatus,
      pendingWriteCount: state.pendingWriteCount,
    }));
  }

  return {
    getSnapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },

    async open() {
      connectChannel();
      await refreshCatalog();
    },

    updateActor(nextActor: BlueprintStoreActor) {
      const roleChanged = nextActor.role !== actor.role;
      actor = { ...nextActor };
      if (roleChanged) {
        // Never retain GM private floor/token memory across role downgrade
        this.reset();
      }
    },

    refreshCatalog,
    loadFloor,

    async selectMap(mapId: string) {
      const floors = state.floorHeaders.filter((f) => f.mapId === mapId);
      const firstFloor = floors[0]?.id ?? null;
      clearUndoRedo();
      pendingDirtyWrite = null;
      emit({ activeMapId: mapId, activeFloorId: firstFloor, floor: null });
      if (firstFloor) {
        await loadFloor(firstFloor);
      }
    },

    async selectFloor(floorId: string) {
      await loadFloor(floorId);
    },

    selectFloorByCode(code: string): { ok: boolean; message: string } {
      const normalized = code.trim().toUpperCase();
      if (!normalized) {
        return { ok: false, message: "请指定楼层编号，例如 map B1" };
      }
      const inActiveMap = state.floorHeaders.filter(
        (f) => !state.activeMapId || f.mapId === state.activeMapId,
      );
      const hit =
        inActiveMap.find((f) => f.code.toUpperCase() === normalized) ??
        state.floorHeaders.find((f) => f.code.toUpperCase() === normalized);
      if (!hit) {
        const available = state.floorHeaders.map((f) => f.code).join(", ");
        return {
          ok: false,
          message: available
            ? `未找到楼层 "${normalized}"（当前可用楼层：${available}）`
            : `未找到楼层 "${normalized}"（当前房间暂无可用蓝图楼层）`,
        };
      }
      void loadFloor(hit.id);
      return {
        ok: true,
        message: `CAD-MAP // 已切换至楼层 [${hit.code}] ${hit.title}`,
      };
    },

    async setPreviewAsPlayer(enabled: boolean) {
      if (actor.role !== "gm") return;
      emit({ previewAsPlayer: enabled, notice: "", error: "" });
      if (state.activeFloorId) {
        await loadFloor(state.activeFloorId, {
          preserveUndo: false,
          asPlayer: enabled,
        });
      }
    },

    commitFloorBodyEdit,
    undo,
    redo,

    async loadMapFloorSnapshots(mapId: string): Promise<BlueprintFloorSnapshot[]> {
      const effectiveAsPlayer =
        actor.role === "gm" ? state.previewAsPlayer : true;
      const headers = state.floorHeaders
        .filter((h) => h.mapId === mapId && (!effectiveAsPlayer || h.isUnlocked))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const results: BlueprintFloorSnapshot[] = [];
      for (const header of headers) {
        if (state.floor && state.floor.header.id === header.id) {
          results.push(state.floor);
          continue;
        }
        try {
          const snap = await repository.getFloor(header.id, effectiveAsPlayer);
          results.push(snap);
        } catch {
          // Skip locked or inaccessible floors cleanly for PL / preview
        }
      }
      return results;
    },

    async applyMultiFloorBodies(
      specs: Array<{
        code: string;
        title: string;
        gridW: number;
        gridH: number;
        body: BlueprintFloorBodyPayload;
      }>,
    ): Promise<string | null> {
      if (actor.role !== "gm") throw new Error("CAMPAIGN_ROLE_REQUIRED");
      if (state.previewAsPlayer) {
        throw new Error("PL 预览模式下禁止生成，请先关闭预览。");
      }
      const mapId = state.activeMapId;
      if (!mapId) throw new Error("未选择目标蓝图。");

      let firstFloorId: string | null = null;
      const existingInMap = state.floorHeaders.filter((h) => h.mapId === mapId);
      const usedCodes = new Set(
        existingInMap.map((h) => h.code.toUpperCase()),
      );

      for (let i = 0; i < specs.length; i += 1) {
        const spec = specs[i]!;
        const match = existingInMap.find(
          (h) =>
            h.code.toUpperCase() === spec.code.toUpperCase() &&
            h.gridW === spec.gridW &&
            h.gridH === spec.gridH,
        );
        let targetHeader = match;
        if (!targetHeader) {
          let candidateCode = spec.code.toUpperCase();
          let suffix = 2;
          while (usedCodes.has(candidateCode)) {
            candidateCode = `${spec.code.toUpperCase()}-${suffix++}`;
          }
          usedCodes.add(candidateCode);
          const created = await repository.saveFloorMeta({
            mapId,
            code: candidateCode,
            title: spec.title,
            sortOrder: existingInMap.length + i,
            isUnlocked: false,
            gridW: spec.gridW,
            gridH: spec.gridH,
          });
          targetHeader = created.floorHeader;
        }
        const fresh = await repository.getFloor(targetHeader.id, false);
        await repository.saveFloorBody(
          targetHeader.id,
          fresh.header.revision,
          cloneBody(spec.body),
        );
        if (i === 0) firstFloorId = targetHeader.id;
      }

      await refreshCatalog({ reloadActiveFloor: false });
      if (firstFloorId) {
        await loadFloor(firstFloorId, { preserveUndo: false });
      }
      return firstFloorId;
    },

    async saveMap(input: SaveBlueprintMapInput) {
      if (actor.role !== "gm") throw new Error("CAMPAIGN_ROLE_REQUIRED");
      try {
        const res = await repository.saveMap(input);
        await refreshCatalog();
        if (!input.mapId) {
          emit({ activeMapId: res.map.id });
        }
        return res.map;
      } catch (cause) {
        emit({
          migrationMissing: isMigrationError(cause),
          error: formatBlueprintError(cause),
        });
        throw cause;
      }
    },

    async deleteMap(mapId: string) {
      if (actor.role !== "gm") throw new Error("CAMPAIGN_ROLE_REQUIRED");
      try {
        await repository.deleteMap(mapId);
        await refreshCatalog();
      } catch (cause) {
        emit({ error: formatBlueprintError(cause) });
        throw cause;
      }
    },

    async saveFloorMeta(input: SaveBlueprintFloorMetaInput) {
      if (actor.role !== "gm") throw new Error("CAMPAIGN_ROLE_REQUIRED");
      try {
        const res = await repository.saveFloorMeta(input);
        await refreshCatalog();
        if (!input.floorId) {
          await loadFloor(res.floorHeader.id);
        }
        return res.floorHeader;
      } catch (cause) {
        emit({
          migrationMissing: isMigrationError(cause),
          error: formatBlueprintError(cause),
        });
        throw cause;
      }
    },

    async deleteFloor(floorId: string) {
      if (actor.role !== "gm") throw new Error("CAMPAIGN_ROLE_REQUIRED");
      try {
        await repository.deleteFloor(floorId);
        await refreshCatalog();
      } catch (cause) {
        emit({ error: formatBlueprintError(cause) });
        throw cause;
      }
    },

    async saveToken(input: SaveBlueprintTokenInput): Promise<BlueprintToken> {
      if (actor.role !== "gm") throw new Error("CAMPAIGN_ROLE_REQUIRED");
      try {
        const res = await repository.saveToken(input);
        if (!disposed && state.floor?.header.id === input.floorId) {
          const exists = state.floor.tokens.some((t) => t.id === res.token.id);
          const nextTokens = exists
            ? state.floor.tokens.map((t) =>
                t.id === res.token.id ? res.token : t,
              )
            : [...state.floor.tokens, res.token];
          emit({
            floorRev: Math.max(state.floorRev, res.floorRev),
            floor: { ...state.floor, tokens: nextTokens },
            error: "",
          });
        }
        return res.token;
      } catch (cause) {
        emit({ error: formatBlueprintError(cause) });
        throw cause;
      }
    },

    async deleteToken(tokenId: string) {
      if (actor.role !== "gm") throw new Error("CAMPAIGN_ROLE_REQUIRED");
      try {
        const res = await repository.deleteToken(tokenId);
        if (!disposed && state.floor) {
          emit({
            floorRev: Math.max(state.floorRev, res.floorRev),
            floor: {
              ...state.floor,
              tokens: state.floor.tokens.filter((t) => t.id !== tokenId),
            },
            error: "",
          });
        }
      } catch (cause) {
        emit({ error: formatBlueprintError(cause) });
        throw cause;
      }
    },

    broadcastTokenDrag(tokenId: string, x: number, y: number) {
      if (actor.role === "observer" || !state.floor) return;
      const floor = state.floor;
      const map = state.maps.find((m) => m.id === floor.header.mapId);
      const token = floor.tokens.find((t) => t.id === tokenId);
      if (!token) return;
      // Update local preview immediately
      const ts = now();
      emit({
        dragPreviews: {
          ...state.dragPreviews,
          [tokenId]: {
            tokenId,
            floorId: floor.header.id,
            x,
            y,
            senderId: actor.id,
            seq: ts,
            expiresAt: ts + DRAG_GRACE_MS,
          },
        },
      });
      scheduleExpirySweep();
      // NEVER broadcast drag previews for locked maps/floors or hidden tokens!
      if (!map?.isUnlocked || !floor.header.isUnlocked || token.isHidden) {
        return;
      }
      channel?.sendTokenDrag({
        tokenId,
        floorId: floor.header.id,
        x,
        y,
        senderId: actor.id,
      });
    },

    async moveToken(tokenId: string, x: number, y: number) {
      if (actor.role === "observer" || !state.floor) {
        throw new Error(BLUEPRINT_ERROR_CODES.TOKEN_NOT_OWNED);
      }
      const floor = state.floor;
      const token = floor.tokens.find((t) => t.id === tokenId);
      if (!token) throw new Error(BLUEPRINT_ERROR_CODES.NOT_FOUND);
      if (actor.role !== "gm" && token.ownerUserId !== actor.id) {
        throw new Error(BLUEPRINT_ERROR_CODES.TOKEN_NOT_OWNED);
      }
      try {
        const res = await repository.moveToken(
          tokenId,
          x,
          y,
          token.revision,
        );
        if (!disposed && state.floor?.header.id === floor.header.id) {
          const nextPreviews = { ...state.dragPreviews };
          delete nextPreviews[tokenId];
          emit({
            floorRev: Math.max(state.floorRev, res.floorRev),
            floor: {
              ...state.floor,
              tokens: state.floor.tokens.map((t) =>
                t.id === tokenId ? res.token : t,
              ),
            },
            dragPreviews: nextPreviews,
            error: "",
          });
        }
        return res.token;
      } catch (cause) {
        const nextPreviews = { ...state.dragPreviews };
        delete nextPreviews[tokenId];
        emit({
          dragPreviews: nextPreviews,
          error: formatBlueprintError(cause),
        });
        const msg = String(cause instanceof Error ? cause.message : cause);
        if (/TOKEN_CONFLICT|BLUEPRINT_LOCKED|BLUEPRINT_INVALID_MOVE/.test(msg)) {
          await loadFloor(floor.header.id, { preserveUndo: true });
        }
        throw cause;
      }
    },

    sendRadarPing(x: number, y: number): boolean {
      if (actor.role === "observer" || !state.floor) return false;
      const ts = now();
      if (ts - localPingAt < 1000) return false;
      localPingAt = ts;
      const floorId = state.floor.header.id;
      const ping: BlueprintRadarPing = {
        id: `self:${ts}:${Math.random().toString(36).slice(2, 6)}`,
        floorId,
        x,
        y,
        senderId: actor.id,
        senderName: actor.name,
        createdAt: ts,
        expiresAt: ts + PING_TTL_MS,
      };
      const active = [...state.pings.filter((p) => p.expiresAt > ts), ping].slice(
        -MAX_ACTIVE_PINGS,
      );
      emit({ pings: active });
      scheduleExpirySweep();
      channel?.sendRadarPing({
        floorId,
        x,
        y,
        senderId: actor.id,
        senderName: actor.name,
        createdAt: ts,
      });
      return true;
    },

    clearMessages() {
      emit({ error: "", notice: "" });
    },

    getStatusSummary(): string {
      const mapTitle =
        state.maps.find((m) => m.id === state.activeMapId)?.title ?? "(无)";
      const floorCode = state.floor?.header.code ?? "(无)";
      const rev = state.floor?.header.revision ?? 0;
      return `CAD-MAP // MAP:${mapTitle} · FLOOR:${floorCode} · REV:${rev} · SYNC:${state.channelStatus} · QUEUE:${state.pendingWriteCount}`;
    },

    reset() {
      clearRefreshTimer();
      if (expiryTimer !== null) {
        clearTimeout(expiryTimer);
        expiryTimer = null;
      }
      clearUndoRedo();
      pendingDirtyWrite = null;
      pendingWriteWaiters.forEach((w) => w.resolve());
      pendingWriteWaiters = [];
      inFlightBodyWrite = false;
      if (channel) {
        channel.dispose();
        channel = null;
      }
      if (unsubLocal) {
        unsubLocal();
        unsubLocal = null;
      }
      state = initialSnapshot();
      listeners.forEach((fn) => fn());
    },

    dispose() {
      this.reset();
      disposed = true;
      if (registerDiagnostics) {
        registerBlueprintDiagnostics(null);
      }
      listeners.clear();
    },
  };
}

export type BlueprintStore = ReturnType<typeof createBlueprintStore>;
