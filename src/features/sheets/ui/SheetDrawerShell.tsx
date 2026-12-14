import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type ComponentType,
  type RefObject,
} from "react";
import { useDismissStackEntry } from "../../../ui/dismissStack";
import { normalizePortraitImage } from "../data/portraitImage";
import {
  getSheetPlugin,
  getSheetPluginCore,
  type SheetPluginViewProps,
  type SheetRollPayload,
} from "../domain/pluginRegistry";
import type { SheetStore } from "../domain/sheetStore";
import type {
  ModulePatchOp,
  SheetEnvelope,
  SheetKind,
  SheetRole,
  SheetRuleSystemId,
  SheetVisibility,
} from "../domain/types";
import "../plugins/genericPlugin";

export type SheetDrawerDetent = "parked" | "compact" | "full";

interface MemberOption {
  userId: string;
  name: string;
  role: string;
}

type DrawerTabId =
  | "my_pc"
  | "pcs"
  | "crew"
  | "dossiers"
  | "others"
  | "all";

const ROLE_BADGE: Record<SheetRole, string> = {
  gm: "GM",
  player: "PL",
  observer: "OBS",
};

const KIND_LABEL: Record<SheetKind, string> = {
  crew: "团队",
  pc: "PC",
  npc: "NPC",
  danger: "危险",
};

function tabsForRole(role: SheetRole): Array<{ id: DrawerTabId; label: string }> {
  if (role === "gm") {
    return [
      { id: "pcs", label: "全队 PC" },
      { id: "crew", label: "团队卡" },
      { id: "dossiers", label: "NPC / 档案" },
    ];
  }
  if (role === "player") {
    return [
      { id: "my_pc", label: "我的角色" },
      { id: "crew", label: "团队卡" },
      { id: "others", label: "同伴与档案" },
    ];
  }
  return [
    { id: "crew", label: "团队卡" },
    { id: "all", label: "角色与档案" },
  ];
}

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

function displayPortraitUrl(sheet: SheetEnvelope): string | null {
  if (sheet.visibility === "gm_only") {
    return sheet.secretOverlay?.secretPortraitUrl ?? sheet.portraitUrl ?? null;
  }
  return sheet.portraitUrl ?? null;
}

function displayCoreFields(sheet: SheetEnvelope) {
  if (sheet.visibility === "gm_only") {
    const sec = sheet.secretOverlay?.secretCore ?? {};
    return {
      name: typeof sec.name === "string" ? sec.name : sheet.name,
      intro: typeof sec.intro === "string" ? sec.intro : "",
      subtitle: typeof sec.subtitle === "string" ? sec.subtitle : "",
      threatTag: typeof sec.threatTag === "string" ? sec.threatTag : "",
      gmNotes: typeof sec.gmNotes === "string" ? sec.gmNotes : "",
    };
  }
  const sec = sheet.secretOverlay?.secretCore ?? {};
  return {
    name: sheet.name,
    intro: typeof sheet.coreData.intro === "string" ? sheet.coreData.intro : "",
    subtitle:
      typeof sheet.coreData.subtitle === "string" ? sheet.coreData.subtitle : "",
    threatTag:
      typeof sheet.coreData.threatTag === "string"
        ? sheet.coreData.threatTag
        : "",
    gmNotes: typeof sec.gmNotes === "string" ? sec.gmNotes : "",
  };
}

export function SheetDrawerShell({
  store,
  detent,
  onDetentChange,
  onExpandFromParked,
  role,
  userId,
  members,
  demo,
  readOnly = false,
  onRoll,
  onFocusDrawer,
  drawerRef,
}: {
  store: SheetStore;
  detent: SheetDrawerDetent;
  onDetentChange: (next: SheetDrawerDetent) => void;
  onExpandFromParked?: () => void;
  role: SheetRole;
  userId: string;
  members: readonly MemberOption[];
  demo: boolean;
  readOnly?: boolean;
  onRoll: (payload: SheetRollPayload) => void;
  onFocusDrawer?: () => void;
  drawerRef?: RefObject<HTMLElement | null>;
}) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const effectiveRole: SheetRole =
    demo && snap.previewRole ? snap.previewRole : role;
  const tabs = useMemo(() => tabsForRole(effectiveRole), [effectiveRole]);
  const [activeTab, setActiveTab] = useState<DrawerTabId>(tabs[0].id);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [hasFocusedInput, setHasFocusedInput] = useState(false);
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [savingCore, setSavingCore] = useState(false);
  const [savingGmNotes, setSavingGmNotes] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  const [newKind, setNewKind] = useState<"pc" | "npc" | "danger">("npc");
  const [newName, setNewName] = useState("");
  const [newVisibility, setNewVisibility] = useState<SheetVisibility>("gm_only");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const internalRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!tabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(tabs[0].id);
    }
  }, [tabs, activeTab]);

  useEffect(() => {
    store.setDrawerOpen(detent !== "parked");
  }, [store, detent]);

  const tabSheets = useMemo(() => {
    if (activeTab === "crew") {
      return snap.sheets.filter((sheet) => sheet.kind === "crew");
    }
    if (activeTab === "my_pc") {
      return snap.sheets.filter((sheet) => isOwnPc(sheet, userId, demo));
    }
    if (activeTab === "pcs") {
      return snap.sheets.filter((sheet) => sheet.kind === "pc");
    }
    if (activeTab === "dossiers") {
      return snap.sheets.filter(
        (sheet) => sheet.kind === "npc" || sheet.kind === "danger",
      );
    }
    if (activeTab === "others") {
      return snap.sheets.filter(
        (sheet) =>
          sheet.kind !== "crew" && !isOwnPc(sheet, userId, demo),
      );
    }
    return snap.sheets.filter((sheet) => sheet.kind !== "crew");
  }, [snap.sheets, activeTab, userId, demo]);

  const activeSheet = useMemo(() => {
    if (!tabSheets.length) return null;
    return (
      tabSheets.find((sheet) => sheet.id === snap.selectedSheetId) ??
      tabSheets[0]
    );
  }, [tabSheets, snap.selectedSheetId]);

  const [draftName, setDraftName] = useState("");
  const [draftSubtitle, setDraftSubtitle] = useState("");
  const [draftThreatTag, setDraftThreatTag] = useState("");
  const [draftIntro, setDraftIntro] = useState("");
  const [draftGmNotes, setDraftGmNotes] = useState("");

  useEffect(() => {
    if (!activeSheet) {
      setDraftName("");
      setDraftSubtitle("");
      setDraftThreatTag("");
      setDraftIntro("");
      setDraftGmNotes("");
      return;
    }
    const fields = displayCoreFields(activeSheet);
    setDraftName(fields.name);
    setDraftSubtitle(fields.subtitle);
    setDraftThreatTag(fields.threatTag);
    setDraftIntro(fields.intro);
    setDraftGmNotes(fields.gmNotes);
  }, [
    activeSheet?.id,
    activeSheet?.version,
    activeSheet?.visibility,
    activeSheet?.secretOverlay?.updatedAt,
  ]);

  useDismissStackEntry(
    "sheet-drawer-popover-or-input",
    400,
    detent !== "parked" && (settingsOpen || createOpen || hasFocusedInput),
    () => {
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (createOpen) {
        setCreateOpen(false);
        return;
      }
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement.closest("[data-sheet-drawer]")
      ) {
        document.activeElement.blur();
      }
      setHasFocusedInput(false);
    },
  );

  useDismissStackEntry(
    "sheet-drawer-detent",
    300,
    detent !== "parked",
    () => {
      setSettingsOpen(false);
      setCreateOpen(false);
      onDetentChange(detent === "full" ? "compact" : "parked");
    },
  );

  const pluginCore = getSheetPluginCore(snap.ruleSystem);
  const plugin = getSheetPlugin(snap.ruleSystem);

  const activeIsSecretMode = Boolean(
    activeSheet && activeSheet.visibility === "gm_only",
  );

  const normalized = useMemo(() => {
    if (!activeSheet) return null;
    const rawModules = activeIsSecretMode
      ? (activeSheet.secretOverlay?.secretModules ?? {})
      : activeSheet.modules;
    return pluginCore.normalizeModules(
      rawModules,
      activeSheet.kind,
      activeSheet.schemaVersion,
    );
  }, [activeSheet, activeIsSecretMode, pluginCore]);

  const canEditActive = activeSheet
    ? canEditSheet(activeSheet, effectiveRole, userId, demo, readOnly)
    : false;
  const activeConflict = activeSheet
    ? snap.conflictsBySheetId[activeSheet.id]
    : undefined;
  const activeCoercion = activeSheet
    ? snap.coercionWarningsBySheetId[activeSheet.id]
    : undefined;

  const realtimeDegraded =
    !demo &&
    (snap.realtimeStatus === "reconnecting" ||
      snap.realtimeStatus === "offline" ||
      snap.realtimeStatus === "error");

  function setDrawerNode(node: HTMLElement | null) {
    internalRef.current = node;
    if (drawerRef && "current" in drawerRef) {
      (drawerRef as { current: HTMLElement | null }).current = node;
    }
  }

  async function handleSaveCore() {
    if (!activeSheet || !canEditActive || savingCore) return;
    const trimmed = draftName.trim();
    if (!trimmed) {
      setLocalNotice("角色名称不能为空。");
      return;
    }
    setSavingCore(true);
    setLocalNotice("");
    try {
      const coreData: Record<string, unknown> = {
        ...activeSheet.coreData,
        intro: draftIntro,
        subtitle: draftSubtitle.trim(),
      };
      if (activeSheet.kind === "danger" || draftThreatTag.trim()) {
        coreData.threatTag = draftThreatTag.trim();
      }
      const portraitPath = activeIsSecretMode
        ? (activeSheet.secretOverlay?.secretPortraitPath ?? null)
        : activeSheet.portraitPath;
      await store.saveCore(activeSheet.id, {
        name: trimmed,
        portraitPath,
        coreData: coreData as { intro: string; subtitle?: string; threatTag?: string },
        expectedVersion: activeSheet.version,
      });
    } catch {
      // Error surfaced via store snapshot.
    } finally {
      setSavingCore(false);
    }
  }

  async function handleSaveGmNotes() {
    if (!activeSheet || effectiveRole !== "gm" || readOnly || savingGmNotes) return;
    setSavingGmNotes(true);
    setLocalNotice("");
    try {
      const prevSecCore = activeSheet.secretOverlay?.secretCore ?? {};
      const prevSecModules = activeSheet.secretOverlay?.secretModules ?? {};
      await store.saveSecret(activeSheet.id, {
        secretPortraitPath: activeSheet.secretOverlay?.secretPortraitPath ?? null,
        secretCore: {
          ...prevSecCore,
          gmNotes: draftGmNotes,
        },
        secretModules: prevSecModules,
      });
      setLocalNotice("GM 机密备注已保存。");
    } catch {
      // Error surfaced via store snapshot.
    } finally {
      setSavingGmNotes(false);
    }
  }

  async function handlePortraitPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeSheet || !canEditActive) return;
    setUploadingPortrait(true);
    setLocalNotice("");
    let uploadedPath: string | null = null;
    try {
      const normalizedImg = await normalizePortraitImage(file);
      const uploaded = await store.uploadPortrait(activeSheet.id, normalizedImg.blob);
      uploadedPath = uploaded.path;
      const currentFields = displayCoreFields(activeSheet);
      await store.saveCore(
        activeSheet.id,
        {
          name: currentFields.name,
          portraitPath: uploadedPath,
          coreData: {
            ...activeSheet.coreData,
            intro: currentFields.intro,
            subtitle: currentFields.subtitle,
            ...(currentFields.threatTag ? { threatTag: currentFields.threatTag } : {}),
          },
          expectedVersion: activeSheet.version,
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

  async function handleCreateSheet() {
    if (effectiveRole !== "gm" || readOnly) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      setLocalNotice("请输入新档案名称。");
      return;
    }
    setLocalNotice("");
    try {
      const created = await store.createSheet({
        kind: newKind,
        name: trimmed,
        visibility: newKind === "pc" ? "revealed" : newVisibility,
        modules: pluginCore.createDefaultModules(newKind),
      });
      setNewName("");
      setCreateOpen(false);
      if (created.kind === "pc") setActiveTab("pcs");
      else if (created.kind === "npc" || created.kind === "danger") {
        setActiveTab("dossiers");
      }
      store.selectSheet(created.id);
    } catch {
      // Error surfaced via store snapshot.
    }
  }

  async function handlePatchModule(moduleKey: string, ops: ModulePatchOp[]) {
    if (!activeSheet) return;
    try {
      await store.patchModule(activeSheet.id, moduleKey, ops);
    } catch {
      // Error surfaced via store snapshot.
    }
  }

  async function handleSaveSecretModules(secretModules: Record<string, unknown>) {
    if (!activeSheet || effectiveRole !== "gm") return;
    try {
      await store.saveSecret(activeSheet.id, {
        secretPortraitPath: activeSheet.secretOverlay?.secretPortraitPath ?? null,
        secretCore: activeSheet.secretOverlay?.secretCore ?? {
          name: displayNameForSheet(activeSheet),
        },
        secretModules,
      });
    } catch {
      // Error surfaced via store snapshot.
    }
  }

  if (detent === "parked") {
    return (
      <aside
        ref={setDrawerNode}
        className="sheet-drawer-spine"
        data-sheet-drawer="true"
        data-detent="parked"
        aria-label="角色卡抽屉"
        onPointerDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="sheet-spine-btn"
          aria-label="打开角色卡抽屉"
          aria-expanded={false}
          onClick={() => {
            onFocusDrawer?.();
            if (onExpandFromParked) onExpandFromParked();
            else onDetentChange("compact");
          }}
        >
          <span className="sheet-spine-role">{ROLE_BADGE[effectiveRole]}</span>
          <span className="sheet-spine-title">角色卡</span>
          {snap.unreadCount > 0 && (
            <span
              className="sheet-spine-dot"
              aria-label={`有 ${snap.unreadCount} 条未读更新`}
            />
          )}
        </button>
      </aside>
    );
  }

  const activePortrait = activeSheet ? displayPortraitUrl(activeSheet) : null;

  return (
    <aside
      ref={setDrawerNode}
      className={`sheet-drawer sheet-drawer--${detent}`}
      data-sheet-drawer="true"
      data-detent={detent}
      aria-label="角色卡抽屉"
      onPointerDown={(event) => {
        event.stopPropagation();
        onFocusDrawer?.();
      }}
      onWheel={(event) => event.stopPropagation()}
      onFocusCapture={(event) => {
        const target = event.target;
        if (
          target instanceof HTMLElement &&
          /INPUT|TEXTAREA|SELECT/.test(target.tagName)
        ) {
          setHasFocusedInput(true);
        }
      }}
      onBlurCapture={() => {
        window.requestAnimationFrame(() => {
          const active = document.activeElement;
          const stillFocused = Boolean(
            active instanceof HTMLElement &&
              active.closest("[data-sheet-drawer]") &&
              /INPUT|TEXTAREA|SELECT/.test(active.tagName),
          );
          setHasFocusedInput(stillFocused);
        });
      }}
    >
      <header className="sheet-drawer-head">
        <div className="sheet-drawer-title-group">
          <span className="sheet-role-pill">{ROLE_BADGE[effectiveRole]}</span>
          <strong className="sheet-drawer-title">角色卡</strong>
          {!demo && (
            <span
              className={`sheet-rt-dot sheet-rt-dot--${realtimeDegraded ? "warn" : "ok"}`}
              title={`实时状态：${snap.realtimeStatus}`}
            />
          )}
        </div>
        <div className="sheet-drawer-actions">
          {realtimeDegraded && (
            <button
              type="button"
              className="sheet-head-btn sheet-head-btn--warn"
              onClick={() => store.retryRealtime()}
            >
              重连
            </button>
          )}
          {effectiveRole === "gm" && !readOnly && (
            <button
              type="button"
              className="sheet-head-btn"
              aria-expanded={createOpen}
              onClick={() => {
                setSettingsOpen(false);
                setCreateOpen((prev) => !prev);
              }}
            >
              + 新建
            </button>
          )}
          {(effectiveRole === "gm" || demo) && (
            <button
              type="button"
              className="sheet-head-btn"
              aria-label="角色卡设置"
              aria-expanded={settingsOpen}
              onClick={() => {
                setCreateOpen(false);
                setSettingsOpen((prev) => !prev);
              }}
            >
              设置
            </button>
          )}
          <button
            type="button"
            className="sheet-head-btn"
            title={detent === "full" ? "切到紧凑视图" : "展开完整视图"}
            onClick={() => onDetentChange(detent === "full" ? "compact" : "full")}
          >
            {detent === "full" ? "收窄" : "展开"}
          </button>
          <button
            type="button"
            className="sheet-head-btn"
            aria-label="收起角色卡抽屉"
            onClick={() => onDetentChange("parked")}
          >
            ×
          </button>
        </div>
      </header>

      {settingsOpen && (
        <div className="sheet-popover" role="region" aria-label="角色卡设置">
          {effectiveRole === "gm" && !readOnly && (
            <label className="sheet-field">
              <span>房间规则系统</span>
              <select
                value={snap.ruleSystem}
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
      )}

      {createOpen && effectiveRole === "gm" && !readOnly && (
        <div className="sheet-popover" role="region" aria-label="新建角色卡或档案">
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
              <option value="npc">NPC 档案</option>
              <option value="danger">危险因素</option>
              <option value="pc">玩家角色（PC）</option>
            </select>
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
                  void handleCreateSheet();
                }
              }}
            />
            <button
              type="button"
              className="sheet-primary-btn"
              onClick={() => void handleCreateSheet()}
            >
              创建
            </button>
          </div>
        </div>
      )}

      <nav className="sheet-tabs" aria-label="角色卡分组">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`sheet-tab ${activeTab === tab.id ? "is-active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {tabSheets.length > 1 && (
        <div className="sheet-selector-strip" role="tablist" aria-label="档案列表">
          {tabSheets.map((sheet) => (
            <button
              key={sheet.id}
              type="button"
              role="tab"
              aria-selected={activeSheet?.id === sheet.id}
              className={`sheet-chip ${activeSheet?.id === sheet.id ? "is-active" : ""} ${sheet.visibility === "gm_only" ? "is-secret" : ""}`}
              onClick={() => store.selectSheet(sheet.id)}
            >
              <span className={`sheet-kind-badge sheet-kind--${sheet.kind}`}>
                {KIND_LABEL[sheet.kind]}
              </span>
              <span className="sheet-chip-name">{displayNameForSheet(sheet)}</span>
              {sheet.visibility === "gm_only" && (
                <span className="sheet-secret-tag">密</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="sheet-drawer-body">
        {snap.error && (
          <div className="sheet-banner sheet-banner--error" role="alert">
            <span>{snap.error}</span>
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

        {activeConflict && activeSheet && (
          <div className="sheet-banner sheet-banner--warn" role="alert">
            <span>检测到其他成员先一步保存了更新，当前视图已刷新为最新版本。</span>
            <div className="sheet-banner-actions">
              <button
                type="button"
                className="sheet-banner-btn"
                onClick={() => void store.overwriteConflict(activeSheet.id)}
              >
                覆盖保存
              </button>
              <button
                type="button"
                className="sheet-banner-btn"
                onClick={() => store.discardConflict(activeSheet.id)}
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

        {snap.loading && !activeSheet && (
          <p className="sheet-empty">正在载入角色卡…</p>
        )}

        {!snap.loading && !activeSheet && (
          <p className="sheet-empty">
            当前分组还没有档案。
            {effectiveRole === "gm" && !readOnly ? " 点击右上角「+ 新建」添加。" : ""}
          </p>
        )}

        {activeSheet && normalized && (
          <div className="sheet-card-detail">
            <section className="sheet-profile-card">
              <div className="sheet-portrait-wrap">
                {activePortrait ? (
                  <img
                    src={activePortrait}
                    alt={displayNameForSheet(activeSheet)}
                    className="sheet-portrait-img"
                  />
                ) : (
                  <div className="sheet-portrait-placeholder" aria-hidden="true">
                    {displayNameForSheet(activeSheet).slice(0, 2)}
                  </div>
                )}
                {canEditActive && detent === "full" && (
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
              </div>

              <div className="sheet-profile-meta">
                <div className="sheet-meta-badges">
                  <span className={`sheet-kind-badge sheet-kind--${activeSheet.kind}`}>
                    {KIND_LABEL[activeSheet.kind]}
                  </span>
                  {activeSheet.visibility === "gm_only" && (
                    <span className="sheet-secret-pill">仅 GM 可见</span>
                  )}
                  {activeSheet.coreData.threatTag && (
                    <span className="sheet-threat-pill">
                      {activeSheet.coreData.threatTag}
                    </span>
                  )}
                </div>
                <h3 className="sheet-name-heading">
                  {displayNameForSheet(activeSheet)}
                </h3>
                {displayCoreFields(activeSheet).subtitle && (
                  <p className="sheet-subtitle-line">
                    {displayCoreFields(activeSheet).subtitle}
                  </p>
                )}
                {detent === "compact" && displayCoreFields(activeSheet).intro && (
                  <p className="sheet-intro-snippet">
                    {displayCoreFields(activeSheet).intro}
                  </p>
                )}
              </div>
            </section>

            {detent === "full" && effectiveRole === "gm" && !readOnly && (
              <section className="sheet-gm-controls">
                {(activeSheet.kind === "npc" || activeSheet.kind === "danger") && (
                  <div className="sheet-gm-row">
                    <button
                      type="button"
                      className="sheet-secondary-btn"
                      onClick={() =>
                        void store.revealSheet(
                          activeSheet.id,
                          activeSheet.visibility === "gm_only"
                            ? "revealed"
                            : "gm_only",
                        )
                      }
                    >
                      {activeSheet.visibility === "gm_only"
                        ? "公开给全队"
                        : "收回为 GM 机密"}
                    </button>
                    <button
                      type="button"
                      className="sheet-danger-btn"
                      onClick={() => void store.deleteSheet(activeSheet.id)}
                    >
                      删除档案
                    </button>
                  </div>
                )}
                {activeSheet.kind === "pc" && (
                  <div className="sheet-gm-row">
                    <label className="sheet-owner-select">
                      <span>归属玩家</span>
                      <select
                        value={activeSheet.ownerUserId ?? ""}
                        onChange={(event) =>
                          void store.assignOwner(
                            activeSheet.id,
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
                    {!activeSheet.ownerUserId && (
                      <button
                        type="button"
                        className="sheet-danger-btn"
                        onClick={() => void store.deleteSheet(activeSheet.id)}
                      >
                        删除
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}

            {detent === "full" && (
              <section className="sheet-core-section">
                {canEditActive ? (
                  <div className="sheet-core-form">
                    <div className="sheet-core-row">
                      <label className="sheet-field">
                        <span>名称</span>
                        <input
                          type="text"
                          value={draftName}
                          maxLength={activeSheet.kind === "pc" ? 40 : 80}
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
                    {activeSheet.kind === "danger" && (
                      <label className="sheet-field">
                        <span>威胁标签</span>
                        <input
                          type="text"
                          value={draftThreatTag}
                          maxLength={24}
                          placeholder="例如：高危 / 仪式体"
                          onChange={(event) => setDraftThreatTag(event.target.value)}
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
                    <p>
                      {displayCoreFields(activeSheet).intro ||
                        "暂无角色介绍。"}
                    </p>
                  </div>
                )}
              </section>
            )}

            <section className="sheet-module-section">
              <div className="sheet-section-head">
                <span>属性与掷骰</span>
                <span className="sheet-rule-badge">{pluginCore.label}</span>
              </div>
              {plugin && (() => {
                const PluginView = (
                  detent === "compact" ? plugin.CompactView : plugin.FullView
                ) as ComponentType<SheetPluginViewProps>;
                return (
                  <PluginView
                    key={`${activeSheet.id}:${detent}`}
                    sheet={activeSheet}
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

            {detent === "full" &&
              effectiveRole === "gm" &&
              !readOnly &&
              activeSheet.kind !== "crew" && (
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
        )}
      </div>
    </aside>
  );
}
