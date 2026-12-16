import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SURFACE_THEME,
  PHYSICAL_MATERIAL_IDS,
  PHYSICAL_THEME_PRESETS,
  SURFACE_MATERIALS,
  applyTrayInkTokens,
  loadThemeForRoomSurfaceMode,
  resolveSurfaceTheme,
  resolveTrayInk,
  saveScopedSurfaceTheme,
} from "../src/scene/surfacePresets.js";
import {
  extractCainClockSubtitle,
  isCainPressureClock,
  isCainTensionClock,
  resolveCainSurfaceClockLayout,
} from "../src/scene/cainHuntClock.ts";

function installMemoryStorage() {
  const map = new Map();
  globalThis.localStorage = {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
  return map;
}

function installFakeDocument() {
  const dataset = {};
  const props = new Map();
  const prevDocument = globalThis.document;
  globalThis.document = {
    documentElement: {
      dataset,
      style: {
        setProperty(name, value) {
          props.set(name, String(value));
        },
        removeProperty(name) {
          props.delete(name);
        },
      },
    },
  };
  return {
    dataset,
    props,
    restore() {
      globalThis.document = prevDocument;
    },
  };
}

test("CAIN preset is registered cleanly without changing defaults or misclassifying custom combinations", () => {
  assert.equal(DEFAULT_SURFACE_THEME.presetId, "victorian_club");

  const cainPreset = PHYSICAL_THEME_PRESETS.find((p) => p.id === "cain_hunt");
  assert.ok(cainPreset, "PHYSICAL_THEME_PRESETS should include cain_hunt");
  assert.equal(cainPreset.label, "CAIN · 通用狩猎台");
  assert.equal(cainPreset.frameId, "brushed_metal");
  assert.equal(cainPreset.trayId, "cain_graphite_cement");
  assert.equal(cainPreset.worldId, "physical");
  assert.equal(cainPreset.shellKind, "counter3d");
  assert.ok(SURFACE_MATERIALS.cain_graphite_cement);
  assert.ok(PHYSICAL_MATERIAL_IDS.includes("cain_graphite_cement"));

  const resolvedCain = resolveSurfaceTheme({
    presetId: "cain_hunt",
    framePreset: "brushed_metal",
    trayPreset: "cain_graphite_cement",
  });
  assert.equal(resolvedCain.presetId, "cain_hunt");
  assert.equal(resolvedCain.worldId, "physical");
  assert.equal(resolveTrayInk(resolvedCain).surfaceVariant, "cain_hunt");

  const customMetalCement = resolveSurfaceTheme({
    presetId: "custom",
    framePreset: "brushed_metal",
    trayPreset: "micro_cement",
  });
  assert.equal(customMetalCement.presetId, "custom");
  assert.equal(resolveTrayInk(customMetalCement).surfaceVariant, null);

  const customFrameWithCainTray = resolveSurfaceTheme({
    presetId: "custom",
    framePreset: "nero_marble",
    trayPreset: "cain_graphite_cement",
  });
  assert.equal(customFrameWithCainTray.presetId, "custom");
  assert.equal(resolveTrayInk(customFrameWithCainTray).surfaceVariant, null);

  const resolvedDefault = resolveSurfaceTheme(DEFAULT_SURFACE_THEME);
  assert.equal(resolvedDefault.presetId, "victorian_club");
  assert.equal(resolveTrayInk(resolvedDefault).surfaceVariant, null);
});

test("applyTrayInkTokens toggles data-tray-variant strictly for physical cain_hunt preset", () => {
  const fakeDoc = installFakeDocument();
  try {
    applyTrayInkTokens({
      presetId: "cain_hunt",
      framePreset: "brushed_metal",
      trayPreset: "cain_graphite_cement",
    });
    assert.equal(fakeDoc.dataset.trayVariant, "cain_hunt");

    applyTrayInkTokens({
      presetId: "custom",
      framePreset: "brushed_metal",
      trayPreset: "micro_cement",
    });
    assert.equal("trayVariant" in fakeDoc.dataset, false);

    applyTrayInkTokens({
      presetId: "cain_hunt",
      framePreset: "brushed_metal",
      trayPreset: "cain_graphite_cement",
    });
    assert.equal(fakeDoc.dataset.trayVariant, "cain_hunt");

    applyTrayInkTokens({
      presetId: "custom",
      framePreset: "nero_marble",
      trayPreset: "cain_graphite_cement",
    });
    assert.equal("trayVariant" in fakeDoc.dataset, false);

    applyTrayInkTokens({
      presetId: "cain_hunt",
      framePreset: "brushed_metal",
      trayPreset: "cain_graphite_cement",
    });
    applyTrayInkTokens({
      presetId: "nostromo_crt",
      framePreset: "blue_metal_plate",
      trayPreset: "crt_phosphor_green",
    });
    assert.equal("trayVariant" in fakeDoc.dataset, false);

    applyTrayInkTokens({
      presetId: "cain_hunt",
      framePreset: "brushed_metal",
      trayPreset: "cain_graphite_cement",
    });
    applyTrayInkTokens(DEFAULT_SURFACE_THEME);
    assert.equal("trayVariant" in fakeDoc.dataset, false);
  } finally {
    fakeDoc.restore();
  }
});

test("CAIN preset persists per room and switches back cleanly", () => {
  installMemoryStorage();
  const cainTheme = {
    presetId: "cain_hunt",
    framePreset: "brushed_metal",
    trayPreset: "cain_graphite_cement",
  };
  saveScopedSurfaceTheme("room-cain", "physical", cainTheme);
  const reloaded = loadThemeForRoomSurfaceMode("room-cain", "physical");
  assert.equal(reloaded.presetId, "cain_hunt");
  assert.equal(reloaded.framePreset, "brushed_metal");
  assert.equal(reloaded.trayPreset, "cain_graphite_cement");

  saveScopedSurfaceTheme("room-cain", "physical", DEFAULT_SURFACE_THEME);
  const restored = loadThemeForRoomSurfaceMode("room-cain", "physical");
  assert.equal(restored.presetId, "victorian_club");
  assert.equal(resolveTrayInk(restored).surfaceVariant, null);
});

test("CAIN hunting clock matching enforces exact names and CAIN 1.3 capacities", () => {
  const pressure = {
    key: "n1:c1",
    noteId: "n1",
    name: "压迫 PRESSURE",
    segments: 6,
    value: 4,
  };
  const tension = {
    key: "n2:c2",
    noteId: "n2",
    name: "紧张 TENSION",
    segments: 3,
    value: 2,
  };
  const wrongCapPressure = {
    key: "n3:c3",
    noteId: "n3",
    name: "PRESSURE",
    segments: 4,
    value: 2,
  };
  const nonCainSix = {
    key: "n4:c4",
    noteId: "n4",
    name: "潮水正在上涨",
    segments: 6,
    value: 3,
    consequence: "港口淹没",
  };
  const executionClock = {
    key: "n5:c5",
    noteId: "n5",
    name: "处决时钟 · OGRE",
    segments: 10,
    value: 5,
    consequence: "钉入亚伯之钉",
  };

  assert.equal(isCainPressureClock(pressure), true);
  assert.equal(isCainTensionClock(pressure), false);
  assert.equal(isCainTensionClock(tension), true);
  assert.equal(isCainPressureClock(tension), false);
  assert.equal(isCainPressureClock(wrongCapPressure), false);
  assert.equal(isCainPressureClock(nonCainSix), false);
  assert.equal(isCainPressureClock(executionClock), false);
  assert.equal(isCainTensionClock(executionClock), false);

  assert.equal(extractCainClockSubtitle(pressure, "pressure"), "压  迫");
  assert.equal(
    extractCainClockSubtitle({ ...pressure, name: "压迫 · OGRE" }, "pressure"),
    "压  迫 · OGRE",
  );
  assert.equal(extractCainClockSubtitle(tension, "tension"), "紧  张");
});

test("resolveCainSurfaceClockLayout handles empty room, pairing, manual override, generic clocks, and suppression", () => {
  const pressure = {
    key: "p1:cap",
    noteId: "p1",
    name: "压迫",
    segments: 6,
    value: 4,
  };
  const tension = {
    key: "t1:cap",
    noteId: "t1",
    name: "紧张",
    segments: 3,
    value: 2,
  };
  const nonCainSix = {
    key: "o1:cap",
    noteId: "o1",
    noteTitle: "码头调查",
    name: "潮水正在上涨",
    segments: 6,
    value: 3,
    consequence: "退路断绝",
  };
  const execution = {
    key: "e1:cap",
    noteId: "e1",
    name: "处决时钟",
    segments: 10,
    value: 7,
    consequence: "彻底处决原罪",
  };

  const empty = resolveCainSurfaceClockLayout({ activeClock: null, clocks: [] });
  assert.equal(empty.mode, "idle");
  assert.equal(empty.mainClock, null);
  assert.equal(empty.tensionClock, null);
  assert.equal(empty.showCainRules, false);

  const suppressed = resolveCainSurfaceClockLayout({
    activeClock: pressure,
    clocks: [pressure, tension],
    suppressed: true,
  });
  assert.equal(suppressed.mode, "frame-only");
  assert.equal(suppressed.mainClock, null);

  const pairedFromPressure = resolveCainSurfaceClockLayout({
    activeClock: pressure,
    clocks: [tension, pressure],
    explicitSelection: false,
  });
  assert.equal(pairedFromPressure.mode, "clock");
  assert.equal(pairedFromPressure.mainClock?.key, pressure.key);
  assert.equal(pairedFromPressure.mainKind, "pressure");
  assert.equal(pairedFromPressure.tensionClock?.key, tension.key);
  assert.equal(pairedFromPressure.showCainRules, true);

  const pairedFromAutoTension = resolveCainSurfaceClockLayout({
    activeClock: tension,
    clocks: [tension, pressure],
    explicitSelection: false,
  });
  assert.equal(pairedFromAutoTension.mainClock?.key, pressure.key);
  assert.equal(pairedFromAutoTension.mainKind, "pressure");
  assert.equal(pairedFromAutoTension.tensionClock?.key, tension.key);

  const manualPinnedTension = resolveCainSurfaceClockLayout({
    activeClock: tension,
    clocks: [tension, pressure],
    explicitSelection: true,
  });
  assert.equal(manualPinnedTension.mainClock?.key, tension.key);
  assert.equal(manualPinnedTension.mainKind, "tension");
  assert.equal(manualPinnedTension.tensionClock, null);
  assert.equal(manualPinnedTension.showCainRules, true);

  const genericSix = resolveCainSurfaceClockLayout({
    activeClock: nonCainSix,
    clocks: [nonCainSix],
    explicitSelection: false,
  });
  assert.equal(genericSix.mode, "clock");
  assert.equal(genericSix.mainKind, "generic");
  assert.equal(genericSix.mainClock?.name, "潮水正在上涨");
  assert.equal(genericSix.showCainRules, false);
  assert.equal(genericSix.tensionClock, null);

  const executionWithTension = resolveCainSurfaceClockLayout({
    activeClock: execution,
    clocks: [execution, tension],
    explicitSelection: true,
  });
  assert.equal(executionWithTension.mainKind, "generic");
  assert.equal(executionWithTension.mainClock?.segments, 10);
  assert.equal(executionWithTension.showCainRules, false);
  assert.equal(executionWithTension.tensionClock?.key, tension.key);

  const archivedTensionRemoved = resolveCainSurfaceClockLayout({
    activeClock: pressure,
    clocks: [pressure],
  });
  assert.equal(archivedTensionRemoved.tensionClock, null);
});
