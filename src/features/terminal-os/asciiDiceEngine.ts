import type { DieResult } from "../dice/types";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PolyMesh {
  vertices: Vec3[];
  faces: number[][];
  edges: Array<[number, number]>;
}

export interface AsciiDieBody {
  id: string;
  sides: number | "F";
  value: number;
  kept: boolean;
  tone: "crit" | "fumble" | "dropped" | "normal";
  x: number;
  y: number;
  z: number; // height above terminal plane (px)
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  radius: number;
  bounces: number;
  settled: boolean;
  settleTime: number;
  flickerPhase: number;
  impactFlash: number;
  scrambleVal: string;
  trail: Array<{ x: number; y: number; z: number; alpha: number }>;
  mesh: PolyMesh;
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function uniqueEdgesFromFaces(faces: number[][]): Array<[number, number]> {
  const seen = new Set<string>();
  const edges: Array<[number, number]> = [];
  for (const face of faces) {
    for (let i = 0; i < face.length; i += 1) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push([a, b]);
      }
    }
  }
  return edges;
}

function ensureOutwardWinding(vertices: Vec3[], faces: number[][]): number[][] {
  return faces.map((face) => {
    if (face.length < 3) return face;
    const a = vertices[face[0]];
    const b = vertices[face[1]];
    const c = vertices[face[2]];
    const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const ac = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
    const nx = ab.y * ac.z - ab.z * ac.y;
    const ny = ab.z * ac.x - ab.x * ac.z;
    const nz = ab.x * ac.y - ab.y * ac.x;
    const cx = face.reduce((s, idx) => s + vertices[idx].x, 0) / face.length;
    const cy = face.reduce((s, idx) => s + vertices[idx].y, 0) / face.length;
    const cz = face.reduce((s, idx) => s + vertices[idx].z, 0) / face.length;
    return nx * cx + ny * cy + nz * cz >= 0 ? face : [...face].reverse();
  });
}

function buildTetrahedron(): PolyMesh {
  const vertices = [
    { x: 1, y: 1, z: 1 },
    { x: -1, y: -1, z: 1 },
    { x: -1, y: 1, z: -1 },
    { x: 1, y: -1, z: -1 },
  ].map(normalize);
  const faces = ensureOutwardWinding(vertices, [
    [0, 1, 2],
    [0, 3, 1],
    [0, 2, 3],
    [1, 3, 2],
  ]);
  return { vertices, faces, edges: uniqueEdgesFromFaces(faces) };
}

function buildCube(): PolyMesh {
  const s = 0.72;
  const vertices: Vec3[] = [
    { x: -s, y: -s, z: -s },
    { x: s, y: -s, z: -s },
    { x: s, y: s, z: -s },
    { x: -s, y: s, z: -s },
    { x: -s, y: -s, z: s },
    { x: s, y: -s, z: s },
    { x: s, y: s, z: s },
    { x: -s, y: s, z: s },
  ];
  const faces = ensureOutwardWinding(vertices, [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [2, 3, 7, 6],
    [0, 3, 7, 4],
    [1, 2, 6, 5],
  ]);
  return { vertices, faces, edges: uniqueEdgesFromFaces(faces) };
}

function buildOctahedron(): PolyMesh {
  const vertices: Vec3[] = [
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
  ];
  const faces = ensureOutwardWinding(vertices, [
    [0, 2, 4],
    [2, 1, 4],
    [1, 3, 4],
    [3, 0, 4],
    [2, 0, 5],
    [1, 2, 5],
    [3, 1, 5],
    [0, 3, 5],
  ]);
  return { vertices, faces, edges: uniqueEdgesFromFaces(faces) };
}

function buildPentagonalBipyramid(): PolyMesh {
  const vertices: Vec3[] = [{ x: 0, y: 1.04, z: 0 }, { x: 0, y: -1.04, z: 0 }];
  for (let i = 0; i < 5; i += 1) {
    const a = (i * Math.PI * 2) / 5;
    vertices.push({ x: Math.cos(a), y: 0.14, z: Math.sin(a) });
  }
  for (let i = 0; i < 5; i += 1) {
    const a = ((i + 0.5) * Math.PI * 2) / 5;
    vertices.push({ x: Math.cos(a), y: -0.14, z: Math.sin(a) });
  }
  const faces: number[][] = [];
  for (let i = 0; i < 5; i += 1) {
    const u0 = 2 + i;
    const u1 = 2 + ((i + 1) % 5);
    const l0 = 7 + i;
    const lPrev = 7 + ((i + 4) % 5);
    faces.push([0, u0, l0, u1]);
    faces.push([1, l0, u0, lPrev]);
  }
  const fixed = ensureOutwardWinding(vertices, faces);
  return { vertices, faces: fixed, edges: uniqueEdgesFromFaces(fixed) };
}

function buildIcosahedron(): PolyMesh {
  const t = (1 + Math.sqrt(5)) / 2;
  const vertices = [
    { x: -1, y: t, z: 0 },
    { x: 1, y: t, z: 0 },
    { x: -1, y: -t, z: 0 },
    { x: 1, y: -t, z: 0 },
    { x: 0, y: -1, z: t },
    { x: 0, y: 1, z: t },
    { x: 0, y: -1, z: -t },
    { x: 0, y: 1, z: -t },
    { x: t, y: 0, z: -1 },
    { x: t, y: 0, z: 1 },
    { x: -t, y: 0, z: -1 },
    { x: -t, y: 0, z: 1 },
  ].map(normalize);
  const faces = ensureOutwardWinding(vertices, [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ]);
  return { vertices, faces, edges: uniqueEdgesFromFaces(faces) };
}

function buildDodecahedron(): PolyMesh {
  const ico = buildIcosahedron();
  // Dual of icosahedron: face centers become dodecahedron vertices
  const vertices = ico.faces.map((f) =>
    normalize({
      x: (ico.vertices[f[0]].x + ico.vertices[f[1]].x + ico.vertices[f[2]].x) / 3,
      y: (ico.vertices[f[0]].y + ico.vertices[f[1]].y + ico.vertices[f[2]].y) / 3,
      z: (ico.vertices[f[0]].z + ico.vertices[f[1]].z + ico.vertices[f[2]].z) / 3,
    }),
  );
  // Each icosahedron vertex is surrounded by 5 faces -> one pentagon face
  const faces: number[][] = [];
  for (let vi = 0; vi < ico.vertices.length; vi += 1) {
    const incident: number[] = [];
    ico.faces.forEach((f, fi) => {
      if (f.includes(vi)) incident.push(fi);
    });
    const axis = ico.vertices[vi];
    const ref = Math.abs(axis.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    const u = normalize({
      x: axis.y * ref.z - axis.z * ref.y,
      y: axis.z * ref.x - axis.x * ref.z,
      z: axis.x * ref.y - axis.y * ref.x,
    });
    const v = {
      x: axis.y * u.z - axis.z * u.y,
      y: axis.z * u.x - axis.x * u.z,
      z: axis.x * u.y - axis.y * u.x,
    };
    incident.sort((a, b) => {
      const pa = vertices[a];
      const pb = vertices[b];
      const aa = Math.atan2(
        pa.x * v.x + pa.y * v.y + pa.z * v.z,
        pa.x * u.x + pa.y * u.y + pa.z * u.z,
      );
      const ab = Math.atan2(
        pb.x * v.x + pb.y * v.y + pb.z * v.z,
        pb.x * u.x + pb.y * u.y + pb.z * u.z,
      );
      return aa - ab;
    });
    faces.push(incident);
  }
  const fixed = ensureOutwardWinding(vertices, faces);
  return { vertices, faces: fixed, edges: uniqueEdgesFromFaces(fixed) };
}

const MESH_CACHE: Record<string, PolyMesh> = {
  d4: buildTetrahedron(),
  d6: buildCube(),
  d8: buildOctahedron(),
  d10: buildPentagonalBipyramid(),
  d12: buildDodecahedron(),
  d20: buildIcosahedron(),
};

export function meshForSides(sides: number | "F"): PolyMesh {
  if (sides === "F") return MESH_CACHE.d6;
  const s = Number(sides);
  if (s <= 4) return MESH_CACHE.d4;
  if (s <= 6) return MESH_CACHE.d6;
  if (s <= 8) return MESH_CACHE.d8;
  if (s === 10 || s === 100) return MESH_CACHE.d10;
  if (s === 12) return MESH_CACHE.d12;
  return MESH_CACHE.d20;
}

export function classifyAsciiDieTone(
  die: DieResult,
): "crit" | "fumble" | "dropped" | "normal" {
  if (!die.kept) return "dropped";
  if (die.sides === "F") {
    return die.value > 0 ? "crit" : die.value < 0 ? "fumble" : "normal";
  }
  const s = Number(die.sides);
  if (s === 20) {
    if (die.value === 20) return "crit";
    if (die.value === 1) return "fumble";
  } else if (s === 100) {
    if (die.value <= 5) return "crit";
    if (die.value >= 96) return "fumble";
  } else if (s >= 4 && die.value === s) {
    return "crit";
  }
  return "normal";
}

export function formatAsciiDieValue(sides: number | "F", value: number): string {
  if (sides === "F") {
    return value > 0 ? "+" : value < 0 ? "-" : "0";
  }
  return String(value);
}

export function randomAsciiFace(sides: number | "F"): string {
  if (sides === "F") {
    return ["-", "0", "+"][Math.floor(Math.random() * 3)];
  }
  const max = Math.max(2, Number(sides) || 6);
  return String(1 + Math.floor(Math.random() * max));
}

export function spawnAsciiDiceBodies(
  dice: DieResult[],
  width: number,
  height: number,
  rollId: string,
  fallbackTotal = 0,
): AsciiDieBody[] {
  const list: DieResult[] = dice.length
    ? dice.slice(0, 12)
    : [{ value: fallbackTotal, sides: 20, kept: true, flags: "" }];
  const w = Math.max(360, width);
  const h = Math.max(260, height);
  const baseRadius = Math.max(40, Math.min(58, Math.min(w, h) * 0.088));
  const count = list.length;

  return list.map((die, idx) => {
    const spread = count === 1 ? 0 : (idx / (count - 1) - 0.5) * 2;
    const startX = Math.max(baseRadius + 24, w * 0.1 + (idx % 3) * 34);
    const startY = h * (0.64 + spread * 0.18) + (Math.random() - 0.5) * 24;
    const targetX = w * (0.48 + (Math.random() - 0.5) * 0.24 + spread * 0.12);
    const targetY = h * (0.48 + spread * 0.16 + (Math.random() - 0.5) * 0.16);
    const flight = 0.85 + Math.random() * 0.25;
    return {
      id: `${rollId}-${idx}`,
      sides: die.sides,
      value: die.value,
      kept: die.kept,
      tone: classifyAsciiDieTone(die),
      x: startX,
      y: Math.max(baseRadius + 20, Math.min(h - baseRadius - 60, startY)),
      z: 95 + idx * 18 + Math.random() * 36,
      vx: ((targetX - startX) / flight) * 1.45,
      vy: ((targetY - startY) / flight) * 1.35,
      vz: 140 + Math.random() * 110,
      rx: Math.random() * Math.PI * 2,
      ry: Math.random() * Math.PI * 2,
      rz: Math.random() * Math.PI * 2,
      wx: (Math.random() > 0.5 ? 1 : -1) * (8 + Math.random() * 7),
      wy: (Math.random() > 0.5 ? 1 : -1) * (8 + Math.random() * 7),
      wz: (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 5),
      radius: baseRadius,
      bounces: 0,
      settled: false,
      settleTime: 0,
      flickerPhase: Math.random() * 100,
      impactFlash: 0,
      scrambleVal: randomAsciiFace(die.sides),
      trail: [],
      mesh: meshForSides(die.sides),
    };
  });
}

export function stepAsciiDiceBodies(
  bodies: AsciiDieBody[],
  dtRaw: number,
  width: number,
  height: number,
  onBounce?: (intensity: number) => void,
): { allSettled: boolean } {
  const dt = Math.min(0.04, Math.max(0.004, dtRaw));
  const gravity = 1550;
  const padX = 28;
  const padTop = 34;
  const padBottom = 86; // leave clean room for compact result strip at bottom

  let allSettled = true;

  for (const b of bodies) {
    b.flickerPhase += dt * 32;
    b.impactFlash = Math.max(0, b.impactFlash - dt * 4.5);

    if (b.settled) {
      b.settleTime += dt;
      // Gently ease rotation to a clean iconic 3D showcase tilt
      const targetRx = b.sides === 6 || b.sides === "F" ? 0.36 : 0.24;
      const targetRy = b.sides === 6 || b.sides === "F" ? -0.42 : 0.32;
      const targetRz = 0;
      const ease = 1 - Math.exp(-8 * dt);
      b.rx += (targetRx - b.rx) * ease;
      b.ry += (targetRy - b.ry) * ease;
      b.rz += (targetRz - b.rz) * ease;
      if (b.trail.length) {
        b.trail = b.trail
          .map((t) => ({ ...t, alpha: t.alpha - dt * 3.5 }))
          .filter((t) => t.alpha > 0.04);
      }
      continue;
    }

    allSettled = false;

    // Record decaying ASCII afterimage trail while fast
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > 75 || b.z > 14) {
      b.trail.push({ x: b.x, y: b.y, z: b.z, alpha: 0.42 });
      if (b.trail.length > 5) b.trail.shift();
    }
    b.trail = b.trail
      .map((t) => ({ ...t, alpha: t.alpha - dt * 2.2 }))
      .filter((t) => t.alpha > 0.04);

    // Linear + vertical bounce kinematics
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vz -= gravity * dt;
    b.z += b.vz * dt;

    if (b.z <= 0) {
      b.z = 0;
      if (Math.abs(b.vz) > 110) {
        b.vz = -b.vz * 0.54;
        b.vx *= 0.84;
        b.vy *= 0.84;
        b.wx *= 0.78;
        b.wy *= 0.78;
        b.wz *= 0.78;
        b.bounces += 1;
        b.impactFlash = 1;
        onBounce?.(Math.min(1, Math.abs(b.vz) / 420));
      } else {
        b.vz = 0;
      }
    }

    // Air/surface friction
    const drag = b.z > 1 ? Math.exp(-1.1 * dt) : Math.exp(-3.4 * dt);
    const spinDrag = b.z > 1 ? Math.exp(-0.9 * dt) : Math.exp(-3.6 * dt);
    b.vx *= drag;
    b.vy *= drag;
    b.wx *= spinDrag;
    b.wy *= spinDrag;
    b.wz *= spinDrag;

    b.rx += b.wx * dt;
    b.ry += b.wy * dt;
    b.rz += b.wz * dt;

    // Wall bounces inside terminal viewport
    const minX = padX + b.radius;
    const maxX = Math.max(minX + 10, width - padX - b.radius);
    const minY = padTop + b.radius;
    const maxY = Math.max(minY + 10, height - padBottom - b.radius);

    if (b.x < minX) {
      b.x = minX;
      b.vx = Math.abs(b.vx) * 0.72;
      b.impactFlash = 0.85;
      onBounce?.(0.5);
    } else if (b.x > maxX) {
      b.x = maxX;
      b.vx = -Math.abs(b.vx) * 0.72;
      b.impactFlash = 0.85;
      onBounce?.(0.5);
    }
    if (b.y < minY) {
      b.y = minY;
      b.vy = Math.abs(b.vy) * 0.72;
      b.impactFlash = 0.85;
      onBounce?.(0.5);
    } else if (b.y > maxY) {
      b.y = maxY;
      b.vy = -Math.abs(b.vy) * 0.72;
      b.impactFlash = 0.85;
      onBounce?.(0.5);
    }

    // Update scrambled face readout while spinning
    if (Math.floor(b.flickerPhase) % 2 === 0) {
      b.scrambleVal = randomAsciiFace(b.sides);
    }

    const totalSpeed = Math.hypot(b.vx, b.vy) + Math.abs(b.vz);
    const spinSpeed = Math.hypot(b.wx, b.wy, b.wz);
    if (b.z <= 0.5 && totalSpeed < 22 && spinSpeed < 1.35) {
      b.settled = true;
      b.vx = 0;
      b.vy = 0;
      b.vz = 0;
      b.wx = 0;
      b.wy = 0;
      b.wz = 0;
      b.impactFlash = 1;
      b.scrambleVal = formatAsciiDieValue(b.sides, b.value);
      onBounce?.(0.65);
    }
  }

  // Pairwise soft separation so dice collide & scatter cleanly across the terminal panel
  for (let i = 0; i < bodies.length; i += 1) {
    for (let j = i + 1; j < bodies.length; j += 1) {
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const minDist = (a.radius + b.radius) * 1.18;
      if (dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.5;
        if (!a.settled) {
          a.x -= nx * overlap;
          a.y -= ny * overlap;
        }
        if (!b.settled) {
          b.x += nx * overlap;
          b.y += ny * overlap;
        }
        if (!a.settled || !b.settled) {
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const relDot = rvx * nx + rvy * ny;
          if (relDot < 0) {
            const impulse = -relDot * 0.72;
            if (!a.settled) {
              a.vx -= impulse * nx;
              a.vy -= impulse * ny;
              a.impactFlash = Math.max(a.impactFlash, 0.65);
            }
            if (!b.settled) {
              b.vx += impulse * nx;
              b.vy += impulse * ny;
              b.impactFlash = Math.max(b.impactFlash, 0.65);
            }
          }
        }
      }
    }
  }

  return { allSettled };
}

export function settleAsciiDiceBodiesNow(
  bodies: AsciiDieBody[],
  width: number,
  height: number,
): void {
  const safeW = Math.max(300, width || 900);
  const safeH = Math.max(200, height || 520);
  for (let i = 0; i < 240; i += 1) {
    const res = stepAsciiDiceBodies(bodies, 0.025, safeW, safeH);
    if (res.allSettled) break;
  }
  for (const body of bodies) {
    body.settled = true;
    body.z = 0;
    body.vx = 0;
    body.vy = 0;
    body.vz = 0;
    body.wx = 0;
    body.wy = 0;
    body.wz = 0;
    body.impactFlash = 0;
    body.trail = [];
    body.x = Math.max(body.radius, Math.min(safeW - body.radius, body.x));
    body.y = Math.max(body.radius, Math.min(safeH - body.radius, body.y));
    body.scrambleVal = formatAsciiDieValue(body.sides, body.value);
  }
}

export function rotatePoint3D(p: Vec3, rx: number, ry: number, rz: number): Vec3 {
  // X rotation
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y1 = p.y * cx - p.z * sx;
  const z1 = p.y * sx + p.z * cx;
  const x1 = p.x;
  // Y rotation
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = x1 * cy + z1 * sy;
  const z2 = -x1 * sy + z1 * cy;
  const y2 = y1;
  // Z rotation
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return {
    x: x2 * cz - y2 * sz,
    y: x2 * sz + y2 * cz,
    z: z2,
  };
}
