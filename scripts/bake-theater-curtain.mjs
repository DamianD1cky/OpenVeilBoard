#!/usr/bin/env node
/**
 * Offline High-Poly Cloth Physics Baker for OpenVeilBoard's TheaterCurtains3D.
 *
 * Simulates a high-resolution (128 x 48 = 6,144 vertices / 12,000 triangles per half)
 * heavy velvet theater curtain using multi-substep XPBD/Verlet cloth physics with
 * structural, shear, and multi-scale bending constraints, then bakes two seamless
 * animation tracks into a compact GPU-ready IEEE-754 float16 Vertex Animation Texture
 * (VAT) binary (`public/models/theater-curtain-vat.bin`):
 *
 *   Track 0 (DRAW, 24 frames): Settled Closed (0) -> Lush Physical Draw -> Settled Open (23)
 *   Track 1 (DROP, 12 frames): Overhead Plunge & Air Billow (0) -> Seamless Land (11 === DRAW 0)
 *
 * Binary layout (little-endian):
 *   Header (32 bytes, 8 x uint32):
 *     [0] magic       = 0x56415431 ('VAT1')
 *     [1] version     = 1
 *     [2] cols        = 128
 *     [3] rows        = 48
 *     [4] drawFrames  = 24
 *     [5] dropFrames  = 12
 *     [6] bakedOpenSpanX10000 (e.g. 2100 = 0.2100)
 *     [7] reserved    = 0
 *   Payload (cols * rows * totalFrames * 4 x uint16 IEEE-754 float16):
 *     R = nx       in [0, 1]      (0 = outer screen edge, 1 = center seam)
 *     G = dy       in [0, +inf)   (meters strictly >= 0 above restY plane)
 *     B = nz       in [-0.55, 0.55] (normalized top -0.5 -> bottom +0.5)
 *     A = creaseAO in [0, 1]      (baked fold-valley ambient occlusion)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(
  __dirname,
  "../public/models/theater-curtain-vat.bin",
);

const COLS = 128;
const ROWS = 48;
const COUNT = COLS * ROWS;
const DRAW_FRAMES = 24;
const DROP_FRAMES = 12;
const TOTAL_FRAMES = DRAW_FRAMES + DROP_FRAMES;

// Representative canonical half-curtain dimensions in meters
const REF_HALF_W = 2.6;
const REF_TOTAL_H = 3.2;
const BAKED_OPEN_SPAN = 0.21; // Open curtain covers outer 21% of half-width
const NUM_PLEATS = 6.0; // 6 broad, sculptural heavy-velvet drapery columns per half

// Float32 -> IEEE-754 Float16 encoder
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
function floatToHalf(val) {
  _f32[0] = val;
  const x = _u32[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 127 + 15;
  let frac = (x >> 13) & 0x03ff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    const mant = ((x & 0x007fffff) | 0x00800000) >> (14 - exp);
    return sign | mant;
  }
  if (exp >= 31) {
    return sign | 0x7c00;
  }
  return sign | (exp << 10) | frac;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * High-poly single-half cloth simulator in canonical meters:
 *   x in [0, REF_HALF_W]   (0 = outer wall, REF_HALF_W = center seam)
 *   y >= 0                 (height above restY plane)
 *   z in [-REF_TOTAL_H/2, +REF_TOTAL_H/2]  (-top -> +bottom)
 */
class HighPolyClothBaker {
  constructor() {
    this.pos = new Float64Array(COUNT * 3);
    this.prev = new Float64Array(COUNT * 3);
    this.invMass = new Float64Array(COUNT);
    this.pinX = new Float64Array(COUNT);
    this.pinY = new Float64Array(COUNT);
    this.pinZ = new Float64Array(COUNT);

    // Build distance constraints: structural, shear, and multi-scale bend
    // Keep horizontal rest lengths scalable with live accordion gather (Vellum rest-length scale)
    const cA = [];
    const cB = [];
    const cRestBase = [];
    const cIsHoriz = [];
    const cStiff = [];

    this.baseDx = REF_HALF_W / (COLS - 1);
    this.baseDz = REF_TOTAL_H / (ROWS - 1);
    const addLink = (i0, j0, i1, j1, restLen, stiff, isHoriz) => {
      cA.push(j0 * COLS + i0);
      cB.push(j1 * COLS + i1);
      cRestBase.push(restLen);
      cStiff.push(stiff);
      cIsHoriz.push(isHoriz ? 1 : 0);
    };

    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        // Structural X & Z
        if (i + 1 < COLS) addLink(i, j, i + 1, j, this.baseDx, 0.88, true);
        if (j + 1 < ROWS) addLink(i, j, i, j + 1, this.baseDz, 0.96, false);
        // Shear diagonals (keeps vertical drape coupled smoothly to horizontal draw)
        const diag = Math.hypot(this.baseDx, this.baseDz);
        if (i + 1 < COLS && j + 1 < ROWS) {
          addLink(i, j, i + 1, j + 1, diag, 0.24, false);
        }
        if (i > 0 && j + 1 < ROWS) {
          addLink(i, j, i - 1, j + 1, diag, 0.24, false);
        }
        // Multi-scale bending constraints (silky heavy-velvet fold continuity)
        if (i + 2 < COLS) addLink(i, j, i + 2, j, this.baseDx * 2, 0.44, true);
        if (i + 4 < COLS) addLink(i, j, i + 4, j, this.baseDx * 4, 0.26, true);
        if (j + 2 < ROWS) addLink(i, j, i, j + 2, this.baseDz * 2, 0.56, false);
        if (j + 4 < ROWS) addLink(i, j, i, j + 4, this.baseDz * 4, 0.28, false);
      }
    }

    this.cA = new Int32Array(cA);
    this.cB = new Int32Array(cB);
    this.cRestBase = new Float64Array(cRestBase);
    this.cIsHoriz = new Uint8Array(cIsHoriz);
    this.cStiff = new Float64Array(cStiff);
    this.cCount = cA.length;

    // Assign inverse masses:
    // - Top heading (j = 0): pinned to invisible overhead glider track
    // - Outer screen wall (i = 0): pinned cleanly along outer wall
    // - Bottom hem (j = ROWS - 1): weighted velvet chain (heavier mass -> smoother drape)
    for (let j = 0; j < ROWS; j++) {
      const v = j / (ROWS - 1);
      for (let i = 0; i < COLS; i++) {
        const idx = j * COLS + i;
        if (j === 0) {
          this.invMass[idx] = 0.0;
        } else if (i === 0) {
          this.invMass[idx] = 0.0;
        } else {
          // Slightly heavier toward the bottom hem for plush weighted drapery
          const hemWeight = 1.0 + 0.55 * v * v;
          this.invMass[idx] = 1.0 / hemWeight;
        }
      }
    }

    this.resetToPose(0.0);
  }

  /**
   * Sculpted velvet pleat profile for any (u, v, openAmount).
   * Gives smooth, organic, museum-grade rounded pleats with zero sharp facets.
   */
  idealPleatY(u, v, openAmt) {
    // Slight natural skew along v so folds aren't rigid machine stripes
    const phase = u * Math.PI * 2.0 * NUM_PLEATS + Math.sin(v * Math.PI) * 0.14;
    // Smooth cosine-rounded cylindrical velvet folds (no harsh creases)
    const primary = 0.5 - 0.5 * Math.cos(phase);
    const organic = 0.5 + 0.5 * Math.sin(phase * 0.5 + 0.9 + v * 0.35);
    const wave = primary * (0.76 + 0.24 * organic);
    // Closed: ~0.075m lush relief; Open: ~0.165m deeply gathered velvet columns
    const amp = (0.068 + openAmt * 0.098) * (0.82 + 0.18 * Math.sin(v * Math.PI));
    // Softly finish outer edge & inner gold-trim edge so trim lies cleanly
    const outerTaper = 0.55 + 0.45 * smoothstep(0.0, 0.06, u);
    const innerEdge = 1.0 - 0.18 * smoothstep(0.95, 1.0, u);
    return 0.008 + wave * amp * outerTaper * innerEdge;
  }

  /**
   * Compute target X coordinate along the horizontal track for normalized column u.
   */
  targetX(u, v, openAmt) {
    const span = (1.0 - openAmt) * 0.998 + openAmt * BAKED_OPEN_SPAN;
    // Slight realistic bunching toward outer folds + subtle organic waist curve when open
    const gatheredU = Math.pow(u, 1.0 - openAmt * 0.1);
    // Subtle theatrical S-drape silhouette when open: gently fuller at very top/bottom,
    // gracefully tucked at mid-height — stays strictly within the outer frame margin!
    const waistTuck = -0.018 * openAmt * Math.sin(v * Math.PI) * u;
    const hemFlare = 0.012 * openAmt * v * v * u;
    // Cylindrical accordion horizontal micro-shift matching the pleat wave
    const phase = u * Math.PI * 2.0 * NUM_PLEATS + Math.sin(v * Math.PI) * 0.14;
    const accordion = Math.sin(phase) * (0.0055 * span) * smoothstep(0, 0.06, u) * (1 - smoothstep(0.94, 1, u));
    const nx = clamp(gatheredU * span + waistTuck + hemFlare + accordion, 0.0, 0.9985);
    return nx * REF_HALF_W;
  }

  resetToPose(openAmt) {
    for (let j = 0; j < ROWS; j++) {
      const v = j / (ROWS - 1);
      const z = (v - 0.5) * REF_TOTAL_H;
      for (let i = 0; i < COLS; i++) {
        const u = i / (COLS - 1);
        const idx = j * COLS + i;
        const p3 = idx * 3;
        const x = this.targetX(u, v, openAmt);
        const y = this.idealPleatY(u, v, openAmt);
        this.pos[p3] = x;
        this.pos[p3 + 1] = y;
        this.pos[p3 + 2] = z;
        this.prev[p3] = x;
        this.prev[p3 + 1] = y;
        this.prev[p3 + 2] = z;
      }
    }
  }

  updatePins(openAmt, extraTopZ = 0, extraTopY = 0) {
    for (let j = 0; j < ROWS; j++) {
      const v = j / (ROWS - 1);
      const baseZ = (v - 0.5) * REF_TOTAL_H;
      for (let i = 0; i < COLS; i++) {
        const u = i / (COLS - 1);
        const idx = j * COLS + i;
        if (j === 0) {
          this.pinX[idx] = this.targetX(u, 0, openAmt);
          this.pinY[idx] = this.idealPleatY(u, 0, openAmt) + extraTopY;
          this.pinZ[idx] = baseZ + extraTopZ;
        } else if (i === 0) {
          this.pinX[idx] = 0.0;
          this.pinY[idx] = this.idealPleatY(0, v, openAmt) + extraTopY * (1 - v * 0.25);
          this.pinZ[idx] = baseZ + extraTopZ * (1 - v * 0.2);
        }
      }
    }
  }

  step({
    dt = 1 / 60,
    substeps = 3,
    iterations = 14,
    openAmt = 0,
    damping = 0.965,
    pleatGuide = 18.0,
    xGuide = 14.0,
    extraForceY = null,
    extraForceZ = null,
    extraTopZ = 0,
    extraTopY = 0,
    minY = 0.004,
  }) {
    const subDt = dt / substeps;
    const subDt2 = subDt * subDt;
    this.updatePins(openAmt, extraTopZ, extraTopY);

    const pos = this.pos;
    const prev = this.prev;
    const invMass = this.invMass;
    const cA = this.cA;
    const cB = this.cB;
    const cRestBase = this.cRestBase;
    const cIsHoriz = this.cIsHoriz;
    const cStiff = this.cStiff;
    const cCount = this.cCount;
    const maxX = REF_HALF_W * 0.9985;
    // Scale horizontal cloth rest length smoothly with the accordion pleat span
    // (preserves real 3D arc-length of the pleats without letting bottom hem refuse to gather!)
    const curSpan = (1.0 - openAmt) * 0.998 + openAmt * BAKED_OPEN_SPAN;
    const horizRestScale = curSpan * (1.08 + 0.55 * openAmt);

    for (let s = 0; s < substeps; s++) {
      // 1. Verlet integration with velvet pleat guidance & physical forces
      for (let j = 0; j < ROWS; j++) {
        const v = j / (ROWS - 1);
        const restZ = (v - 0.5) * REF_TOTAL_H;
        for (let i = 0; i < COLS; i++) {
          const u = i / (COLS - 1);
          const idx = j * COLS + i;
          const p3 = idx * 3;
          if (invMass[idx] === 0) {
            pos[p3] = this.pinX[idx];
            pos[p3 + 1] = this.pinY[idx];
            pos[p3 + 2] = this.pinZ[idx];
            prev[p3] = pos[p3];
            prev[p3 + 1] = pos[p3 + 1];
            prev[p3 + 2] = pos[p3 + 2];
            continue;
          }

          const x = pos[p3];
          const y = pos[p3 + 1];
          const z = pos[p3 + 2];

          const vx = (x - prev[p3]) * damping;
          const vy = (y - prev[p3 + 1]) * damping;
          const vz = (z - prev[p3 + 2]) * damping;

          prev[p3] = x;
          prev[p3 + 1] = y;
          prev[p3 + 2] = z;

          // Target pleated velvet height + horizontal gather guidance:
          // Stronger near the top gliders so top pulls first, gentler toward the bottom hem
          // so the lower velvet trails gracefully in a real sweeping curve!
          const freedom = 0.22 + 0.78 * v;
          const tY = this.idealPleatY(u, v, openAmt);
          const tX = this.targetX(u, v, openAmt);

          let ax = (tX - x) * xGuide * (1.35 - 0.72 * v);
          let ay = (tY - y) * pleatGuide;
          let az = (restZ - z) * 14.0 + 1.2 * freedom;

          if (extraForceY) ay += extraForceY(u, v, x, y, z, vx, vy, vz);
          if (extraForceZ) az += extraForceZ(u, v, x, y, z, vx, vy, vz);

          pos[p3] = x + vx + ax * subDt2;
          pos[p3 + 1] = y + vy + ay * subDt2;
          pos[p3 + 2] = z + vz + az * subDt2;
        }
      }

      // 2. Iterative constraint projection
      for (let iter = 0; iter < iterations; iter++) {
        for (let k = 0; k < cCount; k++) {
          const ia = cA[k];
          const ib = cB[k];
          const wa = invMass[ia];
          const wb = invMass[ib];
          const wSum = wa + wb;
          if (wSum === 0) continue;

          const a3 = ia * 3;
          const b3 = ib * 3;
          const dx = pos[b3] - pos[a3];
          const dy = pos[b3 + 1] - pos[a3 + 1];
          const dz = pos[b3 + 2] - pos[a3 + 2];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
          const rest = cIsHoriz[k] ? cRestBase[k] * horizRestScale : cRestBase[k];
          const diff = ((dist - rest) / dist) * cStiff[k];

          const ca = (wa / wSum) * diff;
          const cb = (wb / wSum) * diff;
          pos[a3] += dx * ca;
          pos[a3 + 1] += dy * ca;
          pos[a3 + 2] += dz * ca;
          pos[b3] -= dx * cb;
          pos[b3 + 1] -= dy * cb;
          pos[b3 + 2] -= dz * cb;
        }

        // Enforce strict boundary walls every iteration:
        // - Never cross center seam (x <= maxX)
        // - Never detach from outer wall (x >= 0)
        // - Never dip below restY plane (y >= minY)
        for (let j = 0; j < ROWS; j++) {
          for (let i = 0; i < COLS; i++) {
            const idx = j * COLS + i;
            const p3 = idx * 3;
            if (invMass[idx] === 0) {
              pos[p3] = this.pinX[idx];
              pos[p3 + 1] = this.pinY[idx];
              pos[p3 + 2] = this.pinZ[idx];
            } else {
              if (pos[p3] < 0) pos[p3] = 0;
              if (pos[p3] > maxX) pos[p3] = maxX;
              if (pos[p3 + 1] < minY) pos[p3 + 1] = minY;
            }
          }
        }
      }
    }
  }

  /**
   * Gentle tangential Laplacian polish to eliminate any micro-solver jitter
   * while preserving 100% of the deep velvet drapery silhouette.
   */
  snapshotSmoothFrame() {
    const out = new Float64Array(this.pos);
    const tmp = new Float64Array(COUNT * 3);

    // 2 ultra-light curvature smoothing passes on interior vertices
    for (let pass = 0; pass < 2; pass++) {
      tmp.set(out);
      for (let j = 1; j < ROWS - 1; j++) {
        for (let i = 1; i < COLS - 1; i++) {
          const idx = j * COLS + i;
          const p3 = idx * 3;
          const l3 = p3 - 3;
          const r3 = p3 + 3;
          const u3 = (idx - COLS) * 3;
          const d3 = (idx + COLS) * 3;
          const w = 0.18;
          for (let c = 0; c < 3; c++) {
            const avg = 0.25 * (tmp[l3 + c] + tmp[r3 + c] + tmp[u3 + c] + tmp[d3 + c]);
            out[p3 + c] = tmp[p3 + c] * (1 - w) + avg * w;
          }
          if (out[p3 + 1] < 0.004) out[p3 + 1] = 0.004;
        }
      }
    }

    // Compute smooth per-vertex crease ambient occlusion from local fold height & curvature
    const ao = new Float32Array(COUNT);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let idx = 0; idx < COUNT; idx++) {
      const y = out[idx * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const ySpan = Math.max(0.02, maxY - minY);

    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const idx = j * COLS + i;
        const p3 = idx * 3;
        const y = out[p3 + 1];
        // Normalized height within local pleat depth (troughs darker, crests brighter)
        const hNorm = clamp((y - minY) / ySpan, 0, 1);
        // Local horizontal concavity (valley vs crest)
        const iL = Math.max(0, i - 3);
        const iR = Math.min(COLS - 1, i + 3);
        const yAvg = 0.5 * (out[(j * COLS + iL) * 3 + 1] + out[(j * COLS + iR) * 3 + 1]);
        const concavity = clamp((yAvg - y) / 0.045, -0.35, 1.0);
        // Velvet cavity occlusion in [0.22, 1.0]
        ao[idx] = clamp(0.36 + 0.64 * Math.pow(hNorm, 0.72) - 0.22 * Math.max(0, concavity), 0.2, 1.0);
      }
    }

    return { pos: out, ao };
  }
}

function writeFrameToAtlas(atlasU16, frameIndex, snapshot) {
  const { pos, ao } = snapshot;
  const rowOffset = frameIndex * ROWS;
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const idx = j * COLS + i;
      const p3 = idx * 3;
      const nx = clamp(pos[p3] / REF_HALF_W, 0.0, 0.999);
      const dy = Math.max(0.0, pos[p3 + 1]);
      const nz = pos[p3 + 2] / REF_TOTAL_H;
      const crease = ao[idx];

      const texel = ((rowOffset + j) * COLS + i) * 4;
      atlasU16[texel] = floatToHalf(nx);
      atlasU16[texel + 1] = floatToHalf(dy);
      atlasU16[texel + 2] = floatToHalf(nz);
      atlasU16[texel + 3] = floatToHalf(crease);
    }
  }
}

function blendSnapshots(a, b, t) {
  const pos = new Float64Array(COUNT * 3);
  const ao = new Float32Array(COUNT);
  const s = 1 - t;
  for (let k = 0; k < COUNT * 3; k++) {
    pos[k] = a.pos[k] * s + b.pos[k] * t;
  }
  for (let k = 0; k < COUNT; k++) {
    ao[k] = a.ao[k] * s + b.ao[k] * t;
  }
  return { pos, ao };
}

function main() {
  const t0 = Date.now();
  console.log(
    `Baking high-poly theater curtain VAT (${COLS}x${ROWS} = ${COUNT} verts, ` +
      `${(COLS - 1) * (ROWS - 1) * 2} tris/half, ${TOTAL_FRAMES} keyframes)...`,
  );

  const baker = new HighPolyClothBaker();
  const atlasU16 = new Uint16Array(COLS * ROWS * TOTAL_FRAMES * 4);

  // -------------------------------------------------------------------------
  // 1. Settle CLOSED pose cleanly (frame 0 of DRAW track)
  // -------------------------------------------------------------------------
  baker.resetToPose(0.0);
  for (let s = 0; s < 40; s++) {
    baker.step({
      openAmt: 0.0,
      substeps: 3,
      iterations: 14,
      damping: 0.92,
      pleatGuide: 26.0,
      xGuide: 20.0,
    });
  }
  const settledClosed = baker.snapshotSmoothFrame();
  writeFrameToAtlas(atlasU16, 0, settledClosed);

  // -------------------------------------------------------------------------
  // 2. Bake DRAW track (frames 0..23): Closed -> Lush Physical Draw -> Open
  //    Using eased glider motion so the top edge leads and lower velvet trails!
  // -------------------------------------------------------------------------
  const drawStepsTotal = 92; // 4 physics steps per recorded keyframe -> fuller settle!
  let recordedDraw = 1;
  for (let stepIdx = 1; stepIdx <= drawStepsTotal; stepIdx++) {
    const p = stepIdx / drawStepsTotal;
    // Gliders finish pulling at p = 0.78, leaving 22% for natural hem follow-through & settle
    const easedOpen = smoothstep(0.0, 0.78, p);
    const velPulse = Math.sin(clamp(p / 0.78, 0, 1) * Math.PI);
    const settleBoost = smoothstep(0.68, 1.0, p);

    baker.step({
      openAmt: easedOpen,
      substeps: 3,
      iterations: 14,
      damping: 0.955 - 0.055 * settleBoost,
      pleatGuide: 26.0 + 18.0 * settleBoost,
      xGuide: 22.0 + 36.0 * settleBoost,
      // Subtle air lift during fast draw sweep so pleats puff organically
      extraForceY: (u, v) =>
        velPulse * 1.15 * Math.sin(v * Math.PI) * Math.sin(u * Math.PI * 5.0),
      extraForceZ: (u, v) => velPulse * 0.35 * v * (0.4 + 0.6 * u),
    });

    if (stepIdx % 4 === 0 && recordedDraw < DRAW_FRAMES) {
      writeFrameToAtlas(atlasU16, recordedDraw, baker.snapshotSmoothFrame());
      recordedDraw++;
    }
  }
  if (recordedDraw !== DRAW_FRAMES) {
    throw new Error(`Expected ${DRAW_FRAMES} draw frames, got ${recordedDraw}`);
  }
  console.log(`  Baked Track 0 (DRAW): ${DRAW_FRAMES} keyframes`);

  // -------------------------------------------------------------------------
  // 3. Bake DROP track (frames 24..35): High-air Overhead Plunge & Billow
  //    Final frame (35) blends seamlessly into settledClosed (frame 0)!
  // -------------------------------------------------------------------------
  baker.resetToPose(0.0);
  // Pre-seed billowing overhead state (curtain caught in downward rush of air)
  for (let j = 0; j < ROWS; j++) {
    const v = j / (ROWS - 1);
    for (let i = 0; i < COLS; i++) {
      const u = i / (COLS - 1);
      const idx = j * COLS + i;
      const p3 = idx * 3;
      // Billow center and lower hem upward in +Y and trailing slightly in -Z
      const dome = Math.sin(v * Math.PI) * (0.35 + 0.65 * Math.sin(u * Math.PI));
      baker.pos[p3 + 1] += 0.24 * dome + 0.14 * v * v;
      baker.pos[p3 + 2] -= 0.11 * v;
      baker.prev[p3 + 1] = baker.pos[p3 + 1];
      baker.prev[p3 + 2] = baker.pos[p3 + 2];
    }
  }

  const dropSnapshots = [];
  const dropStepsTotal = 33; // 3 physics steps per frame
  dropSnapshots.push(baker.snapshotSmoothFrame());

  for (let stepIdx = 1; stepIdx <= dropStepsTotal; stepIdx++) {
    const p = stepIdx / dropStepsTotal;
    // Air-pocket cushion peaks mid-fall then dissipates softly on landing
    const airBillow = Math.sin(p * Math.PI) * (1.0 - p * 0.45);
    baker.step({
      openAmt: 0.0,
      substeps: 3,
      iterations: 14,
      damping: 0.945 - 0.03 * p,
      pleatGuide: 16.0 + 14.0 * p,
      xGuide: 18.0,
      extraForceY: (u, v) =>
        airBillow *
        (3.4 * Math.sin(v * Math.PI) * (0.45 + 0.55 * Math.sin(u * Math.PI * 1.4)) +
          1.4 * Math.sin(u * Math.PI * 6.0 + v * 2.2) * v),
      extraForceZ: (u, v) => -airBillow * 1.15 * v,
    });
    if (stepIdx % 3 === 0) {
      dropSnapshots.push(baker.snapshotSmoothFrame());
    }
  }

  // Smoothly cross-fade last 3 frames into exact settledClosed so Drop -> Closed has ZERO pop
  for (let f = 0; f < DROP_FRAMES; f++) {
    let snap = dropSnapshots[Math.min(f, dropSnapshots.length - 1)];
    if (f >= DROP_FRAMES - 3) {
      const blendT = (f - (DROP_FRAMES - 4)) / 3;
      snap = blendSnapshots(snap, settledClosed, smoothstep(0, 1, blendT));
    }
    writeFrameToAtlas(atlasU16, DRAW_FRAMES + f, snap);
  }
  console.log(`  Baked Track 1 (DROP): ${DROP_FRAMES} keyframes`);

  // Write binary header + float16 VAT payload
  const headerBytes = 32;
  const header = new Uint32Array(8);
  header[0] = 0x56415431; // 'VAT1'
  header[1] = 1;
  header[2] = COLS;
  header[3] = ROWS;
  header[4] = DRAW_FRAMES;
  header[5] = DROP_FRAMES;
  header[6] = Math.round(BAKED_OPEN_SPAN * 10000);
  header[7] = 0;

  const outBuf = Buffer.allocUnsafe(headerBytes + atlasU16.byteLength);
  Buffer.from(header.buffer).copy(outBuf, 0);
  Buffer.from(atlasU16.buffer).copy(outBuf, headerBytes);

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, outBuf);

  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `Done in ${elapsed}s -> ${OUT_PATH} (${(outBuf.byteLength / 1024 / 1024).toFixed(2)} MB)`,
  );
}

main();
