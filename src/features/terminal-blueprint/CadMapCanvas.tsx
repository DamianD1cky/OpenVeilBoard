import {
  useEffect,
  useRef,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type { Member } from "../../domain/types";
import {
  expandSymmetricCells,
  isValidDoorSlot,
  mirrorStampRotation,
  pruneOrphanDoors,
} from "./autoTileKernel.ts";
import {
  cloneBitset,
  decodeBitsetBase64,
  encodeBitsetBase64,
  fillRectBits,
  setGridBit,
} from "./bitset.ts";
import type { BlueprintPalette } from "./blueprintPalette.ts";
import {
  buildRenderScene,
  fitViewportToFloor,
  hitTestBlueprintEntity,
  renderBlueprint,
  screenToGrid,
  type BlueprintGeometryCache,
  type BlueprintPreviewOverlay,
  type BlueprintViewport,
} from "./blueprintRenderer.ts";
import type { BlueprintStore } from "./blueprintStore.ts";
import {
  PinchZoomTracker,
  computeAnchoredViewportTransform,
} from "../../lib/input/pinchZoomTracker.ts";
import type {
  BlueprintDoorState,
  BlueprintFloorSnapshot,
  BlueprintRadarPing,
  BlueprintRotation,
  BlueprintSelection,
  BlueprintStampKind,
  BlueprintTokenDragPreview,
  BlueprintTool,
} from "./types.ts";

export interface CadMapCanvasProps {
  store: BlueprintStore;
  floor: BlueprintFloorSnapshot;
  palette: BlueprintPalette;
  role: Member["role"];
  userId: string;
  previewAsPlayer: boolean;
  disabled: boolean;
  canAuthorMap?: boolean;
  canMoveOwnToken?: boolean;
  canMoveAnyToken?: boolean;
  isMobileTouch?: boolean;
  tool: BlueprintTool;
  stampKind: BlueprintStampKind;
  stampRotation: BlueprintRotation;
  symX: boolean;
  symY: boolean;
  selection: BlueprintSelection;
  onSelect: (next: BlueprintSelection) => void;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
  pings: BlueprintRadarPing[];
  viewportRef: MutableRefObject<BlueprintViewport | null>;
  zoomSignal: number;
  fitSignal: number;
  onStatusMessage: (msg: string) => void;
}

function bresenhamCells(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    out.push({ x: cx, y: cy });
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return out;
}

function lCorridorCells(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Array<{ x: number; y: number }> {
  const cells: Array<{ x: number; y: number }> = [];
  const stepX = x0 <= x1 ? 1 : -1;
  for (let x = x0; x !== x1; x += stepX) {
    cells.push({ x, y: y0 });
  }
  const stepY = y0 <= y1 ? 1 : -1;
  for (let y = y0; y !== y1; y += stepY) {
    cells.push({ x: x1, y });
  }
  cells.push({ x: x1, y: y1 });
  return cells;
}

function nextDoorState(state: BlueprintDoorState): BlueprintDoorState {
  if (state === "closed") return "open";
  if (state === "open") return "locked";
  return "closed";
}

export function CadMapCanvas({
  store,
  floor,
  palette,
  role,
  userId,
  previewAsPlayer,
  disabled,
  canAuthorMap,
  canMoveOwnToken,
  canMoveAnyToken,
  isMobileTouch = false,
  tool,
  stampKind,
  stampRotation,
  symX,
  symY,
  selection,
  onSelect,
  dragPreviews,
  pings,
  viewportRef,
  zoomSignal,
  fitSignal,
  onStatusMessage,
}: CadMapCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const geomCacheRef = useRef<BlueprintGeometryCache | null>(null);
  const dirtyRef = useRef(true);
  const rafRef = useRef<number | null>(null);
  const sizeRef = useRef({ width: 800, height: 500, dpr: 1 });
  const lastFloorIdRef = useRef<string | null>(null);
  const overlayRef = useRef<BlueprintPreviewOverlay>({ symX, symY });
  const strokeBitsRef = useRef<{
    floorId: string;
    target: "walkable" | "revealed";
    bits: Uint8Array;
    changed: boolean;
    lastCell: { x: number; y: number } | null;
    value: 0 | 1;
  } | null>(null);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);
  const tokenDragRef = useRef<{
    tokenId: string;
    origX: number;
    origY: number;
    x: number;
    y: number;
    isTouch: boolean;
    moved: boolean;
  } | null>(null);
  const pendingTouchTokenRef = useRef<{
    pointerId: number;
    tokenId: string;
    origX: number;
    origY: number;
    startX: number;
    startY: number;
  } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const pinchTrackerRef = useRef<PinchZoomTracker | null>(null);
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const propsRef = useRef({
    floor,
    palette,
    role,
    previewAsPlayer,
    selection,
    dragPreviews,
    pings,
    symX,
    symY,
  });
  propsRef.current = {
    floor,
    palette,
    role,
    previewAsPlayer,
    selection,
    dragPreviews,
    pings,
    symX,
    symY,
  };

  const isGmEditor =
    role === "gm" && (canAuthorMap ?? true) && !previewAsPlayer && !disabled;

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const cancelActiveDrag = () => {
    clearHoldTimer();
    pendingTouchTokenRef.current = null;
    panDragRef.current = null;
    if (tokenDragRef.current) {
      const prev = tokenDragRef.current;
      tokenDragRef.current = null;
      store.broadcastTokenDrag(prev.tokenId, prev.origX, prev.origY);
    }
    strokeBitsRef.current = null;
    shapeStartRef.current = null;
    overlayRef.current = { symX: propsRef.current.symX, symY: propsRef.current.symY };
    scheduleDraw();
  };

  if (!pinchTrackerRef.current) {
    pinchTrackerRef.current = new PinchZoomTracker({
      onPinchStart: () => {
        cancelActiveDrag();
      },
    });
  }

  useEffect(() => {
    return () => {
      clearHoldTimer();
      pinchTrackerRef.current?.reset();
    };
  }, []);

  const scheduleDraw = () => {
    dirtyRef.current = true;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(drawFrame);
  };

  const drawFrame = () => {
    rafRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { width, height, dpr } = sizeRef.current;
    const cur = propsRef.current;
    if (!viewportRef.current) {
      viewportRef.current = fitViewportToFloor(
        cur.floor.header.gridW,
        cur.floor.header.gridH,
        width,
        height,
      );
    }
    let renderFloor = cur.floor;
    if (strokeBitsRef.current && strokeBitsRef.current.floorId === cur.floor.header.id) {
      const { gridW, gridH } = cur.floor.header;
      const encoded = encodeBitsetBase64(strokeBitsRef.current.bits, gridW, gridH);
      renderFloor =
        strokeBitsRef.current.target === "walkable"
          ? { ...cur.floor, walkableBitsB64: encoded }
          : { ...cur.floor, revealedBitsB64: encoded };
    }
    const nowMs = Date.now();
    const { scene, cache } = buildRenderScene(
      renderFloor,
      cur.role === "gm" && !cur.previewAsPlayer,
      cur.selection,
      cur.dragPreviews,
      cur.pings,
      nowMs,
      { ...overlayRef.current, symX: cur.symX, symY: cur.symY },
      geomCacheRef.current,
    );
    geomCacheRef.current = cache;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderBlueprint(ctx, scene, cur.palette, {
      viewport: viewportRef.current,
      width,
      height,
      showGrid: true,
      showSymmetryAxes: cur.role === "gm" && !cur.previewAsPlayer,
    });
    ctx.restore();
    dirtyRef.current = false;

    const hasActivePings = cur.pings.some(
      (p) => p.floorId === cur.floor.header.id && p.expiresAt > nowMs,
    );
    if (hasActivePings) {
      rafRef.current = window.requestAnimationFrame(drawFrame);
    }
  };

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const syncSize = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(200, Math.floor(rect.width));
      const height = Math.max(160, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      sizeRef.current = { width, height, dpr };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      if (!viewportRef.current) {
        viewportRef.current = fitViewportToFloor(
          propsRef.current.floor.header.gridW,
          propsRef.current.floor.header.gridH,
          width,
          height,
        );
      }
      scheduleDraw();
    };
    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(wrap);
    return () => {
      observer.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (lastFloorIdRef.current && lastFloorIdRef.current !== floor.header.id) {
      viewportRef.current = fitViewportToFloor(
        floor.header.gridW,
        floor.header.gridH,
        sizeRef.current.width,
        sizeRef.current.height,
      );
      strokeBitsRef.current = null;
      shapeStartRef.current = null;
      tokenDragRef.current = null;
      overlayRef.current = { symX, symY };
    }
    lastFloorIdRef.current = floor.header.id;
    scheduleDraw();
  }, [floor, palette, role, previewAsPlayer, selection, dragPreviews, pings, symX, symY]);

  useEffect(() => {
    if (fitSignal === 0) return;
    viewportRef.current = fitViewportToFloor(
      floor.header.gridW,
      floor.header.gridH,
      sizeRef.current.width,
      sizeRef.current.height,
    );
    scheduleDraw();
  }, [fitSignal]);

  useEffect(() => {
    if (zoomSignal === 0 || !viewportRef.current) return;
    const delta = zoomSignal > 0 ? 1.18 : 1 / 1.18;
    const vp = viewportRef.current;
    const nextCell = Math.max(8, Math.min(48, vp.cellSize * delta));
    const cx = sizeRef.current.width * 0.5;
    const cy = sizeRef.current.height * 0.5;
    const gx = (cx - vp.panX) / vp.cellSize;
    const gy = (cy - vp.panY) / vp.cellSize;
    viewportRef.current = {
      cellSize: nextCell,
      panX: cx - gx * nextCell,
      panY: cy - gy * nextCell,
    };
    scheduleDraw();
  }, [zoomSignal]);

  const getLocalCoords = (e: ReactPointerEvent<HTMLCanvasElement> | ReactWheelEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { sx: 0, sy: 0 };
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  };

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!viewportRef.current) return;
    const { sx, sy } = getLocalCoords(e);
    const vp = viewportRef.current;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextCell = Math.max(8, Math.min(48, vp.cellSize * factor));
    const gx = (sx - vp.panX) / vp.cellSize;
    const gy = (sy - vp.panY) / vp.cellSize;
    viewportRef.current = {
      cellSize: nextCell,
      panX: sx - gx * nextCell,
      panY: sy - gy * nextCell,
    };
    scheduleDraw();
  };

  const paintStrokeCell = (cx: number, cy: number) => {
    const stroke = strokeBitsRef.current;
    if (!stroke) return;
    const { gridW, gridH } = floor.header;
    const cells = stroke.lastCell
      ? bresenhamCells(stroke.lastCell.x, stroke.lastCell.y, cx, cy)
      : [{ x: cx, y: cy }];
    stroke.lastCell = { x: cx, y: cy };
    for (const cell of cells) {
      const targets = expandSymmetricCells(
        cell.x,
        cell.y,
        gridW,
        gridH,
        symX,
        symY,
      );
      for (const t of targets) {
        if (setGridBit(stroke.bits, gridW, gridH, t.x, t.y, stroke.value)) {
          stroke.changed = true;
        }
      }
    }
    scheduleDraw();
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!viewportRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const { sx, sy } = getLocalCoords(e);
    if (e.pointerType === "touch" || e.button === 0) {
      const pinch = pinchTrackerRef.current!.onPointerDown(e.pointerId, sx, sy);
      if (pinch.ignored || pinch.active) {
        return;
      }
    }
    const { gx, gy, cx, cy } = screenToGrid(sx, sy, viewportRef.current);
    const { gridW, gridH } = floor.header;
    const inBounds = cx >= 0 && cx < gridW && cy >= 0 && cy < gridH;

    // Middle button, right button, Alt+click, or observer pan
    if (e.button === 1 || e.button === 2 || e.altKey || role === "observer") {
      panDragRef.current = {
        startX: sx,
        startY: sy,
        origPanX: viewportRef.current.panX,
        origPanY: viewportRef.current.panY,
      };
      return;
    }

    if (tool === "ping") {
      if (inBounds) {
        const ok = store.sendRadarPing(gx, gy);
        if (!ok) onStatusMessage("雷达 Ping 限频 1 次/秒，请稍候。");
        scheduleDraw();
      }
      return;
    }

    if (tool === "select" || !isGmEditor) {
      const hit = hitTestBlueprintEntity(
        floor,
        dragPreviews,
        gx,
        gy,
        Date.now(),
      );
      if (hit?.kind === "token" && !disabled) {
        const tok = floor.tokens.find((t) => t.id === hit.id);
        const canDrag =
          tok &&
          ((canMoveAnyToken ?? role === "gm") ||
            ((canMoveOwnToken ?? role === "player") &&
              tok.ownerUserId === userId));
        const isTouchLike = e.pointerType === "touch" || isMobileTouch;
        if (canDrag && tok) {
          if (isTouchLike) {
            const alreadySelected =
              selection?.kind === "token" && selection.id === tok.id;
            if (alreadySelected) {
              onSelect(hit);
              tokenDragRef.current = {
                tokenId: tok.id,
                origX: tok.x,
                origY: tok.y,
                x: tok.x,
                y: tok.y,
                isTouch: true,
                moved: false,
              };
              return;
            }
            clearHoldTimer();
            const pointerId = e.pointerId;
            pendingTouchTokenRef.current = {
              pointerId,
              tokenId: tok.id,
              origX: tok.x,
              origY: tok.y,
              startX: sx,
              startY: sy,
            };
            holdTimerRef.current = window.setTimeout(() => {
              holdTimerRef.current = null;
              const pending = pendingTouchTokenRef.current;
              if (!pending || pending.pointerId !== pointerId) return;
              pendingTouchTokenRef.current = null;
              onSelect({ kind: "token", id: pending.tokenId });
              tokenDragRef.current = {
                tokenId: pending.tokenId,
                origX: pending.origX,
                origY: pending.origY,
                x: pending.origX,
                y: pending.origY,
                isTouch: true,
                moved: false,
              };
              scheduleDraw();
            }, 180);
            return;
          }
          onSelect(hit);
          tokenDragRef.current = {
            tokenId: tok.id,
            origX: tok.x,
            origY: tok.y,
            x: tok.x,
            y: tok.y,
            isTouch: false,
            moved: false,
          };
          return;
        }
        if (isTouchLike) {
          onStatusMessage("该棋子未分配给你");
          panDragRef.current = {
            startX: sx,
            startY: sy,
            origPanX: viewportRef.current.panX,
            origPanY: viewportRef.current.panY,
          };
          return;
        }
      }
      onSelect(hit);
      if (!hit) {
        panDragRef.current = {
          startX: sx,
          startY: sy,
          origPanX: viewportRef.current.panX,
          origPanY: viewportRef.current.panY,
        };
      }
      return;
    }

    if (!inBounds) return;

    if (
      tool === "brush" ||
      tool === "erase" ||
      tool === "fog_reveal" ||
      tool === "fog_hide"
    ) {
      const target =
        tool === "fog_reveal" || tool === "fog_hide" ? "revealed" : "walkable";
      const value: 0 | 1 =
        tool === "brush" || tool === "fog_reveal" ? 1 : 0;
      const baseBits = cloneBitset(
        decodeBitsetBase64(
          target === "walkable" ? floor.walkableBitsB64 : floor.revealedBitsB64,
          gridW,
          gridH,
        ),
      );
      strokeBitsRef.current = {
        floorId: floor.header.id,
        target,
        bits: baseBits,
        changed: false,
        lastCell: null,
        value,
      };
      paintStrokeCell(cx, cy);
      return;
    }

    if (tool === "rect" || tool === "corridor") {
      shapeStartRef.current = { x: cx, y: cy };
      overlayRef.current =
        tool === "rect"
          ? { ...overlayRef.current, rect: { x0: cx, y0: cy, x1: cx, y1: cy, mode: "carve" } }
          : { ...overlayRef.current, corridor: [{ x: cx, y: cy }] };
      scheduleDraw();
      return;
    }

    if (tool === "door") {
      const walkable = decodeBitsetBase64(floor.walkableBitsB64, gridW, gridH);
      const orient = isValidDoorSlot(gridW, gridH, walkable, cx, cy);
      if (!orient) {
        onStatusMessage("防爆门需放在被两段实心墙夹住的 1 格通道槽位上。");
        return;
      }
      const points = expandSymmetricCells(cx, cy, gridW, gridH, symX, symY);
      void store.commitFloorBodyEdit((body) => {
        let doors = [...body.doors];
        let touchedId: string | null = null;
        for (const pt of points) {
          const ptOrient = isValidDoorSlot(gridW, gridH, walkable, pt.x, pt.y);
          if (!ptOrient) continue;
          const existingIdx = doors.findIndex(
            (d) => d.x === pt.x && d.y === pt.y,
          );
          if (existingIdx >= 0) {
            const curDoor = doors[existingIdx];
            doors[existingIdx] = {
              ...curDoor,
              orientation: ptOrient,
              state: nextDoorState(curDoor.state),
            };
            if (!pt.mirroredX && !pt.mirroredY) touchedId = curDoor.id;
          } else {
            const id = crypto.randomUUID().slice(0, 12);
            doors.push({
              id,
              x: pt.x,
              y: pt.y,
              orientation: ptOrient,
              state: "closed",
            });
            if (!pt.mirroredX && !pt.mirroredY) touchedId = id;
          }
        }
        if (touchedId) onSelect({ kind: "door", id: touchedId });
        return { ...body, doors };
      });
      return;
    }

    if (tool === "stamp") {
      const points = expandSymmetricCells(cx, cy, gridW, gridH, symX, symY);
      void store.commitFloorBodyEdit((body) => {
        let stamps = [...body.stamps];
        let touchedId: string | null = null;
        for (const pt of points) {
          const rot = mirrorStampRotation(
            stampRotation,
            pt.mirroredX,
            pt.mirroredY,
          );
          stamps = stamps.filter((s) => !(s.x === pt.x && s.y === pt.y));
          const id = crypto.randomUUID().slice(0, 12);
          stamps.push({ id, kind: stampKind, x: pt.x, y: pt.y, rotation: rot });
          if (!pt.mirroredX && !pt.mirroredY) touchedId = id;
        }
        if (touchedId) onSelect({ kind: "stamp", id: touchedId });
        return { ...body, stamps };
      });
      return;
    }

    if (tool === "label") {
      const text =
        typeof window !== "undefined"
          ? window.prompt("输入蓝图等宽文字标签（1–48 字）：", "扇区-A")?.trim()
          : "扇区-A";
      if (!text) return;
      const id = crypto.randomUUID().slice(0, 12);
      void store.commitFloorBodyEdit((body) => ({
        ...body,
        labels: [
          ...body.labels,
          {
            id,
            text: text.slice(0, 48),
            x: Math.round(gx * 4) / 4,
            y: Math.round(gy * 4) / 4,
            size: "sm",
          },
        ],
      }));
      onSelect({ kind: "label", id });
      return;
    }

    if (tool === "token") {
      void store
        .saveToken({
          floorId: floor.header.id,
          kind: "pc",
          label: `单位-${floor.tokens.length + 1}`,
          glyph: `T${floor.tokens.length + 1}`.slice(0, 3),
          isHidden: false,
          x: cx + 0.5,
          y: cy + 0.5,
        })
        .then((tok) => onSelect({ kind: "token", id: tok.id }))
        .catch(() => {});
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!viewportRef.current) return;
    const { sx, sy } = getLocalCoords(e);
    const tracker = pinchTrackerRef.current!;
    if (tracker.hasPointer(e.pointerId)) {
      const pinchMove = tracker.onPointerMove(e.pointerId, sx, sy);
      if (pinchMove) {
        const vp = viewportRef.current;
        const next = computeAnchoredViewportTransform(
          { scale: vp.cellSize, panX: vp.panX, panY: vp.panY },
          pinchMove,
          { minScale: 8, maxScale: 48 },
        );
        viewportRef.current = {
          cellSize: next.scale,
          panX: next.panX,
          panY: next.panY,
        };
        scheduleDraw();
        return;
      }
      if (tracker.isPinching()) return;
    } else if (tracker.isPinching()) {
      return;
    }
    const { gx, gy, cx, cy } = screenToGrid(sx, sy, viewportRef.current);

    if (pendingTouchTokenRef.current) {
      const pending = pendingTouchTokenRef.current;
      if (Math.hypot(sx - pending.startX, sy - pending.startY) >= 8) {
        clearHoldTimer();
        pendingTouchTokenRef.current = null;
        panDragRef.current = {
          startX: pending.startX,
          startY: pending.startY,
          origPanX: viewportRef.current.panX,
          origPanY: viewportRef.current.panY,
        };
        viewportRef.current = {
          ...viewportRef.current,
          panX: panDragRef.current.origPanX + (sx - pending.startX),
          panY: panDragRef.current.origPanY + (sy - pending.startY),
        };
        scheduleDraw();
      }
      return;
    }

    if (panDragRef.current) {
      const pan = panDragRef.current;
      viewportRef.current = {
        ...viewportRef.current,
        panX: pan.origPanX + (sx - pan.startX),
        panY: pan.origPanY + (sy - pan.startY),
      };
      scheduleDraw();
      return;
    }

    if (tokenDragRef.current) {
      const { gridW, gridH } = floor.header;
      const clampedX = Math.max(0.2, Math.min(gridW - 0.2, gx));
      const clampedY = Math.max(0.2, Math.min(gridH - 0.2, gy));
      if (
        Math.hypot(
          clampedX - tokenDragRef.current.origX,
          clampedY - tokenDragRef.current.origY,
        ) > 0.08
      ) {
        tokenDragRef.current.moved = true;
      }
      tokenDragRef.current.x = clampedX;
      tokenDragRef.current.y = clampedY;
      const liftGridY =
        tokenDragRef.current.isTouch && tokenDragRef.current.moved
          ? 24 / viewportRef.current.cellSize
          : 0;
      store.broadcastTokenDrag(
        tokenDragRef.current.tokenId,
        clampedX,
        Math.max(0.2, clampedY - liftGridY),
      );
      scheduleDraw();
      return;
    }

    if (strokeBitsRef.current) {
      paintStrokeCell(cx, cy);
      return;
    }

    if (shapeStartRef.current) {
      const s = shapeStartRef.current;
      if (tool === "rect") {
        overlayRef.current = {
          ...overlayRef.current,
          rect: { x0: s.x, y0: s.y, x1: cx, y1: cy, mode: "carve" },
        };
      } else if (tool === "corridor") {
        overlayRef.current = {
          ...overlayRef.current,
          corridor: lCorridorCells(s.x, s.y, cx, cy),
        };
      }
      scheduleDraw();
      return;
    }

    const prevHover = overlayRef.current.hoverCell;
    if (!prevHover || prevHover.x !== cx || prevHover.y !== cy) {
      overlayRef.current = { ...overlayRef.current, hoverCell: { x: cx, y: cy } };
      scheduleDraw();
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pinchResult = pinchTrackerRef.current!.onPointerUp(e.pointerId);
    if (pinchResult.ended || pinchTrackerRef.current!.isPinching()) {
      cancelActiveDrag();
      return;
    }
    if (pendingTouchTokenRef.current) {
      const pending = pendingTouchTokenRef.current;
      clearHoldTimer();
      pendingTouchTokenRef.current = null;
      onSelect({ kind: "token", id: pending.tokenId });
      return;
    }
    if (panDragRef.current) {
      panDragRef.current = null;
      return;
    }

    if (tokenDragRef.current) {
      const drag = tokenDragRef.current;
      tokenDragRef.current = null;
      // Snap to cell center if close, otherwise preserve sub-cell precision
      const snappedX = Math.round(drag.x * 2) / 2;
      const snappedY = Math.round(drag.y * 2) / 2;
      store.broadcastTokenDrag(drag.tokenId, snappedX, snappedY);
      void store.moveToken(drag.tokenId, snappedX, snappedY).catch(() => {});
      return;
    }

    if (strokeBitsRef.current) {
      const stroke = strokeBitsRef.current;
      strokeBitsRef.current = null;
      if (stroke.changed) {
        const { gridW, gridH } = floor.header;
        const b64 = encodeBitsetBase64(stroke.bits, gridW, gridH);
        void store.commitFloorBodyEdit((body) => {
          if (stroke.target === "walkable") {
            return {
              ...body,
              walkableBitsB64: b64,
              doors: pruneOrphanDoors(gridW, gridH, stroke.bits, body.doors),
            };
          }
          return { ...body, revealedBitsB64: b64 };
        });
      }
      scheduleDraw();
      return;
    }

    if (shapeStartRef.current) {
      const rect = overlayRef.current.rect;
      const corridor = overlayRef.current.corridor;
      shapeStartRef.current = null;
      overlayRef.current = { symX, symY, hoverCell: overlayRef.current.hoverCell };
      const { gridW, gridH } = floor.header;

      if (rect) {
        void store.commitFloorBodyEdit((body) => {
          const bits = decodeBitsetBase64(body.walkableBitsB64, gridW, gridH);
          let changed = fillRectBits(bits, gridW, gridH, rect.x0, rect.y0, rect.x1, rect.y1, 1);
          if (symX) {
            if (
              fillRectBits(
                bits,
                gridW,
                gridH,
                gridW - 1 - rect.x0,
                rect.y0,
                gridW - 1 - rect.x1,
                rect.y1,
                1,
              )
            ) {
              changed = true;
            }
          }
          if (symY) {
            if (
              fillRectBits(
                bits,
                gridW,
                gridH,
                rect.x0,
                gridH - 1 - rect.y0,
                rect.x1,
                gridH - 1 - rect.y1,
                1,
              )
            ) {
              changed = true;
            }
          }
          if (symX && symY) {
            if (
              fillRectBits(
                bits,
                gridW,
                gridH,
                gridW - 1 - rect.x0,
                gridH - 1 - rect.y0,
                gridW - 1 - rect.x1,
                gridH - 1 - rect.y1,
                1,
              )
            ) {
              changed = true;
            }
          }
          if (!changed) return null;
          return {
            ...body,
            walkableBitsB64: encodeBitsetBase64(bits, gridW, gridH),
            doors: pruneOrphanDoors(gridW, gridH, bits, body.doors),
          };
        });
      } else if (corridor && corridor.length > 0) {
        void store.commitFloorBodyEdit((body) => {
          const bits = decodeBitsetBase64(body.walkableBitsB64, gridW, gridH);
          let changed = false;
          for (const cell of corridor) {
            const targets = expandSymmetricCells(
              cell.x,
              cell.y,
              gridW,
              gridH,
              symX,
              symY,
            );
            for (const t of targets) {
              if (setGridBit(bits, gridW, gridH, t.x, t.y, 1)) changed = true;
            }
          }
          if (!changed) return null;
          return {
            ...body,
            walkableBitsB64: encodeBitsetBase64(bits, gridW, gridH),
            doors: pruneOrphanDoors(gridW, gridH, bits, body.doors),
          };
        });
      }
      scheduleDraw();
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pinchTrackerRef.current?.onPointerCancel(e.pointerId);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    cancelActiveDrag();
  };

  return (
    <div className="cad-map-canvas-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className={`cad-map-canvas tool-${tool}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
}
