import { renderProceduralCanvases } from "./surfacePresets.js";

self.onmessage = ({ data: kind }) => {
  const bitmaps = renderProceduralCanvases(kind, (size) => new OffscreenCanvas(size, size))
    .map((canvas) => canvas.transferToImageBitmap());
  self.postMessage(bitmaps, bitmaps);
};
