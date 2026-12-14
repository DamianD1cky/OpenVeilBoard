import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_NOIR_COMIC_THEME,
  NOIR_COMIC_THEME_PRESETS,
  NOIR_FRAME_MATERIAL_IDS,
  NOIR_TRAY_MATERIAL_IDS,
  SURFACE_MATERIALS,
  applyTrayInkTokens,
  isTerminalSurfaceTheme,
  loadSavedNoirComicTheme,
  loadSavedPhysicalTheme,
  loadSavedSurfaceTheme,
  loadSavedTerminalTheme,
  loadSavedViewMode,
  loadSavedWorldTheme,
  renderProceduralCanvases,
  resolveSurfaceTheme,
  resolveTrayInk,
  saveSurfaceTheme,
} from "../src/scene/surfacePresets.js";
import { buildNoteCardTextureKey } from "../src/features/polaroids/noteTexture.js";
import { buildRopeTagKey } from "../src/scene/RopeLinkLayer.js";
import {
  DEFAULT_COMIC_PARAMS,
  comicDepthBindingWgsl,
  comicPostWgsl,
} from "../src/scene/comicPostWgsl.js";
import { compositeFragment } from "../src/scene/post.js";

function makeMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    key(index) {
      return [...store.keys()][index] ?? null;
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    _map: store,
  };
}

function makeMockDocument() {
  const props = new Map();
  const dataset = {};
  return {
    documentElement: {
      dataset,
      style: {
        setProperty(name, value) {
          props.set(name, String(value));
        },
        removeProperty(name) {
          props.delete(name);
        },
        getPropertyValue(name) {
          return props.get(name) ?? "";
        },
      },
    },
    _props: props,
  };
}

function makeMockCanvas(size) {
  let lastImageData = null;
  return {
    width: size,
    height: size,
    getContext() {
      return {
        createImageData(w, h) {
          return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
        },
        putImageData(img) {
          lastImageData = img;
        },
      };
    },
    getImageData() {
      return lastImageData;
    },
  };
}

test("surfacePresets resolves 3-world descriptors, Noir-Comic presets, and dim-lighting resolveTrayInk early return", () => {
  assert.equal(NOIR_COMIC_THEME_PRESETS.length, 2);
  assert.ok(NOIR_FRAME_MATERIAL_IDS.includes("noir_ink_frame"));
  assert.ok(NOIR_FRAME_MATERIAL_IDS.includes("noir_neon_frame"));
  assert.ok(NOIR_TRAY_MATERIAL_IDS.includes("mist_ink_paper"));
  assert.ok(NOIR_TRAY_MATERIAL_IDS.includes("neon_rain_slate"));
  for (const matId of [
    "noir_ink_frame",
    "noir_neon_frame",
    "mist_ink_paper",
    "neon_rain_slate",
  ]) {
    assert.equal(SURFACE_MATERIALS[matId].renderStyle, "noir_comic");
    const [diff, norm, rough] = renderProceduralCanvases(matId, makeMockCanvas);
    assert.equal(diff.width, 512);
    assert.equal(norm.width, 512);
    assert.equal(rough.width, 512);
  }

  const physical = resolveSurfaceTheme({
    presetId: "victorian_club",
    framePreset: "walnut",
    trayPreset: "baize_felt",
  });
  assert.equal(physical.worldId, "physical");
  assert.equal(physical.shellKind, "counter3d");
  assert.equal(physical.renderStyle, "default");
  assert.equal(physical.defaultLightingPresetId, null);

  const terminal = resolveSurfaceTheme({
    presetId: "nostromo_crt",
    framePreset: "blue_metal_plate",
    trayPreset: "crt_phosphor_green",
  });
  assert.equal(terminal.worldId, "terminal");
  assert.equal(terminal.shellKind, "terminal2d");
  assert.equal(terminal.renderStyle, "default");
  assert.equal(isTerminalSurfaceTheme(terminal), true);

  const noir = resolveSurfaceTheme(DEFAULT_NOIR_COMIC_THEME);
  assert.equal(noir.worldId, "noir_comic");
  assert.equal(noir.shellKind, "counter3d");
  assert.equal(noir.renderStyle, "noir_comic");
  assert.equal(noir.defaultLightingPresetId, "golden_hour");
  assert.equal(isTerminalSurfaceTheme(DEFAULT_NOIR_COMIC_THEME), false);

  SURFACE_MATERIALS.__test_light_tray = {
    id: "__test_light_tray",
    label: "Test Light Linen",
    kind: "procedural",
    isDark: false,
  };
  try {
    const dimLightTrayInk = resolveTrayInk(
      { presetId: "custom", framePreset: "walnut", trayPreset: "__test_light_tray" },
      { brightness: 0.7, contrast: 1.1, warmth: 4500 },
    );
    assert.equal(dimLightTrayInk.isDark, true);
    assert.equal(dimLightTrayInk.worldId, "physical");
    assert.equal(dimLightTrayInk.shellKind, "counter3d");
    assert.equal(dimLightTrayInk.renderStyle, "default");
    assert.deepEqual(dimLightTrayInk.sheetAccents, {
      mythos: "#b68df0",
      logos: "#e6a94c",
      status: "#66b8c4",
      danger: "#ff8f7a",
    });
  } finally {
    delete SURFACE_MATERIALS.__test_light_tray;
  }
});

test("surfacePresets migrates legacy storage keys into world-scoped keys while keeping compatibility shims", () => {
  const prevLocalStorage = globalThis.localStorage;
  const cid = "camp-world-mig";
  const legacyPhysical = {
    presetId: "custom",
    framePreset: "aged_brass",
    trayPreset: "rough_linen",
  };
  const legacyTerminal = {
    presetId: "orbital_ice_crt",
    framePreset: "blue_metal_plate",
    trayPreset: "crt_phosphor_ice",
  };
  const storage = makeMockStorage({
    [`veilboard:surface:physical:${cid}`]: JSON.stringify(legacyPhysical),
    [`veilboard:surface:terminal:${cid}`]: JSON.stringify(legacyTerminal),
  });
  globalThis.localStorage = storage;
  try {
    assert.deepEqual(loadSavedPhysicalTheme(cid), legacyPhysical);
    assert.deepEqual(loadSavedTerminalTheme(cid), legacyTerminal);
    assert.deepEqual(loadSavedNoirComicTheme(cid), DEFAULT_NOIR_COMIC_THEME);

    const noirNeon = {
      presetId: "neon_rain_noir",
      framePreset: "noir_neon_frame",
      trayPreset: "neon_rain_slate",
    };
    saveSurfaceTheme(cid, noirNeon);

    assert.equal(loadSavedViewMode(cid), "noir_comic");
    assert.deepEqual(loadSavedSurfaceTheme(cid), noirNeon);
    assert.deepEqual(loadSavedWorldTheme("noir_comic", cid), noirNeon);
    assert.ok(storage._map.has(`veilboard:surface:world:noir_comic:${cid}`));
    assert.deepEqual(loadSavedPhysicalTheme(cid), legacyPhysical);
    assert.deepEqual(loadSavedTerminalTheme(cid), legacyTerminal);
  } finally {
    globalThis.localStorage = prevLocalStorage;
  }
});

test("applyTrayInkTokens writes data-surface-style and exact --sheet-accent-* values across all 4 token sets", () => {
  const prevDoc = globalThis.document;
  const mockDoc = makeMockDocument();
  globalThis.document = mockDoc;
  SURFACE_MATERIALS.__test_light_tray = {
    id: "__test_light_tray",
    label: "Test Light Linen",
    kind: "procedural",
    isDark: false,
  };
  try {
    applyTrayInkTokens(
      { presetId: "custom", framePreset: "walnut", trayPreset: "__test_light_tray" },
      { brightness: 1.0, contrast: 1.0, warmth: 5600 },
    );
    assert.equal(mockDoc.documentElement.dataset.surfaceStyle, "default");
    assert.equal(mockDoc.documentElement.dataset.terminalMode, undefined);
    assert.equal(mockDoc._props.get("--sheet-accent-mythos"), "#6b3fa0");
    assert.equal(mockDoc._props.get("--sheet-accent-logos"), "#a86416");
    assert.equal(mockDoc._props.get("--sheet-accent-status"), "#2c6e78");
    assert.equal(mockDoc._props.get("--sheet-accent-danger"), "#982b1d");

    applyTrayInkTokens({
      presetId: "victorian_club",
      framePreset: "walnut",
      trayPreset: "baize_felt",
    });
    assert.equal(mockDoc.documentElement.dataset.surfaceStyle, "default");
    assert.equal(mockDoc._props.get("--sheet-accent-mythos"), "#b68df0");
    assert.equal(mockDoc._props.get("--sheet-accent-logos"), "#e6a94c");
    assert.equal(mockDoc._props.get("--sheet-accent-status"), "#66b8c4");
    assert.equal(mockDoc._props.get("--sheet-accent-danger"), "#ff8f7a");

    applyTrayInkTokens({
      presetId: "nostromo_crt",
      framePreset: "blue_metal_plate",
      trayPreset: "crt_phosphor_green",
    });
    assert.equal(mockDoc.documentElement.dataset.surfaceStyle, "default");
    assert.equal(mockDoc.documentElement.dataset.terminalMode, "green");
    assert.equal(mockDoc._props.get("--sheet-accent-mythos"), "var(--term-bright)");
    assert.equal(mockDoc._props.get("--sheet-accent-logos"), "var(--term-ink)");
    assert.equal(mockDoc._props.get("--sheet-accent-status"), "var(--term-dim)");
    assert.equal(mockDoc._props.get("--sheet-accent-danger"), "#ff6b57");

    applyTrayInkTokens(DEFAULT_NOIR_COMIC_THEME);
    assert.equal(mockDoc.documentElement.dataset.surfaceStyle, "noir_comic");
    assert.equal(mockDoc.documentElement.dataset.terminalMode, undefined);
    assert.equal(mockDoc._props.get("--sheet-accent-mythos"), "#c084fc");
    assert.equal(mockDoc._props.get("--sheet-accent-logos"), "#f5b942");
    assert.equal(mockDoc._props.get("--sheet-accent-status"), "#38bdf8");
    assert.equal(mockDoc._props.get("--sheet-accent-danger"), "#f43f5e");
  } finally {
    delete SURFACE_MATERIALS.__test_light_tray;
    globalThis.document = prevDoc;
  }
});

test("NoteCard textureKey and RopeLinkLayer tagKey invalidate when renderStyle changes", () => {
  const sampleNote = {
    title: "暗巷线索",
    body: "码头仓库的雨夜脚印",
    cardStyle: "dossier",
    color: "ivory",
    capabilities: [],
    imageUrl: "",
  };
  const physicalKey = buildNoteCardTextureKey(sampleNote, null, {
    terminalMode: null,
    renderStyle: "default",
  });
  const noirKey = buildNoteCardTextureKey(sampleNote, null, {
    terminalMode: null,
    renderStyle: "noir_comic",
  });
  assert.notEqual(physicalKey, noirKey);

  const sampleEdge = {
    label: "嫌疑人",
    style: "rope",
    color: "#982b1d",
  };
  const physicalTagKey = buildRopeTagKey(sampleEdge, {
    terminalMode: null,
    renderStyle: "default",
  });
  const noirTagKey = buildRopeTagKey(sampleEdge, {
    terminalMode: null,
    renderStyle: "noir_comic",
  });
  assert.notEqual(physicalTagKey, noirTagKey);
});

test("comicPostWgsl and compositeFragment specialize WGSL cleanly for samples === 1 vs samples === 4", () => {
  assert.deepEqual([...DEFAULT_COMIC_PARAMS], [4.0, 5.0, 0.035, 0.85]);

  const depthSingle = comicDepthBindingWgsl(0, 3, "sceneDepth", 1);
  const depthMsaa = comicDepthBindingWgsl(0, 3, "sceneDepth", 4);
  assert.match(
    depthSingle,
    /@group\(0\) @binding\(3\) var sceneDepth: texture_depth_2d;/,
  );
  assert.match(
    depthMsaa,
    /@group\(0\) @binding\(3\) var sceneDepth: texture_depth_multisampled_2d;/,
  );

  const wgslSingle = comicPostWgsl({ depthVar: "sceneDepth", samples: 1 });
  const wgslMsaa = comicPostWgsl({ depthVar: "sceneDepth", samples: 4 });
  for (const wgsl of [wgslSingle, wgslMsaa]) {
    assert.match(wgsl, /fn comicLinearDepth\(/);
    assert.match(wgsl, /fn comicCelHalftone\(/);
    assert.match(wgsl, /fn comicDepthInkEdge\(/);
    assert.match(wgsl, /fn comicApplyNoirPass\(/);
    assert.match(wgsl, /vec2i\(1, 1\)/);
  }

  const defaultProgram = compositeFragment(false, false, false, "default", 4);
  assert.equal(defaultProgram.id, "composite:000");
  assert.doesNotMatch(defaultProgram.fragment, /texture_depth_/);
  assert.doesNotMatch(defaultProgram.fragment, /comicApplyNoirPass/);

  const noirSingle = compositeFragment(false, false, false, "noir_comic", 1);
  assert.equal(noirSingle.id, "composite:000:noir_comic:ms0");
  assert.match(
    noirSingle.fragment,
    /@group\(0\) @binding\(3\) var sceneDepth: texture_depth_2d;/,
  );
  assert.match(noirSingle.fragment, /comicApplyNoirPass/);

  const noirMsaaFull = compositeFragment(true, true, true, "noir_comic", 4);
  assert.equal(noirMsaaFull.id, "composite:111:noir_comic:ms1");
  assert.match(
    noirMsaaFull.fragment,
    /@group\(0\) @binding\(6\) var sceneDepth: texture_depth_multisampled_2d;/,
  );
  assert.match(noirMsaaFull.fragment, /comicApplyNoirPass/);
});
