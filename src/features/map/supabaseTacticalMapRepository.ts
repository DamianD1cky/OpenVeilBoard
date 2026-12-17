import {
  createSignedUrlCache,
  type SignedUrlStorageBucket,
} from "../../data/signedUrlCache.ts";
import type { RoomSyncHub } from "../../data/roomSyncHub.ts";
import {
  TACTICAL_MAP_TRANSCODE_PRESET,
  transcodeImage,
  type TranscodedImage,
} from "../../lib/imageTranscoder.ts";
import { requireSupabase, rpc } from "../../lib/supabase/client.ts";
import type {
  CreateTacticalMapSceneInput,
  DrawingItem,
  FogShape,
  LegacyTacticalMapSceneInput,
  MapGridConfig,
  PinItem,
  SaveTacticalMapBodyInput,
  TacticalMapImportResult,
  TacticalMapRepository,
  TacticalMapSceneDetail,
  TacticalMapSceneHeader,
  TacticalMapSubscriptionHandlers,
  TacticalPingPayload,
  TacticalTokenDragPayload,
  TokenItem,
  UpdateTacticalMapScenePatch,
} from "./types.ts";

const MAP_BUCKET = "campaign-maps";
const MAP_SIGNED_URL_TTL_SECONDS = 3600;
const MAP_PATH_REGEX =
  /^[0-9a-f-]{36}\/map-[0-9a-f-]{36}\/(player|gm)-[0-9a-f-]{36}\.(webp|jpg)$/i;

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

export interface TacticalMapStorageBucketLike extends SignedUrlStorageBucket {
  upload(
    path: string,
    body: Blob,
    options?: {
      contentType?: string;
      upsert?: boolean;
      cacheControl?: string;
    },
  ): Promise<{ data: unknown; error: { message?: string } | null }>;
  remove(paths: string[]): Promise<{ data: unknown; error: unknown }>;
}

export interface SupabaseTacticalMapRepositoryOptions {
  hub?: RoomSyncHub;
  rpcCall?: <T>(name: string, args?: Record<string, unknown>) => Promise<T>;
  storageBucket?: TacticalMapStorageBucketLike;
  transcode?: (file: Blob) => Promise<TranscodedImage>;
}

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

function normalizeHeader(raw: Record<string, unknown>): TacticalMapSceneHeader {
  return {
    id: String(raw.id ?? ""),
    campaignId: String(raw.campaignId ?? raw.campaign_id ?? ""),
    sortOrder: Number(raw.sortOrder ?? raw.sort_order ?? 0),
    folder: String(raw.folder ?? ""),
    title: String(raw.title ?? "未命名地图"),
    subtitle: String(raw.subtitle ?? ""),
    systemTag: String(raw.systemTag ?? raw.system_tag ?? ""),
    width: Number(raw.width ?? 1200),
    height: Number(raw.height ?? 800),
    playerImagePath: String(raw.playerImagePath ?? raw.player_image_path ?? ""),
    grid: {
      ...DEFAULT_GRID,
      ...((raw.grid as Partial<MapGridConfig>) ?? {}),
    },
    isUnlocked: Boolean(raw.isUnlocked ?? raw.is_unlocked ?? true),
    bodyRevision: Number(raw.bodyRevision ?? raw.body_revision ?? 1),
    legacyClientId:
      typeof raw.legacyClientId === "string"
        ? raw.legacyClientId
        : typeof raw.legacy_client_id === "string"
          ? raw.legacy_client_id
          : null,
    createdAt:
      typeof raw.createdAt === "string"
        ? raw.createdAt
        : typeof raw.created_at === "string"
          ? raw.created_at
          : undefined,
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : typeof raw.updated_at === "string"
          ? raw.updated_at
          : undefined,
  };
}

function normalizeToken(raw: Record<string, unknown>): TokenItem {
  const faction = String(raw.faction ?? "neutral");
  const safeFaction: TokenItem["faction"] =
    faction === "player" ||
    faction === "enemy" ||
    faction === "neutral" ||
    faction === "objective"
      ? faction
      : "neutral";
  return {
    id: String(raw.id ?? ""),
    kind: "token",
    layer: "CHARACTER",
    label: String(raw.label ?? "棋子"),
    subtitle: typeof raw.subtitle === "string" && raw.subtitle ? raw.subtitle : undefined,
    faction: safeFaction,
    color: String(raw.color ?? "#2e9c74"),
    size: Number(raw.size ?? 1),
    x: Number(raw.x ?? 0),
    y: Number(raw.y ?? 0),
    rotation: Number(raw.rotation ?? 0),
    hp: typeof raw.hp === "number" ? raw.hp : undefined,
    maxHp:
      typeof raw.maxHp === "number"
        ? raw.maxHp
        : typeof raw.max_hp === "number"
          ? raw.max_hp
          : undefined,
    ac: typeof raw.ac === "number" ? raw.ac : undefined,
    heat: typeof raw.heat === "number" ? raw.heat : undefined,
    conditions: Array.isArray(raw.conditions)
      ? raw.conditions.map((entry) => String(entry))
      : [],
    hidden: Boolean(raw.hidden),
    locked: Boolean(raw.locked),
    ownerUserId:
      typeof raw.ownerUserId === "string"
        ? raw.ownerUserId
        : typeof raw.owner_user_id === "string"
          ? raw.owner_user_id
          : null,
    noteId:
      typeof raw.noteId === "string"
        ? raw.noteId
        : typeof raw.note_id === "string"
          ? raw.note_id
          : undefined,
    revision: Number(raw.revision ?? 1),
  };
}

function parseTokenDragPayload(
  payload: unknown,
): TacticalTokenDragPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const sceneId = typeof record.sceneId === "string" ? record.sceneId : "";
  const tokenId = typeof record.tokenId === "string" ? record.tokenId : "";
  const senderId = typeof record.senderId === "string" ? record.senderId : "";
  const x = Number(record.x);
  const y = Number(record.y);
  if (
    !sceneId ||
    !tokenId ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return null;
  }
  return { sceneId, tokenId, x, y, senderId };
}

function parsePingPayload(payload: unknown): TacticalPingPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  const sceneId = typeof record.sceneId === "string" ? record.sceneId : "";
  const x = Number(record.x);
  const y = Number(record.y);
  if (!sceneId || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    sceneId,
    x,
    y,
    color: typeof record.color === "string" ? record.color : "#e6a838",
    sender: typeof record.sender === "string" ? record.sender : "成员",
    senderId: typeof record.senderId === "string" ? record.senderId : undefined,
  };
}

export function createSupabaseTacticalMapRepository(
  campaignId: string,
  options: SupabaseTacticalMapRepositoryOptions = {},
): TacticalMapRepository {
  const rpcCall = options.rpcCall ?? rpc;
  const hub = options.hub;
  const transcode =
    options.transcode ??
    ((file: Blob) => transcodeImage(file, TACTICAL_MAP_TRANSCODE_PRESET));

  let bucketInstance: TacticalMapStorageBucketLike | null =
    options.storageBucket ?? null;
  let urlCacheInstance: ReturnType<typeof createSignedUrlCache> | null = null;

  function getBucket(): TacticalMapStorageBucketLike {
    if (!bucketInstance) {
      bucketInstance = requireSupabase().storage.from(
        MAP_BUCKET,
      ) as unknown as TacticalMapStorageBucketLike;
    }
    return bucketInstance;
  }

  function getUrlCache() {
    if (!urlCacheInstance) {
      urlCacheInstance = createSignedUrlCache(getBucket(), {
        ttlSeconds: MAP_SIGNED_URL_TTL_SECONDS,
      });
    }
    return urlCacheInstance;
  }

  let catalogRev = 0;
  let bodyRev = 0;
  let tokensRev = 0;

  return {
    mode: "supabase",

    async listScenes(asPlayer = false): Promise<TacticalMapSceneHeader[]> {
      const rows = await rpcCall<Array<Record<string, unknown>>>(
        "list_tactical_map_scenes",
        {
          p_campaign_id: campaignId,
          p_as_player: Boolean(asPlayer),
        },
      );
      if (!Array.isArray(rows)) return [];
      return rows.map(normalizeHeader);
    },

    async getSceneDetail(
      sceneId: string,
      asPlayer = false,
    ): Promise<TacticalMapSceneDetail | null> {
      const data = await rpcCall<{
        scene?: Record<string, unknown>;
        body?: Record<string, unknown>;
        tokens?: Array<Record<string, unknown>>;
      }>("get_tactical_map_scene", {
        p_scene_id: sceneId,
        p_as_player: Boolean(asPlayer),
      });
      if (!data?.scene) return null;
      const body = data.body ?? {};
      return {
        scene: normalizeHeader(data.scene),
        body: {
          gmImagePath:
            typeof body.gmImagePath === "string"
              ? body.gmImagePath
              : typeof body.gm_image_path === "string"
                ? body.gm_image_path
                : null,
          fogEnabled: Boolean(body.fogEnabled ?? body.fog_enabled),
          fogShapes: Array.isArray(body.fogShapes)
            ? (body.fogShapes as FogShape[])
            : Array.isArray(body.fog_shapes)
              ? (body.fog_shapes as FogShape[])
              : [],
          drawings: Array.isArray(body.drawings)
            ? (body.drawings as DrawingItem[])
            : [],
          pins: Array.isArray(body.pins) ? (body.pins as PinItem[]) : [],
        },
        tokens: Array.isArray(data.tokens)
          ? data.tokens.map(normalizeToken)
          : [],
      };
    },

    async listTokens(sceneId: string, asPlayer = false): Promise<TokenItem[]> {
      const rows = await rpcCall<Array<Record<string, unknown>>>(
        "list_tactical_map_tokens",
        {
          p_scene_id: sceneId,
          p_as_player: Boolean(asPlayer),
        },
      );
      if (!Array.isArray(rows)) return [];
      return rows.map(normalizeToken);
    },

    async createScene(
      meta: CreateTacticalMapSceneInput,
    ): Promise<TacticalMapSceneHeader> {
      const data = await rpcCall<{ scene: Record<string, unknown> }>(
        "create_tactical_map_scene",
        {
          p_campaign_id: campaignId,
          p_meta: meta,
        },
      );
      return normalizeHeader(data.scene);
    },

    async updateScene(
      sceneId: string,
      patch: UpdateTacticalMapScenePatch,
    ): Promise<{ scene: TacticalMapSceneHeader; supersededPaths: string[] }> {
      const data = await rpcCall<{
        scene: Record<string, unknown>;
        supersededPaths?: string[];
      }>("update_tactical_map_scene", {
        p_scene_id: sceneId,
        p_patch: patch,
      });
      return {
        scene: normalizeHeader(data.scene),
        supersededPaths: Array.isArray(data.supersededPaths)
          ? data.supersededPaths
          : [],
      };
    },

    async deleteScene(
      sceneId: string,
    ): Promise<{ deletedSceneId: string; supersededPaths: string[] }> {
      const data = await rpcCall<{
        deletedSceneId?: string;
        supersededPaths?: string[];
      }>("delete_tactical_map_scene", {
        p_scene_id: sceneId,
      });
      return {
        deletedSceneId: String(data?.deletedSceneId ?? sceneId),
        supersededPaths: Array.isArray(data?.supersededPaths)
          ? data.supersededPaths
          : [],
      };
    },

    async saveSceneBody(
      sceneId: string,
      expectedBodyRev: number,
      body: SaveTacticalMapBodyInput,
    ): Promise<{ bodyRevision: number; supersededPaths: string[] }> {
      const data = await rpcCall<{
        bodyRevision?: number;
        supersededPaths?: string[];
      }>("save_tactical_map_body", {
        p_scene_id: sceneId,
        p_expected_body_rev: expectedBodyRev,
        p_body: body,
      });
      return {
        bodyRevision: Number(data?.bodyRevision ?? expectedBodyRev + 1),
        supersededPaths: Array.isArray(data?.supersededPaths)
          ? data.supersededPaths
          : [],
      };
    },

    async upsertToken(
      sceneId: string,
      token: Partial<TokenItem> & { id?: string },
    ): Promise<TokenItem> {
      const data = await rpcCall<{ token: Record<string, unknown> }>(
        "upsert_tactical_token",
        {
          p_scene_id: sceneId,
          p_token: token,
        },
      );
      return normalizeToken(data.token);
    },

    async deleteToken(tokenId: string): Promise<void> {
      await rpcCall("delete_tactical_token", {
        p_token_id: tokenId,
      });
    },

    async moveToken(
      tokenId: string,
      x: number,
      y: number,
      expectedRevision: number,
    ): Promise<TokenItem> {
      const data = await rpcCall<{ token: Record<string, unknown> }>(
        "move_tactical_token",
        {
          p_token_id: tokenId,
          p_x: x,
          p_y: y,
          p_expected_revision: expectedRevision,
        },
      );
      return normalizeToken(data.token);
    },

    async uploadMapImage(
      sceneId: string,
      kind: "player" | "gm",
      file: Blob,
    ): Promise<{ storagePath: string; width: number; height: number }> {
      const transcoded = await transcode(file);
      const storagePath = `${campaignId}/map-${sceneId}/${kind}-${generateUuid()}.${transcoded.extension}`;
      const { error } = await getBucket().upload(storagePath, transcoded.blob, {
        contentType: transcoded.mimeType,
        upsert: false,
        cacheControl: String(MAP_SIGNED_URL_TTL_SECONDS),
      });
      if (error) {
        throw new Error(error.message ?? "MAP_UPLOAD_FAILED");
      }
      return {
        storagePath,
        width: transcoded.width,
        height: transcoded.height,
      };
    },

    async removeStoragePaths(paths: readonly string[]): Promise<void> {
      const valid = paths.filter(
        (path) => typeof path === "string" && MAP_PATH_REGEX.test(path),
      );
      if (!valid.length) return;
      for (const path of valid) {
        urlCacheInstance?.evict(path);
      }
      try {
        await getBucket().remove(valid);
      } catch {
        // Best-effort cleanup of superseded storage assets
      }
    },

    async resolveImageUrl(path: string): Promise<string> {
      if (!path) return "";
      if (
        path.startsWith("data:") ||
        path.startsWith("blob:") ||
        path.startsWith("http://") ||
        path.startsWith("https://") ||
        path.startsWith("/")
      ) {
        return path;
      }
      return getUrlCache().get(path);
    },

    evictImageUrl(path: string): void {
      if (!path) return;
      urlCacheInstance?.evict(path);
    },

    async importLegacyMaps(
      scenes: LegacyTacticalMapSceneInput[],
    ): Promise<TacticalMapImportResult> {
      const data = await rpcCall<{
        idMap?: Record<string, string>;
        importedCount?: number;
        skippedCount?: number;
      }>("import_legacy_tactical_maps", {
        p_campaign_id: campaignId,
        p_payload: { scenes },
      });
      return {
        idMap: data?.idMap ?? {},
        importedCount: Number(data?.importedCount ?? 0),
        skippedCount: Number(data?.skippedCount ?? 0),
      };
    },

    subscribe(handlers: TacticalMapSubscriptionHandlers): () => void {
      if (!hub) return () => {};
      const unsubs: Array<() => void> = [];

      if (handlers.onSync) {
        unsubs.push(
          hub.onPostgresChange(
            {
              event: "*",
              schema: "public",
              table: "tactical_map_sync",
              filter: `campaign_id=eq.${campaignId}`,
            },
            (payload) => {
              const nextRow = payload.new as Record<string, unknown> | null;
              if (!nextRow) return;
              const nextCatalogRev = Number(nextRow.catalog_rev ?? catalogRev);
              const nextBodyRev = Number(nextRow.body_rev ?? bodyRev);
              const nextTokensRev = Number(nextRow.tokens_rev ?? tokensRev);
              const updatedSceneId =
                typeof nextRow.updated_scene_id === "string"
                  ? nextRow.updated_scene_id
                  : null;
              catalogRev = Math.max(catalogRev, nextCatalogRev);
              bodyRev = Math.max(bodyRev, nextBodyRev);
              tokensRev = Math.max(tokensRev, nextTokensRev);
              handlers.onSync?.({
                catalogRev: nextCatalogRev,
                updatedSceneId,
                bodyRev: nextBodyRev,
                tokensRev: nextTokensRev,
              });
            },
          ),
        );
      }

      if (handlers.onTokenDrag) {
        unsubs.push(
          hub.onBroadcast("tactical_token_drag", (payload) => {
            const parsed = parseTokenDragPayload(payload);
            if (parsed) handlers.onTokenDrag?.(parsed);
          }),
        );
      }

      if (handlers.onPing) {
        unsubs.push(
          hub.onBroadcast("tactical_ping", (payload) => {
            const parsed = parsePingPayload(payload);
            if (parsed) handlers.onPing?.(parsed);
          }),
        );
      }

      if (handlers.onReconnect) {
        unsubs.push(hub.onReconnect(() => handlers.onReconnect?.()));
      }

      return () => {
        for (const unsub of unsubs) unsub();
      };
    },

    broadcastTokenDrag(payload: TacticalTokenDragPayload): void {
      if (!hub) return;
      void hub.sendBroadcast("tactical_token_drag", payload);
    },

    broadcastPing(payload: TacticalPingPayload): void {
      if (!hub) return;
      void hub.sendBroadcast("tactical_ping", payload);
    },

    getSyncRevisions() {
      return { catalogRev, bodyRev, tokensRev };
    },

    dispose() {
      urlCacheInstance?.clear();
    },
  };
}
