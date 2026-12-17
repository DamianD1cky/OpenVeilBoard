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
const SCREEN_HEIGHT_COVERAGE = 0.935;
const SCREEN_TOP_EDGE_RATIO = 0.502;
export const PARKED_DEPLOY = 0.004;
export const HOVER_DEPLOY = 0.045;
export const SCREEN_LATCH_THRESHOLDS = Object.freeze({
  retractToParked: 0.2,
  openFromParked: 0.72,
  toHover: 0.76,
  toDeploy: 0.74,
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
  left: 0.016,
  right: 0.016,
  top: 0.016,
  bottom: 0.018,
});

export const HUD_MARGIN_LIMITS = Object.freeze({
  left: 0.55,
  right: 0.55,
  top: 0.28,
  bottom: 0.32,
});

export function normalizeHudMargins(margins = {}) {
  const clampEdge = (value, max) => {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.min(max, num);
  };
  return {
    left: clampEdge(margins?.left, HUD_MARGIN_LIMITS.left),
    right: clampEdge(margins?.right, HUD_MARGIN_LIMITS.right),
    top: clampEdge(margins?.top, HUD_MARGIN_LIMITS.top),
    bottom: clampEdge(margins?.bottom, HUD_MARGIN_LIMITS.bottom),
  };
}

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

export function projectWorldPointToScrolledMapUv(worldX, worldZ, bounds) {
  if (!bounds) return null;
  const deploy = Number.isFinite(bounds.deploy) ? bounds.deploy : 1;
  const screenH = bounds.screenHeight;
  const topZ = bounds.topZ;
  if (
    !Number.isFinite(worldX) ||
    !Number.isFinite(worldZ) ||
    !Number.isFinite(screenH) ||
    !Number.isFinite(topZ) ||
    screenH <= 0
  ) {
    return null;
  }
  if (deploy <= PARKED_DEPLOY + 0.02) {
    return { u: 0, v: 0, inside: false };
  }
  const effectiveCenterZ = (bounds.centerZ ?? 0) - (1 - deploy) * screenH;
  const uv = projectWorldPointToMapUv(
    worldX,
    worldZ,
    bounds.width,
    bounds.height,
    bounds.centerX ?? 0,
    effectiveCenterZ,
  );
  if (!uv) return null;
  const bottomVisibleZ = topZ + deploy * screenH;
  const onVisibleCloth = worldZ >= topZ && worldZ <= bottomVisibleZ;
  return { ...uv, inside: Boolean(uv.inside && onVisibleCloth) };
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
  const sweepDice = Boolean(routeActive);
  return {
    hideWell,
    fieldEnabled,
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
export function getClothPlaceholders() {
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
function loadScreenPbrSet(key, urls, repeatX = 1, repeatY = 1, loader = loadTexture) {
  if (
    loader === loadTexture &&
    (typeof window === "undefined" || typeof Image === "undefined")
  ) {
    return Promise.resolve(null);
  }
  const useSharedCache = loader === loadTexture;
  const cacheKey = `${key}:${repeatX}:${repeatY}`;
  if (!useSharedCache || !pbrSetPromises.has(cacheKey)) {
    const promise = Promise.all([
      loader(urls.diffuse),
      loader(urls.normal),
      loader(urls.roughness),
    ])
      .then(([diffuse, normal, roughness]) => {
        if (!diffuse || !normal || !roughness) {
          if (useSharedCache) pbrSetPromises.delete(cacheKey);
          return null;
        }
        for (const tex of [diffuse, normal, roughness]) {
          tex.wrapS = RepeatWrapping;
          tex.wrapT = RepeatWrapping;
          tex.repeat?.set?.(repeatX, repeatY);
          tex.anisotropy = 4;
          tex.colorSpace = NoColorSpace;
          tex.needsUpdate = true;
        }
        diffuse.colorSpace = SRGBColorSpace;
        return { diffuse, normal, roughness };
      })
      .catch(() => {
        if (useSharedCache) pbrSetPromises.delete(cacheKey);
        return null;
      });
    if (!useSharedCache) return promise;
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

function createPullRingTubeGeometry() {
  const points = [];
  const segs = 28;
  const radiusX = 0.038;
  const radiusZ = 0.032;
  for (let i = 0; i < segs; i += 1) {
    const theta = (i / segs) * Math.PI * 2;
    const x = Math.cos(theta) * radiusX;
    // Subtle flat top D-ring shoulder where it meets the brass stem
    const rawZ = Math.sin(theta) * radiusZ;
    const z = rawZ < -radiusZ * 0.62 ? -radiusZ * 0.62 + (rawZ + radiusZ * 0.62) * 0.35 : rawZ;
    points.push(new Vector3(x, 0, z));
  }
  const curve = new CatmullRomCurve3(points, true);
  const geo = new TubeGeometry(curve, 36, 0.0064, 14, true);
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
  positionLocal.z = edgeCurl + sag + tensionFold + settleWave;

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

  let dClampDt = 3.14159265 * cos(tTop * 3.14159265);
  let dBodyDt = (edgeCurlMask * 0.0068 - 0.003 * (1.0 - sideDist * sideDist)) * dClampDt * deploy;
  let dRippleDt =
    cos(tTop * 11.0 - material.uTime * 13.0) *
    0.0242 *
    material.uRipple *
    clampEnds;
  let dzDt = dBodyDt + dRippleDt;
  normalLocal = normalize(vec3f(-dzDu, dzDt / deploy, 1.0));
`;

const WHITE_SCREEN_WGSL = `
struct ScreenClothEval {
  albedo: vec3f,
  roughness: f32,
  ambientFloor: vec3f,
  apertureMask: f32,
};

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

  let edgeSoftX = 0.0022;
  let edgeSoftY = 0.0028;
  let inX = smoothstep(uMin - edgeSoftX, uMin + edgeSoftX, screenUv.x) *
    (1.0 - smoothstep(uMax - edgeSoftX, uMax + edgeSoftX, screenUv.x));
  let inY = smoothstep(vMin - edgeSoftY, vMin + edgeSoftY, screenUv.y) *
    (1.0 - smoothstep(vMax - edgeSoftY, vMax + edgeSoftY, screenUv.y));
  let apertureMask = clamp(inX * inY, 0.0, 1.0);

  let seamDistX = min(abs(screenUv.x - uMin), abs(screenUv.x - uMax));
  let seamDistY = min(abs(screenUv.y - vMin), abs(screenUv.y - vMax));
  let seamDist = min(seamDistX, seamDistY);
  let seamShade = 1.0 - (1.0 - smoothstep(0.0, 0.0015, seamDist)) * 0.045;

  // Poly Haven woven natural matte linen canvas PBR diffuse + roughness maps (locked to rolling cloth UV)
  let clothTexUv = screenUv * material.uSize * 1.55;
  let clothDiffSample = textureSample(clothDiff, clothDiff_sampler, clothTexUv).rgb;
  let clothRoughSample = textureSample(clothRough, clothRough_sampler, clothTexUv).y;
  let clothLuma = dot(clothDiffSample, vec3f(0.299, 0.587, 0.114));
  let clothDelta = clamp((clothLuma - 0.401) * 2.1, -0.13, 0.13);
  let weaveMod = 1.0 + clothDelta;

  // Subtle natural cloth hem crease near top edge & weighted bottom dowel
  let topEdgeShade = mix(0.93, 1.0, smoothstep(0.0, 0.032, clothT));
  let bottomHemShadow = mix(0.84, 1.0, smoothstep(1.0, 0.945, clothT));
  let hardwareAO = topEdgeShade * bottomHemShadow;

  // Gentle natural linen tone variation toward outer edges
  let screenCenterDist = length((screenUv - vec2f(0.5)) * vec2f(1.0, 1.1));
  let clothEdgeTone = 1.0 - smoothstep(0.38, 0.88, screenCenterDist) * 0.055;

  let linenBase = vec3f(0.955, 0.94, 0.908) * weaveMod * clothEdgeTone * seamShade * hardwareAO;
  let clothRoughness = mix(0.9, 0.84, apertureMask) * (0.88 + clothRoughSample * 0.22);

  // Map ink printed directly onto the woven linen scroll (no projector lamp, full PBR light & shadows)
  var printedCloth = linenBase;
  if (apertureMask > 0.001) {
    let mapSample = textureSample(mapSlide, mapSlide_sampler, apUv);
    let inkMask = clamp(mapSample.a, 0.0, 1.0);
    let hudMargins = material.uHudMargins;
    let leftClear = select(
      0.0,
      (1.0 - smoothstep(max(0.0, hudMargins.x - 0.006), hudMargins.x + 0.055, screenUv.x)) * 0.96,
      hudMargins.x > 0.001,
    );
    let rightClear = select(
      0.0,
      (1.0 - smoothstep(max(0.0, hudMargins.y - 0.006), hudMargins.y + 0.055, 1.0 - screenUv.x)) * 0.96,
      hudMargins.y > 0.001,
    );
    let topClear = select(
      0.0,
      (1.0 - smoothstep(max(0.0, hudMargins.z - 0.005), hudMargins.z + 0.042, 1.0 - screenUv.y)) * 0.92,
      hudMargins.z > 0.001,
    );
    let bottomClear = select(
      0.0,
      (1.0 - smoothstep(max(0.0, hudMargins.w - 0.005), hudMargins.w + 0.042, screenUv.y)) * 0.92,
      hudMargins.w > 0.001,
    );
    let hudClear = max(max(leftClear, rightClear), max(topClear, bottomClear));
    let effectiveInk = inkMask * (1.0 - hudClear);
    let printedInk = linenBase * (mapSample.rgb * 0.96 + vec3f(0.032));
    printedCloth = mix(linenBase, printedInk, effectiveInk);
  }

  let baseAlbedo = mix(linenBase, printedCloth, apertureMask);

  var result: ScreenClothEval;
  result.albedo = baseAlbedo;
  result.roughness = clamp(clothRoughness, 0.68, 0.96);
  // Minimal bounce floor so tabletop lighting presets authentically govern white-cloth illumination
  result.ambientFloor = baseAlbedo * 0.025;
  result.apertureMask = apertureMask;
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
    let clothNormScale = 0.62;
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
  outputColor = vec4f(outputColor.rgb + screenEval.ambientFloor, outputColor.a);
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
    uRipple: uniform(0),
    uTime: uniform(0),
    uSize: uniform(new Vector2(2, 1.2)),
    uBorders: uniform(
      new Vector4(
        SCREEN_MASK_BORDERS.left,
        SCREEN_MASK_BORDERS.right,
        SCREEN_MASK_BORDERS.top,
        SCREEN_MASK_BORDERS.bottom,
      ),
    ),
    uHudMargins: uniform(new Vector4(0, 0, 0, 0)),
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
  const bracket = new MeshStandardMaterial({
    color: new Color("#20242c"),
    roughness: 0.38,
    metalness: 0.86,
    envMapIntensity: 1.1,
  });
  const brass = new MeshStandardMaterial({
    color: new Color("#ddb568"),
    roughness: 0.3,
    metalness: 0.9,
    envMapIntensity: 1.35,
  });
  return { housing, bracket, brass };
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
    };
    this.pullBarBounds = {
      y: 0.18,
      z: -0.6,
      halfWidth: 1,
      halfDepth: 0.072,
      ringRadius: 0.118,
      ringZOffset: 0.058,
      parked: true,
    };

    this.material = createWhiteScreenMaterial(getPlaceholderTexture());
    this.material.projUniforms.uDeploy.value = PARKED_DEPLOY;
    this.hardwareMaterials = createDarkMetalMaterials();
    this.hardwareGeometries = [];
    this.scrollTexturesLoaded = false;
    this.scrollTexturesPromise = null;
    this.pullRingAnchorCss = null;

    this.mesh = new Mesh(CLOTH_PLANE, this.material);
    this.mesh.rotation.x = FLOOR_ROT_X;
    enableShadows(this.mesh, true, true);
    this.mesh.userData.projectMediaCoverage = 0;
    this.mesh.userData.projectMediaClean = 0;
    this.mesh.userData.projectMediaGoboRelease = 0;
    this.object.add(this.mesh);

    const unitBox = new BoxGeometry(1, 1, 1);
    const unitCyl = new CylinderGeometry(0.5, 0.5, 1, 28);
    const housingGeo = createChamferedHousingGeometry();
    const turnedCapGeo = createTurnedEndCapGeometry();
    const turnedCollarGeo = createTurnedCollarGeometry();
    const pullRingGeo = createPullRingTubeGeometry();
    this.hardwareGeometries.push(
      unitBox,
      unitCyl,
      housingGeo,
      turnedCapGeo,
      turnedCollarGeo,
      pullRingGeo,
    );

    // Bottom weighted dark-metal dowel bar (only shown while unrolled) + always-accessible brass pull-ring
    this.bottomBarGroup = new Group();
    this.barRodGroup = new Group();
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
    this.barRodGroup.add(
      this.barRod,
      this.barClothClamp,
      this.barLeftCap,
      this.barRightCap,
      this.barLeftCollar,
      this.barRightCollar,
      this.pullClamp,
    );
    this.bottomBarGroup.add(
      this.barRodGroup,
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
    this.hudMarginTween = null;
    this.hudMarginTarget = { left: 0, right: 0, top: 0, bottom: 0 };
    this.disposed = false;

    this.cleanups = [
      ctx.counter.subscribe(() => this.layout()),
      ctx.app.stores.size.subscribe(() => this.layout()),
      ctx.app.onFrame((_, dt) => this.frame(dt), -0.45),
    ];
    this.layout();
  }

  ensureScrollTexturesLoaded(loader = this.ctx.textureLoader ?? loadTexture) {
    if (this.disposed) return Promise.resolve(false);
    if (this.scrollTexturesLoaded) return Promise.resolve(true);
    if (this.scrollTexturesPromise) return this.scrollTexturesPromise;
    const applyToMat = (mat, set, normalScale = 0.25) => {
      if (!set || !mat || this.disposed) return;
      mat.map = set.diffuse;
      mat.roughnessMap = set.roughness;
      mat.normalMap = set.normal;
      mat.normalScale?.set?.(normalScale, normalScale);
      mat.needsUpdate = true;
    };
    const promise = Promise.all([
      loadScreenPbrSet("cloth", PBR_MAP_URLS.cloth, 1, 1, loader),
      loadScreenPbrSet("darkMetal", PBR_MAP_URLS.darkMetal, 4, 1, loader),
      loadScreenPbrSet("brass", PBR_MAP_URLS.brass, 2, 2, loader),
    ])
      .then(([clothSet, metalSet, brassSet]) => {
        if (this.disposed) {
          this.scrollTexturesPromise = null;
          return false;
        }
        if (!clothSet || !metalSet || !brassSet) {
          this.scrollTexturesPromise = null;
          return false;
        }
        this.material.hooks.textures.clothDiff = clothSet.diffuse;
        this.material.hooks.textures.clothRough = clothSet.roughness;
        this.material.hooks.textures.clothNormal = clothSet.normal;
        this.material.needsUpdate = true;
        applyToMat(this.hardwareMaterials.housing, metalSet, 0.28);
        applyToMat(this.hardwareMaterials.bracket, metalSet, 0.24);
        applyToMat(this.hardwareMaterials.brass, brassSet, 0.22);
        this.scrollTexturesLoaded = true;
        this.app.invalidate();
        return true;
      })
      .catch(() => {
        this.scrollTexturesPromise = null;
        return false;
      });
    this.scrollTexturesPromise = promise;
    return promise;
  }

  setPullRingAnchorCss(anchor) {
    this.pullRingAnchorCss =
      anchor &&
      Number.isFinite(anchor.x) &&
      Number.isFinite(anchor.y)
        ? { x: anchor.x, y: anchor.y }
        : null;
    this.syncHardwarePositions();
    this.app.invalidate();
  }

  isReducedMotion() {
    return Boolean(this.ctx.scene?.motionPreference?.matches ?? prefersReducedMotion());
  }

  getPlaneBounds() {
    const uniforms = this.material.projUniforms;
    this.planeBounds.deploy = uniforms.uDeploy.value;
    return this.planeBounds;
  }

  getPullBarBounds() {
    return this.pullBarBounds;
  }

  getDeployProgress() {
    return this.material.projUniforms.uDeploy.value;
  }

  shouldBeVisible() {
    const u = this.material.projUniforms;
    return Boolean(
      this.mounted ||
        this.active ||
        this.isAnimating() ||
        u.uDeploy.value > PARKED_DEPLOY + 0.005,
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
    if (next) void this.ensureScrollTexturesLoaded();
    this.syncHardwarePositions();
    this.app.invalidate();
  }

  syncHardwarePositions() {
    const { width, height, topZ, screenY } = this.screenDims;
    const deploy = Math.max(0, Math.min(1, this.material.projUniforms.uDeploy.value));
    const isUnrolled = deploy > PARKED_DEPLOY + 0.004;
    const hoverNudge =
      this.pullBarHovered && !this.manualDragging && deploy < 0.08 ? 0.018 : 0;
    let barX = 0;
    let barZ = topZ + deploy * height + hoverNudge;
    if (!isUnrolled && this.pullRingAnchorCss && this.ctx.scene?.intersectMapPlaneAtClient) {
      const projected = this.ctx.scene.intersectMapPlaneAtClient(
        this.pullRingAnchorCss.x,
        this.pullRingAnchorCss.y,
        screenY + 0.003,
      );
      if (projected) {
        barX = projected.x;
        barZ = projected.z - (this.pullBarBounds.ringZOffset ?? 0.058);
      }
    }
    this.bottomBarGroup.position.set(barX, screenY + 0.003, barZ);
    this.bottomBarGroup.visible = this.mounted || this.active || deploy > 0.015;
    this.barRodGroup.visible = isUnrolled;
    this.mesh.visible = isUnrolled;
    this.pullBarBounds.y = screenY + 0.003;
    this.pullBarBounds.z = barZ;
    this.pullBarBounds.halfWidth = width * 0.5 + 0.04;
    this.pullBarBounds.parked = !isUnrolled;
  }

  layout() {
    const { layout, floorY } = this.ctx.counter.get();
    if (!layout) return;
    // Mount roller cassette & cloth cleanly ABOVE the outer wooden frame and the tallest settled tabletop die
    const frameTopY =
      (layout.thickness ?? 0.055) +
      Math.max(layout.bevelThickness ?? 0.04, layout.indentDepth ?? 0.059) +
      0.01;
    const trayFloorY = Number.isFinite(floorY)
      ? floorY
      : -(layout.indentDepth ?? 0.059) + 0.0016;
    const maxDieScale = Math.min(0.245, (layout.indentWidth ?? 3.4) * 0.104);
    const diceClearanceY = trayFloorY + maxDieScale * 1.52 + 0.025;
    const screenY = Math.max(frameTopY + FRAME_CLEARANCE_Y, diceClearanceY);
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
    };

    this.mesh.position.set(0, screenY, screenCenterZ);
    this.mesh.scale.set(screenW, screenH, 1);
    this.material.projUniforms.uSize.value.set(screenW, screenH);

    // Size weighted bottom dark-metal hem bar (shown when unrolled) + top-mounted brass pull-ring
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
    this.pullStem.scale.set(0.015, 0.032, 0.015);
    this.pullStem.position.set(0, 0.001, 0.024);
    this.pullRing.position.set(0, 0.001, 0.058);
    this.pullBarBounds.ringZOffset = 0.058;
    this.pullBarBounds.ringRadius = 0.118;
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
  }

  setHudMargins({ left = 0, right = 0, top = 0, bottom = 0, immediate = false } = {}) {
    if (this.disposed) return;
    const next = normalizeHudMargins({ left, right, top, bottom });
    const prevTarget = this.hudMarginTarget;
    const marginVec = this.material.projUniforms.uHudMargins.value;
    const sameTarget =
      Math.abs(prevTarget.left - next.left) < 1e-4 &&
      Math.abs(prevTarget.right - next.right) < 1e-4 &&
      Math.abs(prevTarget.top - next.top) < 1e-4 &&
      Math.abs(prevTarget.bottom - next.bottom) < 1e-4;
    const instant = Boolean(immediate || this.isReducedMotion());
    if (sameTarget && (!instant || !this.hudMarginTween?.isActive?.())) {
      return;
    }
    this.hudMarginTarget = next;
    this.hudMarginTween?.kill?.();
    this.hudMarginTween = null;
    if (instant) {
      marginVec.set(next.left, next.right, next.top, next.bottom);
      this.app.invalidate();
      return;
    }
    const tween = gsap.to(marginVec, {
      x: next.left,
      y: next.right,
      z: next.top,
      w: next.bottom,
      duration: whenMotion(0.22),
      ease: "power2.out",
      onUpdate: () => {
        this.app.invalidate();
      },
      onComplete: () => {
        if (this.hudMarginTween === tween) {
          this.hudMarginTween = null;
        }
      },
      onInterrupt: () => {
        if (this.hudMarginTween === tween) {
          this.hudMarginTween = null;
        }
      },
    });
    this.hudMarginTween = tween;
    this.app.invalidate();
  }

  setManualPullDeploy(deployRatio) {
    if (this.disposed || (!this.mounted && !this.active)) return;
    void this.ensureScrollTexturesLoaded();
    this.object.visible = true;
    this.manualDragging = true;
    this.killMotionTweens();
    const clamped = Math.max(
      PARKED_DEPLOY,
      Math.min(1, Number(deployRatio) || PARKED_DEPLOY),
    );
    const uniforms = this.material.projUniforms;
    uniforms.uDeploy.value = clamped;
    uniforms.uRipple.value = 0;
    this.syncHardwarePositions();
    this.app.invalidate();
  }

  setState({
    active = false,
    peek = false,
    hoverDeploy = null,
    immediate = false,
  } = {}) {
    if (this.disposed) return;
    if (active) void this.ensureScrollTexturesLoaded();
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
        uniforms.uRipple.value = 0;
        this.syncHardwarePositions();
      } else {
        uniforms.uRipple.value = 0;
        const deployDur = whenMotion(Math.max(0.18, 0.48 * remaining));
        const rippleDur = whenMotion(0.26);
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
            uniforms.uRipple.value = 0.65;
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
      }
    } else if (
      nextActive &&
      wasActive &&
      (nextPeek !== wasPeek ||
        Math.abs(uniforms.uDeploy.value - (nextPeek ? this.hoverDeployTarget : 1)) > 0.015)
    ) {
      this.killMotionTweens();
      this.object.visible = true;
      if (nextPeek) {
        // Physical ratchet latch-hover: settle scroll cleanly at chosen height with live printed map
        const targetHover = this.hoverDeployTarget;
        if (instant) {
          uniforms.uDeploy.value = targetHover;
          uniforms.uRipple.value = 0;
          this.syncHardwarePositions();
        } else {
          const dist = Math.abs(uniforms.uDeploy.value - targetHover);
          const tl = gsap.timeline({
            onComplete: () => {
              if (this.sequenceTimeline === tl) this.sequenceTimeline = null;
            },
          });
          this.sequenceTimeline = tl;
          tl.to(
            uniforms.uDeploy,
            {
              value: targetHover,
              duration: whenMotion(Math.max(0.12, Math.min(0.26, dist * 0.4))),
              ease: "power2.out",
              onUpdate: () => {
                this.syncHardwarePositions();
                this.app.invalidate();
              },
            },
            0,
          );
          if (!immediate && !wasPeek) {
            tl.call(
              () => {
                playSound("polaroid.dock", { volume: 0.14, rate: 1.18 });
              },
              null,
              whenMotion(0.12),
            );
          }
        }
      } else {
        // Roll down to full length cleanly
        if (instant) {
          uniforms.uDeploy.value = 1;
          uniforms.uRipple.value = 0;
          this.syncHardwarePositions();
        } else {
          const remaining = Math.max(0.1, 1 - uniforms.uDeploy.value);
          const returnDur = whenMotion(Math.max(0.18, 0.36 * remaining));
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
          tl.call(
            () => {
              uniforms.uRipple.value = 0.45;
              if (!immediate) {
                playSound("polaroid.dock", { volume: 0.14, rate: 0.94 });
              }
            },
            null,
            Math.max(0, returnDur - 0.03),
          );
          tl.to(
            uniforms.uRipple,
            {
              value: 0,
              duration: whenMotion(0.22),
              ease: "power2.out",
              onUpdate: () => this.app.invalidate(),
            },
            Math.max(0, returnDur - 0.03),
          );
        }
      }
    } else if (
      !nextActive &&
      (wasActive || uniforms.uDeploy.value > PARKED_DEPLOY + 0.005)
    ) {
      this.killMotionTweens();
      if (!immediate && wasActive) {
        playSound("ui.close", { volume: 0.2 });
      }
      if (instant) {
        uniforms.uDeploy.value = PARKED_DEPLOY;
        uniforms.uRipple.value = 0;
        this.syncHardwarePositions();
        this.object.visible = this.mounted;
      } else {
        // Smooth spring roll-up straight into top dark-metal cassette
        const remaining = Math.max(0.15, uniforms.uDeploy.value - PARKED_DEPLOY);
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
          0,
        );
      }
    } else if (!nextActive && !this.sequenceTimeline) {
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
    // Keep projectMediaCoverage = 0 so opaque white screen participates cleanly in canCacheAmbient() without forced bloom
    this.mesh.userData.projectMediaCoverage = 0;
    this.mesh.userData.projectMediaClean = 0;
    // Let tabletop lighting & gobo shadows fall onto the white cloth with full fidelity
    this.mesh.userData.projectMediaGoboRelease = 0;
  }

  isVisible() {
    const u = this.material.projUniforms;
    return Boolean(this.object.visible && u.uDeploy.value > 0.005);
  }

  isAnimating() {
    return Boolean(
      this.sequenceTimeline?.isActive?.() ||
        this.hudMarginTween ||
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
    this.hudMarginTween?.kill?.();
    this.hudMarginTween = null;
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
