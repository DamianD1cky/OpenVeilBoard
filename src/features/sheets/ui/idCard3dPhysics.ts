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

  return {
    nx,
    ny,
    showingBack,
    edgeFactor,
    glarePos,
    glareY,
    foilShift,
    foilHue,
  };
}
