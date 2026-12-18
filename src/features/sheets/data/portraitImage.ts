import {
  compressImageFile,
  ImageCompressError,
  type CompressedImageResult,
} from "../../../data/imageCompress";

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

export type NormalizedPortrait = CompressedImageResult;

export async function normalizePortraitImage(
  file: File | Blob,
): Promise<NormalizedPortrait> {
  try {
    return await compressImageFile(file, {
      maxEdge: MAX_PORTRAIT_EDGE,
      targetBytes: TARGET_PORTRAIT_BYTES,
      hardMaxBytes: MAX_PORTRAIT_BYTES,
      edgeLadder: EDGE_LADDER,
      qualityLadder: QUALITY_LADDER,
      preferredMime: "image/webp",
      jpegBackground: "#161a24",
    });
  } catch (cause) {
    if (cause instanceof ImageCompressError) {
      throw new PortraitImageError(
        cause.code === "image_too_large"
          ? "portrait_too_large"
          : "portrait_invalid_image",
      );
    }
    throw cause;
  }
}
