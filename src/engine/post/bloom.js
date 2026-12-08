import { RenderTarget } from "../renderer.js";
import { UniformBlock, UniformLayout } from "../uniforms.js";

const LINEAR = { isSampler: true, texture: {
  wrapS: `clamp-to-edge`, wrapT: `clamp-to-edge`, magFilter: `linear`, minFilter: `linear`, anisotropy: 1,
} };
const SOURCE = `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;
`;
const SETTINGS = new UniformLayout(`BloomSettings`, [
  [`threshold`, `f32`], [`smoothWidth`, `f32`], [`strength`, `f32`], [`radius`, `f32`],
]);
const SETTINGS_BINDING = `${SETTINGS.wgsl()}
@group(0) @binding(2) var<uniform> settings: BloomSettings;
`;
const HIGH = `${SOURCE}${SETTINGS_BINDING}
@fragment fn fs(in: FullscreenOut) -> @location(0) vec4f {
  let color = textureSample(source, linearSampler, in.uv).rgb;
  let luminance = dot(color, vec3f(0.2126, 0.7152, 0.0722));
  let weight = smoothstep(settings.threshold, settings.threshold + settings.smoothWidth, luminance);
  return vec4f(color * weight, 1.0);
}`;

const kawase = (radius) => `${SOURCE}
@fragment fn fs(in: FullscreenOut) -> @location(0) vec4f {
  let delta = ${radius} / vec2f(textureDimensions(source));
  let uv = in.uv;
  return (textureSample(source, linearSampler, uv + delta)
    + textureSample(source, linearSampler, uv - delta)
    + textureSample(source, linearSampler, uv + vec2f(delta.x, -delta.y))
    + textureSample(source, linearSampler, uv + vec2f(-delta.x, delta.y))) * 0.25;
}`;
const DOWNSAMPLE = kawase(`1.0`);
const DIFFUSE = kawase(`1.5`);
const UPSAMPLE = `${SOURCE}${SETTINGS_BINDING}
@group(0) @binding(3) var nearGlow: texture_2d<f32>;
@fragment fn fs(in: FullscreenOut) -> @location(0) vec4f {
  let broad = textureSample(source, linearSampler, in.uv).rgb;
  let near = textureSample(nearGlow, linearSampler, in.uv).rgb;
  return vec4f(mix(near, broad, clamp(0.45 + settings.radius, 0.0, 1.0)) * settings.strength, 0.0);
}`;

export class BloomEffect {
  constructor(renderer, { strength = 1, radius = 0, threshold = 0, smoothWidth = 0.01 } = {}) {
    this.renderer = renderer;
    this.strength = strength;
    this.radius = radius;
    this.threshold = threshold;
    this.smoothWidth = smoothWidth;
    this.block = new UniformBlock(SETTINGS);
    this.targets = [`bright`, `down`, `diffuse`, `resolve`].map((name) => new RenderTarget(1, 1, {
      colors: [{ format: `rgba16float` }], depth: null, label: `bloom:${name}`, copyable: false,
    }));
  }

  get texture() {
    return this.targets.at(-1).texture;
  }

  setSize(width, height) {
    this.targets.forEach((target, index) => {
      const divisor = index === 0 || index === 3 ? 4 : 8;
      target.setSize(Math.ceil(width / divisor), Math.ceil(height / divisor));
    });
  }

  render(source) {
    const [bright, down, diffuse, resolve] = this.targets;
    for (const field of [`threshold`, `smoothWidth`, `strength`, `radius`]) this.block.set(field, this[field]);
    this.renderer.fullscreen(bright, { id: `bloom:bright`, fragment: HIGH, bindings: [source, LINEAR, this.block] });
    this.renderer.fullscreen(down, { id: `bloom:down`, fragment: DOWNSAMPLE, bindings: [bright.texture, LINEAR] });
    this.renderer.fullscreen(diffuse, { id: `bloom:diffuse`, fragment: DIFFUSE, bindings: [down.texture, LINEAR] });
    this.renderer.fullscreen(resolve, { id: `bloom:resolve`, fragment: UPSAMPLE, bindings: [diffuse.texture, LINEAR, this.block, bright.texture] });
  }

  releaseTargets() {
    for (const target of this.targets) target.dispose();
  }

  dispose() {
    this.releaseTargets();
    this.block.destroy();
  }
}
