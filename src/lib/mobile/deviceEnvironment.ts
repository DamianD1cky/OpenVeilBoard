export type DeviceClass = "desktop" | "mobile";
export type DeviceClassSource = "query" | "heuristic";
export type InputProfile = "mouse" | "touch" | "hybrid";
export type ViewportOrientation = "landscape" | "portrait";
export type ViewportTier =
  | "landscape-compact"
  | "portrait-compact"
  | "regular";

export interface DeviceEnvironment {
  deviceClass: DeviceClass;
  deviceClassSource: DeviceClassSource;
  inputProfile: InputProfile;
  orientation: ViewportOrientation;
  viewportTier: ViewportTier;
}

export interface DeviceEnvironmentSignals {
  search?: string;
  sessionUiOverride?: DeviceClass | null;
  pointerCoarse: boolean;
  hoverNone: boolean;
  anyPointerCoarse: boolean;
  anyPointerFine: boolean;
  screenWidth: number;
  screenHeight: number;
  innerWidth: number;
  innerHeight: number;
  userAgentDataMobile?: boolean;
}

export interface DemoUrlOverrides {
  demo: boolean;
  role: "gm" | "player" | "observer";
  surfaceMode: "physical" | "terminal";
  debug: boolean;
}

const UI_OVERRIDE_SESSION_KEY = "veilboard:ui-override";
let memoryUiOverride: DeviceClass | null = null;

function parseUiOverride(value: string | null): DeviceClass | null {
  const normalized = (value ?? "").trim().toLowerCase();
  if (normalized === "desktop" || normalized === "mobile") {
    return normalized;
  }
  return null;
}

export function readSessionUiOverride(): DeviceClass | null {
  if (memoryUiOverride) return memoryUiOverride;
  try {
    if (typeof sessionStorage !== "undefined") {
      const stored = parseUiOverride(
        sessionStorage.getItem(UI_OVERRIDE_SESSION_KEY),
      );
      if (stored) {
        memoryUiOverride = stored;
        return stored;
      }
    }
  } catch {}
  return null;
}

export function setSessionUiOverride(next: DeviceClass | null): void {
  memoryUiOverride = next;
  try {
    if (typeof sessionStorage !== "undefined") {
      if (next) {
        sessionStorage.setItem(UI_OVERRIDE_SESSION_KEY, next);
      } else {
        sessionStorage.removeItem(UI_OVERRIDE_SESSION_KEY);
      }
    }
  } catch {}
}

export function parseDemoUrlOverrides(
  search = typeof window !== "undefined" ? window.location.search : "",
): DemoUrlOverrides {
  const params = new URLSearchParams(search);
  const demo = params.get("demo") === "1";
  const rawRole = (params.get("role") ?? "").trim().toLowerCase();
  const role: "gm" | "player" | "observer" =
    rawRole === "pl" || rawRole === "player"
      ? "player"
      : rawRole === "obs" || rawRole === "observer"
        ? "observer"
        : "gm";
  const rawSurface = (params.get("surface") ?? "").trim().toLowerCase();
  const surfaceMode: "physical" | "terminal" =
    rawSurface === "terminal" ? "terminal" : "physical";
  const debug = params.get("debug") === "1";
  return { demo, role, surfaceMode, debug };
}

export function resolveDeviceEnvironment(
  signals: DeviceEnvironmentSignals,
): DeviceEnvironment {
  const params = new URLSearchParams(signals.search ?? "");
  const queryOverride = parseUiOverride(params.get("ui"));
  const explicitOverride = queryOverride ?? signals.sessionUiOverride ?? null;

  const innerWidth = Math.max(1, Number(signals.innerWidth) || 1280);
  const innerHeight = Math.max(1, Number(signals.innerHeight) || 720);
  const rawScreenMin =
    signals.screenWidth > 0 && signals.screenHeight > 0
      ? Math.min(signals.screenWidth, signals.screenHeight)
      : Math.min(innerWidth, innerHeight);

  let deviceClass: DeviceClass;
  let deviceClassSource: DeviceClassSource;
  if (explicitOverride) {
    deviceClass = explicitOverride;
    deviceClassSource = "query";
  } else {
    const isMobileHeuristic =
      signals.pointerCoarse &&
      ((signals.hoverNone && rawScreenMin <= 520) ||
        Boolean(signals.userAgentDataMobile));
    deviceClass = isMobileHeuristic ? "mobile" : "desktop";
    deviceClassSource = "heuristic";
  }

  let inputProfile: InputProfile;
  if (signals.anyPointerCoarse && signals.anyPointerFine) {
    inputProfile = "hybrid";
  } else if (signals.anyPointerCoarse || signals.pointerCoarse) {
    inputProfile = "touch";
  } else {
    inputProfile = "mouse";
  }

  const orientation: ViewportOrientation =
    innerWidth >= innerHeight ? "landscape" : "portrait";

  let viewportTier: ViewportTier;
  if (orientation === "landscape" && innerHeight <= 500) {
    viewportTier = "landscape-compact";
  } else if (orientation === "portrait" && innerWidth <= 520) {
    viewportTier = "portrait-compact";
  } else {
    viewportTier = "regular";
  }

  return {
    deviceClass,
    deviceClassSource,
    inputProfile,
    orientation,
    viewportTier,
  };
}

function safeMatchMedia(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

export function detectDeviceEnvironment(
  searchOverride?: string,
): DeviceEnvironment {
  if (typeof window === "undefined") {
    return resolveDeviceEnvironment({
      search: searchOverride ?? "",
      sessionUiOverride: readSessionUiOverride(),
      pointerCoarse: false,
      hoverNone: false,
      anyPointerCoarse: false,
      anyPointerFine: true,
      screenWidth: 1440,
      screenHeight: 900,
      innerWidth: 1440,
      innerHeight: 900,
      userAgentDataMobile: false,
    });
  }

  const search = searchOverride ?? window.location.search;
  const queryOverride = parseUiOverride(new URLSearchParams(search).get("ui"));
  if (queryOverride) {
    setSessionUiOverride(queryOverride);
  }
  const uaData = (
    navigator as Navigator & { userAgentData?: { mobile?: boolean } }
  ).userAgentData;

  return resolveDeviceEnvironment({
    search,
    sessionUiOverride: queryOverride ?? readSessionUiOverride(),
    pointerCoarse: safeMatchMedia("(pointer: coarse)"),
    hoverNone: safeMatchMedia("(hover: none)"),
    anyPointerCoarse: safeMatchMedia("(any-pointer: coarse)"),
    anyPointerFine: safeMatchMedia("(any-pointer: fine)"),
    screenWidth: window.screen?.width ?? window.innerWidth,
    screenHeight: window.screen?.height ?? window.innerHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    userAgentDataMobile: Boolean(uaData?.mobile),
  });
}

export function buildEscapeHatchUrl(
  target: DeviceClass,
  currentHref = typeof window !== "undefined" ? window.location.href : "http://localhost/",
): string {
  const url = new URL(currentHref);
  url.searchParams.set("ui", target);
  return url.toString();
}
