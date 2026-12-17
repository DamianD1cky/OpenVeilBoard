import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  getCainMarkBackgroundPosition,
  type ResolvedCainIdCard,
} from "../domain/cainIdCard";
import {
  CAIN_BURST_DURATION_MS,
  CAIN_BURST_HEIGHT,
  CAIN_BURST_WIDTH,
  CAIN_DEFAULT_EYE_Y,
  drawCainBurstFrame,
} from "./cainBurstEffects";
import "./cainIdCard.css";

export interface CainBurstHandle {
  triggerHover: () => void;
  stopHover: () => void;
  triggerManual: () => void;
  stopAll: () => void;
}

interface CainBarcodeRect {
  x: number;
  width: number;
  height: number;
}

function buildCainBarcode(serial: string): CainBarcodeRect[] {
  const widths: number[] = [2, 1, 2, 1];
  for (const digit of serial) {
    const value = Number.parseInt(digit, 16) || 0;
    for (let shift = 0; shift < 4; shift++) {
      widths.push((value >> shift) & 1 ? 3 : 1, shift === 2 ? 2 : 1);
    }
  }
  widths.push(2, 2, 1, 2, 2);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const unit = 242 / Math.max(1, total);
  let cursor = 0;
  const rects: CainBarcodeRect[] = [];
  widths.forEach((width, index) => {
    const rectWidth = unit * width;
    if (index % 2 === 0) {
      rects.push({
        x: cursor,
        width: rectWidth,
        height: index % 8 === 0 ? 31 : 28,
      });
    }
    cursor += rectWidth;
  });
  return rects;
}

function buildCainRosetteData(serial: string) {
  const tailHex = Number.parseInt(serial.slice(-2), 16);
  const frequency = 0.28 + (Number.isFinite(tailHex) ? tailHex : 0) / 900;
  const ellipses = Array.from({ length: 68 }, (_, count) => ({
    rx: 202 + count * 0.85,
    ry: 64 + Math.sin(count * frequency) * 20,
    angle: (count * 180) / 68,
  }));
  const curves = Array.from({ length: 64 }, (_, count) => {
    const origin = 80 + count * 7;
    return `M-30 ${origin} Q165 ${origin - 174} 377 ${origin - 5 * count} T720 ${origin + 80} T1110 ${origin - 94}`;
  });
  return { ellipses, curves };
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isTerminalModeActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.hasAttribute("data-terminal-mode");
}

export const CainExorcistIdCard = forwardRef<
  CainBurstHandle,
  {
    sheetId: string;
    name: string;
    serial: string;
    portraitUrl: string | null;
    privateCard: boolean;
    previewDraft: boolean;
    cain: ResolvedCainIdCard;
  }
>(function CainExorcistIdCard(
  { sheetId, name, serial, portraitUrl, privateCard, previewDraft, cain },
  ref,
) {
  const rawUid = useId();
  const safeUid = rawUid.replace(/[^a-zA-Z0-9_-]/g, "");
  const crestId = `cain-crest-${safeUid}`;
  const sealArcId = `cain-seal-arc-${safeUid}`;

  const articleRef = useRef<HTMLElement>(null);
  const englishMarkRef = useRef<HTMLElement>(null);
  const portraitImgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const burstRafRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const burstSourceRef = useRef<"hover" | "manual" | null>(null);
  const lastHoverAtRef = useRef<number>(-2000);

  const [portraitBroken, setPortraitBroken] = useState(false);
  const [burstRun, setBurstRun] = useState<{
    token: number;
    mode: "animate" | "static";
  } | null>(null);

  const { blasphemy } = cain;

  useEffect(() => {
    setPortraitBroken(false);
  }, [portraitUrl, sheetId]);

  const rosette = useMemo(() => buildCainRosetteData(serial), [serial]);
  const barcodeRects = useMemo(() => buildCainBarcode(serial), [serial]);
  const markPosition = useMemo(
    () => getCainMarkBackgroundPosition(blasphemy),
    [blasphemy],
  );

  const stopBurst = useCallback(() => {
    if (burstRafRef.current !== null) {
      window.cancelAnimationFrame(burstRafRef.current);
      burstRafRef.current = null;
    }
    if (burstTimerRef.current !== null) {
      window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = null;
    }
    burstSourceRef.current = null;
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    setBurstRun(null);
  }, []);

  const startBurst = useCallback(
    (source: "hover" | "manual") => {
      if (isTerminalModeActive()) return;
      const reduced = prefersReducedMotion();
      if (source === "hover") {
        if (reduced) return;
        const now = performance.now();
        if (now - lastHoverAtRef.current < 500) return;
        lastHoverAtRef.current = now;
      }
      if (burstRafRef.current !== null) {
        window.cancelAnimationFrame(burstRafRef.current);
        burstRafRef.current = null;
      }
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = null;
      }
      burstSourceRef.current = source;
      setBurstRun((prev) => ({
        token: (prev?.token ?? 0) + 1,
        mode: reduced ? "static" : "animate",
      }));
    },
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      triggerHover: () => startBurst("hover"),
      stopHover: () => {
        if (burstSourceRef.current === "hover") {
          stopBurst();
        }
      },
      triggerManual: () => startBurst("manual"),
      stopAll: stopBurst,
    }),
    [startBurst, stopBurst],
  );

  useEffect(() => {
    stopBurst();
  }, [sheetId, blasphemy.id, stopBurst]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopBurst();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const motionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const handleMotionChange = () => {
      stopBurst();
    };
    motionQuery?.addEventListener?.("change", handleMotionChange);

    const terminalObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            if (isTerminalModeActive()) {
              stopBurst();
            }
          })
        : null;
    terminalObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-terminal-mode"],
    });

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      motionQuery?.removeEventListener?.("change", handleMotionChange);
      terminalObserver?.disconnect();
      stopBurst();
    };
  }, [stopBurst]);

  useEffect(() => {
    if (!burstRun) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.width = CAIN_BURST_WIDTH;
    canvas.height = CAIN_BURST_HEIGHT;

    const portrait = portraitBroken ? null : portraitImgRef.current;
    if (burstRun.mode === "static") {
      drawCainBurstFrame(
        canvas,
        blasphemy.index,
        0.45,
        blasphemy.accent,
        portrait,
        CAIN_DEFAULT_EYE_Y,
      );
      burstTimerRef.current = window.setTimeout(() => {
        burstTimerRef.current = null;
        stopBurst();
      }, 1300);
      return () => {
        if (burstTimerRef.current !== null) {
          window.clearTimeout(burstTimerRef.current);
          burstTimerRef.current = null;
        }
      };
    }

    const startTime = performance.now();
    const step = (now: number) => {
      if (isTerminalModeActive()) {
        stopBurst();
        return;
      }
      const phase = Math.min(1, (now - startTime) / CAIN_BURST_DURATION_MS);
      drawCainBurstFrame(
        canvas,
        blasphemy.index,
        phase,
        blasphemy.accent,
        portraitBroken ? null : portraitImgRef.current,
        CAIN_DEFAULT_EYE_Y,
      );
      if (phase < 1) {
        burstRafRef.current = window.requestAnimationFrame(step);
      } else {
        burstRafRef.current = null;
        stopBurst();
      }
    };
    burstRafRef.current = window.requestAnimationFrame(step);

    return () => {
      if (burstRafRef.current !== null) {
        window.cancelAnimationFrame(burstRafRef.current);
        burstRafRef.current = null;
      }
    };
  }, [burstRun, blasphemy.index, blasphemy.accent, portraitBroken, stopBurst]);

  useEffect(() => {
    const fitEnglishMark = () => {
      const label = englishMarkRef.current;
      const parent = label?.parentElement;
      if (!label || !parent) return;
      const scale = Math.min(
        1,
        parent.clientWidth / Math.max(1, label.offsetWidth),
      );
      label.style.transform = `scaleX(${scale})`;
    };
    fitEnglishMark();

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(fitEnglishMark)
        : null;
    if (observer && articleRef.current) {
      observer.observe(articleRef.current);
    }
    let cancelled = false;
    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) fitEnglishMark();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [blasphemy.en]);

  const cardStyle = useMemo(
    () =>
      ({
        "--cain-accent": blasphemy.accent,
        "--cain-print": blasphemy.print,
      }) as CSSProperties,
    [blasphemy.accent, blasphemy.print],
  );

  return (
    <div
      className="cain-id-shell"
      data-cain-card="true"
      data-cain-blasphemy={blasphemy.id}
      data-cain-bursting={burstRun ? "true" : undefined}
      style={cardStyle}
    >
      <article
        ref={articleRef}
        className={[
          "cain-pvc-card",
          privateCard ? "cain-pvc-card--classified" : "",
          previewDraft ? "cain-pvc-card--draft" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={`CAIN 驱魔人登记证：${name}，${blasphemy.roman} ${blasphemy.zh} ${blasphemy.en}`}
      >
        <svg className="cain-defs" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <symbol id={crestId} viewBox="0 0 80 90">
            <g stroke="currentColor" strokeWidth="1.4" fill="none">
              <path d="M3 20H77L40 86Z M40 2V89M19 64H61" />
              <circle cx="40" cy="35" r="27" strokeDasharray="1 3" />
            </g>
            <path
              fill="currentColor"
              fillRule="evenodd"
              d="M30 23Q19 19 19 31C12 44 27 63 50 69Q56 72 57 60Q64 38 54 30L62 20L59 17L48 23Q49 13 44 11L45 4L40 3L39 10L34 11L31 4L27 6L30 14Q26 15 30 23ZM23 28Q34 26 33 35Q22 42 27 50Q24 37 39 37Q40 57 51 63Q43 53 42 38Q50 38 52 52Q54 36 40 34Q32 33 39 22Q34 22 33 27ZM26 48Q33 58 46 62Q31 54 26 48ZM34 20Q36 11 43 17Q35 17 34 20Z"
            />
          </symbol>
        </svg>

        <svg
          className="cain-spiro"
          viewBox="0 0 1000 631"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g fill="none" stroke="#394a49" strokeWidth="0.94" opacity="0.195">
            {rosette.ellipses.map((item, index) => (
              <ellipse
                key={`e-${index}`}
                cx="736"
                cy="359"
                rx={item.rx}
                ry={item.ry}
                transform={`rotate(${item.angle} 736 359)`}
              />
            ))}
            {rosette.curves.map((curve, index) => (
              <path key={`c-${index}`} opacity="0.58" d={curve} />
            ))}
          </g>
          <use
            href={`#${crestId}`}
            opacity="0.055"
            x="529"
            y="127"
            width="380"
            height="390"
          />
        </svg>

        <header className="cain-cap">
          <div className="cain-wordmark">
            <svg aria-hidden="true">
              <use href={`#${crestId}`} />
            </svg>
            CAIN
          </div>
          <div className="cain-official">
            驱魔人登记证
            <small>REGISTERED EXORCIST</small>
          </div>
          <div className="cain-cat" aria-label={`类别 CAT ${cain.category}`}>
            <span>CAT</span>
            <b>{cain.category}</b>
          </div>
        </header>

        <div className="cain-photo">
          {portraitUrl && !portraitBroken ? (
            <img
              ref={portraitImgRef}
              className="cain-photo-img"
              src={portraitUrl}
              alt={`${name}的立绘`}
              draggable={false}
              onError={() => setPortraitBroken(true)}
            />
          ) : (
            <div className="cain-photo-fallback" aria-label="尚未设置立绘">
              <svg viewBox="0 0 80 110" fill="currentColor" aria-hidden="true">
                <circle cx="40" cy="36" r="18" />
                <path d="M8 108V91C8 55 72 55 72 91V108Z" />
              </svg>
              <span>NO PHOTO</span>
            </div>
          )}
          <span className="cain-photo-glare" aria-hidden="true" />
        </div>

        <div className="cain-info">
          <div className="cain-name-line">
            <span className="cain-name-zh" title={name}>
              {name}
            </span>
            {cain.latinName && (
              <b className="cain-name-latin" title={cain.latinName}>
                {cain.latinName}
              </b>
            )}
          </div>
          <div className="cain-row">
            <span>XID</span>
            <b className="cain-serial" title={sheetId}>
              {serial}
            </b>
          </div>
          <div className="cain-row">
            <span>AGND</span>
            <b className="cain-agenda" title={cain.agenda || undefined}>
              {cain.agenda || "—"}
            </b>
          </div>
          <div className="cain-blasphemy">
            <div className="cain-blasphemy-top">
              <span className="cain-blsph-roman">{blasphemy.roman}</span>
              <span className="cain-blsph-zh">{blasphemy.zh}</span>
              <small>BLSPH</small>
            </div>
            <strong ref={englishMarkRef} className="cain-blsph-en">
              {blasphemy.en}
            </strong>
          </div>
        </div>

        <div className="cain-imprint">
          <div className="cain-mark-box">
            <span
              className="cain-mark-sprite"
              aria-hidden="true"
              style={{ backgroundPosition: markPosition }}
            />
          </div>
          <span className="cain-register">
            {blasphemy.code} / {blasphemy.en}
          </span>
        </div>

        <div className="cain-seal" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <defs>
              <path
                id={sealArcId}
                d="M50 50m-39 0a39 39 0 1 1 78 0a39 39 0 1 1-78 0"
              />
            </defs>
            <g fill="none" stroke="currentColor">
              <circle cx="50" cy="50" r="48" strokeWidth="2.2" />
              <circle cx="50" cy="50" r="45" />
              <circle cx="50" cy="50" r="34" />
              <circle
                cx="50"
                cy="50"
                r="31"
                strokeWidth="2.4"
                strokeDasharray="1 2"
              />
            </g>
            <text
              fill="currentColor"
              fontSize="8"
              letterSpacing="1"
              fontFamily="monospace"
              fontWeight="bold"
            >
              <textPath href={`#${sealArcId}`} textLength="244">
                {"CASTLE • EXORCIST • FILED • CAIN • CASTLE • "}
              </textPath>
            </text>
            <use href={`#${crestId}`} x="26" y="23" width="48" height="54" />
          </svg>
        </div>

        <footer className="cain-bottom">
          <svg
            className="cain-barcode"
            viewBox="0 0 242 31"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {barcodeRects.map((rect, index) => (
              <rect
                key={index}
                x={rect.x}
                y={0}
                width={rect.width}
                height={rect.height}
                fill="currentColor"
              />
            ))}
          </svg>
          <span className="cain-motto">AS ABOVE, SO BELOW.</span>
          <b className="cain-castle">
            <i>c</i> CASTLE
          </b>
        </footer>

        <span className="cain-scuff" aria-hidden="true" />
        <span className="cain-glare" aria-hidden="true" />
      </article>

      {burstRun && (
        <canvas
          ref={canvasRef}
          className="cain-burst-canvas"
          width={CAIN_BURST_WIDTH}
          height={CAIN_BURST_HEIGHT}
          aria-hidden="true"
        />
      )}
    </div>
  );
});
