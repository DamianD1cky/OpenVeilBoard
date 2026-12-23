import {
  LocalBlobStoreError,
  createLocalBlobStore,
  type LocalBlobStore,
} from "../../../data/localBlobStore.ts";
import { createDefaultGenericModules } from "../plugins/genericPluginCore.ts";
import {
  DEMO_PRESET_SEEDS,
} from "../domain/characterPresets.ts";
import type {
  CreateSheetInput,
  ModulePatchOp,
  PatchModuleResult,
  SheetCoreData,
  SheetEnvelope,
  SheetLoadResult,
  SheetRepository,
  SheetRole,
  SheetRuleSystemId,
  SheetSecretOverlay,
  SheetSubscribeHandlers,
  SheetVisibility,
  UpsertCoreResult,
} from "../domain/types.ts";

interface PersistedDemoSheets {
  schemaVersion: 1;
  ruleSystem: SheetRuleSystemId;
  sheets: SheetEnvelope[];
  seededPresets?: string[];
}

export interface LocalStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CreateLocalSheetRepositoryOptions {
  storage?: LocalStorageLike;
  blobStore?: LocalBlobStore;
  initialRole?: SheetRole;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function seedDemoSheets(campaignId: string): SheetEnvelope[] {
  const now = new Date().toISOString();
  return [
    {
      id: `demo-crew-${campaignId}`,
      campaignId,
      kind: "crew",
      ownerUserId: null,
      visibility: "revealed",
      schemaVersion: 1,
      name: "灰雾港调查小队",
      portraitPath: null,
      portraitUrl: null,
      coreData: {
        intro: "共享线索池、联络人与公共行动点。",
        subtitle: "团队档案",
      },
      modules: createDefaultGenericModules("crew"),
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `demo-pc-${campaignId}`,
      campaignId,
      kind: "pc",
      ownerUserId: "demo",
      visibility: "revealed",
      schemaVersion: 1,
      name: "林探员",
      portraitPath: null,
      portraitUrl: null,
      coreData: {
        intro: "曾任港区刑警，熟悉码头暗线与钟表铺旧案。",
        subtitle: "私家侦探",
      },
      modules: createDefaultGenericModules("pc"),
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    ...DEMO_PRESET_SEEDS.flatMap((seed) => seed.buildSheets(campaignId, now)),
    {
      id: `demo-npc-${campaignId}`,
      campaignId,
      kind: "npc",
      ownerUserId: null,
      visibility: "revealed",
      schemaVersion: 1,
      name: "老钟表匠",
      portraitPath: null,
      portraitUrl: null,
      coreData: {
        intro: "黑鸦巷 17 号店主，手握停在 22:15 的怀表线索。",
        subtitle: "关键线人",
      },
      modules: createDefaultGenericModules("npc"),
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `demo-danger-${campaignId}`,
      campaignId,
      kind: "danger",
      ownerUserId: null,
      visibility: "gm_only",
      schemaVersion: 1,
      name: "未公开档案",
      portraitPath: null,
      portraitUrl: null,
      coreData: { intro: "" },
      modules: {},
      secretOverlay: {
        secretPortraitPath: null,
        secretPortraitUrl: null,
        secretCore: {
          name: "迷雾守望者",
          intro: "在灯塔阴影中操纵潮汐仪式的幕后存在。",
          threatTag: "高危",
          gmNotes: "弱点：对强光与真名敏感。",
        },
        secretModules: createDefaultGenericModules("danger"),
        updatedAt: now,
      },
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function createLocalSheetRepository(
  campaignId: string,
  options: CreateLocalSheetRepositoryOptions = {},
): SheetRepository {
  const storageKey = `veilboard:demo:sheets:${campaignId}`;
  const memoryFallback = new Map<string, string>();
  const storage: LocalStorageLike = options.storage ?? {
    getItem: (key) =>
      typeof localStorage !== "undefined"
        ? localStorage.getItem(key)
        : (memoryFallback.get(key) ?? null),
    setItem: (key, value) => {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, value);
      } else {
        memoryFallback.set(key, value);
      }
    },
  };
  const blobStore =
    options.blobStore ??
    createLocalBlobStore("veilboard-local-portraits", "portraits");
  let previewRole: SheetRole = options.initialRole ?? "gm";
  const subscribers = new Set<SheetSubscribeHandlers>();

  function readState(): PersistedDemoSheets {
    const raw = storage.getItem(storageKey);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<PersistedDemoSheets>;
        if (
          parsed &&
          parsed.schemaVersion === 1 &&
          Array.isArray(parsed.sheets) &&
          parsed.sheets.length > 0
        ) {
          const seededPresets = Array.isArray(parsed.seededPresets)
            ? parsed.seededPresets.filter(
                (entry): entry is string => typeof entry === "string",
              )
            : [];
          const nextState: PersistedDemoSheets = {
            schemaVersion: 1,
            ruleSystem:
              parsed.ruleSystem === "city_of_mist" ? "city_of_mist" : "generic",
            sheets: [...parsed.sheets],
            seededPresets: [...seededPresets],
          };
          let presetsChanged = false;
          for (const seed of DEMO_PRESET_SEEDS) {
            const classicId = `demo-pc-${seed.slug}-classic-${campaignId}`;
            const obsidianId = `demo-pc-${seed.slug}-obsidian-${campaignId}`;
            const unifiedId = `demo-pc-${seed.slug}-${campaignId}`;
            const classicItem = nextState.sheets.find((item) => item.id === classicId);
            const obsidianItem = nextState.sheets.find((item) => item.id === obsidianId);
            const hasUnified = nextState.sheets.some((item) => item.id === unifiedId);
            if (
              !hasUnified &&
              classicItem &&
              obsidianItem &&
              classicItem.version === 1 &&
              obsidianItem.version === 1
            ) {
              const unifiedSheets = seed.buildSheets(campaignId, classicItem.createdAt);
              const insertIndex = nextState.sheets.findIndex((item) => item.id === classicId);
              nextState.sheets = nextState.sheets.filter(
                (item) => item.id !== classicId && item.id !== obsidianId,
              );
              nextState.sheets.splice(Math.max(0, insertIndex), 0, ...unifiedSheets);
              presetsChanged = true;
            }
          }
          const existingIds = new Set(nextState.sheets.map((item) => item.id));
          for (const seed of DEMO_PRESET_SEEDS) {
            if (nextState.seededPresets?.includes(seed.key)) continue;
            const missing = seed
              .buildSheets(campaignId)
              .filter((item) => !existingIds.has(item.id));
            for (const item of missing) {
              existingIds.add(item.id);
              nextState.sheets.push(item);
            }
            nextState.seededPresets = [
              ...(nextState.seededPresets ?? []),
              seed.key,
            ];
            presetsChanged = true;
          }
          if (presetsChanged) {
            writeState(nextState);
          }
          return nextState;
        }
      } catch {
        // Fall through to lazy seed below.
      }
    }
    const seeded: PersistedDemoSheets = {
      schemaVersion: 1,
      ruleSystem: "generic",
      sheets: seedDemoSheets(campaignId),
      seededPresets: DEMO_PRESET_SEEDS.map((seed) => seed.key),
    };
    writeState(seeded);
    return seeded;
  }

  function writeState(next: PersistedDemoSheets) {
    try {
      storage.setItem(storageKey, JSON.stringify(next));
    } catch (cause) {
      const name = String((cause as { name?: unknown })?.name ?? "");
      if (name === "QuotaExceededError" || /quota/i.test(String(cause))) {
        throw new LocalBlobStoreError("storage_quota_exceeded", undefined, {
          cause,
        });
      }
      throw cause;
    }
  }

  async function hydrateSheet(sheet: SheetEnvelope): Promise<SheetEnvelope> {
    const cloned = deepClone(sheet);
    if (cloned.portraitPath) {
      try {
        cloned.portraitUrl = await blobStore.getUrl(cloned.portraitPath);
      } catch {
        cloned.portraitUrl = null;
      }
    } else {
      cloned.portraitUrl = null;
    }
    if (cloned.secretOverlay?.secretPortraitPath) {
      try {
        cloned.secretOverlay.secretPortraitUrl = await blobStore.getUrl(
          cloned.secretOverlay.secretPortraitPath,
        );
      } catch {
        cloned.secretOverlay.secretPortraitUrl = null;
      }
    }
    return cloned;
  }

  function projectForRole(sheet: SheetEnvelope): SheetEnvelope | null {
    if (previewRole !== "gm" && sheet.visibility === "gm_only") {
      return null;
    }
    const copy = deepClone(sheet);
    if (previewRole !== "gm") {
      delete copy.secretOverlay;
    }
    return copy;
  }

  function assertCanWriteSheet(sheet: SheetEnvelope) {
    if (previewRole === "gm") return;
    if (
      previewRole === "player" &&
      (sheet.kind === "crew" ||
        (sheet.kind === "pc" && sheet.ownerUserId === "demo"))
    ) {
      return;
    }
    throw new Error("CAMPAIGN_ROLE_REQUIRED");
  }

  function assertGm() {
    if (previewRole !== "gm") {
      throw new Error("CAMPAIGN_ROLE_REQUIRED");
    }
  }

  function notifyUpsert(sheet: SheetEnvelope) {
    const visible = projectForRole(sheet);
    if (!visible) return;
    for (const handler of subscribers) {
      handler.onSheetUpsert(visible);
    }
  }

  return {
    isDemo: true,

    setPreviewRole(role: SheetRole) {
      previewRole = role;
    },

    getPreviewRole() {
      return previewRole;
    },

    async load(): Promise<SheetLoadResult> {
      const state = readState();
      const hydrated = await Promise.all(state.sheets.map(hydrateSheet));
      const visible = hydrated
        .map(projectForRole)
        .filter((item): item is SheetEnvelope => item !== null);
      return { ruleSystem: state.ruleSystem, sheets: visible };
    },

    async createSheet(input: CreateSheetInput): Promise<SheetEnvelope> {
      assertGm();
      const state = readState();
      if (state.sheets.length >= 60) {
        throw new Error("SHEET_QUOTA_EXCEEDED");
      }
      const trimmedName = input.name.trim();
      const maxLen = input.kind === "pc" ? 40 : 80;
      if (!trimmedName || trimmedName.length > maxLen) {
        throw new Error("INVALID_SHEET_NAME");
      }
      const visibility: SheetVisibility =
        input.kind === "pc" ? "revealed" : (input.visibility ?? "revealed");
      const now = new Date().toISOString();
      const id = `demo-${input.kind}-${crypto.randomUUID().slice(0, 8)}`;
      const coreData: SheetCoreData = {
        intro: "",
        ...(input.coreData ?? {}),
      };
      const modules = input.modules ?? {};
      const created: SheetEnvelope =
        visibility === "gm_only"
          ? {
              id,
              campaignId,
              kind: input.kind,
              ownerUserId: null,
              visibility: "gm_only",
              schemaVersion: 1,
              name: "未公开档案",
              portraitPath: null,
              portraitUrl: null,
              coreData: { intro: "" },
              modules: {},
              secretOverlay: {
                secretPortraitPath: null,
                secretPortraitUrl: null,
                secretCore: {
                  ...coreData,
                  ...(input.secretCore ?? {}),
                  name: trimmedName,
                },
                secretModules: {
                  ...modules,
                  ...(input.secretModules ?? {}),
                },
                updatedAt: now,
              },
              version: 1,
              createdAt: now,
              updatedAt: now,
            }
          : {
              id,
              campaignId,
              kind: input.kind,
              ownerUserId: null,
              visibility: "revealed",
              schemaVersion: 1,
              name: trimmedName,
              portraitPath: null,
              portraitUrl: null,
              coreData,
              modules,
              ...(input.secretCore || input.secretModules
                ? {
                    secretOverlay: {
                      secretPortraitPath: null,
                      secretPortraitUrl: null,
                      secretCore: input.secretCore ?? {},
                      secretModules: input.secretModules ?? {},
                      updatedAt: now,
                    },
                  }
                : {}),
              version: 1,
              createdAt: now,
              updatedAt: now,
            };
      state.sheets.push(created);
      writeState(state);
      const hydrated = await hydrateSheet(created);
      notifyUpsert(hydrated);
      return projectForRole(hydrated)!;
    },

    async assignOwner(sheetId: string, ownerUserId: string | null) {
      assertGm();
      const state = readState();
      const target = state.sheets.find((s) => s.id === sheetId);
      if (!target) throw new Error("SHEET_NOT_FOUND");
      if (target.kind !== "pc") throw new Error("INVALID_SHEET_KIND");
      let clearedSheetId: string | null = null;
      if (ownerUserId) {
        const prior = state.sheets.find(
          (s) =>
            s.kind === "pc" && s.ownerUserId === ownerUserId && s.id !== sheetId,
        );
        if (prior) {
          prior.ownerUserId = null;
          prior.version++;
          prior.updatedAt = new Date().toISOString();
          clearedSheetId = prior.id;
        }
      }
      target.ownerUserId = ownerUserId;
      target.version++;
      target.updatedAt = new Date().toISOString();
      writeState(state);
      const hydrated = await hydrateSheet(target);
      notifyUpsert(hydrated);
      return { sheet: projectForRole(hydrated)!, clearedSheetId };
    },

    async saveCore(sheetId, input): Promise<UpsertCoreResult> {
      const state = readState();
      const target = state.sheets.find((s) => s.id === sheetId);
      if (!target) throw new Error("SHEET_NOT_FOUND");
      assertCanWriteSheet(target);
      if (target.visibility === "gm_only") {
        throw new Error("SHEET_IS_GM_ONLY");
      }
      const trimmedName = input.name.trim();
      const maxLen = target.kind === "pc" ? 40 : 80;
      if (!trimmedName || trimmedName.length > maxLen) {
        throw new Error("INVALID_SHEET_NAME");
      }
      if (target.version !== input.expectedVersion) {
        const latest = projectForRole(await hydrateSheet(target))!;
        return { ok: false, status: 409, latestSheet: latest };
      }
      const supersededPortraitPath =
        target.portraitPath && target.portraitPath !== input.portraitPath
          ? target.portraitPath
          : null;
      target.name = trimmedName;
      target.portraitPath = input.portraitPath;
      target.coreData = deepClone(input.coreData);
      target.version++;
      target.updatedAt = new Date().toISOString();
      writeState(state);
      if (supersededPortraitPath) {
        void blobStore.remove(supersededPortraitPath).catch(() => {});
      }
      const hydrated = await hydrateSheet(target);
      notifyUpsert(hydrated);
      return {
        ok: true,
        sheet: projectForRole(hydrated)!,
        supersededPortraitPath,
      };
    },

    async patchModule(
      sheetId: string,
      moduleKey: string,
      ops: ModulePatchOp[],
    ): Promise<PatchModuleResult> {
      const state = readState();
      const target = state.sheets.find((s) => s.id === sheetId);
      if (!target) throw new Error("SHEET_NOT_FOUND");
      assertCanWriteSheet(target);
      if (target.visibility === "gm_only") {
        throw new Error("SHEET_IS_GM_ONLY");
      }
      const currentMod = isPlainObject(target.modules[moduleKey])
        ? deepClone(target.modules[moduleKey] as Record<string, unknown>)
        : {};
      const currentItems = isPlainObject(currentMod.items)
        ? deepClone(currentMod.items as Record<string, Record<string, unknown>>)
        : {};
      for (const op of ops) {
        const existing = currentItems[op.itemId];
        if (op.op === "upsert_item") {
          if (op.expectedItemVersion === null) {
            if (existing) {
              return {
                ok: false,
                status: 409,
                conflictItemId: op.itemId,
                latestItem: deepClone(existing),
                latestSheet: projectForRole(await hydrateSheet(target))!,
              };
            }
            const { v: _ignored, ...rest } = op.fields;
            currentItems[op.itemId] = { ...rest, v: 1 };
          } else {
            if (!existing || Number(existing.v ?? 0) !== op.expectedItemVersion) {
              return {
                ok: false,
                status: 409,
                conflictItemId: op.itemId,
                latestItem: existing ? deepClone(existing) : null,
                latestSheet: projectForRole(await hydrateSheet(target))!,
              };
            }
            const { v: _ignored, ...rest } = op.fields;
            currentItems[op.itemId] = {
              ...existing,
              ...rest,
              v: op.expectedItemVersion + 1,
            };
          }
        } else if (op.op === "remove_item") {
          if (!existing || Number(existing.v ?? 0) !== op.expectedItemVersion) {
            return {
              ok: false,
              status: 409,
              conflictItemId: op.itemId,
              latestItem: existing ? deepClone(existing) : null,
              latestSheet: projectForRole(await hydrateSheet(target))!,
            };
          }
          delete currentItems[op.itemId];
        } else if (op.op === "delta_value") {
          if (!existing || typeof existing.value !== "number") {
            return {
              ok: false,
              status: 409,
              conflictItemId: op.itemId,
              latestItem: existing ? deepClone(existing) : null,
              latestSheet: projectForRole(await hydrateSheet(target))!,
            };
          }
          currentItems[op.itemId] = {
            ...existing,
            value: existing.value + op.delta,
            v: Number(existing.v ?? 0) + 1,
          };
        }
      }
      if (Object.keys(currentItems).length > 24) {
        throw new Error("MODULE_ITEM_LIMIT_EXCEEDED");
      }
      target.modules = {
        ...target.modules,
        [moduleKey]: {
          ...currentMod,
          items: currentItems,
        },
      };
      target.version++;
      target.updatedAt = new Date().toISOString();
      writeState(state);
      const hydrated = await hydrateSheet(target);
      notifyUpsert(hydrated);
      return { ok: true, sheet: projectForRole(hydrated)! };
    },

    async saveSecret(sheetId, input) {
      assertGm();
      const state = readState();
      const target = state.sheets.find((s) => s.id === sheetId);
      if (!target) throw new Error("SHEET_NOT_FOUND");
      const prevPortrait = target.secretOverlay?.secretPortraitPath ?? null;
      const nextOverlay: SheetSecretOverlay = {
        secretPortraitPath: input.secretPortraitPath,
        secretPortraitUrl: null,
        secretCore: deepClone(input.secretCore),
        secretModules: deepClone(input.secretModules),
        updatedAt: new Date().toISOString(),
      };
      target.secretOverlay = nextOverlay;
      writeState(state);
      if (
        prevPortrait &&
        prevPortrait !== input.secretPortraitPath &&
        prevPortrait !== target.portraitPath
      ) {
        void blobStore.remove(prevPortrait).catch(() => {});
      }
      const hydrated = await hydrateSheet(target);
      notifyUpsert(hydrated);
      return { secretOverlay: hydrated.secretOverlay ?? {} };
    },

    async revealSheet(sheetId, visibility, promoteFields) {
      assertGm();
      const state = readState();
      const target = state.sheets.find((s) => s.id === sheetId);
      if (!target) throw new Error("SHEET_NOT_FOUND");
      if (target.kind !== "npc" && target.kind !== "danger") {
        throw new Error("INVALID_SHEET_KIND");
      }
      const fields = promoteFields ?? [
        "name",
        "portrait",
        "intro",
        "subtitle",
        "threatTag",
        "modules",
      ];
      const overlay = target.secretOverlay;
      if (visibility === "revealed") {
        if (overlay) {
          const secCore = overlay.secretCore ?? {};
          if (fields.includes("name") && typeof secCore.name === "string" && secCore.name.trim()) {
            target.name = secCore.name.trim().slice(0, 80);
          }
          if (fields.includes("portrait") && overlay.secretPortraitPath) {
            target.portraitPath = overlay.secretPortraitPath;
          }
          for (const coreKey of ["intro", "subtitle", "threatTag"] as const) {
            if (fields.includes(coreKey) && coreKey in secCore) {
              target.coreData = {
                ...target.coreData,
                [coreKey]: secCore[coreKey],
              };
            }
          }
          if (fields.includes("modules") && overlay.secretModules) {
            target.modules = {
              ...target.modules,
              ...deepClone(overlay.secretModules),
            };
          }
        }
        target.visibility = "revealed";
        target.version++;
        target.updatedAt = new Date().toISOString();
      } else if (target.visibility === "revealed") {
        target.secretOverlay = {
          secretPortraitPath:
            target.portraitPath ?? overlay?.secretPortraitPath ?? null,
          secretPortraitUrl: null,
          secretCore: {
            ...(overlay?.secretCore ?? {}),
            ...deepClone(target.coreData),
            name: target.name,
          },
          secretModules: {
            ...(overlay?.secretModules ?? {}),
            ...deepClone(target.modules),
          },
          updatedAt: new Date().toISOString(),
        };
        target.visibility = "gm_only";
        target.name = "未公开档案";
        target.portraitPath = null;
        target.portraitUrl = null;
        target.coreData = { intro: "" };
        target.modules = {};
        target.version++;
        target.updatedAt = new Date().toISOString();
      }
      writeState(state);
      const hydrated = await hydrateSheet(target);
      notifyUpsert(hydrated);
      return {
        sheet: projectForRole(hydrated)!,
        secretOverlay: hydrated.secretOverlay ?? null,
      };
    },

    async deleteSheet(sheetId: string) {
      assertGm();
      const state = readState();
      const target = state.sheets.find((s) => s.id === sheetId);
      if (!target) throw new Error("SHEET_NOT_FOUND");
      if (target.kind === "crew" || (target.kind === "pc" && target.ownerUserId)) {
        throw new Error("SHEET_NOT_DELETABLE");
      }
      const paths = [
        target.portraitPath,
        target.secretOverlay?.secretPortraitPath,
      ].filter((path): path is string => Boolean(path));
      state.sheets = state.sheets.filter((s) => s.id !== sheetId);
      writeState(state);
      for (const path of paths) {
        void blobStore.remove(path).catch(() => {});
      }
      for (const handler of subscribers) {
        handler.onSheetDelete(sheetId);
      }
      return { deletedSheetId: sheetId };
    },

    async setRuleSystem(ruleSystem: SheetRuleSystemId) {
      assertGm();
      const state = readState();
      state.ruleSystem = ruleSystem;
      writeState(state);
      return ruleSystem;
    },

    async uploadPortrait(sheetId: string, file: File | Blob) {
      const state = readState();
      const target = state.sheets.find((s) => s.id === sheetId);
      if (!target) throw new Error("SHEET_NOT_FOUND");
      assertCanWriteSheet(target);
      const path = `${campaignId}/sheet-${sheetId}/${crypto.randomUUID()}.webp`;
      const url = await blobStore.put(path, file);
      return { path, url };
    },

    async removePortrait(path: string) {
      await blobStore.remove(path);
    },

    subscribe(handlers: SheetSubscribeHandlers) {
      subscribers.add(handlers);
      handlers.onStatusChange("subscribed");
      return () => {
        subscribers.delete(handlers);
      };
    },

    getDiagnostics() {
      return {
        mode: "demo",
        previewRole,
        realtimeStatus: "subscribed",
      };
    },
  };
}
