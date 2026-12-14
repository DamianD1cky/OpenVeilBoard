export function bitsetByteLength(gridW: number, gridH: number): number {
  return Math.ceil((gridW * gridH) / 8);
}

export function createEmptyBitset(gridW: number, gridH: number): Uint8Array {
  return new Uint8Array(bitsetByteLength(gridW, gridH));
}

export function cloneBitset(bits: Uint8Array): Uint8Array {
  return new Uint8Array(bits);
}

export function getGridBit(
  bits: Uint8Array,
  gridW: number,
  gridH: number,
  x: number,
  y: number,
): 0 | 1 {
  if (x < 0 || y < 0 || x >= gridW || y >= gridH) return 0;
  const idx = y * gridW + x;
  const byteIndex = idx >> 3;
  if (byteIndex >= bits.length) return 0;
  return ((bits[byteIndex] >> (7 - (idx & 7))) & 1) as 0 | 1;
}

export function setGridBit(
  bits: Uint8Array,
  gridW: number,
  gridH: number,
  x: number,
  y: number,
  value: boolean | 0 | 1,
): boolean {
  if (x < 0 || y < 0 || x >= gridW || y >= gridH) return false;
  const idx = y * gridW + x;
  const byteIndex = idx >> 3;
  if (byteIndex >= bits.length) return false;
  const mask = 1 << (7 - (idx & 7));
  const prev = (bits[byteIndex] & mask) !== 0;
  const next = Boolean(value);
  if (prev === next) return false;
  if (next) bits[byteIndex] |= mask;
  else bits[byteIndex] &= ~mask;
  return true;
}

export function clearTrailingPaddingBits(
  bits: Uint8Array,
  gridW: number,
  gridH: number,
): Uint8Array {
  const totalBits = gridW * gridH;
  const remainder = totalBits & 7;
  if (remainder !== 0 && bits.length > 0) {
    const keepMask = 0xff << (8 - remainder);
    bits[bits.length - 1] &= keepMask & 0xff;
  }
  return bits;
}

export function encodeBitsetBase64(
  bits: Uint8Array,
  gridW?: number,
  gridH?: number,
): string {
  const expected =
    typeof gridW === "number" && typeof gridH === "number"
      ? bitsetByteLength(gridW, gridH)
      : bits.length;
  if (bits.length !== expected) {
    throw new Error("BLUEPRINT_INVALID_BODY");
  }
  const copy = new Uint8Array(bits);
  if (typeof gridW === "number" && typeof gridH === "number") {
    clearTrailingPaddingBits(copy, gridW, gridH);
  }
  let binary = "";
  for (let i = 0; i < copy.length; i += 1) {
    binary += String.fromCharCode(copy[i]);
  }
  return btoa(binary);
}

export function decodeBitsetBase64(
  b64: string,
  gridW: number,
  gridH: number,
): Uint8Array {
  const expected = bitsetByteLength(gridW, gridH);
  if (typeof b64 !== "string") {
    throw new Error("BLUEPRINT_INVALID_BODY");
  }
  let out: Uint8Array;
  try {
    const binary = atob(b64.replace(/\s+/g, ""));
    out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
  } catch {
    throw new Error("BLUEPRINT_INVALID_BODY");
  }
  if (out.length !== expected) {
    throw new Error("BLUEPRINT_INVALID_BODY");
  }
  return clearTrailingPaddingBits(new Uint8Array(out), gridW, gridH);
}

export function andBitsets(
  left: Uint8Array,
  right: Uint8Array,
  gridW: number,
  gridH: number,
): Uint8Array {
  const expected = bitsetByteLength(gridW, gridH);
  const out = new Uint8Array(expected);
  for (let i = 0; i < expected; i += 1) {
    out[i] = (left[i] ?? 0) & (right[i] ?? 0);
  }
  return clearTrailingPaddingBits(out, gridW, gridH);
}

export function fillRectBits(
  bits: Uint8Array,
  gridW: number,
  gridH: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  value: boolean | 0 | 1,
): boolean {
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(gridW - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(gridH - 1, Math.max(y0, y1));
  let changed = false;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (setGridBit(bits, gridW, gridH, x, y, value)) changed = true;
    }
  }
  return changed;
}

export function countSetBits(
  bits: Uint8Array,
  gridW: number,
  gridH: number,
): number {
  let count = 0;
  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      if (getGridBit(bits, gridW, gridH, x, y) === 1) count += 1;
    }
  }
  return count;
}
