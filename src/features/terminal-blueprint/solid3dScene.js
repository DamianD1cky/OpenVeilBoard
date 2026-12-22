import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Plane,
  PointLight,
  Raycaster,
  Renderer,
  RenderTarget,
  RepeatWrapping,
  RingGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  mergeGeometries,
} from "../../engine/index.js";
import { COMMON } from "../../engine/wgsl.js";
import {
  buildSolidFloorLayout,
  computeVerticalShaftLinks,
  SOLID_FLOOR_SPACING,
  SOLID_FLOOR_THICKNESS,
  SOLID_WALL_HEIGHT,
} from "./solid3dMeshBuilder.ts";

const BEAUTY_PASS = {
  id: `solid3d-beauty`,
  kind: `color`,
  sceneHook: null,
  ao: null,
  outputs: [{ name: `output`, type: `vec4f` }],
  write: `out.output = outputColor;`,
};

const TONEMAP_FRAGMENT = `
${COMMON}
@group(0) @binding(0) var beauty: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;

@fragment
fn fs(in: FullscreenOut) -> @location(0) vec4f {
  let raw = textureSample(beauty, linearSampler, in.uv);
  let centerDist = distance(in.uv, vec2f(0.5, 0.5));
  let vignette = 1.0 - smoothstep(0.42, 0.94, centerDist) * 0.26;
  let scanline = 1.0 - step(0.5, fract(in.clip.y * 0.5)) * 0.04;
  let mapped = sRGBTransferOETF(acesFilmicToneMapping(raw.rgb * vignette * scanline, 1.08));
  return vec4f(mapped, 1.0);
}
`;

const LINEAR_SAMPLER = {
  isSampler: true,
  texture: {
    wrapS: `clamp-to-edge`,
    wrapT: `clamp-to-edge`,
    magFilter: `linear`,
    minFilter: `linear`,
    anisotropy: 1,
  },
};

const FLOOR_PLANE = new Plane(new Vector3(0, 1, 0), 0);
const PING_DURATION_MS = 3200;
const MAX_LOCAL_LIGHTS = 1;

function hexToRgb(hex) {
  const clean = String(hex || "#3dff7f").replace("#", "");
  const parsed = Number.parseInt(
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean.slice(0, 6),
    16,
  );
  if (!Number.isFinite(parsed)) return { r: 61, g: 255, b: 127 };
  return {
    r: (parsed >> 16) & 255,
    g: (parsed >> 8) & 255,
    b: parsed & 255,
  };
}

function mixHex(hexA, hexB, weightB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const clamped = Math.max(0, Math.min(1, weightB));
  const r = Math.round(a.r + (b.r - a.r) * clamped);
  const g = Math.round(a.g + (b.g - a.g) * clamped);
  const bl = Math.round(a.b + (b.b - a.b) * clamped);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

function createDeterministicRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createIndustrialFloorTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const rand = createDeterministicRng(19620412);
    ctx.fillStyle = "#5b6166";
    ctx.fillRect(0, 0, size, size);

    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.08,
      size * 0.5,
      size * 0.5,
      size * 0.68,
    );
    grad.addColorStop(0, "rgba(255, 250, 240, 0.08)");
    grad.addColorStop(1, "rgba(18, 22, 26, 0.16)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    for (let index = 0; index < 1400; index += 1) {
      const px = Math.floor(rand() * size);
      const py = Math.floor(rand() * size);
      const shade = rand() > 0.5 ? 225 : 28;
      const alpha = 0.03 + rand() * 0.05;
      ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha.toFixed(3)})`;
      ctx.fillRect(px, py, 2, 2);
    }

    ctx.strokeStyle = "rgba(20, 24, 28, 0.68)";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, size - 4, size - 4);

    ctx.strokeStyle = "rgba(208, 214, 220, 0.16)";
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, size - 12, size - 12);

    ctx.strokeStyle = "rgba(26, 30, 34, 0.24)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, 6);
    ctx.lineTo(size * 0.5, size - 6);
    ctx.moveTo(6, size * 0.5);
    ctx.lineTo(size - 6, size * 0.5);
    ctx.stroke();

    ctx.fillStyle = "rgba(25, 29, 33, 0.45)";
    const inset = 18;
    for (const [bx, by] of [
      [inset, inset],
      [size - inset, inset],
      [inset, size - inset],
      [size - inset, size - inset],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createIndustrialWallTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const rand = createDeterministicRng(19740821);
    ctx.fillStyle = "#767c80";
    ctx.fillRect(0, 0, size, size);

    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, "rgba(242, 245, 248, 0.14)");
    grad.addColorStop(0.55, "rgba(120, 126, 130, 0.0)");
    grad.addColorStop(1, "rgba(24, 28, 30, 0.28)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    for (let band = 0; band < 4; band += 1) {
      const y0 = band * 64;
      ctx.fillStyle =
        band % 2 === 0 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.045)";
      ctx.fillRect(0, y0, size, 64);
      ctx.fillStyle = "rgba(28, 32, 36, 0.42)";
      ctx.fillRect(0, y0, size, 2);
    }

    ctx.fillStyle = "rgba(28, 32, 36, 0.34)";
    ctx.fillRect(126, 0, 3, size);
    ctx.fillRect(0, 0, 2, size);

    for (let index = 0; index < 1100; index += 1) {
      const px = Math.floor(rand() * size);
      const py = Math.floor(rand() * size);
      const val = rand() > 0.45 ? 210 : 35;
      ctx.fillStyle = `rgba(${val},${val},${val},0.055)`;
      ctx.fillRect(px, py, 2, 2);
    }

    ctx.fillStyle = "rgba(28, 32, 36, 0.62)";
    for (const tx of [36, 92, 164, 220]) {
      for (const ty of [44, 172]) {
        ctx.beginPath();
        ctx.arc(tx, ty, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createHazardStripeTexture() {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#d99d24";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#1c1f22";
    ctx.beginPath();
    for (let offset = -size; offset < size * 2; offset += 32) {
      ctx.moveTo(offset, 0);
      ctx.lineTo(offset + 16, 0);
      ctx.lineTo(offset + 16 - size, size);
      ctx.lineTo(offset - size, size);
      ctx.closePath();
    }
    ctx.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createTerminalFloorTexture(inkHex, bgHex) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const base = mixHex(bgHex, inkHex, 0.09);
    const line = mixHex(bgHex, inkHex, 0.45);
    const bright = mixHex(bgHex, inkHex, 0.78);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    for (let scan = 0; scan < size; scan += 8) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
      ctx.fillRect(0, scan, size, 2);
    }

    ctx.strokeStyle = line;
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, size - 4, size - 4);

    ctx.strokeStyle = mixHex(bgHex, inkHex, 0.22);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, 4);
    ctx.lineTo(size * 0.5, size - 4);
    ctx.moveTo(4, size * 0.5);
    ctx.lineTo(size - 4, size * 0.5);
    ctx.stroke();

    ctx.fillStyle = bright;
    ctx.fillRect(8, 8, 8, 2);
    ctx.fillRect(8, 8, 2, 8);
    ctx.fillRect(size - 16, size - 10, 8, 2);
    ctx.fillRect(size - 10, size - 16, 2, 8);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createTerminalWallTexture(inkHex, bgHex) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = mixHex(bgHex, inkHex, 0.16);
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = mixHex(bgHex, inkHex, 0.28);
    for (let rib = 0; rib < 4; rib += 1) {
      ctx.fillRect(0, rib * 64 + 10, size, 12);
    }

    ctx.strokeStyle = mixHex(bgHex, inkHex, 0.58);
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, 0);
    ctx.lineTo(size * 0.5, size);
    ctx.stroke();
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createTiledBox(width, height, depth, cx, cy, cz, tileScale = 1) {
  const geo = new BoxGeometry(width, height, depth);
  const uvAttr = geo.attributes.uv;
  const scales = [
    [depth * tileScale, height * tileScale],
    [depth * tileScale, height * tileScale],
    [width * tileScale, depth * tileScale],
    [width * tileScale, depth * tileScale],
    [width * tileScale, height * tileScale],
    [width * tileScale, height * tileScale],
  ];
  for (let face = 0; face < 6; face += 1) {
    const [su, sv] = scales[face];
    const start = face * 4;
    for (let vert = 0; vert < 4; vert += 1) {
      const idx = start + vert;
      uvAttr.setXY(idx, uvAttr.getX(idx) * su, uvAttr.getY(idx) * sv);
    }
  }
  geo.translate(cx, cy, cz);
  return geo;
}

function mergeAndDispose(geometries) {
  if (!geometries.length) return null;
  const merged = mergeGeometries(geometries, false);
  for (const geo of geometries) geo.dispose();
  return merged;
}

function disposeObjectTree(root) {
  const seenGeos = new Set();
  const seenMats = new Set();
  root.traverse((obj) => {
    if (obj.geometry && !obj.userData?.sharedGeometry && !seenGeos.has(obj.geometry)) {
      seenGeos.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (obj.material) {
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of list) {
        if (mat && !mat.userData?.sharedMaterial && !seenMats.has(mat)) {
          seenMats.add(mat);
          mat.dispose();
        }
      }
    }
  });
  while (root.children.length > 0) {
    root.remove(root.children[root.children.length - 1]);
  }
}

function createMaterialSet(styleMode, palette, textures) {
  const isIndustrial = styleMode === "industrial";
  const mode = palette?.mode || "green";
  const ink = palette?.ink || "#3dff7f";
  const dim = palette?.dim || "#27a457";
  const bg = palette?.bg || "#030a05";
  const panel = palette?.panel || "#06150b";
  const bright = palette?.bright || "#d4ffe2";
  const alert = palette?.alert || "#ff5a45";

  const shared = (mat) => {
    mat.userData = { ...(mat.userData || {}), sharedMaterial: true };
    return mat;
  };

  if (isIndustrial) {
    const lightingByTheme =
      mode === "amber"
        ? {
            ambientColor: mixHex("#d6bc92", ink, 0.3),
            keyColor: mixHex("#fff2d6", bright, 0.5),
            rimColor: mixHex("#e09838", ink, 0.55),
          }
        : mode === "ice"
          ? {
              ambientColor: mixHex("#a4cde0", ink, 0.28),
              keyColor: mixHex("#eef9ff", bright, 0.45),
              rimColor: mixHex("#4fb8e8", ink, 0.55),
            }
          : {
              ambientColor: mixHex("#a8d4b8", ink, 0.28),
              keyColor: mixHex("#eafff0", bright, 0.45),
              rimColor: mixHex("#54c880", ink, 0.55),
            };
    const floorBaseTint = mixHex(mixHex("#aeb6bc", bright, 0.26), ink, 0.08);
    const wallBaseTint = mixHex(mixHex("#bcc4ca", bright, 0.24), ink, 0.06);
    return {
      bgHex: mixHex(bg, panel, 0.45),
      ambientColor: lightingByTheme.ambientColor,
      ambientIntensity: 0.84,
      keyColor: lightingByTheme.keyColor,
      keyIntensity: 2.85,
      rimColor: lightingByTheme.rimColor,
      rimIntensity: 1.25,
      floorBright: shared(
        new MeshStandardMaterial({
          color: floorBaseTint,
          map: textures.indFloor,
          roughness: 0.86,
          metalness: 0.08,
        }),
      ),
      floorDim: shared(
        new MeshStandardMaterial({
          color: mixHex("#444b50", panel, 0.45),
          map: textures.indFloor,
          roughness: 0.92,
          metalness: 0.06,
        }),
      ),
      foundation: shared(
        new MeshStandardMaterial({
          color: mixHex(panel, dim, 0.14),
          roughness: 0.9,
          metalness: 0.15,
        }),
      ),
      wallBase: shared(
        new MeshStandardMaterial({
          color: mixHex("#30383e", panel, 0.38),
          roughness: 0.56,
          metalness: 0.48,
        }),
      ),
      wallCore: shared(
        new MeshStandardMaterial({
          color: wallBaseTint,
          map: textures.indWall,
          roughness: 0.84,
          metalness: 0.06,
        }),
      ),
      wallCap: shared(
        new MeshStandardMaterial({
          color: mixHex(panel, ink, 0.3),
          emissive: dim,
          emissiveIntensity: 0.18,
          roughness: 0.5,
          metalness: 0.34,
        }),
      ),
      wallDim: shared(
        new MeshStandardMaterial({
          color: mixHex("#40484e", panel, 0.42),
          roughness: 0.9,
          metalness: 0.08,
        }),
      ),
      fogEdge: shared(
        new MeshStandardMaterial({
          color: mixHex(ink, "#e6a832", 0.35),
          emissive: mixHex(dim, "#b87418", 0.35),
          emissiveIntensity: 0.72,
          roughness: 0.5,
          metalness: 0.25,
        }),
      ),
      doorFrame: shared(
        new MeshStandardMaterial({
          color: mixHex("#353e45", panel, 0.36),
          roughness: 0.48,
          metalness: 0.62,
        }),
      ),
      doorSill: shared(
        new MeshStandardMaterial({
          color: mixHex("#e4e4e4", bright, 0.22),
          map: textures.hazard,
          roughness: 0.62,
          metalness: 0.18,
        }),
      ),
      doorLeafClosed: shared(
        new MeshStandardMaterial({
          color: mixHex("#556258", dim, 0.26),
          roughness: 0.52,
          metalness: 0.55,
        }),
      ),
      doorLeafLocked: shared(
        new MeshStandardMaterial({
          color: mixHex("#753934", alert, 0.25),
          roughness: 0.5,
          metalness: 0.52,
        }),
      ),
      doorLeafOpen: shared(
        new MeshStandardMaterial({
          color: mixHex("#42524c", dim, 0.22),
          roughness: 0.55,
          metalness: 0.5,
        }),
      ),
      steelDark: shared(
        new MeshStandardMaterial({
          color: mixHex("#2e363d", panel, 0.34),
          roughness: 0.48,
          metalness: 0.66,
        }),
      ),
      steelLight: shared(
        new MeshStandardMaterial({
          color: mixHex("#7a8690", bright, 0.18),
          roughness: 0.4,
          metalness: 0.72,
        }),
      ),
      oliveMetal: shared(
        new MeshStandardMaterial({
          color: mixHex("#57644a", dim, 0.22),
          roughness: 0.62,
          metalness: 0.34,
        }),
      ),
      crateWood: shared(
        new MeshStandardMaterial({
          color: mixHex("#7c6848", bright, 0.12),
          roughness: 0.78,
          metalness: 0.08,
        }),
      ),
      copper: shared(
        new MeshStandardMaterial({
          color: mixHex("#b67a42", bright, 0.1),
          roughness: 0.38,
          metalness: 0.78,
        }),
      ),
      concreteStep: shared(
        new MeshStandardMaterial({
          color: mixHex("#848c92", bright, 0.2),
          roughness: 0.85,
          metalness: 0.05,
        }),
      ),
      ledGreen: shared(
        new MeshStandardMaterial({
          color: "#35e07a",
          emissive: "#28d46e",
          emissiveIntensity: 1.9,
          roughness: 0.3,
        }),
      ),
      ledAmber: shared(
        new MeshStandardMaterial({
          color: "#f2b63d",
          emissive: "#e39c1e",
          emissiveIntensity: 1.8,
          roughness: 0.3,
        }),
      ),
      ledRed: shared(
        new MeshStandardMaterial({
          color: "#ff4f42",
          emissive: "#eb2f24",
          emissiveIntensity: 2.2,
          roughness: 0.3,
        }),
      ),
      ledCyan: shared(
        new MeshStandardMaterial({
          color: "#60d4ff",
          emissive: "#38b8f0",
          emissiveIntensity: 1.9,
          roughness: 0.3,
        }),
      ),
      radGlow: shared(
        new MeshStandardMaterial({
          color: "#a8f244",
          emissive: "#7cd81e",
          emissiveIntensity: 2.0,
          roughness: 0.32,
        }),
      ),
      xrayFloor: shared(
        new MeshStandardMaterial({
          color: mixHex(dim, bright, 0.25),
          emissive: dim,
          emissiveIntensity: 0.18,
          roughness: 0.75,
          metalness: 0.15,
          transparent: true,
          opacity: 0.13,
          depthWrite: false,
        }),
      ),
      xrayWall: shared(
        new MeshStandardMaterial({
          color: mixHex(ink, bright, 0.35),
          emissive: dim,
          emissiveIntensity: 0.22,
          roughness: 0.65,
          metalness: 0.2,
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
        }),
      ),
      xrayAboveWall: shared(
        new MeshBasicMaterial({
          color: mixHex(ink, bright, 0.45),
          transparent: true,
          opacity: 0.065,
          depthWrite: false,
        }),
      ),
      shaftTruss: shared(
        new MeshStandardMaterial({
          color: mixHex(ink, bright, 0.32),
          emissive: dim,
          emissiveIntensity: 0.65,
          roughness: 0.45,
          metalness: 0.5,
          transparent: true,
          opacity: 0.58,
          depthWrite: false,
        }),
      ),
      hoverTile: shared(
        new MeshBasicMaterial({
          color: ink,
          transparent: true,
          opacity: 0.4,
          side: DoubleSide,
          depthWrite: false,
        }),
      ),
      hoverTileBlocked: shared(
        new MeshBasicMaterial({
          color: alert,
          transparent: true,
          opacity: 0.34,
          side: DoubleSide,
          depthWrite: false,
        }),
      ),
      trajectory: shared(
        new MeshBasicMaterial({
          color: mixHex(ink, bright, 0.35),
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        }),
      ),
      selectRing: shared(
        new MeshBasicMaterial({
          color: bright,
          transparent: true,
          opacity: 0.88,
          side: DoubleSide,
          depthWrite: false,
        }),
      ),
      selectRingOuter: shared(
        new MeshBasicMaterial({
          color: ink,
          transparent: true,
          opacity: 0.34,
          side: DoubleSide,
          depthWrite: false,
        }),
      ),
      tokenBase: shared(
        new MeshStandardMaterial({
          color: mixHex("#262d33", panel, 0.42),
          roughness: 0.46,
          metalness: 0.64,
        }),
      ),
      tokenPc: shared(
        new MeshStandardMaterial({
          color: mixHex("#4ab8e8", bright, 0.16),
          emissive: "#154e6b",
          emissiveIntensity: 0.42,
          roughness: 0.36,
          metalness: 0.45,
        }),
      ),
      tokenNpc: shared(
        new MeshStandardMaterial({
          color: "#d4a64a",
          emissive: "#573f12",
          emissiveIntensity: 0.32,
          roughness: 0.42,
          metalness: 0.38,
        }),
      ),
      tokenThreat: shared(
        new MeshStandardMaterial({
          color: "#d94138",
          emissive: "#8a1b16",
          emissiveIntensity: 0.78,
          roughness: 0.35,
          metalness: 0.42,
        }),
      ),
      tokenObjective: shared(
        new MeshStandardMaterial({
          color: mixHex(ink, bright, 0.28),
          emissive: dim,
          emissiveIntensity: 0.82,
          roughness: 0.28,
          metalness: 0.5,
        }),
      ),
      tokenVehicle: shared(
        new MeshStandardMaterial({
          color: "#6e7e67",
          emissive: "#222b20",
          emissiveIntensity: 0.25,
          roughness: 0.52,
          metalness: 0.58,
        }),
      ),
      notePinCore: shared(
        new MeshStandardMaterial({
          color: bright,
          emissive: ink,
          emissiveIntensity: 1.55,
          roughness: 0.22,
          metalness: 0.35,
        }),
      ),
      notePinCoreHover: shared(
        new MeshStandardMaterial({
          color: "#ffffff",
          emissive: bright,
          emissiveIntensity: 2.35,
          roughness: 0.16,
          metalness: 0.25,
        }),
      ),
      notePinAlert: shared(
        new MeshStandardMaterial({
          color: alert,
          emissive: alert,
          emissiveIntensity: 1.7,
          roughness: 0.25,
          metalness: 0.3,
        }),
      ),
      notePinRing: shared(
        new MeshBasicMaterial({
          color: ink,
          transparent: true,
          opacity: 0.72,
          side: DoubleSide,
          depthWrite: false,
        }),
      ),
      notePinRingHover: shared(
        new MeshBasicMaterial({
          color: bright,
          transparent: true,
          opacity: 0.96,
          side: DoubleSide,
          depthWrite: false,
        }),
      ),
      notePinRingAlert: shared(
        new MeshBasicMaterial({
          color: alert,
          transparent: true,
          opacity: 0.82,
          side: DoubleSide,
          depthWrite: false,
        }),
      ),
      notePinHit: shared(
        new MeshBasicMaterial({
          color: ink,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
        }),
      ),
      pingColor: ink,
    };
  }

  // Terminal Solid PBR Style (phosphor-tinted solid modeling)
  const termBg = bg;
  const termFloorTint = mixHex(panel, ink, 0.24);
  const termWallTint = mixHex(panel, ink, 0.42);
  const termCapTint = mixHex(dim, bright, 0.34);
  const termDimTint = mixHex(bg, panel, 0.78);
  return {
    bgHex: termBg,
    ambientColor: mixHex("#ffffff", ink, 0.5),
    ambientIntensity: 0.62,
    keyColor: mixHex("#ffffff", bright, 0.45),
    keyIntensity: 2.35,
    rimColor: ink,
    rimIntensity: 0.92,
    floorBright: shared(
      new MeshStandardMaterial({
        color: termFloorTint,
        map: textures.termFloor,
        emissive: mixHex("#000000", dim, 0.35),
        emissiveIntensity: 0.32,
        roughness: 0.62,
        metalness: 0.32,
      }),
    ),
    floorDim: shared(
      new MeshStandardMaterial({
        color: termDimTint,
        map: textures.termFloor,
        roughness: 0.78,
        metalness: 0.22,
      }),
    ),
    foundation: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, panel, 0.55),
        roughness: 0.85,
        metalness: 0.28,
      }),
    ),
    wallBase: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.28),
        roughness: 0.5,
        metalness: 0.56,
      }),
    ),
    wallCore: shared(
      new MeshStandardMaterial({
        color: termWallTint,
        map: textures.termWall,
        emissive: mixHex("#000000", dim, 0.42),
        emissiveIntensity: 0.36,
        roughness: 0.58,
        metalness: 0.36,
      }),
    ),
    wallCap: shared(
      new MeshStandardMaterial({
        color: termCapTint,
        emissive: ink,
        emissiveIntensity: 0.24,
        roughness: 0.38,
        metalness: 0.48,
      }),
    ),
    wallDim: shared(
      new MeshStandardMaterial({
        color: termDimTint,
        roughness: 0.76,
        metalness: 0.25,
      }),
    ),
    fogEdge: shared(
      new MeshStandardMaterial({
        color: ink,
        emissive: ink,
        emissiveIntensity: 1.15,
        roughness: 0.35,
        metalness: 0.3,
      }),
    ),
    doorFrame: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.52),
        emissive: mixHex("#000000", ink, 0.25),
        emissiveIntensity: 0.8,
        roughness: 0.42,
        metalness: 0.58,
      }),
    ),
    doorSill: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.35),
        emissive: mixHex("#000000", ink, 0.22),
        emissiveIntensity: 0.55,
        roughness: 0.52,
        metalness: 0.42,
      }),
    ),
    doorLeafClosed: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.55),
        emissive: mixHex("#000000", ink, 0.28),
        emissiveIntensity: 0.75,
        roughness: 0.46,
        metalness: 0.5,
      }),
    ),
    doorLeafLocked: shared(
      new MeshStandardMaterial({
        color: alert,
        emissive: alert,
        emissiveIntensity: 0.85,
        roughness: 0.44,
        metalness: 0.42,
      }),
    ),
    doorLeafOpen: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.38),
        roughness: 0.5,
        metalness: 0.5,
      }),
    ),
    steelDark: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.3),
        roughness: 0.45,
        metalness: 0.65,
      }),
    ),
    steelLight: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, bright, 0.62),
        emissive: mixHex("#000000", ink, 0.2),
        emissiveIntensity: 0.65,
        roughness: 0.36,
        metalness: 0.68,
      }),
    ),
    oliveMetal: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.48),
        emissive: mixHex("#000000", ink, 0.2),
        emissiveIntensity: 0.6,
        roughness: 0.52,
        metalness: 0.46,
      }),
    ),
    crateWood: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.42),
        roughness: 0.64,
        metalness: 0.28,
      }),
    ),
    copper: shared(
      new MeshStandardMaterial({
        color: mixHex(ink, bright, 0.45),
        emissive: ink,
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.65,
      }),
    ),
    concreteStep: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.5),
        emissive: mixHex("#000000", ink, 0.16),
        emissiveIntensity: 0.55,
        roughness: 0.6,
        metalness: 0.32,
      }),
    ),
    ledGreen: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: ink,
        emissiveIntensity: 2.1,
        roughness: 0.25,
      }),
    ),
    ledAmber: shared(
      new MeshStandardMaterial({
        color: "#ffd166",
        emissive: "#ffb53b",
        emissiveIntensity: 1.9,
        roughness: 0.25,
      }),
    ),
    ledRed: shared(
      new MeshStandardMaterial({
        color: alert,
        emissive: alert,
        emissiveIntensity: 2.3,
        roughness: 0.25,
      }),
    ),
    ledCyan: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: ink,
        emissiveIntensity: 2.0,
        roughness: 0.25,
      }),
    ),
    radGlow: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: ink,
        emissiveIntensity: 2.2,
        roughness: 0.25,
      }),
    ),
    xrayFloor: shared(
      new MeshStandardMaterial({
        color: ink,
        emissive: ink,
        emissiveIntensity: 0.32,
        roughness: 0.6,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
    ),
    xrayWall: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: ink,
        emissiveIntensity: 0.42,
        roughness: 0.55,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
      }),
    ),
    xrayAboveWall: shared(
      new MeshBasicMaterial({
        color: bright,
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
      }),
    ),
    shaftTruss: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: ink,
        emissiveIntensity: 0.95,
        roughness: 0.35,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    ),
    hoverTile: shared(
      new MeshBasicMaterial({
        color: bright,
        transparent: true,
        opacity: 0.42,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
    hoverTileBlocked: shared(
      new MeshBasicMaterial({
        color: alert,
        transparent: true,
        opacity: 0.36,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
    trajectory: shared(
      new MeshBasicMaterial({
        color: bright,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    ),
    selectRing: shared(
      new MeshBasicMaterial({
        color: bright,
        transparent: true,
        opacity: 0.92,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
    selectRingOuter: shared(
      new MeshBasicMaterial({
        color: bright,
        transparent: true,
        opacity: 0.36,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
    tokenBase: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.34),
        roughness: 0.42,
        metalness: 0.65,
      }),
    ),
    tokenPc: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: ink,
        emissiveIntensity: 0.78,
        roughness: 0.32,
        metalness: 0.45,
      }),
    ),
    tokenNpc: shared(
      new MeshStandardMaterial({
        color: mixHex(ink, "#ffd166", 0.5),
        emissive: ink,
        emissiveIntensity: 0.5,
        roughness: 0.38,
        metalness: 0.4,
      }),
    ),
    tokenThreat: shared(
      new MeshStandardMaterial({
        color: alert,
        emissive: alert,
        emissiveIntensity: 1.05,
        roughness: 0.32,
        metalness: 0.38,
      }),
    ),
    tokenObjective: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: bright,
        emissiveIntensity: 1.15,
        roughness: 0.25,
        metalness: 0.52,
      }),
    ),
    tokenVehicle: shared(
      new MeshStandardMaterial({
        color: mixHex(bg, ink, 0.65),
        emissive: ink,
        emissiveIntensity: 0.45,
        roughness: 0.44,
        metalness: 0.6,
      }),
    ),
    notePinCore: shared(
      new MeshStandardMaterial({
        color: bright,
        emissive: ink,
        emissiveIntensity: 1.75,
        roughness: 0.2,
        metalness: 0.32,
      }),
    ),
    notePinCoreHover: shared(
      new MeshStandardMaterial({
        color: "#ffffff",
        emissive: bright,
        emissiveIntensity: 2.4,
        roughness: 0.15,
        metalness: 0.2,
      }),
    ),
    notePinAlert: shared(
      new MeshStandardMaterial({
        color: alert,
        emissive: alert,
        emissiveIntensity: 1.85,
        roughness: 0.24,
        metalness: 0.28,
      }),
    ),
    notePinRing: shared(
      new MeshBasicMaterial({
        color: bright,
        transparent: true,
        opacity: 0.72,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
    notePinRingHover: shared(
      new MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.96,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
    notePinRingAlert: shared(
      new MeshBasicMaterial({
        color: alert,
        transparent: true,
        opacity: 0.85,
        side: DoubleSide,
        depthWrite: false,
      }),
    ),
    notePinHit: shared(
      new MeshBasicMaterial({
        color: ink,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      }),
    ),
    pingColor: ink,
  };
}

function disposeMaterialSet(mats) {
  if (!mats) return;
  for (const value of Object.values(mats)) {
    if (value && typeof value.dispose === "function") {
      value.dispose();
    }
  }
}

function buildStampMeshGroup(stamp, mats) {
  const group = new Group();
  group.position.set(stamp.x + 0.5, 0, stamp.y + 0.5);
  const rotRad = ((stamp.rotation || 0) * Math.PI) / 180;
  group.rotation.y = -rotRad;

  const addBox = (w, h, d, x, y, z, mat, cast = true) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  const addCyl = (rt, rb, h, segs, x, y, z, mat, cast = true) => {
    const mesh = new Mesh(new CylinderGeometry(rt, rb, h, segs), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  switch (stamp.kind) {
    case "elevator": {
      addBox(0.84, 0.06, 0.84, 0, 0.03, 0, mats.steelDark, false);
      for (const [px, pz] of [
        [-0.36, -0.36],
        [0.36, -0.36],
        [-0.36, 0.36],
        [0.36, 0.36],
      ]) {
        addBox(0.08, 1.18, 0.08, px, 0.59, pz, mats.steelLight, true);
      }
      addBox(0.8, 0.08, 0.08, 0, 1.16, -0.36, mats.steelDark, true);
      addBox(0.8, 0.08, 0.08, 0, 1.16, 0.36, mats.steelDark, true);
      addBox(0.08, 0.08, 0.8, -0.36, 1.16, 0, mats.steelDark, true);
      addBox(0.08, 0.08, 0.8, 0.36, 1.16, 0, mats.steelDark, true);
      addBox(0.24, 0.07, 0.08, 0, 1.22, 0.36, mats.ledCyan, false);
      break;
    }
    case "generator": {
      addBox(0.76, 0.1, 0.58, 0, 0.05, 0, mats.steelDark, true);
      addBox(0.68, 0.44, 0.46, -0.02, 0.32, 0, mats.oliveMetal, true);
      const coilA = addCyl(0.11, 0.11, 0.42, 12, -0.16, 0.62, 0, mats.copper, true);
      coilA.rotation.z = Math.PI * 0.5;
      addCyl(0.06, 0.06, 0.56, 10, 0.24, 0.68, -0.12, mats.steelDark, true);
      addBox(0.18, 0.14, 0.06, 0.16, 0.38, 0.24, mats.ledAmber, false);
      break;
    }
    case "radiation": {
      addCyl(0.36, 0.42, 0.12, 8, 0, 0.06, 0, mats.doorSill, true);
      addCyl(0.18, 0.22, 0.56, 12, 0, 0.38, 0, mats.steelDark, true);
      addCyl(0.13, 0.13, 0.32, 12, 0, 0.44, 0, mats.radGlow, false);
      for (let fin = 0; fin < 3; fin += 1) {
        const angle = (fin * Math.PI * 2) / 3;
        const finMesh = addBox(
          0.06,
          0.42,
          0.16,
          Math.sin(angle) * 0.22,
          0.34,
          Math.cos(angle) * 0.22,
          mats.steelLight,
          true,
        );
        finMesh.rotation.y = angle;
      }
      break;
    }
    case "rail": {
      for (const offset of [-0.36, -0.12, 0.12, 0.36]) {
        addBox(0.76, 0.04, 0.1, 0, 0.02, offset, mats.crateWood, false);
      }
      addBox(0.07, 0.07, 0.98, -0.24, 0.065, 0, mats.steelLight, false);
      addBox(0.07, 0.07, 0.98, 0.24, 0.065, 0, mats.steelLight, false);
      break;
    }
    case "vent": {
      addBox(0.72, 0.1, 0.72, 0, 0.05, 0, mats.steelDark, false);
      for (const slat of [-0.22, -0.07, 0.08, 0.23]) {
        const slatMesh = addBox(0.56, 0.03, 0.08, 0, 0.1, slat, mats.steelLight, false);
        slatMesh.rotation.x = 0.38;
      }
      break;
    }
    case "camera": {
      addCyl(0.05, 0.07, 0.92, 8, -0.24, 0.46, -0.24, mats.steelDark, true);
      const body = addBox(0.18, 0.14, 0.32, -0.12, 0.94, -0.12, mats.steelLight, true);
      body.rotation.y = Math.PI * 0.25;
      body.rotation.x = 0.22;
      const lens = addCyl(0.045, 0.045, 0.08, 10, 0.02, 0.9, 0.02, mats.ledCyan, false);
      lens.rotation.x = Math.PI * 0.5 + 0.22;
      lens.rotation.z = -Math.PI * 0.25;
      break;
    }
    case "crate": {
      addBox(0.46, 0.38, 0.46, -0.14, 0.19, -0.1, mats.crateWood, true);
      addBox(0.48, 0.06, 0.48, -0.14, 0.36, -0.1, mats.steelDark, true);
      const topCrate = addBox(0.36, 0.3, 0.34, 0.18, 0.15, 0.16, mats.oliveMetal, true);
      topCrate.rotation.y = 0.28;
      const upperCrate = addBox(0.28, 0.24, 0.28, -0.12, 0.5, -0.08, mats.oliveMetal, true);
      upperCrate.rotation.y = -0.18;
      break;
    }
    case "stairs": {
      const stepCount = 5;
      const maxStepHeight = SOLID_WALL_HEIGHT * 0.68;
      for (let idx = 0; idx < stepCount; idx += 1) {
        const stepH = ((idx + 1) / stepCount) * maxStepHeight;
        const stepD = 0.84 / stepCount;
        const stepZ = -0.42 + stepD * (idx + 0.5);
        addBox(0.76, stepH, stepD + 0.02, 0, stepH * 0.5, stepZ, mats.concreteStep, true);
      }
      const railLeft = addBox(0.05, 0.05, 0.96, -0.4, maxStepHeight * 0.68, 0, mats.steelLight, true);
      railLeft.rotation.x = -0.68;
      const railRight = addBox(0.05, 0.05, 0.96, 0.4, maxStepHeight * 0.68, 0, mats.steelLight, true);
      railRight.rotation.x = -0.68;
      break;
    }
    case "alarm": {
      addCyl(0.18, 0.24, 0.16, 10, 0, 0.08, 0, mats.steelDark, true);
      addCyl(0.06, 0.06, 0.68, 8, 0, 0.48, 0, mats.steelDark, true);
      const dome = new Mesh(new SphereGeometry(0.13, 12, 10), mats.ledRed);
      dome.position.set(0, 0.86, 0);
      group.add(dome);
      addCyl(0.15, 0.15, 0.04, 12, 0, 0.78, 0, mats.steelLight, true);
      break;
    }
    default:
      break;
  }

  return group;
}

function buildTokenMeshGroup(token, mats, isSelected, isHiddenGhost) {
  const group = new Group();
  const bodyMatBase =
    token.kind === "pc"
      ? mats.tokenPc
      : token.kind === "npc"
        ? mats.tokenNpc
        : token.kind === "threat"
          ? mats.tokenThreat
          : token.kind === "objective"
            ? mats.tokenObjective
            : mats.tokenVehicle;

  const bodyMat = isHiddenGhost
    ? (() => {
        const ghost = new MeshStandardMaterial({
          color: bodyMatBase.color,
          emissive: bodyMatBase.emissive,
          emissiveIntensity: bodyMatBase.emissiveIntensity,
          roughness: bodyMatBase.roughness,
          metalness: bodyMatBase.metalness,
          transparent: true,
          opacity: 0.48,
        });
        return ghost;
      })()
    : bodyMatBase;

  const hitMeshes = [];
  const registerPart = (mesh) => {
    mesh.castShadow = !isHiddenGhost;
    mesh.receiveShadow = true;
    mesh.userData.hitToken = token;
    group.add(mesh);
    hitMeshes.push(mesh);
    return mesh;
  };

  const baseDisc = new Mesh(new CylinderGeometry(0.35, 0.39, 0.08, 18), mats.tokenBase);
  baseDisc.position.set(0, 0.04, 0);
  registerPart(baseDisc);

  const rimRing = new Mesh(new CylinderGeometry(0.31, 0.33, 0.03, 18), bodyMat);
  rimRing.position.set(0, 0.095, 0);
  registerPart(rimRing);

  switch (token.kind) {
    case "pc": {
      const torso = new Mesh(new CylinderGeometry(0.15, 0.22, 0.46, 12), bodyMat);
      torso.position.set(0, 0.34, 0);
      registerPart(torso);
      const shoulder = new Mesh(new BoxGeometry(0.42, 0.12, 0.22), mats.steelLight);
      shoulder.position.set(0, 0.52, 0);
      registerPart(shoulder);
      const head = new Mesh(new SphereGeometry(0.155, 14, 12), bodyMat);
      head.position.set(0, 0.72, 0);
      registerPart(head);
      const visor = new Mesh(new BoxGeometry(0.18, 0.06, 0.12), mats.ledCyan);
      visor.position.set(0, 0.73, 0.11);
      registerPart(visor);
      break;
    }
    case "npc": {
      const coat = new Mesh(new CylinderGeometry(0.13, 0.23, 0.52, 10), bodyMat);
      coat.position.set(0, 0.37, 0);
      registerPart(coat);
      const head = new Mesh(new SphereGeometry(0.145, 12, 10), bodyMat);
      head.position.set(0, 0.74, 0);
      registerPart(head);
      break;
    }
    case "threat": {
      const spire = new Mesh(new CylinderGeometry(0.06, 0.26, 0.76, 6), bodyMat);
      spire.position.set(0, 0.49, 0);
      registerPart(spire);
      const core = new Mesh(new SphereGeometry(0.16, 12, 10), mats.ledRed);
      core.position.set(0, 0.56, 0);
      registerPart(core);
      const hornL = new Mesh(new BoxGeometry(0.08, 0.32, 0.12), mats.steelDark);
      hornL.position.set(-0.2, 0.66, 0);
      hornL.rotation.z = 0.34;
      registerPart(hornL);
      const hornR = new Mesh(new BoxGeometry(0.08, 0.32, 0.12), mats.steelDark);
      hornR.position.set(0.2, 0.66, 0);
      hornR.rotation.z = -0.34;
      registerPart(hornR);
      break;
    }
    case "objective": {
      const stand = new Mesh(new CylinderGeometry(0.1, 0.18, 0.22, 8), mats.steelLight);
      stand.position.set(0, 0.22, 0);
      registerPart(stand);
      const topCone = new Mesh(new CylinderGeometry(0.01, 0.22, 0.32, 4), bodyMat);
      topCone.position.set(0, 0.74, 0);
      registerPart(topCone);
      const botCone = new Mesh(new CylinderGeometry(0.22, 0.01, 0.3, 4), bodyMat);
      botCone.position.set(0, 0.44, 0);
      registerPart(botCone);
      break;
    }
    case "vehicle": {
      const hull = new Mesh(new BoxGeometry(0.56, 0.22, 0.72), bodyMat);
      hull.position.set(0, 0.24, 0);
      registerPart(hull);
      const turret = new Mesh(new CylinderGeometry(0.16, 0.2, 0.16, 8), mats.steelLight);
      turret.position.set(0, 0.42, -0.04);
      registerPart(turret);
      const barrel = new Mesh(new CylinderGeometry(0.035, 0.04, 0.36, 8), mats.steelDark);
      barrel.position.set(0, 0.44, 0.24);
      barrel.rotation.x = Math.PI * 0.5;
      registerPart(barrel);
      break;
    }
    default:
      break;
  }

  if (isSelected) {
    const innerHalo = new Mesh(new RingGeometry(0.41, 0.49, 28), mats.selectRing);
    innerHalo.rotation.x = -Math.PI * 0.5;
    innerHalo.position.set(0, 0.032, 0);
    group.add(innerHalo);

    const outerHalo = new Mesh(new RingGeometry(0.51, 0.61, 28), mats.selectRingOuter);
    outerHalo.rotation.x = -Math.PI * 0.5;
    outerHalo.position.set(0, 0.026, 0);
    group.add(outerHalo);
  }

  return { group, hitMeshes };
}

function buildNotePinEntry(pin, mats, isAlert, isSelected, isHovered) {
  const group = new Group();
  group.position.set(pin.x, 0, pin.y);
  const hitMeshes = [];

  const registerPart = (mesh, cast = true) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.userData.hitNotePin = pin;
    group.add(mesh);
    hitMeshes.push(mesh);
    return mesh;
  };

  const base = new Mesh(new CylinderGeometry(0.17, 0.22, 0.055, 14), mats.tokenBase);
  base.position.set(0, 0.028, 0);
  registerPart(base, true);

  const ringMat =
    isHovered || isSelected
      ? mats.notePinRingHover
      : isAlert
        ? mats.notePinRingAlert
        : mats.notePinRing;
  const ring = new Mesh(new RingGeometry(0.24, 0.34, 24), ringMat);
  ring.rotation.x = -Math.PI * 0.5;
  ring.position.set(0, 0.032, 0);
  ring.userData.hitNotePin = pin;
  group.add(ring);
  hitMeshes.push(ring);

  const stem = new Mesh(new CylinderGeometry(0.026, 0.034, 0.72, 8), mats.steelLight);
  stem.position.set(0, 0.41, 0);
  registerPart(stem, true);

  const coreMat =
    isHovered || isSelected
      ? mats.notePinCoreHover
      : isAlert
        ? mats.notePinAlert
        : mats.notePinCore;
  const crystal = new Mesh(new BoxGeometry(0.24, 0.24, 0.24), coreMat);
  crystal.position.set(0, 0.94, 0);
  crystal.rotation.set(Math.PI * 0.25, Math.PI * 0.25, Math.PI * 0.25);
  registerPart(crystal, true);

  // Generous invisible collider for effortless hover & click picking
  const collider = new Mesh(new CylinderGeometry(0.38, 0.38, 1.24, 10), mats.notePinHit);
  collider.position.set(0, 0.62, 0);
  collider.castShadow = false;
  collider.receiveShadow = false;
  collider.userData.hitNotePin = pin;
  group.add(collider);
  hitMeshes.push(collider);

  return {
    pin,
    group,
    crystal,
    ring,
    hitMeshes,
    isAlert,
    isSelected,
  };
}

function buildDoorEntry(door, mats, isHovered, isSelected, initialProgress) {
  const group = new Group();
  group.position.set(door.x + 0.5, 0, door.y + 0.5);
  group.rotation.y = door.orientation === "v" ? Math.PI * 0.5 : 0;

  const hitMeshes = [];
  const addPart = (mesh, cast = true) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.userData.hitDoor = door;
    group.add(mesh);
    hitMeshes.push(mesh);
    return mesh;
  };

  const sill = new Mesh(new BoxGeometry(0.94, 0.05, 0.34), mats.doorSill);
  sill.position.set(0, 0.025, 0);
  addPart(sill, false);

  const frameH = SOLID_WALL_HEIGHT + 0.04;
  const jambLeft = new Mesh(new BoxGeometry(0.14, frameH, 0.32), mats.doorFrame);
  jambLeft.position.set(-0.43, frameH * 0.5, 0);
  addPart(jambLeft, true);

  const jambRight = new Mesh(new BoxGeometry(0.14, frameH, 0.32), mats.doorFrame);
  jambRight.position.set(0.43, frameH * 0.5, 0);
  addPart(jambRight, true);

  const lintel = new Mesh(new BoxGeometry(1.0, 0.16, 0.36), mats.doorFrame);
  lintel.position.set(0, frameH - 0.06, 0);
  addPart(lintel, true);

  const statusMat =
    door.state === "locked"
      ? mats.ledRed
      : door.state === "open"
        ? mats.ledGreen
        : isHovered || isSelected
          ? mats.ledCyan
          : mats.ledAmber;
  const ledBar = new Mesh(new BoxGeometry(0.46, 0.055, 0.4), statusMat);
  ledBar.position.set(0, frameH + 0.03, 0);
  addPart(ledBar, false);

  const leafMat =
    door.state === "locked"
      ? mats.doorLeafLocked
      : door.state === "open"
        ? mats.doorLeafOpen
        : mats.doorLeafClosed;
  const leafHeight = SOLID_WALL_HEIGHT - 0.18;
  const leafGroup = new Group();
  const leafSlab = new Mesh(new BoxGeometry(0.74, leafHeight, 0.16), leafMat);
  leafSlab.castShadow = true;
  leafSlab.receiveShadow = true;
  leafSlab.userData.hitDoor = door;
  leafGroup.add(leafSlab);
  hitMeshes.push(leafSlab);

  const brace = new Mesh(new BoxGeometry(0.56, 0.14, 0.21), mats.steelDark);
  brace.castShadow = true;
  brace.userData.hitDoor = door;
  leafGroup.add(brace);
  hitMeshes.push(brace);

  group.add(leafGroup);

  const applyProgress = (progress) => {
    const clamped = Math.max(0, Math.min(1, progress));
    const scaleY = Math.max(0.06, 1 - clamped * 0.92);
    leafGroup.scale.set(1, scaleY, 1);
    leafGroup.position.set(0, 0.05 + leafHeight * scaleY * 0.5, 0);
    leafGroup.visible = clamped < 0.96;
  };
  applyProgress(initialProgress);

  return {
    door,
    group,
    leafGroup,
    ledBar,
    isSelected,
    hitMeshes,
    targetOpen: door.state === "open" ? 1 : 0,
    currentOpen: initialProgress,
    applyProgress,
  };
}

function buildFloorGeometryGroup(layout, mats, floorRole, baseY) {
  const group = new Group();
  group.position.set(0, baseY, 0);

  if (floorRole === "above") {
    // Upper ghost floor: omit solid floor slab completely and draw only ultra-faint wall base silhouette
    const wallGeos = [];
    const outlineH = 0.24;
    for (const rect of layout.wallsBright) {
      wallGeos.push(
        createTiledBox(
          rect.w,
          outlineH,
          rect.h,
          rect.x + rect.w * 0.5,
          outlineH * 0.5,
          rect.y + rect.h * 0.5,
          1,
        ),
      );
    }
    const mergedWall = mergeAndDispose(wallGeos);
    if (mergedWall) {
      const wallMesh = new Mesh(mergedWall, mats.xrayAboveWall);
      group.add(wallMesh);
    }
    return group;
  }

  if (floorRole === "below") {
    const floorGeos = [];
    for (const rect of layout.walkableBright) {
      floorGeos.push(
        createTiledBox(
          rect.w,
          SOLID_FLOOR_THICKNESS * 0.75,
          rect.h,
          rect.x + rect.w * 0.5,
          -SOLID_FLOOR_THICKNESS * 0.38,
          rect.y + rect.h * 0.5,
          1,
        ),
      );
    }
    const mergedFloor = mergeAndDispose(floorGeos);
    if (mergedFloor) {
      const floorMesh = new Mesh(mergedFloor, mats.xrayFloor);
      group.add(floorMesh);
    }

    const wallGeos = [];
    for (const rect of layout.wallsBright) {
      wallGeos.push(
        createTiledBox(
          rect.w,
          SOLID_WALL_HEIGHT * 0.68,
          rect.h,
          rect.x + rect.w * 0.5,
          SOLID_WALL_HEIGHT * 0.34,
          rect.y + rect.h * 0.5,
          1,
        ),
      );
    }
    const mergedWall = mergeAndDispose(wallGeos);
    if (mergedWall) {
      const wallMesh = new Mesh(mergedWall, mats.xrayWall);
      group.add(wallMesh);
    }
    return group;
  }

  // Active floor opaque PBR architecture
  const brightFloorGeos = layout.walkableBright.map((rect) =>
    createTiledBox(
      rect.w,
      SOLID_FLOOR_THICKNESS,
      rect.h,
      rect.x + rect.w * 0.5,
      -SOLID_FLOOR_THICKNESS * 0.5,
      rect.y + rect.h * 0.5,
      1,
    ),
  );
  const brightFloorMerged = mergeAndDispose(brightFloorGeos);
  if (brightFloorMerged) {
    const mesh = new Mesh(brightFloorMerged, mats.floorBright);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  if (layout.walkableDim.length > 0) {
    const dimFloorGeos = layout.walkableDim.map((rect) =>
      createTiledBox(
        rect.w,
        SOLID_FLOOR_THICKNESS * 0.92,
        rect.h,
        rect.x + rect.w * 0.5,
        -SOLID_FLOOR_THICKNESS * 0.54,
        rect.y + rect.h * 0.5,
        1,
      ),
    );
    const dimFloorMerged = mergeAndDispose(dimFloorGeos);
    if (dimFloorMerged) {
      const mesh = new Mesh(dimFloorMerged, mats.floorDim);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  // Architectural foundation plinth under revealed/visible bounding area
  const allFloorRects = [...layout.walkableBright, ...layout.walkableDim, ...layout.wallsBright, ...layout.wallsDim];
  if (allFloorRects.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const rect of allFloorRects) {
      minX = Math.min(minX, rect.x);
      maxX = Math.max(maxX, rect.x + rect.w);
      minY = Math.min(minY, rect.y);
      maxY = Math.max(maxY, rect.y + rect.h);
    }
    const pad = 0.35;
    const plinthW = maxX - minX + pad * 2;
    const plinthD = maxY - minY + pad * 2;
    const plinth = new Mesh(
      new BoxGeometry(plinthW, 0.16, plinthD),
      mats.foundation,
    );
    plinth.position.set(
      (minX + maxX) * 0.5,
      -SOLID_FLOOR_THICKNESS - 0.085,
      (minY + maxY) * 0.5,
    );
    plinth.receiveShadow = true;
    group.add(plinth);
  }

  // 3-part half-height cutaway walls: steel baseboard + cast concrete core + coping cap
  if (layout.wallsBright.length > 0) {
    const baseH = 0.16;
    const capH = 0.11;
    const coreH = SOLID_WALL_HEIGHT - baseH - capH;

    const baseGeos = [];
    const coreGeos = [];
    const capGeos = [];
    for (const rect of layout.wallsBright) {
      const cx = rect.x + rect.w * 0.5;
      const cz = rect.y + rect.h * 0.5;
      baseGeos.push(
        createTiledBox(rect.w + 0.03, baseH, rect.h + 0.03, cx, baseH * 0.5, cz, 1),
      );
      coreGeos.push(
        createTiledBox(rect.w, coreH, rect.h, cx, baseH + coreH * 0.5, cz, 1),
      );
      capGeos.push(
        createTiledBox(
          rect.w + 0.02,
          capH,
          rect.h + 0.02,
          cx,
          SOLID_WALL_HEIGHT - capH * 0.5,
          cz,
          1,
        ),
      );
    }

    const baseMerged = mergeAndDispose(baseGeos);
    if (baseMerged) {
      const mesh = new Mesh(baseMerged, mats.wallBase);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const coreMerged = mergeAndDispose(coreGeos);
    if (coreMerged) {
      const mesh = new Mesh(coreMerged, mats.wallCore);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const capMerged = mergeAndDispose(capGeos);
    if (capMerged) {
      const mesh = new Mesh(capMerged, mats.wallCap);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  if (layout.wallsDim.length > 0) {
    const dimWallH = SOLID_WALL_HEIGHT * 0.78;
    const dimWallGeos = layout.wallsDim.map((rect) =>
      createTiledBox(
        rect.w,
        dimWallH,
        rect.h,
        rect.x + rect.w * 0.5,
        dimWallH * 0.5,
        rect.y + rect.h * 0.5,
        1,
      ),
    );
    const dimWallMerged = mergeAndDispose(dimWallGeos);
    if (dimWallMerged) {
      const mesh = new Mesh(dimWallMerged, mats.wallDim);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  if (layout.fogEdges.length > 0) {
    const edgeGeos = [];
    for (const edge of layout.fogEdges) {
      const dx = edge.x2 - edge.x1;
      const dz = edge.z2 - edge.z1;
      const length = Math.hypot(dx, dz);
      if (length < 0.05) continue;
      const isHorizontal = Math.abs(dx) >= Math.abs(dz);
      edgeGeos.push(
        createTiledBox(
          isHorizontal ? length : 0.07,
          0.08,
          isHorizontal ? 0.07 : length,
          (edge.x1 + edge.x2) * 0.5,
          0.04,
          (edge.z1 + edge.z2) * 0.5,
          1,
        ),
      );
    }
    const edgeMerged = mergeAndDispose(edgeGeos);
    if (edgeMerged) {
      group.add(new Mesh(edgeMerged, mats.fogEdge));
    }
  }

  return group;
}

function buildShaftTrussesGroup(links, mats) {
  const group = new Group();
  if (!links.length) return group;
  const trussGeos = [];
  for (const link of links) {
    const height = Math.max(0.2, link.upperY - link.lowerY);
    const midY = (link.upperY + link.lowerY) * 0.5;
    const radius = link.kind === "elevator" ? 0.34 : 0.28;
    for (const [ox, oz] of [
      [-radius, -radius],
      [radius, -radius],
      [-radius, radius],
      [radius, radius],
    ]) {
      trussGeos.push(
        createTiledBox(0.055, height, 0.055, link.x + ox, midY, link.z + oz, 1),
      );
    }
  }
  const merged = mergeAndDispose(trussGeos);
  if (merged) {
    group.add(new Mesh(merged, mats.shaftTruss));
  }
  return group;
}

export async function createSolid3DController(canvas) {
  const renderer = await Renderer.create(canvas, { antialias: true });
  const scene = new Scene();
  scene.background = new Color("#14191e");

  const camera = new PerspectiveCamera(38, 1, 0.25, 260);
  const raycaster = new Raycaster();

  const beautyTarget = new RenderTarget(
    Math.max(1, canvas.width || 800),
    Math.max(1, canvas.height || 600),
    {
      colors: [{ format: `rgba16float` }],
      depth: `depth24plus`,
      samples: 4,
      label: `solid3d-beauty`,
      copyable: false,
    },
  );

  const ambientLight = new AmbientLight("#bfd0e0", 0.62);
  scene.add(ambientLight);

  const keyLight = new DirectionalLight("#fff1d8", 2.55);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.025;
  keyLight.shadow.radius = 2.0;
  keyLight.shadow.intensity = 0.85;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const rimLight = new DirectionalLight("#6d92ba", 0.88);
  scene.add(rimLight);
  scene.add(rimLight.target);

  const localLights = [];
  for (let idx = 0; idx < MAX_LOCAL_LIGHTS; idx += 1) {
    const light = new PointLight("#ffaa44", 0, 7, 2);
    light.visible = false;
    scene.add(light);
    localLights.push(light);
  }

  const worldRoot = new Group();
  scene.add(worldRoot);

  const dynamicOverlayRoot = new Group();
  scene.add(dynamicOverlayRoot);

  const pingRoot = new Group();
  scene.add(pingRoot);

  const textures = {
    indFloor: createIndustrialFloorTexture(),
    indWall: createIndustrialWallTexture(),
    hazard: createHazardStripeTexture(),
    termFloor: null,
    termWall: null,
    termKey: "",
  };

  let activeMats = null;
  let activeMatKey = "";
  let qualityMode = "high";
  let currentPitch = 0.78;
  let viewWidth = Math.max(1, canvas.clientWidth || 800);
  let viewHeight = Math.max(1, canvas.clientHeight || 600);
  let viewDpr = 1;

  let activeLayout = null;
  let activeFloorId = "";
  let stackedFloorsMeta = [];
  let tokenOverlayEntries = [];
  let tokenHitMeshes = [];
  let notePinHitMeshes = [];
  let notePinEntries = new Map();
  let doorHitMeshes = [];
  let doorEntries = new Map();
  let doorProgressCache = new Map();
  let currentHoverState = {
    hoveredDoorId: null,
    hoveredNotePinId: null,
    hoveredCell: null,
    selectedTokenId: null,
    fogEnforced: false,
    dragPreviews: {},
  };
  let lastStyleMode = "industrial";
  let lastPalette = null;
  let currentPings = [];
  let lastFrameMs = 0;
  let disposed = false;

  function resolveEffectiveSamples(pixelW, pixelH) {
    if (qualityMode === "balanced") return 1;
    if (pixelW * pixelH > 3_200_000) return 1;
    return 4;
  }

  function applyUpperGhostFade() {
    if (!activeMats?.xrayAboveWall) return;
    // Fade upper ghost outline even further as camera looks more steeply downward
    const topFade = Math.max(0, Math.min(1, (currentPitch - 0.55) / 0.85));
    const baseOpacity = lastStyleMode === "terminal" ? 0.08 : 0.07;
    activeMats.xrayAboveWall.opacity = Math.max(0.02, baseOpacity * (1 - topFade * 0.65));
  }

  function applyDoorLedMaterials(hoveredDoorId) {
    if (!activeMats) return;
    for (const [doorId, entry] of doorEntries.entries()) {
      const door = entry.door;
      const isHovered = hoveredDoorId === doorId;
      const nextMat =
        door.state === "locked"
          ? activeMats.ledRed
          : door.state === "open"
            ? activeMats.ledGreen
            : isHovered || entry.isSelected
              ? activeMats.ledCyan
              : activeMats.ledAmber;
      if (entry.ledBar && entry.ledBar.material !== nextMat) {
        entry.ledBar.material = nextMat;
      }
    }
  }

  function applyNotePinMaterials(hoveredNotePinId) {
    if (!activeMats) return;
    for (const [pinId, entry] of notePinEntries.entries()) {
      const active = hoveredNotePinId === pinId || entry.isSelected;
      const nextCore = active
        ? activeMats.notePinCoreHover
        : entry.isAlert
          ? activeMats.notePinAlert
          : activeMats.notePinCore;
      const nextRing = active
        ? activeMats.notePinRingHover
        : entry.isAlert
          ? activeMats.notePinRingAlert
          : activeMats.notePinRing;
      if (entry.crystal && entry.crystal.material !== nextCore) {
        entry.crystal.material = nextCore;
      }
      if (entry.ring && entry.ring.material !== nextRing) {
        entry.ring.material = nextRing;
      }
    }
  }

  function ensureMaterials(styleMode, palette) {
    const mode = palette?.mode || "green";
    const ink = palette?.ink || "#3dff7f";
    const dim = palette?.dim || "#27a457";
    const bg = palette?.bg || "#030a05";
    const panel = palette?.panel || "#06150b";
    const bright = palette?.bright || "#d4ffe2";
    const alert = palette?.alert || "#ff5a45";
    const nextKey = `${styleMode}|${mode}|${ink}|${dim}|${bg}|${panel}|${bright}|${alert}`;
    if (activeMatKey === nextKey && activeMats) return activeMats;

    const termKey = `${ink}|${bg}`;
    if (styleMode === "terminal" && textures.termKey !== termKey) {
      textures.termFloor?.dispose();
      textures.termWall?.dispose();
      textures.termFloor = createTerminalFloorTexture(ink, bg);
      textures.termWall = createTerminalWallTexture(ink, bg);
      textures.termKey = termKey;
    }

    disposeMaterialSet(activeMats);
    activeMats = createMaterialSet(styleMode, palette, textures);
    activeMatKey = nextKey;

    scene.background.set(activeMats.bgHex);
    ambientLight.color.set(activeMats.ambientColor);
    ambientLight.intensity = activeMats.ambientIntensity;
    keyLight.color.set(activeMats.keyColor);
    keyLight.intensity = activeMats.keyIntensity;
    rimLight.color.set(activeMats.rimColor);
    rimLight.intensity = activeMats.rimIntensity;

    return activeMats;
  }

  function fitLightsToFloor(layout, styleMode, palette) {
    const cx = layout.gridW * 0.5;
    const cz = layout.gridH * 0.5;
    const span = Math.max(layout.gridW, layout.gridH, 12);

    keyLight.position.set(cx + span * 0.55, span * 0.92, cz + span * 0.42);
    keyLight.target.position.set(cx, 0, cz);
    keyLight.target.updateMatrixWorld();

    const halfShadow = span * 0.72 + 2;
    const shadowCam = keyLight.shadow.camera;
    shadowCam.left = -halfShadow;
    shadowCam.right = halfShadow;
    shadowCam.top = halfShadow;
    shadowCam.bottom = -halfShadow;
    shadowCam.near = 1;
    shadowCam.far = span * 3.2 + 12;
    shadowCam.updateProjectionMatrix();

    rimLight.position.set(cx - span * 0.68, span * 0.52, cz - span * 0.56);
    rimLight.target.position.set(cx, 0, cz);
    rimLight.target.updateMatrixWorld();

    const lightCandidates = [];
    for (const stamp of layout.stamps) {
      if (stamp.kind === "alarm") {
        lightCandidates.push({
          priority: 1,
          x: stamp.x + 0.5,
          y: 1.05,
          z: stamp.y + 0.5,
          color: styleMode === "terminal" ? palette?.alert || "#ff5a45" : "#ff4b3a",
          intensity: 2.8,
          distance: 7.5,
        });
      } else if (stamp.kind === "radiation") {
        lightCandidates.push({
          priority: 2,
          x: stamp.x + 0.5,
          y: 0.9,
          z: stamp.y + 0.5,
          color:
            styleMode === "terminal"
              ? palette?.ink || "#3dff7f"
              : mixHex("#9cf038", palette?.ink || "#3dff7f", 0.35),
          intensity: 2.3,
          distance: 6.5,
        });
      } else if (stamp.kind === "generator") {
        lightCandidates.push({
          priority: 3,
          x: stamp.x + 0.5,
          y: 1.1,
          z: stamp.y + 0.5,
          color:
            styleMode === "terminal"
              ? palette?.bright || "#d4ffe2"
              : mixHex("#ffad44", palette?.bright || "#d4ffe2", 0.3),
          intensity: 2.4,
          distance: 7.5,
        });
      } else if (stamp.kind === "elevator") {
        lightCandidates.push({
          priority: 4,
          x: stamp.x + 0.5,
          y: 1.28,
          z: stamp.y + 0.5,
          color:
            styleMode === "terminal"
              ? palette?.ink || "#3dff7f"
              : mixHex("#64d2ff", palette?.ink || "#3dff7f", 0.35),
          intensity: 1.85,
          distance: 6.0,
        });
      }
    }
    lightCandidates.sort((a, b) => a.priority - b.priority);

    for (let idx = 0; idx < MAX_LOCAL_LIGHTS; idx += 1) {
      const light = localLights[idx];
      const spec = lightCandidates[idx];
      if (spec && qualityMode === "high") {
        light.visible = true;
        light.color.set(spec.color);
        light.intensity = spec.intensity;
        light.distance = spec.distance;
        light.position.set(spec.x, spec.y, spec.z);
      } else {
        light.visible = false;
        light.intensity = 0;
      }
    }
  }

  function rebuildHoverAndTrajectory(input, mats, layout) {
    disposeObjectTree(dynamicOverlayRoot);
    if (!input?.hoveredCell || !mats || !layout) return;

    const { x, y } = input.hoveredCell;
    if (x < 0 || x >= layout.gridW || y < 0 || y >= layout.gridH) return;
    const kind = layout.cellKind[y * layout.gridW + x];
    const walkable = kind === 1 || (!input.fogEnforced && kind === 2);

    const padMat = walkable ? mats.hoverTile : mats.hoverTileBlocked;
    const pad = new Mesh(new BoxGeometry(0.92, 0.028, 0.92), padMat);
    pad.position.set(x + 0.5, 0.018, y + 0.5);
    dynamicOverlayRoot.add(pad);

    if (input.selectedTokenId && walkable) {
      const selToken = layout.tokens.find((tok) => tok.id === input.selectedTokenId);
      if (selToken) {
        const preview = input.dragPreviews?.[selToken.id];
        const startX = preview ? preview.x : selToken.x;
        const startZ = preview ? preview.y : selToken.y;
        const endX = x + 0.5;
        const endZ = y + 0.5;
        const dx = endX - startX;
        const dz = endZ - startZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.2) {
          const beam = new Mesh(new BoxGeometry(0.08, 0.04, dist), mats.trajectory);
          beam.position.set((startX + endX) * 0.5, 0.14, (startZ + endZ) * 0.5);
          beam.rotation.y = Math.atan2(dx, dz);
          dynamicOverlayRoot.add(beam);
        }
      }
    }
  }

  function syncScene(input) {
    if (disposed) return;
    lastStyleMode = input.styleMode;
    lastPalette = input.palette;
    const mats = ensureMaterials(input.styleMode, input.palette);
    applyUpperGhostFade();

    // Preserve existing door animation progress before rebuilding scene meshes
    for (const [doorId, entry] of doorEntries.entries()) {
      doorProgressCache.set(doorId, entry.currentOpen);
    }

    disposeObjectTree(worldRoot);
    tokenHitMeshes = [];
    notePinHitMeshes = [];
    notePinEntries = new Map();
    doorHitMeshes = [];
    doorEntries = new Map();
    stackedFloorsMeta = [];
    tokenOverlayEntries = [];
    const alertPinSet = new Set(input.alertNotePinIds || []);

    const stackMode = input.stackMode || "below";
    const hasStack = stackMode !== "off" && input.stackFloors.length > 1;
    const allFloors = hasStack ? input.stackFloors : [input.activeFloor];
    const activeIdx = Math.max(
      0,
      allFloors.findIndex((f) => f.header.id === input.activeFloor.header.id),
    );

    const layoutsWithY = [];
    for (let idx = 0; idx < allFloors.length; idx += 1) {
      const snap = allFloors[idx];
      const isActive = snap.header.id === input.activeFloor.header.id;
      const baseY = (activeIdx - idx) * SOLID_FLOOR_SPACING;
      const isAbove = idx < activeIdx;
      const floorRole = isActive ? "active" : isAbove ? "above" : "below";
      const layout = buildSolidFloorLayout(snap, input.fogEnforced);

      // Always expose floor tab labels when stack mode is active so user can jump back to upper floors
      stackedFloorsMeta.push({
        floorId: layout.floorId,
        code: layout.code,
        title: layout.title,
        gridW: layout.gridW,
        gridH: layout.gridH,
        baseY,
        isActive,
      });

      if (stackMode === "below" && isAbove) {
        continue;
      }

      layoutsWithY.push({ layout, baseY, isActive });
      const floorGroup = buildFloorGeometryGroup(layout, mats, floorRole, baseY);
      worldRoot.add(floorGroup);

      if (isActive) {
        activeLayout = layout;
        activeFloorId = layout.floorId;

        for (const stamp of layout.stamps) {
          floorGroup.add(buildStampMeshGroup(stamp, mats));
        }

        for (const door of layout.doors) {
          const isHovered = currentHoverState.hoveredDoorId === door.id;
          const isSelected =
            input.selection?.kind === "door" && input.selection.id === door.id;
          const fallbackProgress = door.state === "open" ? 1 : 0;
          const initialProgress = doorProgressCache.has(door.id)
            ? doorProgressCache.get(door.id)
            : fallbackProgress;
          const entry = buildDoorEntry(
            door,
            mats,
            isHovered,
            isSelected,
            initialProgress,
          );
          floorGroup.add(entry.group);
          doorEntries.set(door.id, entry);
          doorHitMeshes.push(...entry.hitMeshes);
        }

        for (const token of layout.tokens) {
          const preview = input.dragPreviews?.[token.id];
          const tx = preview ? preview.x : token.x;
          const tz = preview ? preview.y : token.y;
          const isSelected = input.selectedTokenId === token.id;
          const isHiddenGhost = Boolean(token.isHidden && !input.fogEnforced);
          const built = buildTokenMeshGroup(token, mats, isSelected, isHiddenGhost);
          built.group.position.set(tx, 0, tz);
          floorGroup.add(built.group);
          tokenHitMeshes.push(...built.hitMeshes);
          const tokenColor =
            input.styleMode === "terminal"
              ? token.kind === "threat"
                ? input.palette?.alert || "#ff5a45"
                : input.palette?.bright || "#d4ffe2"
              : token.kind === "pc"
                ? "#59c7f5"
                : token.kind === "npc"
                  ? "#e6b95c"
                  : token.kind === "threat"
                    ? input.palette?.alert || "#ff5c4d"
                    : token.kind === "objective"
                      ? input.palette?.ink || "#3dff7f"
                      : "#9fb596";
          tokenOverlayEntries.push({
            token,
            x: tx,
            z: tz,
            active: isSelected,
            color: tokenColor,
          });
        }

        for (const pin of layout.notePins) {
          const isSelected =
            input.selection?.kind === "label" && input.selection.id === pin.id;
          const isHovered = currentHoverState.hoveredNotePinId === pin.id;
          const isAlert = alertPinSet.has(pin.id);
          const entry = buildNotePinEntry(pin, mats, isAlert, isSelected, isHovered);
          floorGroup.add(entry.group);
          notePinEntries.set(pin.id, entry);
          notePinHitMeshes.push(...entry.hitMeshes);
        }

        fitLightsToFloor(layout, input.styleMode, input.palette);
        currentHoverState = {
          ...currentHoverState,
          selectedTokenId: input.selectedTokenId,
          fogEnforced: input.fogEnforced,
          dragPreviews: input.dragPreviews,
        };
        rebuildHoverAndTrajectory(currentHoverState, mats, layout);
      }
    }

    if (layoutsWithY.length > 1) {
      const links = computeVerticalShaftLinks(layoutsWithY);
      worldRoot.add(buildShaftTrussesGroup(links, mats));
    }

    currentPings = (input.pings || []).filter(
      (ping) => ping.floorId === input.activeFloor.header.id,
    );
  }

  function setHoverState(hover) {
    if (disposed) return;
    const prevDoorId = currentHoverState.hoveredDoorId;
    const prevPinId = currentHoverState.hoveredNotePinId;
    currentHoverState = hover;
    if (prevDoorId !== hover.hoveredDoorId) {
      applyDoorLedMaterials(hover.hoveredDoorId);
    }
    if (prevPinId !== hover.hoveredNotePinId) {
      applyNotePinMaterials(hover.hoveredNotePinId ?? null);
    }
    if (activeMats && activeLayout) {
      rebuildHoverAndTrajectory(hover, activeMats, activeLayout);
    }
  }

  function setQuality(mode) {
    if (disposed) return;
    const next = mode === "balanced" ? "balanced" : "high";
    if (qualityMode === next) return;
    qualityMode = next;
    const shadowSize = next === "balanced" ? 1024 : 2048;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.radius = next === "balanced" ? 1.0 : 2.0;
    keyLight.shadow.needsUpdate = true;
    resize(viewWidth, viewHeight, viewDpr);
    if (activeLayout) {
      fitLightsToFloor(activeLayout, lastStyleMode, lastPalette);
    }
  }

  function setCamera(cam) {
    if (disposed) return;
    currentPitch = cam.pitch;
    applyUpperGhostFade();
    const cosP = Math.cos(cam.pitch);
    const sinP = Math.sin(cam.pitch);
    const sinY = Math.sin(cam.yaw);
    const cosY = Math.cos(cam.yaw);

    camera.position.set(
      cam.targetX + cam.distance * cosP * sinY,
      cam.targetY + cam.distance * sinP,
      cam.targetZ + cam.distance * cosP * cosY,
    );
    camera.lookAt(cam.targetX, cam.targetY, cam.targetZ);
    camera.updateMatrixWorld();
  }

  function resize(width, height, dpr) {
    if (disposed) return;
    viewWidth = Math.max(1, width);
    viewHeight = Math.max(1, height);
    viewDpr = Math.max(1, dpr || 1);
    const effectiveDpr =
      qualityMode === "balanced" ? 1 : Math.min(viewDpr, 1.75);
    const pixelW = Math.max(1, Math.round(viewWidth * effectiveDpr));
    const pixelH = Math.max(1, Math.round(viewHeight * effectiveDpr));
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    renderer.setSize(pixelW, pixelH);
    beautyTarget.setSize(pixelW, pixelH);
    beautyTarget.setSamples(resolveEffectiveSamples(pixelW, pixelH));
    camera.aspect = viewWidth / viewHeight;
    camera.updateProjectionMatrix();
  }

  function updatePings(nowMs) {
    disposeObjectTree(pingRoot);
    if (!currentPings.length || !activeMats) return false;
    let hasLivePing = false;
    for (const ping of currentPings) {
      const age = nowMs - ping.createdAt;
      if (age < 0 || age > PING_DURATION_MS) continue;
      hasLivePing = true;
      const progress = age / PING_DURATION_MS;
      const fade = Math.max(0, 1 - progress);
      const radius = 0.25 + progress * 2.4;
      const ringMat = new MeshBasicMaterial({
        color: activeMats.pingColor,
        transparent: true,
        opacity: fade * 0.85,
        side: DoubleSide,
        depthWrite: false,
      });
      const ring = new Mesh(
        new RingGeometry(Math.max(0.05, radius - 0.12), radius, 28),
        ringMat,
      );
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.set(ping.x, 0.06, ping.y);
      pingRoot.add(ring);

      const pillarMat = new MeshBasicMaterial({
        color: activeMats.pingColor,
        transparent: true,
        opacity: fade * 0.55,
        depthWrite: false,
      });
      const pillar = new Mesh(new CylinderGeometry(0.035, 0.035, 2.2, 8), pillarMat);
      pillar.position.set(ping.x, 1.1, ping.y);
      pingRoot.add(pillar);
    }
    return hasLivePing;
  }

  function render(nowMs) {
    if (disposed) return false;
    const dtSec =
      lastFrameMs > 0 ? Math.min(0.08, Math.max(0.004, (nowMs - lastFrameMs) / 1000)) : 0.016;
    lastFrameMs = nowMs;

    let needsNextFrame = false;

    for (const entry of doorEntries.values()) {
      const diff = entry.targetOpen - entry.currentOpen;
      if (Math.abs(diff) > 0.004) {
        const step = 1 - Math.exp(-10.5 * dtSec);
        entry.currentOpen += diff * step;
        entry.applyProgress(entry.currentOpen);
        doorProgressCache.set(entry.door.id, entry.currentOpen);
        needsNextFrame = true;
      } else if (entry.currentOpen !== entry.targetOpen) {
        entry.currentOpen = entry.targetOpen;
        entry.applyProgress(entry.currentOpen);
        doorProgressCache.set(entry.door.id, entry.currentOpen);
      }
    }

    if (updatePings(nowMs)) {
      needsNextFrame = true;
    }

    renderer.beginFrame();
    renderer.render(scene, camera, beautyTarget, BEAUTY_PASS);
    renderer.fullscreen(null, {
      id: `solid3d-tonemap`,
      fragment: TONEMAP_FRAGMENT,
      bindings: [beautyTarget.texture, LINEAR_SAMPLER],
    });
    renderer.endFrame();

    return needsNextFrame;
  }

  const ndcVec = new Vector2();
  const planeHitVec = new Vector3();

  function hitTest(sx, sy) {
    if (disposed || !activeLayout) return null;
    ndcVec.set((sx / viewWidth) * 2 - 1, -(sy / viewHeight) * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndcVec, camera);

    if (tokenHitMeshes.length > 0) {
      const tokenHits = raycaster.intersectObjects(tokenHitMeshes, false);
      if (tokenHits.length > 0 && tokenHits[0].object?.userData?.hitToken) {
        return {
          kind: "token",
          token: tokenHits[0].object.userData.hitToken,
          floorId: activeFloorId,
        };
      }
    }

    if (notePinHitMeshes.length > 0) {
      const pinHits = raycaster.intersectObjects(notePinHitMeshes, false);
      if (pinHits.length > 0 && pinHits[0].object?.userData?.hitNotePin) {
        return {
          kind: "note_pin",
          label: pinHits[0].object.userData.hitNotePin,
          floorId: activeFloorId,
        };
      }
    }

    if (doorHitMeshes.length > 0) {
      const doorHits = raycaster.intersectObjects(doorHitMeshes, false);
      if (doorHits.length > 0 && doorHits[0].object?.userData?.hitDoor) {
        return {
          kind: "door",
          door: doorHits[0].object.userData.hitDoor,
          floorId: activeFloorId,
        };
      }
    }

    const hit = raycaster.ray.intersectPlane(FLOOR_PLANE, planeHitVec);
    if (!hit) return null;
    const gx = Math.floor(planeHitVec.x);
    const gy = Math.floor(planeHitVec.z);
    if (
      gx < 0 ||
      gx >= activeLayout.gridW ||
      gy < 0 ||
      gy >= activeLayout.gridH
    ) {
      return null;
    }
    const cellKind = activeLayout.cellKind[gy * activeLayout.gridW + gx];
    const walkable = cellKind === 1 || cellKind === 2;
    const revealed = cellKind === 1 || cellKind === 3;
    return {
      kind: "cell",
      x: gx,
      y: gy,
      walkable,
      revealed,
    };
  }

  const projVec = new Vector3();
  function projectWorld(wx, wy, wz) {
    projVec.set(wx, wy, wz).project(camera);
    if (projVec.z < 0 || projVec.z > 1) return null;
    const sx = (projVec.x * 0.5 + 0.5) * viewWidth;
    const sy = (-projVec.y * 0.5 + 0.5) * viewHeight;
    if (sx < -80 || sx > viewWidth + 80 || sy < -60 || sy > viewHeight + 60) {
      return null;
    }
    return { sx, sy };
  }

  function getOverlayItems() {
    if (disposed || !activeLayout) return [];
    camera.updateMatrixWorld();
    const items = [];

    for (const label of activeLayout.labels) {
      const pos = projectWorld(label.x + 0.5, 0.25, label.y + 0.5);
      if (!pos) continue;
      items.push({
        kind: "label",
        id: label.id,
        text: label.text,
        sx: pos.sx,
        sy: pos.sy,
        size: label.size,
      });
    }

    for (const [pinId, entry] of notePinEntries.entries()) {
      const active =
        currentHoverState.hoveredNotePinId === pinId || entry.isSelected;
      if (!active) continue;
      const pos = projectWorld(entry.pin.x, 1.18, entry.pin.y);
      if (!pos) continue;
      items.push({
        kind: "note_pin",
        id: pinId,
        text: entry.pin.text,
        sx: pos.sx,
        sy: pos.sy,
        active: true,
        color: entry.isAlert ? lastPalette?.alert : lastPalette?.bright,
      });
    }

    for (const entry of tokenOverlayEntries) {
      const pos = projectWorld(entry.x, 1.08, entry.z);
      if (!pos) continue;
      items.push({
        kind: "token",
        id: entry.token.id,
        text: entry.token.label || entry.token.glyph,
        subtext: entry.token.glyph,
        sx: pos.sx,
        sy: pos.sy,
        active: entry.active,
        color: entry.color,
      });
    }

    if (stackedFloorsMeta.length > 1) {
      for (const floorMeta of stackedFloorsMeta) {
        const pos = projectWorld(-0.7, floorMeta.baseY + 0.45, floorMeta.gridH * 0.5);
        if (!pos) continue;
        items.push({
          kind: "floor_tab",
          id: floorMeta.floorId,
          text: floorMeta.code,
          subtext: floorMeta.title,
          sx: pos.sx,
          sy: pos.sy,
          active: floorMeta.isActive,
        });
      }
    }

    return items;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeObjectTree(worldRoot);
    disposeObjectTree(dynamicOverlayRoot);
    disposeObjectTree(pingRoot);
    disposeMaterialSet(activeMats);
    activeMats = null;
    textures.indFloor?.dispose();
    textures.indWall?.dispose();
    textures.hazard?.dispose();
    textures.termFloor?.dispose();
    textures.termWall?.dispose();
    beautyTarget.dispose();
    renderer.dispose();
  }

  return {
    resize,
    setQuality,
    syncScene,
    setHoverState,
    setCamera,
    render,
    hitTest,
    getOverlayItems,
    dispose,
  };
}
