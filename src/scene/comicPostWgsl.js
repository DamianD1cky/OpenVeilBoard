export const DEFAULT_COMIC_PARAMS = Object.freeze([4.0, 5.0, 0.035, 0.85]);

export function comicDepthBindingWgsl(
  group,
  binding,
  depthVar = "sceneDepth",
  samples = 1,
) {
  const depthType =
    samples > 1 ? "texture_depth_multisampled_2d" : "texture_depth_2d";
  return `@group(${group}) @binding(${binding}) var ${depthVar}: ${depthType};`;
}

export function comicPostWgsl({ depthVar = "sceneDepth", samples = 1 } = {}) {
  const loadArg = samples > 1 ? "0" : "0";
  return `
fn comicLinearDepth(depth: f32, planes: vec2f) -> f32 {
  let nearPlane = max(planes.x, 0.001);
  let farPlane = max(planes.y, nearPlane + 0.01);
  return (nearPlane * farPlane) / max(farPlane - clamp(depth, 0.0, 1.0) * (farPlane - nearPlane), 0.0001);
}

fn comicSampleDepth(coord: vec2i) -> f32 {
  let dims = vec2i(textureDimensions(${depthVar}));
  let clamped = clamp(coord, vec2i(0, 0), max(dims - vec2i(1, 1), vec2i(0, 0)));
  return textureLoad(${depthVar}, clamped, ${loadArg});
}

fn comicDepthInkEdge(pixel: vec2i, planes: vec2f, comicParams: vec4f) -> f32 {
  let d00 = comicLinearDepth(comicSampleDepth(pixel), planes);
  let d10 = comicLinearDepth(comicSampleDepth(pixel + vec2i(1, 0)), planes);
  let d01 = comicLinearDepth(comicSampleDepth(pixel + vec2i(0, 1)), planes);
  let d11 = comicLinearDepth(comicSampleDepth(pixel + vec2i(1, 1)), planes);
  let baseDepth = max(min(min(d00, d10), min(d01, d11)), 0.05);
  let gx = (d00 - d11) / baseDepth;
  let gy = (d10 - d01) / baseDepth;
  let grad = sqrt(gx * gx + gy * gy);
  let threshold = max(comicParams.z, 0.002);
  let edge = smoothstep(threshold, threshold * 2.4, grad);
  return clamp(edge * comicParams.w, 0.0, 1.0);
}

fn comicCelHalftone(linearRgb: vec3f, exposure: f32, pixel: vec2f, comicParams: vec4f) -> vec3f {
  let filmic = acesFilmicToneMapping(linearRgb, exposure);
  let luma = luminance(filmic);
  let steps = max(comicParams.x, 2.0);
  let stepped = floor(luma * steps + 0.35) / steps;
  let shadowWeight = 1.0 - smoothstep(0.55, 0.92, luma);
  let celLuma = mix(luma, stepped, 0.58 * shadowWeight);
  let scale = celLuma / max(luma, 0.0001);
  var graded = clamp(filmic * select(1.0, scale, luma > 0.0001), vec3f(0.0), vec3f(1.0));

  let cellSize = max(comicParams.y, 2.0);
  let rot = vec2f(
    (pixel.x + pixel.y) * 0.70710678,
    (pixel.y - pixel.x) * 0.70710678,
  ) / cellSize;
  let cell = fract(rot) - vec2f(0.5);
  let dist = length(cell);
  let darkness = clamp(1.0 - celLuma * 1.45, 0.0, 1.0);
  let dotRadius = darkness * 0.44;
  let dotMask = 1.0 - smoothstep(dotRadius - 0.07, dotRadius + 0.07, dist);
  let shadowZone = (1.0 - smoothstep(0.08, 0.56, celLuma)) * smoothstep(0.02, 0.14, celLuma);
  let inkRgb = vec3f(0.045, 0.052, 0.072);
  graded = mix(graded, inkRgb, dotMask * shadowZone * 0.34);
  return sRGBTransferOETF(clamp(graded, vec3f(0.0), vec3f(1.0)));
}

fn comicApplyNoirPass(linearRgb: vec3f, exposure: f32, pixel: vec2i, planes: vec2f, comicParams: vec4f) -> vec3f {
  let styled = comicCelHalftone(linearRgb, exposure, vec2f(pixel), comicParams);
  let ink = comicDepthInkEdge(pixel, planes, comicParams);
  let inkSrgb = vec3f(0.06, 0.07, 0.095);
  return mix(styled, inkSrgb, ink);
}
`;
}
