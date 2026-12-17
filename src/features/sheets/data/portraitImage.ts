import {
  ImageTranscodeError,
  PORTRAIT_TRANSCODE_PRESET,
  transcodeImage,
  type ImageTranscodeOptions,
  type TranscodedImage,
} from "../../../lib/imageTranscoder.ts";

export const MAX_PORTRAIT_BYTES = PORTRAIT_TRANSCODE_PRESET.maxBytes;
export const TARGET_PORTRAIT_BYTES =
  PORTRAIT_TRANSCODE_PRESET.targetBytes ?? 256_000;
export const MAX_PORTRAIT_EDGE = PORTRAIT_TRANSCODE_PRESET.maxEdge;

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

export type NormalizedPortrait = TranscodedImage;

export async function normalizePortraitImage(
  file: File | Blob,
  overrides?: Partial<Pick<ImageTranscodeOptions, "decode" | "encode">>,
): Promise<NormalizedPortrait> {
  try {
    return await transcodeImage(file, {
      ...PORTRAIT_TRANSCODE_PRESET,
      ...overrides,
    });
  } catch (cause) {
    if (cause instanceof ImageTranscodeError) {
      throw new PortraitImageError(
        cause.code === "too_large"
          ? "portrait_too_large"
          : "portrait_invalid_image",
      );
    }
    throw new PortraitImageError("portrait_invalid_image");
  }
}
