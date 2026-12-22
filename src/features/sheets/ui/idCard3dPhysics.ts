export const ID_CARD_3D_MAX_PITCH = 56;
export const ID_CARD_3D_DRAG_SENSITIVITY_Y = 0.46;
export const ID_CARD_3D_DRAG_SENSITIVITY_X = 0.34;
export const ID_CARD_3D_HOVER_YAW = 9;
export const ID_CARD_3D_HOVER_PITCH = 6;

export interface Card3dAngles {
  rx: number;
  ry: number;
}

export interface Card3dOpticalState {
  nx: number;
  ny: number;
  showingBack: boolean;
  edgeFactor: number;
  glarePos: number;
  glareY: number;
  foilShift: number;
  foilHue: number;
  uvSealOpacity: number;
  uvSweepPos: number;
}

export function clampPitch(rx: number, limit = ID_CARD_3D_MAX_PITCH): number {
  if (!Number.isFinite(rx)) return 0;
  return Math.max(-limit, Math.min(limit, rx));
}

export function normalizeYawDeg(ry: number): number {
  if (!Number.isFinite(ry)) return 0;
  const wrapped = ((ry % 360) + 360) % 360;
  return wrapped > 180 ? wrapped - 360 : wrapped;
}

export function isCardShowingBack(ry: number): boolean {
  const normalized = Math.abs(normalizeYawDeg(ry));
  return normalized > 90;
}

export function nearestFrontYaw(ry: number): number {
  if (!Number.isFinite(ry)) return 0;
  return Math.round(ry / 360) * 360;
}

export function nearestBackYaw(ry: number): number {
  if (!Number.isFinite(ry)) return 180;
  return Math.round((ry - 180) / 360) * 360 + 180;
}

export function computeFlipTargetYaw(ry: number): number {
  return isCardShowingBack(ry) ? nearestFrontYaw(ry) : nearestBackYaw(ry);
}

/**
 * Computes the angle-selective visibility of the hidden CAIN obsidian UV seal.
 * Flat viewing stays completely invisible (0); tilting into the grazing specular
 * window (~14deg-46deg) smoothly reveals the holographic security watermark.
 */
export function computeObsidianUvSealVisibility(
  nx: number,
  ny: number,
): { opacity: number; sweepPos: number } {
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    return { opacity: 0, sweepPos: 50 };
  }
  const mag = Math.hypot(nx, ny);
  // Deadzone around flat viewing so normal front-on inspection hides the seal
  if (mag <= 0.14) {
    return { opacity: 0, sweepPos: 50 + nx * 55 };
  }
  // Smooth grazing band peaking around mag ~ 0.42..0.72 and tapering past extreme edge-on
  const rise = Math.max(0, Math.min(1, (mag - 0.14) / 0.24));
  const riseSmooth = rise * rise * (3 - 2 * rise);
  const fall = mag > 0.86 ? Math.max(0, 1 - (mag - 0.86) / 0.45) : 1;
  // Subtle directional grazing boost along the diagonal printing axis
  const diagBias = 0.72 + 0.28 * Math.min(1, Math.abs(nx * 0.85 - ny * 0.55) / Math.max(0.001, mag));
  const opacity = Math.max(0, Math.min(1, riseSmooth * fall * diagBias));
  const sweepPos = Math.max(0, Math.min(100, 50 + nx * 58 - ny * 32));
  return { opacity, sweepPos };
}

/**
 * Maps pointer screen offset relative to the eye's pupil center into a smooth,
 * clamped [-1, 1] gaze vector inside the unit circle.
 */
export function computeEyeGazeVector(
  dxPx: number,
  dyPx: number,
  radiusX = 220,
  radiusY = 180,
): { gx: number; gy: number } {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx)) {
    return { gx: 0, gy: 0 };
  }
  const rx = Math.max(60, radiusX);
  const ry = Math.max(60, radiusY);
  let gx = Math.tanh(dxPx / rx);
  let gy = Math.tanh(dyPx / ry);
  const len = Math.hypot(gx, gy);
  if (len > 1) {
    gx /= len;
    gy /= len;
  }
  return { gx, gy };
}

export function computeCard3dOpticalState(
  rx: number,
  ry: number,
): Card3dOpticalState {
  const clampedRx = clampPitch(rx);
  const showingBack = isCardShowingBack(ry);
  const radY = (ry * Math.PI) / 180;
  const radX = (clampedRx * Math.PI) / 180;
  const cosY = Math.cos(radY);
  const sinY = Math.sin(radY);
  const sinX = Math.sin(radX);

  const faceSign = showingBack ? -1 : 1;
  const nx = Math.max(-1, Math.min(1, sinY * faceSign * 1.18));
  const ny = Math.max(-1, Math.min(1, -sinX * 1.25));
  const edgeFactor = Math.max(0.14, Math.abs(cosY));

  const glarePos = 50 + nx * 38 + ny * 14;
  const glareY = 50 - ny * 26;
  const foilShift = 50 + nx * 44 - ny * 20;
  const foilHue = nx * 28 + ny * 12;
  const uvSeal = computeObsidianUvSealVisibility(nx, ny);

  return {
    nx,
    ny,
    showingBack,
    edgeFactor,
    glarePos,
    glareY,
    foilShift,
    foilHue,
    uvSealOpacity: uvSeal.opacity,
    uvSweepPos: uvSeal.sweepPos,
  };
}
