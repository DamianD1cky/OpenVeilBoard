import { getIdCardIdentity } from "../domain/idCard";
import type { SheetEnvelope } from "../domain/types";
import "./idCards.css";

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
  const clearanceTag = card.privateCard
    ? "GM"
    : sheet.kind === "danger"
      ? "!!"
      : "OK";

  return (
    <article
      className={cardClassName}
      aria-label={`${card.title}：${card.name}`}
    >
      {!terminal && (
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
      )}
      <header className="pvc-id-heading">
        <strong>{terminal ? `[${card.code}] ${card.title}` : card.title}</strong>
        <span>
          {terminal
            ? card.privateCard
              ? "CLASSIFIED // GM"
              : "PERSONNEL.DB"
            : "VEILBOARD / IDENTITY"}
        </span>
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
              <span>{terminal ? "NO SIGNAL" : "PHOTO"}</span>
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
                {terminal ? "[ NO ATTRIBUTES ]" : "属性尚未登记"}
              </span>
            )}
          </div>
        </div>
        <div className="pvc-id-authority">
          <span className="pvc-id-seal" aria-hidden="true">
            {terminal ? (
              `[${clearanceTag}]`
            ) : (
              <>
                登<br />记
              </>
            )}
          </span>
          <strong className="pvc-id-kind">{card.code}</strong>
          <span>{terminal ? card.label : `${card.label}档案`}</span>
        </div>
      </div>
      <footer className="pvc-id-footer">
        <span className="pvc-id-intro" title={card.intro}>
          {card.intro ||
            (terminal
              ? "GENERIC PERSONNEL RECORD // UNRESTRICTED"
              : "通用角色档案 · 不限定规则系统")}
        </span>
        <span className="pvc-id-barcode" aria-hidden="true" />
      </footer>
    </article>
  );
}
