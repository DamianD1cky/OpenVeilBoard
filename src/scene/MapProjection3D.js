import {
  CanvasTexture,
  Color,
  DataTexture,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  Vector4,
  uniform,
} from "../engine/index.js";
import { gsap, prefersReducedMotion, whenMotion } from "../shared/motion.js";
import { playSound } from "../features/audio/audioEngine.js";

const FLOOR_ROT_X = -Math.PI / 2;
const UNIT_PLANE = new PlaneGeometry(1, 1);
const FLOOR_INSET = 0.035;
const FLOOR_Y_OFFSET = 0.0028;

export function projectWorldPointToMapUv(worldX, worldZ, width, height) {
  if (
    !Number.isFinite(worldX) ||
    !Number.isFinite(worldZ) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  const u = worldX / width + 0.5;
  const v = worldZ / height + 0.5;
  const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
  return { u, v, inside };
}

export function resolveMapProjectionSceneRules({
  terminalOsMode = false,
  routeActive = false,
  uiActive = true,
  uiInspect = false,
  mapProjectionState = { active: false, mode: "focus", peek: false },
  projectionShouldBeVisible = false,
} = {}) {
  const active = Boolean(mapProjectionState?.active);
  const mode = mapProjectionState?.mode === "overlay" ? "overlay" : "focus";
  const peek = Boolean(mapProjectionState?.peek);
  const hideWell = Boolean(
    terminalOsMode || (active && mode !== "overlay" && !peek),
  );
  const baseFieldEnabled = Boolean(uiActive && !uiInspect && !terminalOsMode);
  const overlayOnlyCards = Boolean(active && mode === "overlay");
  const fieldEnabled = active
    ? Boolean(baseFieldEnabled && overlayOnlyCards)
    : baseFieldEnabled;
  const projectionVisible = Boolean(
    !terminalOsMode && projectionShouldBeVisible,
  );
  const sweepField = Boolean(routeActive || (active && mode !== "overlay"));
  return {
    hideWell,
    fieldEnabled,
    overlayOnlyCards,
    projectionVisible,
    sweepField,
  };
}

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

let flatNormalTexture = null;
function getFlatNormalTexture() {
  if (!flatNormalTexture) {
    const tex = new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    flatNormalTexture = tex;
  }
  return flatNormalTexture;
}

const MAP_PROJ_WGSL = `
struct MapProjSample { color: vec3f, alpha: f32, emissive: vec3f };

fn mapRoundedBox(point: vec2f, halfSize: vec2f, radius: f32) -> f32 {
  let q = abs(point) - halfSize + vec2f(radius);
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - radius;
}

fn spectrumPrism(phase: f32) -> vec3f {
  return vec3f(0.5) + vec3f(0.5) * cos(phase + vec3f(0.0, 2.094395, 4.18879));
}

fn sampleMapSoft(coord: vec2f, blurStep: f32) -> vec4f {
  let c0 = textureSample(mapSlide, mapSlide_sampler, coord);
  if (blurStep <= 0.0001) {
    return c0;
  }
  let ox = vec2f(blurStep, 0.0);
  let oy = vec2f(0.0, blurStep);
  let c1 = textureSample(mapSlide, mapSlide_sampler, clamp(coord + ox, vec2f(0.001), vec2f(0.999)));
  let c2 = textureSample(mapSlide, mapSlide_sampler, clamp(coord - ox, vec2f(0.001), vec2f(0.999)));
  let c3 = textureSample(mapSlide, mapSlide_sampler, clamp(coord + oy, vec2f(0.001), vec2f(0.999)));
  let c4 = textureSample(mapSlide, mapSlide_sampler, clamp(coord - oy, vec2f(0.001), vec2f(0.999)));
  return c0 * 0.36 + (c1 + c2 + c3 + c4) * 0.16;
}

fn sampleMapProjection(coord: vec2f, worldPos: vec3f, shadow: f32) -> MapProjSample {
  let size = material.uSize;
  let fade = clamp(material.uFade, 0.0, 1.0);
  let focus = clamp(material.uFocus, 0.0, 1.0);
  let centered = (coord - vec2f(0.5)) * 2.0;
  let radial = clamp(length(centered * vec2f(0.92, 0.98)), 0.0, 1.42);
  let edgeWeight = smoothstep(0.28, 1.18, radial);

  // Restrained static Fresnel optical ripple + subtle lens field modulation (no 60fps idle jitter)
  let ripplePhase = radial * 26.0 + sin(coord.x * 8.0 + coord.y * 5.5) * 0.9;
  let rippleWave = sin(ripplePhase) * 0.65 + sin(coord.y * 18.0 + sin(coord.x * 5.5) * 0.7) * 0.35;
  let defocus = 1.0 - focus;

  // Centered radial lens chromatic aberration (R outward, B inward); 5-tap blur ONLY while defocusing
  let caStrength = 0.0012 + 0.0046 * radial * radial + defocus * 0.004;
  let caOffset = (coord - vec2f(0.5)) * caStrength + vec2f(0.0, 0.00035 * edgeWeight);
  let blurStep = select(0.0, defocus * 0.0026, defocus > 0.005);

  let uvR = clamp(coord + caOffset, vec2f(0.001), vec2f(0.999));
  let uvG = coord;
  let uvB = clamp(coord - caOffset, vec2f(0.001), vec2f(0.999));
  let sampleR = sampleMapSoft(uvR, blurStep);
  let sampleG = sampleMapSoft(uvG, blurStep);
  let sampleB = sampleMapSoft(uvB, blurStep);
  let mediaRgb = vec3f(sampleR.r, sampleG.g, sampleB.b);
  let mediaAlpha = sampleG.a;
  let luma = dot(mediaRgb, vec3f(0.2126, 0.7152, 0.0722));
  let chromaEdge = clamp(length(vec2f(sampleR.r - sampleG.g, sampleB.b - sampleG.g)) * 2.4, 0.0, 1.0);

  // Fine woven-fabric optical Moire interference (restrained, crisp map legibility)
  let fieldCurve = radial * radial * 10.0;
  let moireBeatA = coord.x * 18.0 - coord.y * 26.0 + fieldCurve;
  let moireBeatB = coord.x * 24.0 + coord.y * 16.0 - fieldCurve * 0.8;
  let moireArc = sin(moireBeatA) * 0.55 + sin(moireBeatB) * 0.45;
  let gridFine = sin(coord.x * 240.0 + coord.y * 16.0) * sin(coord.x * 230.0 - coord.y * 20.0 + fieldCurve);
  let lightPresence = smoothstep(0.05, 0.76, luma);
  let moireMask = (0.35 + 0.65 * edgeWeight) * (0.18 + 0.82 * lightPresence);
  let moireFactor = 1.0 + (moireArc * 0.026 + gridFine * 0.024) * moireMask;

  // Subtle light-coupled thin-film prism dispersion on high-contrast edges & outer lens field
  let newtonPhase = radial * radial * 14.0 + coord.x * 7.0 - coord.y * 6.0;
  let rainbowFilm = spectrumPrism(newtonPhase) - vec3f(0.5);
  let rainbowWeight = (0.016 + 0.038 * edgeWeight * edgeWeight + chromaEdge * 0.14 + defocus * 0.14)
    * (0.10 + 0.90 * lightPresence);

  // Physical tabletop micro-relief coupling from actual tray normal map
  let surfUv = worldPos.xz * material.uSurfaceRepeat;
  let rawNorm = textureSample(surfaceNorm, surfaceNorm_sampler, surfUv).xyz * 2.0 - vec3f(1.0);
  let surfNormal = normalize(vec3f(rawNorm.x * 1.35, 1.0, rawNorm.y * 1.35));
  let beamDir = normalize(vec3f(0.0, 0.96, 0.26));
  let reliefDot = dot(surfNormal, beamDir);
  let surfaceRelief = clamp(0.84 + (reliefDot - 0.82) * 1.45, 0.78, 1.18);
  let microWeave = 1.0 + (sin(worldPos.x * 195.0) * sin(worldPos.z * 195.0)) * 0.016;

  // Direct full-frame overhead lamp projection (no corner wipe, no expanding iris, no scaling)
  let lampPower = smoothstep(0.0, 1.0, fade);
  let warmupTint = mix(vec3f(1.06, 0.96, 0.84), vec3f(1.0), smoothstep(0.0, 0.65, fade));

  // Lamp hotspot, soft optical corner falloff & subtle optical field ripple
  let hotspot = 1.0 + (1.0 - smoothstep(0.0, 0.9, radial)) * 0.075;
  let vignette = 1.0 - smoothstep(0.48, 1.38, radial) * material.uVignette;
  let rippleMod = 1.0 + rippleWave * (0.018 + 0.02 * edgeWeight) * lightPresence;
  let strayLift = material.uWashColor * (0.02 * (1.0 - luma) + 0.016 * edgeWeight);

  let washMix = mix(material.uWash * 0.4, material.uWash * 1.35, edgeWeight);
  var projected = mix(mediaRgb, material.uWashColor, vec3f(washMix));
  projected = projected * warmupTint * material.uBrightness * hotspot * vignette * rippleMod * moireFactor * surfaceRelief * microWeave;
  projected = projected + strayLift + rainbowFilm * rainbowWeight;

  let castShadow = mix(1.0, shadow, material.uShadowStrength);

  let point = (coord - vec2f(0.5)) * size;
  let radius = min(material.uRadius, min(size.x, size.y) * 0.495);
  let sdf = mapRoundedBox(point, size * 0.5, radius);
  let edgeFeather = max(min(size.x, size.y) * material.uFeather, 0.0045);
  let rounded = smoothstep(edgeFeather, -edgeFeather, sdf);

  // In overlay mode where the physical archive well stays visible, softly drop light across the recessed hollow
  let wellRect = material.uWellRect;
  let wellHalf = max(wellRect.zw * 0.5, vec2f(0.001));
  let wellSdf = mapRoundedBox(worldPos.xz - wellRect.xy, wellHalf, min(material.uWellRadius, min(wellHalf.x, wellHalf.y)));
  let wellInside = smoothstep(0.025, -0.018, wellSdf);
  let wellAtten = 1.0 - wellInside * clamp(material.uWellMask, 0.0, 1.0) * 0.82;

  // Quiet darkroom aperture edge falloff (replaces bright rainbow border)
  let rimBand = smoothstep(edgeFeather * 4.0, 0.0, abs(sdf)) * lampPower;
  let rimGlow = material.uGlowColor * (rimBand * material.uRimGlow * (1.0 - material.uPeek * 0.85));

  var result: MapProjSample;
  result.color = (projected + rimGlow) * castShadow;
  let brightEmissive = max(projected - vec3f(0.88), vec3f(0.0)) * 0.10 * lampPower;
  result.emissive = (rimGlow * 0.32 + brightEmissive) * castShadow;

  // Optical light-throw alpha: dark pixels breathe slightly with desk texture, bright light projects strongly
  let peekFactor = 1.0 - clamp(material.uPeek, 0.0, 1.0) * 0.88;
  let lumThrow = mix(0.78, 1.0, smoothstep(0.05, 0.72, luma));
  result.alpha = rounded * wellAtten * lampPower * clamp(material.uOpacity, 0.0, 1.0) * lumThrow * peekFactor * mediaAlpha;
  return result;
}
`;

const MAP_PROJ_COLOR = `
  let projShadow = select(1.0, keyShadow(positionWorld, normalWorld), frame.shadowEnabled > 0.5);
  let mapProj = sampleMapProjection(uv, positionWorld, projShadow);
  diffuseColor = vec4f(mapProj.color, 1.0);
`;

function createMapProjectionMaterial(initialTexture, initialNormal) {
  const material = new MeshBasicMaterial();
  material.transparent = true;
  material.depthTest = true;
  material.depthWrite = false;
  material.toneMapped = false;

  const uniforms = {
    uFade: uniform(0),
    uFocus: uniform(1),
    uTime: uniform(0),
    uOpacity: uniform(0.88),
    uPeek: uniform(0),
    uBrightness: uniform(1.06),
    uWash: uniform(0.042),
    uWashColor: uniform(new Color("#f4e8d2")),
    uSize: uniform(new Vector2(2, 1.2)),
    uRadius: uniform(0.08),
    uFeather: uniform(0.014),
    uGlowColor: uniform(new Color("#fff3d8")),
    uShadowStrength: uniform(0.72),
    uVignette: uniform(0.22),
    uRimGlow: uniform(0.055),
    uSurfaceRepeat: uniform(1.6),
    uWellRect: uniform(new Vector4(0, 0, 0.002, 0.002)),
    uWellRadius: uniform(0.04),
    uWellMask: uniform(0),
  };

  material.projUniforms = uniforms;
  material.hooks = {
    key: "tabletop-map-projection",
    uniforms,
    textures: {
      mapSlide: initialTexture,
      surfaceNorm: initialNormal,
    },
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
  Object.defineProperty(material, "surfaceNorm", {
    get: () => material.hooks.textures.surfaceNorm,
    set: (next) => {
      material.hooks.textures.surfaceNorm = next;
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
    this.elapsedTime = 0;
    this.planeBounds = { floorY: FLOOR_Y_OFFSET, width: 2, height: 1.2 };

    this.material = createMapProjectionMaterial(
      getPlaceholderTexture(),
      getFlatNormalTexture(),
    );
    this.mesh = new Mesh(UNIT_PLANE, this.material);
    this.mesh.rotation.x = FLOOR_ROT_X;
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData.projectMediaCoverage = 0;
    this.mesh.userData.projectMediaClean = 0;
    this.mesh.userData.projectMediaGoboRelease = 0.56;
    this.object.add(this.mesh);

    this.active = false;
    this.mode = "focus";
    this.sourceCanvas = null;
    this.canvasTexture = null;
    this.fadeTween = null;
    this.focusTween = null;
    this.opacityTween = null;
    this.peekTween = null;
    this.disposed = false;

    this.cleanups = [
      ctx.counter.subscribe(() => {
        this.layout();
        this.refreshSurfaceTexture();
      }),
      ctx.app.stores.size.subscribe(() => this.layout()),
      ctx.app.onFrame((_, dt) => this.frame(dt), -0.45),
    ];
    this.layout();
    this.refreshSurfaceTexture();
  }

  isReducedMotion() {
    return Boolean(this.ctx.scene?.motionPreference?.matches ?? prefersReducedMotion());
  }

  getPlaneBounds() {
    return this.planeBounds;
  }

  shouldBeVisible() {
    return Boolean(this.active || this.isAnimating() || this.material.projUniforms.uFade.value > 0.005);
  }

  refreshSurfaceTexture() {
    if (this.disposed) return;
    const trayNormal = this.ctx.counterObject?.trayTextures?.normalMap ?? null;
    if (trayNormal) {
      this.material.surfaceNorm = trayNormal;
      const rep = Number(trayNormal.repeat?.x);
      this.material.projUniforms.uSurfaceRepeat.value =
        Number.isFinite(rep) && rep > 0.05 ? rep : 1.6;
    } else {
      this.material.surfaceNorm = getFlatNormalTexture();
      this.material.projUniforms.uSurfaceRepeat.value = 1.6;
    }
    if (this.object.visible) {
      this.app.invalidate();
    }
  }

  layout() {
    const { layout, zone, floorY } = this.ctx.counter.get();
    if (!layout) return;
    const innerW = Math.max(0.2, layout.indentWidth - FLOOR_INSET * 2);
    const innerH = Math.max(0.2, layout.indentHeight - FLOOR_INSET * 2);
    const radius = Math.max(0.02, layout.indentRadius ?? 0.08);
    const planeY = floorY + FLOOR_Y_OFFSET;
    this.planeBounds = { floorY: planeY, width: innerW, height: innerH };
    this.mesh.position.set(0, planeY, 0);
    this.mesh.scale.set(innerW, innerH, 1);
    this.material.projUniforms.uSize.value.set(innerW, innerH);
    this.material.projUniforms.uRadius.value = radius;
    if (zone) {
      this.material.projUniforms.uWellRect.value.set(
        zone.x ?? 0,
        zone.z ?? 0,
        Math.max(0.01, zone.width ?? 0.01),
        Math.max(0.01, zone.height ?? 0.01),
      );
      this.material.projUniforms.uWellRadius.value = Math.max(0.01, zone.radius ?? 0.04);
    }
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
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      const tex = new CanvasTexture(canvas);
      tex.name = "tactical-map-projection";
      tex.colorSpace = SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.flipY = true;
      tex.needsUpdate = true;
      this.canvasTexture = tex;
      this.material.mapSlide = tex;
    }
    this.app.invalidate();
  }

  markDirty() {
    if (this.disposed || !this.sourceCanvas) return;
    if (this.sourceCanvas.width <= 0 || this.sourceCanvas.height <= 0) return;
    if (!this.canvasTexture) {
      const tex = new CanvasTexture(this.sourceCanvas);
      tex.name = "tactical-map-projection";
      tex.colorSpace = SRGBColorSpace;
      tex.generateMipmaps = false;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.flipY = true;
      this.canvasTexture = tex;
    }
    if (this.material.mapSlide !== this.canvasTexture) {
      this.material.mapSlide = this.canvasTexture;
    }
    this.canvasTexture.needsUpdate = true;
    if (this.object.visible) {
      this.app.invalidate();
    }
  }

  setState({ active = false, mode = "focus", opacity = 0.88, peek = false, immediate = false } = {}) {
    if (this.disposed) return;
    const nextActive = Boolean(active);
    const wasActive = this.active;
    this.active = nextActive;
    this.mode = mode === "overlay" ? "overlay" : "focus";
    const instant = Boolean(immediate || this.isReducedMotion());

    const uniforms = this.material.projUniforms;
    const clampedOpacity = Math.max(0.2, Math.min(1, Number(opacity) || 0.88));
    const targetPeek = peek ? 1 : 0;

    uniforms.uShadowStrength.value = this.mode === "overlay" ? 0.80 : 0.68;
    uniforms.uWash.value = this.mode === "overlay" ? 0.055 : 0.038;
    uniforms.uWellMask.value = this.mode === "overlay" ? 1 : 0;

    this.opacityTween?.kill?.();
    if (instant) {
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
    if (instant) {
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
      this.refreshSurfaceTexture();
      this.object.visible = true;
      this.markDirty();
      this.fadeTween?.kill?.();
      this.focusTween?.kill?.();
      if (!immediate) {
        playSound("camera.shutter", { volume: 0.24 });
        playSound("scene.transition", { volume: 0.18 });
      }
      if (instant) {
        uniforms.uFade.value = 1;
        uniforms.uFocus.value = 1;
      } else {
        uniforms.uFade.value = Math.max(0, uniforms.uFade.value);
        uniforms.uFocus.value = 0.45;
        this.fadeTween = gsap.to(uniforms.uFade, {
          value: 1,
          duration: whenMotion(0.38),
          ease: "power2.out",
          onUpdate: () => this.app.invalidate(),
          onComplete: () => {
            this.fadeTween = null;
          },
        });
        this.focusTween = gsap.to(uniforms.uFocus, {
          value: 1,
          duration: whenMotion(0.36),
          ease: "power2.out",
          onUpdate: () => this.app.invalidate(),
          onComplete: () => {
            this.focusTween = null;
          },
        });
      }
    } else if (!nextActive && wasActive) {
      this.fadeTween?.kill?.();
      this.focusTween?.kill?.();
      if (!immediate) {
        playSound("ui.close", { volume: 0.22 });
      }
      if (instant) {
        uniforms.uFade.value = 0;
        uniforms.uFocus.value = 0;
        this.object.visible = false;
      } else {
        this.focusTween = gsap.to(uniforms.uFocus, {
          value: 0.72,
          duration: whenMotion(0.22),
          ease: "power2.in",
        });
        this.fadeTween = gsap.to(uniforms.uFade, {
          value: 0,
          duration: whenMotion(0.26),
          ease: "power2.in",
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
      uniforms.uFocus.value = 0;
      this.object.visible = false;
    }
    this.app.invalidate();
  }

  frame(dt = 0.016) {
    if (!this.object.visible) {
      this.mesh.userData.projectMediaCoverage = 0;
      this.mesh.userData.projectMediaClean = 0;
      return;
    }
    if (!this.isReducedMotion()) {
      const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0.016;
      this.elapsedTime += safeDt;
      this.material.projUniforms.uTime.value = this.elapsedTime;
    }
    const fade = this.material.projUniforms.uFade.value;
    const peek = this.material.projUniforms.uPeek.value;
    const settled = Math.max(0, Math.min(1, (fade - 0.62) / 0.38));
    this.mesh.userData.projectMediaCoverage = fade > 0.01 ? 1 : 0;
    this.mesh.userData.projectMediaClean = settled * 0.58 * (1 - peek * 0.85);
    this.mesh.userData.projectMediaGoboRelease = 0.54 * (1 - peek * 0.45);
  }

  isVisible() {
    return Boolean(this.object.visible && this.material.projUniforms.uFade.value > 0.005);
  }

  isAnimating() {
    return Boolean(
      this.fadeTween?.isActive?.() ||
        this.focusTween?.isActive?.() ||
        this.opacityTween?.isActive?.() ||
        this.peekTween?.isActive?.(),
    );
  }

  dispose() {
    this.disposed = true;
    this.active = false;
    this.object.visible = false;
    this.fadeTween?.kill?.();
    this.focusTween?.kill?.();
    this.opacityTween?.kill?.();
    this.peekTween?.kill?.();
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
