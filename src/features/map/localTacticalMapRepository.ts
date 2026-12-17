import { isPointRevealedByFog } from "./fogMath.ts";
import { DEFAULT_MAP_SCENES } from "./presets.ts";
import type {
  CreateTacticalMapSceneInput,
  DrawingItem,
  FogShape,
  LegacyTacticalMapSceneInput,
  MapGridConfig,
  MapItem,
  MapScene,
  PinItem,
  SaveTacticalMapBodyInput,
  TacticalMapImportResult,
  TacticalMapRepository,
  TacticalMapSceneDetail,
  TacticalMapSceneHeader,
  TokenItem,
  UpdateTacticalMapScenePatch,
} from "./types.ts";

export const LEGACY_TACTICAL_MAPS_STORAGE_PREFIX = "veilboard:tactical-maps:v2:";
export const LEGACY_TACTICAL_MAPS_MIGRATED_PREFIX =
  "veilboard:tactical-maps:migrated:";

const MAX_DATA_URL_BYTES = 3_500_000;

const DEMO_PARCHMENT_MAP_SVG = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
    <defs>
      <radialGradient id="bg" cx="50%" cy="48%" r="65%">
        <stop offset="0%" stop-color="#f3ead8"/>
        <stop offset="100%" stop-color="#dcc9a8"/>
      </radialGradient>
    </defs>
    <rect width="1200" height="800" fill="url(#bg)"/>
    <rect x="60" y="60" width="1080" height="680" fill="none" stroke="#8a7456" stroke-width="3" stroke-dasharray="10 6"/>
    <path d="M 60 560 C 260 510 420 620 640 570 C 860 520 980 610 1140 560 L 1140 740 L 60 740 Z" fill="#b7c6c2" opacity="0.58"/>
    <rect x="240" y="240" width="300" height="240" rx="8" fill="#e6d6bc" stroke="#6f5a3e" stroke-width="4"/>
    <rect x="660" y="240" width="280" height="240" rx="8" fill="#e6d6bc" stroke="#6f5a3e" stroke-width="4"/>
    <line x1="540" y1="360" x2="660" y2="360" stroke="#6f5a3e" stroke-width="8" stroke-linecap="round"/>
    <text x="390" y="218" text-anchor="middle" font-family="serif" font-size="24" fill="#4f3e29">西码头检疫仓</text>
    <text x="800" y="218" text-anchor="middle" font-family="serif" font-size="24" fill="#4f3e29">旧灯塔储室</text>
    <text x="600" y="662" text-anchor="middle" font-family="serif" font-size="22" fill="#3b5357">灰雾港 · 潮汐航道</text>
  </svg>`,
)}`;

const DEFAULT_GRID: MapGridConfig = {
  type: "square",
  sizePx: 60,
  offsetX: 0,
  offsetY: 0,
  unitPerCell: 5,
  unitLabel: "ft",
  opacity: 0.25,
  color: "#3b4b3e",
  measurement: "chebyshev",
};

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const rand = Math.floor(Math.random() * 16);
    const value = ch === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

function resolveStorage(explicit?: Storage | null): Storage | null {
  if (explicit !== undefined) return explicit;
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function createDemoDefaultScenes(): MapScene[] {
  return [
    {
      id: "demo-harbor-map",
      sortOrder: 0,
      folder: "灰雾港档案",
      title: "灰雾港 · 西码头平面图",
      subtitle: "示范战术地图（支持己方棋子拖拽与缩放）",
      systemTag: "DEMO",
      width: 1200,
      height: 800,
      playerSrc: DEMO_PARCHMENT_MAP_SVG,
      playerImagePath: DEMO_PARCHMENT_MAP_SVG,
      gmImagePath: null,
      isUnlocked: true,
      bodyRevision: 1,
      bodyLoaded: true,
      grid: { ...DEFAULT_GRID },
      fogEnabled: false,
      fogShapes: [],
      items: [
        {
          id: "demo-tok-own",
          kind: "token",
          layer: "CHARACTER",
          label: "林探员",
          subtitle: "调查员",
          faction: "player",
          ownerUserId: "demo",
          color: "#2e9c74",
          size: 1,
          x: 390,
          y: 390,
          rotation: 0,
          hp: 12,
          maxHp: 12,
          revision: 1,
        },
        {
          id: "demo-tok-enemy",
          kind: "token",
          layer: "CHARACTER",
          label: "深潜哨兵",
          subtitle: "敌对单位",
          faction: "enemy",
          ownerUserId: null,
          color: "#e04f44",
          size: 1,
          x: 750,
          y: 390,
          rotation: 0,
          hp: 18,
          maxHp: 18,
          revision: 1,
        },
      ],
    },
  ];
}

function cloneItem(item: MapItem): MapItem {
  if (item.kind === "drawing") {
    return {
      ...item,
      points: item.points?.map((point) => ({ ...point })),
    };
  }
  if (item.kind === "token") {
    return {
      ...item,
      conditions: item.conditions ? [...item.conditions] : undefined,
    };
  }
  return { ...item };
}

function cloneScene(scene: MapScene): MapScene {
  return {
    ...scene,
    grid: { ...DEFAULT_GRID, ...(scene.grid ?? {}) },
    tiles: scene.tiles ? { ...scene.tiles } : undefined,
    fogShapes: (scene.fogShapes ?? []).map((shape) => ({
      ...shape,
      points: shape.points.map((point) => ({ ...point })),
    })),
    items: (scene.items ?? []).map(cloneItem),
  };
}

export function readLegacyLocalMaps(
  campaignId: string,
  explicitStorage?: Storage | null,
): MapScene[] {
  const storage = resolveStorage(explicitStorage);
  if (!storage || !campaignId) return [];
  try {
    const raw = storage.getItem(
      `${LEGACY_TACTICAL_MAPS_STORAGE_PREFIX}${campaignId}`,
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { scenes?: unknown };
    if (!Array.isArray(parsed?.scenes)) return [];
    return parsed.scenes
      .filter(
        (item): item is MapScene =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as MapScene).id === "string" &&
          typeof (item as MapScene).title === "string",
      )
      .map(cloneScene);
  } catch {
    return [];
  }
}

export function hasLegacyLocalMapsToMigrate(
  campaignId: string,
  explicitStorage?: Storage | null,
): boolean {
  const storage = resolveStorage(explicitStorage);
  if (!storage || !campaignId) return false;
  try {
    if (
      storage.getItem(`${LEGACY_TACTICAL_MAPS_MIGRATED_PREFIX}${campaignId}`)
    ) {
      return false;
    }
    return readLegacyLocalMaps(campaignId, storage).length > 0;
  } catch {
    return false;
  }
}

export function markLegacyLocalMapsMigrated(
  campaignId: string,
  explicitStorage?: Storage | null,
): void {
  const storage = resolveStorage(explicitStorage);
  if (!storage || !campaignId) return;
  try {
    storage.setItem(
      `${LEGACY_TACTICAL_MAPS_MIGRATED_PREFIX}${campaignId}`,
      new Date().toISOString(),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function sceneToHeader(
  campaignId: string,
  scene: MapScene,
  index: number,
): TacticalMapSceneHeader {
  return {
    id: scene.id,
    campaignId,
    sortOrder: scene.sortOrder ?? index,
    folder: scene.folder ?? "",
    title: scene.title,
    subtitle: scene.subtitle ?? "",
    systemTag: scene.systemTag ?? "",
    width: scene.width,
    height: scene.height,
    playerImagePath: scene.playerImagePath ?? scene.playerSrc ?? "",
    grid: { ...DEFAULT_GRID, ...scene.grid },
    isUnlocked: scene.isUnlocked ?? true,
    bodyRevision: scene.bodyRevision ?? 1,
    legacyClientId: scene.legacyClientId ?? null,
  };
}

function isDrawingRevealed(
  drawing: DrawingItem,
  fogEnabled: boolean,
  fogShapes: readonly FogShape[],
): boolean {
  if (!fogEnabled) return true;
  if (drawing.shape === "freehand" && drawing.points?.length) {
    const first = drawing.points[0];
    let minX = first.x;
    let maxX = first.x;
    let minY = first.y;
    let maxY = first.y;
    for (const pt of drawing.points) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y);
      maxY = Math.max(maxY, pt.y);
    }
    return (
      isPointRevealedByFog(first.x, first.y, true, fogShapes) &&
      isPointRevealedByFog(
        (minX + maxX) * 0.5,
        (minY + maxY) * 0.5,
        true,
        fogShapes,
      )
    );
  }
  const x2 = drawing.x2 ?? drawing.x;
  const y2 = drawing.y2 ?? drawing.y;
  const cx =
    drawing.shape === "circle" ||
    (drawing.shape === "aoe" &&
      (drawing.aoeKind === "blast" || drawing.aoeKind === "burst"))
      ? drawing.x
      : (drawing.x + x2) * 0.5;
  const cy =
    drawing.shape === "circle" ||
    (drawing.shape === "aoe" &&
      (drawing.aoeKind === "blast" || drawing.aoeKind === "burst"))
      ? drawing.y
      : (drawing.y + y2) * 0.5;
  return (
    isPointRevealedByFog(drawing.x, drawing.y, true, fogShapes) &&
    isPointRevealedByFog(cx, cy, true, fogShapes)
  );
}

async function readBlobAsLocalUrl(blob: Blob): Promise<{
  url: string;
  width: number;
  height: number;
}> {
  const url =
    blob.size <= MAX_DATA_URL_BYTES && typeof FileReader !== "undefined"
      ? await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = (err) => reject(err);
          reader.readAsDataURL(blob);
        })
      : typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(blob)
        : "";

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      const dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return { url, ...dims };
    } catch {
      // Fall back to HTMLImageElement below
    }
  }
  if (typeof Image !== "undefined" && url) {
    const dims = await new Promise<{ width: number; height: number }>(
      (resolve, reject) => {
        const img = new Image();
        img.onload = () =>
          resolve({
            width: img.naturalWidth || img.width || 1200,
            height: img.naturalHeight || img.height || 800,
          });
        img.onerror = (err) => reject(err);
        img.src = url;
      },
    );
    return { url, ...dims };
  }
  return { url, width: 1200, height: 800 };
}

export interface LocalTacticalMapRepositoryOptions {
  storage?: Storage | null;
  initialScenes?: MapScene[];
}

export function createLocalTacticalMapRepository(
  campaignId: string,
  options: LocalTacticalMapRepositoryOptions = {},
): TacticalMapRepository {
  const storage = resolveStorage(options.storage);

  function loadInitialScenes(): MapScene[] {
    if (options.initialScenes) {
      return options.initialScenes.map(cloneScene);
    }
    const defaults = (
      DEFAULT_MAP_SCENES.length > 0
        ? DEFAULT_MAP_SCENES
        : campaignId === "local-demo"
          ? createDemoDefaultScenes()
          : []
    ).map(cloneScene);
    const saved = readLegacyLocalMaps(campaignId, storage);
    if (!saved.length) return defaults;
    const savedById = new Map(saved.map((scene) => [scene.id, scene]));
    const merged: MapScene[] = defaults.map((def) => {
      const match = savedById.get(def.id);
      if (!match) return def;
      savedById.delete(def.id);
      return {
        ...def,
        grid: { ...def.grid, ...(match.grid ?? {}) },
        fogEnabled: Boolean(match.fogEnabled),
        fogShapes: Array.isArray(match.fogShapes)
          ? match.fogShapes
          : def.fogShapes,
        items: Array.isArray(match.items) ? match.items : def.items,
      };
    });
    for (const extra of savedById.values()) {
      merged.push(extra);
    }
    return merged;
  }

  let scenes: MapScene[] = loadInitialScenes();
  let catalogRev = 0;
  let bodyRev = 0;
  let tokensRev = 0;

  function persist() {
    if (!storage) return;
    try {
      const persistable = scenes
        .filter((scene) => !(scene.playerSrc ?? "").startsWith("blob:"))
        .map((scene) => ({
          ...scene,
          diorama: undefined,
          tiles: scene.tiles
            ? {
                tileSize: scene.tiles.tileSize,
                cols: scene.tiles.cols,
                rows: scene.tiles.rows,
                basePath: scene.tiles.basePath,
              }
            : undefined,
        }));
      storage.setItem(
        `${LEGACY_TACTICAL_MAPS_STORAGE_PREFIX}${campaignId}`,
        JSON.stringify({
          activeSceneId: scenes[0]?.id ?? "",
          scenes: persistable,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  return {
    mode: "local",

    async listScenes(asPlayer = false): Promise<TacticalMapSceneHeader[]> {
      return scenes
        .filter((scene) => !asPlayer || scene.isUnlocked !== false)
        .map((scene, index) => sceneToHeader(campaignId, scene, index));
    },

    async getSceneDetail(
      sceneId: string,
      asPlayer = false,
    ): Promise<TacticalMapSceneDetail | null> {
      const idx = scenes.findIndex((scene) => scene.id === sceneId);
      if (idx === -1) return null;
      const scene = scenes[idx];
      if (asPlayer && scene.isUnlocked === false) {
        throw new Error("SCENE_LOCKED");
      }
      const fogEnabled = Boolean(scene.fogEnabled);
      const fogShapes = (scene.fogShapes ?? []).map((shape) => ({
        ...shape,
        points: shape.points.map((pt) => ({ ...pt })),
      }));
      const drawings = scene.items
        .filter((item): item is DrawingItem => item.kind === "drawing")
        .filter(
          (drawing) =>
            !asPlayer ||
            (!drawing.hidden &&
              isDrawingRevealed(drawing, fogEnabled, fogShapes)),
        )
        .map((drawing) => cloneItem(drawing) as DrawingItem);
      const pins = scene.items
        .filter((item): item is PinItem => item.kind === "pin")
        .filter(
          (pin) =>
            !asPlayer ||
            (!pin.hidden &&
              isPointRevealedByFog(pin.x, pin.y, fogEnabled, fogShapes)),
        )
        .map((pin) => cloneItem(pin) as PinItem);
      const tokens = scene.items
        .filter((item): item is TokenItem => item.kind === "token")
        .filter(
          (token) =>
            !asPlayer ||
            (!token.hidden &&
              isPointRevealedByFog(token.x, token.y, fogEnabled, fogShapes)),
        )
        .map((token) => cloneItem(token) as TokenItem);

      return {
        scene: sceneToHeader(campaignId, scene, idx),
        body: {
          gmImagePath: asPlayer ? null : (scene.gmImagePath ?? scene.gmSrc ?? null),
          fogEnabled,
          fogShapes,
          drawings,
          pins,
        },
        tokens,
      };
    },

    async listTokens(sceneId: string, asPlayer = false): Promise<TokenItem[]> {
      const detail = await this.getSceneDetail(sceneId, asPlayer);
      return detail ? detail.tokens : [];
    },

    async createScene(
      meta: CreateTacticalMapSceneInput,
    ): Promise<TacticalMapSceneHeader> {
      if (scenes.length >= 15) {
        throw new Error("MAP_LIMIT_REACHED");
      }
      const id = generateUuid();
      const created: MapScene = {
        id,
        sortOrder: meta.sortOrder ?? scenes.length,
        folder: meta.folder ?? "",
        title: meta.title.trim() || "未命名地图",
        subtitle: meta.subtitle ?? "",
        systemTag: meta.systemTag ?? "",
        width: Math.max(64, Math.min(16384, Math.round(meta.width || 1200))),
        height: Math.max(64, Math.min(16384, Math.round(meta.height || 800))),
        playerSrc: "",
        playerImagePath: "",
        gmImagePath: null,
        isUnlocked: meta.isUnlocked ?? true,
        bodyRevision: 1,
        legacyClientId: meta.legacyClientId ?? null,
        bodyLoaded: true,
        grid: { ...DEFAULT_GRID, ...(meta.grid ?? {}) },
        fogEnabled: Boolean(meta.fogEnabled),
        fogShapes: [],
        items: [],
      };
      scenes = [...scenes, created];
      catalogRev += 1;
      persist();
      return sceneToHeader(campaignId, created, scenes.length - 1);
    },

    async updateScene(
      sceneId: string,
      patch: UpdateTacticalMapScenePatch,
    ): Promise<{ scene: TacticalMapSceneHeader; supersededPaths: string[] }> {
      const idx = scenes.findIndex((scene) => scene.id === sceneId);
      if (idx === -1) throw new Error("SCENE_NOT_FOUND");
      const current = scenes[idx];
      const supersededPaths: string[] = [];
      const nextPlayerPath =
        patch.playerImagePath !== undefined
          ? patch.playerImagePath
          : (current.playerImagePath ?? current.playerSrc ?? "");
      if (
        patch.playerImagePath !== undefined &&
        current.playerImagePath &&
        current.playerImagePath !== patch.playerImagePath
      ) {
        supersededPaths.push(current.playerImagePath);
      }
      const updated: MapScene = {
        ...current,
        sortOrder: patch.sortOrder ?? current.sortOrder,
        folder: patch.folder ?? current.folder,
        title: patch.title ?? current.title,
        subtitle: patch.subtitle ?? current.subtitle,
        systemTag: patch.systemTag ?? current.systemTag,
        width: patch.width ?? current.width,
        height: patch.height ?? current.height,
        playerImagePath: nextPlayerPath,
        playerSrc: nextPlayerPath || current.playerSrc,
        grid: patch.grid ? { ...current.grid, ...patch.grid } : current.grid,
        isUnlocked: patch.isUnlocked ?? current.isUnlocked ?? true,
      };
      scenes = scenes.map((scene, index) => (index === idx ? updated : scene));
      catalogRev += 1;
      persist();
      return {
        scene: sceneToHeader(campaignId, updated, idx),
        supersededPaths,
      };
    },

    async deleteScene(
      sceneId: string,
    ): Promise<{ deletedSceneId: string; supersededPaths: string[] }> {
      const target = scenes.find((scene) => scene.id === sceneId);
      if (!target) throw new Error("SCENE_NOT_FOUND");
      const supersededPaths: string[] = [];
      if (target.playerImagePath) supersededPaths.push(target.playerImagePath);
      if (target.gmImagePath) supersededPaths.push(target.gmImagePath);
      scenes = scenes.filter((scene) => scene.id !== sceneId);
      catalogRev += 1;
      persist();
      return { deletedSceneId: sceneId, supersededPaths };
    },

    async saveSceneBody(
      sceneId: string,
      expectedBodyRev: number,
      body: SaveTacticalMapBodyInput,
    ): Promise<{ bodyRevision: number; supersededPaths: string[] }> {
      const idx = scenes.findIndex((scene) => scene.id === sceneId);
      if (idx === -1) throw new Error("SCENE_NOT_FOUND");
      const current = scenes[idx];
      const currentRev = current.bodyRevision ?? 1;
      if (currentRev !== expectedBodyRev) {
        throw new Error("MAP_BODY_CONFLICT");
      }
      const supersededPaths: string[] = [];
      const nextGmPath =
        body.gmImagePath !== undefined
          ? body.gmImagePath
          : (current.gmImagePath ?? current.gmSrc ?? null);
      if (
        body.gmImagePath !== undefined &&
        current.gmImagePath &&
        current.gmImagePath !== body.gmImagePath
      ) {
        supersededPaths.push(current.gmImagePath);
      }
      const existingTokens = current.items.filter(
        (item): item is TokenItem => item.kind === "token",
      );
      const nextRev = currentRev + 1;
      const updated: MapScene = {
        ...current,
        gmImagePath: nextGmPath,
        gmSrc: nextGmPath ?? undefined,
        fogEnabled: body.fogEnabled,
        fogShapes: body.fogShapes.map((shape) => ({
          ...shape,
          points: shape.points.map((pt) => ({ ...pt })),
        })),
        items: [
          ...body.drawings.map((drawing) => cloneItem(drawing)),
          ...existingTokens.map((token) => cloneItem(token)),
          ...body.pins.map((pin) => cloneItem(pin)),
        ],
        bodyRevision: nextRev,
      };
      scenes = scenes.map((scene, index) => (index === idx ? updated : scene));
      bodyRev += 1;
      persist();
      return { bodyRevision: nextRev, supersededPaths };
    },

    async upsertToken(
      sceneId: string,
      tokenPatch: Partial<TokenItem> & { id?: string },
    ): Promise<TokenItem> {
      const idx = scenes.findIndex((scene) => scene.id === sceneId);
      if (idx === -1) throw new Error("SCENE_NOT_FOUND");
      const current = scenes[idx];
      const tokenId = tokenPatch.id || generateUuid();
      const existing = current.items.find(
        (item): item is TokenItem => item.kind === "token" && item.id === tokenId,
      );
      const saved: TokenItem = existing
        ? {
            ...existing,
            ...tokenPatch,
            id: tokenId,
            kind: "token",
            layer: "CHARACTER",
            revision: (existing.revision ?? 1) + 1,
          }
        : {
            id: tokenId,
            kind: "token",
            layer: "CHARACTER",
            label: tokenPatch.label?.trim() || "棋子",
            subtitle: tokenPatch.subtitle,
            faction: tokenPatch.faction ?? "neutral",
            color: tokenPatch.color ?? "#2e9c74",
            size: tokenPatch.size ?? 1,
            x: tokenPatch.x ?? current.width * 0.5,
            y: tokenPatch.y ?? current.height * 0.5,
            rotation: tokenPatch.rotation ?? 0,
            hp: tokenPatch.hp,
            maxHp: tokenPatch.maxHp,
            ac: tokenPatch.ac,
            heat: tokenPatch.heat,
            conditions: tokenPatch.conditions ? [...tokenPatch.conditions] : [],
            hidden: Boolean(tokenPatch.hidden),
            locked: Boolean(tokenPatch.locked),
            ownerUserId: tokenPatch.ownerUserId ?? null,
            noteId: tokenPatch.noteId,
            revision: 1,
          };
      const nextItems = existing
        ? current.items.map((item) => (item.id === tokenId ? saved : item))
        : [...current.items, saved];
      scenes = scenes.map((scene, index) =>
        index === idx ? { ...scene, items: nextItems } : scene,
      );
      tokensRev += 1;
      persist();
      return cloneItem(saved) as TokenItem;
    },

    async deleteToken(tokenId: string): Promise<void> {
      let removed = false;
      scenes = scenes.map((scene) => {
        const nextItems = scene.items.filter((item) => {
          if (item.kind === "token" && item.id === tokenId) {
            removed = true;
            return false;
          }
          return true;
        });
        return nextItems.length === scene.items.length
          ? scene
          : { ...scene, items: nextItems };
      });
      if (!removed) throw new Error("TOKEN_NOT_FOUND");
      tokensRev += 1;
      persist();
    },

    async moveToken(
      tokenId: string,
      x: number,
      y: number,
      expectedRevision: number,
    ): Promise<TokenItem> {
      for (let idx = 0; idx < scenes.length; idx++) {
        const scene = scenes[idx];
        const existing = scene.items.find(
          (item): item is TokenItem =>
            item.kind === "token" && item.id === tokenId,
        );
        if (!existing) continue;
        const currentRev = existing.revision ?? 1;
        if (currentRev !== expectedRevision) {
          throw new Error("TOKEN_CONFLICT");
        }
        const clampedX = Math.max(0, Math.min(scene.width, x));
        const clampedY = Math.max(0, Math.min(scene.height, y));
        const moved: TokenItem = {
          ...existing,
          x: clampedX,
          y: clampedY,
          revision: currentRev + 1,
        };
        scenes = scenes.map((entry, entryIdx) =>
          entryIdx === idx
            ? {
                ...entry,
                items: entry.items.map((item) =>
                  item.id === tokenId ? moved : item,
                ),
              }
            : entry,
        );
        tokensRev += 1;
        persist();
        return cloneItem(moved) as TokenItem;
      }
      throw new Error("TOKEN_NOT_FOUND");
    },

    async uploadMapImage(
      _sceneId: string,
      _kind: "player" | "gm",
      file: Blob,
    ): Promise<{ storagePath: string; width: number; height: number }> {
      const { url, width, height } = await readBlobAsLocalUrl(file);
      return { storagePath: url, width, height };
    },

    async removeStoragePaths(_paths: readonly string[]): Promise<void> {
      // No remote storage cleanup in local mode
    },

    async resolveImageUrl(path: string): Promise<string> {
      return path;
    },

    evictImageUrl(_path: string): void {
      // No signed URL cache in local mode
    },

    async importLegacyMaps(
      legacyScenes: LegacyTacticalMapSceneInput[],
    ): Promise<TacticalMapImportResult> {
      const idMap: Record<string, string> = {};
      let importedCount = 0;
      let skippedCount = 0;
      for (const existing of scenes) {
        if (existing.legacyClientId) {
          idMap[existing.legacyClientId] = existing.id;
        }
      }
      const importedIds: string[] = [];
      for (const item of legacyScenes) {
        if (idMap[item.legacyClientId]) {
          skippedCount += 1;
          continue;
        }
        if (scenes.length >= 15) {
          throw new Error("MAP_LIMIT_REACHED");
        }
        const id = generateUuid();
        idMap[item.legacyClientId] = id;
        importedIds.push(id);
        scenes = [
          ...scenes,
          {
            id,
            sortOrder: scenes.length,
            folder: item.folder,
            title: item.title,
            subtitle: item.subtitle,
            systemTag: item.systemTag,
            width: item.width,
            height: item.height,
            playerSrc: "",
            playerImagePath: "",
            gmImagePath: null,
            isUnlocked: item.isUnlocked,
            bodyRevision: 1,
            legacyClientId: item.legacyClientId,
            bodyLoaded: true,
            grid: { ...DEFAULT_GRID, ...item.grid },
            fogEnabled: item.fogEnabled,
            fogShapes: item.fogShapes,
            items: [...item.drawings, ...item.tokens, ...item.pins],
          },
        ];
        importedCount += 1;
      }
      // Rewrite PinItem.targetMapId atomically
      scenes = scenes.map((scene) => {
        if (!importedIds.includes(scene.id)) return scene;
        return {
          ...scene,
          items: scene.items.map((item) => {
            if (item.kind !== "pin" || !item.targetMapId) return item;
            const mapped = idMap[item.targetMapId];
            return mapped ? { ...item, targetMapId: mapped } : item;
          }),
        };
      });
      if (importedCount > 0) {
        catalogRev += 1;
        persist();
      }
      return { idMap, importedCount, skippedCount };
    },

    subscribe() {
      return () => {};
    },

    broadcastTokenDrag() {
      // No remote broadcast in local mode
    },

    broadcastPing() {
      // No remote broadcast in local mode
    },

    getSyncRevisions() {
      return { catalogRev, bodyRev, tokensRev };
    },

    dispose() {
      // Nothing to tear down
    },
  };
}
