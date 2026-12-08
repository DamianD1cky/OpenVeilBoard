export const FONT_WENKAI =
  '"LXGW WenKai", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", serif';

export const FONT_WENKAI_MONO =
  '"LXGW WenKai Mono", ui-monospace, "SF Mono", Menlo, monospace';

const requestedChars = new Set();

/**
 * Triggers browser downloads for the exact unicode-range WOFF2 slices of
 * LXGW WenKai needed by offscreen 2D Canvas 3D textures (cards, stamps, ropes).
 */
export function ensureWenKaiLoaded(text) {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const raw = String(text ?? "");
  if (!raw) return;
  let missing = "";
  for (const ch of raw) {
    if (ch <= " ") continue;
    if (!requestedChars.has(ch)) {
      requestedChars.add(ch);
      missing += ch;
    }
  }
  if (!missing) return;
  void document.fonts.load('400 24px "LXGW WenKai"', missing).catch(() => {});
  void document.fonts.load('700 24px "LXGW WenKai"', missing).catch(() => {});
  void document.fonts.load('400 20px "LXGW WenKai Mono"', missing).catch(() => {});
}
