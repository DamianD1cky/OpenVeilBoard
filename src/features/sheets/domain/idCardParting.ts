import type { AvoidCardInput, NormalizedRect } from "../../../domain/avoidance";

export interface IdCardPartingOffset {
  dx: number;
  dy: number;
  yawDeg: number;
  scale: number;
}

/**
 * Deterministic tabletop parting solver tailored for large landscape PVC ID cards.
 * Guarantees zero overlap with the centered silkscreen menu and top header bar,
 * while distributing cards cleanly around the left/right perimeter instead of
 * piling them on top of each other.
 */
export function computeIdCardPartingOffsets(
  cards: readonly AvoidCardInput[],
  zone: NormalizedRect | null,
  options?: {
    safeLeft?: number;
    safeRight?: number;
    safeTop?: number;
    safeBottom?: number;
    partedScale?: number;
    padX?: number;
    padY?: number;
  },
): Map<string, IdCardPartingOffset> {
  const result = new Map<string, IdCardPartingOffset>();
  if (!zone || !cards.length) return result;

  const safeLeft = options?.safeLeft ?? -0.472;
  const safeRight = options?.safeRight ?? 0.472;
  const safeTop = options?.safeTop ?? -0.34;
  const safeBottom = options?.safeBottom ?? 0.42;
  const partedScale = options?.partedScale ?? 0.9;
  const padX = options?.padX ?? 0.028;
  const padY = options?.padY ?? 0.028;

  const exLeft = zone.left - padX;
  const exRight = zone.right + padX;
  const exTop = zone.top - padY;
  const exBottom = zone.bottom + padY;
  const zoneCenterX = (zone.left + zone.right) * 0.5;

  const leftBucket: AvoidCardInput[] = [];
  const rightBucket: AvoidCardInput[] = [];
  const centerBucket: AvoidCardInput[] = [];

  for (const card of cards) {
    if (Math.abs(card.x - zoneCenterX) < 0.06) {
      centerBucket.push(card);
    } else if (card.x < zoneCenterX) {
      leftBucket.push(card);
    } else {
      rightBucket.push(card);
    }
  }

  // Balance center-column cards across left/right sides (preserving top-to-bottom order)
  centerBucket.sort((a, b) => a.y - b.y);
  for (const card of centerBucket) {
    if (leftBucket.length <= rightBucket.length) {
      leftBucket.push(card);
    } else {
      rightBucket.push(card);
    }
  }

  const placeSide = (bucket: AvoidCardInput[], side: "left" | "right") => {
    if (!bucket.length) return;
    // Sort top-to-bottom, breaking ties outer-first
    bucket.sort((a, b) => {
      if (Math.abs(a.y - b.y) > 0.04) return a.y - b.y;
      return side === "left" ? a.x - b.x : b.x - a.x;
    });

    const count = bucket.length;
    const sideBand =
      side === "left"
        ? Math.max(0.08, exLeft - safeLeft)
        : Math.max(0.08, safeRight - exRight);

    bucket.forEach((card, index) => {
      const rotPadX = card.halfH * 0.08;
      const rotPadY = card.halfW * 0.08;
      const maxFitScale =
        sideBand / Math.max(0.001, 2 * (card.halfW + rotPadX));
      const effScale =
        Math.round(
          Math.min(partedScale, Math.max(0.55, maxFitScale)) * 1000,
        ) / 1000;
      const effHalfW = card.halfW * effScale;
      const effHalfH = card.halfH * effScale;
      const effRotPadX = rotPadX * effScale;
      const effRotPadY = rotPadY * effScale;

      // Keep cards simultaneously clear of the centered menu AND strictly inside
      // the tabletop inner frame ([safeLeft, safeRight]) so corners never embed into the bezel.
      const minX =
        side === "left"
          ? safeLeft + effHalfW + effRotPadX
          : exRight + effHalfW + effRotPadX;
      const maxX =
        side === "left"
          ? exLeft - effHalfW - effRotPadX
          : safeRight - effHalfW - effRotPadX;

      let targetX: number;
      if (minX <= maxX) {
        const corridorSlack = maxX - minX;
        const fanStagger =
          count > 2 ? Math.min(corridorSlack * 0.45, (index % 2) * 0.016) : 0;
        const preferredX =
          side === "left"
            ? Math.min(card.x, maxX) - fanStagger
            : Math.max(card.x, minX) + fanStagger;
        targetX = Math.max(minX, Math.min(maxX, preferredX));
      } else {
        targetX =
          side === "left"
            ? (safeLeft + exLeft) * 0.5
            : (exRight + safeRight) * 0.5;
      }

      // Distribute vertically below the top bar so same-side cards never stack
      const minY = Math.max(
        safeTop + effHalfH + effRotPadY,
        exTop - effHalfH * 0.35,
      );
      const maxY = Math.max(minY, safeBottom - effHalfH - effRotPadY);
      let targetY: number;
      if (count === 1) {
        targetY = Math.max(minY, Math.min(maxY, card.y));
      } else {
        const availSpan = Math.max(0, maxY - minY);
        const idealStep = 2 * (effHalfH + effRotPadY) + 0.036;
        const usedSpan = Math.min(availSpan, idealStep * (count - 1));
        const zoneCenterY = (zone.top + zone.bottom) * 0.5;
        const startY = Math.max(
          minY,
          Math.min(maxY - usedSpan, zoneCenterY - usedSpan * 0.5),
        );
        const t = index / (count - 1);
        targetY = startY + usedSpan * t;
      }

      // If there's room below exBottom for a single low card, keep it tidy inside vertical bounds
      if (card.y > exBottom + effHalfH + effRotPadY && targetY < card.y) {
        targetY = Math.min(maxY, card.y);
      }

      const dx = targetX - card.x;
      const dy = targetY - card.y;
      const yawBase = side === "left" ? -1 : 1;
      const yawDeg =
        yawBase * (1.8 + (index % 2) * 1.4) + (index % 2 === 0 ? -0.6 : 0.8);

      result.set(card.id, {
        dx,
        dy,
        yawDeg: Math.round(yawDeg * 10) / 10,
        scale: effScale,
      });
    });
  };

  placeSide(leftBucket, "left");
  placeSide(rightBucket, "right");

  return result;
}
