import {
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
} from "../engine/index.js";
import {
  extrudeDown,
  createWellWallShape,
  createWellPlugShape,
} from "../shared/counterGeometry.js";
import {
  createNoteTexture,
  cardAspect,
  noteRoughnessMap,
} from "../features/polaroids/noteTexture.js";
import { resolveNoteCoverImageUrl } from "../domain/geometry.js";
import { createNoteBurnHooks } from "../features/polaroids/noteBurnHooks.js";
import { DropDockCue } from "./DropDockCue.js";
import { SurfaceStamp } from "./SurfaceClock3D.js";

export function fitScaleInWell(zone, cardWidth, cardHeight) {
  const maxW = zone.width * 0.78;
  const maxH = zone.height * 0.62;
  return Math.min(maxW / Math.max(cardWidth, 0.01), maxH / Math.max(cardHeight, 0.01), 0.92);
}

export function wellSeatOffsetZ(zone) {
  return -zone.height * 0.08;
}

export class ArchiveWell {
  constructor(ctx, plaster) {
    this.ctx = ctx;
    this.object = new Group();
    const { zone, floorY } = ctx.counter.get();
    this.zone = zone;
    this.object.position.set(zone.x, floorY, zone.z);
    const wall = new Mesh(
      extrudeDown(createWellWallShape(zone), 0.1, {
        enabled: true,
        size: 0.012,
        thickness: 0.012,
        segments: 3,
      }),
      plaster,
    );
    const base = new Mesh(
      extrudeDown(createWellPlugShape(zone), 0.014),
      plaster,
    );
    base.position.y = -0.1;
    base.receiveShadow = true;
    this.surfaceMeshes = [wall, base];
    this.object.add(wall, base);

    this.burnHooks = createNoteBurnHooks(null, 1);
    this.previewMaterial = new MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.85,
      metalness: 0,
      alphaTest: 0,
    });
    this.previewMaterial.hooks = this.burnHooks.hooks;
    this.preview = new Mesh(new PlaneGeometry(1, 1), this.previewMaterial);
    this.preview.rotation.x = -Math.PI / 2;
    this.preview.position.set(0, -0.084, wellSeatOffsetZ(zone));
    this.preview.receiveShadow = true;
    this.preview.visible = false;
    this.object.add(this.preview);

    this.stamp = new SurfaceStamp(ctx, zone.width * 0.9, zone.height * 0.15);
    this.stamp.object.position.set(0, -0.018, zone.height * 0.34);
    this.object.add(this.stamp.object);

    this.cue = new DropDockCue(ctx, { zone, floorY, active: false });
    ctx.app.scene.add(this.cue.object);
    this.archiveMode = false;
    this.previewSuppressed = false;
    this.previewRevealTimer = null;
    this.lastArchivedNotes = [];
    this.lastCount = 0;
    this.setArchived([]);
  }
  clearPreviewRevealTimer() {
    if (this.previewRevealTimer !== null) {
      clearTimeout(this.previewRevealTimer);
      this.previewRevealTimer = null;
    }
  }
  updatePreviewVisibility() {
    const shouldShow =
      this.lastCount > 0 && !this.archiveMode && !this.previewSuppressed;
    const changed = this.preview.visible !== shouldShow;
    this.preview.visible = shouldShow;
    if (changed) {
      this.ctx.app?.invalidate?.();
    }
    return shouldShow;
  }
  drawStamp(count = this.lastCount) {
    const ink = this.ctx.surfaceInk?.wellInk ?? "#655d4c";
    const shadow = this.ctx.surfaceInk?.stampShadow ?? "";
    const isTerminal = Boolean(this.ctx.surfaceInk?.terminalMode);
    this.stamp.draw(
      this.archiveMode
        ? isTerminal
          ? "[ <- DESKTOP ]"
          : "← 返回台面"
        : isTerminal
          ? `[ ARCHIVE :: ${String(count).padStart(2, "0")} ]`
          : "归档盒",
      ink,
      false,
      shadow,
    );
  }
  revealPreview() {
    this.clearPreviewRevealTimer();
    this.previewSuppressed = false;
    this.updatePreviewVisibility();
  }
  suppressPreviewFor(delayMs = 0) {
    this.clearPreviewRevealTimer();
    if (delayMs > 0) {
      this.previewSuppressed = true;
      this.updatePreviewVisibility();
      this.previewRevealTimer = setTimeout(() => {
        this.previewRevealTimer = null;
        if (this.disposed) return;
        this.previewSuppressed = false;
        this.updatePreviewVisibility();
      }, delayMs);
      return;
    }
    this.previewSuppressed = false;
    this.updatePreviewVisibility();
  }
  setArchiveMode(active, { delayPreviewMs = 0, waitForLanding = false } = {}) {
    const next = Boolean(active);
    if (this.archiveMode === next) return;
    this.archiveMode = next;
    this.clearPreviewRevealTimer();
    this.drawStamp(this.lastCount);
    if (next) {
      this.previewSuppressed = false;
      this.updatePreviewVisibility();
      this.ctx.app?.invalidate?.();
      return;
    }
    if (waitForLanding) {
      this.suppressPreviewFor(900);
    } else if (delayPreviewMs > 0) {
      this.suppressPreviewFor(delayPreviewMs);
    } else {
      this.previewSuppressed = false;
      this.updatePreviewVisibility();
    }
    this.ctx.app?.invalidate?.();
  }
  setSurfaceMaterial(material) {
    for (const mesh of this.surfaceMeshes) mesh.material = material;
  }
  refreshFonts() {
    this.stamp.text = null;
    this.setArchived(this.lastArchivedNotes);
  }
  setArchived(archivedNotes = []) {
    this.lastArchivedNotes = archivedNotes;
    const count = archivedNotes.length;
    this.lastCount = count;
    this.drawStamp(count);
    if (!count) {
      this.burnHooks?.update?.(null, 1);
      if (this.previewMaterial) {
        this.previewMaterial.alphaTest = 0;
      }
      this.updatePreviewVisibility();
      this.previewKey = null;
      this.previewTexture?.dispose();
      this.previewTexture = null;
      return;
    }
    const latest = [...archivedNotes].sort(
      (a, b) =>
        new Date(b.archivedAt || 0).getTime() -
        new Date(a.archivedAt || 0).getTime(),
    )[0];
    const aspect = cardAspect(latest);
    const maxW = this.zone.width * 0.78;
    const maxH = this.zone.height * 0.62;
    const width = Math.min(maxW, maxH * aspect);
    const height = width / aspect;
    this.preview.scale.set(width, height, 1);
    this.preview.position.set(0, -0.084, wellSeatOffsetZ(this.zone));
    this.updatePreviewVisibility();

    const terminalMode = this.ctx.surfaceInk?.terminalMode ?? null;
    const terminalPalette = this.ctx.surfaceInk?.terminalPalette ?? null;
    const coverImageUrl = resolveNoteCoverImageUrl(latest);
    const burnActive =
      this.burnHooks?.update?.(terminalMode ? null : latest, aspect) ?? 0;
    if (this.previewMaterial) {
      this.previewMaterial.alphaTest =
        burnActive || latest.cardStyle === "id_card" ? 0.08 : 0;
    }
    const key = JSON.stringify([
      latest.id,
      latest.title,
      latest.body,
      latest.cardStyle,
      latest.color,
      latest.capabilities,
      coverImageUrl,
      latest.burn ?? null,
      terminalMode,
    ]);
    if (key === this.previewKey) return;
    this.previewKey = key;
    this.previewTexture?.dispose();
    const texOpts = { terminalMode, terminalPalette };
    this.previewTexture = createNoteTexture(latest, null, texOpts);
    this.previewMaterial.map = this.previewTexture;
    this.previewMaterial.roughnessMap = terminalMode ? null : noteRoughnessMap(latest);
    this.previewMaterial.emissiveMap = terminalMode ? this.previewTexture : null;
    this.previewMaterial.emissive.set(terminalMode ? "#ffffff" : "#000000");
    this.previewMaterial.emissiveIntensity = terminalMode ? 0.55 : 1;
    this.previewMaterial.needsUpdate = true;
    const token = (this.imageToken = {});
    if (coverImageUrl && typeof Image !== "undefined") {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        if (this.disposed || token !== this.imageToken) return;
        this.previewTexture?.dispose();
        this.previewTexture = createNoteTexture(latest, image, texOpts);
        this.previewMaterial.map = this.previewTexture;
        this.previewMaterial.roughnessMap = terminalMode ? null : noteRoughnessMap(latest, true);
        this.previewMaterial.emissiveMap = terminalMode ? this.previewTexture : null;
        this.previewMaterial.needsUpdate = true;
        this.updatePreviewVisibility();
        this.ctx.app.invalidate();
      };
      image.src = coverImageUrl;
    }
  }
  setCount(count) {
    this.lastCount = count;
    this.drawStamp(count);
    this.updatePreviewVisibility();
  }
  highlight(active, point, hint = false) {
    this.cue.update({
      zone: this.zone,
      floorY: this.ctx.counter.get().floorY,
      active,
      entry: point,
      hint,
    });
  }
  contains(point) {
    return (
      Math.abs(point.x - this.zone.x) < this.zone.width / 2 &&
      Math.abs(point.z - this.zone.z) < this.zone.height / 2
    );
  }
  dispose() {
    this.disposed = true;
    this.clearPreviewRevealTimer();
    this.cue.dispose();
    this.stamp.dispose();
    this.previewTexture?.dispose();
    this.previewMaterial.dispose();
    this.object.traverse((o) => {
      if (o.isMesh) o.geometry?.dispose();
    });
    this.object.removeFromParent();
  }
}
