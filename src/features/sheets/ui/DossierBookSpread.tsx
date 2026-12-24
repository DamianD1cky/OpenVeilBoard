import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { gsap } from "../../../shared/motion.js";
import { playSound } from "../../audio/audioEngine.js";
import type { DossierSystemId } from "../domain/types";
import { getDossierMaterialStyle } from "./dossierMaterialAssets";
import { useTabletopLighting } from "./tabletopLightingContext";

const tweenEngine = gsap as any;

export interface DossierBookItem {
  id: string;
  chapter?: string;
  pageBreakBefore?: boolean;
  /** Render without silkscreen blend/grain mask (e.g. City of Mist noir paper) */
  plainSurface?: boolean;
  node: ReactNode;
}

export interface DossierBookSpreadProps {
  items: DossierBookItem[];
  resetKey: string;
  system: DossierSystemId;
  firstPageClip?: ReactNode;
  rightPageHeaderActions?: ReactNode;
  colophonLabel?: string;
  /** Imperative spread jump request; increment seq to jump to target spread */
  jumpRequest?: { spreadIndex: number; seq: number } | null;
  onSpreadChange?: (spreadIndex: number, spreadCount: number) => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

function formatPageNo(pageIndexZeroBased: number): string {
  return String(pageIndexZeroBased + 1).padStart(2, "0");
}

export function DossierBookSpread({
  items,
  resetKey,
  system,
  firstPageClip,
  rightPageHeaderActions,
  colophonLabel,
  jumpRequest,
  onSpreadChange,
}: DossierBookSpreadProps) {
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [overflowBreakIds, setOverflowBreakIds] = useState<string[]>([]);
  const [singleOverflowPages, setSingleOverflowPages] = useState<{
    left: boolean;
    right: boolean;
  }>({ left: false, right: false });

  const spreadRowRef = useRef<HTMLDivElement>(null);
  const leftInnerRef = useRef<HTMLDivElement>(null);
  const rightInnerRef = useRef<HTMLDivElement>(null);
  const lastFlipDirRef = useRef<-1 | 0 | 1>(0);
  const turnSeqRef = useRef<number>(0);
  const lastContainerHeightRef = useRef<number>(0);
  const wheelLockUntilRef = useRef<number>(0);
  const { scene } = useTabletopLighting();
  const has3dBook = Boolean(scene?.setDossierBook);

  useEffect(() => {
    setSpreadIndex(0);
    setOverflowBreakIds([]);
    setSingleOverflowPages({ left: false, right: false });
    lastFlipDirRef.current = 0;
  }, [resetKey]);

  const overflowBreakSet = useMemo(
    () => new Set(overflowBreakIds),
    [overflowBreakIds],
  );

  const pages = useMemo<DossierBookItem[][]>(() => {
    const result: DossierBookItem[][] = [];
    let current: DossierBookItem[] = [];
    for (const item of items) {
      const forceBreak =
        current.length > 0 &&
        (item.pageBreakBefore || overflowBreakSet.has(item.id));
      if (forceBreak) {
        result.push(current);
        current = [item];
      } else {
        current.push(item);
      }
    }
    if (current.length > 0) {
      result.push(current);
    }
    if (result.length === 0) {
      result.push([]);
    }
    return result;
  }, [items, overflowBreakSet]);

  const spreadCount = Math.max(1, Math.ceil(pages.length / 2));
  const safeSpreadIndex = Math.min(spreadIndex, spreadCount - 1);

  useEffect(() => {
    if (spreadIndex !== safeSpreadIndex) {
      setSpreadIndex(safeSpreadIndex);
    }
  }, [spreadIndex, safeSpreadIndex]);

  useEffect(() => {
    if (!jumpRequest) return;
    const clamped = Math.max(
      0,
      Math.min(spreadCount - 1, jumpRequest.spreadIndex),
    );
    if (clamped !== safeSpreadIndex) {
      lastFlipDirRef.current = clamped > safeSpreadIndex ? 1 : -1;
      turnSeqRef.current += 1;
      setSpreadIndex(clamped);
    }
  }, [jumpRequest, spreadCount, safeSpreadIndex]);

  useEffect(() => {
    onSpreadChange?.(safeSpreadIndex, spreadCount);
  }, [safeSpreadIndex, spreadCount, onSpreadChange]);

  const leftPageIndex = safeSpreadIndex * 2;
  const rightPageIndex = safeSpreadIndex * 2 + 1;
  const leftItems = pages[leftPageIndex] ?? [];
  const rightItems = pages[rightPageIndex] ?? [];
  const totalPageSlots = spreadCount * 2;

  const goToSpread = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(spreadCount - 1, nextIndex));
      if (clamped === safeSpreadIndex) return;
      lastFlipDirRef.current = clamped > safeSpreadIndex ? 1 : -1;
      turnSeqRef.current += 1;
      setSpreadIndex(clamped);
      try {
        playSound("polaroid.shuffle", { volume: 0.08 });
      } catch {
        /* ignore */
      }
    },
    [spreadCount, safeSpreadIndex],
  );

  // Synchronize 3D physical DossierBook3D mesh directly on the WebGPU tabletop
  const sync3dBook = useCallback(
    (triggerTurn = false) => {
      if (!scene?.setDossierBook) return;
      const row = spreadRowRef.current;
      if (!row) return;
      const r = row.getBoundingClientRect();
      if (r.width < 120 || r.height < 120) return;
      scene.setDossierBook({
        active: true,
        system,
        spreadIndex: safeSpreadIndex,
        spreadCount,
        rect: {
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
        },
        turnDirection: triggerTurn ? lastFlipDirRef.current : 0,
        turnSeq: triggerTurn ? turnSeqRef.current : 0,
      });
    },
    [scene, system, safeSpreadIndex, spreadCount],
  );

  useLayoutEffect(() => {
    if (!scene?.setDossierBook) return;
    sync3dBook(true);
    const rafId = window.requestAnimationFrame(() => sync3dBook(false));
    return () => window.cancelAnimationFrame(rafId);
  }, [scene, sync3dBook]);

  useEffect(() => {
    if (!scene?.setDossierBook) return;
    const onResize = () => sync3dBook(false);
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      window.removeEventListener("resize", onResize);
    };
  }, [scene, sync3dBook]);

  useEffect(() => {
    if (!scene?.setDossierBook) return;
    return () => {
      scene.setDossierBook(null);
    };
  }, [scene]);

  // Animate subtle horizontal page turn when changing spreads
  useLayoutEffect(() => {
    const dir = lastFlipDirRef.current;
    if (dir === 0 || prefersReducedMotion()) return;
    const row = spreadRowRef.current;
    if (!row) return;
    lastFlipDirRef.current = 0;
    if (has3dBook) {
      const targets = [leftInnerRef.current, rightInnerRef.current].filter(
        Boolean,
      );
      if (targets.length === 0) return;
      tweenEngine.killTweensOf(targets);
      tweenEngine.fromTo(
        targets,
        { opacity: 0.08 },
        {
          opacity: 1,
          duration: 0.24,
          delay: 0.14,
          ease: "power2.out",
          clearProps: "opacity",
        },
      );
      return;
    }
    tweenEngine.killTweensOf(row);
    tweenEngine.fromTo(
      row,
      { x: dir * 20, opacity: 0.35 },
      {
        x: 0,
        opacity: 1,
        duration: 0.22,
        ease: "power2.out",
        clearProps: "transform,opacity",
      },
    );
  }, [safeSpreadIndex, has3dBook]);

  // Dynamic overflow guard: if any visible page with >1 blocks overflows its height,
  // push the overflowing block to the next page so there is never vertical scrolling.
  const measureOverflow = useCallback(() => {
    const checkPage = (
      el: HTMLDivElement | null,
      pageItems: DossierBookItem[],
    ): { splitId: string | null; singleOverflow: boolean } => {
      if (!el || pageItems.length === 0) {
        return { splitId: null, singleOverflow: false };
      }
      const availH = el.clientHeight;
      if (availH <= 40) return { splitId: null, singleOverflow: false };
      if (el.scrollHeight <= availH + 5) {
        return { splitId: null, singleOverflow: false };
      }
      if (pageItems.length <= 1) {
        return { splitId: null, singleOverflow: true };
      }
      const containerRect = el.getBoundingClientRect();
      const children = Array.from(
        el.querySelectorAll<HTMLElement>(":scope > [data-book-item-id]"),
      );
      for (let i = 1; i < children.length; i++) {
        const rect = children[i].getBoundingClientRect();
        if (rect.bottom - containerRect.top > availH + 3) {
          const splitId = children[i].dataset.bookItemId ?? null;
          return { splitId, singleOverflow: false };
        }
      }
      // Fallback: push the last item on this page onto the next page
      return {
        splitId: pageItems[pageItems.length - 1]?.id ?? null,
        singleOverflow: false,
      };
    };

    const leftRes = checkPage(leftInnerRef.current, leftItems);
    const rightRes = checkPage(rightInnerRef.current, rightItems);

    const nextSplit = leftRes.splitId ?? rightRes.splitId;
    if (nextSplit) {
      setOverflowBreakIds((prev) =>
        prev.includes(nextSplit) ? prev : [...prev, nextSplit],
      );
      return;
    }
    setSingleOverflowPages((prev) =>
      prev.left === leftRes.singleOverflow &&
      prev.right === rightRes.singleOverflow
        ? prev
        : { left: leftRes.singleOverflow, right: rightRes.singleOverflow },
    );
  }, [leftItems, rightItems]);

  useLayoutEffect(() => {
    measureOverflow();
  }, [measureOverflow, safeSpreadIndex, pages]);

  useEffect(() => {
    const row = spreadRowRef.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const prevH = lastContainerHeightRef.current;
      lastContainerHeightRef.current = rect.height;
      sync3dBook(false);
      // If the viewport grew noticeably taller, let pages re-pack tightly
      if (prevH > 0 && rect.height > prevH + 28) {
        setOverflowBreakIds([]);
        return;
      }
      measureOverflow();
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [measureOverflow, sync3dBook]);

  // Keyboard Left/Right/PageUp/PageDown navigation
  useEffect(() => {
    if (spreadCount <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isEditableTarget(event.target)
      ) {
        return;
      }
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        if (safeSpreadIndex < spreadCount - 1) {
          event.preventDefault();
          goToSpread(safeSpreadIndex + 1);
        }
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        if (safeSpreadIndex > 0) {
          event.preventDefault();
          goToSpread(safeSpreadIndex - 1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [spreadCount, safeSpreadIndex, goToSpread]);

  // Wheel to turn pages (respects scrollable textareas / popovers / fallback single-block)
  function handleWheel(event: React.WheelEvent<HTMLDivElement>) {
    if (spreadCount <= 1) return;
    const target = event.target as HTMLElement | null;
    if (target) {
      if (target.closest(".notion-slash-menu, .notion-bubble-menu")) return;
      const scrollable = target.closest<HTMLElement>(
        "textarea, .phys-dossier-notion-editor, .is-single-block-overflow",
      );
      if (scrollable) {
        const canScrollDown =
          scrollable.scrollTop + scrollable.clientHeight <
          scrollable.scrollHeight - 2;
        const canScrollUp = scrollable.scrollTop > 2;
        if ((event.deltaY > 0 && canScrollDown) || (event.deltaY < 0 && canScrollUp)) {
          return;
        }
      }
    }
    const delta =
      Math.abs(event.deltaY) >= Math.abs(event.deltaX)
        ? event.deltaY
        : event.deltaX;
    if (Math.abs(delta) < 18) return;
    const now = performance.now();
    if (now < wheelLockUntilRef.current) return;
    if (delta > 0 && safeSpreadIndex < spreadCount - 1) {
      wheelLockUntilRef.current = now + 280;
      goToSpread(safeSpreadIndex + 1);
    } else if (delta < 0 && safeSpreadIndex > 0) {
      wheelLockUntilRef.current = now + 280;
      goToSpread(safeSpreadIndex - 1);
    }
  }

  const leftPlain = leftItems.length > 0 && leftItems.every((it) => it.plainSurface);
  const rightPlain = rightItems.length > 0 && rightItems.every((it) => it.plainSurface);
  const leftChapter =
    leftItems.find((it) => it.chapter)?.chapter ??
    (leftPageIndex === 0 ? "档案首页" : "");
  const rightChapter = rightItems.find((it) => it.chapter)?.chapter ?? "";
  const showFirstPageClip = safeSpreadIndex === 0 && Boolean(firstPageClip);
  const materialStyle = useMemo(() => getDossierMaterialStyle(system), [system]);
  const hasPrevSpread = safeSpreadIndex > 0;
  const hasNextSpread = safeSpreadIndex < spreadCount - 1;

  return (
    <div
      className="phys-dossier-book"
      data-dossier-book="true"
      data-book-3d={has3dBook ? "true" : "false"}
      data-dossier-system={system}
      data-spread-index={safeSpreadIndex}
      data-spread-count={spreadCount}
      data-has-prev={hasPrevSpread ? "true" : "false"}
      data-has-next={hasNextSpread ? "true" : "false"}
      style={materialStyle}
      onWheel={handleWheel}
    >
      <div ref={spreadRowRef} className="phys-dossier-book-spread">
        <div
          className={`phys-dossier-book-page is-left${showFirstPageClip ? " has-paperclip" : ""}${leftPlain ? " is-plain-surface" : ""}`}
          data-book-page="left"
          data-page-number={leftPageIndex + 1}
        >
          {showFirstPageClip && (
            <div className="phys-dossier-firstpage-clip-slot">
              {firstPageClip}
            </div>
          )}

          <div
            ref={leftInnerRef}
            className={`phys-dossier-book-page-inner${leftPlain ? " is-plain-surface" : ""}${singleOverflowPages.left ? " is-single-block-overflow" : ""}`}
          >
            {leftItems.map((item) => (
              <div
                key={item.id}
                className={`phys-dossier-book-item${item.plainSurface ? " is-plain-surface" : ""}`}
                data-book-item-id={item.id}
              >
                {item.node}
              </div>
            ))}
          </div>

          <footer
            className="phys-dossier-page-folio is-left"
            data-book-nav="true"
          >
            <button
              type="button"
              className="phys-dossier-page-turn-btn is-prev"
              disabled={!hasPrevSpread}
              aria-label="翻回上一页"
              onClick={() => goToSpread(safeSpreadIndex - 1)}
            >
              <span className="phys-dossier-corner-fold" aria-hidden="true" />
              <span className="phys-dossier-turn-label">‹ 上页</span>
            </button>
            <span className="phys-dossier-folio-meta" aria-hidden="true">
              <span className="phys-dossier-folio-num">
                P.{formatPageNo(leftPageIndex)}
              </span>
              {leftChapter && (
                <span className="phys-dossier-folio-chapter">
                  {leftChapter}
                </span>
              )}
            </span>
          </footer>
        </div>

        <div className="phys-dossier-book-spine" aria-hidden="true">
          <span className="phys-dossier-spine-stitch is-top" />
          <span className="phys-dossier-spine-crease" />
          <span className="phys-dossier-spine-stitch is-bottom" />
        </div>

        <div
          className={`phys-dossier-book-page is-right${rightPlain ? " is-plain-surface" : ""}${rightItems.length === 0 ? " is-empty-page" : ""}`}
          data-book-page="right"
          data-page-number={rightPageIndex + 1}
        >
          {rightPageHeaderActions && (
            <div
              className="phys-dossier-page-actions"
              data-dossier-page-actions="true"
            >
              {rightPageHeaderActions}
            </div>
          )}
          <div
            ref={rightInnerRef}
            className={`phys-dossier-book-page-inner${rightPlain ? " is-plain-surface" : ""}${singleOverflowPages.right ? " is-single-block-overflow" : ""}`}
          >
            {rightItems.length > 0 ? (
              rightItems.map((item) => (
                <div
                  key={item.id}
                  className={`phys-dossier-book-item${item.plainSurface ? " is-plain-surface" : ""}`}
                  data-book-item-id={item.id}
                >
                  {item.node}
                </div>
              ))
            ) : (
              <div className="phys-dossier-endpage-seal" aria-hidden="true">
                <span className="phys-dossier-endpage-rule" />
                <strong>END OF DOSSIER</strong>
                {colophonLabel && <span>{colophonLabel}</span>}
                <span className="phys-dossier-endpage-rule" />
              </div>
            )}
          </div>

          <footer className="phys-dossier-page-folio is-right">
            <span className="phys-dossier-folio-meta" aria-hidden="true">
              {rightChapter && (
                <span className="phys-dossier-folio-chapter">
                  {rightChapter}
                </span>
              )}
              <span className="phys-dossier-folio-num">
                P.{formatPageNo(rightPageIndex)}
                {spreadCount > 1 ? ` / ${formatPageNo(totalPageSlots - 1)}` : ""}
              </span>
            </span>
            <button
              type="button"
              className="phys-dossier-page-turn-btn is-next"
              disabled={!hasNextSpread}
              aria-label="翻至下一页"
              onClick={() => goToSpread(safeSpreadIndex + 1)}
            >
              <span className="phys-dossier-turn-label">下页 ›</span>
              <span className="phys-dossier-corner-fold" aria-hidden="true" />
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
