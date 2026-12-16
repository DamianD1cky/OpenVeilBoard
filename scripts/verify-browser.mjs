import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadEnv } from "vite";
const output =
  process.env.OUTPUT_DIR ??
  join(tmpdir(), "open-veilboard-browser-verification");
await mkdir(output, { recursive: true });
const base = process.env.BASE_URL ?? "http://127.0.0.1:5188";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: [
    "--enable-unsafe-webgpu",
    ...(process.env.CHROME_ARGS?.split(/\s+/).filter(Boolean) ?? []),
  ],
});
const checks = [],
  errors = [];
async function observe(page) {
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /webgpu|shader|validation|wgsl/i.test(message.text())
    )
      errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && response.url().startsWith(base))
      errors.push(`${response.status()} ${response.url()}`);
  });
}
async function verifyFallback(viewport) {
  const context = await browser.newContext({
    viewport,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await observe(page);
  await page.goto(`${base}/?demo=1&fallback=1`);
  await page
    .getByRole("button", { name: "便签：灰雾港 · 第七夜", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "＋ 便签", exact: true }).click();
  await page.getByLabel("便签标题", { exact: true }).fill("中文验收便签");
  await page
    .getByLabel("便签正文", { exact: true })
    .fill("归档后取回，内容与连线都保留。");
  await page.getByLabel("添加能力", { exact: true }).selectOption("checklist");
  await page.getByLabel("新清单项", { exact: true }).fill("找到第二把钥匙");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "找到第二把钥匙", exact: true })
    .check();
  await page.getByRole("button", { name: "保存便签", exact: true }).click();
  const card = page.getByRole("button", {
    name: "便签：中文验收便签",
    exact: true,
  });
  await card.waitFor();
  await page.getByRole("button", { name: "连线", exact: true }).click();
  await card.click();
  await page
    .getByRole("button", { name: "便签：潮水正在上涨", exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelectorAll(".fallback-edges path").length === 1,
  );
  await card.click();
  await page.getByRole("button", { name: "编辑连线", exact: true }).click();
  await page.getByLabel("纸签", { exact: true }).fill("因果关系");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await card.click();
  assert.equal(
    await page
      .getByRole("checkbox", { name: "找到第二把钥匙", exact: true })
      .isChecked(),
    true,
  );
  await page.getByRole("button", { name: "归档", exact: true }).click();
  await card.waitFor({ state: "hidden" });
  assert.equal(await page.locator(".fallback-edges path").count(), 0);
  await page.locator(".archive-well-2d").click();
  await page.locator(".archive-pile-zone--notes").click();
  await page
    .locator(".archive-physical-card")
    .filter({ hasText: "中文验收便签" })
    .click({ button: "right" });
  await page.getByRole("button", { name: "关闭归档盒", exact: true }).click();
  await card.waitFor();
  await page.waitForFunction(
    () => document.querySelectorAll(".fallback-edges path").length === 1,
  );
  await page.getByRole("button", { name: "投骰", exact: true }).click();
  await page.getByLabel("骰子公式", { exact: true }).fill("2d6+3");
  await page.getByRole("button", { name: "投掷", exact: true }).click();
  await page.locator(".dice-result").waitFor();
  const result = Number(
    await page.locator(".dice-result strong").textContent(),
  );
  assert.ok(result >= 5 && result <= 15);
  await page.getByRole("button", { name: "贴成便签", exact: true }).click();
  await page
    .getByRole("button", { name: "便签：投骰记录", exact: true })
    .waitFor();
  await page.reload();
  await card.waitFor();
  await page.locator(".surface-clock-2d").click();
  await page.getByRole("button", { name: "＋15m", exact: true }).click();
  await page.getByRole("button", { name: "保存时钟", exact: true }).click();
  assert.ok(
    (await page.locator(".surface-clock-2d").textContent()).includes("1893"),
  );
  assert.ok(
    (await page.locator(".surface-clock-2d").textContent()).includes("22:30"),
  );
  await page.locator(".surface-clock-2d").click();
  await page.getByLabel("模式", { exact: true }).selectOption("countdown");
  await page.getByLabel("时长（分钟）", { exact: true }).fill("0.05");
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await page.getByRole("button", { name: "保存时钟", exact: true }).click();
  await page.waitForFunction(
    () =>
      document
        .querySelector(".surface-clock-2d")
        ?.textContent.includes("00:00:00"),
    null,
    { timeout: 10_000 },
  );
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth > innerWidth,
    y: document.documentElement.scrollHeight > innerHeight,
  }));
  assert.deepEqual(overflow, { x: false, y: false });
  await page.screenshot({
    path: join(output, `fallback-${viewport.width}.png`),
  });
  checks.push({
    scenario: "中文新建、清单、连线纸签、归档取回、投骰成签、刷新持久化",
    viewport,
    passed: true,
  });
  await context.close();
}
async function verifyGPU() {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await observe(page);
  await page.goto(`${base}/?demo=1`);
  await page.waitForFunction(
    () =>
      (window.__veilboardDiagnostics?.()?.scene?.cards?.length ?? 0) >= 4 ||
      document.documentElement.hasAttribute("data-scene-fallback"),
    null,
    { timeout: 30_000 },
  );
  const gpu = await page.evaluate(
    () =>
      !document.documentElement.hasAttribute("data-scene-fallback") &&
      Boolean(window.__veilboardDiagnostics?.()?.scene),
  );
  assert.ok(gpu, "本机 Chrome 应进入 WebGPU 场景");
  const cards = () =>
    page.evaluate(() => window.__veilboardDiagnostics().cards);
  const initialCardCount = (await cards()).length;
  const initialRopeCount = await page.evaluate(
    () => window.__veilboardDiagnostics().ropes.count,
  );
  const clickCard = async (title) => {
    const card = (await cards()).find((c) => c.title === title);
    assert.ok(card);
    await page.mouse.click(card.x, card.y);
  };
  const clickSurfaceStamp = async (id, fallbackLabel) => {
    const stamp = await page.evaluate(
      (targetId) =>
        window.__veilboardDiagnostics().surfaceMenu?.find(
          (item) => item.id === targetId,
        ) ?? null,
      id,
    );
    if (stamp) {
      await page.mouse.click(stamp.x, stamp.y);
      return;
    }
    await page.getByRole("button", { name: fallbackLabel, exact: true }).click();
  };
  assert.ok(initialRopeCount >= 1, "Demo 场景应存在线索绳索");
  await page.waitForFunction(
    () => window.__veilboardDiagnostics().ropes.awake === 0,
    null,
    { timeout: 60_000 },
  );
  const still = await page.evaluate(() => ({
    time: performance.now(),
    ...window.__veilboardDiagnostics(),
  }));
  await page.waitForTimeout(500);
  const next = await page.evaluate(() => ({
    time: performance.now(),
    ...window.__veilboardDiagnostics(),
  }));
  assert.equal(next.ropes.uploads, still.ropes.uploads, "静止绳索不上传顶点");
  assert.equal(
    next.ropes.endpointSamples,
    still.ropes.endpointSamples,
    "静止绳索不采样端点",
  );
  await clickCard("灰雾港 · 第七夜");
  const gpuEditBtn = page.getByRole("button", { name: "编辑", exact: true });
  const gpuInspectorStage = page.locator(".in-frame-stage");
  await Promise.race([
    gpuEditBtn.waitFor({ timeout: 5_000 }).catch(() => null),
    gpuInspectorStage.waitFor({ timeout: 5_000 }).catch(() => null),
  ]);
  if (await gpuEditBtn.isVisible().catch(() => false)) {
    await gpuEditBtn.click();
  }
  await gpuInspectorStage.waitFor();
  await page.locator(".in-frame-back").click();
  await gpuInspectorStage.waitFor({ state: "hidden" });
  await clickSurfaceStamp("dice", "投骰");
  await page
    .getByLabel("骰子公式", { exact: true })
    .fill("1d4+1d6+1d8+1d10+1d12+1d20+1d100");
  await page.getByRole("button", { name: "投掷", exact: true }).click();
  await page.locator(".dice-result").waitFor({ timeout: 60_000 });
  assert.equal(
    await page.evaluate(() => window.__veilboardDiagnostics().dice.stepping),
    false,
  );
  const tidyDiceBtn = page.getByRole("button", { name: /^(收起|归拢)$/ });
  if (await tidyDiceBtn.count()) {
    await tidyDiceBtn.first().click();
  } else {
    await page.keyboard.press("Escape");
  }
  const pick = (await cards()).find((c) => c.title === "灰雾港 · 第七夜");
  const archive = await page.evaluate(
    () => window.__veilboardDiagnostics().archive,
  );
  await page.mouse.move(pick.x, pick.y);
  await page.waitForFunction(
    () => window.__veilboardDiagnostics().ropes.awake > 0,
  );
  await page.mouse.down();
  await page.mouse.move(archive.x, archive.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(
    (expected) => window.__veilboardDiagnostics().cards.length === expected,
    initialCardCount - 1,
  );
  assert.ok(
    (await page.evaluate(() => window.__veilboardDiagnostics().ropes.count)) <
      initialRopeCount,
  );
  await page.waitForFunction(
    () => {
      const info = window.__veilboardDiagnostics()?.archive;
      return Boolean(info && !info.wellArchiveMode && info.wellPreviewVisible);
    },
    null,
    { timeout: 10_000 },
  );
  await page.mouse.click(archive.x, archive.y);
  await page.locator(".archive-piles-stage").waitFor({ timeout: 15_000 });
  await page.waitForFunction(
    () => {
      const info = window.__veilboardDiagnostics()?.archive;
      const stage = document.querySelector(".archive-piles-stage");
      return Boolean(
        info &&
          info.wellArchiveMode &&
          !info.wellPreviewVisible &&
          stage &&
          !stage.classList.contains("is-flying"),
      );
    },
    null,
    { timeout: 15_000 },
  );
  assert.equal(
    await page.locator(".archive-pile-stack--notes .archive-pile-card").count(),
    1,
  );
  assert.match(
    await page
      .locator(".archive-pile-stack--notes .archive-pile-card")
      .first()
      .innerText(),
    /灰雾港 · 第七夜/,
  );
  const gpuNoteCanvas = await page
    .locator(
      ".archive-pile-stack--notes .archive-pile-card canvas.real-note-card-canvas",
    )
    .first()
    .evaluate((canvas) => {
      const ctx = canvas.getContext("2d");
      const w = canvas.width;
      const h = canvas.height;
      if (!ctx || w <= 0 || h <= 0) return { w, h, opaque: 0, distinct: 0 };
      const colors = new Set();
      let opaque = 0;
      for (let gx = 1; gx <= 6; gx++) {
        for (let gy = 1; gy <= 6; gy++) {
          const data = ctx.getImageData(
            Math.floor((w * gx) / 7),
            Math.floor((h * gy) / 7),
            1,
            1,
          ).data;
          if (data[3] > 200) opaque += 1;
          colors.add(`${data[0] >> 4},${data[1] >> 4},${data[2] >> 4}`);
        }
      }
      return { w, h, opaque, distinct: colors.size };
    });
  assert.ok(
    gpuNoteCanvas.w >= 768 &&
      gpuNoteCanvas.h > 0 &&
      gpuNoteCanvas.opaque >= 30 &&
      gpuNoteCanvas.distinct >= 2,
    `WebGPU 归档便签叠应渲染真实纸卡 Canvas：${JSON.stringify(gpuNoteCanvas)}`,
  );
  await page.screenshot({
    path: join(output, "webgpu-archive-piles.png"),
    timeout: 30_000,
  });
  await page.mouse.click(archive.x, archive.y);
  await page.locator(".archive-piles-stage").waitFor({ state: "hidden", timeout: 15_000 });
  await page.waitForFunction(
    () => {
      const info = window.__veilboardDiagnostics()?.archive;
      return Boolean(info && !info.wellArchiveMode && info.wellPreviewVisible);
    },
    null,
    { timeout: 15_000 },
  );
  await page.screenshot({
    path: join(output, "webgpu-desktop.png"),
    timeout: 30_000,
  });
  checks.push({
    scenario: "WebGPU 着色器、纸卡点击拖拽归档、绳索休眠与恢复、直投骰子",
    passed: true,
    idleSceneFrameDelta: next.frame - still.frame,
  });
  await context.close();
}

async function verifyIdCards() {
  const assertIrregularPile = async (page, stackSelector) => {
    const transforms = await page
      .locator(`${stackSelector} .archive-pile-card`)
      .evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).transform),
      );
    assert.ok(transforms.length >= 3, `${stackSelector} 应至少叠放 3 张卡片`);
    assert.ok(
      new Set(transforms).size >= 3,
      `${stackSelector} 应呈不规则错落叠加，而非对齐叠放`,
    );
    assert.ok(
      transforms.some((value) => value !== "none" && !value.startsWith("matrix(1, 0, 0, 1,")),
      `${stackSelector} 应包含非零旋转错位`,
    );
  };

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await context.newPage();
    await observe(page);
    await page.goto(`${base}/?demo=1&fallback=1`);
    assert.equal(await page.locator(".sheet-drawer-spine, .sheet-drawer").count(), 0);
    assert.equal(await page.getByRole("button", { name: "打开角色卡抽屉", exact: true }).count(), 0);
    await page.locator(".archive-well-2d").click();
    await page.locator(".archive-piles-stage").waitFor();
    assert.equal(await page.locator(".archive-catalog-tabs").count(), 0);
    assert.equal(await page.getByRole("tab").count(), 0);
    assert.equal(await page.locator(".archive-pile-stack--notes .archive-pile-card").count(), 0);
    await page.locator(".archive-pile-empty--notes").waitFor();
    await assertIrregularPile(page, ".archive-pile-stack--ids");
    await page.screenshot({ path: join(output, `archive-piles-${viewport.width}.png`) });
    await page.locator(".archive-pile-zone--ids").click();
    const cards = page.locator(".archive-id-grid .pvc-id-card");
    assert.equal(await cards.count(), 4);
    const numbers = await page.locator(".archive-id-grid .pvc-id-number b").allTextContents();
    assert.equal(new Set(numbers).size, 4);
    await page.getByLabel("搜索证件", { exact: true }).fill("老钟表匠");
    assert.equal(await cards.count(), 1);
    await page.getByLabel("搜索证件", { exact: true }).fill("不存在的证件");
    await page.getByText("没有匹配的证件", { exact: true }).waitFor();
    await page.getByLabel("搜索证件", { exact: true }).fill("");
    await page.getByLabel("证件类型", { exact: true }).selectOption("danger");
    assert.equal(await cards.count(), 1);
    assert.match(await cards.innerText(), /迷雾守望者/);
    assert.match(await cards.innerText(), /仅 GM/);
    await page.getByLabel("证件类型", { exact: true }).selectOption("");
    await page.screenshot({ path: join(output, `id-cards-${viewport.width}.png`) });
    await page.getByRole("button", { name: "查阅NPC证件：老钟表匠", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();
    assert.equal(await page.locator(".sheet-drawer-spine, .sheet-drawer").count(), 0);
    assert.equal(await page.getByLabel("名称", { exact: true }).inputValue(), "老钟表匠");
    await page.getByLabel("名称", { exact: true }).fill("老钟表匠 · 已核验");
    await page.getByRole("button", { name: "保存基础档案", exact: true }).click();
    await page.waitForFunction(
      () =>
        document.querySelector("[data-sheet-detail] .pvc-id-fields h3")?.textContent ===
        "老钟表匠 · 已核验",
    );
    await page.getByRole("button", { name: "← 返回证件", exact: true }).click();
    await page.getByRole("button", { name: "查阅NPC证件：老钟表匠 · 已核验", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".archive-piles-stage").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".archive-piles-stage").waitFor({ state: "hidden" });

    await page.getByRole("button", { name: "便签：失踪的钟表匠", exact: true }).click();
    await page.getByRole("button", { name: "归档", exact: true }).click();
    const confirmArchive = page.getByRole("button", { name: /^归档（清/ });
    if (await confirmArchive.count()) await confirmArchive.click();
    await page.locator(".tray-overlay-stage").waitFor({ state: "hidden" });
    assert.equal(await page.locator(".archive-well-2d .archived-paper-stack").count(), 1);
    await page.locator(".archive-well-2d").click();
    await page.locator(".archive-piles-stage").waitFor();
    assert.equal(await page.locator(".archive-well-2d .archived-paper-stack").count(), 0);
    assert.match(await page.locator(".archive-well-2d").innerText(), /← 返回台面/);
    assert.equal(await page.locator(".archive-pile-stack--notes .archive-pile-card").count(), 1);
    assert.match(
      await page.locator(".archive-pile-stack--notes .archive-pile-card").first().innerText(),
      /失踪的钟表匠/,
    );
    const fallbackNoteCanvas = await page
      .locator(".archive-pile-stack--notes .archive-pile-card canvas.real-note-card-canvas")
      .first()
      .evaluate((canvas) => {
        const ctx = canvas.getContext("2d");
        if (!ctx || canvas.width <= 0 || canvas.height <= 0) return { w: canvas.width, h: canvas.height, distinct: 0 };
        const colors = new Set();
        for (let gx = 1; gx <= 5; gx++) {
          for (let gy = 1; gy <= 5; gy++) {
            const data = ctx.getImageData(
              Math.floor((canvas.width * gx) / 6),
              Math.floor((canvas.height * gy) / 6),
              1,
              1,
            ).data;
            colors.add(`${data[0] >> 4},${data[1] >> 4},${data[2] >> 4}`);
          }
        }
        return { w: canvas.width, h: canvas.height, distinct: colors.size };
      });
    assert.ok(
      fallbackNoteCanvas.w >= 768 && fallbackNoteCanvas.h > 0 && fallbackNoteCanvas.distinct >= 2,
      `2D 归档便签叠应渲染真实纸卡 Canvas：${JSON.stringify(fallbackNoteCanvas)}`,
    );
    if (viewport.width === 1440) {
      await page.screenshot({ path: join(output, "archive-piles-with-note-1440.png") });
    }
    await page.locator(".archive-pile-zone--notes").click();
    const archivedNote = page.locator(".archive-physical-card").filter({ hasText: "失踪的钟表匠" });
    await archivedNote.waitFor();
    assert.ok(
      (await archivedNote.locator("canvas.real-note-card-canvas").evaluate((canvas) => canvas.width)) >= 768,
    );
    await page.getByRole("button", { name: "← 返回归档盒", exact: true }).click();
    await page.locator(".archive-piles-stage").waitFor();
    await page.locator(".archive-pile-zone--notes").click();
    await archivedNote.click({ button: "right" });
    await archivedNote.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "关闭归档盒", exact: true }).click();
    await page.getByRole("button", { name: "便签：失踪的钟表匠", exact: true }).waitFor();

    await page.locator(".archive-well-2d").click();
    await page.locator(".archive-pile-zone--ids").click();
    await page.getByRole("button", { name: "角色卡设置", exact: true }).click();
    await page.getByRole("button", { name: "玩家", exact: true }).click();
    await page.getByRole("button", { name: "角色卡设置", exact: true }).click();
    assert.equal(await cards.count(), 3);
    assert.equal(await page.getByText("迷雾守望者", { exact: true }).count(), 0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false);
    await page.getByRole("button", { name: "角色卡设置", exact: true }).click();
    await page.getByRole("button", { name: "旁观者", exact: true }).click();
    await page.getByRole("button", { name: "角色卡设置", exact: true }).click();
    assert.equal(await cards.count(), 3);
    await page.getByRole("button", { name: "查阅NPC证件：老钟表匠 · 已核验", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();
    assert.equal(await page.getByRole("button", { name: "保存基础档案", exact: true }).count(), 0);
    checks.push({ scenario: "归档盒双叠错落布局、PVC证件检索筛选、盒内编辑同步与PL/旁观权限", viewport, passed: true });
    await context.close();
  }
  const surfaces = shouldRun("gpu") ? ["terminal", "gpu"] : ["terminal"];
  for (const surface of surfaces) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await observe(page);
    if (surface === "terminal") {
      await page.goto(`${base}/?demo=1&fallback=1`);
      await page.getByRole("button", { name: "台面", exact: true }).click();
      await page.getByRole("button", { name: /复古终端/ }).click();
      const confirm = page.getByRole("button", { name: "确认全房切换", exact: true });
      if (await confirm.count()) await confirm.click();
      await page.waitForFunction(() => Boolean(document.documentElement.dataset.terminalMode));
      if (await page.locator(".tray-overlay").count()) {
        await page.keyboard.press("Escape");
        await page.locator(".tray-overlay").waitFor({ state: "hidden" });
      }
      await page.locator(".term-os-archive-dir").click();
    } else {
      await page.goto(`${base}/?demo=1`);
      await page.waitForFunction(() => (window.__veilboardDiagnostics?.()?.scene?.cards?.length ?? 0) >= 4, null, { timeout: 30_000 });
      const archive = await page.evaluate(() => window.__veilboardDiagnostics().archive);
      assert.ok(archive, "WebGPU 场景应在打开归档盒前保持可用");
      await page.mouse.click(archive.x, archive.y);
    }
    await page.locator(".archive-piles-stage").waitFor();
    assert.equal(await page.locator(".archive-catalog-tabs").count(), 0);
    if (surface === "terminal") {
      await page.locator(".term-archive-window").waitFor();
      assert.equal(await page.locator(".term-dir-card").count(), 2);
      await page.locator(".archive-pile-zone--ids").click();
      assert.equal(await page.locator(".archive-id-grid .pvc-id-card--terminal").count(), 4);
    } else {
      assert.equal(await page.locator(".archive-pile-stack--notes .archive-pile-card").count(), 0);
      await assertIrregularPile(page, ".archive-pile-stack--ids");
      await page.locator(".archive-pile-zone--ids").click();
      assert.equal(await page.locator(".archive-id-grid .pvc-id-card").count(), 4);
    }
    await page.getByRole("button", { name: "查阅NPC证件：老钟表匠", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();
    assert.equal(await page.getByLabel("名称", { exact: true }).inputValue(), "老钟表匠");
    checks.push({ scenario: `${surface === "terminal" ? "复古终端" : "WebGPU物理台面"}的统一归档盒双叠证件入口`, passed: true });
    if (surface === "gpu") {
      await page.goto(`${base}/archive?demo=1`);
      await page.reload();
      await page.waitForFunction(() => (window.__veilboardDiagnostics?.()?.scene?.cards?.length ?? 0) >= 4, null, { timeout: 30_000 });
      await page.locator(".archive-piles-stage").waitFor();
      await page.locator(".archive-pile-zone--ids").click();
      assert.equal(await page.locator(".archive-id-grid .pvc-id-card").count(), 4);
      checks.push({ scenario: "WebGPU归档路由直达、刷新与绳索场景清理", passed: true });
    }
    await context.close();
  }
}

async function verifySheets() {
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
  ]) {
    const context = await browser.newContext({
      viewport,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await observe(page);
    await page.goto(`${base}/?demo=1&fallback=1`);
    await page
      .getByRole("button", { name: "便签：灰雾港 · 第七夜", exact: true })
      .waitFor();

    const fallbackDiag = await page.evaluate(() =>
      window.__veilboardDiagnostics?.(),
    );
    assert.equal(fallbackDiag?.scene, null);
    assert.ok(fallbackDiag?.sheets, "fallback 模式下应暴露 sheets 诊断切片");
    assert.equal(fallbackDiag?.theme?.worldId, "physical");

    assert.equal(await page.locator(".sheet-drawer-spine, .sheet-drawer").count(), 0);
    assert.equal(await page.getByRole("button", { name: "打开角色卡抽屉", exact: true }).count(), 0);
    await page.locator(".archive-well-2d").click();
    await page.locator(".archive-piles-stage").waitFor();
    await page.locator(".archive-pile-zone--ids").click();
    await page.getByRole("button", { name: "查阅角色证件：林探员", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();
    await page.getByRole("button", { name: "关闭归档盒", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor({ state: "hidden" });

    await page.getByRole("button", { name: "台面", exact: true }).click();
    await page.getByRole("button", { name: /复古终端/ }).click();
    const confirmToTerm = page.getByRole("button", { name: "确认全房切换", exact: true });
    if (await confirmToTerm.count()) {
      await confirmToTerm.click();
    }
    await page.waitForFunction(
      () =>
        Boolean(document.documentElement.dataset.terminalMode) &&
        window.__veilboardDiagnostics?.()?.theme?.worldId === "terminal",
    );
    if (await page.locator(".tray-overlay").count()) {
      await page.keyboard.press("Escape");
      await page.locator(".tray-overlay").waitFor({ state: "hidden" });
    }
    assert.equal(await page.locator(".sheet-drawer-spine, .sheet-drawer").count(), 0);
    const dosInput = page.locator("#veil-dos-input");
    if (await dosInput.count()) {
      await dosInput.click();
      await dosInput.fill("help");
      await page.keyboard.press("Escape");
      assert.equal(await dosInput.inputValue(), "");
    }
    await page.locator(".term-os-archive-dir").click();
    await page.locator(".archive-piles-stage").waitFor();
    await page.locator(".archive-pile-zone--ids").click();
    await page.getByRole("button", { name: "查阅角色证件：林探员", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();
    await page.getByRole("button", { name: "关闭归档盒", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor({ state: "hidden" });

    await page.locator(".term-os-nav-btn", { hasText: "外观" }).first().click();
    await page.getByRole("button", { name: /物理桌面/ }).click();
    const confirmToPhys = page.getByRole("button", { name: "确认全房切换", exact: true });
    if (await confirmToPhys.count()) {
      await confirmToPhys.click();
    }
    await page.waitForFunction(
      () =>
        !document.documentElement.dataset.terminalMode &&
        window.__veilboardDiagnostics?.()?.theme?.worldId === "physical",
    );
    if (await page.locator(".tray-overlay").count()) {
      await page.keyboard.press("Escape");
      await page.locator(".tray-overlay").waitFor({ state: "hidden" });
    }

    const overflow = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth > innerWidth,
      y: document.documentElement.scrollHeight > innerHeight,
    }));
    assert.deepEqual(overflow, { x: false, y: false });
    checks.push({
      scenario: "归档盒盒内角色卡详情与物理桌面/复古终端切换",
      viewport,
      passed: true,
    });
    await context.close();
  }

  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await observe(page);
    await page.goto(`${base}/?demo=1&fallback=1`);
    await page
      .getByRole("button", { name: "便签：灰雾港 · 第七夜", exact: true })
      .waitFor();

    await page.keyboard.press("Shift+M");
    await page.locator(".tmap-stage.tmap-open").waitFor();
    await page.locator(".tmap-top-bar button", { hasText: /^线索/ }).click();
    await page.locator(".tmap-clue-rail").waitFor();
    assert.equal(await page.locator(".sheet-drawer-spine, .sheet-drawer").count(), 0);
    await page.keyboard.press("Escape");
    await page.locator(".tmap-stage.tmap-open").waitFor({ state: "hidden" });

    await page.locator(".archive-well-2d").click();
    await page.locator(".archive-pile-zone--ids").click();
    await page.getByRole("button", { name: "查阅角色证件：林探员", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();

    const bioInput = page.locator("[data-sheet-detail] textarea").first();
    await bioInput.click();
    await page.keyboard.type("r test");
    assert.match(await bioInput.inputValue(), /r test$/);

    await page.evaluate(() => {
      const detail = document.querySelector("[data-sheet-detail]");
      const editable = document.createElement("div");
      editable.id = "test-sheet-ce";
      editable.contentEditable = "true";
      editable.tabIndex = 0;
      detail?.appendChild(editable);
      editable.focus();
    });
    await page.keyboard.type("r ");
    const ceText = await page.locator("#test-sheet-ce").textContent();
    assert.equal(ceText?.replace(/\u00a0/g, " "), "r ");
    await page.evaluate(() => document.getElementById("test-sheet-ce")?.remove());

    await page.getByRole("button", { name: "角色卡设置", exact: true }).click();
    await page.getByRole("region", { name: "角色卡设置" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("region", { name: "角色卡设置" }).waitFor({ state: "hidden" });
    assert.equal(await page.locator("[data-sheet-detail]").count(), 1);

    await page.keyboard.press("Escape");
    await page.locator(".archive-id-grid").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".archive-piles-stage").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".archive-piles-stage").waitFor({ state: "hidden" });

    await page
      .getByRole("button", { name: "便签：灰雾港 · 第七夜", exact: true })
      .click();
    const readerEditBtn = page.getByRole("button", { name: "编辑", exact: true });
    await readerEditBtn.waitFor();
    await readerEditBtn.click();
    const inspectorStage = page.locator(".in-frame-stage");
    await inspectorStage.waitFor();
    const expandBtn = page.locator(".note-meta-body-wrap button[aria-expanded]").first();
    if (await expandBtn.count()) {
      await expandBtn.click();
      await page.keyboard.press("Escape");
      assert.equal(await inspectorStage.count(), 1);
    }
    await page.keyboard.press("Escape");
    await inspectorStage.waitFor({ state: "hidden" });

    checks.push({
      scenario: "归档盒内角色卡热键隔离与 DismissStack 多层 Escape 解栈",
      viewport: { width: 1280, height: 720 },
      passed: true,
    });
    await context.close();
  }

  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await observe(page);
    await page.goto(`${base}/?demo=1&fallback=1`);
    await page
      .getByRole("button", { name: "便签：灰雾港 · 第七夜", exact: true })
      .waitFor();

    await page.locator(".archive-well-2d").click();
    await page.locator(".archive-pile-zone--ids").click();
    await page.getByRole("button", { name: "查阅角色证件：林探员", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();

    const uploadCount = 10;
    for (let idx = 0; idx < uploadCount; idx++) {
      const pngBase64 = await page.evaluate((seed) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1280;
        canvas.height = 960;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = `hsl(${(seed * 37) % 360} 55% 42%)`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#f2ede2";
        ctx.font = "bold 72px sans-serif";
        ctx.fillText(`PORTRAIT #${seed + 1}`, 120, 480);
        return canvas.toDataURL("image/png").split(",")[1];
      }, idx);
      await page.locator(".sheet-file-input").setInputFiles({
        name: `portrait-${idx + 1}.png`,
        mimeType: "image/png",
        buffer: Buffer.from(pngBase64, "base64"),
      });
      await page.waitForFunction(
        () => {
          const img = document.querySelector(".pvc-id-portrait img");
          return Boolean(img && img.getAttribute("src")?.startsWith("blob:"));
        },
        null,
        { timeout: 10_000 },
      );
    }

    await page.reload();
    await page.locator(".archive-piles-stage").waitFor();
    await page.locator(".archive-pile-zone--ids").click();
    await page.getByRole("button", { name: "查阅角色证件：林探员", exact: true }).click();
    await page.locator("[data-sheet-detail]").waitFor();
    await page.waitForFunction(
      () => {
        const img = document.querySelector(".pvc-id-portrait img");
        return Boolean(img && img.getAttribute("src")?.startsWith("blob:"));
      },
      null,
      { timeout: 10_000 },
    );
    const bannerText = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-sheet-detail] .sheet-banner"))
        .map((el) => el.textContent ?? "")
        .join(" "),
    );
    assert.doesNotMatch(bannerText, /QuotaExceeded|配额|不可用/);
    checks.push({
      scenario: "Demo 连续 10 张高清立绘压缩上传与 IndexedDB 刷新持久化",
      viewport: { width: 1440, height: 900 },
      passed: true,
    });
    await context.close();
  }
}
async function verifyAuth() {
  const env = loadEnv("development", process.cwd(), "VITE_"),
    origin = new URL(env.VITE_SUPABASE_URL).origin;
  const authId = "10000000-0000-4000-8000-000000000001",
    actorId = "20000000-0000-4000-8000-000000000001",
    campaignId = "30000000-0000-4000-8000-000000000001";
  const user = {
    id: authId,
    aud: "authenticated",
    role: "authenticated",
    email: "test_user@gm.local",
    is_anonymous: false,
    user_metadata: {},
    app_metadata: { provider: "email", providers: ["email"] },
    created_at: new Date().toISOString(),
  };
  const claims = Buffer.from(
    JSON.stringify({
      sub: authId,
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url");
  const session = {
    access_token: `e30.${claims}.test`,
    refresh_token: "test-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user,
  };
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport,
      reducedMotion: "reduce",
    });
    if (context.routeWebSocket)
      await context.routeWebSocket(
        origin.replace(/^http/, "ws") + "/**",
        (socket) => socket.close(),
      );
    await context.route(origin + "/**", async (route) => {
      const url = new URL(route.request().url());
      let data = [];
      if (url.pathname.endsWith("/token")) data = session;
      else if (url.pathname.endsWith("/user")) data = user;
      else if (url.pathname.endsWith("/ensure_actor"))
        data = { id: actorId, display_name: "验收用户", disabled: false };
      else if (url.pathname.endsWith("/campaign_members"))
        data = [
          {
            campaign_id: campaignId,
            role: "gm",
            character_name: "验收用户",
            job_title: "主持人",
            joined_at: new Date().toISOString(),
            campaign: {
              name: "登录验收房间",
              join_code: "ABC123",
              status: "active",
            },
          },
        ];
      else if (url.pathname.endsWith("/get_gm_access"))
        data = {
          user_id: actorId,
          account_name: "test_user",
          display_name: "验收用户",
          status: "approved",
          requested_at: new Date().toISOString(),
          reviewed_at: null,
          review_note: "",
        };
      else if (url.pathname.endsWith("/get_veilboard"))
        data = { notes: [], edges: [], clock: null, members: [] };
      else if (url.pathname.endsWith("/get_campaign_sheets"))
        data = { ok: true, rule_system: "generic", sheets: [] };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    });
    const page = await context.newPage();
    await observe(page);
    await page.goto(base + "/?fallback=1");
    await page.getByRole("button", { name: /^(入座台面|登录)$/ }).waitFor();
    await page.screenshot({ path: join(output, `auth-${viewport.width}.png`) });
    await page.getByLabel("账号", { exact: true }).fill("test_user");
    await page
      .getByLabel("密码", { exact: true })
      .fill("test password for fixture only");
    await page.getByRole("button", { name: /^(入座台面|登录)$/ }).click();
    await page.locator(".room-name").waitFor();
    assert.ok(
      (await page.locator(".room-name").textContent()).includes("登录验收房间"),
    );
    await page.reload();
    await page.locator(".room-name").waitFor();
    await page.locator(".room-name").click();
    await page.getByRole("menuitem", { name: "切换房间", exact: true }).click();
    await page.getByRole("button", { name: /登录验收房间/ }).waitFor();
    checks.push({
      scenario: "登录、恢复登录态、进入最近房间、切换房间",
      viewport,
      passed: true,
      backend: "explicit Auth/RPC fixtures; no cloud accounts created",
    });
    await context.close();
  }
}
const scenarioFilter = process.env.VERIFY_SCENARIOS
  ? new Set(
      process.env.VERIFY_SCENARIOS.split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    )
  : null;
const shouldRun = (name) => !scenarioFilter || scenarioFilter.has(name);
try {
  if (shouldRun("auth")) await verifyAuth();
  if (shouldRun("fallback")) {
    await verifyFallback({ width: 1440, height: 900 });
    await verifyFallback({ width: 390, height: 844 });
  }
  if (shouldRun("sheets")) await verifySheets();
  if (shouldRun("idcards")) await verifyIdCards();
  if (shouldRun("gpu")) await verifyGPU();
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "results.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors, output }, null, 2));
} finally {
  await browser.close();
}
