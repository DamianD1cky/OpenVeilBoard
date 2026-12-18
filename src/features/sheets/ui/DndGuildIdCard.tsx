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
  DND_ABILITIES,
  formatSignedMod,
  type ResolvedDndIdCard,
} from "../domain/dndIdCard";
import { DND_2024_ASSETS } from "./trpgCardAssets";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";
import "./trpgIdCards.css";

export interface DndCardTiltHandle {
  setTilt: (nx: number, ny: number) => void;
}

const ASTROLABE_RAYS = Array.from({ length: 36 }, (_, index) => ({
  deg: index * 10,
  opacity: index % 3 === 0 ? 0.55 : 0.22,
}));

function DndGuildCrestSvg() {
  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path
        d="M32 4 L54 14 V33 C54 47 43 56 32 61 C21 56 10 47 10 33 V14 Z"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <path
        d="M32 10 L48 18 V32 C48 43 40 50 32 54 C24 50 16 43 16 32 V18 Z"
        stroke="currentColor"
        strokeWidth="1"
      />
      <polygon
        points="32,16 36,28 48,32 36,36 32,48 28,36 16,32 28,28"
        fill="currentColor"
      />
    </svg>
  );
}

export const DndGuildIdCard = forwardRef<
  DndCardTiltHandle,
  {
    sheetId: string;
    name: string;
    serial: string;
    portraitUrl: string | null;
    privateCard: boolean;
    previewDraft: boolean;
    dnd: ResolvedDndIdCard;
  }
>(function DndGuildIdCard(
  { sheetId, name, serial, portraitUrl, privateCard, previewDraft, dnd },
  ref,
) {
  const rawUid = useId();
  const safeUid = rawUid.replace(/[^a-zA-Z0-9_-]/g, "");
  const subFillId = `dnd-sf-${safeUid}`;
  const subShineId = `dnd-ss-${safeUid}`;
  const subVarnishId = `dnd-sv-${safeUid}`;

  const shellRef = useRef<HTMLDivElement>(null);
  const subShineRef = useRef<SVGLinearGradientElement>(null);
  const subVarnishRef = useRef<SVGLinearGradientElement>(null);
  const [portraitBroken, setPortraitBroken] = useState(false);

  useEffect(() => {
    setPortraitBroken(false);
  }, [portraitUrl, sheetId]);

  const setTilt = useCallback((nx: number, ny: number) => {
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
        "--dnd-uv-shine-active",
        `${(50 - nx * 42 - ny * 10).toFixed(1)}%`,
      );
    }
  }, []);

  useImperativeHandle(ref, () => ({ setTilt }), [setTilt]);

  const derived = dnd.derived;
  const cls = derived.cls;
  const assets = DND_2024_ASSETS[cls.id];

  const shellStyle = useMemo(
    () =>
      ({
        "--dnd-accent": cls.accent,
        "--dnd-print": cls.print,
        "--dnd-gold-tint": cls.goldTint,
      }) as CSSProperties,
    [cls.accent, cls.print, cls.goldTint],
  );

  if (dnd.variant === "obsidian") {
    const classWordSize =
      cls.en.length >= 9
        ? 76
        : cls.en.length >= 7
          ? 90
          : cls.en.length >= 6
            ? 106
            : 122;
    const specialLabel = derived.spellDc !== null ? "SPELL DC" : "INIT";
    const specialVal =
      derived.spellDc !== null && derived.spellAtk !== null
        ? `${derived.spellDc} (${formatSignedMod(derived.spellAtk)})`
        : formatSignedMod(derived.init);

    return (
      <div
        ref={shellRef}
        className="trpg-id-shell trpg-id-shell--dnd-obsidian"
        data-trpg-card="dnd"
        data-dnd-variant="obsidian"
        data-dnd-class={cls.id}
        style={shellStyle}
      >
        <article
          className={[
            "dnd-card",
            "dnd-card--obsidian",
            privateCard ? "dnd-card--classified" : "",
            previewDraft ? "dnd-card--draft" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-label={`D&D 2024 黑金公会证：${name}，${cls.zh} ${cls.en}`}
        >
          <div className="dnd-obs-grain" aria-hidden="true" />
          <svg
            className="dnd-obs-substrate"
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
                <stop offset="0%" stopColor="#221e17" stopOpacity="0.92" />
                <stop offset="50%" stopColor="#11100d" stopOpacity="0.86" />
                <stop offset="100%" stopColor="#1e1a13" stopOpacity="0.92" />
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
                <stop offset="0%" stopColor="#c9ab67" stopOpacity="0.1" />
                <stop offset="44%" stopColor="#e5c87e" stopOpacity="0.24" />
                <stop offset="50%" stopColor="#fff0c2" stopOpacity="0.44" />
                <stop offset="56%" stopColor="#c9ab67" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#c9ab67" stopOpacity="0.08" />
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
                <stop offset="46%" stopColor="#f7df9d" stopOpacity="0.08" />
                <stop offset="50.5%" stopColor="#ffffff" stopOpacity="0.16" />
                <stop offset="55%" stopColor="#f7df9d" stopOpacity="0.05" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <g fill="none" stroke="#d7b46a" opacity="0.26">
              <path
                d="M24 46V24H46 M954 24H976V46 M24 585V607H46 M954 607H976V585"
                strokeWidth="1.2"
              />
              <path
                d="M474 34V597"
                strokeWidth="0.8"
                strokeDasharray="2 4"
                opacity="0.52"
              />
            </g>
            <text
              x="494"
              y="318"
              textAnchor="start"
              fontFamily="'CAIN Display','Noto Serif Display',Georgia,serif"
              fontSize="122"
              fontWeight="700"
              letterSpacing="-2"
              fill={`url(#${subFillId})`}
              stroke={`url(#${subShineId})`}
              strokeWidth="1.25"
            >
              {`LV.${String(derived.level).padStart(2, "0")}`}
            </text>
            <text
              x="494"
              y="318"
              textAnchor="start"
              fontFamily="'CAIN Display','Noto Serif Display',Georgia,serif"
              fontSize="122"
              fontWeight="700"
              letterSpacing="-2"
              fill={`url(#${subVarnishId})`}
            >
              {`LV.${String(derived.level).padStart(2, "0")}`}
            </text>
            <text
              x="496"
              y="432"
              textAnchor="start"
              fontFamily="'CAIN Display','Noto Serif Display',Georgia,serif"
              fontSize={Math.round(classWordSize * 0.78)}
              fontWeight="900"
              letterSpacing="3"
              fill={`url(#${subFillId})`}
              stroke={`url(#${subShineId})`}
              strokeWidth="1.1"
            >
              {cls.en}
            </text>
            <text
              x="496"
              y="432"
              textAnchor="start"
              fontFamily="'CAIN Display','Noto Serif Display',Georgia,serif"
              fontSize={Math.round(classWordSize * 0.78)}
              fontWeight="900"
              letterSpacing="3"
              fill={`url(#${subVarnishId})`}
            >
              {cls.en}
            </text>
            <g>
              <rect
                x="496"
                y="48"
                width="6"
                height="6"
                transform="rotate(45 499 51)"
                fill={cls.goldTint}
                opacity="0.9"
              />
              <text
                x="513"
                y="56"
                fontFamily="monospace"
                fontSize="13"
                fontWeight="700"
                letterSpacing="3"
                fill="#e8d6ab"
                opacity="0.88"
              >
                {`SRD 5.2.1 · CLASS ${cls.code}`}
              </text>
              <line
                x1="496"
                y1="74"
                x2="680"
                y2="74"
                stroke="#d7b46a"
                strokeWidth="0.9"
                opacity="0.32"
              />
              <text
                x="496"
                y="96"
                fontFamily="'Noto Serif CJK SC','Songti SC',serif"
                fontSize="17"
                fontWeight="700"
                letterSpacing="3"
                fill="#f3ebd8"
                opacity="0.85"
              >
                {`${cls.zh} · ${cls.subclassZh}`}
              </text>
            </g>
          </svg>

          <div className="dnd-obs-art-clip" aria-hidden="true">
            <div
              className="dnd-obs-art-stage"
              style={
                {
                  "--dnd-art-mask": `url("${assets.art}")`,
                  "--dnd-uv-mask": `url("${assets.uvMask}")`,
                } as CSSProperties
              }
            >
              <img
                className="dnd-obs-art-img"
                src={assets.art}
                alt=""
                draggable={false}
              />
              <div className="dnd-obs-uv-spot" />
            </div>
          </div>

          <header className="dnd-obs-head">
            <div className="dnd-obs-brand">
              <DndGuildCrestSvg />
              <span>GUILD</span>
            </div>
            <div className="dnd-obs-head-sub">
              <b>冒险者公会</b>
              <small>CHARTER · 2024 ED</small>
            </div>
          </header>

          <div className="dnd-obs-photo">
            {portraitUrl && !portraitBroken ? (
              <img
                className="dnd-obs-photo-img"
                src={portraitUrl}
                alt={`${name}的立绘`}
                draggable={false}
                onError={() => setPortraitBroken(true)}
              />
            ) : (
              <div
                className="dnd-obs-photo-fallback"
                aria-label="尚未设置立绘"
              >
                <svg viewBox="0 0 80 110" fill="currentColor" aria-hidden="true">
                  <circle cx="40" cy="36" r="18" />
                  <path d="M8 108V91C8 55 72 55 72 91V108Z" />
                </svg>
                <span>NO PHOTO</span>
              </div>
            )}
            <span className="dnd-obs-photo-ticks" aria-hidden="true" />
          </div>

          <div
            className={`dnd-obs-insp${dnd.heroicInspiration ? " is-lit" : ""}`}
          >
            <b>✦</b>
            <small>{dnd.heroicInspiration ? "英勇激励" : "未激活"}</small>
          </div>

          <div
            className="dnd-obs-class-crest"
            title={`${cls.zh} ${cls.en}`}
            aria-hidden="true"
          >
            <span
              className="dnd-icon-mask"
              style={
                {
                  "--icon-mask": `url("${assets.iconMask}")`,
                } as CSSProperties
              }
            />
          </div>

          <div className="dnd-obs-identity">
            <b className="dnd-obs-name" title={name}>
              {name}
            </b>
            <div className="dnd-obs-meta">
              {`${derived.species.zh} · ${derived.background.zh} (${derived.background.featZh})`}
            </div>
            <div className="dnd-obs-lv-bar">
              <span>{`LV ${derived.level} · PB ${formatSignedMod(derived.pb)}`}</span>
              <strong title={serial}>{`d${cls.hitDie} · ${dnd.alignment}`}</strong>
            </div>
          </div>

          <div className="dnd-obs-telemetry">
            <div className="dnd-obs-stat">
              <span>AC 护甲</span>
              <strong>{derived.ac}</strong>
            </div>
            <div className="dnd-obs-stat">
              <span>HP 生命</span>
              <strong>{`${derived.hpCurrent}/${derived.hpMax}`}</strong>
            </div>
            <div className="dnd-obs-stat">
              <span>{specialLabel}</span>
              <strong>{specialVal}</strong>
            </div>
            <div className="dnd-obs-stat">
              <span>SPD / PP</span>
              <strong>{`${derived.speed}/${derived.passivePerception}`}</strong>
            </div>
          </div>

          <div className="dnd-obs-film" aria-hidden="true" />
          <TabletopCardLightLayer surface="obsidian" />
        </article>
      </div>
    );
  }

  const activeMasteries =
    dnd.masteries.length > 0 ? dnd.masteries : cls.defaultMasteries;

  return (
    <div
      ref={shellRef}
      className="trpg-id-shell trpg-id-shell--dnd-parchment"
      data-trpg-card="dnd"
      data-dnd-variant="parchment"
      data-dnd-class={cls.id}
      style={shellStyle}
    >
      <article
        className={[
          "dnd-card",
          "dnd-card--parchment",
          privateCard ? "dnd-card--classified" : "",
          previewDraft ? "dnd-card--draft" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={`D&D 2024 羊皮纸公会证：${name}，${cls.zh} ${cls.en}`}
      >
        <svg
          className="dnd-guilloche"
          viewBox="0 0 1000 631"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g fill="none" stroke="#6c5634" strokeWidth="0.85" opacity="0.17">
            <circle cx="740" cy="320" r="245" />
            <circle cx="740" cy="320" r="215" strokeDasharray="3 4" />
            <circle cx="740" cy="320" r="175" />
            <circle cx="740" cy="320" r="120" strokeDasharray="2 3" />
            <ellipse
              cx="740"
              cy="320"
              rx="260"
              ry="95"
              transform="rotate(-24 740 320)"
            />
            <ellipse
              cx="740"
              cy="320"
              rx="260"
              ry="95"
              transform="rotate(24 740 320)"
            />
            {ASTROLABE_RAYS.map((ray) => (
              <line
                key={ray.deg}
                x1="740"
                y1="320"
                x2="960"
                y2="320"
                transform={`rotate(${ray.deg} 740 320)`}
                opacity={ray.opacity}
              />
            ))}
          </g>
        </svg>

        <header className="dnd-head">
          <div className="dnd-guild-brand">
            <DndGuildCrestSvg />
            <div className="dnd-guild-title">
              <b>冒险者公会执照</b>
              <small>ADVENTURERS&apos; GUILD · D&amp;D 2024 SRD 5.2.1</small>
            </div>
          </div>
          <div className="dnd-head-right">
            <div
              className={`dnd-insp-badge${dnd.heroicInspiration ? " is-lit" : ""}`}
            >
              <span>✦</span>
              <span>{dnd.heroicInspiration ? "英勇激励" : "INSP"}</span>
            </div>
            <div className="dnd-lv-plate">
              <span>LV</span>
              <b>{derived.level}</b>
              <span>{`PB ${formatSignedMod(derived.pb)}`}</span>
            </div>
          </div>
        </header>

        <div className="dnd-photo">
          {portraitUrl && !portraitBroken ? (
            <img
              className="dnd-photo-img"
              src={portraitUrl}
              alt={`${name}的立绘`}
              draggable={false}
              onError={() => setPortraitBroken(true)}
            />
          ) : (
            <div className="dnd-photo-fallback" aria-label="尚未设置立绘">
              <svg viewBox="0 0 80 110" fill="currentColor" aria-hidden="true">
                <circle cx="40" cy="36" r="18" />
                <path d="M8 108V91C8 55 72 55 72 91V108Z" />
              </svg>
              <span>NO PHOTO</span>
            </div>
          )}
        </div>

        <div className="dnd-wax-seal" aria-hidden="true">
          <span
            className="dnd-icon-mask"
            style={
              {
                "--icon-mask": `url("${assets.iconMask}")`,
              } as CSSProperties
            }
          />
        </div>

        <div className="dnd-center">
          <div className="dnd-name-block">
            <div className="dnd-name-top">
              <span className="dnd-name-zh" title={name}>
                {name}
              </span>
              {dnd.latinName && (
                <span className="dnd-name-en" title={dnd.latinName}>
                  {dnd.latinName}
                </span>
              )}
              <span className="dnd-align-tag">{dnd.alignment}</span>
            </div>
            <div className="dnd-meta-line">
              {`物种 ${derived.species.zh} ${derived.species.en} · 背景 ${derived.background.zh} · 起源专长 ${derived.background.featZh}`}
            </div>
          </div>

          <div className="dnd-class-band">
            <strong>{`${cls.en} · ${cls.zh}`}</strong>
            <span>{cls.subclassZh}</span>
            <b>{`d${cls.hitDie}`}</b>
          </div>

          <div className="dnd-combat-grid">
            <div className="dnd-combat-cell">
              <span>AC 护甲</span>
              <strong>{derived.ac}</strong>
            </div>
            <div className="dnd-combat-cell">
              <span>HP 生命</span>
              <strong>{`${derived.hpCurrent}/${derived.hpMax}`}</strong>
            </div>
            <div className="dnd-combat-cell">
              <span>INIT 先攻</span>
              <strong>{formatSignedMod(derived.init)}</strong>
            </div>
            <div className="dnd-combat-cell">
              <span>SPD 速度</span>
              <strong>{`${derived.speed}ft`}</strong>
            </div>
          </div>

          <div className="dnd-special-strip">
            {derived.spellDc !== null &&
            derived.spellAtk !== null &&
            cls.spellAbility ? (
              <span>
                SPELL DC <b>{derived.spellDc}</b> · ATK{" "}
                <b>{formatSignedMod(derived.spellAtk)}</b> (
                {cls.spellAbility.toUpperCase()})
              </span>
            ) : (
              <span>
                MASTERY:{" "}
                <b>{activeMasteries.slice(0, 3).join(" · ") || "—"}</b>
              </span>
            )}
            <span title={serial}>{`PP ${derived.passivePerception}`}</span>
          </div>
        </div>

        <div className="dnd-emblem-plaque">
          <div className="dnd-emblem-stage">
            <img
              className="dnd-class-art-img"
              src={assets.art}
              alt={`${cls.zh} ${cls.en} 职业原画`}
              draggable={false}
            />
          </div>
          <div className="dnd-emblem-foot">{`${cls.code} / ${cls.en}`}</div>
        </div>

        <footer className="dnd-footer">
          <div className="dnd-ab-pills">
            {DND_ABILITIES.map((ability) => (
              <span key={ability.key} className="dnd-ab-pill">
                <span>{ability.label}</span>
                {formatSignedMod(derived.mods[ability.key])}
              </span>
            ))}
          </div>
          <div className="dnd-death-pips" aria-label="死亡豁免">
            <span>DS</span>
            {[0, 1, 2].map((index) => (
              <i
                key={`pass-${index}`}
                className={`dnd-pip-dot${index < dnd.deathPass ? " is-pass" : ""}`}
              />
            ))}
            <span>/</span>
            {[0, 1, 2].map((index) => (
              <i
                key={`fail-${index}`}
                className={`dnd-pip-dot${index < dnd.deathFail ? " is-fail" : ""}`}
              />
            ))}
          </div>
        </footer>

        <span className="trpg-card-scuff" aria-hidden="true" />
        <span className="trpg-card-glare" aria-hidden="true" />
        <TabletopCardLightLayer />
      </article>
    </div>
  );
});
