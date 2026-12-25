import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAuthSession } from "./features/access/hooks/useAuthSession";
import type {
  ActiveCampaignAccess,
  AppSession,
} from "./features/access/domain/types";
import { AuthSplash } from "./ui/AuthSplash";
import { RoomLobby } from "./ui/RoomLobby";
import { AccountDialog } from "./ui/AccountDialog";
import { Board } from "./ui/Board";
import { AccessGate } from "./ui/AccessGate";
import { StagingBadge } from "./ui/StagingBadge";
import { StagingAccessCodeDialog } from "./ui/StagingAccessCodeDialog";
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

const TheaterStudioPage = lazy(
  () => import("./features/theater/TheaterStudioPage"),
);

function resolveTheaterRoute(): "studio" | "player" | null {
  const clean = window.location.pathname.replace(/\/+$/, "") || "/";
  if (clean === "/theater-studio") return "studio";
  if (clean === "/theater") return "player";
  return null;
}
declare global {
  interface Window {
    __webgpu: Promise<any>;
    __veilboardDiagnostics?: () => any;
  }
}
const query = new URLSearchParams(location.search);
const demo = query.get("demo") === "1";
const demoSession: AppSession = {
  user: {
    id: "demo",
    authUserId: "demo",
    displayName: "守秘人",
    isAnonymous: false,
  },
};
const demoRoom: ActiveCampaignAccess = {
  campaignId: "local-demo",
  name: "灰雾港调查档案",
  joinCode: "DEMO",
  status: "active",
  role: "gm",
  characterName: "守秘人",
  jobTitle: "主持人",
  surfaceMode: "physical",
  joinedAt: new Date().toISOString(),
};
function Application({
  session,
  loading,
  error,
  refresh,
}: {
  session: AppSession | null;
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
}) {
  const [room, setRoom] = useState<ActiveCampaignAccess | null>(
      demo ? demoRoom : null,
    ),
    [account, setAccount] = useState(false),
    [stagingCodesOpen, setStagingCodesOpen] = useState(false),
    [canManageStagingCodes, setCanManageStagingCodes] = useState(false),
    [auto, setAuto] = useState(true),
    [scene, setScene] = useState<any>(null),
    [indentRect, setIndentRect] = useState<IndentRect | null>(null);
  useEffect(() => {
    if (!scene?.onIndentRect) {
      setIndentRect(null);
      return;
    }
    return scene.onIndentRect((rect: IndentRect | null) => setIndentRect(rect));
  }, [scene]);
  useEffect(() => {
    let disposed = false,
      live: any = null;
    const root = document.getElementById("scene-root")!;
    window.__veilboardDiagnostics = () => {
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
        lastRpcError: registered.lastRpcError,
      };
    };
    const start = async () => {
      try {
        window.__webgpu =
          query.get("fallback") === "1"
            ? Promise.resolve(null)
            : ((navigator as any).gpu?.requestAdapter() ??
              Promise.resolve(null));
        if (!(await window.__webgpu) || disposed) {
          document.documentElement.setAttribute("data-scene-fallback", "");
          return;
        }
        const { CounterScene } = await import("./scene/CounterScene.js");
        live = await CounterScene.create(root, {
          onLost: () => {
            live?.dispose();
            live = null;
            setScene(null);
            document.documentElement.setAttribute("data-scene-fallback", "");
          },
        });
        if (disposed) {
          live.dispose();
          live = null;
          return;
        }
        setScene(live);
      } catch (cause) {
        console.error("VeilBoard scene unavailable", cause);
        document.documentElement.setAttribute("data-scene-fallback", "");
      }
    };
    void start();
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
      disposed = true;
      live?.dispose();
      live = null;
      delete window.__veilboardDiagnostics;
      unsubAudio();
      window.removeEventListener("pointerdown", unlock);
      setAudioActive(false);
    };
  }, []);
  useEffect(() => {
    if (!session) {
      setRoom(null);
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
  };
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
          indentRect={indentRect}
        />
      ) : room ? (
        <Board
          key={`${room.campaignId}:${session.user.id}`}
          room={room}
          session={session}
          scene={scene}
          demo={demo}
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
          }}
        />
      ) : (
        <RoomLobby
          session={session}
          onEnter={enter}
          allowAuto={auto}
          canManageStagingCodes={canManageStagingCodes}
          obscured={Boolean(accountPresence.mounted || stagingCodesOpen)}
          onOpenStagingCodes={() => {
            setAccount(false);
            setStagingCodesOpen(true);
          }}
          onAccount={() => {
            setStagingCodesOpen(false);
            setAccount(true);
          }}
          indentRect={indentRect}
        />
      )}
      {stagingCodesOpen && canManageStagingCodes && session && !demo && (
        <StagingAccessCodeDialog
          onClose={() => setStagingCodesOpen(false)}
          indentRect={indentRect}
        />
      )}
      {accountPresence.mounted && session && !demo && (
        <AccountDialog
          session={session}
          room={room}
          onClose={() => setAccount(false)}
          onRefresh={refresh}
          indentRect={indentRect}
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
  const theaterRoute = resolveTheaterRoute();
  if (theaterRoute) {
    return (
      <Suspense
        fallback={
          <div
            style={{
              position: "fixed",
              inset: 0,
              display: "grid",
              placeItems: "center",
              background: "#152b1f",
              color: "#f5efe2",
              fontSize: "15px",
            }}
          >
            正在拉开纸偶剧场红幕布……
          </div>
        }
      >
        <TheaterStudioPage initialMode={theaterRoute} />
      </Suspense>
    );
  }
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
createRoot(document.getElementById("ui-root")!).render(<RootEntry />);
