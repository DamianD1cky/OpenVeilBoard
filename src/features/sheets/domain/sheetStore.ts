import { getSheetPluginCore } from "./pluginRegistry.ts";
import { registerSheetDeltaCoalescedRatioDiagnostics } from "../../../lib/diagnosticsRegistry.ts";
import type {
  CreateSheetInput,
  ModulePatchOp,
  PatchModuleResult,
  SheetConflictSnapshot,
  SheetCoreData,
  SheetDiagnosticsEvent,
  SheetEnvelope,
  SheetRealtimeStatus,
  SheetRepository,
  SheetRole,
  SheetRuleSystemId,
  SheetVisibility,
} from "./types.ts";

const MAX_STORE_EVENTS = 100;
const DEFAULT_DELTA_COALESCE_MS = 200;

export interface SheetStoreOptions {
  deltaCoalesceMs?: number;
}

export interface SheetStoreSnapshot {
  sheets: SheetEnvelope[];
  ruleSystem: SheetRuleSystemId;
  selectedSheetId: string | null;
  loading: boolean;
  error: string;
  realtimeStatus: SheetRealtimeStatus;
  unreadCount: number;
  conflictsBySheetId: Record<string, SheetConflictSnapshot>;
  coercionWarningsBySheetId: Record<string, string[]>;
  previewRole: SheetRole | null;
}

function sortSheets(sheets: SheetEnvelope[]): SheetEnvelope[] {
  const rank: Record<SheetEnvelope["kind"], number> = {
    crew: 0,
    pc: 1,
    npc: 2,
    danger: 3,
  };
  return [...sheets].sort(
    (left, right) =>
      rank[left.kind] - rank[right.kind] ||
      left.createdAt.localeCompare(right.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

function clampNumericValue(
  value: number,
  item: Record<string, unknown>,
): number {
  let next = value;
  if (typeof item.min === "number" && Number.isFinite(item.min)) {
    next = Math.max(item.min, next);
  }
  if (typeof item.max === "number" && Number.isFinite(item.max)) {
    next = Math.min(item.max, next);
  }
  return next;
}

function getModuleItemsRecord(
  sheet: SheetEnvelope,
  moduleKey: string,
): Record<string, Record<string, unknown>> {
  const mod = sheet.modules[moduleKey];
  if (!mod || typeof mod !== "object" || Array.isArray(mod)) return {};
  const items = (mod as Record<string, unknown>).items;
  if (!items || typeof items !== "object" || Array.isArray(items)) return {};
  return items as Record<string, Record<string, unknown>>;
}

function applyOptimisticModuleOps(
  sheet: SheetEnvelope,
  moduleKey: string,
  ops: ModulePatchOp[],
): SheetEnvelope {
  const currentMod =
    sheet.modules[moduleKey] &&
    typeof sheet.modules[moduleKey] === "object" &&
    !Array.isArray(sheet.modules[moduleKey])
      ? (sheet.modules[moduleKey] as Record<string, unknown>)
      : {};
  const currentItems =
    currentMod.items &&
    typeof currentMod.items === "object" &&
    !Array.isArray(currentMod.items)
      ? { ...(currentMod.items as Record<string, Record<string, unknown>>) }
      : {};
  for (const op of ops) {
    const existing = currentItems[op.itemId];
    if (op.op === "upsert_item") {
      const nextV =
        op.expectedItemVersion === null ? 1 : op.expectedItemVersion + 1;
      currentItems[op.itemId] = {
        ...(existing ?? {}),
        ...op.fields,
        v: nextV,
      };
    } else if (op.op === "remove_item") {
      delete currentItems[op.itemId];
    } else if (op.op === "delta_value" && existing && typeof existing.value === "number") {
      currentItems[op.itemId] = {
        ...existing,
        value: clampNumericValue(existing.value + op.delta, existing),
      };
    }
  }
  return {
    ...sheet,
    modules: {
      ...sheet.modules,
      [moduleKey]: {
        ...currentMod,
        items: currentItems,
      },
    },
  };
}

interface PatchWaiter {
  resolve: (result: PatchModuleResult) => void;
  reject: (error: unknown) => void;
}

interface InFlightItemMeta {
  delta: number;
  baseV: number;
  baseValue: number;
  reflectedInServer: boolean;
}

interface BarrierTask {
  ops: ModulePatchOp[];
  baseBumps: Map<string, number>;
  resolve: (result: PatchModuleResult) => void;
  reject: (error: unknown) => void;
}

interface ModuleWriteLane {
  key: string;
  sheetId: string;
  moduleKey: string;
  timer: ReturnType<typeof setTimeout> | null;
  queuedDeltaByItem: Map<string, number>;
  queuedWaiters: PatchWaiter[];
  inFlight: {
    items: Map<string, InFlightItemMeta>;
    waiters: PatchWaiter[];
  } | null;
  inFlightPromise: Promise<void> | null;
  barrierQueue: BarrierTask[];
  barrierRunning: boolean;
  committedDeltaBumps: Map<string, number>;
  flushRequested: boolean;
}

export function createSheetStore(
  repository: SheetRepository,
  options: SheetStoreOptions = {},
) {
  const deltaCoalesceMs = options.deltaCoalesceMs ?? DEFAULT_DELTA_COALESCE_MS;
  let state: SheetStoreSnapshot = {
    sheets: [],
    ruleSystem: "generic",
    selectedSheetId: null,
    loading: true,
    error: "",
    realtimeStatus: "idle",
    unreadCount: 0,
    conflictsBySheetId: {},
    coercionWarningsBySheetId: {},
    previewRole: repository.getPreviewRole ? repository.getPreviewRole() : null,
  };
  const listeners = new Set<() => void>();
  const recentEvents: SheetDiagnosticsEvent[] = [];
  const serverSheetsById = new Map<string, SheetEnvelope>();
  const writeLanes = new Map<string, ModuleWriteLane>();
  const coreChains = new Map<string, Promise<unknown>>();
  let disposed = false;
  let drawerOpen = false;
  let loadTicket = 0;
  let conflictCount = 0;
  let coercionCount = 0;
  let deltaOpsReceived = 0;
  let deltaRpcDispatched = 0;
  let unsubscribeRepo: (() => void) | null = null;

  function getDeltaCoalescedRatio(): number {
    if (deltaOpsReceived <= 0) return 0;
    const ratio = (deltaOpsReceived - deltaRpcDispatched) / deltaOpsReceived;
    return Number(Math.max(0, Math.min(1, ratio)).toFixed(3));
  }

  const unregisterDeltaRatioDiagnostics =
    registerSheetDeltaCoalescedRatioDiagnostics(() => getDeltaCoalescedRatio());

  function laneKey(sheetId: string, moduleKey: string): string {
    return `${sheetId}::${moduleKey}`;
  }

  function getOrCreateLane(sheetId: string, moduleKey: string): ModuleWriteLane {
    const key = laneKey(sheetId, moduleKey);
    let lane = writeLanes.get(key);
    if (!lane) {
      lane = {
        key,
        sheetId,
        moduleKey,
        timer: null,
        queuedDeltaByItem: new Map(),
        queuedWaiters: [],
        inFlight: null,
        inFlightPromise: null,
        barrierQueue: [],
        barrierRunning: false,
        committedDeltaBumps: new Map(),
        flushRequested: false,
      };
      writeLanes.set(key, lane);
    }
    return lane;
  }

  function projectSheet(baseSheet: SheetEnvelope): SheetEnvelope {
    let nextModules: Record<string, unknown> | null = null;
    for (const lane of writeLanes.values()) {
      if (lane.sheetId !== baseSheet.id) continue;
      const hasInFlight = Boolean(lane.inFlight && lane.inFlight.items.size > 0);
      const hasQueued = lane.queuedDeltaByItem.size > 0;
      if (!hasInFlight && !hasQueued) continue;

      const sourceModules = nextModules ?? baseSheet.modules;
      const currentMod =
        sourceModules[lane.moduleKey] &&
        typeof sourceModules[lane.moduleKey] === "object" &&
        !Array.isArray(sourceModules[lane.moduleKey])
          ? (sourceModules[lane.moduleKey] as Record<string, unknown>)
          : {};
      const currentItems =
        currentMod.items &&
        typeof currentMod.items === "object" &&
        !Array.isArray(currentMod.items)
          ? { ...(currentMod.items as Record<string, Record<string, unknown>>) }
          : {};

      const touchedItemIds = new Set<string>();
      if (lane.inFlight) {
        for (const itemId of lane.inFlight.items.keys()) {
          touchedItemIds.add(itemId);
        }
      }
      for (const itemId of lane.queuedDeltaByItem.keys()) {
        touchedItemIds.add(itemId);
      }

      let changed = false;
      for (const itemId of touchedItemIds) {
        const existing = currentItems[itemId];
        if (!existing || typeof existing.value !== "number") continue;
        const inFlightMeta = lane.inFlight?.items.get(itemId);
        const effectiveInFlight =
          inFlightMeta && !inFlightMeta.reflectedInServer
            ? inFlightMeta.delta
            : 0;
        const queuedDelta = lane.queuedDeltaByItem.get(itemId) ?? 0;
        const totalDelta = effectiveInFlight + queuedDelta;
        if (totalDelta === 0) continue;
        currentItems[itemId] = {
          ...existing,
          value: clampNumericValue(existing.value + totalDelta, existing),
        };
        changed = true;
      }
      if (changed) {
        if (!nextModules) nextModules = { ...baseSheet.modules };
        nextModules[lane.moduleKey] = {
          ...currentMod,
          items: currentItems,
        };
      }
    }
    if (!nextModules) return baseSheet;
    return {
      ...baseSheet,
      modules: nextModules,
    };
  }

  function reconcileInFlightWithServer(serverSheet: SheetEnvelope) {
    for (const lane of writeLanes.values()) {
      if (lane.sheetId !== serverSheet.id || !lane.inFlight) continue;
      const items = getModuleItemsRecord(serverSheet, lane.moduleKey);
      for (const [itemId, meta] of lane.inFlight.items.entries()) {
        if (meta.reflectedInServer) continue;
        const serverItem = items[itemId];
        if (!serverItem || typeof serverItem.value !== "number") continue;
        const serverV = Number(serverItem.v ?? 0);
        if (
          serverV > meta.baseV &&
          serverItem.value === clampNumericValue(meta.baseValue + meta.delta, serverItem)
        ) {
          meta.reflectedInServer = true;
        }
      }
    }
  }

  function emitProjectedSheet(sheetId: string, isRemote = false) {
    const baseSheet = serverSheetsById.get(sheetId);
    if (!baseSheet) return;
    const projected = projectSheet(baseSheet);
    const exists = state.sheets.some((s) => s.id === projected.id);
    const nextSheets = sortSheets(
      exists
        ? state.sheets.map((s) => (s.id === projected.id ? projected : s))
        : [...state.sheets, projected],
    );
    const coercionWarningsBySheetId = auditCoercions(nextSheets, state.ruleSystem);
    emit({
      sheets: nextSheets,
      selectedSheetId: state.selectedSheetId ?? nextSheets[0]?.id ?? null,
      coercionWarningsBySheetId,
      unreadCount: isRemote && !drawerOpen ? state.unreadCount + 1 : state.unreadCount,
    });
  }

  function recordEvent(event: SheetDiagnosticsEvent) {
    recentEvents.push(event);
    if (recentEvents.length > MAX_STORE_EVENTS) {
      recentEvents.splice(0, recentEvents.length - MAX_STORE_EVENTS);
    }
  }

  function emit(patch: Partial<SheetStoreSnapshot>) {
    if (disposed) return;
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  }

  function auditCoercions(
    sheets: readonly SheetEnvelope[],
    ruleSystem: SheetRuleSystemId,
  ): Record<string, string[]> {
    const plugin = getSheetPluginCore(ruleSystem);
    const warnings: Record<string, string[]> = {};
    for (const sheet of sheets) {
      const result = plugin.normalizeModules(
        sheet.modules,
        sheet.kind,
        sheet.schemaVersion,
        (event) => {
          coercionCount++;
          recordEvent(event);
        },
      );
      if (result.coerced) {
        warnings[sheet.id] = result.coercionReasons;
      }
    }
    return warnings;
  }

  function mergeSheetPreservingLocalSecret(
    incoming: SheetEnvelope,
  ): SheetEnvelope {
    const existing =
      serverSheetsById.get(incoming.id) ??
      state.sheets.find((s) => s.id === incoming.id);
    if (existing?.secretOverlay && !("secretOverlay" in incoming)) {
      return { ...incoming, secretOverlay: existing.secretOverlay };
    }
    return incoming;
  }

  function upsertAuthoritativeSheet(
    incoming: SheetEnvelope,
    isRemote = false,
    allowVersionRegression = false,
  ) {
    const merged = mergeSheetPreservingLocalSecret(incoming);
    const previous = serverSheetsById.get(merged.id);
    if (
      !allowVersionRegression &&
      previous &&
      merged.version < previous.version
    ) {
      reconcileInFlightWithServer(previous);
      emitProjectedSheet(merged.id, false);
      return;
    }
    serverSheetsById.set(merged.id, merged);
    reconcileInFlightWithServer(merged);
    emitProjectedSheet(merged.id, isRemote);
  }

  function upsertLocalSheet(incoming: SheetEnvelope, isRemote = false) {
    upsertAuthoritativeSheet(incoming, isRemote, false);
  }

  function removeLocalSheet(sheetId: string) {
    serverSheetsById.delete(sheetId);
    for (const [key, lane] of writeLanes.entries()) {
      if (lane.sheetId !== sheetId) continue;
      if (lane.timer !== null) {
        clearTimeout(lane.timer);
        lane.timer = null;
      }
      writeLanes.delete(key);
    }
    const nextSheets = state.sheets.filter((s) => s.id !== sheetId);
    const nextConflicts = { ...state.conflictsBySheetId };
    delete nextConflicts[sheetId];
    const nextWarnings = { ...state.coercionWarningsBySheetId };
    delete nextWarnings[sheetId];
    emit({
      sheets: nextSheets,
      selectedSheetId:
        state.selectedSheetId === sheetId
          ? (nextSheets[0]?.id ?? null)
          : state.selectedSheetId,
      conflictsBySheetId: nextConflicts,
      coercionWarningsBySheetId: nextWarnings,
    });
  }

  async function refresh() {
    if (disposed) return;
    const ticket = ++loadTicket;
    try {
      const loaded = await repository.load();
      if (disposed || ticket !== loadTicket) return;
      serverSheetsById.clear();
      const projectedList: SheetEnvelope[] = [];
      for (const sheet of loaded.sheets) {
        serverSheetsById.set(sheet.id, sheet);
        reconcileInFlightWithServer(sheet);
        projectedList.push(projectSheet(sheet));
      }
      const sorted = sortSheets(projectedList);
      const selectedStillExists =
        state.selectedSheetId &&
        sorted.some((s) => s.id === state.selectedSheetId);
      emit({
        sheets: sorted,
        ruleSystem: loaded.ruleSystem,
        selectedSheetId: selectedStillExists
          ? state.selectedSheetId
          : (sorted[0]?.id ?? null),
        loading: false,
        error: "",
        coercionWarningsBySheetId: auditCoercions(sorted, loaded.ruleSystem),
      });
    } catch (cause) {
      if (!disposed && ticket === loadTicket) {
        emit({
          loading: false,
          error: sheetErrorText(cause),
        });
      }
    }
  }

  function mountSubscription() {
    if (unsubscribeRepo) {
      unsubscribeRepo();
      unsubscribeRepo = null;
    }
    unsubscribeRepo = repository.subscribe({
      onSheetUpsert: (sheet) => upsertLocalSheet(sheet, true),
      onSheetDelete: (sheetId) => removeLocalSheet(sheetId),
      onSheetHidden: (sheetId) => removeLocalSheet(sheetId),
      onCatchUp: () => void refresh(),
      onStatusChange: (realtimeStatus) => emit({ realtimeStatus }),
      hasLocalSheet: (sheetId) => state.sheets.some((s) => s.id === sheetId),
    });
  }

  mountSubscription();

  async function saveCore(
    sheetId: string,
    draft: {
      name: string;
      portraitPath: string | null;
      coreData: SheetCoreData;
      expectedVersion?: number;
    },
    newlyUploadedPortraitPath?: string | null,
  ) {
    const runSaveCore = async () => {
      const current =
        serverSheetsById.get(sheetId) ??
        state.sheets.find((s) => s.id === sheetId);
      if (!current) throw new Error("角色卡已不存在。");
      if (current.visibility === "gm_only") {
        const prevSecretCore = current.secretOverlay?.secretCore ?? {};
        const prevSecretModules = current.secretOverlay?.secretModules ?? {};
        try {
          const { secretOverlay } = await repository.saveSecret(sheetId, {
            secretPortraitPath: draft.portraitPath,
            secretCore: {
              ...prevSecretCore,
              ...draft.coreData,
              name: draft.name,
            },
            secretModules: prevSecretModules,
          });
          upsertAuthoritativeSheet({ ...current, secretOverlay }, false, true);
          emit({ error: "" });
          return { ok: true as const };
        } catch (cause) {
          if (newlyUploadedPortraitPath) {
            void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
          }
          emit({ error: sheetErrorText(cause) });
          throw cause;
        }
      }

      try {
        const res = await repository.saveCore(sheetId, {
          name: draft.name,
          portraitPath: draft.portraitPath,
          coreData: draft.coreData,
          expectedVersion: draft.expectedVersion ?? current.version,
        });
        if (!res.ok) {
          conflictCount++;
          if (newlyUploadedPortraitPath) {
            void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
          }
          const conflict: SheetConflictSnapshot = {
            sheetId,
            kind: "core",
            draftCore: {
              name: draft.name,
              portraitPath: newlyUploadedPortraitPath
                ? res.latestSheet.portraitPath
                : draft.portraitPath,
              coreData: draft.coreData,
            },
            latestSheet: res.latestSheet,
            detectedAt: new Date().toISOString(),
          };
          recordEvent({
            at: conflict.detectedAt,
            type: "sheet_conflict_core",
            detail: { sheetId, latestVersion: res.latestSheet.version },
          });
          upsertAuthoritativeSheet(res.latestSheet, false, false);
          emit({
            conflictsBySheetId: {
              ...state.conflictsBySheetId,
              [sheetId]: conflict,
            },
          });
          return res;
        }
        const nextConflicts = { ...state.conflictsBySheetId };
        delete nextConflicts[sheetId];
        upsertAuthoritativeSheet(res.sheet, false, false);
        emit({ conflictsBySheetId: nextConflicts, error: "" });
        return res;
      } catch (cause) {
        if (newlyUploadedPortraitPath) {
          void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
        }
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    };

    const previousChain = coreChains.get(sheetId);
    const nextChain = previousChain
      ? previousChain.catch(() => {}).then(runSaveCore)
      : runSaveCore();
    coreChains.set(sheetId, nextChain);
    void nextChain
      .finally(() => {
        if (coreChains.get(sheetId) === nextChain) {
          coreChains.delete(sheetId);
        }
      })
      .catch(() => {});
    return nextChain;
  }

  function recordModuleConflict(
    sheetId: string,
    moduleKey: string,
    ops: ModulePatchOp[],
    res: Extract<PatchModuleResult, { ok: false }>,
  ) {
    conflictCount++;
    const conflict: SheetConflictSnapshot = {
      sheetId,
      kind: "module",
      moduleKey,
      conflictItemId: res.conflictItemId,
      draftOps: ops,
      latestSheet: res.latestSheet,
      latestItem: res.latestItem,
      detectedAt: new Date().toISOString(),
    };
    recordEvent({
      at: conflict.detectedAt,
      type: "sheet_conflict_module",
      detail: {
        sheetId,
        moduleKey,
        conflictItemId: res.conflictItemId,
      },
    });
    upsertAuthoritativeSheet(res.latestSheet, false, false);
    emit({
      conflictsBySheetId: {
        ...state.conflictsBySheetId,
        [sheetId]: conflict,
      },
    });
  }

  function scheduleLaneDeltaTimer(lane: ModuleWriteLane) {
    if (lane.timer !== null) {
      clearTimeout(lane.timer);
      lane.timer = null;
    }
    lane.timer = setTimeout(() => {
      lane.timer = null;
      void drainLane(lane);
    }, deltaCoalesceMs);
  }

  function drainLane(lane: ModuleWriteLane): Promise<void> {
    if (lane.inFlight || lane.barrierRunning) {
      return lane.inFlightPromise ?? Promise.resolve();
    }

    if (lane.queuedDeltaByItem.size > 0) {
      if (lane.timer !== null) {
        clearTimeout(lane.timer);
        lane.timer = null;
      }
      const batchEntries = [...lane.queuedDeltaByItem.entries()].filter(
        ([, delta]) => delta !== 0,
      );
      lane.queuedDeltaByItem.clear();
      const batchWaiters = lane.queuedWaiters.splice(0, lane.queuedWaiters.length);

      if (batchEntries.length === 0) {
        const current =
          state.sheets.find((s) => s.id === lane.sheetId) ??
          serverSheetsById.get(lane.sheetId);
        if (current) {
          for (const waiter of batchWaiters) {
            waiter.resolve({ ok: true, sheet: current });
          }
        }
        return drainLane(lane);
      }

      const serverSheet = serverSheetsById.get(lane.sheetId);
      const serverItems = serverSheet
        ? getModuleItemsRecord(serverSheet, lane.moduleKey)
        : {};
      const inFlightItems = new Map<string, InFlightItemMeta>();
      const ops: ModulePatchOp[] = [];
      for (const [itemId, delta] of batchEntries) {
        const serverItem = serverItems[itemId];
        inFlightItems.set(itemId, {
          delta,
          baseV: Number(serverItem?.v ?? 0),
          baseValue: typeof serverItem?.value === "number" ? serverItem.value : 0,
          reflectedInServer: false,
        });
        ops.push({ op: "delta_value", itemId, delta });
      }

      lane.inFlight = { items: inFlightItems, waiters: batchWaiters };
      deltaRpcDispatched += 1;

      const run = (async () => {
        try {
          const res = await repository.patchModule(
            lane.sheetId,
            lane.moduleKey,
            ops,
          );
          lane.inFlight = null;
          if (!res.ok) {
            recordModuleConflict(lane.sheetId, lane.moduleKey, ops, res);
            for (const waiter of batchWaiters) {
              waiter.resolve(res);
            }
          } else {
            for (const [itemId] of batchEntries) {
              lane.committedDeltaBumps.set(
                itemId,
                (lane.committedDeltaBumps.get(itemId) ?? 0) + 1,
              );
            }
            const nextConflicts = { ...state.conflictsBySheetId };
            delete nextConflicts[lane.sheetId];
            upsertAuthoritativeSheet(res.sheet, false, false);
            emit({ conflictsBySheetId: nextConflicts, error: "" });
            for (const waiter of batchWaiters) {
              waiter.resolve(res);
            }
          }
        } catch (cause) {
          lane.inFlight = null;
          emitProjectedSheet(lane.sheetId, false);
          emit({ error: sheetErrorText(cause) });
          for (const waiter of batchWaiters) {
            waiter.reject(cause);
          }
        } finally {
          lane.inFlightPromise = null;
          if (lane.barrierQueue.length > 0) {
            void drainLane(lane);
          } else if (lane.queuedDeltaByItem.size > 0 && lane.timer === null) {
            if (disposed || lane.flushRequested) {
              void drainLane(lane);
            } else {
              scheduleLaneDeltaTimer(lane);
            }
          } else {
            lane.flushRequested = false;
          }
        }
      })();
      lane.inFlightPromise = run;
      return run;
    }

    if (lane.barrierQueue.length > 0) {
      const task = lane.barrierQueue.shift()!;
      lane.barrierRunning = true;
      const rebasedOps: ModulePatchOp[] = task.ops.map((op) => {
        if (op.op === "delta_value") return op;
        if (op.expectedItemVersion === null) return op;
        const bumpsSinceEnqueue =
          (lane.committedDeltaBumps.get(op.itemId) ?? 0) -
          (task.baseBumps.get(op.itemId) ?? 0);
        if (bumpsSinceEnqueue <= 0) return op;
        return {
          ...op,
          expectedItemVersion: op.expectedItemVersion + bumpsSinceEnqueue,
        };
      });

      const baseBefore =
        serverSheetsById.get(lane.sheetId) ??
        state.sheets.find((s) => s.id === lane.sheetId);
      if (baseBefore) {
        const optimistic = applyOptimisticModuleOps(
          projectSheet(baseBefore),
          lane.moduleKey,
          rebasedOps,
        );
        const nextSheets = sortSheets(
          state.sheets.map((s) => (s.id === optimistic.id ? optimistic : s)),
        );
        emit({
          sheets: nextSheets,
          coercionWarningsBySheetId: auditCoercions(nextSheets, state.ruleSystem),
        });
      }

      const run = (async () => {
        try {
          const res = await repository.patchModule(
            lane.sheetId,
            lane.moduleKey,
            rebasedOps,
          );
          if (!res.ok) {
            recordModuleConflict(lane.sheetId, lane.moduleKey, rebasedOps, res);
            task.resolve(res);
          } else {
            const nextConflicts = { ...state.conflictsBySheetId };
            delete nextConflicts[lane.sheetId];
            upsertAuthoritativeSheet(res.sheet, false, false);
            emit({ conflictsBySheetId: nextConflicts, error: "" });
            task.resolve(res);
          }
        } catch (cause) {
          emitProjectedSheet(lane.sheetId, false);
          emit({ error: sheetErrorText(cause) });
          task.reject(cause);
        } finally {
          lane.barrierRunning = false;
          lane.inFlightPromise = null;
          if (lane.queuedDeltaByItem.size > 0 || lane.barrierQueue.length > 0) {
            void drainLane(lane);
          } else {
            lane.flushRequested = false;
          }
        }
      })();
      lane.inFlightPromise = run;
      return run;
    }

    lane.flushRequested = false;
    return Promise.resolve();
  }

  async function patchModule(
    sheetId: string,
    moduleKey: string,
    ops: ModulePatchOp[],
  ): Promise<PatchModuleResult> {
    const before =
      state.sheets.find((s) => s.id === sheetId) ??
      serverSheetsById.get(sheetId);
    if (!before) throw new Error("角色卡已不存在。");
    if (before.visibility === "gm_only") {
      throw new Error("SHEET_IS_GM_ONLY");
    }
    if (!serverSheetsById.has(sheetId)) {
      serverSheetsById.set(sheetId, before);
    }

    const lane = getOrCreateLane(sheetId, moduleKey);
    const deltaOnly =
      ops.length > 0 && ops.every((op) => op.op === "delta_value");

    if (deltaOnly) {
      deltaOpsReceived += ops.length;
      const projectedItems = getModuleItemsRecord(before, moduleKey);
      const runningDisplayByItem = new Map<string, number>();
      for (const op of ops) {
        if (op.op !== "delta_value") continue;
        const item = projectedItems[op.itemId];
        let effectiveDelta = op.delta;
        if (item && typeof item.value === "number") {
          const currentVal =
            runningDisplayByItem.get(op.itemId) ?? item.value;
          const clampedNext = clampNumericValue(currentVal + op.delta, item);
          effectiveDelta = clampedNext - currentVal;
          runningDisplayByItem.set(op.itemId, clampedNext);
        }
        const nextQueued =
          (lane.queuedDeltaByItem.get(op.itemId) ?? 0) + effectiveDelta;
        if (nextQueued === 0) {
          lane.queuedDeltaByItem.delete(op.itemId);
        } else {
          lane.queuedDeltaByItem.set(op.itemId, nextQueued);
        }
      }

      emitProjectedSheet(sheetId, false);

      if (
        lane.queuedDeltaByItem.size === 0 &&
        !lane.inFlight &&
        lane.barrierQueue.length === 0
      ) {
        if (lane.timer !== null) {
          clearTimeout(lane.timer);
          lane.timer = null;
        }
        const projected =
          state.sheets.find((s) => s.id === sheetId) ?? before;
        const settled = lane.queuedWaiters.splice(0, lane.queuedWaiters.length);
        const okResult: PatchModuleResult = { ok: true, sheet: projected };
        for (const waiter of settled) {
          waiter.resolve(okResult);
        }
        return okResult;
      }

      if (lane.queuedDeltaByItem.size === 0 && lane.inFlight) {
        return new Promise<PatchModuleResult>((resolve, reject) => {
          lane.inFlight!.waiters.push({ resolve, reject });
        });
      }

      const promise = new Promise<PatchModuleResult>((resolve, reject) => {
        lane.queuedWaiters.push({ resolve, reject });
      });
      if (!lane.inFlight && !lane.barrierRunning) {
        scheduleLaneDeltaTimer(lane);
      }
      return promise;
    }

    return new Promise<PatchModuleResult>((resolve, reject) => {
      lane.barrierQueue.push({
        ops,
        baseBumps: new Map(lane.committedDeltaBumps),
        resolve,
        reject,
      });
      if (lane.timer !== null) {
        clearTimeout(lane.timer);
        lane.timer = null;
      }
      void drainLane(lane);
    });
  }

  async function flushPendingWrites(): Promise<void> {
    for (let pass = 0; pass < 64; pass++) {
      const promises: Promise<unknown>[] = [];
      for (const lane of writeLanes.values()) {
        if (lane.timer !== null) {
          clearTimeout(lane.timer);
          lane.timer = null;
        }
        if (
          lane.inFlight ||
          lane.barrierRunning ||
          lane.queuedDeltaByItem.size > 0 ||
          lane.barrierQueue.length > 0
        ) {
          lane.flushRequested = true;
          promises.push(drainLane(lane));
        }
      }
      for (const chain of coreChains.values()) {
        promises.push(chain);
      }
      if (promises.length === 0) break;
      await Promise.allSettled(promises);
    }
  }

  const onVisibilityChange = () => {
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      void flushPendingWrites();
    }
  };
  const onPageHide = () => {
    void flushPendingWrites();
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", onPageHide);
  }

  async function overwriteConflict(sheetId: string) {
    const conflict = state.conflictsBySheetId[sheetId];
    if (!conflict) return;
    const latest =
      state.sheets.find((s) => s.id === sheetId) ?? conflict.latestSheet;
    if (conflict.kind === "core" && conflict.draftCore) {
      await saveCore(sheetId, {
        ...conflict.draftCore,
        expectedVersion: latest.version,
      });
      return;
    }
    if (conflict.kind === "module" && conflict.moduleKey && conflict.draftOps) {
      const latestMod = latest.modules[conflict.moduleKey] as
        | { items?: Record<string, { v?: number }> }
        | undefined;
      const rebasedOps: ModulePatchOp[] = conflict.draftOps.map((op) => {
        if (op.op === "delta_value") return op;
        const curItem = latestMod?.items?.[op.itemId];
        const latestV = typeof curItem?.v === "number" ? curItem.v : null;
        if (op.op === "upsert_item") {
          return { ...op, expectedItemVersion: latestV };
        }
        return { ...op, expectedItemVersion: latestV ?? op.expectedItemVersion };
      });
      await patchModule(sheetId, conflict.moduleKey, rebasedOps);
    }
  }

  function discardConflict(sheetId: string) {
    if (!(sheetId in state.conflictsBySheetId)) return;
    const nextConflicts = { ...state.conflictsBySheetId };
    delete nextConflicts[sheetId];
    emit({ conflictsBySheetId: nextConflicts });
  }

  return {
    getSnapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    refresh,
    selectSheet(sheetId: string | null) {
      emit({ selectedSheetId: sheetId });
    },
    setDrawerOpen(open: boolean) {
      drawerOpen = open;
      if (open && state.unreadCount > 0) {
        emit({ unreadCount: 0 });
      }
    },
    markRead() {
      if (state.unreadCount > 0) emit({ unreadCount: 0 });
    },
    clearError() {
      if (state.error) emit({ error: "" });
    },
    setRuleSystemFromBoard(ruleSystem: SheetRuleSystemId) {
      if (state.ruleSystem !== ruleSystem) {
        emit({
          ruleSystem,
          coercionWarningsBySheetId: auditCoercions(state.sheets, ruleSystem),
        });
      }
    },
    async setRuleSystem(ruleSystem: SheetRuleSystemId) {
      try {
        const saved = await repository.setRuleSystem(ruleSystem);
        emit({
          ruleSystem: saved,
          error: "",
          coercionWarningsBySheetId: auditCoercions(state.sheets, saved),
        });
        return saved;
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async createSheet(input: CreateSheetInput) {
      try {
        const sheet = await repository.createSheet(input);
        upsertLocalSheet(sheet);
        emit({ selectedSheetId: sheet.id, error: "" });
        return sheet;
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async assignOwner(sheetId: string, ownerUserId: string | null) {
      try {
        const { sheet, clearedSheetId } = await repository.assignOwner(
          sheetId,
          ownerUserId,
        );
        serverSheetsById.set(sheet.id, mergeSheetPreservingLocalSecret(sheet));
        if (clearedSheetId) {
          const cleared = serverSheetsById.get(clearedSheetId);
          if (cleared) {
            serverSheetsById.set(clearedSheetId, {
              ...cleared,
              ownerUserId: null,
            });
          }
        }
        const updatedSheets = state.sheets.map((item) => {
          if (item.id === sheet.id) return projectSheet(serverSheetsById.get(sheet.id)!);
          if (clearedSheetId && item.id === clearedSheetId) {
            const cleared = serverSheetsById.get(clearedSheetId);
            return cleared ? projectSheet(cleared) : { ...item, ownerUserId: null };
          }
          return item;
        });
        emit({ sheets: sortSheets(updatedSheets), error: "" });
        return { sheet, clearedSheetId };
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    saveCore,
    patchModule,
    flushPendingWrites,
    overwriteConflict,
    discardConflict,
    async saveSecret(
      sheetId: string,
      input: {
        secretPortraitPath: string | null;
        secretCore: Record<string, unknown>;
        secretModules: Record<string, unknown>;
      },
      newlyUploadedPortraitPath?: string | null,
    ) {
      const current = state.sheets.find((s) => s.id === sheetId);
      if (!current) throw new Error("角色卡已不存在。");
      try {
        const { secretOverlay } = await repository.saveSecret(sheetId, input);
        upsertLocalSheet({ ...current, secretOverlay });
        emit({ error: "" });
        return secretOverlay;
      } catch (cause) {
        if (newlyUploadedPortraitPath) {
          void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
        }
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async revealSheet(
      sheetId: string,
      visibility: SheetVisibility,
      promoteFields?: string[],
    ) {
      try {
        const { sheet, secretOverlay } = await repository.revealSheet(
          sheetId,
          visibility,
          promoteFields,
        );
        upsertLocalSheet({ ...sheet, secretOverlay });
        emit({ error: "" });
        return sheet;
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async deleteSheet(sheetId: string) {
      try {
        await repository.deleteSheet(sheetId);
        removeLocalSheet(sheetId);
        emit({ error: "" });
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async uploadPortrait(sheetId: string, file: File | Blob) {
      try {
        return await repository.uploadPortrait(sheetId, file);
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async setPreviewRole(role: SheetRole) {
      if (!repository.setPreviewRole) return;
      repository.setPreviewRole(role);
      emit({ previewRole: role });
      await refresh();
    },
    retryRealtime() {
      mountSubscription();
      void refresh();
    },
    getDiagnostics() {
      return {
        sheetCount: state.sheets.length,
        ruleSystem: state.ruleSystem,
        realtimeStatus: state.realtimeStatus,
        conflictCount,
        coercionCount,
        unreadCount: state.unreadCount,
        activeConflicts: Object.keys(state.conflictsBySheetId),
        deltaOpsReceived,
        deltaRpcDispatched,
        sheetDeltaCoalescedRatio: getDeltaCoalescedRatio(),
        repo: repository.getDiagnostics(),
        recentEvents: [...recentEvents],
      };
    },
    dispose() {
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", onPageHide);
      }
      void flushPendingWrites();
      disposed = true;
      for (const lane of writeLanes.values()) {
        if (lane.timer !== null) {
          clearTimeout(lane.timer);
          lane.timer = null;
        }
      }
      unregisterDeltaRatioDiagnostics();
      if (unsubscribeRepo) {
        unsubscribeRepo();
        unsubscribeRepo = null;
      }
      listeners.clear();
    },
  };
}

export type SheetStore = ReturnType<typeof createSheetStore>;

export function sheetErrorText(cause: unknown): string {
  const code =
    cause && typeof cause === "object"
      ? String((cause as { code?: unknown }).code ?? "")
      : "";
  const text = cause instanceof Error ? cause.message : String(cause);
  if (code === "portrait_too_large") {
    return "压缩后立绘仍超过 1.5 MB，请更换更小的图片。";
  }
  if (code === "storage_quota_exceeded") {
    return "本地浏览器存储空间已满，请清理空间后重试。";
  }
  if (code === "idb_unavailable") {
    return "当前浏览器不可用本地图片存储（IndexedDB）。";
  }
  if (/SHEET_QUOTA_EXCEEDED/.test(text)) {
    return "当前房间的角色卡数量已达上限（60 张）。";
  }
  if (/MODULE_ITEM_LIMIT_EXCEEDED/.test(text)) {
    return "单个属性模块最多支持 24 条记录。";
  }
  if (/SHEET_IS_GM_ONLY/.test(text)) {
    return "未公开档案仅允许通过 GM 机密覆盖层编辑。";
  }
  if (/SHEET_NOT_DELETABLE/.test(text)) {
    return "团队卡和活跃玩家的专属角色卡不可删除。";
  }
  if (/CAMPAIGN_NOT_ACTIVE/.test(text)) {
    return "房间已归档，角色卡处于只读状态。";
  }
  if (/MAINTENANCE/.test(text)) {
    return "系统维护中，暂不可保存角色卡修改。";
  }
  if (/CAMPAIGN_ROLE_REQUIRED/.test(text)) {
    return "你没有修改该角色卡的权限。";
  }
  if (/INVALID_SHEET_NAME/.test(text)) {
    return "名称长度不符合要求（玩家角色卡 1–40 字，其他档案 1–80 字）。";
  }
  return text;
}
