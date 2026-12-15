import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

const base = process.env.BASE_URL ?? "http://127.0.0.1:5188";
const output = process.env.OUTPUT_DIR ?? join(tmpdir(), "openveil-map-dice");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : process.platform === "darwin"
      ? {
          executablePath:
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        }
      : { channel: "chromium-headless-shell" }),
});
const errors = [];
const checks = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/?demo=1&fallback=1`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "投骰", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "投掷骰子", exact: true });
  await dialog.waitFor();
  assert.equal(await page.locator(".tray-overlay-stage.over-map").count(), 0);
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  checks.push("普通台面保留原样");

  await page.keyboard.press("m");
  const map = page.getByRole("region", { name: "战术地图桌面", exact: true });
  await map.waitFor();
  await map.getByRole("button", { name: "投骰", exact: true }).click();
  await dialog.waitFor();
  assert.equal(await page.locator(".tray-overlay-stage.over-map").count(), 1);
  const inspectContrast = () =>
    dialog.evaluate((element) => {
      const panel = getComputedStyle(element);
      const stage = getComputedStyle(element.parentElement);
      const background = panel.backgroundColor.match(/[\d.]+/g).map(Number);
      const luminance = (color) => {
        const linear = color.slice(0, 3).map((value) => {
          const channel = value / 255;
          return channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
      };
      const samples = [
        ...element.querySelectorAll(
          "h2, .tray-form-field > span, input, .tray-chip, .tray-primary-btn, .dice-history-empty",
        ),
      ].map((node) => {
        const style = getComputedStyle(node);
        const color = style.color.match(/[\d.]+/g).map(Number);
        const ownBackground = style.backgroundColor
          .match(/[\d.]+/g)
          .map(Number);
        const resolvedBackground =
          ownBackground.length === 3 || ownBackground[3] === 1
            ? ownBackground
            : background;
        const foregroundLuma = luminance(color);
        const backgroundLuma = luminance(resolvedBackground);
        return {
          text: node.textContent || node.getAttribute("placeholder"),
          ratio:
            (Math.max(foregroundLuma, backgroundLuma) + 0.05) /
            (Math.min(foregroundLuma, backgroundLuma) + 0.05),
        };
      });
      const placeholder = element.querySelector("input[placeholder]");
      const placeholderColor = getComputedStyle(placeholder, "::placeholder")
        .color.match(/[\d.]+/g)
        .map(Number);
      const placeholderBackground = getComputedStyle(placeholder)
        .backgroundColor.match(/[\d.]+/g)
        .map(Number);
      const placeholderRatio =
        (luminance(placeholderColor) + 0.05) /
        (luminance(placeholderBackground) + 0.05);
      return {
        background,
        opacity: stage.opacity,
        blend: stage.mixBlendMode,
        samples,
        placeholderRatio,
      };
    });
  for (const tone of ["dark", "light"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.trayTone = value;
    }, tone);
    const contrast = await inspectContrast();
    assert.ok(
      contrast.background.length === 3 || contrast.background[3] === 1,
      "底板必须不透明",
    );
    assert.equal(contrast.opacity, "1");
    assert.equal(contrast.blend, "normal");
    for (const sample of contrast.samples)
      assert.ok(sample.ratio >= 4.5, `${sample.text}: ${sample.ratio}`);
    assert.ok(contrast.placeholderRatio >= 4.5);
    checks.push(`${tone} 台面：文字与占位符对比度均达到 4.5:1`);
  }
  await page.screenshot({ path: join(output, "01-white-scroll-dice.png") });
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 800;
    const context = canvas.getContext("2d");
    context.fillStyle = "#efe8d4";
    context.fillRect(0, 0, 1200, 800);
    context.strokeStyle = "#294b36";
    context.lineWidth = 5;
    context.font = "24px serif";
    context.fillStyle = "#294b36";
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        context.strokeRect(col * 220 + 30, row * 180 + 30, 170, 130);
        context.fillText(
          `ROOM ${row * 5 + col + 1}`,
          col * 220 + 44,
          row * 180 + 78,
        );
      }
    }
    const scene = {
      id: "dice-contrast-fixture",
      title: "对比度测试地图",
      subtitle: "",
      folder: "上传地图",
      systemTag: "Custom",
      width: 1200,
      height: 800,
      playerSrc: canvas.toDataURL(),
      items: [],
      fogEnabled: false,
      fogShapes: [],
      grid: {
        type: "square",
        sizePx: 50,
        offsetX: 0,
        offsetY: 0,
        unitPerCell: 5,
        unitLabel: "ft",
        color: "#294b36",
        opacity: 0.28,
        measurement: "chebyshev",
      },
    };
    localStorage.setItem(
      "veilboard:tactical-maps:v2:local-demo",
      JSON.stringify({ scenes: [scene], activeSceneId: scene.id }),
    );
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.keyboard.press("m");
  await map.getByRole("button", { name: "投骰", exact: true }).click();
  await dialog.waitFor();
  const mapContrast = await inspectContrast();
  for (const sample of mapContrast.samples) assert.ok(sample.ratio >= 4.5);
  await page.screenshot({ path: join(output, "02-map-dice.png") });
  checks.push("地图图案不透过底板干扰文字");
  await dialog.locator("input").first().fill("1d6");
  await dialog.getByRole("button", { name: "投掷", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await map.isVisible(), true);
  await map.getByRole("button", { name: "投骰", exact: true }).click();
  await dialog.getByRole("region", { name: "本次会话投骰记录" }).waitFor();
  await page.waitForFunction(
    () => document.querySelectorAll(".dice-history-item").length > 0,
  );
  const countBefore = await page.locator(".dice-history-item").count();
  await page.screenshot({ path: join(output, "03-dice-history.png") });
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await map.getByRole("button", { name: "投骰", exact: true }).click();
  await dialog.waitFor();
  assert.equal(await page.locator(".dice-history-item").count(), countBefore);
  checks.push("投掷后白幕保持打开，关闭重开不重投");
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await dialog.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 391);
  await page.screenshot({ path: join(output, "04-phone-dice.png") });
  checks.push("手机浮层边界正常");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, errors, screenshots: output }, null, 2));
} finally {
  await browser.close();
}
