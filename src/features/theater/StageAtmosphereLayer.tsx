import { useEffect, useMemo } from "react";
import {
  computeLightingRig,
  GOBO_PATTERNS,
  LIGHTING_PRESETS,
} from "../../scene/lightingPresets.js";
import type { PhysicalClockPresetId } from "../../scene/physicalClockFx.ts";
import type {
  GoboPatternId,
  LightingPresetId,
  StageImpulseKind,
  WeatherEffectId,
} from "./ir.ts";
import type { ResolvedStageAtmosphere } from "./stageReducer.ts";

export interface WeatherMeta {
  id: WeatherEffectId;
  label: string;
  subtitle: string;
  swatches: [string, string];
}

/**
 * Only exposes OpenVeilBoard's authentic native 3D tabletop atmosphere presets
 * (CounterScene lighting + ClockAtmosphere3D). All non-native 2D canvas rain,
 * wind ribbons, particle overlays, and CSS screen-wobble effects have been removed.
 */
export const THEATER_WEATHER_META: readonly WeatherMeta[] = [
  {
    id: "none",
    label: "静谧台面",
    subtitle: "仅保留台面原生光影与窗影",
    swatches: ["#e9dec8", "#3b352c"],
  },
  {
    id: "storm",
    label: "暴雨惊雷",
    subtitle: "台面原生 · 窗外树影与闪雷光影",
    swatches: ["#8bb2dc", "#182334"],
  },
  {
    id: "ember",
    label: "烛火余烬",
    subtitle: "台面原生 · 压暗室光与近烛长影",
    swatches: ["#ff9d52", "#3a1b12"],
  },
  {
    id: "quake",
    label: "地脉震颤",
    subtitle: "台面原生 · 吊灯扫影与间歇顿震",
    swatches: ["#d6ba8b", "#30271d"],
  },
  {
    id: "void",
    label: "失重异象",
    subtitle: "台面原生 · 异常冷光与投影分离",
    swatches: ["#93c9ff", "#172038"],
  },
] as const;

export const THEATER_LIGHTING_META = LIGHTING_PRESETS as unknown as ReadonlyArray<{
  id: LightingPresetId;
  label: string;
  subtitle: string;
  swatches: [string, string];
  state: {
    presetId: LightingPresetId;
    azimuth: number;
    elevation: number;
    warmth: number;
    brightness: number;
    contrast: number;
    goboPattern: GoboPatternId;
    goboOpacity: number;
    goboSoft: number;
    goboSway: number;
    dustEnabled: boolean;
    clouds: boolean;
  };
}>;

export const THEATER_GOBO_META = GOBO_PATTERNS as unknown as ReadonlyArray<{
  id: GoboPatternId;
  label: string;
  hint: string;
}>;

/**
 * Live bridge when TheaterStagePlayer is mounted inside OpenVeilBoard's
 * 3D WebGPU CounterScene, driving native tabletop lighting, native
 * ClockAtmosphere3D weather, and 3D baked-cloth curtains.
 */
export interface OpenVeilBoardSceneBridge {
  setLightingState?: (state: Record<string, unknown>) => void;
  setClockAtmosphere?: (payload: {
    clock: { key: string; value: number; segments: number; atmosphere?: string } | null;
    presetId: PhysicalClockPresetId;
    enabled: boolean;
    phase: "idle" | "active" | "panicking" | "calming";
    impulseNonce: number;
  }) => void;
  setTheaterCurtains?: (payload: {
    active: boolean;
    curtain: "open" | "closed" | "slam" | "peek";
    wind: number;
    fabricId?: string;
    mode?: "auto" | "enter" | "exit" | "drop" | "lift" | "immediate";
  }) => void;
  setTheaterDialogue?: (
    payload: {
      visible: boolean;
      speaker?: string;
      title?: string;
      text: string;
      timestamp?: string;
      layer?: "ic" | "ooc" | "narration";
      beatNum: number;
      totalBeats: number;
      speakerSlotPct?: number;
    } | null,
  ) => void;
}

function mapWeatherToNativePreset(
  weather: WeatherEffectId,
): PhysicalClockPresetId | null {
  if (weather === "storm") return "storm";
  if (weather === "ember") return "ember";
  if (weather === "quake") return "quake";
  if (weather === "void") return "void";
  return null;
}

export function resolveStageLightingRig(atmosphere: ResolvedStageAtmosphere) {
  const preset =
    THEATER_LIGHTING_META.find((item) => item.id === atmosphere.lightingPreset) ??
    THEATER_LIGHTING_META[0];
  const custom = atmosphere.customLighting ?? {};
  const goboPattern = atmosphere.goboPattern;
  const defaultGoboOpacity =
    goboPattern === "none" ? 0 : Math.max(0.58, preset.state.goboOpacity);
  return computeLightingRig({
    ...preset.state,
    ...custom,
    goboPattern,
    goboOpacity:
      goboPattern === "none"
        ? 0
        : (custom.goboOpacity ?? defaultGoboOpacity),
  });
}

export function StageAtmosphereLayer({
  atmosphere,
  impulseNonce,
  stageRef,
  sceneBridge,
}: {
  atmosphere: ResolvedStageAtmosphere;
  impulse?: StageImpulseKind;
  impulseNonce: number;
  stageRef: React.RefObject<HTMLDivElement | null>;
  sceneBridge?: OpenVeilBoardSceneBridge;
  live3dTabletop?: boolean;
}) {
  const rig = useMemo(() => resolveStageLightingRig(atmosphere), [atmosphere]);

  // Sync subtle light direction CSS var for paper cutout shadows
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const shadowOffsetX = Math.round(
      Math.sin((rig.state.azimuth * Math.PI) / 180) * -18,
    );
    stageEl.style.setProperty("--vt-light-shadow-x", `${shadowOffsetX}px`);
    stageEl.style.setProperty("--vt-key-color", rig.key.color);
    stageEl.style.setProperty("--vt-ambient-color", rig.ambient.color);
  }, [rig, stageRef]);

  // Drive ONLY native OpenVeilBoard 3D tabletop lighting & ClockAtmosphere3D
  useEffect(() => {
    if (!sceneBridge) return;
    sceneBridge.setLightingState?.(rig.state);
    const nativePreset = mapWeatherToNativePreset(atmosphere.weather);
    if (sceneBridge.setClockAtmosphere) {
      if (nativePreset) {
        const levelSegs = 6;
        const value = Math.max(
          2,
          Math.min(levelSegs, Math.round(atmosphere.intensity * levelSegs)),
        );
        sceneBridge.setClockAtmosphere({
          clock: {
            key: `theater:${nativePreset}`,
            value,
            segments: levelSegs,
            atmosphere: nativePreset,
          },
          presetId: nativePreset,
          enabled: true,
          phase: atmosphere.weather === "storm" ? "panicking" : "active",
          impulseNonce,
        });
      } else {
        sceneBridge.setClockAtmosphere({
          clock: null,
          presetId: "storm",
          enabled: false,
          phase: "idle",
          impulseNonce,
        });
      }
    }
  }, [
    sceneBridge,
    rig.state,
    atmosphere.weather,
    atmosphere.intensity,
    impulseNonce,
  ]);

  return null;
}
