import {
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
} from "../engine/index.js";
import {
  getCounterLayout,
  createCounterShape,
  createIndentFloorGeometry,
  applyBoxUVs,
} from "../shared/counterGeometry.js";
import { loadPaintTextures, paintMaps, paintWearUniforms } from "./plaster.js";
import {
  loadLastSurfaceTheme,
  loadSurfaceTextureSet,
  resolveSurfaceTheme,
  resolveTrayInk,
} from "./surfacePresets.js";
import { createSurfaceMaterial } from "./surfaceMaterial.js";
import { ArchiveWell } from "./ArchiveWell.js";
import { CounterSlot } from "./CounterSlot.js";

function generateSurfaceImages(kind) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./surfaceTextureWorker.js", import.meta.url), { type: "module" });
    const settle = (callback, value) => {
      worker.terminate();
      callback(value);
    };
    worker.onmessage = ({ data }) => {
      try {
        const canvases = data.map((image) => {
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          canvas.getContext("2d").drawImage(image, 0, 0);
          return canvas;
        });
        settle(resolve, canvases);
      } catch (error) {
        settle(reject, error);
      } finally {
        for (const image of data) image.close();
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      settle(reject, new Error(event.message));
    };
    worker.onmessageerror = () => settle(reject, new Error("Surface textures could not be decoded"));
    worker.postMessage(kind);
  });
}

export class Counter {
  constructor(ctx) {
    this.ctx = ctx;
    this.object = new Group();
    this.slab = new Mesh();
    this.slab.castShadow = true;
    this.slab.receiveShadow = true;
    this.floor = new Mesh();
    this.floor.receiveShadow = true;
    this.object.add(this.slab, this.floor);
    this.theme = resolveSurfaceTheme(loadLastSurfaceTheme());
    this.themeVersion = 0;
    this.appliedThemeKey = null;
    this.frameTextures = null;
    this.trayTextures = null;
    this.lightingState = null;
    this.updateSurfaceInk();
    this.off = ctx.app.stores.size.subscribe(() => this.rebuild());
    this.rebuild();
    const initToken = this.themeVersion;
    this.ready = Promise.all([
      loadPaintTextures(ctx.controls.material.anisotropy),
      this.loadThemeTextures(this.theme, initToken),
    ]).then(() => {
      if (this.disposed || initToken !== this.themeVersion) return;
      this.rebuild(true);
      this.ctx.clock?.refreshInk?.();
      this.ctx.surfaceMenu?.refreshInk?.();
      this.ctx.eventClock?.refreshInk?.();
    });
  }

  updateSurfaceInk(lighting = this.lightingState) {
    this.ctx.surfaceInk = resolveTrayInk(
      {
        presetId: this.theme.presetId,
        framePreset: this.theme.frameId,
        trayPreset: this.theme.trayId,
      },
      lighting,
    );
  }

  setLightingState(lighting) {
    const prev = this.ctx.surfaceInk;
    this.lightingState = lighting ?? null;
    this.updateSurfaceInk(this.lightingState);
    const next = this.ctx.surfaceInk;
    if (
      prev &&
      prev.isDark === next.isDark &&
      prev.surfaceVariant === next.surfaceVariant &&
      prev.stampInk === next.stampInk &&
      prev.stampHoverInk === next.stampHoverInk &&
      prev.wellInk === next.wellInk &&
      prev.dangerInk === next.dangerInk &&
      prev.stampShadow === next.stampShadow
    ) {
      return;
    }
    this.ctx.clock?.refreshInk?.();
    this.ctx.surfaceMenu?.refreshInk?.();
    this.ctx.eventClock?.refreshInk?.();
    this.ctx.field?.refreshSurfaceTheme?.();
    this.ctx.rope?.refreshSurfaceTheme?.();
    this.well?.refreshFonts?.();
    this.well?.setArchived?.(this.archivedNotes ?? []);
  }

  preloadSurfaceTheme(resolved) {
    const aniso = this.ctx.controls.material.anisotropy;
    return Promise.all([
      loadSurfaceTextureSet(resolved.frame, aniso, generateSurfaceImages),
      loadSurfaceTextureSet(resolved.tray, aniso, generateSurfaceImages),
    ]);
  }

  async loadThemeTextures(resolved, token) {
    const [frameTex, trayTex] = await this.preloadSurfaceTheme(resolved);
    if (this.disposed || token !== this.themeVersion) return null;
    const previous = [...Object.values(this.frameTextures ?? {}), ...Object.values(this.trayTextures ?? {})];
    this.frameTextures = frameTex;
    this.trayTextures = trayTex;
    return previous;
  }

  async setSurfaceTheme(nextTheme) {
    const resolved = resolveSurfaceTheme(nextTheme);
    const nextKey = `${resolved.frameId}|${resolved.trayId}`;
    const desiredKey = this.requestedThemeKey ?? `${this.theme.frameId}|${this.theme.trayId}`;
    if (
      nextKey === this.appliedThemeKey &&
      nextKey === desiredKey &&
      this.slabSurface &&
      this.floorSurface
    ) {
      return;
    }
    this.requestedThemeKey = nextKey;
    const token = ++this.themeVersion;
    const previous = await this.loadThemeTextures(resolved, token);
    if (!previous || this.disposed || token !== this.themeVersion) return;
    this.theme = resolved;
    this.updateSurfaceInk();
    this.disposeSurfaces();
    this.rebuild(true, false);
    const active = new Set([...Object.values(this.frameTextures), ...Object.values(this.trayTextures), ...Object.values(paintMaps)]);
    for (const texture of new Set(previous)) {
      if (!active.has(texture)) texture.dispose();
    }
    this.ctx.clock?.refreshInk?.();
    this.ctx.surfaceMenu?.refreshInk?.();
    this.ctx.eventClock?.refreshInk?.();
    this.ctx.field?.refreshSurfaceTheme?.();
    this.ctx.rope?.refreshSurfaceTheme?.();
    this.well?.refreshFonts?.();
  }

  disposeSurfaces() {
    if (this.slabSurface) {
      const mat = this.slabSurface.material;
      this.slabSurface = null;
      if (this.slab.material === mat) this.slab.material = null;
      mat.dispose();
    }
    if (this.floorSurface) {
      const mat = this.floorSurface.material;
      this.floorSurface = null;
      if (this.floor.material === mat) this.floor.material = null;
      mat.dispose();
    }
    this.appliedThemeKey = null;
  }

  rebuild(force = false, rebuildGeometry = true) {
    const { app, controls, counter } = this.ctx;
    const ready = Boolean(this.frameTextures && this.trayTextures);
    const layoutKey = `${app.size.width}|${app.size.height}|${ready}|${this.theme.frameId}|${this.theme.trayId}`;
    if (!force && layoutKey === this.layoutKey) return;
    this.layoutKey = layoutKey;
    const layout = getCounterLayout(
      app.size.width,
      app.size.height,
      controls.camera,
      {
        ...controls.counter,
        bevelSize: controls.bevel.size,
        bevelThickness: controls.bevel.thickness,
        curveSegments: controls.bevel.curveSegments,
      },
    );
    this.layout = layout;
    const wellWidth = Math.min(layout.indentWidth * 0.19, 0.72),
      wellHeight = Math.min(layout.indentHeight * 0.22, 0.63);
    const zone = {
      x: layout.indentWidth / 2 - wellWidth / 2 - 0.09,
      z: layout.indentHeight / 2 - wellHeight / 2 - 0.09,
      width: wellWidth,
      height: wellHeight,
      radius: 0.045,
    };
    const floorY = -layout.indentDepth + 0.0016;
    const slot = {
      x: 0,
      z: -layout.indentHeight / 2 + 0.28,
      width: Math.min(0.84, layout.indentWidth * 0.4),
      height: 0.025,
      radius: 0.005,
    };
    if (rebuildGeometry) {
      counter.replace({ layout, zone, floorY, slot });
      this.slab.geometry?.dispose();
      this.floorGeometryWithWell?.dispose();
      this.floorGeometryNoWell?.dispose();
      const geometry = new ExtrudeGeometry(createCounterShape(layout), {
        depth: layout.thickness,
        bevelEnabled: true,
        bevelThickness:
          Math.max(layout.bevelThickness, layout.indentDepth) + 0.01,
        bevelSize: layout.bevelSize,
        bevelOffset: controls.bevel.offset,
        bevelSegments: controls.bevel.segments,
        curveSegments: layout.curveSegments,
      });
      geometry.rotateX(-Math.PI / 2);
      applyBoxUVs(geometry);
      this.slab.geometry = geometry;
      this.floorGeometryWithWell = createIndentFloorGeometry(layout, zone, slot);
      this.floorGeometryNoWell = createIndentFloorGeometry(layout, null, slot);
      this.floor.geometry = this.wellHidden
        ? this.floorGeometryNoWell
        : this.floorGeometryWithWell;
      this.floor.position.y = floorY;
    }
    if (!ready) {
      const framePlaceholder =
        this.theme.frame.selectBg ?? this.theme.frame.color ?? "#281910";
      const trayPlaceholder =
        this.theme.tray.selectBg ?? this.theme.tray.color ?? "#152b1f";
      this.slab.material ??= new MeshBasicMaterial({ color: framePlaceholder });
      this.floor.material ??= new MeshBasicMaterial({ color: trayPlaceholder });
      return;
    }
    const extent = Math.min(layout.counterWidth, layout.counterHeight);
    const worn = {
      ...controls.wear,
      lip: {
        width: layout.indentWidth,
        height: layout.indentHeight,
        radius: layout.indentRadius,
        lipInset: controls.bevel.offset,
        wallInset: controls.bevel.offset + layout.bevelSize,
      },
    };
    const rim = {
      kind: "rim",
      width: layout.indentWidth,
      height: layout.indentHeight,
      radius: layout.indentRadius,
      fade: 0.05,
      blur: 1.1,
      opacity: this.theme.frame.cavityOpacity ?? 0.64,
      color: this.theme.frame.cavityColor ?? "#1a1814",
    };
    const cavity = {
      ...rim,
      kind: undefined,
      opacity: this.theme.tray.cavityOpacity ?? 0.35,
      fade: 0.08,
      color: this.theme.tray.cavityColor ?? "#1a1814",
    };

    if (!this.slabSurface || !this.floorSurface) {
      if (this.slab.material && !this.slabSurface) this.slab.material.dispose();
      if (this.floor.material && !this.floorSurface) this.floor.material.dispose();
      this.slabSurface = createSurfaceMaterial(
        this.theme.frame,
        this.frameTextures,
        extent,
        rim,
        { bump: this.theme.frame.kind !== "plaster", wear: worn },
      );
      this.floorSurface = createSurfaceMaterial(
        this.theme.tray,
        this.trayTextures,
        extent,
        cavity,
        { wear: worn },
      );
      this.slab.material = this.slabSurface.material;
      this.floor.material = this.floorSurface.material;
      this.appliedThemeKey = `${this.theme.frameId}|${this.theme.trayId}`;
    } else {
      this.slabSurface.update(this.theme.frame, extent, rim, {
        bump: this.theme.frame.kind !== "plaster",
        wear: worn,
      });
      this.floorSurface.update(this.theme.tray, extent, cavity, {
        wear: worn,
      });
      this.appliedThemeKey = `${this.theme.frameId}|${this.theme.trayId}`;
    }
    paintWearUniforms.amount.value =
      this.theme.tray.wearMode === "plaster" ? controls.wear.text : 0.16;
    paintWearUniforms.dirt.value =
      this.theme.tray.wearMode === "plaster" ? controls.wear.stains * 2 : 0.06;
    if (!rebuildGeometry && this.well && this.slotModule) {
      this.well.setSurfaceMaterial(this.floorSurface.material);
      this.well.setArchived(this.archivedNotes ?? []);
      this.slotModule.setSurfaceMaterial(this.floorSurface.material, this.ctx.surfaceInk?.slotBaseColor);
      return;
    }
    const prevArchiveMode = Boolean(
      this.well?.archiveMode ?? this.ctx.scene?.field?.archiveMode,
    );
    const prevPreviewSuppressed = Boolean(this.well?.previewSuppressed);
    this.well?.dispose();
    this.well = new ArchiveWell(this.ctx, this.floorSurface.material);
    this.well.archiveMode = prevArchiveMode;
    this.well.setArchived(this.archivedNotes ?? []);
    if (!prevArchiveMode && prevPreviewSuppressed) {
      this.well.suppressPreviewFor(250);
    }
    const hideWellNow = Boolean(
      this.ctx.scene?.shouldHideWell?.() ?? this.ctx.scene?.terminalOsMode,
    );
    this.setWellHidden(hideWellNow);
    this.object.add(this.well.object);
    this.slotModule?.dispose();
    this.slotModule = new CounterSlot(
      slot,
      floorY,
      this.floorSurface.material,
      this.ctx.surfaceInk?.slotBaseColor,
    );
    if (this.ctx.scene?.terminalOsMode) this.slotModule.object.visible = false;
    this.object.add(this.slotModule.object);
  }

  setWellHidden(hidden) {
    const next = Boolean(hidden);
    this.wellHidden = next;
    if (this.well?.object) {
      this.well.object.visible = !next;
    }
    const targetGeo = next
      ? this.floorGeometryNoWell
      : this.floorGeometryWithWell;
    if (targetGeo && this.floor.geometry !== targetGeo) {
      this.floor.geometry = targetGeo;
    }
  }

  dispose() {
    this.disposed = true;
    this.off();
    this.well?.dispose();
    this.slotModule?.dispose();
    this.slab.geometry?.dispose();
    this.floorGeometryWithWell?.dispose();
    this.floorGeometryNoWell?.dispose();
    this.disposeSurfaces();
    this.slab.material?.dispose?.();
    this.floor.material?.dispose?.();
    this.object.removeFromParent();
  }
}
