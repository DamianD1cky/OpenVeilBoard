import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { loadEnv } from "vite";

const output =
  process.env.OUTPUT_DIR ??
  join(tmpdir(), "open-veilboard-mobile-verification");
await mkdir(output, { recursive: true });

const defaultBase = "http://127.0.0.1:5188";
const requestedBase = process.env.BASE_URL ?? defaultBase;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function findChromeExecutable() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const cacheDir = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cacheDir)) {
    const entries = readdirSync(cacheDir).sort().reverse();
    for (const dir of entries) {
      const candidates = [
        join(cacheDir, dir, "chrome-headless-shell-linux64", "chrome-headless-shell"),
        join(cacheDir, dir, "chrome-linux", "chrome"),
        join(cacheDir, dir, "chrome-linux64", "chrome"),
        join(
          cacheDir,
          dir,
          "chrome-mac",
          "Chromium.app",
          "Contents",
          "MacOS",
          "Chromium",
        ),
      ];
      for (const candidate of candidates) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  const fallbacks = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  for (const candidate of fallbacks) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function isServerReachable(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function startDistStaticServer(distDir) {
  const rootDir = resolve(distDir);
  if (!existsSync(join(rootDir, "index.html"))) {
    throw new Error(
      `未检测到正在运行的 ${requestedBase}，且 ${rootDir}/index.html 不存在。请先运行 npm run build 或启动 vite preview。`,
    );
  }
  const server = createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const cleanPath = normalize(decodeURIComponent(reqUrl.pathname)).replace(
        /^(\.\.[/\\])+/,
        "",
      );
      let filePath = join(rootDir, cleanPath === "/" ? "index.html" : cleanPath);
      let info = await stat(filePath).catch(() => null);
      if (!info || info.isDirectory()) {
        filePath = join(rootDir, "index.html");
        info = await stat(filePath);
      }
      const body = await readFile(filePath);
      const ext = extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
    }
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 5188;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolveClose) => server.close(() => resolveClose())),
  };
}

const chromePath = findChromeExecutable();
const extraChromeArgs = process.env.CHROME_ARGS
  ? process.env.CHROME_ARGS.split(/\s+/).filter(Boolean)
  : process.platform === "linux"
    ? [
        "--use-angle=swiftshader",
        "--use-vulkan=swiftshader",
        "--enable-features=Vulkan",
        "--disable-vulkan-surface",
      ]
    : [];

let ownedServer = null;
let base = requestedBase;
if (!(await isServerReachable(requestedBase))) {
  ownedServer = await startDistStaticServer(join(process.cwd(), "dist"));
  base = ownedServer.baseUrl;
}

const checks = [];
const errors = [];

function observe(page, scenarioName) {
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) =>
    errors.push(`[${scenarioName}] pageerror: ${error.message}`),
  );
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /webgpu|shader|validation|wgsl/i.test(message.text())
    ) {
      errors.push(`[${scenarioName}] console.error: ${message.text()}`);
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && response.url().startsWith(base)) {
      errors.push(
        `[${scenarioName}] HTTP ${response.status()} ${response.url()}`,
      );
    }
  });
}

function rectsOverlap(a, b) {
  return !(
    a.right <= b.left ||
    a.left >= b.right ||
    a.bottom <= b.top ||
    a.top >= b.bottom
  );
}

async function waitForWebGpuScene(page) {
  await page.waitForFunction(
    () => {
      const diag = window.__veilboardDiagnostics?.();
      return (
        diag?.gpu?.webgpuState === "ready" &&
        (diag?.scene?.cards?.length ?? 0) >= 4
      );
    },
    null,
    { timeout: 45_000 },
  );
}

async function dispatchTouchTap(cdp, x, y, holdMs = 30) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y, id: 1 }],
  });
  if (holdMs > 0) {
    await new Promise((r) => setTimeout(r, holdMs));
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function dispatchTouchDrag(
  cdp,
  startX,
  startY,
  endX,
  endY,
  { holdMs = 0, steps = 6, cancel = false } = {},
) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: startX, y: startY, id: 1 }],
  });
  if (holdMs > 0) {
    await new Promise((r) => setTimeout(r, holdMs));
  }
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = startX + (endX - startX) * t;
    const y = startY + (endY - startY) * t;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y, id: 1 }],
    });
    await new Promise((r) => setTimeout(r, 18));
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: cancel ? "touchCancel" : "touchEnd",
    touchPoints: [],
  });
}

const gpuBrowser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ["--enable-unsafe-webgpu", ...extraChromeArgs],
});

const noGpuBrowser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ["--disable-webgpu"],
});

try {
  // Scenario 1: 844x390 touch + WebGPU + PL + physical
  {
    const name = "S1-844x390-webgpu-pl-physical";
    const context = await gpuBrowser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&role=pl`);
    await waitForWebGpuScene(page);

    const envMeta = await page.evaluate(() => ({
      deviceUi: document.documentElement.dataset.deviceUi,
      orientation: document.documentElement.dataset.orientation,
      input: document.documentElement.dataset.input,
      gpu: window.__veilboardDiagnostics().gpu,
      boardRealtime: window.__veilboardDiagnostics().boardRealtime,
    }));
    assert.equal(envMeta.deviceUi, "mobile", "应判定为 mobile UI");
    assert.equal(envMeta.orientation, "landscape", "应判定为 landscape");
    assert.equal(envMeta.gpu.renderPaused, false, "台面状态下 3D 不应暂停");
    assert.ok(envMeta.boardRealtime, "应存在 boardRealtime 诊断切片");
    assert.equal(typeof envMeta.boardRealtime.activeChannelCount, "number");
    assert.equal(typeof envMeta.boardRealtime.refreshCoalescedCount, "number");
    assert.equal(
      typeof envMeta.boardRealtime.sheetDeltaCoalescedRatio,
      "number",
    );

    const topbarGeometry = await page.evaluate(() => {
      const left = document
        .querySelector(".mobile-topbar-left")
        ?.getBoundingClientRect();
      const right = document
        .querySelector(".mobile-topbar-right")
        ?.getBoundingClientRect();
      const ringEl = document.querySelector("[data-mobile-pull-ring='true']");
      const ring = ringEl?.getBoundingClientRect();
      if (!left || !right || !ring || !ringEl) return null;
      const cx = ring.left + ring.width / 2;
      const cy = ring.top + ring.height / 2;
      const topHit = document.elementFromPoint(cx, cy);
      return {
        left: {
          left: left.left,
          right: left.right,
          top: left.top,
          bottom: left.bottom,
        },
        right: {
          left: right.left,
          right: right.right,
          top: right.top,
          bottom: right.bottom,
        },
        ring: {
          left: ring.left,
          right: ring.right,
          top: ring.top,
          bottom: ring.bottom,
          width: ring.width,
          height: ring.height,
        },
        ringHitsTop: Boolean(
          topHit && (topHit === ringEl || ringEl.contains(topHit)),
        ),
      };
    });
    assert.ok(topbarGeometry, "中空双岛与顶部拉环 DOM 应存在");
    assert.equal(
      rectsOverlap(topbarGeometry.left, topbarGeometry.ring),
      false,
      "左岛不得遮挡拉环",
    );
    assert.equal(
      rectsOverlap(topbarGeometry.right, topbarGeometry.ring),
      false,
      "右岛不得遮挡拉环",
    );
    assert.equal(topbarGeometry.ringHitsTop, true, "拉环中心点击应直接命中拉环");

    await page.locator("[data-mobile-pull-ring='true']").click();
    await page.locator(".tmap-stage.tmap-open.tmap-mobile-fullscreen").waitFor();

    const mapMetrics = await page.evaluate(() => {
      const diag = window.__veilboardDiagnostics();
      const canvasRect = document
        .querySelector(".tmap-stage.tmap-mobile-fullscreen canvas.tmap-canvas")
        ?.getBoundingClientRect();
      const topBarRect = document
        .querySelector(".tmap-stage.tmap-mobile-fullscreen .tmap-top-bar")
        ?.getBoundingClientRect();
      const bottomRect = document
        .querySelector(".tmap-stage.tmap-mobile-fullscreen .tmap-hud-bottom")
        ?.getBoundingClientRect();
      const topOcclusion = topBarRect ? Math.max(0, topBarRect.bottom) : 0;
      const bottomOcclusion =
        bottomRect && bottomRect.height > 0
          ? Math.max(0, window.innerHeight - bottomRect.top)
          : 0;
      const netCanvasHeight =
        (canvasRect?.height ?? 0) -
        Math.max(0, topOcclusion - (canvasRect?.top ?? 0)) -
        bottomOcclusion;
      return {
        renderPausedGpu: diag.gpu?.renderPaused,
        renderPausedScene: diag.scene?.renderPaused,
        viewportH: window.innerHeight,
        canvasH: canvasRect?.height ?? 0,
        netCanvasHeight,
      };
    });
    assert.equal(mapMetrics.renderPausedGpu, true, "全屏 2D 地图打开时 gpu.renderPaused 应为 true");
    assert.equal(mapMetrics.renderPausedScene, true, "全屏 2D 地图打开时 scene.renderPaused 应为 true");
    assert.ok(
      mapMetrics.netCanvasHeight >= mapMetrics.viewportH * 0.7,
      `全屏 2D 战术地图净高应 >= 70%（实际 ${mapMetrics.netCanvasHeight} / ${mapMetrics.viewportH}）`,
    );

    await page.screenshot({ path: join(output, "s1-mobile-map-844x390.png") });

    await page.locator("[data-tmap-mobile-close='true']").click();
    await page
      .locator(".tmap-stage.tmap-open.tmap-mobile-fullscreen")
      .waitFor({ state: "hidden" });

    await page.waitForFunction(
      () => window.__veilboardDiagnostics().gpu?.renderPaused === false,
      null,
      { timeout: 10_000 },
    );

    // Wait for ropes/scene to settle, then verify idle frame stops growing within <= 1.5s
    await page.waitForFunction(
      () => (window.__veilboardDiagnostics().ropes?.awake ?? 0) === 0,
      null,
      { timeout: 60_000 },
    );
    await page.waitForTimeout(1100);
    const frameA = await page.evaluate(
      () => window.__veilboardDiagnostics().frame,
    );
    await page.waitForTimeout(400);
    const frameB = await page.evaluate(
      () => window.__veilboardDiagnostics().frame,
    );
    assert.equal(
      frameB,
      frameA,
      `静止返回台面后 1.5s 内 3D 渲染帧应停止增长（frameA=${frameA}, frameB=${frameB}）`,
    );

    await page.screenshot({ path: join(output, "s1-mobile-tabletop-844x390.png") });
    checks.push({
      scenario: "S1: 844×390 横屏触控 WebGPU PL 物理台面（中空双岛、点拉环开全屏2D图、renderPaused、静止停帧）",
      passed: true,
      netCanvasRatio: Number(
        (mapMetrics.netCanvasHeight / mapMetrics.viewportH).toFixed(3),
      ),
    });
    await context.close();
  }

  // Scenario 2: 667x320 narrow landscape touch + WebGPU + PL + physical
  {
    const name = "S2-667x320-narrow-landscape";
    const context = await gpuBrowser.newContext({
      viewport: { width: 667, height: 320 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&role=pl`);
    await waitForWebGpuScene(page);

    const metrics = await page.evaluate(() => {
      const topbar = document.querySelector("[data-mobile-topbar='true']");
      const rightBtns = Array.from(
        document.querySelectorAll(".mobile-topbar-right button"),
      ).map((btn) => {
        const rect = btn.getBoundingClientRect();
        return {
          text: (btn.textContent ?? "").trim(),
          width: rect.width,
          height: rect.height,
        };
      });
      return {
        isNarrow: topbar?.classList.contains("is-narrow") ?? false,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        rightBtns,
      };
    });
    assert.equal(metrics.isNarrow, true, "667×320 应进入窄横屏折叠模式");
    assert.equal(metrics.overflowX, false, "667×320 不得横向溢出");
    assert.equal(
      metrics.rightBtns.some((b) => b.text === "检索"),
      false,
      "窄横屏右岛应将 检索 折收进 更多",
    );
    for (const btn of metrics.rightBtns) {
      assert.ok(
        btn.width >= 40 && btn.height >= 40,
        `右岛按钮 ${btn.text} 热区应 >= 40×40（实际 ${btn.width}×${btn.height}）`,
      );
    }

    await page.locator("[data-mobile-more-btn='true']").click();
    await page.getByRole("menuitem", { name: "检索线索", exact: true }).waitFor();
    await page.screenshot({ path: join(output, "s2-narrow-667x320.png") });
    checks.push({
      scenario: "S2: 667×320 窄横屏右岛折收检索至更多、零横向溢出、按钮 >= 40×40px",
      passed: true,
    });
    await context.close();
  }

  // Scenario 3: 390x844 portrait touch + WebGPU + PL + physical
  {
    const name = "S3-390x844-portrait";
    const context = await gpuBrowser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&role=pl`);
    await waitForWebGpuScene(page);

    const hint = page.locator(".mobile-portrait-hint");
    await hint.waitFor();
    await page.locator(".mobile-portrait-hint-close").click();
    await hint.waitFor({ state: "hidden" });
    const persisted = await page.evaluate(() =>
      sessionStorage.getItem("veilboard:portrait-hint-dismissed"),
    );
    assert.equal(persisted, "1", "关闭竖屏提示应写入 sessionStorage");

    await page.reload();
    await waitForWebGpuScene(page);
    assert.equal(await hint.count(), 0, "刷新后竖屏提示应保持关闭");

    const barCheck = await page.evaluate(() => {
      const bar = document.querySelector("[data-mobile-bottom-bar='true']");
      return {
        exists: Boolean(bar),
        barOverflow: bar ? bar.scrollWidth > bar.clientWidth : true,
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    assert.deepEqual(barCheck, {
      exists: true,
      barOverflow: false,
      docOverflowX: false,
    });

    // Check search input font-size >= 16px
    await page
      .locator("[data-mobile-bottom-bar='true']")
      .getByRole("button", { name: "检索", exact: true })
      .click();
    const searchInput = page.locator(".clue-search-input");
    await searchInput.waitFor();
    const searchFontSize = await searchInput.evaluate((el) =>
      Number.parseFloat(getComputedStyle(el).fontSize),
    );
    assert.ok(
      searchFontSize >= 16,
      `检索输入框字号应 >= 16px 防止 iOS 缩放（实际 ${searchFontSize}px）`,
    );
    await page.keyboard.press("Escape");

    // Check sheets scrollable & form input font-size >= 16px
    await page
      .locator("[data-mobile-bottom-bar='true']")
      .getByRole("button", { name: "角色卡", exact: true })
      .click();
    await page
      .getByRole("button", { name: "查阅角色证件：林探员", exact: true })
      .click();
    await page.locator("[data-sheet-detail]").waitFor();
    await page
      .locator(".mobile-sheet-collapse-toggle", { hasText: "基础档案" })
      .click();
    const sheetCheck = await page.evaluate(() => {
      const detail = document.querySelector("[data-sheet-detail]");
      const inputs = Array.from(
        detail?.querySelectorAll("input, textarea, select") ?? [],
      );
      const minFontSize = inputs.reduce((min, el) => {
        const fs = Number.parseFloat(getComputedStyle(el).fontSize) || 0;
        return Math.min(min, fs);
      }, 999);
      const scrollContainer =
        document.querySelector(".archive-tabletop-ids") ?? detail;
      const overflowY = scrollContainer
        ? getComputedStyle(scrollContainer).overflowY
        : "";
      return {
        inputCount: inputs.length,
        minFontSize,
        scrollable:
          overflowY === "auto" ||
          overflowY === "scroll" ||
          (scrollContainer?.scrollHeight ?? 0) >=
            (scrollContainer?.clientHeight ?? 0),
      };
    });
    assert.ok(sheetCheck.inputCount >= 1, "角色卡基础档案应包含表单输入");
    assert.ok(
      sheetCheck.minFontSize >= 16,
      `竖屏表单输入框字号应 >= 16px（实际 ${sheetCheck.minFontSize}px）`,
    );
    assert.equal(sheetCheck.scrollable, true, "竖屏角色卡应可滚动");

    await page.screenshot({ path: join(output, "s3-portrait-390x844.png") });
    checks.push({
      scenario: "S3: 390×844 竖屏轻提示可关闭持久化、底部拇指栏无溢出、角色卡可滚动、输入字号 >= 16px",
      passed: true,
    });
    await context.close();
  }

  // Scenario 4: 844x390 touch + --disable-webgpu + Mock Supabase Auth Lobby
  {
    const name = "S4-844x390-no-webgpu-lobby";
    const env = loadEnv("development", process.cwd(), "VITE_");
    assert.ok(env.VITE_SUPABASE_URL, "缺少 VITE_SUPABASE_URL 环境变量");
    const supabaseOrigin = new URL(env.VITE_SUPABASE_URL).origin;
    const authId = "10000000-0000-4000-8000-000000000004";
    const actorId = "20000000-0000-4000-8000-000000000004";
    const physicalCampaignId = "30000000-0000-4000-8000-000000000041";
    const terminalCampaignId = "30000000-0000-4000-8000-000000000042";
    const user = {
      id: authId,
      aud: "authenticated",
      role: "authenticated",
      email: "mobile_pl@gm.local",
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

    const context = await noGpuBrowser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    if (context.routeWebSocket) {
      await context.routeWebSocket(
        supabaseOrigin.replace(/^http/, "ws") + "/**",
        (socket) => socket.close(),
      );
    }
    await context.route(supabaseOrigin + "/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      let data = [];
      if (url.pathname.endsWith("/token")) {
        data = session;
      } else if (url.pathname.endsWith("/user")) {
        data = user;
      } else if (url.pathname.endsWith("/ensure_actor")) {
        data = { id: actorId, display_name: "移动调查员", disabled: false };
      } else if (url.pathname.endsWith("/campaign_members")) {
        data = [
          {
            campaign_id: physicalCampaignId,
            role: "player",
            character_name: "林雾",
            job_title: "调查员",
            joined_at: new Date().toISOString(),
            campaign: {
              name: "灰雾港3D房",
              join_code: "PHYS01",
              status: "active",
              campaign_settings: { surface_mode: "physical" },
            },
          },
          {
            campaign_id: terminalCampaignId,
            role: "player",
            character_name: "林雾",
            job_title: "调查员",
            joined_at: new Date(Date.now() - 60_000).toISOString(),
            campaign: {
              name: "黑箱终端2D房",
              join_code: "TERM02",
              status: "active",
              campaign_settings: { surface_mode: "terminal" },
            },
          },
        ];
      } else if (url.pathname.endsWith("/get_gm_access")) {
        data = null;
      } else if (url.pathname.endsWith("/campaign_join_requests")) {
        data = [];
      } else if (url.pathname.endsWith("/get_veilboard")) {
        let bodyJson = {};
        try {
          bodyJson = req.postDataJSON() ?? {};
        } catch {}
        const cid = bodyJson.p_campaign_id;
        data = {
          notes: [],
          edges: [],
          clock: null,
          members: [
            { user_id: actorId, character_name: "林雾", role: "player" },
          ],
          surfaceMode: cid === terminalCampaignId ? "terminal" : "physical",
        };
      } else if (url.pathname.endsWith("/get_campaign_sheets")) {
        data = { ok: true, rule_system: "generic", sheets: [] };
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    });

    const page = await context.newPage();
    observe(page, name);
    // Pre-seed last-room pointing to the 3D physical room to verify auto-enter is cancelled
    await page.addInitScript(
      ({ key, val }) => {
        try {
          localStorage.setItem(key, val);
        } catch {}
      },
      {
        key: `veilboard:last-room:${actorId}`,
        val: physicalCampaignId,
      },
    );

    await page.goto(`${base}/`);
    await page.getByRole("button", { name: /^(入座台面|登录)$/ }).waitFor();
    await page.getByLabel("账号", { exact: true }).fill("mobile_pl");
    await page
      .getByLabel("密码", { exact: true })
      .fill("test password for fixture only");
    await page.getByRole("button", { name: /^(入座台面|登录)$/ }).click();

    // Must remain on RoomLobby (auto-enter into 3D room cancelled)
    await page.locator(".tray-lobby-stage").waitFor();
    const physicalBtn = page
      .locator(".tray-room-list button")
      .filter({ hasText: "灰雾港3D房" });
    await physicalBtn.waitFor();
    await physicalBtn.locator(".tray-webgpu-compat-badge").waitFor();
    assert.equal(
      await page.locator(".mobile-webgpu-gate").count(),
      0,
      "应停留在房间大厅，不应自动跳入 3D 房间",
    );

    // Click physical 3D room -> render MobileWebGpuUnsupportedView & ZERO .fallback-board
    await physicalBtn.click();
    await page
      .locator(".mobile-webgpu-gate[data-webgpu-gate-mode='unsupported']")
      .waitFor();
    assert.equal(
      await page.locator(".fallback-board").count(),
      0,
      "无 WebGPU 手机进入 3D 房绝不得回退到 .fallback-board",
    );
    await page.screenshot({ path: join(output, "s4-no-webgpu-gate.png") });

    // Return to lobby and enter terminal 2D room
    await page.getByRole("button", { name: "返回房间大厅", exact: true }).click();
    await page.locator(".tray-lobby-stage").waitFor();
    await page
      .locator(".tray-room-list button")
      .filter({ hasText: "黑箱终端2D房" })
      .click();
    await page.locator(".term-os-chassis.standalone-2d").waitFor();
    assert.equal(await page.locator(".mobile-webgpu-gate").count(), 0);
    assert.equal(await page.locator(".fallback-board").count(), 0);

    const rtDiag = await page.evaluate(
      () => window.__veilboardDiagnostics().boardRealtime,
    );
    assert.ok(rtDiag && rtDiag.activeChannelCount <= 1);

    checks.push({
      scenario: "S4: --disable-webgpu 取消自动进 3D 房、3D 房兼容标记、换浏览器引导页无 .fallback-board、返回可进 terminal 房",
      passed: true,
    });
    await context.close();
  }

  // Scenario 5: 844x390 touch + PL + terminal
  {
    const name = "S5-844x390-pl-terminal";
    const context = await gpuBrowser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&role=pl&surface=terminal`);

    await page.locator(".term-os-chassis.standalone-2d").waitFor();
    const consoleEl = page.locator(
      ".term-os-console[data-mobile-console-state='collapsed']",
    );
    await consoleEl.waitFor();
    assert.equal(
      await page.locator("#veil-dos-input").count(),
      0,
      "移动端终端默认折叠 DOS 输入行",
    );

    await page
      .locator(".term-os-nav")
      .getByRole("button", { name: "蓝图", exact: true })
      .click();
    await page.locator(".cad-map-window").waitFor();

    const cadMetrics = await page.evaluate(() => {
      const stage = document.querySelector(".cad-map-stage")?.getBoundingClientRect();
      const closeBtn = document
        .querySelector(".cad-map-close-btn")
        ?.getBoundingClientRect();
      return {
        viewportH: window.innerHeight,
        stageH: stage?.height ?? 0,
        closeW: closeBtn?.width ?? 0,
        closeH: closeBtn?.height ?? 0,
      };
    });
    assert.ok(
      cadMetrics.stageH >= cadMetrics.viewportH * 0.7,
      `Terminal CAD-MAP 净高应 >= 70%（实际 ${cadMetrics.stageH} / ${cadMetrics.viewportH}）`,
    );
    assert.ok(
      cadMetrics.closeW >= 44 && cadMetrics.closeH >= 44,
      `CAD-MAP 关闭按钮应 >= 44×44（实际 ${cadMetrics.closeW}×${cadMetrics.closeH}）`,
    );

    await page.screenshot({ path: join(output, "s5-terminal-cad-map.png") });
    await page.locator(".cad-map-close-btn").click();
    await page.locator(".cad-map-window").waitFor({ state: "hidden" });

    checks.push({
      scenario: "S5: 844×390 Terminal 满屏 standalone-2d、控制台默认折叠、CAD-MAP 净高 >= 70%",
      passed: true,
      cadStageRatio: Number(
        (cadMetrics.stageH / cadMetrics.viewportH).toFixed(3),
      ),
    });
    await context.close();
  }

  // Scenario 6: 844x390 touch + GM + physical (default lock -> temporary unlock -> reload re-locks)
  {
    const name = "S6-844x390-gm-unlock";
    const context = await gpuBrowser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&role=gm`);
    await waitForWebGpuScene(page);

    await page.locator("[data-mobile-more-btn='true']").click();
    await page.locator("[data-mobile-unlock-toggle='true']").waitFor();
    assert.equal(
      await page.locator("[data-mobile-create-note='true']").count(),
      0,
      "移动端 GM 默认应锁定新建便签",
    );
    assert.match(
      await page.locator("[data-mobile-unlock-toggle='true']").innerText(),
      /临时解锁编辑/,
    );

    await page.locator("[data-mobile-unlock-toggle='true']").click();
    await page.locator("[data-mobile-more-btn='true']").click();
    await page.locator("[data-mobile-create-note='true']").waitFor();
    assert.match(
      await page.locator("[data-mobile-unlock-toggle='true']").innerText(),
      /锁定编辑/,
    );

    await page.reload();
    await waitForWebGpuScene(page);
    await page.locator("[data-mobile-more-btn='true']").click();
    await page.locator("[data-mobile-unlock-toggle='true']").waitFor();
    assert.equal(
      await page.locator("[data-mobile-create-note='true']").count(),
      0,
      "刷新后移动端 GM 应自动回锁编辑",
    );

    checks.push({
      scenario: "S6: 844×390 GM 默认锁定编辑、临时解锁编辑生效、刷新后自动回锁",
      passed: true,
    });
    await context.close();
  }

  // Scenario 7: 844x390 touch + ?ui=desktop escape hatch
  {
    const name = "S7-844x390-ui-desktop-escape";
    const context = await gpuBrowser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&ui=desktop`);
    await waitForWebGpuScene(page);

    const deviceUi = await page.evaluate(
      () => document.documentElement.dataset.deviceUi,
    );
    assert.equal(deviceUi, "desktop", "?ui=desktop 逃生舱应切回 desktop UI");
    assert.equal(
      await page.locator("[data-mobile-topbar='true']").count(),
      0,
      "桌面视图下不应渲染 MobileTopBar",
    );
    checks.push({
      scenario: "S7: 844×390 ?ui=desktop 逃生舱切回桌面布局",
      passed: true,
    });
    await context.close();
  }

  // Scenario 8: 844x390 touch + physical tactical map token drag / pointercancel / enemy pan degradation
  {
    const name = "S8-844x390-tactical-map-touch-tokens";
    const context = await gpuBrowser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    const cdp = await context.newCDPSession(page);
    await page.goto(`${base}/?demo=1&role=pl`);
    await waitForWebGpuScene(page);

    await page.locator("[data-mobile-pull-ring='true']").click();
    await page.locator(".tmap-stage.tmap-open.tmap-mobile-fullscreen").waitFor();
    await page.waitForFunction(
      () => (window.__veilboardDiagnostics()?.tacticalMap?.tokens?.length ?? 0) >= 2,
      null,
      { timeout: 10_000 },
    );

    const readMapState = () =>
      page.evaluate(() => {
        const canvas = document.querySelector(
          ".tmap-stage.tmap-mobile-fullscreen canvas.tmap-canvas",
        );
        const rect = canvas.getBoundingClientRect();
        const tm = window.__veilboardDiagnostics().tacticalMap;
        return {
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          viewport: tm.viewport,
          tokens: tm.tokens,
          lastBlockedNotice: tm.lastBlockedNotice,
        };
      });

    // 8a: Enemy token drag -> degrades to viewport pan + toast
    const stateBeforeEnemy = await readMapState();
    const enemyBefore = stateBeforeEnemy.tokens.find(
      (t) => t.id === "demo-tok-enemy",
    );
    assert.ok(enemyBefore, "应存在敌方演示棋子 demo-tok-enemy");
    const enemyClientX = stateBeforeEnemy.rect.left + enemyBefore.screenX;
    const enemyClientY = stateBeforeEnemy.rect.top + enemyBefore.screenY;
    await dispatchTouchDrag(
      cdp,
      enemyClientX,
      enemyClientY,
      enemyClientX + 95,
      enemyClientY + 18,
      { steps: 6, cancel: false },
    );
    await page.locator(".tmap-mobile-toast").waitFor();
    const toastText = await page.locator(".tmap-mobile-toast").innerText();
    assert.match(toastText, /该棋子未分配给你/);
    const stateAfterEnemy = await readMapState();
    const enemyAfter = stateAfterEnemy.tokens.find(
      (t) => t.id === "demo-tok-enemy",
    );
    assert.equal(enemyAfter.x, enemyBefore.x, "敌方棋子 X 不得移动");
    assert.equal(enemyAfter.y, enemyBefore.y, "敌方棋子 Y 不得移动");
    assert.ok(
      Math.abs(stateAfterEnemy.viewport.tx - stateBeforeEnemy.viewport.tx) >= 25,
      `拖动敌方棋子应降级为画布平移（Δtx=${stateAfterEnemy.viewport.tx - stateBeforeEnemy.viewport.tx}）`,
    );

    // 8b: Own token tap-select -> drag + pointercancel -> rollback
    const stateBeforeCancel = await readMapState();
    const ownBeforeCancel = stateBeforeCancel.tokens.find(
      (t) => t.id === "demo-tok-own",
    );
    assert.ok(ownBeforeCancel, "应存在己方演示棋子 demo-tok-own");
    const ownClientX1 = stateBeforeCancel.rect.left + ownBeforeCancel.screenX;
    const ownClientY1 = stateBeforeCancel.rect.top + ownBeforeCancel.screenY;
    await dispatchTouchTap(cdp, ownClientX1, ownClientY1, 35);
    await page.waitForTimeout(60);
    await dispatchTouchDrag(
      cdp,
      ownClientX1,
      ownClientY1,
      ownClientX1 + 85,
      ownClientY1 + 35,
      { steps: 6, cancel: true },
    );
    await page.waitForTimeout(80);
    const stateAfterCancel = await readMapState();
    const ownAfterCancel = stateAfterCancel.tokens.find(
      (t) => t.id === "demo-tok-own",
    );
    assert.equal(
      ownAfterCancel.x,
      ownBeforeCancel.x,
      "pointercancel 后己方棋子 X 应回滚",
    );
    assert.equal(
      ownAfterCancel.y,
      ownBeforeCancel.y,
      "pointercancel 后己方棋子 Y 应回滚",
    );

    // 8c: Own token drag + pointerup -> commit new world position
    const ownClientX2 = stateAfterCancel.rect.left + ownAfterCancel.screenX;
    const ownClientY2 = stateAfterCancel.rect.top + ownAfterCancel.screenY;
    await dispatchTouchDrag(
      cdp,
      ownClientX2,
      ownClientY2,
      ownClientX2 + 95,
      ownClientY2 + 40,
      { holdMs: 220, steps: 6, cancel: false },
    );
    await page.waitForTimeout(80);
    const stateAfterCommit = await readMapState();
    const ownAfterCommit = stateAfterCommit.tokens.find(
      (t) => t.id === "demo-tok-own",
    );
    const moveDist = Math.hypot(
      ownAfterCommit.x - ownAfterCancel.x,
      ownAfterCommit.y - ownAfterCancel.y,
    );
    assert.ok(
      moveDist >= 20,
      `拖动己方棋子松手后应提交新坐标（实际位移 ${moveDist.toFixed(1)}）`,
    );

    checks.push({
      scenario: "S8: 844×390 战术地图触控（敌方棋子降级平移+提示、己方 pointercancel 回滚、己方拖动提交）",
      passed: true,
      ownTokenMoveDist: Number(moveDist.toFixed(1)),
    });
    await context.close();
  }

  // Scenario 9: 844x390 touch + character sheet rapid stepper clicks (no bounce-back, >= 44x44)
  {
    const name = "S9-844x390-sheet-steppers";
    const context = await gpuBrowser.newContext({
      viewport: { width: 844, height: 390 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&role=pl`);
    await waitForWebGpuScene(page);

    await page
      .locator(".mobile-topbar-right")
      .getByRole("button", { name: "角色卡", exact: true })
      .click();
    await page
      .getByRole("button", { name: "查阅角色证件：林探员", exact: true })
      .click();
    await page.locator("[data-sheet-detail]").waitFor();

    // Verify card & core toggles collapsed by default
    const togglesExpanded = await page
      .locator(".mobile-sheet-collapse-toggle")
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-expanded")));
    assert.ok(togglesExpanded.length >= 2, "移动端角色卡应折叠证件预览与基础档案");
    assert.ok(
      togglesExpanded.every((v) => v === "false"),
      `证件预览与基础档案应默认折叠（实际 ${JSON.stringify(togglesExpanded)}）`,
    );

    const firstStepper = page.locator("[data-sheet-detail] .sheet-attr-stepper").first();
    const plusBtn = firstStepper.locator("button.sheet-step-btn").last();
    const valSpan = firstStepper.locator(".sheet-attr-val");
    await plusBtn.waitFor();

    const btnRect = await plusBtn.boundingBox();
    assert.ok(
      btnRect && btnRect.width >= 44 && btnRect.height >= 44,
      `步进按钮应 >= 44×44px（实际 ${btnRect?.width}×${btnRect?.height}）`,
    );

    const readVal = async () =>
      Number.parseInt((await valSpan.textContent()) ?? "0", 10);
    const initialVal = await readVal();

    const t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      await plusBtn.click();
    }
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 1500, `连点 5 次应在快速窗口内完成（实际 ${elapsed}ms）`);

    const immediateVal = await readVal();
    assert.equal(
      immediateVal,
      initialVal + 5,
      `连点 5 次后立即读值应为 ${initialVal + 5}（实际 ${immediateVal}）`,
    );

    await page.waitForTimeout(650);
    const settledVal = await readVal();
    assert.equal(
      settledVal,
      initialVal + 5,
      `落盘后不得发生数值回跳（期望 ${initialVal + 5}，实际 ${settledVal}）`,
    );

    checks.push({
      scenario: "S9: 844×390 角色卡折叠默认收起、步进钮 >= 44×44px、连点 5 次无数值回跳",
      passed: true,
      initialVal,
      settledVal,
    });
    await context.close();
  }

  // Scenario 10: Desktop non-touch 390x844 cross-check
  {
    const name = "S10-desktop-nontouch-390x844";
    const context = await gpuBrowser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: false,
      isMobile: false,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    observe(page, name);
    await page.goto(`${base}/?demo=1&fallback=1`);
    await page
      .getByRole("button", { name: "便签：灰雾港 · 第七夜", exact: true })
      .waitFor();

    const desktopCheck = await page.evaluate(() => ({
      deviceUi: document.documentElement.dataset.deviceUi,
      mobileTopbars: document.querySelectorAll("[data-mobile-topbar='true']").length,
      fallbackBoards: document.querySelectorAll(".fallback-board").length,
    }));
    assert.deepEqual(desktopCheck, {
      deviceUi: "desktop",
      mobileTopbars: 0,
      fallbackBoards: 1,
    });

    checks.push({
      scenario: "S10: 桌面非触控 390×844 交叉抽检保持 data-device-ui=desktop 且保留 2D 回退桌面",
      passed: true,
    });
    await context.close();
  }

  assert.deepEqual(errors, [], `检测到运行期错误：\n${errors.join("\n")}`);
  await writeFile(
    join(output, "results.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors, output }, null, 2));
} finally {
  await gpuBrowser.close();
  await noGpuBrowser.close();
  if (ownedServer) {
    await ownedServer.close();
  }
}
