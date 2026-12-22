import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type { Member } from "../../domain/types";
import type { BlueprintPalette } from "./blueprintPalette.ts";
import type { BlueprintStore } from "./blueprintStore.ts";
import {
  isNotePinLabel,
  type HoveredNotePinState,
  type ResolvedNotePin,
} from "./notePinUtils.ts";
import {
  clampHoloCamera,
  createDefaultHoloCamera,
  hitTestHolo3D,
  renderHolo3DScene,
  type CameraMatrices,
  type Holo3DCamera,
  type Holo3DHitResult,
  type Holo3DHitZones,
} from "./holo3dEngine.ts";
import {
  createSolid3DController,
  type Solid3DController,
  type Solid3DOverlayLabel,
  type Solid3DQualityMode,
  type Solid3DStackMode,
  type Solid3DStyleMode,
} from "./solid3dScene.js";
import type {
  BlueprintDoorState,
  BlueprintFloorSnapshot,
  BlueprintRadarPing,
  BlueprintSelection,
  BlueprintToken,
  BlueprintTokenDragPreview,
  BlueprintTool,
} from "./types.ts";

export interface CadMapHolo3DProps {
  store: BlueprintStore;
  floor: BlueprintFloorSnapshot;
  stackFloors: BlueprintFloorSnapshot[];
  stackMode: Solid3DStackMode;
  onCycleStackMode: () => void;
  palette: BlueprintPalette;
  role: Member["role"];
  userId: string;
  previewAsPlayer: boolean;
  disabled: boolean;
  canAuthorMap: boolean;
  canMoveOwnToken: boolean;
  canMoveAnyToken: boolean;
  tool: BlueprintTool;
  selection: BlueprintSelection;
  onSelect: (sel: BlueprintSelection) => void;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
  pings: BlueprintRadarPing[];
  zoomSignal: number;
  fitSignal: number;
  onStatusMessage: (msg: string) => void;
  visibleNotePins: ReadonlyMap<string, ResolvedNotePin>;
  hoveredNotePinId: string | null;
  onHoverNotePin: (hover: HoveredNotePinState | null) => void;
  onRequestPinNote: (pos: { x: number; y: number; clientX: number; clientY: number }) => void;
  onOpenNote: (noteId: string) => void;
}

const DOOR_CYCLE: Record<BlueprintDoorState, BlueprintDoorState> = {
  closed: "open",
  open: "locked",
  locked: "closed",
};

const DOOR_LABELS: Record<BlueprintDoorState, string> = {
  open: "开启",
  closed: "闭合",
  locked: "锁定",
};

const STACK_MODE_LABELS: Record<Solid3DStackMode, string> = {
  below: "仅下层",
  all: "全层透视",
  off: "单层",
};

const QUALITY_STORAGE_KEY = "veilboard.cadMap3d.quality";

function hexToRgba(hex: string, alpha: number): string {
  const clean = String(hex || "#3dff7f").replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean.slice(0, 6);
  const parsed = Number.parseInt(full, 16);
  if (!Number.isFinite(parsed)) {
    return `rgba(61, 255, 127, ${alpha})`;
  }
  const red = (parsed >> 16) & 255;
  const green = (parsed >> 8) & 255;
  const blue = parsed & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function loadStoredQualityMode(): Solid3DQualityMode {
  try {
    const raw = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (raw === "balanced" || raw === "high") return raw;
  } catch {
    // ignore storage failures
  }
  return "high";
}

export function CadMapHolo3D({
  store,
  floor,
  stackFloors,
  stackMode,
  onCycleStackMode,
  palette,
  role,
  userId,
  previewAsPlayer,
  disabled,
  canAuthorMap,
  canMoveOwnToken,
  canMoveAnyToken,
  tool,
  selection,
  onSelect,
  dragPreviews,
  pings,
  zoomSignal,
  fitSignal,
  onStatusMessage,
  visibleNotePins,
  hoveredNotePinId,
  onHoverNotePin,
  onRequestPinNote,
  onOpenNote,
}: CadMapHolo3DProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<Solid3DController | null>(null);
  const rafIdRef = useRef<number>(0);
  const floorTabRectsRef = useRef<
    Array<{ floorId: string; x: number; y: number; w: number; h: number }>
  >([]);

  const [size, setSize] = useState({ width: 960, height: 560 });
  const [renderBackend, setRenderBackend] = useState<"webgpu" | "fallback2d">(
    "webgpu",
  );
  const [controllerReady, setControllerReady] = useState(false);
  const [styleMode, setStyleMode] = useState<Solid3DStyleMode>("industrial");
  const [qualityMode, setQualityMode] = useState<Solid3DQualityMode>(() =>
    loadStoredQualityMode(),
  );
  const [camera, setCamera] = useState<Holo3DCamera>(() =>
    createDefaultHoloCamera(floor.header.gridW, floor.header.gridH),
  );
  const [hoveredDoorId, setHoveredDoorId] = useState<string | null>(null);
  const [hoveredCell, setHoveredCell] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [hoverHint, setHoverHint] = useState<string>("");

  const lastRenderRef = useRef<{
    matrices: CameraMatrices;
    hitZones: Holo3DHitZones;
    activeBaseY: number;
  } | null>(null);

  const dragStateRef = useRef<{
    pointerId: number;
    mode: "orbit" | "pan";
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  const fogEnforced = role !== "gm" || previewAsPlayer;

  const viewerFloor = useMemo(
    () => ({
      ...floor,
      labels: floor.labels.filter(
        (item) => !isNotePinLabel(item) || visibleNotePins.has(item.id),
      ),
    }),
    [floor, visibleNotePins],
  );

  const alertNotePinIds = useMemo(() => {
    const ids: string[] = [];
    for (const [id, meta] of visibleNotePins.entries()) {
      if (meta.status === "secret" || meta.status === "missing") {
        ids.push(id);
      }
    }
    return ids;
  }, [visibleNotePins]);

  const canMoveToken = useCallback(
    (tok: BlueprintToken): boolean => {
      if (disabled || role === "observer") return false;
      if (canMoveAnyToken) return true;
      return canMoveOwnToken && tok.ownerUserId === userId;
    },
    [disabled, role, canMoveAnyToken, canMoveOwnToken, userId],
  );

  const prevDimsRef = useRef(`${floor.header.gridW}x${floor.header.gridH}`);
  useEffect(() => {
    const key = `${floor.header.gridW}x${floor.header.gridH}`;
    if (key !== prevDimsRef.current) {
      prevDimsRef.current = key;
      setCamera(createDefaultHoloCamera(floor.header.gridW, floor.header.gridH));
    }
    setSelectedTokenId(null);
  }, [floor.header.id, floor.header.gridW, floor.header.gridH]);

  useEffect(() => {
    if (selection?.kind === "token") {
      const tok = floor.tokens.find((t) => t.id === selection.id);
      if (tok && canMoveToken(tok)) {
        setSelectedTokenId(tok.id);
      } else {
        setSelectedTokenId(null);
      }
    } else if (selection === null) {
      setSelectedTokenId(null);
    }
  }, [selection, floor.tokens, canMoveToken]);

  const prevZoomRef = useRef(zoomSignal);
  useEffect(() => {
    if (zoomSignal === prevZoomRef.current) return;
    const delta = zoomSignal > prevZoomRef.current ? -1 : 1;
    prevZoomRef.current = zoomSignal;
    setCamera((c) =>
      clampHoloCamera(
        { ...c, distance: c.distance * (delta < 0 ? 0.84 : 1.18) },
        floor.header.gridW,
        floor.header.gridH,
      ),
    );
  }, [zoomSignal, floor.header.gridW, floor.header.gridH]);

  const prevFitRef = useRef(fitSignal);
  useEffect(() => {
    if (fitSignal === prevFitRef.current) return;
    prevFitRef.current = fitSignal;
    setCamera(createDefaultHoloCamera(floor.header.gridW, floor.header.gridH));
  }, [fitSignal, floor.header.gridW, floor.header.gridH]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setSize({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const styleModeRef = useRef(styleMode);
  styleModeRef.current = styleMode;
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const stackModeRef = useRef(stackMode);
  stackModeRef.current = stackMode;
  const stackFloorsLengthRef = useRef(stackFloors.length);
  stackFloorsLengthRef.current = stackFloors.length;
  const qualityModeRef = useRef(qualityMode);
  qualityModeRef.current = qualityMode;

  const drawOverlay2D = useCallback((items: Solid3DOverlayLabel[]) => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;

    const { width, height } = sizeRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.floor(width * dpr));
    const targetH = Math.max(1, Math.floor(height * dpr));
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const isInd = styleModeRef.current === "industrial";
    const pal = paletteRef.current;
    const nextTabs: Array<{
      floorId: string;
      x: number;
      y: number;
      w: number;
      h: number;
    }> = [];

    const rawFloorTabs: Array<{
      item: Solid3DOverlayLabel;
      label: string;
      bw: number;
      bh: number;
      bx: number;
      by: number;
    }> = [];

    for (const item of items) {
      if (item.kind === "label") {
        const fontSize = item.size === "md" ? 12 : 10.5;
        ctx.font = `700 ${fontSize}px "JetBrains Mono", "Courier New", monospace`;
        const textW = ctx.measureText(item.text).width;
        const padX = 6;
        const boxW = textW + padX * 2;
        const boxH = fontSize + 6;
        const bx = item.sx - boxW * 0.5;
        const by = item.sy - boxH * 0.5;
        ctx.fillStyle = hexToRgba(pal.bg, isInd ? 0.82 : 0.86);
        ctx.strokeStyle = hexToRgba(pal.ink, isInd ? 0.42 : 0.56);
        ctx.lineWidth = 1;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);
        ctx.fillStyle = pal.bright;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(item.text, item.sx, item.sy);
      } else if (item.kind === "token") {
        const caption = item.subtext
          ? `[${item.subtext}] ${item.text}`
          : item.text;
        ctx.font = '700 10.5px "JetBrains Mono", "Courier New", monospace';
        const textW = ctx.measureText(caption).width;
        const boxW = textW + 20;
        const boxH = 19;
        const bx = item.sx - boxW * 0.5;
        const by = item.sy - boxH - 4;
        ctx.fillStyle = item.active
          ? hexToRgba(pal.panel, 0.94)
          : hexToRgba(pal.bg, 0.88);
        ctx.strokeStyle = item.active
          ? pal.bright
          : item.color || hexToRgba(pal.ink, 0.72);
        ctx.lineWidth = item.active ? 1.6 : 1;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);

        ctx.fillStyle = item.color || pal.ink;
        ctx.beginPath();
        ctx.arc(bx + 8, by + boxH * 0.5, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pal.bright;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(caption, bx + 15, by + boxH * 0.5 + 0.5);
      } else if (item.kind === "note_pin") {
        const accent = item.color || pal.bright;
        const r = 10;
        ctx.save();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(item.sx, item.sy - r);
        ctx.lineTo(item.sx + r, item.sy);
        ctx.lineTo(item.sx, item.sy + r);
        ctx.lineTo(item.sx - r, item.sy);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      } else if (item.kind === "floor_tab") {
        const label = item.subtext
          ? `${item.text} · ${item.subtext}`
          : item.text;
        ctx.font = '700 10.5px "JetBrains Mono", "Courier New", monospace';
        const textW = ctx.measureText(label).width;
        const bw = textW + 14;
        const bh = 20;
        const bx = Math.max(10, Math.min(width - bw - 10, item.sx - bw * 0.5));
        const by = Math.max(46, Math.min(height - bh - 34, item.sy - bh * 0.5));
        rawFloorTabs.push({ item, label, bw, bh, bx, by });
      }
    }

    // Prevent stacked floor tabs from overlapping near viewport edges
    rawFloorTabs.sort((a, b) => a.by - b.by);
    for (let i = 1; i < rawFloorTabs.length; i += 1) {
      const prev = rawFloorTabs[i - 1]!;
      const curr = rawFloorTabs[i]!;
      if (
        Math.abs(curr.bx - prev.bx) < Math.max(curr.bw, prev.bw) &&
        curr.by < prev.by + prev.bh + 4
      ) {
        curr.by = prev.by + prev.bh + 4;
      }
    }
    const maxBottom = height - 34;
    if (rawFloorTabs.length > 0) {
      const last = rawFloorTabs[rawFloorTabs.length - 1]!;
      if (last.by + last.bh > maxBottom) {
        const overflow = last.by + last.bh - maxBottom;
        for (const tab of rawFloorTabs) {
          tab.by = Math.max(46, tab.by - overflow);
        }
      }
    }

    for (const { item, label, bw, bh, bx, by } of rawFloorTabs) {
      ctx.font = '700 10.5px "JetBrains Mono", "Courier New", monospace';
      ctx.fillStyle = item.active
        ? hexToRgba(pal.panel, 0.95)
        : hexToRgba(pal.bg, 0.82);
      ctx.strokeStyle = item.active
        ? pal.ink
        : hexToRgba(pal.dim, 0.75);
      ctx.lineWidth = item.active ? 1.5 : 1;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = item.active ? pal.bright : hexToRgba(pal.ink, 0.88);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, bx + bw * 0.5, by + bh * 0.5 + 0.5);
      nextTabs.push({ floorId: item.id, x: bx, y: by, w: bw, h: bh });
    }

    floorTabRectsRef.current = nextTabs;

    const cam = cameraRef.current;
    const styleTag = isInd ? "工业实体" : "终端实体";
    const qualTag = qualityModeRef.current === "balanced" ? "流畅" : "高质";
    const stackTag =
      stackModeRef.current !== "off" && stackFloorsLengthRef.current > 1
        ? ` · ${STACK_MODE_LABELS[stackModeRef.current]} ${stackFloorsLengthRef.current}F`
        : "";
    ctx.font = '600 10px "JetBrains Mono", "Courier New", monospace';
    ctx.fillStyle = hexToRgba(pal.ink, 0.74);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(
      `SOLID-3D [${styleTag}·${qualTag}] // YAW ${Math.round(((cam.yaw * 180) / Math.PI) % 360)}° · PITCH ${Math.round((cam.pitch * 180) / Math.PI)}°${stackTag}`,
      14,
      height - 14,
    );
    ctx.restore();
  }, []);

  const scheduleWebGpuFrame = useCallback(() => {
    if (rafIdRef.current) return;
    const tick = (ts: number) => {
      rafIdRef.current = 0;
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      const keepGoing = ctrl.render(ts);
      drawOverlay2D(ctrl.getOverlayItems());
      if (keepGoing) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      }
    };
    rafIdRef.current = window.requestAnimationFrame(tick);
  }, [drawOverlay2D]);

  // Initialize WebGPU Solid 3D controller with graceful fallback to 2D Holo
  useEffect(() => {
    if (renderBackend !== "webgpu") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setControllerReady(false);

    createSolid3DController(canvas)
      .then((ctrl) => {
        if (cancelled) {
          ctrl.dispose();
          return;
        }
        controllerRef.current = ctrl;
        ctrl.setQuality(qualityModeRef.current);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctrl.resize(sizeRef.current.width, sizeRef.current.height, dpr);
        ctrl.setCamera(cameraRef.current);
        setControllerReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setRenderBackend("fallback2d");
        }
      });

    return () => {
      cancelled = true;
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      controllerRef.current?.dispose();
      controllerRef.current = null;
      setControllerReady(false);
    };
  }, [renderBackend]);

  useEffect(() => {
    if (renderBackend !== "webgpu" || !controllerReady) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.setQuality(qualityMode);
    scheduleWebGpuFrame();
  }, [renderBackend, controllerReady, qualityMode, scheduleWebGpuFrame]);

  useEffect(() => {
    if (renderBackend !== "webgpu" || !controllerReady) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctrl.resize(size.width, size.height, dpr);
    scheduleWebGpuFrame();
  }, [renderBackend, controllerReady, size.width, size.height, scheduleWebGpuFrame]);

  useEffect(() => {
    if (renderBackend !== "webgpu" || !controllerReady) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.setCamera(camera);
    scheduleWebGpuFrame();
  }, [renderBackend, controllerReady, camera, scheduleWebGpuFrame]);

  useEffect(() => {
    if (renderBackend !== "webgpu" || !controllerReady) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.syncScene({
      activeFloor: viewerFloor,
      stackFloors,
      stackMode,
      fogEnforced,
      styleMode,
      palette,
      selection,
      selectedTokenId,
      dragPreviews,
      pings,
      alertNotePinIds,
    });
    scheduleWebGpuFrame();
  }, [
    renderBackend,
    controllerReady,
    viewerFloor,
    stackFloors,
    stackMode,
    fogEnforced,
    styleMode,
    palette,
    selection,
    selectedTokenId,
    dragPreviews,
    pings,
    alertNotePinIds,
    scheduleWebGpuFrame,
  ]);

  // Lightweight hover update without rebuilding floor architecture meshes
  useEffect(() => {
    if (renderBackend !== "webgpu" || !controllerReady) return;
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.setHoverState({
      hoveredDoorId,
      hoveredNotePinId,
      hoveredCell,
      selectedTokenId,
      fogEnforced,
      dragPreviews,
    });
    scheduleWebGpuFrame();
  }, [
    renderBackend,
    controllerReady,
    hoveredDoorId,
    hoveredNotePinId,
    hoveredCell,
    selectedTokenId,
    fogEnforced,
    dragPreviews,
    scheduleWebGpuFrame,
  ]);

  // Fallback 2D holographic renderer when WebGPU is unavailable
  const needsAnimation = pings.length > 0;

  const paint = useCallback(
    (nowMs: number) => {
      if (renderBackend !== "fallback2d") return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor(size.width * dpr));
      const targetH = Math.max(1, Math.floor(size.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastRenderRef.current = renderHolo3DScene(ctx, {
        activeFloor: viewerFloor,
        stackFloors,
        multiFloorXray: stackMode !== "off",
        stackMode,
        palette,
        camera,
        width: size.width,
        height: size.height,
        fogEnforced,
        selection,
        hoveredDoorId,
        hoveredNotePinId,
        hoveredCell,
        selectedTokenId,
        dragPreviews,
        pings,
        nowMs,
      });
      ctx.restore();
    },
    [
      renderBackend,
      size.width,
      size.height,
      viewerFloor,
      stackFloors,
      stackMode,
      palette,
      camera,
      fogEnforced,
      selection,
      hoveredDoorId,
      hoveredNotePinId,
      hoveredCell,
      selectedTokenId,
      dragPreviews,
      pings,
    ],
  );

  useEffect(() => {
    if (renderBackend !== "fallback2d") return;
    paint(performance.now());
    if (!needsAnimation) return;
    let raf = 0;
    const tick = (ts: number) => {
      paint(ts);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [renderBackend, paint, needsAnimation]);

  const getLocalCoords = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const performHitTest = (x: number, y: number): Holo3DHitResult => {
    if (renderBackend === "webgpu") {
      for (const tab of floorTabRectsRef.current) {
        if (x >= tab.x && x <= tab.x + tab.w && y >= tab.y && y <= tab.y + tab.h) {
          return { kind: "floor_tab", floorId: tab.floorId };
        }
      }
      return controllerRef.current?.hitTest(x, y) ?? null;
    }
    const renderInfo = lastRenderRef.current;
    if (!renderInfo) return null;
    return hitTestHolo3D(
      x,
      y,
      floor,
      fogEnforced,
      renderInfo.matrices,
      renderInfo.hitZones,
      renderInfo.activeBaseY,
    );
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const isPan = e.button === 2 || e.button === 1 || e.shiftKey;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      mode: isPan ? "pan" : "orbit",
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      if (
        !drag.moved &&
        Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5
      ) {
        drag.moved = true;
      }
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      if (drag.moved) {
        onHoverNotePin(null);
        if (drag.mode === "orbit") {
          setCamera((c) =>
            clampHoloCamera(
              {
                ...c,
                yaw: c.yaw - dx * 0.0085,
                pitch: c.pitch + dy * 0.007,
              },
              floor.header.gridW,
              floor.header.gridH,
            ),
          );
        } else {
          setCamera((c) => {
            const panSpeed = c.distance * 0.0018;
            const cosY = Math.cos(c.yaw);
            const sinY = Math.sin(c.yaw);
            const moveX = (-dx * cosY - dy * sinY) * panSpeed;
            const moveZ = (dx * sinY - dy * cosY) * panSpeed;
            return clampHoloCamera(
              {
                ...c,
                targetX: c.targetX + moveX,
                targetZ: c.targetZ + moveZ,
              },
              floor.header.gridW,
              floor.header.gridH,
            );
          });
        }
      }
      return;
    }

    const { x, y } = getLocalCoords(e);
    const hit = performHitTest(x, y);
    if (hit?.kind === "door") {
      if (hoveredNotePinId) onHoverNotePin(null);
      setHoveredDoorId(hit.door.id);
      setHoveredCell(null);
      setHoverHint(
        canAuthorMap
          ? `防爆门 (${DOOR_LABELS[hit.door.state]}) · 点击切换状态`
          : `防爆门 (${DOOR_LABELS[hit.door.state]})`,
      );
      if (canvasRef.current) canvasRef.current.style.cursor = "pointer";
    } else if (hit?.kind === "note_pin" && hit.label.noteId) {
      setHoveredDoorId(null);
      setHoveredCell(null);
      const resolved = visibleNotePins.get(hit.label.id);
      onHoverNotePin({
        labelId: hit.label.id,
        noteId: hit.label.noteId,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      setHoverHint(
        canAuthorMap
          ? `线索便签 [${resolved?.title || hit.label.text}] · 点击选中 / 再次点击打开档案`
          : `线索便签 [${resolved?.title || hit.label.text}] · 点击打开完整档案`,
      );
      if (canvasRef.current) canvasRef.current.style.cursor = "pointer";
    } else if (hit?.kind === "token") {
      if (hoveredNotePinId) onHoverNotePin(null);
      setHoveredDoorId(null);
      setHoveredCell(null);
      setHoverHint(
        canMoveToken(hit.token)
          ? `棋子 [${hit.token.label || hit.token.glyph}] · 点击选中后点地板移动`
          : `棋子 [${hit.token.label || hit.token.glyph}]`,
      );
      if (canvasRef.current) canvasRef.current.style.cursor = "pointer";
    } else if (hit?.kind === "floor_tab") {
      if (hoveredNotePinId) onHoverNotePin(null);
      setHoveredDoorId(null);
      setHoveredCell(null);
      setHoverHint("点击切换至该楼层");
      if (canvasRef.current) canvasRef.current.style.cursor = "pointer";
    } else if (hit?.kind === "cell") {
      if (hoveredNotePinId) onHoverNotePin(null);
      setHoveredDoorId(null);
      setHoveredCell({ x: hit.x, y: hit.y });
      if (tool === "note_pin" && canAuthorMap) {
        setHoverHint(`点击将便签钉在 (${hit.x}, ${hit.y})`);
        if (canvasRef.current) canvasRef.current.style.cursor = "crosshair";
      } else if (selectedTokenId) {
        setHoverHint(
          hit.walkable
            ? `点击移动棋子至 (${hit.x}, ${hit.y})`
            : `(${hit.x}, ${hit.y}) 不可通行`,
        );
        if (canvasRef.current) canvasRef.current.style.cursor = "";
      } else {
        setHoverHint(`GRID (${hit.x}, ${hit.y})`);
        if (canvasRef.current) canvasRef.current.style.cursor = "";
      }
    } else {
      if (hoveredNotePinId) onHoverNotePin(null);
      setHoveredDoorId(null);
      setHoveredCell(null);
      setHoverHint("");
      if (canvasRef.current) canvasRef.current.style.cursor = "";
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      dragStateRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (drag.moved || e.button !== 0) return;
    }

    const { x, y } = getLocalCoords(e);
    const hit = performHitTest(x, y);
    if (!hit) {
      onSelect(null);
      setSelectedTokenId(null);
      return;
    }

    if (hit.kind === "floor_tab") {
      if (hit.floorId !== floor.header.id) {
        void store.selectFloor(hit.floorId);
      }
      return;
    }

    if ((tool === "ping" || e.altKey) && role !== "observer") {
      if (hit.kind === "cell") {
        const ok = store.sendRadarPing(hit.x, hit.y);
        if (!ok) onStatusMessage("雷达 Ping 冷却中（每秒最多 1 次）");
      } else if (hit.kind === "door") {
        store.sendRadarPing(hit.door.x, hit.door.y);
      } else if (hit.kind === "token") {
        store.sendRadarPing(hit.token.x, hit.token.y);
      }
      return;
    }

    if (hit.kind === "token") {
      onSelect({ kind: "token", id: hit.token.id });
      if (canMoveToken(hit.token)) {
        setSelectedTokenId((prev) =>
          prev === hit.token.id ? null : hit.token.id,
        );
      } else {
        setSelectedTokenId(null);
      }
      return;
    }

    if (hit.kind === "note_pin") {
      const resolved = visibleNotePins.get(hit.label.id);
      const alreadySelected =
        selection?.kind === "label" && selection.id === hit.label.id;
      onSelect({ kind: "label", id: hit.label.id });
      setSelectedTokenId(null);
      if (resolved?.note) {
        if (!canAuthorMap || alreadySelected || e.detail >= 2) {
          onOpenNote(resolved.noteId);
        }
      } else if (resolved?.status === "missing") {
        onStatusMessage("该图钉关联的便签已被删除，可在右侧面板重绑或移除。");
      }
      return;
    }

    if (hit.kind === "door") {
      onSelect({ kind: "door", id: hit.door.id });
      setSelectedTokenId(null);
      if (canAuthorMap && !disabled) {
        const nextState = DOOR_CYCLE[hit.door.state];
        void store.commitFloorBodyEdit((body) => ({
          ...body,
          doors: body.doors.map((d) =>
            d.id === hit.door.id ? { ...d, state: nextState } : d,
          ),
        }));
        onStatusMessage(`防爆门已切换为：${DOOR_LABELS[nextState]}`);
      }
      return;
    }

    if (hit.kind === "cell") {
      if (tool === "note_pin" && canAuthorMap && !disabled) {
        onHoverNotePin(null);
        onRequestPinNote({
          x: hit.x + 0.5,
          y: hit.y + 0.5,
          clientX: e.clientX,
          clientY: e.clientY,
        });
        return;
      }
      if (selectedTokenId) {
        const tok = floor.tokens.find((t) => t.id === selectedTokenId);
        if (!tok || !canMoveToken(tok)) {
          setSelectedTokenId(null);
          return;
        }
        if (!hit.walkable || (fogEnforced && !hit.revealed)) {
          onStatusMessage("目标格不可通行或尚未揭示，无法移动棋子。");
          return;
        }
        void store
          .moveToken(tok.id, hit.x, hit.y)
          .then(() => {
            onStatusMessage(
              `已将 [${tok.label || tok.glyph}] 移至 (${hit.x}, ${hit.y})`,
            );
          })
          .catch(() => {});
        return;
      }
      onSelect(null);
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.1 : 0.91;
    setCamera((c) =>
      clampHoloCamera(
        { ...c, distance: c.distance * factor },
        floor.header.gridW,
        floor.header.gridH,
      ),
    );
  };

  const selectedToken = selectedTokenId
    ? floor.tokens.find((t) => t.id === selectedTokenId) ?? null
    : null;

  return (
    <div
      ref={wrapRef}
      className="cad-map-canvas-wrap cad-map-holo3d-wrap"
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        key={renderBackend}
        ref={canvasRef}
        className={`cad-map-canvas cad-map-holo3d-canvas ${selectedToken ? "moving-token" : ""}`}
        aria-label="3D 实体工程蓝图视图"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setHoveredDoorId(null);
          setHoveredCell(null);
          setHoverHint("");
          onHoverNotePin(null);
          if (canvasRef.current) canvasRef.current.style.cursor = "";
        }}
        onWheel={handleWheel}
      />
      {renderBackend === "webgpu" && (
        <canvas
          ref={overlayCanvasRef}
          className="cad-map-holo3d-overlay"
          aria-hidden="true"
        />
      )}

      <div className="cad-map-holo-hud" role="toolbar" aria-label="3D 实体视角控制">
        {renderBackend === "webgpu" ? (
          <>
            <button
              type="button"
              className={`cad-map-btn ${styleMode === "industrial" ? "active" : ""}`}
              title="切换冷战工业实体 PBR 与终端实体 PBR 材质风格"
              onClick={() =>
                setStyleMode((m) => (m === "industrial" ? "terminal" : "industrial"))
              }
            >
              {styleMode === "industrial" ? "工业实体" : "终端实体"}
            </button>
            <button
              type="button"
              className={`cad-map-btn ${qualityMode === "balanced" ? "active" : ""}`}
              title={
                qualityMode === "high"
                  ? "当前为高质渲染（4×MSAA · 2048阴影 · 局域点光）；点击切至流畅省电档（核显/轻薄本推荐）"
                  : "当前为流畅省电档（1×MSAA · 1024阴影 · 1×DPR）；点击切回高质渲染"
              }
              onClick={() =>
                setQualityMode((prev) => {
                  const next = prev === "high" ? "balanced" : "high";
                  try {
                    window.localStorage.setItem(QUALITY_STORAGE_KEY, next);
                  } catch {
                    // ignore
                  }
                  return next;
                })
              }
            >
              {qualityMode === "high" ? "画质:高" : "画质:流畅"}
            </button>
          </>
        ) : (
          <span className="cad-map-holo-fallback-tag">2D 全息降级</span>
        )}
        <button
          type="button"
          className={`cad-map-btn ${stackMode !== "off" ? "active" : ""}`}
          aria-pressed={stackMode !== "off"}
          disabled={stackFloors.length <= 1}
          title={
            stackFloors.length <= 1
              ? "当前蓝图仅有 1 层；添加或生成多层后可开启多层透视"
              : "循环切换：仅下层（隐藏上层不挡视线）→ 全层透视（上层极淡轮廓）→ 单层"
          }
          onClick={onCycleStackMode}
        >
          {STACK_MODE_LABELS[stackMode]} ({stackFloors.length}F)
        </button>
        <button
          type="button"
          className="cad-map-btn"
          onClick={() =>
            setCamera(
              createDefaultHoloCamera(floor.header.gridW, floor.header.gridH),
            )
          }
        >
          等距 ISO
        </button>
        <button
          type="button"
          className="cad-map-btn"
          onClick={() =>
            setCamera((c) =>
              clampHoloCamera(
                { ...c, pitch: 0.42 },
                floor.header.gridW,
                floor.header.gridH,
              ),
            )
          }
        >
          低角 LOW
        </button>
        <button
          type="button"
          className="cad-map-btn"
          onClick={() =>
            setCamera((c) =>
              clampHoloCamera(
                { ...c, pitch: 1.42, yaw: 0 },
                floor.header.gridW,
                floor.header.gridH,
              ),
            )
          }
        >
          俯视 TOP
        </button>
      </div>

      <div className="cad-map-holo-hint" role="status">
        {selectedToken ? (
          <span>
            已选棋子 <strong>[{selectedToken.label || selectedToken.glyph}]</strong>{" "}
            · 点击高亮地板移动 · 再次点击棋子取消
          </span>
        ) : hoverHint ? (
          <span>{hoverHint}</span>
        ) : (
          <span>
            左拖旋转 · 右拖/Shift平移 · 滚轮缩放
            {canAuthorMap ? " · 点门切换开关" : ""} · 点棋子后点地板移动
          </span>
        )}
      </div>
    </div>
  );
}
