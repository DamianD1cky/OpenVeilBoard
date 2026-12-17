import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { createRoomSyncHub } from "../src/data/roomSyncHub.ts";
import { createHubBlueprintChannel } from "../src/features/terminal-blueprint/blueprintChannel.ts";
import { createBoardStore } from "../src/domain/boardStore.ts";
import { defaultCampaignClock } from "../src/features/campaign/domain/campaignClock.ts";
import {
  classifyAuthSessionError,
  createSessionStore,
} from "../src/features/access/domain/sessionStore.ts";
import { createSheetStore } from "../src/features/sheets/domain/sheetStore.ts";
import {
  exportSanitizedDiagnosticsJson,
  readRegisteredDiagnostics,
  recordAuthTransientNetworkError,
  registerTacticalMapDiagnostics,
  resetAuthTransientNetworkErrorsForTest,
  sanitizeDiagnosticsValue,
} from "../src/lib/diagnosticsRegistry.ts";

function createFakeRealtimeClient() {
  const activeChannels = [];
  const createdChannels = [];
  const removedChannels = [];

  function makeChannel(topic) {
    const postgresHandlers = [];
    const broadcastHandlers = [];
    const sentBroadcasts = [];
    let subscribeCb = null;
    const channel = {
      topic,
      postgresHandlers,
      broadcastHandlers,
      sentBroadcasts,
      on(type, filter, callback) {
        if (type === "postgres_changes") {
          postgresHandlers.push({ filter, callback });
        } else if (type === "broadcast") {
          broadcastHandlers.push({ filter, callback });
        }
        return channel;
      },
      subscribe(callback) {
        subscribeCb = callback ?? null;
        return channel;
      },
      async send(packet) {
        sentBroadcasts.push(packet);
        return "ok";
      },
      emitStatus(status, err) {
        subscribeCb?.(status, err);
      },
      emitPostgres(table, event, payload) {
        for (const entry of postgresHandlers) {
          if (
            entry.filter.table === table &&
            (entry.filter.event === "*" || entry.filter.event === event)
          ) {
            entry.callback(payload);
          }
        }
      },
      emitBroadcast(event, payload) {
        for (const entry of broadcastHandlers) {
          if (entry.filter.event === "*" || entry.filter.event === event) {
            entry.callback({ event, payload });
          }
        }
      },
    };
    createdChannels.push(channel);
    activeChannels.push(channel);
    return channel;
  }

  return {
    activeChannels,
    createdChannels,
    removedChannels,
    client: {
      channel(topic) {
        return makeChannel(topic);
      },
      async removeChannel(channel) {
        await Promise.resolve();
        removedChannels.push(channel);
        const idx = activeChannels.indexOf(channel);
        if (idx >= 0) activeChannels.splice(idx, 1);
        return "ok";
      },
    },
  };
}

test("RoomSyncHub：单频道复用、去重过滤、蓝图适配与重连协调", async () => {
  const fake = createFakeRealtimeClient();
  const hub = createRoomSyncHub("camp-1", {
    client: fake.client,
    baseBackoffMs: 10,
    maxBackoffMs: 30,
    random: () => 0,
  });

  const events = [];
  const unsubNotes = hub.onPostgresChange(
    { event: "INSERT", schema: "public", table: "notes", filter: "campaign_id=eq.camp-1" },
    () => events.push("notes_insert"),
  );
  const unsubDel1 = hub.onPostgresChange(
    { event: "*", schema: "public", table: "room_delete_signals", filter: "campaign_id=eq.camp-1" },
    () => events.push("del_1"),
  );
  const unsubDel2 = hub.onPostgresChange(
    { event: "*", schema: "public", table: "room_delete_signals", filter: "campaign_id=eq.camp-1" },
    () => events.push("del_2"),
  );
  const unsubChat = hub.onBroadcast("terminal_chat", (payload) => {
    events.push(`chat:${payload.text}`);
  });

  let reconnects = 0;
  hub.onReconnect(() => {
    reconnects += 1;
  });

  // Microtask mount runs once for all synchronous registrations
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fake.createdChannels.length, 1);
  assert.equal(fake.activeChannels.length, 1);
  assert.equal(fake.activeChannels[0].topic, "room:camp-1");
  assert.equal(hub.getDiagnostics().activeChannelCount, 1);
  // Identical room_delete_signals filter is deduplicated to 1 Postgres binding
  assert.equal(fake.activeChannels[0].postgresHandlers.length, 2);

  const ch1 = fake.activeChannels[0];
  ch1.emitStatus("SUBSCRIBED");
  assert.equal(hub.getStatus(), "subscribed");
  assert.equal(reconnects, 0);

  ch1.emitPostgres("room_delete_signals", "UPDATE", { new: { notes_del_rev: 1 } });
  ch1.emitBroadcast("terminal_chat", { text: "hello" });
  assert.deepEqual(events, ["del_1", "del_2", "chat:hello"]);

  const sendStatus = await hub.sendBroadcast("sheet_hidden", { sheetId: "s-1" });
  assert.equal(sendStatus, "ok");
  assert.equal(ch1.sentBroadcasts.length, 1);
  assert.equal(ch1.sentBroadcasts[0].event, "sheet_hidden");

  // Attach blueprint channel adapter dynamically on the same hub
  const blueprintSignals = [];
  const blueprintStatuses = [];
  const bpFactory = createHubBlueprintChannel(hub);
  const bpHandle = bpFactory("camp-1", {
    onSyncSignal: (sig) => blueprintSignals.push(sig),
    onTokenDrag: () => {},
    onRadarPing: () => {},
    onStatusChange: (status) => blueprintStatuses.push(status),
    onReconnect: () => {},
  });

  // Wait for async teardown + remount for the new blueprint_sync filter
  await delay(10);
  assert.equal(fake.removedChannels.length, 1);
  assert.equal(fake.activeChannels.length, 1);
  assert.equal(hub.getDiagnostics().activeChannelCount, 1);

  const ch2 = fake.activeChannels[0];
  ch2.emitStatus("SUBSCRIBED");
  assert.equal(blueprintStatuses.at(-1), "SUBSCRIBED");
  ch2.emitPostgres("blueprint_sync", "UPDATE", {
    new: { catalog_rev: 2, updated_floor_id: "floor-1", floor_rev: 5 },
  });
  assert.deepEqual(blueprintSignals, [
    { catalogRev: 2, updatedFloorId: "floor-1", floorRev: 5 },
  ]);

  // Simulate drop + backoff reconnect
  ch2.emitStatus("CLOSED");
  assert.equal(hub.getStatus(), "reconnecting");
  await delay(25);
  assert.equal(fake.activeChannels.length, 1);
  const ch3 = fake.activeChannels[0];
  ch3.emitStatus("SUBSCRIBED");
  assert.equal(reconnects, 1);
  assert.equal(hub.getDiagnostics().reconnectCount, 1);

  bpHandle.dispose();
  unsubNotes();
  unsubDel1();
  unsubDel2();
  unsubChat();
  hub.dispose();
  await delay(5);
  assert.equal(fake.activeChannels.length, 0);
});

test("diagnosticsRegistry：脱敏剥离 JWT、签名 URL、邮箱与 GM 机密字段", () => {
  resetAuthTransientNetworkErrorsForTest();
  recordAuthTransientNetworkError();
  const syntheticJwt = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(JSON.stringify({ sub: "1234567890" })).toString("base64url"),
    "signatureValue12345",
  ].join(".");
  const dirty = {
    email: "gm@example.com",
    gm_image_path: "c/map/gm-secret.webp",
    secretOverlay: { secretCore: { intro: "top secret" } },
    url: "https://storage.local/object/sign/a.webp?token=secret-token-123&width=100",
    note: `Bearer ${syntheticJwt} contact pl@test.io`,
  };
  const clean = sanitizeDiagnosticsValue(dirty);
  assert.equal("email" in clean, false);
  assert.equal("gm_image_path" in clean, false);
  assert.equal("secretOverlay" in clean, false);
  assert.ok(!clean.url.includes("secret-token-123"));
  assert.ok(clean.url.includes("token=[REDACTED]"));
  assert.ok(!clean.note.includes(syntheticJwt.slice(0, 12)));
  assert.ok(!clean.note.includes("pl@test.io"));

  const diag = readRegisteredDiagnostics();
  assert.equal(diag.boardRealtime.authTransientNetworkErrors, 1);
  const unregisterMap = registerTacticalMapDiagnostics(() => ({
    activeSceneId: "scene-1",
    repositoryMode: "supabase",
    bodyRev: 2,
    tokensRev: 5,
    pendingMoveCount: 0,
    imageCacheSize: 1,
    imageErrorCount: 0,
    textureCopySecurityErrorCount: 0,
    authDeniedCount: 0,
    tokens: [
      {
        id: "tok-secret",
        label: "潜伏教主",
        faction: "enemy",
        ownerUserId: "gm-secret-user",
        x: 320,
        y: 640,
        screenX: 120,
        screenY: 240,
      },
    ],
  }));
  const exported = exportSanitizedDiagnosticsJson({ extraEmail: "x@y.com" });
  unregisterMap();
  assert.ok(!exported.includes("x@y.com"));
  assert.ok(!exported.includes("潜伏教主"));
  assert.ok(!exported.includes("gm-secret-user"));
  assert.ok(!exported.includes("\"tokens\""));
  assert.ok(exported.includes("\"activeSceneId\": \"scene-1\""));
  resetAuthTransientNetworkErrorsForTest();
});

test("boardStore：refresh 即时单飞，scheduleRefresh 合流防抖并统计 coalesced", async () => {
  let loadCalls = 0;
  let notifyChange = null;
  const repo = {
    async load() {
      loadCalls += 1;
      return {
        notes: [],
        edges: [],
        members: [],
        clock: defaultCampaignClock(),
      };
    },
    subscribe(onChange) {
      notifyChange = onChange;
      return () => {};
    },
  };

  const store = createBoardStore(repo, "room-1", { id: "u1", name: "PL" });
  await store.refresh();
  assert.equal(loadCalls, 1);

  // Burst of 4 scheduled refreshes coalesces into 1 load
  store.scheduleRefresh(25);
  store.scheduleRefresh(25);
  store.scheduleRefresh(25);
  store.scheduleRefresh(25);
  assert.equal(loadCalls, 1);
  await delay(45);
  assert.equal(loadCalls, 2);
  assert.equal(store.getRefreshStats().refreshCoalescedCount, 3);

  // Realtime callback routes through scheduleRefresh and dispose cancels pending timer
  notifyChange();
  store.dispose();
  await delay(230);
  assert.equal(loadCalls, 2);
});

test("sessionStore & classifyAuthSessionError：5 分钟缓存、瞬时网络保留会话、鉴权错误清空", async () => {
  assert.equal(classifyAuthSessionError(new Error("Failed to fetch")), "transient_network");
  assert.equal(classifyAuthSessionError({ status: 503, message: "Service Unavailable" }), "transient_network");
  assert.equal(classifyAuthSessionError(new Error("SESSION_CHANGED")), "transient_network");
  assert.equal(classifyAuthSessionError(new Error("ACCOUNT_DISABLED")), "auth_fatal");
  assert.equal(classifyAuthSessionError(new Error("AUTH_REQUIRED")), "auth_fatal");
  assert.equal(classifyAuthSessionError({ status: 401, message: "Unauthorized" }), "auth_fatal");
  assert.equal(classifyAuthSessionError({ status: 403, message: "Forbidden" }), "auth_fatal");
  assert.equal(classifyAuthSessionError(new Error("invalid_grant")), "auth_fatal");

  let nowMs = 1_000;
  let resolves = 0;
  const store = createSessionStore(() => nowMs);

  const first = await store.load(
    "auth-1:token-a",
    async () => {
      resolves += 1;
      return { userId: "p-1" };
    },
    {
      identityKey: "auth-1",
      shouldClearOnError: (err) => classifyAuthSessionError(err) === "auth_fatal",
    },
  );
  assert.deepEqual(first, { userId: "p-1" });

  // Within 300s default maxAge -> cache hit
  nowMs += 120_000;
  const cached = await store.load(
    "auth-1:token-a",
    async () => {
      resolves += 1;
      return { userId: "p-1-new" };
    },
    {
      identityKey: "auth-1",
      shouldClearOnError: (err) => classifyAuthSessionError(err) === "auth_fatal",
    },
  );
  assert.deepEqual(cached, { userId: "p-1" });
  assert.equal(resolves, 1);

  // JWT rotation + transient network error keeps cached profile for same identityKey
  await assert.rejects(
    store.load(
      "auth-1:token-b",
      async () => {
        throw new Error("Failed to fetch");
      },
      {
        identityKey: "auth-1",
        shouldClearOnError: (err) => classifyAuthSessionError(err) === "auth_fatal",
      },
    ),
    /Failed to fetch/,
  );
  assert.deepEqual(store.peek(), { userId: "p-1" });

  // Fatal auth error clears cache
  await assert.rejects(
    store.load(
      "auth-1:token-b",
      async () => {
        throw new Error("ACCOUNT_DISABLED");
      },
      {
        identityKey: "auth-1",
        shouldClearOnError: (err) => classifyAuthSessionError(err) === "auth_fatal",
      },
    ),
    /ACCOUNT_DISABLED/,
  );
  assert.equal(store.peek(), null);

  // Different identityKey never inherits prior profile
  await store.load("auth-1:token-c", async () => ({ userId: "p-1" }), {
    identityKey: "auth-1",
  });
  await assert.rejects(
    store.load(
      "auth-2:token-x",
      async () => {
        throw new Error("Failed to fetch");
      },
      {
        identityKey: "auth-2",
        shouldClearOnError: () => false,
      },
    ),
  );
  assert.equal(store.peek(), null);
});

function createMockSheetRepo(initialHp = 10) {
  let serverSheet = {
    id: "sheet-1",
    campaignId: "camp-1",
    kind: "pc",
    ownerUserId: "u-1",
    visibility: "revealed",
    name: "调查员",
    portraitPath: null,
    portraitUrl: null,
    coreData: { intro: "简介" },
    modules: {
      generic_attributes: {
        items: {
          hp: { id: "hp", name: "生命", value: initialHp, min: 0, max: 12, v: 1 },
        },
      },
    },
    schemaVersion: 1,
    version: 1,
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
  };
  let handlers = null;
  const patchCalls = [];
  const coreCalls = [];
  const removedPortraits = [];
  let nextPatchInterceptor = null;
  let nextCoreInterceptor = null;

  const clone = (val) => structuredClone(val);

  const applyOpsToServer = (moduleKey, ops) => {
    const items = clone(serverSheet.modules[moduleKey].items);
    for (const op of ops) {
      const cur = items[op.itemId];
      if (op.op === "delta_value") {
        items[op.itemId] = {
          ...cur,
          value: cur.value + op.delta,
          v: Number(cur.v ?? 0) + 1,
        };
      } else if (op.op === "upsert_item") {
        const curV = cur ? Number(cur.v ?? 0) : null;
        if (op.expectedItemVersion !== curV) {
          return {
            ok: false,
            status: 409,
            conflictItemId: op.itemId,
            latestItem: cur ? clone(cur) : null,
            latestSheet: clone(serverSheet),
          };
        }
        items[op.itemId] = {
          ...(cur ?? {}),
          ...op.fields,
          v: curV === null ? 1 : curV + 1,
        };
      } else if (op.op === "remove_item") {
        const curV = cur ? Number(cur.v ?? 0) : null;
        if (op.expectedItemVersion !== curV) {
          return {
            ok: false,
            status: 409,
            conflictItemId: op.itemId,
            latestItem: cur ? clone(cur) : null,
            latestSheet: clone(serverSheet),
          };
        }
        delete items[op.itemId];
      }
    }
    serverSheet = {
      ...serverSheet,
      version: serverSheet.version + 1,
      modules: {
        ...serverSheet.modules,
        [moduleKey]: { items },
      },
    };
    return { ok: true, sheet: clone(serverSheet) };
  };

  const repository = {
    async load() {
      return { ruleSystem: "generic", sheets: [clone(serverSheet)] };
    },
    async createSheet() {
      throw new Error("unused");
    },
    async assignOwner() {
      throw new Error("unused");
    },
    async saveCore(sheetId, input) {
      coreCalls.push({ sheetId, input: clone(input) });
      const applyCore = () => {
        if (input.expectedVersion !== serverSheet.version) {
          return { ok: false, status: 409, latestSheet: clone(serverSheet) };
        }
        serverSheet = {
          ...serverSheet,
          name: input.name,
          portraitPath: input.portraitPath,
          coreData: clone(input.coreData),
          version: serverSheet.version + 1,
        };
        return {
          ok: true,
          sheet: clone(serverSheet),
          supersededPortraitPath: null,
        };
      };
      if (nextCoreInterceptor) {
        const fn = nextCoreInterceptor;
        nextCoreInterceptor = null;
        return fn(sheetId, input, applyCore);
      }
      return applyCore();
    },
    async patchModule(sheetId, moduleKey, ops) {
      patchCalls.push({ sheetId, moduleKey, ops: clone(ops) });
      if (nextPatchInterceptor) {
        const fn = nextPatchInterceptor;
        nextPatchInterceptor = null;
        return fn(sheetId, moduleKey, ops, () => applyOpsToServer(moduleKey, ops));
      }
      return applyOpsToServer(moduleKey, ops);
    },
    async saveSecret() {
      throw new Error("unused");
    },
    async revealSheet() {
      throw new Error("unused");
    },
    async deleteSheet() {
      throw new Error("unused");
    },
    async setRuleSystem(rs) {
      return rs;
    },
    async uploadPortrait() {
      throw new Error("unused");
    },
    async removePortrait(path) {
      removedPortraits.push(path);
    },
    subscribe(nextHandlers) {
      handlers = nextHandlers;
      return () => {
        handlers = null;
      };
    },
    getDiagnostics() {
      return {
        realtimeStatus: "subscribed",
        reconnectAttempts: 0,
        signedUrlCache: { size: 0, hits: 0, misses: 0 },
        recentEvents: [],
      };
    },
  };

  return {
    repository,
    patchCalls,
    coreCalls,
    removedPortraits,
    getServerSheet: () => clone(serverSheet),
    remoteBumpHp(newValue) {
      const cur = serverSheet.modules.generic_attributes.items.hp;
      serverSheet = {
        ...serverSheet,
        version: serverSheet.version + 1,
        modules: {
          ...serverSheet.modules,
          generic_attributes: {
            items: {
              hp: { ...cur, value: newValue, v: cur.v + 1 },
            },
          },
        },
      };
    },
    pushRealtime(sheet) {
      handlers?.onSheetUpsert(clone(sheet));
    },
    interceptNextPatch(fn) {
      nextPatchInterceptor = fn;
    },
    interceptNextCore(fn) {
      nextCoreInterceptor = fn;
    },
  };
}

test("sheetStore：200ms 步进折叠、min/max 钳制、净零取消与 coalescedRatio", async () => {
  const mock = createMockSheetRepo(10);
  const store = createSheetStore(mock.repository, { deltaCoalesceMs: 30 });
  await store.refresh();

  // 5 rapid -1 clicks coalesce into 1 RPC with delta -5, without bumping local item.v
  const promises = [];
  for (let idx = 0; idx < 5; idx++) {
    promises.push(
      store.patchModule("sheet-1", "generic_attributes", [
        { op: "delta_value", itemId: "hp", delta: -1 },
      ]),
    );
  }
  const optimisticHp =
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp;
  assert.equal(optimisticHp.value, 5);
  assert.equal(optimisticHp.v, 1, "不得对 delta_value 乐观递增本地 item.v");
  assert.equal(mock.patchCalls.length, 0);

  const results = await Promise.all(promises);
  assert.equal(mock.patchCalls.length, 1);
  assert.deepEqual(mock.patchCalls[0].ops, [
    { op: "delta_value", itemId: "hp", delta: -5 },
  ]);
  assert.equal(results[0].ok, true);
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.value,
    5,
  );
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.v,
    2,
  );
  assert.equal(store.getDiagnostics().sheetDeltaCoalescedRatio, 0.8);

  // Net-zero (+1 then -1) cancels RPC completely
  const zeroA = store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: 1 },
  ]);
  const zeroB = store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: -1 },
  ]);
  const [resA, resB] = await Promise.all([zeroA, zeroB]);
  assert.equal(resA.ok, true);
  assert.equal(resB.ok, true);
  await delay(50);
  assert.equal(mock.patchCalls.length, 1, "净零合并不得发送 RPC");

  // Clamp against max (12)
  await store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: 20 },
  ]);
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.value,
    12,
  );
  assert.equal(mock.patchCalls[1].ops[0].delta, 7);

  store.dispose();
});

test("sheetStore：写屏障不误报己方 409，同时严格保留远端并发 409 冲突", async () => {
  const mock = createMockSheetRepo(10);
  const store = createSheetStore(mock.repository, { deltaCoalesceMs: 100 });
  await store.refresh();

  // Queue +2 delta (local hp.v stays 1) then immediately issue upsert_item expecting v=1
  const deltaPromise = store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: 2 },
  ]);
  const upsertPromise = store.patchModule("sheet-1", "generic_attributes", [
    {
      op: "upsert_item",
      itemId: "hp",
      expectedItemVersion: 1,
      fields: { id: "hp", name: "生命值", value: 12, min: 0, max: 12 },
    },
  ]);
  const [deltaRes, upsertRes] = await Promise.all([deltaPromise, upsertPromise]);
  assert.equal(deltaRes.ok, true);
  assert.equal(upsertRes.ok, true);
  assert.equal(mock.patchCalls.length, 2);
  assert.equal(mock.patchCalls[0].ops[0].op, "delta_value");
  assert.equal(mock.patchCalls[1].ops[0].op, "upsert_item");
  assert.equal(mock.patchCalls[1].ops[0].expectedItemVersion, 2);

  // Now simulate remote concurrent write bumping hp.v from 3 -> 4
  mock.remoteBumpHp(8);
  const remoteConflict = await store.patchModule("sheet-1", "generic_attributes", [
    {
      op: "upsert_item",
      itemId: "hp",
      expectedItemVersion: 3,
      fields: { id: "hp", name: "被覆盖名", value: 12, min: 0, max: 12 },
    },
  ]);
  assert.equal(remoteConflict.ok, false);
  assert.equal(remoteConflict.status, 409);

  store.dispose();
});

test("sheetStore：Realtime 早于 HTTP 返回不二次叠加、在途失败仅回滚 inFlight、flushPendingWrites 与 saveCore 串行化", async () => {
  const mock = createMockSheetRepo(10);
  const store = createSheetStore(mock.repository, { deltaCoalesceMs: 100 });
  await store.refresh();

  let releaseFirstPatch = null;
  mock.interceptNextPatch((_sid, _mod, _ops, apply) => {
    const applied = apply();
    return new Promise((resolve) => {
      releaseFirstPatch = () => resolve(applied);
    });
  });

  // Trigger -3 and flush immediately so it becomes in-flight
  const p1 = store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: -3 },
  ]);
  const flushP = store.flushPendingWrites();
  await Promise.resolve();
  assert.equal(mock.patchCalls.length, 1);

  // Queue another -1 while first (-3) is in flight -> display should be 6
  const p2 = store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: -1 },
  ]);
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.value,
    6,
  );

  // Realtime arrives BEFORE HTTP response carrying the committed -3 (value: 7, v: 2)
  mock.pushRealtime(mock.getServerSheet());
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.value,
    6,
    "Realtime 先于 HTTP 返回时不得重复扣除 inFlightDelta",
  );

  releaseFirstPatch();
  await Promise.all([p1, p2, flushP]);
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.value,
    6,
  );

  // Partial rollback: in-flight RPC fails while queuedDelta is non-empty
  let failFirst = null;
  mock.interceptNextPatch(
    () =>
      new Promise((_resolve, reject) => {
        failFirst = () => reject(new Error("NETWORK_TEMP_FAIL"));
      }),
  );
  const failing = store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: -2 },
  ]);
  void store.flushPendingWrites();
  await Promise.resolve();
  // Queue +1 while -2 is in flight -> displayed 6 - 2 + 1 = 5
  const queuedAfterFail = store.patchModule("sheet-1", "generic_attributes", [
    { op: "delta_value", itemId: "hp", delta: 1 },
  ]);
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.value,
    5,
  );
  failFirst();
  await assert.rejects(failing, /NETWORK_TEMP_FAIL/);
  // Queued +1 survives and commits -> final value 6 + 1 = 7
  const queuedRes = await queuedAfterFail;
  assert.equal(queuedRes.ok, true);
  assert.equal(
    store.getSnapshot().sheets[0].modules.generic_attributes.items.hp.value,
    7,
  );

  // saveCore serialization per sheetId + newlyUploadedPortraitPath cleanup on conflict
  let releaseCore1 = null;
  mock.interceptNextCore((_sid, _input, applyCore) => {
    return new Promise((resolve) => {
      releaseCore1 = async () => {
        // Commit first core save
        resolve(applyCore());
      };
    });
  });
  const core1 = store.saveCore("sheet-1", {
    name: "第一次改名",
    portraitPath: null,
    coreData: { intro: "v1" },
  });
  const core2 = store.saveCore("sheet-1", {
    name: "第二次改名",
    portraitPath: null,
    coreData: { intro: "v2" },
  });
  await Promise.resolve();
  assert.equal(mock.coreCalls.length, 1, "同一 sheetId 的 saveCore 必须串行排队");
  await releaseCore1();
  const [resCore1, resCore2] = await Promise.all([core1, core2]);
  assert.equal(resCore1.ok, true);
  assert.equal(resCore2.ok, true);
  assert.equal(store.getSnapshot().sheets[0].name, "第二次改名");

  // Stale explicit expectedVersion still reports 409 and removes newlyUploadedPortraitPath
  const staleCore = await store.saveCore(
    "sheet-1",
    {
      name: "陈旧版本写入",
      portraitPath: "camp-1/sheet-1/new.webp",
      coreData: { intro: "stale" },
      expectedVersion: 1,
    },
    "camp-1/sheet-1/new.webp",
  );
  assert.equal(staleCore.ok, false);
  assert.equal(staleCore.status, 409);
  assert.deepEqual(mock.removedPortraits, ["camp-1/sheet-1/new.webp"]);

  store.dispose();
});
