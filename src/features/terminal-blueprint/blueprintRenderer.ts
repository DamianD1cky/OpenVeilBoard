import {
  computeAutoTileGeometry,
  type AutoTileGeometry,
} from "./autoTileKernel.ts";
import { decodeBitsetBase64, getGridBit } from "./bitset.ts";
import type { BlueprintPalette } from "./blueprintPalette.ts";
import { isNotePinLabel, type ResolvedNotePin } from "./notePinUtils.ts";
import type {
  BlueprintDoor,
  BlueprintFloorSnapshot,
  BlueprintLabel,
  BlueprintRadarPing,
  BlueprintSelection,
  BlueprintStamp,
  BlueprintToken,
  BlueprintTokenDragPreview,
} from "./types.ts";

export interface BlueprintViewport {
  panX: number;
  panY: number;
  cellSize: number;
}

export interface BlueprintPreviewOverlay {
  rect?: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    mode: "carve" | "erase" | "fog_reveal" | "fog_hide";
  };
  corridor?: Array<{ x: number; y: number }>;
  hoverCell?: { x: number; y: number } | null;
  hoveredNotePinId?: string | null;
  symX?: boolean;
  symY?: boolean;
}

export interface BlueprintRenderScene {
  floor: BlueprintFloorSnapshot;
  walkable: Uint8Array;
  revealed: Uint8Array;
  geometry: AutoTileGeometry;
  isGmView: boolean;
  selection: BlueprintSelection;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
  pings: BlueprintRadarPing[];
  nowMs: number;
  overlay?: BlueprintPreviewOverlay;
  notePinMeta?: ReadonlyMap<string, ResolvedNotePin>;
}

export interface BlueprintRenderOptions {
  viewport: BlueprintViewport;
  width: number;
  height: number;
  showGrid?: boolean;
  showSymmetryAxes?: boolean;
  forExport?: boolean;
}

export interface BlueprintGeometryCache {
  key: string;
  geometry: AutoTileGeometry;
  walkable: Uint8Array;
  revealed: Uint8Array;
}

export function buildRenderScene(
  floor: BlueprintFloorSnapshot,
  isGmView: boolean,
  selection: BlueprintSelection,
  dragPreviews: Record<string, BlueprintTokenDragPreview>,
  pings: BlueprintRadarPing[],
  nowMs: number,
  overlay?: BlueprintPreviewOverlay,
  cachedGeometry?: BlueprintGeometryCache | null,
  notePinMeta?: ReadonlyMap<string, ResolvedNotePin>,
): {
  scene: BlueprintRenderScene;
  cache: BlueprintGeometryCache;
} {
  const { gridW, gridH } = floor.header;
  const doorSig = floor.doors
    .map((d) => `${d.x}:${d.y}:${d.orientation}`)
    .join(",");
  const key = `${floor.header.id}|${floor.header.revision}|${isGmView ? "gm" : "pl"}|${floor.walkableBitsB64}|${floor.revealedBitsB64}|${doorSig}`;
  if (cachedGeometry && cachedGeometry.key === key) {
    return {
      scene: {
        floor,
        walkable: cachedGeometry.walkable,
        revealed: cachedGeometry.revealed,
        geometry: cachedGeometry.geometry,
        isGmView,
        selection,
        dragPreviews,
        pings,
        nowMs,
        overlay,
        notePinMeta,
      },
      cache: cachedGeometry,
    };
  }
  const walkable = decodeBitsetBase64(floor.walkableBitsB64, gridW, gridH);
  const revealed = decodeBitsetBase64(floor.revealedBitsB64, gridW, gridH);
  const geometry = computeAutoTileGeometry(
    gridW,
    gridH,
    walkable,
    revealed,
    floor.doors,
    { respectFogBoundary: !isGmView },
  );
  const cache = { key, geometry, walkable, revealed };
  return {
    scene: {
      floor,
      walkable,
      revealed,
      geometry,
      isGmView,
      selection,
      dragPreviews,
      pings,
      nowMs,
      overlay,
      notePinMeta,
    },
    cache,
  };
}

export function screenToGrid(
  sx: number,
  sy: number,
  viewport: BlueprintViewport,
): { gx: number; gy: number; cx: number; cy: number } {
  const gx = (sx - viewport.panX) / viewport.cellSize;
  const gy = (sy - viewport.panY) / viewport.cellSize;
  return {
    gx,
    gy,
    cx: Math.floor(gx),
    cy: Math.floor(gy),
  };
}

export function fitViewportToFloor(
  gridW: number,
  gridH: number,
  canvasW: number,
  canvasH: number,
  padding = 28,
): BlueprintViewport {
  const usableW = Math.max(120, canvasW - padding * 2);
  const usableH = Math.max(120, canvasH - padding * 2);
  const cellSize = Math.max(
    10,
    Math.min(36, Math.floor(Math.min(usableW / gridW, usableH / gridH))),
  );
  const mapW = gridW * cellSize;
  const mapH = gridH * cellSize;
  return {
    cellSize,
    panX: Math.round((canvasW - mapW) * 0.5),
    panY: Math.round((canvasH - mapH) * 0.5),
  };
}

export function hitTestNotePin(
  floor: BlueprintFloorSnapshot,
  gx: number,
  gy: number,
  visibleNotePins?: ReadonlyMap<string, ResolvedNotePin>,
): BlueprintLabel | null {
  let best: { label: BlueprintLabel; dist: number } | null = null;
  for (const label of floor.labels) {
    if (!isNotePinLabel(label)) continue;
    if (visibleNotePins && !visibleNotePins.has(label.id)) continue;
    const dist = Math.hypot(gx - label.x, gy - label.y);
    if (dist <= 0.6 && (!best || dist < best.dist)) {
      best = { label, dist };
    }
  }
  return best ? best.label : null;
}

export function hitTestBlueprintEntity(
  floor: BlueprintFloorSnapshot,
  dragPreviews: Record<string, BlueprintTokenDragPreview>,
  gx: number,
  gy: number,
  nowMs: number,
  visibleNotePins?: ReadonlyMap<string, ResolvedNotePin>,
): BlueprintSelection {
  let bestToken: { id: string; dist: number } | null = null;
  for (const token of floor.tokens) {
    const preview = dragPreviews[token.id];
    const tx =
      preview && preview.floorId === floor.header.id && preview.expiresAt > nowMs
        ? preview.x
        : token.x;
    const ty =
      preview && preview.floorId === floor.header.id && preview.expiresAt > nowMs
        ? preview.y
        : token.y;
    const dist = Math.hypot(gx - tx, gy - ty);
    if (dist <= 0.48 && (!bestToken || dist < bestToken.dist)) {
      bestToken = { id: token.id, dist };
    }
  }
  if (bestToken) return { kind: "token", id: bestToken.id };

  const notePin = hitTestNotePin(floor, gx, gy, visibleNotePins);
  if (notePin) return { kind: "label", id: notePin.id };

  const cx = Math.floor(gx);
  const cy = Math.floor(gy);

  const door = floor.doors.find((item) => item.x === cx && item.y === cy);
  if (door) return { kind: "door", id: door.id };

  const stamp = floor.stamps.find((item) => item.x === cx && item.y === cy);
  if (stamp) return { kind: "stamp", id: stamp.id };

  for (const label of floor.labels) {
    if (isNotePinLabel(label)) continue;
    const widthCells = Math.max(1.8, Math.min(9, label.text.length * 0.52));
    const heightCells = label.size === "md" ? 0.95 : 0.72;
    if (
      gx >= label.x - widthCells * 0.5 &&
      gx <= label.x + widthCells * 0.5 &&
      gy >= label.y - heightCells * 0.6 &&
      gy <= label.y + heightCells * 0.6
    ) {
      return { kind: "label", id: label.id };
    }
  }
  return null;
}

function drawStampVector(
  ctx: CanvasRenderingContext2D,
  stamp: BlueprintStamp,
  palette: BlueprintPalette,
  cellSize: number,
  selected: boolean,
) {
  const cx = (stamp.x + 0.5) * cellSize;
  const cy = (stamp.y + 0.5) * cellSize;
  const half = cellSize * 0.36;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((stamp.rotation * Math.PI) / 180);
  ctx.strokeStyle =
    stamp.kind === "radiation" || stamp.kind === "alarm"
      ? palette.alert
      : selected
        ? palette.bright
        : palette.ink;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = Math.max(1.2, cellSize * 0.065);
  ctx.lineCap = "square";
  ctx.lineJoin = "miter";

  switch (stamp.kind) {
    case "elevator": {
      ctx.strokeRect(-half, -half, half * 2, half * 2);
      ctx.beginPath();
      ctx.moveTo(-half, -half);
      ctx.lineTo(half, half);
      ctx.moveTo(half, -half);
      ctx.lineTo(-half, half);
      ctx.stroke();
      break;
    }
    case "generator": {
      ctx.strokeRect(-half, -half * 0.8, half * 2, half * 1.6);
      ctx.beginPath();
      ctx.moveTo(half * 0.12, -half * 0.55);
      ctx.lineTo(-half * 0.3, half * 0.05);
      ctx.lineTo(half * 0.05, half * 0.05);
      ctx.lineTo(-half * 0.12, half * 0.55);
      ctx.stroke();
      break;
    }
    case "radiation": {
      ctx.beginPath();
      ctx.arc(0, 0, half * 0.2, 0, Math.PI * 2);
      ctx.fill();
      for (const baseDeg of [-90, 30, 150]) {
        const a0 = ((baseDeg - 26) * Math.PI) / 180;
        const a1 = ((baseDeg + 26) * Math.PI) / 180;
        ctx.beginPath();
        ctx.arc(0, 0, half * 0.92, a0, a1);
        ctx.arc(0, 0, half * 0.42, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "rail": {
      const r = cellSize * 0.5;
      ctx.beginPath();
      ctx.moveTo(-r, -half * 0.55);
      ctx.lineTo(r, -half * 0.55);
      ctx.moveTo(-r, half * 0.55);
      ctx.lineTo(r, half * 0.55);
      for (let sx = -r * 0.72; sx <= r * 0.75; sx += r * 0.48) {
        ctx.moveTo(sx, -half * 0.82);
        ctx.lineTo(sx, half * 0.82);
      }
      ctx.stroke();
      break;
    }
    case "vent": {
      ctx.strokeRect(-half, -half, half * 2, half * 2);
      ctx.beginPath();
      for (let i = -2; i <= 2; i += 1) {
        const yy = (i / 2.6) * half;
        ctx.moveTo(-half * 0.72, yy);
        ctx.lineTo(half * 0.72, yy);
      }
      ctx.stroke();
      break;
    }
    case "camera": {
      ctx.beginPath();
      ctx.arc(-half * 0.25, 0, half * 0.28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -half * 0.2);
      ctx.lineTo(half * 0.9, -half * 0.65);
      ctx.lineTo(half * 0.9, half * 0.65);
      ctx.lineTo(0, half * 0.2);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case "crate": {
      ctx.strokeRect(-half * 0.85, -half * 0.85, half * 1.7, half * 1.7);
      ctx.beginPath();
      ctx.moveTo(-half * 0.85, -half * 0.85);
      ctx.lineTo(half * 0.85, half * 0.85);
      ctx.stroke();
      break;
    }
    case "stairs": {
      ctx.strokeRect(-half, -half, half * 2, half * 2);
      ctx.beginPath();
      for (let i = -2; i <= 2; i += 1) {
        const xx = (i / 2.6) * half;
        ctx.moveTo(xx, -half);
        ctx.lineTo(xx, half);
      }
      ctx.moveTo(-half * 0.6, 0);
      ctx.lineTo(half * 0.6, 0);
      ctx.lineTo(half * 0.28, -half * 0.35);
      ctx.moveTo(half * 0.6, 0);
      ctx.lineTo(half * 0.28, half * 0.35);
      ctx.stroke();
      break;
    }
    case "alarm": {
      ctx.beginPath();
      ctx.arc(0, 0, half * 0.48, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const ang = (i * Math.PI) / 3;
        ctx.moveTo(Math.cos(ang) * half * 0.65, Math.sin(ang) * half * 0.65);
        ctx.lineTo(Math.cos(ang) * half * 1.02, Math.sin(ang) * half * 1.02);
      }
      ctx.stroke();
      break;
    }
  }

  if (selected) {
    ctx.strokeStyle = palette.bright;
    ctx.lineWidth = Math.max(1, cellSize * 0.05);
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(
      -cellSize * 0.46,
      -cellSize * 0.46,
      cellSize * 0.92,
      cellSize * 0.92,
    );
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawDoorVector(
  ctx: CanvasRenderingContext2D,
  door: BlueprintDoor,
  palette: BlueprintPalette,
  cellSize: number,
  selected: boolean,
) {
  const x = door.x * cellSize;
  const y = door.y * cellSize;
  const cx = x + cellSize * 0.5;
  const cy = y + cellSize * 0.5;
  const stroke =
    door.state === "locked"
      ? palette.alert
      : selected
        ? palette.bright
        : palette.ink;

  ctx.save();
  ctx.translate(cx, cy);
  if (door.orientation === "v") {
    ctx.rotate(Math.PI * 0.5);
  }
  const half = cellSize * 0.5;
  const jambW = cellSize * 0.14;
  const leafH = cellSize * 0.24;

  ctx.strokeStyle = stroke;
  ctx.fillStyle = palette.bg;
  ctx.lineWidth = Math.max(1.4, cellSize * 0.075);
  ctx.fillRect(-half, -leafH * 0.85, jambW, leafH * 1.7);
  ctx.strokeRect(-half, -leafH * 0.85, jambW, leafH * 1.7);
  ctx.fillRect(half - jambW, -leafH * 0.85, jambW, leafH * 1.7);
  ctx.strokeRect(half - jambW, -leafH * 0.85, jambW, leafH * 1.7);

  const span = half - jambW;
  if (door.state === "open") {
    ctx.beginPath();
    ctx.moveTo(-span, -leafH * 0.7);
    ctx.lineTo(-span, leafH * 0.7);
    ctx.moveTo(span, -leafH * 0.7);
    ctx.lineTo(span, leafH * 0.7);
    ctx.stroke();
    ctx.setLineDash([
      Math.max(2, cellSize * 0.12),
      Math.max(2, cellSize * 0.12),
    ]);
    ctx.strokeStyle = palette.dim;
    ctx.beginPath();
    ctx.moveTo(-span, 0);
    ctx.lineTo(span, 0);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (door.state === "closed") {
    ctx.fillStyle = palette.panel;
    ctx.fillRect(-span, -leafH * 0.5, span * 2, leafH);
    ctx.strokeRect(-span, -leafH * 0.5, span * 2, leafH);
    ctx.beginPath();
    ctx.moveTo(0, -leafH * 0.5);
    ctx.lineTo(0, leafH * 0.5);
    ctx.stroke();
  } else {
    ctx.fillStyle = palette.panel;
    ctx.fillRect(-span, -leafH * 0.65, span * 2, leafH * 1.3);
    ctx.strokeRect(-span, -leafH * 0.65, span * 2, leafH * 1.3);
    ctx.beginPath();
    ctx.moveTo(-span, -leafH * 0.65);
    ctx.lineTo(span, leafH * 0.65);
    ctx.moveTo(span, -leafH * 0.65);
    ctx.lineTo(-span, leafH * 0.65);
    ctx.stroke();
    ctx.fillStyle = palette.alert;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(2.2, cellSize * 0.11), 0, Math.PI * 2);
    ctx.fill();
  }

  if (selected) {
    ctx.strokeStyle = palette.bright;
    ctx.lineWidth = Math.max(1, cellSize * 0.05);
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(-half, -half, cellSize, cellSize);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawTokenVector(
  ctx: CanvasRenderingContext2D,
  token: BlueprintToken,
  tx: number,
  ty: number,
  palette: BlueprintPalette,
  cellSize: number,
  selected: boolean,
) {
  const px = tx * cellSize;
  const py = ty * cellSize;
  const radius = Math.max(7, cellSize * 0.38);
  const stroke =
    token.kind === "threat"
      ? palette.alert
      : token.kind === "pc" || selected
        ? palette.bright
        : palette.ink;

  ctx.save();
  if (token.isHidden) {
    ctx.globalAlpha = 0.68;
  }
  ctx.fillStyle = palette.panel;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1.5, cellSize * 0.08);
  if (token.isHidden) {
    ctx.setLineDash([
      Math.max(2.5, cellSize * 0.14),
      Math.max(2, cellSize * 0.1),
    ]);
  }

  ctx.beginPath();
  if (token.kind === "threat") {
    ctx.moveTo(px, py - radius * 1.08);
    ctx.lineTo(px + radius * 1.08, py);
    ctx.lineTo(px, py + radius * 1.08);
    ctx.lineTo(px - radius * 1.08, py);
    ctx.closePath();
  } else if (token.kind === "objective") {
    ctx.rect(
      px - radius * 0.88,
      py - radius * 0.88,
      radius * 1.76,
      radius * 1.76,
    );
  } else if (token.kind === "vehicle") {
    ctx.rect(
      px - radius * 1.05,
      py - radius * 0.72,
      radius * 2.1,
      radius * 1.44,
    );
  } else {
    ctx.arc(px, py, radius, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);

  if (selected) {
    ctx.strokeStyle = palette.bright;
    ctx.lineWidth = Math.max(1.2, cellSize * 0.06);
    ctx.beginPath();
    ctx.arc(px, py, radius + Math.max(3, cellSize * 0.14), 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = stroke;
  ctx.font = `700 ${Math.max(9, Math.round(radius * 0.95))}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(token.glyph.slice(0, 3), px, py + 0.5);

  const tag = token.isHidden ? `[暗] ${token.label}` : token.label;
  const fontSize = Math.max(9, Math.round(cellSize * 0.36));
  ctx.font = `600 ${fontSize}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
  const textW = ctx.measureText(tag).width;
  const padX = 4;
  const boxY = py + radius + 3;
  ctx.fillStyle = palette.bg;
  ctx.fillRect(px - textW * 0.5 - padX, boxY, textW + padX * 2, fontSize + 4);
  ctx.fillStyle = stroke;
  ctx.textBaseline = "top";
  ctx.fillText(tag, px, boxY + 2);
  ctx.restore();
}

function drawLabelVector(
  ctx: CanvasRenderingContext2D,
  label: BlueprintLabel,
  palette: BlueprintPalette,
  cellSize: number,
  selected: boolean,
) {
  const px = label.x * cellSize;
  const py = label.y * cellSize;
  const fontSize = Math.max(
    10,
    Math.round(cellSize * (label.size === "md" ? 0.56 : 0.4)),
  );
  ctx.save();
  ctx.font = `600 ${fontSize}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const textW = ctx.measureText(label.text).width;
  const padX = Math.max(4, fontSize * 0.3);
  const padY = Math.max(2, fontSize * 0.22);
  ctx.fillStyle = palette.bg;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(
    px - textW * 0.5 - padX,
    py - fontSize * 0.5 - padY,
    textW + padX * 2,
    fontSize + padY * 2,
  );
  ctx.globalAlpha = 1;
  ctx.fillStyle = selected ? palette.bright : palette.ink;
  ctx.fillText(label.text, px, py);
  if (selected) {
    ctx.strokeStyle = palette.bright;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 2]);
    ctx.strokeRect(
      px - textW * 0.5 - padX,
      py - fontSize * 0.5 - padY,
      textW + padX * 2,
      fontSize + padY * 2,
    );
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawNotePinVector(
  ctx: CanvasRenderingContext2D,
  label: BlueprintLabel,
  meta: ResolvedNotePin | undefined,
  palette: BlueprintPalette,
  cellSize: number,
  selected: boolean,
  hovered: boolean,
) {
  const px = label.x * cellSize;
  const py = label.y * cellSize;
  const radius = Math.max(7.5, Math.min(16, cellSize * 0.38));
  const isAlert = meta?.status === "missing" || meta?.status === "secret";
  const accent = isAlert ? palette.alert : palette.bright;
  const ringColor = isAlert ? palette.alert : palette.ink;

  ctx.save();

  // Soft outer highlight ring so the clue pin reads immediately on the map
  ctx.globalAlpha = hovered || selected ? 0.42 : 0.22;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(px, py, radius * (hovered || selected ? 1.52 : 1.28), 0, Math.PI * 2);
  ctx.fill();

  // Concentric tactical crosshair halo
  ctx.globalAlpha = hovered || selected ? 0.95 : 0.65;
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = Math.max(1.1, cellSize * 0.055);
  if (meta?.status === "secret" || meta?.status === "missing") {
    ctx.setLineDash([3, 2]);
  }
  ctx.beginPath();
  ctx.arc(px, py, radius * (hovered || selected ? 1.32 : 1.12), 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Core glowing diamond body
  ctx.globalAlpha = 1;
  ctx.fillStyle = palette.panel;
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.6, cellSize * 0.08);
  ctx.beginPath();
  ctx.moveTo(px, py - radius * 0.92);
  ctx.lineTo(px + radius * 0.92, py);
  ctx.lineTo(px, py + radius * 0.92);
  ctx.lineTo(px - radius * 0.92, py);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Miniature document / clue bars inside the diamond
  const barW = radius * 0.72;
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.2, radius * 0.14);
  ctx.beginPath();
  ctx.moveTo(px - barW * 0.45, py - radius * 0.2);
  ctx.lineTo(px + barW * 0.45, py - radius * 0.2);
  ctx.moveTo(px - barW * 0.35, py + radius * 0.16);
  ctx.lineTo(px + barW * 0.35, py + radius * 0.16);
  ctx.stroke();

  // Corner reticle ticks on hover/selection
  if (hovered || selected) {
    const arm = radius * 1.48;
    const tick = Math.max(3, radius * 0.42);
    ctx.strokeStyle = palette.bright;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      ctx.moveTo(px + sx * arm, py + sy * (arm - tick));
      ctx.lineTo(px + sx * arm, py + sy * arm);
      ctx.lineTo(px + sx * (arm - tick), py + sy * arm);
    }
    ctx.stroke();
  }

  ctx.restore();
}

export function renderBlueprint(
  ctx: CanvasRenderingContext2D,
  scene: BlueprintRenderScene,
  palette: BlueprintPalette,
  options: BlueprintRenderOptions,
): void {
  const {
    viewport,
    width,
    height,
    showGrid = true,
    showSymmetryAxes = true,
    forExport = false,
  } = options;
  const { gridW, gridH } = scene.floor.header;
  const cs = viewport.cellSize;
  const mapW = gridW * cs;
  const mapH = gridH * cs;

  ctx.save();
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(viewport.panX, viewport.panY);

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, mapW, mapH);

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const walk = getGridBit(scene.walkable, gridW, gridH, x, y) === 1;
      const rev = getGridBit(scene.revealed, gridW, gridH, x, y) === 1;
      if (walk) {
        ctx.fillStyle = palette.panel;
        ctx.globalAlpha = rev ? 0.92 : scene.isGmView ? 0.42 : 0;
        if (ctx.globalAlpha > 0) {
          ctx.fillRect(x * cs, y * cs, cs, cs);
        }
      }
    }
  }
  ctx.globalAlpha = 1;

  if (showGrid && cs >= 8) {
    ctx.strokeStyle = palette.gridLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= gridW; x += 1) {
      const px = Math.round(x * cs) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, mapH);
    }
    for (let y = 0; y <= gridH; y += 1) {
      const py = Math.round(y * cs) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(mapW, py);
    }
    ctx.stroke();
  }

  ctx.save();
  ctx.strokeStyle = palette.fogHatch;
  ctx.lineWidth = Math.max(1, cs * 0.05);
  ctx.beginPath();
  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      if (getGridBit(scene.revealed, gridW, gridH, x, y) === 1) continue;
      const px = x * cs;
      const py = y * cs;
      ctx.moveTo(px, py + cs * 0.55);
      ctx.lineTo(px + cs * 0.55, py);
      ctx.moveTo(px + cs * 0.45, py + cs);
      ctx.lineTo(px + cs, py + cs * 0.45);
    }
  }
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.strokeStyle = palette.dim;
  ctx.lineWidth = Math.max(1.2, cs * 0.075);
  ctx.beginPath();
  for (const seg of scene.geometry.innerSegments) {
    ctx.moveTo(seg.x1 * cs, seg.y1 * cs);
    ctx.lineTo(seg.x2 * cs, seg.y2 * cs);
  }
  for (const arc of scene.geometry.cornerArcs) {
    if (arc.layer !== "inner") continue;
    ctx.moveTo(
      (arc.cx + Math.cos(arc.startAngle) * arc.r) * cs,
      (arc.cy + Math.sin(arc.startAngle) * arc.r) * cs,
    );
    ctx.arc(arc.cx * cs, arc.cy * cs, arc.r * cs, arc.startAngle, arc.endAngle);
  }
  ctx.stroke();

  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = Math.max(1.6, cs * 0.095);
  ctx.beginPath();
  for (const seg of scene.geometry.outerSegments) {
    ctx.moveTo(seg.x1 * cs, seg.y1 * cs);
    ctx.lineTo(seg.x2 * cs, seg.y2 * cs);
  }
  for (const arc of scene.geometry.cornerArcs) {
    if (arc.layer !== "outer") continue;
    ctx.moveTo(
      (arc.cx + Math.cos(arc.startAngle) * arc.r) * cs,
      (arc.cy + Math.sin(arc.startAngle) * arc.r) * cs,
    );
    ctx.arc(arc.cx * cs, arc.cy * cs, arc.r * cs, arc.startAngle, arc.endAngle);
  }
  ctx.stroke();
  ctx.restore();

  if (scene.geometry.fogCutoffEdges.length > 0) {
    ctx.save();
    ctx.strokeStyle = palette.dim;
    ctx.lineWidth = Math.max(1.4, cs * 0.08);
    ctx.setLineDash([Math.max(3, cs * 0.22), Math.max(3, cs * 0.18)]);
    ctx.beginPath();
    for (const edge of scene.geometry.fogCutoffEdges) {
      ctx.moveTo(edge.x1 * cs, edge.y1 * cs);
      ctx.lineTo(edge.x2 * cs, edge.y2 * cs);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  for (const stamp of scene.floor.stamps) {
    const selected =
      !forExport &&
      scene.selection?.kind === "stamp" &&
      scene.selection.id === stamp.id;
    drawStampVector(ctx, stamp, palette, cs, selected);
  }

  for (const door of scene.floor.doors) {
    const selected =
      !forExport &&
      scene.selection?.kind === "door" &&
      scene.selection.id === door.id;
    drawDoorVector(ctx, door, palette, cs, selected);
  }

  for (const label of scene.floor.labels) {
    if (isNotePinLabel(label)) continue;
    const selected =
      !forExport &&
      scene.selection?.kind === "label" &&
      scene.selection.id === label.id;
    drawLabelVector(ctx, label, palette, cs, selected);
  }

  for (const label of scene.floor.labels) {
    if (!isNotePinLabel(label)) continue;
    if (scene.notePinMeta && !scene.notePinMeta.has(label.id)) continue;
    const selected =
      !forExport &&
      scene.selection?.kind === "label" &&
      scene.selection.id === label.id;
    const hovered = !forExport && scene.overlay?.hoveredNotePinId === label.id;
    drawNotePinVector(
      ctx,
      label,
      scene.notePinMeta?.get(label.id),
      palette,
      cs,
      selected,
      hovered,
    );
  }

  for (const token of scene.floor.tokens) {
    const preview = scene.dragPreviews[token.id];
    const usePreview =
      !forExport &&
      preview &&
      preview.floorId === scene.floor.header.id &&
      preview.expiresAt > scene.nowMs;
    const tx = usePreview ? preview.x : token.x;
    const ty = usePreview ? preview.y : token.y;
    const selected =
      !forExport &&
      scene.selection?.kind === "token" &&
      scene.selection.id === token.id;
    drawTokenVector(ctx, token, tx, ty, palette, cs, selected);
  }

  if (!forExport && scene.pings.length > 0) {
    for (const ping of scene.pings) {
      if (ping.floorId !== scene.floor.header.id) continue;
      const total = Math.max(1, ping.expiresAt - ping.createdAt);
      const elapsed = scene.nowMs - ping.createdAt;
      if (elapsed < 0 || elapsed > total) continue;
      const progress = elapsed / total;
      const px = ping.x * cs;
      const py = ping.y * cs;
      ctx.save();
      for (const phaseOffset of [0, 0.28]) {
        const p = Math.min(
          1,
          Math.max(0, (progress - phaseOffset) / (1 - phaseOffset)),
        );
        if (p <= 0) continue;
        ctx.strokeStyle = palette.bright;
        ctx.globalAlpha = (1 - p) * 0.85;
        ctx.lineWidth = Math.max(1.5, cs * 0.08 * (1 - p * 0.5));
        ctx.beginPath();
        ctx.arc(px, py, cs * (0.25 + p * 2.2), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = Math.max(0, 1 - progress * 1.15);
      ctx.fillStyle = palette.bright;
      ctx.font = `600 ${Math.max(9, Math.round(cs * 0.36))}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(ping.senderName, px, py - cs * 0.4);
      ctx.restore();
    }
  }

  if (!forExport && scene.overlay) {
    if (showSymmetryAxes && scene.overlay.symX) {
      ctx.save();
      ctx.strokeStyle = palette.alert;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(mapW * 0.5, 0);
      ctx.lineTo(mapW * 0.5, mapH);
      ctx.stroke();
      ctx.restore();
    }
    if (showSymmetryAxes && scene.overlay.symY) {
      ctx.save();
      ctx.strokeStyle = palette.alert;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(0, mapH * 0.5);
      ctx.lineTo(mapW, mapH * 0.5);
      ctx.stroke();
      ctx.restore();
    }
    if (scene.overlay.rect) {
      const r = scene.overlay.rect;
      const minX = Math.min(r.x0, r.x1);
      const maxX = Math.max(r.x0, r.x1);
      const minY = Math.min(r.y0, r.y1);
      const maxY = Math.max(r.y0, r.y1);
      ctx.save();
      ctx.strokeStyle =
        r.mode === "erase" || r.mode === "fog_hide"
          ? palette.alert
          : palette.bright;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.globalAlpha = 0.16;
      ctx.fillRect(
        minX * cs,
        minY * cs,
        (maxX - minX + 1) * cs,
        (maxY - minY + 1) * cs,
      );
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(
        minX * cs,
        minY * cs,
        (maxX - minX + 1) * cs,
        (maxY - minY + 1) * cs,
      );
      ctx.restore();
    }
    if (scene.overlay.corridor && scene.overlay.corridor.length > 0) {
      ctx.save();
      ctx.fillStyle = palette.bright;
      ctx.globalAlpha = 0.25;
      for (const cell of scene.overlay.corridor) {
        ctx.fillRect(cell.x * cs, cell.y * cs, cs, cs);
      }
      ctx.restore();
    }
    if (scene.overlay.hoverCell) {
      const h = scene.overlay.hoverCell;
      if (h.x >= 0 && h.x < gridW && h.y >= 0 && h.y < gridH) {
        ctx.save();
        ctx.strokeStyle = palette.bright;
        ctx.globalAlpha = 0.7;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(h.x * cs + 0.5, h.y * cs + 0.5, cs - 1, cs - 1);
        ctx.restore();
      }
    }
  }

  ctx.strokeStyle = palette.dim;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0, 0, mapW, mapH);

  ctx.restore();
}

export function computeExportDimensions(
  gridW: number,
  gridH: number,
  scale: 2 | 3 = 2,
  maxEdge = 4096,
): { width: number; height: number; cellSize: number; margin: number } {
  const baseCell = 24 * scale;
  const baseMargin = 24 * scale;
  const rawW = gridW * baseCell + baseMargin * 2;
  const rawH = gridH * baseCell + baseMargin * 2 + 28 * scale;
  const longest = Math.max(rawW, rawH);
  const ratio = longest > maxEdge ? maxEdge / longest : 1;
  const cellSize = Math.max(8, Math.floor(baseCell * ratio));
  const margin = Math.max(16, Math.floor(baseMargin * ratio));
  const headerBand = Math.max(24, Math.floor(28 * scale * ratio));
  return {
    width: Math.min(maxEdge, gridW * cellSize + margin * 2),
    height: Math.min(maxEdge, gridH * cellSize + margin * 2 + headerBand),
    cellSize,
    margin,
  };
}

export function exportBlueprintToPngDataUrl(
  floor: BlueprintFloorSnapshot,
  palette: BlueprintPalette,
  options: { scale?: 2 | 3; mapTitle?: string; includeHidden?: boolean } = {},
): string {
  const scale = options.scale ?? 2;
  const { gridW, gridH } = floor.header;
  const dims = computeExportDimensions(gridW, gridH, scale, 4096);
  const canvas = document.createElement("canvas");
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建离屏导出画布。");

  const filteredFloor: BlueprintFloorSnapshot = options.includeHidden
    ? floor
    : {
        ...floor,
        tokens: floor.tokens.filter((t) => !t.isHidden),
      };
  const { scene } = buildRenderScene(
    filteredFloor,
    true,
    null,
    {},
    [],
    Date.now(),
  );
  const headerBand = dims.height - (gridH * dims.cellSize + dims.margin * 2);
  renderBlueprint(ctx, scene, palette, {
    viewport: {
      panX: dims.margin,
      panY: dims.margin + headerBand,
      cellSize: dims.cellSize,
    },
    width: dims.width,
    height: dims.height,
    showGrid: true,
    showSymmetryAxes: false,
    forExport: true,
  });

  ctx.save();
  ctx.fillStyle = palette.ink;
  ctx.font = `700 ${Math.max(13, Math.round(headerBand * 0.46))}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const title = `${options.mapTitle || "CAD-MAP"} // ${floor.header.code} ${floor.header.title}`;
  ctx.fillText(title, dims.margin, dims.margin * 0.5 + headerBand * 0.5);
  ctx.fillStyle = palette.dim;
  ctx.textAlign = "right";
  ctx.fillText(
    `GRID ${gridW}x${gridH} · REV ${floor.header.revision}`,
    dims.width - dims.margin,
    dims.margin * 0.5 + headerBand * 0.5,
  );
  ctx.restore();

  return canvas.toDataURL("image/png");
}
