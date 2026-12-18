import { chromium } from "playwright-core";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const base = process.env.BASE_URL ?? "http://127.0.0.1:5188";
const width = Number(process.env.VIEW_WIDTH ?? 1440);
const height = Number(process.env.VIEW_HEIGHT ?? 900);
const deviceScaleFactor = Number(process.env.VIEW_DPR ?? 2);
const presetId = process.env.LIGHTING_PRESET ?? "afternoon";
const reducedMotion = process.env.REDUCED_MOTION === "1" ? "reduce" : "no-preference";
const scenario = process.env.PROFILE_SCENARIO ?? "idle";
const exercise = ["burn", "lightbox", "themes", "stress", "damage-compare"].includes(scenario);
const pinDpr = process.env.PIN_DPR === "1";
const forceFullDamage = process.env.FORCE_FULL_DAMAGE === "1";
const forceSingleDamage = process.env.FORCE_SINGLE_DAMAGE === "1";
const forceGreedyDamage = process.env.FORCE_GREEDY_DAMAGE === "1";
const fixedStressSteps = scenario === "stress" ? Number(process.env.FIXED_STRESS_STEPS ?? 0) : 0;
const expectBakedPMREM = process.env.EXPECT_BAKED_PMREM === "1";
const expectFallbackPMREM = process.env.EXPECT_FALLBACK_PMREM === "1";
const compareCropTop = Number(process.env.COMPARE_CROP_TOP_PX ?? 0);
assert.ok(Number.isInteger(fixedStressSteps) && fixedStressSteps >= 0 && fixedStressSteps <= 600);
assert.ok(!(expectBakedPMREM && expectFallbackPMREM));
assert.ok(Number.isInteger(compareCropTop) && compareCropTop >= 0);
const sceneOnly = process.env.SCENE_ONLY === "1";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--enable-unsafe-webgpu"],
});

async function profile() {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, reducedMotion });
  if (expectFallbackPMREM) await page.route("**/*.pmrem", (route) => route.abort());
  if (exercise || pinDpr || sceneOnly || forceFullDamage || forceSingleDamage) {
    await page.route("**/src/scene/CounterScene.js*", async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      if (exercise || sceneOnly || forceFullDamage || forceSingleDamage) {
        assert.ok(body.includes("return scene;"), "Use the Vite development server for render exercises");
        body = body.replace("return scene;", "window.profileScene = scene; return scene;");
      }
      if (pinDpr) {
        assert.ok(body.includes("if (next != null) app.setDpr(next);"), "Use the Vite development server to pin DPR");
        body = body.replace("if (next != null) app.setDpr(next);", "");
      }
      await route.fulfill({ response, body });
    });
  }
  if (forceGreedyDamage) {
    await page.route("**/src/engine/renderDamage.js*", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      const guard = "if (!needsPartition) return baseline;";
      assert.ok(body.includes(guard), "Use the Vite development server to select greedy damage packing");
      await route.fulfill({ response, body: body.replace(guard, "return baseline;") });
    });
  }
  const fixturePath = process.env.FIXTURE_PATH;
  if (scenario === "stress") assert.ok(fixturePath, "Set FIXTURE_PATH for the stress scenario");
  if (fixturePath) {
    const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
    if (scenario === "stress") {
      const template = fixture.notes[0];
      fixture.notes = Array.from({ length: 30 }, (_, index) => ({
        ...template, id: `stress-${index}`, title: `线索 ${index + 1}`, cardStyle: "note",
        x: (index % 6 - 2.5) * 0.15, y: (Math.floor(index / 6) - 2) * 0.135,
        layer: index + 1, rotation: (index % 5 - 2) * 1.5,
      }));
      fixture.edges = Array.from({ length: 15 }, (_, index) => ({
        id: `stress-edge-${index}`, fromNoteId: `stress-${index * 2}`, toNoteId: `stress-${index * 2 + 1}`,
        label: "", color: "#b83227", style: "rope",
      }));
    }
    await page.addInitScript((value) => localStorage.setItem("veilboard:demo:local-demo", value), JSON.stringify(fixture));
  }
  await page.addInitScript((preset) => {
    localStorage.setItem("veilboard:lighting:last", JSON.stringify({ presetId: preset }));
  }, presetId);
  await page.addInitScript(() => {
    const probe = (window.renderProbe = { active: false, validation: [], frames: [], pending: [], textureBytes: 0, peakTextureBytes: 0, environmentTextures: [] });
    if (!window.GPUQueue) return;
    const sizes = new WeakMap();
    const createTexture = GPUDevice.prototype.createTexture;
    GPUDevice.prototype.createTexture = function (descriptor) {
      if (/PMREM|gainmap/.test(descriptor.label ?? "")) probe.environmentTextures.push(descriptor.label);
      const texture = createTexture.call(this, descriptor);
      const bytesPerPixel = { r8unorm: 1, rg8unorm: 2, rgba16float: 8, rgba32float: 16 };
      let bytes = 0;
      for (let level = 0; level < texture.mipLevelCount; level++) {
        bytes += Math.max(1, texture.width >> level) * Math.max(1, texture.height >> level);
      }
      bytes *= texture.depthOrArrayLayers * texture.sampleCount * (bytesPerPixel[texture.format] ?? 4);
      sizes.set(texture, bytes);
      probe.textureBytes += bytes;
      probe.peakTextureBytes = Math.max(probe.peakTextureBytes, probe.textureBytes);
      return texture;
    };
    const destroy = GPUTexture.prototype.destroy;
    GPUTexture.prototype.destroy = function (...args) {
      probe.textureBytes -= sizes.get(this) ?? 0;
      sizes.delete(this);
      return destroy.apply(this, args);
    };
    const passLabels = new WeakMap();
    const frameLabels = new WeakMap();
    let writes = 0;
    const begin = GPUCommandEncoder.prototype.beginRenderPass;
    GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
      if (probe.active) {
        if (!passLabels.has(this)) passLabels.set(this, []);
        passLabels.get(this).push(descriptor.label || "unlabeled");
      }
      return begin.call(this, descriptor);
    };
    const finish = GPUCommandEncoder.prototype.finish;
    GPUCommandEncoder.prototype.finish = function (...args) {
      const buffer = finish.apply(this, args);
      if (probe.active) frameLabels.set(buffer, passLabels.get(this) ?? []);
      return buffer;
    };
    const writeBuffer = GPUQueue.prototype.writeBuffer;
    GPUQueue.prototype.writeBuffer = function (...args) {
      if (probe.active) writes++;
      return writeBuffer.apply(this, args);
    };
    const submit = GPUQueue.prototype.submit;
    GPUQueue.prototype.submit = function (buffers) {
      const result = submit.call(this, buffers);
      if (probe.active) {
        const labels = buffers.flatMap((buffer) => frameLabels.get(buffer) ?? []);
        const time = performance.now();
        const post = window.profileScene?.ctx.post;
        const frame = { labels, writes, completionMs: null,
          coverage: post?.interactionCoverage ?? null, regionCount: post?.interactionRegionCount ?? null };
        writes = 0;
        probe.frames.push(frame);
        probe.pending.push(this.onSubmittedWorkDone().then(() => {
          frame.completionMs = performance.now() - time;
        }));
      }
      return result;
    };
    const requestDevice = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      probe.adapter = { vendor: this.info.vendor, architecture: this.info.architecture };
      const device = await requestDevice.apply(this, args);
      device.addEventListener("uncapturederror", (event) => probe.validation.push(event.error.message));
      return device;
    };
  });
  page.on("pageerror", (error) => console.error(error));
  await page.goto(`${base}/?demo=1`);
  await page.waitForFunction(
    () => (window.__veilboardDiagnostics?.()?.scene?.cards?.length ?? 0) >= 4,
    null,
    { timeout: 30_000 },
  );
  if (sceneOnly) {
    await page.evaluate(() => {
      const scene = window.profileScene;
      if (scene?.surfaceMenu) {
        scene.surfaceMenu.object.visible = false;
        scene.app.invalidate();
      }
    });
  }
  await page.waitForTimeout(Number(process.env.WARMUP_MS ?? 5000));
  if (forceFullDamage) {
    await page.evaluate(() => {
      const scene = window.profileScene;
      scene.ctx.post.interactionDamage.update = () => null;
      const renderer = scene.app.renderer;
      const renderShadow = renderer.renderShadow.bind(renderer);
      renderer.renderShadow = (world, light, options) => renderShadow(world, light, { ...options, localShadows: false });
    });
  }
  if (forceSingleDamage) {
    await page.evaluate(() => {
      const tracker = Object.getPrototypeOf(window.profileScene.ctx.post.interactionDamage);
      const update = tracker.update;
      const collapse = (boxes) => boxes.length ? [boxes.slice(1).reduce((all, box) => all.union(box), boxes[0].clone())] : [];
      tracker.update = function (...args) {
        const changes = update.apply(this, args);
        if (changes) {
          changes.geometry = collapse(changes.geometry);
          changes.casters = collapse(changes.casters);
        }
        return changes;
      };
    });
  }
  if (scenario === "damage-compare") {
    const comparisons = await page.evaluate(async () => {
      const scene = window.profileScene;
      const app = scene.app;
      const renderer = app.renderer;
      const post = scene.ctx.post;
      app.stop();
      if (post.beauty.samples !== 1) throw new Error("Test damage at more than six million pixels");
      const bytesPerRow = Math.ceil(app.canvas.width * 4 / 256) * 256;
      const size = [app.canvas.width, app.canvas.height];
      const draw = async (full = false) => {
        if (full) {
          post.interactionDamage.reset();
          const shadow = renderer.shadowMaps.get(scene.keyLight);
          shadow?.damage.reset();
          if (shadow) shadow.inputs.previous = [];
        }
        const buffer = renderer.device.createBuffer({
          size: bytesPerRow * app.canvas.height,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        try {
          scene.pins?.sync();
          renderer.beginFrame();
          post.render(app.scene, app.camera, null, { allowInteraction: true });
          renderer.encoder.copyTextureToBuffer({ texture: renderer.context.getCurrentTexture() },
            { buffer, bytesPerRow }, size);
          renderer.endFrame();
          await buffer.mapAsync(GPUMapMode.READ);
          return { pixels: new Uint8Array(buffer.getMappedRange()).slice(), coverage: post.interactionCoverage,
            regionCount: post.interactionRegionCount };
        } finally {
          buffer.destroy();
        }
      };
      const cases = [];
      const compare = async (name) => {
        const local = await draw();
        const full = await draw(true);
        let differentPixels = 0;
        let maxDelta = 0;
        for (let y = 0; y < size[1]; y++) {
          for (let x = 0; x < size[0]; x++) {
            const index = y * bytesPerRow + x * 4;
            const delta = Math.max(
              Math.abs(local.pixels[index] - full.pixels[index]),
              Math.abs(local.pixels[index + 1] - full.pixels[index + 1]),
              Math.abs(local.pixels[index + 2] - full.pixels[index + 2]),
            );
            if (delta > 0) differentPixels++;
            maxDelta = Math.max(maxDelta, delta);
          }
        }
        cases.push({ name, coverage: local.coverage, regionCount: local.regionCount,
          referenceCoverage: full.coverage, differentPixels, maxDelta });
      };
      await draw(true);
      const card = [...scene.field.cards.values()][0];
      card.dragTo(card.aim.x + 0.22, card.aim.z + 0.07);
      for (let index = 0; index < 4; index++) {
        card.frame(1 / 60);
        scene.rope.frame(1 / 60);
      }
      await compare("dragged card and linked rope");
      card.object.visible = false;
      await compare("removed card and shadow");
      scene.dice.throw({ id: "damage-die", formula: "1d6", result: { dice: [{ sides: 6, value: 4 }], total: 4 } });
      await draw(true);
      scene.dice.frame(1 / 60);
      await compare("rolling die");
      scene.dice.clear(true);
      scene.dice.throw({ id: "damage-separated", formula: "2d6", result: { dice: [{ sides: 6, value: 4 }, { sides: 6, value: 2 }], total: 6 } });
      const { layout, floorY } = scene.ctx.counter.get();
      const [left, right] = scene.dice.dice.map((die) => die.group);
      left.position.set(-layout.indentWidth * 0.41, floorY + 0.15, -layout.indentHeight * 0.38);
      right.position.set(layout.indentWidth * 0.41, floorY + 0.15, layout.indentHeight * 0.37);
      await draw(true);
      left.position.x += 0.11;
      right.position.z -= 0.09;
      left.rotation.y += 0.28;
      right.rotation.x += 0.2;
      await compare("separated dice");
      return cases;
    });
    const validation = await page.evaluate(() => [...new Set(window.renderProbe.validation)]);
    console.log(JSON.stringify({ comparisons, validation }, null, 2));
    assert.deepEqual(validation, []);
    for (const { name, coverage, referenceCoverage, maxDelta } of comparisons) {
      assert.ok(coverage > 0 && coverage <= 0.6, `${name} did not use a local region`);
      assert.equal(referenceCoverage, 1);
      assert.ok(maxDelta <= 1, `${name} differs from full rendering by ${maxDelta} levels`);
    }
    assert.ok(comparisons.at(-1).regionCount >= 2, "Separated dice should use multiple scissor regions");
    return;
  }
  if (scenario === "burn") {
    await page.evaluate(() => {
      const scene = window.profileScene;
      const notes = [...scene.field.cards.values()].map((card) => card.note);
      const note = notes[0];
      scene.sync({ notes: [{ ...note, burn: { mode: "burning", topology: "corner", progress: 0.55,
        origin: [0.86, 0.16], seed: 42, glowIntensity: 2.8 } }, ...notes.slice(1)], edges: [], clock: null });
    });
  } else if (scenario === "lightbox") {
    await page.evaluate(() => {
      const plot = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#819fa0"/><circle cx="320" cy="200" r="126" fill="#e9bf74"/></svg>`;
      window.profileScene.setNoteProjection({ active: true, items: [{ id: "render-probe", url: `data:image/svg+xml,${encodeURIComponent(plot)}` }] });
    });
    await page.waitForFunction(() => [...window.profileScene.projection.slides.values()].some((slide) => slide.loaded));
    await page.evaluate(() => window.profileScene.openProjectionLightbox(0));
  } else if (scenario === "stress") {
    await page.evaluate((fixedSteps) => {
      if (fixedSteps) window.profileScene.app.stop();
      window.profileScene.dice.throw({
        id: "stress-roll", formula: "6d6", result: { dice: [1, 2, 3, 4, 5, 6].map((value) => ({ sides: 6, value })), total: 21 },
      });
    }, fixedStressSteps);
    await page.waitForFunction(() => window.profileScene.dice.dice.length === 6);
  }
  const measurement = page.evaluate(async (fixedSteps) => {
    const probe = window.renderProbe;
    probe.active = true;
    const start = performance.now();
    if (fixedSteps) {
      const app = window.profileScene.app;
      const delta = 1 / 60;
      for (let step = 0; step < fixedSteps; step++) {
        const timestamp = await new Promise(requestAnimationFrame);
        app.clock.elapsedTime += delta;
        app.clock.delta = delta;
        app.frame++;
        app.renderer.time = app.clock.elapsedTime;
        app.renderer.beginFrame();
        for (const { callback } of app.subscribers) callback(app, delta, timestamp);
        app.renderer.endFrame();
      }
    } else {
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    const seconds = (performance.now() - start) / 1000;
    probe.active = false;
    await Promise.all(probe.pending);
    const stats = window.__veilboardDiagnostics();
    const canvas = document.querySelector("#scene-root canvas");
    const renderInfo = stats?.render ?? {};
    const labels = Object.create(null);
    for (const frame of probe.frames) {
      for (const label of frame.labels) labels[label] = (labels[label] ?? 0) + 1;
    }
    const timings = probe.frames.map((frame) => frame.completionMs).sort((a, b) => a - b);
    const average = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const interactions = probe.frames.filter((frame) => frame.coverage !== null);
    return {
      adapter: probe.adapter,
      drawingBuffer: [canvas.width, canvas.height],
      samples: renderInfo.samples ?? null,
      activeTextureBytes: renderInfo.activeTextureBytes ?? null,
      peakTextureBytes: renderInfo.peakTextureBytes ?? null,
      bufferCount: renderInfo.bufferCount ?? null,
      bindGroupCount: renderInfo.bindGroupCount ?? null,
      lastSubmitPasses: renderInfo.lastSubmitPasses ?? null,
      localHitCount: renderInfo.localHitCount ?? null,
      localFallbackCount: renderInfo.localFallbackCount ?? null,
      lastLocalFallbackReason: renderInfo.lastLocalFallbackReason ?? null,
      activeNoteLoopCount: renderInfo.activeNoteLoopCount ?? null,
      submits: probe.frames.length,
      submitsPerSecond: probe.frames.length / seconds,
      averagePassesPerSubmit: average(probe.frames.map((frame) => frame.labels.length)),
      averageWritesPerSubmit: average(probe.frames.map((frame) => frame.writes)),
      queueCompletionMs: { median: timings[Math.floor(timings.length / 2)], average: average(timings) },
      interaction: interactions.length ? {
        frames: interactions.length,
        localFrames: interactions.filter((frame) => frame.regionCount > 0).length,
        multiRegionFrames: interactions.filter((frame) => frame.regionCount > 1).length,
        fullFrames: interactions.filter((frame) => frame.coverage === 1).length,
        averageCoverage: average(interactions.map((frame) => frame.coverage)),
      } : undefined,
      labels,
      explicitTextureMiB: { live: probe.textureBytes / 1048576, peak: probe.peakTextureBytes / 1048576 },
      render: stats.render,
      validation: [...new Set(probe.validation)],
      environmentTextures: probe.environmentTextures,
    };
  }, fixedStressSteps);
  if (scenario === "drag") {
    const card = await page.evaluate(() => window.__veilboardDiagnostics().cards[1]);
    await page.mouse.move(card.x, card.y);
    await page.mouse.down();
    for (let step = 0; step < 30; step++) {
      await page.mouse.move(card.x + Math.sin(step / 4) * 100, card.y + Math.sin(step / 8) * 40);
      await page.waitForTimeout(45);
    }
    await page.mouse.up();
  } else if (scenario === "zoom") {
    await page.mouse.move(width / 2, height / 2);
    for (let step = 0; step < 24; step++) {
      await page.mouse.wheel(0, step % 8 < 4 ? -90 : 90);
      await page.waitForTimeout(75);
    }
  }
  const report = await measurement;
  report.scenario = scenario;
  if (scenario === "stress") {
    report.items = await page.evaluate(() => ({
      cards: window.profileScene.field.cards.size,
      pins: window.profileScene.pins.object.instanceDamage.size,
      ropes: window.profileScene.rope.links.size,
      ropeMaterials: window.profileScene.rope.stringMaterials.size,
      dice: window.profileScene.dice.dice.length,
    }));
    assert.deepEqual(report.items, { cards: 30, pins: 30, ropes: 15, ropeMaterials: 1, dice: 6 });
  }
  if (scenario === "themes") {
    report.themeSwitches = [];
    for (const presetId of ["plaster", "detective_brass", "forensic_lab", "obsidian_castle", "victorian_club"]) {
      const sample = await page.evaluate(async (preset) => {
        const start = performance.now();
        await window.profileScene.setSurfaceTheme({ presetId: preset }, { animate: false });
        return { requested: preset, elapsedMs: performance.now() - start };
      }, presetId);
      await page.waitForTimeout(550);
      Object.assign(sample, await page.evaluate(() => ({
        applied: window.__veilboardDiagnostics().surface.presetId,
        explicitTextureMiB: window.renderProbe.textureBytes / 1048576,
      })));
      assert.equal(sample.applied, presetId);
      report.themeSwitches.push(sample);
    }
    report.validation = await page.evaluate(() => [...new Set(window.renderProbe.validation)]);
  }
  if (pinDpr) assert.deepEqual(report.drawingBuffer, [Math.floor(width * deviceScaleFactor), Math.floor(height * deviceScaleFactor)]);
  if (process.env.EXPECT_PASS) assert.ok(report.labels[process.env.EXPECT_PASS], `Missing render pass: ${process.env.EXPECT_PASS}`);
  if (expectBakedPMREM) assert.deepEqual(report.environmentTextures, ["PMREM.cubeUv:baked"]);
  if (expectFallbackPMREM) {
    assert.ok(report.environmentTextures.some((label) => label.startsWith("PMREM.cubeUv:") && label !== "PMREM.cubeUv:baked"));
    assert.ok(!report.environmentTextures.includes("PMREM.cubeUv:baked"));
  }
  if (process.env.EXPECT_IDLE === "1") assert.equal(report.submits, 0);
  if (process.env.SCREENSHOT_PATH || process.env.COMPARE_SCREENSHOT) {
    const screenshot = await page.screenshot({
      path: process.env.SCREENSHOT_PATH,
      style: sceneOnly ? "#ui-root { visibility: hidden !important; }" : undefined,
    });
    if (process.env.COMPARE_SCREENSHOT) {
      const baseline = await readFile(process.env.COMPARE_SCREENSHOT);
      report.visual = await page.evaluate(async ([before, after, cropTop]) => {
        const decode = async (encoded) => {
          const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          if (cropTop >= image.height) throw new Error("Crop excludes the entire image");
          const pixels = context.getImageData(0, cropTop, image.width, image.height - cropTop);
          image.close();
          return pixels;
        };
        const [left, right] = await Promise.all([decode(before), decode(after)]);
        if (left.width !== right.width || left.height !== right.height) throw new Error("Image dimensions differ");
        let squaredError = 0;
        let ssim = 0;
        let blocks = 0;
        for (let y = 0; y < left.height; y += 8) {
          for (let x = 0; x < left.width; x += 8) {
            let count = 0, sumA = 0, sumB = 0, squareA = 0, squareB = 0, product = 0;
            for (let row = y; row < Math.min(y + 8, left.height); row++) {
              for (let col = x; col < Math.min(x + 8, left.width); col++) {
                const index = (row * left.width + col) * 4;
                const luminance = (data) => 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
                const a = luminance(left.data), b = luminance(right.data);
                for (let channel = 0; channel < 3; channel++) {
                  squaredError += (left.data[index + channel] - right.data[index + channel]) ** 2;
                }
                count++;
                sumA += a;
                sumB += b;
                squareA += a * a;
                squareB += b * b;
                product += a * b;
              }
            }
            const meanA = sumA / count, meanB = sumB / count;
            const varianceA = squareA / count - meanA ** 2, varianceB = squareB / count - meanB ** 2;
            const covariance = product / count - meanA * meanB;
            ssim += ((2 * meanA * meanB + 6.5025) * (2 * covariance + 58.5225)) /
              ((meanA ** 2 + meanB ** 2 + 6.5025) * (varianceA + varianceB + 58.5225));
            blocks++;
          }
        }
        return { ssim: ssim / blocks, psnrDb: squaredError === 0 ? "infinite" :
          10 * Math.log10(255 ** 2 * left.width * left.height * 3 / squaredError) };
      }, [baseline.toString("base64"), screenshot.toString("base64"), compareCropTop]);
    }
  }
  if (scenario === "lightbox" && report.render) {
    await page.evaluate(() => {
      window.profileScene.closeProjectionLightbox(true);
      window.profileScene.setNoteProjection({ active: false });
    });
    await page.waitForFunction(() => window.__veilboardDiagnostics().render.blur === 0);
    report.closedBlur = 0;
  }
  if (process.env.REPORT_PATH) await writeFile(process.env.REPORT_PATH, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.validation.length) process.exitCode = 1;
}

try {
  await profile();
} finally {
  await browser.close();
}
