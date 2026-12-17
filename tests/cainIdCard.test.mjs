import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CAIN_AGENDA_MAX_LENGTH,
  CAIN_BLASPHEMIES,
  CAIN_CATEGORIES,
  CAIN_LATIN_NAME_MAX_LENGTH,
  DEFAULT_CAIN_ID_CARD,
  areCainIdCardDraftsEqual,
  extractSavedCainIdCard,
  getCainBlasphemy,
  getCainMarkBackgroundPosition,
  mergeCainIdCardIntoCoreData,
  normalizeCainIdCard,
  resolveCainIdCard,
} from "../src/features/sheets/domain/cainIdCard.ts";
import { getIdCardIdentity } from "../src/features/sheets/domain/idCard.ts";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../src/features/sheets/domain/physicalPreview.ts";
import { createLocalSheetRepository } from "../src/features/sheets/data/localSheetRepository.ts";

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
  return {
    async put() {},
    async getUrl() {
      return null;
    },
    async delete() {},
    revokeAll() {},
  };
}

function makeSheet(overrides = {}) {
  return {
    id: "sheet-cain-001",
    campaignId: "room-cain",
    kind: "pc",
    name: "林真",
    ownerUserId: "u1",
    visibility: "revealed",
    schemaVersion: 1,
    version: 2,
    portraitPath: null,
    portraitUrl: "exorcist-portrait.png",
    coreData: {
      subtitle: "外勤驱魔人",
      intro: "长期驻守港城异常收容站点。",
    },
    modules: {},
    secretOverlay: {
      secretPortraitPath: null,
      secretPortraitUrl: "secret-portrait.png",
      secretCore: {
        name: "机密代号·零号",
        subtitle: "内部监督官",
        intro: "绝密调查指令。",
        gmNotes: "绝密：已出现罪痕三阶段征兆。",
        cainIdCard: {
          enabled: true,
          blasphemy: "palace",
          category: "VII",
          agenda: "SECRET AGENDA",
          latinName: "TOP SECRET",
        },
      },
      secretModules: {},
      updatedAt: "2026-12-17T00:00:00.000Z",
    },
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    ...overrides,
  };
}

test("十二亵渎目录完整、顺序正确，印鉴 sprite 坐标公式与样稿一致", () => {
  assert.equal(CAIN_BLASPHEMIES.length, 12);
  assert.deepEqual(
    CAIN_BLASPHEMIES.map((item) => item.id),
    [
      "tension",
      "ardence",
      "flux",
      "vector",
      "gate",
      "smother",
      "whisper",
      "edit",
      "bind",
      "jaunt",
      "palace",
      "sympathy",
    ],
  );
  assert.deepEqual(CAIN_CATEGORIES, ["I", "II", "III", "IV", "V", "VI", "VII"]);

  const tensionPos = getCainMarkBackgroundPosition(getCainBlasphemy("tension"));
  assert.equal(
    tensionPos,
    `${((118 - 68) / 383) * 100}% ${((148 - 106) / 812) * 100}%`,
  );

  const sympathyPos = getCainMarkBackgroundPosition(getCainBlasphemy("sympathy"));
  assert.equal(
    sympathyPos,
    `${((434 - 68) / 383) * 100}% ${((854 - 106) / 812) * 100}%`,
  );

  assert.equal(getCainBlasphemy("unknown-id").id, DEFAULT_CAIN_ID_CARD.blasphemy);
});

test("默认通用 PC 不启用 CAIN 卡样，不污染 coreData，也不把身份自动当作英文名", () => {
  const genericPc = makeSheet();
  assert.equal(resolveCainIdCard(genericPc), null);
  assert.equal(getIdCardIdentity(genericPc).cainCard, null);

  const extracted = extractSavedCainIdCard(genericPc);
  assert.equal(extracted.enabled, false);
  assert.equal(extracted.latinName, "");

  const mergedUntouched = mergeCainIdCardIntoCoreData(
    { ...genericPc.coreData, customPluginKey: "keep-me" },
    "pc",
    extracted,
  );
  assert.equal("cainIdCard" in mergedUntouched, false);
  assert.equal(mergedUntouched.customPluginKey, "keep-me");
});

test("非法与超长 CAIN 字段安全归一化，并保留未知嵌套字段", () => {
  const normalized = normalizeCainIdCard({
    enabled: true,
    blasphemy: "not-a-blasphemy",
    category: "CAT-99",
    agenda: "  " + "节".repeat(100) + "  ",
    latinName: "  " + "A".repeat(100) + "  ",
    futureFlag: "keep-future",
  });
  assert.equal(normalized.enabled, true);
  assert.equal(normalized.blasphemy, "tension");
  assert.equal(normalized.category, "I");
  assert.equal(normalized.agenda.length, CAIN_AGENDA_MAX_LENGTH);
  assert.equal(normalized.latinName.length, CAIN_LATIN_NAME_MAX_LENGTH);

  const merged = mergeCainIdCardIntoCoreData(
    {
      intro: "介绍",
      subtitle: "外勤",
      extraCoreField: 42,
      cainIdCard: { futureFlag: "keep-future", enabled: false },
    },
    "pc",
    {
      enabled: true,
      blasphemy: "ardence",
      category: "IV",
      agenda: "Tempered",
      latinName: "LIN ZHEN",
    },
  );
  assert.equal(merged.extraCoreField, 42);
  assert.equal(merged.cainIdCard.futureFlag, "keep-future");
  assert.equal(merged.cainIdCard.blasphemy, "ardence");
  assert.equal(merged.cainIdCard.category, "IV");
  assert.equal(merged.cainIdCard.enabled, true);
});

test("CAIN 驱魔人可切回通用卡样并保留已填 CAIN 字段，非 PC 始终保持通用卡", () => {
  const savedCainCore = mergeCainIdCardIntoCoreData(
    { intro: "介绍", subtitle: "驱魔人" },
    "pc",
    {
      enabled: true,
      blasphemy: "palace",
      category: "V",
      agenda: "Temperance",
      latinName: "SHEN QIU",
    },
  );

  const pcSheet = makeSheet({ coreData: savedCainCore });
  const cainIdentity = getIdCardIdentity(pcSheet);
  assert.ok(cainIdentity.cainCard);
  assert.equal(cainIdentity.cainCard.blasphemy.id, "palace");
  assert.equal(cainIdentity.cainCard.category, "V");
  assert.equal(cainIdentity.cainCard.latinName, "SHEN QIU");

  const switchedBackCore = mergeCainIdCardIntoCoreData(savedCainCore, "pc", {
    ...extractSavedCainIdCard(pcSheet),
    enabled: false,
  });
  const switchedBackSheet = makeSheet({ coreData: switchedBackCore });
  assert.equal(getIdCardIdentity(switchedBackSheet).cainCard, null);
  assert.equal(extractSavedCainIdCard(switchedBackSheet).blasphemy, "palace");
  assert.equal(extractSavedCainIdCard(switchedBackSheet).category, "V");
  assert.equal(extractSavedCainIdCard(switchedBackSheet).agenda, "Temperance");

  for (const kind of ["npc", "crew", "danger"]) {
    const nonPc = makeSheet({ kind, coreData: savedCainCore });
    assert.equal(resolveCainIdCard(nonPc), null);
    assert.equal(getIdCardIdentity(nonPc).cainCard, null);
    const nonPcMerged = mergeCainIdCardIntoCoreData(
      { intro: "非 PC" },
      kind,
      {
        enabled: true,
        blasphemy: "gate",
        category: "III",
        agenda: "X",
        latinName: "Y",
      },
    );
    assert.equal("cainIdCard" in nonPcMerged, false);
  }
});

test("公开 CAIN 证件严格隔离 GM 机密字段与 secretOverlay", () => {
  const publicSheet = makeSheet({
    visibility: "revealed",
    coreData: {
      subtitle: "外勤驱魔人",
      intro: "公开档案。",
      cainIdCard: {
        enabled: true,
        blasphemy: "whisper",
        category: "III",
        agenda: "Guard",
        latinName: "",
      },
    },
  });

  const identity = getIdCardIdentity(publicSheet);
  assert.ok(identity.cainCard);
  assert.equal(identity.cainCard.blasphemy.id, "whisper");
  assert.equal(identity.cainCard.category, "III");
  assert.equal(identity.cainCard.latinName, "");
  assert.equal(identity.portraitUrl, "exorcist-portrait.png");
  const serialized = JSON.stringify(identity);
  assert.equal(serialized.includes("罪痕三阶段"), false);
  assert.equal(serialized.includes("SECRET AGENDA"), false);
  assert.equal(serialized.includes("TOP SECRET"), false);
  assert.equal(serialized.includes("零号"), false);
});

test("physicalPreview 正确处理 CAIN 草稿脏检测与本机预览，不修改原 sheet", () => {
  const original = makeSheet();
  const snapshotBefore = JSON.stringify(original);
  const saved = extractSavedCoreFields(original);
  assert.equal(hasCoreDraftChanges(original, saved), false);
  assert.equal(
    areCainIdCardDraftsEqual(saved.cainIdCard, extractSavedCainIdCard(original)),
    true,
  );

  const cainDraft = {
    ...saved,
    cainIdCard: {
      enabled: true,
      blasphemy: "jaunt",
      category: "VI",
      agenda: "Faith",
      latinName: "LIN ZHEN",
    },
  };
  assert.equal(hasCoreDraftChanges(original, cainDraft), true);

  const preview = buildPhysicalPreviewSheet(original, cainDraft);
  const previewCard = getIdCardIdentity(preview);
  assert.ok(previewCard.cainCard);
  assert.equal(previewCard.cainCard.blasphemy.id, "jaunt");
  assert.equal(previewCard.cainCard.category, "VI");
  assert.equal(JSON.stringify(original), snapshotBefore);
});

test("localSheetRepository 保存并重读时完整保留 coreData.cainIdCard 与未知键", async () => {
  const storage = makeMemoryStorage();
  const blobStore = makeMockBlobStore();
  const campaignId = "cain-roundtrip-room";

  const repoA = createLocalSheetRepository(campaignId, {
    storage,
    blobStore,
    initialRole: "gm",
  });
  const loadedA = await repoA.load();
  const pc = loadedA.sheets.find((sheet) => sheet.kind === "pc");
  assert.ok(pc);

  const nextCoreData = mergeCainIdCardIntoCoreData(
    { ...pc.coreData, customNote: "preserved" },
    "pc",
    {
      enabled: true,
      blasphemy: "sympathy",
      category: "IV",
      agenda: "Mercy",
      latinName: "CHEN YAN",
    },
  );

  await repoA.saveCore(pc.id, {
    name: pc.name,
    portraitPath: pc.portraitPath,
    coreData: nextCoreData,
    expectedVersion: pc.version,
  });

  const repoB = createLocalSheetRepository(campaignId, {
    storage,
    blobStore,
    initialRole: "player",
  });
  const loadedB = await repoB.load();
  const reloadedPc = loadedB.sheets.find((sheet) => sheet.id === pc.id);
  assert.ok(reloadedPc);
  assert.equal(reloadedPc.coreData.customNote, "preserved");

  const card = getIdCardIdentity(reloadedPc);
  assert.ok(card.cainCard);
  assert.equal(card.cainCard.blasphemy.id, "sympathy");
  assert.equal(card.cainCard.category, "IV");
  assert.equal(card.cainCard.agenda, "Mercy");
  assert.equal(card.cainCard.latinName, "CHEN YAN");
});

test("cainIdCard.css 严格限定非终端模式，避免影响终端模式样式", () => {
  const css = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  assert.match(css, /:root:not\(\[data-terminal-mode\]\)/);
  assert.equal(css.includes(":root[data-terminal-mode]"), false);

  const stripped = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@media[^{]+\{/g, "");
  const ruleHeaders = [...stripped.matchAll(/([^{}]+)\{[^{}]*\}/g)]
    .map((match) => match[1].replace(/\s+/g, " ").trim())
    .filter((header) => header.length > 0 && !header.startsWith("@"));
  assert.ok(ruleHeaders.length > 10);
  for (const header of ruleHeaders) {
    for (const part of header
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)) {
      assert.ok(
        part.startsWith(":root:not([data-terminal-mode])"),
        `Selector must be scoped to non-terminal mode: ${part}`,
      );
    }
  }
});
