import test from "node:test";
import assert from "node:assert/strict";
import {
  CITY_OF_MIST_CORE_MOVES,
  CITY_OF_MIST_EVOLUTION_MOMENTS,
  CITY_OF_MIST_LOGOS_TYPES,
  CITY_OF_MIST_MYTHOS_TYPES,
  DEFAULT_CITY_OF_MIST_DOSSIER,
  areCityOfMistDossiersEqual,
  computeCityOfMistAwakening,
  computeCityOfMistRollPower,
  convertHardModePower,
  createStarterThemeCard,
  extractSavedCityOfMistDossier,
  mergeCityOfMistDossierIntoCoreData,
  normalizeCityOfMistDossier,
} from "../src/features/sheets/domain/cityOfMistDossier.ts";
import {
  DOSSIER_SYSTEM_LIST,
  buildCoreDataForDossier,
  getAllowedCardStylesForDossier,
  issueCardIntoCoreData,
  resolveDossierSystem,
  resolveIssuedCards,
} from "../src/features/sheets/domain/dossier.ts";
import {
  CHARACTER_DOSSIER_PRESETS,
  buildLanceSullivanDossierInput,
  buildShenZhiweiDossierInput,
} from "../src/features/sheets/domain/characterPresets.ts";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../src/features/sheets/domain/physicalPreview.ts";

test("迷雾之城觉醒阶段按神法/理法主题数自动判定（0:4 至 4:0）", () => {
  assert.equal(CITY_OF_MIST_MYTHOS_TYPES.length, 7);
  assert.equal(CITY_OF_MIST_LOGOS_TYPES.length, 7);
  assert.equal(CITY_OF_MIST_CORE_MOVES.length, 10);
  assert.equal(CITY_OF_MIST_EVOLUTION_MOMENTS.length, 11);

  const sleeper = computeCityOfMistAwakening([
    createStarterThemeCard("logos", 0),
    createStarterThemeCard("logos", 1),
    createStarterThemeCard("logos", 2),
    createStarterThemeCard("logos", 3),
  ]);
  assert.equal(sleeper.id, "sleeper");
  assert.equal(sleeper.ratioLabel, "0M : 4L");

  const touched = computeCityOfMistAwakening([
    createStarterThemeCard("mythos", 0),
    createStarterThemeCard("logos", 1),
    createStarterThemeCard("logos", 2),
    createStarterThemeCard("logos", 3),
  ]);
  assert.equal(touched.id, "touched");
  assert.equal(touched.zh, "接触者");

  const borderliner = computeCityOfMistAwakening([
    createStarterThemeCard("mythos", 0),
    createStarterThemeCard("mythos", 1),
    createStarterThemeCard("logos", 2),
    createStarterThemeCard("logos", 3),
  ]);
  assert.equal(borderliner.id, "borderliner");
  assert.equal(borderliner.zh, "临界者");

  const legendary = computeCityOfMistAwakening([
    createStarterThemeCard("mythos", 0),
    createStarterThemeCard("mythos", 1),
    createStarterThemeCard("mythos", 2),
    createStarterThemeCard("logos", 3),
  ]);
  assert.equal(legendary.id, "legendary");
  assert.equal(legendary.zh, "传颂者");

  const avatar = computeCityOfMistAwakening([
    createStarterThemeCard("mythos", 0),
    createStarterThemeCard("mythos", 1),
    createStarterThemeCard("mythos", 2),
    createStarterThemeCard("mythos", 3),
  ]);
  assert.equal(avatar.id, "avatar");
  assert.equal(avatar.zh, "化身");
});

test("迷雾之城 2d6+效力结算：同向状态仅取最高级、支持困难模式折算与燃尽标签保底", () => {
  const standard = computeCityOfMistRollPower({
    positiveTags: 3,
    negativeTags: 1,
    positiveStatusTiers: [1, 2],
    negativeStatusTiers: [1, 3],
  });
  assert.equal(standard.highestPositiveStatus, 2);
  assert.equal(standard.highestNegativeStatus, 3);
  assert.equal(standard.rawPower, 1);
  assert.equal(standard.effectivePower, 1);
  assert.equal(standard.notation, "2d6+1");

  assert.equal(convertHardModePower(0), 0);
  assert.equal(convertHardModePower(1), 1);
  assert.equal(convertHardModePower(2), 2);
  assert.equal(convertHardModePower(3), 2);
  assert.equal(convertHardModePower(4), 3);
  assert.equal(convertHardModePower(6), 3);
  assert.equal(convertHardModePower(7), 4);
  assert.equal(convertHardModePower(-5), -3);

  const hard = computeCityOfMistRollPower({
    positiveTags: 5,
    negativeTags: 0,
    positiveStatusTiers: [1],
    negativeStatusTiers: [],
    hardMode: true,
  });
  assert.equal(hard.rawPower, 6);
  assert.equal(hard.effectivePower, 3);
  assert.equal(hard.notation, "2d6+3");

  const burned = computeCityOfMistRollPower({
    positiveTags: 4,
    negativeTags: 2,
    positiveStatusTiers: [2],
    negativeStatusTiers: [1],
    burnTag: true,
  });
  assert.equal(burned.burnTag, true);
  assert.equal(burned.rawPower, 4);
  assert.equal(burned.burnTotal, 11);
});

test("迷雾之城体系注册、零证建档、通用 PVC 制证与草稿预览脏检查一致", () => {
  assert.ok(DOSSIER_SYSTEM_LIST.some((sys) => sys.id === "city_of_mist"));
  assert.deepEqual(getAllowedCardStylesForDossier("city_of_mist", "pc"), [
    "generic",
  ]);

  const coreData = buildCoreDataForDossier("pc", "city_of_mist");
  const sheet = {
    id: "com-dossier-1",
    campaignId: "room-mist",
    kind: "pc",
    ownerUserId: "u1",
    visibility: "revealed",
    schemaVersion: 1,
    name: "沈知微",
    portraitPath: null,
    portraitUrl: null,
    coreData,
    modules: {},
    version: 1,
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
  };

  assert.equal(resolveDossierSystem(sheet), "city_of_mist");
  assert.deepEqual(resolveIssuedCards(sheet), []);

  const issued = issueCardIntoCoreData(sheet, "generic");
  assert.equal(issued.alreadyIssued, false);
  assert.throws(
    () => issueCardIntoCoreData(sheet, "cain-classic"),
    /不可签发/,
  );

  const saved = extractSavedCoreFields(sheet);
  assert.equal(hasCoreDraftChanges(sheet, saved), false);
  assert.equal(
    areCityOfMistDossiersEqual(
      saved.cityOfMistDossier,
      DEFAULT_CITY_OF_MIST_DOSSIER,
    ),
    true,
  );

  const nextDraft = {
    ...saved,
    cityOfMistDossier: {
      ...normalizeCityOfMistDossier(saved.cityOfMistDossier),
      archiveNo: "2026-088",
      mythosConcept: "白泽",
      buildUp: 3,
      casePins: [
        {
          id: "pin-1",
          code: "01",
          title: "机械鸟案",
          memo: "现场留有银盐底片",
          redacted: "K9",
        },
      ],
    },
  };
  assert.equal(hasCoreDraftChanges(sheet, nextDraft), true);

  const preview = buildPhysicalPreviewSheet(sheet, nextDraft);
  const resolved = extractSavedCityOfMistDossier(preview);
  assert.equal(resolved.archiveNo, "2026-088");
  assert.equal(resolved.mythosConcept, "白泽");
  assert.equal(resolved.buildUp, 3);
  assert.equal(resolved.casePins.length, 1);
  assert.equal(resolved.casePins[0]?.title, "机械鸟案");
});

test("迷雾之城预设档案（兰斯·沙利文 & 沈知微）结构完整且符合原书规则", () => {
  const comPresets = CHARACTER_DOSSIER_PRESETS.filter(
    (item) => item.system === "city_of_mist",
  );
  assert.equal(comPresets.length, 2);

  const sullivan = buildLanceSullivanDossierInput();
  assert.equal(sullivan.name, "兰斯·沙利文");
  assert.equal(sullivan.coreData.dossierSystem, "city_of_mist");
  const sullivanDossier = normalizeCityOfMistDossier(
    sullivan.coreData.cityOfMistDossier,
  );
  assert.equal(
    computeCityOfMistAwakening(sullivanDossier.themes).id,
    "touched",
  );
  assert.equal(sullivanDossier.themes[0]?.title, "幻想骑士");
  assert.ok(
    sullivanDossier.themes[3]?.powerTags.some(
      (tag) => tag.text === "一辆破旧的野马车" && tag.broad,
    ),
  );
  assert.equal(sullivanDossier.casePins.length, 3);

  const shen = buildShenZhiweiDossierInput();
  assert.equal(shen.name, "沈知微");
  const shenDossier = normalizeCityOfMistDossier(
    shen.coreData.cityOfMistDossier,
  );
  assert.equal(
    computeCityOfMistAwakening(shenDossier.themes).id,
    "borderliner",
  );
  assert.equal(shenDossier.casePins.length, 4);
  assert.ok(shenDossier.clues.length >= 1);
  assert.ok(shenDossier.statuses.length >= 2);

  const merged = mergeCityOfMistDossierIntoCoreData(
    { intro: "", dossierSystem: "city_of_mist" },
    "pc",
    shenDossier,
  );
  assert.ok(merged.cityOfMistDossier);
});
