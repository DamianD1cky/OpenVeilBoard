import type { CainBlasphemyId } from "../domain/cainIdCard.ts";

export const CAIN_SPECIMEN_MANUAL_DURATION_MS = 1800;

export interface CainSpecimenSpec {
  id: CainBlasphemyId;
  accent: string;
  secondary: string;
  glow: string;
  scale: number;
  offsetX: number;
  offsetY: number;
  depthScale: number;
}

export interface CainSpecimenRenderInput {
  blasphemyId: CainBlasphemyId;
  timeSec: number;
  activity: number;
  tiltX: number;
  tiltY: number;
  accent?: string;
  image: CanvasImageSource | null;
  imageWidth: number;
  imageHeight: number;
}

interface ArtRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SpecimenDrawContext {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  unit: number;
  time: number;
  act: number;
  tx: number;
  ty: number;
  spec: CainSpecimenSpec;
  accent: string;
  image: CanvasImageSource | null;
  imgW: number;
  imgH: number;
  art: ArtRect;
}

const FULL_TURN = Math.PI * 2;
const CHAMBER_BG = "#040507";
const INK_WHITE = "#f8f4e8";
const INK_BLACK = "#050608";

export const CAIN_CLASSIC_SPECIMEN_SPECS: Readonly<
  Record<CainBlasphemyId, CainSpecimenSpec>
> = {
  tension: {
    id: "tension",
    accent: "#ef1f28",
    secondary: "#ff6959",
    glow: "rgba(239, 31, 40, 0.24)",
    scale: 1.03,
    offsetX: 0,
    offsetY: 0.01,
    depthScale: 1.0,
  },
  ardence: {
    id: "ardence",
    accent: "#ff3b1f",
    secondary: "#ff9b3d",
    glow: "rgba(255, 62, 24, 0.28)",
    scale: 1.04,
    offsetX: -0.02,
    offsetY: 0.055,
    depthScale: 1.0,
  },
  flux: {
    id: "flux",
    accent: "#e61922",
    secondary: "#ff6c5e",
    glow: "rgba(230, 25, 34, 0.24)",
    scale: 0.96,
    offsetX: 0,
    offsetY: 0.005,
    depthScale: 1.0,
  },
  vector: {
    id: "vector",
    accent: "#f59b14",
    secondary: "#ffe08a",
    glow: "rgba(245, 155, 20, 0.24)",
    scale: 1.02,
    offsetX: 0,
    offsetY: 0.01,
    depthScale: 1.05,
  },
  gate: {
    id: "gate",
    accent: "#f59b14",
    secondary: "#ffd369",
    glow: "rgba(245, 155, 20, 0.26)",
    scale: 1.02,
    offsetX: 0,
    offsetY: 0.01,
    depthScale: 1.25,
  },
  smother: {
    id: "smother",
    accent: "#f59b14",
    secondary: "#ffc864",
    glow: "rgba(245, 155, 20, 0.2)",
    scale: 0.98,
    offsetX: 0,
    offsetY: 0.01,
    depthScale: 1.0,
  },
  whisper: {
    id: "whisper",
    accent: "#2780ff",
    secondary: "#7ec4ff",
    glow: "rgba(39, 128, 255, 0.26)",
    scale: 1.03,
    offsetX: 0,
    offsetY: 0.015,
    depthScale: 1.05,
  },
  edit: {
    id: "edit",
    accent: "#2780ff",
    secondary: "#8fd4ff",
    glow: "rgba(39, 128, 255, 0.24)",
    scale: 1.05,
    offsetX: 0,
    offsetY: 0.01,
    depthScale: 1.15,
  },
  bind: {
    id: "bind",
    accent: "#2780ff",
    secondary: "#79beff",
    glow: "rgba(39, 128, 255, 0.24)",
    scale: 1.04,
    offsetX: 0,
    offsetY: 0.02,
    depthScale: 1.05,
  },
  palace: {
    id: "palace",
    accent: "#a642f5",
    secondary: "#ddb0ff",
    glow: "rgba(166, 66, 245, 0.26)",
    scale: 0.99,
    offsetX: 0,
    offsetY: 0.01,
    depthScale: 1.15,
  },
  jaunt: {
    id: "jaunt",
    accent: "#a642f5",
    secondary: "#dfadff",
    glow: "rgba(166, 66, 245, 0.26)",
    scale: 1.05,
    offsetX: 0,
    offsetY: 0.015,
    depthScale: 1.1,
  },
  sympathy: {
    id: "sympathy",
    accent: "#a642f5",
    secondary: "#e2b8ff",
    glow: "rgba(166, 66, 245, 0.25)",
    scale: 0.99,
    offsetX: -0.01,
    offsetY: 0.01,
    depthScale: 1.05,
  },
  tongue: {
    id: "tongue",
    accent: "#ef1f28",
    secondary: "#ff7266",
    glow: "rgba(239, 31, 40, 0.28)",
    scale: 1.05,
    offsetX: -0.01,
    offsetY: 0.015,
    depthScale: 1.12,
  },
  track: {
    id: "track",
    accent: "#f59b14",
    secondary: "#ffd87a",
    glow: "rgba(245, 155, 20, 0.26)",
    scale: 1.04,
    offsetX: 0,
    offsetY: 0.015,
    depthScale: 1.08,
  },
  wire: {
    id: "wire",
    accent: "#2780ff",
    secondary: "#8ad0ff",
    glow: "rgba(39, 128, 255, 0.26)",
    scale: 1.04,
    offsetX: 0,
    offsetY: 0.01,
    depthScale: 1.1,
  },
  mother: {
    id: "mother",
    accent: "#a642f5",
    secondary: "#e0b0ff",
    glow: "rgba(166, 66, 245, 0.28)",
    scale: 1.06,
    offsetX: 0.01,
    offsetY: 0.015,
    depthScale: 1.14,
  },
} as const;

export function getCainClassicSpecimenSpec(
  id: CainBlasphemyId,
): CainSpecimenSpec {
  return CAIN_CLASSIC_SPECIMEN_SPECS[id] ?? CAIN_CLASSIC_SPECIMEN_SPECS.tension;
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function computeArtRect(
  viewW: number,
  viewH: number,
  imgW: number,
  imgH: number,
  spec: CainSpecimenSpec,
): ArtRect {
  const safeImgW = imgW > 0 ? imgW : 900;
  const safeImgH = imgH > 0 ? imgH : 1400;
  const padX = viewW * 0.94;
  const padY = viewH * 0.94;
  const fit = Math.min(padX / safeImgW, padY / safeImgH) * spec.scale;
  const w = safeImgW * fit;
  const h = safeImgH * fit;
  return {
    x: (viewW - w) * 0.5 + viewW * spec.offsetX,
    y: (viewH - h) * 0.5 + viewH * spec.offsetY,
    w,
    h,
  };
}

function artX(d: SpecimenDrawContext, normX: number): number {
  return d.art.x + d.art.w * normX;
}

function artY(d: SpecimenDrawContext, normY: number): number {
  return d.art.y + d.art.h * normY;
}

function parallax(
  d: SpecimenDrawContext,
  depth: number,
): { dx: number; dy: number } {
  const amp = d.unit * 0.052 * d.spec.depthScale * (0.18 + 0.82 * d.act);
  return {
    dx: d.tx * amp * depth,
    dy: d.ty * amp * depth * 0.78,
  };
}

function drawArtRectSlice(
  d: SpecimenDrawContext,
  sxNorm: number,
  syNorm: number,
  swNorm: number,
  shNorm: number,
  dx = 0,
  dy = 0,
  opts?: {
    alpha?: number;
    scale?: number;
    rotate?: number;
    pivotNormX?: number;
    pivotNormY?: number;
    filter?: string;
  },
): void {
  if (!d.image || d.imgW <= 0 || d.imgH <= 0) return;
  const { ctx, art, imgW, imgH } = d;
  const sx = clamp(sxNorm) * imgW;
  const sy = clamp(syNorm) * imgH;
  const sw = clamp(swNorm, 0, 1 - clamp(sxNorm)) * imgW;
  const sh = clamp(shNorm, 0, 1 - clamp(syNorm)) * imgH;
  if (sw <= 0.5 || sh <= 0.5) return;

  const destX = art.x + sxNorm * art.w;
  const destY = art.y + syNorm * art.h;
  const destW = swNorm * art.w;
  const destH = shNorm * art.h;

  ctx.save();
  if (opts?.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
  if (opts?.filter && "filter" in ctx) {
    ctx.filter = opts.filter;
  }
  const pivotX =
    opts?.pivotNormX !== undefined ? artX(d, opts.pivotNormX) : destX + destW * 0.5;
  const pivotY =
    opts?.pivotNormY !== undefined ? artY(d, opts.pivotNormY) : destY + destH * 0.5;
  ctx.translate(pivotX + dx, pivotY + dy);
  if (opts?.rotate) ctx.rotate(opts.rotate);
  if (opts?.scale && opts.scale !== 1) ctx.scale(opts.scale, opts.scale);
  ctx.translate(-pivotX, -pivotY);
  ctx.drawImage(d.image, sx, sy, sw, sh, destX, destY, destW, destH);
  ctx.restore();
}

function drawArtFull(
  d: SpecimenDrawContext,
  dx = 0,
  dy = 0,
  opts?: {
    alpha?: number;
    scale?: number;
    rotate?: number;
    pivotNormX?: number;
    pivotNormY?: number;
    filter?: string;
    clipPolygon?: readonly number[];
  },
): void {
  if (!d.image || d.imgW <= 0 || d.imgH <= 0) return;
  const { ctx, art } = d;
  ctx.save();
  if (opts?.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
  if (opts?.filter && "filter" in ctx) {
    ctx.filter = opts.filter;
  }
  const pivotX =
    opts?.pivotNormX !== undefined ? artX(d, opts.pivotNormX) : art.x + art.w * 0.5;
  const pivotY =
    opts?.pivotNormY !== undefined ? artY(d, opts.pivotNormY) : art.y + art.h * 0.5;
  ctx.translate(pivotX + dx, pivotY + dy);
  if (opts?.rotate) ctx.rotate(opts.rotate);
  if (opts?.scale && opts.scale !== 1) ctx.scale(opts.scale, opts.scale);
  ctx.translate(-pivotX, -pivotY);
  if (opts?.clipPolygon && opts.clipPolygon.length >= 6) {
    ctx.beginPath();
    ctx.moveTo(artX(d, opts.clipPolygon[0]!), artY(d, opts.clipPolygon[1]!));
    for (let index = 2; index < opts.clipPolygon.length; index += 2) {
      ctx.lineTo(artX(d, opts.clipPolygon[index]!), artY(d, opts.clipPolygon[index + 1]!));
    }
    ctx.closePath();
    ctx.clip();
  }
  ctx.drawImage(d.image, 0, 0, d.imgW, d.imgH, art.x, art.y, art.w, art.h);
  ctx.restore();
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  points: readonly number[],
  fillStyle?: string,
  strokeStyle?: string,
  lineWidth = 1,
): void {
  if (points.length < 6) return;
  ctx.beginPath();
  ctx.moveTo(points[0]!, points[1]!);
  for (let index = 2; index < points.length; index += 2) {
    ctx.lineTo(points[index]!, points[index + 1]!);
  }
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  if (strokeStyle) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawChamberBackdrop(d: SpecimenDrawContext): void {
  const { ctx, w, h, tx, ty, act, spec } = d;
  ctx.fillStyle = CHAMBER_BG;
  ctx.fillRect(0, 0, w, h);

  const gx = w * (0.5 - tx * 0.18 * (0.25 + 0.75 * act));
  const gy = h * (0.46 - ty * 0.14 * (0.25 + 0.75 * act));
  const rad = Math.max(w, h) * (0.68 + act * 0.14);
  const glowGrad = ctx.createRadialGradient(gx, gy, rad * 0.04, gx, gy, rad);
  glowGrad.addColorStop(0, spec.glow);
  glowGrad.addColorStop(0.56, "rgba(10, 11, 16, 0.36)");
  glowGrad.addColorStop(1, "rgba(4, 5, 7, 0)");
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, w, h);

  if (act > 0.01) {
    ctx.save();
    ctx.globalAlpha = 0.08 * act;
    ctx.strokeStyle = spec.accent;
    ctx.lineWidth = Math.max(0.7, d.unit * 0.004);
    const shiftX = -tx * d.unit * 0.035;
    const shiftY = -ty * d.unit * 0.035;
    const step = d.unit * 0.16;
    ctx.beginPath();
    for (let x = ((shiftX % step) + step) % step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = ((shiftY % step) + step) % step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function drawChamberGlassFinish(d: SpecimenDrawContext): void {
  const { ctx, w, h, tx, ty, act, unit } = d;

  const vig = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    Math.min(w, h) * 0.32,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72,
  );
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, "rgba(0,0,0,0.44)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  const sweepCenter = w * (0.18 + (tx * 0.42 + ty * 0.16) + act * 0.12);
  const sweepWidth = w * 0.48;
  const sheen = ctx.createLinearGradient(
    sweepCenter - sweepWidth,
    0,
    sweepCenter + sweepWidth,
    h * 0.72,
  );
  const peak = 0.055 + act * 0.12;
  sheen.addColorStop(0, "rgba(255,255,255,0)");
  sheen.addColorStop(0.45, `rgba(255,255,255,${(peak * 0.4).toFixed(3)})`);
  sheen.addColorStop(0.5, `rgba(255,255,255,${peak.toFixed(3)})`);
  sheen.addColorStop(0.56, `rgba(255,255,255,${(peak * 0.28).toFixed(3)})`);
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.07 + act * 0.09).toFixed(3)})`;
  ctx.lineWidth = Math.max(1, unit * 0.008);
  const inset = ctx.lineWidth * 0.5;
  ctx.strokeRect(inset, inset, w - ctx.lineWidth, h - ctx.lineWidth);
  ctx.restore();
}

function drawTension(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.65);
  const mid = parallax(d, -0.15);
  const helmet = parallax(d, 0.42);
  const visor = parallax(d, 0.98);

  ctx.save();
  ctx.strokeStyle = d.accent;
  ctx.lineWidth = Math.max(1.1, unit * 0.01);
  for (let index = 0; index < 6; index++) {
    const phase = time * (0.9 + index * 0.17) + index * 1.3;
    const px =
      artX(d, [0.78, 0.88, 0.12, 0.86, 0.15, 0.72][index]!) +
      far.dx +
      Math.cos(phase) * unit * 0.025 * act;
    const py =
      artY(d, [0.1, 0.34, 0.74, 0.62, 0.9, 0.92][index]!) +
      far.dy +
      Math.sin(phase * 1.2) * unit * 0.03 * act;
    const size = unit * (0.045 + (index % 3) * 0.016);
    ctx.save();
    ctx.globalAlpha = 0.25 + act * 0.38;
    ctx.translate(px, py);
    ctx.rotate(phase * 0.35);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.quadraticCurveTo(size * 0.85, -size * 0.35, size * 0.55, size * 0.45);
    ctx.quadraticCurveTo(0, size * 0.9, -size * 0.65, size * 0.35);
    ctx.quadraticCurveTo(-size * 0.85, -size * 0.45, 0, -size);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  const faceClip = [
    0.31, 0.43,
    0.66, 0.39,
    0.69, 0.68,
    0.50, 0.78,
    0.39, 0.76,
    0.31, 0.52,
  ];
  drawArtFull(d, helmet.dx, helmet.dy, {
    scale: 1 + act * 0.015,
  });

  if (act > 0.02) {
    ctx.save();
    ctx.translate(helmet.dx, helmet.dy);
    const cavityPts = faceClip.map((coord, idx) =>
      idx % 2 === 0 ? artX(d, coord) : artY(d, coord),
    );
    drawPolygon(ctx, cavityPts, `rgba(4, 5, 7, ${(0.88 * act).toFixed(3)})`);
    ctx.restore();
  }

  drawArtFull(d, mid.dx, mid.dy + Math.sin(time * 2.1) * unit * 0.006 * act, {
    clipPolygon: faceClip,
    scale: 1 - act * 0.012,
    pivotNormX: 0.48,
    pivotNormY: 0.58,
  });

  const visorClip = [
    0.03, 0.39,
    0.34, 0.47,
    0.42, 0.78,
    0.16, 0.75,
    0.04, 0.56,
  ];
  if (act > 0.02) {
    ctx.save();
    ctx.translate(helmet.dx, helmet.dy);
    const visorVoid = visorClip.map((coord, idx) =>
      idx % 2 === 0 ? artX(d, coord) : artY(d, coord),
    );
    drawPolygon(ctx, visorVoid, `rgba(4, 5, 7, ${(0.92 * act).toFixed(3)})`);
    ctx.restore();
  }
  const floatX = -unit * 0.024 * act * (0.65 + 0.35 * Math.sin(time * 2.2));
  const floatY = unit * 0.012 * act * Math.cos(time * 1.8);
  drawArtFull(d, visor.dx + floatX, visor.dy + floatY, {
    clipPolygon: visorClip,
    rotate: -0.028 * act,
    pivotNormX: 0.24,
    pivotNormY: 0.58,
  });

  const sweep = (time * 0.78) % 1;
  ctx.save();
  ctx.translate(visor.dx * 1.15, visor.dy * 1.15);
  for (let facet = 0; facet < 3; facet++) {
    const progress = (sweep + facet * 0.33) % 1;
    const alpha = Math.sin(progress * Math.PI) * (0.14 + act * 0.55);
    if (alpha <= 0.01) continue;
    const offset = (progress - 0.5) * d.h * 0.95;
    const yBase = d.h * 0.48 + offset;
    const poly = [
      -d.w * 0.12,
      yBase - d.h * 0.09,
      d.w * 1.12,
      yBase - d.h * 0.25,
      d.w * 1.12,
      yBase - d.h * 0.17,
      -d.w * 0.12,
      yBase + d.h * 0.01,
    ];
    ctx.globalAlpha = alpha * 0.35;
    drawPolygon(ctx, poly, facet === 1 ? INK_WHITE : d.accent);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = facet === 0 ? INK_WHITE : d.spec.secondary;
    ctx.lineWidth = Math.max(1, unit * (facet === 0 ? 0.012 : 0.008));
    ctx.beginPath();
    ctx.moveTo(poly[0]!, poly[1]!);
    ctx.lineTo(poly[2]!, poly[3]!);
    ctx.stroke();
  }
  ctx.restore();
}

function drawArdence(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, art } = d;
  const far = parallax(d, -0.58);
  const mid = parallax(d, 0.14);
  const near = parallax(d, 0.88);

  ctx.save();
  const heatGrad = ctx.createRadialGradient(
    artX(d, 0.54) + far.dx,
    artY(d, 0.34) + far.dy,
    unit * 0.06,
    artX(d, 0.54) + far.dx,
    artY(d, 0.32) + far.dy,
    art.h * 0.58,
  );
  heatGrad.addColorStop(0, `rgba(255, 68, 22, ${(0.24 + act * 0.24).toFixed(3)})`);
  heatGrad.addColorStop(0.55, `rgba(180, 18, 12, ${(0.12 + act * 0.14).toFixed(3)})`);
  heatGrad.addColorStop(1, "rgba(4, 5, 7, 0)");
  ctx.fillStyle = heatGrad;
  ctx.fillRect(0, 0, d.w, d.h);
  ctx.restore();

  const bandCount = 6;
  for (let band = 0; band < bandCount; band++) {
    const sy0 = 0.08 + (band / bandCount) * 0.45;
    const sh = 0.45 / bandCount + 0.015;
    const heightRatio = 1 - band / bandCount;
    const sway =
      Math.sin(time * (4.2 + band * 0.45) + band * 1.1) *
      unit *
      0.024 *
      heightRatio *
      act;
    const lift = -unit * 0.018 * heightRatio * act * (0.5 + 0.5 * Math.sin(time * 3.1 + band));
    const bandParallax = parallax(d, 0.22 + heightRatio * 0.36);
    drawArtRectSlice(
      d,
      0,
      sy0,
      1,
      sh,
      bandParallax.dx + sway,
      bandParallax.dy + lift,
    );
  }

  ctx.save();
  const topFadeY0 = artY(d, 0.07);
  const topFadeY1 = artY(d, 0.205);
  const topFade = ctx.createLinearGradient(0, topFadeY0, 0, topFadeY1);
  topFade.addColorStop(0, CHAMBER_BG);
  topFade.addColorStop(0.36, "rgba(4, 5, 7, 0.82)");
  topFade.addColorStop(1, "rgba(4, 5, 7, 0)");
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, d.w, topFadeY1);

  const rightFadeX0 = artX(d, 0.84);
  const rightFadeX1 = artX(d, 0.97);
  const rightFade = ctx.createLinearGradient(rightFadeX0, 0, rightFadeX1, 0);
  rightFade.addColorStop(0, "rgba(4, 5, 7, 0)");
  rightFade.addColorStop(0.75, "rgba(4, 5, 7, 0.85)");
  rightFade.addColorStop(1, CHAMBER_BG);
  ctx.fillStyle = rightFade;
  ctx.fillRect(rightFadeX0, 0, d.w - rightFadeX0, artY(d, 0.52));
  ctx.restore();

  ctx.save();
  ctx.translate(near.dx * 0.62, near.dy * 0.55);
  const flameSpecs = [
    { x: 0.18, y: 0.30, w: 0.11, h: 0.25, lean: -0.14, freq: 4.3, seed: 0.4 },
    { x: 0.27, y: 0.28, w: 0.12, h: 0.31, lean: -0.11, freq: 5.1, seed: 1.7 },
    { x: 0.38, y: 0.27, w: 0.14, h: 0.34, lean: -0.06, freq: 4.7, seed: 2.9 },
    { x: 0.50, y: 0.26, w: 0.15, h: 0.37, lean: -0.03, freq: 5.6, seed: 4.1 },
    { x: 0.62, y: 0.27, w: 0.14, h: 0.33, lean: 0.01, freq: 4.9, seed: 5.2 },
    { x: 0.74, y: 0.29, w: 0.13, h: 0.28, lean: 0.06, freq: 5.4, seed: 0.9 },
    { x: 0.84, y: 0.33, w: 0.11, h: 0.23, lean: 0.11, freq: 4.5, seed: 3.3 },
  ] as const;

  for (let index = 0; index < flameSpecs.length; index++) {
    const flame = flameSpecs[index]!;
    const phase = time * flame.freq + flame.seed;
    const baseX = artX(d, flame.x);
    const baseY = artY(d, flame.y);
    const reach =
      art.h * (flame.h + Math.sin(phase) * 0.048 * (0.28 + 0.72 * act));
    const bendMid =
      art.w * (flame.lean * 0.55 + Math.cos(phase * 0.85) * 0.04 * (0.25 + 0.75 * act));
    const tipX =
      baseX +
      art.w * (flame.lean + Math.sin(phase * 1.1) * 0.065 * (0.25 + 0.75 * act));
    const tipY = baseY - reach;
    const halfW = art.w * flame.w * 0.58;

    ctx.beginPath();
    ctx.moveTo(baseX - halfW, baseY + art.h * 0.06);
    ctx.bezierCurveTo(
      baseX - halfW * 1.05 + bendMid * 0.4,
      baseY - reach * 0.28,
      baseX - halfW * 0.25 + bendMid * 1.25,
      baseY - reach * 0.68,
      tipX,
      tipY,
    );
    ctx.bezierCurveTo(
      baseX + halfW * 0.35 + bendMid * 0.85,
      baseY - reach * 0.62,
      baseX + halfW * 0.95 + bendMid * 0.25,
      baseY - reach * 0.24,
      baseX + halfW,
      baseY + art.h * 0.06,
    );
    ctx.closePath();

    const flameGrad = ctx.createLinearGradient(baseX, baseY + art.h * 0.05, tipX, tipY);
    flameGrad.addColorStop(0, "rgba(255, 76, 16, 0)");
    flameGrad.addColorStop(0.24, "rgba(255, 58, 18, 0.92)");
    flameGrad.addColorStop(0.62, "rgba(236, 26, 14, 0.95)");
    flameGrad.addColorStop(0.88, "rgba(255, 62, 16, 0.68)");
    flameGrad.addColorStop(1, "rgba(255, 118, 32, 0)");
    ctx.fillStyle = flameGrad;
    ctx.fill();

    ctx.strokeStyle =
      index % 3 === 1 ? "rgba(255, 182, 74, 0.48)" : "rgba(18, 4, 4, 0.58)";
    ctx.lineWidth = Math.max(0.85, unit * 0.0065);
    ctx.beginPath();
    ctx.moveTo(baseX + halfW * 0.12, baseY + art.h * 0.04);
    ctx.bezierCurveTo(
      baseX + bendMid * 0.65,
      baseY - reach * 0.36,
      baseX + bendMid * 1.1,
      baseY - reach * 0.72,
      tipX,
      tipY + reach * 0.08,
    );
    ctx.stroke();
  }
  ctx.restore();

  drawArtRectSlice(d, 0, 0.485, 1, 0.515, mid.dx, mid.dy);

  if (act > 0.02) {
    const flicker = 0.65 + 0.35 * Math.sin(time * 9.5) * Math.cos(time * 5.2);
    ctx.save();
    const faceGlow = ctx.createRadialGradient(
      artX(d, 0.52) + mid.dx,
      artY(d, 0.56) + mid.dy,
      unit * 0.03,
      artX(d, 0.54) + mid.dx,
      artY(d, 0.68) + mid.dy,
      art.w * 0.36,
    );
    faceGlow.addColorStop(0, `rgba(255, 126, 42, ${(0.24 * act * flicker).toFixed(3)})`);
    faceGlow.addColorStop(1, "rgba(255, 68, 22, 0)");
    ctx.fillStyle = faceGlow;
    ctx.fillRect(artX(d, 0.25), artY(d, 0.48), art.w * 0.65, art.h * 0.42);
    ctx.restore();
  }

  ctx.save();
  ctx.translate(near.dx, near.dy);
  for (let spark = 0; spark < 12; spark++) {
    const progress = (time * (0.48 + (spark % 4) * 0.14) + spark * 0.19) % 1;
    const sx =
      artX(d, 0.16 + ((spark * 37) % 68) / 100) +
      Math.sin(time * 3.4 + spark * 2.1) * unit * 0.04;
    const sy = artY(d, 0.52 - progress * 0.54);
    const radius = unit * (0.008 + (spark % 3) * 0.005) * (1 - progress * 0.5);
    ctx.globalAlpha = Math.sin(progress * Math.PI) * (0.28 + act * 0.72);
    ctx.fillStyle = spark % 3 === 0 ? "#fff3c8" : d.spec.secondary;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();
}

function drawFlux(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, art } = d;
  const far = parallax(d, -0.68);
  const mid = parallax(d, 0.15);
  const near = parallax(d, 0.92);

  ctx.save();
  const dialX = artX(d, 0.5) + far.dx;
  const dialY = artY(d, 0.45) + far.dy;
  const dialR = Math.min(d.w * 0.45, art.h * 0.34);
  ctx.translate(dialX, dialY);
  ctx.rotate(-time * 0.45 * act);
  ctx.strokeStyle = `rgba(230, 25, 34, ${(0.18 + act * 0.3).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.8, unit * 0.006);
  ctx.beginPath();
  ctx.arc(0, 0, dialR, 0, FULL_TURN);
  ctx.stroke();
  for (let tick = 0; tick < 24; tick++) {
    const angle = (tick / 24) * FULL_TURN;
    const inner = tick % 2 === 0 ? dialR * 0.87 : dialR * 0.93;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * dialR, Math.sin(angle) * dialR);
    ctx.stroke();
  }
  ctx.restore();

  drawArtFull(d, mid.dx, mid.dy);

  const bob = Math.sin(time * 2.4) * unit * 0.022 * act;
  if (act > 0.02) {
    ctx.save();
    ctx.translate(mid.dx, mid.dy);
    ctx.fillStyle = CHAMBER_BG;
    ctx.fillRect(artX(d, 0.34), artY(d, 0.12), art.w * 0.33, art.h * 0.225);
    ctx.fillRect(artX(d, 0.33), artY(d, 0.535), art.w * 0.35, art.h * 0.115);
    ctx.restore();

    drawArtRectSlice(d, 0.34, 0.12, 0.33, 0.225, mid.dx + far.dx * 0.15, mid.dy - bob);
    drawArtRectSlice(d, 0.33, 0.535, 0.35, 0.115, mid.dx + far.dx * 0.15, mid.dy + bob);
  }

  const drawClockHands = (cx: number, cy: number, radius: number, speed: number, color: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1.1, unit * 0.009);
    const minAngle = -time * speed - Math.PI * 0.5;
    const hrAngle = -time * (speed * 0.18) - Math.PI * 0.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(minAngle) * radius, Math.sin(minAngle) * radius);
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(hrAngle) * radius * 0.62, Math.sin(hrAngle) * radius * 0.62);
    ctx.stroke();
    ctx.restore();
  };
  if (act > 0.02) {
    drawClockHands(
      artX(d, 0.518) + mid.dx,
      artY(d, 0.185) + mid.dy - bob,
      art.w * 0.052,
      7.2,
      "#ff2630",
    );
    drawClockHands(
      artX(d, 0.51) + mid.dx,
      artY(d, 0.726) + mid.dy,
      art.w * 0.045,
      4.4,
      INK_WHITE,
    );
  }

  ctx.save();
  ctx.translate(near.dx * 0.55, near.dy * 0.55);
  for (let drop = 0; drop < 14; drop++) {
    const progress = (time * (0.62 + (drop % 4) * 0.16) + drop * 0.13) % 1;
    const isBottomDrip = drop >= 9;
    const px = isBottomDrip
      ? artX(d, [0.37, 0.58, 0.67, 0.38, 0.59][drop - 9]!)
      : artX(d, 0.495 + Math.sin(drop * 2.3 + time * 4) * 0.032);
    const py = isBottomDrip
      ? artY(d, 0.99 - progress * 0.19)
      : artY(d, 0.66 - progress * 0.33);
    const rad = unit * (0.008 + (drop % 3) * 0.0045);
    ctx.globalAlpha = Math.sin(progress * Math.PI) * (0.25 + act * 0.75);
    ctx.fillStyle = drop % 4 === 0 ? "#ff8b80" : "#ff1f2b";
    ctx.beginPath();
    ctx.ellipse(px, py, rad * 0.85, rad * 1.65, 0, 0, FULL_TURN);
    ctx.fill();
  }

  ctx.globalAlpha = 0.12 + act * 0.28;
  ctx.strokeStyle = INK_WHITE;
  ctx.lineWidth = Math.max(1.2, unit * 0.011);
  const glintShift = d.tx * art.w * 0.08;
  ctx.beginPath();
  ctx.arc(artX(d, 0.5) + glintShift, artY(d, 0.24), art.w * 0.34, Math.PI * 0.92, Math.PI * 1.24);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(artX(d, 0.5) + glintShift, artY(d, 0.68), art.w * 0.34, Math.PI * 0.82, Math.PI * 1.12);
  ctx.stroke();
  ctx.restore();
}

function drawVector(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, art } = d;
  const far = parallax(d, -0.62);
  const mid = parallax(d, 0.15);
  const near = parallax(d, 1.0);

  const cycle = (time * 0.85) % 1;
  const pullback =
    cycle < 0.32 ? -smoothstep(0, 0.32, cycle) * 0.45 : 0;
  const lunge =
    cycle >= 0.32 && cycle < 0.52
      ? -0.45 + smoothstep(0.32, 0.52, cycle) * 1.45
      : cycle >= 0.52
        ? 1.0 * (1 - smoothstep(0.52, 0.95, cycle))
        : pullback;
  const burstFlash =
    cycle >= 0.36 && cycle < 0.65
      ? Math.sin(((cycle - 0.36) / 0.29) * Math.PI) * act
      : 0;

  ctx.save();
  ctx.translate(far.dx, far.dy);
  ctx.strokeStyle = `rgba(245, 155, 20, ${(0.14 + act * 0.28 + burstFlash * 0.25).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.7, unit * 0.005);
  for (let line = 0; line < 7; line++) {
    const lx = artX(d, 0.14 + line * 0.12);
    const stretch = (1 + burstFlash * 0.55) * d.h * 0.34;
    const ly = (time * 180 * act + line * 49) % d.h;
    ctx.beginPath();
    ctx.moveTo(lx, ly - stretch * 0.5);
    ctx.lineTo(lx, ly + stretch * 0.5);
    ctx.stroke();
  }
  const stars = [
    [0.29, 0.38, 1.0],
    [0.72, 0.28, 0.95],
    [0.18, 0.2, 0.55],
    [0.84, 0.66, 0.55],
  ] as const;
  for (let index = 0; index < stars.length; index++) {
    const [sx, sy, sizeMul] = stars[index]!;
    const pulse = 0.72 + 0.35 * Math.sin(time * 5.2 + index * 1.9) * act + burstFlash * 0.5;
    const px = artX(d, sx);
    const py = artY(d, sy);
    const arm = unit * 0.055 * sizeMul * pulse;
    ctx.strokeStyle = index < 2 ? INK_WHITE : d.spec.secondary;
    ctx.globalAlpha = 0.35 + act * 0.65;
    ctx.lineWidth = Math.max(0.9, unit * 0.007);
    ctx.beginPath();
    ctx.moveTo(px - arm, py);
    ctx.lineTo(px + arm, py);
    ctx.moveTo(px, py - arm * 1.45);
    ctx.lineTo(px, py + arm * 1.45);
    ctx.stroke();
  }
  ctx.restore();

  const vibX = Math.sin(time * 38) * unit * 0.006 * act;
  drawArtRectSlice(d, 0, 0, 1, 0.43, mid.dx + vibX, mid.dy);
  drawArtRectSlice(d, 0, 0.43, 1, 0.32, mid.dx, mid.dy);
  drawArtRectSlice(d, 0, 0.75, 1, 0.25, mid.dx - vibX * 0.7, mid.dy);

  const angle = Math.atan2(-0.22 * art.h, 1.0 * art.w);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const lungeDist = unit * 0.14 * lunge * act;

  if (act > 0.02) {
    const pierceX = artX(d, 0.62) + near.dx;
    const pierceY = artY(d, 0.5) + near.dy;
    ctx.save();
    for (let ghost = 2; ghost >= 0; ghost--) {
      const lag = lungeDist - ghost * unit * 0.045;
      const gAlpha = (0.18 + burstFlash * 0.45) * (1 - ghost * 0.28);
      ctx.globalAlpha = gAlpha;
      ctx.strokeStyle = ghost === 0 ? INK_WHITE : d.accent;
      ctx.lineWidth = Math.max(1.4, unit * (0.014 - ghost * 0.003));
      const x1 = artX(d, 0.04) + near.dx + cosA * lag;
      const y1 = artY(d, 0.64) + near.dy + sinA * lag;
      const x2 = artX(d, 0.96) + near.dx + cosA * lag;
      const y2 = artY(d, 0.435) + near.dy + sinA * lag;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    if (burstFlash > 0.02) {
      const ringR = unit * (0.04 + (1 - burstFlash) * 0.16);
      ctx.save();
      ctx.translate(pierceX, pierceY);
      ctx.rotate(angle);
      ctx.globalAlpha = burstFlash * 0.85;
      ctx.strokeStyle = INK_WHITE;
      ctx.lineWidth = Math.max(1.1, unit * 0.01);
      ctx.beginPath();
      ctx.ellipse(0, 0, ringR * 0.36, ringR, 0, 0, FULL_TURN);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    const tipClip = [0.64, 0.38, 1.0, 0.38, 1.0, 0.56, 0.64, 0.56];
    drawArtFull(d, near.dx + cosA * lungeDist, near.dy + sinA * lungeDist, {
      clipPolygon: tipClip,
    });
    const tailClip = [0.0, 0.54, 0.36, 0.54, 0.36, 0.72, 0.0, 0.72];
    drawArtFull(d, near.dx + cosA * lungeDist, near.dy + sinA * lungeDist, {
      clipPolygon: tailClip,
    });
  }
}

function drawGate(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, art } = d;
  const mid = parallax(d, 0.22);
  const near = parallax(d, 0.96);

  const vpX = artX(d, 0.505);
  const vpY = artY(d, 0.575);
  const partGap = unit * 0.042 * act * (0.78 + 0.22 * Math.sin(time * 1.9));
  const slitHalf = art.w * 0.095 + partGap;

  ctx.save();
  ctx.beginPath();
  ctx.rect(vpX - slitHalf + mid.dx, art.y, slitHalf * 2, art.h);
  ctx.clip();
  const baseW = art.w * 0.26;
  const baseH = art.h * 0.96;
  const tiers = 6;
  const travel = (time * 0.42 * act) % 1;

  ctx.fillStyle = "#030305";
  ctx.fillRect(vpX - slitHalf - unit * 0.05, art.y, (slitHalf + unit * 0.05) * 2, art.h);

  const deepShift = parallax(d, -1.55);
  const outerShift = parallax(d, 0.55);
  ctx.strokeStyle = `rgba(245, 155, 20, ${(0.45 + act * 0.38).toFixed(3)})`;
  ctx.lineWidth = Math.max(1, unit * 0.009);
  const railPairs = [
    [-baseW * 0.42, -baseH * 0.49],
    [baseW * 0.42, -baseH * 0.49],
    [-baseW * 0.42, baseH * 0.49],
    [baseW * 0.42, baseH * 0.49],
  ] as const;
  for (const [rx, ry] of railPairs) {
    ctx.beginPath();
    ctx.moveTo(vpX + rx + outerShift.dx, vpY + ry + outerShift.dy);
    ctx.lineTo(vpX + deepShift.dx, vpY + deepShift.dy);
    ctx.stroke();
  }

  for (let tier = tiers - 1; tier >= 0; tier--) {
    const tNorm = (tier + travel) / tiers;
    const scale = Math.pow(0.14, tNorm);
    const depth = 0.55 - tNorm * 2.1;
    const pShift = parallax(d, depth);
    const fw = baseW * (0.45 + 0.55 * scale);
    const fh = baseH * (0.14 + 0.86 * scale);
    const cx = vpX + pShift.dx;
    const cy = vpY + pShift.dy;
    ctx.globalAlpha = (1 - tNorm * 0.72) * (0.58 + act * 0.42);
    ctx.strokeStyle = tier === 0 ? d.spec.secondary : d.accent;
    ctx.lineWidth = Math.max(0.9, unit * (0.015 * (1 - tNorm * 0.55)));
    ctx.strokeRect(cx - fw * 0.5, cy - fh * 0.5, fw, fh);

    const rungYTop = cy - fh * 0.36;
    const rungYBot = cy + fh * 0.36;
    ctx.beginPath();
    ctx.moveTo(cx - fw * 0.48, rungYTop);
    ctx.lineTo(cx + fw * 0.48, rungYTop);
    ctx.moveTo(cx - fw * 0.48, rungYBot);
    ctx.lineTo(cx + fw * 0.48, rungYBot);
    ctx.stroke();
  }

  ctx.globalAlpha = 0.65 + act * 0.35;
  ctx.strokeStyle = INK_WHITE;
  ctx.lineWidth = Math.max(1, unit * 0.008);
  const starArm = unit * (0.048 + act * 0.025);
  ctx.beginPath();
  ctx.moveTo(vpX + deepShift.dx - starArm, vpY + deepShift.dy);
  ctx.lineTo(vpX + deepShift.dx + starArm, vpY + deepShift.dy);
  ctx.moveTo(vpX + deepShift.dx, vpY + deepShift.dy - starArm * 1.4);
  ctx.lineTo(vpX + deepShift.dx, vpY + deepShift.dy + starArm * 1.4);
  ctx.stroke();
  ctx.restore();

  drawArtRectSlice(d, 0, 0, 0.415, 1, mid.dx - partGap, mid.dy);
  drawArtRectSlice(d, 0.60, 0, 0.40, 1, mid.dx + partGap, mid.dy);

  if (act < 0.99) {
    drawArtRectSlice(d, 0.415, 0, 0.185, 1, mid.dx, mid.dy, {
      alpha: 1 - act * 0.62,
    });
  }

  ctx.save();
  ctx.translate(near.dx, near.dy);
  ctx.strokeStyle = d.accent;
  ctx.lineWidth = Math.max(1.4, unit * 0.015);
  ctx.globalAlpha = 0.35 + act * 0.65;
  const stileHalf = art.w * 0.095 + partGap * 0.85;
  ctx.beginPath();
  ctx.moveTo(vpX - stileHalf, art.y + art.h * 0.01);
  ctx.lineTo(vpX - stileHalf, art.y + art.h * 0.95);
  ctx.moveTo(vpX + stileHalf, art.y + art.h * 0.01);
  ctx.lineTo(vpX + stileHalf, art.y + art.h * 0.95);
  ctx.stroke();
  ctx.restore();
}

function drawSmother(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, art } = d;
  const far = parallax(d, -0.58);
  const mid = parallax(d, 0.18);
  const near = parallax(d, 0.92);

  const loom = 1 + act * (0.045 + 0.025 * Math.sin(time * 1.15));
  drawArtRectSlice(
    d,
    0,
    0,
    1,
    0.355,
    far.dx,
    far.dy + unit * 0.028 * act,
    {
      scale: loom,
      pivotNormX: 0.46,
      pivotNormY: 0.14,
      alpha: 0.88 + act * 0.12,
    },
  );

  const swayAngle = Math.sin(time * 1.1) * 0.055 * act;
  drawArtRectSlice(d, 0, 0.37, 1, 0.63, mid.dx, mid.dy, {
    rotate: swayAngle,
    pivotNormX: 0.76,
    pivotNormY: 0.41,
  });

  if (act > 0.02) {
    const figureClip = [
      0.43, 0.52,
      0.63, 0.52,
      0.63, 0.90,
      0.43, 0.90,
    ];
    const struggleX = Math.sin(time * 2.1 - 0.6) * unit * 0.012 * act;
    const struggleY = Math.cos(time * 1.7) * unit * 0.01 * act;
    drawArtFull(d, mid.dx + struggleX, mid.dy + struggleY, {
      clipPolygon: figureClip,
      rotate: swayAngle * 0.7,
      pivotNormX: 0.76,
      pivotNormY: 0.41,
      alpha: 0.65 * act,
    });
  }

  ctx.save();
  ctx.translate(near.dx, near.dy);
  const ringX = artX(d, 0.76);
  const ringY = artY(d, 0.41);
  ctx.save();
  ctx.translate(ringX, ringY);
  ctx.rotate(swayAngle * 1.15);
  ctx.strokeStyle = `rgba(255, 200, 96, ${(0.22 + act * 0.45).toFixed(3)})`;
  ctx.lineWidth = Math.max(1.2, unit * 0.011);
  ctx.beginPath();
  ctx.moveTo(-art.w * 0.05, art.h * 0.02);
  ctx.quadraticCurveTo(-art.w * 0.25, art.h * 0.24, -art.w * 0.45, art.h * 0.48);
  ctx.moveTo(art.w * 0.02, art.h * 0.05);
  ctx.quadraticCurveTo(-art.w * 0.08, art.h * 0.28, -art.w * 0.24, art.h * 0.54);
  ctx.stroke();
  ctx.restore();

  if (act > 0.02) {
    const waveCycle = (time * 0.7) % 1;
    const flatten = 1 - smoothstep(0.15, 0.75, waveCycle);
    ctx.strokeStyle = `rgba(255, 214, 130, ${(0.42 * act).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, unit * 0.006);
    for (let row = 0; row < 2; row++) {
      const wy = artY(d, row === 0 ? 0.37 : 0.94);
      ctx.beginPath();
      for (let step = 0; step <= 24; step++) {
        const px = d.w * (0.08 + (step / 24) * 0.84);
        const env = Math.sin((step / 24) * Math.PI);
        const py =
          wy +
          Math.sin(step * 1.4 + time * 8 + row * 2) *
            unit *
            0.022 *
            env *
            flatten;
        if (step === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  if (act > 0.02) {
    const crush = ctx.createRadialGradient(
      d.w * 0.5,
      d.h * 0.55,
      d.w * (0.36 - act * 0.1),
      d.w * 0.5,
      d.h * 0.55,
      d.h * 0.72,
    );
    crush.addColorStop(0, "rgba(0,0,0,0)");
    crush.addColorStop(1, `rgba(0,0,0,${(0.45 * act).toFixed(3)})`);
    ctx.fillStyle = crush;
    ctx.fillRect(0, 0, d.w, d.h);
  }
}

function drawWhisper(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.62);
  const mid = parallax(d, 0.2);
  const near = parallax(d, 0.88);

  const leanProgress = act * (0.65 + 0.35 * Math.sin(time * 1.45));
  const leanX = unit * 0.045 * leanProgress;
  const leanY = unit * 0.052 * leanProgress;
  const leanAngle = 0.052 * leanProgress;

  if (act > 0.02) {
    ctx.save();
    const sGlow = ctx.createRadialGradient(
      artX(d, 0.48) + far.dx + leanX,
      artY(d, 0.24) + far.dy + leanY,
      unit * 0.05,
      artX(d, 0.48) + far.dx + leanX,
      artY(d, 0.28) + far.dy + leanY,
      d.art.w * 0.58,
    );
    sGlow.addColorStop(0, `rgba(48, 148, 255, ${(0.38 * act).toFixed(3)})`);
    sGlow.addColorStop(1, "rgba(4, 5, 7, 0)");
    ctx.fillStyle = sGlow;
    ctx.fillRect(0, 0, d.w, d.h);
    ctx.restore();
  }

  const shadowClip = [
    0.0, 0.0,
    1.0, 0.0,
    1.0, 0.43,
    0.39, 0.43,
    0.39, 1.0,
    0.0, 1.0,
  ];
  drawArtFull(d, far.dx + leanX, far.dy + leanY, {
    clipPolygon: shadowClip,
    rotate: leanAngle,
    pivotNormX: 0.22,
    pivotNormY: 0.72,
    scale: 1 + act * 0.03,
  });

  if (act > 0.02) {
    const eyePulse = 0.7 + 0.3 * Math.sin(time * 3.4);
    const eyeX = artX(d, 0.76) + far.dx + leanX * 1.12;
    const eyeY = artY(d, 0.27) + far.dy + leanY * 1.18;
    ctx.save();
    const eyeGrad = ctx.createRadialGradient(
      eyeX,
      eyeY,
      0,
      eyeX,
      eyeY,
      unit * 0.075,
    );
    eyeGrad.addColorStop(0, `rgba(214, 240, 255, ${(0.95 * act * eyePulse).toFixed(3)})`);
    eyeGrad.addColorStop(0.35, `rgba(39, 128, 255, ${(0.72 * act * eyePulse).toFixed(3)})`);
    eyeGrad.addColorStop(1, "rgba(39, 128, 255, 0)");
    ctx.fillStyle = eyeGrad;
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, unit * 0.075, 0, FULL_TURN);
    ctx.fill();
    ctx.restore();
  }

  const exorcistClip = [
    0.26, 0.43,
    1.0, 0.43,
    1.0, 1.0,
    0.26, 1.0,
  ];
  drawArtFull(d, mid.dx, mid.dy, {
    clipPolygon: exorcistClip,
  });

  const ribbonClip = [0.43, 0.50, 0.61, 0.50, 0.61, 0.71, 0.43, 0.71];
  const flutter = Math.sin(time * 2.8) * 0.065 * act;
  drawArtFull(d, near.dx * 0.65, near.dy * 0.65, {
    clipPolygon: ribbonClip,
    rotate: flutter,
    pivotNormX: 0.56,
    pivotNormY: 0.53,
  });

  if (act > 0.02) {
    ctx.save();
    ctx.translate(near.dx * 0.85, near.dy * 0.85);
    const mouthX = artX(d, 0.61) + leanX * 0.6;
    const mouthY = artY(d, 0.35) + leanY * 0.6;
    const earX = artX(d, 0.69);
    const earY = artY(d, 0.65);
    for (let ring = 0; ring < 4; ring++) {
      const p = (time * 0.72 + ring * 0.25) % 1;
      const rx = mouthX + (earX - mouthX) * p;
      const ry = mouthY + (earY - mouthY) * p;
      const rad = unit * (0.032 + p * 0.105);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85 * act;
      ctx.strokeStyle = ring % 2 === 0 ? "#a8dcff" : d.accent;
      ctx.lineWidth = Math.max(1.0, unit * 0.0085);
      ctx.beginPath();
      ctx.arc(rx, ry, rad, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawEdit(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, art } = d;
  const far = parallax(d, -0.68);
  const mid = parallax(d, 0.16);
  const near = parallax(d, 1.08);

  ctx.save();
  ctx.translate(far.dx, far.dy);
  ctx.strokeStyle = `rgba(92, 174, 255, ${(0.16 + act * 0.28).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.8, unit * 0.006);
  const driftX = Math.sin(time * 0.85) * unit * 0.06 * act;
  const driftY = Math.cos(time * 0.65) * unit * 0.045 * act;
  for (let ring = 1; ring <= 8; ring++) {
    ctx.beginPath();
    ctx.ellipse(
      d.w * 0.44 + driftX,
      d.h * 0.48 + driftY,
      unit * (0.09 * ring),
      unit * (0.12 * ring),
      0.18,
      0,
      FULL_TURN,
    );
    ctx.stroke();
  }
  ctx.restore();

  const stepPhase = (time * 0.9) % 1;
  const snapPulse =
    stepPhase > 0.2 && stepPhase < 0.55
      ? smoothstep(0.2, 0.26, stepPhase) * (1 - smoothstep(0.49, 0.55, stepPhase))
      : 0;
  const altPulse =
    stepPhase > 0.62 && stepPhase < 0.88
      ? smoothstep(0.62, 0.68, stepPhase) * (1 - smoothstep(0.82, 0.88, stepPhase))
      : 0;
  const slideAmt = unit * 0.036 * act;

  drawArtRectSlice(d, 0, 0, 0.47, 0.315, mid.dx, mid.dy);
  drawArtRectSlice(d, 0.47, 0, 0.53, 0.315, mid.dx, mid.dy - slideAmt * 0.55 * altPulse);
  drawArtRectSlice(d, 0, 0.315, 0.47, 0.21, mid.dx - slideAmt * snapPulse, mid.dy);
  drawArtRectSlice(d, 0.47, 0.315, 0.53, 0.21, mid.dx + slideAmt * 0.7 * snapPulse, mid.dy);
  drawArtRectSlice(d, 0, 0.525, 0.47, 0.475, mid.dx + slideAmt * 0.45 * altPulse, mid.dy);
  drawArtRectSlice(d, 0.47, 0.525, 0.53, 0.475, mid.dx, mid.dy + slideAmt * 0.4 * snapPulse);

  if ((snapPulse > 0.05 || altPulse > 0.05) && act > 0.02) {
    ctx.save();
    ctx.strokeStyle = `rgba(180, 226, 255, ${(0.55 * act * Math.max(snapPulse, altPulse)).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, unit * 0.008);
    ctx.beginPath();
    ctx.moveTo(artX(d, 0.47) + mid.dx, art.y);
    ctx.lineTo(artX(d, 0.47) + mid.dx, art.y + art.h);
    ctx.moveTo(art.x, artY(d, 0.525) + mid.dy);
    ctx.lineTo(art.x + art.w, artY(d, 0.525) + mid.dy);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(near.dx, near.dy);
  if (act > 0.02) {
    ctx.fillStyle = INK_BLACK;
    ctx.fillRect(
      artX(d, 0.12),
      artY(d, 0.47),
      art.w * 0.24,
      art.h * 0.115,
    );
    ctx.fillRect(
      artX(d, 0.405),
      artY(d, 0.46),
      art.w * 0.225,
      art.h * 0.068,
    );
    ctx.strokeStyle = `rgba(39, 128, 255, ${(0.65 * act).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.8, unit * 0.006);
    ctx.strokeRect(
      artX(d, 0.12),
      artY(d, 0.47),
      art.w * 0.24,
      art.h * 0.115,
    );

    ctx.fillStyle = `rgba(88, 178, 255, ${(0.55 * act).toFixed(3)})`;
    ctx.fillRect(
      artX(d, 0.625) + slideAmt * 0.35 * snapPulse,
      artY(d, 0.525),
      art.w * 0.095,
      art.h * 0.095,
    );
    ctx.fillStyle = `rgba(39, 128, 255, ${(0.7 * act).toFixed(3)})`;
    ctx.fillRect(artX(d, 0.77), artY(d, 0.35), unit * 0.04, unit * 0.04);
    ctx.fillRect(artX(d, 0.14), artY(d, 0.72), unit * 0.032, unit * 0.055);

    ctx.strokeStyle = `rgba(225, 244, 255, ${(0.55 * act).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.75, unit * 0.005);
    const cx = artX(d, 0.47);
    const cy = artY(d, 0.525);
    const arm = unit * 0.07;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBind(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.62);
  const mid = parallax(d, 0.18);
  const near = parallax(d, 0.96);

  const yankCycle = (time * 0.92) % 1;
  const yank =
    yankCycle < 0.24
      ? smoothstep(0, 0.12, yankCycle) * (1 - smoothstep(0.14, 0.24, yankCycle))
      : 0;
  const ringVib =
    yankCycle >= 0.08 && yankCycle < 0.65
      ? Math.exp(-(yankCycle - 0.08) * 6.5) * Math.sin((yankCycle - 0.08) * 58) * act
      : 0;

  ctx.save();
  ctx.translate(far.dx, far.dy);
  const mist = ctx.createRadialGradient(
    artX(d, 0.18),
    artY(d, 0.82),
    unit * 0.03,
    artX(d, 0.18),
    artY(d, 0.82),
    d.art.w * 0.55,
  );
  mist.addColorStop(0, `rgba(28, 96, 235, ${(0.22 + act * 0.26 + yank * 0.2).toFixed(3)})`);
  mist.addColorStop(1, "rgba(4, 5, 7, 0)");
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, d.w, d.h);

  if (act > 0.02) {
    ctx.globalAlpha = 0.22 + act * 0.28 + yank * 0.18;
    ctx.fillStyle = "#0b1a3d";
    ctx.beginPath();
    ctx.arc(artX(d, 0.12) - yank * unit * 0.03, artY(d, 0.84), unit * 0.14, 0, FULL_TURN);
    ctx.fill();
    ctx.fillStyle = d.spec.secondary;
    ctx.globalAlpha = (0.35 + yank * 0.6) * act;
    ctx.beginPath();
    ctx.arc(artX(d, 0.11) - yank * unit * 0.03, artY(d, 0.82), unit * 0.012, 0, FULL_TURN);
    ctx.arc(artX(d, 0.17) - yank * unit * 0.03, artY(d, 0.83), unit * 0.012, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();

  const pullX = -unit * 0.02 * yank * act + ringVib * unit * 0.005;
  const pullY = unit * 0.016 * yank * act;
  drawArtFull(d, mid.dx + pullX, mid.dy + pullY, {
    scale: 1 - yank * 0.018 * act,
    pivotNormX: 0.72,
    pivotNormY: 0.56,
  });

  const cords = [
    [0.50, 0.22, 0.02, 0.58],
    [0.53, 0.25, 0.01, 0.84],
    [0.59, 0.34, 0.08, 0.96],
  ] as const;

  ctx.save();
  ctx.translate(near.dx * 0.75, near.dy * 0.75);
  for (let index = 0; index < cords.length; index++) {
    const [x1n, y1n, x2n, y2n] = cords[index]!;
    const x1 = artX(d, x1n) + pullX * 0.5;
    const y1 = artY(d, y1n) + pullY * 0.5;
    const x2 = artX(d, x2n);
    const y2 = artY(d, y2n);
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const perpX = -(y2 - y1);
    const perpY = x2 - x1;
    const len = Math.hypot(perpX, perpY) || 1;
    const amp = ringVib * unit * (0.048 - index * 0.008) * (index % 2 === 0 ? 1 : -1);
    const cx = mx + (perpX / len) * amp;
    const cy = my + (perpY / len) * amp;

    ctx.globalAlpha = 0.25 + act * 0.65;
    ctx.strokeStyle = d.accent;
    ctx.lineWidth = Math.max(1.4, unit * 0.014);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();

    if (act > 0.02) {
      const p = (time * (0.95 + index * 0.17) + index * 0.31) % 1;
      const inv = 1 - p;
      const rx = inv * inv * x1 + 2 * inv * p * cx + p * p * x2;
      const ry = inv * inv * y1 + 2 * inv * p * cy + p * p * y2;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.92 * act;
      ctx.fillStyle = "#d9f0ff";
      ctx.beginPath();
      ctx.arc(rx, ry, unit * 0.015, 0, FULL_TURN);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawPalace(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.78);
  const castleP = parallax(d, 0.06);
  const faceP = parallax(d, 0.22);
  const frontFogP = parallax(d, 1.02);

  ctx.save();
  ctx.translate(far.dx, far.dy);
  for (let puff = 0; puff < 6; puff++) {
    const px =
      artX(d, 0.18 + puff * 0.14) +
      Math.sin(time * (0.65 + puff * 0.11) + puff * 1.4) * unit * 0.055 * act;
    const py =
      artY(d, 0.14 + (puff % 3) * 0.11) +
      Math.cos(time * 0.72 + puff) * unit * 0.03 * act;
    const rad = unit * (0.14 + (puff % 3) * 0.045);
    const fogGrad = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
    fogGrad.addColorStop(0, `rgba(148, 52, 232, ${(0.28 + act * 0.34).toFixed(3)})`);
    fogGrad.addColorStop(0.6, `rgba(88, 22, 148, ${(0.14 + act * 0.18).toFixed(3)})`);
    fogGrad.addColorStop(1, "rgba(4, 5, 7, 0)");
    ctx.fillStyle = fogGrad;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();

  const floatY = -unit * 0.028 * act * (0.55 + 0.45 * Math.sin(time * 1.55));
  const floatTilt = Math.sin(time * 1.15) * 0.022 * act;
  drawArtRectSlice(d, 0, 0, 1, 0.48, castleP.dx, castleP.dy + floatY, {
    rotate: floatTilt,
    pivotNormX: 0.48,
    pivotNormY: 0.30,
  });

  if (act > 0.02) {
    const windows = [
      [0.33, 0.16, 0.016, 0.022],
      [0.40, 0.22, 0.016, 0.018],
      [0.38, 0.295, 0.015, 0.022],
      [0.435, 0.295, 0.015, 0.022],
      [0.575, 0.29, 0.014, 0.021],
      [0.625, 0.285, 0.014, 0.021],
      [0.585, 0.345, 0.014, 0.018],
    ] as const;
    ctx.save();
    const pivX = artX(d, 0.48) + castleP.dx;
    const pivY = artY(d, 0.30) + castleP.dy + floatY;
    ctx.translate(pivX, pivY);
    ctx.rotate(floatTilt);
    ctx.translate(-pivX, -pivY);
    for (let index = 0; index < windows.length; index++) {
      const [wx, wy, ww, wh] = windows[index]!;
      const glow = smoothstep(0.15, 0.85, 0.5 + 0.5 * Math.sin(time * 2.1 + index * 1.65));
      const x = artX(d, wx) + castleP.dx;
      const y = artY(d, wy) + castleP.dy + floatY;
      ctx.globalAlpha = (0.2 + 0.8 * glow) * act;
      ctx.fillStyle = index % 2 === 0 ? "#fff1d0" : "#e5c2ff";
      ctx.fillRect(x - d.art.w * ww * 0.5, y - d.art.h * wh * 0.5, d.art.w * ww, d.art.h * wh);
    }
    ctx.restore();
  }

  drawArtRectSlice(d, 0, 0.44, 1, 0.56, faceP.dx, faceP.dy);

  ctx.save();
  ctx.translate(frontFogP.dx, frontFogP.dy);
  for (let cloud = 0; cloud < 5; cloud++) {
    const cx =
      artX(d, 0.14 + cloud * 0.18) +
      Math.cos(time * (0.95 + cloud * 0.18) + cloud * 1.7) * unit * 0.045 * act;
    const cy = artY(d, 0.445 + (cloud % 2) * 0.032);
    const rad = unit * (0.105 + (cloud % 2) * 0.032);
    const grad = ctx.createRadialGradient(cx, cy, rad * 0.06, cx, cy, rad);
    grad.addColorStop(0, `rgba(176, 76, 255, ${(0.22 + act * 0.36).toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(98, 28, 166, ${(0.12 + act * 0.22).toFixed(3)})`);
    grad.addColorStop(1, "rgba(4, 5, 7, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();
}

function drawJaunt(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.72);
  const mid = parallax(d, 0.16);
  const near = parallax(d, 0.98);

  const rise = -unit * 0.048 * act * (0.5 + 0.5 * Math.sin(time * 1.35));
  const expand = 1 + act * (0.045 + 0.025 * Math.sin(time * 1.35));

  if (act > 0.02) {
    const echoX = Math.sin(time * 1.9) * unit * 0.055 * act;
    const echoY = rise * 1.55 - unit * 0.03 * act;
    drawArtRectSlice(d, 0, 0, 1, 0.64, far.dx + echoX, far.dy + echoY, {
      scale: expand * 1.05,
      pivotNormX: 0.5,
      pivotNormY: 0.36,
      alpha: 0.34 * act,
    });
  }

  drawArtRectSlice(d, 0, 0, 1, 0.64, far.dx, far.dy + rise, {
    scale: expand,
    pivotNormX: 0.5,
    pivotNormY: 0.38,
  });

  const shiverX = Math.sin(time * 19) * unit * 0.004 * act;
  const headClip = [
    0.0, 0.56,
    1.0, 0.56,
    1.0, 1.0,
    0.0, 1.0,
  ];
  drawArtFull(d, mid.dx + shiverX, mid.dy, {
    clipPolygon: headClip,
  });

  if (act > 0.02) {
    const peel = (time * 0.58) % 1;
    const wispY = -unit * 0.28 * peel;
    const wispAlpha = Math.sin(peel * Math.PI) * 0.42 * act;
    const centerFaceClip = [0.38, 0.58, 0.63, 0.58, 0.63, 0.87, 0.38, 0.87];
    drawArtFull(d, mid.dx + Math.sin(peel * Math.PI * 2) * unit * 0.02, mid.dy + wispY, {
      clipPolygon: centerFaceClip,
      alpha: wispAlpha,
      scale: 1 + peel * 0.14,
      pivotNormX: 0.5,
      pivotNormY: 0.72,
    });
  }

  const drawIn = unit * 0.02 * act * (0.65 + 0.35 * Math.sin(time * 2.1));
  const leftHandClip = [
    0.24, 0.59,
    0.51, 0.64,
    0.47, 0.82,
    0.25, 0.81,
  ];
  const rightHandClip = [
    0.51, 0.64,
    0.78, 0.59,
    0.76, 0.81,
    0.54, 0.82,
  ];
  if (act > 0.02) {
    ctx.save();
    ctx.translate(mid.dx + shiverX, mid.dy);
    const leftMask = leftHandClip.map((c, idx) => (idx % 2 === 0 ? artX(d, c) : artY(d, c)));
    const rightMask = rightHandClip.map((c, idx) => (idx % 2 === 0 ? artX(d, c) : artY(d, c)));
    drawPolygon(ctx, leftMask, `rgba(26, 10, 42, ${(0.82 * act).toFixed(3)})`);
    drawPolygon(ctx, rightMask, `rgba(26, 10, 42, ${(0.82 * act).toFixed(3)})`);
    ctx.restore();
  }
  drawArtFull(d, near.dx + drawIn, near.dy, {
    clipPolygon: leftHandClip,
    rotate: 0.025 * act,
    pivotNormX: 0.41,
    pivotNormY: 0.75,
  });
  drawArtFull(d, near.dx - drawIn, near.dy, {
    clipPolygon: rightHandClip,
    rotate: -0.025 * act,
    pivotNormX: 0.60,
    pivotNormY: 0.75,
  });
}

function drawSympathy(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.66);
  const mid = parallax(d, 0.2);
  const near = parallax(d, 0.96);

  ctx.save();
  ctx.translate(far.dx, far.dy);
  const haloX = artX(d, 0.45);
  const haloY = artY(d, 0.62);
  for (let ring = 1; ring <= 6; ring++) {
    const expand = (time * 0.35 * act + ring / 6) % 1;
    const rad = unit * (0.14 + expand * 0.46);
    ctx.globalAlpha = Math.sin(expand * Math.PI) * (0.16 + act * 0.32);
    ctx.strokeStyle = ring % 2 === 0 ? d.spec.secondary : d.accent;
    ctx.lineWidth = Math.max(0.75, unit * 0.0055);
    ctx.beginPath();
    ctx.ellipse(haloX, haloY, rad * 0.86, rad * 1.15, -0.18, 0, FULL_TURN);
    ctx.stroke();
  }
  ctx.restore();

  const reachScale = 1 + act * 0.024;
  drawArtRectSlice(d, 0, 0, 1, 0.83, mid.dx, mid.dy, {
    scale: reachScale,
    pivotNormX: 0.42,
    pivotNormY: 0.56,
  });

  const tools = [
    { sx: 0.04, sy: 0.78, sw: 0.16, sh: 0.22, px: 0.14, py: 0.80, gx: 0.10, gy: 0.92, rot: 0.03 },
    { sx: 0.20, sy: 0.82, sw: 0.14, sh: 0.18, px: 0.26, py: 0.84, gx: 0.26, gy: 0.94, rot: 0.025 },
    { sx: 0.41, sy: 0.83, sw: 0.12, sh: 0.17, px: 0.46, py: 0.84, gx: 0.46, gy: 0.94, rot: 0.02 },
    { sx: 0.53, sy: 0.79, sw: 0.26, sh: 0.21, px: 0.59, py: 0.82, gx: 0.66, gy: 0.91, rot: 0.055 },
    { sx: 0.77, sy: 0.53, sw: 0.23, sh: 0.15, px: 0.80, py: 0.56, gx: 0.89, gy: 0.60, rot: 0.04 },
  ] as const;

  for (let index = 0; index < tools.length; index++) {
    const tool = tools[index]!;
    const wobble = Math.sin(time * (4.2 + index * 0.85) + index * 1.4) * tool.rot * act;
    const tipDx = near.dx * 0.7 + mid.dx * 0.3;
    const tipDy = near.dy * 0.7 + mid.dy * 0.3;
    drawArtRectSlice(d, tool.sx, tool.sy, tool.sw, tool.sh, tipDx, tipDy, {
      rotate: wobble,
      pivotNormX: tool.px,
      pivotNormY: tool.py,
      scale: reachScale,
    });

    if (act > 0.02) {
      const flash = smoothstep(0.55, 1.0, 0.5 + 0.5 * Math.sin(time * 3.8 + index * 1.55));
      const gx = artX(d, tool.gx) + tipDx;
      const gy = artY(d, tool.gy) + tipDy;
      if (flash > 0.05) {
        ctx.save();
        ctx.globalAlpha = flash * 0.9 * act;
        ctx.strokeStyle = INK_WHITE;
        ctx.lineWidth = Math.max(0.9, unit * 0.008);
        const star = unit * (0.028 + flash * 0.032);
        ctx.beginPath();
        ctx.moveTo(gx - star, gy);
        ctx.lineTo(gx + star, gy);
        ctx.moveTo(gx, gy - star);
        ctx.lineTo(gx, gy + star);
        ctx.stroke();
        ctx.restore();
      }

      const rippleP = (time * 0.68 + index * 0.21) % 1;
      ctx.save();
      ctx.globalAlpha = Math.sin(rippleP * Math.PI) * 0.48 * act;
      ctx.strokeStyle = d.spec.secondary;
      ctx.lineWidth = Math.max(0.75, unit * 0.0055);
      ctx.beginPath();
      ctx.ellipse(
        gx,
        gy + unit * 0.03,
        unit * (0.015 + rippleP * 0.075),
        unit * (0.006 + rippleP * 0.028),
        0,
        0,
        FULL_TURN,
      );
      ctx.stroke();
      ctx.restore();
    }
  }
}

function drawTongue(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.82);
  const mid = parallax(d, 0.16);
  const near = parallax(d, 0.94);

  const originX = artX(d, 0.72) + far.dx;
  const originY = artY(d, 0.52) + far.dy;

  ctx.save();
  for (let ring = 0; ring < 5; ring++) {
    const phase = (time * (0.48 + act * 0.42) + ring / 5) % 1;
    const radius = unit * (0.12 + phase * 0.68);
    ctx.globalAlpha = Math.sin(phase * Math.PI) * (0.18 + act * 0.36);
    ctx.strokeStyle = ring % 2 === 0 ? d.accent : d.spec.secondary;
    ctx.lineWidth = Math.max(0.9, unit * (0.011 - phase * 0.006));
    ctx.beginPath();
    ctx.arc(originX, originY, radius, Math.PI * 0.78, Math.PI * 1.48);
    ctx.stroke();
  }
  ctx.restore();

  const jawVibX = Math.sin(time * 26) * unit * 0.006 * act;
  const jawVibY = Math.cos(time * 21) * unit * 0.005 * act;
  drawArtRectSlice(d, 0.44, 0, 0.56, 1, mid.dx + jawVibX, mid.dy + jawVibY, {
    scale: 1 + act * 0.025,
    pivotNormX: 0.74,
    pivotNormY: 0.52,
  });

  const jetSurge = Math.sin(time * 7.2) * unit * 0.014 * act;
  drawArtRectSlice(
    d,
    0,
    0,
    0.47,
    0.78,
    near.dx - unit * 0.018 * act - jetSurge,
    near.dy - unit * 0.012 * act - jetSurge * 0.5,
    {
      scale: 1 + act * 0.045,
      rotate: Math.sin(time * 5.2) * 0.024 * act,
      pivotNormX: 0.47,
      pivotNormY: 0.52,
    },
  );

  if (act > 0.02) {
    ctx.save();
    for (let index = 0; index < 7; index++) {
      const progress = (time * (0.7 + index * 0.08) + index * 0.17) % 1;
      const angle = Math.PI * (0.92 + (index / 6) * 0.48);
      const dist = unit * (0.18 + progress * 0.62);
      const px = artX(d, 0.64) + near.dx + Math.cos(angle) * dist;
      const py = artY(d, 0.54) + near.dy + Math.sin(angle) * dist;
      ctx.globalAlpha = Math.sin(progress * Math.PI) * 0.8 * act;
      ctx.fillStyle = index % 3 === 0 ? INK_WHITE : d.accent;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.2, unit * (0.016 - progress * 0.008)), 0, FULL_TURN);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawTrack(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, w, h } = d;
  const far = parallax(d, -0.78);
  const mid = parallax(d, 0.14);
  const near = parallax(d, 0.88);

  const targetX = artX(d, 0.47) + far.dx;
  const targetY = artY(d, 0.18) + far.dy;
  const beat = 0.5 + 0.5 * Math.sin(time * 6.8);

  ctx.save();
  ctx.translate(far.dx, far.dy);
  for (let bar = 0; bar < 9; bar++) {
    const barX = w * (0.08 + bar * 0.105);
    const barHeight =
      h * (0.06 + (0.08 + act * 0.16) * (0.35 + 0.65 * Math.abs(Math.sin(time * 4.4 + bar * 0.85))));
    ctx.globalAlpha = 0.12 + act * 0.2;
    ctx.fillStyle = bar % 2 === 0 ? d.accent : d.spec.secondary;
    ctx.fillRect(barX, h - barHeight - unit * 0.04, w * 0.045, barHeight);
  }
  ctx.restore();

  ctx.save();
  for (let ring = 0; ring < 4; ring++) {
    const phase = (time * 0.55 * (0.35 + act) + ring / 4) % 1;
    const rad = unit * (0.14 + phase * 0.52);
    ctx.globalAlpha = Math.sin(phase * Math.PI) * (0.18 + act * 0.34);
    ctx.strokeStyle = ring % 2 === 0 ? d.accent : d.spec.secondary;
    ctx.lineWidth = Math.max(0.9, unit * 0.008);
    ctx.beginPath();
    ctx.arc(targetX, targetY, rad, 0, FULL_TURN);
    ctx.stroke();
  }
  ctx.restore();

  const bounceY = Math.sin(time * 6.8) * unit * 0.012 * act;
  drawArtFull(d, mid.dx, mid.dy + bounceY, {
    scale: 1 + beat * 0.018 * act,
    pivotNormX: 0.48,
    pivotNormY: 0.56,
  });

  const spinAngle = time * (1.2 + act * 2.2);
  drawArtRectSlice(d, 0.31, 0.05, 0.33, 0.26, near.dx * 0.6, near.dy * 0.6 + bounceY, {
    rotate: spinAngle * act * 0.35,
    scale: 1 + beat * 0.04 * act,
    pivotNormX: 0.47,
    pivotNormY: 0.18,
  });

  drawArtRectSlice(d, 0.58, 0.18, 0.34, 0.38, near.dx, near.dy + bounceY * 0.6, {
    rotate: Math.sin(time * 6.8) * 0.035 * act,
    pivotNormX: 0.66,
    pivotNormY: 0.36,
  });

  if (act > 0.02) {
    const cupX = artX(d, 0.72) + near.dx;
    const cupY = artY(d, 0.34) + near.dy;
    ctx.save();
    ctx.globalAlpha = (0.28 + beat * 0.48) * act;
    ctx.strokeStyle = d.spec.secondary;
    ctx.lineWidth = Math.max(1.0, unit * 0.009);
    ctx.beginPath();
    ctx.arc(cupX, cupY, unit * (0.09 + beat * 0.06), -Math.PI * 0.35, Math.PI * 0.35);
    ctx.stroke();
    ctx.restore();
  }
}

function drawWire(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit, w, h } = d;
  const far = parallax(d, -0.78);
  const mid = parallax(d, 0.14);
  const near = parallax(d, 0.92);

  ctx.save();
  ctx.translate(far.dx, far.dy);
  ctx.strokeStyle = d.accent;
  ctx.lineWidth = Math.max(0.8, unit * 0.006);
  for (let row = 0; row < 4; row++) {
    const baseY = h * (0.22 + row * 0.2);
    ctx.globalAlpha = 0.12 + act * 0.22;
    ctx.beginPath();
    for (let step = 0; step <= 14; step++) {
      const px = (w * step) / 14;
      const wave =
        Math.sin(step * 0.95 + time * (4.5 + row) + row) *
        unit *
        (0.014 + act * 0.024);
      if (step === 0) ctx.moveTo(px, baseY + wave);
      else ctx.lineTo(px, baseY + wave);
    }
    ctx.stroke();
  }
  ctx.restore();

  const jitterX = Math.sin(time * 19) * unit * 0.007 * act;
  drawArtRectSlice(d, 0, 0.22, 1, 0.78, mid.dx + jitterX, mid.dy, {
    scale: 1 + act * 0.02,
    pivotNormX: 0.5,
    pivotNormY: 0.58,
  });

  const haloBobY = Math.sin(time * 3.8) * unit * (0.01 + act * 0.022);
  drawArtRectSlice(d, 0.16, 0, 0.76, 0.25, near.dx, near.dy + haloBobY, {
    rotate: Math.sin(time * 2.6) * 0.045 * (0.25 + act),
    pivotNormX: 0.52,
    pivotNormY: 0.12,
  });

  if (act > 0.02) {
    const prongX = artX(d, 0.27) + near.dx;
    const prongY = artY(d, 0.21) + near.dy + haloBobY;
    const crownX = artX(d, 0.39) + mid.dx;
    const crownY = artY(d, 0.27) + mid.dy;

    ctx.save();
    ctx.globalAlpha = (0.45 + 0.55 * Math.abs(Math.sin(time * 15))) * act;
    ctx.strokeStyle = INK_WHITE;
    ctx.lineWidth = Math.max(1.1, unit * 0.01);
    ctx.beginPath();
    ctx.moveTo(prongX, prongY);
    ctx.lineTo(
      (prongX + crownX) * 0.5 + Math.sin(time * 27) * unit * 0.03,
      (prongY + crownY) * 0.5 - unit * 0.015,
    );
    ctx.lineTo(crownX, crownY);
    ctx.stroke();

    ctx.strokeStyle = d.spec.secondary;
    ctx.lineWidth = Math.max(0.8, unit * 0.006);
    ctx.beginPath();
    ctx.arc(prongX, prongY, unit * (0.028 + 0.02 * Math.sin(time * 12)), 0, FULL_TURN);
    ctx.stroke();
    ctx.restore();
  }
}

function drawMother(d: SpecimenDrawContext): void {
  const { ctx, time, act, unit } = d;
  const far = parallax(d, -0.84);
  const mid = parallax(d, 0.12);
  const near = parallax(d, 0.9);

  const brainX = artX(d, 0.44) + far.dx;
  const brainY = artY(d, 0.51) + far.dy;
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.4);

  ctx.save();
  const aura = ctx.createRadialGradient(
    brainX,
    brainY,
    unit * 0.04,
    brainX,
    brainY,
    unit * (0.42 + act * 0.2),
  );
  aura.addColorStop(0, "rgba(218, 152, 255, 0.36)");
  aura.addColorStop(0.5, d.spec.glow);
  aura.addColorStop(1, "rgba(166, 66, 245, 0)");
  ctx.globalAlpha = 0.35 + pulse * 0.35 + act * 0.25;
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(brainX, brainY, unit * (0.44 + act * 0.22), 0, FULL_TURN);
  ctx.fill();
  ctx.restore();

  const breathe = 1 + Math.sin(time * 2.4) * 0.014 * (0.3 + act);
  drawArtRectSlice(d, 0.28, 0.47, 0.52, 0.53, mid.dx, mid.dy, {
    scale: breathe,
    pivotNormX: 0.5,
    pivotNormY: 0.72,
  });

  drawArtRectSlice(d, 0, 0, 0.39, 0.66, near.dx, near.dy, {
    rotate: Math.sin(time * 2.6 + 0.4) * (0.04 + act * 0.065),
    pivotNormX: 0.36,
    pivotNormY: 0.5,
  });

  drawArtRectSlice(d, 0.28, 0, 0.36, 0.52, mid.dx * 0.4 + near.dx * 0.6, mid.dy * 0.4 + near.dy * 0.6, {
    rotate: Math.sin(time * 3.1 + 1.8) * (0.03 + act * 0.055),
    scale: 1 + pulse * 0.025 * act,
    pivotNormX: 0.44,
    pivotNormY: 0.49,
  });

  drawArtRectSlice(d, 0.52, 0.06, 0.48, 0.44, near.dx, near.dy, {
    rotate: Math.sin(time * 2.3 + 3.2) * (0.045 + act * 0.07),
    pivotNormX: 0.54,
    pivotNormY: 0.43,
  });

  if (act > 0.02) {
    ctx.save();
    for (let spore = 0; spore < 8; spore++) {
      const progress = (time * (0.28 + spore * 0.04) + spore * 0.14) % 1;
      const sx = artX(d, 0.12 + ((spore * 0.19) % 0.78)) + near.dx * 0.8 + Math.sin(time * 2 + spore) * unit * 0.03;
      const sy = artY(d, 0.64 - progress * 0.58) + near.dy * 0.8;
      ctx.globalAlpha = Math.sin(progress * Math.PI) * 0.75 * act;
      ctx.fillStyle = spore % 2 === 0 ? d.spec.secondary : d.accent;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(1.1, unit * (0.011 + (spore % 3) * 0.004)), 0, FULL_TURN);
      ctx.fill();
    }
    ctx.restore();
  }
}

const SPECIMEN_DRAWERS: Readonly<
  Record<CainBlasphemyId, (d: SpecimenDrawContext) => void>
> = {
  tension: drawTension,
  ardence: drawArdence,
  flux: drawFlux,
  vector: drawVector,
  gate: drawGate,
  smother: drawSmother,
  whisper: drawWhisper,
  edit: drawEdit,
  bind: drawBind,
  palace: drawPalace,
  jaunt: drawJaunt,
  sympathy: drawSympathy,
  tongue: drawTongue,
  track: drawTrack,
  wire: drawWire,
  mother: drawMother,
};

export function drawCainClassicSpecimenFrame(
  canvas: HTMLCanvasElement,
  input: CainSpecimenRenderInput,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) return;

  const spec = getCainClassicSpecimenSpec(input.blasphemyId);
  const w = canvas.width;
  const h = canvas.height;
  const unit = Math.min(w, h);
  const act = clamp(input.activity);
  const tx = clamp(input.tiltX, -1, 1);
  const ty = clamp(input.tiltY, -1, 1);
  const art = computeArtRect(w, h, input.imageWidth, input.imageHeight, spec);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const drawCtx: SpecimenDrawContext = {
    ctx,
    w,
    h,
    unit,
    time: Number.isFinite(input.timeSec) ? input.timeSec : 0,
    act,
    tx,
    ty,
    spec,
    accent: input.accent || spec.accent,
    image: input.image,
    imgW: input.imageWidth,
    imgH: input.imageHeight,
    art,
  };

  drawChamberBackdrop(drawCtx);
  SPECIMEN_DRAWERS[spec.id](drawCtx);
  drawChamberGlassFinish(drawCtx);
}
