import test from "node:test";
import assert from "node:assert/strict";

import { getSheetPluginCore } from "../src/features/sheets/domain/pluginRegistry.ts";
import {
  composeGenericRoll,
  normalizeGenericModules,
  validateAttributeFormula,
} from "../src/features/sheets/plugins/genericPluginCore.ts";
import { createSignedUrlCache } from "../src/data/signedUrlCache.ts";
import {
  LocalBlobStoreError,
  createLocalBlobStore,
} from "../src/data/localBlobStore.ts";
import { createLocalSheetRepository } from "../src/features/sheets/data/localSheetRepository.ts";
import { createSheetStore } from "../src/features/sheets/domain/sheetStore.ts";
import { createBoardStore } from "../src/domain/boardStore.ts";
import { computeAvoidanceOffsets } from "../src/domain/avoidance.ts";
import { defaultCampaignClock } from "../src/features/campaign/domain/campaignClock.ts";
import { defaultRoomMusic } from "../src/features/audio/roomMusic.ts";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

function makeMockBlobStore() {
  const blobs = new Map();
  return {
    async put(path, blob) {
      blobs.set(path, blob);
      return `blob:mock/${encodeURIComponent(path)}`;
    },
    async getUrl(path) {
      return blobs.has(path) ? `blob:mock/${encodeURIComponent(path)}` : null;
    },
    async remove(path) {
      blobs.delete(path);
    },
    revokeAll() {
      blobs.clear();
    },
  };
}

function makeMockIdbFactory({ failPutWith } = {}) {
  const stores = new Map();
  return {
    open(_dbName, _version) {
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        const db = {
          objectStoreNames: {
            contains(name) {
              return stores.has(name);
            },
          },
          createObjectStore(name) {
            if (!stores.has(name)) stores.set(name, new Map());
          },
          transaction(storeName, _mode) {
            if (!stores.has(storeName)) stores.set(storeName, new Map());
            const map = stores.get(storeName);
            const tx = {
              error: null,
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore() {
                return {
                  put(val, key) {
                    const opReq = { error: null, onerror: null, onsuccess: null };
                    queueMicrotask(() => {
                      if (failPutWith) {
                        opReq.error = failPutWith;
                        tx.error = failPutWith;
                        opReq.onerror?.();
                        tx.onerror?.();
                        return;
                      }
                      map.set(key, val);
                      opReq.onsuccess?.();
                      tx.oncomplete?.();
                    });
                    return opReq;
                  },
                  get(key) {
                    const opReq = {
                      result: undefined,
                      error: null,
                      onerror: null,
                      onsuccess: null,
                    };
                    queueMicrotask(() => {
                      opReq.result = map.get(key);
                      opReq.onsuccess?.();
                    });
                    return opReq;
                  },
                  delete(key) {
                    const opReq = { error: null, onerror: null, onsuccess: null };
                    queueMicrotask(() => {
                      map.delete(key);
                      opReq.onsuccess?.();
                      tx.oncomplete?.();
                    });
                    return opReq;
                  },
                };
              },
            };
            return tx;
          },
        };
        req.result = db;
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
}

test("genericPluginCore composes rolls, validates dice formulas, preserves unknown modules, and quarantines coercions", () => {
  const genericCore = getSheetPluginCore("generic");
  assert.equal(genericCore.id, "generic");
  assert.equal(getSheetPluginCore("city_of_mist").id, "generic");

  const sampleSheet = {
    id: "sheet-1",
    campaignId: "camp-1",
    kind: "pc",
    ownerUserId: "user-1",
    visibility: "revealed",
    schemaVersion: 1,
    name: "陈侦探",
    portraitPath: null,
    portraitUrl: null,
    coreData: { intro: "测试" },
    modules: {
      generic_attributes: {
        items: {
          pos: { id: "pos", name: "体格", value: 2, sortOrder: 0, v: 1 },
          zero: { id: "zero", name: "意志", value: 0, sortOrder: 1, v: 1 },
          neg: { id: "neg", name: "隐匿", value: -1, sortOrder: 2, v: 1 },
          custom: {
            id: "custom",
            name: "霰弹枪",
            value: 1,
            diceFormula: "1d20+3",
            sortOrder: 3,
            v: 1,
          },
          bad: {
            id: "bad",
            name: "错误骰式",
            value: 1,
            diceFormula: "not_a_dice_expr!!!",
            sortOrder: 4,
            v: 1,
          },
        },
      },
      city_of_mist: {
        themes: [{ id: "t1", title: "阴影之刃", tags: ["暗巷潜行", "无声"] }],
        statuses: [{ name: "淋湿", tier: 2 }],
      },
    },
    version: 1,
    createdAt: "2026-12-14T00:00:00.000Z",
    updatedAt: "2026-12-14T00:00:00.000Z",
  };

  assert.deepEqual(composeGenericRoll(sampleSheet, { itemId: "pos" }), {
    notation: "2d6+2",
    label: "陈侦探 · 体格",
  });
  assert.deepEqual(composeGenericRoll(sampleSheet, { itemId: "zero" }), {
    notation: "2d6+0",
    label: "陈侦探 · 意志",
  });
  assert.deepEqual(composeGenericRoll(sampleSheet, { itemId: "neg" }), {
    notation: "2d6-1",
    label: "陈侦探 · 隐匿",
  });
  assert.deepEqual(composeGenericRoll(sampleSheet, { itemId: "custom" }), {
    notation: "1d20+3",
    label: "陈侦探 · 霰弹枪",
  });
  assert.throws(() => composeGenericRoll(sampleSheet, { itemId: "bad" }));
  assert.throws(() => validateAttributeFormula("drop table;"));

  const cleanResult = normalizeGenericModules(sampleSheet.modules, "pc", 1);
  assert.equal(cleanResult.coerced, false);
  assert.deepEqual(
    cleanResult.modules.city_of_mist,
    sampleSheet.modules.city_of_mist,
  );

  const events = [];
  const malformedResult = normalizeGenericModules(
    {
      generic_attributes: {
        items: {
          valid: { id: "valid", name: "敏锐", value: 1, sortOrder: 0, v: 1 },
          broken: { id: "broken", name: "", value: "NaN" },
        },
      },
      city_of_mist: { preserved: true },
    },
    "pc",
    1,
    (event) => events.push(event),
  );
  assert.equal(malformedResult.coerced, true);
  assert.deepEqual(malformedResult.quarantinedModules, ["generic_attributes"]);
  assert.deepEqual(malformedResult.modules.city_of_mist, { preserved: true });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "sheet_schema_coercion");

  const futureEvents = [];
  const futureResult = normalizeGenericModules(
    sampleSheet.modules,
    "pc",
    2,
    (event) => futureEvents.push(event),
  );
  assert.equal(futureResult.coerced, true);
  assert.ok(
    futureResult.coercionReasons.some((reason) =>
      reason.includes("unsupported_schema_version:2"),
    ),
  );
  assert.equal(futureEvents.length, 1);
  assert.equal(futureEvents[0].type, "sheet_schema_coercion");
});

test("signedUrlCache batches at 50 paths per call and supports single-key eviction", async () => {
  const batchSizes = [];
  let singleCalls = 0;
  let nowMs = 1_000_000;
  const bucket = {
    async createSignedUrl(path) {
      singleCalls++;
      return {
        data: { signedUrl: `https://signed.example/${path}?single=${singleCalls}` },
        error: null,
      };
    },
    async createSignedUrls(paths) {
      batchSizes.push(paths.length);
      return {
        data: paths.map((path) => ({
          path,
          signedUrl: `https://signed.example/${path}?batch=${batchSizes.length}`,
          error: null,
        })),
        error: null,
      };
    },
  };

  const cache = createSignedUrlCache(bucket, {
    ttlSeconds: 1200,
    chunkSize: 50,
    now: () => nowMs,
  });

  const sixtyPaths = Array.from({ length: 60 }, (_, index) => `camp/p-${index}.webp`);
  const firstMap = await cache.getMany(sixtyPaths);
  assert.equal(firstMap.size, 60);
  assert.deepEqual(batchSizes, [50, 10]);
  assert.equal(cache.getStats().batchCalls, 2);

  const secondMap = await cache.getMany(sixtyPaths);
  assert.equal(secondMap.size, 60);
  assert.deepEqual(batchSizes, [50, 10]);
  assert.equal(cache.getStats().hits, 60);

  cache.evict("camp/p-7.webp");
  const afterEvict = await cache.getMany(["camp/p-7.webp", "camp/p-8.webp"]);
  assert.deepEqual(batchSizes, [50, 10, 1]);
  assert.match(afterEvict.get("camp/p-7.webp"), /\?batch=3$/);
  assert.match(afterEvict.get("camp/p-8.webp"), /\?batch=1$/);

  nowMs += 1_200_000;
  await cache.get("camp/p-0.webp");
  assert.equal(singleCalls, 1);
});

test("localBlobStore surfaces typed storage_quota_exceeded and idb_unavailable errors", async () => {
  const unavailableStore = createLocalBlobStore(
    "test-portraits",
    "portraits",
    null,
  );
  await assert.rejects(
    () => unavailableStore.put("a.webp", new Blob(["img"])),
    (err) =>
      err instanceof LocalBlobStoreError && err.code === "idb_unavailable",
  );

  const quotaError = Object.assign(new Error("Quota exceeded"), {
    name: "QuotaExceededError",
  });
  const quotaStore = createLocalBlobStore(
    "test-portraits",
    "portraits",
    makeMockIdbFactory({ failPutWith: quotaError }),
  );
  await assert.rejects(
    () => quotaStore.put("b.webp", new Blob(["img"])),
    (err) =>
      err instanceof LocalBlobStoreError &&
      err.code === "storage_quota_exceeded",
  );

  const okStore = createLocalBlobStore(
    "test-portraits",
    "portraits",
    makeMockIdbFactory(),
  );
  const putUrl = await okStore.put("c.webp", new Blob(["img"]));
  assert.equal(typeof putUrl, "string");
  assert.equal(await okStore.getUrl("c.webp"), putUrl);
  await okStore.remove("c.webp");
  assert.equal(await okStore.getUrl("c.webp"), null);
  okStore.revokeAll();
});

test("localSheetRepository seeds deterministic fixtures, filters preview roles, preserves unknown modules, and round-trips gm_only reveal", async () => {
  const campaignId = "demo-room";
  const repo = createLocalSheetRepository(campaignId, {
    storage: makeMemoryStorage(),
    blobStore: makeMockBlobStore(),
    initialRole: "gm",
  });

  const gmLoaded = await repo.load();
  assert.equal(gmLoaded.ruleSystem, "generic");
  assert.deepEqual(
    gmLoaded.sheets.map((s) => s.id),
    [
      `demo-crew-${campaignId}`,
      `demo-pc-${campaignId}`,
      `demo-pc-van-helsing-classic-${campaignId}`,
      `demo-pc-van-helsing-obsidian-${campaignId}`,
      `demo-pc-theseus-classic-${campaignId}`,
      `demo-pc-theseus-obsidian-${campaignId}`,
      `demo-pc-jim-classic-${campaignId}`,
      `demo-pc-jim-obsidian-${campaignId}`,
      `demo-pc-lakelong-classic-${campaignId}`,
      `demo-pc-lakelong-obsidian-${campaignId}`,
      `demo-npc-${campaignId}`,
      `demo-danger-${campaignId}`,
    ],
  );
  const seededDanger = gmLoaded.sheets.find((s) => s.kind === "danger");
  assert.equal(seededDanger.visibility, "gm_only");
  assert.equal(seededDanger.secretOverlay.secretCore.name, "迷雾守望者");

  repo.setPreviewRole("player");
  const playerLoaded = await repo.load();
  assert.equal(playerLoaded.sheets.length, 11);
  assert.ok(playerLoaded.sheets.every((s) => s.visibility !== "gm_only"));
  assert.ok(playerLoaded.sheets.every((s) => s.secretOverlay === undefined));
  await assert.rejects(
    () =>
      repo.saveCore(`demo-npc-${campaignId}`, {
        name: "越权修改",
        portraitPath: null,
        coreData: { intro: "forbidden" },
        expectedVersion: 1,
      }),
    /CAMPAIGN_ROLE_REQUIRED/,
  );

  repo.setPreviewRole("observer");
  await assert.rejects(
    () =>
      repo.saveCore(`demo-crew-${campaignId}`, {
        name: "观察者越权",
        portraitPath: null,
        coreData: { intro: "forbidden" },
        expectedVersion: 1,
      }),
    /CAMPAIGN_ROLE_REQUIRED/,
  );

  repo.setPreviewRole("gm");
  const revealed = await repo.revealSheet(`demo-danger-${campaignId}`, "revealed");
  assert.equal(revealed.sheet.visibility, "revealed");
  assert.equal(revealed.sheet.name, "迷雾守望者");

  const editedAfterReveal = await repo.saveCore(`demo-danger-${campaignId}`, {
    name: "灯塔潮汐之主",
    portraitPath: null,
    coreData: { intro: "已公开后的现场补充", threatTag: "极危" },
    expectedVersion: revealed.sheet.version,
  });
  assert.equal(editedAfterReveal.ok, true);

  const hiddenAgain = await repo.revealSheet(`demo-danger-${campaignId}`, "gm_only");
  assert.equal(hiddenAgain.sheet.visibility, "gm_only");
  assert.equal(hiddenAgain.sheet.name, "未公开档案");
  assert.equal(hiddenAgain.secretOverlay.secretCore.name, "灯塔潮汐之主");
  assert.equal(hiddenAgain.secretOverlay.secretCore.intro, "已公开后的现场补充");

  const classicVh = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-van-helsing-classic-${campaignId}`,
  );
  const obsidianVh = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-van-helsing-obsidian-${campaignId}`,
  );
  assert.equal(classicVh.name, "范海辛");
  assert.equal(classicVh.coreData.xid, "X-6767");
  assert.equal(classicVh.coreData.builtinPortraitUrl, "/portraits/van-helsing.webp");
  assert.equal(classicVh.coreData.cainIdCard.variant, "classic");
  assert.equal(obsidianVh.coreData.cainIdCard.variant, "obsidian");
  assert.equal(classicVh.modules.generic_attributes.items.stress.max, 6);

  const classicTheseus = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-theseus-classic-${campaignId}`,
  );
  const obsidianTheseus = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-theseus-obsidian-${campaignId}`,
  );
  assert.equal(classicTheseus.name, "忒修斯");
  assert.equal(classicTheseus.coreData.xid, "X-1754");
  assert.equal(classicTheseus.coreData.builtinPortraitUrl, "/portraits/theseus.webp");
  assert.equal(classicTheseus.coreData.cainIdCard.category, "III");
  assert.equal(classicTheseus.coreData.cainIdCard.blasphemy, "vector");
  assert.equal(obsidianTheseus.coreData.cainIdCard.variant, "obsidian");
  assert.equal(classicTheseus.modules.generic_attributes.items.stress.max, 6);

  const classicJim = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-jim-classic-${campaignId}`,
  );
  const obsidianJim = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-jim-obsidian-${campaignId}`,
  );
  assert.equal(classicJim.name, "吉姆");
  assert.equal(classicJim.coreData.xid, "X-0916");
  assert.equal(classicJim.coreData.builtinPortraitUrl, "/portraits/jim.webp");
  assert.equal(classicJim.coreData.cainIdCard.category, "III");
  assert.equal(classicJim.coreData.cainIdCard.blasphemy, "whisper");
  assert.equal(obsidianJim.coreData.cainIdCard.variant, "obsidian");
  assert.equal(classicJim.modules.generic_attributes.items.stress.max, 7);

  const classicLakelong = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-lakelong-classic-${campaignId}`,
  );
  const obsidianLakelong = gmLoaded.sheets.find(
    (s) => s.id === `demo-pc-lakelong-obsidian-${campaignId}`,
  );
  assert.equal(classicLakelong.name, "拉克隆");
  assert.equal(classicLakelong.coreData.xid, "X-7777");
  assert.equal(classicLakelong.coreData.builtinPortraitUrl, undefined);
  assert.equal(classicLakelong.coreData.cainIdCard.category, "III");
  assert.equal(classicLakelong.coreData.cainIdCard.blasphemy, "gate");
  assert.equal(classicLakelong.coreData.cainIdCard.latinName, "");
  assert.equal(obsidianLakelong.coreData.cainIdCard.variant, "obsidian");
  assert.equal(classicLakelong.modules.generic_attributes.items.stress.max, 6);

  const legacyStorage = makeMemoryStorage();
  legacyStorage.setItem(
    `veilboard:demo:sheets:${campaignId}`,
    JSON.stringify({
      schemaVersion: 1,
      ruleSystem: "generic",
      sheets: [
        {
          id: `demo-crew-${campaignId}`,
          campaignId,
          kind: "crew",
          ownerUserId: null,
          visibility: "revealed",
          schemaVersion: 1,
          name: "旧小队",
          portraitPath: null,
          portraitUrl: null,
          coreData: { intro: "" },
          modules: {},
          version: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    }),
  );
  const legacyRepo = createLocalSheetRepository(campaignId, {
    storage: legacyStorage,
    blobStore: makeMockBlobStore(),
    initialRole: "gm",
  });
  const backfilled = await legacyRepo.load();
  assert.deepEqual(
    backfilled.sheets.map((s) => s.id),
    [
      `demo-crew-${campaignId}`,
      `demo-pc-van-helsing-classic-${campaignId}`,
      `demo-pc-van-helsing-obsidian-${campaignId}`,
      `demo-pc-theseus-classic-${campaignId}`,
      `demo-pc-theseus-obsidian-${campaignId}`,
      `demo-pc-jim-classic-${campaignId}`,
      `demo-pc-jim-obsidian-${campaignId}`,
      `demo-pc-lakelong-classic-${campaignId}`,
      `demo-pc-lakelong-obsidian-${campaignId}`,
    ],
  );
  await legacyRepo.deleteSheet(`demo-pc-van-helsing-classic-${campaignId}`);
  const afterDelete = await legacyRepo.load();
  assert.deepEqual(
    afterDelete.sheets.map((s) => s.id),
    [
      `demo-crew-${campaignId}`,
      `demo-pc-van-helsing-obsidian-${campaignId}`,
      `demo-pc-theseus-classic-${campaignId}`,
      `demo-pc-theseus-obsidian-${campaignId}`,
      `demo-pc-jim-classic-${campaignId}`,
      `demo-pc-jim-obsidian-${campaignId}`,
      `demo-pc-lakelong-classic-${campaignId}`,
      `demo-pc-lakelong-obsidian-${campaignId}`,
    ],
  );

  const createdWithExtra = await repo.createSheet({
    kind: "npc",
    name: "双规则档案",
    visibility: "revealed",
    modules: {
      generic_attributes: {
        items: {
          wit: { id: "wit", name: "机智", value: 1, sortOrder: 0, v: 1 },
        },
      },
      city_of_mist: {
        mythos: "裂隙钟摆",
        powerTags: ["时间停滞", "怀表共鸣"],
      },
    },
  });
  const patched = await repo.patchModule(
    createdWithExtra.id,
    "generic_attributes",
    [{ op: "delta_value", itemId: "wit", delta: 2 }],
  );
  assert.equal(patched.ok, true);
  assert.equal(patched.sheet.modules.generic_attributes.items.wit.value, 3);
  assert.deepEqual(patched.sheet.modules.city_of_mist, {
    mythos: "裂隙钟摆",
    powerTags: ["时间停滞", "怀表共鸣"],
  });

  const quotaRepo = createLocalSheetRepository("quota-room", {
    storage: {
      getItem: () => null,
      setItem: () => {
        throw Object.assign(new Error("Storage quota exceeded"), {
          name: "QuotaExceededError",
        });
      },
    },
    blobStore: makeMockBlobStore(),
  });
  await assert.rejects(
    () => quotaRepo.load(),
    (err) =>
      err instanceof LocalBlobStoreError &&
      err.code === "storage_quota_exceeded",
  );
});

test("sheetStore handles core and module 409 conflict rebase, overwriteConflict, discardConflict, gm_only routing, and unread count", async () => {
  const campaignId = "conflict-room";
  const sharedStorage = makeMemoryStorage();
  const sharedBlobs = makeMockBlobStore();
  const repoA = createLocalSheetRepository(campaignId, {
    storage: sharedStorage,
    blobStore: sharedBlobs,
    initialRole: "gm",
  });
  const repoB = createLocalSheetRepository(campaignId, {
    storage: sharedStorage,
    blobStore: sharedBlobs,
    initialRole: "gm",
  });

  const store = createSheetStore(repoA);
  await store.refresh();

  const crewId = `demo-crew-${campaignId}`;
  const dangerId = `demo-danger-${campaignId}`;

  const remoteCore = await repoB.saveCore(crewId, {
    name: "队友修改后的小队名",
    portraitPath: null,
    coreData: { intro: "远端介绍" },
    expectedVersion: 1,
  });
  assert.equal(remoteCore.ok, true);

  const coreConflict = await store.saveCore(crewId, {
    name: "本地覆盖名",
    portraitPath: null,
    coreData: { intro: "本地介绍" },
    expectedVersion: 1,
  });
  assert.equal(coreConflict.ok, false);
  assert.equal(coreConflict.status, 409);
  assert.equal(store.getSnapshot().conflictsBySheetId[crewId]?.kind, "core");
  assert.equal(store.getDiagnostics().conflictCount, 1);

  await store.overwriteConflict(crewId);
  assert.equal(store.getSnapshot().conflictsBySheetId[crewId], undefined);
  const crewAfterOverwrite = store
    .getSnapshot()
    .sheets.find((sheet) => sheet.id === crewId);
  assert.equal(crewAfterOverwrite.name, "本地覆盖名");

  const remoteMod = await repoB.patchModule(crewId, "generic_attributes", [
    {
      op: "upsert_item",
      itemId: "crew_clues",
      expectedItemVersion: 1,
      fields: { id: "crew_clues", name: "远端线索", value: 4, sortOrder: 0 },
    },
  ]);
  assert.equal(remoteMod.ok, true);

  const modConflict = await store.patchModule(crewId, "generic_attributes", [
    {
      op: "upsert_item",
      itemId: "crew_clues",
      expectedItemVersion: 1,
      fields: { id: "crew_clues", name: "本地线索", value: 9, sortOrder: 0 },
    },
  ]);
  assert.equal(modConflict.ok, false);
  assert.equal(modConflict.status, 409);
  assert.equal(store.getSnapshot().conflictsBySheetId[crewId]?.kind, "module");
  assert.equal(store.getDiagnostics().conflictCount, 2);

  store.discardConflict(crewId);
  assert.equal(store.getSnapshot().conflictsBySheetId[crewId], undefined);
  assert.equal(
    store.getSnapshot().sheets.find((sheet) => sheet.id === crewId).modules
      .generic_attributes.items.crew_clues.name,
    "远端线索",
  );

  const modConflict2 = await store.patchModule(crewId, "generic_attributes", [
    {
      op: "upsert_item",
      itemId: "crew_clues",
      expectedItemVersion: 1,
      fields: { id: "crew_clues", name: "强行合并线索", value: 7, sortOrder: 0 },
    },
  ]);
  assert.equal(modConflict2.ok, false);
  await store.overwriteConflict(crewId);
  assert.equal(store.getSnapshot().conflictsBySheetId[crewId], undefined);
  assert.equal(
    store.getSnapshot().sheets.find((sheet) => sheet.id === crewId).modules
      .generic_attributes.items.crew_clues.name,
    "强行合并线索",
  );

  const secretSave = await store.saveCore(dangerId, {
    name: "机密真名更新",
    portraitPath: null,
    coreData: { intro: "仅 GM 可见说明" },
  });
  assert.equal(secretSave.ok, true);
  const dangerSheet = store
    .getSnapshot()
    .sheets.find((sheet) => sheet.id === dangerId);
  assert.equal(dangerSheet.visibility, "gm_only");
  assert.equal(dangerSheet.secretOverlay.secretCore.name, "机密真名更新");

  store.setDrawerOpen(false);
  const beforeUnread = store.getSnapshot().unreadCount;
  await repoA.createSheet({
    kind: "npc",
    name: "新到访线人",
    visibility: "revealed",
  });
  assert.ok(store.getSnapshot().unreadCount > beforeUnread);
  store.setDrawerOpen(true);
  assert.equal(store.getSnapshot().unreadCount, 0);

  store.dispose();
});

test("boardStore patches member name incrementally via onMemberEvent without triggering refresh", async () => {
  let loadCalls = 0;
  let capturedHooks = null;
  const mockBoardRepo = {
    async load() {
      loadCalls++;
      return {
        notes: [],
        edges: [],
        clock: defaultCampaignClock(),
        music: defaultRoomMusic(),
        ruleSystem: "generic",
        members: [
          { userId: "u1", name: "旧侦探名", role: "player", online: true },
          { userId: "u2", name: "守秘人", role: "gm", online: true },
        ],
      };
    },
    async save() {
      throw new Error("not used");
    },
    async comment() {
      throw new Error("not used");
    },
    async remove() {},
    async saveEdge() {
      throw new Error("not used");
    },
    async removeEdge() {},
    async saveClock(clock) {
      return clock;
    },
    subscribe(_onChange, _onRoll, hooks) {
      capturedHooks = hooks ?? null;
      return () => {};
    },
  };

  const board = createBoardStore(mockBoardRepo, "camp-1", {
    id: "u1",
    name: "旧侦探名",
  });
  await board.refresh();
  assert.equal(loadCalls, 1);
  assert.ok(capturedHooks?.onMemberEvent);

  capturedHooks.onMemberEvent({
    userId: "u1",
    name: "新侦探名",
    role: "player",
    active: true,
  });
  assert.equal(loadCalls, 1);
  assert.equal(
    board.getSnapshot().members.find((m) => m.userId === "u1")?.name,
    "新侦探名",
  );

  capturedHooks.onRuleSystemChange?.("city_of_mist");
  assert.equal(board.getSnapshot().ruleSystem, "city_of_mist");

  capturedHooks.onMemberEvent({
    userId: "u1",
    name: "新侦探名",
    role: "observer",
    active: true,
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(loadCalls, 2);

  board.dispose();
});

test("computeAvoidanceOffsets handles multiple simultaneous exclusion zones in [-0.5..+0.5]", () => {
  const floatingMenuZone = {
    left: -0.45,
    right: -0.18,
    top: -0.35,
    bottom: -0.05,
    preferDir: "right",
  };
  const rightSheetDrawerZone = {
    left: 0.2,
    right: 0.5,
    top: -0.5,
    bottom: 0.5,
    preferDir: "left",
  };
  const cards = [
    { id: "card-left-hit", x: -0.3, y: -0.2, halfW: 0.06, halfH: 0.06 },
    { id: "card-right-hit", x: 0.34, y: 0.0, halfW: 0.06, halfH: 0.06 },
    { id: "card-clear", x: 0.0, y: 0.25, halfW: 0.06, halfH: 0.06 },
  ];

  const offsets = computeAvoidanceOffsets(cards, [
    floatingMenuZone,
    rightSheetDrawerZone,
  ]);

  assert.ok(offsets.has("card-left-hit"));
  assert.ok(offsets.has("card-right-hit"));
  assert.equal(offsets.has("card-clear"), false);

  const rightOffset = offsets.get("card-right-hit");
  const movedRightX = 0.34 + rightOffset.dx;
  assert.ok(
    movedRightX + 0.06 <= rightSheetDrawerZone.left + 0.001,
    `expected right-zone card to slide left of drawer, got x=${movedRightX}`,
  );
});

test("sheetStore: stale in-flight refresh does not wipe a newly created preset sheet", async () => {
  const baseSheet = {
    id: "sheet-existing",
    campaignId: "camp-race",
    kind: "crew",
    ownerUserId: null,
    visibility: "revealed",
    schemaVersion: 1,
    name: "团队档案",
    portraitPath: null,
    portraitUrl: null,
    coreData: { intro: "" },
    modules: {},
    version: 1,
    createdAt: "2026-12-18T00:00:00.000Z",
    updatedAt: "2026-12-18T00:00:00.000Z",
  };
  const createdSheet = {
    id: "sheet-lakelong",
    campaignId: "camp-race",
    kind: "pc",
    ownerUserId: null,
    visibility: "revealed",
    schemaVersion: 1,
    name: "拉克隆",
    portraitPath: null,
    portraitUrl: null,
    coreData: { intro: "", xid: "X-7777" },
    modules: {},
    version: 1,
    createdAt: "2026-12-19T08:57:21.000Z",
    updatedAt: "2026-12-19T08:57:21.000Z",
  };

  let loadCalls = 0;
  let resolveFirstLoad;
  const repo = {
    isDemo: false,
    async load() {
      loadCalls += 1;
      if (loadCalls === 1) {
        return await new Promise((resolve) => {
          resolveFirstLoad = resolve;
        });
      }
      return { ruleSystem: "generic", sheets: [baseSheet, createdSheet] };
    },
    async createSheet() {
      return createdSheet;
    },
    async assignOwner() {
      throw new Error("not used");
    },
    async saveCore() {
      throw new Error("not used");
    },
    async patchModule() {
      throw new Error("not used");
    },
    async saveSecret() {
      throw new Error("not used");
    },
    async revealSheet() {
      throw new Error("not used");
    },
    async deleteSheet() {
      throw new Error("not used");
    },
    async setRuleSystem(ruleSystem) {
      return ruleSystem;
    },
    async uploadPortrait() {
      throw new Error("not used");
    },
    async removePortrait() {},
    subscribe() {
      return () => {};
    },
    getDiagnostics() {
      return {};
    },
  };

  const store = createSheetStore(repo);
  const firstRefresh = store.refresh();

  const created = await store.createSheet({
    kind: "pc",
    name: "拉克隆",
    visibility: "revealed",
    coreData: { intro: "", xid: "X-7777" },
    modules: {},
  });
  assert.equal(created.id, "sheet-lakelong");
  assert.equal(store.getSnapshot().selectedSheetId, "sheet-lakelong");
  assert.equal(
    store.getSnapshot().sheets.some((s) => s.id === "sheet-lakelong"),
    true,
  );

  resolveFirstLoad({ ruleSystem: "generic", sheets: [baseSheet] });
  await firstRefresh;
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(loadCalls, 2);
  assert.equal(store.getSnapshot().selectedSheetId, "sheet-lakelong");
  assert.equal(
    store.getSnapshot().sheets.some((s) => s.id === "sheet-lakelong"),
    true,
  );
  assert.equal(store.getSnapshot().sheets.length, 2);
  store.dispose();
});
