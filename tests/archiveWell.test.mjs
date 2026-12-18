import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { paperAspect } from "../src/domain/geometry.js";
import {
  REAL_PIN_COLORS,
  cardWidthFactorForNote,
  collectNoteFontSample,
  hasNoteBurn,
  maskNoteForArchivePreview,
  realNoteCardSizeStyle,
  resolveNoteCoverImageUrl,
  resolvePinColor,
  shouldShowNotePin,
} from "../src/ui/archiveNoteSurface.ts";

let server;
let ArchiveWell;
let NoteField;
let archiveItemWidthFor;
let RealNoteCardSurface;
let NoteStyleSelect;
let CREATABLE_NOTE_STYLES;

before(async () => {
  server = await createServer({
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ ArchiveWell } = await server.ssrLoadModule("/src/scene/ArchiveWell.js"));
  ({ NoteField, archiveItemWidthFor } = await server.ssrLoadModule(
    "/src/scene/NoteField.js",
  ));
  ({ RealNoteCardSurface } = await server.ssrLoadModule(
    "/src/ui/RealNoteCardSurface.tsx",
  ));
  ({ NoteStyleSelect, CREATABLE_NOTE_STYLES } = await server.ssrLoadModule(
    "/src/ui/Inspector.tsx",
  ));
});

after(async () => {
  await server?.close();
});

function createWellStub({ count = 2 } = {}) {
  const stamps = [];
  let invalidations = 0;
  const well = Object.create(ArchiveWell.prototype);
  well.ctx = {
    surfaceInk: { wellInk: "#655d4c", stampShadow: "", terminalMode: null },
    app: {
      invalidate() {
        invalidations += 1;
      },
    },
  };
  well.preview = { visible: count > 0 };
  well.stamp = {
    draw(text) {
      stamps.push(text);
    },
    dispose() {},
  };
  well.cue = { dispose() {} };
  well.previewTexture = { dispose() {} };
  well.previewMaterial = { dispose() {} };
  well.surfaceMeshes = [];
  well.object = { parent: null, traverse() {}, removeFromParent() {} };
  well.archiveMode = false;
  well.previewSuppressed = false;
  well.previewRevealTimer = null;
  well.lastArchivedNotes = [];
  well.lastCount = count;
  well.disposed = false;
  return {
    well,
    stamps,
    getInvalidations: () => invalidations,
  };
}

test("archiveNoteSurface 保持真实纸卡比例、图钉调色与机密遮罩一致", () => {
  assert.equal(resolvePinColor("red"), REAL_PIN_COLORS.red);
  assert.equal(resolvePinColor("blue"), REAL_PIN_COLORS.blue);
  assert.equal(resolvePinColor("unknown"), REAL_PIN_COLORS.red);
  assert.equal(resolvePinColor(null), REAL_PIN_COLORS.red);

  assert.equal(shouldShowNotePin({ cardStyle: "note" }, null), true);
  assert.equal(shouldShowNotePin({ cardStyle: "polaroid" }, null), true);
  assert.equal(shouldShowNotePin({ cardStyle: "id_card" }, null), false);
  assert.equal(shouldShowNotePin({ cardStyle: "note" }, "green"), false);

  assert.equal(cardWidthFactorForNote({ cardStyle: "note" }), 1);
  assert.equal(cardWidthFactorForNote({ cardStyle: "polaroid" }), 0.72);
  assert.equal(cardWidthFactorForNote({ cardStyle: "id_card" }), 1.12);

  const sampleNote = {
    id: "note-secret-1",
    roomId: "room-1",
    authorId: "gm-1",
    authorName: "GM",
    title: "地下室钥匙",
    body: "藏在第三块松动砖后面",
    color: "ivory",
    pinColor: "blue",
    cardStyle: "id_card",
    x: 0,
    y: 0,
    rotation: 0,
    layer: 1,
    imageUrl: "https://example.com/secret.png",
    imagePath: "secret.png",
    media: [{ id: "m1", kind: "image", path: "secret.png" }],
    capabilities: [
      {
        id: "cap-1",
        type: "event_clock",
        enabled: true,
        data: { name: "潮汐倒计时", value: 2, segments: 6 },
      },
    ],
    archivedAt: "2026-12-16T00:00:00.000Z",
    version: 1,
    updatedAt: "2026-12-16T00:00:00.000Z",
  };

  assert.equal(maskNoteForArchivePreview(sampleNote, true), sampleNote);
  const masked = maskNoteForArchivePreview(sampleNote, false);
  assert.equal(masked.title, "机密便签");
  assert.equal(masked.body, "");
  assert.equal(masked.imageUrl, null);
  assert.equal(masked.media.length, 0);
  assert.equal(masked.cardStyle, "note");
  assert.equal(masked.capabilities.length, 1);
  assert.equal(masked.capabilities[0].type, "secret");

  const readableStyle = realNoteCardSizeStyle(sampleNote, true);
  assert.equal(readableStyle["--note-aspect"], String(paperAspect(sampleNote)));
  assert.equal(readableStyle["--note-width-factor"], "1.12");

  const maskedStyle = realNoteCardSizeStyle(sampleNote, false);
  assert.equal(maskedStyle["--note-aspect"], String(paperAspect(masked)));
  assert.equal(maskedStyle["--note-width-factor"], "1");

  const fontSample = collectNoteFontSample(sampleNote);
  assert.match(fontSample, /地下室钥匙/);
  assert.match(fontSample, /潮汐倒计时/);

  const physicalHtml = renderToStaticMarkup(
    createElement(RealNoteCardSurface, {
      note: { ...sampleNote, cardStyle: "note" },
      readable: true,
    }),
  );
  assert.match(physicalHtml, /real-note-card-canvas/);
  assert.match(physicalHtml, /real-note-card-pin/);
  assert.match(physicalHtml, /地下室钥匙/);

  const idCardHtml = renderToStaticMarkup(
    createElement(RealNoteCardSurface, {
      note: sampleNote,
      readable: true,
    }),
  );
  assert.match(idCardHtml, /real-note-card-surface is-id-card/);
  assert.doesNotMatch(idCardHtml, /real-note-card-pin/);

  const maskedHtml = renderToStaticMarkup(
    createElement(RealNoteCardSurface, {
      note: sampleNote,
      readable: false,
    }),
  );
  assert.match(maskedHtml, /机密便签/);
  assert.doesNotMatch(maskedHtml, /地下室钥匙/);

  assert.equal(
    resolveNoteCoverImageUrl({
      imageUrl: "https://example.com/primary.png",
      media: [{ id: "m1", path: "m1.png", url: "https://example.com/media.png" }],
    }),
    "https://example.com/primary.png",
  );
  assert.equal(
    resolveNoteCoverImageUrl({
      imageUrl: null,
      media: [
        { id: "m0", path: "empty.png", url: "   " },
        { id: "m1", path: "m1.png", url: "https://example.com/media.png" },
      ],
    }),
    "https://example.com/media.png",
  );
  assert.equal(resolveNoteCoverImageUrl({ imageUrl: null, media: [] }), null);

  const burnedNote = {
    ...sampleNote,
    cardStyle: "polaroid",
    imageUrl: null,
    media: [{ id: "m2", path: "p.png", url: "https://example.com/polaroid.png" }],
    burn: {
      mode: "scorched",
      topology: "corner",
      progress: 0.42,
      origin: [0.9, 0.1],
    },
  };
  assert.equal(hasNoteBurn(sampleNote), false);
  assert.equal(hasNoteBurn(burnedNote), true);

  const polaroidAspect = paperAspect(burnedNote);
  const burnedHtml = renderToStaticMarkup(
    createElement(RealNoteCardSurface, {
      note: burnedNote,
      readable: true,
    }),
  );
  assert.match(burnedHtml, /real-note-card-surface\s+is-burned/);
  assert.match(burnedHtml, new RegExp(`--note-aspect:${polaroidAspect}`));
  assert.match(
    burnedHtml,
    new RegExp(`width="768"[^>]*height="${Math.round(768 / polaroidAspect)}"`),
  );

  const terminalBurnedHtml = renderToStaticMarkup(
    createElement(RealNoteCardSurface, {
      note: burnedNote,
      readable: true,
      terminalMode: "green",
    }),
  );
  assert.doesNotMatch(terminalBurnedHtml, /\bis-burned\b/);

  const idAspect = paperAspect(sampleNote);
  assert.match(
    idCardHtml,
    new RegExp(`width="1024"[^>]*height="${Math.round(1024 / idAspect)}"`),
  );
});

test("archiveItemWidthFor 与 2D 归档卡片宽度系数对齐", () => {
  assert.equal(archiveItemWidthFor({ cardStyle: "note" }, 0.5, 0.54), 0.5);
  assert.equal(archiveItemWidthFor({ cardStyle: "dossier" }, 0.5, 0.54), 0.5);
  assert.equal(
    archiveItemWidthFor({ cardStyle: "polaroid" }, 0.5, 0.54),
    0.5 * 0.72,
  );
  assert.equal(archiveItemWidthFor({ cardStyle: "id_card" }, 0.5, 0.8), 0.5 * 1.12);
  assert.equal(archiveItemWidthFor({ cardStyle: "id_card" }, 0.5, 0.54), 0.54);
});

test("ArchiveWell.setArchived 同步烧灼状态、alphaTest 与封面/烧灼预览键", () => {
  const { well } = createWellStub({ count: 0 });
  const burnUpdates = [];
  const scaleCalls = [];
  well.zone = { width: 0.7, height: 0.5 };
  well.preview = {
    visible: false,
    scale: {
      set(x, y, z) {
        scaleCalls.push([x, y, z]);
      },
    },
    position: { set() {} },
  };
  well.previewMaterial = { alphaTest: 0.08, dispose() {} };
  well.burnHooks = {
    update(note, aspect) {
      burnUpdates.push({ note, aspect });
      return note?.burn && note.burn.mode !== "none" ? 1 : 0;
    },
  };

  well.setArchived([]);
  assert.equal(well.previewMaterial.alphaTest, 0);
  assert.equal(burnUpdates.at(-1).note, null);

  const mediaBurnNote = {
    id: "n-burn",
    title: "残页",
    body: "焦痕",
    cardStyle: "dossier",
    color: "ivory",
    capabilities: [],
    imageUrl: null,
    media: [{ id: "m1", path: "burn.png", url: "https://example.com/burn.png" }],
    burn: {
      mode: "scorched",
      topology: "perimeter",
      progress: 0.35,
      origin: [0.5, 0.5],
    },
    archivedAt: "2026-12-16T01:00:00.000Z",
  };
  const expectedKey = JSON.stringify([
    mediaBurnNote.id,
    mediaBurnNote.title,
    mediaBurnNote.body,
    mediaBurnNote.cardStyle,
    mediaBurnNote.color,
    mediaBurnNote.capabilities,
    "https://example.com/burn.png",
    mediaBurnNote.burn,
    null,
  ]);
  well.previewKey = expectedKey;
  well.setArchived([mediaBurnNote]);
  assert.equal(well.previewMaterial.alphaTest, 0.08);
  assert.equal(burnUpdates.at(-1).note, mediaBurnNote);
  assert.equal(burnUpdates.at(-1).aspect, paperAspect(mediaBurnNote));
  assert.equal(scaleCalls.length, 1);

  well.ctx.surfaceInk.terminalMode = "green";
  well.previewKey = JSON.stringify([
    mediaBurnNote.id,
    mediaBurnNote.title,
    mediaBurnNote.body,
    mediaBurnNote.cardStyle,
    mediaBurnNote.color,
    mediaBurnNote.capabilities,
    "https://example.com/burn.png",
    mediaBurnNote.burn,
    "green",
  ]);
  well.setArchived([mediaBurnNote]);
  assert.equal(burnUpdates.at(-1).note, null);
  assert.equal(well.previewMaterial.alphaTest, 0);

  well.ctx.surfaceInk.terminalMode = null;
  const idNote = {
    ...mediaBurnNote,
    id: "n-id",
    cardStyle: "id_card",
    burn: null,
  };
  well.previewKey = JSON.stringify([
    idNote.id,
    idNote.title,
    idNote.body,
    idNote.cardStyle,
    idNote.color,
    idNote.capabilities,
    "https://example.com/burn.png",
    null,
    null,
  ]);
  well.setArchived([idNote]);
  assert.equal(well.previewMaterial.alphaTest, 0.08);
});

test("ArchiveWell 打开归档盒时隐藏缩略图，关闭后按落位或延时恢复", async () => {
  const { well, stamps, getInvalidations } = createWellStub({ count: 2 });
  assert.equal(well.preview.visible, true);

  well.setArchiveMode(true);
  assert.equal(well.archiveMode, true);
  assert.equal(well.preview.visible, false);
  assert.equal(stamps.at(-1), "← 返回台面");
  assert.ok(getInvalidations() >= 1);

  well.setCount(3);
  assert.equal(well.preview.visible, false);
  assert.equal(stamps.at(-1), "← 返回台面");

  well.setArchiveMode(false, { delayPreviewMs: 35 });
  assert.equal(well.archiveMode, false);
  assert.equal(well.previewSuppressed, true);
  assert.equal(well.preview.visible, false);
  assert.equal(stamps.at(-1), "归档盒");

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(well.previewSuppressed, false);
  assert.equal(well.preview.visible, true);

  well.setArchiveMode(true);
  assert.equal(well.preview.visible, false);
  well.setArchiveMode(false, { delayPreviewMs: 45 });
  well.setArchiveMode(true);
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(well.archiveMode, true);
  assert.equal(well.preview.visible, false);

  well.setArchiveMode(false, { waitForLanding: true });
  assert.equal(well.preview.visible, false);
  well.revealPreview();
  assert.equal(well.previewSuppressed, false);
  assert.equal(well.preview.visible, true);

  well.setArchiveMode(true);
  well.setArchiveMode(false, { delayPreviewMs: 35 });
  well.dispose();
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(well.preview.visible, false);
});

test("NoteField.setArchiveView 在关闭落位期间忽略重复关闭并等待 3D 纸卡入盒", () => {
  const { well } = createWellStub({ count: 2 });
  const landedCallbacks = [];
  const field = Object.create(NoteField.prototype);
  field.archiveMode = true;
  field.archiveVisibleIds = ["n1"];
  field.hovered = null;
  field.callbacks = {};
  field.exitingArchiveCards = new Set();
  field.ctx = {
    counter: {
      get: () => ({
        layout: { indentWidth: 4, indentHeight: 3 },
        zone: { x: 1.2, z: 0.8, width: 0.7, height: 0.5 },
      }),
    },
    counterObject: { well },
  };
  const fakeCard = {
    note: { id: "n1" },
    object: { position: { x: 0, z: 0 } },
    exitToWell(wellX, wellZ, delay, done) {
      landedCallbacks.push({ wellX, wellZ, delay, done });
    },
    dispose() {},
  };
  field.archiveCards = new Map([["n1", fakeCard]]);
  well.setArchiveMode(true);
  assert.equal(well.preview.visible, false);

  field.setArchiveView(false);
  assert.equal(field.archiveMode, false);
  assert.equal(landedCallbacks.length, 1);
  assert.equal(well.preview.visible, false);
  assert.equal(well.previewSuppressed, true);

  field.setArchiveView(false);
  assert.equal(well.preview.visible, false);
  assert.equal(well.previewSuppressed, true);

  landedCallbacks[0].done();
  assert.equal(well.previewSuppressed, false);
  assert.equal(well.preview.visible, true);

  field.setArchiveView(true, []);
  assert.equal(well.archiveMode, true);
  assert.equal(well.preview.visible, false);
  field.setArchiveView(false, null, { delayPreviewMs: 230 });
  assert.equal(well.archiveMode, false);
  assert.equal(well.previewSuppressed, true);
  assert.equal(well.preview.visible, false);
  field.setArchiveView(false);
  assert.equal(well.previewSuppressed, true);
  well.dispose();
});

test("NoteField.resolveArchiveAnchor 支持从便签堆当前位置展开与收拢，而非再次从右下角飞出", () => {
  const field = Object.create(NoteField.prototype);
  field.canvas = {};
  field.ctx = {
    app: { camera: {} },
    counter: {
      get: () => ({
        layout: { indentWidth: 4, indentHeight: 3 },
        zone: { x: 1.4, z: 0.9, width: 0.7, height: 0.5 },
      }),
    },
  };
  field.point = ({ clientX, clientY }) => ({
    x: (clientX - 500) * 0.004,
    z: (clientY - 300) * 0.004,
  });

  const fromClient = field.resolveArchiveAnchor({
    clientX: 250,
    clientY: 300,
    fromPile: true,
  });
  assert.equal(fromClient.fromPile, true);
  assert.equal(fromClient.x, -1);
  assert.equal(fromClient.z, 0);

  field.point = () => null;
  const fallbackPile = field.resolveArchiveAnchor({ fromPile: true });
  assert.equal(fallbackPile.fromPile, true);
  assert.ok(fallbackPile.x < 0, "便签堆兜底锚点应位于台面左侧而非右下角归档盒");

  const defaultWell = field.resolveArchiveAnchor(null);
  assert.equal(defaultWell.fromPile, false);
  assert.equal(defaultWell.x, 1.4);

  // Returning from notes -> piles should gather 3D cards to the left note pile & invoke onLanded
  const { well } = createWellStub({ count: 2 });
  field.ctx.counterObject = { well };
  field.archiveMode = true;
  field.hovered = null;
  field.callbacks = {};
  field.exitingArchiveCards = new Set();
  const exitCalls = [];
  const fakeCard = {
    note: { id: "n-gather" },
    object: { position: { x: 0.4, z: 0.1 } },
    exitToWell(destX, destZ, delay, done, opts) {
      exitCalls.push({ destX, destZ, delay, done, opts });
    },
    dispose() {},
  };
  field.archiveCards = new Map([["n-gather", fakeCard]]);
  let landed = false;
  field.point = ({ clientX, clientY }) => ({
    x: (clientX - 500) * 0.004,
    z: (clientY - 300) * 0.004,
  });
  field.setArchiveView(true, [], {
    target: { clientX: 250, clientY: 300, fromPile: true },
    onLanded: () => {
      landed = true;
    },
  });
  assert.equal(exitCalls.length, 1);
  assert.ok(
    exitCalls[0].destX < -0.5,
    "返回归档盒时 3D 便签应飞回左侧便签堆位置而非右下角归档盒",
  );
  assert.equal(exitCalls[0].opts?.endScale, 0.88);
  assert.equal(landed, false);
  exitCalls[0].done();
  assert.equal(landed, true, "全部 3D 便签落回便签堆后应立即触发 onLanded 无缝接管 DOM 便签堆");
  well.dispose();
});

test("NoteField 返回便签堆时按 noteId 精准对齐槽位/旋转/高度且全部落齐后再统一销毁", () => {
  const field = Object.create(NoteField.prototype);
  let invalidated = 0;
  const { well } = createWellStub({ count: 3 });
  field.canvas = {};
  field.ctx = {
    app: {
      camera: {},
      invalidate() {
        invalidated += 1;
      },
    },
    counter: {
      get: () => ({
        layout: { indentWidth: 4, indentHeight: 3 },
        zone: { x: 1.4, z: 0.9, width: 0.7, height: 0.5 },
        floorY: -0.02,
      }),
    },
    counterObject: { well },
  };
  field.point = ({ clientX, clientY }) => ({
    x: (clientX - 600) * 0.004,
    z: (clientY - 400) * 0.004,
  });
  field.archiveMode = true;
  field.hovered = null;
  field.callbacks = {};
  field.exitingArchiveCards = new Set();

  const events = [];
  const exitById = new Map();
  const makeCard = (id, width, posX, posZ, layer) => {
    const card = {
      note: { id, layer },
      width,
      object: { position: { x: posX, z: posZ } },
      disposed: false,
      exitToWell(destX, destZ, delay, done, opts) {
        exitById.set(id, { destX, destZ, delay, done, opts, card });
      },
      dispose() {
        card.disposed = true;
        events.push(`dispose:${id}`);
      },
    };
    return card;
  };

  // Intentionally put the top card farther from the left pile and give the bottom card a higher note.layer
  const topCard = makeCard("note-top", 1.0, 1.5, 0.2, 2);
  const bottomCard = makeCard("note-bottom", 0.8, -0.2, 0.0, 95);
  const overflowCard = makeCard("note-overflow", 1.0, 0.9, 0.4, 80);
  field.archiveCards = new Map([
    [topCard.note.id, topCard],
    [bottomCard.note.id, bottomCard],
    [overflowCard.note.id, overflowCard],
  ]);

  field.setArchiveView(true, [], {
    target: {
      clientX: 360,
      clientY: 400,
      fromPile: true,
      cards: {
        "note-bottom": {
          noteId: "note-bottom",
          clientX: 389,
          clientY: 419,
          width: 160,
          height: 120,
          rotDeg: -8.1,
          depthIndex: 0,
        },
        "note-top": {
          noteId: "note-top",
          clientX: 354,
          clientY: 396,
          width: 200,
          height: 120,
          rotDeg: 2.6,
          depthIndex: 1,
        },
      },
    },
    onLanded: () => {
      events.push("landed");
    },
  });

  const bottomExit = exitById.get("note-bottom");
  const topExit = exitById.get("note-top");
  const overflowExit = exitById.get("note-overflow");
  assert.ok(bottomExit && topExit && overflowExit);

  // Coordinates match exact projected noteId slots instead of distance-reordered offsets
  assert.ok(Math.abs(bottomExit.destX - (389 - 600) * 0.004) < 1e-6);
  assert.ok(Math.abs(bottomExit.destZ - (419 - 400) * 0.004) < 1e-6);
  assert.ok(Math.abs(topExit.destX - (354 - 600) * 0.004) < 1e-6);
  assert.ok(Math.abs(topExit.destZ - (396 - 400) * 0.004) < 1e-6);

  // Rotation sign matches CSS clockwise rotation (-rotDeg * PI / 180)
  assert.ok(Math.abs(bottomExit.opts.endYaw - (8.1 * Math.PI) / 180) < 1e-6);
  assert.ok(Math.abs(topExit.opts.endYaw - (-2.6 * Math.PI) / 180) < 1e-6);

  // Exact scale projected from pixel width / world card width (200 * 0.004 / 1.0 = 0.8; 160 * 0.004 / 0.8 = 0.8)
  assert.ok(Math.abs(topExit.opts.endScale - 0.8) < 1e-6);
  assert.ok(Math.abs(bottomExit.opts.endScale - 0.8) < 1e-6);

  // Unified floorY layering ignores note.layer and keeps top > bottom > overflow
  assert.ok(topExit.opts.targetY > bottomExit.opts.targetY);
  assert.ok(bottomExit.opts.targetY > overflowExit.opts.targetY);
  assert.ok(topExit.delay > bottomExit.delay);

  // Early arriving cards stay visible until all cards land; then onLanded runs before batch dispose
  overflowExit.done();
  bottomExit.done();
  assert.equal(overflowCard.disposed, false);
  assert.equal(bottomCard.disposed, false);
  assert.deepEqual(events, []);

  topExit.done();
  assert.equal(events[0], "landed");
  assert.equal(topCard.disposed, true);
  assert.equal(bottomCard.disposed, true);
  assert.equal(overflowCard.disposed, true);
  assert.equal(field.exitingArchiveCards.size, 0);
  assert.ok(invalidated >= 1);
  well.dispose();
});

test("Inspector 新建便签不提供证件卡纸张选项，旧证件卡编辑仅保留禁用回退项", () => {
  assert.deepEqual(
    CREATABLE_NOTE_STYLES.map((item) => item.value),
    ["note", "polaroid", "dossier", "urgent"],
  );
  const createHtml = renderToStaticMarkup(
    createElement(NoteStyleSelect, {
      value: "note",
      allowLegacyIdCard: false,
      onChange() {},
    }),
  );
  assert.match(createHtml, /value="note"/);
  assert.match(createHtml, /value="polaroid"/);
  assert.match(createHtml, /value="dossier"/);
  assert.match(createHtml, /value="urgent"/);
  assert.doesNotMatch(createHtml, /value="id_card"/);
  assert.doesNotMatch(createHtml, /证件卡/);

  const editNormalHtml = renderToStaticMarkup(
    createElement(NoteStyleSelect, {
      value: "dossier",
      allowLegacyIdCard: true,
      onChange() {},
    }),
  );
  assert.doesNotMatch(editNormalHtml, /value="id_card"/);
  assert.doesNotMatch(editNormalHtml, /证件卡/);

  const legacyIdCardHtml = renderToStaticMarkup(
    createElement(NoteStyleSelect, {
      value: "id_card",
      allowLegacyIdCard: true,
      onChange() {},
    }),
  );
  assert.match(legacyIdCardHtml, /<option[^>]*value="id_card"[^>]*disabled/);
  assert.match(legacyIdCardHtml, /证件卡（旧版）/);
});

test("NoteField 3D 便签堆复用已挂载纸卡、仅压制被覆盖图钉且重复关闭不误杀离场卡", () => {
  const { well } = createWellStub({ count: 3 });
  const field = Object.create(NoteField.prototype);
  field.archiveMode = true;
  field.archiveLayout = "grid";
  field.archivePileCards = null;
  field.archiveVisibleIds = ["n1", "n2", "n3"];
  field.hovered = null;
  field.callbacks = {};
  field.cards = new Map();
  field.linkStartId = null;
  field.exitingArchiveCards = new Set();
  field.object = { add() {}, remove() {} };
  field.notes = [
    { id: "n1", cardStyle: "note", archivedAt: "2026-01-01T00:00:00Z" },
    { id: "n2", cardStyle: "note", archivedAt: "2026-01-02T00:00:00Z" },
    { id: "n3", cardStyle: "note", archivedAt: "2026-01-03T00:00:00Z" },
  ];
  field.ctx = {
    app: { invalidate() {} },
    counter: {
      get: () => ({
        layout: { indentWidth: 4, indentHeight: 3 },
        zone: { x: 1.2, z: 0.8, width: 0.7, height: 0.5 },
        floorY: 0,
      }),
    },
    counterObject: { well },
  };
  field.cardWidth = () => 0.5;
  field.pointAtY = (cx, cy) => ({ x: (cx - 500) * 0.004, z: (cy - 300) * 0.004 });

  const makeCard = (id) => {
    const card = {
      note: field.notes.find((n) => n.id === id),
      width: 0.42,
      height: 0.42,
      pinSuppressed: false,
      glides: 0,
      disposed: false,
      overridePose: null,
      object: {
        position: { x: 0, y: 0.012, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
        scale: { x: 1, setScalar(s) { this.x = s; } },
      },
      update(note, w) { this.note = note; this.width = w; },
      setOverridePose(pose) { this.overridePose = pose; },
      setPinSuppressed(flag) { this.pinSuppressed = Boolean(flag); },
      glideToOverride() { this.glides += 1; },
      exitToWell(_x, _z, _d, done) { this._done = done; },
      dispose() { this.disposed = true; },
    };
    return card;
  };

  const c1 = makeCard("n1");
  const c2 = makeCard("n2");
  const c3 = makeCard("n3");
  field.archiveCards = new Map([["n1", c1], ["n2", c2], ["n3", c3]]);

  field.setArchiveView(true, ["n1", "n2"], {
    layout: "pile",
    enterFrom: "grid",
    cards: {
      n1: { noteId: "n1", clientX: 300, clientY: 300, width: 100, height: 100, rotDeg: 0, depthIndex: 0 },
      n2: { noteId: "n2", clientX: 300, clientY: 300, width: 100, height: 100, rotDeg: 0, depthIndex: 1 },
    },
  });

  assert.equal(field.archiveLayout, "pile");
  assert.equal(field.archiveCards.get("n1"), c1);
  assert.equal(field.archiveCards.get("n2"), c2);
  assert.equal(c1.glides, 1);
  assert.equal(c2.glides, 1);
  assert.equal(c1.pinSuppressed, true);
  assert.equal(c2.pinSuppressed, false);
  assert.equal(field.exitingArchiveCards.has(c3), true);
  assert.equal(field.at({ x: 0, z: 0 }), null);

  field.setArchiveView(false);
  assert.equal(field.exitingArchiveCards.has(c1), true);
  assert.equal(c1.disposed, false);
  field.setArchiveView(false);
  assert.equal(c1.disposed, false);
  assert.equal(field.exitingArchiveCards.has(c1), true);
  well.dispose();
});
