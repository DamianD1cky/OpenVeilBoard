import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { useAuthSession } from "./features/access/hooks/useAuthSession";
import type {
  ActiveCampaignAccess,
  AppSession,
} from "./features/access/domain/types";
import type { RoomSurfaceMode } from "./domain/types";
import { AuthSplash } from "./ui/AuthSplash";
import { RoomLobby } from "./ui/RoomLobby";
import { AccountDialog } from "./ui/AccountDialog";
import { Board } from "./ui/Board";
import { AccessGate } from "./ui/AccessGate";
import { StagingBadge } from "./ui/StagingBadge";
import { StagingAccessCodeDialog } from "./ui/StagingAccessCodeDialog";
import {
  ViewportStageProvider,
  useViewportStage,
} from "./ui/ViewportStageProvider";
import { parseDemoUrlOverrides } from "./lib/mobile/deviceEnvironment";
import {
  createWebGpuController,
  probeWebGpuAdapter,
  resolveSceneProfile,
} from "./scene/webgpuLifecycle";
import {
  ACCESS_PASSCODE,
  IS_ACCESS_GATE_ENABLED,
  IS_REMOTE_ACCESS_GATE_ENABLED,
  IS_STAGING_ENV,
  hasStoredPasscodeGrant,
  isStagingCodeManagerEmail,
  readStoredRemoteGrant,
} from "./lib/appEnv";
import {
  canManageStagingAccessCodes,
  verifyStoredRemoteAccessGrant,
} from "./features/access/data/stagingAccessCodes";
import { usePresence } from "./ui/usePresence";
import type { IndentRect } from "./ui/PaperDialog";
import {
  applyTrayInkTokens,
  loadLastSurfaceTheme,
} from "./scene/surfacePresets.js";
import { loadLastLighting } from "./scene/lightingPresets.js";
import { applyCrtPrefs, loadCrtPrefs } from "./scene/crtPrefs.js";
import {
  unlockAudio,
  setAmbientTrack,
  setAudioActive,
  applyAudioPreferences,
} from "./features/audio/audioEngine.js";
import {
  getAudioPreferences,
  subscribeAudioPreferences,
} from "./features/audio/audioPreferences.js";
import { readRegisteredDiagnostics } from "./lib/diagnosticsRegistry";
import "./ui/styles.css";
import "./ui/mobile.css";
declare global {
  interface Window {
    __webgpu: Promise<any>;
    __veilboardDiagnostics?: () => any;
  }
}
const query = new URLSearchParams(location.search);
const demoOverrides = parseDemoUrlOverrides(location.search);
const demo = demoOverrides.demo;
const demoSession: AppSession = {
  user: {
    id: "demo",
    authUserId: "demo",
    displayName:
      demoOverrides.role === "gm"
        ? "守秘人"
        : demoOverrides.role === "observer"
          ? "观察者"
          : "调查员",
    isAnonymous: false,
  },
};
const demoRoom: ActiveCampaignAccess = {
  campaignId: "local-demo",
  name: "灰雾港调查档案",
  joinCode: "DEMO",
  status: "active",
  role: demoOverrides.role,
  characterName:
    demoOverrides.role === "gm"
      ? "守秘人"
      : demoOverrides.role === "observer"
        ? "观察者"
        : "林雾",
  jobTitle:
    demoOverrides.role === "gm"
      ? "主持人"
      : demoOverrides.role === "observer"
        ? "旁观者"
        : "调查员",
  surfaceMode: demoOverrides.surfaceMode,
  joinedAt: new Date().toISOString(),
};
function Application({
  session,
  loading,
  error,
  networkDegraded = false,
  refresh,
}: {
  session: AppSession | null;
  loading: boolean;
  error: string;
  networkDegraded?: boolean;
  refresh: () => Promise<void>;
}) {
  const stage = useViewportStage();
  const [room, setRoom] = useState<ActiveCampaignAccess | null>(
      demo ? demoRoom : null,
    ),
    [liveSurfaceMode, setLiveSurfaceMode] = useState<RoomSurfaceMode | null>(
      demo ? demoRoom.surfaceMode : null,
    ),
    [account, setAccount] = useState(false),
    [stagingCodesOpen, setStagingCodesOpen] = useState(false),
    [canManageStagingCodes, setCanManageStagingCodes] = useState(false),
    [auto, setAuto] = useState(true),
    [indentRect, setIndentRect] = useState<IndentRect | null>(null);
  const forceFallback = query.get("fallback") === "1";
  const controller = useMemo(
    () =>
      createWebGpuController({
        probeAdapter: async () => {
          if (forceFallback) {
            return {
              supported: false,
              adapterInfo: null,
              reason: "fallback_query",
            };
          }
          return probeWebGpuAdapter();
        },
        createScene: async (container, profile, hooks) => {
          const root = container ?? document.getElementById("scene-root");
          if (!root) {
            throw new Error("Missing #scene-root container");
          }
          const { CounterScene } = await import("./scene/CounterScene.js");
          return CounterScene.create(
            root,
            {
              onLost: hooks.onDeviceLost,
              onUncapturedError: hooks.onUncapturedError,
            },
            profile,
          );
        },
      }),
    [forceFallback],
  );
  const gpuSnap = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const scene = gpuSnap.scene as any;
  const activeDeviceClassRef = useRef<string | null>(null);
  const effectiveSurfaceMode: RoomSurfaceMode | null = room
    ? (liveSurfaceMode ?? room.surfaceMode ?? "physical")
    : null;
  const shouldRunWebGpu = stage.isMobileUi
    ? Boolean(session && room && effectiveSurfaceMode === "physical")
    : true;
  useEffect(() => {
    if (!scene?.onIndentRect) {
      setIndentRect(null);
      return;
    }
    return scene.onIndentRect((rect: IndentRect | null) => setIndentRect(rect));
  }, [scene]);
  useEffect(() => {
    const root = document.getElementById("scene-root");
    if (!shouldRunWebGpu) {
      activeDeviceClassRef.current = null;
      controller.stop();
      window.__webgpu = Promise.resolve(null);
      return;
    }
    const currentState = controller.getSnapshot().state;
    if (
      activeDeviceClassRef.current === stage.deviceClass &&
      currentState !== "idle"
    ) {
      return;
    }
    activeDeviceClassRef.current = stage.deviceClass;
    const shortEdge = Math.min(
      window.screen?.width || stage.stageWidth,
      window.screen?.height || stage.stageHeight,
    );
    const profile = resolveSceneProfile({
      deviceClass: stage.deviceClass,
      screenShortEdge: shortEdge,
    });
    window.__webgpu = forceFallback
      ? Promise.resolve(null)
      : ((navigator as any).gpu?.requestAdapter?.({
          powerPreference: profile.powerPreference,
        }) ?? Promise.resolve(null));
    void controller.start(profile, root);
  }, [controller, shouldRunWebGpu, stage.deviceClass, forceFallback]);
  useEffect(() => {
    const desktopFallback =
      !stage.isMobileUi &&
      (gpuSnap.state === "unsupported" ||
        (gpuSnap.state === "lost" && gpuSnap.recoveryExhausted));
    if (desktopFallback) {
      document.documentElement.setAttribute("data-scene-fallback", "");
    } else {
      document.documentElement.removeAttribute("data-scene-fallback");
    }
  }, [stage.isMobileUi, gpuSnap.state, gpuSnap.recoveryExhausted]);
  useEffect(() => {
    window.__veilboardDiagnostics = () => {
      const live = controller.getSnapshot().scene as any;
      const sceneDiag = live?.diagnostics?.() ?? null;
      const registered = readRegisteredDiagnostics();
      const theme = registered.theme
        ? {
            ...registered.theme,
            surfaceVersion:
              sceneDiag?.surface?.surfaceVersion ??
              registered.theme.surfaceVersion ??
              0,
          }
        : sceneDiag
          ? {
              worldId: sceneDiag.surface?.worldId ?? "physical",
              surfaceVersion: sceneDiag.surface?.surfaceVersion ?? 0,
            }
          : null;
      return {
        ...(sceneDiag ?? {}),
        scene: sceneDiag,
        sheets: registered.sheets,
        theme,
        surfaceMode: registered.surfaceMode,
        surfaceModeSource: registered.surfaceModeSource,
        blueprint: registered.blueprint,
        gpu: registered.gpu,
        mobile: registered.mobile,
        tacticalMap: registered.tacticalMap,
        boardRealtime: registered.boardRealtime,
        lastRpcError: registered.lastRpcError,
      };
    };
    applyAudioPreferences(getAudioPreferences());
    const unsubAudio = subscribeAudioPreferences(() => {
      applyAudioPreferences(getAudioPreferences());
    });
    const unlock = () => {
      unlockAudio();
      setAudioActive(true);
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => {
      controller.dispose();
      delete window.__veilboardDiagnostics;
      unsubAudio();
      window.removeEventListener("pointerdown", unlock);
      setAudioActive(false);
    };
  }, [controller]);
  useEffect(() => {
    if (!session) {
      setRoom(null);
      setLiveSurfaceMode(null);
      setAccount(false);
      setStagingCodesOpen(false);
      setCanManageStagingCodes(false);
      setAuto(true);
    }
  }, [session?.user.id]);
  useEffect(() => {
    if (
      demo ||
      IS_STAGING_ENV ||
      !session ||
      !isStagingCodeManagerEmail(session.user.email)
    ) {
      setCanManageStagingCodes(false);
      setStagingCodesOpen(false);
      return;
    }
    let cancelled = false;
    void canManageStagingAccessCodes().then((allowed) => {
      if (!cancelled) {
        setCanManageStagingCodes(allowed);
        if (!allowed) setStagingCodesOpen(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [session?.user.id, session?.user.email]);
  useEffect(() => {
    if (!session || !room) {
      const preRoomTheme = loadLastSurfaceTheme();
      applyTrayInkTokens(preRoomTheme, loadLastLighting());
      void scene?.setSurfaceTheme?.(preRoomTheme);
      setAmbientTrack(null);
      scene?.setAvoidanceZone?.(null);
      scene?.setEventClock?.(null);
      scene?.setSurfaceMenu?.({ roomName: "", roomActive: false, items: [] });
      scene?.sync?.({ notes: [], edges: [], clock: null });
      scene?.setUI(false, true, false);
    }
  }, [session?.user.id, room, scene, account]);
  const enter = (next: ActiveCampaignAccess) => {
    if (session)
      localStorage.setItem(
        `veilboard:last-room:${session.user.id}`,
        next.campaignId,
      );
    setRoom(next);
    setLiveSurfaceMode(next.surfaceMode ?? "physical");
  };
  const handleSetRenderPaused = useCallback(
    (paused: boolean) => {
      controller.setRenderPaused(paused);
    },
    [controller],
  );
  const handleManualRecoverWebGpu = useCallback(() => {
    void controller.manualRecover();
  }, [controller]);
  const handleTriggerDebugDeviceLost = useCallback(() => {
    controller.triggerDebugDeviceLost();
  }, [controller]);
  const effectiveIndentRect = stage.isMobileUi ? null : indentRect;
  const accountPresence = usePresence(
    Boolean(account && session && !demo),
    185,
  );
  return (
    <>
      {!session ? (
        <AuthSplash
          loading={loading}
          error={error}
          onAuth={refresh}
          indentRect={effectiveIndentRect}
        />
      ) : room ? (
        <Board
          key={`${room.campaignId}:${session.user.id}`}
          room={room}
          session={session}
          scene={scene}
          demo={demo}
          networkDegraded={networkDegraded}
          webgpuState={gpuSnap.state}
          recoveryExhausted={gpuSnap.recoveryExhausted}
          lastLostReason={gpuSnap.lastLostReason}
          onManualRecoverWebGpu={handleManualRecoverWebGpu}
          onTriggerDebugDeviceLost={handleTriggerDebugDeviceLost}
          onSetRenderPaused={handleSetRenderPaused}
          onEffectiveSurfaceModeChange={setLiveSurfaceMode}
          accountOpen={!demo && account}
          canManageStagingCodes={canManageStagingCodes}
          onOpenStagingCodes={() => {
            setAccount(false);
            setStagingCodesOpen(true);
          }}
          onAccount={() => {
            if (!demo) {
              setStagingCodesOpen(false);
              setAccount((prev) => !prev);
            }
          }}
          onCloseAccount={() => setAccount(false)}
          onRooms={() => {
            if (demo) return;
            setAuto(false);
            setRoom(null);
            setLiveSurfaceMode(null);
          }}
        />
      ) : (
        <RoomLobby
          session={session}
          onEnter={enter}
          allowAuto={auto}
          canManageStagingCodes={canManageStagingCodes}
          onOpenStagingCodes={() => {
            setAccount(false);
            setStagingCodesOpen(true);
          }}
          onAccount={() => {
            setStagingCodesOpen(false);
            setAccount(true);
          }}
          indentRect={effectiveIndentRect}
        />
      )}
      {stagingCodesOpen && canManageStagingCodes && session && !demo && (
        <StagingAccessCodeDialog
          onClose={() => setStagingCodesOpen(false)}
          indentRect={effectiveIndentRect}
        />
      )}
      {accountPresence.mounted && session && !demo && (
        <AccountDialog
          session={session}
          room={room}
          onClose={() => setAccount(false)}
          onRefresh={refresh}
          indentRect={effectiveIndentRect}
          exiting={accountPresence.state === "exiting"}
        />
      )}
    </>
  );
}
function AuthApplication() {
  const auth = useAuthSession();
  return <Application {...auth} />;
}
function RootEntry() {
  const [gateState, setGateState] = useState<"checking" | "locked" | "open">(
    () => {
      if (!IS_ACCESS_GATE_ENABLED) return "open";
      if (ACCESS_PASSCODE && hasStoredPasscodeGrant()) return "open";
      if (IS_REMOTE_ACCESS_GATE_ENABLED && readStoredRemoteGrant()) {
        return "checking";
      }
      return "locked";
    },
  );
  useEffect(() => {
    if (gateState !== "checking") return;
    const stored = readStoredRemoteGrant();
    if (!stored) {
      setGateState("locked");
      return;
    }
    let cancelled = false;
    void verifyStoredRemoteAccessGrant(stored.grantId).then((valid) => {
      if (!cancelled) {
        setGateState(valid ? "open" : "locked");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [gateState]);
  if (gateState !== "open") {
    return (
      <>
        <AccessGate
          checking={gateState === "checking"}
          onUnlocked={() => setGateState("open")}
        />
        <StagingBadge />
      </>
    );
  }
  return (
    <>
      {demo ? (
        <Application
          session={demoSession}
          loading={false}
          error=""
          refresh={async () => {}}
        />
      ) : (
        <AuthApplication />
      )}
      <StagingBadge />
    </>
  );
}
applyTrayInkTokens(loadLastSurfaceTheme(), loadLastLighting());
applyCrtPrefs(loadCrtPrefs());
createRoot(document.getElementById("ui-root")!).render(
  <ViewportStageProvider>
    <RootEntry />
  </ViewportStageProvider>,
);
