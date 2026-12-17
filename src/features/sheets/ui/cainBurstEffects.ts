import type {
  CainBlasphemyId,
  CainCardVariant,
} from "../domain/cainIdCard.ts";

export const CAIN_BURST_WIDTH = 1680;
export const CAIN_BURST_HEIGHT = 1200;
export const CAIN_OBSIDIAN_BURST_HEIGHT = 1355;
export const CAIN_BURST_DURATION_MS = 1510;
export const CAIN_DEFAULT_EYE_Y = 278;

interface BurstDrawState {
  ctx: CanvasRenderingContext2D;
  grow: number;
  eye: number;
  time: number;
  color: string;
  portrait: HTMLImageElement | null;
}

const FULL_TURN = Math.PI * 2;
const BONE = "#fffbed";
const BLACK = "#111215";

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smooth(value: number): number {
  const clamped = clamp(value);
  return clamped * clamped * (3 - 2 * clamped);
}

function ease(value: number): number {
  return 1 - Math.pow(1 - clamp(value), 3);
}

function noise(seed: number): number {
  const value = Math.sin(seed * 238.183 + 57) * 4821.674;
  return value - Math.floor(value);
}

function drawPath(
  ctx: CanvasRenderingContext2D,
  points: readonly number[],
  tint: string,
  weight = 1,
  fill = false,
): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0]!, points[1]!);
  for (let index = 2; index < points.length; index += 2) {
    ctx.lineTo(points[index]!, points[index + 1]!);
  }
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = tint;
    ctx.fill();
  } else {
    ctx.strokeStyle = tint;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  points: readonly number[],
  tint: string,
): void {
  drawPath(ctx, points, tint, 1, true);
}

function drawCircle(
  ctx: CanvasRenderingContext2D,
  posX: number,
  posY: number,
  radius: number,
  tint: string | CanvasGradient,
  weight = 1,
  filled = false,
): void {
  ctx.beginPath();
  ctx.arc(posX, posY, Math.max(0.01, radius), 0, FULL_TURN);
  if (filled) {
    ctx.fillStyle = tint;
    ctx.fill();
  } else {
    ctx.strokeStyle = tint;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
}

function drawRect(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number,
  tint: string,
  weight = 0,
): void {
  if (weight) {
    ctx.strokeStyle = tint;
    ctx.lineWidth = weight;
    ctx.strokeRect(left, top, width, height);
  } else {
    ctx.fillStyle = tint;
    ctx.fillRect(left, top, width, height);
  }
}

function withTransform(
  ctx: CanvasRenderingContext2D,
  offsetX: number,
  offsetY: number,
  rotation: number,
  scale: number,
  work: () => void,
): void {
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);
  work();
  ctx.restore();
}

function drawGleam(
  ctx: CanvasRenderingContext2D,
  posX: number,
  posY: number,
  radius: number,
  tint: string,
): void {
  const safeRadius = Math.max(0.01, radius);
  const gradient = ctx.createRadialGradient(
    posX,
    posY,
    0,
    posX,
    posY,
    safeRadius,
  );
  gradient.addColorStop(0, tint);
  gradient.addColorStop(1, `${tint.slice(0, 7)}00`);
  drawCircle(ctx, posX, posY, safeRadius, gradient, 1, true);
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  posX: number,
  posY: number,
  size: number,
  tint: string,
  rotation = 0,
): void {
  withTransform(ctx, posX, posY, rotation, size, () => {
    drawShape(
      ctx,
      [0, -1, 0.1, -0.1, 0.7, 0, 0.1, 0.1, 0, 1, -0.1, 0.1, -0.7, 0, -0.1, -0.1],
      tint,
    );
  });
}

function isUsablePortrait(
  portrait: HTMLImageElement | null,
): portrait is HTMLImageElement {
  return Boolean(
    portrait &&
      portrait.complete &&
      portrait.naturalWidth > 0 &&
      portrait.naturalHeight > 0,
  );
}

function computeCoverCrop(
  naturalWidth: number,
  naturalHeight: number,
  destWidth: number,
  destHeight: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const targetAspect = destWidth / Math.max(1, destHeight);
  const imageAspect = naturalWidth / Math.max(1, naturalHeight);
  if (imageAspect > targetAspect) {
    const sh = naturalHeight;
    const sw = sh * targetAspect;
    return {
      sx: (naturalWidth - sw) / 2,
      sy: 0,
      sw,
      sh,
    };
  }
  const sw = naturalWidth;
  const sh = sw / targetAspect;
  return {
    sx: 0,
    sy: 0,
    sw,
    sh,
  };
}

function drawSilhouetteFallback(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  drawRect(ctx, left, top, width, height, "#e4e3da");
  const centerX = left + width * 0.5;
  const headY = top + height * 0.34;
  const headRadius = width * 0.21;
  drawCircle(ctx, centerX, headY, headRadius, "#2e302c", 1, true);
  ctx.beginPath();
  ctx.moveTo(left + width * 0.11, top + height);
  ctx.lineTo(left + width * 0.11, top + height * 0.84);
  ctx.bezierCurveTo(
    left + width * 0.11,
    top + height * 0.54,
    left + width * 0.89,
    top + height * 0.54,
    left + width * 0.89,
    top + height * 0.84,
  );
  ctx.lineTo(left + width * 0.89, top + height);
  ctx.closePath();
  ctx.fillStyle = "#2e302c";
  ctx.fill();
  ctx.restore();
}

function drawPortraitFace(
  ctx: CanvasRenderingContext2D,
  portrait: HTMLImageElement | null,
  left = 46,
  top = 173,
  width = 261,
  height = 343,
): void {
  if (isUsablePortrait(portrait)) {
    try {
      const crop = computeCoverCrop(
        portrait.naturalWidth,
        portrait.naturalHeight,
        width,
        height,
      );
      ctx.save();
      ctx.filter = "grayscale(1) contrast(1.1)";
      ctx.drawImage(
        portrait,
        crop.sx,
        crop.sy,
        crop.sw,
        crop.sh,
        left,
        top,
        width,
        height,
      );
      ctx.restore();
      return;
    } catch {
      drawSilhouetteFallback(ctx, left, top, width, height);
      return;
    }
  }
  drawSilhouetteFallback(ctx, left, top, width, height);
}

function drawSpecks(
  info: BurstDrawState,
  amount = 55,
  reach = 258,
): void {
  const { ctx, time, eye, grow, color } = info;
  for (let index = 1; index <= amount; index++) {
    const angle = noise(index * 17) * FULL_TURN;
    const distance = (85 + noise(index + 2) * reach) * grow + time * 60;
    const posX = 176 + distance * Math.cos(angle);
    const posY = eye + distance * Math.sin(angle);
    if (posX > 353 && posY > 0 && posY < 630) continue;
    const size = 1 + noise(index * 3) * 7;
    const tone = index % 5 === 0 ? BONE : color;
    if (index % 6 === 2) {
      drawStar(ctx, posX, posY, size * 1.5, tone, 0.16);
    } else {
      withTransform(ctx, posX, posY, angle, size, () => {
        drawShape(ctx, [-0.25, 0, 1, -0.36, 2.6, 0, 0.68, 0.35], tone);
      });
    }
  }
}

function drawTension(info: BurstDrawState): void {
  const { ctx, grow, eye, color, time } = info;
  const fracture = ease((time - 0.19) * 4);
  for (let layer = 0; layer < 4; layer++) {
    const scaling = grow * (0.73 + layer * 0.15) - layer * 0.045;
    if (scaling <= 0) continue;
    withTransform(ctx, 175, eye + 42, (1 - grow) * 0.38, scaling, () => {
      const shield = [
        0, -207, 146, -152, 176, -54, 145, 90, 0, 211, -145, 90, -176, -54,
        -146, -152, 0, -207,
      ];
      drawShape(ctx, shield, "#e22f2510");
      drawPath(ctx, shield, layer === 1 ? BONE : color, layer === 2 ? 7 : 2.4);
      if (layer === 2) {
        drawPath(ctx, [-175, -54, -76, -47, 0, 211, 76, -47, 175, -54], BONE, 1.65);
        drawPath(ctx, [-146, -152, 0, -83, 146, -152], color, 2.6);
        for (let rib = -3; rib <= 3; rib++) {
          drawPath(ctx, [rib * 27, -44, rib * 21, 3], color, 1.4);
        }
      }
    });
  }
  withTransform(ctx, -10, eye - 15, 0, fracture, () => {
    for (let shard = 1; shard < 20; shard++) {
      const reach = 68 + noise(shard) * 150;
      const angle = 1.65 + noise(shard * 211) * 3;
      withTransform(ctx, 0, 0, angle, 1, () => {
        drawShape(
          ctx,
          [8, 1, reach * 0.64, -3, reach, 6, reach * 0.7, 2],
          shard % 3 ? color : BONE,
        );
      });
    }
    drawStar(ctx, 0, 0, 55, BONE);
  });
  drawSpecks(info, 30, 140);
}

function drawArdence(info: BurstDrawState): void {
  const { ctx, eye, time, grow } = info;
  const height = grow * (1 - 0.42 * smooth((time - 0.57) * 3));
  drawGleam(ctx, 175, eye - 48, 175, "#ff320083");
  const layerCounts = [21, 18, 15, 13];
  const layerTints = ["#ba0c0b", "#ff2607", "#ff730b", "#fff7c1"];
  for (let layer = 0; layer < 4; layer++) {
    const count = layerCounts[layer]!;
    const tint = layerTints[layer]!;
    for (let index = 0; index < count; index++) {
      const source = (index / (count - 1)) * 2 - 1;
      const root = 176 + source * (110 - layer * 11);
      const base = eye + 9 - source * source * 21;
      const length =
        (0.65 + noise(index * 9 + layer) * 0.45) *
        height *
        (375 - layer * 86) *
        (1 - 0.34 * source * source) *
        (1 + 0.075 * Math.sin(index * 7 + time * 29));
      const tail =
        source * (0.25 + noise(index) * 0.26) * length +
        Math.sin(time * 13 + index * 2.3) * length * 0.14;
      const width = (14 + noise(index + 23) * 21) * (1 - layer * 0.14) * grow;
      const sway = Math.cos(time * 21 + index * 8) * length * 0.135;
      ctx.beginPath();
      ctx.moveTo(root - width, base);
      ctx.bezierCurveTo(
        root - width * 1.2,
        base - length * 0.35,
        root + tail * 0.75 + sway - width,
        base - length * 0.55,
        root + tail,
        base - length,
      );
      ctx.bezierCurveTo(
        root + tail * 0.68 + sway + width,
        base - length * 0.5,
        root + width * 1.6,
        base - length * 0.37,
        root + width,
        base - 4,
      );
      ctx.lineTo(root, base + noise(index) * 12);
      ctx.fillStyle = tint;
      ctx.fill();
    }
  }
  for (let ember = 1; ember < 78; ember++) {
    const phase = (noise(ember) + time * 0.78) % 1;
    const posX = 171 + (noise(ember * 7) - 0.5) * (155 + phase * 470) * grow;
    const posY = eye - phase * 404 * height;
    if (posX > 340 && posY > 0) continue;
    withTransform(ctx, posX, posY, (posX - 172) * 0.002, 1, () => {
      drawShape(
        ctx,
        [-2, 0, 0, -7 - noise(ember) * 20, 4, -4, 1, 4],
        ember % 2 ? "#ff4b15" : "#ffca47",
      );
    });
  }
  drawPath(ctx, [71, eye, 279, eye - 4], "#fff6cf", 6);
  drawStar(ctx, 138, eye, 51, BONE, 0.3);
  drawStar(ctx, 218, eye - 4, 42, BONE, 0.28);
}

function drawFlux(info: BurstDrawState): void {
  const { ctx, grow, eye, color, time } = info;
  const angle = -(time * 1.4 + grow) * FULL_TURN;
  withTransform(ctx, 175, eye, 0.22 * (1 - grow), grow, () => {
    drawCircle(ctx, 0, 0, 184, "#1d000652", 1, true);
    for (const radius of [139, 146, 178, 186, 209]) {
      drawCircle(
        ctx,
        0,
        0,
        radius,
        radius === 186 ? BONE : color,
        radius === 178 ? 5 : 1.5,
      );
    }
    for (let tick = 0; tick < 60; tick++) {
      withTransform(ctx, 0, 0, (tick * FULL_TURN) / 60, 1, () => {
        drawPath(
          ctx,
          [0, -177, 0, tick % 5 ? -164 : -149],
          tick % 5 ? BONE : color,
          tick % 5 ? 2 : 6,
        );
      });
    }
    const hands: [number, number, string][] = [
      [168, angle, BONE],
      [118, angle * 0.27, color],
    ];
    for (const [size, spin, tone] of hands) {
      withTransform(ctx, 0, 0, spin, 1, () => {
        drawShape(ctx, [0, -size, 7, -18, 0, 42, -7, -18], tone);
      });
    }
    drawCircle(ctx, 0, 0, 11, color, 1, true);
    drawCircle(ctx, 0, 0, 4, BONE, 1, true);
    for (let grain = 1; grain < 150; grain++) {
      const posY = 200 - ((noise(grain) + time * 0.94) % 1) * 412;
      const posX = (noise(grain * 8) - 0.5) * (Math.abs(posY) * 0.9 + 6);
      drawRect(ctx, posX, posY, 2 + noise(grain) * 3, 4, grain % 2 ? color : BONE);
    }
  });
  drawSpecks(info, 15, 130);
}

function drawVector(info: BurstDrawState): void {
  const { ctx, eye, time, grow, color } = info;
  for (let index = 0; index < 17; index++) {
    const angle = (0.37 + index / 17) * FULL_TURN;
    const distance =
      (165 + noise(index + 3) * 230) * ease((time - noise(index) * 0.12) * 3.3);
    if (Math.cos(angle) > 0.4 && distance > 163) continue;
    withTransform(ctx, 175, eye, angle, 1, () => {
      const size = (index % 4 === 1 ? 26 : 16) * grow;
      const tint = index % 4 === 1 ? BONE : color;
      drawShape(
        ctx,
        [
          distance,
          0,
          distance - size * 1.8,
          -size * 0.55,
          distance - size * 1.39,
          0,
          distance - size * 1.8,
          size * 0.55,
        ],
        tint,
      );
      drawPath(
        ctx,
        [4, 0, 62, 16, 88, 0, distance - size, 0],
        tint,
        index % 3 ? 3.5 : 6,
      );
      drawPath(ctx, [81, -5, distance * 0.87, -5], BONE, 1);
    });
  }
  drawStar(ctx, 175, eye, 89, BONE, 0.63);
  drawSpecks(info, 32, 188);
}

function drawGate(info: BurstDrawState): void {
  const { ctx, grow, eye, time, color, portrait } = info;
  drawRect(ctx, 46, 173, 261, 343, "#130e0cf5");
  for (let index = -1; index <= 10; index++) {
    const step = index - ((time * 3) % 1);
    const scale = Math.pow(0.743, step) * grow;
    if (scale < 0.025) continue;
    withTransform(
      ctx,
      175 - Math.max(0, scale - 1) * 115,
      eye + 20,
      Math.sin(step * 0.6) * 0.04,
      scale,
      () => {
        if (index >= 0) {
          drawRect(ctx, -130, -173, 260, 346, BLACK);
          ctx.save();
          ctx.globalAlpha *= index === 0 ? 0.73 : 0.46;
          drawPortraitFace(ctx, portrait, -130, -173, 260, 346);
          ctx.restore();
        }
        drawRect(ctx, -129, -173, 258, 346, color, 4);
        drawRect(ctx, -119, -163, 238, 326, BONE, 1.8);
        for (const side of [-1, 1]) {
          drawPath(ctx, [-129 * side, -173, -96 * side, -126], color, 2.4);
        }
      },
    );
  }
  drawStar(ctx, 175, eye + 20, 29, BONE, 0.3);
}

function drawSmother(info: BurstDrawState): void {
  const { ctx, grow, eye, time, color } = info;
  const radius = 244 * grow;
  ctx.save();
  ctx.beginPath();
  ctx.rect(35, 156, 281, 378);
  ctx.clip();
  drawCircle(ctx, 175, eye, radius, "#070707", 1, true);
  for (let bar = 1; bar <= 60; bar++) {
    const amount = 2 + noise(bar * 15) * 11;
    drawRect(ctx, 41, 158 + bar * 6, amount, 1.35, "#ffb34e7a");
  }
  ctx.restore();
  const points: number[] = [];
  for (let offset = -157; offset < 348; offset += 2) {
    const strength = (1 - smooth((offset + 170) / 512 + time - 0.44)) * 64;
    points.push(
      offset,
      eye + Math.sin(offset * 3 + time) * strength * noise(offset + 190),
    );
  }
  drawPath(ctx, points, color, 2.5);
  drawCircle(ctx, 72 + time * 270, eye, 4.5, BONE, 1, true);
  ctx.setLineDash([2, 8]);
  drawCircle(ctx, 175, eye, 130 * grow, color, 2);
  ctx.setLineDash([]);
  for (let band = 0; band < 26; band++) {
    const width = noise(band) * 145 * grow;
    drawRect(ctx, 49 - width, 164 + band * 14, width, noise(band + 4) * 10, BLACK);
  }
}

function drawWhisper(info: BurstDrawState): void {
  const { ctx, grow, eye, time, color } = info;
  const lift = 1 - Math.pow(1 - grow, 2);
  withTransform(ctx, 142 - lift * 112, eye - lift * 226, -0.3, 1.17 * grow, () => {
    ctx.fillStyle = "#070913";
    ctx.beginPath();
    ctx.moveTo(88, 273);
    ctx.bezierCurveTo(-80, 176, -163, 34, -92, -79);
    ctx.bezierCurveTo(-42, -170, 109, -120, 119, -11);
    ctx.quadraticCurveTo(22, 57, 88, 273);
    ctx.fill();
    for (let strand = 1; strand <= 8; strand++) {
      ctx.beginPath();
      ctx.moveTo(-110, -25 + strand * 7);
      ctx.bezierCurveTo(
        -123,
        105 + strand * 4,
        -11,
        149 + strand * 9,
        5,
        234 + strand * 6,
      );
      ctx.strokeStyle = "#1d53a7";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (let orb = 0; orb < 5; orb++) {
      withTransform(ctx, -69 + orb * 37, -43 + Math.cos(orb * 5) * 9, 0.2, 1, () => {
        ctx.scale(1, 0.24 + smooth((time - 0.22) * 7) * 0.76);
        drawShape(
          ctx,
          [-16, 0, -2, -8, 6, -7, 17, 0, 2, 8, -6, 7],
          orb === 3 ? BONE : color,
        );
        drawCircle(ctx, 1, 0, 5, BLACK, 2, true);
      });
    }
  });
  const limit = 37 + grow * 277;
  drawShape(
    ctx,
    [39, eye - 26, limit, eye - 9, limit, eye + 27, 39, eye + 12],
    "#1552b5",
  );
  drawShape(
    ctx,
    [40, eye + 12, limit, eye - 17, limit, eye + 2, 40, eye + 20],
    color,
  );
  drawPath(ctx, [-88, eye - 80, 40, eye - 23, limit, eye + 14], BONE, 1.8);
  drawSpecks(info, 24, 128);
}

function drawEdit(info: BurstDrawState): void {
  const { ctx, grow, time, portrait, color } = info;
  const frame = Math.floor(time * 11);
  const hasPortrait = isUsablePortrait(portrait);
  const crop = hasPortrait
    ? computeCoverCrop(portrait.naturalWidth, portrait.naturalHeight, 261, 343)
    : null;

  drawRect(ctx, 46, 173, 261, 343, "#111317");
  for (let piece = 0; piece < 10; piece++) {
    const offset = noise(piece * 51 + frame);
    const delta = (offset - 0.71) * 175 * grow;
    const sourcePiece = piece === 3 || piece === 6 ? piece + 1 : piece;
    const origin = sourcePiece / 10;
    const top = 173 + piece * 34.3;
    drawRect(ctx, 35 + delta, top, 264, 33.8, color);
    if (hasPortrait && crop) {
      try {
        ctx.save();
        ctx.filter = "grayscale(1) contrast(1.1)";
        ctx.drawImage(
          portrait,
          crop.sx,
          crop.sy + crop.sh * origin,
          crop.sw,
          crop.sh / 10,
          46 + delta,
          top,
          261,
          34,
        );
        ctx.restore();
      } catch {
        ctx.save();
        ctx.beginPath();
        ctx.rect(46 + delta, top, 261, 34);
        ctx.clip();
        drawSilhouetteFallback(
          ctx,
          46 + delta,
          173 + (piece - sourcePiece) * 34.3,
          261,
          343,
        );
        ctx.restore();
      }
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(46 + delta, top, 261, 34);
      ctx.clip();
      drawSilhouetteFallback(
        ctx,
        46 + delta,
        173 + (piece - sourcePiece) * 34.3,
        261,
        343,
      );
      ctx.restore();
    }
    if (piece % 3 === 0) drawRect(ctx, 46 + delta, top, 261, 33, "#146cf567");
    if (piece % 2 === 0) {
      drawRect(ctx, 46 + delta - 70 * offset, top - 4, 78 + piece * 7, 3, BONE);
    }
    if (piece === 3 || piece === 8) drawRect(ctx, 46 + delta, top, 114, 34, BLACK);
  }
  for (let glitch = 1; glitch < 10; glitch++) {
    const posX = -123 + noise(glitch * 7 + frame) * 448;
    const posY = 61 + noise(glitch * 12) * 491;
    drawRect(
      ctx,
      posX,
      posY,
      noise(glitch + 2) * 92,
      4 + glitch * 1.4,
      glitch % 3 ? "#186ad9" : BONE,
    );
  }
  drawPath(ctx, [162, 128, 162, 540], BLACK, 4);
}

function drawBind(info: BurstDrawState): void {
  const { ctx, grow, eye, time, color } = info;
  for (let index = 0; index < 9; index++) {
    const follow = ease((time - 0.019 * index) * 4.4);
    const top = 142 + index * 38;
    const right = 331 + (851 - 331) * (1 - follow);
    const high = top + (index % 2 === 0 ? 126 : -84) * (1.6 - 0.6 * follow);
    const weight = 4 + noise(index + 51) * 16;
    const tint = index % 3 === 1 ? "#10429e" : color;
    if (follow <= 0) continue;
    const left = right - (310 + noise(index + 15) * 144) * follow;
    drawShape(
      ctx,
      [left, top, right, high, right + 5, high + weight, left, top + weight * 1.6],
      tint,
    );
    drawPath(ctx, [left, top + 3, right, high + 2], BONE, 1);
    if (index % 2 === 1 && follow < 0.98) {
      drawPath(ctx, [left, top, right, high, 857, 315], tint, 1.7);
    }
    drawPath(
      ctx,
      [
        left - 48 * grow,
        top + weight * 2,
        left,
        top + weight,
        left + 5,
        top + weight * 1.8,
      ],
      tint,
      3,
    );
  }
  withTransform(ctx, 185, eye + 39, -0.48, grow, () => {
    drawRect(ctx, -26, -64, 52, 128, BONE);
    drawRect(ctx, -23, -60, 46, 120, "#124393", 3);
    ctx.fillStyle = "#124393";
    ctx.font = "bold 29px serif";
    ctx.textAlign = "center";
    ctx.fillText("束", 0, -9);
    ctx.fillText("縛", 0, 30);
  });
  drawSpecks(info, 34, 150);
}

function drawJaunt(info: BurstDrawState): void {
  const { ctx, grow, eye, color, time, portrait } = info;
  for (let ghost = 1; ghost < 7; ghost++) {
    const shift = (ghost / 6) * grow;
    withTransform(
      ctx,
      176 - shift * 112,
      eye + 28 - shift * (218 + time * 60),
      -0.19 * shift,
      0.93 + shift * 0.13,
      () => {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, 0, 114, 166, 0, 0, FULL_TURN);
        ctx.clip();
        ctx.globalAlpha *= ghost === 6 ? 0.9 : 0.17;
        drawPortraitFace(ctx, portrait, -130, -143, 261, 343);
        drawRect(
          ctx,
          -130,
          -190,
          261,
          380,
          ghost === 6 ? "#c98cfd60" : "#9d4beeb0",
        );
        ctx.restore();
        if (ghost === 6) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(0, 0, 117, 169, 0, 0, FULL_TURN);
          ctx.stroke();
          drawStar(ctx, 39, 0, 35, BONE);
        }
      },
    );
  }
  for (let tether = 1; tether <= 4; tether++) {
    ctx.beginPath();
    ctx.moveTo(181, eye + 130);
    ctx.bezierCurveTo(
      260,
      eye + 115,
      -110 + tether * 23,
      eye - 25,
      176 - 112 * grow,
      eye + 64 - 179 * grow,
    );
    ctx.lineWidth = tether === 1 ? 3 : 1.4;
    ctx.strokeStyle = tether % 2 ? BONE : color;
    ctx.stroke();
  }
  drawSpecks(info, 45, 186);
}

function drawPalace(info: BurstDrawState): void {
  const { ctx, grow, eye, time } = info;
  const mistPalette = ["#522072", "#8531af", "#9c45d3", "#69248c"];
  const towers: [number, number, number, number][] = [
    [-79, 73, 99, 79],
    [58, 64, 140, 92],
    [-22, 45, 201, 93],
    [2, 87, 134, 78],
    [88, 52, 90, 57],
  ];

  for (let pass = 0; pass <= 1; pass++) {
    for (let cloud = 0; cloud < 27; cloud++) {
      const posX = 168 + grow * (noise(cloud + 10) - 0.52) * (pass ? 290 : 321);
      const posY =
        eye - 34 - grow * (noise(cloud * 18) * (pass ? 55 : 199) + time * 46);
      const radius = grow * (14 + noise(cloud * 63 + pass) * (pass ? 36 : 64));
      drawCircle(ctx, posX, posY, radius, mistPalette[cloud % 4]!, 1, true);
      drawCircle(ctx, posX - 2, posY + 3, radius * 0.9, "#230c3d55", 1, true);
      for (let stripe = 1; stripe < 12; stripe++) {
        const inset = (radius * stripe) / 12;
        const halfWidth = Math.sqrt(Math.max(0, radius * radius - inset * inset));
        drawPath(
          ctx,
          [posX - halfWidth, posY + inset, posX + halfWidth, posY + inset],
          stripe % 3 ? "#24032c55" : "#c796e670",
          1,
        );
      }
    }
    if (pass === 0) {
      withTransform(ctx, 166, eye - 49, 0, grow, () => {
        for (const [center, width, height, roof] of towers) {
          withTransform(ctx, center, 0, 0, 1, () => {
            drawRect(ctx, -width / 2, -height, width, height, "#b3aabc");
            drawRect(ctx, -width / 2, -height, width, height, BLACK, 4);
            drawShape(
              ctx,
              [-width / 2, -height, 0, -height - roof, width / 2, -height],
              BLACK,
            );
            drawPath(
              ctx,
              [-width * 0.55, -height, 0, -height - roof, width * 0.55, -height],
              BONE,
              1.6,
            );
            for (let line = 7; line < roof; line += 6) {
              drawPath(
                ctx,
                [
                  -width / 2 + (line / roof) * (width / 2),
                  -height - line,
                  2,
                  -height - line,
                ],
                "#ab98bc",
                1,
              );
            }
            drawPath(
              ctx,
              [
                0,
                -height - roof,
                0,
                -height - roof - 31,
                -1,
                -height - roof - 24,
                15,
                -height - roof - 24,
              ],
              BLACK,
              3,
            );
            for (let row = 1; row < height / 30; row++) {
              for (let col = -1; col <= 1; col++) {
                const left = col * width * 0.265 - 4;
                drawRect(
                  ctx,
                  left,
                  -row * 30,
                  8,
                  15,
                  (row + col) % 4 === 0 ? "#ffebb9" : BLACK,
                );
                drawRect(ctx, left - 1, -row * 30 + 7, 10, 2, "#74657c");
              }
            }
          });
        }
      });
    }
  }
  drawPath(ctx, [60, eye - 21, 111, eye - 10, 256, eye - 14, 303, eye - 28], BLACK, 7);
  drawSpecks(info, 61, 253);
}

function drawSympathy(info: BurstDrawState): void {
  const { ctx, grow, eye, time, color } = info;
  withTransform(ctx, 173, eye + 0.8, -0.35, grow, () => {
    for (let ridge = 1; ridge <= 27; ridge++) {
      ctx.beginPath();
      ctx.ellipse(
        0,
        0,
        ridge * 4.9,
        ridge * 6,
        -0.16,
        1.44 + ridge * 0.013,
        7.62 - ridge * 0.031,
      );
      ctx.lineWidth = ridge % 5 === 1 ? 3 : 1.4;
      ctx.strokeStyle = ridge % 4 ? color : BONE;
      ctx.stroke();
    }
    drawStar(ctx, 0, 0, 42, BONE, 0.22);
  });
  for (let index = 0; index < 6; index++) {
    const angle = 1.51 + index * 0.71;
    const posX = 174 + Math.cos(angle) * 253 * grow;
    const posY = eye + Math.sin(angle) * 235 * grow;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(175, eye);
    ctx.quadraticCurveTo(
      141 + Math.sin(angle) * 153,
      eye - 23,
      posX,
      posY,
    );
    ctx.stroke();
    withTransform(
      ctx,
      posX,
      posY,
      angle + 0.35 * Math.sin(time * 9 + index),
      grow,
      () => {
        const metal = index % 3 ? color : BONE;
        drawCircle(ctx, 0, 0, 17, BLACK, 9);
        drawCircle(ctx, 0, 0, 17, metal, 5);
        drawPath(ctx, [16, 0, 103, 0], BLACK, 11);
        drawPath(ctx, [16, 0, 103, 0], metal, 6);
        drawPath(ctx, [76, 0, 76, 15, 83, 15, 83, 9, 95, 9, 95, 20], metal, 6);
        drawStar(ctx, -12, -12, 19, BONE);
      },
    );
  }
  drawSpecks(info, 52, 192);
}

const CAIN_BURST_DRAWERS: Record<
  CainBlasphemyId,
  (info: BurstDrawState) => void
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
};

export function drawCainBurstFrame(
  canvas: HTMLCanvasElement,
  blasphemyId: CainBlasphemyId,
  time: number,
  color: string,
  portrait: HTMLImageElement | null,
  eye = CAIN_DEFAULT_EYE_Y,
  variant: CainCardVariant = "classic",
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (time <= 0 || time >= 1) return;

  if (variant === "obsidian") {
    ctx.setTransform(1.2, 0, 0, 1.2, 240, 386);
    ctx.save();
    const grow = ease((time - 0.115) * 3.8);
    ctx.globalAlpha = 1 - smooth((time - 0.66) / 0.34);
    const charge = ease(time * 7);

    ctx.save();
    ctx.globalAlpha *= 1 - smooth((time - 0.18) * 2.7);
    drawGleam(ctx, 749, 296, 236 * charge, `${color}7f`);
    for (let ring = 0; ring < 3; ring++) {
      const span = charge * 160 + ring * 16;
      drawCircle(
        ctx,
        749,
        296,
        span,
        ring === 1 ? BONE : color,
        ring === 0 ? 4 : 1.7,
      );
    }
    const progress = ease((time - 0.018) * 6);
    const beamEnd = 762 - progress * 552;
    const eyeLevel = 314 + progress * (-84.2 + eye * 1.064 - 314);
    drawShape(
      ctx,
      [749, 296, beamEnd, eyeLevel - 5, beamEnd, eyeLevel + 5],
      color,
    );
    drawStar(ctx, beamEnd, eyeLevel, 35 * charge, BONE, 0.36);
    ctx.restore();

    if (grow > 0.001) {
      const drawer = CAIN_BURST_DRAWERS[blasphemyId];
      if (drawer) {
        ctx.save();
        ctx.translate(6.6, -84.2);
        ctx.scale(1.155, 1.064);
        ctx.globalAlpha *= smooth((time - 0.115) * 11);
        drawer({ ctx, grow, eye, time, color, portrait });
        ctx.restore();
      }
    }
    ctx.restore();
    return;
  }

  ctx.setTransform(1.2, 0, 0, 1.2, 240, 230.4);
  ctx.save();
  const grow = ease((time - 0.115) * 3.8);
  ctx.globalAlpha = 1 - smooth((time - 0.66) / 0.34);
  const charge = ease(time * 7);

  ctx.save();
  ctx.globalAlpha *= 1 - smooth((time - 0.18) * 2.7);
  drawGleam(ctx, 868, 309, 175 * charge, `${color}7f`);
  for (let ring = 0; ring < 3; ring++) {
    const span = charge * 95 + ring * 13;
    drawRect(
      ctx,
      868 - span,
      310 - span * 1.53,
      span * 2,
      span * 3.06,
      ring === 1 ? BONE : color,
      ring === 0 ? 4 : 1.7,
    );
  }
  const beamEnd = 858 - ease((time - 0.018) * 6) * 682;
  drawShape(ctx, [871, 308, beamEnd, eye - 5, beamEnd, eye + 5], color);
  drawStar(ctx, beamEnd, eye, 35 * charge, BONE, 0.36);
  ctx.restore();

  if (grow > 0.001) {
    const drawer = CAIN_BURST_DRAWERS[blasphemyId];
    if (drawer) {
      ctx.save();
      ctx.globalAlpha *= smooth((time - 0.115) * 11);
      drawer({ ctx, grow, eye, time, color, portrait });
      ctx.restore();
    }
  }
  ctx.restore();
}
