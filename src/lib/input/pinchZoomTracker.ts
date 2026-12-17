export interface PointerSample {
  x: number;
  y: number;
}

export interface PinchStartEvent {
  midX: number;
  midY: number;
  distance: number;
}

export interface PinchMoveEvent {
  midX: number;
  midY: number;
  distance: number;
  scaleDelta: number;
  panDx: number;
  panDy: number;
}

export interface PinchEndEvent {
  cancelled: boolean;
  remainingCount: number;
}

export interface PinchZoomTrackerOptions {
  minDistance?: number;
  onPinchStart?: (event: PinchStartEvent) => void;
  onPinchEnd?: (event: PinchEndEvent) => void;
}

export class PinchZoomTracker {
  private readonly pointers = new Map<number, PointerSample>();
  private readonly minDistance: number;
  private readonly onPinchStart?: (event: PinchStartEvent) => void;
  private readonly onPinchEnd?: (event: PinchEndEvent) => void;
  private pinching = false;
  private lastMidX = 0;
  private lastMidY = 0;
  private lastDistance = 0;

  constructor(options: PinchZoomTrackerOptions = {}) {
    this.minDistance = Math.max(1, options.minDistance ?? 12);
    this.onPinchStart = options.onPinchStart;
    this.onPinchEnd = options.onPinchEnd;
  }

  private readPair(): [PointerSample, PointerSample] | null {
    if (this.pointers.size < 2) return null;
    const iterator = this.pointers.values();
    const first = iterator.next().value;
    const second = iterator.next().value;
    if (!first || !second) return null;
    return [first, second];
  }

  private measure(first: PointerSample, second: PointerSample): PinchStartEvent {
    const midX = (first.x + second.x) * 0.5;
    const midY = (first.y + second.y) * 0.5;
    const distance = Math.max(
      this.minDistance,
      Math.hypot(second.x - first.x, second.y - first.y),
    );
    return { midX, midY, distance };
  }

  onPointerDown(
    pointerId: number,
    x: number,
    y: number,
  ): { active: boolean; started: boolean; ignored: boolean } {
    if (this.pointers.has(pointerId)) {
      this.pointers.set(pointerId, { x, y });
      return { active: this.pinching, started: false, ignored: false };
    }
    if (this.pointers.size >= 2) {
      return { active: this.pinching, started: false, ignored: true };
    }
    this.pointers.set(pointerId, { x, y });
    const pair = this.readPair();
    if (pair) {
      const baseline = this.measure(pair[0], pair[1]);
      this.pinching = true;
      this.lastMidX = baseline.midX;
      this.lastMidY = baseline.midY;
      this.lastDistance = baseline.distance;
      this.onPinchStart?.(baseline);
      return { active: true, started: true, ignored: false };
    }
    return { active: false, started: false, ignored: false };
  }

  onPointerMove(
    pointerId: number,
    x: number,
    y: number,
  ): PinchMoveEvent | null {
    if (!this.pointers.has(pointerId)) return null;
    this.pointers.set(pointerId, { x, y });
    if (!this.pinching) return null;
    const pair = this.readPair();
    if (!pair) return null;
    const next = this.measure(pair[0], pair[1]);
    const scaleDelta =
      this.lastDistance > 0 ? next.distance / this.lastDistance : 1;
    const panDx = next.midX - this.lastMidX;
    const panDy = next.midY - this.lastMidY;
    this.lastMidX = next.midX;
    this.lastMidY = next.midY;
    this.lastDistance = next.distance;
    return {
      midX: next.midX,
      midY: next.midY,
      distance: next.distance,
      scaleDelta,
      panDx,
      panDy,
    };
  }

  onPointerUp(pointerId: number): { ended: boolean; remainingCount: number } {
    return this.releasePointer(pointerId, false);
  }

  onPointerCancel(pointerId: number): { ended: boolean; remainingCount: number } {
    return this.releasePointer(pointerId, true);
  }

  private releasePointer(
    pointerId: number,
    cancelled: boolean,
  ): { ended: boolean; remainingCount: number } {
    if (!this.pointers.delete(pointerId)) {
      return { ended: false, remainingCount: this.pointers.size };
    }
    const wasPinching = this.pinching;
    if (wasPinching && this.pointers.size < 2) {
      this.pinching = false;
      this.lastDistance = 0;
      const remainingCount = this.pointers.size;
      this.onPinchEnd?.({ cancelled, remainingCount });
      return { ended: true, remainingCount };
    }
    return { ended: false, remainingCount: this.pointers.size };
  }

  isPinching(): boolean {
    return this.pinching;
  }

  hasPointer(pointerId: number): boolean {
    return this.pointers.has(pointerId);
  }

  size(): number {
    return this.pointers.size;
  }

  reset(): void {
    const wasPinching = this.pinching;
    this.pointers.clear();
    this.pinching = false;
    this.lastDistance = 0;
    if (wasPinching) {
      this.onPinchEnd?.({ cancelled: true, remainingCount: 0 });
    }
  }
}

export function computeAnchoredViewportTransform(
  current: { scale: number; panX: number; panY: number },
  move: Pick<PinchMoveEvent, "midX" | "midY" | "scaleDelta" | "panDx" | "panDy">,
  bounds: { minScale: number; maxScale: number },
): { scale: number; panX: number; panY: number } {
  const prevMidX = move.midX - move.panDx;
  const prevMidY = move.midY - move.panDy;
  const worldX = (prevMidX - current.panX) / current.scale;
  const worldY = (prevMidY - current.panY) / current.scale;
  const nextScale = Math.max(
    bounds.minScale,
    Math.min(bounds.maxScale, current.scale * move.scaleDelta),
  );
  return {
    scale: nextScale,
    panX: move.midX - worldX * nextScale,
    panY: move.midY - worldY * nextScale,
  };
}
