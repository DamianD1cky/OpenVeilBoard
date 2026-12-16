import {
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  uniform,
} from "../engine/index.js";
import { PAINT_WEAR_WGSL, paintWearHooks } from "./plaster.js";
import { gsap, whenMotion } from "../shared/motion.js";
import {
  FONT_WENKAI,
  FONT_WENKAI_MONO,
  ensureWenKaiLoaded,
} from "../shared/fonts.js";
import {
  extractCainClockSubtitle,
  resolveCainSurfaceClockLayout,
} from "./cainHuntClock.ts";

const FONT_CAIN_SERIF =
  '"Noto Serif Display", "Didot", "Bodoni MT", "Times New Roman", Georgia, serif';
const FONT_CAIN_MONO =
  '"LXGW WenKai Mono", "DejaVu Sans Mono", ui-monospace, "SF Mono", Menlo, monospace';
const CAIN_STATIC_GLYPHS = "压迫紧张满格清零行动集体休息已触发后果";

let cainSealPaths = null;
function getCainSealPaths() {
  if (cainSealPaths || typeof Path2D === "undefined") return cainSealPaths;
  cainSealPaths = {
    outerTri: new Path2D("M-99 -57H99L0 135Z"),
    innerTri: new Path2D("M-88 -51H88L0 123Z"),
    heartOutline: new Path2D(
      "M-26 -24Q-65 -36 -59 12C-55 45 -23 70 22 80Q59 85 54 44C49 9 42 -11 24 -22L3 -30L-26 -24Z",
    ),
    heartVessels: new Path2D(
      "M-49 -28Q-47 -51 -34 -48L-47 -79L-32 -84L-15 -53M-25 -23Q-36 -63 -11 -68L-12 -87L-2 -90L1 -74L9 -74L12 -91L23 -88L20 -69Q48 -62 33 -28M-4 -26Q-18 -55 5 -55Q28 -50 17 -24M2 -5Q-6 -25 40 -48L57 -39Q36 -29 24 -9L21 1M-55 -3Q-25 -25 10 -4T42 33M16 -5Q-20 -3 -14 26Q-9 53 22 75M-10 1Q-24 9 -37 48M-12 20Q16 20 31 36L48 41M-4 42L20 52L36 68M-48 -8L-31 2L-36 17L-31 24M20 3L15 13L28 22L32 31M-52 13L-46 27L-42 31M38 24L43 45L37 56M-7 31L6 37L11 47M19 26L24 38",
    ),
    rays: new Path2D(
      "M-61 -68L-93 -101M-48 -77L-66 -118M-24 -94L-33 -129M0 -99V-146M25 -96L34 -127M43 -77L68 -118M60 -68L93 -101M-74 -34L-117 -48M-66 -5L-118 -5M-59 29L-94 46M-37 60L-68 90M66 -34L117 -48M55 -5L118 -5M61 29L94 46M58 58L80 82M36 83L47 109",
    ),
  };
  return cainSealPaths;
}

let cainSlashPath = null;
function getCainSlashPath() {
  if (cainSlashPath || typeof Path2D === "undefined") return cainSlashPath;
  cainSlashPath = new Path2D(
    "M-118 68L-45 20L-60 26L122 -71L70 -36L89 -43L35 -3L54 -11L-105 67L-65 40Z",
  );
  return cainSlashPath;
}

function clockFingerprint(clock) {
  if (!clock) return "";
  return `${clock.key ?? ""}|${clock.name ?? ""}|${clock.noteTitle ?? ""}|${clock.value ?? 0}|${clock.segments ?? 0}|${clock.consequence ?? ""}|${Boolean(clock.primary)}`;
}

function isAsciiOnly(text) {
  return /^[\x20-\x7e]+$/.test(String(text ?? ""));
}

/**
 * Full-tray monumental event clock stenciled directly onto the 3D recessed
 * tabletop floor underneath all note cards, clue strings, and dice.
 * Uses bold full-width editorial typography + a horizontal segmented linear
 * gauge (no radial pie dials) so note cards sit physically on top and cast
 * real shadows across the giant lettering.
 */
export class SurfaceEventClock3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.canvas = document.createElement("canvas");
    this.canvas.width = 2048;
    this.canvas.height = 1280;
    this.context = this.canvas.getContext("2d", { colorSpace: "srgb" });
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;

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
      key: "surface-event-clock",
      ...wear,
      uniforms: { ...wear.uniforms, inkEm: uniform(0.42) },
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

    this.clock = null;
    this.clocks = [];
    this.suppressed = false;
    this.explicitSelection = false;
    this.routeHidden = false;
    this.drawKey = "";
    this.pulsePhase = 0;
    this.baseOpacity = 0;
    this.worldAspect = this.canvas.width / this.canvas.height;
    this.halftonePattern = null;
    this.cainFontsRequested = false;
    this.disposed = false;

    this.off = ctx.app.onFrame((_, dt) => this.frame(dt), -0.4);
  }

  isCainSurface() {
    return this.ctx.surfaceInk?.surfaceVariant === "cain_hunt";
  }

  getCainLayout() {
    return resolveCainSurfaceClockLayout({
      activeClock: this.clock,
      clocks: this.clocks,
      suppressed: this.suppressed,
      explicitSelection: this.explicitSelection,
    });
  }

  getCainDiagnostics() {
    if (!this.isCainSurface()) return null;
    const layout = this.getCainLayout();
    return {
      active: true,
      mode: layout.mode,
      mainKind: layout.mainKind,
      showCainRules: layout.showCainRules,
      mainClock: layout.mainClock
        ? {
            key: layout.mainClock.key,
            name: layout.mainClock.name,
            value: layout.mainClock.value,
            segments: layout.mainClock.segments,
          }
        : null,
      tensionClock: layout.tensionClock
        ? {
            key: layout.tensionClock.key,
            name: layout.tensionClock.name,
            value: layout.tensionClock.value,
            segments: layout.tensionClock.segments,
          }
        : null,
      visible: this.object.visible,
      opacity: Number(this.material.opacity.toFixed(3)),
    };
  }

  ensureCainFonts() {
    if (this.cainFontsRequested) return;
    this.cainFontsRequested = true;
    ensureWenKaiLoaded(CAIN_STATIC_GLYPHS);
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (this.disposed || !this.isCainSurface()) return;
        this.drawKey = "";
        this.redraw();
        this.ctx.app.invalidate?.();
      });
    }
  }

  getHalftonePattern() {
    if (this.halftonePattern) return this.halftonePattern;
    const tile = document.createElement("canvas");
    tile.width = 6;
    tile.height = 6;
    const tctx = tile.getContext("2d");
    if (!tctx) return null;
    tctx.fillStyle = "#191e22";
    tctx.beginPath();
    tctx.arc(2.5, 2.5, 1.3, 0, Math.PI * 2);
    tctx.fill();
    this.halftonePattern = this.context.createPattern(tile, "repeat");
    return this.halftonePattern;
  }

  syncDisplay() {
    const isCain = this.isCainSurface();
    if (isCain) this.ensureCainFonts();
    const shouldShow = Boolean(!this.routeHidden && (isCain || this.clock));
    if (!shouldShow) {
      this.baseOpacity = 0;
      gsap.killTweensOf(this.material);
      if (!this.object.visible && this.material.opacity === 0) {
        this.drawKey = "";
        return;
      }
      gsap.to(this.material, {
        opacity: 0,
        duration: whenMotion(0.24),
        ease: "power2.out",
        onComplete: () => {
          if (this.disposed) return;
          if (this.routeHidden || (!this.isCainSurface() && !this.clock)) {
            this.object.visible = false;
            this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
            this.texture.needsUpdate = true;
            this.drawKey = "";
            this.ctx.app.invalidate?.();
          }
        },
      });
      this.ctx.app.invalidate?.();
      return;
    }

    this.redraw();
    let targetOpacity = 0.88;
    if (isCain) {
      const layout = this.getCainLayout();
      if (layout.mode === "frame-only") {
        targetOpacity = 0.62;
      } else if (layout.mode === "idle") {
        targetOpacity = 0.92;
      } else if (layout.mainClock) {
        const seg = Math.max(1, Number(layout.mainClock.segments) || 6);
        const val = Math.max(0, Math.min(seg, Number(layout.mainClock.value) || 0));
        targetOpacity = seg - val <= 1 ? 0.98 : val / seg >= 0.5 ? 0.95 : 0.92;
      }
    } else if (this.clock) {
      const ratio = this.clock.value / Math.max(1, this.clock.segments);
      const isCritical = this.clock.segments - this.clock.value <= 1;
      targetOpacity = isCritical ? 0.98 : ratio >= 0.5 ? 0.92 : 0.86;
    }
    this.baseOpacity = targetOpacity;
    this.object.visible = true;
    gsap.killTweensOf(this.material);
    gsap.to(this.material, {
      opacity: targetOpacity,
      duration: whenMotion(0.32),
      ease: "power2.out",
      onUpdate: () => {
        this.ctx.app.invalidate?.();
      },
    });
    this.ctx.app.invalidate?.();
  }

  setRouteHidden(hidden) {
    const next = Boolean(hidden);
    if (this.routeHidden === next) return;
    this.routeHidden = next;
    this.syncDisplay();
  }

  setEventClock(clock, options = {}) {
    const next = clock ?? null;
    const nextClocks = Array.isArray(options?.clocks) ? options.clocks : [];
    const nextSuppressed = Boolean(options?.suppressed);
    const nextExplicit = Boolean(options?.explicitSelection);
    const prevSig = `${clockFingerprint(this.clock)}#${this.suppressed}#${this.explicitSelection}#${this.clocks.map(clockFingerprint).join(",")}`;
    const nextSig = `${clockFingerprint(next)}#${nextSuppressed}#${nextExplicit}#${nextClocks.map(clockFingerprint).join(",")}`;
    this.clock = next;
    this.clocks = nextClocks;
    this.suppressed = nextSuppressed;
    this.explicitSelection = nextExplicit;
    if (prevSig === nextSig && this.object.visible === Boolean(!this.routeHidden && (this.isCainSurface() || this.clock))) {
      return;
    }
    this.syncDisplay();
  }

  refreshInk() {
    this.drawKey = "";
    this.syncDisplay();
  }

  redraw() {
    if (this.isCainSurface()) {
      this.drawCainHuntTabletop();
      return;
    }
    this.drawStandardEventClock();
  }

  drawStandardEventClock() {
    const clock = this.clock;
    if (!clock) return;
    const ink = this.ctx.surfaceInk ?? {
      isDark: false,
      stampInk: "#514b3e",
      stampHoverInk: "#2a241b",
      wellInk: "#655d4c",
    };
    const key = `std|${clockFingerprint(clock)}|${ink.isDark}|${ink.stampInk}|${ink.stampHoverInk}|${ink.dangerInk ?? ""}`;
    if (key === this.drawKey) return;
    this.drawKey = key;

    const ctx = this.context;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);

    const segments = Math.max(2, Math.min(24, Number(clock.segments) || 6));
    const value = Math.max(0, Math.min(segments, Number(clock.value) || 0));
    const ratio = value / segments;
    const triggered = value >= segments;
    const critical = !triggered && segments - value === 1;
    const tense = triggered || critical || ratio >= 0.5;

    const isDark = Boolean(ink.isDark);
    const baseInk = ink.stampHoverInk || (isDark ? "#f5dfad" : "#2a241b");
    const mutedInk = ink.stampInk || (isDark ? "#d8bc82" : "#514b3e");
    const dangerInk = ink.dangerInk || (isDark ? "#e56a56" : "#8e261b");
    const accent = tense ? dangerInk : baseInk;

    const title =
      clock.noteTitle &&
      clock.noteTitle !== clock.name &&
      !clock.noteTitle.includes(clock.name)
        ? `${clock.name} · ${clock.noteTitle}`
        : clock.noteTitle || clock.name || "事件钟";

    const marginX = 96;
    const innerW = W - marginX * 2;

    // 1. Subtle architectural framing hairlines across the top & bottom of the monumental block
    const blockTop = 195;
    const blockBottom = H - 155;
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = isDark ? 0.22 : 0.18;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(marginX, blockTop);
    ctx.lineTo(W - marginX, blockTop);
    ctx.moveTo(marginX, blockBottom);
    ctx.lineTo(W - marginX, blockBottom);
    ctx.stroke();

    const valStr = String(value).padStart(2, "0");
    const segStr = String(segments).padStart(2, "0");

    // 3. MONUMENTAL FULL-TRAY TITLE spanning edge-to-edge!
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = triggered || critical ? dangerInk : baseInk;
    ctx.globalAlpha = triggered
      ? isDark
        ? 0.46
        : 0.36
      : critical
        ? isDark
          ? 0.4
          : 0.32
        : isDark
          ? 0.3
          : 0.24;

    let titleSize = 268;
    const fontFamily = FONT_WENKAI;
    ctx.font = `700 ${titleSize}px ${fontFamily}`;
    while (ctx.measureText(title).width > innerW * 0.96 && titleSize > 78) {
      titleSize -= 8;
      ctx.font = `700 ${titleSize}px ${fontFamily}`;
    }
    const titleY = H * 0.44;
    ctx.fillText(title, W / 2, titleY);

    // 4. FULL-WIDTH LINEAR SEGMENTED PROGRESS TRACK (NO radial pie circle!)
    const barY = H * 0.655;
    const barH = segments > 12 ? 44 : 58;
    const gap = segments > 12 ? 10 : segments > 8 ? 14 : 20;
    const segW = (innerW - gap * (segments - 1)) / segments;

    for (let i = 0; i < segments; i++) {
      const sx = marginX + i * (segW + gap);
      const filled = i < value;
      if (filled) {
        ctx.fillStyle = accent;
        ctx.globalAlpha = triggered
          ? isDark
            ? 0.62
            : 0.52
          : critical
            ? isDark
              ? 0.56
              : 0.46
            : isDark
              ? 0.44
              : 0.36;
        ctx.fillRect(sx, barY, segW, barH);
      } else {
        ctx.fillStyle = mutedInk;
        ctx.globalAlpha = isDark ? 0.08 : 0.06;
        ctx.fillRect(sx, barY, segW, barH);
        ctx.strokeStyle = accent;
        ctx.globalAlpha = isDark ? 0.32 : 0.24;
        ctx.lineWidth = 3;
        ctx.strokeRect(sx + 1.5, barY + 1.5, segW - 3, barH - 3);
      }
      // Subtle segment numeral inside each bar when segments <= 12
      if (segments <= 12) {
        ctx.font = `600 24px ${FONT_WENKAI_MONO}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = filled ? (isDark ? "#12100d" : "#f4efe4") : mutedInk;
        ctx.globalAlpha = filled ? 0.55 : 0.28;
        ctx.fillText(String(i + 1).padStart(2, "0"), sx + segW - 10, barY + barH - 6);
      }
    }

    // 5. Bottom monumental counter + consequence warning line
    const footerY = barY + barH + 58;
    ctx.textBaseline = "middle";

    // Left: consequence text
    if (clock.consequence) {
      ctx.textAlign = "left";
      ctx.fillStyle = mutedInk;
      ctx.globalAlpha = isDark ? 0.48 : 0.4;
      let subSize = 42;
      ctx.font = `500 ${subSize}px ${FONT_WENKAI}`;
      const maxSubW = innerW * 0.68;
      const subText = `满格后果 · ${clock.consequence}`;
      while (ctx.measureText(subText).width > maxSubW && subSize > 24) {
        subSize -= 2;
        ctx.font = `500 ${subSize}px ${FONT_WENKAI}`;
      }
      ctx.fillText(subText, marginX, footerY);
    }

    // Right: large tabular fraction
    ctx.textAlign = "right";
    ctx.fillStyle = accent;
    ctx.globalAlpha = triggered || critical ? (isDark ? 0.72 : 0.6) : (isDark ? 0.5 : 0.4);
    ctx.font = `700 84px ${fontFamily}`;
    ctx.fillText(`${valStr} / ${segStr}`, W - marginX, footerY);

    // 6. Triggered diagonal rubber stamp across right-top if full
    if (triggered) {
      ctx.save();
      ctx.translate(W - marginX - 180, blockTop + 120);
      ctx.rotate(-0.14);
      ctx.strokeStyle = dangerInk;
      ctx.fillStyle = dangerInk;
      ctx.globalAlpha = isDark ? 0.62 : 0.52;
      ctx.lineWidth = 8;
      ctx.strokeRect(-165, -52, 330, 104);
      ctx.font = `700 54px ${FONT_WENKAI}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("已 触 发", 0, 2);
      ctx.restore();
    }

    ctx.restore();
    this.texture.needsUpdate = true;
  }

  drawCainSeal(ctx, cx, cy, scale, aspectComp, color, alpha) {
    const paths = getCainSealPaths();
    if (!paths) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale * aspectComp, scale);
    ctx.strokeStyle = color;
    ctx.fillStyle = "none";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.globalAlpha = alpha * 0.72;
    ctx.lineWidth = 1.65;
    ctx.stroke(paths.rays);

    ctx.globalAlpha = alpha * 0.92;
    ctx.lineWidth = 2.4;
    ctx.stroke(paths.outerTri);

    ctx.globalAlpha = alpha * 0.48;
    ctx.lineWidth = 2.0;
    ctx.stroke(paths.innerTri);

    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3.2;
    ctx.stroke(paths.heartOutline);

    ctx.globalAlpha = alpha * 0.9;
    ctx.lineWidth = 2.15;
    ctx.stroke(paths.heartVessels);
    ctx.restore();
  }

  drawCainSlash(ctx, x, y, width, height, index, compact = false) {
    const slashPath = getCainSlashPath();
    const cx = x + width * 0.5;
    const cy = y + height * 0.5;
    const angleJitter = (((index * 37) % 7) - 3) * 0.014;
    const sx = (width / 236) * (compact ? 1.06 : 1.03);
    const sy = (height / 106) * (compact ? 1.06 : 1.08);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleJitter);
    ctx.scale(sx, sy);
    if (slashPath) {
      ctx.fillStyle = "#b8231c";
      ctx.globalAlpha = 0.94;
      ctx.fill(slashPath);
    }
    ctx.lineCap = "round";
    ctx.strokeStyle = "#cf362b";
    ctx.globalAlpha = 0.88;
    ctx.lineWidth = compact ? 3.2 : 2.5;
    ctx.beginPath();
    ctx.moveTo(-116, 70);
    ctx.lineTo(36, -6);
    ctx.moveTo(28, -24);
    ctx.lineTo(124, -73);
    ctx.moveTo(-98, 46);
    ctx.lineTo(-18, 6);
    ctx.moveTo(38, -6);
    ctx.lineTo(94, -41);
    ctx.stroke();

    ctx.strokeStyle = "#871712";
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = compact ? 2.4 : 1.8;
    ctx.beginPath();
    ctx.moveTo(-124, 76);
    ctx.lineTo(128, -76);
    ctx.stroke();
    ctx.restore();
  }

  drawCainTalismanCell(ctx, x, y, width, height, index, filled, options = {}) {
    const { showIndex = true, compact = false } = options;
    if (filled) {
      ctx.save();
      ctx.fillStyle = "#d5d2c4";
      ctx.globalAlpha = compact ? 0.92 : 0.9;
      ctx.fillRect(x, y, width, height);

      const halftone = this.getHalftonePattern();
      if (halftone) {
        ctx.fillStyle = halftone;
        ctx.globalAlpha = compact ? 0.28 : 0.36;
        ctx.fillRect(x + 2, y + 2, Math.max(0, width - 4), Math.max(0, height - 4));
      }

      ctx.strokeStyle = "#43463e";
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = compact ? 1.2 : 1.6;
      const inset = compact ? 3 : 5;
      ctx.strokeRect(
        x + inset,
        y + inset,
        Math.max(0, width - inset * 2),
        Math.max(0, height - inset * 2),
      );

      if (showIndex) {
        ctx.font = `700 ${width < 110 ? 18 : 22}px ${FONT_CAIN_MONO}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = "#181d20";
        ctx.globalAlpha = 0.86;
        ctx.fillText(
          String(index + 1).padStart(2, "0"),
          x + width - 12,
          y + height - 8,
        );
      }
      ctx.restore();
      this.drawCainSlash(ctx, x, y, width, height, index, compact);
      return;
    }

    ctx.save();
    ctx.fillStyle = "#0b1014";
    ctx.globalAlpha = compact ? 0.2 : 0.24;
    ctx.fillRect(x, y, width, height);

    ctx.strokeStyle = "#cbc8b8";
    ctx.globalAlpha = compact ? 0.78 : 0.76;
    ctx.lineWidth = compact ? 2.0 : 2.3;
    ctx.strokeRect(x + 1.15, y + 1.15, Math.max(0, width - 2.3), Math.max(0, height - 2.3));

    if (showIndex) {
      ctx.font = `600 ${width < 110 ? 18 : 22}px ${FONT_CAIN_MONO}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillStyle = "#dad7c9";
      ctx.globalAlpha = 0.72;
      ctx.fillText(
        String(index + 1).padStart(2, "0"),
        x + width - 12,
        y + height - 8,
      );
    }
    ctx.restore();
  }

  drawCainHuntTabletop() {
    const layout = this.getCainLayout();
    const aspectRounded = Math.round((this.worldAspect || 1.6) * 100);
    const key = `cain|${layout.mode}|${layout.mainKind ?? ""}|${layout.showCainRules}|${clockFingerprint(layout.mainClock)}|${clockFingerprint(layout.tensionClock)}|${aspectRounded}`;
    if (key === this.drawKey) return;
    this.drawKey = key;

    const ctx = this.context;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);

    const canvasAspect = W / H;
    const aspectComp = Math.max(
      0.66,
      Math.min(1.15, canvasAspect / Math.max(0.8, this.worldAspect || canvasAspect)),
    );

    const boneBright = "#ede9dc";
    const boneMain = "#dbd7c8";
    const boneMuted = "#b8b4a6";
    const crimson = "#cc352b";

    const marginX = 88;
    const rightX = W - marginX;
    const innerW = rightX - marginX;
    const cx = W / 2;

    ctx.save();

    // 1. Subtle top divider cleanly below real 3D menu bar & map scroll slot
    const topRuleY = 116;
    ctx.strokeStyle = boneMain;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(marginX, topRuleY);
    ctx.lineTo(rightX, topRuleY);
    ctx.stroke();

    // 2. Institutional header band (y = 128..184)
    const headerY = 158;
    this.drawCainSeal(ctx, marginX + 24, headerY - 3, 0.165, aspectComp, boneBright, 0.85);

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = boneBright;
    ctx.globalAlpha = 0.88;
    ctx.font = `700 32px ${FONT_CAIN_SERIF}`;
    ctx.fillText("CAIN", marginX + 54, headerY);

    ctx.fillStyle = boneMain;
    ctx.globalAlpha = 0.68;
    ctx.font = `600 18px ${FONT_CAIN_MONO}`;
    ctx.fillText("/ CASTLE", marginX + 154, headerY + 1);

    ctx.globalAlpha = 0.56;
    ctx.font = `500 17px ${FONT_CAIN_MONO}`;
    ctx.fillText("// FIELD OPERATIONS", marginX + 266, headerY + 1);

    if (layout.mode === "clock") {
      ctx.textAlign = "center";
      ctx.fillStyle = boneMain;
      ctx.globalAlpha = 0.72;
      ctx.font = `700 21px ${FONT_CAIN_MONO}`;
      ctx.fillText("T H E   H U N T", cx, headerY + 1);
    }

    // Top-right companion Tension talisman (ONLY when a real visible 3-seg Tension clock exists)
    if (layout.mode === "clock" && layout.tensionClock) {
      const tSeg = 3;
      const tVal = Math.max(0, Math.min(tSeg, Number(layout.tensionClock.value) || 0));
      const tStr = `${String(tVal).padStart(2, "0")} / 03`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = tVal >= tSeg ? crimson : boneBright;
      ctx.globalAlpha = 0.9;
      ctx.font = `700 30px ${FONT_CAIN_MONO}`;
      ctx.fillText(tStr, rightX - 4, headerY + 1);

      const boxW = 58;
      const boxH = 34;
      const boxGap = 8;
      const boxesTotalW = tSeg * boxW + (tSeg - 1) * boxGap;
      const boxesStartX = rightX - 150 - boxesTotalW;
      const boxesY = headerY - boxH / 2;
      for (let i = 0; i < tSeg; i++) {
        this.drawCainTalismanCell(
          ctx,
          boxesStartX + i * (boxW + boxGap),
          boxesY,
          boxW,
          boxH,
          i,
          i < tVal,
          { showIndex: false, compact: true },
        );
      }

      ctx.textAlign = "right";
      ctx.fillStyle = boneMain;
      ctx.globalAlpha = 0.84;
      ctx.font = `700 19px ${FONT_CAIN_MONO}`;
      ctx.fillText("TENSION", boxesStartX - 18, headerY + 1);

      ctx.fillStyle = boneBright;
      ctx.globalAlpha = 0.88;
      ctx.font = `700 24px ${FONT_WENKAI}`;
      ctx.fillText("紧张", boxesStartX - 126, headerY + 1);
    }

    // 3. Upper & lower architectural hairlines with vertical end ticks (cleanly above ArchiveWell)
    const upperLineY = 200;
    const lowerLineY = 982;
    ctx.strokeStyle = boneMain;
    ctx.globalAlpha = 0.44;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, upperLineY);
    ctx.lineTo(rightX, upperLineY);
    ctx.moveTo(marginX, upperLineY - 22);
    ctx.lineTo(marginX, upperLineY + 26);
    ctx.moveTo(rightX, upperLineY - 22);
    ctx.lineTo(rightX, upperLineY + 26);

    ctx.moveTo(marginX, lowerLineY);
    ctx.lineTo(rightX, lowerLineY);
    ctx.moveTo(marginX, lowerLineY + 7);
    ctx.lineTo(rightX, lowerLineY + 7);
    ctx.moveTo(marginX, lowerLineY - 22);
    ctx.lineTo(marginX, lowerLineY + 16);
    ctx.moveTo(rightX, lowerLineY - 22);
    ctx.lineTo(rightX, lowerLineY + 16);
    ctx.stroke();

    // 4. Giant ultra-faint inverted double-triangle watermark across center tray
    const triTopY = 236;
    const triBotY = 948;
    const triHalfW = 540 * aspectComp;
    ctx.save();
    ctx.strokeStyle = boneMain;
    ctx.globalAlpha = layout.mode === "frame-only" ? 0.08 : 0.13;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - triHalfW, triTopY);
    ctx.lineTo(cx + triHalfW, triTopY);
    ctx.lineTo(cx, triBotY);
    ctx.closePath();
    ctx.stroke();

    ctx.globalAlpha = layout.mode === "frame-only" ? 0.05 : 0.08;
    ctx.lineWidth = 1.6;
    const insetW = triHalfW * 0.955;
    ctx.beginPath();
    ctx.moveTo(cx - insetW, triTopY + 12);
    ctx.lineTo(cx + insetW, triTopY + 12);
    ctx.lineTo(cx, triBotY - 18);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // 5. Bottom archival motto + subtle baseline stopping cleanly before ArchiveWell
    ctx.save();
    ctx.strokeStyle = boneMain;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(marginX, 1126);
    ctx.lineTo(1450, 1126);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = boneMuted;
    ctx.globalAlpha = 0.66;
    ctx.font = `600 19px ${FONT_CAIN_MONO}`;
    ctx.fillText("AS ABOVE, SO BELOW", marginX + 4, 1178);
    ctx.restore();

    // 6. Center mode rendering
    if (layout.mode === "idle") {
      const wingY = 446;
      ctx.save();
      ctx.strokeStyle = boneMuted;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 430 * aspectComp, wingY);
      ctx.lineTo(cx - 165 * aspectComp, wingY);
      ctx.moveTo(cx + 165 * aspectComp, wingY);
      ctx.lineTo(cx + 430 * aspectComp, wingY);
      ctx.moveTo(cx - 418 * aspectComp, wingY + 5);
      ctx.lineTo(cx - 170 * aspectComp, wingY + 5);
      ctx.moveTo(cx + 170 * aspectComp, wingY + 5);
      ctx.lineTo(cx + 418 * aspectComp, wingY + 5);
      ctx.stroke();
      ctx.restore();

      this.drawCainSeal(ctx, cx, 428, 1.0, aspectComp, boneBright, 0.84);

      ctx.save();
      ctx.translate(cx, 692);
      ctx.scale(Math.min(1, aspectComp * 1.06), 1);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = boneMain;
      ctx.globalAlpha = 0.72;
      ctx.font = `700 176px ${FONT_CAIN_SERIF}`;
      ctx.fillText("THE HUNT", 0, 0);
      ctx.restore();

      // Subtle axis divider + crimson diamond accent
      const subRuleY = 796;
      ctx.save();
      ctx.strokeStyle = boneMain;
      ctx.globalAlpha = 0.44;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 380, subRuleY);
      ctx.lineTo(cx - 28, subRuleY);
      ctx.moveTo(cx + 28, subRuleY);
      ctx.lineTo(cx + 380, subRuleY);
      ctx.stroke();

      ctx.fillStyle = crimson;
      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      ctx.moveTo(cx, subRuleY - 8);
      ctx.lineTo(cx + 8 * aspectComp, subRuleY);
      ctx.lineTo(cx, subRuleY + 8);
      ctx.lineTo(cx - 8 * aspectComp, subRuleY);
      ctx.closePath();
      ctx.fill();

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = boneMuted;
      ctx.globalAlpha = 0.5;
      ctx.font = `600 20px ${FONT_CAIN_MONO}`;
      ctx.fillText("CAIN  //  CASTLE  ·  UNIVERSAL HUNTING TABLE", cx, 848);
      ctx.restore();
    } else if (layout.mode === "clock" && layout.mainClock) {
      const clock = layout.mainClock;
      const segments = Math.max(2, Math.min(24, Number(clock.segments) || 6));
      const value = Math.max(0, Math.min(segments, Number(clock.value) || 0));
      const triggered = value >= segments;
      const critical = !triggered && segments - value === 1;

      // Horizontal double wing lines flanking center heart seal
      const wingY = 348;
      ctx.save();
      ctx.strokeStyle = boneMuted;
      ctx.globalAlpha = 0.3;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 430 * aspectComp, wingY);
      ctx.lineTo(cx - 140 * aspectComp, wingY);
      ctx.moveTo(cx + 140 * aspectComp, wingY);
      ctx.lineTo(cx + 430 * aspectComp, wingY);
      ctx.moveTo(cx - 420 * aspectComp, wingY + 4);
      ctx.lineTo(cx - 145 * aspectComp, wingY + 4);
      ctx.moveTo(cx + 145 * aspectComp, wingY + 4);
      ctx.lineTo(cx + 420 * aspectComp, wingY + 4);
      ctx.stroke();
      ctx.restore();

      this.drawCainSeal(ctx, cx, 336, 0.78, aspectComp, boneBright, 0.86);

      // Huge sharp editorial serif title
      const displayTitle =
        layout.mainKind === "pressure"
          ? "PRESSURE"
          : layout.mainKind === "tension"
            ? "TENSION"
            : clock.name || "事件钟";
      const useEditorialSerif =
        layout.mainKind === "pressure" ||
        layout.mainKind === "tension" ||
        isAsciiOnly(displayTitle);
      const titleScaleX = useEditorialSerif
        ? Math.min(0.94, aspectComp * 1.04)
        : Math.min(1, aspectComp * 1.08);
      const maxTitleW = (innerW * 0.94) / Math.max(0.65, titleScaleX);

      ctx.save();
      ctx.translate(cx, 554);
      ctx.scale(titleScaleX, 1);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = boneMain;
      ctx.globalAlpha = triggered ? 0.84 : 0.76;
      let titleSize = useEditorialSerif ? 196 : 164;
      const titleFont = useEditorialSerif ? FONT_CAIN_SERIF : FONT_WENKAI;
      ctx.font = `700 ${titleSize}px ${titleFont}`;
      while (ctx.measureText(displayTitle).width > maxTitleW && titleSize > 66) {
        titleSize -= 6;
        ctx.font = `700 ${titleSize}px ${titleFont}`;
      }
      ctx.fillText(displayTitle, 0, 0);
      ctx.restore();

      // Subtitle with flanking hairlines
      const subtitle = extractCainClockSubtitle(clock, layout.mainKind ?? "generic");
      const subY = 648;
      if (subtitle) {
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = boneBright;
        ctx.globalAlpha = 0.86;
        let subSize = 36;
        ctx.font = `700 ${subSize}px ${FONT_WENKAI}`;
        while (ctx.measureText(subtitle).width > innerW * 0.56 && subSize > 22) {
          subSize -= 2;
          ctx.font = `700 ${subSize}px ${FONT_WENKAI}`;
        }
        const subW = ctx.measureText(subtitle).width;
        ctx.fillText(subtitle, cx, subY);

        const ruleHalfSpan = Math.max(subW * 0.5 + 240, 380);
        const gapHalf = subW * 0.5 + 34;
        ctx.strokeStyle = boneMain;
        ctx.globalAlpha = 0.52;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(Math.max(marginX + 60, cx - ruleHalfSpan), subY);
        ctx.lineTo(cx - gapHalf, subY);
        ctx.moveTo(cx + gapHalf, subY);
        ctx.lineTo(Math.min(rightX - 60, cx + ruleHalfSpan), subY);
        ctx.stroke();
        ctx.restore();
      }

      // Full-width rectangular talisman boxes (01..NN)
      const barY = 706;
      const barH = segments > 12 ? 78 : 96;
      const gap = segments > 12 ? 10 : segments > 8 ? 14 : 18;
      const segW = (innerW - gap * (segments - 1)) / segments;
      const showIndex = segments <= 16;
      for (let i = 0; i < segments; i++) {
        const sx = marginX + i * (segW + gap);
        this.drawCainTalismanCell(ctx, sx, barY, segW, barH, i, i < value, {
          showIndex,
          compact: segments > 10,
        });
      }

      // Footer row (y = 858..952, completely above ArchiveWell)
      const footerLine1Y = 868;
      const footerLine2Y = 918;
      ctx.save();
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      if (layout.showCainRules) {
        ctx.fillStyle = boneBright;
        ctx.globalAlpha = 0.88;
        ctx.font = `700 26px ${FONT_WENKAI}`;
        ctx.fillText("紧张满格", marginX + 4, footerLine1Y);
        ctx.fillStyle = boneMain;
        ctx.globalAlpha = 0.72;
        ctx.font = `500 25px ${FONT_WENKAI}`;
        ctx.fillText("清零 · 压迫 +1 · 紧张行动", marginX + 144, footerLine1Y);

        ctx.fillStyle = boneBright;
        ctx.globalAlpha = 0.88;
        ctx.font = `700 26px ${FONT_WENKAI}`;
        ctx.fillText("集体休息", marginX + 4, footerLine2Y);
        ctx.fillStyle = boneMain;
        ctx.globalAlpha = 0.72;
        ctx.font = `500 25px ${FONT_WENKAI}`;
        const restLine = clock.consequence
          ? `压迫 +1   ·   满格后果：${clock.consequence}`
          : "压迫 +1";
        ctx.fillText(restLine, marginX + 144, footerLine2Y);
      } else if (clock.consequence) {
        ctx.fillStyle = boneMain;
        ctx.globalAlpha = 0.74;
        let consSize = 28;
        ctx.font = `500 ${consSize}px ${FONT_WENKAI}`;
        const consText = `满格后果 · ${clock.consequence}`;
        while (ctx.measureText(consText).width > innerW * 0.66 && consSize > 20) {
          consSize -= 2;
          ctx.font = `500 ${consSize}px ${FONT_WENKAI}`;
        }
        ctx.fillText(consText, marginX + 4, (footerLine1Y + footerLine2Y) * 0.5);
      }

      // Bottom-right bold monospace fraction (04 / 06)
      const valStr = String(value).padStart(2, "0");
      const segStr = String(segments).padStart(2, "0");
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = triggered ? crimson : critical ? "#e45547" : boneBright;
      ctx.globalAlpha = triggered || critical ? 0.94 : 0.86;
      ctx.font = `700 92px ${FONT_CAIN_MONO}`;
      ctx.fillText(`${valStr} / ${segStr}`, rightX - 2, 902);
      ctx.restore();

      // Triggered crimson stamp if full
      if (triggered) {
        ctx.save();
        ctx.translate(rightX - 165, 290);
        ctx.rotate(-0.11);
        ctx.strokeStyle = crimson;
        ctx.fillStyle = crimson;
        ctx.globalAlpha = 0.84;
        ctx.lineWidth = 6;
        ctx.strokeRect(-142, -42, 284, 84);
        ctx.font = `700 44px ${FONT_WENKAI}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("已 触 发", 0, 2);
        ctx.restore();
      }
    }

    ctx.restore();
    this.texture.needsUpdate = true;
  }

  frame(dt) {
    const { layout, floorY } = this.ctx.counter.get();
    if (!layout) return;
    // Span almost the entire recessed tabletop cleanly inside the bevel walls
    const w = layout.indentWidth * 0.92;
    const h = layout.indentHeight * 0.86;
    this.object.scale.set(w, h, 1);
    this.object.position.set(0, floorY + 0.0022, 0.015);
    const nextAspect = w / Math.max(0.1, h);
    if (Math.abs(nextAspect - this.worldAspect) > 0.015) {
      this.worldAspect = nextAspect;
      if (this.isCainSurface()) {
        this.drawKey = "";
        this.redraw();
      }
    }

    // Gentle ominous pulse when critical (1 segment left)
    const inkPulse = this.ctx.clockAtmosphere?.getClockInkPulse?.() ?? 0;
    const activeClock = this.isCainSurface()
      ? this.getCainLayout().mainClock
      : this.clock;
    if (activeClock && !this.routeHidden) {
      const isCritical =
        activeClock.segments - activeClock.value === 1 &&
        activeClock.value < activeClock.segments;
      if (inkPulse > 0.02 || isCritical) {
        const speed = 2.4 + inkPulse * 3.2;
        this.pulsePhase += Math.min(dt || 0.016, 0.05) * speed;
        const amp = isCritical ? 0.14 : Math.min(0.18, inkPulse * 0.16);
        const pulse = 1 - amp * 0.5 + Math.sin(this.pulsePhase) * amp;
        this.material.opacity = Math.min(1, this.baseOpacity * pulse);
      }
    }
  }

  dispose() {
    this.disposed = true;
    this.off();
    gsap.killTweensOf(this.material);
    this.halftonePattern = null;
    this.texture.dispose();
    this.material.dispose();
    this.geometry.dispose();
    this.object.removeFromParent();
  }
}
