import { useEffect, useId, useMemo, useState } from "react";
import {
  COC_CHARACTERISTICS,
  COC_STATUS_STAMPS,
  type ResolvedCocIdCard,
} from "../domain/cocIdCard";
import { COC_7E_ASSETS } from "./trpgCardAssets";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";
import "./trpgIdCards.css";

interface BarcodeRect {
  x: number;
  width: number;
  height: number;
}

function buildHorizontalBarcode(serial: string): BarcodeRect[] {
  const cleaned = serial.replace(/[^0-9A-Fa-f]/g, "") || "A1B2C3D4";
  const widths: number[] = [2, 1, 2, 1];
  for (const digit of cleaned) {
    const value = Number.parseInt(digit, 16) || 0;
    for (let shift = 0; shift < 4; shift++) {
      widths.push((value >> shift) & 1 ? 3 : 1, shift === 2 ? 2 : 1);
    }
  }
  widths.push(2, 2, 1, 2, 2);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const unit = 242 / Math.max(1, total);
  let cursor = 0;
  const rects: BarcodeRect[] = [];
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

const ARCHIVAL_ELLIPSES = Array.from({ length: 24 }, (_, index) => ({
  rx: 170 + index * 2.5,
  ry: 52 + (index % 4) * 9,
  angle: (index * 180) / 24,
}));

export function CocInvestigatorIdCard({
  sheetId,
  name,
  subtitle,
  serial,
  portraitUrl,
  privateCard,
  previewDraft,
  coc,
}: {
  sheetId: string;
  name: string;
  subtitle: string;
  serial: string;
  portraitUrl: string | null;
  privateCard: boolean;
  previewDraft: boolean;
  coc: ResolvedCocIdCard;
}) {
  const rawUid = useId();
  const safeUid = rawUid.replace(/[^a-zA-Z0-9_-]/g, "");
  const sealArcId = `coc-seal-arc-${safeUid}`;
  const [portraitBroken, setPortraitBroken] = useState(false);

  useEffect(() => {
    setPortraitBroken(false);
  }, [portraitUrl, sheetId]);

  const barcodeRects = useMemo(() => buildHorizontalBarcode(serial), [serial]);
  const isModern = coc.era === "modern";
  const derived = coc.derived;
  const occupationText =
    coc.occupation ||
    subtitle ||
    (isModern ? "外勤调查员 · FIELD AGENT" : "调查员 · INVESTIGATOR");
  const residenceText =
    coc.residence || (isModern ? "FIELD UNIT" : "阿卡姆 · ARKHAM, MA");
  const eraSubMeta = coc.genderOrPronoun
    ? `AGE ${coc.age} · ${coc.genderOrPronoun}`
    : `AGE ${coc.age}`;

  const activeStamps = COC_STATUS_STAMPS.filter((stamp) => coc.stamps[stamp.id]);

  return (
    <div
      className="trpg-id-shell trpg-id-shell--coc"
      data-trpg-card="coc"
      data-coc-era={coc.era}
    >
      <article
        className={[
          "coc-card",
          isModern ? "coc-card--modern" : "coc-card--1920s",
          privateCard ? "coc-card--classified" : "",
          previewDraft ? "coc-card--draft" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={`CoC 7 版${isModern ? "现代" : "1920s"}调查员证：${name}`}
      >
        {isModern ? (
          <>
            <div className="coc-modern-grid" aria-hidden="true" />
            <div className="coc-modern-holo" aria-hidden="true" />
          </>
        ) : (
          <>
            <svg
              className="coc-guilloche"
              viewBox="0 0 1000 631"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <g fill="none" stroke="#5b482e" strokeWidth="0.8" opacity="0.16">
                {ARCHIVAL_ELLIPSES.map((item, index) => (
                  <ellipse
                    key={index}
                    cx="770"
                    cy="340"
                    rx={item.rx}
                    ry={item.ry}
                    transform={`rotate(${item.angle} 770 340)`}
                  />
                ))}
              </g>
              <g fill="none" stroke="#4f3e26" opacity="0.52">
                <path
                  d="M22 46 L46 22 H954 L978 46 V585 L954 609 H46 L22 585 Z"
                  strokeWidth="1.6"
                />
                <path
                  d="M30 50 L50 30 H950 L970 50 V581 L950 601 H50 L30 581 Z"
                  strokeWidth="0.8"
                />
              </g>
            </svg>
            <img
              className="coc-archival-etching"
              src={COC_7E_ASSETS.arkhamEtching}
              alt=""
              aria-hidden="true"
              draggable={false}
            />
          </>
        )}

        <header className="coc-head">
          <div className="coc-brand">
            <img
              className={`coc-elder-img${isModern ? " coc-elder-img--modern" : ""}`}
              src={COC_7E_ASSETS.elderSign}
              alt=""
              aria-hidden="true"
              draggable={false}
            />
            <div className="coc-brand-titles">
              <b>{isModern ? "现代调查员证" : "调查员登记证"}</b>
              <small>
                {isModern
                  ? "BUREAU FIELD CREDENTIAL · COC 7E"
                  : "ARKHAM ARCHIVE · INVESTIGATOR 7TH ED."}
              </small>
            </div>
          </div>
          {!isModern && (
            <img
              className="coc-official-logo"
              src={COC_7E_ASSETS.logoGold}
              alt=""
              aria-hidden="true"
              draggable={false}
            />
          )}
          <div className="coc-era-pill">
            <strong>{isModern ? "MODERN ERA" : "1920s ARCHIVE"}</strong>
            <span>{eraSubMeta}</span>
          </div>
        </header>

        <div className="coc-photo">
          {portraitUrl && !portraitBroken ? (
            <img
              className="coc-photo-img"
              src={portraitUrl}
              alt={`${name}的立绘`}
              draggable={false}
              onError={() => setPortraitBroken(true)}
            />
          ) : (
            <div className="coc-photo-fallback" aria-label="尚未设置立绘">
              <svg viewBox="0 0 80 110" fill="currentColor" aria-hidden="true">
                <circle cx="40" cy="36" r="18" />
                <path d="M8 108V91C8 55 72 55 72 91V108Z" />
              </svg>
              <span>NO PHOTO</span>
            </div>
          )}
          <span
            className="coc-photo-corner coc-photo-corner--tl"
            aria-hidden="true"
          />
          <span
            className="coc-photo-corner coc-photo-corner--br"
            aria-hidden="true"
          />
        </div>

        <div className="coc-seal" aria-hidden="true">
          <svg viewBox="0 0 110 110">
            <defs>
              <path
                id={sealArcId}
                d="M55 55m-41 0a41 41 0 1 1 82 0a41 41 0 1 1-82 0"
              />
            </defs>
            <g fill="none" stroke="currentColor">
              <circle cx="55" cy="55" r="51" strokeWidth="2.1" />
              <circle cx="55" cy="55" r="47" strokeWidth="0.9" />
              <circle cx="55" cy="55" r="33" strokeWidth="1.2" />
              <circle
                cx="55"
                cy="55"
                r="29"
                strokeWidth="2"
                strokeDasharray="1.2 2.4"
              />
            </g>
            <text
              fill="currentColor"
              fontSize="7.6"
              letterSpacing="1.2"
              fontFamily="monospace"
              fontWeight="700"
            >
              <textPath href={`#${sealArcId}`} textLength="256">
                {"MISKATONIC • ARCHIVE • 7TH ED • FILED • "}
              </textPath>
            </text>
            <polygon
              points="55,34 59,48 73,48 62,56 66,70 55,61 44,70 48,56 37,48 51,48"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <circle cx="55" cy="54" r="3.5" fill="currentColor" />
          </svg>
        </div>

        <div className="coc-body">
          <div className="coc-id-block">
            <div className="coc-name-row">
              <span className="coc-name-zh" title={name}>
                {name}
              </span>
              {coc.latinName && (
                <span className="coc-name-en" title={coc.latinName}>
                  {coc.latinName}
                </span>
              )}
            </div>
            <div className="coc-sub-row">
              <span title={occupationText}>{occupationText}</span>
              <span title={residenceText}>{residenceText}</span>
            </div>
          </div>

          <div className="coc-pools">
            <div className="coc-pool-box">
              <div className="coc-pool-label">
                <span>HP 体力</span>
                <span>MW≥{derived.majorWoundThreshold}</span>
              </div>
              <div className="coc-pool-val">
                {derived.hpCurrent}
                <small>/{derived.hpMax}</small>
              </div>
            </div>
            <div className="coc-pool-box coc-pool-box--san">
              <div className="coc-pool-label">
                <span>SAN 理智</span>
                <span>1/5:{derived.dailyInsaneThreshold}</span>
              </div>
              <div className="coc-pool-val">
                {derived.sanCurrent}
                <small>/{derived.sanMax}</small>
              </div>
            </div>
            <div className="coc-pool-box">
              <div className="coc-pool-label">
                <span>MP 魔法</span>
                <span>POW/5</span>
              </div>
              <div className="coc-pool-val">
                {derived.mpCurrent}
                <small>/{derived.mpMax}</small>
              </div>
            </div>
            <div className="coc-pool-box">
              <div className="coc-pool-label">
                <span>LUCK 幸运</span>
                <span>CM {coc.mythos}%</span>
              </div>
              <div className="coc-pool-val">{coc.luck}</div>
            </div>
          </div>

          <div className="coc-stats-matrix">
            {COC_CHARACTERISTICS.map((ch) => {
              const value = coc.stats[ch.key];
              const hard = Math.floor(value / 2);
              const extreme = Math.floor(value / 5);
              return (
                <div key={ch.key} className="coc-stat-cell">
                  <span>{ch.label}</span>
                  <strong>{value}</strong>
                  <em>
                    {hard}/{extreme}
                  </em>
                </div>
              );
            })}
          </div>

          <div className="coc-combat-bar">
            <span>MOV {derived.mov}</span>
            <span>
              BLD {derived.build > 0 ? `+${derived.build}` : derived.build}
            </span>
            <span>DB {derived.db}</span>
            <span>DODGE {derived.dodge}%</span>
          </div>
        </div>

        <footer className="coc-footer">
          <svg
            className="coc-barcode"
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
          <span className="coc-foot-note">
            {isModern
              ? "CLEARANCE · MODERN FIELD 7E"
              : "CHAOSIUM 7E · KEEP YOUR SANITY"}
          </span>
          <span className="coc-foot-serial" title={sheetId}>
            {serial}
          </span>
        </footer>

        {activeStamps.map((stamp) => (
          <div
            key={stamp.id}
            className={`coc-stamp-overlay coc-stamp--${stamp.tone}`}
            style={{
              left: `${stamp.x}%`,
              top: `${stamp.y}%`,
              transform: `rotate(${stamp.rot}deg)`,
            }}
            aria-label={stamp.zh}
          >
            <b>{stamp.zh}</b>
            <small>{stamp.en}</small>
          </div>
        ))}

        <span className="trpg-card-scuff" aria-hidden="true" />
        <span className="trpg-card-glare" aria-hidden="true" />
        <TabletopCardLightLayer />
      </article>
    </div>
  );
}
