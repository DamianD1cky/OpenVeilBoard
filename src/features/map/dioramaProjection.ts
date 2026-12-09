export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  depth: number;
}

export interface DioramaCameraState {
  yaw: number;
  pitch: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface CameraBasis {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
  scale: number;
  centerX: number;
  centerY: number;
  target: Vec3;
}

const DEG_TO_RAD = Math.PI / 180;

export function normalizeVec3(vec: Vec3): Vec3 {
  const length = Math.hypot(vec.x, vec.y, vec.z) || 1;
  return {
    x: vec.x / length,
    y: vec.y / length,
    z: vec.z / length,
  };
}

export function dotVec3(first: Vec3, second: Vec3): number {
  return first.x * second.x + first.y * second.y + first.z * second.z;
}

export function crossVec3(first: Vec3, second: Vec3): Vec3 {
  return {
    x: first.y * second.z - first.z * second.y,
    y: first.z * second.x - first.x * second.z,
    z: first.x * second.y - first.y * second.x,
  };
}

export function subVec3(first: Vec3, second: Vec3): Vec3 {
  return {
    x: first.x - second.x,
    y: first.y - second.y,
    z: first.z - second.z,
  };
}

export function computeCameraBasis(
  camera: DioramaCameraState,
  viewportWidth: number,
  viewportHeight: number,
  plotSize: number,
): CameraBasis {
  const yawRad = camera.yaw * DEG_TO_RAD;
  const pitchRad = Math.max(16, Math.min(82, camera.pitch)) * DEG_TO_RAD;

  const cosYaw = Math.cos(yawRad);
  const sinYaw = Math.sin(yawRad);
  const cosPitch = Math.cos(pitchRad);
  const sinPitch = Math.sin(pitchRad);

  const forward: Vec3 = {
    x: cosYaw * cosPitch,
    y: sinYaw * cosPitch,
    z: sinPitch,
  };

  const right: Vec3 = {
    x: -sinYaw,
    y: cosYaw,
    z: 0,
  };

  const up: Vec3 = {
    x: -cosYaw * sinPitch,
    y: -sinYaw * sinPitch,
    z: cosPitch,
  };

  const baseSpan = Math.max(240, Math.min(viewportWidth * 0.84, viewportHeight * 0.84));
  const scale = (baseSpan / (plotSize * 1.48)) * camera.zoom;

  return {
    right,
    up,
    forward,
    scale,
    centerX: viewportWidth * 0.5,
    centerY: viewportHeight * 0.52,
    target: {
      x: camera.targetX,
      y: camera.targetY,
      z: camera.targetZ,
    },
  };
}

export function projectWorldToScreen(
  basis: CameraBasis,
  worldX: number,
  worldY: number,
  worldZ: number,
): ScreenPoint {
  const relX = worldX - basis.target.x;
  const relY = worldY - basis.target.y;
  const relZ = worldZ - basis.target.z;

  const projRight =
    relX * basis.right.x + relY * basis.right.y + relZ * basis.right.z;
  const projUp = relX * basis.up.x + relY * basis.up.y + relZ * basis.up.z;
  const depth =
    relX * basis.forward.x + relY * basis.forward.y + relZ * basis.forward.z;

  return {
    x: basis.centerX + projRight * basis.scale,
    y: basis.centerY - projUp * basis.scale,
    depth,
  };
}

export function unprojectScreenToPlane(
  basis: CameraBasis,
  screenX: number,
  screenY: number,
  planeZ = 0,
): { x: number; y: number } {
  const projRight = (screenX - basis.centerX) / basis.scale;
  const projUp = (basis.centerY - screenY) / basis.scale;
  const relZ = planeZ - basis.target.z;

  const rhsRight = projRight - relZ * basis.right.z;
  const rhsUp = projUp - relZ * basis.up.z;

  const det = basis.right.x * basis.up.y - basis.right.y * basis.up.x;
  if (Math.abs(det) < 1e-6) {
    return { x: basis.target.x, y: basis.target.y };
  }

  const relX = (rhsRight * basis.up.y - basis.right.y * rhsUp) / det;
  const relY = (basis.right.x * rhsUp - rhsRight * basis.up.x) / det;

  return {
    x: basis.target.x + relX,
    y: basis.target.y + relY,
  };
}

export function sunDirectionFromAngles(
  azimuthDeg: number,
  elevationDeg: number,
): Vec3 {
  const azRad = azimuthDeg * DEG_TO_RAD;
  const elRad = elevationDeg * DEG_TO_RAD;
  return normalizeVec3({
    x: Math.cos(azRad) * Math.cos(elRad),
    y: Math.sin(azRad) * Math.cos(elRad),
    z: Math.sin(elRad),
  });
}

export function signedArea2D(ring: Array<{ x: number; y: number }>): number {
  let area = 0;
  for (let idx = 0; idx < ring.length; idx += 1) {
    const curr = ring[idx];
    const next = ring[(idx + 1) % ring.length];
    area += curr.x * next.y - next.x * curr.y;
  }
  return area * 0.5;
}

export function ensureCCW<T extends { x: number; y: number }>(ring: T[]): T[] {
  return signedArea2D(ring) < 0 ? [...ring].reverse() : ring;
}

export function pointInRing2D(
  worldX: number,
  worldY: number,
  ring: Array<{ x: number; y: number }>,
): boolean {
  let inside = false;
  for (
    let currIdx = 0, prevIdx = ring.length - 1;
    currIdx < ring.length;
    prevIdx = currIdx++
  ) {
    const curr = ring[currIdx];
    const prev = ring[prevIdx];
    const intersects =
      curr.y > worldY !== prev.y > worldY &&
      worldX <
        ((prev.x - curr.x) * (worldY - curr.y)) / (prev.y - curr.y || 1e-6) +
          curr.x;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

export function parseHexColor(hex: string): [number, number, number] {
  const cleaned = hex.replace("#", "").trim();
  if (cleaned.length === 3) {
    const red = parseInt(cleaned[0] + cleaned[0], 16);
    const green = parseInt(cleaned[1] + cleaned[1], 16);
    const blue = parseInt(cleaned[2] + cleaned[2], 16);
    return [red, green, blue];
  }
  const value = parseInt(cleaned.slice(0, 6), 16);
  if (Number.isNaN(value)) {
    return [180, 170, 155];
  }
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function mixHexColors(
  firstHex: string,
  secondHex: string,
  ratio: number,
): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const [red1, green1, blue1] = parseHexColor(firstHex);
  const [red2, green2, blue2] = parseHexColor(secondHex);
  const red = Math.round(red1 + (red2 - red1) * clamped);
  const green = Math.round(green1 + (green2 - green1) * clamped);
  const blue = Math.round(blue1 + (blue2 - blue1) * clamped);
  return `#${red.toString(16).padStart(2, "0")}${green.toString(16).padStart(2, "0")}${blue.toString(16).padStart(2, "0")}`;
}

export function shadeSurfaceColor(
  baseHex: string,
  normal: Vec3,
  sunDir: Vec3,
  ambientTint: string,
  ambientStrength: number,
): string {
  const alignment = dotVec3(normal, sunDir);
  let shaded = baseHex;
  if (alignment > 0.35) {
    shaded = mixHexColors(
      baseHex,
      "#fff8e4",
      Math.min(0.24, (alignment - 0.35) * 0.32),
    );
  } else if (alignment < 0) {
    shaded = mixHexColors(baseHex, "#3c3548", Math.min(0.42, -alignment * 0.42));
  } else {
    shaded = mixHexColors(baseHex, "#6b5f68", (0.35 - alignment) * 0.25);
  }
  if (ambientStrength > 0.001) {
    shaded = mixHexColors(shaded, ambientTint, ambientStrength);
  }
  return shaded;
}

export function shortestAngleDeltaDeg(
  currentDeg: number,
  targetDeg: number,
): number {
  let delta = (((targetDeg - currentDeg + 180) % 360) + 360) % 360 - 180;
  if (delta < -180) delta += 360;
  return delta;
}

export interface WorldBounds3D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface ScreenBounds2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SortableVolume {
  depth: number;
  bounds: WorldBounds3D;
  screen: ScreenBounds2D;
}

export function projectBoundsToScreen(
  basis: CameraBasis,
  bounds: WorldBounds3D,
): ScreenBounds2D {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const xs = [bounds.minX, bounds.maxX];
  const ys = [bounds.minY, bounds.maxY];
  const zs = [bounds.minZ, bounds.maxZ];
  for (const wx of xs) {
    for (const wy of ys) {
      for (const wz of zs) {
        const pt = projectWorldToScreen(basis, wx, wy, wz);
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
    }
  }
  return { minX, maxX, minY, maxY };
}

export function sortVolumesTopological<T extends SortableVolume>(
  items: T[],
  basis: CameraBasis,
): T[] {
  const count = items.length;
  if (count <= 1) return items;

  const ordered = [...items].sort((first, second) => first.depth - second.depth);
  const edges: number[][] = Array.from({ length: count }, () => []);
  const inDegree = new Int32Array(count);
  const eps = 0.08;
  const fx = basis.forward.x;
  const fy = basis.forward.y;
  const fz = basis.forward.z;

  for (let idxA = 0; idxA < count; idxA += 1) {
    const first = ordered[idxA];
    const scrA = first.screen;
    const boxA = first.bounds;
    for (let idxB = idxA + 1; idxB < count; idxB += 1) {
      const second = ordered[idxB];
      const scrB = second.screen;
      if (
        scrA.maxX <= scrB.minX ||
        scrB.maxX <= scrA.minX ||
        scrA.maxY <= scrB.minY ||
        scrB.maxY <= scrA.minY
      ) {
        continue;
      }

      const boxB = second.bounds;
      let firstBehind = false;
      let secondBehind = false;

      if (fx > 0.01) {
        if (boxA.maxX <= boxB.minX + eps) firstBehind = true;
        else if (boxB.maxX <= boxA.minX + eps) secondBehind = true;
      } else if (fx < -0.01) {
        if (boxA.minX >= boxB.maxX - eps) firstBehind = true;
        else if (boxB.minX >= boxA.maxX - eps) secondBehind = true;
      }

      if (fy > 0.01) {
        if (boxA.maxY <= boxB.minY + eps) firstBehind = true;
        else if (boxB.maxY <= boxA.minY + eps) secondBehind = true;
      } else if (fy < -0.01) {
        if (boxA.minY >= boxB.maxY - eps) firstBehind = true;
        else if (boxB.minY >= boxA.maxY - eps) secondBehind = true;
      }

      if (fz > 0.01) {
        if (boxA.maxZ <= boxB.minZ + eps) firstBehind = true;
        else if (boxB.maxZ <= boxA.minZ + eps) secondBehind = true;
      }

      if (firstBehind && !secondBehind) {
        edges[idxA].push(idxB);
        inDegree[idxB] += 1;
      } else if (secondBehind && !firstBehind) {
        edges[idxB].push(idxA);
        inDegree[idxA] += 1;
      }
    }
  }

  const visited = new Uint8Array(count);
  const result: T[] = [];

  while (result.length < count) {
    let pick = -1;
    for (let idx = 0; idx < count; idx += 1) {
      if (!visited[idx] && inDegree[idx] === 0) {
        pick = idx;
        break;
      }
    }
    if (pick === -1) {
      for (let idx = 0; idx < count; idx += 1) {
        if (!visited[idx]) {
          pick = idx;
          break;
        }
      }
    }
    visited[pick] = 1;
    result.push(ordered[pick]);
    for (const nextIdx of edges[pick]) {
      inDegree[nextIdx] -= 1;
    }
  }

  return result;
}
