import { isValidDoorSlot, pruneOrphanDoors } from "./autoTileKernel.ts";
import {
  createEmptyBitset,
  encodeBitsetBase64,
  fillRectBits,
  getGridBit,
  setGridBit,
} from "./bitset.ts";
import {
  BLUEPRINT_GRID_MAX_H,
  BLUEPRINT_GRID_MAX_W,
  BLUEPRINT_GRID_MIN_H,
  BLUEPRINT_GRID_MIN_W,
  BLUEPRINT_MAX_DOORS,
  BLUEPRINT_MAX_LABELS,
  BLUEPRINT_MAX_STAMPS,
  type BlueprintDoor,
  type BlueprintDoorState,
  type BlueprintFloorBodyPayload,
  type BlueprintLabel,
  type BlueprintRotation,
  type BlueprintStamp,
  type BlueprintStampKind,
} from "./types.ts";

export type ProceduralTemplateId = "bunker" | "subway" | "station" | "complex";
export type ProceduralDensity = "low" | "medium" | "high";
export type ProceduralRevealMode = "all" | "entry" | "none";

export interface ProceduralGeneratorOptions {
  template: ProceduralTemplateId;
  gridW: number;
  gridH: number;
  seed: string;
  density: ProceduralDensity;
  symmetric: boolean;
  includeDoors: boolean;
  includeStamps: boolean;
  includeLabels: boolean;
  revealMode: ProceduralRevealMode;
}

export interface GeneratedFloorResult {
  code: string;
  title: string;
  gridW: number;
  gridH: number;
  body: BlueprintFloorBodyPayload;
  entryCell: { x: number; y: number };
  shaftCells: Array<{ x: number; y: number; kind: "elevator" | "stairs" }>;
}

export interface ProceduralTemplateMeta {
  id: ProceduralTemplateId;
  label: string;
  code: string;
  summary: string;
  multiFloor: boolean;
  defaultSymmetric: boolean;
}

export const PROCEDURAL_TEMPLATES: ProceduralTemplateMeta[] = [
  {
    id: "bunker",
    label: "地下掩体",
    code: "BKR",
    summary: "防爆隔间 + 气闸通道 + 动力/监控侧室",
    multiFloor: false,
    defaultSymmetric: false,
  },
  {
    id: "subway",
    label: "地铁枢纽",
    code: "MTR",
    summary: "中轴铁轨隧道 + 立柱站台 + 两侧检修廊",
    multiFloor: false,
    defaultSymmetric: true,
  },
  {
    id: "station",
    label: "舰船/空间站",
    code: "ORB",
    summary: "对称舰体轮廓 + 环形走廊 + 中央反应堆",
    multiFloor: false,
    defaultSymmetric: true,
  },
  {
    id: "complex",
    label: "多层联动设施",
    code: "CPLX",
    summary: "一次生成 B1–B3，电梯井与楼梯上下垂直对齐",
    multiFloor: true,
    defaultSymmetric: false,
  },
];

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  tag?: string;
}

class SeededRng {
  private state: number;

  constructor(seedText: string) {
    let h = 2166136261 >>> 0;
    const text = seedText.trim() || "VEIL-01";
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    this.state = h >>> 0 || 0x9e3779b9;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(min: number, max: number): number {
    if (max <= min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)]!;
  }
}

export function randomSeedCode(prefix = "SEC"): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${num}`;
}

function clampGrid(gridW: number, gridH: number): { gridW: number; gridH: number } {
  return {
    gridW: Math.max(
      BLUEPRINT_GRID_MIN_W,
      Math.min(BLUEPRINT_GRID_MAX_W, Math.round(gridW)),
    ),
    gridH: Math.max(
      BLUEPRINT_GRID_MIN_H,
      Math.min(BLUEPRINT_GRID_MAX_H, Math.round(gridH)),
    ),
  };
}

function rectWidth(r: Rect): number {
  return r.x1 - r.x0 + 1;
}

function rectHeight(r: Rect): number {
  return r.y1 - r.y0 + 1;
}

function rectCenter(r: Rect): { x: number; y: number } {
  return {
    x: Math.floor((r.x0 + r.x1) / 2),
    y: Math.floor((r.y0 + r.y1) / 2),
  };
}

function carveRect(
  walk: Uint8Array,
  gridW: number,
  gridH: number,
  r: Rect,
  value: 0 | 1 = 1,
): void {
  const x0 = Math.max(1, Math.min(gridW - 2, r.x0));
  const y0 = Math.max(1, Math.min(gridH - 2, r.y0));
  const x1 = Math.max(1, Math.min(gridW - 2, r.x1));
  const y1 = Math.max(1, Math.min(gridH - 2, r.y1));
  if (x1 < x0 || y1 < y0) return;
  fillRectBits(walk, gridW, gridH, x0, y0, x1, y1, value);
}

function mirrorWalkableHorizontally(
  walk: Uint8Array,
  gridW: number,
  gridH: number,
): void {
  const mid = Math.floor(gridW / 2);
  for (let y = 1; y < gridH - 1; y += 1) {
    for (let x = 1; x < mid; x += 1) {
      const bit = getGridBit(walk, gridW, gridH, x, y);
      setGridBit(walk, gridW, gridH, gridW - 1 - x, y, bit);
    }
  }
}

interface FloorBuilder {
  gridW: number;
  gridH: number;
  walk: Uint8Array;
  doors: BlueprintDoor[];
  stamps: BlueprintStamp[];
  labels: BlueprintLabel[];
  doorCells: Set<string>;
  stampCells: Set<string>;
  labelCells: Set<string>;
  idSeq: number;
}

function createBuilder(gridW: number, gridH: number): FloorBuilder {
  return {
    gridW,
    gridH,
    walk: createEmptyBitset(gridW, gridH),
    doors: [],
    stamps: [],
    labels: [],
    doorCells: new Set<string>(),
    stampCells: new Set<string>(),
    labelCells: new Set<string>(),
    idSeq: 1,
  };
}

function tryAddDoor(
  b: FloorBuilder,
  x: number,
  y: number,
  state: BlueprintDoorState,
): boolean {
  if (b.doors.length >= BLUEPRINT_MAX_DOORS) return false;
  const key = `${x},${y}`;
  if (b.doorCells.has(key)) return false;
  const orient = isValidDoorSlot(b.gridW, b.gridH, b.walk, x, y);
  if (!orient) return false;
  b.doorCells.add(key);
  b.doors.push({
    id: `gen-door-${b.idSeq++}`,
    x,
    y,
    orientation: orient,
    state,
  });
  return true;
}

function tryAddStamp(
  b: FloorBuilder,
  kind: BlueprintStampKind,
  x: number,
  y: number,
  rotation: BlueprintRotation = 0,
): boolean {
  if (b.stamps.length >= BLUEPRINT_MAX_STAMPS) return false;
  if (x < 1 || x >= b.gridW - 1 || y < 1 || y >= b.gridH - 1) return false;
  if (getGridBit(b.walk, b.gridW, b.gridH, x, y) !== 1) return false;
  const key = `${x},${y}`;
  if (b.stampCells.has(key)) return false;
  b.stampCells.add(key);
  b.stamps.push({
    id: `gen-stamp-${b.idSeq++}`,
    kind,
    x,
    y,
    rotation,
  });
  return true;
}

function tryAddLabel(
  b: FloorBuilder,
  text: string,
  x: number,
  y: number,
  size: "sm" | "md" = "sm",
): boolean {
  if (b.labels.length >= BLUEPRINT_MAX_LABELS) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (x < 1 || x >= b.gridW - 1 || y < 1 || y >= b.gridH - 1) return false;
  if (getGridBit(b.walk, b.gridW, b.gridH, x, y) !== 1) return false;
  const key = `${x},${y}`;
  if (b.labelCells.has(key)) return false;
  b.labelCells.add(key);
  b.labels.push({
    id: `gen-lbl-${b.idSeq++}`,
    text: trimmed,
    x,
    y,
    size,
  });
  return true;
}

function findWalkableNear(
  walk: Uint8Array,
  gridW: number,
  gridH: number,
  cx: number,
  cy: number,
  maxRadius = 6,
): { x: number; y: number } | null {
  for (let r = 0; r <= maxRadius; r += 1) {
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (
          nx >= 1 &&
          nx < gridW - 1 &&
          ny >= 1 &&
          ny < gridH - 1 &&
          getGridBit(walk, gridW, gridH, nx, ny) === 1
        ) {
          return { x: nx, y: ny };
        }
      }
    }
  }
  return null;
}

function buildRevealBitset(
  walk: Uint8Array,
  gridW: number,
  gridH: number,
  mode: ProceduralRevealMode,
  entryRect: Rect,
): Uint8Array {
  const rev = createEmptyBitset(gridW, gridH);
  if (mode === "none") return rev;
  if (mode === "all") {
    fillRectBits(rev, gridW, gridH, 0, 0, gridW - 1, gridH - 1, 1);
    return rev;
  }
  fillRectBits(
    rev,
    gridW,
    gridH,
    Math.max(0, entryRect.x0 - 1),
    Math.max(0, entryRect.y0 - 1),
    Math.min(gridW - 1, entryRect.x1 + 1),
    Math.min(gridH - 1, entryRect.y1 + 1),
    1,
  );
  const c = rectCenter(entryRect);
  const hit = findWalkableNear(walk, gridW, gridH, c.x, c.y, 4);
  if (hit) {
    fillRectBits(
      rev,
      gridW,
      gridH,
      Math.max(0, hit.x - 2),
      Math.max(0, hit.y - 2),
      Math.min(gridW - 1, hit.x + 2),
      Math.min(gridH - 1, hit.y + 2),
      1,
    );
  }
  return rev;
}

function ensureConnectivity(
  b: FloorBuilder,
  rng: SeededRng,
  includeDoors: boolean,
): void {
  const { gridW, gridH, walk } = b;
  const total = gridW * gridH;

  const labelComponents = (): { comp: Int32Array; count: number } => {
    const comp = new Int32Array(total).fill(-1);
    let count = 0;
    const doorSet = new Set(b.doors.map((d) => `${d.x},${d.y}`));
    const queue = new Int32Array(total);
    for (let y = 1; y < gridH - 1; y += 1) {
      for (let x = 1; x < gridW - 1; x += 1) {
        const idx = y * gridW + x;
        if (comp[idx] !== -1) continue;
        if (getGridBit(walk, gridW, gridH, x, y) !== 1) continue;
        let head = 0;
        let tail = 0;
        comp[idx] = count;
        queue[tail++] = idx;
        while (head < tail) {
          const cur = queue[head++]!;
          const cx = cur % gridW;
          const cy = (cur - cx) / gridW;
          const dirs: Array<[number, number]> = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          for (const [dx, dy] of dirs) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 1 || nx >= gridW - 1 || ny < 1 || ny >= gridH - 1) continue;
            const nIdx = ny * gridW + nx;
            if (comp[nIdx] !== -1) continue;
            if (getGridBit(walk, gridW, gridH, nx, ny) === 1) {
              comp[nIdx] = count;
              queue[tail++] = nIdx;
            } else if (doorSet.has(`${nx},${ny}`)) {
              const bx = nx + dx;
              const by = ny + dy;
              if (
                bx >= 1 &&
                bx < gridW - 1 &&
                by >= 1 &&
                by < gridH - 1 &&
                getGridBit(walk, gridW, gridH, bx, by) === 1
              ) {
                const bIdx = by * gridW + bx;
                if (comp[bIdx] === -1) {
                  comp[bIdx] = count;
                  queue[tail++] = bIdx;
                }
              }
            }
          }
        }
        count += 1;
      }
    }
    return { comp, count };
  };

  for (let pass = 0; pass < 24; pass += 1) {
    const { comp, count } = labelComponents();
    if (count <= 1) break;

    const candidates: Array<{ x: number; y: number }> = [];
    for (let y = 2; y < gridH - 2; y += 1) {
      for (let x = 2; x < gridW - 2; x += 1) {
        if (getGridBit(walk, gridW, gridH, x, y) !== 0) continue;
        const orient = isValidDoorSlot(gridW, gridH, walk, x, y);
        if (!orient) continue;
        const c1 =
          orient === "h"
            ? comp[(y - 1) * gridW + x]
            : comp[y * gridW + (x - 1)];
        const c2 =
          orient === "h"
            ? comp[(y + 1) * gridW + x]
            : comp[y * gridW + (x + 1)];
        if (c1 !== -1 && c2 !== -1 && c1 !== c2) {
          candidates.push({ x, y });
        }
      }
    }

    if (candidates.length > 0) {
      const pick = rng.pick(candidates);
      if (includeDoors) {
        const state: BlueprintDoorState = rng.chance(0.22)
          ? "locked"
          : rng.chance(0.35)
            ? "open"
            : "closed";
        if (!tryAddDoor(b, pick.x, pick.y, state)) {
          setGridBit(walk, gridW, gridH, pick.x, pick.y, 1);
        }
      } else {
        setGridBit(walk, gridW, gridH, pick.x, pick.y, 1);
      }
      continue;
    }

    let ax = -1;
    let ay = -1;
    let bx = -1;
    let by = -1;
    let bestDist = Infinity;
    const comp0: Array<[number, number]> = [];
    const compOther: Array<[number, number]> = [];
    for (let y = 1; y < gridH - 1; y += 1) {
      for (let x = 1; x < gridW - 1; x += 1) {
        const c = comp[y * gridW + x];
        if (c === 0) comp0.push([x, y]);
        else if (c === 1) compOther.push([x, y]);
      }
    }
    const step0 = Math.max(1, Math.floor(comp0.length / 40));
    const step1 = Math.max(1, Math.floor(compOther.length / 40));
    for (let i = 0; i < comp0.length; i += step0) {
      const [x0, y0] = comp0[i]!;
      for (let j = 0; j < compOther.length; j += step1) {
        const [x1, y1] = compOther[j]!;
        const d = Math.abs(x0 - x1) + Math.abs(y0 - y1);
        if (d < bestDist) {
          bestDist = d;
          ax = x0;
          ay = y0;
          bx = x1;
          by = y1;
        }
      }
    }
    if (ax < 0 || bx < 0) break;
    fillRectBits(walk, gridW, gridH, Math.min(ax, bx), ay, Math.max(ax, bx), ay, 1);
    fillRectBits(walk, gridW, gridH, bx, Math.min(ay, by), bx, Math.max(ay, by), 1);
  }
}

interface BspNode {
  rect: Rect;
  left?: BspNode;
  right?: BspNode;
  splitAxis?: "v" | "h";
  splitCoord?: number;
}

function splitBsp(
  rect: Rect,
  rng: SeededRng,
  minSize: number,
  maxDepth: number,
  depth = 0,
): BspNode {
  const w = rectWidth(rect);
  const h = rectHeight(rect);
  const canSplitV = w >= minSize * 2 + 1;
  const canSplitH = h >= minSize * 2 + 1;
  if (depth >= maxDepth || (!canSplitV && !canSplitH)) {
    return { rect };
  }
  let axis: "v" | "h";
  if (canSplitV && canSplitH) {
    if (w > h * 1.35) axis = "v";
    else if (h > w * 1.35) axis = "h";
    else axis = rng.chance(0.5) ? "v" : "h";
  } else {
    axis = canSplitV ? "v" : "h";
  }

  if (axis === "v") {
    const minX = rect.x0 + minSize;
    const maxX = rect.x1 - minSize;
    const splitX = rng.int(minX, maxX);
    const leftRect: Rect = { x0: rect.x0, y0: rect.y0, x1: splitX - 1, y1: rect.y1 };
    const rightRect: Rect = { x0: splitX + 1, y0: rect.y0, x1: rect.x1, y1: rect.y1 };
    return {
      rect,
      splitAxis: "v",
      splitCoord: splitX,
      left: splitBsp(leftRect, rng, minSize, maxDepth, depth + 1),
      right: splitBsp(rightRect, rng, minSize, maxDepth, depth + 1),
    };
  }
  const minY = rect.y0 + minSize;
  const maxY = rect.y1 - minSize;
  const splitY = rng.int(minY, maxY);
  const topRect: Rect = { x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: splitY - 1 };
  const botRect: Rect = { x0: rect.x0, y0: splitY + 1, x1: rect.x1, y1: rect.y1 };
  return {
    rect,
    splitAxis: "h",
    splitCoord: splitY,
    left: splitBsp(topRect, rng, minSize, maxDepth, depth + 1),
    right: splitBsp(botRect, rng, minSize, maxDepth, depth + 1),
  };
}

function collectBspLeaves(node: BspNode, out: Rect[] = []): Rect[] {
  if (!node.left && !node.right) {
    out.push(node.rect);
    return out;
  }
  if (node.left) collectBspLeaves(node.left, out);
  if (node.right) collectBspLeaves(node.right, out);
  return out;
}

function connectBspNode(
  node: BspNode,
  b: FloorBuilder,
  rng: SeededRng,
  includeDoors: boolean,
): void {
  if (!node.left || !node.right || !node.splitAxis || node.splitCoord == null) {
    return;
  }
  connectBspNode(node.left, b, rng, includeDoors);
  connectBspNode(node.right, b, rng, includeDoors);

  const slots: Array<{ x: number; y: number }> = [];
  if (node.splitAxis === "v") {
    const x = node.splitCoord;
    for (let y = node.rect.y0; y <= node.rect.y1; y += 1) {
      if (isValidDoorSlot(b.gridW, b.gridH, b.walk, x, y) === "v") {
        slots.push({ x, y });
      }
    }
  } else {
    const y = node.splitCoord;
    for (let x = node.rect.x0; x <= node.rect.x1; x += 1) {
      if (isValidDoorSlot(b.gridW, b.gridH, b.walk, x, y) === "h") {
        slots.push({ x, y });
      }
    }
  }

  if (slots.length === 0) return;
  const primary = slots[Math.floor(slots.length / 2)] ?? rng.pick(slots);
  const picks = [primary];
  if (slots.length >= 9 && rng.chance(0.45)) {
    const alt = rng.chance(0.5) ? slots[1]! : slots[slots.length - 2]!;
    if (Math.abs(alt.x - primary.x) + Math.abs(alt.y - primary.y) >= 4) {
      picks.push(alt);
    }
  }

  for (const slot of picks) {
    if (includeDoors && rng.chance(0.8)) {
      const state: BlueprintDoorState = rng.chance(0.18)
        ? "locked"
        : rng.chance(0.3)
          ? "open"
          : "closed";
      tryAddDoor(b, slot.x, slot.y, state);
    } else {
      setGridBit(b.walk, b.gridW, b.gridH, slot.x, slot.y, 1);
    }
  }
}

function generateBunkerFloor(
  opts: ProceduralGeneratorOptions,
  rng: SeededRng,
  forcedShafts: Array<{ x: number; y: number; kind: "elevator" | "stairs" }> = [],
  floorProfile: "bunker" | "complex_b1" | "complex_b2" | "complex_b3" = "bunker",
): GeneratedFloorResult {
  const { gridW, gridH } = clampGrid(opts.gridW, opts.gridH);
  const b = createBuilder(gridW, gridH);

  const marginX = Math.max(2, Math.floor(gridW * 0.08));
  const marginY = Math.max(2, Math.floor(gridH * 0.09));
  const usableW = opts.symmetric
    ? Math.floor(gridW / 2) - marginX - 1
    : gridW - marginX * 2;
  const minRoom =
    opts.density === "high" ? 4 : opts.density === "low" ? 7 : 5;
  const maxDepth =
    opts.density === "high" ? 5 : opts.density === "low" ? 3 : 4;

  const rootRect: Rect = {
    x0: marginX,
    y0: marginY,
    x1: opts.symmetric ? marginX + Math.max(minRoom, usableW) : gridW - 1 - marginX,
    y1: gridH - 1 - marginY,
  };

  const bsp = splitBsp(rootRect, rng, minRoom, maxDepth);
  const leaves = collectBspLeaves(bsp);

  const activeRooms: Rect[] = [];
  for (let i = 0; i < leaves.length; i += 1) {
    const r = leaves[i]!;
    const isCorner =
      (r.x0 === rootRect.x0 || r.x1 === rootRect.x1) &&
      (r.y0 === rootRect.y0 || r.y1 === rootRect.y1);
    const containsShaft = forcedShafts.some(
      (s) => s.x >= r.x0 && s.x <= r.x1 && s.y >= r.y0 && s.y <= r.y1,
    );
    if (
      isCorner &&
      !containsShaft &&
      leaves.length >= 6 &&
      rng.chance(opts.density === "low" ? 0.45 : 0.25)
    ) {
      continue;
    }
    carveRect(b.walk, gridW, gridH, r, 1);
    activeRooms.push(r);

    const rw = rectWidth(r);
    const rh = rectHeight(r);
    if (rw >= 9 && rh >= 7 && !containsShaft) {
      const px0 = r.x0 + 2;
      const px1 = r.x1 - 2;
      const py0 = r.y0 + 2;
      const py1 = r.y1 - 2;
      if (px1 - px0 >= 4 && py1 - py0 >= 3) {
        setGridBit(b.walk, gridW, gridH, px0, py0, 0);
        setGridBit(b.walk, gridW, gridH, px1, py0, 0);
        setGridBit(b.walk, gridW, gridH, px0, py1, 0);
        setGridBit(b.walk, gridW, gridH, px1, py1, 0);
      }
    }
  }

  for (const shaft of forcedShafts) {
    fillRectBits(
      b.walk,
      gridW,
      gridH,
      Math.max(2, shaft.x - 1),
      Math.max(2, shaft.y - 1),
      Math.min(gridW - 3, shaft.x + 1),
      Math.min(gridH - 3, shaft.y + 1),
      1,
    );
  }

  if (opts.symmetric) {
    mirrorWalkableHorizontally(b.walk, gridW, gridH);
    const centerX = Math.floor(gridW / 2);
    const mirroredRooms: Rect[] = [];
    for (const r of activeRooms) {
      mirroredRooms.push({
        x0: gridW - 1 - r.x1,
        y0: r.y0,
        x1: gridW - 1 - r.x0,
        y1: r.y1,
      });
    }
    activeRooms.push(...mirroredRooms);

    const spineY: number[] = [];
    for (let y = marginY + 1; y < gridH - marginY - 1; y += 1) {
      const leftWalk = getGridBit(b.walk, gridW, gridH, centerX - 1, y) === 1;
      const rightWalk = getGridBit(b.walk, gridW, gridH, centerX + 1, y) === 1;
      if (leftWalk && rightWalk) spineY.push(y);
    }
    if (spineY.length > 0) {
      const midY = spineY[Math.floor(spineY.length / 2)]!;
      if (opts.includeDoors) {
        if (!tryAddDoor(b, centerX, midY, "open")) {
          setGridBit(b.walk, gridW, gridH, centerX, midY, 1);
        }
      } else {
        setGridBit(b.walk, gridW, gridH, centerX, midY, 1);
      }
      if (spineY.length >= 8) {
        const yTop = spineY[Math.floor(spineY.length * 0.2)]!;
        const yBot = spineY[Math.floor(spineY.length * 0.8)]!;
        if (opts.includeDoors) {
          tryAddDoor(b, centerX, yTop, "closed");
          tryAddDoor(b, centerX, yBot, "closed");
        } else {
          setGridBit(b.walk, gridW, gridH, centerX, yTop, 1);
          setGridBit(b.walk, gridW, gridH, centerX, yBot, 1);
        }
      }
    }
  }

  connectBspNode(bsp, b, rng, opts.includeDoors);
  ensureConnectivity(b, rng, opts.includeDoors);

  activeRooms.sort((a, c) => a.x0 - c.x0 || a.y0 - c.y0);
  const entryRoom = activeRooms[0] ?? rootRect;
  const entryCell =
    findWalkableNear(
      b.walk,
      gridW,
      gridH,
      rectCenter(entryRoom).x,
      rectCenter(entryRoom).y,
      5,
    ) ?? { x: Math.floor(gridW / 2), y: Math.floor(gridH / 2) };

  if (opts.includeStamps) {
    for (const shaft of forcedShafts) {
      tryAddStamp(b, shaft.kind, shaft.x, shaft.y, 0);
    }
  }

  const bunkerRoles: Array<{
    name: string;
    stamps: BlueprintStampKind[];
  }> =
    floorProfile === "complex_b1"
      ? [
          { name: "安检气闸", stamps: ["camera", "alarm"] },
          { name: "接待大厅", stamps: ["camera"] },
          { name: "警卫值班室", stamps: ["alarm", "crate"] },
          { name: "档案登记处", stamps: ["crate", "vent"] },
          { name: "物资装卸区", stamps: ["crate", "crate"] },
          { name: "通讯转接站", stamps: ["generator", "camera"] },
        ]
      : floorProfile === "complex_b2"
        ? [
            { name: "中央控制室", stamps: ["camera", "alarm"] },
            { name: "生化实验区", stamps: ["vent", "radiation"] },
            { name: "数据磁带库", stamps: ["crate", "camera"] },
            { name: "隔离观察室", stamps: ["alarm", "vent"] },
            { name: "通风机组房", stamps: ["vent", "generator"] },
            { name: "医疗休整室", stamps: ["crate"] },
          ]
        : floorProfile === "complex_b3"
          ? [
              { name: "反应堆核心", stamps: ["radiation", "generator", "alarm"] },
              { name: "冷却泵站", stamps: ["generator", "vent"] },
              { name: "防辐射封锁室", stamps: ["radiation", "alarm"] },
              { name: "深层能源库", stamps: ["generator", "crate"] },
              { name: "禁区监控岗", stamps: ["camera", "alarm"] },
              { name: "应急避难舱", stamps: ["crate", "vent"] },
            ]
          : [
              { name: "主气闸室", stamps: ["alarm", "camera"] },
              { name: "指挥中枢", stamps: ["camera", "alarm"] },
              { name: "备用发电机房", stamps: ["generator", "vent"] },
              { name: "军需补给库", stamps: ["crate", "crate"] },
              { name: "辐射隔离区", stamps: ["radiation", "alarm"] },
              { name: "通风检修间", stamps: ["vent"] },
              { name: "地下升降井", stamps: ["elevator"] },
              { name: "应急疏散梯", stamps: ["stairs"] },
            ];

  const assignedRooms = activeRooms.slice(0, 12);
  for (let i = 0; i < assignedRooms.length; i += 1) {
    const r = assignedRooms[i]!;
    const role = bunkerRoles[i % bunkerRoles.length]!;
    const c = rectCenter(r);
    if (opts.includeLabels) {
      const code = `S-${String(i + 1).padStart(2, "0")}`;
      const labelPos = findWalkableNear(b.walk, gridW, gridH, c.x, r.y0 + 1, 3);
      if (labelPos) {
        tryAddLabel(
          b,
          `${code} ${role.name}`,
          labelPos.x,
          labelPos.y,
          i <= 1 ? "md" : "sm",
        );
      }
    }
    if (opts.includeStamps) {
      for (let sIdx = 0; sIdx < role.stamps.length; sIdx += 1) {
        const kind = role.stamps[sIdx]!;
        const sx = Math.min(r.x1, Math.max(r.x0, c.x + (sIdx === 0 ? -1 : 1)));
        const sy = Math.min(r.y1, Math.max(r.y0, c.y + (sIdx === 0 ? 0 : 1)));
        const pos = findWalkableNear(b.walk, gridW, gridH, sx, sy, 3);
        if (pos) {
          const rot = rng.pick([0, 90, 180, 270] as const);
          tryAddStamp(b, kind, pos.x, pos.y, rot);
        }
      }
    }
  }

  const doors = pruneOrphanDoors(gridW, gridH, b.walk, b.doors);
  const rev = buildRevealBitset(b.walk, gridW, gridH, opts.revealMode, entryRoom);

  return {
    code:
      floorProfile === "complex_b1"
        ? "B1"
        : floorProfile === "complex_b2"
          ? "B2"
          : floorProfile === "complex_b3"
            ? "B3"
            : "B1",
    title:
      floorProfile === "complex_b1"
        ? "入口安检与装卸层"
        : floorProfile === "complex_b2"
          ? "实验与控制中枢层"
          : floorProfile === "complex_b3"
            ? "深层反应堆禁区"
            : "地下掩体扇区",
    gridW,
    gridH,
    entryCell,
    shaftCells: forcedShafts,
    body: {
      walkableBitsB64: encodeBitsetBase64(b.walk, gridW, gridH),
      revealedBitsB64: encodeBitsetBase64(rev, gridW, gridH),
      doors,
      stamps: b.stamps,
      labels: b.labels,
    },
  };
}

function generateSubwayFloor(
  opts: ProceduralGeneratorOptions,
  rng: SeededRng,
): GeneratedFloorResult {
  const { gridW, gridH } = clampGrid(opts.gridW, opts.gridH);
  const b = createBuilder(gridW, gridH);

  const midY = Math.floor(gridH / 2);
  const trackHalfH = opts.density === "high" ? 5 : 4;
  const trackY0 = Math.max(3, midY - trackHalfH);
  const trackY1 = Math.min(gridH - 4, midY + trackHalfH);

  carveRect(b.walk, gridW, gridH, {
    x0: 2,
    y0: trackY0,
    x1: gridW - 3,
    y1: trackY1,
  });

  const platX0 = Math.max(6, Math.floor(gridW * 0.18));
  const platX1 = Math.min(gridW - 7, Math.floor(gridW * 0.82));
  const pillarSpacing = opts.density === "low" ? 7 : 5;
  for (let x = platX0 + 2; x <= platX1 - 2; x += pillarSpacing) {
    if (trackY1 - trackY0 >= 8) {
      setGridBit(b.walk, gridW, gridH, x, midY - 1, 0);
      setGridBit(b.walk, gridW, gridH, x, midY + 1, 0);
    } else {
      setGridBit(b.walk, gridW, gridH, x, midY, 0);
    }
  }

  if (opts.includeStamps) {
    for (let x = 3; x <= gridW - 4; x += 3) {
      tryAddStamp(b, "rail", x, trackY0, 0);
      tryAddStamp(b, "rail", x, trackY1, 0);
    }
    tryAddStamp(b, "stairs", platX0 + 1, midY, 0);
    tryAddStamp(b, "stairs", platX1 - 1, midY, 180);
    tryAddStamp(b, "camera", Math.floor(gridW / 2), midY, 0);
  }

  if (opts.includeLabels) {
    tryAddLabel(b, "站台主大厅 // PLATFORM", Math.floor(gridW / 2), midY, "md");
    tryAddLabel(b, "西行隧道", 4, trackY0 + 1, "sm");
    tryAddLabel(b, "东行隧道", gridW - 6, trackY1 - 1, "sm");
  }

  const northRooms: Rect[] = [];
  const southRooms: Rect[] = [];
  const roomCount = opts.density === "low" ? 3 : opts.density === "high" ? 5 : 4;
  const spanX0 = Math.max(4, platX0 - 3);
  const spanX1 = Math.min(gridW - 5, platX1 + 3);
  const totalSpan = spanX1 - spanX0 + 1;

  const buildWing = (
    y0: number,
    y1: number,
    wallY: number,
    targetList: Rect[],
    wingNames: string[],
  ) => {
    if (y1 - y0 < 3) return;
    const count = opts.symmetric
      ? Math.max(2, roomCount % 2 === 0 ? roomCount : roomCount + 1)
      : roomCount;
    const step = Math.floor((totalSpan + 1) / count);
    if (step < 5) return;

    for (let i = 0; i < count; i += 1) {
      const rx0 = spanX0 + i * step;
      const rx1 = i === count - 1 ? spanX1 : rx0 + step - 2;
      if (rx1 - rx0 < 3) continue;
      const inset = opts.symmetric ? 0 : rng.int(0, Math.min(2, y1 - y0 - 3));
      const room: Rect = {
        x0: rx0,
        y0: wallY > y1 ? y0 + inset : y0,
        x1: rx1,
        y1: wallY < y0 ? y1 - inset : y1,
      };
      carveRect(b.walk, gridW, gridH, room, 1);
      targetList.push(room);

      const doorX = Math.floor((rx0 + rx1) / 2);
      if (opts.includeDoors) {
        const st: BlueprintDoorState =
          i === 0 || i === count - 1
            ? "locked"
            : rng.chance(0.45)
              ? "open"
              : "closed";
        if (!tryAddDoor(b, doorX, wallY, st)) {
          setGridBit(b.walk, gridW, gridH, doorX, wallY, 1);
        }
      } else {
        setGridBit(b.walk, gridW, gridH, doorX, wallY, 1);
      }

      if (i > 0 && (opts.density === "high" || rng.chance(0.55))) {
        const sepX = rx0 - 1;
        const sepY = Math.floor((room.y0 + room.y1) / 2);
        if (opts.includeDoors) {
          tryAddDoor(b, sepX, sepY, rng.chance(0.3) ? "locked" : "closed");
        } else {
          setGridBit(b.walk, gridW, gridH, sepX, sepY, 1);
        }
      }

      const c = rectCenter(room);
      const name = wingNames[i % wingNames.length]!;
      if (opts.includeLabels) {
        const lPos = findWalkableNear(b.walk, gridW, gridH, c.x, room.y0 + 1, 2);
        if (lPos) tryAddLabel(b, name, lPos.x, lPos.y, "sm");
      }
      if (opts.includeStamps) {
        const kind: BlueprintStampKind =
          name.includes("配电") || name.includes("动力")
            ? "generator"
            : name.includes("通风")
              ? "vent"
              : name.includes("监控") || name.includes("票务")
                ? "camera"
                : name.includes("警备")
                  ? "alarm"
                  : name.includes("升降")
                    ? "elevator"
                    : "crate";
        const sPos = findWalkableNear(b.walk, gridW, gridH, c.x, c.y, 2);
        if (sPos) tryAddStamp(b, kind, sPos.x, sPos.y, 0);
      }
    }
  };

  buildWing(
    2,
    trackY0 - 2,
    trackY0 - 1,
    northRooms,
    ["北票务厅", "通风检修井", "站长调度室", "警备值班室", "货运升降井"],
  );
  buildWing(
    trackY1 + 2,
    gridH - 3,
    trackY1 + 1,
    southRooms,
    ["配电变压器", "轨道维修库", "应急庇护所", "监控机房", "南通风井"],
  );

  ensureConnectivity(b, rng, opts.includeDoors);
  const doors = pruneOrphanDoors(gridW, gridH, b.walk, b.doors);
  const entryRect: Rect = northRooms[0] ?? {
    x0: platX0,
    y0: trackY0,
    x1: platX0 + 8,
    y1: trackY1,
  };
  const rev = buildRevealBitset(b.walk, gridW, gridH, opts.revealMode, entryRect);

  return {
    code: "B1",
    title: "地铁枢纽与检修廊",
    gridW,
    gridH,
    entryCell: rectCenter(entryRect),
    shaftCells: [],
    body: {
      walkableBitsB64: encodeBitsetBase64(b.walk, gridW, gridH),
      revealedBitsB64: encodeBitsetBase64(rev, gridW, gridH),
      doors,
      stamps: b.stamps,
      labels: b.labels,
    },
  };
}

function generateStationFloor(
  opts: ProceduralGeneratorOptions,
  rng: SeededRng,
): GeneratedFloorResult {
  const { gridW, gridH } = clampGrid(opts.gridW, opts.gridH);
  const b = createBuilder(gridW, gridH);

  const cx = Math.floor(gridW / 2);
  const cy = Math.floor(gridH / 2);

  const coreHalfW = Math.max(3, Math.floor(gridW * 0.1));
  const coreHalfH = Math.max(2, Math.floor(gridH * 0.11));
  const coreRect: Rect = {
    x0: cx - coreHalfW,
    y0: cy - coreHalfH,
    x1: cx + coreHalfW,
    y1: cy + coreHalfH,
  };
  carveRect(b.walk, gridW, gridH, coreRect, 1);

  const ringGap = 1;
  const ringThick = opts.density === "low" ? 2 : 3;
  const ringOuterX0 = Math.max(4, coreRect.x0 - ringGap - ringThick);
  const ringOuterX1 = Math.min(gridW - 5, coreRect.x1 + ringGap + ringThick);
  const ringOuterY0 = Math.max(4, coreRect.y0 - ringGap - ringThick);
  const ringOuterY1 = Math.min(gridH - 5, coreRect.y1 + ringGap + ringThick);

  carveRect(b.walk, gridW, gridH, {
    x0: ringOuterX0,
    y0: ringOuterY0,
    x1: ringOuterX1,
    y1: coreRect.y0 - ringGap - 1,
  });
  carveRect(b.walk, gridW, gridH, {
    x0: ringOuterX0,
    y0: coreRect.y1 + ringGap + 1,
    x1: ringOuterX1,
    y1: ringOuterY1,
  });
  carveRect(b.walk, gridW, gridH, {
    x0: ringOuterX0,
    y0: ringOuterY0,
    x1: coreRect.x0 - ringGap - 1,
    y1: ringOuterY1,
  });
  carveRect(b.walk, gridW, gridH, {
    x0: coreRect.x1 + ringGap + 1,
    y0: ringOuterY0,
    x1: ringOuterX1,
    y1: ringOuterY1,
  });

  const coreDoors: Array<[number, number]> = [
    [cx, coreRect.y0 - 1],
    [cx, coreRect.y1 + 1],
    [coreRect.x0 - 1, cy],
    [coreRect.x1 + 1, cy],
  ];
  for (let i = 0; i < coreDoors.length; i += 1) {
    const [dx, dy] = coreDoors[i]!;
    if (opts.includeDoors) {
      tryAddDoor(b, dx, dy, i >= 2 ? "locked" : "closed");
    } else {
      setGridBit(b.walk, gridW, gridH, dx, dy, 1);
    }
  }

  const podRooms: Array<{
    rect: Rect;
    name: string;
    stamp: BlueprintStampKind;
    door: [number, number];
  }> = [];

  const foreX0 = Math.max(2, ringOuterX0 - Math.max(5, Math.floor(gridW * 0.16)));
  const foreX1 = ringOuterX0 - 2;
  if (foreX1 - foreX0 >= 3) {
    const foreH = Math.max(3, Math.floor(gridH * 0.24));
    const foreRect: Rect = {
      x0: foreX0,
      y0: cy - Math.floor(foreH / 2),
      x1: foreX1,
      y1: cy + Math.floor(foreH / 2),
    };
    carveRect(b.walk, gridW, gridH, foreRect, 1);
    podRooms.push({
      rect: foreRect,
      name: "前舰桥 / 对接气闸",
      stamp: "camera",
      door: [ringOuterX0 - 1, cy],
    });
  }

  const aftX0 = ringOuterX1 + 2;
  const aftX1 = Math.min(gridW - 3, ringOuterX1 + Math.max(5, Math.floor(gridW * 0.18)));
  if (aftX1 - aftX0 >= 3) {
    const aftH = Math.max(4, Math.floor(gridH * 0.34));
    const aftRect: Rect = {
      x0: aftX0,
      y0: cy - Math.floor(aftH / 2),
      x1: aftX1,
      y1: cy + Math.floor(aftH / 2),
    };
    carveRect(b.walk, gridW, gridH, aftRect, 1);
    podRooms.push({
      rect: aftRect,
      name: "尾部推进与货舱",
      stamp: "generator",
      door: [ringOuterX1 + 1, cy],
    });
  }

  const podCount = opts.density === "low" ? 2 : opts.density === "high" ? 4 : 3;
  const ringSpanW = ringOuterX1 - ringOuterX0 + 1;
  const podW = Math.floor((ringSpanW - (podCount - 1)) / podCount);
  const northY1 = ringOuterY0 - 2;
  const northY0 = Math.max(2, northY1 - Math.max(3, Math.floor(gridH * 0.16)));
  const southY0 = ringOuterY1 + 2;
  const southY1 = Math.min(gridH - 3, southY0 + Math.max(3, Math.floor(gridH * 0.16)));

  const northNames = ["休眠舱 A", "生保通风舱", "医务隔离舱", "探测仪舱"];
  const southNames = ["休眠舱 B", "武器与补给舱", "逃生舱通道", "应急升降舱"];
  const northStamps: BlueprintStampKind[] = ["crate", "vent", "alarm", "camera"];
  const southStamps: BlueprintStampKind[] = ["crate", "crate", "elevator", "stairs"];

  if (podW >= 3 && northY1 - northY0 >= 2 && southY1 - southY0 >= 2) {
    for (let i = 0; i < podCount; i += 1) {
      const px0 = ringOuterX0 + i * (podW + 1);
      const px1 = Math.min(ringOuterX1, px0 + podW - 1);
      if (px1 - px0 < 2) continue;

      const skipNorth = !opts.symmetric && rng.chance(0.22);
      const skipSouth = !opts.symmetric && rng.chance(0.22);

      if (!skipNorth) {
        const nr: Rect = { x0: px0, y0: northY0, x1: px1, y1: northY1 };
        carveRect(b.walk, gridW, gridH, nr, 1);
        podRooms.push({
          rect: nr,
          name: northNames[i % northNames.length]!,
          stamp: northStamps[i % northStamps.length]!,
          door: [Math.floor((px0 + px1) / 2), ringOuterY0 - 1],
        });
      }
      if (!skipSouth) {
        const sr: Rect = { x0: px0, y0: southY0, x1: px1, y1: southY1 };
        carveRect(b.walk, gridW, gridH, sr, 1);
        podRooms.push({
          rect: sr,
          name: southNames[i % southNames.length]!,
          stamp: southStamps[i % southStamps.length]!,
          door: [Math.floor((px0 + px1) / 2), ringOuterY1 + 1],
        });
      }
    }
  }

  for (const pod of podRooms) {
    const [dx, dy] = pod.door;
    if (opts.includeDoors) {
      if (!tryAddDoor(b, dx, dy, rng.chance(0.25) ? "locked" : "closed")) {
        setGridBit(b.walk, gridW, gridH, dx, dy, 1);
      }
    } else {
      setGridBit(b.walk, gridW, gridH, dx, dy, 1);
    }
    const c = rectCenter(pod.rect);
    if (opts.includeLabels) {
      tryAddLabel(b, pod.name, c.x, pod.rect.y0 + 1, "sm");
    }
    if (opts.includeStamps) {
      tryAddStamp(b, pod.stamp, c.x, c.y, 0);
    }
  }

  if (opts.includeStamps) {
    tryAddStamp(b, "radiation", cx, cy, 0);
    tryAddStamp(b, "generator", Math.max(coreRect.x0, cx - 2), cy, 0);
    tryAddStamp(b, "alarm", Math.min(coreRect.x1, cx + 2), cy, 0);
  }
  if (opts.includeLabels) {
    tryAddLabel(b, "REACTOR // 核心反应堆", cx, coreRect.y0 + 1, "md");
    tryAddLabel(b, "RING-01 环廊", cx, ringOuterY0 + 1, "sm");
  }

  ensureConnectivity(b, rng, opts.includeDoors);
  const doors = pruneOrphanDoors(gridW, gridH, b.walk, b.doors);
  const entryRect = podRooms[0]?.rect ?? coreRect;
  const rev = buildRevealBitset(b.walk, gridW, gridH, opts.revealMode, entryRect);

  return {
    code: "D1",
    title: "主甲板与反应堆环廊",
    gridW,
    gridH,
    entryCell: rectCenter(entryRect),
    shaftCells: [],
    body: {
      walkableBitsB64: encodeBitsetBase64(b.walk, gridW, gridH),
      revealedBitsB64: encodeBitsetBase64(rev, gridW, gridH),
      doors,
      stamps: b.stamps,
      labels: b.labels,
    },
  };
}

export function generateProceduralFloors(
  options: ProceduralGeneratorOptions,
): GeneratedFloorResult[] {
  const { gridW, gridH } = clampGrid(options.gridW, options.gridH);
  const normalized: ProceduralGeneratorOptions = {
    ...options,
    gridW,
    gridH,
  };
  const rng = new SeededRng(normalized.seed);

  if (normalized.template === "subway") {
    return [generateSubwayFloor(normalized, rng)];
  }
  if (normalized.template === "station") {
    return [generateStationFloor(normalized, rng)];
  }
  if (normalized.template === "bunker") {
    return [generateBunkerFloor(normalized, rng, [], "bunker")];
  }

  const shafts: Array<{ x: number; y: number; kind: "elevator" | "stairs" }> = [
    {
      x: Math.floor(gridW * 0.5),
      y: Math.floor(gridH * 0.5),
      kind: "elevator",
    },
    {
      x: Math.max(5, Math.floor(gridW * 0.24)),
      y: Math.max(5, Math.floor(gridH * 0.3)),
      kind: "stairs",
    },
    {
      x: Math.min(gridW - 6, Math.floor(gridW * 0.76)),
      y: Math.min(gridH - 6, Math.floor(gridH * 0.7)),
      kind: "stairs",
    },
  ];

  const f1 = generateBunkerFloor(
    normalized,
    new SeededRng(`${normalized.seed}:B1`),
    shafts,
    "complex_b1",
  );
  const f2 = generateBunkerFloor(
    normalized,
    new SeededRng(`${normalized.seed}:B2`),
    shafts,
    "complex_b2",
  );
  const f3 = generateBunkerFloor(
    normalized,
    new SeededRng(`${normalized.seed}:B3`),
    shafts,
    "complex_b3",
  );
  return [f1, f2, f3];
}
