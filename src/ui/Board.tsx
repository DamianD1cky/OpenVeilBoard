import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  ActiveCampaignAccess,
  AppSession,
} from "../features/access/domain/types";
import { createBoardStore, errorText } from "../domain/boardStore";
import {
  createRoomSyncHub,
  type RoomSyncHubStatus,
} from "../data/roomSyncHub";
import { createSupabaseRepository } from "../data/supabaseRepository";
import { createLocalRepository } from "../data/localRepository";
import type { NormalizedRect } from "../domain/avoidance";
import {
  registerSheetsDiagnostics,
  registerSurfaceDiagnostics,
  registerThemeDiagnostics,
} from "../lib/diagnosticsRegistry";
import type { WebGpuLifecycleState } from "../lib/diagnosticsRegistry";
import { resolveInteractionPolicy } from "../domain/interactionPolicy";
import { useViewportStage } from "./ViewportStageProvider";
import { MobileTopBar, type MobileRealtimeIndicator } from "./MobileTopBar";
import { MobileWebGpuUnsupportedView } from "./MobileWebGpuUnsupportedView";
import { createSheetStore } from "../features/sheets/domain/sheetStore";
import { createSupabaseSheetRepository } from "../features/sheets/data/supabaseSheetRepository";
import { createLocalSheetRepository } from "../features/sheets/data/localSheetRepository";
import { DismissStackProvider, useDismissStackEntry } from "./dismissStack";
import { FallbackBoard2D, type BoardCallbacks } from "./FallbackBoard2D";
import { Inspector } from "./Inspector";
import { NoteReaderOverlay } from "./NoteReaderOverlay";
import { ArchiveDrawer } from "./ArchiveDrawer";
import { ArchivePhysicalDiceBar } from "./ArchivePhysicalDiceBar";
import { HoverDeck } from "./HoverDeck";
import { ClockDialog } from "./ClockDialog";
import { MusicDialog } from "./MusicDialog";
import { EdgeDialog } from "./EdgeDialog";
import { ClueSearchOverlay } from "./ClueSearchOverlay";
import { PaperDialog, type IndentRect } from "./PaperDialog";
import {
  SurfaceThemeDrawer,
  type SurfaceDrawerTab,
} from "./SurfaceThemeDrawer";
import { TacticalMapView } from "./TacticalMapView";
import { createTacticalMapStore } from "../features/map/mapStore";
import { createLocalTacticalMapRepository } from "../features/map/localTacticalMapRepository";
import { createSupabaseTacticalMapRepository } from "../features/map/supabaseTacticalMapRepository";
import { TerminalDesktop } from "../features/terminal-os/TerminalDesktop";
import { TerminalAsciiDiceLayer } from "../features/terminal-os/TerminalAsciiDiceLayer";
import { createBlueprintStore } from "../features/terminal-blueprint/blueprintStore";
import { createHubBlueprintChannel } from "../features/terminal-blueprint/blueprintChannel";
import { createLocalBlueprintRepository } from "../features/terminal-blueprint/localBlueprintRepository";
import { createSupabaseBlueprintRepository } from "../features/terminal-blueprint/supabaseBlueprintRepository";
import type { BlueprintViewport } from "../features/terminal-blueprint/blueprintRenderer";
import { PhysicalClockFxOverlay } from "./PhysicalClockFxOverlay";
import {
  normalizePhysicalPreset,
  type PhysicalClockPresetId,
} from "../scene/physicalClockFx";
import type { DosWriteOutcome } from "../features/terminal-os/dosCommands";
import {
  createTerminalChatMessage,
  type TerminalChatMessage,
} from "../features/terminal-os/terminalChat";
import {
  createTerminalChatChannel,
  loadCachedTerminalChat,
  type TerminalChatChannelHandle,
} from "../features/terminal-os/terminalChatChannel";
import { TrayOverlay, TRAY_MENU_ZONES } from "./TrayOverlay";
import { usePresence, usePreservedValue } from "./usePresence";
import { canReadNote } from "../domain/capabilityRegistry";
import { playSound, setAmbientSource } from "../features/audio/audioEngine.js";
import {
  getAudioPreferences,
  getAudioServerSnapshot,
  subscribeAudioPreferences,
} from "../features/audio/audioPreferences.js";
import {
  applyTrayInkTokens,
  loadThemeForRoomSurfaceMode,
  resolveSurfaceTheme,
  saveScopedSurfaceTheme,
} from "../scene/surfacePresets.js";
import {
  loadSavedLighting,
  saveLighting,
} from "../scene/lightingPresets.js";
import { boardPlacement } from "./boardPlacement";
import {
  getBoardRoute,
  navigateBoard,
  subscribeBoardRoute,
} from "../shared/navigation";
import type {
  LightingState,
  NoteEdge,
  RoomSurfaceMode,
  SurfaceTheme,
} from "../domain/types";
import type { DiceRoll } from "../features/dice/types";
import { DiceFormulaExamples } from "./DiceFormulaExamples";
import {
  RELATION_PRESETS,
  formatEdgeLabel,
  type EdgeDirection,
} from "../domain/edgeRelations";

const DICE_PRESETS = [
  "1d4",
  "1d6",
  "1d8",
  "1d10",
  "1d12",
  "1d20",
  "1d100",
  "2d6",
];

const DICE_MATERIALS = [
  { id: "ivory", label: "象牙白" },
  { id: "obsidian", label: "黑曜石金" },
  { id: "brass", label: "复古黄铜" },
  { id: "jade", label: "深绿翡翠" },
];

interface BoardProps {
  room: ActiveCampaignAccess;
  session: AppSession;
  scene: any;
  demo: boolean;
  networkDegraded?: boolean;
  webgpuState?: WebGpuLifecycleState;
  recoveryExhausted?: boolean;
  lastLostReason?: string | null;
  onManualRecoverWebGpu?: () => void;
  onTriggerDebugDeviceLost?: () => void;
  onSetRenderPaused?: (paused: boolean) => void;
  onEffectiveSurfaceModeChange?: (mode: RoomSurfaceMode) => void;
  accountOpen?: boolean;
  canManageStagingCodes?: boolean;
  onRooms: () => void;
  onAccount: () => void;
  onCloseAccount?: () => void;
  onOpenStagingCodes?: () => void;
}

export function Board(props: BoardProps) {
  return (
    <DismissStackProvider>
      <BoardInner {...props} />
    </DismissStackProvider>
  );
}

function BoardInner({
  room,
  session,
  scene,
  demo,
  networkDegraded = false,
  webgpuState = "idle",
  recoveryExhausted = false,
  lastLostReason = null,
  onManualRecoverWebGpu,
  onTriggerDebugDeviceLost,
  onSetRenderPaused,
  onEffectiveSurfaceModeChange,
  accountOpen = false,
  canManageStagingCodes = false,
  onRooms,
  onAccount,
  onCloseAccount,
  onOpenStagingCodes,
}: BoardProps) {
  const stage = useViewportStage();
  const { isMobileUi } = stage;
  const [temporaryUnlock, setTemporaryUnlock] = useState(false);
  const [hubStatus, setHubStatus] = useState<RoomSyncHubStatus | "demo">(
    demo ? "demo" : "idle",
  );
  useEffect(() => {
    setTemporaryUnlock(false);
  }, [room.campaignId]);
  const placementScene = useRef(scene);
  placementScene.current = scene;
  const roomSyncHub = useMemo(
    () => (demo ? null : createRoomSyncHub(room.campaignId)),
    [demo, room.campaignId],
  );
  useEffect(() => {
    if (!roomSyncHub) {
      setHubStatus("demo");
      return;
    }
    setHubStatus(roomSyncHub.getStatus());
    const unsub = roomSyncHub.onStatusChange((next) => setHubStatus(next));
    return () => {
      unsub();
      roomSyncHub?.dispose();
    };
  }, [roomSyncHub]);
  const store = useMemo(
    () =>
      createBoardStore(
        demo
          ? createLocalRepository(room.campaignId)
          : createSupabaseRepository(room.campaignId, {
              hub: roomSyncHub ?? undefined,
            }),
        room.campaignId,
        { id: session.user.id, name: session.user.displayName, role: room.role },
        (style, preferred) =>
          boardPlacement(style, placementScene.current, preferred),
      ),
    [room.campaignId, session.user.id, room.role, demo, roomSyncHub],
  );
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const effectiveRole =
    state.members.find((m) => m.userId === session.user.id)?.role ?? room.role;
  const effectiveSurfaceMode: RoomSurfaceMode =
    state.surfaceMode ?? room.surfaceMode ?? "physical";
  const policy = useMemo(
    () =>
      resolveInteractionPolicy({
        effectiveRole,
        deviceClass: stage.deviceClass,
        temporaryUnlock,
      }),
    [effectiveRole, stage.deviceClass, temporaryUnlock],
  );
  useEffect(() => {
    onEffectiveSurfaceModeChange?.(effectiveSurfaceMode);
  }, [effectiveSurfaceMode, onEffectiveSurfaceModeChange]);
  const surfaceModeSource: "db" | "fallback" | "demo" = demo
    ? "demo"
    : state.surfaceMode
      ? "db"
      : "fallback";
  const effectiveRoom = useMemo<ActiveCampaignAccess>(
    () => ({
      ...room,
      role: effectiveRole,
      surfaceMode: effectiveSurfaceMode,
    }),
    [room, effectiveRole, effectiveSurfaceMode],
  );
  const blueprintViewportRef = useRef<BlueprintViewport | null>(null);
  const blueprintStore = useMemo(
    () =>
      createBlueprintStore({
        campaignId: room.campaignId,
        demo,
        actor: {
          id: session.user.id,
          name: session.user.displayName,
          role: room.role,
        },
        repository: demo
          ? createLocalBlueprintRepository(room.campaignId)
          : createSupabaseBlueprintRepository(room.campaignId),
        channelFactory: roomSyncHub
          ? createHubBlueprintChannel(roomSyncHub)
          : undefined,
      }),
    [room.campaignId, demo, session.user.id, roomSyncHub],
  );
  useEffect(() => {
    blueprintStore.updateActor({
      id: session.user.id,
      name: session.user.displayName,
      role: effectiveRole,
    });
  }, [blueprintStore, session.user.id, session.user.displayName, effectiveRole]);
  useEffect(() => {
    blueprintViewportRef.current = null;
    return () => {
      blueprintStore.dispose();
    };
  }, [blueprintStore]);
  useEffect(() => {
    if (effectiveSurfaceMode !== "terminal") {
      blueprintStore.reset();
    }
  }, [blueprintStore, effectiveSurfaceMode]);
  const tacticalMapStore = useMemo(
    () =>
      createTacticalMapStore({
        campaignId: room.campaignId,
        isGm: room.role === "gm",
        currentUserId: session.user.id,
        repository: demo
          ? createLocalTacticalMapRepository(room.campaignId)
          : createSupabaseTacticalMapRepository(room.campaignId, {
              hub: roomSyncHub ?? undefined,
            }),
      }),
    [room.campaignId, demo, roomSyncHub],
  );
  useEffect(() => {
    tacticalMapStore.updateActor({
      isGm: effectiveRole === "gm",
      currentUserId: session.user.id,
    });
  }, [tacticalMapStore, effectiveRole, session.user.id]);
  useEffect(() => {
    return () => {
      tacticalMapStore.dispose();
    };
  }, [tacticalMapStore]);
  const audioPrefs = useSyncExternalStore(
    subscribeAudioPreferences,
    getAudioPreferences,
    getAudioServerSnapshot,
  );
  const route = useSyncExternalStore(subscribeBoardRoute, getBoardRoute);
  const [overlay, setOverlay] = useState<
    "clock" | "music" | "dice" | "surface" | "search" | null
  >(null);
  const [surfaceTab, setSurfaceTab] = useState<SurfaceDrawerTab>("surface");
  const [surfaceTheme, setSurfaceTheme] = useState<SurfaceTheme>(() =>
    loadThemeForRoomSurfaceMode(room.campaignId, room.surfaceMode ?? "physical"),
  );
  const [lighting, setLighting] = useState<LightingState>(
    () => loadSavedLighting(room.campaignId) as LightingState,
  );
  const lightingImmediateRef = useRef(true);
  const prevCampaignIdRef = useRef(room.campaignId);
  const prevSurfaceModeRef = useRef<RoomSurfaceMode>(effectiveSurfaceMode);
  useEffect(() => {
    setSurfaceTheme(
      loadThemeForRoomSurfaceMode(room.campaignId, effectiveSurfaceMode),
    );
    lightingImmediateRef.current = true;
    setLighting(loadSavedLighting(room.campaignId) as LightingState);
  }, [room.campaignId]);
  useEffect(() => {
    const campaignChanged = prevCampaignIdRef.current !== room.campaignId;
    const modeChanged = prevSurfaceModeRef.current !== effectiveSurfaceMode;
    prevCampaignIdRef.current = room.campaignId;
    prevSurfaceModeRef.current = effectiveSurfaceMode;
    if (!campaignChanged && !modeChanged) return;
    setSurfaceTheme(
      loadThemeForRoomSurfaceMode(room.campaignId, effectiveSurfaceMode),
    );
    if (!campaignChanged && modeChanged) {
      setMapOpen(false);
      setMapMounted(false);
      if (getBoardRoute().kind === "map") {
        navigateBoard("/", { replace: true });
      }
      setLinkStart(null);
      setQuickEdge(null);
      setEdge(null);
      setReaderNoteId(null);
      setOverlay(null);
    }
  }, [room.campaignId, effectiveSurfaceMode]);
  useEffect(() => {
    applyTrayInkTokens(surfaceTheme, lighting);
    void scene?.setSurfaceTheme?.(surfaceTheme);
  }, [scene, surfaceTheme, lighting]);
  useEffect(() => {
    const immediate = lightingImmediateRef.current;
    lightingImmediateRef.current = false;
    scene?.setLighting?.(lighting, { immediate });
  }, [scene, lighting]);
  const [indentRect, setIndentRect] = useState<IndentRect | null>(null);
  const [terminalViewportRect, setTerminalViewportRect] =
    useState<IndentRect | null>(null);
  const resolvedSurface = resolveSurfaceTheme(surfaceTheme);
  const shellKind = resolvedSurface.shellKind as "counter3d" | "terminal2d";
  const surfaceCopy = resolvedSurface.copy;
  const terminalMode = (resolvedSurface.tray.terminalMode ?? null) as
    | "green"
    | "amber"
    | "ice"
    | null;
  useEffect(() => {
    scene?.setSurfaceDescriptor?.({ shellKind });
  }, [scene, shellKind]);
  useEffect(() => {
    if (!scene?.setPullScreenHandler) return;
    scene.setPullScreenHandler((shouldOpen: boolean | "prepare") => {
      if (shouldOpen === "prepare") {
        setMapMounted(true);
        return;
      }
      if (shouldOpen) {
        onCloseAccount?.();
        setRoomMenu(false);
        setOverlay(null);
        setEdge(null);
        setReaderNoteId(null);
        setResult(null);
        scene.dice?.tidyToCorner?.();
        setMapMounted(true);
        setMapOpen(true);
      } else {
        setMapOpen(false);
      }
    });
    return () => {
      scene.setPullScreenHandler?.(null);
    };
  }, [scene, onCloseAccount]);
  useEffect(() => {
    return () => {
      scene?.setSurfaceDescriptor?.({ shellKind: "counter3d" });
    };
  }, [scene]);
  const boardIndentRect = isMobileUi ? null : indentRect;
  const activeIndentRect = isMobileUi
    ? null
    : shellKind === "terminal2d"
      ? (terminalViewportRect ?? indentRect)
      : indentRect;
  const [edge, setEdge] = useState<NoteEdge | null>(null),
    [quickEdge, setQuickEdge] = useState<NoteEdge | null>(null),
    [quickText, setQuickText] = useState(""),
    [quickDir, setQuickDir] = useState<EdgeDirection>("none"),
    [hovered, setHovered] = useState<string | null>(null),
    [pinHovered, setPinHovered] = useState<string | null>(null),
    [diceBtnHovered, setDiceBtnHovered] = useState<string | null>(null),
    [clockBtnHovered, setClockBtnHovered] = useState<{
      noteId: string;
      capId?: string;
      action: "plus" | "minus" | "toggle";
      delta: number;
    } | null>(null),
    [floorClockOverride, setFloorClockOverride] = useState<
      { mode: "hidden" } | { mode: "pin"; key: string } | null
    >(null),
    [archivePullId, setArchivePullId] = useState<string | null>(null),
    [linkStart, setLinkStart] = useState<string | null>(null),
    [readerNoteId, setReaderNoteId] = useState<string | null>(null),
    [focusedNoteId, setFocusedNoteId] = useState<string | null>(null),
    [inspectorOpenTools, setInspectorOpenTools] = useState(false),
    [zoomLevel, setZoomLevel] = useState(1),
    [mapOpen, setMapOpen] = useState(false),
    [mapMounted, setMapMounted] = useState(false);
  useEffect(() => {
    tacticalMapStore.setOpen(
      mapOpen && effectiveSurfaceMode === "physical" && route.kind === "home",
    );
  }, [tacticalMapStore, mapOpen, effectiveSurfaceMode, route.kind]);
  const sheetStore = useMemo(
    () =>
      createSheetStore(
        demo
          ? createLocalSheetRepository(room.campaignId, {
              initialRole: room.role,
            })
          : createSupabaseSheetRepository(room.campaignId, {
              hub: roomSyncHub ?? undefined,
            }),
      ),
    [demo, room.campaignId, room.role, roomSyncHub],
  );
  useEffect(() => {
    void sheetStore.refresh();
    return () => {
      sheetStore.dispose();
    };
  }, [sheetStore]);
  useEffect(() => {
    if (state.ruleSystem !== undefined) {
      sheetStore.setRuleSystemFromBoard(state.ruleSystem);
    }
  }, [sheetStore, state.ruleSystem]);
  useEffect(() => {
    registerSheetsDiagnostics(() => sheetStore.getDiagnostics());
    return () => {
      registerSheetsDiagnostics(null);
    };
  }, [sheetStore]);
  useEffect(() => {
    registerThemeDiagnostics(() => ({
      worldId: resolvedSurface.worldId,
      shellKind,
      presetId: resolvedSurface.presetId,
    }));
    return () => {
      registerThemeDiagnostics(null);
    };
  }, [resolvedSurface.worldId, shellKind, resolvedSurface.presetId]);
  useEffect(() => {
    registerSurfaceDiagnostics(() => ({
      surfaceMode: effectiveSurfaceMode,
      surfaceModeSource,
    }));
    return () => {
      registerSurfaceDiagnostics(null);
    };
  }, [effectiveSurfaceMode, surfaceModeSource]);
  const [error, setError] = useState(""),
    [formula, setFormula] = useState("1d20"),
    [diceLabel, setDiceLabel] = useState(""),
    [material, setMaterial] = useState("ivory"),
    [result, setResult] = useState<DiceRoll | null>(null),
    [archiveDiceActive, setArchiveDiceActive] = useState(false),
    [rollHistory, setRollHistory] = useState<DiceRoll[]>([]),
    [diceHistoryQuery, setDiceHistoryQuery] = useState(""),
    [terminalChatMessages, setTerminalChatMessages] = useState<
      TerminalChatMessage[]
    >(() => loadCachedTerminalChat(room.campaignId)),
    [rolling, setRolling] = useState(false),
    [savingRollNote, setSavingRollNote] = useState(false),
    [diceDocked, setDiceDocked] = useState(false),
    [hoveredDice, setHoveredDice] = useState<{
      notation: string;
      label: string;
      count: number;
    } | null>(null);
  const [hoverBlocked, setHoverBlocked] = useState(false);
  useEffect(() => {
    const hide = () => {
      setHovered(null);
      setHoverBlocked(true);
    };
    window.addEventListener("pointerdown", hide, true);
    return () => window.removeEventListener("pointerdown", hide, true);
  }, []);
  const [roomMenu, setRoomMenu] = useState(false),
    [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (accountOpen) {
      setRoomMenu(false);
      setOverlay(null);
      setEdge(null);
      setReaderNoteId(null);
    }
  }, [accountOpen]);
  useEffect(() => {
    if (route.kind !== "home" && accountOpen) {
      onCloseAccount?.();
    }
  }, [route.kind, accountOpen, onCloseAccount]);
  useEffect(() => {
    if (route.kind === "note" || route.kind === "new") {
      setReaderNoteId(null);
    }
    if (route.kind === "map") {
      if (effectiveSurfaceMode === "physical") {
        setMapMounted(true);
      }
      setMapOpen(true);
      navigateBoard("/", { replace: true });
    } else if (route.kind !== "home") {
      setMapOpen(false);
    }
  }, [route.kind, effectiveSurfaceMode]);
  useEffect(() => {
    if (overlay || edge || roomMenu) {
      setReaderNoteId(null);
    }
  }, [overlay, edge, roomMenu]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        onCloseAccount?.();
        setRoomMenu(false);
        setEdge(null);
        setReaderNoteId(null);
        setOverlay((prev) => (prev === "search" ? null : "search"));
        return;
      }
      if (e.key !== "0" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.tagName === "SELECT" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (route.kind === "home" && !readerNoteId && zoomLevel > 1.02) {
        e.preventDefault();
        scene?.resetView?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scene, route.kind, readerNoteId, zoomLevel, onCloseAccount]);
  useEffect(() => {
    const onMapHotkey = (e: KeyboardEvent) => {
      if (route.kind !== "home" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() !== "m") return;
      if (effectiveSurfaceMode === "terminal" && mapOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.shiftKey) {
        e.preventDefault();
        onCloseAccount?.();
        setRoomMenu(false);
        setOverlay(null);
        setEdge(null);
        setReaderNoteId(null);
        if (effectiveSurfaceMode === "physical") {
          setMapMounted(true);
        }
        setMapOpen((prev) => !prev);
        return;
      }
      if (!mapOpen && !readerNoteId && !overlay && !edge && !roomMenu && !accountOpen) {
        e.preventDefault();
        if (effectiveSurfaceMode === "physical") {
          setMapMounted(true);
        }
        setMapOpen(true);
      }
    };
    window.addEventListener("keydown", onMapHotkey);
    return () => window.removeEventListener("keydown", onMapHotkey);
  }, [
    route.kind,
    effectiveSurfaceMode,
    mapOpen,
    readerNoteId,
    overlay,
    edge,
    roomMenu,
    accountOpen,
    onCloseAccount,
  ]);
  useEffect(() => {
    setRollHistory([]);
    setDiceHistoryQuery("");
    setResult(null);
    setArchiveDiceActive(false);
    archiveRollPendingRef.current = false;
    setFocusedNoteId(null);
    setMapOpen(false);
    setMapMounted(false);
    lastRoll.current = null;
  }, [room.campaignId]);
  const terminalChatChannelRef = useRef<TerminalChatChannelHandle | null>(null);
  useEffect(() => {
    setTerminalChatMessages(loadCachedTerminalChat(room.campaignId));
    const channel = createTerminalChatChannel({
      campaignId: room.campaignId,
      demo,
      hub: roomSyncHub,
      enabled: effectiveSurfaceMode === "terminal",
      onMessage: (message) => {
        setTerminalChatMessages((prev) =>
          prev.some((item) => item.id === message.id)
            ? prev
            : [...prev, message].slice(-60),
        );
      },
    });
    terminalChatChannelRef.current = channel;
    return () => {
      channel.dispose();
      if (terminalChatChannelRef.current === channel) {
        terminalChatChannelRef.current = null;
      }
    };
  }, [room.campaignId, demo, roomSyncHub, effectiveSurfaceMode]);
  useEffect(() => {
    if (!focusedNoteId) return;
    const timer = window.setTimeout(() => {
      setFocusedNoteId((prev) => (prev === focusedNoteId ? null : prev));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [focusedNoteId]);
  const lastRoll = useRef<string | null>(null),
    lastRollMeta = useRef<{ notation: string; label: string } | null>(null),
    rollFromCorner = useRef(false),
    isArchiveViewRef = useRef(false),
    archiveRollPendingRef = useRef(false),
    archiveDiceActiveRef = useRef(false),
    sourceNote = useRef<string | undefined>(undefined),
    bridge = useRef<BoardCallbacks>(null!);
  const safe = (operation: Promise<unknown>) =>
    void operation.catch((cause) => setError(errorText(cause)));
  const isConflictError = (cause: unknown) =>
    /NOTE_CONFLICT/.test(
      cause instanceof Error ? cause.message : String(cause ?? ""),
    );
  const close = (target?: "/" | "/archive") => {
    setOverlay(null);
    setEdge(null);
    setRoomMenu(false);
    const liveRoute = getBoardRoute();
    if (liveRoute.kind !== "home") {
      if (target === "/" || target === "/archive") {
        navigateBoard(target);
        return;
      }
      const inspected =
        liveRoute.kind === "note"
          ? store.getSnapshot().notes.find((n) => n.id === liveRoute.noteId)
          : null;
      navigateBoard(inspected?.archivedAt ? "/archive" : "/");
    }
  };
  const openReader = (id: string) => {
    onCloseAccount?.();
    setOverlay(null);
    setEdge(null);
    setRoomMenu(false);
    setHovered(null);
    setQuickEdge(null);
    setFocusedNoteId(id);
    setReaderNoteId(id);
  };
  const inspect = (id: string, openTools = false) => {
    setReaderNoteId(null);
    setInspectorOpenTools(openTools);
    setOverlay(null);
    setEdge(null);
    setRoomMenu(false);
    setHovered(null);
    navigateBoard(`/note/${encodeURIComponent(id)}`);
  };
  async function roll(
    notation: string,
    label = "",
    noteId?: string,
    fromCorner = false,
    options?: { closeOverlay?: boolean },
  ): Promise<DiceRoll | null> {
    const inArchive = getBoardRoute().kind === "archive";
    sourceNote.current = noteId;
    rollFromCorner.current = fromCorner;
    archiveRollPendingRef.current = inArchive;
    lastRollMeta.current = { notation, label };
    setRolling(true);
    setHoveredDice(null);
    setError("");
    try {
      const dice = await store.roll(notation, label);
      if (options?.closeOverlay !== false) {
        if (inArchive) {
          setOverlay(null);
          setEdge(null);
          setRoomMenu(false);
        } else {
          close();
        }
      }
      if (noteId) {
        const note = store.getSnapshot().notes.find((n) => n.id === noteId);
        if (note && (note.authorId === session.user.id || room.role === "gm"))
          await store.patch(noteId, {
            capabilities: note.capabilities.map((c) =>
              c.type === "dice_action"
                ? { ...c, data: { ...c.data, last: dice.result?.total } }
                : c,
            ),
          });
      }
      return dice;
    } catch (cause) {
      rollFromCorner.current = false;
      archiveRollPendingRef.current = false;
      setError(errorText(cause));
      return null;
    } finally {
      setRolling(false);
    }
  }
  async function saveRollAsPolaroid(rollRecord: DiceRoll) {
    if (!rollRecord.result || savingRollNote) return;
    setSavingRollNote(true);
    setError("");
    try {
      const snapshotFile = shellKind === "terminal2d" || archiveDiceActiveRef.current
        ? null
        : await scene?.captureDiceSnapshot?.().catch(() => null);
      let imagePath: string | null = null;
      let imageUrl: string | null = null;
      if (snapshotFile) {
        try {
          imagePath = await store.repository.upload(snapshotFile);
          imageUrl = await store.repository.imageUrl(imagePath);
        } catch (uploadCause) {
          setError(`现场照片上传失败，已仅保存点数：${errorText(uploadCause)}`);
        }
      }
      setResult(null);
      setArchiveDiceActive(false);
      scene?.dice?.tidyToCorner?.();
      const total = rollRecord.result.total;
      const title = rollRecord.label
        ? `${rollRecord.label} · ${total}`
        : `投骰留影 · ${rollRecord.notation} = ${total}`;
      const body = [
        `公式：${rollRecord.notation}`,
        `明细：${rollRecord.result.output}`,
        `总点数：${total}`,
      ].join("\n");
      await store.create({
        title,
        body,
        cardStyle: imagePath ? "polaroid" : "dossier",
        imagePath,
        media: imagePath
          ? [
              {
                id: `dice-${rollRecord.id}`,
                path: imagePath,
                url: imageUrl,
                caption: `${rollRecord.notation} = ${total}`,
              },
            ]
          : [],
        capabilities: [],
      });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSavingRollNote(false);
    }
  }
  const connect = (id: string | null) => {
    const startId = linkStart;
    setLinkStart(null);
    if (id && startId && id !== startId) {
      playSound("polaroid.dock", { volume: 0.3, rate: 1.25 });
      void store
        .edge(startId, id)
        .then((created) => {
          if (created) {
            setQuickEdge(created);
            setQuickText("");
            setQuickDir("none");
          }
        })
        .catch((cause) => setError(errorText(cause)));
    }
  };
  const applyQuickEdge = async (
    label: string,
    style: NoteEdge["style"],
    color: string,
    dir: EdgeDirection = quickDir,
  ) => {
    if (!quickEdge) return;
    const target = quickEdge;
    setQuickEdge(null);
    setQuickText("");
    playSound("polaroid.dock", { volume: 0.22, rate: 1.38 });
    try {
      await store.updateEdge({
        ...target,
        label: formatEdgeLabel(label, dir),
        style,
        color,
      });
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  const handlePinClick = (id: string) => {
    if (!policy.canLinkRedString) return;
    if (!linkStart) {
      playSound("polaroid.dock", { volume: 0.24, rate: 1.5 });
      setLinkStart(id);
      return;
    }
    if (linkStart === id) {
      setLinkStart(null);
      return;
    }
    connect(id);
  };
  const stepEventClock = async (
    noteId: string,
    capId: string,
    delta: number,
  ): Promise<DosWriteOutcome> => {
    const note = store.getSnapshot().notes.find((n) => n.id === noteId);
    if (!note) {
      return { ok: false, error: "目标档案已不存在。" };
    }
    if (!bridge.current.canEdit(note)) {
      return { ok: false, error: "当前角色无权调整该档案的事件钟。" };
    }
    let changed = false;
    let currentValue = 0;
    let currentSegments = 6;
    const nextCaps = note.capabilities.map((c) => {
      if (c.id !== capId || c.type !== "event_clock") return c;
      const segs = Math.max(2, Math.min(24, Number(c.data?.segments) || 6));
      const cur = Math.max(0, Math.min(segs, Number(c.data?.value) || 0));
      const nextVal = Math.max(0, Math.min(segs, cur + delta));
      currentSegments = segs;
      currentValue = nextVal;
      if (nextVal === cur) return c;
      changed = true;
      return { ...c, data: { ...c.data, value: nextVal } };
    });
    if (!changed) {
      return {
        ok: true,
        unchanged: true,
        value: currentValue,
        segments: currentSegments,
      };
    }
    playSound("polaroid.dock", {
      volume: 0.28,
      rate: delta > 0 ? 1.45 : 1.05,
    });
    try {
      await store.patch(noteId, { capabilities: nextCaps });
      return { ok: true, value: currentValue, segments: currentSegments };
    } catch (cause) {
      const msg = errorText(cause);
      setError(msg);
      return { ok: false, conflict: isConflictError(cause), error: msg };
    }
  };
  const floorClockItems = useMemo(() => {
    const items: Array<{
      key: string;
      noteId: string;
      capId: string;
      noteTitle: string;
      name: string;
      segments: number;
      value: number;
      consequence: string;
      primary: boolean;
      glitch: boolean;
      atmosphere: PhysicalClockPresetId;
    }> = [];
    for (const note of state.notes) {
      if (note.archivedAt) continue;
      if (!canReadNote(note, session.user.id, room.role)) continue;
      for (const cap of note.capabilities) {
        if (!cap.enabled || cap.type !== "event_clock") continue;
        if (cap.data?.pinned === false) continue;
        const segments = Math.max(2, Math.min(24, Number(cap.data?.segments) || 6));
        const value = Math.max(0, Math.min(segments, Number(cap.data?.value) || 0));
        items.push({
          key: `${note.id}:${cap.id}`,
          noteId: note.id,
          capId: cap.id,
          noteTitle: note.title,
          name: String(cap.data?.name || note.title || "事件钟").trim(),
          segments,
          value,
          consequence: String(cap.data?.consequence || "").trim(),
          primary: Boolean(cap.data?.primary),
          glitch: cap.data?.glitch !== false,
          atmosphere: normalizePhysicalPreset(cap.data?.atmosphere),
        });
      }
    }
    return items;
  }, [state.notes, session.user.id, room.role]);
  const updateEventClockAtmosphere = async (
    noteId: string,
    capId: string,
    atmosphere: PhysicalClockPresetId,
  ) => {
    const target = store
      .getSnapshot()
      .notes.find((n) => n.id === noteId && !n.archivedAt);
    if (!target || !bridge.current.canEdit(target)) return;
    const nextCaps = target.capabilities.map((c) =>
      c.id === capId && c.type === "event_clock"
        ? { ...c, data: { ...c.data, atmosphere } }
        : c,
    );
    playSound("ui.select", { volume: 0.24 });
    try {
      await store.patch(noteId, { capabilities: nextCaps });
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  const syncedPrimaryClock = useMemo(() => {
    if (!floorClockItems.length) return null;
    return (
      floorClockItems.find((c) => c.primary) ??
      [...floorClockItems].sort((a, b) => b.value / b.segments - a.value / a.segments)[0]
    );
  }, [floorClockItems]);
  const activeFloorClock = useMemo(() => {
    if (floorClockOverride?.mode === "hidden") return null;
    if (floorClockOverride?.mode === "pin") {
      return (
        floorClockItems.find((c) => c.key === floorClockOverride.key) ??
        syncedPrimaryClock
      );
    }
    return syncedPrimaryClock;
  }, [floorClockOverride, floorClockItems, syncedPrimaryClock]);
  const toggleCardClockBackdrop = (noteId: string, capId?: string) => {
    const notes = store.getSnapshot().notes;
    const target = notes.find((n) => n.id === noteId && !n.archivedAt);
    const clockCap = capId
      ? target?.capabilities.find(
          (c) => c.enabled && c.type === "event_clock" && c.id === capId,
        )
      : target?.capabilities.find(
          (c) => c.enabled && c.type === "event_clock",
        );
    if (!target || !clockCap) return;
    const key = `${target.id}:${clockCap.id}`;
    playSound("polaroid.dock", { volume: 0.2, rate: 1.24 });
    if (activeFloorClock?.key === key) {
      setFloorClockOverride({ mode: "hidden" });
      return;
    }
    if (room.role === "gm") {
      setFloorClockOverride(null);
      for (const note of notes) {
        if (note.archivedAt) continue;
        let dirty = false;
        const nextCaps = note.capabilities.map((c) => {
          if (c.type !== "event_clock") return c;
          const shouldBePrimary = note.id === target.id && c.id === clockCap.id;
          const nextPinned = shouldBePrimary ? true : c.data?.pinned;
          if (
            Boolean(c.data?.primary) !== shouldBePrimary ||
            c.data?.pinned !== nextPinned
          ) {
            dirty = true;
            return {
              ...c,
              data: {
                ...c.data,
                pinned: nextPinned,
                primary: shouldBePrimary,
              },
            };
          }
          return c;
        });
        if (dirty) safe(store.patch(note.id, { capabilities: nextCaps }));
      }
    } else {
      setFloorClockOverride({ mode: "pin", key });
    }
  };
  bridge.current = {
    canEdit: (note) =>
      effectiveRole !== "observer" &&
      (note.authorId === session.user.id || effectiveRole === "gm"),
    canLink: () => policy.canLinkRedString,
    canRoll: () => policy.canRollDice,
    canDragNotes: () => policy.canDragNotes,
    onSelect: (id) => {
      if (linkStart) {
        if (linkStart === id) setLinkStart(null);
        else connect(id);
      } else openReader(id);
    },
    onHover: (id) => {
      setHovered(id);
      if (id) setHoverBlocked(false);
    },
    onPinHover: (id) => {
      setPinHovered(id);
    },
    onPinClick: (id) => {
      handlePinClick(id);
    },
    onDiceButtonHover: (id) => {
      setDiceBtnHovered(id);
    },
    onClockButtonHover: (hit) => {
      setClockBtnHovered(hit);
    },
    onCardStepClock: (id, delta, capId) => {
      const target = store.getSnapshot().notes.find((n) => n.id === id);
      if (!target || !bridge.current.canEdit(target)) return;
      const clockCap = capId
        ? target.capabilities.find(
            (c) => c.enabled && c.type === "event_clock" && c.id === capId,
          )
        : target.capabilities.find(
            (c) => c.enabled && c.type === "event_clock",
          );
      if (!clockCap) return;
      void stepEventClock(target.id, clockCap.id, delta);
    },
    onCardToggleClockBackdrop: (id, capId) => {
      toggleCardClockBackdrop(id, capId);
    },
    onCardRoll: (id) => {
      if (!policy.canRollDice || rolling) return;
      const target = store.getSnapshot().notes.find((n) => n.id === id);
      const diceCap = target?.capabilities.find(
        (c) => c.enabled && c.type === "dice_action",
      );
      if (!target || !diceCap) return;
      void roll(
        String(diceCap.data?.notation || "1d20"),
        String(diceCap.data?.label || target.title || ""),
        target.id,
      );
    },
    onPointerDown: () => {
      setHoverBlocked(true);
      setHovered(null);
      setResult(null);
      setQuickEdge(null);
    },
    onMove: (id, point) => {
      if (!policy.canDragNotes) return;
      safe(store.patch(id, point));
    },
    onArchive: (id) =>
      safe(store.patch(id, { archivedAt: new Date().toISOString() })),
    onRestore: (id) => safe(store.patch(id, { archivedAt: null })),
    onOpenArchive: () => {
      setOverlay(null);
      setEdge(null);
      setRoomMenu(false);
      setHovered(null);
      navigateBoard("/archive");
    },
    onCloseArchive: () => {
      setHovered(null);
      setArchivePullId(null);
      navigateBoard("/");
    },
    onArchivePull: (id) => {
      setArchivePullId(id);
    },
    onClock: () => {
      onCloseAccount?.();
      setRoomMenu(false);
      setEdge(null);
      setReaderNoteId(null);
      setOverlay("clock");
    },
    onMusic: () => {
      onCloseAccount?.();
      setRoomMenu(false);
      setEdge(null);
      setReaderNoteId(null);
      setOverlay((prev) => (prev === "music" ? null : "music"));
    },
    onEdge: (nextEdge) => {
      onCloseAccount?.();
      setRoomMenu(false);
      setOverlay(null);
      setHovered(null);
      setEdge(nextEdge);
    },
    onBlank: () => {
      setLinkStart(null);
      setResult(null);
      setReaderNoteId(null);
      scene?.dice.tidyToCorner();
    },
    onLinkStart: (id) => {
      if (policy.canLinkRedString) {
        setLinkStart(id);
      }
    },
    onLinkEnd: connect,
    onDiceHover: (info) => setHoveredDice(info),
    onDiceReroll: () => {
      if (rolling) return;
      const meta = lastRollMeta.current ?? scene?.dice?.getLastRollInfo?.();
      if (meta?.notation) {
        void roll(meta.notation, meta.label || "", undefined, true);
      } else {
        setOverlay("dice");
      }
    },
    onDiceMenu: () => {
      setRoomMenu(false);
      setEdge(null);
      setOverlay("dice");
    },
    onZoomChange: (zoom) => {
      setZoomLevel(zoom);
    },
    onSurfaceMenu: (id) => {
      handleSurfaceMenuRef.current(id);
    },
  };
  useEffect(() => {
    void store.refresh();
    return () => store.dispose();
  }, [store]);
  useEffect(() => {
    if (!scene) return;
    Object.keys(bridge.current).forEach(
      (name) =>
        (scene.callbacks[name] = (...args: any[]) =>
          (bridge.current as any)[name](...args)),
    );
    scene.callbacks.onDiceSettled = (dice: DiceRoll) => setResult(dice);
    scene.callbacks.onDiceState = (next: string) => {
      setDiceDocked(next === "docked");
      if (next !== "docked") setHoveredDice(null);
    };
    scene.enter(true);
    localStorage.setItem(`veilboard:visited:${session.user.id}`, "1");
    return () => {
      scene.setAvoidanceZone?.(null);
      scene.setEventClock?.(null);
      scene.setSurfaceMenu?.({ roomName: "", roomActive: false, items: [] });
      scene.setRouteView?.(false);
      scene.setUI(false);
      scene.sync({ notes: [], edges: [], clock: null });
      scene.dice.clear(true);
    };
  }, [scene, room.campaignId]);
  useEffect(() => {
    scene?.sync(state);
  }, [scene, state.notes, state.edges, state.clock]);
  useEffect(() => {
    const music = state.music;
    if (!music.playing || !music.activeTrackId) {
      setAmbientSource(null);
      return;
    }
    const custom = music.tracks.find((t) => t.id === music.activeTrackId);
    if (custom) {
      setAmbientSource({
        id: custom.id,
        url: custom.url ?? null,
        loop: music.loop,
        playing: music.playing,
      });
    } else {
      setAmbientSource({
        id: music.activeTrackId,
        loop: music.loop,
        playing: music.playing,
      });
    }
  }, [state.music]);
  useEffect(() => {
    scene?.setMusicIndicator?.({
      playing: Boolean(state.music.playing && state.music.activeTrackId),
      muted: !audioPrefs.enabled || audioPrefs.musicVolume <= 0.001,
      active: overlay === "music",
    });
  }, [
    scene,
    state.music.playing,
    state.music.activeTrackId,
    audioPrefs.enabled,
    audioPrefs.musicVolume,
    overlay,
  ]);
  const isArchiveView = route.kind === "archive";
  isArchiveViewRef.current = isArchiveView;
  archiveDiceActiveRef.current = archiveDiceActive;
  const readerNote = readerNoteId
    ? (state.notes.find((n) => n.id === readerNoteId) ?? null)
    : null;
  const otherModalOpen = Boolean(
    (route.kind !== "home" && !isArchiveView) ||
      overlay ||
      edge ||
      roomMenu ||
      accountOpen,
  );
  const readerOpen = Boolean(
    readerNote &&
      (route.kind === "home" || route.kind === "archive") &&
      !otherModalOpen,
  );
  const activeModal = Boolean(otherModalOpen || readerOpen);
  const menuAvoidZone = useMemo<NormalizedRect | null>(() => {
    if (route.kind !== "home") return null;
    if (accountOpen) return TRAY_MENU_ZONES.account;
    if (readerOpen) return TRAY_MENU_ZONES.reader;
    if (overlay === "dice") return TRAY_MENU_ZONES.dice;
    if (overlay === "surface") return TRAY_MENU_ZONES.surface;
    if (overlay === "clock") return TRAY_MENU_ZONES.clock;
    if (overlay === "music") return TRAY_MENU_ZONES.music;
    if (overlay === "search") return TRAY_MENU_ZONES.search;
    if (edge) return TRAY_MENU_ZONES.edge;
    if (roomMenu) return TRAY_MENU_ZONES.roomMenu;
    return null;
  }, [route.kind, accountOpen, readerOpen, overlay, edge, roomMenu]);
  const activeAvoidZones = useMemo<NormalizedRect[] | null>(() => {
    return menuAvoidZone ? [menuAvoidZone] : null;
  }, [menuAvoidZone]);
  useEffect(() => {
    scene?.setAvoidanceZone?.(activeAvoidZones);
  }, [scene, activeAvoidZones]);
  useEffect(() => {
    if (activeModal) {
      setHoveredDice(null);
      setPinHovered(null);
      setDiceBtnHovered(null);
      setClockBtnHovered(null);
      setLinkStart(null);
      setQuickEdge(null);
    }
  }, [activeModal]);
  useDismissStackEntry(
    "board-link-mode",
    500,
    Boolean(linkStart || quickEdge),
    () => {
      setLinkStart(null);
      setQuickEdge(null);
    },
  );
  useDismissStackEntry(
    "archive-dice-overlay",
    880,
    Boolean(isArchiveView && archiveDiceActive && result?.result && !activeModal),
    () => {
      setResult(null);
      setArchiveDiceActive(false);
    },
  );
  useEffect(() => {
    if (!scene?.onIndentRect) {
      setIndentRect(null);
      return;
    }
    return scene.onIndentRect((rect: IndentRect | null) => setIndentRect(rect));
  }, [scene]);
  useEffect(() => {
    scene?.setUI(true, activeModal, false);
  }, [scene, activeModal]);
  useEffect(() => {
    scene?.setRouteView?.(route.kind !== "home");
  }, [scene, route.kind]);
  useEffect(() => {
    if (!isArchiveView) {
      archiveRollPendingRef.current = false;
      if (archiveDiceActiveRef.current) {
        archiveDiceActiveRef.current = false;
        setArchiveDiceActive(false);
        setResult(null);
      }
    }
  }, [isArchiveView]);
  useEffect(() => {
    scene?.setLinkStart?.(linkStart);
    if (!linkStart) scene?.rope?.highlight?.(null);
  }, [scene, linkStart]);
  useEffect(() => {
    if (quickEdge) scene?.rope?.highlightEdge?.(quickEdge.id);
    else if (!linkStart) scene?.rope?.highlightEdge?.(null);
  }, [scene, quickEdge, linkStart]);
  useEffect(() => {
    if (!state.roll?.result || state.roll.id === lastRoll.current) return;
    lastRoll.current = state.roll.id;
    lastRollMeta.current = {
      notation: state.roll.notation,
      label: state.roll.label || "",
    };
    const incoming = state.roll;
    setRollHistory((prev) =>
      [incoming, ...prev.filter((item) => item.id !== incoming.id)].slice(0, 40),
    );
    const fromCorner = rollFromCorner.current;
    rollFromCorner.current = false;
    if (isArchiveViewRef.current) {
      const isOwnRoll = !incoming.actor_id || incoming.actor_id === session.user.id;
      if (archiveRollPendingRef.current && isOwnRoll) {
        archiveRollPendingRef.current = false;
        setArchiveDiceActive(true);
        setResult(incoming);
      }
      return;
    }
    archiveRollPendingRef.current = false;
    setArchiveDiceActive(false);
    if (scene && shellKind === "counter3d") scene.dice.throw(state.roll, material, { fromCorner });
    else setResult(state.roll);
  }, [state.roll, scene, material, shellKind, session.user.id]);
  const hoverNote = state.notes.find((n) => n.id === hovered) ?? null;
  const pullNote = archivePullId
    ? (state.notes.find((n) => n.id === archivePullId) ?? null)
    : null;
  const linkStartNote = linkStart
    ? (state.notes.find((n) => n.id === linkStart) ?? null)
    : null;
  const pinHoverNote = pinHovered
    ? (state.notes.find((n) => n.id === pinHovered) ?? null)
    : null;
  const diceBtnNote = diceBtnHovered
    ? (state.notes.find((n) => n.id === diceBtnHovered) ?? null)
    : null;
  const diceBtnCap = diceBtnNote?.capabilities.find(
    (c) => c.enabled && c.type === "event_clock" ? false : c.enabled && c.type === "dice_action",
  );
  const clockBtnNote = clockBtnHovered
    ? (state.notes.find((n) => n.id === clockBtnHovered.noteId) ?? null)
    : null;
  const clockBtnCap = clockBtnHovered?.capId
    ? clockBtnNote?.capabilities.find(
        (c) =>
          c.enabled &&
          c.type === "event_clock" &&
          c.id === clockBtnHovered.capId,
      )
    : clockBtnNote?.capabilities.find(
        (c) => c.enabled && c.type === "event_clock",
      );
  const clockBtnHint = (() => {
    if (!clockBtnNote || !clockBtnCap || !clockBtnHovered) return null;
    const segs = Math.max(2, Math.min(24, Number(clockBtnCap.data?.segments) || 6));
    const cur = Math.max(0, Math.min(segs, Number(clockBtnCap.data?.value) || 0));
    const name = String(clockBtnCap.data?.name || clockBtnNote.title || "事件钟");
    if (clockBtnHovered.action === "toggle") {
      const key = `${clockBtnNote.id}:${clockBtnCap.id}`;
      return activeFloorClock?.key === key
        ? `点击隐藏「${name}」台面底纹`
        : `点击将「${name}」投射为台面底纹`;
    }
    const next = Math.max(0, Math.min(segs, cur + clockBtnHovered.delta));
    if (next === cur) {
      return `${name} 已达${clockBtnHovered.delta > 0 ? "满格" : "起点"} · ${cur}/${segs}`;
    }
    return `点击${clockBtnHovered.delta > 0 ? "推进" : "回退"}「${name}」· ${cur}/${segs} → ${next}/${segs}`;
  })();
  const pinHint = pullNote
    ? `松手将「${pullNote.title}」放回台面`
    : isArchiveView && hoverNote
      ? `${hoverNote.title} · 点击检视${room.role !== "observer" && (hoverNote.authorId === session.user.id || room.role === "gm") ? " · 右键或拖出放回台面" : ""}`
      : linkStartNote
        ? pinHoverNote && pinHoverNote.id !== linkStartNote.id
          ? `点击系牢至「${pinHoverNote.title}」 · Esc 取消`
          : `已系住「${linkStartNote.title}」图钉 · 点击另一枚图钉连线 · Esc 取消`
        : pinHoverNote
          ? `点击「${pinHoverNote.title}」图钉连线`
          : clockBtnHint
            ? clockBtnHint
            : diceBtnNote && diceBtnCap
              ? `点击直接投掷 · ⚄ ${diceBtnCap.data?.label ? `${diceBtnCap.data.label} ` : ""}${diceBtnCap.data?.notation || "1d20"}`
              : null;
  const selectedId = route.kind === "note" ? route.noteId : null;
  const currentNote = selectedId
    ? (state.notes.find((n) => n.id === selectedId) ?? null)
    : null;
  const isDarkTray = Boolean(
    resolvedSurface.tray.isDark ||
      lighting.brightness < 0.86 ||
      (lighting.brightness < 0.94 && lighting.contrast > 1.25),
  );
  const showCornerBar = route.kind === "home" && !mapOpen;
  const cadMapOpen =
    mapOpen && effectiveSurfaceMode === "terminal" && route.kind === "home";
  const roomMenuOpen =
    roomMenu &&
    route.kind === "home" &&
    (!mapOpen || effectiveSurfaceMode === "terminal");
  const roomMenuPresence = usePresence(roomMenuOpen, 185);
  const surfacePresence = usePresence(overlay === "surface", 185);
  const clockPresence = usePresence(overlay === "clock", 185);
  const musicPresence = usePresence(overlay === "music", 185);
  const dicePresence = usePresence(overlay === "dice", 185);
  const searchPresence = usePresence(overlay === "search", 185);
  const edgePresence = usePresence(Boolean(edge), 185);
  const edgeShown = usePreservedValue(edge, Boolean(edge));
  const archivePresence = usePresence(
    route.kind === "archive" && !readerOpen,
    340,
  );
  const quickEdgeOpen = Boolean(quickEdge && !activeModal && room.role !== "observer");
  const quickEdgePresence = usePresence(quickEdgeOpen, 155);
  const quickEdgeShown = usePreservedValue(quickEdge, quickEdgeOpen);
  const dockHintOpen = Boolean(
    hoveredDice && !activeModal && !isArchiveView && diceDocked,
  );
  const dockHintPresence = usePresence(dockHintOpen, 145);
  const dockHintShown = usePreservedValue(hoveredDice, dockHintOpen);
  const resultOpen = Boolean(result?.result && !activeModal && !isArchiveView);
  const resultPresence = usePresence(resultOpen, 155);
  const resultShown = usePreservedValue(result, resultOpen);
  const archivePhysicalDiceOpen = Boolean(
    shellKind === "counter3d" &&
      isArchiveView &&
      archiveDiceActive &&
      result?.result &&
      !activeModal,
  );
  const archivePhysicalDicePresence = usePresence(archivePhysicalDiceOpen, 155);
  const archivePhysicalDiceShown = usePreservedValue(result, archivePhysicalDiceOpen);
  const readerPresence = usePresence(readerOpen, 185);
  const readerShown = usePreservedValue(readerNote, readerOpen);
  const zoomPillOpen = Boolean(
    route.kind === "home" && !activeModal && zoomLevel > 1.03,
  );
  const zoomPillPresence = usePresence(zoomPillOpen, 150);
  const floorClockHidden =
    route.kind !== "home" ||
    (mapOpen && shellKind === "terminal2d") ||
    Boolean(
      overlay === "clock" ||
        overlay === "music" ||
        overlay === "surface" ||
        overlay === "dice" ||
        overlay === "search" ||
        edge ||
        roomMenu ||
        accountOpen ||
        readerOpen,
    );
  useEffect(() => {
    const explicitSelection = Boolean(
      floorClockOverride?.mode === "pin" || activeFloorClock?.primary,
    );
    scene?.setEventClock?.(floorClockHidden ? null : activeFloorClock, {
      clocks: floorClockItems,
      suppressed: floorClockHidden,
      explicitSelection,
    });
  }, [
    scene,
    floorClockHidden,
    activeFloorClock,
    floorClockItems,
    floorClockOverride,
  ]);
  const prevShellKindRef = useRef(shellKind);
  useEffect(() => {
    const prevShell = prevShellKindRef.current;
    prevShellKindRef.current = shellKind;
    if (prevShell === "terminal2d" && shellKind === "counter3d" && scene) {
      const targetId = readerNoteId ?? focusedNoteId;
      if (targetId) {
        const note = store.getSnapshot().notes.find((n) => n.id === targetId);
        if (note && !note.archivedAt) {
          window.requestAnimationFrame(() => scene.focusNote?.(targetId));
        }
      }
    }
  }, [shellKind, scene, readerNoteId, focusedNoteId, store]);
  const handleSurfaceMenu = (id: string) => {
    if (id === "room") {
      const next = !roomMenu;
      setRoomMenu(next);
      if (next) {
        setOverlay(null);
        setEdge(null);
        setReaderNoteId(null);
        onCloseAccount?.();
      }
      return;
    }
    if (id === "new") {
      onCloseAccount?.();
      setRoomMenu(false);
      setOverlay(null);
      setEdge(null);
      setReaderNoteId(null);
      navigateBoard("/note/new");
      return;
    }
    if (id === "dice") {
      onCloseAccount?.();
      setRoomMenu(false);
      setEdge(null);
      setReaderNoteId(null);
      setOverlay(overlay === "dice" ? null : "dice");
      return;
    }
    if (id === "search") {
      onCloseAccount?.();
      setRoomMenu(false);
      setEdge(null);
      setReaderNoteId(null);
      setOverlay(overlay === "search" ? null : "search");
      return;
    }
    if (id === "map") {
      onCloseAccount?.();
      setRoomMenu(false);
      setOverlay(null);
      setEdge(null);
      setReaderNoteId(null);
      if (effectiveSurfaceMode === "physical") {
        setMapMounted(true);
      }
      setMapOpen((prev) => !prev);
      return;
    }
    if (id === "surface") {
      onCloseAccount?.();
      setRoomMenu(false);
      setEdge(null);
      setReaderNoteId(null);
      setOverlay(overlay === "surface" ? null : "surface");
      return;
    }
    if (id === "account") {
      setRoomMenu(false);
      setOverlay(null);
      setEdge(null);
      setReaderNoteId(null);
      onAccount();
    }
  };
  const handleSurfaceMenuRef = useRef(handleSurfaceMenu);
  handleSurfaceMenuRef.current = handleSurfaceMenu;
  const surfaceMenuItems = useMemo(() => {
    const list: Array<{ id: string; label: string; active: boolean }> = [];
    if (room.role !== "observer") {
      list.push(
        { id: "new", label: `＋ ${surfaceCopy.noteNoun}`, active: false },
        { id: "dice", label: "投骰", active: overlay === "dice" },
      );
    } else {
      list.push({ id: "dice", label: "骰录", active: overlay === "dice" });
    }
    list.push(
      { id: "search", label: "检索", active: overlay === "search" },
      ...(shellKind === "terminal2d" ? [{ id: "map", label: "工程蓝图", active: cadMapOpen }] : []),
      { id: "surface", label: "台面", active: overlay === "surface" },
    );
    if (!demo) {
      list.push({ id: "account", label: "账号", active: accountOpen });
    }
    return list;
  }, [room.role, overlay, accountOpen, demo, cadMapOpen, shellKind, surfaceCopy.noteNoun]);
  useEffect(() => {
    scene?.setSurfaceMenu?.({
      roomName: room.name,
      roomActive: roomMenu,
      items: surfaceMenuItems,
    });
  }, [scene, room.name, roomMenu, surfaceMenuItems]);
  useEffect(() => {
    scene?.setSurfaceMenuSuppressed?.(policy.topBarHost === "dom");
  }, [scene, policy.topBarHost]);
  useEffect(() => {
    scene?.setCanDragNotes?.(policy.canDragNotes);
  }, [scene, policy.canDragNotes]);
  useEffect(() => {
    if (!scene?.setPullRingAnchorCss) return;
    if (isMobileUi && shellKind === "counter3d") {
      scene.setPullRingAnchorCss({
        x: stage.stageWidth * 0.5,
        y: stage.safeAreaInsets.top + 24,
      });
    } else {
      scene.setPullRingAnchorCss(null);
    }
  }, [
    scene,
    isMobileUi,
    shellKind,
    stage.stageWidth,
    stage.safeAreaInsets.top,
  ]);
  const shouldPause3d = Boolean(
    isMobileUi &&
      shellKind === "counter3d" &&
      (mapOpen ||
        isArchiveView ||
        route.kind === "note" ||
        route.kind === "new" ||
        readerOpen ||
        Boolean(overlay) ||
        accountOpen ||
        Boolean(edge)),
  );
  useEffect(() => {
    onSetRenderPaused?.(shouldPause3d);
    return () => {
      onSetRenderPaused?.(false);
    };
  }, [shouldPause3d, onSetRenderPaused]);
  const showMobileWebGpuGate = Boolean(
    isMobileUi &&
      shellKind === "counter3d" &&
      (webgpuState === "unsupported" ||
        (webgpuState === "lost" && recoveryExhausted)),
  );
  const mobileRealtimeIndicator: MobileRealtimeIndicator = demo
    ? "demo"
    : networkDegraded
      ? "degraded"
      : hubStatus === "subscribed"
        ? "connected"
        : "reconnecting";
  const openMobileTacticalMap = () => {
    onCloseAccount?.();
    setRoomMenu(false);
    setOverlay(null);
    setEdge(null);
    setReaderNoteId(null);
    setResult(null);
    setMapMounted(true);
    setMapOpen(true);
  };
  useEffect(() => {
    if (
      !scene ||
      policy.topBarHost === "dom" ||
      !showCornerBar ||
      !activeModal ||
      shellKind === "terminal2d"
    ) {
      return;
    }
    const onMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.classList.contains("tray-overlay-stage")) {
        const hit = scene.hoverTopBarAtClient?.(e.clientX, e.clientY);
        target.style.cursor = hit ? "pointer" : "";
      } else {
        scene.hoverTopBarAtClient?.(-9999, -9999);
      }
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target || !target.classList.contains("tray-overlay-stage")) return;
      const hit = scene.pickTopBarAtClient?.(e.clientX, e.clientY);
      if (!hit) return;
      e.preventDefault();
      e.stopPropagation();
      if (hit.kind === "clock") {
        onCloseAccount?.();
        setRoomMenu(false);
        setEdge(null);
        setReaderNoteId(null);
        setOverlay(overlay === "clock" ? null : "clock");
      } else if (hit.kind === "music") {
        onCloseAccount?.();
        setRoomMenu(false);
        setEdge(null);
        setReaderNoteId(null);
        setOverlay(overlay === "music" ? null : "music");
      } else {
        handleSurfaceMenuRef.current(hit.id);
      }
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerdown", onDown, true);
      scene.hoverTopBarAtClient?.(-9999, -9999);
    };
  }, [scene, showCornerBar, activeModal, overlay, onCloseAccount]);
  const handleSwitchTerminalPreset = (mode: "green" | "amber" | "ice") => {
    const presetId =
      mode === "amber"
        ? "amber_terminal"
        : mode === "ice"
          ? "orbital_ice_crt"
          : "nostromo_crt";
    const trayPreset =
      mode === "amber"
        ? "crt_phosphor_amber"
        : mode === "ice"
          ? "crt_phosphor_ice"
          : "crt_phosphor_green";
    const next: SurfaceTheme = {
      presetId,
      framePreset: surfaceTheme.framePreset || "blue_metal_plate",
      trayPreset,
    };
    setSurfaceTheme(next);
    saveScopedSurfaceTheme(room.campaignId, "terminal", next);
  };
  const handleChangeRoomSurfaceMode = async (
    nextMode: RoomSurfaceMode,
    preferredTheme?: SurfaceTheme,
  ) => {
    if (preferredTheme) {
      saveScopedSurfaceTheme(room.campaignId, nextMode, preferredTheme);
    }
    await store.setSurfaceMode(nextMode);
    if (preferredTheme) {
      setSurfaceTheme(preferredTheme);
    }
  };
  const handleExitTerminal = () => {
    if (effectiveRole !== "gm") return;
    const confirmed =
      typeof window === "undefined" ||
      window.confirm(
        "确定将全房台面模式切换回「真实 3D 台面」吗？所有在线成员将立即同步切换；3D 幕布地图与 2D 工程蓝图相互独立存储，不会互相转换。",
      );
    if (!confirmed) return;
    void store.setSurfaceMode("physical").catch((cause) => {
      setError(errorText(cause));
    });
  };
  const handleQuickCreateNote = async (title: string, body: string) => {
    try {
      return await store.create({
        title,
        body,
        cardStyle: "dossier",
        capabilities: [],
      });
    } catch (cause) {
      setError(errorText(cause));
      return null;
    }
  };
  const handleDosLink = async (
    fromId: string,
    toId: string,
    label = "",
  ): Promise<DosWriteOutcome> => {
    let created: NoteEdge | null = null;
    try {
      created = await store.edge(fromId, toId);
    } catch (cause) {
      const msg = errorText(cause);
      setError(msg);
      return { ok: false, conflict: isConflictError(cause), error: msg };
    }
    if (!created) {
      return { ok: false, error: "未能建立连线（可能已存在或目标无效）。" };
    }
    if (label.trim()) {
      try {
        await store.updateEdge({ ...created, label: label.trim() });
      } catch (cause) {
        const msg = errorText(cause);
        setError(msg);
        return {
          ok: false,
          edgeCreated: true,
          edgeId: created.id,
          conflict: isConflictError(cause),
          error: msg,
        };
      }
    }
    return { ok: true, edgeId: created.id };
  };
  const handleDosUnlink = async (
    fromId: string,
    toId: string,
  ): Promise<DosWriteOutcome> => {
    const target = store
      .getSnapshot()
      .edges.find(
        (e) =>
          (e.fromNoteId === fromId && e.toNoteId === toId) ||
          (e.fromNoteId === toId && e.toNoteId === fromId),
      );
    if (!target) return { ok: false };
    try {
      await store.removeEdge(target.id);
      return { ok: true };
    } catch (cause) {
      const msg = errorText(cause);
      setError(msg);
      return { ok: false, conflict: isConflictError(cause), error: msg };
    }
  };
  const handleDosArchive = async (
    id: string,
    archive: boolean,
  ): Promise<DosWriteOutcome> => {
    try {
      await store.patch(id, {
        archivedAt: archive ? new Date().toISOString() : null,
      });
      return { ok: true };
    } catch (cause) {
      const msg = errorText(cause);
      setError(msg);
      return { ok: false, conflict: isConflictError(cause), error: msg };
    }
  };
  const handleDosDelete = async (id: string): Promise<DosWriteOutcome> => {
    try {
      await store.remove(id);
      return { ok: true };
    } catch (cause) {
      const msg = errorText(cause);
      setError(msg);
      return { ok: false, conflict: isConflictError(cause), error: msg };
    }
  };
  const handleSendTerminalChat = async (
    text: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const message = createTerminalChatMessage({
      campaignId: room.campaignId,
      senderId: session.user.id,
      senderName: session.user.displayName,
      role: room.role,
      text,
    });
    if (!message.text) {
      return { ok: false, error: "发言内容不能为空。" };
    }
    const channel = terminalChatChannelRef.current;
    if (!channel) {
      setTerminalChatMessages((prev) => [...prev, message].slice(-60));
      return { ok: true };
    }
    return channel.send(message);
  };
  const handleDosOpenOverlay = (
    target:
      | "clock"
      | "music"
      | "dice"
      | "surface"
      | "room"
      | "account"
      | "map"
      | "archive"
      | "search",
  ) => {
    if (target === "clock") {
      bridge.current.onClock();
    } else if (target === "music") {
      bridge.current.onMusic?.();
    } else if (target === "archive") {
      bridge.current.onOpenArchive();
    } else if (target === "map") {
      onCloseAccount?.();
      setRoomMenu(false);
      setOverlay(null);
      setEdge(null);
      setReaderNoteId(null);
      if (effectiveSurfaceMode === "physical") {
        setMapMounted(true);
      }
      setMapOpen(true);
    } else {
      handleSurfaceMenu(target);
    }
  };
  const filteredRollHistory = useMemo(() => {
    const visible = rollHistory.filter((item) => {
      if (item.revealed_at || item.visibility === "public") return true;
      if (item.visibility === "blind") return room.role === "gm";
      if (item.visibility === "gm") {
        return room.role === "gm" || item.actor_id === session.user.id;
      }
      if (item.visibility === "self") return item.actor_id === session.user.id;
      return false;
    });
    const q = diceHistoryQuery.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter((item) =>
      [
        item.actor_name,
        item.label,
        item.notation,
        item.result?.output ?? "",
        item.result ? String(item.result.total) : "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [rollHistory, diceHistoryQuery, room.role, session.user.id]);
  const cornerBarStyle = boardIndentRect
    ? {
        left: `${boardIndentRect.left + 28}px`,
        top: `${boardIndentRect.top + 22}px`,
        width: `${Math.max(220, boardIndentRect.width - 56)}px`,
        right: "auto",
      }
    : undefined;
  const dockHintStyle = boardIndentRect
    ? {
        left: `${boardIndentRect.left + 26}px`,
        bottom: `${Math.max(24, window.innerHeight - (boardIndentRect.top + boardIndentRect.height) + 74)}px`,
      }
    : undefined;
  return (
    <>
      {shellKind === "terminal2d" && terminalMode && (
        <TerminalDesktop
          room={effectiveRoom}
          session={session}
          demo={demo}
          notes={state.notes}
          edges={state.edges}
          clock={state.clock}
          lastRoll={state.roll}
          recentRolls={rollHistory}
          chatMessages={terminalChatMessages}
          activeDiceRoll={
            isArchiveView && archiveDiceActive ? null : result?.result ? result : null
          }
          diceOverlayHidden={Boolean(activeModal || isArchiveView)}
          savingRollNote={savingRollNote}
          musicPlaying={Boolean(state.music.playing && state.music.activeTrackId)}
          musicMuted={!audioPrefs.enabled || audioPrefs.musicVolume <= 0.001}
          frameId={resolvedSurface.frameId}
          terminalMode={terminalMode}
          indentRect={boardIndentRect}
          activeOverlay={overlay}
          roomMenuOpen={roomMenu}
          accountOpen={accountOpen}
          activeModal={activeModal}
          cadMapOpen={cadMapOpen}
          blueprintStore={blueprintStore}
          members={state.members}
          blueprintViewportRef={blueprintViewportRef}
          onCloseMap={() => setMapOpen(false)}
          linkStart={linkStart}
          quickEdgeId={quickEdge?.id ?? null}
          focusedNoteId={focusedNoteId}
          activeFloorClock={activeFloorClock}
          floorClocks={floorClockItems}
          floorClockCount={floorClockItems.length}
          callbacks={bridge.current}
          onViewportRect={setTerminalViewportRect}
          onMenuAction={handleSurfaceMenu}
          onQuickCreateNote={handleQuickCreateNote}
          onDosRoll={(notation, label) => roll(notation, label)}
          onDosLink={handleDosLink}
          onDosUnlink={handleDosUnlink}
          onDosArchive={handleDosArchive}
          onDosDelete={handleDosDelete}
          onSwitchTerminalPreset={handleSwitchTerminalPreset}
          onExitTerminal={handleExitTerminal}
          onOpenOverlay={handleDosOpenOverlay}
          onEditNote={(id) => inspect(id, false)}
          onStepClock={stepEventClock}
          onToggleClockBackdrop={toggleCardClockBackdrop}
          onSaveRollNote={(record) => void saveRollAsPolaroid(record)}
          onClearDiceRoll={() => setResult(null)}
          onSendTerminalChat={handleSendTerminalChat}
          policy={policy}
          onToggleTemporaryUnlock={
            policy.deviceClass === "mobile" && policy.effectiveRole !== "observer"
              ? () => setTemporaryUnlock((prev) => !prev)
              : undefined
          }
          onSwitchRoom={() => {
            navigateBoard("/", { replace: true });
            onRooms();
          }}
        />
      )}
      {!isMobileUi && !scene && shellKind === "counter3d" && (
        <FallbackBoard2D
          notes={state.notes}
          edges={state.edges}
          clock={state.clock}
          callbacks={bridge.current}
          onEdge={setEdge}
          hovered={hovered}
          disabled={activeModal}
          avoidZone={activeAvoidZones}
          archiveOpen={isArchiveView}
        />
      )}
      {showMobileWebGpuGate && !mapOpen && (
        <MobileWebGpuUnsupportedView
          mode={webgpuState === "unsupported" ? "unsupported" : "lost"}
          roomName={room.name}
          lastLostReason={lastLostReason}
          recovering={webgpuState === "loading"}
          canBackToLobby={!demo}
          onManualRecover={onManualRecoverWebGpu}
          onOpenTacticalMap={
            webgpuState === "lost" && recoveryExhausted
              ? openMobileTacticalMap
              : undefined
          }
          onBackToLobby={() => {
            navigateBoard("/", { replace: true });
            onRooms();
          }}
        />
      )}
      {isMobileUi &&
        shellKind === "counter3d" &&
        !showMobileWebGpuGate &&
        !scene &&
        !mapOpen && (
          <div className="mobile-loading-banner" role="status" aria-live="polite">
            {webgpuState === "lost"
              ? "3D 渲染恢复中，可先点击顶部拉环查看 2D 战术地图…"
              : "正在初始化 3D 真实台面…"}
          </div>
        )}
      {policy.topBarHost === "dom" &&
        shellKind === "counter3d" &&
        route.kind === "home" &&
        !mapOpen &&
        !showMobileWebGpuGate && (
          <MobileTopBar
            roomName={room.name}
            orientation={stage.orientation}
            stageWidth={stage.stageWidth}
            safeAreaInsets={stage.safeAreaInsets}
            policy={policy}
            realtimeStatus={mobileRealtimeIndicator}
            activeOverlay={overlay}
            archiveActive={isArchiveView}
            sceneReady={Boolean(scene)}
            demo={demo}
            debugMode={stage.debugMode}
            onPullRingTap={openMobileTacticalMap}
            onRoomMenu={() => handleSurfaceMenu("room")}
            onOpenSheets={() => {
              onCloseAccount?.();
              setRoomMenu(false);
              setOverlay(null);
              setEdge(null);
              setReaderNoteId(null);
              navigateBoard("/archive");
            }}
            onOpenDice={() => handleSurfaceMenu("dice")}
            onOpenClock={() => {
              onCloseAccount?.();
              setRoomMenu(false);
              setEdge(null);
              setReaderNoteId(null);
              setOverlay((prev) => (prev === "clock" ? null : "clock"));
            }}
            onOpenSearch={() => handleSurfaceMenu("search")}
            onCreateNote={() => handleSurfaceMenu("new")}
            onToggleTemporaryUnlock={() => setTemporaryUnlock((prev) => !prev)}
            onResetView={() => scene?.resetView?.()}
            onOpenAccount={() => handleSurfaceMenu("account")}
            onSwitchRoom={() => {
              navigateBoard("/", { replace: true });
              onRooms();
            }}
            onSwitchToDesktopUi={() => stage.switchUiMode("desktop")}
            onTriggerDebugDeviceLost={onTriggerDebugDeviceLost}
          />
        )}
      {shellKind === "counter3d" && (
        <PhysicalClockFxOverlay
          clock={activeFloorClock}
          scene={scene}
          hidden={route.kind !== "home" || mapOpen}
          isDarkTray={isDarkTray}
          indentRect={boardIndentRect}
          onOpenNote={(noteId) => {
            setOverlay(null);
            setFocusedNoteId(noteId);
            openReader(noteId);
          }}
        />
      )}
      {!isMobileUi && showCornerBar && !scene && shellKind === "counter3d" && (
        <div
          className={`corner-bar ${boardIndentRect ? "in-tray" : ""} ${isDarkTray ? "on-dark" : "on-light"}`}
          style={cornerBarStyle}
        >
          <div className="room-control">
            <button
              className="room-name"
              aria-expanded={roomMenu}
              onClick={() => {
                const next = !roomMenu;
                setRoomMenu(next);
                if (next) {
                  setOverlay(null);
                  setEdge(null);
                  onCloseAccount?.();
                }
              }}
            >
              {room.name}
            </button>
          </div>
          <div className="corner-actions">
            {room.role !== "observer" ? (
              <>
                <button
                  onClick={() => {
                    onCloseAccount?.();
                    setRoomMenu(false);
                    setOverlay(null);
                    setEdge(null);
                    navigateBoard("/note/new");
                  }}
                >
                  ＋ 便签
                </button>
                <button
                  aria-pressed={overlay === "dice"}
                  onClick={() => {
                    onCloseAccount?.();
                    setRoomMenu(false);
                    setEdge(null);
                    setOverlay(overlay === "dice" ? null : "dice");
                  }}
                >
                  投骰
                </button>
              </>
            ) : (
              <button
                aria-pressed={overlay === "dice"}
                onClick={() => {
                  onCloseAccount?.();
                  setRoomMenu(false);
                  setEdge(null);
                  setOverlay(overlay === "dice" ? null : "dice");
                }}
              >
                骰录
              </button>
            )}
            <button
              aria-pressed={overlay === "search"}
              onClick={() => handleSurfaceMenu("search")}
              title="检索线索 (Ctrl/⌘+K)"
            >
              检索
            </button>
            <button
              aria-pressed={overlay === "surface"}
              onClick={() => {
                onCloseAccount?.();
                setRoomMenu(false);
                setEdge(null);
                setOverlay(overlay === "surface" ? null : "surface");
              }}
            >
              台面
            </button>
            <button
              aria-pressed={accountOpen}
              onClick={() => {
                setRoomMenu(false);
                setOverlay(null);
                setEdge(null);
                onAccount();
              }}
              aria-label="账号设置"
            >
              账号
            </button>
          </div>
        </div>
      )}
      {roomMenuPresence.mounted && (
        <TrayOverlay
          menu="roomMenu"
          title={room.name}
          exiting={roomMenuPresence.state === "exiting"}
          onClose={() => setRoomMenu(false)}
          indentRect={activeIndentRect}
        >
          <div className="tray-room-menu-list" role="menu">
            <button
              role="menuitem"
              onClick={() => {
                setRoomMenu(false);
                navigateBoard("/", { replace: true });
                onRooms();
              }}
            >
              切换房间
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setRoomMenu(false);
                setSurfaceTab("surface");
                setOverlay("surface");
              }}
            >
              {surfaceCopy.surfaceMenuTitle}
            </button>
            {shellKind === "counter3d" && (
              <button
                role="menuitem"
                onClick={() => {
                  setRoomMenu(false);
                  setSurfaceTab("lighting");
                  setOverlay("surface");
                }}
              >
                光影氛围
              </button>
            )}
            <button
              role="menuitem"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(room.joinCode);
                  setCopied(true);
                } catch {
                  setError(`邀请码：${room.joinCode}`);
                }
              }}
            >
              {copied ? "邀请码已复制" : `邀请码 · ${room.joinCode}`}
            </button>
            {canManageStagingCodes && onOpenStagingCodes && (
              <button
                role="menuitem"
                onClick={() => {
                  setRoomMenu(false);
                  setOverlay(null);
                  setEdge(null);
                  onCloseAccount?.();
                  onOpenStagingCodes();
                }}
              >
                内测访问码
              </button>
            )}
          </div>
        </TrayOverlay>
      )}
      {scene && shellKind === "counter3d" && (
        <div className="scene-accessibility">
          <button onClick={() => handleSurfaceMenu("room")}>{room.name}</button>
          {surfaceMenuItems.map((item) => (
            <button key={item.id} onClick={() => handleSurfaceMenu(item.id)}>
              {item.label}
            </button>
          ))}
          <button onClick={() => setOverlay("clock")}>战役时钟</button>
          <button onClick={() => navigateBoard("/archive")}>归档盒</button>
          {state.notes
            .filter((n) => !n.archivedAt)
            .map((n) => (
              <button key={n.id} onClick={() => openReader(n.id)}>
                {canReadNote(n, session.user.id, room.role) ? n.title : "机密档案"}
              </button>
            ))}
        </div>
      )}
      {shellKind === "counter3d" && (
        <HoverDeck
          note={hoverNote}
          edges={
            state.edges.filter(
              (e) => e.fromNoteId === hovered || e.toNoteId === hovered,
            ).length
          }
          userId={session.user.id}
          role={room.role}
          hidden={
            activeModal ||
            readerOpen ||
            Boolean(quickEdge) ||
            Boolean(result?.result) ||
            (hoverBlocked && !pinHint)
          }
          pinHint={pinHint}
          raised={diceDocked}
          indentRect={boardIndentRect}
        />
      )}
      {quickEdgePresence.mounted && quickEdgeShown && (
        <div
          className={`edge-quick-bar ${quickEdgePresence.state === "exiting" ? "exiting" : ""}`}
          role="region"
          aria-label="挂上关系纸签"
          style={
            activeIndentRect
              ? {
                  left: `${activeIndentRect.left + Math.round(activeIndentRect.width * 0.14)}px`,
                  width: `${Math.max(260, Math.round(activeIndentRect.width * 0.72))}px`,
                  bottom: `${Math.max(18, window.innerHeight - (activeIndentRect.top + activeIndentRect.height) + 18)}px`,
                }
              : undefined
          }
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="edge-quick-presets">
            {RELATION_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`edge-quick-chip edge-preset-${preset.category}`}
                onClick={() =>
                  void applyQuickEdge(
                    preset.label,
                    preset.style,
                    preset.color,
                    preset.defaultDirection ?? "none",
                  )
                }
              >
                {preset.label}
              </button>
            ))}
          </div>
          <form
            className="edge-quick-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!quickText.trim()) {
                setQuickEdge(null);
                return;
              }
              void applyQuickEdge(
                quickText.trim(),
                quickEdgeShown.style,
                quickEdgeShown.color,
                quickDir,
              );
            }}
          >
            <input
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder="自定义关系，回车挂签…"
              maxLength={40}
            />
            <button
              type="button"
              className="edge-quick-dir"
              title="切换关系指向"
              onClick={() =>
                setQuickDir((prev) =>
                  prev === "none"
                    ? "forward"
                    : prev === "forward"
                      ? "both"
                      : "none",
                )
              }
            >
              {quickDir === "forward" ? "→" : quickDir === "both" ? "↔" : "—"}
            </button>
            <button
              type="button"
              className="edge-quick-close"
              aria-label="仅保留纯连线"
              onClick={() => setQuickEdge(null)}
            >
              ×
            </button>
          </form>
        </div>
      )}
      {shellKind === "counter3d" && dockHintPresence.mounted && dockHintShown && (
        <div
          className={`dice-dock-hint ${dockHintPresence.state === "exiting" ? "exiting" : ""}`}
          style={dockHintStyle}
          role="status"
        >
          <strong>
            点击重投 · {dockHintShown.label ? `${dockHintShown.label} ` : ""}
            {dockHintShown.notation}
          </strong>
          <span>右键换公式</span>
        </div>
      )}
      {(error || state.error) && (
        <div role="alert" className="board-error">
          <span>{error || state.error}</span>
          <button
            aria-label="关闭提示"
            onClick={() => {
              setError("");
              store.clearError();
            }}
          >
            ×
          </button>
          <button onClick={() => void store.refresh()}>重试</button>
        </div>
      )}
      {!error && !state.error && networkDegraded && (
        <div role="status" className="board-error">
          <span>网络波动，正在恢复会话同步…</span>
        </div>
      )}
      {(route.kind === "new" || (route.kind === "note" && currentNote)) && (
        <Inspector
          key={`${selectedId ?? "new"}:${inspectorOpenTools ? "tools" : "body"}`}
          note={currentNote}
          store={store}
          scene={shellKind === "terminal2d" ? null : scene}
          userId={session.user.id}
          role={room.role}
          initialShowTools={inspectorOpenTools}
          onClose={(target) => {
            setInspectorOpenTools(false);
            close(target);
          }}
          onRoll={async (notation, label, id) => {
            await roll(notation, label, id);
          }}
          edges={state.edges.filter(
            (e) => e.fromNoteId === selectedId || e.toNoteId === selectedId,
          )}
          onEdge={(e) => {
            navigateBoard("/");
            setEdge(e);
          }}
          indentRect={activeIndentRect}
        />
      )}
      {route.kind === "note" && !currentNote && state.notes.length > 0 && (
        <PaperDialog
          title="便签不存在"
          onClose={() => navigateBoard("/")}
          page
          indentRect={activeIndentRect}
        >
          <p className="empty-box">这张便签可能已被移除或归属其他房间。</p>
        </PaperDialog>
      )}
      {mapMounted && effectiveSurfaceMode === "physical" && (
        <TacticalMapView
          campaignId={room.campaignId}
          tacticalMapStore={tacticalMapStore}
          demo={demo}
          role={effectiveRole}
          userId={session.user.id}
          userName={session.user.displayName}
          notes={state.notes}
          members={state.members}
          indentRect={activeIndentRect}
          presentationMode={
            isMobileUi
              ? "mobileFullscreen2d"
              : scene && activeIndentRect
                ? "projected3d"
                : "desktopFallback2d"
          }
          canAuthorMap={policy.canAuthorMap}
          canMoveOwnToken={policy.canMoveOwnToken}
          canMoveAnyToken={policy.canMoveAnyToken}
          open={mapOpen && route.kind === "home"}
          modalBlocked={Boolean(
            overlay || readerNoteId || accountOpen || edge || roomMenu,
          )}
          scene3d={isMobileUi || shellKind === "terminal2d" ? null : scene}
          onClose={() => {
            setOverlay(null);
            setMapOpen(false);
          }}
          onOpenNote={(noteId) => {
            setOverlay(null);
            const target = store.getSnapshot().notes.find((n) => n.id === noteId);
            if (target?.archivedAt) {
              setMapOpen(false);
              navigateBoard("/archive");
            }
            openReader(noteId);
            if (!mapOpen && shellKind === "counter3d" && target && !target.archivedAt) {
              scene?.focusNote?.(noteId);
            }
          }}
          onOpenDice={() => {
            setOverlay(overlay === "dice" ? null : "dice");
          }}
          onCreateNote={
            policy.canCreateNotes ? handleQuickCreateNote : undefined
          }
        />
      )}
      {archivePresence.mounted && (
        <ArchiveDrawer
          notes={state.notes}
          store={store}
          sheetStore={sheetStore}
          scene={shellKind === "terminal2d" ? null : scene}
          shellKind={shellKind}
          terminalMode={terminalMode}
          terminalPalette={resolvedSurface.tray.terminalPalette ?? null}
          noteNoun={surfaceCopy.noteNoun}
          userId={session.user.id}
          role={room.role}
          members={state.members}
          demo={demo}
          readOnly={room.status !== "active"}
          onRoll={({ notation, label }) => {
            void roll(notation, label, undefined, false, { closeOverlay: false });
          }}
          onClose={close}
          onInspect={openReader}
          indentRect={activeIndentRect}
          exiting={archivePresence.state === "exiting"}
        />
      )}
      {readerPresence.mounted && readerShown && (
        <NoteReaderOverlay
          note={readerShown}
          allNotes={state.notes}
          edges={state.edges}
          userId={session.user.id}
          role={room.role}
          activeFloorClockKey={activeFloorClock?.key ?? null}
          indentRect={activeIndentRect}
          exiting={readerPresence.state === "exiting"}
          onClose={() => setReaderNoteId(null)}
          onEdit={(openTools = false) => inspect(readerShown.id, openTools)}
          onStepClock={stepEventClock}
          onToggleClockBackdrop={toggleCardClockBackdrop}
          onRoll={(notation, label, id) => {
            setReaderNoteId(null);
            void roll(notation, label, id);
          }}
          onSelectLinkedNote={(targetId) => openReader(targetId)}
          onEditEdge={(targetEdge) => {
            setReaderNoteId(null);
            setEdge(targetEdge);
          }}
          onToggleTask={(noteId, nextBody) =>
            safe(store.patch(noteId, { body: nextBody }))
          }
          onArchiveToggle={(noteId, archive) => {
            setReaderNoteId(null);
            safe(
              store.patch(noteId, {
                archivedAt: archive ? new Date().toISOString() : null,
              }),
            );
            if (!archive && route.kind === "archive") {
              navigateBoard("/");
            }
          }}
          onDelete={(id) => {
            setReaderNoteId(null);
            if (shellKind === "counter3d" && scene?.burnNote && route.kind === "home") {
              setTimeout(() => {
                scene.burnNote(id, () => safe(store.remove(id)));
              }, 220);
            } else {
              safe(store.remove(id));
            }
          }}
        />
      )}
      {!isMobileUi && shellKind === "counter3d" && zoomPillPresence.mounted && (
        <div
          className={`tray-zoom-pill ${zoomPillPresence.state === "exiting" ? "exiting" : ""}`}
          style={
            boardIndentRect
              ? {
                  left: `${boardIndentRect.left + 26}px`,
                  bottom: `${Math.max(20, window.innerHeight - (boardIndentRect.top + boardIndentRect.height) + 20)}px`,
                }
              : undefined
          }
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label="缩小桌面"
            onClick={() => scene?.setViewZoom?.(Math.max(1, zoomLevel - 0.35))}
          >
            −
          </button>
          <span>{Math.round(zoomLevel * 100)}%</span>
          <button
            type="button"
            aria-label="放大桌面"
            onClick={() => scene?.setViewZoom?.(Math.min(2.4, zoomLevel + 0.35))}
          >
            ＋
          </button>
          <button
            type="button"
            title="恢复全景视角 (0)"
            onClick={() => scene?.resetView?.()}
          >
            归位
          </button>
        </div>
      )}
      {surfacePresence.mounted && (
        <SurfaceThemeDrawer
          campaignId={room.campaignId}
          theme={surfaceTheme}
          lighting={lighting}
          initialTab={surfaceTab}
          onTabChange={setSurfaceTab}
          indentRect={activeIndentRect}
          exiting={surfacePresence.state === "exiting"}
          role={effectiveRole}
          roomSurfaceMode={effectiveSurfaceMode}
          onChangeRoomSurfaceMode={handleChangeRoomSurfaceMode}
          onChange={(next) => {
            const nextShell = resolveSurfaceTheme(next).shellKind;
            if (
              (effectiveSurfaceMode === "terminal" && nextShell !== "terminal2d") ||
              (effectiveSurfaceMode === "physical" && nextShell === "terminal2d")
            ) {
              return;
            }
            setSurfaceTheme(next);
            saveScopedSurfaceTheme(room.campaignId, effectiveSurfaceMode, next);
          }}
          onChangeLighting={(next, immediate = false) => {
            lightingImmediateRef.current = immediate;
            setLighting(next);
            saveLighting(room.campaignId, next);
          }}
          onClose={() => setOverlay(null)}
        />
      )}
      {clockPresence.mounted && (
        <ClockDialog
          store={store}
          role={effectiveRole}
          editingLocked={isMobileUi && !policy.temporaryUnlock}
          eventClocks={floorClockItems}
          activeFloorClockKey={activeFloorClock?.key ?? null}
          canEditNoteId={(noteId) => {
            const target = state.notes.find((n) => n.id === noteId);
            return Boolean(target && bridge.current.canEdit(target));
          }}
          onStepEventClock={(noteId, capId, delta) => {
            void stepEventClock(noteId, capId, delta);
          }}
          onChangeEventClockAtmosphere={(noteId, capId, atmosphere) => {
            void updateEventClockAtmosphere(noteId, capId, atmosphere);
          }}
          onToggleEventClockBackdrop={toggleCardClockBackdrop}
          onOpenClockNote={(noteId) => {
            setOverlay(null);
            openReader(noteId);
          }}
          onClose={close}
          indentRect={activeIndentRect}
          exiting={clockPresence.state === "exiting"}
        />
      )}
      {searchPresence.mounted && (
        <ClueSearchOverlay
          notes={state.notes}
          edges={state.edges}
          userId={session.user.id}
          role={room.role}
          shellKind={shellKind}
          noteNoun={surfaceCopy.noteNoun}
          indentRect={activeIndentRect}
          exiting={searchPresence.state === "exiting"}
          onClose={() => setOverlay(null)}
          onFocusNote={(noteId) => {
            setOverlay(null);
            setFocusedNoteId(noteId);
            const target = store.getSnapshot().notes.find((n) => n.id === noteId);
            if (target?.archivedAt) {
              navigateBoard("/archive");
              openReader(noteId);
              return;
            }
            if (route.kind !== "home") navigateBoard("/");
            if (mapOpen) {
              openReader(noteId);
              return;
            }
            if (shellKind === "counter3d") {
              scene?.focusNote?.(noteId);
            }
          }}
          onOpenNote={(noteId) => {
            setOverlay(null);
            setFocusedNoteId(noteId);
            const target = store.getSnapshot().notes.find((n) => n.id === noteId);
            if (target?.archivedAt) {
              navigateBoard("/archive");
            } else if (route.kind !== "home") {
              navigateBoard("/");
            }
            openReader(noteId);
            if (!mapOpen && shellKind === "counter3d" && target && !target.archivedAt) {
              scene?.focusNote?.(noteId);
            }
          }}
        />
      )}
      {musicPresence.mounted && (
        <MusicDialog
          store={store}
          role={room.role}
          actorName={session.user.displayName}
          onClose={close}
          indentRect={activeIndentRect}
          exiting={musicPresence.state === "exiting"}
        />
      )}
      {edgePresence.mounted && edgeShown && (
        <EdgeDialog
          edge={edgeShown}
          store={store}
          role={room.role}
          shellKind={shellKind}
          edgeNoun={surfaceCopy.edgeNoun}
          onClose={close}
          indentRect={activeIndentRect}
          exiting={edgePresence.state === "exiting"}
        />
      )}
      {dicePresence.mounted && (
        <TrayOverlay
          menu="dice"
          title={
            room.role === "observer"
              ? shellKind === "terminal2d"
                ? "RNG_LOG // 投骰记录"
                : "近期投骰记录"
              : shellKind === "terminal2d"
                ? "RNG_SIM // 终端模拟骰子"
                : "投掷骰子"
          }
          onClose={() => setOverlay(null)}
          indentRect={activeIndentRect}
          exiting={dicePresence.state === "exiting"}
          overMap={mapOpen && effectiveSurfaceMode === "physical"}
        >
          {policy.canRollDice ? (
            <>
              <div className="dice-preset-grid">
                {DICE_PRESETS.map((notation) => (
                  <button
                    key={notation}
                    type="button"
                    className="tray-chip"
                    onClick={() => {
                      setFormula(notation);
                      if (isMobileUi && !rolling) {
                        void roll(notation, diceLabel.trim());
                      }
                    }}
                    aria-pressed={formula === notation}
                  >
                    {notation}
                  </button>
                ))}
              </div>
              <DiceFormulaExamples notation={formula} onSelect={setFormula} />
              <form
                className="tray-overlay-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void roll(formula, diceLabel.trim());
                }}
              >
                <label className="tray-form-field">
                  <span>骰子公式</span>
                  <input
                    value={formula}
                    onChange={(e) => setFormula(e.target.value)}
                    placeholder="例如 1d20、2d20kl1、4d6kh3+2"
                    required
                    maxLength={160}
                  />
                </label>
                <label className="tray-form-field">
                  <span>检定原因（可选）</span>
                  <input
                    value={diceLabel}
                    onChange={(e) => setDiceLabel(e.target.value)}
                    placeholder={
                      shellKind === "terminal2d"
                        ? "例如 侦查、理智检定、伤害（也可在下方 DOS 敲 r 1d20）"
                        : "例如 侦查、理智检定、伤害"
                    }
                    maxLength={48}
                  />
                </label>
                {shellKind === "counter3d" && (
                  <div className="tray-form-field">
                    <span>材质</span>
                    <div className="dice-material-pills">
                      {DICE_MATERIALS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="tray-chip"
                          aria-pressed={material === item.id}
                          onClick={() => setMaterial(item.id)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {error && (
                  <p className="tray-inline-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="tray-overlay-footer">
                  {shellKind === "counter3d" && diceDocked && (
                    <button
                      type="button"
                      className="tray-ghost-btn"
                      onClick={() => {
                        scene?.dice?.clear(false);
                        setDiceDocked(false);
                        setHoveredDice(null);
                      }}
                    >
                      清空桌面骰子
                    </button>
                  )}
                  <button
                    type="submit"
                    className="tray-primary-btn"
                    disabled={rolling}
                  >
                    {rolling
                      ? shellKind === "terminal2d"
                        ? "采样中…"
                        : "投掷中…"
                      : shellKind === "terminal2d"
                        ? "执行模拟投掷"
                        : "投掷"}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <p className="dice-history-readonly">
              当前为观察者视图，可查看本次会话的房间投骰结果。
            </p>
          )}
          <section className="dice-history-section" aria-label="本次会话投骰记录">
            <div className="dice-history-head">
              <strong>本次会话记录</strong>
              <span>{rollHistory.length} 条</span>
            </div>
            {rollHistory.length > 0 && (
              <input
                className="dice-history-filter"
                type="search"
                value={diceHistoryQuery}
                onChange={(e) => setDiceHistoryQuery(e.target.value)}
                placeholder="筛选操作者、原因或公式…"
                aria-label="筛选投骰记录"
              />
            )}
            {filteredRollHistory.length === 0 ? (
              <p className="dice-history-empty">
                {rollHistory.length === 0
                  ? "本次会话尚无投骰记录。"
                  : "没有匹配的投骰记录。"}
              </p>
            ) : (
              <ul className="dice-history-list">
                {filteredRollHistory.map((item) => (
                  <li key={item.id} className="dice-history-item">
                    <div className="dice-history-main">
                      <div className="dice-history-meta">
                        <span className="dice-history-actor">
                          {item.actor_name || "成员"}
                        </span>
                        <span className="dice-history-label">
                          {item.label || "常规检定"}
                        </span>
                      </div>
                      <div className="dice-history-detail">
                        <code>{item.notation}</code>
                        {item.result && (
                          <>
                            <span className="dice-history-output">
                              {item.result.output}
                            </span>
                            <strong className="dice-history-total">
                              = {item.result.total}
                            </strong>
                          </>
                        )}
                      </div>
                    </div>
                    {room.role !== "observer" && item.result && (
                      <div className="dice-history-actions">
                        <button
                          type="button"
                          className="tray-chip"
                          disabled={rolling}
                          onClick={() => void roll(item.notation, item.label || "")}
                        >
                          重投
                        </button>
                        {policy.canCreateNotes && (
                          <button
                            type="button"
                            className="tray-chip dice-save-note-btn"
                            disabled={savingRollNote}
                            onClick={() => void saveRollAsPolaroid(item)}
                          >
                            贴成{surfaceCopy.noteNoun}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TrayOverlay>
      )}
      {resultPresence.mounted && resultShown?.result && shellKind === "counter3d" && (
        <div
          className={`dice-result${mapOpen ? " over-map" : ""}${resultPresence.state === "exiting" ? " exiting" : ""}`}
          role="status"
          style={
            activeIndentRect
              ? {
                  left: `${activeIndentRect.left + Math.round(activeIndentRect.width * 0.5)}px`,
                  bottom: `${Math.max(20, window.innerHeight - (activeIndentRect.top + activeIndentRect.height) + (mapOpen ? 62 : 18))}px`,
                }
              : undefined
          }
        >
          <span className="dice-result-readout">
            {resultShown.label && `${resultShown.label} · `}
            {resultShown.notation} = <strong>{resultShown.result.total}</strong>
          </span>
          <i className="dice-result-sep" aria-hidden="true" />
          {policy.canCreateNotes && (
            <button
              type="button"
              className="dice-save-note-btn"
              disabled={savingRollNote}
              onClick={() => void saveRollAsPolaroid(resultShown)}
            >
              {savingRollNote ? "拍摄中…" : "贴成便签"}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setResult(null);
              scene?.dice.tidyToCorner();
            }}
          >
            归拢
          </button>
        </div>
      )}
      {shellKind === "terminal2d" &&
        isArchiveView &&
        archiveDiceActive &&
        result?.result && (
          <div
            className="term-ascii-dice-archive-stage"
            style={
              activeIndentRect
                ? {
                    left: `${activeIndentRect.left}px`,
                    top: `${activeIndentRect.top}px`,
                    width: `${activeIndentRect.width}px`,
                    height: `${activeIndentRect.height}px`,
                    right: "auto",
                    bottom: "auto",
                  }
                : undefined
            }
          >
            <TerminalAsciiDiceLayer
              roll={result}
              canSave={room.role !== "observer"}
              saving={savingRollNote}
              interactive={!activeModal}
              hidden={Boolean(activeModal)}
              onReroll={(notation, label) => {
                void roll(notation, label, undefined, false, {
                  closeOverlay: false,
                });
              }}
              onSaveNote={(record) => void saveRollAsPolaroid(record)}
              onClear={() => {
                setResult(null);
                setArchiveDiceActive(false);
              }}
            />
          </div>
        )}
      {archivePhysicalDicePresence.mounted && archivePhysicalDiceShown?.result && (
        <ArchivePhysicalDiceBar
          roll={archivePhysicalDiceShown}
          canSave={room.role !== "observer"}
          saving={savingRollNote}
          rolling={rolling}
          indentRect={activeIndentRect}
          exiting={archivePhysicalDicePresence.state === "exiting"}
          onReroll={(notation, label) => {
            void roll(notation, label, undefined, false, { closeOverlay: false });
          }}
          onSaveNote={(record) => void saveRollAsPolaroid(record)}
          onClose={() => {
            setResult(null);
            setArchiveDiceActive(false);
          }}
        />
      )}
    </>
  );
}
