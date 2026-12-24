import { useId } from "react";
import { playSound } from "../../audio/audioEngine.js";
import {
  getPcCardStyleLabel,
  type PcCardStyleKey,
} from "../domain/cardStyle";
import {
  projectIssuedCardSheet,
  type IssuedIdCardRecord,
} from "../domain/dossier";
import type { SheetEnvelope } from "../domain/types";
import { PhysicalPvcIdCard } from "./PhysicalPvcIdCard";

export interface PaperclippedIdCardsProps {
  sheet: SheetEnvelope;
  previewSheet: SheetEnvelope;
  systemShortLabel: string;
  issuedCards: IssuedIdCardRecord[];
  unissuedStyles: PcCardStyleKey[];
  canEdit: boolean;
  coreDirty: boolean;
  issuingStyle: PcCardStyleKey | null;
  onInspectCard?: (sheetId: string, cardId: string) => void;
  onIssueCard: (style: PcCardStyleKey) => void;
}

export function PaperclippedIdCards({
  sheet,
  previewSheet,
  systemShortLabel,
  issuedCards,
  unissuedStyles,
  canEdit,
  coreDirty,
  issuingStyle,
  onInspectCard,
  onIssueCard,
}: PaperclippedIdCardsProps) {
  const clipId = useId();

  const visibleStack = issuedCards.slice(0, 3);
  const hasIssued = issuedCards.length > 0;
  const primaryCard = issuedCards[0] ?? null;
  const firstUnissued = unissuedStyles[0] ?? null;
  const canDirectIssue = !hasIssued && canEdit && Boolean(firstUnissued);
  const isInteractive = hasIssued ? Boolean(onInspectCard) : canDirectIssue;

  function handleClick() {
    if (primaryCard && onInspectCard) {
      try {
        playSound("polaroid.shuffle", { volume: 0.08 });
      } catch {
        /* ignore audio in SSR/headless */
      }
      onInspectCard(sheet.id, primaryCard.cardId);
      return;
    }
    if (canDirectIssue && firstUnissued && !issuingStyle) {
      try {
        playSound("polaroid.shuffle", { volume: 0.08 });
      } catch {
        /* ignore audio in SSR/headless */
      }
      onIssueCard(firstUnissued);
    }
  }

  const triggerLabel = hasIssued
    ? `首页别针证件（${issuedCards.length} 张${systemShortLabel}证件），点击进入 360° 观察`
    : canDirectIssue && firstUnissued
      ? `尚未签发实体证件，点击直接签发${getPcCardStyleLabel(firstUnissued)}`
      : "尚未签发实体证件";

  return (
    <div
      className={`phys-paperclip-cards${hasIssued ? "" : " is-empty"}`}
      data-issued-cards-panel="true"
      data-paperclip-count={issuedCards.length}
    >
      <button
        type="button"
        className="phys-paperclip-trigger"
        aria-label={triggerLabel}
        title={triggerLabel}
        disabled={!isInteractive || Boolean(issuingStyle)}
        onClick={handleClick}
      >
        <svg
          className="phys-paperclip-wire phys-paperclip-wire--back"
          viewBox="0 0 36 74"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={`${clipId}-metal-back`}
              x1="4"
              y1="2"
              x2="30"
              y2="70"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#6f747b" />
              <stop offset="45%" stopColor="#b5bcc4" />
              <stop offset="100%" stopColor="#585d64" />
            </linearGradient>
          </defs>
          <path
            d="M11 26 V13 C11 6.2 15.2 2.6 20.5 2.6 C25.8 2.6 29.8 6.4 29.8 13.2 V30"
            stroke={`url(#${clipId}-metal-back)`}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </svg>

        <div className="phys-paperclip-stack">
          {hasIssued ? (
            [...visibleStack].reverse().map((card, revIdx) => {
              const stackIndex = visibleStack.length - 1 - revIdx;
              const projected = projectIssuedCardSheet(previewSheet, card);
              return (
                <div
                  key={card.cardId}
                  className={`phys-paperclip-card-layer is-slot-${stackIndex}`}
                  data-issued-style={card.style}
                >
                  <div className="phys-paperclip-card-scale">
                    <PhysicalPvcIdCard
                      sheet={projected}
                      interactive={false}
                      previewDraft={coreDirty}
                    />
                  </div>
                </div>
              );
            })
          ) : (
            <div className="phys-paperclip-ghost-card">
              <span className="phys-paperclip-ghost-code">
                {systemShortLabel}
              </span>
              <strong>
                {issuingStyle
                  ? "签发中…"
                  : canDirectIssue
                    ? "+ 签发证件"
                    : "未签发证件"}
              </strong>
              <small>
                {canDirectIssue
                  ? "点击别上同系 PVC 卡"
                  : "档案本体已归档"}
              </small>
            </div>
          )}

          {issuedCards.length > 1 && (
            <span
              className="phys-paperclip-count-badge"
              aria-hidden="true"
            >
              ×{issuedCards.length}
            </span>
          )}
        </div>

        <svg
          className="phys-paperclip-wire phys-paperclip-wire--front"
          viewBox="0 0 36 74"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={`${clipId}-metal-front`}
              x1="6"
              y1="4"
              x2="30"
              y2="68"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#f2f5f8" />
              <stop offset="28%" stopColor="#aeb6bf" />
              <stop offset="56%" stopColor="#eef2f6" />
              <stop offset="82%" stopColor="#777f88" />
              <stop offset="100%" stopColor="#cdd4dc" />
            </linearGradient>
          </defs>
          <path
            d="M11.6 15.5 V54.5 C11.6 61.8 15.6 66 20.4 66 C25.2 66 29.2 61.6 29.2 54.5 V21.5 C29.2 16.4 26.2 13.4 22.2 13.4 C18.4 13.4 15.8 16.5 15.8 21.8 V49.5"
            stroke="rgba(0, 0, 0, 0.34)"
            strokeWidth="4.3"
            strokeLinecap="round"
            transform="translate(1.4, 2.2)"
          />
          <path
            d="M11.6 15.5 V54.5 C11.6 61.8 15.6 66 20.4 66 C25.2 66 29.2 61.6 29.2 54.5 V21.5 C29.2 16.4 26.2 13.4 22.2 13.4 C18.4 13.4 15.8 16.5 15.8 21.8 V49.5"
            stroke={`url(#${clipId}-metal-front)`}
            strokeWidth="3.1"
            strokeLinecap="round"
          />
          <path
            d="M11.1 17.5 V53 C11.1 59.5 14.5 63.4 18.8 64.2"
            stroke="rgba(255, 255, 255, 0.72)"
            strokeWidth="0.95"
            strokeLinecap="round"
          />
        </svg>

        <span className="phys-paperclip-hint">
          {hasIssued
            ? "进入 360° 观察"
            : canDirectIssue
              ? "点击签发证件"
              : "未签发"}
        </span>
      </button>
    </div>
  );
}
