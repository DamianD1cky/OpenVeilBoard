import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ComponentType,
} from "react";
import { normalizePortraitImage } from "../data/portraitImage";
import {
  getSheetPlugin,
  getSheetPluginCore,
  type SheetPluginViewProps,
  type SheetRollPayload,
} from "../domain/pluginRegistry";
import {
  PC_CARD_STYLE_OPTIONS,
  buildCoreDataForCardStyle,
  type PcCardStyleKey,
} from "../domain/cardStyle";
import {
  CAIN_CATEGORIES,
  extractSavedCainIdCard,
  getCainCategoryTitle,
  mergeCainIdCardIntoCoreData,
  type CainIdCardDraft,
} from "../domain/cainIdCard";
import {
  CHARACTER_CARD_PRESETS,
  type CharacterCardPresetOption,
} from "../domain/characterPresets";
import {
  buildPhysicalPreviewSheet,
  hasCoreDraftChanges,
} from "../domain/physicalPreview";
import { sheetErrorText, type SheetStore } from "../domain/sheetStore";
import type {
  ModulePatchOp,
  SheetCoreData,
  SheetEnvelope,
  SheetRole,
  SheetRuleSystemId,
  SheetVisibility,
} from "../domain/types";
import "../plugins/genericPlugin";
import { PvcIdCard } from "./PvcIdCard";
import { downloadIdCardPng } from "./exportIdCardImage";

export interface SheetMemberOption {
  userId: string;
  name: string;
  role: string;
}

export const SHEET_ROLE_BADGE: Record<SheetRole, string> = {
  gm: "GM",
  player: "PL",
  observer: "OBS",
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

function displayCoreFields(sheet: SheetEnvelope) {
  if (sheet.visibility === "gm_only") {
    const secretCore = sheet.secretOverlay?.secretCore ?? {};
    return {
      name: typeof secretCore.name === "string" ? secretCore.name : sheet.name,
      intro: typeof secretCore.intro === "string" ? secretCore.intro : "",
      subtitle:
        typeof secretCore.subtitle === "string" ? secretCore.subtitle : "",
      threatTag:
        typeof secretCore.threatTag === "string" ? secretCore.threatTag : "",
      gmNotes:
        typeof secretCore.gmNotes === "string" ? secretCore.gmNotes : "",
    };
  }
  const secretCore = sheet.secretOverlay?.secretCore ?? {};
  return {
    name: sheet.name,
    intro: typeof sheet.coreData.intro === "string" ? sheet.coreData.intro : "",
    subtitle:
      typeof sheet.coreData.subtitle === "string"
        ? sheet.coreData.subtitle
        : "",
    threatTag:
      typeof sheet.coreData.threatTag === "string"
        ? sheet.coreData.threatTag
        : "",
    gmNotes: typeof secretCore.gmNotes === "string" ? secretCore.gmNotes : "",
  };
}

export function SheetSettingsPopover({
  store,
  effectiveRole,
  demo,
  readOnly,
  surface = "default",
}: {
  store: SheetStore;
  effectiveRole: SheetRole;
  demo: boolean;
  readOnly: boolean;
  surface?: "default" | "tabletop";
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  if (surface === "tabletop") {
    return (
      <div
        className="tray-overlay-form sheet-tray-form"
        role="region"
        aria-label="角色卡设置"
      >
        {effectiveRole === "gm" && !readOnly && (
          <label className="tray-form-field">
            <span>房间规则系统</span>
            <select
              value={snapshot.ruleSystem}
              onChange={(event) => {
                const nextRule = event.target.value as SheetRuleSystemId;
                void store.setRuleSystem(nextRule);
              }}
            >
              <option value="generic">通用角色卡（Phase 1）</option>
              <option value="city_of_mist">迷雾之城（预留兼容）</option>
            </select>
          </label>
        )}
        {demo && (
          <div
            className={`tray-form-field${effectiveRole === "gm" && !readOnly ? " tray-overlay-divider" : ""}`}
          >
            <span>Demo 视角预览</span>
            <div className="tray-pill-row" role="group" aria-label="Demo 视角预览">
              {(["gm", "player", "observer"] as const).map((previewRole) => (
                <button
                  key={previewRole}
                  type="button"
                  className="tray-chip"
                  aria-pressed={effectiveRole === previewRole}
                  onClick={() => void store.setPreviewRole(previewRole)}
                >
                  {previewRole === "gm"
                    ? "GM"
                    : previewRole === "player"
                      ? "玩家"
                      : "旁观者"}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="sheet-popover" role="region" aria-label="角色卡设置">
      {effectiveRole === "gm" && !readOnly && (
        <label className="sheet-field">
          <span>房间规则系统</span>
          <select
            value={snapshot.ruleSystem}
            onChange={(event) => {
              const nextRule = event.target.value as SheetRuleSystemId;
              void store.setRuleSystem(nextRule);
            }}
          >
            <option value="generic">通用角色卡（Phase 1）</option>
            <option value="city_of_mist">迷雾之城（预留兼容）</option>
          </select>
        </label>
      )}
      {demo && (
        <div className="sheet-field">
          <span>Demo 视角预览</span>
          <div className="sheet-seg-row">
            {(["gm", "player", "observer"] as const).map((previewRole) => (
              <button
                key={previewRole}
                type="button"
                className={`sheet-seg-btn ${effectiveRole === previewRole ? "is-active" : ""}`}
                onClick={() => void store.setPreviewRole(previewRole)}
              >
                {previewRole === "gm"
                  ? "GM"
                  : previewRole === "player"
                    ? "玩家"
                    : "旁观者"}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function SheetCreatePopover({
  store,
  onCreated,
  surface = "default",
}: {
  store: SheetStore;
  onCreated: (sheetId: string) => void;
  surface?: "default" | "tabletop";
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const pluginCore = getSheetPluginCore(snapshot.ruleSystem);
  const [newKind, setNewKind] = useState<"pc" | "npc" | "danger">("pc");
  const [newCardStyle, setNewCardStyle] = useState<PcCardStyleKey>("generic");
  const [newName, setNewName] = useState("");
  const [newVisibility, setNewVisibility] =
    useState<SheetVisibility>("gm_only");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [creatingPresetId, setCreatingPresetId] = useState<string | null>(null);

  async function handleCreate() {
    if (creating) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      setNotice("请输入新档案名称。");
      return;
    }
    setNotice("");
    setCreating(true);
    try {
      const created = await store.createSheet({
        kind: newKind,
        name: trimmed,
        visibility: newKind === "pc" ? "revealed" : newVisibility,
        coreData: buildCoreDataForCardStyle(newKind, newCardStyle),
        modules: pluginCore.createDefaultModules(newKind),
      });
      setNewName("");
      store.selectSheet(created.id);
      onCreated(created.id);
    } catch (cause) {
      const detail = sheetErrorText(cause);
      setNotice(detail || "创建档案失败，请稍后重试。");
    } finally {
      setCreating(false);
    }
  }

  async function handleCreatePreset(preset: CharacterCardPresetOption) {
    if (creating) return;
    setNotice("");
    setCreating(true);
    setCreatingPresetId(preset.id);
    try {
      const created = await store.createSheet(preset.buildInput());
      setNewName("");
      store.selectSheet(created.id);
      onCreated(created.id);
    } catch (cause) {
      const detail = sheetErrorText(cause);
      setNotice(detail || "导入预设档案失败，请稍后重试。");
    } finally {
      setCreating(false);
      setCreatingPresetId(null);
    }
  }

  if (surface === "tabletop") {
    const kindOptions: ReadonlyArray<{
      value: "npc" | "danger" | "pc";
      label: string;
    }> = [
      { value: "pc", label: "玩家角色（PC）" },
      { value: "npc", label: "NPC 档案" },
      { value: "danger", label: "危险因素" },
    ];
    const visibilityOptions: ReadonlyArray<{
      value: SheetVisibility;
      label: string;
    }> = [
      { value: "gm_only", label: "仅 GM 可见" },
      { value: "revealed", label: "对全队公开" },
    ];

    return (
      <form
        className="tray-overlay-form sheet-tray-form"
        role="region"
        aria-label="新建角色卡或档案"
        onSubmit={(event) => {
          event.preventDefault();
          void handleCreate();
        }}
      >
        {notice && (
          <p className="tray-inline-error" role="alert">
            {notice}
          </p>
        )}
        <div className="tray-form-field">
          <span>档案类型</span>
          <div className="tray-pill-row" role="group" aria-label="档案类型">
            {kindOptions.map((item) => (
              <button
                key={item.value}
                type="button"
                className="tray-chip"
                aria-pressed={newKind === item.value}
                onClick={() => {
                  setNewKind(item.value);
                  if (item.value === "pc") setNewVisibility("revealed");
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {newKind === "pc" && (
          <div className="tray-form-field">
            <span>卡片类型</span>
            <div className="tray-pill-row" role="group" aria-label="卡片类型">
              {PC_CARD_STYLE_OPTIONS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="tray-chip"
                  aria-pressed={newCardStyle === item.value}
                  onClick={() => setNewCardStyle(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {newKind === "pc" && (
          <div className="tray-form-field">
            <span>预设导入</span>
            <div className="tray-pill-row" role="group" aria-label="预设角色卡">
              {CHARACTER_CARD_PRESETS.map((preset) => {
                const busy = creatingPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="tray-chip"
                    aria-busy={busy || undefined}
                    aria-pressed={busy || undefined}
                    disabled={creating}
                    onClick={() => void handleCreatePreset(preset)}
                  >
                    {busy ? `导入中：${preset.label}` : preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {newKind !== "pc" && (
          <div className="tray-form-field">
            <span>初始可见性</span>
            <div className="tray-pill-row" role="group" aria-label="初始可见性">
              {visibilityOptions.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="tray-chip"
                  aria-pressed={newVisibility === item.value}
                  onClick={() => setNewVisibility(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="tray-form-field">
          <span>档案名称</span>
          <input
            type="text"
            autoFocus
            value={newName}
            maxLength={newKind === "pc" ? 40 : 80}
            placeholder="输入姓名或代号…"
            onChange={(event) => {
              setNewName(event.target.value);
              if (notice) setNotice("");
            }}
          />
        </label>
        <div className="tray-overlay-footer tray-overlay-divider">
          <button
            type="submit"
            className="tray-primary-btn"
            disabled={creating}
          >
            {creating ? "创建中…" : "创建"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="sheet-popover" role="region" aria-label="新建角色卡或档案">
      {notice && (
        <div className="sheet-banner sheet-banner--info" role="status">
          <span>{notice}</span>
        </div>
      )}
      <div className="sheet-popover-row">
        <select
          aria-label="档案类型"
          value={newKind}
          onChange={(event) => {
            const nextKind = event.target.value as "pc" | "npc" | "danger";
            setNewKind(nextKind);
            if (nextKind === "pc") setNewVisibility("revealed");
          }}
        >
          <option value="pc">玩家角色（PC）</option>
          <option value="npc">NPC 档案</option>
          <option value="danger">危险因素</option>
        </select>
        {newKind === "pc" && (
          <select
            aria-label="卡片类型"
            value={newCardStyle}
            onChange={(event) =>
              setNewCardStyle(event.target.value as PcCardStyleKey)
            }
          >
            {PC_CARD_STYLE_OPTIONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        )}
        {newKind !== "pc" && (
          <select
            aria-label="初始可见性"
            value={newVisibility}
            onChange={(event) =>
              setNewVisibility(event.target.value as SheetVisibility)
            }
          >
            <option value="gm_only">仅 GM 可见</option>
            <option value="revealed">对全队公开</option>
          </select>
        )}
      </div>
      <div className="sheet-popover-row">
        <input
          type="text"
          value={newName}
          maxLength={newKind === "pc" ? 40 : 80}
          placeholder="输入名称…"
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleCreate();
            }
          }}
        />
        <button
          type="button"
          className="sheet-primary-btn"
          disabled={creating}
          onClick={() => void handleCreate()}
        >
          创建
        </button>
      </div>
      {newKind === "pc" && (
        <div className="sheet-popover-row" role="group" aria-label="预设角色卡">
          {CHARACTER_CARD_PRESETS.map((preset) => {
            const busy = creatingPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                className="sheet-secondary-btn"
                aria-busy={busy || undefined}
                disabled={creating}
                onClick={() => void handleCreatePreset(preset)}
              >
                {busy ? `导入中：${preset.label}` : `导入：${preset.label}`}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SheetDetailPanel({
  store,
  sheet,
  effectiveRole,
  userId,
  members,
  demo,
  readOnly,
  onRoll,
  onDeleted,
  terminal = false,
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
  terminal?: boolean;
}) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cardStageRef = useRef<HTMLDivElement>(null);
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [downloadingCard, setDownloadingCard] = useState(false);
  const [savingCore, setSavingCore] = useState(false);
  const [savingGmNotes, setSavingGmNotes] = useState(false);
  const [localNotice, setLocalNotice] = useState("");

  const initialFields = displayCoreFields(sheet);
  const [draftName, setDraftName] = useState(initialFields.name);
  const [draftSubtitle, setDraftSubtitle] = useState(initialFields.subtitle);
  const [draftThreatTag, setDraftThreatTag] = useState(initialFields.threatTag);
  const [draftIntro, setDraftIntro] = useState(initialFields.intro);
  const [draftCain, setDraftCain] = useState<CainIdCardDraft>(() =>
    extractSavedCainIdCard(sheet),
  );
  const [draftGmNotes, setDraftGmNotes] = useState(initialFields.gmNotes);

  useEffect(() => {
    const fields = displayCoreFields(sheet);
    setDraftName(fields.name);
    setDraftSubtitle(fields.subtitle);
    setDraftThreatTag(fields.threatTag);
    setDraftIntro(fields.intro);
    setDraftCain(extractSavedCainIdCard(sheet));
    setDraftGmNotes(fields.gmNotes);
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
      ...(sheet.kind === "pc" && draftCain.enabled
        ? { cainIdCard: draftCain }
        : {}),
    }),
    [
      draftName,
      draftSubtitle,
      draftThreatTag,
      draftIntro,
      sheet.kind,
      draftCain,
    ],
  );

  const coreDirty = useMemo(
    () => (canEditActive ? hasCoreDraftChanges(sheet, draftCore) : false),
    [canEditActive, sheet, draftCore],
  );

  const previewSheet = useMemo(
    () =>
      canEditActive && coreDirty
        ? buildPhysicalPreviewSheet(sheet, draftCore)
        : sheet,
    [canEditActive, coreDirty, sheet, draftCore],
  );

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
      const coreData = mergeCainIdCardIntoCoreData(
        baseCoreData,
        sheet.kind,
        sheet.kind === "pc" && draftCain.enabled ? draftCain : undefined,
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
      const currentFields = displayCoreFields(sheet);
      await store.saveCore(
        sheet.id,
        {
          name: currentFields.name,
          portraitPath: uploadedPath,
          coreData: {
            ...sheet.coreData,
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

  return (
    <div
      className={`archive-sheet-detail${terminal ? " archive-sheet-detail--terminal" : ""}`}
      data-sheet-detail="true"
    >
      {snapshot.error && (
        <div className="sheet-banner sheet-banner--error" role="alert">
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
        <div className="sheet-banner sheet-banner--info" role="status">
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
        <div className="sheet-banner sheet-banner--warn" role="alert">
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
        <div className="sheet-banner sheet-banner--warn" role="status">
          部分角色卡模块版本较新或格式异常，已切换为只读保护模式。
        </div>
      )}

      <div className="archive-sheet-detail-grid">
        <div className="archive-sheet-detail-card-col">
          <div ref={cardStageRef} className="sheet-card-export-target">
            <PvcIdCard sheet={previewSheet} terminal={terminal} />
          </div>
          <div className="sheet-id-actions">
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
                  className="sheet-portrait-upload-btn"
                  disabled={uploadingPortrait}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadingPortrait ? "上传中…" : "更换立绘"}
                </button>
              </>
            )}
            <button
              type="button"
              className="sheet-portrait-upload-btn sheet-card-download-btn"
              disabled={downloadingCard}
              aria-label={`下载${sheet.name}证件图片`}
              onClick={() => void handleDownloadCard()}
            >
              {downloadingCard ? "导出中…" : "下载证件"}
            </button>
          </div>

          {effectiveRole === "gm" && !readOnly && (
            <section className="sheet-gm-controls">
              {(sheet.kind === "npc" || sheet.kind === "danger") && (
                <div className="sheet-gm-row">
                  <button
                    type="button"
                    className="sheet-secondary-btn"
                    onClick={() =>
                      void store.revealSheet(
                        sheet.id,
                        sheet.visibility === "gm_only" ? "revealed" : "gm_only",
                      )
                    }
                  >
                    {sheet.visibility === "gm_only"
                      ? "公开给全队"
                      : "收回为 GM 机密"}
                  </button>
                  <button
                    type="button"
                    className="sheet-danger-btn"
                    onClick={() => void handleDelete()}
                  >
                    删除档案
                  </button>
                </div>
              )}
              {sheet.kind === "pc" && (
                <div className="sheet-gm-row">
                  <label className="sheet-owner-select">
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
                      className="sheet-danger-btn"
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

        <div className="archive-sheet-detail-form-col">
          <section className="sheet-core-section">
            {canEditActive ? (
              <div className="sheet-core-form">
                <div className="sheet-core-row">
                  <label className="sheet-field">
                    <span>名称</span>
                    <input
                      type="text"
                      value={draftName}
                      maxLength={sheet.kind === "pc" ? 40 : 80}
                      onChange={(event) => setDraftName(event.target.value)}
                    />
                  </label>
                  <label className="sheet-field">
                    <span>头衔 / 定位</span>
                    <input
                      type="text"
                      value={draftSubtitle}
                      maxLength={40}
                      placeholder="例如：私家侦探"
                      onChange={(event) => setDraftSubtitle(event.target.value)}
                    />
                  </label>
                </div>
                {sheet.kind === "danger" && (
                  <label className="sheet-field">
                    <span>威胁标签</span>
                    <input
                      type="text"
                      value={draftThreatTag}
                      maxLength={24}
                      placeholder="例如：高危 / 仪式体"
                      onChange={(event) =>
                        setDraftThreatTag(event.target.value)
                      }
                    />
                  </label>
                )}
                <label className="sheet-field">
                  <span>档案介绍</span>
                  <textarea
                    rows={3}
                    value={draftIntro}
                    maxLength={800}
                    placeholder="角色背景、外貌特征或团队共用记录…"
                    onChange={(event) => setDraftIntro(event.target.value)}
                  />
                </label>
                {sheet.kind === "pc" && draftCain.enabled && (
                  <div className="sheet-field">
                    <span>
                      能级（CAT {draftCain.category} ·{" "}
                      {getCainCategoryTitle(draftCain.category)}）
                    </span>
                    <div
                      className="sheet-seg-row"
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
                            className={`sheet-seg-btn${active ? " is-active" : ""}`}
                            aria-pressed={active}
                            aria-label={`能级 CAT ${category} ${title}`}
                            title={`CAT ${category} · ${title}`}
                            onClick={() =>
                              setDraftCain((prev) => ({
                                ...prev,
                                category,
                              }))
                            }
                          >
                            {category}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="sheet-core-actions">
                  <button
                    type="button"
                    className="sheet-primary-btn"
                    disabled={savingCore}
                    onClick={() => void handleSaveCore()}
                  >
                    {savingCore ? "保存中…" : "保存基础档案"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="sheet-core-readonly">
                <p>{displayCoreFields(sheet).intro || "暂无角色介绍。"}</p>
              </div>
            )}
          </section>

          <section className="sheet-module-section">
            <div className="sheet-section-head">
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

          {effectiveRole === "gm" && !readOnly && sheet.kind !== "crew" && (
            <section className="sheet-gm-secret-section">
              <div className="sheet-section-head">
                <span>GM 机密备注</span>
                <span className="sheet-secret-pill">玩家不可见</span>
              </div>
              <textarea
                rows={2}
                value={draftGmNotes}
                maxLength={800}
                placeholder="暗线弱点、幕后动机或未公开提示…"
                onChange={(event) => setDraftGmNotes(event.target.value)}
              />
              <div className="sheet-core-actions">
                <button
                  type="button"
                  className="sheet-secondary-btn"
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
