import { Plane, Raycaster, Vector2, Vector3 } from "../engine/index.js";
import { computeLightingRig } from "./lightingPresets.js";

const LIGHTMAP_W = 192;
const LIGHTMAP_H = 108;
const FADED_PATTERN_SIZE = 512;
const REF_ALBEDO_SRGB = 0.9;
const INV_PI = 1 / Math.PI;

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function srgbToLinear(c) {
  const v = clamp(c, 0, 1);
  return v <= 0.04045
    ? v * 0.0773993808
    : Math.pow(v * 0.9478672986 + 0.0521327014, 2.4);
}

export function linearToSrgb(c) {
  const v = Math.max(0, c);
  return v <= 0.0031308
    ? v * 12.92
    : Math.pow(v, 0.41666) * 1.055 - 0.055;
}

export function hexToSrgbBytes(hex) {
  if (typeof hex !== "string") return [255, 255, 255];
  const cleaned = hex.trim().replace(/^#/, "");
  if (cleaned.length === 3) {
    return [
      parseInt(cleaned[0] + cleaned[0], 16) || 0,
      parseInt(cleaned[1] + cleaned[1], 16) || 0,
      parseInt(cleaned[2] + cleaned[2], 16) || 0,
    ];
  }
  if (cleaned.length >= 6) {
    const num = parseInt(cleaned.slice(0, 6), 16);
    if (Number.isFinite(num)) {
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }
  }
  return [255, 255, 255];
}

export function hexToLinearRgb(hex) {
  const [r, g, b] = hexToSrgbBytes(hex);
  return [srgbToLinear(r / 255), srgbToLinear(g / 255), srgbToLinear(b / 255)];
}

export function acesFilmicToneMapping(r, g, b, exposure) {
  const sr = (r * exposure) / 0.6;
  const sg = (g * exposure) / 0.6;
  const sb = (b * exposure) / 0.6;
  const vx = 0.59719 * sr + 0.35458 * sg + 0.04823 * sb;
  const vy = 0.076 * sr + 0.90834 * sg + 0.01566 * sb;
  const vz = 0.0284 * sr + 0.13383 * sg + 0.83777 * sb;
  const rx =
    (vx * (vx + 0.0245786) - 0.000090537) /
    (vx * ((vx + 0.432951) * 0.983729) + 0.238081);
  const ry =
    (vy * (vy + 0.0245786) - 0.000090537) /
    (vy * ((vy + 0.432951) * 0.983729) + 0.238081);
  const rz =
    (vz * (vz + 0.0245786) - 0.000090537) /
    (vz * ((vz + 0.432951) * 0.983729) + 0.238081);
  return [
    clamp(1.60475 * rx - 0.53108 * ry - 0.07367 * rz, 0, 1),
    clamp(-0.10208 * rx + 1.10813 * ry - 0.00605 * rz, 0, 1),
    clamp(-0.00327 * rx - 0.07276 * ry + 1.07602 * rz, 0, 1),
  ];
}

export function computeHorizontalIrradiance({
  keyPos,
  keyColorLin,
  keyIntensity,
  fillPos,
  fillColorLin,
  fillIntensity,
  ambientColorLin,
  ambientIntensity,
  envIntensity,
}) {
  const keyLen = Math.hypot(keyPos.x, keyPos.y, keyPos.z) || 1;
  const keyDot = clamp(keyPos.y / keyLen, 0, 1);
  const fillLen = Math.hypot(fillPos.x, fillPos.y, fillPos.z) || 1;
  const fillDot = clamp(fillPos.y / fillLen, 0, 1);
  const envTerm = 0.22 * Math.max(0, envIntensity || 0);
  return [
    (keyColorLin[0] * keyIntensity * keyDot +
      fillColorLin[0] * fillIntensity * fillDot +
      ambientColorLin[0] * ambientIntensity +
      envTerm) *
      INV_PI,
    (keyColorLin[1] * keyIntensity * keyDot +
      fillColorLin[1] * fillIntensity * fillDot +
      ambientColorLin[1] * ambientIntensity +
      envTerm) *
      INV_PI,
    (keyColorLin[2] * keyIntensity * keyDot +
      fillColorLin[2] * fillIntensity * fillDot +
      ambientColorLin[2] * ambientIntensity +
      envTerm) *
      INV_PI,
  ];
}

export function buildTabletopLightLut(
  irradiance,
  goboColorLin,
  exposure,
  outLut = new Uint8ClampedArray(256 * 3),
) {
  const refLin = srgbToLinear(REF_ALBEDO_SRGB);
  const baseR = refLin * irradiance[0];
  const baseG = refLin * irradiance[1];
  const baseB = refLin * irradiance[2];
  const gR = goboColorLin[0];
  const gG = goboColorLin[1];
  const gB = goboColorLin[2];
  const exp = Math.max(0.05, Number(exposure) || 1);
  for (let i = 0; i < 256; i++) {
    const veil = i / 255;
    const tintR = 1 + (gR - 1) * veil;
    const tintG = 1 + (gG - 1) * veil;
    const tintB = 1 + (gB - 1) * veil;
    const mapped = acesFilmicToneMapping(
      baseR * tintR,
      baseG * tintG,
      baseB * tintB,
      exp,
    );
    const offset = i * 3;
    outLut[offset] = Math.round(
      clamp(linearToSrgb(mapped[0]) / REF_ALBEDO_SRGB, 0, 1) * 255,
    );
    outLut[offset + 1] = Math.round(
      clamp(linearToSrgb(mapped[1]) / REF_ALBEDO_SRGB, 0, 1) * 255,
    );
    outLut[offset + 2] = Math.round(
      clamp(linearToSrgb(mapped[2]) / REF_ALBEDO_SRGB, 0, 1) * 255,
    );
  }
  return outLut;
}

export function computeLitMultiplyFromLightingState(lightingOrRig) {
  const rig =
    lightingOrRig && lightingOrRig.key && lightingOrRig.post
      ? lightingOrRig
      : computeLightingRig(lightingOrRig);
  const irradiance = computeHorizontalIrradiance({
    keyPos: rig.key,
    keyColorLin: hexToLinearRgb(rig.key.color),
    keyIntensity: rig.key.intensity,
    fillPos: rig.fill,
    fillColorLin: hexToLinearRgb(rig.fill.color),
    fillIntensity: rig.fill.intensity,
    ambientColorLin: hexToLinearRgb(rig.ambient.color),
    ambientIntensity: rig.ambient.intensity,
    envIntensity: rig.environment.intensity,
  });
  const refLin = srgbToLinear(REF_ALBEDO_SRGB);
  const mapped = acesFilmicToneMapping(
    refLin * irradiance[0],
    refLin * irradiance[1],
    refLin * irradiance[2],
    rig.post.exposure,
  );
  return [
    Math.round(clamp(linearToSrgb(mapped[0]) / REF_ALBEDO_SRGB, 0, 1) * 255),
    Math.round(clamp(linearToSrgb(mapped[1]) / REF_ALBEDO_SRGB, 0, 1) * 255),
    Math.round(clamp(linearToSrgb(mapped[2]) / REF_ALBEDO_SRGB, 0, 1) * 255),
  ];
}

export function computeTabletopLightingTokens(lightingOrRig) {
  const rig =
    lightingOrRig && lightingOrRig.key && lightingOrRig.post
      ? lightingOrRig
      : computeLightingRig(lightingOrRig);
  const keyY = Math.max(1.4, rig.key.y);
  const dirX = -rig.key.x / keyY;
  const dirY = -rig.key.z / keyY;
  const reach = 9.2;
  const shadowX = Number(clamp(dirX * reach, -14, 14).toFixed(2));
  const shadowY = Number((clamp(dirY * reach, -12, 14) + 2.5).toFixed(2));
  const elevationFactor = clamp(
    Math.hypot(rig.key.x, rig.key.z) / keyY,
    0.2,
    2.4,
  );
  const contrast = rig.state?.contrast ?? 1;
  const shadowBlur = Number(
    clamp(18 + elevationFactor * 4.2 + (1.2 - contrast) * 3.5, 16, 28).toFixed(1),
  );
  const shadowOpacity = Number(
    clamp(0.26 + contrast * 0.095, 0.24, 0.48).toFixed(3),
  );
  const keyAngleDeg = Number(
    (((Math.atan2(dirX, -dirY) * 180) / Math.PI) % 360).toFixed(1),
  );
  const keyRgb = hexToSrgbBytes(rig.key.color);
  const litRgb = computeLitMultiplyFromLightingState(rig);
  const brightness = rig.state?.brightness ?? 1;
  const sheenOpacity = Number(
    clamp(0.055 + brightness * 0.032 + (contrast - 1) * 0.015, 0.045, 0.115).toFixed(3),
  );
  return {
    shadowX,
    shadowY,
    shadowBlur,
    shadowOpacity,
    keyAngleDeg,
    keyRgb,
    litRgb,
    sheenOpacity,
  };
}

export function applyTabletopLightingTokens(lightingOrRig, root) {
  const target =
    root ?? (typeof document !== "undefined" ? document.documentElement : null);
  if (!target?.style) return null;
  const tokens = computeTabletopLightingTokens(lightingOrRig);
  target.style.setProperty("--tabletop-shadow-x", `${tokens.shadowX}px`);
  target.style.setProperty("--tabletop-shadow-y", `${tokens.shadowY}px`);
  target.style.setProperty("--tabletop-shadow-blur", `${tokens.shadowBlur}px`);
  target.style.setProperty(
    "--tabletop-shadow-opacity",
    String(tokens.shadowOpacity),
  );
  target.style.setProperty("--tabletop-key-angle", `${tokens.keyAngleDeg}deg`);
  target.style.setProperty(
    "--tabletop-key-rgb",
    `${tokens.keyRgb[0]}, ${tokens.keyRgb[1]}, ${tokens.keyRgb[2]}`,
  );
  target.style.setProperty(
    "--tabletop-light-lit-rgb",
    `${tokens.litRgb[0]}, ${tokens.litRgb[1]}, ${tokens.litRgb[2]}`,
  );
  target.style.setProperty(
    "--tabletop-sheen-opacity",
    String(tokens.sheenOpacity),
  );
  return tokens;
}

export function goboProjectUv(worldX, worldY, worldZ, projector) {
  const rx = worldX - projector.origin.x;
  const ry = worldY - projector.origin.y;
  const rz = worldZ - projector.origin.z;
  const dotU = rx * projector.u.x + ry * projector.u.y + rz * projector.u.z;
  const dotV = rx * projector.v.x + ry * projector.v.y + rz * projector.v.z;
  const sx = projector.size.x || 1;
  const sy = projector.size.y || 1;
  return [dotU / sx + 0.5, dotV / sy + 0.5];
}

export function goboFadeFactor(u, v) {
  return (
    smoothstep(0, 0.06, u) *
    (1 - smoothstep(0.94, 1, u)) *
    smoothstep(0, 0.06, v) *
    (1 - smoothstep(0.94, 1, v))
  );
}

export function solveAffine2x3(src00, src10, src01, dstW, dstH) {
  const A = (src10[0] - src00[0]) / dstW;
  const B = (src10[1] - src00[1]) / dstW;
  const C = (src01[0] - src00[0]) / dstH;
  const D = (src01[1] - src00[1]) / dstH;
  const E = src00[0];
  const F = src00[1];
  const det = A * D - B * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-8) return null;
  const inv = 1 / det;
  const a = D * inv;
  const b = -B * inv;
  const c = -C * inv;
  const d = A * inv;
  const e = -(a * E + c * F);
  const f = -(b * E + d * F);
  return [a, b, c, d, e, f];
}

function buildFadedPatternCanvas(sourceImage) {
  if (typeof document === "undefined" || !sourceImage) return null;
  const size = FADED_PATTERN_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(sourceImage, 0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const fadeY =
      y === 0 || y === size - 1
        ? 0
        : smoothstep(0, 0.06, v) * (1 - smoothstep(0.94, 1, v));
    const row = y * size * 4;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const fadeX =
        x === 0 || x === size - 1
          ? 0
          : smoothstep(0, 0.06, u) * (1 - smoothstep(0.94, 1, u));
      const factor = fadeX * fadeY;
      const idx = row + x * 4;
      if (factor < 0.999) {
        const val = Math.round(data[idx + 1] * factor);
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val;
      }
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function goboSoftToBlurPx(soft) {
  const s = Number(soft) || 0;
  if (s <= 0.05) return 0;
  return Math.min(8, 0.45 * Math.pow(2, s * 0.72));
}

export class TabletopLightingController {
  constructor(scene) {
    this.scene = scene;
    this.subscribers = new Set();
    this.fadedCache = new WeakMap();
    this.lut = new Uint8ClampedArray(256 * 3);
    this.lutKey = "";
    this.litColor = "rgb(255, 255, 255)";
    this.maskCanvas = null;
    this.maskCtx = null;
    this.lightmapCanvas = null;
    this.lightmapCtx = null;
    this.lightImageData = null;
    this.hasLightmap = false;
    this.pendingRepaintRaf = null;
    this.burstRaf = null;
    this.burstUntil = 0;
    this.raycaster = new Raycaster();
    this.ndc = new Vector2();
    this.plane = new Plane(new Vector3(0, 1, 0), 0);
    this.hit = new Vector3();
    this.corners = [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
    ];
    this.supportsFilter =
      typeof CanvasRenderingContext2D !== "undefined" &&
      "filter" in CanvasRenderingContext2D.prototype;
  }

  ensureCanvases() {
    if (this.maskCanvas && this.lightmapCanvas) return true;
    if (typeof document === "undefined") return false;
    this.maskCanvas = document.createElement("canvas");
    this.maskCanvas.width = LIGHTMAP_W;
    this.maskCanvas.height = LIGHTMAP_H;
    this.maskCtx = this.maskCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    this.lightmapCanvas = document.createElement("canvas");
    this.lightmapCanvas.width = LIGHTMAP_W;
    this.lightmapCanvas.height = LIGHTMAP_H;
    this.lightmapCtx = this.lightmapCanvas.getContext("2d");
    if (!this.maskCtx || !this.lightmapCtx) return false;
    this.lightImageData = this.lightmapCtx.createImageData(
      LIGHTMAP_W,
      LIGHTMAP_H,
    );
    return true;
  }

  getFadedPattern(sourceImage) {
    if (!sourceImage) return null;
    let cached = this.fadedCache.get(sourceImage);
    if (!cached) {
      cached = buildFadedPatternCanvas(sourceImage);
      if (cached) this.fadedCache.set(sourceImage, cached);
    }
    return cached;
  }

  hasSubscribers() {
    return this.subscribers.size > 0;
  }

  subscribe(listener) {
    if (typeof listener !== "function") return () => {};
    this.subscribers.add(listener);
    if (!this.hasLightmap) {
      this.syncFromScene(false);
    }
    listener(this);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  onFrameRendered() {
    if (this.subscribers.size === 0) {
      this.hasLightmap = false;
      return;
    }
    this.syncFromScene(true);
  }

  repaintCards(immediate = false) {
    if (this.subscribers.size === 0) return;
    if (!this.hasLightmap) {
      this.syncFromScene(false);
    }
    if (immediate || typeof window === "undefined") {
      for (const listener of this.subscribers) listener(this);
      return;
    }
    if (this.pendingRepaintRaf !== null) return;
    this.pendingRepaintRaf = window.requestAnimationFrame(() => {
      this.pendingRepaintRaf = null;
      for (const listener of this.subscribers) listener(this);
    });
  }

  repaintForMs(durationMs = 300) {
    if (this.subscribers.size === 0 || typeof window === "undefined") return;
    const now = performance.now();
    this.burstUntil = Math.max(this.burstUntil, now + Math.max(0, durationMs));
    if (this.burstRaf !== null) return;
    const step = (ts) => {
      this.burstRaf = null;
      if (this.subscribers.size === 0) return;
      if (!this.hasLightmap) this.syncFromScene(false);
      for (const listener of this.subscribers) listener(this);
      if (ts < this.burstUntil) {
        this.burstRaf = window.requestAnimationFrame(step);
      }
    };
    this.burstRaf = window.requestAnimationFrame(step);
  }

  raycastCorner(ndcX, ndcY, planeY, out) {
    const camera = this.scene?.app?.camera;
    if (!camera) return false;
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, camera);
    this.plane.constant = -planeY;
    const hit = this.raycaster.ray.intersectPlane(this.plane, this.hit);
    if (!hit || !Number.isFinite(hit.x) || !Number.isFinite(hit.z)) {
      return false;
    }
    out.x = hit.x;
    out.y = planeY;
    out.z = hit.z;
    return true;
  }

  syncFromScene(notify = true) {
    const scene = this.scene;
    if (!scene || scene.disposed || !this.ensureCanvases()) return;

    const keyLight = scene.keyLight;
    const fillLight = scene.fillLight;
    const ambientLight = scene.ambientLight;
    const gobo = scene.ctx?.gobo ?? null;
    const envIntensity = scene.app?.scene?.environmentIntensity ?? 0.55;
    const exposure = scene.app?.renderer?.exposure ?? 1.0;

    const keyPos = keyLight?.position ?? { x: 3.4, y: 6.0, z: -4.5 };
    const keyColorLin = keyLight?.color
      ? [keyLight.color.r, keyLight.color.g, keyLight.color.b]
      : [1, 0.9, 0.78];
    const keyIntensity = keyLight?.intensity ?? 3.07;

    const fillPos = fillLight?.position ?? { x: -4, y: 5.5, z: -3 };
    const fillColorLin = fillLight?.color
      ? [fillLight.color.r, fillLight.color.g, fillLight.color.b]
      : [0.8, 0.85, 0.92];
    const fillIntensity = fillLight?.intensity ?? 0.22;

    const ambientColorLin = ambientLight?.color
      ? [ambientLight.color.r, ambientLight.color.g, ambientLight.color.b]
      : [0.86, 0.8, 0.74];
    const ambientIntensity = ambientLight?.intensity ?? 1.7;

    const goboColorLin = gobo?.color
      ? [gobo.color.r, gobo.color.g, gobo.color.b]
      : [0.058, 0.058, 0.058];

    const nextLutKey = [
      keyPos.x.toFixed(2),
      keyPos.y.toFixed(2),
      keyPos.z.toFixed(2),
      keyColorLin[0].toFixed(3),
      keyColorLin[1].toFixed(3),
      keyColorLin[2].toFixed(3),
      keyIntensity.toFixed(3),
      fillColorLin[0].toFixed(3),
      fillColorLin[1].toFixed(3),
      fillColorLin[2].toFixed(3),
      fillIntensity.toFixed(3),
      ambientColorLin[0].toFixed(3),
      ambientColorLin[1].toFixed(3),
      ambientColorLin[2].toFixed(3),
      ambientIntensity.toFixed(3),
      envIntensity.toFixed(3),
      exposure.toFixed(3),
      goboColorLin[0].toFixed(3),
      goboColorLin[1].toFixed(3),
      goboColorLin[2].toFixed(3),
    ].join("|");

    if (nextLutKey !== this.lutKey) {
      this.lutKey = nextLutKey;
      const irradiance = computeHorizontalIrradiance({
        keyPos,
        keyColorLin,
        keyIntensity,
        fillPos,
        fillColorLin,
        fillIntensity,
        ambientColorLin,
        ambientIntensity,
        envIntensity,
      });
      buildTabletopLightLut(irradiance, goboColorLin, exposure, this.lut);
      this.litColor = `rgb(${this.lut[0]}, ${this.lut[1]}, ${this.lut[2]})`;
    }

    const cloudActive = Boolean(
      gobo && gobo.enabled > 0 && (gobo.cloudShape?.z ?? 0) > 0.002,
    );
    const primaryActive = Boolean(
      gobo && gobo.enabled > 0 && gobo.opacity > 0.001 && gobo.map?.image,
    );
    const secondaryActive = Boolean(
      gobo && gobo.enabled2 > 0 && gobo.opacity2 > 0.001 && gobo.map?.image,
    );

    const planeY = (scene.ctx?.counter?.get?.()?.floorY ?? 0) + 0.012;
    const cornersOk =
      (primaryActive || secondaryActive || cloudActive) &&
      this.raycastCorner(-1, 1, planeY, this.corners[0]) &&
      this.raycastCorner(1, 1, planeY, this.corners[1]) &&
      this.raycastCorner(-1, -1, planeY, this.corners[2]);

    if (!cornersOk) {
      this.lightmapCtx.fillStyle = this.litColor;
      this.lightmapCtx.fillRect(0, 0, LIGHTMAP_W, LIGHTMAP_H);
      this.hasLightmap = true;
      if (notify) {
        for (const listener of this.subscribers) listener(this);
      }
      return;
    }

    const maskCtx = this.maskCtx;
    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.globalCompositeOperation = "source-over";
    maskCtx.globalAlpha = 1;
    if (this.supportsFilter) maskCtx.filter = "none";
    maskCtx.fillStyle = "#000000";
    maskCtx.fillRect(0, 0, LIGHTMAP_W, LIGHTMAP_H);

    const faded = primaryActive || secondaryActive
      ? this.getFadedPattern(gobo.map.image)
      : null;
    const [p00, p10, p01] = this.corners;

    if (primaryActive && faded) {
      const size = faded.width;
      const uv00 = goboProjectUv(p00.x, p00.y, p00.z, gobo.primary);
      const uv10 = goboProjectUv(p10.x, p10.y, p10.z, gobo.primary);
      const uv01 = goboProjectUv(p01.x, p01.y, p01.z, gobo.primary);
      const m = solveAffine2x3(
        [uv00[0] * size, uv00[1] * size],
        [uv10[0] * size, uv10[1] * size],
        [uv01[0] * size, uv01[1] * size],
        LIGHTMAP_W,
        LIGHTMAP_H,
      );
      if (m) {
        const blurPx = goboSoftToBlurPx(gobo.soft);
        if (this.supportsFilter) {
          maskCtx.filter = blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : "none";
        }
        maskCtx.globalCompositeOperation = "source-over";
        maskCtx.globalAlpha = clamp(gobo.opacity * gobo.enabled, 0, 1);
        maskCtx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        maskCtx.drawImage(faded, 0, 0);
      }
    }

    if (secondaryActive && faded) {
      const size = faded.width;
      const uv00 = goboProjectUv(p00.x, p00.y, p00.z, gobo.secondary);
      const uv10 = goboProjectUv(p10.x, p10.y, p10.z, gobo.secondary);
      const uv01 = goboProjectUv(p01.x, p01.y, p01.z, gobo.secondary);
      const m = solveAffine2x3(
        [uv00[0] * size, uv00[1] * size],
        [uv10[0] * size, uv10[1] * size],
        [uv01[0] * size, uv01[1] * size],
        LIGHTMAP_W,
        LIGHTMAP_H,
      );
      if (m) {
        const blurPx = goboSoftToBlurPx(gobo.soft2);
        if (this.supportsFilter) {
          maskCtx.filter = blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : "none";
        }
        maskCtx.globalCompositeOperation = "lighten";
        maskCtx.globalAlpha = clamp(gobo.opacity2 * gobo.enabled2, 0, 1);
        maskCtx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        maskCtx.drawImage(faded, 0, 0);
      }
    }

    maskCtx.setTransform(1, 0, 0, 1, 0, 0);
    maskCtx.globalCompositeOperation = "source-over";
    maskCtx.globalAlpha = 1;
    if (this.supportsFilter) maskCtx.filter = "none";

    const maskData = maskCtx.getImageData(0, 0, LIGHTMAP_W, LIGHTMAP_H).data;
    const outData = this.lightImageData.data;
    const lut = this.lut;

    if (!cloudActive) {
      const total = LIGHTMAP_W * LIGHTMAP_H;
      for (let i = 0; i < total; i++) {
        const p = i * 4;
        const lutOffset = maskData[p + 1] * 3;
        outData[p] = lut[lutOffset];
        outData[p + 1] = lut[lutOffset + 1];
        outData[p + 2] = lut[lutOffset + 2];
        outData[p + 3] = 255;
      }
    } else {
      const dxX = (p10.x - p00.x) / LIGHTMAP_W;
      const dxZ = (p10.z - p00.z) / LIGHTMAP_W;
      const dyX = (p01.x - p00.x) / LIGHTMAP_H;
      const dyZ = (p01.z - p00.z) / LIGHTMAP_H;
      const dirY = Math.max(gobo.primary.dir.y || 1, 0.1);
      const shiftX = (gobo.primary.dir.x / dirY) * planeY;
      const shiftZ = (gobo.primary.dir.z / dirY) * planeY;
      const cX = gobo.cloud.x;
      const cY = gobo.cloud.y;
      const cLead = gobo.cloud.z;
      const cTrail = gobo.cloud.w;
      const cSoft = gobo.cloudShape.x;
      const cPhase = gobo.cloudShape.y;
      const cStrength = gobo.cloudShape.z;
      const cTarget = gobo.cloudShape.w * gobo.enabled;
      for (let y = 0; y < LIGHTMAP_H; y++) {
        const rowX = p00.x + (y + 0.5) * dyX - shiftX;
        const rowZ = p00.z + (y + 0.5) * dyZ - shiftZ;
        const rowOff = y * LIGHTMAP_W * 4;
        for (let x = 0; x < LIGHTMAP_W; x++) {
          const p = rowOff + x * 4;
          const fx = rowX + (x + 0.5) * dxX;
          const fz = rowZ + (x + 0.5) * dxZ;
          const along = fx * cX + fz * cY;
          const across = fz * cX - fx * cY;
          const edge =
            along +
            Math.sin(across * 1.3 + cPhase) * cSoft * 0.45 +
            Math.sin(across * 3.1 - cPhase * 1.7) * cSoft * 0.2;
          const cover =
            (1 - smoothstep(cLead - cSoft, cLead + cSoft, edge)) *
            smoothstep(cTrail - cSoft, cTrail + cSoft, edge);
          const leaves = maskData[p + 1] / 255;
          const mixT = cover * cStrength;
          const veil = clamp(leaves + (cTarget - leaves) * mixT, 0, 1);
          const lutOffset = Math.round(veil * 255) * 3;
          outData[p] = lut[lutOffset];
          outData[p + 1] = lut[lutOffset + 1];
          outData[p + 2] = lut[lutOffset + 2];
          outData[p + 3] = 255;
        }
      }
    }

    this.lightmapCtx.putImageData(this.lightImageData, 0, 0);
    this.hasLightmap = true;
    if (notify) {
      for (const listener of this.subscribers) listener(this);
    }
  }

  paintCardCanvas(cardCanvas, tlEl, trEl, blEl) {
    if (!cardCanvas || !tlEl || !trEl || !blEl) return;
    const ctx = cardCanvas.getContext("2d");
    if (!ctx) return;
    const cw = cardCanvas.width;
    const ch = cardCanvas.height;
    if (!this.hasLightmap || !this.lightmapCanvas) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = this.litColor;
      ctx.fillRect(0, 0, cw, ch);
      return;
    }
    const vpRect = this.scene?.app?.canvas?.getBoundingClientRect?.() ?? {
      left: 0,
      top: 0,
      width: typeof window !== "undefined" ? window.innerWidth : 1,
      height: typeof window !== "undefined" ? window.innerHeight : 1,
    };
    if (!(vpRect.width > 0 && vpRect.height > 0)) return;
    const tl = tlEl.getBoundingClientRect();
    const tr = trEl.getBoundingClientRect();
    const bl = blEl.getBoundingClientRect();
    const scaleX = LIGHTMAP_W / vpRect.width;
    const scaleY = LIGHTMAP_H / vpRect.height;
    const src00 = [(tl.left - vpRect.left) * scaleX, (tl.top - vpRect.top) * scaleY];
    const src10 = [(tr.left - vpRect.left) * scaleX, (tr.top - vpRect.top) * scaleY];
    const src01 = [(bl.left - vpRect.left) * scaleX, (bl.top - vpRect.top) * scaleY];
    const m = solveAffine2x3(src00, src10, src01, cw, ch);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.litColor;
    ctx.fillRect(0, 0, cw, ch);
    if (!m) return;
    ctx.imageSmoothingEnabled = true;
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.drawImage(this.lightmapCanvas, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  dispose() {
    if (this.pendingRepaintRaf !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.pendingRepaintRaf);
      this.pendingRepaintRaf = null;
    }
    if (this.burstRaf !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.burstRaf);
      this.burstRaf = null;
    }
    this.subscribers.clear();
    this.maskCanvas = null;
    this.maskCtx = null;
    this.lightmapCanvas = null;
    this.lightmapCtx = null;
    this.lightImageData = null;
    this.hasLightmap = false;
  }
}
