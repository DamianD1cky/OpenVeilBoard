import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type { Member } from "../../domain/types";
import type { BlueprintPalette } from "./blueprintPalette.ts";
import type { BlueprintStore } from "./blueprintStore.ts";
import {
  clampHoloCamera,
  createDefaultHoloCamera,
  hitTestHolo3D,
  renderHolo3DScene,
  type CameraMatrices,
  type Holo3DCamera,
  type Holo3DHitZones,
} from "./holo3dEngine.ts";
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
  multiFloorXray: boolean;
  onToggleMultiFloorXray: () => void;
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

export function CadMapHolo3D({
  store,
  floor,
  stackFloors,
  multiFloorXray,
  onToggleMultiFloorXray,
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
}: CadMapHolo3DProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 960, height: 560 });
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

  const needsAnimation = pings.length > 0 || selectedTokenId !== null;

  const paint = useCallback(
    (nowMs: number) => {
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
        activeFloor: floor,
        stackFloors,
        multiFloorXray,
        palette,
        camera,
        width: size.width,
        height: size.height,
        fogEnforced,
        selection,
        hoveredDoorId,
        hoveredCell,
        selectedTokenId,
        dragPreviews,
        pings,
        nowMs,
      });
      ctx.restore();
    },
    [
      size.width,
      size.height,
      floor,
      stackFloors,
      multiFloorXray,
      palette,
      camera,
      fogEnforced,
      selection,
      hoveredDoorId,
      hoveredCell,
      selectedTokenId,
      dragPreviews,
      pings,
    ],
  );

  useEffect(() => {
    paint(performance.now());
    if (!needsAnimation) return;
    let raf = 0;
    const tick = (ts: number) => {
      paint(ts);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [paint, needsAnimation]);

  const getLocalCoords = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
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

    const renderInfo = lastRenderRef.current;
    if (!renderInfo) return;
    const { x, y } = getLocalCoords(e);
    const hit = hitTestHolo3D(
      x,
      y,
      floor,
      fogEnforced,
      renderInfo.matrices,
      renderInfo.hitZones,
      renderInfo.activeBaseY,
    );
    if (hit?.kind === "door") {
      setHoveredDoorId(hit.door.id);
      setHoveredCell(null);
      setHoverHint(
        canAuthorMap
          ? `防爆门 (${DOOR_LABELS[hit.door.state]}) · 点击切换状态`
          : `防爆门 (${DOOR_LABELS[hit.door.state]})`,
      );
    } else if (hit?.kind === "token") {
      setHoveredDoorId(null);
      setHoveredCell(null);
      setHoverHint(
        canMoveToken(hit.token)
          ? `棋子 [${hit.token.label || hit.token.glyph}] · 点击选中后点地板移动`
          : `棋子 [${hit.token.label || hit.token.glyph}]`,
      );
    } else if (hit?.kind === "floor_tab") {
      setHoveredDoorId(null);
      setHoveredCell(null);
      setHoverHint("点击切换至该楼层");
    } else if (hit?.kind === "cell") {
      setHoveredDoorId(null);
      setHoveredCell({ x: hit.x, y: hit.y });
      if (selectedTokenId) {
        setHoverHint(
          hit.walkable
            ? `点击移动棋子至 (${hit.x}, ${hit.y})`
            : `(${hit.x}, ${hit.y}) 不可通行`,
        );
      } else {
        setHoverHint(`GRID (${hit.x}, ${hit.y})`);
      }
    } else {
      setHoveredDoorId(null);
      setHoveredCell(null);
      setHoverHint("");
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

    const renderInfo = lastRenderRef.current;
    if (!renderInfo) return;
    const { x, y } = getLocalCoords(e);
    const hit = hitTestHolo3D(
      x,
      y,
      floor,
      fogEnforced,
      renderInfo.matrices,
      renderInfo.hitZones,
      renderInfo.activeBaseY,
    );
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
        ref={canvasRef}
        className={`cad-map-canvas cad-map-holo3d-canvas ${selectedToken ? "moving-token" : ""}`}
        aria-label="3D 全息工程蓝图视图"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setHoveredDoorId(null);
          setHoveredCell(null);
          setHoverHint("");
        }}
        onWheel={handleWheel}
      />

      <div className="cad-map-holo-hud" role="toolbar" aria-label="3D 全息视角控制">
        <button
          type="button"
          className={`cad-map-btn ${multiFloorXray ? "active" : ""}`}
          aria-pressed={multiFloorXray}
          disabled={stackFloors.length <= 1}
          title={
            stackFloors.length <= 1
              ? "当前蓝图仅有 1 层；添加或生成多层后可开启 X 光叠层透视"
              : "切换多楼层 X 光垂直叠放透视"
          }
          onClick={onToggleMultiFloorXray}
        >
          多层透视 ({stackFloors.length}F)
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
