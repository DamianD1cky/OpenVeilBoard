import { Vector2, uniform } from "../../engine/index.js";

export const DEFAULT_BURN_CONFIG = {
  mode: "none", // "none" | "scorched" | "burning"
  topology: "corner", // "corner" | "bottom" | "perimeter" | "point"
  progress: 0.24,
  origin: [0.88, 0.14],
  glowIntensity: 2.2,
  seed: 7,
};

const TOPO_INDEX = {
  corner: 0,
  bottom: 1,
  perimeter: 2,
  point: 3,
};

export function normalizeBurnConfig(raw, fallbackSeed = 7) {
  if (!raw || typeof raw !== "object" || raw.mode === "none" || !raw.mode) {
    return null;
  }
  const mode = raw.mode === "burning" ? "burning" : "scorched";
  const topology = raw.topology in TOPO_INDEX ? raw.topology : "corner";
  const progress = Math.max(
    0.04,
    Math.min(0.95, Number(raw.progress ?? DEFAULT_BURN_CONFIG.progress) || 0.24),
  );
  const ox = Array.isArray(raw.origin) ? Number(raw.origin[0]) : 0.88;
  const oy = Array.isArray(raw.origin) ? Number(raw.origin[1]) : 0.14;
  const origin = [
    Number.isFinite(ox) ? Math.max(0, Math.min(1, ox)) : 0.88,
    Number.isFinite(oy) ? Math.max(0, Math.min(1, oy)) : 0.14,
  ];
  const glowIntensity = Math.max(
    0.5,
    Math.min(4.0, Number(raw.glowIntensity ?? 2.2) || 2.2),
  );
  const seed = Number.isFinite(Number(raw.seed))
    ? Number(raw.seed)
    : fallbackSeed;
  return { mode, topology, progress, origin, glowIntensity, seed };
}

function hashSeed(str) {
  let h = 1;
  for (const ch of String(str ?? "")) {
    h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  }
  return ((h >>> 0) % 997) * 0.137 + 1.1;
}

const LINEAR_LUT_MAX = 4095;
const SRGB_TO_LINEAR = new Float32Array(256);
const LINEAR_TO_SRGB = new Uint8Array(LINEAR_LUT_MAX + 1);

for (let idx = 0; idx < 256; idx += 1) {
  const srgb = idx / 255;
  SRGB_TO_LINEAR[idx] =
    srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

for (let idx = 0; idx <= LINEAR_LUT_MAX; idx += 1) {
  const lin = idx / LINEAR_LUT_MAX;
  const srgb =
    lin <= 0.0031308
      ? lin * 12.92
      : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB[idx] = Math.max(0, Math.min(255, Math.round(srgb * 255)));
}

function clampNum(value, minVal, maxVal) {
  return value < minVal ? minVal : value > maxVal ? maxVal : value;
}

function fractNum(value) {
  return value - Math.floor(value);
}

function mixNum(startVal, endVal, factor) {
  return startVal + (endVal - startVal) * factor;
}

function smoothstepNum(edge0, edge1, value) {
  const denom = edge1 - edge0;
  if (denom === 0) return value < edge0 ? 0 : 1;
  const ratio = clampNum((value - edge0) / denom, 0, 1);
  return ratio * ratio * (3 - 2 * ratio);
}

function nbHashCpu(px, py) {
  let hx = fractNum(px * 123.34);
  let hy = fractNum(py * 456.21);
  const dotVal = hx * (hx + 45.32) + hy * (hy + 45.32);
  hx += dotVal;
  hy += dotVal;
  return fractNum(hx * hy);
}

function nbVnoiseCpu(px, py) {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const f0x = px - ix;
  const f0y = py - iy;
  const fx = f0x * f0x * (3 - 2 * f0x);
  const fy = f0y * f0y * (3 - 2 * f0y);
  const row0 = mixNum(nbHashCpu(ix, iy), nbHashCpu(ix + 1, iy), fx);
  const row1 = mixNum(nbHashCpu(ix, iy + 1), nbHashCpu(ix + 1, iy + 1), fx);
  return mixNum(row0, row1, fy);
}

function nbFbmCpu(px, py) {
  let curX = px;
  let curY = py;
  let sum = 0;
  let amp = 0.5;
  for (let octave = 0; octave < 5; octave += 1) {
    sum += amp * nbVnoiseCpu(curX, curY);
    curX = curX * 2.03 + 17.3;
    curY = curY * 2.03 + 17.3;
    amp *= 0.5;
  }
  return sum;
}

function nbRidgeCpu(px, py) {
  return 1 - Math.abs(nbVnoiseCpu(px, py) * 2 - 1);
}

function nbSignedDistanceCpu(uvX, uvY, noiseLow, noiseHigh, cfg, aspect) {
  const noiseAmt = 0.42;
  const perturb =
    (noiseLow - 0.5) * noiseAmt + (noiseHigh - 0.5) * noiseAmt * 0.35;
  const topo = TOPO_INDEX[cfg.topology] ?? 0;
  const progress = clampNum(cfg.progress, 0, 1.05);
  const safeAspect = Math.max(aspect, 0.4);

  if (topo === 1) {
    const field = uvY + perturb * 0.58;
    const front = mixNum(-0.1, 1.08, progress);
    return field - front;
  }
  if (topo === 2) {
    const edgeX = Math.min(uvX, 1 - uvX) * Math.min(safeAspect, 1.35);
    const edgeY = Math.min(uvY, 1 - uvY);
    const minEdge = Math.min(edgeX, edgeY);
    const cornerDist = Math.hypot(edgeX, edgeY) * 0.62;
    const baseField = mixNum(minEdge, cornerDist, 0.32);
    const field = baseField + perturb * 0.3;
    const front = mixNum(-0.06, 0.52, progress);
    return field - front;
  }
  const originX = cfg.origin[0] * safeAspect;
  const originY = cfg.origin[1];
  const field =
    Math.hypot(uvX * safeAspect - originX, uvY - originY) + perturb;
  const d00 = Math.hypot(0 - originX, 0 - originY);
  const d10 = Math.hypot(safeAspect - originX, 0 - originY);
  const d01 = Math.hypot(0 - originX, 1 - originY);
  const d11 = Math.hypot(safeAspect - originX, 1 - originY);
  const maxCorner = Math.max(d00, d10, d01, d11) + noiseAmt * 0.55;
  const front = mixNum(-0.14, maxCorner, progress);
  return field - front;
}

function evalBurnCellAffine(uvX, uvY, cfg, aspect, burnTime, target, offset) {
  const seed = cfg.seed;
  const noiseLow = nbFbmCpu(uvX * 5.2 + seed, uvY * 5.2 + seed);
  const noiseHigh = nbFbmCpu(uvX * 14.0 - seed * 1.7, uvY * 14.0 - seed * 1.7);
  const dist = nbSignedDistanceCpu(uvX, uvY, noiseLow, noiseHigh, cfg, aspect);

  const spreadWidth = 0.2;
  if (dist >= spreadWidth * 1.7) {
    target[offset] = 1;
    target[offset + 1] = 0;
    target[offset + 2] = 0;
    target[offset + 3] = 0;
    target[offset + 4] = 1;
    return false;
  }

  const charWidth = 0.042;
  const ashWidth = 0.095;
  const emberWidth = 0.052;

  if (dist < -ashWidth) {
    target[offset] = 0;
    target[offset + 1] = 0;
    target[offset + 2] = 0;
    target[offset + 3] = 0;
    target[offset + 4] = 0;
    return true;
  }

  const ashNoise = nbFbmCpu(uvX * 26.0 + seed * 3.1, uvY * 26.0 + seed * 3.1);
  if (dist < -ashWidth * 0.45 && ashNoise < 0.42) {
    target[offset] = 0;
    target[offset + 1] = 0;
    target[offset + 2] = 0;
    target[offset + 3] = 0;
    target[offset + 4] = 0;
    return true;
  }
  if (dist < 0 && ashNoise < 0.18 * smoothstepNum(0, -ashWidth, dist)) {
    target[offset] = 0;
    target[offset + 1] = 0;
    target[offset + 2] = 0;
    target[offset + 3] = 0;
    target[offset + 4] = 0;
    return true;
  }

  if (dist >= 0) {
    const scorch = smoothstepNum(spreadWidth, 0, dist);
    const blotch = nbFbmCpu(uvX * 7.2 - seed, uvY * 7.2 - seed);
    const amt = scorch * (0.55 + 0.45 * blotch);
    const mixA = amt * 0.82;
    const mixB = Math.pow(amt, 2.2) * 0.9;
    const smokeFactor =
      1 -
      smoothstepNum(spreadWidth * 1.65, spreadWidth * 0.55, dist) *
        0.24 *
        (0.4 + 0.6 * blotch);
    const lipFactor = 1 - 0.34 * Math.exp(-dist * 40);
    const ridgeFactor = 1 + 0.12 * Math.exp(-Math.abs(dist - 0.042) * 62);
    const mod = smokeFactor * lipFactor * ridgeFactor;
    const invMixB = 1 - mixB;
    target[offset] = (1 - mixA) * invMixB * mod;
    target[offset + 1] = (0.3 * mixA * invMixB + 0.036 * mixB) * mod;
    target[offset + 2] = (0.11 * mixA * invMixB + 0.008 * mixB) * mod;
    target[offset + 3] = (0.015 * mixA * invMixB + 0.0018 * mixB) * mod;
    target[offset + 4] = 1;
    return true;
  }

  const behind = -dist;
  const crack =
    Math.pow(nbRidgeCpu(uvX * 34.0 + seed, uvY * 34.0 + seed), 6) * 0.7 +
    Math.pow(nbRidgeCpu(uvX * 13.0 - seed, uvY * 13.0 - seed), 4) * 0.3;
  const charGain = 0.6 + 0.8 * ashNoise;
  const crackTint = crack * 0.018;
  const charR = 0.006 * charGain + crackTint;
  const charG = 0.0045 * charGain + crackTint;
  const charB = 0.004 * charGain + crackTint;
  const ashMix = smoothstepNum(charWidth, ashWidth, behind) * (0.35 + 0.65 * ashNoise);
  const crackShade = 1 - crack * 0.45;
  const ashR = mixNum(0.018, 0.2, ashMix) * crackShade;
  const ashG = mixNum(0.016, 0.185, ashMix) * crackShade;
  const ashB = mixNum(0.015, 0.165, ashMix) * crackShade;
  const blendCharAsh = smoothstepNum(charWidth * 0.65, ashWidth, behind);
  let outR = mixNum(charR, ashR, blendCharAsh);
  let outG = mixNum(charG, ashG, blendCharAsh);
  let outB = mixNum(charB, ashB, blendCharAsh);

  if (cfg.mode === "burning") {
    const emberBand = smoothstepNum(emberWidth, 0, behind);
    const flicker =
      0.72 +
      0.28 *
        Math.sin(
          burnTime * 10.5 +
            noiseLow * 42 +
            Math.sin(burnTime * 21 + uvX * 31),
        );
    const sparks = smoothstepNum(
      0.58,
      0.94,
      nbFbmCpu(uvX * 19 + seed, uvY * 19 - burnTime * 0.55 + seed),
    );
    const glowFactor =
      cfg.glowIntensity * flicker * (0.55 + 0.75 * sparks) * emberBand;
    const glowR = mixNum(2.4, 3.8, sparks) * glowFactor;
    const glowG = mixNum(0.22, 1.35, sparks) * glowFactor;
    const glowB = mixNum(0.01, 0.12, sparks) * glowFactor;
    outR += glowR * 0.85;
    outG += glowG * 0.85;
    outB += glowB * 0.85;
  }

  target[offset] = 0;
  target[offset + 1] = outR;
  target[offset + 2] = outG;
  target[offset + 3] = outB;
  target[offset + 4] = mixNum(
    1,
    0.28 + 0.72 * ashNoise,
    smoothstepNum(charWidth, ashWidth, behind),
  );
  return true;
}

function linearToSrgbByte(linearValue) {
  if (linearValue <= 0) return 0;
  const mapped =
    linearValue > 1 ? linearValue / (1 + linearValue * 0.35) : linearValue;
  const clamped = mapped >= 1 ? 1 : mapped;
  return LINEAR_TO_SRGB[(clamped * LINEAR_LUT_MAX + 0.5) | 0];
}

export function hasNoteBurn(note) {
  return Boolean(normalizeBurnConfig(note?.burn, hashSeed(note?.id)));
}

export function applyNoteBurnToCanvas(canvas, note, aspect = 0.8, options = {}) {
  const cfg = normalizeBurnConfig(note?.burn, hashSeed(note?.id));
  if (!cfg || cfg.progress <= 0.001) return false;
  const width = canvas?.width | 0;
  const height = canvas?.height | 0;
  if (width <= 0 || height <= 0) return false;
  const ctx =
    canvas.getContext?.("2d", { willReadFrequently: true }) ??
    canvas.getContext?.("2d");
  if (!ctx) return false;

  const burnTime = Number(options.burnTime) || 0;
  const sampleW = Math.min(width, Math.max(32, Number(options.sampleWidth) || 192));
  const sampleH = Math.max(1, Math.round((height * sampleW) / width));
  const grid = new Float32Array(sampleW * sampleH * 5);

  let minRow = sampleH;
  let maxRow = -1;
  let minCol = sampleW;
  let maxCol = -1;

  for (let row = 0; row < sampleH; row += 1) {
    const uvY = 1 - (row + 0.5) / sampleH;
    for (let col = 0; col < sampleW; col += 1) {
      const uvX = (col + 0.5) / sampleW;
      const offset = (row * sampleW + col) * 5;
      if (evalBurnCellAffine(uvX, uvY, cfg, aspect, burnTime, grid, offset)) {
        if (row < minRow) minRow = row;
        if (row > maxRow) maxRow = row;
        if (col < minCol) minCol = col;
        if (col > maxCol) maxCol = col;
      }
    }
  }

  if (maxRow < minRow || maxCol < minCol) return false;

  const startX = Math.max(0, Math.floor(((minCol - 1) * width) / sampleW));
  const endX = Math.min(width, Math.ceil(((maxCol + 2) * width) / sampleW));
  const startY = Math.max(0, Math.floor(((minRow - 1) * height) / sampleH));
  const endY = Math.min(height, Math.ceil(((maxRow + 2) * height) / sampleH));
  const regionW = endX - startX;
  const regionH = endY - startY;
  if (regionW <= 0 || regionH <= 0) return false;

  const imageData = ctx.getImageData(startX, startY, regionW, regionH);
  const pixels = imageData.data;
  const stepX = sampleW / width;
  const stepY = sampleH / height;
  const maxGridX = sampleW - 1;
  const maxGridY = sampleH - 1;

  for (let localY = 0; localY < regionH; localY += 1) {
    const gy = clampNum((startY + localY + 0.5) * stepY - 0.5, 0, maxGridY);
    const y0 = gy | 0;
    const y1 = y0 < maxGridY ? y0 + 1 : maxGridY;
    const ty = gy - y0;
    const invTy = 1 - ty;
    const row0Base = y0 * sampleW;
    const row1Base = y1 * sampleW;

    for (let localX = 0; localX < regionW; localX += 1) {
      const gx = clampNum((startX + localX + 0.5) * stepX - 0.5, 0, maxGridX);
      const x0 = gx | 0;
      const x1 = x0 < maxGridX ? x0 + 1 : maxGridX;
      const tx = gx - x0;
      const invTx = 1 - tx;
      const w00 = invTx * invTy;
      const w10 = tx * invTy;
      const w01 = invTx * ty;
      const w11 = tx * ty;

      const i00 = (row0Base + x0) * 5;
      const i10 = (row0Base + x1) * 5;
      const i01 = (row1Base + x0) * 5;
      const i11 = (row1Base + x1) * 5;

      const burnAlpha =
        grid[i00 + 4] * w00 +
        grid[i10 + 4] * w10 +
        grid[i01 + 4] * w01 +
        grid[i11 + 4] * w11;

      const pixelIdx = (localY * regionW + localX) * 4;
      const baseAlpha = pixels[pixelIdx + 3];
      if (baseAlpha === 0) continue;

      if (burnAlpha <= 0.08) {
        pixels[pixelIdx + 3] = 0;
        continue;
      }

      const scale =
        grid[i00] * w00 + grid[i10] * w10 + grid[i01] * w01 + grid[i11] * w11;
      const offR =
        grid[i00 + 1] * w00 +
        grid[i10 + 1] * w10 +
        grid[i01 + 1] * w01 +
        grid[i11 + 1] * w11;
      const offG =
        grid[i00 + 2] * w00 +
        grid[i10 + 2] * w10 +
        grid[i01 + 2] * w01 +
        grid[i11 + 2] * w11;
      const offB =
        grid[i00 + 3] * w00 +
        grid[i10 + 3] * w10 +
        grid[i01 + 3] * w01 +
        grid[i11 + 3] * w11;

      if (
        scale > 0.999 &&
        burnAlpha > 0.999 &&
        offR < 0.0001 &&
        offG < 0.0001 &&
        offB < 0.0001
      ) {
        continue;
      }

      const outR = SRGB_TO_LINEAR[pixels[pixelIdx]] * scale + offR;
      const outG = SRGB_TO_LINEAR[pixels[pixelIdx + 1]] * scale + offG;
      const outB = SRGB_TO_LINEAR[pixels[pixelIdx + 2]] * scale + offB;
      pixels[pixelIdx] = linearToSrgbByte(outR);
      pixels[pixelIdx + 1] = linearToSrgbByte(outG);
      pixels[pixelIdx + 2] = linearToSrgbByte(outB);
      pixels[pixelIdx + 3] = Math.round(baseAlpha * clampNum(burnAlpha, 0, 1));
    }
  }

  ctx.putImageData(imageData, startX, startY);
  return true;
}

const NOTE_BURN_WGSL = `
struct NoteBurnOut {
  color: vec3f,
  alpha: f32,
  emissive: vec3f,
  charAmt: f32,
};

fn nbHash(pIn: vec2f) -> f32 {
  var p = fract(pIn * vec2f(123.34, 456.21));
  p = p + vec2f(dot(p, p + vec2f(45.32)));
  return fract(p.x * p.y);
}

fn nbVnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f0 = fract(p);
  let f = f0 * f0 * (vec2f(3.0) - vec2f(2.0) * f0);
  return mix(
    mix(nbHash(i), nbHash(i + vec2f(1.0, 0.0)), f.x),
    mix(nbHash(i + vec2f(0.0, 1.0)), nbHash(i + vec2f(1.0, 1.0)), f.x),
    f.y
  );
}

fn nbFbm(pIn: vec2f) -> f32 {
  var p = pIn;
  var v = 0.0;
  var a = 0.5;
  for (var i = 0; i < 5; i = i + 1) {
    v = v + a * nbVnoise(p);
    p = p * 2.03 + vec2f(17.3);
    a = a * 0.5;
  }
  return v;
}

fn nbRidge(p: vec2f) -> f32 {
  return 1.0 - abs(nbVnoise(p) * 2.0 - 1.0);
}

fn nbSignedDistance(uv: vec2f, n: f32, n2: f32) -> f32 {
  let noiseAmt = 0.42;
  let perturb = (n - 0.5) * noiseAmt + (n2 - 0.5) * noiseAmt * 0.35;
  let topo = material.uBurnTopo;
  let progress = clamp(material.uBurnProgress, 0.0, 1.05);
  let aspect = max(material.uBurnAspect, 0.4);

  if (topo > 0.5 && topo < 1.5) {
    // bottom: burns upward from bottom edge (uv.y == 0)
    let field = uv.y + perturb * 0.58;
    let front = mix(-0.10, 1.08, progress);
    return field - front;
  }
  if (topo >= 1.5 && topo < 2.5) {
    // perimeter: burns inward from all four edges
    let aspectScale = vec2f(min(aspect, 1.35), 1.0);
    let edgeDist = min(uv, vec2f(1.0) - uv) * aspectScale;
    let minEdge = min(edgeDist.x, edgeDist.y);
    let cornerDist = length(edgeDist) * 0.62;
    let baseField = mix(minEdge, cornerDist, 0.32);
    let field = baseField + perturb * 0.30;
    let front = mix(-0.06, 0.52, progress);
    return field - front;
  }
  // corner (0) or point (3): radial flame front from uBurnOrigin
  let p = vec2f(uv.x * aspect, uv.y);
  let o = vec2f(material.uBurnOrigin.x * aspect, material.uBurnOrigin.y);
  let field = length(p - o) + perturb;
  let d00 = length(vec2f(0.0, 0.0) - o);
  let d10 = length(vec2f(aspect, 0.0) - o);
  let d01 = length(vec2f(0.0, 1.0) - o);
  let d11 = length(vec2f(aspect, 1.0) - o);
  let maxCorner = max(max(d00, d10), max(d01, d11)) + noiseAmt * 0.55;
  let front = mix(-0.14, maxCorner, progress);
  return field - front;
}

fn evalNoteBurn(uv: vec2f, baseRgb: vec3f) -> NoteBurnOut {
  var out: NoteBurnOut;
  out.color = baseRgb;
  out.alpha = 1.0;
  out.emissive = vec3f(0.0);
  out.charAmt = 0.0;

  if (material.uBurnActive < 0.5 || material.uBurnProgress <= 0.001) {
    return out;
  }

  let seed = material.uBurnSeed;
  let n = nbFbm(uv * 5.2 + vec2f(seed));
  let n2 = nbFbm(uv * 14.0 - vec2f(seed * 1.7));
  let ashNoise = nbFbm(uv * 26.0 + vec2f(seed * 3.1));
  let d = nbSignedDistance(uv, n, n2);

  let spreadWidth = 0.20;
  let charWidth = 0.042;
  let ashWidth = 0.095;
  let emberWidth = 0.052;

  // Ragged ash cutout -> drives alphaTest discard in both beauty and shadow passes
  if (d < -ashWidth) {
    out.alpha = 0.0;
    return out;
  }
  if (d < -ashWidth * 0.45 && ashNoise < 0.42) {
    out.alpha = 0.0;
    return out;
  }
  if (d < 0.0 && ashNoise < 0.18 * smoothstep(0.0, -ashWidth, d)) {
    out.alpha = 0.0;
    return out;
  }

  if (d >= 0.0) {
    // Scorched paper transition in linear light space
    let scorch = smoothstep(spreadWidth, 0.0, d);
    let blotch = nbFbm(uv * 7.2 - vec2f(seed));
    let amt = scorch * (0.55 + 0.45 * blotch);
    var s = mix(baseRgb, vec3f(0.30, 0.11, 0.015), amt * 0.82);
    s = mix(s, vec3f(0.036, 0.008, 0.0018), pow(amt, 2.2) * 0.90);
    // Faint smoke halo ahead of scorch
    s = s * (1.0 - smoothstep(spreadWidth * 1.65, spreadWidth * 0.55, d) * 0.24 * (0.4 + 0.6 * blotch));
    // Crisp dark curled lip right at flame edge + subtle warm ridge
    s = s * (1.0 - 0.34 * exp(-d * 40.0));
    s = s * (1.0 + 0.12 * exp(-abs(d - 0.042) * 62.0));
    out.color = s;
    out.charAmt = amt * 0.65;
  } else {
    let behind = -d;
    let crack = pow(nbRidge(uv * 34.0 + vec2f(seed)), 6.0) * 0.7
              + pow(nbRidge(uv * 13.0 - vec2f(seed)), 4.0) * 0.3;
    let charCol = vec3f(0.006, 0.0045, 0.004) * (0.6 + 0.8 * ashNoise) + vec3f(crack * 0.018);
    var ashCol = mix(
      vec3f(0.018, 0.016, 0.015),
      vec3f(0.20, 0.185, 0.165),
      smoothstep(charWidth, ashWidth, behind) * (0.35 + 0.65 * ashNoise)
    );
    ashCol = ashCol * (1.0 - crack * 0.45);
    out.color = mix(charCol, ashCol, smoothstep(charWidth * 0.65, ashWidth, behind));
    out.charAmt = 1.0;

    // Live flickering HDR embers routed into global Bloom pass when mode == "burning"
    if (material.uBurnActive > 1.5) {
      let t = material.uBurnTime;
      let emberBand = smoothstep(emberWidth, 0.0, behind);
      let flicker = 0.72 + 0.28 * sin(t * 10.5 + n * 42.0 + sin(t * 21.0 + uv.x * 31.0));
      let sparks = smoothstep(0.58, 0.94, nbFbm(uv * 19.0 + vec2f(0.0, -t * 0.55) + vec2f(seed)));
      let emberHot = vec3f(2.4, 0.22, 0.01);
      let emberBright = vec3f(3.8, 1.35, 0.12);
      let glow = mix(emberHot, emberBright, sparks) * material.uBurnGlow * flicker * (0.55 + 0.75 * sparks) * emberBand;
      out.emissive = glow;
      out.color = out.color + glow * 0.28;
    }

    out.alpha = mix(1.0, 0.28 + 0.72 * ashNoise, smoothstep(charWidth, ashWidth, behind));
  }

  return out;
}
`;

export function createNoteBurnHooks(note, aspect = 0.8) {
  const seedFallback = hashSeed(note?.id);
  const cfg = normalizeBurnConfig(note?.burn, seedFallback);
  const uniforms = {
    uBurnActive: uniform(cfg ? (cfg.mode === "burning" ? 2 : 1) : 0),
    uBurnTopo: uniform(cfg ? TOPO_INDEX[cfg.topology] : 0),
    uBurnProgress: uniform(cfg ? cfg.progress : 0),
    uBurnOrigin: uniform(new Vector2(cfg ? cfg.origin[0] : 0.88, cfg ? cfg.origin[1] : 0.14)),
    uBurnAspect: uniform(aspect),
    uBurnGlow: uniform(cfg ? cfg.glowIntensity : 2.2),
    uBurnSeed: uniform(cfg ? cfg.seed : seedFallback),
    uBurnTime: uniform(0),
  };

  const hooks = {
    key: "note-paper-burn",
    uniforms,
    functions: NOTE_BURN_WGSL,
    color: `
  let noteBurn = evalNoteBurn(uv, diffuseColor.rgb);
  diffuseColor = vec4f(noteBurn.color, diffuseColor.a * noteBurn.alpha);
`,
    surface: `
  roughness = mix(roughness, 0.98, noteBurn.charAmt);
  emissive = emissive + noteBurn.emissive;
`,
  };

  return {
    uniforms,
    hooks,
    update(nextNote, nextAspect) {
      const next = normalizeBurnConfig(nextNote?.burn, hashSeed(nextNote?.id));
      uniforms.uBurnAspect.value = nextAspect;
      if (!next) {
        uniforms.uBurnActive.value = 0;
        uniforms.uBurnProgress.value = 0;
        return 0;
      }
      const active = next.mode === "burning" ? 2 : 1;
      uniforms.uBurnActive.value = active;
      uniforms.uBurnTopo.value = TOPO_INDEX[next.topology] ?? 0;
      uniforms.uBurnProgress.value = next.progress;
      uniforms.uBurnOrigin.value.set(next.origin[0], next.origin[1]);
      uniforms.uBurnGlow.value = next.glowIntensity;
      uniforms.uBurnSeed.value = next.seed;
      return active;
    },
  };
}
