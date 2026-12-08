import { chromium } from "playwright-core";
import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { packBakedPMREM } from "../src/engine/bakedPMREM.js";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu"],
});

try {
  const page = await browser.newPage();
  const origin = process.env.BASE_URL ?? "http://127.0.0.1:5188";
  await page.route("**/pmrem-bake", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><canvas></canvas>" }));
  await page.goto(`${origin}/pmrem-bake`);
  const atlas = await page.evaluate(async () => {
    const { Renderer } = await import("/src/engine/renderer.js");
    const { createPMREM, loadGainMap } = await import("/src/engine/pmrem.js");
    const { ENVIRONMENT_GAINMAP } = await import("/src/shared/sceneAssets.js");
    const renderer = await Renderer.create(document.querySelector("canvas"));
    const device = renderer.device;
    device.pushErrorScope("validation");
    const source = await loadGainMap(renderer, ENVIRONMENT_GAINMAP);
    const { target, maxMip } = createPMREM(renderer, source.texture);
    const { width, height } = target;
    const rowBytes = width * 8;
    const bytesPerRow = Math.ceil(rowBytes / 256) * 256;
    const buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: renderer.ensureTarget(target).colors[0] }, { buffer, bytesPerRow }, [width, height]);
    device.queue.submit([encoder.finish()]);
    const error = await device.popErrorScope();
    if (error) throw new Error(error.message);
    await buffer.mapAsync(GPUMapMode.READ);
    const pixels = new Uint8Array(rowBytes * height);
    const data = new Uint8Array(buffer.getMappedRange());
    for (let row = 0; row < height; row++) {
      pixels.set(data.subarray(row * bytesPerRow, row * bytesPerRow + rowBytes), row * rowBytes);
    }
    buffer.destroy();
    target.dispose();
    source.dispose();
    renderer.dispose();
    let bytes = "";
    for (let index = 0; index < pixels.length; index += 16384) {
      bytes += String.fromCharCode(...pixels.subarray(index, index + 16384));
    }
    return { width, height, maxMip, base64: btoa(bytes) };
  });
  const output = process.argv[2] ?? "public/textures/environment/optimized/dikhololo_night_1k.pmrem";
  const compressed = gzipSync(packBakedPMREM(atlas.width, atlas.height, atlas.maxMip, Buffer.from(atlas.base64, "base64")), { level: 9 });
  await writeFile(output, compressed);
  console.log(`${output} (${atlas.width} × ${atlas.height}, ${compressed.length} bytes)`);
} finally {
  await browser.close();
}
