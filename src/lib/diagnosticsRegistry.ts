export interface ThemeDiagnosticsSlice {
  worldId: string;
  renderStyle: string;
  compositeMode?: string;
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

let sheetsProvider: SheetsDiagnosticsProvider | null = null;
let themeProvider: ThemeDiagnosticsProvider | null = null;
let surfaceProvider: SurfaceDiagnosticsProvider | null = null;
let blueprintProvider: BlueprintDiagnosticsProvider | null = null;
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

export function recordLastRpcError(error: RpcErrorSnapshot | null): void {
  lastRpcError = error;
}

export function readRegisteredDiagnostics(): {
  sheets: Record<string, unknown> | null;
  theme: ThemeDiagnosticsSlice | null;
  surfaceMode: "physical" | "terminal" | null;
  surfaceModeSource: "db" | "fallback" | "demo" | null;
  blueprint: BlueprintDiagnosticsSlice | null;
  lastRpcError: RpcErrorSnapshot | null;
} {
  const surface = surfaceProvider ? surfaceProvider() : null;
  return {
    sheets: sheetsProvider ? sheetsProvider() : null,
    theme: themeProvider ? themeProvider() : null,
    surfaceMode: surface?.surfaceMode ?? null,
    surfaceModeSource: surface?.surfaceModeSource ?? null,
    blueprint: blueprintProvider ? blueprintProvider() : null,
    lastRpcError,
  };
}
