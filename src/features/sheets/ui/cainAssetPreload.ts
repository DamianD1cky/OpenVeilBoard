import { getIdCardIdentity } from "../domain/idCard";
import type { SheetEnvelope } from "../domain/types";
import {
  CAIN_GRAPHITE_URL,
  CAIN_OBSIDIAN_ASSETS,
  CAIN_OBSIDIAN_BACK_BASE_URL,
  CAIN_OBSIDIAN_BACK_CORNEA_GLINT_URL,
  CAIN_OBSIDIAN_BACK_EYE_APERTURE_URL,
  CAIN_OBSIDIAN_BACK_FLARE_MASK_URL,
  CAIN_OBSIDIAN_BACK_IRIS_INNER_URL,
  CAIN_OBSIDIAN_BACK_IRIS_MASK_URL,
  CAIN_OBSIDIAN_BACK_IRIS_RING_URL,
  CAIN_OBSIDIAN_BACK_PUPIL_CORE_URL,
  CAIN_OBSIDIAN_BACK_TENDRILS_FG_URL,
  CAIN_OBSIDIAN_BACK_TENDRILS_MASK_URL,
  CAIN_OBSIDIAN_BACK_URL,
  CAIN_OBSIDIAN_BACK_UV_SEAL_MASK_URL,
} from "./cainObsidianAssets";
import {
  CAIN_CLASSIC_BACK_CICADA_EYES_URL,
  CAIN_CLASSIC_BACK_CICADA_INK_URL,
  CAIN_CLASSIC_BACK_CICADA_WINGS_MASK_URL,
  CAIN_CLASSIC_BACK_DEPT_CRESTS_URL,
  CAIN_CLASSIC_BACK_RED_SEAL_URL,
  CAIN_CLASSIC_BACK_UV_SEAL_MASK_URL,
} from "./cainClassicAssets";

const decodedImageCache = new Map<string, HTMLImageElement>();
const inflightPreloads = new Map<string, Promise<HTMLImageElement | null>>();

export function getDecodedSheetImage(url: string): HTMLImageElement | null {
  const cached = decodedImageCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return cached;
  }
  return null;
}

export function registerDecodedSheetImage(
  url: string,
  image: HTMLImageElement | null,
): void {
  if (!url || !image || !image.complete || image.naturalWidth <= 0) return;
  if (image.isConnected) return;
  decodedImageCache.set(url, image);
}

export function preloadSheetImage(
  url: string,
): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === "undefined") {
    return Promise.resolve(null);
  }
  const cached = getDecodedSheetImage(url);
  if (cached) {
    return Promise.resolve(cached);
  }
  const inflight = inflightPreloads.get(url);
  if (inflight) {
    return inflight;
  }
  const task = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = "async";
    const finishOk = () => {
      if (img.naturalWidth > 0) {
        decodedImageCache.set(url, img);
        resolve(img);
      } else {
        resolve(null);
      }
    };
    const finalize = () => {
      if (typeof img.decode === "function") {
        img.decode().then(finishOk, finishOk);
      } else {
        finishOk();
      }
    };
    img.onload = finalize;
    img.onerror = () => resolve(null);
    img.src = url;
    if (img.complete && img.naturalWidth > 0) {
      finalize();
    }
  }).finally(() => {
    inflightPreloads.delete(url);
  });
  inflightPreloads.set(url, task);
  return task;
}

export function collectSheetCardAssetUrls(
  sheets: readonly SheetEnvelope[],
): string[] {
  const urls = new Set<string>();
  let hasObsidian = false;
  let hasClassic = false;
  for (const sheet of sheets) {
    const card = getIdCardIdentity(sheet);
    if (card.portraitUrl) {
      urls.add(card.portraitUrl);
    }
    if (card.cainCard) {
      const assets = CAIN_OBSIDIAN_ASSETS[card.cainCard.blasphemy.id];
      urls.add(assets.art);
      if (card.cainCard.variant === "obsidian") {
        urls.add(assets.uvMask);
        hasObsidian = true;
      } else {
        hasClassic = true;
      }
    }
  }
  if (hasClassic) {
    urls.add(CAIN_CLASSIC_BACK_CICADA_INK_URL);
    urls.add(CAIN_CLASSIC_BACK_CICADA_WINGS_MASK_URL);
    urls.add(CAIN_CLASSIC_BACK_CICADA_EYES_URL);
    urls.add(CAIN_CLASSIC_BACK_UV_SEAL_MASK_URL);
    urls.add(CAIN_CLASSIC_BACK_DEPT_CRESTS_URL);
    urls.add(CAIN_CLASSIC_BACK_RED_SEAL_URL);
  }
  if (hasObsidian) {
    urls.add(CAIN_GRAPHITE_URL);
    urls.add(CAIN_OBSIDIAN_BACK_URL);
    urls.add(CAIN_OBSIDIAN_BACK_BASE_URL);
    urls.add(CAIN_OBSIDIAN_BACK_IRIS_RING_URL);
    urls.add(CAIN_OBSIDIAN_BACK_IRIS_INNER_URL);
    urls.add(CAIN_OBSIDIAN_BACK_PUPIL_CORE_URL);
    urls.add(CAIN_OBSIDIAN_BACK_CORNEA_GLINT_URL);
    urls.add(CAIN_OBSIDIAN_BACK_EYE_APERTURE_URL);
    urls.add(CAIN_OBSIDIAN_BACK_TENDRILS_FG_URL);
    urls.add(CAIN_OBSIDIAN_BACK_TENDRILS_MASK_URL);
    urls.add(CAIN_OBSIDIAN_BACK_IRIS_MASK_URL);
    urls.add(CAIN_OBSIDIAN_BACK_FLARE_MASK_URL);
    urls.add(CAIN_OBSIDIAN_BACK_UV_SEAL_MASK_URL);
  }
  return [...urls];
}

export function preloadSheetCardAssets(sheets: readonly SheetEnvelope[]): void {
  if (typeof Image === "undefined" || !sheets.length) return;
  for (const url of collectSheetCardAssetUrls(sheets)) {
    void preloadSheetImage(url);
  }
}

export function preloadCainBlasphemyThumbs(): void {
  if (typeof Image === "undefined") return;
  for (const pair of Object.values(CAIN_OBSIDIAN_ASSETS)) {
    void preloadSheetImage(pair.thumb);
  }
}

export function preloadCainBlasphemyArt(
  blasphemyId: keyof typeof CAIN_OBSIDIAN_ASSETS,
  includeUvMask = false,
): void {
  if (typeof Image === "undefined") return;
  const pair = CAIN_OBSIDIAN_ASSETS[blasphemyId];
  if (!pair) return;
  void preloadSheetImage(pair.art);
  if (includeUvMask) {
    void preloadSheetImage(pair.uvMask);
  }
}

export function preloadAllCainBlasphemyArt(includeUvMask = false): void {
  if (typeof Image === "undefined") return;
  for (const pair of Object.values(CAIN_OBSIDIAN_ASSETS)) {
    void preloadSheetImage(pair.art);
    if (includeUvMask) {
      void preloadSheetImage(pair.uvMask);
    }
  }
}
