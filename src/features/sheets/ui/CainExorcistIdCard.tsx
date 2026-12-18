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
import type { ResolvedCainIdCard } from "../domain/cainIdCard";
import {
  CAIN_BURST_DURATION_MS,
  CAIN_BURST_HEIGHT,
  CAIN_BURST_WIDTH,
  CAIN_DEFAULT_EYE_Y,
  CAIN_OBSIDIAN_BURST_HEIGHT,
  drawCainBurstFrame,
} from "./cainBurstEffects";
import {
  CainClassicSpecimenViewport,
  type CainSpecimenViewportHandle,
} from "./CainClassicSpecimenViewport";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import "./cainIdCard.css";

export interface CainBurstHandle {
  triggerHover: () => void;
  stopHover: () => void;
  triggerManual: () => void;
  stopAll: () => void;
  setTilt?: (nx: number, ny: number) => void;
}

interface CainBarcodeRect {
  x: number;
  width: number;
  height: number;
}

interface CainVerticalBarcodeRect {
  y: number;
  width: number;
  height: number;
}

const OBSIDIAN_ROMAN_SIZES = [445, 395, 315, 250] as const;
const OBSIDIAN_ROMAN_X = [744, 752, 768, 782] as const;
const OBSIDIAN_WORD_SPECS: Record<number, { size: number; track: number }> = {
  4: { size: 158, track: 50 },
  5: { size: 148, track: 36 },
  6: { size: 134, track: 24 },
  7: { size: 122, track: 16 },
  8: { size: 108, track: 12 },
};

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

function buildObsidianBarcode(serial: string): CainVerticalBarcodeRect[] {
  const values: number[] = [3, 1, 3, 2];
  for (const character of serial) {
    const nibble = Number.parseInt(character, 16) || 0;
    for (let bit = 0; bit < 4; bit++) {
      values.push((nibble >> bit) & 1 ? 3 : 1, bit === 1 ? 2 : 1);
    }
  }
  values.push(2, 2, 4);
  const total = values.reduce((sum, width) => sum + width, 0);
  const unit = 217 / Math.max(1, total);
  let cursor = 0;
  const rects: CainVerticalBarcodeRect[] = [];
  values.forEach((width, index) => {
    const rectHeight = width * unit;
    if (index % 2 === 0) {
      rects.push({
        y: cursor,
        width: index % 8 === 0 ? 43 : 38,
        height: rectHeight,
      });
    }
    cursor += rectHeight;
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
  const subFillId = `cain-sub-fill-${safeUid}`;
  const subShineId = `cain-sub-shine-${safeUid}`;
  const subVarnishId = `cain-sub-varnish-${safeUid}`;
  const wordMaskGradId = `cain-word-mask-grad-${safeUid}`;
  const wordMaskId = `cain-word-mask-${safeUid}`;

  const shellRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const englishMarkRef = useRef<HTMLElement>(null);
  const obsNameRef = useRef<HTMLElement>(null);
  const subShineRef = useRef<SVGLinearGradientElement>(null);
  const subVarnishRef = useRef<SVGLinearGradientElement>(null);
  const portraitImgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const specimenRef = useRef<CainSpecimenViewportHandle>(null);
  const specimenHoverRef = useRef(false);
  const burstRafRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const burstSourceRef = useRef<"hover" | "manual" | null>(null);
  const lastHoverAtRef = useRef<number>(-2000);

  const [portraitBroken, setPortraitBroken] = useState(false);
  const [burstRun, setBurstRun] = useState<{
    token: number;
    mode: "animate" | "static";
  } | null>(null);

  const { blasphemy, variant } = cain;
  const isObsidian = variant === "obsidian";
  const obsidianPlate = blasphemy.obsidian;
  const obsidianAssets = CAIN_OBSIDIAN_ASSETS[blasphemy.id];
  const burstHeight = isObsidian ? CAIN_OBSIDIAN_BURST_HEIGHT : CAIN_BURST_HEIGHT;
  const burstAccent = isObsidian ? obsidianPlate.accent : blasphemy.accent;

  useEffect(() => {
    setPortraitBroken(false);
  }, [portraitUrl, sheetId]);

  const rosette = useMemo(() => buildCainRosetteData(serial), [serial]);
  const barcodeRects = useMemo(() => buildCainBarcode(serial), [serial]);
  const verticalBarcodeRects = useMemo(
    () => buildObsidianBarcode(serial),
    [serial],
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

  const stopAllEffects = useCallback(() => {
    stopBurst();
    specimenHoverRef.current = false;
    specimenRef.current?.stopAll();
  }, [stopBurst]);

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

  const setTilt = useCallback(
    (nx: number, ny: number) => {
      const shift = nx * 360 + ny * 90;
      if (subShineRef.current) {
        subShineRef.current.setAttribute("x1", String(-150 - shift));
        subShineRef.current.setAttribute("x2", String(1150 - shift));
      }
      if (subVarnishRef.current) {
        subVarnishRef.current.setAttribute("x1", String(-120 - shift));
        subVarnishRef.current.setAttribute("x2", String(1120 - shift));
      }
      if (shellRef.current) {
        shellRef.current.style.setProperty(
          "--cain-uv-shine-active",
          `${(50 - nx * 42 - ny * 10).toFixed(1)}%`,
        );
      }
      if (!isObsidian && specimenHoverRef.current) {
        specimenRef.current?.setTilt(nx, ny);
      }
    },
    [isObsidian],
  );

  useImperativeHandle(
    ref,
    () => ({
      triggerHover: () => {
        startBurst("hover");
        if (!isObsidian) {
          specimenHoverRef.current = true;
          specimenRef.current?.startHover();
        }
      },
      stopHover: () => {
        if (burstSourceRef.current === "hover") {
          stopBurst();
        }
        if (!isObsidian) {
          specimenHoverRef.current = false;
          specimenRef.current?.stopHover();
        }
      },
      triggerManual: () => {
        startBurst("manual");
        if (!isObsidian) {
          specimenRef.current?.triggerManual();
        }
      },
      stopAll: stopAllEffects,
      setTilt,
    }),
    [isObsidian, startBurst, stopBurst, stopAllEffects, setTilt],
  );

  useEffect(() => {
    stopAllEffects();
  }, [sheetId, blasphemy.id, variant, stopAllEffects]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopAllEffects();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const motionQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const handleMotionChange = () => {
      stopAllEffects();
    };
    motionQuery?.addEventListener?.("change", handleMotionChange);

    const terminalObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            if (isTerminalModeActive()) {
              stopAllEffects();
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
      stopAllEffects();
    };
  }, [stopAllEffects]);

  useEffect(() => {
    if (!burstRun) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    canvas.width = CAIN_BURST_WIDTH;
    canvas.height = burstHeight;

    const portrait = portraitBroken ? null : portraitImgRef.current;
    if (burstRun.mode === "static") {
      drawCainBurstFrame(
        canvas,
        blasphemy.id,
        0.45,
        burstAccent,
        portrait,
        CAIN_DEFAULT_EYE_Y,
        variant,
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
        blasphemy.id,
        phase,
        burstAccent,
        portraitBroken ? null : portraitImgRef.current,
        CAIN_DEFAULT_EYE_Y,
        variant,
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
  }, [
    burstRun,
    blasphemy.id,
    burstAccent,
    burstHeight,
    variant,
    portraitBroken,
    stopBurst,
  ]);

  useEffect(() => {
    const fitLabels = () => {
      const label = isObsidian ? obsNameRef.current : englishMarkRef.current;
      const parent = label?.parentElement;
      if (!label || !parent) return;
      const scale = Math.min(
        1,
        parent.clientWidth / Math.max(1, label.offsetWidth),
      );
      label.style.transform = `scaleX(${scale})`;
    };
    fitLabels();

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(fitLabels)
        : null;
    if (observer && articleRef.current) {
      observer.observe(articleRef.current);
    }
    let cancelled = false;
    document.fonts?.ready
      ?.then(() => {
        if (!cancelled) fitLabels();
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [isObsidian, blasphemy.en, name]);

  const cardStyle = useMemo(
    () =>
      ({
        "--cain-accent": isObsidian ? obsidianPlate.accent : blasphemy.accent,
        "--cain-print": blasphemy.print,
      }) as CSSProperties,
    [isObsidian, obsidianPlate.accent, blasphemy.accent, blasphemy.print],
  );

  const obsidianArtStageStyle = useMemo(
    () =>
      ({
        "--cain-obs-ar": String(obsidianPlate.ar),
        "--cain-obs-h": obsidianPlate.h,
        "--cain-obs-top": obsidianPlate.top,
        "--cain-obs-bottom": obsidianPlate.bottom,
        "--cain-obs-right": obsidianPlate.right,
        "--cain-obs-art-mask": `url("${obsidianAssets.art}")`,
        "--cain-obs-uv-mask": `url("${obsidianAssets.uvMask}")`,
      }) as CSSProperties,
    [obsidianPlate, obsidianAssets],
  );

  const romanIndex = Math.min(blasphemy.roman.length - 1, 3);
  const obsidianRomanSize = OBSIDIAN_ROMAN_SIZES[romanIndex] ?? 250;
  const obsidianRomanX = OBSIDIAN_ROMAN_X[romanIndex] ?? 782;
  const obsidianWord = blasphemy.en;
  const obsidianWordSpec = OBSIDIAN_WORD_SPECS[obsidianWord.length] ?? {
    size: 116,
    track: 16,
  };
  const obsidianZhFirst = blasphemy.zh[0] ?? "";
  const obsidianZhSecond = blasphemy.zh[1] ?? "";

  if (isObsidian) {
    return (
      <div
        ref={shellRef}
        className="cain-id-shell cain-id-shell--obsidian"
        data-cain-card="true"
        data-cain-variant="obsidian"
        data-cain-blasphemy={blasphemy.id}
        data-cain-bursting={burstRun ? "true" : undefined}
        style={cardStyle}
      >
        <article
          ref={articleRef}
          className={[
            "cain-obs-card",
            obsidianPlate.darkRelief ? "cain-obs-card--dark-relief" : "",
            privateCard ? "cain-pvc-card--classified" : "",
            previewDraft ? "cain-obs-card--draft" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-label={`CAIN 驱魔人黑卡：${name}，${blasphemy.roman} ${blasphemy.zh} ${blasphemy.en}`}
        >
          <svg
            className="cain-defs"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <symbol id={crestId} viewBox="0 0 80 90">
              <g fill="none" stroke="currentColor" strokeWidth="1.6">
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
            className="cain-obs-engraving"
            viewBox="0 0 1000 631"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <g fill="none" stroke="#a6aebc" strokeWidth="0.6" opacity="0.065">
              <line x1="36" y1="36" x2="964" y2="36" />
              <line x1="36" y1="595" x2="964" y2="595" />
              <line x1="36" y1="36" x2="36" y2="595" />
              <line x1="964" y1="36" x2="964" y2="595" />
            </g>
          </svg>

          <svg
            className="cain-obs-substrate"
            viewBox="0 0 1000 631"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id={subFillId}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <stop offset="0%" stopColor="#1a1d24" stopOpacity="0.9" />
                <stop offset="50%" stopColor="#0f1116" stopOpacity="0.84" />
                <stop offset="100%" stopColor="#181b21" stopOpacity="0.9" />
              </linearGradient>
              <linearGradient
                ref={subShineRef}
                id={subShineId}
                x1="-85.2"
                y1="0%"
                x2="1214.8"
                y2="100%"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#b8c0cd" stopOpacity="0.05" />
                <stop offset="38%" stopColor="#b8c0cd" stopOpacity="0.09" />
                <stop offset="48%" stopColor="#d2d8e2" stopOpacity="0.17" />
                <stop offset="50%" stopColor="#e4e8ef" stopOpacity="0.22" />
                <stop offset="54%" stopColor="#b8c0cd" stopOpacity="0.11" />
                <stop offset="64%" stopColor="#b8c0cd" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#b8c0cd" stopOpacity="0.05" />
              </linearGradient>
              <linearGradient
                ref={subVarnishRef}
                id={subVarnishId}
                x1="-55.2"
                y1="0%"
                x2="1184.8"
                y2="90%"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="42%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="48%" stopColor="#dfe5ef" stopOpacity="0.055" />
                <stop offset="50.5%" stopColor="#ffffff" stopOpacity="0.095" />
                <stop offset="54%" stopColor="#dfe5ef" stopOpacity="0.04" />
                <stop offset="60%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
              <linearGradient
                id={wordMaskGradId}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.26" />
                <stop offset="32%" stopColor="#ffffff" stopOpacity="0.32" />
                <stop offset="46%" stopColor="#ffffff" stopOpacity="1" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
              </linearGradient>
              <mask id={wordMaskId}>
                <rect
                  x="0"
                  y="0"
                  width="1000"
                  height="631"
                  fill={`url(#${wordMaskGradId})`}
                />
              </mask>
            </defs>
            <g fill="none" stroke="#c8d0dc" opacity="0.16">
              <path
                d="M22 44V22H44 M956 22H978V44 M22 587V609H44 M956 609H978V587"
                strokeWidth="1.1"
              />
              <path
                d="M462 34V597"
                strokeWidth="0.7"
                strokeDasharray="2 4"
                opacity="0.58"
              />
              <path
                d="M462 24V38 M455 31H469 M462 593V607 M455 600H469"
                strokeWidth="0.85"
                opacity="0.76"
              />
            </g>
            <g>
              <text
                x={obsidianRomanX}
                y="420"
                textAnchor="middle"
                fontFamily="'CAIN Display','Noto Serif Display','Times New Roman',serif"
                fontSize={obsidianRomanSize}
                fontWeight="400"
                letterSpacing="-10"
                fill={`url(#${subFillId})`}
                stroke={`url(#${subShineId})`}
                strokeWidth="1.15"
              >
                {blasphemy.roman}
              </text>
              <text
                x={obsidianRomanX}
                y="420"
                textAnchor="middle"
                fontFamily="'CAIN Display','Noto Serif Display','Times New Roman',serif"
                fontSize={obsidianRomanSize}
                fontWeight="400"
                letterSpacing="-10"
                fill={`url(#${subVarnishId})`}
              >
                {blasphemy.roman}
              </text>
              <g mask={`url(#${wordMaskId})`}>
                <text
                  x="500"
                  y="562"
                  textAnchor="middle"
                  fontFamily="'CAIN Display','Noto Serif Display','Times New Roman',serif"
                  fontSize={obsidianWordSpec.size}
                  fontWeight="700"
                  letterSpacing={obsidianWordSpec.track}
                  fill={`url(#${subFillId})`}
                  stroke={`url(#${subShineId})`}
                  strokeWidth="1.0"
                >
                  {obsidianWord}
                </text>
                <text
                  x="500"
                  y="562"
                  textAnchor="middle"
                  fontFamily="'CAIN Display','Noto Serif Display','Times New Roman',serif"
                  fontSize={obsidianWordSpec.size}
                  fontWeight="700"
                  letterSpacing={obsidianWordSpec.track}
                  fill={`url(#${subVarnishId})`}
                >
                  {obsidianWord}
                </text>
              </g>
              <g
                fontFamily="'Noto Serif CJK SC','Songti SC','SimSun',serif"
                fontWeight="700"
                fontSize="90"
                textAnchor="middle"
              >
                <text
                  x="524"
                  y="254"
                  fill={`url(#${subFillId})`}
                  stroke={`url(#${subShineId})`}
                  strokeWidth="0.95"
                >
                  {obsidianZhFirst}
                </text>
                <text
                  x="524"
                  y="362"
                  fill={`url(#${subFillId})`}
                  stroke={`url(#${subShineId})`}
                  strokeWidth="0.95"
                >
                  {obsidianZhSecond}
                </text>
                <text x="524" y="254" fill={`url(#${subVarnishId})`}>
                  {obsidianZhFirst}
                </text>
                <text x="524" y="362" fill={`url(#${subVarnishId})`}>
                  {obsidianZhSecond}
                </text>
              </g>
            </g>
            <g>
              <rect
                x="484"
                y="48.5"
                width="5"
                height="5"
                transform="rotate(45 486.5 51)"
                fill={obsidianPlate.accent}
                opacity="0.74"
              />
              <text
                x="499"
                y="55"
                fontFamily="'CAIN Serif','Noto Serif','Times New Roman',serif"
                fontSize="11.5"
                fontWeight="700"
                letterSpacing="3.2"
                fill="#d9dfe8"
                opacity="0.72"
              >
                {`NO.${blasphemy.code} · ${blasphemy.roman}`}
              </text>
              <line
                x1="484"
                y1="75"
                x2="624"
                y2="75"
                stroke="#c8d0dc"
                strokeWidth="0.75"
                opacity="0.2"
              />
              <line
                x1="484"
                y1="75"
                x2="512"
                y2="75"
                stroke={obsidianPlate.accent}
                strokeWidth="1.2"
                opacity="0.55"
              />
              <text
                x="484"
                y="95"
                fontFamily="'Noto Serif CJK SC','Songti SC','SimSun',serif"
                fontSize="13.5"
                fontWeight="600"
                letterSpacing="4"
                fill="#d6dce6"
                opacity="0.58"
              >
                {blasphemy.zh}
              </text>
              <text
                x="536"
                y="94.5"
                fontFamily="'CAIN Serif','Noto Serif','Times New Roman',serif"
                fontSize="10"
                fontWeight="400"
                letterSpacing="3"
                fill="#9aa3b4"
                opacity="0.58"
              >
                {obsidianWord}
              </text>
            </g>
          </svg>

          <div className="cain-obs-art-clip" aria-hidden="true">
            <div
              className={`cain-obs-art-stage${obsidianPlate.mirrorX ? " is-mirror-x" : ""}`}
              style={obsidianArtStageStyle}
            >
              <img
                className="cain-obs-art-img"
                src={obsidianAssets.art}
                alt=""
                draggable={false}
              />
              <div className="cain-obs-uv-ink" />
              <div className="cain-obs-uv-spot" />
            </div>
          </div>

          <header className="cain-obs-head">
            <div className="cain-obs-brand">
              <svg aria-hidden="true">
                <use href={`#${crestId}`} />
              </svg>
              <span>CAIN</span>
            </div>
            <div className="cain-obs-title">
              <b>驱魔人登记</b>
              <small>EXORCIST REGISTRY</small>
            </div>
          </header>

          <div className="cain-obs-accent-bar" aria-hidden="true" />

          <div className="cain-obs-photo">
            {portraitUrl && !portraitBroken ? (
              <img
                ref={portraitImgRef}
                className="cain-obs-photo-img"
                src={portraitUrl}
                alt={`${name}的立绘`}
                draggable={false}
                onError={() => setPortraitBroken(true)}
              />
            ) : (
              <div className="cain-obs-photo-fallback" aria-label="尚未设置立绘">
                <svg viewBox="0 0 80 110" fill="currentColor" aria-hidden="true">
                  <circle cx="40" cy="36" r="18" />
                  <path d="M8 108V91C8 55 72 55 72 91V108Z" />
                </svg>
                <span>NO PHOTO</span>
              </div>
            )}
            <span className="cain-obs-photo-ticks" aria-hidden="true" />
          </div>

          <svg
            className="cain-obs-serialbars"
            viewBox="0 0 43 217"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {verticalBarcodeRects.map((rect, index) => (
              <rect
                key={index}
                x={0}
                y={rect.y}
                width={rect.width}
                height={rect.height}
              />
            ))}
          </svg>

          <div className="cain-obs-emboss" aria-hidden="true">
            <svg viewBox="0 0 110 110">
              <g fill="none" stroke="currentColor">
                <circle cx="55" cy="55" r="51" strokeWidth="1.35" />
                <circle cx="55" cy="55" r="47.5" strokeWidth="0.7" />
                <circle
                  cx="55"
                  cy="55"
                  r="43.5"
                  strokeWidth="4.4"
                  strokeDasharray="1 2.2"
                />
                <circle cx="55" cy="55" r="39" strokeWidth="0.7" />
              </g>
              <use href={`#${crestId}`} x="24" y="19" width="62" height="72" />
            </svg>
          </div>

          <div className="cain-obs-identity">
            <b ref={obsNameRef} className="cain-obs-name" title={name}>
              {name}
            </b>
            <div className="cain-obs-xid">
              <span>XID</span>
              <strong title={sheetId}>{serial}</strong>
            </div>
          </div>

          <div className="cain-obs-micro-footer" aria-hidden="true">
            {`CASTLE · BLSPH-${blasphemy.code}`}
          </div>

          <div className="cain-obs-grain" aria-hidden="true" />
          <div className="cain-obs-film" aria-hidden="true" />
          {previewDraft && (
            <span className="cain-obs-draft-ring" aria-hidden="true" />
          )}
        </article>

        {burstRun && (
          <canvas
            ref={canvasRef}
            className="cain-burst-canvas cain-burst-canvas--obsidian"
            width={CAIN_BURST_WIDTH}
            height={CAIN_OBSIDIAN_BURST_HEIGHT}
            aria-hidden="true"
          />
        )}
      </div>
    );
  }

  return (
    <div
      ref={shellRef}
      className="cain-id-shell"
      data-cain-card="true"
      data-cain-variant="classic"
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
            <CainClassicSpecimenViewport
              ref={specimenRef}
              blasphemy={blasphemy}
              artUrl={obsidianAssets.art}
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
