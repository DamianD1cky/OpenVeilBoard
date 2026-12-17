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
    safeTop?: number;
    safeBottom?: number;
    partedScale?: number;
    padX?: number;
    padY?: number;
  },
): Map<string, IdCardPartingOffset> {
  const result = new Map<string, IdCardPartingOffset>();
  if (!zone || !cards.length) return result;

  const safeTop = options?.safeTop ?? -0.34;
  const safeBottom = options?.safeBottom ?? 0.44;
  const partedScale = options?.partedScale ?? 0.9;
  const padX = options?.padX ?? 0.036;
  const padY = options?.padY ?? 0.032;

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
    bucket.forEach((card, index) => {
      const effHalfW = card.halfW * partedScale;
      const effHalfH = card.halfH * partedScale;

      // Guarantee the inner edge of the card clears the centered menu completely.
      const clearX =
        side === "left" ? exLeft - effHalfW : exRight + effHalfW;
      // Keep outer-side cards at their current X if they already clear the menu;
      // otherwise push them strictly outside exLeft/exRight with a subtle fan stagger.
      const fanStagger = count > 2 ? (index % 2) * 0.022 : 0;
      const targetX =
        side === "left"
          ? Math.min(card.x, clearX) - fanStagger
          : Math.max(card.x, clearX) + fanStagger;

      // Distribute vertically below the top bar so same-side cards never stack
      const minY = Math.max(safeTop + effHalfH, exTop - effHalfH * 0.35);
      const maxY = Math.max(minY, safeBottom - effHalfH);
      let targetY: number;
      if (count === 1) {
        targetY = Math.max(minY, Math.min(maxY, card.y));
      } else {
        const t = index / (count - 1);
        targetY = minY + (maxY - minY) * t;
      }

      // If there's room below exBottom for a single low card, keep it tidy inside vertical bounds
      if (card.y > exBottom + effHalfH && targetY < card.y) {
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
        scale: partedScale,
      });
    });
  };

  placeSide(leftBucket, "left");
  placeSide(rightBucket, "right");

  return result;
}
