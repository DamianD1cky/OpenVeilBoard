import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NOTE_SCALE,
  MAX_NOTE_SCALE,
  MIN_NOTE_SCALE,
  NOTE_SCALE_PRESETS,
  loadLastNoteScale,
  loadSavedNoteScale,
  matchNoteScalePreset,
  normalizeNoteScale,
  saveNoteScale,
} from "../src/scene/noteScalePrefs.js";

function withMockStorage(fn) {
  const prev = globalThis.localStorage;
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
  try {
    fn(map);
  } finally {
    if (prev === undefined) {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = prev;
    }
  }
}

test("normalizeNoteScale 钳制边界并安全兜底非法输入", () => {
  assert.equal(normalizeNoteScale(0.2), MIN_NOTE_SCALE);
  assert.equal(normalizeNoteScale(2.5), MAX_NOTE_SCALE);
  assert.equal(normalizeNoteScale(0.784), 0.78);
  assert.equal(normalizeNoteScale("bad"), DEFAULT_NOTE_SCALE);
  assert.equal(normalizeNoteScale(0), DEFAULT_NOTE_SCALE);
  assert.equal(normalizeNoteScale(-1), DEFAULT_NOTE_SCALE);
});

test("NOTE_SCALE_PRESETS 覆盖 4 档缩放且 matchNoteScalePreset 精确匹配", () => {
  assert.equal(NOTE_SCALE_PRESETS.length, 4);
  assert.equal(matchNoteScalePreset(0.62)?.id, "dense");
  assert.equal(matchNoteScalePreset(0.78)?.id, "compact");
  assert.equal(matchNoteScalePreset(1)?.id, "standard");
  assert.equal(matchNoteScalePreset(1.15)?.id, "large");
  assert.equal(matchNoteScalePreset(0.9), null);
});

test("saveNoteScale 按房间隔离保存并同步最近使用偏好", () => {
  withMockStorage(() => {
    assert.equal(loadSavedNoteScale("room-a"), DEFAULT_NOTE_SCALE);
    saveNoteScale("room-a", 0.62);
    assert.equal(loadSavedNoteScale("room-a"), 0.62);
    assert.equal(loadLastNoteScale(), 0.62);
    assert.equal(loadSavedNoteScale("room-b"), 0.62);

    saveNoteScale("room-b", 1.15);
    assert.equal(loadSavedNoteScale("room-a"), 0.62);
    assert.equal(loadSavedNoteScale("room-b"), 1.15);
    assert.equal(loadLastNoteScale(), 1.15);
  });
});
