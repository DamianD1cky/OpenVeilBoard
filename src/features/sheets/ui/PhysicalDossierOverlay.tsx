import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type DragEvent,
} from "react";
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
import {
  getPcCardStyleLabel,
  type PcCardStyleKey,
} from "../domain/cardStyle";
import { getIdCardIdentity, visibleIdCards } from "../domain/idCard";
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
import type { IndentRect } from "../../../ui/PaperDialog";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "../../../ui/dismissStack";
import type { SheetMemberOption } from "./SheetDetailPanel";
import {
  preloadAllCainBlasphemyArt,
  preloadCainBlasphemyArt,
} from "./cainAssetPreload";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import { PhysicalPvcIdCard } from "./PhysicalPvcIdCard";
import { PhysicalSheetProvider } from "./physicalSheetContext";
import { TabletopLightingProvider } from "./tabletopLightingContext";
import { DND_2024_ASSETS } from "./trpgCardAssets";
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

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function PhysicalDossierContent({
  store,
  sheet,
  effectiveRole,
  userId,
  members,
  demo,
  readOnly,
  onRoll,
  onRescan,
}: {
  store: SheetStore;
  sheet: SheetEnvelope;
  effectiveRole: SheetRole;
  userId: string;
  members: readonly SheetMemberOption[];
  demo: boolean;
  readOnly: boolean;
  onRoll: (payload: SheetRollPayload) => void;
  onRescan: () => void;
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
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
    () =>
      canEditActive && coreDirty
        ? buildPhysicalPreviewSheet(sheet, draftCore)
        : sheet,
    [canEditActive, coreDirty, sheet, draftCore],
  );

  const identity = getIdCardIdentity(previewSheet);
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

  const hasCardStyleDetails =
    sheet.kind === "pc" && activeCardStyle !== "generic";

  const ownerName = useMemo(() => {
    if (!sheet.ownerUserId) return "";
    return (
      members.find((member) => member.userId === sheet.ownerUserId)?.name ?? ""
    );
  }, [members, sheet.ownerUserId]);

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

  return (
    <section
      className="phys-dossier-view"
      aria-label={`${previewSheet.name} 角色档案`}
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

      <header className="phys-dossier-topbar">
        <div className="phys-dossier-topbar-left">
          <div className="phys-dossier-title-group">
            <span className="phys-dossier-eyebrow">
              CHARACTER DOSSIER // XID {identity.serial}
              {ownerName ? ` · 归属 ${ownerName}` : ""}
            </span>
            <h2 className="phys-dossier-name">
              {draftName.trim() || previewSheet.name}
              {(draftSubtitle || savedCore.subtitle) && (
                <span className="phys-dossier-sub">
                  {" "}
                  · {canEditActive ? draftSubtitle : savedCore.subtitle}
                </span>
              )}
            </h2>
          </div>
        </div>
        <div className="phys-dossier-topbar-right">
          {canEditActive && (
            <button
              type="button"
              className={`phys-stage-save-btn${coreDirty ? " is-dirty" : ""}`}
              disabled={savingCore || !coreDirty}
              onClick={() => void handleSaveCore()}
            >
              {savingCore
                ? "保存中…"
                : coreDirty
                  ? "保存档案"
                  : justSavedCore
                    ? "已同步卡面"
                    : "已保存"}
            </button>
          )}
        </div>
      </header>

      <div className="phys-dossier-grid">
        <div className="phys-dossier-main">
          <section className="sheet-module-section phys-module-section phys-dossier-block">
            <div className="sheet-section-head phys-section-head">
              <span>属性与掷骰</span>
              <span className="sheet-rule-badge">{pluginCore.label}</span>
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

          {hasCardStyleDetails && (
            <div className="phys-dossier-block">
              <section
                className="sheet-core-section phys-core-section phys-dossier-sync-section"
                aria-label="规则档案参数"
              >
                <div className="sheet-section-head phys-section-head phys-dossier-sync-head">
                  <span>
                    {getPcCardStyleLabel(activeCardStyle)} · 规则档案参数
                  </span>
                  <em className="phys-dossier-sync-badge">
                    自动同步至证件卡面
                  </em>
                </div>

                {canEditActive ? (
                  <div className="sheet-core-grid phys-ledger-grid">
                    {(activeCardStyle === "cain-classic" ||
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
                              draftCoc.era === "modern" ? "#234a73" : "#6e4b26",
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
                          HP {cocDerived.hpCurrent}/{cocDerived.hpMax}（重伤 ≥
                          {cocDerived.majorWoundThreshold}）· SAN{" "}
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
                                      if (prev.masteries.includes(mastery.id)) {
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
                          <span className="phys-readonly-label">主显亵渎</span>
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
            </div>
          )}

          <section
            className="phys-intro-wrap phys-dossier-intro-block"
            aria-label="人物简介与背景"
          >
            <div className="sheet-section-head phys-section-head">
              <span>人物简介与背景</span>
            </div>
            {canEditActive ? (
              <textarea
                className="phys-intro-textarea"
                aria-label="人物简介编辑"
                rows={4}
                value={draftIntro}
                maxLength={800}
                placeholder="记录人物背景、外貌特征与经历（同步印于证件背面）…"
                onChange={(event) => {
                  setDraftIntro(event.target.value);
                  setJustSavedCore(false);
                }}
              />
            ) : (
              <p className="phys-intro-readonly">
                {savedCore.intro || "暂无人物简介。"}
              </p>
            )}
          </section>
        </div>

        <aside className="phys-dossier-side">
          <div className="phys-dossier-sync-card-wrap">
            <div className="phys-dossier-sync-card-head">
              <span>关联证件 · 卡面实时同步</span>
              <em>{coreDirty ? "预览更新" : "已同步"}</em>
            </div>
            <button
              type="button"
              className="phys-dossier-mini-card-btn"
              aria-label="刷其他证件切换档案"
              title="点击重新刷卡切换其他角色档案"
              onClick={onRescan}
            >
              <PhysicalPvcIdCard
                sheet={previewSheet}
                interactive
                previewDraft={coreDirty}
              />
            </button>
          </div>

          {effectiveRole === "gm" && !readOnly && sheet.kind !== "crew" && (
            <div className="phys-desk-controls">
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
                  rows={5}
                  value={draftGmNotes}
                  maxLength={800}
                  placeholder="暗线弱点、幕后动机或未公开提示（玩家不可见）…"
                  onChange={(event) => setDraftGmNotes(event.target.value)}
                />
              </section>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

export function PhysicalDossierOverlay({
  store,
  scene = null,
  lighting = null,
  userId,
  role,
  members,
  demo,
  readOnly,
  onRoll,
  onClose,
  indentRect = null,
  exiting = false,
  initialSheetId = null,
}: {
  store: SheetStore;
  scene?: any;
  lighting?: any;
  userId: string;
  role: SheetRole;
  members: readonly SheetMemberOption[];
  demo: boolean;
  readOnly: boolean;
  onRoll: (payload: SheetRollPayload) => void;
  onClose: () => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
  initialSheetId?: string | null;
}) {
  const dismissId = useId();
  const hasDismissStack = useHasDismissStackProvider();
  const scanTimerRef = useRef<number | null>(null);
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(
    initialSheetId,
  );
  const [scanningSheetId, setScanningSheetId] = useState<string | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState(false);
  const [query, setQuery] = useState("");

  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const effectiveRole: SheetRole =
    demo && snapshot.previewRole ? snapshot.previewRole : role;
  const cards = useMemo(
    () => visibleIdCards(snapshot.sheets, effectiveRole),
    [snapshot.sheets, effectiveRole],
  );

  const filteredCards = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return cards;
    return cards.filter((sheet) => {
      const card = getIdCardIdentity(sheet);
      return `${card.name} ${card.serial} ${card.subtitle} ${card.intro} ${card.threatTag}`
        .toLowerCase()
        .includes(trimmed);
    });
  }, [cards, query]);

  const selectedSheet = useMemo(
    () =>
      selectedSheetId
        ? (cards.find((sheet) => sheet.id === selectedSheetId) ?? null)
        : null,
    [cards, selectedSheetId],
  );

  const scanningSheet = useMemo(
    () =>
      scanningSheetId
        ? (cards.find((sheet) => sheet.id === scanningSheetId) ?? null)
        : null,
    [cards, scanningSheetId],
  );

  useEffect(() => {
    return () => {
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, []);

  useDismissStackEntry(
    `phys-dossier-overlay-${dismissId}`,
    820,
    hasDismissStack && !exiting,
    () => {
      if (selectedSheet) {
        setSelectedSheetId(null);
      } else {
        onClose();
      }
    },
  );

  useEffect(() => {
    if (exiting || hasDismissStack) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (selectedSheet) {
          setSelectedSheetId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exiting, hasDismissStack, selectedSheet, onClose]);

  const tabletopLightingValue = useMemo(
    () => ({ scene, lighting }),
    [scene, lighting],
  );

  function triggerScan(sheetId: string) {
    if (!cards.some((sheet) => sheet.id === sheetId)) return;
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (prefersReducedMotion()) {
      setScanningSheetId(null);
      setSelectedSheetId(sheetId);
      return;
    }
    setScanningSheetId(sheetId);
    scanTimerRef.current = window.setTimeout(() => {
      scanTimerRef.current = null;
      setScanningSheetId(null);
      setSelectedSheetId(sheetId);
    }, 390);
  }

  function handleSlotDragOver(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    if (!dragOverSlot) setDragOverSlot(true);
  }

  function handleSlotDragLeave(event: DragEvent<HTMLElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setDragOverSlot(false);
  }

  function handleSlotDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragOverSlot(false);
    const droppedId =
      event.dataTransfer.getData("text/veilboard-sheet-id") ||
      event.dataTransfer.getData("text/plain");
    if (droppedId) {
      triggerScan(droppedId.trim());
    }
  }

  const stageStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left}px`,
        top: `${indentRect.top}px`,
        width: `${indentRect.width}px`,
        height: `${indentRect.height}px`,
        right: "auto",
        bottom: "auto",
        borderRadius: `${indentRect.radius}px`,
      }
    : undefined;

  const scanningSerial = scanningSheet
    ? getIdCardIdentity(scanningSheet).serial
    : "";

  return (
    <div
      className={`in-frame-stage phys-dossier-overlay-stage${exiting ? " exiting" : ""}`}
      data-dossier-overlay="true"
      data-dossier-step={selectedSheet ? "dossier" : "scanner"}
      style={stageStyle}
      role="dialog"
      aria-modal="true"
      aria-label={selectedSheet ? `${selectedSheet.name} 角色档案` : "刷卡调档"}
      onPointerDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <header className="in-frame-corners phys-dossier-corners">
        <div className="phys-dossier-corners-left">
          {selectedSheet ? (
            <button
              type="button"
              className="in-frame-back"
              onClick={() => setSelectedSheetId(null)}
            >
              ← 重新刷卡
            </button>
          ) : (
            <button
              type="button"
              className="in-frame-back"
              onClick={onClose}
            >
              ← 返回台面
            </button>
          )}
        </div>
        <span className="phys-dossier-corners-tag">
          {selectedSheet
            ? `DOSSIER ARCHIVE // ${getIdCardIdentity(selectedSheet).serial}`
            : "CREDENTIAL SCANNER // 刷卡调档"}
        </span>
        <div className="phys-dossier-corners-right">
          <button
            type="button"
            className="in-frame-back"
            onClick={onClose}
          >
            关闭
          </button>
        </div>
      </header>

      <div className="phys-dossier-overlay-body">
        <PhysicalSheetProvider value={true}>
          <TabletopLightingProvider value={tabletopLightingValue}>
            {selectedSheet ? (
              <PhysicalDossierContent
                key={selectedSheet.id}
                store={store}
                sheet={selectedSheet}
                effectiveRole={effectiveRole}
                userId={userId}
                members={members}
                demo={demo}
                readOnly={readOnly}
                onRoll={onRoll}
                onRescan={() => setSelectedSheetId(null)}
              />
            ) : (
              <div className="phys-scanner-stage">
                <section
                  className={`phys-scanner-slot${dragOverSlot ? " is-drag-over" : ""}${scanningSheet ? " is-scanning" : ""}`}
                  data-scanner-slot="true"
                  aria-label="证件读卡感应槽"
                  onDragOver={handleSlotDragOver}
                  onDragLeave={handleSlotDragLeave}
                  onDrop={handleSlotDrop}
                >
                  <span
                    className="phys-scanner-corner phys-scanner-corner--tl"
                    aria-hidden="true"
                  />
                  <span
                    className="phys-scanner-corner phys-scanner-corner--tr"
                    aria-hidden="true"
                  />
                  <span
                    className="phys-scanner-corner phys-scanner-corner--bl"
                    aria-hidden="true"
                  />
                  <span
                    className="phys-scanner-corner phys-scanner-corner--br"
                    aria-hidden="true"
                  />

                  {scanningSheet ? (
                    <div className="phys-scanner-seated-card">
                      <PhysicalPvcIdCard
                        sheet={scanningSheet}
                        interactive={false}
                      />
                      <div className="id3d-scan-overlay" aria-hidden="true">
                        <span className="id3d-scan-beam" />
                        <span className="id3d-scan-readout">
                          SCANNING // {scanningSerial}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="phys-scanner-idle">
                      <span className="phys-scanner-led" aria-hidden="true" />
                      <span className="phys-scanner-code">
                        OPTICAL READER // CR80 SLOT
                      </span>
                      <strong className="phys-scanner-title">
                        {dragOverSlot
                          ? "松手开始光学扫描"
                          : "拖入证件至感应槽，或点击下方证件刷卡调档"}
                      </strong>
                      <span className="phys-scanner-sub">
                        识别持证人编号 XID 后展开完整角色档案、属性与掷骰
                      </span>
                    </div>
                  )}
                </section>

                <section
                  className="phys-scanner-deck"
                  aria-label="可扫描证件列表"
                >
                  <div className="phys-scanner-deck-bar">
                    <span className="phys-scanner-deck-count">
                      可用证件 · {String(filteredCards.length).padStart(2, "0")}
                    </span>
                    {cards.length > 0 && (
                      <input
                        type="search"
                        className="phys-scanner-search"
                        aria-label="筛选可扫描证件"
                        placeholder="筛选姓名 / 编号 / 身份…"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                      />
                    )}
                  </div>

                  {snapshot.loading && (
                    <p className="phys-scanner-empty" role="status">
                      正在同步房间证件…
                    </p>
                  )}
                  {!snapshot.loading && cards.length === 0 && (
                    <div className="phys-scanner-empty">
                      <strong>暂无可扫描的证件</strong>
                      <p>
                        先在右下角「归档盒 → 证件」中新建角色证件，即可在此刷卡调阅角色档案。
                      </p>
                    </div>
                  )}
                  {!snapshot.loading &&
                    cards.length > 0 &&
                    filteredCards.length === 0 && (
                      <div className="phys-scanner-empty">
                        <strong>没有匹配的证件</strong>
                        <p>换一个关键词试试。</p>
                      </div>
                    )}

                  {filteredCards.length > 0 && (
                    <div className="phys-scanner-grid">
                      {filteredCards.map((sheet) => {
                        const card = getIdCardIdentity(sheet);
                        return (
                          <button
                            key={sheet.id}
                            type="button"
                            draggable
                            className="phys-scanner-card-btn"
                            data-scan-sheet-id={sheet.id}
                            aria-label={`刷卡调取${card.name}的角色档案`}
                            disabled={Boolean(scanningSheetId)}
                            onDragStart={(event) => {
                              event.dataTransfer.setData(
                                "text/veilboard-sheet-id",
                                sheet.id,
                              );
                              event.dataTransfer.setData(
                                "text/plain",
                                sheet.id,
                              );
                              event.dataTransfer.effectAllowed = "move";
                            }}
                            onClick={() => triggerScan(sheet.id)}
                          >
                            <PhysicalPvcIdCard
                              sheet={sheet}
                              interactive={!scanningSheetId}
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}
          </TabletopLightingProvider>
        </PhysicalSheetProvider>
      </div>
    </div>
  );
}
