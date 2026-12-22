import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ComponentType,
  type CSSProperties,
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
  COC_CHARACTERISTICS,
  COC_PRESETS,
  COC_SHORT_TEXT_MAX_LENGTH,
  COC_STATUS_STAMPS,
  COC_TEXT_MAX_LENGTH,
  computeCocDerived,
  extractSavedCocIdCard,
  mergeCocIdCardIntoCoreData,
  type CocIdCardDraft,
} from "../domain/cocIdCard";
import {
  DND_ABILITIES,
  DND_ALIGNMENTS,
  DND_BACKGROUNDS,
  DND_CLASSES,
  DND_SPECIES,
  DND_TEXT_MAX_LENGTH,
  DND_WEAPON_MASTERIES,
  computeDndDerived,
  extractSavedDndIdCard,
  formatSignedMod,
  mergeDndIdCardIntoCoreData,
  type DndBackgroundId,
  type DndIdCardDraft,
  type DndSpeciesId,
} from "../domain/dndIdCard";
import { getIdCardIdentity } from "../domain/idCard";
import {
  getPcCardStyleLabel,
  type PcCardStyleKey,
} from "../domain/cardStyle";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../domain/physicalPreview";
import {
  getSheetPlugin,
  getSheetPluginCore,
  type SheetPluginViewProps,
  type SheetRollPayload,
} from "../domain/pluginRegistry";
import type { SheetStore } from "../domain/sheetStore";
import type {
  ModulePatchOp,
  SheetCoreData,
  SheetEnvelope,
  SheetRole,
} from "../domain/types";
import "../plugins/genericPlugin";
import type { SheetMemberOption } from "./SheetDetailPanel";
import {
  preloadAllCainBlasphemyArt,
  preloadCainBlasphemyArt,
} from "./cainAssetPreload";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import { IdCard3DViewer } from "./IdCard3DViewer";
import { DND_2024_ASSETS } from "./trpgCardAssets";
import { downloadIdCardPng } from "./exportIdCardImage";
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

function displayNameForSheet(sheet: SheetEnvelope): string {
  if (sheet.visibility === "gm_only") {
    const secretName = sheet.secretOverlay?.secretCore?.name;
    if (typeof secretName === "string" && secretName.trim()) {
      return secretName.trim();
    }
  }
  return sheet.name;
}

function readGmNotes(sheet: SheetEnvelope): string {
  const secretCore = sheet.secretOverlay?.secretCore ?? {};
  return typeof secretCore.gmNotes === "string" ? secretCore.gmNotes : "";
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
  members,
  demo,
  readOnly,
  onRoll,
  onDeleted,
  menuParted = false,
}: {
  store: SheetStore;
  sheet: SheetEnvelope;
  effectiveRole: SheetRole;
  userId: string;
  members: readonly SheetMemberOption[];
  demo: boolean;
  readOnly: boolean;
  onRoll: (payload: SheetRollPayload) => void;
  onDeleted: () => void;
  menuParted?: boolean;
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardStageRef = useRef<HTMLDivElement>(null);
  const heroTitleRef = useRef<HTMLTextAreaElement>(null);
  const flipCardRef = useRef<(() => void) | null>(null);
  const resetCardRef = useRef<(() => void) | null>(null);
  const lightboxFlipRef = useRef<(() => void) | null>(null);
  const lightboxResetRef = useRef<(() => void) | null>(null);
  const lightboxId = useId();
  const hasDismissStack = useHasDismissStackProvider();
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const [savingCore, setSavingCore] = useState(false);
  const [justSavedCore, setJustSavedCore] = useState(false);
  const [savingGmNotes, setSavingGmNotes] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const [showDrawer, setShowDrawer] = useState(false);
  const [cardShowingBack, setCardShowingBack] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxShowingBack, setLightboxShowingBack] = useState(false);

  const initialFields = extractSavedCoreFields(sheet);
  const [draftName, setDraftName] = useState(initialFields.name);
  const [draftSubtitle, setDraftSubtitle] = useState(initialFields.subtitle);
  const [draftThreatTag, setDraftThreatTag] = useState(initialFields.threatTag);
  const [draftIntro, setDraftIntro] = useState(initialFields.intro);
  const [draftCain, setDraftCain] = useState<CainIdCardDraft>(() =>
    extractSavedCainIdCard(sheet),
  );
  const [draftCoc, setDraftCoc] = useState<CocIdCardDraft>(() =>
    extractSavedCocIdCard(sheet),
  );
  const [draftDnd, setDraftDnd] = useState<DndIdCardDraft>(() =>
    extractSavedDndIdCard(sheet),
  );
  const [draftGmNotes, setDraftGmNotes] = useState(readGmNotes(sheet));

  useEffect(() => {
    const fields = extractSavedCoreFields(sheet);
    setDraftName(fields.name);
    setDraftSubtitle(fields.subtitle);
    setDraftThreatTag(fields.threatTag);
    setDraftIntro(fields.intro);
    setDraftCain(extractSavedCainIdCard(sheet));
    setDraftCoc(extractSavedCocIdCard(sheet));
    setDraftDnd(extractSavedDndIdCard(sheet));
    setDraftGmNotes(readGmNotes(sheet));
    setJustSavedCore(false);
  }, [
    sheet.id,
    sheet.version,
    sheet.visibility,
    sheet.secretOverlay?.updatedAt,
  ]);

  useEffect(() => {
    setShowDrawer(false);
    setCardShowingBack(false);
    setLightboxOpen(false);
    setLightboxShowingBack(false);
  }, [sheet.id]);

  useDismissStackEntry(
    `id-card-lightbox-${lightboxId}`,
    960,
    hasDismissStack && lightboxOpen,
    () => setLightboxOpen(false),
  );

  useEffect(() => {
    if (!lightboxOpen || hasDismissStack) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setLightboxOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, hasDismissStack]);

  useEffect(() => {
    const el = heroTitleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draftName]);

  const pluginCore = getSheetPluginCore(snapshot.ruleSystem);
  const plugin = getSheetPlugin(snapshot.ruleSystem);
  const activeIsSecretMode = sheet.visibility === "gm_only";

  const normalized = useMemo(() => {
    const rawModules = activeIsSecretMode
      ? (sheet.secretOverlay?.secretModules ?? {})
      : sheet.modules;
    return pluginCore.normalizeModules(
      rawModules,
      sheet.kind,
      sheet.schemaVersion,
    );
  }, [sheet, activeIsSecretMode, pluginCore]);

  const canEditActive = canEditSheet(
    sheet,
    effectiveRole,
    userId,
    demo,
    readOnly,
  );
  const activeConflict = snapshot.conflictsBySheetId[sheet.id];
  const activeCoercion = snapshot.coercionWarningsBySheetId[sheet.id];

  const draftCore = useMemo(
    () => ({
      name: draftName,
      subtitle: draftSubtitle,
      threatTag: draftThreatTag,
      intro: draftIntro,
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
      sheet.kind,
      draftCain,
      draftCoc,
      draftDnd,
    ],
  );

  const coreDirty = useMemo(
    () => (canEditActive ? hasCoreDraftChanges(sheet, draftCore) : false),
    [canEditActive, sheet, draftCore],
  );

  const gmNotesDirty = draftGmNotes !== readGmNotes(sheet);

  const previewSheet = useMemo(
    () => (canEditActive && coreDirty ? buildPhysicalPreviewSheet(sheet, draftCore) : sheet),
    [canEditActive, coreDirty, sheet, draftCore],
  );

  const identity = getIdCardIdentity(previewSheet);
  const primaryNameLabel =
    sheet.kind === "pc" || sheet.kind === "npc" ? "姓名" : "名称";
  const subtitlePlaceholder =
    sheet.kind === "crew"
      ? "例如：调查小队"
      : sheet.kind === "danger"
        ? "例如：异常实体"
        : "例如：私家侦探 / 驱魔人";
  const savedCore = extractSavedCoreFields(sheet);
  const selectedDraftBlasphemy = useMemo(
    () => getCainBlasphemy(draftCain.blasphemy),
    [draftCain.blasphemy],
  );
  const cocDerived = useMemo(() => computeCocDerived(draftCoc), [draftCoc]);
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
    if (activeCardStyle === "cain-classic") {
      preloadAllCainBlasphemyArt(false);
    } else if (activeCardStyle === "cain-obsidian") {
      preloadAllCainBlasphemyArt(true);
    }
  }, [activeCardStyle]);

  async function handleSaveCore() {
    if (!canEditActive || savingCore) return;
    const trimmed = draftName.trim();
    if (!trimmed) {
      setLocalNotice("角色名称不能为空。");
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
        intro: draftIntro,
        subtitle: draftSubtitle.trim(),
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

  async function handleSaveGmNotes() {
    if (effectiveRole !== "gm" || readOnly || savingGmNotes) return;
    setSavingGmNotes(true);
    setLocalNotice("");
    try {
      const prevSecCore = sheet.secretOverlay?.secretCore ?? {};
      const prevSecModules = sheet.secretOverlay?.secretModules ?? {};
      await store.saveSecret(sheet.id, {
        secretPortraitPath: sheet.secretOverlay?.secretPortraitPath ?? null,
        secretCore: {
          ...prevSecCore,
          gmNotes: draftGmNotes,
        },
        secretModules: prevSecModules,
      });
      setLocalNotice("GM 机密备注已保存。");
    } catch {
      setLocalNotice("保存机密备注失败，请重试。");
    } finally {
      setSavingGmNotes(false);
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

  async function handlePatchModule(moduleKey: string, ops: ModulePatchOp[]) {
    try {
      await store.patchModule(sheet.id, moduleKey, ops);
    } catch {
      setLocalNotice("更新属性失败，请重试。");
    }
  }

  async function handleSaveSecretModules(
    secretModules: Record<string, unknown>,
  ) {
    if (effectiveRole !== "gm") return;
    try {
      await store.saveSecret(sheet.id, {
        secretPortraitPath: sheet.secretOverlay?.secretPortraitPath ?? null,
        secretCore: sheet.secretOverlay?.secretCore ?? {
          name: displayNameForSheet(sheet),
        },
        secretModules,
      });
    } catch {
      setLocalNotice("保存机密模块失败，请重试。");
    }
  }

  async function handleDelete() {
    await store.deleteSheet(sheet.id);
    onDeleted();
  }

  async function handleDownloadCard() {
    if (downloadingCard || !cardStageRef.current) return;
    setDownloadingCard(true);
    try {
      await downloadIdCardPng(cardStageRef.current, previewSheet);
    } catch {
      setLocalNotice("证件导出失败，请稍后重试。");
    } finally {
      setDownloadingCard(false);
    }
  }

  const titleText = canEditActive ? draftName : savedCore.name;
  const titleLen = titleText.trim().length;
  const heroSizeClass =
    titleLen > 16 ? "hero-compact" : titleLen > 8 ? "hero-medium" : "hero-large";
  const ownerName =
    sheet.kind === "pc" && sheet.ownerUserId
      ? members.find((m) => m.userId === sheet.ownerUserId)?.name ?? "已分配"
      : "";
  const hasCardStyleDetails =
    sheet.kind === "pc" && activeCardStyle !== "generic";
  const hasDrawerContent =
    hasCardStyleDetails ||
    (canEditActive && sheet.kind === "danger") ||
    (effectiveRole === "gm" && !readOnly);

  const summaryPills: Array<{ id: string; text: string }> = [
    {
      id: "style",
      text:
        sheet.kind === "pc"
          ? getPcCardStyleLabel(activeCardStyle)
          : `${identity.label}档案`,
    },
    ...(sheet.kind === "pc" &&
    (activeCardStyle === "cain-classic" || activeCardStyle === "cain-obsidian")
      ? [
          {
            id: "cain",
            text: `CAT ${draftCain.category} · ${selectedDraftBlasphemy.roman} ${selectedDraftBlasphemy.zh}`,
          },
        ]
      : []),
    ...(sheet.kind === "pc" &&
    (activeCardStyle === "coc-1920s" || activeCardStyle === "coc-modern")
      ? [
          {
            id: "coc",
            text: `${draftCoc.occupation || "调查员"} · HP ${cocDerived.hpCurrent}/${cocDerived.hpMax} · SAN ${cocDerived.sanCurrent}/${cocDerived.sanMax}`,
          },
        ]
      : []),
    ...(sheet.kind === "pc" &&
    (activeCardStyle === "dnd-parchment" || activeCardStyle === "dnd-obsidian")
      ? [
          {
            id: "dnd",
            text: `LV ${dndDerived.level} ${dndDerived.cls.zh} · AC ${dndDerived.ac}`,
          },
        ]
      : []),
    ...(sheet.kind === "danger" && (draftThreatTag || savedCore.threatTag)
      ? [
          {
            id: "threat",
            text: `标记 · ${canEditActive ? draftThreatTag : savedCore.threatTag}`,
          },
        ]
      : []),
    {
      id: "visibility",
      text: identity.privateCard ? "仅 GM 可见" : "公开档案",
    },
    ...(ownerName ? [{ id: "owner", text: `归属 · ${ownerName}` }] : []),
  ];

  return (
    <div
      className={`archive-sheet-detail phys-sheet-detail${menuParted ? " is-menu-parted" : ""}`}
      data-sheet-detail="true"
    >
      {(snapshot.error ||
        localNotice ||
        activeConflict ||
        (activeCoercion && activeCoercion.length > 0)) && (
        <div className="phys-detail-banners">
          {snapshot.error && (
            <div className="sheet-banner sheet-banner--error phys-notice-slip" role="alert">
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
            <div className="sheet-banner sheet-banner--info phys-notice-slip" role="status">
              <span>{localNotice}</span>
              <button
                type="button"
                className="sheet-banner-btn"
                onClick={() => setLocalNotice("")}
              >
                ×
              </button>
            </div>
          )}

          {activeConflict && (
            <div className="sheet-banner sheet-banner--warn phys-notice-slip" role="alert">
              <span>检测到其他成员先一步保存了更新，当前视图已刷新为最新版本。</span>
              <div className="sheet-banner-actions">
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
            </div>
          )}

          {activeCoercion && activeCoercion.length > 0 && (
            <div className="sheet-banner sheet-banner--warn phys-notice-slip" role="status">
              部分角色卡模块版本较新或格式异常，已切换为只读保护模式。
            </div>
          )}
        </div>
      )}

      <div className="archive-sheet-detail-grid phys-detail-layout phys-note-stage">
        <aside className="archive-sheet-detail-card-col phys-card-stage">
          <div className="phys-stage-meta" aria-hidden="true">
            <span className="phys-stage-side-pill">
              {cardShowingBack ? "背面 · REVERSE" : "正面 · FRONT"}
            </span>
            <span className="phys-stage-hint">拖拽 360° 旋转 · 双击归位</span>
            {coreDirty && (
              <span className="phys-card-preview-note" role="status">
                未保存预览
              </span>
            )}
          </div>

          <div className="phys-card-float-wrap">
            <IdCard3DViewer
              sheet={previewSheet}
              previewDraft={coreDirty}
              exportRef={cardStageRef}
              onSideChange={setCardShowingBack}
              onRequestFlipRef={flipCardRef}
              onRequestResetRef={resetCardRef}
            />
          </div>

          <div className="phys-stage-bar">
            <div className="phys-stage-bar-group">
              <button
                type="button"
                className="phys-stage-btn"
                onClick={() => flipCardRef.current?.()}
              >
                {cardShowingBack ? "翻回正面" : "翻至背面"}
              </button>
              <button
                type="button"
                className="phys-stage-btn"
                onClick={() => resetCardRef.current?.()}
              >
                归位
              </button>
              <button
                type="button"
                className="phys-stage-btn"
                onClick={() => {
                  setLightboxShowingBack(false);
                  setLightboxOpen(true);
                }}
              >
                全屏端详
              </button>
            </div>

            <div className="phys-stage-bar-group">
              {canEditActive && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="sheet-file-input"
                    onChange={(event) => void handlePortraitPick(event)}
                  />
                  <button
                    type="button"
                    className="sheet-portrait-upload-btn phys-stage-btn"
                    disabled={uploadingPortrait}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadingPortrait ? "上传中…" : "更换立绘"}
                  </button>
                </>
              )}
              <button
                type="button"
                className="sheet-portrait-upload-btn sheet-card-download-btn phys-stage-btn"
                disabled={downloadingCard}
                aria-label={`下载${previewSheet.name}证件图片`}
                onClick={() => void handleDownloadCard()}
              >
                {downloadingCard ? "导出中…" : "下载证件"}
              </button>
            </div>
          </div>
        </aside>

        <div className="phys-hero-zone">
          {canEditActive ? (
            <textarea
              ref={heroTitleRef}
              className={`phys-hero-title ${heroSizeClass}`}
              aria-label={primaryNameLabel}
              rows={1}
              maxLength={sheet.kind === "pc" ? 40 : 80}
              placeholder={`写下${primaryNameLabel}`}
              value={draftName}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
              onChange={(event) => {
                setDraftName(event.target.value.replace(/\n/g, ""));
                setJustSavedCore(false);
              }}
            />
          ) : (
            <h1 className={`phys-hero-title ${heroSizeClass}`}>{savedCore.name}</h1>
          )}
          <div className="phys-hero-sub-row">
            {canEditActive ? (
              <input
                type="text"
                className="phys-hero-subtitle-input"
                aria-label="身份"
                value={draftSubtitle}
                maxLength={40}
                placeholder={subtitlePlaceholder}
                onChange={(event) => {
                  setDraftSubtitle(event.target.value);
                  setJustSavedCore(false);
                }}
              />
            ) : (
              <span className="phys-hero-subtitle-text">
                {savedCore.subtitle || "身份未登记"}
              </span>
            )}
            <span className="phys-hero-serial" title={sheet.id}>
              XID // {identity.serial}
            </span>
          </div>
        </div>

        <div className="archive-sheet-detail-form-col phys-dossier-col">
          <article className="phys-dossier-paper">
            <section className="phys-intro-wrap" aria-label="角色简介">
              {canEditActive ? (
                <textarea
                  className="phys-intro-textarea"
                  aria-label="简介"
                  rows={3}
                  value={draftIntro}
                  maxLength={800}
                  placeholder="写下背景、外貌特征或档案备注（同步印于证件背面）…"
                  onChange={(event) => {
                    setDraftIntro(event.target.value);
                    setJustSavedCore(false);
                  }}
                />
              ) : (
                <p className="phys-intro-readonly">
                  {savedCore.intro || "暂无简介。"}
                </p>
              )}
            </section>

            <section className="sheet-module-section phys-module-section">
              <div className="sheet-section-head phys-section-head">
                <span>属性与掷骰</span>
              </div>
              {plugin &&
                (() => {
                  const PluginView =
                    plugin.FullView as ComponentType<SheetPluginViewProps>;
                  return (
                    <PluginView
                      key={sheet.id}
                      sheet={sheet}
                      normalized={normalized}
                      canEdit={canEditActive}
                      isSecretMode={activeIsSecretMode}
                      onPatchModule={handlePatchModule}
                      onSaveSecretModules={handleSaveSecretModules}
                      onRoll={onRoll}
                    />
                  );
                })()}
            </section>

            <div className="note-pills-row phys-pills-row">
              {summaryPills.map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  className="about-pill"
                  onClick={() => {
                    if (hasDrawerContent) setShowDrawer(true);
                  }}
                >
                  {pill.text}
                </button>
              ))}
            </div>

            <nav className="note-links-row phys-links-row" aria-label="证件操作">
              {hasDrawerContent && (
                <button
                  type="button"
                  className="about-link"
                  aria-expanded={showDrawer}
                  onClick={() => setShowDrawer((v) => !v)}
                >
                  {showDrawer ? "收起属性" : "卡面与属性"}
                </button>
              )}
              {canEditActive && (
                <button
                  type="button"
                  className={`about-link about-link-primary phys-stamp-save-btn${coreDirty ? " is-dirty" : ""}`}
                  disabled={savingCore}
                  onClick={() => void handleSaveCore()}
                >
                  {savingCore
                    ? "保存中…"
                    : justSavedCore && !coreDirty
                      ? "已保存"
                      : "保存"}
                </button>
              )}
            </nav>

            {showDrawer && hasDrawerContent && (
              <div className="about-drawer phys-tools-drawer">
                <section className="sheet-core-section phys-core-section">
                  {canEditActive ? (
                    <div className="sheet-core-form phys-core-form">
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
                  {sheet.kind === "pc" && activeCardStyle !== "generic" && (
                    <div
                      className="phys-card-style-block"
                      data-cain-style-section="true"
                    >
                      <div className="sheet-section-head phys-section-head phys-template-head">
                        <span>{getPcCardStyleLabel(activeCardStyle)}</span>
                      </div>

                      {(activeCardStyle === "cain-classic" ||
                        activeCardStyle === "cain-obsidian") && (
                        <div
                          className="phys-cain-fields"
                          style={
                            {
                              "--cain-form-print":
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
                                  const active =
                                    draftCain.category === category;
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
                                const active =
                                  item.id === selectedDraftBlasphemy.id;
                                const obsidianMode =
                                  draftCain.variant === "obsidian";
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
                                      preloadCainBlasphemyArt(
                                        item.id,
                                        obsidianMode,
                                      );
                                    }}
                                    onFocus={() => {
                                      preloadCainBlasphemyArt(
                                        item.id,
                                        obsidianMode,
                                      );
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

                      {(activeCardStyle === "coc-1920s" ||
                        activeCardStyle === "coc-modern") && (
                        <div
                          className="phys-trpg-fields"
                          data-coc-editor="true"
                          style={
                            {
                              "--trpg-form-accent":
                                draftCoc.era === "modern"
                                  ? "#234a73"
                                  : "#6e4b26",
                            } as CSSProperties
                          }
                        >
                          <div className="phys-trpg-head-bar">
                            <span>调查员预设</span>
                            <div className="phys-trpg-presets">
                              {COC_PRESETS.map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  className="phys-trpg-chip-btn"
                                  onClick={() => {
                                    setDraftCoc((prev) => ({
                                      enabled: true,
                                      ...preset.draft,
                                      era: prev.era,
                                      stats: { ...preset.draft.stats },
                                      stamps: { ...preset.draft.stamps },
                                    }));
                                    setJustSavedCore(false);
                                  }}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="phys-trpg-grid-4">
                            <label className="sheet-field phys-ruled-field">
                              <span>职业</span>
                              <input
                                type="text"
                                value={draftCoc.occupation}
                                maxLength={COC_TEXT_MAX_LENGTH}
                                placeholder="如 考古学家 · ARCHAEOLOGIST"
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
                              <span>性别</span>
                              <input
                                type="text"
                                value={draftCoc.genderOrPronoun}
                                maxLength={COC_SHORT_TEXT_MAX_LENGTH}
                                placeholder="男 / MALE"
                                onChange={(event) => {
                                  const nextValue = event.target.value;
                                  setDraftCoc((prev) => ({
                                    ...prev,
                                    genderOrPronoun: nextValue,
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
                                placeholder="阿卡姆 · ARKHAM, MA"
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

                          <div className="phys-trpg-stats-6">
                            <label className="phys-trpg-num-field">
                              <span>年龄</span>
                              <input
                                type="number"
                                min={15}
                                max={99}
                                value={draftCoc.age}
                                onChange={(event) => {
                                  const nextAge = parseIntOrFallback(
                                    event.target.value,
                                    draftCoc.age,
                                  );
                                  setDraftCoc((prev) => ({
                                    ...prev,
                                    age: nextAge,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>HP /{cocDerived.hpMax}</span>
                              <input
                                type="number"
                                min={0}
                                max={cocDerived.hpMax}
                                value={draftCoc.hpCurrent}
                                onChange={(event) => {
                                  const nextHp = parseIntOrFallback(
                                    event.target.value,
                                    draftCoc.hpCurrent,
                                  );
                                  setDraftCoc((prev) => ({
                                    ...prev,
                                    hpCurrent: nextHp,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>SAN /{cocDerived.sanMax}</span>
                              <input
                                type="number"
                                min={0}
                                max={cocDerived.sanMax}
                                value={draftCoc.sanCurrent}
                                onChange={(event) => {
                                  const nextSan = parseIntOrFallback(
                                    event.target.value,
                                    draftCoc.sanCurrent,
                                  );
                                  setDraftCoc((prev) => ({
                                    ...prev,
                                    sanCurrent: nextSan,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>MP /{cocDerived.mpMax}</span>
                              <input
                                type="number"
                                min={0}
                                max={cocDerived.mpMax}
                                value={draftCoc.mpCurrent}
                                onChange={(event) => {
                                  const nextMp = parseIntOrFallback(
                                    event.target.value,
                                    draftCoc.mpCurrent,
                                  );
                                  setDraftCoc((prev) => ({
                                    ...prev,
                                    mpCurrent: nextMp,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>幸运</span>
                              <input
                                type="number"
                                min={0}
                                max={99}
                                value={draftCoc.luck}
                                onChange={(event) => {
                                  const nextLuck = parseIntOrFallback(
                                    event.target.value,
                                    draftCoc.luck,
                                  );
                                  setDraftCoc((prev) => ({
                                    ...prev,
                                    luck: nextLuck,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>神话</span>
                              <input
                                type="number"
                                min={0}
                                max={99}
                                value={draftCoc.mythos}
                                onChange={(event) => {
                                  const nextMythos = parseIntOrFallback(
                                    event.target.value,
                                    draftCoc.mythos,
                                  );
                                  setDraftCoc((prev) => ({
                                    ...prev,
                                    mythos: nextMythos,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                          </div>

                          <div className="phys-trpg-stats-8">
                            {COC_CHARACTERISTICS.map((charSpec) => (
                              <label
                                key={charSpec.key}
                                className="phys-trpg-num-field"
                              >
                                <span>
                                  {charSpec.label} {charSpec.zh}
                                </span>
                                <input
                                  type="number"
                                  min={5}
                                  max={99}
                                  value={draftCoc.stats[charSpec.key]}
                                  onChange={(event) => {
                                    const nextStat = parseIntOrFallback(
                                      event.target.value,
                                      draftCoc.stats[charSpec.key],
                                    );
                                    setDraftCoc((prev) => ({
                                      ...prev,
                                      stats: {
                                        ...prev.stats,
                                        [charSpec.key]: nextStat,
                                      },
                                    }));
                                    setJustSavedCore(false);
                                  }}
                                />
                              </label>
                            ))}
                          </div>

                          <div className="phys-trpg-head-bar">
                            <span>状态印章</span>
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

                          <p className="phys-trpg-derived-note">
                            HP {cocDerived.hpCurrent}/{cocDerived.hpMax}（重伤
                            ≥{cocDerived.majorWoundThreshold}）· SAN{" "}
                            {cocDerived.sanCurrent}/{cocDerived.sanMax}
                            （单日疯狂 ≥{cocDerived.dailyInsaneThreshold}）· MP{" "}
                            {cocDerived.mpCurrent}/{cocDerived.mpMax} · MOV{" "}
                            {cocDerived.mov} · BLD {cocDerived.build} · DB{" "}
                            {cocDerived.db} · 闪避 {cocDerived.dodge}
                          </p>
                        </div>
                      )}

                      {(activeCardStyle === "dnd-parchment" ||
                        activeCardStyle === "dnd-obsidian") && (
                        <div
                          className="phys-trpg-fields"
                          data-dnd-editor="true"
                          style={
                            {
                              "--trpg-form-accent": dndDerived.cls.print,
                            } as CSSProperties
                          }
                        >
                          <div className="phys-trpg-head-bar">
                            <span>职业</span>
                            <span>
                              {dndDerived.cls.zh} · {dndDerived.cls.en}（
                              {dndDerived.cls.subclassZh} · d
                              {dndDerived.cls.hitDie}）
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
                                  title={`${cls.zh} ${cls.en} · ${cls.subclassZh}`}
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
                                  <span className="phys-dnd-class-zh">
                                    {cls.zh}
                                  </span>
                                  <span className="phys-dnd-class-en">
                                    {cls.en}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="phys-trpg-grid-3">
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
                                    {sp.zh} · {sp.en}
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
                                    {bg.zh} · {bg.featZh}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>

                          <div className="phys-trpg-stats-6">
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
                              <span>阵营</span>
                              <select
                                aria-label="D&D 阵营"
                                value={draftDnd.alignment}
                                onChange={(event) => {
                                  const nextAlign = event.target.value;
                                  setDraftDnd((prev) => ({
                                    ...prev,
                                    alignment: nextAlign,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              >
                                {DND_ALIGNMENTS.map((align) => (
                                  <option key={align} value={align}>
                                    {align}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>HP /{dndDerived.hpMax}</span>
                              <input
                                type="number"
                                min={0}
                                max={dndDerived.hpMax}
                                value={draftDnd.hpCurrent}
                                onChange={(event) => {
                                  const nextHp = parseIntOrFallback(
                                    event.target.value,
                                    draftDnd.hpCurrent,
                                  );
                                  setDraftDnd((prev) => ({
                                    ...prev,
                                    hpCurrent: nextHp,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>豁免成功</span>
                              <input
                                type="number"
                                min={0}
                                max={3}
                                value={draftDnd.deathPass}
                                onChange={(event) => {
                                  const nextPass = parseIntOrFallback(
                                    event.target.value,
                                    draftDnd.deathPass,
                                  );
                                  setDraftDnd((prev) => ({
                                    ...prev,
                                    deathPass: nextPass,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>豁免失败</span>
                              <input
                                type="number"
                                min={0}
                                max={3}
                                value={draftDnd.deathFail}
                                onChange={(event) => {
                                  const nextFail = parseIntOrFallback(
                                    event.target.value,
                                    draftDnd.deathFail,
                                  );
                                  setDraftDnd((prev) => ({
                                    ...prev,
                                    deathFail: nextFail,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              />
                            </label>
                            <label className="phys-trpg-num-field">
                              <span>察觉熟练</span>
                              <select
                                aria-label="察觉熟练度"
                                value={draftDnd.perceptionProf}
                                onChange={(event) => {
                                  const nextProf = Number(event.target.value) as
                                    | 0
                                    | 1
                                    | 2;
                                  setDraftDnd((prev) => ({
                                    ...prev,
                                    perceptionProf: nextProf,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              >
                                <option value={0}>无</option>
                                <option value={1}>熟练</option>
                                <option value={2}>专精</option>
                              </select>
                            </label>
                          </div>

                          <div className="phys-trpg-stats-6">
                            {DND_ABILITIES.map((abilitySpec) => (
                              <label
                                key={abilitySpec.key}
                                className="phys-trpg-num-field"
                              >
                                <span>
                                  {abilitySpec.label}{" "}
                                  {formatSignedMod(
                                    dndDerived.mods[abilitySpec.key],
                                  )}
                                </span>
                                <input
                                  type="number"
                                  min={3}
                                  max={20}
                                  value={draftDnd.stats[abilitySpec.key]}
                                  onChange={(event) => {
                                    const nextScore = parseIntOrFallback(
                                      event.target.value,
                                      draftDnd.stats[abilitySpec.key],
                                    );
                                    setDraftDnd((prev) => ({
                                      ...prev,
                                      stats: {
                                        ...prev.stats,
                                        [abilitySpec.key]: nextScore,
                                      },
                                    }));
                                    setJustSavedCore(false);
                                  }}
                                />
                              </label>
                            ))}
                          </div>

                          <div className="phys-trpg-head-bar">
                            <span>战术状态</span>
                            <div className="phys-trpg-presets">
                              <button
                                type="button"
                                className="phys-trpg-chip-btn"
                                aria-pressed={draftDnd.hasShield}
                                onClick={() => {
                                  setDraftDnd((prev) => ({
                                    ...prev,
                                    hasShield: !prev.hasShield,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              >
                                持盾 (+2 AC)
                              </button>
                              <button
                                type="button"
                                className="phys-trpg-chip-btn"
                                aria-pressed={draftDnd.heroicInspiration}
                                onClick={() => {
                                  setDraftDnd((prev) => ({
                                    ...prev,
                                    heroicInspiration: !prev.heroicInspiration,
                                  }));
                                  setJustSavedCore(false);
                                }}
                              >
                                英勇激励
                              </button>
                            </div>
                          </div>

                          <div className="phys-trpg-head-bar">
                            <span>武器精通（≤4）</span>
                            <div
                              className="phys-trpg-presets"
                              role="group"
                              aria-label="D&D 2024 武器精通"
                            >
                              {DND_WEAPON_MASTERIES.map((mastery) => {
                                const active = draftDnd.masteries.includes(
                                  mastery.id,
                                );
                                return (
                                  <button
                                    key={mastery.id}
                                    type="button"
                                    className="phys-trpg-chip-btn"
                                    aria-pressed={active}
                                    onClick={() => {
                                      setDraftDnd((prev) => {
                                        if (
                                          prev.masteries.includes(mastery.id)
                                        ) {
                                          return {
                                            ...prev,
                                            masteries: prev.masteries.filter(
                                              (entry) => entry !== mastery.id,
                                            ),
                                          };
                                        }
                                        if (prev.masteries.length >= 4) {
                                          return prev;
                                        }
                                        return {
                                          ...prev,
                                          masteries: [
                                            ...prev.masteries,
                                            mastery.id,
                                          ],
                                        };
                                      });
                                      setJustSavedCore(false);
                                    }}
                                  >
                                    {mastery.id} {mastery.zh}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <p className="phys-trpg-derived-note">
                            PB +{dndDerived.pb} · AC {dndDerived.ac}（
                            {dndDerived.cls.armorNote}）· HP{" "}
                            {dndDerived.hpCurrent}/{dndDerived.hpMax} · 先攻{" "}
                            {formatSignedMod(dndDerived.init)} · 速度{" "}
                            {dndDerived.speed}ft · 被动察觉{" "}
                            {dndDerived.passivePerception}
                            {dndDerived.spellDc !== null &&
                            dndDerived.spellAtk !== null
                              ? ` · 法术 DC ${dndDerived.spellDc} / 攻击 ${formatSignedMod(dndDerived.spellAtk)}`
                              : ""}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="sheet-core-readonly phys-core-readonly">
                  {identity.cainCard && (
                    <div
                      className={`phys-cain-readonly-band${
                        identity.cainCard.variant === "obsidian"
                          ? " phys-cain-readonly-band--obsidian"
                          : ""
                      }`}
                    >
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">模板</span>
                        <strong className="phys-readonly-val">
                          {identity.cainCard.variant === "obsidian"
                            ? `CAIN 黑卡 · CAT ${identity.cainCard.category} ${getCainCategoryTitle(identity.cainCard.category)}`
                            : `CAIN 白卡 · CAT ${identity.cainCard.category} ${getCainCategoryTitle(identity.cainCard.category)}`}
                        </strong>
                      </div>
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">
                          主显亵渎
                        </span>
                        <span className="phys-readonly-val">
                          {identity.cainCard.blasphemy.roman}{" "}
                          {identity.cainCard.blasphemy.zh}{" "}
                          {identity.cainCard.blasphemy.en}
                        </span>
                      </div>
                    </div>
                  )}
                  {identity.cocCard && (
                    <div className="phys-trpg-readonly-band">
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">模板</span>
                        <strong className="phys-readonly-val">
                          {identity.cocCard.era === "modern"
                            ? "CoC 7e · 现代局证"
                            : "CoC 7e · 1920s 铜版"}
                        </strong>
                      </div>
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">职业</span>
                        <span className="phys-readonly-val">
                          {identity.cocCard.occupation || "调查员"}
                        </span>
                      </div>
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">核心状态</span>
                        <span className="phys-readonly-val">
                          HP {identity.cocCard.derived.hpCurrent}/
                          {identity.cocCard.derived.hpMax} · SAN{" "}
                          {identity.cocCard.derived.sanCurrent}/
                          {identity.cocCard.derived.sanMax} · LUCK{" "}
                          {identity.cocCard.luck}
                        </span>
                      </div>
                    </div>
                  )}
                  {identity.dndCard && (
                    <div className="phys-trpg-readonly-band">
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">模板</span>
                        <strong className="phys-readonly-val">
                          {identity.dndCard.variant === "obsidian"
                            ? "D&D 2024 · 黑金烫印"
                            : "D&D 2024 · 经典羊皮纸"}
                        </strong>
                      </div>
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">职业与种族</span>
                        <span className="phys-readonly-val">
                          LV {identity.dndCard.derived.level}{" "}
                          {identity.dndCard.derived.species.zh} ·{" "}
                          {identity.dndCard.derived.cls.zh}
                        </span>
                      </div>
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">战斗面板</span>
                        <span className="phys-readonly-val">
                          AC {identity.dndCard.derived.ac} · HP{" "}
                          {identity.dndCard.derived.hpCurrent}/
                          {identity.dndCard.derived.hpMax} · PB +
                          {identity.dndCard.derived.pb}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

                {effectiveRole === "gm" && !readOnly && (
                  <div className="phys-desk-controls">
                    <section className="sheet-gm-controls phys-gm-desk-controls">
                      {(sheet.kind === "npc" || sheet.kind === "danger") && (
                        <div className="sheet-gm-row phys-desk-row">
                          <button
                            type="button"
                            className="sheet-secondary-btn phys-desk-btn"
                            onClick={() =>
                              void store.revealSheet(
                                sheet.id,
                                sheet.visibility === "gm_only"
                                  ? "revealed"
                                  : "gm_only",
                              )
                            }
                          >
                            {sheet.visibility === "gm_only"
                              ? "公开给全队"
                              : "收回为 GM 机密"}
                          </button>
                          <button
                            type="button"
                            className="sheet-danger-btn phys-desk-btn phys-desk-btn--danger"
                            onClick={() => void handleDelete()}
                          >
                            删除档案
                          </button>
                        </div>
                      )}
                      {sheet.kind === "pc" && (
                        <div className="sheet-gm-row phys-desk-row phys-desk-row--owner">
                          <label className="sheet-owner-select phys-desk-select">
                            <span>归属玩家</span>
                            <select
                              value={sheet.ownerUserId ?? ""}
                              onChange={(event) =>
                                void store.assignOwner(
                                  sheet.id,
                                  event.target.value || null,
                                )
                              }
                            >
                              <option value="">未分配</option>
                              {members.map((member) => (
                                <option key={member.userId} value={member.userId}>
                                  {member.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          {!sheet.ownerUserId && (
                            <button
                              type="button"
                              className="sheet-danger-btn phys-desk-btn phys-desk-btn--danger"
                              onClick={() => void handleDelete()}
                            >
                              删除
                            </button>
                          )}
                        </div>
                      )}
                    </section>

                    {sheet.kind !== "crew" && (
                      <section
                        className="sheet-gm-secret-section phys-gm-sealed-slip"
                        aria-label="GM 机密备注附页"
                      >
                        <div className="sheet-section-head phys-sealed-head">
                          <span className="phys-sealed-title">
                            GM 机密备注
                            {gmNotesDirty && (
                              <span className="sheet-secret-pill phys-sealed-pill">
                                未保存
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            className={`sheet-secondary-btn phys-sealed-save-btn ${gmNotesDirty ? "is-dirty" : ""}`}
                            disabled={savingGmNotes}
                            onClick={() => void handleSaveGmNotes()}
                          >
                            {savingGmNotes ? "保存中…" : "保存"}
                          </button>
                        </div>
                        <textarea
                          aria-label="GM 机密备注"
                          rows={2}
                          value={draftGmNotes}
                          maxLength={800}
                          placeholder="暗线弱点、幕后动机或未公开提示（玩家不可见）…"
                          onChange={(event) => setDraftGmNotes(event.target.value)}
                        />
                      </section>
                    )}
                  </div>
                )}
              </div>
            )}
          </article>
        </div>
      </div>

      {lightboxOpen && (
        <div
          className="id3d-lightbox-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`${previewSheet.name} 3D 证件全屏端详`}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setLightboxOpen(false);
          }}
        >
          <div className="id3d-lightbox-stage">
            <IdCard3DViewer
              sheet={previewSheet}
              previewDraft={coreDirty}
              large
              onSideChange={setLightboxShowingBack}
              onRequestFlipRef={lightboxFlipRef}
              onRequestResetRef={lightboxResetRef}
            />
            <div className="id3d-lightbox-bar">
              <span className="id3d-lightbox-side">
                {lightboxShowingBack ? "背面 · REVERSE" : "正面 · FRONT"}
              </span>
              <button
                type="button"
                className="id3d-lightbox-btn"
                onClick={() => lightboxFlipRef.current?.()}
              >
                {lightboxShowingBack ? "翻回正面" : "翻至背面"}
              </button>
              <button
                type="button"
                className="id3d-lightbox-btn"
                onClick={() => lightboxResetRef.current?.()}
              >
                归位
              </button>
              <button
                type="button"
                className="id3d-lightbox-btn"
                disabled={downloadingCard}
                onClick={() => void handleDownloadCard()}
              >
                {downloadingCard ? "导出中…" : "下载证件"}
              </button>
              <button
                type="button"
                className="id3d-lightbox-btn id3d-lightbox-close"
                onClick={() => setLightboxOpen(false)}
              >
                关闭 (Esc)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
