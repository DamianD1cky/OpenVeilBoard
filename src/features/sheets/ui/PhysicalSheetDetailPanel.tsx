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
  CAIN_AGENDA_MAX_LENGTH,
  CAIN_AGENDA_SUGGESTIONS,
  CAIN_BLASPHEMIES,
  CAIN_CATEGORIES,
  CAIN_LATIN_NAME_MAX_LENGTH,
  extractSavedCainIdCard,
  getCainBlasphemy,
  mergeCainIdCardIntoCoreData,
  type CainCategory,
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
  SheetKind,
  SheetRole,
} from "../domain/types";
import "../plugins/genericPlugin";
import type { SheetMemberOption } from "./SheetDetailPanel";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import { PhysicalPvcIdCard } from "./PhysicalPvcIdCard";
import { DND_2024_ASSETS } from "./trpgCardAssets";
import "./physicalSheets.css";

const DOSSIER_FORM_TITLES: Record<SheetKind, { title: string; subtitle: string }> = {
  pc: { title: "角色登记单", subtitle: "INVESTIGATOR PERSONNEL FORM" },
  crew: { title: "团队登记单", subtitle: "SHARED UNIT DOSSIER" },
  npc: { title: "人物登记单", subtitle: "SUBJECT RECORD SHEET" },
  danger: { title: "风险登记单", subtitle: "HAZARD CLASSIFICATION FORM" },
};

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

type ActiveCardStyleKey =
  | "generic"
  | "cain-classic"
  | "cain-obsidian"
  | "coc-1920s"
  | "coc-modern"
  | "dnd-parchment"
  | "dnd-obsidian";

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
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const agendaListId = useId();
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [savingCore, setSavingCore] = useState(false);
  const [justSavedCore, setJustSavedCore] = useState(false);
  const [savingGmNotes, setSavingGmNotes] = useState(false);
  const [localNotice, setLocalNotice] = useState("");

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
  const formHeading = DOSSIER_FORM_TITLES[sheet.kind];
  const savedCore = extractSavedCoreFields(sheet);
  const selectedDraftBlasphemy = useMemo(
    () => getCainBlasphemy(draftCain.blasphemy),
    [draftCain.blasphemy],
  );
  const cocDerived = useMemo(() => computeCocDerived(draftCoc), [draftCoc]);
  const dndDerived = useMemo(() => computeDndDerived(draftDnd), [draftDnd]);

  const activeCardStyle: ActiveCardStyleKey = draftCain.enabled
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

  function selectCardStyle(nextStyle: ActiveCardStyleKey) {
    setDraftCain((prev) => {
      if (nextStyle === "cain-classic") {
        return { ...prev, enabled: true, variant: "classic" };
      }
      if (nextStyle === "cain-obsidian") {
        return { ...prev, enabled: true, variant: "obsidian" };
      }
      return prev.enabled ? { ...prev, enabled: false } : prev;
    });
    setDraftCoc((prev) => {
      if (nextStyle === "coc-1920s") {
        return { ...prev, enabled: true, era: "1920s" };
      }
      if (nextStyle === "coc-modern") {
        return { ...prev, enabled: true, era: "modern" };
      }
      return prev.enabled ? { ...prev, enabled: false } : prev;
    });
    setDraftDnd((prev) => {
      if (nextStyle === "dnd-parchment") {
        return { ...prev, enabled: true, variant: "parchment" };
      }
      if (nextStyle === "dnd-obsidian") {
        return { ...prev, enabled: true, variant: "obsidian" };
      }
      return prev.enabled ? { ...prev, enabled: false } : prev;
    });
    setJustSavedCore(false);
  }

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

  const coreStatusText = !canEditActive
    ? "只读档案"
    : savingCore
      ? "正在归档…"
      : coreDirty
        ? "草稿 · 仅本机预览"
        : justSavedCore
          ? "已盖章保存"
          : "已归档同步";

  const coreStatusTone = !canEditActive
    ? "readonly"
    : coreDirty
      ? "draft"
      : "saved";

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

      <div className="archive-sheet-detail-grid phys-detail-layout">
        <aside className="archive-sheet-detail-card-col phys-card-stage">
          <div className="phys-card-float-wrap">
            <PhysicalPvcIdCard
              sheet={previewSheet}
              interactive
              previewDraft={coreDirty}
              detailTrigger
            />
            {coreDirty && (
              <p className="phys-card-preview-note" role="status">
                实时草稿预览 · 保存前仅本机可见
              </p>
            )}
          </div>

          {(canEditActive || (effectiveRole === "gm" && !readOnly)) && (
            <div className="phys-desk-controls">
              {canEditActive && (
                <div className="sheet-id-actions phys-id-actions">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="sheet-file-input"
                    onChange={(event) => void handlePortraitPick(event)}
                  />
                  <button
                    type="button"
                    className="sheet-portrait-upload-btn phys-desk-btn"
                    disabled={uploadingPortrait}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadingPortrait ? "上传中…" : "更换立绘"}
                  </button>
                </div>
              )}

              {effectiveRole === "gm" && !readOnly && (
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
              )}
            </div>
          )}
        </aside>

        <div className="archive-sheet-detail-form-col phys-dossier-col">
          <article className="phys-dossier-paper">
            <svg
              className="phys-paperclip"
              viewBox="0 0 34 74"
              fill="none"
              aria-hidden="true"
            >
              <path
                className="phys-paperclip-shadow"
                d="M11 19V54C11 61.5 16.5 66 22 66C27.5 66 31 61.2 31 54.5V16.5C31 8.5 25.2 3.5 18 3.5C10.8 3.5 5 8.8 5 17V50.5C5 55.2 8.2 58.2 12.2 58.2C16.2 58.2 19.2 55 19.2 50.2V21.5"
                strokeWidth="3.6"
                strokeLinecap="round"
              />
              <path
                className="phys-paperclip-wire"
                d="M10 18V53C10 60.5 15.5 65 21 65C26.5 65 30 60.2 30 53.5V15.5C30 7.5 24.2 2.5 17 2.5C9.8 2.5 4 7.8 4 16V49.5C4 54.2 7.2 57.2 11.2 57.2C15.2 57.2 18.2 54 18.2 49.2V20.5"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                className="phys-paperclip-highlight"
                d="M10 18V53C10 60.5 15.5 65 21 65C26.5 65 30 60.2 30 53.5V15.5C30 7.5 24.2 2.5 17 2.5C9.8 2.5 4 7.8 4 16V49.5C4 54.2 7.2 57.2 11.2 57.2C15.2 57.2 18.2 54 18.2 49.2V20.5"
                strokeWidth="1"
                strokeLinecap="round"
              />
            </svg>

            <header className="phys-dossier-head">
              <div className="phys-dossier-title-group">
                <h2>{formHeading.title}</h2>
                <span className="phys-dossier-sub">{formHeading.subtitle}</span>
              </div>
              <div className="phys-dossier-meta">
                <span className="phys-dossier-serial">
                  XID-<b>{identity.serial}</b>
                </span>
                <span className="phys-dossier-badges">
                  <span className="phys-dossier-code">{identity.code}</span>
                  <span
                    className={`phys-dossier-vis ${activeIsSecretMode ? "is-secret" : ""}`}
                  >
                    {activeIsSecretMode ? "仅 GM" : "公开"}
                  </span>
                  <span
                    className={`phys-draft-status phys-draft-status--${coreStatusTone}`}
                    data-draft-state={coreStatusTone}
                  >
                    {coreStatusText}
                  </span>
                </span>
              </div>
            </header>

            <section className="sheet-core-section phys-core-section">
              {canEditActive ? (
                <div className="sheet-core-form phys-core-form">
                  <div className="sheet-core-row phys-ruled-row">
                    <label className="sheet-field phys-ruled-field">
                      <span>名称</span>
                      <input
                        type="text"
                        value={draftName}
                        maxLength={sheet.kind === "pc" ? 40 : 80}
                        onChange={(event) => {
                          setDraftName(event.target.value);
                          setJustSavedCore(false);
                        }}
                      />
                    </label>
                    <label className="sheet-field phys-ruled-field">
                      <span>头衔 / 定位</span>
                      <input
                        type="text"
                        value={draftSubtitle}
                        maxLength={40}
                        placeholder="例如：私家侦探"
                        onChange={(event) => {
                          setDraftSubtitle(event.target.value);
                          setJustSavedCore(false);
                        }}
                      />
                    </label>
                  </div>
                  {sheet.kind === "danger" && (
                    <label className="sheet-field phys-ruled-field phys-ruled-field--danger">
                      <span>威胁标签</span>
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
                  <label className="sheet-field phys-ruled-field phys-ruled-field--memo">
                    <span>档案介绍</span>
                    <textarea
                      aria-label="档案介绍"
                      rows={3}
                      value={draftIntro}
                      maxLength={800}
                      placeholder="角色背景、外貌特征或团队共用记录…"
                      onChange={(event) => {
                        setDraftIntro(event.target.value);
                        setJustSavedCore(false);
                      }}
                    />
                  </label>
                  {sheet.kind === "pc" && (
                    <div
                      className="phys-card-style-block"
                      data-cain-style-section="true"
                    >
                      <div className="phys-card-style-head">
                        <span>证件卡样</span>
                        <div
                          className="phys-style-seg phys-style-seg--multi"
                          role="group"
                          aria-label="选择角色证件卡样"
                        >
                          {(
                            [
                              ["generic", "通用"],
                              ["cain-classic", "CAIN 白卡"],
                              ["cain-obsidian", "CAIN 黑卡"],
                              ["coc-1920s", "CoC 1920s"],
                              ["coc-modern", "CoC 现代"],
                              ["dnd-parchment", "D&D 经典"],
                              ["dnd-obsidian", "D&D 黑金"],
                            ] as const
                          ).map(([styleKey, label]) => (
                            <button
                              key={styleKey}
                              type="button"
                              className={`phys-style-seg-btn ${activeCardStyle === styleKey ? "is-active" : ""}`}
                              aria-pressed={activeCardStyle === styleKey}
                              onClick={() => selectCardStyle(styleKey)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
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
                          {draftCain.variant === "obsidian" ? (
                            <p className="phys-cain-obsidian-hint">
                              黑卡卡面仅印制姓名、XID 编号与亵渎原画（局部 UV）；原有英文名、CAT 与议程仍会保留，切回白卡即可继续显示。
                            </p>
                          ) : (
                            <div className="phys-cain-meta-row">
                              <label className="sheet-field phys-ruled-field">
                                <span>英文名（可选）</span>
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
                              <label className="sheet-field phys-ruled-field">
                                <span>CAT 等级</span>
                                <select
                                  aria-label="CAT 等级"
                                  value={draftCain.category}
                                  onChange={(event) => {
                                    const nextCategory = event.target
                                      .value as CainCategory;
                                    setDraftCain((prev) => ({
                                      ...prev,
                                      category: nextCategory,
                                    }));
                                    setJustSavedCore(false);
                                  }}
                                >
                                  {CAIN_CATEGORIES.map((category) => (
                                    <option key={category} value={category}>
                                      CAT {category}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="sheet-field phys-ruled-field">
                                <span>议程 AGND</span>
                                <input
                                  type="text"
                                  list={agendaListId}
                                  value={draftCain.agenda}
                                  maxLength={CAIN_AGENDA_MAX_LENGTH}
                                  placeholder="如 Temperance / 节制"
                                  onChange={(event) => {
                                    const nextAgenda = event.target.value;
                                    setDraftCain((prev) => ({
                                      ...prev,
                                      agenda: nextAgenda,
                                    }));
                                    setJustSavedCore(false);
                                  }}
                                />
                                <datalist id={agendaListId}>
                                  {CAIN_AGENDA_SUGGESTIONS.map((item) => (
                                    <option key={item} value={item} />
                                  ))}
                                </datalist>
                              </label>
                            </div>
                          )}

                          <div className="phys-cain-blsph-picker">
                            <div className="phys-cain-blsph-head">
                              <span>主显亵渎 BLSPH（用于证件展示）</span>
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
                                    title={`${item.roman} ${item.zh} ${item.en} (${item.page})`}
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
                                      src={CAIN_OBSIDIAN_ASSETS[item.id].art}
                                      alt=""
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
                            <p className="phys-cain-blsph-note">
                              {selectedDraftBlasphemy.ability}（
                              {selectedDraftBlasphemy.source} p.
                              {selectedDraftBlasphemy.page}
                              ）· 多系成长角色仅挑选一枚主显于证件，不影响实际规则。
                            </p>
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
                            <span>调查员预设 · CoC 7e</span>
                            <div className="phys-trpg-presets">
                              {COC_PRESETS.map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  className="phys-trpg-chip-btn"
                                  onClick={() => {
                                    setDraftCoc({
                                      enabled: true,
                                      ...preset.draft,
                                      stats: { ...preset.draft.stats },
                                      stamps: { ...preset.draft.stamps },
                                    });
                                    setJustSavedCore(false);
                                  }}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="phys-trpg-grid-2">
                            <label className="sheet-field phys-ruled-field">
                              <span>职业 OCCUPATION</span>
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
                              <span>英文名 LATIN NAME</span>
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
                          </div>

                          <div className="phys-trpg-grid-2">
                            <label className="sheet-field phys-ruled-field">
                              <span>性别 / 代词</span>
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
                              <span>居住地 RESIDENCE</span>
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
                              <span>年龄 AGE</span>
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
                              <span>幸运 LUCK</span>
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
                              <span>神话 CM</span>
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

                          <div className="phys-trpg-stats-4">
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
                            <span>状态印章 STAMPS</span>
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
                            <span>职业 CLASS · D&amp;D 2024</span>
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
                              <span>英文名 LATIN NAME</span>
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
                              <span>种族 SPECIES</span>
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
                              <span>背景 BACKGROUND</span>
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
                              <span>等级 LV</span>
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
                              <span>阵营 ALIGN</span>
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
                                持盾 SHIELD (+2 AC)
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
                                英勇激励 INSPIRATION
                              </button>
                            </div>
                          </div>

                          <div className="phys-trpg-head-bar">
                            <span>武器精通 MASTERIES（≤4）</span>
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
                  <div className="sheet-core-actions phys-core-actions">
                    <span className="phys-save-hint">
                      {coreDirty
                        ? "左侧证件正实时预览草稿，盖章保存后同步给全房。"
                        : justSavedCore
                          ? "基础档案已更新并同步。"
                          : "编辑名称、身份、介绍时左侧证件实时预览。"}
                    </span>
                    <button
                      type="button"
                      className={`sheet-primary-btn phys-stamp-save-btn ${coreDirty ? "is-dirty" : ""}`}
                      disabled={savingCore}
                      onClick={() => void handleSaveCore()}
                    >
                      {savingCore ? "保存中…" : "保存基础档案"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="sheet-core-readonly phys-core-readonly">
                  <div className="phys-readonly-grid">
                    <div className="phys-readonly-item">
                      <span className="phys-readonly-label">名称</span>
                      <strong className="phys-readonly-val">{savedCore.name}</strong>
                    </div>
                    <div className="phys-readonly-item">
                      <span className="phys-readonly-label">头衔 / 定位</span>
                      <span className="phys-readonly-val">
                        {savedCore.subtitle || "待填写"}
                      </span>
                    </div>
                    {sheet.kind === "danger" && savedCore.threatTag && (
                      <div className="phys-readonly-item phys-readonly-item--full">
                        <span className="phys-readonly-label">威胁标签</span>
                        <span className="phys-readonly-val phys-readonly-val--threat">
                          {savedCore.threatTag}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="phys-readonly-memo">
                    <span className="phys-readonly-label">档案介绍</span>
                    <p>{savedCore.intro || "暂无角色介绍。"}</p>
                  </div>
                  {identity.cainCard && (
                    <div
                      className={`phys-cain-readonly-band${
                        identity.cainCard.variant === "obsidian"
                          ? " phys-cain-readonly-band--obsidian"
                          : ""
                      }`}
                    >
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">证件卡样</span>
                        <strong className="phys-readonly-val">
                          {identity.cainCard.variant === "obsidian"
                            ? "CAIN 黑卡 · 局部 UV"
                            : `CAIN 白卡 · CAT ${identity.cainCard.category}`}
                        </strong>
                      </div>
                      {identity.cainCard.variant !== "obsidian" && (
                        <div className="phys-readonly-item">
                          <span className="phys-readonly-label">议程 AGND</span>
                          <span className="phys-readonly-val">
                            {identity.cainCard.agenda || "—"}
                          </span>
                        </div>
                      )}
                      <div className="phys-readonly-item">
                        <span className="phys-readonly-label">
                          主显亵渎 BLSPH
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
                        <span className="phys-readonly-label">证件卡样</span>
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
                        <span className="phys-readonly-label">证件卡样</span>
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

            <section className="sheet-module-section phys-module-section">
              <div className="sheet-section-head phys-section-head">
                <span>属性与掷骰</span>
                <span className="sheet-rule-badge phys-rule-badge">
                  {pluginCore.label}
                </span>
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
          </article>

          {effectiveRole === "gm" && !readOnly && sheet.kind !== "crew" && (
            <section
              className="sheet-gm-secret-section phys-gm-sealed-slip"
              aria-label="GM 机密备注附页"
            >
              <div className="phys-sealed-tape" aria-hidden="true">
                <span>CONFIDENTIAL // 仅 GM 封签附页</span>
              </div>
              <div className="sheet-section-head phys-sealed-head">
                <span>GM 机密备注</span>
                <span className="sheet-secret-pill phys-sealed-pill">
                  {gmNotesDirty ? "未保存 · 玩家不可见" : "玩家不可见"}
                </span>
              </div>
              <textarea
                aria-label="GM 机密备注"
                rows={3}
                value={draftGmNotes}
                maxLength={800}
                placeholder="暗线弱点、幕后动机或未公开提示（绝不显示在公开证件上）…"
                onChange={(event) => setDraftGmNotes(event.target.value)}
              />
              <div className="sheet-core-actions phys-sealed-actions">
                <span className="phys-sealed-hint">
                  独立保存，不写入公开基础档案
                </span>
                <button
                  type="button"
                  className={`sheet-secondary-btn phys-sealed-save-btn ${gmNotesDirty ? "is-dirty" : ""}`}
                  disabled={savingGmNotes}
                  onClick={() => void handleSaveGmNotes()}
                >
                  {savingGmNotes ? "保存中…" : "保存机密备注"}
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
