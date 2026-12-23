import test from "node:test";
import assert from "node:assert/strict";
import {
  COC_BACKGROUND_PILLARS,
  COC_STANDARD_SKILLS,
  COC_WEAPON_PRESETS,
  DEFAULT_COC_DOSSIER,
  areCocDossiersEqual,
  computeCocSkillPointBudget,
  computeCocThresholds,
  computeCocWealth,
  extractDiceNotationFromCocDamage,
  getCocAgeAdjustmentNote,
  normalizeCocDossier,
} from "../src/features/sheets/domain/cocDossier.ts";
import {
  DEFAULT_COC_ID_CARD,
  computeCocDerived,
  extractSavedCocIdCard,
  mergeCocIdCardIntoCoreData,
  normalizeCocIdCard,
} from "../src/features/sheets/domain/cocIdCard.ts";
import {
  CHARACTER_DOSSIER_PRESETS,
  buildClaraLinDossierInput,
  buildHarveyWaltersDossierInput,
} from "../src/features/sheets/domain/characterPresets.ts";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../src/features/sheets/domain/physicalPreview.ts";

test("CoC 7e 信用评级与现金/资产表（1920s 与现代）严格对齐规则书表 II", () => {
  assert.deepEqual(computeCocWealth(0, "1920s"), {
    tierZh: "身无分文",
    tierEn: "PENNILESS",
    spendingLevel: "$0.5",
    cash: "$0.5",
    assets: "无",
    housingNote: "露宿街头，步行、扒车或逃票出行",
  });
  assert.equal(computeCocWealth(5, "1920s").cash, "$5");
  assert.equal(computeCocWealth(5, "1920s").assets, "$50");
  const harveyWealth = computeCocWealth(41, "1920s");
  assert.equal(harveyWealth.tierZh, "标准");
  assert.equal(harveyWealth.spendingLevel, "$10");
  assert.equal(harveyWealth.cash, "$82");
  assert.equal(harveyWealth.assets, "$2,050");
  assert.equal(computeCocWealth(60, "1920s").cash, "$300");
  assert.equal(computeCocWealth(60, "1920s").assets, "$30,000");
  assert.equal(computeCocWealth(95, "1920s").cash, "$1,900");
  assert.equal(computeCocWealth(99, "1920s").assets, "$5,000,000+");

  const claraModern = computeCocWealth(55, "modern");
  assert.equal(claraModern.tierZh, "小康");
  assert.equal(claraModern.spendingLevel, "$1,000");
  assert.equal(claraModern.cash, "$5,500");
  assert.equal(claraModern.assets, "$550,000");
  assert.equal(computeCocWealth(0, "modern").cash, "$10");
  assert.equal(computeCocWealth(99, "modern").cash, "$1,000,000");
});

test("CoC 7e 困难/极难门槛、年龄调整说明、技能点预算与武器伤害公式解析", () => {
  assert.deepEqual(computeCocThresholds(84), {
    regular: 84,
    hard: 42,
    extreme: 16,
  });
  assert.deepEqual(computeCocThresholds(45), {
    regular: 45,
    hard: 22,
    extreme: 9,
  });
  assert.match(getCocAgeAdjustmentNote(17), /15–19/);
  assert.match(getCocAgeAdjustmentNote(42), /40–49/);
  assert.match(getCocAgeAdjustmentNote(85), /80岁\+/);

  const budget = computeCocSkillPointBudget({
    str: 20,
    con: 70,
    dex: 55,
    int: 85,
    siz: 80,
    pow: 45,
    app: 80,
    edu: 84,
  });
  assert.equal(budget.eduX4Points, 336);
  assert.equal(budget.interestPoints, 170);

  assert.equal(extractDiceNotationFromCocDamage("1D3+DB", "+1D4"), "1d3+1d4");
  assert.equal(extractDiceNotationFromCocDamage("1D3+DB", "0"), "1d3");
  assert.equal(extractDiceNotationFromCocDamage("1D3+DB", "-1"), "1d3-1");
  assert.equal(extractDiceNotationFromCocDamage("4D6/2D6/1D6", "0"), "4d6");
  assert.equal(extractDiceNotationFromCocDamage("无伤害", "0"), null);
});

test("CoC 7e 档案数据向后兼容旧版 cocIdCard，且草稿差异检测与预览无副作用", () => {
  assert.equal(COC_BACKGROUND_PILLARS.length, 6);
  assert.ok(COC_STANDARD_SKILLS.length >= 35);
  assert.ok(COC_WEAPON_PRESETS.length >= 4);

  const legacy = normalizeCocIdCard({
    enabled: true,
    era: "1920s",
    occupation: "古董商",
  });
  assert.equal(areCocDossiersEqual(legacy.dossier, DEFAULT_COC_DOSSIER), true);

  const sheet = {
    id: "coc-dossier-test-1",
    campaignId: "room-coc",
    kind: "pc",
    name: "哈维·沃尔特",
    ownerUserId: "u1",
    visibility: "revealed",
    schemaVersion: 1,
    version: 1,
    portraitPath: null,
    portraitUrl: null,
    coreData: mergeCocIdCardIntoCoreData(
      { intro: "纽约记者", dossierSystem: "coc" },
      "pc",
      { ...DEFAULT_COC_ID_CARD, enabled: true, era: "1920s" },
    ),
    modules: {},
    createdAt: "2026-12-23T00:00:00.000Z",
    updatedAt: "2026-12-23T00:00:00.000Z",
  };

  const saved = extractSavedCoreFields(sheet);
  assert.equal(hasCoreDraftChanges(sheet, saved), false);

  const nextDraft = {
    ...saved,
    cocIdCard: {
      ...saved.cocIdCard,
      dossier: {
        ...normalizeCocDossier(saved.cocIdCard.dossier),
        birthplace: "纽约 · NEW YORK, NY",
        creditRating: 41,
        skills: [
          {
            id: "spot_hidden",
            name: "侦查",
            base: 25,
            value: 65,
            checked: true,
          },
        ],
      },
    },
  };
  assert.equal(hasCoreDraftChanges(sheet, nextDraft), true);
  const preview = buildPhysicalPreviewSheet(sheet, nextDraft);
  const resolved = extractSavedCocIdCard(preview);
  assert.equal(resolved.dossier?.birthplace, "纽约 · NEW YORK, NY");
  assert.equal(resolved.dossier?.creditRating, 41);
  assert.equal(resolved.dossier?.skills.length, 1);
  assert.equal(resolved.dossier?.skills[0]?.checked, true);
});

test("规则书示范档案预设（哈维·沃尔特 & 林婉清）具备完整 CoC 7e 档案字段与证件签发", () => {
  const cocPresets = CHARACTER_DOSSIER_PRESETS.filter(
    (item) => item.system === "coc",
  );
  assert.equal(cocPresets.length, 2);

  const harveyInput = buildHarveyWaltersDossierInput();
  assert.equal(harveyInput.name, "哈维·沃尔特");
  assert.equal(harveyInput.coreData.dossierSystem, "coc");
  const harveyCoc = normalizeCocIdCard(harveyInput.coreData.cocIdCard);
  assert.equal(harveyCoc.era, "1920s");
  assert.equal(harveyCoc.age, 42);
  assert.deepEqual(harveyCoc.stats, {
    str: 20,
    con: 70,
    dex: 55,
    int: 85,
    siz: 80,
    pow: 45,
    app: 80,
    edu: 84,
  });
  const harveyDerived = computeCocDerived(harveyCoc);
  assert.equal(harveyDerived.hpMax, 15);
  assert.equal(harveyDerived.mpMax, 9);
  assert.equal(harveyDerived.sanCurrent, 45);
  assert.equal(harveyDerived.mov, 6);
  assert.equal(harveyDerived.db, "0");
  assert.equal(harveyCoc.dossier?.creditRating, 41);
  assert.equal(harveyCoc.dossier?.background.keyConnection, "significantPeople");
  assert.ok((harveyCoc.dossier?.skills.length ?? 0) >= 10);

  const claraInput = buildClaraLinDossierInput();
  const claraCoc = normalizeCocIdCard(claraInput.coreData.cocIdCard);
  assert.equal(claraCoc.era, "modern");
  assert.equal(claraCoc.dossier?.creditRating, 55);
  assert.ok(claraCoc.dossier?.skills.some((skill) => skill.id === "computer_use"));
});
