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
  CAIN_OBSIDIAN_SUBSTRATE_LAYOUT,
  getCainCategoryTitle,
  type ResolvedCainIdCard,
} from "../domain/cainIdCard";
import {
  CainClassicSpecimenViewport,
  type CainSpecimenViewportHandle,
} from "./CainClassicSpecimenViewport";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";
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

const OBSIDIAN_WORD_SPACING: Record<number, number> = {
  4: 156,
  5: 104,
  6: 64,
  7: 34,
  8: 24,
};

const OBSIDIAN_CAT_ROMAN_FONT_SIZE: Record<string, number> = {
  I: 19,
  II: 17,
  III: 15.5,
  IV: 16,
  V: 18,
  VI: 16,
  VII: 14,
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
  const specimenRef = useRef<CainSpecimenViewportHandle>(null);
  const specimenHoverRef = useRef(false);

  const [portraitBroken, setPortraitBroken] = useState(false);

  const { blasphemy, variant } = cain;
  const isObsidian = variant === "obsidian";
  const obsidianPlate = blasphemy.obsidian;
  const obsidianAssets = CAIN_OBSIDIAN_ASSETS[blasphemy.id];

  useEffect(() => {
    setPortraitBroken(false);
  }, [portraitUrl, sheetId]);

  const rosette = useMemo(() => buildCainRosetteData(serial), [serial]);
  const barcodeRects = useMemo(() => buildCainBarcode(serial), [serial]);
  const verticalBarcodeRects = useMemo(
    () => buildObsidianBarcode(serial),
    [serial],
  );

  const stopAllEffects = useCallback(() => {
    specimenHoverRef.current = false;
    specimenRef.current?.stopAll();
  }, []);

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
        if (!isObsidian) {
          specimenHoverRef.current = true;
          specimenRef.current?.startHover();
        }
      },
      stopHover: () => {
        if (!isObsidian) {
          specimenHoverRef.current = false;
          specimenRef.current?.stopHover();
        }
      },
      triggerManual: () => {
        if (!isObsidian) {
          specimenRef.current?.triggerManual();
        }
      },
      stopAll: stopAllEffects,
      setTilt,
    }),
    [isObsidian, stopAllEffects, setTilt],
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

  const obsidianWord = blasphemy.en;
  const categoryTitle = getCainCategoryTitle(cain.category);

  if (isObsidian) {
    const {
      frameLeft,
      frameRight,
      frameTop,
      frameBottom,
      dividerX,
      zhCenterX,
      zhY,
      zhFontSize,
      zhLetterSpacing,
      zhScaleY,
      wordX,
      wordY,
      wordFontSize,
    } = CAIN_OBSIDIAN_SUBSTRATE_LAYOUT;
    return (
      <div
        ref={shellRef}
        className="cain-id-shell cain-id-shell--obsidian"
        data-cain-card="true"
        data-cain-variant="obsidian"
        data-cain-blasphemy={blasphemy.id}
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
              <line x1={frameLeft} y1={frameTop} x2={frameRight} y2={frameTop} />
              <line x1={frameLeft} y1={frameBottom} x2={frameRight} y2={frameBottom} />
              <line x1={frameLeft} y1={frameTop} x2={frameLeft} y2={frameBottom} />
              <line x1={frameRight} y1={frameTop} x2={frameRight} y2={frameBottom} />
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
                <stop offset="0%" stopColor="#1d222d" stopOpacity="0.9" />
                <stop offset="50%" stopColor="#12151d" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#191e28" stopOpacity="0.9" />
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
                <stop offset="0%" stopColor="#c4cedf" stopOpacity="0.12" />
                <stop offset="38%" stopColor="#cbd5e4" stopOpacity="0.16" />
                <stop offset="48%" stopColor="#dfe6f2" stopOpacity="0.26" />
                <stop offset="50%" stopColor="#f2f6fc" stopOpacity="0.34" />
                <stop offset="54%" stopColor="#cdd6e5" stopOpacity="0.18" />
                <stop offset="64%" stopColor="#c4cedf" stopOpacity="0.13" />
                <stop offset="100%" stopColor="#c4cedf" stopOpacity="0.12" />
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
                <stop offset="50.5%" stopColor="#ffffff" stopOpacity="0.1" />
                <stop offset="54%" stopColor="#dfe5ef" stopOpacity="0.045" />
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
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.58" />
                <stop offset="34%" stopColor="#ffffff" stopOpacity="0.68" />
                <stop offset="48%" stopColor="#ffffff" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.9" />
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
                d={`M${dividerX} 34V597`}
                strokeWidth="0.7"
                strokeDasharray="2 4"
                opacity="0.58"
              />
              <path
                transform={`translate(${dividerX} 0)`}
                d="M0 24V38 M-7 31H7 M0 593V607 M-7 600H7"
                strokeWidth="0.85"
                opacity="0.76"
              />
            </g>
            <g mask={`url(#${wordMaskId})`}>
              <g
                data-obs-substrate-en="true"
                textAnchor="start"
                fontFamily="'CAIN Display','Noto Serif Display','Times New Roman',serif"
                fontSize={wordFontSize}
                fontWeight="700"
                letterSpacing={OBSIDIAN_WORD_SPACING[obsidianWord.length] ?? 28}
              >
                <text
                  className="cain-obs-substrate-en-fill"
                  x={wordX}
                  y={wordY}
                  fill="#cfd9eb"
                  fillOpacity="0.14"
                >
                  {obsidianWord}
                </text>
                <text
                  x={wordX}
                  y={wordY}
                  fill={`url(#${subVarnishId})`}
                  opacity="0.35"
                >
                  {obsidianWord}
                </text>
              </g>
              <g
                data-obs-substrate-zh="true"
                transform={`translate(0 315.5) scale(1 ${zhScaleY}) translate(0 -315.5)`}
                fontFamily="'Noto Serif CJK SC','Songti SC','SimSun',serif"
                fontWeight="700"
                fontSize={zhFontSize}
                textAnchor="middle"
                letterSpacing={zhLetterSpacing}
              >
                <text
                  x={zhCenterX + zhLetterSpacing * 0.5}
                  y={zhY}
                  fill="none"
                  stroke="#d4deee"
                  strokeOpacity="0.24"
                  strokeWidth="3.6"
                  strokeLinejoin="round"
                >
                  {blasphemy.zh}
                </text>
                <text
                  x={zhCenterX + zhLetterSpacing * 0.5}
                  y={zhY}
                  fill={`url(#${subFillId})`}
                  stroke={`url(#${subShineId})`}
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                >
                  {blasphemy.zh}
                </text>
                <text
                  x={zhCenterX + zhLetterSpacing * 0.5}
                  y={zhY}
                  fill={`url(#${subVarnishId})`}
                >
                  {blasphemy.zh}
                </text>
              </g>
            </g>
            <g
              data-obs-guilloche="true"
              fill="none"
              stroke="#c7d3e6"
              strokeWidth="0.92"
              opacity="0.14"
            >
              {rosette.ellipses.map((item, index) => (
                <ellipse
                  key={`obs-e-${index}`}
                  cx="736"
                  cy="359"
                  rx={item.rx}
                  ry={item.ry}
                  transform={`rotate(${item.angle} 736 359)`}
                />
              ))}
              {rosette.curves.map((curve, index) => (
                <path key={`obs-c-${index}`} opacity="0.62" d={curve} />
              ))}
            </g>
          </svg>

          <div className="cain-obs-art-clip" aria-hidden="true">
            <div
              key={blasphemy.id}
              className={`cain-obs-art-stage${obsidianPlate.mirrorX ? " is-mirror-x" : ""}`}
              style={obsidianArtStageStyle}
            >
              <img
                key={obsidianAssets.art}
                className="cain-obs-art-img"
                src={obsidianAssets.art}
                alt=""
                decoding="sync"
                fetchPriority="high"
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

          <div className="cain-obs-top-right">
            <div
              className="cain-obs-cat-badge"
              aria-label={`能级 CAT ${cain.category} ${categoryTitle}`}
            >
              <svg
                className="cain-obs-cat-tri"
                viewBox="0 0 64 56"
                aria-hidden="true"
              >
                <polygon
                  points="32,4 60,52 4,52"
                  fill="rgba(10, 12, 17, 0.86)"
                  stroke="#ffffff"
                  strokeWidth="3.4"
                  strokeLinejoin="miter"
                />
                <text
                  x="32"
                  y="43"
                  textAnchor="middle"
                  fill="#ffffff"
                  fontFamily="'CAIN Display','Noto Serif Display','Times New Roman',serif"
                  fontWeight="700"
                  fontSize={OBSIDIAN_CAT_ROMAN_FONT_SIZE[cain.category] ?? 16}
                >
                  {cain.category}
                </text>
              </svg>
              <span className="cain-obs-cat-rank">{categoryTitle}</span>
            </div>
            <b className="cain-obs-castle">
              <i>c</i> CASTLE
            </b>
          </div>

          <div className="cain-obs-accent-bar" aria-hidden="true" />

          <div className="cain-obs-photo">
            {portraitUrl && !portraitBroken ? (
              <img
                className="cain-obs-photo-img"
                src={portraitUrl}
                alt={`${name}的立绘`}
                decoding="async"
                fetchPriority="high"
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

          <div className="cain-obs-grain" aria-hidden="true" />
          <div className="cain-obs-film" aria-hidden="true" />
          {previewDraft && (
            <span className="cain-obs-draft-ring" aria-hidden="true" />
          )}
          <TabletopCardLightLayer surface="obsidian" />
        </article>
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
          <g
            data-classic-substrate-zh="true"
            transform="translate(0 315.5) scale(1 1.16) translate(0 -315.5)"
          >
            <text
              className="cain-spiro-zh"
              x={500 - 20 * 0.5}
              y="482"
              textAnchor="middle"
              letterSpacing="-20"
            >
              {blasphemy.zh}
            </text>
          </g>
          <use
            href={`#${crestId}`}
            opacity="0.055"
            x="529"
            y="127"
            width="380"
            height="390"
          />
          <g
            data-classic-guilloche="true"
            fill="none"
            stroke="#394a49"
            strokeWidth="0.94"
            opacity="0.22"
          >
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
              <path key={`c-${index}`} opacity="0.6" d={curve} />
            ))}
          </g>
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
          <div
            className="cain-cat-badge"
            aria-label={`能级 CAT ${cain.category} ${categoryTitle}`}
          >
            <svg
              className="cain-cat-tri"
              viewBox="0 0 64 56"
              aria-hidden="true"
            >
              <polygon
                points="32,4 60,52 4,52"
                fill="rgba(244, 243, 236, 0.72)"
                stroke="#191a19"
                strokeWidth="3.8"
                strokeLinejoin="miter"
              />
              <text
                x="32"
                y="43"
                textAnchor="middle"
                fill="#191a19"
                fontFamily="'CAIN Display','Noto Serif Display','Times New Roman',serif"
                fontWeight="700"
                fontSize={OBSIDIAN_CAT_ROMAN_FONT_SIZE[cain.category] ?? 16}
              >
                {cain.category}
              </text>
            </svg>
            <span className="cain-cat-rank">{categoryTitle}</span>
          </div>
        </header>

        <div className="cain-photo">
          {portraitUrl && !portraitBroken ? (
            <img
              className="cain-photo-img"
              src={portraitUrl}
              alt={`${name}的立绘`}
              decoding="async"
              fetchPriority="high"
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
        <TabletopCardLightLayer />
      </article>
    </div>
  );
});
