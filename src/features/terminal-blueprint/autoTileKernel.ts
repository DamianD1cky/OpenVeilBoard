import {
  andBitsets,
  decodeBitsetBase64,
  encodeBitsetBase64,
  getGridBit,
} from "./bitset.ts";
import type {
  BlueprintDoor,
  BlueprintDoorOrientation,
  BlueprintFloorSnapshot,
  BlueprintRotation,
} from "./types.ts";

export interface LineSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ArcSeg {
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  endAngle: number;
  layer: "outer" | "inner";
}

export interface AutoTileGeometry {
  gridW: number;
  gridH: number;
  outerSegments: LineSeg[];
  innerSegments: LineSeg[];
  cornerArcs: ArcSeg[];
  fogCutoffEdges: LineSeg[];
}

const OUTER_OFFSET = 0.08;
const INNER_OFFSET = 0.24;
const HALF = 0.5;
const PI = Math.PI;

export function isValidDoorSlot(
  gridW: number,
  gridH: number,
  walkable: Uint8Array,
  x: number,
  y: number,
): BlueprintDoorOrientation | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 1 || x > gridW - 2 || y < 1 || y > gridH - 2) return null;
  if (getGridBit(walkable, gridW, gridH, x, y) !== 0) return null;
  const n = getGridBit(walkable, gridW, gridH, x, y - 1) === 1;
  const s = getGridBit(walkable, gridW, gridH, x, y + 1) === 1;
  const w = getGridBit(walkable, gridW, gridH, x - 1, y) === 1;
  const e = getGridBit(walkable, gridW, gridH, x + 1, y) === 1;
  if (n && s && !w && !e) return "h";
  if (w && e && !n && !s) return "v";
  return null;
}

export function pruneOrphanDoors(
  gridW: number,
  gridH: number,
  walkable: Uint8Array,
  doors: BlueprintDoor[],
): BlueprintDoor[] {
  return doors.filter(
    (door) =>
      isValidDoorSlot(gridW, gridH, walkable, door.x, door.y) ===
      door.orientation,
  );
}

export function mirrorCellX(x: number, gridW: number): number {
  return gridW - 1 - x;
}

export function mirrorCellY(y: number, gridH: number): number {
  return gridH - 1 - y;
}

export function mirrorStampRotation(
  rotation: BlueprintRotation,
  mirroredX: boolean,
  mirroredY: boolean,
): BlueprintRotation {
  let rot: BlueprintRotation = rotation;
  if (mirroredX) {
    if (rot === 90) rot = 270;
    else if (rot === 270) rot = 90;
  }
  if (mirroredY) {
    if (rot === 0) rot = 180;
    else if (rot === 180) rot = 0;
  }
  return rot;
}

export interface SymmetricPoint {
  x: number;
  y: number;
  mirroredX: boolean;
  mirroredY: boolean;
}

export function expandSymmetricCells(
  x: number,
  y: number,
  gridW: number,
  gridH: number,
  symX: boolean,
  symY: boolean,
): SymmetricPoint[] {
  const candidates: SymmetricPoint[] = [
    { x, y, mirroredX: false, mirroredY: false },
  ];
  if (symX) {
    candidates.push({
      x: mirrorCellX(x, gridW),
      y,
      mirroredX: true,
      mirroredY: false,
    });
  }
  if (symY) {
    candidates.push({
      x,
      y: mirrorCellY(y, gridH),
      mirroredX: false,
      mirroredY: true,
    });
  }
  if (symX && symY) {
    candidates.push({
      x: mirrorCellX(x, gridW),
      y: mirrorCellY(y, gridH),
      mirroredX: true,
      mirroredY: true,
    });
  }
  const seen = new Set<string>();
  const out: SymmetricPoint[] = [];
  for (const item of candidates) {
    if (item.x < 0 || item.x >= gridW || item.y < 0 || item.y >= gridH) continue;
    const key = `${item.x},${item.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function computeAutoTileGeometry(
  gridW: number,
  gridH: number,
  walkable: Uint8Array,
  revealed: Uint8Array,
  doors: BlueprintDoor[] = [],
  options: { respectFogBoundary?: boolean } = {},
): AutoTileGeometry {
  const respectFogBoundary = options.respectFogBoundary ?? true;
  const outerSegments: LineSeg[] = [];
  const innerSegments: LineSeg[] = [];
  const cornerArcs: ArcSeg[] = [];
  const fogCutoffEdges: LineSeg[] = [];

  const doorCells = new Set<string>();
  for (const door of doors) {
    doorCells.add(`${door.x},${door.y}`);
  }

  const isWalk = (x: number, y: number): boolean =>
    getGridBit(walkable, gridW, gridH, x, y) === 1;
  const isRev = (x: number, y: number): boolean =>
    getGridBit(revealed, gridW, gridH, x, y) === 1;

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      if (!isRev(x, y) || !isWalk(x, y)) continue;
      if (y > 0 && !isRev(x, y - 1)) {
        fogCutoffEdges.push({ x1: x, y1: y, x2: x + 1, y2: y });
      }
      if (y < gridH - 1 && !isRev(x, y + 1)) {
        fogCutoffEdges.push({ x1: x, y1: y + 1, x2: x + 1, y2: y + 1 });
      }
      if (x > 0 && !isRev(x - 1, y)) {
        fogCutoffEdges.push({ x1: x, y1: y, x2: x, y2: y + 1 });
      }
      if (x < gridW - 1 && !isRev(x + 1, y)) {
        fogCutoffEdges.push({ x1: x + 1, y1: y, x2: x + 1, y2: y + 1 });
      }
    }
  }

  const isWallFaceWalkable = (
    wallRevealed: boolean,
    nx: number,
    ny: number,
  ): boolean => {
    if (!isWalk(nx, ny)) return false;
    if (respectFogBoundary && !wallRevealed && isRev(nx, ny)) {
      return false;
    }
    return true;
  };

  const emitBand = (
    x: number,
    y: number,
    n: boolean,
    s: boolean,
    w: boolean,
    e: boolean,
    nw: boolean,
    ne: boolean,
    sw: boolean,
    se: boolean,
    d: number,
    layer: "outer" | "inner",
  ) => {
    const target = layer === "outer" ? outerSegments : innerSegments;
    const convexR = HALF - d;

    if (n && w) {
      cornerArcs.push({
        cx: x + HALF,
        cy: y + HALF,
        r: convexR,
        startAngle: PI,
        endAngle: 1.5 * PI,
        layer,
      });
    } else if (n && !w) {
      target.push({ x1: x, y1: y + d, x2: x + HALF, y2: y + d });
    } else if (!n && w) {
      target.push({ x1: x + d, y1: y, x2: x + d, y2: y + HALF });
    } else if (nw) {
      cornerArcs.push({
        cx: x,
        cy: y,
        r: d,
        startAngle: 0,
        endAngle: 0.5 * PI,
        layer,
      });
    }

    if (n && e) {
      cornerArcs.push({
        cx: x + HALF,
        cy: y + HALF,
        r: convexR,
        startAngle: 1.5 * PI,
        endAngle: 2 * PI,
        layer,
      });
    } else if (n && !e) {
      target.push({ x1: x + HALF, y1: y + d, x2: x + 1, y2: y + d });
    } else if (!n && e) {
      target.push({ x1: x + 1 - d, y1: y, x2: x + 1 - d, y2: y + HALF });
    } else if (ne) {
      cornerArcs.push({
        cx: x + 1,
        cy: y,
        r: d,
        startAngle: 0.5 * PI,
        endAngle: PI,
        layer,
      });
    }

    if (s && w) {
      cornerArcs.push({
        cx: x + HALF,
        cy: y + HALF,
        r: convexR,
        startAngle: 0.5 * PI,
        endAngle: PI,
        layer,
      });
    } else if (s && !w) {
      target.push({ x1: x, y1: y + 1 - d, x2: x + HALF, y2: y + 1 - d });
    } else if (!s && w) {
      target.push({ x1: x + d, y1: y + HALF, x2: x + d, y2: y + 1 });
    } else if (sw) {
      cornerArcs.push({
        cx: x,
        cy: y + 1,
        r: d,
        startAngle: 1.5 * PI,
        endAngle: 2 * PI,
        layer,
      });
    }

    if (s && e) {
      cornerArcs.push({
        cx: x + HALF,
        cy: y + HALF,
        r: convexR,
        startAngle: 0,
        endAngle: 0.5 * PI,
        layer,
      });
    } else if (s && !e) {
      target.push({ x1: x + HALF, y1: y + 1 - d, x2: x + 1, y2: y + 1 - d });
    } else if (!s && e) {
      target.push({ x1: x + 1 - d, y1: y + HALF, x2: x + 1 - d, y2: y + 1 });
    } else if (se) {
      cornerArcs.push({
        cx: x + 1,
        cy: y + 1,
        r: d,
        startAngle: PI,
        endAngle: 1.5 * PI,
        layer,
      });
    }
  };

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      if (isWalk(x, y)) continue;
      if (doorCells.has(`${x},${y}`)) continue;
      const wallRev = isRev(x, y);
      const n = isWallFaceWalkable(wallRev, x, y - 1);
      const s = isWallFaceWalkable(wallRev, x, y + 1);
      const w = isWallFaceWalkable(wallRev, x - 1, y);
      const e = isWallFaceWalkable(wallRev, x + 1, y);
      const nw = isWallFaceWalkable(wallRev, x - 1, y - 1);
      const ne = isWallFaceWalkable(wallRev, x + 1, y - 1);
      const sw = isWallFaceWalkable(wallRev, x - 1, y + 1);
      const se = isWallFaceWalkable(wallRev, x + 1, y + 1);
      if (!n && !s && !w && !e && !nw && !ne && !sw && !se) continue;

      emitBand(x, y, n, s, w, e, nw, ne, sw, se, OUTER_OFFSET, "outer");
      emitBand(x, y, n, s, w, e, nw, ne, sw, se, INNER_OFFSET, "inner");
    }
  }

  return {
    gridW,
    gridH,
    outerSegments,
    innerSegments,
    cornerArcs,
    fogCutoffEdges,
  };
}

export function redactFloorForPlayer(
  snapshot: BlueprintFloorSnapshot,
): BlueprintFloorSnapshot {
  const { gridW, gridH } = snapshot.header;
  const walkable = decodeBitsetBase64(snapshot.walkableBitsB64, gridW, gridH);
  const revealed = decodeBitsetBase64(snapshot.revealedBitsB64, gridW, gridH);
  const visibleWalk = andBitsets(walkable, revealed, gridW, gridH);
  const isCellRevealed = (x: number, y: number): boolean => {
    const cx = Math.min(gridW - 1, Math.max(0, Math.floor(x)));
    const cy = Math.min(gridH - 1, Math.max(0, Math.floor(y)));
    return getGridBit(revealed, gridW, gridH, cx, cy) === 1;
  };
  return {
    floorRev: snapshot.floorRev,
    header: { ...snapshot.header },
    walkableBitsB64: encodeBitsetBase64(visibleWalk, gridW, gridH),
    revealedBitsB64: encodeBitsetBase64(revealed, gridW, gridH),
    doors: snapshot.doors.filter(
      (door) => getGridBit(revealed, gridW, gridH, door.x, door.y) === 1,
    ),
    stamps: snapshot.stamps.filter(
      (stamp) => getGridBit(revealed, gridW, gridH, stamp.x, stamp.y) === 1,
    ),
    labels: snapshot.labels.filter((label) => isCellRevealed(label.x, label.y)),
    tokens: snapshot.tokens.filter(
      (token) => !token.isHidden && isCellRevealed(token.x, token.y),
    ),
  };
}
