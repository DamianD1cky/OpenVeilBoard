import {
  CanvasTexture,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
} from "../engine/index.js";
import { loadTexture } from "../engine/texture.js";
import { loadPlasterTextures } from "./plaster.js";

/**
 * Individual slot material definitions.
 * Any slot can optionally specify `maps: { diffuse, normal, roughness }`
 * pointing to files under `public/textures/surfaces/<name>/` to override
 * the built-in procedural PBR texture generator.
 */
export const SURFACE_MATERIALS = {
  walnut: {
    id: "walnut",
    label: "深胡桃木清漆",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/dark_wood/diff-1k.webp",
      normal: "/textures/surfaces/dark_wood/nor_gl-1k.webp",
      roughness: "/textures/surfaces/dark_wood/rough-1k.webp",
    },
    model: "physical",
    color: "#d4c4b8",
    roughness: 0.78,
    metalness: 0.0,
    clearcoat: 0.36,
    clearcoatRoughness: 0.28,
    envMapIntensity: 1.25,
    repeat: 1.45,
    normalScale: 0.22,
    sheen: 0,
    wearMode: "patina",
    cavityColor: "#120a06",
    cavityOpacity: 0.62,
    isDark: true,
    stampInk: "#f3e2be",
    stampHoverInk: "#fff8e4",
    wellInk: "#e0cb9e",
    dangerInk: "#ffa08b",
    stampShadow: "rgba(16, 8, 4, 0.56)",
    selectBg: "#281910",
    halo: "0 1px 3px rgba(0, 0, 0, 0.58)",
    slotBaseColor: "#140c07",
  },
  baize_felt: {
    id: "baize_felt",
    label: "墨绿台球呢绒",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/baize_wool/diff-1k.webp",
      normal: "/textures/surfaces/baize_wool/nor_gl-1k.webp",
      roughness: "/textures/surfaces/baize_wool/rough-1k.webp",
    },
    model: "standard",
    color: "#1a5c3a",
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.62,
    repeat: 4.6,
    normalScale: 0.2,
    sheen: 0.24,
    sheenColor: "#3e7d5c",
    wearMode: "none",
    cavityColor: "#0a1710",
    cavityOpacity: 0.52,
    isDark: true,
    stampInk: "#f0dbab",
    stampHoverInk: "#fff6dc",
    wellInk: "#dec690",
    dangerInk: "#ff9b88",
    stampShadow: "rgba(4, 16, 10, 0.48)",
    selectBg: "#152b1f",
    halo: "0 1px 2px rgba(0, 0, 0, 0.46)",
    slotBaseColor: "#09140e",
  },
  velour_velvet: {
    id: "velour_velvet",
    label: "酒红丝绒",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/velour_velvet/diff-1k.webp",
      normal: "/textures/surfaces/velour_velvet/nor_gl-1k.webp",
      roughness: "/textures/surfaces/velour_velvet/rough-1k.webp",
    },
    model: "standard",
    color: "#d4b6b8",
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.58,
    repeat: 2.4,
    normalScale: 0.3,
    sheen: 0.34,
    sheenColor: "#9a3b47",
    wearMode: "none",
    cavityColor: "#1a0609",
    cavityOpacity: 0.56,
    isDark: true,
    stampInk: "#f6e4c0",
    stampHoverInk: "#fff8e4",
    wellInk: "#e6cd9c",
    dangerInk: "#ffd88a",
    stampShadow: "rgba(24, 4, 8, 0.54)",
    selectBg: "#351017",
    halo: "0 1px 3px rgba(0, 0, 0, 0.58)",
    slotBaseColor: "#180609",
  },
  scuba_suede: {
    id: "scuba_suede",
    label: "孔雀蓝麂皮绒",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/scuba_suede/diff-1k.webp",
      normal: "/textures/surfaces/scuba_suede/nor_gl-1k.webp",
      roughness: "/textures/surfaces/scuba_suede/rough-1k.webp",
    },
    model: "standard",
    color: "#c8d6d8",
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.62,
    repeat: 2.6,
    normalScale: 0.26,
    sheen: 0.28,
    sheenColor: "#3d858c",
    wearMode: "none",
    cavityColor: "#061518",
    cavityOpacity: 0.54,
    isDark: true,
    stampInk: "#f0e1be",
    stampHoverInk: "#fff7e2",
    wellInk: "#dcc99f",
    dangerInk: "#ffa38e",
    stampShadow: "rgba(4, 16, 20, 0.52)",
    selectBg: "#0d282e",
    halo: "0 1px 3px rgba(0, 0, 0, 0.54)",
    slotBaseColor: "#07161a",
  },
  aged_brass: {
    id: "aged_brass",
    label: "包浆复古黄铜",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/brass_gold/diff-1k.webp",
      normal: "/textures/surfaces/brass_gold/nor_gl-1k.webp",
      roughness: "/textures/surfaces/brass_gold/rough-1k.webp",
    },
    model: "physical",
    color: "#e6d2a6",
    roughness: 0.92,
    metalness: 0.94,
    clearcoat: 0.18,
    clearcoatRoughness: 0.24,
    anisotropy: 0.45,
    envMapIntensity: 1.55,
    repeat: 1.4,
    normalScale: 0.16,
    sheen: 0,
    wearMode: "patina",
    cavityColor: "#181106",
    cavityOpacity: 0.62,
    isDark: true,
    stampInk: "#faf0d4",
    stampHoverInk: "#ffffff",
    wellInk: "#ebd7ac",
    dangerInk: "#ffa68f",
    stampShadow: "rgba(22, 14, 4, 0.62)",
    selectBg: "#24190c",
    halo: "0 1px 3px rgba(0, 0, 0, 0.68)",
    slotBaseColor: "#181209",
  },
  aged_leather: {
    id: "aged_leather",
    label: "复古棕色真皮",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/brown_leather/diff-1k.webp",
      normal: "/textures/surfaces/brown_leather/nor_gl-1k.webp",
      roughness: "/textures/surfaces/brown_leather/rough-1k.webp",
    },
    model: "physical",
    color: "#e6dcd2",
    roughness: 0.88,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.48,
    envMapIntensity: 0.95,
    repeat: 2.2,
    normalScale: 0.34,
    sheen: 0.14,
    sheenColor: "#754f36",
    wearMode: "patina",
    cavityColor: "#120a07",
    cavityOpacity: 0.56,
    isDark: true,
    stampInk: "#f3dfb6",
    stampHoverInk: "#fff8e0",
    wellInk: "#dfc696",
    dangerInk: "#ff9f8a",
    stampShadow: "rgba(18, 10, 5, 0.55)",
    selectBg: "#2b1c13",
    halo: "0 1px 3px rgba(0, 0, 0, 0.56)",
    slotBaseColor: "#120b07",
  },
  hessian_380: {
    id: "hessian_380",
    label: "复古密织麻布",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/hessian_380/diff-1k.webp",
      normal: "/textures/surfaces/hessian_380/nor_gl-1k.webp",
      roughness: "/textures/surfaces/hessian_380/rough-1k.webp",
    },
    model: "standard",
    color: "#a7967b",
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.55,
    repeat: 3.2,
    normalScale: 0.26,
    sheen: 0.1,
    sheenColor: "#8f7d61",
    wearMode: "none",
    cavityColor: "#241b10",
    cavityOpacity: 0.48,
    isDark: true,
    stampInk: "#fff8e8",
    stampHoverInk: "#ffffff",
    wellInk: "#f5ebd4",
    dangerInk: "#ffd19e",
    stampShadow: "rgba(28, 17, 6, 0.72)",
    subtleAlpha: 0.88,
    lineAlpha: 0.58,
    selectBg: "#4a3b27",
    halo: "0 1px 4px rgba(24, 15, 6, 0.82), 0 0 2px rgba(24, 15, 6, 0.52)",
    slotBaseColor: "#261e14",
  },
  rough_linen: {
    id: "rough_linen",
    label: "灰蓝亚麻布",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/rough_linen/diff-1k.webp",
      normal: "/textures/surfaces/rough_linen/nor_gl-1k.webp",
      roughness: "/textures/surfaces/rough_linen/rough-1k.webp",
    },
    model: "standard",
    color: "#93a6b8",
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.58,
    repeat: 3.0,
    normalScale: 0.24,
    sheen: 0.14,
    sheenColor: "#7088a1",
    wearMode: "none",
    cavityColor: "#141d28",
    cavityOpacity: 0.5,
    isDark: true,
    stampInk: "#f7fbff",
    stampHoverInk: "#ffffff",
    wellInk: "#edf4fc",
    dangerInk: "#ffbaa8",
    stampShadow: "rgba(10, 18, 30, 0.65)",
    subtleAlpha: 0.88,
    lineAlpha: 0.58,
    selectBg: "#2e3d4d",
    halo: "0 1px 4px rgba(10, 18, 28, 0.78), 0 0 2px rgba(10, 18, 28, 0.46)",
    slotBaseColor: "#19232e",
  },
  brushed_metal: {
    id: "brushed_metal",
    label: "直向拉丝钢",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/brushed_steel/diff-1k.webp",
      normal: "/textures/surfaces/brushed_steel/nor_gl-1k.webp",
      roughness: "/textures/surfaces/brushed_steel/rough-1k.webp",
    },
    model: "physical",
    color: "#d8dee4",
    roughness: 0.95,
    metalness: 0.94,
    anisotropy: 0.72,
    envMapIntensity: 1.65,
    repeat: 1.6,
    normalScale: 0.18,
    sheen: 0,
    wearMode: "none",
    cavityColor: "#0e1114",
    cavityOpacity: 0.58,
    isDark: true,
    stampInk: "#ecf2f8",
    stampHoverInk: "#ffffff",
    wellInk: "#d0dce7",
    dangerInk: "#ff9684",
    stampShadow: "rgba(10, 14, 18, 0.62)",
    selectBg: "#1e2328",
    halo: "0 1px 3px rgba(0, 0, 0, 0.68)",
    slotBaseColor: "#121518",
  },
  esd_mat: {
    id: "esd_mat",
    label: "深灰实验切割垫",
    kind: "procedural",
    generator: "esd",
    model: "standard",
    color: "#ffffff",
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 0.85,
    repeat: 2.2,
    normalScale: 0.22,
    sheen: 0.08,
    sheenColor: "#6d7c86",
    wearMode: "none",
    cavityColor: "#0e1215",
    cavityOpacity: 0.5,
    isDark: true,
    stampInk: "#e8f0f6",
    stampHoverInk: "#ffffff",
    wellInk: "#cbd8e3",
    dangerInk: "#ff9684",
    stampShadow: "rgba(8, 12, 16, 0.5)",
    selectBg: "#232a30",
    halo: "0 1px 2px rgba(0, 0, 0, 0.52)",
    slotBaseColor: "#101417",
  },
  nero_marble: {
    id: "nero_marble",
    label: "黑金缟玛瑙",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/onyx_dark/diff-1k.webp",
      normal: "/textures/surfaces/onyx_dark/nor_gl-1k.webp",
      roughness: "/textures/surfaces/onyx_dark/rough-1k.webp",
    },
    model: "physical",
    color: "#d6d0c8",
    roughness: 0.85,
    metalness: 0.0,
    clearcoat: 0.58,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.45,
    repeat: 1.35,
    normalScale: 0.16,
    sheen: 0,
    wearMode: "none",
    cavityColor: "#080706",
    cavityOpacity: 0.65,
    isDark: true,
    stampInk: "#f6ebd0",
    stampHoverInk: "#ffffff",
    wellInk: "#e4d5b0",
    dangerInk: "#ff9a88",
    stampShadow: "rgba(6, 5, 4, 0.62)",
    selectBg: "#171513",
    halo: "0 1px 4px rgba(0, 0, 0, 0.72)",
    slotBaseColor: "#080706",
  },
  micro_cement: {
    id: "micro_cement",
    label: "磨损深灰水泥",
    kind: "pbr",
    maps: {
      diffuse: "/textures/surfaces/concrete_worn/diff-1k.webp",
      normal: "/textures/surfaces/concrete_worn/nor_gl-1k.webp",
      roughness: "/textures/surfaces/concrete_worn/rough-1k.webp",
    },
    model: "standard",
    color: "#6b6966",
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.72,
    repeat: 2.0,
    normalScale: 0.3,
    sheen: 0,
    wearMode: "none",
    cavityColor: "#100f0d",
    cavityOpacity: 0.58,
    isDark: true,
    stampInk: "#f2ece2",
    stampHoverInk: "#ffffff",
    wellInk: "#dcd4c7",
    dangerInk: "#ff9a88",
    stampShadow: "rgba(12, 11, 10, 0.5)",
    selectBg: "#292724",
    halo: "0 1px 2px rgba(0, 0, 0, 0.48)",
    slotBaseColor: "#11100e",
  },
};

export const DEFAULT_SURFACE_THEME = {
  presetId: "victorian_club",
  framePreset: "walnut",
  trayPreset: "baize_felt",
};

export const SURFACE_THEME_PRESETS = [
  {
    id: "victorian_club",
    label: "维多利亚调查局",
    subtitle: "深胡桃木清漆 · 墨绿台球呢绒",
    frameId: "walnut",
    trayId: "baize_felt",
    swatches: ["#4a2c1a", "#1e3c2b"],
  },
  {
    id: "crimson_salon",
    label: "绯红沙龙",
    subtitle: "深胡桃木清漆 · 酒红丝绒",
    frameId: "walnut",
    trayId: "velour_velvet",
    swatches: ["#4a2c1a", "#6e1f2b"],
  },
  {
    id: "detective_brass",
    label: "复古黄铜皮桌",
    subtitle: "包浆复古黄铜 · 复古棕色真皮",
    frameId: "aged_brass",
    trayId: "aged_leather",
    swatches: ["#b08c4f", "#4b2e1e"],
  },
  {
    id: "forensic_lab",
    label: "刑侦实验台",
    subtitle: "直向拉丝钢 · 深灰切割垫",
    frameId: "brushed_metal",
    trayId: "esd_mat",
    swatches: ["#aeb6be", "#2b3238"],
  },
  {
    id: "obsidian_castle",
    label: "黑金古堡",
    subtitle: "黑金缟玛瑙 · 磨损深灰水泥",
    frameId: "nero_marble",
    trayId: "micro_cement",
    swatches: ["#1c1a18", "#4d4b48"],
  },
];

export function resolveSurfaceTheme(theme) {
  const defaultPreset =
    SURFACE_THEME_PRESETS.find((p) => p.id === DEFAULT_SURFACE_THEME.presetId) ??
    SURFACE_THEME_PRESETS[0];
  const preset =
    SURFACE_THEME_PRESETS.find((p) => p.id === theme?.presetId) ??
    defaultPreset;
  const frameId =
    theme?.framePreset && SURFACE_MATERIALS[theme.framePreset]
      ? theme.framePreset
      : preset.frameId;
  const trayId =
    theme?.trayPreset && SURFACE_MATERIALS[theme.trayPreset]
      ? theme.trayPreset
      : preset.trayId;
  const matchedPreset = SURFACE_THEME_PRESETS.find(
    (p) => p.frameId === frameId && p.trayId === trayId,
  );
  return {
    presetId: matchedPreset ? matchedPreset.id : "custom",
    frameId,
    trayId,
    frame: SURFACE_MATERIALS[frameId],
    tray: SURFACE_MATERIALS[trayId],
  };
}

const LAST_SURFACE_KEY = "veilboard:surface:last";
const ROOM_SURFACE_PREFIX = "veilboard:surface:";

function normalizeSurfaceTheme(theme) {
  const resolved = resolveSurfaceTheme(theme);
  return {
    presetId: resolved.presetId,
    framePreset: resolved.frameId,
    trayPreset: resolved.trayId,
  };
}

function readStoredSurfaceTheme(key) {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.presetId && !parsed.framePreset && !parsed.trayPreset) {
      return null;
    }
    return normalizeSurfaceTheme(parsed);
  } catch {
    return null;
  }
}

export function syncLastSurfaceTheme(theme) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      LAST_SURFACE_KEY,
      JSON.stringify(normalizeSurfaceTheme(theme)),
    );
  } catch {}
}

export function loadLastSurfaceTheme() {
  const direct = readStoredSurfaceTheme(LAST_SURFACE_KEY);
  if (direct) return direct;
  // Backfill if a room surface was saved before LAST_SURFACE_KEY was introduced
  try {
    if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (
          key &&
          key.startsWith(ROOM_SURFACE_PREFIX) &&
          key !== LAST_SURFACE_KEY
        ) {
          const found = readStoredSurfaceTheme(key);
          if (found) {
            syncLastSurfaceTheme(found);
            return found;
          }
        }
      }
    }
  } catch {}
  return { ...DEFAULT_SURFACE_THEME };
}

export function loadSavedSurfaceTheme(campaignId) {
  if (campaignId) {
    const saved = readStoredSurfaceTheme(`${ROOM_SURFACE_PREFIX}${campaignId}`);
    if (saved) {
      syncLastSurfaceTheme(saved);
      return saved;
    }
  }
  return loadLastSurfaceTheme();
}

export function saveSurfaceTheme(campaignId, theme) {
  try {
    if (typeof localStorage === "undefined") return;
    const encoded = JSON.stringify(normalizeSurfaceTheme(theme));
    if (campaignId) {
      localStorage.setItem(`${ROOM_SURFACE_PREFIX}${campaignId}`, encoded);
    }
    localStorage.setItem(LAST_SURFACE_KEY, encoded);
  } catch {}
}

// ---------- Seamless Procedural PBR Generators (512x512, cached) ----------

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 1831565813) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTileableNoise(gridSize, seed) {
  const rand = seeded(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  return (u, v) => {
    const x = ((u % 1) + 1) % 1 * gridSize;
    const y = ((v % 1) + 1) % 1 * gridSize;
    const x0 = Math.floor(x) % gridSize;
    const y0 = Math.floor(y) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = grid[y0 * gridSize + x0];
    const b = grid[y0 * gridSize + x1];
    const c = grid[y1 * gridSize + x0];
    const d = grid[y1 * gridSize + x1];
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };
}

function fbmTile(u, v, octaves) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves.length; i++) {
    sum += octaves[i](u, v) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function buildNormalFromHeight(height, size, strength, makeCanvas) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(size, size);
  const mask = size - 1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function makeBrowserCanvas(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return canvas;
}

export function renderProceduralCanvases(kind, makeCanvas = makeBrowserCanvas) {
  const size = 512;
  const diffCanvas = makeCanvas(size);
  const dctx = diffCanvas.getContext("2d", { colorSpace: "srgb" });
  const dImg = dctx.createImageData(size, size);

  const roughCanvas = makeCanvas(size);
  const rctx = roughCanvas.getContext("2d");
  const rImg = rctx.createImageData(size, size);

  const height = new Float32Array(size * size);

  const n4 = makeTileableNoise(4, kind.charCodeAt(0) * 97 + 11);
  const n8 = makeTileableNoise(8, kind.charCodeAt(0) * 131 + 29);
  const n16 = makeTileableNoise(16, kind.charCodeAt(0) * 193 + 53);
  const n32 = makeTileableNoise(32, kind.charCodeAt(0) * 257 + 71);
  const n64 = makeTileableNoise(64, kind.charCodeAt(0) * 317 + 89);
  const rand = seeded(kind.charCodeAt(0) * 7919 + 42);

  let normalStrength = 2.0;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      let r = 128, g = 128, b = 128;
      let rough = 180;
      let h = 0.5;

      if (kind === "walnut") {
        normalStrength = 2.2;
        const warp = fbmTile(u, v, [n4, n8, n16]) * 0.24;
        const rings = Math.sin((v * 14.0 + warp * 12.0) * Math.PI * 2) * 0.5 + 0.5;
        const fineGrain = n64(u * 0.35, v * 4.0);
        const pore = n64(u * 1.2, v * 6.0) > 0.84 ? 0.14 : 0;
        const mixT = rings * 0.68 + fineGrain * 0.32;
        r = 56 + mixT * 52 - pore * 28;
        g = 34 + mixT * 31 - pore * 18;
        b = 20 + mixT * 18 - pore * 10;
        h = mixT * 0.65 - pore * 0.85;
        rough = 132 + (1 - mixT) * 58 + pore * 65;
      } else if (kind === "felt") {
        normalStrength = 3.2;
        const fbm = fbmTile(u, v, [n8, n16, n32, n64]);
        const weave =
          (Math.sin(x * 1.45) * Math.sin(y * 1.45)) * 0.08 +
          (rand() - 0.5) * 0.14;
        const tone = 0.78 + fbm * 0.32 + weave;
        r = 25 * tone;
        g = 68 * tone;
        b = 46 * tone;
        h = fbm * 0.55 + weave * 1.1;
        rough = 232 + weave * 20;
      } else if (kind === "brass" || kind === "metal") {
        normalStrength = 0.48;
        const microHairline =
          (Math.sin(y * 1.15 + n32(u * 0.08, v * 2.0) * 4.0) * 0.5 + 0.5) * 0.45 +
          n64(u * 0.06, v * 10.0) * 0.55;
        const patina = fbmTile(u, v, [n4, n8, n16]);
        if (kind === "brass") {
          const t = 0.84 + microHairline * 0.14 - (1 - patina) * 0.14;
          r = 196 * t;
          g = 158 * t;
          b = 92 * t;
          rough = 68 + (1 - patina) * 42 + (1 - microHairline) * 18;
        } else {
          const t = 0.88 + microHairline * 0.12 - patina * 0.06;
          r = 184 * t;
          g = 191 * t;
          b = 200 * t;
          rough = 74 + (1 - microHairline) * 26;
        }
        h = microHairline * 0.55 + patina * 0.25;
      } else if (kind === "leather") {
        normalStrength = 3.4;
        const pebble = n64(u * 1.6, v * 1.6);
        const crease = Math.abs(fbmTile(u, v, [n8, n16, n32]) * 2 - 1);
        const bump = Math.pow(pebble, 0.75) * 0.75 + crease * 0.25;
        const tone = 0.68 + bump * 0.44;
        r = 68 * tone;
        g = 42 * tone;
        b = 28 * tone;
        h = bump;
        rough = 178 + (1 - bump) * 52;
      } else if (kind === "esd") {
        normalStrength = 1.4;
        const micro = n64(u * 2, v * 2) * 0.4 + (rand() - 0.5) * 0.15;
        const gx = Math.abs(((x % 64) / 64) - 0.5);
        const gy = Math.abs(((y % 64) / 64) - 0.5);
        const line = gx > 0.488 || gy > 0.488 ? 1 : 0;
        const subX = Math.abs(((x % 16) / 16) - 0.5);
        const subY = Math.abs(((y % 16) / 16) - 0.5);
        const sub = subX > 0.48 && subY > 0.48 ? 1 : 0;
        r = 42 + micro * 8 + line * 22 + sub * 10;
        g = 49 + micro * 8 + line * 28 + sub * 12;
        b = 54 + micro * 8 + line * 30 + sub * 13;
        h = 0.5 + micro * 0.25 - line * 0.18;
        rough = 175 + micro * 20 - line * 24;
      } else if (kind === "marble") {
        normalStrength = 1.1;
        const warp = fbmTile(u, v, [n4, n8, n16, n32]);
        const veinRaw = Math.abs(Math.sin((u * 3.0 + v * 2.0 + warp * 2.6) * Math.PI));
        const vein = Math.pow(Math.max(0, 1 - veinRaw * 9.0), 2.4);
        const subtleVein = Math.pow(Math.max(0, 1 - Math.abs(Math.sin((u * 5.0 - v * 4.0 + warp * 3.4) * Math.PI)) * 12.0), 2.0);
        const base = 20 + warp * 18;
        r = base + vein * 175 + subtleVein * 48;
        g = base * 0.96 + vein * 138 + subtleVein * 44;
        b = base * 0.92 + vein * 66 + subtleVein * 38;
        h = 0.5 + warp * 0.2 - vein * 0.35;
        rough = 74 + warp * 36 + vein * 48;
      }

      dImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      dImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      dImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      dImg.data[idx + 3] = 255;

      const rv = Math.max(20, Math.min(250, Math.round(rough)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      height[y * size + x] = h;
    }
  }

  dctx.putImageData(dImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  const normCanvas = buildNormalFromHeight(height, size, normalStrength, makeCanvas);
  return [diffCanvas, normCanvas, roughCanvas];
}

function createProceduralSet([diffCanvas, normCanvas, roughCanvas], anisotropy) {
  const map = new CanvasTexture(diffCanvas);
  map.colorSpace = SRGBColorSpace;
  const normalMap = new CanvasTexture(normCanvas);
  normalMap.colorSpace = NoColorSpace;
  const roughnessMap = new CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = NoColorSpace;

  for (const t of [map, normalMap, roughnessMap]) {
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.anisotropy = anisotropy;
    t.generateMipmaps = true;
    t.needsUpdate = true;
  }

  return { map, normalMap, roughnessMap };
}

const textureSetCache = new Map();

export async function loadSurfaceTextureSet(slotConfig, anisotropy = 11, generate = renderProceduralCanvases) {
  if (slotConfig.maps?.diffuse) {
    const key = `files:${slotConfig.maps.diffuse}`;
    if (!textureSetCache.has(key)) {
      textureSetCache.set(
        key,
        Promise.all([
          loadTexture(slotConfig.maps.diffuse),
          loadTexture(slotConfig.maps.normal),
          loadTexture(slotConfig.maps.roughness),
        ]).then(([map, normalMap, roughnessMap]) => {
          for (const t of [map, normalMap, roughnessMap]) {
            t.wrapS = RepeatWrapping;
            t.wrapT = RepeatWrapping;
            t.anisotropy = anisotropy;
            t.colorSpace = NoColorSpace;
            t.needsUpdate = true;
          }
          map.colorSpace = SRGBColorSpace;
          return { map, normalMap, roughnessMap };
        }),
      );
    }
    return textureSetCache.get(key);
  }
  if (slotConfig.kind === "plaster") {
    return loadPlasterTextures(anisotropy);
  }
  const genKey = `proc:${slotConfig.generator}`;
  if (!textureSetCache.has(genKey)) {
    textureSetCache.set(
      genKey,
      Promise.resolve().then(() => generate(slotConfig.generator))
        .catch(() => renderProceduralCanvases(slotConfig.generator))
        .then((canvases) => createProceduralSet(canvases, anisotropy)),
    );
  }
  return textureSetCache.get(genKey);
}

/**
 * Resolve unified ink tokens shared by both DOM overlays and 3D tabletop stamps.
 * @param {any} theme
 * @param {any} [lighting]
 */
export function resolveTrayInk(theme, lighting) {
  const resolved = resolveSurfaceTheme(theme);
  const tray = resolved.tray;
  const dimLighting = Boolean(
    lighting &&
      (lighting.brightness < 0.86 ||
        (lighting.brightness < 0.94 && lighting.contrast > 1.25)),
  );
  const isDark = Boolean(tray.isDark || dimLighting);
  const coolDark = dimLighting && !tray.isDark && (lighting?.warmth ?? 5600) >= 6200;
  if (dimLighting && !tray.isDark) {
    return {
      isDark: true,
      stampInk: coolDark ? "#dce6f5" : "#efe2c8",
      stampHoverInk: coolDark ? "#f5f9ff" : "#fff8e8",
      wellInk: coolDark ? "#b4c6df" : "#d8c4a0",
      dangerInk: coolDark ? "#ffa292" : "#ffad94",
      stampShadow: "rgba(0, 0, 0, 0.65)",
      selectBg: coolDark ? "#1a2230" : "#241e18",
      halo: "0 1px 3px rgba(0, 0, 0, 0.72)",
      slotBaseColor: tray.slotBaseColor ?? "#24211c",
      subtleAlpha: 0.84,
      lineAlpha: 0.5,
    };
  }
  return {
    isDark,
    stampInk: tray.stampInk ?? (isDark ? "#ecd5a1" : "#241d14"),
    stampHoverInk: tray.stampHoverInk ?? (isDark ? "#fff4d4" : "#0e0a05"),
    wellInk: tray.wellInk ?? (isDark ? "#d8be87" : "#3a3125"),
    dangerInk: tray.dangerInk ?? (isDark ? "#ff9a88" : "#982b1d"),
    stampShadow: tray.stampShadow ?? (isDark ? "rgba(0, 0, 0, 0.5)" : "rgba(255, 250, 240, 0.35)"),
    selectBg: tray.selectBg ?? (isDark ? "#1b201b" : "#dad3c6"),
    halo:
      tray.halo ??
      (isDark
        ? "0 1px 2px rgba(0, 0, 0, 0.46)"
        : "0 1px 0 rgba(255, 250, 240, 0.28)"),
    slotBaseColor: tray.slotBaseColor ?? "#24211c",
    subtleAlpha: tray.subtleAlpha ?? (isDark ? 0.8 : 0.86),
    lineAlpha: tray.lineAlpha ?? (isDark ? 0.46 : 0.52),
  };
}

/**
 * @param {any} theme
 * @param {any} [lighting]
 */
export function applyTrayInkTokens(theme, lighting) {
  if (typeof document === "undefined") return;
  const ink = resolveTrayInk(theme, lighting);
  const root = document.documentElement;
  root.dataset.trayTone = ink.isDark ? "dark" : "light";
  root.style.setProperty("--tray-stamp-ink", ink.stampInk);
  root.style.setProperty("--tray-stamp-strong", ink.stampHoverInk);
  root.style.setProperty("--tray-stamp-muted", ink.wellInk);
  root.style.setProperty("--tray-danger", ink.dangerInk);
  root.style.setProperty("--tray-select-bg", ink.selectBg);
  root.style.setProperty("--tray-halo", ink.halo);
  root.style.setProperty(
    "--tray-subtle-mix",
    `${Math.round(ink.subtleAlpha * 100)}%`,
  );
  root.style.setProperty(
    "--tray-line-mix",
    `${Math.round(ink.lineAlpha * 100)}%`,
  );
}
