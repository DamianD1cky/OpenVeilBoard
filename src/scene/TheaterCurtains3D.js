import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  Vector4,
  uniform,
} from "../engine/index.js";
import { loadTexture } from "../engine/texture.js";
import {
  CAMERA_FOV,
  CAMERA_HEIGHT,
  getViewportWorldSize,
} from "../shared/counterGeometry.js";
import { gsap, prefersReducedMotion, whenMotion } from "../shared/motion.js";

// Smooth static cloth grid per curtain half:
// 96 x 32 = 3,072 vertices / 5,890 smooth triangles per half (~11,780 triangles total)
// Bilinearly samples the full 128 x 48 offline-baked physics VAT on the WebGPU GPU.
const MESH_COLS = 96;
const MESH_ROWS = 32;
const VAT_MAGIC = 0x56415431; // 'VAT1'
const VAT_URL = "/models/theater-curtain-vat.bin";
const FULLNESS_UV_SCALE = 1.48;

// Strict elevation clearance above Counter.slab's true extruded top surface (`slabTopY`)
const FRAME_TOP_CLEARANCE = 0.085;
const VIEWPORT_BLEED_W = 1.12;
const VIEWPORT_BLEED_H = 1.14;
// Outward horizontal offset (as fraction of halfW) to hide open curtains completely off-screen
const SIDE_RETRACT_SHIFT = 0.36;

/**
 * Photorealistic Poly Haven 1K PBR textile presets calibrated to the exact same
 * physical reflectance, roughness, sheen, and texel-density spec as OpenVeilBoard's
 * recessed tabletop (`src/scene/surfacePresets.js`).
 */
export const CURTAIN_FABRIC_PRESETS = Object.freeze({
  velour_velvet: {
    id: "velour_velvet",
    label: "酒红丝绒",
    swatches: ["#7a1f2b", "#2a080d"],
    maps: {
      diffuse: "/textures/surfaces/velour_velvet/diff-1k.webp",
      normal: "/textures/surfaces/velour_velvet/nor_gl-1k.webp",
      roughness: "/textures/surfaces/velour_velvet/rough-1k.webp",
    },
    color: "#c89ea2",
    roughness: 0.96,
    envMapIntensity: 0.58,
    sheen: 0.36,
    sheenColor: "#9a3b47",
    normalScale: 0.32,
    cavityColor: "#140407",
    uvScale: 1.55,
  },
  scuba_suede: {
    id: "scuba_suede",
    label: "孔雀蓝麂皮",
    swatches: ["#275c63", "#0a1c20"],
    maps: {
      diffuse: "/textures/surfaces/scuba_suede/diff-1k.webp",
      normal: "/textures/surfaces/scuba_suede/nor_gl-1k.webp",
      roughness: "/textures/surfaces/scuba_suede/rough-1k.webp",
    },
    color: "#b8cdd0",
    roughness: 0.94,
    envMapIntensity: 0.62,
    sheen: 0.3,
    sheenColor: "#3d858c",
    normalScale: 0.28,
    cavityColor: "#061518",
    uvScale: 1.65,
  },
  baize_felt: {
    id: "baize_felt",
    label: "墨绿台呢",
    swatches: ["#1e5e3c", "#0a1a11"],
    maps: {
      diffuse: "/textures/surfaces/baize_wool/diff-1k.webp",
      normal: "/textures/surfaces/baize_wool/nor_gl-1k.webp",
      roughness: "/textures/surfaces/baize_wool/rough-1k.webp",
    },
    color: "#1b5e3c",
    roughness: 0.96,
    envMapIntensity: 0.58,
    sheen: 0.24,
    sheenColor: "#3e7d5c",
    normalScale: 0.24,
    cavityColor: "#08140d",
    uvScale: 2.6,
  },
  hessian_380: {
    id: "hessian_380",
    label: "亚麻粗布",
    swatches: ["#9f8d72", "#2b241a"],
    maps: {
      diffuse: "/textures/surfaces/hessian_380/diff-1k.webp",
      normal: "/textures/surfaces/hessian_380/nor_gl-1k.webp",
      roughness: "/textures/surfaces/hessian_380/rough-1k.webp",
    },
    color: "#a8967c",
    roughness: 0.96,
    envMapIntensity: 0.55,
    sheen: 0.14,
    sheenColor: "#cabaa0",
    normalScale: 0.34,
    cavityColor: "#17120c",
    uvScale: 2.1,
  },
});

const CURTAIN_FABRIC_STORAGE_KEY = "veilboard:theater:curtain-fabric:v1";
const curtainFabricListeners = new Set();

export function loadCurtainFabricId() {
  if (typeof window === "undefined") return "velour_velvet";
  try {
    const saved = window.localStorage.getItem(CURTAIN_FABRIC_STORAGE_KEY);
    if (saved && Object.prototype.hasOwnProperty.call(CURTAIN_FABRIC_PRESETS, saved)) {
      return saved;
    }
  } catch {
    // ignore storage access issues
  }
  return "velour_velvet";
}

export function saveCurtainFabricId(id) {
  const next = Object.prototype.hasOwnProperty.call(CURTAIN_FABRIC_PRESETS, id)
    ? id
    : "velour_velvet";
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CURTAIN_FABRIC_STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  }
  for (const fn of curtainFabricListeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
  return next;
}

export function subscribeCurtainFabric(listener) {
  curtainFabricListeners.add(listener);
  return () => {
    curtainFabricListeners.delete(listener);
  };
}

// Tiny IEEE-754 float32 -> float16 helper for instant synchronous fallback VAT
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
function floatToHalf(val) {
  _f32[0] = val;
  const x = _u32[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 127 + 15;
  const frac = (x >> 13) & 0x03ff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    return sign | (((x & 0x007fffff) | 0x00800000) >> (14 - exp));
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | frac;
}

let fallbackPbr = null;
function getFallbackPbr() {
  if (!fallbackPbr) {
    const make = (rgba, srgb) => {
      const tex = new DataTexture(new Uint8Array(rgba), 1, 1);
      tex.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
      tex.wrapS = RepeatWrapping;
      tex.wrapT = RepeatWrapping;
      tex.magFilter = LinearFilter;
      tex.minFilter = LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    };
    fallbackPbr = {
      diffuse: make([118, 36, 44, 255], true),
      roughness: make([236, 236, 236, 255], false),
      normal: make([128, 128, 255, 255], false),
    };
  }
  return fallbackPbr;
}

/**
 * Lightweight procedural fallback VAT (2 frames: closed + open, 64x16) so the
 * shader is 100% valid on frame 0 even before `/models/theater-curtain-vat.bin`
 * finishes loading (~3ms on localhost).
 */
let fallbackVatCache = null;
function getFallbackVat() {
  if (!fallbackVatCache) {
    const cols = 64;
    const rows = 16;
    const drawFrames = 2;
    const dropFrames = 1;
    const totalFrames = drawFrames + dropFrames;
    const u16 = new Uint16Array(cols * rows * totalFrames * 4);
    for (let f = 0; f < totalFrames; f++) {
      const open = f === 1 ? 1.0 : 0.0;
      const span = open > 0.5 ? 0.21 : 0.998;
      for (let j = 0; j < rows; j++) {
        const v = j / (rows - 1);
        for (let i = 0; i < cols; i++) {
          const u = i / (cols - 1);
          const nx = u * span;
          const wave = 0.5 - 0.5 * Math.cos(u * Math.PI * 12.0);
          const dy = 0.008 + wave * (0.068 + open * 0.08);
          const nz = v - 0.5;
          const ao = 0.4 + 0.6 * wave;
          const off = ((f * rows + j) * cols + i) * 4;
          u16[off] = floatToHalf(nx);
          u16[off + 1] = floatToHalf(dy);
          u16[off + 2] = floatToHalf(nz);
          u16[off + 3] = floatToHalf(ao);
        }
      }
    }
    const tex = new DataTexture(u16, cols, rows * totalFrames, "rgba16float");
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.needsUpdate = true;
    fallbackVatCache = {
      texture: tex,
      cols,
      rows,
      drawFrames,
      dropFrames,
      totalFrames,
      bakedOpenSpan: 0.21,
    };
  }
  return fallbackVatCache;
}

let bakedVatPromise = null;
function loadBakedVat() {
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    return null;
  }
  if (!bakedVatPromise) {
    bakedVatPromise = fetch(VAT_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`VAT HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => {
        if (buf.byteLength < 32) throw new Error("VAT binary too short");
        const hdr = new Uint32Array(buf, 0, 8);
        if (hdr[0] !== VAT_MAGIC) {
          throw new Error(`Invalid VAT magic: 0x${hdr[0].toString(16)}`);
        }
        const cols = hdr[2];
        const rows = hdr[3];
        const drawFrames = hdr[4];
        const dropFrames = hdr[5];
        const bakedOpenSpan = Math.max(0.05, (hdr[6] || 2100) / 10000);
        const totalFrames = drawFrames + dropFrames;
        const expectedBytes = 32 + cols * rows * totalFrames * 4 * 2;
        if (buf.byteLength < expectedBytes) {
          throw new Error("VAT binary payload truncated");
        }
        const payload = new Uint16Array(buf, 32, cols * rows * totalFrames * 4);
        const texture = new DataTexture(
          payload,
          cols,
          rows * totalFrames,
          "rgba16float",
        );
        texture.name = "TheaterCurtainVAT";
        texture.magFilter = LinearFilter;
        texture.minFilter = LinearFilter;
        texture.generateMipmaps = false;
        texture.flipY = false;
        texture.needsUpdate = true;
        return {
          texture,
          cols,
          rows,
          drawFrames,
          dropFrames,
          totalFrames,
          bakedOpenSpan,
        };
      })
      .catch((err) => {
        console.warn("[TheaterCurtains3D] Failed to load baked VAT:", err);
        return null;
      });
  }
  return bakedVatPromise;
}

const pbrPromises = new Map();
function loadPbrTriplet(key, urls) {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return null;
  }
  if (!pbrPromises.has(key)) {
    const promise = Promise.all([
      loadTexture(urls.diffuse),
      loadTexture(urls.normal),
      loadTexture(urls.roughness),
    ])
      .then(([diffuse, normal, roughness]) => {
        for (const tex of [diffuse, normal, roughness]) {
          tex.wrapS = RepeatWrapping;
          tex.wrapT = RepeatWrapping;
          tex.anisotropy = 8;
          tex.colorSpace = NoColorSpace;
          tex.needsUpdate = true;
        }
        diffuse.colorSpace = SRGBColorSpace;
        return { diffuse, normal, roughness };
      })
      .catch(() => null);
    pbrPromises.set(key, promise);
  }
  return pbrPromises.get(key);
}

/**
 * WebGPU High-Poly Vertex Animation Texture (VAT) + Photorealistic PBR Cloth Shader.
 *
 * - Vertex stage samples the offline-baked high-poly cloth simulation (`vatTex`,
 *   128x48x36 `rgba16float`), blends smoothly between keyframes, layers subtle
 *   living GPU breeze ripples, and computes exact live-aspect world normals via
 *   high-res central differences — in BOTH the main PBR pass and the shadow depth pass!
 * - Fragment stage samples real 1K Poly Haven diffuse/normal/roughness maps at
 *   un-stretched physical cloth coordinates, combines baked high-poly crease AO
 *   with velvet Fresnel pile sheen and fine woven antique-gold bullion piping.
 */
const CLOTH_VAT_FUNCTIONS_WGSL = `
fn sampleVatSlice(u: f32, v: f32, frameIdx: f32) -> vec4f {
  let cols = material.uVatMeta.x;
  let rows = material.uVatMeta.y;
  let totalFrames = material.uVatMeta.w;
  let tx = (0.5 + clamp(u, 0.0, 1.0) * (cols - 1.0)) / cols;
  let ty = (frameIdx * rows + 0.5 + clamp(v, 0.0, 1.0) * (rows - 1.0)) / (totalFrames * rows);
  return textureSampleLevel(vatTex, vatTex_sampler, vec2f(tx, ty), 0.0);
}

fn sampleVatTrack(u: f32, v: f32, frameF: f32, minFrame: f32, maxFrame: f32) -> vec4f {
  let fClamped = clamp(frameF, minFrame, maxFrame);
  let f0 = floor(fClamped);
  let f1 = min(maxFrame, f0 + 1.0);
  let frac = fClamped - f0;
  let s0 = sampleVatSlice(u, v, f0);
  let s1 = sampleVatSlice(u, v, f1);
  return mix(s0, s1, frac);
}

fn evalCurtainVertex(u: f32, v: f32) -> vec4f {
  let drawFrames = material.uVatMeta.z;
  let totalFrames = material.uVatMeta.w;

  let drawFrameF = material.uAnim.x;
  let dropFrameF = material.uAnim.y;
  let dropWeight = material.uAnim.z;
  let openAmt = material.uAnim.w;

  let drawSample = sampleVatTrack(u, v, drawFrameF, 0.0, max(0.0, drawFrames - 1.0));
  var sample = drawSample;
  if (dropWeight > 0.0005 && totalFrames > drawFrames) {
    let dropSample = sampleVatTrack(u, v, dropFrameF, drawFrames, totalFrames - 1.0);
    sample = mix(drawSample, dropSample, dropWeight);
  }

  let halfW = material.uStageDim.x;
  let totalH = material.uStageDim.y;
  let restY = material.uStageDim.z;

  let sideSign = material.uMotion.x;
  let openScale = material.uMotion.y;
  let wind = material.uMotion.z;
  let tSec = material.uMotion.w;
  let retract = material.uSideKinematics.x;

  // Adapt baked open span smoothly to any live viewport aspect ratio while keeping
  // closed center seam sealed strictly at nx <= 0.9985 (zero left/right crossing!)
  let xAdapt = mix(1.0, openScale, openAmt);
  let nx = clamp(sample.x * xAdapt, 0.0, 0.9985);
  var dy = max(0.004, sample.y);
  var nz = sample.z;

  // Subtle living GPU breeze wave on free interior cloth (zero CPU cost)
  let freeMask = smoothstep(0.05, 0.32, v) * smoothstep(0.04, 0.22, u);
  let phaseOffset = select(0.0, 1.35, sideSign > 0.0);
  let breezeWave =
    sin(tSec * 1.45 + v * 3.8 + u * 6.5 + phaseOffset) * 0.65 +
    sin(tSec * 2.35 - v * 5.2 + u * 9.0 - phaseOffset) * 0.35;
  let windAmp = wind * 0.011 * freeMask;
  dy = max(0.004, dy + breezeWave * windAmp);
  let windXShift = breezeWave * wind * 0.0045 * freeMask * (1.0 - 0.6 * openAmt);

  // Horizontal side-entry / side-retract shift: pushes gathered curtains completely
  // outside the left/right edges when retract == 1.0, and glides smoothly inward to 0.0!
  let retractShift = retract * 0.36;

  let worldX = sideSign * (1.0 - clamp(nx + windXShift, 0.0, 0.9985) + retractShift) * halfW;
  let worldY = max(restY + 0.002, restY + dy);
  let worldZ = nz * totalH;

  return vec4f(worldX, worldY, worldZ, clamp(sample.w, 0.18, 1.0));
}

struct ClothEval {
  albedo: vec3f,
  roughness: f32,
  metalness: f32,
  ao: f32,
};

fn evalSimulatedCloth(
  uvCloth: vec2f,
  creaseAO: f32,
  worldPos: vec3f,
  normalView: vec3f,
  viewDir: vec3f
) -> ClothEval {
  let s = uvCloth.x;
  let vTop = uvCloth.y;

  // Physical cloth UV in meters (anchored to unstretched cloth -> zero weave stretching!)
  let fabricUv = vec2f(
    s * material.uClothMeters.x,
    vTop * material.uClothMeters.y
  ) * material.uUvScale;

  let diffSample = textureSample(fabricDiffTex, fabricDiffTex_sampler, fabricUv).rgb;
  let roughSample = textureSample(fabricRoughTex, fabricRoughTex_sampler, fabricUv).y;

  var surfColor = diffSample * material.uColor;

  // Smooth fold-cavity darkening combining baked high-poly crease AO & true height
  let relHeight = clamp((worldPos.y - material.uBaseY) / 0.12, 0.0, 1.0);
  let cavityBlend = clamp((1.0 - creaseAO) * 0.68 + pow(1.0 - relHeight, 1.65) * 0.24, 0.0, 0.72);
  surfColor = mix(surfColor, material.uCavityColor, cavityBlend);

  // Soft top heading & lower hem shading
  let topShadow = mix(0.76, 1.0, smoothstep(0.0, 0.05, vTop));
  let hemShadow = mix(0.88, 1.0, smoothstep(1.0, 0.93, vTop));

  // Authentic Fresnel velvet/suede pile sheen matching OpenVeilBoard's tabletop
  let sheenNdotV = saturate1(dot(normalize(normalView), viewDir));
  let sheenTerm = pow(1.0 - sheenNdotV, 2.8) * material.uSheen;
  surfColor = surfColor + material.uSheenColor * vec3f(sheenTerm * (0.35 + 0.65 * creaseAO));

  // Razor-sharp procedural woven antique-gold bullion edge piping along inner leading edge
  // (zero extra 1K PBR textures needed -> saves ~12 MB VRAM and 2 texture bindings)
  let edgeBand = smoothstep(0.982, 0.989, s) * (1.0 - smoothstep(0.997, 1.0, s));
  let innerPiping = smoothstep(0.973, 0.976, s) * (1.0 - smoothstep(0.978, 0.981, s));
  let trimMask = clamp(edgeBand + innerPiping * 0.58, 0.0, 1.0);
  let braid = 0.5 + 0.5 * sin(vTop * 420.0 + s * 160.0) * sin(vTop * 420.0 - s * 160.0);
  let trimColor = mix(vec3f(0.58, 0.45, 0.22), vec3f(0.88, 0.75, 0.46), braid);

  let finalAlbedo = mix(surfColor, trimColor, trimMask);
  let clothRough = clamp(roughSample * material.uRough, 0.62, 1.0);
  let trimRough = mix(0.46, 0.24, braid);

  var out: ClothEval;
  out.albedo = finalAlbedo;
  out.roughness = mix(clothRough, trimRough, trimMask);
  out.metalness = mix(0.0, 0.78, trimMask);
  out.ao = clamp(mix(0.32, 1.0, creaseAO) * topShadow * hemShadow, 0.26, 1.0);
  return out;
}
`;

const CLOTH_VAT_VERTEX = `
  {
    let du = 1.0 / max(1.0, material.uVatMeta.x - 1.0);
    let dv = 1.0 / max(1.0, material.uVatMeta.y - 1.0);
    let pC = evalCurtainVertex(uv.x, uv.y);
    let pL = evalCurtainVertex(max(0.0, uv.x - du), uv.y);
    let pR = evalCurtainVertex(min(1.0, uv.x + du), uv.y);
    let pU = evalCurtainVertex(uv.x, max(0.0, uv.y - dv));
    let pD = evalCurtainVertex(uv.x, min(1.0, uv.y + dv));

    let dPdu = pR.xyz - pL.xyz;
    let dPdv = pD.xyz - pU.xyz;
    // Left (side < 0): dPdu ~ +X, dPdv ~ +Z => cross(dPdv, dPdu) ~ +Y
    // Right (side > 0): dPdu ~ -X, dPdv ~ +Z => cross(dPdu, dPdv) ~ +Y
    let rawN = select(cross(dPdv, dPdu), cross(dPdu, dPdv), material.uMotion.x > 0.0);
    let nLen = length(rawN);
    normalLocal = select(vec3f(0.0, 1.0, 0.0), rawN / nLen, nLen > 0.000001);
    positionLocal = pC.xyz;
    v.creaseAO = pC.w;
  }
`;

const CLOTH_VAT_DEPTH_VERTEX = `
  {
    let pC = evalCurtainVertex(uv.x, uv.y);
    positionLocal = pC.xyz;
    v.creaseAO = pC.w;
  }
`;

const CLOTH_PBR_NORMAL = `
  {
    let fabricUv = vec2f(
      uv.x * material.uClothMeters.x,
      uv.y * material.uClothMeters.y
    ) * material.uUvScale;
    let mapN = textureSample(fabricNormTex, fabricNormTex_sampler, fabricUv).xyz * 2.0 - vec3f(1.0);
    let q0 = dFdx3(positionView);
    let q1 = dFdy3(positionView);
    let st0 = dpdx(fabricUv);
    let st1 = -dpdy(fabricUv);
    let q1perp = cross(q1, normalView);
    let q0perp = cross(normalView, q0);
    let Tf = q1perp * st0.x + q0perp * st1.x;
    let Bf = q1perp * st0.y + q0perp * st1.y;
    let detF = max(dot(Tf, Tf), dot(Bf, Bf));
    let scaleF = select(inverseSqrt(detF), 0.0, detF == 0.0);
    let tangentView = Tf * scaleF * faceDirection;
    let bitangentView = Bf * scaleF * faceDirection;
    let TBN = mat3x3f(tangentView, bitangentView, normalView);
    normalView = normalize(TBN * vec3f(mapN.xy * material.uNormalScale, mapN.z));
  }
`;

const CLOTH_PBR_COLOR = `
  let clothEval = evalSimulatedCloth(uv, v.creaseAO, positionWorld, normalView, positionViewDirection);
  diffuseColor = vec4f(clothEval.albedo, 1.0);
`;

const CLOTH_PBR_SURFACE = `
  roughness = clothEval.roughness;
  metalness = clothEval.metalness;
  ambientOcclusion = ambientOcclusion * clothEval.ao;
`;

/**
 * Build a static high-poly (128 x 48) grid geometry once on mount.
 * Winding order is tailored per side so BOTH left and right curtains are true
 * CCW front-facing meshes (+Y normal toward camera).
 */
function createHighPolyCurtainGeometry(sideSign) {
  const count = MESH_COLS * MESH_ROWS;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  for (let r = 0; r < MESH_ROWS; r++) {
    const v = r / (MESH_ROWS - 1);
    for (let c = 0; c < MESH_COLS; c++) {
      const u = c / (MESH_COLS - 1);
      const idx = r * MESH_COLS + c;
      positions[idx * 3] = sideSign * (1 - u);
      positions[idx * 3 + 1] = 0.2;
      positions[idx * 3 + 2] = v - 0.5;
      normals[idx * 3] = 0;
      normals[idx * 3 + 1] = 1;
      normals[idx * 3 + 2] = 0;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  const quadCount = (MESH_COLS - 1) * (MESH_ROWS - 1);
  const indices = new Uint32Array(quadCount * 6);
  let ptr = 0;
  for (let r = 0; r < MESH_ROWS - 1; r++) {
    for (let c = 0; c < MESH_COLS - 1; c++) {
      const i00 = r * MESH_COLS + c;
      const i01 = i00 + 1;
      const i10 = i00 + MESH_COLS;
      const i11 = i10 + 1;
      if (sideSign < 0) {
        // Left: +u is +X, +v is +Z -> CCW (+Y normal) is (i00, i10, i01)
        indices[ptr++] = i00;
        indices[ptr++] = i10;
        indices[ptr++] = i01;
        indices[ptr++] = i10;
        indices[ptr++] = i11;
        indices[ptr++] = i01;
      } else {
        // Right: +u is -X, +v is +Z -> CCW (+Y normal) is (i00, i01, i10)
        indices[ptr++] = i00;
        indices[ptr++] = i01;
        indices[ptr++] = i10;
        indices[ptr++] = i01;
        indices[ptr++] = i11;
        indices[ptr++] = i10;
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.setAttribute("normal", new BufferAttribute(normals, 3));
  geo.setAttribute("uv", new BufferAttribute(uvs, 2));
  geo.setIndex(new BufferAttribute(indices, 1));
  return geo;
}

function createClothVatMaterial(preset, sideSign, initialVat) {
  const material = new MeshStandardMaterial({
    color: "#ffffff",
    roughness: preset.roughness,
    metalness: 0.0,
    envMapIntensity: preset.envMapIntensity,
    side: DoubleSide,
  });
  material.transparent = false;
  material.depthTest = true;
  material.depthWrite = true;

  const uniforms = {
    uClothMeters: uniform(new Vector2(2.6 * FULLNESS_UV_SCALE, 3.2)),
    uUvScale: uniform(preset.uvScale),
    uColor: uniform(new Color(preset.color)),
    uRough: uniform(preset.roughness),
    uSheen: uniform(preset.sheen),
    uSheenColor: uniform(new Color(preset.sheenColor)),
    uCavityColor: uniform(new Color(preset.cavityColor)),
    uNormalScale: uniform(preset.normalScale),
    uBaseY: uniform(0.22),
    uVatMeta: uniform(
      new Vector4(
        initialVat.cols,
        initialVat.rows,
        initialVat.drawFrames,
        initialVat.totalFrames,
      ),
    ),
    uStageDim: uniform(new Vector4(2.6, 3.2, 0.22, 0.0)),
    uAnim: uniform(new Vector4(0, initialVat.drawFrames, 0, 0)),
    uMotion: uniform(new Vector4(sideSign, 1.0, 0.08, 0.0)),
    uSideKinematics: uniform(new Vector2(1.0, 0.0)),
  };

  const fallback = getFallbackPbr();
  material.clothUniforms = uniforms;
  material.hooks = {
    key: "theater-highpoly-vat-cloth-v3",
    uniforms,
    varyings: {
      creaseAO: "f32",
    },
    textures: {
      vatTex: initialVat.texture,
      fabricDiffTex: fallback.diffuse,
      fabricRoughTex: fallback.roughness,
      fabricNormTex: fallback.normal,
    },
    functions: CLOTH_VAT_FUNCTIONS_WGSL,
    vertex: CLOTH_VAT_VERTEX,
    depthVertex: CLOTH_VAT_DEPTH_VERTEX,
    normal: CLOTH_PBR_NORMAL,
    color: CLOTH_PBR_COLOR,
    surface: CLOTH_PBR_SURFACE,
  };
  return material;
}

function targetOpenForState(curtain) {
  if (curtain === "open") return 1.0;
  if (curtain === "peek") return 0.34;
  return 0.0;
}

/**
 * High-Poly Baked Physics 3D Theater Curtains (WebGPU GPU VAT Playback):
 * - 128 x 48 vertices (11,938 triangles per half, ~23,876 smooth triangles total!)
 * - Offline-baked high-precision multi-substep cloth simulation played back on the GPU
 *   with zero per-frame CPU physics or geometry uploads
 * - Exact live-aspect GPU central-difference normals in BOTH color and shadow passes
 * - Strictly elevated above Counter.slab's true extruded top surface (`slabTopY + 0.085`)
 * - 1K Poly Haven PBR textiles calibrated 1:1 with OpenVeilBoard's tabletop
 */
export class TheaterCurtains3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.object = new Group();
    this.object.name = "TheaterCurtains3D";
    this.object.visible = false;

    this.active = false;
    this.curtainState = "closed";
    this.fabricId = loadCurtainFabricId();
    this.windStrength = 0.08;
    this.elapsedSec = 0;
    this.lifting = false;
    this.disposed = false;

    this.anim = {
      open: 1, // 0 = closed at center stage, 1 = gathered at outer edges
      retract: 1, // 0 = on-stage, 1 = retracted off-screen past left/right edges
    };
    this.tween = null;
    this.retractTween = null;

    this.vatData = getFallbackVat();
    const initialPreset = CURTAIN_FABRIC_PRESETS[this.fabricId];

    this.leftGeo = createHighPolyCurtainGeometry(-1);
    this.rightGeo = createHighPolyCurtainGeometry(1);
    this.leftMat = createClothVatMaterial(initialPreset, -1, this.vatData);
    this.rightMat = createClothVatMaterial(initialPreset, 1, this.vatData);

    this.leftMesh = new Mesh(this.leftGeo, this.leftMat);
    this.leftMesh.castShadow = true;
    this.leftMesh.receiveShadow = true;
    this.leftMesh.frustumCulled = false;
    this.leftMesh.renderOrder = 6;

    this.rightMesh = new Mesh(this.rightGeo, this.rightMat);
    this.rightMesh.castShadow = true;
    this.rightMesh.receiveShadow = true;
    this.rightMesh.frustumCulled = false;
    this.rightMesh.renderOrder = 6;

    this.object.add(this.leftMesh, this.rightMesh);

    // Lazy-load baked VAT + 1K fabric PBR maps only when Theater is entered
    // (0 extra startup network bandwidth and 0 extra VRAM on the main tabletop!)
    this.assetsRequested = false;
    this.applyFabricUniforms(this.fabricId);
    this.off = ctx.app.onFrame((dt) => this.frame(dt));
  }

  preloadAssets() {
    if (this.assetsRequested || this.disposed) return;
    this.assetsRequested = true;
    this.loadVatAsset();
    this.loadFabricTextures(this.fabricId);
  }

  loadVatAsset() {
    const promise = loadBakedVat();
    if (!promise) return;
    promise.then((vat) => {
      if (!vat || this.disposed) return;
      this.vatData = vat;
      for (const mat of [this.leftMat, this.rightMat]) {
        mat.hooks.textures.vatTex = vat.texture;
        mat.clothUniforms.uVatMeta.value.set(
          vat.cols,
          vat.rows,
          vat.drawFrames,
          vat.totalFrames,
        );
        mat.needsUpdate = true;
      }
      this.syncUniforms();
      this.ctx.app?.invalidate?.();
    });
  }

  getViewportMetrics() {
    const { layout } = this.ctx.counter.get();
    if (!layout) return null;
    // Exact extruded top Y of Counter.slab (matches Counter.js lines 228-238!)
    const slabTopY =
      (layout.thickness ?? 0.06) +
      Math.max(layout.bevelThickness ?? 0, layout.indentDepth ?? 0) +
      0.01;
    const restY = slabTopY + FRAME_TOP_CLEARANCE;

    const cam = this.ctx.app.camera;
    const camY = Number.isFinite(cam?.position?.y) ? cam.position.y : CAMERA_HEIGHT;
    const camFov = Number.isFinite(cam?.fov) ? cam.fov : CAMERA_FOV;
    const pixelW = Math.max(1, this.ctx.app.size?.width ?? 1280);
    const pixelH = Math.max(1, this.ctx.app.size?.height ?? 720);
    const viewAtRest = getViewportWorldSize(
      pixelW,
      pixelH,
      Math.max(0.5, camY - restY),
      camFov,
    );
    const totalW = viewAtRest.width * VIEWPORT_BLEED_W;
    const halfW = totalW * 0.5;
    const totalH = viewAtRest.height * VIEWPORT_BLEED_H;
    const outerBezelRatio = Math.max(
      0.075,
      (totalW - layout.indentWidth) / Math.max(totalW, 0.01),
    );
    // Open curtain hugs the outer wooden bezel cleanly outside the recessed tabletop
    const openSpanRatio = Math.min(0.22, Math.max(0.135, outerBezelRatio + 0.035));
    return { halfW, totalH, openSpanRatio, restY };
  }

  applyFabricUniforms(nextFabricId) {
    const preset =
      CURTAIN_FABRIC_PRESETS[nextFabricId] ??
      CURTAIN_FABRIC_PRESETS.velour_velvet;
    this.fabricId = preset.id;

    for (const mat of [this.leftMat, this.rightMat]) {
      const u = mat.clothUniforms;
      u.uUvScale.value = preset.uvScale;
      u.uColor.value.set(preset.color);
      u.uRough.value = preset.roughness;
      u.uSheen.value = preset.sheen;
      u.uSheenColor.value.set(preset.sheenColor);
      u.uCavityColor.value.set(preset.cavityColor);
      u.uNormalScale.value = preset.normalScale;
      mat.envMapIntensity = preset.envMapIntensity;
    }
    return preset;
  }

  loadFabricTextures(fabricId) {
    const preset =
      CURTAIN_FABRIC_PRESETS[fabricId] ?? CURTAIN_FABRIC_PRESETS.velour_velvet;
    const expectedId = preset.id;
    const promise = loadPbrTriplet(`fabric:${preset.id}`, preset.maps);
    if (promise) {
      promise.then((set) => {
        if (!set || this.disposed || this.fabricId !== expectedId) return;
        for (const mat of [this.leftMat, this.rightMat]) {
          mat.hooks.textures.fabricDiffTex = set.diffuse;
          mat.hooks.textures.fabricRoughTex = set.roughness;
          mat.hooks.textures.fabricNormTex = set.normal;
          mat.needsUpdate = true;
        }
        this.ctx.app?.invalidate?.();
      });
    }
  }

  applyFabricPreset(nextFabricId) {
    const preset = this.applyFabricUniforms(nextFabricId);
    if (this.assetsRequested) {
      this.loadFabricTextures(preset.id);
    }
    this.ctx.app?.invalidate?.();
  }

  isVisible() {
    return this.object.visible;
  }

  isAnimating() {
    if (!this.object.visible) return false;
    if (this.tween || this.retractTween) return true;
    if (prefersReducedMotion()) return false;
    // Allow GPU to idle cleanly when curtains are fully parked on the outer wood bezel
    // in calm lighting; animate continuously only during active storm wind or closed drape sway.
    return this.windStrength > 0.12 || this.anim.open < 0.95;
  }

  killTweens() {
    this.tween?.kill?.();
    this.tween = null;
    this.retractTween?.kill?.();
    this.retractTween = null;
  }

  setState({
    active = false,
    curtain = "closed",
    wind = 0.08,
    fabricId,
    mode = "auto",
  } = {}) {
    if (active) {
      this.preloadAssets();
    }
    if (fabricId && fabricId !== this.fabricId) {
      this.applyFabricPreset(fabricId);
    }
    const nextActive = Boolean(active);
    const prevActive = this.active;
    const prevCurtain = this.curtainState;
    this.windStrength = Math.max(0, Math.min(1.4, Number(wind) || 0));

    // Keep an in-progress side-entry closing sweep uninterrupted when TheaterStagePlayer mounts
    if (
      nextActive &&
      prevActive &&
      curtain === prevCurtain &&
      mode === "auto" &&
      (this.tween || this.retractTween)
    ) {
      this.ctx.app?.invalidate?.();
      return;
    }

    this.active = nextActive;
    this.curtainState = curtain;
    this.killTweens();

    // Exiting theater: part the curtains wide from center stage all the way off both sides!
    if (!nextActive) {
      if (!prevActive && !this.object.visible) return;
      this.lifting = true;
      const openDur = whenMotion(0.86);
      if (openDur <= 0) {
        this.object.visible = false;
        this.lifting = false;
        this.anim.open = 1;
        this.anim.retract = 1;
        this.syncUniforms();
        this.ctx.app?.invalidate?.();
        return;
      }
      this.tween = gsap.to(this.anim, {
        open: 1,
        duration: openDur,
        ease: "power2.inOut",
        onUpdate: () => {
          this.syncUniforms();
          this.ctx.app?.invalidate?.();
        },
        onComplete: () => {
          this.tween = null;
        },
      });
      this.retractTween = gsap.to(this.anim, {
        retract: 1,
        delay: openDur * 0.42,
        duration: openDur * 0.62,
        ease: "power2.in",
        onUpdate: () => {
          this.syncUniforms();
          this.ctx.app?.invalidate?.();
        },
        onComplete: () => {
          this.retractTween = null;
          this.lifting = false;
          if (!this.active) {
            this.object.visible = false;
          }
          this.ctx.app?.invalidate?.();
        },
      });
      this.syncUniforms();
      this.ctx.app?.invalidate?.();
      return;
    }

    this.lifting = false;
    this.object.visible = true;
    const targetOpen = targetOpenForState(curtain);

    // Entering theater: unfurl & glide in smoothly from both left and right sides,
    // gradually closing together at center stage (no sky drop!)
    if (!prevActive || mode === "enter" || mode === "drop") {
      const immediate = mode === "immediate" || prefersReducedMotion();
      if (immediate) {
        this.anim.open = targetOpen;
        this.anim.retract = 0;
        this.syncUniforms();
        this.ctx.app?.invalidate?.();
        return;
      }
      this.anim.open = 1;
      this.anim.retract = 1;
      this.syncUniforms();

      const closeDur = whenMotion(0.96);
      this.retractTween = gsap.to(this.anim, {
        retract: 0,
        duration: closeDur * 0.44,
        ease: "power2.out",
        onUpdate: () => {
          this.syncUniforms();
          this.ctx.app?.invalidate?.();
        },
        onComplete: () => {
          this.retractTween = null;
        },
      });
      this.tween = gsap.to(this.anim, {
        open: targetOpen,
        duration: closeDur,
        ease: "power2.inOut",
        onUpdate: () => {
          this.syncUniforms();
          this.ctx.app?.invalidate?.();
        },
        onComplete: () => {
          this.tween = null;
          this.syncUniforms();
          this.ctx.app?.invalidate?.();
        },
      });
      this.ctx.app?.invalidate?.();
      return;
    }

    // In-theater horizontal draw open / close / peek / dramatic side slam
    const isSlam = curtain === "slam" && prevCurtain !== "slam";
    const dur = isSlam ? whenMotion(0.4) : whenMotion(0.88);
    if (dur <= 0) {
      this.anim.open = targetOpen;
      this.anim.retract = 0;
      this.syncUniforms();
    } else {
      this.tween = gsap.to(this.anim, {
        open: targetOpen,
        retract: 0,
        duration: dur,
        ease: isSlam ? "power3.in" : "power2.inOut",
        onUpdate: () => {
          this.syncUniforms();
          this.ctx.app?.invalidate?.();
        },
        onComplete: () => {
          this.tween = null;
          this.syncUniforms();
          this.ctx.app?.invalidate?.();
        },
      });
    }
    this.ctx.app?.invalidate?.();
  }

  syncUniforms() {
    const metrics = this.getViewportMetrics();
    if (!metrics) return;
    const { halfW, totalH, openSpanRatio, restY } = metrics;
    const openClamped = Math.max(0, Math.min(1, this.anim.open));
    const retractClamped = Math.max(0, Math.min(1, this.anim.retract));

    const { drawFrames, bakedOpenSpan } = this.vatData;
    const drawFrameF = openClamped * Math.max(0, drawFrames - 1);
    const openScale = openSpanRatio / Math.max(0.05, bakedOpenSpan);

    const pairs = [
      [this.leftMat, -1.0],
      [this.rightMat, 1.0],
    ];
    for (const [mat, sideSign] of pairs) {
      const u = mat.clothUniforms;
      u.uClothMeters.value.set(halfW * FULLNESS_UV_SCALE, totalH);
      u.uBaseY.value = restY;
      u.uStageDim.value.set(halfW, totalH, restY, 0);
      u.uAnim.value.set(drawFrameF, 0, 0, openClamped);
      u.uMotion.value.set(
        sideSign,
        openScale,
        prefersReducedMotion() ? 0 : this.windStrength,
        this.elapsedSec,
      );
      u.uSideKinematics.value.set(retractClamped, SIDE_RETRACT_SHIFT);
    }
  }

  frame(dt = 0.016) {
    if (!this.object.visible) return;
    if (!prefersReducedMotion()) {
      const safeDt = Math.min(0.05, Math.max(0.004, Number(dt) || 0.016));
      this.elapsedSec += safeDt;
    }
    this.syncUniforms();
  }

  dispose() {
    this.disposed = true;
    this.killTweens();
    this.off?.();
    this.leftGeo.dispose();
    this.rightGeo.dispose();
    this.leftMat.dispose();
    this.rightMat.dispose();
  }
}
