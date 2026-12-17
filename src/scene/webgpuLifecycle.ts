import {
  registerGpuDiagnostics,
  type GpuDiagnosticsSlice,
  type WebGpuLifecycleState,
} from "../lib/diagnosticsRegistry.ts";
import type { DeviceClass } from "../lib/mobile/deviceEnvironment.ts";

export interface SceneProfile {
  deviceClass: DeviceClass;
  samples: 1 | 4;
  dprMin: number;
  dprMax: number;
  shadowMapSize: 1024 | 2048;
  disableIdleAnimations: boolean;
  disableSurfaceClock: boolean;
  disablePullRingCanvasInteraction: boolean;
  skipDiceSnapshotReadback: boolean;
  powerPreference: "high-performance" | "low-power";
  includeCopySrc: boolean;
}

export interface AdapterInfoSnapshot {
  vendor?: string;
  architecture?: string;
  description?: string;
}

export interface WebGpuProbeResult {
  supported: boolean;
  adapterInfo: AdapterInfoSnapshot | null;
  reason?: string;
}

export interface SavedViewCameraState {
  zoom: number;
  panX: number;
  panZ: number;
  focusedNoteId: string | null;
}

export interface WebGpuSceneHandle {
  app?: {
    renderer?: {
      adapterInfo?: AdapterInfoSnapshot | null;
      maxTextureDimension2D?: number | null;
    };
    viewport?: { dpr?: number };
    [key: string]: any;
  };
  ctx?: {
    post?: { beauty?: { samples?: number } };
    [key: string]: any;
  };
  setRenderPaused?: (paused: boolean) => void;
  getViewCameraState?: () => SavedViewCameraState | null;
  restoreViewCameraState?: (state: SavedViewCameraState) => void;
  dispose?: () => void;
}

export interface WebGpuControllerSnapshot {
  state: WebGpuLifecycleState;
  scene: WebGpuSceneHandle | null;
  recoveryExhausted: boolean;
  attempts: number;
  lostCount: number;
  lastLostReason: string | null;
  uncapturedErrorCount: number;
  adapterInfo: AdapterInfoSnapshot | null;
  maxTextureDimension2D: number | null;
  samples: number | null;
  dpr: number | null;
  renderPaused: boolean;
}

export interface WebGpuControllerLifecycleHooks {
  onDeviceLost: (info?: { reason?: string; message?: string }) => void;
  onUncapturedError: (error?: unknown) => void;
}

export interface CreateWebGpuControllerOptions {
  probeAdapter?: () => Promise<WebGpuProbeResult>;
  createScene: (
    container: HTMLElement | null,
    profile: SceneProfile,
    hooks: WebGpuControllerLifecycleHooks,
  ) => Promise<WebGpuSceneHandle>;
  maxAutoRecoveryAttempts?: number;
  backoffMs?: readonly number[];
  isDocumentVisible?: () => boolean;
  subscribeVisibility?: (onVisible: () => void) => () => void;
  scheduleTimer?: (fn: () => void, delayMs: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  registerDiagnostics?: boolean;
  onSceneReady?: (scene: WebGpuSceneHandle, recovered: boolean) => void;
}

export interface WebGpuController {
  getSnapshot: () => WebGpuControllerSnapshot;
  subscribe: (listener: () => void) => () => void;
  start: (
    profile: SceneProfile,
    container: HTMLElement | null,
  ) => Promise<WebGpuSceneHandle | null>;
  stop: () => void;
  setRenderPaused: (paused: boolean) => void;
  handleDeviceLost: (info?: { reason?: string; message?: string }) => void;
  triggerDebugDeviceLost: (reason?: string) => void;
  manualRecover: () => Promise<WebGpuSceneHandle | null>;
  recordUncapturedError: () => void;
  dispose: () => void;
}

export function resolveSceneProfile(input: {
  deviceClass: DeviceClass;
  screenShortEdge?: number;
}): SceneProfile {
  if (input.deviceClass === "mobile") {
    const shortEdge = input.screenShortEdge ?? 390;
    return {
      deviceClass: "mobile",
      samples: 1,
      dprMin: 1,
      dprMax: shortEdge <= 375 ? 1.25 : 1.5,
      shadowMapSize: 1024,
      disableIdleAnimations: true,
      disableSurfaceClock: true,
      disablePullRingCanvasInteraction: true,
      skipDiceSnapshotReadback: true,
      powerPreference: "low-power",
      includeCopySrc: false,
    };
  }
  return {
    deviceClass: "desktop",
    samples: 4,
    dprMin: 1,
    dprMax: 2,
    shadowMapSize: 2048,
    disableIdleAnimations: false,
    disableSurfaceClock: false,
    disablePullRingCanvasInteraction: false,
    skipDiceSnapshotReadback: false,
    powerPreference: "high-performance",
    includeCopySrc: true,
  };
}

function extractAdapterInfo(adapter: any): AdapterInfoSnapshot | null {
  if (!adapter || typeof adapter !== "object") return null;
  const info = adapter.info;
  if (!info || typeof info !== "object") return null;
  const next: AdapterInfoSnapshot = {};
  if (typeof info.vendor === "string" && info.vendor) next.vendor = info.vendor;
  if (typeof info.architecture === "string" && info.architecture) {
    next.architecture = info.architecture;
  }
  if (typeof info.description === "string" && info.description) {
    next.description = info.description;
  }
  return Object.keys(next).length ? next : null;
}

export async function probeWebGpuAdapter(options?: {
  timeoutMs?: number;
  gpu?: {
    requestAdapter?: (opts?: { powerPreference?: string }) => Promise<any>;
  } | null;
}): Promise<WebGpuProbeResult> {
  const gpu =
    options && "gpu" in options
      ? options.gpu
      : typeof navigator !== "undefined"
        ? (navigator as Navigator & { gpu?: any }).gpu
        : null;
  if (!gpu || typeof gpu.requestAdapter !== "function") {
    return {
      supported: false,
      adapterInfo: null,
      reason: "navigator.gpu unavailable",
    };
  }
  const timeoutMs = Math.max(100, options?.timeoutMs ?? 1500);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const request = (async () => {
    try {
      const lowPower = await gpu.requestAdapter({
        powerPreference: "low-power",
      });
      if (lowPower) return lowPower;
    } catch {}
    try {
      return await gpu.requestAdapter();
    } catch {
      return null;
    }
  })();
  try {
    const adapter = await Promise.race([request, timeoutPromise]);
    if (!adapter) {
      return {
        supported: false,
        adapterInfo: null,
        reason: "requestAdapter returned null or timed out",
      };
    }
    return {
      supported: true,
      adapterInfo: extractAdapterInfo(adapter),
    };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function isUnsupportedError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message : String(error ?? "");
  return /WebGPU is not available|No WebGPU adapter|webgpu.*unsupported/i.test(
    message,
  );
}

export function createWebGpuController(
  options: CreateWebGpuControllerOptions,
): WebGpuController {
  const maxAutoRecoveryAttempts = Math.max(
    0,
    options.maxAutoRecoveryAttempts ?? 2,
  );
  const backoffMs =
    options.backoffMs && options.backoffMs.length > 0
      ? options.backoffMs
      : [500, 1500];
  const probeAdapter = options.probeAdapter ?? (() => probeWebGpuAdapter());
  const isDocumentVisible =
    options.isDocumentVisible ??
    (() =>
      typeof document === "undefined" ||
      document.visibilityState === "visible");
  const scheduleTimer =
    options.scheduleTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ??
    ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));

  const listeners = new Set<() => void>();
  let disposed = false;
  let generation = 0;
  let activeProfile: SceneProfile | null = null;
  let activeContainer: HTMLElement | null = null;
  let savedViewCam: SavedViewCameraState | null = null;
  let pendingRetryTimer: unknown = null;
  let waitingForVisible = false;

  let state: WebGpuControllerSnapshot = {
    state: "idle",
    scene: null,
    recoveryExhausted: false,
    attempts: 0,
    lostCount: 0,
    lastLostReason: null,
    uncapturedErrorCount: 0,
    adapterInfo: null,
    maxTextureDimension2D: null,
    samples: null,
    dpr: null,
    renderPaused: false,
  };

  const emit = (patch: Partial<WebGpuControllerSnapshot>) => {
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  };

  const clearPendingRetry = () => {
    if (pendingRetryTimer !== null) {
      clearTimer(pendingRetryTimer);
      pendingRetryTimer = null;
    }
    waitingForVisible = false;
  };

  const disposeCurrentScene = () => {
    const prev = state.scene;
    if (prev) {
      try {
        const cam = prev.getViewCameraState?.();
        if (cam) savedViewCam = cam;
      } catch {}
      try {
        prev.dispose?.();
      } catch {}
    }
  };

  const runStart = async (
    profile: SceneProfile,
    container: HTMLElement | null,
    opts: { recovered: boolean; allowAutoRetry: boolean },
  ): Promise<WebGpuSceneHandle | null> => {
    const { recovered, allowAutoRetry } = opts;
    if (disposed) return null;
    clearPendingRetry();
    const myGen = ++generation;
    activeProfile = profile;
    activeContainer = container;
    disposeCurrentScene();
    emit({
      state: "loading",
      scene: null,
      samples: profile.samples,
      recoveryExhausted: false,
    });

    const probe = await probeAdapter();
    if (disposed || myGen !== generation) return null;
    if (!probe.supported) {
      emit({
        state: "unsupported",
        scene: null,
        adapterInfo: probe.adapterInfo,
        recoveryExhausted: false,
      });
      return null;
    }

    try {
      const scene = await options.createScene(container, profile, {
        onDeviceLost: (info) => {
          if (disposed || myGen !== generation) return;
          handleDeviceLost(info);
        },
        onUncapturedError: () => {
          if (disposed || myGen !== generation) return;
          recordUncapturedError();
        },
      });
      if (disposed || myGen !== generation) {
        try {
          scene?.dispose?.();
        } catch {}
        return null;
      }
      if (state.renderPaused) {
        scene.setRenderPaused?.(true);
      }
      if (recovered && savedViewCam) {
        scene.restoreViewCameraState?.(savedViewCam);
      }
      const renderer = scene.app?.renderer;
      emit({
        state: "ready",
        scene,
        attempts: recovered ? state.attempts : 0,
        recoveryExhausted: false,
        adapterInfo: renderer?.adapterInfo ?? probe.adapterInfo,
        maxTextureDimension2D: renderer?.maxTextureDimension2D ?? null,
        samples: scene.ctx?.post?.beauty?.samples ?? profile.samples,
        dpr: scene.app?.viewport?.dpr ?? null,
      });
      options.onSceneReady?.(scene, recovered);
      return scene;
    } catch (error) {
      if (disposed || myGen !== generation) return null;
      if (isUnsupportedError(error)) {
        emit({
          state: "unsupported",
          scene: null,
          recoveryExhausted: false,
        });
        return null;
      }
      const exhausted =
        !allowAutoRetry || state.attempts >= maxAutoRecoveryAttempts;
      emit({
        state: "lost",
        scene: null,
        lastLostReason:
          error instanceof Error ? error.message : String(error ?? "init_failed"),
        recoveryExhausted: exhausted,
      });
      if (!exhausted) {
        scheduleAutoRecovery();
      }
      return null;
    }
  };

  const scheduleAutoRecovery = () => {
    if (disposed || !activeProfile) return;
    if (state.attempts >= maxAutoRecoveryAttempts) {
      emit({ recoveryExhausted: true });
      return;
    }
    if (!isDocumentVisible()) {
      waitingForVisible = true;
      return;
    }
    const attemptIndex = state.attempts;
    const delay =
      backoffMs[Math.min(attemptIndex, backoffMs.length - 1)] ?? 500;
    const nextAttempts = attemptIndex + 1;
    emit({ attempts: nextAttempts, recoveryExhausted: false });
    pendingRetryTimer = scheduleTimer(() => {
      pendingRetryTimer = null;
      if (disposed || state.state !== "lost" || !activeProfile) return;
      void runStart(activeProfile, activeContainer, {
        recovered: true,
        allowAutoRetry: true,
      });
    }, delay);
  };

  const handleDeviceLost = (info?: { reason?: string; message?: string }) => {
    if (disposed) return;
    if (state.state === "idle") return;
    clearPendingRetry();
    generation += 1;
    disposeCurrentScene();
    const reason = info?.reason || info?.message || "device_lost";
    const exhausted = state.attempts >= maxAutoRecoveryAttempts;
    emit({
      state: "lost",
      scene: null,
      lostCount: state.lostCount + 1,
      lastLostReason: String(reason),
      recoveryExhausted: exhausted,
    });
    if (!exhausted) {
      scheduleAutoRecovery();
    }
  };

  const onVisibilityVisible = () => {
    if (disposed) return;
    if (waitingForVisible && state.state === "lost") {
      waitingForVisible = false;
      scheduleAutoRecovery();
    }
  };

  let unsubscribeVisibility: (() => void) | null = null;
  if (options.subscribeVisibility) {
    unsubscribeVisibility = options.subscribeVisibility(onVisibilityVisible);
  } else if (typeof document !== "undefined") {
    const handler = () => {
      if (document.visibilityState === "visible") {
        onVisibilityVisible();
      }
    };
    document.addEventListener("visibilitychange", handler);
    unsubscribeVisibility = () => {
      document.removeEventListener("visibilitychange", handler);
    };
  }

  const recordUncapturedError = () => {
    if (disposed) return;
    emit({ uncapturedErrorCount: state.uncapturedErrorCount + 1 });
  };

  const unregisterDiagnostics =
    options.registerDiagnostics === false
      ? () => {}
      : registerGpuDiagnostics((): GpuDiagnosticsSlice => ({
          webgpuState: state.state,
          recoveryExhausted: state.recoveryExhausted,
          adapterInfo: state.adapterInfo,
          maxTextureDimension2D: state.maxTextureDimension2D,
          samples: state.samples,
          dpr: state.scene?.app?.viewport?.dpr ?? state.dpr,
          lostCount: state.lostCount,
          lastLostReason: state.lastLostReason,
          uncapturedErrorCount: state.uncapturedErrorCount,
          renderPaused: state.renderPaused,
        }));

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start(profile, container) {
      return runStart(profile, container, {
        recovered: false,
        allowAutoRetry: false,
      });
    },
    stop() {
      if (disposed) return;
      clearPendingRetry();
      generation += 1;
      disposeCurrentScene();
      activeProfile = null;
      activeContainer = null;
      savedViewCam = null;
      emit({
        state: "idle",
        scene: null,
        attempts: 0,
        recoveryExhausted: false,
      });
    },
    setRenderPaused(paused) {
      const next = Boolean(paused);
      if (state.renderPaused !== next) {
        emit({ renderPaused: next });
      }
      state.scene?.setRenderPaused?.(next);
    },
    handleDeviceLost,
    triggerDebugDeviceLost(reason = "debug_simulated_device_lost") {
      handleDeviceLost({ reason, message: reason });
    },
    manualRecover() {
      if (disposed || !activeProfile) return Promise.resolve(null);
      emit({ attempts: 0, recoveryExhausted: false });
      return runStart(activeProfile, activeContainer, {
        recovered: true,
        allowAutoRetry: false,
      });
    },
    recordUncapturedError,
    dispose() {
      if (disposed) return;
      disposed = true;
      clearPendingRetry();
      generation += 1;
      disposeCurrentScene();
      unsubscribeVisibility?.();
      unregisterDiagnostics();
      listeners.clear();
    },
  };
}
