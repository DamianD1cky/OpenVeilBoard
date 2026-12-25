import {
  buildMemorySeed,
  THEATER_BUNDLE_FORMAT,
  THEATER_SCRIPT_VERSION,
  validateTheaterScript,
  type TheaterBundleManifest,
  type TheaterMemorySeed,
  type TheaterScript,
} from "./ir.ts";

export interface BundleAsset {
  mime: string;
  bytes: Uint8Array;
}

export interface LoadedTheaterBundle {
  manifest: TheaterBundleManifest;
  script: TheaterScript;
  memorySeed: TheaterMemorySeed;
  assets: Map<string, BundleAsset>;
}

const MAX_FILES = 128;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 24 * 1024 * 1024;

const ALLOWED_ASSET_MIME: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
};

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let idx = 0; idx < 256; idx += 1) {
    let crc = idx;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[idx] = crc >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let idx = 0; idx < bytes.length; idx += 1) {
    crc = CRC_TABLE[(crc ^ bytes[idx]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function assertSafeZipPath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, "/");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    normalized.endsWith("/") ||
    normalized.includes("..") ||
    /[\x00-\x1f]/.test(normalized)
  ) {
    throw new Error(`Unsafe zip entry path: "${rawPath}"`);
  }
  return normalized;
}

function extOf(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot >= 0 ? path.slice(dot).toLowerCase() : "";
}

function isAllowedBundlePath(path: string): boolean {
  if (
    path === "manifest.json" ||
    path === "script.json" ||
    path === "memory_seed.json"
  ) {
    return true;
  }
  if (
    path.startsWith("assets/puppets/") ||
    path.startsWith("assets/props/") ||
    path.startsWith("assets/stickers/") ||
    path.startsWith("assets/backdrops/") ||
    path.startsWith("assets/audio/")
  ) {
    return Boolean(ALLOWED_ASSET_MIME[extOf(path)]);
  }
  return false;
}

async function runRawStream(
  bytes: Uint8Array,
  mode: "compress" | "decompress",
): Promise<Uint8Array> {
  const StreamCtor =
    mode === "compress"
      ? (globalThis as { CompressionStream?: typeof CompressionStream })
          .CompressionStream
      : (globalThis as { DecompressionStream?: typeof DecompressionStream })
          .DecompressionStream;
  if (!StreamCtor) {
    throw new Error(`Browser/runtime missing ${mode} deflate-raw support`);
  }
  const stream = new StreamCtor("deflate-raw");
  const writer = stream.writable.getWriter();
  const writePromise = writer
    .write(bytes as unknown as BufferSource)
    .then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (mode === "decompress" && total > MAX_FILE_BYTES) {
        await reader.cancel();
        throw new Error("Zip entry exceeds uncompressed safety limit");
      }
      chunks.push(value);
    }
  }
  await writePromise;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

interface RawZipEntry {
  name: string;
  data: Uint8Array;
  compress: boolean;
}

async function encodeZip(entries: RawZipEntry[]): Promise<Uint8Array> {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;
  const canDeflate =
    typeof (globalThis as { CompressionStream?: unknown }).CompressionStream ===
    "function";

  for (const entry of entries) {
    const nameBytes = TEXT_ENCODER.encode(entry.name);
    const uncompressed = entry.data;
    const checksum = crc32(uncompressed);
    let method = 0;
    let payload = uncompressed;

    if (entry.compress && canDeflate && uncompressed.byteLength > 128) {
      try {
        const deflated = await runRawStream(uncompressed, "compress");
        if (deflated.byteLength < uncompressed.byteLength) {
          method = 8;
          payload = deflated;
        }
      } catch {
        method = 0;
        payload = uncompressed;
      }
    }

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, method, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x5421, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, payload.byteLength, true);
    localView.setUint32(22, uncompressed.byteLength, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, payload);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, method, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, 0x5421, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, payload.byteLength, true);
    centralView.setUint32(24, uncompressed.byteLength, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    localOffset += localHeader.byteLength + payload.byteLength;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.byteLength;

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, localOffset, true);
  eocdView.setUint16(20, 0, true);

  const totalBytes = localOffset + centralSize + eocd.byteLength;
  const output = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.byteLength;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.byteLength;
  }
  output.set(eocd, cursor);
  return output;
}

async function decodeZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  if (bytes.byteLength < 22) {
    throw new Error("Invalid zip archive: file too short");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  for (let offset = bytes.byteLength - 22; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid zip archive: missing central directory");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  if (entryCount > MAX_FILES) {
    throw new Error(`Zip archive exceeds maximum file count (${MAX_FILES})`);
  }
  const centralSize = view.getUint32(eocdOffset + 12, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);
  if (centralOffset + centralSize > eocdOffset) {
    throw new Error("Invalid zip archive: central directory out of bounds");
  }

  const files = new Map<string, Uint8Array>();
  let cursor = centralOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < entryCount; idx += 1) {
    if (cursor + 46 > centralOffset + centralSize) {
      throw new Error("Invalid zip archive: truncated central header");
    }
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("Invalid zip archive: corrupt central header signature");
    }
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const rawName = TEXT_DECODER.decode(
      bytes.subarray(cursor + 46, cursor + 46 + nameLen),
    );
    cursor += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith("/")) {
      continue;
    }

    const safePath = assertSafeZipPath(rawName);
    if (!isAllowedBundlePath(safePath)) {
      throw new Error(`Disallowed file in theater bundle: "${safePath}"`);
    }
    if (uncompressedSize > MAX_FILE_BYTES) {
      throw new Error(`File "${safePath}" exceeds 8 MiB safety limit`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_BYTES) {
      throw new Error("Theater bundle exceeds 24 MiB total uncompressed limit");
    }

    if (localHeaderOffset + 30 > bytes.byteLength) {
      throw new Error(`Corrupt local header offset for "${safePath}"`);
    }
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Corrupt local header signature for "${safePath}"`);
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new Error(`Truncated payload for "${safePath}"`);
    }

    const rawPayload = bytes.subarray(dataStart, dataEnd);
    let data: Uint8Array;
    if (method === 0) {
      data = rawPayload.slice();
    } else if (method === 8) {
      data = await runRawStream(rawPayload, "decompress");
    } else {
      throw new Error(`Unsupported zip compression method ${method}`);
    }

    if (data.byteLength !== uncompressedSize) {
      throw new Error(`Size mismatch for "${safePath}"`);
    }
    if (crc32(data) !== expectedCrc) {
      throw new Error(`CRC32 mismatch for "${safePath}"`);
    }
    files.set(safePath, data);
  }

  return files;
}

export async function packTheaterBundle(
  script: TheaterScript,
  assets: Map<string, BundleAsset> = new Map(),
): Promise<Uint8Array> {
  const validScript = validateTheaterScript(script);
  const memorySeed = buildMemorySeed(validScript);
  const assetPaths: string[] = [];
  const entries: RawZipEntry[] = [];

  for (const [rawPath, asset] of assets.entries()) {
    const safePath = assertSafeZipPath(rawPath);
    if (!isAllowedBundlePath(safePath)) {
      throw new Error(`Disallowed asset path "${safePath}"`);
    }
    if (asset.bytes.byteLength > MAX_FILE_BYTES) {
      throw new Error(`Asset "${safePath}" exceeds 8 MiB limit`);
    }
    assetPaths.push(safePath);
    entries.push({
      name: safePath,
      data: asset.bytes,
      compress: extOf(safePath) === ".svg",
    });
  }

  const beatCount = validScript.skits.reduce(
    (sum, skit) => sum + skit.beats.length,
    0,
  );
  const manifest: TheaterBundleManifest = {
    format: THEATER_BUNDLE_FORMAT,
    version: THEATER_SCRIPT_VERSION,
    scriptId: validScript.id,
    title: validScript.title,
    campaignName: validScript.campaignName,
    skitCount: validScript.skits.length,
    beatCount,
    exportedAt: new Date().toISOString(),
    assetPaths: assetPaths.sort(),
  };

  entries.unshift(
    {
      name: "manifest.json",
      data: TEXT_ENCODER.encode(JSON.stringify(manifest, null, 2)),
      compress: true,
    },
    {
      name: "script.json",
      data: TEXT_ENCODER.encode(JSON.stringify(validScript, null, 2)),
      compress: true,
    },
    {
      name: "memory_seed.json",
      data: TEXT_ENCODER.encode(JSON.stringify(memorySeed, null, 2)),
      compress: true,
    },
  );

  return encodeZip(entries);
}

export async function unpackTheaterBundle(
  bytes: Uint8Array,
): Promise<LoadedTheaterBundle> {
  const files = await decodeZip(bytes);
  const manifestBytes = files.get("manifest.json");
  const scriptBytes = files.get("script.json");
  if (!manifestBytes || !scriptBytes) {
    throw new Error("Theater bundle missing manifest.json or script.json");
  }

  const rawManifest = JSON.parse(
    TEXT_DECODER.decode(manifestBytes),
  ) as Partial<TheaterBundleManifest>;
  if (
    rawManifest.format !== THEATER_BUNDLE_FORMAT ||
    rawManifest.version !== THEATER_SCRIPT_VERSION
  ) {
    throw new Error("Unsupported theater bundle manifest format");
  }

  const script = validateTheaterScript(
    JSON.parse(TEXT_DECODER.decode(scriptBytes)),
  );
  const memorySeedBytes = files.get("memory_seed.json");
  const memorySeed = memorySeedBytes
    ? (JSON.parse(TEXT_DECODER.decode(memorySeedBytes)) as TheaterMemorySeed)
    : buildMemorySeed(script);

  const assets = new Map<string, BundleAsset>();
  for (const [path, fileBytes] of files.entries()) {
    if (path.startsWith("assets/")) {
      const mime = ALLOWED_ASSET_MIME[extOf(path)] ?? "application/octet-stream";
      assets.set(path, { mime, bytes: fileBytes });
    }
  }

  const manifest: TheaterBundleManifest = {
    format: THEATER_BUNDLE_FORMAT,
    version: THEATER_SCRIPT_VERSION,
    scriptId: script.id,
    title: script.title,
    campaignName: script.campaignName,
    skitCount: script.skits.length,
    beatCount: script.skits.reduce((sum, skit) => sum + skit.beats.length, 0),
    exportedAt:
      typeof rawManifest.exportedAt === "string"
        ? rawManifest.exportedAt
        : new Date().toISOString(),
    assetPaths: Array.from(assets.keys()).sort(),
  };

  return { manifest, script, memorySeed, assets };
}
