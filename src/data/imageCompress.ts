export type ImageCompressErrorCode = "image_too_large" | "invalid_image";

export class ImageCompressError extends Error {
  readonly code: ImageCompressErrorCode;

  constructor(code: ImageCompressErrorCode, message?: string) {
    super(
      message ??
        (code === "image_too_large"
          ? "压缩后图片仍超过大小上限，请更换更小的图片。"
          : "无法读取该图片文件，请选择 JPG、PNG、WebP 或 GIF 图片。"),
    );
    this.name = "ImageCompressError";
    this.code = code;
  }
}

export interface ImageCompressOptions {
  maxEdge: number;
  targetBytes: number;
  hardMaxBytes: number;
  edgeLadder?: readonly number[];
  qualityLadder?: readonly number[];
  preferredMime?: "image/webp" | "image/jpeg";
  jpegBackground?: string;
}

export interface CompressedImageResult {
  blob: Blob;
  mimeType: "image/webp" | "image/jpeg";
  extension: "webp" | "jpg";
  width: number;
  height: number;
}

export const NOTE_IMAGE_COMPRESS_OPTIONS: ImageCompressOptions = {
  maxEdge: 1600,
  targetBytes: 256_000,
  hardMaxBytes: 1_572_864,
  edgeLadder: [1600, 1280, 960, 720],
  qualityLadder: [0.84, 0.74, 0.64, 0.54],
  preferredMime: "image/webp",
  jpegBackground: "#161a24",
};

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

export interface ImageCompressDeps {
  decode?: (file: Blob) => Promise<DecodedImageSource>;
  encode?: (
    source: CanvasImageSource,
    width: number,
    height: number,
    mimeType: "image/webp" | "image/jpeg",
    quality: number,
    jpegBackground: string,
  ) => Promise<Blob | null>;
}

async function defaultDecodeImageSource(file: Blob): Promise<DecodedImageSource> {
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
    throw new ImageCompressError("invalid_image");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new ImageCompressError("invalid_image"));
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
  source: CanvasImageSource,
  width: number,
  height: number,
  mimeType: "image/webp" | "image/jpeg",
  quality: number,
  jpegBackground: string,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (mimeType === "image/jpeg") {
      ctx.fillStyle = jpegBackground;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(source, 0, 0, width, height);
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
    ctx.fillStyle = jpegBackground;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((out) => resolve(out), mimeType, quality),
  );
  return blob && blob.type === mimeType ? blob : null;
}

export function scaleImageDimensions(
  srcWidth: number,
  srcHeight: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(srcWidth, srcHeight);
  if (longest <= maxEdge) {
    return {
      width: Math.max(1, Math.round(srcWidth)),
      height: Math.max(1, Math.round(srcHeight)),
    };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

export async function compressImageFile(
  file: File | Blob,
  options: ImageCompressOptions,
  deps: ImageCompressDeps = {},
): Promise<CompressedImageResult> {
  if (!file || file.size === 0) {
    throw new ImageCompressError("invalid_image");
  }
  const decode = deps.decode ?? defaultDecodeImageSource;
  const encode = deps.encode ?? defaultEncodeCanvas;
  const edgeLadder =
    options.edgeLadder && options.edgeLadder.length > 0
      ? options.edgeLadder
      : [options.maxEdge, Math.round(options.maxEdge * 0.75), Math.round(options.maxEdge * 0.5)];
  const qualityLadder =
    options.qualityLadder && options.qualityLadder.length > 0
      ? options.qualityLadder
      : [0.86, 0.76, 0.66, 0.56];
  const jpegBackground = options.jpegBackground ?? "#161a24";
  const mimeOrder: readonly ("image/webp" | "image/jpeg")[] =
    options.preferredMime === "image/jpeg"
      ? ["image/jpeg", "image/webp"]
      : ["image/webp", "image/jpeg"];

  const decoded = await decode(file);
  try {
    if (decoded.width <= 0 || decoded.height <= 0) {
      throw new ImageCompressError("invalid_image");
    }
    let best: CompressedImageResult | null = null;
    for (const mimeType of mimeOrder) {
      const extension = mimeType === "image/webp" ? "webp" : "jpg";
      let supported = true;
      for (const maxEdge of edgeLadder) {
        const { width, height } = scaleImageDimensions(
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
            jpegBackground,
          );
          if (!blob) {
            supported = false;
            break;
          }
          const candidate: CompressedImageResult = {
            blob,
            mimeType,
            extension,
            width,
            height,
          };
          if (!best || candidate.blob.size < best.blob.size) {
            best = candidate;
          }
          if (candidate.blob.size <= options.targetBytes) {
            return candidate;
          }
        }
        if (!supported) break;
      }
      if (best && best.blob.size <= options.hardMaxBytes) {
        return best;
      }
    }
    if (!best) {
      throw new ImageCompressError("invalid_image");
    }
    if (best.blob.size > options.hardMaxBytes) {
      throw new ImageCompressError("image_too_large");
    }
    return best;
  } finally {
    decoded.close();
  }
}
