import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  FrontSide,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  Plane,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Shape,
  Vector2,
  Vector3,
} from "../engine/index.js";
import { loadTexture } from "../engine/texture.js";
import { notePaperNormalMap } from "../features/polaroids/noteTexture.js";
import { prefersReducedMotion } from "../shared/motion.js";

const PBR_SETS = Object.freeze({
  rough_linen: {
    diffuse: "/textures/surfaces/rough_linen/diff-1k.webp",
    normal: "/textures/surfaces/rough_linen/nor_gl-1k.webp",
    roughness: "/textures/surfaces/rough_linen/rough-1k.webp",
  },
  scuba_suede: {
    diffuse: "/textures/surfaces/scuba_suede/diff-1k.webp",
    normal: "/textures/surfaces/scuba_suede/nor_gl-1k.webp",
    roughness: "/textures/surfaces/scuba_suede/rough-1k.webp",
  },
  baize_wool: {
    diffuse: "/textures/surfaces/baize_wool/diff-1k.webp",
    normal: "/textures/surfaces/baize_wool/nor_gl-1k.webp",
    roughness: "/textures/surfaces/baize_wool/rough-1k.webp",
  },
  brown_leather: {
    diffuse: "/textures/surfaces/brown_leather/diff-1k.webp",
    normal: "/textures/surfaces/brown_leather/nor_gl-1k.webp",
    roughness: "/textures/surfaces/brown_leather/rough-1k.webp",
  },
  onyx_dark: {
    diffuse: "/textures/surfaces/onyx_dark/diff-1k.webp",
    normal: "/textures/surfaces/onyx_dark/nor_gl-1k.webp",
    roughness: "/textures/surfaces/onyx_dark/rough-1k.webp",
  },
  brushed_steel: {
    diffuse: "/textures/surfaces/brushed_steel/diff-1k.webp",
    normal: "/textures/surfaces/brushed_steel/nor_gl-1k.webp",
    roughness: "/textures/surfaces/brushed_steel/rough-1k.webp",
  },
  brass_gold: {
    diffuse: "/textures/surfaces/brass_gold/diff-1k.webp",
    normal: "/textures/surfaces/brass_gold/nor_gl-1k.webp",
    roughness: "/textures/surfaces/brass_gold/rough-1k.webp",
  },
});

const SYSTEM_PRESETS = Object.freeze({
  generic: {
    coverPbr: "rough_linen",
    coverColor: 0xb0966c,
    coverRoughness: 0.92,
    coverClearcoat: 0.0,
    coverSheen: 0.24,
    coverSheenColor: 0xe6d7b8,
    coverNormalScale: 0.48,
    coverRepeat: [2.4, 2.0],
    spineColor: 0x866d48,
    paperBase: "#ede4d1",
    paperEdge: "#d8cbb0",
    paperTint: 0xffffff,
    paperWarmth: 0.22,
    paperRoughness: 0.91,
    hardwarePbr: "brushed_steel",
    hardwareColor: 0xd0d5dc,
    hardwareMetalness: 0.82,
    hardwareRoughness: 0.34,
    accentColor: 0x8a2c20,
    showAccentRail: false,
    showCornerGuards: false,
  },
  cain: {
    coverPbr: "scuba_suede",
    coverColor: 0x1d2026,
    coverRoughness: 0.86,
    coverClearcoat: 0.05,
    coverSheen: 0.22,
    coverSheenColor: 0x4b515e,
    coverNormalScale: 0.44,
    coverRepeat: [2.2, 2.0],
    spineColor: 0x13151a,
    paperBase: "#e8e4da",
    paperEdge: "#d3cec2",
    paperTint: 0xffffff,
    paperWarmth: 0.14,
    paperRoughness: 0.9,
    hardwarePbr: "brushed_steel",
    hardwareColor: 0xd0d6de,
    hardwareMetalness: 0.88,
    hardwareRoughness: 0.26,
    accentColor: 0xa91f1b,
    showAccentRail: true,
    showCornerGuards: false,
  },
  coc: {
    coverPbr: "baize_wool",
    coverColor: 0x4b5334,
    coverRoughness: 0.94,
    coverClearcoat: 0.0,
    coverSheen: 0.38,
    coverSheenColor: 0x8c9668,
    coverNormalScale: 0.54,
    coverRepeat: [2.6, 2.2],
    spineColor: 0x353b24,
    paperBase: "#e8dab9",
    paperEdge: "#cfb98f",
    paperTint: 0xffffff,
    paperWarmth: 0.38,
    paperRoughness: 0.92,
    hardwarePbr: "brass_gold",
    hardwareColor: 0xd9b362,
    hardwareMetalness: 0.86,
    hardwareRoughness: 0.3,
    accentColor: 0x7f291e,
    showAccentRail: false,
    showCornerGuards: true,
  },
  dnd: {
    coverPbr: "brown_leather",
    coverColor: 0x7a4829,
    coverRoughness: 0.72,
    coverClearcoat: 0.18,
    coverSheen: 0.08,
    coverSheenColor: 0x9c6e46,
    coverNormalScale: 0.58,
    coverRepeat: [2.2, 1.9],
    spineColor: 0x4e2d18,
    paperBase: "#ebdcbe",
    paperEdge: "#d2bd94",
    paperTint: 0xffffff,
    paperWarmth: 0.34,
    paperRoughness: 0.9,
    hardwarePbr: "brass_gold",
    hardwareColor: 0xe2be6b,
    hardwareMetalness: 0.9,
    hardwareRoughness: 0.25,
    accentColor: 0x9e7530,
    showAccentRail: false,
    showCornerGuards: true,
  },
  city_of_mist: {
    coverPbr: "onyx_dark",
    coverColor: 0x1b1f29,
    coverRoughness: 0.76,
    coverClearcoat: 0.14,
    coverSheen: 0.12,
    coverSheenColor: 0x4c5a78,
    coverNormalScale: 0.38,
    coverRepeat: [2.0, 1.8],
    spineColor: 0x151820,
    paperBase: "#e9ecf0",
    paperEdge: "#d2d7e0",
    paperTint: 0xffffff,
    paperWarmth: 0.08,
    paperRoughness: 0.89,
    hardwarePbr: "brushed_steel",
    hardwareColor: 0xd8dfe8,
    hardwareMetalness: 0.88,
    hardwareRoughness: 0.24,
    accentColor: 0x1a56db,
    showAccentRail: true,
    showCornerGuards: false,
  },
});

const pbrCache = new Map();
const paperDiffuseCache = new Map();
let sharedPageEdgeTexture = null;

function loadPbrTextures(key, repeatX = 2, repeatY = 2) {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return null;
  }
  const urls = PBR_SETS[key];
  if (!urls) return null;
  const cacheKey = `${key}:${repeatX}:${repeatY}`;
  if (!pbrCache.has(cacheKey)) {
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
    pbrCache.set(cacheKey, promise);
  }
  return pbrCache.get(cacheKey);
}

function seededRand(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createArchivalPaperDiffuse(systemKey) {
  const preset = SYSTEM_PRESETS[systemKey] ?? SYSTEM_PRESETS.generic;
  if (paperDiffuseCache.has(systemKey)) {
    return paperDiffuseCache.get(systemKey);
  }
  if (typeof document === "undefined") return null;
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = preset.paperBase;
  ctx.fillRect(0, 0, size, size);

  const rand = seededRand(
    systemKey.split("").reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17),
  );

  // Soft organic pulp clouds (ultra-subtle 2-4% variation so ink stays crisp)
  for (let i = 0; i < 48; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 45 + rand() * 110;
    const warm = rand() > 0.45;
    const alpha = (0.018 + rand() * 0.024) * (0.75 + preset.paperWarmth);
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(
      0,
      warm
        ? `rgba(148, 118, 76, ${alpha.toFixed(4)})`
        : `rgba(255, 253, 248, ${(alpha * 1.1).toFixed(4)})`,
    );
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  // Fine cotton rag fibers
  ctx.lineWidth = 0.7;
  const fiberCount = Math.round(240 + preset.paperWarmth * 280);
  for (let i = 0; i < fiberCount; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 6 + rand() * 18;
    const angle = rand() * Math.PI * 2;
    const alpha = (0.032 + rand() * 0.042) * (0.65 + preset.paperWarmth);
    ctx.strokeStyle =
      rand() > 0.35
        ? `rgba(108, 86, 58, ${alpha.toFixed(4)})`
        : `rgba(255, 255, 255, ${(alpha * 1.1).toFixed(4)})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();
  }

  // Micro mineral flecks & archival tooth (makes paper read like real pressed pulp)
  for (let i = 0; i < 360; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 0.45 + rand() * 1.05;
    const alpha = 0.022 + rand() * 0.048;
    ctx.fillStyle =
      rand() > 0.25
        ? `rgba(74, 62, 48, ${alpha.toFixed(4)})`
        : `rgba(255, 252, 245, ${(alpha * 0.85).toFixed(4)})`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle warm margin aging along outer edge (right/top/bottom)
  if (preset.paperWarmth > 0.1) {
    const edgeGrad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.28,
      size * 0.5,
      size * 0.5,
      size * 0.74,
    );
    edgeGrad.addColorStop(0, "rgba(130, 96, 52, 0)");
    edgeGrad.addColorStop(
      1,
      `rgba(130, 96, 52, ${(preset.paperWarmth * 0.16).toFixed(4)})`,
    );
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  paperDiffuseCache.set(systemKey, texture);
  return texture;
}

function getPageEdgeTexture() {
  if (sharedPageEdgeTexture) return sharedPageEdgeTexture;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#e8dec8";
  ctx.fillRect(0, 0, 128, 128);
  // Horizontal stacked sheet striations
  for (let y = 0; y < 128; y += 3) {
    const shade = 0.08 + ((y * 19) % 7) * 0.02;
    ctx.fillStyle = `rgba(68, 52, 34, ${shade.toFixed(3)})`;
    ctx.fillRect(0, y, 128, 1);
    ctx.fillStyle = "rgba(255, 252, 245, 0.25)";
    ctx.fillRect(0, y + 1, 128, 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(1, 2);
  texture.needsUpdate = true;
  sharedPageEdgeTexture = texture;
  return texture;
}

function createRoundedRectShape(width, height, radius, tab = null) {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.4, hh * 0.4);
  const shape = new Shape();

  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);

  if (tab) {
    // Outer right trapezoidal archival index tab
    const tabTop = -hh + tab.topOffset;
    const tabBot = tabTop + tab.height;
    const slope = tab.slope;
    const protrude = tab.protrude;
    shape.lineTo(hw, tabTop);
    shape.lineTo(hw + protrude, tabTop + slope);
    shape.lineTo(hw + protrude, tabBot - slope);
    shape.lineTo(hw, tabBot);
  }

  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

function createCornerGuardGeometry(arm = 0.072, width = 0.018, depth = 0.012) {
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.lineTo(arm, 0);
  shape.lineTo(arm, width);
  shape.lineTo(width, width);
  shape.lineTo(width, arm);
  shape.lineTo(0, arm);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0018,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createCurvedOpenPageGeometry(side, segX = 28, segZ = 10) {
  const geo = new PlaneGeometry(1, 1, segX, segZ);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    // PlaneGeometry default x in [-0.5, 0.5], y in [-0.5, 0.5]
    const rawX = pos.getX(i);
    const rawY = pos.getY(i);
    // Keep worldX strictly increasing with rawX so both left & right pages maintain +Y upward normals!
    // u = 0 at center spine, u = 1 at outer page edge
    const u = side === "right" ? rawX + 0.5 : 0.5 - rawX;
    const v = -rawY; // top = -0.5, bottom = +0.5 in world Z

    const worldX = side === "right" ? u : -u;
    const worldZ = v;
    // Realistic open book arch: tucked deep in spine gully (u=0), pillowy crown around u~0.28, settles onto stack at u=1
    const gullyLift = 0.011 * (1 - Math.exp(-u * 10));
    const edgePin = 1 - 0.1 * (2 * v) * (2 * v);
    const arch = 0.022 * Math.sin(Math.PI * Math.pow(u, 0.62)) * edgePin;
    const worldY = gullyLift + arch;

    pos.setXYZ(i, worldX, worldY, worldZ);
    uv.setXY(i, rawX + 0.5, 0.5 - v);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createTurnPageGeometry(segX = 24, segZ = 8) {
  const geo = new PlaneGeometry(1, 1, segX, segZ);
  geo.computeVertexNormals();
  return geo;
}

function updateTurnPageGeometry(geo, progress, direction, pageW, pageD, baseY) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const cols = 25;
  const rows = 9;
  // direction === 1: turning next page (right -> left, theta 0 -> PI)
  // direction === -1: turning prev page (left -> right, theta PI -> 0)
  const t = Math.min(1, Math.max(0, progress));
  const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const baseTheta = direction > 0 ? Math.PI * eased : Math.PI * (1 - eased);
  const midLift = Math.sin(Math.PI * eased);

  let idx = 0;
  for (let row = 0; row < rows; row++) {
    const v = row / (rows - 1) - 0.5; // -0.5 top to +0.5 bottom
    const edgeLag = 1 + 0.18 * (v + 0.5); // bottom corner drags slightly more naturally
    for (let col = 0; col < cols; col++) {
      const u = col / (cols - 1); // 0 at spine, 1 at outer page edge
      // Trailing curl bends backward against motion direction
      const curlAngle =
        -direction * midLift * 0.58 * Math.pow(u, 1.55) * edgeLag;
      const localTheta = Math.max(0, Math.min(Math.PI, baseTheta + curlAngle));
      const radius = u * pageW;
      const x = Math.cos(localTheta) * radius;
      const archLift =
        Math.sin(localTheta) * radius * 0.24 +
        0.016 * Math.sin(Math.PI * Math.pow(u, 0.65)) * (1 - midLift * 0.5);
      const y = baseY + 0.004 + archLift;
      const z = v * pageD;
      pos.setXYZ(idx, x, y, z);
      uv.setXY(idx, u, 1 - row / (rows - 1));
      idx++;
    }
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
}

function enableShadows(mesh, cast = true, receive = true) {
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
}

export class DossierBook3D {
  constructor(ctx) {
    this.ctx = ctx;
    this.app = ctx.app;
    this.object = new Group();
    this.object.name = "DossierBook3D";
    this.object.visible = false;

    this.root = new Group();
    this.object.add(this.root);

    this.raycaster = new Raycaster();
    this.tablePlane = new Plane(new Vector3(0, 1, 0), 0);
    this.hitA = new Vector3();
    this.hitB = new Vector3();
    this.hitC = new Vector3();
    this.hitD = new Vector3();

    this.active = false;
    this.system = "generic";
    this.spreadIndex = 0;
    this.spreadCount = 1;
    this.screenRect = null;
    this.disposed = false;

    this.openProgress = 0;
    this.targetOpen = 0;
    this.openStartedAt = 0;
    this.openStartVal = 0;
    this.openDuration = 220;
    this.lastTurnSeq = 0;
    this.turnState = {
      active: false,
      progress: 0,
      direction: 1,
      startedAt: 0,
      durationMs: 400,
    };

    this.metrics = {
      cx: 0,
      cz: 0.02,
      floorY: 0,
      spreadW: 2.32,
      spreadD: 1.48,
      spineGap: 0.012,
      pageW: 1.154,
      pageD: 1.48,
      boardThickness: 0.0085,
      pageBaseY: 0.019,
    };

    // PBR Materials
    this.coverMaterial = new MeshPhysicalMaterial({
      color: 0xc2ab84,
      roughness: 0.9,
      metalness: 0.02,
      clearcoat: 0,
      clearcoatRoughness: 0.48,
      sheen: 0.24,
      sheenColor: new Color(0xe6d7b8),
      sheenRoughness: 0.72,
      envMapIntensity: 1.15,
    });

    this.spineMaterial = new MeshPhysicalMaterial({
      color: 0x99805a,
      roughness: 0.88,
      metalness: 0.02,
      sheen: 0.2,
      sheenColor: new Color(0xd0c0a2),
      sheenRoughness: 0.75,
      envMapIntensity: 1.1,
    });

    const paperNormal =
      typeof document !== "undefined" ? notePaperNormalMap() : null;

    this.paperMaterial = new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.0,
      clearcoat: 0.04,
      clearcoatRoughness: 0.65,
      envMapIntensity: 1.05,
      ...(paperNormal ? { normalMap: paperNormal } : {}),
      normalScale: new Vector2(0.14, 0.14),
      side: FrontSide,
    });

    this.turnPageMaterial = new MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.0,
      clearcoat: 0.05,
      clearcoatRoughness: 0.6,
      envMapIntensity: 1.1,
      ...(paperNormal ? { normalMap: paperNormal } : {}),
      normalScale: new Vector2(0.14, 0.14),
      side: DoubleSide,
    });

    this.stackMaterial = new MeshStandardMaterial({
      color: 0xeee4cf,
      map: getPageEdgeTexture(),
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.85,
    });

    this.hardwareMaterial = new MeshPhysicalMaterial({
      color: 0xd0d5dc,
      roughness: 0.3,
      metalness: 0.86,
      anisotropy: 0.35,
      envMapIntensity: 1.65,
    });

    this.accentMaterial = new MeshStandardMaterial({
      color: 0xb8221e,
      roughness: 0.42,
      metalness: 0.35,
      envMapIntensity: 1.25,
    });

    // Build dynamic geometry holders
    this.coverGroup = new Group();
    this.root.add(this.coverGroup);
    this.coverBoardMesh = null;
    this.spineStripMesh = null;
    this.accentRailMesh = null;
    this.cornerGuardMeshes = [];

    // Left & right stacked paper blocks
    const unitBox = new BoxGeometry(1, 1, 1);
    this.leftStackMesh = enableShadows(
      new Mesh(unitBox, this.stackMaterial),
      true,
      true,
    );
    this.rightStackMesh = enableShadows(
      new Mesh(unitBox, this.stackMaterial),
      true,
      true,
    );
    this.root.add(this.leftStackMesh, this.rightStackMesh);

    // Left & right 3D curved archival pages
    this.leftPageGeo = createCurvedOpenPageGeometry("left", 28, 10);
    this.rightPageGeo = createCurvedOpenPageGeometry("right", 28, 10);
    this.leftPageMesh = enableShadows(
      new Mesh(this.leftPageGeo, this.paperMaterial),
      true,
      true,
    );
    this.rightPageMesh = enableShadows(
      new Mesh(this.rightPageGeo, this.paperMaterial),
      true,
      true,
    );
    this.root.add(this.leftPageMesh, this.rightPageMesh);

    // 3D curved page-turn sheet
    this.turnPageGeo = createTurnPageGeometry(24, 8);
    this.turnPageMesh = enableShadows(
      new Mesh(this.turnPageGeo, this.turnPageMaterial),
      true,
      true,
    );
    this.turnPageMesh.visible = false;
    this.root.add(this.turnPageMesh);

    // Center 3D metallic binding fasteners (two-prong compressor bars & rivets)
    this.fastenerGroup = new Group();
    this.root.add(this.fastenerGroup);
    this.buildBindingHardware();

    // Corner guard shared geometry
    this.cornerGuardGeo = createCornerGuardGeometry();
    for (let i = 0; i < 4; i++) {
      const guard = enableShadows(
        new Mesh(this.cornerGuardGeo, this.hardwareMaterial),
        true,
        true,
      );
      guard.visible = false;
      this.cornerGuardMeshes.push(guard);
      this.root.add(guard);
    }

    this.boardGeoSignature = "";
    this.applySystemMaterial("generic");

    this.cleanups = [
      ctx.counter.subscribe(() => this.syncGeometry()),
      ctx.app.stores.size.subscribe(() => this.syncGeometry()),
      ctx.app.onFrame((_, dt) => this.frame(dt), -0.4),
    ];
  }

  buildBindingHardware() {
    const barGeo = new BoxGeometry(0.016, 0.0042, 0.14);
    const prongGeo = new BoxGeometry(0.006, 0.0022, 0.042);
    const rivetGeo = new CylinderGeometry(0.0075, 0.0085, 0.0055, 16);
    const spineCordGeo = new CylinderGeometry(0.0024, 0.0024, 1, 10);

    this.spineCordMesh = enableShadows(
      new Mesh(spineCordGeo, this.spineMaterial),
      false,
      true,
    );
    this.spineCordMesh.rotation.x = Math.PI / 2;
    this.fastenerGroup.add(this.spineCordMesh);

    this.fastenerAssemblies = [-1, 1].map(() => {
      const holder = new Group();
      const bar = enableShadows(
        new Mesh(barGeo, this.hardwareMaterial),
        true,
        true,
      );
      const topRivet = enableShadows(
        new Mesh(rivetGeo, this.hardwareMaterial),
        true,
        true,
      );
      topRivet.position.set(0, 0.0022, -0.046);
      const botRivet = enableShadows(
        new Mesh(rivetGeo, this.hardwareMaterial),
        true,
        true,
      );
      botRivet.position.set(0, 0.0022, 0.046);
      const prong = enableShadows(
        new Mesh(prongGeo, this.hardwareMaterial),
        true,
        true,
      );
      prong.position.set(0, 0.0028, 0);
      holder.add(bar, topRivet, botRivet, prong);
      this.fastenerGroup.add(holder);
      return holder;
    });
  }

  applySystemMaterial(systemKey) {
    const normalized = SYSTEM_PRESETS[systemKey] ? systemKey : "generic";
    this.system = normalized;
    const preset = SYSTEM_PRESETS[normalized];

    this.coverMaterial.color.setHex(preset.coverColor);
    this.coverMaterial.roughness = preset.coverRoughness;
    this.coverMaterial.clearcoat = preset.coverClearcoat;
    this.coverMaterial.sheen = preset.coverSheen;
    this.coverMaterial.sheenColor.setHex(preset.coverSheenColor);
    this.coverMaterial.normalScale.set(
      preset.coverNormalScale,
      preset.coverNormalScale,
    );
    this.coverMaterial.needsUpdate = true;

    this.spineMaterial.color.setHex(preset.spineColor);
    this.spineMaterial.needsUpdate = true;

    const paperDiffuse = createArchivalPaperDiffuse(normalized);
    this.paperMaterial.map = paperDiffuse;
    this.paperMaterial.color.setHex(preset.paperTint);
    this.paperMaterial.roughness = preset.paperRoughness;
    this.paperMaterial.needsUpdate = true;

    this.turnPageMaterial.map = paperDiffuse;
    this.turnPageMaterial.color.setHex(preset.paperTint);
    this.turnPageMaterial.roughness = preset.paperRoughness;
    this.turnPageMaterial.needsUpdate = true;

    this.stackMaterial.color.set(preset.paperEdge);
    this.stackMaterial.needsUpdate = true;

    this.hardwareMaterial.color.setHex(preset.hardwareColor);
    this.hardwareMaterial.metalness = preset.hardwareMetalness;
    this.hardwareMaterial.roughness = preset.hardwareRoughness;
    this.hardwareMaterial.needsUpdate = true;

    this.accentMaterial.color.setHex(preset.accentColor);
    this.accentMaterial.needsUpdate = true;

    if (this.accentRailMesh) {
      this.accentRailMesh.visible = Boolean(preset.showAccentRail);
    }
    for (const guard of this.cornerGuardMeshes) {
      guard.visible = Boolean(preset.showCornerGuards);
    }

    const requestedSystem = normalized;
    const [repX, repY] = preset.coverRepeat;
    loadPbrTextures(preset.coverPbr, repX, repY)?.then((set) => {
      if (!set || this.disposed || this.system !== requestedSystem) return;
      this.coverMaterial.map = set.diffuse;
      this.coverMaterial.normalMap = set.normal;
      this.coverMaterial.roughnessMap = set.roughness;
      this.coverMaterial.needsUpdate = true;

      this.spineMaterial.map = set.diffuse;
      this.spineMaterial.normalMap = set.normal;
      this.spineMaterial.roughnessMap = set.roughness;
      this.spineMaterial.needsUpdate = true;
      this.app.invalidate();
    });

    loadPbrTextures(preset.hardwarePbr, 2, 2)?.then((set) => {
      if (!set || this.disposed || this.system !== requestedSystem) return;
      this.hardwareMaterial.map = set.diffuse;
      this.hardwareMaterial.normalMap = set.normal;
      this.hardwareMaterial.roughnessMap = set.roughness;
      this.hardwareMaterial.normalScale.set(0.22, 0.22);
      this.hardwareMaterial.needsUpdate = true;
      this.app.invalidate();
    });
  }

  setState(next) {
    if (this.disposed) return;
    if (!next || !next.active) {
      const wasActive = this.active;
      this.active = false;
      this.targetOpen = 0;
      this.openStartVal = this.openProgress;
      this.openStartedAt = performance.now();
      this.turnState.active = false;
      this.turnPageMesh.visible = false;
      if (prefersReducedMotion() || !wasActive) {
        this.openProgress = 0;
        this.object.visible = false;
      }
      this.app.invalidate();
      return;
    }

    const wasActive = this.active;
    this.active = true;
    this.targetOpen = 1;
    this.object.visible = true;

    if (next.system && next.system !== this.system) {
      this.applySystemMaterial(next.system);
    }
    if (Number.isFinite(next.spreadIndex)) {
      this.spreadIndex = Math.max(0, Math.floor(next.spreadIndex));
    }
    if (Number.isFinite(next.spreadCount)) {
      this.spreadCount = Math.max(1, Math.floor(next.spreadCount));
    }
    if (
      next.rect &&
      Number.isFinite(next.rect.width) &&
      Number.isFinite(next.rect.height) &&
      next.rect.width > 120 &&
      next.rect.height > 120
    ) {
      this.screenRect = {
        left: next.rect.left,
        top: next.rect.top,
        width: next.rect.width,
        height: next.rect.height,
      };
    }

    if (!wasActive) {
      this.openProgress = prefersReducedMotion() ? 1 : 0.001;
      this.openStartVal = this.openProgress;
      this.openStartedAt = performance.now();
    }

    const seq = Number(next.turnSeq ?? 0);
    if (
      seq > 0 &&
      seq !== this.lastTurnSeq &&
      (next.turnDirection === 1 || next.turnDirection === -1)
    ) {
      this.lastTurnSeq = seq;
      if (!prefersReducedMotion()) {
        this.turnState.active = true;
        this.turnState.progress = 0;
        this.turnState.direction = next.turnDirection;
        this.turnState.startedAt = performance.now();
        this.turnPageMesh.visible = true;
      }
    }

    this.syncGeometry();
    this.app.invalidate();
  }

  unprojectScreenPoint(px, py, planeY, out) {
    const canvas = this.app.canvas;
    const rect = canvas?.getBoundingClientRect?.();
    const w = rect?.width || this.app.size.width || 1;
    const h = rect?.height || this.app.size.height || 1;
    const left = rect?.left || 0;
    const top = rect?.top || 0;
    const ndcX = ((px - left) / w) * 2 - 1;
    const ndcY = 1 - ((py - top) / h) * 2;
    this.tablePlane.constant = -planeY;
    this.raycaster.setFromCamera({ x: ndcX, y: ndcY }, this.app.camera);
    return Boolean(this.raycaster.ray.intersectPlane(this.tablePlane, out));
  }

  rebuildCoverBoard(boardW, boardD, boardThickness) {
    const sig = `${boardW.toFixed(3)}:${boardD.toFixed(3)}:${boardThickness.toFixed(4)}`;
    if (sig === this.boardGeoSignature) return;
    this.boardGeoSignature = sig;

    if (this.coverBoardMesh) {
      this.coverGroup.remove(this.coverBoardMesh);
      this.coverBoardMesh.geometry.dispose();
      this.coverBoardMesh = null;
    }
    if (this.spineStripMesh) {
      this.coverGroup.remove(this.spineStripMesh);
      this.spineStripMesh.geometry.dispose();
      this.spineStripMesh = null;
    }
    if (this.accentRailMesh) {
      this.coverGroup.remove(this.accentRailMesh);
      this.accentRailMesh.geometry.dispose();
      this.accentRailMesh = null;
    }

    const tabConfig = {
      topOffset: boardD * 0.08,
      height: Math.min(0.46, boardD * 0.3),
      slope: 0.044,
      protrude: 0.064,
    };
    const boardShape = createRoundedRectShape(boardW, boardD, 0.022, tabConfig);
    const boardGeo = new ExtrudeGeometry(boardShape, {
      depth: boardThickness,
      bevelEnabled: true,
      bevelThickness: 0.0022,
      bevelSize: 0.0022,
      bevelSegments: 2,
    });
    // ExtrudeGeometry builds in XY and extrudes along +Z; rotate so shape lies flat in XZ and extrudes downward
    boardGeo.rotateX(Math.PI / 2);
    boardGeo.computeVertexNormals();

    // Normalize UVs onto [0, 1] across the board so Poly Haven PBR maps tile cleanly
    const pos = boardGeo.attributes.position;
    const uv = boardGeo.attributes.uv;
    if (pos && uv) {
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        uv.setXY(i, x / boardW + 0.5, z / boardD + 0.5);
      }
      uv.needsUpdate = true;
    }

    this.coverBoardMesh = enableShadows(
      new Mesh(boardGeo, this.coverMaterial),
      true,
      true,
    );
    this.coverBoardMesh.position.y = boardThickness + 0.0022;
    this.coverGroup.add(this.coverBoardMesh);

    // Center reinforced spine strip
    const spineGeo = new BoxGeometry(0.068, boardThickness + 0.003, boardD + 0.004);
    this.spineStripMesh = enableShadows(
      new Mesh(spineGeo, this.spineMaterial),
      true,
      true,
    );
    this.spineStripMesh.position.set(0, (boardThickness + 0.003) * 0.5, 0);
    this.coverGroup.add(this.spineStripMesh);

    // Top metallic accent trim rail (CAIN crimson / City of Mist cobalt)
    const railGeo = new BoxGeometry(boardW - 0.024, 0.0036, 0.011);
    this.accentRailMesh = enableShadows(
      new Mesh(railGeo, this.accentMaterial),
      false,
      true,
    );
    this.accentRailMesh.position.set(
      0,
      boardThickness + 0.0048,
      -boardD * 0.5 + 0.008,
    );
    const preset = SYSTEM_PRESETS[this.system] ?? SYSTEM_PRESETS.generic;
    this.accentRailMesh.visible = Boolean(preset.showAccentRail);
    this.coverGroup.add(this.accentRailMesh);
  }

  syncGeometry() {
    if (this.disposed) return;
    const counterState = this.ctx.counter?.get?.();
    const floorY = counterState?.floorY ?? 0;
    const layout = counterState?.layout;
    const boardThickness = 0.0085;
    const boardTopY = floorY + boardThickness + 0.0044;
    const pagePlaneY = boardTopY + 0.016;

    let cx = 0;
    let cz = 0.02;
    let spreadW = layout ? layout.indentWidth * 0.88 : 2.32;
    let spreadD = layout ? layout.indentHeight * 0.72 : 1.48;

    if (this.screenRect && this.app.camera) {
      this.app.camera.updateMatrixWorld(true);
      const { left, top, width, height } = this.screenRect;
      const midX = left + width * 0.5;
      const midY = top + height * 0.5;
      const okL = this.unprojectScreenPoint(left, midY, pagePlaneY, this.hitA);
      const okR = this.unprojectScreenPoint(
        left + width,
        midY,
        pagePlaneY,
        this.hitB,
      );
      const okT = this.unprojectScreenPoint(midX, top, pagePlaneY, this.hitC);
      const okB = this.unprojectScreenPoint(
        midX,
        top + height,
        pagePlaneY,
        this.hitD,
      );
      if (okL && okR && okT && okB) {
        const w = Math.abs(this.hitB.x - this.hitA.x);
        const d = Math.abs(this.hitD.z - this.hitC.z);
        if (w > 0.5 && w < 6 && d > 0.4 && d < 5) {
          cx = (this.hitA.x + this.hitB.x) * 0.5;
          cz = (this.hitC.z + this.hitD.z) * 0.5;
          spreadW = w;
          spreadD = d;
        }
      }
    }

    const spineGap = Math.max(0.01, Math.min(0.018, spreadW * 0.006));
    const pageW = Math.max(0.2, (spreadW - spineGap) * 0.5);
    const pageD = Math.max(0.2, spreadD);
    const overhangX = Math.max(0.062, spreadW * 0.032);
    const overhangZ = Math.max(0.052, spreadD * 0.036);
    const boardW = spreadW + overhangX * 2;
    const boardD = pageD + overhangZ * 2;

    this.metrics = {
      cx,
      cz,
      floorY,
      spreadW,
      spreadD,
      spineGap,
      pageW,
      pageD,
      boardThickness,
      pageBaseY: boardTopY,
    };

    this.object.position.set(cx, floorY, cz);
    this.rebuildCoverBoard(boardW, boardD, boardThickness);

    // Dynamic paper stack thickness based on spread progression
    const maxStackH = 0.022;
    const minStackH = 0.006;
    const progress =
      this.spreadCount > 1
        ? Math.min(1, Math.max(0, this.spreadIndex / (this.spreadCount - 1)))
        : 0.4;
    const leftStackH = minStackH + (maxStackH - minStackH) * progress;
    const rightStackH = minStackH + (maxStackH - minStackH) * (1 - progress);
    const localBoardTop = boardThickness + 0.0044;
    // Inset stacked paper block away from the spine gully so striations appear ONLY on outer page edges
    const stackSpineInset = Math.min(0.14, pageW * 0.14);
    const stackOuterBleed = 0.008;
    const stackW = Math.max(0.1, pageW - stackSpineInset + stackOuterBleed);
    const stackCenterOffset = spineGap * 0.5 + stackSpineInset + stackW * 0.5;

    this.leftStackMesh.scale.set(stackW, leftStackH, pageD + 0.008);
    this.leftStackMesh.position.set(
      -stackCenterOffset,
      localBoardTop + leftStackH * 0.5,
      0,
    );

    this.rightStackMesh.scale.set(stackW, rightStackH, pageD + 0.008);
    this.rightStackMesh.position.set(
      stackCenterOffset,
      localBoardTop + rightStackH * 0.5,
      0,
    );

    // Curved top sheets sit directly on top of their stacks at the outer edge and tuck into the spine gully
    this.leftPageMesh.scale.set(pageW, 1, pageD);
    this.leftPageMesh.position.set(
      -spineGap * 0.5,
      localBoardTop + leftStackH - 0.004,
      0,
    );

    this.rightPageMesh.scale.set(pageW, 1, pageD);
    this.rightPageMesh.position.set(
      spineGap * 0.5,
      localBoardTop + rightStackH - 0.004,
      0,
    );

    // Center spine binding cord & metallic two-prong fasteners
    const spineTopY = localBoardTop + Math.max(leftStackH, rightStackH) * 0.45 + 0.004;
    this.spineCordMesh.scale.set(1, pageD * 0.96, 1);
    this.spineCordMesh.position.set(0, spineTopY - 0.002, 0);
    this.fastenerAssemblies[0].position.set(0, spineTopY + 0.002, -pageD * 0.27);
    this.fastenerAssemblies[1].position.set(0, spineTopY + 0.002, pageD * 0.27);

    // Position 4 metallic corner protectors on outer corners of board (D&D leather / CoC archival cloth)
    const preset = SYSTEM_PRESETS[this.system] ?? SYSTEM_PRESETS.generic;
    const cornerY = localBoardTop + 0.0022;
    const hw = boardW * 0.5 + 0.001;
    const hd = boardD * 0.5 + 0.001;
    const cornerConfigs = [
      { x: -hw, z: -hd, rotY: 0 },
      { x: hw, z: -hd, rotY: -Math.PI / 2 },
      { x: hw, z: hd, rotY: Math.PI },
      { x: -hw, z: hd, rotY: Math.PI / 2 },
    ];
    for (let i = 0; i < 4; i++) {
      const guard = this.cornerGuardMeshes[i];
      const cfg = cornerConfigs[i];
      guard.visible = Boolean(preset.showCornerGuards);
      guard.position.set(cfg.x, cornerY, cfg.z);
      guard.rotation.set(0, cfg.rotY, 0);
    }

    this.applyOpenPose();
  }

  applyOpenPose() {
    const t = this.openProgress;
    const eased = 1 - Math.pow(1 - t, 3);
    const scale = 0.985 + 0.015 * eased;
    this.root.scale.set(scale, Math.max(0.05, eased), scale);
    this.root.position.set(0, 0, 0);
  }

  isVisible() {
    return Boolean(this.object.visible && (this.active || this.openProgress > 0.001));
  }

  isAnimating() {
    return Boolean(
      this.turnState.active ||
        Math.abs(this.openProgress - this.targetOpen) > 0.002,
    );
  }

  frame() {
    if (this.disposed || !this.object.visible) return;
    const now = performance.now();
    let dirty = false;

    if (Math.abs(this.openProgress - this.targetOpen) > 0.001) {
      const elapsed = Math.max(0, now - this.openStartedAt);
      const frac = Math.min(1, elapsed / this.openDuration);
      this.openProgress =
        this.openStartVal + (this.targetOpen - this.openStartVal) * frac;
      if (frac >= 1) this.openProgress = this.targetOpen;
      this.applyOpenPose();
      dirty = true;
      if (this.openProgress <= 0.001 && this.targetOpen === 0) {
        this.openProgress = 0;
        this.object.visible = false;
      }
    }

    if (this.turnState.active) {
      const elapsed = Math.max(0, now - this.turnState.startedAt);
      this.turnState.progress = Math.min(
        1,
        elapsed / this.turnState.durationMs,
      );
      const localBaseY =
        this.metrics.boardThickness + 0.0044 + 0.012;
      if (this.turnState.progress >= 1) {
        this.turnState.active = false;
        this.turnState.progress = 1;
        this.turnPageMesh.visible = false;
      } else {
        this.turnPageMesh.visible = true;
        updateTurnPageGeometry(
          this.turnPageGeo,
          this.turnState.progress,
          this.turnState.direction,
          this.metrics.pageW,
          this.metrics.pageD,
          localBaseY,
        );
      }
      dirty = true;
    }

    if (dirty) {
      this.app.invalidate();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cleanups.forEach((fn) => fn());
    this.coverBoardMesh?.geometry?.dispose?.();
    this.spineStripMesh?.geometry?.dispose?.();
    this.accentRailMesh?.geometry?.dispose?.();
    this.leftStackMesh?.geometry?.dispose?.();
    this.leftPageGeo?.dispose?.();
    this.rightPageGeo?.dispose?.();
    this.turnPageGeo?.dispose?.();
    this.cornerGuardGeo?.dispose?.();
    this.coverMaterial?.dispose?.();
    this.spineMaterial?.dispose?.();
    this.paperMaterial?.dispose?.();
    this.turnPageMaterial?.dispose?.();
    this.stackMaterial?.dispose?.();
    this.hardwareMaterial?.dispose?.();
    this.accentMaterial?.dispose?.();
  }
}
