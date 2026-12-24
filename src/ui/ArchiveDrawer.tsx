import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FocusEvent,
} from "react";
import { gsap, prefersReducedMotion } from "../shared/motion.js";

const tweenEngine = gsap as any;
import type { SheetStore } from "../features/sheets/domain/sheetStore";
import type { SheetRole } from "../features/sheets/domain/types";
import type { SheetRollPayload } from "../features/sheets/domain/pluginRegistry";
import { getIdCardIdentity, visibleIdCards } from "../features/sheets/domain/idCard";
import {
  flattenIssuedCards,
  makeIssuedCardInstanceKey,
  parseIssuedCardInstanceKey,
} from "../features/sheets/domain/dossier";
import { ArchiveIdCards } from "../features/sheets/ui/ArchiveIdCards";
import { IssueIdCardPopover } from "../features/sheets/ui/IssueIdCardPopover";
import { PvcIdCard } from "../features/sheets/ui/PvcIdCard";
import {
  SHEET_ROLE_BADGE,
  SheetCreatePopover,
  SheetDetailPanel,
  SheetSettingsPopover,
  type SheetMemberOption,
} from "../features/sheets/ui/SheetDetailPanel";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "./dismissStack";
import { PhysicalArchiveIdCards } from "../features/sheets/ui/PhysicalArchiveIdCards";
import {
  preloadCainBlasphemyThumbs,
  preloadSheetCardAssets,
} from "../features/sheets/ui/cainAssetPreload";
import { resolveCainIdCard } from "../features/sheets/domain/cainIdCard";
import { PhysicalPvcIdCard } from "../features/sheets/ui/PhysicalPvcIdCard";
import { PhysicalSheetDetailPanel } from "../features/sheets/ui/PhysicalSheetDetailPanel";
import { PhysicalSheetProvider } from "../features/sheets/ui/physicalSheetContext";
import { TabletopLightingProvider } from "../features/sheets/ui/tabletopLightingContext";
import {
  resolveTrayTopBar,
  trayTopBarCssVars,
  type IndentRect,
} from "./PaperDialog";
import { TrayOverlay, TRAY_MENU_ZONES } from "./TrayOverlay";
import type { Note } from "../domain/types";
import { errorText, type BoardStore } from "../domain/boardStore";
import { canReadNote, capabilityRegistry } from "../domain/capabilityRegistry";
import {
  RealNoteCardSurface,
  hasNoteBurn,
  maskNoteForArchivePreview,
  realNoteCardSizeStyle,
  resolveNoteCoverImageUrl,
} from "./RealNoteCardSurface";
import { playSound } from "../features/audio/audioEngine.js";
import {
  noteStyleExt,
  renderAsciiBar,
  sortArchivedNotes,
} from "../features/terminal-os/dosCommands";

const PAGE_SIZE = 8;
const TERMINAL_PAGE_SIZE = 12;

type ArchiveView = "piles" | "notes" | "ids";

interface PilePose {
  x: number;
  y: number;
  rot: number;
  hoverX: number;
  hoverY: number;
  hoverRot: number;
}

const NOTE_PILE_POSES: readonly PilePose[] = [
  { x: -44, y: 22, rot: -14.2, hoverX: -56, hoverY: 29, hoverRot: -17.0 },
  { x: 42, y: -18, rot: 11.6, hoverX: 54, hoverY: -25, hoverRot: 14.2 },
  { x: -24, y: -25, rot: 5.3, hoverX: -33, hoverY: -33, hoverRot: 7.4 },
  { x: 29, y: 19, rot: -8.1, hoverX: 39, hoverY: 27, hoverRot: -10.5 },
  { x: -6, y: -4, rot: 2.6, hoverX: -7, hoverY: -11, hoverRot: 1.0 },
];

const ID_PILE_POSES: readonly PilePose[] = [
  { x: 30, y: 23, rot: 11.2, hoverX: 42, hoverY: 31, hoverRot: 14.1 },
  { x: -32, y: -15, rot: -9.5, hoverX: -44, hoverY: -22, hoverRot: -12.1 },
  { x: 21, y: -22, rot: -4.6, hoverX: 30, hoverY: -31, hoverRot: -6.4 },
  { x: -19, y: 18, rot: 6.8, hoverX: -28, hoverY: 25, hoverRot: 8.9 },
  { x: 4, y: -4, rot: -2.4, hoverX: 5, hoverY: -11, hoverRot: -0.9 },
];

function pileStyleFromPose(pose: PilePose, depthIndex: number): CSSProperties {
  return {
    "--pile-x": `${pose.x}px`,
    "--pile-y": `${pose.y}px`,
    "--pile-rot": `${pose.rot}deg`,
    "--pile-hx": `${pose.hoverX}px`,
    "--pile-hy": `${pose.hoverY}px`,
    "--pile-hrot": `${pose.hoverRot}deg`,
    zIndex: depthIndex + 1,
  } as CSSProperties;
}

interface ArchiveWellMetrics {
  x: number;
  y: number;
  previewWidth: number | null;
  previewHeight: number | null;
}

interface PileScreenOrigin {
  x: number;
  y: number;
  cardWidth: number | null;
  cardHeight: number | null;
}

interface PileCardScreenTarget {
  noteId: string;
  clientX: number;
  clientY: number;
  width: number;
  height: number;
  rotDeg: number;
  depthIndex: number;
}

function measureNotePileCardTargets(
  stackElement: Element | null | undefined,
  { useHover = false }: { useHover?: boolean } = {},
): Record<string, PileCardScreenTarget> | null {
  if (!(stackElement instanceof HTMLElement)) return null;
  const stackRect = stackElement.getBoundingClientRect();
  if (!(stackRect.width > 0 && stackRect.height > 0)) return null;
  const cards = stackElement.querySelectorAll<HTMLElement>(".archive-pile-card");
  if (!cards.length) return null;
  const stackCenterX = stackRect.left + stackRect.width * 0.5;
  const stackCenterY = stackRect.top + stackRect.height * 0.5;
  const targets: Record<string, PileCardScreenTarget> = {};
  cards.forEach((card, depthIndex) => {
    const noteId = card.dataset.noteId;
    if (!noteId) return;
    const offsetX = Number(
      useHover ? (card.dataset.pileHx ?? card.dataset.pileX ?? 0) : (card.dataset.pileX ?? 0),
    );
    const offsetY = Number(
      useHover ? (card.dataset.pileHy ?? card.dataset.pileY ?? 0) : (card.dataset.pileY ?? 0),
    );
    const rotDeg = Number(
      useHover
        ? (card.dataset.pileHrot ?? card.dataset.pileRot ?? 0)
        : (card.dataset.pileRot ?? 0),
    );
    const fallbackRect = card.getBoundingClientRect();
    const width = card.offsetWidth > 0 ? card.offsetWidth : fallbackRect.width;
    const height = card.offsetHeight > 0 ? card.offsetHeight : fallbackRect.height;
    targets[noteId] = {
      noteId,
      clientX: stackCenterX + (Number.isFinite(offsetX) ? offsetX : 0),
      clientY: stackCenterY + (Number.isFinite(offsetY) ? offsetY : 0),
      width: Number.isFinite(width) && width > 0 ? width : 214,
      height: Number.isFinite(height) && height > 0 ? height : 140,
      rotDeg: Number.isFinite(rotDeg) ? rotDeg : 0,
      depthIndex,
    };
  });
  return Object.keys(targets).length ? targets : null;
}

function measurePileScreenOrigin(
  stackElement: Element | null | undefined,
  kind: "notes" | "ids",
  indentRect: IndentRect | null,
): PileScreenOrigin {
  if (stackElement instanceof HTMLElement) {
    const rect = stackElement.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const cards = stackElement.querySelectorAll<HTMLElement>(".archive-pile-card");
      const topCard = cards.length ? cards[cards.length - 1] : null;
      const cardRect = topCard?.getBoundingClientRect();
      return {
        x: rect.left + rect.width * 0.5,
        y: rect.top + rect.height * 0.5,
        cardWidth:
          topCard && topCard.offsetWidth > 0
            ? topCard.offsetWidth
            : cardRect && cardRect.width > 0
              ? cardRect.width
              : null,
        cardHeight:
          topCard && topCard.offsetHeight > 0
            ? topCard.offsetHeight
            : cardRect && cardRect.height > 0
              ? cardRect.height
              : null,
      };
    }
  }
  const baseLeft = indentRect?.left ?? 0;
  const baseTop = indentRect?.top ?? 0;
  const baseWidth = indentRect?.width ?? window.innerWidth;
  const baseHeight = indentRect?.height ?? window.innerHeight;
  return {
    x: baseLeft + baseWidth * (kind === "notes" ? 0.27 : 0.73),
    y: baseTop + baseHeight * 0.48,
    cardWidth: null,
    cardHeight: null,
  };
}

function measureCardPileFlight(
  card: HTMLElement,
  origin: PileScreenOrigin,
  fallbackScale: number,
) {
  const rect = card.getBoundingClientRect();
  const current = readCurrentTranslation(card);
  const pose = readElementRestingPose(card);
  const deltaX = origin.x - (rect.left + rect.width * 0.5);
  const deltaY = origin.y - (rect.top + rect.height * 0.5);
  const originX = current.x + deltaX;
  const originY = current.y + deltaY;
  const baseWidth = card.offsetWidth || rect.width || 180;
  const scaleFromOrigin =
    origin.cardWidth && baseWidth > 0
      ? Math.max(0.62, Math.min(1.06, origin.cardWidth / baseWidth))
      : fallbackScale;
  return {
    card,
    pose,
    originX,
    originY,
    scaleFromOrigin,
    distance: Math.hypot(deltaX, deltaY),
  };
}

function getArchiveWellScreenMetrics(
  scene: any,
  indentRect: IndentRect | null,
): ArchiveWellMetrics {
  const projected = scene?.diagnostics?.()?.archive;
  const seat = projected?.seat;
  const previewWidth =
    Number.isFinite(projected?.previewWidth) && projected.previewWidth > 0
      ? projected.previewWidth
      : null;
  const previewHeight =
    Number.isFinite(projected?.previewHeight) && projected.previewHeight > 0
      ? projected.previewHeight
      : null;
  if (seat && Number.isFinite(seat.x) && Number.isFinite(seat.y)) {
    return { x: seat.x, y: seat.y, previewWidth, previewHeight };
  }
  if (
    projected &&
    Number.isFinite(projected.x) &&
    Number.isFinite(projected.y)
  ) {
    return { x: projected.x, y: projected.y, previewWidth, previewHeight };
  }
  const wellElement = document.querySelector(".archive-well-2d");
  if (wellElement instanceof HTMLElement) {
    const rect = wellElement.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left + rect.width * 0.5,
        y: rect.top + rect.height * 0.46,
        previewWidth: rect.width * 0.68,
        previewHeight: rect.height * 0.54,
      };
    }
  }
  if (indentRect) {
    return {
      x: indentRect.left + indentRect.width * 0.86,
      y: indentRect.top + indentRect.height * 0.84,
      previewWidth: null,
      previewHeight: null,
    };
  }
  return {
    x: window.innerWidth * 0.86,
    y: window.innerHeight * 0.84,
    previewWidth: null,
    previewHeight: null,
  };
}

function readCurrentTranslation(element: HTMLElement): { x: number; y: number } {
  const raw = getComputedStyle(element).transform;
  if (!raw || raw === "none") return { x: 0, y: 0 };
  try {
    const matrix = new DOMMatrix(raw);
    return {
      x: Number.isFinite(matrix.m41) ? matrix.m41 : 0,
      y: Number.isFinite(matrix.m42) ? matrix.m42 : 0,
    };
  } catch {
    return { x: 0, y: 0 };
  }
}

function readElementRestingPose(element: HTMLElement): {
  x: number;
  y: number;
  rot: number;
} {
  const rawX = Number(element.dataset.pileX ?? 0);
  const rawY = Number(element.dataset.pileY ?? 0);
  const rawRot = Number(element.dataset.pileRot ?? element.dataset.cardRot ?? 0);
  return {
    x: Number.isFinite(rawX) ? rawX : 0,
    y: Number.isFinite(rawY) ? rawY : 0,
    rot: Number.isFinite(rawRot) ? rawRot : 0,
  };
}

function measureCardWellFlight(
  card: HTMLElement,
  well: ArchiveWellMetrics,
  fallbackScale: number,
) {
  const rect = card.getBoundingClientRect();
  const current = readCurrentTranslation(card);
  const pose = readElementRestingPose(card);
  const deltaX = well.x - (rect.left + rect.width * 0.5);
  const deltaY = well.y - (rect.top + rect.height * 0.5);
  const wellX = current.x + deltaX;
  const wellY = current.y + deltaY;
  const baseWidth = card.offsetWidth || rect.width || 180;
  const scaleFromWell =
    well.previewWidth && baseWidth > 0
      ? Math.max(0.32, Math.min(0.74, well.previewWidth / baseWidth))
      : fallbackScale;
  return {
    card,
    pose,
    wellX,
    wellY,
    scaleFromWell,
    distance: Math.hypot(deltaX, deltaY),
  };
}

function stripArchivePreview(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>*\-\s]+/gm, "")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatArchiveTime(iso: string | null | undefined): string {
  if (!iso) return "--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--";
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function ArchiveDrawer({
  store,
  sheetStore,
  notes,
  scene = null,
  lighting = null,
  shellKind = "counter3d",
  terminalMode = null,
  terminalPalette = null,
  noteNoun = "便签",
  onClose,
  onInspect,
  userId,
  role,
  members = [],
  demo = false,
  readOnly = false,
  onRoll,
  indentRect = null,
  exiting = false,
  initialCardKey = null,
  openSeq,
  onOpenDossier,
  onOpenDossierCreate,
  onReturnToDossier,
  returnDossierLabel = "← 返回原档案",
}: {
  store: BoardStore;
  sheetStore: SheetStore;
  notes: Note[];
  scene?: any;
  lighting?: any;
  shellKind?: "counter3d" | "terminal2d";
  terminalMode?: "green" | "amber" | "ice" | null;
  terminalPalette?: Record<string, string> | null;
  noteNoun?: string;
  onClose: () => void;
  onInspect: (id: string) => void;
  userId: string;
  role: string;
  members?: readonly SheetMemberOption[];
  demo?: boolean;
  readOnly?: boolean;
  onRoll: (payload: SheetRollPayload) => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
  initialCardKey?: string | null;
  openSeq?: number;
  onOpenDossier?: (sheetId: string, fromCardKey?: string | null) => void;
  onOpenDossierCreate?: () => void;
  onReturnToDossier?: () => void;
  returnDossierLabel?: string;
}) {
  const isTerminalShell = shellKind === "terminal2d";
  const use3dNotePile = Boolean(scene?.setArchiveView) && !isTerminalShell;
  const tabletopLightingValue = useMemo(
    () => ({ scene: isTerminalShell ? null : scene, lighting }),
    [isTerminalShell, scene, lighting],
  );
  const activeTerminalMode =
    terminalMode ?? scene?.ctx?.surfaceInk?.terminalMode ?? null;
  const activeTerminalPalette =
    terminalPalette ?? scene?.ctx?.surfaceInk?.terminalPalette ?? null;
  const sheetSnapshot = useSyncExternalStore(
    sheetStore.subscribe,
    sheetStore.getSnapshot,
    sheetStore.getSnapshot,
  );
  const effectiveSheetRole: SheetRole =
    demo && sheetSnapshot.previewRole
      ? sheetSnapshot.previewRole
      : (role as SheetRole);
  const idCards = useMemo(
    () => visibleIdCards(sheetSnapshot.sheets, effectiveSheetRole),
    [sheetSnapshot.sheets, effectiveSheetRole],
  );
  const issuedIdCards = useMemo(
    () => flattenIssuedCards(sheetSnapshot.sheets, effectiveSheetRole),
    [sheetSnapshot.sheets, effectiveSheetRole],
  );
  const [viewState, setViewState] = useState<{
    view: ArchiveView;
    from: ArchiveView | null;
    seq: number;
  }>(() => ({
    view: initialCardKey ? "ids" : "piles",
    from: null,
    seq: 0,
  }));
  const view = viewState.view;
  const setView = (nextView: ArchiveView, from: ArchiveView | null = null) => {
    setViewState((prev) => ({
      view: nextView,
      from,
      seq: prev.seq + 1,
    }));
  };
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(() => {
    if (!initialCardKey) return null;
    return parseIssuedCardInstanceKey(initialCardKey).sheetId;
  });
  const [selectedCardKey, setSelectedCardKey] = useState<string | null>(
    initialCardKey,
  );
  const [returnDossierCardKey, setReturnDossierCardKey] = useState<
    string | null
  >(() => (onReturnToDossier ? initialCardKey : null));
  const [focusSheetId, setFocusSheetId] = useState<string | null>(
    initialCardKey,
  );
  const [cardEditMode, setCardEditMode] = useState(false);
  const cardExitEditRef = useRef<(() => boolean) | null>(null);
  const prevOpenSeqRef = useRef<number | undefined>(openSeq);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [hasFocusedInput, setHasFocusedInput] = useState(false);
  void noteNoun;
  const hasDismissStack = useHasDismissStackProvider();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [notePileHovered, setNotePileHovered] = useState(false);
  const pilesStageRef = useRef<HTMLDivElement | null>(null);
  const idPanelRef = useRef<HTMLDivElement | null>(null);
  const notesGrid2dRef = useRef<HTMLDivElement | null>(null);
  const wellOriginRef = useRef<ArchiveWellMetrics | null>(null);
  const notePileOriginRef = useRef<PileScreenOrigin | null>(null);
  const notePileCardTargetsRef = useRef<Record<string, PileCardScreenTarget> | null>(
    null,
  );
  const idPileOriginRef = useRef<PileScreenOrigin | null>(null);
  const shouldFlyIdsRef = useRef(false);
  const shouldFlyNotesRef = useRef(false);
  const lastArchiveSyncSeqRef = useRef(-1);
  const gatheringSeqRef = useRef(-1);
  const landedSeqRef = useRef(-1);
  const revealNotePileRef = useRef<(() => void) | null>(null);
  const returningIdRectsRef = useRef<
    Map<string, { x: number; y: number; width: number; rot: number }> | null
  >(null);
  const returningNoteRectsRef = useRef<
    Map<string, { x: number; y: number; width: number; rot: number }> | null
  >(null);
  const returningVisibleNoteIdsRef = useRef<Set<string> | null>(null);

  const openNotesFromPile = () => {
    const stackEl = pilesStageRef.current?.querySelector(
      ".archive-pile-stack--notes",
    );
    const hovered =
      notePileHovered ||
      Boolean(
        stackEl?.closest(".archive-pile-zone")?.matches(":hover, :focus-visible"),
      );
    notePileOriginRef.current = measurePileScreenOrigin(
      stackEl,
      "notes",
      indentRect,
    );
    notePileCardTargetsRef.current = measureNotePileCardTargets(stackEl, {
      useHover: hovered,
    });
    setNotePileHovered(false);
    shouldFlyNotesRef.current = true;
    setView("notes", "piles");
  };

  const openIdsFromPile = () => {
    const stackEl = pilesStageRef.current?.querySelector(
      ".archive-pile-stack--ids",
    );
    idPileOriginRef.current = measurePileScreenOrigin(
      stackEl,
      "ids",
      indentRect,
    );
    shouldFlyIdsRef.current = true;
    setView("ids", "piles");
  };

  const returnToPiles = (from: "notes" | "ids") => {
    if (from === "notes" && !isTerminalShell) {
      returningVisibleNoteIdsRef.current = new Set(pageItems.map((note) => note.id));
      if (!scene && notesGrid2dRef.current) {
        const rectMap = new Map<
          string,
          { x: number; y: number; width: number; rot: number }
        >();
        const cardEls = notesGrid2dRef.current.querySelectorAll<HTMLElement>(
          ".archive-physical-card",
        );
        cardEls.forEach((el) => {
          const noteId = el.dataset.noteId;
          if (!noteId) return;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          rectMap.set(noteId, {
            x: rect.left + rect.width * 0.5,
            y: rect.top + rect.height * 0.5,
            width: el.offsetWidth || rect.width,
            rot: Number(el.dataset.cardRot ?? 0) || 0,
          });
        });
        returningNoteRectsRef.current = rectMap.size ? rectMap : null;
      } else {
        returningNoteRectsRef.current = null;
      }
    } else {
      returningVisibleNoteIdsRef.current = null;
      returningNoteRectsRef.current = null;
    }
    if (from === "ids" && idPanelRef.current && !isTerminalShell) {
      const rectMap = new Map<
        string,
        { x: number; y: number; width: number; rot: number }
      >();
      const cardEls = idPanelRef.current.querySelectorAll<HTMLElement>(
        ".archive-id-card-button",
      );
      cardEls.forEach((el) => {
        const sheetId = el.dataset.sheetId;
        if (!sheetId) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        rectMap.set(sheetId, {
          x: rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.5,
          width: el.offsetWidth || rect.width,
          rot: Number(el.dataset.cardRot ?? 0) || 0,
        });
      });
      returningIdRectsRef.current = rectMap.size ? rectMap : null;
    } else {
      returningIdRectsRef.current = null;
    }
    setSettingsOpen(false);
    setCreateOpen(false);
    setCardEditMode(false);
    setSelectedSheetId(null);
    setSelectedCardKey(null);
    setReturnDossierCardKey(null);
    setView("piles", from);
  };

  const activeIssuedCard = useMemo(() => {
    if (isTerminalShell || !selectedCardKey) return null;
    return (
      issuedIdCards.find((item) => item.instanceKey === selectedCardKey) ?? null
    );
  }, [isTerminalShell, issuedIdCards, selectedCardKey]);

  const activeSheet = useMemo(
    () => {
      if (!isTerminalShell) {
        return activeIssuedCard?.dossier ?? null;
      }
      return selectedSheetId
        ? (idCards.find((sheet) => sheet.id === selectedSheetId) ?? null)
        : null;
    },
    [isTerminalShell, activeIssuedCard, idCards, selectedSheetId],
  );

  useEffect(() => {
    if (!activeSheet) {
      setCardEditMode(false);
      cardExitEditRef.current = null;
    }
  }, [activeSheet]);

  useEffect(() => {
    if (isTerminalShell && selectedSheetId && !activeSheet) {
      setSelectedSheetId(null);
    }
    if (!isTerminalShell && selectedCardKey && !activeIssuedCard) {
      setSelectedCardKey(null);
      setSelectedSheetId(null);
      setReturnDossierCardKey(null);
    }
  }, [
    isTerminalShell,
    selectedSheetId,
    activeSheet,
    selectedCardKey,
    activeIssuedCard,
  ]);

  useEffect(() => {
    if (!initialCardKey || isTerminalShell) return;
    const parsed = parseIssuedCardInstanceKey(initialCardKey);
    setSettingsOpen(false);
    setCreateOpen(false);
    setCardEditMode(false);
    setView("ids", null);
    setSelectedCardKey(initialCardKey);
    setSelectedSheetId(parsed.sheetId);
    setFocusSheetId(initialCardKey);
    setReturnDossierCardKey(onReturnToDossier ? initialCardKey : null);
    sheetStore.selectSheet(parsed.sheetId);
  }, [initialCardKey, isTerminalShell, sheetStore, onReturnToDossier]);

  useEffect(() => {
    if (openSeq === undefined || prevOpenSeqRef.current === openSeq) return;
    prevOpenSeqRef.current = openSeq;
    setSettingsOpen(false);
    setCreateOpen(false);
    setCardEditMode(false);
    if (initialCardKey && !isTerminalShell) {
      const parsed = parseIssuedCardInstanceKey(initialCardKey);
      setView("ids", null);
      setSelectedCardKey(initialCardKey);
      setSelectedSheetId(parsed.sheetId);
      setFocusSheetId(initialCardKey);
      setReturnDossierCardKey(onReturnToDossier ? initialCardKey : null);
      sheetStore.selectSheet(parsed.sheetId);
    } else if (!initialCardKey) {
      setSelectedCardKey(null);
      setSelectedSheetId(null);
      setReturnDossierCardKey(null);
      setView("piles", null);
    }
  }, [openSeq, initialCardKey, isTerminalShell, sheetStore, onReturnToDossier]);

  useEffect(() => {
    sheetStore.setDrawerOpen(!exiting && view === "ids");
    return () => {
      sheetStore.setDrawerOpen(false);
    };
  }, [sheetStore, exiting, view]);

  useEffect(() => {
    const preloadTargets = isTerminalShell
      ? idCards
      : issuedIdCards.map((item) => item.projectedSheet);
    if (!preloadTargets.length) return;
    preloadSheetCardAssets(preloadTargets);
    if (preloadTargets.some((sheet) => resolveCainIdCard(sheet))) {
      preloadCainBlasphemyThumbs();
    }
  }, [isTerminalShell, idCards, issuedIdCards]);

  const realtimeDegraded =
    !demo &&
    (sheetSnapshot.realtimeStatus === "reconnecting" ||
      sheetSnapshot.realtimeStatus === "offline" ||
      sheetSnapshot.realtimeStatus === "error");

  const allArchived = useMemo(() => sortArchivedNotes(notes), [notes]);
  const totalArchived = allArchived.length;
  const notePileItems = useMemo(
    () => allArchived.slice(0, NOTE_PILE_POSES.length).reverse(),
    [allArchived],
  );
  const notePileIds = useMemo(
    () => notePileItems.map((note) => note.id),
    [notePileItems],
  );
  const notePileIdsKey = notePileIds.join(",");
  const archiveIndexMap = useMemo(
    () => new Map(allArchived.map((note, idx) => [note.id, idx + 1])),
    [allArchived],
  );

  const archived = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allArchived.filter((n) => {
      const readable = canReadNote(n, userId, role);
      if (
        filter &&
        (!readable || !n.capabilities.some((c) => c.enabled && c.type === filter))
      )
        return false;
      if (!q) return true;
      if (!readable) return false;
      const code = `a${String(archiveIndexMap.get(n.id) ?? 0).padStart(2, "0")}`;
      const text = `${code} ${n.title} ${n.body}`.toLowerCase();
      return text.includes(q);
    });
  }, [allArchived, archiveIndexMap, query, filter, userId, role]);

  const pageSize = isTerminalShell ? TERMINAL_PAGE_SIZE : PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(archived.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = useMemo(
    () => archived.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [archived, safePage, pageSize],
  );
  const visibleIdsKey = pageItems.map((n) => n.id).join(",");

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  useEffect(() => {
    if (view !== "piles" || exiting) setNotePileHovered(false);
  }, [view, exiting]);

  // Sync visible archived note IDs directly to the 3D WebGPU tabletop pile & grid
  useLayoutEffect(() => {
    if (!scene?.setArchiveView) return;
    if (exiting) {
      lastArchiveSyncSeqRef.current = -1;
      const shouldDelayPreview =
        !prefersReducedMotion() &&
        !isTerminalShell &&
        ((view === "piles" && (!use3dNotePile || notePileIds.length === 0)) ||
          (view === "ids" && !activeSheet));
      scene.setArchiveView(false, null, {
        delayPreviewMs: shouldDelayPreview ? 230 : 0,
      });
      return;
    }
    if (isTerminalShell) {
      scene.setArchiveView(true, []);
      return;
    }
    if (view === "notes") {
      lastArchiveSyncSeqRef.current = viewState.seq;
      const origin = notePileOriginRef.current;
      const originCards = notePileCardTargetsRef.current;
      scene.setArchiveView(
        true,
        pageItems.map((note) => note.id),
        {
          layout: "grid",
          origin: origin
            ? {
                clientX: origin.x,
                clientY: origin.y,
                fromPile: true,
                cards: originCards ?? undefined,
              }
            : { fromPile: true, cards: originCards ?? undefined },
        },
      );
      return;
    }
    if (view === "piles" && use3dNotePile) {
      const noteStackEl = pilesStageRef.current?.querySelector<HTMLElement>(
        ".archive-pile-stack--notes",
      );
      if (noteStackEl) {
        notePileOriginRef.current = measurePileScreenOrigin(
          noteStackEl,
          "notes",
          indentRect,
        );
        notePileCardTargetsRef.current = measureNotePileCardTargets(noteStackEl, {
          useHover: false,
        });
      }
      if (notePileIds.length === 0) {
        lastArchiveSyncSeqRef.current = viewState.seq;
        scene.setArchiveView(true, [], { layout: "pile", immediate: true });
        return;
      }
      const isTransition = lastArchiveSyncSeqRef.current !== viewState.seq;
      lastArchiveSyncSeqRef.current = viewState.seq;
      const enterFrom = isTransition
        ? viewState.from === "notes"
          ? "grid"
          : viewState.from === "ids"
            ? "left"
            : "well"
        : "pile";
      scene.setArchiveView(true, notePileIds, {
        layout: "pile",
        cards: notePileCardTargetsRef.current ?? undefined,
        enterFrom,
        animate: !prefersReducedMotion(),
      });
      return;
    }
    if (view === "ids" && use3dNotePile) {
      if (lastArchiveSyncSeqRef.current !== viewState.seq) {
        lastArchiveSyncSeqRef.current = viewState.seq;
        scene.setArchiveView(true, [], {
          exitTo: "left",
          animate: !prefersReducedMotion(),
        });
      }
      return;
    }
    const isReturningFromNotes =
      view === "piles" &&
      viewState.from === "notes" &&
      !isTerminalShell &&
      !prefersReducedMotion();
    if (isReturningFromNotes) {
      if (gatheringSeqRef.current === viewState.seq) return;
      gatheringSeqRef.current = viewState.seq;
      const target = notePileOriginRef.current;
      const targetCards = notePileCardTargetsRef.current;
      scene.setArchiveView(true, [], {
        target: target
          ? {
              clientX: target.x,
              clientY: target.y,
              fromPile: true,
              cards: targetCards ?? undefined,
            }
          : { fromPile: true, cards: targetCards ?? undefined },
        onLanded: () => {
          revealNotePileRef.current?.();
        },
      });
      return;
    }
    scene.setArchiveView(true, []);
  }, [
    scene,
    use3dNotePile,
    visibleIdsKey,
    notePileIdsKey,
    exiting,
    view,
    viewState.from,
    viewState.seq,
    isTerminalShell,
    activeSheet,
  ]);

  useLayoutEffect(() => {
    if (
      !use3dNotePile ||
      view !== "piles" ||
      exiting ||
      notePileIds.length === 0
    ) {
      return;
    }
    const noteStackEl = pilesStageRef.current?.querySelector<HTMLElement>(
      ".archive-pile-stack--notes",
    );
    if (!noteStackEl) return;
    const targets = measureNotePileCardTargets(noteStackEl, {
      useHover: notePileHovered,
    });
    if (targets) {
      scene?.setArchivePileTargets?.(targets);
    }
  }, [
    use3dNotePile,
    scene,
    view,
    exiting,
    notePileHovered,
    notePileIdsKey,
    indentRect?.left,
    indentRect?.top,
    indentRect?.width,
    indentRect?.height,
  ]);

  useEffect(() => {
    return () => {
      scene?.setArchiveView?.(false);
    };
  }, [scene]);

  useLayoutEffect(() => {
    if (isTerminalShell || prefersReducedMotion()) return;
    if (view !== "piles" || exiting) return;
    const container = pilesStageRef.current;
    if (!container) return;
    const noteCards = Array.from(
      container.querySelectorAll<HTMLElement>(
        ".archive-pile-stack--notes .archive-pile-card",
      ),
    );
    const idCardEls = Array.from(
      container.querySelectorAll<HTMLElement>(
        ".archive-pile-stack--ids .archive-pile-card",
      ),
    );
    const cards = [...noteCards, ...idCardEls];
    const labels = Array.from(
      container.querySelectorAll<HTMLElement>(
        ".archive-pile-meta, .archive-pile-empty",
      ),
    );
    if (!cards.length && !labels.length) return;
    const well = getArchiveWellScreenMetrics(scene, indentRect);
    wellOriginRef.current = well;
    tweenEngine.killTweensOf(cards);
    tweenEngine.killTweensOf(labels);

    const noteStackEl = container.querySelector<HTMLElement>(
      ".archive-pile-stack--notes",
    );
    const noteZoneEl = container.querySelector<HTMLElement>(
      ".archive-pile-zone--notes",
    );
    const idStackEl = container.querySelector<HTMLElement>(
      ".archive-pile-stack--ids",
    );
    if (noteStackEl) {
      notePileOriginRef.current = measurePileScreenOrigin(
        noteStackEl,
        "notes",
        indentRect,
      );
      notePileCardTargetsRef.current = measureNotePileCardTargets(noteStackEl, {
        useHover: false,
      });
    }
    if (idStackEl) {
      idPileOriginRef.current = measurePileScreenOrigin(
        idStackEl,
        "ids",
        indentRect,
      );
    }

    const returningFrom = viewState.from;
    if (returningFrom === "notes" || returningFrom === "ids") {
      if (returningFrom === "notes") {
        const waitingFor3d =
          !use3dNotePile &&
          Boolean(scene?.setArchiveView) &&
          noteCards.length > 0 &&
          landedSeqRef.current !== viewState.seq;
        let fallbackTimer: number | null = null;
        if (waitingFor3d && noteStackEl) {
          const visibleSet = returningVisibleNoteIdsRef.current;
          const allPileCardsMatched =
            Boolean(visibleSet) &&
            noteCards.every((card) => {
              const noteId = card.dataset.noteId;
              return Boolean(noteId && visibleSet?.has(noteId));
            });
          // Keep the DOM note pile invisible until the 3D note cards finish gathering onto it
          noteStackEl.style.opacity = "0";
          if (noteZoneEl) noteZoneEl.style.pointerEvents = "none";
          const reveal = () => {
            if (fallbackTimer !== null) {
              window.clearTimeout(fallbackTimer);
              fallbackTimer = null;
            }
            landedSeqRef.current = viewState.seq;
            revealNotePileRef.current = null;
            if (noteZoneEl) noteZoneEl.style.pointerEvents = "";
            if (allPileCardsMatched) {
              noteStackEl.style.opacity = "";
            } else {
              tweenEngine.fromTo(
                noteStackEl,
                { opacity: 0 },
                {
                  opacity: 1,
                  duration: 0.16,
                  ease: "power2.out",
                  clearProps: "opacity",
                },
              );
            }
          };
          revealNotePileRef.current = reveal;
          fallbackTimer = window.setTimeout(reveal, 900);
        } else if (!scene && noteCards.length > 0) {
          const prevRects = returningNoteRectsRef.current;
          container.classList.add("is-flying");
          let remaining = noteCards.length;
          noteCards.forEach((card, idx) => {
            const pose = readElementRestingPose(card);
            const noteId = card.dataset.noteId;
            const prev = noteId ? prevRects?.get(noteId) : undefined;
            if (prev) {
              const rect = card.getBoundingClientRect();
              const current = readCurrentTranslation(card);
              const startX = current.x + (prev.x - (rect.left + rect.width * 0.5));
              const startY = current.y + (prev.y - (rect.top + rect.height * 0.5));
              const baseW = card.offsetWidth || rect.width || 180;
              const startScale = Math.max(
                0.75,
                Math.min(1.4, prev.width / baseW),
              );
              tweenEngine.fromTo(
                card,
                {
                  x: startX,
                  y: startY,
                  scale: startScale,
                  rotation: prev.rot,
                  opacity: 1,
                },
                {
                  x: pose.x,
                  y: pose.y,
                  scale: 1,
                  rotation: pose.rot,
                  opacity: 1,
                  duration: 0.34,
                  delay: idx * 0.016,
                  ease: "power3.inOut",
                  clearProps: "transform,opacity",
                  onComplete: () => {
                    remaining -= 1;
                    if (remaining <= 0) {
                      container.classList.remove("is-flying");
                    }
                  },
                },
              );
            } else {
              remaining -= 1;
              if (remaining <= 0) {
                container.classList.remove("is-flying");
              }
            }
          });
        }
        if (idCardEls.length) {
          tweenEngine.fromTo(
            idCardEls,
            { opacity: 0 },
            {
              opacity: 1,
              duration: 0.24,
              ease: "power2.out",
              clearProps: "opacity",
            },
          );
        }
        if (labels.length) {
          tweenEngine.fromTo(
            labels,
            { opacity: 0, y: 6 },
            {
              opacity: 1,
              y: 0,
              duration: 0.24,
              delay: waitingFor3d || use3dNotePile ? 0.1 : 0.04,
              ease: "power2.out",
              clearProps: "transform,opacity",
            },
          );
        }
        return () => {
          if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
          revealNotePileRef.current = null;
          if (noteStackEl) {
            tweenEngine.killTweensOf(noteStackEl);
            noteStackEl.style.opacity = "";
          }
          if (noteZoneEl) noteZoneEl.style.pointerEvents = "";
          tweenEngine.killTweensOf(cards);
          tweenEngine.killTweensOf(labels);
          container.classList.remove("is-flying");
        };
      }

      // Returning from IDs -> gather visible ID cards back from their grid positions into the right pile
      const prevRects = returningIdRectsRef.current;
      if (idCardEls.length) {
        container.classList.add("is-flying");
        let remaining = idCardEls.length;
        idCardEls.forEach((card, idx) => {
          const pose = readElementRestingPose(card);
          const sheetId = card.dataset.sheetId;
          const prev = sheetId ? prevRects?.get(sheetId) : undefined;
          if (prev) {
            const rect = card.getBoundingClientRect();
            const current = readCurrentTranslation(card);
            const startX = current.x + (prev.x - (rect.left + rect.width * 0.5));
            const startY = current.y + (prev.y - (rect.top + rect.height * 0.5));
            const baseW = card.offsetWidth || rect.width || 180;
            const startScale = Math.max(
              0.75,
              Math.min(1.4, prev.width / baseW),
            );
            tweenEngine.fromTo(
              card,
              {
                x: startX,
                y: startY,
                scale: startScale,
                rotation: prev.rot,
                opacity: 1,
              },
              {
                x: pose.x,
                y: pose.y,
                scale: 1,
                rotation: pose.rot,
                opacity: 1,
                duration: 0.36,
                delay: idx * 0.02,
                ease: "power3.inOut",
                clearProps: "transform,opacity",
                onUpdate: () => scene?.tabletopLighting?.repaintCards?.(),
                onComplete: () => {
                  scene?.tabletopLighting?.repaintCards?.(true);
                  remaining -= 1;
                  if (remaining <= 0) {
                    container.classList.remove("is-flying");
                  }
                },
              },
            );
          } else {
            tweenEngine.fromTo(
              card,
              {
                x: pose.x * 1.15,
                y: pose.y * 1.15,
                scale: 1.04,
                rotation: pose.rot * 0.7,
                opacity: 0.72,
              },
              {
                x: pose.x,
                y: pose.y,
                scale: 1,
                rotation: pose.rot,
                opacity: 1,
                duration: 0.28,
                delay: idx * 0.02,
                ease: "power2.out",
                clearProps: "transform,opacity",
                onUpdate: () => scene?.tabletopLighting?.repaintCards?.(),
                onComplete: () => {
                  scene?.tabletopLighting?.repaintCards?.(true);
                  remaining -= 1;
                  if (remaining <= 0) {
                    container.classList.remove("is-flying");
                  }
                },
              },
            );
          }
        });
      }
      if (!use3dNotePile && noteCards.length) {
        tweenEngine.fromTo(
          noteCards,
          { opacity: 0 },
          {
            opacity: 1,
            duration: 0.24,
            ease: "power2.out",
            clearProps: "opacity",
          },
        );
      }
      if (labels.length) {
        tweenEngine.fromTo(
          labels,
          { opacity: 0, y: 6 },
          {
            opacity: 1,
            y: 0,
            duration: 0.24,
            delay: 0.08,
            ease: "power2.out",
            clearProps: "transform,opacity",
          },
        );
      }
      return () => {
        tweenEngine.killTweensOf(cards);
        tweenEngine.killTweensOf(labels);
        container.classList.remove("is-flying");
      };
    }

    if (cards.length) {
      const noteMetrics = use3dNotePile
        ? []
        : noteCards.map((card, idx) => ({
            ...measureCardWellFlight(card, well, 0.44),
            delay: (noteCards.length - 1 - idx) * 0.036,
            startOpacity: idx === noteCards.length - 1 ? 0.94 : 0.8,
          }));
      const idMetrics = idCardEls.map((card, idx) => ({
        ...measureCardWellFlight(card, well, 0.42),
        delay: 0.02 + (idCardEls.length - 1 - idx) * 0.036,
        startOpacity: idx === idCardEls.length - 1 ? 0.92 : 0.78,
      }));
      const metrics = [...noteMetrics, ...idMetrics];
      if (metrics.length || (use3dNotePile && notePileIds.length > 0)) {
        playSound("polaroid.shuffle", { pan: 0.25 });
      }
      if (metrics.length) {
        container.classList.add("is-flying");
        let remaining = metrics.length;
        metrics.forEach(
          ({ card, pose, wellX, wellY, scaleFromWell, delay, startOpacity }) => {
            tweenEngine.fromTo(
              card,
              {
                x: wellX,
                y: wellY,
                scale: scaleFromWell,
                rotation: 0,
                opacity: startOpacity,
              },
              {
                x: pose.x,
                y: pose.y,
                scale: 1,
                rotation: pose.rot,
                opacity: 1,
                duration: 0.5,
                delay,
                ease: "power3.out",
                clearProps: "transform,opacity",
                onUpdate: () => scene?.tabletopLighting?.repaintCards?.(),
                onComplete: () => {
                  scene?.tabletopLighting?.repaintCards?.(true);
                  remaining -= 1;
                  if (remaining <= 0) {
                    container.classList.remove("is-flying");
                  }
                },
              },
            );
          },
        );
      }
    }
    if (labels.length) {
      tweenEngine.fromTo(
        labels,
        { opacity: 0, y: 10 },
        {
          opacity: 1,
          y: 0,
          duration: 0.34,
          delay: cards.length ? 0.22 : 0.08,
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    }
    return () => {
      tweenEngine.killTweensOf(cards);
      tweenEngine.killTweensOf(labels);
      container.classList.remove("is-flying");
    };
  }, [view, viewState.from, viewState.seq, exiting, isTerminalShell, scene]);

  useLayoutEffect(() => {
    if (isTerminalShell || prefersReducedMotion()) return;
    if (view !== "ids" || activeSheet || exiting) return;
    if (!shouldFlyIdsRef.current) return;
    const container = idPanelRef.current;
    if (!container) return;
    const cards = Array.from(
      container.querySelectorAll<HTMLElement>(".archive-id-card-button"),
    );
    if (!cards.length) return;
    const origin =
      idPileOriginRef.current ??
      measurePileScreenOrigin(null, "ids", indentRect);
    tweenEngine.killTweensOf(cards);
    const metrics = cards.map((card) =>
      measureCardPileFlight(card, origin, 0.86),
    );
    shouldFlyIdsRef.current = false;
    container.classList.add("is-flying");
    playSound("polaroid.shuffle", { pan: 0.2 });
    let remaining = metrics.length;
    metrics.forEach(
      ({ card, pose, originX, originY, scaleFromOrigin }, index) => {
        const pilePose =
          ID_PILE_POSES[ID_PILE_POSES.length - 1 - (index % ID_PILE_POSES.length)];
        tweenEngine.fromTo(
          card,
          {
            x: originX + (pilePose?.x ?? 0) * 0.28,
            y: originY + (pilePose?.y ?? 0) * 0.28,
            scale: scaleFromOrigin,
            rotation: pilePose?.rot ?? 0,
            opacity: 0.92,
          },
          {
            x: pose.x,
            y: pose.y,
            scale: 1,
            rotation: pose.rot,
            opacity: 1,
            duration: 0.46,
            delay: Math.min(index, 7) * 0.034,
            ease: "power3.out",
            clearProps: "transform,opacity",
            onUpdate: () => scene?.tabletopLighting?.repaintCards?.(),
            onComplete: () => {
              scene?.tabletopLighting?.repaintCards?.(true);
              remaining -= 1;
              if (remaining <= 0) {
                container.classList.remove("is-flying");
              }
            },
          },
        );
      },
    );
    return () => {
      tweenEngine.killTweensOf(cards);
      container.classList.remove("is-flying");
    };
  }, [view, activeSheet, exiting, isTerminalShell, scene]);

  useLayoutEffect(() => {
    if (isTerminalShell || scene || prefersReducedMotion()) return;
    if (view !== "notes" || exiting) return;
    if (!shouldFlyNotesRef.current) return;
    const container = notesGrid2dRef.current;
    if (!container) return;
    const cards = Array.from(
      container.querySelectorAll<HTMLElement>(".archive-physical-card"),
    );
    if (!cards.length) return;
    const origin =
      notePileOriginRef.current ??
      measurePileScreenOrigin(null, "notes", indentRect);
    tweenEngine.killTweensOf(cards);
    const metrics = cards.map((card) =>
      measureCardPileFlight(card, origin, 0.86),
    );
    container.classList.add("is-flying");
    playSound("polaroid.shuffle", { pan: -0.2 });
    let remaining = metrics.length;
    metrics.forEach(
      ({ card, pose, originX, originY, scaleFromOrigin }, index) => {
        const pilePose =
          NOTE_PILE_POSES[
            NOTE_PILE_POSES.length - 1 - (index % NOTE_PILE_POSES.length)
          ];
        tweenEngine.fromTo(
          card,
          {
            x: originX + (pilePose?.x ?? 0) * 0.28,
            y: originY + (pilePose?.y ?? 0) * 0.28,
            scale: scaleFromOrigin,
            rotation: pilePose?.rot ?? 0,
            opacity: 0.92,
          },
          {
            x: pose.x,
            y: pose.y,
            scale: 1,
            rotation: pose.rot,
            opacity: 1,
            duration: 0.46,
            delay: Math.min(index, 7) * 0.034,
            ease: "power3.out",
            clearProps: "transform,opacity",
            onComplete: () => {
              remaining -= 1;
              if (remaining <= 0) {
                container.classList.remove("is-flying");
                shouldFlyNotesRef.current = false;
              }
            },
          },
        );
      },
    );
    return () => {
      tweenEngine.killTweensOf(cards);
      container.classList.remove("is-flying");
    };
  }, [view, exiting, isTerminalShell, scene, visibleIdsKey]);

  useLayoutEffect(() => {
    if (!exiting || isTerminalShell || prefersReducedMotion()) return;
    const container =
      view === "piles"
        ? pilesStageRef.current
        : view === "ids" && !activeSheet
          ? idPanelRef.current
          : null;
    if (!container) return;
    const selector =
      view === "piles"
        ? use3dNotePile
          ? ".archive-pile-stack--ids .archive-pile-card"
          : ".archive-pile-card"
        : ".archive-id-card-button";
    const cards = Array.from(container.querySelectorAll<HTMLElement>(selector));
    const labels = Array.from(
      container.querySelectorAll<HTMLElement>(
        ".archive-pile-meta, .archive-pile-empty",
      ),
    );
    if (!cards.length && !labels.length) return;
    const well =
      wellOriginRef.current ?? getArchiveWellScreenMetrics(scene, indentRect);
    if (cards.length) {
      const measured = cards
        .map((card) => measureCardWellFlight(card, well, 0.34))
        .sort((itemA, itemB) => itemB.distance - itemA.distance);
      tweenEngine.killTweensOf(cards);
      container.classList.add("is-flying");
      if (!(use3dNotePile && view === "piles" && notePileIds.length > 0)) {
        playSound("polaroid.shuffle", { volume: 0.22, pan: 0.25 });
      }
      measured.forEach(({ card, wellX, wellY, scaleFromWell }, index) => {
        const delay = Math.min(index, 7) * 0.011;
        tweenEngine.to(card, {
          x: wellX,
          y: wellY,
          scale: scaleFromWell,
          rotation: 0,
          duration: 0.23,
          delay,
          ease: "power3.in",
          onUpdate: () => scene?.tabletopLighting?.repaintCards?.(),
        });
        tweenEngine.to(card, {
          opacity: 0,
          duration: 0.08,
          delay: delay + 0.15,
          ease: "power1.in",
        });
      });
    }
    if (labels.length) {
      tweenEngine.to(labels, { opacity: 0, duration: 0.14, ease: "power2.in" });
    }
    return () => {
      tweenEngine.killTweensOf(cards);
      tweenEngine.killTweensOf(labels);
    };
  }, [exiting, view, activeSheet, isTerminalShell, scene]);

  useDismissStackEntry(
    "archive-sheet-popover-or-input",
    850,
    hasDismissStack &&
      !exiting &&
      view === "ids" &&
      (settingsOpen || createOpen || hasFocusedInput),
    () => {
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (createOpen) {
        setCreateOpen(false);
        return;
      }
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement.closest("[data-archive-stage]")
      ) {
        document.activeElement.blur();
      }
      setHasFocusedInput(false);
    },
  );

  const canReturnToDossier = Boolean(
    !isTerminalShell &&
      onReturnToDossier &&
      activeSheet &&
      selectedCardKey &&
      returnDossierCardKey &&
      selectedCardKey === returnDossierCardKey,
  );

  const handleStepBackCardDetail = () => {
    if (!isTerminalShell && cardExitEditRef.current?.()) {
      return;
    }
    setSettingsOpen(false);
    setCreateOpen(false);
    if (canReturnToDossier && onReturnToDossier) {
      onReturnToDossier();
      return;
    }
    setSelectedSheetId(null);
    setSelectedCardKey(null);
    setReturnDossierCardKey(null);
  };

  const handlePhysicalIdsClose = () => {
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    if (createOpen) {
      setCreateOpen(false);
      return;
    }
    if (activeSheet) {
      handleStepBackCardDetail();
      return;
    }
    returnToPiles("ids");
  };

  useDismissStackEntry(
    "archive-sheet-detail",
    800,
    hasDismissStack && !exiting && view === "ids" && Boolean(activeSheet),
    handleStepBackCardDetail,
  );

  useDismissStackEntry(
    "archive-subview",
    750,
    hasDismissStack && !exiting && view !== "piles",
    () => {
      returnToPiles(view === "notes" ? "notes" : "ids");
    },
  );

  useDismissStackEntry(
    "archive-drawer",
    700,
    hasDismissStack && !exiting,
    onClose,
  );
  useEffect(() => {
    if (exiting || hasDismissStack) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (createOpen) {
        setCreateOpen(false);
        return;
      }
      if (view === "ids" && activeSheet) {
        handleStepBackCardDetail();
        return;
      }
      if (view !== "piles") {
        returnToPiles(view === "notes" ? "notes" : "ids");
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    onClose,
    exiting,
    hasDismissStack,
    settingsOpen,
    createOpen,
    view,
    activeSheet,
    canReturnToDossier,
    onReturnToDossier,
  ]);

  const restore = async (id: string) => {
    if (restoringId) return;
    setRestoringId(id);
    setError("");
    try {
      await store.patch(id, { archivedAt: null });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setRestoringId(null);
    }
  };

  const terminalStageStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left}px`,
        top: `${indentRect.top}px`,
        width: `${indentRect.width}px`,
        height: `${indentRect.height}px`,
        right: "auto",
        bottom: "auto",
      }
    : undefined;

  const topBar = resolveTrayTopBar(indentRect);
  const barStyle: CSSProperties | undefined = topBar
    ? ({
        left: `${topBar.left}px`,
        top: `${topBar.top}px`,
        width: `${topBar.width}px`,
        height: `${topBar.height}px`,
        right: "auto",
        ...trayTopBarCssVars(indentRect),
      } as CSSProperties)
    : trayTopBarCssVars(null);

  const tabletopPilesStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left + 20}px`,
        top: `${indentRect.top + 66}px`,
        width: `${Math.max(240, indentRect.width - 40)}px`,
        height: `${Math.max(220, indentRect.height - 138)}px`,
        right: "auto",
        bottom: "auto",
      }
    : undefined;

  const projectedArchiveWell = scene?.diagnostics?.()?.archive;
  const tabletopIdsBottomReserve =
    scene && indentRect
      ? projectedArchiveWell && Number.isFinite(projectedArchiveWell.y)
        ? Math.max(
            118,
            Math.round(
              indentRect.top + indentRect.height - projectedArchiveWell.y + 52,
            ),
          )
        : 132
      : 32;

  const tabletopIdsTop = topBar
    ? topBar.top + topBar.height + 16
    : indentRect
      ? indentRect.top + 66
      : 66;
  const tabletopIdsStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${topBar ? topBar.left : indentRect.left + 28}px`,
        top: `${tabletopIdsTop}px`,
        width: `${topBar ? Math.max(240, topBar.width) : Math.max(240, indentRect.width - 56)}px`,
        height: `${Math.max(220, indentRect.top + indentRect.height - tabletopIdsTop - tabletopIdsBottomReserve)}px`,
        right: "auto",
        bottom: "auto",
      }
    : undefined;

  const emptyStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left}px`,
        top: `${indentRect.top + 96}px`,
        width: `${indentRect.width}px`,
        height: `${Math.max(160, indentRect.height - 160)}px`,
      }
    : undefined;

  const idPileItems = useMemo(() => {
    if (isTerminalShell) {
      if (!idCards.length) return [];
      return idCards.slice(0, ID_PILE_POSES.length).reverse().map((sheet) => ({
        key: sheet.id,
        sheetId: sheet.id,
        sheet,
      }));
    }
    if (!issuedIdCards.length) return [];
    return issuedIdCards
      .slice(0, ID_PILE_POSES.length)
      .reverse()
      .map((item) => ({
        key: item.instanceKey,
        sheetId: item.sheetId,
        sheet: item.projectedSheet,
      }));
  }, [isTerminalShell, idCards, issuedIdCards]);

  const visibleIdCardCount = isTerminalShell
    ? idCards.length
    : issuedIdCards.length;

  const renderPileButtons = (physical = false) => (
    <>
      <button
        type="button"
        className="archive-pile-zone archive-pile-zone--notes"
        aria-label={`查看归档便签（${totalArchived} 枚）`}
        onClick={openNotesFromPile}
        onPointerEnter={use3dNotePile ? () => setNotePileHovered(true) : undefined}
        onPointerLeave={use3dNotePile ? () => setNotePileHovered(false) : undefined}
        onFocus={use3dNotePile ? () => setNotePileHovered(true) : undefined}
        onBlur={use3dNotePile ? () => setNotePileHovered(false) : undefined}
      >
        <div
          className={`archive-pile-stack archive-pile-stack--notes${use3dNotePile && notePileItems.length > 0 ? " archive-pile-stack--3d-proxy" : ""}`}
          aria-hidden="true"
        >
          {notePileItems.length > 0 ? (
            notePileItems.map((note, idx) => {
              const poseIndex =
                NOTE_PILE_POSES.length - notePileItems.length + idx;
              const pose =
                NOTE_PILE_POSES[Math.max(0, poseIndex)] ?? NOTE_PILE_POSES[0];
              const readable = canReadNote(note, userId, role);
              const displayNote = maskNoteForArchivePreview(note, readable);
              const isBurned =
                !activeTerminalMode && hasNoteBurn(displayNote);
              return (
                <div
                  key={note.id}
                  className={`archive-pile-card archive-pile-note ${displayNote.cardStyle}${isBurned ? " is-burned" : ""}`}
                  data-note-id={note.id}
                  data-pile-x={pose.x}
                  data-pile-y={pose.y}
                  data-pile-rot={pose.rot}
                  data-pile-hx={pose.hoverX}
                  data-pile-hy={pose.hoverY}
                  data-pile-hrot={pose.hoverRot}
                  style={{
                    ...pileStyleFromPose(pose, idx),
                    ...realNoteCardSizeStyle(note, readable),
                  }}
                >
                  {!use3dNotePile && (
                    <RealNoteCardSurface
                      note={note}
                      readable={readable}
                      terminalMode={activeTerminalMode}
                      terminalPalette={activeTerminalPalette}
                    />
                  )}
                </div>
              );
            })
          ) : (
            <div className="archive-pile-empty archive-pile-empty--notes">
              <strong>暂无已归档便签</strong>
              <span>将便签拖入右下角归档盒即可收纳</span>
            </div>
          )}
        </div>
        <div className="archive-pile-meta">
          <strong>便签</strong>
          <span>{totalArchived} 枚</span>
        </div>
      </button>

      <button
        type="button"
        className="archive-pile-zone archive-pile-zone--ids"
        aria-label={`查看角色证件（${visibleIdCardCount} 张）`}
        onClick={openIdsFromPile}
        onPointerEnter={
          !isTerminalShell
            ? () => scene?.tabletopLighting?.repaintForMs?.(320)
            : undefined
        }
        onPointerLeave={
          !isTerminalShell
            ? () => scene?.tabletopLighting?.repaintForMs?.(320)
            : undefined
        }
        onFocus={
          !isTerminalShell
            ? () => scene?.tabletopLighting?.repaintForMs?.(320)
            : undefined
        }
        onBlur={
          !isTerminalShell
            ? () => scene?.tabletopLighting?.repaintForMs?.(320)
            : undefined
        }
      >
        <div className="archive-pile-stack archive-pile-stack--ids" aria-hidden="true">
          {idPileItems.length > 0 ? (
            idPileItems.map((entry, idx) => {
              const poseIndex =
                ID_PILE_POSES.length - idPileItems.length + idx;
              const pose =
                ID_PILE_POSES[Math.max(0, poseIndex)] ?? ID_PILE_POSES[0];
              return (
                <div
                  key={entry.key}
                  className="archive-pile-card archive-pile-id"
                  data-sheet-id={entry.sheetId}
                  data-pile-x={pose.x}
                  data-pile-y={pose.y}
                  data-pile-rot={pose.rot}
                  style={pileStyleFromPose(pose, idx)}
                >
                  {physical ? (
                    <PhysicalPvcIdCard sheet={entry.sheet} />
                  ) : (
                    <PvcIdCard sheet={entry.sheet} />
                  )}
                </div>
              );
            })
          ) : (
            <div className="archive-pile-empty archive-pile-empty--ids">
              <strong>暂无可查看证件</strong>
              <span>先在「档案」建档，再签发同系实体证件</span>
            </div>
          )}
        </div>
        <div className="archive-pile-meta">
          <strong>证件</strong>
          <span>{visibleIdCardCount} 张</span>
        </div>
      </button>
    </>
  );

  if (view === "piles") {
    if (isTerminalShell) {
      const dirPreviewLimit = 6;
      const notePreviewRows = allArchived.slice(0, dirPreviewLimit);
      const noteCounts = { pub: 0, sealed: 0, urgent: 0, clock: 0 };
      for (const note of allArchived) {
        const readable = canReadNote(note, userId, role);
        if (readable) {
          noteCounts.pub += 1;
          if (note.cardStyle === "urgent") noteCounts.urgent += 1;
          if (note.capabilities.some((c) => c.enabled && c.type === "event_clock")) {
            noteCounts.clock += 1;
          }
        } else {
          noteCounts.sealed += 1;
        }
      }
      const idKindCounts = { pc: 0, crew: 0, npc: 0, danger: 0 };
      for (const sheet of idCards) {
        idKindCounts[sheet.kind] += 1;
      }
      const idPreviewRows = idCards.slice(0, dirPreviewLimit);
      return (
        <div
          className={`term-archive-stage ${exiting ? "exiting" : ""}`}
          data-archive-stage="true"
          data-state={exiting ? "exiting" : "open"}
          style={terminalStageStyle}
          role="region"
          aria-label="归档盒"
          onPointerDown={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) onClose();
          }}
          onWheel={(event) => event.stopPropagation()}
        >
          <section
            className="term-archive-window"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <header className="term-archive-titlebar">
              <div className="term-archive-title-left">
                <span className="term-archive-dir-tag">
                  [::] C:\VEILBOARD\ARCHIVE.DIR
                </span>
                <span className="term-archive-count">2 VOLUMES</span>
              </div>
              <div className="term-archive-title-right">
                <span className="term-archive-hint">
                  NOTES {String(totalArchived).padStart(2, "0")} · IDS{" "}
                  {String(idCards.length).padStart(2, "0")}
                </span>
                <button
                  type="button"
                  className="term-archive-close-btn"
                  aria-label="关闭归档盒"
                  onClick={onClose}
                >
                  [ × ESC ]
                </button>
              </div>
            </header>

            <div className="term-archive-toolbar">
              <button
                type="button"
                className="term-archive-back-btn"
                onClick={onClose}
              >
                [ &larr; DESKTOP ]
              </button>
              <span className="term-archive-hint-inline">
                MOUNT VOLUME // 选择归档目录进入查阅
              </span>
            </div>

            <div className="term-archive-body">
              <div className="archive-piles-stage term-archive-piles">
                <button
                  type="button"
                  className="archive-pile-zone archive-pile-zone--notes term-dir-card"
                  aria-label={`查看归档便签（${totalArchived} 枚）`}
                  onClick={() => setView("notes")}
                >
                  <div className="term-dir-card-head">
                    <strong>[DIR] NOTES.DAT</strong>
                    <span>{String(totalArchived).padStart(2, "0")} FILES</span>
                  </div>
                  <div className="term-dir-card-body">
                    <div className="term-dir-counters">
                      <span>PUB:{String(noteCounts.pub).padStart(2, "0")}</span>
                      <span>SEALED:{String(noteCounts.sealed).padStart(2, "0")}</span>
                      <span>ALERT:{String(noteCounts.urgent).padStart(2, "0")}</span>
                      <span>CLOCK:{String(noteCounts.clock).padStart(2, "0")}</span>
                    </div>
                    {notePreviewRows.length > 0 ? (
                      <ul className="term-dir-list">
                        {notePreviewRows.map((note) => {
                          const idx = archiveIndexMap.get(note.id) ?? 0;
                          const code = `A${String(idx).padStart(2, "0")}`;
                          const readable = canReadNote(note, userId, role);
                          return (
                            <li
                              key={note.id}
                              className={`term-dir-row${!readable ? " term-dir-row--classified" : ""}${readable && note.cardStyle === "urgent" ? " term-dir-row--danger" : ""}`}
                            >
                              <span className="term-dir-row-code">[{code}]</span>
                              <span className="term-dir-row-name">
                                {readable
                                  ? note.title || "(UNTITLED)"
                                  : "机密档案 [SEALED]"}
                              </span>
                              <span className="term-dir-row-meta">
                                {formatArchiveTime(note.archivedAt)}
                              </span>
                            </li>
                          );
                        })}
                        {totalArchived > notePreviewRows.length && (
                          <li className="term-dir-more">
                            + {totalArchived - notePreviewRows.length} MORE FILES...
                          </li>
                        )}
                      </ul>
                    ) : (
                      <div className="term-dir-empty">
                        <span className="term-archive-empty-box">[ DIR EMPTY ]</span>
                        <span>将桌面档案拖入右下角 ARCHIVE.DIR</span>
                        <span>或执行 DOS 命令 archive &lt;编号&gt;</span>
                      </div>
                    )}
                  </div>
                  <div className="term-dir-card-foot">
                    <span>归档便签 / 电子档案</span>
                    <span className="term-dir-enter">[ OPEN &rarr; ]</span>
                  </div>
                </button>

                <button
                  type="button"
                  className="archive-pile-zone archive-pile-zone--ids term-dir-card"
                  aria-label={`查看角色证件（${idCards.length} 张）`}
                  onClick={() => {
                    shouldFlyIdsRef.current = true;
                    setView("ids");
                  }}
                >
                  <div className="term-dir-card-head">
                    <strong>[DIR] PERSONNEL.DB</strong>
                    <span>{String(idCards.length).padStart(2, "0")} RECORDS</span>
                  </div>
                  <div className="term-dir-card-body">
                    <div className="term-dir-counters">
                      <span>PC:{String(idKindCounts.pc).padStart(2, "0")}</span>
                      <span>TEAM:{String(idKindCounts.crew).padStart(2, "0")}</span>
                      <span>NPC:{String(idKindCounts.npc).padStart(2, "0")}</span>
                      <span>RISK:{String(idKindCounts.danger).padStart(2, "0")}</span>
                    </div>
                    {idPreviewRows.length > 0 ? (
                      <ul className="term-dir-list">
                        {idPreviewRows.map((sheet) => {
                          const identity = getIdCardIdentity(sheet);
                          const subtitle =
                            identity.subtitle && identity.subtitle !== "待填写"
                              ? identity.subtitle
                              : "";
                          return (
                            <li
                              key={sheet.id}
                              className={`term-dir-row${sheet.kind === "danger" ? " term-dir-row--danger" : ""}${identity.privateCard ? " term-dir-row--classified" : ""}`}
                            >
                              <span className="term-dir-row-code">
                                [{identity.code}]
                              </span>
                              <span className="term-dir-row-name">
                                {identity.name}
                                {subtitle ? (
                                  <span className="term-dir-row-sub"> // {subtitle}</span>
                                ) : null}
                              </span>
                              <span className="term-dir-row-meta">
                                {identity.serial} · {identity.privateCard ? "GM" : "PUB"}
                              </span>
                            </li>
                          );
                        })}
                        {idCards.length > idPreviewRows.length && (
                          <li className="term-dir-more">
                            + {idCards.length - idPreviewRows.length} MORE RECORDS...
                          </li>
                        )}
                      </ul>
                    ) : (
                      <div className="term-dir-empty">
                        <span className="term-archive-empty-box">[ DB EMPTY ]</span>
                        <span>暂无可查看的人员识别卡</span>
                        <span>进入 PERSONNEL.DB 可查阅或新建角色卡</span>
                      </div>
                    )}
                  </div>
                  <div className="term-dir-card-foot">
                    <span>角色卡 / 证件识别库</span>
                    <span className="term-dir-enter">[ OPEN &rarr; ]</span>
                  </div>
                </button>
              </div>
            </div>

            <footer className="term-archive-footer">
              <span>ROOT C:\VEILBOARD\ARCHIVE.DIR</span>
              <span>CLICK=MOUNT DIR · ESC=返回桌面 · DOS: archive</span>
            </footer>
          </section>
        </div>
      );
    }

    return (
      <div
        className={`archive-tray-layer ${scene ? "mode-3d" : "mode-2d"} ${exiting ? "exiting" : ""}`}
        data-archive-stage="true"
        data-state={exiting ? "exiting" : "open"}
        role="region"
        aria-label="归档盒"
      >
        <header className="archive-tray-bar" style={barStyle}>
          <button
            type="button"
            className="archive-back-btn"
            onClick={() => onClose()}
          >
            ← 返回台面
          </button>
          <div className="archive-bar-center">
            <span className="archive-bar-title">归档盒</span>
          </div>
          <div className="archive-bar-right">
            <button
              type="button"
              className="archive-close-btn"
              aria-label="关闭归档盒"
              onClick={() => onClose()}
            >
              <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path
                  d="M2.2 2.2L9.8 9.8M9.8 2.2L2.2 9.8"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        </header>

        <TabletopLightingProvider value={tabletopLightingValue}>
          <div
            ref={pilesStageRef}
            className="archive-piles-stage archive-tabletop-piles"
            style={tabletopPilesStyle}
          >
            {renderPileButtons(true)}
          </div>
        </TabletopLightingProvider>
      </div>
    );
  }

  if (view === "ids") {
    const handleFocusCapture = (event: FocusEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        /INPUT|TEXTAREA|SELECT/.test(target.tagName)
      ) {
        setHasFocusedInput(true);
      }
    };
    const handleBlurCapture = () => {
      window.requestAnimationFrame(() => {
        const activeEl = document.activeElement;
        const stillFocused = Boolean(
          activeEl instanceof HTMLElement &&
            activeEl.closest("[data-archive-stage]") &&
            /INPUT|TEXTAREA|SELECT/.test(activeEl.tagName),
        );
        setHasFocusedInput(stillFocused);
      });
    };

    const renderIdsBody = () => (
      <>
        {settingsOpen && (
          <SheetSettingsPopover
            store={sheetStore}
            effectiveRole={effectiveSheetRole}
            demo={demo}
            readOnly={readOnly}
          />
        )}

        {createOpen && effectiveSheetRole === "gm" && !readOnly && (
          <SheetCreatePopover
            store={sheetStore}
            onCreated={(createdId) => {
              setCreateOpen(false);
              setFocusSheetId(createdId);
              setSelectedSheetId(createdId);
            }}
          />
        )}

        {activeSheet ? (
          <SheetDetailPanel
            store={sheetStore}
            sheet={activeSheet}
            effectiveRole={effectiveSheetRole}
            userId={userId}
            members={members}
            demo={demo}
            readOnly={readOnly}
            onRoll={onRoll}
            onDeleted={() => setSelectedSheetId(null)}
          />
        ) : (
          <ArchiveIdCards
            sheets={idCards}
            loading={sheetSnapshot.loading}
            error={sheetSnapshot.error}
            focusSheetId={focusSheetId}
            onOpen={(sheetId) => {
              setSettingsOpen(false);
              setCreateOpen(false);
              setFocusSheetId(sheetId);
              sheetStore.selectSheet(sheetId);
              setSelectedSheetId(sheetId);
            }}
          />
        )}
      </>
    );

    const renderIdsActions = () => (
      <div className="sheet-detail-actions">
        {realtimeDegraded && (
          <button
            type="button"
            className="sheet-head-btn sheet-head-btn--warn"
            onClick={() => sheetStore.retryRealtime()}
          >
            重连
          </button>
        )}
        {!activeSheet && effectiveSheetRole === "gm" && !readOnly && (
          <button
            type="button"
            className="sheet-head-btn"
            aria-expanded={createOpen}
            onClick={() => {
              setSettingsOpen(false);
              setCreateOpen((prev) => !prev);
            }}
          >
            {isTerminalShell ? "+ 新建" : "+ 签发证件"}
          </button>
        )}
        <button
          type="button"
          className={isTerminalShell ? "archive-catalog-close" : "archive-close-btn"}
          aria-label={
            isTerminalShell
              ? "关闭归档盒"
              : settingsOpen
                ? "关闭设置"
                : createOpen
                  ? "取消签发"
                  : activeSheet
                    ? cardEditMode
                      ? "返回端详"
                      : canReturnToDossier
                        ? "返回原档案"
                        : "返回证件"
                    : "返回归档盒"
          }
          onClick={isTerminalShell ? () => onClose() : handlePhysicalIdsClose}
        >
          {isTerminalShell ? (
            "×"
          ) : (
            <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M2.2 2.2L9.8 9.8M9.8 2.2L2.2 9.8"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          )}
        </button>
      </div>
    );

    if (isTerminalShell) {
      const activeCardIdentity = activeSheet
        ? getIdCardIdentity(activeSheet)
        : null;
      return (
        <div
          className={`term-archive-stage ${exiting ? "exiting" : ""}`}
          data-archive-stage="true"
          data-state={exiting ? "exiting" : "open"}
          style={terminalStageStyle}
          role="region"
          aria-label={activeSheet ? "归档盒证件档案" : "归档盒证件"}
          onPointerDown={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) onClose();
          }}
          onWheel={(event) => event.stopPropagation()}
          onFocusCapture={handleFocusCapture}
          onBlurCapture={handleBlurCapture}
        >
          <section
            id="archive-ids-panel"
            className="term-archive-window archive-id-panel"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <header className="term-archive-titlebar">
              <div className="term-archive-title-left">
                <span className="term-archive-dir-tag">
                  {activeCardIdentity
                    ? `[::] C:\\VEILBOARD\\PERSONNEL.DB\\${activeCardIdentity.serial}.DAT`
                    : "[::] C:\\VEILBOARD\\PERSONNEL.DB"}
                </span>
                <span className="term-archive-count">
                  {SHEET_ROLE_BADGE[effectiveSheetRole]}
                </span>
                {!demo && (
                  <span
                    className={`sheet-rt-dot sheet-rt-dot--${realtimeDegraded ? "warn" : "ok"}`}
                    title={`实时状态：${sheetSnapshot.realtimeStatus}`}
                  />
                )}
              </div>
              <div className="term-archive-title-right">
                {realtimeDegraded && (
                  <button
                    type="button"
                    className="term-archive-close-btn"
                    onClick={() => sheetStore.retryRealtime()}
                  >
                    [ RECONNECT ]
                  </button>
                )}
                {!activeSheet && effectiveSheetRole === "gm" && !readOnly && (
                  <button
                    type="button"
                    className="term-archive-close-btn"
                    aria-expanded={createOpen}
                    onClick={() => {
                      setSettingsOpen(false);
                      setCreateOpen((prev) => !prev);
                    }}
                  >
                    [ + NEW ]
                  </button>
                )}
                <button
                  type="button"
                  className="term-archive-close-btn"
                  aria-label="关闭归档盒"
                  onClick={onClose}
                >
                  [ × ESC ]
                </button>
              </div>
            </header>

            {settingsOpen && (
              <SheetSettingsPopover
                store={sheetStore}
                effectiveRole={effectiveSheetRole}
                demo={demo}
                readOnly={readOnly}
              />
            )}

            {createOpen && effectiveSheetRole === "gm" && !readOnly && (
              <SheetCreatePopover
                store={sheetStore}
                onCreated={(createdId) => {
                  setCreateOpen(false);
                  setFocusSheetId(createdId);
                  setSelectedSheetId(createdId);
                }}
              />
            )}

            {activeSheet ? (
              <>
                <div className="term-archive-toolbar">
                  <button
                    type="button"
                    className="term-archive-back-btn"
                    onClick={() => {
                      setSettingsOpen(false);
                      setCreateOpen(false);
                      setSelectedSheetId(null);
                    }}
                  >
                    [ &larr; 返回证件 ]
                  </button>
                  {activeCardIdentity && (
                    <div className="term-archive-record-meta">
                      <span>
                        [{activeCardIdentity.code}] {activeCardIdentity.name}
                      </span>
                      <span>
                        {activeCardIdentity.privateCard
                          ? "[CLASSIFIED // GM]"
                          : "[CLEARANCE // PUBLIC]"}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    className="term-archive-back-btn"
                    onClick={onClose}
                  >
                    [ &larr; DESKTOP ]
                  </button>
                </div>
                <div className="term-archive-body">
                  <SheetDetailPanel
                    store={sheetStore}
                    sheet={activeSheet}
                    effectiveRole={effectiveSheetRole}
                    userId={userId}
                    members={members}
                    demo={demo}
                    readOnly={readOnly}
                    onRoll={onRoll}
                    onDeleted={() => setSelectedSheetId(null)}
                    terminal
                  />
                </div>
                <footer className="term-archive-footer">
                  <span>
                    XID:{activeCardIdentity?.serial ?? "--"} · REV{" "}
                    {activeSheet.version}
                  </span>
                  <span>ESC=返回证件列表 · 所有改动实时同步</span>
                </footer>
              </>
            ) : (
              <ArchiveIdCards
                sheets={idCards}
                loading={sheetSnapshot.loading}
                error={sheetSnapshot.error}
                focusSheetId={focusSheetId}
                terminal
                leadingAction={
                  <button
                    type="button"
                    className="term-archive-back-btn"
                    onClick={() => {
                      setSettingsOpen(false);
                      setCreateOpen(false);
                      setView("piles");
                    }}
                  >
                    [ &larr; 归档盒 ]
                  </button>
                }
                trailingAction={
                  <button
                    type="button"
                    className="term-archive-back-btn"
                    onClick={onClose}
                  >
                    [ &larr; DESKTOP ]
                  </button>
                }
                onOpen={(sheetId) => {
                  setSettingsOpen(false);
                  setCreateOpen(false);
                  setFocusSheetId(sheetId);
                  sheetStore.selectSheet(sheetId);
                  setSelectedSheetId(sheetId);
                }}
              />
            )}
          </section>
        </div>
      );
    }

    return (
      <div
        className={`archive-tray-layer ${scene ? "mode-3d" : "mode-2d"} ${exiting ? "exiting" : ""}`}
        data-archive-stage="true"
        data-state={exiting ? "exiting" : "open"}
        role="region"
        aria-label={activeSheet ? "归档盒证件档案" : "归档盒证件"}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
      >
        <header className="archive-tray-bar" style={barStyle}>
          {activeSheet ? (
            <button
              type="button"
              className="archive-back-btn"
              onClick={handleStepBackCardDetail}
            >
              {cardEditMode
                ? "← 返回端详"
                : canReturnToDossier
                  ? returnDossierLabel
                  : "← 返回证件"}
            </button>
          ) : (
            <button
              type="button"
              className="archive-back-btn"
              onClick={() => returnToPiles("ids")}
            >
              ← 返回归档盒
            </button>
          )}
          <div className="archive-bar-center">
            <span className="sheet-role-pill">
              {SHEET_ROLE_BADGE[effectiveSheetRole]}
            </span>
            <span className="archive-bar-title">
              {activeSheet ? "证件档案" : "归档盒 · 证件"}
            </span>
            {!demo && (
              <span
                className={`sheet-rt-dot sheet-rt-dot--${realtimeDegraded ? "warn" : "ok"}`}
                title={`实时状态：${sheetSnapshot.realtimeStatus}`}
              />
            )}
          </div>
          <div className="archive-bar-right">{renderIdsActions()}</div>
        </header>

        {(() => {
          const activeIdMenuZone =
            createOpen && !activeSheet && effectiveSheetRole === "gm" && !readOnly
              ? TRAY_MENU_ZONES.sheetCreate
              : settingsOpen && (effectiveSheetRole === "gm" || demo)
                ? TRAY_MENU_ZONES.sheetSettings
                : null;
          return (
            <>
              <div
                ref={idPanelRef}
                id="archive-ids-panel"
                className="archive-id-panel archive-tabletop-ids"
                style={tabletopIdsStyle}
                onPointerDown={(event) => event.stopPropagation()}
                onWheel={(event) => event.stopPropagation()}
              >
                <PhysicalSheetProvider value={true}>
                  <TabletopLightingProvider value={tabletopLightingValue}>
                    {activeSheet ? (
                    <PhysicalSheetDetailPanel
                      store={sheetStore}
                      sheet={activeSheet}
                      issuedCard={activeIssuedCard?.card ?? null}
                      onSelectIssuedCard={(cardId) =>
                        setSelectedCardKey(
                          makeIssuedCardInstanceKey(activeSheet.id, cardId),
                        )
                      }
                      effectiveRole={effectiveSheetRole}
                      userId={userId}
                      members={members}
                      demo={demo}
                      readOnly={readOnly}
                      onRoll={onRoll}
                      onOpenDossier={
                        onOpenDossier
                          ? (sheetId) => {
                              if (canReturnToDossier && onReturnToDossier) {
                                onReturnToDossier();
                              } else {
                                onOpenDossier(sheetId, selectedCardKey);
                              }
                            }
                          : undefined
                      }
                      onEditModeChange={setCardEditMode}
                      exitEditRef={cardExitEditRef}
                      onDeleted={() => {
                        setSelectedSheetId(null);
                        setSelectedCardKey(null);
                        setReturnDossierCardKey(null);
                      }}
                      menuParted={Boolean(activeIdMenuZone)}
                    />
                  ) : (
                    <PhysicalArchiveIdCards
                      cards={issuedIdCards}
                      loading={sheetSnapshot.loading}
                      error={sheetSnapshot.error}
                      focusSheetId={focusSheetId}
                      avoidanceZone={activeIdMenuZone}
                      avoidanceStageRect={indentRect}
                      onOpen={(cardKey) => {
                        const parsed = parseIssuedCardInstanceKey(cardKey);
                        setSettingsOpen(false);
                        setCreateOpen(false);
                        setFocusSheetId(cardKey);
                        sheetStore.selectSheet(parsed.sheetId);
                        setSelectedSheetId(parsed.sheetId);
                        setSelectedCardKey(
                          parsed.cardId
                            ? cardKey
                            : makeIssuedCardInstanceKey(
                                parsed.sheetId,
                                issuedIdCards.find(
                                  (item) => item.sheetId === parsed.sheetId,
                                )?.cardId ?? "legacy-primary",
                              ),
                        );
                      }}
                    />
                  )}
                  </TabletopLightingProvider>
                </PhysicalSheetProvider>
              </div>

              {createOpen &&
                !activeSheet &&
                effectiveSheetRole === "gm" &&
                !readOnly && (
                  <TrayOverlay
                    menu="sheetCreate"
                    title="签发实体证件"
                    indentRect={indentRect}
                    dismissPriority={860}
                    onClose={() => setCreateOpen(false)}
                  >
                    <IssueIdCardPopover
                      store={sheetStore}
                      effectiveRole={effectiveSheetRole}
                      onIssued={(instanceKey) => {
                        const parsed = parseIssuedCardInstanceKey(instanceKey);
                        setCreateOpen(false);
                        setFocusSheetId(instanceKey);
                        setSelectedSheetId(parsed.sheetId);
                        setSelectedCardKey(instanceKey);
                        sheetStore.selectSheet(parsed.sheetId);
                      }}
                      onOpenDossierCreate={() => {
                        setCreateOpen(false);
                        onOpenDossierCreate?.();
                      }}
                    />
                  </TrayOverlay>
                )}

              {settingsOpen && (effectiveSheetRole === "gm" || demo) && (
                <TrayOverlay
                  menu="sheetSettings"
                  title="证件设置"
                  indentRect={indentRect}
                  dismissPriority={860}
                  onClose={() => setSettingsOpen(false)}
                >
                  <SheetSettingsPopover
                    store={sheetStore}
                    effectiveRole={effectiveSheetRole}
                    demo={demo}
                    readOnly={readOnly}
                    surface="tabletop"
                  />
                </TrayOverlay>
              )}
            </>
          );
        })()}
      </div>
    );
  }

  if (isTerminalShell) {
    return (
      <div
        className={`term-archive-stage ${exiting ? "exiting" : ""}`}
        data-state={exiting ? "exiting" : "open"}
        style={terminalStageStyle}
        role="region"
        aria-label={`归档盒 ARCHIVE.DIR，共 ${totalArchived} 份便签`}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <section
          className="term-archive-window"
          id="archive-notes-panel"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <header className="term-archive-titlebar">
            <div className="term-archive-title-left">
              <span className="term-archive-dir-tag">[::] C:\VEILBOARD\ARCHIVE.DIR\NOTES.DAT</span>
              <span className="term-archive-count">
                {String(totalArchived).padStart(2, "0")} FILES
              </span>
            </div>
            <div className="term-archive-title-right">
              <button
                type="button"
                className="term-archive-close-btn"
                aria-label="关闭归档目录"
                onClick={onClose}
              >
                [ × ESC ]
              </button>
            </div>
          </header>

          <div className="term-archive-toolbar">
            <button
              type="button"
              className="term-archive-back-btn"
              onClick={() => setView("piles")}
            >
              [ &larr; 归档盒 ]
            </button>
            <div className="term-archive-filters">
              <label className="term-archive-search">
                <span className="term-archive-prompt">FIND&gt;</span>
                <input
                  aria-label="搜索归档档案"
                  placeholder="A01 / 标题 / 正文…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                  }}
                />
                {query && (
                  <button
                    type="button"
                    className="term-archive-clear-btn"
                    aria-label="清空搜索"
                    onClick={() => {
                      setQuery("");
                      setPage(0);
                    }}
                  >
                    CLR
                  </button>
                )}
              </label>
              <select
                className="term-archive-select"
                aria-label="按能力筛选"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">[ ALL CAPS ]</option>
                {capabilityRegistry.all().map((p) => (
                  <option key={p.type} value={p.type}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="term-archive-nav-right">
              {pageCount > 1 && (
                <div className="term-archive-pager">
                  <button
                    type="button"
                    disabled={safePage <= 0}
                    aria-label="上一页"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    &lt; PREV
                  </button>
                  <span>
                    P{safePage + 1}/{pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= pageCount - 1}
                    aria-label="下一页"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  >
                    NEXT &gt;
                  </button>
                </div>
              )}
              <button
                type="button"
                className="term-archive-back-btn"
                onClick={onClose}
              >
                [ &larr; DESKTOP ]
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="term-archive-error">
              [ERR] {error}
            </p>
          )}

          <div className="term-archive-body">
            {!archived.length ? (
              <div className="term-archive-empty">
                <div className="term-archive-empty-box">
                  {totalArchived === 0 ? "[ DIR EMPTY ]" : "[ NO MATCH ]"}
                </div>
                <strong>
                  {totalArchived === 0
                    ? "ARCHIVE.DIR 暂无归档档案"
                    : "没有匹配的归档档案"}
                </strong>
                <span>
                  {totalArchived === 0
                    ? "将桌面电子档案拖入右下角 ARCHIVE.DIR，或在底部终端执行 archive <编号>"
                    : "清空检索词或切换能力筛选，或按 ESC 返回桌面"}
                </span>
              </div>
            ) : (
              <div className="term-archive-grid">
                {pageItems.map((note) => {
                  const archiveIndex = archiveIndexMap.get(note.id) ?? 0;
                  const archiveCode = `A${String(archiveIndex).padStart(2, "0")}`;
                  const canRestore =
                    role !== "observer" && (note.authorId === userId || role === "gm");
                  const readable = canReadNote(note, userId, role);
                  const { code } = noteStyleExt(note);
                  const clocks = readable
                    ? note.capabilities
                        .filter((c) => c.enabled && c.type === "event_clock")
                        .slice(0, 2)
                    : [];
                  const previewText = readable
                    ? stripArchivePreview(note.body)
                    : "CLEARANCE REQUIRED // 加密档案，需持有权限解锁";
                  const isRestoring = restoringId === note.id;

                  return (
                    <article
                      key={note.id}
                      role="button"
                      tabIndex={0}
                      className={`term-archive-card style-${note.cardStyle} ${!readable ? "locked" : ""}`}
                      onClick={() => onInspect(note.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onInspect(note.id);
                        }
                      }}
                    >
                      <div className="term-archive-card-head">
                        <span className="term-archive-card-id">
                          [{archiveCode}] {!readable ? "LOCKED" : code}
                        </span>
                        <span className="term-archive-card-time">
                          {formatArchiveTime(note.archivedAt)}
                        </span>
                      </div>

                      <div className="term-archive-card-body">
                        <h3 className="term-file-heading">
                          {readable ? note.title || "(UNTITLED)" : "机密档案 [SEALED]"}
                        </h3>
                        {(() => {
                          const coverUrl = readable
                            ? resolveNoteCoverImageUrl(note)
                            : null;
                          return coverUrl ? (
                            <div className="term-file-thumb">
                              <img
                                src={coverUrl}
                                alt={note.title}
                                draggable={false}
                              />
                            </div>
                          ) : null;
                        })()}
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
                              return (
                                <div key={c.id} className="term-file-clock-row">
                                  <span className="term-file-clock-name">
                                    {String(c.data?.name || "进度钟")}
                                  </span>
                                  <code className="term-file-clock-bar">
                                    {renderAsciiBar(val, segs)}
                                  </code>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="term-archive-card-actions">
                        <button
                          type="button"
                          className="term-archive-act-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspect(note.id);
                          }}
                        >
                          [ OPEN ]
                        </button>
                        {canRestore && (
                          <button
                            type="button"
                            className="term-archive-act-btn primary"
                            disabled={Boolean(restoringId)}
                            onClick={(e) => {
                              e.stopPropagation();
                              void restore(note.id);
                            }}
                          >
                            {isRestoring ? "[ ... ]" : "[ RESTORE ]"}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <footer className="term-archive-footer">
            <span>
              SHOWN {pageItems.length}/{archived.length} · TOTAL {totalArchived}
            </span>
            <span>CLICK=OPEN · [RESTORE]=返回桌面 · DOS: restore A01</span>
          </footer>
        </section>
      </div>
    );
  }

  return (
    <div
      className={`archive-tray-layer ${scene ? "mode-3d" : "mode-2d"} ${exiting ? "exiting" : ""}`}
      id="archive-notes-panel"
      data-state={exiting ? "exiting" : "open"}
      role="region"
      aria-label={`归档盒，共 ${totalArchived} 枚已归档便签`}
    >
      <header className="archive-tray-bar" style={barStyle}>
        <button
          type="button"
          className="archive-back-btn"
          onClick={() => returnToPiles("notes")}
        >
          ← 返回归档盒
        </button>

        <div className="archive-bar-center">
          <span className="archive-bar-title">
            归档盒 · 便签
          </span>
          {totalArchived > 0 && (
            <div className="archive-bar-filters">
              <input
                aria-label="搜索归档便签"
                placeholder="搜索归档…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
              <select
                aria-label="按能力筛选"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">全部能力</option>
                {capabilityRegistry.all().map((p) => (
                  <option key={p.type} value={p.type}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="archive-bar-right">
          {pageCount > 1 && (
            <div className="archive-pager">
              <button
                type="button"
                disabled={safePage <= 0}
                aria-label="上一页"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                ‹
              </button>
              <span>
                {safePage + 1} / {pageCount}
              </span>
              <button
                type="button"
                disabled={safePage >= pageCount - 1}
                aria-label="下一页"
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              >
                ›
              </button>
            </div>
          )}
          <button
            type="button"
            className="archive-close-btn"
            aria-label="返回归档盒"
            onClick={() => returnToPiles("notes")}
          >
            <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M2.2 2.2L9.8 9.8M9.8 2.2L2.2 9.8"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="archive-tray-error">
          {error}
        </p>
      )}

      {!archived.length && (
        <div className="archive-empty-whisper" style={emptyStyle}>
          <strong>
            {totalArchived === 0
              ? "归档盒里还没有收纳的便签"
              : "没有匹配的归档便签"}
          </strong>
          <span>
            {totalArchived === 0
              ? "将便签拖入右下角归档盒即可收纳至此"
              : "试试清空搜索词或切换能力筛选"}
          </span>
        </div>
      )}

      {/* 2D fallback: render real physical note cards neatly arranged on the tray */}
      {!scene && pageItems.length > 0 && (
        <div ref={notesGrid2dRef} className="archive-table-grid-2d">
          {pageItems.map((note, idx) => {
            const canRestore =
              role !== "observer" && (note.authorId === userId || role === "gm");
            const readable = canReadNote(note, userId, role);
            const displayNote = maskNoteForArchivePreview(note, readable);
            const isBurned =
              !activeTerminalMode && hasNoteBurn(displayNote);
            const rot = (idx % 2 === 0 ? 1 : -1) * (0.6 + (idx % 3) * 0.35);
            return (
              <article
                key={note.id}
                role="button"
                tabIndex={0}
                data-note-id={note.id}
                data-card-rot={String(rot)}
                className={`fallback-card archive-physical-card ${displayNote.cardStyle}${isBurned ? " is-burned" : ""}`}
                style={{
                  transform: `rotate(${rot}deg)`,
                  ...realNoteCardSizeStyle(note, readable),
                }}
                onClick={() => onInspect(note.id)}
                onContextMenu={(e) => {
                  if (!canRestore) return;
                  e.preventDefault();
                  void restore(note.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onInspect(note.id);
                  }
                }}
              >
                <RealNoteCardSurface
                  note={note}
                  readable={readable}
                  terminalMode={activeTerminalMode}
                  terminalPalette={activeTerminalPalette}
                />
              </article>
            );
          })}
        </div>
      )}

      {/* Screen-reader / keyboard access for 3D archive cards */}
      {scene && pageItems.length > 0 && (
        <div className="scene-accessibility">
          {pageItems.map((note) => (
            <button key={note.id} onClick={() => onInspect(note.id)}>
              {note.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
