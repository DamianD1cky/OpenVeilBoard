import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type {
  ActiveCampaignAccess,
  AppSession,
} from "../access/domain/types";
import type { CampaignClockConfig } from "../campaign/domain/campaignClock";
import type { DiceRoll } from "../dice/types";
import type { Member, Note, NoteEdge } from "../../domain/types";
import { CadMapWindow } from "../terminal-blueprint/CadMapWindow";
import type { BlueprintViewport } from "../terminal-blueprint/blueprintRenderer";
import type { BlueprintStore } from "../terminal-blueprint/blueprintStore";
import { visibleEdges } from "../../domain/geometry.js";
import { canReadNote } from "../../domain/capabilityRegistry";
import { parseEdgeLabel } from "../../domain/edgeRelations";
import type { BoardCallbacks } from "../../ui/FallbackBoard2D";
import type { IndentRect } from "../../ui/PaperDialog";
import { useClockText } from "../../ui/useClockText";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "../../ui/dismissStack";
import { useViewportStage } from "../../ui/ViewportStageProvider";
import type { InteractionPolicy } from "../../domain/interactionPolicy";
import {
  PinchZoomTracker,
  computeAnchoredViewportTransform,
} from "../../lib/input/pinchZoomTracker";
import { TerminalAsciiDiceLayer } from "./TerminalAsciiDiceLayer";
import {
  CALM_SCREEN_FX,
  TerminalClockBackdrop,
  TerminalClockInterruptModal,
  type TerminalInterruptPayload,
  type TerminalScreenGlitchState,
} from "./TerminalClockBackdrop";
import {
  formatClockTransitionLog,
  resolveClockSeverity,
} from "./terminalClockFx";
import {
  completeDosInput,
  executeDosCommand,
  formatDosFilename,
  noteStyleExt,
  nowStamp,
  renderAsciiBar,
  sortDesktopNotes,
  type DosCommandContext,
  type DosLogEntry,
  type DosLogTone,
  type DosWriteOutcome,
} from "./dosCommands";
import {
  formatChatBadge,
  formatChatPromptLabel,
  formatTerminalChatLine,
  parseTerminalChatInput,
  type TerminalChatMessage,
  type TerminalInputMode,
} from "./terminalChat";

const FRAME_BEZEL_TEXTURES: Record<string, string> = {
  blue_metal_plate: "/textures/surfaces/blue_metal_plate/diff-1k.webp",
  rusty_metal_04: "/textures/surfaces/rusty_metal_04/diff-1k.webp",
  corrugated_iron: "/textures/surfaces/corrugated_iron/diff-1k.webp",
  brushed_metal: "/textures/surfaces/brushed_metal/diff-1k.webp",
  dark_steel: "/textures/surfaces/dark_steel/diff-1k.webp",
  black_granite: "/textures/surfaces/black_granite/diff-1k.webp",
  wood_walnut: "/textures/surfaces/wood_walnut/diff-1k.webp",
};

export interface ActiveFloorClockInfo {
  key: string;
  noteId: string;
  capId: string;
  noteTitle: string;
  name: string;
  segments: number;
  value: number;
  consequence: string;
  primary: boolean;
  glitch?: boolean;
  atmosphere?: string;
}

interface TerminalDesktopProps {
  room: ActiveCampaignAccess;
  session: AppSession;
  demo: boolean;
  notes: Note[];
  edges: NoteEdge[];
  clock: CampaignClockConfig;
  lastRoll: DiceRoll | null;
  recentRolls: DiceRoll[];
  chatMessages?: TerminalChatMessage[];
  activeDiceRoll: DiceRoll | null;
  diceOverlayHidden?: boolean;
  savingRollNote: boolean;
  musicPlaying: boolean;
  musicMuted: boolean;
  frameId: string;
  terminalMode: "green" | "amber" | "ice";
  indentRect: IndentRect | null;
  activeOverlay: "clock" | "music" | "dice" | "surface" | "search" | null;
  roomMenuOpen: boolean;
  accountOpen: boolean;
  activeModal: boolean;
  cadMapOpen?: boolean;
  blueprintStore?: BlueprintStore;
  members?: Member[];
  blueprintViewportRef?: MutableRefObject<BlueprintViewport | null>;
  onCloseMap?: () => void;
  linkStart: string | null;
  quickEdgeId: string | null;
  focusedNoteId?: string | null;
  activeFloorClock: ActiveFloorClockInfo | null;
  floorClocks?: ActiveFloorClockInfo[];
  floorClockCount?: number;
  callbacks: BoardCallbacks;
  onViewportRect: (rect: IndentRect | null) => void;
  onMenuAction: (id: string) => void;
  onQuickCreateNote: (title: string, body: string) => Promise<Note | null>;
  onDosRoll: (notation: string, label: string) => Promise<DiceRoll | null>;
  onDosLink: (
    fromId: string,
    toId: string,
    label?: string,
  ) => Promise<DosWriteOutcome | boolean>;
  onDosUnlink: (
    fromId: string,
    toId: string,
  ) => Promise<DosWriteOutcome | boolean>;
  onDosArchive: (
    id: string,
    archive: boolean,
  ) => Promise<DosWriteOutcome | boolean>;
  onDosDelete: (id: string) => Promise<DosWriteOutcome | boolean>;
  onSwitchTerminalPreset: (mode: "green" | "amber" | "ice") => void;
  onExitTerminal: () => void;
  onOpenOverlay: (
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
  ) => void;
  onEditNote: (id: string) => void;
  onStepClock: (
    noteId: string,
    capId: string,
    delta: number,
  ) => Promise<DosWriteOutcome | boolean | void> | void;
  onToggleClockBackdrop?: (noteId: string, capId?: string) => void;
  onSaveRollNote: (roll: DiceRoll) => void;
  onClearDiceRoll: () => void;
  onSendTerminalChat?: (
    text: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  policy?: InteractionPolicy;
  onToggleTemporaryUnlock?: () => void;
  onSwitchRoom?: () => void;
}

function stripMarkdownPreview(raw: string): string {
  return String(raw || "")
    .replace(/```[\s\S]*?```/g, "[CODE]")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "[IMG]")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>*\-\s]+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function TerminalDesktop({
  room,
  session,
  demo,
  notes,
  edges,
  clock,
  lastRoll,
  recentRolls,
  chatMessages = [],
  activeDiceRoll,
  diceOverlayHidden = false,
  savingRollNote,
  musicPlaying,
  musicMuted,
  frameId,
  terminalMode,
  indentRect,
  activeOverlay,
  roomMenuOpen,
  accountOpen,
  activeModal,
  cadMapOpen = false,
  blueprintStore,
  members = [],
  blueprintViewportRef,
  onCloseMap,
  linkStart,
  quickEdgeId,
  focusedNoteId = null,
  activeFloorClock,
  floorClocks = [],
  floorClockCount = 0,
  callbacks,
  onViewportRect,
  onMenuAction,
  onQuickCreateNote,
  onDosRoll,
  onDosLink,
  onDosUnlink,
  onDosArchive,
  onDosDelete,
  onSwitchTerminalPreset,
  onExitTerminal,
  onOpenOverlay,
  onEditNote,
  onStepClock,
  onToggleClockBackdrop,
  onSaveRollNote,
  onClearDiceRoll,
  onSendTerminalChat,
  policy,
  onToggleTemporaryUnlock,
  onSwitchRoom,
}: TerminalDesktopProps) {
  const { isMobileUi, switchUiMode } = useViewportStage();
  const clockLabel = useClockText(clock);
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const archiveRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);
  const cardElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const [cardHeights, setCardHeights] = useState<Record<string, number>>({});

  const [consoleExpanded, setConsoleExpanded] = useState(false);
  const [mobileConsoleState, setMobileConsoleState] = useState<
    "collapsed" | "comms-open" | "dos-open"
  >("collapsed");
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [clockMenuOpen, setClockMenuOpen] = useState(false);
  const [consoleFocused, setConsoleFocused] = useState(false);
  const hasDismissStack = useHasDismissStackProvider();
  const [screenFx, setScreenFx] =
    useState<TerminalScreenGlitchState>(CALM_SCREEN_FX);
  const [interruptAlert, setInterruptAlert] =
    useState<TerminalInterruptPayload | null>(null);
  const dismissInterruptRef = useRef<() => void>(() => {});
  const [commandInput, setCommandInput] = useState("");
  const [inputMode, setInputMode] = useState<TerminalInputMode>("cmd");
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyCursor, setHistoryCursor] = useState(-1);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;
  const mobileConsoleStateRef = useRef(mobileConsoleState);
  mobileConsoleStateRef.current = mobileConsoleState;
  const isMobileUiRef = useRef(isMobileUi);
  isMobileUiRef.current = isMobileUi;
  const [moving, setMoving] = useState<{ id: string; x: number; y: number } | null>(null);
  const [overArchive, setOverArchive] = useState(false);
  const [linkCursor, setLinkCursor] = useState<{ x: number; y: number } | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 640 });
  const clockMenuRef = useRef<HTMLDivElement>(null);
  const [diceBarDockEl, setDiceBarDockEl] = useState<HTMLDivElement | null>(null);

  const canDragNotes = policy ? policy.canDragNotes : room.role !== "observer";
  const canCreateNotes = policy ? policy.canCreateNotes : room.role !== "observer";
  const canLinkRedString = policy
    ? policy.canLinkRedString
    : room.role !== "observer";
  const canRunDosWrite = policy ? policy.canRunDosWrite : room.role === "gm";
  const canToggleUnlock = Boolean(
    isMobileUi &&
      policy &&
      policy.effectiveRole !== "observer" &&
      onToggleTemporaryUnlock,
  );

  useEffect(() => {
    if (!canRunDosWrite && mobileConsoleState === "dos-open") {
      setMobileConsoleState("comms-open");
      setInputMode("chat");
    }
  }, [canRunDosWrite, mobileConsoleState]);

  useEffect(() => {
    if (mobileConsoleState !== "collapsed") {
      setUnreadChatCount(0);
    }
  }, [mobileConsoleState]);

  useEffect(() => {
    if (cadMapOpen) {
      setMobileMoreOpen(false);
    }
  }, [cadMapOpen]);

  const logCounter = useRef(0);
  const makeEntry = useCallback(
    (
      tone: DosLogTone,
      text: string,
      opts?: { badge?: string; ts?: string; id?: string },
    ): DosLogEntry => ({
      id: opts?.id ?? `log-${++logCounter.current}`,
      ts: opts?.ts ?? nowStamp(),
      tone,
      text,
      ...(opts?.badge ? { badge: opts.badge } : {}),
    }),
    [],
  );

  const [logs, setLogs] = useState<DosLogEntry[]>(() => [
    makeEntry(
      "ok",
      `VEIL-OS v2.4 // TERMINAL SUBSYSTEM ONLINE (${terminalMode.toUpperCase()})`,
    ),
    makeEntry(
      "sys",
      `MOUNTED ROOM "${room.name}" · OPERATOR ${session.user.displayName} [${room.role.toUpperCase()}]`,
    ),
    makeEntry(
      "dim",
      `READY. 输入 help 查看命令，或直接输入中文/点击左侧提示符切至房间频道发言（GM/PL 自动区分前缀）`,
    ),
  ]);

  const pushLogs = useCallback(
    (
      entries: Array<{
        tone: DosLogTone;
        text: string;
        badge?: string;
        ts?: string;
        id?: string;
      }>,
    ) => {
      if (!entries.length) return;
      setLogs((prev) => [
        ...prev.slice(-110),
        ...entries.map((e) =>
          makeEntry(e.tone, e.text, { badge: e.badge, ts: e.ts, id: e.id }),
        ),
      ]);
    },
    [makeEntry],
  );

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ block: "end" });
  }, [logs, consoleExpanded]);

  const seenRollId = useRef<string | null>(lastRoll?.id ?? null);
  const suppressNextRollSyncRef = useRef(false);
  useEffect(() => {
    if (!lastRoll?.result || lastRoll.id === seenRollId.current) return;
    seenRollId.current = lastRoll.id;
    if (suppressNextRollSyncRef.current) {
      suppressNextRollSyncRef.current = false;
      return;
    }
    pushLogs([
      {
        tone: "dice",
        text: `ROLL_SYNC >> ${lastRoll.label ? `[${lastRoll.label}] ` : ""}${lastRoll.notation} => ${lastRoll.result.output} = ** ${lastRoll.result.total} **`,
      },
    ]);
  }, [lastRoll, pushLogs]);

  const seenChatIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!chatMessages.length) {
      return;
    }
    const incoming = chatMessages.filter(
      (item) => !seenChatIdsRef.current.has(item.id),
    );
    if (!incoming.length) {
      return;
    }
    for (const item of incoming) {
      seenChatIdsRef.current.add(item.id);
    }
    if (isMobileUiRef.current && mobileConsoleStateRef.current === "collapsed") {
      setUnreadChatCount((prev) => prev + incoming.length);
    }
    const entries = incoming.map((item) => {
      const formatted = formatTerminalChatLine(item);
      return makeEntry(formatted.tone, formatted.text, {
        badge: formatted.badge,
        ts: item.ts,
        id: `chat-${item.id}`,
      });
    });
    setLogs((prev) => [...prev.slice(-110), ...entries]);
  }, [chatMessages, makeEntry]);

  const seenClockValuesRef = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    if (!seenClockValuesRef.current) {
      const initial = new Map<string, number>();
      for (const item of floorClocks) {
        initial.set(item.key, item.value);
      }
      seenClockValuesRef.current = initial;
      return;
    }
    const prevMap = seenClockValuesRef.current;
    const nextMap = new Map<string, number>();
    const alerts: Array<{
      tone: DosLogTone;
      badge?: string;
      text: string;
    }> = [];
    for (const item of floorClocks) {
      nextMap.set(item.key, item.value);
      const prevVal = prevMap.get(item.key);
      if (typeof prevVal === "number" && prevVal !== item.value) {
        alerts.push(formatClockTransitionLog(item, prevVal));
      }
    }
    seenClockValuesRef.current = nextMap;
    if (alerts.length) {
      pushLogs(alerts);
    }
  }, [floorClocks, pushLogs]);

  useDismissStackEntry(
    "terminal-clock-menu",
    500,
    hasDismissStack && clockMenuOpen,
    () => setClockMenuOpen(false),
  );

  useDismissStackEntry(
    "terminal-dos-console",
    500,
    hasDismissStack && consoleFocused,
    () => {
      setCommandInput("");
      inputRef.current?.blur();
      setConsoleFocused(false);
    },
  );

  useDismissStackEntry(
    "terminal-mobile-more",
    510,
    hasDismissStack && mobileMoreOpen,
    () => setMobileMoreOpen(false),
  );

  useDismissStackEntry(
    "terminal-mobile-console",
    490,
    hasDismissStack && isMobileUi && mobileConsoleState !== "collapsed",
    () => setMobileConsoleState("collapsed"),
  );

  useEffect(() => {
    if (!clockMenuOpen) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (clockMenuRef.current && target && !clockMenuRef.current.contains(target)) {
        setClockMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !hasDismissStack) setClockMenuOpen(false);
    };
    window.addEventListener("pointerdown", onOutside);
    window.addEventListener("keydown", onEsc);
    return () => {
      window.removeEventListener("pointerdown", onOutside);
      window.removeEventListener("keydown", onEsc);
    };
  }, [clockMenuOpen, hasDismissStack]);

  // Measure the CRT OS desktop viewport so every overlay (Reader, Inspector, Surface, Clock, Music, Edge, Map)
  // opens cleanly inside the monitor screen between the menubar and DOS console.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const emit = () => {
      const r = el.getBoundingClientRect();
      setViewportSize({
        width: Math.max(320, Math.round(r.width)),
        height: Math.max(240, Math.round(r.height)),
      });
      const wellEl = archiveRef.current?.getBoundingClientRect();
      onViewportRect({
        left: Math.round(r.left),
        top: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
        radius: 2,
        well: wellEl
          ? {
              left: Math.round(wellEl.left),
              top: Math.round(wellEl.top),
              width: Math.round(wellEl.width),
              height: Math.round(wellEl.height),
            }
          : null,
      });
    };
    emit();
    const ro = new ResizeObserver(emit);
    ro.observe(el);
    window.addEventListener("resize", emit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", emit);
      onViewportRect(null);
    };
  }, [onViewportRect, consoleExpanded]);

  // Global `/` or `` ` `` shortcut focuses the DOS command input when idle.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isMobileUi || activeModal || cadMapOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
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
      if (e.key === "/" || e.key === "`") {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === "0" && (zoom !== 1 || pan.x !== 0 || pan.y !== 0)) {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMobileUi, activeModal, cadMapOpen, zoom, pan]);

  const activeNotes = useMemo(() => sortDesktopNotes(notes), [notes]);
  const activeFloorClockNote = useMemo(
    () =>
      activeFloorClock
        ? (activeNotes.find((n) => n.id === activeFloorClock.noteId) ?? null)
        : null,
    [activeFloorClock, activeNotes],
  );
  const canEditFloorClock = Boolean(
    activeFloorClockNote && callbacks.canEdit(activeFloorClockNote),
  );
  const activeClockFx = useMemo(
    () => resolveClockSeverity(activeFloorClock),
    [activeFloorClock],
  );
  const archivedCount = useMemo(
    () => notes.filter((n) => Boolean(n.archivedAt)).length,
    [notes],
  );
  const shownEdges = useMemo(
    () => visibleEdges(notes, edges) as NoteEdge[],
    [notes, edges],
  );
  const noteIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    activeNotes.forEach((n, i) => map.set(n.id, i + 1));
    return map;
  }, [activeNotes]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const next: Record<string, number> = {};
      let changed = false;
      for (const note of activeNotes) {
        const el = cardElsRef.current.get(note.id);
        if (!el) continue;
        const h = Math.round(el.offsetHeight);
        next[note.id] = h;
        if (cardHeights[note.id] !== h) changed = true;
      }
      if (changed) setCardHeights(next);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeNotes, collapsedIds, viewportSize, cardHeights]);

  const dragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
    shift: boolean;
  } | null>(null);

  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
    tapNoteId?: string;
  } | null>(null);

  const pinchTrackerRef = useRef<PinchZoomTracker | null>(null);
  if (!pinchTrackerRef.current) {
    pinchTrackerRef.current = new PinchZoomTracker({
      onPinchStart: () => {
        dragRef.current = null;
        panDragRef.current = null;
        setMoving(null);
        setOverArchive(false);
        setLinkCursor(null);
      },
    });
  }

  const getCenteredViewportCoords = (clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left - rect.width * 0.5,
      y: clientY - rect.top - rect.height * 0.5,
    };
  };

  const clampPan = (nextX: number, nextY: number, scale: number) => {
    const factor = isMobileUi
      ? Math.max(0.28, (scale - 1) * 0.5 + 0.18)
      : Math.max(0, (scale - 1) * 0.5);
    const maxPanX = viewportSize.width * factor;
    const maxPanY = viewportSize.height * factor;
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, nextX)),
      y: Math.max(-maxPanY, Math.min(maxPanY, nextY)),
    };
  };

  const cancelActivePointerInteractions = (pointerId?: number) => {
    if (typeof pointerId === "number") {
      pinchTrackerRef.current?.onPointerCancel(pointerId);
    } else {
      pinchTrackerRef.current?.reset();
    }
    dragRef.current = null;
    panDragRef.current = null;
    setMoving(null);
    setOverArchive(false);
    setLinkCursor(null);
  };

  const isOverArchiveEl = (clientX: number, clientY: number) => {
    const r = archiveRef.current?.getBoundingClientRect();
    return Boolean(
      r &&
        clientX >= r.left &&
        clientX <= r.right &&
        clientY >= r.top &&
        clientY <= r.bottom,
    );
  };

  const getNoteCoord = useCallback(
    (note: Note) => {
      const p = moving?.id === note.id ? moving : note;
      return {
        x: Math.max(-0.46, Math.min(0.46, p.x)),
        y: Math.max(-0.44, Math.min(0.44, p.y)),
      };
    },
    [moving],
  );

  const getPortSvgCoords = useCallback(
    (note: Note) => {
      const p = getNoteCoord(note);
      const px = (p.x + 0.5) * viewportSize.width;
      const collapsed = Boolean(collapsedIds[note.id]);
      const measured = cardHeights[note.id];
      const cardH =
        measured && measured > 24
          ? measured
          : collapsed
            ? 52
            : note.cardStyle === "polaroid"
              ? 196
              : 136;
      const py = (p.y + 0.5) * viewportSize.height - cardH / 2 + 12;
      return { x: px, y: py };
    },
    [getNoteCoord, viewportSize, collapsedIds, cardHeights],
  );

  const handleCardPointerDown = (e: ReactPointerEvent, note: Note) => {
    if (activeModal || e.button !== 0) return;
    if (
      (e.target as HTMLElement)?.closest(
        "button, input, a, .term-file-clock-btn, .term-file-dice-btn",
      )
    ) {
      return;
    }
    const pt = getCenteredViewportCoords(e.clientX, e.clientY);
    const pinch = pinchTrackerRef.current!.onPointerDown(
      e.pointerId,
      pt.x,
      pt.y,
    );
    if (pinch.ignored || pinch.active) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    callbacks.onPointerDown();
    if (!canDragNotes) {
      panDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origPanX: panRef.current.x,
        origPanY: panRef.current.y,
        moved: false,
        tapNoteId: note.id,
      };
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {}
      return;
    }
    const coord = getNoteCoord(note);
    dragRef.current = {
      id: note.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: coord.x,
      origY: coord.y,
      moved: false,
      shift: e.shiftKey && canLinkRedString,
    };
    if (e.shiftKey && canLinkRedString && (callbacks.canLink?.() ?? true)) {
      callbacks.onLinkStart(note.id);
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleCardPointerMove = (e: ReactPointerEvent, note: Note) => {
    const tracker = pinchTrackerRef.current!;
    if (tracker.hasPointer(e.pointerId)) {
      const pt = getCenteredViewportCoords(e.clientX, e.clientY);
      const pinchMove = tracker.onPointerMove(e.pointerId, pt.x, pt.y);
      if (pinchMove) {
        const next = computeAnchoredViewportTransform(
          { scale: zoomRef.current, panX: panRef.current.x, panY: panRef.current.y },
          pinchMove,
          { minScale: 0.7, maxScale: 2.5 },
        );
        const clamped = clampPan(next.panX, next.panY, next.scale);
        setZoom(Number(next.scale.toFixed(3)));
        setPan(clamped);
        return;
      }
      if (tracker.isPinching()) return;
    }
    if (!canDragNotes && panDragRef.current?.tapNoteId === note.id) {
      const p = panDragRef.current;
      p.moved ||= Math.hypot(e.clientX - p.startX, e.clientY - p.startY) >= 8;
      if (!p.moved) return;
      setPan(
        clampPan(
          p.origPanX + (e.clientX - p.startX),
          p.origPanY + (e.clientY - p.startY),
          zoomRef.current,
        ),
      );
      return;
    }
    const d = dragRef.current;
    if (!d || d.id !== note.id || activeModal) return;
    d.moved ||= Math.hypot(e.clientX - d.startX, e.clientY - d.startY) >= 5;
    if (!d.moved) return;
    if (d.shift) {
      const world = worldRef.current?.getBoundingClientRect();
      if (world) {
        setLinkCursor({
          x: (e.clientX - world.left) / zoom,
          y: (e.clientY - world.top) / zoom,
        });
      }
      return;
    }
    if (!callbacks.canEdit(note)) return;
    const dx = (e.clientX - d.startX) / (viewportSize.width * zoom);
    const dy = (e.clientY - d.startY) / (viewportSize.height * zoom);
    setOverArchive(isOverArchiveEl(e.clientX, e.clientY));
    setMoving({
      id: note.id,
      x: Math.max(-0.46, Math.min(0.46, d.origX + dx)),
      y: Math.max(-0.44, Math.min(0.44, d.origY + dy)),
    });
  };

  const handleCardPointerUp = (e: ReactPointerEvent, note: Note) => {
    const pinchResult = pinchTrackerRef.current!.onPointerUp(e.pointerId);
    if (pinchResult.ended || pinchTrackerRef.current!.isPinching()) {
      dragRef.current = null;
      panDragRef.current = null;
      setMoving(null);
      setOverArchive(false);
      setLinkCursor(null);
      return;
    }
    if (!canDragNotes && panDragRef.current?.tapNoteId === note.id) {
      const p = panDragRef.current;
      panDragRef.current = null;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
      if (!p.moved) {
        const readable = canReadNote(note, session.user.id, room.role);
        callbacks.onSelect(note.id);
        pushLogs([
          {
            tone: readable ? "sys" : "warn",
            text: readable
              ? `OPEN // ${formatDosFilename(note, noteIndexMap.get(note.id) ?? 1)} ("${note.title}")`
              : `LOCKED // 机密档案 :: CLEARANCE REQUIRED`,
          },
        ]);
      }
      return;
    }
    const d = dragRef.current;
    if (!d || d.id !== note.id) return;
    dragRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture already released
    }
    setLinkCursor(null);
    if (d.shift && d.moved) {
      const target = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find(
          (el) =>
            el instanceof HTMLElement &&
            el.dataset.noteId &&
            el.dataset.noteId !== d.id,
        ) as HTMLElement | undefined;
      callbacks.onLinkEnd(target?.dataset.noteId ?? null);
      if (target?.dataset.noteId) {
        pushLogs([
          {
            tone: "ok",
            text: `LINK // [${note.title}] -> TARGET :: OK`,
          },
        ]);
      }
    } else if (d.moved && moving && moving.id === note.id) {
      if (isOverArchiveEl(e.clientX, e.clientY)) {
        const readable = canReadNote(note, session.user.id, room.role);
        const label = readable ? note.title || "(无标题)" : "机密档案";
        const linkedCount = edges.filter(
          (edge) => edge.fromNoteId === note.id || edge.toNoteId === note.id,
        ).length;
        void onDosArchive(note.id, true).then((outcome) => {
          const ok = typeof outcome === "boolean" ? outcome : outcome.ok;
          if (ok) {
            pushLogs([
              {
                tone: "ok",
                text: `ARCHIVE // "${label}" -> ARCHIVE.DIR :: SAVED${linkedCount ? `（已清除 ${linkedCount} 条旧连线）` : ""}`,
              },
            ]);
          } else {
            const errMsg = typeof outcome === "boolean" ? "请重试" : outcome.error || "请重试";
            pushLogs([
              { tone: "error", text: `ERR // 归档「${label}」失败：${errMsg}` },
            ]);
          }
        });
      } else {
        callbacks.onMove(note.id, { x: moving.x, y: moving.y });
      }
    } else if (!d.moved) {
      if (linkStart) {
        if (linkStart === note.id) {
          callbacks.onLinkEnd(null);
        } else {
          callbacks.onLinkEnd(note.id);
          const readable = canReadNote(note, session.user.id, room.role);
          pushLogs([
            {
              tone: "sys",
              text: `LINK // SUBMITTING -> "${readable ? note.title : "机密档案"}"…`,
            },
          ]);
        }
      } else {
        const readable = canReadNote(note, session.user.id, room.role);
        callbacks.onSelect(note.id);
        pushLogs([
          {
            tone: readable ? "sys" : "warn",
            text: readable
              ? `OPEN // ${formatDosFilename(note, noteIndexMap.get(note.id) ?? 1)} ("${note.title}")`
              : `LOCKED // 机密档案 :: CLEARANCE REQUIRED`,
          },
        ]);
      }
    }
    setMoving(null);
    setOverArchive(false);
  };

  const handleCardPointerCancel = (e: ReactPointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    cancelActivePointerInteractions(e.pointerId);
  };

  const handleViewportPointerDown = (e: ReactPointerEvent) => {
    if (activeModal || cadMapOpen || e.button !== 0) return;
    const pt = getCenteredViewportCoords(e.clientX, e.clientY);
    const pinch = pinchTrackerRef.current!.onPointerDown(
      e.pointerId,
      pt.x,
      pt.y,
    );
    if (pinch.ignored || pinch.active) {
      return;
    }
    if (linkStart) {
      callbacks.onBlank();
      return;
    }
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: panRef.current.x,
      origPanY: panRef.current.y,
      moved: false,
    };
  };

  const handleViewportPointerMove = (e: ReactPointerEvent) => {
    const tracker = pinchTrackerRef.current!;
    if (tracker.hasPointer(e.pointerId)) {
      const pt = getCenteredViewportCoords(e.clientX, e.clientY);
      const pinchMove = tracker.onPointerMove(e.pointerId, pt.x, pt.y);
      if (pinchMove) {
        const next = computeAnchoredViewportTransform(
          { scale: zoomRef.current, panX: panRef.current.x, panY: panRef.current.y },
          pinchMove,
          { minScale: 0.7, maxScale: 2.5 },
        );
        const clamped = clampPan(next.panX, next.panY, next.scale);
        setZoom(Number(next.scale.toFixed(3)));
        setPan(clamped);
        return;
      }
      if (tracker.isPinching()) return;
    }
    if (linkStart) {
      const world = worldRef.current?.getBoundingClientRect();
      if (world) {
        setLinkCursor({
          x: (e.clientX - world.left) / zoom,
          y: (e.clientY - world.top) / zoom,
        });
      }
    }
    const p = panDragRef.current;
    if (!p) return;
    p.moved ||= Math.hypot(e.clientX - p.startX, e.clientY - p.startY) >= 4;
    if (!p.moved) return;
    if (!isMobileUi && zoom <= 1.01) return;
    setPan(
      clampPan(
        p.origPanX + (e.clientX - p.startX),
        p.origPanY + (e.clientY - p.startY),
        zoomRef.current,
      ),
    );
  };

  const handleViewportPointerUp = (e: ReactPointerEvent) => {
    const pinchResult = pinchTrackerRef.current!.onPointerUp(e.pointerId);
    if (pinchResult.ended || pinchTrackerRef.current!.isPinching()) {
      panDragRef.current = null;
      return;
    }
    const p = panDragRef.current;
    panDragRef.current = null;
    if (p && !p.moved) {
      callbacks.onBlank();
    }
  };

  const handleViewportPointerCancel = (e: ReactPointerEvent) => {
    cancelActivePointerInteractions(e.pointerId);
  };

  const handleWheel = (e: ReactWheelEvent) => {
    if (activeModal || cadMapOpen) return;
    if ((e.target as HTMLElement)?.closest(".term-os-console")) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setZoom((prev) => {
      const next = Math.max(0.8, Math.min(2.2, Number((prev * factor).toFixed(3))));
      if (next <= 1.01) {
        setPan({ x: 0, y: 0 });
      }
      return next;
    });
  };

  const autocompleteHint = useMemo(() => {
    if (inputMode === "chat") {
      if (!commandInput.startsWith("/")) return null;
      const inner = completeDosInput(commandInput.slice(1), notes, {
        userId: session.user.id,
        role: room.role,
      });
      return inner ? `/${inner}` : null;
    }
    return completeDosInput(commandInput, notes, {
      userId: session.user.id,
      role: room.role,
    });
  }, [commandInput, inputMode, notes, session.user.id, room.role]);

  const toggleInputMode = useCallback(
    (nextMode?: TerminalInputMode, announce = false) => {
      setInputMode((prev) => {
        const target = nextMode ?? (prev === "cmd" ? "chat" : "cmd");
        if (announce && target !== prev) {
          pushLogs([
            target === "chat"
              ? {
                  tone: "sys",
                  text: `COMMS // 已切换至房间聊天频道 [${formatChatBadge(room.role, session.user.displayName)}] · 直接回车发送，/命令 可执行指令`,
                }
              : {
                  tone: "sys",
                  text: "DOS // 已切换回命令行模式 · 输入 help 查看命令，或直接输入中文发言",
                },
          ]);
        }
        return target;
      });
    },
    [pushLogs, room.role, session.user.displayName],
  );

  const runDosString = useCallback(
    async (raw: string, forceCommand = false) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      setCmdHistory((prev) =>
        prev[0] === trimmed ? prev : [trimmed, ...prev.slice(0, 49)],
      );
      setHistoryCursor(-1);
      setCommandInput("");
      const parsed = forceCommand
        ? ({ kind: "command", command: trimmed } as const)
        : parseTerminalChatInput(trimmed, inputMode);
      if (parsed.kind === "empty") return;
      if (parsed.kind === "toggle_mode") {
        toggleInputMode(parsed.mode, true);
        return;
      }
      if (parsed.kind === "chat") {
        if (!onSendTerminalChat) {
          pushLogs([
            { tone: "warn", text: "COMMS // 当前未连接到房间聊天通道。" },
          ]);
          return;
        }
        const sent = await onSendTerminalChat(parsed.text);
        if (!sent.ok) {
          pushLogs([
            {
              tone: "error",
              text: `ERR // 频道发言失败：${sent.error || "请检查网络连接后重试"}`,
            },
          ]);
        }
        return;
      }
      const commandText = parsed.command;
      pushLogs([{ tone: "cmd", text: `C:\\VEILBOARD> ${commandText}` }]);
      const headCmd = commandText.split(/\s+/)[0]?.toLowerCase() ?? "";
      const isWriteDosCommand = [
        "new",
        "touch",
        "link",
        "unlink",
        "archive",
        "restore",
        "rm",
        "del",
        "edit",
      ].includes(headCmd);
      if (isMobileUi && !canRunDosWrite && isWriteDosCommand) {
        pushLogs([
          {
            tone: "warn",
            text: "LOCKED // DOS 写命令已默认收起，如需操作请在顶栏「更多」中开启「临时解锁编辑」。",
          },
        ]);
        return;
      }
      const maybeAsyncWrite = [
        "new",
        "touch",
        "r",
        "roll",
        "link",
        "unlink",
        "clock",
        "archive",
        "restore",
        "rm",
        "del",
      ].includes(headCmd);
      let pendingId: string | null = null;
      if (maybeAsyncWrite) {
        const pendingEntry = makeEntry("dim", "SYNCING // 正在提交并等待房间确认…");
        pendingId = pendingEntry.id;
        setLogs((prev) => [...prev.slice(-110), pendingEntry]);
      }
      const ctx: DosCommandContext = {
        notes,
        edges,
        recentRolls,
        roomName: room.name,
        joinCode: room.joinCode,
        role: room.role,
        userId: session.user.id,
        userName: session.user.displayName,
        clockText: clockLabel,
        musicPlaying,
        canEditNote: callbacks.canEdit,
        onOpenNote: callbacks.onSelect,
        onEditNote,
        onOpenNewNote: () => onMenuAction("new"),
        onQuickCreateNote,
        onRoll: async (notation, label) => {
          suppressNextRollSyncRef.current = true;
          try {
            const rolled = await onDosRoll(notation, label);
            if (rolled?.id) seenRollId.current = rolled.id;
            return rolled;
          } finally {
            suppressNextRollSyncRef.current = false;
          }
        },
        onLinkNotes: onDosLink,
        onUnlinkNotes: onDosUnlink,
        onStepClock,
        onArchiveNote: onDosArchive,
        onDeleteNote: onDosDelete,
        onSwitchTerminalPreset,
        onExitTerminal,
        onOpenOverlay,
        onCloseMap,
        onSelectMapFloor: async (floorCode: string) => {
          if (!blueprintStore) {
            return { ok: false, message: "CAD-MAP 模块尚未就绪" };
          }
          if (blueprintStore.getSnapshot().floorHeaders.length === 0) {
            await blueprintStore.open();
          }
          return blueprintStore.selectFloorByCode(floorCode);
        },
        getMapStatus: () =>
          blueprintStore
            ? blueprintStore.getStatusSummary()
            : "CAD-MAP // NOT_INITIALIZED",
      };
      const result = await executeDosCommand(commandText, ctx);
      if (result.clear) {
        setLogs([
          makeEntry("dim", "SCREEN CLEARED. 输入 help 查看命令列表。"),
        ]);
      } else if (pendingId) {
        const nextEntries = result.lines.map((entry) =>
          makeEntry(entry.tone, entry.text),
        );
        setLogs((prev) => [
          ...prev.filter((item) => item.id !== pendingId).slice(-110),
          ...nextEntries,
        ]);
      } else if (result.lines.length) {
        pushLogs(result.lines);
      }
      if (result.lines.length > 3) {
        setConsoleExpanded(true);
      }
    },
    [
      notes,
      edges,
      recentRolls,
      inputMode,
      toggleInputMode,
      onSendTerminalChat,
      room,
      session,
      clockLabel,
      musicPlaying,
      callbacks,
      onEditNote,
      onMenuAction,
      onQuickCreateNote,
      onDosRoll,
      onDosLink,
      onDosUnlink,
      onDosArchive,
      onStepClock,
      onDosDelete,
      onSwitchTerminalPreset,
      onExitTerminal,
      onOpenOverlay,
      pushLogs,
      makeEntry,
    ],
  );

  const handleInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      void runDosString(commandInput);
      return;
    }
    if (e.key === "Tab") {
      if (autocompleteHint) {
        e.preventDefault();
        setCommandInput(autocompleteHint);
      } else if (!commandInput.trim()) {
        e.preventDefault();
        toggleInputMode(undefined, true);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!cmdHistory.length) return;
      const nextIdx = Math.min(cmdHistory.length - 1, historyCursor + 1);
      setHistoryCursor(nextIdx);
      setCommandInput(cmdHistory[nextIdx]);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyCursor <= 0) {
        setHistoryCursor(-1);
        setCommandInput("");
      } else {
        const nextIdx = historyCursor - 1;
        setHistoryCursor(nextIdx);
        setCommandInput(cmdHistory[nextIdx]);
      }
      return;
    }
    if (e.key === "Escape" && !hasDismissStack) {
      e.preventDefault();
      setCommandInput("");
      inputRef.current?.blur();
    }
  };

  const frameTexUrl =
    FRAME_BEZEL_TEXTURES[frameId] ?? FRAME_BEZEL_TEXTURES.blue_metal_plate;
  const linkStartNote = linkStart
    ? (activeNotes.find((n) => n.id === linkStart) ?? null)
    : null;
  const linkStartPos = linkStartNote ? getPortSvgCoords(linkStartNote) : null;
  const isInlaid3D = Boolean(indentRect && indentRect.width > 160 && indentRect.height > 160);
  const latestLogLine = logs[logs.length - 1] ?? null;
  const latestChatLine = chatMessages[chatMessages.length - 1] ?? null;
  const collapsedPreviewText = latestChatLine
    ? `${latestChatLine.senderName}: ${latestChatLine.text}`
    : (latestLogLine?.text ?? "VEIL-COMMS STANDBY");

  const screenStyle: CSSProperties | undefined = isInlaid3D && indentRect
    ? {
        position: "fixed",
        left: `${indentRect.left}px`,
        top: `${indentRect.top}px`,
        width: `${indentRect.width}px`,
        height: `${indentRect.height}px`,
        borderRadius: `${Math.max(6, indentRect.radius - 1)}px`,
      }
    : undefined;

  return (
    <div
      className={`term-os-chassis ${isInlaid3D ? "inlaid-3d" : "standalone-2d"}`}
      style={
        isInlaid3D
          ? undefined
          : ({
              "--bezel-tex": `url(${frameTexUrl})`,
            } as CSSProperties)
      }
    >
      <div className="term-os-bezel-frame">
        <div className="term-os-screen" style={screenStyle}>
          <svg
            className="term-glitch-svg-defs"
            width="0"
            height="0"
            aria-hidden="true"
          >
            <defs>
              <filter
                id="term-crt-beam-glitch"
                x="-8%"
                y="-4%"
                width="116%"
                height="108%"
                colorInterpolationFilters="sRGB"
              >
                <feTurbulence
                  type="fractalNoise"
                  baseFrequency={`${screenFx.beam.freqX} ${screenFx.beam.freqY}`}
                  numOctaves="1"
                  seed={screenFx.beam.seed}
                  result="scanNoise"
                />
                <feColorMatrix
                  in="scanNoise"
                  type="matrix"
                  values="1 0 0 0 0  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 1 0"
                  result="horizNoise"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="horizNoise"
                  scale={screenFx.beam.displacementScale}
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result="sheared"
                />
                <feColorMatrix
                  in="sheared"
                  type="matrix"
                  values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                  result="redCh"
                />
                <feOffset
                  in="redCh"
                  dx={-screenFx.beam.chromaticPx}
                  dy="0"
                  result="redShift"
                />
                <feColorMatrix
                  in="sheared"
                  type="matrix"
                  values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"
                  result="cyanCh"
                />
                <feOffset
                  in="cyanCh"
                  dx={screenFx.beam.chromaticPx}
                  dy="0"
                  result="cyanShift"
                />
                <feBlend in="redShift" in2="cyanShift" mode="screen" />
              </filter>
            </defs>
          </svg>
          <div
            className={`term-os-screen-inner fx-${cadMapOpen ? "idle" : screenFx.phase} ${!cadMapOpen && screenFx.beam.active ? "beam-active" : ""} ${!cadMapOpen && screenFx.collapseFlash ? "beam-collapse" : ""}`}
            style={
              {
                "--screen-shake-x": `${cadMapOpen ? 0 : screenFx.shakeX}px`,
                "--screen-shake-y": `${cadMapOpen ? 0 : screenFx.shakeY}px`,
                "--screen-skew": `${cadMapOpen ? 0 : screenFx.skewDeg}deg`,
                "--screen-glitch-intensity": cadMapOpen ? 0 : screenFx.intensity,
              } as CSSProperties
            }
          >
            {/* Top Retro OS Menu Bar */}
          <header
            className={`term-os-menubar ${isMobileUi && cadMapOpen ? "is-hidden-for-map" : ""}`}
            role="banner"
          >
            {isMobileUi ? (
              <>
                <div className="term-os-menubar-left">
                  <button
                    type="button"
                    className={`term-os-brand-btn ${roomMenuOpen ? "active" : ""}`}
                    onClick={() => onMenuAction("room")}
                    title="房间与系统菜单"
                  >
                    <span className="term-os-logo-glyph" aria-hidden="true">
                      ■
                    </span>
                    <span className="term-os-room-title">{room.name}</span>
                  </button>
                </div>
                <nav className="term-os-nav" aria-label="移动端终端操作栏">
                  <button
                    type="button"
                    className="term-os-nav-btn"
                    onClick={() => callbacks.onOpenArchive()}
                  >
                    角色卡
                  </button>
                  <button
                    type="button"
                    className={`term-os-nav-btn ${activeOverlay === "dice" ? "active" : ""}`}
                    onClick={() => onMenuAction("dice")}
                  >
                    {room.role === "observer" ? "骰录" : "投骰"}
                  </button>
                  <button
                    type="button"
                    className={`term-os-nav-btn ${activeOverlay === "clock" ? "active" : ""}`}
                    onClick={() => callbacks.onClock()}
                  >
                    事件钟
                  </button>
                  <button
                    type="button"
                    className={`term-os-nav-btn ${cadMapOpen ? "active" : ""}`}
                    onClick={() => onMenuAction("map")}
                  >
                    蓝图
                  </button>
                  <button
                    type="button"
                    className={`term-os-nav-btn ${activeOverlay === "search" ? "active" : ""}`}
                    onClick={() => onMenuAction("search")}
                  >
                    检索
                  </button>
                  <button
                    type="button"
                    className={`term-os-nav-btn ${mobileMoreOpen ? "active" : ""}`}
                    aria-expanded={mobileMoreOpen}
                    onClick={() => setMobileMoreOpen((prev) => !prev)}
                  >
                    更多
                  </button>
                </nav>
              </>
            ) : (
              <>
            <div className="term-os-menubar-left">
              <button
                type="button"
                className={`term-os-brand-btn ${roomMenuOpen ? "active" : ""}`}
                onClick={() => onMenuAction("room")}
                title="房间与系统菜单"
              >
                <span className="term-os-logo-glyph" aria-hidden="true">
                  ■
                </span>
                <strong>VEIL-OS</strong>
                <span className="term-os-room-sep">//</span>
                <span className="term-os-room-title">{room.name}</span>
              </button>
              <span className="term-os-role-tag">
                {room.role.toUpperCase()}
              </span>
              <nav className="term-os-nav" aria-label="终端桌面菜单">
                {room.role !== "observer" ? (
                  <>
                    <button
                      type="button"
                      className="term-os-nav-btn"
                      onClick={() => onMenuAction("new")}
                    >
                      + 新建
                    </button>
                    <button
                      type="button"
                      className={`term-os-nav-btn ${activeOverlay === "dice" ? "active" : ""}`}
                      onClick={() => onMenuAction("dice")}
                    >
                      投骰
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={`term-os-nav-btn ${activeOverlay === "dice" ? "active" : ""}`}
                    onClick={() => onMenuAction("dice")}
                  >
                    骰录
                  </button>
                )}
                <button
                  type="button"
                  className={`term-os-nav-btn ${activeOverlay === "search" ? "active" : ""}`}
                  onClick={() => onMenuAction("search")}
                  title="检索标题、正文与关系标签 (Ctrl/⌘+K)"
                >
                  检索
                </button>
                <button
                  type="button"
                  className={`term-os-nav-btn ${cadMapOpen ? "active" : ""}`}
                  onClick={() => onMenuAction("map")}
                  title="打开/收起 CAD-MAP 工程蓝图"
                >
                  地图
                </button>
                <button
                  type="button"
                  className={`term-os-nav-btn ${activeOverlay === "surface" ? "active" : ""}`}
                  onClick={() => onMenuAction("surface")}
                >
                  外观
                </button>
                {!demo && (
                  <button
                    type="button"
                    className={`term-os-nav-btn ${accountOpen ? "active" : ""}`}
                    onClick={() => onMenuAction("account")}
                  >
                    账号
                  </button>
                )}
              </nav>
            </div>
            <div className="term-os-menubar-right">
              {(activeFloorClock || floorClocks.length > 0) && (
                <div
                  ref={clockMenuRef}
                  className={`term-os-status-clock-wrap ${clockMenuOpen ? "open" : ""}`}
                >
                  <div
                    className={`term-os-status-clock severity-${activeClockFx.severity}`}
                    title={
                      activeFloorClock
                        ? activeFloorClock.consequence || activeFloorClock.name
                        : "事件钟监视列表"
                    }
                  >
                    {activeFloorClock ? (
                      <>
                        <button
                          type="button"
                          className="term-os-clock-link"
                          onClick={() => callbacks.onSelect(activeFloorClock.noteId)}
                        >
                          <span>{activeFloorClock.name}</span>
                          <code>
                            {renderAsciiBar(
                              activeFloorClock.value,
                              activeFloorClock.segments,
                            )}
                          </code>
                        </button>
                        {canEditFloorClock && (
                          <span className="term-os-clock-steppers">
                            <button
                              type="button"
                              aria-label="回退事件钟"
                              onClick={() =>
                                void onStepClock(
                                  activeFloorClock.noteId,
                                  activeFloorClock.capId,
                                  -1,
                                )
                              }
                            >
                              -
                            </button>
                            <button
                              type="button"
                              aria-label="推进事件钟"
                              onClick={() =>
                                void onStepClock(
                                  activeFloorClock.noteId,
                                  activeFloorClock.capId,
                                  1,
                                )
                              }
                            >
                              +
                            </button>
                          </span>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        className="term-os-clock-link"
                        onClick={() => setClockMenuOpen((v) => !v)}
                      >
                        <span>CLOCKD ({floorClocks.length})</span>
                      </button>
                    )}
                    {floorClocks.length > 0 && (
                      <button
                        type="button"
                        className={`term-os-clock-menu-btn ${clockMenuOpen ? "active" : ""}`}
                        aria-expanded={clockMenuOpen}
                        aria-label="切换监视事件钟与底纹投影"
                        title="切换事件钟底纹投影"
                        onClick={() => setClockMenuOpen((v) => !v)}
                      >
                        {floorClockCount > 1 && activeFloorClock
                          ? `+${floorClockCount - 1} ▾`
                          : "▾"}
                      </button>
                    )}
                  </div>
                  {clockMenuOpen && (
                    <div
                      className="term-os-clock-popover"
                      role="dialog"
                      aria-label="终端事件钟列表"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <div className="term-os-clock-popover-head">
                        <span>CLOCKD // 活跃事件 ({floorClocks.length})</span>
                        <button
                          type="button"
                          onClick={() => setClockMenuOpen(false)}
                        >
                          [X]
                        </button>
                      </div>
                      <div className="term-os-clock-popover-list">
                        {floorClocks.map((item) => {
                          const isCurrent = activeFloorClock?.key === item.key;
                          const itemFx = resolveClockSeverity(item);
                          const itemNote = activeNotes.find(
                            (n) => n.id === item.noteId,
                          );
                          const itemEditable = Boolean(
                            itemNote && callbacks.canEdit(itemNote),
                          );
                          return (
                            <div
                              key={item.key}
                              className={`term-os-clock-popover-row severity-${itemFx.severity} ${isCurrent ? "active" : ""}`}
                            >
                              <div className="term-os-clock-popover-info">
                                <button
                                  type="button"
                                  className="term-os-clock-popover-title"
                                  onClick={() => {
                                    setClockMenuOpen(false);
                                    callbacks.onSelect(item.noteId);
                                  }}
                                >
                                  {item.name}
                                </button>
                                <code>
                                  {renderAsciiBar(item.value, item.segments)}
                                </code>
                              </div>
                              <div className="term-os-clock-popover-actions">
                                {itemEditable && (
                                  <>
                                    <button
                                      type="button"
                                      aria-label={`回退 ${item.name}`}
                                      onClick={() =>
                                        void onStepClock(
                                          item.noteId,
                                          item.capId,
                                          -1,
                                        )
                                      }
                                    >
                                      -
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`推进 ${item.name}`}
                                      onClick={() =>
                                        void onStepClock(
                                          item.noteId,
                                          item.capId,
                                          1,
                                        )
                                      }
                                    >
                                      +
                                    </button>
                                  </>
                                )}
                                {onToggleClockBackdrop && (
                                  <button
                                    type="button"
                                    className={isCurrent ? "active" : ""}
                                    onClick={() =>
                                      onToggleClockBackdrop(
                                        item.noteId,
                                        item.capId,
                                      )
                                    }
                                  >
                                    {isCurrent ? "隐藏底纹" : "投射底纹"}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                className={`term-os-sys-pill ${activeOverlay === "music" ? "active" : ""}`}
                onClick={() => callbacks.onMusic?.()}
                title="背景音乐设置"
              >
                {musicPlaying && !musicMuted ? "♪ ON" : "♪ OFF"}
              </button>
              <button
                type="button"
                className={`term-os-sys-pill ${activeOverlay === "clock" ? "active" : ""}`}
                onClick={() => callbacks.onClock()}
                title="战役时钟"
              >
                {clockLabel}
              </button>
            </div>
              </>
            )}
          </header>

          {isMobileUi && mobileMoreOpen && (
            <div
              className="term-mobile-more-popover"
              role="dialog"
              aria-label="终端更多操作"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {canToggleUnlock && (
                <button
                  type="button"
                  className={`term-os-nav-btn ${policy?.temporaryUnlock ? "active" : ""}`}
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onToggleTemporaryUnlock?.();
                  }}
                >
                  {policy?.temporaryUnlock
                    ? "恢复防误触锁定"
                    : "临时解锁编辑"}
                </button>
              )}
              {canCreateNotes && (
                <button
                  type="button"
                  className="term-os-nav-btn"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onMenuAction("new");
                  }}
                >
                  ＋ 新建档案
                </button>
              )}
              <button
                type="button"
                className="term-os-nav-btn"
                onClick={() => {
                  setMobileMoreOpen(false);
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
              >
                重置视角
              </button>
              <button
                type="button"
                className="term-os-nav-btn"
                onClick={() => {
                  setMobileMoreOpen(false);
                  callbacks.onMusic?.();
                }}
              >
                背景音乐 ({musicPlaying && !musicMuted ? "ON" : "OFF"})
              </button>
              <button
                type="button"
                className="term-os-nav-btn"
                onClick={() => {
                  setMobileMoreOpen(false);
                  onMenuAction("surface");
                }}
              >
                外观配色
              </button>
              {!demo && (
                <button
                  type="button"
                  className="term-os-nav-btn"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onMenuAction("account");
                  }}
                >
                  账号与诊断
                </button>
              )}
              <button
                type="button"
                className="term-os-nav-btn"
                onClick={() => {
                  setMobileMoreOpen(false);
                  switchUiMode("desktop");
                }}
              >
                切换桌面视图
              </button>
              {onSwitchRoom && (
                <button
                  type="button"
                  className="term-os-nav-btn"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    onSwitchRoom();
                  }}
                >
                  切换房间
                </button>
              )}
            </div>
          )}

          {/* Center OS Graphic Desktop Viewport */}
          <main
            ref={viewportRef}
            className={`term-os-viewport severity-${activeClockFx.severity} ${linkStart ? "linking" : ""}`}
            onPointerDown={handleViewportPointerDown}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerUp}
            onPointerCancel={handleViewportPointerCancel}
            onWheel={handleWheel}
          >
            <TerminalClockBackdrop
              clock={activeFloorClock}
              activeModal={activeModal}
              suppressed={cadMapOpen}
              onScreenFxChange={setScreenFx}
              onInterruptChange={(payload, resolveInterrupt) => {
                setInterruptAlert(payload);
                dismissInterruptRef.current = resolveInterrupt;
              }}
            />
            {linkStartNote && (
              <div className="term-os-link-banner" role="status">
                <span>
                  LINK_MODE // SOURCE: [
                  {String(noteIndexMap.get(linkStartNote.id) ?? 1).padStart(
                    2,
                    "0",
                  )}{" "}
                  {linkStartNote.title}] · 点击目标档案或端口 ◉ 建立连线 · ESC 取消
                </span>
                <button type="button" onClick={() => callbacks.onBlank()}>
                  [CANCEL]
                </button>
              </div>
            )}

            <div
              ref={worldRef}
              className="term-os-world"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              {/* Glowing Vector Data Link Layer */}
              <svg
                className="term-os-links"
                width={viewportSize.width}
                height={viewportSize.height}
                viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}
              >
                <defs>
                  <marker
                    id="term-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="currentColor" />
                  </marker>
                </defs>
                {shownEdges.map((edge) => {
                  const a = activeNotes.find((n) => n.id === edge.fromNoteId);
                  const b = activeNotes.find((n) => n.id === edge.toNoteId);
                  if (!a || !b) return null;
                  const p1 = getPortSvgCoords(a);
                  const p2 = getPortSvgCoords(b);
                  const midX = (p1.x + p2.x) / 2;
                  const midY = (p1.y + p2.y) / 2;
                  const parsed = parseEdgeLabel(edge.label);
                  const isHighlighted = quickEdgeId === edge.id;
                  const dash =
                    edge.style === "twine"
                      ? "7 4"
                      : edge.style === "muted"
                        ? "3 4"
                        : undefined;
                  return (
                    <g
                      key={edge.id}
                      className={`term-os-link-group style-${edge.style} ${isHighlighted ? "highlighted" : ""}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        callbacks.onEdge?.(edge);
                      }}
                    >
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        className="term-os-link-hit"
                      />
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        className="term-os-link-line"
                        strokeDasharray={dash}
                        markerEnd={
                          parsed.direction === "forward" ||
                          parsed.direction === "both"
                            ? "url(#term-arrow)"
                            : undefined
                        }
                        markerStart={
                          parsed.direction === "both"
                            ? "url(#term-arrow)"
                            : undefined
                        }
                      />
                      <circle cx={p1.x} cy={p1.y} r="3" className="term-os-link-node" />
                      <circle cx={p2.x} cy={p2.y} r="3" className="term-os-link-node" />
                      {parsed.text && (
                        <foreignObject
                          x={midX - 76}
                          y={midY - 14}
                          width="152"
                          height="28"
                          className="term-os-link-tag-fo"
                        >
                          <div className="term-os-link-tag-wrap">
                            <span className="term-os-link-tag">
                              [ {parsed.text} ]
                            </span>
                          </div>
                        </foreignObject>
                      )}
                    </g>
                  );
                })}
                {linkStartPos && linkCursor && (
                  <line
                    x1={linkStartPos.x}
                    y1={linkStartPos.y}
                    x2={linkCursor.x}
                    y2={linkCursor.y}
                    className="term-os-link-draft"
                    strokeDasharray="6 4"
                  />
                )}
              </svg>

              {/* Desktop Electronic File Windows */}
              {activeNotes.map((note, idx) => {
                const index1 = idx + 1;
                const coord = getNoteCoord(note);
                const readable = canReadNote(note, session.user.id, room.role);
                const editable = callbacks.canEdit(note);
                const { code } = noteStyleExt(note);
                const isCollapsed = Boolean(collapsedIds[note.id]);
                const isMoving = moving?.id === note.id;
                const isLinkSource = linkStart === note.id;
                const clocks = readable
                  ? note.capabilities
                      .filter((c) => c.enabled && c.type === "event_clock")
                      .slice(0, 2)
                  : [];
                const diceCap = readable
                  ? note.capabilities.find(
                      (c) => c.enabled && c.type === "dice_action",
                    )
                  : null;
                const previewText = readable
                  ? stripMarkdownPreview(note.body)
                  : "CLEARANCE REQUIRED // 加密档案，需持有权限解锁";

                return (
                  <article
                    key={note.id}
                    ref={(el) => {
                      if (el) cardElsRef.current.set(note.id, el);
                      else cardElsRef.current.delete(note.id);
                    }}
                    data-note-id={note.id}
                    className={`term-os-file style-${note.cardStyle} ${!readable ? "locked" : ""} ${isCollapsed ? "collapsed" : ""} ${isMoving ? "dragging" : ""} ${isLinkSource ? "link-source" : ""} ${focusedNoteId === note.id ? "focused" : ""}`}
                    style={{
                      left: `${(coord.x + 0.5) * 100}%`,
                      top: `${(coord.y + 0.5) * 100}%`,
                      zIndex: isMoving ? 80 : 10 + index1,
                    }}
                    onPointerDown={(e) => handleCardPointerDown(e, note)}
                    onPointerMove={(e) => handleCardPointerMove(e, note)}
                    onPointerUp={(e) => handleCardPointerUp(e, note)}
                    onPointerCancel={handleCardPointerCancel}
                  >
                    <div className="term-file-titlebar">
                      <span className="term-file-id">
                        [{String(index1).padStart(2, "0")}] {!readable ? "LOCKED" : code}
                      </span>
                      {canLinkRedString && room.role !== "observer" && readable && (
                        <button
                          type="button"
                          className={`term-file-port ${isLinkSource ? "active" : ""}`}
                          title="点击连接另一份电子档案"
                          aria-label={`连接 ${note.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            callbacks.onPinClick?.(note.id);
                          }}
                        >
                          ◉
                        </button>
                      )}
                      <div className="term-file-chrome">
                        <button
                          type="button"
                          title={isCollapsed ? "展开档案窗" : "折叠档案窗"}
                          aria-label={isCollapsed ? "展开" : "折叠"}
                          onClick={(e) => {
                            e.stopPropagation();
                            setCollapsedIds((prev) => ({
                              ...prev,
                              [note.id]: !prev[note.id],
                            }));
                          }}
                        >
                          {isCollapsed ? "+" : "_"}
                        </button>
                        <button
                          type="button"
                          title="打开阅读"
                          aria-label={`打开 ${readable ? note.title : "机密档案"}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            callbacks.onSelect(note.id);
                          }}
                        >
                          ↗
                        </button>
                      </div>
                    </div>

                    <div className="term-file-body">
                      <h3 className="term-file-heading">
                        {readable ? note.title || "(UNTITLED)" : "机密档案 [SEALED]"}
                      </h3>
                      {!isCollapsed && (
                        <>
                          {readable && note.imageUrl && (
                            <div className="term-file-thumb">
                              <img src={note.imageUrl} alt={note.title} draggable={false} />
                            </div>
                          )}
                          {previewText && (
                            <p className="term-file-snippet">{previewText}</p>
                          )}
                          {clocks.length > 0 && (
                            <div className="term-file-clocks">
                              {clocks.map((c) => {
                                const segs = Math.max(
                                  2,
                                  Math.min(24, Number(c.data?.segments) || 6),
                                );
                                const val = Math.max(
                                  0,
                                  Math.min(segs, Number(c.data?.value) || 0),
                                );
                                const cname = String(c.data?.name || "进度钟");
                                return (
                                  <div key={c.id} className="term-file-clock-row">
                                    <span className="term-file-clock-name">
                                      {cname}
                                    </span>
                                    <code className="term-file-clock-bar">
                                      {renderAsciiBar(val, segs)}
                                    </code>
                                    {editable && (
                                      <span className="term-file-clock-btns">
                                        <button
                                          type="button"
                                          className="term-file-clock-btn"
                                          aria-label={`回退 ${cname}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onStepClock(note.id, c.id, -1);
                                          }}
                                        >
                                          -
                                        </button>
                                        <button
                                          type="button"
                                          className="term-file-clock-btn"
                                          aria-label={`推进 ${cname}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onStepClock(note.id, c.id, 1);
                                          }}
                                        >
                                          +
                                        </button>
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {diceCap && room.role !== "observer" && (
                            <button
                              type="button"
                              className="term-file-dice-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                callbacks.onCardRoll?.(note.id);
                              }}
                            >
                              [ ROLL :: {diceCap.data?.label ? `${diceCap.data.label} ` : ""}
                              {diceCap.data?.notation || "1d20"} ]
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Bottom-Left Zoom Readout (only when zoomed/panned) */}
            {(Math.abs(zoom - 1) > 0.02 || pan.x !== 0 || pan.y !== 0) && (
              <div
                className="term-os-zoom-pill"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.2).toFixed(2))))}
                >
                  -
                </button>
                <span>{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  1:1
                </button>
              </div>
            )}

            {/* Bottom-Right Retro Archive Directory Folder */}
            <button
              ref={archiveRef}
              type="button"
              className={`term-os-archive-dir ${overArchive ? "drop-hot" : ""}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => callbacks.onOpenArchive()}
              title="查看归档目录（或将桌面档案拖入此处归档）"
            >
              <span className="term-os-archive-icon" aria-hidden="true">
                {overArchive ? "[>>]" : "[::]"}
              </span>
              <span className="term-os-archive-label">
                {overArchive
                  ? "DROP TO ARCHIVE"
                  : `ARCHIVE.DIR (${String(archivedCount).padStart(2, "0")})`}
              </span>
            </button>

            {/* Full-Desktop 3D Flickering ASCII Physical Dice Layer */}
            <TerminalAsciiDiceLayer
              roll={activeDiceRoll}
              canSave={room.role !== "observer"}
              saving={savingRollNote}
              interactive={!cadMapOpen}
              hidden={diceOverlayHidden}
              barPortalTarget={cadMapOpen ? diceBarDockEl : null}
              onReroll={(notation, label) => void onDosRoll(notation, label)}
              onSaveNote={onSaveRollNote}
              onClear={onClearDiceRoll}
            />
            {cadMapOpen && blueprintStore && blueprintViewportRef && (
              <CadMapWindow
                store={blueprintStore}
                role={room.role}
                userId={session.user.id}
                members={members}
                terminalMode={terminalMode}
                viewportRef={blueprintViewportRef}
                onCollapse={() => onCloseMap?.()}
                canAuthorMap={policy?.canAuthorMap}
                canMoveOwnToken={policy?.canMoveOwnToken}
                canMoveAnyToken={policy?.canMoveAnyToken}
              />
            )}
          </main>

          <div
            ref={setDiceBarDockEl}
            className="term-ascii-dice-dock"
            onPointerDown={(e) => e.stopPropagation()}
          />

          {/* Bottom Docked DOS Command Console */}
          <section
            className={`term-os-console ${
              isMobileUi
                ? mobileConsoleState === "collapsed"
                  ? "mobile-state-collapsed"
                  : mobileConsoleState === "comms-open"
                    ? "mobile-state-comms expanded"
                    : "mobile-state-dos expanded"
                : `${consoleExpanded ? "expanded" : "compact"}${cadMapOpen && !consoleExpanded ? " compact-map-mode" : ""}`
            }${isMobileUi && cadMapOpen ? " is-hidden-for-map" : ""}`}
            data-mobile-console-state={isMobileUi ? mobileConsoleState : undefined}
            aria-label="DOS 命令行终端"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {isMobileUi && mobileConsoleState === "collapsed" ? (
              <div className="term-mobile-console-collapsed-bar">
                <button
                  type="button"
                  className="term-mobile-comms-preview-btn"
                  onClick={() => {
                    setInputMode("chat");
                    setMobileConsoleState("comms-open");
                  }}
                >
                  <span className="term-mobile-comms-badge">
                    VEIL-COMMS
                    {unreadChatCount > 0 && (
                      <span
                        className="term-mobile-unread-dot"
                        aria-label={`${unreadChatCount} 条未读消息`}
                      >
                        {unreadChatCount > 9 ? "9+" : unreadChatCount}
                      </span>
                    )}
                  </span>
                  <span className="term-mobile-preview-text">
                    {collapsedPreviewText}
                  </span>
                </button>
                <div className="term-mobile-console-triggers">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode("chat");
                      setMobileConsoleState("comms-open");
                    }}
                  >
                    频道
                  </button>
                  {canRunDosWrite && (
                    <button
                      type="button"
                      onClick={() => {
                        setInputMode("cmd");
                        setMobileConsoleState("dos-open");
                      }}
                    >
                      DOS
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
            <div className="term-os-console-bar">
              <div className="term-os-console-meta">
                <span>
                  {isMobileUi && mobileConsoleState === "comms-open"
                    ? "VEIL-COMMS»"
                    : inputMode === "chat"
                      ? "VEIL-COMMS»"
                      : "VEIL-DOS>"}
                </span>
                <span>
                  {activeNotes.length} FILES · {shownEdges.length} LINKS
                </span>
              </div>
              <div className="term-os-quick-cmds">
                {isMobileUi ? (
                  <>
                    {canRunDosWrite && (
                      <button
                        type="button"
                        className={mobileConsoleState === "dos-open" ? "active" : ""}
                        onClick={() => {
                          if (mobileConsoleState === "dos-open") {
                            setInputMode("chat");
                            setMobileConsoleState("comms-open");
                          } else {
                            setInputMode("cmd");
                            setMobileConsoleState("dos-open");
                          }
                        }}
                      >
                        {mobileConsoleState === "dos-open" ? "切至频道" : "DOS 命令"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void runDosString("rolls", true)}
                    >
                      rolls
                    </button>
                    <button
                      type="button"
                      className="term-os-expand-btn"
                      onClick={() => setMobileConsoleState("collapsed")}
                    >
                      ▼ 收起
                    </button>
                  </>
                ) : (
                  <>
                <button
                  type="button"
                  className={inputMode === "chat" ? "active" : ""}
                  onClick={() => {
                    toggleInputMode(undefined, true);
                    inputRef.current?.focus();
                  }}
                  title="切换 DOS 命令模式 / 房间聊天模式（空输入按 Tab 亦可切换）"
                >
                  {inputMode === "chat" ? "COMMS:ON" : "chat"}
                </button>
                <button type="button" onClick={() => void runDosString("help", true)}>
                  help
                </button>
                <button type="button" onClick={() => void runDosString("ls", true)}>
                  ls
                </button>
                <button type="button" onClick={() => onMenuAction("search")}>
                  find
                </button>
                {room.role !== "observer" && (
                  <button
                    type="button"
                    onClick={() => void runDosString("r 1d20", true)}
                  >
                    r 1d20
                  </button>
                )}
                <button type="button" onClick={() => void runDosString("rolls", true)}>
                  rolls
                </button>
                <button type="button" onClick={() => void runDosString("clock", true)}>
                  clock
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLogs([
                      makeEntry("dim", "SCREEN CLEARED. 输入 help 查看命令列表。"),
                    ])
                  }
                >
                  cls
                </button>
                <button
                  type="button"
                  className="term-os-expand-btn"
                  onClick={() => setConsoleExpanded((v) => !v)}
                >
                  {consoleExpanded ? "▼ 收起" : "▲ 展开"}
                </button>
                  </>
                )}
              </div>
            </div>

            <div
              className="term-os-log"
              role="log"
              aria-live="polite"
              onClick={() => {
                if (!isMobileUi) inputRef.current?.focus();
              }}
            >
              {(isMobileUi || consoleExpanded ? logs : logs.slice(-3)).map((entry) => (
                <div key={entry.id} className={`term-log-line tone-${entry.tone}`}>
                  <span className="term-log-ts">[{entry.ts}]</span>
                  {entry.badge && (
                    <span className={`term-chat-badge tone-${entry.tone}`}>
                      {entry.badge}
                    </span>
                  )}
                  <span className="term-log-text">{entry.text}</span>
                </div>
              ))}
              <div ref={logEndRef} />
            </div>

            <div
              className={`term-os-input-row mode-${isMobileUi && mobileConsoleState === "comms-open" ? "chat" : inputMode} role-${room.role}`}
            >
              <button
                type="button"
                className={`term-os-prompt-btn mode-${isMobileUi && mobileConsoleState === "comms-open" ? "chat" : inputMode} role-${room.role}`}
                onClick={() => {
                  if (isMobileUi && !canRunDosWrite) return;
                  if (isMobileUi) {
                    const nextState =
                      mobileConsoleState === "dos-open" ? "comms-open" : "dos-open";
                    setMobileConsoleState(nextState);
                    toggleInputMode(nextState === "dos-open" ? "cmd" : "chat", true);
                  } else {
                    toggleInputMode(undefined, true);
                    inputRef.current?.focus();
                  }
                }}
                title="点击切换 DOS 命令模式 / 房间聊天模式"
              >
                {formatChatPromptLabel(
                  room.role,
                  isMobileUi && mobileConsoleState === "comms-open"
                    ? "chat"
                    : inputMode,
                )}
              </button>
              <div className="term-os-input-wrap">
                <input
                  ref={inputRef}
                  id="veil-dos-input"
                  className="term-os-input"
                  type="text"
                  value={commandInput}
                  onFocus={() => setConsoleFocused(true)}
                  onBlur={() => setConsoleFocused(false)}
                  onChange={(e) => {
                    setCommandInput(e.target.value);
                    setHistoryCursor(-1);
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder={
                    isMobileUi && mobileConsoleState === "comms-open"
                      ? "房间频道发言：输入消息回车发送（DOS 写命令默认收起）"
                      : inputMode === "chat"
                      ? room.role === "gm"
                        ? "GM 频道发言：直接输入叙事或对话回车发送（/ls、/r 1d20 可直接执行命令）"
                        : "PL 频道发言：直接输入文字回车发送（/ls、/r 1d20 可直接执行命令）"
                      : "命令 (r 1d20 / ls / find / help) 或直接输中文发言 · say 内容 · 空按 Tab 切频道"
                  }
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
                {autocompleteHint &&
                  autocompleteHint.toLowerCase().startsWith(commandInput.toLowerCase()) && (
                    <span className="term-os-ghost" aria-hidden="true">
                      <span className="term-os-ghost-typed">{commandInput}</span>
                      <span className="term-os-ghost-rest">
                        {autocompleteHint.slice(commandInput.length)}
                      </span>
                      <span className="term-os-ghost-key"> [TAB]</span>
                    </span>
                  )}
              </div>
              <button
                type="button"
                className="term-os-exec-btn"
                onClick={() => void runDosString(commandInput)}
              >
                {(isMobileUi && mobileConsoleState === "comms-open") ||
                inputMode === "chat"
                  ? "SEND ↵"
                  : "EXEC ↵"}
              </button>
            </div>
              </>
            )}
          </section>
          </div>
          <TerminalClockInterruptModal
            alert={interruptAlert}
            onDismiss={() => dismissInterruptRef.current()}
            onOpenNote={callbacks.onSelect}
          />
        </div>
      </div>
    </div>
  );
}
