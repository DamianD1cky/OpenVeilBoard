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
  uniform,
} from "../engine/index.js";
import { PROJECTION_WIPE } from "../features/projection/projectionWipe.js";
import { gsap, prefersReducedMotion, whenMotion } from "../shared/motion.js";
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
  let time = material.uTime;
  // Center-axis throw zoom: light cone expands outward from player-POV center onto the tabletop
  let throwEase = smoothstep(0.0, 0.9, fade);
  let projScale = mix(0.82, 1.0, throwEase);
  let thrownCoord = clamp((coord - vec2f(0.5)) / projScale + vec2f(0.5), vec2f(0.001), vec2f(0.999));
  let centered = (coord - vec2f(0.5)) * 2.0;
  let radial = clamp(length(centered * vec2f(0.92, 0.98)), 0.0, 1.42);
  let radialNorm = clamp(length(centered * vec2f(0.86, 1.0)) / 1.32, 0.0, 1.0);
  let edgeWeight = smoothstep(0.28, 1.18, radial);

  // Concentric Fresnel projector ripples + rolling scan wave + heat convection shimmer
  let ripplePhase = radial * 32.0 - time * 1.55 + sin(coord.x * 9.5 + coord.y * 6.5 + time * 0.55) * 1.35;
  let rollingWave = sin(coord.y * 20.0 - time * 1.85 + sin(coord.x * 6.0) * 0.9);
  let rippleWave = sin(ripplePhase) * 0.62 + rollingWave * 0.38;
  let defocus = 1.0 - focus;
  let rippleAmp = (0.00072 + 0.00062 * edgeWeight) + defocus * 0.0042;
  let rippledUv = clamp(
    thrownCoord + vec2f(
      sin(coord.y * 22.0 + time * 1.15) * rippleAmp,
      cos(coord.x * 17.0 - time * 0.95) * rippleAmp * 0.85
    ),
    vec2f(0.001),
    vec2f(0.999)
  );

  // Centered radial lens chromatic aberration (R outward, B inward) aligned to player POV axis
  let caStrength = 0.0024 + 0.0098 * radial * radial + defocus * 0.011;
  let caOffset = (coord - vec2f(0.5)) * caStrength + vec2f(0.0, 0.00085 * (0.6 + edgeWeight));
  let blurStep = defocus * 0.0042 + edgeWeight * 0.00036;

  let uvR = clamp(rippledUv + caOffset, vec2f(0.001), vec2f(0.999));
  let uvG = rippledUv;
  let uvB = clamp(rippledUv - caOffset, vec2f(0.001), vec2f(0.999));
  let sampleR = sampleMapSoft(uvR, blurStep);
  let sampleG = sampleMapSoft(uvG, blurStep);
  let sampleB = sampleMapSoft(uvB, blurStep);
  let mediaRgb = vec3f(sampleR.r, sampleG.g, sampleB.b);
  let mediaAlpha = sampleG.a;
  let luma = dot(mediaRgb, vec3f(0.2126, 0.7152, 0.0722));
  let chromaEdge = clamp(length(vec2f(sampleR.r - sampleG.g, sampleB.b - sampleG.g)) * 3.2, 0.0, 1.0);

  // Sweeping curved Moire interference (DLP/LCD micro-grid beating against woven tabletop & lens curvature)
  let fieldCurve = radial * radial * 14.5;
  let moireBeatA = coord.x * 19.0 - coord.y * 29.0 + fieldCurve + sin(coord.y * 9.0 + time * 0.35) * 1.6;
  let moireBeatB = coord.x * 27.0 + coord.y * 17.0 - fieldCurve * 0.85 - time * 0.32;
  let moireArc = sin(moireBeatA) * 0.56 + sin(moireBeatB) * 0.44;
  let gridFineA = sin(coord.x * 260.0 + coord.y * 18.0) * sin(coord.x * 248.0 - coord.y * 22.0 + fieldCurve);
  let gridFineB = sin(coord.y * 190.0 - coord.x * 15.0) * sin(coord.y * 178.0 + coord.x * 19.0 - fieldCurve * 0.7);
  let moireFine = (gridFineA + gridFineB) * 0.5;
  let scanline = sin(coord.y * 460.0 + sin(coord.x * 8.0 + time * 0.35) * 1.6);
  let lightPresence = smoothstep(0.05, 0.76, luma);
  let moireMask = (0.45 + 0.55 * edgeWeight) * (0.24 + 0.76 * lightPresence);
  let moireFactor = 1.0 + (moireArc * 0.052 + moireFine * 0.048 + scanline * 0.028) * moireMask;

  // Chromatic Moire + Prismatic DLP rainbow shimmer & thin-film Newton interference rings
  let moireChroma = vec3f(
    sin(moireBeatA + 0.52) - sin(moireBeatA),
    sin(moireBeatA) - sin(moireBeatB) * 0.25,
    sin(moireBeatA - 0.52) - sin(moireBeatA)
  ) * ((0.024 + 0.034 * edgeWeight) * (0.18 + 0.82 * lightPresence));
  let newtonPhase = radial * radial * 16.5 + coord.x * 9.0 - coord.y * 7.5 - time * 0.75 + sin(coord.x * 8.0 + coord.y * 6.0) * 1.25;
  let rainbowFilm = spectrumPrism(newtonPhase) - vec3f(0.5);
  let rainbowWeight = (0.036 + 0.078 * edgeWeight * edgeWeight + chromaEdge * 0.20 + defocus * 0.20)
    * (0.14 + 0.86 * lightPresence);

  // Physical tabletop micro-relief coupling from actual tray normal map
  let surfUv = worldPos.xz * material.uSurfaceRepeat;
  let rawNorm = textureSample(surfaceNorm, surfaceNorm_sampler, surfUv).xyz * 2.0 - vec3f(1.0);
  let surfNormal = normalize(vec3f(rawNorm.x * 1.35, 1.0, rawNorm.y * 1.35));
  let beamDir = normalize(vec3f(0.0, 0.96, 0.26));
  let reliefDot = dot(surfNormal, beamDir);
  let surfaceRelief = clamp(0.84 + (reliefDot - 0.82) * 1.45, 0.78, 1.18);
  let microWeave = 1.0 + (sin(worldPos.x * 195.0) * sin(worldPos.z * 195.0)) * 0.016;

  // Center-out optical beam throw from player screen axis (ignites center, blooms symmetrically outward)
  let beamRadius = fade * (1.0 + material.uWipeSoft + material.uWipeOvershoot);
  let wipeMask = smoothstep(radialNorm, radialNorm + material.uWipeSoft, beamRadius);
  let beamRingDist = abs(radialNorm - (beamRadius - material.uWipeSoft * 0.45));
  let sweepActive = smoothstep(0.01, 0.16, fade) * smoothstep(1.0, 0.74, fade);
  let centerFlare = smoothstep(0.55, 0.0, radialNorm) * smoothstep(0.0, 0.12, fade) * smoothstep(0.62, 0.14, fade) * 0.85;
  let glow = (smoothstep(material.uGlowWidth * 1.15, 0.0, beamRingDist) * 0.65
    + smoothstep(material.uGlowWidth * 0.42, 0.0, beamRingDist)
    + centerFlare) * sweepActive;
  let wipeRainbow = spectrumPrism((radialNorm - beamRadius) * 24.0 + 1.2);
  let wipeBeamColor = mix(material.uGlowColor, wipeRainbow, 0.48);

  // Lamp hotspot, soft optical corner falloff, subtle 60Hz lamp pulse & stray light lift
  let hotspot = 1.0 + (1.0 - smoothstep(0.0, 0.9, radial)) * 0.085;
  let vignette = 1.0 - smoothstep(0.46, 1.36, radial) * material.uVignette;
  let lampFlicker = 1.0 + sin(time * 23.0) * 0.006 + sin(time * 5.7) * 0.011 + rippleWave * (0.038 + 0.034 * edgeWeight);
  let strayLift = material.uWashColor * (0.024 * (1.0 - luma) + 0.02 * edgeWeight);

  let washMix = mix(material.uWash * 0.4, material.uWash * 1.35, edgeWeight);
  var projected = mix(mediaRgb, material.uWashColor, vec3f(washMix));
  projected = projected * material.uBrightness * hotspot * vignette * lampFlicker * moireFactor * surfaceRelief * microWeave;
  projected = projected + strayLift + rainbowFilm * rainbowWeight + moireChroma * moireMask;

  let castShadow = mix(1.0, shadow, material.uShadowStrength);

  let point = (coord - vec2f(0.5)) * size;
  let radius = min(material.uRadius, min(size.x, size.y) * 0.495);
  let sdf = mapRoundedBox(point, size * 0.5, radius);
  let edgeFeather = max(min(size.x, size.y) * material.uFeather, 0.0045);
  let rounded = smoothstep(edgeFeather, -edgeFeather, sdf);

  // Optical aperture halo with prismatic fringe along the projected border
  let rimBand = smoothstep(edgeFeather * 7.5, 0.0, abs(sdf)) * smoothstep(0.15, 0.85, fade);
  let rimPrism = mix(material.uGlowColor, spectrumPrism(coord.x * 11.5 + coord.y * 8.5 - time * 0.65), 0.72);
  let rimGlow = rimPrism * (rimBand * material.uRimGlow * (1.0 - material.uPeek * 0.85));

  var result: MapProjSample;
  result.color = (projected + wipeBeamColor * (glow * material.uGlow) + rimGlow) * castShadow;
  let brightEmissive = max(projected - vec3f(0.82), vec3f(0.0)) * 0.18;
  result.emissive = (wipeBeamColor * (glow * material.uGlowBloom) + rimGlow * 0.72 + brightEmissive) * castShadow;

  // Optical light-throw alpha: dark pixels breathe slightly with desk texture, bright light projects strongly
  let peekFactor = 1.0 - clamp(material.uPeek, 0.0, 1.0) * 0.88;
  let lumThrow = mix(0.78, 1.0, smoothstep(0.05, 0.72, luma));
  result.alpha = rounded * wipeMask * clamp(material.uOpacity, 0.0, 1.0) * lumThrow * peekFactor * mediaAlpha;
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
    uFeather: uniform(0.011),
    uWipeSoft: uniform(0.22),
    uWipeOvershoot: uniform(PROJECTION_WIPE.overshoot),
    uGlowWidth: uniform(0.13),
    uGlow: uniform(0.36),
    uGlowBloom: uniform(0.48),
    uGlowColor: uniform(new Color("#fff3d8")),
    uShadowStrength: uniform(0.72),
    uVignette: uniform(0.22),
    uRimGlow: uniform(0.28),
    uSurfaceRepeat: uniform(1.6),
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
    this.reduceMotion = prefersReducedMotion();
    this.elapsedTime = 0;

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
      ctx.app.onFrame((dt) => this.frame(dt), -0.45),
    ];
    this.layout();
    this.refreshSurfaceTexture();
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

  setState({ active = false, mode = "focus", opacity = 0.88, peek = false, immediate = false } = {}) {
    if (this.disposed) return;
    const nextActive = Boolean(active);
    const wasActive = this.active;
    this.active = nextActive;
    this.mode = mode === "overlay" ? "overlay" : "focus";

    const uniforms = this.material.projUniforms;
    const clampedOpacity = Math.max(0.2, Math.min(1, Number(opacity) || 0.88));
    const targetPeek = peek ? 1 : 0;

    uniforms.uShadowStrength.value = this.mode === "overlay" ? 0.80 : 0.68;
    uniforms.uWash.value = this.mode === "overlay" ? 0.055 : 0.038;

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
      this.refreshSurfaceTexture();
      this.object.visible = true;
      this.markDirty();
      this.fadeTween?.kill?.();
      this.focusTween?.kill?.();
      if (!immediate) {
        playSound("camera.shutter", { volume: 0.24 });
        playSound("scene.transition", { volume: 0.18 });
      }
      if (immediate) {
        uniforms.uFade.value = 1;
        uniforms.uFocus.value = 1;
      } else {
        uniforms.uFade.value = Math.max(0, uniforms.uFade.value);
        uniforms.uFocus.value = 0;
        this.fadeTween = gsap.to(uniforms.uFade, {
          value: 1,
          duration: whenMotion(0.78),
          ease: "power3.out",
          onUpdate: () => this.app.invalidate(),
          onComplete: () => {
            this.fadeTween = null;
          },
        });
        this.focusTween = gsap.to(uniforms.uFocus, {
          value: 1,
          duration: whenMotion(0.66),
          delay: whenMotion(0.1),
          ease: "power3.out",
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
      if (immediate) {
        uniforms.uFade.value = 0;
        uniforms.uFocus.value = 0;
        this.object.visible = false;
      } else {
        this.focusTween = gsap.to(uniforms.uFocus, {
          value: 0.25,
          duration: whenMotion(0.36),
          ease: "power2.in",
        });
        this.fadeTween = gsap.to(uniforms.uFade, {
          value: 0,
          duration: whenMotion(0.48),
          ease: "power2.inOut",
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
    const well = this.ctx.counterObject?.well;
    const floorY = this.ctx.counter.get()?.floorY;
    if (!this.object.visible) {
      this.mesh.userData.projectMediaCoverage = 0;
      this.mesh.userData.projectMediaClean = 0;
      if (well?.object && typeof floorY === "number") {
        well.object.position.y = floorY;
      }
      if (well?.stamp?.object) {
        well.stamp.object.visible = true;
      }
      return;
    }
    if (!this.reduceMotion) {
      this.elapsedTime += Math.min(Math.max(dt || 0.016, 0), 0.05);
      this.material.projUniforms.uTime.value = this.elapsedTime;
    }
    const fade = this.material.projUniforms.uFade.value;
    const peek = this.material.projUniforms.uPeek.value;
    const settled = Math.max(0, Math.min(1, (fade - 0.62) / 0.38));
    this.mesh.userData.projectMediaCoverage = fade > 0.01 ? 1 : 0;
    this.mesh.userData.projectMediaClean = settled * 0.58 * (1 - peek * 0.85);
    this.mesh.userData.projectMediaGoboRelease = 0.54 * (1 - peek * 0.45);
    if (well?.object && typeof floorY === "number") {
      const recess = Math.min(1, fade * 1.4) * (1 - peek * 0.85);
      well.object.position.y = floorY - 0.0115 * recess;
    }
    if (well?.stamp?.object) {
      well.stamp.object.visible = fade < 0.08 || peek > 0.45;
    }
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
    this.fadeTween?.kill?.();
    this.focusTween?.kill?.();
    this.opacityTween?.kill?.();
    this.peekTween?.kill?.();
    const well = this.ctx.counterObject?.well;
    const floorY = this.ctx.counter.get()?.floorY;
    if (well?.object && typeof floorY === "number") {
      well.object.position.y = floorY;
    }
    if (well?.stamp?.object) {
      well.stamp.object.visible = true;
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
