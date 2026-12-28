import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { NormalizedRect } from "../domain/avoidance";
import type { IndentRect } from "./PaperDialog";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "./dismissStack";

export type TrayMenuKey =
  | "roomMenu"
  | "dice"
  | "surface"
  | "about"
  | "clock"
  | "music"
  | "edge"
  | "account"
  | "reader"
  | "search"
  | "sheetCreate"
  | "sheetSettings";

const TERMINAL_PULLDOWN_ANCHOR: Partial<Record<TrayMenuKey, "left" | "right">> =
  {
    roomMenu: "left",
    music: "right",
    clock: "right",
  };

const TERMINAL_MENU_TAG: Record<TrayMenuKey, string> = {
  roomMenu: "ROOM.MNU",
  music: "AUDIO.DRV",
  clock: "CLOCK.SYS",
  dice: "RNG_SIM.EXE",
  search: "SEARCH.SYS",
  surface: "DISPLAY.SYS",
  about: "ABOUT.NFO",
  reader: "DOSSIER.TXT",
  account: "OPERATOR.CFG",
  edge: "LINK.DAT",
  sheetCreate: "RECORD_NEW.EXE",
  sheetSettings: "SHEET_CFG.SYS",
};

const DRAG_INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, [role="button"], [role="tab"]';

function useIsTerminalMode(): boolean {
  const [isTerminal, setIsTerminal] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.hasAttribute("data-terminal-mode")
      : false,
  );
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const sync = () => setIsTerminal(root.hasAttribute("data-terminal-mode"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-terminal-mode"],
    });
    return () => observer.disconnect();
  }, []);
  return isTerminal;
}

export const TRAY_MENU_ZONES: Record<TrayMenuKey, NormalizedRect> = {
  roomMenu: {
    left: -0.25,
    right: 0.25,
    top: -0.38,
    bottom: 0.38,
    preferDir: "left",
  },
  dice: {
    left: -0.25,
    right: 0.25,
    top: -0.38,
    bottom: 0.38,
    preferDir: "left",
  },
  surface: {
    left: -0.25,
    right: 0.25,
    top: -0.41,
    bottom: 0.41,
    preferDir: "left",
  },
  about: {
    left: -0.22,
    right: 0.22,
    top: -0.28,
    bottom: 0.28,
    preferDir: "left",
  },
  clock: {
    left: -0.24,
    right: 0.24,
    top: -0.31,
    bottom: 0.28,
    preferDir: "down",
  },
  music: {
    left: -0.25,
    right: 0.25,
    top: -0.41,
    bottom: 0.41,
    preferDir: "left",
  },
  edge: {
    left: -0.25,
    right: 0.25,
    top: -0.38,
    bottom: 0.38,
    preferDir: "left",
  },
  account: {
    left: -0.25,
    right: 0.25,
    top: -0.38,
    bottom: 0.38,
    preferDir: "left",
  },
  reader: {
    left: -0.25,
    right: 0.25,
    top: -0.38,
    bottom: 0.38,
    preferDir: "left",
  },
  search: {
    left: -0.29,
    right: 0.29,
    top: -0.41,
    bottom: 0.41,
    preferDir: "left",
  },
  sheetCreate: {
    left: -0.2,
    right: 0.2,
    top: -0.37,
    bottom: 0.37,
  },
  sheetSettings: {
    left: -0.17,
    right: 0.17,
    top: -0.21,
    bottom: 0.21,
  },
};

export function TrayOverlay({
  menu,
  title,
  onClose,
  indentRect = null,
  hideHeader = false,
  headerContent,
  exiting = false,
  overMap = false,
  overMapVariant = "card",
  overMapFallback2d = false,
  dismissPriority,
  children,
}: {
  menu: TrayMenuKey;
  title: string;
  onClose: () => void;
  indentRect?: IndentRect | null;
  hideHeader?: boolean;
  headerContent?: ReactNode;
  exiting?: boolean;
  overMap?: boolean;
  overMapVariant?: "card" | "ink-bloom";
  overMapFallback2d?: boolean;
  dismissPriority?: number;
  children: ReactNode;
}) {
  const dismissId = useId();
  const hasDismissStack = useHasDismissStackProvider();
  const isTerminalMode = useIsTerminalMode();
  const pulldownAnchor = isTerminalMode
    ? TERMINAL_PULLDOWN_ANCHOR[menu]
    : undefined;
  const termKind = isTerminalMode
    ? pulldownAnchor
      ? "pulldown"
      : "window"
    : undefined;
  const stageRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
    setDragging(false);
  }, [menu, isTerminalMode]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const resolvedPriority = dismissPriority ?? (menu === "reader" ? 1000 : 800);
  useDismissStackEntry(
    `tray-overlay-${menu}-${dismissId}`,
    resolvedPriority,
    hasDismissStack && !exiting,
    onClose,
  );
  useEffect(() => {
    if (exiting || hasDismissStack) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, exiting, hasDismissStack]);

  const zone = TRAY_MENU_ZONES[menu];
  const stageStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left}px`,
        top: `${indentRect.top}px`,
        width: `${indentRect.width}px`,
        height: `${indentRect.height}px`,
        right: "auto",
        bottom: "auto",
        borderRadius: `${indentRect.radius}px`,
      }
    : undefined;

  const baseLeftPct = (zone.left + 0.5) * 100;
  const baseTopPct = (zone.top + 0.5) * 100;
  const panelStyle: CSSProperties | undefined =
    termKind === "pulldown"
      ? undefined
      : {
          left:
            termKind === "window" && dragOffset.x !== 0
              ? `calc(${baseLeftPct}% + ${dragOffset.x}px)`
              : `${baseLeftPct}%`,
          top:
            termKind === "window" && dragOffset.y !== 0
              ? `calc(${baseTopPct}% + ${dragOffset.y}px)`
              : `${baseTopPct}%`,
          width: `${(zone.right - zone.left) * 100}%`,
          maxHeight: `${(zone.bottom - zone.top) * 100}%`,
        };

  const handlePanelPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (termKind !== "window" || exiting || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target?.closest(".tray-overlay-head")) return;
    if (target.closest(DRAG_INTERACTIVE_SELECTOR)) return;
    const stageEl = stageRef.current;
    const panelEl = panelRef.current;
    if (!stageEl || !panelEl) return;

    e.preventDefault();
    const stageRect = stageEl.getBoundingClientRect();
    const panelRect = panelEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const originX = dragOffset.x;
    const originY = dragOffset.y;
    const pad = 6;
    const rawMinDx = originX - (panelRect.left - stageRect.left) + pad;
    const rawMaxDx = originX + (stageRect.right - panelRect.right) - pad;
    const rawMinDy = originY - (panelRect.top - stageRect.top) + pad;
    const rawMaxDy = originY + (stageRect.bottom - panelRect.bottom) - pad;
    const minDx = Math.min(rawMinDx, rawMaxDx);
    const maxDx = Math.max(rawMinDx, rawMaxDx);
    const minDy = Math.min(rawMinDy, rawMaxDy);
    const maxDy = Math.max(rawMinDy, rawMaxDy);

    dragCleanupRef.current?.();
    setDragging(true);

    const onMove = (moveEvent: PointerEvent) => {
      const nextX = Math.max(
        minDx,
        Math.min(maxDx, originX + (moveEvent.clientX - startX)),
      );
      const nextY = Math.max(
        minDy,
        Math.min(maxDy, originY + (moveEvent.clientY - startY)),
      );
      setDragOffset({ x: Math.round(nextX), y: Math.round(nextY) });
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      dragCleanupRef.current = null;
      setDragging(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    dragCleanupRef.current = finish;
  };

  const handleHeaderDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (termKind !== "window") return;
    const target = e.target as HTMLElement | null;
    if (!target?.closest(".tray-overlay-head")) return;
    if (target.closest(DRAG_INTERACTIVE_SELECTOR)) return;
    setDragOffset({ x: 0, y: 0 });
  };

  const formattedTitle =
    isTerminalMode && !title.includes("//")
      ? `${TERMINAL_MENU_TAG[menu]} // ${title}`
      : title;

  const overMapClass = !overMap
    ? ""
    : overMapVariant === "ink-bloom"
      ? `over-map-bloom${overMapFallback2d ? " over-map-bloom-2d" : ""}`
      : "over-map";

  return (
    <div
      ref={stageRef}
      className={`tray-overlay-stage ${overMapClass} ${exiting ? "exiting" : ""}`}
      data-state={exiting ? "exiting" : "open"}
      data-term-kind={termKind}
      data-term-anchor={pulldownAnchor}
      style={stageStyle}
      onPointerDown={(e) => {
        if (!exiting && e.target === e.currentTarget) onClose();
      }}
    >
      <section
        ref={panelRef}
        className={`tray-overlay-panel tray-overlay-${menu} ${exiting ? "exiting" : ""}`}
        data-state={exiting ? "exiting" : "open"}
        data-term-kind={termKind}
        data-term-anchor={pulldownAnchor}
        data-dragging={dragging ? "true" : undefined}
        style={panelStyle}
        role="dialog"
        aria-label={title}
        onPointerDown={handlePanelPointerDown}
        onDoubleClick={handleHeaderDoubleClick}
        onWheel={(e) => e.stopPropagation()}
      >
        {!hideHeader && (
          <header
            className="tray-overlay-head"
            title={
              termKind === "window" ? "拖动标题栏移动窗口 · 双击复位" : undefined
            }
          >
            {headerContent ?? (
              <h2>
                {isTerminalMode && (
                  <span className="term-win-grip" aria-hidden="true">
                    {pulldownAnchor ? "▾" : "[::]"}
                  </span>
                )}
                <span>{formattedTitle}</span>
              </h2>
            )}
            <button
              type="button"
              className="tray-overlay-close"
              aria-label="关闭"
              onClick={onClose}
            >
              {isTerminalMode ? "[×]" : "×"}
            </button>
          </header>
        )}
        <div className="tray-overlay-body">{children}</div>
      </section>
    </div>
  );
}
