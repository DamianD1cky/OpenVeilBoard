import { useMemo, type CSSProperties } from "react";
import {
  GENERIC_CARD_DEFAULT_ISSUER,
  getIdCardIdentity,
} from "../domain/idCard";
import type { SheetEnvelope } from "../domain/types";
import {
  CAIN_GRAPHITE_URL,
  CAIN_OBSIDIAN_BACK_BASE_URL,
  CAIN_OBSIDIAN_BACK_CORNEA_GLINT_URL,
  CAIN_OBSIDIAN_BACK_EYE_APERTURE_URL,
  CAIN_OBSIDIAN_BACK_FLARE_MASK_URL,
  CAIN_OBSIDIAN_BACK_IRIS_INNER_URL,
  CAIN_OBSIDIAN_BACK_IRIS_MASK_URL,
  CAIN_OBSIDIAN_BACK_IRIS_RING_URL,
  CAIN_OBSIDIAN_BACK_PUPIL_CORE_URL,
  CAIN_OBSIDIAN_BACK_TENDRILS_FG_URL,
  CAIN_OBSIDIAN_BACK_TENDRILS_MASK_URL,
  CAIN_OBSIDIAN_BACK_UV_SEAL_MASK_URL,
} from "./cainObsidianAssets";
import {
  CAIN_CLASSIC_BACK_CICADA_EYES_URL,
  CAIN_CLASSIC_BACK_CICADA_INK_URL,
  CAIN_CLASSIC_BACK_CICADA_WINGS_MASK_URL,
  CAIN_CLASSIC_BACK_DEPT_CRESTS_URL,
  CAIN_CLASSIC_BACK_RED_SEAL_URL,
  CAIN_CLASSIC_BACK_UV_SEAL_MASK_URL,
} from "./cainClassicAssets";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";

export type CardBackThemeKey =
  | "cain-obsidian"
  | "cain-classic"
  | "coc-1920s"
  | "coc-modern"
  | "dnd-classic"
  | "dnd-obsidian"
  | "generic";

export function resolveCardBackTheme(sheet: SheetEnvelope): CardBackThemeKey {
  const card = getIdCardIdentity(sheet);
  if (card.cainCard) {
    return card.cainCard.variant === "obsidian"
      ? "cain-obsidian"
      : "cain-classic";
  }
  if (card.cocCard) {
    return card.cocCard.era === "modern" ? "coc-modern" : "coc-1920s";
  }
  if (card.dndCard) {
    return card.dndCard.variant === "obsidian" ? "dnd-obsidian" : "dnd-classic";
  }
  return "generic";
}

function buildBackBarcodeBars(serial: string): Array<{ x: number; w: number }> {
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 1;
  const push = (w: number, gap: number) => {
    bars.push({ x: cursor, w });
    cursor += w + gap;
  };
  push(1.4, 1.1);
  push(1.4, 1.8);
  const src = (serial || "00000000").padEnd(10, "0");
  for (let i = 0; i < src.length; i++) {
    const v = Number.parseInt(src[i] ?? "0", 16) || 0;
    push(0.9 + (v & 1) * 1.1, 1.0 + ((v >> 1) & 1) * 0.8);
    push(1.0 + ((v >> 2) & 1) * 1.0, 1.1 + ((v >> 3) & 1) * 0.9);
  }
  push(1.4, 1.1);
  push(1.4, 0);
  return bars;
}

export function PhysicalIdCardBack({
  sheet,
  scanEnabled = false,
}: {
  sheet: SheetEnvelope;
  scanEnabled?: boolean;
}) {
  const card = getIdCardIdentity(sheet);
  const theme = resolveCardBackTheme(sheet);
  const bars = useMemo(() => buildBackBarcodeBars(card.serial), [card.serial]);
  const isDarkSurface =
    theme === "cain-obsidian" ||
    theme === "dnd-obsidian" ||
    theme === "coc-modern";

  const accentStyle: CSSProperties | undefined = card.cainCard
    ? ({
        "--id-back-accent":
          theme === "cain-obsidian"
            ? card.cainCard.blasphemy.obsidian.accent
            : card.cainCard.blasphemy.print,
      } as CSSProperties)
    : undefined;

  const headerLeft = (() => {
    if (theme === "cain-obsidian" || theme === "cain-classic") {
      return "C.A.I.N. // CENTRAL ADMINISTRATION";
    }
    if (theme === "coc-1920s") return "ARKHAM INVESTIGATIVE ARCHIVE · 1920s";
    if (theme === "coc-modern") return "FEDERAL BUREAU // FIELD CREDENTIAL";
    if (theme === "dnd-classic" || theme === "dnd-obsidian") {
      return "ADVENTURERS' GUILD // REGISTRY SEAL";
    }
    const issuerTag =
      card.issuer === GENERIC_CARD_DEFAULT_ISSUER ? "VEILBOARD" : card.issuer;
    return `${issuerTag} // ${card.title}`;
  })();

  const headerRight = (() => {
    if (card.cainCard) {
      return `CAT ${card.cainCard.category} · ${card.cainCard.blasphemy.roman}`;
    }
    if (card.cocCard) {
      return card.cocCard.occupation || "INVESTIGATOR";
    }
    if (card.dndCard) {
      return `LV ${card.dndCard.derived.level} · ${card.dndCard.derived.cls.zh}`;
    }
    return card.privateCard ? "CLASSIFIED" : `${card.code} · PUBLIC`;
  })();

  const signatureText = (() => {
    if (card.cainCard?.latinName) return card.cainCard.latinName;
    return card.name;
  })();

  const dossierText =
    card.intro?.trim() ||
    (card.cainCard
      ? `主显亵渎：${card.cainCard.blasphemy.roman} ${card.cainCard.blasphemy.zh}（${card.cainCard.blasphemy.en}） · 能级 CAT ${card.cainCard.category}。本证件仅限 C.A.I.N. 现役驱魔人于任务期间出示。`
      : card.cocCard
        ? `调查员档案：${card.cocCard.occupation || "调查员"} · HP ${card.cocCard.derived.hpCurrent}/${card.cocCard.derived.hpMax} · SAN ${card.cocCard.derived.sanCurrent}/${card.cocCard.derived.sanMax}。`
        : card.dndCard
          ? `${card.dndCard.derived.species.zh} · ${card.dndCard.derived.cls.zh}（LV ${card.dndCard.derived.level}） · AC ${card.dndCard.derived.ac} · HP ${card.dndCard.derived.hpCurrent}/${card.dndCard.derived.hpMax}。`
          : "持证人须妥善保管本档案证件；如遗失或内容变更，请立即向主持人与归档处报备核销。");

  const legalClause = (() => {
    if (theme === "cain-obsidian") {
      return "PROPERTY OF C.A.I.N. · UNAUTHORIZED DUPLICATION OR PSYCHIC TAMPERING PROHIBITED";
    }
    if (theme === "cain-classic") {
      return "IF FOUND, RETURN IMMEDIATELY TO NEAREST C.A.I.N. CASTLE DISPATCH · NON-TRANSFERABLE";
    }
    if (theme === "coc-1920s") {
      return "SEALED UNDER ARCHIVAL PROTOCOL · PRESENT ONLY UPON AUTHORIZED INQUIRY";
    }
    if (theme === "coc-modern") {
      return "OFFICIAL CREDENTIAL · REPORT LOSS IMMEDIATELY TO FIELD OPERATIONS DESK";
    }
    if (theme === "dnd-classic" || theme === "dnd-obsidian") {
      return "SEALED BY THE GUILD CHANCERY · VALID ACROSS ALL CHARTERED REALMS";
    }
    return "VEILBOARD ARCHIVE CREDENTIAL · NON-TRANSFERABLE · VERIFY SERIAL ON TABLETOP";
  })();

  const showMagstripe =
    theme !== "coc-1920s" && theme !== "dnd-classic" && theme !== "dnd-obsidian";

  if (theme === "cain-obsidian") {
    const obsidianBackStyle = {
      ...accentStyle,
      "--cain-back-aperture-mask": `url("${CAIN_OBSIDIAN_BACK_EYE_APERTURE_URL}")`,
      "--cain-back-tendril-mask": `url("${CAIN_OBSIDIAN_BACK_TENDRILS_MASK_URL}")`,
      "--cain-back-iris-mask": `url("${CAIN_OBSIDIAN_BACK_IRIS_MASK_URL}")`,
      "--cain-back-flare-mask": `url("${CAIN_OBSIDIAN_BACK_FLARE_MASK_URL}")`,
      "--cain-back-uv-seal-mask": `url("${CAIN_OBSIDIAN_BACK_UV_SEAL_MASK_URL}")`,
      "--cain-back-graphite": `url("${CAIN_GRAPHITE_URL}")`,
    } as CSSProperties;

    return (
      <article
        className={`phys-id-back phys-id-back--cain-obsidian phys-id-back--artwork${card.privateCard ? " phys-id-back--classified" : ""}`}
        style={obsidianBackStyle}
        data-card-back-theme={theme}
        data-card-back-art="cain-obsidian"
        data-card-back-fx="obsidian-eye"
        aria-label={`${card.name}黑卡背面`}
      >
        <img
          className="phys-id-back-art-img"
          src={CAIN_OBSIDIAN_BACK_BASE_URL}
          alt=""
          decoding="async"
          draggable={false}
        />
        <span className="phys-id-back-obsidian-grain" aria-hidden="true" />
        <div className="phys-id-back-eye-aperture" aria-hidden="true">
          <div className="phys-id-back-iris-outer">
            <img
              className="phys-id-back-eyeball-img"
              src={CAIN_OBSIDIAN_BACK_IRIS_RING_URL}
              alt=""
              decoding="async"
              draggable={false}
            />
            <span className="phys-id-back-iris-holo" />
          </div>
          <div className="phys-id-back-iris-inner">
            <img
              className="phys-id-back-eyeball-img"
              src={CAIN_OBSIDIAN_BACK_IRIS_INNER_URL}
              alt=""
              decoding="async"
              draggable={false}
            />
          </div>
          <div className="phys-id-back-pupil-core">
            <img
              className="phys-id-back-eyeball-img"
              src={CAIN_OBSIDIAN_BACK_PUPIL_CORE_URL}
              alt=""
              decoding="async"
              draggable={false}
            />
          </div>
          <div className="phys-id-back-cornea-glint">
            <img
              className="phys-id-back-eyeball-img"
              src={CAIN_OBSIDIAN_BACK_CORNEA_GLINT_URL}
              alt=""
              decoding="async"
              draggable={false}
            />
            <span className="phys-id-back-cornea-sheen" />
          </div>
          <span className="phys-id-back-eye-lid-shadow" />
        </div>
        <img
          className="phys-id-back-tendrils-fg"
          src={CAIN_OBSIDIAN_BACK_TENDRILS_FG_URL}
          alt=""
          decoding="async"
          draggable={false}
        />
        <span className="phys-id-back-tendril-fx" aria-hidden="true" />
        <span className="phys-id-back-uv-seal" aria-hidden="true" />
        <span className="phys-id-back-flare-fx" aria-hidden="true" />
        <span className="phys-id-back-star-core" aria-hidden="true" />
        <span className="phys-id-back-bevel" aria-hidden="true" />
        <span className="phys-id-back-glare" aria-hidden="true" />
        <TabletopCardLightLayer surface="obsidian" />
      </article>
    );
  }

  if (theme === "cain-classic") {
    const classicBackStyle = {
      ...accentStyle,
      "--cain-classic-wings-mask": `url("${CAIN_CLASSIC_BACK_CICADA_WINGS_MASK_URL}")`,
      "--cain-classic-uv-mask": `url("${CAIN_CLASSIC_BACK_UV_SEAL_MASK_URL}")`,
    } as CSSProperties;

    return (
      <article
        className={`phys-id-back phys-id-back--cain-classic phys-id-back--specimen${card.privateCard ? " phys-id-back--classified" : ""}`}
        style={classicBackStyle}
        data-card-back-theme={theme}
        data-card-back-art="cain-classic-cicada"
        data-card-back-fx="classic-cicada"
        aria-label={`${card.name}白卡背面`}
      >
        <span className="phys-id-back-grain" aria-hidden="true" />
        <svg
          className="phys-id-back-specimen-guilloche"
          viewBox="0 0 1016 638"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <g fill="none" stroke="rgba(26, 27, 24, 0.085)" strokeWidth="0.9">
            <path d="M 0 54 Q 85 40 170 54 T 340 54 T 510 54 T 680 54 T 850 54 T 1016 54" />
            <path d="M 0 60 Q 85 74 170 60 T 340 60 T 510 60 T 680 60 T 850 60 T 1016 60" />
            <path d="M 0 578 Q 85 564 170 578 T 340 578 T 510 578 T 680 578 T 850 578 T 1016 578" />
            <path d="M 0 584 Q 85 598 170 584 T 340 584 T 510 584 T 680 584 T 850 584 T 1016 584" />
          </g>
          <g fill="none" stroke="rgba(26, 27, 24, 0.24)" strokeWidth="1.15">
            <rect x="26" y="22" width="964" height="594" rx="8" />
            <rect x="33" y="29" width="950" height="580" rx="5" strokeOpacity="0.45" />
          </g>
          <g stroke="rgba(26, 27, 24, 0.36)" strokeWidth="1.15" strokeLinecap="square">
            <path d="M 44 39 H 58 M 51 32 V 46" />
            <path d="M 958 39 H 972 M 965 32 V 46" />
            <path d="M 44 599 H 58 M 51 592 V 606" />
            <path d="M 958 599 H 972 M 965 592 V 606" />
          </g>
          <g fill="none" stroke="rgba(26, 27, 24, 0.09)" strokeWidth="0.9">
            <line x1="508" y1="62" x2="508" y2="576" strokeDasharray="3 5" />
            <line x1="88" y1="324" x2="928" y2="324" strokeDasharray="3 5" />
            <circle cx="508" cy="324" r="158" strokeDasharray="2 6" />
          </g>
        </svg>

        <span className="phys-id-back-classic-uv-seal" aria-hidden="true" />

        <div className="phys-id-back-cicada-stage" aria-hidden="true">
          <img
            className="phys-id-back-cicada-ink"
            src={CAIN_CLASSIC_BACK_CICADA_INK_URL}
            alt=""
            decoding="async"
            draggable={false}
          />
          <span className="phys-id-back-cicada-wings-fx" />
          <div className="phys-id-back-cicada-eyes-wrap">
            <img
              className="phys-id-back-cicada-eyes"
              src={CAIN_CLASSIC_BACK_CICADA_EYES_URL}
              alt=""
              decoding="async"
              draggable={false}
            />
            <span className="phys-id-back-cicada-eyes-sheen" />
          </div>
        </div>

        <header className="phys-id-back-specimen-head">
          <span className="phys-id-back-specimen-kicker">
            <svg
              className="phys-id-back-dual-tri"
              viewBox="0 0 18 24"
              aria-hidden="true"
            >
              <polygon
                points="9,2 16,11 2,11"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <polygon points="2,13 16,13 9,22" fill="currentColor" />
            </svg>
            <span>CAIN</span>
          </span>
          <img
            className="phys-id-back-dept-crests"
            src={CAIN_CLASSIC_BACK_DEPT_CRESTS_URL}
            alt="SEER CASTLE TEMERITY"
            decoding="async"
            draggable={false}
          />
        </header>

        <footer
          className="phys-id-back-specimen-foot"
          data-card-scan-zone={scanEnabled ? "true" : undefined}
        >
          <span className="phys-id-back-specimen-ref">
            XID // {card.serial}
          </span>
        </footer>

        <img
          className="phys-id-back-red-seal"
          src={CAIN_CLASSIC_BACK_RED_SEAL_URL}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
        />

        <span className="phys-id-back-specimen-bevel" aria-hidden="true" />
        <span className="phys-id-back-glare" aria-hidden="true" />
        <TabletopCardLightLayer surface="light" />
      </article>
    );
  }

  return (
    <article
      className={`phys-id-back phys-id-back--${theme}${card.privateCard ? " phys-id-back--classified" : ""}`}
      style={accentStyle}
      data-card-back-theme={theme}
      aria-label={`${card.name}证件背面`}
    >
      <span className="phys-id-back-grain" aria-hidden="true" />
      <span className="phys-id-back-frame" aria-hidden="true" />

      {showMagstripe ? (
        <div
          className={`phys-id-back-magstripe${scanEnabled ? " is-scannable" : ""}`}
          data-card-scan-zone={scanEnabled ? "true" : undefined}
          title={scanEnabled ? "点击磁条扫描调取角色档案" : undefined}
          aria-hidden="true"
        >
          <span className="phys-id-back-mag-sheen" />
        </div>
      ) : (
        <div className="phys-id-back-ornament-bar" aria-hidden="true">
          <span className="phys-id-back-ornament-line" />
          <span className="phys-id-back-ornament-diamond" />
          <span className="phys-id-back-ornament-line" />
        </div>
      )}

      <div className="phys-id-back-body">
        <header className="phys-id-back-head">
          <span className="phys-id-back-issuer">{headerLeft}</span>
          <strong className="phys-id-back-badge">{headerRight}</strong>
        </header>

        <div className="phys-id-back-sig-row">
          <div className="phys-id-back-sig-strip">
            <span className="phys-id-back-sig-label">HOLDER SIGNATURE</span>
            <em className="phys-id-back-sig-value" title={signatureText}>
              {signatureText}
            </em>
          </div>
          <div className="phys-id-back-code-box" aria-hidden="true">
            <span>{card.cainCard ? `CAT ${card.cainCard.category}` : card.code}</span>
            <small>{card.privateCard ? "GM" : "VERIFIED"}</small>
          </div>
        </div>

        <section className="phys-id-back-dossier" aria-label="档案摘录">
          <span className="phys-id-back-dossier-label">
            {card.subtitle ? `档案备注 · ${card.subtitle}` : "档案备注"}
          </span>
          <p className="phys-id-back-dossier-text">{dossierText}</p>
        </section>

        <footer className="phys-id-back-foot">
          <div className="phys-id-back-foot-meta">
            <span className="phys-id-back-serial">XID // {card.serial}</span>
            <span className="phys-id-back-clause">{legalClause}</span>
          </div>
          <div
            className={`phys-id-back-barcode-wrap${scanEnabled ? " is-scannable" : ""}`}
            data-card-scan-zone={scanEnabled ? "true" : undefined}
            title={scanEnabled ? "点击条形码扫描调取角色档案" : undefined}
          >
            <svg
              className="phys-id-back-barcode"
              viewBox="0 0 112 18"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {bars.map((bar, index) => (
                <rect
                  key={index}
                  x={bar.x}
                  y={0}
                  width={bar.w}
                  height={18}
                  fill="currentColor"
                />
              ))}
            </svg>
            {scanEnabled && (
              <span className="phys-id-back-scan-tag" aria-hidden="true">
                SCAN
              </span>
            )}
          </div>
        </footer>
      </div>

      <span className="phys-id-back-glare" aria-hidden="true" />
      <TabletopCardLightLayer surface={isDarkSurface ? "obsidian" : "light"} />
    </article>
  );
}
