import test from "node:test";
import assert from "node:assert/strict";
import {
  ImageTranscodeError,
  PORTRAIT_TRANSCODE_PRESET,
  TACTICAL_MAP_TRANSCODE_PRESET,
  scaleDimensions,
  transcodeImage,
} from "../src/lib/imageTranscoder.ts";
import {
  MAX_PORTRAIT_BYTES,
  MAX_PORTRAIT_EDGE,
  PortraitImageError,
  normalizePortraitImage,
} from "../src/features/sheets/data/portraitImage.ts";
import { isPointRevealedByFog } from "../src/features/map/fogMath.ts";
import { createTacticalMapStore } from "../src/features/map/mapStore.ts";
import {
  LEGACY_TACTICAL_MAPS_MIGRATED_PREFIX,
  LEGACY_TACTICAL_MAPS_STORAGE_PREFIX,
} from "../src/features/map/localTacticalMapRepository.ts";
import { MapCanvasEngine } from "../src/features/map/MapCanvasEngine.ts";

function makeMemoryStorage() {
  const data = new Map();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    key(index) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key) {
      data.delete(key);
    },
    setItem(key, value) {
      data.set(String(key), String(value));
    },
  };
}

function makeStubBlob(bytes, type = "image/webp") {
  return new Blob([new Uint8Array(bytes)], { type });
}

test("imageTranscoder enforces TACTICAL_MAP_TRANSCODE_PRESET bounds, edge/quality ladder, and typed errors", async () => {
  assert.equal(TACTICAL_MAP_TRANSCODE_PRESET.maxEdge, 2560);
  assert.equal(TACTICAL_MAP_TRANSCODE_PRESET.maxBytes, 4 * 1024 * 1024);
  assert.deepEqual(scaleDimensions(6000, 3000, 2560), {
    width: 2560,
    height: 1280,
  });
  assert.deepEqual(scaleDimensions(1200, 800, 2560), {
    width: 1200,
    height: 800,
  });

  const attempts = [];
  let closed = false;
  const input = makeStubBlob(1024, "image/png");
  const transcoded = await transcodeImage(input, {
    ...TACTICAL_MAP_TRANSCODE_PRESET,
    decode: async () => ({
      source: {},
      width: 5120,
      height: 2560,
      close: () => {
        closed = true;
      },
    }),
    encode: async (_src, width, height, mimeType, quality) => {
      attempts.push({ width, height, mimeType, quality });
      // First attempts are > 4 MiB; smaller edge/lower quality drops under targetBytes
      const size =
        width > 2048
          ? 5 * 1024 * 1024
          : quality > 0.75
            ? 3 * 1024 * 1024
            : 1_500_000;
      return makeStubBlob(size, mimeType);
    },
  });
  assert.equal(closed, true);
  assert.ok(transcoded.width <= 2560 && transcoded.height <= 2560);
  assert.ok(transcoded.blob.size <= 4 * 1024 * 1024);
  assert.equal(transcoded.extension, "webp");
  assert.ok(attempts.length >= 2);

  // Permanently oversized output throws ImageTranscodeError("too_large")
  await assert.rejects(
    () =>
      transcodeImage(input, {
        ...TACTICAL_MAP_TRANSCODE_PRESET,
        decode: async () => ({
          source: {},
          width: 4000,
          height: 4000,
          close: () => {},
        }),
        encode: async (_src, _w, _h, mimeType) =>
          makeStubBlob(5 * 1024 * 1024, mimeType),
      }),
    (err) => err instanceof ImageTranscodeError && err.code === "too_large",
  );

  // Empty input throws ImageTranscodeError("invalid_image")
  await assert.rejects(
    () => transcodeImage(makeStubBlob(0, "image/png"), TACTICAL_MAP_TRANSCODE_PRESET),
    (err) => err instanceof ImageTranscodeError && err.code === "invalid_image",
  );
});

test("normalizePortraitImage preserves portrait preset (<=1024px, <=1.5 MiB) and JPEG fallback", async () => {
  assert.equal(MAX_PORTRAIT_EDGE, 1024);
  assert.equal(MAX_PORTRAIT_BYTES, 1_572_864);
  assert.equal(PORTRAIT_TRANSCODE_PRESET.maxEdge, 1024);

  const input = makeStubBlob(512, "image/png");
  const jpegResult = await normalizePortraitImage(input, {
    decode: async () => ({
      source: {},
      width: 2400,
      height: 1200,
      close: () => {},
    }),
    encode: async (_src, width, height, mimeType) => {
      if (mimeType === "image/webp") return null; // force JPEG fallback
      assert.equal(width, 1024);
      assert.equal(height, 512);
      return makeStubBlob(120_000, mimeType);
    },
  });
  assert.equal(jpegResult.mimeType, "image/jpeg");
  assert.equal(jpegResult.extension, "jpg");
  assert.equal(jpegResult.width, 1024);
  assert.equal(jpegResult.height, 512);

  await assert.rejects(
    () =>
      normalizePortraitImage(input, {
        decode: async () => ({
          source: {},
          width: 1024,
          height: 1024,
          close: () => {},
        }),
        encode: async (_src, _w, _h, mimeType) =>
          makeStubBlob(2 * 1024 * 1024, mimeType),
      }),
    (err) => err instanceof PortraitImageError && err.code === "portrait_too_large",
  );
});

test("isPointRevealedByFog matches sequential rect reveal/cover SQL semantics", () => {
  const shapes = [
    {
      id: "r1",
      mode: "reveal",
      shape: "rect",
      points: [
        { x: 500, y: 500 },
        { x: 0, y: 0 },
      ],
    },
    {
      id: "c1",
      mode: "cover",
      shape: "rect",
      points: [
        { x: 200, y: 200 },
        { x: 350, y: 350 },
      ],
    },
    {
      id: "r2",
      mode: "reveal",
      shape: "rect",
      points: [
        { x: 240, y: 240 },
        { x: 280, y: 280 },
      ],
    },
  ];
  assert.equal(isPointRevealedByFog(900, 900, false, shapes), true);
  assert.equal(isPointRevealedByFog(100, 100, true, shapes), true);
  assert.equal(isPointRevealedByFog(210, 210, true, shapes), false);
  assert.equal(isPointRevealedByFog(260, 260, true, shapes), true);
  assert.equal(isPointRevealedByFog(800, 800, true, shapes), false);
});

function createMockSupabaseRepo(initialDetail, callLog = []) {
  let detail = structuredClone(initialDetail);
  let syncCallbacks = null;
  const broadcasts = [];
  let revs = { catalogRev: 1, bodyRev: 1, tokensRev: 1 };

  const repo = {
    mode: "supabase",
    campaignId: "camp-1",
    getSyncRevisions: () => ({ ...revs }),
    async listScenes() {
      callLog.push("listScenes");
      return [structuredClone(detail.scene)];
    },
    async getSceneDetail(sceneId) {
      callLog.push(`getSceneDetail:${sceneId}`);
      return sceneId === detail.scene.id ? structuredClone(detail) : null;
    },
    async listTokens(sceneId) {
      callLog.push(`listTokens:${sceneId}`);
      return structuredClone(detail.tokens);
    },
    async createScene(meta) {
      callLog.push("createScene");
      return { ...structuredClone(detail.scene), ...meta, id: "scene-created" };
    },
    async updateScene(sceneId, patch) {
      callLog.push(`updateScene:${sceneId}`);
      if (sceneId === detail.scene.id) {
        detail.scene = {
          ...detail.scene,
          ...patch,
          playerImagePath: patch.playerImagePath ?? detail.scene.playerImagePath,
        };
      }
      return { scene: structuredClone(detail.scene), supersededPaths: [] };
    },
    async deleteScene(sceneId) {
      callLog.push(`deleteScene:${sceneId}`);
      return { supersededPaths: [] };
    },
    async saveSceneBody(sceneId, expectedRev, body) {
      callLog.push(`saveSceneBody:${sceneId}:${expectedRev}`);
      if (sceneId === detail.scene.id) {
        detail.body = structuredClone(body);
        detail.scene.bodyRevision = expectedRev + 1;
        revs.bodyRev += 1;
      }
      return { bodyRevision: expectedRev + 1, supersededPaths: [] };
    },
    async upsertToken(sceneId, token) {
      callLog.push(`upsertToken:${sceneId}:${token.id}`);
      const idx = detail.tokens.findIndex((t) => t.id === token.id);
      const saved = { ...token, revision: (token.revision ?? 0) + 1 };
      if (idx >= 0) detail.tokens[idx] = saved;
      else detail.tokens.push(saved);
      revs.tokensRev += 1;
      return structuredClone(saved);
    },
    async deleteToken(tokenId) {
      callLog.push(`deleteToken:${tokenId}`);
      detail.tokens = detail.tokens.filter((t) => t.id !== tokenId);
      revs.tokensRev += 1;
    },
    async moveToken(tokenId, x, y, expectedRevision) {
      callLog.push(`moveToken:${tokenId}:${x},${y}:${expectedRevision}`);
      const target = detail.tokens.find((t) => t.id === tokenId);
      if (!target) throw new Error("TOKEN_NOT_FOUND");
      target.x = x;
      target.y = y;
      target.revision = expectedRevision + 1;
      revs.tokensRev += 1;
      return structuredClone(target);
    },
    async importLegacyMaps(scenesPayload) {
      callLog.push(`importLegacyMaps:${scenesPayload.length}`);
      const idMap = {};
      for (const s of scenesPayload) {
        idMap[s.legacyClientId] = `server-${s.legacyClientId}`;
      }
      return {
        idMap,
        importedCount: scenesPayload.length,
        skippedCount: 0,
      };
    },
    async uploadMapImage(sceneId, kind) {
      callLog.push(`uploadMapImage:${sceneId}:${kind}`);
      return {
        path: `camp-1/map-${sceneId}/${kind}-00000000-0000-4000-8000-000000000001.webp`,
        width: 1024,
        height: 768,
      };
    },
    async removeStoragePaths(paths) {
      callLog.push(`removeStoragePaths:${paths.length}`);
    },
    async resolveImageUrl(path) {
      return `https://signed.example/${path}`;
    },
    evictImageUrl() {},
    broadcastTokenDrag(payload) {
      broadcasts.push({ type: "drag", payload });
    },
    broadcastPing(payload) {
      broadcasts.push({ type: "ping", payload });
    },
    subscribe(callbacks) {
      syncCallbacks = callbacks;
      return () => {
        syncCallbacks = null;
      };
    },
    dispose() {},
    // test helpers
    _broadcasts: broadcasts,
    _getSyncCallbacks: () => syncCallbacks,
    _setDetail: (next) => {
      detail = structuredClone(next);
    },
  };
  return repo;
}

test("mapStore separates bodyUndoStack from tokens so GM undo never reverts PL token movement", async () => {
  const repo = createMockSupabaseRepo({
    scene: {
      id: "scene-1",
      sortOrder: 0,
      folder: "主线",
      title: "港口",
      subtitle: "",
      systemTag: "2D",
      width: 1000,
      height: 800,
      playerImagePath: "camp-1/map-scene-1/player-1.webp",
      isUnlocked: true,
      bodyRevision: 1,
      legacyClientId: null,
      grid: {
        type: "square",
        sizePx: 50,
        offsetX: 0,
        offsetY: 0,
        color: "#fff",
        opacity: 0.2,
        unitPerCell: 5,
        unitLabel: "ft",
        measurement: "chebyshev",
      },
    },
    body: {
      gmImagePath: null,
      fogEnabled: false,
      fogShapes: [],
      drawings: [],
      pins: [],
    },
    tokens: [
      {
        id: "tok-pl",
        kind: "token",
        layer: "CHARACTER",
        label: "调查员",
        faction: "player",
        color: "#2b7a9b",
        size: 1,
        x: 100,
        y: 100,
        rotation: 0,
        ownerUserId: "pl-1",
        hidden: false,
        locked: false,
        revision: 1,
      },
    ],
  });

  const store = createTacticalMapStore({
    campaignId: "camp-1",
    repository: repo,
    isGm: true,
    currentUserId: "gm-1",
    registerDiagnostics: false,
  });
  store.setOpen(true);
  await store.refreshCatalog();
  await store.ensureSceneLoaded("scene-1", true);

  // GM adds a fog shape (recorded on bodyUndoStack)
  store.setFogEnabled(true);
  store.addFogShape({
    id: "fog-1",
    mode: "reveal",
    shape: "rect",
    points: [
      { x: 0, y: 0 },
      { x: 500, y: 500 },
    ],
  });
  assert.equal(store.getActiveScene().fogShapes.length, 1);

  // Meanwhile PL moves token via moveItems (does NOT push body history)
  await store.moveItems([{ id: "tok-pl", x: 320, y: 240 }]);
  const tokenAfterMove = store
    .getActiveScene()
    .items.find((i) => i.id === "tok-pl");
  assert.equal(tokenAfterMove.x, 320);
  assert.equal(tokenAfterMove.y, 240);

  // GM undoes fog shape -> fog reverts, PL token STAYS at (320, 240)!
  store.undo();
  assert.equal(store.getActiveScene().fogShapes.length, 0);
  const tokenAfterUndo = store
    .getActiveScene()
    .items.find((i) => i.id === "tok-pl");
  assert.equal(tokenAfterUndo.x, 320);
  assert.equal(tokenAfterUndo.y, 240);

  // GM redoes fog shape -> fog returns, PL token STILL at (320, 240)!
  store.redo();
  assert.equal(store.getActiveScene().fogShapes.length, 1);
  const tokenAfterRedo = store
    .getActiveScene()
    .items.find((i) => i.id === "tok-pl");
  assert.equal(tokenAfterRedo.x, 320);
  assert.equal(tokenAfterRedo.y, 240);

  store.dispose();
});

test("mapStore throttles broadcastTokenDrag <= 12 Hz and blocks hidden, locked-scene, and fog-hidden tokens", async () => {
  let fakeNow = 1000;
  const repo = createMockSupabaseRepo({
    scene: {
      id: "scene-1",
      sortOrder: 0,
      folder: "主线",
      title: "仓库",
      subtitle: "",
      systemTag: "2D",
      width: 1000,
      height: 800,
      playerImagePath: "",
      isUnlocked: true,
      bodyRevision: 1,
      legacyClientId: null,
      grid: {
        type: "square",
        sizePx: 50,
        offsetX: 0,
        offsetY: 0,
        color: "#fff",
        opacity: 0.2,
        unitPerCell: 5,
        unitLabel: "ft",
        measurement: "chebyshev",
      },
    },
    body: {
      gmImagePath: null,
      fogEnabled: true,
      fogShapes: [
        {
          id: "rev-1",
          mode: "reveal",
          shape: "rect",
          points: [
            { x: 0, y: 0 },
            { x: 400, y: 400 },
          ],
        },
      ],
      drawings: [],
      pins: [],
    },
    tokens: [
      {
        id: "tok-vis",
        kind: "token",
        layer: "CHARACTER",
        label: "公开棋子",
        faction: "player",
        color: "#2b7a9b",
        size: 1,
        x: 100,
        y: 100,
        rotation: 0,
        ownerUserId: "pl-1",
        hidden: false,
        locked: false,
        revision: 1,
      },
      {
        id: "tok-hidden",
        kind: "token",
        layer: "CHARACTER",
        label: "伏兵",
        faction: "enemy",
        color: "#c0392b",
        size: 1,
        x: 100,
        y: 100,
        rotation: 0,
        ownerUserId: null,
        hidden: true,
        locked: false,
        revision: 1,
      },
      {
        id: "tok-fog",
        kind: "token",
        layer: "CHARACTER",
        label: "雾中棋子",
        faction: "enemy",
        color: "#c0392b",
        size: 1,
        x: 800,
        y: 700,
        rotation: 0,
        ownerUserId: null,
        hidden: false,
        locked: false,
        revision: 1,
      },
    ],
  });

  const store = createTacticalMapStore({
    campaignId: "camp-1",
    repository: repo,
    isGm: true,
    currentUserId: "gm-1",
    now: () => fakeNow,
    registerDiagnostics: false,
  });
  store.setOpen(true);
  await store.refreshCatalog();
  await store.ensureSceneLoaded("scene-1", true);

  // Hidden token -> never broadcast
  store.broadcastTokenDrag("tok-hidden", 150, 150);
  // Token starting in unrevealed fog -> never broadcast
  store.broadcastTokenDrag("tok-fog", 150, 150);
  // Visible token moving INTO unrevealed fog -> never broadcast
  store.broadcastTokenDrag("tok-vis", 750, 750);
  assert.equal(repo._broadcasts.length, 0);

  // Valid visible move inside revealed fog -> broadcast #1
  store.broadcastTokenDrag("tok-vis", 150, 150);
  assert.equal(repo._broadcasts.length, 1);

  // Within 84ms throttle window -> suppressed
  fakeNow += 40;
  store.broadcastTokenDrag("tok-vis", 160, 160);
  assert.equal(repo._broadcasts.length, 1);

  // After >= 84ms -> broadcast #2 allowed
  fakeNow += 50;
  store.broadcastTokenDrag("tok-vis", 170, 170);
  assert.equal(repo._broadcasts.length, 2);

  // Lock scene -> broadcast suppressed even for visible token
  store.toggleSceneUnlocked("scene-1", false);
  fakeNow += 200;
  store.broadcastTokenDrag("tok-vis", 180, 180);
  assert.equal(repo._broadcasts.length, 2);

  store.dispose();
});

test("mapStore runs importLegacyLocalMaps in strict RPC-first order, skips dead blob URLs, and writes migrated marker while preserving v2 storage", async () => {
  const storage = makeMemoryStorage();
  const campaignId = "camp-1";
  const legacyKey = `${LEGACY_TACTICAL_MAPS_STORAGE_PREFIX}${campaignId}`;
  const migratedKey = `${LEGACY_TACTICAL_MAPS_MIGRATED_PREFIX}${campaignId}`;
  const legacyRaw = JSON.stringify({
    activeSceneId: "old-a",
    scenes: [
      {
        id: "old-a",
        folder: "旧档",
        title: "港城总览",
        subtitle: "老地图",
        systemTag: "2D",
        width: 1200,
        height: 900,
        playerSrc: "data:image/png;base64,iVBORw0KGgo=",
        gmSrc: "blob:http://localhost:5188/expired-gm-blob",
        grid: {
          type: "square",
          sizePx: 50,
          offsetX: 0,
          offsetY: 0,
          color: "#fff",
          opacity: 0.2,
          unitPerCell: 5,
          unitLabel: "ft",
          measurement: "chebyshev",
        },
        fogEnabled: false,
        fogShapes: [],
        items: [
          {
            id: "old-pin-1",
            kind: "pin",
            layer: "NOTE",
            label: "密道入口",
            color: "#e6a838",
            x: 300,
            y: 300,
            targetMapId: "old-b",
          },
        ],
      },
      {
        id: "old-b",
        folder: "旧档",
        title: "密道",
        subtitle: "老子图",
        systemTag: "2D",
        width: 800,
        height: 600,
        playerSrc: "data:image/png;base64,iVBORw0KGgo=",
        grid: {
          type: "square",
          sizePx: 50,
          offsetX: 0,
          offsetY: 0,
          color: "#fff",
          opacity: 0.2,
          unitPerCell: 5,
          unitLabel: "ft",
          measurement: "chebyshev",
        },
        fogEnabled: false,
        fogShapes: [],
        items: [],
      },
    ],
  });
  storage.setItem(legacyKey, legacyRaw);

  const callLog = [];
  const repo = createMockSupabaseRepo(
    {
      scene: {
        id: "server-old-a",
        sortOrder: 0,
        folder: "旧档",
        title: "港城总览",
        subtitle: "老地图",
        systemTag: "2D",
        width: 1200,
        height: 900,
        playerImagePath: "",
        isUnlocked: true,
        bodyRevision: 1,
        legacyClientId: "old-a",
        grid: {
          type: "square",
          sizePx: 50,
          offsetX: 0,
          offsetY: 0,
          color: "#fff",
          opacity: 0.2,
          unitPerCell: 5,
          unitLabel: "ft",
          measurement: "chebyshev",
        },
      },
      body: {
        gmImagePath: null,
        fogEnabled: false,
        fogShapes: [],
        drawings: [],
        pins: [],
      },
      tokens: [],
    },
    callLog,
  );

  // PL cannot trigger importLegacyLocalMaps
  const plStore = createTacticalMapStore({
    campaignId,
    repository: repo,
    isGm: false,
    currentUserId: "pl-1",
    storage,
    registerDiagnostics: false,
  });
  assert.equal(plStore.getSnapshot().legacyImportAvailable, true);
  await assert.rejects(() => plStore.importLegacyLocalMaps(), /FORBIDDEN/);
  assert.equal(callLog.length, 0);
  plStore.dispose();

  // GM triggers importLegacyLocalMaps
  const gmStore = createTacticalMapStore({
    campaignId,
    repository: repo,
    isGm: true,
    currentUserId: "gm-1",
    storage,
    fetchBlob: async () => makeStubBlob(128, "image/png"),
    registerDiagnostics: false,
  });
  const summary = await gmStore.importLegacyLocalMaps();
  assert.equal(summary.importedCount, 2);
  assert.equal(summary.uploadedImages, 2);
  assert.equal(summary.skippedBrokenImages, 1);

  // Strict ordering: importLegacyMaps MUST precede any uploadMapImage or updateScene!
  const importIdx = callLog.findIndex((c) => c.startsWith("importLegacyMaps:"));
  const firstUploadIdx = callLog.findIndex((c) => c.startsWith("uploadMapImage:"));
  const firstUpdateIdx = callLog.findIndex((c) => c.startsWith("updateScene:"));
  assert.ok(importIdx >= 0);
  assert.ok(firstUploadIdx > importIdx);
  assert.ok(firstUpdateIdx > firstUploadIdx);
  assert.equal(
    callLog.some((c) => c.includes(":gm")),
    false,
    "expired blob: GM image should be skipped, not uploaded",
  );

  // Legacy v2 storage stays intact; migrated marker is written
  assert.equal(storage.getItem(legacyKey), legacyRaw);
  assert.ok(storage.getItem(migratedKey));
  assert.equal(gmStore.getSnapshot().legacyImportAvailable, false);
  gmStore.dispose();
});

test("mapStore mounts ping cleanup interval on demand only while active pings exist", () => {
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  let activeIntervals = new Map();
  let nextId = 1;
  let fakeNow = 5000;

  globalThis.setInterval = (fn) => {
    const id = nextId++;
    activeIntervals.set(id, fn);
    return id;
  };
  globalThis.clearInterval = (id) => {
    activeIntervals.delete(id);
  };

  try {
    const store = createTacticalMapStore({
      campaignId: "camp-ping",
      now: () => fakeNow,
      storage: makeMemoryStorage(),
      registerDiagnostics: false,
    });
    assert.equal(activeIntervals.size, 0);

    store.pushPing(100, 120, "#e6a838", "PL");
    assert.equal(activeIntervals.size, 1);
    assert.equal(store.getSnapshot().pings.length, 1);

    // Advance clock past PING_TTL_MS (2600ms) and invoke sweep callback
    fakeNow += 3000;
    for (const cb of [...activeIntervals.values()]) {
      cb();
    }
    assert.equal(store.getSnapshot().pings.length, 0);
    assert.equal(activeIntervals.size, 0);
    store.dispose();
  } finally {
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
  }
});

function withMockCanvasEnv(fn) {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origRO = globalThis.ResizeObserver;
  const origRAF = globalThis.requestAnimationFrame;
  const origCAF = globalThis.cancelAnimationFrame;
  const origImage = globalThis.Image;
  const origHtmlImage = globalThis.HTMLImageElement;

  const createdImages = [];
  let rafId = 0;
  const rafCallbacks = new Map();
  const mockRaf = (cb) => {
    const id = ++rafId;
    rafCallbacks.set(id, cb);
    return id;
  };
  const mockCaf = (id) => {
    rafCallbacks.delete(id);
  };
  const flushFrames = () => {
    const batch = [...rafCallbacks.entries()];
    rafCallbacks.clear();
    for (const [, cb] of batch) cb(16);
  };

  const makeMockCtx = () => ({
    setTransform: () => {},
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    fill: () => {},
    stroke: () => {},
    clip: () => {},
    rect: () => {},
    drawImage: () => {},
    fillText: () => {},
    strokeText: () => {},
    measureText: (txt) => ({ width: String(txt).length * 8 }),
    setLineDash: () => {},
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: () => {},
    createPattern: () => ({}),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    quadraticCurveTo: () => {},
    ellipse: () => {},
    roundRect: () => {},
  });

  const makeMockCanvas = (width = 800, height = 500) => ({
    width,
    height,
    style: { cursor: "default" },
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    getContext: () => makeMockCtx(),
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
    releasePointerCapture: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  });

  class TrackingMockImage {
    decoding = "async";
    crossOrigin = null;
    onload = null;
    onerror = null;
    naturalWidth = 1000;
    naturalHeight = 800;
    crossOriginBeforeSrc = null;
    _src = "";
    constructor() {
      createdImages.push(this);
    }
    get src() {
      return this._src;
    }
    set src(value) {
      if (value && this.crossOriginBeforeSrc === null) {
        this.crossOriginBeforeSrc = this.crossOrigin;
      }
      this._src = value;
    }
  }

  globalThis.window = {
    devicePixelRatio: 1,
    requestAnimationFrame: mockRaf,
    cancelAnimationFrame: mockCaf,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.document = {
    activeElement: null,
    createElement: () => makeMockCanvas(96, 96),
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.requestAnimationFrame = mockRaf;
  globalThis.cancelAnimationFrame = mockCaf;
  globalThis.HTMLImageElement = TrackingMockImage;
  globalThis.Image = TrackingMockImage;

  return Promise.resolve()
    .then(() => fn({ makeMockCanvas, createdImages, flushFrames }))
    .finally(() => {
      globalThis.window = origWindow;
      globalThis.document = origDocument;
      globalThis.ResizeObserver = origRO;
      globalThis.requestAnimationFrame = origRAF;
      globalThis.cancelAnimationFrame = origCAF;
      globalThis.Image = origImage;
      globalThis.HTMLImageElement = origHtmlImage;
    });
}

function makeSceneWithPath(id, playerSrc) {
  return {
    id,
    title: id,
    subtitle: "",
    folder: "Test",
    systemTag: "2D",
    width: 1000,
    height: 800,
    playerSrc,
    grid: {
      type: "square",
      sizePx: 50,
      offsetX: 0,
      offsetY: 0,
      color: "#fff",
      opacity: 0.2,
      unitPerCell: 5,
      unitLabel: "ft",
      measurement: "chebyshev",
    },
    fogEnabled: false,
    fogShapes: [],
    items: [],
  };
}

test("MapCanvasEngine enforces unconditional crossOrigin=anonymous, adaptive LRU (2 mobile / 4 desktop), clearImageCache, and single re-sign retry per storagePath", async () => {
  await withMockCanvasEnv(async ({ makeMockCanvas, createdImages, flushFrames }) => {
    const retryCalls = new Map();
    const engine = new MapCanvasEngine(makeMockCanvas(), {
      onSelectIds: () => {},
      onMoveItems: () => {},
      onAddDrawing: () => {},
      onAddPin: () => {},
      onAddFog: () => {},
      onPing: () => {},
      onGridCalibrate: () => {},
      onActivatePin: () => {},
      onRulerReadout: () => {},
      onZoomChange: () => {},
      resolveImageUrl: async (path) => `https://cdn.example/${path}?token=v1`,
      onImageLoadError: async (path) => {
        retryCalls.set(path, (retryCalls.get(path) ?? 0) + 1);
        return `https://cdn.example/${path}?token=v2`;
      },
      registerDiagnostics: false,
    });

    // Desktop LRU capacity = 4
    assert.equal(engine.getMaxImageCacheEntries(), 4);
    for (let idx = 1; idx <= 5; idx++) {
      const path = `camp-1/map-${idx}/player-a.webp`;
      engine.setScene(makeSceneWithPath(`scene-${idx}`, path));
      flushFrames();
      await Promise.resolve();
      const img = createdImages[createdImages.length - 1];
      assert.equal(img.crossOriginBeforeSrc, "anonymous");
      img.onload?.();
    }
    assert.equal(engine.getImageCacheKeys().length, 4);
    assert.equal(
      engine.getImageCacheKeys().includes("camp-1/map-1/player-a.webp"),
      false,
      "oldest desktop image must be evicted beyond 4 entries",
    );

    // Mobile LRU capacity = 2
    engine.setInteractionGuard({
      userId: "pl-1",
      canMoveOwnToken: true,
      canMoveAnyToken: false,
      canAuthorMap: false,
      isMobileTouch: true,
    });
    assert.equal(engine.getMaxImageCacheEntries(), 2);
    engine.setScene(makeSceneWithPath("scene-6", "camp-1/map-6/player-a.webp"));
    flushFrames();
    await Promise.resolve();
    createdImages[createdImages.length - 1].onload?.();
    assert.equal(engine.getImageCacheKeys().length, 2);

    // clearImageCache releases all cached entries
    engine.clearImageCache();
    assert.deepEqual(engine.getImageCacheKeys(), []);

    // Error recovery: expired signed URL retries ONCE via onImageLoadError and succeeds
    const recoverPath = "camp-1/map-recover/player-a.webp";
    engine.setScene(makeSceneWithPath("scene-recover", recoverPath));
    flushFrames();
    await Promise.resolve();
    const firstAttempt = createdImages[createdImages.length - 1];
    assert.equal(firstAttempt.crossOriginBeforeSrc, "anonymous");
    assert.ok(firstAttempt.src.includes("token=v1"));
    firstAttempt.onerror?.();
    await Promise.resolve();
    const secondAttempt = createdImages[createdImages.length - 1];
    assert.equal(retryCalls.get(recoverPath), 1);
    assert.ok(secondAttempt.src.includes("token=v2"));
    assert.equal(secondAttempt.crossOriginBeforeSrc, "anonymous");
    secondAttempt.onload?.();
    assert.equal(engine.getImageErrorCount(), 0);
    assert.deepEqual(engine.getImageCacheKeys(), [recoverPath]);

    // Permanent failure: retries AT MOST 1 time per storagePath and increments imageErrorCount
    const brokenPath = "camp-1/map-broken/player-a.webp";
    engine.setScene(makeSceneWithPath("scene-broken", brokenPath));
    flushFrames();
    await Promise.resolve();
    createdImages[createdImages.length - 1].onerror?.();
    await Promise.resolve();
    assert.equal(retryCalls.get(brokenPath), 1);
    createdImages[createdImages.length - 1].onerror?.();
    await Promise.resolve();
    assert.equal(retryCalls.get(brokenPath), 1);
    assert.equal(engine.getImageErrorCount(), 1);

    engine.dispose();
  });
});
