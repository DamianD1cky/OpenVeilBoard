import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  COC_CHARACTERISTICS,
  COC_PRESETS,
  COC_STATUS_STAMPS,
  DEFAULT_COC_ID_CARD,
  areCocIdCardDraftsEqual,
  computeCocDerived,
  extractSavedCocIdCard,
  mergeCocIdCardIntoCoreData,
  normalizeCocEra,
  normalizeCocIdCard,
  resolveCocIdCard,
} from "../src/features/sheets/domain/cocIdCard.ts";
import {
  DND_ABILITIES,
  DND_BACKGROUNDS,
  DND_CLASSES,
  DND_SPECIES,
  DND_WEAPON_MASTERIES,
  DEFAULT_DND_ID_CARD,
  areDndIdCardDraftsEqual,
  computeDndDerived,
  dndAbilityModifier,
  extractSavedDndIdCard,
  formatSignedMod,
  getDndClass,
  mergeDndIdCardIntoCoreData,
  normalizeDndIdCard,
  normalizeDndVariant,
  resolveDndIdCard,
} from "../src/features/sheets/domain/dndIdCard.ts";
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
    id: "sheet-trpg-001",
    campaignId: "room-trpg",
    kind: "pc",
    name: "陈墨",
    ownerUserId: "u1",
    visibility: "revealed",
    schemaVersion: 1,
    version: 3,
    portraitPath: null,
    portraitUrl: "investigator-portrait.png",
    coreData: {
      subtitle: "特派调查员",
      intro: "擅长档案检索与现场勘验。",
    },
    modules: {},
    secretOverlay: {
      secretPortraitPath: null,
      secretPortraitUrl: "secret-investigator.png",
      secretCore: {
        name: "机密线人·乙号",
        subtitle: "双面特工",
        intro: "绝密行动指令。",
        gmNotes: "绝密：已接触禁忌手稿。",
        cocIdCard: {
          enabled: true,
          era: "modern",
          occupation: "SECRET AGENT",
          latinName: "AGENT ZERO",
          residence: "CLASSIFIED",
        },
        dndIdCard: {
          enabled: true,
          variant: "obsidian",
          classId: "warlock",
          latinName: "SECRET PACT",
        },
      },
      secretModules: {},
      updatedAt: "2026-12-18T00:00:00.000Z",
    },
    createdAt: "2026-12-18T00:00:00.000Z",
    updatedAt: "2026-12-18T00:00:00.000Z",
    ...overrides,
  };
}

test("CoC 7e 衍生公式精确计算 HP/MP/SAN/重伤/单日疯狂/MOV 年龄惩罚/体型/DB/闪避", () => {
  assert.equal(COC_CHARACTERISTICS.length, 8);
  assert.equal(COC_STATUS_STAMPS.length, 5);
  assert.equal(COC_PRESETS.length, 3);

  const youngAgile = computeCocDerived({
    stats: { str: 70, con: 65, dex: 75, int: 70, siz: 60, pow: 65, app: 55, edu: 70 },
    age: 28,
    mythos: 10,
    hpCurrent: 99,
    mpCurrent: 99,
    sanCurrent: 55,
  });
  assert.equal(youngAgile.hpMax, 12);
  assert.equal(youngAgile.hpCurrent, 12);
  assert.equal(youngAgile.majorWoundThreshold, 6);
  assert.equal(youngAgile.mpMax, 13);
  assert.equal(youngAgile.mpCurrent, 13);
  assert.equal(youngAgile.sanStart, 65);
  assert.equal(youngAgile.sanMax, 89);
  assert.equal(youngAgile.sanCurrent, 55);
  assert.equal(youngAgile.dailyInsaneThreshold, 11);
  assert.equal(youngAgile.mov, 9);
  assert.equal(youngAgile.agePenalty, 0);
  assert.equal(youngAgile.build, 1);
  assert.equal(youngAgile.db, "+1D4");
  assert.equal(youngAgile.dodge, 37);

  const elderHeavy = computeCocDerived({
    stats: { str: 50, con: 55, dex: 45, int: 80, siz: 80, pow: 75, app: 50, edu: 90 },
    age: 72,
    mythos: 25,
    hpCurrent: 7,
    mpCurrent: 10,
    sanCurrent: 80,
  });
  assert.equal(elderHeavy.hpMax, 13);
  assert.equal(elderHeavy.majorWoundThreshold, 7);
  assert.equal(elderHeavy.sanMax, 74);
  assert.equal(elderHeavy.sanCurrent, 74);
  assert.equal(elderHeavy.dailyInsaneThreshold, 14);
  assert.equal(elderHeavy.agePenalty, 4);
  assert.equal(elderHeavy.mov, 3);
  assert.equal(elderHeavy.build, 1);
  assert.equal(elderHeavy.db, "+1D4");
  assert.equal(elderHeavy.dodge, 22);

  const frailSmall = computeCocDerived({
    stats: { str: 30, con: 40, dex: 50, int: 60, siz: 30, pow: 50, app: 60, edu: 60 },
    age: 85,
    mythos: 0,
    hpCurrent: 5,
    mpCurrent: 8,
    sanCurrent: 50,
  });
  assert.equal(frailSmall.build, -2);
  assert.equal(frailSmall.db, "-2");
  assert.equal(frailSmall.agePenalty, 5);
  assert.equal(frailSmall.mov, 3);
});

test("CoC 7e 归一化、边界裁剪与未知字段保留", () => {
  assert.equal(normalizeCocEra("modern"), "modern");
  assert.equal(normalizeCocEra(" MODERN "), "modern");
  assert.equal(normalizeCocEra("1920s"), "1920s");
  assert.equal(normalizeCocEra("invalid"), "1920s");

  const normalized = normalizeCocIdCard({
    enabled: true,
    era: "modern",
    occupation: "  " + "侦".repeat(80),
    age: 200,
    stats: { str: 999, con: 1, dex: 60, int: 70, siz: 65, pow: 65, app: 55, edu: 75 },
    mythos: 150,
    luck: -10,
    hpCurrent: 999,
    mpCurrent: -5,
    sanCurrent: 99,
    stamps: { majorWound: true, dying: "yes" },
  });
  assert.equal(normalized.enabled, true);
  assert.equal(normalized.era, "modern");
  assert.equal(normalized.occupation.length, 48);
  assert.equal(normalized.age, 99);
  assert.equal(normalized.stats.str, 99);
  assert.equal(normalized.stats.con, 5);
  assert.equal(normalized.mythos, 99);
  assert.equal(normalized.luck, 0);
  assert.equal(normalized.hpCurrent, 7);
  assert.equal(normalized.mpCurrent, 0);
  assert.equal(normalized.sanCurrent, 0);
  assert.equal(normalized.stamps.majorWound, true);
  assert.equal(normalized.stamps.dying, false);

  const merged = mergeCocIdCardIntoCoreData(
    {
      intro: "介绍",
      extraCore: "ok",
      cocIdCard: { futureFlag: "preserve-me", enabled: false },
    },
    "pc",
    normalized,
  );
  assert.equal(merged.extraCore, "ok");
  assert.equal(merged.cocIdCard.futureFlag, "preserve-me");
  assert.equal(merged.cocIdCard.era, "modern");
});

test("D&D 2024 目录完整性与衍生计算（PB、矮人 HP、职业 AC、警觉先攻、法术 DC、被动察觉）", () => {
  assert.equal(DND_CLASSES.length, 12);
  assert.equal(DND_SPECIES.length, 9);
  assert.equal(DND_BACKGROUNDS.length, 4);
  assert.equal(DND_ABILITIES.length, 6);
  assert.equal(DND_WEAPON_MASTERIES.length, 8);

  assert.equal(dndAbilityModifier(8), -1);
  assert.equal(dndAbilityModifier(10), 0);
  assert.equal(dndAbilityModifier(17), 3);
  assert.equal(formatSignedMod(3), "+3");
  assert.equal(formatSignedMod(-1), "-1");
  assert.equal(normalizeDndVariant("OBSIDIAN"), "obsidian");
  assert.equal(normalizeDndVariant("other"), "parchment");
  assert.equal(getDndClass("unknown").id, DEFAULT_DND_ID_CARD.classId);

  for (const [level, expectedPb] of [
    [1, 2],
    [4, 2],
    [5, 3],
    [9, 4],
    [13, 5],
    [17, 6],
    [20, 6],
  ]) {
    const derived = computeDndDerived({
      classId: "fighter",
      speciesId: "human",
      backgroundId: "soldier",
      level,
      hasShield: false,
      stats: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 },
      hpCurrent: 999,
      perceptionProf: 1,
    });
    assert.equal(derived.pb, expectedPb);
  }

  const dwarfPaladin = computeDndDerived({
    classId: "paladin",
    speciesId: "dwarf",
    backgroundId: "soldier",
    level: 5,
    hasShield: true,
    stats: { str: 16, dex: 10, con: 16, int: 8, wis: 12, cha: 16 },
    hpCurrent: 999,
    perceptionProf: 1,
  });
  assert.equal(dwarfPaladin.pb, 3);
  assert.equal(dwarfPaladin.hpMax, 10 + 3 + 4 * (6 + 3) + 5);
  assert.equal(dwarfPaladin.ac, 18);
  assert.equal(dwarfPaladin.speed, 30);
  assert.equal(dwarfPaladin.spellDc, 8 + 3 + 3);
  assert.equal(dwarfPaladin.spellAtk, 6);
  assert.equal(dwarfPaladin.passivePerception, 10 + 1 + 3);

  const criminalRogue = computeDndDerived({
    classId: "rogue",
    speciesId: "elf",
    backgroundId: "criminal",
    level: 9,
    hasShield: false,
    stats: { str: 8, dex: 18, con: 14, int: 14, wis: 12, cha: 10 },
    hpCurrent: 45,
    perceptionProf: 2,
  });
  assert.equal(criminalRogue.pb, 4);
  assert.equal(criminalRogue.ac, 16);
  assert.equal(criminalRogue.init, 4 + 4);
  assert.equal(criminalRogue.passivePerception, 10 + 1 + 8);
  assert.equal(criminalRogue.spellDc, null);
  assert.equal(criminalRogue.spellAtk, null);

  const barbarian = computeDndDerived({
    classId: "barbarian",
    speciesId: "goliath",
    backgroundId: "soldier",
    level: 1,
    hasShield: true,
    stats: { str: 17, dex: 14, con: 16, int: 8, wis: 12, cha: 10 },
    hpCurrent: 15,
    perceptionProf: 0,
  });
  assert.equal(barbarian.ac, 15);
  assert.equal(barbarian.speed, 35);
  assert.equal(barbarian.hpMax, 15);

  const normalized = normalizeDndIdCard({
    enabled: true,
    variant: "obsidian",
    classId: "fighter",
    level: 30,
    stats: { str: 25, dex: 1, con: 14, int: 10, wis: 10, cha: 10 },
    masteries: ["Push", "Vex", "Vex", "Invalid", "Sap", "Topple", "Cleave"],
    deathPass: 9,
    deathFail: -2,
  });
  assert.equal(normalized.level, 20);
  assert.equal(normalized.stats.str, 20);
  assert.equal(normalized.stats.dex, 3);
  assert.deepEqual(normalized.masteries, ["Push", "Vex", "Sap", "Topple"]);
  assert.equal(normalized.deathPass, 3);
  assert.equal(normalized.deathFail, 0);
});

test("三套卡面严格互斥、默认 PC 不污染 coreData、非 PC 始终保持通用卡", () => {
  const genericPc = makeSheet();
  const genericIdentity = getIdCardIdentity(genericPc);
  assert.equal(genericIdentity.cainCard, null);
  assert.equal(genericIdentity.cocCard, null);
  assert.equal(genericIdentity.dndCard, null);

  const untouchedCoc = mergeCocIdCardIntoCoreData(
    { ...genericPc.coreData, keepKey: 1 },
    "pc",
    extractSavedCocIdCard(genericPc),
  );
  const untouchedDnd = mergeDndIdCardIntoCoreData(
    untouchedCoc,
    "pc",
    extractSavedDndIdCard(genericPc),
  );
  assert.equal("cocIdCard" in untouchedDnd, false);
  assert.equal("dndIdCard" in untouchedDnd, false);
  assert.equal(untouchedDnd.keepKey, 1);

  const allEnabledSheet = makeSheet({
    coreData: {
      cainIdCard: { enabled: true, variant: "classic", blasphemy: "tongue" },
      cocIdCard: { enabled: true, era: "1920s", occupation: "考古学家" },
      dndIdCard: { enabled: true, variant: "obsidian", classId: "wizard" },
    },
  });
  const cainFirst = getIdCardIdentity(allEnabledSheet);
  assert.ok(cainFirst.cainCard);
  assert.equal(cainFirst.cainCard.blasphemy.id, "tongue");
  assert.equal(cainFirst.cocCard, null);
  assert.equal(cainFirst.dndCard, null);

  const cocNextSheet = makeSheet({
    coreData: {
      cainIdCard: { enabled: false, variant: "classic", blasphemy: "tongue" },
      cocIdCard: { enabled: true, era: "modern", occupation: "法医顾问" },
      dndIdCard: { enabled: true, variant: "obsidian", classId: "wizard" },
    },
  });
  const cocIdentity = getIdCardIdentity(cocNextSheet);
  assert.equal(cocIdentity.cainCard, null);
  assert.ok(cocIdentity.cocCard);
  assert.equal(cocIdentity.cocCard.era, "modern");
  assert.equal(cocIdentity.dndCard, null);

  const dndOnlySheet = makeSheet({
    coreData: {
      cocIdCard: { enabled: false, era: "modern", occupation: "法医顾问" },
      dndIdCard: { enabled: true, variant: "parchment", classId: "paladin" },
    },
  });
  const dndIdentity = getIdCardIdentity(dndOnlySheet);
  assert.equal(dndIdentity.cainCard, null);
  assert.equal(dndIdentity.cocCard, null);
  assert.ok(dndIdentity.dndCard);
  assert.equal(dndIdentity.dndCard.derived.cls.id, "paladin");
  assert.equal(extractSavedCocIdCard(dndOnlySheet).occupation, "法医顾问");

  for (const kind of ["npc", "crew", "danger"]) {
    const nonPc = makeSheet({
      kind,
      coreData: {
        cocIdCard: { enabled: true, era: "1920s" },
        dndIdCard: { enabled: true, variant: "obsidian", classId: "bard" },
      },
    });
    assert.equal(resolveCocIdCard(nonPc), null);
    assert.equal(resolveDndIdCard(nonPc), null);
    const nonPcIdentity = getIdCardIdentity(nonPc);
    assert.equal(nonPcIdentity.cocCard, null);
    assert.equal(nonPcIdentity.dndCard, null);
  }
});

test("公开 CoC/D&D 证件严格隔离 GM secretOverlay，gm_only 则独立读取机密卡样", () => {
  const revealedCoc = makeSheet({
    visibility: "revealed",
    coreData: {
      subtitle: "公开档案",
      cocIdCard: {
        enabled: true,
        era: "1920s",
        occupation: "古董商",
        latinName: "ARTHUR",
        residence: "阿卡姆",
      },
    },
  });
  const publicId = getIdCardIdentity(revealedCoc);
  assert.ok(publicId.cocCard);
  assert.equal(publicId.cocCard.era, "1920s");
  assert.equal(publicId.cocCard.occupation, "古董商");
  const serialized = JSON.stringify(publicId);
  assert.equal(serialized.includes("SECRET AGENT"), false);
  assert.equal(serialized.includes("AGENT ZERO"), false);
  assert.equal(serialized.includes("禁忌手稿"), false);

  const gmOnlySheet = makeSheet({
    visibility: "gm_only",
    coreData: {
      subtitle: "公开伪装",
      dndIdCard: { enabled: true, variant: "parchment", classId: "fighter" },
    },
  });
  const gmIdentity = getIdCardIdentity(gmOnlySheet);
  assert.ok(gmIdentity.cocCard);
  assert.equal(gmIdentity.cocCard.era, "modern");
  assert.equal(gmIdentity.cocCard.occupation, "SECRET AGENT");
  assert.equal(gmIdentity.dndCard, null);
});

test("physicalPreview 正确检测 CoC/D&D 草稿变更并生成不可变本机预览", () => {
  const original = makeSheet();
  const beforeJson = JSON.stringify(original);
  const saved = extractSavedCoreFields(original);
  assert.equal(hasCoreDraftChanges(original, saved), false);
  assert.equal(
    areCocIdCardDraftsEqual(saved.cocIdCard, extractSavedCocIdCard(original)),
    true,
  );
  assert.equal(
    areDndIdCardDraftsEqual(saved.dndIdCard, extractSavedDndIdCard(original)),
    true,
  );

  const cocDraft = {
    ...saved,
    cocIdCard: {
      ...saved.cocIdCard,
      enabled: true,
      era: "1920s",
      occupation: "私家侦探",
      stamps: { ...saved.cocIdCard.stamps, majorWound: true },
    },
  };
  assert.equal(hasCoreDraftChanges(original, cocDraft), true);
  const cocPreview = buildPhysicalPreviewSheet(original, cocDraft);
  const cocCard = getIdCardIdentity(cocPreview).cocCard;
  assert.ok(cocCard);
  assert.equal(cocCard.occupation, "私家侦探");
  assert.equal(cocCard.stamps.majorWound, true);

  const dndDraft = {
    ...saved,
    dndIdCard: {
      ...saved.dndIdCard,
      enabled: true,
      variant: "obsidian",
      classId: "druid",
      level: 7,
      heroicInspiration: true,
    },
  };
  assert.equal(hasCoreDraftChanges(original, dndDraft), true);
  const dndPreview = buildPhysicalPreviewSheet(original, dndDraft);
  const dndCard = getIdCardIdentity(dndPreview).dndCard;
  assert.ok(dndCard);
  assert.equal(dndCard.variant, "obsidian");
  assert.equal(dndCard.derived.cls.id, "druid");
  assert.equal(dndCard.derived.level, 7);
  assert.equal(dndCard.heroicInspiration, true);
  assert.equal(JSON.stringify(original), beforeJson);
});

test("localSheetRepository 持久化往返完整保留 CoC 与 D&D 卡样数据", async () => {
  const storage = makeMemoryStorage();
  const blobStore = makeMockBlobStore();
  const campaignId = "trpg-roundtrip-room";

  const repoA = createLocalSheetRepository(campaignId, {
    storage,
    blobStore,
    initialRole: "gm",
  });
  const loadedA = await repoA.load();
  const pc = loadedA.sheets.find((sheet) => sheet.kind === "pc");
  assert.ok(pc);

  const withCoc = mergeCocIdCardIntoCoreData(
    { ...pc.coreData, customRoomKey: "keep" },
    "pc",
    {
      ...DEFAULT_COC_ID_CARD,
      enabled: false,
      era: "1920s",
      occupation: "考古学家",
      residence: "阿卡姆",
    },
  );
  const withDnd = mergeDndIdCardIntoCoreData(withCoc, "pc", {
    ...DEFAULT_DND_ID_CARD,
    enabled: true,
    variant: "obsidian",
    classId: "sorcerer",
    speciesId: "tiefling",
    backgroundId: "sage",
    level: 8,
    latinName: "LYRA ASH",
    heroicInspiration: true,
  });

  await repoA.saveCore(pc.id, {
    name: pc.name,
    portraitPath: pc.portraitPath,
    coreData: withDnd,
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
  assert.equal(reloadedPc.coreData.customRoomKey, "keep");

  const card = getIdCardIdentity(reloadedPc);
  assert.equal(card.cainCard, null);
  assert.equal(card.cocCard, null);
  assert.ok(card.dndCard);
  assert.equal(card.dndCard.variant, "obsidian");
  assert.equal(card.dndCard.derived.cls.id, "sorcerer");
  assert.equal(card.dndCard.derived.species.id, "tiefling");
  assert.equal(card.dndCard.derived.level, 8);
  assert.equal(card.dndCard.latinName, "LYRA ASH");
  assert.equal(extractSavedCocIdCard(reloadedPc).occupation, "考古学家");
});

test("trpgIdCards.css 严格限定非终端模式，绝不污染终端模式样式", () => {
  const css = readFileSync(
    new URL("../src/features/sheets/ui/trpgIdCards.css", import.meta.url),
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
  assert.ok(ruleHeaders.length > 30);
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
