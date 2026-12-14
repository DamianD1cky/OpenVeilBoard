import { Matrix4 } from "../engine/math.js";
import { UniformBlock, UniformLayout } from "../engine/uniforms.js";
import { COMMON } from "../engine/wgsl.js";
import { DEFAULT_COMIC_PARAMS, comicPostWgsl } from "./comicPostWgsl.js";
import { GOBO_WGSL } from "./gobo.js";

const LAYOUT = new UniformLayout(`AmbientPresent`, [
  [`inverseViewProjection`, `mat4x4f`],
  [`exposure`, `f32`],
  [`comicParams`, `vec4f`],
  [`cameraPlanes`, `vec2f`],
]);

const PRESENT = `
${GOBO_WGSL}
${LAYOUT.wgsl()}
@group(3) @binding(3) var<uniform> present: AmbientPresent;
@group(3) @binding(4) var untinted: texture_2d<f32>;
@group(3) @binding(5) var sceneDepth: texture_depth_2d;

fn ambientColor(pixel: vec2i, depth: f32) -> vec3f {
  let color = textureLoad(untinted, pixel, 0).rgb;
  if (depth >= 1.0) { return color; }
  let uv = (vec2f(pixel) + 0.5) / vec2f(textureDimensions(sceneDepth));
  let clip = vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
  let world = present.inverseViewProjection * clip;
  return color * goboTint(world.xyz / world.w);
}

fn toneAmbient(color: vec3f) -> vec3f {
  return sRGBTransferOETF(acesFilmicToneMapping(color, present.exposure));
}`;

const PRESENT_NOIR = `${PRESENT}
${comicPostWgsl({ depthVar: "sceneDepth", samples: 1 })}`;

const FULLSCREEN = `${COMMON}
${PRESENT.replaceAll("@group(3)", "@group(0)")}
@fragment fn fs(in: FullscreenOut) -> @location(0) vec4f {
  let pixel = vec2i(in.clip.xy);
  return vec4f(toneAmbient(ambientColor(pixel, textureLoad(sceneDepth, pixel, 0))), 1.0);
}`;

const FULLSCREEN_NOIR = `${COMMON}
${PRESENT_NOIR.replaceAll("@group(3)", "@group(0)")}
@fragment fn fs(in: FullscreenOut) -> @location(0) vec4f {
  let pixel = vec2i(in.clip.xy);
  let color = ambientColor(pixel, textureLoad(sceneDepth, pixel, 0));
  return vec4f(comicApplyNoirPass(color, present.exposure, pixel, present.cameraPlanes, present.comicParams), 1.0);
}`;

const DUST = `
  let pixel = vec2i(fragCoord.xy);
  let depth = textureLoad(sceneDepth, pixel, 0);
  if (fragCoord.z > depth) { discard; }
  let background = ambientColor(pixel, depth);
  let dust = outputColor.rgb * goboTint(positionWorld) * outputColor.a;
  out.output = vec4f(max(toneAmbient(background + dust) - toneAmbient(background), vec3f(0.0)), 1.0);
`;

const DUST_NOIR = `
  let pixel = vec2i(fragCoord.xy);
  let depth = textureLoad(sceneDepth, pixel, 0);
  if (fragCoord.z > depth) { discard; }
  let background = ambientColor(pixel, depth);
  let dust = outputColor.rgb * goboTint(positionWorld) * outputColor.a;
  let delta = comicCelHalftone(background + dust, present.exposure, vec2f(pixel), present.comicParams)
    - comicCelHalftone(background, present.exposure, vec2f(pixel), present.comicParams);
  out.output = vec4f(max(delta, vec3f(0.0)), 1.0);
`;

export class AmbientPresent {
  constructor(renderer) {
    this.renderer = renderer;
    this.block = new UniformBlock(LAYOUT);
    this.inverse = new Matrix4();
    const fragment = GPUShaderStage.FRAGMENT;
    this.overlayLayout = renderer.device.createBindGroupLayout({
      label: `ambient dust`,
      entries: [
        { binding: 0, visibility: fragment, buffer: { type: `uniform` } },
        { binding: 1, visibility: fragment, texture: { sampleType: `float` } },
        { binding: 2, visibility: fragment, sampler: { type: `filtering` } },
        { binding: 3, visibility: fragment, buffer: { type: `uniform` } },
        { binding: 4, visibility: fragment, texture: { sampleType: `unfilterable-float` } },
        { binding: 5, visibility: fragment, texture: { sampleType: `depth` } },
      ],
    });
  }

  render(
    scene,
    camera,
    target,
    gobo,
    prepared,
    dust,
    color = target.texture,
    renderStyle = "default",
  ) {
    const renderer = this.renderer;
    const isNoir = renderStyle === "noir_comic";
    this.block.set(`inverseViewProjection`, this.inverse.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse));
    this.block.set(`exposure`, renderer.exposure);
    this.block.set(`comicParams`, DEFAULT_COMIC_PARAMS);
    this.block.set(`cameraPlanes`, [camera.near ?? 0.1, camera.far ?? 100]);
    const [goboBuffer, goboView, goboSampler] = gobo.resources;
    const colorView = renderer.textureView(color);
    const { depthView } = renderer.ensureTarget(target);
    const uniform = this.block.upload(renderer.device, `ambient present`);
    let drawOverlay;
    if (dust) {
      const resources = [goboBuffer.buffer, goboView, goboSampler, uniform, colorView, depthView];
      if (!this.overlayResources || resources.some((value, index) => value !== this.overlayResources[index])) {
        this.overlayResources = resources;
        this.overlayGroup = renderer.device.createBindGroup({
          layout: this.overlayLayout,
          entries: [
            { binding: 0, resource: goboBuffer },
            { binding: 1, resource: goboView },
            { binding: 2, resource: goboSampler },
            { binding: 3, resource: { buffer: uniform } },
            { binding: 4, resource: colorView },
            { binding: 5, resource: depthView },
          ],
        });
      }
      drawOverlay = renderer.prepareOverlay(prepared, scene, camera, dust, {
        id: isNoir ? `ambient-dust:noir_comic` : `ambient-dust`,
        kind: `color`,
        outputs: [{ name: `output`, type: `vec4f` }],
        write: isNoir ? DUST_NOIR : DUST,
        sceneHook: {
          wgsl: isNoir ? PRESENT_NOIR : PRESENT,
          layout: this.overlayLayout,
          bindGroup: this.overlayGroup,
        },
      });
    }
    renderer.fullscreen(null, {
      id: isNoir ? `ambient-present:noir_comic` : `ambient-present`,
      fragment: isNoir ? FULLSCREEN_NOIR : FULLSCREEN,
      bindings: [goboBuffer.buffer, goboView, goboSampler, uniform, colorView, depthView],
      drawOverlay,
    });
  }

  dispose() {
    this.block.destroy();
  }
}
