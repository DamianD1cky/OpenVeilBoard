import type { Point2D } from "./gridMath.ts";
import type { MapGridConfig } from "./types";

export interface GridCalibrationState {
  mode: "points" | "manual";
  cells: number;
  start: Point2D | null;
  end: Point2D | null;
  grid: MapGridConfig | null;
  error: string | null;
}

export function normalizeCalibrationCells(cells: number): number {
  return Number.isFinite(cells)
    ? Math.max(1, Math.min(100, Math.round(cells)))
    : 5;
}

export function calibrateSquareGrid(
  start: Point2D,
  end: Point2D,
  cells: number,
  grid: MapGridConfig,
): { grid: MapGridConfig | null; error: string | null } {
  if (![start.x, start.y, end.x, end.y].every(Number.isFinite)) {
    return { grid: null, error: "取点无效，请重新点选。" };
  }
  const sizePx = Math.abs(end.x - start.x) / normalizeCalibrationCells(cells);
  if (sizePx < 12) {
    return { grid: null, error: "两点太近，请点选更远的交点，或减少跨格数。" };
  }
  if (Math.abs(end.y - start.y) > Math.max(2, sizePx * 0.2)) {
    return { grid: null, error: "请在同一横线上点选终点；暂不支持旋转网格。" };
  }
  const modulo = (value: number) => ((value % sizePx) + sizePx) % sizePx;
  return {
    grid: {
      ...grid,
      type: "square",
      measurement: grid.measurement === "hex" ? "chebyshev" : grid.measurement,
      sizePx,
      offsetX: modulo(start.x),
      offsetY: modulo(start.y),
    },
    error: null,
  };
}
