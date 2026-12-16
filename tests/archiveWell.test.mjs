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
  maskNoteForArchivePreview,
  realNoteCardSizeStyle,
  resolvePinColor,
  shouldShowNotePin,
} from "../src/ui/archiveNoteSurface.ts";

let server;
let ArchiveWell;
let NoteField;
let RealNoteCardSurface;

before(async () => {
  server = await createServer({
    configFile: false,
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ ArchiveWell } = await server.ssrLoadModule("/src/scene/ArchiveWell.js"));
  ({ NoteField } = await server.ssrLoadModule("/src/scene/NoteField.js"));
  ({ RealNoteCardSurface } = await server.ssrLoadModule(
    "/src/ui/RealNoteCardSurface.tsx",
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
