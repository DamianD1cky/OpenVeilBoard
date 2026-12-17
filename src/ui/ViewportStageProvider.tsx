import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  detectDeviceEnvironment,
  parseDemoUrlOverrides,
  setSessionUiOverride,
  type DeviceClass,
  type DeviceEnvironment,
} from "../lib/mobile/deviceEnvironment";
import { registerMobileDiagnostics } from "../lib/diagnosticsRegistry";

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ViewportStageValue extends DeviceEnvironment {
  isMobileUi: boolean;
  stageWidth: number;
  stageHeight: number;
  visualViewportHeight: number;
  visualViewportOffsetTop: number;
  safeAreaInsets: SafeAreaInsets;
  debugMode: boolean;
  portraitHintDismissed: boolean;
  dismissPortraitHint: () => void;
  switchUiMode: (target: DeviceClass) => void;
}

const PORTRAIT_HINT_SESSION_KEY = "veilboard:portrait-hint-dismissed";

function readPortraitHintDismissed(): boolean {
  try {
    return (
      typeof sessionStorage !== "undefined" &&
      sessionStorage.getItem(PORTRAIT_HINT_SESSION_KEY) === "1"
    );
  } catch {
    return false;
  }
}

function measureSafeAreaInsets(): SafeAreaInsets {
  if (typeof document === "undefined" || !document.body) {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  try {
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;inset:0;visibility:hidden;pointer-events:none;" +
      "padding-top:env(safe-area-inset-top,0px);" +
      "padding-right:env(safe-area-inset-right,0px);" +
      "padding-bottom:env(safe-area-inset-bottom,0px);" +
      "padding-left:env(safe-area-inset-left,0px);";
    document.body.appendChild(probe);
    const style = window.getComputedStyle(probe);
    const insets = {
      top: Number.parseFloat(style.paddingTop) || 0,
      right: Number.parseFloat(style.paddingRight) || 0,
      bottom: Number.parseFloat(style.paddingBottom) || 0,
      left: Number.parseFloat(style.paddingLeft) || 0,
    };
    probe.remove();
    return insets;
  } catch {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
}

interface StageMetrics {
  env: DeviceEnvironment;
  stageWidth: number;
  stageHeight: number;
  visualViewportHeight: number;
  visualViewportOffsetTop: number;
  safeAreaInsets: SafeAreaInsets;
}

function readStageMetrics(): StageMetrics {
  const env = detectDeviceEnvironment();
  if (typeof window === "undefined") {
    return {
      env,
      stageWidth: 1440,
      stageHeight: 900,
      visualViewportHeight: 900,
      visualViewportOffsetTop: 0,
      safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    };
  }
  const vv = window.visualViewport;
  return {
    env,
    stageWidth: window.innerWidth,
    stageHeight: window.innerHeight,
    visualViewportHeight: vv?.height ?? window.innerHeight,
    visualViewportOffsetTop: vv?.offsetTop ?? 0,
    safeAreaInsets: measureSafeAreaInsets(),
  };
}

const DEFAULT_STAGE_VALUE: ViewportStageValue = {
  deviceClass: "desktop",
  deviceClassSource: "heuristic",
  inputProfile: "mouse",
  orientation: "landscape",
  viewportTier: "regular",
  isMobileUi: false,
  stageWidth: 1440,
  stageHeight: 900,
  visualViewportHeight: 900,
  visualViewportOffsetTop: 0,
  safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
  debugMode: false,
  portraitHintDismissed: false,
  dismissPortraitHint: () => {},
  switchUiMode: () => {},
};

const ViewportStageContext =
  createContext<ViewportStageValue>(DEFAULT_STAGE_VALUE);

export function ViewportStageProvider({ children }: { children: ReactNode }) {
  const [metrics, setMetrics] = useState<StageMetrics>(() => readStageMetrics());
  const [portraitHintDismissed, setPortraitHintDismissed] = useState<boolean>(
    () => readPortraitHintDismissed(),
  );
  const debugMode = useMemo(() => parseDemoUrlOverrides().debug, []);

  const syncStage = useCallback(() => {
    setMetrics(readStageMetrics());
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    const mediaQueries = [
      "(pointer: coarse)",
      "(hover: none)",
      "(any-pointer: coarse)",
      "(any-pointer: fine)",
    ].map((query) => window.matchMedia(query));

    window.addEventListener("resize", syncStage, { passive: true });
    window.addEventListener("orientationchange", syncStage, { passive: true });
    vv?.addEventListener("resize", syncStage, { passive: true });
    vv?.addEventListener("scroll", syncStage, { passive: true });
    mediaQueries.forEach((mq) => mq.addEventListener?.("change", syncStage));
    syncStage();

    return () => {
      window.removeEventListener("resize", syncStage);
      window.removeEventListener("orientationchange", syncStage);
      vv?.removeEventListener("resize", syncStage);
      vv?.removeEventListener("scroll", syncStage);
      mediaQueries.forEach((mq) =>
        mq.removeEventListener?.("change", syncStage),
      );
    };
  }, [syncStage]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.deviceUi = metrics.env.deviceClass;
    root.dataset.orientation = metrics.env.orientation;
    root.dataset.input = metrics.env.inputProfile;
    root.dataset.viewportTier = metrics.env.viewportTier;
    root.style.setProperty("--stage-w", `${Math.round(metrics.stageWidth)}px`);
    root.style.setProperty("--stage-h", `${Math.round(metrics.stageHeight)}px`);
    root.style.setProperty(
      "--vv-height",
      `${Math.round(metrics.visualViewportHeight)}px`,
    );
    root.style.setProperty(
      "--vv-offset-top",
      `${Math.round(metrics.visualViewportOffsetTop)}px`,
    );
    root.style.setProperty(
      "--safe-top",
      `max(env(safe-area-inset-top, 0px), ${Math.round(metrics.safeAreaInsets.top)}px)`,
    );
    root.style.setProperty(
      "--safe-right",
      `max(env(safe-area-inset-right, 0px), ${Math.round(metrics.safeAreaInsets.right)}px)`,
    );
    root.style.setProperty(
      "--safe-bottom",
      `max(env(safe-area-inset-bottom, 0px), ${Math.round(metrics.safeAreaInsets.bottom)}px)`,
    );
    root.style.setProperty(
      "--safe-left",
      `max(env(safe-area-inset-left, 0px), ${Math.round(metrics.safeAreaInsets.left)}px)`,
    );
  }, [metrics]);

  useEffect(() => {
    return registerMobileDiagnostics(() => ({
      deviceClass: metrics.env.deviceClass,
      deviceClassSource: metrics.env.deviceClassSource,
      inputProfile: metrics.env.inputProfile,
      orientation: metrics.env.orientation,
      viewportTier: metrics.env.viewportTier,
      stageSize: {
        width: Math.round(metrics.stageWidth),
        height: Math.round(metrics.stageHeight),
      },
      visualViewportHeight: Math.round(metrics.visualViewportHeight),
      safeAreaInsets: { ...metrics.safeAreaInsets },
    }));
  }, [metrics]);

  const dismissPortraitHint = useCallback(() => {
    setPortraitHintDismissed(true);
    try {
      sessionStorage.setItem(PORTRAIT_HINT_SESSION_KEY, "1");
    } catch {}
  }, []);

  const switchUiMode = useCallback((target: DeviceClass) => {
    setSessionUiOverride(target);
    if (typeof window !== "undefined") {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set("ui", target);
      window.location.assign(nextUrl.toString());
    }
  }, []);

  const value = useMemo<ViewportStageValue>(
    () => ({
      ...metrics.env,
      isMobileUi: metrics.env.deviceClass === "mobile",
      stageWidth: metrics.stageWidth,
      stageHeight: metrics.stageHeight,
      visualViewportHeight: metrics.visualViewportHeight,
      visualViewportOffsetTop: metrics.visualViewportOffsetTop,
      safeAreaInsets: metrics.safeAreaInsets,
      debugMode,
      portraitHintDismissed,
      dismissPortraitHint,
      switchUiMode,
    }),
    [
      metrics,
      debugMode,
      portraitHintDismissed,
      dismissPortraitHint,
      switchUiMode,
    ],
  );

  const showPortraitHint =
    value.isMobileUi &&
    value.orientation === "portrait" &&
    !value.portraitHintDismissed;

  return (
    <ViewportStageContext.Provider value={value}>
      {children}
      {showPortraitHint && (
        <div
          className="mobile-portrait-hint"
          role="status"
          aria-live="polite"
        >
          <span className="mobile-portrait-hint-text">
            横屏浏览线索桌与地图视野更佳
          </span>
          <button
            type="button"
            className="mobile-portrait-hint-close"
            aria-label="关闭横屏建议"
            onClick={dismissPortraitHint}
          >
            知道了
          </button>
        </div>
      )}
    </ViewportStageContext.Provider>
  );
}

export function useViewportStage(): ViewportStageValue {
  return useContext(ViewportStageContext);
}
