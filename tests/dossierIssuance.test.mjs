import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCoreDataForDossier,
  flattenIssuedCards,
  getAllowedCardStylesForDossier,
  issueCardIntoCoreData,
  projectIssuedCardSheet,
  resolveDossierSystem,
  resolveIssuedCards,
  revokeCardFromCoreData,
} from "../src/features/sheets/domain/dossier.ts";
import { buildCoreDataForCardStyle } from "../src/features/sheets/domain/cardStyle.ts";
import { buildVanHelsingDemoSheets } from "../src/features/sheets/domain/characterPresets.ts";
import { getIdCardIdentity } from "../src/features/sheets/domain/idCard.ts";
import { createLocalSheetRepository } from "../src/features/sheets/data/localSheetRepository.ts";

function makeSheet(overrides = {}) {
  return {
    id: "dossier-1",
    campaignId: "room-1",
    kind: "pc",
    ownerUserId: null,
    visibility: "revealed",
    schemaVersion: 1,
    name: "测试驱魔人",
    portraitPath: null,
    portraitUrl: null,
    coreData: { intro: "" },
    modules: {},
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

test("先建档后签发：零证件建档不伪造旧卡，且仅允许同体系签发多张证件", () => {
  const cainCore = buildCoreDataForDossier("pc", "cain");
  const cainDossier = makeSheet({ coreData: cainCore });

  assert.equal(resolveDossierSystem(cainDossier), "cain");
  assert.deepEqual(resolveIssuedCards(cainDossier), []);
  assert.deepEqual(getAllowedCardStylesForDossier("cain", "pc"), [
    "cain-classic",
    "cain-obsidian",
  ]);

  assert.throws(
    () => issueCardIntoCoreData(cainDossier, "dnd-parchment"),
    /不可签发/,
  );
  assert.throws(
    () => issueCardIntoCoreData(cainDossier, "coc-1920s"),
    /不可签发/,
  );

  const first = issueCardIntoCoreData(cainDossier, "cain-classic");
  assert.equal(first.alreadyIssued, false);
  const withWhite = { ...cainDossier, coreData: first.coreData };
  assert.deepEqual(
    resolveIssuedCards(withWhite).map((c) => c.style),
    ["cain-classic"],
  );

  const second = issueCardIntoCoreData(withWhite, "cain-obsidian");
  assert.equal(second.alreadyIssued, false);
  const withBoth = { ...withWhite, coreData: second.coreData };
  assert.deepEqual(
    resolveIssuedCards(withBoth).map((c) => c.style),
    ["cain-classic", "cain-obsidian"],
  );

  const duplicate = issueCardIntoCoreData(withBoth, "cain-classic");
  assert.equal(duplicate.alreadyIssued, true);
  assert.equal(resolveIssuedCards({ ...withBoth, coreData: duplicate.coreData }).length, 2);

  const revokedCore = revokeCardFromCoreData(withBoth, first.card.cardId);
  const afterRevoke = { ...withBoth, coreData: revokedCore };
  assert.deepEqual(
    resolveIssuedCards(afterRevoke).map((c) => c.style),
    ["cain-obsidian"],
  );
});

test("一份范海辛档案同时签发白卡与黑卡，改档后双卡实时同步", () => {
  const [vh] = buildVanHelsingDemoSheets("demo");
  assert.equal(resolveDossierSystem(vh), "cain");
  const flattened = flattenIssuedCards([vh], "gm");
  assert.equal(flattened.length, 2);
  assert.deepEqual(
    flattened.map((item) => item.style),
    ["cain-classic", "cain-obsidian"],
  );

  const updatedDossier = {
    ...vh,
    name: "范海辛（晋升）",
    coreData: {
      ...vh.coreData,
      cainIdCard: {
        ...vh.coreData.cainIdCard,
        category: "V",
      },
    },
  };
  const updatedCards = flattenIssuedCards([updatedDossier], "gm");
  const whiteId = getIdCardIdentity(updatedCards[0].projectedSheet);
  const blackId = getIdCardIdentity(updatedCards[1].projectedSheet);
  assert.equal(whiteId.name, "范海辛（晋升）");
  assert.equal(blackId.name, "范海辛（晋升）");
  assert.equal(whiteId.cainCard?.variant, "classic");
  assert.equal(blackId.cainCard?.variant, "obsidian");
  assert.equal(whiteId.cainCard?.category, "V");
  assert.equal(blackId.cainCard?.category, "V");
});

test("旧档无 issuedCards 字段时自动兼容合成 1 张证件，吊销后保持为空不再回弹", () => {
  const legacyCoc = makeSheet({
    id: "legacy-coc",
    coreData: buildCoreDataForCardStyle("pc", "coc-modern"),
  });
  assert.equal(resolveDossierSystem(legacyCoc), "coc");
  const legacyCards = resolveIssuedCards(legacyCoc);
  assert.equal(legacyCards.length, 1);
  assert.equal(legacyCards[0].style, "coc-modern");

  const issuedVintage = issueCardIntoCoreData(legacyCoc, "coc-1920s");
  const dualCoc = { ...legacyCoc, coreData: issuedVintage.coreData };
  assert.deepEqual(
    resolveIssuedCards(dualCoc).map((c) => c.style),
    ["coc-modern", "coc-1920s"],
  );
  const projectedVintage = projectIssuedCardSheet(dualCoc, "coc-1920s");
  assert.equal(getIdCardIdentity(projectedVintage).cocCard?.era, "1920s");

  const revokedLegacy = {
    ...legacyCoc,
    coreData: revokeCardFromCoreData(legacyCoc, legacyCards[0].cardId),
  };
  assert.deepEqual(resolveIssuedCards(revokedLegacy), []);
});

test("localSheetRepository 自动合并未修改的旧版双卡预设对为单份档案双卡", async () => {
  const map = new Map();
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
  const campaignId = "merge-test";
  storage.setItem(
    `veilboard:demo:sheets:${campaignId}`,
    JSON.stringify({
      schemaVersion: 1,
      ruleSystem: "generic",
      seededPresets: ["van-helsing-cain-v1"],
      sheets: [
        makeSheet({
          id: `demo-pc-van-helsing-classic-${campaignId}`,
          campaignId,
          name: "范海辛",
          version: 1,
        }),
        makeSheet({
          id: `demo-pc-van-helsing-obsidian-${campaignId}`,
          campaignId,
          name: "范海辛",
          version: 1,
        }),
      ],
    }),
  );
  const repo = createLocalSheetRepository(campaignId, {
    storage,
    blobStore: {
      put: async () => "blob:1",
      getUrl: async () => null,
      remove: async () => {},
      revokeAll: () => {},
    },
  });
  const loaded = await repo.load();
  const vhSheets = loaded.sheets.filter((s) => s.name === "范海辛");
  assert.equal(vhSheets.length, 1);
  assert.equal(vhSheets[0].id, `demo-pc-van-helsing-${campaignId}`);
  assert.deepEqual(
    resolveIssuedCards(vhSheets[0]).map((c) => c.style),
    ["cain-classic", "cain-obsidian"],
  );
});
