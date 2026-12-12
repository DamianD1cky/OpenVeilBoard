import {
  computeCameraBasis,
  crossVec3,
  dotVec3,
  ensureCCW,
  mixHexColors,
  normalizeVec3,
  pointInRing2D,
  projectBoundsToScreen,
  projectWorldToScreen,
  shadeSurfaceColor,
  shortestAngleDeltaDeg,
  sortVolumesTopological,
  subVec3,
  sunDirectionFromAngles,
  unprojectScreenToPlane,
  type CameraBasis,
  type DioramaCameraState,
  type SortableVolume,
  type Vec3,
  type WorldBounds3D,
} from "./dioramaProjection.ts";
import type {
  DioramaBoat,
  DioramaBuilding,
  DioramaPoint2D,
  DioramaProp,
  DioramaSceneData,
  DioramaSeasonConfig,
  DioramaSeasonId,
  DioramaTerrainPatch,
  DioramaTree,
  DioramaWalkerRoute,
  MapItem,
  MapPing,
  MapScene,
  MapTool,
  PinItem,
  TokenItem,
} from "./types";

export interface DioramaEngineOptions {
  isGm: boolean;
  playerPreview: boolean;
  tool: MapTool;
  drawColor: string;
  selectedIds: string[];
  seasonId: DioramaSeasonId;
  playing: boolean;
  inkWobble: number;
  showGrid: boolean;
}

export interface DioramaTelemetry {
  zoomPercent: number;
  compassDeg: number;
  scaleBarPx: number;
  scaleBarMeters: number;
  yawDeg: number;
  pitchDeg: number;
}

export interface DioramaEngineCallbacks {
  onSelectIds: (ids: string[]) => void;
  onMoveItems: (updates: Array<{ id: string; x: number; y: number }>) => void;
  onAddPin: (x: number, y: number) => void;
  onPing: (x: number, y: number) => void;
  onActivatePin: (pin: PinItem) => void;
  onRulerReadout: (text: string | null) => void;
  onTelemetry: (telemetry: DioramaTelemetry) => void;
  onFrameRendered?: (canvas: HTMLCanvasElement) => void;
}

interface SortableDrawable extends SortableVolume {
  draw: (ctx: CanvasRenderingContext2D) => void;
}

interface ScreenHitTarget {
  item: MapItem;
  screenX: number;
  screenY: number;
  radius: number;
}

interface ParticleSeed {
  seedX: number;
  seedY: number;
  seedZ: number;
  drift: number;
  size: number;
}

const DEFAULT_CAMERA: DioramaCameraState = {
  yaw: 44,
  pitch: 36,
  zoom: 1.04,
  targetX: 0,
  targetY: 0,
  targetZ: 4,
};

function seededNoise(seed: number): number {
  const val = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return val - Math.floor(val);
}

function createParticleSeeds(count: number): ParticleSeed[] {
  const list: ParticleSeed[] = [];
  for (let idx = 0; idx < count; idx += 1) {
    list.push({
      seedX: seededNoise(idx * 1.13 + 0.4),
      seedY: seededNoise(idx * 2.37 + 1.2),
      seedZ: seededNoise(idx * 3.71 + 2.8),
      drift: seededNoise(idx * 5.19 + 4.1),
      size: 0.65 + seededNoise(idx * 7.03 + 0.9) * 0.9,
    });
  }
  return list;
}

export class DioramaCanvasEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: DioramaEngineCallbacks;
  private resizeObserver: ResizeObserver;

  private scene: MapScene | null = null;
  private pings: MapPing[] = [];
  private opts: DioramaEngineOptions = {
    isGm: true,
    playerPreview: false,
    tool: "select",
    drawColor: "#c85b3d",
    selectedIds: [],
    seasonId: "spring",
    playing: true,
    inkWobble: 0.35,
    showGrid: false,
  };

  private cssW = 800;
  private cssH = 600;
  private dpr = 1;

  private camera: DioramaCameraState = { ...DEFAULT_CAMERA };
  private goalCamera: DioramaCameraState = { ...DEFAULT_CAMERA };
  private baseZoom = 1.04;
  private currentBasis: CameraBasis | null = null;

  private hitTargets: ScreenHitTarget[] = [];
  private particleSeeds: ParticleSeed[] = createParticleSeeds(72);
  private paperPattern: CanvasPattern | null = null;
  private terrainCacheCanvas: HTMLCanvasElement | null = null;
  private terrainCacheCtx: CanvasRenderingContext2D | null = null;
  private staticWorldCacheCanvas: HTMLCanvasElement | null = null;
  private staticWorldCacheCtx: CanvasRenderingContext2D | null = null;
  private staticCacheKey = "";

  private rafId = 0;
  private lastFrameMs = 0;
  private simTime = 0;
  private lastTelemetryMs = 0;
  private paused = false;
  private disposed = false;
  private dirty = true;
  private externalInput = false;
  private projectedScreenPt: { x: number; y: number } | null = null;

  private drag:
    | null
    | {
        kind: "orbit";
        startX: number;
        startY: number;
        yaw0: number;
        pitch0: number;
      }
    | {
        kind: "pan";
        startX: number;
        startY: number;
        targetX0: number;
        targetY0: number;
      }
    | {
        kind: "move-item";
        itemId: string;
        planeZ: number;
        offsetWorldX: number;
        offsetWorldY: number;
        currentWorldX: number;
        currentWorldY: number;
        moved: boolean;
      }
    | {
        kind: "ruler";
        startWorld: { x: number; y: number; z: number };
        endWorld: { x: number; y: number; z: number };
      } = null;

  private lastPointerDownInfo: { id: string; time: number } | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: DioramaEngineCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Unable to initialize 2D context for diorama canvas.");
    }
    this.ctx = context;
    this.callbacks = callbacks;
    this.buildPaperPattern();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();

    this.attachEvents();
    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame(this.frameLoop);
  }

  public setScene(scene: MapScene) {
    const prevId = this.scene?.id;
    this.scene = scene;
    this.staticCacheKey = "";
    if (prevId !== scene.id && scene.diorama) {
      const preset = scene.diorama.cameras[0] ?? DEFAULT_CAMERA;
      this.camera = {
        yaw: preset.yaw,
        pitch: preset.pitch,
        zoom: preset.zoom,
        targetX: preset.targetX,
        targetY: preset.targetY,
        targetZ: preset.targetZ,
      };
      this.goalCamera = { ...this.camera };
      this.baseZoom = preset.zoom;
    }
    this.requestRender();
  }

  public setPings(pings: MapPing[]) {
    this.pings = pings;
    this.requestRender();
  }

  public setOptions(opts: Partial<DioramaEngineOptions>) {
    this.opts = { ...this.opts, ...opts };
    this.requestRender();
  }

  public applyCameraPreset(presetId: string) {
    const diorama = this.scene?.diorama;
    if (!diorama) return;
    const preset = diorama.cameras.find((cam) => cam.id === presetId);
    if (!preset) return;
    this.goalCamera = {
      yaw: preset.yaw,
      pitch: preset.pitch,
      zoom: preset.zoom,
      targetX: preset.targetX,
      targetY: preset.targetY,
      targetZ: preset.targetZ,
    };
    this.requestRender();
  }

  public resetCamera() {
    const firstPreset = this.scene?.diorama?.cameras[0];
    if (firstPreset) {
      this.applyCameraPreset(firstPreset.id);
    } else {
      this.goalCamera = { ...DEFAULT_CAMERA };
      this.requestRender();
    }
  }

  public rotateBy(deltaYawDeg: number) {
    this.goalCamera.yaw += deltaYawDeg;
    this.requestRender();
  }

  public zoomBy(factor: number) {
    this.goalCamera.zoom = Math.max(
      0.55,
      Math.min(3.4, this.goalCamera.zoom * factor),
    );
    this.requestRender();
  }

  public setExternalInput(enabled: boolean) {
    this.externalInput = enabled;
    if (!enabled) {
      this.projectedScreenPt = null;
    }
  }

  public screenToMapFromUv(u: number, v: number): { x: number; y: number } | null {
    const scene = this.scene;
    const diorama = scene?.diorama;
    const basis = this.currentBasis;
    if (!scene || !diorama || !basis) return null;
    const groundWorld = unprojectScreenToPlane(
      basis,
      u * this.cssW,
      v * this.cssH,
      1.8,
    );
    return this.worldToItemCoords(groundWorld.x, groundWorld.y, scene, diorama);
  }

  public handleProjectedInput(
    type:
      | "pointerdown"
      | "pointermove"
      | "pointerup"
      | "pointercancel"
      | "wheel"
      | "dblclick"
      | "contextmenu",
    event: Event,
    uv: { u: number; v: number },
  ) {
    if (this.disposed || this.paused) return;
    this.projectedScreenPt = {
      x: uv.u * this.cssW,
      y: uv.v * this.cssH,
    };
    try {
      if (type === "pointerdown") {
        this.onPointerDown(event as PointerEvent);
      } else if (type === "pointermove") {
        this.onPointerMove(event as PointerEvent);
      } else if (type === "pointerup" || type === "pointercancel") {
        this.onPointerUp(event as PointerEvent);
      } else if (type === "wheel") {
        this.onWheel(event as WheelEvent);
      } else if (type === "dblclick") {
        this.onDoubleClick(event as MouseEvent);
      } else if (type === "contextmenu") {
        this.onContextMenu(event as MouseEvent);
      }
    } finally {
      this.projectedScreenPt = null;
    }
  }

  public requestRender() {
    this.dirty = true;
    if (this.disposed || this.paused || this.rafId) return;
    this.lastFrameMs = performance.now();
    this.rafId = window.requestAnimationFrame(this.frameLoop);
  }

  public getViewportCenterItemCoords(): { x: number; y: number } {
    const scene = this.scene;
    const diorama = scene?.diorama;
    if (!scene || !diorama) {
      return { x: 1000, y: 1000 };
    }
    return this.worldToItemCoords(
      this.camera.targetX,
      this.camera.targetY,
      scene,
      diorama,
    );
  }

  public dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.detachEvents();
    this.terrainCacheCanvas = null;
    this.terrainCacheCtx = null;
    this.staticWorldCacheCanvas = null;
    this.staticWorldCacheCtx = null;
  }

  private buildPaperPattern() {
    const tile = document.createElement("canvas");
    tile.width = 96;
    tile.height = 96;
    const tileCtx = tile.getContext("2d");
    if (!tileCtx) return;
    const img = tileCtx.createImageData(tile.width, tile.height);
    for (let idx = 0; idx < tile.width * tile.height; idx += 1) {
      const grain = seededNoise(idx * 0.73 + 11.3) - 0.5;
      const offset = idx * 4;
      const warm = grain >= 0;
      img.data[offset] = warm ? 255 : 92;
      img.data[offset + 1] = warm ? 245 : 82;
      img.data[offset + 2] = warm ? 222 : 70;
      img.data[offset + 3] = Math.round(Math.abs(grain) * 24);
    }
    tileCtx.putImageData(img, 0, 0);
    this.paperPattern = this.ctx.createPattern(tile, "repeat");
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    this.cssW = Math.max(1, rect.width);
    this.cssH = Math.max(1, rect.height);
    const maxDimDpr = 2048 / Math.max(1, this.cssW, this.cssH);
    this.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, maxDimDpr));
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.staticCacheKey = "";
    this.requestRender();
  }

  public setPaused(paused: boolean) {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.drag = null;
      this.projectedScreenPt = null;
      this.callbacks.onRulerReadout(null);
      if (this.rafId) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      return;
    }
    this.lastFrameMs = performance.now();
    this.resize();
    this.dirty = true;
    this.renderFrame(this.lastFrameMs);
    this.dirty = false;
    if (
      !this.rafId &&
      (this.opts.playing || this.pings.length > 0 || this.drag !== null)
    ) {
      this.rafId = window.requestAnimationFrame(this.frameLoop);
    }
  }

  private itemToWorldCoords(
    itemX: number,
    itemY: number,
    scene: MapScene,
    diorama: DioramaSceneData,
  ): { x: number; y: number } {
    const half = diorama.plotSize * 0.5;
    return {
      x: (itemX / Math.max(1, scene.width)) * diorama.plotSize - half,
      y: (itemY / Math.max(1, scene.height)) * diorama.plotSize - half,
    };
  }

  private worldToItemCoords(
    worldX: number,
    worldY: number,
    scene: MapScene,
    diorama: DioramaSceneData,
  ): { x: number; y: number } {
    const half = diorama.plotSize * 0.5;
    const clampedX = Math.max(-half + 3, Math.min(half - 3, worldX));
    const clampedY = Math.max(-half + 3, Math.min(half - 3, worldY));
    return {
      x: Math.round(((clampedX + half) / diorama.plotSize) * scene.width),
      y: Math.round(((clampedY + half) / diorama.plotSize) * scene.height),
    };
  }

  private sampleElevation(
    worldX: number,
    worldY: number,
    diorama: DioramaSceneData,
  ): number {
    let elevation = 0;
    for (const patch of diorama.terrains) {
      if (patch.elevation >= elevation && pointInRing2D(worldX, worldY, patch.ring)) {
        elevation = patch.elevation;
      }
    }
    return elevation;
  }

  private activeSeason(diorama: DioramaSceneData): DioramaSeasonConfig {
    return (
      diorama.seasons.find((season) => season.id === this.opts.seasonId) ??
      diorama.seasons[0]
    );
  }

  private frameLoop = (nowMs: number) => {
    if (this.disposed || this.paused) {
      this.rafId = 0;
      return;
    }
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.opts.playing) {
      this.simTime += dtSec;
    }

    const ease = 1 - Math.exp(-dtSec * 9.5);
    const yawDelta = shortestAngleDeltaDeg(this.camera.yaw, this.goalCamera.yaw);
    const pitchDelta = this.goalCamera.pitch - this.camera.pitch;
    const zoomDelta = this.goalCamera.zoom - this.camera.zoom;
    const txDelta = this.goalCamera.targetX - this.camera.targetX;
    const tyDelta = this.goalCamera.targetY - this.camera.targetY;
    const tzDelta = this.goalCamera.targetZ - this.camera.targetZ;
    const camMoving =
      Math.abs(yawDelta) >= 0.02 ||
      Math.abs(pitchDelta) >= 0.02 ||
      Math.abs(zoomDelta) >= 0.0008 ||
      Math.abs(txDelta) >= 0.015 ||
      Math.abs(tyDelta) >= 0.015 ||
      Math.abs(tzDelta) >= 0.015;

    if (camMoving) {
      this.camera.yaw =
        Math.abs(yawDelta) < 0.02
          ? this.goalCamera.yaw
          : this.camera.yaw + yawDelta * ease;
      this.camera.pitch += pitchDelta * ease;
      this.camera.zoom += zoomDelta * ease;
      this.camera.targetX += txDelta * ease;
      this.camera.targetY += tyDelta * ease;
      this.camera.targetZ += tzDelta * ease;
    } else {
      this.camera.yaw = this.goalCamera.yaw;
      this.camera.pitch = this.goalCamera.pitch;
      this.camera.zoom = this.goalCamera.zoom;
      this.camera.targetX = this.goalCamera.targetX;
      this.camera.targetY = this.goalCamera.targetY;
      this.camera.targetZ = this.goalCamera.targetZ;
    }

    const hasDynamicWork =
      this.opts.playing ||
      camMoving ||
      this.pings.length > 0 ||
      this.drag !== null;
    if (this.dirty || hasDynamicWork) {
      this.renderFrame(nowMs);
      this.dirty = false;
    }

    if (this.dirty || hasDynamicWork) {
      this.rafId = window.requestAnimationFrame(this.frameLoop);
    } else {
      this.rafId = 0;
    }
  };

  private renderFrame(nowMs: number) {
    const scene = this.scene;
    const diorama = scene?.diorama;
    const ctx = this.ctx;
    if (!scene || !diorama) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.cssW, this.cssH);
      return;
    }

    const season = this.activeSeason(diorama);
    const basis = computeCameraBasis(
      this.camera,
      this.cssW,
      this.cssH,
      diorama.plotSize,
    );
    this.currentBasis = basis;

    const sunDir = sunDirectionFromAngles(
      season.sunAzimuthDeg,
      season.sunElevationDeg,
    );
    const inkColor = season.inkColor;
    const half = diorama.plotSize * 0.5;

    this.ensureStaticCaches(scene, diorama, basis, season, sunDir, inkColor);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.terrainCacheCanvas) {
      ctx.drawImage(this.terrainCacheCanvas, 0, 0);
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawDynamicWaterPass(ctx, basis, diorama, season);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.staticWorldCacheCanvas) {
      ctx.drawImage(this.staticWorldCacheCanvas, 0, 0);
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawDynamicLightingAndWalkers(ctx, basis, diorama, season, inkColor);
    this.drawAtmosphericParticles(ctx, basis, half, season);
    this.drawMapItems(ctx, basis, scene, diorama, season);
    this.drawPings(ctx, basis, scene, diorama, nowMs);
    this.drawRulerOverlay(ctx, basis, season);

    if (nowMs - this.lastTelemetryMs > 90) {
      this.lastTelemetryMs = nowMs;
      const northRad = (diorama.northAngleDeg * Math.PI) / 180;
      const northVecX = Math.cos(northRad);
      const northVecY = Math.sin(northRad);
      const origin = projectWorldToScreen(basis, 0, 0, 0);
      const northTip = projectWorldToScreen(
        basis,
        northVecX * 10,
        northVecY * 10,
        0,
      );
      const compassDeg =
        (Math.atan2(northTip.y - origin.y, northTip.x - origin.x) * 180) /
          Math.PI +
        90;
      const targetMeters =
        this.camera.zoom > 1.8 ? 10 : this.camera.zoom > 1.1 ? 20 : 40;
      const scaleBarPx = Math.max(28, Math.round(targetMeters * basis.scale));

      this.callbacks.onTelemetry({
        zoomPercent: Math.round((this.camera.zoom / this.baseZoom) * 100),
        compassDeg,
        scaleBarPx,
        scaleBarMeters: targetMeters,
        yawDeg: Math.round(((this.camera.yaw % 360) + 360) % 360),
        pitchDeg: Math.round(this.camera.pitch),
      });
    }
    this.callbacks.onFrameRendered?.(this.canvas);
  }

  private ensureStaticCaches(
    scene: MapScene,
    diorama: DioramaSceneData,
    basis: CameraBasis,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const pixelW = Math.max(1, Math.round(this.cssW * this.dpr));
    const pixelH = Math.max(1, Math.round(this.cssH * this.dpr));
    const cacheKey = [
      scene.id,
      season.id,
      pixelW,
      pixelH,
      this.dpr.toFixed(2),
      this.opts.showGrid ? "g1" : "g0",
      this.opts.inkWobble.toFixed(2),
      this.camera.yaw.toFixed(2),
      this.camera.pitch.toFixed(2),
      this.camera.zoom.toFixed(3),
      this.camera.targetX.toFixed(2),
      this.camera.targetY.toFixed(2),
      this.camera.targetZ.toFixed(2),
    ].join("|");

    if (
      this.staticCacheKey === cacheKey &&
      this.terrainCacheCanvas &&
      this.staticWorldCacheCanvas
    ) {
      return;
    }

    if (!this.terrainCacheCanvas) {
      this.terrainCacheCanvas = document.createElement("canvas");
      this.terrainCacheCtx = this.terrainCacheCanvas.getContext("2d");
    }
    if (!this.staticWorldCacheCanvas) {
      this.staticWorldCacheCanvas = document.createElement("canvas");
      this.staticWorldCacheCtx = this.staticWorldCacheCanvas.getContext("2d");
    }

    if (
      !this.terrainCacheCanvas ||
      !this.terrainCacheCtx ||
      !this.staticWorldCacheCanvas ||
      !this.staticWorldCacheCtx
    ) {
      return;
    }

    if (
      this.terrainCacheCanvas.width !== pixelW ||
      this.terrainCacheCanvas.height !== pixelH
    ) {
      this.terrainCacheCanvas.width = pixelW;
      this.terrainCacheCanvas.height = pixelH;
      this.staticWorldCacheCanvas.width = pixelW;
      this.staticWorldCacheCanvas.height = pixelH;
    }

    const half = diorama.plotSize * 0.5;
    const terrainCtx = this.terrainCacheCtx;
    terrainCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    terrainCtx.clearRect(0, 0, this.cssW, this.cssH);
    this.drawPaperBackdrop(terrainCtx, season);
    this.drawSlabShadow(terrainCtx, basis, half, diorama.slabDepth, season);
    this.drawBaseSlab(terrainCtx, basis, half, diorama, season, sunDir, inkColor);
    this.drawTerrainPatches(terrainCtx, basis, diorama, season, sunDir, inkColor);
    if (this.opts.showGrid) {
      this.drawSurveyGrid(terrainCtx, basis, half, season);
    }

    const worldCtx = this.staticWorldCacheCtx;
    worldCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    worldCtx.clearRect(0, 0, this.cssW, this.cssH);

    const drawables: SortableDrawable[] = [];

    for (const building of diorama.buildings) {
      const bounds = this.buildingWorldBounds(building);
      const depth = this.buildingSortDepth(building, basis);
      drawables.push({
        depth,
        bounds,
        screen: projectBoundsToScreen(basis, bounds),
        draw: (targetCtx) =>
          this.drawBuilding(targetCtx, basis, building, season, sunDir, inkColor),
      });
    }

    for (const prop of diorama.props) {
      const bounds = this.propWorldBounds(prop);
      const proj = projectWorldToScreen(
        basis,
        prop.x,
        prop.y,
        prop.baseZ + (prop.height ?? 1.8) * 0.35,
      );
      drawables.push({
        depth: proj.depth,
        bounds,
        screen: projectBoundsToScreen(basis, bounds),
        draw: (targetCtx) =>
          this.drawProp(targetCtx, basis, prop, season, sunDir, inkColor),
      });
    }

    for (const boat of diorama.boats) {
      const bounds = this.boatWorldBounds(boat);
      const proj = projectWorldToScreen(basis, boat.x, boat.y, 0.5);
      drawables.push({
        depth: proj.depth,
        bounds,
        screen: projectBoundsToScreen(basis, bounds),
        draw: (targetCtx) =>
          this.drawBoat(targetCtx, basis, boat, season, sunDir, inkColor),
      });
    }

    for (const tree of diorama.trees) {
      const bounds = this.treeWorldBounds(tree);
      const proj = projectWorldToScreen(
        basis,
        tree.x,
        tree.y,
        tree.baseZ + tree.height * 0.3,
      );
      drawables.push({
        depth: proj.depth,
        bounds,
        screen: projectBoundsToScreen(basis, bounds),
        draw: (targetCtx) =>
          this.drawTree(targetCtx, basis, tree, season, sunDir, inkColor),
      });
    }

    const sorted = sortVolumesTopological(drawables, basis);
    for (const entry of sorted) {
      entry.draw(worldCtx);
    }

    this.staticCacheKey = cacheKey;
  }

  private buildingWorldBounds(building: DioramaBuilding): WorldBounds3D {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of building.ring) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const roofExtra =
      building.roofStyle === "flat"
        ? 1.0
        : building.roofStyle === "tower" || building.roofStyle === "dome"
          ? (building.spireHeight ?? 6.5)
          : (building.roofPitch ?? 4.2);
    return {
      minX,
      maxX,
      minY,
      maxY,
      minZ: building.baseZ,
      maxZ: building.baseZ + building.height + roofExtra,
    };
  }

  private treeWorldBounds(tree: DioramaTree): WorldBounds3D {
    const rad = tree.radius * 0.78;
    return {
      minX: tree.x - rad,
      maxX: tree.x + rad,
      minY: tree.y - rad,
      maxY: tree.y + rad,
      minZ: tree.baseZ,
      maxZ: tree.baseZ + tree.height,
    };
  }

  private boatWorldBounds(boat: DioramaBoat): WorldBounds3D {
    const rad = (boat.angleDeg * Math.PI) / 180;
    const cosA = Math.abs(Math.cos(rad));
    const sinA = Math.abs(Math.sin(rad));
    const halfX = boat.length * 0.5 * cosA + boat.width * 0.5 * sinA;
    const halfY = boat.length * 0.5 * sinA + boat.width * 0.5 * cosA;
    return {
      minX: boat.x - halfX,
      maxX: boat.x + halfX,
      minY: boat.y - halfY,
      maxY: boat.y + halfY,
      minZ: 0.05,
      maxZ: boat.kind === "sailboat" ? 9.5 : 2.6,
    };
  }

  private propWorldBounds(prop: DioramaProp): WorldBounds3D {
    const width = prop.width ?? 3.6;
    const length = prop.length ?? width;
    const rad = ((prop.angleDeg ?? 0) * Math.PI) / 180;
    const cosA = Math.abs(Math.cos(rad));
    const sinA = Math.abs(Math.sin(rad));
    const halfX = Math.max(1.2, length * 0.5 * cosA + width * 0.5 * sinA);
    const halfY = Math.max(1.2, length * 0.5 * sinA + width * 0.5 * cosA);
    const height =
      prop.height ??
      (prop.kind === "lamp"
        ? 6.4
        : prop.kind === "umbrella"
          ? 3.6
          : prop.kind === "bridge"
            ? 2.6
            : prop.kind === "stairs"
              ? 5.2
              : 2.2);
    return {
      minX: prop.x - halfX,
      maxX: prop.x + halfX,
      minY: prop.y - halfY,
      maxY: prop.y + halfY,
      minZ: prop.baseZ,
      maxZ: prop.baseZ + height,
    };
  }

  private drawDynamicWaterPass(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    diorama: DioramaSceneData,
    season: DioramaSeasonConfig,
  ) {
    for (const patch of diorama.terrains) {
      if (patch.kind !== "water" && patch.kind !== "canal") continue;
      const ring = ensureCCW(patch.ring);
      this.drawWaterRipples(ctx, basis, ring, patch.elevation, season, diorama);
    }
  }

  private drawDynamicLightingAndWalkers(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    diorama: DioramaSceneData,
    season: DioramaSeasonConfig,
    inkColor: string,
  ) {
    const walkersWithDepth = diorama.walkers
      .map((walker) => {
        const state = this.sampleWalkerState(walker, this.simTime);
        const proj = projectWorldToScreen(basis, state.x, state.y, state.z);
        return { walker, state, depth: proj.depth };
      })
      .sort((first, second) => first.depth - second.depth);

    for (const entry of walkersWithDepth) {
      this.drawWalker(ctx, basis, entry.walker, entry.state, season, inkColor);
    }

    if (season.nightMode) {
      for (const prop of diorama.props) {
        if (prop.kind !== "lamp") continue;
        const height = prop.height ?? 6.2;
        const top = projectWorldToScreen(
          basis,
          prop.x,
          prop.y,
          prop.baseZ + height,
        );
        const pulse = 0.94 + Math.sin(this.simTime * 2.4 + prop.x * 0.3) * 0.06;
        const glowRadius = 13.5 * basis.scale * pulse;
        ctx.save();
        const glow = ctx.createRadialGradient(
          top.x,
          top.y,
          1,
          top.x,
          top.y,
          glowRadius,
        );
        glow.addColorStop(0, "rgba(255, 236, 168, 0.72)");
        glow.addColorStop(0.35, "rgba(255, 198, 96, 0.24)");
        glow.addColorStop(1, "rgba(255, 180, 72, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(top.x, top.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    for (const building of diorama.buildings) {
      if (!building.beacon) continue;
      let centerX = 0;
      let centerY = 0;
      for (const pt of building.ring) {
        centerX += pt.x;
        centerY += pt.y;
      }
      centerX /= Math.max(1, building.ring.length);
      centerY /= Math.max(1, building.ring.length);
      const zTop = building.baseZ + building.height;
      const lantern = projectWorldToScreen(basis, centerX, centerY, zTop + 1.4);
      const beamAngle = this.simTime * 0.78;
      const beamLen = (season.nightMode ? 62 : 24) * basis.scale;
      ctx.save();
      const glowR = (season.nightMode ? 28 : 11) * basis.scale;
      const glow = ctx.createRadialGradient(
        lantern.x,
        lantern.y,
        1,
        lantern.x,
        lantern.y,
        glowR,
      );
      glow.addColorStop(0, "rgba(255, 245, 188, 0.94)");
      glow.addColorStop(0.4, "rgba(255, 224, 132, 0.35)");
      glow.addColorStop(1, "rgba(255, 214, 110, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lantern.x, lantern.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      if (season.nightMode) {
        const grad = ctx.createRadialGradient(
          lantern.x,
          lantern.y,
          2,
          lantern.x,
          lantern.y,
          beamLen,
        );
        grad.addColorStop(0, "rgba(255, 238, 166, 0.34)");
        grad.addColorStop(0.65, "rgba(255, 226, 132, 0.11)");
        grad.addColorStop(1, "rgba(255, 216, 112, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(lantern.x, lantern.y);
        ctx.arc(lantern.x, lantern.y, beamLen, beamAngle - 0.16, beamAngle + 0.16);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPaperBackdrop(
    ctx: CanvasRenderingContext2D,
    season: DioramaSeasonConfig,
  ) {
    ctx.fillStyle = season.paperTint;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    const spacing = 22;
    ctx.fillStyle = season.nightMode
      ? "rgba(210, 224, 245, 0.08)"
      : "rgba(96, 104, 92, 0.16)";
    for (let gridY = spacing; gridY < this.cssH; gridY += spacing) {
      for (let gridX = spacing; gridX < this.cssW; gridX += spacing) {
        ctx.fillRect(gridX, gridY, 1.2, 1.2);
      }
    }

    if (this.paperPattern) {
      ctx.save();
      ctx.globalAlpha = season.nightMode ? 0.3 : 0.72;
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
      ctx.restore();
    }

    const radial = ctx.createRadialGradient(
      this.cssW * 0.5,
      this.cssH * 0.5,
      Math.min(this.cssW, this.cssH) * 0.25,
      this.cssW * 0.5,
      this.cssH * 0.5,
      Math.max(this.cssW, this.cssH) * 0.75,
    );
    radial.addColorStop(0, "rgba(255, 252, 242, 0)");
    radial.addColorStop(
      1,
      season.nightMode ? "rgba(8, 12, 20, 0.45)" : "rgba(128, 114, 88, 0.14)",
    );
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, this.cssW, this.cssH);
  }

  private drawSlabShadow(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    half: number,
    slabDepth: number,
    season: DioramaSeasonConfig,
  ) {
    const corners: DioramaPoint2D[] = [
      { x: -half, y: -half },
      { x: half, y: -half },
      { x: half, y: half },
      { x: -half, y: half },
    ];
    for (let layer = 5; layer >= 1; layer -= 1) {
      const expand = 1 + layer * 0.015;
      const dropZ = -slabDepth - 1.2 - layer * 0.65;
      const projected = corners.map((pt) =>
        projectWorldToScreen(basis, pt.x * expand, pt.y * expand, dropZ),
      );
      ctx.beginPath();
      projected.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = season.nightMode
        ? "rgba(4, 7, 14, 0.12)"
        : "rgba(74, 65, 58, 0.045)";
      ctx.fill();
    }
  }

  private drawBaseSlab(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    half: number,
    diorama: DioramaSceneData,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const ring = ensureCCW([
      { x: -half, y: -half },
      { x: half, y: -half },
      { x: half, y: half },
      { x: -half, y: half },
    ]);

    this.drawExtrudedSides(
      ctx,
      basis,
      ring,
      -diorama.slabDepth,
      0,
      diorama.palette.slabSide,
      sunDir,
      season,
      inkColor,
      1.1,
      "strata",
    );

    const topColor = shadeSurfaceColor(
      diorama.palette.slabTop,
      { x: 0, y: 0, z: 1 },
      sunDir,
      season.ambientTint,
      season.ambientStrength,
    );
    this.fillWorldPolygon(ctx, basis, ring, 0, topColor, inkColor, 1.15);
  }

  private drawTerrainPatches(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    diorama: DioramaSceneData,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const ordered = [...diorama.terrains].sort(
      (first, second) => first.elevation - second.elevation,
    );

    for (const patch of ordered) {
      const ring = ensureCCW(patch.ring);
      const baseColor = this.terrainColor(patch, diorama, season);
      const sideBase =
        patch.kind === "hill" || patch.kind === "grass"
          ? mixHexColors(diorama.palette.slabSide, "#8f8572", 0.35)
          : mixHexColors(baseColor, "#857b6c", 0.28);

      if (patch.thickness && patch.thickness > 0.1) {
        if (patch.kind === "quay") {
          this.drawQuayWaterShadow(ctx, basis, ring, patch.elevation, sunDir, season);
        }
        this.drawExtrudedSides(
          ctx,
          basis,
          ring,
          patch.elevation - patch.thickness,
          patch.elevation,
          sideBase,
          sunDir,
          season,
          inkColor,
          0.85,
          patch.kind === "quay"
            ? "quay"
            : patch.kind === "hill" || patch.kind === "grass"
              ? "stonewall"
              : "plain",
        );
      }

      let topColor = shadeSurfaceColor(
        baseColor,
        { x: 0, y: 0, z: 1 },
        sunDir,
        season.ambientTint,
        season.ambientStrength,
      );
      if (
        season.snowCover &&
        (patch.kind === "grass" || patch.kind === "hill" || patch.kind === "plaza")
      ) {
        topColor = mixHexColors(topColor, "#f4f6f4", season.snowCover * 0.62);
      }

      if (patch.kind === "water" || patch.kind === "canal") {
        this.drawWaterBaseSurface(
          ctx,
          basis,
          ring,
          patch.elevation,
          topColor,
          diorama,
          season,
        );
      } else if (patch.kind === "plaza") {
        this.fillWorldPolygon(ctx, basis, ring, patch.elevation, topColor, inkColor, 0.9);
        this.drawPlazaPaving(ctx, basis, ring, patch.elevation, inkColor, season);
      } else if (patch.kind === "road" || patch.kind === "quay") {
        this.fillWorldPolygon(ctx, basis, ring, patch.elevation, topColor, inkColor, 0.9);
        this.drawQuayAndRoadTexture(
          ctx,
          basis,
          ring,
          patch.elevation,
          patch.kind,
          inkColor,
          season,
        );
      } else if (patch.kind === "sand") {
        this.fillWorldPolygon(ctx, basis, ring, patch.elevation, topColor, inkColor, 0.75);
        this.drawShorelineFoam(ctx, basis, ring, patch.elevation, season);
      } else if (patch.kind === "grass" || patch.kind === "hill") {
        this.fillWorldPolygon(ctx, basis, ring, patch.elevation, topColor, inkColor, 0.88);
        this.drawMeadowTexture(ctx, basis, ring, patch.elevation, topColor, season);
      } else {
        this.fillWorldPolygon(ctx, basis, ring, patch.elevation, topColor, inkColor, 0.9);
      }
    }
  }

  private drawWaterBaseSurface(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    topColor: string,
    diorama: DioramaSceneData,
    season: DioramaSeasonConfig,
  ) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of ring) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const pStart = projectWorldToScreen(basis, minX, minY, elevation);
    const pEnd = projectWorldToScreen(basis, maxX, maxY, elevation);

    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, elevation);
    const grad = ctx.createLinearGradient(pStart.x, pStart.y, pEnd.x, pEnd.y);
    const shallowTint = mixHexColors(
      topColor,
      season.nightMode ? "#46708a" : "#b8e4df",
      0.32,
    );
    const deepTint = mixHexColors(
      topColor,
      season.nightMode ? "#122030" : "#2f6e82",
      0.34,
    );
    grad.addColorStop(0, shallowTint);
    grad.addColorStop(0.55, topColor);
    grad.addColorStop(1, deepTint);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.clip();

    for (const bld of diorama.buildings) {
      if (bld.baseZ > 3.2) continue;
      let cx = 0;
      let cy = 0;
      for (const pt of bld.ring) {
        cx += pt.x;
        cy += pt.y;
      }
      cx /= bld.ring.length;
      cy /= bld.ring.length;
      const reflPt = projectWorldToScreen(basis, cx + 10, cy + 12, elevation + 0.02);
      const reflRadX = Math.max(8, 12 * basis.scale);
      const reflRadY = Math.max(6, 7.5 * basis.scale);
      ctx.fillStyle =
        season.nightMode && bld.windowGlow
          ? "rgba(255, 206, 118, 0.14)"
          : bld.wallColor;
      ctx.globalAlpha = season.nightMode ? (bld.windowGlow ? 0.22 : 0.08) : 0.14;
      ctx.beginPath();
      ctx.ellipse(reflPt.x, reflPt.y, reflRadX, reflRadY, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.restore();

    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, elevation);
    ctx.strokeStyle = season.nightMode
      ? "rgba(18, 26, 38, 0.45)"
      : "rgba(38, 52, 58, 0.35)";
    ctx.lineWidth = 0.65;
    ctx.stroke();
    ctx.restore();
  }

  private drawQuayWaterShadow(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    sunDir: Vec3,
    season: DioramaSeasonConfig,
  ) {
    const shiftX = -sunDir.x * elevation * 1.45;
    const shiftY = -sunDir.y * elevation * 1.45;
    const shadowRing = ring.map((pt) => ({
      x: pt.x + shiftX,
      y: pt.y + shiftY,
    }));
    this.fillWorldPolygon(
      ctx,
      basis,
      shadowRing,
      0.04,
      season.nightMode ? "rgba(6, 12, 22, 0.36)" : "rgba(26, 52, 66, 0.22)",
      null,
      0,
    );
    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, 0.08);
    ctx.strokeStyle = season.nightMode
      ? "rgba(162, 198, 224, 0.18)"
      : "rgba(248, 250, 242, 0.52)";
    ctx.lineWidth = Math.max(1.2, 0.55 * basis.scale);
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.restore();
  }

  private drawShorelineFoam(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    season: DioramaSeasonConfig,
  ) {
    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, elevation + 0.03);
    ctx.strokeStyle = season.nightMode
      ? "rgba(182, 212, 228, 0.28)"
      : "rgba(255, 252, 244, 0.78)";
    ctx.lineWidth = Math.max(1.5, 0.72 * basis.scale);
    ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawQuayAndRoadTexture(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    kind: "quay" | "road",
    inkColor: string,
    season: DioramaSeasonConfig,
  ) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of ring) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, elevation);
    ctx.clip();
    const step = kind === "quay" ? 5.5 : 4.8;
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = season.nightMode ? 0.14 : 0.11;
    ctx.lineWidth = 0.6;
    for (let wy = Math.floor(minY / step) * step; wy <= maxY; wy += step) {
      const start = projectWorldToScreen(basis, minX, wy, elevation + 0.02);
      const end = projectWorldToScreen(basis, maxX, wy, elevation + 0.02);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }
    const rowCount = Math.ceil((maxY - minY) / step);
    for (let row = 0; row < rowCount; row += 1) {
      const wy0 = minY + row * step;
      const wy1 = wy0 + step;
      const offset = (row % 2) * (step * 0.5);
      for (let wx = minX + offset; wx <= maxX; wx += step * 1.45) {
        const a = projectWorldToScreen(basis, wx, wy0, elevation + 0.02);
        const b = projectWorldToScreen(basis, wx, wy1, elevation + 0.02);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawMeadowTexture(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    topColor: string,
    season: DioramaSeasonConfig,
  ) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of ring) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, elevation);
    ctx.clip();
    const darkTuft = mixHexColors(topColor, "#2d4024", 0.34);
    const lightTuft = mixHexColors(topColor, "#f2ebd0", 0.28);
    const step = 9;
    for (let wy = minY + 3; wy < maxY - 2; wy += step) {
      for (let wx = minX + 3; wx < maxX - 2; wx += step) {
        const n1 = seededNoise(wx * 0.71 + wy * 1.37 + elevation);
        if (n1 < 0.35) continue;
        const jx = wx + (seededNoise(wx + wy * 2.1) - 0.5) * 5;
        const jy = wy + (seededNoise(wx * 1.9 - wy) - 0.5) * 5;
        const pt = projectWorldToScreen(basis, jx, jy, elevation + 0.03);
        const len = Math.max(1.8, (0.7 + n1 * 0.8) * basis.scale);
        ctx.strokeStyle = n1 > 0.72 ? lightTuft : darkTuft;
        ctx.globalAlpha = season.nightMode ? 0.25 : 0.34;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(pt.x - len * 0.5, pt.y + 0.5);
        ctx.lineTo(pt.x - len * 0.2, pt.y - len * 0.65);
        ctx.moveTo(pt.x + len * 0.1, pt.y + 0.6);
        ctx.lineTo(pt.x + len * 0.5, pt.y - len * 0.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private terrainColor(
    patch: DioramaTerrainPatch,
    diorama: DioramaSceneData,
    season: DioramaSeasonConfig,
  ): string {
    if (patch.color) return patch.color;
    switch (patch.kind) {
      case "water":
      case "canal":
        return season.waterColor;
      case "grass":
        return season.grassColor;
      case "hill":
        return mixHexColors(season.grassColor, "#6c8754", 0.25);
      case "sand":
        return diorama.palette.sand;
      case "quay":
        return diorama.palette.quay;
      case "plaza":
        return diorama.palette.plaza;
      case "road":
        return diorama.palette.road;
      default:
        return diorama.palette.slabTop;
    }
  }

  private drawWaterRipples(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    season: DioramaSeasonConfig,
    diorama: DioramaSceneData,
  ) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of ring) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y);
      maxY = Math.max(maxY, pt.y);
    }

    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, elevation);
    ctx.clip();

    ctx.strokeStyle = season.nightMode
      ? "rgba(182, 214, 236, 0.24)"
      : "rgba(255, 251, 238, 0.52)";
    ctx.lineWidth = Math.max(0.75, 0.22 * basis.scale);
    ctx.lineCap = "round";

    const stepX = 14;
    const stepY = 12;
    for (let wy = minY + 5; wy < maxY - 3; wy += stepY) {
      for (let wx = minX + 5; wx < maxX - 3; wx += stepX) {
        const n = seededNoise(wx * 0.37 + wy * 0.89);
        if (n < 0.22) continue;
        const phase = wx * 0.11 + wy * 0.17 + this.simTime * 1.35;
        const driftX = Math.sin(phase) * 2.1;
        const span = 2.4 + n * 2.2;
        const start = projectWorldToScreen(
          basis,
          wx + driftX - span,
          wy,
          elevation + 0.05,
        );
        const mid = projectWorldToScreen(
          basis,
          wx + driftX,
          wy + 0.8,
          elevation + 0.05,
        );
        const end = projectWorldToScreen(
          basis,
          wx + driftX + span,
          wy,
          elevation + 0.05,
        );
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.quadraticCurveTo(mid.x, mid.y - 1.2, end.x, end.y);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = season.nightMode
      ? "rgba(196, 224, 240, 0.2)"
      : "rgba(255, 252, 244, 0.48)";
    ctx.lineWidth = Math.max(0.7, 0.2 * basis.scale);
    for (const boat of diorama.boats) {
      const pulse = 1 + Math.sin(this.simTime * 1.8 + boat.phase) * 0.09;
      const center = projectWorldToScreen(basis, boat.x, boat.y, elevation + 0.06);
      const rx = boat.length * 0.58 * basis.scale * pulse;
      const ry = boat.width * 0.62 * basis.scale * pulse;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y + 1, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPlazaPaving(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    inkColor: string,
    season: DioramaSeasonConfig,
  ) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of ring) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    ctx.save();
    this.traceWorldPolygon(ctx, basis, ring, elevation);
    ctx.clip();
    const tileW = 4.6;
    const tileH = 3.2;
    let rowIdx = 0;
    for (let wy = minY; wy < maxY; wy += tileH) {
      const stagger = (rowIdx % 2) * (tileW * 0.5);
      for (let wx = minX - stagger; wx < maxX; wx += tileW) {
        const tone = seededNoise(wx * 1.13 + wy * 2.41);
        if (tone > 0.68 || tone < 0.22) {
          const tint =
            tone > 0.68
              ? season.nightMode
                ? "rgba(255, 240, 210, 0.05)"
                : "rgba(255, 250, 236, 0.24)"
              : season.nightMode
                ? "rgba(8, 12, 22, 0.12)"
                : "rgba(116, 102, 84, 0.11)";
          const p0 = projectWorldToScreen(basis, wx, wy, elevation + 0.02);
          const p1 = projectWorldToScreen(basis, wx + tileW, wy, elevation + 0.02);
          const p2 = projectWorldToScreen(basis, wx + tileW, wy + tileH, elevation + 0.02);
          const p3 = projectWorldToScreen(basis, wx, wy + tileH, elevation + 0.02);
          ctx.fillStyle = tint;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.lineTo(p3.x, p3.y);
          ctx.closePath();
          ctx.fill();
        }
      }
      rowIdx += 1;
    }
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = season.nightMode ? 0.16 : 0.13;
    ctx.lineWidth = 0.58;
    rowIdx = 0;
    for (let wy = minY; wy <= maxY; wy += tileH) {
      const start = projectWorldToScreen(basis, minX, wy, elevation + 0.03);
      const end = projectWorldToScreen(basis, maxX, wy, elevation + 0.03);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      const stagger = (rowIdx % 2) * (tileW * 0.5);
      for (let wx = minX + stagger; wx <= maxX; wx += tileW) {
        const a = projectWorldToScreen(basis, wx, wy, elevation + 0.03);
        const b = projectWorldToScreen(basis, wx, wy + tileH, elevation + 0.03);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      rowIdx += 1;
    }
    ctx.restore();
  }

  private drawSurveyGrid(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    half: number,
    season: DioramaSeasonConfig,
  ) {
    ctx.save();
    ctx.strokeStyle = season.nightMode
      ? "rgba(244, 212, 134, 0.22)"
      : "rgba(38, 33, 28, 0.18)";
    ctx.lineWidth = 0.75;
    ctx.setLineDash([4, 4]);
    for (let coord = -half + 20; coord < half; coord += 20) {
      const startA = projectWorldToScreen(basis, coord, -half, 2.05);
      const endA = projectWorldToScreen(basis, coord, half, 2.05);
      ctx.beginPath();
      ctx.moveTo(startA.x, startA.y);
      ctx.lineTo(endA.x, endA.y);
      ctx.stroke();

      const startB = projectWorldToScreen(basis, -half, coord, 2.05);
      const endB = projectWorldToScreen(basis, half, coord, 2.05);
      ctx.beginPath();
      ctx.moveTo(startB.x, startB.y);
      ctx.lineTo(endB.x, endB.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private buildingSortDepth(
    building: DioramaBuilding,
    basis: CameraBasis,
  ): number {
    let sumX = 0;
    let sumY = 0;
    for (const pt of building.ring) {
      sumX += pt.x;
      sumY += pt.y;
    }
    const count = Math.max(1, building.ring.length);
    return projectWorldToScreen(
      basis,
      sumX / count,
      sumY / count,
      building.baseZ + building.height * 0.25,
    ).depth;
  }

  private drawBuilding(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    building: DioramaBuilding,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const ring = ensureCCW(building.ring);
    const z0 = building.baseZ;
    const z1 = building.baseZ + building.height;

    const shadowScale = 0.28 + (1 - Math.min(0.95, sunDir.z)) * 0.45;
    const shadowOffsetX = -sunDir.x * building.height * shadowScale;
    const shadowOffsetY = -sunDir.y * building.height * shadowScale;
    const shadowRing = ring.map((pt) => ({
      x: pt.x + shadowOffsetX,
      y: pt.y + shadowOffsetY,
    }));
    this.fillWorldPolygon(
      ctx,
      basis,
      shadowRing,
      z0 + 0.04,
      season.nightMode ? "rgba(8, 12, 22, 0.38)" : "rgba(54, 48, 66, 0.18)",
      null,
      0,
    );

    let cx = 0;
    let cy = 0;
    for (const pt of ring) {
      cx += pt.x;
      cy += pt.y;
    }
    cx /= ring.length;
    cy /= ring.length;
    const aoRing = ring.map((pt) => ({
      x: cx + (pt.x - cx) * 1.09,
      y: cy + (pt.y - cy) * 1.09,
    }));
    this.fillWorldPolygon(
      ctx,
      basis,
      aoRing,
      z0 + 0.05,
      season.nightMode ? "rgba(6, 10, 18, 0.42)" : "rgba(46, 38, 34, 0.14)",
      null,
      0,
    );

    for (let idx = 0; idx < ring.length; idx += 1) {
      const p1 = ring[idx];
      const p2 = ring[(idx + 1) % ring.length];
      const edgeX = p2.x - p1.x;
      const edgeY = p2.y - p1.y;
      const edgeLen = Math.hypot(edgeX, edgeY);
      if (edgeLen < 0.01) continue;

      const normal: Vec3 = {
        x: edgeY / edgeLen,
        y: -edgeX / edgeLen,
        z: 0,
      };
      if (dotVec3(normal, basis.forward) <= 0.01) {
        continue;
      }

      const quad: Vec3[] = [
        { x: p1.x, y: p1.y, z: z0 },
        { x: p2.x, y: p2.y, z: z0 },
        { x: p2.x, y: p2.y, z: z1 },
        { x: p1.x, y: p1.y, z: z1 },
      ];
      const faceFill = shadeSurfaceColor(
        building.wallColor,
        normal,
        sunDir,
        season.ambientTint,
        season.ambientStrength,
      );
      this.fill3DFace(ctx, basis, quad, faceFill, inkColor, 0.85);

      const plinthZ = z0 + Math.min(1.85, building.height * 0.15);
      const plinthFill = mixHexColors(
        faceFill,
        season.nightMode ? "#171c26" : "#6d6358",
        0.26,
      );
      this.fill3DFace(
        ctx,
        basis,
        [
          { x: p1.x, y: p1.y, z: z0 },
          { x: p2.x, y: p2.y, z: z0 },
          { x: p2.x, y: p2.y, z: plinthZ },
          { x: p1.x, y: p1.y, z: plinthZ },
        ],
        plinthFill,
        null,
        0,
      );

      const eaveZ = Math.max(plinthZ, z1 - Math.min(1.2, building.height * 0.1));
      this.fill3DFace(
        ctx,
        basis,
        [
          { x: p1.x, y: p1.y, z: eaveZ },
          { x: p2.x, y: p2.y, z: eaveZ },
          { x: p2.x, y: p2.y, z: z1 },
          { x: p1.x, y: p1.y, z: z1 },
        ],
        season.nightMode ? "rgba(8, 12, 20, 0.34)" : "rgba(42, 34, 30, 0.14)",
        null,
        0,
      );

      this.drawFacadeDetails(
        ctx,
        basis,
        p1,
        p2,
        edgeLen,
        normal,
        building,
        season,
        inkColor,
      );
    }

    this.drawBuildingRoof(ctx, basis, ring, building, z1, season, sunDir, inkColor);
  }

  private drawFacadeDetails(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    p1: DioramaPoint2D,
    p2: DioramaPoint2D,
    edgeLen: number,
    normal: Vec3,
    building: DioramaBuilding,
    season: DioramaSeasonConfig,
    inkColor: string,
  ) {
    if (edgeLen * basis.scale < 11) return;
    const levels = Math.max(1, building.levels);
    const floorHeight = building.height / levels;
    const cols = Math.max(1, Math.min(6, Math.floor(edgeLen / 3.7)));

    const windowColor =
      season.nightMode && building.windowGlow
        ? "#f8d483"
        : season.nightMode
          ? "#313c4d"
          : "#37474f";

    if (levels >= 2 && edgeLen * basis.scale > 18) {
      ctx.save();
      ctx.strokeStyle = season.nightMode
        ? "rgba(220, 210, 190, 0.12)"
        : "rgba(52, 42, 34, 0.18)";
      ctx.lineWidth = 0.6;
      for (let floor = 1; floor < levels; floor += 1) {
        const bandZ = building.baseZ + floor * floorHeight;
        const s0 = projectWorldToScreen(basis, p1.x, p1.y, bandZ);
        const s1 = projectWorldToScreen(basis, p2.x, p2.y, bandZ);
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(s1.x, s1.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (let floor = 0; floor < levels; floor += 1) {
      const isGround = floor === 0;
      const zBottom =
        building.baseZ +
        floor * floorHeight +
        floorHeight * (isGround ? 0.06 : 0.26);
      const zTop =
        building.baseZ +
        floor * floorHeight +
        floorHeight * (isGround ? 0.74 : 0.78);

      for (let col = 0; col < cols; col += 1) {
        const tCenter = (col + 0.5) / cols;
        const halfSpan = Math.min(
          isGround && building.arcade ? 0.15 : 0.11,
          (isGround && building.arcade ? 0.34 : 0.24) / cols,
        );
        const t0 = Math.max(0.08, tCenter - halfSpan);
        const t1 = Math.min(0.92, tCenter + halfSpan);

        const wx0 = p1.x + (p2.x - p1.x) * t0;
        const wy0 = p1.y + (p2.y - p1.y) * t0;
        const wx1 = p1.x + (p2.x - p1.x) * t1;
        const wy1 = p1.y + (p2.y - p1.y) * t1;

        const litWindow =
          season.nightMode &&
          building.windowGlow &&
          seededNoise(floor * 13 + col * 7 + building.height) > 0.28;
        const fill =
          isGround && building.arcade
            ? litWindow
              ? "#e8b864"
              : season.nightMode
                ? "#1b2230"
                : "#2b2a2c"
            : litWindow
              ? "#ffd984"
              : windowColor;

        if (isGround && building.arcade) {
          const archStartZ = zBottom + (zTop - zBottom) * 0.62;
          const midX = (wx0 + wx1) * 0.5;
          const midY = (wy0 + wy1) * 0.5;
          const archVerts: Vec3[] = [
            { x: wx0, y: wy0, z: zBottom },
            { x: wx1, y: wy1, z: zBottom },
            { x: wx1, y: wy1, z: archStartZ },
            { x: midX, y: midY, z: zTop + 0.15 },
            { x: wx0, y: wy0, z: archStartZ },
          ];
          this.fill3DFace(ctx, basis, archVerts, fill, inkColor, 0.55);
          continue;
        }

        this.fill3DFace(
          ctx,
          basis,
          [
            { x: wx0, y: wy0, z: zBottom },
            { x: wx1, y: wy1, z: zBottom },
            { x: wx1, y: wy1, z: zTop },
            { x: wx0, y: wy0, z: zTop },
          ],
          fill,
          inkColor,
          0.45,
        );

        if (!isGround && edgeLen * basis.scale > 20) {
          const sillA = projectWorldToScreen(basis, wx0, wy0, zBottom);
          const sillB = projectWorldToScreen(basis, wx1, wy1, zBottom);
          ctx.save();
          ctx.strokeStyle = season.nightMode
            ? "rgba(214, 206, 186, 0.35)"
            : "rgba(248, 243, 232, 0.72)";
          ctx.lineWidth = Math.max(0.8, 0.25 * basis.scale);
          ctx.beginPath();
          ctx.moveTo(sillA.x, sillA.y);
          ctx.lineTo(sillB.x, sillB.y);
          ctx.stroke();
          ctx.restore();
        }

        if (building.shutterColor && !isGround && edgeLen * basis.scale > 22) {
          const shutterSpan = halfSpan * 0.45;
          const left0 = Math.max(0.04, t0 - shutterSpan);
          const right1 = Math.min(0.96, t1 + shutterSpan);
          const shutterFill = mixHexColors(
            building.shutterColor,
            season.ambientTint,
            season.ambientStrength * 0.8,
          );
          this.fill3DFace(
            ctx,
            basis,
            [
              {
                x: p1.x + (p2.x - p1.x) * left0,
                y: p1.y + (p2.y - p1.y) * left0,
                z: zBottom,
              },
              { x: wx0, y: wy0, z: zBottom },
              { x: wx0, y: wy0, z: zTop },
              {
                x: p1.x + (p2.x - p1.x) * left0,
                y: p1.y + (p2.y - p1.y) * left0,
                z: zTop,
              },
            ],
            shutterFill,
            null,
            0,
          );
          this.fill3DFace(
            ctx,
            basis,
            [
              { x: wx1, y: wy1, z: zBottom },
              {
                x: p1.x + (p2.x - p1.x) * right1,
                y: p1.y + (p2.y - p1.y) * right1,
                z: zBottom,
              },
              {
                x: p1.x + (p2.x - p1.x) * right1,
                y: p1.y + (p2.y - p1.y) * right1,
                z: zTop,
              },
              { x: wx1, y: wy1, z: zTop },
            ],
            shutterFill,
            null,
            0,
          );
        }

        if (
          building.balcony &&
          floor === 1 &&
          col === Math.floor(cols / 2) &&
          edgeLen * basis.scale > 24
        ) {
          const bOut = 1.1;
          const bZ0 = zBottom - 0.2;
          const bZ1 = zBottom + 1.05;
          const railPts = [
            projectWorldToScreen(basis, wx0 + normal.x * bOut, wy0 + normal.y * bOut, bZ0),
            projectWorldToScreen(basis, wx1 + normal.x * bOut, wy1 + normal.y * bOut, bZ0),
            projectWorldToScreen(basis, wx1 + normal.x * bOut, wy1 + normal.y * bOut, bZ1),
            projectWorldToScreen(basis, wx0 + normal.x * bOut, wy0 + normal.y * bOut, bZ1),
          ];
          ctx.save();
          ctx.strokeStyle = inkColor;
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(railPts[0].x, railPts[0].y);
          ctx.lineTo(railPts[1].x, railPts[1].y);
          ctx.lineTo(railPts[2].x, railPts[2].y);
          ctx.lineTo(railPts[3].x, railPts[3].y);
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    if (building.awningColor && edgeLen >= 9.5) {
      const zBack = building.baseZ + floorHeight * 0.82;
      const zFront = zBack - 0.92;
      const outDist = 1.95;
      const stripeCount = Math.max(3, Math.min(7, Math.floor(edgeLen / 2.2)));
      const primary = mixHexColors(
        building.awningColor,
        season.ambientTint,
        season.ambientStrength,
      );
      const secondary = mixHexColors(
        building.awningStripeColor ?? "#f4ecdc",
        season.ambientTint,
        season.ambientStrength,
      );
      for (let sIdx = 0; sIdx < stripeCount; sIdx += 1) {
        const t0 = 0.1 + (0.8 * sIdx) / stripeCount;
        const t1 = 0.1 + (0.8 * (sIdx + 1)) / stripeCount;
        const ax0 = p1.x + (p2.x - p1.x) * t0;
        const ay0 = p1.y + (p2.y - p1.y) * t0;
        const ax1 = p1.x + (p2.x - p1.x) * t1;
        const ay1 = p1.y + (p2.y - p1.y) * t1;
        this.fill3DFace(
          ctx,
          basis,
          [
            { x: ax0, y: ay0, z: zBack },
            { x: ax1, y: ay1, z: zBack },
            {
              x: ax1 + normal.x * outDist,
              y: ay1 + normal.y * outDist,
              z: zFront,
            },
            {
              x: ax0 + normal.x * outDist,
              y: ay0 + normal.y * outDist,
              z: zFront,
            },
          ],
          sIdx % 2 === 0 ? primary : secondary,
          inkColor,
          0.42,
        );
      }
    }
  }

  private drawBuildingRoof(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    building: DioramaBuilding,
    zTop: number,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const baseRoof = season.snowCover
      ? mixHexColors(building.roofColor, "#f4f7f7", season.snowCover * 0.72)
      : building.roofColor;

    let centerX = 0;
    let centerY = 0;
    for (const pt of ring) {
      centerX += pt.x;
      centerY += pt.y;
    }
    centerX /= ring.length;
    centerY /= ring.length;

    if (building.roofStyle === "flat") {
      const fill = shadeSurfaceColor(
        baseRoof,
        { x: 0, y: 0, z: 1 },
        sunDir,
        season.ambientTint,
        season.ambientStrength,
      );
      this.fillWorldPolygon(ctx, basis, ring, zTop, fill, inkColor, 0.95);
      const innerRing = ring.map((pt) => ({
        x: centerX + (pt.x - centerX) * 0.84,
        y: centerY + (pt.y - centerY) * 0.84,
      }));
      this.fillWorldPolygon(
        ctx,
        basis,
        innerRing,
        zTop + 0.05,
        mixHexColors(fill, "#4c433c", 0.14),
        inkColor,
        0.45,
      );
      if (building.chimney) {
        this.drawRoofChimney(ctx, basis, centerX + 1.8, centerY - 1.4, zTop + 0.2, season, sunDir, inkColor);
      }
      return;
    }

    if (
      (building.roofStyle === "gabled" || building.roofStyle === "hipped") &&
      ring.length === 4
    ) {
      const d01 = Math.hypot(ring[1].x - ring[0].x, ring[1].y - ring[0].y);
      const d12 = Math.hypot(ring[2].x - ring[1].x, ring[2].y - ring[1].y);
      const pitch = building.roofPitch ?? Math.min(d01, d12) * 0.34;
      const inset = building.roofStyle === "hipped" ? 0.24 : 0.0;

      let ridgeA: Vec3;
      let ridgeB: Vec3;
      let faces: Vec3[][];

      if (d01 >= d12) {
        const mLeft = {
          x: (ring[0].x + ring[3].x) * 0.5,
          y: (ring[0].y + ring[3].y) * 0.5,
        };
        const mRight = {
          x: (ring[1].x + ring[2].x) * 0.5,
          y: (ring[1].y + ring[2].y) * 0.5,
        };
        ridgeA = {
          x: mLeft.x + (mRight.x - mLeft.x) * inset,
          y: mLeft.y + (mRight.y - mLeft.y) * inset,
          z: zTop + pitch,
        };
        ridgeB = {
          x: mRight.x + (mLeft.x - mRight.x) * inset,
          y: mRight.y + (mLeft.y - mRight.y) * inset,
          z: zTop + pitch,
        };
        faces = [
          [
            { x: ring[0].x, y: ring[0].y, z: zTop },
            { x: ring[1].x, y: ring[1].y, z: zTop },
            ridgeB,
            ridgeA,
          ],
          [
            { x: ring[2].x, y: ring[2].y, z: zTop },
            { x: ring[3].x, y: ring[3].y, z: zTop },
            ridgeA,
            ridgeB,
          ],
          [
            { x: ring[1].x, y: ring[1].y, z: zTop },
            { x: ring[2].x, y: ring[2].y, z: zTop },
            ridgeB,
          ],
          [
            { x: ring[3].x, y: ring[3].y, z: zTop },
            { x: ring[0].x, y: ring[0].y, z: zTop },
            ridgeA,
          ],
        ];
      } else {
        const mTop = {
          x: (ring[0].x + ring[1].x) * 0.5,
          y: (ring[0].y + ring[1].y) * 0.5,
        };
        const mBot = {
          x: (ring[2].x + ring[3].x) * 0.5,
          y: (ring[2].y + ring[3].y) * 0.5,
        };
        ridgeA = {
          x: mTop.x + (mBot.x - mTop.x) * inset,
          y: mTop.y + (mBot.y - mTop.y) * inset,
          z: zTop + pitch,
        };
        ridgeB = {
          x: mBot.x + (mTop.x - mBot.x) * inset,
          y: mBot.y + (mTop.y - mBot.y) * inset,
          z: zTop + pitch,
        };
        faces = [
          [
            { x: ring[1].x, y: ring[1].y, z: zTop },
            { x: ring[2].x, y: ring[2].y, z: zTop },
            ridgeB,
            ridgeA,
          ],
          [
            { x: ring[3].x, y: ring[3].y, z: zTop },
            { x: ring[0].x, y: ring[0].y, z: zTop },
            ridgeA,
            ridgeB,
          ],
          [
            { x: ring[0].x, y: ring[0].y, z: zTop },
            { x: ring[1].x, y: ring[1].y, z: zTop },
            ridgeA,
          ],
          [
            { x: ring[2].x, y: ring[2].y, z: zTop },
            { x: ring[3].x, y: ring[3].y, z: zTop },
            ridgeB,
          ],
        ];
      }

      this.drawSortedRoofFaces(
        ctx,
        basis,
        faces,
        baseRoof,
        sunDir,
        season,
        inkColor,
        building.roofTexture ?? "terracotta",
      );
      if (building.chimney) {
        const chimX = (ridgeA.x + ridgeB.x) * 0.5 + (ring[0].x - centerX) * 0.3;
        const chimY = (ridgeA.y + ridgeB.y) * 0.5 + (ring[0].y - centerY) * 0.3;
        this.drawRoofChimney(
          ctx,
          basis,
          chimX,
          chimY,
          zTop + pitch * 0.72,
          season,
          sunDir,
          inkColor,
        );
      }
      return;
    }

    const apexZ = zTop + (building.spireHeight ?? 6.5);
    const apex: Vec3 = { x: centerX, y: centerY, z: apexZ };
    const triangles: Vec3[][] = [];
    for (let idx = 0; idx < ring.length; idx += 1) {
      const p1 = ring[idx];
      const p2 = ring[(idx + 1) % ring.length];
      triangles.push([
        { x: p1.x, y: p1.y, z: zTop },
        { x: p2.x, y: p2.y, z: zTop },
        apex,
      ]);
    }
    this.drawSortedRoofFaces(
      ctx,
      basis,
      triangles,
      baseRoof,
      sunDir,
      season,
      inkColor,
      building.roofTexture ?? "slate",
    );
  }

  private drawRoofChimney(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    wx: number,
    wy: number,
    baseZ: number,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const half = 0.85;
    const ring: DioramaPoint2D[] = ensureCCW([
      { x: wx - half, y: wy - half },
      { x: wx + half, y: wy - half },
      { x: wx + half, y: wy + half },
      { x: wx - half, y: wy + half },
    ]);
    this.drawExtrudedSides(
      ctx,
      basis,
      ring,
      baseZ,
      baseZ + 2.4,
      "#c4b199",
      sunDir,
      season,
      inkColor,
      0.55,
    );
    this.fillWorldPolygon(
      ctx,
      basis,
      ring,
      baseZ + 2.4,
      mixHexColors("#5b4c42", season.ambientTint, season.ambientStrength),
      inkColor,
      0.55,
    );
  }

  private drawSortedRoofFaces(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    faces: Vec3[][],
    baseColor: string,
    sunDir: Vec3,
    season: DioramaSeasonConfig,
    inkColor: string,
    roofTexture: "terracotta" | "slate" | "plaster" = "terracotta",
  ) {
    const visible: Array<{ face: Vec3[]; normal: Vec3; depth: number }> = [];
    for (const face of faces) {
      const edgeA = subVec3(face[1], face[0]);
      const edgeB = subVec3(face[2], face[0]);
      const normal = normalizeVec3(crossVec3(edgeA, edgeB));
      if (dotVec3(normal, basis.forward) <= -0.02) continue;
      let depthSum = 0;
      for (const vertex of face) {
        depthSum += projectWorldToScreen(basis, vertex.x, vertex.y, vertex.z).depth;
      }
      visible.push({ face, normal, depth: depthSum / face.length });
    }
    visible.sort((first, second) => first.depth - second.depth);
    for (const entry of visible) {
      const shaded = shadeSurfaceColor(
        baseColor,
        entry.normal,
        sunDir,
        season.ambientTint,
        season.ambientStrength,
      );
      this.fill3DFace(ctx, basis, entry.face, shaded, inkColor, 0.9);
      if (roofTexture !== "plaster" && !season.snowCover) {
        this.drawRoofTileLines(ctx, basis, entry.face, roofTexture, inkColor, season);
      }
    }
  }

  private drawRoofTileLines(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    face: Vec3[],
    roofTexture: "terracotta" | "slate",
    inkColor: string,
    season: DioramaSeasonConfig,
  ) {
    if (face.length < 3) return;
    const p0 = face[0];
    const p1 = face[1];
    const eaveLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    if (eaveLen * basis.scale < 12) return;

    ctx.save();
    ctx.strokeStyle = inkColor;
    ctx.globalAlpha = season.nightMode ? 0.22 : 0.17;
    ctx.lineWidth = 0.55;

    if (face.length === 4) {
      const p2 = face[2];
      const p3 = face[3];
      const courses = Math.max(2, Math.min(6, Math.round(eaveLen / 3.4)));
      for (let row = 1; row < courses; row += 1) {
        const t = row / courses;
        const a = {
          x: p0.x + (p3.x - p0.x) * t,
          y: p0.y + (p3.y - p0.y) * t,
          z: p0.z + (p3.z - p0.z) * t,
        };
        const b = {
          x: p1.x + (p2.x - p1.x) * t,
          y: p1.y + (p2.y - p1.y) * t,
          z: p1.z + (p2.z - p1.z) * t,
        };
        const sa = projectWorldToScreen(basis, a.x, a.y, a.z);
        const sb = projectWorldToScreen(basis, b.x, b.y, b.z);
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
        ctx.stroke();
      }

      if (roofTexture === "terracotta") {
        const ribs = Math.max(2, Math.min(9, Math.floor(eaveLen / 2.2)));
        ctx.globalAlpha = season.nightMode ? 0.14 : 0.11;
        for (let col = 1; col < ribs; col += 1) {
          const s = col / ribs;
          const bot = {
            x: p0.x + (p1.x - p0.x) * s,
            y: p0.y + (p1.y - p0.y) * s,
            z: p0.z + (p1.z - p0.z) * s,
          };
          const top = {
            x: p3.x + (p2.x - p3.x) * s,
            y: p3.y + (p2.y - p3.y) * s,
            z: p3.z + (p2.z - p3.z) * s,
          };
          const sBot = projectWorldToScreen(basis, bot.x, bot.y, bot.z);
          const sTop = projectWorldToScreen(basis, top.x, top.y, top.z);
          ctx.beginPath();
          ctx.moveTo(sBot.x, sBot.y);
          ctx.lineTo(sTop.x, sTop.y);
          ctx.stroke();
        }
      }
    } else if (face.length === 3) {
      const apex = face[2];
      for (const ratio of [0.35, 0.68]) {
        const a = {
          x: p0.x + (apex.x - p0.x) * ratio,
          y: p0.y + (apex.y - p0.y) * ratio,
          z: p0.z + (apex.z - p0.z) * ratio,
        };
        const b = {
          x: p1.x + (apex.x - p1.x) * ratio,
          y: p1.y + (apex.y - p1.y) * ratio,
          z: p1.z + (apex.z - p1.z) * ratio,
        };
        const sa = projectWorldToScreen(basis, a.x, a.y, a.z);
        const sb = projectWorldToScreen(basis, b.x, b.y, b.z);
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawTree(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    tree: DioramaTree,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const base = projectWorldToScreen(basis, tree.x, tree.y, tree.baseZ);
    const trunkTop = projectWorldToScreen(
      basis,
      tree.x,
      tree.y,
      tree.baseZ + tree.height * 0.44,
    );
    const crownTop = projectWorldToScreen(
      basis,
      tree.x,
      tree.y,
      tree.baseZ + tree.height,
    );

    ctx.save();
    ctx.fillStyle = season.nightMode
      ? "rgba(8, 12, 22, 0.36)"
      : "rgba(52, 48, 60, 0.18)";
    ctx.beginPath();
    ctx.ellipse(
      base.x - sunDir.x * tree.radius * basis.scale * 0.55,
      base.y + tree.radius * basis.scale * 0.16,
      tree.radius * basis.scale * 0.95,
      tree.radius * basis.scale * 0.54,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    ctx.strokeStyle = "#5c4a3c";
    ctx.lineWidth = Math.max(1.1, 0.62 * basis.scale);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(trunkTop.x, trunkTop.y);
    ctx.stroke();

    let leafBase = tree.color;
    if (tree.kind === "blossom" && season.id !== "spring") {
      leafBase = "#73a154";
    }
    if (tree.deciduous && season.foliageShift) {
      leafBase = mixHexColors(leafBase, season.foliageShift, 0.75);
    }
    if (season.snowCover) {
      leafBase = mixHexColors(leafBase, "#eff4f4", season.snowCover * 0.55);
    }
    leafBase = mixHexColors(leafBase, season.ambientTint, season.ambientStrength);

    const sunLight = mixHexColors(leafBase, "#fff4cf", 0.32);
    const midLight = mixHexColors(leafBase, "#eef2cc", 0.14);
    const darkTint = mixHexColors(leafBase, "#2e3040", 0.34);
    const seed = tree.x * 1.7 + tree.y * 2.9;

    if (tree.kind === "cypress") {
      const rx = tree.radius * basis.scale * 0.78;
      const midY = (trunkTop.y + crownTop.y) * 0.5;
      const ry = Math.max(4.5, Math.abs(trunkTop.y - crownTop.y) * 0.72);
      ctx.fillStyle = leafBase;
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(trunkTop.x, crownTop.y - ry * 0.14);
      ctx.bezierCurveTo(
        trunkTop.x + rx * 1.15,
        midY - ry * 0.2,
        trunkTop.x + rx * 0.95,
        trunkTop.y + 1,
        trunkTop.x,
        trunkTop.y + 2,
      );
      ctx.bezierCurveTo(
        trunkTop.x - rx * 0.95,
        trunkTop.y + 1,
        trunkTop.x - rx * 1.15,
        midY - ry * 0.2,
        trunkTop.x,
        crownTop.y - ry * 0.14,
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = sunLight;
      ctx.beginPath();
      ctx.ellipse(
        trunkTop.x + rx * 0.2,
        midY - ry * 0.16,
        rx * 0.42,
        ry * 0.52,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();
      return;
    }

    if (tree.kind === "pine") {
      const radiusPx = tree.radius * basis.scale;
      const tiers = [
        { yRatio: 0.72, w: 1.08, fill: darkTint },
        { yRatio: 0.42, w: 0.86, fill: leafBase },
        { yRatio: 0.14, w: 0.58, fill: sunLight },
      ];
      for (const tier of tiers) {
        const ty = crownTop.y + (trunkTop.y - crownTop.y) * tier.yRatio;
        const rx = radiusPx * tier.w;
        const ry = Math.max(2.6, radiusPx * 0.42 * tier.w);
        ctx.fillStyle = tier.fill;
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.ellipse(trunkTop.x, ty, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const radiusPx = tree.radius * basis.scale;
    const centerY = (trunkTop.y + crownTop.y) * 0.48;
    const lean = (seededNoise(seed) - 0.5) * radiusPx * 0.24;
    const lobes = [
      { dx: -0.52, dy: 0.22, r: 0.56, fill: darkTint },
      { dx: 0.48, dy: 0.22, r: 0.54, fill: darkTint },
      { dx: -0.18, dy: 0.28, r: 0.58, fill: leafBase },
      { dx: -0.4, dy: -0.1, r: 0.55, fill: leafBase },
      { dx: 0.36, dy: -0.08, r: 0.58, fill: midLight },
      { dx: 0.02, dy: -0.12, r: 0.68, fill: leafBase },
      { dx: 0.2, dy: -0.34, r: 0.46, fill: sunLight },
    ];

    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 0.65;
    for (let idx = 0; idx < lobes.length; idx += 1) {
      const lobe = lobes[idx];
      const jx = (seededNoise(seed + idx * 3.1) - 0.5) * 0.12;
      const jy = (seededNoise(seed + idx * 5.7) - 0.5) * 0.1;
      ctx.beginPath();
      ctx.arc(
        trunkTop.x + lean + (lobe.dx + jx) * radiusPx,
        centerY + (lobe.dy + jy) * radiusPx,
        Math.max(2.0, lobe.r * radiusPx),
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = lobe.fill;
      ctx.fill();
      if (idx <= 5) {
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawBoat(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    boat: DioramaBoat,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    const bobZ = 0.26;
    const rad = (boat.angleDeg * Math.PI) / 180;
    const dirX = Math.cos(rad);
    const dirY = Math.sin(rad);
    const sideX = -dirY;
    const sideY = dirX;
    const halfL = boat.length * 0.5;
    const halfW = boat.width * 0.5;

    const hullRing: DioramaPoint2D[] = ensureCCW([
      { x: boat.x + dirX * halfL, y: boat.y + dirY * halfL },
      {
        x: boat.x + dirX * halfL * 0.3 + sideX * halfW,
        y: boat.y + dirY * halfL * 0.3 + sideY * halfW,
      },
      {
        x: boat.x - dirX * halfL + sideX * halfW * 0.78,
        y: boat.y - dirY * halfL + sideY * halfW * 0.78,
      },
      {
        x: boat.x - dirX * halfL - sideX * halfW * 0.78,
        y: boat.y - dirY * halfL - sideY * halfW * 0.78,
      },
      {
        x: boat.x + dirX * halfL * 0.3 - sideX * halfW,
        y: boat.y + dirY * halfL * 0.3 - sideY * halfW,
      },
    ]);

    const shadowRing = hullRing.map((pt) => ({
      x: pt.x - sunDir.x * 1.4,
      y: pt.y - sunDir.y * 1.4,
    }));
    this.fillWorldPolygon(
      ctx,
      basis,
      shadowRing,
      0.06,
      season.nightMode ? "rgba(6, 12, 22, 0.38)" : "rgba(24, 48, 62, 0.26)",
      null,
      0,
    );

    this.drawExtrudedSides(
      ctx,
      basis,
      hullRing,
      bobZ,
      bobZ + 1.35,
      boat.hullColor,
      sunDir,
      season,
      inkColor,
      0.75,
    );
    this.fillWorldPolygon(
      ctx,
      basis,
      hullRing,
      bobZ + 1.35,
      mixHexColors("#e6d5b8", season.ambientTint, season.ambientStrength),
      inkColor,
      0.75,
    );

    const cabinRing: DioramaPoint2D[] = ensureCCW([
      { x: boat.x + dirX * halfL * 0.2 + sideX * halfW * 0.55, y: boat.y + dirY * halfL * 0.2 + sideY * halfW * 0.55 },
      { x: boat.x - dirX * halfL * 0.45 + sideX * halfW * 0.55, y: boat.y - dirY * halfL * 0.45 + sideY * halfW * 0.55 },
      { x: boat.x - dirX * halfL * 0.45 - sideX * halfW * 0.55, y: boat.y - dirY * halfL * 0.45 - sideY * halfW * 0.55 },
      { x: boat.x + dirX * halfL * 0.2 - sideX * halfW * 0.55, y: boat.y + dirY * halfL * 0.2 - sideY * halfW * 0.55 },
    ]);
    this.fillWorldPolygon(
      ctx,
      basis,
      cabinRing,
      bobZ + 1.65,
      mixHexColors(boat.stripeColor, season.ambientTint, season.ambientStrength),
      inkColor,
      0.55,
    );

    if (boat.kind === "sailboat") {
      const mastBase = projectWorldToScreen(basis, boat.x, boat.y, bobZ + 1.4);
      const mastTop = projectWorldToScreen(basis, boat.x, boat.y, bobZ + 9.4);
      const sailTip = projectWorldToScreen(
        basis,
        boat.x - dirX * halfL * 0.68,
        boat.y - dirY * halfL * 0.68,
        bobZ + 2.5,
      );
      const jibTip = projectWorldToScreen(
        basis,
        boat.x + dirX * halfL * 0.78,
        boat.y + dirY * halfL * 0.78,
        bobZ + 2.1,
      );
      ctx.save();
      ctx.fillStyle = mixHexColors(
        "#fbf6e9",
        season.ambientTint,
        season.ambientStrength,
      );
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.moveTo(mastBase.x, mastBase.y);
      ctx.lineTo(mastTop.x, mastTop.y);
      ctx.lineTo(sailTip.x, sailTip.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(50, 44, 38, 0.55)";
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(mastTop.x, mastTop.y);
      ctx.lineTo(jibTip.x, jibTip.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawProp(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    prop: DioramaProp,
    season: DioramaSeasonConfig,
    sunDir: Vec3,
    inkColor: string,
  ) {
    if (prop.kind === "lamp") {
      const height = prop.height ?? 6.2;
      const base = projectWorldToScreen(basis, prop.x, prop.y, prop.baseZ);
      const top = projectWorldToScreen(basis, prop.x, prop.y, prop.baseZ + height);
      ctx.save();
      ctx.strokeStyle = "#3a403f";
      ctx.lineWidth = Math.max(1.1, 0.32 * basis.scale);
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();

      ctx.fillStyle = season.nightMode ? "#fff1b5" : "#efe3be";
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(top.x, top.y, Math.max(2.1, 0.65 * basis.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (prop.kind === "bollard") {
      const base = projectWorldToScreen(basis, prop.x, prop.y, prop.baseZ);
      const top = projectWorldToScreen(basis, prop.x, prop.y, prop.baseZ + 1.35);
      ctx.save();
      ctx.strokeStyle = "#33363a";
      ctx.lineWidth = Math.max(1.8, 0.55 * basis.scale);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (prop.kind === "stairs") {
      const width = prop.width ?? 5.4;
      const length = prop.length ?? 14;
      const height = prop.height ?? 5.4;
      const steps = Math.max(4, prop.steps ?? 7);
      const rad = ((prop.angleDeg ?? 0) * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const stepLen = length / steps;
      const stepRise = height / steps;
      const baseColor = prop.color ?? "#ddd0ba";
      for (let idx = 0; idx < steps; idx += 1) {
        const localX0 = -length * 0.5 + idx * stepLen;
        const localX1 = localX0 + stepLen;
        const halfW = width * 0.5;
        const zTop = prop.baseZ + (idx + 1) * stepRise;
        const zBot = prop.baseZ + idx * stepRise;
        const ring = ensureCCW(
          [
            { x: localX0, y: -halfW },
            { x: localX1, y: -halfW },
            { x: localX1, y: halfW },
            { x: localX0, y: halfW },
          ].map((pt) => ({
            x: prop.x + pt.x * cosA - pt.y * sinA,
            y: prop.y + pt.x * sinA + pt.y * cosA,
          })),
        );
        this.drawExtrudedSides(
          ctx,
          basis,
          ring,
          zBot,
          zTop,
          mixHexColors(baseColor, "#7d7163", 0.25),
          sunDir,
          season,
          inkColor,
          0.55,
        );
        this.fillWorldPolygon(
          ctx,
          basis,
          ring,
          zTop,
          shadeSurfaceColor(
            baseColor,
            { x: 0, y: 0, z: 1 },
            sunDir,
            season.ambientTint,
            season.ambientStrength,
          ),
          inkColor,
          0.55,
        );
      }
      return;
    }

    if (prop.kind === "umbrella") {
      if (season.id === "winter") return;
      const base = projectWorldToScreen(basis, prop.x, prop.y, prop.baseZ);
      const canopy = projectWorldToScreen(basis, prop.x, prop.y, prop.baseZ + 3.2);
      const radius = (prop.width ?? 4.2) * 0.5 * basis.scale;
      ctx.save();
      ctx.strokeStyle = "#5b4f44";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(canopy.x, canopy.y);
      ctx.stroke();

      ctx.fillStyle = mixHexColors(
        prop.color ?? "#f5eee0",
        season.ambientTint,
        season.ambientStrength,
      );
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.ellipse(canopy.x, canopy.y, radius, radius * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (prop.accentColor) {
        ctx.fillStyle = mixHexColors(
          prop.accentColor,
          season.ambientTint,
          season.ambientStrength,
        );
        ctx.beginPath();
        ctx.arc(canopy.x, canopy.y, radius * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (prop.kind === "fountain") {
      const center = projectWorldToScreen(basis, prop.x, prop.y, prop.baseZ + 0.8);
      const rx = (prop.width ?? 6.4) * 0.5 * basis.scale;
      ctx.save();
      ctx.fillStyle = mixHexColors(
        prop.color ?? "#d8cdb8",
        season.ambientTint,
        season.ambientStrength,
      );
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, rx, rx * 0.64, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = season.waterColor;
      ctx.beginPath();
      ctx.ellipse(
        center.x,
        center.y - 0.5,
        rx * 0.72,
        rx * 0.44,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.restore();
      return;
    }

    if (prop.kind === "pier" || prop.kind === "bridge" || prop.kind === "crates") {
      const width = prop.width ?? 4.5;
      const length = prop.length ?? width;
      const angleRad = ((prop.angleDeg ?? 0) * Math.PI) / 180;
      const cosA = Math.cos(angleRad);
      const sinA = Math.sin(angleRad);
      const halfL = length * 0.5;
      const halfW = width * 0.5;
      const ring = ensureCCW(
        [
          { x: -halfL, y: -halfW },
          { x: halfL, y: -halfW },
          { x: halfL, y: halfW },
          { x: -halfL, y: halfW },
        ].map((pt) => ({
          x: prop.x + pt.x * cosA - pt.y * sinA,
          y: prop.y + pt.x * sinA + pt.y * cosA,
        })),
      );
      const topZ =
        prop.kind === "bridge"
          ? prop.baseZ + 1.6
          : prop.kind === "crates"
            ? prop.baseZ + 2.2
            : prop.baseZ + 0.6;
      const bottomZ = prop.kind === "bridge" ? prop.baseZ - 0.6 : prop.baseZ;
      const baseColor = prop.color ?? "#b89c78";
      this.drawExtrudedSides(
        ctx,
        basis,
        ring,
        bottomZ,
        topZ,
        mixHexColors(baseColor, "#6d5f50", 0.22),
        sunDir,
        season,
        inkColor,
        0.8,
      );
      this.fillWorldPolygon(
        ctx,
        basis,
        ring,
        topZ,
        shadeSurfaceColor(
          baseColor,
          { x: 0, y: 0, z: 1 },
          sunDir,
          season.ambientTint,
          season.ambientStrength,
        ),
        inkColor,
        0.8,
      );
      if (prop.kind === "pier") {
        const planks = Math.max(4, Math.floor(length / 2.6));
        ctx.save();
        ctx.strokeStyle = inkColor;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = 0.6;
        for (let idx = 1; idx < planks; idx += 1) {
          const lx = -halfL + (length * idx) / planks;
          const a = projectWorldToScreen(
            basis,
            prop.x + lx * cosA + halfW * sinA,
            prop.y + lx * sinA - halfW * cosA,
            topZ + 0.03,
          );
          const b = projectWorldToScreen(
            basis,
            prop.x + lx * cosA - halfW * sinA,
            prop.y + lx * sinA + halfW * cosA,
            topZ + 0.03,
          );
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        ctx.restore();
      } else if (prop.kind === "bridge") {
        for (const sideSign of [-1, 1]) {
          const offsetY = sideSign * (halfW - 0.5);
          const p0 = {
            x: prop.x - halfL * cosA - offsetY * sinA,
            y: prop.y - halfL * sinA + offsetY * cosA,
          };
          const p1 = {
            x: prop.x + halfL * cosA - offsetY * sinA,
            y: prop.y + halfL * sinA + offsetY * cosA,
          };
          const s0 = projectWorldToScreen(basis, p0.x, p0.y, topZ + 1.05);
          const s1 = projectWorldToScreen(basis, p1.x, p1.y, topZ + 1.05);
          ctx.save();
          ctx.strokeStyle = inkColor;
          ctx.lineWidth = Math.max(1.2, 0.4 * basis.scale);
          ctx.beginPath();
          ctx.moveTo(s0.x, s0.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  private sampleWalkerState(
    walker: DioramaWalkerRoute,
    timeSec: number,
  ): { x: number; y: number; z: number } {
    const pts = walker.points;
    if (pts.length === 0) return { x: 0, y: 0, z: 0 };
    if (pts.length === 1) return pts[0];

    let totalLen = 0;
    const segLens: number[] = [];
    for (let idx = 0; idx < pts.length; idx += 1) {
      const curr = pts[idx];
      const next = pts[(idx + 1) % pts.length];
      const len = Math.hypot(next.x - curr.x, next.y - curr.y);
      segLens.push(len);
      totalLen += len;
    }
    if (totalLen < 0.01) return pts[0];

    let dist = (timeSec * walker.speed + walker.phase * totalLen) % totalLen;
    for (let idx = 0; idx < pts.length; idx += 1) {
      const segLen = segLens[idx];
      if (dist <= segLen || idx === pts.length - 1) {
        const ratio = segLen > 0.001 ? dist / segLen : 0;
        const curr = pts[idx];
        const next = pts[(idx + 1) % pts.length];
        return {
          x: curr.x + (next.x - curr.x) * ratio,
          y: curr.y + (next.y - curr.y) * ratio,
          z: curr.z + (next.z - curr.z) * ratio,
        };
      }
      dist -= segLen;
    }
    return pts[0];
  }

  private drawWalker(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    walker: DioramaWalkerRoute,
    pos: { x: number; y: number; z: number },
    season: DioramaSeasonConfig,
    inkColor: string,
  ) {
    const bob = Math.abs(Math.sin(this.simTime * 5.2 + walker.phase * 9)) * 0.25;
    const foot = projectWorldToScreen(basis, pos.x, pos.y, pos.z);
    const head = projectWorldToScreen(basis, pos.x, pos.y, pos.z + 2.4 + bob);
    const bodyR = Math.max(1.6, 0.55 * basis.scale);

    ctx.save();
    if (season.nightMode && walker.lantern) {
      const glow = ctx.createRadialGradient(
        head.x,
        head.y + 2,
        0.5,
        head.x,
        head.y + 2,
        bodyR * 5.5,
      );
      glow.addColorStop(0, "rgba(255, 224, 134, 0.7)");
      glow.addColorStop(1, "rgba(255, 200, 100, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(head.x, head.y + 2, bodyR * 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = mixHexColors(
      walker.coatColor,
      season.ambientTint,
      season.ambientStrength * 0.65,
    );
    ctx.lineWidth = bodyR * 1.9;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(head.x, head.y + bodyR);
    ctx.stroke();

    ctx.fillStyle = walker.hatColor ?? "#f2d6b3";
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.arc(head.x, head.y, bodyR * 0.88, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawAtmosphericParticles(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    half: number,
    season: DioramaSeasonConfig,
  ) {
    if (!season.particleKind || season.particleKind === "none") return;
    ctx.save();

    if (season.particleKind === "fog") {
      for (let idx = 0; idx < 10; idx += 1) {
        const seed = this.particleSeeds[idx];
        const wx =
          ((((seed.seedX * 2 - 1) * half + this.simTime * (2.5 + seed.drift * 2)) %
            (half * 2)) +
            half * 3) %
            (half * 2) -
          half;
        const wy = (seed.seedY * 2 - 1) * half;
        const pt = projectWorldToScreen(basis, wx, wy, 3 + seed.seedZ * 10);
        const rad = (24 + seed.size * 18) * basis.scale;
        const grad = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, rad);
        grad.addColorStop(0, "rgba(182, 206, 224, 0.14)");
        grad.addColorStop(1, "rgba(182, 206, 224, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    for (const seed of this.particleSeeds) {
      const fallSpeed =
        season.particleKind === "snow"
          ? 0.08
          : season.particleKind === "leaves"
            ? 0.11
            : 0.09;
      const phase =
        (seed.seedZ + this.simTime * fallSpeed * (0.7 + seed.drift)) % 1;
      const wz = (1 - phase) * 34;
      const wx =
        (seed.seedX * 2 - 1) * half * 0.92 +
        Math.sin(this.simTime * 1.1 + seed.drift * 6.28) * 6;
      const wy =
        (seed.seedY * 2 - 1) * half * 0.92 +
        Math.cos(this.simTime * 0.9 + seed.seedX * 6.28) * 4;
      const pt = projectWorldToScreen(basis, wx, wy, wz);
      const rad =
        season.particleKind === "snow" ? 1.8 * seed.size : 2.3 * seed.size;
      ctx.fillStyle =
        season.particleKind === "snow"
          ? "rgba(255, 255, 255, 0.85)"
          : season.particleKind === "leaves"
            ? seed.drift > 0.5
              ? "#d67a3e"
              : "#e3b24c"
            : "#fbd4de";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawMapItems(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    scene: MapScene,
    diorama: DioramaSceneData,
    season: DioramaSeasonConfig,
  ) {
    const showHidden = this.opts.isGm && !this.opts.playerPreview;
    this.hitTargets = [];

    const visibleItems: Array<{
      item: MapItem;
      worldX: number;
      worldY: number;
      elev: number;
      depth: number;
    }> = [];

    for (const item of scene.items) {
      if (item.kind === "drawing") continue;
      if (item.hidden && !showHidden) continue;

      let world = this.itemToWorldCoords(item.x, item.y, scene, diorama);
      if (this.drag?.kind === "move-item" && this.drag.itemId === item.id) {
        world = { x: this.drag.currentWorldX, y: this.drag.currentWorldY };
      }
      const elev = this.sampleElevation(world.x, world.y, diorama);
      const depth = projectWorldToScreen(basis, world.x, world.y, elev + 2).depth;
      visibleItems.push({ item, worldX: world.x, worldY: world.y, elev, depth });
    }

    visibleItems.sort((first, second) => first.depth - second.depth);

    for (const entry of visibleItems) {
      const selected = this.opts.selectedIds.includes(entry.item.id);
      if (entry.item.kind === "token") {
        this.drawTokenStandee(
          ctx,
          basis,
          entry.item,
          entry.worldX,
          entry.worldY,
          entry.elev,
          selected,
          season,
        );
      } else if (entry.item.kind === "pin") {
        this.drawPinMarker(
          ctx,
          basis,
          entry.item,
          entry.worldX,
          entry.worldY,
          entry.elev,
          selected,
          season,
        );
      }
    }
  }

  private drawTokenStandee(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    token: TokenItem,
    worldX: number,
    worldY: number,
    elev: number,
    selected: boolean,
    season: DioramaSeasonConfig,
  ) {
    const base = projectWorldToScreen(basis, worldX, worldY, elev + 0.15);
    const top = projectWorldToScreen(basis, worldX, worldY, elev + 6.5);
    const discR = Math.max(10, Math.min(24, (3.2 + token.size * 1.4) * basis.scale));

    ctx.save();
    if (token.hidden) {
      ctx.globalAlpha = 0.52;
    }

    ctx.fillStyle = "rgba(28, 24, 20, 0.25)";
    ctx.beginPath();
    ctx.ellipse(base.x, base.y + 1.5, discR * 1.08, discR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();

    if (selected) {
      ctx.strokeStyle = "#f2be4c";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, discR * 1.32, discR * 0.78, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = "#faf4e6";
    ctx.strokeStyle = season.inkColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(base.x, base.y, discR, discR * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = season.inkColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();

    const badgeR = Math.max(11, Math.min(19, discR * 0.92));
    ctx.fillStyle = token.color;
    ctx.strokeStyle = selected ? "#ffe28a" : "#fcf7ea";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(top.x, top.y, badgeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fffcf5";
    ctx.font = `700 ${Math.round(badgeR * 0.95)}px "PingFang SC", "Helvetica Neue", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((token.label || "棋").slice(0, 1), top.x, top.y + 0.5);

    if (
      typeof token.hp === "number" &&
      typeof token.maxHp === "number" &&
      token.maxHp > 0
    ) {
      const barW = badgeR * 2.1;
      const barH = 4;
      const bx = top.x - barW * 0.5;
      const by = top.y + badgeR + 3;
      const ratio = Math.max(0, Math.min(1, token.hp / token.maxHp));
      ctx.fillStyle = "rgba(24, 22, 20, 0.78)";
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle =
        ratio > 0.45 ? "#4fae7a" : ratio > 0.2 ? "#e2a23b" : "#d94e45";
      ctx.fillRect(bx + 0.5, by + 0.5, Math.max(0, (barW - 1) * ratio), barH - 1);
    }

    this.drawTagPill(ctx, top.x, top.y - badgeR - 11, token.label, season, selected);
    ctx.restore();

    this.hitTargets.push({
      item: token,
      screenX: top.x,
      screenY: (top.y + base.y) * 0.5,
      radius: Math.max(20, badgeR + 8),
    });
  }

  private drawPinMarker(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    pin: PinItem,
    worldX: number,
    worldY: number,
    elev: number,
    selected: boolean,
    season: DioramaSeasonConfig,
  ) {
    const foot = projectWorldToScreen(basis, worldX, worldY, elev + 0.2);
    const floatBob = Math.sin(this.simTime * 2.4 + worldX) * 2.2;
    const head = projectWorldToScreen(basis, worldX, worldY, elev + 12.5);
    const headY = head.y + floatBob;

    ctx.save();
    ctx.strokeStyle = pin.color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(foot.x, foot.y);
    ctx.lineTo(head.x, headY + 9);
    ctx.stroke();

    ctx.fillStyle = pin.color;
    ctx.beginPath();
    ctx.arc(foot.x, foot.y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(head.x, headY, selected ? 10 : 8.2, 0, Math.PI * 2);
    ctx.fillStyle = pin.color;
    ctx.fill();
    ctx.strokeStyle = selected ? "#ffe38f" : "#fffbf0";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#fffcf5";
    ctx.font = "700 10px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(pin.targetMapId ? "↗" : "★", head.x, headY + 0.5);

    this.drawTagPill(ctx, head.x, headY - 17, pin.label, season, selected);
    ctx.restore();

    this.hitTargets.push({
      item: pin,
      screenX: head.x,
      screenY: headY,
      radius: 20,
    });
  }

  private drawTagPill(
    ctx: CanvasRenderingContext2D,
    centerX: number,
    centerY: number,
    text: string,
    season: DioramaSeasonConfig,
    highlighted: boolean,
  ) {
    if (!text) return;
    ctx.save();
    ctx.font = '600 11px "PingFang SC", "Helvetica Neue", sans-serif';
    const metrics = ctx.measureText(text);
    const padX = 7;
    const boxW = metrics.width + padX * 2;
    const boxH = 19;
    const left = centerX - boxW * 0.5;
    const top = centerY - boxH * 0.5;

    ctx.fillStyle = highlighted
      ? "#e3b349"
      : season.nightMode
        ? "rgba(22, 28, 38, 0.88)"
        : "rgba(255, 252, 243, 0.92)";
    ctx.strokeStyle = highlighted
      ? "#7a5314"
      : season.nightMode
        ? "rgba(244, 232, 206, 0.25)"
        : "rgba(74, 72, 62, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(left, top, boxW, boxH, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = highlighted
      ? "#1d1710"
      : season.nightMode
        ? "#f4ebd7"
        : "#24342d";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, centerX, centerY + 0.5);
    ctx.restore();
  }

  private drawPings(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    scene: MapScene,
    diorama: DioramaSceneData,
    nowMs: number,
  ) {
    const wallNow = Date.now();
    for (const ping of this.pings) {
      const age = (wallNow - ping.createdAt) / 2400;
      if (age < 0 || age > 1) continue;
      const world = this.itemToWorldCoords(ping.x, ping.y, scene, diorama);
      const elev = this.sampleElevation(world.x, world.y, diorama);
      const pt = projectWorldToScreen(basis, world.x, world.y, elev + 1);
      const radius = (8 + age * 46) * (0.85 + Math.sin(nowMs * 0.008) * 0.05);
      ctx.save();
      ctx.strokeStyle = ping.color;
      ctx.globalAlpha = 1 - age;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y, radius, radius * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawRulerOverlay(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    season: DioramaSeasonConfig,
  ) {
    if (this.drag?.kind !== "ruler") return;
    const start = projectWorldToScreen(
      basis,
      this.drag.startWorld.x,
      this.drag.startWorld.y,
      this.drag.startWorld.z + 1.4,
    );
    const end = projectWorldToScreen(
      basis,
      this.drag.endWorld.x,
      this.drag.endWorld.y,
      this.drag.endWorld.z + 1.4,
    );
    const distMeters = Math.hypot(
      this.drag.endWorld.x - this.drag.startWorld.x,
      this.drag.endWorld.y - this.drag.startWorld.y,
    );

    ctx.save();
    ctx.strokeStyle = "#c85b3d";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#c85b3d";
    ctx.beginPath();
    ctx.arc(start.x, start.y, 4, 0, Math.PI * 2);
    ctx.arc(end.x, end.y, 4, 0, Math.PI * 2);
    ctx.fill();

    this.drawTagPill(
      ctx,
      (start.x + end.x) * 0.5,
      (start.y + end.y) * 0.5 - 14,
      `${distMeters.toFixed(1)} m (${Math.round(distMeters * 3.28)} ft)`,
      season,
      true,
    );
    ctx.restore();
  }

  private drawExtrudedSides(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    zBottom: number,
    zTop: number,
    baseColor: string,
    sunDir: Vec3,
    season: DioramaSeasonConfig,
    inkColor: string,
    strokeWidth: number,
    texture: "plain" | "quay" | "stonewall" | "strata" = "plain",
  ) {
    for (let idx = 0; idx < ring.length; idx += 1) {
      const p1 = ring[idx];
      const p2 = ring[(idx + 1) % ring.length];
      const edgeX = p2.x - p1.x;
      const edgeY = p2.y - p1.y;
      const edgeLen = Math.hypot(edgeX, edgeY);
      if (edgeLen < 0.01) continue;
      const normal: Vec3 = { x: edgeY / edgeLen, y: -edgeX / edgeLen, z: 0 };
      if (dotVec3(normal, basis.forward) <= 0.01) continue;

      const shaded = shadeSurfaceColor(
        baseColor,
        normal,
        sunDir,
        season.ambientTint,
        season.ambientStrength,
      );
      this.fill3DFace(
        ctx,
        basis,
        [
          { x: p1.x, y: p1.y, z: zBottom },
          { x: p2.x, y: p2.y, z: zBottom },
          { x: p2.x, y: p2.y, z: zTop },
          { x: p1.x, y: p1.y, z: zTop },
        ],
        shaded,
        inkColor,
        strokeWidth,
      );

      if (texture !== "plain" && edgeLen * basis.scale > 14) {
        const heightSpan = Math.max(0.5, zTop - zBottom);
        const courses =
          texture === "strata"
            ? 3
            : Math.max(2, Math.min(5, Math.round(heightSpan / 1.45)));
        ctx.save();
        ctx.strokeStyle = inkColor;
        ctx.globalAlpha = texture === "strata" ? 0.14 : 0.22;
        ctx.lineWidth = 0.55;
        for (let row = 1; row < courses; row += 1) {
          const zLine = zBottom + (heightSpan * row) / courses;
          const sa = projectWorldToScreen(basis, p1.x, p1.y, zLine);
          const sb = projectWorldToScreen(basis, p2.x, p2.y, zLine);
          ctx.beginPath();
          ctx.moveTo(sa.x, sa.y);
          ctx.lineTo(sb.x, sb.y);
          ctx.stroke();
        }
        if (texture === "quay" || texture === "stonewall") {
          const bricks = Math.max(2, Math.min(18, Math.floor(edgeLen / 3.8)));
          for (let row = 0; row < courses; row += 1) {
            const zA = zBottom + (heightSpan * row) / courses;
            const zB = zBottom + (heightSpan * (row + 1)) / courses;
            const shift = (row % 2) * 0.5;
            for (let col = 1; col < bricks; col += 1) {
              const t = (col + shift) / bricks;
              if (t >= 0.98) continue;
              const wx = p1.x + edgeX * t;
              const wy = p1.y + edgeY * t;
              const sBot = projectWorldToScreen(basis, wx, wy, zA);
              const sTop = projectWorldToScreen(basis, wx, wy, zB);
              ctx.beginPath();
              ctx.moveTo(sBot.x, sBot.y);
              ctx.lineTo(sTop.x, sTop.y);
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }
    }
  }

  private traceWorldPolygon(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
  ) {
    ctx.beginPath();
    for (let idx = 0; idx < ring.length; idx += 1) {
      const pt = projectWorldToScreen(basis, ring[idx].x, ring[idx].y, elevation);
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
  }

  private fillWorldPolygon(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    ring: DioramaPoint2D[],
    elevation: number,
    fillStyle: string,
    strokeStyle: string | null,
    strokeWidth: number,
  ) {
    this.traceWorldPolygon(ctx, basis, ring, elevation);
    ctx.fillStyle = fillStyle;
    ctx.fill();
    if (strokeStyle && strokeWidth > 0) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  private fill3DFace(
    ctx: CanvasRenderingContext2D,
    basis: CameraBasis,
    vertices: Vec3[],
    fillStyle: string,
    strokeStyle: string | null,
    strokeWidth: number,
  ) {
    const wobble = this.opts.inkWobble;
    ctx.beginPath();
    for (let idx = 0; idx < vertices.length; idx += 1) {
      const vert = vertices[idx];
      const pt = projectWorldToScreen(basis, vert.x, vert.y, vert.z);
      const jitterX =
        wobble > 0.01
          ? (seededNoise(vert.x * 3.1 + vert.y * 5.7 + vert.z) - 0.5) * wobble
          : 0;
      const jitterY =
        wobble > 0.01
          ? (seededNoise(vert.x * 7.3 + vert.y * 2.1 + vert.z) - 0.5) * wobble
          : 0;
      if (idx === 0) ctx.moveTo(pt.x + jitterX, pt.y + jitterY);
      else ctx.lineTo(pt.x + jitterX, pt.y + jitterY);
    }
    ctx.closePath();
    ctx.fillStyle = fillStyle;
    ctx.fill();
    if (strokeStyle && strokeWidth > 0) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = strokeWidth;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  private hitTestItems(screenX: number, screenY: number): MapItem | null {
    for (let idx = this.hitTargets.length - 1; idx >= 0; idx -= 1) {
      const target = this.hitTargets[idx];
      const dist = Math.hypot(screenX - target.screenX, screenY - target.screenY);
      if (dist <= target.radius) {
        return target.item;
      }
    }
    return null;
  }

  private eventLocalCoords(
    event: PointerEvent | WheelEvent,
  ): { x: number; y: number } {
    if (this.projectedScreenPt) {
      return { x: this.projectedScreenPt.x, y: this.projectedScreenPt.y };
    }
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  private onPointerDown = (event: PointerEvent) => {
    if (this.paused) return;
    const scene = this.scene;
    const diorama = scene?.diorama;
    const basis = this.currentBasis;
    if (!scene || !diorama || !basis) return;

    if (!this.projectedScreenPt) {
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {}
    }
    const pt = this.eventLocalCoords(event);
    this.requestRender();

    if (event.button === 2 || event.button === 1 || this.opts.tool === "pan") {
      this.drag = {
        kind: "pan",
        startX: pt.x,
        startY: pt.y,
        targetX0: this.goalCamera.targetX,
        targetY0: this.goalCamera.targetY,
      };
      return;
    }

    const groundWorld = unprojectScreenToPlane(basis, pt.x, pt.y, 1.8);
    const groundZ = this.sampleElevation(groundWorld.x, groundWorld.y, diorama);

    if (this.opts.tool === "ping") {
      const coords = this.worldToItemCoords(
        groundWorld.x,
        groundWorld.y,
        scene,
        diorama,
      );
      this.callbacks.onPing(coords.x, coords.y);
      return;
    }

    if (this.opts.tool === "pin") {
      const coords = this.worldToItemCoords(
        groundWorld.x,
        groundWorld.y,
        scene,
        diorama,
      );
      this.callbacks.onAddPin(coords.x, coords.y);
      return;
    }

    if (this.opts.tool === "ruler") {
      const anchor = { x: groundWorld.x, y: groundWorld.y, z: groundZ };
      this.drag = { kind: "ruler", startWorld: anchor, endWorld: anchor };
      this.callbacks.onRulerReadout("0.0 m");
      return;
    }

    if (this.opts.tool === "select") {
      const hit = this.hitTestItems(pt.x, pt.y);
      if (hit) {
        const now = performance.now();
        if (
          hit.kind === "pin" &&
          this.lastPointerDownInfo &&
          this.lastPointerDownInfo.id === hit.id &&
          now - this.lastPointerDownInfo.time < 340
        ) {
          this.lastPointerDownInfo = null;
          this.callbacks.onActivatePin(hit);
          return;
        }
        this.lastPointerDownInfo = { id: hit.id, time: now };
        this.callbacks.onSelectIds([hit.id]);

        const itemWorld = this.itemToWorldCoords(hit.x, hit.y, scene, diorama);
        const elev = this.sampleElevation(itemWorld.x, itemWorld.y, diorama);
        const cursorWorld = unprojectScreenToPlane(basis, pt.x, pt.y, elev);
        this.drag = {
          kind: "move-item",
          itemId: hit.id,
          planeZ: elev,
          offsetWorldX: itemWorld.x - cursorWorld.x,
          offsetWorldY: itemWorld.y - cursorWorld.y,
          currentWorldX: itemWorld.x,
          currentWorldY: itemWorld.y,
          moved: false,
        };
        return;
      }
      this.callbacks.onSelectIds([]);
    }

    this.drag = {
      kind: "orbit",
      startX: pt.x,
      startY: pt.y,
      yaw0: this.goalCamera.yaw,
      pitch0: this.goalCamera.pitch,
    };
  };

  private onPointerMove = (event: PointerEvent) => {
    if (this.paused) return;
    if (this.externalInput && !this.projectedScreenPt) return;
    if (!this.drag || !this.currentBasis || !this.scene?.diorama) return;
    const pt = this.eventLocalCoords(event);
    const basis = this.currentBasis;
    const diorama = this.scene.diorama;
    this.requestRender();

    if (this.drag.kind === "orbit") {
      const dx = pt.x - this.drag.startX;
      const dy = pt.y - this.drag.startY;
      this.goalCamera.yaw = this.drag.yaw0 - dx * 0.42;
      this.goalCamera.pitch = Math.max(
        18,
        Math.min(76, this.drag.pitch0 + dy * 0.34),
      );
      return;
    }

    if (this.drag.kind === "pan") {
      const startW = unprojectScreenToPlane(
        basis,
        this.drag.startX,
        this.drag.startY,
        2,
      );
      const currW = unprojectScreenToPlane(basis, pt.x, pt.y, 2);
      const limit = diorama.plotSize * 0.42;
      this.goalCamera.targetX = Math.max(
        -limit,
        Math.min(limit, this.drag.targetX0 - (currW.x - startW.x)),
      );
      this.goalCamera.targetY = Math.max(
        -limit,
        Math.min(limit, this.drag.targetY0 - (currW.y - startW.y)),
      );
      return;
    }

    if (this.drag.kind === "move-item") {
      const cursorWorld = unprojectScreenToPlane(
        basis,
        pt.x,
        pt.y,
        this.drag.planeZ,
      );
      const half = diorama.plotSize * 0.5 - 4;
      this.drag.currentWorldX = Math.max(
        -half,
        Math.min(half, cursorWorld.x + this.drag.offsetWorldX),
      );
      this.drag.currentWorldY = Math.max(
        -half,
        Math.min(half, cursorWorld.y + this.drag.offsetWorldY),
      );
      this.drag.moved = true;
      return;
    }

    if (this.drag.kind === "ruler") {
      const cursorWorld = unprojectScreenToPlane(basis, pt.x, pt.y, 1.8);
      const elev = this.sampleElevation(cursorWorld.x, cursorWorld.y, diorama);
      this.drag.endWorld = { x: cursorWorld.x, y: cursorWorld.y, z: elev };
      const dist = Math.hypot(
        cursorWorld.x - this.drag.startWorld.x,
        cursorWorld.y - this.drag.startWorld.y,
      );
      this.callbacks.onRulerReadout(
        `${dist.toFixed(1)} m (${Math.round(dist * 3.28)} ft)`,
      );
    }
  };

  private onPointerUp = (event: PointerEvent) => {
    if (this.paused) return;
    if (this.externalInput && !this.projectedScreenPt) return;
    if (!this.projectedScreenPt) {
      try {
        if (this.canvas.hasPointerCapture(event.pointerId)) {
          this.canvas.releasePointerCapture(event.pointerId);
        }
      } catch {}
    }
    if (!this.drag || !this.scene?.diorama) {
      this.drag = null;
      return;
    }

    if (this.drag.kind === "move-item" && this.drag.moved) {
      const coords = this.worldToItemCoords(
        this.drag.currentWorldX,
        this.drag.currentWorldY,
        this.scene,
        this.scene.diorama,
      );
      this.callbacks.onMoveItems([
        { id: this.drag.itemId, x: coords.x, y: coords.y },
      ]);
    }
    if (this.drag.kind === "ruler") {
      this.callbacks.onRulerReadout(null);
    }
    this.drag = null;
    this.requestRender();
  };

  private onWheel = (event: WheelEvent) => {
    if (this.paused) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 0.89;
    this.zoomBy(factor);
  };

  private onContextMenu = (event: MouseEvent) => {
    if (this.paused) return;
    event.preventDefault();
  };

  private onDoubleClick = (event: MouseEvent) => {
    if (this.paused) return;
    const pt = this.eventLocalCoords(event as unknown as PointerEvent);
    if (this.hitTestItems(pt.x, pt.y)) return;
    this.resetCamera();
  };

  private attachEvents() {
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("pointercancel", this.onPointerUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    this.canvas.addEventListener("dblclick", this.onDoubleClick);
  }

  private detachEvents() {
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    this.canvas.removeEventListener("dblclick", this.onDoubleClick);
  }
}
