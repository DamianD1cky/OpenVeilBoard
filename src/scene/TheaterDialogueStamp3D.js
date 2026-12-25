import {
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  uniform,
} from "../engine/index.js";
import { PAINT_WEAR_WGSL, paintWearHooks } from "./plaster.js";
import { CAMERA_FOV, CAMERA_HEIGHT } from "../shared/counterGeometry.js";
import { gsap, whenMotion } from "../shared/motion.js";
import {
  FONT_WENKAI,
  FONT_WENKAI_MONO,
  ensureWenKaiLoaded,
} from "../shared/fonts.js";

function dialogueFingerprint(payload) {
  if (!payload || !payload.visible) return "";
  return [
    payload.speaker || "",
    payload.title || "",
    payload.text || "",
    payload.timestamp || "",
    payload.layer || "",
    payload.beatNum || 0,
    payload.totalBeats || 0,
    payload.speakerSlotPct == null ? "none" : Math.round(payload.speakerSlotPct),
  ].join("|");
}

function wrapDialogueLines(ctx, text, maxWidth, maxLines = 3) {
  const clean = String(text ?? "").trim();
  if (!clean) return [];
  const lines = [];
  let current = "";
  for (const ch of Array.from(clean)) {
    if (ch === "\n") {
      lines.push(current);
      current = "";
      if (lines.length >= maxLines) break;
      continue;
    }
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = next;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const joined = lines.join("");
    if (joined.length < clean.replace(/\n/g, "").length) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = `${last}…`;
    }
  }
  return lines;
}

/**
 * 3D WebGPU Engraved Tabletop Speech Box — sister craft to SurfaceEventClock3D.
 *
 * Key properties:
 * 1. Exact 1:1 isotropic CSS-pixel sizing across ALL viewport resolutions and
 *    aspect ratios (canvas width/height dynamically matches plane world aspect
 *    and renders at fixed CSS-pixel font sizes -> zero font stretching!).
 * 2. Engraved silkscreen architectural speech frame with a smooth GSAP-gliding
 *    top pointer notch (`/\`) that points directly at whichever character on
 *    stage is currently speaking, and folds flat for narration beats.
 * 3. Uses `PAINT_WEAR_WGSL` + `receiveShadow = true` so skylight, gobo, and
 *    velvet curtain shadows fall physically across the engraved dialogue box.
 */
export class TheaterDialogueStamp3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.boxCssW = 720;
    this.boxCssH = 176;
    this.pxScale = 2;

    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.round(this.boxCssW * this.pxScale);
    this.canvas.height = Math.round(this.boxCssH * this.pxScale);
    this.context = this.canvas.getContext("2d", { colorSpace: "srgb" });
    this.texture = this.createCanvasTexture();

    this.material = new MeshStandardMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      roughness: 0.96,
      metalness: 0.0,
      opacity: 0,
    });

    const wear = paintWearHooks();
    this.material.hooks = {
      key: "theater-dialogue-stamp",
      ...wear,
      uniforms: { ...wear.uniforms, inkEm: uniform(0.4) },
      functions: PAINT_WEAR_WGSL,
      opacityNode:
        "material.opacity * paintWear(positionWorld, material.inkEm).x",
    };

    this.geometry = new PlaneGeometry(1, 1);
    this.object = new Mesh(this.geometry, this.material);
    this.object.rotation.x = -Math.PI / 2;
    this.object.receiveShadow = true;
    this.object.renderOrder = 2;
    this.object.visible = false;

    this.payload = null;
    this.drawKey = "";
    this.disposed = false;

    // Animated pointer state (glides smoothly when speaker changes)
    this.pointerState = {
      normX: 0.31,
      skewPx: 0,
      height: 0,
    };
    this.metrics = null;

    this.off = ctx.app.onFrame(() => this.frame(), -0.38);
  }

  createCanvasTexture() {
    const tex = new CanvasTexture(this.canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  isVisible() {
    return this.object.visible && this.material.opacity > 0.005;
  }

  refreshInk() {
    this.drawKey = "";
    this.redraw();
    this.ctx.app?.invalidate?.();
  }

  computeMetrics() {
    const counterState = this.ctx.counter?.get?.();
    const layout = counterState?.layout;
    if (!layout) return null;
    const zone = counterState.zone;
    const floorY = counterState.floorY ?? -layout.indentDepth + 0.0016;

    const vpW = Math.max(
      320,
      layout.pixelWidth ||
        this.ctx.app?.size?.width ||
        (typeof window !== "undefined" ? window.innerWidth : 1280),
    );
    const vpH = Math.max(
      240,
      layout.pixelHeight ||
        this.ctx.app?.size?.height ||
        (typeof window !== "undefined" ? window.innerHeight : 720),
    );

    const camHeight = this.ctx.controls?.camera?.height ?? CAMERA_HEIGHT;
    const camFov = this.ctx.controls?.camera?.fov ?? CAMERA_FOV;
    const distToFloor = Math.max(0.5, camHeight - floorY);
    const worldAtFloorH =
      2 * Math.tan((camFov * Math.PI) / 180 / 2) * distToFloor;
    const cssPxPerWorld = Math.max(1, vpH / worldAtFloorH);

    // Match the recessed tabletop horizontal margins and stop cleanly left of ArchiveWell
    const trayInsetCss = 28;
    const leftX = -layout.indentWidth / 2 + trayInsetCss / cssPxPerWorld;
    const wellLeftEdge = zone
      ? zone.x - zone.width / 2 - 22 / cssPxPerWorld
      : layout.indentWidth / 2 - trayInsetCss / cssPxPerWorld;
    const rightX = Math.max(leftX + 280 / cssPxPerWorld, wellLeftEdge);

    const planeW = rightX - leftX;
    const boxCssW = planeW * cssPxPerWorld;
    // Fixed crisp CSS-pixel box height (never stretches with viewport aspect ratio)
    const boxCssH = Math.round(Math.max(150, Math.min(182, vpH * 0.22)));
    const planeH = boxCssH / cssPxPerWorld;

    const bottomMarginWorld = 54 / cssPxPerWorld;
    const centerX = (leftX + rightX) * 0.5;
    const centerZ = layout.indentHeight / 2 - bottomMarginWorld - planeH * 0.5;

    const stageWorldW = Math.max(
      0.4,
      layout.indentWidth - (trayInsetCss * 2) / cssPxPerWorld,
    );

    return {
      layout,
      floorY,
      cssPxPerWorld,
      leftX,
      rightX,
      centerX,
      centerZ,
      planeW,
      planeH,
      boxCssW,
      boxCssH,
      stageWorldW,
    };
  }

  computePointerTarget(payload, metrics) {
    if (
      !payload ||
      typeof payload.speakerSlotPct !== "number" ||
      !Number.isFinite(payload.speakerSlotPct) ||
      !metrics
    ) {
      return {
        hasPointer: false,
        normX: this.pointerState.normX,
        skewPx: 0,
      };
    }
    const speakerWorldX =
      -metrics.stageWorldW / 2 +
      (payload.speakerSlotPct / 100) * metrics.stageWorldW;
    const rawCssX = (speakerWorldX - metrics.leftX) * metrics.cssPxPerWorld;
    const clampedCssX = Math.max(
      34,
      Math.min(metrics.boxCssW - 34, rawCssX),
    );
    const normX = clampedCssX / Math.max(1, metrics.boxCssW);
    const skewPx = Math.max(
      -18,
      Math.min(18, (rawCssX - clampedCssX) * 0.35),
    );
    return {
      hasPointer: true,
      normX,
      skewPx,
    };
  }

  syncCanvasDimensions(metrics) {
    if (!metrics) return false;
    const dpr =
      typeof window !== "undefined"
        ? Math.min(2, Math.max(1.25, window.devicePixelRatio || 2))
        : 2;
    // Cap max texture width at 2560px while preserving exact 1:1 pixel aspect ratio
    const pxScale = Math.min(dpr, 2560 / Math.max(1, metrics.boxCssW));
    const targetW = Math.max(256, Math.round(metrics.boxCssW * pxScale));
    const targetH = Math.max(128, Math.round(metrics.boxCssH * pxScale));

    const sizeChanged =
      Math.abs(targetW - this.canvas.width) > 4 ||
      Math.abs(targetH - this.canvas.height) > 4;
    const scaleChanged =
      Math.abs(metrics.boxCssW - this.boxCssW) > 2 ||
      Math.abs(metrics.boxCssH - this.boxCssH) > 2 ||
      Math.abs(pxScale - this.pxScale) > 0.02;

    if (!sizeChanged && !scaleChanged) return false;

    this.boxCssW = metrics.boxCssW;
    this.boxCssH = metrics.boxCssH;
    this.pxScale = pxScale;

    if (sizeChanged) {
      // WebGPU GPUTexture dimensions are immutable — recreate CanvasTexture cleanly on resize
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.context = this.canvas.getContext("2d", { colorSpace: "srgb" });
      this.texture?.dispose();
      this.texture = this.createCanvasTexture();
      this.material.map = this.texture;
      this.material.needsUpdate = true;
    }
    return true;
  }

  setDialogue(payload) {
    const next = payload && payload.visible ? payload : null;
    const prevKey = dialogueFingerprint(this.payload);
    const nextKey = dialogueFingerprint(next);
    const wasVisible = this.object.visible && this.material.opacity > 0.15;
    this.payload = next;

    if (next) {
      ensureWenKaiLoaded(
        `${next.speaker ?? ""}${next.title ?? ""}${next.text ?? ""}`,
      );
    }

    if (!next) {
      gsap.killTweensOf(this.material);
      gsap.killTweensOf(this.pointerState);
      const dur = whenMotion(0.18);
      if (dur <= 0 || !this.object.visible) {
        this.material.opacity = 0;
        this.object.visible = false;
        this.ctx.app?.invalidate?.();
        return;
      }
      gsap.to(this.material, {
        opacity: 0,
        duration: dur,
        ease: "power2.out",
        onUpdate: () => this.ctx.app?.invalidate?.(),
        onComplete: () => {
          if (!this.payload) {
            this.object.visible = false;
          }
          this.ctx.app?.invalidate?.();
        },
      });
      return;
    }

    const metrics = this.computeMetrics();
    if (metrics) {
      this.metrics = metrics;
      this.syncCanvasDimensions(metrics);
    }

    const ptrTarget = this.computePointerTarget(next, this.metrics);
    const glideDur = whenMotion(0.3);
    gsap.killTweensOf(this.pointerState);

    if (!wasVisible || glideDur <= 0) {
      this.pointerState.normX = ptrTarget.normX;
      this.pointerState.skewPx = ptrTarget.skewPx;
      this.pointerState.height = ptrTarget.hasPointer ? 1 : 0;
    } else {
      gsap.to(this.pointerState, {
        normX: ptrTarget.normX,
        skewPx: ptrTarget.skewPx,
        height: ptrTarget.hasPointer ? 1 : 0,
        duration: glideDur,
        ease: "power3.out",
        onUpdate: () => {
          this.redraw();
          this.ctx.app?.invalidate?.();
        },
      });
    }

    if (nextKey !== prevKey || !this.drawKey) {
      this.drawKey = nextKey;
      this.redraw();
    }

    this.object.visible = true;
    gsap.killTweensOf(this.material);
    const targetOpacity = 0.94;
    const dur = whenMotion(0.24);
    if (dur <= 0) {
      this.material.opacity = targetOpacity;
      this.ctx.app?.invalidate?.();
      return;
    }
    if (nextKey !== prevKey && this.material.opacity > 0.2) {
      this.material.opacity = 0.54;
    }
    gsap.to(this.material, {
      opacity: targetOpacity,
      duration: dur,
      ease: "power2.out",
      onUpdate: () => this.ctx.app?.invalidate?.(),
    });
  }

  redraw() {
    const ctx = this.context;
    if (!ctx) return;
    const W = this.boxCssW;
    const H = this.boxCssH;
    const scaleX = this.canvas.width / Math.max(1, W);
    const scaleY = this.canvas.height / Math.max(1, H);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.payload) {
      this.texture.needsUpdate = true;
      return;
    }

    // Draw strictly in isotropic CSS pixels so typography NEVER stretches at any resolution!
    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    const ink = this.ctx.surfaceInk ?? {};
    const isDark = Boolean(ink.isDark);
    const brightInk = ink.stampHoverInk || (isDark ? "#f6e5bc" : "#211b13");
    const mainInk = ink.stampInk || (isDark ? "#e4cd97" : "#3a3226");
    const mutedInk = ink.wellInk || (isDark ? "#bfa978" : "#5e5444");

    // Engraved speech-box geometry (leaves 20px top headroom for the speaker pointer)
    const frameLeft = 3;
    const frameRight = W - 3;
    const frameTop = 20;
    const frameBottom = H - 4;
    const innerPadX = 20;
    const innerW = Math.max(140, frameRight - frameLeft - innerPadX * 2);

    const ptrH = 15 * this.pointerState.height;
    const ptrHalfW = 13 * Math.min(1, this.pointerState.height * 1.35);
    const ptrBaseX = Math.max(
      frameLeft + 26,
      Math.min(frameRight - 26, this.pointerState.normX * W),
    );
    const ptrTipX = Math.max(
      frameLeft + 12,
      Math.min(
        frameRight - 12,
        ptrBaseX + this.pointerState.skewPx * this.pointerState.height,
      ),
    );

    // 1. Engraved Speech Box Path with Integrated Speaker Pointer Notch (`/\`)
    ctx.beginPath();
    ctx.moveTo(frameLeft, frameTop);
    if (ptrH > 0.6 && ptrHalfW > 0.6) {
      ctx.lineTo(ptrBaseX - ptrHalfW, frameTop);
      ctx.lineTo(ptrTipX, frameTop - ptrH);
      ctx.lineTo(ptrBaseX + ptrHalfW, frameTop);
    }
    ctx.lineTo(frameRight, frameTop);
    ctx.lineTo(frameRight, frameBottom);
    ctx.lineTo(frameLeft, frameBottom);
    ctx.closePath();

    // Ultra-subtle engraved tabletop wash so box silhouette reads cleanly without hiding felt
    ctx.fillStyle = isDark
      ? "rgba(255, 246, 220, 0.036)"
      : "rgba(28, 24, 18, 0.03)";
    ctx.fill();

    // Primary silkscreen perimeter stroke
    ctx.strokeStyle = mainInk;
    ctx.globalAlpha = isDark ? 0.5 : 0.38;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = "miter";
    ctx.stroke();

    // Event-Clock-style engraved corner bracket ticks (4 corners)
    const tick = 9;
    ctx.strokeStyle = brightInk;
    ctx.globalAlpha = isDark ? 0.64 : 0.5;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(frameLeft, frameTop + tick);
    ctx.lineTo(frameLeft, frameTop);
    ctx.lineTo(frameLeft + tick, frameTop);
    // Top-right
    ctx.moveTo(frameRight - tick, frameTop);
    ctx.lineTo(frameRight, frameTop);
    ctx.lineTo(frameRight, frameTop + tick);
    // Bottom-left
    ctx.moveTo(frameLeft, frameBottom - tick);
    ctx.lineTo(frameLeft, frameBottom);
    ctx.lineTo(frameLeft + tick, frameBottom);
    // Bottom-right
    ctx.moveTo(frameRight - tick, frameBottom);
    ctx.lineTo(frameRight, frameBottom);
    ctx.lineTo(frameRight, frameBottom - tick);
    ctx.stroke();

    // Crisp engraved diamond reticle at the tip of the speaker pointer
    if (this.pointerState.height > 0.25) {
      ctx.save();
      ctx.translate(ptrTipX, frameTop - ptrH - 2.5);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = brightInk;
      ctx.globalAlpha = (isDark ? 0.85 : 0.72) * this.pointerState.height;
      ctx.fillRect(-2.2, -2.2, 4.4, 4.4);
      ctx.restore();
    }

    // 2. Delicate inner header divider hairline
    const headerDivY = frameTop + 34;
    ctx.strokeStyle = mainInk;
    ctx.globalAlpha = isDark ? 0.22 : 0.16;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(frameLeft + innerPadX, headerDivY);
    ctx.lineTo(frameRight - innerPadX, headerDivY);
    ctx.stroke();

    // 3. Speaker Header + OOC Tag + Timestamp + Mono Beat Counter (Fixed CSS px fonts!)
    const headerY = frameTop + 18;
    const speakerLabel = this.payload.speaker
      ? this.payload.title
        ? `◆  ${this.payload.speaker} · ${this.payload.title}`
        : `◆  ${this.payload.speaker}`
      : "◆  舞台旁白";

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = brightInk;
    ctx.globalAlpha = isDark ? 0.9 : 0.82;
    ctx.font = `700 14px ${FONT_WENKAI}`;
    ctx.fillText(speakerLabel, frameLeft + innerPadX, headerY);

    let cursorX = frameLeft + innerPadX + ctx.measureText(speakerLabel).width + 12;

    if (this.payload.layer === "ooc") {
      const oocText = "场外 OOC";
      ctx.font = `600 11px ${FONT_WENKAI}`;
      const oocW = ctx.measureText(oocText).width + 12;
      ctx.strokeStyle = mainInk;
      ctx.globalAlpha = isDark ? 0.56 : 0.44;
      ctx.lineWidth = 1;
      ctx.strokeRect(cursorX, headerY - 8.5, oocW, 17);
      ctx.fillStyle = brightInk;
      ctx.globalAlpha = isDark ? 0.84 : 0.74;
      ctx.fillText(oocText, cursorX + 6, headerY + 0.5);
      cursorX += oocW + 10;
    }

    if (this.payload.timestamp) {
      ctx.fillStyle = mutedInk;
      ctx.globalAlpha = isDark ? 0.66 : 0.56;
      ctx.font = `600 11.5px ${FONT_WENKAI_MONO}`;
      ctx.fillText(this.payload.timestamp, cursorX, headerY + 0.5);
    }

    if (this.payload.totalBeats > 0) {
      const beatStr = String(this.payload.beatNum).padStart(2, "0");
      const totalStr = String(this.payload.totalBeats).padStart(2, "0");
      ctx.textAlign = "right";
      ctx.fillStyle = mainInk;
      ctx.globalAlpha = isDark ? 0.78 : 0.68;
      ctx.font = `700 13.5px ${FONT_WENKAI_MONO}`;
      ctx.fillText(`${beatStr} / ${totalStr}`, frameRight - innerPadX, headerY + 0.5);
    }

    // 4. Fixed-Size Engraved Dialogue Typography (21px CSS -> steps down only if >2 lines)
    const dialogueText = this.payload.text || "（舞台演出中）";
    let fontSize = 21;
    ctx.font = `600 ${fontSize}px ${FONT_WENKAI}`;
    let lines = wrapDialogueLines(ctx, dialogueText, innerW, 3);
    while (lines.length > 2 && fontSize > 16) {
      fontSize -= 1.5;
      ctx.font = `600 ${fontSize}px ${FONT_WENKAI}`;
      lines = wrapDialogueLines(ctx, dialogueText, innerW, 3);
    }

    const bodyTop = headerDivY + 12;
    const bodyBot = frameBottom - 12;
    const bodyMid = (bodyTop + bodyBot) * 0.5;
    const lineHeight = fontSize * 1.5;
    const startY = bodyMid - ((lines.length - 1) * lineHeight) * 0.5;

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = brightInk;
    ctx.globalAlpha = isDark ? 0.88 : 0.78;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], frameLeft + innerPadX, startY + i * lineHeight);
    }

    ctx.restore();
    this.texture.needsUpdate = true;
  }

  frame() {
    const metrics = this.computeMetrics();
    if (!metrics) return;
    this.metrics = metrics;

    this.object.scale.set(metrics.planeW, metrics.planeH, 1);
    this.object.position.set(
      metrics.centerX,
      metrics.floorY + 0.0024,
      metrics.centerZ,
    );

    const resized = this.syncCanvasDimensions(metrics);
    if (resized && this.payload) {
      const ptrTarget = this.computePointerTarget(this.payload, metrics);
      this.pointerState.normX = ptrTarget.normX;
      this.pointerState.skewPx = ptrTarget.skewPx;
      this.pointerState.height = ptrTarget.hasPointer ? 1 : 0;
      this.redraw();
      this.ctx.app?.invalidate?.();
    }
  }

  dispose() {
    this.disposed = true;
    this.off?.();
    gsap.killTweensOf(this.material);
    gsap.killTweensOf(this.pointerState);
    this.texture?.dispose();
    this.material.dispose();
    this.geometry.dispose();
    this.object.removeFromParent();
  }
}
