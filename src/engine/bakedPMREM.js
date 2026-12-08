import { Matrix4 } from "./math.js";
import { DataTexture, LinearFilter, loadArrayBuffer } from "./texture.js";

const MAGIC = 0x4d50564f;
const VERSION = 1;
const HEADER_BYTES = 20;
const PIXEL_BYTES = 8;

function validAtlas(width, height, maxMip) {
  const faceSize = 2 ** maxMip;
  return Number.isInteger(maxMip) && maxMip >= 4 && maxMip <= 9 &&
    width === 3 * Math.max(faceSize, 16 * 7) && height === 4 * faceSize;
}

export function packBakedPMREM(width, height, maxMip, pixels) {
  if (!validAtlas(width, height, maxMip) || pixels.byteLength !== width * height * PIXEL_BYTES) {
    throw new Error("Invalid PMREM atlas data");
  }
  const bytes = new Uint8Array(HEADER_BYTES + pixels.byteLength);
  const header = new DataView(bytes.buffer);
  [MAGIC, VERSION, width, height, maxMip].forEach((value, index) => header.setUint32(index * 4, value, true));
  const pixelCount = width * height;
  for (let plane = 0; plane < PIXEL_BYTES; plane++) {
    for (let index = 0; index < pixelCount; index++) {
      bytes[HEADER_BYTES + plane * pixelCount + index] = pixels[index * PIXEL_BYTES + plane];
    }
  }
  return bytes;
}

export function decodeBakedPMREM(buffer) {
  if (buffer.byteLength < HEADER_BYTES) throw new Error("Truncated PMREM atlas");
  const header = new DataView(buffer);
  const width = header.getUint32(8, true);
  const height = header.getUint32(12, true);
  const maxMip = header.getUint32(16, true);
  if (header.getUint32(0, true) !== MAGIC || header.getUint32(4, true) !== VERSION ||
    !validAtlas(width, height, maxMip) || buffer.byteLength !== HEADER_BYTES + width * height * PIXEL_BYTES) {
    throw new Error("Invalid PMREM atlas header or payload size");
  }
  const planar = new Uint8Array(buffer, HEADER_BYTES);
  const pixels = new Uint8Array(planar.length);
  const pixelCount = width * height;
  for (let plane = 0; plane < PIXEL_BYTES; plane++) {
    for (let index = 0; index < pixelCount; index++) {
      pixels[index * PIXEL_BYTES + plane] = planar[plane * pixelCount + index];
    }
  }
  const texture = new DataTexture(pixels, width, height, "rgba16float");
  texture.name = "PMREM.cubeUv:baked";
  texture.minFilter = texture.magFilter = LinearFilter;
  return { texture, maxMip, texelWidth: 1 / width, texelHeight: 1 / height,
    rotation: new Matrix4(), dispose: () => texture.dispose() };
}

export async function loadBakedPMREM(url) {
  const compressed = await loadArrayBuffer(url);
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  return decodeBakedPMREM(await new Response(stream).arrayBuffer());
}
