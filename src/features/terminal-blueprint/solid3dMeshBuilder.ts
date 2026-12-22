import { decodeHoloFloor } from "./holo3dEngine.ts";
import type {
  BlueprintDoor,
  BlueprintFloorSnapshot,
  BlueprintLabel,
  BlueprintStamp,
  BlueprintToken,
} from "./types.ts";

export interface SolidRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SolidFogEdge {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}

export interface SolidFloorLayout {
  floorId: string;
  code: string;
  title: string;
  gridW: number;
  gridH: number;
  walkableBright: SolidRect[];
  walkableDim: SolidRect[];
  wallsBright: SolidRect[];
  wallsDim: SolidRect[];
  doors: BlueprintDoor[];
  stamps: BlueprintStamp[];
  labels: BlueprintLabel[];
  notePins: BlueprintLabel[];
  tokens: BlueprintToken[];
  fogEdges: SolidFogEdge[];
  cellKind: Uint8Array;
}

export interface SolidShaftLink {
  kind: "elevator" | "stairs";
  x: number;
  z: number;
  upperY: number;
  lowerY: number;
}

export const SOLID_WALL_HEIGHT = 1.32;
export const SOLID_FLOOR_THICKNESS = 0.22;
export const SOLID_FLOOR_SPACING = 4.6;

export function greedyMeshGrid(
  gridW: number,
  gridH: number,
  cellKind: Uint8Array,
  targetKind: number,
): SolidRect[] {
  const visited = new Uint8Array(gridW * gridH);
  const rects: SolidRect[] = [];

  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const idx = y * gridW + x;
      if (visited[idx] || cellKind[idx] !== targetKind) continue;

      let w = 1;
      while (
        x + w < gridW &&
        !visited[y * gridW + (x + w)] &&
        cellKind[y * gridW + (x + w)] === targetKind
      ) {
        w += 1;
      }

      let h = 1;
      outer: while (y + h < gridH) {
        for (let dx = 0; dx < w; dx += 1) {
          const nIdx = (y + h) * gridW + (x + dx);
          if (visited[nIdx] || cellKind[nIdx] !== targetKind) {
            break outer;
          }
        }
        h += 1;
      }

      for (let dy = 0; dy < h; dy += 1) {
        for (let dx = 0; dx < w; dx += 1) {
          visited[(y + dy) * gridW + (x + dx)] = 1;
        }
      }

      rects.push({ x, y, w, h });
    }
  }

  return rects;
}

export function buildSolidFloorLayout(
  snapshot: BlueprintFloorSnapshot,
  fogEnforced: boolean,
): SolidFloorLayout {
  const decoded = decodeHoloFloor(snapshot, fogEnforced);
  const { gridW, gridH, cellKind, doorMap, fogEdges } = decoded;

  const walkableBright = greedyMeshGrid(gridW, gridH, cellKind, 1);
  const walkableDim = fogEnforced
    ? []
    : greedyMeshGrid(gridW, gridH, cellKind, 2);
  const wallsBright = greedyMeshGrid(gridW, gridH, cellKind, 3);
  const wallsDim = fogEnforced ? [] : greedyMeshGrid(gridW, gridH, cellKind, 4);

  const doors = Array.from(doorMap.values());

  const stamps = snapshot.stamps.filter((stamp) => {
    if (stamp.x < 0 || stamp.x >= gridW || stamp.y < 0 || stamp.y >= gridH) {
      return false;
    }
    const k = cellKind[stamp.y * gridW + stamp.x];
    if (fogEnforced) return k === 1;
    return k === 1 || k === 2;
  });

  const visibleLabels = snapshot.labels.filter((label) => {
    const lx = Math.floor(label.x);
    const ly = Math.floor(label.y);
    if (lx < 0 || lx >= gridW || ly < 0 || ly >= gridH) {
      return false;
    }
    const k = cellKind[ly * gridW + lx];
    if (fogEnforced) return k === 1;
    return k === 1 || k === 2 || (Boolean(label.noteId) && k !== 0);
  });
  const labels = visibleLabels.filter((label) => !label.noteId);
  const notePins = visibleLabels.filter((label) => Boolean(label.noteId));

  const tokens = snapshot.tokens.filter((tok) => {
    if (fogEnforced && tok.isHidden) return false;
    const tx = Math.floor(tok.x);
    const ty = Math.floor(tok.y);
    if (tx < 0 || tx >= gridW || ty < 0 || ty >= gridH) return false;
    if (fogEnforced) {
      return cellKind[ty * gridW + tx] === 1;
    }
    return true;
  });

  return {
    floorId: snapshot.header.id,
    code: snapshot.header.code,
    title: snapshot.header.title,
    gridW,
    gridH,
    walkableBright,
    walkableDim,
    wallsBright,
    wallsDim,
    doors,
    stamps,
    labels,
    notePins,
    tokens,
    fogEdges,
    cellKind,
  };
}

export function computeVerticalShaftLinks(
  floorsWithY: Array<{ layout: SolidFloorLayout; baseY: number }>,
): SolidShaftLink[] {
  if (floorsWithY.length < 2) return [];
  const ordered = [...floorsWithY].sort((a, b) => b.baseY - a.baseY);
  const links: SolidShaftLink[] = [];

  for (let i = 0; i < ordered.length - 1; i += 1) {
    const upper = ordered[i]!;
    const lower = ordered[i + 1]!;
    const upperShafts = upper.layout.stamps.filter(
      (s): s is BlueprintStamp & { kind: "elevator" | "stairs" } =>
        s.kind === "elevator" || s.kind === "stairs",
    );
    const lowerShafts = lower.layout.stamps.filter(
      (s): s is BlueprintStamp & { kind: "elevator" | "stairs" } =>
        s.kind === "elevator" || s.kind === "stairs",
    );
    for (const us of upperShafts) {
      const match = lowerShafts.find(
        (ls) =>
          ls.kind === us.kind &&
          Math.abs(ls.x - us.x) <= 1 &&
          Math.abs(ls.y - us.y) <= 1,
      );
      if (!match) continue;
      links.push({
        kind: us.kind,
        x: us.x + 0.5,
        z: us.y + 0.5,
        upperY: upper.baseY - SOLID_FLOOR_THICKNESS,
        lowerY: lower.baseY + SOLID_WALL_HEIGHT * 0.9,
      });
    }
  }
  return links;
}
