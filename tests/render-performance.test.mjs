import test from "node:test";
import assert from "node:assert/strict";
import { Box3, Matrix4, Vector3 } from "../src/engine/math.js";
import { RenderInputs } from "../src/engine/renderInputs.js";
import { RenderDamage, interactionRegions, packDamageRegions, projectDamage, regionArea } from "../src/engine/renderDamage.js";
import { Float32BufferAttribute } from "../src/engine/geometry.js";
import { PerspectiveCamera } from "../src/engine/core/cameras.js";
import { UniformBlock, UniformLayout } from "../src/engine/uniforms.js";
import { SceneApp } from "../src/scene/runtime/app.js";
import { FRAME_BUSY, createRenderBudget, sampleRenderBudget } from "../src/shared/renderBudget.js";
import { Group } from "../src/engine/core.js";
import { decodeBakedPMREM, packBakedPMREM } from "../src/engine/bakedPMREM.js";
import { PinBatch } from "../src/scene/PinBatch.js";
import { RopeLinkLayer } from "../src/scene/RopeLinkLayer.js";
import { resolveDefaultSamples } from "../src/scene/post.js";
import { NOTE_TEXTURE_MAX_MIP_LEVELS, createNoteTexture } from "../src/features/polaroids/noteTexture.js";
import { IDB_BLOB_PREFIX, createTacticalMapStore } from "../src/features/map/mapStore.ts";
import { LocalBlobStoreError } from "../src/data/localBlobStore.ts";
import { MapCanvasEngine } from "../src/features/map/MapCanvasEngine.ts";
import { readRegisteredDiagnostics } from "../src/lib/diagnosticsRegistry.ts";

test("render cache invalidates for transforms, burn uniforms and texture edits", () => {
  const inputs = new RenderInputs();
  const matrixWorld = new Matrix4();
  const position = { version: 0 };
  const map = { version: 0 };
  const burn = { value: 0.1 };
  const items = [{
    object: { matrixWorld },
    geometry: { attributes: { position }, drawRange: { start: 0, count: 6 } },
    material: { alphaTest: 0.08, map, hooks: { uniforms: { burn } } },
  }];
  const compare = () => inputs.changed(items, [640, 480], "shadow");
  assert.equal(compare(), true);
  assert.equal(compare(), false);
  matrixWorld.elements[12] = 0.1;
  assert.equal(compare(), true);
  position.version++;
  assert.equal(compare(), true);
  burn.value = 0.2;
  assert.equal(compare(), true);
  map.version++;
  assert.equal(compare(), true);
  items.pop();
  assert.equal(compare(), true);
  assert.equal(compare(), false);
});

test("uniform writes skip unchanged values and repeat after disposal", () => {
  const previous = globalThis.GPUBufferUsage;
  globalThis.GPUBufferUsage = { UNIFORM: 1, COPY_DST: 2 };
  try {
    const writes = [];
    const device = {
      createBuffer: () => ({ destroy() {} }),
      queue: { writeBuffer: (_buffer, _offset, data) => writes.push([...data]) },
    };
    const block = new UniformBlock(new UniformLayout("test", [["opacity", "f32"]]));
    block.set("opacity", 0.5);
    block.upload(device, "test");
    block.set("opacity", 0.5);
    block.upload(device, "test");
    block.set("opacity", 0.25);
    block.upload(device, "test");
    block.destroy();
    block.upload(device, "test");
    assert.deepEqual(writes.map(([value]) => value), [0.5, 0.25, 0.25]);
  } finally {
    globalThis.GPUBufferUsage = previous;
  }
});

test("demand frame loop coalesces wakes and stops when idle or hidden", (context) => {
  const queued = new Map();
  let nextId = 0;
  const previousRequest = globalThis.requestAnimationFrame;
  const previousCancel = globalThis.cancelAnimationFrame;
  context.after(() => {
    globalThis.requestAnimationFrame = previousRequest;
    globalThis.cancelAnimationFrame = previousCancel;
  });
  globalThis.requestAnimationFrame = (callback) => {
    queued.set(++nextId, callback);
    return nextId;
  };
  globalThis.cancelAnimationFrame = (id) => queued.delete(id);
  const app = Object.assign(Object.create(SceneApp.prototype), {
    frameloop: "demand", raf: null, clock: { oldTime: null },
    advance: context.mock.fn(), shouldContinue: () => false,
  });
  app.start();
  app.invalidate();
  assert.equal(queued.size, 1);
  const [id, frame] = queued.entries().next().value;
  queued.delete(id);
  frame(100);
  assert.equal(app.advance.mock.callCount(), 1);
  assert.equal(queued.size, 0);
  app.invalidate();
  app.setFrameloop("never");
  app.invalidate();
  assert.equal(queued.size, 0);
  app.setFrameloop("demand");
  assert.equal(queued.size, 1);
});

test("ScenePost defaults to samples=1 across all resolutions with ?msaa=4 debug override", () => {
  assert.equal(resolveDefaultSamples(""), 1);
  assert.equal(resolveDefaultSamples("?demo=1"), 1);
  assert.equal(resolveDefaultSamples("?msaa=4"), 4);
  assert.equal(resolveDefaultSamples("?demo=1&msaa=4"), 4);
  assert.equal(NOTE_TEXTURE_MAX_MIP_LEVELS, 4);
});

test("createNoteTexture reuses existing CanvasTexture in-place when dimensions match", (context) => {
  const prevDocument = globalThis.document;
  const createdCanvases = [];
  context.after(() => {
    globalThis.document = prevDocument;
  });
  const noopCtx = new Proxy(
    {
      measureText: (text) => ({ width: String(text).length * 8 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      save() {},
      restore() {},
      clearRect() {},
      fillRect() {},
      strokeRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      rect() {},
      clip() {},
      fill() {},
      stroke() {},
      fillText() {},
      strokeText() {},
      translate() {},
      rotate() {},
      scale() {},
      setTransform() {},
      setLineDash() {},
      drawImage() {},
    },
    { get: (target, prop) => (prop in target ? target[prop] : () => {}) },
  );
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "canvas");
      const canvas = { width: 0, height: 0, getContext: () => noopCtx };
      createdCanvases.push(canvas);
      return canvas;
    },
  };

  const note = {
    id: "n-1",
    title: "线索一",
    body: "初始正文",
    cardStyle: "note",
    color: "#f2e5bc",
    capabilities: [],
  };
  const tex1 = createNoteTexture(note, null, { photo: false });
  const canvasCountAfterFirst = createdCanvases.length;
  assert.equal(tex1.maxMipLevels, NOTE_TEXTURE_MAX_MIP_LEVELS);

  const tex2 = createNoteTexture({ ...note, body: "更新后的正文" }, null, { photo: false }, tex1);
  assert.equal(tex2, tex1, "同尺寸重绘应原位复用 CanvasTexture 实例");
  assert.equal(tex2.image, tex1.image, "同尺寸重绘应复用同一 canvas");
  assert.equal(createdCanvases.length, canvasCountAfterFirst, "不应新分配离屏 canvas");
});

test("MapCanvasEngine runs event-driven rAF with zero idle frames", (context) => {
  const queued = new Map();
  let nextId = 0;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevResizeObserver = globalThis.ResizeObserver;
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  context.after(() => {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    globalThis.ResizeObserver = prevResizeObserver;
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  });

  globalThis.requestAnimationFrame = (cb) => {
    queued.set(++nextId, cb);
    return nextId;
  };
  globalThis.cancelAnimationFrame = (id) => queued.delete(id);
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
  };
  const stubCtx = new Proxy(
    {
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      measureText: () => ({ width: 20 }),
    },
    { get: (target, prop) => (prop in target ? target[prop] : () => {}) },
  );
  const makeCanvas = () => ({
    width: 800,
    height: 600,
    getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
    getContext: () => stubCtx,
    addEventListener() {},
    removeEventListener() {},
  });
  globalThis.document = { createElement: () => makeCanvas() };

  const engine = new MapCanvasEngine(makeCanvas(), {
    onSelectIds() {},
    onMoveItems() {},
    onAddDrawing() {},
    onAddPin() {},
    onAddFog() {},
    onPing() {},
    onGridCalibrate() {},
    onActivatePin() {},
    onRulerReadout() {},
  });

  // Initial dirty frame scheduled once
  assert.equal(queued.size, 1);
  const [id1, cb1] = queued.entries().next().value;
  queued.delete(id1);
  cb1(16);

  // Once rendered and idle (no pings), zero rAFs remain scheduled!
  assert.equal(queued.size, 0, "静止后不应继续预约 requestAnimationFrame");
  assert.equal(engine.getRenderStats().rafScheduled, false);

  // Active ping keeps animation alive until cleared
  engine.setPings([{ id: "p1", x: 10, y: 10, color: "#fff", sender: "GM", createdAt: Date.now() }]);
  assert.equal(queued.size, 1);
  const [id2, cb2] = queued.entries().next().value;
  queued.delete(id2);
  cb2(32);
  assert.equal(queued.size, 1, "活跃 Ping 期间应持续渲染");

  engine.setPings([]);
  const [id3, cb3] = queued.entries().next().value;
  queued.delete(id3);
  cb3(48);
  assert.equal(queued.size, 0, "Ping 结束后立即停帧");
  engine.dispose();
});

test("mapStore persists blobs via idb-blob:, gates hydrating, shares history, uses on-demand ping timer & reports quota errors", async () => {
  const storageData = new Map();
  let failStorageSet = false;
  const fakeStorage = {
    get length() { return storageData.size; },
    key(i) { return [...storageData.keys()][i] ?? null; },
    getItem(k) { return storageData.get(k) ?? null; },
    setItem(k, v) {
      if (failStorageSet) {
        throw Object.assign(new Error("Quota exceeded"), { name: "QuotaExceededError" });
      }
      storageData.set(k, String(v));
    },
    removeItem(k) { storageData.delete(k); },
    clear() { storageData.clear(); },
  };

  const blobs = new Map();
  let getUrlGate = null;
  const fakeBlobStore = {
    async put(key, blob) {
      blobs.set(key, blob);
      return `blob:mock/${key}`;
    },
    async getUrl(key) {
      if (getUrlGate) await getUrlGate;
      return blobs.has(key) ? `blob:mock/${key}` : null;
    },
    async remove(key) { blobs.delete(key); },
    revokeAll() {},
  };

  // 1. Import two local maps -> persisted as idb-blob:<key> in localStorage (no inline base64, not dropped!)
  const store1 = createTacticalMapStore("camp-test", {
    storage: fakeStorage,
    blobStore: fakeBlobStore,
    broadcastChannel: null,
    loadImage: async () => ({ width: 1024, height: 768 }),
  });
  const map1 = await store1.importLocalMap(new File([new Uint8Array(64)], "dock.png", { type: "image/png" }));
  const map2 = await store1.importLocalMap(new File([new Uint8Array(64)], "crypt.png", { type: "image/png" }));
  await Promise.resolve();

  const persistedRaw = fakeStorage.getItem("veilboard:tactical-maps:v3:camp-test");
  assert.ok(persistedRaw, "元数据应写入 v3 key");
  const persisted = JSON.parse(persistedRaw);
  assert.equal(persisted.scenes.length, 2);
  assert.ok(persisted.scenes[0].playerSrc.startsWith(IDB_BLOB_PREFIX));
  assert.ok(!persistedRaw.includes("data:image/"), "localStorage 不应内联大底图 DataURL");

  // Structural sharing: mutating map2 should keep map1 exact reference across undo
  const map1Before = store1.getSnapshot().scenes[0];
  store1.addItem({
    id: "tok-1",
    kind: "token",
    layer: "CHARACTER",
    label: "侦探",
    faction: "player",
    color: "#3aa",
    size: 1,
    x: 50,
    y: 50,
    rotation: 0,
  });
  const map1After = store1.getSnapshot().scenes[0];
  assert.equal(map1After, map1Before, "未修改场景应结构共享同一引用");
  store1.undo();
  assert.equal(store1.getSnapshot().scenes[0], map1Before);
  assert.equal(store1.getSnapshot().scenes[1].items.length, 0);

  // Diagnostics slice registered
  const diag = readRegisteredDiagnostics().localStorageHealth;
  assert.equal(diag?.campaignId, "camp-test");
  assert.equal(diag?.idbBlobCount, 2);

  // Quota error explicitly surfaced, never swallowed
  failStorageSet = true;
  store1.setFogEnabled(true);
  await Promise.resolve();
  assert.ok(store1.getSnapshot().storageError, "配额异常必须显式暴露给 UI");
  assert.equal(readRegisteredDiagnostics().localStorageHealth?.quotaExceeded, true);
  store1.clearStorageError();
  assert.equal(store1.getSnapshot().storageError, null);
  failStorageSet = false;
  store1.dispose();

  // 2. Hydrating gate prevents persist() overwrite before async IDB restore finishes
  let releaseHydrate;
  getUrlGate = new Promise((resolve) => { releaseHydrate = resolve; });
  const store2 = createTacticalMapStore("camp-test", {
    storage: fakeStorage,
    blobStore: fakeBlobStore,
    broadcastChannel: null,
  });
  assert.equal(store2.getSnapshot().hydrating, true);
  const rawBeforeHydrate = fakeStorage.getItem("veilboard:tactical-maps:v3:camp-test");
  store2.setActiveScene(map1.id);
  await Promise.resolve();
  assert.equal(
    fakeStorage.getItem("veilboard:tactical-maps:v3:camp-test"),
    rawBeforeHydrate,
    "hydrating 期间不得提前覆盖存储",
  );
  releaseHydrate();
  await store2.whenReady();
  assert.equal(store2.getSnapshot().hydrating, false);
  assert.equal(store2.getSnapshot().scenes[0].playerSrc, `blob:mock/${map1.playerStorageRef.slice(IDB_BLOB_PREFIX.length)}`);
  store2.dispose();

  // 3. IDB quota error on importLocalMap surfaces explicit error
  const quotaStore = createTacticalMapStore("camp-quota", {
    storage: fakeStorage,
    blobStore: {
      async put() { throw new LocalBlobStoreError("storage_quota_exceeded"); },
      async getUrl() { return null; },
      async remove() {},
      revokeAll() {},
    },
    broadcastChannel: null,
    loadImage: async () => ({ width: 512, height: 512 }),
  });
  await quotaStore.importLocalMap(new File([new Uint8Array(16)], "fail.png", { type: "image/png" }));
  assert.ok(quotaStore.getSnapshot().storageError?.includes("存储空间不足"));
  quotaStore.dispose();
});

test("sustained overload during interaction can reduce DPR to the device floor", () => {
  const budget = createRenderBudget({ deviceDpr: 2 });
  for (let frame = 0; frame < 1000; frame++) sampleRenderBudget(budget, 30, FRAME_BUSY);
  assert.equal(budget.dpr, 1);
});

test("damage includes both poses and clears an item that disappears", () => {
  const tracker = new RenderDamage();
  const object = { matrixWorld: new Matrix4(), castShadow: true };
  const positions = new Float32BufferAttribute([-1, 0, -1, 1, 0, 1], 3);
  const geometry = { drawRange: { start: 0, count: 2 }, attributes: { position: positions } };
  const draw = { object, geometry, material: {} };
  assert.equal(tracker.update([draw], [1], "color"), null);
  object.matrixWorld.elements[12] = 4;
  const moved = tracker.update([draw], [1], "color");
  assert.deepEqual(moved.geometry.map((bounds) => [bounds.min.x, bounds.max.x]), [[-1, 1], [3, 5]]);
  assert.deepEqual(moved.casters, moved.geometry);
  const removed = tracker.update([], [1], "color");
  assert.deepEqual(removed.geometry.map((bounds) => [bounds.min.x, bounds.max.x]), [[3, 5]]);
  assert.equal(tracker.update([draw], [2], "color"), null);
});

test("damage rejects a near-plane intersection and bounds AO separately from geometry", () => {
  const camera = new PerspectiveCamera(32, 1, 0.1, 80);
  const near = new Box3(new Vector3(-0.1, -0.1, -0.2), new Vector3(0.1, 0.1, 0));
  assert.equal(projectDamage(near, camera, 1000, 1000), null);
  const geometry = new Box3(new Vector3(-0.1, -0.1, -5), new Vector3(0.1, 0.1, -5));
  const changes = { geometry: [geometry], casters: [], receivers: geometry };
  const regions = interactionRegions(changes, camera, null, 1000, 1000, { width: 250, height: 250 }, 0.25);
  assert.ok(regions.ao[0][2] > regions.depth[0][2]);
  assert.ok(regions.beauty[0][2] >= regions.ao[0][2] * 4);
  const large = new Box3(new Vector3(-50, -50, -5), new Vector3(50, 50, -5));
  assert.equal(interactionRegions({ ...changes, geometry: [large] }, camera, null, 1000, 1000), null);
});

test("sparse damage preserves gaps and coalesces rectangles that form a solid block", () => {
  const left = [10, 10, 20, 20];
  const right = [70, 70, 20, 20];
  const sparse = packDamageRegions([left, right], 100, 100);
  assert.deepEqual(sparse, [left, right]);
  assert.equal(regionArea(sparse), 800);
  assert.deepEqual(packDamageRegions([left, [25, 10, 20, 20]], 100, 100), [[10, 10, 35, 20]]);
  assert.equal(packDamageRegions([[0, 0, 90, 90]], 100, 100), null);
});

function assertCompleteDamageCoverage(input, packed, width, height) {
  assert.ok(packed && packed.length <= 8);
  const contains = ([left, top, regionWidth, regionHeight], x, y) =>
    x >= left && x < left + regionWidth && y >= top && y < top + regionHeight;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const count = packed.filter((rect) => contains(rect, x, y)).length;
      assert.ok(count <= 1, `overlapping scissors at ${x},${y}`);
      if (input.some((rect) => contains(rect, x, y))) assert.equal(count, 1, `uncovered damage at ${x},${y}`);
    }
  }
}

test("partitioning rescues a chain of overlaps from a full redraw", () => {
  const chain = [[0, 0, 80, 18], [0, 15, 18, 65], [15, 65, 85, 15]];
  const packed = packDamageRegions(chain, 100, 100);
  assertCompleteDamageCoverage(chain, packed, 100, 100);
  assert.ok(regionArea(packed) <= 4000);
});

test("partitioning fits more than eight sparse inputs into the scissor budget", () => {
  const sparse = Array.from({ length: 9 }, (_, index) => [index * 10, 0, 5, 5]);
  const packed = packDamageRegions(sparse, 100, 100);
  assertCompleteDamageCoverage(sparse, packed, 100, 100);
  assert.ok(regionArea(packed) < 500);
});

test("baked PMREM round-trips every half-float byte and rejects a truncated atlas", () => {
  const width = 336, height = 64;
  const pixels = Uint8Array.from({ length: width * height * 8 }, (_, index) => (index * 19 + Math.floor(index / 23)) % 256);
  const packed = packBakedPMREM(width, height, 4, pixels);
  const atlas = decodeBakedPMREM(packed.buffer);
  assert.equal(atlas.texture.format, "rgba16float");
  assert.equal(atlas.maxMip, 4);
  assert.deepEqual(atlas.texture.image.data, pixels);
  assert.throws(() => decodeBakedPMREM(packed.buffer.slice(0, -1)), /payload size/);
});

test("pin batch tracks moved and hidden instances without invalidating stationary pins", () => {
  const scene = new Group();
  const batch = new PinBatch({ scene, onFrame: () => () => {} });
  scene.add(batch.object);
  const addCard = (position) => {
    const parent = new Group();
    const pin = new Group();
    pin.position.x = position;
    parent.add(pin);
    scene.add(parent);
    const card = { pin, note: { pinColor: "red" } };
    batch.add(card);
    return card;
  };
  const left = addCard(-2);
  const right = addCard(2);
  batch.sync();
  assert.equal(batch.object.count, 2);
  const rightVersion = batch.object.instanceDamage.get(right.pin).version;
  const tracker = new RenderDamage();
  const draw = { object: batch.object, geometry: batch.geometry, material: batch.material };
  assert.equal(tracker.update([draw], [1], "color"), null);
  const pose = batch.geometry.attributes.pinPose;
  const version = pose.version;
  batch.sync();
  assert.equal(pose.version, version);
  left.pin.position.x += 0.25;
  batch.sync();
  const moved = tracker.update([draw], [1], "color");
  assert.equal(moved.geometry.length, 2);
  assert.ok(moved.geometry.every((bounds) => bounds.max.x < 0));
  assert.deepEqual(moved.appearance, []);
  left.pin.parent.visible = false;
  batch.sync();
  const removed = tracker.update([draw], [1], "color");
  assert.equal(removed.geometry.length, 1);
  assert.ok(removed.geometry[0].max.x < 0);
  assert.equal(removed.appearance.length, 1);
  assert.ok(removed.appearance[0].min.x > 0);
  assert.equal(batch.object.count, 2);
  assert.deepEqual([...pose.array.slice(0, 8)], [0, 0, 0, 0, 2, 0, 0, 1]);
  assert.equal(batch.object.instanceDamage.get(right.pin).version, rightVersion);
  batch.remove(left);
  const replacement = addCard(-3);
  batch.sync();
  assert.equal(batch.object.instanceDamage.get(replacement.pin).slot, 0);
  assert.equal(tracker.update([draw], [1], "color").geometry.length, 1);
  batch.dispose();
});

test("rope materials share style and color while opacity and lifetime stay per link", () => {
  const notes = [{ id: "first" }, { id: "middle" }, { id: "last" }];
  const cards = new Map(notes.map((note, index) => [note.id, { anchor: () => new Vector3(index, 0, 0) }]));
  const rope = new RopeLinkLayer({ app: { onFrame: () => () => {} } }, { cards });
  const first = { id: "first-edge", fromNoteId: "first", toNoteId: "middle", style: "rope", color: "#b83227" };
  const second = { id: "second-edge", fromNoteId: "middle", toNoteId: "last", style: "rope", color: "#b83227" };
  rope.sync(notes, [first, second]);
  const shared = rope.links.get(first.id).mesh.material;
  assert.equal(rope.links.get(second.id).mesh.material, shared);
  rope.highlightEdge(first.id);
  assert.equal(rope.links.get(first.id).mesh.userData.ropeOpacity, 1);
  assert.equal(rope.links.get(second.id).collarA.userData.ropeOpacity, 0.24);
  assert.equal(shared.opacity, 1);
  let disposals = 0;
  shared.addEventListener("dispose", () => disposals++);
  const recolored = { ...first, color: "#224488" };
  rope.sync(notes, [recolored, second]);
  assert.notEqual(rope.links.get(first.id).mesh.material, shared);
  assert.equal(disposals, 0);
  rope.sync(notes, [recolored]);
  assert.equal(disposals, 1);
  rope.dispose();
  assert.equal(rope.stringMaterials.size, 0);
});
