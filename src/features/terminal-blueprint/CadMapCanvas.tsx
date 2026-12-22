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
  hitTestNotePin,
  renderBlueprint,
  screenToGrid,
  type BlueprintGeometryCache,
  type BlueprintPreviewOverlay,
  type BlueprintViewport,
} from "./blueprintRenderer.ts";
import type { BlueprintStore } from "./blueprintStore.ts";
import {
  isNotePinLabel,
  type HoveredNotePinState,
  type ResolvedNotePin,
} from "./notePinUtils.ts";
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
  visibleNotePins: ReadonlyMap<string, ResolvedNotePin>;
  hoveredNotePinId: string | null;
  onHoverNotePin: (hover: HoveredNotePinState | null) => void;
  onRequestPinNote: (pos: { x: number; y: number; clientX: number; clientY: number }) => void;
  onOpenNote: (noteId: string) => void;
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
  visibleNotePins,
  hoveredNotePinId,
  onHoverNotePin,
  onRequestPinNote,
  onOpenNote,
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
    x: number;
    y: number;
  } | null>(null);
  const notePinDragRef = useRef<{
    labelId: string;
    noteId: string;
    startSx: number;
    startSy: number;
    x: number;
    y: number;
    moved: boolean;
    alreadySelected: boolean;
    clickCount: number;
  } | null>(null);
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
    visibleNotePins,
    hoveredNotePinId,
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
    visibleNotePins,
    hoveredNotePinId,
  };

  const isGmEditor = role === "gm" && !previewAsPlayer && !disabled;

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
    if (notePinDragRef.current?.moved) {
      const pinDrag = notePinDragRef.current;
      renderFloor = {
        ...renderFloor,
        labels: renderFloor.labels.map((item) =>
          item.id === pinDrag.labelId
            ? { ...item, x: pinDrag.x, y: pinDrag.y }
            : item,
        ),
      };
    }
    const nowMs = Date.now();
    const { scene, cache } = buildRenderScene(
      renderFloor,
      cur.role === "gm" && !cur.previewAsPlayer,
      cur.selection,
      cur.dragPreviews,
      cur.pings,
      nowMs,
      {
        ...overlayRef.current,
        hoveredNotePinId: cur.hoveredNotePinId,
        symX: cur.symX,
        symY: cur.symY,
      },
      geomCacheRef.current,
      cur.visibleNotePins,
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
      notePinDragRef.current = null;
      overlayRef.current = { symX, symY };
    }
    lastFloorIdRef.current = floor.header.id;
    scheduleDraw();
  }, [
    floor,
    palette,
    role,
    previewAsPlayer,
    selection,
    dragPreviews,
    pings,
    symX,
    symY,
    visibleNotePins,
    hoveredNotePinId,
  ]);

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
    e.currentTarget.setPointerCapture(e.pointerId);
    const { sx, sy } = getLocalCoords(e);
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
        visibleNotePins,
      );
      onSelect(hit);
      if (hit?.kind === "label") {
        const hitLabel = floor.labels.find((l) => l.id === hit.id);
        if (hitLabel && isNotePinLabel(hitLabel)) {
          const resolved = visibleNotePins.get(hitLabel.id);
          if (!isGmEditor) {
            if (resolved?.note) {
              onOpenNote(resolved.noteId);
            }
            return;
          }
          notePinDragRef.current = {
            labelId: hitLabel.id,
            noteId: hitLabel.noteId!,
            startSx: sx,
            startSy: sy,
            x: hitLabel.x,
            y: hitLabel.y,
            moved: false,
            alreadySelected:
              selection?.kind === "label" && selection.id === hitLabel.id,
            clickCount: e.detail,
          };
          return;
        }
      }
      if (hit?.kind === "token" && !disabled) {
        const tok = floor.tokens.find((t) => t.id === hit.id);
        const canDrag =
          tok &&
          (role === "gm" || (role === "player" && tok.ownerUserId === userId));
        if (canDrag) {
          tokenDragRef.current = { tokenId: tok.id, x: tok.x, y: tok.y };
          return;
        }
      }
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

    if (tool === "note_pin") {
      onHoverNotePin(null);
      onRequestPinNote({
        x: cx + 0.5,
        y: cy + 0.5,
        clientX: e.clientX,
        clientY: e.clientY,
      });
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
    const { gx, gy, cx, cy } = screenToGrid(sx, sy, viewportRef.current);

    if (panDragRef.current) {
      onHoverNotePin(null);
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
      onHoverNotePin(null);
      const { gridW, gridH } = floor.header;
      const clampedX = Math.max(0.2, Math.min(gridW - 0.2, gx));
      const clampedY = Math.max(0.2, Math.min(gridH - 0.2, gy));
      tokenDragRef.current.x = clampedX;
      tokenDragRef.current.y = clampedY;
      store.broadcastTokenDrag(tokenDragRef.current.tokenId, clampedX, clampedY);
      scheduleDraw();
      return;
    }

    if (notePinDragRef.current) {
      const drag = notePinDragRef.current;
      if (!drag.moved && Math.hypot(sx - drag.startSx, sy - drag.startSy) > 5) {
        drag.moved = true;
        onHoverNotePin(null);
      }
      if (drag.moved) {
        const { gridW, gridH } = floor.header;
        drag.x = Math.max(0.25, Math.min(gridW - 0.25, gx));
        drag.y = Math.max(0.25, Math.min(gridH - 0.25, gy));
        scheduleDraw();
      }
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

    const hoveredPin = hitTestNotePin(floor, gx, gy, visibleNotePins);
    if (hoveredPin?.noteId) {
      onHoverNotePin({
        labelId: hoveredPin.id,
        noteId: hoveredPin.noteId,
        clientX: e.clientX,
        clientY: e.clientY,
      });
      if (canvasRef.current && (tool === "select" || !isGmEditor)) {
        canvasRef.current.style.cursor = "pointer";
      }
    } else {
      if (hoveredNotePinId) onHoverNotePin(null);
      if (canvasRef.current) {
        canvasRef.current.style.cursor = "";
      }
    }
  };

  const handlePointerUp = () => {
    if (panDragRef.current) {
      panDragRef.current = null;
      return;
    }

    if (notePinDragRef.current) {
      const drag = notePinDragRef.current;
      notePinDragRef.current = null;
      if (drag.moved) {
        const snappedX = Math.round(drag.x * 2) / 2;
        const snappedY = Math.round(drag.y * 2) / 2;
        void store.commitFloorBodyEdit((body) => ({
          ...body,
          labels: body.labels.map((item) =>
            item.id === drag.labelId
              ? { ...item, x: snappedX, y: snappedY }
              : item,
          ),
        }));
      } else {
        const resolved = visibleNotePins.get(drag.labelId);
        if (resolved?.note && (drag.alreadySelected || drag.clickCount >= 2)) {
          onOpenNote(resolved.noteId);
        } else if (resolved?.status === "missing") {
          onStatusMessage("该图钉关联的便签已被删除，可在右侧面板重绑或移除。");
        }
      }
      scheduleDraw();
      return;
    }

    if (tokenDragRef.current) {
      const drag = tokenDragRef.current;
      tokenDragRef.current = null;
      // Snap to cell center if close, otherwise preserve sub-cell precision
      const snappedX = Math.round(drag.x * 2) / 2;
      const snappedY = Math.round(drag.y * 2) / 2;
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

  return (
    <div className="cad-map-canvas-wrap" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className={`cad-map-canvas tool-${tool}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          overlayRef.current = { ...overlayRef.current, hoverCell: null };
          onHoverNotePin(null);
          if (canvasRef.current) {
            canvasRef.current.style.cursor = "";
          }
          scheduleDraw();
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
}
