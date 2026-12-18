export const MAX_PORTRAIT_BYTES = 1_572_864;
export const TARGET_PORTRAIT_BYTES = 256_000;
export const MAX_PORTRAIT_EDGE = 1024;

const QUALITY_LADDER = [0.86, 0.76, 0.66, 0.56];
const EDGE_LADDER = [1024, 768, 512];

export type PortraitImageErrorCode =
  | "portrait_too_large"
  | "portrait_invalid_image";

export class PortraitImageError extends Error {
  readonly code: PortraitImageErrorCode;

  constructor(code: PortraitImageErrorCode, message?: string) {
    super(
      message ??
        (code === "portrait_too_large"
          ? "压缩后立绘仍超过 1.5 MB，请更换更小的图片。"
          : "无法读取该图片文件，请选择 JPG、PNG、WebP 或 GIF 图片。"),
    );
    this.name = "PortraitImageError";
    this.code = code;
  }
}

export interface NormalizedPortrait {
  blob: Blob;
  mimeType: "image/webp" | "image/jpeg";
  extension: "webp" | "jpg";
  width: number;
  height: number;
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}

async function decodeImageSource(file: Blob): Promise<DecodedSource> {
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
    throw new PortraitImageError("portrait_invalid_image");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new PortraitImageError("portrait_invalid_image"));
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

async function encodeCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  mimeType: "image/webp" | "image/jpeg",
  quality: number,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (mimeType === "image/jpeg") {
      ctx.fillStyle = "#161a24";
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
    ctx.fillStyle = "#161a24";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((out) => resolve(out), mimeType, quality),
  );
  return blob && blob.type === mimeType ? blob : null;
}

function scaleDimensions(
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

export async function normalizePortraitImage(
  file: File | Blob,
): Promise<NormalizedPortrait> {
  if (!file || file.size === 0) {
    throw new PortraitImageError("portrait_invalid_image");
  }
  const decoded = await decodeImageSource(file);
  try {
    if (decoded.width <= 0 || decoded.height <= 0) {
      throw new PortraitImageError("portrait_invalid_image");
    }
    let best: NormalizedPortrait | null = null;
    for (const mimeType of ["image/webp", "image/jpeg"] as const) {
      const extension = mimeType === "image/webp" ? "webp" : "jpg";
      let supported = true;
      for (const maxEdge of EDGE_LADDER) {
        const { width, height } = scaleDimensions(
          decoded.width,
          decoded.height,
          maxEdge,
        );
        for (const quality of QUALITY_LADDER) {
          const blob = await encodeCanvas(
            decoded.source,
            width,
            height,
            mimeType,
            quality,
          );
          if (!blob) {
            supported = false;
            break;
          }
          const candidate: NormalizedPortrait = {
            blob,
            mimeType,
            extension,
            width,
            height,
          };
          if (!best || candidate.blob.size < best.blob.size) {
            best = candidate;
          }
          if (candidate.blob.size <= TARGET_PORTRAIT_BYTES) {
            return candidate;
          }
        }
        if (!supported) break;
      }
      if (best && best.blob.size <= MAX_PORTRAIT_BYTES) {
        return best;
      }
    }
    if (!best) {
      throw new PortraitImageError("portrait_invalid_image");
    }
    if (best.blob.size > MAX_PORTRAIT_BYTES) {
      throw new PortraitImageError("portrait_too_large");
    }
    return best;
  } finally {
    decoded.close();
  }
}
