import { getIdCardIdentity } from "../domain/idCard.ts";
import type { SheetEnvelope } from "../domain/types.ts";

const ISO_ID1_RATIO = 54 / 85.6;
const PURE_CQW_EXPORT_WIDTH = 1712;
const PURE_CQW_EXPORT_HEIGHT = 1080;
const CLAMPED_CARD_SCALE = 4;

const dataUrlCache = new Map<string, Promise<string | null>>();

function sanitizeFilenameSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function buildIdCardDownloadBasename(sheet: SheetEnvelope): string {
  const card = getIdCardIdentity(sheet);
  const namePart = sanitizeFilenameSegment(card.name || "未命名");
  const serialPart = sanitizeFilenameSegment(card.serial || "");
  let styleTag = "证件";
  if (card.cainCard) {
    styleTag =
      card.cainCard.variant === "obsidian" ? "CAIN黑卡" : "CAIN白卡";
  } else if (card.cocCard) {
    styleTag = card.cocCard.era === "modern" ? "CoC现代" : "CoC1920s";
  } else if (card.dndCard) {
    styleTag =
      card.dndCard.variant === "obsidian" ? "DnD黑金" : "DnD经典";
  }
  const parts = [namePart, serialPart, styleTag].filter(Boolean);
  return parts.join("-") || "veilboard-id-card";
}

export function buildIdCardDownloadFilename(
  sheet: SheetEnvelope,
  side?: "front" | "back",
): string {
  const base = buildIdCardDownloadBasename(sheet);
  if (side === "front") return `${base}-正面.png`;
  if (side === "back") return `${base}-背面.png`;
  return `${base}.png`;
}

export function buildIdCardBundleFilename(sheet: SheetEnvelope): string {
  return `${buildIdCardDownloadBasename(sheet)}-双面.zip`;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface StoredZipEntry {
  name: string;
  data: Uint8Array;
}

export function buildStoredZipBytes(
  entries: readonly StoredZipEntry[],
  timestamp: Date = new Date(),
): Uint8Array {
  const encoder = new TextEncoder();
  const dosYear = Math.max(0, Math.min(127, timestamp.getFullYear() - 1980));
  const dosDate =
    (dosYear << 9) |
    ((timestamp.getMonth() + 1) << 5) |
    timestamp.getDate();
  const dosTime =
    (timestamp.getHours() << 11) |
    (timestamp.getMinutes() << 5) |
    Math.floor(timestamp.getSeconds() / 2);

  const prepared = entries.map((entry) => {
    const nameBytes = encoder.encode(entry.name);
    const crc = computeCrc32(entry.data);
    return {
      nameBytes,
      data: entry.data,
      crc,
      localOffset: 0,
    };
  });

  let totalLocalSize = 0;
  let totalCentralSize = 0;
  for (const item of prepared) {
    item.localOffset = totalLocalSize;
    totalLocalSize += 30 + item.nameBytes.length + item.data.length;
    totalCentralSize += 46 + item.nameBytes.length;
  }

  const totalSize = totalLocalSize + totalCentralSize + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  let cursor = 0;
  for (const item of prepared) {
    view.setUint32(cursor, 0x04034b50, true);
    view.setUint16(cursor + 4, 20, true);
    view.setUint16(cursor + 6, 0x0800, true);
    view.setUint16(cursor + 8, 0, true);
    view.setUint16(cursor + 10, dosTime, true);
    view.setUint16(cursor + 12, dosDate, true);
    view.setUint32(cursor + 14, item.crc, true);
    view.setUint32(cursor + 18, item.data.length, true);
    view.setUint32(cursor + 22, item.data.length, true);
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true);
    cursor += 30;
    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
    output.set(item.data, cursor);
    cursor += item.data.length;
  }

  const centralStart = cursor;
  for (const item of prepared) {
    view.setUint32(cursor, 0x02014b50, true);
    view.setUint16(cursor + 4, 20, true);
    view.setUint16(cursor + 6, 20, true);
    view.setUint16(cursor + 8, 0x0800, true);
    view.setUint16(cursor + 10, 0, true);
    view.setUint16(cursor + 12, dosTime, true);
    view.setUint16(cursor + 14, dosDate, true);
    view.setUint32(cursor + 16, item.crc, true);
    view.setUint32(cursor + 20, item.data.length, true);
    view.setUint32(cursor + 24, item.data.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true);
    view.setUint16(cursor + 32, 0, true);
    view.setUint16(cursor + 34, 0, true);
    view.setUint16(cursor + 36, 0, true);
    view.setUint32(cursor + 38, 0, true);
    view.setUint32(cursor + 42, item.localOffset, true);
    cursor += 46;
    output.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
  }

  view.setUint32(cursor, 0x06054b50, true);
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, prepared.length, true);
  view.setUint16(cursor + 10, prepared.length, true);
  view.setUint32(cursor + 12, totalCentralSize, true);
  view.setUint32(cursor + 16, centralStart, true);
  view.setUint16(cursor + 20, 0, true);

  return output;
}

export interface CardExportDimensions {
  layoutWidth: number;
  layoutHeight: number;
  outputWidth: number;
  outputHeight: number;
}

export function resolveCardExportDimensions(
  cardElement: HTMLElement,
): CardExportDimensions {
  const isPureCqw =
    cardElement.classList.contains("cain-id-shell") ||
    cardElement.classList.contains("trpg-id-shell") ||
    cardElement.classList.contains("phys-id-back");
  if (isPureCqw) {
    return {
      layoutWidth: PURE_CQW_EXPORT_WIDTH,
      layoutHeight: PURE_CQW_EXPORT_HEIGHT,
      outputWidth: PURE_CQW_EXPORT_WIDTH,
      outputHeight: PURE_CQW_EXPORT_HEIGHT,
    };
  }
  const offsetW = cardElement.offsetWidth;
  const offsetH = cardElement.offsetHeight;
  const rect =
    offsetW > 0 && offsetH > 0
      ? { width: offsetW, height: offsetH }
      : cardElement.getBoundingClientRect();
  const aspect =
    rect.width > 0 && rect.height > 0
      ? rect.height / rect.width
      : ISO_ID1_RATIO;
  const layoutWidth = Math.max(
    420,
    Math.min(520, Math.round(rect.width || 460)),
  );
  const layoutHeight = Math.max(1, Math.round(layoutWidth * aspect));
  return {
    layoutWidth,
    layoutHeight,
    outputWidth: layoutWidth * CLAMPED_CARD_SCALE,
    outputHeight: layoutHeight * CLAMPED_CARD_SCALE,
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("FILE_READER_NON_STRING"));
      }
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("FILE_READER_ERROR"));
    reader.readAsDataURL(blob);
  });
}

function resolveAbsoluteUrl(rawUrl: string, baseHref: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;
  if (trimmed.startsWith("data:")) return trimmed;
  try {
    return new URL(trimmed, baseHref).href;
  } catch {
    return null;
  }
}

function fetchAsDataUrl(
  rawUrl: string,
  baseHref = window.location.href,
): Promise<string | null> {
  const resolved = resolveAbsoluteUrl(rawUrl, baseHref);
  if (!resolved) return Promise.resolve(null);
  if (resolved.startsWith("data:")) return Promise.resolve(resolved);

  const cached = dataUrlCache.get(resolved);
  if (cached) return cached;

  const task = (async () => {
    try {
      const sameOrigin = resolved.startsWith(window.location.origin);
      const response = await fetch(resolved, {
        mode: "cors",
        credentials: sameOrigin ? "same-origin" : "omit",
      });
      if (!response.ok) return null;
      const blob = await response.blob();
      return await blobToDataUrl(blob);
    } catch {
      return null;
    }
  })();

  dataUrlCache.set(resolved, task);
  return task;
}

const CSS_URL_PATTERN = /url\(\s*(['"]?)([^)'"]+)\1\s*\)/g;

async function inlineCssUrls(
  cssText: string,
  baseHref: string,
): Promise<string> {
  if (!cssText.includes("url(")) return cssText;
  const matches = Array.from(cssText.matchAll(CSS_URL_PATTERN));
  if (!matches.length) return cssText;

  const uniqueRawUrls = new Set<string>();
  for (const match of matches) {
    const raw = (match[2] ?? "").trim();
    if (!raw || raw.startsWith("data:") || raw.startsWith("#")) continue;
    uniqueRawUrls.add(raw);
  }
  if (!uniqueRawUrls.size) return cssText;

  const replacements = new Map<string, string>();
  await Promise.all(
    Array.from(uniqueRawUrls).map(async (raw) => {
      const dataUrl = await fetchAsDataUrl(raw, baseHref);
      if (dataUrl) {
        replacements.set(raw, dataUrl);
      }
    }),
  );

  if (!replacements.size) return cssText;

  return cssText.replace(
    CSS_URL_PATTERN,
    (fullMatch, _quote: string, rawUrl: string) => {
      const replacement = replacements.get(rawUrl.trim());
      return replacement ? `url("${replacement}")` : fullMatch;
    },
  );
}

async function collectInlinedDocumentCss(): Promise<string> {
  const chunks: string[] = [];
  const sheets = Array.from(document.styleSheets);
  for (const sheet of sheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    const baseHref = sheet.href || window.location.href;
    const rawCss = Array.from(rules)
      .map((rule) => rule.cssText)
      .join("\n");
    if (!rawCss.trim()) continue;
    chunks.push(await inlineCssUrls(rawCss, baseHref));
  }
  return chunks.join("\n");
}

async function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const timer = window.setTimeout(resolve, 4000);
          const done = () => {
            window.clearTimeout(timer);
            resolve();
          };
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
        }),
    ),
  );
}

function captureLoadedImageFallback(img: HTMLImageElement): string | null {
  if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }
  try {
    const scratch = document.createElement("canvas");
    scratch.width = img.naturalWidth;
    scratch.height = img.naturalHeight;
    const ctx = scratch.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return scratch.toDataURL("image/png");
  } catch {
    return null;
  }
}

function findCardRoot(host: HTMLElement): HTMLElement | null {
  if (
    host.matches(".cain-id-shell, .trpg-id-shell, .pvc-id-card, .phys-id-back")
  ) {
    return host;
  }
  return host.querySelector<HTMLElement>(
    ".cain-id-shell, .trpg-id-shell, .pvc-id-card, .phys-id-back",
  );
}

function escapeCdata(cssText: string): string {
  return cssText.replace(/\]\]>/g, "]]]]><![CDATA[>");
}

function buildRootAttributesAndVars(): {
  svgAttrs: string;
  rootVarsStyle: string;
} {
  const docEl = document.documentElement;
  const attrParts: string[] = [];
  for (const attr of Array.from(docEl.attributes)) {
    if (!attr.name.startsWith("data-")) continue;
    const escaped = attr.value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;");
    attrParts.push(`${attr.name}="${escaped}"`);
  }

  const varDecls: string[] = ["--tabletop-light-lit-rgb: 255, 255, 255"];
  const inlineStyle = docEl.style;
  for (let index = 0; index < inlineStyle.length; index++) {
    const prop = inlineStyle[index];
    if (!prop || !prop.startsWith("--")) continue;
    if (prop === "--tabletop-light-lit-rgb") continue;
    const val = inlineStyle.getPropertyValue(prop).trim();
    if (val) {
      varDecls.push(`${prop}: ${val}`);
    }
  }
  const computed = window.getComputedStyle(docEl);
  for (const prop of [
    "--font-body",
    "--font-mono",
    "--font-display",
    "--term-ink",
    "--term-bg",
    "--term-line",
  ]) {
    const val = computed.getPropertyValue(prop).trim();
    if (val) {
      varDecls.push(`${prop}: ${val}`);
    }
  }

  return {
    svgAttrs: attrParts.length ? ` ${attrParts.join(" ")}` : "",
    rootVarsStyle: varDecls.join("; "),
  };
}

export async function renderIdCardElementToPngBlob(
  hostElement: HTMLElement,
): Promise<Blob> {
  const cardEl = findCardRoot(hostElement);
  if (!cardEl) {
    throw new Error("ID_CARD_ELEMENT_NOT_FOUND");
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }
  await waitForImages(cardEl);

  const dims = resolveCardExportDimensions(cardEl);
  const liveCanvases = Array.from(cardEl.querySelectorAll("canvas"));
  const canvasSnapshots = liveCanvases.map((canvas) => {
    if (canvas.closest(".phys-card-light-layer")) return null;
    try {
      return canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  });
  const liveImages = Array.from(cardEl.querySelectorAll("img"));

  const clone = cardEl.cloneNode(true) as HTMLElement;

  const clonedCanvases = Array.from(clone.querySelectorAll("canvas"));
  clonedCanvases.forEach((clonedCanvas, index) => {
    const dataUrl = canvasSnapshots[index];
    if (!dataUrl) {
      clonedCanvas.remove();
      return;
    }
    const replacement = document.createElement("img");
    replacement.src = dataUrl;
    replacement.className = clonedCanvas.className;
    replacement.alt = "";
    const ariaHidden = clonedCanvas.getAttribute("aria-hidden");
    if (ariaHidden !== null) {
      replacement.setAttribute("aria-hidden", ariaHidden);
    }
    const inlineCss = clonedCanvas.getAttribute("style");
    replacement.setAttribute(
      "style",
      `${inlineCss ? `${inlineCss}; ` : ""}width: 100%; height: 100%; display: block;`,
    );
    clonedCanvas.replaceWith(replacement);
  });

  clone
    .querySelectorAll(".phys-card-light-layer")
    .forEach((node) => node.remove());

  for (const draftClass of [
    "cain-pvc-card--draft",
    "phys-pvc-card--draft",
    "trpg-pvc-card--draft",
  ]) {
    clone.classList.remove(draftClass);
    clone
      .querySelectorAll(`.${draftClass}`)
      .forEach((el) => el.classList.remove(draftClass));
  }

  for (const transientAttr of [
    "data-hovered",
    "data-tilting",
    "data-manual-burst",
  ]) {
    clone.removeAttribute(transientAttr);
    clone
      .querySelectorAll(`[${transientAttr}]`)
      .forEach((el) => el.removeAttribute(transientAttr));
  }

  const clonedImages = Array.from(clone.querySelectorAll("img"));
  await Promise.all(
    clonedImages.map(async (clonedImg, index) => {
      clonedImg.removeAttribute("srcset");
      clonedImg.removeAttribute("loading");
      const rawSrc = clonedImg.getAttribute("src") ?? "";
      if (!rawSrc || rawSrc.startsWith("data:")) return;
      const fetched = await fetchAsDataUrl(rawSrc);
      if (fetched) {
        clonedImg.setAttribute("src", fetched);
        return;
      }
      const liveMatch = liveImages[index];
      const fallback = liveMatch ? captureLoadedImageFallback(liveMatch) : null;
      if (fallback) {
        clonedImg.setAttribute("src", fallback);
      } else {
        clonedImg.removeAttribute("src");
      }
    }),
  );

  const styledElements: Element[] = [
    clone,
    ...Array.from(clone.querySelectorAll("[style]")),
  ];
  await Promise.all(
    styledElements.map(async (element) => {
      const styleText = element.getAttribute("style");
      if (!styleText || !styleText.includes("url(")) return;
      const inlined = await inlineCssUrls(styleText, window.location.href);
      element.setAttribute("style", inlined);
    }),
  );

  const documentCss = await collectInlinedDocumentCss();
  const { svgAttrs, rootVarsStyle } = buildRootAttributesAndVars();

  const wrapper = document.createElement("div");
  wrapper.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  wrapper.className = "ovb-export-root";
  wrapper.setAttribute("style", rootVarsStyle);
  wrapper.appendChild(clone);

  const serializedHtml = new XMLSerializer().serializeToString(wrapper);
  const exportResetCss = `
*, *::before, *::after {
  animation: none !important;
  transition: none !important;
}
.ovb-export-root {
  margin: 0;
  padding: 0;
  width: ${dims.layoutWidth}px;
  height: ${dims.layoutHeight}px;
  overflow: hidden;
  background: transparent;
  box-sizing: border-box;
  --id3d-nx: 0;
  --id3d-ny: 0;
  --id3d-eye-gx: 0;
  --id3d-eye-gy: 0;
  --id3d-tilt-mag: 0;
  --id3d-light-x: 36%;
  --id3d-light-y: 44%;
  --id3d-light-mix: 0;
  --id3d-uv-seal: 0;
  --id3d-uv-sweep: 50%;
  --id3d-foil: 50%;
  --id3d-foil-hue: 0deg;
  --id3d-back-glare: 24%;
  --id3d-back-glare-y: 50%;
  --id3d-back-glare-opacity: 0;
}
.ovb-export-root > .cain-id-shell,
.ovb-export-root > .trpg-id-shell,
.ovb-export-root > .pvc-id-card,
.ovb-export-root > .phys-id-back {
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  margin: 0 !important;
  transform: none !important;
  box-shadow: none !important;
}
.ovb-export-root > .phys-id-back {
  border-radius: 2.96cqw !important;
}
.ovb-export-root .cain-pvc-card,
.ovb-export-root .trpg-pvc-card,
.ovb-export-root .phys-pvc-card,
.ovb-export-root .term-dossier-card {
  box-shadow: none !important;
}
.ovb-export-root .phys-id-back-glare,
.ovb-export-root .phys-id-back-scan-tag {
  display: none !important;
}
`;

  const svgMarkup = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.outputWidth}" height="${dims.outputHeight}" viewBox="0 0 ${dims.layoutWidth} ${dims.layoutHeight}"${svgAttrs}>`,
    `<style><![CDATA[${escapeCdata(`${documentCss}\n${exportResetCss}`)}]]></style>`,
    `<foreignObject x="0" y="0" width="${dims.layoutWidth}" height="${dims.layoutHeight}">`,
    serializedHtml,
    `</foreignObject>`,
    `</svg>`,
  ].join("");

  const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;

  const image = new Image();
  image.decoding = "sync";
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("SVG_EXPORT_IMAGE_LOAD_FAILED"));
    image.src = svgDataUrl;
  });
  if (typeof image.decode === "function") {
    try {
      await image.decode();
    } catch {
      // Some browsers reject decode() on data-URI SVGs even after onload.
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = dims.outputWidth;
  canvas.height = dims.outputHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("CANVAS_2D_UNAVAILABLE");
  }
  ctx.clearRect(0, 0, dims.outputWidth, dims.outputHeight);
  ctx.drawImage(image, 0, 0, dims.outputWidth, dims.outputHeight);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), "image/png"),
  );
  if (!blob) {
    throw new Error("PNG_ENCODE_FAILED");
  }
  return blob;
}

export function triggerPngBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 60_000);
}

export async function downloadIdCardPng(
  hostElement: HTMLElement,
  sheet: SheetEnvelope,
): Promise<string> {
  const filename = buildIdCardDownloadFilename(sheet);
  const blob = await renderIdCardElementToPngBlob(hostElement);
  triggerPngBlobDownload(blob, filename);
  return filename;
}

export async function downloadIdCardBundle(
  frontHostElement: HTMLElement,
  backHostElement: HTMLElement | null,
  sheet: SheetEnvelope,
): Promise<string> {
  if (!backHostElement) {
    return downloadIdCardPng(frontHostElement, sheet);
  }
  const [frontBlob, backBlob] = await Promise.all([
    renderIdCardElementToPngBlob(frontHostElement),
    renderIdCardElementToPngBlob(backHostElement),
  ]);
  const [frontBuffer, backBuffer] = await Promise.all([
    frontBlob.arrayBuffer(),
    backBlob.arrayBuffer(),
  ]);
  const zipBytes = buildStoredZipBytes([
    {
      name: buildIdCardDownloadFilename(sheet, "front"),
      data: new Uint8Array(frontBuffer),
    },
    {
      name: buildIdCardDownloadFilename(sheet, "back"),
      data: new Uint8Array(backBuffer),
    },
  ]);
  const zipFilename = buildIdCardBundleFilename(sheet);
  const zipBlob = new Blob([zipBytes.buffer as ArrayBuffer], {
    type: "application/zip",
  });
  triggerPngBlobDownload(zipBlob, zipFilename);
  return zipFilename;
}
