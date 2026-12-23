import { useMemo, useState, useSyncExternalStore } from "react";
import {
  getPcCardStyleLabel,
  type PcCardStyleKey,
} from "../domain/cardStyle";
import {
  getAllowedCardStylesForDossier,
  getDossierSystemMeta,
  issueCardIntoCoreData,
  makeIssuedCardInstanceKey,
  resolveDossierSystem,
  resolveIssuedCards,
} from "../domain/dossier";
import { getIdCardIdentity, visibleIdCards } from "../domain/idCard";
import type { SheetStore } from "../domain/sheetStore";
import type { SheetRole } from "../domain/types";

export function IssueIdCardPopover({
  store,
  effectiveRole,
  onIssued,
  onOpenDossierCreate,
}: {
  store: SheetStore;
  effectiveRole: SheetRole;
  onIssued: (instanceKey: string) => void;
  onOpenDossierCreate?: () => void;
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const dossiers = useMemo(
    () => visibleIdCards(snapshot.sheets, effectiveRole),
    [snapshot.sheets, effectiveRole],
  );
  const [selectedDossierId, setSelectedDossierId] = useState<string>(
    () => dossiers[0]?.id ?? "",
  );
  const [issuingStyle, setIssuingStyle] = useState<PcCardStyleKey | null>(null);
  const [notice, setNotice] = useState("");

  const activeDossier = useMemo(
    () =>
      dossiers.find((item) => item.id === selectedDossierId) ??
      dossiers[0] ??
      null,
    [dossiers, selectedDossierId],
  );

  const activeSystem = activeDossier
    ? resolveDossierSystem(activeDossier)
    : "generic";
  const activeSystemMeta = getDossierSystemMeta(activeSystem);
  const allowedStyles = activeDossier
    ? getAllowedCardStylesForDossier(activeSystem, activeDossier.kind)
    : [];
  const issuedCards = activeDossier ? resolveIssuedCards(activeDossier) : [];

  async function handleIssue(style: PcCardStyleKey) {
    if (!activeDossier || issuingStyle) return;
    const existing = issuedCards.find((card) => card.style === style);
    if (existing) {
      onIssued(makeIssuedCardInstanceKey(activeDossier.id, existing.cardId));
      return;
    }
    setIssuingStyle(style);
    setNotice("");
    try {
      const { coreData, card } = issueCardIntoCoreData(activeDossier, style);
      const isSecret = activeDossier.visibility === "gm_only";
      const portraitPath = isSecret
        ? (activeDossier.secretOverlay?.secretPortraitPath ?? null)
        : activeDossier.portraitPath;
      await store.saveCore(activeDossier.id, {
        name: activeDossier.name,
        portraitPath,
        coreData,
        expectedVersion: activeDossier.version,
      });
      onIssued(makeIssuedCardInstanceKey(activeDossier.id, card.cardId));
    } catch (cause) {
      setNotice(
        cause instanceof Error && cause.message
          ? cause.message
          : "签发证件失败，请稍后重试。",
      );
    } finally {
      setIssuingStyle(null);
    }
  }

  return (
    <div
      className="tray-overlay-form sheet-tray-form phys-issue-popover"
      role="region"
      aria-label="从档案签发实体证件"
    >
      {notice && (
        <p className="tray-inline-error" role="alert">
          {notice}
        </p>
      )}

      {dossiers.length === 0 ? (
        <div className="tray-form-field">
          <span>暂无可用档案</span>
          <p className="phys-issue-hint">
            需先在主台面「档案」中建立角色档案，再按对应体系签发实体 PVC 证件。
          </p>
        </div>
      ) : (
        <>
          <div className="tray-form-field">
            <span>1. 选择已有角色档案</span>
            <div
              className="tray-pill-row phys-issue-dossier-list"
              role="group"
              aria-label="选择档案"
            >
              {dossiers.map((sheet) => {
                const id = getIdCardIdentity(sheet);
                const sys = getDossierSystemMeta(resolveDossierSystem(sheet));
                const active = activeDossier?.id === sheet.id;
                return (
                  <button
                    key={sheet.id}
                    type="button"
                    className="tray-chip"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedDossierId(sheet.id);
                      setNotice("");
                    }}
                  >
                    {id.name} · {sys.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {activeDossier && (
            <div className="tray-form-field">
              <span>
                2. 签发「{activeSystemMeta.label}」同系证件（不可跨体系）
              </span>
              <div
                className="tray-pill-row"
                role="group"
                aria-label="同系可签发卡样"
              >
                {allowedStyles.map((style) => {
                  const existing = issuedCards.find(
                    (card) => card.style === style,
                  );
                  const busy = issuingStyle === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      className="tray-chip"
                      aria-pressed={Boolean(existing)}
                      disabled={Boolean(issuingStyle)}
                      onClick={() => void handleIssue(style)}
                    >
                      {busy
                        ? `签发中：${getPcCardStyleLabel(style)}`
                        : existing
                          ? `✓ ${getPcCardStyleLabel(style)}（点此查阅）`
                          : `+ 签发 ${getPcCardStyleLabel(style)}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {onOpenDossierCreate && (
        <div className="tray-form-actions">
          <button
            type="button"
            className="tray-primary-btn"
            onClick={onOpenDossierCreate}
          >
            前往「档案总库」新建角色档案 →
          </button>
        </div>
      )}
    </div>
  );
}
