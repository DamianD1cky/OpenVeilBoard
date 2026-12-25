import type { BackdropId, PropPresetIcon, StickerKind } from "./ir.ts";

export function getPresetPropSvgDataUrl(kind: PropPresetIcon, _label?: string): string {
  let inner = "";
  switch (kind) {
    case "key":
      inner = `<g stroke="#2a1d12" stroke-width="4.5" stroke-linejoin="round"><circle cx="48" cy="60" r="24" fill="#cfa251"/><circle cx="48" cy="60" r="10" fill="none" stroke="#2a1d12" stroke-width="4.5"/><path d="M70 55 H138 V67 H124 V80 H112 V67 H98 V76 H86 V67 H70 Z" fill="#cfa251"/></g>`;
      break;
    case "lantern":
      inner = `<g stroke="#261b14" stroke-width="4.5" stroke-linejoin="round"><path d="M58 26 C58 12 102 12 102 26" fill="none"/><rect x="54" y="26" width="52" height="14" rx="4" fill="#4f5659"/><path d="M50 40 H110 L116 98 H44 Z" fill="#f7cf74"/><path d="M70 52 Q80 40 90 52 Q95 72 80 84 Q65 72 70 52 Z" fill="#fff5d0" stroke="none"/><rect x="40" y="98" width="80" height="16" rx="4" fill="#43494c"/></g>`;
      break;
    case "revolver":
      inner = `<g stroke="#221e1c" stroke-width="4.5" stroke-linejoin="round"><path d="M22 44 H122 V58 H88 L76 74 H62 L50 108 H28 L42 66 H22 Z" fill="#5e656d"/><rect x="54" y="48" width="26" height="20" rx="4" fill="#3e444a"/><path d="M30 106 L39 70 L53 72 L45 108 Z" fill="#7c4e2d"/></g>`;
      break;
    case "letter":
      inner = `<g stroke="#32261b" stroke-width="4" stroke-linejoin="round"><rect x="20" y="26" width="120" height="76" rx="4" fill="#efe2c4"/><path d="M20 28 L80 72 L140 28" fill="none"/><circle cx="80" cy="70" r="13" fill="#9c2820" stroke="#5c1410"/></g>`;
      break;
    case "watch":
      inner = `<g stroke="#2a1f14" stroke-width="4.5"><rect x="68" y="12" width="24" height="16" rx="4" fill="#cfa251"/><circle cx="80" cy="72" r="42" fill="#d4aa5b"/><circle cx="80" cy="72" r="33" fill="#f8f0dc"/><line x1="80" y1="72" x2="80" y2="50" stroke-linecap="round"/><line x1="80" y1="72" x2="98" y2="79" stroke-linecap="round"/><circle cx="80" cy="72" r="4" fill="#2a1f14"/></g>`;
      break;
    default:
      inner = `<g stroke="#2a1d14" stroke-width="4.5" stroke-linejoin="round"><rect x="30" y="16" width="100" height="96" rx="6" fill="#5f2720"/><rect x="44" y="16" width="80" height="96" rx="4" fill="#753128"/><rect x="56" y="34" width="56" height="38" fill="none" stroke="#d8b46c" stroke-width="3.5"/><line x1="65" y1="53" x2="103" y2="53" stroke="#d8b46c" stroke-width="3.5"/></g>`;
      break;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 124" width="160" height="124">${inner}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const BACKDROP_LABELS: Record<BackdropId, string> = {
  "rainy-alley": "雨夜旧巷",
  "tavern-night": "暖灯酒馆",
  "archive-study": "档案书房",
  "fog-dock": "灰雾码头",
  "crimson-stage": "古典红台",
};

export function LayeredCardboardBackdrop({
  backdropId,
}: {
  backdropId: BackdropId;
}) {
  switch (backdropId) {
    case "rainy-alley":
      return (
        <div className="vt-backdrop vt-backdrop-rainy" aria-hidden="true">
          {/* Far sky flat */}
          <svg
            className="vt-flat vt-flat-far"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient id="rainSky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1b2638" />
                <stop offset="65%" stopColor="#2c3e54" />
                <stop offset="100%" stopColor="#3d4958" />
              </linearGradient>
            </defs>
            <rect width="960" height="460" fill="url(#rainSky)" />
            <circle
              cx="740"
              cy="92"
              r="42"
              fill="#f4e6bf"
              stroke="#fbf5e6"
              strokeWidth="6"
            />
            {/* Cardboard hanging raincloud */}
            <line
              x1="210"
              y1="0"
              x2="210"
              y2="56"
              stroke="#ece2ce"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
            <path
              d="M140 94 C132 70 156 54 182 60 C196 42 232 42 246 62 C270 58 286 76 278 96 Z"
              fill="#4c5c70"
              stroke="#f5ecd8"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <g stroke="#a8c7e0" strokeWidth="2.2" opacity="0.45">
              <line x1="160" y1="115" x2="148" y2="165" />
              <line x1="205" y1="120" x2="193" y2="170" />
              <line x1="250" y1="114" x2="238" y2="164" />
              <line x1="480" y1="70" x2="465" y2="135" />
              <line x1="590" y1="88" x2="575" y2="152" />
              <line x1="820" y1="90" x2="806" y2="150" />
            </g>
          </svg>
          {/* Midground brick warehouse cardboard flat */}
          <svg
            className="vt-flat vt-flat-mid"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMax slice"
          >
            <path
              d="M-10 460 L-10 152 L170 118 L320 156 L320 120 L650 120 L650 158 L810 126 L970 162 L970 460 Z"
              fill="#332c2f"
              stroke="#f5ecd8"
              strokeWidth="5"
              strokeLinejoin="round"
            />
            {/* Iron warehouse door in center */}
            <rect
              x="408"
              y="186"
              width="144"
              height="218"
              rx="4"
              fill="#465159"
              stroke="#1f1a1c"
              strokeWidth="5"
            />
            <line
              x1="480"
              y1="186"
              x2="480"
              y2="404"
              stroke="#1f1a1c"
              strokeWidth="4"
            />
            <rect
              x="426"
              y="220"
              width="36"
              height="52"
              fill="#2b333a"
              stroke="#1f1a1c"
              strokeWidth="3"
            />
            <rect
              x="498"
              y="220"
              width="36"
              height="52"
              fill="#2b333a"
              stroke="#1f1a1c"
              strokeWidth="3"
            />
            {/* Tiny "向内拉" paper sign */}
            <rect
              x="495"
              y="286"
              width="42"
              height="22"
              rx="2"
              fill="#fbf3df"
              stroke="#2d2018"
              strokeWidth="2"
            />
            <text
              x="516"
              y="301"
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#9e2f24"
            >
              向内拉
            </text>
            {/* Glowing warm windows */}
            <rect x="78" y="196" width="46" height="62" fill="#e5b869" stroke="#221a19" strokeWidth="4" />
            <rect x="148" y="196" width="46" height="62" fill="#c9954d" stroke="#221a19" strokeWidth="4" />
            <rect x="752" y="196" width="48" height="62" fill="#e5b869" stroke="#221a19" strokeWidth="4" />
          </svg>
          {/* Foreground cutout streetlamp & cobblestone flat */}
          <svg
            className="vt-flat vt-flat-fore"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMax slice"
          >
            <rect x="0" y="388" width="960" height="72" fill="#292427" />
            <path
              d="M116 410 L116 146 Q116 112 148 112 L162 112"
              fill="none"
              stroke="#1d181a"
              strokeWidth="12"
              strokeLinecap="round"
            />
            <circle cx="166" cy="128" r="24" fill="#ffe194" opacity="0.28" />
            <polygon
              points="152,114 180,114 174,142 158,142"
              fill="#ffe4a1"
              stroke="#241c1a"
              strokeWidth="4"
            />
            {/* Wooden crates cutout on right */}
            <rect
              x="792"
              y="324"
              width="86"
              height="74"
              fill="#7c5636"
              stroke="#f5ecd8"
              strokeWidth="5"
            />
            <line x1="792" y1="324" x2="878" y2="398" stroke="#47301e" strokeWidth="4" />
          </svg>
        </div>
      );

    case "tavern-night":
      return (
        <div className="vt-backdrop vt-backdrop-tavern" aria-hidden="true">
          <svg
            className="vt-flat vt-flat-far"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <linearGradient id="tavernWall" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3c241b" />
                <stop offset="100%" stopColor="#5b3725" />
              </linearGradient>
            </defs>
            <rect width="960" height="460" fill="url(#tavernWall)" />
            {/* Hanging warm paper lamps */}
            {[220, 480, 740].map((cx) => (
              <g key={cx}>
                <line x1={cx} y1="0" x2={cx} y2="74" stroke="#24140e" strokeWidth="3" />
                <circle cx={cx} cy="96" r="56" fill="#ffcf77" opacity="0.2" />
                <path
                  d={`M${cx - 32} 96 L${cx - 18} 68 L${cx + 18} 68 L${cx + 32} 96 Z`}
                  fill="#f3b859"
                  stroke="#fbf3e1"
                  strokeWidth="5"
                  strokeLinejoin="round"
                />
              </g>
            ))}
          </svg>
          <svg
            className="vt-flat vt-flat-mid"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMax slice"
          >
            {/* Tavern shelves & bottles paper flat */}
            <rect
              x="120"
              y="148"
              width="720"
              height="240"
              rx="8"
              fill="#492a1e"
              stroke="#f5ebd5"
              strokeWidth="5"
            />
            <rect x="150" y="220" width="660" height="12" fill="#2e1911" />
            <rect x="150" y="302" width="660" height="12" fill="#2e1911" />
            {[185, 224, 260, 320, 620, 660, 710, 750].map((x, idx) => (
              <rect
                key={x}
                x={x}
                y={idx % 2 === 0 ? 176 : 186}
                width="20"
                height={idx % 2 === 0 ? 44 : 34}
                rx="4"
                fill={idx % 3 === 0 ? "#5f8c66" : idx % 3 === 1 ? "#b65a3c" : "#d19b48"}
                stroke="#24150f"
                strokeWidth="3"
              />
            ))}
            {/* Framed nautical map */}
            <rect
              x="398"
              y="164"
              width="164"
              height="112"
              fill="#ead9b7"
              stroke="#7e532b"
              strokeWidth="7"
            />
            <path
              d="M418 232 Q456 196 492 224 T544 198"
              fill="none"
              stroke="#8c4230"
              strokeWidth="3"
              strokeDasharray="6 4"
            />
          </svg>
          <svg
            className="vt-flat vt-flat-fore"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMax slice"
          >
            <rect
              x="60"
              y="362"
              width="840"
              height="98"
              fill="#6e4328"
              stroke="#f5ebd5"
              strokeWidth="5"
            />
            <rect x="60" y="362" width="840" height="16" fill="#8b5937" />
          </svg>
        </div>
      );

    case "archive-study":
      return (
        <div className="vt-backdrop vt-backdrop-study" aria-hidden="true">
          <svg
            className="vt-flat vt-flat-far"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMid slice"
          >
            <rect width="960" height="460" fill="#23322c" />
            <rect x="90" y="90" width="220" height="310" fill="#3a281d" stroke="#f2e6ce" strokeWidth="5" />
            <rect x="650" y="90" width="220" height="310" fill="#3a281d" stroke="#f2e6ce" strokeWidth="5" />
            <circle cx="480" cy="186" r="68" fill="#efe2c3" stroke="#7d5830" strokeWidth="8" />
            <line x1="480" y1="186" x2="480" y2="146" stroke="#2c1f16" strokeWidth="5" strokeLinecap="round" />
            <line x1="480" y1="186" x2="514" y2="198" stroke="#9d342b" strokeWidth="4" strokeLinecap="round" />
          </svg>
        </div>
      );

    case "fog-dock":
      return (
        <div className="vt-backdrop vt-backdrop-dock" aria-hidden="true">
          <svg
            className="vt-flat vt-flat-far"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMid slice"
          >
            <rect width="960" height="460" fill="#283842" />
            <path
              d="M0 320 Q160 286 320 318 T640 314 T960 320 L960 460 L0 460 Z"
              fill="#1c2a33"
              stroke="#efe7d6"
              strokeWidth="5"
            />
            <path
              d="M680 310 L712 118 L748 118 L780 310 Z"
              fill="#d8cfbd"
              stroke="#241e1c"
              strokeWidth="5"
            />
            <polygon points="712,138 748,138 754,174 706,174" fill="#b73c32" />
            <polygon points="700,214 760,214 766,252 694,252" fill="#b73c32" />
            <circle cx="730" cy="108" r="24" fill="#ffe69f" opacity="0.5" />
          </svg>
        </div>
      );

    default:
      return (
        <div className="vt-backdrop vt-backdrop-crimson" aria-hidden="true">
          <svg
            className="vt-flat vt-flat-far"
            viewBox="0 0 960 460"
            preserveAspectRatio="xMidYMid slice"
          >
            <rect width="960" height="460" fill="#3a1921" />
            <circle cx="480" cy="190" r="190" fill="#d99a48" opacity="0.12" />
            <path
              d="M120 390 L840 390 L920 460 L40 460 Z"
              fill="#6f462c"
              stroke="#f5ead3"
              strokeWidth="5"
            />
          </svg>
        </div>
      );
  }
}

export function ComicPaperSticker({
  kind,
  label,
}: {
  kind: StickerKind;
  label?: string;
}) {
  return (
    <div className={`vt-sticker vt-sticker-${kind}`}>
      {kind === "sweat" && (
        <svg viewBox="0 0 64 76" width="44" height="52">
          <path
            d="M32 8 C46 28 54 40 54 50 C54 62 44 70 32 70 C20 70 10 62 10 50 C10 40 18 28 32 8 Z"
            fill="#5ec2f0"
            stroke="#fbf5e8"
            strokeWidth="8"
            strokeLinejoin="round"
          />
          <path
            d="M32 10 C45 29 52 40 52 50 C52 60 43 68 32 68 C21 68 12 60 12 50 C12 40 19 29 32 10 Z"
            fill="#5ec2f0"
            stroke="#1f2d3d"
            strokeWidth="3.5"
          />
          <path
            d="M24 44 Q24 54 30 58"
            fill="none"
            stroke="#ffffff"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </svg>
      )}
      {kind === "vein" && (
        <svg viewBox="0 0 72 72" width="48" height="48">
          <g
            fill="none"
            stroke="#fbf5e8"
            strokeWidth="12"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M14 28 Q28 28 28 14" />
            <path d="M58 28 Q44 28 44 14" />
            <path d="M14 44 Q28 44 28 58" />
            <path d="M58 44 Q44 44 44 58" />
          </g>
          <g
            fill="none"
            stroke="#d63333"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M14 28 Q28 28 28 14" />
            <path d="M58 28 Q44 28 44 14" />
            <path d="M14 44 Q28 44 28 58" />
            <path d="M58 44 Q44 44 44 58" />
          </g>
        </svg>
      )}
      {kind === "bang" && (
        <svg viewBox="0 0 64 76" width="46" height="54">
          <path
            d="M24 10 L40 10 L36 46 L28 46 Z"
            fill="#e44332"
            stroke="#fbf5e8"
            strokeWidth="9"
            strokeLinejoin="round"
          />
          <circle
            cx="32"
            cy="61"
            r="7"
            fill="#e44332"
            stroke="#fbf5e8"
            strokeWidth="8"
          />
          <path
            d="M24 10 L40 10 L36 46 L28 46 Z"
            fill="#e44332"
            stroke="#2a1916"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <circle
            cx="32"
            cy="61"
            r="6.5"
            fill="#e44332"
            stroke="#2a1916"
            strokeWidth="3.2"
          />
        </svg>
      )}
      {kind === "question" && (
        <svg viewBox="0 0 68 78" width="46" height="54">
          <text
            x="34"
            y="60"
            textAnchor="middle"
            fontSize="54"
            fontWeight="900"
            fill="#f2b841"
            stroke="#fbf5e8"
            strokeWidth="12"
            paintOrder="stroke"
          >
            ?
          </text>
          <text
            x="34"
            y="60"
            textAnchor="middle"
            fontSize="54"
            fontWeight="900"
            fill="#f2b841"
            stroke="#2a1c14"
            strokeWidth="3.5"
            paintOrder="stroke"
          >
            ?
          </text>
        </svg>
      )}
      {kind === "sparkle" && (
        <svg viewBox="0 0 78 78" width="52" height="52">
          <path
            d="M39 6 L46 30 L70 39 L46 48 L39 72 L32 48 L8 39 L32 30 Z"
            fill="#ffd65a"
            stroke="#fbf5e8"
            strokeWidth="9"
            strokeLinejoin="round"
          />
          <path
            d="M39 8 L45 31 L68 39 L45 47 L39 70 L33 47 L10 39 L33 31 Z"
            fill="#ffd65a"
            stroke="#422a11"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {kind === "gloom" && (
        <svg viewBox="0 0 96 74" width="68" height="52">
          <path
            d="M18 46 C12 32 24 18 40 22 C48 10 68 12 74 26 C86 26 90 40 82 48 Z"
            fill="#485366"
            stroke="#fbf5e8"
            strokeWidth="9"
            strokeLinejoin="round"
          />
          <path
            d="M18 46 C12 32 24 18 40 22 C48 10 68 12 74 26 C86 26 90 40 82 48 Z"
            fill="#485366"
            stroke="#1c222b"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <g stroke="#2a3548" strokeWidth="3.5" strokeLinecap="round">
            <line x1="28" y1="54" x2="25" y2="68" />
            <line x1="48" y1="54" x2="45" y2="70" />
            <line x1="68" y1="54" x2="65" y2="68" />
          </g>
        </svg>
      )}
      {kind === "heart" && (
        <svg viewBox="0 0 72 68" width="46" height="44">
          <path
            d="M36 60 C18 46 10 34 10 22 C10 12 18 6 26 6 C32 6 36 12 36 14 C36 12 40 6 46 6 C54 6 62 12 62 22 C62 34 54 46 36 60 Z"
            fill="#e85d75"
            stroke="#fbf5e8"
            strokeWidth="9"
            strokeLinejoin="round"
          />
          <path
            d="M36 58 C19 45 12 34 12 22 C12 13 19 8 26 8 C32 8 36 13 36 15 C36 13 40 8 46 8 C53 8 60 13 60 22 C60 34 53 45 36 58 Z"
            fill="#e85d75"
            stroke="#2f171c"
            strokeWidth="3"
          />
        </svg>
      )}
      {(kind === "fumble" || kind === "crit") && (
        <div className={`vt-stamp-cutout vt-stamp-${kind}`}>
          <span>{label || (kind === "crit" ? "大成功!" : "大失败!")}</span>
        </div>
      )}
    </div>
  );
}
