import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { prefersReducedMotion } from "./usePresence";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "./dismissStack";
export interface TrayTopBarMetrics {
  left: number;
  right: number;
  width: number;
  top: number;
  centerY: number;
  height: number;
  fontSize: number;
  insetX: number;
  insetTop: number;
}
export interface IndentRect {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
  well?: {
    left: number;
    top: number;
    width: number;
    height: number;
  } | null;
  topBar?: TrayTopBarMetrics | null;
}
export const DEFAULT_TRAY_TOPBAR_FONT_SIZE = 15;
export const DEFAULT_TRAY_TOPBAR_HEIGHT = 28;
export const DEFAULT_TRAY_TOPBAR_INSET_X = 28;
export const DEFAULT_TRAY_TOPBAR_INSET_TOP = 22;
export function resolveTrayTopBar(
  indentRect: IndentRect | null | undefined,
): TrayTopBarMetrics | null {
  if (!indentRect) return null;
  if (indentRect.topBar) return indentRect.topBar;
  const insetX = DEFAULT_TRAY_TOPBAR_INSET_X;
  const insetTop = DEFAULT_TRAY_TOPBAR_INSET_TOP;
  const height = DEFAULT_TRAY_TOPBAR_HEIGHT;
  const left = indentRect.left + insetX;
  const width = Math.max(220, indentRect.width - insetX * 2);
  const top = indentRect.top + insetTop;
  return {
    left,
    right: left + width,
    width,
    top,
    centerY: Math.round(top + height / 2),
    height,
    fontSize: DEFAULT_TRAY_TOPBAR_FONT_SIZE,
    insetX,
    insetTop,
  };
}
export function trayTopBarCssVars(
  indentRect: IndentRect | null | undefined,
): CSSProperties {
  const topBar = resolveTrayTopBar(indentRect);
  return {
    "--phys-topbar-inset-top": `${topBar?.insetTop ?? DEFAULT_TRAY_TOPBAR_INSET_TOP}px`,
    "--phys-topbar-inset-x": `${topBar?.insetX ?? DEFAULT_TRAY_TOPBAR_INSET_X}px`,
    "--phys-topbar-height": `${topBar?.height ?? DEFAULT_TRAY_TOPBAR_HEIGHT}px`,
    "--phys-topbar-font-size": `${topBar?.fontSize ?? DEFAULT_TRAY_TOPBAR_FONT_SIZE}px`,
  } as CSSProperties;
}
export function PaperDialog({
  title,
  onClose,
  children,
  wide = false,
  page = false,
  backLabel = "← 返回台面",
  indentRect = null,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  page?: boolean;
  backLabel?: string;
  indentRect?: IndentRect | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dismissId = useId();
  const hasDismissStack = useHasDismissStackProvider();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [exiting, setExiting] = useState(false);
  const exitTimerRef = useRef<number | null>(null);
  const requestClose = useCallback(() => {
    if (exitTimerRef.current !== null) return;
    if (prefersReducedMotion()) {
      onCloseRef.current();
      return;
    }
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      onCloseRef.current();
    }, 185);
  }, []);
  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);
  useDismissStackEntry(
    `paper-dialog-${dismissId}`,
    900,
    hasDismissStack && !exiting,
    requestClose,
  );
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const node = ref.current!;
    (
      node.querySelector("input,button,select,textarea") as HTMLElement
    )?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !hasDismissStack) {
        e.preventDefault();
        requestClose();
      }
      if (!page && e.key === "Tab") {
        const controls = [
          ...node.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex='0']",
          ),
        ].filter((n) => n.offsetParent !== null);
        const first = controls[0],
          last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [page, requestClose, hasDismissStack]);
  if (page) {
    const topBar = resolveTrayTopBar(indentRect);
    const stageStyle: CSSProperties = indentRect
      ? ({
          left: `${indentRect.left}px`,
          top: `${indentRect.top}px`,
          width: `${indentRect.width}px`,
          height: `${indentRect.height}px`,
          borderRadius: `${indentRect.radius}px`,
          "--frame-safe-top": `${topBar?.insetTop ?? DEFAULT_TRAY_TOPBAR_INSET_TOP}px`,
          ...trayTopBarCssVars(indentRect),
          "--well-h": `${indentRect.well ? indentRect.well.height + 24 : 88}px`,
          "--well-w": `${indentRect.well ? indentRect.well.width + 24 : 180}px`,
        } as CSSProperties)
      : ({
          "--frame-safe-top": `${DEFAULT_TRAY_TOPBAR_INSET_TOP}px`,
          ...trayTopBarCssVars(null),
          "--well-h": "110px",
          "--well-w": "180px",
        } as CSSProperties);
    return (
      <section
        ref={ref}
        role="region"
        aria-label={title}
        className={`in-frame-stage ${wide ? "wide" : ""} ${indentRect ? "projected" : ""} ${exiting ? "exiting" : ""}`}
        data-state={exiting ? "exiting" : "open"}
        style={stageStyle}
      >
        <div className="in-frame-corners">
          <button
            type="button"
            className="in-frame-back"
            onClick={requestClose}
          >
            {backLabel}
          </button>
          <span className="in-frame-term-title" aria-hidden="true">
            [::] EDIT.SYS // {title}
          </span>
          <button
            type="button"
            className="in-frame-close"
            aria-label="关闭"
            onClick={requestClose}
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
        <div className="in-frame-scroll">{children}</div>
      </section>
    );
  }
  return (
    <div
      className={`dialog-backdrop ${exiting ? "exiting" : ""}`}
      data-state={exiting ? "exiting" : "open"}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`paper-dialog ${wide ? "wide" : ""} ${exiting ? "exiting" : ""}`}
        data-state={exiting ? "exiting" : "open"}
      >
        <div className="dialog-heading">
          <h2>{title}</h2>
          <button type="button" aria-label="关闭" onClick={requestClose}>
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
