import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  CAIN_AGENDA_MAX_LENGTH,
  CAIN_BLASPHEMIES,
  CAIN_CATEGORIES,
  CAIN_CATEGORY_TITLES,
  CAIN_LATIN_NAME_MAX_LENGTH,
  CAIN_OBSIDIAN_PLATES,
  CAIN_OBSIDIAN_SUBSTRATE_LAYOUT,
  DEFAULT_CAIN_ID_CARD,
  areCainIdCardDraftsEqual,
  extractSavedCainIdCard,
  getCainBlasphemy,
  getCainCategoryLevel,
  getCainCategoryTitle,
  getCainMarkBackgroundPosition,
  mergeCainIdCardIntoCoreData,
  normalizeCainIdCard,
  normalizeCainVariant,
  resolveCainIdCard,
} from "../src/features/sheets/domain/cainIdCard.ts";
import { getIdCardIdentity } from "../src/features/sheets/domain/idCard.ts";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../src/features/sheets/domain/physicalPreview.ts";
import {
  CAIN_CLASSIC_SPECIMEN_SPECS,
  CAIN_SPECIMEN_MANUAL_DURATION_MS,
  drawCainClassicSpecimenFrame,
  getCainClassicSpecimenSpec,
} from "../src/features/sheets/ui/cainClassicSpecimenEffects.ts";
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

function makeRecordingCanvas(width = 1680, height = 1200) {
  const calls = [];
  const fillStyles = new Set();
  const strokeStyles = new Set();
  const transforms = [];
  const translations = [];
  const drawImages = [];
  let currentFillStyle = "";
  let currentStrokeStyle = "";
  const ctx = {
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "butt",
    filter: "none",
    font: "",
    textAlign: "left",
    get fillStyle() {
      return currentFillStyle;
    },
    set fillStyle(value) {
      currentFillStyle = value;
      if (typeof value === "string") fillStyles.add(value);
    },
    get strokeStyle() {
      return currentStrokeStyle;
    },
    set strokeStyle(value) {
      currentStrokeStyle = value;
      if (typeof value === "string") strokeStyles.add(value);
    },
    setTransform(...args) {
      transforms.push(args);
    },
    clearRect() {},
    save() {},
    restore() {},
    translate(x, y) {
      translations.push([x, y]);
    },
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    rect() {},
    clip() {
      calls.push("clip");
    },
    ellipse() {
      calls.push("ellipse");
    },
    bezierCurveTo() {
      calls.push("bezierCurveTo");
    },
    quadraticCurveTo() {},
    fill() {
      calls.push("fill");
    },
    stroke() {
      calls.push("stroke");
    },
    fillRect() {
      calls.push("fillRect");
    },
    strokeRect() {
      calls.push("strokeRect");
    },
    fillText() {},
    drawImage(...args) {
      calls.push("drawImage");
      drawImages.push(args);
    },
    setLineDash() {},
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
  };
  return {
    calls,
    fillStyles,
    strokeStyles,
    transforms,
    translations,
    drawImages,
    canvas: {
      width,
      height,
      getContext(kind) {
        return kind === "2d" ? ctx : null;
      },
    },
  };
}

test("十六亵渎目录顺序、编号、译名、出处、说明与原印鉴 sprite 坐标精确一致", () => {
  const expected = [
    {
      index: 0,
      code: "01",
      roman: "I",
      id: "tension",
      zh: "张力",
      en: "TENSION",
      page: 54,
      spriteX: 118,
      spriteY: 148,
      ability: "投射强大的力场以阻挡、切斩或诱困。",
    },
    {
      index: 1,
      code: "02",
      roman: "II",
      id: "ardence",
      zh: "炽热",
      en: "ARDENCE",
      page: 56,
      spriteX: 269,
      spriteY: 148,
      ability: "将势能转化为狂暴的破坏力。",
    },
    {
      index: 2,
      code: "03",
      roman: "III",
      id: "flux",
      zh: "时流",
      en: "FLUX",
      page: 58,
      spriteX: 428,
      spriteY: 148,
      ability: "探索时间的涨落。",
    },
    {
      index: 3,
      code: "04",
      roman: "IV",
      id: "vector",
      zh: "矢量",
      en: "VECTOR",
      page: 60,
      spriteX: 118,
      spriteY: 379,
      ability: "为任何你触摸到的东西注入强烈的速度爆发。",
    },
    {
      index: 4,
      code: "05",
      roman: "V",
      id: "gate",
      zh: "门扉",
      en: "GATE",
      page: 62,
      spriteX: 268,
      spriteY: 379,
      ability: "像雕塑家塑造黏土一样操控空间。",
    },
    {
      index: 5,
      code: "06",
      roman: "VI",
      id: "smother",
      zh: "遏制",
      en: "SMOTHER",
      page: 64,
      spriteX: 429,
      spriteY: 379,
      ability: "抑制事物固有属性，如摩擦、声音或光线。",
    },
    {
      index: 6,
      code: "07",
      roman: "VII",
      id: "whisper",
      zh: "低语",
      en: "WHISPER",
      page: 66,
      spriteX: 121,
      spriteY: 613,
      ability: "你的影子与你对话。它通晓未来。",
    },
    {
      index: 7,
      code: "08",
      roman: "VIII",
      id: "edit",
      zh: "剪切",
      en: "EDIT",
      page: 68,
      spriteX: 269,
      spriteY: 613,
      ability: "从不同可能现实中抽离来改变自己、世界或他人。",
    },
    {
      index: 8,
      code: "09",
      roman: "IX",
      id: "bind",
      zh: "束缚",
      en: "BIND",
      page: 70,
      spriteX: 431,
      spriteY: 613,
      ability: "将弱小的罪孽束缚于你的意愿之下，并将它们作为仆人或武器使用。",
    },
    {
      index: 9,
      code: "10",
      roman: "X",
      id: "palace",
      zh: "心宫",
      en: "PALACE",
      page: 72,
      spriteX: 274,
      spriteY: 854,
      ability: "你内心之物是你可以访问的有形之地。",
    },
    {
      index: 10,
      code: "11",
      roman: "XI",
      id: "jaunt",
      zh: "远足",
      en: "JAUNT",
      page: 74,
      spriteX: 127,
      spriteY: 854,
      ability: "分离身体与灵魂，感知与肉体。",
    },
    {
      index: 11,
      code: "12",
      roman: "XII",
      id: "sympathy",
      zh: "共鸣",
      en: "SYMPATHY",
      page: 76,
      spriteX: 434,
      spriteY: 854,
      ability: "利用人类工具或物品的内在维系。",
    },
    {
      index: 12,
      code: "13",
      roman: "XIII",
      id: "tongue",
      zh: "言灵",
      en: "TONGUE",
      page: 32,
      spriteX: 118,
      spriteY: 148,
      ability:
        "以声音敕令现实。同场狩猎中反复施放强制升阶过载；第四次达到 CAT 7 必成但使用者即死。",
    },
    {
      index: 13,
      code: "14",
      roman: "XIV",
      id: "track",
      zh: "音轨",
      en: "TRACK",
      page: 34,
      spriteX: 269,
      spriteY: 379,
      ability:
        "随身听与磁带机诅咒物。每次狩猎前编排 6 首真实曲目作为磁带轨，切歌驱动异能。",
    },
    {
      index: 14,
      code: "15",
      roman: "XV",
      id: "wire",
      zh: "脉络",
      en: "WIRE",
      page: 36,
      spriteX: 431,
      spriteY: 613,
      ability:
        "灵能手机与电信号感知。将指尖或终端翻出接入线缆与电器，窃听并劫持电子脉络。",
    },
    {
      index: 15,
      code: "16",
      roman: "XVI",
      id: "mother",
      zh: "母体",
      en: "MOTHER",
      page: 38,
      spriteX: 274,
      spriteY: 854,
      ability:
        "罪孽溢出时可改获不降低上限的母体印记代替变异；一旦失控则被母体彻底吞噬。",
    },
  ];

  assert.equal(CAIN_BLASPHEMIES.length, 16);
  assert.deepEqual(
    CAIN_BLASPHEMIES.map((item) => ({
      index: item.index,
      code: item.code,
      roman: item.roman,
      id: item.id,
      zh: item.zh,
      en: item.en,
      page: item.page,
      spriteX: item.spriteX,
      spriteY: item.spriteY,
      ability: item.ability,
    })),
    expected,
  );
  assert.deepEqual(CAIN_CATEGORIES, ["I", "II", "III", "IV", "V", "VI", "VII"]);

  const tensionPos = getCainMarkBackgroundPosition(getCainBlasphemy("tension"));
  assert.equal(
    tensionPos,
    `${((118 - 68) / 383) * 100}% ${((148 - 106) / 812) * 100}%`,
  );

  const palace = getCainBlasphemy("palace");
  assert.equal(palace.roman, "X");
  assert.equal(palace.code, "10");
  assert.equal(palace.zh, "心宫");
  assert.equal(palace.page, 72);
  assert.equal(
    getCainMarkBackgroundPosition(palace),
    `${((274 - 68) / 383) * 100}% ${((854 - 106) / 812) * 100}%`,
  );

  const jaunt = getCainBlasphemy("jaunt");
  assert.equal(jaunt.roman, "XI");
  assert.equal(jaunt.code, "11");
  assert.equal(jaunt.zh, "远足");
  assert.equal(jaunt.page, 74);
  assert.equal(
    getCainMarkBackgroundPosition(jaunt),
    `${((127 - 68) / 383) * 100}% ${((854 - 106) / 812) * 100}%`,
  );

  const sympathyPos = getCainMarkBackgroundPosition(getCainBlasphemy("sympathy"));
  assert.equal(
    sympathyPos,
    `${((434 - 68) / 383) * 100}% ${((854 - 106) / 812) * 100}%`,
  );

  const gff3Specs = CAIN_BLASPHEMIES.slice(12);
  assert.deepEqual(
    gff3Specs.map((item) => [
      item.id,
      item.source,
      item.tier,
      item.obsidian.accent,
    ]),
    [
      ["tongue", "GFF3", 0, "#ef1f28"],
      ["track", "GFF3", 1, "#f59b14"],
      ["wire", "GFF3", 2, "#2780ff"],
      ["mother", "GFF3", 3, "#a642f5"],
    ],
  );
  assert.equal(CAIN_OBSIDIAN_PLATES.wire.darkRelief, true);
  assert.equal(CAIN_OBSIDIAN_PLATES.tongue.mirrorX, false);
  assert.deepEqual(
    gff3Specs.map(({ id, obsidian }) => [id, obsidian.h, obsidian.right]),
    [
      ["tongue", "76%", "0.5%"],
      ["track", "78%", "2%"],
      ["wire", "77%", "1.2%"],
      ["mother", "75%", "0.5%"],
    ],
  );

  assert.equal(getCainBlasphemy("unknown-id").id, DEFAULT_CAIN_ID_CARD.blasphemy);
});

test("CAIN 黑卡采用满版中文主基底、中文下方超长出血英文底纹，并含右上白色 CASTLE 与单色正三角 CAT 1-7 徽章", () => {
  const layout = CAIN_OBSIDIAN_SUBSTRATE_LAYOUT;
  assert.deepEqual(layout, {
    frameLeft: 36,
    frameRight: 964,
    frameTop: 36,
    frameBottom: 595,
    dividerX: 462,
    zhCenterX: 500,
    zhY: 480,
    zhFontSize: 540,
    zhLetterSpacing: -20,
    zhScaleY: 1.16,
    wordX: -24,
    wordY: 634,
    wordFontSize: 224,
  });
  assert.equal(layout.zhCenterX, 500);
  assert.ok(layout.wordX < 0 && layout.wordY > layout.frameBottom);
  assert.deepEqual(
    CAIN_CATEGORIES.map((category) => getCainCategoryLevel(category)),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.deepEqual(
    CAIN_CATEGORIES.map((category) => getCainCategoryTitle(category)),
    ["IMP", "GEIST", "REVENANT", "WRAITH", "DEMON", "GOD", "DEMON GOD"],
  );
  assert.equal(CAIN_CATEGORY_TITLES.VII, "DEMON GOD");

  const cardTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/CainExorcistIdCard.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(cardTsx, /CAIN_OBSIDIAN_SUBSTRATE_LAYOUT/);
  assert.match(cardTsx, /data-obs-substrate-zh="true"/);
  assert.match(cardTsx, /data-obs-substrate-en="true"/);
  assert.ok(
    cardTsx.indexOf('data-obs-substrate-en="true"') <
      cardTsx.indexOf('data-obs-substrate-zh="true"'),
    "英文超长基底应排布在满版中文主基底之下",
  );
  assert.match(cardTsx, /className="cain-obs-castle"/);
  assert.match(cardTsx, /className="cain-obs-cat-tri"/);
  assert.match(cardTsx, /className="cain-obs-cat-rank"/);
  assert.match(cardTsx, /className="cain-spiro-zh"/);
  assert.doesNotMatch(cardTsx, /cain-obs-micro-footer/);
  assert.doesNotMatch(cardTsx, /cain-obs-cat-meter/);
  assert.doesNotMatch(cardTsx, />AGND</);
  assert.doesNotMatch(
    cardTsx,
    /OBSIDIAN_ROMAN_SIZES|OBSIDIAN_ROMAN_X|romanIndex/,
  );

  const detailTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/PhysicalSheetDetailPanel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(detailTsx, /议程 AGND/);
  assert.match(detailTsx, /CAT 能级/);
});

test("旧档 palace/jaunt 英文 ID 保持原能力、原印鉴与原标本画法不互换", () => {
  const legacyPalaceSheet = makeSheet({
    coreData: {
      subtitle: "旧档驱魔人",
      intro: "持久化仍为 palace。",
      cainIdCard: {
        enabled: true,
        blasphemy: "palace",
        category: "IV",
        agenda: "Temperance",
        latinName: "LIN ZHEN",
      },
    },
  });
  const legacyJauntSheet = makeSheet({
    coreData: {
      subtitle: "旧档驱魔人",
      intro: "持久化仍为 jaunt。",
      cainIdCard: {
        enabled: true,
        blasphemy: "jaunt",
        category: "III",
        agenda: "Shadow",
        latinName: "SHEN QIU",
      },
    },
  });

  const palaceCard = getIdCardIdentity(legacyPalaceSheet).cainCard;
  const jauntCard = getIdCardIdentity(legacyJauntSheet).cainCard;
  assert.ok(palaceCard);
  assert.ok(jauntCard);
  assert.equal(palaceCard.variant, "classic");
  assert.equal(jauntCard.variant, "classic");

  assert.equal(palaceCard.blasphemy.id, "palace");
  assert.equal(palaceCard.blasphemy.roman, "X");
  assert.equal(palaceCard.blasphemy.code, "10");
  assert.equal(palaceCard.blasphemy.zh, "心宫");
  assert.equal(palaceCard.blasphemy.spriteX, 274);

  assert.equal(jauntCard.blasphemy.id, "jaunt");
  assert.equal(jauntCard.blasphemy.roman, "XI");
  assert.equal(jauntCard.blasphemy.code, "11");
  assert.equal(jauntCard.blasphemy.zh, "远足");
  assert.equal(jauntCard.blasphemy.spriteX, 127);

  const fakeImage = { width: 900, height: 1400 };
  const palaceSpecimen = makeRecordingCanvas(240, 412);
  drawCainClassicSpecimenFrame(palaceSpecimen.canvas, {
    blasphemyId: palaceCard.blasphemy.id,
    timeSec: 0.5,
    activity: 1,
    tiltX: 0.4,
    tiltY: -0.2,
    accent: palaceCard.blasphemy.accent,
    image: fakeImage,
    imageWidth: fakeImage.width,
    imageHeight: fakeImage.height,
  });
  const jauntSpecimen = makeRecordingCanvas(240, 412);
  drawCainClassicSpecimenFrame(jauntSpecimen.canvas, {
    blasphemyId: jauntCard.blasphemy.id,
    timeSec: 0.5,
    activity: 1,
    tiltX: 0.4,
    tiltY: -0.2,
    accent: jauntCard.blasphemy.accent,
    image: fakeImage,
    imageWidth: fakeImage.width,
    imageHeight: fakeImage.height,
  });
  assert.ok(palaceSpecimen.calls.length > 0 && jauntSpecimen.calls.length > 0);
  assert.notDeepEqual(palaceSpecimen.calls, jauntSpecimen.calls);
});

test("CAIN 黑卡变体归一化、旧档回落 classic、三态切换保留字段且草稿脏检测生效", () => {
  assert.equal(normalizeCainVariant(undefined), "classic");
  assert.equal(normalizeCainVariant("invalid"), "classic");
  assert.equal(normalizeCainVariant("classic"), "classic");
  assert.equal(normalizeCainVariant("obsidian"), "obsidian");
  assert.equal(normalizeCainVariant(" OBSIDIAN "), "obsidian");

  assert.equal(CAIN_OBSIDIAN_PLATES.whisper.mirrorX, true);
  assert.equal(CAIN_OBSIDIAN_PLATES.whisper.darkRelief, true);
  assert.equal(CAIN_OBSIDIAN_PLATES.sympathy.mirrorX, true);
  assert.equal(CAIN_OBSIDIAN_PLATES.sympathy.darkRelief, true);
  assert.equal(CAIN_OBSIDIAN_PLATES.jaunt.darkRelief, true);
  assert.equal(CAIN_OBSIDIAN_PLATES.jaunt.mirrorX, false);
  assert.equal(CAIN_OBSIDIAN_PLATES.ardence.h, "101.5%");
  assert.equal(CAIN_OBSIDIAN_PLATES.bind.right, "-1%");

  const legacyWhite = makeSheet({
    coreData: {
      subtitle: "外勤驱魔人",
      intro: "线上白卡旧档无 variant 字段。",
      cainIdCard: {
        enabled: true,
        blasphemy: "edit",
        category: "IV",
        agenda: "Shadow",
        latinName: "LIN ZHEN",
        futureFlag: "stay-intact",
      },
    },
  });

  const savedLegacy = extractSavedCoreFields(legacyWhite);
  assert.equal(savedLegacy.cainIdCard.variant, "classic");
  assert.equal(hasCoreDraftChanges(legacyWhite, savedLegacy), false);

  const obsidianDraft = {
    ...savedLegacy,
    cainIdCard: {
      ...savedLegacy.cainIdCard,
      enabled: true,
      variant: "obsidian",
    },
  };
  assert.equal(
    areCainIdCardDraftsEqual(savedLegacy.cainIdCard, obsidianDraft.cainIdCard),
    false,
  );
  assert.equal(hasCoreDraftChanges(legacyWhite, obsidianDraft), true);

  const previewObsidian = buildPhysicalPreviewSheet(legacyWhite, obsidianDraft);
  const previewCard = getIdCardIdentity(previewObsidian).cainCard;
  assert.ok(previewCard);
  assert.equal(previewCard.variant, "obsidian");
  assert.equal(previewCard.blasphemy.id, "edit");
  assert.equal(previewCard.category, "IV");
  assert.equal(previewCard.agenda, "Shadow");
  assert.equal(previewCard.latinName, "LIN ZHEN");

  const mergedObsidian = mergeCainIdCardIntoCoreData(
    legacyWhite.coreData,
    "pc",
    obsidianDraft.cainIdCard,
  );
  assert.equal(mergedObsidian.cainIdCard.variant, "obsidian");
  assert.equal(mergedObsidian.cainIdCard.futureFlag, "stay-intact");

  const mergedGeneric = mergeCainIdCardIntoCoreData(mergedObsidian, "pc", {
    ...obsidianDraft.cainIdCard,
    enabled: false,
  });
  assert.equal(mergedGeneric.cainIdCard.enabled, false);
  assert.equal(mergedGeneric.cainIdCard.variant, "obsidian");
  assert.equal(mergedGeneric.cainIdCard.category, "IV");
  assert.equal(mergedGeneric.cainIdCard.agenda, "Shadow");
  assert.equal(mergedGeneric.cainIdCard.latinName, "LIN ZHEN");
  assert.equal(mergedGeneric.cainIdCard.futureFlag, "stay-intact");

  const mergedBackClassic = mergeCainIdCardIntoCoreData(mergedGeneric, "pc", {
    ...obsidianDraft.cainIdCard,
    enabled: true,
    variant: "classic",
  });
  assert.equal(mergedBackClassic.cainIdCard.enabled, true);
  assert.equal(mergedBackClassic.cainIdCard.variant, "classic");
  assert.equal(mergedBackClassic.cainIdCard.blasphemy, "edit");
  assert.equal(mergedBackClassic.cainIdCard.category, "IV");
  assert.equal(mergedBackClassic.cainIdCard.agenda, "Shadow");
  assert.equal(mergedBackClassic.cainIdCard.latinName, "LIN ZHEN");
  assert.equal(mergedBackClassic.cainIdCard.futureFlag, "stay-intact");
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
      variant: "obsidian",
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
  assert.equal(card.cainCard.variant, "obsidian");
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

test("CAIN 白卡右侧 2.5D 标本视窗覆盖全部 16 种亵渎并在不同时间与倾斜角产出差异化绘制", () => {
  assert.equal(CAIN_SPECIMEN_MANUAL_DURATION_MS, 1800);
  assert.equal(Object.keys(CAIN_CLASSIC_SPECIMEN_SPECS).length, 16);

  const fakeImage = { width: 900, height: 1400 };

  for (const spec of CAIN_BLASPHEMIES) {
    const specimenSpec = getCainClassicSpecimenSpec(spec.id);
    assert.equal(specimenSpec.id, spec.id);
    assert.ok(specimenSpec.scale > 0.8 && specimenSpec.scale < 1.3);

    const idle = makeRecordingCanvas(240, 412);
    drawCainClassicSpecimenFrame(idle.canvas, {
      blasphemyId: spec.id,
      timeSec: 0,
      activity: 0,
      tiltX: 0,
      tiltY: 0,
      accent: spec.accent,
      image: fakeImage,
      imageWidth: fakeImage.width,
      imageHeight: fakeImage.height,
    });
    assert.ok(
      idle.calls.length > 0 && idle.drawImages.length > 0,
      `${spec.id} idle frame must render artwork`,
    );

    const leftTilt = makeRecordingCanvas(240, 412);
    drawCainClassicSpecimenFrame(leftTilt.canvas, {
      blasphemyId: spec.id,
      timeSec: 0.42,
      activity: 1,
      tiltX: -0.85,
      tiltY: -0.6,
      accent: spec.accent,
      image: fakeImage,
      imageWidth: fakeImage.width,
      imageHeight: fakeImage.height,
    });

    const rightTilt = makeRecordingCanvas(240, 412);
    drawCainClassicSpecimenFrame(rightTilt.canvas, {
      blasphemyId: spec.id,
      timeSec: 1.35,
      activity: 1,
      tiltX: 0.85,
      tiltY: 0.6,
      accent: spec.accent,
      image: fakeImage,
      imageWidth: fakeImage.width,
      imageHeight: fakeImage.height,
    });

    assert.ok(
      leftTilt.calls.length >= idle.calls.length,
      `${spec.id} active hover frame must draw full layered effects`,
    );
    assert.notDeepEqual(
      leftTilt.translations,
      rightTilt.translations,
      `${spec.id} must produce parallax translation differences between opposite tilts`,
    );

    const noImage = makeRecordingCanvas(240, 412);
    drawCainClassicSpecimenFrame(noImage.canvas, {
      blasphemyId: spec.id,
      timeSec: 0.8,
      activity: 0.7,
      tiltX: 0.25,
      tiltY: -0.2,
      accent: spec.accent,
      image: null,
      imageWidth: 900,
      imageHeight: 1400,
    });
    assert.ok(
      noImage.calls.length > 0,
      `${spec.id} must safely draw fallback chamber even before image loads`,
    );
  }
});

test("已彻底移除冲出卡面的立绘爆发特效与旧提示文案，且仅白卡保留手动点击演示", () => {
  assert.equal(
    existsSync(
      new URL("../src/features/sheets/ui/cainBurstEffects.ts", import.meta.url),
    ),
    false,
  );

  const cardTsx = readFileSync(
    new URL("../src/features/sheets/ui/CainExorcistIdCard.tsx", import.meta.url),
    "utf8",
  );
  const cardCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  const detailTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/PhysicalSheetDetailPanel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const physicalCss = readFileSync(
    new URL("../src/features/sheets/ui/physicalSheets.css", import.meta.url),
    "utf8",
  );
  const wrapperTsx = readFileSync(
    new URL("../src/features/sheets/ui/PhysicalPvcIdCard.tsx", import.meta.url),
    "utf8",
  );

  assert.equal(cardTsx.includes("cainBurstEffects"), false);
  assert.equal(cardTsx.includes("cain-burst-canvas"), false);
  assert.equal(cardTsx.includes("data-cain-bursting"), false);

  assert.equal(cardCss.includes("cain-burst-canvas"), false);
  assert.equal(cardCss.includes("data-cain-bursting"), false);
  assert.equal(cardCss.includes("phys-cain-trigger-hint"), false);
  assert.equal(
    cardCss.includes('.phys-card-stage:has([data-cain-variant="obsidian"])'),
    false,
  );

  assert.equal(detailTsx.includes("phys-cain-trigger-hint"), false);
  assert.equal(physicalCss.includes("phys-cain-trigger-hint"), false);
  assert.match(wrapperTsx, /card\.cainCard\?\.variant\s*===\s*"classic"/);
});

test("CAIN 16 亵渎缩略图独立轻量化、白卡未就绪不遮挡底图，且 vercel.json 放行 portraits 静态目录", () => {
  const thumbDir = new URL(
    "../src/features/sheets/assets/cain-obsidian/thumb/",
    import.meta.url,
  );
  const artDir = new URL(
    "../src/features/sheets/assets/cain-obsidian/art/",
    import.meta.url,
  );
  let thumbTotal = 0;
  for (const spec of CAIN_BLASPHEMIES) {
    const fileName = `${spec.code}-${spec.id}.webp`;
    const thumbPath = new URL(fileName, thumbDir);
    const artPath = new URL(fileName, artDir);
    assert.equal(existsSync(thumbPath), true, `缺少缩略图：${fileName}`);
    const thumbBytes = readFileSync(thumbPath).length;
    const artBytes = readFileSync(artPath).length;
    thumbTotal += thumbBytes;
    assert.ok(
      thumbBytes <= 10 * 1024,
      `${fileName} 缩略图应 <= 10KB，当前 ${thumbBytes}B`,
    );
    assert.ok(
      artBytes <= 160 * 1024,
      `${fileName} 卡片原画应 <= 160KB，当前 ${artBytes}B`,
    );
  }
  assert.ok(
    thumbTotal <= 100 * 1024,
    `16 张缩略图总计应 <= 100KB，当前 ${thumbTotal}B`,
  );

  const detailTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/PhysicalSheetDetailPanel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(detailTsx, /CAIN_OBSIDIAN_ASSETS\[item\.id\]\.thumb/);
  assert.equal(
    detailTsx.includes("CAIN_OBSIDIAN_ASSETS[item.id].art"),
    false,
    "16 宫格选择器不应再加载全尺寸原图",
  );

  const cardCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  assert.match(
    cardCss,
    /\.cain-specimen-viewport\[data-canvas-ready="true"\]\s+\.cain-specimen-canvas\s*\{\s*opacity:\s*1;/,
  );

  const vercel = JSON.parse(
    readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  const rewriteSource = vercel.rewrites?.[0]?.source ?? "";
  assert.match(rewriteSource, /portraits\//);
});

test("切换主显亵渎时不污染解码缓存、不沿用旧图并预加载全套原画，且黑白卡中文具备边框轮廓", () => {
  const viewportTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/CainClassicSpecimenViewport.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(viewportTsx, /key=\{artUrl\}/);
  assert.match(viewportTsx, /clearRect\(0,\s*0,\s*canvas\.width,\s*canvas\.height\)/);
  assert.doesNotMatch(viewportTsx, /registerDecodedSheetImage/);

  const preloadTs = readFileSync(
    new URL("../src/features/sheets/ui/cainAssetPreload.ts", import.meta.url),
    "utf8",
  );
  assert.match(preloadTs, /if \(image\.isConnected\) return;/);
  assert.match(preloadTs, /export function preloadAllCainBlasphemyArt/);

  const detailTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/PhysicalSheetDetailPanel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(detailTsx, /preloadAllCainBlasphemyArt/);
  assert.match(detailTsx, /preloadCainBlasphemyArt/);

  const cardTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/CainExorcistIdCard.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(cardTsx, /key=\{obsidianAssets\.art\}/);
  assert.match(cardTsx, /stroke="#d4deee"[\s\S]*vectorEffect="non-scaling-stroke"/);
  assert.match(cardTsx, /className="cain-obs-substrate-en-fill"/);
  assert.doesNotMatch(cardTsx, /cain-obs-photo-ticks/);
  assert.doesNotMatch(cardTsx, /cain-photo-glare/);

  const cardCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  assert.match(cardCss, /\.cain-spiro-zh\s*\{[\s\S]*vector-effect:\s*non-scaling-stroke;/);
  assert.match(cardCss, /\.cain-obs-substrate-en-fill[\s\S]*color-mix/);
  assert.match(
    cardCss,
    /\.cain-photo\s*\{[\s\S]*border:\s*0\.16cqw solid[\s\S]*background:\s*transparent;/,
  );
  assert.match(
    cardCss,
    /\.cain-obs-photo\s*\{[\s\S]*background:\s*transparent;[\s\S]*border:\s*0\.14cqw solid/,
  );
  assert.match(
    cardCss,
    /\[data-classic-substrate-zh="true"\][\s\S]*\[data-obs-substrate-zh="true"\]\s*\{[\s\S]*opacity:\s*0;/,
  );
  assert.match(
    cardCss,
    /\.cain-id-shell:hover[\s\S]*\[data-obs-substrate-zh="true"\][\s\S]*opacity:\s*1;/,
  );
  assert.match(cardTsx, /className="cain-obs-blsph-vertical"/);
  assert.match(
    cardTsx,
    /data-obs-blsph-vertical="true"[\s\S]*Array\.from\(blasphemy\.zh\)/,
  );
  assert.match(
    cardCss,
    /@font-face\s*\{[\s\S]*font-family:\s*"CAIN Blasphemy Serif";[\s\S]*NotoSerifSC-Black-Blasphemy\.woff2/,
  );
  assert.match(
    cardCss,
    /\.cain-obs-blsph-vertical\s*\{[\s\S]*top:\s*15\.05%;[\s\S]*height:\s*34\.8%;[\s\S]*flex-direction:\s*column;[\s\S]*justify-content:\s*space-between;[\s\S]*var\(--cain-obs-blsph-font\)[\s\S]*scaleX\(0\.84\)/,
  );
});

test("白卡右上角改用正三角 CAT 能级徽章，且黑白卡立绘槽位与占位均透明无底框以适配人物切片", () => {
  const cardTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/CainExorcistIdCard.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(cardTsx, /className="cain-cat-badge"/);
  assert.match(cardTsx, /className="cain-cat-tri"/);
  assert.match(cardTsx, /className="cain-cat-rank"/);
  assert.doesNotMatch(cardTsx, /className="cain-cat"/);

  const cardCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  assert.match(cardCss, /\.cain-cat-badge\s*\{/);
  assert.match(cardCss, /\.cain-cat-tri\s*\{/);
  assert.match(cardCss, /\.cain-cat-rank\s*\{/);
  assert.doesNotMatch(cardCss, /\.cain-cat\s*\{/);
  assert.match(
    cardCss,
    /\.cain-photo-img\s*\{[\s\S]*object-fit:\s*contain;[\s\S]*object-position:\s*center bottom;/,
  );
  assert.match(
    cardCss,
    /\.cain-obs-photo-img\s*\{[\s\S]*object-fit:\s*contain;[\s\S]*object-position:\s*center bottom;/,
  );
  assert.match(
    cardCss,
    /\.cain-photo-fallback\s*\{[\s\S]*background:\s*transparent;/,
  );
  assert.match(
    cardCss,
    /\.cain-obs-photo-fallback\s*\{[\s\S]*background:\s*transparent;/,
  );
});

test("黑白卡均含波浪扭索底纹并叠置于背景大字之上，且范海辛内置立绘已切换透明 WebP 切片", () => {
  const cardTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/CainExorcistIdCard.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const obsZhIdx = cardTsx.indexOf('data-obs-substrate-zh="true"');
  const obsGuillocheIdx = cardTsx.indexOf('data-obs-guilloche="true"');
  assert.ok(obsZhIdx > 0 && obsGuillocheIdx > obsZhIdx);

  const classicZhIdx = cardTsx.indexOf('data-classic-substrate-zh="true"');
  const classicGuillocheIdx = cardTsx.indexOf('data-classic-guilloche="true"');
  assert.ok(classicZhIdx > 0 && classicGuillocheIdx > classicZhIdx);

  const webpPath = new URL("../public/portraits/van-helsing.webp", import.meta.url);
  assert.ok(existsSync(webpPath));
});

test("白卡具备字内凹版斜排线与边角刻度，黑卡具备双轴拉丝斜刻、灵能星环测绘与 XID 专属波形", () => {
  const cardTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/CainExorcistIdCard.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(cardTsx, /id=\{classicHatchId\}/);
  assert.match(cardTsx, /id=\{obsZhHatchId\}/);
  assert.match(cardTsx, /id=\{obsEnHatchId\}/);
  assert.match(cardTsx, /data-classic-reticle="true"/);
  assert.match(cardTsx, /data-obs-reticle="true"/);
  assert.match(cardTsx, /data-obs-waveform="true"/);
  assert.match(cardTsx, /buildCainObsidianFieldData/);

  const cardCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  assert.match(cardCss, /\.cain-spiro-hatch-primary\s*\{/);
  assert.match(cardCss, /\.cain-obs-en-hatch-line\s*\{/);
  assert.match(cardCss, /filter:\s*brightness\(1\.04\)/);
});

test("所有实体证件卡壳层与悬浮热区显式重置 text-shadow，避免编辑页继承托盘黑影染黑底字", () => {
  const cainCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  const trpgCss = readFileSync(
    new URL("../src/features/sheets/ui/trpgIdCards.css", import.meta.url),
    "utf8",
  );
  const physCss = readFileSync(
    new URL("../src/features/sheets/ui/physicalSheets.css", import.meta.url),
    "utf8",
  );
  assert.match(cainCss, /\.cain-id-shell\s*\{[^}]*text-shadow:\s*none;/);
  assert.match(trpgCss, /\.trpg-id-shell\s*\{[^}]*text-shadow:\s*none;/);
  assert.match(physCss, /\.phys-id-hitbox\s*\{[^}]*text-shadow:\s*none;/);
});

test("物理与终端证件编辑页均提供 CAT I-VII 能级按钮组，支持黑白卡一键调整与持久化", () => {
  const physDetailTsx = readFileSync(
    new URL(
      "../src/features/sheets/ui/PhysicalSheetDetailPanel.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const detailTsx = readFileSync(
    new URL("../src/features/sheets/ui/SheetDetailPanel.tsx", import.meta.url),
    "utf8",
  );
  const cainCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );

  assert.match(physDetailTsx, /role="group"\s*\n\s*aria-label="CAT 能级"/);
  assert.match(physDetailTsx, /className=\{`phys-cain-cat-btn/);
  assert.match(detailTsx, /role="group"\s*\n\s*aria-label="CAT 能级"/);
  assert.match(detailTsx, /mergeCainIdCardIntoCoreData/);
  assert.match(cainCss, /\.phys-cain-cat-grid\s*\{[^}]*repeat\(7,/);
  assert.match(cainCss, /\.phys-cain-cat-btn\s*\{/);
});

test("CAIN 黑卡能级徽章下移至中下方空位并放大，保持原有黑白配色", () => {
  const cardCss = readFileSync(
    new URL("../src/features/sheets/ui/cainIdCard.css", import.meta.url),
    "utf8",
  );
  const cardTsx = readFileSync(
    new URL("../src/features/sheets/ui/CainExorcistIdCard.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    cardCss,
    /\.cain-obs-cat-badge\s*\{[^}]*position:\s*absolute;[^}]*left:\s*54\.4%;[^}]*bottom:\s*6\.2%;/s,
  );
  assert.match(
    cardCss,
    /\.cain-obs-cat-tri\s*\{[^}]*width:\s*12\.6cqw;[^}]*height:\s*11\.05cqw;/s,
  );
  assert.match(
    cardCss,
    /\.cain-obs-top-right\s*\{[^}]*justify-content:\s*flex-end;/s,
  );
  assert.match(cardTsx, /fill="rgba\(10, 12, 17, 0\.86\)"\s*\n\s*stroke="#ffffff"/);
});
