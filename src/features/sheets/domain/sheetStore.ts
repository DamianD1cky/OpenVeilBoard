import { getSheetPluginCore } from "./pluginRegistry.ts";
import type {
  CreateSheetInput,
  ModulePatchOp,
  SheetConflictSnapshot,
  SheetCoreData,
  SheetDiagnosticsEvent,
  SheetEnvelope,
  SheetRealtimeStatus,
  SheetRepository,
  SheetRole,
  SheetRuleSystemId,
  SheetVisibility,
} from "./types.ts";

const MAX_STORE_EVENTS = 100;

export interface SheetStoreSnapshot {
  sheets: SheetEnvelope[];
  ruleSystem: SheetRuleSystemId;
  selectedSheetId: string | null;
  loading: boolean;
  error: string;
  realtimeStatus: SheetRealtimeStatus;
  unreadCount: number;
  conflictsBySheetId: Record<string, SheetConflictSnapshot>;
  coercionWarningsBySheetId: Record<string, string[]>;
  previewRole: SheetRole | null;
}

function sortSheets(sheets: SheetEnvelope[]): SheetEnvelope[] {
  const rank: Record<SheetEnvelope["kind"], number> = {
    crew: 0,
    pc: 1,
    npc: 2,
    danger: 3,
  };
  return [...sheets].sort(
    (left, right) =>
      rank[left.kind] - rank[right.kind] ||
      left.createdAt.localeCompare(right.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

function applyOptimisticModuleOps(
  sheet: SheetEnvelope,
  moduleKey: string,
  ops: ModulePatchOp[],
): SheetEnvelope {
  const currentMod =
    sheet.modules[moduleKey] &&
    typeof sheet.modules[moduleKey] === "object" &&
    !Array.isArray(sheet.modules[moduleKey])
      ? (sheet.modules[moduleKey] as Record<string, unknown>)
      : {};
  const currentItems =
    currentMod.items &&
    typeof currentMod.items === "object" &&
    !Array.isArray(currentMod.items)
      ? { ...(currentMod.items as Record<string, Record<string, unknown>>) }
      : {};
  for (const op of ops) {
    const existing = currentItems[op.itemId];
    if (op.op === "upsert_item") {
      const nextV =
        op.expectedItemVersion === null ? 1 : op.expectedItemVersion + 1;
      currentItems[op.itemId] = {
        ...(existing ?? {}),
        ...op.fields,
        v: nextV,
      };
    } else if (op.op === "remove_item") {
      delete currentItems[op.itemId];
    } else if (op.op === "delta_value" && existing && typeof existing.value === "number") {
      currentItems[op.itemId] = {
        ...existing,
        value: existing.value + op.delta,
        v: Number(existing.v ?? 0) + 1,
      };
    }
  }
  return {
    ...sheet,
    modules: {
      ...sheet.modules,
      [moduleKey]: {
        ...currentMod,
        items: currentItems,
      },
    },
  };
}

export function createSheetStore(repository: SheetRepository) {
  let state: SheetStoreSnapshot = {
    sheets: [],
    ruleSystem: "generic",
    selectedSheetId: null,
    loading: true,
    error: "",
    realtimeStatus: "idle",
    unreadCount: 0,
    conflictsBySheetId: {},
    coercionWarningsBySheetId: {},
    previewRole: repository.getPreviewRole ? repository.getPreviewRole() : null,
  };
  const listeners = new Set<() => void>();
  const recentEvents: SheetDiagnosticsEvent[] = [];
  let disposed = false;
  let drawerOpen = false;
  let loadTicket = 0;
  let mutationEpoch = 0;
  let conflictCount = 0;
  let coercionCount = 0;
  let unsubscribeRepo: (() => void) | null = null;

  function recordEvent(event: SheetDiagnosticsEvent) {
    recentEvents.push(event);
    if (recentEvents.length > MAX_STORE_EVENTS) {
      recentEvents.splice(0, recentEvents.length - MAX_STORE_EVENTS);
    }
  }

  function emit(patch: Partial<SheetStoreSnapshot>) {
    if (disposed) return;
    state = { ...state, ...patch };
    listeners.forEach((fn) => fn());
  }

  function auditCoercions(
    sheets: readonly SheetEnvelope[],
    ruleSystem: SheetRuleSystemId,
  ): Record<string, string[]> {
    const plugin = getSheetPluginCore(ruleSystem);
    const warnings: Record<string, string[]> = {};
    for (const sheet of sheets) {
      const result = plugin.normalizeModules(
        sheet.modules,
        sheet.kind,
        sheet.schemaVersion,
        (event) => {
          coercionCount++;
          recordEvent(event);
        },
      );
      if (result.coerced) {
        warnings[sheet.id] = result.coercionReasons;
      }
    }
    return warnings;
  }

  function mergeSheetPreservingLocalSecret(
    incoming: SheetEnvelope,
  ): SheetEnvelope {
    const existing = state.sheets.find((s) => s.id === incoming.id);
    if (existing?.secretOverlay && !("secretOverlay" in incoming)) {
      return { ...incoming, secretOverlay: existing.secretOverlay };
    }
    return incoming;
  }

  function upsertLocalSheet(incoming: SheetEnvelope, isRemote = false) {
    const merged = mergeSheetPreservingLocalSecret(incoming);
    const exists = state.sheets.some((s) => s.id === merged.id);
    const nextSheets = sortSheets(
      exists
        ? state.sheets.map((s) => (s.id === merged.id ? merged : s))
        : [...state.sheets, merged],
    );
    const coercionWarningsBySheetId = auditCoercions(nextSheets, state.ruleSystem);
    emit({
      sheets: nextSheets,
      selectedSheetId: state.selectedSheetId ?? nextSheets[0]?.id ?? null,
      coercionWarningsBySheetId,
      unreadCount: isRemote && !drawerOpen ? state.unreadCount + 1 : state.unreadCount,
    });
  }

  function removeLocalSheet(sheetId: string) {
    const nextSheets = state.sheets.filter((s) => s.id !== sheetId);
    const nextConflicts = { ...state.conflictsBySheetId };
    delete nextConflicts[sheetId];
    const nextWarnings = { ...state.coercionWarningsBySheetId };
    delete nextWarnings[sheetId];
    emit({
      sheets: nextSheets,
      selectedSheetId:
        state.selectedSheetId === sheetId
          ? (nextSheets[0]?.id ?? null)
          : state.selectedSheetId,
      conflictsBySheetId: nextConflicts,
      coercionWarningsBySheetId: nextWarnings,
    });
  }

  async function refresh() {
    if (disposed) return;
    const ticket = ++loadTicket;
    const startedMutationEpoch = mutationEpoch;
    try {
      const loaded = await repository.load();
      if (disposed || ticket !== loadTicket) return;
      if (mutationEpoch !== startedMutationEpoch) {
        void refresh();
        return;
      }
      const sorted = sortSheets(loaded.sheets);
      const selectedStillExists =
        state.selectedSheetId &&
        sorted.some((s) => s.id === state.selectedSheetId);
      emit({
        sheets: sorted,
        ruleSystem: loaded.ruleSystem,
        selectedSheetId: selectedStillExists
          ? state.selectedSheetId
          : (sorted[0]?.id ?? null),
        loading: false,
        error: "",
        coercionWarningsBySheetId: auditCoercions(sorted, loaded.ruleSystem),
      });
    } catch (cause) {
      if (!disposed && ticket === loadTicket) {
        emit({
          loading: false,
          error: sheetErrorText(cause),
        });
      }
    }
  }

  function mountSubscription() {
    if (unsubscribeRepo) {
      unsubscribeRepo();
      unsubscribeRepo = null;
    }
    unsubscribeRepo = repository.subscribe({
      onSheetUpsert: (sheet) => upsertLocalSheet(sheet, true),
      onSheetDelete: (sheetId) => removeLocalSheet(sheetId),
      onSheetHidden: (sheetId) => removeLocalSheet(sheetId),
      onCatchUp: () => void refresh(),
      onStatusChange: (realtimeStatus) => emit({ realtimeStatus }),
      hasLocalSheet: (sheetId) => state.sheets.some((s) => s.id === sheetId),
    });
  }

  mountSubscription();

  async function saveCore(
    sheetId: string,
    draft: {
      name: string;
      portraitPath: string | null;
      coreData: SheetCoreData;
      expectedVersion?: number;
    },
    newlyUploadedPortraitPath?: string | null,
  ) {
    const current = state.sheets.find((s) => s.id === sheetId);
    if (!current) throw new Error("角色卡已不存在。");
    if (current.visibility === "gm_only") {
      const prevSecretCore = current.secretOverlay?.secretCore ?? {};
      const prevSecretModules = current.secretOverlay?.secretModules ?? {};
      try {
        const { secretOverlay } = await repository.saveSecret(sheetId, {
          secretPortraitPath: draft.portraitPath,
          secretCore: {
            ...prevSecretCore,
            ...draft.coreData,
            name: draft.name,
          },
          secretModules: prevSecretModules,
        });
        mutationEpoch++;
        upsertLocalSheet({ ...current, secretOverlay });
        emit({ error: "" });
        return { ok: true as const };
      } catch (cause) {
        if (newlyUploadedPortraitPath) {
          void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
        }
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    }

    try {
      const res = await repository.saveCore(sheetId, {
        name: draft.name,
        portraitPath: draft.portraitPath,
        coreData: draft.coreData,
        expectedVersion: draft.expectedVersion ?? current.version,
      });
      if (!res.ok) {
        conflictCount++;
        if (newlyUploadedPortraitPath) {
          void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
        }
        const conflict: SheetConflictSnapshot = {
          sheetId,
          kind: "core",
          draftCore: {
            name: draft.name,
            portraitPath: newlyUploadedPortraitPath
              ? res.latestSheet.portraitPath
              : draft.portraitPath,
            coreData: draft.coreData,
          },
          latestSheet: res.latestSheet,
          detectedAt: new Date().toISOString(),
        };
        recordEvent({
          at: conflict.detectedAt,
          type: "sheet_conflict_core",
          detail: { sheetId, latestVersion: res.latestSheet.version },
        });
        upsertLocalSheet(res.latestSheet);
        emit({
          conflictsBySheetId: {
            ...state.conflictsBySheetId,
            [sheetId]: conflict,
          },
        });
        return res;
      }
      mutationEpoch++;
      const nextConflicts = { ...state.conflictsBySheetId };
      delete nextConflicts[sheetId];
      upsertLocalSheet(res.sheet);
      emit({ conflictsBySheetId: nextConflicts, error: "" });
      return res;
    } catch (cause) {
      if (newlyUploadedPortraitPath) {
        void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
      }
      emit({ error: sheetErrorText(cause) });
      throw cause;
    }
  }

  async function patchModule(
    sheetId: string,
    moduleKey: string,
    ops: ModulePatchOp[],
  ) {
    const before = state.sheets.find((s) => s.id === sheetId);
    if (!before) throw new Error("角色卡已不存在。");
    if (before.visibility === "gm_only") {
      throw new Error("SHEET_IS_GM_ONLY");
    }
    const optimistic = applyOptimisticModuleOps(before, moduleKey, ops);
    upsertLocalSheet(optimistic);
    try {
      const res = await repository.patchModule(sheetId, moduleKey, ops);
      if (!res.ok) {
        conflictCount++;
        const conflict: SheetConflictSnapshot = {
          sheetId,
          kind: "module",
          moduleKey,
          conflictItemId: res.conflictItemId,
          draftOps: ops,
          latestSheet: res.latestSheet,
          latestItem: res.latestItem,
          detectedAt: new Date().toISOString(),
        };
        recordEvent({
          at: conflict.detectedAt,
          type: "sheet_conflict_module",
          detail: {
            sheetId,
            moduleKey,
            conflictItemId: res.conflictItemId,
          },
        });
        upsertLocalSheet(res.latestSheet);
        emit({
          conflictsBySheetId: {
            ...state.conflictsBySheetId,
            [sheetId]: conflict,
          },
        });
        return res;
      }
      mutationEpoch++;
      const nextConflicts = { ...state.conflictsBySheetId };
      delete nextConflicts[sheetId];
      upsertLocalSheet(res.sheet);
      emit({ conflictsBySheetId: nextConflicts, error: "" });
      return res;
    } catch (cause) {
      upsertLocalSheet(before);
      emit({ error: sheetErrorText(cause) });
      throw cause;
    }
  }

  async function overwriteConflict(sheetId: string) {
    const conflict = state.conflictsBySheetId[sheetId];
    if (!conflict) return;
    const latest =
      state.sheets.find((s) => s.id === sheetId) ?? conflict.latestSheet;
    if (conflict.kind === "core" && conflict.draftCore) {
      await saveCore(sheetId, {
        ...conflict.draftCore,
        expectedVersion: latest.version,
      });
      return;
    }
    if (conflict.kind === "module" && conflict.moduleKey && conflict.draftOps) {
      const latestMod = latest.modules[conflict.moduleKey] as
        | { items?: Record<string, { v?: number }> }
        | undefined;
      const rebasedOps: ModulePatchOp[] = conflict.draftOps.map((op) => {
        if (op.op === "delta_value") return op;
        const curItem = latestMod?.items?.[op.itemId];
        const latestV = typeof curItem?.v === "number" ? curItem.v : null;
        if (op.op === "upsert_item") {
          return { ...op, expectedItemVersion: latestV };
        }
        return { ...op, expectedItemVersion: latestV ?? op.expectedItemVersion };
      });
      await patchModule(sheetId, conflict.moduleKey, rebasedOps);
    }
  }

  function discardConflict(sheetId: string) {
    if (!(sheetId in state.conflictsBySheetId)) return;
    const nextConflicts = { ...state.conflictsBySheetId };
    delete nextConflicts[sheetId];
    emit({ conflictsBySheetId: nextConflicts });
  }

  return {
    getSnapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    refresh,
    selectSheet(sheetId: string | null) {
      emit({ selectedSheetId: sheetId });
    },
    setDrawerOpen(open: boolean) {
      drawerOpen = open;
      if (open && state.unreadCount > 0) {
        emit({ unreadCount: 0 });
      }
    },
    markRead() {
      if (state.unreadCount > 0) emit({ unreadCount: 0 });
    },
    clearError() {
      if (state.error) emit({ error: "" });
    },
    setRuleSystemFromBoard(ruleSystem: SheetRuleSystemId) {
      if (state.ruleSystem !== ruleSystem) {
        emit({
          ruleSystem,
          coercionWarningsBySheetId: auditCoercions(state.sheets, ruleSystem),
        });
      }
    },
    async setRuleSystem(ruleSystem: SheetRuleSystemId) {
      try {
        const saved = await repository.setRuleSystem(ruleSystem);
        mutationEpoch++;
        emit({
          ruleSystem: saved,
          error: "",
          coercionWarningsBySheetId: auditCoercions(state.sheets, saved),
        });
        return saved;
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async createSheet(input: CreateSheetInput) {
      try {
        const sheet = await repository.createSheet(input);
        mutationEpoch++;
        upsertLocalSheet(sheet);
        emit({ selectedSheetId: sheet.id, error: "" });
        return sheet;
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async assignOwner(sheetId: string, ownerUserId: string | null) {
      try {
        const { sheet, clearedSheetId } = await repository.assignOwner(
          sheetId,
          ownerUserId,
        );
        mutationEpoch++;
        const updatedSheets = state.sheets.map((item) => {
          if (item.id === sheet.id) return sheet;
          if (clearedSheetId && item.id === clearedSheetId) {
            return { ...item, ownerUserId: null };
          }
          return item;
        });
        emit({ sheets: sortSheets(updatedSheets), error: "" });
        return { sheet, clearedSheetId };
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    saveCore,
    patchModule,
    overwriteConflict,
    discardConflict,
    async saveSecret(
      sheetId: string,
      input: {
        secretPortraitPath: string | null;
        secretCore: Record<string, unknown>;
        secretModules: Record<string, unknown>;
      },
      newlyUploadedPortraitPath?: string | null,
    ) {
      const current = state.sheets.find((s) => s.id === sheetId);
      if (!current) throw new Error("角色卡已不存在。");
      try {
        const { secretOverlay } = await repository.saveSecret(sheetId, input);
        mutationEpoch++;
        upsertLocalSheet({ ...current, secretOverlay });
        emit({ error: "" });
        return secretOverlay;
      } catch (cause) {
        if (newlyUploadedPortraitPath) {
          void repository.removePortrait(newlyUploadedPortraitPath).catch(() => {});
        }
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async revealSheet(
      sheetId: string,
      visibility: SheetVisibility,
      promoteFields?: string[],
    ) {
      try {
        const { sheet, secretOverlay } = await repository.revealSheet(
          sheetId,
          visibility,
          promoteFields,
        );
        mutationEpoch++;
        upsertLocalSheet({ ...sheet, secretOverlay });
        emit({ error: "" });
        return sheet;
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async deleteSheet(sheetId: string) {
      try {
        await repository.deleteSheet(sheetId);
        mutationEpoch++;
        removeLocalSheet(sheetId);
        emit({ error: "" });
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async uploadPortrait(sheetId: string, file: File | Blob) {
      try {
        return await repository.uploadPortrait(sheetId, file);
      } catch (cause) {
        emit({ error: sheetErrorText(cause) });
        throw cause;
      }
    },
    async setPreviewRole(role: SheetRole) {
      if (!repository.setPreviewRole) return;
      repository.setPreviewRole(role);
      emit({ previewRole: role });
      await refresh();
    },
    retryRealtime() {
      mountSubscription();
      void refresh();
    },
    getDiagnostics() {
      return {
        sheetCount: state.sheets.length,
        ruleSystem: state.ruleSystem,
        realtimeStatus: state.realtimeStatus,
        conflictCount,
        coercionCount,
        unreadCount: state.unreadCount,
        activeConflicts: Object.keys(state.conflictsBySheetId),
        repo: repository.getDiagnostics(),
        recentEvents: [...recentEvents],
      };
    },
    dispose() {
      disposed = true;
      if (unsubscribeRepo) {
        unsubscribeRepo();
        unsubscribeRepo = null;
      }
      listeners.clear();
    },
  };
}

export type SheetStore = ReturnType<typeof createSheetStore>;

export function sheetErrorText(cause: unknown): string {
  const code =
    cause && typeof cause === "object"
      ? String((cause as { code?: unknown }).code ?? "")
      : "";
  const text = cause instanceof Error ? cause.message : String(cause);
  if (code === "portrait_too_large") {
    return "压缩后立绘仍超过 1.5 MB，请更换更小的图片。";
  }
  if (code === "storage_quota_exceeded") {
    return "本地浏览器存储空间已满，请清理空间后重试。";
  }
  if (code === "idb_unavailable") {
    return "当前浏览器不可用本地图片存储（IndexedDB）。";
  }
  if (/SHEET_QUOTA_EXCEEDED/.test(text)) {
    return "当前房间的角色卡数量已达上限（60 张）。";
  }
  if (/MODULE_ITEM_LIMIT_EXCEEDED/.test(text)) {
    return "单个属性模块最多支持 24 条记录。";
  }
  if (/SHEET_IS_GM_ONLY/.test(text)) {
    return "未公开档案仅允许通过 GM 机密覆盖层编辑。";
  }
  if (/SHEET_NOT_DELETABLE/.test(text)) {
    return "团队卡和活跃玩家的专属角色卡不可删除。";
  }
  if (/CAMPAIGN_NOT_ACTIVE/.test(text)) {
    return "房间已归档，角色卡处于只读状态。";
  }
  if (/MAINTENANCE/.test(text)) {
    return "系统维护中，暂不可保存角色卡修改。";
  }
  if (/CAMPAIGN_ROLE_REQUIRED/.test(text)) {
    return "你没有修改该角色卡的权限。";
  }
  if (/INVALID_SHEET_NAME/.test(text)) {
    return "名称长度不符合要求（玩家角色卡 1–40 字，其他档案 1–80 字）。";
  }
  return text;
}
