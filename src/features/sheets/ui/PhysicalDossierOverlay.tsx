import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { gsap } from "../../../shared/motion.js";
import { playSound } from "../../audio/audioEngine.js";
import { normalizePortraitImage } from "../data/portraitImage";
import { NotionNoteEditor } from "../../../ui/NotionNoteEditor";
import { RichMarkdownView } from "../../../ui/RichMarkdownView";

const tweenEngine = gsap as any;
import {
  CAIN_CATEGORIES,
  extractSavedCainIdCard,
  getCainCategoryTitle,
  mergeCainIdCardIntoCoreData,
  type CainCategory,
  type CainIdCardDraft,
} from "../domain/cainIdCard";
import {
  COC_STATUS_STAMPS,
  computeCocDerived,
  extractSavedCocIdCard,
  mergeCocIdCardIntoCoreData,
  type CocIdCardDraft,
} from "../domain/cocIdCard";
import {
  extractSavedCityOfMistDossier,
  mergeCityOfMistDossierIntoCoreData,
  type CityOfMistDossierData,
} from "../domain/cityOfMistDossier";
import {
  computeDndDerived,
  extractSavedDndIdCard,
  mergeDndIdCardIntoCoreData,
  type DndIdCardDraft,
} from "../domain/dndIdCard";
import {
  getPcCardStyleLabel,
  type PcCardStyleKey,
} from "../domain/cardStyle";
import {
  CHARACTER_DOSSIER_PRESETS,
  type CharacterDossierPresetOption,
} from "../domain/characterPresets";
import {
  buildCoreDataForDossier,
  DOSSIER_SYSTEM_LIST,
  getAllowedCardStylesForDossier,
  getDossierSystemMeta,
  issueCardIntoCoreData,
  resolveDossierSystem,
  resolveIssuedCards,
} from "../domain/dossier";
import {
  getIdCardIdentity,
  ID_CARD_KINDS,
  visibleIdCards,
} from "../domain/idCard";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../domain/physicalPreview";
import {
  getSheetPluginCore,
  type SheetRollPayload,
} from "../domain/pluginRegistry";
import type { SheetStore } from "../domain/sheetStore";
import type {
  DossierSystemId,
  ModulePatchOp,
  SheetCoreData,
  SheetEnvelope,
  SheetKind,
  SheetRole,
  SheetVisibility,
} from "../domain/types";
import "../plugins/genericPlugin";
import { trayTopBarCssVars, type IndentRect } from "../../../ui/PaperDialog";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "../../../ui/dismissStack";
import type { SheetMemberOption } from "./SheetDetailPanel";
import {
  preloadAllCainBlasphemyArt,
} from "./cainAssetPreload";
import {
  CAIN_DOSSIER_RED_NOTCHED_SEAL_URL,
  CAIN_DOSSIER_TEMERITY_STAMP_URL,
} from "./cainDossierAssets";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import { getDossierMaterialStyle } from "./dossierMaterialAssets";
import { PhysicalSheetProvider } from "./physicalSheetContext";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";
import {
  TabletopLightingProvider,
  useTabletopLighting,
} from "./tabletopLightingContext";
import { COC_7E_ASSETS } from "./trpgCardAssets";
import {
  CocArchiveMark,
  CocElderCrest,
  buildCocCoverBookItem,
  buildCocEditBookItems,
  buildCocReadBookItems,
} from "./CocDossierSections";
import {
  CityOfMistArchiveMark,
  CityOfMistFolderCoverBand,
  CityOfMistFolderCoverDecor,
  CityOfMistSquareMark,
  buildCityOfMistEditBookItems,
  useCityOfMistReadBookItems,
} from "./CityOfMistDossierSections";
import {
  DossierBookSpread,
  type DossierBookItem,
} from "./DossierBookSpread";
import {
  buildCainEditBookItems,
  buildCainReadBookItems,
} from "./CainDossierSections";
import {
  buildDndEditBookItems,
  buildDndReadBookItems,
} from "./DndDossierSections";
import {
  buildGenericEditBookItems,
  buildGenericReadBookItems,
} from "./GenericDossierSections";
import { PaperclippedIdCards } from "./PaperclippedIdCards";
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

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface DossierReturnContext {
  sheetId: string;
  libraryView: "piles" | "spread";
  systemFilter: DossierSystemId | "";
  kindFilter: SheetKind | "";
  query: string;
  libraryPage: number;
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
  onBackToLibrary: _onBackToLibrary,
  onInspectCard,
  onDeleted,
  initialEditing = false,
  onEditingChange,
  exitEditRef,
}: {
  store: SheetStore;
  sheet: SheetEnvelope;
  effectiveRole: SheetRole;
  userId: string;
  members: readonly SheetMemberOption[];
  demo: boolean;
  readOnly: boolean;
  onRoll: (payload: SheetRollPayload) => void;
  onBackToLibrary: () => void;
  onInspectCard?: (sheetId: string, cardId: string) => void;
  onDeleted: () => void;
  initialEditing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  exitEditRef?: MutableRefObject<(() => boolean) | null>;
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const portraitInputRef = useRef<HTMLInputElement>(null);
  const [bookJumpRequest, setBookJumpRequest] = useState<{
    spreadIndex: number;
    seq: number;
  } | null>(null);
  const [editing, setEditing] = useState(initialEditing);
  const [savingCore, setSavingCore] = useState(false);
  const [justSavedCore, setJustSavedCore] = useState(false);
  const [savingGmNotes, setSavingGmNotes] = useState(false);
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [issuingStyle, setIssuingStyle] = useState<PcCardStyleKey | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
  const [draftCityOfMist, setDraftCityOfMist] = useState<CityOfMistDossierData>(
    () => extractSavedCityOfMistDossier(sheet),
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
    setDraftCityOfMist(extractSavedCityOfMistDossier(sheet));
    setDraftGmNotes(readGmNotes(sheet));
    setJustSavedCore(false);
  }, [
    sheet.id,
    sheet.version,
    sheet.visibility,
    sheet.secretOverlay?.updatedAt,
  ]);

  const pluginCore = getSheetPluginCore(snapshot.ruleSystem);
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
  const isEditing = editing && canEditActive;

  useEffect(() => {
    if (!canEditActive || isEditing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "e" && event.key !== "E") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setEditing(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canEditActive, isEditing]);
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
            cityOfMistDossier: draftCityOfMist,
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
      draftCityOfMist,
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
  const cocDerived = useMemo(() => computeCocDerived(draftCoc), [draftCoc]);
  const dndDerived = useMemo(() => computeDndDerived(draftDnd), [draftDnd]);

  const dossierSystem = useMemo(() => resolveDossierSystem(sheet), [sheet]);
  const systemMeta = getDossierSystemMeta(dossierSystem);
  const issuedCards = useMemo(() => resolveIssuedCards(sheet), [sheet]);
  const allowedCardStyles = useMemo(
    () => getAllowedCardStylesForDossier(dossierSystem, sheet.kind),
    [dossierSystem, sheet.kind],
  );
  const unissuedStyles = useMemo(
    () =>
      allowedCardStyles.filter(
        (style) => !issuedCards.some((card) => card.style === style),
      ),
    [allowedCardStyles, issuedCards],
  );

  const isCocPcEditing =
    isEditing &&
    dossierSystem === "coc" &&
    sheet.kind === "pc" &&
    canEditActive;

  const ownerName = useMemo(() => {
    if (!sheet.ownerUserId) return "";
    return (
      members.find((member) => member.userId === sheet.ownerUserId)?.name ?? ""
    );
  }, [members, sheet.ownerUserId]);

  useEffect(() => {
    if (dossierSystem === "cain") {
      preloadAllCainBlasphemyArt(false);
      preloadAllCainBlasphemyArt(true);
    }
  }, [dossierSystem]);

  function buildMergedCoreData(): SheetCoreData {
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
      ...(sheet.kind === "danger" || draftThreatTag.trim()
        ? { threatTag: draftThreatTag.trim() }
        : {}),
    };
    const withCain = mergeCainIdCardIntoCoreData(
      baseCoreData,
      sheet.kind,
      sheet.kind === "pc"
        ? { ...draftCain, enabled: dossierSystem === "cain" }
        : undefined,
    );
    const withCoc = mergeCocIdCardIntoCoreData(
      withCain,
      sheet.kind,
      sheet.kind === "pc"
        ? { ...draftCoc, enabled: dossierSystem === "coc" }
        : undefined,
    );
    const withDnd = mergeDndIdCardIntoCoreData(
      withCoc,
      sheet.kind,
      sheet.kind === "pc"
        ? { ...draftDnd, enabled: dossierSystem === "dnd" }
        : undefined,
    );
    return mergeCityOfMistDossierIntoCoreData(
      withDnd,
      sheet.kind,
      sheet.kind === "pc" && dossierSystem === "city_of_mist"
        ? draftCityOfMist
        : undefined,
    );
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
      if (coreDirty) {
        const coreData = buildMergedCoreData();
        const portraitPath = activeIsSecretMode
          ? (sheet.secretOverlay?.secretPortraitPath ?? null)
          : sheet.portraitPath;
        await store.saveCore(sheet.id, {
          name: trimmed,
          portraitPath,
          coreData,
          expectedVersion: sheet.version,
        });
      }
      if (effectiveRole === "gm" && sheet.kind !== "crew" && gmNotesDirty) {
        const prevSecCore = sheet.secretOverlay?.secretCore ?? {
          name: displayNameForSheet(sheet),
        };
        const prevSecModules = sheet.secretOverlay?.secretModules ?? {};
        await store.saveSecret(sheet.id, {
          secretPortraitPath: sheet.secretOverlay?.secretPortraitPath ?? null,
          secretCore: { ...prevSecCore, gmNotes: draftGmNotes },
          secretModules: prevSecModules,
        });
      }
      setJustSavedCore(true);
      setEditing(false);
    } catch {
      setLocalNotice("保存失败，请重试。");
    } finally {
      setSavingCore(false);
    }
  }

  function handleCancelEdit() {
    const fields = extractSavedCoreFields(sheet);
    setDraftName(fields.name);
    setDraftSubtitle(fields.subtitle);
    setDraftThreatTag(fields.threatTag);
    setDraftIntro(fields.intro);
    setDraftCain(extractSavedCainIdCard(sheet));
    setDraftCoc(extractSavedCocIdCard(sheet));
    setDraftDnd(extractSavedDndIdCard(sheet));
    setDraftCityOfMist(extractSavedCityOfMistDossier(sheet));
    setDraftGmNotes(readGmNotes(sheet));
    setConfirmDelete(false);
    setEditing(false);
  }

  const cancelEditRef = useRef(handleCancelEdit);
  cancelEditRef.current = handleCancelEdit;

  useEffect(() => {
    onEditingChange?.(isEditing);
  }, [isEditing, onEditingChange]);

  useEffect(() => {
    if (!exitEditRef) return;
    exitEditRef.current = () => {
      if (isEditing) {
        cancelEditRef.current();
        return true;
      }
      return false;
    };
    return () => {
      exitEditRef.current = null;
    };
  }, [isEditing, exitEditRef]);

  async function handlePortraitPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canEditActive) return;
    setUploadingPortrait(true);
    setLocalNotice("");
    try {
      const normalizedImg = await normalizePortraitImage(file);
      const uploaded = await store.uploadPortrait(sheet.id, normalizedImg.blob);
      const coreData = buildMergedCoreData();
      await store.saveCore(
        sheet.id,
        {
          name: draftName.trim() || sheet.name,
          portraitPath: uploaded.path,
          coreData,
          expectedVersion: sheet.version,
        },
        uploaded.path,
      );
    } catch (cause) {
      setLocalNotice(
        cause instanceof Error && cause.message
          ? cause.message
          : "立绘上传失败，请稍后重试。",
      );
    } finally {
      setUploadingPortrait(false);
    }
  }

  async function handleIssueCard(style: PcCardStyleKey) {
    if (!canEditActive || issuingStyle) return;
    setIssuingStyle(style);
    setLocalNotice("");
    try {
      const mergedSheet: SheetEnvelope = coreDirty
        ? buildPhysicalPreviewSheet(sheet, draftCore)
        : sheet;
      const { coreData } = issueCardIntoCoreData(
        mergedSheet,
        style,
      );
      const portraitPath = activeIsSecretMode
        ? (sheet.secretOverlay?.secretPortraitPath ?? null)
        : sheet.portraitPath;
      await store.saveCore(sheet.id, {
        name: draftName.trim() || sheet.name,
        portraitPath,
        coreData,
        expectedVersion: sheet.version,
      });
    } catch (cause) {
      setLocalNotice(
        cause instanceof Error && cause.message
          ? cause.message
          : "签发证件失败，请重试。",
      );
    } finally {
      setIssuingStyle(null);
    }
  }

  async function handleToggleVisibility() {
    if (effectiveRole !== "gm" || readOnly || sheet.kind === "crew") return;
    const nextVis: SheetVisibility =
      sheet.visibility === "gm_only" ? "revealed" : "gm_only";
    try {
      await store.revealSheet(sheet.id, nextVis);
    } catch {
      setLocalNotice("切换可见性失败，请重试。");
    }
  }

  async function handleDeleteDossier() {
    if (effectiveRole !== "gm" || readOnly || sheet.kind === "crew") return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await store.deleteSheet(sheet.id);
      onDeleted();
    } catch {
      setLocalNotice("删除档案失败，请重试。");
      setConfirmDelete(false);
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

  const isCityOfMistPcRead =
    !isEditing && dossierSystem === "city_of_mist" && sheet.kind === "pc";

  const handleJumpToRollerSpread = useCallback(() => {
    setBookJumpRequest((prev) => ({
      spreadIndex: 0,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const cityOfMistReadItems = useCityOfMistReadBookItems({
    enabled: isCityOfMistPcRead,
    characterName: draftName.trim() || previewSheet.name,
    subtitle: savedCore.subtitle || ID_CARD_KINDS[sheet.kind].label,
    serial: identity.serial,
    portraitUrl: identity.portraitUrl,
    intro: savedCore.intro || "",
    ownerName,
    isGmOnly: sheet.visibility === "gm_only",
    dossier: draftCityOfMist,
    canEdit: canEditActive,
    onRequestEdit: () => setEditing(true),
    onRoll,
    onJumpToRollerSpread: handleJumpToRollerSpread,
  });

  const gmSecretBookItem: DossierBookItem | null =
    effectiveRole === "gm" && !readOnly && sheet.kind !== "crew"
      ? {
          id: "dossier-gm-secret",
          chapter: "GM 机密附页",
          node: (
            <div className="phys-desk-controls">
              <section
                className="sheet-gm-secret-section phys-gm-sealed-slip"
                aria-label="GM 机密备注附页"
              >
                {dossierSystem === "cain" && (
                  <img
                    className="phys-cain-gm-audit-stamp"
                    src={CAIN_DOSSIER_TEMERITY_STAMP_URL}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                  />
                )}
                <div className="sheet-section-head phys-sealed-head">
                  <span className="phys-sealed-title">
                    GM 机密备注
                    {isEditing && gmNotesDirty && (
                      <span className="sheet-secret-pill phys-sealed-pill">
                        未保存
                      </span>
                    )}
                  </span>
                  {isEditing ? (
                    <button
                      type="button"
                      className={`sheet-secondary-btn phys-sealed-save-btn ${gmNotesDirty ? "is-dirty" : ""}`}
                      disabled={savingGmNotes}
                      onClick={() => void handleSaveGmNotes()}
                    >
                      {savingGmNotes ? "保存中…" : "保存"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="phys-dossier-inline-edit-link"
                      onClick={() => setEditing(true)}
                    >
                      编辑
                    </button>
                  )}
                </div>
                {isEditing ? (
                  <NotionNoteEditor
                    className="phys-dossier-notion-editor"
                    ariaLabel="GM 机密备注"
                    role={effectiveRole}
                    value={draftGmNotes}
                    maxLength={800}
                    fixedFloatingMenus
                    placeholder="暗线弱点、幕后动机或未公开提示… 输入 / 呼出标题、待办、列表与引用"
                    onChange={(nextMarkdown) => setDraftGmNotes(nextMarkdown)}
                    onSave={() => void handleSaveGmNotes()}
                  />
                ) : (
                  readGmNotes(sheet).trim() ? (
                    <RichMarkdownView
                      text={readGmNotes(sheet)}
                      className="phys-gm-sealed-readonly"
                    />
                  ) : (
                    <p className="phys-gm-sealed-readonly">
                      暂无 GM 机密备注（仅主持人可见，点击编辑可补充暗线提示）。
                    </p>
                  )
                )}
              </section>
            </div>
          ),
        }
      : null;

  const editIdentityBookItem: DossierBookItem = {
    id: "dossier-edit-identity",
    chapter: "编辑 · 基本档案",
    node: (
      <section
        className="phys-dossier-block phys-dossier-identity-strip"
        aria-label="档案基本身份"
      >
        <div className="phys-dossier-page1-clip-clearance">
          <div className="sheet-section-head phys-section-head">
            <span>基本身份与立绘</span>
            <em className="phys-dossier-sync-badge">自动同步至证件卡面</em>
          </div>
          <div className="phys-card-edit-grid-2">
            <label className="sheet-field phys-ruled-field">
              <span>
                {sheet.kind === "pc" || sheet.kind === "npc" ? "姓名" : "名称"}
              </span>
              <input
                type="text"
                aria-label="档案名称"
                value={draftName}
                maxLength={60}
                placeholder="输入角色姓名或代号…"
                onChange={(event) => {
                  setDraftName(event.target.value);
                  setJustSavedCore(false);
                }}
              />
            </label>
            <label className="sheet-field phys-ruled-field">
              <span>身份 / 头衔</span>
              <input
                type="text"
                aria-label="身份头衔"
                value={draftSubtitle}
                maxLength={32}
                placeholder={
                  sheet.kind === "danger"
                    ? "例如：高危异常体"
                    : dossierSystem === "cain"
                      ? "例如：驱魔人 · 城堡部认证"
                      : dossierSystem === "coc"
                        ? "例如：阿卡姆调查员"
                        : dossierSystem === "dnd"
                          ? "例如：边境冒险者"
                          : dossierSystem === "city_of_mist"
                            ? "例如：夜班证物摄影师 · 临界者"
                            : "例如：私家侦探"
                }
                onChange={(event) => {
                  setDraftSubtitle(event.target.value);
                  setJustSavedCore(false);
                }}
              />
            </label>
          </div>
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
        {effectiveRole === "gm" && !readOnly && sheet.kind === "pc" && (
          <label className="sheet-field phys-ruled-field">
            <span>归属玩家</span>
            <select
              aria-label="归属玩家"
              value={sheet.ownerUserId ?? ""}
              onChange={(event) => {
                void store.assignOwner(sheet.id, event.target.value || null);
              }}
            >
              <option value="">未分配</option>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
    ),
  };

  const editIntroBookItem: DossierBookItem = {
    id: "dossier-edit-intro",
    chapter: "编辑 · 基本档案",
    node: (
      <section
        className="phys-intro-wrap phys-dossier-intro-block"
        aria-label="人物简介与背景"
      >
        <div className="sheet-section-head phys-section-head">
          <span>人物简介与背景</span>
        </div>
        <NotionNoteEditor
          className="phys-dossier-notion-editor phys-intro-editor"
          ariaLabel="人物简介编辑"
          role={effectiveRole}
          value={draftIntro}
          maxLength={800}
          fixedFloatingMenus
          placeholder="记录人物背景、外貌特征与经历… 输入 / 呼出指令，选中文字排版（Cmd/Ctrl+Enter 保存）"
          onChange={(nextMarkdown) => {
            setDraftIntro(nextMarkdown);
            setJustSavedCore(false);
          }}
          onSave={() => void handleSaveCore()}
        />
      </section>
    ),
  };

  const bookItems: DossierBookItem[] = [];

  if (!isEditing) {
    if (isCityOfMistPcRead) {
      bookItems.push(...cityOfMistReadItems);
      if (gmSecretBookItem) {
        bookItems.push({ ...gmSecretBookItem, pageBreakBefore: true });
      }
    } else if (dossierSystem === "cain" && sheet.kind === "pc") {
      bookItems.push(
        ...buildCainReadBookItems({
          sheet,
          normalized,
          characterName: draftName.trim() || previewSheet.name,
          subtitle: savedCore.subtitle || ID_CARD_KINDS[sheet.kind].label,
          serial: identity.serial,
          portraitUrl: identity.portraitUrl,
          intro: savedCore.intro || "",
          ownerName,
          cain: draftCain,
          canEdit: canEditActive,
          effectiveRole,
          readOnly,
          isSecretMode: activeIsSecretMode,
          gmNotes: readGmNotes(sheet),
          onRequestEdit: () => setEditing(true),
          onPatchModule: handlePatchModule,
          onSaveSecretModules: handleSaveSecretModules,
          onRoll,
        }),
      );
    } else if (dossierSystem === "dnd" && sheet.kind === "pc") {
      bookItems.push(
        ...buildDndReadBookItems({
          sheet,
          characterName: draftName.trim() || previewSheet.name,
          subtitle: savedCore.subtitle || ID_CARD_KINDS[sheet.kind].label,
          serial: identity.serial,
          portraitUrl: identity.portraitUrl,
          intro: savedCore.intro || "",
          ownerName,
          dnd: draftDnd,
          derived: dndDerived,
          canEdit: canEditActive,
          effectiveRole,
          readOnly,
          gmNotes: readGmNotes(sheet),
          onRequestEdit: () => setEditing(true),
          onRoll,
        }),
      );
    } else if (dossierSystem === "coc" && sheet.kind === "pc") {
      bookItems.push(
        buildCocCoverBookItem({
          investigatorName: draftName.trim() || previewSheet.name,
          subtitle: savedCore.subtitle || ID_CARD_KINDS[sheet.kind].label,
          serial: identity.serial,
          portraitUrl: identity.portraitUrl,
          intro: savedCore.intro || "",
          ownerName,
          isGmOnly: sheet.visibility === "gm_only",
          coc: draftCoc,
          derived: cocDerived,
          canEdit: canEditActive,
          onRequestEdit: () => setEditing(true),
          onRoll,
        }),
      );
      const cocReadItems = buildCocReadBookItems({
        investigatorName: draftName.trim() || previewSheet.name,
        coc: draftCoc,
        derived: cocDerived,
        canEdit: canEditActive,
        onRequestEdit: () => setEditing(true),
        onRoll,
      });
      if (cocReadItems.length > 0) {
        cocReadItems[0] = { ...cocReadItems[0]!, pageBreakBefore: true };
      }
      bookItems.push(...cocReadItems);
      if (gmSecretBookItem) {
        bookItems.push(gmSecretBookItem);
      }
    } else {
      bookItems.push(
        ...buildGenericReadBookItems({
          sheet,
          normalized,
          systemLabel: systemMeta.label,
          characterName: draftName.trim() || previewSheet.name,
          subtitle: savedCore.subtitle || ID_CARD_KINDS[sheet.kind].label,
          threatTag: savedCore.threatTag || "",
          serial: identity.serial,
          portraitUrl: identity.portraitUrl,
          intro: savedCore.intro || "",
          ownerName,
          canEdit: canEditActive,
          effectiveRole,
          readOnly,
          isSecretMode: activeIsSecretMode,
          gmNotes: readGmNotes(sheet),
          issuedCardCount: issuedCards.length,
          onRequestEdit: () => setEditing(true),
          onPatchModule: handlePatchModule,
          onSaveSecretModules: handleSaveSecretModules,
          onRoll,
        }),
      );
    }
  } else if (isCocPcEditing) {
    bookItems.push(
      ...buildCocEditBookItems({
        draftCoc,
        cocDerived,
        onChangeDraftCoc: (updater) => {
          setDraftCoc(updater);
          setJustSavedCore(false);
        },
        identityFields: {
          name: draftName,
          subtitle: draftSubtitle,
          intro: draftIntro,
          onChangeName: (value) => {
            setDraftName(value);
            setJustSavedCore(false);
          },
          onChangeSubtitle: (value) => {
            setDraftSubtitle(value);
            setJustSavedCore(false);
          },
          onChangeIntro: (value) => {
            setDraftIntro(value);
            setJustSavedCore(false);
          },
          canAssignOwner:
            effectiveRole === "gm" && !readOnly && sheet.kind === "pc",
          ownerUserId: sheet.ownerUserId,
          members,
          onAssignOwner: (userId) => {
            void store.assignOwner(sheet.id, userId);
          },
        },
      }),
    );
    if (gmSecretBookItem) {
      bookItems.push({ ...gmSecretBookItem, pageBreakBefore: true });
    }
  } else if (dossierSystem === "cain" && sheet.kind === "pc" && canEditActive) {
    bookItems.push(
      ...buildCainEditBookItems({
        sheet,
        normalized,
        serial: identity.serial,
        draftName,
        draftSubtitle,
        draftIntro,
        draftCain,
        draftGmNotes,
        gmNotesDirty,
        savingGmNotes,
        effectiveRole,
        readOnly,
        canEdit: canEditActive,
        isSecretMode: activeIsSecretMode,
        members,
        onChangeName: (value) => {
          setDraftName(value);
          setJustSavedCore(false);
        },
        onChangeSubtitle: (value) => {
          setDraftSubtitle(value);
          setJustSavedCore(false);
        },
        onChangeIntro: (value) => {
          setDraftIntro(value);
          setJustSavedCore(false);
        },
        onChangeDraftCain: (updater) => {
          setDraftCain(updater);
          setJustSavedCore(false);
        },
        onChangeGmNotes: (value) => setDraftGmNotes(value),
        onSaveCore: () => void handleSaveCore(),
        onSaveGmNotes: () => void handleSaveGmNotes(),
        onAssignOwner: (userId) => {
          void store.assignOwner(sheet.id, userId);
        },
        onPatchModule: handlePatchModule,
        onSaveSecretModules: handleSaveSecretModules,
      }),
    );
  } else if (dossierSystem === "dnd" && sheet.kind === "pc" && canEditActive) {
    bookItems.push(
      ...buildDndEditBookItems({
        sheet,
        serial: identity.serial,
        draftName,
        draftSubtitle,
        draftIntro,
        draftDnd,
        derived: dndDerived,
        draftGmNotes,
        gmNotesDirty,
        savingGmNotes,
        effectiveRole,
        readOnly,
        members,
        onChangeName: (value) => {
          setDraftName(value);
          setJustSavedCore(false);
        },
        onChangeSubtitle: (value) => {
          setDraftSubtitle(value);
          setJustSavedCore(false);
        },
        onChangeIntro: (value) => {
          setDraftIntro(value);
          setJustSavedCore(false);
        },
        onChangeDraftDnd: (updater) => {
          setDraftDnd(updater);
          setJustSavedCore(false);
        },
        onChangeGmNotes: (value) => setDraftGmNotes(value),
        onSaveCore: () => void handleSaveCore(),
        onSaveGmNotes: () => void handleSaveGmNotes(),
        onAssignOwner: (userId) => {
          void store.assignOwner(sheet.id, userId);
        },
      }),
    );
  } else if (
    dossierSystem === "city_of_mist" &&
    sheet.kind === "pc" &&
    canEditActive
  ) {
    bookItems.push(editIdentityBookItem, editIntroBookItem);
    bookItems.push(
      ...buildCityOfMistEditBookItems({
        draft: draftCityOfMist,
        onChangeDraft: (updater) => {
          setDraftCityOfMist(updater);
          setJustSavedCore(false);
        },
        onApplyPresetIdentity: ({ name, subtitle, intro }) => {
          setDraftName(name);
          setDraftSubtitle(subtitle);
          setDraftIntro(intro);
          setJustSavedCore(false);
        },
      }),
    );
    if (gmSecretBookItem) {
      bookItems.push({ ...gmSecretBookItem, pageBreakBefore: true });
    }
  } else {
    bookItems.push(
      ...buildGenericEditBookItems({
        sheet,
        normalized,
        serial: identity.serial,
        draftName,
        draftSubtitle,
        draftThreatTag,
        draftIntro,
        draftGmNotes,
        gmNotesDirty,
        savingGmNotes,
        effectiveRole,
        readOnly,
        canEdit: canEditActive,
        isSecretMode: activeIsSecretMode,
        members,
        onChangeName: (value) => {
          setDraftName(value);
          setJustSavedCore(false);
        },
        onChangeSubtitle: (value) => {
          setDraftSubtitle(value);
          setJustSavedCore(false);
        },
        onChangeThreatTag: (value) => {
          setDraftThreatTag(value);
          setJustSavedCore(false);
        },
        onChangeIntro: (value) => {
          setDraftIntro(value);
          setJustSavedCore(false);
        },
        onChangeGmNotes: (value) => setDraftGmNotes(value),
        onSaveCore: () => void handleSaveCore(),
        onSaveGmNotes: () => void handleSaveGmNotes(),
        onAssignOwner: (userId) => {
          void store.assignOwner(sheet.id, userId);
        },
        onPatchModule: handlePatchModule,
        onSaveSecretModules: handleSaveSecretModules,
      }),
    );
  }

  const paperclippedIdCardsNode = (
    <PaperclippedIdCards
      sheet={sheet}
      previewSheet={previewSheet}
      systemShortLabel={systemMeta.shortLabel}
      issuedCards={issuedCards}
      unissuedStyles={unissuedStyles}
      canEdit={canEditActive}
      coreDirty={coreDirty}
      issuingStyle={issuingStyle}
      onInspectCard={onInspectCard}
      onIssueCard={(style) => void handleIssueCard(style)}
    />
  );

  const colophonLabel =
    dossierSystem === "cain"
      ? "CASTLE // DOCREF XX0015"
      : dossierSystem === "coc"
        ? "MISKATONIC ARCHIVES // 7E"
        : dossierSystem === "city_of_mist"
          ? `TARGET ARCHIVE // NO. ${draftCityOfMist.archiveNo}`
          : `${systemMeta.stampCode} // XID ${identity.serial}`;

  return (
    <section
      className={`phys-dossier-view${isEditing ? " is-editing" : " is-reading"}`}
      data-dossier-system={dossierSystem}
      data-dossier-mode={isEditing ? "edit" : "read"}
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

      <DossierBookSpread
        items={bookItems}
        resetKey={`${sheet.id}:${isEditing ? "edit" : "read"}`}
        system={dossierSystem}
        firstPageClip={paperclippedIdCardsNode}
        rightPageHeaderActions={
          isEditing ||
          canEditActive ||
          (effectiveRole === "gm" && !readOnly && sheet.kind !== "crew") ? (
            <>
              {!isEditing &&
                effectiveRole === "gm" &&
                !readOnly &&
                sheet.kind !== "crew" && (
                  <button
                    type="button"
                    className="phys-dossier-paper-btn"
                    onClick={() => void handleToggleVisibility()}
                  >
                    {sheet.visibility === "gm_only"
                      ? "公开给全队"
                      : "仅 GM 可见"}
                  </button>
                )}
              {!isEditing && canEditActive && (
                <button
                  type="button"
                  className="phys-dossier-paper-btn is-primary"
                  title="进入档案编辑页 (E)"
                  onClick={() => setEditing(true)}
                >
                  编辑
                </button>
              )}
              {isEditing && (
                <>
                  {unissuedStyles.length > 0 &&
                    unissuedStyles.map((style) => (
                      <button
                        key={style}
                        type="button"
                        className="phys-dossier-paper-btn"
                        disabled={Boolean(issuingStyle)}
                        onClick={() => void handleIssueCard(style)}
                      >
                        {issuingStyle === style
                          ? "签发中…"
                          : `+ 签发 ${getPcCardStyleLabel(style)}`}
                      </button>
                    ))}
                  <button
                    type="button"
                    className="phys-dossier-paper-btn"
                    disabled={uploadingPortrait}
                    onClick={() => portraitInputRef.current?.click()}
                  >
                    {uploadingPortrait ? "上传中…" : "更换立绘"}
                  </button>
                  <input
                    ref={portraitInputRef}
                    className="sr-only"
                    type="file"
                    accept="image/*"
                    aria-label="上传档案立绘"
                    onChange={(event) => void handlePortraitPick(event)}
                  />
                  {effectiveRole === "gm" &&
                    !readOnly &&
                    sheet.kind !== "crew" && (
                      <>
                        <button
                          type="button"
                          className="phys-dossier-paper-btn"
                          onClick={() => void handleToggleVisibility()}
                        >
                          {sheet.visibility === "gm_only"
                            ? "公开给全队"
                            : "仅 GM 可见"}
                        </button>
                        <button
                          type="button"
                          className={`phys-dossier-paper-btn is-danger${confirmDelete ? " is-confirm" : ""}`}
                          onClick={() => void handleDeleteDossier()}
                          onBlur={() => setConfirmDelete(false)}
                        >
                          {confirmDelete ? "确认删除档案" : "删除档案"}
                        </button>
                      </>
                    )}
                  {(coreDirty || gmNotesDirty) && (
                    <button
                      type="button"
                      className="phys-dossier-paper-btn"
                      onClick={handleCancelEdit}
                    >
                      放弃修改
                    </button>
                  )}
                  <button
                    type="button"
                    className={`phys-dossier-paper-btn is-primary${coreDirty || gmNotesDirty ? " is-dirty" : ""}`}
                    disabled={savingCore || (!coreDirty && !gmNotesDirty)}
                    onClick={() => void handleSaveCore()}
                  >
                    {savingCore
                      ? "保存中…"
                      : coreDirty || gmNotesDirty
                        ? "保存档案"
                        : justSavedCore
                          ? "已同步卡面"
                          : "已保存"}
                  </button>
                </>
              )}
            </>
          ) : null
        }
        colophonLabel={colophonLabel}
        jumpRequest={bookJumpRequest}
      />
    </section>
  );
}

const DOSSIER_SPREAD_PAGE_SIZE = 8;

interface DossierPilePose {
  x: number;
  y: number;
  rot: number;
  hoverX: number;
  hoverY: number;
  hoverRot: number;
}

const DOSSIER_PILE_POSES: readonly DossierPilePose[] = [
  { x: -20, y: 14, rot: -10.5, hoverX: -30, hoverY: 20, hoverRot: -13.8 },
  { x: 20, y: -11, rot: 8.6, hoverX: 30, hoverY: -17, hoverRot: 11.4 },
  { x: -12, y: -14, rot: 4.2, hoverX: -19, hoverY: -22, hoverRot: 6.4 },
  { x: 14, y: 11, rot: -5.8, hoverX: 22, hoverY: 17, hoverRot: -8.2 },
  { x: -2, y: -2, rot: 1.8, hoverX: -3, hoverY: -8, hoverRot: 0.4 },
];

const DOSSIER_SPREAD_TILTS = [-1.25, 0.85, -0.55, 1.1, 0.75, -1.05, 0.65, -0.8];

function dossierPileStyle(pose: DossierPilePose, depthIndex: number): CSSProperties {
  return {
    "--pile-x": `${pose.x}px`,
    "--pile-y": `${pose.y}px`,
    "--pile-rot": `${pose.rot}deg`,
    "--pile-hx": `${pose.hoverX}px`,
    "--pile-hy": `${pose.hoverY}px`,
    "--pile-hrot": `${pose.hoverRot}deg`,
    zIndex: depthIndex + 1,
  } as CSSProperties;
}

function CainTwinTriangleMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 12 20"
      fill="none"
      aria-hidden="true"
    >
      <polygon
        points="6,1 11,9 1,9"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <polygon points="1,11 11,11 6,19" fill="currentColor" />
    </svg>
  );
}

function CainCastleMark({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`phys-cain-castle-mark${compact ? " is-compact" : ""}`}
      aria-hidden="true"
    >
      <span className="phys-cain-castle-box">c</span>
      <span className="phys-cain-castle-word">CASTLE</span>
    </span>
  );
}

function CainCatTriangleScale({
  category,
  compact = false,
}: {
  category: CainCategory;
  compact?: boolean;
}) {
  return (
    <div
      className={`phys-dfolder-cain-cat${compact ? " is-compact" : ""}`}
      aria-label={`能级 CAT ${category}`}
      title={`CAT ${category} · ${getCainCategoryTitle(category)}`}
    >
      <span className="phys-dfolder-cain-cat-label">CAT</span>
      <div className="phys-dfolder-cain-cat-row" aria-hidden="true">
        {CAIN_CATEGORIES.map((cat) => {
          const active = cat === category;
          return (
            <span
              key={cat}
              className={`phys-dfolder-cain-tri${active ? " is-active" : ""}`}
            >
              <svg viewBox="0 0 24 21" aria-hidden="true">
                <polygon
                  points="12,1.5 22.8,19.8 1.2,19.8"
                  strokeWidth="1.45"
                />
              </svg>
              <span>{cat}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function PhysicalDossierFolder({
  sheet,
  compact = false,
  tabSlot = 0,
  interactive = false,
}: {
  sheet: SheetEnvelope;
  compact?: boolean;
  tabSlot?: number;
  interactive?: boolean;
}) {
  const { scene } = useTabletopLighting();
  const folderRef = useRef<HTMLElement>(null);
  const card = getIdCardIdentity(sheet);
  const system = resolveDossierSystem(sheet);
  const meta = getDossierSystemMeta(system);
  const cainData = system === "cain" ? extractSavedCainIdCard(sheet) : null;
  const cainBlasphemyThumb = cainData
    ? (CAIN_OBSIDIAN_ASSETS[cainData.blasphemy]?.thumb ?? null)
    : null;
  const cocData = system === "coc" ? extractSavedCocIdCard(sheet) : null;
  const cocDerived = cocData ? computeCocDerived(cocData) : null;
  const cocActiveStamp = cocData
    ? (COC_STATUS_STAMPS.find((stamp) => cocData.stamps[stamp.id]) ?? null)
    : null;
  const cityOfMistData =
    system === "city_of_mist" ? extractSavedCityOfMistDossier(sheet) : null;
  const isCain = system === "cain";
  const isCoc = system === "coc";
  const isCityOfMist = system === "city_of_mist";
  const tabStamp =
    system === "cain"
      ? "CASTLE"
      : system === "coc"
        ? cocData?.era === "modern"
          ? "BUREAU"
          : "ARKHAM"
        : system === "dnd"
          ? "GUILD"
          : system === "city_of_mist"
            ? "MIST"
          : "CASE";
  const coverIdLine = isCain
    ? cainData?.latinName?.trim()
      ? `${cainData.latinName.trim()} · ${card.serial}`
      : card.serial
    : isCoc
      ? [
          cocData?.latinName?.trim() || cocData?.occupation?.trim() || "",
          card.serial,
        ]
          .filter(Boolean)
          .join(" · ")
    : isCityOfMist
      ? [
          cityOfMistData?.mythosConcept?.trim() ||
            cityOfMistData?.alias?.trim() ||
            "",
          `NO. ${cityOfMistData?.archiveNo || card.serial}`,
        ]
          .filter(Boolean)
          .join(" · ")
    : `XID ${card.serial}`;
  const materialStyle = useMemo(
    () => getDossierMaterialStyle(system),
    [system],
  );

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (!interactive || prefersReducedMotion()) return;
    const el = folderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const fx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const fy = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const dx = fx - 0.5;
    const dy = fy - 0.5;
    const tiltX = (-dy * 11).toFixed(2);
    const tiltY = (dx * 13).toFixed(2);
    const mag = Math.min(1, Math.hypot(dx, dy) * 2.1).toFixed(3);
    el.style.setProperty("--fx", `${(fx * 100).toFixed(1)}%`);
    el.style.setProperty("--fy", `${(fy * 100).toFixed(1)}%`);
    el.style.setProperty("--dx", dx.toFixed(3));
    el.style.setProperty("--dy", dy.toFixed(3));
    el.style.setProperty("--tilt-x", `${tiltX}deg`);
    el.style.setProperty("--tilt-y", `${tiltY}deg`);
    el.style.setProperty("--tilt-mag", mag);
    el.classList.add("is-tilting");
    scene?.tabletopLighting?.repaintCards?.();
  }

  function handlePointerLeave() {
    if (!interactive) return;
    const el = folderRef.current;
    if (!el) return;
    el.classList.remove("is-tilting");
    el.style.setProperty("--tilt-x", "0deg");
    el.style.setProperty("--tilt-y", "0deg");
    el.style.setProperty("--tilt-mag", "0");
    el.style.setProperty("--dx", "0");
    el.style.setProperty("--dy", "0");
    scene?.tabletopLighting?.repaintCards?.();
  }

  return (
    <article
      ref={folderRef}
      className={`phys-dfolder${compact ? " is-compact" : ""}${interactive ? " is-interactive" : ""}`}
      data-dossier-system={system}
      data-tab-slot={tabSlot % 3}
      style={materialStyle}
      onPointerMove={interactive ? handlePointerMove : undefined}
      onPointerLeave={interactive ? handlePointerLeave : undefined}
    >
      <div className="phys-dfolder-back" aria-hidden="true">
        <span className="phys-dfolder-tab">
          <span className="phys-dfolder-tab-stamp">
            {tabStamp}
          </span>
          <span className="phys-dfolder-tab-serial">{card.serial}</span>
        </span>
      </div>

      <div className="phys-dfolder-insert" aria-hidden="true">
        <span className="phys-dfolder-insert-line" />
        <span className="phys-dfolder-insert-line is-short" />
      </div>

      <div className="phys-dfolder-front">
        <TabletopCardLightLayer surface="light" />
        <span className="phys-dfolder-sheen" aria-hidden="true" />
        <span className="phys-dfolder-spine" aria-hidden="true" />
        {isCain && (
          <div className="phys-dfolder-cain-auth" aria-hidden="true">
            <span>CASTLE // AUTHENTICATED · FORM C664</span>
            <span>AS ABOVE, SO BELOW · DOCREF XX0015</span>
          </div>
        )}
        {isCoc && (
          <div className="phys-dfolder-coc-auth" aria-hidden="true">
            <span>
              {cocData?.era === "modern"
                ? "BUREAU FIELD ARCHIVE // MODERN-7E"
                : "MISKATONIC ARCHIVES // FORM 1920-7E"}
            </span>
            <span>CALL OF CTHULHU · 7TH EDITION</span>
          </div>
        )}
        {isCain && cainBlasphemyThumb && (
          <img
            className="phys-dfolder-cain-watermark"
            src={cainBlasphemyThumb}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
          />
        )}
        {isCoc && (
          <img
            className="phys-dfolder-coc-watermark"
            src={COC_7E_ASSETS.arkhamEtching}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
          />
        )}
        {isCityOfMist && cityOfMistData && (
          <CityOfMistFolderCoverDecor
            dossier={cityOfMistData}
            compact={compact}
          />
        )}
        {isCain && (
          <img
            className={`phys-dfolder-cain-seal${card.privateCard ? " is-classified" : ""}`}
            src={CAIN_DOSSIER_RED_NOTCHED_SEAL_URL}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
          />
        )}
        {isCoc && cocActiveStamp && (
          <span
            className={`phys-dfolder-coc-stamp phys-dfolder-coc-stamp--${cocActiveStamp.tone}`}
            aria-hidden="true"
          >
            <b>{cocActiveStamp.zh}</b>
            <small>{cocActiveStamp.en}</small>
          </span>
        )}
        <div className="phys-dfolder-top">
          <div className="phys-dfolder-meta-strip">
            {isCain ? (
              <>
                <CainTwinTriangleMark className="phys-dfolder-cain-crest" />
                <span className="phys-dfolder-kicker">CASTLE // C664</span>
              </>
            ) : isCoc ? (
              <>
                <CocElderCrest className="phys-dfolder-coc-crest" />
                <span className="phys-dfolder-kicker">
                  {cocData?.era === "modern"
                    ? "BUREAU // MODERN"
                    : "ARKHAM // 1920s"}
                </span>
              </>
            ) : isCityOfMist ? (
              <>
                <CityOfMistSquareMark className="phys-dfolder-com-crest" />
                <span className="phys-dfolder-kicker">TARGET // ARCHIVE</span>
              </>
            ) : (
              <>
                <span className="phys-dfolder-kicker">
                  {system === "dnd" ? "GUILD // CHRONICLE" : "CASE FILE // GEN"}
                </span>
              </>
            )}
          </div>
          {card.privateCard && !isCain && (
            <span className="phys-dfolder-gm-stamp">GM 机密</span>
          )}
        </div>

        <div className="phys-dfolder-body">
          {card.privateCard && isCain && (
            <span className="phys-dfolder-gm-stamp">GM 机密</span>
          )}
          {card.portraitUrl && (
            <span className="phys-dfolder-photo" aria-hidden="true">
              <img
                src={card.portraitUrl}
                alt=""
                decoding="async"
                draggable={false}
              />
              {isCain && !compact && (
                <span className="phys-dfolder-photo-note">
                  do not cover eyes
                </span>
              )}
            </span>
          )}
          <div
            className={`phys-dfolder-title-block${card.portraitUrl ? " has-photo" : ""}`}
          >
            <strong className="phys-dfolder-name">{card.name}</strong>
            <span className="phys-dfolder-idline">{coverIdLine}</span>
            {isCoc && cocData?.occupation && !compact && (
              <span className="phys-dfolder-coc-occ">{cocData.occupation}</span>
            )}
          </div>
        </div>

        {isCain && cainData && (
          <div className="phys-dfolder-cain-scale-band">
            <CainCatTriangleScale
              category={cainData.category}
              compact={compact}
            />
          </div>
        )}

        {isCoc && cocData && cocDerived && (
          <div
            className={`phys-dfolder-coc-vitals${compact ? " is-compact" : ""}`}
            aria-hidden="true"
          >
            <span>
              <em>HP</em>
              <b>
                {cocDerived.hpCurrent}/{cocDerived.hpMax}
              </b>
            </span>
            <span className="is-san">
              <em>SAN</em>
              <b>{cocDerived.sanCurrent}</b>
            </span>
            <span>
              <em>MP</em>
              <b>{cocDerived.mpCurrent}</b>
            </span>
            <span>
              <em>LUCK</em>
              <b>{cocData.luck}</b>
            </span>
          </div>
        )}

        {isCityOfMist && cityOfMistData && (
          <CityOfMistFolderCoverBand
            dossier={cityOfMistData}
            compact={compact}
          />
        )}

        <div className="phys-dfolder-footer">
          {isCain && (
            <img
              className="phys-dfolder-cain-stamp"
              src={CAIN_DOSSIER_TEMERITY_STAMP_URL}
              alt=""
              aria-hidden="true"
              decoding="async"
              draggable={false}
            />
          )}
          <span className="phys-dfolder-foot-code">
            {isCain
              ? "FORM C664"
              : isCoc
                ? cocData?.era === "modern"
                  ? "FORM 7E-MOD"
                  : "FORM 1920-7E"
                : isCityOfMist
                  ? `NO. ${cityOfMistData?.archiveNo || card.serial}`
                : `NO. ${card.serial}`}
          </span>
          {system === "dnd" && (
            <span className="phys-dfolder-wax" aria-hidden="true" />
          )}
          {!isCain && !isCoc && !isCityOfMist && system !== "dnd" && (
            <span className="phys-dfolder-code">{card.code}</span>
          )}
          {isCain && <CainCastleMark compact={compact} />}
          {isCoc && cocData && (
            <CocArchiveMark era={cocData.era} compact={compact} />
          )}
          {isCityOfMist && <CityOfMistArchiveMark compact={compact} />}
        </div>
      </div>
    </article>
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
  initialCreateOpen = false,
  initialLibraryView = "piles",
  initialSystemFilter = "",
  initialKindFilter = "",
  initialQuery = "",
  initialLibraryPage = 0,
  targetSeq,
  onInspectCard,
  onReturnToCard,
  returnCardLabel = "← 返回证件",
}: {
  store: SheetStore;
  scene?: any;
  lighting?: any;
  userId: string;
  role: SheetRole;
  members: readonly SheetMemberOption[];
  demo: boolean;
  readOnly: boolean;
  onRoll: (
    payload: SheetRollPayload,
    returnContext?: DossierReturnContext,
  ) => void;
  onClose: () => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
  initialSheetId?: string | null;
  initialCreateOpen?: boolean;
  initialLibraryView?: "piles" | "spread";
  initialSystemFilter?: DossierSystemId | "";
  initialKindFilter?: SheetKind | "";
  initialQuery?: string;
  initialLibraryPage?: number;
  targetSeq?: number;
  onInspectCard?: (
    sheetId: string,
    cardId: string,
    returnContext: DossierReturnContext,
  ) => void;
  onReturnToCard?: () => void;
  returnCardLabel?: string;
}) {
  const dismissId = useId();
  const hasDismissStack = useHasDismissStackProvider();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pilesStageRef = useRef<HTMLDivElement | null>(null);
  const spreadGridRef = useRef<HTMLDivElement | null>(null);
  const hasPlayedInitialEntryRef = useRef(false);
  const pilesEntrySourceRef = useRef<"tabletop" | "spread" | "detail">(
    "tabletop",
  );
  const spreadOriginPointRef = useRef<{ x: number; y: number } | null>(null);
  const detailExitEditRef = useRef<(() => boolean) | null>(null);
  const prevTargetSeqRef = useRef<number | undefined>(targetSeq);
  const [detailEditing, setDetailEditing] = useState(false);
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(
    initialSheetId,
  );
  const [returnCardSheetId, setReturnCardSheetId] = useState<string | null>(
    onReturnToCard ? initialSheetId : null,
  );
  const [editOnOpenSheetId, setEditOnOpenSheetId] = useState<string | null>(
    null,
  );
  const [query, setQuery] = useState(initialQuery);
  const [systemFilter, setSystemFilter] = useState<DossierSystemId | "">(
    initialSystemFilter,
  );
  const [kindFilter, setKindFilter] = useState<SheetKind | "">(
    initialKindFilter,
  );
  const [libraryView, setLibraryView] = useState<"piles" | "spread">(
    initialLibraryView,
  );
  const [libraryPage, setLibraryPage] = useState(initialLibraryPage);
  const [pilesAnimSeq, setPilesAnimSeq] = useState(0);
  const [spreadAnimSeq, setSpreadAnimSeq] = useState(0);
  const [createOpen, setCreateOpen] = useState(
    Boolean(initialCreateOpen && !initialSheetId),
  );
  const [newKind, setNewKind] = useState<"pc" | "npc" | "danger">("pc");
  const [newSystem, setNewSystem] = useState<DossierSystemId>("cain");
  const [newName, setNewName] = useState("");
  const [newSubtitle, setNewSubtitle] = useState("");
  const [newVisibility, setNewVisibility] =
    useState<SheetVisibility>("gm_only");
  const [newIssueStyles, setNewIssueStyles] = useState<PcCardStyleKey[]>([]);
  const [createNotice, setCreateNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [creatingPresetId, setCreatingPresetId] = useState<string | null>(null);

  useEffect(() => {
    if (targetSeq === undefined || prevTargetSeqRef.current === targetSeq) {
      return;
    }
    prevTargetSeqRef.current = targetSeq;
    setDetailEditing(false);
    setEditOnOpenSheetId(null);
    setSelectedSheetId(initialSheetId);
    setReturnCardSheetId(onReturnToCard ? initialSheetId : null);
    setLibraryView(initialLibraryView);
    setSystemFilter(initialSystemFilter);
    setKindFilter(initialKindFilter);
    setQuery(initialQuery);
    setLibraryPage(initialLibraryPage);
    setCreateOpen(Boolean(initialCreateOpen && !initialSheetId));
  }, [
    targetSeq,
    initialSheetId,
    initialLibraryView,
    initialSystemFilter,
    initialKindFilter,
    initialQuery,
    initialLibraryPage,
    initialCreateOpen,
    onReturnToCard,
  ]);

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

  const filteredDossiers = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return cards.filter((sheet) => {
      const system = resolveDossierSystem(sheet);
      if (systemFilter && system !== systemFilter) return false;
      if (kindFilter && sheet.kind !== kindFilter) return false;
      if (!trimmed) return true;
      const card = getIdCardIdentity(sheet);
      const meta = getDossierSystemMeta(system);
      return `${card.name} ${card.serial} ${card.subtitle} ${card.intro} ${card.threatTag} ${meta.label} ${meta.stampCode}`
        .toLowerCase()
        .includes(trimmed);
    });
  }, [cards, query, systemFilter, kindFilter]);

  const dossiersBySystem = useMemo(() => {
    const buckets: Record<DossierSystemId, SheetEnvelope[]> = {
      generic: [],
      cain: [],
      coc: [],
      dnd: [],
      city_of_mist: [],
    };
    for (const sheet of cards) {
      buckets[resolveDossierSystem(sheet)].push(sheet);
    }
    return buckets;
  }, [cards]);

  const spreadPageCount = Math.max(
    1,
    Math.ceil(filteredDossiers.length / DOSSIER_SPREAD_PAGE_SIZE),
  );
  const currentSpreadPage = Math.min(libraryPage, spreadPageCount - 1);
  const pagedDossiers = useMemo(
    () =>
      filteredDossiers.slice(
        currentSpreadPage * DOSSIER_SPREAD_PAGE_SIZE,
        (currentSpreadPage + 1) * DOSSIER_SPREAD_PAGE_SIZE,
      ),
    [filteredDossiers, currentSpreadPage],
  );

  const selectedSheet = useMemo(
    () =>
      selectedSheetId
        ? (cards.find((sheet) => sheet.id === selectedSheetId) ?? null)
        : null,
    [cards, selectedSheetId],
  );

  useEffect(() => {
    if (!selectedSheet) {
      setDetailEditing(false);
      detailExitEditRef.current = null;
    }
  }, [selectedSheet]);

  useLayoutEffect(() => {
    if (
      exiting ||
      selectedSheet ||
      libraryView !== "piles" ||
      snapshot.loading ||
      prefersReducedMotion()
    ) {
      return;
    }
    const container = pilesStageRef.current;
    if (!container) return;
    const zones = Array.from(
      container.querySelectorAll<HTMLElement>(".phys-dossier-pile-zone"),
    );
    const pileCards = Array.from(
      container.querySelectorAll<HTMLElement>(".phys-dossier-pile-card"),
    );
    const empties = Array.from(
      container.querySelectorAll<HTMLElement>(".phys-dossier-pile-empty"),
    );
    const metas = Array.from(
      container.querySelectorAll<HTMLElement>(".phys-dossier-pile-meta"),
    );
    if (!pileCards.length && !empties.length && !metas.length) return;

    const isTabletopEntry =
      !hasPlayedInitialEntryRef.current &&
      pilesEntrySourceRef.current === "tabletop";
    hasPlayedInitialEntryRef.current = true;
    const entrySource = pilesEntrySourceRef.current;
    pilesEntrySourceRef.current = "detail";

    const baseDelay = isTabletopEntry ? 0.22 : 0.02;
    const stageRect = container.getBoundingClientRect();
    const slideDistance = isTabletopEntry
      ? Math.max(460, Math.min(760, stageRect.width * 0.56))
      : entrySource === "spread"
        ? 72
        : 48;

    tweenEngine.killTweensOf(pileCards);
    tweenEngine.killTweensOf(empties);
    tweenEngine.killTweensOf(metas);

    let soundTimer: number | null = null;
    if (pileCards.length) {
      container.classList.add("is-flying");
      let remaining = pileCards.length;
      if (isTabletopEntry) {
        soundTimer = window.setTimeout(() => {
          playSound("polaroid.shuffle", { volume: 0.18, pan: 0.26 });
        }, Math.round(baseDelay * 1000));
      } else {
        playSound("polaroid.shuffle", { volume: 0.12, pan: 0.12 });
      }

      zones.forEach((zone, zoneIdx) => {
        const zoneCards = Array.from(
          zone.querySelectorAll<HTMLElement>(".phys-dossier-pile-card"),
        );
        zoneCards.forEach((card, cardIdx) => {
          const poseX = Number(card.dataset.pileX ?? "0") || 0;
          const poseY = Number(card.dataset.pileY ?? "0") || 0;
          const poseRot = Number(card.dataset.pileRot ?? "0") || 0;
          const depthRatio =
            zoneCards.length > 1 ? cardIdx / (zoneCards.length - 1) : 1;
          const delay =
            baseDelay +
            zoneIdx * (isTabletopEntry ? 0.058 : 0.03) +
            cardIdx * (isTabletopEntry ? 0.032 : 0.02);
          const startX = isTabletopEntry
            ? poseX + slideDistance + zoneIdx * 36 + cardIdx * 18
            : poseX + (cardIdx - (zoneCards.length - 1) * 0.5) * 26;
          const startY = isTabletopEntry
            ? poseY - 26 - depthRatio * 14
            : poseY - 18;
          const startRot = isTabletopEntry
            ? poseRot + 11 + depthRatio * 5
            : poseRot + (cardIdx % 2 === 0 ? -5 : 5);
          tweenEngine.fromTo(
            card,
            {
              x: startX,
              y: startY,
              scale: isTabletopEntry ? 1.05 : 1.03,
              rotation: startRot,
            },
            {
              x: poseX,
              y: poseY,
              scale: 1,
              rotation: poseRot,
              duration: isTabletopEntry ? 0.5 : 0.34,
              delay,
              ease: "power3.out",
              clearProps: "transform",
              onComplete: () => {
                remaining -= 1;
                if (remaining <= 0) {
                  container.classList.remove("is-flying");
                  scene?.tabletopLighting?.repaintCards?.();
                }
              },
            },
          );
          tweenEngine.fromTo(
            card,
            { opacity: 0 },
            {
              opacity: 1,
              duration: isTabletopEntry ? 0.11 : 0.1,
              delay,
              ease: "power1.out",
              clearProps: "opacity",
            },
          );
        });
      });
    }

    if (empties.length) {
      empties.forEach((emptyEl, idx) => {
        const targetOpacity = Number.parseFloat(getComputedStyle(emptyEl).opacity) || 1;
        tweenEngine.fromTo(
          emptyEl,
          { opacity: 0, y: 12, scale: 0.985 },
          {
            opacity: targetOpacity,
            y: 0,
            scale: 1,
            duration: 0.32,
            delay: baseDelay + 0.14 + idx * 0.045,
            ease: "power2.out",
            clearProps: "transform,opacity",
          },
        );
      });
    }

    if (metas.length) {
      metas.forEach((metaEl, idx) => {
        const targetOpacity = Number.parseFloat(getComputedStyle(metaEl).opacity) || 1;
        tweenEngine.fromTo(
          metaEl,
          { opacity: 0, y: 10 },
          {
            opacity: targetOpacity,
            y: 0,
            duration: 0.3,
            delay: baseDelay + 0.16 + idx * 0.045,
            ease: "power2.out",
            clearProps: "transform,opacity",
          },
        );
      });
    }

    return () => {
      if (soundTimer !== null) window.clearTimeout(soundTimer);
      tweenEngine.killTweensOf(pileCards);
      tweenEngine.killTweensOf(empties);
      tweenEngine.killTweensOf(metas);
      container.classList.remove("is-flying");
    };
  }, [
    exiting,
    selectedSheet,
    libraryView,
    snapshot.loading,
    pilesAnimSeq,
  ]);

  useLayoutEffect(() => {
    if (
      exiting ||
      selectedSheet ||
      libraryView !== "spread" ||
      snapshot.loading ||
      prefersReducedMotion()
    ) {
      return;
    }
    const grid = spreadGridRef.current;
    if (!grid) return;
    const items = Array.from(
      grid.querySelectorAll<HTMLElement>(".phys-dossier-spread-item"),
    );
    if (!items.length) return;
    const origin = spreadOriginPointRef.current;
    spreadOriginPointRef.current = null;
    tweenEngine.killTweensOf(items);
    grid.classList.add("is-flying");
    let remaining = items.length;
    playSound("polaroid.shuffle", { volume: 0.14, pan: 0.08 });
    items.forEach((item, idx) => {
      const rect = item.getBoundingClientRect();
      const centerX = rect.left + rect.width * 0.5;
      const centerY = rect.top + rect.height * 0.5;
      const deltaX = origin
        ? Math.max(-520, Math.min(520, origin.x - centerX))
        : 120 + idx * 18;
      const deltaY = origin
        ? Math.max(-340, Math.min(340, origin.y - centerY))
        : -18;
      tweenEngine.fromTo(
        item,
        {
          x: deltaX,
          y: deltaY,
          scale: origin ? 0.78 : 0.96,
          rotation: origin ? (idx % 2 === 0 ? -7 : 7) : 4,
        },
        {
          x: 0,
          y: 0,
          scale: 1,
          rotation: 0,
          duration: 0.42,
          delay: Math.min(idx, 8) * 0.032,
          ease: "power3.out",
          clearProps: "transform",
          onComplete: () => {
            remaining -= 1;
            if (remaining <= 0) {
              grid.classList.remove("is-flying");
              scene?.tabletopLighting?.repaintCards?.();
            }
          },
        },
      );
      tweenEngine.fromTo(
        item,
        { opacity: 0 },
        {
          opacity: 1,
          duration: 0.11,
          delay: Math.min(idx, 8) * 0.032,
          ease: "power1.out",
          clearProps: "opacity",
        },
      );
    });
    return () => {
      tweenEngine.killTweensOf(items);
      grid.classList.remove("is-flying");
    };
  }, [
    exiting,
    selectedSheet,
    libraryView,
    snapshot.loading,
    spreadAnimSeq,
  ]);

  useLayoutEffect(() => {
    if (!exiting || prefersReducedMotion()) return;
    const stage = stageRef.current;
    if (!stage) return;
    const pilesContainer = pilesStageRef.current;
    const spreadGrid = spreadGridRef.current;

    if (pilesContainer) {
      const pileCards = Array.from(
        pilesContainer.querySelectorAll<HTMLElement>(".phys-dossier-pile-card"),
      );
      const labels = Array.from(
        pilesContainer.querySelectorAll<HTMLElement>(
          ".phys-dossier-pile-meta, .phys-dossier-pile-empty",
        ),
      );
      tweenEngine.killTweensOf(pileCards);
      tweenEngine.killTweensOf(labels);
      if (pileCards.length) {
        pilesContainer.classList.add("is-flying");
        playSound("polaroid.shuffle", { volume: 0.16, pan: 0.3 });
        const stageWidth = pilesContainer.getBoundingClientRect().width || 1100;
        const exitDist = Math.max(320, Math.min(520, stageWidth * 0.36));
        pileCards.forEach((card, idx) => {
          const poseX = Number(card.dataset.pileX ?? "0") || 0;
          const poseY = Number(card.dataset.pileY ?? "0") || 0;
          const poseRot = Number(card.dataset.pileRot ?? "0") || 0;
          const reverseIdx = pileCards.length - 1 - idx;
          const delay = Math.min(reverseIdx, 8) * 0.014;
          tweenEngine.to(card, {
            x: poseX + exitDist,
            y: poseY - 20,
            scale: 1.03,
            rotation: poseRot + 11,
            duration: 0.25,
            delay,
            ease: "power3.in",
          });
          tweenEngine.to(card, {
            opacity: 0,
            duration: 0.09,
            delay: delay + 0.16,
            ease: "power1.in",
          });
        });
      }
      if (labels.length) {
        tweenEngine.to(labels, {
          opacity: 0,
          y: 6,
          duration: 0.15,
          ease: "power2.in",
        });
      }
      return () => {
        tweenEngine.killTweensOf(pileCards);
        tweenEngine.killTweensOf(labels);
      };
    }

    if (spreadGrid) {
      const items = Array.from(
        spreadGrid.querySelectorAll<HTMLElement>(".phys-dossier-spread-item"),
      );
      tweenEngine.killTweensOf(items);
      if (items.length) {
        spreadGrid.classList.add("is-flying");
        playSound("polaroid.shuffle", { volume: 0.16, pan: 0.3 });
        items.forEach((item, idx) => {
          tweenEngine.to(item, {
            x: 260,
            y: -14,
            rotation: 6,
            duration: 0.23,
            delay: Math.min(idx, 6) * 0.014,
            ease: "power3.in",
          });
          tweenEngine.to(item, {
            opacity: 0,
            duration: 0.08,
            delay: Math.min(idx, 6) * 0.014 + 0.15,
            ease: "power1.in",
          });
        });
      }
      return () => {
        tweenEngine.killTweensOf(items);
      };
    }

    const body = stage.querySelector<HTMLElement>(".phys-dossier-overlay-body");
    if (body) {
      tweenEngine.killTweensOf(body);
      tweenEngine.to(body, {
        x: 36,
        opacity: 0,
        duration: 0.22,
        ease: "power2.in",
      });
      return () => {
        tweenEngine.killTweensOf(body);
      };
    }
  }, [exiting]);

  const createAllowedStyles = useMemo(
    () => getAllowedCardStylesForDossier(newSystem, newKind),
    [newSystem, newKind],
  );

  useEffect(() => {
    setNewIssueStyles((prev) =>
      prev.filter((style) => createAllowedStyles.includes(style)),
    );
  }, [createAllowedStyles]);

  const handleReturnToPiles = useCallback(() => {
    pilesEntrySourceRef.current = "spread";
    setPilesAnimSeq((seq) => seq + 1);
    setLibraryView("piles");
    setQuery("");
    setKindFilter("");
    setSystemFilter("");
    setLibraryPage(0);
  }, []);

  const canReturnToCard = Boolean(
    onReturnToCard &&
      selectedSheet &&
      returnCardSheetId &&
      selectedSheet.id === returnCardSheetId,
  );

  const handleStepBack = useCallback(() => {
    if (createOpen) {
      setCreateOpen(false);
      return;
    }
    if (selectedSheet) {
      if (detailExitEditRef.current?.()) {
        return;
      }
      if (canReturnToCard && onReturnToCard) {
        onReturnToCard();
        return;
      }
      setEditOnOpenSheetId(null);
      if (libraryView === "piles") {
        pilesEntrySourceRef.current = "detail";
        setPilesAnimSeq((seq) => seq + 1);
      }
      setSelectedSheetId(null);
      return;
    }
    if (libraryView === "spread") {
      handleReturnToPiles();
      return;
    }
    onClose();
  }, [
    createOpen,
    selectedSheet,
    canReturnToCard,
    onReturnToCard,
    libraryView,
    handleReturnToPiles,
    onClose,
  ]);

  useDismissStackEntry(
    `phys-dossier-overlay-${dismissId}`,
    820,
    hasDismissStack && !exiting,
    handleStepBack,
  );

  useEffect(() => {
    if (exiting || hasDismissStack) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleStepBack();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exiting, hasDismissStack, handleStepBack]);

  const tabletopLightingValue = useMemo(
    () => ({ scene, lighting }),
    [scene, lighting],
  );

  function toggleNewIssueStyle(style: PcCardStyleKey) {
    setNewIssueStyles((prev) =>
      prev.includes(style)
        ? prev.filter((item) => item !== style)
        : [...prev, style],
    );
  }

  async function handleCreateDossier() {
    if (creating) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      setCreateNotice("请输入新档案名称。");
      return;
    }
    setCreating(true);
    setCreateNotice("");
    try {
      const pluginCore = getSheetPluginCore(snapshot.ruleSystem);
      const coreData = buildCoreDataForDossier(newKind, newSystem, {
        initialCardStyles: newIssueStyles,
      });
      if (newSubtitle.trim()) {
        coreData.subtitle = newSubtitle.trim();
      }
      const created = await store.createSheet({
        kind: newKind,
        name: trimmed,
        visibility: newKind === "pc" ? "revealed" : newVisibility,
        coreData,
        modules: pluginCore.createDefaultModules(newKind),
      });
      setNewName("");
      setNewSubtitle("");
      setNewIssueStyles([]);
      setCreateOpen(false);
      store.selectSheet(created.id);
      setEditOnOpenSheetId(created.id);
      setSelectedSheetId(created.id);
    } catch {
      setCreateNotice("创建档案失败，请稍后重试。");
    } finally {
      setCreating(false);
    }
  }

  async function handleImportPresetDossier(
    preset: CharacterDossierPresetOption,
  ) {
    if (creating) return;
    setCreating(true);
    setCreatingPresetId(preset.id);
    setCreateNotice("");
    try {
      const created = await store.createSheet(preset.buildInput());
      setCreateOpen(false);
      store.selectSheet(created.id);
      setEditOnOpenSheetId(null);
      setSelectedSheetId(created.id);
    } catch {
      setCreateNotice("导入预设档案失败，请稍后重试。");
    } finally {
      setCreating(false);
      setCreatingPresetId(null);
    }
  }

  const stageStyle: CSSProperties = indentRect
    ? ({
        left: `${indentRect.left}px`,
        top: `${indentRect.top}px`,
        width: `${indentRect.width}px`,
        height: `${indentRect.height}px`,
        right: "auto",
        bottom: "auto",
        borderRadius: `${indentRect.radius}px`,
        ...trayTopBarCssVars(indentRect),
      } as CSSProperties)
    : trayTopBarCssVars(null);

  const selectedSystemMeta = selectedSheet
    ? getDossierSystemMeta(resolveDossierSystem(selectedSheet))
    : null;

  const stepAttr = selectedSheet ? "dossier" : "library";

  const backButtonLabel = createOpen
    ? "← 返回档案总库"
    : selectedSheet
      ? detailEditing
        ? "← 退出编辑"
        : canReturnToCard
          ? returnCardLabel
          : libraryView === "spread"
            ? systemFilter
              ? `← 返回 ${getDossierSystemMeta(systemFilter).shortLabel} 卷宗`
              : "← 返回卷宗列表"
            : "← 返回档案总库"
      : libraryView === "spread"
        ? "← 返回档案堆"
        : "← 返回台面";

  const closeButtonAriaLabel = createOpen
    ? "取消建档"
    : selectedSheet
      ? detailEditing
        ? "退出编辑"
        : canReturnToCard
          ? "返回证件"
          : libraryView === "spread"
            ? "返回上一级"
            : "返回档案总库"
      : libraryView === "spread"
        ? "返回档案堆"
        : "关闭档案";

  return (
    <div
      ref={stageRef}
      className={`in-frame-stage phys-dossier-overlay-stage${indentRect ? " projected" : ""}${exiting ? " exiting" : ""}`}
      data-dossier-overlay="true"
      data-dossier-step={stepAttr}
      style={stageStyle}
      role="dialog"
      aria-modal="true"
      aria-label={
        selectedSheet
          ? `${selectedSheet.name} 角色档案`
          : "丝印档案总库"
      }
      onPointerDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <header className="in-frame-corners phys-dossier-corners">
        <div className="phys-dossier-corners-left">
          <button
            type="button"
            className="in-frame-back"
            onClick={handleStepBack}
          >
            {backButtonLabel}
          </button>
        </div>
        {selectedSheet && selectedSystemMeta ? (
          <span className="phys-dossier-corners-tag">
            {selectedSystemMeta.stampCode} //{" "}
            {getIdCardIdentity(selectedSheet).serial}
          </span>
        ) : (
          <span className="phys-dossier-corners-title">
            {libraryView === "spread" && systemFilter
              ? `档案总库 · ${getDossierSystemMeta(systemFilter).shortLabel}`
              : "档案总库"}
          </span>
        )}
        <div className="phys-dossier-corners-right">
          {!selectedSheet &&
            effectiveRole === "gm" &&
            !readOnly && (
              <button
                type="button"
                className={`phys-dossier-create-toggle${createOpen ? " is-open" : ""}`}
                aria-expanded={createOpen}
                onClick={() => setCreateOpen((prev) => !prev)}
              >
                {createOpen ? "收起建档" : "+ 新建档案"}
              </button>
            )}
          <button
            type="button"
            className="in-frame-close"
            aria-label={closeButtonAriaLabel}
            onClick={handleStepBack}
          >
            <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M2.2 2.2L9.8 9.8M9.8 2.2L2.2 9.8"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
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
                onRoll={(payload) =>
                  onRoll(payload, {
                    sheetId: selectedSheet.id,
                    libraryView,
                    systemFilter,
                    kindFilter,
                    query,
                    libraryPage: currentSpreadPage,
                  })
                }
                onBackToLibrary={() => {
                  setDetailEditing(false);
                  setEditOnOpenSheetId(null);
                  setSelectedSheetId(null);
                }}
                onInspectCard={
                  onInspectCard
                    ? (sheetId, cardId) =>
                        onInspectCard(sheetId, cardId, {
                          sheetId,
                          libraryView,
                          systemFilter,
                          kindFilter,
                          query,
                          libraryPage: currentSpreadPage,
                        })
                    : undefined
                }
                onDeleted={() => {
                  setDetailEditing(false);
                  setEditOnOpenSheetId(null);
                  setSelectedSheetId(null);
                }}
                initialEditing={editOnOpenSheetId === selectedSheet.id}
                onEditingChange={setDetailEditing}
                exitEditRef={detailExitEditRef}
              />
            ) : (
              <div
                className="phys-dossier-library"
                data-dossier-library="true"
              >
                {createOpen && effectiveRole === "gm" && !readOnly && (
                  <form
                    className="phys-dossier-create-panel"
                    aria-label="新建角色档案"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleCreateDossier();
                    }}
                  >
                    <div className="phys-dossier-create-head">
                      <div>
                        <span className="phys-dossier-eyebrow">
                          NEW DOSSIER // 先建档案 · 按需签发同系证件
                        </span>
                        <strong>新建丝印档案卷宗</strong>
                      </div>
                      <button
                        type="button"
                        className="phys-stage-drawer-toggle"
                        onClick={() => setCreateOpen(false)}
                      >
                        取消
                      </button>
                    </div>

                    {createNotice && (
                      <p className="tray-inline-error" role="alert">
                        {createNotice}
                      </p>
                    )}

                    <div className="phys-dossier-create-row">
                      <span className="phys-dossier-create-label">档案类型</span>
                      <div className="phys-dossier-chip-row" role="group" aria-label="档案类型">
                        {(
                          [
                            { value: "pc", label: "玩家角色（PC）" },
                            { value: "npc", label: "NPC 档案" },
                            { value: "danger", label: "危险因素" },
                          ] as const
                        ).map((item) => (
                          <button
                            key={item.value}
                            type="button"
                            className={`phys-dossier-chip${newKind === item.value ? " is-active" : ""}`}
                            aria-pressed={newKind === item.value}
                            onClick={() => {
                              setNewKind(item.value);
                              if (item.value === "pc") {
                                setNewVisibility("revealed");
                              } else {
                                setNewSystem("generic");
                              }
                            }}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {newKind === "pc" && (
                      <div className="phys-dossier-create-row">
                        <span className="phys-dossier-create-label">
                          所属体系（决定档案风格与可签发证件范围）
                        </span>
                        <div
                          className="phys-dossier-system-grid"
                          role="radiogroup"
                          aria-label="档案体系"
                        >
                          {DOSSIER_SYSTEM_LIST.map((sys) => {
                            const active = newSystem === sys.id;
                            return (
                              <button
                                key={sys.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                data-system-option={sys.id}
                                className={`phys-dossier-system-card${active ? " is-active" : ""}`}
                                onClick={() => setNewSystem(sys.id)}
                              >
                                <span className="phys-dossier-system-stamp">
                                  {sys.stampCode}
                                </span>
                                <strong>{sys.label}</strong>
                                <small>{sys.tagline}</small>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="phys-card-edit-grid-2">
                      <label className="sheet-field phys-ruled-field">
                        <span>档案名称</span>
                        <input
                          type="text"
                          aria-label="新档案名称"
                          value={newName}
                          maxLength={60}
                          placeholder="输入角色姓名或实体代号…"
                          onChange={(event) => setNewName(event.target.value)}
                        />
                      </label>
                      <label className="sheet-field phys-ruled-field">
                        <span>身份 / 头衔（可选）</span>
                        <input
                          type="text"
                          aria-label="新档案身份"
                          value={newSubtitle}
                          maxLength={32}
                          placeholder="例如：驱魔人 / 调查员 / 边境游侠"
                          onChange={(event) => setNewSubtitle(event.target.value)}
                        />
                      </label>
                    </div>

                    {newKind !== "pc" && (
                      <div className="phys-dossier-create-row">
                        <span className="phys-dossier-create-label">可见范围</span>
                        <div className="phys-dossier-chip-row">
                          {(
                            [
                              { value: "gm_only", label: "仅 GM 可见" },
                              { value: "revealed", label: "对全队公开" },
                            ] as const
                          ).map((item) => (
                            <button
                              key={item.value}
                              type="button"
                              className={`phys-dossier-chip${newVisibility === item.value ? " is-active" : ""}`}
                              aria-pressed={newVisibility === item.value}
                              onClick={() => setNewVisibility(item.value)}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="phys-dossier-create-row">
                      <span className="phys-dossier-create-label">
                        建档时同步签发证件（可选 · 可稍后在档案页增发）
                      </span>
                      <div className="phys-dossier-chip-row" role="group" aria-label="初始签发证件">
                        {createAllowedStyles.map((style) => {
                          const checked = newIssueStyles.includes(style);
                          return (
                            <button
                              key={style}
                              type="button"
                              className={`phys-dossier-chip${checked ? " is-active" : ""}`}
                              aria-pressed={checked}
                              onClick={() => toggleNewIssueStyle(style)}
                            >
                              {checked ? "✓ " : "+ "}
                              {getPcCardStyleLabel(style)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="phys-dossier-create-foot">
                      <button
                        type="submit"
                        className="phys-stage-save-btn is-dirty"
                        disabled={creating}
                      >
                        {creating && !creatingPresetId
                          ? "建档中…"
                          : newIssueStyles.length > 0
                            ? `创建档案并签发 ${newIssueStyles.length} 张证件`
                            : "仅创建档案（稍后制证）"}
                      </button>

                      {newKind === "pc" && (
                        <div className="phys-dossier-preset-strip">
                          <span>快捷导入示范档案（含对应体系证件）：</span>
                          {CHARACTER_DOSSIER_PRESETS.map((preset) => {
                            const busy = creatingPresetId === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                className={`phys-dossier-chip${preset.system === newSystem ? " is-active" : ""}`}
                                disabled={creating}
                                title={preset.summary}
                                onClick={() =>
                                  void handleImportPresetDossier(preset)
                                }
                              >
                                {busy
                                  ? `导入中：${preset.label}`
                                  : `${
                                      preset.system === "city_of_mist"
                                        ? "迷雾之城 · "
                                        : preset.system === "coc"
                                          ? "CoC 7e · "
                                          : "CAIN · "
                                    }${preset.label}`}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </form>
                )}

                <div className="phys-dossier-library-bar">
                  <div className="phys-dossier-library-nav">
                    {libraryView === "spread" ? (
                      <button
                        type="button"
                        className="phys-dossier-back-pile-btn"
                        onClick={handleReturnToPiles}
                      >
                        ← 返回档案堆
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="phys-dossier-back-pile-btn"
                        disabled={cards.length === 0}
                        onClick={() => {
                          spreadOriginPointRef.current = null;
                          setSpreadAnimSeq((seq) => seq + 1);
                          setSystemFilter("");
                          setLibraryPage(0);
                          setLibraryView("spread");
                        }}
                      >
                        摊开全部卷宗（{cards.length}）→
                      </button>
                    )}
                  </div>
                  <div className="phys-dossier-library-filters">
                    <input
                      type="search"
                      className="phys-scanner-search"
                      aria-label="检索档案"
                      placeholder="检索姓名 / 编号 / 身份…"
                      value={query}
                      onChange={(event) => {
                        const next = event.target.value;
                        setQuery(next);
                        setLibraryPage(0);
                        if (next.trim() && libraryView === "piles") {
                          setLibraryView("spread");
                        }
                      }}
                    />
                    {libraryView === "spread" && (
                      <>
                        <select
                          aria-label="按体系筛选档案"
                          className="phys-dossier-select"
                          value={systemFilter}
                          onChange={(event) => {
                            setSystemFilter(
                              event.target.value as DossierSystemId | "",
                            );
                            setLibraryPage(0);
                          }}
                        >
                          <option value="">全部体系</option>
                          {DOSSIER_SYSTEM_LIST.map((sys) => (
                            <option key={sys.id} value={sys.id}>
                              {sys.shortLabel}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="按角色类型筛选档案"
                          className="phys-dossier-select"
                          value={kindFilter}
                          onChange={(event) => {
                            setKindFilter(
                              event.target.value as SheetKind | "",
                            );
                            setLibraryPage(0);
                          }}
                        >
                          <option value="">全部类型</option>
                          {Object.entries(ID_CARD_KINDS).map(([value, info]) => (
                            <option key={value} value={value}>
                              {info.label}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </div>
                </div>

                {snapshot.loading && (
                  <p className="phys-scanner-empty" role="status">
                    正在读取档案总库…
                  </p>
                )}

                {!snapshot.loading && libraryView === "piles" && (
                  <div
                    ref={pilesStageRef}
                    className="phys-dossier-piles-stage"
                    data-dossier-piles="true"
                  >
                    {DOSSIER_SYSTEM_LIST.map((sys) => {
                      const list = dossiersBySystem[sys.id];
                      const pileItems = list
                        .slice(0, DOSSIER_PILE_POSES.length)
                        .reverse();
                      const canCreateHere =
                        list.length === 0 && effectiveRole === "gm" && !readOnly;
                      return (
                        <button
                          key={sys.id}
                          type="button"
                          className="phys-dossier-pile-zone"
                          data-pile-system={sys.id}
                          aria-label={
                            list.length > 0
                              ? `翻开 ${sys.label} 档案堆（${list.length} 卷）`
                              : `${sys.label} 暂无卷宗`
                          }
                          onClick={(event) => {
                            if (list.length > 0) {
                              const stackEl = event.currentTarget.querySelector<HTMLElement>(
                                ".phys-dossier-pile-stack",
                              );
                              const rect = (
                                stackEl ?? event.currentTarget
                              ).getBoundingClientRect();
                              spreadOriginPointRef.current = {
                                x: rect.left + rect.width * 0.5,
                                y: rect.top + rect.height * 0.5,
                              };
                              setSpreadAnimSeq((seq) => seq + 1);
                              setSystemFilter(sys.id);
                              setKindFilter("");
                              setQuery("");
                              setLibraryPage(0);
                              setLibraryView("spread");
                            } else if (canCreateHere) {
                              setNewKind("pc");
                              setNewSystem(sys.id);
                              setCreateOpen(true);
                            }
                          }}
                        >
                          <div
                            className="phys-dossier-pile-stack"
                            aria-hidden="true"
                          >
                            {pileItems.length > 0 ? (
                              pileItems.map((sheet, idx) => {
                                const poseIndex =
                                  DOSSIER_PILE_POSES.length -
                                  pileItems.length +
                                  idx;
                                const pose =
                                  DOSSIER_PILE_POSES[Math.max(0, poseIndex)] ??
                                  DOSSIER_PILE_POSES[0];
                                return (
                                  <div
                                    key={sheet.id}
                                    className="phys-dossier-pile-card"
                                    data-dossier-id={sheet.id}
                                    data-dossier-system={sys.id}
                                    data-pile-x={pose.x}
                                    data-pile-y={pose.y}
                                    data-pile-rot={pose.rot}
                                    style={dossierPileStyle(pose, idx)}
                                  >
                                    <PhysicalDossierFolder
                                      sheet={sheet}
                                      compact
                                      tabSlot={idx}
                                    />
                                  </div>
                                );
                              })
                            ) : (
                              <div className="phys-dossier-pile-empty">
                                <strong>暂无{sys.shortLabel}卷宗</strong>
                                <span>
                                  {canCreateHere
                                    ? "点击此处直接建档"
                                    : "等待主持人建档归入"}
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="phys-dossier-pile-meta">
                            <strong>{sys.shortLabel}</strong>
                            <span>{list.length} 卷</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {!snapshot.loading && libraryView === "spread" && (
                  <>
                    {filteredDossiers.length === 0 ? (
                      <div className="phys-scanner-empty">
                        <strong>
                          {cards.length === 0 ? "档案总库为空" : "没有匹配的档案"}
                        </strong>
                        <p>
                          {cards.length === 0
                            ? "点击右上角「+ 新建档案」选择体系建档，再按需签发同系实体 PVC 证件。"
                            : "切换体系筛选或换一个关键词试试。"}
                        </p>
                      </div>
                    ) : (
                      <div className="phys-dossier-spread-stage">
                        <div
                          ref={spreadGridRef}
                          className="phys-dossier-spread-grid"
                        >
                          {pagedDossiers.map((sheet, idx) => {
                            const card = getIdCardIdentity(sheet);
                            const system = resolveDossierSystem(sheet);
                            const meta = getDossierSystemMeta(system);
                            const tilt =
                              DOSSIER_SPREAD_TILTS[
                                idx % DOSSIER_SPREAD_TILTS.length
                              ];
                            return (
                              <button
                                key={sheet.id}
                                type="button"
                                className="phys-dossier-spread-item"
                                data-dossier-id={sheet.id}
                                data-dossier-system={system}
                                style={{ "--folder-tilt": `${tilt}deg` } as CSSProperties}
                                aria-label={`打开${meta.label}档案：${card.name}`}
                                onClick={() => setSelectedSheetId(sheet.id)}
                              >
                                <PhysicalDossierFolder
                                  sheet={sheet}
                                  tabSlot={idx}
                                  interactive
                                />
                              </button>
                            );
                          })}
                        </div>

                        {spreadPageCount > 1 && (
                          <footer
                            className="phys-dossier-spread-pager"
                            aria-label="档案分页"
                          >
                            <button
                              type="button"
                              className="phys-dossier-pager-btn"
                              aria-label="上一页档案"
                              disabled={currentSpreadPage <= 0}
                              onClick={() =>
                                setLibraryPage((prev) => Math.max(0, prev - 1))
                              }
                            >
                              ‹
                            </button>
                            <span className="phys-dossier-pager-info">
                              {currentSpreadPage + 1} / {spreadPageCount}
                            </span>
                            <button
                              type="button"
                              className="phys-dossier-pager-btn"
                              aria-label="下一页档案"
                              disabled={currentSpreadPage >= spreadPageCount - 1}
                              onClick={() =>
                                setLibraryPage((prev) =>
                                  Math.min(spreadPageCount - 1, prev + 1),
                                )
                              }
                            >
                              ›
                            </button>
                          </footer>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </TabletopLightingProvider>
        </PhysicalSheetProvider>
      </div>
    </div>
  );
}
