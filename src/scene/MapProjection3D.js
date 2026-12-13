import {
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DataTexture,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Shape,
  TubeGeometry,
  Vector2,
  Vector3,
  Vector4,
  uniform,
} from "../engine/index.js";
import { loadTexture } from "../engine/texture.js";
import { gsap, prefersReducedMotion, whenMotion } from "../shared/motion.js";
import { playSound } from "../features/audio/audioEngine.js";

const FLOOR_ROT_X = -Math.PI / 2;
const CLOTH_SEGMENTS_X = 36;
const CLOTH_SEGMENTS_Y = 28;
const CLOTH_PLANE = new PlaneGeometry(1, 1, CLOTH_SEGMENTS_X, CLOTH_SEGMENTS_Y);
const FRAME_CLEARANCE_Y = 0.056;
const SCREEN_WIDTH_COVERAGE = 0.962;
const SCREEN_HEIGHT_COVERAGE = 0.908;
const SCREEN_TOP_EDGE_RATIO = 0.476;
export const PARKED_DEPLOY = 0.012;
export const HOVER_DEPLOY = 0.045;
export const SCREEN_LATCH_THRESHOLDS = Object.freeze({
  openFromParked: 0.3,
  retractToParked: 0.22,
  toHover: 0.72,
  toDeploy: 0.58,
});

const PBR_MAP_URLS = Object.freeze({
  cloth: {
    diffuse: "/textures/surfaces/rough_linen/diff-1k.webp",
    normal: "/textures/surfaces/rough_linen/nor_gl-1k.webp",
    roughness: "/textures/surfaces/rough_linen/rough-1k.webp",
  },
  darkMetal: {
    diffuse: "/textures/surfaces/brushed_steel/diff-1k.webp",
    normal: "/textures/surfaces/brushed_steel/nor_gl-1k.webp",
    roughness: "/textures/surfaces/brushed_steel/rough-1k.webp",
  },
  brass: {
    diffuse: "/textures/surfaces/brass_gold/diff-1k.webp",
    normal: "/textures/surfaces/brass_gold/nor_gl-1k.webp",
    roughness: "/textures/surfaces/brass_gold/rough-1k.webp",
  },
});

export const SCREEN_MASK_BORDERS = Object.freeze({
  left: 0.032,
  right: 0.032,
  top: 0.052,
  bottom: 0.038,
});

export function projectWorldPointToMapUv(
  worldX,
  worldZ,
  width,
  height,
  centerX = 0,
  centerZ = 0,
) {
  if (
    !Number.isFinite(worldX) ||
    !Number.isFinite(worldZ) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(centerX) ||
    !Number.isFinite(centerZ) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  const u = (worldX - centerX) / width + 0.5;
  const v = (worldZ - centerZ) / height + 0.5;
  const inside = u >= 0 && u <= 1 && v >= 0 && v <= 1;
  return { u, v, inside };
}

export function resolveMapProjectionSceneRules({
  terminalOsMode = false,
  routeActive = false,
  uiActive = true,
  uiInspect = false,
  mapProjectionState = { active: false, peek: false },
  projectionShouldBeVisible = false,
} = {}) {
  const active = Boolean(mapProjectionState?.active);
  const hovered = Boolean(active && mapProjectionState?.peek);
  const hideWell = Boolean(terminalOsMode);
  const baseFieldEnabled = Boolean(uiActive && !uiInspect && !terminalOsMode);
  const fieldEnabled = active && !hovered ? false : baseFieldEnabled;
  const mounted = Boolean(!terminalOsMode && !routeActive);
  const projectionVisible = Boolean(mounted || (!terminalOsMode && projectionShouldBeVisible));
  const sweepField = Boolean(routeActive);
  const sweepDice = Boolean(routeActive || (active && !hovered));
  return {
    hideWell,
    fieldEnabled,
    overlayOnlyCards: false,
    projectionVisible,
    mounted,
    sweepField,
    sweepDice,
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

let clothPlaceholders = null;
function getClothPlaceholders() {
  if (!clothPlaceholders) {
    const make = (rgba, srgb) => {
      const tex = new DataTexture(new Uint8Array(rgba), 1, 1);
      tex.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
      tex.wrapS = RepeatWrapping;
      tex.wrapT = RepeatWrapping;
      tex.magFilter = LinearFilter;
      tex.minFilter = LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    };
    clothPlaceholders = {
      diffuse: make([216, 211, 203, 255], true),
      roughness: make([214, 214, 214, 255], false),
      normal: make([128, 128, 255, 255], false),
    };
  }
  return clothPlaceholders;
}

const pbrSetPromises = new Map();
function loadScreenPbrSet(key, urls, repeatX = 1, repeatY = 1) {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return null;
  }
  const cacheKey = `${key}:${repeatX}:${repeatY}`;
  if (!pbrSetPromises.has(cacheKey)) {
    const promise = Promise.all([
      loadTexture(urls.diffuse),
      loadTexture(urls.normal),
      loadTexture(urls.roughness),
    ])
      .then(([diffuse, normal, roughness]) => {
        for (const tex of [diffuse, normal, roughness]) {
          tex.wrapS = RepeatWrapping;
          tex.wrapT = RepeatWrapping;
          tex.repeat.set(repeatX, repeatY);
          tex.anisotropy = 4;
          tex.colorSpace = NoColorSpace;
          tex.needsUpdate = true;
        }
        diffuse.colorSpace = SRGBColorSpace;
        return { diffuse, normal, roughness };
      })
      .catch(() => null);
    pbrSetPromises.set(cacheKey, promise);
  }
  return pbrSetPromises.get(cacheKey);
}

function createChamferedHousingGeometry() {
  const profile = new Shape();
  const hw = 0.5;
  const hh = 0.5;
  const bevelTop = 0.16;
  const bevelBottom = 0.1;
  profile.moveTo(-hw + bevelBottom, -hh);
  profile.lineTo(hw - bevelBottom, -hh);
  profile.lineTo(hw, -hh + bevelBottom);
  profile.lineTo(hw, hh - bevelTop);
  profile.lineTo(hw - bevelTop, hh);
  profile.lineTo(-hw + bevelTop, hh);
  profile.lineTo(-hw, hh - bevelTop);
  profile.lineTo(-hw, -hh + bevelBottom);
  profile.closePath();

  const geo = new ExtrudeGeometry(profile, {
    depth: 1,
    steps: 1,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createBracketCapGeometry() {
  const profile = new Shape();
  const hw = 0.5;
  const hh = 0.5;
  const ch = 0.14;
  profile.moveTo(-hw, -hh);
  profile.lineTo(hw, -hh);
  profile.lineTo(hw, hh - ch);
  profile.lineTo(hw - ch, hh);
  profile.lineTo(-hw + ch, hh);
  profile.lineTo(-hw, hh - ch);
  profile.closePath();

  const geo = new ExtrudeGeometry(profile, {
    depth: 1,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.045,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createTurnedEndCapGeometry() {
  const points = [
    new Vector2(0.001, -0.5),
    new Vector2(0.46, -0.5),
    new Vector2(0.5, -0.42),
    new Vector2(0.5, 0.2),
    new Vector2(0.42, 0.34),
    new Vector2(0.28, 0.45),
    new Vector2(0.001, 0.5),
  ];
  const geo = new LatheGeometry(points, 24);
  geo.computeVertexNormals();
  return geo;
}

function createTurnedCollarGeometry() {
  const points = [
    new Vector2(0.42, -0.5),
    new Vector2(0.52, -0.34),
    new Vector2(0.55, 0.0),
    new Vector2(0.52, 0.34),
    new Vector2(0.42, 0.5),
  ];
  const geo = new LatheGeometry(points, 24);
  geo.computeVertexNormals();
  return geo;
}

function createDomedRivetGeometry() {
  const points = [
    new Vector2(0.5, -0.5),
    new Vector2(0.5, -0.05),
    new Vector2(0.44, 0.25),
    new Vector2(0.26, 0.44),
    new Vector2(0.001, 0.5),
  ];
  const geo = new LatheGeometry(points, 20);
  geo.computeVertexNormals();
  return geo;
}

function createPullRingTubeGeometry() {
  const points = [];
  const segs = 28;
  const radiusX = 0.031;
  const radiusZ = 0.026;
  for (let i = 0; i < segs; i += 1) {
    const theta = (i / segs) * Math.PI * 2;
    const x = Math.cos(theta) * radiusX;
    // Subtle flat top D-ring shoulder where it meets the brass stem
    const rawZ = Math.sin(theta) * radiusZ;
    const z = rawZ < -radiusZ * 0.62 ? -radiusZ * 0.62 + (rawZ + radiusZ * 0.62) * 0.35 : rawZ;
    points.push(new Vector3(x, 0, z));
  }
  const curve = new CatmullRomCurve3(points, true);
  const geo = new TubeGeometry(curve, 36, 0.0052, 14, true);
  geo.computeVertexNormals();
  return geo;
}

const WHITE_SCREEN_VERTEX = `
  let deploy = clamp(material.uDeploy, 0.002, 1.0);
  let tTop = 1.0 - uv.y;
  positionLocal.y = 0.5 - tTop * deploy;
  v.screenUv = vec2f(uv.x, (1.0 - tTop) * deploy);
  v.clothT = tTop;

  let clampEnds = sin(tTop * 3.14159265);
  let sideSigned = (uv.x - 0.5) * 2.0;
  let sideDist = abs(sideSigned);
  let rollerRamp = max(0.0, 1.0 - tTop / 0.085);
  let rollerCurve = 0.0085 * rollerRamp * rollerRamp;
  let edgeCurlMask = smoothstep(0.76, 1.0, sideDist);
  let edgeCurl = edgeCurlMask * 0.0068 * clampEnds * deploy;
  let sag = -0.003 * clampEnds * (1.0 - sideDist * sideDist) * deploy;
  let tensionFold =
    (sin(uv.x * 13.0 + 0.4) * 0.0011 + sin(uv.x * 27.0 - 0.7) * 0.00055) *
    clampEnds *
    deploy;
  let settleWave =
    sin(tTop * 11.0 - material.uTime * 13.0) *
    0.0022 *
    material.uRipple *
    clampEnds;
  positionLocal.z = rollerCurve + edgeCurl + sag + tensionFold + settleWave;

  let dCurlDu =
    select(0.0, sign(sideSigned) * 0.036 * smoothstep(0.74, 0.98, sideDist), sideDist > 0.74) *
    clampEnds *
    deploy;
  let dSagDu = 0.012 * sideSigned * clampEnds * deploy;
  let dFoldDu =
    (cos(uv.x * 13.0 + 0.4) * 0.0143 + cos(uv.x * 27.0 - 0.7) * 0.01485) *
    clampEnds *
    deploy;
  let dzDu = dCurlDu + dSagDu + dFoldDu;

  let dRollerDt = select(0.0, -0.2 * rollerRamp, tTop < 0.085);
  let dClampDt = 3.14159265 * cos(tTop * 3.14159265);
  let dBodyDt = (edgeCurlMask * 0.0068 - 0.003 * (1.0 - sideDist * sideDist)) * dClampDt * deploy;
  let dRippleDt =
    cos(tTop * 11.0 - material.uTime * 13.0) *
    0.0242 *
    material.uRipple *
    clampEnds;
  let dzDt = dRollerDt + dBodyDt + dRippleDt;
  normalLocal = normalize(vec3f(-dzDu, dzDt / deploy, 1.0));
`;

const WHITE_SCREEN_WGSL = `
struct ScreenClothEval {
  albedo: vec3f,
  roughness: f32,
  projectedLight: vec3f,
  apertureMask: f32,
  lampPower: f32,
};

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

fn evalWhiteProjectionScreen(
  screenUv: vec2f,
  clothT: f32,
  worldPos: vec3f
) -> ScreenClothEval {
  let borders = material.uBorders;
  let uMin = borders.x;
  let uMax = 1.0 - borders.y;
  let vMin = borders.w;
  let vMax = 1.0 - borders.z;

  let apU = (screenUv.x - uMin) / max(0.01, uMax - uMin);
  let apV = (screenUv.y - vMin) / max(0.01, vMax - vMin);
  let apUv = clamp(vec2f(apU, apV), vec2f(0.0005), vec2f(0.9995));

  let edgeSoftX = 0.0028;
  let edgeSoftY = 0.0034;
  let inX = smoothstep(uMin - edgeSoftX, uMin + edgeSoftX, screenUv.x) *
    (1.0 - smoothstep(uMax - edgeSoftX, uMax + edgeSoftX, screenUv.x));
  let inY = smoothstep(vMin - edgeSoftY, vMin + edgeSoftY, screenUv.y) *
    (1.0 - smoothstep(vMax - edgeSoftY, vMax + edgeSoftY, screenUv.y));
  let apertureMask = clamp(inX * inY, 0.0, 1.0);

  // Fine heat-welded seam depression right along the black masking border edge
  let seamDistX = min(abs(screenUv.x - uMin), abs(screenUv.x - uMax));
  let seamDistY = min(abs(screenUv.y - vMin), abs(screenUv.y - vMax));
  let seamDist = min(seamDistX, seamDistY);
  let seamShade = 1.0 - (1.0 - smoothstep(0.0, 0.0075, seamDist)) * 0.19;

  // Poly Haven woven matte white linen canvas PBR diffuse + roughness maps (rigid cloth UV)
  let clothTexUv = screenUv * material.uSize * 1.55;
  let clothDiffSample = textureSample(clothDiff, clothDiff_sampler, clothTexUv).rgb;
  let clothRoughSample = textureSample(clothRough, clothRough_sampler, clothTexUv).y;
  let clothLuma = dot(clothDiffSample, vec3f(0.299, 0.587, 0.114));
  let clothDelta = clamp((clothLuma - 0.401) * 2.15, -0.14, 0.14);
  let weaveMod = 1.0 + clothDelta;

  // Physical overhang contact shadow under top metal cassette & hem crease above weighted bar
  let topHoodShadow = mix(0.42, 1.0, smoothstep(0.0, 0.092, clothT));
  let bottomHemShadow = mix(0.76, 1.0, smoothstep(1.0, 0.935, clothT));
  let hardwareAO = topHoodShadow * bottomHemShadow;

  // Gentle natural cloth tone variation toward outer edges
  let screenCenterDist = length((screenUv - vec2f(0.5)) * vec2f(1.0, 1.1));
  let clothEdgeTone = 1.0 - smoothstep(0.35, 0.85, screenCenterDist) * 0.065;

  let whiteCloth = vec3f(0.89, 0.875, 0.842) * weaveMod * clothEdgeTone * seamShade * hardwareAO;
  let blackMaskBorder = vec3f(0.022, 0.023, 0.027) * (1.0 + clothDelta * 1.6) * hardwareAO;
  let clothRoughness = mix(0.91, 0.84, apertureMask) * (0.88 + clothRoughSample * 0.22);

  // Optical projector throw onto the physical matte-white linen aperture (preserves real PBR light & shadows)
  let lamp = clamp(material.uLamp, 0.0, 1.0);
  let lampPower = smoothstep(0.0, 1.0, lamp);
  let focus = clamp(material.uFocus, 0.0, 1.0);
  let defocus = 1.0 - focus;
  let centered = (apUv - vec2f(0.5)) * 2.0;
  let radial = clamp(length(centered * vec2f(0.92, 0.98)), 0.0, 1.42);

  var litClothAlbedo = whiteCloth;
  var projectedLight = vec3f(0.0);
  if (lampPower > 0.001 && apertureMask > 0.001) {
    let caStrength = 0.00055 + 0.0018 * radial * radial + defocus * 0.0032;
    let caOffset = (apUv - vec2f(0.5)) * caStrength;
    let blurStep = select(0.0, defocus * 0.0028, defocus > 0.005);

    let sR = sampleMapSoft(clamp(apUv + caOffset, vec2f(0.001), vec2f(0.999)), blurStep);
    let sG = sampleMapSoft(apUv, blurStep);
    let sB = sampleMapSoft(clamp(apUv - caOffset, vec2f(0.001), vec2f(0.999)), blurStep);
    let mediaRgb = vec3f(sR.r, sG.g, sB.b) * sG.a;

    let warmupTint = mix(
      vec3f(1.09, 0.95, 0.80),
      vec3f(1.0, 0.992, 0.974),
      smoothstep(0.0, 0.72, lamp)
    );
    let hotspot = 1.0 + (1.0 - smoothstep(0.0, 0.95, radial)) * 0.045;
    let vignette = 1.0 - smoothstep(0.56, 1.42, radial) * material.uVignette;
    let lampStrength = clamp(material.uOpacity, 0.25, 1.0) * lampPower;
    // Drive PBR-lit linen reflectance with map color so directional light, normal-mapped weave & shadows shade the map
    let mappedCloth = whiteCloth * (mediaRgb * 0.93 + vec3f(0.045)) * warmupTint * vignette;
    litClothAlbedo = mix(whiteCloth, mappedCloth, lampStrength);
    // Subtle self-luminous projector beam boost keeps map legible even inside deep tree/room shadows
    let blackFloor = vec3f(0.008, 0.0075, 0.007) * lampPower;
    let opticalBeam = (mediaRgb * 0.94 + blackFloor) * warmupTint * hotspot * vignette;
    let clothResponse = vec3f(0.95, 0.935, 0.905) * weaveMod * seamShade * hardwareAO;
    let beamGain = material.uBrightness * lampStrength * 0.36;
    projectedLight = opticalBeam * clothResponse * beamGain * apertureMask;
  }

  let baseAlbedo = mix(blackMaskBorder, litClothAlbedo, apertureMask);

  // Very faint stray light spill on the inner lip of the black masking border when lamp is lit
  let borderSpill = (1.0 - apertureMask) * (1.0 - smoothstep(0.0, 0.012, seamDist)) * 0.006 * lampPower;
  projectedLight = projectedLight + vec3f(borderSpill, borderSpill * 0.97, borderSpill * 0.92);

  var result: ScreenClothEval;
  result.albedo = baseAlbedo;
  result.roughness = clamp(clothRoughness, 0.65, 0.96);
  result.projectedLight = projectedLight;
  result.apertureMask = apertureMask;
  result.lampPower = lampPower;
  return result;
}
`;

const WHITE_SCREEN_NORMAL = `
  {
    let clothNormUv = v.screenUv * material.uSize * 1.55;
    let mapN = textureSample(clothNormal, clothNormal_sampler, clothNormUv).xyz * 2.0 - vec3f(1.0);
    let q0 = dpdx(positionView);
    let q1 = dpdy(positionView);
    let st0 = dpdx(clothNormUv);
    let st1 = -dpdy(clothNormUv);
    let q1perp = cross(q1, normalView);
    let q0perp = cross(normalView, q0);
    let Tf = q1perp * st0.x + q0perp * st1.x;
    let Bf = q1perp * st0.y + q0perp * st1.y;
    let detF = max(dot(Tf, Tf), dot(Bf, Bf));
    let scaleF = select(inverseSqrt(detF), 0.0, detF == 0.0);
    let tangentView = Tf * scaleF * faceDirection;
    let bitangentView = Bf * scaleF * faceDirection;
    let clothNormScale = mix(0.88, 0.56, clamp(material.uLamp, 0.0, 1.0));
    let TBN = mat3x3f(tangentView, bitangentView, normalView);
    normalView = normalize(TBN * vec3f(mapN.xy * clothNormScale, mapN.z));
  }
`;

const WHITE_SCREEN_COLOR = `
  let screenEval = evalWhiteProjectionScreen(v.screenUv, v.clothT, positionWorld);
  diffuseColor = vec4f(screenEval.albedo, 1.0);
`;

const WHITE_SCREEN_SURFACE = `
  roughness = screenEval.roughness;
  metalness = 0.0;
`;

const WHITE_SCREEN_OUTPUT = `
  let roomAtten = mix(1.0, 0.72, screenEval.lampPower * screenEval.apertureMask);
  outputColor = vec4f(outputColor.rgb * roomAtten + screenEval.projectedLight, outputColor.a);
`;

function createWhiteScreenMaterial(initialTexture) {
  const material = new MeshStandardMaterial({
    color: "#e6e2d9",
    roughness: 0.84,
    metalness: 0.0,
  });
  material.transparent = false;
  material.depthTest = true;
  material.depthWrite = true;

  const uniforms = {
    uDeploy: uniform(0),
    uLamp: uniform(0),
    uFocus: uniform(1),
    uRipple: uniform(0),
    uTime: uniform(0),
    uOpacity: uniform(0.92),
    uBrightness: uniform(1.04),
    uVignette: uniform(0.16),
    uSize: uniform(new Vector2(2, 1.2)),
    uBorders: uniform(
      new Vector4(
        SCREEN_MASK_BORDERS.left,
        SCREEN_MASK_BORDERS.right,
        SCREEN_MASK_BORDERS.top,
        SCREEN_MASK_BORDERS.bottom,
      ),
    ),
  };

  material.projUniforms = uniforms;
  const clothFallback = getClothPlaceholders();
  material.hooks = {
    key: "pull-down-white-projection-screen-pbr",
    uniforms,
    varyings: {
      screenUv: "vec2f",
      clothT: "f32",
    },
    textures: {
      mapSlide: initialTexture,
      clothDiff: clothFallback.diffuse,
      clothRough: clothFallback.roughness,
      clothNormal: clothFallback.normal,
    },
    vertex: WHITE_SCREEN_VERTEX,
    functions: WHITE_SCREEN_WGSL,
    normal: WHITE_SCREEN_NORMAL,
    color: WHITE_SCREEN_COLOR,
    surface: WHITE_SCREEN_SURFACE,
    output: WHITE_SCREEN_OUTPUT,
  };
  Object.defineProperty(material, "mapSlide", {
    get: () => material.hooks.textures.mapSlide,
    set: (next) => {
      material.hooks.textures.mapSlide = next;
    },
  });
  return material;
}

function createDarkMetalMaterials() {
  const housing = new MeshStandardMaterial({
    color: new Color("#343a46"),
    roughness: 0.42,
    metalness: 0.82,
    envMapIntensity: 1.15,
  });
  const bevel = new MeshStandardMaterial({
    color: new Color("#475060"),
    roughness: 0.34,
    metalness: 0.85,
    envMapIntensity: 1.25,
  });
  const bracket = new MeshStandardMaterial({
    color: new Color("#20242c"),
    roughness: 0.38,
    metalness: 0.86,
    envMapIntensity: 1.1,
  });
  const slot = new MeshStandardMaterial({
    color: new Color("#08090b"),
    roughness: 0.92,
    metalness: 0.1,
  });
  const brass = new MeshStandardMaterial({
    color: new Color("#ddb568"),
    roughness: 0.3,
    metalness: 0.9,
    envMapIntensity: 1.35,
  });
  return { housing, bevel, bracket, slot, brass };
}

function enableShadows(mesh, cast = true, receive = true) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.frustumCulled = false;
  return mesh;
}

export class MapProjection3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.app = ctx.app;
    this.object = new Group();
    this.object.visible = true;
    this.elapsedTime = 0;
    this.mounted = true;
    this.pullBarHovered = false;
    this.hoverDeployTarget = HOVER_DEPLOY;
    this.screenDims = { width: 2, height: 1.2, topZ: -0.6, screenY: 0.18 };
    this.planeBounds = {
      floorY: 0.18,
      width: 1.872,
      height: 1.092,
      centerX: 0,
      centerZ: 0.0084,
      screenWidth: 2,
      screenHeight: 1.2,
      topZ: -0.6,
      deploy: PARKED_DEPLOY,
      lamp: 0,
    };
    this.pullBarBounds = {
      y: 0.18,
      z: -0.6,
      halfWidth: 1,
      halfDepth: 0.072,
      ringRadius: 0.092,
    };

    this.material = createWhiteScreenMaterial(getPlaceholderTexture());
    this.material.projUniforms.uDeploy.value = PARKED_DEPLOY;
    this.hardwareMaterials = createDarkMetalMaterials();
    this.hardwareGeometries = [];
    this.bindPbrTextures();

    this.mesh = new Mesh(CLOTH_PLANE, this.material);
    this.mesh.rotation.x = FLOOR_ROT_X;
    enableShadows(this.mesh, true, true);
    this.mesh.userData.projectMediaCoverage = 0;
    this.mesh.userData.projectMediaClean = 0;
    this.mesh.userData.projectMediaGoboRelease = 0;
    this.object.add(this.mesh);

    // Top dark brushed-metal roller cassette & mounting brackets
    this.cassetteGroup = new Group();
    const unitBox = new BoxGeometry(1, 1, 1);
    const unitCyl = new CylinderGeometry(0.5, 0.5, 1, 28);
    const housingGeo = createChamferedHousingGeometry();
    const bracketCapGeo = createBracketCapGeometry();
    const turnedCapGeo = createTurnedEndCapGeometry();
    const turnedCollarGeo = createTurnedCollarGeometry();
    const domedRivetGeo = createDomedRivetGeometry();
    const pullRingGeo = createPullRingTubeGeometry();
    this.hardwareGeometries.push(
      unitBox,
      unitCyl,
      housingGeo,
      bracketCapGeo,
      turnedCapGeo,
      turnedCollarGeo,
      domedRivetGeo,
      pullRingGeo,
    );

    this.cassetteBody = enableShadows(
      new Mesh(housingGeo, this.hardwareMaterials.housing),
    );
    this.cassetteTopRidge = enableShadows(
      new Mesh(unitBox, this.hardwareMaterials.bevel),
      false,
      true,
    );
    this.cassetteFrontLip = enableShadows(
      new Mesh(unitBox, this.hardwareMaterials.bracket),
    );
    this.cassetteSlot = enableShadows(
      new Mesh(unitBox, this.hardwareMaterials.slot),
      false,
      false,
    );
    this.cassetteLeftCap = enableShadows(
      new Mesh(bracketCapGeo, this.hardwareMaterials.bracket),
    );
    this.cassetteRightCap = enableShadows(
      new Mesh(bracketCapGeo, this.hardwareMaterials.bracket),
    );
    this.cassetteLeftRivet = enableShadows(
      new Mesh(domedRivetGeo, this.hardwareMaterials.brass),
      false,
      true,
    );
    this.cassetteRightRivet = enableShadows(
      new Mesh(domedRivetGeo, this.hardwareMaterials.brass),
      false,
      true,
    );
    this.cassetteGroup.add(
      this.cassetteBody,
      this.cassetteTopRidge,
      this.cassetteFrontLip,
      this.cassetteSlot,
      this.cassetteLeftCap,
      this.cassetteRightCap,
      this.cassetteLeftRivet,
      this.cassetteRightRivet,
    );
    this.object.add(this.cassetteGroup);

    // Bottom weighted dark-metal dowel bar + brass collar accents + center pull-ring
    this.bottomBarGroup = new Group();
    this.barRod = enableShadows(
      new Mesh(unitCyl, this.hardwareMaterials.housing),
    );
    this.barRod.rotation.z = Math.PI / 2;
    this.barClothClamp = enableShadows(
      new Mesh(unitBox, this.hardwareMaterials.bracket),
    );
    this.barLeftCap = enableShadows(
      new Mesh(turnedCapGeo, this.hardwareMaterials.bracket),
    );
    this.barLeftCap.rotation.z = Math.PI / 2;
    this.barRightCap = enableShadows(
      new Mesh(turnedCapGeo, this.hardwareMaterials.bracket),
    );
    this.barRightCap.rotation.z = -Math.PI / 2;
    this.barLeftCollar = enableShadows(
      new Mesh(turnedCollarGeo, this.hardwareMaterials.brass),
      false,
      true,
    );
    this.barLeftCollar.rotation.z = Math.PI / 2;
    this.barRightCollar = enableShadows(
      new Mesh(turnedCollarGeo, this.hardwareMaterials.brass),
      false,
      true,
    );
    this.barRightCollar.rotation.z = Math.PI / 2;
    this.pullClamp = enableShadows(
      new Mesh(housingGeo, this.hardwareMaterials.bracket),
    );
    this.pullStem = enableShadows(
      new Mesh(turnedCollarGeo, this.hardwareMaterials.brass),
      true,
      true,
    );
    this.pullStem.rotation.x = Math.PI / 2;
    this.pullRing = enableShadows(
      new Mesh(pullRingGeo, this.hardwareMaterials.brass),
    );
    this.bottomBarGroup.add(
      this.barRod,
      this.barClothClamp,
      this.barLeftCap,
      this.barRightCap,
      this.barLeftCollar,
      this.barRightCollar,
      this.pullClamp,
      this.pullStem,
      this.pullRing,
    );
    this.object.add(this.bottomBarGroup);

    this.active = false;
    this.peek = false;
    this.manualDragging = false;
    this.sourceCanvas = null;
    this.canvasTexture = null;
    this.sequenceTimeline = null;
    this.deployTween = null;
    this.lampTween = null;
    this.focusTween = null;
    this.rippleTween = null;
    this.opacityTween = null;
    this.disposed = false;

    this.cleanups = [
      ctx.counter.subscribe(() => this.layout()),
      ctx.app.stores.size.subscribe(() => this.layout()),
      ctx.app.onFrame((_, dt) => this.frame(dt), -0.45),
    ];
    this.layout();
  }

  bindPbrTextures() {
    const applyToMat = (mat, set, normalScale = 0.25) => {
      if (!set || !mat || this.disposed) return;
      mat.map = set.diffuse;
      mat.roughnessMap = set.roughness;
      mat.normalMap = set.normal;
      mat.normalScale.set(normalScale, normalScale);
      mat.needsUpdate = true;
    };
    const clothPromise = loadScreenPbrSet("cloth", PBR_MAP_URLS.cloth, 1, 1);
    clothPromise?.then((set) => {
      if (!set || this.disposed) return;
      this.material.hooks.textures.clothDiff = set.diffuse;
      this.material.hooks.textures.clothRough = set.roughness;
      this.material.hooks.textures.clothNormal = set.normal;
      this.material.needsUpdate = true;
      this.app.invalidate();
    });
    const metalPromise = loadScreenPbrSet("darkMetal", PBR_MAP_URLS.darkMetal, 4, 1);
    metalPromise?.then((set) => {
      if (!set || this.disposed) return;
      applyToMat(this.hardwareMaterials.housing, set, 0.28);
      applyToMat(this.hardwareMaterials.bevel, set, 0.22);
      applyToMat(this.hardwareMaterials.bracket, set, 0.24);
      this.app.invalidate();
    });
    const brassPromise = loadScreenPbrSet("brass", PBR_MAP_URLS.brass, 2, 2);
    brassPromise?.then((set) => {
      if (!set || this.disposed) return;
      applyToMat(this.hardwareMaterials.brass, set, 0.22);
      this.app.invalidate();
    });
  }

  isReducedMotion() {
    return Boolean(this.ctx.scene?.motionPreference?.matches ?? prefersReducedMotion());
  }

  getPlaneBounds() {
    const uniforms = this.material.projUniforms;
    this.planeBounds.deploy = uniforms.uDeploy.value;
    this.planeBounds.lamp = uniforms.uLamp.value;
    return this.planeBounds;
  }

  getPullBarBounds() {
    return this.pullBarBounds;
  }

  getDeployProgress() {
    return this.material.projUniforms.uDeploy.value;
  }

  isLampLit() {
    return this.material.projUniforms.uLamp.value > 0.2;
  }

  shouldBeVisible() {
    const u = this.material.projUniforms;
    return Boolean(
      this.mounted ||
        this.active ||
        this.isAnimating() ||
        u.uDeploy.value > PARKED_DEPLOY + 0.005 ||
        u.uLamp.value > 0.005,
    );
  }

  setMounted(mounted) {
    const next = Boolean(mounted);
    if (this.mounted === next) return;
    this.mounted = next;
    this.object.visible = this.shouldBeVisible();
    this.app.invalidate();
  }

  setPullBarHovered(hovered) {
    const next = Boolean(hovered);
    if (this.pullBarHovered === next) return;
    this.pullBarHovered = next;
    this.syncHardwarePositions();
    this.app.invalidate();
  }

  refreshSurfaceTexture() {
    // Matte-white projection cloth uses its own woven fiberglass micro-relief rather than tabletop tray normals.
  }

  syncHardwarePositions() {
    const { width, height, topZ, screenY } = this.screenDims;
    const deploy = Math.max(0, Math.min(1, this.material.projUniforms.uDeploy.value));
    const hoverNudge =
      this.pullBarHovered && !this.manualDragging && deploy < 0.08 ? 0.014 : 0;
    const barZ = topZ + deploy * height + hoverNudge;
    this.bottomBarGroup.position.set(0, screenY + 0.003, barZ);
    this.bottomBarGroup.visible = this.mounted || this.active || deploy > 0.015;
    this.mesh.visible = deploy > PARKED_DEPLOY + 0.004;
    this.pullBarBounds.y = screenY + 0.003;
    this.pullBarBounds.z = barZ;
    this.pullBarBounds.halfWidth = width * 0.5 + 0.04;
  }

  layout() {
    const { layout } = this.ctx.counter.get();
    if (!layout) return;
    // Mount roller cassette & cloth cleanly ABOVE the entire outer wooden frame
    const frameTopY =
      (layout.thickness ?? 0.055) +
      Math.max(layout.bevelThickness ?? 0.04, layout.indentDepth ?? 0.059) +
      0.01;
    const screenY = frameTopY + FRAME_CLEARANCE_Y;
    const camHeight = this.ctx.controls?.camera?.height ?? 6.4;
    const frustumScale = Math.max(0.5, (camHeight - screenY) / Math.max(camHeight, 1));
    const viewW = (layout.view?.width ?? layout.indentWidth * 1.12) * frustumScale;
    const viewH = (layout.view?.height ?? layout.indentHeight * 1.12) * frustumScale;

    const screenW = Math.max(
      layout.indentWidth * frustumScale + 0.04,
      viewW * SCREEN_WIDTH_COVERAGE,
    );
    const screenH = Math.max(
      layout.indentHeight * frustumScale + 0.015,
      viewH * SCREEN_HEIGHT_COVERAGE,
    );
    const topZ = -viewH * SCREEN_TOP_EDGE_RATIO;
    const screenCenterZ = topZ + screenH * 0.5;
    this.screenDims = { width: screenW, height: screenH, topZ, screenY };

    const apertureW =
      screenW * (1 - SCREEN_MASK_BORDERS.left - SCREEN_MASK_BORDERS.right);
    const apertureH =
      screenH * (1 - SCREEN_MASK_BORDERS.top - SCREEN_MASK_BORDERS.bottom);
    const apertureCenterZ =
      screenCenterZ +
      screenH * (SCREEN_MASK_BORDERS.top - SCREEN_MASK_BORDERS.bottom) * 0.5;

    this.planeBounds = {
      floorY: screenY,
      width: apertureW,
      height: apertureH,
      centerX: 0,
      centerZ: apertureCenterZ,
      screenWidth: screenW,
      screenHeight: screenH,
      topZ,
      deploy: this.material.projUniforms.uDeploy.value,
      lamp: this.material.projUniforms.uLamp.value,
    };

    this.mesh.position.set(0, screenY, screenCenterZ);
    this.mesh.scale.set(screenW, screenH, 1);
    this.material.projUniforms.uSize.value.set(screenW, screenH);

    // Position dark brushed-metal roller cassette along upper -Z rim of recessed tray
    const cassetteW = screenW + 0.056;
    const cassetteH = 0.034;
    const cassetteD = 0.062;
    const capW = 0.034;
    this.cassetteGroup.position.set(0, screenY + 0.015, topZ - cassetteD * 0.38);
    this.cassetteBody.scale.set(cassetteW, cassetteH, cassetteD);
    this.cassetteBody.position.set(0, 0, 0);
    this.cassetteTopRidge.scale.set(cassetteW - 0.012, 0.005, cassetteD * 0.42);
    this.cassetteTopRidge.position.set(0, cassetteH * 0.5 + 0.001, -0.004);
    this.cassetteFrontLip.scale.set(cassetteW - 0.008, 0.011, 0.013);
    this.cassetteFrontLip.position.set(0, -0.007, cassetteD * 0.5 + 0.002);
    this.cassetteSlot.scale.set(screenW + 0.006, 0.005, 0.014);
    this.cassetteSlot.position.set(0, -cassetteH * 0.45, cassetteD * 0.34);
    this.cassetteLeftCap.scale.set(capW, cassetteH + 0.008, cassetteD + 0.012);
    this.cassetteLeftCap.position.set(-cassetteW * 0.5 - capW * 0.32, 0, 0);
    this.cassetteRightCap.scale.set(capW, cassetteH + 0.008, cassetteD + 0.012);
    this.cassetteRightCap.position.set(cassetteW * 0.5 + capW * 0.32, 0, 0);
    this.cassetteLeftRivet.scale.set(0.011, 0.0045, 0.011);
    this.cassetteLeftRivet.position.set(
      -cassetteW * 0.5 - capW * 0.32,
      (cassetteH + 0.008) * 0.5 + 0.001,
      0,
    );
    this.cassetteRightRivet.scale.set(0.011, 0.0045, 0.011);
    this.cassetteRightRivet.position.set(
      cassetteW * 0.5 + capW * 0.32,
      (cassetteH + 0.008) * 0.5 + 0.001,
      0,
    );

    // Size weighted bottom dark-metal dowel bar + brass accents + centered pull-ring
    const rodW = screenW + 0.032;
    const endCapLen = 0.034;
    const rodDia = 0.025;
    this.barRod.scale.set(rodDia, rodW, rodDia);
    this.barClothClamp.scale.set(screenW + 0.008, 0.009, 0.016);
    this.barClothClamp.position.set(0, 0.0055, -0.008);
    this.barLeftCap.scale.set(rodDia + 0.005, endCapLen, rodDia + 0.005);
    this.barLeftCap.position.set(-rodW * 0.5 - endCapLen * 0.42, 0, 0);
    this.barRightCap.scale.set(rodDia + 0.005, endCapLen, rodDia + 0.005);
    this.barRightCap.position.set(rodW * 0.5 + endCapLen * 0.42, 0, 0);
    this.barLeftCollar.scale.set(rodDia + 0.007, 0.009, rodDia + 0.007);
    this.barLeftCollar.position.set(-rodW * 0.5 + 0.004, 0, 0);
    this.barRightCollar.scale.set(rodDia + 0.007, 0.009, rodDia + 0.007);
    this.barRightCollar.position.set(rodW * 0.5 - 0.004, 0, 0);
    this.pullClamp.scale.set(0.064, 0.02, 0.034);
    this.pullClamp.position.set(0, 0.001, 0.005);
    this.pullStem.scale.set(0.014, 0.019, 0.014);
    this.pullStem.position.set(0, 0.001, 0.02);
    this.pullRing.position.set(0, 0.001, 0.043);
    this.pullBarBounds.ringRadius = 0.092;
    this.pullBarBounds.halfDepth = 0.076;

    this.syncHardwarePositions();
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

  killMotionTweens() {
    this.sequenceTimeline?.kill?.();
    this.sequenceTimeline = null;
    this.deployTween?.kill?.();
    this.deployTween = null;
    this.lampTween?.kill?.();
    this.lampTween = null;
    this.focusTween?.kill?.();
    this.focusTween = null;
    this.rippleTween?.kill?.();
    this.rippleTween = null;
  }

  setManualPullDeploy(deployRatio) {
    if (this.disposed || (!this.mounted && !this.active)) return;
    this.object.visible = true;
    this.manualDragging = true;
    this.killMotionTweens();
    const clamped = Math.max(
      PARKED_DEPLOY,
      Math.min(1, Number(deployRatio) || PARKED_DEPLOY),
    );
    const uniforms = this.material.projUniforms;
    uniforms.uDeploy.value = clamped;
    uniforms.uLamp.value = clamped >= 0.94 ? (clamped - 0.94) / 0.06 : 0;
    uniforms.uRipple.value = 0;
    this.syncHardwarePositions();
    this.app.invalidate();
  }

  releaseManualPull(shouldHover = false, hoverDeploy = null) {
    if (this.disposed || !this.active) return;
    this.manualDragging = false;
    this.setState({
      active: true,
      peek: Boolean(shouldHover),
      hoverDeploy,
      opacity: this.material.projUniforms.uOpacity.value,
    });
  }

  setState({
    active = false,
    opacity = 0.92,
    peek = false,
    hoverDeploy = null,
    immediate = false,
  } = {}) {
    if (this.disposed) return;
    const nextActive = Boolean(active);
    const nextPeek = Boolean(peek);
    const wasActive = this.active;
    const wasPeek = this.peek;
    this.active = nextActive;
    this.peek = nextActive && nextPeek;
    this.manualDragging = false;
    if (nextPeek) {
      const desiredHover = Number.isFinite(hoverDeploy)
        ? Math.max(HOVER_DEPLOY, Math.min(0.75, Number(hoverDeploy)))
        : wasPeek
          ? this.hoverDeployTarget
          : HOVER_DEPLOY;
      this.hoverDeployTarget = desiredHover;
    } else if (!nextActive) {
      this.hoverDeployTarget = HOVER_DEPLOY;
    }
    const instant = Boolean(immediate || this.isReducedMotion());

    const uniforms = this.material.projUniforms;
    const clampedOpacity = Math.max(0.25, Math.min(1, Number(opacity) || 0.92));

    this.opacityTween?.kill?.();
    if (instant) {
      uniforms.uOpacity.value = clampedOpacity;
    } else {
      this.opacityTween = gsap.to(uniforms.uOpacity, {
        value: clampedOpacity,
        duration: whenMotion(0.2),
        ease: "power2.out",
        onUpdate: () => this.app.invalidate(),
      });
    }

    if (nextActive && !wasActive) {
      this.layout();
      this.object.visible = true;
      this.markDirty();
      this.killMotionTweens();
      const targetDeploy = nextPeek ? this.hoverDeployTarget : 1;
      const remaining = Math.max(0.08, Math.abs(targetDeploy - uniforms.uDeploy.value));
      if (!immediate) {
        playSound("scene.transition", { volume: 0.17 });
      }
      if (instant) {
        uniforms.uDeploy.value = targetDeploy;
        uniforms.uLamp.value = nextPeek ? 0 : 1;
        uniforms.uFocus.value = 1;
        uniforms.uRipple.value = 0;
        this.syncHardwarePositions();
      } else {
        uniforms.uLamp.value = 0;
        uniforms.uFocus.value = 0.56;
        uniforms.uRipple.value = 0;
        const deployDur = whenMotion(Math.max(0.2, 0.56 * remaining));
        const lampDur = whenMotion(0.3);
        const rippleDur = whenMotion(0.28);
        const tl = gsap.timeline({
          onComplete: () => {
            if (this.sequenceTimeline === tl) this.sequenceTimeline = null;
          },
        });
        this.sequenceTimeline = tl;
        tl.to(
          uniforms.uDeploy,
          {
            value: targetDeploy,
            duration: deployDur,
            ease: "power2.out",
            onUpdate: () => {
              this.syncHardwarePositions();
              this.app.invalidate();
            },
          },
          0,
        );
        tl.call(
          () => {
            uniforms.uRipple.value = 0.72;
            if (!immediate) {
              playSound("polaroid.dock", { volume: 0.16, rate: 0.92 });
            }
          },
          null,
          Math.max(0, deployDur - 0.04),
        );
        tl.to(
          uniforms.uRipple,
          {
            value: 0,
            duration: rippleDur,
            ease: "power2.out",
            onUpdate: () => this.app.invalidate(),
          },
          Math.max(0, deployDur - 0.04),
        );
        if (!nextPeek) {
          // Pull down completely first, THEN ignite projector lamp
          tl.call(
            () => {
              if (!immediate && this.active && !this.peek) {
                playSound("camera.shutter", { volume: 0.2 });
              }
            },
            null,
            deployDur + 0.06,
          );
          tl.to(
            uniforms.uLamp,
            {
              value: 1,
              duration: lampDur,
              ease: "power2.out",
              onUpdate: () => this.app.invalidate(),
            },
            deployDur + 0.06,
          );
          tl.to(
            uniforms.uFocus,
            {
              value: 1,
              duration: whenMotion(0.24),
              ease: "power2.out",
              onUpdate: () => this.app.invalidate(),
            },
            deployDur + 0.06,
          );
        }
      }
    } else if (
      nextActive &&
      wasActive &&
      (nextPeek !== wasPeek ||
        Math.abs(uniforms.uDeploy.value - (nextPeek ? this.hoverDeployTarget : 1)) > 0.015 ||
        Math.abs(uniforms.uLamp.value - (nextPeek ? 0 : 1)) > 0.015)
    ) {
      this.killMotionTweens();
      this.object.visible = true;
      if (nextPeek) {
        // Physical ratchet latch-hover: cut lamp and hold screen at chosen hover position
        const targetHover = this.hoverDeployTarget;
        if (instant) {
          uniforms.uLamp.value = 0;
          uniforms.uDeploy.value = targetHover;
          uniforms.uRipple.value = 0;
          this.syncHardwarePositions();
        } else {
          const tl = gsap.timeline({
            onComplete: () => {
              if (this.sequenceTimeline === tl) this.sequenceTimeline = null;
            },
          });
          this.sequenceTimeline = tl;
          tl.to(
            uniforms.uLamp,
            {
              value: 0,
              duration: whenMotion(0.11),
              ease: "power2.in",
              onUpdate: () => this.app.invalidate(),
            },
            0,
          );
          tl.to(
            uniforms.uDeploy,
            {
              value: targetHover,
              duration: whenMotion(0.24),
              ease: "power2.out",
              onUpdate: () => {
                this.syncHardwarePositions();
                this.app.invalidate();
              },
            },
            0.03,
          );
          if (!immediate && !wasPeek) {
            tl.call(
              () => {
                playSound("polaroid.dock", { volume: 0.14, rate: 1.18 });
              },
              null,
              whenMotion(0.22),
            );
          }
        }
      } else {
        // Return from peek: roll back down smoothly, then re-ignite projector lamp
        if (instant) {
          uniforms.uDeploy.value = 1;
          uniforms.uLamp.value = 1;
          uniforms.uFocus.value = 1;
          uniforms.uRipple.value = 0;
          this.syncHardwarePositions();
        } else {
          const returnDur = whenMotion(0.32);
          const tl = gsap.timeline({
            onComplete: () => {
              if (this.sequenceTimeline === tl) this.sequenceTimeline = null;
            },
          });
          this.sequenceTimeline = tl;
          tl.to(
            uniforms.uDeploy,
            {
              value: 1,
              duration: returnDur,
              ease: "power3.out",
              onUpdate: () => {
                this.syncHardwarePositions();
                this.app.invalidate();
              },
            },
            0,
          );
          tl.to(
            uniforms.uLamp,
            {
              value: 1,
              duration: whenMotion(0.22),
              ease: "power2.out",
              onUpdate: () => this.app.invalidate(),
            },
            Math.max(0, returnDur - 0.04),
          );
          tl.to(
            uniforms.uFocus,
            {
              value: 1,
              duration: whenMotion(0.2),
              ease: "power2.out",
              onUpdate: () => this.app.invalidate(),
            },
            Math.max(0, returnDur - 0.04),
          );
        }
      }
    } else if (
      !nextActive &&
      (wasActive ||
        uniforms.uDeploy.value > PARKED_DEPLOY + 0.005 ||
        uniforms.uLamp.value > 0.005)
    ) {
      this.killMotionTweens();
      if (!immediate && wasActive) {
        playSound("ui.close", { volume: 0.2 });
      }
      if (instant) {
        uniforms.uLamp.value = 0;
        uniforms.uDeploy.value = PARKED_DEPLOY;
        uniforms.uRipple.value = 0;
        this.syncHardwarePositions();
        this.object.visible = this.mounted;
      } else {
        // Close: cut projector lamp FIRST, then roll screen up into dark-metal cassette
        const remaining = Math.max(0.15, uniforms.uDeploy.value - PARKED_DEPLOY);
        const lampOffDur = whenMotion(0.14);
        const rollUpDur = whenMotion(Math.max(0.2, 0.36 * remaining));
        const tl = gsap.timeline({
          onComplete: () => {
            if (this.sequenceTimeline === tl) this.sequenceTimeline = null;
            if (!this.active) {
              this.object.visible = this.mounted;
              this.app.invalidate();
            }
          },
        });
        this.sequenceTimeline = tl;
        tl.to(
          uniforms.uLamp,
          {
            value: 0,
            duration: lampOffDur,
            ease: "power2.in",
            onUpdate: () => this.app.invalidate(),
          },
          0,
        );
        tl.to(
          uniforms.uDeploy,
          {
            value: PARKED_DEPLOY,
            duration: rollUpDur,
            ease: "power2.inOut",
            onUpdate: () => {
              this.syncHardwarePositions();
              this.app.invalidate();
            },
          },
          lampOffDur * 0.7,
        );
      }
    } else if (!nextActive && !this.sequenceTimeline) {
      uniforms.uLamp.value = 0;
      uniforms.uDeploy.value = PARKED_DEPLOY;
      uniforms.uRipple.value = 0;
      this.syncHardwarePositions();
      this.object.visible = this.mounted;
    }
    this.app.invalidate();
  }

  frame(dt = 0.016) {
    if (!this.object.visible) {
      this.mesh.userData.projectMediaCoverage = 0;
      this.mesh.userData.projectMediaClean = 0;
      this.mesh.userData.projectMediaGoboRelease = 0;
      return;
    }
    if (!this.isReducedMotion()) {
      const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.05) : 0.016;
      this.elapsedTime += safeDt;
      this.material.projUniforms.uTime.value = this.elapsedTime;
    }
    const lamp = this.material.projUniforms.uLamp.value;
    // Keep projectMediaCoverage = 0 so opaque white screen participates cleanly in canCacheAmbient() without forced bloom
    this.mesh.userData.projectMediaCoverage = 0;
    this.mesh.userData.projectMediaClean = 0;
    this.mesh.userData.projectMediaGoboRelease = lamp * 0.24;
  }

  isVisible() {
    const u = this.material.projUniforms;
    return Boolean(this.object.visible && (u.uDeploy.value > 0.005 || u.uLamp.value > 0.005));
  }

  isAnimating() {
    return Boolean(
      this.sequenceTimeline?.isActive?.() ||
        this.deployTween?.isActive?.() ||
        this.lampTween?.isActive?.() ||
        this.focusTween?.isActive?.() ||
        this.rippleTween?.isActive?.() ||
        this.opacityTween?.isActive?.() ||
        this.manualDragging,
    );
  }

  dispose() {
    this.disposed = true;
    this.active = false;
    this.peek = false;
    this.manualDragging = false;
    this.object.visible = false;
    this.killMotionTweens();
    this.opacityTween?.kill?.();
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    if (this.canvasTexture) {
      this.canvasTexture.dispose();
      this.canvasTexture = null;
    }
    this.material.dispose();
    Object.values(this.hardwareMaterials).forEach((mat) => mat.dispose());
    this.hardwareGeometries.forEach((geo) => geo.dispose());
    this.hardwareGeometries = [];
    this.object.removeFromParent();
  }
}
