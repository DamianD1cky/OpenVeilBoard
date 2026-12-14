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
  LIVING_ATMOSPHERES,
  LIVING_STYLES,
  analyzeHtmlImageElementForLiving,
} from "./livingLayer.ts";
import type {
  AoEKind,
  DrawingItem,
  MapAmbientWalker,
  MapItem,
  MapLivingLayer,
  MapPing,
  MapScene,
  MapTool,
  PinItem,
  TokenItem,
} from "./types";

const SQRT3 = Math.sqrt(3);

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

export interface MapEngineCallbacks {
  onSelectIds: (ids: string[]) => void;
  onMoveItems: (updates: Array<{ id: string; x: number; y: number }>) => void;
  onAddDrawing: (item: DrawingItem) => void;
  onAddPin: (x: number, y: number) => void;
  onAddLight?: (x: number, y: number) => void;
  onAddFog: (mode: "reveal" | "cover", a: Point2D, b: Point2D) => void;
  onPing: (x: number, y: number) => void;
  onGridCalibrate: (patch: {
    sizePx?: number;
    offsetX?: number;
    offsetY?: number;
  }) => void;
  onActivatePin: (pin: PinItem) => void;
  onRulerReadout: (text: string | null) => void;
  onZoomChange: (zoomPercent: number) => void;
  onFrameRendered?: (canvas: HTMLCanvasElement) => void;
}

interface LivingParticleSeed {
  sx: number;
  sy: number;
  speed: number;
  size: number;
  phase: number;
}

function livingNoise(seed: number): number {
  const val = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return val - Math.floor(val);
}

function createLivingParticleSeeds(count: number): LivingParticleSeed[] {
  const list: LivingParticleSeed[] = [];
  for (let idx = 0; idx < count; idx += 1) {
    list.push({
      sx: livingNoise(idx * 1.19 + 0.3),
      sy: livingNoise(idx * 2.71 + 1.4),
      speed: 0.65 + livingNoise(idx * 4.13 + 0.8) * 0.85,
      size: 0.6 + livingNoise(idx * 6.37 + 2.1) * 0.9,
      phase: livingNoise(idx * 8.51 + 0.5) * Math.PI * 2,
    });
  }
  return list;
}

export class MapCanvasEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D;
  private paperPattern: CanvasPattern | null = null;
  private livingParticles: LivingParticleSeed[] = createLivingParticleSeeds(84);
  private simTime = 0;
  private lastTickMs = 0;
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
  private tileCache = new Map<string, HTMLImageElement | "loading" | "error">();
  private tileOrder: string[] = [];
  private maxTiles = 56;

  // Ephemeral interaction state
  private spaceDown = false;
  private drag:
    | null
    | { kind: "pan"; sx: number; sy: number; tx0: number; ty0: number }
    | {
        kind: "move";
        startWorld: Point2D;
        origins: Map<string, Point2D>;
        previewOffsets: Map<string, Point2D>;
        moved: boolean;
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
  private resizeObserver: ResizeObserver;

  constructor(canvas: HTMLCanvasElement, callbacks: MapEngineCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.fogCanvas = document.createElement("canvas");
    this.fogCtx = this.fogCanvas.getContext("2d")!;
    this.lightCanvas = document.createElement("canvas");
    this.lightCtx = this.lightCanvas.getContext("2d")!;
    this.buildPaperPattern();
    this.callbacks = callbacks;
    this.lastTickMs = performance.now();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();
    this.bindEvents();
    this.loop();
  }

  private buildPaperPattern() {
    const tile = document.createElement("canvas");
    tile.width = 96;
    tile.height = 96;
    const tileCtx = tile.getContext("2d");
    if (!tileCtx) return;
    const img = tileCtx.createImageData(tile.width, tile.height);
    for (let idx = 0; idx < tile.width * tile.height; idx += 1) {
      const grain = livingNoise(idx * 0.83 + 7.1) - 0.5;
      const offset = idx * 4;
      const warm = grain >= 0;
      img.data[offset] = warm ? 255 : 88;
      img.data[offset + 1] = warm ? 246 : 78;
      img.data[offset + 2] = warm ? 224 : 66;
      img.data[offset + 3] = Math.round(Math.abs(grain) * 26);
    }
    tileCtx.putImageData(img, 0, 0);
    this.paperPattern = this.ctx.createPattern(tile, "repeat");
  }

  public analyzeCurrentImage(): MapLivingLayer | null {
    const scene = this.scene;
    if (!scene) return null;
    const img = this.ensureImage(scene.playerSrc);
    if (!img) return null;
    return analyzeHtmlImageElementForLiving(
      img,
      scene.width,
      scene.height,
      scene.title,
    );
  }

  private bindEvents() {
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.canvas.addEventListener("dblclick", this.onDoubleClick);
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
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
    this.lightCanvas.width = this.canvas.width;
    this.lightCanvas.height = this.canvas.height;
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
      this.drag = null;
      this.hoveredPinId = null;
      this.projectedScreenPt = null;
      this.callbacks.onRulerReadout(null);
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      return;
    }
    this.lastTickMs = performance.now();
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

  private tryCapturePointer(pointerId: number) {
    if (this.projectedScreenPt) return;
    try {
      this.canvas.setPointerCapture(pointerId);
    } catch {}
  }

  public setScene(scene: MapScene, refit = false) {
    const changed = !this.scene || this.scene.id !== scene.id;
    this.scene = scene;
    this.ensureImage(scene.playerSrc);
    if (scene.gmSrc) this.ensureImage(scene.gmSrc);
    if (changed || refit) {
      this.drag = null;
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
    Object.assign(this.opts, patch);
    this.dirty = true;
  }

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

  private ensureImage(url: string): HTMLImageElement | null {
    const existing = this.imageCache.get(url);
    if (existing instanceof HTMLImageElement) return existing;
    if (existing === "loading" || existing === "error") return null;
    this.imageCache.set(url, "loading");
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      this.imageCache.set(url, img);
      this.dirty = true;
    };
    img.onerror = () => {
      this.imageCache.set(url, "error");
    };
    img.src = url;
    return null;
  }

  private ensureTile(key: string, url: string): HTMLImageElement | null {
    const existing = this.tileCache.get(key);
    if (existing instanceof HTMLImageElement) return existing;
    if (existing === "loading" || existing === "error") return null;
    this.tileCache.set(key, "loading");
    const img = new Image();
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
    if (!this.scene || this.scene.grid.type === "none") return null;
    const s = Math.max(12, this.scene.grid.sizePx);
    const cols = 4;
    const rows = 4;
    const cellH = isHexGrid(this.scene.grid.type) ? (s / SQRT3) * 1.5 : s;
    // Place calibration box near center of map, snapped to grid origin
    const centerCol = Math.max(
      0,
      Math.floor((this.scene.width * 0.5 - this.scene.grid.offsetX) / s) - 2,
    );
    const centerRow = Math.max(
      0,
      Math.floor((this.scene.height * 0.5 - this.scene.grid.offsetY) / cellH) - 2,
    );
    return {
      x: this.scene.grid.offsetX + centerCol * s,
      y: this.scene.grid.offsetY + centerRow * cellH,
      w: cols * s,
      h: rows * cellH,
    };
  }

  private onPointerDown = (e: PointerEvent) => {
    if (this.paused || !this.scene) return;
    const scr = this.eventToScreen(e);
    const w = this.screenToWorld(scr.x, scr.y);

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

    if (tool === "light-place") {
      this.callbacks.onAddLight?.(w.x, w.y);
      return;
    }

    if (tool === "grid-calibrate") {
      const box = this.getCalibrationBox();
      if (box) {
        const handleDist = Math.hypot(w.x - (box.x + box.w), w.y - (box.y + box.h));
        if (handleDist <= Math.max(22 / this.scale, 18)) {
          this.drag = {
            kind: "calibrate-resize",
            startWorld: w,
            offX0: this.scene.grid.offsetX,
            offY0: this.scene.grid.offsetY,
            size0: this.scene.grid.sizePx,
          };
          this.tryCapturePointer(e.pointerId);
          return;
        }
        if (w.x >= box.x && w.x <= box.x + box.w && w.y >= box.y && w.y <= box.y + box.h) {
          this.drag = {
            kind: "calibrate-move",
            startWorld: w,
            offX0: this.scene.grid.offsetX,
            offY0: this.scene.grid.offsetY,
            size0: this.scene.grid.sizePx,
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

      if (!hit.locked) {
        const origins = new Map<string, Point2D>();
        for (const id of nextSelected) {
          const item = this.scene.items.find((it) => it.id === id);
          if (item && !item.locked) {
            origins.set(id, { x: item.x, y: item.y });
          }
        }
        this.drag = {
          kind: "move",
          startWorld: w,
          origins,
          previewOffsets: new Map(),
          moved: false,
        };
        this.tryCapturePointer(e.pointerId);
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

    if (!this.drag) {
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

    if (this.drag.kind === "pan") {
      this.tx = this.drag.tx0 + (scr.x - this.drag.sx);
      this.ty = this.drag.ty0 + (scr.y - this.drag.sy);
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "calibrate-move") {
      const dx = w.x - this.drag.startWorld.x;
      const dy = w.y - this.drag.startWorld.y;
      this.callbacks.onGridCalibrate({
        offsetX: Math.round((this.drag.offX0 + dx) * 10) / 10,
        offsetY: Math.round((this.drag.offY0 + dy) * 10) / 10,
      });
      this.dirty = true;
      return;
    }

    if (this.drag.kind === "calibrate-resize") {
      const dx = (w.x - this.drag.startWorld.x) / 4;
      const nextSize = Math.max(16, Math.min(400, this.drag.size0 + dx));
      this.callbacks.onGridCalibrate({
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
    if (this.paused || !this.drag || !this.scene) return;
    if (this.externalInput && !this.projectedScreenPt) return;
    const d = this.drag;
    this.drag = null;
    if (!this.projectedScreenPt) {
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {}
    }

    if (d.kind === "move") {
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
        id: `draw-${Date.now()}`,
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
          id: `draw-${Date.now()}`,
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
    return Boolean(node.closest("[data-sheet-drawer]"));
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
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTickMs) / 1000));
    this.lastTickMs = now;
    const livingActive = Boolean(
      this.scene?.living?.enabled && this.scene.living.playing,
    );
    if (livingActive) {
      this.simTime += dt;
    }
    if (this.dirty || this.pings.length > 0 || livingActive) {
      this.render();
      this.dirty = false;
    }
    this.rafId = requestAnimationFrame(this.loop);
  };

  private render() {
    const { ctx, cssW, cssH, dpr, scene } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const living = scene?.living?.enabled ? scene.living : null;
    const styleMeta = LIVING_STYLES[living?.style ?? "none"];
    const atmoMeta = living ? LIVING_ATMOSPHERES[living.atmosphere] : null;
    const nightBackdrop = Boolean(
      living && living.style !== "none" && atmoMeta?.nightLike && living.style !== "midnight-table",
    );

    ctx.fillStyle = nightBackdrop ? "#1d2430" : styleMeta.backdrop;
    ctx.fillRect(0, 0, cssW, cssH);

    const dotStep = living && living.style !== "none" ? 24 : 36;
    ctx.fillStyle = nightBackdrop
      ? "rgba(210,224,245,0.08)"
      : styleMeta.dotColor;
    for (let y = (this.ty % dotStep + dotStep) % dotStep; y < cssH; y += dotStep) {
      for (let x = (this.tx % dotStep + dotStep) % dotStep; x < cssW; x += dotStep) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }

    if (living && living.style !== "none" && this.paperPattern) {
      ctx.save();
      ctx.globalAlpha = (living.paperGrain ?? 0.6) * (nightBackdrop ? 0.35 : 0.78);
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.restore();
    }

    if (living && living.style !== "none") {
      const vignetteGrad = ctx.createRadialGradient(
        cssW * 0.5,
        cssH * 0.5,
        Math.min(cssW, cssH) * 0.28,
        cssW * 0.5,
        cssH * 0.5,
        Math.max(cssW, cssH) * 0.78,
      );
      vignetteGrad.addColorStop(0, "rgba(0,0,0,0)");
      vignetteGrad.addColorStop(
        1,
        nightBackdrop || styleMeta.isNightUi
          ? "rgba(6,10,18,0.44)"
          : "rgba(116,96,68,0.16)",
      );
      ctx.fillStyle = vignetteGrad;
      ctx.fillRect(0, 0, cssW, cssH);
    }

    if (!scene) return;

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
    if (living && living.style !== "none") {
      this.drawLivingPaperCardBase(ctx, scene, living);
    } else {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 32 / this.scale;
      ctx.fillStyle = "#22252b";
      ctx.fillRect(0, 0, scene.width, scene.height);
      ctx.restore();
    }

    const baseImg = this.ensureImage(scene.playerSrc);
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
    if (gmView && scene.gmSrc && this.opts.gmOpacity > 0.01) {
      const gmImg = this.ensureImage(scene.gmSrc);
      if (gmImg) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, this.opts.gmOpacity));
        ctx.drawImage(gmImg, 0, 0, scene.width, scene.height);
        ctx.restore();
      }
    }

    // -----------------------------------------------------------------------
    // Layer 1.5: LIVING MAP ENHANCEMENT (Water ripples, Walkers, Atmosphere & Lights)
    // -----------------------------------------------------------------------
    if (living) {
      this.drawLivingMapOverlay(ctx, scene, living, gmView);
    }

    // -----------------------------------------------------------------------
    // Layer 2: GRID (Viewport-culled Square / Hex Even-R / Hex Odd-R)
    // -----------------------------------------------------------------------
    const gridOpacity =
      this.opts.tool === "grid-calibrate"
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
      this.drawToken(
        ctx,
        item,
        preview?.x ?? item.x,
        preview?.y ?? item.y,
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

    if (this.opts.tool === "grid-calibrate") {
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
    this.callbacks.onFrameRendered?.(this.canvas);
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

  private drawLivingPaperCardBase(
    ctx: CanvasRenderingContext2D,
    scene: MapScene,
    living: MapLivingLayer,
  ) {
    const styleMeta = LIVING_STYLES[living.style];
    const atmoMeta = LIVING_ATMOSPHERES[living.atmosphere];
    const pad = Math.max(12, Math.min(scene.width, scene.height) * 0.012);
    const depth = (living.cardElevation ?? 10) * Math.max(1, scene.width / 1200);
    const x0 = -pad;
    const y0 = -pad;
    const w = scene.width + pad * 2;
    const h = scene.height + pad * 2;

    // Soft multi-layer tabletop drop shadow
    ctx.save();
    for (let layer = 5; layer >= 1; layer -= 1) {
      const spread = layer * depth * 0.42;
      const shiftX = depth * 0.9 + layer * depth * 0.25;
      const shiftY = depth * 1.15 + layer * depth * 0.3;
      ctx.fillStyle = atmoMeta.nightLike
        ? "rgba(4, 8, 16, 0.14)"
        : "rgba(58, 48, 38, 0.055)";
      ctx.fillRect(
        x0 + shiftX - spread * 0.2,
        y0 + shiftY - spread * 0.2,
        w + spread * 0.4,
        h + spread * 0.4,
      );
    }

    // Extruded cardboard slab thickness on bottom and right edges
    ctx.fillStyle = styleMeta.cardEdgeDark;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + h);
    ctx.lineTo(x0 + w, y0 + h);
    ctx.lineTo(x0 + w + depth * 0.65, y0 + h + depth * 0.78);
    ctx.lineTo(x0 + depth * 0.65, y0 + h + depth * 0.78);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = styleMeta.cardEdgeLight;
    ctx.beginPath();
    ctx.moveTo(x0 + w, y0);
    ctx.lineTo(x0 + w + depth * 0.65, y0 + depth * 0.78);
    ctx.lineTo(x0 + w + depth * 0.65, y0 + h + depth * 0.78);
    ctx.lineTo(x0 + w, y0 + h);
    ctx.closePath();
    ctx.fill();

    // Mounted paper mat board
    ctx.fillStyle =
      living.style === "midnight-table"
        ? "#202938"
        : living.style === "parchment-atlas"
          ? "#f2e6cf"
          : "#f8f4ea";
    ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = styleMeta.cardBorder;
    ctx.lineWidth = Math.max(1.2, 1.4 / this.scale);
    ctx.strokeRect(x0, y0, w, h);
    ctx.restore();
  }

  private drawLivingMapOverlay(
    ctx: CanvasRenderingContext2D,
    scene: MapScene,
    living: MapLivingLayer,
    gmView: boolean,
  ) {
    const atmo = LIVING_ATMOSPHERES[living.atmosphere];
    const styleMeta = LIVING_STYLES[living.style];

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, scene.width, scene.height);
    ctx.clip();

    // 1. Subtle paper grain wash over base map so imported digital maps match tabletop feel
    if (living.style !== "none" && this.paperPattern && (living.paperGrain ?? 0) > 0.02) {
      ctx.save();
      ctx.globalAlpha = (living.paperGrain ?? 0.5) * 0.24;
      ctx.fillStyle = this.paperPattern;
      ctx.fillRect(0, 0, scene.width, scene.height);
      ctx.restore();
    }

    // 2. Animated water ripples inside declared water zones
    if (living.waterZones.length > 0) {
      for (const zone of living.waterZones) {
        if (zone.points.length < 3) continue;
        this.drawLivingWaterZone(ctx, zone, atmo.nightLike);
      }
    }

    // 3. Ambient map walkers / patrol silhouettes
    if (living.walkers.length > 0) {
      for (const walker of living.walkers) {
        this.drawLivingWalker(ctx, walker, atmo.nightLike);
      }
    }

    // 4. Offscreen atmosphere tint + punched light cones + warm light halos
    if (atmo.ambientAlpha > 0.01 || living.lights.length > 0) {
      this.drawLivingLightingPass(ctx, scene, living, gmView);
    }

    // 5. Weather particles (rain, snow, fireflies, dust)
    if (atmo.particleKind !== "none") {
      this.drawLivingParticles(ctx, scene, atmo.particleKind, atmo.nightLike);
    }

    // 6. Soft edge vignette + crisp inner ink border
    if (living.style !== "none") {
      const vig = living.vignette ?? 0.25;
      if (vig > 0.02) {
        const grad = ctx.createRadialGradient(
          scene.width * 0.5,
          scene.height * 0.5,
          Math.min(scene.width, scene.height) * 0.34,
          scene.width * 0.5,
          scene.height * 0.5,
          Math.hypot(scene.width, scene.height) * 0.56,
        );
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(
          1,
          atmo.nightLike
            ? `rgba(6, 10, 20, ${(vig * 0.85).toFixed(3)})`
            : `rgba(88, 66, 40, ${(vig * 0.52).toFixed(3)})`,
        );
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, scene.width, scene.height);
      }
      ctx.strokeStyle = styleMeta.cardBorder;
      ctx.lineWidth = Math.max(1, 1.2 / this.scale);
      ctx.strokeRect(0, 0, scene.width, scene.height);
    }

    ctx.restore();
  }

  private drawLivingWaterZone(
    ctx: CanvasRenderingContext2D,
    zone: { points: Point2D[]; rippleDensity?: number },
    nightLike: boolean,
  ) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of zone.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    ctx.save();
    ctx.beginPath();
    zone.points.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.clip();

    const density = Math.max(0.5, Math.min(2, zone.rippleDensity ?? 1));
    const stepX = Math.round(92 / density);
    const stepY = Math.round(64 / density);
    ctx.strokeStyle = nightLike
      ? "rgba(182, 220, 245, 0.24)"
      : "rgba(255, 252, 240, 0.52)";
    ctx.lineWidth = Math.max(1.4, 1.6 / this.scale);
    ctx.lineCap = "round";

    for (let wy = minY + stepY * 0.4; wy < maxY; wy += stepY) {
      for (let wx = minX + stepX * 0.4; wx < maxX; wx += stepX) {
        const seed = livingNoise(wx * 0.13 + wy * 0.29);
        if (seed < 0.24) continue;
        const drift = Math.sin(this.simTime * 1.55 + wx * 0.015 + wy * 0.02) * 10;
        const span = 14 + seed * 16;
        ctx.beginPath();
        ctx.moveTo(wx + drift - span, wy);
        ctx.quadraticCurveTo(wx + drift, wy - 4.2, wx + drift + span, wy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawLivingWalker(
    ctx: CanvasRenderingContext2D,
    walker: MapAmbientWalker,
    nightLike: boolean,
  ) {
    const pts = walker.points;
    if (pts.length < 2) return;
    let totalLen = 0;
    const segs: number[] = [];
    for (let idx = 0; idx < pts.length; idx += 1) {
      const a = pts[idx];
      const b = pts[(idx + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      segs.push(len);
      totalLen += len;
    }
    if (totalLen < 1) return;
    let dist = (this.simTime * walker.speed + (walker.phase ?? 0) * totalLen) % totalLen;
    let px = pts[0].x;
    let py = pts[0].y;
    for (let idx = 0; idx < pts.length; idx += 1) {
      const segLen = segs[idx];
      if (dist <= segLen || idx === pts.length - 1) {
        const ratio = segLen > 0.01 ? dist / segLen : 0;
        const a = pts[idx];
        const b = pts[(idx + 1) % pts.length];
        px = a.x + (b.x - a.x) * ratio;
        py = a.y + (b.y - a.y) * ratio;
        break;
      }
      dist -= segLen;
    }
    const bob = Math.sin(this.simTime * 6 + (walker.phase ?? 0) * 10) * 1.4;
    ctx.save();
    if (nightLike) {
      const lantern = ctx.createRadialGradient(px, py, 2, px, py, 44);
      lantern.addColorStop(0, "rgba(255, 214, 128, 0.5)");
      lantern.addColorStop(1, "rgba(255, 194, 92, 0)");
      ctx.fillStyle = lantern;
      ctx.beginPath();
      ctx.arc(px, py, 44, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(24, 20, 16, 0.28)";
    ctx.beginPath();
    ctx.ellipse(px + 2, py + 4, 7, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = walker.color;
    ctx.strokeStyle = "#241d17";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(px, py + bob, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f4ebd7";
    ctx.beginPath();
    ctx.arc(px - 1.5, py + bob - 1.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawLivingLightingPass(
    ctx: CanvasRenderingContext2D,
    scene: MapScene,
    living: MapLivingLayer,
    gmView: boolean,
  ) {
    const atmo = LIVING_ATMOSPHERES[living.atmosphere];
    const lctx = this.lightCtx;
    const { dpr } = this;

    // Step A: Build screen-aligned darkness/tint veil on offscreen lightCanvas & punch holes at lights
    if (atmo.ambientAlpha > 0.01) {
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      lctx.clearRect(0, 0, this.lightCanvas.width, this.lightCanvas.height);
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.save();
      lctx.translate(this.tx, this.ty);
      lctx.scale(this.scale, this.scale);

      lctx.globalCompositeOperation = "source-over";
      lctx.globalAlpha = atmo.ambientAlpha;
      lctx.fillStyle = atmo.ambientColor;
      lctx.fillRect(0, 0, scene.width, scene.height);

      lctx.globalCompositeOperation = "destination-out";
      lctx.globalAlpha = 1;
      for (let idx = 0; idx < living.lights.length; idx += 1) {
        const light = living.lights[idx];
        const flicker = light.flicker
          ? 1 + Math.sin(this.simTime * 5.2 + idx * 2.3) * 0.045 + Math.cos(this.simTime * 8.7 + idx) * 0.025
          : 1;
        const rad = light.radius * flicker;
        const punch = lctx.createRadialGradient(
          light.x,
          light.y,
          rad * 0.08,
          light.x,
          light.y,
          rad,
        );
        punch.addColorStop(0, `rgba(0,0,0,${(0.95 * light.intensity).toFixed(3)})`);
        punch.addColorStop(0.55, `rgba(0,0,0,${(0.45 * light.intensity).toFixed(3)})`);
        punch.addColorStop(1, "rgba(0,0,0,0)");
        lctx.fillStyle = punch;
        lctx.beginPath();
        lctx.arc(light.x, light.y, rad, 0, Math.PI * 2);
        lctx.fill();
      }
      lctx.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.lightCanvas, 0, 0);
      ctx.restore();
    }

    // Step B: Warm additive glow halos for lights (stronger at dusk/night, subtle at day)
    if (living.lights.length > 0 && atmo.lightGlowBoost > 0.05) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      for (let idx = 0; idx < living.lights.length; idx += 1) {
        const light = living.lights[idx];
        const flicker = light.flicker
          ? 1 + Math.sin(this.simTime * 4.8 + idx * 1.9) * 0.05
          : 1;
        const rad = light.radius * 0.9 * flicker;
        const alpha = Math.min(0.68, light.intensity * atmo.lightGlowBoost * 0.58);
        const glow = ctx.createRadialGradient(
          light.x,
          light.y,
          2,
          light.x,
          light.y,
          rad,
        );
        glow.addColorStop(0, light.color);
        glow.addColorStop(1, "rgba(255, 190, 96, 0)");
        ctx.globalAlpha = alpha;
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(light.x, light.y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Step C: When placing lights as GM, draw subtle dashed light handles
    if (gmView && this.opts.tool === "light-place") {
      ctx.save();
      for (const light of living.lights) {
        ctx.strokeStyle = "rgba(255, 214, 118, 0.85)";
        ctx.lineWidth = 1.8 / this.scale;
        ctx.setLineDash([6 / this.scale, 4 / this.scale]);
        ctx.beginPath();
        ctx.arc(light.x, light.y, light.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#ffd97d";
        ctx.beginPath();
        ctx.arc(light.x, light.y, 7 / this.scale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawLivingParticles(
    ctx: CanvasRenderingContext2D,
    scene: MapScene,
    kind: "rain" | "snow" | "dust" | "fireflies" | "mist",
    nightLike: boolean,
  ) {
    ctx.save();
    const t = this.simTime;
    if (kind === "rain") {
      ctx.strokeStyle = "rgba(205, 228, 248, 0.36)";
      ctx.lineWidth = Math.max(1.2, 1.3 / this.scale);
      ctx.lineCap = "round";
      for (const p of this.livingParticles) {
        const px =
          (((p.sx * scene.width - t * 140 * p.speed) % scene.width) + scene.width) %
          scene.width;
        const py =
          (((p.sy * scene.height + t * 420 * p.speed) % scene.height) + scene.height) %
          scene.height;
        const len = 18 + p.size * 14;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - len * 0.28, py + len);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (kind === "snow") {
      ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
      for (const p of this.livingParticles) {
        const px =
          (((p.sx * scene.width + Math.sin(t * 0.9 + p.phase) * 34 + t * 22 * p.speed) %
            scene.width) +
            scene.width) %
          scene.width;
        const py =
          (((p.sy * scene.height + t * 52 * p.speed) % scene.height) + scene.height) %
          scene.height;
        ctx.beginPath();
        ctx.arc(px, py, 2.2 + p.size * 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (kind === "fireflies") {
      for (const p of this.livingParticles) {
        const px =
          p.sx * scene.width + Math.sin(t * 0.55 * p.speed + p.phase) * 48;
        const py =
          p.sy * scene.height + Math.cos(t * 0.48 * p.speed + p.phase) * 36;
        const pulse = 0.28 + 0.62 * (0.5 + 0.5 * Math.sin(t * 2.4 + p.phase));
        ctx.fillStyle = `rgba(255, 224, 134, ${pulse.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px, py, 2.4 + p.size * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    // Subtle floating dust motes
    ctx.fillStyle = nightLike
      ? "rgba(240, 228, 198, 0.22)"
      : "rgba(255, 248, 224, 0.34)";
    for (let idx = 0; idx < this.livingParticles.length; idx += 2) {
      const p = this.livingParticles[idx];
      const px =
        (((p.sx * scene.width + Math.sin(t * 0.35 + p.phase) * 28 + t * 10) %
          scene.width) +
          scene.width) %
        scene.width;
      const py =
        (((p.sy * scene.height + Math.cos(t * 0.3 + p.phase) * 22) % scene.height) +
          scene.height) %
        scene.height;
      ctx.beginPath();
      ctx.arc(px, py, 1.8 + p.size * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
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
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("dblclick", this.onDoubleClick);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    this.imageCache.clear();
    this.tileCache.clear();
  }
}
