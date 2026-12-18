import {
  createLocalBlobStore,
  LocalBlobStoreError,
  type LocalBlobStore,
} from "../../data/localBlobStore.ts";
import { registerLocalStorageHealthDiagnostics } from "../../lib/diagnosticsRegistry.ts";
import { DEFAULT_MAP_SCENES } from "./presets.ts";
import type {
  FogShape,
  MapGridConfig,
  MapItem,
  MapPing,
  MapScene,
  TacticalMapSnapshot,
  TilePyramidSpec,
} from "./types";

const LEGACY_STORAGE_PREFIX = "veilboard:tactical-maps:v2:";
const LEGACY_MIGRATED_PREFIX = "veilboard:tactical-maps:v2-migrated:";
const STORAGE_PREFIX = "veilboard:tactical-maps:v3:";
const MAP_BLOB_DB_NAME = "veilboard-local-maps";
const MAP_BLOB_STORE_NAME = "blobs";
export const IDB_BLOB_PREFIX = "idb-blob:";
const MAX_HISTORY = 50;

function cloneScene(scene: MapScene): MapScene {
  return {
    ...scene,
    grid: { ...scene.grid },
    tiles: scene.tiles ? { ...scene.tiles } : undefined,
    fogShapes: scene.fogShapes.map((f) => ({
      ...f,
      points: f.points.map((p) => ({ ...p })),
    })),
    items: scene.items.map((it) =>
      it.kind === "drawing"
        ? { ...it, points: it.points?.map((p) => ({ ...p })) }
        : it.kind === "token"
          ? { ...it, conditions: it.conditions ? [...it.conditions] : undefined }
          : { ...it },
    ),
  };
}

function cloneScenes(scenes: MapScene[]): MapScene[] {
  return scenes.map(cloneScene);
}

function isIdbBlobRef(value: string | undefined): value is `${typeof IDB_BLOB_PREFIX}${string}` {
  return typeof value === "string" && value.startsWith(IDB_BLOB_PREFIX);
}

function idbRefToKey(ref: string): string {
  return ref.slice(IDB_BLOB_PREFIX.length);
}

function keyToIdbRef(key: string): string {
  return `${IDB_BLOB_PREFIX}${key}`;
}

function isQuotaError(cause: unknown): boolean {
  if (cause instanceof LocalBlobStoreError) {
    return cause.code === "storage_quota_exceeded";
  }
  if (!cause || typeof cause !== "object") return false;
  const name = String((cause as { name?: unknown }).name ?? "");
  const message = String((cause as { message?: unknown }).message ?? "");
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    /quota/i.test(message)
  );
}

function formatStorageError(cause: unknown): string {
  if (cause instanceof LocalBlobStoreError) {
    if (cause.code === "storage_quota_exceeded") {
      return "本地浏览器存储空间不足，地图未能持久保存。请清理旧地图或点击导出 JSON 备份。";
    }
    return "当前浏览器不可用 IndexedDB（如无痕模式），地图仅保存在当前会话中，建议导出 JSON 备份。";
  }
  if (isQuotaError(cause)) {
    return "浏览器本地存储（localStorage）空间不足，地图元数据保存失败，请导出 JSON 备份。";
  }
  return cause instanceof Error && cause.message
    ? `本地地图保存失败：${cause.message}`
    : "本地地图保存失败，请导出 JSON 备份。";
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : "application/octet-stream";
  if (/;base64/i.test(header)) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new Blob([bytes], { type: mime });
  }
  return new Blob([decodeURIComponent(payload)], { type: mime });
}

function serializeForStorage(scenes: MapScene[], activeSceneId: string) {
  const persistable = scenes
    .map((s) => {
      const persistedPlayerSrc = s.playerStorageRef ?? s.playerSrc;
      const persistedGmSrc = s.gmStorageRef ?? s.gmSrc;
      return {
        ...s,
        playerSrc: persistedPlayerSrc,
        gmSrc: persistedGmSrc && !persistedGmSrc.startsWith("blob:") ? persistedGmSrc : undefined,
        playerStorageRef: undefined,
        gmStorageRef: undefined,
        diorama: undefined,
        tiles: s.tiles
          ? {
              tileSize: s.tiles.tileSize,
              cols: s.tiles.cols,
              rows: s.tiles.rows,
              basePath: s.tiles.basePath,
            }
          : undefined,
      };
    })
    .filter((s) => !s.playerSrc.startsWith("blob:"));
  return JSON.stringify({ activeSceneId, scenes: persistable });
}

function parseStoredPayload(raw: string | null): {
  scenes: MapScene[];
  activeSceneId: string;
  hasSaved: boolean;
} {
  const defaults = cloneScenes(DEFAULT_MAP_SCENES);
  const fallbackActiveId = defaults[0]?.id ?? "";
  if (!raw) {
    return { scenes: defaults, activeSceneId: fallbackActiveId, hasSaved: false };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.scenes) || !parsed.scenes.length) {
      return { scenes: defaults, activeSceneId: fallbackActiveId, hasSaved: false };
    }
    const savedById = new Map<string, MapScene>(
      parsed.scenes.map((s: MapScene) => {
        const normalized: MapScene = {
          ...s,
          playerStorageRef: isIdbBlobRef(s.playerSrc) ? s.playerSrc : s.playerStorageRef,
          gmStorageRef: isIdbBlobRef(s.gmSrc) ? s.gmSrc : s.gmStorageRef,
        };
        return [s.id, normalized];
      }),
    );
    const merged: MapScene[] = defaults.map((def) => {
      const saved = savedById.get(def.id);
      if (!saved) return def;
      savedById.delete(def.id);
      return {
        ...def,
        grid: { ...def.grid, ...(saved.grid ?? {}) },
        fogEnabled: Boolean(saved.fogEnabled),
        fogShapes: Array.isArray(saved.fogShapes)
          ? saved.fogShapes
          : def.fogShapes,
        items: Array.isArray(saved.items) ? saved.items : def.items,
      };
    });
    for (const extra of savedById.values()) {
      merged.push(extra);
    }
    const activeSceneId = merged.some((s) => s.id === parsed.activeSceneId)
      ? parsed.activeSceneId
      : (merged[0]?.id ?? "");
    return { scenes: merged, activeSceneId, hasSaved: true };
  } catch {
    return { scenes: defaults, activeSceneId: fallbackActiveId, hasSaved: false };
  }
}

function loadInitialState(
  campaignId: string,
  storage: Storage | null,
): {
  scenes: MapScene[];
  activeSceneId: string;
  fromLegacy: boolean;
} {
  if (!storage) {
    const defaults = cloneScenes(DEFAULT_MAP_SCENES);
    return { scenes: defaults, activeSceneId: defaults[0]?.id ?? "", fromLegacy: false };
  }
  const v3Raw = storage.getItem(`${STORAGE_PREFIX}${campaignId}`);
  if (v3Raw) {
    const parsed = parseStoredPayload(v3Raw);
    if (parsed.hasSaved) {
      return { scenes: parsed.scenes, activeSceneId: parsed.activeSceneId, fromLegacy: false };
    }
  }
  const legacyRaw = storage.getItem(`${LEGACY_STORAGE_PREFIX}${campaignId}`);
  if (legacyRaw) {
    const parsed = parseStoredPayload(legacyRaw);
    if (parsed.hasSaved) {
      return { scenes: parsed.scenes, activeSceneId: parsed.activeSceneId, fromLegacy: true };
    }
  }
  const defaults = cloneScenes(DEFAULT_MAP_SCENES);
  return { scenes: defaults, activeSceneId: defaults[0]?.id ?? "", fromLegacy: false };
}

function loadImageFile(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

/**
 * If a locally uploaded map exceeds 4096px, slice it into 1024px in-memory Canvas tiles
 * so even 9320x6220 PNGs stay silky smooth without blowing browser texture limits!
 */
function maybeTileUploadedImage(img: HTMLImageElement): {
  previewSrc: string;
  tiles?: TilePyramidSpec;
} {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (Math.max(w, h) <= 4096) {
    return { previewSrc: img.src };
  }
  const previewMax = 1800;
  const scale = previewMax / Math.max(w, h);
  const prevCanvas = document.createElement("canvas");
  prevCanvas.width = Math.round(w * scale);
  prevCanvas.height = Math.round(h * scale);
  prevCanvas.getContext("2d")!.drawImage(img, 0, 0, prevCanvas.width, prevCanvas.height);
  const previewSrc = prevCanvas.toDataURL("image/jpeg", 0.84);

  const tileSize = 1024;
  const cols = Math.ceil(w / tileSize);
  const rows = Math.ceil(h / tileSize);
  const memoryTiles = new Map<string, HTMLCanvasElement>();
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const tw = Math.min(tileSize, w - tx * tileSize);
      const th = Math.min(tileSize, h - ty * tileSize);
      const tile = document.createElement("canvas");
      tile.width = tw;
      tile.height = th;
      tile
        .getContext("2d")!
        .drawImage(img, tx * tileSize, ty * tileSize, tw, th, 0, 0, tw, th);
      memoryTiles.set(`${tx}_${ty}`, tile);
    }
  }
  return {
    previewSrc,
    tiles: { tileSize, cols, rows, basePath: "", memoryTiles },
  };
}

export interface CreateTacticalMapStoreOptions {
  blobStore?: LocalBlobStore;
  storage?: Storage | null;
  broadcastChannel?: BroadcastChannel | null;
  loadImage?: (url: string) => Promise<{ width: number; height: number; img?: HTMLImageElement }>;
}

export interface TacticalMapStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): TacticalMapSnapshot;
  getActiveScene(): MapScene | null;
  setActiveScene(sceneId: string): void;
  removeScene(sceneId: string): void;
  updateGrid(patch: Partial<MapGridConfig>): void;
  addItem(item: MapItem): void;
  updateItem(id: string, patch: Partial<MapItem>, recordHistory?: boolean): void;
  updateItems(
    updates: Array<{ id: string; patch: Partial<MapItem> }>,
    recordHistory?: boolean,
  ): void;
  removeItems(ids: string[]): void;
  setFogEnabled(enabled: boolean): void;
  addFogShape(shape: FogShape): void;
  clearFog(): void;
  pushPing(x: number, y: number, color: string, sender: string): void;
  importLocalMap(
    playerFile: File,
    gmFile?: File | null,
    folder?: string,
  ): Promise<MapScene>;
  resetActiveScene(): void;
  undo(): void;
  redo(): void;
  clearStorageError(): void;
  exportBackupJson(): string;
  whenReady(): Promise<void>;
  dispose(): void;
}

export function createTacticalMapStore(
  campaignId: string,
  options: CreateTacticalMapStoreOptions = {},
): TacticalMapStore {
  const storage: Storage | null =
    options.storage !== undefined
      ? options.storage
      : typeof localStorage !== "undefined"
        ? localStorage
        : null;
  const blobStore: LocalBlobStore =
    options.blobStore ?? createLocalBlobStore(MAP_BLOB_DB_NAME, MAP_BLOB_STORE_NAME);
  const ownsBlobStore = !options.blobStore;
  const storageKey = `${STORAGE_PREFIX}${campaignId}`;
  const legacyKey = `${LEGACY_STORAGE_PREFIX}${campaignId}`;
  const legacyMigratedKey = `${LEGACY_MIGRATED_PREFIX}${campaignId}`;
  const tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const initial = loadInitialState(campaignId, storage);
  let scenes = initial.scenes;
  let activeSceneId = initial.activeSceneId;
  let pings: MapPing[] = [];
  const past: Array<{ scenes: MapScene[]; activeSceneId: string }> = [];
  const future: Array<{ scenes: MapScene[]; activeSceneId: string }> = [];
  const listeners = new Set<() => void>();
  let disposed = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const needsHydration =
    initial.fromLegacy ||
    scenes.some(
      (s) =>
        isIdbBlobRef(s.playerSrc) ||
        isIdbBlobRef(s.gmSrc) ||
        s.playerSrc.startsWith("data:") ||
        Boolean(s.gmSrc?.startsWith("data:")),
    );
  let hydrating = needsHydration;
  let pendingPersist = false;
  let persistMicrotaskScheduled = false;
  let storageError: string | null = null;
  let idbAvailable = true;
  let quotaExceeded = false;

  let snapshot: TacticalMapSnapshot = {
    scenes,
    activeSceneId,
    canUndo: false,
    canRedo: false,
    pings,
    hydrating,
    storageError,
  };

  let channel: BroadcastChannel | null = null;
  if (options.broadcastChannel !== undefined) {
    channel = options.broadcastChannel;
  } else if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(`veilboard:map:${campaignId}`);
    } catch {
      channel = null;
    }
  }

  function countIdbBlobRefs(): number {
    let count = 0;
    for (const s of scenes) {
      if (isIdbBlobRef(s.playerStorageRef) || isIdbBlobRef(s.playerSrc)) count += 1;
      if (isIdbBlobRef(s.gmStorageRef) || isIdbBlobRef(s.gmSrc)) count += 1;
    }
    return count;
  }

  const unregisterDiagnostics = registerLocalStorageHealthDiagnostics(() => ({
    campaignId,
    idbAvailable,
    quotaExceeded,
    hydrating,
    sceneCount: scenes.length,
    idbBlobCount: countIdbBlobRefs(),
    lastError: storageError,
  }));

  function recordError(cause: unknown) {
    if (cause instanceof LocalBlobStoreError && cause.code === "idb_unavailable") {
      idbAvailable = false;
    }
    if (isQuotaError(cause)) {
      quotaExceeded = true;
    }
    storageError = formatStorageError(cause);
  }

  function emit(save = true) {
    if (disposed) return;
    if (save) schedulePersist();
    snapshot = {
      scenes,
      activeSceneId,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      pings,
      hydrating,
      storageError,
    };
    listeners.forEach((fn) => fn());
  }

  function flushPersist(broadcast = true) {
    if (disposed || hydrating || !pendingPersist || !storage) return;
    pendingPersist = false;
    const serialized = serializeForStorage(scenes, activeSceneId);
    try {
      storage.setItem(storageKey, serialized);
      quotaExceeded = false;
      if (broadcast && channel) {
        try {
          channel.postMessage({ type: "sync", sender: tabId, updatedAt: Date.now() });
        } catch {}
      }
    } catch (cause) {
      if (isQuotaError(cause) && storage.getItem(legacyMigratedKey) && storage.getItem(legacyKey)) {
        try {
          storage.removeItem(legacyKey);
          storage.setItem(storageKey, serialized);
          quotaExceeded = false;
          if (broadcast && channel) {
            try {
              channel.postMessage({ type: "sync", sender: tabId, updatedAt: Date.now() });
            } catch {}
          }
          return;
        } catch (retryErr) {
          recordError(retryErr);
          emit(false);
          return;
        }
      }
      recordError(cause);
      emit(false);
    }
  }

  function schedulePersist() {
    pendingPersist = true;
    if (hydrating) return;
    if (persistMicrotaskScheduled) return;
    persistMicrotaskScheduled = true;
    queueMicrotask(() => {
      persistMicrotaskScheduled = false;
      flushPersist(true);
    });
  }

  async function hydrateFromStorage(targetScenes: MapScene[], fromLegacy: boolean) {
    let migratedAny = fromLegacy;
    const resolvedById = new Map<
      string,
      {
        playerSrc: string;
        playerStorageRef?: string;
        gmSrc?: string;
        gmStorageRef?: string;
      }
    >();

    for (const s of targetScenes) {
      let nextPlayerSrc = s.playerSrc;
      let nextPlayerRef = s.playerStorageRef;
      let nextGmSrc = s.gmSrc;
      let nextGmRef = s.gmStorageRef;

      if (isIdbBlobRef(s.playerSrc)) {
        nextPlayerRef = s.playerSrc;
        try {
          const url = await blobStore.getUrl(idbRefToKey(s.playerSrc));
          if (url) nextPlayerSrc = url;
        } catch (cause) {
          recordError(cause);
        }
      } else if (s.playerSrc.startsWith("data:")) {
        const blob = dataUrlToBlob(s.playerSrc);
        if (blob) {
          const key = `${campaignId}/${s.id}/player`;
          try {
            nextPlayerSrc = await blobStore.put(key, blob);
            nextPlayerRef = keyToIdbRef(key);
            migratedAny = true;
          } catch (cause) {
            recordError(cause);
          }
        }
      }

      if (isIdbBlobRef(s.gmSrc)) {
        nextGmRef = s.gmSrc;
        try {
          const url = await blobStore.getUrl(idbRefToKey(s.gmSrc));
          if (url) nextGmSrc = url;
        } catch (cause) {
          recordError(cause);
        }
      } else if (s.gmSrc?.startsWith("data:")) {
        const blob = dataUrlToBlob(s.gmSrc);
        if (blob) {
          const key = `${campaignId}/${s.id}/gm`;
          try {
            nextGmSrc = await blobStore.put(key, blob);
            nextGmRef = keyToIdbRef(key);
            migratedAny = true;
          } catch (cause) {
            recordError(cause);
          }
        }
      }

      resolvedById.set(s.id, {
        playerSrc: nextPlayerSrc,
        playerStorageRef: nextPlayerRef,
        gmSrc: nextGmSrc,
        gmStorageRef: nextGmRef,
      });
    }

    if (disposed) return;

    scenes = scenes.map((existing) => {
      const resolved = resolvedById.get(existing.id);
      if (!resolved) return existing;
      return {
        ...existing,
        playerSrc: resolved.playerSrc,
        playerStorageRef: resolved.playerStorageRef ?? existing.playerStorageRef,
        gmSrc: resolved.gmSrc,
        gmStorageRef: resolved.gmStorageRef ?? existing.gmStorageRef,
      };
    });

    hydrating = false;
    if (migratedAny) {
      if (fromLegacy && storage && !storageError) {
        try {
          storage.setItem(legacyMigratedKey, new Date().toISOString());
        } catch {}
      }
      pendingPersist = true;
    }
    if (pendingPersist) {
      flushPersist(false);
    }
    emit(false);
  }

  const readyPromise: Promise<void> = needsHydration
    ? hydrateFromStorage(scenes, initial.fromLegacy)
    : Promise.resolve();

  async function handleRemoteSync() {
    if (disposed || !storage) return;
    const raw = storage.getItem(storageKey);
    const parsed = parseStoredPayload(raw);
    if (!parsed.hasSaved) return;
    const resolvedScenes: MapScene[] = [];
    for (const s of parsed.scenes) {
      let playerSrc = s.playerSrc;
      let playerStorageRef = s.playerStorageRef;
      let gmSrc = s.gmSrc;
      let gmStorageRef = s.gmStorageRef;
      if (isIdbBlobRef(s.playerSrc)) {
        playerStorageRef = s.playerSrc;
        try {
          const url = await blobStore.getUrl(idbRefToKey(s.playerSrc));
          if (url) playerSrc = url;
        } catch (cause) {
          recordError(cause);
        }
      }
      if (isIdbBlobRef(s.gmSrc)) {
        gmStorageRef = s.gmSrc;
        try {
          const url = await blobStore.getUrl(idbRefToKey(s.gmSrc));
          if (url) gmSrc = url;
        } catch (cause) {
          recordError(cause);
        }
      }
      resolvedScenes.push({
        ...s,
        playerSrc,
        playerStorageRef,
        gmSrc,
        gmStorageRef,
      });
    }
    if (disposed) return;
    scenes = resolvedScenes;
    activeSceneId = parsed.activeSceneId;
    emit(false);
  }

  if (channel) {
    channel.onmessage = (event: MessageEvent) => {
      const data = event?.data as { type?: string; sender?: string } | null;
      if (data?.type === "sync" && data.sender !== tabId) {
        void handleRemoteSync();
      }
    };
  }

  const onPageHide = () => {
    flushPersist(true);
  };
  const onVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      flushPersist(true);
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", onPageHide);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  function pushHistory(targetSceneId?: string) {
    const entryScenes = targetSceneId
      ? scenes.map((s) => (s.id === targetSceneId ? cloneScene(s) : s))
      : scenes.slice();
    past.push({ scenes: entryScenes, activeSceneId });
    if (past.length > MAX_HISTORY) past.shift();
    future.length = 0;
  }

  function mutateActive(
    fn: (scene: MapScene) => MapScene,
    recordHistory = true,
  ) {
    if (!activeSceneId) return;
    if (recordHistory) pushHistory(activeSceneId);
    scenes = scenes.map((s) => (s.id === activeSceneId ? fn(s) : s));
    emit(true);
  }

  function stopPingTimer() {
    if (pingTimer !== null) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function ensurePingTimer() {
    if (pingTimer !== null || disposed) return;
    pingTimer = setInterval(() => {
      if (disposed) {
        stopPingTimer();
        return;
      }
      const cutoff = Date.now() - 2600;
      const next = pings.filter((p) => p.createdAt > cutoff);
      if (next.length !== pings.length) {
        pings = next;
        emit(false);
      }
      if (pings.length === 0) {
        stopPingTimer();
      }
    }, 400);
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return snapshot;
    },
    getActiveScene() {
      return scenes.find((s) => s.id === activeSceneId) ?? scenes[0] ?? null;
    },
    setActiveScene(sceneId) {
      if (sceneId === activeSceneId) return;
      if (!scenes.some((s) => s.id === sceneId)) return;
      activeSceneId = sceneId;
      emit(true);
    },
    removeScene(sceneId) {
      if (!scenes.some((s) => s.id === sceneId)) return;
      pushHistory();
      scenes = scenes.filter((s) => s.id !== sceneId);
      if (activeSceneId === sceneId) {
        activeSceneId = scenes[0]?.id ?? "";
      }
      emit(true);
    },
    updateGrid(patch) {
      mutateActive((s) => ({ ...s, grid: { ...s.grid, ...patch } }), true);
    },
    addItem(item) {
      mutateActive((s) => ({ ...s, items: [...s.items, item] }), true);
    },
    updateItem(id, patch, recordHistory = true) {
      mutateActive(
        (s) => ({
          ...s,
          items: s.items.map((it) =>
            it.id === id ? ({ ...it, ...patch } as MapItem) : it,
          ),
        }),
        recordHistory,
      );
    },
    updateItems(updates, recordHistory = true) {
      const map = new Map(updates.map((u) => [u.id, u.patch]));
      mutateActive(
        (s) => ({
          ...s,
          items: s.items.map((it) => {
            const p = map.get(it.id);
            return p ? ({ ...it, ...p } as MapItem) : it;
          }),
        }),
        recordHistory,
      );
    },
    removeItems(ids) {
      const set = new Set(ids);
      mutateActive(
        (s) => ({ ...s, items: s.items.filter((it) => !set.has(it.id)) }),
        true,
      );
    },
    setFogEnabled(enabled) {
      mutateActive((s) => ({ ...s, fogEnabled: enabled }), true);
    },
    addFogShape(shape) {
      mutateActive(
        (s) => ({
          ...s,
          fogEnabled: true,
          fogShapes: [...s.fogShapes, shape],
        }),
        true,
      );
    },
    clearFog() {
      mutateActive((s) => ({ ...s, fogShapes: [] }), true);
    },
    pushPing(x, y, color, sender) {
      const ping: MapPing = {
        id: `ping-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x,
        y,
        color,
        sender,
        createdAt: Date.now(),
      };
      pings = [...pings, ping];
      ensurePingTimer();
      emit(false);
    },
    async importLocalMap(
      playerFile,
      gmFile = null,
      folder = "自定义导入",
    ) {
      const sceneId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const playerKey = `${campaignId}/${sceneId}/player`;
      let playerUrl: string;
      let playerStorageRef: string | undefined;
      try {
        playerUrl = await blobStore.put(playerKey, playerFile);
        playerStorageRef = keyToIdbRef(playerKey);
      } catch (cause) {
        recordError(cause);
        playerUrl =
          typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(playerFile)
            : `blob:ephemeral/${sceneId}/player`;
      }

      let width = 1024;
      let height = 1024;
      let previewSrc = playerUrl;
      let tiles: TilePyramidSpec | undefined;
      if (options.loadImage) {
        const loaded = await options.loadImage(playerUrl);
        width = loaded.width;
        height = loaded.height;
        if (loaded.img) {
          const tiled = maybeTileUploadedImage(loaded.img);
          previewSrc = tiled.previewSrc;
          tiles = tiled.tiles;
        }
      } else {
        const img = await loadImageFile(playerUrl);
        width = img.naturalWidth || img.width;
        height = img.naturalHeight || img.height;
        const tiled = maybeTileUploadedImage(img);
        previewSrc = tiled.previewSrc;
        tiles = tiled.tiles;
      }

      let gmSrc: string | undefined;
      let gmStorageRef: string | undefined;
      if (gmFile) {
        const gmKey = `${campaignId}/${sceneId}/gm`;
        try {
          gmSrc = await blobStore.put(gmKey, gmFile);
          gmStorageRef = keyToIdbRef(gmKey);
        } catch (cause) {
          recordError(cause);
          gmSrc =
            typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
              ? URL.createObjectURL(gmFile)
              : `blob:ephemeral/${sceneId}/gm`;
        }
      }

      // Auto-parse "(15x10)" or "(25x10)" grid hints from filename!
      const match = /\((\d+)\s*[x×]\s*(\d+)\)/i.exec(playerFile.name);
      const cols = match ? Math.max(2, Number(match[1])) : Math.round(width / 70);
      const isHex = /hex|六角|六边/i.test(playerFile.name);
      const sizePx = Math.max(20, width / Math.max(4, cols));
      const title = playerFile.name.replace(/\.[^.]+$/, "");

      const created: MapScene = {
        id: sceneId,
        folder,
        title,
        subtitle: `${width}×${height}${tiles ? ` · 已自动切片 (${tiles.cols}×${tiles.rows})` : ""}${gmSrc ? " · 含 GM 双底图" : ""}`,
        systemTag: match
          ? `自动网格 ${match[1]}×${match[2]}`
          : isHex
            ? "自定义 Hex"
            : "自定义地图",
        width,
        height,
        playerSrc: previewSrc,
        gmSrc,
        playerStorageRef,
        gmStorageRef,
        tiles,
        grid: {
          type: isHex ? "hex-even-r" : "square",
          sizePx,
          offsetX: 0,
          offsetY: 0,
          unitPerCell: isHex ? 1 : 5,
          unitLabel: isHex ? "hex" : "ft",
          opacity: 0.14,
          color: "#2b241c",
          measurement: isHex ? "hex" : "chebyshev",
        },
        fogEnabled: false,
        fogShapes: [],
        items: [],
      };
      pushHistory();
      scenes = [...scenes, created];
      activeSceneId = created.id;
      emit(true);
      return created;
    },
    resetActiveScene() {
      const def = DEFAULT_MAP_SCENES.find((s) => s.id === activeSceneId);
      if (!def) return;
      pushHistory(activeSceneId);
      const fresh = cloneScene(def);
      scenes = scenes.map((s) => (s.id === activeSceneId ? fresh : s));
      emit(true);
    },
    undo() {
      const prev = past.pop();
      if (!prev) return;
      future.push({ scenes: scenes.slice(), activeSceneId });
      scenes = prev.scenes;
      activeSceneId = prev.activeSceneId;
      emit(true);
    },
    redo() {
      const next = future.pop();
      if (!next) return;
      past.push({ scenes: scenes.slice(), activeSceneId });
      scenes = next.scenes;
      activeSceneId = next.activeSceneId;
      emit(true);
    },
    clearStorageError() {
      if (!storageError) return;
      storageError = null;
      emit(false);
    },
    exportBackupJson() {
      return serializeForStorage(scenes, activeSceneId);
    },
    whenReady() {
      return readyPromise;
    },
    dispose() {
      flushPersist(true);
      disposed = true;
      stopPingTimer();
      unregisterDiagnostics();
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", onPageHide);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (channel) {
        try {
          channel.close();
        } catch {}
        channel = null;
      }
      if (ownsBlobStore) {
        blobStore.revokeAll();
      }
      listeners.clear();
    },
  };
}
