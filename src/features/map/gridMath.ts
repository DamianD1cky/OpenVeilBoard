import type { MapGridConfig } from "./types";

const SQRT3 = Math.sqrt(3);

export interface GridCell {
  col: number;
  row: number;
}

export interface Point2D {
  x: number;
  y: number;
}

function axialRound(q: number, r: number): { q: number; r: number } {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const qDiff = Math.abs(rq - q);
  const rDiff = Math.abs(rr - r);
  const sDiff = Math.abs(rs - s);
  if (qDiff > rDiff && qDiff > sDiff) rq = -rr - rs;
  else if (rDiff > sDiff) rr = -rq - rs;
  return { q: rq, r: rr };
}

function offsetToAxial(
  col: number,
  row: number,
  oddR: boolean,
): { q: number; r: number } {
  const q = oddR ? col - ((row - (row & 1)) >> 1) : col - ((row + (row & 1)) >> 1);
  return { q, r: row };
}

function axialToOffset(q: number, r: number, oddR: boolean): GridCell {
  const col = oddR ? q + ((r - (r & 1)) >> 1) : q + ((r + (r & 1)) >> 1);
  return { col, row: r };
}

export function isHexGrid(type: MapGridConfig["type"]): boolean {
  return type === "hex-even-r" || type === "hex-odd-r";
}

export function worldToCell(
  wx: number,
  wy: number,
  grid: MapGridConfig,
): GridCell {
  const s = Math.max(8, grid.sizePx);
  const x = wx - grid.offsetX;
  const y = wy - grid.offsetY;
  if (isHexGrid(grid.type)) {
    const oddR = grid.type === "hex-odd-r";
    const radius = s / SQRT3;
    // In Foundry "Hexagonal Rows: Even", even rows are shifted right by s/2.
    const fx = oddR ? x - s * 0.5 : x - s;
    const fy = y - radius;
    const q = ((SQRT3 / 3) * fx - (1 / 3) * fy) / radius;
    const r = ((2 / 3) * fy) / radius;
    const rounded = axialRound(q, r);
    return axialToOffset(rounded.q, rounded.r, oddR);
  }
  return {
    col: Math.floor(x / s),
    row: Math.floor(y / s),
  };
}

export function cellToWorld(cell: GridCell, grid: MapGridConfig): Point2D {
  const s = Math.max(8, grid.sizePx);
  if (isHexGrid(grid.type)) {
    const oddR = grid.type === "hex-odd-r";
    const radius = s / SQRT3;
    const rowStep = radius * 1.5;
    const shifted = oddR ? (cell.row & 1) !== 0 : (cell.row & 1) === 0;
    const shift = shifted ? s * 0.5 : 0;
    return {
      x: grid.offsetX + cell.col * s + shift + s * 0.5,
      y: grid.offsetY + cell.row * rowStep + radius,
    };
  }
  return {
    x: grid.offsetX + (cell.col + 0.5) * s,
    y: grid.offsetY + (cell.row + 0.5) * s,
  };
}

/**
 * Snap a world point to grid.
 * - Square: odd sizes (1, 3) snap to cell center; even size (2) snaps to grid intersections!
 * - Hex: Size 1 & 3 snap to hex center; Size 2 (Lancer 3-hex cluster) snaps to nearest hex vertex!
 */
export function snapWorldToGrid(
  wx: number,
  wy: number,
  grid: MapGridConfig,
  tokenSize = 1,
): Point2D {
  if (grid.type === "none") return { x: wx, y: wy };
  const s = Math.max(8, grid.sizePx);

  if (grid.type === "square") {
    if (Math.round(tokenSize) === 2) {
      return {
        x: grid.offsetX + Math.round((wx - grid.offsetX) / s) * s,
        y: grid.offsetY + Math.round((wy - grid.offsetY) / s) * s,
      };
    }
    const cell = worldToCell(wx, wy, grid);
    return cellToWorld(cell, grid);
  }

  // Hex grid
  const center = cellToWorld(worldToCell(wx, wy, grid), grid);
  if (Math.round(tokenSize) === 2) {
    // Snap to closest of the 6 vertices around the nearest hex center (3-hex Lancer Size 2 center)
    const radius = s / SQRT3;
    let best = center;
    let bestDist = Infinity;
    for (let i = 0; i < 6; i++) {
      const ang = ((60 * i - 30) * Math.PI) / 180;
      const vx = center.x + Math.cos(ang) * radius;
      const vy = center.y + Math.sin(ang) * radius;
      const d = Math.hypot(wx - vx, wy - vy);
      if (d < bestDist) {
        bestDist = d;
        best = { x: vx, y: vy };
      }
    }
    return best;
  }
  return center;
}

export function measureSegmentCells(
  a: Point2D,
  b: Point2D,
  grid: MapGridConfig,
): number {
  const s = Math.max(8, grid.sizePx);
  if (grid.type === "none") {
    return Math.hypot(b.x - a.x, b.y - a.y) / s;
  }
  if (isHexGrid(grid.type)) {
    const oddR = grid.type === "hex-odd-r";
    const ca = worldToCell(a.x, a.y, grid);
    const cb = worldToCell(b.x, b.y, grid);
    const aa = offsetToAxial(ca.col, ca.row, oddR);
    const ab = offsetToAxial(cb.col, cb.row, oddR);
    const dq = aa.q - ab.q;
    const dr = aa.r - ab.r;
    const ds = -aa.q - aa.r - (-ab.q - ab.r);
    return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
  }
  const ca = worldToCell(a.x, a.y, grid);
  const cb = worldToCell(b.x, b.y, grid);
  const dx = Math.abs(ca.col - cb.col);
  const dy = Math.abs(ca.row - cb.row);
  if (grid.measurement === "euclidean") {
    return Math.hypot(b.x - a.x, b.y - a.y) / s;
  }
  if (grid.measurement === "alternating") {
    // 5e / Pathfinder 1-2-1-2 diagonal rule
    const diag = Math.min(dx, dy);
    const straight = Math.max(dx, dy) - diag;
    return straight + diag + Math.floor(diag / 2);
  }
  return Math.max(dx, dy);
}

export function measurePolyline(
  points: Point2D[],
  grid: MapGridConfig,
): { cells: number; formatted: string } {
  if (points.length < 2) {
    return { cells: 0, formatted: `0 ${grid.unitLabel}` };
  }
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += measureSegmentCells(points[i - 1], points[i], grid);
  }
  const roundedCells =
    grid.measurement === "euclidean" || grid.type === "none"
      ? Math.round(total * 10) / 10
      : Math.round(total);
  const units = Math.round(roundedCells * grid.unitPerCell * 10) / 10;
  const suffix =
    grid.unitPerCell !== 1 ? ` (${roundedCells}格)` : "";
  return {
    cells: roundedCells,
    formatted: `${units} ${grid.unitLabel}${suffix}`,
  };
}

/**
 * Compute world radius of a token based on grid cell width & Size (0.5, 1, 2, 3).
 */
export function tokenWorldRadius(size: number, grid: MapGridConfig): number {
  const s = Math.max(16, grid.sizePx);
  if (size <= 0.5) return s * 0.34;
  if (size <= 1) return s * 0.45;
  if (size <= 2) return isHexGrid(grid.type) ? s * 0.86 : s * 0.94;
  return isHexGrid(grid.type) ? s * 1.32 : s * 1.42;
}
