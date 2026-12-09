import type {
  MapAmbientWalker,
  MapLightSource,
  MapLivingAtmosphere,
  MapLivingLayer,
  MapLivingStyle,
  MapWaterZone,
} from "./types";

export interface LivingStyleMeta {
  id: MapLivingStyle;
  label: string;
  desc: string;
  backdrop: string;
  dotColor: string;
  cardBorder: string;
  cardEdgeLight: string;
  cardEdgeDark: string;
  isLightUi: boolean;
  isNightUi: boolean;
}

export interface LivingAtmosphereMeta {
  id: MapLivingAtmosphere;
  label: string;
  note: string;
  ambientColor: string;
  ambientAlpha: number;
  lightGlowBoost: number;
  particleKind: "none" | "rain" | "snow" | "dust" | "fireflies" | "mist";
  nightLike: boolean;
}

export const LIVING_STYLES: Record<MapLivingStyle, LivingStyleMeta> = {
  none: {
    id: "none",
    label: "纯净暗底",
    desc: "经典 Owlbear 暗色 VTT 桌面，不叠加纸模边框",
    backdrop: "#16181c",
    dotColor: "rgba(255,255,255,0.035)",
    cardBorder: "rgba(255,255,255,0.08)",
    cardEdgeLight: "#2a2d34",
    cardEdgeDark: "#121418",
    isLightUi: false,
    isNightUi: false,
  },
  "pocket-paper": {
    id: "pocket-paper",
    label: "手绘纸模",
    desc: "暖米测绘纸垫、卡纸厚切面与套准线",
    backdrop: "#f2ece0",
    dotColor: "rgba(86,92,80,0.16)",
    cardBorder: "rgba(42,36,28,0.45)",
    cardEdgeLight: "#dfd2b8",
    cardEdgeDark: "#bcae93",
    isLightUi: true,
    isNightUi: false,
  },
  "parchment-atlas": {
    id: "parchment-atlas",
    label: "古羊皮图",
    desc: "暖棕航海图志纸面与柔和旧纸晕角",
    backdrop: "#eadbc0",
    dotColor: "rgba(104,78,52,0.16)",
    cardBorder: "rgba(74,52,32,0.48)",
    cardEdgeLight: "#d5be95",
    cardEdgeDark: "#a88c62",
    isLightUi: true,
    isNightUi: false,
  },
  "midnight-table": {
    id: "midnight-table",
    label: "暗夜书桌",
    desc: "深蓝墨夜桌垫，凸显地城火把与烛火",
    backdrop: "#18202c",
    dotColor: "rgba(205,222,245,0.08)",
    cardBorder: "rgba(232,216,184,0.28)",
    cardEdgeLight: "#344154",
    cardEdgeDark: "#111722",
    isLightUi: false,
    isNightUi: true,
  },
};

export const LIVING_ATMOSPHERES: Record<
  MapLivingAtmosphere,
  LivingAtmosphereMeta
> = {
  day: {
    id: "day",
    label: "清朗明昼",
    note: "自然天光通透，保留底图原貌与轻柔水面涟漪。",
    ambientColor: "#fff4d6",
    ambientAlpha: 0.04,
    lightGlowBoost: 0.25,
    particleKind: "dust",
    nightLike: false,
  },
  golden: {
    id: "golden",
    label: "暖金黄昏",
    note: "落日斜照拉长暖意，屋檐与码头灯火渐次点亮。",
    ambientColor: "#d9823b",
    ambientAlpha: 0.22,
    lightGlowBoost: 0.65,
    particleKind: "dust",
    nightLike: false,
  },
  dusk: {
    id: "dusk",
    label: "暮夜灯火",
    note: "夜幕降临，压暗环境并点亮所有火把、街灯与窗火光晕。",
    ambientColor: "#0c1424",
    ambientAlpha: 0.62,
    lightGlowBoost: 1.0,
    particleKind: "fireflies",
    nightLike: true,
  },
  rain: {
    id: "rain",
    label: "细雨薄雾",
    note: "阴雨斜织与港湾轻雾，适合潜行、雨夜调查与伏击。",
    ambientColor: "#1d2c3c",
    ambientAlpha: 0.34,
    lightGlowBoost: 0.72,
    particleKind: "rain",
    nightLike: true,
  },
  snow: {
    id: "snow",
    label: "霜雪微风",
    note: "冷调冬日天光与缓落雪片，映衬温暖室内炉火。",
    ambientColor: "#a8c4dc",
    ambientAlpha: 0.2,
    lightGlowBoost: 0.55,
    particleKind: "snow",
    nightLike: false,
  },
  dust: {
    id: "dust",
    label: "地城微尘",
    note: "幽暗室内的浮尘与摇曳火盆光圈，强化地下探索沉浸感。",
    ambientColor: "#121622",
    ambientAlpha: 0.48,
    lightGlowBoost: 0.92,
    particleKind: "dust",
    nightLike: true,
  },
};

export function createDefaultLivingLayer(
  title: string,
  width: number,
  height: number,
  style: MapLivingStyle = "pocket-paper",
): MapLivingLayer {
  const minSpan = Math.min(width, height);
  return {
    enabled: true,
    style,
    atmosphere: "day",
    playing: true,
    sheetCode: "SHEET · LIVING 2D",
    region: "跑团战术手账",
    place: title,
    note: "点击地图可快速增补火把/灯笼光源，或一键切换昼夜与天气光候。",
    paperGrain: 0.65,
    vignette: 0.28,
    cardElevation: 10,
    lights: [
      {
        id: "lt-center",
        x: Math.round(width * 0.5),
        y: Math.round(height * 0.5),
        radius: Math.round(minSpan * 0.16),
        color: "#ffbe6b",
        intensity: 0.85,
        flicker: true,
        label: "中心灯火",
      },
    ],
    waterZones: [],
    walkers: [],
  };
}

export function analyzeMapImageForLiving(
  rgba: Uint8ClampedArray,
  sampleW: number,
  sampleH: number,
  worldW: number,
  worldH: number,
  title: string,
): MapLivingLayer {
  const total = Math.max(1, sampleW * sampleH);
  let sumLum = 0;
  let sumWarm = 0;
  let waterCount = 0;

  const waterMask = new Uint8Array(total);
  const warmScores: Array<{ sx: number; sy: number; score: number }> = [];

  for (let sy = 0; sy < sampleH; sy += 1) {
    for (let sx = 0; sx < sampleW; sx += 1) {
      const idx = sy * sampleW + sx;
      const offset = idx * 4;
      const r = rgba[offset];
      const g = rgba[offset + 1];
      const b = rgba[offset + 2];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      sumLum += lum;
      sumWarm += (r - b) / 255;

      const isWater =
        b > r + 14 && b > 82 && g > 68 && lum > 0.24 && lum < 0.88;
      if (isWater) {
        waterMask[idx] = 1;
        waterCount += 1;
      }

      if (
        sx > sampleW * 0.08 &&
        sx < sampleW * 0.92 &&
        sy > sampleH * 0.08 &&
        sy < sampleH * 0.92
      ) {
        const warmContrast = (r - b) / 255;
        if (warmContrast > 0.2 && lum > 0.35 && lum < 0.9) {
          warmScores.push({
            sx,
            sy,
            score: warmContrast * 0.7 + lum * 0.3,
          });
        }
      }
    }
  }

  const avgLum = sumLum / total;
  const avgWarm = sumWarm / total;
  const waterRatio = waterCount / total;

  let style: MapLivingStyle = "pocket-paper";
  let atmosphere: MapLivingAtmosphere = "day";
  if (avgLum < 0.36) {
    style = "midnight-table";
    atmosphere = "dust";
  } else if (avgWarm > 0.08) {
    style = "parchment-atlas";
    atmosphere = "day";
  } else {
    style = "pocket-paper";
    atmosphere = "day";
  }

  const visited = new Uint8Array(total);
  const waterZones: MapWaterZone[] = [];
  const scaleX = worldW / sampleW;
  const scaleY = worldH / sampleH;
  const minCluster = Math.max(12, Math.floor(total * 0.015));

  for (let sy = 0; sy < sampleH; sy += 1) {
    for (let sx = 0; sx < sampleW; sx += 1) {
      const startIdx = sy * sampleW + sx;
      if (!waterMask[startIdx] || visited[startIdx]) continue;
      const queue = [startIdx];
      visited[startIdx] = 1;
      let count = 0;
      let minX = sx;
      let maxX = sx;
      let minY = sy;
      let maxY = sy;

      while (queue.length > 0) {
        const cur = queue.pop()!;
        const cx = cur % sampleW;
        const cy = Math.floor(cur / sampleW);
        count += 1;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx < sampleW - 1 ? cur + 1 : -1,
          cy > 0 ? cur - sampleW : -1,
          cy < sampleH - 1 ? cur + sampleW : -1,
        ];
        for (const next of neighbors) {
          if (next >= 0 && waterMask[next] && !visited[next]) {
            visited[next] = 1;
            queue.push(next);
          }
        }
      }

      if (count >= minCluster) {
        const x0 = Math.round(minX * scaleX);
        const y0 = Math.round(minY * scaleY);
        const x1 = Math.round((maxX + 1) * scaleX);
        const y1 = Math.round((maxY + 1) * scaleY);
        waterZones.push({
          id: `wz-auto-${waterZones.length + 1}`,
          points: [
            { x: x0, y: y0 },
            { x: x1, y: y0 },
            { x: x1, y: y1 },
            { x: x0, y: y1 },
          ],
          rippleDensity: 1,
        });
      }
    }
  }

  waterZones.sort((a, b) => {
    const areaA = Math.abs(
      (a.points[2].x - a.points[0].x) * (a.points[2].y - a.points[0].y),
    );
    const areaB = Math.abs(
      (b.points[2].x - b.points[0].x) * (b.points[2].y - b.points[0].y),
    );
    return areaB - areaA;
  });
  const topWaterZones = waterZones.slice(0, 3);

  warmScores.sort((a, b) => b.score - a.score);
  const lights: MapLightSource[] = [];
  const minDistWorld = Math.min(worldW, worldH) * 0.16;
  const lightRadius = Math.round(Math.min(worldW, worldH) * 0.14);

  for (const cand of warmScores) {
    if (lights.length >= 6) break;
    const wx = Math.round((cand.sx + 0.5) * scaleX);
    const wy = Math.round((cand.sy + 0.5) * scaleY);
    const tooClose = lights.some(
      (lt) => Math.hypot(lt.x - wx, lt.y - wy) < minDistWorld,
    );
    if (tooClose) continue;
    lights.push({
      id: `lt-auto-${lights.length + 1}`,
      x: wx,
      y: wy,
      radius: lightRadius,
      color: avgLum < 0.36 ? "#ff9e4a" : "#ffcb77",
      intensity: 0.85,
      flicker: true,
      label: `自动光源 ${lights.length + 1}`,
    });
  }

  if (lights.length === 0) {
    lights.push(
      {
        id: "lt-auto-1",
        x: Math.round(worldW * 0.36),
        y: Math.round(worldH * 0.45),
        radius: lightRadius,
        color: "#ffbe6b",
        intensity: 0.82,
        flicker: true,
        label: "主灯火 · 西",
      },
      {
        id: "lt-auto-2",
        x: Math.round(worldW * 0.64),
        y: Math.round(worldH * 0.55),
        radius: lightRadius,
        color: "#ffbe6b",
        intensity: 0.82,
        flicker: true,
        label: "主灯火 · 东",
      },
    );
  }

  const summaryParts = [
    avgLum < 0.36
      ? "偏暗地城/室内图"
      : avgWarm > 0.08
        ? "暖纸手绘地图"
        : "清亮战术地图",
    waterRatio > 0.06
      ? `识别到 ${topWaterZones.length} 处水域涟漪区`
      : "未检测到显著水域",
    `已布设 ${lights.length} 处动态灯火光源`,
  ];

  return {
    enabled: true,
    style,
    atmosphere,
    playing: true,
    sheetCode: "AUTO CRAFT · LIVING 2D",
    region: avgLum < 0.36 ? "地下探索图志" : "外景战术图志",
    place: title,
    note: `${summaryParts.join(" · ")}。切换「暮夜灯火」即可实时查看光源挖孔效果。`,
    paperGrain: avgLum < 0.36 ? 0.32 : 0.65,
    vignette: avgLum < 0.36 ? 0.4 : 0.25,
    cardElevation: 11,
    lights,
    waterZones: topWaterZones,
    walkers: [],
  };
}

export function exportLivingLayerJson(living: MapLivingLayer): string {
  return JSON.stringify(
    {
      schema: "openveilboard.living-map.v1",
      ...living,
    },
    null,
    2,
  );
}

const VALID_STYLES = new Set<MapLivingStyle>([
  "none",
  "pocket-paper",
  "parchment-atlas",
  "midnight-table",
]);

const VALID_ATMOSPHERES = new Set<MapLivingAtmosphere>([
  "day",
  "golden",
  "dusk",
  "rain",
  "snow",
  "dust",
]);

export function parseLivingLayerJson(raw: string): MapLivingLayer | null {
  try {
    const parsed = JSON.parse(raw) as Partial<MapLivingLayer>;
    if (!parsed || typeof parsed !== "object") return null;
    const style =
      parsed.style && VALID_STYLES.has(parsed.style)
        ? parsed.style
        : "pocket-paper";
    const atmosphere =
      parsed.atmosphere && VALID_ATMOSPHERES.has(parsed.atmosphere)
        ? parsed.atmosphere
        : "day";

    const lights: MapLightSource[] = Array.isArray(parsed.lights)
      ? parsed.lights
          .filter(
            (item) =>
              item &&
              typeof item.x === "number" &&
              typeof item.y === "number",
          )
          .map((item, idx) => ({
            id: typeof item.id === "string" ? item.id : `lt-imp-${idx + 1}`,
            x: item.x,
            y: item.y,
            radius:
              typeof item.radius === "number" && item.radius > 20
                ? item.radius
                : 180,
            color: typeof item.color === "string" ? item.color : "#ffbe6b",
            intensity:
              typeof item.intensity === "number"
                ? Math.max(0.1, Math.min(1, item.intensity))
                : 0.85,
            flicker: item.flicker !== false,
            label: typeof item.label === "string" ? item.label : undefined,
          }))
      : [];

    const waterZones: MapWaterZone[] = Array.isArray(parsed.waterZones)
      ? parsed.waterZones
          .filter(
            (zone) =>
              zone && Array.isArray(zone.points) && zone.points.length >= 3,
          )
          .map((zone, idx) => ({
            id: typeof zone.id === "string" ? zone.id : `wz-imp-${idx + 1}`,
            points: zone.points.filter(
              (pt) =>
                pt && typeof pt.x === "number" && typeof pt.y === "number",
            ),
            rippleDensity:
              typeof zone.rippleDensity === "number" ? zone.rippleDensity : 1,
          }))
          .filter((zone) => zone.points.length >= 3)
      : [];

    const walkers: MapAmbientWalker[] = Array.isArray(parsed.walkers)
      ? parsed.walkers
          .filter(
            (wk) => wk && Array.isArray(wk.points) && wk.points.length >= 2,
          )
          .map((wk, idx) => ({
            id: typeof wk.id === "string" ? wk.id : `wk-imp-${idx + 1}`,
            points: wk.points.filter(
              (pt) =>
                pt && typeof pt.x === "number" && typeof pt.y === "number",
            ),
            color: typeof wk.color === "string" ? wk.color : "#2e5e80",
            speed:
              typeof wk.speed === "number" && wk.speed > 1 ? wk.speed : 28,
            phase: typeof wk.phase === "number" ? wk.phase : 0,
            label: typeof wk.label === "string" ? wk.label : undefined,
          }))
          .filter((wk) => wk.points.length >= 2)
      : [];

    return {
      enabled: parsed.enabled !== false,
      style,
      atmosphere,
      playing: parsed.playing !== false,
      sheetCode:
        typeof parsed.sheetCode === "string"
          ? parsed.sheetCode
          : "IMPORTED · LIVING 2D",
      region:
        typeof parsed.region === "string" ? parsed.region : "导入改造图志",
      place: typeof parsed.place === "string" ? parsed.place : undefined,
      note: typeof parsed.note === "string" ? parsed.note : undefined,
      paperGrain:
        typeof parsed.paperGrain === "number" ? parsed.paperGrain : 0.6,
      vignette: typeof parsed.vignette === "number" ? parsed.vignette : 0.25,
      cardElevation:
        typeof parsed.cardElevation === "number" ? parsed.cardElevation : 10,
      lights,
      waterZones,
      walkers,
    };
  } catch {
    return null;
  }
}

export function analyzeHtmlImageElementForLiving(
  img: HTMLImageElement,
  worldW: number,
  worldH: number,
  title: string,
): MapLivingLayer {
  const sampleW = 96;
  const sampleH = Math.max(
    48,
    Math.min(96, Math.round((sampleW * worldH) / Math.max(1, worldW))),
  );
  const off = document.createElement("canvas");
  off.width = sampleW;
  off.height = sampleH;
  const ctx = off.getContext("2d");
  if (!ctx) {
    return createDefaultLivingLayer(title, worldW, worldH);
  }
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  try {
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    return analyzeMapImageForLiving(data, sampleW, sampleH, worldW, worldH, title);
  } catch {
    return createDefaultLivingLayer(title, worldW, worldH);
  }
}
