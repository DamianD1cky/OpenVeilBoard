import { RenderTarget } from "../engine/index.js";
import { UniformBlock, UniformLayout } from "../engine/uniforms.js";
import { COMMON } from "../engine/wgsl.js";
import { GTAOEffect } from "../engine/post/gtao.js";
import { BloomEffect } from "../engine/post/bloom.js";
import { RenderInputs } from "../engine/renderInputs.js";
import { RenderDamage, canMeasureDamage, interactionRegions, regionArea } from "../engine/renderDamage.js";
import { AmbientPresent } from "./ambientPresent.js";
import {
  DEFAULT_COMIC_PARAMS,
  comicDepthBindingWgsl,
  comicPostWgsl,
} from "./comicPostWgsl.js";
import { Matrix4 } from "../engine/math.js";
import { AdditiveBlending } from "../engine/material.js";
export const BEAUTY_WRITE = `
  let surfaceTint = mix(goboTint(positionWorld), vec3f(1.0), object.custom0.z);
  out.output = vec4f(outputColor.rgb * surfaceTint, outputColor.a);
`;
const EMISSIVE_WRITE = `
  let surfaceTint = mix(goboTint(positionWorld), vec3f(1.0), object.custom0.z);
  out.output = vec4f(emissive * surfaceTint, outputColor.a);
`;
const MASK_WRITE = `out.output = vec4f(object.custom0.x, object.custom0.y, 0.0, outputColor.a);`;
export function objectData(object) {
  const u = object.userData;
  return [
    u.projectMediaClean ?? 0,
    u.projectMediaCoverage ?? 0,
    u.projectMediaGoboRelease ?? 0,
    u.ropeOpacity ?? 1,
    0,
    0,
    0,
    0,
  ];
}
const COMPOSITE_LAYOUT = new UniformLayout(`Composite`, [
  [`exposure`, `f32`],
  [`viewerProgress`, `f32`],
  [`comicParams`, `vec4f`],
  [`cameraPlanes`, `vec2f`],
]);
const BLUR_LAYOUT = new UniformLayout(`BackdropBlur`, [[`stepSize`, `vec2f`]]);
const COLOR_OUTPUT = [{ name: `output`, type: `vec4f` }];
const JITTER = [[0, -1 / 6], [-1 / 4, 1 / 6], [1 / 4, -7 / 18], [0, 0]];
const ADD_SAMPLE = { srcFactor: `one`, dstFactor: `one`, operation: `add` };
const ACCUMULATE = `
@group(0) @binding(0) var source: texture_2d<f32>;
@fragment fn fs(in: FullscreenOut) -> @location(0) vec4f {
  return textureLoad(source, vec2i(in.clip.xy), 0) * 0.25;
}`;
const COMPOSITES = new Map();
export function compositeFragment(
  glow,
  mask,
  blur,
  renderStyle = "default",
  samples = 1,
) {
  const isNoir = renderStyle === "noir_comic";
  const ms = samples > 1 ? 1 : 0;
  const key = isNoir
    ? `composite:${Number(glow)}${Number(mask)}${Number(blur)}:noir_comic:ms${ms}`
    : `composite:${Number(glow)}${Number(mask)}${Number(blur)}`;
  if (COMPOSITES.has(key)) return COMPOSITES.get(key);
  let binding = 3;
  const fragment = `
${COMMON}
${COMPOSITE_LAYOUT.wgsl()}
@group(0) @binding(0) var<uniform> u: Composite;
@group(0) @binding(1) var beauty: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
${glow ? `@group(0) @binding(${binding++}) var bloom: texture_2d<f32>;` : ``}
${mask ? `@group(0) @binding(${binding++}) var mediaMask: texture_2d<f32>;` : ``}
${blur ? `@group(0) @binding(${binding++}) var blurredBeauty: texture_2d<f32>;` : ``}
${isNoir ? comicDepthBindingWgsl(0, binding++, "sceneDepth", samples) : ``}
${isNoir ? comicPostWgsl({ depthVar: "sceneDepth", samples }) : ``}

fn unpremultiply(c: vec4f) -> vec4f { return select(vec4f(c.xyz / vec3f(c.w), c.w), vec4f(0.0), c.w == 0.0); }
fn premultiply(c: vec4f) -> vec4f { return vec4f(c.xyz * vec3f(c.w), c.w); }
fn renderOutput(c: vec4f${isNoir ? `, pixel: vec2i` : ``}) -> vec4f {
  let u0 = unpremultiply(vec4f(c.xyz, clamp(c.w, 0.0, 1.0)));
  ${
    isNoir
      ? `return premultiply(vec4f(comicApplyNoirPass(u0.xyz, u.exposure, pixel, u.cameraPlanes, u.comicParams), u0.w));`
      : `return premultiply(vec4f(sRGBTransferOETF(acesFilmicToneMapping(u0.xyz, u.exposure)), u0.w));`
  }
}
${
  isNoir
    ? `fn renderOutputSoft(c: vec4f, pixel: vec2i) -> vec4f {
  let u0 = unpremultiply(vec4f(c.xyz, clamp(c.w, 0.0, 1.0)));
  return premultiply(vec4f(comicCelHalftone(u0.xyz, u.exposure, vec2f(pixel), u.comicParams), u0.w));
}`
    : ``
}
fn renderOutputLinear(c: vec4f) -> vec4f {
  let u0 = unpremultiply(vec4f(c.xyz, clamp(c.w, 0.0, 1.0)));
  return premultiply(vec4f(sRGBTransferOETF(u0.xyz), u0.w));
}

@fragment
fn fs(in: FullscreenOut) -> @location(0) vec4f {
  let raw = textureSample(beauty, linearSampler, in.uv);
  ${isNoir ? `let pixel = vec2i(in.clip.xy);` : ``}
  let mask = ${mask ? `textureSample(mediaMask, linearSampler, in.uv).xy` : `vec2f(0.0)`};
  let lit = ${glow ? `raw + textureSample(bloom, linearSampler, in.uv) * vec4f(1.0 - mask.x)` : `raw`};
  var result = ${
    mask
      ? `mix(renderOutput(lit${isNoir ? `, pixel` : ``}), renderOutputLinear(raw), mask.x)`
      : `renderOutput(lit${isNoir ? `, pixel` : ``})`
  };
  ${blur ? `let soft = textureSample(blurredBeauty, linearSampler, in.uv);
  if (soft.a > 0.0001) {
    result = mix(result, ${isNoir ? `renderOutputSoft(vec4f(soft.rgb / soft.a, 1.0), pixel)` : `renderOutput(vec4f(soft.rgb / soft.a, 1.0))`},
      u.viewerProgress * (1.0 - smoothstep(0.0, 0.01, mask.y)));
  }` : ``}
  return result;
}
`;
  const program = { id: key, fragment };
  COMPOSITES.set(key, program);
  return program;
}
const backdropBlur = (first, mask) => `
${BLUR_LAYOUT.wgsl()}
@group(0) @binding(0) var<uniform> u: BackdropBlur;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
${mask ? `@group(0) @binding(3) var mediaMask: texture_2d<f32>;` : ``}
fn tap(uv: vec2f) -> vec4f {
  let value = textureSample(source, linearSampler, uv);
  ${first ? `let weight = ${mask ? `1.0 - smoothstep(0.0, 0.01, textureSample(mediaMask, linearSampler, uv).y)` : `1.0`};
  return vec4f(value.rgb * weight, weight);` : `return value;`}
}
@fragment fn fs(in: FullscreenOut) -> @location(0) vec4f {
  return tap(in.uv) * 0.24
    + (tap(in.uv - u.stepSize * 0.32) + tap(in.uv + u.stepSize * 0.32)) * 0.24
    + (tap(in.uv - u.stepSize * 0.72) + tap(in.uv + u.stepSize * 0.72)) * 0.14;
}`;
const BLUR_FIRST = [backdropBlur(true, false), backdropBlur(true, true)];
const BLUR_SECOND = backdropBlur(false, false);
const LINEAR = {
  wrapS: `clamp-to-edge`,
  wrapT: `clamp-to-edge`,
  magFilter: `linear`,
  minFilter: `linear`,
  anisotropy: 1,
};
const SAMPLER = { isSampler: true, texture: LINEAR };
const makeTarget = (label, format, depth = null, samples = 1) =>
  new RenderTarget(1, 1, { colors: [{ format }], depth, samples, label, copyable: false });

function needsBloom(item, threshold) {
  const { material, object } = item;
  const burn = material.hooks?.uniforms;
  if (burn?.uBurnActive?.value > 1.5 && burn.uBurnProgress.value > 0.001) return true;
  if (object.userData.projectMediaCoverage > 0) return true;
  const color = material.emissive;
  return Boolean(color && material.emissiveIntensity * (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) > threshold);
}

function staticDrawInputs(scene, camera, lights, target, renderStyle = "default") {
  return [target.version, scene.environment, scene.environmentIntensity,
    scene.background?.r, scene.background?.g, scene.background?.b,
    ...(scene.environment?.rotation?.elements ?? []),
    ...camera.matrixWorldInverse.elements, ...camera.projectionMatrix.elements,
    ...lights.flatMap((light) => {
      const shadow = light.shadow;
      return [light, light.intensity, light.color.r, light.color.g, light.color.b,
        light.distance, light.decay, light.castShadow,
        shadow?.bias, shadow?.normalBias, shadow?.intensity, shadow?.mapSize.x, shadow?.mapSize.y,
        shadow?.camera.left, shadow?.camera.right, shadow?.camera.bottom, shadow?.camera.top,
        shadow?.camera.near, shadow?.camera.far, shadow?.camera.zoom,
        ...(shadow?.camera.projectionMatrix.elements ?? []),
        ...light.matrixWorld.elements, ...(light.target?.matrixWorld.elements ?? [])];
    }),
    renderStyle,
  ];
}

export class ScenePost {
  constructor(renderer, { gobo, gtao, bloom, samples = 4 }) {
    this.renderer = renderer;
    this.gobo = gobo;
    this.gtaoSettings = gtao;
    this.samples = samples;
    this.prepass = new RenderTarget(1, 1, {
      colors: [],
      depth: `depth24plus`,
      label: `GTAO Depth`,
    });
    const hdrFormat = renderer.device.features.has(`rg11b10ufloat-renderable`) ? `rg11b10ufloat` : `rgba16float`;
    this.beauty = makeTarget(`beauty`, hdrFormat, `depth24plus`, samples);
    this.accumulation = makeTarget(`static-aa`, hdrFormat);
    this.baseProjection = new Matrix4();
    this.emissive = makeTarget(`emissive`, `rgba16float`, `depth24plus`);
    this.mediaMask = makeTarget(`mediaMask`, `rg8unorm`, null, samples);
    this.blurTargets = [makeTarget(`backdrop-blur-x`, `rgba16float`), makeTarget(`backdrop-blur-y`, `rgba16float`)];
    this.blurBlocks = [new UniformBlock(BLUR_LAYOUT), new UniformBlock(BLUR_LAYOUT)];
    this.gtao = new GTAOEffect(renderer);
    this.aoInputs = new RenderInputs();
    this.ambientInputs = new RenderInputs();
    this.interactionDamage = new RenderDamage();
    this.ambient = new AmbientPresent(renderer);
    this.ambientReady = false;
    this.ambientSamples = 0;
    Object.assign(this.gtao.params, {
      samples: gtao.samples,
      radius: gtao.radius,
      distanceExponent: gtao.distanceExponent,
      thickness: gtao.thickness,
      distanceFallOff: gtao.distanceFallOff,
      scale: gtao.scale,
    });
    this.bloomSettings = bloom;
    this.compositeBlock = new UniformBlock(COMPOSITE_LAYOUT);
    this.viewerProgress = 0;
    this.renderStyle = "default";
    this.width = 0;
    this.height = 0;
  }
  setRenderStyle(style) {
    const next = style === "noir_comic" ? "noir_comic" : "default";
    if (this.renderStyle === next) return;
    this.renderStyle = next;
    this.ambientReady = false;
    this.ambientSamples = 0;
    this.ambientStableFrames = 0;
    this.interactionDamage.reset();
  }
  getDiagnostics() {
    return {
      compositeMode: this.renderStyle,
    };
  }
  setSize(width, height, cssWidth, cssHeight) {
    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    if (width === this.width && height === this.height) {
      return;
    }
    this.width = width;
    this.height = height;
    const scale = width * height > 6_000_000 ? Math.min(0.25, this.gtaoSettings.resolutionScale)
      : this.gtaoSettings.resolutionScale;
    this.prepass.setSize(Math.round(width * scale), Math.round(height * scale));
    this.gtao.setSize(Math.round(width * scale), Math.round(height * scale));
    this.beauty.setSize(width, height);
    this.accumulation.setSize(width, height);
    const samples = width * height > 6_000_000 ? 1 : this.samples;
    this.beauty.setSamples(samples);
    if (samples > 1) this.accumulation.dispose();
    this.mediaMask.setSamples(samples);
    this.mediaMask.setSize(width, height);
    this.emissive.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
    this.bloom?.setSize(width, height);
    for (const target of this.blurTargets) target.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
  }
  passes(hook) {
    return {
      prepass: {
        id: `gtao-depth`,
        kind: `depth`,
        transparent: false,
      },
      beauty: {
        id: `beauty`,
        kind: `color`,
        sceneHook: hook,
        ao: this.gtaoSettings.enabled !== false ? this.gtao.texture : null,
        outputs: COLOR_OUTPUT,
        write: BEAUTY_WRITE,
      },
    };
  }
  effects(beauty) {
    return {
      emissive: { ...beauty, id: `emissive`, kind: `emissive`, ao: null, write: EMISSIVE_WRITE, blends: [`normal`] },
      mask: { ...beauty, id: `mediaMask`, kind: `mask`, sceneHook: null, ao: null, write: MASK_WRITE,
        blends: [`normal`], depthReadOnly: true, depthFormat: this.beauty.depthFormat },
      untinted: { ...beauty, id: `static-untinted`, sceneHook: null, write: `out.output = outputColor;` },
    };
  }
  warm(scene, camera) {
    const { list, lights } = this.renderer.prepare(scene, camera);
    const draws = [...list.opaque, ...list.transparent];
    const { beauty } = this.passes(this.gobo.hook());
    const effects = this.effects(beauty);
    this.renderer.warmPass(draws, effects.emissive, lights, this.emissive);
    this.renderer.warmPass(draws, effects.mask, lights, this.mediaMask);
    if (this.beauty.samples === 1) this.renderer.warmPass(draws, effects.untinted, lights, this.beauty);
  }
  render(scene, camera, target = null, options = {}) {
    const r = this.renderer;
    const tryLocal = options.allowInteraction && !target && this.beauty.samples === 1;
    const prepared = r.prepare(scene, camera, { ...options, ignoreFrustum: tryLocal });
    const draws = [...prepared.list.opaque, ...prepared.list.transparent];
    const mask = draws.some(({ object }) => object.userData.projectMediaCoverage > 0);
    const glow = draws.some((item) => needsBloom(item, this.bloomSettings.threshold));
    const blur = this.viewerProgress >= 0.001;
    const hook = this.gobo.hook();
    const { prepass, beauty } = this.passes(hook);
    const renderOptions = { ...options, prepared };
    const dust = prepared.list.transparent.find(({ material }) => material.hooks?.key === `dust-sprite`);
    const canUseUntinted = !target && this.beauty.samples === 1 && !mask && !glow && !blur &&
      (!dust || dust.material.blending === AdditiveBlending) &&
      prepared.list.transparent.every(({ material, object }) => object.userData.ambientStatic ||
        ((object.userData.ropeOpacity ?? 1) === 1 && material.hooks?.key?.startsWith(`clue-string:`)) ||
        [`dust-sprite`, `surface-stamp`, `surface-event-clock`].includes(material.hooks?.key));
    const canLocal = tryLocal && canUseUntinted && draws.every((item) => item === dust || canMeasureDamage(item));
    const canCache = options.allowAmbient && canUseUntinted && !canLocal;
    this.interactionCoverage = null;
    this.interactionRegionCount = null;
    this.ambientEligible = canCache;
    this.ambientStatus = canCache ? `eligible` : options.allowAmbient
      ? prepared.list.transparent.map(({ material }) => material.hooks?.key ?? material.name ?? material.type).join(`,`)
      : `scene active`;
    if (canCache) {
      const colorInputs = staticDrawInputs(
        scene,
        camera,
        prepared.list.lights,
        this.beauty,
        this.renderStyle,
      );
      const drawInputs = draws.filter((item) => item !== dust);
      if (this.ambientInputs.changed(drawInputs, colorInputs, "color")) {
        this.ambientReady = false;
        this.ambientSamples = 0;
        this.ambientStableFrames = 0;
      } else {
        this.ambientStableFrames = (this.ambientStableFrames ?? 0) + 1;
      }
      if (this.ambientReady) {
        this.prepass.dispose();
        this.ambient.render(
          scene,
          camera,
          this.beauty,
          hook,
          prepared,
          dust,
          this.accumulation.texture,
          this.renderStyle,
        );
        return;
      }
    } else {
      this.ambientReady = false;
      this.ambientSamples = 0;
      this.ambientStableFrames = 0;
      if (mask || glow || blur) this.accumulation.dispose();
    }
    if (!canLocal) this.interactionDamage.reset();
    const effects = this.effects(beauty);
    const useAO = this.gtaoSettings.enabled !== false;
    const aoSettings = Object.values(this.gtao.params);
    const aoDirty = useAO && this.aoInputs.changed(prepared.list.opaque, [
      this.prepass.version,
      ...camera.matrixWorldInverse.elements,
      ...camera.projectionMatrix.elements,
      ...aoSettings,
    ], "depth");
    if (canLocal) {
      this.accumulation.dispose();
      const drawInputs = draws.filter((item) => item !== dust);
      const globals = staticDrawInputs(
        scene,
        camera,
        prepared.list.lights,
        this.beauty,
        this.renderStyle,
      );
      globals.push(useAO, ...aoSettings);
      const changes = this.interactionDamage.update(drawInputs, globals, "color");
      const regions = (!useAO || (this.prepass.gpu && this.gtao.target.gpu)) &&
        interactionRegions(changes, camera, prepared.lights.shadowLight,
          this.width, this.height, useAO ? this.prepass : null,
          this.gtao.params.distanceExponent >= 0 ? this.gtao.params.radius : NaN);
      const localOptions = { ...renderOptions, localShadows: true, damageTracker: this.interactionDamage };
      if (useAO && (!regions || (aoDirty && regions.depth?.length !== 0))) {
        r.render(scene, camera, this.prepass, prepass, {
          ...localOptions, regions: regions?.depth,
        });
        this.gtao.render(camera, this.prepass, regions?.ao);
      }
      if (!regions || regions.beauty.length) {
        const list = { ...prepared.list, transparent: prepared.list.transparent.filter((item) => item !== dust) };
        r.render(scene, camera, this.beauty, effects.untinted, {
          ...localOptions, prepared: { ...prepared, list }, regions: regions?.beauty, label: `interaction-untinted`,
        });
      }
      this.interactionCoverage = regions ? regionArea(regions.beauty) / (this.width * this.height) : 1;
      this.interactionRegionCount = regions?.beauty.length ?? null;
      this.ambient.render(
        scene,
        camera,
        this.beauty,
        hook,
        prepared,
        dust,
        this.beauty.texture,
        this.renderStyle,
      );
      return;
    }
    if (aoDirty) {
      r.render(scene, camera, this.prepass, prepass, renderOptions);
      this.gtao.render(camera, this.prepass);
    }
    if (canCache && this.ambientStableFrames >= 2) {
      const staticList = { ...prepared.list, transparent: prepared.list.transparent.filter((item) => item !== dust) };
      const sample = this.ambientSamples;
      const [offsetX, offsetY] = JITTER[sample];
      const projection = camera.projectionMatrix;
      this.baseProjection.copy(projection);
      projection.elements[8] += 2 * offsetX / this.width;
      projection.elements[9] += 2 * offsetY / this.height;
      camera.projectionMatrixInverse.copy(projection).invert();
      try {
        r.render(scene, camera, this.beauty, effects.untinted, { ...renderOptions, prepared: { ...prepared, list: staticList } });
        r.fullscreen(this.accumulation, {
          id: `static-aa`, fragment: ACCUMULATE, bindings: [this.beauty.texture],
          blend: { color: ADD_SAMPLE, alpha: ADD_SAMPLE }, load: sample > 0,
        });
        this.ambientSamples++;
        this.ambientReady = this.ambientSamples === JITTER.length;
        this.ambient.render(
          scene,
          camera,
          this.beauty,
          hook,
          prepared,
          dust,
          this.ambientReady ? this.accumulation.texture : this.beauty.texture,
          this.renderStyle,
        );
      } finally {
        projection.copy(this.baseProjection);
        camera.projectionMatrixInverse.copy(projection).invert();
      }
      return;
    }
    r.render(scene, camera, this.beauty, beauty, renderOptions);
    const auxiliary = { ...renderOptions, clear: [0, 0, 0, 0], shadows: false };
    if (mask) {
      r.render(scene, camera, this.mediaMask, effects.mask, { ...auxiliary, sharedDepth: this.beauty });
    } else {
      this.mediaMask.dispose();
    }
    if (glow) {
      if (!this.bloom) {
        this.bloom = new BloomEffect(r, this.bloomSettings);
        this.bloom.setSize(this.width, this.height);
      }
      r.render(scene, camera, this.emissive, effects.emissive, auxiliary);
      this.bloom.render(this.emissive.texture);
    } else {
      this.emissive.dispose();
      this.bloom?.releaseTargets();
    }
    if (blur) this.renderBlur(mask);
    else for (const target of this.blurTargets) target.dispose();
    const b = this.compositeBlock;
    b.set(`exposure`, r.exposure);
    b.set(`viewerProgress`, this.viewerProgress);
    b.set(`comicParams`, DEFAULT_COMIC_PARAMS);
    b.set(`cameraPlanes`, [camera.near ?? 0.1, camera.far ?? 100]);
    const isNoir = this.renderStyle === "noir_comic";
    r.fullscreen(target, {
      ...compositeFragment(glow, mask, blur, this.renderStyle, this.beauty.samples),
      bindings: [
        b,
        this.beauty.texture,
        SAMPLER,
        ...(glow ? [this.bloom.texture] : []),
        ...(mask ? [this.mediaMask.texture] : []),
        ...(blur ? [this.blurTargets[1].texture] : []),
        ...(isNoir ? [this.beauty.depthTexture] : []),
      ],
    });
  }
  renderBlur(mask) {
    const [horizontal, vertical] = this.blurBlocks;
    horizontal.set(`stepSize`, [12 * this.viewerProgress / Math.max(this.cssWidth, 1), 0]);
    vertical.set(`stepSize`, [0, 12 * this.viewerProgress / Math.max(this.cssHeight, 1)]);
    this.renderer.fullscreen(this.blurTargets[0], {
      id: `backdrop-blur-x:${mask}`,
      fragment: BLUR_FIRST[Number(mask)],
      bindings: [horizontal, this.beauty.texture, SAMPLER, ...(mask ? [this.mediaMask.texture] : [])],
    });
    this.renderer.fullscreen(this.blurTargets[1], {
      id: `backdrop-blur-y`,
      fragment: BLUR_SECOND,
      bindings: [vertical, this.blurTargets[0].texture, SAMPLER],
    });
  }
  dispose() {
    this.prepass?.dispose?.();
    this.beauty?.dispose?.();
    this.accumulation.dispose();
    this.gtao?.dispose?.();
    this.ambient.dispose();
    this.bloom?.dispose?.();
    this.emissive.dispose();
    this.mediaMask.dispose();
    this.compositeBlock.destroy();
    for (const target of this.blurTargets) target.dispose();
    for (const block of this.blurBlocks) block.destroy();
  }
}
