export interface NormalizedRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  preferDir?: "left" | "right" | "down" | "up";
}

export interface AvoidCardInput {
  id: string;
  x: number;
  y: number;
  halfW: number;
  halfH: number;
}

export interface AvoidOffset {
  dx: number;
  dy: number;
  yawDeg: number;
}

function rectsOverlap(
  ax: number,
  ay: number,
  ahw: number,
  ahh: number,
  r: NormalizedRect,
  pad = 0,
): boolean {
  return (
    ax + ahw > r.left - pad &&
    ax - ahw < r.right + pad &&
    ay + ahh > r.top - pad &&
    ay - ahh < r.bottom + pad
  );
}

function overlapArea(
  ax: number,
  ay: number,
  ahw: number,
  ahh: number,
  r: NormalizedRect,
): number {
  const ox = Math.max(0, Math.min(ax + ahw, r.right) - Math.max(ax - ahw, r.left));
  const oy = Math.max(0, Math.min(ay + ahh, r.bottom) - Math.max(ay - ahh, r.top));
  return ox * oy;
}

/**
 * Pure deterministic tabletop parting solver.
 * Computes temporary visual offsets so cards overlapping an open floating
 * sub-menu glide cleanly out of the way without mutating persisted note coords.
 */
export function computeAvoidanceOffsets(
  cards: readonly AvoidCardInput[],
  zones: NormalizedRect | readonly NormalizedRect[] | null,
  well?: NormalizedRect | null,
): Map<string, AvoidOffset> {
  const result = new Map<string, AvoidOffset>();
  const activeZones: NormalizedRect[] = Array.isArray(zones)
    ? zones.filter((item): item is NormalizedRect => Boolean(item))
    : zones
      ? [zones as NormalizedRect]
      : [];
  if (!activeZones.length || !cards.length) return result;

  const pad = 0.024;
  const paddedZones: NormalizedRect[] = activeZones.map((zone) => ({
    left: zone.left - pad,
    right: zone.right + pad,
    top: zone.top - pad,
    bottom: zone.bottom + pad,
    preferDir: zone.preferDir,
  }));

  const totalZoneOverlap = (ax: number, ay: number, ahw: number, ahh: number) => {
    let sum = 0;
    for (const z of paddedZones) {
      sum += overlapArea(ax, ay, ahw, ahh, z);
    }
    return sum;
  };

  interface WorkingCard {
    id: string;
    ox: number;
    oy: number;
    x: number;
    y: number;
    halfW: number;
    halfH: number;
    moved: boolean;
  }

  const work: WorkingCard[] = cards.map((c) => ({
    id: c.id,
    ox: c.x,
    oy: c.y,
    x: c.x,
    y: c.y,
    halfW: c.halfW,
    halfH: c.halfH,
    moved: false,
  }));

  const clampTray = (c: WorkingCard) => {
    const minX = -0.485 + c.halfW;
    const maxX = 0.485 - c.halfW;
    const minY = -0.46 + c.halfH;
    const maxY = 0.485 - c.halfH;
    c.x = Math.max(minX, Math.min(maxX, c.x));
    c.y = Math.max(minY, Math.min(maxY, c.y));
  };

  const escapeZone = (c: WorkingCard) => {
    const hitZones = paddedZones.filter((z) =>
      rectsOverlap(c.x, c.y, c.halfW, c.halfH, z),
    );
    if (!hitZones.length) return;
    c.moved = true;
    const minX = -0.485 + c.halfW;
    const maxX = 0.485 - c.halfW;
    const minY = -0.46 + c.halfH;
    const maxY = 0.485 - c.halfH;

    const candidates: Array<{
      dir: string;
      x: number;
      y: number;
      preferDir?: NormalizedRect["preferDir"];
    }> = [];
    for (const pz of hitZones) {
      candidates.push(
        { dir: "left", x: pz.left - c.halfW, y: c.y, preferDir: pz.preferDir },
        { dir: "right", x: pz.right + c.halfW, y: c.y, preferDir: pz.preferDir },
        { dir: "down", x: c.x, y: pz.bottom + c.halfH, preferDir: pz.preferDir },
        { dir: "up", x: c.x, y: pz.top - c.halfH, preferDir: pz.preferDir },
      );
    }
    if (paddedZones.length > 1) {
      const minLeft = Math.min(...paddedZones.map((z) => z.left));
      const maxRight = Math.max(...paddedZones.map((z) => z.right));
      const minTop = Math.min(...paddedZones.map((z) => z.top));
      const maxBottom = Math.max(...paddedZones.map((z) => z.bottom));
      for (const pz of paddedZones) {
        candidates.push(
          { dir: "left", x: minLeft - c.halfW, y: pz.bottom + c.halfH, preferDir: pz.preferDir },
          { dir: "left", x: minLeft - c.halfW, y: pz.top - c.halfH, preferDir: pz.preferDir },
          { dir: "right", x: maxRight + c.halfW, y: pz.bottom + c.halfH, preferDir: pz.preferDir },
          { dir: "down", x: pz.left - c.halfW, y: maxBottom + c.halfH, preferDir: pz.preferDir },
          { dir: "up", x: pz.left - c.halfW, y: minTop - c.halfH, preferDir: pz.preferDir },
        );
      }
    }

    let best = candidates[0];
    let bestScore = Infinity;
    for (const cand of candidates) {
      const cx = Math.max(minX, Math.min(maxX, cand.x));
      const cy = Math.max(minY, Math.min(maxY, cand.y));
      const stillInZone = totalZoneOverlap(cx, cy, c.halfW, c.halfH);
      const inWell = well ? overlapArea(cx, cy, c.halfW, c.halfH, well) : 0;
      const dist = Math.hypot(cx - c.ox, cy - c.oy);
      const prefBonus = cand.dir === cand.preferDir ? -0.06 : 0;
      const score = dist + prefBonus + stillInZone * 18 + inWell * 6;
      if (score < bestScore) {
        bestScore = score;
        best = { dir: cand.dir, x: cx, y: cy };
      }
    }
    c.x = best.x;
    c.y = best.y;
  };

  // Pass 1: push every overlapping card cleanly out of the sub-menu zone
  for (const c of work) escapeZone(c);
  if (!work.some((c) => c.moved)) return result;

  // Pass 2: 6 gentle relaxation steps so pushed cards fan out without piling up
  for (let iter = 0; iter < 6; iter++) {
    for (let i = 0; i < work.length; i++) {
      const a = work[i];
      for (let j = i + 1; j < work.length; j++) {
        const b = work[j];
        if (!a.moved && !b.moved) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const gapX = (a.halfW + b.halfW) * 0.88 - Math.abs(dx);
        const gapY = (a.halfH + b.halfH) * 0.88 - Math.abs(dy);
        if (gapX > 0 && gapY > 0) {
          const pushX = gapX < gapY;
          const sign = pushX ? (dx >= 0 ? 1 : -1) : dy >= 0 ? 1 : -1;
          const amount = (pushX ? gapX : gapY) * 0.45;
          if (a.moved && b.moved) {
            if (pushX) {
              a.x -= sign * amount;
              b.x += sign * amount;
            } else {
              a.y -= sign * amount;
              b.y += sign * amount;
            }
          } else if (a.moved) {
            if (pushX) a.x -= sign * amount * 1.4;
            else a.y -= sign * amount * 1.4;
          } else if (b.moved) {
            if (pushX) b.x += sign * amount * 1.4;
            else b.y += sign * amount * 1.4;
          }
        }
      }
    }
    for (const c of work) {
      if (!c.moved) continue;
      clampTray(c);
      escapeZone(c);
      if (well && rectsOverlap(c.x, c.y, c.halfW, c.halfH, well)) {
        c.x = Math.min(c.x, well.left - c.halfW - 0.015);
        clampTray(c);
      }
    }
  }

  // Pass 3: extreme-crowd fallback -> slide any still-obstructing card smoothly past rim
  for (const [idx, c] of work.entries()) {
    if (!c.moved) continue;
    const cardArea = Math.max(1e-4, 4 * c.halfW * c.halfH);
    const ratio = totalZoneOverlap(c.x, c.y, c.halfW, c.halfH) / cardArea;
    if (ratio > 0.14) {
      const primary =
        paddedZones.find((z) => rectsOverlap(c.x, c.y, c.halfW, c.halfH, z)) ??
        paddedZones[0];
      const zoneCenterX = (primary.left + primary.right) * 0.5;
      const pushLeft =
        Math.abs(zoneCenterX) < 0.01 ? c.ox < zoneCenterX : zoneCenterX > 0;
      c.x = pushLeft ? -0.54 - c.halfW : 0.54 + c.halfW;
    }
    const dx = c.x - c.ox;
    const dy = c.y - c.oy;
    if (Math.hypot(dx, dy) > 0.002) {
      const tiltSign = idx % 2 === 0 ? 1 : -1;
      const yawDeg = tiltSign * Math.min(4.2, Math.hypot(dx, dy) * 14);
      result.set(c.id, { dx, dy, yawDeg });
    }
  }

  return result;
}
