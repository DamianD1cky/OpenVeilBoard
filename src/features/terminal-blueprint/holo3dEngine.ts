import { decodeBitsetBase64, getGridBit } from "./bitset.ts";
import type { BlueprintPalette } from "./blueprintPalette.ts";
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

export interface Holo3DCamera {
  yaw: number;
  pitch: number;
  distance: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}

export interface Holo3DHitDoor {
  kind: "door";
  door: BlueprintDoor;
  floorId: string;
}

export interface Holo3DHitToken {
  kind: "token";
  token: BlueprintToken;
  floorId: string;
}

export interface Holo3DHitFloorTab {
  kind: "floor_tab";
  floorId: string;
}

export interface Holo3DHitNotePin {
  kind: "note_pin";
  label: BlueprintLabel;
  floorId: string;
}

export interface Holo3DHitCell {
  kind: "cell";
  x: number;
  y: number;
  walkable: boolean;
  revealed: boolean;
}

export type Holo3DHitResult =
  | Holo3DHitToken
  | Holo3DHitNotePin
  | Holo3DHitDoor
  | Holo3DHitFloorTab
  | Holo3DHitCell
  | null;

export interface Holo3DHitZones {
  tokens: Array<{ token: BlueprintToken; floorId: string; sx: number; sy: number; radius: number }>;
  notePins: Array<{ label: BlueprintLabel; floorId: string; sx: number; sy: number; radius: number }>;
  doors: Array<{ door: BlueprintDoor; floorId: string; sx: number; sy: number; radius: number }>;
  floorTabs: Array<{ floorId: string; x: number; y: number; w: number; h: number }>;
}

export interface Holo3DRenderOptions {
  activeFloor: BlueprintFloorSnapshot;
  stackFloors: BlueprintFloorSnapshot[];
  multiFloorXray: boolean;
  stackMode?: "below" | "all" | "off";
  palette: BlueprintPalette;
  camera: Holo3DCamera;
  width: number;
  height: number;
  fogEnforced: boolean;
  selection: BlueprintSelection;
  hoveredDoorId: string | null;
  hoveredNotePinId?: string | null;
  hoveredCell: { x: number; y: number } | null;
  selectedTokenId: string | null;
  dragPreviews: Record<string, BlueprintTokenDragPreview>;
  pings: BlueprintRadarPing[];
  nowMs: number;
}

export const HOLO_WALL_HEIGHT = 1.15;
export const HOLO_FLOOR_SPACING = 4.2;
const FOV_RAD = (38 * Math.PI) / 180;

export function createDefaultHoloCamera(gridW: number, gridH: number): Holo3DCamera {
  const span = Math.max(gridW, gridH);
  return {
    yaw: -0.72,
    pitch: 0.78,
    distance: Math.max(18, span * 1.18),
    targetX: gridW * 0.5,
    targetY: 0,
    targetZ: gridH * 0.5,
  };
}

export function clampHoloCamera(cam: Holo3DCamera, gridW: number, gridH: number): Holo3DCamera {
  const maxDist = Math.max(gridW, gridH) * 3.4;
  return {
    yaw: cam.yaw,
    pitch: Math.max(0.24, Math.min(1.48, cam.pitch)),
    distance: Math.max(8, Math.min(maxDist, cam.distance)),
    targetX: Math.max(-gridW * 0.4, Math.min(gridW * 1.4, cam.targetX)),
    targetY: Math.max(-32, Math.min(32, cam.targetY)),
    targetZ: Math.max(-gridH * 0.4, Math.min(gridH * 1.4, cam.targetZ)),
  };
}

export interface CameraMatrices {
  camPos: Vec3;
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  focal: number;
  cx: number;
  cy: number;
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function computeCameraMatrices(
  camera: Holo3DCamera,
  width: number,
  height: number,
): CameraMatrices {
  const cosP = Math.cos(camera.pitch);
  const sinP = Math.sin(camera.pitch);
  const sinY = Math.sin(camera.yaw);
  const cosY = Math.cos(camera.yaw);

  const camPos: Vec3 = {
    x: camera.targetX + camera.distance * cosP * sinY,
    y: camera.targetY + camera.distance * sinP,
    z: camera.targetZ + camera.distance * cosP * cosY,
  };

  const forward = normalize({
    x: camera.targetX - camPos.x,
    y: camera.targetY - camPos.y,
    z: camera.targetZ - camPos.z,
  });
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const right = normalize(cross(forward, worldUp));
  const up = normalize(cross(right, forward));
  const focal = (Math.min(width, height) * 0.5) / Math.tan(FOV_RAD * 0.5);

  return {
    camPos,
    right,
    up,
    forward,
    focal,
    cx: width * 0.5,
    cy: height * 0.5,
  };
}

export function projectPoint3D(
  p: Vec3,
  m: CameraMatrices,
): ProjectedPoint {
  const rx = p.x - m.camPos.x;
  const ry = p.y - m.camPos.y;
  const rz = p.z - m.camPos.z;

  const depth = rx * m.forward.x + ry * m.forward.y + rz * m.forward.z;
  if (depth <= 0.25) {
    return { x: 0, y: 0, depth, visible: false };
  }
  const localX = rx * m.right.x + ry * m.right.y + rz * m.right.z;
  const localY = rx * m.up.x + ry * m.up.y + rz * m.up.z;
  const scale = m.focal / depth;
  return {
    x: m.cx + localX * scale,
    y: m.cy - localY * scale,
    depth,
    visible: true,
  };
}

export function screenToHorizontalPlane(
  sx: number,
  sy: number,
  planeY: number,
  m: CameraMatrices,
): { x: number; z: number } | null {
  const ndcX = (sx - m.cx) / m.focal;
  const ndcY = (m.cy - sy) / m.focal;
  const dir = normalize({
    x: m.forward.x + ndcX * m.right.x + ndcY * m.up.x,
    y: m.forward.y + ndcX * m.right.y + ndcY * m.up.y,
    z: m.forward.z + ndcX * m.right.z + ndcY * m.up.z,
  });
  if (Math.abs(dir.y) < 1e-5) return null;
  const t = (planeY - m.camPos.y) / dir.y;
  if (t <= 0) return null;
  return {
    x: m.camPos.x + dir.x * t,
    z: m.camPos.z + dir.z * t,
  };
}

export interface DecodedHoloFloor {
  snapshot: BlueprintFloorSnapshot;
  gridW: number;
  gridH: number;
  walk: Uint8Array;
  rev: Uint8Array;
  cellKind: Uint8Array;
  doorMap: Map<string, BlueprintDoor>;
  fogEdges: Array<{ x1: number; z1: number; x2: number; z2: number }>;
}

export function decodeHoloFloor(
  snapshot: BlueprintFloorSnapshot,
  fogEnforced: boolean,
): DecodedHoloFloor {
  const { gridW, gridH } = snapshot.header;
  const walk = decodeBitsetBase64(snapshot.walkableBitsB64, gridW, gridH);
  const rev = decodeBitsetBase64(snapshot.revealedBitsB64, gridW, gridH);
  const cellKind = new Uint8Array(gridW * gridH);
  const doorMap = new Map<string, BlueprintDoor>();
  const fogEdges: Array<{ x1: number; z1: number; x2: number; z2: number }> = [];

  const isWalk = (x: number, y: number): boolean =>
    getGridBit(walk, gridW, gridH, x, y) === 1;
  const isRev = (x: number, y: number): boolean =>
    getGridBit(rev, gridW, gridH, x, y) === 1;

  for (const door of snapshot.doors) {
    if (door.x < 0 || door.x >= gridW || door.y < 0 || door.y >= gridH) continue;
    if (fogEnforced) {
      const adjVisible =
        (isWalk(door.x - 1, door.y) && isRev(door.x - 1, door.y)) ||
        (isWalk(door.x + 1, door.y) && isRev(door.x + 1, door.y)) ||
        (isWalk(door.x, door.y - 1) && isRev(door.x, door.y - 1)) ||
        (isWalk(door.x, door.y + 1) && isRev(door.x, door.y + 1));
      if (!adjVisible) continue;
    }
    doorMap.set(`${door.x},${door.y}`, door);
  }

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const idx = y * gridW + x;
      if (doorMap.has(`${x},${y}`)) {
        cellKind[idx] = 5;
        continue;
      }
      const w = isWalk(x, y);
      const r = isRev(x, y);
      if (w) {
        if (!fogEnforced) {
          cellKind[idx] = r ? 1 : 2;
        } else if (r) {
          cellKind[idx] = 1;
        }
        if (r) {
          if (y > 0 && !isRev(x, y - 1)) {
            fogEdges.push({ x1: x, z1: y, x2: x + 1, z2: y });
          }
          if (y < gridH - 1 && !isRev(x, y + 1)) {
            fogEdges.push({ x1: x, z1: y + 1, x2: x + 1, z2: y + 1 });
          }
          if (x > 0 && !isRev(x - 1, y)) {
            fogEdges.push({ x1: x, z1: y, x2: x, z2: y + 1 });
          }
          if (x < gridW - 1 && !isRev(x + 1, y)) {
            fogEdges.push({ x1: x + 1, z1: y, x2: x + 1, z2: y + 1 });
          }
        }
      }
    }
  }

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const idx = y * gridW + x;
      if (cellKind[idx] !== 0) continue;
      const r = isRev(x, y);
      if (fogEnforced && !r) continue;

      let adjBright = false;
      let adjDim = false;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= gridW || ny < 0 || ny >= gridH) continue;
          const nk = cellKind[ny * gridW + nx];
          if (nk === 1) adjBright = true;
          else if (nk === 2) adjDim = true;
        }
      }
      if (adjBright) {
        cellKind[idx] = 3;
      } else if (adjDim && !fogEnforced) {
        cellKind[idx] = 4;
      }
    }
  }

  return {
    snapshot,
    gridW,
    gridH,
    walk,
    rev,
    cellKind,
    doorMap,
    fogEdges,
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n)) return `rgba(61, 255, 127, ${alpha})`;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildBackToFrontOrder(count: number, camCoord: number): number[] {
  const split = Math.max(0, Math.min(count - 1, Math.floor(camCoord)));
  const order: number[] = [];
  for (let i = 0; i < split; i += 1) order.push(i);
  for (let i = count - 1; i >= split; i -= 1) order.push(i);
  return order;
}

function drawPoly(
  ctx: CanvasRenderingContext2D,
  pts: ProjectedPoint[],
  fillStyle?: string,
  strokeStyle?: string,
  lineWidth = 1,
): void {
  if (pts.some((p) => !p.visible)) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i]!.x, pts[i]!.y);
  }
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawLine3D(
  ctx: CanvasRenderingContext2D,
  a: Vec3,
  b: Vec3,
  m: CameraMatrices,
): void {
  const pa = projectPoint3D(a, m);
  const pb = projectPoint3D(b, m);
  if (!pa.visible || !pb.visible) return;
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();
}

function drawStamp3D(
  ctx: CanvasRenderingContext2D,
  stamp: BlueprintStamp,
  baseY: number,
  m: CameraMatrices,
  palette: BlueprintPalette,
  alpha: number,
  pulse: number,
): void {
  const cx = stamp.x + 0.5;
  const cz = stamp.y + 0.5;
  const ink = hexToRgba(palette.ink, alpha * 0.92);
  const bright = hexToRgba(palette.bright, alpha * 0.95);
  const alert = hexToRgba(palette.alert, alpha * 0.95);
  const panel = hexToRgba(palette.panel, alpha * 0.85);

  ctx.save();
  ctx.lineWidth = 1.25;

  switch (stamp.kind) {
    case "elevator": {
      const h = HOLO_WALL_HEIGHT * 0.95;
      const r = 0.34;
      const corners: Array<[number, number]> = [
        [cx - r, cz - r],
        [cx + r, cz - r],
        [cx + r, cz + r],
        [cx - r, cz + r],
      ];
      ctx.strokeStyle = bright;
      for (const [x, z] of corners) {
        drawLine3D(ctx, { x, y: baseY, z }, { x, y: baseY + h, z }, m);
      }
      const topPts = corners.map(([x, z]) =>
        projectPoint3D({ x, y: baseY + h, z }, m),
      );
      const botPts = corners.map(([x, z]) =>
        projectPoint3D({ x, y: baseY + 0.04, z }, m),
      );
      drawPoly(ctx, botPts, hexToRgba(palette.ink, alpha * 0.18), ink, 1);
      drawPoly(ctx, topPts, undefined, bright, 1.3);
      break;
    }
    case "stairs": {
      const steps = 4;
      const horiz = stamp.rotation === 90 || stamp.rotation === 270;
      const dir = stamp.rotation === 180 || stamp.rotation === 270 ? -1 : 1;
      for (let i = 0; i < steps; i += 1) {
        const t0 = -0.36 + (i / steps) * 0.72;
        const t1 = -0.36 + ((i + 1) / steps) * 0.72;
        const yTop = baseY + ((i + 1) / steps) * (HOLO_WALL_HEIGHT * 0.65);
        const x0 = horiz ? cx + (dir > 0 ? t0 : -t1) : cx - 0.32;
        const x1 = horiz ? cx + (dir > 0 ? t1 : -t0) : cx + 0.32;
        const z0 = horiz ? cz - 0.32 : cz + (dir > 0 ? t0 : -t1);
        const z1 = horiz ? cz + 0.32 : cz + (dir > 0 ? t1 : -t0);
        const pts = [
          projectPoint3D({ x: x0, y: yTop, z: z0 }, m),
          projectPoint3D({ x: x1, y: yTop, z: z0 }, m),
          projectPoint3D({ x: x1, y: yTop, z: z1 }, m),
          projectPoint3D({ x: x0, y: yTop, z: z1 }, m),
        ];
        drawPoly(ctx, pts, panel, ink, 1.1);
      }
      break;
    }
    case "generator": {
      const h = HOLO_WALL_HEIGHT * 0.56;
      const rx = 0.34;
      const rz = 0.26;
      const top = [
        projectPoint3D({ x: cx - rx, y: baseY + h, z: cz - rz }, m),
        projectPoint3D({ x: cx + rx, y: baseY + h, z: cz - rz }, m),
        projectPoint3D({ x: cx + rx, y: baseY + h, z: cz + rz }, m),
        projectPoint3D({ x: cx - rx, y: baseY + h, z: cz + rz }, m),
      ];
      const base = [
        projectPoint3D({ x: cx - rx, y: baseY, z: cz - rz }, m),
        projectPoint3D({ x: cx + rx, y: baseY, z: cz - rz }, m),
        projectPoint3D({ x: cx + rx, y: baseY, z: cz + rz }, m),
        projectPoint3D({ x: cx - rx, y: baseY, z: cz + rz }, m),
      ];
      drawPoly(ctx, base, undefined, hexToRgba(palette.dim, alpha * 0.7), 1);
      ctx.strokeStyle = ink;
      for (let i = 0; i < 4; i += 1) {
        if (base[i]!.visible && top[i]!.visible) {
          ctx.beginPath();
          ctx.moveTo(base[i]!.x, base[i]!.y);
          ctx.lineTo(top[i]!.x, top[i]!.y);
          ctx.stroke();
        }
      }
      drawPoly(ctx, top, hexToRgba(palette.ink, alpha * 0.24), bright, 1.3);
      break;
    }
    case "radiation": {
      const r = 0.36;
      const ring1: ProjectedPoint[] = [];
      const ring2: ProjectedPoint[] = [];
      const lift = 0.35 + 0.14 * pulse;
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        ring1.push(
          projectPoint3D(
            { x: cx + Math.cos(a) * r, y: baseY + 0.05, z: cz + Math.sin(a) * r },
            m,
          ),
        );
        ring2.push(
          projectPoint3D(
            { x: cx + Math.cos(a) * (r * 0.78), y: baseY + lift, z: cz + Math.sin(a) * (r * 0.78) },
            m,
          ),
        );
      }
      drawPoly(ctx, ring1, hexToRgba(palette.alert, alpha * 0.14), alert, 1.1);
      drawPoly(ctx, ring2, undefined, alert, 1.3);
      break;
    }
    case "rail": {
      const horiz = stamp.rotation === 0 || stamp.rotation === 180;
      ctx.strokeStyle = hexToRgba(palette.dim, alpha * 0.9);
      ctx.lineWidth = 1.4;
      if (horiz) {
        drawLine3D(ctx, { x: stamp.x, y: baseY + 0.03, z: cz - 0.24 }, { x: stamp.x + 1, y: baseY + 0.03, z: cz - 0.24 }, m);
        drawLine3D(ctx, { x: stamp.x, y: baseY + 0.03, z: cz + 0.24 }, { x: stamp.x + 1, y: baseY + 0.03, z: cz + 0.24 }, m);
        for (const ox of [0.2, 0.5, 0.8]) {
          drawLine3D(ctx, { x: stamp.x + ox, y: baseY + 0.02, z: cz - 0.3 }, { x: stamp.x + ox, y: baseY + 0.02, z: cz + 0.3 }, m);
        }
      } else {
        drawLine3D(ctx, { x: cx - 0.24, y: baseY + 0.03, z: stamp.y }, { x: cx - 0.24, y: baseY + 0.03, z: stamp.y + 1 }, m);
        drawLine3D(ctx, { x: cx + 0.24, y: baseY + 0.03, z: stamp.y }, { x: cx + 0.24, y: baseY + 0.03, z: stamp.y + 1 }, m);
      }
      break;
    }
    case "alarm": {
      const top = projectPoint3D({ x: cx, y: baseY + 0.85, z: cz }, m);
      const bot = projectPoint3D({ x: cx, y: baseY + 0.02, z: cz }, m);
      if (top.visible && bot.visible) {
        ctx.strokeStyle = alert;
        ctx.beginPath();
        ctx.moveTo(bot.x, bot.y);
        ctx.lineTo(top.x, top.y);
        ctx.stroke();
        ctx.fillStyle = alert;
        ctx.beginPath();
        ctx.arc(top.x, top.y, 3.2 + pulse * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "crate": {
      const h = 0.42;
      const r = 0.24;
      const top = [
        projectPoint3D({ x: cx - r, y: baseY + h, z: cz - r }, m),
        projectPoint3D({ x: cx + r, y: baseY + h, z: cz - r }, m),
        projectPoint3D({ x: cx + r, y: baseY + h, z: cz + r }, m),
        projectPoint3D({ x: cx - r, y: baseY + h, z: cz + r }, m),
      ];
      drawPoly(ctx, top, panel, ink, 1.1);
      ctx.strokeStyle = ink;
      drawLine3D(ctx, { x: cx - r, y: baseY, z: cz - r }, { x: cx - r, y: baseY + h, z: cz - r }, m);
      drawLine3D(ctx, { x: cx + r, y: baseY, z: cz + r }, { x: cx + r, y: baseY + h, z: cz + r }, m);
      break;
    }
    default: {
      const r = 0.28;
      const y = baseY + (stamp.kind === "camera" ? 0.65 : 0.16);
      const quad = [
        projectPoint3D({ x: cx - r, y, z: cz - r }, m),
        projectPoint3D({ x: cx + r, y, z: cz - r }, m),
        projectPoint3D({ x: cx + r, y, z: cz + r }, m),
        projectPoint3D({ x: cx - r, y, z: cz + r }, m),
      ];
      drawPoly(ctx, quad, hexToRgba(palette.ink, alpha * 0.12), ink, 1);
      if (stamp.kind === "camera") {
        ctx.strokeStyle = ink;
        drawLine3D(ctx, { x: cx, y: baseY, z: cz }, { x: cx, y, z: cz }, m);
      }
      break;
    }
  }
  ctx.restore();
}

function drawDoor3D(
  ctx: CanvasRenderingContext2D,
  door: BlueprintDoor,
  baseY: number,
  m: CameraMatrices,
  palette: BlueprintPalette,
  alpha: number,
  isSelected: boolean,
  isHovered: boolean,
  hitZones: Holo3DHitZones | null,
  floorId: string,
): void {
  const cx = door.x + 0.5;
  const cz = door.y + 0.5;
  const h = HOLO_WALL_HEIGHT;
  const color =
    door.state === "locked"
      ? palette.alert
      : isSelected || isHovered
        ? palette.bright
        : palette.ink;
  const stroke = hexToRgba(color, alpha);
  const fill = hexToRgba(
    door.state === "locked" ? palette.alert : palette.ink,
    alpha * (door.state === "open" ? 0.14 : 0.34),
  );

  const isH = door.orientation === "h";
  const pA: Vec3 = isH
    ? { x: door.x + 0.08, y: baseY, z: cz }
    : { x: cx, y: baseY, z: door.y + 0.08 };
  const pB: Vec3 = isH
    ? { x: door.x + 0.92, y: baseY, z: cz }
    : { x: cx, y: baseY, z: door.y + 0.92 };

  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = isSelected || isHovered ? 2.2 : 1.5;
  drawLine3D(ctx, pA, { ...pA, y: baseY + h }, m);
  drawLine3D(ctx, pB, { ...pB, y: baseY + h }, m);
  drawLine3D(ctx, { ...pA, y: baseY + h }, { ...pB, y: baseY + h }, m);

  const leafBottom = door.state === "open" ? baseY + h * 0.72 : baseY + 0.04;
  const leafTop = baseY + h * 0.96;
  const slabPts = [
    projectPoint3D({ ...pA, y: leafBottom }, m),
    projectPoint3D({ ...pB, y: leafBottom }, m),
    projectPoint3D({ ...pB, y: leafTop }, m),
    projectPoint3D({ ...pA, y: leafTop }, m),
  ];
  drawPoly(ctx, slabPts, fill, stroke, isSelected || isHovered ? 2 : 1.3);

  if (door.state !== "open") {
    drawLine3D(ctx, { ...pA, y: leafBottom }, { ...pB, y: leafTop }, m);
    if (door.state === "locked") {
      drawLine3D(ctx, { ...pB, y: leafBottom }, { ...pA, y: leafTop }, m);
    }
  } else {
    ctx.setLineDash([3, 3]);
    drawLine3D(ctx, pA, pB, m);
    ctx.setLineDash([]);
  }

  const centerProj = projectPoint3D({ x: cx, y: baseY + h * 0.52, z: cz }, m);
  if (hitZones && centerProj.visible) {
    hitZones.doors.push({
      door,
      floorId,
      sx: centerProj.x,
      sy: centerProj.y,
      radius: 15,
    });
  }
  ctx.restore();
}

function drawFloor3D(
  ctx: CanvasRenderingContext2D,
  decoded: DecodedHoloFloor,
  baseY: number,
  m: CameraMatrices,
  palette: BlueprintPalette,
  floorRole: "active" | "below" | "above",
  opts: Holo3DRenderOptions,
  hitZones: Holo3DHitZones,
  pulse: number,
  tabOnly = false,
): void {
  const { gridW, gridH, cellKind, doorMap, fogEdges, snapshot } = decoded;
  const isActive = floorRole === "active";
  const isAbove = floorRole === "above";
  const alpha = isActive ? 1 : isAbove ? 0.12 : 0.24;
  const wallH = HOLO_WALL_HEIGHT;

  if (tabOnly) {
    const plateAnchor = projectPoint3D({ x: -0.9, y: baseY + 0.4, z: gridH * 0.5 }, m);
    if (plateAnchor.visible) {
      ctx.save();
      const tagText = `[${snapshot.header.code}] ${snapshot.header.title}`;
      ctx.font = '700 10px "JetBrains Mono", "Courier New", monospace';
      const tw = ctx.measureText(tagText).width;
      const bw = tw + 14;
      const bh = 18;
      const bx = plateAnchor.x - bw * 0.5;
      const by = plateAnchor.y - bh * 0.5;
      ctx.fillStyle = hexToRgba(palette.panel, 0.85);
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = palette.dim;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = palette.ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tagText, plateAnchor.x, plateAnchor.y + 0.5);
      ctx.restore();
      hitZones.floorTabs.push({
        floorId: snapshot.header.id,
        x: bx,
        y: by,
        w: bw,
        h: bh,
      });
    }
    return;
  }

  ctx.save();
  const outer = [
    projectPoint3D({ x: 0, y: baseY, z: 0 }, m),
    projectPoint3D({ x: gridW, y: baseY, z: 0 }, m),
    projectPoint3D({ x: gridW, y: baseY, z: gridH }, m),
    projectPoint3D({ x: 0, y: baseY, z: gridH }, m),
  ];
  drawPoly(
    ctx,
    outer,
    isActive ? hexToRgba(palette.bg, 0.45) : undefined,
    hexToRgba(palette.gridLine, isActive ? 0.9 : isAbove ? 0.2 : 0.42),
    1,
  );

  if (!isAbove) {
    const gridStep = gridW > 64 ? 8 : 4;
    ctx.strokeStyle = hexToRgba(palette.gridLine, isActive ? 0.55 : 0.2);
    ctx.lineWidth = 0.8;
    for (let gx = gridStep; gx < gridW; gx += gridStep) {
      drawLine3D(ctx, { x: gx, y: baseY, z: 0 }, { x: gx, y: baseY, z: gridH }, m);
    }
    for (let gz = gridStep; gz < gridH; gz += gridStep) {
      drawLine3D(ctx, { x: 0, y: baseY, z: gz }, { x: gridW, y: baseY, z: gz }, m);
    }
  }
  ctx.restore();

  if (!isAbove) {
    const brightFloorFill = hexToRgba(palette.ink, isActive ? 0.11 : 0.04);
    const dimFloorFill = hexToRgba(palette.dim, isActive ? 0.05 : 0.02);
    const floorStroke = hexToRgba(palette.gridLine, isActive ? 0.72 : 0.2);
    for (let y = 0; y < gridH; y += 1) {
      for (let x = 0; x < gridW; x += 1) {
        const k = cellKind[y * gridW + x];
        if (k !== 1 && k !== 2) continue;
        const pts = [
          projectPoint3D({ x, y: baseY, z: y }, m),
          projectPoint3D({ x: x + 1, y: baseY, z: y }, m),
          projectPoint3D({ x: x + 1, y: baseY, z: y + 1 }, m),
          projectPoint3D({ x, y: baseY, z: y + 1 }, m),
        ];
        drawPoly(
          ctx,
          pts,
          k === 1 ? brightFloorFill : dimFloorFill,
          isActive ? floorStroke : undefined,
          0.6,
        );
      }
    }
  }

  if (isActive && opts.hoveredCell) {
    const hx = opts.hoveredCell.x;
    const hz = opts.hoveredCell.y;
    if (hx >= 0 && hx < gridW && hz >= 0 && hz < gridH) {
      const hk = cellKind[hz * gridW + hx];
      const validMove = hk === 1 || (!opts.fogEnforced && hk === 2);
      const pts = [
        projectPoint3D({ x: hx, y: baseY + 0.03, z: hz }, m),
        projectPoint3D({ x: hx + 1, y: baseY + 0.03, z: hz }, m),
        projectPoint3D({ x: hx + 1, y: baseY + 0.03, z: hz + 1 }, m),
        projectPoint3D({ x: hx, y: baseY + 0.03, z: hz + 1 }, m),
      ];
      drawPoly(
        ctx,
        pts,
        hexToRgba(validMove ? palette.bright : palette.alert, 0.24),
        hexToRgba(validMove ? palette.bright : palette.alert, 0.92),
        1.6,
      );
    }
  }

  if (fogEdges.length > 0) {
    ctx.save();
    ctx.strokeStyle = hexToRgba(palette.dim, alpha * 0.85);
    ctx.fillStyle = hexToRgba(palette.fogHatch, alpha * 0.22);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    for (const edge of fogEdges) {
      const pts = [
        projectPoint3D({ x: edge.x1, y: baseY, z: edge.z1 }, m),
        projectPoint3D({ x: edge.x2, y: baseY, z: edge.z2 }, m),
        projectPoint3D({ x: edge.x2, y: baseY + wallH * 0.75, z: edge.z2 }, m),
        projectPoint3D({ x: edge.x1, y: baseY + wallH * 0.75, z: edge.z1 }, m),
      ];
      drawPoly(ctx, pts, ctx.fillStyle, ctx.strokeStyle, 1.1);
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  const xOrder = buildBackToFrontOrder(gridW, m.camPos.x);
  const zOrder = buildBackToFrontOrder(gridH, m.camPos.z);
  const isWallAt = (x: number, y: number): boolean => {
    if (x < 0 || x >= gridW || y < 0 || y >= gridH) return false;
    const k = cellKind[y * gridW + x];
    return k === 3 || k === 4;
  };

  const sideFillX = hexToRgba(palette.panel, isActive ? 0.92 : 0.35);
  const sideFillZ = hexToRgba(palette.bg, isActive ? 0.94 : 0.35);
  const topFillBright = hexToRgba(palette.panel, isActive ? 0.96 : 0.42);
  const topFillDim = hexToRgba(palette.bg, isActive ? 0.72 : 0.25);
  const edgeBright = hexToRgba(palette.ink, isActive ? 0.95 : 0.42);
  const edgeDim = hexToRgba(palette.dim, isActive ? 0.48 : 0.22);
  const vertEdgeBright = hexToRgba(palette.dim, isActive ? 0.78 : 0.3);

  const camAboveTop = m.camPos.y > baseY + wallH;

  for (const z of zOrder) {
    for (const x of xOrder) {
      const k = cellKind[z * gridW + x];
      if (k === 5) {
        const door = doorMap.get(`${x},${z}`);
        if (door) {
          const isSel =
            isActive &&
            opts.selection?.kind === "door" &&
            opts.selection.id === door.id;
          const isHov = isActive && opts.hoveredDoorId === door.id;
          drawDoor3D(
            ctx,
            door,
            baseY,
            m,
            palette,
            alpha,
            isSel,
            isHov,
            isActive ? hitZones : null,
            snapshot.header.id,
          );
        }
        continue;
      }
      if (k !== 3 && k !== 4) continue;

      const isBrightWall = k === 3;
      const edgeStroke = isBrightWall ? edgeBright : edgeDim;
      const y0 = baseY;
      const y1 = baseY + wallH;

      const b00 = projectPoint3D({ x, y: y0, z }, m);
      const b10 = projectPoint3D({ x: x + 1, y: y0, z }, m);
      const b11 = projectPoint3D({ x: x + 1, y: y0, z: z + 1 }, m);
      const b01 = projectPoint3D({ x, y: y0, z: z + 1 }, m);
      const t00 = projectPoint3D({ x, y: y1, z }, m);
      const t10 = projectPoint3D({ x: x + 1, y: y1, z }, m);
      const t11 = projectPoint3D({ x: x + 1, y: y1, z: z + 1 }, m);
      const t01 = projectPoint3D({ x, y: y1, z: z + 1 }, m);

      if (!t00.visible || !t10.visible || !t11.visible || !t01.visible) continue;

      const wN = isWallAt(x, z - 1);
      const wS = isWallAt(x, z + 1);
      const wW = isWallAt(x - 1, z);
      const wE = isWallAt(x + 1, z);

      if (!wN && m.camPos.z < z) {
        drawPoly(ctx, [b00, b10, t10, t00], sideFillZ, undefined);
      }
      if (!wS && m.camPos.z > z + 1) {
        drawPoly(ctx, [b01, b11, t11, t01], sideFillZ, undefined);
      }
      if (!wW && m.camPos.x < x) {
        drawPoly(ctx, [b00, b01, t01, t00], sideFillX, undefined);
      }
      if (!wE && m.camPos.x > x + 1) {
        drawPoly(ctx, [b10, b11, t11, t10], sideFillX, undefined);
      }

      if (camAboveTop) {
        drawPoly(
          ctx,
          [t00, t10, t11, t01],
          isBrightWall ? topFillBright : topFillDim,
          undefined,
        );
      }

      ctx.strokeStyle = edgeStroke;
      ctx.lineWidth = isActive ? (isBrightWall ? 1.35 : 0.85) : 0.8;
      ctx.beginPath();
      if (!wN) {
        ctx.moveTo(t00.x, t00.y);
        ctx.lineTo(t10.x, t10.y);
      }
      if (!wS) {
        ctx.moveTo(t01.x, t01.y);
        ctx.lineTo(t11.x, t11.y);
      }
      if (!wW) {
        ctx.moveTo(t00.x, t00.y);
        ctx.lineTo(t01.x, t01.y);
      }
      if (!wE) {
        ctx.moveTo(t10.x, t10.y);
        ctx.lineTo(t11.x, t11.y);
      }
      ctx.stroke();

      ctx.strokeStyle = isBrightWall ? vertEdgeBright : edgeDim;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (!wN && !wW && b00.visible) {
        ctx.moveTo(b00.x, b00.y);
        ctx.lineTo(t00.x, t00.y);
      }
      if (!wN && !wE && b10.visible) {
        ctx.moveTo(b10.x, b10.y);
        ctx.lineTo(t10.x, t10.y);
      }
      if (!wS && !wW && b01.visible) {
        ctx.moveTo(b01.x, b01.y);
        ctx.lineTo(t01.x, t01.y);
      }
      if (!wS && !wE && b11.visible) {
        ctx.moveTo(b11.x, b11.y);
        ctx.lineTo(t11.x, t11.y);
      }
      ctx.stroke();
    }
  }

  for (const stamp of snapshot.stamps) {
    if (stamp.x < 0 || stamp.x >= gridW || stamp.y < 0 || stamp.y >= gridH) continue;
    const k = cellKind[stamp.y * gridW + stamp.x];
    if (opts.fogEnforced && k !== 1) continue;
    drawStamp3D(ctx, stamp, baseY, m, palette, alpha, pulse);
  }

  if (isActive) {
    ctx.save();
    ctx.font = '600 10px "JetBrains Mono", "Courier New", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const label of snapshot.labels) {
      const lx = Math.floor(label.x);
      const ly = Math.floor(label.y);
      if (lx < 0 || lx >= gridW || ly < 0 || ly >= gridH) continue;
      if (opts.fogEnforced && cellKind[ly * gridW + lx] !== 1) continue;
      if (label.noteId) {
        const isSelected =
          opts.selection?.kind === "label" && opts.selection.id === label.id;
        const isHovered = opts.hoveredNotePinId === label.id;
        const wx = label.x;
        const wz = label.y;
        const bot = projectPoint3D({ x: wx, y: baseY + 0.08, z: wz }, m);
        const top = projectPoint3D(
          { x: wx, y: baseY + HOLO_WALL_HEIGHT * (isHovered || isSelected ? 1.05 : 0.9), z: wz },
          m,
        );
        if (bot.visible && top.visible) {
          const beaconColor = isHovered || isSelected ? palette.bright : palette.ink;
          ctx.strokeStyle = hexToRgba(beaconColor, 0.9);
          ctx.lineWidth = isHovered || isSelected ? 2 : 1.4;
          ctx.beginPath();
          ctx.moveTo(bot.x, bot.y);
          ctx.lineTo(top.x, top.y);
          ctx.stroke();

          const r = isHovered || isSelected ? 9.5 : 7.5;
          ctx.fillStyle = hexToRgba(palette.panel, 0.94);
          ctx.strokeStyle = beaconColor;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(top.x, top.y - r);
          ctx.lineTo(top.x + r, top.y);
          ctx.lineTo(top.x, top.y + r);
          ctx.lineTo(top.x - r, top.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          hitZones.notePins.push({
            label,
            floorId: snapshot.header.id,
            sx: top.x,
            sy: top.y,
            radius: 16,
          });
        }
        continue;
      }
      const p = projectPoint3D(
        { x: label.x + 0.5, y: baseY + 0.14, z: label.y + 0.5 },
        m,
      );
      if (!p.visible) continue;
      const padX = 5;
      const tw = ctx.measureText(label.text).width;
      ctx.fillStyle = hexToRgba(palette.bg, 0.78);
      ctx.fillRect(p.x - tw * 0.5 - padX, p.y - 7, tw + padX * 2, 14);
      ctx.strokeStyle = hexToRgba(palette.dim, 0.65);
      ctx.lineWidth = 0.8;
      ctx.strokeRect(p.x - tw * 0.5 - padX, p.y - 7, tw + padX * 2, 14);
      ctx.fillStyle = label.size === "md" ? palette.bright : palette.ink;
      ctx.fillText(label.text, p.x, p.y + 0.5);
    }
    ctx.restore();
  }

  const visibleTokens = snapshot.tokens.filter((tok) => {
    if (opts.fogEnforced && tok.isHidden) return false;
    if (opts.fogEnforced) {
      const tx = Math.floor(tok.x);
      const ty = Math.floor(tok.y);
      if (tx < 0 || tx >= gridW || ty < 0 || ty >= gridH) return false;
      if (cellKind[ty * gridW + tx] !== 1) return false;
    }
    return true;
  });

  for (const tok of visibleTokens) {
    const preview = opts.dragPreviews[tok.id];
    const tx = (preview && preview.floorId === snapshot.header.id ? preview.x : tok.x) + 0.5;
    const tz = (preview && preview.floorId === snapshot.header.id ? preview.y : tok.y) + 0.5;
    const isSelected = isActive && opts.selectedTokenId === tok.id;

    const tokColor =
      tok.kind === "threat"
        ? palette.alert
        : tok.kind === "objective"
          ? palette.bright
          : tok.kind === "pc"
            ? palette.ink
            : palette.dim;

    const ringPts: ProjectedPoint[] = [];
    const r = isSelected ? 0.42 + pulse * 0.08 : 0.34;
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      ringPts.push(
        projectPoint3D(
          { x: tx + Math.cos(a) * r, y: baseY + 0.06, z: tz + Math.sin(a) * r },
          m,
        ),
      );
    }
    drawPoly(
      ctx,
      ringPts,
      hexToRgba(tokColor, alpha * (isSelected ? 0.35 : 0.2)),
      hexToRgba(tokColor, alpha * 0.96),
      isSelected ? 2 : 1.3,
    );

    const beamH = HOLO_WALL_HEIGHT * (isSelected ? 1.55 : 1.25);
    const bot = projectPoint3D({ x: tx, y: baseY + 0.08, z: tz }, m);
    const top = projectPoint3D({ x: tx, y: baseY + beamH, z: tz }, m);
    if (bot.visible && top.visible) {
      ctx.save();
      ctx.strokeStyle = hexToRgba(tokColor, alpha * 0.9);
      ctx.lineWidth = isSelected ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(bot.x, bot.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();

      const badgeR = isSelected ? 13 : 11;
      ctx.fillStyle = hexToRgba(palette.bg, isActive ? 0.94 : 0.65);
      ctx.beginPath();
      ctx.arc(top.x, top.y, badgeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(isSelected ? palette.bright : tokColor, alpha);
      ctx.lineWidth = isSelected ? 2.2 : 1.4;
      ctx.stroke();

      ctx.font = '700 10px "JetBrains Mono", "Courier New", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = hexToRgba(isSelected ? palette.bright : tokColor, alpha);
      ctx.fillText(tok.glyph || tok.label.slice(0, 2) || "?", top.x, top.y + 0.5);

      if (isActive && tok.label) {
        ctx.font = '600 9px "JetBrains Mono", "Courier New", monospace';
        ctx.fillStyle = hexToRgba(palette.bright, 0.9);
        ctx.fillText(tok.label, top.x, top.y - badgeR - 7);
      }

      if (isActive) {
        hitZones.tokens.push({
          token: tok,
          floorId: snapshot.header.id,
          sx: top.x,
          sy: top.y,
          radius: badgeR + 6,
        });
        hitZones.tokens.push({
          token: tok,
          floorId: snapshot.header.id,
          sx: bot.x,
          sy: bot.y,
          radius: 13,
        });
      }
      ctx.restore();
    }

    if (isSelected && opts.hoveredCell) {
      const hx = opts.hoveredCell.x;
      const hz = opts.hoveredCell.y;
      if (hx >= 0 && hx < gridW && hz >= 0 && hz < gridH) {
        const hk = cellKind[hz * gridW + hx];
        if (hk === 1 || (!opts.fogEnforced && hk === 2)) {
          ctx.save();
          ctx.strokeStyle = hexToRgba(palette.bright, 0.85);
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          drawLine3D(
            ctx,
            { x: tx, y: baseY + 0.35, z: tz },
            { x: hx + 0.5, y: baseY + 0.35, z: hz + 0.5 },
            m,
          );
          ctx.setLineDash([]);
          ctx.restore();
        }
      }
    }
  }

  if (isActive) {
    for (const ping of opts.pings) {
      if (ping.floorId !== snapshot.header.id) continue;
      const ttl = Math.max(1, ping.expiresAt - ping.createdAt);
      const prog = Math.max(0, Math.min(1, (opts.nowMs - ping.createdAt) / ttl));
      const r = 0.4 + prog * 3.2;
      const pAlpha = (1 - prog) * 0.95;
      const pts: ProjectedPoint[] = [];
      for (let i = 0; i < 18; i += 1) {
        const a = (i / 18) * Math.PI * 2;
        pts.push(
          projectPoint3D(
            {
              x: ping.x + 0.5 + Math.cos(a) * r,
              y: baseY + 0.12 + prog * 0.3,
              z: ping.y + 0.5 + Math.sin(a) * r,
            },
            m,
          ),
        );
      }
      drawPoly(ctx, pts, undefined, hexToRgba(palette.bright, pAlpha), 2);
    }
  }

  const plateAnchor = projectPoint3D({ x: -0.9, y: baseY + 0.4, z: gridH * 0.5 }, m);
  if (plateAnchor.visible) {
    ctx.save();
    const tagText = `[${snapshot.header.code}] ${snapshot.header.title}`;
    ctx.font = '700 10px "JetBrains Mono", "Courier New", monospace';
    const tw = ctx.measureText(tagText).width;
    const bw = tw + 14;
    const bh = 18;
    const bx = plateAnchor.x - bw * 0.5;
    const by = plateAnchor.y - bh * 0.5;
    ctx.fillStyle = isActive
      ? hexToRgba(palette.ink, 0.9)
      : hexToRgba(palette.panel, 0.85);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = isActive ? palette.bright : palette.dim;
    ctx.lineWidth = isActive ? 1.4 : 1;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = isActive ? palette.bg : palette.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, plateAnchor.x, plateAnchor.y + 0.5);
    ctx.restore();
    hitZones.floorTabs.push({
      floorId: snapshot.header.id,
      x: bx,
      y: by,
      w: bw,
      h: bh,
    });
  }
}

export function renderHolo3DScene(
  ctx: CanvasRenderingContext2D,
  opts: Holo3DRenderOptions,
): { matrices: CameraMatrices; hitZones: Holo3DHitZones; activeBaseY: number } {
  const { width, height, palette, activeFloor, stackFloors, multiFloorXray } = opts;
  const stackMode = opts.stackMode ?? (multiFloorXray ? "all" : "off");
  const matrices = computeCameraMatrices(opts.camera, width, height);
  const hitZones: Holo3DHitZones = { tokens: [], notePins: [], doors: [], floorTabs: [] };

  ctx.save();
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);
  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    20,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.65,
  );
  grad.addColorStop(0, hexToRgba(palette.ink, 0.08));
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  const floorsToDraw =
    stackMode !== "off" && stackFloors.length > 1
      ? stackFloors
      : [activeFloor];

  const activeIdx = Math.max(
    0,
    floorsToDraw.findIndex((f) => f.header.id === activeFloor.header.id),
  );

  const floorEntries = floorsToDraw.map((snap, idx) => ({
    snap,
    decoded: decodeHoloFloor(snap, opts.fogEnforced),
    baseY: (activeIdx - idx) * HOLO_FLOOR_SPACING,
    isActive: snap.header.id === activeFloor.header.id,
    floorRole: (snap.header.id === activeFloor.header.id
      ? "active"
      : idx < activeIdx
        ? "above"
        : "below") as "active" | "below" | "above",
    tabOnly: stackMode === "below" && idx < activeIdx,
  }));

  floorEntries.sort((a, b) => {
    const da = Math.abs(matrices.camPos.y - a.baseY);
    const db = Math.abs(matrices.camPos.y - b.baseY);
    return db - da;
  });

  const pulse = 0.5 + 0.5 * Math.sin(opts.nowMs * 0.006);

  const visibleGeomEntries = floorEntries.filter((e) => !e.tabOnly);
  if (stackMode !== "off" && visibleGeomEntries.length > 1) {
    const orderedByY = [...visibleGeomEntries].sort((a, b) => b.baseY - a.baseY);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.3;
    for (let i = 0; i < orderedByY.length - 1; i += 1) {
      const upper = orderedByY[i]!;
      const lower = orderedByY[i + 1]!;
      const upperShafts = upper.snap.stamps.filter(
        (s) => s.kind === "elevator" || s.kind === "stairs",
      );
      const lowerShafts = lower.snap.stamps.filter(
        (s) => s.kind === "elevator" || s.kind === "stairs",
      );
      for (const us of upperShafts) {
        const match = lowerShafts.find(
          (ls) =>
            ls.kind === us.kind &&
            Math.abs(ls.x - us.x) <= 1 &&
            Math.abs(ls.y - us.y) <= 1,
        );
        if (!match) continue;
        ctx.strokeStyle = hexToRgba(
          us.kind === "elevator" ? palette.bright : palette.ink,
          0.62,
        );
        drawLine3D(
          ctx,
          { x: us.x + 0.5, y: upper.baseY, z: us.y + 0.5 },
          { x: match.x + 0.5, y: lower.baseY + HOLO_WALL_HEIGHT * 0.9, z: match.y + 0.5 },
          matrices,
        );
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  for (const entry of floorEntries) {
    drawFloor3D(
      ctx,
      entry.decoded,
      entry.baseY,
      matrices,
      palette,
      entry.floorRole,
      opts,
      hitZones,
      pulse,
      entry.tabOnly,
    );
  }

  ctx.save();
  ctx.font = '600 10px "JetBrains Mono", "Courier New", monospace';
  ctx.fillStyle = hexToRgba(palette.dim, 0.85);
  ctx.textAlign = "left";
  ctx.fillText(
    `HOLO-3D // YAW ${Math.round(((opts.camera.yaw * 180) / Math.PI) % 360)}° · PITCH ${Math.round((opts.camera.pitch * 180) / Math.PI)}°${stackMode !== "off" && floorEntries.length > 1 ? ` · STACK ${floorEntries.length}F` : ""}`,
    14,
    height - 14,
  );
  ctx.restore();

  return { matrices, hitZones, activeBaseY: 0 };
}

export function hitTestHolo3D(
  sx: number,
  sy: number,
  activeFloor: BlueprintFloorSnapshot,
  fogEnforced: boolean,
  matrices: CameraMatrices,
  hitZones: Holo3DHitZones,
  activeBaseY = 0,
): Holo3DHitResult {
  for (const tab of hitZones.floorTabs) {
    if (sx >= tab.x && sx <= tab.x + tab.w && sy >= tab.y && sy <= tab.y + tab.h) {
      return { kind: "floor_tab", floorId: tab.floorId };
    }
  }

  let bestToken: { token: BlueprintToken; floorId: string; dist: number } | null = null;
  for (const t of hitZones.tokens) {
    const d = Math.hypot(sx - t.sx, sy - t.sy);
    if (d <= t.radius && (!bestToken || d < bestToken.dist)) {
      bestToken = { token: t.token, floorId: t.floorId, dist: d };
    }
  }
  if (bestToken) {
    return { kind: "token", token: bestToken.token, floorId: bestToken.floorId };
  }

  let bestPin: { label: BlueprintLabel; floorId: string; dist: number } | null = null;
  for (const pItem of hitZones.notePins) {
    const d = Math.hypot(sx - pItem.sx, sy - pItem.sy);
    if (d <= pItem.radius && (!bestPin || d < bestPin.dist)) {
      bestPin = { label: pItem.label, floorId: pItem.floorId, dist: d };
    }
  }
  if (bestPin) {
    return { kind: "note_pin", label: bestPin.label, floorId: bestPin.floorId };
  }

  let bestDoor: { door: BlueprintDoor; floorId: string; dist: number } | null = null;
  for (const dItem of hitZones.doors) {
    const d = Math.hypot(sx - dItem.sx, sy - dItem.sy);
    if (d <= dItem.radius && (!bestDoor || d < bestDoor.dist)) {
      bestDoor = { door: dItem.door, floorId: dItem.floorId, dist: d };
    }
  }
  if (bestDoor) {
    return { kind: "door", door: bestDoor.door, floorId: bestDoor.floorId };
  }

  const pt = screenToHorizontalPlane(sx, sy, activeBaseY, matrices);
  if (!pt) return null;
  const gx = Math.floor(pt.x);
  const gy = Math.floor(pt.z);
  const { gridW, gridH } = activeFloor.header;
  if (gx < 0 || gx >= gridW || gy < 0 || gy >= gridH) return null;
  const walk = decodeBitsetBase64(activeFloor.walkableBitsB64, gridW, gridH);
  const rev = decodeBitsetBase64(activeFloor.revealedBitsB64, gridW, gridH);
  const walkable = getGridBit(walk, gridW, gridH, gx, gy) === 1;
  const revealed = getGridBit(rev, gridW, gridH, gx, gy) === 1;
  if (fogEnforced && !revealed) {
    return { kind: "cell", x: gx, y: gy, walkable: false, revealed: false };
  }
  return { kind: "cell", x: gx, y: gy, walkable, revealed };
}
