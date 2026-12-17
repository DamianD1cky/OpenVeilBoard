import {
  getTextureCopySecurityErrorCount,
  registerTacticalMapDiagnostics,
  type TacticalMapDiagnosticsSlice,
} from "../../lib/diagnosticsRegistry.ts";
import { isPointRevealedByFog } from "./fogMath.ts";
import {
  createLocalTacticalMapRepository,
  hasLegacyLocalMapsToMigrate,
  markLegacyLocalMapsMigrated,
  readLegacyLocalMaps,
} from "./localTacticalMapRepository.ts";
import { DEFAULT_MAP_SCENES } from "./presets.ts";
import type {
  DrawingItem,
  FogShape,
  LegacyTacticalMapSceneInput,
  MapGridConfig,
  MapItem,
  MapPing,
  MapScene,
  PinItem,
  SaveTacticalMapBodyInput,
  TacticalMapRepository,
  TacticalMapSceneDetail,
  TacticalMapSceneHeader,
  TacticalMapSnapshot,
  TokenItem,
  UpdateTacticalMapScenePatch,
} from "./types.ts";

const MAX_HISTORY = 50;
const DRAG_BROADCAST_INTERVAL_MS = 84; // <= 12 Hz
const PING_TTL_MS = 2600;
const PING_SWEEP_INTERVAL_MS = 400;
const MAX_LEGACY_IMPORT_SCENES = 15;

export function createTacticalEntityId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const rand = Math.floor(Math.random() * 16);
    const value = ch === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

interface BodySnapshot {
  sceneId: string;
  fogEnabled: boolean;
  fogShapes: FogShape[];
  drawings: DrawingItem[];
  pins: PinItem[];
}

function cloneFogShapes(shapes: readonly FogShape[]): FogShape[] {
  return shapes.map((shape) => ({
    ...shape,
    points: shape.points.map((pt) => ({ ...pt })),
  }));
}

function cloneDrawings(drawings: readonly DrawingItem[]): DrawingItem[] {
  return drawings.map((drawing) => ({
    ...drawing,
    points: drawing.points?.map((pt) => ({ ...pt })),
  }));
}

function clonePins(pins: readonly PinItem[]): PinItem[] {
  return pins.map((pin) => ({ ...pin }));
}

function captureSceneBody(scene: MapScene): BodySnapshot {
  const drawings = scene.items.filter(
    (item): item is DrawingItem => item.kind === "drawing",
  );
  const pins = scene.items.filter(
    (item): item is PinItem => item.kind === "pin",
  );
  return {
    sceneId: scene.id,
    fogEnabled: Boolean(scene.fogEnabled),
    fogShapes: cloneFogShapes(scene.fogShapes),
    drawings: cloneDrawings(drawings),
    pins: clonePins(pins),
  };
}

function extractBodyPayload(scene: MapScene): SaveTacticalMapBodyInput {
  const drawings = scene.items.filter(
    (item): item is DrawingItem => item.kind === "drawing",
  );
  const pins = scene.items.filter(
    (item): item is PinItem => item.kind === "pin",
  );
  return {
    gmImagePath: scene.gmImagePath ?? null,
    fogEnabled: Boolean(scene.fogEnabled),
    fogShapes: cloneFogShapes(
      scene.fogShapes.filter((shape) => shape.shape === "rect"),
    ),
    drawings: cloneDrawings(drawings),
    pins: clonePins(pins),
  };
}

function headerToScene(
  header: TacticalMapSceneHeader,
  existing?: MapScene,
): MapScene {
  return {
    id: header.id,
    sortOrder: header.sortOrder,
    folder: header.folder,
    title: header.title,
    subtitle: header.subtitle,
    systemTag: header.systemTag,
    width: header.width,
    height: header.height,
    playerSrc: header.playerImagePath,
    playerImagePath: header.playerImagePath,
    gmSrc: existing?.gmSrc,
    gmImagePath: existing?.gmImagePath ?? null,
    isUnlocked: header.isUnlocked,
    bodyRevision: header.bodyRevision,
    legacyClientId: header.legacyClientId,
    bodyLoaded: existing?.bodyLoaded ?? false,
    grid: { ...header.grid },
    fogEnabled: existing?.fogEnabled ?? false,
    fogShapes: existing?.fogShapes ?? [],
    items: existing?.items ?? [],
  };
}

function detailToScene(detail: TacticalMapSceneDetail): MapScene {
  const { scene, body, tokens } = detail;
  return {
    id: scene.id,
    sortOrder: scene.sortOrder,
    folder: scene.folder,
    title: scene.title,
    subtitle: scene.subtitle,
    systemTag: scene.systemTag,
    width: scene.width,
    height: scene.height,
    playerSrc: scene.playerImagePath,
    playerImagePath: scene.playerImagePath,
    gmSrc: body.gmImagePath ?? undefined,
    gmImagePath: body.gmImagePath,
    isUnlocked: scene.isUnlocked,
    bodyRevision: scene.bodyRevision,
    legacyClientId: scene.legacyClientId,
    bodyLoaded: true,
    grid: { ...scene.grid },
    fogEnabled: body.fogEnabled,
    fogShapes: cloneFogShapes(body.fogShapes),
    items: [
      ...cloneDrawings(body.drawings),
      ...tokens.map((token) => ({
        ...token,
        conditions: token.conditions ? [...token.conditions] : [],
      })),
      ...clonePins(body.pins),
    ],
  };
}

function isAuthDeniedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /TOKEN_NOT_OWNED|SCENE_LOCKED|FORBIDDEN|NOT_MEMBER|CAMPAIGN_ROLE_REQUIRED/.test(
    message,
  );
}

function formatTacticalError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (message.includes("TOKEN_NOT_OWNED")) return "该棋子未分配给你或已锁定";
  if (message.includes("SCENE_LOCKED")) return "该地图尚未向玩家开放";
  if (message.includes("FOG_BLOCKED")) return "无法拖入未揭示的战争迷雾区域";
  if (message.includes("TOKEN_CONFLICT")) return "棋子已被他人移动，已自动同步最新位置";
  if (message.includes("OUT_OF_BOUNDS")) return "坐标超出地图边界";
  if (message.includes("MAP_BODY_CONFLICT")) return "地图标注已被其他端更新，已刷新";
  if (message.includes("MAP_LIMIT_REACHED")) return "单个房间最多保存 15 张战术地图";
  if (message.includes("TOO_LARGE")) return "地图数据超出体积或数量上限";
  if (message.includes("FORBIDDEN")) return "当前权限不足，无法执行此操作";
  return message || "战术地图同步失败";
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  const mimeType = mimeMatch ? mimeMatch[1] : "application/octet-stream";
  if (/;base64/i.test(header)) {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let idx = 0; idx < binary.length; idx++) {
      bytes[idx] = binary.charCodeAt(idx);
    }
    return new Blob([bytes], { type: mimeType });
  }
  return new Blob([decodeURIComponent(body)], { type: mimeType });
}

async function resolveLegacySourceToBlob(
  src: string | undefined,
  fetchBlob?: (url: string) => Promise<Blob>,
): Promise<Blob | null> {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith("blob:")) return null;
  if (trimmed.startsWith("data:")) {
    try {
      return dataUrlToBlob(trimmed);
    } catch {
      return null;
    }
  }
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/")
  ) {
    try {
      if (fetchBlob) return await fetchBlob(trimmed);
      const response = await fetch(trimmed);
      if (!response.ok) return null;
      return await response.blob();
    } catch {
      return null;
    }
  }
  return null;
}

export interface TacticalMapStoreOptions {
  campaignId: string;
  repository?: TacticalMapRepository;
  isGm?: boolean;
  currentUserId?: string;
  playerPreview?: boolean;
  storage?: Storage | null;
  fetchBlob?: (url: string) => Promise<Blob>;
  now?: () => number;
  registerDiagnostics?: boolean;
}

export interface LegacyImportSummary {
  importedCount: number;
  skippedCount: number;
  uploadedImages: number;
  skippedBrokenImages: number;
}

export type CanvasDiagnosticsProvider = () => Partial<TacticalMapDiagnosticsSlice>;

export interface TacticalMapStore {
  readonly repository: TacticalMapRepository;
  subscribe(listener: () => void): () => void;
  getSnapshot(): TacticalMapSnapshot;
  getActiveScene(): MapScene | null;
  setOpen(open: boolean): void;
  updateActor(actor: {
    isGm?: boolean;
    currentUserId?: string;
    playerPreview?: boolean;
  }): void;
  refreshCatalog(): Promise<void>;
  ensureSceneLoaded(sceneId: string, force?: boolean): Promise<void>;
  setActiveScene(sceneId: string): void;
  updateSceneMeta(sceneId: string, patch: UpdateTacticalMapScenePatch): void;
  toggleSceneUnlocked(sceneId: string, isUnlocked: boolean): void;
  removeScene(sceneId: string): void;
  updateGrid(patch: Partial<MapGridConfig>): void;
  addItem(item: MapItem): void;
  updateItem(id: string, patch: Partial<MapItem>, recordHistory?: boolean): void;
  updateItems(
    updates: Array<{ id: string; patch: Partial<MapItem> }>,
    recordHistory?: boolean,
  ): void;
  moveItems(updates: Array<{ id: string; x: number; y: number }>): Promise<void>;
  removeItems(ids: string[]): void;
  setFogEnabled(enabled: boolean): void;
  addFogShape(shape: FogShape): void;
  clearFog(): void;
  broadcastTokenDrag(tokenId: string, x: number, y: number): void;
  getRemoteTokenPreviews(): Record<string, { x: number; y: number }>;
  pushPing(x: number, y: number, color: string, sender: string): void;
  importLocalMap(
    playerFile: File,
    gmFile?: File | null,
    folder?: string,
  ): Promise<MapScene>;
  replaceSceneImage(
    sceneId: string,
    kind: "player" | "gm",
    file: Blob,
  ): Promise<void>;
  importLegacyLocalMaps(): Promise<LegacyImportSummary>;
  resolveImageUrl(path: string): Promise<string>;
  evictImageUrl(path: string): void;
  setCanvasDiagnosticsProvider(
    provider: CanvasDiagnosticsProvider | null,
  ): () => void;
  getDiagnostics(): TacticalMapDiagnosticsSlice;
  resetActiveScene(): void;
  undo(): void;
  redo(): void;
  clearError(): void;
  dispose(): void;
}

export function createTacticalMapStore(
  input: string | TacticalMapStoreOptions,
): TacticalMapStore {
  const opts: TacticalMapStoreOptions =
    typeof input === "string" ? { campaignId: input } : input;
  const campaignId = opts.campaignId;
  const repository =
    opts.repository ??
    createLocalTacticalMapRepository(campaignId, { storage: opts.storage });
  const now = opts.now ?? (() => Date.now());

  let isGm = opts.isGm ?? true;
  let currentUserId = opts.currentUserId ?? "";
  let playerPreview = Boolean(opts.playerPreview);
  let isOpen = repository.mode === "local";
  let catalogLoaded = false;
  let catalogStale = false;
  let loading = false;
  let error: string | null = null;
  let legacyImporting = false;
  let scenes: MapScene[] = [];
  let activeSceneId = "";
  let pings: MapPing[] = [];
  let remoteTokenPreviews: Record<string, { x: number; y: number }> = {};

  // Separated body-only Undo/Redo history (NEVER snapshots tokens!)
  const bodyUndoStack: BodySnapshot[] = [];
  const bodyRedoStack: BodySnapshot[] = [];

  // Diagnostics & sync tracking
  let lastCatalogRev = 0;
  let lastBodyRev = 0;
  let lastTokensRev = 0;
  let pendingMoveCount = 0;
  let authDeniedCount = 0;
  let canvasDiagnosticsProvider: CanvasDiagnosticsProvider | null = null;

  // Sequential per-scene body save queue so bodyRevision increments cleanly
  const bodySaveChains = new Map<string, Promise<void>>();
  const lastDragBroadcastAt = new Map<string, number>();
  const listeners = new Set<() => void>();
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  function effectiveAsPlayer(): boolean {
    return !isGm || playerPreview;
  }

  function computeLegacyStatus(): { available: boolean; count: number } {
    if (repository.mode !== "supabase") {
      return { available: false, count: 0 };
    }
    const available = hasLegacyLocalMapsToMigrate(campaignId, opts.storage);
    if (!available) return { available: false, count: 0 };
    const legacy = readLegacyLocalMaps(campaignId, opts.storage);
    return { available: legacy.length > 0, count: legacy.length };
  }

  const initialLegacy = computeLegacyStatus();

  let snapshot: TacticalMapSnapshot = {
    scenes,
    activeSceneId,
    canUndo: false,
    canRedo: false,
    pings,
    repositoryMode: repository.mode,
    loading,
    error,
    legacyImportAvailable: initialLegacy.available,
    legacyImportCount: initialLegacy.count,
    legacyImporting,
  };

  function hasUndoForActive(): boolean {
    return bodyUndoStack.some((entry) => entry.sceneId === activeSceneId);
  }

  function hasRedoForActive(): boolean {
    return bodyRedoStack.some((entry) => entry.sceneId === activeSceneId);
  }

  function emit() {
    if (disposed) return;
    const legacy = computeLegacyStatus();
    snapshot = {
      scenes,
      activeSceneId,
      canUndo: hasUndoForActive(),
      canRedo: hasRedoForActive(),
      pings,
      repositoryMode: repository.mode,
      loading,
      error,
      legacyImportAvailable: legacy.available,
      legacyImportCount: legacy.count,
      legacyImporting,
    };
    listeners.forEach((fn) => fn());
  }

  function stopPingTimer() {
    if (pingTimer !== null) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function ensurePingTimer() {
    if (disposed || pingTimer !== null || pings.length === 0) return;
    pingTimer = setInterval(() => {
      if (disposed) {
        stopPingTimer();
        return;
      }
      const cutoff = now() - PING_TTL_MS;
      const next = pings.filter((ping) => ping.createdAt > cutoff);
      if (next.length !== pings.length) {
        pings = next;
        if (pings.length === 0) {
          stopPingTimer();
        }
        emit();
      }
    }, PING_SWEEP_INTERVAL_MS);
  }

  function pushBodyHistory(scene: MapScene) {
    bodyUndoStack.push(captureSceneBody(scene));
    if (bodyUndoStack.length > MAX_HISTORY) {
      bodyUndoStack.shift();
    }
    // Clear redo entries for this scene
    for (let idx = bodyRedoStack.length - 1; idx >= 0; idx--) {
      if (bodyRedoStack[idx].sceneId === scene.id) {
        bodyRedoStack.splice(idx, 1);
      }
    }
  }

  function getActiveSceneInternal(): MapScene | null {
    return scenes.find((scene) => scene.id === activeSceneId) ?? scenes[0] ?? null;
  }

  function queueBodySave(sceneId: string): Promise<void> {
    const previous = bodySaveChains.get(sceneId) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(async () => {
        if (disposed) return;
        const current = scenes.find((scene) => scene.id === sceneId);
        if (!current) return;
        const expectedRev = current.bodyRevision ?? 1;
        const payload = extractBodyPayload(current);
        try {
          const result = await repository.saveSceneBody(
            sceneId,
            expectedRev,
            payload,
          );
          if (disposed) return;
          scenes = scenes.map((scene) =>
            scene.id === sceneId
              ? { ...scene, bodyRevision: result.bodyRevision }
              : scene,
          );
          if (result.supersededPaths.length) {
            void repository.removeStoragePaths(result.supersededPaths);
          }
          emit();
        } catch (cause) {
          if (disposed) return;
          if (isAuthDeniedError(cause)) authDeniedCount += 1;
          error = formatTacticalError(cause);
          emit();
          await ensureSceneLoaded(sceneId, true);
        }
      });
    bodySaveChains.set(sceneId, next);
    return next;
  }

  async function refreshCatalog(): Promise<void> {
    if (disposed) return;
    loading = true;
    emit();
    try {
      const headers = await repository.listScenes(effectiveAsPlayer());
      if (disposed) return;
      const existingById = new Map(scenes.map((scene) => [scene.id, scene]));
      scenes = headers.map((header) =>
        headerToScene(header, existingById.get(header.id)),
      );
      if (!scenes.some((scene) => scene.id === activeSceneId)) {
        activeSceneId = scenes[0]?.id ?? "";
      }
      catalogLoaded = true;
      catalogStale = false;
      error = null;
    } catch (cause) {
      if (disposed) return;
      if (isAuthDeniedError(cause)) authDeniedCount += 1;
      error = formatTacticalError(cause);
    } finally {
      if (!disposed) {
        loading = false;
        emit();
      }
    }
    if (!disposed && isOpen && activeSceneId) {
      const active = scenes.find((scene) => scene.id === activeSceneId);
      if (active && !active.bodyLoaded) {
        await ensureSceneLoaded(activeSceneId);
      }
    }
  }

  async function ensureSceneLoaded(
    sceneId: string,
    force = false,
  ): Promise<void> {
    if (disposed || !sceneId) return;
    const existing = scenes.find((scene) => scene.id === sceneId);
    if (existing?.bodyLoaded && !force) return;
    try {
      const detail = await repository.getSceneDetail(
        sceneId,
        effectiveAsPlayer(),
      );
      if (disposed) return;
      if (!detail) {
        scenes = scenes.filter((scene) => scene.id !== sceneId);
        if (activeSceneId === sceneId) {
          activeSceneId = scenes[0]?.id ?? "";
        }
        emit();
        return;
      }
      const hydrated = detailToScene(detail);
      const existsInList = scenes.some((scene) => scene.id === sceneId);
      scenes = existsInList
        ? scenes.map((scene) => (scene.id === sceneId ? hydrated : scene))
        : [...scenes, hydrated];
      if (!activeSceneId) activeSceneId = sceneId;
      remoteTokenPreviews = {};
      emit();
    } catch (cause) {
      if (disposed) return;
      if (isAuthDeniedError(cause)) authDeniedCount += 1;
      error = formatTacticalError(cause);
      emit();
    }
  }

  async function refreshActiveTokens(sceneId: string): Promise<void> {
    if (disposed || !sceneId) return;
    try {
      const tokens = await repository.listTokens(sceneId, effectiveAsPlayer());
      if (disposed) return;
      scenes = scenes.map((scene) => {
        if (scene.id !== sceneId) return scene;
        const nonTokens = scene.items.filter((item) => item.kind !== "token");
        return {
          ...scene,
          items: [...nonTokens, ...tokens],
        };
      });
      for (const token of tokens) {
        if (remoteTokenPreviews[token.id]) {
          const nextPreviews = { ...remoteTokenPreviews };
          delete nextPreviews[token.id];
          remoteTokenPreviews = nextPreviews;
        }
      }
      emit();
    } catch (cause) {
      if (disposed) return;
      if (isAuthDeniedError(cause)) authDeniedCount += 1;
      error = formatTacticalError(cause);
      emit();
    }
  }

  function buildDiagnostics(): TacticalMapDiagnosticsSlice {
    const revs = repository.getSyncRevisions();
    const canvasSlice = canvasDiagnosticsProvider
      ? canvasDiagnosticsProvider()
      : null;
    return {
      activeSceneId: activeSceneId || null,
      repositoryMode: repository.mode,
      bodyRev: Math.max(lastBodyRev, revs.bodyRev),
      tokensRev: Math.max(lastTokensRev, revs.tokensRev),
      pendingMoveCount,
      imageCacheSize: canvasSlice?.imageCacheSize ?? 0,
      imageErrorCount: canvasSlice?.imageErrorCount ?? 0,
      textureCopySecurityErrorCount: getTextureCopySecurityErrorCount(),
      authDeniedCount,
      viewport: canvasSlice?.viewport,
      tokens: canvasSlice?.tokens,
      lastBlockedNotice: canvasSlice?.lastBlockedNotice ?? error,
    };
  }

  const unregisterDiagnostics =
    opts.registerDiagnostics === false
      ? () => {}
      : registerTacticalMapDiagnostics(() => buildDiagnostics());

  const unsubscribeRepo = repository.subscribe({
    onSync(event) {
      if (disposed) return;
      const catalogChanged = event.catalogRev > lastCatalogRev;
      const bodyChanged = event.bodyRev > lastBodyRev;
      const tokensChanged = event.tokensRev > lastTokensRev;
      lastCatalogRev = Math.max(lastCatalogRev, event.catalogRev);
      lastBodyRev = Math.max(lastBodyRev, event.bodyRev);
      lastTokensRev = Math.max(lastTokensRev, event.tokensRev);

      if (!isOpen) {
        if (catalogChanged) catalogStale = true;
        return;
      }
      if (catalogChanged) {
        void refreshCatalog().then(() => {
          if (!disposed && activeSceneId) {
            void ensureSceneLoaded(activeSceneId, true);
          }
        });
        return;
      }
      if (
        bodyChanged &&
        activeSceneId &&
        (!event.updatedSceneId || event.updatedSceneId === activeSceneId)
      ) {
        void ensureSceneLoaded(activeSceneId, true);
        return;
      }
      if (
        tokensChanged &&
        activeSceneId &&
        (!event.updatedSceneId || event.updatedSceneId === activeSceneId)
      ) {
        void refreshActiveTokens(activeSceneId);
      }
    },
    onTokenDrag(payload) {
      if (disposed) return;
      if (payload.senderId && payload.senderId === currentUserId) return;
      if (payload.sceneId !== activeSceneId) return;
      remoteTokenPreviews = {
        ...remoteTokenPreviews,
        [payload.tokenId]: { x: payload.x, y: payload.y },
      };
      emit();
    },
    onPing(payload) {
      if (disposed) return;
      if (payload.senderId && payload.senderId === currentUserId) return;
      if (payload.sceneId !== activeSceneId) return;
      const ping: MapPing = {
        id: createTacticalEntityId(),
        x: payload.x,
        y: payload.y,
        color: payload.color,
        sender: payload.sender,
        createdAt: now(),
      };
      pings = [...pings, ping];
      ensurePingTimer();
      emit();
    },
    onReconnect() {
      if (disposed) return;
      if (!isOpen) {
        catalogStale = true;
        return;
      }
      void refreshCatalog().then(() => {
        if (!disposed && activeSceneId) {
          void ensureSceneLoaded(activeSceneId, true);
        }
      });
    },
  });

  // Eagerly hydrate lightweight local repository immediately (zero network)
  if (repository.mode === "local") {
    void refreshCatalog();
  }

  function mutateActiveBody(
    mutator: (scene: MapScene) => MapScene,
    recordHistory = true,
  ) {
    const active = getActiveSceneInternal();
    if (!active) return;
    if (recordHistory) pushBodyHistory(active);
    scenes = scenes.map((scene) =>
      scene.id === active.id ? mutator(scene) : scene,
    );
    emit();
    void queueBodySave(active.id);
  }

  const store: TacticalMapStore = {
    repository,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    getSnapshot() {
      return snapshot;
    },

    getActiveScene() {
      return getActiveSceneInternal();
    },

    setOpen(open) {
      const changed = isOpen !== open;
      isOpen = open;
      if (open && (!catalogLoaded || catalogStale)) {
        void refreshCatalog();
      } else if (open && activeSceneId) {
        const active = scenes.find((scene) => scene.id === activeSceneId);
        if (active && !active.bodyLoaded) {
          void ensureSceneLoaded(activeSceneId);
        }
      } else if (changed && !open) {
        remoteTokenPreviews = {};
      }
    },

    updateActor(actor) {
      const prevAsPlayer = effectiveAsPlayer();
      if (actor.isGm !== undefined) isGm = actor.isGm;
      if (actor.currentUserId !== undefined) currentUserId = actor.currentUserId;
      if (actor.playerPreview !== undefined) playerPreview = actor.playerPreview;
      const nextAsPlayer = effectiveAsPlayer();
      if (prevAsPlayer !== nextAsPlayer && isOpen) {
        void refreshCatalog().then(() => {
          if (!disposed && activeSceneId) {
            void ensureSceneLoaded(activeSceneId, true);
          }
        });
      }
    },

    refreshCatalog,
    ensureSceneLoaded,

    setActiveScene(sceneId) {
      if (sceneId === activeSceneId) return;
      if (!scenes.some((scene) => scene.id === sceneId)) return;
      activeSceneId = sceneId;
      remoteTokenPreviews = {};
      emit();
      const target = scenes.find((scene) => scene.id === sceneId);
      if (target && !target.bodyLoaded) {
        void ensureSceneLoaded(sceneId);
      }
    },

    updateSceneMeta(sceneId, patch) {
      const target = scenes.find((scene) => scene.id === sceneId);
      if (!target) return;
      scenes = scenes.map((scene) =>
        scene.id === sceneId
          ? {
              ...scene,
              ...patch,
              grid: patch.grid ? { ...scene.grid, ...patch.grid } : scene.grid,
            }
          : scene,
      );
      emit();
      void repository
        .updateScene(sceneId, patch)
        .then((result) => {
          if (disposed) return;
          scenes = scenes.map((scene) =>
            scene.id === sceneId ? headerToScene(result.scene, scene) : scene,
          );
          if (result.supersededPaths.length) {
            void repository.removeStoragePaths(result.supersededPaths);
          }
          emit();
        })
        .catch((cause) => {
          if (disposed) return;
          if (isAuthDeniedError(cause)) authDeniedCount += 1;
          error = formatTacticalError(cause);
          emit();
          void refreshCatalog();
        });
    },

    toggleSceneUnlocked(sceneId, isUnlocked) {
      store.updateSceneMeta(sceneId, { isUnlocked });
    },

    removeScene(sceneId) {
      if (!scenes.some((scene) => scene.id === sceneId)) return;
      scenes = scenes.filter((scene) => scene.id !== sceneId);
      if (activeSceneId === sceneId) {
        activeSceneId = scenes[0]?.id ?? "";
      }
      emit();
      void repository
        .deleteScene(sceneId)
        .then((result) => {
          if (result.supersededPaths.length) {
            void repository.removeStoragePaths(result.supersededPaths);
          }
          if (!disposed && activeSceneId) {
            const active = scenes.find((scene) => scene.id === activeSceneId);
            if (active && !active.bodyLoaded) {
              void ensureSceneLoaded(activeSceneId);
            }
          }
        })
        .catch((cause) => {
          if (disposed) return;
          if (isAuthDeniedError(cause)) authDeniedCount += 1;
          error = formatTacticalError(cause);
          emit();
          void refreshCatalog();
        });
    },

    updateGrid(patch) {
      const active = getActiveSceneInternal();
      if (!active) return;
      const nextGrid: MapGridConfig = { ...active.grid, ...patch };
      store.updateSceneMeta(active.id, { grid: nextGrid });
    },

    addItem(item) {
      const active = getActiveSceneInternal();
      if (!active) return;
      const withUuid: MapItem = {
        ...item,
        id:
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            item.id,
          )
            ? item.id
            : createTacticalEntityId(),
      };
      if (withUuid.kind === "token") {
        const tokenItem: TokenItem = { ...withUuid, revision: 1 };
        scenes = scenes.map((scene) =>
          scene.id === active.id
            ? { ...scene, items: [...scene.items, tokenItem] }
            : scene,
        );
        emit();
        void repository
          .upsertToken(active.id, tokenItem)
          .then((saved) => {
            if (disposed) return;
            scenes = scenes.map((scene) =>
              scene.id === active.id
                ? {
                    ...scene,
                    items: scene.items.map((entry) =>
                      entry.id === tokenItem.id ? saved : entry,
                    ),
                  }
                : scene,
            );
            emit();
          })
          .catch((cause) => {
            if (disposed) return;
            if (isAuthDeniedError(cause)) authDeniedCount += 1;
            error = formatTacticalError(cause);
            emit();
            void refreshActiveTokens(active.id);
          });
        return;
      }
      mutateActiveBody(
        (scene) => ({ ...scene, items: [...scene.items, withUuid] }),
        true,
      );
    },

    updateItem(id, patch, recordHistory = true) {
      store.updateItems([{ id, patch }], recordHistory);
    },

    updateItems(updates, recordHistory = true) {
      const active = getActiveSceneInternal();
      if (!active || !updates.length) return;
      const patchMap = new Map(updates.map((entry) => [entry.id, entry.patch]));
      const touchedTokens: TokenItem[] = [];
      let touchedBody = false;

      for (const item of active.items) {
        const patch = patchMap.get(item.id);
        if (!patch) continue;
        if (item.kind === "token") {
          touchedTokens.push({ ...item, ...(patch as Partial<TokenItem>) });
        } else {
          touchedBody = true;
        }
      }

      if (touchedBody && recordHistory) {
        pushBodyHistory(active);
      }

      scenes = scenes.map((scene) => {
        if (scene.id !== active.id) return scene;
        return {
          ...scene,
          items: scene.items.map((item) => {
            const patch = patchMap.get(item.id);
            return patch ? ({ ...item, ...patch } as MapItem) : item;
          }),
        };
      });
      emit();

      if (touchedBody) {
        void queueBodySave(active.id);
      }

      for (const token of touchedTokens) {
        void repository
          .upsertToken(active.id, token)
          .then((saved) => {
            if (disposed) return;
            scenes = scenes.map((scene) =>
              scene.id === active.id
                ? {
                    ...scene,
                    items: scene.items.map((entry) =>
                      entry.id === saved.id ? saved : entry,
                    ),
                  }
                : scene,
            );
            emit();
          })
          .catch((cause) => {
            if (disposed) return;
            if (isAuthDeniedError(cause)) authDeniedCount += 1;
            error = formatTacticalError(cause);
            emit();
            void refreshActiveTokens(active.id);
          });
      }
    },

    async moveItems(updates) {
      const active = getActiveSceneInternal();
      if (!active || !updates.length) return;
      const updateMap = new Map(updates.map((entry) => [entry.id, entry]));
      const tokenMoves: Array<{
        token: TokenItem;
        x: number;
        y: number;
      }> = [];
      const bodyUpdates: Array<{ id: string; patch: Partial<MapItem> }> = [];

      for (const item of active.items) {
        const move = updateMap.get(item.id);
        if (!move) continue;
        if (item.kind === "token") {
          tokenMoves.push({ token: item, x: move.x, y: move.y });
        } else {
          bodyUpdates.push({ id: item.id, patch: { x: move.x, y: move.y } });
        }
      }

      if (bodyUpdates.length > 0) {
        store.updateItems(bodyUpdates, true);
      }
      if (tokenMoves.length === 0) return;

      // Optimistic token coordinate update
      scenes = scenes.map((scene) => {
        if (scene.id !== active.id) return scene;
        return {
          ...scene,
          items: scene.items.map((item) => {
            if (item.kind !== "token") return item;
            const move = updateMap.get(item.id);
            return move ? { ...item, x: move.x, y: move.y } : item;
          }),
        };
      });
      pendingMoveCount += tokenMoves.length;
      emit();

      let needsTokenRefresh = false;
      await Promise.all(
        tokenMoves.map(async ({ token, x, y }) => {
          try {
            const saved = await repository.moveToken(
              token.id,
              x,
              y,
              token.revision ?? 1,
            );
            if (disposed) return;
            scenes = scenes.map((scene) =>
              scene.id === active.id
                ? {
                    ...scene,
                    items: scene.items.map((entry) =>
                      entry.id === saved.id ? saved : entry,
                    ),
                  }
                : scene,
            );
          } catch (cause) {
            if (disposed) return;
            if (isAuthDeniedError(cause)) authDeniedCount += 1;
            error = formatTacticalError(cause);
            needsTokenRefresh = true;
          } finally {
            pendingMoveCount = Math.max(0, pendingMoveCount - 1);
          }
        }),
      );
      if (disposed) return;
      emit();
      if (needsTokenRefresh) {
        await refreshActiveTokens(active.id);
      }
    },

    removeItems(ids) {
      const active = getActiveSceneInternal();
      if (!active || !ids.length) return;
      const idSet = new Set(ids);
      const removedTokens = active.items.filter(
        (item): item is TokenItem => item.kind === "token" && idSet.has(item.id),
      );
      const removedBody = active.items.some(
        (item) => item.kind !== "token" && idSet.has(item.id),
      );

      if (removedBody) {
        pushBodyHistory(active);
      }
      scenes = scenes.map((scene) =>
        scene.id === active.id
          ? { ...scene, items: scene.items.filter((item) => !idSet.has(item.id)) }
          : scene,
      );
      emit();

      if (removedBody) {
        void queueBodySave(active.id);
      }
      for (const token of removedTokens) {
        void repository.deleteToken(token.id).catch((cause) => {
          if (disposed) return;
          if (isAuthDeniedError(cause)) authDeniedCount += 1;
          error = formatTacticalError(cause);
          emit();
          void refreshActiveTokens(active.id);
        });
      }
    },

    setFogEnabled(enabled) {
      mutateActiveBody((scene) => ({ ...scene, fogEnabled: enabled }), true);
    },

    addFogShape(shape) {
      const withUuid: FogShape = {
        ...shape,
        id: createTacticalEntityId(),
        shape: "rect",
      };
      mutateActiveBody(
        (scene) => ({
          ...scene,
          fogEnabled: true,
          fogShapes: [...scene.fogShapes, withUuid],
        }),
        true,
      );
    },

    clearFog() {
      mutateActiveBody((scene) => ({ ...scene, fogShapes: [] }), true);
    },

    broadcastTokenDrag(tokenId, x, y) {
      const active = getActiveSceneInternal();
      if (!active || active.isUnlocked === false) return;
      const token = active.items.find(
        (item): item is TokenItem =>
          item.kind === "token" && item.id === tokenId,
      );
      if (!token) return;
      // Strict privacy gate: NEVER broadcast hidden tokens or tokens inside unrevealed fog
      if (token.hidden) return;
      if (active.fogEnabled) {
        const startRevealed = isPointRevealedByFog(
          token.x,
          token.y,
          true,
          active.fogShapes,
        );
        const destRevealed = isPointRevealedByFog(
          x,
          y,
          true,
          active.fogShapes,
        );
        if (!startRevealed || !destRevealed) return;
      }
      const currentTime = now();
      const lastSent = lastDragBroadcastAt.get(tokenId) ?? 0;
      if (currentTime - lastSent < DRAG_BROADCAST_INTERVAL_MS) return;
      lastDragBroadcastAt.set(tokenId, currentTime);
      repository.broadcastTokenDrag({
        sceneId: active.id,
        tokenId,
        x,
        y,
        senderId: currentUserId,
      });
    },

    getRemoteTokenPreviews() {
      return remoteTokenPreviews;
    },

    pushPing(x, y, color, sender) {
      const active = getActiveSceneInternal();
      const ping: MapPing = {
        id: createTacticalEntityId(),
        x,
        y,
        color,
        sender,
        createdAt: now(),
      };
      pings = [...pings, ping];
      ensurePingTimer();
      if (active) {
        repository.broadcastPing({
          sceneId: active.id,
          x,
          y,
          color,
          sender,
          senderId: currentUserId,
        });
      }
      emit();
    },

    async importLocalMap(playerFile, gmFile = null, folder = "自定义导入") {
      const match = /\((\d+)\s*[x×]\s*(\d+)\)/i.exec(playerFile.name);
      const isHex = /hex|六角|六边/i.test(playerFile.name);
      const title = playerFile.name.replace(/\.[^.]+$/, "").trim() || "未命名地图";
      const systemTag = match
        ? `自动网格 ${match[1]}×${match[2]}`
        : isHex
          ? "自定义 Hex"
          : "自定义地图";

      // Strict order: 1. Create scene header to obtain canonical sceneId FIRST
      const createdHeader = await repository.createScene({
        folder,
        title,
        subtitle: "上传中…",
        systemTag,
        width: 1200,
        height: 800,
        isUnlocked: true,
      });

      const uploadedPaths: string[] = [];
      try {
        // 2. Upload transcoded player image (and optional GM image) under {campaignId}/map-{sceneId}/
        const playerUpload = await repository.uploadMapImage(
          createdHeader.id,
          "player",
          playerFile,
        );
        uploadedPaths.push(playerUpload.storagePath);

        let gmUploadPath: string | null = null;
        if (gmFile) {
          const gmUpload = await repository.uploadMapImage(
            createdHeader.id,
            "gm",
            gmFile,
          );
          uploadedPaths.push(gmUpload.storagePath);
          gmUploadPath = gmUpload.storagePath;
        }

        const cols = match
          ? Math.max(2, Number(match[1]))
          : Math.round(playerUpload.width / 70);
        const sizePx = Math.max(20, playerUpload.width / Math.max(4, cols));
        const grid: MapGridConfig = {
          type: isHex ? "hex-even-r" : "square",
          sizePx,
          offsetX: 0,
          offsetY: 0,
          unitPerCell: isHex ? 1 : 5,
          unitLabel: isHex ? "hex" : "ft",
          opacity: 0.14,
          color: "#2b241c",
          measurement: isHex ? "hex" : "chebyshev",
        };
        const subtitle = `${playerUpload.width}×${playerUpload.height}${gmUploadPath ? " · 含 GM 双底图" : ""}`;

        // 3. Bind storage paths & final dimensions
        const updated = await repository.updateScene(createdHeader.id, {
          width: playerUpload.width,
          height: playerUpload.height,
          subtitle,
          playerImagePath: playerUpload.storagePath,
          grid,
        });
        if (updated.supersededPaths.length) {
          void repository.removeStoragePaths(updated.supersededPaths);
        }

        let bodyRevision = updated.scene.bodyRevision;
        if (gmUploadPath) {
          const bodyResult = await repository.saveSceneBody(
            createdHeader.id,
            bodyRevision,
            {
              gmImagePath: gmUploadPath,
              fogEnabled: false,
              fogShapes: [],
              drawings: [],
              pins: [],
            },
          );
          bodyRevision = bodyResult.bodyRevision;
        }

        const hydrated: MapScene = {
          ...headerToScene({ ...updated.scene, bodyRevision }),
          gmImagePath: gmUploadPath,
          gmSrc: gmUploadPath ?? undefined,
          bodyLoaded: true,
          fogEnabled: false,
          fogShapes: [],
          items: [],
        };
        scenes = [
          ...scenes.filter((scene) => scene.id !== hydrated.id),
          hydrated,
        ];
        activeSceneId = hydrated.id;
        error = null;
        emit();
        return hydrated;
      } catch (cause) {
        // Roll back orphaned uploads and placeholder scene
        if (uploadedPaths.length) {
          await repository.removeStoragePaths(uploadedPaths);
        }
        try {
          await repository.deleteScene(createdHeader.id);
        } catch {
          // Ignore cleanup errors
        }
        if (isAuthDeniedError(cause)) authDeniedCount += 1;
        error = formatTacticalError(cause);
        emit();
        throw cause;
      }
    },

    async replaceSceneImage(sceneId, kind, file) {
      const target = scenes.find((scene) => scene.id === sceneId);
      if (!target) throw new Error("SCENE_NOT_FOUND");
      const uploaded = await repository.uploadMapImage(sceneId, kind, file);
      try {
        if (kind === "player") {
          const result = await repository.updateScene(sceneId, {
            playerImagePath: uploaded.storagePath,
            width: uploaded.width,
            height: uploaded.height,
          });
          if (result.supersededPaths.length) {
            void repository.removeStoragePaths(result.supersededPaths);
          }
          scenes = scenes.map((scene) =>
            scene.id === sceneId ? headerToScene(result.scene, scene) : scene,
          );
          emit();
        } else {
          const payload = {
            ...extractBodyPayload(target),
            gmImagePath: uploaded.storagePath,
          };
          const result = await repository.saveSceneBody(
            sceneId,
            target.bodyRevision ?? 1,
            payload,
          );
          if (result.supersededPaths.length) {
            void repository.removeStoragePaths(result.supersededPaths);
          }
          scenes = scenes.map((scene) =>
            scene.id === sceneId
              ? {
                  ...scene,
                  gmImagePath: uploaded.storagePath,
                  gmSrc: uploaded.storagePath,
                  bodyRevision: result.bodyRevision,
                }
              : scene,
          );
          emit();
        }
      } catch (cause) {
        await repository.removeStoragePaths([uploaded.storagePath]);
        if (isAuthDeniedError(cause)) authDeniedCount += 1;
        error = formatTacticalError(cause);
        emit();
        throw cause;
      }
    },

    async importLegacyLocalMaps() {
      if (!isGm) {
        authDeniedCount += 1;
        throw new Error("FORBIDDEN");
      }
      if (legacyImporting) {
        return {
          importedCount: 0,
          skippedCount: 0,
          uploadedImages: 0,
          skippedBrokenImages: 0,
        };
      }
      const rawLegacy = readLegacyLocalMaps(campaignId, opts.storage);
      if (!rawLegacy.length) {
        markLegacyLocalMapsMigrated(campaignId, opts.storage);
        emit();
        return {
          importedCount: 0,
          skippedCount: 0,
          uploadedImages: 0,
          skippedBrokenImages: 0,
        };
      }
      if (rawLegacy.length > MAX_LEGACY_IMPORT_SCENES) {
        throw new Error("MAP_LIMIT_REACHED");
      }

      legacyImporting = true;
      error = null;
      emit();
      try {
        // Step 1: Prepare clean payload & call import_legacy_tactical_maps FIRST
        const payload: LegacyTacticalMapSceneInput[] = rawLegacy.map(
          (legacy) => ({
            legacyClientId: legacy.id,
            title: legacy.title.trim() || "导入地图",
            subtitle: legacy.subtitle ?? "",
            folder: legacy.folder ?? "历史导入",
            systemTag: legacy.systemTag ?? "历史地图",
            width: Math.max(64, Math.min(16384, Math.round(legacy.width || 1200))),
            height: Math.max(64, Math.min(16384, Math.round(legacy.height || 800))),
            grid: legacy.grid,
            isUnlocked: legacy.isUnlocked ?? true,
            fogEnabled: Boolean(legacy.fogEnabled),
            fogShapes: (legacy.fogShapes ?? []).filter(
              (shape) => shape.shape === "rect",
            ),
            drawings: legacy.items.filter(
              (item): item is DrawingItem => item.kind === "drawing",
            ),
            pins: legacy.items.filter(
              (item): item is PinItem => item.kind === "pin",
            ),
            tokens: legacy.items.filter(
              (item): item is TokenItem => item.kind === "token",
            ),
          }),
        );

        const importResult = await repository.importLegacyMaps(payload);

        // Step 2: Upload images ONLY AFTER canonical sceneIds are returned by SQL RPC
        let uploadedImages = 0;
        let skippedBrokenImages = 0;
        for (const legacy of rawLegacy) {
          const canonicalSceneId = importResult.idMap[legacy.id];
          if (!canonicalSceneId) continue;

          const playerBlob = await resolveLegacySourceToBlob(
            legacy.playerSrc,
            opts.fetchBlob,
          );
          if (playerBlob) {
            const uploaded = await repository.uploadMapImage(
              canonicalSceneId,
              "player",
              playerBlob,
            );
            const updated = await repository.updateScene(canonicalSceneId, {
              playerImagePath: uploaded.storagePath,
              width: uploaded.width,
              height: uploaded.height,
            });
            if (updated.supersededPaths.length) {
              void repository.removeStoragePaths(updated.supersededPaths);
            }
            uploadedImages += 1;
          } else if (legacy.playerSrc) {
            skippedBrokenImages += 1;
          }

          if (legacy.gmSrc) {
            const gmBlob = await resolveLegacySourceToBlob(
              legacy.gmSrc,
              opts.fetchBlob,
            );
            if (gmBlob) {
              const detail = await repository.getSceneDetail(
                canonicalSceneId,
                false,
              );
              if (detail) {
                const gmUploaded = await repository.uploadMapImage(
                  canonicalSceneId,
                  "gm",
                  gmBlob,
                );
                const bodySaved = await repository.saveSceneBody(
                  canonicalSceneId,
                  detail.scene.bodyRevision,
                  {
                    ...detail.body,
                    gmImagePath: gmUploaded.storagePath,
                  },
                );
                if (bodySaved.supersededPaths.length) {
                  void repository.removeStoragePaths(bodySaved.supersededPaths);
                }
                uploadedImages += 1;
              }
            } else {
              skippedBrokenImages += 1;
            }
          }
        }

        // Step 3: Mark migrated (leaving original localStorage v2 key read-only intact)
        markLegacyLocalMapsMigrated(campaignId, opts.storage);
        await refreshCatalog();
        if (activeSceneId) {
          await ensureSceneLoaded(activeSceneId, true);
        }
        return {
          importedCount: importResult.importedCount,
          skippedCount: importResult.skippedCount,
          uploadedImages,
          skippedBrokenImages,
        };
      } catch (cause) {
        if (isAuthDeniedError(cause)) authDeniedCount += 1;
        error = formatTacticalError(cause);
        throw cause;
      } finally {
        legacyImporting = false;
        emit();
      }
    },

    resolveImageUrl(path) {
      return repository.resolveImageUrl(path);
    },

    evictImageUrl(path) {
      repository.evictImageUrl(path);
    },

    setCanvasDiagnosticsProvider(provider) {
      canvasDiagnosticsProvider = provider;
      return () => {
        if (canvasDiagnosticsProvider === provider) {
          canvasDiagnosticsProvider = null;
        }
      };
    },

    getDiagnostics() {
      return buildDiagnostics();
    },

    resetActiveScene() {
      const def = DEFAULT_MAP_SCENES.find((scene) => scene.id === activeSceneId);
      if (!def) return;
      mutateActiveBody(
        (scene) => ({
          ...scene,
          fogEnabled: def.fogEnabled,
          fogShapes: cloneFogShapes(def.fogShapes),
          items: [
            ...scene.items.filter((item) => item.kind === "token"),
            ...def.items.filter((item) => item.kind !== "token"),
          ],
        }),
        true,
      );
    },

    undo() {
      const active = getActiveSceneInternal();
      if (!active) return;
      let matchIndex = -1;
      for (let idx = bodyUndoStack.length - 1; idx >= 0; idx--) {
        if (bodyUndoStack[idx].sceneId === active.id) {
          matchIndex = idx;
          break;
        }
      }
      if (matchIndex === -1) return;
      const [prevBody] = bodyUndoStack.splice(matchIndex, 1);
      bodyRedoStack.push(captureSceneBody(active));
      scenes = scenes.map((scene) => {
        if (scene.id !== active.id) return scene;
        // Strictly preserve current tokens — bodyUndoStack NEVER touches tokens!
        const currentTokens = scene.items.filter(
          (item) => item.kind === "token",
        );
        return {
          ...scene,
          fogEnabled: prevBody.fogEnabled,
          fogShapes: cloneFogShapes(prevBody.fogShapes),
          items: [
            ...cloneDrawings(prevBody.drawings),
            ...currentTokens,
            ...clonePins(prevBody.pins),
          ],
        };
      });
      emit();
      void queueBodySave(active.id);
    },

    redo() {
      const active = getActiveSceneInternal();
      if (!active) return;
      let matchIndex = -1;
      for (let idx = bodyRedoStack.length - 1; idx >= 0; idx--) {
        if (bodyRedoStack[idx].sceneId === active.id) {
          matchIndex = idx;
          break;
        }
      }
      if (matchIndex === -1) return;
      const [nextBody] = bodyRedoStack.splice(matchIndex, 1);
      bodyUndoStack.push(captureSceneBody(active));
      scenes = scenes.map((scene) => {
        if (scene.id !== active.id) return scene;
        // Strictly preserve current tokens — bodyRedoStack NEVER touches tokens!
        const currentTokens = scene.items.filter(
          (item) => item.kind === "token",
        );
        return {
          ...scene,
          fogEnabled: nextBody.fogEnabled,
          fogShapes: cloneFogShapes(nextBody.fogShapes),
          items: [
            ...cloneDrawings(nextBody.drawings),
            ...currentTokens,
            ...clonePins(nextBody.pins),
          ],
        };
      });
      emit();
      void queueBodySave(active.id);
    },

    clearError() {
      if (!error) return;
      error = null;
      emit();
    },

    dispose() {
      disposed = true;
      stopPingTimer();
      unsubscribeRepo();
      unregisterDiagnostics();
      repository.dispose();
      listeners.clear();
    },
  };

  return store;
}
