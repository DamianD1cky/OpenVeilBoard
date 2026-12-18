import {
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  CanvasTexture,
  SRGBColorSpace,
  uniform,
} from "../engine/index.js";
import { PAINT_WEAR_WGSL, paintWearHooks } from "./plaster.js";
import {
  campaignClockValue,
  formatClockDuration,
} from "../features/campaign/domain/campaignClock.ts";
import { clockText } from "../domain/clockText.ts";
import { gsap, whenMotion } from "../shared/motion.js";
import { FONT_WENKAI } from "../shared/fonts.js";
const TOP_BAR_CANVAS_H = 128;
const TOP_BAR_FONT_RATIO = 0.64;

export class SurfaceStamp {
  constructor(ctx, width, height, paper = false) {
    this.paper = paper;
    this.width = width;
    this.height = height;
    this.canvas = document.createElement("canvas");
    const targetH = Math.round((1536 * height) / width);
    if (targetH >= TOP_BAR_CANVAS_H) {
      this.canvas.width = 1536;
      this.canvas.height = targetH;
    } else {
      this.canvas.height = TOP_BAR_CANVAS_H;
      this.canvas.width = Math.min(
        3072,
        Math.max(256, Math.round((TOP_BAR_CANVAS_H * width) / height)),
      );
    }
    this.context = this.canvas.getContext("2d", { colorSpace: "srgb" });
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.maxMipLevels = 2;
    this.material = new MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const wear = paintWearHooks();
    this.material.hooks = {
      key: "surface-stamp",
      ...wear,
      uniforms: { ...wear.uniforms, inkEm: uniform(height) },
      functions: PAINT_WEAR_WGSL,
      opacityNode:
        "material.opacity * paintWear(positionWorld, material.inkEm).x",
    };
    this.object = new Mesh(new PlaneGeometry(width, height), this.material);
    this.object.rotation.x = -Math.PI / 2;
    this.object.renderOrder = 3;
    this.object.castShadow = paper;
  }
  draw(text, color = "#514b3e", force = false, shadowColor = "") {
    if (
      !force &&
      text === this.text &&
      color === this.color &&
      shadowColor === this.shadowColor
    )
      return;
    this.text = text;
    this.color = color;
    this.shadowColor = shadowColor;
    const ctx = this.context,
      { width, height } = this.canvas;
    ctx.clearRect(0, 0, width, height);
    if (this.paper) {
      ctx.fillStyle = "rgba(239,229,205,0.9)";
      ctx.fillRect(8, 8, width - 16, height - 16);
    }
    ctx.save();
    if (shadowColor && !this.paper) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = Math.max(4, Math.round(height * 0.065));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(height * 0.02));
    }
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = height * 0.72;
    ctx.font = `500 ${size}px ${FONT_WENKAI}`;
    while (ctx.measureText(text).width > width * 0.93 && size > 12) {
      size -= 2;
      ctx.font = `500 ${size}px ${FONT_WENKAI}`;
    }
    ctx.fillText(text, width / 2, height / 2);
    ctx.restore();
    this.texture.needsUpdate = true;
  }
  dispose() {
    this.texture.dispose();
    this.material.dispose();
    this.object.geometry.dispose();
    this.object.removeFromParent();
  }
}
export class SurfaceClock3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.stamp = new SurfaceStamp(ctx, 1.92, 0.085);
    this.object = this.stamp.object;
    this.hovered = false;
    this.hoveredPart = null;
    this.routeHidden = false;
    this.suppressed = false;
    this.musicState = { playing: true, muted: false, active: false };
    this.clockHit = null;
    this.musicHit = null;
    this.drawKey = "";
    this.timer = setInterval(() => {
      if (this.clock && !this.routeHidden && !this.suppressed) this.frame();
    }, 1000);
    this.off = ctx.app.onFrame(() => this.frame());
  }
  setSuppressed(suppressed) {
    const next = Boolean(suppressed);
    if (this.suppressed === next) return;
    this.suppressed = next;
    const mat = this.stamp.material;
    gsap.killTweensOf(mat);
    if (next) {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.hovered = false;
      this.hoveredPart = null;
      this.object.visible = false;
      mat.opacity = 0;
    } else {
      if (!this.timer) {
        this.timer = setInterval(() => {
          if (this.clock && !this.routeHidden && !this.suppressed) this.frame();
        }, 1000);
      }
      if (!this.routeHidden) {
        this.object.visible = true;
        mat.opacity = 1;
        this.dirty = true;
        this.frame();
      }
    }
    this.ctx.app.invalidate?.();
  }
  setRouteHidden(hidden) {
    const next = Boolean(hidden);
    if (this.routeHidden === next) return;
    this.routeHidden = next;
    if (this.suppressed) {
      this.hovered = false;
      this.hoveredPart = null;
      this.object.visible = false;
      this.stamp.material.opacity = 0;
      return;
    }
    const mat = this.stamp.material;
    gsap.killTweensOf(mat);
    if (next) {
      this.hovered = false;
      this.hoveredPart = null;
      gsap.to(mat, {
        opacity: 0,
        duration: whenMotion(0.22),
        ease: "power2.in",
        onComplete: () => {
          if (this.routeHidden) this.object.visible = false;
        },
      });
    } else {
      this.object.visible = true;
      gsap.to(mat, {
        opacity: 1,
        duration: whenMotion(0.34),
        delay: whenMotion(0.12),
        ease: "power2.out",
      });
    }
  }
  setHover(on) {
    this.setHoverPart(on ? "clock" : null);
  }
  setHoverPart(part) {
    const next = part === "clock" || part === "music" ? part : null;
    if (this.hoveredPart === next) return;
    this.hoveredPart = next;
    this.hovered = next === "clock";
    this.dirty = true;
    this.frame();
  }
  setMusicState(next = {}) {
    const normalized = {
      playing: next.playing !== false,
      muted: Boolean(next.muted),
      active: Boolean(next.active),
    };
    if (
      this.musicState.playing === normalized.playing &&
      this.musicState.muted === normalized.muted &&
      this.musicState.active === normalized.active
    ) {
      return;
    }
    this.musicState = normalized;
    this.dirty = true;
    this.frame();
  }
  setClock(clock) {
    this.clock = clock ?? null;
    this.dirty = true;
    if (!this.clock) {
      this.drawKey = "";
      this.clockHit = null;
      this.musicHit = null;
      this.hovered = false;
      this.hoveredPart = null;
      const { width, height } = this.stamp.canvas;
      this.stamp.context.clearRect(0, 0, width, height);
      this.stamp.texture.needsUpdate = true;
      this.ctx.app.invalidate?.();
      return;
    }
    this.frame();
  }
  refreshInk() {
    this.stamp.text = null;
    this.drawKey = "";
    this.dirty = true;
    this.frame();
  }
  drawComposite(label, clockColor, musicColor, dividerColor, shadowColor) {
    const { playing, muted, active } = this.musicState;
    const musicLabel = muted ? "静音" : playing ? "音乐" : "暂停";
    const key = `${label}|${clockColor}|${musicColor}|${dividerColor}|${shadowColor}|${playing}|${muted}|${active}|${this.hoveredPart ?? ""}`;
    if (key === this.drawKey) return false;
    this.drawKey = key;

    const ctx = this.stamp.context;
    const { width, height } = this.stamp.canvas;
    ctx.clearRect(0, 0, width, height);

    let size = Math.round(height * TOP_BAR_FONT_RATIO);
    const measureGroup = (fontSize) => {
      ctx.font = `500 ${fontSize}px ${FONT_WENKAI}`;
      const clockW = ctx.measureText(label).width;
      const musicFontSize = fontSize;
      const musicLabelW = ctx.measureText(musicLabel).width;
      const sepGap = Math.round(fontSize * 0.52);
      const iconW = Math.round(musicFontSize * 0.62);
      const iconGap = Math.round(musicFontSize * 0.24);
      const musicW = iconW + iconGap + musicLabelW;
      const totalW = clockW + sepGap * 2 + 2 + musicW;
      return {
        fontSize,
        musicFontSize,
        clockW,
        musicLabelW,
        sepGap,
        iconW,
        iconGap,
        musicW,
        totalW,
      };
    };

    let m = measureGroup(size);
    while (m.totalW > width * 0.94 && size > 18) {
      size -= 2;
      m = measureGroup(size);
    }

    const startX = (width - m.totalW) * 0.5;
    const cy = height * 0.5;
    const sepX = startX + m.clockW + m.sepGap;
    const musicStartX = sepX + 2 + m.sepGap;

    ctx.save();
    if (shadowColor) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = Math.max(4, Math.round(height * 0.065));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(height * 0.02));
    }

    // 1. Clock text
    ctx.font = `500 ${m.fontSize}px ${FONT_WENKAI}`;
    ctx.fillStyle = clockColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, startX, cy);

    // 2. Subtle vertical hairline divider
    ctx.save();
    ctx.shadowColor = "transparent";
    ctx.globalAlpha = 0.36;
    ctx.fillStyle = dividerColor;
    const divH = Math.round(m.fontSize * 0.56);
    ctx.fillRect(sepX, cy - divH * 0.5, 2, divH);
    ctx.restore();

    // 3. Crisp vector sound glyph beside the clock
    const musicAlpha = active || this.hoveredPart === "music"
      ? 1
      : muted
        ? 0.68
        : playing
          ? 0.94
          : 0.76;
    ctx.save();
    ctx.globalAlpha = musicAlpha;
    ctx.fillStyle = musicColor;
    ctx.strokeStyle = musicColor;

    const iconH = Math.round(m.musicFontSize * 0.62);
    const barW = Math.max(3, Math.round(m.iconW * 0.16));
    const barGap = Math.max(3, Math.round(m.iconW * 0.15));
    const barsTotalW = barW * 3 + barGap * 2;
    const bx0 = musicStartX + (m.iconW - barsTotalW) * 0.5;
    const baseY = cy + iconH * 0.46;

    if (muted) {
      // Three low bars with a crisp diagonal slash
      const heights = [iconH * 0.38, iconH * 0.68, iconH * 0.48];
      heights.forEach((bh, i) => {
        ctx.fillRect(bx0 + i * (barW + barGap), baseY - bh, barW, bh);
      });
      ctx.lineWidth = Math.max(2.5, Math.round(barW * 0.75));
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx0 - 3, baseY + 2);
      ctx.lineTo(bx0 + barsTotalW + 3, baseY - iconH - 1);
      ctx.stroke();
    } else if (!playing) {
      // Minimal silkscreen pause twin bars
      const pW = Math.max(4, Math.round(m.iconW * 0.22));
      const pGap = Math.max(4, Math.round(m.iconW * 0.24));
      const pH = Math.round(iconH * 0.84);
      const px0 = musicStartX + (m.iconW - (pW * 2 + pGap)) * 0.5;
      ctx.fillRect(px0, cy - pH * 0.5, pW, pH);
      ctx.fillRect(px0 + pW + pGap, cy - pH * 0.5, pW, pH);
    } else {
      // Active 3-bar soundwave icon
      const heights = [iconH * 0.52, iconH * 0.96, iconH * 0.66];
      heights.forEach((bh, i) => {
        ctx.fillRect(bx0 + i * (barW + barGap), baseY - bh, barW, bh);
      });
    }

    // 4. Music label
    ctx.font = `500 ${m.musicFontSize}px ${FONT_WENKAI}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(musicLabel, musicStartX + m.iconW + m.iconGap, cy);

    if (active) {
      ctx.fillRect(musicStartX, cy + m.musicFontSize * 0.58, m.musicW, 3);
    }
    ctx.restore();
    ctx.restore();

    const padClock = 24;
    const padMusic = 26;
    this.clockHit = {
      u0: Math.max(0, (startX - padClock) / width),
      u1: Math.min(1, (sepX - 4) / width),
    };
    this.musicHit = {
      u0: Math.max(0, (sepX + 4) / width),
      u1: Math.min(1, (musicStartX + m.musicW + padMusic) / width),
    };

    this.stamp.texture.needsUpdate = true;
    return true;
  }
  frame() {
    if (this.suppressed) return;
    const { layout, floorY } = this.ctx.counter.get();
    if (!layout) return;
    const narrow = (this.ctx.app.size?.width ?? 1280) < 920;
    this.object.position.set(
      0,
      floorY + 0.002,
      -layout.indentHeight / 2 + (narrow ? 0.34 : 0.19),
    );
    this.object.scale.setScalar(
      Math.min(narrow ? 0.85 : 1, layout.indentWidth / (narrow ? 2.5 : 2.3)),
    );
    const tick = Math.floor(Date.now() / 1000);
    if (this.clock && (this.dirty || tick !== this.tick)) {
      this.tick = tick;
      this.dirty = false;
      const urgent =
        this.clock.mode === "countdown" &&
        campaignClockValue(this.clock) < 60_000;
      const ink = this.ctx.surfaceInk;
      const baseInk = ink?.stampInk ?? "#514b3e";
      const hoverInk = ink?.stampHoverInk ?? "#2a241b";
      const dangerInk = ink?.dangerInk ?? (ink?.isDark ? "#f07c6a" : "#963f31");
      const clockColor = urgent
        ? dangerInk
        : this.hoveredPart === "clock"
          ? hoverInk
          : baseInk;
      const musicColor =
        this.musicState.active || this.hoveredPart === "music"
          ? hoverInk
          : baseInk;
      const changed = this.drawComposite(
        clockText(this.clock),
        clockColor,
        musicColor,
        baseInk,
        ink?.stampShadow ?? "",
      );
      if (changed) this.ctx.app.invalidate?.();
    }
  }
  hitAt(point) {
    if (!point || this.suppressed || this.routeHidden || !this.object.visible) return null;
    const p = this.object.position;
    const s = this.object.scale.x || 1;
    const halfZ = this.stamp.height * s * 1.15;
    if (Math.abs(point.z - p.z) > halfZ) return null;
    const worldW = this.stamp.width * s;
    const u = (point.x - (p.x - worldW / 2)) / worldW;
    if (u < -0.02 || u > 1.02) return null;
    if (this.musicHit && u >= this.musicHit.u0 && u <= this.musicHit.u1) {
      return "music";
    }
    if (this.clockHit && u >= this.clockHit.u0 && u <= this.clockHit.u1) {
      return "clock";
    }
    return null;
  }
  contains(point) {
    return Boolean(this.hitAt(point));
  }
  dispose() {
    clearInterval(this.timer);
    gsap.killTweensOf(this.stamp.material);
    this.off();
    this.stamp.dispose();
  }
}
