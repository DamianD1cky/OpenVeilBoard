import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type CSSProperties,
  type MutableRefObject,
} from "react";
import { normalizePortraitImage } from "../data/portraitImage";
import {
  CAIN_BLASPHEMIES,
  CAIN_CATEGORIES,
  CAIN_LATIN_NAME_MAX_LENGTH,
  extractSavedCainIdCard,
  getCainBlasphemy,
  getCainCategoryTitle,
  mergeCainIdCardIntoCoreData,
  type CainIdCardDraft,
} from "../domain/cainIdCard";
import {
  COC_STATUS_STAMPS,
  COC_TEXT_MAX_LENGTH,
  extractSavedCocIdCard,
  mergeCocIdCardIntoCoreData,
  type CocIdCardDraft,
} from "../domain/cocIdCard";
import {
  DND_BACKGROUNDS,
  DND_CLASSES,
  DND_SPECIES,
  DND_TEXT_MAX_LENGTH,
  computeDndDerived,
  extractSavedDndIdCard,
  mergeDndIdCardIntoCoreData,
  type DndBackgroundId,
  type DndIdCardDraft,
  type DndSpeciesId,
} from "../domain/dndIdCard";
import {
  getPcCardStyleLabel,
  type PcCardStyleKey,
} from "../domain/cardStyle";
import {
  GENERIC_CARD_BADGE_CAPTION_MAX_LENGTH,
  GENERIC_CARD_BADGE_CODE_MAX_LENGTH,
  GENERIC_CARD_DEFAULT_ISSUER,
  GENERIC_CARD_ISSUER_MAX_LENGTH,
  GENERIC_CARD_TITLE_MAX_LENGTH,
  ID_CARD_KINDS,
} from "../domain/idCard";
import {
  projectIssuedCardSheet,
  resolveDossierSystem,
  resolveIssuedCards,
  revokeCardFromCoreData,
  type IssuedIdCardRecord,
} from "../domain/dossier";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../domain/physicalPreview";
import type { SheetRollPayload } from "../domain/pluginRegistry";
import type { SheetStore } from "../domain/sheetStore";
import type {
  SheetCoreData,
  SheetEnvelope,
  SheetRole,
} from "../domain/types";
import type { SheetMemberOption } from "./SheetDetailPanel";
import {
  preloadAllCainBlasphemyArt,
  preloadCainBlasphemyArt,
} from "./cainAssetPreload";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import { IdCard3DViewer } from "./IdCard3DViewer";
import { DND_2024_ASSETS } from "./trpgCardAssets";
import { downloadIdCardBundle } from "./exportIdCardImage";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "../../../ui/dismissStack";
import "./physicalSheets.css";

function isOwnPc(sheet: SheetEnvelope, userId: string, demo: boolean): boolean {
  if (sheet.kind !== "pc") return false;
  if (sheet.ownerUserId === userId) return true;
  return demo && sheet.ownerUserId === "demo";
}

function canEditSheet(
  sheet: SheetEnvelope,
  role: SheetRole,
  userId: string,
  demo: boolean,
  readOnly: boolean,
): boolean {
  if (readOnly) return false;
  if (role === "gm") return true;
  if (role === "observer") return false;
  return sheet.kind === "crew" || isOwnPc(sheet, userId, demo);
}

function parseIntOrFallback(raw: string, fallback: number): number {
  if (raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function PhysicalSheetDetailPanel({
  store,
  sheet,
  effectiveRole,
  userId,
  members: _members,
  demo,
  readOnly,
  onRoll,
  onDeleted,
  menuParted = false,
  initialEditMode = false,
  issuedCard = null,
  onSelectIssuedCard,
  onOpenDossier,
  onEditModeChange,
  exitEditRef,
}: {
  store: SheetStore;
  sheet: SheetEnvelope;
  effectiveRole: SheetRole;
  userId: string;
  members: readonly SheetMemberOption[];
  demo: boolean;
  readOnly: boolean;
  onRoll?: (payload: SheetRollPayload) => void;
  onDeleted: () => void;
  menuParted?: boolean;
  initialEditMode?: boolean;
  issuedCard?: IssuedIdCardRecord | null;
  onSelectIssuedCard?: (cardId: string) => void;
  onOpenDossier?: (sheetId: string) => void;
  onEditModeChange?: (editing: boolean) => void;
  exitEditRef?: MutableRefObject<(() => boolean) | null>;
}) {
  void onRoll;
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardStageRef = useRef<HTMLDivElement>(null);
  const cardBackStageRef = useRef<HTMLDivElement>(null);
  const flipCardRef = useRef<(() => void) | null>(null);
  const resetCardRef = useRef<(() => void) | null>(null);
  const editDismissId = useId();
  const hasDismissStack = useHasDismissStackProvider();

  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const [savingCore, setSavingCore] = useState(false);
  const [revokingCard, setRevokingCard] = useState(false);
  const [justSavedCore, setJustSavedCore] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const [cardShowingBack, setCardShowingBack] = useState(false);

  const projectedBaseSheet = useMemo(
    () => (issuedCard ? projectIssuedCardSheet(sheet, issuedCard) : sheet),
    [sheet, issuedCard],
  );
  const allIssuedCards = useMemo(() => resolveIssuedCards(sheet), [sheet]);
  const dossierSystem = useMemo(() => resolveDossierSystem(sheet), [sheet]);

  const canEditActive = canEditSheet(
    sheet,
    effectiveRole,
    userId,
    demo,
    readOnly,
  );
  const [editMode, setEditMode] = useState(
    Boolean(initialEditMode && canEditActive),
  );

  const initialFields = extractSavedCoreFields(projectedBaseSheet);
  const [draftName, setDraftName] = useState(initialFields.name);
  const [draftSubtitle, setDraftSubtitle] = useState(initialFields.subtitle);
  const [draftThreatTag, setDraftThreatTag] = useState(initialFields.threatTag);
  const [draftIntro, setDraftIntro] = useState(initialFields.intro);
  const [draftCardTitle, setDraftCardTitle] = useState(
    initialFields.cardTitle ?? "",
  );
  const [draftCardIssuer, setDraftCardIssuer] = useState(
    initialFields.cardIssuer ?? "",
  );
  const [draftCardBadgeCode, setDraftCardBadgeCode] = useState(
    initialFields.cardBadgeCode ?? "",
  );
  const [draftCardBadgeCaption, setDraftCardBadgeCaption] = useState(
    initialFields.cardBadgeCaption ?? "",
  );
  const [draftCain, setDraftCain] = useState<CainIdCardDraft>(() =>
    extractSavedCainIdCard(projectedBaseSheet),
  );
  const [draftCoc, setDraftCoc] = useState<CocIdCardDraft>(() =>
    extractSavedCocIdCard(projectedBaseSheet),
  );
  const [draftDnd, setDraftDnd] = useState<DndIdCardDraft>(() =>
    extractSavedDndIdCard(projectedBaseSheet),
  );

  useEffect(() => {
    const fields = extractSavedCoreFields(projectedBaseSheet);
    setDraftName(fields.name);
    setDraftSubtitle(fields.subtitle);
    setDraftThreatTag(fields.threatTag);
    setDraftIntro(fields.intro);
    setDraftCardTitle(fields.cardTitle ?? "");
    setDraftCardIssuer(fields.cardIssuer ?? "");
    setDraftCardBadgeCode(fields.cardBadgeCode ?? "");
    setDraftCardBadgeCaption(fields.cardBadgeCaption ?? "");
    setDraftCain(extractSavedCainIdCard(projectedBaseSheet));
    setDraftCoc(extractSavedCocIdCard(projectedBaseSheet));
    setDraftDnd(extractSavedDndIdCard(projectedBaseSheet));
    setJustSavedCore(false);
  }, [
    sheet.id,
    sheet.version,
    sheet.visibility,
    sheet.secretOverlay?.updatedAt,
    issuedCard?.cardId,
    issuedCard?.style,
  ]);

  useEffect(() => {
    setCardShowingBack(false);
    setEditMode(Boolean(initialEditMode && canEditActive));
  }, [sheet.id, issuedCard?.cardId, initialEditMode, canEditActive]);

  useEffect(() => {
    onEditModeChange?.(editMode);
  }, [editMode, onEditModeChange]);

  useEffect(() => {
    if (!exitEditRef) return;
    exitEditRef.current = editMode
      ? () => {
          setEditMode(false);
          return true;
        }
      : null;
    return () => {
      exitEditRef.current = null;
    };
  }, [editMode, exitEditRef]);

  useDismissStackEntry(
    `id-card-face-edit-${editDismissId}`,
    920,
    hasDismissStack && editMode,
    () => setEditMode(false),
  );

  useEffect(() => {
    if (!editMode || hasDismissStack) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setEditMode(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editMode, hasDismissStack]);

  const activeIsSecretMode = sheet.visibility === "gm_only";
  const activeConflict = snapshot.conflictsBySheetId[sheet.id];
  const activeCoercion = snapshot.coercionWarningsBySheetId[sheet.id];

  const draftCore = useMemo(
    () => ({
      name: draftName,
      subtitle: draftSubtitle,
      threatTag: draftThreatTag,
      intro: draftIntro,
      cardTitle: draftCardTitle,
      cardIssuer: draftCardIssuer,
      cardBadgeCode: draftCardBadgeCode,
      cardBadgeCaption: draftCardBadgeCaption,
      ...(sheet.kind === "pc"
        ? {
            cainIdCard: draftCain,
            cocIdCard: draftCoc,
            dndIdCard: draftDnd,
          }
        : {}),
    }),
    [
      draftName,
      draftSubtitle,
      draftThreatTag,
      draftIntro,
      draftCardTitle,
      draftCardIssuer,
      draftCardBadgeCode,
      draftCardBadgeCaption,
      sheet.kind,
      draftCain,
      draftCoc,
      draftDnd,
    ],
  );

  const coreDirty = useMemo(
    () =>
      canEditActive ? hasCoreDraftChanges(projectedBaseSheet, draftCore) : false,
    [canEditActive, projectedBaseSheet, draftCore],
  );

  const previewSheet = useMemo(
    () => {
      const base =
        canEditActive && coreDirty
          ? buildPhysicalPreviewSheet(projectedBaseSheet, draftCore)
          : projectedBaseSheet;
      return issuedCard ? projectIssuedCardSheet(base, issuedCard) : base;
    },
    [canEditActive, coreDirty, projectedBaseSheet, draftCore, issuedCard],
  );

  const primaryNameLabel =
    sheet.kind === "pc" || sheet.kind === "npc" ? "姓名" : "名称";
  const defaultKindMeta = ID_CARD_KINDS[sheet.kind];
  const subtitlePlaceholder =
    sheet.kind === "crew"
      ? "例如：调查小队"
      : sheet.kind === "danger"
        ? "例如：异常实体"
        : "例如：私家侦探 / 驱魔人";

  const selectedDraftBlasphemy = useMemo(
    () => getCainBlasphemy(draftCain.blasphemy),
    [draftCain.blasphemy],
  );
  const dndDerived = useMemo(() => computeDndDerived(draftDnd), [draftDnd]);

  const activeCardStyle: PcCardStyleKey = draftCain.enabled
    ? draftCain.variant === "obsidian"
      ? "cain-obsidian"
      : "cain-classic"
    : draftCoc.enabled
      ? draftCoc.era === "modern"
        ? "coc-modern"
        : "coc-1920s"
      : draftDnd.enabled
        ? draftDnd.variant === "obsidian"
          ? "dnd-obsidian"
          : "dnd-parchment"
        : "generic";

  useEffect(() => {
    if (!editMode) return;
    if (activeCardStyle === "cain-classic") {
      preloadAllCainBlasphemyArt(false);
    } else if (activeCardStyle === "cain-obsidian") {
      preloadAllCainBlasphemyArt(true);
    }
  }, [activeCardStyle, editMode]);

  async function handleSaveCore() {
    if (!canEditActive || savingCore) return;
    const trimmed = draftName.trim();
    if (!trimmed) {
      setLocalNotice("名称不能为空。");
      return;
    }
    setSavingCore(true);
    setLocalNotice("");
    try {
      const sourceCoreData = (
        activeIsSecretMode
          ? { ...(sheet.secretOverlay?.secretCore ?? {}) }
          : { ...sheet.coreData }
      ) as SheetCoreData;
      const baseCoreData: SheetCoreData = {
        ...sourceCoreData,
        dossierSystem,
        intro: draftIntro,
        subtitle: draftSubtitle.trim(),
        cardTitle: draftCardTitle.trim(),
        cardIssuer: draftCardIssuer.trim(),
        cardBadgeCode: draftCardBadgeCode.trim(),
        cardBadgeCaption: draftCardBadgeCaption.trim(),
        ...(sheet.kind === "danger" || draftThreatTag.trim()
          ? { threatTag: draftThreatTag.trim() }
          : {}),
      };
      const withCain = mergeCainIdCardIntoCoreData(
        baseCoreData,
        sheet.kind,
        sheet.kind === "pc" ? draftCain : undefined,
      );
      const withCoc = mergeCocIdCardIntoCoreData(
        withCain,
        sheet.kind,
        sheet.kind === "pc" ? draftCoc : undefined,
      );
      const coreData = mergeDndIdCardIntoCoreData(
        withCoc,
        sheet.kind,
        sheet.kind === "pc" ? draftDnd : undefined,
      );
      const portraitPath = activeIsSecretMode
        ? (sheet.secretOverlay?.secretPortraitPath ?? null)
        : sheet.portraitPath;
      await store.saveCore(sheet.id, {
        name: trimmed,
        portraitPath,
        coreData,
        expectedVersion: sheet.version,
      });
      setJustSavedCore(true);
    } catch {
      setLocalNotice("保存失败，请重试。");
    } finally {
      setSavingCore(false);
    }
  }

  async function handleRevokeIssuedCard() {
    if (!canEditActive || !issuedCard || revokingCard) return;
    setRevokingCard(true);
    setLocalNotice("");
    try {
      const coreData = revokeCardFromCoreData(sheet, issuedCard.cardId);
      const portraitPath = activeIsSecretMode
        ? (sheet.secretOverlay?.secretPortraitPath ?? null)
        : sheet.portraitPath;
      await store.saveCore(sheet.id, {
        name: sheet.name,
        portraitPath,
        coreData,
        expectedVersion: sheet.version,
      });
      onDeleted();
    } catch {
      setLocalNotice("吊销证件失败，请稍后重试。");
    } finally {
      setRevokingCard(false);
    }
  }

  async function handlePortraitPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canEditActive) return;
    setUploadingPortrait(true);
    setLocalNotice("");
    try {
      const normalizedImg = await normalizePortraitImage(file);
      const uploaded = await store.uploadPortrait(sheet.id, normalizedImg.blob);
      const uploadedPath = uploaded.path;
      const currentFields = extractSavedCoreFields(sheet);
      const portraitSourceCore = (
        activeIsSecretMode
          ? { ...(sheet.secretOverlay?.secretCore ?? {}) }
          : { ...sheet.coreData }
      ) as SheetCoreData;
      await store.saveCore(
        sheet.id,
        {
          name: currentFields.name,
          portraitPath: uploadedPath,
          coreData: {
            ...portraitSourceCore,
            intro: currentFields.intro,
            subtitle: currentFields.subtitle,
            ...(currentFields.threatTag
              ? { threatTag: currentFields.threatTag }
              : {}),
          },
          expectedVersion: sheet.version,
        },
        uploadedPath,
      );
    } catch (cause) {
      if (cause instanceof Error && cause.message) {
        setLocalNotice(cause.message);
      }
    } finally {
      setUploadingPortrait(false);
    }
  }

  async function handleDownloadCard() {
    if (downloadingCard || !cardStageRef.current) return;
    setDownloadingCard(true);
    try {
      await downloadIdCardBundle(
        cardStageRef.current,
        cardBackStageRef.current,
        previewSheet,
      );
    } catch {
      setLocalNotice("证件导出失败，请稍后重试。");
    } finally {
      setDownloadingCard(false);
    }
  }

  return (
    <div
      className={`archive-sheet-detail phys-sheet-detail${menuParted ? " is-menu-parted" : ""}${editMode ? " is-edit-mode" : " is-inspect-mode"}`}
      data-sheet-detail="true"
      data-sheet-view={editMode ? "edit" : "inspect"}
    >
      {(snapshot.error ||
        localNotice ||
        activeConflict ||
        (activeCoercion && activeCoercion.length > 0)) && (
        <div className="phys-detail-banners">
          {snapshot.error && (
            <div
              className="sheet-banner sheet-banner--error phys-notice-slip"
              role="alert"
            >
              <span>{snapshot.error}</span>
              <button
                type="button"
                className="sheet-banner-btn"
                onClick={() => store.clearError()}
              >
                关闭
              </button>
            </div>
          )}
          {localNotice && (
            <div
              className="sheet-banner sheet-banner--info phys-notice-slip"
              role="status"
            >
              <span>{localNotice}</span>
              <button
                type="button"
                className="sheet-banner-btn"
                onClick={() => setLocalNotice("")}
              >
                关闭
              </button>
            </div>
          )}
          {activeConflict && (
            <div
              className="sheet-banner sheet-banner--warn phys-notice-slip"
              role="alert"
            >
              <span>检测到其他成员先一步保存了更新，当前视图已刷新为最新版本。</span>
              <button
                type="button"
                className="sheet-banner-btn"
                onClick={() => void store.overwriteConflict(sheet.id)}
              >
                覆盖保存
              </button>
              <button
                type="button"
                className="sheet-banner-btn"
                onClick={() => store.discardConflict(sheet.id)}
              >
                放弃草稿
              </button>
            </div>
          )}
          {activeCoercion && activeCoercion.length > 0 && (
            <div
              className="sheet-banner sheet-banner--info phys-notice-slip"
              role="status"
            >
              <span>部分角色卡模块版本较新或格式异常，已切换为只读保护模式。</span>
            </div>
          )}
        </div>
      )}

      {!editMode ? (
        <section
          className="phys-card-inspect-stage"
          aria-label={`${previewSheet.name} 360° 证件端详`}
        >
          <div className="phys-card-inspect-center">
            <IdCard3DViewer
              sheet={previewSheet}
              previewDraft={coreDirty}
              exportRef={cardStageRef}
              backExportRef={cardBackStageRef}
              large
              onSideChange={setCardShowingBack}
              onRequestFlipRef={flipCardRef}
              onRequestResetRef={resetCardRef}
            />
          </div>
          <div className="phys-card-inspect-bar">
            <span className="phys-card-inspect-side">
              {cardShowingBack ? "背面 · REVERSE" : "正面 · FRONT"}
            </span>
            {allIssuedCards.length > 1 && onSelectIssuedCard && (
              <div
                className="phys-card-inspect-switcher"
                role="group"
                aria-label="切换同档案证件"
              >
                {allIssuedCards.map((card) => {
                  const active = issuedCard?.cardId === card.cardId;
                  return (
                    <button
                      key={card.cardId}
                      type="button"
                      className={`phys-card-inspect-btn${active ? " phys-card-inspect-btn--active" : ""}`}
                      aria-pressed={active}
                      onClick={() => onSelectIssuedCard(card.cardId)}
                    >
                      {getPcCardStyleLabel(card.style)}
                    </button>
                  );
                })}
              </div>
            )}
            {onOpenDossier && (
              <button
                type="button"
                className="phys-card-inspect-btn"
                onClick={() => onOpenDossier(sheet.id)}
              >
                查看原档案
              </button>
            )}
            <button
              type="button"
              className="phys-card-inspect-btn"
              onClick={() => flipCardRef.current?.()}
            >
              {cardShowingBack ? "翻回正面" : "翻至背面"}
            </button>
            <button
              type="button"
              className="phys-card-inspect-btn"
              onClick={() => resetCardRef.current?.()}
            >
              归位
            </button>
            <button
              type="button"
              className="phys-card-inspect-btn"
              disabled={downloadingCard}
              onClick={() => void handleDownloadCard()}
            >
              {downloadingCard ? "导出中…" : "下载证件"}
            </button>
            {canEditActive && (
              <button
                type="button"
                className="phys-card-inspect-btn phys-card-inspect-btn--primary"
                onClick={() => setEditMode(true)}
              >
                编辑卡面
              </button>
            )}
          </div>
        </section>
      ) : (
        <section
          className="phys-card-edit-stage"
          aria-label={`${previewSheet.name} 卡面编辑`}
        >
          <div className="phys-card-edit-left">
            <IdCard3DViewer
              sheet={previewSheet}
              previewDraft={coreDirty}
              exportRef={cardStageRef}
              backExportRef={cardBackStageRef}
              onSideChange={setCardShowingBack}
              onRequestFlipRef={flipCardRef}
              onRequestResetRef={resetCardRef}
            />
            <div className="phys-card-3d-bar">
              <button
                type="button"
                className="phys-card-3d-btn"
                onClick={() => flipCardRef.current?.()}
              >
                {cardShowingBack ? "翻回正面" : "翻至背面"}
              </button>
              <button
                type="button"
                className="phys-card-3d-btn"
                onClick={() => resetCardRef.current?.()}
              >
                归位
              </button>
              <button
                type="button"
                className="phys-card-3d-btn"
                disabled={uploadingPortrait}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingPortrait ? "上传中…" : "更换立绘"}
              </button>
              <button
                type="button"
                className="phys-card-3d-btn"
                disabled={downloadingCard}
                onClick={() => void handleDownloadCard()}
              >
                {downloadingCard ? "导出中…" : "下载证件"}
              </button>
            </div>
            <input
              ref={fileInputRef}
              className="sr-only"
              type="file"
              accept="image/*"
              aria-label="选择角色立绘图片"
              onChange={(event) => void handlePortraitPick(event)}
            />
          </div>

          <div className="phys-card-edit-right">
            <header className="phys-card-edit-head">
              <div className="phys-card-edit-title-wrap">
                <span className="phys-card-edit-eyebrow">
                  ID CARD FACE // 卡面印刷元素
                </span>
                {coreDirty && (
                  <span className="phys-card-edit-dirty">未保存</span>
                )}
                {!coreDirty && justSavedCore && (
                  <span className="phys-card-edit-saved">已同步</span>
                )}
              </div>
              <div className="phys-card-edit-actions">
                {issuedCard && (
                  <button
                    type="button"
                    className="phys-stage-drawer-toggle is-danger"
                    disabled={revokingCard}
                    title={`仅吊销此张${getPcCardStyleLabel(issuedCard.style)}，保留角色档案本体`}
                    onClick={() => void handleRevokeIssuedCard()}
                  >
                    {revokingCard ? "吊销中…" : "吊销此证件"}
                  </button>
                )}
                <button
                  type="button"
                  className={`phys-stage-save-btn${coreDirty ? " is-dirty" : ""}`}
                  disabled={savingCore || !coreDirty}
                  onClick={() => void handleSaveCore()}
                >
                  {savingCore ? "保存中…" : "保存"}
                </button>
                <button
                  type="button"
                  className="phys-stage-drawer-toggle"
                  onClick={() => setEditMode(false)}
                >
                  完成端详
                </button>
              </div>
            </header>

            <div className="phys-card-edit-body">
              <div className="phys-card-edit-grid-2">
                <label className="sheet-field phys-ruled-field">
                  <span>{primaryNameLabel}</span>
                  <input
                    type="text"
                    aria-label={primaryNameLabel}
                    value={draftName}
                    maxLength={60}
                    placeholder="输入卡面姓名或代号…"
                    onChange={(event) => {
                      setDraftName(event.target.value);
                      setJustSavedCore(false);
                    }}
                  />
                </label>
                <label className="sheet-field phys-ruled-field">
                  <span>身份</span>
                  <input
                    type="text"
                    aria-label="身份"
                    value={draftSubtitle}
                    maxLength={32}
                    placeholder={subtitlePlaceholder}
                    onChange={(event) => {
                      setDraftSubtitle(event.target.value);
                      setJustSavedCore(false);
                    }}
                  />
                </label>
              </div>

              {sheet.kind === "danger" && (
                <label className="sheet-field phys-ruled-field phys-ruled-field--danger">
                  <span>风险标记</span>
                  <input
                    type="text"
                    value={draftThreatTag}
                    maxLength={24}
                    placeholder="例如：高危 / 仪式体"
                    onChange={(event) => {
                      setDraftThreatTag(event.target.value);
                      setJustSavedCore(false);
                    }}
                  />
                </label>
              )}

              {activeCardStyle === "generic" && (
                <>
                  <div className="phys-card-edit-grid-2">
                    <label className="sheet-field phys-ruled-field">
                      <span>证件抬头（留空恢复默认）</span>
                      <input
                        type="text"
                        aria-label="证件抬头"
                        value={draftCardTitle}
                        maxLength={GENERIC_CARD_TITLE_MAX_LENGTH}
                        placeholder={`默认：${defaultKindMeta.title}`}
                        onChange={(event) => {
                          setDraftCardTitle(event.target.value);
                          setJustSavedCore(false);
                        }}
                      />
                    </label>
                    <label className="sheet-field phys-ruled-field">
                      <span>签发机构</span>
                      <input
                        type="text"
                        aria-label="签发机构"
                        value={draftCardIssuer}
                        maxLength={GENERIC_CARD_ISSUER_MAX_LENGTH}
                        placeholder={`默认：${GENERIC_CARD_DEFAULT_ISSUER}`}
                        onChange={(event) => {
                          setDraftCardIssuer(event.target.value);
                          setJustSavedCore(false);
                        }}
                      />
                    </label>
                  </div>
                  <div className="phys-card-edit-grid-2">
                    <label className="sheet-field phys-ruled-field">
                      <span>钢印代号</span>
                      <input
                        type="text"
                        aria-label="钢印代号"
                        value={draftCardBadgeCode}
                        maxLength={GENERIC_CARD_BADGE_CODE_MAX_LENGTH}
                        placeholder={`默认：${defaultKindMeta.code}`}
                        onChange={(event) => {
                          setDraftCardBadgeCode(event.target.value);
                          setJustSavedCore(false);
                        }}
                      />
                    </label>
                    <label className="sheet-field phys-ruled-field">
                      <span>钢印注脚</span>
                      <input
                        type="text"
                        aria-label="钢印注脚"
                        value={draftCardBadgeCaption}
                        maxLength={GENERIC_CARD_BADGE_CAPTION_MAX_LENGTH}
                        placeholder={`默认：${defaultKindMeta.label}档案`}
                        onChange={(event) => {
                          setDraftCardBadgeCaption(event.target.value);
                          setJustSavedCore(false);
                        }}
                      />
                    </label>
                  </div>
                </>
              )}

              {activeCardStyle !== "cain-obsidian" && (
                <label className="sheet-field phys-ruled-field">
                  <span>卡背备注</span>
                  <textarea
                    className="phys-intro-textarea phys-card-back-note-input"
                    aria-label="卡背备注"
                    rows={3}
                    value={draftIntro}
                    maxLength={800}
                    placeholder="印于证件背面的简短档案摘录…"
                    onChange={(event) => {
                      setDraftIntro(event.target.value);
                      setJustSavedCore(false);
                    }}
                  />
                </label>
              )}

              {sheet.kind === "pc" &&
                (activeCardStyle === "cain-classic" ||
                  activeCardStyle === "cain-obsidian") && (
                  <div
                    className={`phys-cain-fields${
                      draftCain.variant === "obsidian"
                        ? " phys-cain-fields--obsidian"
                        : ""
                    }`}
                    style={
                      {
                        "--cain-form-accent":
                          draftCain.variant === "obsidian"
                            ? selectedDraftBlasphemy.obsidian.accent
                            : selectedDraftBlasphemy.print,
                      } as CSSProperties
                    }
                  >
                    <div
                      className={`phys-cain-meta-row${
                        draftCain.variant === "obsidian"
                          ? " phys-cain-meta-row--obsidian"
                          : ""
                      }`}
                    >
                      {draftCain.variant !== "obsidian" && (
                        <label className="sheet-field phys-ruled-field">
                          <span>外文名</span>
                          <input
                            type="text"
                            value={draftCain.latinName}
                            maxLength={CAIN_LATIN_NAME_MAX_LENGTH}
                            placeholder="可选，如 LIN ZHEN"
                            onChange={(event) => {
                              const nextValue = event.target.value;
                              setDraftCain((prev) => ({
                                ...prev,
                                latinName: nextValue,
                              }));
                              setJustSavedCore(false);
                            }}
                          />
                        </label>
                      )}
                      <div className="sheet-field phys-ruled-field phys-cain-cat-field">
                        <div className="phys-cain-cat-head">
                          <span>能级</span>
                          <em>
                            CAT {draftCain.category} ·{" "}
                            {getCainCategoryTitle(draftCain.category)}
                          </em>
                        </div>
                        <div
                          className="phys-cain-cat-grid"
                          role="group"
                          aria-label="CAT 能级"
                        >
                          {CAIN_CATEGORIES.map((category) => {
                            const active = draftCain.category === category;
                            const title = getCainCategoryTitle(category);
                            return (
                              <button
                                key={category}
                                type="button"
                                className={`phys-cain-cat-btn${active ? " is-active" : ""}`}
                                aria-pressed={active}
                                aria-label={`能级 CAT ${category} ${title}`}
                                title={`CAT ${category} · ${title}`}
                                onClick={() => {
                                  setDraftCain((prev) => ({
                                    ...prev,
                                    category,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              >
                                {category}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="phys-cain-blsph-picker">
                      <div className="phys-cain-blsph-head">
                        <span>主显亵渎</span>
                        <em>
                          {selectedDraftBlasphemy.roman}{" "}
                          {selectedDraftBlasphemy.zh} ·{" "}
                          {selectedDraftBlasphemy.en}
                        </em>
                      </div>
                      <div
                        className="phys-cain-mark-grid"
                        role="group"
                        aria-label="选择主显亵渎印鉴"
                      >
                        {CAIN_BLASPHEMIES.map((item) => {
                          const active = item.id === selectedDraftBlasphemy.id;
                          const obsidianMode = draftCain.variant === "obsidian";
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={[
                                "phys-cain-mark-btn",
                                obsidianMode
                                  ? "phys-cain-mark-btn--obsidian"
                                  : "",
                                active ? "is-active" : "",
                              ]
                                .filter(Boolean)
                                .join(" ")}
                              aria-pressed={active}
                              title={`${item.roman} ${item.zh} ${item.en}：${item.ability}（${item.source} p.${item.page}）`}
                              style={
                                {
                                  "--cain-item-accent": obsidianMode
                                    ? item.obsidian.accent
                                    : item.accent,
                                } as CSSProperties
                              }
                              onClick={() => {
                                setDraftCain((prev) => ({
                                  ...prev,
                                  blasphemy: item.id,
                                }));
                                setJustSavedCore(false);
                              }}
                              onMouseEnter={() => {
                                preloadCainBlasphemyArt(item.id, obsidianMode);
                              }}
                              onFocus={() => {
                                preloadCainBlasphemyArt(item.id, obsidianMode);
                              }}
                            >
                              <span className="phys-cain-mark-roman">
                                {item.roman}
                              </span>
                              {item.source === "GFF3" && (
                                <span className="phys-cain-mark-gff3">
                                  GFF3
                                </span>
                              )}
                              <img
                                className={
                                  obsidianMode
                                    ? "phys-cain-obs-thumb"
                                    : "phys-cain-classic-thumb"
                                }
                                src={CAIN_OBSIDIAN_ASSETS[item.id].thumb}
                                alt=""
                                decoding="async"
                                draggable={false}
                              />
                              <span className="phys-cain-mark-zh">
                                {item.zh}
                              </span>
                              <span className="phys-cain-mark-en">
                                {item.en}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

              {sheet.kind === "pc" &&
                (activeCardStyle === "coc-1920s" ||
                  activeCardStyle === "coc-modern") && (
                  <div
                    className="phys-trpg-fields"
                    style={
                      {
                        "--trpg-form-accent":
                          draftCoc.era === "modern" ? "#234a73" : "#6e4b26",
                      } as CSSProperties
                    }
                  >
                    <div className="phys-trpg-grid-3">
                      <label className="sheet-field phys-ruled-field">
                        <span>职业</span>
                        <input
                          type="text"
                          value={draftCoc.occupation}
                          maxLength={COC_TEXT_MAX_LENGTH}
                          placeholder="如 考古学家"
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setDraftCoc((prev) => ({
                              ...prev,
                              occupation: nextValue,
                            }));
                            setJustSavedCore(false);
                          }}
                        />
                      </label>
                      <label className="sheet-field phys-ruled-field">
                        <span>外文名</span>
                        <input
                          type="text"
                          value={draftCoc.latinName}
                          maxLength={COC_TEXT_MAX_LENGTH}
                          placeholder="可选，如 ARTHUR CHEN"
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setDraftCoc((prev) => ({
                              ...prev,
                              latinName: nextValue,
                            }));
                            setJustSavedCore(false);
                          }}
                        />
                      </label>
                      <label className="sheet-field phys-ruled-field">
                        <span>居住地</span>
                        <input
                          type="text"
                          value={draftCoc.residence}
                          maxLength={COC_TEXT_MAX_LENGTH}
                          placeholder="阿卡姆 · ARKHAM"
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setDraftCoc((prev) => ({
                              ...prev,
                              residence: nextValue,
                            }));
                            setJustSavedCore(false);
                          }}
                        />
                      </label>
                    </div>
                    <div className="phys-trpg-head-bar">
                      <span>卡面印章</span>
                      <div
                        className="phys-trpg-presets"
                        role="group"
                        aria-label="CoC 状态红戳"
                      >
                        {COC_STATUS_STAMPS.map((stamp) => {
                          const active = draftCoc.stamps[stamp.id];
                          return (
                            <button
                              key={stamp.id}
                              type="button"
                              className="phys-trpg-chip-btn"
                              aria-pressed={active}
                              onClick={() => {
                                setDraftCoc((prev) => ({
                                  ...prev,
                                  stamps: {
                                    ...prev.stamps,
                                    [stamp.id]: !prev.stamps[stamp.id],
                                  },
                                }));
                                setJustSavedCore(false);
                              }}
                            >
                              {stamp.zh}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

              {sheet.kind === "pc" &&
                (activeCardStyle === "dnd-parchment" ||
                  activeCardStyle === "dnd-obsidian") && (
                  <div
                    className="phys-trpg-fields"
                    style={
                      {
                        "--trpg-form-accent": dndDerived.cls.print,
                      } as CSSProperties
                    }
                  >
                    <div className="phys-trpg-head-bar">
                      <span>职业徽章</span>
                      <span>
                        {dndDerived.cls.zh} · {dndDerived.cls.en}
                      </span>
                    </div>
                    <div
                      className="phys-dnd-class-grid"
                      role="group"
                      aria-label="选择 D&D 2024 职业"
                    >
                      {DND_CLASSES.map((cls) => {
                        const active = cls.id === draftDnd.classId;
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            className="phys-dnd-class-btn"
                            aria-pressed={active}
                            title={`${cls.zh} ${cls.en}`}
                            style={
                              {
                                "--dnd-item-accent": cls.accent,
                              } as CSSProperties
                            }
                            onClick={() => {
                              setDraftDnd((prev) => {
                                const nextStats = { ...cls.defaultStats };
                                const nextDerived = computeDndDerived({
                                  classId: cls.id,
                                  speciesId: prev.speciesId,
                                  backgroundId: prev.backgroundId,
                                  level: prev.level,
                                  hasShield: prev.hasShield,
                                  stats: nextStats,
                                  hpCurrent: 999,
                                  perceptionProf: prev.perceptionProf,
                                });
                                return {
                                  ...prev,
                                  classId: cls.id,
                                  stats: nextStats,
                                  masteries: [...cls.defaultMasteries],
                                  hpCurrent: nextDerived.hpMax,
                                };
                              });
                              setJustSavedCore(false);
                            }}
                          >
                            <img
                              className="phys-dnd-class-thumb"
                              src={DND_2024_ASSETS[cls.id].art}
                              alt=""
                              draggable={false}
                            />
                            <span className="phys-dnd-class-zh">{cls.zh}</span>
                            <span className="phys-dnd-class-en">{cls.en}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="phys-trpg-grid-4">
                      <label className="sheet-field phys-ruled-field">
                        <span>外文名</span>
                        <input
                          type="text"
                          value={draftDnd.latinName}
                          maxLength={DND_TEXT_MAX_LENGTH}
                          placeholder="如 ELARA VANE"
                          onChange={(event) => {
                            const nextValue = event.target.value;
                            setDraftDnd((prev) => ({
                              ...prev,
                              latinName: nextValue,
                            }));
                            setJustSavedCore(false);
                          }}
                        />
                      </label>
                      <label className="phys-trpg-num-field">
                        <span>等级</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={draftDnd.level}
                          onChange={(event) => {
                            const nextLv = parseIntOrFallback(
                              event.target.value,
                              draftDnd.level,
                            );
                            setDraftDnd((prev) => ({
                              ...prev,
                              level: nextLv,
                            }));
                            setJustSavedCore(false);
                          }}
                        />
                      </label>
                      <label className="phys-trpg-num-field">
                        <span>种族</span>
                        <select
                          aria-label="D&D 种族"
                          value={draftDnd.speciesId}
                          onChange={(event) => {
                            const nextSpecies = event.target
                              .value as DndSpeciesId;
                            setDraftDnd((prev) => ({
                              ...prev,
                              speciesId: nextSpecies,
                            }));
                            setJustSavedCore(false);
                          }}
                        >
                          {DND_SPECIES.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.zh}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="phys-trpg-num-field">
                        <span>背景</span>
                        <select
                          aria-label="D&D 背景"
                          value={draftDnd.backgroundId}
                          onChange={(event) => {
                            const nextBg = event.target
                              .value as DndBackgroundId;
                            setDraftDnd((prev) => ({
                              ...prev,
                              backgroundId: nextBg,
                            }));
                            setJustSavedCore(false);
                          }}
                        >
                          {DND_BACKGROUNDS.map((bg) => (
                            <option key={bg.id} value={bg.id}>
                              {bg.zh}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                )}

              {onOpenDossier && (
                <div className="phys-card-dossier-link-row">
                  <span>
                    证件类型、归属玩家、可见范围与档案删除均由所属档案统一管理
                  </span>
                  <button
                    type="button"
                    className="phys-stage-drawer-toggle"
                    onClick={() => onOpenDossier(sheet.id)}
                  >
                    前往原档案 →
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
