import { DEFAULT_MAP_SCENES } from "./presets";
import {
  analyzeHtmlImageElementForLiving,
  createDefaultLivingLayer,
} from "./livingLayer";
import type {
  FogShape,
  MapGridConfig,
  MapItem,
  MapLightSource,
  MapLivingLayer,
  MapPing,
  MapScene,
  TacticalMapSnapshot,
  TilePyramidSpec,
} from "./types";

const STORAGE_PREFIX = "veilboard:tactical-maps:v1:";
const MAX_HISTORY = 50;

function cloneScenes(scenes: MapScene[]): MapScene[] {
  return scenes.map((s) => ({
    ...s,
    grid: { ...s.grid },
    // Keep memoryTiles reference intact if present on locally uploaded huge maps
    tiles: s.tiles ? { ...s.tiles } : undefined,
    fogShapes: s.fogShapes.map((f) => ({
      ...f,
      points: f.points.map((p) => ({ ...p })),
    })),
    living: s.living
      ? {
          ...s.living,
          lights: s.living.lights.map((lt) => ({ ...lt })),
          waterZones: s.living.waterZones.map((wz) => ({
            ...wz,
            points: wz.points.map((pt) => ({ ...pt })),
          })),
          walkers: s.living.walkers.map((wk) => ({
            ...wk,
            points: wk.points.map((pt) => ({ ...pt })),
          })),
        }
      : undefined,
    items: s.items.map((it) =>
      it.kind === "drawing"
        ? { ...it, points: it.points?.map((p) => ({ ...p })) }
        : it.kind === "token"
          ? { ...it, conditions: it.conditions ? [...it.conditions] : undefined }
          : { ...it },
    ),
  }));
}

function serializeForStorage(scenes: MapScene[], activeSceneId: string) {
  const persistable = scenes
    .filter((s) => !s.playerSrc.startsWith("blob:"))
    .map((s) => ({
      ...s,
      diorama: undefined,
      tiles: s.tiles
        ? {
            tileSize: s.tiles.tileSize,
            cols: s.tiles.cols,
            rows: s.tiles.rows,
            basePath: s.tiles.basePath,
          }
        : undefined,
    }));
  return JSON.stringify({ activeSceneId, scenes: persistable });
}

function loadInitialState(campaignId: string): {
  scenes: MapScene[];
  activeSceneId: string;
} {
  const defaults = cloneScenes(DEFAULT_MAP_SCENES);
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${campaignId}`);
    if (!raw) {
      return { scenes: defaults, activeSceneId: defaults[0].id };
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.scenes) || !parsed.scenes.length) {
      return { scenes: defaults, activeSceneId: defaults[0].id };
    }
    // Merge saved state over defaults so newly added built-in scenes always appear
    const savedById = new Map<string, MapScene>(
      parsed.scenes.map((s: MapScene) => [s.id, s]),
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
        living: saved.living
          ? {
              ...(def.living ??
                createDefaultLivingLayer(def.title, def.width, def.height)),
              ...saved.living,
              lights: Array.isArray(saved.living.lights)
                ? saved.living.lights
                : (def.living?.lights ?? []),
              waterZones: Array.isArray(saved.living.waterZones)
                ? saved.living.waterZones
                : (def.living?.waterZones ?? []),
              walkers: Array.isArray(saved.living.walkers)
                ? saved.living.walkers
                : (def.living?.walkers ?? []),
            }
          : def.living,
      };
    });
    for (const extra of savedById.values()) {
      merged.push(extra);
    }
    const activeSceneId = merged.some((s) => s.id === parsed.activeSceneId)
      ? parsed.activeSceneId
      : merged[0].id;
    return { scenes: merged, activeSceneId };
  } catch {
    return { scenes: defaults, activeSceneId: defaults[0].id };
  }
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

export interface TacticalMapStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): TacticalMapSnapshot;
  getActiveScene(): MapScene;
  setActiveScene(sceneId: string): void;
  updateGrid(patch: Partial<MapGridConfig>): void;
  setLiving(living: MapLivingLayer | undefined): void;
  updateLiving(patch: Partial<MapLivingLayer>, recordHistory?: boolean): void;
  addLight(light: MapLightSource): void;
  removeLight(lightId: string): void;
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
    autoLiving?: boolean,
  ): Promise<MapScene>;
  resetActiveScene(): void;
  undo(): void;
  redo(): void;
  dispose(): void;
}

export function createTacticalMapStore(campaignId: string): TacticalMapStore {
  const initial = loadInitialState(campaignId);
  let scenes = initial.scenes;
  let activeSceneId = initial.activeSceneId;
  let pings: MapPing[] = [];
  const past: Array<{ scenes: MapScene[]; activeSceneId: string }> = [];
  const future: Array<{ scenes: MapScene[]; activeSceneId: string }> = [];
  const listeners = new Set<() => void>();
  let disposed = false;

  let snapshot: TacticalMapSnapshot = {
    scenes,
    activeSceneId,
    canUndo: false,
    canRedo: false,
    pings,
  };

  function persist() {
    try {
      localStorage.setItem(
        `${STORAGE_PREFIX}${campaignId}`,
        serializeForStorage(scenes, activeSceneId),
      );
    } catch {
      // Ignore quota errors
    }
  }

  function emit(save = true) {
    if (disposed) return;
    if (save) persist();
    snapshot = {
      scenes,
      activeSceneId,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      pings,
    };
    listeners.forEach((fn) => fn());
  }

  function pushHistory() {
    past.push({ scenes: cloneScenes(scenes), activeSceneId });
    if (past.length > MAX_HISTORY) past.shift();
    future.length = 0;
  }

  function mutateActive(
    fn: (scene: MapScene) => MapScene,
    recordHistory = true,
  ) {
    if (recordHistory) pushHistory();
    scenes = scenes.map((s) => (s.id === activeSceneId ? fn(s) : s));
    emit(true);
  }

  // Prune expired pings every 500ms while pings exist
  const pingTimer = window.setInterval(() => {
    if (!pings.length) return;
    const cutoff = Date.now() - 2600;
    const next = pings.filter((p) => p.createdAt > cutoff);
    if (next.length !== pings.length) {
      pings = next;
      emit(false);
    }
  }, 400);

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return snapshot;
    },
    getActiveScene() {
      return scenes.find((s) => s.id === activeSceneId) ?? scenes[0];
    },
    setActiveScene(sceneId) {
      if (sceneId === activeSceneId) return;
      if (!scenes.some((s) => s.id === sceneId)) return;
      activeSceneId = sceneId;
      emit(true);
    },
    updateGrid(patch) {
      mutateActive((s) => ({ ...s, grid: { ...s.grid, ...patch } }), true);
    },
    setLiving(living) {
      mutateActive((s) => ({ ...s, living }), true);
    },
    updateLiving(patch, recordHistory = false) {
      mutateActive(
        (s) => ({
          ...s,
          living: {
            ...(s.living ?? createDefaultLivingLayer(s.title, s.width, s.height)),
            ...patch,
          },
        }),
        recordHistory,
      );
    },
    addLight(light) {
      mutateActive((s) => {
        const base =
          s.living ?? createDefaultLivingLayer(s.title, s.width, s.height);
        return {
          ...s,
          living: {
            ...base,
            enabled: true,
            lights: [...base.lights, light],
          },
        };
      }, true);
    },
    removeLight(lightId) {
      mutateActive((s) => {
        if (!s.living) return s;
        return {
          ...s,
          living: {
            ...s.living,
            lights: s.living.lights.filter((lt) => lt.id !== lightId),
          },
        };
      }, true);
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
      emit(false);
    },
    async importLocalMap(
      playerFile,
      gmFile = null,
      folder = "自定义导入",
      autoLiving = true,
    ) {
      const playerUrl = URL.createObjectURL(playerFile);
      const img = await loadImageFile(playerUrl);
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      const { previewSrc, tiles } = maybeTileUploadedImage(img);
      const gmSrc = gmFile ? URL.createObjectURL(gmFile) : undefined;

      // Auto-parse "(15x10)" or "(25x10)" grid hints from filename!
      const match = /\((\d+)\s*[x×]\s*(\d+)\)/i.exec(playerFile.name);
      const cols = match ? Math.max(2, Number(match[1])) : Math.round(width / 70);
      const isHex = /hex|六角|六边/i.test(playerFile.name);
      const sizePx = Math.max(20, width / Math.max(4, cols));
      const title = playerFile.name.replace(/\.[^.]+$/, "");
      const living = autoLiving
        ? analyzeHtmlImageElementForLiving(img, width, height, title)
        : undefined;

      const created: MapScene = {
        id: `custom-${Date.now()}`,
        folder,
        title,
        subtitle: `${width}×${height}${tiles ? ` · 已自动切片 (${tiles.cols}×${tiles.rows})` : ""}${gmSrc ? " · 含 GM 双底图" : ""}${living ? " · 已启活地图改造" : ""}`,
        systemTag: match
          ? `自动网格 ${match[1]}×${match[2]}`
          : isHex
            ? "自定义 Hex"
            : "自定义地图",
        width,
        height,
        living,
        playerSrc: previewSrc,
        gmSrc,
        tiles,
        grid: {
          type: isHex ? "hex-even-r" : "square",
          sizePx,
          offsetX: 0,
          offsetY: 0,
          unitPerCell: isHex ? 1 : 5,
          unitLabel: isHex ? "hex" : "ft",
          opacity: 0.14,
          color: "#fff4d6",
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
      pushHistory();
      const fresh = cloneScenes([def])[0];
      scenes = scenes.map((s) => (s.id === activeSceneId ? fresh : s));
      emit(true);
    },
    undo() {
      const prev = past.pop();
      if (!prev) return;
      future.push({ scenes: cloneScenes(scenes), activeSceneId });
      scenes = prev.scenes;
      activeSceneId = prev.activeSceneId;
      emit(true);
    },
    redo() {
      const next = future.pop();
      if (!next) return;
      past.push({ scenes: cloneScenes(scenes), activeSceneId });
      scenes = next.scenes;
      activeSceneId = next.activeSceneId;
      emit(true);
    },
    dispose() {
      disposed = true;
      window.clearInterval(pingTimer);
      listeners.clear();
    },
  };
}
