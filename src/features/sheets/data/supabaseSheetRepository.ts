import { requireSupabase, rpc } from "../../../lib/supabase/client";
import { createSignedUrlCache } from "../../../data/signedUrlCache";
import { normalizePortraitImage } from "./portraitImage";
import type {
  CreateSheetInput,
  ModulePatchOp,
  PatchModuleResult,
  SheetCoreData,
  SheetDiagnosticsEvent,
  SheetEnvelope,
  SheetLoadResult,
  SheetRealtimeStatus,
  SheetRepository,
  SheetRuleSystemId,
  SheetSecretOverlay,
  SheetSubscribeHandlers,
  SheetVisibility,
  UpsertCoreResult,
} from "../domain/types";

const MAX_DIAGNOSTIC_EVENTS = 100;
const MAX_BACKOFF_MS = 30_000;
const CATCHUP_DEBOUNCE_MS = 300;

function mapCoreData(raw: unknown): SheetCoreData {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    return {
      ...obj,
      intro: typeof obj.intro === "string" ? obj.intro : "",
      ...(typeof obj.subtitle === "string" ? { subtitle: obj.subtitle } : {}),
      ...(typeof obj.threatTag === "string" ? { threatTag: obj.threatTag } : {}),
    };
  }
  return { intro: "" };
}

function mapSecretOverlay(
  raw: unknown,
  signedUrls: Map<string, string>,
): SheetSecretOverlay | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const secretPortraitPath =
    typeof obj.secretPortraitPath === "string" ? obj.secretPortraitPath : null;
  return {
    secretPortraitPath,
    secretPortraitUrl: secretPortraitPath
      ? (signedUrls.get(secretPortraitPath) ?? null)
      : null,
    secretCore:
      obj.secretCore && typeof obj.secretCore === "object" && !Array.isArray(obj.secretCore)
        ? (obj.secretCore as Record<string, unknown>)
        : {},
    secretModules:
      obj.secretModules &&
      typeof obj.secretModules === "object" &&
      !Array.isArray(obj.secretModules)
        ? (obj.secretModules as Record<string, unknown>)
        : {},
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
  };
}

function mapSheetRow(
  raw: Record<string, unknown>,
  signedUrls: Map<string, string>,
): SheetEnvelope {
  const portraitPath =
    typeof raw.portraitPath === "string"
      ? raw.portraitPath
      : typeof raw.portrait_path === "string"
        ? raw.portrait_path
        : null;
  const envelope: SheetEnvelope = {
    id: String(raw.id),
    campaignId: String(raw.campaignId ?? raw.campaign_id ?? ""),
    kind: (raw.kind as SheetEnvelope["kind"]) ?? "npc",
    ownerUserId:
      typeof raw.ownerUserId === "string"
        ? raw.ownerUserId
        : typeof raw.owner_user_id === "string"
          ? raw.owner_user_id
          : null,
    visibility: (raw.visibility as SheetVisibility) ?? "revealed",
    schemaVersion: Number(raw.schemaVersion ?? raw.schema_version ?? 1),
    name: String(raw.name ?? ""),
    portraitPath,
    portraitUrl: portraitPath ? (signedUrls.get(portraitPath) ?? null) : null,
    coreData: mapCoreData(raw.coreData ?? raw.core_data),
    modules:
      raw.modules && typeof raw.modules === "object" && !Array.isArray(raw.modules)
        ? (raw.modules as Record<string, unknown>)
        : {},
    version: Number(raw.version ?? 1),
    createdAt: String(raw.createdAt ?? raw.created_at ?? ""),
    updatedAt: String(raw.updatedAt ?? raw.updated_at ?? ""),
  };
  if ("secretOverlay" in raw && raw.secretOverlay) {
    envelope.secretOverlay = mapSecretOverlay(raw.secretOverlay, signedUrls);
  }
  return envelope;
}

function collectPortraitPaths(rows: readonly Record<string, unknown>[]): string[] {
  const paths: string[] = [];
  for (const raw of rows) {
    const pub = raw.portraitPath ?? raw.portrait_path;
    if (typeof pub === "string" && pub) paths.push(pub);
    const overlay = raw.secretOverlay as Record<string, unknown> | undefined;
    if (overlay && typeof overlay.secretPortraitPath === "string" && overlay.secretPortraitPath) {
      paths.push(overlay.secretPortraitPath);
    }
  }
  return paths;
}

export function createSupabaseSheetRepository(
  campaignId: string,
): SheetRepository {
  const client = requireSupabase();
  const portraitBucket = client.storage.from("campaign-portraits");
  const portraitUrlCache = createSignedUrlCache(portraitBucket, {
    ttlSeconds: 1200,
    chunkSize: 50,
  });
  const events: SheetDiagnosticsEvent[] = [];
  let activeChannel: ReturnType<typeof client.channel> | null = null;
  let realtimeStatus: SheetRealtimeStatus = "idle";
  let reconnectAttempts = 0;

  function recordEvent(type: string, detail?: Record<string, unknown>) {
    events.push({ at: new Date().toISOString(), type, detail });
    if (events.length > MAX_DIAGNOSTIC_EVENTS) {
      events.splice(0, events.length - MAX_DIAGNOSTIC_EVENTS);
    }
  }

  async function hydrateOne(raw: Record<string, unknown>): Promise<SheetEnvelope> {
    const paths = collectPortraitPaths([raw]);
    const urls = paths.length
      ? await portraitUrlCache.getMany(paths)
      : new Map<string, string>();
    return mapSheetRow(raw, urls);
  }

  async function hydrateMany(
    rows: readonly Record<string, unknown>[],
  ): Promise<SheetEnvelope[]> {
    const paths = collectPortraitPaths(rows);
    const urls = paths.length
      ? await portraitUrlCache.getMany(paths)
      : new Map<string, string>();
    return rows.map((row) => mapSheetRow(row, urls));
  }

  async function cleanupPortraits(paths: readonly string[]) {
    const clean = [...new Set(paths.filter(Boolean))];
    if (!clean.length) return;
    portraitUrlCache.evictMany(clean);
    try {
      const { error } = await portraitBucket.remove(clean);
      if (error) {
        recordEvent("portrait_cleanup_error", {
          count: clean.length,
          message: String(error.message ?? error),
        });
      }
    } catch (cause) {
      recordEvent("portrait_cleanup_error", {
        count: clean.length,
        message: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  return {
    isDemo: false,

    async load(): Promise<SheetLoadResult> {
      const data = await rpc<{
        ruleSystem?: SheetRuleSystemId;
        sheets?: Record<string, unknown>[];
      }>("get_campaign_sheets", { p_campaign_id: campaignId });
      const ruleSystem: SheetRuleSystemId =
        data?.ruleSystem === "city_of_mist" ? "city_of_mist" : "generic";
      const sheets = await hydrateMany(
        Array.isArray(data?.sheets) ? data.sheets : [],
      );
      recordEvent("sheets_loaded", { count: sheets.length, ruleSystem });
      return { ruleSystem, sheets };
    },

    async createSheet(input: CreateSheetInput): Promise<SheetEnvelope> {
      const res = await rpc<{ ok: true; sheet?: Record<string, unknown> }>(
        "create_campaign_sheet",
        {
          p_campaign_id: campaignId,
          p_kind: input.kind,
          p_visibility: input.visibility ?? "revealed",
          p_name: input.name,
          p_core_data: input.coreData ?? {},
          p_modules: input.modules ?? {},
          p_secret_core: input.secretCore ?? {},
          p_secret_modules: input.secretModules ?? {},
        },
      );
      if (!res?.sheet || typeof res.sheet !== "object") {
        throw new Error("创建角色卡未返回有效数据，请稍后重试。");
      }
      return hydrateOne(res.sheet);
    },

    async assignOwner(sheetId: string, ownerUserId: string | null) {
      const res = await rpc<{
        ok: true;
        sheet: Record<string, unknown>;
        clearedSheetId: string | null;
      }>("assign_campaign_sheet_owner", {
        p_sheet_id: sheetId,
        p_owner_user_id: ownerUserId,
      });
      return {
        sheet: await hydrateOne(res.sheet),
        clearedSheetId: res.clearedSheetId ?? null,
      };
    },

    async saveCore(sheetId, input): Promise<UpsertCoreResult> {
      const res = await rpc<Record<string, unknown>>(
        "upsert_campaign_sheet_core",
        {
          p_sheet_id: sheetId,
          p_name: input.name,
          p_portrait_path: input.portraitPath,
          p_core_data: input.coreData,
          p_expected_version: input.expectedVersion,
        },
      );
      if (res.ok === false && res.status === 409) {
        recordEvent("sheet_core_conflict", { sheetId });
        return {
          ok: false,
          status: 409,
          latestSheet: await hydrateOne(
            res.latestSheet as Record<string, unknown>,
          ),
        };
      }
      const superseded =
        typeof res.supersededPortraitPath === "string"
          ? res.supersededPortraitPath
          : null;
      if (superseded) {
        void cleanupPortraits([superseded]);
      }
      return {
        ok: true,
        sheet: await hydrateOne(res.sheet as Record<string, unknown>),
        supersededPortraitPath: superseded,
      };
    },

    async patchModule(
      sheetId: string,
      moduleKey: string,
      ops: ModulePatchOp[],
    ): Promise<PatchModuleResult> {
      const res = await rpc<Record<string, unknown>>(
        "patch_campaign_sheet_module",
        {
          p_sheet_id: sheetId,
          p_module_key: moduleKey,
          p_ops: ops,
        },
      );
      if (res.ok === false && res.status === 409) {
        recordEvent("sheet_module_conflict", {
          sheetId,
          moduleKey,
          conflictItemId: res.conflictItemId,
        });
        return {
          ok: false,
          status: 409,
          conflictItemId: String(res.conflictItemId ?? ""),
          latestItem:
            (res.latestItem as Record<string, unknown> | null) ?? null,
          latestSheet: await hydrateOne(
            res.latestSheet as Record<string, unknown>,
          ),
        };
      }
      return {
        ok: true,
        sheet: await hydrateOne(res.sheet as Record<string, unknown>),
      };
    },

    async saveSecret(sheetId, input) {
      const res = await rpc<Record<string, unknown>>(
        "upsert_campaign_sheet_secret",
        {
          p_sheet_id: sheetId,
          p_secret_portrait_path: input.secretPortraitPath,
          p_secret_core: input.secretCore,
          p_secret_modules: input.secretModules,
        },
      );
      const superseded =
        typeof res.supersededSecretPortraitPath === "string"
          ? res.supersededSecretPortraitPath
          : null;
      if (superseded) {
        void cleanupPortraits([superseded]);
      }
      const overlayRaw = res.secretOverlay as Record<string, unknown>;
      const secretPath =
        typeof overlayRaw?.secretPortraitPath === "string"
          ? overlayRaw.secretPortraitPath
          : null;
      const urls = secretPath
        ? await portraitUrlCache.getMany([secretPath])
        : new Map<string, string>();
      return {
        secretOverlay: mapSecretOverlay(overlayRaw, urls) ?? {},
      };
    },

    async revealSheet(sheetId, visibility, promoteFields) {
      const args: Record<string, unknown> = {
        p_sheet_id: sheetId,
        p_visibility: visibility,
      };
      if (promoteFields) {
        args.p_promote_fields = promoteFields;
      }
      const res = await rpc<Record<string, unknown>>(
        "reveal_campaign_sheet",
        args,
      );
      const sheet = await hydrateOne(res.sheet as Record<string, unknown>);
      if (visibility === "gm_only" && activeChannel) {
        void activeChannel
          .send({
            type: "broadcast",
            event: "sheet_hidden",
            payload: { sheetId },
          })
          .catch(() => {});
      }
      return {
        sheet,
        secretOverlay: sheet.secretOverlay ?? null,
      };
    },

    async deleteSheet(sheetId: string) {
      const res = await rpc<{
        ok: true;
        deletedSheetId: string;
        deletedPortraitPaths?: string[];
      }>("delete_campaign_sheet", { p_sheet_id: sheetId });
      if (Array.isArray(res.deletedPortraitPaths) && res.deletedPortraitPaths.length) {
        void cleanupPortraits(res.deletedPortraitPaths);
      }
      return { deletedSheetId: res.deletedSheetId ?? sheetId };
    },

    async setRuleSystem(ruleSystem: SheetRuleSystemId) {
      const res = await rpc<{ ok: true; ruleSystem: SheetRuleSystemId }>(
        "set_campaign_rule_system",
        {
          p_campaign_id: campaignId,
          p_rule_system: ruleSystem,
        },
      );
      return res.ruleSystem ?? ruleSystem;
    },

    async uploadPortrait(sheetId: string, file: File | Blob) {
      const normalized = await normalizePortraitImage(file);
      const path = `${campaignId}/sheet-${sheetId}/${crypto.randomUUID()}.${normalized.extension}`;
      const { error } = await portraitBucket.upload(path, normalized.blob, {
        upsert: false,
        contentType: normalized.mimeType,
      });
      if (error) {
        recordEvent("portrait_upload_error", {
          sheetId,
          message: String(error.message ?? error),
        });
        throw error;
      }
      const url = await portraitUrlCache.get(path);
      recordEvent("portrait_uploaded", {
        sheetId,
        bytes: normalized.blob.size,
        mimeType: normalized.mimeType,
      });
      return { path, url };
    },

    async removePortrait(path: string) {
      await cleanupPortraits([path]);
    },

    subscribe(handlers: SheetSubscribeHandlers) {
      let disposed = false;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let catchUpTimer: ReturnType<typeof setTimeout> | null = null;
      let currentChannel: ReturnType<typeof client.channel> | null = null;

      function setStatus(next: SheetRealtimeStatus) {
        if (realtimeStatus === next) return;
        realtimeStatus = next;
        handlers.onStatusChange(next);
      }

      function scheduleCatchUp() {
        if (disposed) return;
        if (catchUpTimer) clearTimeout(catchUpTimer);
        catchUpTimer = setTimeout(() => {
          catchUpTimer = null;
          if (!disposed) handlers.onCatchUp();
        }, CATCHUP_DEBOUNCE_MS);
      }

      function scheduleReconnect() {
        if (disposed || retryTimer) return;
        const base = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** reconnectAttempts);
        reconnectAttempts++;
        const jitter = base * (0.75 + Math.random() * 0.5);
        setStatus("reconnecting");
        recordEvent("realtime_reconnect_scheduled", {
          attempt: reconnectAttempts,
          delayMs: Math.round(jitter),
        });
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!disposed) mountChannel();
        }, jitter);
      }

      function teardownChannel() {
        if (currentChannel) {
          const old = currentChannel;
          currentChannel = null;
          if (activeChannel === old) activeChannel = null;
          void client.removeChannel(old);
        }
      }

      function mountChannel() {
        teardownChannel();
        setStatus(reconnectAttempts > 0 ? "reconnecting" : "connecting");
        const channel = client.channel(`sheets:${campaignId}`, {
          config: { broadcast: { self: false } },
        });
        currentChannel = channel;
        activeChannel = channel;
        let lastSheetsDelRev = -1;
        const handleSheetDeleteSignal = (payload: any) => {
          const row = (payload?.new ?? null) as Record<string, unknown> | null;
          const sheetsRev = Number(row?.sheets_del_rev ?? 0);
          if (sheetsRev > lastSheetsDelRev && sheetsRev > 0) {
            lastSheetsDelRev = sheetsRev;
            recordEvent("sheets_delete_signal", { sheetsRev });
            scheduleCatchUp();
          } else if (sheetsRev > lastSheetsDelRev) {
            lastSheetsDelRev = sheetsRev;
          }
        };

        for (const event of ["INSERT", "UPDATE"] as const) {
          channel.on(
            "postgres_changes",
            {
              event,
              schema: "public",
              table: "campaign_sheets",
              filter: `campaign_id=eq.${campaignId}`,
            },
            (payload) => {
              const row = payload.new as Record<string, unknown> | null;
              if (!row?.id) return;
              void hydrateOne(row)
                .then((sheet) => {
                  if (!disposed) handlers.onSheetUpsert(sheet);
                })
                .catch((cause) => {
                  recordEvent("realtime_hydrate_error", {
                    message: cause instanceof Error ? cause.message : String(cause),
                  });
                });
            },
          );
          channel.on(
            "postgres_changes",
            {
              event,
              schema: "public",
              table: "room_delete_signals",
              filter: `campaign_id=eq.${campaignId}`,
            },
            handleSheetDeleteSignal,
          );
        }

        channel.on("broadcast", { event: "sheet_hidden" }, (packet) => {
          const sheetId = String(
            (packet?.payload as Record<string, unknown> | null)?.sheetId ?? "",
          );
          if (!sheetId) return;
          recordEvent("sheet_hidden_received", { sheetId });
          handlers.onSheetHidden(sheetId);
        });

        channel.subscribe((status) => {
          if (disposed || currentChannel !== channel) return;
          if (status === "SUBSCRIBED") {
            reconnectAttempts = 0;
            setStatus("subscribed");
            scheduleCatchUp();
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            recordEvent("realtime_status", { status });
            scheduleReconnect();
          }
        });
      }

      const onOnline = () => {
        if (disposed) return;
        if (realtimeStatus !== "subscribed") {
          reconnectAttempts = 0;
          mountChannel();
        } else {
          scheduleCatchUp();
        }
      };
      const onOffline = () => {
        if (!disposed) setStatus("offline");
      };
      const onVisibilityChange = () => {
        if (!disposed && typeof document !== "undefined" && document.visibilityState === "visible") {
          scheduleCatchUp();
        }
      };

      if (typeof window !== "undefined") {
        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
      }
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibilityChange);
      }

      mountChannel();

      return () => {
        disposed = true;
        if (retryTimer) clearTimeout(retryTimer);
        if (catchUpTimer) clearTimeout(catchUpTimer);
        if (typeof window !== "undefined") {
          window.removeEventListener("online", onOnline);
          window.removeEventListener("offline", onOffline);
        }
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", onVisibilityChange);
        }
        teardownChannel();
        portraitUrlCache.clear();
      };
    },

    getDiagnostics() {
      return {
        realtimeStatus,
        reconnectAttempts,
        signedUrlCache: portraitUrlCache.getStats(),
        recentEvents: [...events],
      };
    },
  };
}
