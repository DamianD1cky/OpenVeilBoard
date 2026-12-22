import { useMemo, type CSSProperties } from "react";
import { getIdCardIdentity } from "../domain/idCard";
import type { SheetEnvelope } from "../domain/types";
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

export function PhysicalIdCardBack({ sheet }: { sheet: SheetEnvelope }) {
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
    return `VEILBOARD // ${card.title}`;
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
        <div className="phys-id-back-magstripe" aria-hidden="true">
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
        </footer>
      </div>

      <span className="phys-id-back-glare" aria-hidden="true" />
      <TabletopCardLightLayer surface={isDarkSurface ? "obsidian" : "light"} />
    </article>
  );
}
