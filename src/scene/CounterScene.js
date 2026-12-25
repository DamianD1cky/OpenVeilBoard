import {
  AmbientLight,
  Color,
  DirectionalLight,
  Object3D,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Vector2,
  Vector3,
} from "../engine/index.js";
import { applyCamera, restPose } from "../features/opening/intro.js";
import { gsap, whenMotion } from "../shared/motion.js";
import { SceneApp } from "./runtime/app.js";
import { createStore } from "./runtime/store.js";
import { FACTORY_DEFAULTS } from "./sceneControlDefaults.js";
import {
  computeLightingRig,
  loadLastLighting,
  resolveLightingState,
} from "./lightingPresets.js";
import { resolveSurfaceTheme } from "./surfacePresets.js";
import { Gobo } from "./gobo.js";
import { ScenePost, objectData, resolveDefaultSamples } from "./post.js";
import { loadBakedPMREM } from "../engine/bakedPMREM.js";
import { ENVIRONMENT_GAINMAP, ENVIRONMENT_PMREM } from "../shared/sceneAssets.js";
import {
  createRenderBudget,
  sampleRenderBudget,
  noteRenderBudgetInput,
  FRAME_BUSY,
  FRAME_CALM,
} from "../shared/renderBudget.js";
import { Counter } from "./Counter.js";
import { wellSeatOffsetZ } from "./ArchiveWell.js";
import { NoteField } from "./NoteField.js";
import { PinBatch } from "./PinBatch.js";
import { RopeLinkLayer } from "./RopeLinkLayer.js";
import { SurfaceClock3D } from "./SurfaceClock3D.js";
import { SurfaceMenu3D, computeSurfaceMenuLayout } from "./SurfaceMenu3D.js";
import { SurfaceEventClock3D } from "./SurfaceEventClock3D.js";
import { ClockAtmosphere3D } from "./ClockAtmosphere3D.js";
import { TableDiceLayer } from "./TableDiceLayer.js";
import { NoteProjection } from "./NoteProjection.js";
import {
  HOVER_DEPLOY,
  MapProjection3D,
  PARKED_DEPLOY,
  SCREEN_LATCH_THRESHOLDS,
  projectWorldPointToMapUv,
  projectWorldPointToScrolledMapUv,
  resolveMapProjectionSceneRules,
} from "./MapProjection3D.js";
import { DossierBook3D } from "./DossierBook3D.js";
import { TheaterCurtains3D } from "./TheaterCurtains3D.js";
import { TheaterDialogueStamp3D } from "./TheaterDialogueStamp3D.js";
import { Opening } from "./Opening.js";
import { DustField } from "./DustField.js";
import {
  TabletopLightingController,
  applyTabletopLightingTokens,
} from "./tabletopLighting.js";
import { ensureWenKaiLoaded } from "../shared/fonts.js";
export class CounterScene {
  static async create(root, callbacks) {
    const app = await SceneApp.create(root, { dpr: [1, 2] });
    const scene = new CounterScene(app, callbacks);
    try {
      await scene.init();
      return scene;
    } catch (error) {
      scene.dispose();
      throw error;
    }
  }
  constructor(app, callbacks) {
    this.app = app;
    this.callbacks = callbacks;
    this.cleanups = [];
    this.indentListeners = new Set();
    this.layoutCam = new PerspectiveCamera(32, 1, 0.1, 80);
    this.routeActive = false;
    this.theaterHideTabletop = false;
    this.shellKind = "counter3d";
    this.uiActive = false;
    this.uiInspect = false;
    this.pendingSnapshot = null;
    this.baseExposure = app.renderer.exposure ?? 1;
    this.surfaceExposure = { scale: 1 };
    this.surfaceSwitchToken = 0;
    this.baseLightingRig = null;
    this.tabletopLighting = new TabletopLightingController(this);
    this.mapProjectionState = {
      active: false,
      peek: false,
    };
    this._camCrisisOffset = {
      active: false,
      offsetX: 0,
      offsetY: 0,
      offsetZ: 0,
      lookOffsetX: 0,
      lookOffsetZ: 0,
    };
    this._hadCamCrisisOffset = false;
    this.viewCam = {
      zoom: 1,
      panX: 0,
      panZ: 0,
      targetZoom: 1,
      targetPanX: 0,
      targetPanZ: 0,
      savedBeforeFocus: null,
      focusedNoteId: null,
      lastNotifiedZoom: 1,
    };
    this.ctx = {
      app,
      controls: structuredClone(FACTORY_DEFAULTS),
      counter: createStore({}),
      inspect: createStore({ open: false }),
      opening: createStore({
        isLive: true,
        hudVisible: true,
        state: { phase: "live" },
      }),
      route: createStore({ pathname: "/", notFound: false }),
      getMapProjectionState: () => this.mapProjectionState,
    };
    app.shouldContinue = () => this.needsNextFrame();
    app.events.disconnect(); // The note field owns one explicit pointer classifier.
    app.renderer.objectData = objectData;
    app.scene.background = new Color("#24221e");
  }
  async init() {
    const { app, ctx } = this,
      c = ctx.controls;
    this.ambientLight = new AmbientLight(c.ambient.color, c.ambient.intensity);
    app.scene.add(this.ambientLight);
    const target = new Object3D();
    app.scene.add(target);
    const key = new DirectionalLight(c.key.color, c.key.intensity);
    key.position.set(c.key.x, c.key.y, c.key.z);
    key.target = target;
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, {
      near: 0.5,
      far: 40,
      left: -c.key.shadowExtent,
      right: c.key.shadowExtent,
      top: c.key.shadowExtent,
      bottom: -c.key.shadowExtent,
    });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = 0.00003;
    key.shadow.normalBias = 0.0015;
    app.scene.add(key);
    this.keyLight = key;
    app.scene.userData.keyLight = key;
    app.scene.userData.keyShadowNode = key;
    const fill = new DirectionalLight(c.fill.color, c.fill.intensity);
    fill.position.set(c.fill.x, c.fill.y, c.fill.z);
    app.scene.add(fill);
    this.fillLight = fill;
    ctx.gobo = new Gobo(app.renderer);
    ctx.gobo.configure(c, app.size);
    this.cleanups.push(
      app.stores.size.subscribe(() => ctx.gobo.configure(c, app.size)),
    );
    this.cleanups.push(
      app.onFrame((_, dt) =>
        ctx.gobo.frame(
          dt,
          this.motionPreference?.matches ?? false,
        ),
      ),
    );
    ctx.post = new ScenePost(app.renderer, {
      gobo: ctx.gobo,
      gtao: c.gtao,
      bloom: {
        strength: 1.6,
        radius: 0.32,
        threshold: 0.95,
        smoothWidth: 0.01,
      },
      samples: resolveDefaultSamples(),
    });
    this.counter = ctx.counterObject = new Counter(ctx);
    app.scene.add(this.counter.object);
    this.cleanups.push(
      ctx.counter.subscribe(() => this.emitIndentRect()),
      app.stores.size.subscribe(() => this.emitIndentRect()),
    );
    ctx.scene = this;
    this.pins = ctx.pinBatch = new PinBatch(app);
    app.scene.add(this.pins.object);
    this.field = ctx.field = new NoteField(ctx, this.callbacks);
    app.scene.add(this.field.object);
    this.rope = ctx.rope = new RopeLinkLayer(ctx, this.field);
    app.scene.add(this.rope.object);
    this.clock = ctx.clock = new SurfaceClock3D(ctx);
    app.scene.add(this.clock.object);
    this.surfaceMenu = ctx.surfaceMenu = new SurfaceMenu3D(ctx);
    app.scene.add(this.surfaceMenu.object);
    this.eventClock = ctx.eventClock = new SurfaceEventClock3D(ctx);
    app.scene.add(this.eventClock.object);
    this.clockAtmosphere = ctx.clockAtmosphere = new ClockAtmosphere3D(ctx);
    this.projection = ctx.projection = new NoteProjection(ctx);
    app.scene.add(this.projection.object);
    this.mapProjection = ctx.mapProjection = new MapProjection3D(ctx);
    app.scene.add(this.mapProjection.object);
    this.dossierBook = ctx.dossierBook = new DossierBook3D(ctx);
    app.scene.add(this.dossierBook.object);
    this.theaterCurtains = ctx.theaterCurtains = new TheaterCurtains3D(ctx);
    app.scene.add(this.theaterCurtains.object);
    this.theaterDialogue = ctx.theaterDialogue = new TheaterDialogueStamp3D(ctx);
    app.scene.add(this.theaterDialogue.object);
    this.mapRaycaster = new Raycaster();
    this.mapPlane = new Plane(new Vector3(0, 1, 0), 0);
    this.mapHitPoint = new Vector3();
    this.mapPointer = new Vector2();
    this.mapInputHandler = null;
    this.mapPeekHandler = null;
    this.mapPointerActive = false;
    this.pullBarDragging = false;
    this.pullBarHovered = false;
    this.bindMapProjectionInput();
    this.dice = ctx.dice = new TableDiceLayer(ctx, this.field, (roll) => {
      if (this.theaterDiceRollId && roll?.id === this.theaterDiceRollId) {
        const cb = this.theaterDiceSettledCb;
        this.theaterDiceSettledCb = null;
        cb?.(roll);
        return;
      }
      this.callbacks.onDiceSettled?.(roll);
    });
    ctx.onDiceState = (state) => this.callbacks.onDiceState?.(state);
    app.scene.add(this.dice.object);
    this.opening = new Opening(ctx);
    this.dust = new DustField(ctx);
    if (this.dust.object) app.scene.add(this.dust.object);
    this.lightingState = resolveLightingState(loadLastLighting());
    this.counter?.setLightingState?.(this.lightingState);
    this.lightingTween = null;
    this.applyLightingRig(computeLightingRig(this.lightingState));
    this.blur = { value: 0 };
    this.blurTarget = 0;
    const budget = createRenderBudget({
      dprMin: c.scene.dprMin,
      dprMax: c.scene.dprMax,
      deviceDpr: devicePixelRatio,
    });
    const input = () => {
      noteRenderBudgetInput(budget);
      app.invalidate();
    };
    const inputEvents = ["pointerdown", "pointermove", "pointerup", "pointercancel", "wheel", "keydown", "focusin", "focusout"];
    for (const event of inputEvents)
      window.addEventListener(event, input, { passive: true });
    this.cleanups.push(() => {
      for (const event of inputEvents)
        window.removeEventListener(event, input);
    });
    let last = null;
    this.cleanups.push(
      app.addEffect((timestamp) => {
        const ms = last == null ? NaN : timestamp - last;
        last = timestamp;
        const next = sampleRenderBudget(
          budget,
          ms,
          this.field.downState ? FRAME_BUSY : FRAME_CALM,
        );
        if (next != null) app.setDpr(next);
      }),
    );
    const visibility = () =>
      app.setFrameloop(document.hidden ? "never" : "demand");
    document.addEventListener("visibilitychange", visibility);
    const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
    this.motionPreference = motionPreference;
    motionPreference.addEventListener("change", input);
    this.cleanups.push(() =>
      document.removeEventListener("visibilitychange", visibility),
    );
    this.cleanups.push(() => motionPreference.removeEventListener("change", input));
    this.cleanups.push(
      app.onFrame((_, dt) => this.clockAtmosphere?.frame(dt), -0.95),
    );
    this.cleanups.push(
      app.onFrame((_, dt) => this.updateViewCamera(dt), -0.9),
    );
    this.cleanups.push(
      app.onFrame((_, dt) => {
        this.blur.value +=
          (this.blurTarget - this.blur.value) * (1 - Math.exp(-9 * dt));
        if (Math.abs(this.blur.value - this.blurTarget) < 0.001) {
          this.blur.value = this.blurTarget;
        }
        ctx.post.setSize(
          app.canvas.width,
          app.canvas.height,
          app.size.width,
          app.size.height,
        );
        if (this.pendingSnapshot) {
          const req = this.pendingSnapshot;
          this.pendingSnapshot = null;
          this.fulfillDiceSnapshot(req);
        }
        ctx.post.viewerProgress = Math.max(
          this.blur.value,
          (this.projection?.lightboxProgress ?? 0) * 0.85,
        );
        ctx.post.render(app.scene, app.camera, null, {
          allowAmbient: this.canCacheAmbient(),
          allowInteraction: this.canRedrawInteraction(),
        });
        this.tabletopLighting?.onFrameRendered();
      }, 1),
    );
    await Promise.all([
      ctx.gobo.load(c.gobo.blur),
      this.counter.ready,
      this.loadEnvironment(),
    ]);
    // Re-apply after async gobo texture load so pattern & softness take effect on Flora 11
    this.applyLightingRig(computeLightingRig(this.lightingState));
    app.renderer.device.lost.then(() => {
      if (!this.disposed) this.callbacks.onLost?.();
    });
    visibility();
    app.start();
    const warmPipelines = setTimeout(() => {
      if (!this.disposed && !app.renderer.lost) ctx.post.warm(app.scene, app.camera);
    }, 600);
    this.cleanups.push(() => clearTimeout(warmPipelines));
    if (typeof document !== "undefined" && document.fonts) {
      let fontTimer = null;
      const scheduleFontRefresh = () => {
        if (this.disposed) return;
        clearTimeout(fontTimer);
        fontTimer = setTimeout(() => {
          if (!this.disposed) this.refreshFonts();
        }, 70);
      };
      document.fonts.addEventListener?.("loadingdone", scheduleFontRefresh);
      document.fonts.ready?.then(scheduleFontRefresh);
      ensureWenKaiLoaded("归档盒返回台面机密封条紧急线索进度钟投掷满格后果已触发事件钟年月日0123456789AD");
      this.cleanups.push(() => {
        clearTimeout(fontTimer);
        document.fonts.removeEventListener?.("loadingdone", scheduleFontRefresh);
      });
    }
    this.ctx.app.container.dataset.scene = "ready";
  }
  refreshFonts() {
    this.clock?.refreshInk?.();
    this.surfaceMenu?.refreshInk?.();
    this.eventClock?.refreshInk?.();
    this.theaterDialogue?.refreshInk?.();
    this.counter?.well?.refreshFonts?.();
    this.field?.refreshFonts?.();
    this.rope?.refreshFonts?.();
    this.app.invalidate?.();
  }

  async loadEnvironment() {
    const { app, ctx } = this;
    let environment;
    try {
      environment = await loadBakedPMREM(ENVIRONMENT_PMREM);
    } catch (error) {
      if (this.disposed) return;
      console.warn("Baked environment unavailable, generating PMREM", error);
      const { createPMREM, loadGainMap } = await import("../engine/pmrem.js");
      if (this.disposed) return;
      const map = await loadGainMap(app.renderer, ENVIRONMENT_GAINMAP);
      try {
        if (this.disposed) return;
        environment = createPMREM(app.renderer, map.texture);
        environment.dispose = () => environment.target.dispose();
      } finally {
        const release = () => map.dispose();
        app.renderer.device.queue.onSubmittedWorkDone().then(release, release);
      }
    }
    if (this.disposed) {
      environment.dispose();
      return;
    }
    app.scene.environment = environment;
    app.scene.environmentIntensity = ctx.controls.environment.intensity;
  }
  sync(snapshot) {
    if (this.disposed) return;
    if (this.terminalOsMode) {
      this._deferredSnapshot = snapshot;
      return;
    }
    this._deferredSnapshot = null;
    this.app.invalidate();
    this.field.sync(snapshot.notes);
    this.rope.sync(snapshot.notes, snapshot.edges);
    this.clock.setClock(snapshot.clock);
    this.counter.archivedNotes = snapshot.notes.filter((n) => n.archivedAt);
    this.counter.archivedCount = this.counter.archivedNotes.length;
    this.counter.well?.setArchived(this.counter.archivedNotes);
    const sample = [
      ...(snapshot.notes ?? []).map(
        (n) =>
          `${n.title ?? ""}${n.body ?? ""}${(n.capabilities ?? [])
            .map((c) => `${c.data?.name ?? ""}${c.data?.label ?? ""}${c.data?.consequence ?? ""}`)
            .join("")}`,
      ),
      ...(snapshot.edges ?? []).map((e) => e.label ?? ""),
    ].join("");
    ensureWenKaiLoaded(sample);
  }
  getIndentRect() {
    const { layout, zone, floorY } = this.ctx.counter.get();
    const { width: viewW, height: viewH } = this.app.size;
    if (!layout || !viewW || !viewH) return null;
    const camCfg = this.ctx.controls.camera;
    this.layoutCam.fov = camCfg.fov ?? 32;
    this.layoutCam.near = camCfg.near ?? 0.1;
    this.layoutCam.far = Math.max(camCfg.far ?? 40, 80);
    this.layoutCam.aspect = viewW / Math.max(viewH, 1);
    applyCamera(this.layoutCam, restPose(camCfg));
    this.layoutCam.updateProjectionMatrix();
    this.layoutCam.updateMatrixWorld(true);
    const projectRect = (cx, cz, w, h) => {
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
      const corner = new Vector3();
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          corner.set(cx + (sx * w) / 2, floorY, cz + (sz * h) / 2);
          corner.project(this.layoutCam);
          const px = ((corner.x + 1) * viewW) / 2;
          const py = ((1 - corner.y) * viewH) / 2;
          left = Math.min(left, px);
          right = Math.max(right, px);
          top = Math.min(top, py);
          bottom = Math.max(bottom, py);
        }
      }
      return {
        left,
        top,
        width: Math.max(0, right - left),
        height: Math.max(0, bottom - top),
      };
    };
    const inset = 0.035;
    const rect = projectRect(
      0,
      0,
      Math.max(0.2, layout.indentWidth - inset * 2),
      Math.max(0.2, layout.indentHeight - inset * 2),
    );
    const radiusPx = Math.max(
      10,
      Math.round((layout.indentRadius ?? 0.08) * (rect.width / layout.indentWidth)),
    );
    const well = zone
      ? projectRect(zone.x, zone.z, zone.width, zone.height)
      : null;
    const projectPoint = (x, y, z) => {
      const p = new Vector3(x, y, z).project(this.layoutCam);
      return {
        x: ((p.x + 1) * viewW) / 2,
        y: ((1 - p.y) * viewH) / 2,
      };
    };
    const menuLayout = computeSurfaceMenuLayout(layout, viewW);
    const menuY = floorY + 0.002;
    const leftPt = projectPoint(menuLayout.leftTextX, menuY, menuLayout.rowZ);
    const rightPt = projectPoint(menuLayout.rightTextX, menuY, menuLayout.rowZ);
    const glyphTopPt = projectPoint(
      0,
      menuY,
      menuLayout.rowZ - menuLayout.fontWorldH * 0.5,
    );
    const glyphBottomPt = projectPoint(
      0,
      menuY,
      menuLayout.rowZ + menuLayout.fontWorldH * 0.5,
    );
    const glyphLeftPt = projectPoint(
      -menuLayout.fontWorldH * 0.5,
      menuY,
      menuLayout.rowZ,
    );
    const glyphRightPt = projectPoint(
      menuLayout.fontWorldH * 0.5,
      menuY,
      menuLayout.rowZ,
    );
    const projectedEmPx = Math.max(
      glyphBottomPt.y - glyphTopPt.y,
      glyphRightPt.x - glyphLeftPt.x,
    );
    const topBarFontSize = Math.max(
      12,
      Math.min(
        18,
        Math.round(projectedEmPx * 10) / 10,
      ),
    );
    const topBarHeight = Math.max(28, Math.round(topBarFontSize * 1.85));
    const topBarCenterY = (glyphTopPt.y + glyphBottomPt.y) * 0.5;
    const topBarLeft = Math.round(leftPt.x);
    const topBarRight = Math.round(rightPt.x);
    const topBarTop = Math.round(topBarCenterY - topBarHeight * 0.5);
    const rectLeft = Math.round(rect.left);
    const rectTop = Math.round(rect.top);
    return {
      left: rectLeft,
      top: rectTop,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      radius: radiusPx,
      well: well
        ? {
            left: Math.round(well.left),
            top: Math.round(well.top),
            width: Math.round(well.width),
            height: Math.round(well.height),
          }
        : null,
      topBar: {
        left: topBarLeft,
        right: topBarRight,
        width: Math.max(220, topBarRight - topBarLeft),
        top: topBarTop,
        centerY: Math.round(topBarCenterY),
        height: topBarHeight,
        fontSize: topBarFontSize,
        insetX: Math.max(12, topBarLeft - rectLeft),
        insetTop: Math.max(8, topBarTop - rectTop),
      },
    };
  }
  emitIndentRect() {
    if (!this.indentListeners.size) return;
    const rect = this.getIndentRect();
    for (const fn of this.indentListeners) fn(rect);
  }
  onIndentRect(fn) {
    this.indentListeners.add(fn);
    fn(this.getIndentRect());
    return () => this.indentListeners.delete(fn);
  }
  get terminalOsMode() {
    return this.shellKind === "terminal2d";
  }
  set terminalOsMode(value) {
    this.shellKind = value ? "terminal2d" : "counter3d";
  }
  setSurfaceDescriptor(descriptor) {
    const nextShell =
      descriptor?.shellKind === "terminal2d" ? "terminal2d" : "counter3d";
    this.setShellKind(nextShell);
  }
  setShellKind(shellKind) {
    const nextShell = shellKind === "terminal2d" ? "terminal2d" : "counter3d";
    if (this.shellKind === nextShell) return;
    const next = nextShell === "terminal2d";
    this.shellKind = nextShell;
    if (next) {
      this.resetView();
      this.viewCam.zoom = 1;
      this.viewCam.targetZoom = 1;
      this.viewCam.panX = 0;
      this.viewCam.targetPanX = 0;
      this.viewCam.panZ = 0;
      this.viewCam.targetPanZ = 0;
      applyCamera(this.app.camera, restPose(this.ctx.controls.camera));
    }
    if (this.field?.object) this.field.object.visible = !next;
    if (this.pins?.object) this.pins.object.visible = !next;
    if (this.rope?.object) this.rope.object.visible = !next;
    if (this.clock?.object) this.clock.object.visible = !next;
    if (this.surfaceMenu?.object) this.surfaceMenu.object.visible = !next;
    if (this.eventClock?.object) {
      if (next) {
        this.eventClock.object.visible = false;
      } else {
        this.eventClock.syncDisplay?.();
      }
    }
    if (this.dice?.object) this.dice.object.visible = !next;
    if (this.projection?.object) this.projection.object.visible = !next;
    if (this.mapProjection?.object) {
      const mapRules = resolveMapProjectionSceneRules({
        terminalOsMode: next,
        routeActive: this.routeActive,
        uiActive: this.uiActive,
        uiInspect: this.uiInspect,
        mapProjectionState: this.mapProjectionState,
        projectionShouldBeVisible: Boolean(this.mapProjection.shouldBeVisible?.()),
      });
      this.mapProjection.setMounted?.(mapRules.mounted);
      this.mapProjection.object.visible = mapRules.projectionVisible;
    }
    if (this.dossierBook?.object) {
      if (next) {
        this.dossierBook.object.visible = false;
      } else if (this.dossierBook.active) {
        this.dossierBook.object.visible = true;
      }
    }
    if (this.theaterCurtains?.object) {
      if (next) {
        this.theaterCurtains.object.visible = false;
      } else if (this.theaterCurtains.active) {
        this.theaterCurtains.object.visible = true;
      }
    }
    if (this.theaterDialogue?.object && next) {
      this.theaterDialogue.setDialogue(null);
    }
    this.syncWellVisibility();
    if (this.counter?.slotModule?.object) this.counter.slotModule.object.visible = !next;
    this.syncFieldMode();
    if (this.app.canvas) {
      this.app.canvas.style.visibility = "";
      this.app.canvas.style.pointerEvents = next ? "none" : "";
    }
    this.app.setFrameloop(document.hidden ? "never" : "demand");
    this.emitIndentRect();
    if (!next && this._deferredSnapshot) {
      const pending = this._deferredSnapshot;
      this._deferredSnapshot = null;
      this.sync(pending);
      return;
    }
    this.app.invalidate();
  }
  setTerminalOsMode(active) {
    this.setShellKind(active ? "terminal2d" : "counter3d");
  }
  setSuspended(suspended) {
    this.setTerminalOsMode(suspended);
  }
  setNoteProjection(state) {
    this.projection?.setState(state);
    this.app.invalidate();
  }
  setNoteProjectionBounds(bounds) {
    this.projection?.setBounds(bounds);
    this.app.invalidate();
  }
  selectProjectionIndex(index) {
    this.projection?.selectIndex(index);
    this.app.invalidate();
  }
  openProjectionLightbox(index) {
    this.projection?.openLightbox(index);
    this.app.invalidate();
  }
  closeProjectionLightbox(immediate = false) {
    this.projection?.closeLightbox(immediate);
    this.app.invalidate();
  }
  setMapProjectionSource(canvas) {
    this.mapProjection?.setSourceCanvas(canvas);
  }
  markMapProjectionDirty() {
    this.mapProjection?.markDirty();
  }
  setMapHudMargins(margins) {
    this.mapProjection?.setHudMargins?.(margins);
  }
  setMapCenterClearing(options) {
    this.mapProjection?.setCenterClearing?.(options);
  }
  setMapProjection({
    active = false,
    peek = false,
    hoverDeploy = null,
    immediate = false,
  } = {}) {
    const nextActive = Boolean(active);
    const nextPeek = this.pullBarDragging && nextActive ? true : Boolean(peek);
    const wasActive = this.mapProjectionState.active;
    this.mapProjectionState = {
      active: nextActive,
      peek: nextPeek,
    };
    if (!(nextActive && !nextPeek)) {
      this.dice?.clearLayer?.("scroll", Boolean(immediate));
    }
    if (nextActive && !wasActive) {
      this.resetView();
    }
    if (!nextActive && !this.pullBarDragging) {
      this.pullBarDragging = false;
      if (this.pullBarHovered && this.app?.canvas) {
        this.pullBarHovered = false;
        this.app.canvas.style.cursor = "";
        this.mapProjection?.setPullBarHovered?.(false);
      }
    }
    const rules = resolveMapProjectionSceneRules({
      terminalOsMode: this.terminalOsMode,
      routeActive: this.routeActive,
      uiActive: this.uiActive,
      uiInspect: this.uiInspect,
      mapProjectionState: this.mapProjectionState,
    });
    this.mapProjection?.setMounted?.(rules.mounted);
    const hideStamps = this.routeActive || (nextActive && !nextPeek);
    this.syncFieldMode();
    this.syncWellVisibility();
    this.field.setSwept(rules.sweepField);
    this.rope.setVisible(!rules.sweepField);
    this.dice?.setSwept(rules.sweepDice);
    this.clock?.setRouteHidden?.(hideStamps);
    this.surfaceMenu?.setRouteHidden?.(hideStamps);
    this.eventClock?.setRouteHidden(hideStamps);

    // While user is physically dragging the 3D brass pull-ring, let manual drag drive deploy directly
    if (this.pullBarDragging && nextActive) {
      this.app.invalidate();
      return;
    }

    this.mapProjection?.setState({
      active: nextActive && !this.terminalOsMode,
      peek: nextPeek,
      hoverDeploy,
      immediate,
    });
    this.app.invalidate();
  }
  async setSurfaceTheme(theme, { animate = true } = {}) {
    if (!this.counter) return;
    const resolved = resolveSurfaceTheme(theme);
    const nextKey = `${resolved.frameId}|${resolved.trayId}`;
    const prevKey = this.counter.appliedThemeKey;
    const dipDur = whenMotion(0.12);
    if (!animate || !prevKey || prevKey === nextKey || dipDur <= 0) {
      await this.counter.setSurfaceTheme(theme);
      if (this.lightingState) {
        this.applyLightingRig(computeLightingRig(this.lightingState));
      }
      this.app.invalidate();
      return;
    }
    const token = ++this.surfaceSwitchToken;
    gsap.killTweensOf(this.surfaceExposure);
    const preload =
      this.counter.preloadSurfaceTheme?.(resolved) ?? Promise.resolve();
    const dip = new Promise((resolve) => {
      gsap.to(this.surfaceExposure, {
        scale: 0.76,
        duration: dipDur,
        ease: "power2.in",
        onUpdate: () => {
          this.app.renderer.exposure =
            this.baseExposure * this.surfaceExposure.scale;
          this.app.invalidate();
        },
        onComplete: resolve,
      });
    });
    await Promise.all([preload, dip]);
    if (this.disposed || token !== this.surfaceSwitchToken) return;
    await this.counter.setSurfaceTheme(theme);
    if (this.disposed || token !== this.surfaceSwitchToken) return;
    if (this.lightingState) {
      this.applyLightingRig(computeLightingRig(this.lightingState));
    }
    gsap.to(this.surfaceExposure, {
      scale: 1,
      duration: whenMotion(0.26),
      ease: "power2.out",
      onUpdate: () => {
        this.app.renderer.exposure =
          this.baseExposure * this.surfaceExposure.scale;
        this.app.invalidate();
      },
    });
  }
  applyLightingRig(rig) {
    const { app, ctx } = this;
    const c = ctx.controls;
    this.baseLightingRig = rig;
    if (this.keyLight) {
      this.keyLight.position.set(rig.key.x, rig.key.y, rig.key.z);
      this.keyLight.color.set(rig.key.color);
      this.keyLight.intensity = rig.key.intensity;
    }
    if (this.fillLight) {
      this.fillLight.position.set(rig.fill.x, rig.fill.y, rig.fill.z);
      this.fillLight.color.set(rig.fill.color);
      this.fillLight.intensity = rig.fill.intensity;
    }
    if (this.ambientLight) {
      this.ambientLight.color.set(rig.ambient.color);
      this.ambientLight.intensity = rig.ambient.intensity;
    }
    c.key.x = rig.key.x;
    c.key.y = rig.key.y;
    c.key.z = rig.key.z;
    c.key.color = rig.key.color;
    c.key.intensity = rig.key.intensity;
    c.fill.x = rig.fill.x;
    c.fill.y = rig.fill.y;
    c.fill.z = rig.fill.z;
    c.fill.color = rig.fill.color;
    c.fill.intensity = rig.fill.intensity;
    c.ambient.color = rig.ambient.color;
    c.ambient.intensity = rig.ambient.intensity;
    c.environment.intensity = rig.environment.intensity;
    app.scene.environmentIntensity = rig.environment.intensity;
    this.baseExposure = rig.post.exposure;
    app.renderer.exposure = this.baseExposure * this.surfaceExposure.scale;
    ctx.post.bloomSettings.strength = rig.post.bloomStrength;
    if (ctx.post.bloom) ctx.post.bloom.strength = rig.post.bloomStrength;
    const isTerminal = Boolean(this.counter?.theme?.tray?.terminalMode);
    if (ctx.gobo) {
      c.gobo.pattern = isTerminal ? "none" : rig.gobo.pattern;
      c.gobo.enabled = isTerminal ? false : rig.gobo.enabled;
      c.gobo.opacity = isTerminal ? 0 : rig.gobo.opacity;
      c.gobo.downOpacity = isTerminal ? 0 : rig.gobo.downOpacity;
      c.gobo.soft = rig.gobo.soft;
      c.gobo.sway = isTerminal ? 0 : rig.gobo.sway;
      c.gobo.speed = rig.gobo.speed;
      c.gobo.color = rig.gobo.color;
      ctx.gobo.setPattern(c.gobo.pattern);
      ctx.gobo.setClouds(isTerminal ? false : rig.gobo.clouds, rig.gobo.cloudDepth);
      ctx.gobo.configure(c, app.size);
    }
    this.dust?.setOptions(isTerminal ? { ...rig.dust, enabled: false } : rig.dust);
    if (!isTerminal) {
      this.clockAtmosphere?.applyLightingToScene?.();
      applyTabletopLightingTokens(rig);
    }
    app.invalidate();
  }
  setLighting(
    nextLighting,
    { immediate = false, duration = 0.68, ease = "power2.out" } = {},
  ) {
    const target = resolveLightingState(nextLighting);
    const prev = this.lightingState ?? target;
    this.lightingState = target;
    this.counter?.setLightingState?.(target);
    this.lightingTween?.kill?.();
    this.lightingTween = null;

    const dur = immediate ? 0 : whenMotion(duration);
    if (dur <= 0) {
      this.applyLightingRig(computeLightingRig(target));
      return;
    }

    // Shortest-arc azimuth interpolation
    let deltaAz = ((target.azimuth - prev.azimuth + 540) % 360) - 180;
    const proxy = {
      t: 0,
      azimuth: prev.azimuth,
      elevation: prev.elevation,
      warmth: prev.warmth,
      brightness: prev.brightness,
      contrast: prev.contrast,
      goboOpacity: prev.goboOpacity,
      goboSoft: prev.goboSoft,
      goboSway: prev.goboSway,
    };
    const startPattern = prev.goboPattern;
    const endPattern = target.goboPattern;
    const patternChanged = startPattern !== endPattern;

    this.lightingTween = gsap.to(proxy, {
      t: 1,
      azimuth: prev.azimuth + deltaAz,
      elevation: target.elevation,
      warmth: target.warmth,
      brightness: target.brightness,
      contrast: target.contrast,
      goboOpacity: target.goboOpacity,
      goboSoft: target.goboSoft,
      goboSway: target.goboSway,
      duration: dur,
      ease,
      onUpdate: () => {
        // Crossfade opacity smoothly around midpoint if switching gobo mask pattern
        let activePattern = endPattern;
        let opacity = proxy.goboOpacity;
        if (patternChanged) {
          if (proxy.t < 0.45) {
            activePattern = startPattern;
            opacity = prev.goboOpacity * (1 - proxy.t / 0.45);
          } else {
            activePattern = endPattern;
            opacity = target.goboOpacity * Math.min(1, (proxy.t - 0.45) / 0.55);
          }
        }
        this.applyLightingRig(
          computeLightingRig({
            presetId: target.presetId,
            azimuth: proxy.azimuth,
            elevation: proxy.elevation,
            warmth: proxy.warmth,
            brightness: proxy.brightness,
            contrast: proxy.contrast,
            goboPattern: activePattern,
            goboOpacity: opacity,
            goboSoft: proxy.goboSoft,
            goboSway: proxy.goboSway,
            dustEnabled: target.dustEnabled,
            clouds: target.clouds,
          }),
        );
      },
      onComplete: () => {
        this.lightingTween = null;
        this.applyLightingRig(computeLightingRig(target));
      },
    });
  }
  setAvoidanceZone(zones) {
    const changed = this.field?.setAvoidanceZone(zones);
    if (changed !== false) this.app.invalidate();
  }
  setNoteScale(scale) {
    this.field?.setNoteScale?.(scale);
  }
  setSurfaceMenu(config) {
    this.surfaceMenu?.setConfig(config);
    ensureWenKaiLoaded(
      `${config?.roomName ?? ""}${(config?.items ?? []).map((i) => i.label ?? "").join("")}`,
    );
    this.app.invalidate();
  }
  setMusicIndicator(state) {
    this.clock?.setMusicState?.(state);
    ensureWenKaiLoaded("音乐静音暂停");
    this.app.invalidate();
  }
  pickTopBarAtClient(clientX, clientY) {
    if (this.routeActive) return null;
    const point = this.field?.point({ clientX, clientY });
    if (!point) return null;
    const menuHit = this.surfaceMenu?.itemAt(point);
    if (menuHit) return { kind: "menu", id: menuHit.id, label: menuHit.label };
    const clockHit = this.clock?.hitAt?.(point);
    if (clockHit === "music") {
      return { kind: "music", id: "music", label: "音乐" };
    }
    if (clockHit === "clock") {
      return { kind: "clock", id: "clock", label: "时钟" };
    }
    return null;
  }
  hoverTopBarAtClient(clientX, clientY) {
    const hit = this.pickTopBarAtClient(clientX, clientY);
    this.surfaceMenu?.setHover(hit?.kind === "menu" ? hit.id : null);
    this.clock?.setHoverPart?.(
      hit?.kind === "clock" || hit?.kind === "music" ? hit.kind : null,
    );
    return hit;
  }
  setLinkStart(id) {
    this.field?.setLinkStart(id);
    this.app.invalidate();
  }
  captureDiceSnapshot() {
    if (this.disposed || !this.app?.canvas) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingSnapshot?.resolve === done) {
          this.pendingSnapshot = null;
          resolve(null);
        }
      }, 1500);
      const done = (file) => {
        clearTimeout(timer);
        resolve(file);
      };
      this.pendingSnapshot = { resolve: done };
      this.app.invalidate();
    });
  }
  fulfillDiceSnapshot({ resolve }) {
    try {
      const canvas = this.app.canvas;
      const cw = canvas.width;
      const ch = canvas.height;
      if (!cw || !ch) {
        resolve(null);
        return;
      }
      const viewW = Math.max(this.app.size.width || cw, 1);
      const viewH = Math.max(this.app.size.height || ch, 1);

      let ix = 0,
        iy = 0,
        iw = cw,
        ih = ch;

      const worldBounds = this.dice?.getWorldBounds?.();
      if (worldBounds && this.ctx.post) {
        // Push a dedicated macro camera close to the dice cluster so the Polaroid
        // snapshot captures a razor-sharp, full-resolution close-up of the rolled dice!
        const macroCam = (this.macroCam ??= new PerspectiveCamera(
          32,
          viewW / viewH,
          0.04,
          40,
        ));
        const fov = 32;
        macroCam.fov = fov;
        macroCam.aspect = viewW / viewH;
        macroCam.near = 0.04;
        macroCam.far = 40;

        const targetAspect = 4 / 3;
        let cropH = ch;
        let cropW = Math.round(cropH * targetAspect);
        if (cropW > cw) {
          cropW = cw;
          cropH = Math.round(cropW / targetAspect);
        }
        const tanHalfFov = Math.tan(((fov * 0.5) * Math.PI) / 180);
        const usedVertFrac = cropH / ch;
        const neededZ = Math.max(
          worldBounds.spanZ * 1.65,
          worldBounds.maxScale * 2.8,
        );
        const neededX = Math.max(
          worldBounds.spanX * 1.65,
          worldBounds.maxScale * 3.7,
        );
        const distForZ = neededZ / (2 * tanHalfFov * usedVertFrac);
        const distForX =
          neededX / (2 * tanHalfFov * usedVertFrac * targetAspect);
        const dist = Math.max(distForZ, distForX, worldBounds.maxScale * 3.7);

        macroCam.position.set(
          worldBounds.centerX,
          worldBounds.centerY + dist,
          worldBounds.centerZ + dist * 0.14,
        );
        macroCam.up.set(0, 1, 0);
        macroCam.lookAt(
          worldBounds.centerX,
          worldBounds.centerY,
          worldBounds.centerZ,
        );
        macroCam.updateProjectionMatrix();
        macroCam.updateMatrixWorld(true);

        const prevProg = this.ctx.post.viewerProgress;
        this.ctx.post.viewerProgress = 0;
        this.ctx.post.render(this.app.scene, macroCam, null);
        this.ctx.post.viewerProgress = prevProg;

        ix = Math.max(0, Math.floor((cw - cropW) * 0.5));
        iy = Math.max(0, Math.floor((ch - cropH) * 0.5));
        iw = Math.max(1, Math.min(cw - ix, cropW));
        ih = Math.max(1, Math.min(ch - iy, cropH));
      } else {
        this.ctx.post?.render(this.app.scene, this.app.camera, null);
      }

      const device = this.app.renderer?.device;
      const context = this.app.renderer?.context;
      const format = this.app.renderer?.format ?? "bgra8unorm";
      if (!device || !context) {
        resolve(null);
        return;
      }
      if (this.app.renderer.encoder) {
        this.app.renderer.endFrame();
      }
      const tex = context.getCurrentTexture();
      const copyW = Math.max(1, Math.min(tex.width - ix, iw));
      const copyH = Math.max(1, Math.min(tex.height - iy, ih));
      const bytesPerRow = Math.ceil((copyW * 4) / 256) * 256;
      const readBuf = device.createBuffer({
        size: bytesPerRow * copyH,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer(
        { texture: tex, origin: { x: ix, y: iy, z: 0 } },
        { buffer: readBuf, bytesPerRow, rowsPerImage: copyH },
        { width: copyW, height: copyH, depthOrArrayLayers: 1 },
      );
      device.queue.submit([encoder.finish()]);

      const isBGRA = format.startsWith("bgra");
      void readBuf
        .mapAsync(GPUMapMode.READ)
        .then(() => {
          try {
            const mapped = new Uint8Array(readBuf.getMappedRange());
            const srcCanvas = document.createElement("canvas");
            srcCanvas.width = copyW;
            srcCanvas.height = copyH;
            const srcCtx = srcCanvas.getContext("2d");
            if (!srcCtx) {
              resolve(null);
              return;
            }
            const imgData = srcCtx.createImageData(copyW, copyH);
            const dst = imgData.data;
            for (let y = 0; y < copyH; y++) {
              const rowStart = y * bytesPerRow;
              const dstRow = y * copyW * 4;
              for (let x = 0; x < copyW; x++) {
                const si = rowStart + x * 4;
                const di = dstRow + x * 4;
                if (isBGRA) {
                  dst[di] = mapped[si + 2];
                  dst[di + 1] = mapped[si + 1];
                  dst[di + 2] = mapped[si];
                } else {
                  dst[di] = mapped[si];
                  dst[di + 1] = mapped[si + 1];
                  dst[di + 2] = mapped[si + 2];
                }
                dst[di + 3] = 255;
              }
            }
            srcCtx.putImageData(imgData, 0, 0);

            const maxOutW = 760;
            const outW = Math.max(320, Math.min(maxOutW, copyW));
            const outH = Math.max(240, Math.round((outW * copyH) / copyW));
            const outCanvas = document.createElement("canvas");
            outCanvas.width = outW;
            outCanvas.height = outH;
            const outCtx = outCanvas.getContext("2d");
            if (!outCtx) {
              resolve(null);
              return;
            }
            outCtx.drawImage(srcCanvas, 0, 0, copyW, copyH, 0, 0, outW, outH);
            outCanvas.toBlob(
              (blob) => {
                if (!blob) {
                  resolve(null);
                  return;
                }
                resolve(
                  new File([blob], `dice-roll-${Date.now()}.jpg`, {
                    type: "image/jpeg",
                  }),
                );
              },
              "image/jpeg",
              0.9,
            );
          } finally {
            readBuf.unmap();
            readBuf.destroy();
          }
        })
        .catch(() => {
          try {
            readBuf.destroy();
          } catch {}
          resolve(null);
        });
    } catch {
      resolve(null);
    }
  }
  burnNote(id, done) {
    this.field.burnAndRemove(id, done);
    this.app.invalidate();
  }
  setEventClock(clock, options = {}) {
    this.eventClock?.setEventClock(clock, options);
    this.field?.setActiveFloorClock?.(clock);
    if (clock) {
      ensureWenKaiLoaded(`${clock.name ?? ""}${clock.noteTitle ?? ""}${clock.consequence ?? ""}`);
    }
    if (Array.isArray(options?.clocks) && options.clocks.length) {
      const companionText = options.clocks
        .map((item) => `${item?.name ?? ""}${item?.noteTitle ?? ""}${item?.consequence ?? ""}`)
        .join("");
      if (companionText) ensureWenKaiLoaded(companionText);
    }
    this.app.invalidate();
  }
  setClockAtmosphere(config) {
    this.clockAtmosphere?.setState(config);
    this.app.invalidate();
  }
  clampViewPan(panX, panZ, zoom, extraMargin = 0) {
    const { layout } = this.ctx.counter.get();
    if (!layout || zoom <= 1.001) return { x: 0, z: 0 };
    const spanFactor = Math.max(0, 1 - 1 / zoom);
    const maxX = Math.max(
      0,
      layout.view.width * 0.52 * spanFactor + extraMargin,
    );
    const maxZ = Math.max(
      0,
      layout.view.height * 0.52 * spanFactor + extraMargin,
    );
    return {
      x: Math.max(-maxX, Math.min(maxX, panX)),
      z: Math.max(-maxZ, Math.min(maxZ, panZ)),
    };
  }
  setViewZoom(nextZoom, anchorWorld = null) {
    this.app.invalidate();
    const vc = this.viewCam;
    const clampedZoom = Math.max(1, Math.min(2.4, Number(nextZoom) || 1));
    if (clampedZoom <= 1.01) {
      vc.targetZoom = 1;
      vc.targetPanX = 0;
      vc.targetPanZ = 0;
      return;
    }
    const prevZoom = vc.targetZoom;
    let nextX = vc.targetPanX;
    let nextZ = vc.targetPanZ;
    if (anchorWorld && Math.abs(clampedZoom - prevZoom) > 1e-4) {
      const ratio = 1 - prevZoom / clampedZoom;
      nextX = vc.targetPanX + (anchorWorld.x - vc.targetPanX) * ratio;
      nextZ = vc.targetPanZ + (anchorWorld.z - vc.targetPanZ) * ratio;
    }
    const clamped = this.clampViewPan(nextX, nextZ, clampedZoom);
    vc.targetZoom = clampedZoom;
    vc.targetPanX = clamped.x;
    vc.targetPanZ = clamped.z;
  }
  panViewBy(dxWorld, dzWorld) {
    const vc = this.viewCam;
    if (vc.targetZoom <= 1.01) return;
    this.app.invalidate();
    const clamped = this.clampViewPan(
      vc.targetPanX + dxWorld,
      vc.targetPanZ + dzWorld,
      vc.targetZoom,
      vc.focusedNoteId ? 0.25 : 0,
    );
    vc.targetPanX = clamped.x;
    vc.targetPanZ = clamped.z;
  }
  resetView() {
    this.app.invalidate();
    const vc = this.viewCam;
    vc.focusedNoteId = null;
    vc.savedBeforeFocus = null;
    vc.targetZoom = 1;
    vc.targetPanX = 0;
    vc.targetPanZ = 0;
  }
  focusNote(noteId) {
    this.app.invalidate();
    const vc = this.viewCam;
    if (!noteId) {
      if (!vc.focusedNoteId) return;
      vc.focusedNoteId = null;
      this.rope?.highlight?.(null);
      if (vc.savedBeforeFocus) {
        vc.targetZoom = vc.savedBeforeFocus.zoom;
        vc.targetPanX = vc.savedBeforeFocus.panX;
        vc.targetPanZ = vc.savedBeforeFocus.panZ;
        vc.savedBeforeFocus = null;
      } else {
        vc.targetZoom = 1;
        vc.targetPanX = 0;
        vc.targetPanZ = 0;
      }
      return;
    }
    const card =
      this.field?.cards?.get(noteId) ?? this.field?.archiveCards?.get(noteId);
    const { layout } = this.ctx.counter.get();
    if (!card || !layout) return;
    if (!vc.focusedNoteId) {
      vc.savedBeforeFocus = {
        zoom: vc.targetZoom,
        panX: vc.targetPanX,
        panZ: vc.targetPanZ,
      };
    }
    vc.focusedNoteId = noteId;
    const focusZoom = Math.max(1.48, Math.min(1.75, vc.targetZoom));
    const visibleW = layout.view.width / focusZoom;
    // Offset camera right so the focused card sits centered in the open left 56% beside the right reader panel
    const desiredX = card.aim.x + visibleW * 0.21;
    const desiredZ = card.aim.z;
    const clamped = this.clampViewPan(desiredX, desiredZ, focusZoom, 0.28);
    vc.targetZoom = focusZoom;
    vc.targetPanX = clamped.x;
    vc.targetPanZ = clamped.z;
    if (!this.field?.archiveMode) {
      this.rope?.highlight?.(noteId);
    }
  }
  updateViewCamera(dt) {
    if (this.opening?.active) return;
    const { layout, floorY } = this.ctx.counter.get();
    if (!layout) return;
    const vc = this.viewCam;
    const active =
      Math.abs(vc.zoom - 1) > 1e-4 ||
      Math.abs(vc.targetZoom - 1) > 1e-4 ||
      Math.abs(vc.panX) > 1e-4 ||
      Math.abs(vc.panZ) > 1e-4 ||
      Math.abs(vc.targetPanX) > 1e-4 ||
      Math.abs(vc.targetPanZ) > 1e-4;
    const camOffset = this.clockAtmosphere?.getCameraOffset?.(this._camCrisisOffset);
    const hasCamOffset = Boolean(camOffset?.active);
    this.ctx.viewCameraActive = active;
    if (!active && !hasCamOffset && !this._hadCamCrisisOffset) return;
    this._hadCamCrisisOffset = hasCamOffset;

    if (active) {
      const k = whenMotion(1) > 0 ? 1 - Math.exp(-11 * Math.min(dt || 0.016, 0.05)) : 1;
      vc.zoom += (vc.targetZoom - vc.zoom) * k;
      vc.panX += (vc.targetPanX - vc.panX) * k;
      vc.panZ += (vc.targetPanZ - vc.panZ) * k;
      if (
        Math.abs(vc.targetZoom - vc.zoom) < 0.0005 &&
        Math.abs(vc.targetPanX - vc.panX) < 0.0005 &&
        Math.abs(vc.targetPanZ - vc.panZ) < 0.0005
      ) {
        vc.zoom = vc.targetZoom;
        vc.panX = vc.targetPanX;
        vc.panZ = vc.targetPanZ;
      }
    }

    const rest = restPose(this.ctx.controls.camera);
    const fy = floorY ?? -0.02;
    const ox = hasCamOffset ? camOffset.offsetX : 0;
    const oy = hasCamOffset ? camOffset.offsetY : 0;
    const oz = hasCamOffset ? camOffset.offsetZ : 0;
    const lx = hasCamOffset ? camOffset.lookOffsetX : 0;
    const lz = hasCamOffset ? camOffset.lookOffsetZ : 0;
    const pose = {
      ...rest,
      position: {
        x: vc.panX + (rest.position.x - rest.lookAt.x) / vc.zoom + ox,
        y: fy + (rest.position.y - fy) / vc.zoom + oy,
        z: vc.panZ + (rest.position.z - rest.lookAt.z) / vc.zoom + oz,
      },
      lookAt: {
        x: vc.panX + lx,
        y: rest.lookAt.y,
        z: vc.panZ + lz,
      },
    };
    applyCamera(this.app.camera, pose);
    if (Math.abs(vc.zoom - vc.lastNotifiedZoom) > 0.015 || (vc.zoom === 1 && vc.lastNotifiedZoom !== 1)) {
      vc.lastNotifiedZoom = vc.zoom;
      this.callbacks.onZoomChange?.(vc.zoom);
    }
  }
  setRouteView(activePage, options = {}) {
    this.app.invalidate();
    this.routeActive = Boolean(activePage);
    const instantHide = Boolean(options?.instantHide);
    if (this.routeActive) {
      this.resetView();
    }
    const mapActive = this.mapProjectionState.active;
    const rules = resolveMapProjectionSceneRules({
      terminalOsMode: this.terminalOsMode,
      routeActive: this.routeActive,
      uiActive: this.uiActive,
      uiInspect: this.uiInspect,
      mapProjectionState: this.mapProjectionState,
    });
    this.mapProjection?.setMounted?.(rules.mounted);
    const hideStamps =
      this.routeActive || (mapActive && !this.mapProjectionState.peek);

    if (instantHide && this.routeActive) {
      // Entering theater behind opaque closed 3D curtains: hide tabletop objects
      // instantaneously without triggering sweepOut (so notes never lift/fly into view!)
      this.theaterHideTabletop = true;
      if (this.field?.object) this.field.object.visible = false;
      if (this.pins?.object) this.pins.object.visible = false;
      if (this.rope?.object) this.rope.object.visible = false;
      if (this.dice?.object) this.dice.object.visible = false;
    } else if (this.theaterHideTabletop) {
      // Exiting theater behind opaque closed 3D curtains: restore objects in-place
      // instantaneously with zero sweepIn fly-through animation!
      this.clearTheaterDice({ immediate: true });
      this.theaterHideTabletop = false;
      const showBase = !this.terminalOsMode;
      if (this.field?.object) this.field.object.visible = showBase;
      if (this.pins?.object) this.pins.object.visible = showBase;
      if (this.rope?.object) this.rope.object.visible = showBase && !rules.sweepField;
      if (this.dice?.object) this.dice.object.visible = showBase;
      if (rules.sweepField) {
        this.field.setSwept(true);
      }
      if (rules.sweepDice) {
        this.dice?.setSwept(true);
      }
      this.rope.setVisible(!rules.sweepField);
    } else {
      this.field.setSwept(rules.sweepField);
      this.dice?.setSwept(rules.sweepDice);
      this.rope.setVisible(!rules.sweepField);
    }

    this.clock?.setRouteHidden?.(hideStamps);
    this.surfaceMenu?.setRouteHidden?.(hideStamps);
    this.eventClock?.setRouteHidden(hideStamps);
    this.syncFieldMode();
    this.syncWellVisibility();
  }
  setArchiveView(active, visibleIds = null, options = {}) {
    this.field?.setArchiveView(active, visibleIds, options);
    this.app.invalidate();
  }
  setArchivePileTargets(cards) {
    this.field?.setArchivePileTargets?.(cards);
    this.app.invalidate();
  }
  setDossierBook(state) {
    if (this.terminalOsMode) {
      this.dossierBook?.setState(null);
      this.syncWellVisibility();
      return;
    }
    this.dossierBook?.setState(state);
    this.syncWellVisibility();
    this.app.invalidate();
  }
  setTheaterCurtains(state) {
    if (this.terminalOsMode) {
      this.theaterCurtains?.setState({ active: false });
      this.syncWellVisibility();
      return;
    }
    this.theaterCurtains?.setState(state ?? { active: false });
    this.syncWellVisibility();
    this.app.invalidate();
  }
  setTheaterDialogue(payload) {
    if (this.terminalOsMode) {
      this.theaterDialogue?.setDialogue(null);
      return;
    }
    this.theaterDialogue?.setDialogue(payload ?? null);
    this.app.invalidate();
  }
  rollTheaterDice(rollPayload, preset = "ivory", onSettled = null) {
    if (this.terminalOsMode || !this.dice || !rollPayload?.result?.dice?.length) {
      onSettled?.();
      return;
    }
    this.theaterDiceSettledCb = onSettled;
    this.theaterDiceRollId = rollPayload.id;
    this.dice.object.visible = true;
    this.dice.swept = false;
    this.dice.throw(rollPayload, preset);
    this.app.invalidate();
  }
  clearTheaterDice({ immediate = false } = {}) {
    this.theaterDiceSettledCb = null;
    this.theaterDiceRollId = null;
    if (!this.dice) return;
    this.dice.sweepOut(Boolean(immediate));
    if (this.theaterHideTabletop && immediate) {
      this.dice.object.visible = false;
    }
    this.app.invalidate();
  }
  setUI(active, inspect = false, blur = inspect) {
    this.uiActive = Boolean(active);
    this.uiInspect = Boolean(inspect);
    this.syncFieldMode();
    this.blurTarget = blur ? 0.45 : 0;
    this.app.invalidate();
  }
  enter(skip = false) {
    this.opening.play(skip);
    this.app.invalidate();
  }
  needsNextFrame() {
    const gobo = this.ctx.gobo;
    const reduced = this.motionPreference?.matches;
    const view = this.viewCam;
    const clock = this.eventClock;
    if (this.terminalOsMode) {
      return Boolean(
        (this.ctx.post.ambientEligible && !this.ctx.post.ambientReady) ||
          this.opening?.active ||
          gsap.globalTimeline
            .getChildren(false, true, true)
            .some(
              (animation) =>
                !animation.paused() &&
                animation.totalProgress() < 1 &&
                animation.timeScale() !== 0,
            ),
      );
    }
    if (!reduced && (this.dust?.object.visible || gobo.cloudsEnabled ||
      (gobo.controls?.enabled && gobo.pattern === "flora" && gobo.controls.sway > 0) ||
      this.clockAtmosphere?.isAnimating?.())) return true;
    if ((this.ctx.post.ambientEligible && !this.ctx.post.ambientReady) ||
      Math.abs(gobo.cloudStrength - Number(gobo.cloudsEnabled)) > 0.002 ||
      Boolean(this.lightingTween) ||
      this.blur.value !== this.blurTarget || this.opening?.active || this.pendingSnapshot ||
      view.zoom !== view.targetZoom || view.panX !== view.targetPanX || view.panZ !== view.targetPanZ ||
      this.field.downState || this.rope.active.size || this.rope.snapping.size ||
      this.dice.state === "rolling" || this.dice.exiting.size ||
      this.mapProjection?.isAnimating?.() ||
      this.dossierBook?.isAnimating?.() ||
      this.theaterCurtains?.isAnimating?.() ||
      (clock.clock && !clock.routeHidden && clock.clock.segments - clock.clock.value === 1)) return true;
    for (const card of this.field.cards.values()) {
      if (card.hasMotion) return true;
    }
    for (const card of this.field.archiveCards.values()) {
      if (card.hasMotion) return true;
    }
    for (const card of this.field.exitingArchiveCards) {
      if (card.hasMotion) return true;
    }
    return gsap.globalTimeline.getChildren(false, true, true).some((animation) =>
      !animation.paused() && animation.totalProgress() < 1 && animation.timeScale() !== 0,
    );
  }
  canCacheAmbient() {
    const view = this.viewCam;
    return !this.opening.active && !this.field.downState && !this.lightingTween &&
      !this.projection.object.visible && !this.mapProjection?.isVisible?.() &&
      !this.dossierBook?.isVisible?.() &&
      !this.theaterCurtains?.isVisible?.() &&
      !this.rope.active.size && !this.rope.snapping.size &&
      this.dice.state !== "rolling" && !this.dice.exiting.size &&
      !this.clockAtmosphere?.isAnimating?.() &&
      view.zoom === view.targetZoom && view.panX === view.targetPanX && view.panZ === view.targetPanZ;
  }
  canRedrawInteraction() {
    const view = this.viewCam;
    return !this.routeActive && !this.opening.active && !this.lightingTween &&
      !this.projection.object.visible && !this.mapProjection?.isVisible?.() &&
      !this.dossierBook?.isVisible?.() &&
      !this.theaterCurtains?.isVisible?.() &&
      (Boolean(this.field.downState?.card?.dragging) || this.dice.state === "rolling" || this.dice.exiting.size > 0) &&
      view.zoom === view.targetZoom && view.panX === view.targetPanX && view.panZ === view.targetPanZ;
  }
  diagnostics() {
    const project = (point) => {
      const p = point.clone().project(this.app.camera);
      return {
        x: ((p.x + 1) * this.app.size.width) / 2,
        y: ((1 - p.y) * this.app.size.height) / 2,
      };
    };
    const { zone, floorY } = this.ctx.counter.get();
    const wellSeatZ = zone.z + wellSeatOffsetZ(zone);
    const wellCenter = project(new Vector3(zone.x, floorY, zone.z));
    const wellSeat = project(new Vector3(zone.x, floorY - 0.084, wellSeatZ));
    const hasPreviewScale = (this.counter?.well?.lastCount ?? 0) > 0;
    const previewHalfW =
      (hasPreviewScale && this.counter?.well?.preview?.scale?.x
        ? this.counter.well.preview.scale.x
        : zone.width * 0.62) * 0.5;
    const previewHalfH =
      (hasPreviewScale && this.counter?.well?.preview?.scale?.y
        ? this.counter.well.preview.scale.y
        : zone.height * 0.52) * 0.5;
    const previewLeft = project(
      new Vector3(zone.x - previewHalfW, floorY - 0.084, wellSeatZ),
    );
    const previewRight = project(
      new Vector3(zone.x + previewHalfW, floorY - 0.084, wellSeatZ),
    );
    const previewTop = project(
      new Vector3(zone.x, floorY - 0.084, wellSeatZ - previewHalfH),
    );
    const previewBottom = project(
      new Vector3(zone.x, floorY - 0.084, wellSeatZ + previewHalfH),
    );
    let activeNoteLoopCount = 0;
    for (const card of this.field?.cards?.values?.() ?? []) {
      if (card?.off) activeNoteLoopCount += 1;
    }
    for (const card of this.field?.archiveCards?.values?.() ?? []) {
      if (card?.off) activeNoteLoopCount += 1;
    }
    return {
      frame: this.app.frame,
      frameloop: this.app.frameloop,
      render: { ...this.app.renderer.info, samples: this.ctx.post.beauty.samples, blur: this.ctx.post.viewerProgress,
        ambient: this.ctx.post.ambientReady, ambientStatus: this.ctx.post.ambientStatus,
        interactionCoverage: this.ctx.post.interactionCoverage,
        interactionRegionCount: this.ctx.post.interactionRegionCount,
        localHitCount: this.ctx.post.localHitCount,
        localFallbackCount: this.ctx.post.localFallbackCount,
        lastLocalFallbackReason: this.ctx.post.lastLocalFallbackReason,
        activeNoteLoopCount },
      dpr: this.app.viewport.dpr,
      camera: {
        zoom: this.viewCam.zoom,
        targetZoom: this.viewCam.targetZoom,
        panX: this.viewCam.panX,
        panZ: this.viewCam.panZ,
        focusedNoteId: this.viewCam.focusedNoteId,
      },
      surface: {
        presetId: this.counter?.theme?.presetId ?? null,
        frameId: this.counter?.theme?.frameId ?? null,
        trayId: this.counter?.theme?.trayId ?? null,
        appliedKey: this.counter?.appliedThemeKey ?? null,
        worldId: this.counter?.theme?.worldId ?? null,
        surfaceVersion: this.counter?.themeVersion ?? 0,
      },
      eventClock: this.eventClock?.clock
        ? {
            noteId: this.eventClock.clock.noteId,
            name: this.eventClock.clock.name,
            value: this.eventClock.clock.value,
            segments: this.eventClock.clock.segments,
          }
        : null,
      cainHunt: this.eventClock?.getCainDiagnostics?.() ?? null,
      clockAtmosphere: this.clockAtmosphere?.diagnostics?.() ?? null,
      lighting: {
        ...(this.lightingState ?? {}),
        goboPatternActual: this.ctx.gobo?.pattern ?? null,
        goboSoftActual: this.ctx.gobo?.soft ?? null,
        cloudsActive: Boolean(this.ctx.gobo?.cloudsEnabled),
        exposure: this.app.renderer?.exposure ?? null,
        keyPos: this.keyLight
          ? [
              Number(this.keyLight.position.x.toFixed(2)),
              Number(this.keyLight.position.y.toFixed(2)),
              Number(this.keyLight.position.z.toFixed(2)),
            ]
          : null,
      },
      ropes: { count: this.rope.links.size, ...this.rope.stats },
      dice: { ...this.dice.stats, exiting: this.dice.exiting.size },
      archive: {
        ...wellCenter,
        seat: wellSeat,
        previewWidth: Math.abs(previewRight.x - previewLeft.x),
        previewHeight: Math.abs(previewBottom.y - previewTop.y),
        wellPreviewVisible: Boolean(this.counter?.well?.preview?.visible),
        wellArchiveMode: Boolean(this.counter?.well?.archiveMode),
      },
      surfaceMenu: (this.surfaceMenu?.getWorldHitCenters?.() ?? []).map((item) => ({
        id: item.id,
        label: item.label,
        ...project(new Vector3(item.x, item.y, item.z)),
      })),
      cards: [...this.field.cards.values()].map((c) => {
        const p = c.object
          .getWorldPosition(new Vector3())
          .project(this.app.camera);
        const dbWorld = c.diceButtonWorldPosition?.(new Vector3());
        const diceButton = dbWorld ? project(dbWorld) : null;
        const cbWorld = c.clockButtonWorldPositions?.();
        const clockButtons = cbWorld
          ? {
              minus: project(cbWorld.minus),
              gauge: project(cbWorld.gauge),
              plus: project(cbWorld.plus),
            }
          : null;
        return {
          id: c.note.id,
          title: c.note.title,
          x: ((p.x + 1) * this.app.size.width) / 2,
          y: ((1 - p.y) * this.app.size.height) / 2,
          diceButton,
          clockButtons,
        };
      }),
    };
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.lightingTween?.kill?.();
    this.lightingTween = null;
    gsap.killTweensOf(this.surfaceExposure);
    this.cleanups.forEach((fn) => fn());
    this.dice?.dispose();
    this.projection?.dispose();
    this.mapProjection?.dispose();
    this.dossierBook?.dispose();
    this.theaterCurtains?.dispose();
    this.theaterDialogue?.dispose();
    this.rope?.dispose();
    this.field?.dispose();
    this.pins?.dispose();
    this.clock?.dispose();
    this.surfaceMenu?.dispose();
    this.eventClock?.dispose();
    this.clockAtmosphere?.dispose();
    this.opening?.dispose();
    this.dust?.dispose();
    this.tabletopLighting?.dispose();
    this.counter?.dispose();
    this.ctx.post?.dispose?.();
    this.app.scene.environment?.dispose();
    this.ctx.gobo?.dispose?.();
    this.app.dispose();
  }
  shouldHideWell() {
    if (this.dossierBook?.isVisible?.()) return true;
    if (this.theaterHideTabletop) return true;
    if (this.routeActive && this.theaterCurtains?.active) return true;
    return resolveMapProjectionSceneRules({
      terminalOsMode: this.terminalOsMode,
      routeActive: this.routeActive,
      uiActive: this.uiActive,
      uiInspect: this.uiInspect,
      mapProjectionState: this.mapProjectionState,
    }).hideWell;
  }
  syncWellVisibility() {
    const hidden = this.shouldHideWell();
    if (this.counter?.setWellHidden) {
      this.counter.setWellHidden(hidden);
    } else if (this.counter?.well?.object) {
      this.counter.well.object.visible = !hidden;
    }
  }
  syncFieldMode() {
    if (!this.field) return;
    const rules = resolveMapProjectionSceneRules({
      terminalOsMode: this.terminalOsMode,
      routeActive: this.routeActive,
      uiActive: this.uiActive,
      uiInspect: this.uiInspect,
      mapProjectionState: this.mapProjectionState,
    });
    this.field.enabled = rules.fieldEnabled && !this.pullBarDragging;
  }
  getCanvas() {
    return this.app?.canvas ?? null;
  }
  intersectMapPlaneAtClient(clientX, clientY, planeY) {
    const canvas = this.app?.canvas;
    if (!canvas || !Number.isFinite(planeY)) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    this.mapPointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      (-(clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.mapRaycaster.setFromCamera(this.mapPointer, this.app.camera);
    this.mapPlane.constant = -planeY;
    return this.mapRaycaster.ray.intersectPlane(this.mapPlane, this.mapHitPoint);
  }
  projectClientToMapUv(clientX, clientY) {
    const bounds = this.mapProjection?.getPlaneBounds?.();
    if (!bounds) return null;
    const hit = this.intersectMapPlaneAtClient(clientX, clientY, bounds.floorY);
    if (!hit) return null;
    return projectWorldPointToScrolledMapUv(hit.x, hit.z, bounds);
  }
  isClientOnUnrolledScroll(clientX, clientY) {
    const bounds = this.mapProjection?.getPlaneBounds?.();
    if (!bounds || (bounds.deploy ?? 0) <= PARKED_DEPLOY + 0.02) return false;
    const hit = this.intersectMapPlaneAtClient(clientX, clientY, bounds.floorY);
    if (!hit) return false;
    const bottomVisibleZ = bounds.topZ + (bounds.deploy ?? 0) * bounds.screenHeight;
    return (
      Math.abs(hit.x - (bounds.centerX ?? 0)) <= bounds.screenWidth * 0.5 &&
      hit.z >= bounds.topZ &&
      hit.z <= bottomVisibleZ
    );
  }
  getMapProjectionState() {
    return { ...this.mapProjectionState };
  }
  isPullBarDragging() {
    return Boolean(this.pullBarDragging);
  }
  hitPullBarAtClient(clientX, clientY) {
    const bar = this.mapProjection?.getPullBarBounds?.();
    const bounds = this.mapProjection?.getPlaneBounds?.();
    if (
      !bar ||
      !bounds ||
      !this.mapProjection?.object?.visible ||
      (!this.mapProjection?.mounted && !this.mapProjectionState.active)
    ) {
      return null;
    }
    const hit = this.intersectMapPlaneAtClient(clientX, clientY, bar.y);
    if (!hit) return null;
    const ringZ = bar.z + (bar.ringZOffset ?? 0.058);
    const ringDist = Math.hypot(hit.x, hit.z - ringZ);
    const onRing = ringDist <= (bar.ringRadius ?? 0.118);
    if (bar.parked) {
      return onRing ? hit : null;
    }
    const onRod =
      Math.abs(hit.x) <= bar.halfWidth &&
      Math.abs(hit.z - bar.z) <= (bar.halfDepth ?? 0.076);
    return onRing || onRod ? hit : null;
  }
  getMapScreenRect() {
    const bounds = this.mapProjection?.getPlaneBounds?.();
    const canvas = this.app?.canvas;
    const camera = this.app?.camera;
    if (!bounds || !canvas || !camera) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const y = bounds.floorY;
    const hw = bounds.screenWidth * 0.5;
    const topZ = bounds.topZ;
    const bottomZ = bounds.topZ + bounds.screenHeight;
    const corners = [
      new Vector3(-hw, y, topZ),
      new Vector3(hw, y, topZ),
      new Vector3(hw, y, bottomZ),
      new Vector3(-hw, y, bottomZ),
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of corners) {
      pt.project(camera);
      const px = rect.left + (pt.x * 0.5 + 0.5) * rect.width;
      const py = rect.top + (-pt.y * 0.5 + 0.5) * rect.height;
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    }
    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;
    return {
      left: Math.max(0, Math.round(minX)),
      top: Math.max(0, Math.round(minY)),
      width: Math.min(window.innerWidth, Math.round(maxX - minX)),
      height: Math.min(window.innerHeight, Math.round(maxY - minY)),
      radius: 4,
    };
  }
  setMapInputHandler(handler) {
    this.mapInputHandler = typeof handler === "function" ? handler : null;
    if (!this.mapInputHandler) {
      this.mapPointerActive = false;
    }
  }
  setMapPeekHandler(handler) {
    this.mapPeekHandler = typeof handler === "function" ? handler : null;
  }
  setPullScreenHandler(handler) {
    this.pullScreenHandler = typeof handler === "function" ? handler : null;
  }
  bindMapProjectionInput() {
    const canvas = this.app?.canvas;
    if (!canvas) return;
    const isPullScreenMounted = () =>
      Boolean(
        !this.terminalOsMode &&
          !this.routeActive &&
          !this.uiInspect &&
          this.uiActive &&
          this.mapProjection?.mounted,
      );
    const isProjectionInputActive = () =>
      Boolean(
        this.mapInputHandler &&
          this.mapProjectionState.active &&
          !this.terminalOsMode &&
          !this.routeActive,
      );
    const dispatch = (type, event, allowOutside = false) => {
      if (!isProjectionInputActive()) return;
      if (this.pullBarDragging) return;
      const uv = this.projectClientToMapUv(event.clientX, event.clientY);
      if (!uv || (!allowOutside && !uv.inside)) return;
      this.mapInputHandler({ type, event, uv });
    };
    const onPointerDown = (event) => {
      if (this.field?.downState) return;
      if (
        event.button === 0 &&
        (isPullScreenMounted() || isProjectionInputActive()) &&
        this.hitPullBarAtClient(event.clientX, event.clientY)
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.pullBarDragging = true;
        this.pullBarHovered = true;
        this.pullBarStartClientY = event.clientY;
        this.pullBarStartActive = Boolean(this.mapProjectionState.active);
        this.pullBarStartPeek = Boolean(this.mapProjectionState.peek);
        this.pullBarMoved = false;
        this.pullBarLastDeploy =
          this.mapProjection?.getDeployProgress?.() ??
          (this.pullBarStartActive
            ? this.pullBarStartPeek
              ? HOVER_DEPLOY
              : 1
            : PARKED_DEPLOY);
        this.field?.hover?.(null);
        canvas.style.cursor = "grabbing";
        this.mapProjection?.setPullBarHovered?.(true);
        this.syncFieldMode();
        if (!this.pullBarStartActive) {
          // Mount & render live map canvas immediately on grab so the very first millimeter unrolls with map ink
          this.mapProjectionState.active = true;
          this.mapProjectionState.peek = true;
          this.mapPeekHandler?.(true);
          this.pullScreenHandler?.(true);
        } else if (!this.pullBarStartPeek) {
          this.mapProjectionState.peek = true;
          this.dice?.clearLayer?.("scroll", false);
          this.mapPeekHandler?.(true);
        }
        return;
      }
      if (!isProjectionInputActive()) return;
      const uv = this.projectClientToMapUv(event.clientX, event.clientY);
      const onScroll = Boolean(
        uv?.inside || this.isClientOnUnrolledScroll(event.clientX, event.clientY),
      );
      if (!onScroll) return;
      event.stopImmediatePropagation();
      this.field?.hover?.(null);
      if (uv?.inside) {
        this.dice?.tidyToCorner?.();
        this.mapPointerActive = true;
        this.mapInputHandler({ type: "pointerdown", event, uv });
      }
    };
    const handlePullDragMove = (event) => {
      const bounds = this.mapProjection?.getPlaneBounds?.();
      if (!bounds || !bounds.screenHeight) return;
      const hit = this.intersectMapPlaneAtClient(
        event.clientX,
        event.clientY,
        bounds.floorY,
      );
      if (!hit) return;
      if (Math.abs(event.clientY - (this.pullBarStartClientY ?? event.clientY)) > 6) {
        this.pullBarMoved = true;
      }
      const ratio = Math.max(
        PARKED_DEPLOY,
        Math.min(1, (hit.z - bounds.topZ) / bounds.screenHeight),
      );
      this.pullBarLastDeploy = ratio;
      this.mapProjection?.setManualPullDeploy?.(ratio);
    };
    const onCanvasPointerMove = (event) => {
      if (this.field?.downState) return;
      if (this.pullBarDragging) {
        this.field?.hover?.(null);
        canvas.style.cursor = "grabbing";
        event.stopImmediatePropagation();
        handlePullDragMove(event);
        return;
      }
      if (!this.mapPointerActive && (isPullScreenMounted() || isProjectionInputActive())) {
        const overBar = Boolean(this.hitPullBarAtClient(event.clientX, event.clientY));
        if (overBar !== this.pullBarHovered) {
          this.pullBarHovered = overBar;
          this.mapProjection?.setPullBarHovered?.(overBar);
          if (overBar && !this.mapProjectionState.active) {
            this.pullScreenHandler?.("prepare");
          }
        }
        if (overBar) {
          this.field?.hover?.(null);
          canvas.style.cursor = "grab";
          event.stopImmediatePropagation();
          return;
        } else if (canvas.style.cursor === "grab") {
          canvas.style.cursor = "";
        }
      }
      if (!isProjectionInputActive()) return;
      if (this.mapPointerActive) {
        this.field?.hover?.(null);
        event.stopImmediatePropagation();
        dispatch("pointermove", event, true);
        return;
      }
      if (this.isClientOnUnrolledScroll(event.clientX, event.clientY)) {
        this.field?.hover?.(null);
        event.stopImmediatePropagation();
        dispatch("pointermove", event, false);
      }
    };
    const onWindowPointerMove = (event) => {
      if (this.field?.downState) return;
      if (this.pullBarDragging) {
        handlePullDragMove(event);
        return;
      }
      if (!this.mapPointerActive || !isProjectionInputActive()) return;
      dispatch("pointermove", event, true);
    };
    const onPointerUp = (event) => {
      if (this.pullBarDragging) {
        const wasActive = Boolean(this.pullBarStartActive);
        const wasHover = Boolean(this.pullBarStartPeek);
        const moved = Boolean(this.pullBarMoved);
        const lastDeploy =
          this.pullBarLastDeploy ??
          this.mapProjection?.getDeployProgress?.() ??
          (wasActive ? (wasHover ? HOVER_DEPLOY : 1) : PARKED_DEPLOY);
        this.pullBarDragging = false;
        this.pullBarHovered = false;
        canvas.style.cursor = "";
        this.mapProjection?.setPullBarHovered?.(false);
        if (!wasActive) {
          // Started from parked top cassette on clue board
          if (!moved || lastDeploy >= SCREEN_LATCH_THRESHOLDS.openFromParked) {
            this.mapPeekHandler?.(false);
            this.pullScreenHandler?.(true);
            this.setMapProjection({
              active: true,
              peek: false,
            });
          } else if (lastDeploy >= SCREEN_LATCH_THRESHOLDS.retractToParked) {
            // Pulled partway down from top -> immediately latch & hover at chosen split-view height
            this.mapPeekHandler?.(true);
            this.pullScreenHandler?.(true);
            this.setMapProjection({
              active: true,
              peek: true,
              hoverDeploy: lastDeploy,
            });
          } else {
            this.mapPeekHandler?.(false);
            this.pullScreenHandler?.(false);
            this.setMapProjection({
              active: false,
              peek: false,
            });
          }
          return;
        }
        // Started while map screen was active (deployed or mid-hover)
        if (!moved) {
          if (wasHover) {
            this.mapPeekHandler?.(false);
            this.setMapProjection({
              active: true,
              peek: false,
            });
          } else {
            this.mapPeekHandler?.(false);
            this.pullScreenHandler?.(false);
            this.setMapProjection({
              active: false,
              peek: false,
            });
          }
          return;
        }
        if (lastDeploy < SCREEN_LATCH_THRESHOLDS.retractToParked) {
          // Pulled all the way back to top cassette -> cleanly park & return to full clue board
          this.mapPeekHandler?.(false);
          this.pullScreenHandler?.(false);
          this.setMapProjection({
            active: false,
            peek: false,
          });
        } else if (
          lastDeploy <
          (wasHover
            ? SCREEN_LATCH_THRESHOLDS.toDeploy
            : SCREEN_LATCH_THRESHOLDS.toHover)
        ) {
          // Stopped partway -> latch & hover right at user's chosen height, zero buttons
          this.mapPeekHandler?.(true);
          this.setMapProjection({
            active: true,
            peek: true,
            hoverDeploy: lastDeploy,
          });
        } else {
          // Pulled down -> full deploy
          this.mapPeekHandler?.(false);
          this.setMapProjection({
            active: true,
            peek: false,
          });
        }
        return;
      }
      if (!this.mapPointerActive) return;
      this.mapPointerActive = false;
      dispatch("pointerup", event, true);
    };
    const onWheel = (event) => {
      if (this.pullBarDragging) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!isProjectionInputActive()) return;
      const uv = this.projectClientToMapUv(event.clientX, event.clientY);
      const onScroll = Boolean(
        uv?.inside || this.isClientOnUnrolledScroll(event.clientX, event.clientY),
      );
      if (!onScroll) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (uv?.inside) {
        this.mapInputHandler({ type: "wheel", event, uv });
      }
    };
    const onDblClick = (event) => {
      if (!isProjectionInputActive()) return;
      const uv = this.projectClientToMapUv(event.clientX, event.clientY);
      if (!uv || !uv.inside) return;
      event.stopImmediatePropagation();
      this.mapInputHandler({ type: "dblclick", event, uv });
    };
    const onContextMenu = (event) => {
      if (!isProjectionInputActive()) return;
      const uv = this.projectClientToMapUv(event.clientX, event.clientY);
      if (!uv || !uv.inside) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      this.mapInputHandler({ type: "contextmenu", event, uv });
    };
    canvas.addEventListener("pointerdown", onPointerDown, true);
    canvas.addEventListener("pointermove", onCanvasPointerMove, true);
    canvas.addEventListener("wheel", onWheel, { passive: false, capture: true });
    canvas.addEventListener("dblclick", onDblClick, true);
    canvas.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    this.cleanups.push(() => {
      canvas.removeEventListener("pointerdown", onPointerDown, true);
      canvas.removeEventListener("pointermove", onCanvasPointerMove, true);
      canvas.removeEventListener("wheel", onWheel, true);
      canvas.removeEventListener("dblclick", onDblClick, true);
      canvas.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    });
  }
}
