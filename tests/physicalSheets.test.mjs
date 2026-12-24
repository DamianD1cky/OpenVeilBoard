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
    const { buildCoreDataForCardStyle, PC_CARD_STYLE_OPTIONS } =
      await server.ssrLoadModule("/src/features/sheets/domain/cardStyle.ts");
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
    assert.equal(
      detailHtml.includes("phys-card-inspect-stage"),
      true,
      "真实模式证件默认页应为纯 360° 3D 证件端详舞台",
    );
    assert.equal(
      detailHtml.includes("id3d-viewport") && detailHtml.includes("id3d-face--back"),
      true,
      "真实模式证件默认页应渲染双面 3D 可旋转证件舞台",
    );
    assert.equal(
      detailHtml.includes("翻至背面") &&
        detailHtml.includes("归位") &&
        detailHtml.includes("编辑卡面"),
      true,
      "3D 端详控制条应包含翻面、归位、下载与编辑卡面按钮",
    );
    assert.equal(
      detailHtml.includes("phys-hero-title") ||
        detailHtml.includes("phys-card-edit-stage"),
      false,
      "证件默认查看页不应展示侧边大标题、简介框或编辑表单",
    );
    assert.equal(
      detailHtml.includes("扫描调档") ||
        detailHtml.includes('data-card-scan-zone="true"'),
      false,
      "扫描调档入口已迁移至主台面独立「档案」入口，不应出现在证件查看页",
    );
    assert.equal(
      detailHtml.includes("属性与掷骰") || detailHtml.includes("GM 机密备注"),
      false,
      "证件查看页不应直接堆叠属性与掷骰或 GM 机密备注",
    );

    const cardEditHtml = renderToStaticMarkup(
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
        sheet: makeSheet({
          name: "范海辛",
          coreData: buildCoreDataForCardStyle("pc", "cain-obsidian"),
        }),
        effectiveRole: "gm",
        userId: "u1",
        members: [],
        demo: true,
        readOnly: false,
        initialEditMode: true,
        onRoll() {},
        onDeleted() {},
      }),
    );
    assert.equal(
      cardEditHtml.includes("phys-card-edit-stage") &&
        cardEditHtml.includes("更换立绘") &&
        cardEditHtml.includes("CAT 能级"),
      true,
      "黑卡卡面编辑页应提供立绘、姓名、身份与卡面印刷元素编辑",
    );
    assert.equal(
      cardEditHtml.includes("卡背备注"),
      false,
      "黑卡背面为满版专属原画，卡面编辑页不应展示无效的卡背备注输入框",
    );
    assert.equal(
      cardEditHtml.includes("属性与掷骰") ||
        cardEditHtml.includes("GM 机密备注") ||
        cardEditHtml.includes("扫描调档"),
      false,
      "卡面编辑页不应混入属性与掷骰、GM 机密备注或扫描调档",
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
      playerReadonlyHtml.includes("编辑卡面") ||
        playerReadonlyHtml.includes("更换立绘"),
      false,
      "PL 只读视图不应显示编辑卡面或更换立绘按钮",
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
    const { projectIssuedCardSheet, resolveIssuedCards } =
      await server.ssrLoadModule("/src/features/sheets/domain/dossier.ts");
    const [lakelongDossier] = buildLakelongDemoSheets("demo");
    const [lakelongClassicCard, lakelongObsidianCard] =
      resolveIssuedCards(lakelongDossier);
    const lakelongClassic = projectIssuedCardSheet(
      lakelongDossier,
      lakelongClassicCard,
    );
    const lakelongObsidian = projectIssuedCardSheet(
      lakelongDossier,
      lakelongObsidianCard,
    );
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

    const {
      ID_CARD_3D_MAX_PITCH,
      clampPitch,
      normalizeYawDeg,
      isCardShowingBack,
      nearestFrontYaw,
      nearestBackYaw,
      computeFlipTargetYaw,
      computeCard3dOpticalState,
      computeObsidianUvSealVisibility,
      computeEyeGazeVector,
    } = await server.ssrLoadModule(
      "/src/features/sheets/ui/idCard3dPhysics.ts",
    );
    assert.equal(clampPitch(120), ID_CARD_3D_MAX_PITCH);
    assert.equal(clampPitch(-120), -ID_CARD_3D_MAX_PITCH);
    assert.equal(clampPitch(Number.NaN), 0);
    assert.equal(normalizeYawDeg(540), 180);
    assert.equal(normalizeYawDeg(-270), 90);
    assert.equal(isCardShowingBack(0), false);
    assert.equal(isCardShowingBack(89), false);
    assert.equal(isCardShowingBack(91), true);
    assert.equal(isCardShowingBack(180), true);
    assert.equal(isCardShowingBack(-140), true);
    assert.equal(nearestFrontYaw(350), 360);
    assert.equal(nearestBackYaw(10), 180);
    assert.equal(computeFlipTargetYaw(15), 180);
    assert.equal(computeFlipTargetYaw(195), 360);
    const frontOptics = computeCard3dOpticalState(10, 30);
    const backOptics = computeCard3dOpticalState(10, 150);
    const edgeOptics = computeCard3dOpticalState(0, 90);
    assert.equal(frontOptics.showingBack, false);
    assert.equal(backOptics.showingBack, true);
    assert.ok(edgeOptics.edgeFactor <= 0.15, "垂直侧视时边缘缩放系数应贴近下限");

    const flatUv = computeObsidianUvSealVisibility(0, 0);
    const tiltedUv = computeObsidianUvSealVisibility(0.52, -0.22);
    assert.equal(flatUv.opacity, 0, "正视平放时隐形 UV 水印应完全不可见");
    assert.ok(tiltedUv.opacity >= 0.7, "倾斜至特定防伪角度时隐形 UV 水印应明显浮现");
    assert.equal(computeCard3dOpticalState(0, 180).uvSealOpacity, 0);
    assert.ok(computeCard3dOpticalState(14, 152).uvSealOpacity > 0.65);

    const centerGaze = computeEyeGazeVector(0, 0);
    const rightDownGaze = computeEyeGazeVector(360, 220);
    const leftUpGaze = computeEyeGazeVector(-400, -320);
    assert.deepEqual(centerGaze, { gx: 0, gy: 0 });
    assert.ok(rightDownGaze.gx > 0.5 && rightDownGaze.gy > 0.3);
    assert.ok(leftUpGaze.gx < -0.5 && leftUpGaze.gy < -0.3);
    assert.ok(
      Math.hypot(leftUpGaze.gx, leftUpGaze.gy) <= 1.0001,
      "视线向量应收敛于眼眶单位圆内",
    );

    const { PhysicalIdCardBack, resolveCardBackTheme } =
      await server.ssrLoadModule(
        "/src/features/sheets/ui/PhysicalIdCardBack.tsx",
      );
    const obsidianBackSheet = makeSheet({
      name: "测试卡-cain-obsidian",
      coreData: {
        ...buildCoreDataForCardStyle("pc", "cain-obsidian"),
        intro: "公开档案摘要文本",
      },
      secret: {
        gmNotes: "绝密GM黑幕不可印在卡背",
        secretOverlay: {},
        version: 1,
        updatedAt: "2026-12-22T00:00:00.000Z",
      },
    });
    assert.equal(resolveCardBackTheme(obsidianBackSheet), "cain-obsidian");
    const obsidianBackHtml = renderToStaticMarkup(
      createElement(PhysicalIdCardBack, { sheet: obsidianBackSheet }),
    );
    assert.equal(
      obsidianBackHtml.includes("phys-id-back--cain-obsidian") &&
        obsidianBackHtml.includes("phys-id-back--artwork") &&
        obsidianBackHtml.includes("phys-id-back-art-img") &&
        obsidianBackHtml.includes("phys-id-back-eye-aperture") &&
        obsidianBackHtml.includes("phys-id-back-iris-outer") &&
        obsidianBackHtml.includes("phys-id-back-iris-inner") &&
        obsidianBackHtml.includes("phys-id-back-pupil-core") &&
        obsidianBackHtml.includes("phys-id-back-cornea-glint") &&
        obsidianBackHtml.includes("phys-id-back-cornea-sheen") &&
        obsidianBackHtml.includes("phys-id-back-eyeball-img") &&
        obsidianBackHtml.includes("phys-id-back-tendrils-fg") &&
        obsidianBackHtml.includes("phys-id-back-tendril-fx") &&
        obsidianBackHtml.includes("phys-id-back-uv-seal") &&
        obsidianBackHtml.includes("phys-id-back-iris-holo") &&
        obsidianBackHtml.includes("phys-id-back-flare-fx") &&
        obsidianBackHtml.includes("phys-id-back-star-core") &&
        obsidianBackHtml.includes('data-card-back-fx="obsidian-eye"') &&
        obsidianBackHtml.includes('data-card-back-art="cain-obsidian"'),
      true,
      "CAIN 黑卡背面应渲染四层球面眼球、角膜高光、前景触须、隐形 UV 水印与星芒动效层",
    );
    assert.equal(
      obsidianBackHtml.includes("绝密GM黑幕不可印在卡背"),
      false,
      "CAIN 黑卡背面不得泄露 GM 机密备注",
    );
    const classicBackSheet = makeSheet({
      id: "sheet-cain-classic-back",
      name: "范海辛",
      coreData: buildCoreDataForCardStyle("pc", "cain-classic"),
      secretOverlay: { gmNotes: "绝密GM黑幕不可印在白卡背" },
    });
    const classicBackHtml = renderToStaticMarkup(
      createElement(PhysicalIdCardBack, { sheet: classicBackSheet }),
    );
    assert.equal(
      classicBackHtml.includes('data-card-back-theme="cain-classic"') &&
        classicBackHtml.includes('data-card-back-art="cain-classic-cicada"') &&
        classicBackHtml.includes('data-card-back-fx="classic-cicada"') &&
        classicBackHtml.includes("phys-id-back--specimen") &&
        classicBackHtml.includes("phys-id-back-specimen-guilloche") &&
        classicBackHtml.includes("phys-id-back-classic-uv-seal") &&
        classicBackHtml.includes("phys-id-back-cicada-ink") &&
        classicBackHtml.includes("phys-id-back-cicada-wings-fx") &&
        classicBackHtml.includes("phys-id-back-cicada-eyes") &&
        classicBackHtml.includes("phys-id-back-dept-crests") &&
        classicBackHtml.includes("phys-id-back-red-seal") &&
        classicBackHtml.includes("<span>CAIN</span>") &&
        classicBackHtml.includes("XID //") &&
        !classicBackHtml.includes("IF CURSED CALL 994"),
      true,
      "CAIN 白卡背面应以克制极简构图渲染铜版展翅蝉标本、蝉翼珠光、洋红双复眼、隐形几何 CAIN UV 水印、三部门徽记与完整朱红木刻圆印",
    );
    assert.equal(
      classicBackHtml.includes("绝密GM黑幕不可印在白卡背"),
      false,
      "CAIN 白卡背面不得泄露 GM 机密备注",
    );

    const backCases = [
      ["coc-1920s", "coc-1920s", "ARKHAM"],
      ["coc-modern", "coc-modern", "FEDERAL BUREAU"],
      ["dnd-classic", "dnd-classic", "ADVENTURERS"],
      ["dnd-obsidian", "dnd-obsidian", "ADVENTURERS"],
      ["generic", "generic", "VEILBOARD"],
    ];
    for (const [styleKey, expectedTheme, expectedHeader] of backCases) {
      const backSheet = makeSheet({
        name: `测试卡-${styleKey}`,
        coreData: {
          ...buildCoreDataForCardStyle("pc", styleKey),
          intro: "公开档案摘要文本",
        },
        secret: {
          gmNotes: "绝密GM黑幕不可印在卡背",
          secretOverlay: {},
          version: 1,
          updatedAt: "2026-12-22T00:00:00.000Z",
        },
      });
      assert.equal(resolveCardBackTheme(backSheet), expectedTheme);
      const backHtml = renderToStaticMarkup(
        createElement(PhysicalIdCardBack, { sheet: backSheet }),
      );
      assert.equal(
        backHtml.includes(`phys-id-back--${expectedTheme}`),
        true,
        `卡背应匹配主题类 phys-id-back--${expectedTheme}`,
      );
      assert.equal(backHtml.includes(expectedHeader), true);
      assert.equal(backHtml.includes("公开档案摘要文本"), true);
      assert.equal(
        backHtml.includes("绝密GM黑幕不可印在卡背"),
        false,
        `卡背 ${expectedTheme} 不得泄露 GM 机密备注`,
      );
    }

    const {
      resolveCardExportDimensions,
      buildIdCardBundleFilename,
      buildStoredZipBytes,
    } = await server.ssrLoadModule("/src/features/sheets/ui/exportIdCardImage.ts");
    const fakeRotatedCard = {
      classList: { contains: () => false },
      offsetWidth: 428,
      offsetHeight: 270,
      getBoundingClientRect: () => ({ width: 180, height: 240 }),
    };
    const dims = resolveCardExportDimensions(fakeRotatedCard);
    assert.equal(dims.layoutWidth, 428);
    assert.equal(dims.layoutHeight, 270);
    const backDims = resolveCardExportDimensions({
      classList: { contains: (cls) => cls === "phys-id-back" },
      offsetWidth: 440,
      offsetHeight: 278,
      getBoundingClientRect: () => ({ width: 220, height: 278 }),
    });
    assert.equal(backDims.outputWidth, 1712);
    assert.equal(backDims.outputHeight, 1080);

    const frontName = buildIdCardDownloadFilename(classicBackSheet, "front");
    const backName = buildIdCardDownloadFilename(classicBackSheet, "back");
    const zipName = buildIdCardBundleFilename(classicBackSheet);
    assert.equal(frontName.endsWith("-CAIN白卡-正面.png"), true);
    assert.equal(backName.endsWith("-CAIN白卡-背面.png"), true);
    assert.equal(zipName.endsWith("-CAIN白卡-双面.zip"), true);
    const zipBytes = buildStoredZipBytes([
      { name: frontName, data: new TextEncoder().encode("FRONT_PNG") },
      { name: backName, data: new TextEncoder().encode("BACK_PNG") },
    ]);
    const zipView = new DataView(
      zipBytes.buffer,
      zipBytes.byteOffset,
      zipBytes.byteLength,
    );
    assert.equal(zipView.getUint32(0, true), 0x04034b50);
    assert.equal(zipView.getUint32(zipBytes.byteLength - 22, true), 0x06054b50);
    assert.equal(zipView.getUint16(zipBytes.byteLength - 14, true), 2);

    const { PhysicalDossierOverlay } = await server.ssrLoadModule(
      "/src/features/sheets/ui/PhysicalDossierOverlay.tsx",
    );
    const cainSheet = makeSheet({
      id: "sheet-cain-vh",
      name: "范海辛",
      coreData: buildCoreDataForCardStyle("pc", "cain-obsidian"),
    });
    const dossierStoreStub = {
      ...storeStub,
      getSnapshot: () => ({
        ruleSystem: "generic",
        previewRole: null,
        sheets: [cainSheet],
        loading: false,
        error: "",
        conflictsBySheetId: {},
        coercionWarningsBySheetId: {},
      }),
    };
    const libraryHtml = renderToStaticMarkup(
      createElement(PhysicalDossierOverlay, {
        store: dossierStoreStub,
        userId: "u1",
        role: "gm",
        members: [],
        demo: true,
        readOnly: false,
        onRoll() {},
        onClose() {},
      }),
    );
    assert.equal(
      libraryHtml.includes("phys-dossier-library") &&
        libraryHtml.includes('data-dossier-library="true"') &&
        libraryHtml.includes('data-dossier-id="sheet-cain-vh"') &&
        libraryHtml.includes("档案总库") &&
        !libraryHtml.includes("刷卡速查") &&
        !libraryHtml.includes("phys-scanner-stage") &&
        libraryHtml.includes("+ 新建档案"),
      true,
      "主台面独立档案入口应直接进入丝印档案总库，提供体系卷宗与新建档案且不再渲染刷卡速查",
    );

    const dossierHtml = renderToStaticMarkup(
      createElement(PhysicalDossierOverlay, {
        store: dossierStoreStub,
        userId: "u1",
        role: "gm",
        members: [],
        demo: true,
        readOnly: false,
        initialSheetId: "sheet-cain-vh",
        onRoll() {},
        onClose() {},
      }),
    );
    assert.equal(
      dossierHtml.includes("phys-dossier-view") &&
        dossierHtml.includes('data-dossier-system="cain"') &&
        dossierHtml.includes('data-dossier-book="true"') &&
        dossierHtml.includes('data-book-page="left"') &&
        dossierHtml.includes('data-book-page="right"') &&
        !dossierHtml.includes("phys-dossier-topbar") &&
        dossierHtml.includes('data-dossier-page-actions="true"') &&
        dossierHtml.includes("phys-dossier-brief-name") &&
        dossierHtml.includes('data-book-nav="true"') &&
        !dossierHtml.includes("phys-dossier-book-nav") &&
        dossierHtml.includes("phys-dossier-page-turn-btn is-prev") &&
        dossierHtml.includes("phys-dossier-page-turn-btn is-next") &&
        dossierHtml.includes('data-issued-cards-panel="true"') &&
        dossierHtml.includes("phys-paperclip-wire--front") &&
        !dossierHtml.includes("phys-paperclip-popover") &&
        dossierHtml.includes("进入 360° 观察") &&
        dossierHtml.includes("属性与掷骰") &&
        dossierHtml.includes("自动同步至证件卡面") &&
        dossierHtml.includes("← 返回档案总库") &&
        dossierHtml.includes("GM 机密备注"),
      true,
      "角色档案页应呈现左右页脚翻页按钮、首页别针证件点击直达 360° 观察（无弹窗）、属性掷骰与 GM 机密附页",
    );

    const cocSpreadHtml = renderToStaticMarkup(
      createElement(PhysicalDossierOverlay, {
        store: dossierStoreStub,
        userId: "u1",
        role: "gm",
        members: [],
        demo: true,
        readOnly: false,
        initialLibraryView: "spread",
        initialSystemFilter: "coc",
        onRoll() {},
        onClose() {},
      }),
    );
    assert.equal(
      cocSpreadHtml.includes("← 返回档案堆") &&
        cocSpreadHtml.includes('aria-label="返回档案堆"'),
      true,
      "体系卷宗摊开页的左上返回与右上关闭均应指向返回上一级（档案堆）",
    );

    const cocDetailHtml = renderToStaticMarkup(
      createElement(PhysicalDossierOverlay, {
        store: dossierStoreStub,
        userId: "u1",
        role: "gm",
        members: [],
        demo: true,
        readOnly: false,
        initialSheetId: "sheet-cain-vh",
        initialLibraryView: "spread",
        initialSystemFilter: "coc",
        onRoll() {},
        onClose() {},
      }),
    );
    assert.equal(
      cocDetailHtml.includes("← 返回 CoC 7e 卷宗") &&
        cocDetailHtml.includes('aria-label="返回上一级"'),
      true,
      "从体系卷宗进入的档案详情页，左上与右上关闭均应返回当前体系卷宗而非直接关闭到台面",
    );

    const fromCardDossierHtml = renderToStaticMarkup(
      createElement(PhysicalDossierOverlay, {
        store: dossierStoreStub,
        userId: "u1",
        role: "gm",
        members: [],
        demo: true,
        readOnly: false,
        initialSheetId: "sheet-cain-vh",
        onReturnToCard() {},
        onRoll() {},
        onClose() {},
      }),
    );
    assert.equal(
      fromCardDossierHtml.includes("← 返回证件") &&
        fromCardDossierHtml.includes('aria-label="返回证件"'),
      true,
      "从归档盒证件详情跳转查看原档案时，返回与关闭均应回到原证件页",
    );

    const { ArchiveDrawer } = await server.ssrLoadModule(
      "/src/ui/ArchiveDrawer.tsx",
    );
    const { flattenIssuedCards } =
      await server.ssrLoadModule("/src/features/sheets/domain/dossier.ts");
    const firstCardKey = flattenIssuedCards([cainSheet], "gm")[0].instanceKey;
    const archiveStoreStub = {
      async patch() {},
      subscribe() {
        return () => {};
      },
      getSnapshot() {
        return { notes: [], edges: [], members: [] };
      },
    };

    const inspectedFromDossierHtml = renderToStaticMarkup(
      createElement(ArchiveDrawer, {
        store: archiveStoreStub,
        sheetStore: dossierStoreStub,
        notes: [],
        userId: "u1",
        role: "gm",
        members: [],
        demo: true,
        readOnly: false,
        initialCardKey: firstCardKey,
        onReturnToDossier() {},
        onRoll() {},
        onClose() {},
        onInspect() {},
      }),
    );
    assert.equal(
      inspectedFromDossierHtml.includes("← 返回原档案") &&
        inspectedFromDossierHtml.includes('aria-label="返回原档案"'),
      true,
      "从档案详情页点击已签发证件进入端详时，左上返回与右上关闭均应返回原档案而非落入证件列表",
    );

    const inspectedFromArchiveHtml = renderToStaticMarkup(
      createElement(ArchiveDrawer, {
        store: archiveStoreStub,
        sheetStore: dossierStoreStub,
        notes: [],
        userId: "u1",
        role: "gm",
        members: [],
        demo: true,
        readOnly: false,
        initialCardKey: firstCardKey,
        onRoll() {},
        onClose() {},
        onInspect() {},
      }),
    );
    assert.equal(
      inspectedFromArchiveHtml.includes("← 返回证件") &&
        inspectedFromArchiveHtml.includes('aria-label="返回证件"'),
      true,
      "从归档盒证件列表进入端详时，左上返回与右上关闭均应返回上一级证件列表",
    );
  } finally {
    await server.close();
  }
});

test("DossierBook3D 物理建模保持左右曲页正向法线、五套体系材质、动态纸叠厚度与 3D 翻页收尾", async () => {
  const { DossierBook3D } = await import("../src/scene/DossierBook3D.js");
  let invalidations = 0;
  const fakeCtx = {
    counter: {
      get: () => ({
        floorY: 0,
        layout: { indentWidth: 2.6, indentHeight: 1.8 },
      }),
      subscribe: () => () => {},
    },
    app: {
      size: { width: 1440, height: 900 },
      canvas: null,
      camera: null,
      stores: { size: { subscribe: () => () => {} } },
      onFrame: () => () => {},
      invalidate: () => {
        invalidations += 1;
      },
    },
  };

  const book = new DossierBook3D(fakeCtx);
  try {
    // Verify BOTH left & right curved page meshes have strictly upward (+Y) vertex normals
    for (const [label, geo] of [
      ["left", book.leftPageGeo],
      ["right", book.rightPageGeo],
    ]) {
      const norm = geo.attributes.normal;
      assert.ok(norm && norm.count > 0, `${label} curved page must have normals`);
      for (let i = 0; i < norm.count; i++) {
        assert.ok(
          norm.getY(i) > 0.7,
          `${label} curved page vertex ${i} normal.y=${norm.getY(i)} must point upward (+Y)`,
        );
      }
    }

    // Activate & switch across all 5 systems
    for (const sys of ["generic", "cain", "coc", "dnd", "city_of_mist"]) {
      book.setState({
        active: true,
        system: sys,
        spreadIndex: 0,
        spreadCount: 3,
      });
      assert.equal(book.system, sys);
      assert.equal(book.isVisible(), true);
    }

    // Stack thickness progression: spread 0 has thicker right stack; spread 2 has thicker left stack
    book.setState({ active: true, system: "coc", spreadIndex: 0, spreadCount: 3 });
    const s0LeftH = book.leftStackMesh.scale.y;
    const s0RightH = book.rightStackMesh.scale.y;
    assert.ok(s0RightH > s0LeftH, "首页右侧未翻页叠应厚于左侧");

    book.setState({
      active: true,
      system: "coc",
      spreadIndex: 2,
      spreadCount: 3,
      turnDirection: 1,
      turnSeq: 1,
    });
    const s2LeftH = book.leftStackMesh.scale.y;
    const s2RightH = book.rightStackMesh.scale.y;
    assert.ok(s2LeftH > s2RightH, "末页左侧已翻页叠应厚于右侧");
    assert.equal(book.turnState.active, true, "翻页应激活 3D 弯曲翻页纸网格");

    // Advance turn animation past completion
    book.turnState.startedAt = performance.now() - 1000;
    book.frame();
    assert.equal(book.turnState.active, false, "翻页结束后应关闭 3D 翻页状态并隐藏翻页纸");
    assert.equal(book.turnPageMesh.visible, false);
    assert.ok(invalidations > 0);

    // Deactivate
    book.setState(null);
    book.openStartedAt = performance.now() - 1000;
    book.frame();
    assert.equal(book.isVisible(), false, "关闭档案后应干净隐藏 3D 卷宗");
  } finally {
    book.dispose();
  }
});
