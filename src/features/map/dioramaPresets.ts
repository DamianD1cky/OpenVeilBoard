import type {
  DioramaBoat,
  DioramaBuilding,
  DioramaPoint2D,
  DioramaProp,
  DioramaRoofStyle,
  DioramaSeasonConfig,
  DioramaTree,
  DioramaTreeKind,
  MapScene,
} from "./types";

function rectRing(
  centerX: number,
  centerY: number,
  width: number,
  depth: number,
  angleDeg = 0,
): DioramaPoint2D[] {
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const localCorners = [
    { x: -halfW, y: -halfD },
    { x: halfW, y: -halfD },
    { x: halfW, y: halfD },
    { x: -halfW, y: halfD },
  ];
  return localCorners.map((pt) => ({
    x: Math.round((centerX + pt.x * cosA - pt.y * sinA) * 100) / 100,
    y: Math.round((centerY + pt.x * sinA + pt.y * cosA) * 100) / 100,
  }));
}

function octRing(
  centerX: number,
  centerY: number,
  radius: number,
): DioramaPoint2D[] {
  const pts: DioramaPoint2D[] = [];
  for (let idx = 0; idx < 8; idx += 1) {
    const angle = (idx * Math.PI) / 4 + Math.PI / 8;
    pts.push({
      x: Math.round((centerX + Math.cos(angle) * radius) * 100) / 100,
      y: Math.round((centerY + Math.sin(angle) * radius) * 100) / 100,
    });
  }
  return pts;
}

function worldToItemCoord(worldCoord: number, plotSize = 200): number {
  return Math.round(((worldCoord + plotSize * 0.5) / plotSize) * 2000);
}

function hash01(seed: number): number {
  const val = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return val - Math.floor(val);
}

function pointInRing2D(
  worldX: number,
  worldY: number,
  ring: DioramaPoint2D[],
): boolean {
  let inside = false;
  for (
    let currIdx = 0, prevIdx = ring.length - 1;
    currIdx < ring.length;
    prevIdx = currIdx++
  ) {
    const curr = ring[currIdx];
    const prev = ring[prevIdx];
    const intersects =
      curr.y > worldY !== prev.y > worldY &&
      worldX <
        ((prev.x - curr.x) * (worldY - curr.y)) / (prev.y - curr.y || 1e-6) +
          curr.x;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

const LIGURIAN_WALLS = [
  "#ebb963",
  "#de7554",
  "#f0d484",
  "#d46952",
  "#e9c27d",
  "#d88a68",
  "#edd8a3",
  "#c9634c",
  "#e6a55f",
  "#dfb088",
];

const LIGURIAN_ROOFS = [
  "#a6684f",
  "#9e7962",
  "#b47254",
  "#8e847b",
  "#ab6549",
  "#7e766e",
];

const LIGURIAN_AWNINGS = [
  "#2b5e87",
  "#32664a",
  "#b3483b",
  "#c88d3a",
  "#41637a",
];

interface TerraceSpec {
  idPrefix: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  count: number;
  depth: number;
  baseZ: number;
  minHeight: number;
  maxHeight: number;
  arcadeChance?: number;
  awningChance?: number;
  roofStyles?: DioramaRoofStyle[];
  wallPalette?: string[];
  roofPalette?: string[];
  roofTexture?: "terracotta" | "slate" | "plaster";
  seedOffset: number;
}

function buildTerraceRow(spec: TerraceSpec): DioramaBuilding[] {
  const dx = spec.endX - spec.startX;
  const dy = spec.endY - spec.startY;
  const totalLen = Math.hypot(dx, dy);
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const ux = dx / Math.max(0.01, totalLen);
  const uy = dy / Math.max(0.01, totalLen);
  const nx = -uy;
  const ny = ux;

  const wallPalette = spec.wallPalette ?? LIGURIAN_WALLS;
  const roofPalette = spec.roofPalette ?? LIGURIAN_ROOFS;
  const roofStyles = spec.roofStyles ?? ["hipped", "gabled", "hipped"];
  const list: DioramaBuilding[] = [];

  const weights: number[] = [];
  let weightSum = 0;
  for (let idx = 0; idx < spec.count; idx += 1) {
    const w = 0.78 + hash01(spec.seedOffset + idx * 3.1) * 0.44;
    weights.push(w);
    weightSum += w;
  }

  let cursor = 0;
  for (let idx = 0; idx < spec.count; idx += 1) {
    const segLen = (totalLen * weights[idx]) / weightSum;
    const hRand = hash01(spec.seedOffset + idx * 7.3 + 1.1);
    const dRand = hash01(spec.seedOffset + idx * 5.7 + 2.3);
    const wRand = hash01(spec.seedOffset + idx * 11.1 + 0.7);
    const rRand = hash01(spec.seedOffset + idx * 13.7 + 4.2);
    const actualLen = Math.max(5.5, segLen - 0.35);
    const actualDepth = spec.depth * (0.86 + dRand * 0.28);
    const centerAlong = cursor + segLen * 0.5;
    const depthShift = (dRand - 0.5) * 1.4;
    const cx = spec.startX + ux * centerAlong + nx * depthShift;
    const cy = spec.startY + uy * centerAlong + ny * depthShift;
    const height =
      spec.minHeight + hRand * (spec.maxHeight - spec.minHeight);
    const levels = Math.max(2, Math.min(5, Math.round(height / 3.6)));
    const roofStyle =
      roofStyles[Math.floor(rRand * roofStyles.length) % roofStyles.length];
    const hasAwning =
      (spec.awningChance ?? 0) > 0 &&
      hash01(spec.seedOffset + idx * 17.9) < (spec.awningChance ?? 0);
    const hasArcade =
      (spec.arcadeChance ?? 0) > 0 &&
      hash01(spec.seedOffset + idx * 19.3) < (spec.arcadeChance ?? 0);

    list.push({
      id: `${spec.idPrefix}-${idx + 1}`,
      kind: hasAwning ? "shop" : "house",
      ring: rectRing(cx, cy, actualLen, actualDepth, angleDeg),
      baseZ: spec.baseZ,
      height: Math.round(height * 10) / 10,
      levels,
      wallColor:
        wallPalette[Math.floor(wRand * wallPalette.length) % wallPalette.length],
      roofStyle,
      roofColor:
        roofPalette[
          Math.floor(hash01(spec.seedOffset + idx * 9.7) * roofPalette.length) %
            roofPalette.length
        ],
      roofTexture: spec.roofTexture ?? "terracotta",
      shutterColor:
        hash01(spec.seedOffset + idx * 23.1) > 0.25 ? "#2e6143" : "#385263",
      awningColor: hasAwning
        ? LIGURIAN_AWNINGS[
            Math.floor(hash01(spec.seedOffset + idx * 29.7) * LIGURIAN_AWNINGS.length)
          ]
        : undefined,
      awningStripeColor: "#f5ede0",
      arcade: hasArcade,
      balcony: hash01(spec.seedOffset + idx * 31.3) > 0.52,
      chimney: hash01(spec.seedOffset + idx * 37.1) > 0.56,
      windowGlow: hash01(spec.seedOffset + idx * 41.9) > 0.18,
    });
    cursor += segLen;
  }
  return list;
}

function generateGroveTrees(
  idPrefix: string,
  polygon: DioramaPoint2D[],
  baseZ: number,
  spacing: number,
  avoidBuildings: DioramaBuilding[],
  seedOffset: number,
  speciesWeights: Array<{ kind: DioramaTreeKind; color: string; deciduous?: boolean }>,
): DioramaTree[] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of polygon) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const buildingCenters = avoidBuildings.map((bld) => {
    let bx = 0;
    let by = 0;
    let maxR = 0;
    for (const pt of bld.ring) {
      bx += pt.x;
      by += pt.y;
    }
    bx /= bld.ring.length;
    by /= bld.ring.length;
    for (const pt of bld.ring) {
      maxR = Math.max(maxR, Math.hypot(pt.x - bx, pt.y - by));
    }
    return { x: bx, y: by, r: maxR + 3.2 };
  });

  const trees: DioramaTree[] = [];
  let seq = 0;
  for (let wy = minY + spacing * 0.4; wy < maxY - 2; wy += spacing) {
    for (let wx = minX + spacing * 0.4; wx < maxX - 2; wx += spacing) {
      seq += 1;
      const jx = wx + (hash01(seedOffset + seq * 3.17) - 0.5) * spacing * 0.78;
      const jy = wy + (hash01(seedOffset + seq * 5.23) - 0.5) * spacing * 0.78;
      if (!pointInRing2D(jx, jy, polygon)) continue;
      if (hash01(seedOffset + seq * 7.89) < 0.24) continue;
      let blocked = false;
      for (const bld of buildingCenters) {
        if (Math.hypot(jx - bld.x, jy - bld.y) < bld.r) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      const pickIdx =
        Math.floor(hash01(seedOffset + seq * 11.41) * speciesWeights.length) %
        speciesWeights.length;
      const species = speciesWeights[pickIdx];
      const scale = 0.78 + hash01(seedOffset + seq * 13.73) * 0.46;
      trees.push({
        id: `${idPrefix}-${trees.length + 1}`,
        x: Math.round(jx * 10) / 10,
        y: Math.round(jy * 10) / 10,
        baseZ,
        height:
          species.kind === "cypress"
            ? Math.round((11.5 + scale * 4.5) * 10) / 10
            : Math.round((8.2 + scale * 4.6) * 10) / 10,
        radius:
          species.kind === "cypress"
            ? Math.round((2.2 + scale * 1.0) * 10) / 10
            : Math.round((3.4 + scale * 2.2) * 10) / 10,
        kind: species.kind,
        color: species.color,
        deciduous: species.deciduous,
      });
    }
  }
  return trees;
}

const SHARED_SEASONS: DioramaSeasonConfig[] = [
  {
    id: "spring",
    label: "明春",
    note: "晨光清透，港湾海风微凉，坡地橄榄与花树初绽。",
    paperTint: "#f5f1e4",
    inkColor: "#26211c",
    waterColor: "#78bcc4",
    grassColor: "#9dc274",
    sunAzimuthDeg: 132,
    sunElevationDeg: 46,
    ambientTint: "#f7ecd2",
    ambientStrength: 0.04,
    particleKind: "petals",
  },
  {
    id: "summer",
    label: "盛夏",
    note: "正午日照高悬，碧海澄明，码头遮阳伞与帆船满泊。",
    paperTint: "#f8f3e3",
    inkColor: "#241f19",
    waterColor: "#58b1c4",
    grassColor: "#8cb866",
    sunAzimuthDeg: 118,
    sunElevationDeg: 58,
    ambientTint: "#fff2cc",
    ambientStrength: 0.07,
    particleKind: "none",
  },
  {
    id: "autumn",
    label: "琥珀秋",
    note: "低斜的晚秋日光铺满石阶，阔叶林转作暖金与赭红。",
    paperTint: "#f3ead9",
    inkColor: "#2b221a",
    waterColor: "#6d9da8",
    grassColor: "#b8a962",
    sunAzimuthDeg: 152,
    sunElevationDeg: 34,
    ambientTint: "#e2a25d",
    ambientStrength: 0.14,
    foliageShift: "#cf7d42",
    particleKind: "leaves",
  },
  {
    id: "winter",
    label: "霜冬",
    note: "寒潮过境，薄雪覆上石板屋顶与山坡，港湾沉静如墨。",
    paperTint: "#eef1f0",
    inkColor: "#232930",
    waterColor: "#6c8ea0",
    grassColor: "#a7b4a4",
    sunAzimuthDeg: 140,
    sunElevationDeg: 30,
    ambientTint: "#b8cce0",
    ambientStrength: 0.16,
    snowCover: 0.72,
    particleKind: "snow",
  },
  {
    id: "dusk",
    label: "暮夜雾港",
    note: "薄雾漫过石砌码头，街灯、酒馆窗棂与悬崖灯塔次第亮起——适合夜探与调查团。",
    paperTint: "#202733",
    inkColor: "#141821",
    waterColor: "#2b4358",
    grassColor: "#3e584b",
    sunAzimuthDeg: 165,
    sunElevationDeg: 24,
    ambientTint: "#24334d",
    ambientStrength: 0.56,
    nightMode: true,
    particleKind: "fog",
  },
];

const HARBOR_BUILDINGS: DioramaBuilding[] = [
  ...buildTerraceRow({
    idPrefix: "hb-front-w",
    startX: -40,
    startY: -22,
    endX: -12,
    endY: -40,
    count: 5,
    depth: 10.5,
    baseZ: 1.8,
    minHeight: 13.5,
    maxHeight: 18.2,
    arcadeChance: 0.72,
    awningChance: 0.85,
    roofStyles: ["hipped", "gabled"],
    seedOffset: 101,
  }),
  ...buildTerraceRow({
    idPrefix: "hb-front-c",
    startX: -11,
    startY: -40,
    endX: 28,
    endY: -36,
    count: 6,
    depth: 11.0,
    baseZ: 1.8,
    minHeight: 13.8,
    maxHeight: 18.8,
    arcadeChance: 0.78,
    awningChance: 0.8,
    roofStyles: ["hipped", "gabled"],
    seedOffset: 202,
  }),
  ...buildTerraceRow({
    idPrefix: "hb-front-e",
    startX: 29,
    startY: -35,
    endX: 74,
    endY: -18,
    count: 7,
    depth: 10.2,
    baseZ: 1.8,
    minHeight: 12.0,
    maxHeight: 16.5,
    arcadeChance: 0.45,
    awningChance: 0.65,
    roofStyles: ["gabled", "hipped"],
    seedOffset: 303,
  }),
  ...buildTerraceRow({
    idPrefix: "hb-front-s",
    startX: -44,
    startY: -10,
    endX: -28,
    endY: 50,
    count: 8,
    depth: 10.4,
    baseZ: 1.8,
    minHeight: 12.6,
    maxHeight: 17.6,
    arcadeChance: 0.65,
    awningChance: 0.72,
    roofStyles: ["hipped", "gabled"],
    seedOffset: 404,
  }),
  ...buildTerraceRow({
    idPrefix: "hb-tier2-n",
    startX: -14,
    startY: -56,
    endX: 46,
    endY: -52,
    count: 7,
    depth: 9.8,
    baseZ: 7.2,
    minHeight: 10.8,
    maxHeight: 15.2,
    awningChance: 0.25,
    roofStyles: ["gabled", "hipped"],
    seedOffset: 505,
  }),
  ...buildTerraceRow({
    idPrefix: "hb-tier2-e",
    startX: 48,
    startY: -50,
    endX: 86,
    endY: -36,
    count: 5,
    depth: 9.2,
    baseZ: 7.2,
    minHeight: 9.6,
    maxHeight: 13.8,
    roofStyles: ["gabled", "hipped"],
    seedOffset: 606,
  }),
  ...buildTerraceRow({
    idPrefix: "hb-tier2-w",
    startX: -66,
    startY: -22,
    endX: -60,
    endY: 38,
    count: 7,
    depth: 9.6,
    baseZ: 7.2,
    minHeight: 10.2,
    maxHeight: 14.6,
    roofStyles: ["hipped", "gabled"],
    seedOffset: 707,
  }),
  {
    id: "hb-villa-n",
    name: "山腰橄榄庄园",
    kind: "house",
    ring: rectRing(16, -74, 15, 11, -8),
    baseZ: 7.2,
    height: 11.4,
    levels: 3,
    wallColor: "#f0d494",
    roofStyle: "hipped",
    roofColor: "#b06a4d",
    roofTexture: "terracotta",
    shutterColor: "#2d6044",
    balcony: true,
    chimney: true,
    windowGlow: true,
  },
  {
    id: "hb-villa-w",
    name: "船长旧宅",
    kind: "house",
    ring: rectRing(-74, -8, 13, 10, 6),
    baseZ: 7.2,
    height: 11.2,
    levels: 3,
    wallColor: "#e6b873",
    roofStyle: "gabled",
    roofColor: "#a66449",
    roofTexture: "terracotta",
    shutterColor: "#315f45",
    chimney: true,
    windowGlow: true,
  },
  {
    id: "hb-church-nave",
    name: "圣马丁礼拜堂",
    kind: "church",
    ring: rectRing(-48, -64, 24, 14, -12),
    baseZ: 12.0,
    height: 12.6,
    levels: 2,
    wallColor: "#f3ead6",
    roofStyle: "gabled",
    roofColor: "#8f8981",
    roofTexture: "slate",
    roofPitch: 6.4,
    shutterColor: "#465850",
    arcade: true,
    windowGlow: true,
  },
  {
    id: "hb-church-tower",
    name: "圣马丁钟楼",
    kind: "tower",
    ring: rectRing(-61, -60, 7.8, 7.8, -12),
    baseZ: 12.0,
    height: 25.5,
    levels: 5,
    wallColor: "#efe4cd",
    roofStyle: "tower",
    roofColor: "#78726a",
    roofTexture: "slate",
    spireHeight: 7.8,
    windowGlow: true,
  },
  {
    id: "hb-lighthouse",
    name: "雾钟悬崖灯塔",
    kind: "landmark",
    ring: octRing(-64, 68, 5.8),
    baseZ: 8.5,
    height: 23.5,
    levels: 4,
    wallColor: "#f6f0e2",
    roofStyle: "dome",
    roofColor: "#b84b3c",
    roofTexture: "slate",
    spireHeight: 5.5,
    windowGlow: true,
    beacon: true,
  },
  {
    id: "hb-keeper-house",
    name: "守塔人石屋",
    kind: "house",
    ring: rectRing(-52, 74, 11, 8.5, -14),
    baseZ: 8.5,
    height: 8.4,
    levels: 2,
    wallColor: "#ecdcb8",
    roofStyle: "gabled",
    roofColor: "#a85c44",
    roofTexture: "terracotta",
    shutterColor: "#345e49",
    chimney: true,
    windowGlow: true,
  },
];

const HARBOR_MID_HILL_RING: DioramaPoint2D[] = [
  { x: -96, y: -96 },
  { x: 94, y: -96 },
  { x: 94, y: -42 },
  { x: 46, y: -48 },
  { x: -34, y: -52 },
  { x: -54, y: -20 },
  { x: -54, y: 48 },
  { x: -38, y: 90 },
  { x: -96, y: 90 },
];

const HARBOR_TOP_HILL_RING: DioramaPoint2D[] = [
  { x: -96, y: -96 },
  { x: -18, y: -96 },
  { x: -28, y: -52 },
  { x: -64, y: -44 },
  { x: -96, y: -32 },
];

const HARBOR_HEADLAND_RING: DioramaPoint2D[] = [
  { x: -92, y: 50 },
  { x: -42, y: 56 },
  { x: -38, y: 90 },
  { x: -92, y: 90 },
];

const MEDITERRANEAN_SPECIES: Array<{
  kind: DioramaTreeKind;
  color: string;
  deciduous?: boolean;
}> = [
  { kind: "pine", color: "#5c8648" },
  { kind: "pine", color: "#517a41" },
  { kind: "oak", color: "#76a355", deciduous: true },
  { kind: "olive", color: "#80a364" },
  { kind: "olive", color: "#75985b" },
  { kind: "cypress", color: "#49713f" },
  { kind: "cypress", color: "#3f6538" },
  { kind: "oak", color: "#68944c", deciduous: true },
  { kind: "oak", color: "#83ab5f", deciduous: true },
  { kind: "pine", color: "#628b4d" },
  { kind: "olive", color: "#87a86b" },
  { kind: "blossom", color: "#e8b4be", deciduous: true },
];

const HARBOR_TREES: DioramaTree[] = [
  ...generateGroveTrees(
    "ht-top",
    HARBOR_TOP_HILL_RING,
    12.0,
    9.5,
    HARBOR_BUILDINGS,
    811,
    MEDITERRANEAN_SPECIES,
  ),
  ...generateGroveTrees(
    "ht-mid",
    HARBOR_MID_HILL_RING,
    7.2,
    9.8,
    HARBOR_BUILDINGS,
    917,
    MEDITERRANEAN_SPECIES,
  ).filter(
    (tree) =>
      !pointInRing2D(tree.x, tree.y, HARBOR_TOP_HILL_RING) &&
      !pointInRing2D(tree.x, tree.y, HARBOR_HEADLAND_RING),
  ),
  ...generateGroveTrees(
    "ht-head",
    HARBOR_HEADLAND_RING,
    8.5,
    9.2,
    HARBOR_BUILDINGS,
    1021,
    MEDITERRANEAN_SPECIES,
  ),
  { id: "ht-plaza-1", x: -24, y: 72, baseZ: 1.8, height: 9.5, radius: 4.2, kind: "blossom", color: "#e6b0bc", deciduous: true },
  { id: "ht-plaza-2", x: -34, y: -46, baseZ: 7.2, height: 10.5, radius: 4.4, kind: "blossom", color: "#e9b5c0", deciduous: true },
];

const HARBOR_BOATS: DioramaBoat[] = [
  { id: "boat-p1", x: 18, y: -4, angleDeg: 118, length: 10.5, width: 3.7, hullColor: "#f6f0e2", stripeColor: "#2a5d8a", kind: "skiff", phase: 0.2 },
  { id: "boat-p2", x: 25, y: -1, angleDeg: 114, length: 11.2, width: 3.9, hullColor: "#f4ede0", stripeColor: "#b84437", kind: "skiff", phase: 1.1 },
  { id: "boat-p3", x: 32, y: 2, angleDeg: 122, length: 10.2, width: 3.6, hullColor: "#2b5e87", stripeColor: "#e6b445", kind: "skiff", phase: 2.0 },
  { id: "boat-p4", x: 39, y: 5, angleDeg: 116, length: 11.8, width: 4.1, hullColor: "#f5efe1", stripeColor: "#337551", kind: "sailboat", phase: 2.8 },
  { id: "boat-p5", x: 64, y: 12, angleDeg: 142, length: 11.4, width: 3.9, hullColor: "#f3ece0", stripeColor: "#b84738", kind: "skiff", phase: 3.4 },
  { id: "boat-p6", x: 70, y: 18, angleDeg: 145, length: 12.5, width: 4.3, hullColor: "#f6f0e2", stripeColor: "#2a5d8a", kind: "sailboat", phase: 4.1 },
  { id: "boat-p7", x: 76, y: 25, angleDeg: 138, length: 10.4, width: 3.7, hullColor: "#327252", stripeColor: "#f4ebd7", kind: "skiff", phase: 4.9 },
  { id: "boat-w1", x: -4, y: 16, angleDeg: 24, length: 9.8, width: 3.5, hullColor: "#f5efe1", stripeColor: "#2a5d8a", kind: "skiff", phase: 0.6 },
  { id: "boat-w2", x: -2, y: 25, angleDeg: 18, length: 10.6, width: 3.8, hullColor: "#b84738", stripeColor: "#f3ead6", kind: "skiff", phase: 1.9 },
  { id: "boat-w3", x: 2, y: 34, angleDeg: 12, length: 11.2, width: 4.0, hullColor: "#f6f0e2", stripeColor: "#337551", kind: "skiff", phase: 3.0 },
  { id: "boat-w4", x: 10, y: 45, angleDeg: -14, length: 10.2, width: 3.6, hullColor: "#f3ece0", stripeColor: "#c88d3a", kind: "skiff", phase: 5.1 },
  { id: "boat-b1", x: 24, y: 22, angleDeg: 28, length: 14.2, width: 5.0, hullColor: "#f6f0e2", stripeColor: "#2a5d8a", kind: "sailboat", phase: 0.4 },
  { id: "boat-b2", x: 48, y: 30, angleDeg: -16, length: 15.6, width: 5.4, hullColor: "#f3ece0", stripeColor: "#b84437", kind: "sailboat", phase: 1.7 },
  { id: "boat-b3", x: 64, y: 58, angleDeg: 40, length: 16.4, width: 5.6, hullColor: "#2b5e87", stripeColor: "#e6b445", kind: "sailboat", phase: 3.1 },
  { id: "boat-b4", x: 30, y: 54, angleDeg: -34, length: 12.8, width: 4.5, hullColor: "#f5efe1", stripeColor: "#337551", kind: "sailboat", phase: 4.4 },
  { id: "boat-b5", x: 82, y: 44, angleDeg: 12, length: 13.8, width: 4.8, hullColor: "#f6f0e2", stripeColor: "#2a5d8a", kind: "sailboat", phase: 2.5 },
  { id: "boat-b6", x: 46, y: 78, angleDeg: 20, length: 14.0, width: 4.9, hullColor: "#327252", stripeColor: "#f4ebd7", kind: "sailboat", phase: 5.2 },
  { id: "boat-b7", x: 76, y: 78, angleDeg: -22, length: 13.0, width: 4.6, hullColor: "#f4ede0", stripeColor: "#b84738", kind: "sailboat", phase: 1.3 },
];

const HARBOR_PROPS: DioramaProp[] = [
  { id: "prop-pier-1", kind: "pier", x: 10, y: -12, baseZ: 1.2, angleDeg: 30, length: 26, width: 5.2, color: "#a88760" },
  { id: "prop-pier-2", kind: "pier", x: 56, y: -2, baseZ: 1.2, angleDeg: 58, length: 24, width: 4.8, color: "#a88760" },
  { id: "prop-stairs-1", kind: "stairs", x: -32, y: -44, baseZ: 1.8, angleDeg: -102, length: 14, width: 5.2, height: 5.4, steps: 7, color: "#ded2bc" },
  { id: "prop-stairs-2", kind: "stairs", x: -48, y: -48, baseZ: 7.2, angleDeg: -96, length: 12, width: 5.0, height: 4.8, steps: 6, color: "#ded2bc" },
  { id: "prop-stairs-3", kind: "stairs", x: -46, y: 54, baseZ: 1.8, angleDeg: 148, length: 15, width: 4.8, height: 6.7, steps: 8, color: "#ded2bc" },
  { id: "prop-fountain", kind: "fountain", x: -19, y: -14, baseZ: 1.95, width: 6.4, color: "#d8cdb8" },
  { id: "prop-umb-1", kind: "umbrella", x: -28, y: -22, baseZ: 1.95, width: 4.2, color: "#f6efe0", accentColor: "#2b5e87" },
  { id: "prop-umb-2", kind: "umbrella", x: -19, y: -26, baseZ: 1.95, width: 4.2, color: "#2b5e87", accentColor: "#f6efe0" },
  { id: "prop-umb-3", kind: "umbrella", x: -9, y: -28, baseZ: 1.95, width: 4.2, color: "#f6efe0", accentColor: "#b84738" },
  { id: "prop-umb-4", kind: "umbrella", x: 2, y: -27, baseZ: 1.95, width: 4.2, color: "#32664a", accentColor: "#f6efe0" },
  { id: "prop-umb-5", kind: "umbrella", x: 14, y: -26, baseZ: 1.95, width: 4.2, color: "#f6efe0", accentColor: "#2b5e87" },
  { id: "prop-umb-6", kind: "umbrella", x: -31, y: 2, baseZ: 1.95, width: 4.0, color: "#ebdab5", accentColor: "#336b4a" },
  { id: "prop-umb-7", kind: "umbrella", x: -29, y: 14, baseZ: 1.95, width: 4.0, color: "#f6efe0", accentColor: "#2b5e87" },
  { id: "prop-umb-8", kind: "umbrella", x: -26, y: 26, baseZ: 1.95, width: 4.0, color: "#b84738", accentColor: "#f6efe0" },
  { id: "prop-bol-1", kind: "bollard", x: -14, y: -15, baseZ: 1.8 },
  { id: "prop-bol-2", kind: "bollard", x: -21, y: 10, baseZ: 1.8 },
  { id: "prop-bol-3", kind: "bollard", x: -17, y: 34, baseZ: 1.8 },
  { id: "prop-bol-4", kind: "bollard", x: 26, y: -19, baseZ: 1.8 },
  { id: "prop-bol-5", kind: "bollard", x: 46, y: -12, baseZ: 1.8 },
  { id: "prop-bol-6", kind: "bollard", x: 72, y: -9, baseZ: 1.8 },
  { id: "prop-lamp-1", kind: "lamp", x: -22, y: -28, baseZ: 1.95, height: 6.2 },
  { id: "prop-lamp-2", kind: "lamp", x: 2, y: -28, baseZ: 1.95, height: 6.2 },
  { id: "prop-lamp-3", kind: "lamp", x: 32, y: -24, baseZ: 1.8, height: 6.2 },
  { id: "prop-lamp-4", kind: "lamp", x: 64, y: -12, baseZ: 1.8, height: 6.2 },
  { id: "prop-lamp-5", kind: "lamp", x: -28, y: -2, baseZ: 1.95, height: 6.2 },
  { id: "prop-lamp-6", kind: "lamp", x: -24, y: 34, baseZ: 1.95, height: 6.2 },
  { id: "prop-lamp-7", kind: "lamp", x: -8, y: 54, baseZ: 1.8, height: 6.2 },
  { id: "prop-lamp-8", kind: "lamp", x: -42, y: -48, baseZ: 12.0, height: 6.2 },
  { id: "prop-lamp-9", kind: "lamp", x: -52, y: 64, baseZ: 8.5, height: 6.2 },
  { id: "prop-crate-1", kind: "crates", x: 42, y: -16, baseZ: 1.8, width: 4.5, color: "#b58b5b" },
  { id: "prop-crate-2", kind: "crates", x: -12, y: 44, baseZ: 1.8, width: 4.0, color: "#a87e4e" },
  { id: "prop-crate-3", kind: "crates", x: 76, y: -12, baseZ: 1.8, width: 4.2, color: "#9c7548" },
];

const CANAL_WALLS = [
  "#8c4a3e",
  "#d9b47a",
  "#5c7078",
  "#b8634c",
  "#e0c99d",
  "#6c7d6a",
  "#cf8765",
  "#7b5548",
  "#d4be98",
];

const CANAL_ROOFS = [
  "#4f545c",
  "#9c5c44",
  "#574f4c",
  "#615b54",
  "#464c54",
];

const CANAL_BUILDINGS: DioramaBuilding[] = [
  ...buildTerraceRow({
    idPrefix: "cb-nw-front",
    startX: -88,
    startY: -26,
    endX: -24,
    endY: -26,
    count: 6,
    depth: 13,
    baseZ: 2.0,
    minHeight: 15.2,
    maxHeight: 20.4,
    arcadeChance: 0.55,
    awningChance: 0.65,
    roofStyles: ["gabled", "gabled", "hipped"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1101,
  }),
  ...buildTerraceRow({
    idPrefix: "cb-nw-back",
    startX: -88,
    startY: -54,
    endX: -24,
    endY: -54,
    count: 5,
    depth: 14,
    baseZ: 2.0,
    minHeight: 14.4,
    maxHeight: 18.8,
    roofStyles: ["gabled", "hipped"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1202,
  }),
  ...buildTerraceRow({
    idPrefix: "cb-nw-top",
    startX: -86,
    startY: -80,
    endX: -26,
    endY: -80,
    count: 5,
    depth: 13,
    baseZ: 2.0,
    minHeight: 13.5,
    maxHeight: 17.6,
    roofStyles: ["hipped", "gabled"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1303,
  }),
  ...buildTerraceRow({
    idPrefix: "cb-ne-front",
    startX: 28,
    startY: -26,
    endX: 88,
    endY: -26,
    count: 5,
    depth: 13,
    baseZ: 2.0,
    minHeight: 14.8,
    maxHeight: 18.6,
    arcadeChance: 0.7,
    awningChance: 0.72,
    roofStyles: ["gabled", "hipped"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1404,
  }),
  ...buildTerraceRow({
    idPrefix: "cb-ne-top",
    startX: 28,
    startY: -82,
    endX: 88,
    endY: -82,
    count: 5,
    depth: 13,
    baseZ: 2.0,
    minHeight: 14.0,
    maxHeight: 17.8,
    roofStyles: ["hipped", "gabled"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1505,
  }),
  {
    id: "cb-6",
    name: "市政钟楼",
    kind: "tower",
    ring: rectRing(52, -54, 11.5, 11.5, 0),
    baseZ: 2.2,
    height: 31.0,
    levels: 6,
    wallColor: "#e6dac2",
    roofStyle: "tower",
    roofColor: "#638f86",
    roofTexture: "slate",
    spireHeight: 9.5,
    windowGlow: true,
    beacon: true,
  },
  {
    id: "cb-7",
    name: "旧城议事厅",
    kind: "landmark",
    ring: rectRing(74, -54, 19, 15, 0),
    baseZ: 2.2,
    height: 18.0,
    levels: 4,
    wallColor: "#ebe0ca",
    roofStyle: "hipped",
    roofColor: "#62827b",
    roofTexture: "slate",
    shutterColor: "#3b524c",
    arcade: true,
    chimney: true,
    windowGlow: true,
  },
  ...buildTerraceRow({
    idPrefix: "cb-sw-east",
    startX: -34,
    startY: 26,
    endX: -34,
    endY: 86,
    count: 5,
    depth: 13,
    baseZ: 2.0,
    minHeight: 14.5,
    maxHeight: 18.6,
    arcadeChance: 0.4,
    awningChance: 0.55,
    roofStyles: ["gabled", "hipped"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1606,
  }),
  ...buildTerraceRow({
    idPrefix: "cb-se-front",
    startX: 30,
    startY: 32,
    endX: 88,
    endY: 32,
    count: 5,
    depth: 15,
    baseZ: 2.0,
    minHeight: 13.5,
    maxHeight: 17.5,
    arcadeChance: 0.35,
    awningChance: 0.4,
    roofStyles: ["gabled", "gabled", "hipped"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1707,
  }),
  ...buildTerraceRow({
    idPrefix: "cb-se-south",
    startX: 30,
    startY: 64,
    endX: 88,
    endY: 64,
    count: 5,
    depth: 15,
    baseZ: 2.0,
    minHeight: 14.2,
    maxHeight: 18.2,
    roofStyles: ["hipped", "gabled"],
    wallPalette: CANAL_WALLS,
    roofPalette: CANAL_ROOFS,
    roofTexture: "slate",
    seedOffset: 1808,
  }),
];

const CANAL_PARK_RING: DioramaPoint2D[] = [
  { x: -88, y: 22 },
  { x: -54, y: 22 },
  { x: -54, y: 86 },
  { x: -88, y: 86 },
];

const CANAL_TREES: DioramaTree[] = [
  ...generateGroveTrees(
    "ct-park",
    CANAL_PARK_RING,
    2.2,
    10.5,
    CANAL_BUILDINGS,
    2026,
    [
      { kind: "oak", color: "#72a052", deciduous: true },
      { kind: "oak", color: "#659148", deciduous: true },
      { kind: "blossom", color: "#e8b4be", deciduous: true },
      { kind: "cypress", color: "#4b7140" },
    ],
  ),
  { id: "ct-q1", x: -18, y: -38, baseZ: 2.0, height: 11, radius: 4.1, kind: "oak", color: "#7ba758", deciduous: true },
  { id: "ct-q2", x: -18, y: -62, baseZ: 2.0, height: 11.4, radius: 4.3, kind: "oak", color: "#719e52", deciduous: true },
  { id: "ct-q3", x: -18, y: -84, baseZ: 2.0, height: 10.8, radius: 4.0, kind: "oak", color: "#6b974d", deciduous: true },
  { id: "ct-q4", x: 18, y: -42, baseZ: 2.0, height: 11.2, radius: 4.2, kind: "oak", color: "#7ca859", deciduous: true },
  { id: "ct-q5", x: 18, y: -68, baseZ: 2.0, height: 11.6, radius: 4.4, kind: "oak", color: "#729e51", deciduous: true },
  { id: "ct-q6", x: 18, y: 38, baseZ: 2.0, height: 11.0, radius: 4.2, kind: "oak", color: "#6f9a4f", deciduous: true },
  { id: "ct-q7", x: 18, y: 66, baseZ: 2.0, height: 11.5, radius: 4.3, kind: "oak", color: "#76a254", deciduous: true },
  { id: "ct-q8", x: -18, y: 38, baseZ: 2.0, height: 11.2, radius: 4.2, kind: "oak", color: "#7ba758", deciduous: true },
  { id: "ct-q9", x: -18, y: 68, baseZ: 2.0, height: 11.5, radius: 4.4, kind: "oak", color: "#6d984e", deciduous: true },
  { id: "ct-q10", x: -46, y: -15, baseZ: 2.0, height: 10.5, radius: 3.9, kind: "oak", color: "#73a053", deciduous: true },
  { id: "ct-q11", x: -74, y: -15, baseZ: 2.0, height: 10.8, radius: 4.0, kind: "oak", color: "#6a954c", deciduous: true },
  { id: "ct-q12", x: 52, y: 16, baseZ: 2.0, height: 10.6, radius: 4.0, kind: "oak", color: "#75a154", deciduous: true },
  { id: "ct-q13", x: 78, y: 16, baseZ: 2.0, height: 11.0, radius: 4.1, kind: "oak", color: "#6c974d", deciduous: true },
];

export const DIORAMA_MAP_SCENES: MapScene[] = [
  {
    id: "diorama-harbor-town",
    folder: "微缩纸模沙盘（自研纯净版）",
    title: "雾钟港 · 帕尔玛海湾沙盘",
    subtitle:
      "360° 可旋转手绘等轴测微缩港镇 · 支持季节/雾夜切换、落棋测距与双击直达战斗子图",
    systemTag: "3D 微缩沙盘",
    width: 2000,
    height: 2000,
    renderMode: "diorama",
    playerSrc: "",
    grid: {
      type: "square",
      sizePx: 100,
      offsetX: 0,
      offsetY: 0,
      unitPerCell: 10,
      unitLabel: "m",
      opacity: 0,
      color: "#2c241b",
      measurement: "euclidean",
    },
    fogEnabled: false,
    fogShapes: [],
    diorama: {
      code: "SHEET 01 · HARBOR DIORAMA",
      region: "利古里亚式海岸 · 据点沙盘",
      place: "雾钟港广场与悬崖灯塔",
      coordinates: "44.3031° N · 9.2095° E",
      plotSize: 200,
      slabDepth: 11,
      northAngleDeg: -28,
      defaultSeason: "spring",
      palette: {
        paper: "#f5f1e4",
        ink: "#26211c",
        slabTop: "#e6dac0",
        slabSide: "#cbb998",
        water: "#78bcc4",
        sand: "#ead8a8",
        quay: "#dfd2ba",
        plaza: "#e9dec6",
        road: "#c4b9ae",
        grass: "#9dc274",
        hill: "#89b266",
      },
      terrains: [
        {
          id: "ht-bay",
          kind: "water",
          elevation: 0,
          ring: [
            { x: -10, y: -15 },
            { x: 100, y: -15 },
            { x: 100, y: 100 },
            { x: -18, y: 100 },
          ],
        },
        {
          id: "ht-beach",
          kind: "sand",
          elevation: 0.5,
          ring: [
            { x: -12, y: 66 },
            { x: 24, y: 74 },
            { x: 18, y: 94 },
            { x: -22, y: 92 },
          ],
        },
        {
          id: "ht-quay",
          kind: "quay",
          elevation: 1.8,
          thickness: 1.8,
          ring: [
            { x: -55, y: -50 },
            { x: 76, y: -45 },
            { x: 86, y: -8 },
            { x: 52, y: -10 },
            { x: 22, y: -22 },
            { x: -14, y: -18 },
            { x: -24, y: 12 },
            { x: -16, y: 44 },
            { x: 8, y: 62 },
            { x: -34, y: 72 },
            { x: -60, y: 45 },
          ],
        },
        {
          id: "ht-plaza",
          kind: "plaza",
          elevation: 1.95,
          ring: [
            { x: -34, y: -24 },
            { x: 18, y: -26 },
            { x: 12, y: -10 },
            { x: -18, y: -4 },
            { x: -28, y: 34 },
            { x: -38, y: 26 },
          ],
        },
        {
          id: "ht-hill-mid",
          kind: "hill",
          elevation: 7.2,
          thickness: 5.4,
          ring: [
            { x: -100, y: -100 },
            { x: 96, y: -100 },
            { x: 96, y: -38 },
            { x: 48, y: -46 },
            { x: -36, y: -50 },
            { x: -52, y: -20 },
            { x: -54, y: 48 },
            { x: -36, y: 92 },
            { x: -100, y: 92 },
          ],
        },
        {
          id: "ht-hill-top",
          kind: "grass",
          elevation: 12.0,
          thickness: 4.8,
          ring: [
            { x: -100, y: -100 },
            { x: -16, y: -100 },
            { x: -26, y: -50 },
            { x: -64, y: -42 },
            { x: -100, y: -30 },
          ],
        },
        {
          id: "ht-headland",
          kind: "grass",
          elevation: 8.5,
          thickness: 6.7,
          ring: [
            { x: -94, y: 48 },
            { x: -42, y: 56 },
            { x: -36, y: 92 },
            { x: -94, y: 92 },
          ],
        },
      ],
      buildings: HARBOR_BUILDINGS,
      trees: HARBOR_TREES,
      boats: HARBOR_BOATS,
      props: HARBOR_PROPS,
      walkers: [
        {
          id: "wk-1",
          points: [
            { x: -30, y: -22, z: 1.95 },
            { x: 18, y: -26, z: 1.95 },
            { x: 46, y: -18, z: 1.8 },
            { x: 18, y: -26, z: 1.95 },
          ],
          speed: 4.2,
          phase: 0.1,
          coatColor: "#335c7d",
          hatColor: "#d9c49e",
          lantern: true,
        },
        {
          id: "wk-2",
          points: [
            { x: -32, y: 26, z: 1.95 },
            { x: -26, y: -14, z: 1.95 },
            { x: -6, y: -20, z: 1.95 },
            { x: -26, y: -14, z: 1.95 },
          ],
          speed: 3.6,
          phase: 0.5,
          coatColor: "#a84438",
          hatColor: "#2e2822",
        },
        {
          id: "wk-3",
          points: [
            { x: -22, y: 42, z: 1.8 },
            { x: -2, y: 58, z: 1.8 },
            { x: -18, y: 62, z: 1.8 },
          ],
          speed: 3.1,
          phase: 0.8,
          coatColor: "#466e54",
          lantern: true,
        },
        {
          id: "wk-4",
          points: [
            { x: -50, y: -48, z: 12.0 },
            { x: -34, y: -52, z: 12.0 },
            { x: -46, y: -46, z: 12.0 },
          ],
          speed: 2.8,
          phase: 0.35,
          coatColor: "#63536b",
          lantern: true,
        },
        {
          id: "wk-5",
          points: [
            { x: 6, y: -16, z: 1.8 },
            { x: 24, y: -22, z: 1.8 },
            { x: 50, y: -14, z: 1.8 },
          ],
          speed: 3.9,
          phase: 0.65,
          coatColor: "#c78b3c",
          hatColor: "#efe4cc",
        },
      ],
      seasons: SHARED_SEASONS,
      cameras: [
        {
          id: "iso",
          label: "等轴总览",
          yaw: 44,
          pitch: 36,
          zoom: 1.04,
          targetX: -2,
          targetY: 2,
          targetZ: 4,
        },
        {
          id: "bird",
          label: "俯瞰测绘",
          yaw: 22,
          pitch: 70,
          zoom: 1.12,
          targetX: 0,
          targetY: 0,
          targetZ: 2,
        },
        {
          id: "harbor",
          label: "港湾码头",
          yaw: 68,
          pitch: 27,
          zoom: 1.52,
          targetX: 6,
          targetY: -12,
          targetZ: 4,
        },
        {
          id: "church",
          label: "圣马丁钟楼",
          yaw: 124,
          pitch: 31,
          zoom: 1.65,
          targetX: -46,
          targetY: -54,
          targetZ: 16,
        },
        {
          id: "lighthouse",
          label: "悬崖灯塔",
          yaw: 18,
          pitch: 28,
          zoom: 1.7,
          targetX: -54,
          targetY: 60,
          targetZ: 14,
        },
      ],
      legend: [
        {
          id: "leg-buildings",
          label: "彩绘港镇建筑",
          detail: "码头商馆、酒馆与山腰别墅",
          count: HARBOR_BUILDINGS.length,
          swatch: "#de7554",
          cameraId: "harbor",
        },
        {
          id: "leg-landmarks",
          label: "地标建筑",
          detail: "圣马丁钟楼 & 悬崖灯塔",
          count: 2,
          swatch: "#b84b3c",
          cameraId: "church",
        },
        {
          id: "leg-boats",
          label: "港湾泊船",
          detail: "随波轻晃的帆船与渔舟",
          count: HARBOR_BOATS.length,
          swatch: "#2a5d8a",
          cameraId: "harbor",
        },
        {
          id: "leg-trees",
          label: "山坡林木",
          detail: "丝柏、橄榄树与季相落叶林",
          count: HARBOR_TREES.length,
          swatch: "#6b9950",
          cameraId: "iso",
        },
      ],
    },
    items: [
      {
        id: "dh-p1",
        kind: "token",
        layer: "CHARACTER",
        label: "林恩",
        subtitle: "调查队 · 广场集合",
        faction: "player",
        color: "#2b7a9b",
        size: 1,
        x: worldToItemCoord(-16),
        y: worldToItemCoord(-6),
        rotation: 0,
        hp: 18,
        maxHp: 20,
        ac: 15,
      },
      {
        id: "dh-p2",
        kind: "token",
        layer: "CHARACTER",
        label: "铁锤",
        subtitle: "护卫 · 码头巡视",
        faction: "player",
        color: "#c8862a",
        size: 1,
        x: worldToItemCoord(-4),
        y: worldToItemCoord(-16),
        rotation: 0,
        hp: 24,
        maxHp: 24,
        ac: 18,
      },
      {
        id: "dh-e1",
        kind: "token",
        layer: "CHARACTER",
        label: "灯塔暗哨",
        subtitle: "GM 隐藏潜伏者",
        faction: "enemy",
        color: "#c94038",
        size: 1,
        x: worldToItemCoord(-52),
        y: worldToItemCoord(62),
        rotation: 0,
        hp: 16,
        maxHp: 16,
        hidden: true,
      },
      {
        id: "dh-pin-1",
        kind: "pin",
        layer: "NOTE",
        label: "进入 · 帕尔玛弗洛拉岛 2D 战术图",
        color: "#d9a74a",
        x: worldToItemCoord(26),
        y: worldToItemCoord(-30),
        targetMapId: "wm-palma-flora",
      },
      {
        id: "dh-pin-2",
        kind: "pin",
        layer: "NOTE",
        label: "进入 · A0 溺水船员海滩遭遇战",
        color: "#2b7a9b",
        x: worldToItemCoord(6),
        y: worldToItemCoord(76),
        targetMapId: "sw-a0",
      },
      {
        id: "dh-pin-3",
        kind: "pin",
        layer: "NOTE",
        label: "乘船 → 罗盘玫瑰号沉船甲板",
        color: "#c84c3e",
        x: worldToItemCoord(62),
        y: worldToItemCoord(44),
        targetMapId: "sw-c1-main",
      },
    ],
  },
  {
    id: "diorama-canal-quarter",
    folder: "微缩纸模沙盘（自研纯净版）",
    title: "雾巷旧城 · 运河调查街区",
    subtitle:
      "双桥十字运河街区微缩沙盘 · 推荐切至「暮夜雾港」开启煤气街灯与暖窗灯火",
    systemTag: "3D 调查街区",
    width: 2000,
    height: 2000,
    renderMode: "diorama",
    playerSrc: "",
    grid: {
      type: "square",
      sizePx: 100,
      offsetX: 0,
      offsetY: 0,
      unitPerCell: 10,
      unitLabel: "m",
      opacity: 0,
      color: "#2c241b",
      measurement: "euclidean",
    },
    fogEnabled: false,
    fogShapes: [],
    diorama: {
      code: "SHEET 02 · CANAL QUARTER",
      region: "旧城运河区 · 调查沙盘",
      place: "双石桥与市政钟楼广场",
      coordinates: "52.3635° N · 4.8960° E",
      plotSize: 200,
      slabDepth: 11,
      northAngleDeg: 14,
      defaultSeason: "dusk",
      palette: {
        paper: "#f5f1e4",
        ink: "#26211c",
        slabTop: "#e2d8c5",
        slabSide: "#c3b49b",
        water: "#6da9b3",
        sand: "#e4d6b5",
        quay: "#d5cbb8",
        plaza: "#e5dcc9",
        road: "#beb4a9",
        grass: "#8eb56c",
        hill: "#82a862",
      },
      terrains: [
        {
          id: "cq-canal-ns",
          kind: "canal",
          elevation: 0,
          ring: [
            { x: -13, y: -100 },
            { x: 13, y: -100 },
            { x: 13, y: 100 },
            { x: -13, y: 100 },
          ],
        },
        {
          id: "cq-canal-ew",
          kind: "canal",
          elevation: 0,
          ring: [
            { x: -100, y: -11 },
            { x: 100, y: -11 },
            { x: 100, y: 11 },
            { x: -100, y: 11 },
          ],
        },
        {
          id: "cq-nw",
          kind: "quay",
          elevation: 2.0,
          thickness: 2.0,
          ring: [
            { x: -96, y: -96 },
            { x: -13, y: -96 },
            { x: -13, y: -11 },
            { x: -96, y: -11 },
          ],
        },
        {
          id: "cq-ne",
          kind: "plaza",
          elevation: 2.0,
          thickness: 2.0,
          ring: [
            { x: 13, y: -96 },
            { x: 96, y: -96 },
            { x: 96, y: -11 },
            { x: 13, y: -11 },
          ],
        },
        {
          id: "cq-sw",
          kind: "quay",
          elevation: 2.0,
          thickness: 2.0,
          ring: [
            { x: -96, y: 11 },
            { x: -13, y: 11 },
            { x: -13, y: 96 },
            { x: -96, y: 96 },
          ],
        },
        {
          id: "cq-sw-park",
          kind: "grass",
          elevation: 2.2,
          ring: [
            { x: -90, y: 20 },
            { x: -52, y: 20 },
            { x: -52, y: 88 },
            { x: -90, y: 88 },
          ],
        },
        {
          id: "cq-se",
          kind: "quay",
          elevation: 2.0,
          thickness: 2.0,
          ring: [
            { x: 13, y: 11 },
            { x: 96, y: 11 },
            { x: 96, y: 96 },
            { x: 13, y: 96 },
          ],
        },
      ],
      buildings: CANAL_BUILDINGS,
      trees: CANAL_TREES,
      boats: [
        { id: "cb-boat-1", x: 0, y: -62, angleDeg: 90, length: 16, width: 4.8, hullColor: "#4f3f36", stripeColor: "#c88a42", kind: "barge", phase: 0.4 },
        { id: "cb-boat-2", x: -58, y: 0, angleDeg: 0, length: 15, width: 4.6, hullColor: "#394f5e", stripeColor: "#e6d8bd", kind: "barge", phase: 2.1 },
        { id: "cb-boat-3", x: 64, y: 2, angleDeg: 180, length: 12, width: 4.0, hullColor: "#7a3b34", stripeColor: "#f0e4cc", kind: "skiff", phase: 3.7 },
        { id: "cb-boat-4", x: 2, y: 48, angleDeg: -90, length: 14.5, width: 4.5, hullColor: "#465246", stripeColor: "#e2cfab", kind: "barge", phase: 1.5 },
        { id: "cb-boat-5", x: -34, y: -2, angleDeg: 6, length: 11.5, width: 3.8, hullColor: "#f3ead6", stripeColor: "#2d526e", kind: "skiff", phase: 4.8 },
      ],
      props: [
        { id: "cq-bridge-1", kind: "bridge", x: 0, y: -24, baseZ: 2.1, angleDeg: 0, length: 30, width: 9.5, color: "#cfc2ac" },
        { id: "cq-bridge-2", kind: "bridge", x: 26, y: 0, baseZ: 2.1, angleDeg: 90, length: 26, width: 9.5, color: "#cfc2ac" },
        { id: "cq-fountain", kind: "fountain", x: 32, y: -62, baseZ: 2.0, width: 6.8, color: "#d7ccb7" },
        { id: "cq-umb-1", kind: "umbrella", x: 26, y: -20, baseZ: 2.0, width: 4.2, color: "#f5eee0", accentColor: "#2d526e" },
        { id: "cq-umb-2", kind: "umbrella", x: 46, y: -20, baseZ: 2.0, width: 4.2, color: "#8c3b34", accentColor: "#f5eee0" },
        { id: "cq-lamp-1", kind: "lamp", x: -17, y: -16, baseZ: 2.0, height: 6.8 },
        { id: "cq-lamp-2", kind: "lamp", x: 17, y: -16, baseZ: 2.0, height: 6.8 },
        { id: "cq-lamp-3", kind: "lamp", x: -17, y: 16, baseZ: 2.0, height: 6.8 },
        { id: "cq-lamp-4", kind: "lamp", x: 17, y: 16, baseZ: 2.0, height: 6.8 },
        { id: "cq-lamp-5", kind: "lamp", x: -58, y: -16, baseZ: 2.0, height: 6.8 },
        { id: "cq-lamp-6", kind: "lamp", x: 58, y: 16, baseZ: 2.0, height: 6.8 },
        { id: "cq-lamp-7", kind: "lamp", x: 38, y: -48, baseZ: 2.0, height: 6.8 },
        { id: "cq-lamp-8", kind: "lamp", x: -64, y: 46, baseZ: 2.2, height: 6.8 },
        { id: "cq-crates", kind: "crates", x: 22, y: 34, baseZ: 2.0, width: 4.6, color: "#a87e4e" },
      ],
      walkers: [
        {
          id: "cwk-1",
          points: [
            { x: -60, y: -18, z: 2.0 },
            { x: -18, y: -24, z: 2.0 },
            { x: 24, y: -24, z: 2.0 },
            { x: 24, y: 24, z: 2.0 },
            { x: 24, y: -24, z: 2.0 },
            { x: -18, y: -24, z: 2.0 },
          ],
          speed: 4.5,
          phase: 0.15,
          coatColor: "#384b5c",
          hatColor: "#24211e",
          lantern: true,
        },
        {
          id: "cwk-2",
          points: [
            { x: -18, y: 74, z: 2.0 },
            { x: -18, y: 18, z: 2.0 },
            { x: -68, y: 18, z: 2.0 },
          ],
          speed: 3.4,
          phase: 0.6,
          coatColor: "#7c3f38",
          lantern: true,
        },
        {
          id: "cwk-3",
          points: [
            { x: 24, y: -74, z: 2.0 },
            { x: 24, y: -36, z: 2.0 },
            { x: 54, y: -36, z: 2.0 },
          ],
          speed: 3.8,
          phase: 0.4,
          coatColor: "#4e6352",
          lantern: true,
        },
      ],
      seasons: SHARED_SEASONS,
      cameras: [
        {
          id: "iso",
          label: "等轴总览",
          yaw: 45,
          pitch: 36,
          zoom: 1.04,
          targetX: 0,
          targetY: 0,
          targetZ: 4,
        },
        {
          id: "bird",
          label: "俯瞰测绘",
          yaw: 0,
          pitch: 72,
          zoom: 1.12,
          targetX: 0,
          targetY: 0,
          targetZ: 2,
        },
        {
          id: "bridges",
          label: "双桥十字",
          yaw: 52,
          pitch: 28,
          zoom: 1.56,
          targetX: 4,
          targetY: -6,
          targetZ: 4,
        },
        {
          id: "clocktower",
          label: "市政钟楼",
          yaw: 132,
          pitch: 30,
          zoom: 1.62,
          targetX: 52,
          targetY: -50,
          targetZ: 12,
        },
      ],
      legend: [
        {
          id: "cq-leg-bld",
          label: "运河老街建筑",
          detail: "书店、报社印刷厂与药剂铺",
          count: CANAL_BUILDINGS.length,
          swatch: "#8c4a3e",
          cameraId: "iso",
        },
        {
          id: "cq-leg-br",
          label: "石拱跨河桥",
          detail: "联通四片街区的石砌拱桥",
          count: 2,
          swatch: "#cfc2ac",
          cameraId: "bridges",
        },
        {
          id: "cq-leg-lamp",
          label: "河岸煤气灯",
          detail: "暮夜模式下自动亮起暖光晕",
          count: 8,
          swatch: "#f3c76b",
          cameraId: "bridges",
        },
      ],
    },
    items: [
      {
        id: "cq-p1",
        kind: "token",
        layer: "CHARACTER",
        label: "调查员 A",
        subtitle: "北桥头踩点",
        faction: "player",
        color: "#2b7a9b",
        size: 1,
        x: worldToItemCoord(-4),
        y: worldToItemCoord(-24),
        rotation: 0,
        hp: 12,
        maxHp: 12,
      },
      {
        id: "cq-p2",
        kind: "token",
        layer: "CHARACTER",
        label: "调查员 B",
        subtitle: "书店门廊",
        faction: "player",
        color: "#2a9d78",
        size: 1,
        x: worldToItemCoord(-28),
        y: worldToItemCoord(-18),
        rotation: 0,
        hp: 11,
        maxHp: 11,
      },
      {
        id: "cq-e1",
        kind: "token",
        layer: "CHARACTER",
        label: "跟踪者",
        subtitle: "GM 隐藏 · 货仓暗角",
        faction: "enemy",
        color: "#c94038",
        size: 1,
        x: worldToItemCoord(56),
        y: worldToItemCoord(22),
        rotation: 0,
        hp: 14,
        maxHp: 14,
        hidden: true,
      },
      {
        id: "cq-pin-1",
        kind: "pin",
        layer: "NOTE",
        label: "暗门 → 萨尔斯地下宝库（迷雾地城）",
        color: "#d9a74a",
        x: worldToItemCoord(42),
        y: worldToItemCoord(24),
        targetMapId: "wm-salsvault",
      },
      {
        id: "cq-pin-2",
        kind: "pin",
        layer: "NOTE",
        label: "前往 · 雾钟港微缩沙盘",
        color: "#2b7a9b",
        x: worldToItemCoord(-54),
        y: worldToItemCoord(0),
        targetMapId: "diorama-harbor-town",
      },
    ],
  },
];
