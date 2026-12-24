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
  type ComponentType,
  type CSSProperties,
  type DragEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { gsap } from "../../../shared/motion.js";
import { playSound } from "../../audio/audioEngine.js";
import { normalizePortraitImage } from "../data/portraitImage";

const tweenEngine = gsap as any;
import {
  CAIN_BLASPHEMIES,
  CAIN_CATEGORIES,
  CAIN_LATIN_NAME_MAX_LENGTH,
  extractSavedCainIdCard,
  getCainBlasphemy,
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
import { normalizeCocDossier } from "../domain/cocDossier";
import {
  extractSavedCityOfMistDossier,
  mergeCityOfMistDossierIntoCoreData,
  type CityOfMistDossierData,
} from "../domain/cityOfMistDossier";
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
import {
  CHARACTER_DOSSIER_PRESETS,
  type CharacterDossierPresetOption,
} from "../domain/characterPresets";
import {
  buildCoreDataForDossier,
  DOSSIER_SYSTEM_LIST,
  flattenIssuedCards,
  getAllowedCardStylesForDossier,
  getDossierSystemMeta,
  issueCardIntoCoreData,
  projectIssuedCardSheet,
  resolveDossierSystem,
  resolveIssuedCards,
  revokeCardFromCoreData,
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
  getSheetPlugin,
  getSheetPluginCore,
  type SheetPluginViewProps,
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
  preloadCainBlasphemyArt,
} from "./cainAssetPreload";
import {
  CAIN_DOSSIER_RED_NOTCHED_SEAL_URL,
  CAIN_DOSSIER_TEMERITY_STAMP_URL,
} from "./cainDossierAssets";
import { CAIN_OBSIDIAN_ASSETS } from "./cainObsidianAssets";
import { getDossierMaterialStyle } from "./dossierMaterialAssets";
import { PhysicalPvcIdCard } from "./PhysicalPvcIdCard";
import { PhysicalSheetProvider } from "./physicalSheetContext";
import { TabletopCardLightLayer } from "./TabletopCardLightLayer";
import {
  TabletopLightingProvider,
  useTabletopLighting,
} from "./tabletopLightingContext";
import { COC_7E_ASSETS, DND_2024_ASSETS } from "./trpgCardAssets";
import {
  CocArchiveMark,
  CocDossierBriefMetrics,
  CocDossierEditSections,
  CocDossierReadSheet,
  CocElderCrest,
} from "./CocDossierSections";
import {
  CityOfMistArchiveMark,
  CityOfMistDossierEditSections,
  CityOfMistDossierReadSheet,
  CityOfMistFolderCoverBand,
  CityOfMistFolderCoverDecor,
  CityOfMistSquareMark,
} from "./CityOfMistDossierSections";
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

export interface DossierReturnContext {
  sheetId: string;
  browseMode: "library" | "scanner";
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
  onBackToLibrary,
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
  const [editing, setEditing] = useState(initialEditing);
  const [savingCore, setSavingCore] = useState(false);
  const [justSavedCore, setJustSavedCore] = useState(false);
  const [savingGmNotes, setSavingGmNotes] = useState(false);
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [issuingStyle, setIssuingStyle] = useState<PcCardStyleKey | null>(null);
  const [revokingCardId, setRevokingCardId] = useState<string | null>(null);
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
  const selectedDraftBlasphemy = useMemo(
    () => getCainBlasphemy(draftCain.blasphemy),
    [draftCain.blasphemy],
  );
  const cocDerived = useMemo(() => computeCocDerived(draftCoc), [draftCoc]);
  const cocDossier = useMemo(
    () => normalizeCocDossier(draftCoc.dossier),
    [draftCoc.dossier],
  );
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

  const hasCardStyleDetails =
    sheet.kind === "pc" && dossierSystem !== "generic";
  const isCocPcEditing =
    isEditing &&
    dossierSystem === "coc" &&
    sheet.kind === "pc" &&
    canEditActive;
  const hasGenericAttributes =
    Object.keys(normalized.modules.generic_attributes.items).length > 0;
  const showGenericModuleSection =
    !isCocPcEditing &&
    !(dossierSystem === "coc" && sheet.kind === "pc" && !hasGenericAttributes);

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
      setLocalNotice("档案已保存并同步至已签发证件。");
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
    exitEditRef.current = isEditing
      ? () => {
          cancelEditRef.current();
          return true;
        }
      : null;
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
      setLocalNotice("档案立绘已更新并同步至所有已签发证件。");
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
      const { coreData, alreadyIssued } = issueCardIntoCoreData(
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
      setLocalNotice(
        alreadyIssued
          ? `${getPcCardStyleLabel(style)}已签发。`
          : `已签发「${getPcCardStyleLabel(style)}」，并收录至归档盒。`,
      );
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

  async function handleRevokeCard(cardId: string, style: PcCardStyleKey) {
    if (!canEditActive || revokingCardId) return;
    setRevokingCardId(cardId);
    setLocalNotice("");
    try {
      const mergedSheet: SheetEnvelope = coreDirty
        ? buildPhysicalPreviewSheet(sheet, draftCore)
        : sheet;
      const coreData = revokeCardFromCoreData(mergedSheet, cardId);
      const portraitPath = activeIsSecretMode
        ? (sheet.secretOverlay?.secretPortraitPath ?? null)
        : sheet.portraitPath;
      await store.saveCore(sheet.id, {
        name: draftName.trim() || sheet.name,
        portraitPath,
        coreData,
        expectedVersion: sheet.version,
      });
      setLocalNotice(`已吊销「${getPcCardStyleLabel(style)}」（档案本体已保留）。`);
    } catch {
      setLocalNotice("吊销证件失败，请重试。");
    } finally {
      setRevokingCardId(null);
    }
  }

  async function handleToggleVisibility() {
    if (effectiveRole !== "gm" || readOnly || sheet.kind === "crew") return;
    const nextVis: SheetVisibility =
      sheet.visibility === "gm_only" ? "revealed" : "gm_only";
    try {
      await store.revealSheet(sheet.id, nextVis);
      setLocalNotice(
        nextVis === "revealed" ? "档案已对全队公开。" : "档案已转为仅 GM 可见。",
      );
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

      <header className="phys-dossier-topbar">
        <div className="phys-dossier-topbar-left">
          <div className="phys-dossier-title-group">
            <span className="phys-dossier-eyebrow">
              {dossierSystem === "cain" ? (
                <>
                  <CainTwinTriangleMark className="phys-cain-eyebrow-crest" />
                  <span>
                    CASTLE // FORM C664 · DOCREF XX0015 · XID {identity.serial}
                  </span>
                </>
              ) : dossierSystem === "coc" ? (
                <>
                  <CocElderCrest className="phys-coc-eyebrow-crest" />
                  <span>
                    {draftCoc.era === "modern"
                      ? `BUREAU CASE FILE // MODERN-7E · CASE ${identity.serial}`
                      : `MISKATONIC ARCHIVES // FORM 1920-7E · CASE ${identity.serial}`}
                  </span>
                </>
              ) : dossierSystem === "city_of_mist" ? (
                <>
                  <CityOfMistSquareMark className="phys-com-eyebrow-mark" />
                  <span>
                    TARGET ARCHIVE // CITY OF MIST · NO.{" "}
                    {draftCityOfMist.archiveNo} · XID {identity.serial}
                  </span>
                </>
              ) : (
                <>
                  {systemMeta.stampCode} // XID {identity.serial}
                </>
              )}
              {` · ${ID_CARD_KINDS[sheet.kind].label}`}
              {ownerName ? ` · 归属 ${ownerName}` : ""}
              {isEditing ? " · 编辑中" : ""}
            </span>
            <h2
              className="phys-dossier-name"
              title={!isEditing && canEditActive ? "双击进入编辑页" : undefined}
              onDoubleClick={() => {
                if (!isEditing && canEditActive) setEditing(true);
              }}
            >
              {draftName.trim() || previewSheet.name}
              {(draftSubtitle || savedCore.subtitle) && (
                <span className="phys-dossier-sub">
                  {" "}
                  · {isEditing ? draftSubtitle : savedCore.subtitle}
                </span>
              )}
            </h2>
          </div>
        </div>
        <div className="phys-dossier-topbar-right">
          {!isEditing &&
            effectiveRole === "gm" &&
            !readOnly &&
            sheet.kind !== "crew" && (
              <button
                type="button"
                className="phys-stage-drawer-toggle"
                onClick={() => void handleToggleVisibility()}
              >
                {sheet.visibility === "gm_only" ? "公开给全队" : "仅 GM 可见"}
              </button>
            )}
          {!isEditing && canEditActive && (
            <button
              type="button"
              className="phys-stage-save-btn is-dirty phys-dossier-edit-trigger"
              title="进入档案编辑页 (E)"
              onClick={() => setEditing(true)}
            >
              编辑
            </button>
          )}
          {isEditing && (
            <>
              <button
                type="button"
                className="phys-stage-drawer-toggle"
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
            </>
          )}
          {isEditing &&
            effectiveRole === "gm" &&
            !readOnly &&
            sheet.kind !== "crew" && (
            <>
              <button
                type="button"
                className="phys-stage-drawer-toggle"
                onClick={() => void handleToggleVisibility()}
              >
                {sheet.visibility === "gm_only" ? "公开给全队" : "仅 GM 可见"}
              </button>
              <button
                type="button"
                className={`phys-stage-drawer-toggle${confirmDelete ? " is-danger" : ""}`}
                onClick={() => void handleDeleteDossier()}
                onBlur={() => setConfirmDelete(false)}
              >
                {confirmDelete ? "确认删除档案" : "删除档案"}
              </button>
            </>
          )}
          {isEditing && (
            <>
              <button
                type="button"
                className="phys-stage-drawer-toggle"
                onClick={handleCancelEdit}
              >
                {coreDirty || gmNotesDirty ? "放弃修改" : "完成"}
              </button>
              <button
                type="button"
                className={`phys-stage-save-btn${coreDirty || gmNotesDirty ? " is-dirty" : ""}`}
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
        </div>
      </header>

      <div
        className={`phys-dossier-grid${isCocPcEditing ? " phys-dossier-grid--coc-edit" : ""}`}
      >
        <div
          className={`phys-dossier-main${isCocPcEditing ? " phys-dossier-main--coc-edit" : ""}`}
        >
          {!isEditing &&
            !(dossierSystem === "city_of_mist" && sheet.kind === "pc") && (
            <section
              className="phys-dossier-block phys-dossier-brief-sheet"
              aria-label="档案说明摘要"
            >
              <div className="phys-dossier-brief-layout">
                <div className="phys-dossier-brief-photo-col">
                  <div
                    className={`phys-dossier-brief-photo${identity.portraitUrl ? "" : " is-empty"}`}
                  >
                    {identity.portraitUrl ? (
                      <img
                        src={identity.portraitUrl}
                        alt={`${previewSheet.name} 档案证件照`}
                        decoding="async"
                        draggable={false}
                      />
                    ) : (
                      <span className="phys-dossier-brief-photo-empty">
                        {dossierSystem === "cain" ? "NO PHOTO" : "暂无立绘"}
                      </span>
                    )}
                    {dossierSystem === "cain" && (
                      <span className="phys-dossier-brief-photo-caption">
                        do not cover eyes when affixing photo
                      </span>
                    )}
                    {dossierSystem === "coc" && (
                      <span className="phys-dossier-brief-photo-caption">
                        {draftCoc.era === "modern"
                          ? "BUREAU FIELD CREDENTIAL // 7E"
                          : "INVESTIGATOR DOSSIER // 1920s"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="phys-dossier-brief-spec">
                  <div className="sheet-section-head phys-section-head phys-dossier-brief-head">
                    <span>
                      {dossierSystem === "cain"
                        ? "REGISTERED EXORCIST · 驱魔人档案说明"
                        : dossierSystem === "coc"
                          ? "INVESTIGATOR LEDGER · CoC 7e 调查员档案"
                          : `${systemMeta.label} · 档案说明`}
                    </span>
                    <em className="phys-dossier-sync-badge">
                      自动同步至证件卡面
                    </em>
                  </div>

                  <dl className="phys-dossier-spec-grid">
                    <div className="phys-dossier-spec-cell">
                      <dt>归档编号</dt>
                      <dd>XID {identity.serial}</dd>
                    </div>
                    <div className="phys-dossier-spec-cell">
                      <dt>规则体系</dt>
                      <dd>{systemMeta.label}</dd>
                    </div>
                    <div className="phys-dossier-spec-cell">
                      <dt>身份 / 头衔</dt>
                      <dd>
                        {savedCore.subtitle || ID_CARD_KINDS[sheet.kind].label}
                      </dd>
                    </div>
                    <div className="phys-dossier-spec-cell">
                      <dt>阅览权限</dt>
                      <dd>
                        {sheet.visibility === "gm_only"
                          ? "GM 绝密档案"
                          : ownerName
                            ? `公开 · 归属 ${ownerName}`
                            : "全队公开"}
                      </dd>
                    </div>
                    {dossierSystem === "cain" && draftCain.latinName && (
                      <div className="phys-dossier-spec-cell">
                        <dt>外文代号</dt>
                        <dd>{draftCain.latinName}</dd>
                      </div>
                    )}
                    {dossierSystem === "coc" && sheet.kind === "pc" && (
                      <>
                        <div className="phys-dossier-spec-cell">
                          <dt>调查员职业</dt>
                          <dd>{draftCoc.occupation || "调查员"}</dd>
                        </div>
                        <div className="phys-dossier-spec-cell">
                          <dt>年代 / 年龄与性别</dt>
                          <dd>
                            {draftCoc.era === "modern"
                              ? "现代局证"
                              : "1920s 经典"}{" "}
                            · {draftCoc.age}岁
                            {draftCoc.genderOrPronoun
                              ? ` · ${draftCoc.genderOrPronoun}`
                              : ""}
                          </dd>
                        </div>
                        {(draftCoc.residence || cocDossier.birthplace) &&
                          (() => {
                            const residence = draftCoc.residence.trim();
                            const birthplace = cocDossier.birthplace.trim();
                            const locations =
                              residence &&
                              birthplace &&
                              residence.toLowerCase() ===
                                birthplace.toLowerCase()
                                ? [residence]
                                : [residence, birthplace].filter(Boolean);
                            return (
                              <div className="phys-dossier-spec-cell">
                                <dt>居住地 / 出身地</dt>
                                <dd>{locations.join(" · ")}</dd>
                              </div>
                            );
                          })()}
                        {draftCoc.latinName && (
                          <div className="phys-dossier-spec-cell">
                            <dt>外文姓名</dt>
                            <dd>{draftCoc.latinName}</dd>
                          </div>
                        )}
                      </>
                    )}
                    {sheet.kind === "danger" && savedCore.threatTag && (
                      <div className="phys-dossier-spec-cell is-danger">
                        <dt>风险标记</dt>
                        <dd>{savedCore.threatTag}</dd>
                      </div>
                    )}
                  </dl>

                  {dossierSystem === "cain" && sheet.kind === "pc" && (
                    <div className="phys-dossier-cain-brief">
                      <div className="phys-dossier-cain-cat-summary">
                        <div className="phys-dossier-cain-cat-meta">
                          <span>CATEGORY RATING SYSTEM</span>
                          <strong>
                            CAT {draftCain.category} ·{" "}
                            {getCainCategoryTitle(draftCain.category)}
                          </strong>
                        </div>
                        <CainCatTriangleScale category={draftCain.category} />
                      </div>

                      <div className="phys-dossier-cain-blsph-card">
                        <img
                          className="phys-dossier-cain-blsph-thumb"
                          src={
                            CAIN_OBSIDIAN_ASSETS[selectedDraftBlasphemy.id]
                              .thumb
                          }
                          alt=""
                          aria-hidden="true"
                          decoding="async"
                          draggable={false}
                        />
                        <div className="phys-dossier-cain-blsph-info">
                          <div className="phys-dossier-cain-blsph-top">
                            <strong>
                              {selectedDraftBlasphemy.roman}{" "}
                              {selectedDraftBlasphemy.zh} ·{" "}
                              {selectedDraftBlasphemy.en}
                            </strong>
                            <span>
                              {selectedDraftBlasphemy.source} · p.
                              {selectedDraftBlasphemy.page}
                            </span>
                          </div>
                          <p className="phys-dossier-cain-blsph-ability">
                            {selectedDraftBlasphemy.ability}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {dossierSystem === "coc" && sheet.kind === "pc" && (
                    <CocDossierBriefMetrics
                      investigatorName={draftName.trim() || previewSheet.name}
                      coc={draftCoc}
                      derived={cocDerived}
                      onRoll={onRoll}
                    />
                  )}

                  {dossierSystem === "dnd" && sheet.kind === "pc" && (
                    <div className="phys-dossier-trpg-brief">
                      <div className="phys-dossier-trpg-stat-row">
                        <span>
                          LV {dndDerived.level} {dndDerived.species.zh} ·{" "}
                          {dndDerived.cls.zh}
                        </span>
                        <span>
                          背景：
                          {DND_BACKGROUNDS.find(
                            (item) => item.id === draftDnd.backgroundId,
                          )?.zh ?? draftDnd.backgroundId}
                        </span>
                        <span>AC {dndDerived.ac}</span>
                        <span>
                          HP {dndDerived.hpCurrent}/{dndDerived.hpMax}
                        </span>
                        <span>PB +{dndDerived.pb}</span>
                        <span>先攻 {formatSignedMod(dndDerived.init)}</span>
                        <span>速度 {dndDerived.speed}ft</span>
                        <span>被动察觉 {dndDerived.passivePerception}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {!isEditing &&
            !(dossierSystem === "city_of_mist" && sheet.kind === "pc") && (
            <section
              className="phys-intro-wrap phys-dossier-intro-block phys-dossier-narrative"
              aria-label="档案说明与背景"
            >
              <div className="sheet-section-head phys-section-head">
                <span>档案正文与背景记录</span>
                {canEditActive && (
                  <button
                    type="button"
                    className="phys-dossier-inline-edit-link"
                    onClick={() => setEditing(true)}
                  >
                    编辑档案
                  </button>
                )}
              </div>
              {savedCore.intro?.trim() ? (
                <div
                  className="phys-dossier-narrative-body"
                  title={canEditActive ? "双击进入编辑页" : undefined}
                  onDoubleClick={() => {
                    if (canEditActive) setEditing(true);
                  }}
                >
                  {savedCore.intro
                    .split(/\n+/)
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .map((paragraph, idx) => (
                      <p key={idx}>{paragraph}</p>
                    ))}
                </div>
              ) : (
                <p className="phys-intro-readonly phys-dossier-narrative-empty">
                  暂无档案背景说明
                  {canEditActive
                    ? "，点击右上角「编辑」补充人物经历与档案备注。"
                    : "。"}
                </p>
              )}
            </section>
          )}

          {!isEditing && dossierSystem === "coc" && sheet.kind === "pc" && (
            <CocDossierReadSheet
              investigatorName={draftName.trim() || previewSheet.name}
              coc={draftCoc}
              derived={cocDerived}
              canEdit={canEditActive}
              onRequestEdit={() => setEditing(true)}
              onRoll={onRoll}
            />
          )}

          {!isEditing &&
            dossierSystem === "city_of_mist" &&
            sheet.kind === "pc" && (
              <CityOfMistDossierReadSheet
                characterName={draftName.trim() || previewSheet.name}
                subtitle={savedCore.subtitle || ID_CARD_KINDS[sheet.kind].label}
                serial={identity.serial}
                portraitUrl={identity.portraitUrl}
                intro={savedCore.intro || ""}
                ownerName={ownerName}
                isGmOnly={sheet.visibility === "gm_only"}
                dossier={draftCityOfMist}
                canEdit={canEditActive}
                onRequestEdit={() => setEditing(true)}
                onRoll={onRoll}
              />
            )}

          {isCocPcEditing && (
            <CocDossierEditSections
              draftCoc={draftCoc}
              cocDerived={cocDerived}
              onChangeDraftCoc={(updater) => {
                setDraftCoc(updater);
                setJustSavedCore(false);
              }}
              identityFields={{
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
              }}
            />
          )}

          {isEditing && !isCocPcEditing && (
            <section
              className="phys-dossier-block phys-dossier-identity-strip"
              aria-label="档案基本身份"
            >
              <div className="phys-card-edit-grid-2">
                <label className="sheet-field phys-ruled-field">
                  <span>{sheet.kind === "pc" || sheet.kind === "npc" ? "姓名" : "名称"}</span>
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
                      void store.assignOwner(
                        sheet.id,
                        event.target.value || null,
                      );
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
          )}

          {showGenericModuleSection && (
            <section className="sheet-module-section phys-module-section phys-dossier-block">
              <div className="sheet-section-head phys-section-head">
                <span>属性与掷骰</span>
                <span className="sheet-rule-badge">{pluginCore.label}</span>
              </div>
              {plugin &&
                (() => {
                  const PluginView = (
                    isEditing ? plugin.FullView : plugin.CompactView
                  ) as ComponentType<SheetPluginViewProps>;
                  return (
                    <PluginView
                      key={`${sheet.id}-${isEditing ? "edit" : "read"}`}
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
          )}

          {isEditing && hasCardStyleDetails && !isCocPcEditing && (
            <div className="phys-dossier-block">
              <section
                className="sheet-core-section phys-core-section phys-dossier-sync-section"
                aria-label="规则档案参数"
              >
                <div className="sheet-section-head phys-section-head phys-dossier-sync-head">
                  <span>
                    {systemMeta.label} · 规则档案参数
                  </span>
                  <em className="phys-dossier-sync-badge">
                    自动同步至证件卡面
                  </em>
                </div>

                {canEditActive ? (
                  <div className="sheet-core-grid phys-ledger-grid">
                    {dossierSystem === "cain" && (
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
                                    <svg
                                      className="phys-cain-cat-btn-tri"
                                      viewBox="0 0 32 28"
                                      aria-hidden="true"
                                    >
                                      <polygon
                                        points="16,2 30,26 2,26"
                                        fill={active ? "currentColor" : "none"}
                                        stroke="currentColor"
                                        strokeWidth="1.6"
                                      />
                                    </svg>
                                    <span className="phys-cain-cat-btn-num">
                                      {category}
                                    </span>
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

                    {dossierSystem === "city_of_mist" && (
                      <CityOfMistDossierEditSections
                        draft={draftCityOfMist}
                        onChangeDraft={(updater) => {
                          setDraftCityOfMist(updater);
                          setJustSavedCore(false);
                        }}
                        onApplyPresetIdentity={({ name, subtitle, intro }) => {
                          setDraftName(name);
                          setDraftSubtitle(subtitle);
                          setDraftIntro(intro);
                          setJustSavedCore(false);
                        }}
                      />
                    )}

                    {dossierSystem === "dnd" && (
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

          {isEditing && !isCocPcEditing && (
            <section
              className="phys-intro-wrap phys-dossier-intro-block"
              aria-label="人物简介与背景"
            >
              <div className="sheet-section-head phys-section-head">
                <span>人物简介与背景</span>
              </div>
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
            </section>
          )}

          {dossierSystem === "cain" && (
            <footer className="phys-cain-detail-colophon" aria-hidden="true">
              <CainCastleMark compact />
              <span className="phys-cain-colophon-motto">
                AS ABOVE, SO BELOW · DOCREF XX0015
              </span>
            </footer>
          )}
        </div>

        <aside className="phys-dossier-side">
          <div
            className="phys-dossier-sync-card-wrap phys-dossier-issue-panel"
            data-issued-cards-panel="true"
          >
            <div className="phys-dossier-sync-card-head">
              <span>
                已签发证件 · {systemMeta.shortLabel}（{issuedCards.length}）
              </span>
              <em>{coreDirty ? "预览更新" : "同系实时同步"}</em>
            </div>

            {issuedCards.length === 0 ? (
              <div className="phys-dossier-issue-empty">
                <strong>尚未签发实体证件</strong>
                <p>
                  此档案当前未生成任何 PVC 证件；仅可签发「{systemMeta.label}」体系下卡样。
                </p>
              </div>
            ) : (
              <div className="phys-dossier-issued-list">
                {issuedCards.map((card) => {
                  const projected = projectIssuedCardSheet(previewSheet, card);
                  const revoking = revokingCardId === card.cardId;
                  return (
                    <div
                      key={card.cardId}
                      className="phys-dossier-issued-item"
                      data-issued-style={card.style}
                    >
                      <button
                        type="button"
                        className="phys-dossier-mini-card-btn"
                        aria-label={`端详已签发的${getPcCardStyleLabel(card.style)}`}
                        title={
                          onInspectCard
                            ? "点击前往归档盒 360° 端详与导出"
                            : "已同步实体证件预览"
                        }
                        onClick={() => {
                          if (onInspectCard) {
                            onInspectCard(sheet.id, card.cardId);
                          } else {
                            onBackToLibrary();
                          }
                        }}
                      >
                        <PhysicalPvcIdCard
                          sheet={projected}
                          interactive
                          previewDraft={coreDirty}
                        />
                      </button>
                      <div className="phys-dossier-issued-meta">
                        <span className="phys-dossier-issued-style">
                          {getPcCardStyleLabel(card.style)}
                        </span>
                        <div className="phys-dossier-issued-actions">
                          {onInspectCard && (
                            <button
                              type="button"
                              className="phys-dossier-mini-action"
                              onClick={() => onInspectCard(sheet.id, card.cardId)}
                            >
                              360° 端详
                            </button>
                          )}
                          {isEditing && (
                            <button
                              type="button"
                              className="phys-dossier-mini-action phys-dossier-mini-action--danger"
                              disabled={revoking}
                              onClick={() =>
                                void handleRevokeCard(card.cardId, card.style)
                              }
                            >
                              {revoking ? "吊销中…" : "吊销"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {canEditActive && unissuedStyles.length > 0 && (
              <div
                className="phys-dossier-issue-bar"
                role="group"
                aria-label="签发同系实体证件"
              >
                {unissuedStyles.map((style) => {
                  const busy = issuingStyle === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      className="phys-dossier-issue-btn"
                      disabled={Boolean(issuingStyle)}
                      onClick={() => void handleIssueCard(style)}
                    >
                      {busy
                        ? `签发中：${getPcCardStyleLabel(style)}`
                        : `+ 签发 ${getPcCardStyleLabel(style)}`}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {effectiveRole === "gm" && !readOnly && sheet.kind !== "crew" && (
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
                  <textarea
                    aria-label="GM 机密备注"
                    rows={5}
                    value={draftGmNotes}
                    maxLength={800}
                    placeholder="暗线弱点、幕后动机或未公开提示（玩家不可见）…"
                    onChange={(event) => setDraftGmNotes(event.target.value)}
                  />
                ) : (
                  <p className="phys-gm-sealed-readonly">
                    {readGmNotes(sheet).trim() ||
                      "暂无 GM 机密备注（仅主持人可见，点击编辑可补充暗线提示）。"}
                  </p>
                )}
              </section>
            </div>
          )}
        </aside>
      </div>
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
  initialMode = "library",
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
  initialMode?: "library" | "scanner";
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
  const scanTimerRef = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pilesStageRef = useRef<HTMLDivElement | null>(null);
  const spreadGridRef = useRef<HTMLDivElement | null>(null);
  const hasPlayedInitialEntryRef = useRef(false);
  const pilesEntrySourceRef = useRef<"tabletop" | "spread" | "tab" | "detail">(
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
  const [browseMode, setBrowseMode] = useState<"library" | "scanner">(
    initialMode,
  );
  const [scanningInstanceKey, setScanningInstanceKey] = useState<string | null>(
    null,
  );
  const [dragOverSlot, setDragOverSlot] = useState(false);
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
    setBrowseMode(initialMode);
    setLibraryView(initialLibraryView);
    setSystemFilter(initialSystemFilter);
    setKindFilter(initialKindFilter);
    setQuery(initialQuery);
    setLibraryPage(initialLibraryPage);
    setCreateOpen(Boolean(initialCreateOpen && !initialSheetId));
  }, [
    targetSeq,
    initialSheetId,
    initialMode,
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
  const issuedCardInstances = useMemo(
    () => flattenIssuedCards(snapshot.sheets, effectiveRole),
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

  const filteredScanCards = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return issuedCardInstances;
    return issuedCardInstances.filter((instance) => {
      const card = getIdCardIdentity(instance.projectedSheet);
      const meta = getDossierSystemMeta(instance.system);
      return `${card.name} ${card.serial} ${card.subtitle} ${card.intro} ${card.threatTag} ${meta.label} ${getPcCardStyleLabel(instance.style)}`
        .toLowerCase()
        .includes(trimmed);
    });
  }, [issuedCardInstances, query]);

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
      browseMode !== "library" ||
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
    pilesEntrySourceRef.current = "tab";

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
    browseMode,
    libraryView,
    snapshot.loading,
    pilesAnimSeq,
  ]);

  useLayoutEffect(() => {
    if (
      exiting ||
      selectedSheet ||
      browseMode !== "library" ||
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
    browseMode,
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

  const scanningInstance = useMemo(
    () =>
      scanningInstanceKey
        ? (issuedCardInstances.find(
            (item) => item.instanceKey === scanningInstanceKey,
          ) ?? null)
        : null,
    [issuedCardInstances, scanningInstanceKey],
  );

  const createAllowedStyles = useMemo(
    () => getAllowedCardStylesForDossier(newSystem, newKind),
    [newSystem, newKind],
  );

  useEffect(() => {
    setNewIssueStyles((prev) =>
      prev.filter((style) => createAllowedStyles.includes(style)),
    );
  }, [createAllowedStyles]);

  useEffect(() => {
    return () => {
      if (scanTimerRef.current !== null) {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, []);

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
      if (browseMode === "library" && libraryView === "piles") {
        pilesEntrySourceRef.current = "detail";
        setPilesAnimSeq((seq) => seq + 1);
      }
      setSelectedSheetId(null);
      return;
    }
    if (browseMode === "library" && libraryView === "spread") {
      handleReturnToPiles();
      return;
    }
    onClose();
  }, [
    createOpen,
    selectedSheet,
    canReturnToCard,
    onReturnToCard,
    browseMode,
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

  function triggerScan(instanceKeyOrSheetId: string) {
    const target =
      issuedCardInstances.find(
        (item) => item.instanceKey === instanceKeyOrSheetId,
      ) ??
      issuedCardInstances.find(
        (item) => item.sheetId === instanceKeyOrSheetId,
      );
    if (!target) return;
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (prefersReducedMotion()) {
      setScanningInstanceKey(null);
      setSelectedSheetId(target.sheetId);
      return;
    }
    setScanningInstanceKey(target.instanceKey);
    scanTimerRef.current = window.setTimeout(() => {
      scanTimerRef.current = null;
      setScanningInstanceKey(null);
      setSelectedSheetId(target.sheetId);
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
    const droppedKey =
      event.dataTransfer.getData("text/veilboard-card-key") ||
      event.dataTransfer.getData("text/veilboard-sheet-id") ||
      event.dataTransfer.getData("text/plain");
    if (droppedKey) {
      triggerScan(droppedKey.trim());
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

  const scanningSerial = scanningInstance
    ? getIdCardIdentity(scanningInstance.projectedSheet).serial
    : "";

  const selectedSystemMeta = selectedSheet
    ? getDossierSystemMeta(resolveDossierSystem(selectedSheet))
    : null;

  const stepAttr = selectedSheet
    ? "dossier"
    : browseMode === "scanner"
      ? "scanner"
      : "library";

  const backButtonLabel = createOpen
    ? "← 返回档案总库"
    : selectedSheet
      ? detailEditing
        ? "← 退出编辑"
        : canReturnToCard
          ? returnCardLabel
          : browseMode === "scanner"
            ? "← 返回刷卡速查"
            : libraryView === "spread"
              ? systemFilter
                ? `← 返回 ${getDossierSystemMeta(systemFilter).shortLabel} 卷宗`
                : "← 返回卷宗列表"
              : "← 返回档案总库"
      : browseMode === "library" && libraryView === "spread"
        ? "← 返回档案堆"
        : "← 返回台面";

  const closeButtonAriaLabel = createOpen
    ? "取消建档"
    : selectedSheet
      ? detailEditing
        ? "退出编辑"
        : canReturnToCard
          ? "返回证件"
          : browseMode === "scanner"
            ? "返回刷卡速查"
            : libraryView === "spread"
              ? "返回上一级"
              : "返回档案总库"
      : browseMode === "library" && libraryView === "spread"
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
          : browseMode === "scanner"
            ? "刷卡调档"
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
          <div
            className="phys-dossier-mode-switch"
            role="tablist"
            aria-label="档案入口模式"
          >
            <button
              type="button"
              role="tab"
              aria-selected={browseMode === "library"}
              className={`phys-dossier-mode-tab${browseMode === "library" ? " is-active" : ""}`}
              onClick={() => {
                if (browseMode !== "library") {
                  pilesEntrySourceRef.current = "tab";
                  setPilesAnimSeq((seq) => seq + 1);
                }
                setBrowseMode("library");
              }}
            >
              档案总库
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={browseMode === "scanner"}
              className={`phys-dossier-mode-tab${browseMode === "scanner" ? " is-active" : ""}`}
              onClick={() => {
                setCreateOpen(false);
                setBrowseMode("scanner");
              }}
            >
              刷卡速查
            </button>
          </div>
        )}
        <div className="phys-dossier-corners-right">
          {!selectedSheet &&
            browseMode === "library" &&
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
                    browseMode,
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
                          browseMode,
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
            ) : browseMode === "library" ? (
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
            ) : (
              <div className="phys-scanner-stage">
                <section
                  className={`phys-scanner-slot${dragOverSlot ? " is-drag-over" : ""}${scanningInstance ? " is-scanning" : ""}`}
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

                  {scanningInstance ? (
                    <div className="phys-scanner-seated-card">
                      <PhysicalPvcIdCard
                        sheet={scanningInstance.projectedSheet}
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
                      已签发证件 ·{" "}
                      {String(filteredScanCards.length).padStart(2, "0")}
                    </span>
                    {issuedCardInstances.length > 0 && (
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
                  {!snapshot.loading && issuedCardInstances.length === 0 && (
                    <div className="phys-scanner-empty">
                      <strong>暂无可扫描的证件</strong>
                      <p>
                        先在「档案总库」中新建档案并签发同系证件，即可在此刷卡调阅角色档案。
                      </p>
                    </div>
                  )}
                  {!snapshot.loading &&
                    issuedCardInstances.length > 0 &&
                    filteredScanCards.length === 0 && (
                      <div className="phys-scanner-empty">
                        <strong>没有匹配的证件</strong>
                        <p>换一个关键词试试。</p>
                      </div>
                    )}

                  {filteredScanCards.length > 0 && (
                    <div className="phys-scanner-grid">
                      {filteredScanCards.map((instance) => {
                        const card = getIdCardIdentity(instance.projectedSheet);
                        return (
                          <button
                            key={instance.instanceKey}
                            type="button"
                            draggable
                            className="phys-scanner-card-btn"
                            data-scan-sheet-id={instance.sheetId}
                            data-scan-card-id={instance.cardId}
                            aria-label={`刷卡调取${card.name}（${getPcCardStyleLabel(instance.style)}）的角色档案`}
                            disabled={Boolean(scanningInstanceKey)}
                            onDragStart={(event) => {
                              event.dataTransfer.setData(
                                "text/veilboard-card-key",
                                instance.instanceKey,
                              );
                              event.dataTransfer.setData(
                                "text/veilboard-sheet-id",
                                instance.sheetId,
                              );
                              event.dataTransfer.setData(
                                "text/plain",
                                instance.instanceKey,
                              );
                              event.dataTransfer.effectAllowed = "move";
                            }}
                            onClick={() => triggerScan(instance.instanceKey)}
                          >
                            <PhysicalPvcIdCard
                              sheet={instance.projectedSheet}
                              interactive={!scanningInstanceKey}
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
