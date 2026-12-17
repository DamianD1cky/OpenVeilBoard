import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEscapeHatchUrl,
  parseDemoUrlOverrides,
  resolveDeviceEnvironment,
} from "../src/lib/mobile/deviceEnvironment.ts";
import { resolveInteractionPolicy } from "../src/domain/interactionPolicy.ts";
import {
  PinchZoomTracker,
  computeAnchoredViewportTransform,
} from "../src/lib/input/pinchZoomTracker.ts";
import {
  createWebGpuController,
  probeWebGpuAdapter,
  resolveSceneProfile,
} from "../src/scene/webgpuLifecycle.ts";

test("resolveDeviceEnvironment classifies desktop narrow non-touch, mobile touch, tablets, hybrid input, and URL overrides", () => {
  // Desktop narrow window (390x844 mouse) MUST remain desktop
  const desktopNarrow = resolveDeviceEnvironment({
    pointerCoarse: false,
    hoverNone: false,
    anyPointerCoarse: false,
    anyPointerFine: true,
    screenWidth: 1920,
    screenHeight: 1080,
    innerWidth: 390,
    innerHeight: 844,
  });
  assert.equal(desktopNarrow.deviceClass, "desktop");
  assert.equal(desktopNarrow.deviceClassSource, "heuristic");
  assert.equal(desktopNarrow.inputProfile, "mouse");
  assert.equal(desktopNarrow.orientation, "portrait");
  assert.equal(desktopNarrow.viewportTier, "portrait-compact");

  // Mobile landscape phone (844x390 touch coarse + hover:none)
  const phoneLandscape = resolveDeviceEnvironment({
    pointerCoarse: true,
    hoverNone: true,
    anyPointerCoarse: true,
    anyPointerFine: false,
    screenWidth: 844,
    screenHeight: 390,
    innerWidth: 844,
    innerHeight: 390,
  });
  assert.equal(phoneLandscape.deviceClass, "mobile");
  assert.equal(phoneLandscape.deviceClassSource, "heuristic");
  assert.equal(phoneLandscape.inputProfile, "touch");
  assert.equal(phoneLandscape.orientation, "landscape");
  assert.equal(phoneLandscape.viewportTier, "landscape-compact");

  // Mobile portrait phone (390x844 touch coarse + hover:none)
  const phonePortrait = resolveDeviceEnvironment({
    pointerCoarse: true,
    hoverNone: true,
    anyPointerCoarse: true,
    anyPointerFine: false,
    screenWidth: 390,
    screenHeight: 844,
    innerWidth: 390,
    innerHeight: 844,
  });
  assert.equal(phonePortrait.deviceClass, "mobile");
  assert.equal(phonePortrait.orientation, "portrait");
  assert.equal(phonePortrait.viewportTier, "portrait-compact");

  // Large tablet (1024x768, short edge > 520, not mobile UA) stays desktop with touch input
  const tablet = resolveDeviceEnvironment({
    pointerCoarse: true,
    hoverNone: true,
    anyPointerCoarse: true,
    anyPointerFine: false,
    screenWidth: 1024,
    screenHeight: 768,
    innerWidth: 1024,
    innerHeight: 768,
    userAgentDataMobile: false,
  });
  assert.equal(tablet.deviceClass, "desktop");
  assert.equal(tablet.inputProfile, "touch");
  assert.equal(tablet.viewportTier, "regular");

  // Hybrid laptop with touchscreen
  const hybrid = resolveDeviceEnvironment({
    pointerCoarse: false,
    hoverNone: false,
    anyPointerCoarse: true,
    anyPointerFine: true,
    screenWidth: 1440,
    screenHeight: 900,
    innerWidth: 1440,
    innerHeight: 900,
  });
  assert.equal(hybrid.deviceClass, "desktop");
  assert.equal(hybrid.inputProfile, "hybrid");

  // URL escape hatch ?ui=desktop overrides mobile heuristics
  const forcedDesktop = resolveDeviceEnvironment({
    search: "?demo=1&ui=desktop",
    pointerCoarse: true,
    hoverNone: true,
    anyPointerCoarse: true,
    anyPointerFine: false,
    screenWidth: 844,
    screenHeight: 390,
    innerWidth: 844,
    innerHeight: 390,
  });
  assert.equal(forcedDesktop.deviceClass, "desktop");
  assert.equal(forcedDesktop.deviceClassSource, "query");

  // URL escape hatch ?ui=mobile overrides desktop heuristics
  const forcedMobile = resolveDeviceEnvironment({
    search: "?ui=mobile",
    pointerCoarse: false,
    hoverNone: false,
    anyPointerCoarse: false,
    anyPointerFine: true,
    screenWidth: 1440,
    screenHeight: 900,
    innerWidth: 1440,
    innerHeight: 900,
  });
  assert.equal(forcedMobile.deviceClass, "mobile");
  assert.equal(forcedMobile.deviceClassSource, "query");

  // Demo URL parser and escape hatch URL builder
  assert.deepEqual(
    parseDemoUrlOverrides("?demo=1&role=pl&surface=terminal&debug=1"),
    { demo: true, role: "player", surfaceMode: "terminal", debug: true },
  );
  assert.deepEqual(parseDemoUrlOverrides("?demo=1&role=obs"), {
    demo: true,
    role: "observer",
    surfaceMode: "physical",
    debug: false,
  });
  assert.equal(
    buildEscapeHatchUrl("desktop", "https://example.test/?demo=1&role=pl"),
    "https://example.test/?demo=1&role=pl&ui=desktop",
  );
});

test("resolveInteractionPolicy satisfies all 9 truth-table cells across desktop, mobile locked, and mobile unlocked", () => {
  const cases = [
    // desktop × gm / player / observer
    {
      input: { deviceClass: "desktop", effectiveRole: "gm", temporaryUnlock: false },
      expected: {
        canDragNotes: true,
        canCreateNotes: true,
        canLinkRedString: true,
        canAuthorMap: true,
        canRunDosWrite: true,
        canRollDice: true,
        canEditOwnSheet: true,
        canMoveOwnToken: true,
        canMoveAnyToken: true,
        canTemporaryUnlock: false,
        temporaryUnlock: false,
        topBarHost: "3d",
      },
    },
    {
      input: { deviceClass: "desktop", effectiveRole: "player", temporaryUnlock: false },
      expected: {
        canDragNotes: true,
        canCreateNotes: true,
        canLinkRedString: true,
        canAuthorMap: false,
        canRunDosWrite: false,
        canRollDice: true,
        canEditOwnSheet: true,
        canMoveOwnToken: true,
        canMoveAnyToken: false,
        canTemporaryUnlock: false,
        temporaryUnlock: false,
        topBarHost: "3d",
      },
    },
    {
      input: { deviceClass: "desktop", effectiveRole: "observer", temporaryUnlock: true },
      expected: {
        canDragNotes: false,
        canCreateNotes: false,
        canLinkRedString: false,
        canAuthorMap: false,
        canRunDosWrite: false,
        canRollDice: false,
        canEditOwnSheet: false,
        canMoveOwnToken: false,
        canMoveAnyToken: false,
        canTemporaryUnlock: false,
        temporaryUnlock: false,
        topBarHost: "3d",
      },
    },
    // mobile locked × gm / player / observer
    {
      input: { deviceClass: "mobile", effectiveRole: "gm", temporaryUnlock: false },
      expected: {
        canDragNotes: false,
        canCreateNotes: false,
        canLinkRedString: false,
        canAuthorMap: false,
        canRunDosWrite: false,
        canRollDice: true,
        canEditOwnSheet: true,
        canMoveOwnToken: true,
        canMoveAnyToken: true,
        canTemporaryUnlock: true,
        temporaryUnlock: false,
        topBarHost: "dom",
      },
    },
    {
      input: { deviceClass: "mobile", effectiveRole: "player", temporaryUnlock: false },
      expected: {
        canDragNotes: false,
        canCreateNotes: false,
        canLinkRedString: false,
        canAuthorMap: false,
        canRunDosWrite: false,
        canRollDice: true,
        canEditOwnSheet: true,
        canMoveOwnToken: true,
        canMoveAnyToken: false,
        canTemporaryUnlock: true,
        temporaryUnlock: false,
        topBarHost: "dom",
      },
    },
    {
      input: { deviceClass: "mobile", effectiveRole: "observer", temporaryUnlock: false },
      expected: {
        canDragNotes: false,
        canCreateNotes: false,
        canLinkRedString: false,
        canAuthorMap: false,
        canRunDosWrite: false,
        canRollDice: false,
        canEditOwnSheet: false,
        canMoveOwnToken: false,
        canMoveAnyToken: false,
        canTemporaryUnlock: false,
        temporaryUnlock: false,
        topBarHost: "dom",
      },
    },
    // mobile temporaryUnlock × gm / player / observer
    {
      input: { deviceClass: "mobile", effectiveRole: "gm", temporaryUnlock: true },
      expected: {
        canDragNotes: true,
        canCreateNotes: true,
        canLinkRedString: true,
        canAuthorMap: true,
        canRunDosWrite: true,
        canRollDice: true,
        canEditOwnSheet: true,
        canMoveOwnToken: true,
        canMoveAnyToken: true,
        canTemporaryUnlock: true,
        temporaryUnlock: true,
        topBarHost: "dom",
      },
    },
    {
      input: { deviceClass: "mobile", effectiveRole: "player", temporaryUnlock: true },
      expected: {
        canDragNotes: true,
        canCreateNotes: true,
        canLinkRedString: true,
        canAuthorMap: false,
        canRunDosWrite: false,
        canRollDice: true,
        canEditOwnSheet: true,
        canMoveOwnToken: true,
        canMoveAnyToken: false,
        canTemporaryUnlock: true,
        temporaryUnlock: true,
        topBarHost: "dom",
      },
    },
    {
      input: { deviceClass: "mobile", effectiveRole: "observer", temporaryUnlock: true },
      expected: {
        canDragNotes: false,
        canCreateNotes: false,
        canLinkRedString: false,
        canAuthorMap: false,
        canRunDosWrite: false,
        canRollDice: false,
        canEditOwnSheet: false,
        canMoveOwnToken: false,
        canMoveAnyToken: false,
        canTemporaryUnlock: false,
        temporaryUnlock: false,
        topBarHost: "dom",
      },
    },
  ];

  for (const { input, expected } of cases) {
    const actual = resolveInteractionPolicy(input);
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(
        actual[key],
        value,
        `mismatch on ${input.deviceClass}/${input.effectiveRole}/unlock=${input.temporaryUnlock}.${key}`,
      );
    }
  }
});

test("PinchZoomTracker anchors midpoint zoom, ignores 3rd finger, and invokes start/cancel callbacks", () => {
  const starts = [];
  const ends = [];
  const tracker = new PinchZoomTracker({
    onPinchStart: (evt) => starts.push(evt),
    onPinchEnd: (evt) => ends.push(evt),
  });

  // First finger down -> not pinching yet
  const p1 = tracker.onPointerDown(1, 100, 200);
  assert.deepEqual(p1, { active: false, started: false, ignored: false });
  assert.equal(tracker.isPinching(), false);

  // Second finger down -> pinch starts (mid=(200,200), distance=200)
  const p2 = tracker.onPointerDown(2, 300, 200);
  assert.deepEqual(p2, { active: true, started: true, ignored: false });
  assert.equal(starts.length, 1);
  assert.equal(starts[0].midX, 200);
  assert.equal(starts[0].midY, 200);
  assert.equal(starts[0].distance, 200);

  // Third finger down -> ignored safely without altering 2-finger baseline
  const p3 = tracker.onPointerDown(3, 500, 500);
  assert.deepEqual(p3, { active: true, started: false, ignored: true });
  assert.equal(tracker.size(), 2);
  assert.equal(tracker.onPointerMove(3, 550, 550), null);

  // Spread finger 2 from 300 -> 500 (distance 200 -> 400, scaleDelta = 2, mid shifts 200 -> 300)
  const move = tracker.onPointerMove(2, 500, 200);
  assert.ok(move);
  assert.equal(move.scaleDelta, 2);
  assert.equal(move.midX, 300);
  assert.equal(move.panDx, 100);
  assert.equal(move.panDy, 0);

  // Anchored viewport transform keeps world point under prevMid anchored at nextMid
  const current = { scale: 1.5, panX: 50, panY: -20 };
  const prevMidX = move.midX - move.panDx;
  const prevMidY = move.midY - move.panDy;
  const worldXBefore = (prevMidX - current.panX) / current.scale;
  const worldYBefore = (prevMidY - current.panY) / current.scale;
  const next = computeAnchoredViewportTransform(current, move, {
    minScale: 0.5,
    maxScale: 5,
  });
  assert.equal(next.scale, 3);
  assert.ok(Math.abs(worldXBefore * next.scale + next.panX - move.midX) < 1e-9);
  assert.ok(Math.abs(worldYBefore * next.scale + next.panY - move.midY) < 1e-9);

  // Cancel one pointer -> ends pinch with cancelled: true
  const endRes = tracker.onPointerCancel(2);
  assert.deepEqual(endRes, { ended: true, remainingCount: 1 });
  assert.equal(tracker.isPinching(), false);
  assert.deepEqual(ends[0], { cancelled: true, remainingCount: 1 });
});

test("WebGPUController covers 5 states, foreground auto-recovery limit (2x), camera restore, renderPaused, and manualRecover", async () => {
  // Scene profiles
  const mobileSmall = resolveSceneProfile({ deviceClass: "mobile", screenShortEdge: 375 });
  assert.equal(mobileSmall.samples, 1);
  assert.equal(mobileSmall.dprMax, 1.25);
  assert.equal(mobileSmall.shadowMapSize, 1024);
  assert.equal(mobileSmall.disableIdleAnimations, true);
  assert.equal(mobileSmall.powerPreference, "low-power");
  assert.equal(mobileSmall.includeCopySrc, false);

  const desktopProfile = resolveSceneProfile({ deviceClass: "desktop" });
  assert.equal(desktopProfile.samples, 4);
  assert.equal(desktopProfile.dprMax, 2);
  assert.equal(desktopProfile.includeCopySrc, true);

  // probeWebGpuAdapter: missing gpu & null adapter & fallback
  const noGpu = await probeWebGpuAdapter({ gpu: null });
  assert.equal(noGpu.supported, false);

  let reqCalls = 0;
  const fallbackProbe = await probeWebGpuAdapter({
    gpu: {
      requestAdapter: async (opts) => {
        reqCalls += 1;
        if (opts?.powerPreference === "low-power") return null;
        return { info: { vendor: "test-gpu", architecture: "mock" } };
      },
    },
  });
  assert.equal(fallbackProbe.supported, true);
  assert.equal(reqCalls, 2);
  assert.equal(fallbackProbe.adapterInfo?.vendor, "test-gpu");

  // Unsupported transition
  const unsupportedCtrl = createWebGpuController({
    probeAdapter: async () => ({ supported: false, adapterInfo: null }),
    createScene: async () => {
      throw new Error("should not create scene when unsupported");
    },
    registerDiagnostics: false,
  });
  assert.equal(unsupportedCtrl.getSnapshot().state, "idle");
  await unsupportedCtrl.start(mobileSmall, null);
  assert.equal(unsupportedCtrl.getSnapshot().state, "unsupported");
  unsupportedCtrl.dispose();

  // Full 5-state + visibility-gated 2x auto-recovery + exhausted + manualRecover
  let visible = false;
  let visibilityCallback = null;
  const timers = [];
  let sceneCounter = 0;
  const restoredCams = [];
  const pauseHistory = [];
  const savedCam = { zoom: 1.4, panX: 0.25, panZ: -0.15, focusedNoteId: "n1" };

  const controller = createWebGpuController({
    probeAdapter: async () => ({
      supported: true,
      adapterInfo: { vendor: "swiftshader" },
    }),
    createScene: async (_container, profile, hooks) => {
      const id = ++sceneCounter;
      return {
        id,
        hooks,
        app: { viewport: { dpr: 1.25 }, renderer: { maxTextureDimension2D: 8192 } },
        ctx: { post: { beauty: { samples: profile.samples } } },
        setRenderPaused: (paused) => pauseHistory.push({ id, paused }),
        getViewCameraState: () => savedCam,
        restoreViewCameraState: (cam) => restoredCams.push({ id, cam }),
        dispose: () => {},
      };
    },
    isDocumentVisible: () => visible,
    subscribeVisibility: (cb) => {
      visibilityCallback = cb;
      return () => {
        visibilityCallback = null;
      };
    },
    scheduleTimer: (fn, delayMs) => {
      const handle = { fn, delayMs, cleared: false };
      timers.push(handle);
      return handle;
    },
    clearTimer: (handle) => {
      if (handle) handle.cleared = true;
    },
    registerDiagnostics: false,
  });

  visible = true;
  controller.setRenderPaused(true);
  await controller.start(mobileSmall, null);
  assert.equal(controller.getSnapshot().state, "ready");
  assert.equal(controller.getSnapshot().renderPaused, true);
  assert.deepEqual(pauseHistory[0], { id: 1, paused: true });

  // Lose device while in background -> must wait until document becomes visible!
  visible = false;
  controller.handleDeviceLost({ reason: "background_kill" });
  assert.equal(controller.getSnapshot().state, "lost");
  assert.equal(controller.getSnapshot().lostCount, 1);
  assert.equal(controller.getSnapshot().recoveryExhausted, false);
  assert.equal(timers.length, 0, "must not retry while tab is hidden");

  // Return to foreground -> schedules attempt #1 (500ms)
  visible = true;
  visibilityCallback?.();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delayMs, 500);
  timers[0].fn();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(controller.getSnapshot().state, "ready");
  assert.equal(controller.getSnapshot().attempts, 1);
  assert.deepEqual(restoredCams[0], { id: 2, cam: savedCam });

  // Second device loss -> schedules attempt #2 (1500ms)
  controller.handleDeviceLost({ reason: "second_loss" });
  assert.equal(timers.length, 2);
  assert.equal(timers[1].delayMs, 1500);
  timers[1].fn();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(controller.getSnapshot().state, "ready");
  assert.equal(controller.getSnapshot().attempts, 2);

  // Third consecutive device loss -> exhausts auto recovery!
  controller.handleDeviceLost({ reason: "third_loss" });
  assert.equal(controller.getSnapshot().state, "lost");
  assert.equal(controller.getSnapshot().recoveryExhausted, true);
  assert.equal(timers.length, 2, "must not schedule a 3rd auto retry");

  // Manual recover resets attempts and restores ready state
  await controller.manualRecover();
  assert.equal(controller.getSnapshot().state, "ready");
  assert.equal(controller.getSnapshot().recoveryExhausted, false);
  assert.equal(controller.getSnapshot().attempts, 0);

  // Stop returns cleanly to idle
  controller.stop();
  assert.equal(controller.getSnapshot().state, "idle");
  controller.dispose();

  // Startup initialization error goes directly to lost(recoveryExhausted=true) without auto-retry
  const initErrorTimers = [];
  const initErrorCtrl = createWebGpuController({
    probeAdapter: async () => ({
      supported: true,
      adapterInfo: { vendor: "swiftshader" },
    }),
    createScene: async () => {
      throw new Error("shader_compile_failed");
    },
    isDocumentVisible: () => true,
    scheduleTimer: (fn, delayMs) => {
      const handle = { fn, delayMs };
      initErrorTimers.push(handle);
      return handle;
    },
    clearTimer: () => {},
    registerDiagnostics: false,
  });
  await initErrorCtrl.start(mobileSmall, null);
  assert.equal(initErrorCtrl.getSnapshot().state, "lost");
  assert.equal(initErrorCtrl.getSnapshot().recoveryExhausted, true);
  assert.equal(initErrorCtrl.getSnapshot().lastLostReason, "shader_compile_failed");
  assert.equal(
    initErrorTimers.length,
    0,
    "startup init failure must not schedule auto-retry timers",
  );
  initErrorCtrl.dispose();
});
