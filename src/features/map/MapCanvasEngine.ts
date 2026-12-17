import {
  cellToWorld,
  isHexGrid,
  measurePolyline,
  measureSegmentCells,
  snapWorldToGrid,
  tokenWorldRadius,
  worldToCell,
  type Point2D,
} from "./gridMath.ts";
import {
  calibrateSquareGrid,
  normalizeCalibrationCells,
  type GridCalibrationState,
} from "./gridCalibration.ts";
import {
  PinchZoomTracker,
  computeAnchoredViewportTransform,
} from "../../lib/input/pinchZoomTracker.ts";
import {
  getTextureCopySecurityErrorCount,
  registerTacticalMapDiagnostics,
  type TacticalMapDiagnosticsSlice,
} from "../../lib/diagnosticsRegistry.ts";
import type {
  AoEKind,
  DrawingItem,
  MapItem,
  MapGridConfig,
  MapPing,
  MapScene,
  MapTool,
  PinItem,
  TokenItem,
} from "./types";

const SQRT3 = Math.sqrt(3);
const DIRECT_URL_PATTERN = /^(?:data:|blob:|https?:\/\/|\/)/i;

function createEngineEntityId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const rand = Math.floor(Math.random() * 16);
    const value = ch === "x" ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

export interface MapEngineOptions {
  isGm: boolean;
  playerPreview: boolean;
  gmOpacity: number;
  snapToGrid: boolean;
  tool: MapTool;
  drawColor: string;
  selectedIds: string[];
  senderName: string;
}

export interface MapInteractionGuard {
  userId: string;
  canMoveOwnToken: boolean;
  canMoveAnyToken: boolean;
  canAuthorMap: boolean;
  isMobileTouch: boolean;
  onBlockedTokenDrag?: (reason: string) => void;
}

export interface MapEngineCallbacks {
  onSelectIds: (ids: string[]) => void;
  onMoveItems: (updates: Array<{ id: string; x: number; y: number }>) => void;
  onTokenDragPreview?: (tokenId: string, x: number, y: number) => void;
  onAddDrawing: (item: DrawingItem) => void;
  onAddPin: (x: number, y: number) => void;
  onAddFog: (mode: "reveal" | "cover", a: Point2D, b: Point2D) => void;
  onPing: (x: number, y: number) => void;
  onGridCalibrate: (patch: Partial<MapGridConfig>) => void;
  onCalibrationChange?: (state: GridCalibrationState | null) => void;
  onActivatePin: (pin: PinItem) => void;
  onRulerReadout: (text: string | null) => void;
  onZoomChange: (zoomPercent: number) => void;
  onFrameRendered?: (canvas: HTMLCanvasElement) => void;
  resolveImageUrl?: (storagePath: string) => Promise<string>;
  onImageLoadError?: (storagePath: string) => Promise<string | null>;
  registerDiagnostics?: boolean;
  maxImageCacheEntries?: number;
}

export class MapCanvasEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private callbacks: MapEngineCallbacks;

  private scene: MapScene | null = null;
  private pings: MapPing[] = [];
  private opts: MapEngineOptions = {
    isGm: true,
    playerPreview: false,
    gmOpacity: 0,
    snapToGrid: true,
    tool: "select",
    drawColor: "#e6a838",
    selectedIds: [],
    senderName: "守秘人",
  };

  // Viewport transform: screen = world * scale + (tx, ty)
  private tx = 0;
  private ty = 0;
  private scale = 1;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;

  // Image & Tile LRU cache
  private imageCache = new Map<string, HTMLImageElement | "loading" | "error">();
  private retriedImageKeys = new Set<string>();
  private imageErrorCount = 0;
  private imageCacheGeneration = 0;
  private tileCache = new Map<string, HTMLImageElement | "loading" | "error">();
  private tileOrder: string[] = [];
  private maxTiles = 56;
  private remoteTokenPreviews: Record<string, Point2D> = {};

  // Ephemeral interaction state
  private spaceDown = false;
  private guard: MapInteractionGuard = {
    userId: "",
    canMoveOwnToken: true,
    canMoveAnyToken: true,
    canAuthorMap: true,
    isMobileTouch: false,
  };
  private pinchTracker: PinchZoomTracker;
  private holdTimer: number | null = null;
  private lastBlockedNotice: string | null = null;
  private unregisterDiagnostics: (() => void) | null = null;
  private drag:
    | null
    | { kind: "pan"; sx: number; sy: number; tx0: number; ty0: number }
    | {
        kind: "pending-touch-token";
        pointerId: number;
        tokenId: string;
        startScr: Point2D;
        curScr: Point2D;
        startWorld: Point2D;
        origin: Point2D;
      }
    | {
        kind: "move";
        startWorld: Point2D;
        origins: Map<string, Point2D>;
        previewOffsets: Map<string, Point2D>;
        moved: boolean;
        isTouch?: boolean;
      }
    | { kind: "box"; startWorld: Point2D; curWorld: Point2D }
    | { kind: "ruler"; points: Point2D[]; curWorld: Point2D }
    | { kind: "draw-freehand"; points: Point2D[] }
    | { kind: "draw-shape"; startWorld: Point2D; curWorld: Point2D }
    | { kind: "fog"; mode: "reveal" | "cover"; a: Point2D; b: Point2D }
    | {
        kind: "calibrate-move" | "calibrate-resize";
        startWorld: Point2D;
        offX0: number;
        offY0: number;
        size0: number;
      } = null;

  private hoveredPinId: string | null = null;
  private rafId = 0;
  private dirty = true;
  private paused = false;
  private disposed = false;
  private externalInput = false;
  private projectedScreenPt: Point2D | null = null;
  private calibration: GridCalibrationState | null = null;
  private calibrationPointer: Point2D | null = null;
  private resizeObserver: ResizeObserver;

  constructor(canvas: HTMLCanvasElement, callbacks: MapEngineCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true })!;
    this.fogCanvas = document.createElement("canvas");
    this.fogCtx = this.fogCanvas.getContext("2d")!;
    this.callbacks = callbacks;
    this.pinchTracker = new PinchZoomTracker({
      onPinchStart: () => {
        this.cancelActiveInteraction();
      },
    });
    if (callbacks.registerDiagnostics !== false) {
      this.unregisterDiagnostics = registerTacticalMapDiagnostics(() =>
        this.buildDiagnosticsSlice(),
      );
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();
    this.bindEvents();
    this.loop();
  }

  private bindEvents() {
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointerleave", this.onPointerLeave);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerCancel);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.canvas.addEventListener("dblclick", this.onDoubleClick);
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
  }

  public setInteractionGuard(guard: Partial<MapInteractionGuard>) {
    this.guard = { ...this.guard, ...guard };
    this.evictLruImages();
  }

  private clearHoldTimer() {
    if (this.holdTimer !== null) {
      globalThis.clearTimeout(this.holdTimer);
      this.holdTimer = null;
    }
  }

  private cancelActiveInteraction() {
    this.clearHoldTimer();
    if (this.drag) {
      this.drag = null;
      this.callbacks.onRulerReadout(null);
      this.dirty = true;
    }
  }

  private isOwnToken(token: TokenItem): boolean {
    if (!this.guard.userId) return false;
    return Boolean(token.ownerUserId && token.ownerUserId === this.guard.userId);
  }

  private canMoveItem(item: MapItem): { allowed: boolean; reason?: string } {
    if (item.locked) {
      return { allowed: false, reason: "该元素已锁定" };
    }
    if (item.kind === "token") {
      if (this.guard.canMoveAnyToken) return { allowed: true };
      if (this.guard.canMoveOwnToken && this.isOwnToken(item)) {
        return { allowed: true };
      }
      return { allowed: false, reason: "该棋子未分配给你" };
    }
    if (this.guard.canAuthorMap || this.guard.canMoveAnyToken) {
      return { allowed: true };
    }
    return { allowed: false, reason: "当前仅可移动自己的棋子" };
  }

  public getMaxImageCacheEntries(): number {
    if (
      typeof this.callbacks.maxImageCacheEntries === "number" &&
      this.callbacks.maxImageCacheEntries > 0
    ) {
      return Math.floor(this.callbacks.maxImageCacheEntries);
    }
    return this.guard.isMobileTouch ? 2 : 4;
  }

  public getImageCacheKeys(): string[] {
    const keys: string[] = [];
    for (const [key, value] of this.imageCache.entries()) {
      if (value !== "loading" && value !== "error") {
        keys.push(key);
      }
    }
    return keys;
  }

  public getImageErrorCount(): number {
    return this.imageErrorCount;
  }

  public clearImageCache() {
    this.imageCacheGeneration += 1;
    for (const value of this.imageCache.values()) {
      if (value !== "loading" && value !== "error") {
        try {
          value.src = "";
        } catch {
          // Ignore release failures in synthetic DOM environments
        }
      }
    }
    this.imageCache.clear();
    this.retriedImageKeys.clear();
    this.dirty = true;
  }

  private evictLruImages() {
    const maxEntries = this.getMaxImageCacheEntries();
    const loadedKeys: string[] = [];
    for (const [key, value] of this.imageCache.entries()) {
      if (value !== "loading" && value !== "error") {
        loadedKeys.push(key);
      }
    }
    let overflow = loadedKeys.length - maxEntries;
    for (let idx = 0; idx < loadedKeys.length && overflow > 0; idx++) {
      const oldestKey = loadedKeys[idx];
      const oldestVal = this.imageCache.get(oldestKey);
      if (oldestVal && oldestVal !== "loading" && oldestVal !== "error") {
        try {
          oldestVal.src = "";
        } catch {
          // Ignore release failures
        }
      }
      this.imageCache.delete(oldestKey);
      overflow -= 1;
    }
  }

  public setRemoteTokenPreviews(previews: Record<string, Point2D>) {
    this.remoteTokenPreviews = previews;
    this.dirty = true;
  }

  public getCanvasDiagnostics(): Partial<TacticalMapDiagnosticsSlice> {
    const gmView = this.isEffectiveGmView();
    let loadedCount = 0;
    for (const value of this.imageCache.values()) {
      if (value !== "loading" && value !== "error") loadedCount += 1;
    }
    const tokens = (this.scene?.items ?? [])
      .filter(
        (item): item is TokenItem =>
          item.kind === "token" && (!item.hidden || gmView),
      )
      .map((token) => ({
        id: token.id,
        label: token.label,
        faction: token.faction,
        ownerUserId: token.ownerUserId ?? null,
        x: Math.round(token.x * 100) / 100,
        y: Math.round(token.y * 100) / 100,
        screenX: Math.round((token.x * this.scale + this.tx) * 100) / 100,
        screenY: Math.round((token.y * this.scale + this.ty) * 100) / 100,
      }));
    return {
      imageCacheSize: loadedCount,
      imageErrorCount: this.imageErrorCount,
      viewport: {
        scale: Math.round(this.scale * 1000) / 1000,
        tx: Math.round(this.tx * 100) / 100,
        ty: Math.round(this.ty * 100) / 100,
        cssW: this.cssW,
        cssH: this.cssH,
      },
      tokens,
      lastBlockedNotice: this.lastBlockedNotice,
    };
  }

  private buildDiagnosticsSlice(): TacticalMapDiagnosticsSlice {
    const canvasDiag = this.getCanvasDiagnostics();
    return {
      activeSceneId: this.scene?.id ?? null,
      repositoryMode: "local",
      bodyRev: 0,
      tokensRev: 0,
      pendingMoveCount: 0,
      imageCacheSize: canvasDiag.imageCacheSize ?? 0,
      imageErrorCount: canvasDiag.imageErrorCount ?? 0,
      textureCopySecurityErrorCount: getTextureCopySecurityErrorCount(),
      authDeniedCount: 0,
      viewport: canvasDiag.viewport,
      tokens: canvasDiag.tokens,
      lastBlockedNotice: canvasDiag.lastBlockedNotice ?? null,
    };
  }

  private handleResize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const prevW = this.cssW;
    const prevH = this.cssH;
    this.cssW = Math.max(1, Math.round(rect.width));
    this.cssH = Math.max(1, Math.round(rect.height));
    const maxDimDpr = 2048 / Math.max(1, this.cssW, this.cssH);
    this.dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1, maxDimDpr));
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.fogCanvas.width = this.canvas.width;
    this.fogCanvas.height = this.canvas.height;
    if (prevW > 1 && prevH > 1) {
      this.tx += (this.cssW - prevW) * 0.5;
      this.ty += (this.cssH - prevH) * 0.5;
    } else if (this.scene) {
      this.fitToScreen();
    }
    this.dirty = true;
  }

  public setPaused(paused: boolean) {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.spaceDown = false;
      this.cancelActiveInteraction();
      this.pinchTracker.reset();
      this.hoveredPinId = null;
      this.projectedScreenPt = null;
      this.calibrationPointer = null;
      this.callbacks.onRulerReadout(null);
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      return;
    }
    this.handleResize();
    this.dirty = true;
    this.render();
    this.dirty = false;
    if (!this.rafId) {
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  public setExternalInput(enabled: boolean) {
    this.externalInput = enabled;
    if (!enabled) {
      this.projectedScreenPt = null;
    }
    this.dirty = true;
  }

  public screenToMapFromUv(u: number, v: number): Point2D {
    return this.screenToWorld(u * this.cssW, v * this.cssH);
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
      } else if (type === "pointerup") {
        this.onPointerUp(event as PointerEvent);
      } else if (type === "pointercancel") {
        this.onPointerCancel(event as PointerEvent);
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

  private tryCapturePointer(pointerId: number) {
    if (this.projectedScreenPt) return;
    try {
      this.canvas.setPointerCapture(pointerId);
    } catch {}
  }

  public setScene(scene: MapScene | null, refit = false) {
    if (!scene) {
      this.scene = null;
      this.drag = null;
      this.clearCalibration();
      this.callbacks.onRulerReadout(null);
      this.dirty = true;
      if (!this.paused) {
        this.render();
        this.dirty = false;
      }
      return;
    }
    const changed = !this.scene || this.scene.id !== scene.id;
    this.scene = scene;
    const playerKey = scene.playerImagePath || scene.playerSrc;
    if (playerKey) this.ensureImage(playerKey, scene.playerSrc);
    const gmKey = scene.gmImagePath || scene.gmSrc;
    if (gmKey) this.ensureImage(gmKey, scene.gmSrc);
    if (changed || refit) {
      this.drag = null;
      this.clearCalibration();
      if (this.opts.tool === "grid-calibrate") this.restartCalibration();
      this.callbacks.onRulerReadout(null);
      this.fitToScreen();
    }
    this.dirty = true;
  }

  public setPings(pings: MapPing[]) {
    this.pings = pings;
    this.dirty = true;
  }

  public setOptions(patch: Partial<MapEngineOptions>) {
    const previousTool = this.opts.tool;
    Object.assign(this.opts, patch);
    if (previousTool !== this.opts.tool) {
      this.drag = null;
      if (this.opts.tool === "grid-calibrate") this.restartCalibration();
      else this.clearCalibration();
    }
    this.dirty = true;
  }

  private clearCalibration() {
    this.calibration = null;
    this.calibrationPointer = null;
    this.callbacks.onCalibrationChange?.(null);
    this.dirty = true;
  }

  private publishCalibration() {
    this.callbacks.onCalibrationChange?.(this.calibration ? { ...this.calibration } : null);
    this.dirty = true;
  }

  public restartCalibration() {
    if (!this.scene || this.opts.tool !== "grid-calibrate") return;
    this.calibration = {
      mode: isHexGrid(this.scene.grid.type) ? "manual" : "points",
      cells: this.calibration?.cells ?? 5,
      start: null,
      end: null,
      grid: null,
      error: null,
    };
    this.calibrationPointer = null;
    this.drag = null;
    this.publishCalibration();
  }

  public setCalibrationCells(cells: number) {
    if (!this.calibration) return;
    this.calibration = { ...this.calibration, cells: normalizeCalibrationCells(cells) };
    if (this.calibration.start && this.calibration.end && this.scene) {
      const result = calibrateSquareGrid(
        this.calibration.start, this.calibration.end, this.calibration.cells, this.scene.grid,
      );
      this.calibration = { ...this.calibration, ...result };
    }
    this.publishCalibration();
  }

  public setCalibrationMode(mode: GridCalibrationState["mode"]) {
    if (!this.calibration || !this.scene) return;
    if (mode === "points" && isHexGrid((this.calibration.grid ?? this.scene.grid).type)) return;
    this.calibration = { ...this.calibration, mode, start: null, end: null, error: null };
    this.calibrationPointer = null;
    this.drag = null;
    this.publishCalibration();
  }

  public previewCalibrationGrid(patch: Partial<MapGridConfig>) {
    if (!this.calibration || !this.scene) return;
    this.calibration = {
      ...this.calibration,
      mode: "manual",
      grid: { ...(this.calibration.grid ?? this.scene.grid), ...patch },
      start: null,
      end: null,
      error: null,
    };
    this.publishCalibration();
  }

  public confirmCalibration(): boolean {
    if (!this.calibration?.grid || !this.opts.isGm || this.paused) return false;
    this.callbacks.onGridCalibrate({ ...this.calibration.grid });
    this.clearCalibration();
    return true;
  }

  public cancelCalibration() {
    this.drag = null;
    this.clearCalibration();
  }

  public hideCalibrationPointer() {
    if (!this.calibrationPointer) return;
    this.calibrationPointer = null;
    this.dirty = true;
  }

  private pickCalibrationPoint(point: Point2D) {
    if (!this.calibration || !this.scene || !this.opts.isGm) return;
    if (point.x < 0 || point.y < 0 || point.x > this.scene.width || point.y > this.scene.height) {
      this.calibration = { ...this.calibration, error: "请在地图图片范围内点选交点。" };
    } else if (!this.calibration.start || this.calibration.grid) {
      this.calibration = { ...this.calibration, start: point, end: null, grid: null, error: null };
    } else {
      const result = calibrateSquareGrid(this.calibration.start, point, this.calibration.cells, this.scene.grid);
      this.calibration = { ...this.calibration, end: point, ...result };
    }
    this.publishCalibration();
  }

  private onPointerLeave = () => {
    if (this.externalInput) return;
    this.hideCalibrationPointer();
  };

  public fitToScreen() {
    if (!this.scene) return;
    const padX = 56;
    const padTop = 76;
    const padBottom = 86;
    const availW = Math.max(120, this.cssW - padX * 2);
    const availH = Math.max(120, this.cssH - padTop - padBottom);
    const s = Math.min(availW / this.scene.width, availH / this.scene.height);
    this.scale = Math.max(0.08, Math.min(4, s));
    this.tx = (this.cssW - this.scene.width * this.scale) * 0.5;
    this.ty = padTop + (availH - this.scene.height * this.scale) * 0.5;
    this.callbacks.onZoomChange(Math.round(this.scale * 100));
    this.dirty = true;
  }

  public zoomBy(factor: number, cx = this.cssW * 0.5, cy = this.cssH * 0.5) {
    const nextScale = Math.max(0.08, Math.min(5.0, this.scale * factor));
    const ratio = nextScale / this.scale;
    this.tx = cx - (cx - this.tx) * ratio;
    this.ty = cy - (cy - this.ty) * ratio;
    this.scale = nextScale;
    this.callbacks.onZoomChange(Math.round(this.scale * 100));
    this.dirty = true;
  }

  public getViewportCenterWorld(): Point2D {
    return this.screenToWorld(this.cssW * 0.5, this.cssH * 0.5);
  }

  public clientToWorld(clientX: number, clientY: number): Point2D {
    const scr = this.eventToScreen({ clientX, clientY });
    return this.screenToWorld(scr.x, scr.y);
  }

  public focusWorldPoint(x: number, y: number, minScale = 0.75) {
    const targetScale = Math.max(this.scale, Math.min(2.2, minScale));
    this.scale = targetScale;
    this.tx = this.cssW * 0.5 - x * this.scale;
    this.ty = this.cssH * 0.5 - y * this.scale;
    this.callbacks.onZoomChange(Math.round(this.scale * 100));
    this.dirty = true;
  }

  private screenToWorld(sx: number, sy: number): Point2D {
    return {
      x: (sx - this.tx) / this.scale,
      y: (sy - this.ty) / this.scale,
    };
  }

  private eventToScreen(e: { clientX: number; clientY: number }): Point2D {
    if (this.projectedScreenPt) {
      return { x: this.projectedScreenPt.x, y: this.projectedScreenPt.y };
    }
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private attachImageElement(
    cacheKey: string,
    url: string,
    generation: number,
    isRetry: boolean,
  ) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      if (this.disposed || generation !== this.imageCacheGeneration) return;
      this.imageCache.delete(cacheKey);
      this.imageCache.set(cacheKey, img);
      this.evictLruImages();
      this.dirty = true;
    };
    img.onerror = () => {
      if (this.disposed || generation !== this.imageCacheGeneration) return;
      if (
        !isRetry &&
        !this.retriedImageKeys.has(cacheKey) &&
        this.callbacks.onImageLoadError
      ) {
        this.retriedImageKeys.add(cacheKey);
        void this.callbacks
          .onImageLoadError(cacheKey)
          .then((freshUrl) => {
            if (this.disposed || generation !== this.imageCacheGeneration) return;
            if (freshUrl) {
              this.attachImageElement(cacheKey, freshUrl, generation, true);
              return;
            }
            this.imageCache.set(cacheKey, "error");
            this.imageErrorCount += 1;
            this.dirty = true;
          })
          .catch(() => {
            if (this.disposed || generation !== this.imageCacheGeneration) return;
            this.imageCache.set(cacheKey, "error");
            this.imageErrorCount += 1;
            this.dirty = true;
          });
        return;
      }
      this.imageCache.set(cacheKey, "error");
      this.imageErrorCount += 1;
      this.dirty = true;
    };
    img.src = url;
  }

  private ensureImage(
    storagePath: string,
    fallbackUrl?: string,
  ): HTMLImageElement | null {
    const cacheKey = storagePath || fallbackUrl || "";
    if (!cacheKey) return null;
    const existing = this.imageCache.get(cacheKey);
    if (existing && existing !== "loading" && existing !== "error") {
      // Touch LRU recency
      this.imageCache.delete(cacheKey);
      this.imageCache.set(cacheKey, existing);
      return existing;
    }
    if (existing === "loading" || existing === "error") return null;
    this.imageCache.set(cacheKey, "loading");
    const generation = this.imageCacheGeneration;

    if (DIRECT_URL_PATTERN.test(cacheKey)) {
      this.attachImageElement(cacheKey, cacheKey, generation, false);
      return null;
    }
    if (fallbackUrl && DIRECT_URL_PATTERN.test(fallbackUrl)) {
      this.attachImageElement(cacheKey, fallbackUrl, generation, false);
      return null;
    }
    if (this.callbacks.resolveImageUrl) {
      void this.callbacks
        .resolveImageUrl(cacheKey)
        .then((resolvedUrl) => {
          if (this.disposed || generation !== this.imageCacheGeneration) return;
          if (!resolvedUrl) {
            this.imageCache.set(cacheKey, "error");
            this.imageErrorCount += 1;
            this.dirty = true;
            return;
          }
          this.attachImageElement(cacheKey, resolvedUrl, generation, false);
        })
        .catch(() => {
          if (this.disposed || generation !== this.imageCacheGeneration) return;
          this.imageCache.set(cacheKey, "error");
          this.imageErrorCount += 1;
          this.dirty = true;
        });
      return null;
    }
    this.attachImageElement(cacheKey, cacheKey, generation, false);
    return null;
  }

  private ensureTile(key: string, url: string): HTMLImageElement | null {
    const existing = this.tileCache.get(key);
    if (existing && existing !== "loading" && existing !== "error") return existing;
    if (existing === "loading" || existing === "error") return null;
    this.tileCache.set(key, "loading");
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      this.tileCache.set(key, img);
      this.tileOrder.push(key);
      while (this.tileOrder.length > this.maxTiles) {
        const oldest = this.tileOrder.shift();
        if (oldest) this.tileCache.delete(oldest);
      }
      this.dirty = true;
    };
    img.onerror = () => {
      this.tileCache.set(key, "error");
    };
    img.src = url;
    return null;
  }

  private isEffectiveGmView(): boolean {
    return this.opts.isGm && !this.opts.playerPreview;
  }

  private hitTestItem(w: Point2D): MapItem | null {
    if (!this.scene) return null;
    const gmView = this.isEffectiveGmView();
    // Check pins first (top layer)
    for (let i = this.scene.items.length - 1; i >= 0; i--) {
      const it = this.scene.items[i];
      if (it.kind !== "pin") continue;
      if (it.hidden && !gmView) continue;
      const r = Math.max(18 / this.scale, 18);
      if (Math.hypot(w.x - it.x, w.y - it.y) <= r) return it;
    }
    // Check tokens
    for (let i = this.scene.items.length - 1; i >= 0; i--) {
      const it = this.scene.items[i];
      if (it.kind !== "token") continue;
      if (it.hidden && !gmView) continue;
      const r = tokenWorldRadius(it.size, this.scene.grid);
      if (Math.hypot(w.x - it.x, w.y - it.y) <= Math.max(r, 16 / this.scale)) {
        return it;
      }
    }
    // Check drawings / AoEs
    for (let i = this.scene.items.length - 1; i >= 0; i--) {
      const it = this.scene.items[i];
      if (it.kind !== "drawing") continue;
      if (this.hitDrawing(it, w)) return it;
    }
    return null;
  }

  private hitDrawing(d: DrawingItem, w: Point2D): boolean {
    const tol = Math.max(12 / this.scale, 10);
    if (d.shape === "freehand" && d.points?.length) {
      for (const p of d.points) {
        if (Math.hypot(w.x - p.x, w.y - p.y) <= tol) return true;
      }
      return false;
    }
    const x2 = d.x2 ?? d.x;
    const y2 = d.y2 ?? d.y;
    if (d.shape === "rect") {
      const minX = Math.min(d.x, x2) - tol;
      const maxX = Math.max(d.x, x2) + tol;
      const minY = Math.min(d.y, y2) - tol;
      const maxY = Math.max(d.y, y2) + tol;
      return w.x >= minX && w.x <= maxX && w.y >= minY && w.y <= maxY;
    }
    if (d.shape === "circle" || (d.shape === "aoe" && (d.aoeKind === "blast" || d.aoeKind === "burst"))) {
      const r = Math.hypot(x2 - d.x, y2 - d.y);
      return Math.hypot(w.x - d.x, w.y - d.y) <= r + tol;
    }
    // Line / Cone bounding hit
    const dist = Math.hypot(x2 - d.x, y2 - d.y);
    const dw = Math.hypot(w.x - d.x, w.y - d.y);
    return dw <= dist + tol && dw >= 0;
  }

  private getCalibrationBox(): { x: number; y: number; w: number; h: number } | null {
    if (!this.scene) return null;
    const grid = this.calibration?.grid ?? this.scene.grid;
    if (grid.type === "none") return null;
    const s = Math.max(12, grid.sizePx);
    const cols = 4;
    const rows = 4;
    const cellH = isHexGrid(grid.type) ? (s / SQRT3) * 1.5 : s;
    // Place calibration box near center of map, snapped to grid origin
    const centerCol = Math.max(
      0,
      Math.floor((this.scene.width * 0.5 - grid.offsetX) / s) - 2,
    );
    const centerRow = Math.max(
      0,
      Math.floor((this.scene.height * 0.5 - grid.offsetY) / cellH) - 2,
    );
    return {
      x: grid.offsetX + centerCol * s,
      y: grid.offsetY + centerRow * cellH,
      w: cols * s,
      h: rows * cellH,
    };
  }

  private onPointerDown = (e: PointerEvent) => {
    if (this.paused || !this.scene) return;
    const scr = this.eventToScreen(e);
    const w = this.screenToWorld(scr.x, scr.y);
    const isTouchLike =
      e.pointerType === "touch" ||
      (this.guard.isMobileTouch && e.pointerType !== "mouse");

    if (!this.projectedScreenPt && (e.pointerType === "touch" || e.button === 0)) {
      const pinch = this.pinchTracker.onPointerDown(e.pointerId, scr.x, scr.y);
      if (pinch.ignored || pinch.active) {
        this.tryCapturePointer(e.pointerId);
        return;
      }
    }

    // Middle button, Pan tool, or Space+Left -> pan viewport
    if (
      e.button === 1 ||
      (e.button === 0 && (this.spaceDown || this.opts.tool === "pan"))
    ) {
      this.drag = { kind: "pan", sx: scr.x, sy: scr.y, tx0: this.tx, ty0: this.ty };
      this.tryCapturePointer(e.pointerId);
      return;
    }

    // Right click: add waypoint if measuring, or quick Ping if Shift+RightClick, else pan
    if (e.button === 2) {
      if (this.drag?.kind === "ruler") {
        this.drag.points.push({ ...this.drag.curWorld });
        this.dirty = true;
        return;
      }
      if (e.shiftKey) {
        this.callbacks.onPing(w.x, w.y);
        return;
      }
      this.drag = { kind: "pan", sx: scr.x, sy: scr.y, tx0: this.tx, ty0: this.ty };
      this.tryCapturePointer(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    const tool = this.opts.tool;

    if (tool === "ping") {
      this.callbacks.onPing(w.x, w.y);
      return;
    }

    if (tool === "pin") {
      this.callbacks.onAddPin(w.x, w.y);
      return;
    }

    if (tool === "grid-calibrate") {
      if (!this.opts.isGm) return;
      if (this.calibration?.mode === "points") {
        this.pickCalibrationPoint(w);
        return;
      }
      const grid = this.calibration?.grid ?? this.scene.grid;
      const box = this.getCalibrationBox();
      if (box) {
        const handleDist = Math.hypot(w.x - (box.x + box.w), w.y - (box.y + box.h));
        if (handleDist <= Math.max(22 / this.scale, 18)) {
          this.drag = {
            kind: "calibrate-resize",
            startWorld: w,
            offX0: grid.offsetX,
            offY0: grid.offsetY,
            size0: grid.sizePx,
          };
          this.tryCapturePointer(e.pointerId);
          return;
        }
        if (w.x >= box.x && w.x <= box.x + box.w && w.y >= box.y && w.y <= box.y + box.h) {
          this.drag = {
            kind: "calibrate-move",
            startWorld: w,
            offX0: grid.offsetX,
            offY0: grid.offsetY,
            size0: grid.sizePx,
          };
          this.tryCapturePointer(e.pointerId);
          return;
        }
      }
      this.drag = { kind: "pan", sx: scr.x, sy: scr.y, tx0: this.tx, ty0: this.ty };
      this.tryCapturePointer(e.pointerId);
      return;
    }

    if (tool === "ruler") {
      const start =
        this.opts.snapToGrid && !e.altKey
          ? snapWorldToGrid(w.x, w.y, this.scene.grid, 1)
          : w;
      this.drag = { kind: "ruler", points: [start], curWorld: start };
      this.callbacks.onRulerReadout(`0 ${this.scene.grid.unitLabel}`);
      this.tryCapturePointer(e.pointerId);
      this.dirty = true;
      return;
    }

    if (tool === "draw-freehand") {
      this.drag = { kind: "draw-freehand", points: [w] };
      this.tryCapturePointer(e.pointerId);
      this.dirty = true;
      return;
    }

    if (
      tool === "draw-rect" ||
      tool === "draw-circle" ||
      tool.startsWith("aoe-")
    ) {
      const start =
        this.opts.snapToGrid && !e.altKey && tool.startsWith("aoe-")
          ? snapWorldToGrid(w.x, w.y, this.scene.grid, 1)
          : w;
      this.drag = { kind: "draw-shape", startWorld: start, curWorld: start };
      this.tryCapturePointer(e.pointerId);
      this.dirty = true;
      return;
    }

    if (tool === "fog-reveal" || tool === "fog-cover") {
      this.drag = {
        kind: "fog",
        mode: tool === "fog-reveal" ? "reveal" : "cover",
        a: w,
        b: w,
      };
      this.tryCapturePointer(e.pointerId);
      this.dirty = true;
      return;
    }

    // Select tool
    const hit = this.hitTestItem(w);
    if (hit) {
      const movePerm = this.canMoveItem(hit);
      if (isTouchLike || this.guard.isMobileTouch) {
        if (!movePerm.allowed) {
          if (hit.kind === "token") {
            const reason = movePerm.reason ?? "该棋子未分配给你";
            this.lastBlockedNotice = reason;
            this.guard.onBlockedTokenDrag?.(reason);
          }
          this.drag = {
            kind: "pan",
            sx: scr.x,
            sy: scr.y,
            tx0: this.tx,
            ty0: this.ty,
          };
          this.tryCapturePointer(e.pointerId);
          this.dirty = true;
          return;
        }
        if (hit.kind === "token") {
          const alreadySelected = this.opts.selectedIds.includes(hit.id);
          if (alreadySelected) {
            const origins = new Map<string, Point2D>([
              [hit.id, { x: hit.x, y: hit.y }],
            ]);
            this.drag = {
              kind: "move",
              startWorld: w,
              origins,
              previewOffsets: new Map(),
              moved: false,
              isTouch: true,
            };
            this.tryCapturePointer(e.pointerId);
            this.dirty = true;
            return;
          }
          this.clearHoldTimer();
          const pointerId = e.pointerId;
          const tokenId = hit.id;
          const origin = { x: hit.x, y: hit.y };
          this.drag = {
            kind: "pending-touch-token",
            pointerId,
            tokenId,
            startScr: scr,
            curScr: scr,
            startWorld: w,
            origin,
          };
          this.tryCapturePointer(pointerId);
          this.holdTimer = globalThis.setTimeout(() => {
            this.holdTimer = null;
            if (
              this.drag?.kind !== "pending-touch-token" ||
              this.drag.pointerId !== pointerId ||
              this.drag.tokenId !== tokenId
            ) {
              return;
            }
            this.opts.selectedIds = [tokenId];
            this.callbacks.onSelectIds([tokenId]);
            this.drag = {
              kind: "move",
              startWorld: this.drag.startWorld,
              origins: new Map([[tokenId, origin]]),
              previewOffsets: new Map(),
              moved: false,
              isTouch: true,
            };
            this.dirty = true;
          }, 180) as unknown as number;
          this.dirty = true;
          return;
        }
      }

      let nextSelected = this.opts.selectedIds;
      if (e.shiftKey) {
        nextSelected = nextSelected.includes(hit.id)
          ? nextSelected.filter((id) => id !== hit.id)
          : [...nextSelected, hit.id];
      } else if (!nextSelected.includes(hit.id)) {
        nextSelected = [hit.id];
      }
      this.opts.selectedIds = nextSelected;
      this.callbacks.onSelectIds(nextSelected);

      if (movePerm.allowed) {
        const origins = new Map<string, Point2D>();
        for (const id of nextSelected) {
          const item = this.scene.items.find((it) => it.id === id);
          if (item && this.canMoveItem(item).allowed) {
            origins.set(id, { x: item.x, y: item.y });
          }
        }
        this.drag = {
          kind: "move",
          startWorld: w,
          origins,
          previewOffsets: new Map(),
          moved: false,
          isTouch: isTouchLike,
        };
        this.tryCapturePointer(e.pointerId);
      } else if (hit.kind === "token") {
        const reason = movePerm.reason ?? "该棋子未分配给你";
        this.lastBlockedNotice = reason;
        this.guard.onBlockedTokenDrag?.(reason);
      }
      this.dirty = true;
    } else {
      if (!e.shiftKey) {
        this.opts.selectedIds = [];
        this.callbacks.onSelectIds([]);
      }
      // Drag empty space with Shift = marquee box select; otherwise pan smoothly like Owlbear!
      if (e.shiftKey) {
        this.drag = { kind: "box", startWorld: w, curWorld: w };
      } else {
        this.drag = { kind: "pan", sx: scr.x, sy: scr.y, tx0: this.tx, ty0: this.ty };
      }
      this.tryCapturePointer(e.pointerId);
      this.dirty = true;
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.paused || !this.scene) return;
    if (this.externalInput && !this.projectedScreenPt) return;
    const scr = this.eventToScreen(e);
    const w = this.screenToWorld(scr.x, scr.y);

    if (!this.projectedScreenPt && this.pinchTracker.hasPointer(e.pointerId)) {
      const pinchMove = this.pinchTracker.onPointerMove(
        e.pointerId,
        scr.x,
        scr.y,
      );
      if (pinchMove) {
        const next = computeAnchoredViewportTransform(
          { scale: this.scale, panX: this.tx, panY: this.ty },
          pinchMove,
          { minScale: 0.08, maxScale: 5.0 },
        );
        this.scale = next.scale;
        this.tx = next.panX;
        this.ty = next.panY;
        this.callbacks.onZoomChange(Math.round(this.scale * 100));
        this.dirty = true;
        return;
      }
      if (this.pinchTracker.isPinching()) return;
    } else if (this.pinchTracker.isPinching()) {
      return;
    }

    if (!this.drag) {
      if (this.calibration?.mode === "points") {
        this.calibrationPointer = w.x >= 0 && w.y >= 0 && w.x <= this.scene.width && w.y <= this.scene.height ? w : null;
        this.canvas.style.cursor = "crosshair";
        this.dirty = true;
        return;
      }
      const hit = this.hitTestItem(w);
      const nextPin = hit?.kind === "pin" ? hit.id : null;
      if (nextPin !== this.hoveredPinId) {
        this.hoveredPinId = nextPin;
        this.dirty = true;
      }
      this.canvas.style.cursor =
        this.spaceDown || this.opts.tool === "pan"
          ? "grab"
          : this.opts.tool === "select"
            ? hit
              ? "pointer"
              : "default"
            : "crosshair";
      return;
    }

    if (this.drag.kind === "pending-touch-token") {
      this.drag.curScr = scr;
      const dist = Math.hypot(
        scr.x - this.drag.startScr.x,
        scr.y - this.drag.startScr.y,
      );
      if (dist >= 8) {
        this.clearHoldTimer();
        const startScr = this.drag.startScr;
        const tx0 = this.tx;
        const ty0 = this.ty;
        this.drag = {
          kind: "pan",
          sx: startScr.x,
          sy: startScr.y,
          tx0,
          ty0,
        };
        this.tx = tx0 + (scr.x - startScr.x);
        this.ty = ty0 + (scr.y - startScr.y);
        this.dirty = true;
      }
      return;
    }

    if (this.drag.kind === "pan") {
      this.tx = this.drag.tx0 + (scr.x - this.drag.sx);
      this.ty = this.drag.ty0 + (scr.y - this.drag.sy);
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "calibrate-move") {
      const dx = w.x - this.drag.startWorld.x;
      const dy = w.y - this.drag.startWorld.y;
      this.previewCalibrationGrid({
        offsetX: Math.round((this.drag.offX0 + dx) * 10) / 10,
        offsetY: Math.round((this.drag.offY0 + dy) * 10) / 10,
      });
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "calibrate-resize") {
      const dx = (w.x - this.drag.startWorld.x) / 4;
      const nextSize = Math.max(16, Math.min(400, this.drag.size0 + dx));
      this.previewCalibrationGrid({
        sizePx: Math.round(nextSize * 100) / 100,
      });
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "move") {
      const dx = w.x - this.drag.startWorld.x;
      const dy = w.y - this.drag.startWorld.y;
      if (Math.hypot(dx, dy) > 3 / this.scale) this.drag.moved = true;
      const useSnap = this.opts.snapToGrid && !e.altKey;
      let primaryStart: Point2D | null = null;
      let primaryEnd: Point2D | null = null;
      for (const [id, origin] of this.drag.origins.entries()) {
        const rawX = origin.x + dx;
        const rawY = origin.y + dy;
        const item = this.scene.items.find((it) => it.id === id);
        let nx = rawX;
        let ny = rawY;
        if (useSnap && item?.kind === "token") {
          const snapped = snapWorldToGrid(rawX, rawY, this.scene.grid, item.size);
          nx = snapped.x;
          ny = snapped.y;
        }
        this.drag.previewOffsets.set(id, { x: nx, y: ny });
        if (this.drag.moved && item?.kind === "token") {
          this.callbacks.onTokenDragPreview?.(id, nx, ny);
        }
        if (!primaryStart && item?.kind === "token") {
          primaryStart = origin;
          primaryEnd = { x: nx, y: ny };
        }
      }
      if (primaryStart && primaryEnd && this.drag.moved) {
        const m = measurePolyline([primaryStart, primaryEnd], this.scene.grid);
        this.callbacks.onRulerReadout(`移动：${m.formatted}`);
      }
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "box") {
      this.drag.curWorld = w;
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "ruler") {
      const cur =
        this.opts.snapToGrid && !e.altKey
          ? snapWorldToGrid(w.x, w.y, this.scene.grid, 1)
          : w;
      this.drag.curWorld = cur;
      const m = measurePolyline([...this.drag.points, cur], this.scene.grid);
      this.callbacks.onRulerReadout(`测距：${m.formatted}`);
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "draw-freehand") {
      const last = this.drag.points[this.drag.points.length - 1];
      if (Math.hypot(w.x - last.x, w.y - last.y) >= 4 / this.scale) {
        this.drag.points.push(w);
        this.dirty = true;
      }
      return;
    }

    if (this.drag.kind === "draw-shape") {
      this.drag.curWorld = w;
      if (this.opts.tool.startsWith("aoe-")) {
        const m = measurePolyline(
          [this.drag.startWorld, w],
          this.scene.grid,
        );
        this.callbacks.onRulerReadout(`范围：${m.formatted}`);
      }
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "fog") {
      this.drag.b = w;
      this.dirty = true;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.externalInput && !this.projectedScreenPt) return;
    if (!this.projectedScreenPt) {
      const pinchResult = this.pinchTracker.onPointerUp(e.pointerId);
      if (pinchResult.ended || this.pinchTracker.isPinching()) {
        this.cancelActiveInteraction();
        return;
      }
    }
    if (this.paused || !this.drag || !this.scene) return;
    const d = this.drag;
    this.drag = null;
    this.clearHoldTimer();
    if (!this.projectedScreenPt) {
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {}
    }

    if (d.kind === "pending-touch-token") {
      this.opts.selectedIds = [d.tokenId];
      this.callbacks.onSelectIds([d.tokenId]);
    } else if (d.kind === "move") {
      this.callbacks.onRulerReadout(null);
      if (d.moved && d.previewOffsets.size > 0) {
        const updates: Array<{ id: string; x: number; y: number }> = [];
        for (const [id, pt] of d.previewOffsets.entries()) {
          updates.push({ id, x: pt.x, y: pt.y });
        }
        this.callbacks.onMoveItems(updates);
      }
    } else if (d.kind === "box") {
      const minX = Math.min(d.startWorld.x, d.curWorld.x);
      const maxX = Math.max(d.startWorld.x, d.curWorld.x);
      const minY = Math.min(d.startWorld.y, d.curWorld.y);
      const maxY = Math.max(d.startWorld.y, d.curWorld.y);
      const gmView = this.isEffectiveGmView();
      const ids = this.scene.items
        .filter((it) => {
          if (it.kind === "token" && it.hidden && !gmView) return false;
          return it.x >= minX && it.x <= maxX && it.y >= minY && it.y <= maxY;
        })
        .map((it) => it.id);
      this.opts.selectedIds = ids;
      this.callbacks.onSelectIds(ids);
    } else if (d.kind === "ruler") {
      this.callbacks.onRulerReadout(null);
    } else if (d.kind === "draw-freehand" && d.points.length >= 2) {
      this.callbacks.onAddDrawing({
        id: createEngineEntityId(),
        kind: "drawing",
        layer: "DRAWING",
        shape: "freehand",
        color: this.opts.drawColor,
        opacity: 0.9,
        strokeWidth: 4,
        x: d.points[0].x,
        y: d.points[0].y,
        points: d.points,
      });
    } else if (d.kind === "draw-shape") {
      this.callbacks.onRulerReadout(null);
      if (
        Math.hypot(
          d.curWorld.x - d.startWorld.x,
          d.curWorld.y - d.startWorld.y,
        ) > 8
      ) {
        const tool = this.opts.tool;
        const isAoe = tool.startsWith("aoe-");
        const aoeKind = isAoe ? (tool.slice(4) as AoEKind) : undefined;
        const m = measurePolyline(
          [d.startWorld, d.curWorld],
          this.scene.grid,
        );
        const aoeName: Record<AoEKind, string> = {
          blast: "爆炸 Blast",
          burst: "爆发 Burst",
          cone: "锥形 Cone",
          line: "直线 Line",
        };
        this.callbacks.onAddDrawing({
          id: createEngineEntityId(),
          kind: "drawing",
          layer: "DRAWING",
          shape: isAoe
            ? "aoe"
            : tool === "draw-rect"
              ? "rect"
              : "circle",
          aoeKind,
          color: this.opts.drawColor,
          opacity: isAoe ? 0.34 : 0.25,
          strokeWidth: 3,
          x: d.startWorld.x,
          y: d.startWorld.y,
          x2: d.curWorld.x,
          y2: d.curWorld.y,
          label: aoeKind ? `${aoeName[aoeKind]} · ${m.formatted}` : undefined,
        });
      }
    } else if (d.kind === "fog") {
      if (Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) > 10) {
        this.callbacks.onAddFog(d.mode, d.a, d.b);
      }
    }
    this.dirty = true;
  };

  private onPointerCancel = (e: PointerEvent) => {
    if (this.externalInput && !this.projectedScreenPt) return;
    if (!this.projectedScreenPt) {
      this.pinchTracker.onPointerCancel(e.pointerId);
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {}
    }
    this.cancelActiveInteraction();
  };

  private onDoubleClick = (e: MouseEvent) => {
    if (this.paused || !this.scene) return;
    const scr = this.eventToScreen(e);
    const w = this.screenToWorld(scr.x, scr.y);
    const hit = this.hitTestItem(w);
    if (hit?.kind === "pin") {
      this.callbacks.onActivatePin(hit);
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.paused) return;
    e.preventDefault();
    const scr = this.eventToScreen(e);
    const factor = Math.exp(-e.deltaY * 0.0014);
    this.zoomBy(factor, scr.x, scr.y);
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.paused) return;
    e.preventDefault();
  };

  private isTypingOrDrawerElement(node: EventTarget | Element | null): boolean {
    if (!(node instanceof Element)) return false;
    if (/INPUT|TEXTAREA|SELECT/.test(node.tagName)) return true;
    if ((node as HTMLElement).isContentEditable) return true;
    return Boolean(node.closest("[data-sheet-detail]"));
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.paused) return;
    if (
      this.isTypingOrDrawerElement(e.target) ||
      this.isTypingOrDrawerElement(document.activeElement)
    ) {
      return;
    }
    if (e.code === "Space") {
      this.spaceDown = true;
      this.canvas.style.cursor = "grab";
    }
    if (e.key === "r" || e.key === "R") {
      this.fitToScreen();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.paused) return;
    if (e.code === "Space") {
      this.spaceDown = false;
      this.canvas.style.cursor = "default";
    }
  };

  private loop = () => {
    if (this.disposed || this.paused) {
      this.rafId = 0;
      return;
    }
    if (this.dirty || this.pings.length > 0) {
      this.render();
      this.dirty = false;
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private render() {
    const { ctx, cssW, cssH, dpr } = this;
    const scene = this.scene && this.calibration?.grid
      ? { ...this.scene, grid: this.calibration.grid }
      : this.scene;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // In 3D white-screen mode, keep backdrop transparent so real woven linen & tabletop lighting shine through
    if (this.externalInput) {
      ctx.clearRect(0, 0, cssW, cssH);
    } else {
      ctx.fillStyle = "#ece6d9";
      ctx.fillRect(0, 0, cssW, cssH);
    }

    if (!scene) {
      this.callbacks.onFrameRendered?.(this.canvas);
      return;
    }

    const gmView = this.isEffectiveGmView();

    ctx.save();
    ctx.translate(this.tx, this.ty);
    ctx.scale(this.scale, this.scale);

    // Visible world bounds for viewport culling
    const vx0 = Math.max(0, -this.tx / this.scale);
    const vy0 = Math.max(0, -this.ty / this.scale);
    const vx1 = Math.min(scene.width, (cssW - this.tx) / this.scale);
    const vy1 = Math.min(scene.height, (cssH - this.ty) / this.scale);

    // -----------------------------------------------------------------------
    // Layer 1: MAP (Base Preview + Spatial 1024px Tile Pyramid + GM Dual Layer)
    // -----------------------------------------------------------------------
    const baseImg = this.ensureImage(
      scene.playerImagePath || scene.playerSrc,
      scene.playerSrc,
    );
    if (baseImg) {
      ctx.drawImage(baseImg, 0, 0, scene.width, scene.height);
    }

    // Spatial viewport-culled tiles for gigapixel maps (Icewind Dale 6144x4100 or huge uploads)
    if (scene.tiles && this.scale * scene.width > 1600) {
      const { tileSize, cols, rows, basePath, memoryTiles } = scene.tiles;
      const txMin = Math.max(0, Math.floor(vx0 / tileSize));
      const tyMin = Math.max(0, Math.floor(vy0 / tileSize));
      const txMax = Math.min(cols - 1, Math.floor(vx1 / tileSize));
      const tyMax = Math.min(rows - 1, Math.floor(vy1 / tileSize));
      for (let ty = tyMin; ty <= tyMax; ty++) {
        for (let tx = txMin; tx <= txMax; tx++) {
          const x = tx * tileSize;
          const y = ty * tileSize;
          const tw = Math.min(tileSize, scene.width - x);
          const th = Math.min(tileSize, scene.height - y);
          const key = `${scene.id}:${tx}_${ty}`;
          if (memoryTiles) {
            const mem = memoryTiles.get(`${tx}_${ty}`);
            if (mem) ctx.drawImage(mem, x, y, tw, th);
          } else {
            const tileImg = this.ensureTile(key, `${basePath}/${tx}_${ty}.jpg`);
            if (tileImg) ctx.drawImage(tileImg, x, y, tw, th);
          }
        }
      }
    }

    // GM Numbered Overlay Map (GM-only!)
    const gmKey = scene.gmImagePath || scene.gmSrc;
    if (gmView && gmKey && this.opts.gmOpacity > 0.01) {
      const gmImg = this.ensureImage(gmKey, scene.gmSrc);
      if (gmImg) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, this.opts.gmOpacity));
        ctx.drawImage(gmImg, 0, 0, scene.width, scene.height);
        ctx.restore();
      }
    }

    // -----------------------------------------------------------------------
    // Layer 2: GRID (Viewport-culled Square / Hex Even-R / Hex Odd-R)
    // -----------------------------------------------------------------------
    const gridOpacity =
      this.calibration?.mode === "points" && !this.calibration.grid
        ? 0
        : this.opts.tool === "grid-calibrate"
        ? Math.max(0.42, scene.grid.opacity)
        : scene.grid.opacity;
    if (scene.grid.type !== "none" && gridOpacity > 0.005) {
      this.drawGrid(ctx, scene, vx0, vy0, vx1, vy1, gridOpacity);
    }

    // -----------------------------------------------------------------------
    // Layer 3: DRAWING & AoE TEMPLATES
    // -----------------------------------------------------------------------
    for (const item of scene.items) {
      if (item.kind !== "drawing") continue;
      this.drawDrawingItem(ctx, item, this.opts.selectedIds.includes(item.id));
    }
    if (this.drag?.kind === "draw-freehand" && this.drag.points.length >= 2) {
      this.drawDrawingItem(
        ctx,
        {
          id: "_preview",
          kind: "drawing",
          layer: "DRAWING",
          shape: "freehand",
          color: this.opts.drawColor,
          opacity: 0.85,
          strokeWidth: 4,
          x: this.drag.points[0].x,
          y: this.drag.points[0].y,
          points: this.drag.points,
        },
        false,
      );
    } else if (this.drag?.kind === "draw-shape") {
      const isAoe = this.opts.tool.startsWith("aoe-");
      const aoeKind = isAoe ? (this.opts.tool.slice(4) as AoEKind) : undefined;
      const m = measurePolyline(
        [this.drag.startWorld, this.drag.curWorld],
        scene.grid,
      );
      this.drawDrawingItem(
        ctx,
        {
          id: "_preview",
          kind: "drawing",
          layer: "DRAWING",
          shape: isAoe
            ? "aoe"
            : this.opts.tool === "draw-rect"
              ? "rect"
              : "circle",
          aoeKind,
          color: this.opts.drawColor,
          opacity: isAoe ? 0.34 : 0.25,
          strokeWidth: 3,
          x: this.drag.startWorld.x,
          y: this.drag.startWorld.y,
          x2: this.drag.curWorld.x,
          y2: this.drag.curWorld.y,
          label: aoeKind ? m.formatted : undefined,
        },
        false,
      );
    }

    // -----------------------------------------------------------------------
    // Layer 4: CHARACTER TOKENS
    // -----------------------------------------------------------------------
    for (const item of scene.items) {
      if (item.kind !== "token") continue;
      if (item.hidden && !gmView) continue;
      const preview =
        this.drag?.kind === "move"
          ? this.drag.previewOffsets.get(item.id)
          : null;
      const remotePreview = !preview ? this.remoteTokenPreviews[item.id] : null;
      const touchLiftWorldY =
        preview && this.drag?.kind === "move" && this.drag.isTouch && this.drag.moved
          ? 24 / this.scale
          : 0;
      if (preview && touchLiftWorldY > 0) {
        ctx.save();
        ctx.strokeStyle = "rgba(242, 193, 90, 0.78)";
        ctx.lineWidth = 2 / this.scale;
        ctx.setLineDash([4 / this.scale, 3 / this.scale]);
        ctx.beginPath();
        ctx.arc(preview.x, preview.y, Math.max(10 / this.scale, 8), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      this.drawToken(
        ctx,
        item,
        preview?.x ?? remotePreview?.x ?? item.x,
        (preview?.y ?? remotePreview?.y ?? item.y) - touchLiftWorldY,
        this.opts.selectedIds.includes(item.id),
      );
    }

    // -----------------------------------------------------------------------
    // Layer 5: LANDMARK / PORTAL / CLUE NOTE PINS
    // -----------------------------------------------------------------------
    for (const item of scene.items) {
      if (item.kind !== "pin") continue;
      if (item.hidden && !gmView) continue;
      const preview =
        this.drag?.kind === "move"
          ? this.drag.previewOffsets.get(item.id)
          : null;
      this.drawPin(
        ctx,
        item,
        preview?.x ?? item.x,
        preview?.y ?? item.y,
        this.opts.selectedIds.includes(item.id) || this.hoveredPinId === item.id,
      );
    }

    ctx.restore();

    // -----------------------------------------------------------------------
    // Layer 6: FOG OF WAR (Offscreen composited: translucent for GM, opaque for Player)
    // -----------------------------------------------------------------------
    if (scene.fogEnabled) {
      this.drawFogOfWar(scene, gmView);
    }

    // -----------------------------------------------------------------------
    // Layer 7: OVERLAYS (Calibration Box, Fog Preview, Marquee, Ruler, Pings)
    // -----------------------------------------------------------------------
    ctx.save();
    ctx.translate(this.tx, this.ty);
    ctx.scale(this.scale, this.scale);

    if (this.opts.tool === "grid-calibrate" && this.calibration?.mode === "manual") {
      const box = this.getCalibrationBox();
      if (box) {
        ctx.strokeStyle = "#f2c15a";
        ctx.lineWidth = 2.5 / this.scale;
        ctx.setLineDash([8 / this.scale, 5 / this.scale]);
        ctx.strokeRect(box.x, box.y, box.w, box.h);
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(242, 193, 90, 0.1)";
        ctx.fillRect(box.x, box.y, box.w, box.h);
        // Bottom-right resize handle
        const hs = 12 / this.scale;
        ctx.fillStyle = "#f2c15a";
        ctx.fillRect(box.x + box.w - hs * 0.5, box.y + box.h - hs * 0.5, hs, hs);
      }
    }

    if (this.drag?.kind === "fog") {
      const x = Math.min(this.drag.a.x, this.drag.b.x);
      const y = Math.min(this.drag.a.y, this.drag.b.y);
      const rw = Math.abs(this.drag.b.x - this.drag.a.x);
      const rh = Math.abs(this.drag.b.y - this.drag.a.y);
      ctx.fillStyle =
        this.drag.mode === "reveal"
          ? "rgba(86, 214, 146, 0.22)"
          : "rgba(220, 74, 64, 0.26)";
      ctx.strokeStyle =
        this.drag.mode === "reveal" ? "#56d692" : "#e55b50";
      ctx.lineWidth = 2 / this.scale;
      ctx.setLineDash([6 / this.scale, 4 / this.scale]);
      ctx.fillRect(x, y, rw, rh);
      ctx.strokeRect(x, y, rw, rh);
      ctx.setLineDash([]);
    }

    if (this.drag?.kind === "box") {
      const x = Math.min(this.drag.startWorld.x, this.drag.curWorld.x);
      const y = Math.min(this.drag.startWorld.y, this.drag.curWorld.y);
      const rw = Math.abs(this.drag.curWorld.x - this.drag.startWorld.x);
      const rh = Math.abs(this.drag.curWorld.y - this.drag.startWorld.y);
      ctx.fillStyle = "rgba(242, 193, 90, 0.14)";
      ctx.strokeStyle = "#f2c15a";
      ctx.lineWidth = 1.5 / this.scale;
      ctx.fillRect(x, y, rw, rh);
      ctx.strokeRect(x, y, rw, rh);
    }

    // Active drag movement line or Ruler polyline
    if (this.drag?.kind === "ruler") {
      this.drawRuler(ctx, [...this.drag.points, this.drag.curWorld], scene);
    } else if (this.drag?.kind === "move" && this.drag.moved) {
      const firstId = this.drag.origins.keys().next().value;
      if (firstId) {
        const a = this.drag.origins.get(firstId)!;
        const b = this.drag.previewOffsets.get(firstId);
        if (b) this.drawRuler(ctx, [a, b], scene);
      }
    }

    // Animated Pings
    const now = Date.now();
    for (const ping of this.pings) {
      const age = (now - ping.createdAt) / 2400;
      if (age < 0 || age > 1) continue;
      for (let ring = 0; ring < 3; ring++) {
        const t = Math.max(0, age - ring * 0.14) / (1 - ring * 0.14);
        if (t <= 0 || t >= 1) continue;
        const r = (14 + t * 92) / this.scale;
        ctx.beginPath();
        ctx.arc(ping.x, ping.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = ping.color;
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.lineWidth = 3 / this.scale;
        ctx.stroke();
      }
      ctx.globalAlpha = Math.max(0, 1 - age);
      ctx.fillStyle = ping.color;
      ctx.beginPath();
      ctx.arc(ping.x, ping.y, 5 / this.scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.restore();
    this.drawCalibrationOverlay();
    this.callbacks.onFrameRendered?.(this.canvas);
  }

  private drawCalibrationOverlay() {
    const calibration = this.calibration;
    if (!calibration || calibration.mode !== "points") return;
    const { ctx } = this;
    const toScreen = (point: Point2D) => ({
      x: point.x * this.scale + this.tx,
      y: point.y * this.scale + this.ty,
    });
    const pointer = this.calibrationPointer ? toScreen(this.calibrationPointer) : null;
    ctx.save();
    ctx.strokeStyle = "#274d3d";
    ctx.fillStyle = "#274d3d";
    ctx.lineWidth = 1.5;
    if (pointer && this.calibrationPointer && this.scene && !calibration.grid) {
      const radius = 54;
      const diameter = radius * 2;
      const zoom = Math.min(12, Math.max(3, 2 / this.scale));
      const lensX = Math.max(radius + 8, Math.min(this.cssW - radius - 8,
        pointer.x + (pointer.x + diameter + 22 < this.cssW ? radius + 22 : -radius - 22)));
      const reservedTop = this.cssW <= 800 ? 178 : 116;
      const lensY = Math.max(radius + reservedTop, Math.min(this.cssH - radius - 48, pointer.y - radius - 18));
      ctx.save();
      ctx.beginPath();
      ctx.arc(lensX, lensY, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = "#f3eee2";
      ctx.fillRect(lensX - radius, lensY - radius, diameter, diameter);
      const scene = this.scene;
      const point = this.calibrationPointer;
      const lensScale = this.scale * zoom;
      ctx.translate(lensX, lensY);
      ctx.scale(lensScale, lensScale);
      ctx.translate(-point.x, -point.y);
      const base = this.ensureImage(
        scene.playerImagePath || scene.playerSrc,
        scene.playerSrc,
      );
      if (base) ctx.drawImage(base, 0, 0, scene.width, scene.height);
      if (scene.tiles) {
        const { tileSize, cols, rows, basePath, memoryTiles } = scene.tiles;
        const reach = radius / lensScale;
        const firstCol = Math.max(0, Math.floor((point.x - reach) / tileSize));
        const lastCol = Math.min(cols - 1, Math.floor((point.x + reach) / tileSize));
        const firstRow = Math.max(0, Math.floor((point.y - reach) / tileSize));
        const lastRow = Math.min(rows - 1, Math.floor((point.y + reach) / tileSize));
        for (let row = firstRow; row <= lastRow; row++) {
          for (let col = firstCol; col <= lastCol; col++) {
            const tile = memoryTiles ? memoryTiles.get(`${col}_${row}`) : this.ensureTile(
              `${scene.id}:${col}_${row}`, `${basePath}/${col}_${row}.jpg`,
            );
            if (tile) ctx.drawImage(tile, col * tileSize, row * tileSize,
              Math.min(tileSize, scene.width - col * tileSize),
              Math.min(tileSize, scene.height - row * tileSize));
          }
        }
      }
      const gmLensKey = scene.gmImagePath || scene.gmSrc;
      if (this.isEffectiveGmView() && gmLensKey && this.opts.gmOpacity > 0.01) {
        const gmImage = this.ensureImage(gmLensKey, scene.gmSrc);
        if (gmImage) {
          ctx.globalAlpha = Math.max(0, Math.min(1, this.opts.gmOpacity));
          ctx.drawImage(gmImage, 0, 0, scene.width, scene.height);
        }
      }
      ctx.restore();
      ctx.beginPath();
      ctx.arc(lensX, lensY, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(lensX - 16, lensY); ctx.lineTo(lensX + 16, lensY);
      ctx.moveTo(lensX, lensY - 16); ctx.lineTo(lensX, lensY + 16);
      ctx.stroke();
    }
    const end = calibration.end ?? this.calibrationPointer;
    if (calibration.start && end) {
      const startScreen = toScreen(calibration.start);
      const endScreen = toScreen(end);
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(startScreen.x, startScreen.y);
      ctx.lineTo(endScreen.x, startScreen.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (calibration.grid) {
        for (let index = 0; index <= calibration.cells; index++) {
          const tickX = startScreen.x + (endScreen.x - startScreen.x) * index / calibration.cells;
          ctx.beginPath();
          ctx.moveTo(tickX, startScreen.y - 5); ctx.lineTo(tickX, startScreen.y + 5);
          ctx.stroke();
        }
      }
    }
    for (const point of [calibration.start, calibration.end, this.calibrationPointer]) {
      if (!point) continue;
      const screen = toScreen(point);
      ctx.beginPath();
      ctx.moveTo(screen.x - 10, screen.y); ctx.lineTo(screen.x + 10, screen.y);
      ctx.moveTo(screen.x, screen.y - 10); ctx.lineTo(screen.x, screen.y + 10);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(screen.x, screen.y, 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGrid(
    ctx: CanvasRenderingContext2D,
    scene: MapScene,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
    opacity: number,
  ) {
    this.drawGridImpl(ctx, scene, vx0, vy0, vx1, vy1, opacity);
  }

  private drawGridImpl(
    ctx: CanvasRenderingContext2D,
    scene: MapScene,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
    opacity: number,
  ) {
    const { grid } = scene;
    const s = Math.max(12, grid.sizePx);
    ctx.save();
    ctx.strokeStyle = grid.color || "#ffffff";
    ctx.globalAlpha = opacity;
    ctx.lineWidth = Math.max(0.9 / this.scale, 0.65);

    if (grid.type === "square") {
      ctx.beginPath();
      const startX =
        grid.offsetX + Math.floor((vx0 - grid.offsetX) / s) * s;
      for (let x = startX; x <= vx1 + s; x += s) {
        if (x < 0 || x > scene.width) continue;
        ctx.moveTo(x, vy0);
        ctx.lineTo(x, vy1);
      }
      const startY =
        grid.offsetY + Math.floor((vy0 - grid.offsetY) / s) * s;
      for (let y = startY; y <= vy1 + s; y += s) {
        if (y < 0 || y > scene.height) continue;
        ctx.moveTo(vx0, y);
        ctx.lineTo(vx1, y);
      }
      ctx.stroke();
    } else if (isHexGrid(grid.type)) {
      const radius = s / SQRT3;
      const rowStep = radius * 1.5;
      const cMin = Math.floor((vx0 - grid.offsetX) / s) - 2;
      const cMax = Math.ceil((vx1 - grid.offsetX) / s) + 2;
      const rMin = Math.floor((vy0 - grid.offsetY) / rowStep) - 2;
      const rMax = Math.ceil((vy1 - grid.offsetY) / rowStep) + 2;
      ctx.beginPath();
      for (let row = rMin; row <= rMax; row++) {
        for (let col = cMin; col <= cMax; col++) {
          const c = cellToWorld({ col, row }, grid);
          if (
            c.x + s < 0 ||
            c.x - s > scene.width ||
            c.y + radius < 0 ||
            c.y - radius > scene.height
          ) {
            continue;
          }
          for (let i = 0; i < 6; i++) {
            const ang = ((60 * i - 30) * Math.PI) / 180;
            const px = c.x + Math.cos(ang) * radius;
            const py = c.y + Math.sin(ang) * radius;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawDrawingItem(
    ctx: CanvasRenderingContext2D,
    item: DrawingItem,
    selected: boolean,
  ) {
    ctx.save();
    ctx.strokeStyle = selected ? "#fff0b3" : item.color;
    ctx.fillStyle = item.color;
    ctx.lineWidth = (item.strokeWidth || 3) / Math.max(0.45, Math.min(1.5, this.scale));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (item.shape === "freehand" && item.points?.length) {
      ctx.globalAlpha = item.opacity;
      ctx.beginPath();
      item.points.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
    } else if (item.shape === "rect") {
      const x = Math.min(item.x, item.x2 ?? item.x);
      const y = Math.min(item.y, item.y2 ?? item.y);
      const rw = Math.abs((item.x2 ?? item.x) - item.x);
      const rh = Math.abs((item.y2 ?? item.y) - item.y);
      ctx.globalAlpha = item.opacity;
      ctx.fillRect(x, y, rw, rh);
      ctx.globalAlpha = 0.92;
      ctx.strokeRect(x, y, rw, rh);
    } else if (
      item.shape === "circle" ||
      (item.shape === "aoe" &&
        (item.aoeKind === "blast" || item.aoeKind === "burst"))
    ) {
      const r = Math.hypot((item.x2 ?? item.x) - item.x, (item.y2 ?? item.y) - item.y);
      ctx.beginPath();
      ctx.arc(item.x, item.y, r, 0, Math.PI * 2);
      ctx.globalAlpha = item.opacity;
      ctx.fill();
      ctx.globalAlpha = 0.92;
      if (item.shape === "aoe") {
        ctx.setLineDash([10 / this.scale, 6 / this.scale]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (item.shape === "aoe" && item.aoeKind === "cone") {
      const dx = (item.x2 ?? item.x) - item.x;
      const dy = (item.y2 ?? item.y) - item.y;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const halfSpread = Math.PI / 6; // 60-degree tactical cone
      ctx.beginPath();
      ctx.moveTo(item.x, item.y);
      ctx.arc(item.x, item.y, r, ang - halfSpread, ang + halfSpread);
      ctx.closePath();
      ctx.globalAlpha = item.opacity;
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.stroke();
    } else if (item.shape === "aoe" && item.aoeKind === "line") {
      const dx = (item.x2 ?? item.x) - item.x;
      const dy = (item.y2 ?? item.y) - item.y;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const halfW = (this.scene?.grid.sizePx ?? 60) * 0.45;
      ctx.translate(item.x, item.y);
      ctx.rotate(ang);
      ctx.globalAlpha = item.opacity;
      ctx.fillRect(0, -halfW, len, halfW * 2);
      ctx.globalAlpha = 0.92;
      ctx.strokeRect(0, -halfW, len, halfW * 2);
    }

    if (item.label) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const lx = (((item.x + (item.x2 ?? item.x)) * 0.5) * this.scale + this.tx);
      const ly = (((item.y + (item.y2 ?? item.y)) * 0.5) * this.scale + this.ty);
      ctx.font = '600 12px "PingFang SC", "Archivo", sans-serif';
      const w = ctx.measureText(item.label).width + 14;
      ctx.fillStyle = "rgba(18, 20, 24, 0.84)";
      ctx.beginPath();
      ctx.roundRect(lx - w * 0.5, ly - 11, w, 22, 6);
      ctx.fill();
      ctx.fillStyle = "#f7efe0";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.label, lx, ly);
    }
    ctx.restore();
  }

  private drawToken(
    ctx: CanvasRenderingContext2D,
    token: TokenItem,
    x: number,
    y: number,
    selected: boolean,
  ) {
    if (!this.scene) return;
    const r = tokenWorldRadius(token.size, this.scene.grid);
    ctx.save();
    if (token.hidden) ctx.globalAlpha = 0.52;

    // Multi-cell tactical footprint aura for Size 2 & 3
    if (token.size >= 2) {
      ctx.beginPath();
      ctx.arc(x, y, r * 1.04, 0, Math.PI * 2);
      ctx.fillStyle = token.color;
      ctx.globalAlpha = token.hidden ? 0.1 : 0.16;
      ctx.fill();
      ctx.globalAlpha = token.hidden ? 0.52 : 1;
    }

    // Soft drop shadow
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = Math.max(6, r * 0.28);
    ctx.shadowOffsetY = Math.max(2, r * 0.08);

    // Outer faction ring
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = token.color;
    ctx.fill();
    ctx.restore();

    // Inner medallion face
    ctx.beginPath();
    ctx.arc(x, y, r * 0.82, 0, Math.PI * 2);
    ctx.fillStyle =
      token.faction === "enemy"
        ? "#211617"
        : token.faction === "objective"
          ? "#302612"
          : "#f5eee0";
    ctx.fill();

    // HP arc around rim
    if (typeof token.hp === "number" && typeof token.maxHp === "number" && token.maxHp > 0) {
      const ratio = Math.max(0, Math.min(1, token.hp / token.maxHp));
      ctx.beginPath();
      ctx.arc(x, y, r * 0.91, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.lineWidth = Math.max(2.5, r * 0.13);
      ctx.strokeStyle =
        ratio > 0.5 ? "#44c97e" : ratio > 0.25 ? "#e9a53a" : "#e34f3d";
      ctx.stroke();
    }

    // Selection or GM-hidden outline
    if (selected) {
      ctx.beginPath();
      ctx.arc(x, y, r + 4 / this.scale, 0, Math.PI * 2);
      ctx.strokeStyle = "#f7d06b";
      ctx.lineWidth = 3 / this.scale;
      ctx.stroke();
    } else if (token.hidden) {
      ctx.beginPath();
      ctx.arc(x, y, r + 2 / this.scale, 0, Math.PI * 2);
      ctx.strokeStyle = "#e6be6c";
      ctx.setLineDash([5 / this.scale, 4 / this.scale]);
      ctx.lineWidth = 2 / this.scale;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Crisp initials inside medallion
    const darkText = token.faction === "player" || token.faction === "neutral";
    ctx.fillStyle = darkText ? "#1f1a14" : "#f7efe1";
    const fontSize = Math.max(11, r * 0.54);
    ctx.font = `700 ${fontSize}px "PingFang SC", "Archivo", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const short = token.label.slice(0, 3);
    ctx.fillText(short, x, y);

    // Name & status pill below token (rendered at legible size)
    const pillFont = Math.max(11 / this.scale, r * 0.34);
    const caption =
      typeof token.hp === "number" && typeof token.maxHp === "number"
        ? `${token.label} · ${token.hp}/${token.maxHp}`
        : token.label;
    ctx.font = `600 ${pillFont}px "PingFang SC", "Archivo", sans-serif`;
    const tw = ctx.measureText(caption).width + pillFont * 1.1;
    const th = pillFont * 1.55;
    const py = y + r + th * 0.65;
    ctx.fillStyle = "rgba(17, 19, 24, 0.84)";
    ctx.beginPath();
    ctx.roundRect(x - tw * 0.5, py - th * 0.5, tw, th, th * 0.35);
    ctx.fill();
    ctx.fillStyle = token.hidden ? "#f0ca7d" : "#f5efe2";
    ctx.fillText(caption, x, py);

    // Condition badges above token
    if (token.conditions?.length || token.hidden) {
      const tags = [
        ...(token.hidden ? ["隐藏"] : []),
        ...(token.conditions ?? []),
      ].join(" · ");
      const tagFont = Math.max(10 / this.scale, r * 0.28);
      ctx.font = `600 ${tagFont}px "PingFang SC", sans-serif`;
      const bw = ctx.measureText(tags).width + tagFont * 1.0;
      const bh = tagFont * 1.45;
      const by = y - r - bh * 0.65;
      ctx.fillStyle = "rgba(180, 63, 53, 0.9)";
      ctx.beginPath();
      ctx.roundRect(x - bw * 0.5, by - bh * 0.5, bw, bh, bh * 0.4);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(tags, x, by);
    }

    ctx.restore();
  }

  private drawPin(
    ctx: CanvasRenderingContext2D,
    pin: PinItem,
    x: number,
    y: number,
    active: boolean,
  ) {
    const r = Math.max(13 / this.scale, 13);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 8 / this.scale;

    // Map teardrop pin
    ctx.beginPath();
    ctx.arc(x, y - r * 0.35, r * 0.72, Math.PI * 0.85, Math.PI * 2.15);
    ctx.lineTo(x, y + r * 0.75);
    ctx.closePath();
    ctx.fillStyle = pin.color || "#d9a74a";
    ctx.fill();
    ctx.lineWidth = (active ? 2.5 : 1.5) / this.scale;
    ctx.strokeStyle = active ? "#fff6d6" : "#181a1f";
    ctx.stroke();

    // Inner dot
    ctx.beginPath();
    ctx.arc(x, y - r * 0.35, r * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = "#fff9eb";
    ctx.fill();

    // Label pill
    const font = Math.max(12 / this.scale, 12);
    ctx.font = `600 ${font}px "PingFang SC", sans-serif`;
    const prefix = pin.targetMapId ? "↗ " : pin.noteId ? "📄 " : "";
    const text = `${prefix}${pin.label}`;
    const w = ctx.measureText(text).width + font * 1.2;
    const h = font * 1.75;
    const ly = y - r * 1.85;
    ctx.fillStyle = active ? "rgba(217, 167, 74, 0.96)" : "rgba(18, 20, 25, 0.88)";
    ctx.beginPath();
    ctx.roundRect(x - w * 0.5, ly - h * 0.5, w, h, h * 0.35);
    ctx.fill();
    ctx.fillStyle = active ? "#1a1610" : "#f5eedc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, ly);
    ctx.restore();
  }

  private drawFogOfWar(scene: MapScene, gmView: boolean) {
    const fctx = this.fogCtx;
    fctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    fctx.clearRect(0, 0, this.cssW, this.cssH);

    fctx.save();
    fctx.translate(this.tx, this.ty);
    fctx.scale(this.scale, this.scale);

    // Base fog shroud covering the entire map
    fctx.fillStyle = "#0b0d12";
    fctx.fillRect(0, 0, scene.width, scene.height);

    for (const shape of scene.fogShapes) {
      if (shape.points.length < 2) continue;
      fctx.globalCompositeOperation =
        shape.mode === "reveal" ? "destination-out" : "source-over";
      fctx.fillStyle = "#0b0d12";
      if (shape.shape === "rect") {
        const [a, b] = shape.points;
        fctx.fillRect(
          Math.min(a.x, b.x),
          Math.min(a.y, b.y),
          Math.abs(b.x - a.x),
          Math.abs(b.y - a.y),
        );
      } else {
        fctx.beginPath();
        shape.points.forEach((p, idx) => {
          if (idx === 0) fctx.moveTo(p.x, p.y);
          else fctx.lineTo(p.x, p.y);
        });
        fctx.closePath();
        fctx.fill();
      }
    }
    fctx.restore();

    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.globalAlpha = gmView ? 0.48 : 1.0;
    this.ctx.drawImage(this.fogCanvas, 0, 0);
    this.ctx.restore();
  }

  private drawRuler(
    ctx: CanvasRenderingContext2D,
    points: Point2D[],
    scene: MapScene,
  ) {
    if (points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = "#f7c754";
    ctx.lineWidth = 3.5 / this.scale;
    ctx.setLineDash([9 / this.scale, 5 / this.scale]);
    ctx.beginPath();
    points.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Waypoint dots
    ctx.fillStyle = "#f7c754";
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5 / this.scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Segment distance badge at the end
    const total = measurePolyline(points, scene.grid);
    const end = points[points.length - 1];
    const font = 13 / this.scale;
    ctx.font = `700 ${font}px "PingFang SC", "Archivo", sans-serif`;
    const pad = 10 / this.scale;
    const w = ctx.measureText(total.formatted).width + pad * 2;
    const h = 24 / this.scale;
    ctx.fillStyle = "rgba(18, 20, 26, 0.92)";
    ctx.beginPath();
    ctx.roundRect(end.x + 10 / this.scale, end.y - h - 6 / this.scale, w, h, 6 / this.scale);
    ctx.fill();
    ctx.strokeStyle = "#f7c754";
    ctx.lineWidth = 1.5 / this.scale;
    ctx.stroke();
    ctx.fillStyle = "#ffe08a";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(total.formatted, end.x + 10 / this.scale + pad, end.y - h * 0.5 - 6 / this.scale);

    // Also show individual segment distance if multi-waypoint
    if (points.length > 2) {
      for (let i = 1; i < points.length; i++) {
        const seg = measureSegmentCells(points[i - 1], points[i], scene.grid);
        const mx = (points[i - 1].x + points[i].x) * 0.5;
        const my = (points[i - 1].y + points[i].y) * 0.5;
        ctx.fillStyle = "rgba(255,255,255,0.82)";
        ctx.font = `600 ${11 / this.scale}px "Archivo", sans-serif`;
        ctx.fillText(
          `${Math.round(seg * scene.grid.unitPerCell)}`,
          mx,
          my - 8 / this.scale,
        );
      }
    }
    ctx.restore();
  }

  public dispose() {
    this.disposed = true;
    this.clearHoldTimer();
    this.pinchTracker.reset();
    this.unregisterDiagnostics?.();
    this.unregisterDiagnostics = null;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerCancel);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("dblclick", this.onDoubleClick);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.clearImageCache();
    this.tileCache.clear();
  }
}
