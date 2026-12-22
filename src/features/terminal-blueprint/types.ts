import type { BlueprintChannelStatus } from "../../lib/diagnosticsRegistry";

export const BLUEPRINT_GRID_MIN_W = 16;
export const BLUEPRINT_GRID_MAX_W = 96;
export const BLUEPRINT_GRID_MIN_H = 16;
export const BLUEPRINT_GRID_MAX_H = 64;

export const BLUEPRINT_MAX_MAPS = 12;
export const BLUEPRINT_MAX_FLOORS_PER_MAP = 8;
export const BLUEPRINT_MAX_DOORS = 120;
export const BLUEPRINT_MAX_STAMPS = 240;
export const BLUEPRINT_MAX_LABELS = 160;
export const BLUEPRINT_MAX_TOKENS = 80;

export const BLUEPRINT_GRID_PRESETS = [
  { id: "compact", label: "紧凑掩体", gridW: 48, gridH: 32 },
  { id: "standard", label: "标准工程", gridW: 64, gridH: 48 },
  { id: "hub", label: "大型地铁枢纽", gridW: 96, gridH: 64 },
] as const;

export const BLUEPRINT_STAMP_KINDS = [
  "elevator",
  "generator",
  "radiation",
  "rail",
  "vent",
  "camera",
  "crate",
  "stairs",
  "alarm",
] as const;

export type BlueprintStampKind = (typeof BLUEPRINT_STAMP_KINDS)[number];

export const BLUEPRINT_STAMP_LABELS: Record<BlueprintStampKind, string> = {
  elevator: "电梯井",
  generator: "发电机",
  radiation: "辐射区",
  rail: "铁轨",
  vent: "通风口",
  camera: "监控探头",
  crate: "补给箱",
  stairs: "楼梯",
  alarm: "告警灯",
};

export type BlueprintDoorOrientation = "h" | "v";
export type BlueprintDoorState = "open" | "closed" | "locked";
export type BlueprintLabelSize = "sm" | "md";
export type BlueprintRotation = 0 | 90 | 180 | 270;
export type BlueprintTokenKind =
  | "pc"
  | "npc"
  | "threat"
  | "objective"
  | "vehicle";

export const BLUEPRINT_TOKEN_LABELS: Record<BlueprintTokenKind, string> = {
  pc: "调查员",
  npc: "人员",
  threat: "威胁",
  objective: "目标",
  vehicle: "载具",
};

export const BLUEPRINT_ERROR_CODES = {
  NOT_FOUND: "BLUEPRINT_NOT_FOUND",
  CONFLICT: "BLUEPRINT_CONFLICT",
  LOCKED: "BLUEPRINT_LOCKED",
  TOO_LARGE: "BLUEPRINT_TOO_LARGE",
  INVALID_BODY: "BLUEPRINT_INVALID_BODY",
  DUPLICATE_CODE: "BLUEPRINT_DUPLICATE_CODE",
  OUT_OF_BOUNDS: "BLUEPRINT_OUT_OF_BOUNDS",
  INVALID_MOVE: "BLUEPRINT_INVALID_MOVE",
  TOKEN_NOT_OWNED: "TOKEN_NOT_OWNED",
  TOKEN_CONFLICT: "TOKEN_CONFLICT",
  MIGRATION_REQUIRED: "MIGRATION_REQUIRED",
  STORAGE_QUOTA_EXCEEDED: "STORAGE_QUOTA_EXCEEDED",
} as const;

export interface BlueprintMap {
  id: string;
  campaignId: string;
  title: string;
  sortOrder: number;
  isUnlocked: boolean;
  updatedAt: string;
}

export interface BlueprintFloorHeader {
  id: string;
  mapId: string;
  campaignId: string;
  code: string;
  title: string;
  sortOrder: number;
  isUnlocked: boolean;
  gridW: number;
  gridH: number;
  revision: number;
  updatedAt: string;
}

export interface BlueprintDoor {
  id: string;
  x: number;
  y: number;
  orientation: BlueprintDoorOrientation;
  state: BlueprintDoorState;
}

export interface BlueprintStamp {
  id: string;
  kind: BlueprintStampKind;
  x: number;
  y: number;
  rotation: BlueprintRotation;
}

export interface BlueprintLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  size: BlueprintLabelSize;
  noteId?: string;
}

export interface BlueprintToken {
  id: string;
  floorId: string;
  ownerUserId: string | null;
  kind: BlueprintTokenKind;
  label: string;
  glyph: string;
  isHidden: boolean;
  x: number;
  y: number;
  revision: number;
}

export interface BlueprintFloorBodyPayload {
  walkableBitsB64: string;
  revealedBitsB64: string;
  doors: BlueprintDoor[];
  stamps: BlueprintStamp[];
  labels: BlueprintLabel[];
}

export interface BlueprintFloorSnapshot extends BlueprintFloorBodyPayload {
  floorRev: number;
  header: BlueprintFloorHeader;
  tokens: BlueprintToken[];
}

export interface BlueprintCatalog {
  catalogRev: number;
  maps: BlueprintMap[];
  floorHeaders: BlueprintFloorHeader[];
}

export interface BlueprintTokenDragPreview {
  tokenId: string;
  floorId: string;
  x: number;
  y: number;
  senderId: string;
  seq: number;
  expiresAt: number;
}

export interface BlueprintRadarPing {
  id: string;
  floorId: string;
  x: number;
  y: number;
  senderId: string;
  senderName: string;
  createdAt: number;
  expiresAt: number;
}

export type BlueprintTool =
  | "select"
  | "brush"
  | "rect"
  | "corridor"
  | "erase"
  | "door"
  | "stamp"
  | "label"
  | "note_pin"
  | "fog_reveal"
  | "fog_hide"
  | "token"
  | "ping";

export type BlueprintSelection =
  | { kind: "door"; id: string }
  | { kind: "stamp"; id: string }
  | { kind: "label"; id: string }
  | { kind: "token"; id: string }
  | null;

export interface BlueprintStoreSnapshot {
  catalogRev: number;
  floorRev: number;
  maps: BlueprintMap[];
  floorHeaders: BlueprintFloorHeader[];
  activeMapId: string | null;
  activeFloorId: string | null;
  floor: BlueprintFloorSnapshot | null;
  loadingCatalog: boolean;
  loadingFloor: boolean;
  saving: boolean;
  pendingWriteCount: number;
  canUndo: boolean;
  canRedo: boolean;
  previewAsPlayer: boolean;
  channelStatus: BlueprintChannelStatus;
  migrationMissing: boolean;
  error: string;
  notice: string;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
  pings: BlueprintRadarPing[];
}

export interface SaveBlueprintMapInput {
  mapId?: string | null;
  title: string;
  sortOrder?: number;
  isUnlocked?: boolean;
}

export interface SaveBlueprintFloorMetaInput {
  mapId: string;
  floorId?: string | null;
  code: string;
  title: string;
  sortOrder?: number;
  isUnlocked?: boolean;
  gridW?: number;
  gridH?: number;
}

export interface SaveBlueprintTokenInput {
  floorId: string;
  tokenId?: string | null;
  ownerUserId?: string | null;
  kind: BlueprintTokenKind;
  label: string;
  glyph: string;
  isHidden?: boolean;
  x: number;
  y: number;
}

export interface BlueprintRepository {
  listCatalog(): Promise<BlueprintCatalog>;
  getFloor(floorId: string, asPlayer?: boolean): Promise<BlueprintFloorSnapshot>;
  saveMap(
    input: SaveBlueprintMapInput,
  ): Promise<{ map: BlueprintMap; catalogRev: number }>;
  deleteMap(
    mapId: string,
  ): Promise<{ deletedMapId: string; catalogRev: number }>;
  saveFloorMeta(
    input: SaveBlueprintFloorMetaInput,
  ): Promise<{ floorHeader: BlueprintFloorHeader; catalogRev: number }>;
  deleteFloor(
    floorId: string,
  ): Promise<{ deletedFloorId: string; catalogRev: number }>;
  saveFloorBody(
    floorId: string,
    expectedRevision: number,
    body: BlueprintFloorBodyPayload,
  ): Promise<{ floorId: string; revision: number; floorRev: number }>;
  saveToken(
    input: SaveBlueprintTokenInput,
  ): Promise<{ token: BlueprintToken; floorRev: number }>;
  deleteToken(
    tokenId: string,
  ): Promise<{ deletedTokenId: string; floorRev: number }>;
  moveToken(
    tokenId: string,
    x: number,
    y: number,
    expectedRevision: number,
  ): Promise<{ token: BlueprintToken; floorRev: number }>;
  subscribeLocal?(onExternalChange: () => void): () => void;
}

export function formatBlueprintError(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause);
  if (/MIGRATION_REQUIRED|PGRST202/.test(text)) {
    return "服务器尚未部署工程蓝图迁移（20261214020000_terminal_blueprint_maps.sql），暂不可读写多人蓝图。";
  }
  if (/BLUEPRINT_CONFLICT|TOKEN_CONFLICT/.test(text)) {
    return "蓝图已被其他端更新，已同步最新权威版本。";
  }
  if (/BLUEPRINT_LOCKED/.test(text)) {
    return "当前蓝图或楼层尚未向玩家解锁。";
  }
  if (/BLUEPRINT_NOT_FOUND/.test(text)) {
    return "目标蓝图、楼层或棋子已不存在。";
  }
  if (/BLUEPRINT_TOO_LARGE/.test(text)) {
    return "超出蓝图数量、楼层尺寸或单层元素上限。";
  }
  if (/BLUEPRINT_INVALID_BODY/.test(text)) {
    return "蓝图数据格式无效，请检查后重试。";
  }
  if (/BLUEPRINT_DUPLICATE_CODE/.test(text)) {
    return "同一蓝图内楼层编号不能重复。";
  }
  if (/BLUEPRINT_OUT_OF_BOUNDS/.test(text)) {
    return "坐标超出当前楼层网格范围。";
  }
  if (/BLUEPRINT_INVALID_MOVE/.test(text)) {
    return "棋子只能移动到已揭示的可行走区域。";
  }
  if (/TOKEN_NOT_OWNED|CAMPAIGN_ROLE_REQUIRED/.test(text)) {
    return "你没有操作这项蓝图内容的权限。";
  }
  if (/STORAGE_QUOTA_EXCEEDED|QuotaExceededError/.test(text)) {
    return "浏览器本地存储空间不足，无法保存演示蓝图（请清理旧数据后重试）。";
  }
  return text;
}
