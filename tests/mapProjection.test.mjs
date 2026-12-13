import test from "node:test";
import assert from "node:assert/strict";
import {
  PerspectiveCamera,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
  Color,
} from "../src/engine/index.js";
import {
  HOVER_DEPLOY,
  MapProjection3D,
  PARKED_DEPLOY,
  SCREEN_LATCH_THRESHOLDS,
  SCREEN_MASK_BORDERS,
  projectWorldPointToMapUv,
  projectWorldPointToScrolledMapUv,
  resolveMapProjectionSceneRules,
} from "../src/scene/MapProjection3D.js";
import { ClockAtmosphere3D } from "../src/scene/ClockAtmosphere3D.js";
import { DustField } from "../src/scene/DustField.js";
import { MapCanvasEngine } from "../src/features/map/MapCanvasEngine.ts";
import { DioramaCanvasEngine } from "../src/features/map/DioramaCanvasEngine.ts";

test("projectWorldPointToMapUv maps center, corners, outside points, and guards invalid inputs", () => {
  assert.deepEqual(projectWorldPointToMapUv(0, 0, 4, 2), {
    u: 0.5,
    v: 0.5,
    inside: true,
  });
  assert.deepEqual(projectWorldPointToMapUv(-2, -1, 4, 2), {
    u: 0,
    v: 0,
    inside: true,
  });
  assert.deepEqual(projectWorldPointToMapUv(2, 1, 4, 2), {
    u: 1,
    v: 1,
    inside: true,
  });
  assert.deepEqual(projectWorldPointToMapUv(0, 0.05, 4, 2, 0, 0.05), {
    u: 0.5,
    v: 0.5,
    inside: true,
  });
  const outside = projectWorldPointToMapUv(2.4, 0, 4, 2);
  assert.equal(outside.inside, false);
  assert.ok(outside.u > 1);
  assert.equal(projectWorldPointToMapUv(NaN, 0, 4, 2), null);
  assert.equal(projectWorldPointToMapUv(0, 0, 0, 2), null);
  assert.equal(projectWorldPointToMapUv(0, 0, 4, -1), null);
});

test("3D perspective raycast against elevated white screen aperture recovers exact map UVs under tilt", () => {
  const camera = new PerspectiveCamera(38, 16 / 9, 0.1, 20);
  camera.position.set(0, 3.6, 1.45);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const screenY = 0.034;
  const screenW = 3.2;
  const screenH = 1.9;
  const width = screenW * (1 - SCREEN_MASK_BORDERS.left - SCREEN_MASK_BORDERS.right);
  const height = screenH * (1 - SCREEN_MASK_BORDERS.top - SCREEN_MASK_BORDERS.bottom);
  const centerZ = screenH * (SCREEN_MASK_BORDERS.top - SCREEN_MASK_BORDERS.bottom) * 0.5;
  const plane = new Plane(new Vector3(0, 1, 0), -screenY);
  const raycaster = new Raycaster();
  const hitPoint = new Vector3();

  const samples = [
    [0.5, 0.5],
    [0.12, 0.18],
    [0.88, 0.22],
    [0.15, 0.85],
    [0.91, 0.89],
  ];
  for (const [expectedU, expectedV] of samples) {
    const worldX = (expectedU - 0.5) * width;
    const worldZ = centerZ + (expectedV - 0.5) * height;
    const projected = new Vector3(worldX, screenY, worldZ).project(camera);
    raycaster.setFromCamera(new Vector2(projected.x, projected.y), camera);
    const hit = raycaster.ray.intersectPlane(plane, hitPoint);
    assert.ok(hit, "expected ray to intersect tabletop plane");
    const uv = projectWorldPointToMapUv(hit.x, hit.z, width, height, 0, centerZ);
    assert.ok(uv?.inside);
    assert.ok(Math.abs(uv.u - expectedU) < 1e-5, `u mismatch: ${uv.u} vs ${expectedU}`);
    assert.ok(Math.abs(uv.v - expectedV) < 1e-5, `v mismatch: ${uv.v} vs ${expectedV}`);
  }
});

test("MapProjection3D pull-down white screen sequences deploy-before-lamp, physical lift-to-peek, manual drag, reduced-motion, and clean disposal", () => {
  let frameCb = null;
  let invalidations = 0;
  const unsubCalls = [];
  const motionPreference = { matches: false };
  const ctx = {
    app: {
      stores: {
        size: {
          subscribe: () => () => unsubCalls.push("size"),
        },
      },
      onFrame: (fn) => {
        frameCb = fn;
        return () => unsubCalls.push("frame");
      },
      invalidate: () => {
        invalidations += 1;
      },
    },
    counter: {
      subscribe: () => () => unsubCalls.push("counter"),
      get: () => ({
        layout: {
          view: { width: 5.8, height: 3.6 },
          indentWidth: 3.4,
          indentHeight: 2.0,
          indentRadius: 0.08,
          thickness: 0.055,
          indentDepth: 0.059,
          bevelThickness: 0.04,
        },
        zone: { x: 1.1, z: 0.65, width: 0.45, height: 0.25, radius: 0.04 },
        floorY: 0,
      }),
    },
    counterObject: { trayTextures: { normalMap: null } },
    controls: { camera: { height: 6.4 } },
    scene: { motionPreference },
  };

  const proj = new MapProjection3D(ctx);
  assert.equal(typeof frameCb, "function");
  assert.equal(proj.isReducedMotion(), false);
  assert.ok(proj.material.hooks.textures.clothDiff, "PBR cloth diffuse texture hook bound");
  assert.ok(proj.material.hooks.textures.clothRough, "PBR cloth roughness texture hook bound");
  assert.ok(proj.material.hooks.textures.clothNormal, "PBR cloth normal texture hook bound");
  assert.ok(typeof proj.material.hooks.normal === "string" && proj.material.hooks.normal.includes("clothNormal"));
  assert.equal(proj.cassetteBody.geometry.type, "ExtrudeGeometry");
  assert.equal(proj.barLeftCap.geometry.type, "LatheGeometry");
  assert.equal(proj.pullRing.geometry.type, "TubeGeometry");

  // Live prefers-reduced-motion check
  motionPreference.matches = true;
  assert.equal(proj.isReducedMotion(), true);

  // Activate with reduced motion -> immediate full deploy & lamp ignite, no lingering tweens
  proj.setState({ active: true, opacity: 0.9, peek: false });
  assert.equal(proj.object.visible, true);
  assert.equal(proj.material.projUniforms.uDeploy.value, 1);
  assert.equal(proj.material.projUniforms.uLamp.value, 1);
  assert.equal(proj.material.projUniforms.uFocus.value, 1);
  assert.equal(proj.isAnimating(), false);
  assert.equal(proj.shouldBeVisible(), true);
  const bounds = proj.getPlaneBounds();
  assert.ok(bounds.floorY > 0.15, "white screen mounts cleanly above outer wooden frame top surface");
  assert.ok(bounds.screenWidth > 3.4, "white screen spans wider than inner recessed tray to cover outer wooden frame");
  assert.ok(bounds.width < bounds.screenWidth, "aperture width excludes left/right black borders");
  assert.ok(bounds.height < bounds.screenHeight, "aperture height excludes top/bottom black borders");

  // Latch-hover with reduced motion -> retracts screen neatly to top cassette exposing full desk while keeping pull-bar visible
  proj.setState({ active: true, opacity: 0.9, peek: true });
  assert.ok(Math.abs(proj.material.projUniforms.uDeploy.value - HOVER_DEPLOY) < 1e-6);
  assert.equal(proj.material.projUniforms.uLamp.value, 1, "printed map remains visible directly on unrolled linen");
  assert.equal(proj.bottomBarGroup.visible, true, "weighted bar & 3D brass pull-ring stay visible when latched in hover");
  assert.ok(proj.getPullBarBounds().z < 0, "bottom weighted bar retracts toward top roller while peeking");

  // Return from peek -> back to full deploy
  proj.setState({ active: true, opacity: 0.9, peek: false });
  assert.equal(proj.material.projUniforms.uDeploy.value, 1);
  assert.equal(proj.material.projUniforms.uLamp.value, 1);

  // Manual brass pull-ring drag adjusts deploy with immediate printed map & scrolled UV hit-testing
  proj.setManualPullDeploy(0.42);
  assert.ok(Math.abs(proj.getDeployProgress() - 0.42) < 1e-6);
  assert.equal(proj.material.projUniforms.uLamp.value, 1, "map ink unrolls live on cloth during drag");
  assert.equal(proj.isAnimating(), true);
  assert.ok(0.42 < SCREEN_LATCH_THRESHOLDS.toHover);
  proj.releaseManualPull(true, 0.42);
  assert.ok(Math.abs(proj.getDeployProgress() - 0.42) < 1e-6, "mid-pull release hovers at chosen height");
  assert.equal(proj.peek, true);
  const midBounds = proj.getPlaneBounds();
  // Verify scrolled UV at half-hover: points on upper unrolled cloth hit lower portion of map; points below bar are outside
  const onUnrolledCloth = projectWorldPointToScrolledMapUv(
    0,
    midBounds.topZ + 0.25 * midBounds.screenHeight,
    midBounds,
  );
  assert.equal(onUnrolledCloth.inside, true, "upper unrolled linen map is directly interactive while mid-hovering");
  assert.ok(onUnrolledCloth.v > 0.7 && onUnrolledCloth.v < 0.95, `expected bottom-first rolled map v in (0.7, 0.95), got ${onUnrolledCloth.v}`);
  const belowWeightedBar = projectWorldPointToScrolledMapUv(
    0,
    midBounds.topZ + 0.72 * midBounds.screenHeight,
    midBounds,
  );
  assert.equal(belowWeightedBar.inside, false, "exposed clue board below weighted bar passes through to clues");
  proj.setManualPullDeploy(0.8);
  assert.ok(0.8 > SCREEN_LATCH_THRESHOLDS.toDeploy);
  proj.releaseManualPull(false);
  assert.equal(proj.getDeployProgress(), 1);
  assert.equal(proj.material.projUniforms.uLamp.value, 1);
  assert.equal(proj.peek, false);

  // Close returns cleanly to parked top cassette (mounted hardware stays visible)
  proj.setState({ active: false, immediate: true });
  assert.equal(proj.object.visible, true, "roller cassette & brass pull-ring stay mounted above frame when parked");
  assert.ok(Math.abs(proj.getDeployProgress() - PARKED_DEPLOY) < 1e-6);
  assert.equal(proj.mesh.visible, false, "cloth hides inside top cassette when parked");
  assert.equal(proj.bottomBarGroup.visible, true, "top brass pull-ring remains visible for manual pull-down");
  motionPreference.matches = false;
  proj.setState({ active: true, opacity: 0.92, peek: false });
  assert.ok(proj.sequenceTimeline !== null, "open creates smooth physical unroll timeline");
  proj.sequenceTimeline.seek(0.2);
  assert.ok(proj.material.projUniforms.uDeploy.value > 0.3, "screen unrolls during phase 1");
  assert.equal(proj.material.projUniforms.uLamp.value, 1, "printed map is immediately visible while unrolling");
  proj.sequenceTimeline.seek(proj.sequenceTimeline.duration(), false);
  assert.equal(proj.material.projUniforms.uDeploy.value, 1);
  assert.equal(proj.material.projUniforms.uLamp.value, 1);

  // Close with normal motion -> rolls smoothly straight up into top cassette
  proj.setState({ active: false });
  assert.ok(proj.sequenceTimeline !== null);
  proj.sequenceTimeline.seek(0.12);
  assert.ok(proj.material.projUniforms.uDeploy.value < 0.95 && proj.material.projUniforms.uDeploy.value > PARKED_DEPLOY, "screen rolls smoothly back up");
  proj.sequenceTimeline.seek(proj.sequenceTimeline.duration(), false);
  assert.ok(Math.abs(proj.getDeployProgress() - PARKED_DEPLOY) < 1e-6);
  assert.equal(proj.object.visible, true);

  // Re-open immediately for frame / uTime / texture checks
  motionPreference.matches = true;
  proj.setState({ active: true, opacity: 0.9, peek: false });

  // Reduced-motion keeps uTime frozen at 0
  frameCb(ctx.app, 0.016);
  assert.equal(proj.material.projUniforms.uTime.value, 0);

  // Normal motion accumulates finite dt cleanly and ignores NaN/undefined dt
  motionPreference.matches = false;
  frameCb(ctx.app, 0.016);
  frameCb(ctx.app, 0.02);
  frameCb(ctx.app, NaN);
  frameCb(ctx.app, undefined);
  assert.ok(Number.isFinite(proj.material.projUniforms.uTime.value));
  assert.ok(
    Math.abs(proj.material.projUniforms.uTime.value - 0.068) < 1e-6,
    `expected finite elapsedTime 0.068, got ${proj.material.projUniforms.uTime.value}`,
  );

  // Zero-size canvas guard
  proj.setSourceCanvas({ width: 0, height: 0 });
  assert.equal(proj.canvasTexture, null);

  // Valid canvas allocates CanvasTexture, then null releases it
  const validCanvas = { width: 1024, height: 640 };
  proj.setSourceCanvas(validCanvas);
  assert.ok(proj.canvasTexture !== null);
  let texDisposed = false;
  const origDispose = proj.canvasTexture.dispose.bind(proj.canvasTexture);
  proj.canvasTexture.dispose = () => {
    texDisposed = true;
    origDispose();
  };
  proj.setSourceCanvas(null);
  assert.equal(texDisposed, true);
  assert.equal(proj.canvasTexture, null);

  // Dispose cleans up subscriptions and hides object
  proj.dispose();
  assert.equal(proj.disposed, true);
  assert.equal(proj.object.visible, false);
  assert.deepEqual(unsubCalls.sort(), ["counter", "frame", "size"]);
  assert.ok(invalidations > 0);
});

test("CounterScene state machine keeps clues underneath white screen, sweeps 3D dice, prevents terminalOsMode self-lock, and suspends ClockAtmosphere3D", () => {
  // Active white screen leaves clue cards & archive well physically underneath, disables NoteField clicks, and sweeps 3D dice
  const activeRules = resolveMapProjectionSceneRules({
    terminalOsMode: false,
    routeActive: false,
    uiActive: true,
    uiInspect: false,
    mapProjectionState: { active: true, peek: false },
    projectionShouldBeVisible: true,
  });
  assert.equal(activeRules.hideWell, false);
  assert.equal(activeRules.fieldEnabled, false);
  assert.equal(activeRules.overlayOnlyCards, false);
  assert.equal(activeRules.sweepField, false);
  assert.equal(activeRules.sweepDice, true);
  assert.equal(activeRules.projectionVisible, true);

  // Enter terminalOsMode -> hides projection; exit -> restores projection (no self-lock!)
  const termOn = resolveMapProjectionSceneRules({
    terminalOsMode: true,
    mapProjectionState: { active: true, peek: false },
    projectionShouldBeVisible: true,
  });
  assert.equal(termOn.projectionVisible, false);
  assert.equal(termOn.hideWell, true);
  assert.equal(termOn.fieldEnabled, false);

  const termOff = resolveMapProjectionSceneRules({
    terminalOsMode: false,
    mapProjectionState: { active: true, peek: false },
    projectionShouldBeVisible: true,
  });
  assert.equal(termOff.projectionVisible, true);

  // Latched hover keeps clues & archive well visible AND re-enables full tabletop clue interaction
  const peekRules = resolveMapProjectionSceneRules({
    terminalOsMode: false,
    uiActive: true,
    uiInspect: false,
    mapProjectionState: { active: true, peek: true },
    projectionShouldBeVisible: true,
  });
  assert.equal(peekRules.hideWell, false);
  assert.equal(peekRules.fieldEnabled, true);
  assert.equal(peekRules.sweepField, false);
  assert.equal(peekRules.sweepDice, false);

  // Route view active sweeps notes even when projection is off
  const routeRules = resolveMapProjectionSceneRules({
    routeActive: true,
    mapProjectionState: { active: false, peek: false },
  });
  assert.equal(routeRules.sweepField, true);
  assert.equal(routeRules.sweepDice, true);
  assert.equal(routeRules.hideWell, false);

  // ClockAtmosphere3D suspends camera quake/storm while projection is active
  const sceneStub = {
    mapProjectionState: { active: true, peek: false },
  };
  const atmosStub = {
    ctx: { scene: sceneStub, counter: { theme: { tray: {} } } },
    isSuspended: ClockAtmosphere3D.prototype.isSuspended,
  };
  assert.equal(atmosStub.isSuspended(), true);
  sceneStub.mapProjectionState.active = false;
  assert.equal(atmosStub.isSuspended(), false);
});

test("DustField.setProjectionBoost clamps values and does not force hidden dust visible", () => {
  const dustStub = {
    object: { visible: false },
    projectionBoost: 0,
    reduceMotion: true,
    crisisMod: null,
    baseState: {
      enabled: false,
      opacity: 0.3,
      color: new Color("#d8cdb8"),
      speed: 1,
      drift: 1,
      rise: 0.2,
      twinkle: 0.2,
      size: 0.01,
    },
    uniforms: {
      dustOpacity: { value: 0.3 },
      dustSpeed: { value: 1 },
      dustDrift: { value: 1 },
      dustRise: { value: 0.2 },
      dustTwinkle: { value: 0.2 },
      dustSize: { value: 0.01 },
    },
    material: { color: new Color("#d8cdb8") },
    _tintTarget: new Color(),
    applyEffectiveOptions: DustField.prototype.applyEffectiveOptions,
    setProjectionBoost: DustField.prototype.setProjectionBoost,
  };

  dustStub.setProjectionBoost(1.8);
  assert.equal(dustStub.projectionBoost, 1);
  assert.equal(dustStub.object.visible, false, "disabled dust must stay hidden even at boost=1");
  assert.ok(dustStub.uniforms.dustOpacity.value > 0.5);

  dustStub.setProjectionBoost(-0.5);
  assert.equal(dustStub.projectionBoost, 0);
});

function withMockBrowserEnv(fn) {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origRO = globalThis.ResizeObserver;
  const origRAF = globalThis.requestAnimationFrame;
  const origCAF = globalThis.cancelAnimationFrame;
  const origImage = globalThis.Image;
  const origHtmlImage = globalThis.HTMLImageElement;

  const winListeners = new Map();
  let nextRafId = 1;
  const rafCallbacks = new Map();

  const mockRaf = (cb) => {
    const id = nextRafId++;
    rafCallbacks.set(id, cb);
    return id;
  };
  const mockCaf = (id) => {
    rafCallbacks.delete(id);
  };

  const makeMockCtx = () => ({
    setTransform: () => {},
    clearRect: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    fill: () => {},
    stroke: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    clip: () => {},
    rect: () => {},
    drawImage: () => {},
    fillText: () => {},
    strokeText: () => {},
    measureText: () => ({ width: 24 }),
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

  const makeMockCanvas = (width = 800, height = 500) => {
    const listeners = new Map();
    const canvas = {
      width,
      height,
      style: { cursor: "default" },
      captureCalls: 0,
      getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
      getContext: () => makeMockCtx(),
      setPointerCapture: () => {
        canvas.captureCalls += 1;
      },
      hasPointerCapture: () => false,
      releasePointerCapture: () => {},
      addEventListener: (type, handler) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(handler);
      },
      removeEventListener: (type, handler) => {
        listeners.get(type)?.delete(handler);
      },
      dispatch: (type, event) => {
        for (const handler of listeners.get(type) ?? []) {
          handler(event);
        }
      },
    };
    return canvas;
  };

  globalThis.window = {
    devicePixelRatio: 1,
    requestAnimationFrame: mockRaf,
    cancelAnimationFrame: mockCaf,
    addEventListener: (type, handler) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(handler);
    },
    removeEventListener: (type, handler) => {
      winListeners.get(type)?.delete(handler);
    },
    dispatch: (type, event) => {
      for (const handler of winListeners.get(type) ?? []) {
        handler(event);
      }
    },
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
  class MockImage {
    decoding = "async";
    onload = null;
    onerror = null;
    src = "";
  }
  globalThis.HTMLImageElement = MockImage;
  globalThis.Image = MockImage;

  try {
    return fn({ makeMockCanvas, rafCallbacks });
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.ResizeObserver = origRO;
    globalThis.requestAnimationFrame = origRAF;
    globalThis.cancelAnimationFrame = origCAF;
    globalThis.Image = origImage;
    globalThis.HTMLImageElement = origHtmlImage;
  }
}

test("MapCanvasEngine blocks window pointer events when paused, clears drag state, and supports 3D handleProjectedInput without setPointerCapture", () => {
  withMockBrowserEnv(({ makeMockCanvas }) => {
    const canvas = makeMockCanvas(800, 500);
    const readouts = [];
    const engine = new MapCanvasEngine(canvas, {
      onSelectIds: () => {},
      onMoveItems: () => {},
      onAddDrawing: () => {},
      onAddPin: () => {},
      onAddFog: () => {},
      onPing: () => {},
      onGridCalibrate: () => {},
      onActivatePin: () => {},
      onRulerReadout: (txt) => readouts.push(txt),
      onZoomChange: () => {},
    });

    engine.setScene({
      id: "scene-1",
      title: "Test Map",
      folder: "Default",
      systemTag: "CoC",
      playerSrc: "",
      width: 1000,
      height: 600,
      grid: {
        type: "square",
        sizePx: 50,
        offsetX: 0,
        offsetY: 0,
        color: "#fff",
        opacity: 0.2,
        unitPerCell: 5,
        unitLabel: "ft",
      },
      items: [],
      fog: { enabled: false, defaultCovered: false, shapes: [] },
    });

    // Start a ruler drag, then pause -> must clear drag & readout, and ignore subsequent window moves
    engine.setOptions({ tool: "ruler" });
    canvas.dispatch("pointerdown", {
      button: 0,
      pointerId: 1,
      clientX: 200,
      clientY: 200,
      altKey: true,
    });
    assert.equal(readouts[readouts.length - 1], "0 ft");

    engine.setPaused(true);
    assert.equal(readouts[readouts.length - 1], null);
    const countAfterPause = readouts.length;
    globalThis.window.dispatch("pointermove", {
      button: 0,
      pointerId: 1,
      clientX: 350,
      clientY: 260,
      altKey: true,
    });
    assert.equal(readouts.length, countAfterPause);

    // Resume with 3D external input -> handleProjectedInput routes via UV without calling setPointerCapture
    engine.setPaused(false);
    engine.setExternalInput(true);
    engine.setOptions({ tool: "pan" });
    const capturesBefore = canvas.captureCalls;
    const beforeCenter = engine.getViewportCenterWorld();
    engine.handleProjectedInput(
      "pointerdown",
      { button: 0, pointerId: 2, clientX: 0, clientY: 0 },
      { u: 0.5, v: 0.5 },
    );
    engine.handleProjectedInput(
      "pointermove",
      { button: 0, pointerId: 2, clientX: 0, clientY: 0 },
      { u: 0.6, v: 0.5 },
    );
    engine.handleProjectedInput(
      "pointerup",
      { button: 0, pointerId: 2, clientX: 0, clientY: 0 },
      { u: 0.6, v: 0.5 },
    );
    const afterCenter = engine.getViewportCenterWorld();
    assert.equal(canvas.captureCalls, capturesBefore);
    assert.ok(afterCenter.x < beforeCenter.x, "dragging right should pan world center left");

    engine.dispose();
  });
});

test("DioramaCanvasEngine stops idle rAF texture uploads when static and clears drag on pause", () => {
  withMockBrowserEnv(({ makeMockCanvas, rafCallbacks }) => {
    const canvas = makeMockCanvas(800, 500);
    let renderedFrames = 0;
    const readouts = [];
    const engine = new DioramaCanvasEngine(canvas, {
      onSelectIds: () => {},
      onMoveItems: () => {},
      onAddPin: () => {},
      onPing: () => {},
      onActivatePin: () => {},
      onRulerReadout: (txt) => readouts.push(txt),
      onTelemetry: () => {},
      onFrameRendered: () => {
        renderedFrames += 1;
      },
    });

    // Pause simulation -> run scheduled rAF once -> loop should stop itself (0 pending rAFs)
    engine.setOptions({ playing: false });
    const initialCallbacks = [...rafCallbacks.values()];
    rafCallbacks.clear();
    for (const cb of initialCallbacks) {
      cb(performance.now() + 16);
    }
    assert.equal(rafCallbacks.size, 0, "static diorama should not reschedule rAF endlessly");
    assert.equal(renderedFrames, 0, "empty scene should not invoke onFrameRendered");

    // Pause clears ruler readout cleanly
    engine.setPaused(true);
    assert.equal(readouts[readouts.length - 1], null);
    engine.dispose();
  });
});
