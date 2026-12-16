import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getIdCardIdentity } from "../src/features/sheets/domain/idCard.ts";
import {
  buildPhysicalPreviewSheet,
  extractSavedCoreFields,
  hasCoreDraftChanges,
} from "../src/features/sheets/domain/physicalPreview.ts";

function makeSheet(overrides = {}) {
  return {
    id: "sheet-phys-001",
    roomId: "room-1",
    kind: "pc",
    name: "陈探员",
    ownerUserId: "u1",
    visibility: "revealed",
    schemaVersion: 1,
    version: 3,
    portraitPath: null,
    portraitUrl: "public-portrait.png",
    coreData: {
      subtitle: "外勤调查员",
      intro: "熟悉港城档案库。",
    },
    modules: {
      generic_attributes: {
        items: {
          observe: { id: "observe", name: "观察", value: 3, max: 5, sortOrder: 0, v: 1 },
        },
      },
    },
    secretOverlay: {
      secretPortraitPath: null,
      secretPortraitUrl: "secret-portrait.png",
      secretCore: {
        name: "黑鸦本体",
        subtitle: "潜伏源体",
        intro: "只在地下档案出现的名字。",
        threatTag: "高危",
        gmNotes: "绝密：惧怕盐与钟声。",
      },
      secretModules: {
        generic_attributes: {
          items: {
            menace: { id: "menace", name: "威压", value: 6, sortOrder: 0, v: 1 },
          },
        },
      },
      updatedAt: "2026-12-16T00:00:00.000Z",
    },
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    ...overrides,
  };
}

test("物理预览仅在本机副本合成公开草稿，不改原对象且不泄露 GM 机密备注", () => {
  const original = makeSheet();
  const snapshotBefore = JSON.stringify(original);
  const draft = {
    name: "陈探员（草稿）",
    subtitle: "现场记录员",
    threatTag: "",
    intro: "刚调入港口分部。",
  };

  assert.equal(hasCoreDraftChanges(original, extractSavedCoreFields(original)), false);
  assert.equal(hasCoreDraftChanges(original, draft), true);

  const preview = buildPhysicalPreviewSheet(original, draft);
  const card = getIdCardIdentity(preview);

  assert.equal(card.name, "陈探员（草稿）");
  assert.equal(card.subtitle, "现场记录员");
  assert.equal(card.intro, "刚调入港口分部。");
  assert.equal(card.portraitUrl, "public-portrait.png");
  assert.equal(card.privateCard, false);
  assert.equal(JSON.stringify(card).includes("绝密"), false);
  assert.equal(JSON.stringify(card).includes("黑鸦"), false);
  assert.equal(JSON.stringify(original), snapshotBefore);
});

test("GM 私密风险档案实时预览更新私密卡面与威胁标签，不写入公开字段也不泄露 gmNotes", () => {
  const original = makeSheet({
    kind: "danger",
    visibility: "gm_only",
    name: "未公开代号",
  });
  const saved = extractSavedCoreFields(original);
  assert.equal(saved.name, "黑鸦本体");
  assert.equal(saved.threatTag, "高危");

  const preview = buildPhysicalPreviewSheet(original, {
    ...saved,
    name: "钟楼寄生体",
    threatTag: "极危 / 仪式体",
    intro: "在雾夜敲钟时现形。",
  });
  const card = getIdCardIdentity(preview);

  assert.equal(card.privateCard, true);
  assert.equal(card.code, "RISK");
  assert.equal(card.name, "钟楼寄生体");
  assert.equal(card.threatTag, "极危 / 仪式体");
  assert.equal(card.intro, "在雾夜敲钟时现形。");
  assert.equal(preview.name, "未公开代号");
  assert.equal(JSON.stringify(card).includes("盐与钟声"), false);
});

test("空白草稿名保留原名兜底，避免卡面标题闪烁消失", () => {
  const original = makeSheet({ kind: "crew", name: "雾港调查组" });
  const preview = buildPhysicalPreviewSheet(original, {
    name: "   ",
    subtitle: "共管档案",
    threatTag: "",
    intro: "团队共用据点记录。",
  });
  assert.equal(getIdCardIdentity(preview).name, "雾港调查组");
  assert.equal(getIdCardIdentity(preview).code, "TEAM");
});

test("physicalSheets.css 严格限定非终端模式并消费 cain_hunt 物理配色钩子", () => {
  const css = readFileSync(
    new URL("../src/features/sheets/ui/physicalSheets.css", import.meta.url),
    "utf8",
  );
  assert.match(css, /:root:not\(\[data-terminal-mode\]\)/);
  assert.match(css, /:root:not\(\[data-terminal-mode\]\)\[data-tray-variant="cain_hunt"\]/);
  assert.equal(css.includes(':root[data-terminal-mode]'), false);
});
