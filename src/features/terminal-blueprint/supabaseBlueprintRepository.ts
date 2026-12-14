import { rpc } from "../../lib/supabase/client.ts";
import { recordLastRpcError } from "../../lib/diagnosticsRegistry.ts";
import {
  BLUEPRINT_ERROR_CODES,
  type BlueprintCatalog,
  type BlueprintFloorBodyPayload,
  type BlueprintFloorHeader,
  type BlueprintFloorSnapshot,
  type BlueprintMap,
  type BlueprintRepository,
  type BlueprintToken,
  type SaveBlueprintFloorMetaInput,
  type SaveBlueprintMapInput,
  type SaveBlueprintTokenInput,
} from "./types.ts";

export type RpcCaller = <T>(
  name: string,
  args?: Record<string, unknown>,
) => Promise<T>;

function wrapRpcError(rpcName: string, cause: unknown): Error {
  const errObj = cause as { code?: unknown; message?: unknown } | null;
  const code = typeof errObj?.code === "string" ? errObj.code : "";
  const msg = cause instanceof Error ? cause.message : String(cause ?? "");
  if (
    code === "PGRST202" ||
    /PGRST202|Could not find the function|does not exist/i.test(msg)
  ) {
    recordLastRpcError({
      rpcName,
      code: BLUEPRINT_ERROR_CODES.MIGRATION_REQUIRED,
      message: msg || `RPC ${rpcName} missing`,
      at: new Date().toISOString(),
    });
    const wrapped = new Error(`${BLUEPRINT_ERROR_CODES.MIGRATION_REQUIRED}:${rpcName}`);
    (wrapped as Error & { code?: string; rpcName?: string }).code =
      BLUEPRINT_ERROR_CODES.MIGRATION_REQUIRED;
    (wrapped as Error & { code?: string; rpcName?: string }).rpcName = rpcName;
    return wrapped;
  }
  if (cause instanceof Error) {
    recordLastRpcError({
      rpcName,
      code: code || "BLUEPRINT_RPC_FAILED",
      message: msg,
      at: new Date().toISOString(),
    });
    (cause as Error & { rpcName?: string }).rpcName = rpcName;
    return cause;
  }
  recordLastRpcError({
    rpcName,
    code: code || "BLUEPRINT_RPC_FAILED",
    message: msg || "BLUEPRINT_RPC_FAILED",
    at: new Date().toISOString(),
  });
  const fallback = new Error(msg || "BLUEPRINT_RPC_FAILED");
  (fallback as Error & { rpcName?: string }).rpcName = rpcName;
  return fallback;
}

export function createSupabaseBlueprintRepository(
  campaignId: string,
  callRpc: RpcCaller = rpc,
): BlueprintRepository {
  async function invoke<T>(
    name: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    try {
      return await callRpc<T>(name, args);
    } catch (cause) {
      throw wrapRpcError(name, cause);
    }
  }

  return {
    async listCatalog(): Promise<BlueprintCatalog> {
      const data = await invoke<BlueprintCatalog>("list_blueprint_catalog", {
        p_campaign_id: campaignId,
      });
      return {
        catalogRev: Number(data?.catalogRev ?? 0),
        maps: Array.isArray(data?.maps) ? data.maps : [],
        floorHeaders: Array.isArray(data?.floorHeaders) ? data.floorHeaders : [],
      };
    },

    async getFloor(
      floorId: string,
      asPlayer = false,
    ): Promise<BlueprintFloorSnapshot> {
      return invoke<BlueprintFloorSnapshot>("get_blueprint_floor", {
        p_floor_id: floorId,
        p_as_player: Boolean(asPlayer),
      });
    },

    async saveMap(
      input: SaveBlueprintMapInput,
    ): Promise<{ map: BlueprintMap; catalogRev: number }> {
      return invoke<{ map: BlueprintMap; catalogRev: number }>(
        "save_blueprint_map",
        {
          p_campaign_id: campaignId,
          p_map_id: input.mapId ?? null,
          p_title: input.title,
          p_sort_order: input.sortOrder ?? 0,
          p_is_unlocked: input.isUnlocked ?? false,
        },
      );
    },

    async deleteMap(
      mapId: string,
    ): Promise<{ deletedMapId: string; catalogRev: number }> {
      return invoke<{ deletedMapId: string; catalogRev: number }>(
        "delete_blueprint_map",
        { p_map_id: mapId },
      );
    },

    async saveFloorMeta(
      input: SaveBlueprintFloorMetaInput,
    ): Promise<{ floorHeader: BlueprintFloorHeader; catalogRev: number }> {
      return invoke<{ floorHeader: BlueprintFloorHeader; catalogRev: number }>(
        "save_blueprint_floor_meta",
        {
          p_map_id: input.mapId,
          p_floor_id: input.floorId ?? null,
          p_code: input.code,
          p_title: input.title,
          p_sort_order: input.sortOrder ?? 0,
          p_is_unlocked: input.isUnlocked ?? false,
          p_grid_w: input.gridW ?? 64,
          p_grid_h: input.gridH ?? 48,
        },
      );
    },

    async deleteFloor(
      floorId: string,
    ): Promise<{ deletedFloorId: string; catalogRev: number }> {
      return invoke<{ deletedFloorId: string; catalogRev: number }>(
        "delete_blueprint_floor",
        { p_floor_id: floorId },
      );
    },

    async saveFloorBody(
      floorId: string,
      expectedRevision: number,
      body: BlueprintFloorBodyPayload,
    ): Promise<{ floorId: string; revision: number; floorRev: number }> {
      return invoke<{ floorId: string; revision: number; floorRev: number }>(
        "save_blueprint_floor_body",
        {
          p_floor_id: floorId,
          p_expected_revision: expectedRevision,
          p_body: body,
        },
      );
    },

    async saveToken(
      input: SaveBlueprintTokenInput,
    ): Promise<{ token: BlueprintToken; floorRev: number }> {
      return invoke<{ token: BlueprintToken; floorRev: number }>(
        "save_blueprint_token",
        {
          p_floor_id: input.floorId,
          p_token_id: input.tokenId ?? null,
          p_owner_user_id: input.ownerUserId ?? null,
          p_kind: input.kind,
          p_label: input.label,
          p_glyph: input.glyph,
          p_is_hidden: input.isHidden ?? false,
          p_x: input.x,
          p_y: input.y,
        },
      );
    },

    async deleteToken(
      tokenId: string,
    ): Promise<{ deletedTokenId: string; floorRev: number }> {
      return invoke<{ deletedTokenId: string; floorRev: number }>(
        "delete_blueprint_token",
        { p_token_id: tokenId },
      );
    },

    async moveToken(
      tokenId: string,
      x: number,
      y: number,
      expectedRevision: number,
    ): Promise<{ token: BlueprintToken; floorRev: number }> {
      return invoke<{ token: BlueprintToken; floorRev: number }>(
        "move_blueprint_token",
        {
          p_token_id: tokenId,
          p_x: x,
          p_y: y,
          p_expected_revision: expectedRevision,
        },
      );
    },
  };
}
