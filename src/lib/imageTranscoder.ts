export type ImageTranscodeErrorCode = "too_large" | "invalid_image";

export class ImageTranscodeError extends Error {
  readonly code: ImageTranscodeErrorCode;

  constructor(code: ImageTranscodeErrorCode, message?: string) {
    super(
      message ??
        (code === "too_large"
          ? "压缩后图片仍超出大小上限，请更换更小的图片。"
          : "无法读取该图片文件，请选择 JPG、PNG、WebP 或 GIF 图片。"),
    );
    this.name = "ImageTranscodeError";
    this.code = code;
  }
}

export type TranscodeMimeType = "image/webp" | "image/jpeg";

export interface TranscodedImage {
  blob: Blob;
  mimeType: TranscodeMimeType;
  extension: "webp" | "jpg";
  width: number;
  height: number;
}

export interface DecodedImageSource {
  source: CanvasImageSource | unknown;
  width: number;
  height: number;
  close(): void;
}

export type ImageDecodeHook = (file: Blob) => Promise<DecodedImageSource>;

export type ImageEncodeHook = (
  source: CanvasImageSource | unknown,
  width: number,
  height: number,
  mimeType: TranscodeMimeType,
  quality: number,
  backgroundFill: string,
) => Promise<Blob | null>;

export interface ImageTranscodeOptions {
  maxEdge: number;
  maxBytes: number;
  targetBytes?: number;
  qualityLadder?: readonly number[];
  edgeLadder?: readonly number[];
  mimeTypes?: readonly TranscodeMimeType[];
  backgroundFill?: string;
  decode?: ImageDecodeHook;
  encode?: ImageEncodeHook;
}

export const PORTRAIT_TRANSCODE_PRESET: Readonly<ImageTranscodeOptions> = {
  maxEdge: 1024,
  maxBytes: 1_572_864,
  targetBytes: 256_000,
  edgeLadder: [1024, 768, 512],
  qualityLadder: [0.86, 0.76, 0.66, 0.56],
  mimeTypes: ["image/webp", "image/jpeg"],
  backgroundFill: "#161a24",
};

export const TACTICAL_MAP_TRANSCODE_PRESET: Readonly<ImageTranscodeOptions> = {
  maxEdge: 2560,
  maxBytes: 4 * 1024 * 1024,
  targetBytes: 2_400_000,
  edgeLadder: [2560, 2048, 1600, 1280],
  qualityLadder: [0.88, 0.8, 0.72, 0.62, 0.52],
  mimeTypes: ["image/webp", "image/jpeg"],
  backgroundFill: "#ece6d9",
};

const DEFAULT_QUALITY_LADDER: readonly number[] = [0.86, 0.76, 0.66, 0.56];
const DEFAULT_MIME_TYPES: readonly TranscodeMimeType[] = [
  "image/webp",
  "image/jpeg",
];

export function scaleDimensions(
  srcWidth: number,
  srcHeight: number,
  maxEdge: number,
): { width: number; height: number } {
  const safeMax = Math.max(1, Math.round(maxEdge));
  const longest = Math.max(srcWidth, srcHeight);
  if (longest <= safeMax) {
    return {
      width: Math.max(1, Math.round(srcWidth)),
      height: Math.max(1, Math.round(srcHeight)),
    };
  }
  const scale = safeMax / longest;
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

export function buildEffectiveEdgeLadder(
  maxEdge: number,
  edgeLadder?: readonly number[],
): number[] {
  const safeMax = Math.max(64, Math.round(maxEdge));
  const raw =
    edgeLadder && edgeLadder.length > 0
      ? edgeLadder
      : [
          safeMax,
          Math.max(64, Math.round(safeMax * 0.78)),
          Math.max(64, Math.round(safeMax * 0.58)),
        ];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const step of raw) {
    const clamped = Math.max(64, Math.min(safeMax, Math.round(step)));
    if (!seen.has(clamped)) {
      seen.add(clamped);
      out.push(clamped);
    }
  }
  if (!out.length) out.push(safeMax);
  out.sort((a, b) => b - a);
  return out;
}

async function defaultDecodeImageSource(
  file: Blob,
): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement below.
    }
  }
  if (typeof Image === "undefined" || typeof URL === "undefined") {
    throw new ImageTranscodeError("invalid_image");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new ImageTranscodeError("invalid_image"));
      element.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      close: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (cause) {
    URL.revokeObjectURL(objectUrl);
    throw cause;
  }
}

async function defaultEncodeCanvas(
  source: CanvasImageSource | unknown,
  width: number,
  height: number,
  mimeType: TranscodeMimeType,
  quality: number,
  backgroundFill: string,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (mimeType === "image/jpeg") {
      ctx.fillStyle = backgroundFill;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
    try {
      const blob = await canvas.convertToBlob({ type: mimeType, quality });
      return blob.type === mimeType ? blob : null;
    } catch {
      return null;
    }
  }
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (mimeType === "image/jpeg") {
    ctx.fillStyle = backgroundFill;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((out) => resolve(out), mimeType, quality),
  );
  return blob && blob.type === mimeType ? blob : null;
}

export async function transcodeImage(
  file: File | Blob,
  options: ImageTranscodeOptions,
): Promise<TranscodedImage> {
  if (!file || file.size === 0) {
    throw new ImageTranscodeError("invalid_image");
  }
  const decode = options.decode ?? defaultDecodeImageSource;
  const encode = options.encode ?? defaultEncodeCanvas;
  const edgeLadder = buildEffectiveEdgeLadder(
    options.maxEdge,
    options.edgeLadder,
  );
  const qualityLadder =
    options.qualityLadder && options.qualityLadder.length > 0
      ? options.qualityLadder
      : DEFAULT_QUALITY_LADDER;
  const mimeTypes =
    options.mimeTypes && options.mimeTypes.length > 0
      ? options.mimeTypes
      : DEFAULT_MIME_TYPES;
  const backgroundFill = options.backgroundFill ?? "#161a24";
  const targetBytes = Math.min(
    options.maxBytes,
    options.targetBytes ?? options.maxBytes,
  );

  const decoded = await decode(file);
  try {
    if (decoded.width <= 0 || decoded.height <= 0) {
      throw new ImageTranscodeError("invalid_image");
    }
    let best: TranscodedImage | null = null;
    for (const mimeType of mimeTypes) {
      const extension: "webp" | "jpg" =
        mimeType === "image/webp" ? "webp" : "jpg";
      let supported = true;
      for (const maxEdge of edgeLadder) {
        const { width, height } = scaleDimensions(
          decoded.width,
          decoded.height,
          maxEdge,
        );
        for (const quality of qualityLadder) {
          const blob = await encode(
            decoded.source,
            width,
            height,
            mimeType,
            quality,
            backgroundFill,
          );
          if (!blob) {
            supported = false;
            break;
          }
          const candidate: TranscodedImage = {
            blob,
            mimeType,
            extension,
            width,
            height,
          };
          if (!best || candidate.blob.size < best.blob.size) {
            best = candidate;
          }
          if (candidate.blob.size <= targetBytes) {
            return candidate;
          }
        }
        if (!supported) break;
      }
      if (best && best.blob.size <= options.maxBytes) {
        return best;
      }
    }
    if (!best) {
      throw new ImageTranscodeError("invalid_image");
    }
    if (best.blob.size > options.maxBytes) {
      throw new ImageTranscodeError("too_large");
    }
    return best;
  } finally {
    decoded.close();
  }
}
