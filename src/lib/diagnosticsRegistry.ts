export interface ThemeDiagnosticsSlice {
  worldId: string;
  shellKind?: string;
  presetId?: string;
  surfaceVersion?: number;
}

export interface SurfaceDiagnosticsSlice {
  surfaceMode: "physical" | "terminal";
  surfaceModeSource: "db" | "fallback" | "demo";
}

export type BlueprintChannelStatus =
  | "IDLE"
  | "CONNECTING"
  | "SUBSCRIBED"
  | "RECONNECTING"
  | "ERROR";

export interface BlueprintDiagnosticsSlice {
  mapId: string | null;
  floorId: string | null;
  revision: number | null;
  channelStatus: BlueprintChannelStatus;
  pendingWriteCount: number;
}

export type WebGpuLifecycleState =
  | "idle"
  | "loading"
  | "ready"
  | "unsupported"
  | "lost";

export interface GpuDiagnosticsSlice {
  webgpuState: WebGpuLifecycleState;
  recoveryExhausted: boolean;
  adapterInfo: {
    vendor?: string;
    architecture?: string;
    description?: string;
  } | null;
  maxTextureDimension2D: number | null;
  samples: number | null;
  dpr: number | null;
  lostCount: number;
  lastLostReason: string | null;
  uncapturedErrorCount: number;
  renderPaused: boolean;
}

export interface MobileDiagnosticsSlice {
  deviceClass: "desktop" | "mobile";
  deviceClassSource: "query" | "heuristic";
  inputProfile: "mouse" | "touch" | "hybrid";
  orientation: "landscape" | "portrait";
  viewportTier: "landscape-compact" | "portrait-compact" | "regular";
  stageSize: { width: number; height: number };
  visualViewportHeight: number;
  safeAreaInsets: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
}

export interface TacticalMapDiagnosticsSlice {
  activeSceneId: string | null;
  repositoryMode: "supabase" | "local";
  bodyRev: number;
  tokensRev: number;
  pendingMoveCount: number;
  imageCacheSize: number;
  imageErrorCount: number;
  textureCopySecurityErrorCount: number;
  authDeniedCount: number;
  viewport?: {
    scale: number;
    tx: number;
    ty: number;
    cssW: number;
    cssH: number;
  };
  tokens?: Array<{
    id: string;
    label: string;
    faction: string;
    ownerUserId: string | null;
    x: number;
    y: number;
    screenX: number;
    screenY: number;
  }>;
  lastBlockedNotice?: string | null;
}

export type RoomSyncHubStatus =
  | "idle"
  | "connecting"
  | "subscribed"
  | "reconnecting"
  | "offline"
  | "error";

export interface BoardRealtimeDiagnosticsSlice {
  hubStatus: RoomSyncHubStatus;
  activeChannelCount: number;
  reconnectCount: number;
  refreshCoalescedCount: number;
  sheetDeltaCoalescedRatio: number;
  authTransientNetworkErrors: number;
}

export interface RpcErrorSnapshot {
  rpcName: string;
  code: string;
  message: string;
  at: string;
}

export type SheetsDiagnosticsProvider = () => Record<string, unknown> | null;
export type ThemeDiagnosticsProvider = () => ThemeDiagnosticsSlice | null;
export type SurfaceDiagnosticsProvider = () => SurfaceDiagnosticsSlice | null;
export type BlueprintDiagnosticsProvider = () => BlueprintDiagnosticsSlice | null;
export type GpuDiagnosticsProvider = () => GpuDiagnosticsSlice | null;
export type MobileDiagnosticsProvider = () => MobileDiagnosticsSlice | null;
export type TacticalMapDiagnosticsProvider = () => TacticalMapDiagnosticsSlice | null;
export type BoardRealtimeDiagnosticsProvider = () => Omit<
  BoardRealtimeDiagnosticsSlice,
  "refreshCoalescedCount" | "sheetDeltaCoalescedRatio" | "authTransientNetworkErrors"
> &
  Partial<
    Pick<
      BoardRealtimeDiagnosticsSlice,
      "refreshCoalescedCount" | "sheetDeltaCoalescedRatio" | "authTransientNetworkErrors"
    >
  > | null;
export type RefreshCoalescedProvider = () => number;
export type SheetDeltaCoalescedRatioProvider = () => number;

let sheetsProvider: SheetsDiagnosticsProvider | null = null;
let themeProvider: ThemeDiagnosticsProvider | null = null;
let surfaceProvider: SurfaceDiagnosticsProvider | null = null;
let blueprintProvider: BlueprintDiagnosticsProvider | null = null;
let gpuProvider: GpuDiagnosticsProvider | null = null;
let mobileProvider: MobileDiagnosticsProvider | null = null;
let tacticalMapProvider: TacticalMapDiagnosticsProvider | null = null;
let boardRealtimeProvider: BoardRealtimeDiagnosticsProvider | null = null;
let refreshCoalescedProvider: RefreshCoalescedProvider | null = null;
let sheetDeltaRatioProvider: SheetDeltaCoalescedRatioProvider | null = null;
let authTransientNetworkErrors = 0;
let textureCopySecurityErrorCount = 0;
let lastRpcError: RpcErrorSnapshot | null = null;

export function registerSheetsDiagnostics(
  provider: SheetsDiagnosticsProvider | null,
): () => void {
  sheetsProvider = provider;
  return () => {
    if (sheetsProvider === provider) {
      sheetsProvider = null;
    }
  };
}

export function registerThemeDiagnostics(
  provider: ThemeDiagnosticsProvider | null,
): () => void {
  themeProvider = provider;
  return () => {
    if (themeProvider === provider) {
      themeProvider = null;
    }
  };
}

export function registerSurfaceDiagnostics(
  provider: SurfaceDiagnosticsProvider | null,
): () => void {
  surfaceProvider = provider;
  return () => {
    if (surfaceProvider === provider) {
      surfaceProvider = null;
    }
  };
}

export function registerBlueprintDiagnostics(
  provider: BlueprintDiagnosticsProvider | null,
): () => void {
  blueprintProvider = provider;
  return () => {
    if (blueprintProvider === provider) {
      blueprintProvider = null;
    }
  };
}

export function registerGpuDiagnostics(
  provider: GpuDiagnosticsProvider | null,
): () => void {
  gpuProvider = provider;
  return () => {
    if (gpuProvider === provider) {
      gpuProvider = null;
    }
  };
}

export function registerMobileDiagnostics(
  provider: MobileDiagnosticsProvider | null,
): () => void {
  mobileProvider = provider;
  return () => {
    if (mobileProvider === provider) {
      mobileProvider = null;
    }
  };
}

export function registerTacticalMapDiagnostics(
  provider: TacticalMapDiagnosticsProvider | null,
): () => void {
  tacticalMapProvider = provider;
  return () => {
    if (tacticalMapProvider === provider) {
      tacticalMapProvider = null;
    }
  };
}

export function registerBoardRealtimeDiagnostics(
  provider: BoardRealtimeDiagnosticsProvider | null,
): () => void {
  boardRealtimeProvider = provider;
  return () => {
    if (boardRealtimeProvider === provider) {
      boardRealtimeProvider = null;
    }
  };
}

export function registerRefreshCoalescedDiagnostics(
  provider: RefreshCoalescedProvider | null,
): () => void {
  refreshCoalescedProvider = provider;
  return () => {
    if (refreshCoalescedProvider === provider) {
      refreshCoalescedProvider = null;
    }
  };
}

export function registerSheetDeltaCoalescedRatioDiagnostics(
  provider: SheetDeltaCoalescedRatioProvider | null,
): () => void {
  sheetDeltaRatioProvider = provider;
  return () => {
    if (sheetDeltaRatioProvider === provider) {
      sheetDeltaRatioProvider = null;
    }
  };
}

export function recordAuthTransientNetworkError(): number {
  authTransientNetworkErrors += 1;
  return authTransientNetworkErrors;
}

export function getAuthTransientNetworkErrors(): number {
  return authTransientNetworkErrors;
}

export function resetAuthTransientNetworkErrorsForTest(): void {
  authTransientNetworkErrors = 0;
}

export function recordTextureCopySecurityError(): number {
  textureCopySecurityErrorCount += 1;
  return textureCopySecurityErrorCount;
}

export function getTextureCopySecurityErrorCount(): number {
  return textureCopySecurityErrorCount;
}

export function recordLastRpcError(error: RpcErrorSnapshot | null): void {
  lastRpcError = error;
}

const SENSITIVE_KEY_PATTERN =
  /^(email|authorization|password|apikey|api_key|access_token|refresh_token|jwt|secret|secret_?overlay|secret_?core|secret_?modules|secret_?portrait_?path|gm_?image_?path|gm_?src|hidden_?tokens|hidden_?pins)$/i;
const JWT_VALUE_PATTERN =
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const EMAIL_VALUE_PATTERN =
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const SIGNED_URL_QUERY_PATTERN =
  /([?&](?:token|apikey|api_key|access_token|refresh_token|X-Amz-Signature|X-Amz-Security-Token|sig)=)[^&#\s]+/gi;

function sanitizeString(input: string): string {
  return input
    .replace(JWT_VALUE_PATTERN, "[REDACTED_JWT]")
    .replace(SIGNED_URL_QUERY_PATTERN, "$1[REDACTED]")
    .replace(EMAIL_VALUE_PATTERN, "[REDACTED_EMAIL]");
}

export function sanitizeDiagnosticsValue<T>(value: T, depth = 0): unknown {
  if (depth > 8) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return sanitizeString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDiagnosticsValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const clean: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(record)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      clean[key] = sanitizeDiagnosticsValue(item, depth + 1);
    }
    return clean;
  }
  return String(value);
}

function buildBoardRealtimeSlice(): BoardRealtimeDiagnosticsSlice | null {
  const hubSlice = boardRealtimeProvider ? boardRealtimeProvider() : null;
  if (!hubSlice && !refreshCoalescedProvider && !sheetDeltaRatioProvider && authTransientNetworkErrors === 0) {
    return null;
  }
  return {
    hubStatus: hubSlice?.hubStatus ?? "idle",
    activeChannelCount: hubSlice?.activeChannelCount ?? 0,
    reconnectCount: hubSlice?.reconnectCount ?? 0,
    refreshCoalescedCount:
      hubSlice?.refreshCoalescedCount ??
      (refreshCoalescedProvider ? refreshCoalescedProvider() : 0),
    sheetDeltaCoalescedRatio:
      hubSlice?.sheetDeltaCoalescedRatio ??
      (sheetDeltaRatioProvider ? sheetDeltaRatioProvider() : 0),
    authTransientNetworkErrors:
      hubSlice?.authTransientNetworkErrors ?? authTransientNetworkErrors,
  };
}

export function readRegisteredDiagnostics(): {
  sheets: Record<string, unknown> | null;
  theme: ThemeDiagnosticsSlice | null;
  surfaceMode: "physical" | "terminal" | null;
  surfaceModeSource: "db" | "fallback" | "demo" | null;
  blueprint: BlueprintDiagnosticsSlice | null;
  gpu: GpuDiagnosticsSlice | null;
  mobile: MobileDiagnosticsSlice | null;
  tacticalMap: TacticalMapDiagnosticsSlice | null;
  boardRealtime: BoardRealtimeDiagnosticsSlice | null;
  lastRpcError: RpcErrorSnapshot | null;
} {
  const surface = surfaceProvider ? surfaceProvider() : null;
  const rawTacticalMap = tacticalMapProvider ? tacticalMapProvider() : null;
  const tacticalMap = rawTacticalMap
    ? {
        ...rawTacticalMap,
        textureCopySecurityErrorCount: Math.max(
          rawTacticalMap.textureCopySecurityErrorCount,
          textureCopySecurityErrorCount,
        ),
      }
    : null;
  return {
    sheets: sheetsProvider ? sheetsProvider() : null,
    theme: themeProvider ? themeProvider() : null,
    surfaceMode: surface?.surfaceMode ?? null,
    surfaceModeSource: surface?.surfaceModeSource ?? null,
    blueprint: blueprintProvider ? blueprintProvider() : null,
    gpu: gpuProvider ? gpuProvider() : null,
    mobile: mobileProvider ? mobileProvider() : null,
    tacticalMap,
    boardRealtime: buildBoardRealtimeSlice(),
    lastRpcError,
  };
}

export function exportSanitizedDiagnosticsJson(
  extra?: Record<string, unknown>,
): string {
  const registered = readRegisteredDiagnostics();
  const sanitizedTacticalMap = registered.tacticalMap
    ? {
        activeSceneId: registered.tacticalMap.activeSceneId,
        repositoryMode: registered.tacticalMap.repositoryMode,
        bodyRev: registered.tacticalMap.bodyRev,
        tokensRev: registered.tacticalMap.tokensRev,
        pendingMoveCount: registered.tacticalMap.pendingMoveCount,
        imageCacheSize: registered.tacticalMap.imageCacheSize,
        imageErrorCount: registered.tacticalMap.imageErrorCount,
        textureCopySecurityErrorCount:
          registered.tacticalMap.textureCopySecurityErrorCount,
        authDeniedCount: registered.tacticalMap.authDeniedCount,
      }
    : null;
  const payload = {
    exportedAt: new Date().toISOString(),
    ...registered,
    tacticalMap: sanitizedTacticalMap,
    ...(extra ?? {}),
  };
  return JSON.stringify(sanitizeDiagnosticsValue(payload), null, 2);
}
