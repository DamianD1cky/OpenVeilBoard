import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  uniform,
} from "../engine/index.js";
import { PAINT_WEAR_WGSL, paintWearHooks } from "./plaster.js";
import { gsap, whenMotion } from "../shared/motion.js";
import { FONT_WENKAI } from "../shared/fonts.js";

const STAMP_HEIGHT = 0.085;
const LEFT_WIDTH = 1.25;
const RIGHT_WIDTH = 1.45;
const CANVAS_H = 128;
const TOP_BAR_FONT_RATIO = 0.64;

function createWearStampMesh(width, height) {
  const canvas = document.createElement("canvas");
  canvas.height = CANVAS_H;
  canvas.width = Math.min(3072, Math.max(256, Math.round((CANVAS_H * width) / height)));
  const context = canvas.getContext("2d", { colorSpace: "srgb" });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.maxMipLevels = 2;

  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const wear = paintWearHooks();
  material.hooks = {
    key: "surface-stamp",
    ...wear,
    uniforms: { ...wear.uniforms, inkEm: uniform(height) },
    functions: PAINT_WEAR_WGSL,
    opacityNode:
      "material.opacity * paintWear(positionWorld, material.inkEm).x",
  };
  const mesh = new Mesh(new PlaneGeometry(width, height), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 3;
  return { canvas, context, texture, material, mesh, width, height };
}

/**
 * Top-left room selector and top-right tabletop actions stenciled directly onto
 * the 3D recessed surface using the exact same SurfaceStamp + PAINT_WEAR_WGSL
 * shader pipeline as SurfaceClock3D and ArchiveWell.
 */
export class SurfaceMenu3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.object = new Group();
    this.left = createWearStampMesh(LEFT_WIDTH, STAMP_HEIGHT);
    this.right = createWearStampMesh(RIGHT_WIDTH, STAMP_HEIGHT);
    this.object.add(this.left.mesh, this.right.mesh);

    this.config = {
      roomName: "",
      roomActive: false,
      items: [],
    };
    this.hoveredId = null;
    this.routeHidden = false;
    this.suppressed = false;
    this.leftHit = null;
    this.rightHits = [];
    this.leftKey = "";
    this.rightKey = "";
    this.dirty = true;

    this.off = ctx.app.onFrame(() => this.frame());
  }

  setConfig(next = {}) {
    const normalized = {
      roomName: String(next.roomName ?? ""),
      roomActive: Boolean(next.roomActive),
      items: Array.isArray(next.items)
        ? next.items.map((item) => ({
            id: String(item.id),
            label: String(item.label),
            active: Boolean(item.active),
          }))
        : [],
    };
    const key = JSON.stringify(normalized);
    if (key === this.configKey) return;
    this.configKey = key;
    this.config = normalized;
    if (!normalized.roomName && normalized.items.length === 0) {
      this.hoveredId = null;
    }
    this.dirty = true;
    this.frame();
  }

  setHover(id) {
    const next = id ?? null;
    if (this.hoveredId === next) return;
    this.hoveredId = next;
    this.dirty = true;
    this.frame();
  }

  refreshInk() {
    this.leftKey = "";
    this.rightKey = "";
    this.dirty = true;
    this.frame();
  }

  setSuppressed(suppressed) {
    const next = Boolean(suppressed);
    if (this.suppressed === next) return;
    this.suppressed = next;
    const mats = [this.left.material, this.right.material];
    gsap.killTweensOf(mats);
    if (next) {
      this.hoveredId = null;
      this.object.visible = false;
      this.left.material.opacity = 0;
      this.right.material.opacity = 0;
    } else if (!this.routeHidden) {
      this.object.visible = true;
      this.left.material.opacity = 1;
      this.right.material.opacity = 1;
    }
    this.ctx.app.invalidate?.();
  }

  setRouteHidden(hidden) {
    const next = Boolean(hidden);
    if (this.routeHidden === next) return;
    this.routeHidden = next;
    if (this.suppressed) {
      this.hoveredId = null;
      this.object.visible = false;
      this.left.material.opacity = 0;
      this.right.material.opacity = 0;
      return;
    }
    this.ctx.app.invalidate?.();
    const mats = [this.left.material, this.right.material];
    gsap.killTweensOf(mats);
    if (next) {
      this.hoveredId = null;
      gsap.to(mats, {
        opacity: 0,
        duration: whenMotion(0.22),
        ease: "power2.in",
        onComplete: () => {
          if (this.routeHidden) this.object.visible = false;
        },
      });
    } else {
      this.object.visible = true;
      gsap.to(mats, {
        opacity: 1,
        duration: whenMotion(0.34),
        delay: whenMotion(0.12),
        ease: "power2.out",
      });
    }
  }

  drawLeft(baseInk, hoverInk, shadowColor = "") {
    const label = this.config.roomName ? this.config.roomName : "";
    const active = this.config.roomActive;
    const hovered = this.hoveredId === "room";
    const key = `${label}|${active}|${hovered}|${baseInk}|${hoverInk}|${shadowColor}`;
    if (key === this.leftKey) return false;
    this.leftKey = key;

    const { canvas, context: ctx, texture } = this.left;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    if (!label) {
      this.leftHit = null;
      texture.needsUpdate = true;
      return true;
    }

    const padL = 12;
    const maxW = width - padL * 2;
    let size = Math.round(height * TOP_BAR_FONT_RATIO);
    ctx.font = `500 ${size}px ${FONT_WENKAI}`;
    while (ctx.measureText(label).width > maxW && size > 18) {
      size -= 2;
      ctx.font = `500 ${size}px ${FONT_WENKAI}`;
    }
    const textW = Math.min(maxW, ctx.measureText(label).width);
    const color = active || hovered ? hoverInk : baseInk;
    ctx.save();
    if (shadowColor) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = Math.max(4, Math.round(height * 0.065));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(height * 0.02));
    }
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, padL, height * 0.5);

    if (active) {
      ctx.fillRect(padL, height * 0.5 + size * 0.56, textW, 3);
    }
    ctx.restore();

    this.leftHit = {
      id: "room",
      label,
      u0: Math.max(0, (padL - 22) / width),
      u1: Math.min(1, (padL + textW + 26) / width),
    };
    texture.needsUpdate = true;
    return true;
  }

  drawRight(baseInk, hoverInk, shadowColor = "") {
    const items = this.config.items;
    const key = `${JSON.stringify(items)}|${this.hoveredId}|${baseInk}|${hoverInk}|${shadowColor}`;
    if (key === this.rightKey) return false;
    this.rightKey = key;

    const { canvas, context: ctx, texture } = this.right;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    this.rightHits = [];
    if (!items.length) {
      texture.needsUpdate = true;
      return true;
    }

    const padR = 12;
    const availW = width - padR * 2;
    let size = Math.round(height * TOP_BAR_FONT_RATIO);
    let gap = Math.round(height * 0.62);
    const measureTotal = () => {
      ctx.font = `500 ${size}px ${FONT_WENKAI}`;
      const widths = items.map((item) => ctx.measureText(item.label).width);
      const total =
        widths.reduce((sum, w) => sum + w, 0) +
        gap * Math.max(0, items.length - 1);
      return { widths, total };
    };

    let measured = measureTotal();
    while (measured.total > availW && size > 18) {
      size -= 2;
      gap = Math.max(20, Math.round(gap * 0.94));
      measured = measureTotal();
    }

    ctx.save();
    if (shadowColor) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = Math.max(4, Math.round(height * 0.065));
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(height * 0.02));
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    let cursorX = width - padR - measured.total;
    items.forEach((item, idx) => {
      const w = measured.widths[idx];
      const hovered = this.hoveredId === item.id;
      const color = item.active || hovered ? hoverInk : baseInk;
      ctx.fillStyle = color;
      ctx.fillText(item.label, cursorX, height * 0.5);
      if (item.active) {
        ctx.fillRect(cursorX, height * 0.5 + size * 0.56, w, 3);
      }
      const padHit = Math.min(gap * 0.42, 26);
      this.rightHits.push({
        id: item.id,
        label: item.label,
        u0: Math.max(0, (cursorX - padHit) / width),
        u1: Math.min(1, (cursorX + w + padHit) / width),
      });
      cursorX += w + gap;
    });
    ctx.restore();

    texture.needsUpdate = true;
    return true;
  }

  frame() {
    const { layout, floorY } = this.ctx.counter.get();
    if (!layout) return;
    const narrow = (this.ctx.app.size?.width ?? 1280) < 920;
    const scale = Math.min(
      narrow ? 0.85 : 1,
      layout.indentWidth / (narrow ? 2.5 : 2.3),
    );
    const marginX = Math.max(0.08, Math.min(0.14, layout.indentWidth * 0.032));
    const rowZ = -layout.indentHeight / 2 + (narrow ? 0.17 : 0.19);
    const leftW = LEFT_WIDTH * scale;
    const rightW = RIGHT_WIDTH * scale;

    this.left.mesh.scale.setScalar(scale);
    this.left.mesh.position.set(
      -layout.indentWidth / 2 + marginX + leftW / 2,
      floorY + 0.002,
      rowZ,
    );

    this.right.mesh.scale.setScalar(scale);
    this.right.mesh.position.set(
      layout.indentWidth / 2 - marginX - rightW / 2,
      floorY + 0.002,
      rowZ,
    );

    if (this.dirty) {
      this.dirty = false;
      const ink = this.ctx.surfaceInk;
      const baseInk = ink?.stampInk ?? "#514b3e";
      const hoverInk = ink?.stampHoverInk ?? "#2a241b";
      const shadowColor = ink?.stampShadow ?? "";
      const changedL = this.drawLeft(baseInk, hoverInk, shadowColor);
      const changedR = this.drawRight(baseInk, hoverInk, shadowColor);
      if (changedL || changedR) this.ctx.app.invalidate?.();
    }
  }

  hitMesh(part, hits, point) {
    if (!hits.length) return null;
    const pos = part.mesh.position;
    const s = part.mesh.scale.x || 1;
    const halfZ = (part.height * s) * 1.15;
    if (Math.abs(point.z - pos.z) > halfZ) return null;
    const worldW = part.width * s;
    const u = (point.x - (pos.x - worldW / 2)) / worldW;
    if (u < -0.02 || u > 1.02) return null;
    for (const h of hits) {
      if (u >= h.u0 && u <= h.u1) return h;
    }
    return null;
  }

  itemAt(point) {
    if (!point || this.suppressed || this.routeHidden || !this.object.visible) return null;
    if (this.leftHit) {
      const hit = this.hitMesh(this.left, [this.leftHit], point);
      if (hit) return hit;
    }
    return this.hitMesh(this.right, this.rightHits, point);
  }

  getWorldHitCenters() {
    if (this.suppressed || this.routeHidden || !this.object.visible) return [];
    const results = [];
    const pushHits = (part, hits) => {
      const pos = part.mesh.position;
      const s = part.mesh.scale.x || 1;
      const worldW = part.width * s;
      for (const h of hits) {
        const uMid = (h.u0 + h.u1) * 0.5;
        results.push({
          id: h.id,
          label: h.label,
          x: pos.x - worldW / 2 + uMid * worldW,
          y: pos.y,
          z: pos.z,
        });
      }
    };
    if (this.leftHit) pushHits(this.left, [this.leftHit]);
    pushHits(this.right, this.rightHits);
    return results;
  }

  dispose() {
    this.off();
    gsap.killTweensOf([this.left.material, this.right.material]);
    for (const part of [this.left, this.right]) {
      part.texture.dispose();
      part.material.dispose();
      part.mesh.geometry.dispose();
      part.mesh.removeFromParent();
    }
    this.object.removeFromParent();
  }
}
