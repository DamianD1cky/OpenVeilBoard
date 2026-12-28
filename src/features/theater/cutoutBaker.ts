import type { CastMember } from "./ir.ts";

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load portrait image"));
    img.src = url;
  });
}

/**
 * Bakes any uploaded image into a tactile paper-cutout puppet PNG data URL:
 * - "cutout": dilates alpha into a warm scissor-cut off-white paper border
 * - "polaroid": frames square portraits as a torn-edge paper card with tape
 */
export async function bakePaperCutoutDataUrl(
  sourceUrl: string,
  style: "cutout" | "polaroid",
): Promise<string> {
  const img = await loadImageFromUrl(sourceUrl);
  const canvas = document.createElement("canvas");
  const targetW = 360;
  const targetH = 420;
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return sourceUrl;

  if (style === "polaroid") {
    const padX = 36;
    const padTop = 34;
    const cardW = targetW - padX * 2;
    const cardH = targetH - 64;

    ctx.save();
    ctx.translate(targetW / 2, targetH / 2);
    ctx.rotate(-0.025);
    ctx.translate(-targetW / 2, -targetH / 2);

    // Hand-cut off-white paper card
    ctx.fillStyle = "#faf3e3";
    ctx.strokeStyle = "#dfd2b8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padX, padTop + 4);
    ctx.lineTo(padX + cardW * 0.48, padTop);
    ctx.lineTo(padX + cardW, padTop + 3);
    ctx.lineTo(padX + cardW - 2, padTop + cardH);
    ctx.lineTo(padX + cardW * 0.55, padTop + cardH - 3);
    ctx.lineTo(padX + 2, padTop + cardH + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Photo inner crop
    const photoX = padX + 18;
    const photoY = padTop + 20;
    const photoW = cardW - 36;
    const photoH = cardH - 72;
    ctx.save();
    ctx.beginPath();
    ctx.rect(photoX, photoY, photoW, photoH);
    ctx.clip();
    const scale = Math.max(photoW / img.width, photoH / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    ctx.drawImage(
      img,
      photoX + (photoW - drawW) / 2,
      photoY + (photoH - drawH) / 2,
      drawW,
      drawH,
    );
    ctx.restore();

    // Subtle masking tape at top
    ctx.fillStyle = "rgba(235, 217, 173, 0.85)";
    ctx.save();
    ctx.translate(targetW / 2, padTop + 4);
    ctx.rotate(0.06);
    ctx.fillRect(-38, -12, 76, 22);
    ctx.restore();

    ctx.restore();
    return canvas.toDataURL("image/png");
  }

  // Cutout mode: fit inside canvas with padding for the white die-cut border
  const borderPx = 15;
  const availW = targetW - borderPx * 3.4;
  const availH = targetH - borderPx * 3.4;
  const scale = Math.min(availW / img.width, availH / img.height);
  const drawW = img.width * scale;
  const drawH = img.height * scale;
  const drawX = (targetW - drawW) / 2;
  const drawY = targetH - drawH - borderPx * 1.35;

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = targetW;
  maskCanvas.height = targetH;
  const mctx = maskCanvas.getContext("2d");
  if (!mctx) return sourceUrl;

  mctx.drawImage(img, drawX, drawY, drawW, drawH);
  mctx.globalCompositeOperation = "source-in";
  mctx.fillStyle = "#faf4e6";
  mctx.fillRect(0, 0, targetW, targetH);

  // Stamp radial silhouette for crisp die-cut paper margin
  const steps = 28;
  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2;
    const jitter = 1 + Math.sin(step * 3) * 0.08;
    ctx.drawImage(
      maskCanvas,
      Math.cos(angle) * borderPx * jitter,
      Math.sin(angle) * borderPx * jitter,
    );
  }
  ctx.drawImage(maskCanvas, 0, 0);
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  return canvas.toDataURL("image/png");
}

function detectImageHasTransparency(img: HTMLImageElement): boolean {
  const probe = document.createElement("canvas");
  const pw = Math.min(64, Math.max(8, img.width));
  const ph = Math.min(64, Math.max(8, img.height));
  probe.width = pw;
  probe.height = ph;
  const pctx = probe.getContext("2d");
  if (!pctx) return false;
  pctx.drawImage(img, 0, 0, pw, ph);
  const data = pctx.getImageData(0, 0, pw, ph).data;
  let transparentBorderPixels = 0;
  let totalBorderPixels = 0;
  for (let x = 0; x < pw; x++) {
    for (const y of [0, ph - 1]) {
      totalBorderPixels++;
      if (data[(y * pw + x) * 4 + 3] < 235) transparentBorderPixels++;
    }
  }
  for (let y = 1; y < ph - 1; y++) {
    for (const x of [0, pw - 1]) {
      totalBorderPixels++;
      if (data[(y * pw + x) * 4 + 3] < 235) transparentBorderPixels++;
    }
  }
  return transparentBorderPixels / Math.max(1, totalBorderPixels) > 0.04;
}

/**
 * Bakes any user-imported stage background into a high-resolution tactile
 * paper-cutout diorama flat with a crisp warm-white die-cut border:
 * - Transparent PNG/WebP/SVG: dilates the alpha silhouette into a hand-cut
 *   warm off-white paper margin (#faf4e6) with a subtle archival cardstock edge.
 * - Opaque rectangular scenes (JPG/PNG): frames the illustration inside a
 *   hand-snipped white cardstock cutout border preserving aspect ratio.
 */
export async function bakeBackdropCutoutDataUrl(
  sourceUrl: string,
  style: "cutout" | "raw",
): Promise<string> {
  if (style === "raw") return sourceUrl;
  const img = await loadImageFromUrl(sourceUrl);
  const natW = Math.max(1, img.naturalWidth || img.width);
  const natH = Math.max(1, img.naturalHeight || img.height);

  const maxContentW = 1040;
  const maxContentH = 660;
  const fitScale = Math.min(maxContentW / natW, maxContentH / natH, 1.5);
  const drawW = Math.max(64, Math.round(natW * fitScale));
  const drawH = Math.max(64, Math.round(natH * fitScale));

  const borderPx = Math.round(
    Math.max(14, Math.min(24, Math.max(drawW, drawH) * 0.022)),
  );
  const pad = Math.ceil(borderPx * 1.55);
  const targetW = drawW + pad * 2;
  const targetH = drawH + pad * 2;

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return sourceUrl;

  const hasTransparency = detectImageHasTransparency(img);

  if (hasTransparency) {
    // 1. Subtle outer cardstock rim so the white border reads cleanly on pale surfaces
    const rimCanvas = document.createElement("canvas");
    rimCanvas.width = targetW;
    rimCanvas.height = targetH;
    const rctx = rimCanvas.getContext("2d");
    if (rctx) {
      rctx.drawImage(img, pad, pad, drawW, drawH);
      rctx.globalCompositeOperation = "source-in";
      rctx.fillStyle = "#dfd2b6";
      rctx.fillRect(0, 0, targetW, targetH);

      const rimSteps = 32;
      const rimRadius = borderPx + 2;
      for (let step = 0; step < rimSteps; step += 1) {
        const angle = (step / rimSteps) * Math.PI * 2;
        const jitter = 1 + Math.sin(step * 5) * 0.05;
        ctx.drawImage(
          rimCanvas,
          Math.cos(angle) * rimRadius * jitter,
          Math.sin(angle) * rimRadius * jitter,
        );
      }
    }

    // 2. Crisp warm off-white die-cut paper margin hugging the exact silhouette
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = targetW;
    maskCanvas.height = targetH;
    const mctx = maskCanvas.getContext("2d");
    if (!mctx) return sourceUrl;

    mctx.drawImage(img, pad, pad, drawW, drawH);
    mctx.globalCompositeOperation = "source-in";
    mctx.fillStyle = "#faf4e6";
    mctx.fillRect(0, 0, targetW, targetH);

    const steps = 36;
    for (let step = 0; step < steps; step += 1) {
      const angle = (step / steps) * Math.PI * 2;
      const jitter = 1 + Math.sin(step * 5) * 0.05;
      ctx.drawImage(
        maskCanvas,
        Math.cos(angle) * borderPx * jitter,
        Math.sin(angle) * borderPx * jitter,
      );
    }
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.drawImage(img, pad, pad, drawW, drawH);
    return canvas.toDataURL("image/png");
  }

  // Opaque rectangular image: hand-snipped cardstock diorama flat with warm white cutout margin
  const left = pad - borderPx;
  const top = pad - borderPx;
  const right = pad + drawW + borderPx;
  const bottom = pad + drawH + borderPx;
  const chamfer = Math.round(borderPx * 0.35);

  const traceHandCutRect = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    c.moveTo(left + chamfer, top + 1);
    c.lineTo(left + (right - left) * 0.28, top - 1);
    c.lineTo(left + (right - left) * 0.56, top + 1.5);
    c.lineTo(left + (right - left) * 0.82, top - 0.8);
    c.lineTo(right - chamfer, top + 1.2);
    c.lineTo(right + 0.8, top + chamfer);
    c.lineTo(right - 1.2, top + (bottom - top) * 0.36);
    c.lineTo(right + 1.1, top + (bottom - top) * 0.72);
    c.lineTo(right - 0.6, bottom - chamfer);
    c.lineTo(right - chamfer, bottom + 0.9);
    c.lineTo(left + (right - left) * 0.68, bottom - 1.2);
    c.lineTo(left + (right - left) * 0.34, bottom + 1.1);
    c.lineTo(left + chamfer, bottom - 0.8);
    c.lineTo(left - 0.9, bottom - chamfer);
    c.lineTo(left + 1.1, top + (bottom - top) * 0.64);
    c.lineTo(left - 1, top + (bottom - top) * 0.28);
    c.lineTo(left + 0.5, top + chamfer);
    c.closePath();
  };

  ctx.save();
  traceHandCutRect(ctx);
  ctx.fillStyle = "#faf4e6";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "#dcd0b4";
  ctx.stroke();

  // Draw the original artwork cleanly inside the warm-white cutout frame
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, drawW, drawH);
  ctx.clip();
  ctx.drawImage(img, pad, pad, drawW, drawH);
  ctx.restore();

  // Subtle archival ink hairline between artwork and white paper border
  ctx.strokeStyle = "rgba(74, 58, 42, 0.16)";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad + 0.5, pad + 0.5, drawW - 1, drawH - 1);
  ctx.restore();

  return canvas.toDataURL("image/png");
}

function wrapCutoutSvg(innerMarkup: string, silhouettePath: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 280" width="240" height="280">
    <defs>
      <filter id="paperGrain" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-color="#2b1912" flood-opacity="0.22"/>
      </filter>
    </defs>
    <g filter="url(#paperGrain)">
      <path d="${silhouettePath}" fill="#fbf5e7" stroke="#fbf5e7" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/>
      <path d="${silhouettePath}" fill="none" stroke="#e4d6ba" stroke-width="2" stroke-linejoin="round" stroke-dasharray="4 2" opacity="0.65"/>
    </g>
    ${innerMarkup}
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function getPresetPuppetSvgDataUrl(member: CastMember): string {
  const accent = member.accentColor || "#c8523b";
  switch (member.avatarPreset) {
    case "detective":
      return wrapCutoutSvg(
        `
        <g>
          <!-- Trenchcoat & shoulders -->
          <path d="M56 266 C60 202 82 182 120 182 C158 182 180 202 184 266 Z" fill="#b78c5a" stroke="#2f2119" stroke-width="4" stroke-linejoin="round"/>
          <path d="M96 184 L120 232 L144 184" fill="#f3ead9" stroke="#2f2119" stroke-width="3.5" stroke-linejoin="round"/>
          <path d="M114 196 L126 196 L129 246 L120 256 L111 246 Z" fill="${accent}" stroke="#2f2119" stroke-width="3"/>
          <path d="M78 188 L108 214 L92 224 L68 206 Z" fill="#9a7246" stroke="#2f2119" stroke-width="3"/>
          <path d="M162 188 L132 214 L148 224 L172 206 Z" fill="#9a7246" stroke="#2f2119" stroke-width="3"/>
          <!-- Neck & face -->
          <rect x="108" y="160" width="24" height="28" rx="8" fill="#f6d5b8" stroke="#2f2119" stroke-width="3.5"/>
          <path d="M80 120 C80 86 160 86 160 120 C160 156 144 174 120 174 C96 174 80 156 80 120 Z" fill="#f8dcc3" stroke="#2f2119" stroke-width="4"/>
          <!-- Messy dark hair -->
          <path d="M78 118 C74 82 98 68 124 70 C152 72 166 90 162 118 C154 102 142 98 134 108 C124 94 108 98 100 112 C90 100 84 108 78 118 Z" fill="#352925" stroke="#2f2119" stroke-width="3.5" stroke-linejoin="round"/>
          <!-- Fedora hat -->
          <ellipse cx="120" cy="84" rx="68" ry="16" fill="#4f433d" stroke="#2f2119" stroke-width="4"/>
          <path d="M80 82 L88 42 C104 34 136 34 152 42 L160 82 Z" fill="#5e5049" stroke="#2f2119" stroke-width="4" stroke-linejoin="round"/>
          <path d="M82 72 Q120 80 158 72 L160 82 Q120 90 80 82 Z" fill="${accent}" stroke="#2f2119" stroke-width="2.5"/>
          <!-- Expressive anime eyes & smirk -->
          <path d="M94 122 L110 126" stroke="#2f2119" stroke-width="3.5" stroke-linecap="round"/>
          <path d="M146 122 L130 126" stroke="#2f2119" stroke-width="3.5" stroke-linecap="round"/>
          <circle cx="102" cy="134" r="5" fill="#2f2119"/>
          <circle cx="100" cy="132" r="1.8" fill="#ffffff"/>
          <circle cx="138" cy="134" r="5" fill="#2f2119"/>
          <circle cx="136" cy="132" r="1.8" fill="#ffffff"/>
          <ellipse cx="92" cy="144" rx="6" ry="3" fill="#e98a77" opacity="0.55"/>
          <ellipse cx="148" cy="144" rx="6" ry="3" fill="#e98a77" opacity="0.55"/>
          <path d="M110 154 Q122 162 134 151" fill="none" stroke="#2f2119" stroke-width="3.2" stroke-linecap="round"/>
          <!-- Magnifying glass prop -->
          <circle cx="176" cy="218" r="17" fill="#d9eef7" stroke="#d19a47" stroke-width="5"/>
          <path d="M168 212 Q173 206 181 209" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none"/>
          <line x1="164" y1="232" x2="152" y2="250" stroke="#5c3924" stroke-width="7" stroke-linecap="round"/>
        </g>
        `,
        "M52 84 C52 68 78 68 84 42 C102 32 138 32 156 42 C162 68 188 68 188 84 C188 96 172 100 162 104 L160 156 C174 176 186 196 194 218 C194 236 186 248 184 266 L56 266 C56 226 62 194 84 176 L80 104 C68 100 52 96 52 84 Z",
      );

    case "scholar":
      return wrapCutoutSvg(
        `
        <g>
          <!-- Long hair back -->
          <path d="M70 106 C62 152 62 204 74 230 L166 230 C178 204 178 152 170 106 Z" fill="#2e3b4e" stroke="#221d1a" stroke-width="4" stroke-linejoin="round"/>
          <!-- Sweater & capelet -->
          <path d="M58 266 C64 202 86 182 120 182 C154 182 176 202 182 266 Z" fill="${accent}" stroke="#221d1a" stroke-width="4" stroke-linejoin="round"/>
          <path d="M84 184 Q120 212 156 184 L168 214 Q120 236 72 214 Z" fill="#efe4cf" stroke="#221d1a" stroke-width="3.5" stroke-linejoin="round"/>
          <circle cx="120" cy="212" r="7" fill="#d49b42" stroke="#221d1a" stroke-width="2.5"/>
          <!-- Face -->
          <rect x="110" y="160" width="20" height="24" rx="7" fill="#fae0ca" stroke="#221d1a" stroke-width="3.5"/>
          <path d="M82 114 C82 78 158 78 158 114 C158 150 142 170 120 170 C98 170 82 150 82 114 Z" fill="#fbe3cf" stroke="#221d1a" stroke-width="4"/>
          <!-- Bangs & beret -->
          <path d="M76 116 C76 74 102 58 122 60 C148 62 166 80 164 116 C154 96 144 92 138 110 C128 90 112 90 104 110 C94 94 84 100 76 116 Z" fill="#35465e" stroke="#221d1a" stroke-width="3.5" stroke-linejoin="round"/>
          <path d="M74 74 C80 42 146 38 166 68 C144 74 96 78 74 74 Z" fill="#8b3a3a" stroke="#221d1a" stroke-width="4" stroke-linejoin="round"/>
          <circle cx="122" cy="44" r="5" fill="#8b3a3a" stroke="#221d1a" stroke-width="3"/>
          <!-- Round glasses & anime eyes -->
          <circle cx="101" cy="130" r="13" fill="rgba(255,255,255,0.45)" stroke="#221d1a" stroke-width="3"/>
          <circle cx="139" cy="130" r="13" fill="rgba(255,255,255,0.45)" stroke="#221d1a" stroke-width="3"/>
          <line x1="114" y1="130" x2="126" y2="130" stroke="#221d1a" stroke-width="3"/>
          <circle cx="101" cy="131" r="4.5" fill="#221d1a"/>
          <circle cx="99" cy="129" r="1.6" fill="#ffffff"/>
          <circle cx="139" cy="131" r="4.5" fill="#221d1a"/>
          <circle cx="137" cy="129" r="1.6" fill="#ffffff"/>
          <ellipse cx="90" cy="144" rx="5.5" ry="2.8" fill="#ea8a80" opacity="0.5"/>
          <ellipse cx="150" cy="144" rx="5.5" ry="2.8" fill="#ea8a80" opacity="0.5"/>
          <path d="M113 153 Q120 158 127 153" fill="none" stroke="#221d1a" stroke-width="3" stroke-linecap="round"/>
          <!-- Notebook in hand -->
          <rect x="60" y="218" width="38" height="44" rx="4" transform="rotate(-10 78 240)" fill="#f4e6c6" stroke="#221d1a" stroke-width="3.5"/>
          <line x1="68" y1="230" x2="90" y2="226" stroke="#8a7456" stroke-width="2.5"/>
          <line x1="70" y1="240" x2="92" y2="236" stroke="#8a7456" stroke-width="2.5"/>
        </g>
        `,
        "M72 74 C76 40 148 34 168 68 C176 92 178 148 172 192 C178 214 182 242 182 266 L56 266 C56 244 58 220 66 196 C62 152 64 100 72 74 Z",
      );

    case "blacksmith":
      return wrapCutoutSvg(
        `
        <g>
          <!-- Broad shoulders & apron -->
          <path d="M46 266 C50 198 76 178 120 178 C164 178 190 198 194 266 Z" fill="#efe6d6" stroke="#291d16" stroke-width="4" stroke-linejoin="round"/>
          <path d="M78 182 L162 182 L168 266 L72 266 Z" fill="${accent}" stroke="#291d16" stroke-width="4" stroke-linejoin="round"/>
          <line x1="92" y1="182" x2="92" y2="210" stroke="#4a311f" stroke-width="6"/>
          <line x1="148" y1="182" x2="148" y2="210" stroke="#4a311f" stroke-width="6"/>
          <!-- Head & bushy beard -->
          <path d="M78 118 C78 80 162 80 162 118 C162 158 146 178 120 178 C94 178 78 158 78 118 Z" fill="#edc5a2" stroke="#291d16" stroke-width="4"/>
          <path d="M76 138 C78 176 100 192 120 192 C140 192 162 176 164 138 C148 150 136 146 120 146 C104 146 92 150 76 138 Z" fill="#5e4b40" stroke="#291d16" stroke-width="4" stroke-linejoin="round"/>
          <!-- Flat cap -->
          <path d="M72 96 C74 62 166 60 168 96 Z" fill="#4f5a52" stroke="#291d16" stroke-width="4" stroke-linejoin="round"/>
          <path d="M68 96 Q120 108 176 92" fill="none" stroke="#291d16" stroke-width="6" stroke-linecap="round"/>
          <!-- Kind squinting eyes & mustache -->
          <path d="M92 124 Q102 117 112 124" fill="none" stroke="#291d16" stroke-width="4" stroke-linecap="round"/>
          <path d="M128 124 Q138 117 148 124" fill="none" stroke="#291d16" stroke-width="4" stroke-linecap="round"/>
          <path d="M94 146 Q120 136 146 146 Q120 156 94 146 Z" fill="#4e3d34" stroke="#291d16" stroke-width="3"/>
          <!-- Wrench / Mug -->
          <rect x="158" y="218" width="28" height="36" rx="5" fill="#d9b26f" stroke="#291d16" stroke-width="3.5"/>
          <path d="M186 226 C198 226 198 246 186 246" fill="none" stroke="#291d16" stroke-width="4"/>
          <path d="M158 220 Q172 208 186 220 Z" fill="#fffaf0" stroke="#291d16" stroke-width="3"/>
        </g>
        `,
        "M68 96 C72 60 168 58 176 94 C166 112 166 154 162 178 C184 192 194 214 196 242 L194 266 L46 266 C48 210 62 186 78 176 L76 114 C68 106 68 100 68 96 Z",
      );

    case "storyteller":
      return wrapCutoutSvg(
        `
        <g>
          <!-- Cloak & vest -->
          <path d="M52 266 C56 198 84 180 120 180 C156 180 184 198 188 266 Z" fill="#43303d" stroke="#22171b" stroke-width="4" stroke-linejoin="round"/>
          <path d="M92 184 L120 246 L148 184 Z" fill="#d49b42" stroke="#22171b" stroke-width="3.5" stroke-linejoin="round"/>
          <path d="M104 188 L120 202 L136 188 L120 196 Z" fill="#a83232" stroke="#22171b" stroke-width="2.5"/>
          <!-- Head -->
          <path d="M84 116 C84 82 156 82 156 116 C156 152 140 172 120 172 C100 172 84 152 84 116 Z" fill="#f4d5b6" stroke="#22171b" stroke-width="4"/>
          <!-- Silver hair & pointed beard -->
          <path d="M78 122 C74 88 94 74 120 74 C146 74 166 88 162 122 C154 106 144 102 120 102 C96 102 86 106 78 122 Z" fill="#d8d4ce" stroke="#22171b" stroke-width="3.5"/>
          <path d="M102 162 L120 186 L138 162 Q120 170 102 162 Z" fill="#d8d4ce" stroke="#22171b" stroke-width="3"/>
          <!-- Top hat -->
          <ellipse cx="120" cy="84" rx="64" ry="13" fill="#2c242b" stroke="#22171b" stroke-width="4"/>
          <path d="M86 82 L92 34 L148 34 L154 82 Z" fill="#3a2f38" stroke="#22171b" stroke-width="4" stroke-linejoin="round"/>
          <rect x="88" y="68" width="64" height="11" fill="#c73939" stroke="#22171b" stroke-width="2.5"/>
          <!-- Monocle & cheeky grin -->
          <circle cx="138" cy="128" r="12" fill="rgba(255,244,200,0.45)" stroke="#d49b42" stroke-width="3.5"/>
          <path d="M150 132 Q156 156 148 182" fill="none" stroke="#d49b42" stroke-width="2" stroke-dasharray="3 2"/>
          <path d="M94 128 Q103 122 112 128" fill="none" stroke="#22171b" stroke-width="3.5" stroke-linecap="round"/>
          <circle cx="138" cy="128" r="4" fill="#22171b"/>
          <path d="M108 149 Q120 158 134 147" fill="none" stroke="#22171b" stroke-width="3" stroke-linecap="round"/>
          <!-- Brass lantern -->
          <rect x="52" y="210" width="24" height="34" rx="5" fill="#ffdf8e" stroke="#6c4d1f" stroke-width="4"/>
          <path d="M56 210 Q64 198 72 210" fill="none" stroke="#6c4d1f" stroke-width="3.5"/>
        </g>
        `,
        "M56 84 C56 72 82 70 88 34 L152 34 C158 70 184 72 184 84 C184 96 168 100 162 104 L160 154 C178 180 188 216 188 266 L52 266 C48 232 48 202 74 176 L80 104 C70 100 56 96 56 84 Z",
      );

    default:
      return wrapCutoutSvg(
        `
        <g>
          <path d="M58 266 C64 200 86 180 120 180 C154 180 176 200 182 266 Z" fill="${accent}" stroke="#271d18" stroke-width="4" stroke-linejoin="round"/>
          <circle cx="120" cy="116" r="42" fill="#f7dec6" stroke="#271d18" stroke-width="4"/>
          <path d="M80 112 C82 72 158 72 160 112 C148 94 134 98 120 92 C104 98 92 94 80 112 Z" fill="#3a3330" stroke="#271d18" stroke-width="3.5"/>
          <circle cx="104" cy="122" r="4.5" fill="#271d18"/>
          <circle cx="136" cy="122" r="4.5" fill="#271d18"/>
          <path d="M111 139 Q120 146 129 139" fill="none" stroke="#271d18" stroke-width="3" stroke-linecap="round"/>
        </g>
        `,
        "M76 116 C76 70 164 70 164 116 C164 142 154 162 144 172 C170 188 182 218 182 266 L58 266 C58 218 70 188 96 172 C86 162 76 142 76 116 Z",
      );
  }
}
