import {
  CanvasTexture,
  Color,
  DataTexture,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector2,
  uniform,
} from "../engine/index.js";
import { PROJECTION_WIPE } from "../features/projection/projectionWipe.js";
import { gsap, whenMotion } from "../shared/motion.js";
import { playSound } from "../features/audio/audioEngine.js";

const FLOOR_ROT_X = -Math.PI / 2;
const UNIT_PLANE = new PlaneGeometry(1, 1);
const FLOOR_INSET = 0.035;
const FLOOR_Y_OFFSET = 0.0028;

let placeholderTexture = null;
function getPlaceholderTexture() {
  if (!placeholderTexture) {
    const tex = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    tex.colorSpace = SRGBColorSpace;
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    placeholderTexture = tex;
  }
  return placeholderTexture;
}

const MAP_PROJ_WGSL = `
struct MapProjSample { color: vec3f, alpha: f32, emissive: vec3f };

fn mapRoundedBox(point: vec2f, halfSize: vec2f, radius: f32) -> f32 {
  let q = abs(point) - halfSize + vec2f(radius);
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - radius;
}

fn sampleMapProjection(coord: vec2f, shadow: f32) -> MapProjSample {
  let size = material.uSize;
  let fade = clamp(material.uFade, 0.0, 1.0);
  let along = (1.0 - coord.x + coord.y) * 0.5;
  let wipeT = fade * (1.0 + material.uWipeSoft + material.uWipeOvershoot);
  let wipeMask = smoothstep(along, along + material.uWipeSoft, wipeT);
  let wipeDist = abs(along - (wipeT - material.uWipeSoft * 0.45));
  let sweepActive = smoothstep(0.015, 0.14, fade) * smoothstep(1.0, 0.72, fade);
  let glow = (smoothstep(material.uGlowWidth, 0.0, wipeDist) * 0.62
    + smoothstep(material.uGlowWidth * 0.36, 0.0, wipeDist)) * sweepActive;

  let media = textureSample(mapSlide, mapSlide_sampler, coord);
  let centered = (coord - vec2f(0.5)) * 2.0;
  let radial = clamp(length(centered * vec2f(0.92, 0.96)), 0.0, 1.35);
  let vignette = 1.0 - smoothstep(0.52, 1.35, radial) * material.uVignette;

  let washMix = mix(material.uWash * 0.35, material.uWash, smoothstep(0.45, 1.15, radial));
  let washed = mix(media.rgb, material.uWashColor, vec3f(washMix)) * material.uBrightness * vignette;
  let castShadow = mix(1.0, shadow, material.uShadowStrength);

  let point = (coord - vec2f(0.5)) * size;
  let radius = min(material.uRadius, min(size.x, size.y) * 0.495);
  let sdf = mapRoundedBox(point, size * 0.5, radius);
  let edgeFeather = max(min(size.x, size.y) * material.uFeather, 0.0025);
  let rounded = smoothstep(edgeFeather, -edgeFeather, sdf);

  let rimBand = smoothstep(edgeFeather * 5.0, 0.0, abs(sdf)) * smoothstep(0.15, 0.85, fade);
  let rimGlow = material.uGlowColor * (rimBand * material.uRimGlow * (1.0 - material.uPeek * 0.85));

  var result: MapProjSample;
  result.color = (washed + material.uGlowColor * (glow * material.uGlow) + rimGlow) * castShadow;
  result.emissive = (material.uGlowColor * (glow * material.uGlowBloom) + rimGlow * 0.65) * castShadow;
  let peekFactor = 1.0 - clamp(material.uPeek, 0.0, 1.0) * 0.88;
  result.alpha = rounded * wipeMask * clamp(material.uOpacity, 0.0, 1.0) * peekFactor * media.a;
  return result;
}
`;

const MAP_PROJ_COLOR = `
  let projShadow = select(1.0, keyShadow(positionWorld, normalWorld), frame.shadowEnabled > 0.5);
  let mapProj = sampleMapProjection(uv, projShadow);
  diffuseColor = vec4f(mapProj.color, 1.0);
`;

function createMapProjectionMaterial(initialTexture) {
  const material = new MeshBasicMaterial();
  material.transparent = true;
  material.depthTest = true;
  material.depthWrite = false;
  material.toneMapped = false;

  const uniforms = {
    uFade: uniform(0),
    uOpacity: uniform(0.95),
    uPeek: uniform(0),
    uBrightness: uniform(1.04),
    uWash: uniform(0.032),
    uWashColor: uniform(new Color("#f4e8d2")),
    uSize: uniform(new Vector2(2, 1.2)),
    uRadius: uniform(0.08),
    uFeather: uniform(0.0075),
    uWipeSoft: uniform(0.15),
    uWipeOvershoot: uniform(PROJECTION_WIPE.overshoot),
    uGlowWidth: uniform(0.115),
    uGlow: uniform(0.24),
    uGlowBloom: uniform(0.32),
    uGlowColor: uniform(new Color("#fff3d8")),
    uShadowStrength: uniform(0.68),
    uVignette: uniform(0.14),
    uRimGlow: uniform(0.085),
  };

  material.projUniforms = uniforms;
  material.hooks = {
    key: "tabletop-map-projection",
    uniforms,
    textures: { mapSlide: initialTexture },
    functions: MAP_PROJ_WGSL,
    color: MAP_PROJ_COLOR,
    opacityNode: "mapProj.alpha",
    surface: "  emissive = mapProj.emissive;\n",
  };
  Object.defineProperty(material, "mapSlide", {
    get: () => material.hooks.textures.mapSlide,
    set: (next) => {
      material.hooks.textures.mapSlide = next;
    },
  });
  return material;
}

export class MapProjection3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.app = ctx.app;
    this.object = new Group();
    this.object.visible = false;

    this.material = createMapProjectionMaterial(getPlaceholderTexture());
    this.mesh = new Mesh(UNIT_PLANE, this.material);
    this.mesh.rotation.x = FLOOR_ROT_X;
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData.projectMediaCoverage = 0;
    this.mesh.userData.projectMediaClean = 0;
    this.mesh.userData.projectMediaGoboRelease = 0.72;
    this.object.add(this.mesh);

    this.active = false;
    this.mode = "focus";
    this.sourceCanvas = null;
    this.canvasTexture = null;
    this.fadeTween = null;
    this.opacityTween = null;
    this.peekTween = null;
    this.disposed = false;

    this.cleanups = [
      ctx.counter.subscribe(() => this.layout()),
      ctx.app.stores.size.subscribe(() => this.layout()),
      ctx.app.onFrame(() => this.frame(), -0.45),
    ];
    this.layout();
  }

  layout() {
    const { layout, floorY } = this.ctx.counter.get();
    if (!layout) return;
    const innerW = Math.max(0.2, layout.indentWidth - FLOOR_INSET * 2);
    const innerH = Math.max(0.2, layout.indentHeight - FLOOR_INSET * 2);
    const radius = Math.max(0.02, layout.indentRadius ?? 0.08);
    this.mesh.position.set(0, floorY + FLOOR_Y_OFFSET, 0);
    this.mesh.scale.set(innerW, innerH, 1);
    this.material.projUniforms.uSize.value.set(innerW, innerH);
    this.material.projUniforms.uRadius.value = radius;
    this.app.invalidate();
  }

  setSourceCanvas(canvas) {
    if (this.disposed) return;
    if (this.sourceCanvas === canvas) {
      this.markDirty();
      return;
    }
    this.sourceCanvas = canvas || null;
    if (this.canvasTexture) {
      this.material.mapSlide = getPlaceholderTexture();
      this.canvasTexture.dispose();
      this.canvasTexture = null;
    }
    if (canvas) {
      const tex = new CanvasTexture(canvas);
      tex.name = "tactical-map-projection";
      tex.colorSpace = SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.flipY = true;
      tex.needsUpdate = true;
      this.canvasTexture = tex;
      if (canvas.width > 0 && canvas.height > 0) {
        this.material.mapSlide = tex;
      }
    }
    this.app.invalidate();
  }

  markDirty() {
    if (this.disposed || !this.canvasTexture || !this.sourceCanvas) return;
    if (this.sourceCanvas.width <= 0 || this.sourceCanvas.height <= 0) return;
    if (this.material.mapSlide !== this.canvasTexture) {
      this.material.mapSlide = this.canvasTexture;
    }
    this.canvasTexture.needsUpdate = true;
    if (this.object.visible) {
      this.app.invalidate();
    }
  }

  setState({ active = false, mode = "focus", opacity = 0.95, peek = false, immediate = false } = {}) {
    if (this.disposed) return;
    const nextActive = Boolean(active);
    const wasActive = this.active;
    this.active = nextActive;
    this.mode = mode === "overlay" ? "overlay" : "focus";

    const uniforms = this.material.projUniforms;
    const clampedOpacity = Math.max(0.2, Math.min(1, Number(opacity) || 0.95));
    const targetPeek = peek ? 1 : 0;

    uniforms.uShadowStrength.value = this.mode === "overlay" ? 0.78 : 0.65;
    uniforms.uWash.value = this.mode === "overlay" ? 0.045 : 0.028;

    this.opacityTween?.kill?.();
    if (immediate) {
      uniforms.uOpacity.value = clampedOpacity;
    } else {
      this.opacityTween = gsap.to(uniforms.uOpacity, {
        value: clampedOpacity,
        duration: whenMotion(0.24),
        ease: "power2.out",
        onUpdate: () => this.app.invalidate(),
      });
    }

    this.peekTween?.kill?.();
    if (immediate) {
      uniforms.uPeek.value = targetPeek;
    } else {
      this.peekTween = gsap.to(uniforms.uPeek, {
        value: targetPeek,
        duration: whenMotion(0.18),
        ease: "power2.out",
        onUpdate: () => this.app.invalidate(),
      });
    }

    if (nextActive && !wasActive) {
      this.layout();
      this.object.visible = true;
      this.markDirty();
      this.fadeTween?.kill?.();
      if (!immediate) {
        playSound("camera.shutter", { volume: 0.24 });
        playSound("scene.transition", { volume: 0.18 });
      }
      if (immediate) {
        uniforms.uFade.value = 1;
      } else {
        uniforms.uFade.value = Math.max(0, uniforms.uFade.value);
        this.fadeTween = gsap.to(uniforms.uFade, {
          value: 1,
          duration: whenMotion(PROJECTION_WIPE.duration * 0.85),
          ease: PROJECTION_WIPE.easeIn,
          onUpdate: () => this.app.invalidate(),
          onComplete: () => {
            this.fadeTween = null;
          },
        });
      }
    } else if (!nextActive && wasActive) {
      this.fadeTween?.kill?.();
      if (!immediate) {
        playSound("ui.close", { volume: 0.22 });
      }
      if (immediate) {
        uniforms.uFade.value = 0;
        this.object.visible = false;
      } else {
        this.fadeTween = gsap.to(uniforms.uFade, {
          value: 0,
          duration: whenMotion(PROJECTION_WIPE.outDuration * 0.9),
          ease: PROJECTION_WIPE.easeOut,
          onUpdate: () => this.app.invalidate(),
          onComplete: () => {
            this.fadeTween = null;
            if (!this.active) {
              this.object.visible = false;
              this.app.invalidate();
            }
          },
        });
      }
    } else if (!nextActive && !this.fadeTween) {
      uniforms.uFade.value = 0;
      this.object.visible = false;
    }
    this.app.invalidate();
  }

  frame() {
    const well = this.ctx.counterObject?.well;
    const floorY = this.ctx.counter.get()?.floorY;
    if (!this.object.visible) {
      this.mesh.userData.projectMediaCoverage = 0;
      this.mesh.userData.projectMediaClean = 0;
      if (well?.object && typeof floorY === "number") {
        well.object.position.y = floorY;
      }
      return;
    }
    const fade = this.material.projUniforms.uFade.value;
    const peek = this.material.projUniforms.uPeek.value;
    const settled = Math.max(0, Math.min(1, (fade - 0.62) / 0.38));
    this.mesh.userData.projectMediaCoverage = fade > 0.01 ? 1 : 0;
    this.mesh.userData.projectMediaClean = settled * 0.74 * (1 - peek * 0.85);
    this.mesh.userData.projectMediaGoboRelease = 0.74 * (1 - peek * 0.5);
    if (well?.object && typeof floorY === "number") {
      const recess = Math.min(1, fade * 1.4) * (1 - peek * 0.85);
      well.object.position.y = floorY - 0.0115 * recess;
    }
  }

  isVisible() {
    return Boolean(this.object.visible && this.material.projUniforms.uFade.value > 0.005);
  }

  isAnimating() {
    return Boolean(
      this.fadeTween?.isActive?.() ||
        this.opacityTween?.isActive?.() ||
        this.peekTween?.isActive?.(),
    );
  }

  dispose() {
    this.disposed = true;
    this.fadeTween?.kill?.();
    this.opacityTween?.kill?.();
    this.peekTween?.kill?.();
    const well = this.ctx.counterObject?.well;
    const floorY = this.ctx.counter.get()?.floorY;
    if (well?.object && typeof floorY === "number") {
      well.object.position.y = floorY;
    }
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    if (this.canvasTexture) {
      this.canvasTexture.dispose();
      this.canvasTexture = null;
    }
    this.material.dispose();
    this.object.removeFromParent();
  }
}
