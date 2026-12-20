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
  assert.match(css, /\.phys-desk-controls\s*\{[\s\S]*mix-blend-mode:\s*var\(--tray-blend\)/);
  assert.match(css, /\.phys-desk-btn\s*\{[\s\S]*background:\s*transparent;[\s\S]*backdrop-filter:\s*none;/);
  assert.match(
    css,
    /\.phys-dossier-paper\s*\{[\s\S]*background:\s*transparent;[\s\S]*background-image:\s*none;[\s\S]*box-shadow:\s*none;[\s\S]*mix-blend-mode:\s*var\(--tray-blend\)/,
  );
  assert.match(css, /\.phys-ledger-grid\s*\{[\s\S]*grid-template-columns:/);
});

test("归档盒证件页移除底部自动收录说明，且居中丝印菜单对称挤开周围卡片", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createServer } = await import("vite");
  const { computeAvoidanceOffsets } = await import("../src/domain/avoidance.ts");
  const server = await createServer({
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  try {
    const { PhysicalArchiveIdCards } = await server.ssrLoadModule(
      "/src/features/sheets/ui/PhysicalArchiveIdCards.tsx",
    );
    const { ArchiveIdCards } = await server.ssrLoadModule(
      "/src/features/sheets/ui/ArchiveIdCards.tsx",
    );
    const { SheetCreatePopover, SheetSettingsPopover } = await server.ssrLoadModule(
      "/src/features/sheets/ui/SheetDetailPanel.tsx",
    );
    const { TRAY_MENU_ZONES } = await server.ssrLoadModule("/src/ui/TrayOverlay.tsx");

    const sheets = [makeSheet({ id: "s1", name: "甲" }), makeSheet({ id: "s2", name: "乙" })];
    const physHtml = renderToStaticMarkup(
      createElement(PhysicalArchiveIdCards, {
        sheets,
        loading: false,
        error: "",
        onOpen() {},
      }),
    );
    assert.equal(physHtml.includes("证件自动收录"), false);
    assert.equal(physHtml.includes("可见范围与角色卡权限一致"), false);
    assert.equal(physHtml.includes("archive-id-bottom"), false);

    const plainHtml = renderToStaticMarkup(
      createElement(ArchiveIdCards, {
        sheets,
        loading: false,
        error: "",
        onOpen() {},
      }),
    );
    assert.equal(plainHtml.includes("证件自动收录"), false);
    assert.equal(plainHtml.includes("可见范围与角色卡权限一致"), false);

    const storeStub = {
      subscribe: () => () => {},
      getSnapshot: () => ({ ruleSystem: "generic", previewRole: null }),
      setRuleSystem: async () => {},
      setPreviewRole: async () => {},
      createSheet: async () => makeSheet(),
      selectSheet: () => {},
    };
    const createHtml = renderToStaticMarkup(
      createElement(SheetCreatePopover, {
        store: storeStub,
        surface: "tabletop",
        onCreated() {},
      }),
    );
    assert.match(createHtml, /tray-overlay-form/);
    assert.match(createHtml, /tray-chip/);
    assert.match(createHtml, /tray-primary-btn/);
    assert.match(createHtml, /aria-label="新建角色卡或档案"/);
    assert.match(createHtml, /aria-label="卡片类型"/);
    for (const label of [
      "通用",
      "CAIN 白卡",
      "CAIN 黑卡",
      "CoC 1920s",
      "CoC 现代",
      "D&amp;D 经典",
      "D&amp;D 黑金",
      "范海辛 · CAIN 白卡",
      "范海辛 · CAIN 黑卡",
      "忒修斯 · CAIN 白卡",
      "忒修斯 · CAIN 黑卡",
      "吉姆 · CAIN 白卡",
      "吉姆 · CAIN 黑卡",
      "拉克隆 · CAIN 白卡",
      "拉克隆 · CAIN 黑卡",
    ]) {
      assert.equal(createHtml.includes(label), true, `新建面板应包含卡片类型：${label}`);
    }

    const { PhysicalSheetDetailPanel } = await server.ssrLoadModule(
      "/src/features/sheets/ui/PhysicalSheetDetailPanel.tsx",
    );
    const detailHtml = renderToStaticMarkup(
      createElement(PhysicalSheetDetailPanel, {
        store: {
          ...storeStub,
          getSnapshot: () => ({
            ruleSystem: "generic",
            previewRole: null,
            conflictsBySheetId: {},
            coercionWarningsBySheetId: {},
          }),
        },
        sheet: makeSheet(),
        effectiveRole: "gm",
        userId: "u1",
        members: [],
        demo: true,
        readOnly: false,
        onRoll() {},
        onDeleted() {},
      }),
    );
    assert.equal(
      detailHtml.includes('aria-label="选择角色证件卡样"'),
      false,
      "详情编辑区不应再保留卡片类型切换器",
    );
    assert.equal(
      detailHtml.includes("phys-paperclip"),
      false,
      "丝印角色登记单不应保留旧回形针装饰",
    );
    assert.equal(
      detailHtml.includes("phys-sealed-tape"),
      false,
      "丝印角色登记单不应保留旧牛皮纸封条装饰",
    );
    assert.equal(
      detailHtml.includes("下载证件"),
      true,
      "GM 视图下证件详情应提供下载证件按钮",
    );

    const playerReadonlyHtml = renderToStaticMarkup(
      createElement(PhysicalSheetDetailPanel, {
        store: {
          ...storeStub,
          getSnapshot: () => ({
            ruleSystem: "generic",
            previewRole: null,
            conflictsBySheetId: {},
            coercionWarningsBySheetId: {},
          }),
        },
        sheet: makeSheet({ ownerUserId: "other-player", name: "拉克隆" }),
        effectiveRole: "player",
        userId: "u-pl",
        members: [],
        demo: false,
        readOnly: true,
        onRoll() {},
        onDeleted() {},
      }),
    );
    assert.equal(
      playerReadonlyHtml.includes("下载证件"),
      true,
      "PL 只读视图下证件详情也应提供下载证件按钮",
    );
    assert.equal(
      playerReadonlyHtml.includes("更换立绘"),
      false,
      "PL 只读视图不应显示更换立绘按钮",
    );

    const { SheetDetailPanel } = await server.ssrLoadModule(
      "/src/features/sheets/ui/SheetDetailPanel.tsx",
    );
    const terminalPlayerHtml = renderToStaticMarkup(
      createElement(SheetDetailPanel, {
        store: {
          ...storeStub,
          getSnapshot: () => ({
            ruleSystem: "generic",
            previewRole: null,
            conflictsBySheetId: {},
            coercionWarningsBySheetId: {},
          }),
        },
        sheet: makeSheet({ ownerUserId: "other-player", name: "拉克隆" }),
        effectiveRole: "player",
        userId: "u-pl",
        members: [],
        demo: false,
        readOnly: true,
        terminal: true,
        onRoll() {},
        onDeleted() {},
      }),
    );
    assert.equal(
      terminalPlayerHtml.includes("下载证件"),
      true,
      "终端模式下 PL 也应可下载证件",
    );

    const { buildIdCardDownloadFilename } = await server.ssrLoadModule(
      "/src/features/sheets/ui/exportIdCardImage.ts",
    );
    const { buildLakelongDemoSheets } = await server.ssrLoadModule(
      "/src/features/sheets/domain/characterPresets.ts",
    );
    const [lakelongClassic, lakelongObsidian] = buildLakelongDemoSheets("demo");
    assert.equal(
      buildIdCardDownloadFilename(lakelongClassic),
      "拉克隆-X-7777-CAIN白卡.png",
    );
    assert.equal(
      buildIdCardDownloadFilename(lakelongObsidian),
      "拉克隆-X-7777-CAIN黑卡.png",
    );
    assert.equal(
      buildIdCardDownloadFilename(
        makeSheet({ name: "艾拉/测:试", coreData: { xid: "X-0042" } }),
      ),
      "艾拉-测-试-X-0042-证件.png",
    );

    const { buildCoreDataForCardStyle, PC_CARD_STYLE_OPTIONS } =
      await server.ssrLoadModule("/src/features/sheets/domain/cardStyle.ts");
    assert.equal(PC_CARD_STYLE_OPTIONS.length, 7);
    assert.deepEqual(buildCoreDataForCardStyle("pc", "generic"), { intro: "" });
    assert.deepEqual(buildCoreDataForCardStyle("npc", "cain-obsidian"), {
      intro: "",
    });
    assert.equal(
      getIdCardIdentity(
        makeSheet({ coreData: buildCoreDataForCardStyle("pc", "cain-obsidian") }),
      ).cainCard?.variant,
      "obsidian",
    );
    assert.equal(
      getIdCardIdentity(
        makeSheet({ coreData: buildCoreDataForCardStyle("pc", "coc-modern") }),
      ).cocCard?.era,
      "modern",
    );
    assert.equal(
      getIdCardIdentity(
        makeSheet({ coreData: buildCoreDataForCardStyle("pc", "dnd-obsidian") }),
      ).dndCard?.variant,
      "obsidian",
    );

    const settingsHtml = renderToStaticMarkup(
      createElement(SheetSettingsPopover, {
        store: storeStub,
        effectiveRole: "gm",
        demo: true,
        readOnly: false,
        surface: "tabletop",
      }),
    );
    assert.match(settingsHtml, /tray-overlay-form/);
    assert.match(settingsHtml, /aria-label="角色卡设置"/);

    const { computeIdCardPartingOffsets } = await server.ssrLoadModule(
      "/src/features/sheets/domain/idCardParting.ts",
    );
    assert.equal(TRAY_MENU_ZONES.sheetCreate.left, -TRAY_MENU_ZONES.sheetCreate.right);
    assert.equal(TRAY_MENU_ZONES.sheetSettings.left, -TRAY_MENU_ZONES.sheetSettings.right);

    const demoGrid = [
      { id: "c1", x: -0.34, y: -0.16, halfW: 0.115, halfH: 0.115 },
      { id: "c2", x: -0.11, y: -0.16, halfW: 0.115, halfH: 0.115 },
      { id: "c3", x: 0.11, y: -0.16, halfW: 0.115, halfH: 0.115 },
      { id: "c4", x: 0.34, y: -0.16, halfW: 0.115, halfH: 0.115 },
      { id: "c5", x: -0.34, y: 0.16, halfW: 0.115, halfH: 0.115 },
      { id: "c6", x: 0.34, y: 0.16, halfW: 0.115, halfH: 0.115 },
    ];
    const zone = TRAY_MENU_ZONES.sheetCreate;
    const offsets = computeIdCardPartingOffsets(demoGrid, zone);
    assert.equal(offsets.size, 6);
    for (const card of demoGrid) {
      const off = offsets.get(card.id);
      assert.ok(off, `卡片 ${card.id} 应计算避让偏移`);
      const nx = card.x + off.dx;
      const ny = card.y + off.dy;
      const hw = card.halfW * off.scale;
      const hh = card.halfH * off.scale;
      const overlapsMenu =
        nx + hw > zone.left &&
        nx - hw < zone.right &&
        ny + hh > zone.top &&
        ny - hh < zone.bottom;
      assert.equal(overlapsMenu, false, `卡片 ${card.id} 不得遮挡居中丝印菜单`);
      assert.ok(ny - hh >= -0.35, `卡片 ${card.id} 不得上移遮挡顶部工具栏`);
      assert.ok(nx - hw >= -0.475, `卡片 ${card.id} 左缘不得嵌入台面外框 (left=${(nx - hw).toFixed(3)})`);
      assert.ok(nx + hw <= 0.475, `卡片 ${card.id} 右缘不得嵌入台面外框 (right=${(nx + hw).toFixed(3)})`);
      assert.ok(ny + hh <= 0.43, `卡片 ${card.id} 下缘不得嵌入台面外框 (bottom=${(ny + hh).toFixed(3)})`);
    }

    // Even wide cards on narrower viewports must scale down instead of embedding into the outer frame
    const wideGrid = [
      { id: "w1", x: -0.25, y: 0.0, halfW: 0.16, halfH: 0.15 },
      { id: "w2", x: 0.25, y: 0.0, halfW: 0.16, halfH: 0.15 },
    ];
    const wideOffsets = computeIdCardPartingOffsets(wideGrid, zone);
    for (const card of wideGrid) {
      const off = wideOffsets.get(card.id);
      assert.ok(off);
      const nx = card.x + off.dx;
      const hw = card.halfW * off.scale;
      assert.ok(nx - hw >= -0.475, `宽卡 ${card.id} 左缘不得嵌入台面外框`);
      assert.ok(nx + hw <= 0.475, `宽卡 ${card.id} 右缘不得嵌入台面外框`);
    }

    const manySheets = Array.from({ length: 12 }, (_, idx) => ({
      id: `sheet-${idx + 1}`,
      campaignId: "camp-pager",
      kind: idx === 0 ? "crew" : "pc",
      ownerUserId: null,
      visibility: "revealed",
      schemaVersion: 1,
      name: `角色${idx + 1}`,
      portraitPath: null,
      portraitUrl: null,
      coreData: { intro: "" },
      modules: {},
      version: 1,
      createdAt: `2026-12-19T08:${String(idx).padStart(2, "0")}:00.000Z`,
      updatedAt: `2026-12-19T08:${String(idx).padStart(2, "0")}:00.000Z`,
    }));
    const page2Html = renderToStaticMarkup(
      createElement(PhysicalArchiveIdCards, {
        sheets: manySheets,
        loading: false,
        error: "",
        focusSheetId: "sheet-12",
        onOpen: () => {},
      }),
    );
    assert.match(page2Html, /角色12/, "新建或刚返回的卡片应自动定位到所在页");
    assert.match(page2Html, /2 \/ 2/);
  } finally {
    await server.close();
  }
});
