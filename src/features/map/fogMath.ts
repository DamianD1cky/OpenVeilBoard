import type { FogShape } from "./types.ts";

export function isPointRevealedByFog(
  x: number,
  y: number,
  fogEnabled: boolean,
  fogShapes: readonly FogShape[],
): boolean {
  if (!fogEnabled) return true;
  if (!Array.isArray(fogShapes) || fogShapes.length === 0) return false;
  let revealed = false;
  for (const shape of fogShapes) {
    if (!shape || shape.shape !== "rect") continue;
    if (shape.mode !== "reveal" && shape.mode !== "cover") continue;
    if (!Array.isArray(shape.points) || shape.points.length < 2) continue;
    const ptA = shape.points[0];
    const ptB = shape.points[1];
    if (
      !ptA ||
      !ptB ||
      !Number.isFinite(ptA.x) ||
      !Number.isFinite(ptA.y) ||
      !Number.isFinite(ptB.x) ||
      !Number.isFinite(ptB.y)
    ) {
      continue;
    }
    const minX = Math.min(ptA.x, ptB.x);
    const maxX = Math.max(ptA.x, ptB.x);
    const minY = Math.min(ptA.y, ptB.y);
    const maxY = Math.max(ptA.y, ptB.y);
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
      revealed = shape.mode === "reveal";
    }
  }
  return revealed;
}
