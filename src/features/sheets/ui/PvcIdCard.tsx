import { getIdCardIdentity } from "../domain/idCard";
import type { SheetEnvelope } from "../domain/types";
import "./idCards.css";

const METER_SEGMENTS = 6;

function computeFilledSegments(value: number, max: number | null): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (max !== null && Number.isFinite(max) && max > 0) {
    const ratio = Math.max(0, Math.min(1, value / max));
    return ratio === 0 ? 0 : Math.max(1, Math.round(ratio * METER_SEGMENTS));
  }
  if (value <= METER_SEGMENTS) return Math.round(value);
  if (value <= 20)
    return Math.max(
      1,
      Math.min(METER_SEGMENTS, Math.round((value / 20) * METER_SEGMENTS)),
    );
  return Math.max(
    1,
    Math.min(METER_SEGMENTS, Math.round((value / 100) * METER_SEGMENTS)),
  );
}

export function PvcIdCard({
  sheet,
  terminal = false,
}: {
  sheet: SheetEnvelope;
  terminal?: boolean;
}) {
  const card = getIdCardIdentity(sheet);
  const cardClassName = [
    "pvc-id-card",
    `pvc-id-card--${sheet.kind}`,
    terminal ? "pvc-id-card--terminal" : "",
    card.privateCard ? "pvc-id-card--classified" : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (terminal) {
    const revisionCode = `REV.${String(Math.max(1, sheet.version ?? 1)).padStart(2, "0")}`;
    const clearanceLabel = card.privateCard
      ? "RESTRICTED // GM"
      : sheet.kind === "danger"
        ? "CONTAINMENT"
        : sheet.kind === "crew"
          ? "SQUAD_NET"
          : sheet.kind === "npc"
            ? "EXT_RECORD"
            : "L2 // PUBLIC";
    const statusLabel =
      sheet.kind === "danger"
        ? "ALERT"
        : card.privateCard
          ? "SEALED"
          : "LIVE";

    return (
      <article
        className={`${cardClassName} term-dossier-card`}
        aria-label={`${card.title}：${card.name}`}
      >
        <div className="term-dossier-inner">
          {sheet.kind === "danger" && (
            <div className="term-dossier-hazard" aria-hidden="true" />
          )}
          {card.privateCard && (
            <div className="term-dossier-watermark" aria-hidden="true">
              CLASSIFIED // GM ONLY
            </div>
          )}
          <span
            className="term-dossier-corner term-dossier-corner--tl"
            aria-hidden="true"
          />
          <span
            className="term-dossier-corner term-dossier-corner--br"
            aria-hidden="true"
          />

          <header className="term-dossier-header">
            <div className="term-dossier-rec" title={sheet.id}>
              <span className="term-dossier-code">{card.code}</span>
              <strong>REC://{card.serial}</strong>
            </div>
            <div className="term-dossier-badges">
              <span className="term-dossier-clearance">{clearanceLabel}</span>
              <span className="term-dossier-live">
                <i aria-hidden="true" />
                {statusLabel}
              </span>
            </div>
          </header>

          <div className="term-dossier-body">
            <div className="term-dossier-bio">
              <div className="term-dossier-viewport">
                {card.portraitUrl ? (
                  <img
                    src={card.portraitUrl}
                    alt={`${card.name}的立绘`}
                    draggable={false}
                  />
                ) : (
                  <div
                    className="term-dossier-nosignal"
                    aria-label="尚未设置立绘"
                  >
                    <svg viewBox="0 0 80 96" fill="none" aria-hidden="true">
                      <circle
                        cx="40"
                        cy="40"
                        r="26"
                        stroke="currentColor"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        opacity="0.55"
                      />
                      <circle
                        cx="40"
                        cy="40"
                        r="14"
                        stroke="currentColor"
                        strokeWidth="1"
                        opacity="0.7"
                      />
                      <line
                        x1="40"
                        y1="8"
                        x2="40"
                        y2="72"
                        stroke="currentColor"
                        strokeWidth="0.9"
                        opacity="0.45"
                      />
                      <line
                        x1="10"
                        y1="40"
                        x2="70"
                        y2="40"
                        stroke="currentColor"
                        strokeWidth="0.9"
                        opacity="0.45"
                      />
                      <circle
                        cx="40"
                        cy="34"
                        r="8"
                        stroke="currentColor"
                        strokeWidth="1.2"
                      />
                      <path
                        d="M24 62C24 50 56 50 56 62"
                        stroke="currentColor"
                        strokeWidth="1.2"
                      />
                    </svg>
                    <span>NO SIGNAL</span>
                  </div>
                )}
                <span
                  className="term-dossier-reticle term-dossier-reticle--tl"
                  aria-hidden="true"
                />
                <span
                  className="term-dossier-reticle term-dossier-reticle--tr"
                  aria-hidden="true"
                />
                <span
                  className="term-dossier-reticle term-dossier-reticle--bl"
                  aria-hidden="true"
                />
                <span
                  className="term-dossier-reticle term-dossier-reticle--br"
                  aria-hidden="true"
                />
                <span className="term-dossier-scanbeam" aria-hidden="true" />
              </div>
              <div className="term-dossier-bio-strip">
                <span>
                  {card.portraitUrl ? "BIO-SCAN // LOCK" : "BIO-SCAN // IDLE"}
                </span>
                <b>{card.label}</b>
              </div>
            </div>

            <div className="term-dossier-telemetry">
              <div className="term-dossier-subject-row">
                <span className="term-dossier-kicker">
                  SUBJECT // {card.title}
                </span>
                <span className="term-dossier-xid" title={sheet.id}>
                  XID:{card.serial.slice(0, 6)}
                </span>
              </div>
              <h3 className="term-dossier-name" title={card.name}>
                {card.name}
              </h3>

              <dl className="term-dossier-meta">
                <div>
                  <dt>ROLE</dt>
                  <dd title={card.subtitle}>{card.subtitle || "待登记"}</dd>
                </div>
                {card.threatTag ? (
                  <div className="term-dossier-meta-threat">
                    <dt>THREAT</dt>
                    <dd title={card.threatTag}>{card.threatTag}</dd>
                  </div>
                ) : (
                  <div>
                    <dt>ACCESS</dt>
                    <dd>{card.privateCard ? "GM_ONLY" : "PUBLIC"}</dd>
                  </div>
                )}
              </dl>

              <div className="term-dossier-meters">
                {card.attributes.slice(0, 4).map((attribute) => {
                  const filled = computeFilledSegments(
                    attribute.value,
                    attribute.max,
                  );
                  return (
                    <div key={attribute.id} className="term-dossier-meter">
                      <div className="term-dossier-meter-head">
                        <span title={attribute.name}>{attribute.name}</span>
                        <b>
                          {attribute.value}
                          {attribute.max !== null ? `/${attribute.max}` : ""}
                        </b>
                      </div>
                      <div
                        className="term-dossier-segments"
                        aria-hidden="true"
                      >
                        {Array.from(
                          { length: METER_SEGMENTS },
                          (_, segIndex) => (
                            <i
                              key={segIndex}
                              className={segIndex < filled ? "on" : undefined}
                            />
                          ),
                        )}
                      </div>
                    </div>
                  );
                })}
                {!card.attributes.length && (
                  <span className="term-dossier-unfilled">
                    [ NO TELEMETRY ATTRIBUTES ]
                  </span>
                )}
              </div>
            </div>
          </div>

          <footer className="term-dossier-footer">
            <div className="term-dossier-footer-left">
              <span className="term-dossier-chip" aria-hidden="true" />
              <span className="term-dossier-intro" title={card.intro}>
                {card.intro || `PERSONNEL.DB // ${card.code} ELECTRONIC RECORD`}
              </span>
            </div>
            <div className="term-dossier-footer-right">
              <span className="term-dossier-rev">{revisionCode}</span>
              <span className="term-dossier-barcode" aria-hidden="true" />
            </div>
          </footer>
        </div>
      </article>
    );
  }

  return (
    <article
      className={cardClassName}
      aria-label={`${card.title}：${card.name}`}
    >
      <svg
        className="pvc-id-guilloche"
        viewBox="0 0 160 200"
        fill="none"
        aria-hidden="true"
      >
        {Array.from({ length: 17 }, (_, index) => (
          <ellipse
            key={index}
            cx="80"
            cy="100"
            rx={14 + index * 3.4}
            ry={20 + index * 4.4}
            transform={`rotate(${index * 7} 80 100)`}
            stroke="currentColor"
            strokeWidth="0.8"
          />
        ))}
      </svg>
      <header className="pvc-id-heading">
        <strong>{card.title}</strong>
        <span>VEILBOARD / IDENTITY</span>
      </header>
      <div className="pvc-id-content">
        <div className="pvc-id-portrait">
          {card.portraitUrl ? (
            <img
              src={card.portraitUrl}
              alt={`${card.name}的立绘`}
              draggable={false}
            />
          ) : (
            <div className="pvc-id-silhouette" aria-label="尚未设置立绘">
              <svg viewBox="0 0 80 110" fill="currentColor" aria-hidden="true">
                <circle cx="40" cy="36" r="18" />
                <path d="M8 108V91C8 55 72 55 72 91V108Z" />
              </svg>
              <span>PHOTO</span>
            </div>
          )}
        </div>
        <div className="pvc-id-fields">
          <div className="pvc-id-number" title={sheet.id}>
            XID: <b>{card.serial}</b>
          </div>
          <h3 title={card.name}>{card.name}</h3>
          <dl>
            <div>
              <dt>身份</dt>
              <dd title={card.subtitle}>{card.subtitle || "待填写"}</dd>
            </div>
            <div>
              <dt>权限</dt>
              <dd>{card.privateCard ? "仅 GM" : "公开"}</dd>
            </div>
            {card.threatTag && (
              <div>
                <dt>标记</dt>
                <dd title={card.threatTag}>{card.threatTag}</dd>
              </div>
            )}
          </dl>
          <div className="pvc-id-attributes">
            {card.attributes.slice(0, 4).map((attribute) => (
              <div key={attribute.id}>
                <span title={attribute.name}>{attribute.name}</span>
                <b>
                  {attribute.value}
                  {attribute.max !== null ? `/${attribute.max}` : ""}
                </b>
              </div>
            ))}
            {!card.attributes.length && (
              <span className="pvc-id-unfilled">
                属性尚未登记
              </span>
            )}
          </div>
        </div>
        <div className="pvc-id-authority">
          <span className="pvc-id-seal" aria-hidden="true">
            登<br />记
          </span>
          <strong className="pvc-id-kind">{card.code}</strong>
          <span>{card.label}档案</span>
        </div>
      </div>
      <footer className="pvc-id-footer">
        <span className="pvc-id-intro" title={card.intro}>
          {card.intro || "通用角色档案 · 不限定规则系统"}
        </span>
        <span className="pvc-id-barcode" aria-hidden="true" />
      </footer>
    </article>
  );
}
