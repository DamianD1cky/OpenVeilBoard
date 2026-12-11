import {
  resolveClockSeverity,
  type TerminalClockInput,
  type TerminalClockSeverity,
} from "../features/terminal-os/terminalClockFx.ts";

export type PhysicalClockPresetId = "storm" | "ember" | "void" | "quake";
export type PhysicalClockOverridePreset = "auto" | PhysicalClockPresetId;
export type PhysicalClockPhase = "idle" | "active" | "panicking" | "calming";

export interface PhysicalClockPresetMeta {
  id: PhysicalClockPresetId;
  label: string;
  shortLabel: string;
  subtitle: string;
  shortDesc: string;
  swatches: [string, string];
  sealText: string;
  calmingLabel: string;
  overlayTint: string;
  flashTint: string;
}

export const PHYSICAL_CLOCK_PRESETS: readonly PhysicalClockPresetMeta[] = [
  {
    id: "storm",
    label: "暴雨惊雷",
    shortLabel: "暴雨",
    subtitle: "狂风掀纸 · 乌云压顶 · 闪雷电压起伏",
    shortDesc: "斜雨闪电 · 狂风掀纸",
    swatches: ["#7ea5cf", "#1b2636"],
    sealText: "风暴警报",
    calmingLabel: "窗外风雨渐息，台灯电压正在恢复稳定…",
    overlayTint: "rgba(18, 30, 48, 0.72)",
    flashTint: "rgba(216, 234, 255, 0.52)",
  },
  {
    id: "ember",
    label: "烛火余烬",
    shortLabel: "烛火",
    subtitle: "摇曳火光 · 上升火星 · 灼热暗角呼吸",
    shortDesc: "升腾火星 · 暖烛摇影",
    swatches: ["#ff8d47", "#3a1912"],
    sealText: "炽焰警兆",
    calmingLabel: "火星与热浪逐渐退散，火光正在回归平静…",
    overlayTint: "rgba(54, 16, 8, 0.68)",
    flashTint: "rgba(255, 168, 92, 0.44)",
  },
  {
    id: "void",
    label: "失重异象",
    shortLabel: "失重",
    subtitle: "重力衰竭 · 线索卡悬浮 · 冷寂逆流浮尘",
    shortDesc: "悬浮离桌 · 重力涟漪",
    swatches: ["#8ec6ff", "#151a2e"],
    sealText: "异常收容",
    calmingLabel: "重力场正在重新锚定，悬浮线索缓缓落回台面…",
    overlayTint: "rgba(12, 20, 42, 0.76)",
    flashTint: "rgba(156, 214, 255, 0.4)",
  },
  {
    id: "quake",
    label: "地脉震颤",
    shortLabel: "震颤",
    subtitle: "桌面震动 · 顶灯摇摆扫影 · 天花落灰",
    shortDesc: "岩缝震裂 · 落灰晃动",
    swatches: ["#d2b486", "#2f271e"],
    sealText: "震感告警",
    calmingLabel: "震颤余波逐步衰减，悬挂顶灯正在恢复静止…",
    overlayTint: "rgba(38, 30, 20, 0.68)",
    flashTint: "rgba(236, 212, 168, 0.36)",
  },
] as const;

export const DEFAULT_PHYSICAL_CLOCK_PRESET: PhysicalClockPresetId = "storm";

const PRESET_SET = new Set<string>(PHYSICAL_CLOCK_PRESETS.map((p) => p.id));

export function isPhysicalClockPresetId(
  value: unknown,
): value is PhysicalClockPresetId {
  return typeof value === "string" && PRESET_SET.has(value);
}

export function normalizePhysicalPreset(
  raw: unknown,
  fallback: PhysicalClockPresetId = DEFAULT_PHYSICAL_CLOCK_PRESET,
): PhysicalClockPresetId {
  return isPhysicalClockPresetId(raw) ? raw : fallback;
}

export function normalizePhysicalOverridePreset(
  raw: unknown,
): PhysicalClockOverridePreset {
  if (raw === "auto") return "auto";
  return isPhysicalClockPresetId(raw) ? raw : "auto";
}

export function getPhysicalPresetMeta(
  id: PhysicalClockPresetId,
): PhysicalClockPresetMeta {
  return (
    PHYSICAL_CLOCK_PRESETS.find((p) => p.id === id) ?? PHYSICAL_CLOCK_PRESETS[0]
  );
}

export function resolveEffectivePhysicalPreset(
  clockAtmosphere: unknown,
  localOverride: unknown = "auto",
): PhysicalClockPresetId {
  const override = normalizePhysicalOverridePreset(localOverride);
  if (override !== "auto") return override;
  return normalizePhysicalPreset(clockAtmosphere, DEFAULT_PHYSICAL_CLOCK_PRESET);
}

export interface PhysicalClockInput extends TerminalClockInput {
  atmosphere?: PhysicalClockPresetId | string;
}

export interface PhysicalAtmosphereFrameInput {
  presetId: PhysicalClockPresetId;
  severity: TerminalClockSeverity;
  intensity: number;
  effectiveLevel: number;
  impulse: number;
  timeSec: number;
}

export interface PhysicalAtmosphereFrame {
  active: boolean;
  presetId: PhysicalClockPresetId;
  level: number;
  lighting: {
    exposureScale: number;
    keyIntensityScale: number;
    ambientIntensityScale: number;
    fillIntensityScale: number;
    envIntensityScale: number;
    bloomAdd: number;
    keyTint: string;
    keyTintMix: number;
    ambientTint: string;
    ambientTintMix: number;
    keyOrbitX: number;
    keyOrbitZ: number;
    lightningFlash: number;
  };
  gobo: {
    swayAdd: number;
    speedMult: number;
    opacityAdd: number;
    cloudBoost: number;
    cloudDepth: number;
    cloudSpeedMult: number;
  };
  dust: {
    forceEnable: boolean;
    opacityAdd: number;
    speedMult: number;
    driftAdd: number;
    riseTarget: number;
    riseMix: number;
    sizeMult: number;
    twinkleAdd: number;
    colorHex: string;
    colorMix: number;
  };
  camera: {
    offsetX: number;
    offsetY: number;
    offsetZ: number;
    lookOffsetX: number;
    lookOffsetZ: number;
  };
  clockInkPulse: number;
}

export interface CardPhysicalMotion {
  active: boolean;
  dx: number;
  dy: number;
  dz: number;
  tiltX: number;
  tiltZ: number;
  dyaw: number;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

function hashUnit(seed: number): number {
  const hashed = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return hashed - Math.floor(hashed);
}

export function resolvePhysicalTargetLevel(
  clock: PhysicalClockInput | null | undefined,
  phase: PhysicalClockPhase,
  calmingProgress = 0,
  enabled = true,
): {
  severity: TerminalClockSeverity;
  intensity: number;
  targetLevel: number;
} {
  const fx = resolveClockSeverity(clock);
  if (
    !enabled ||
    !fx.glitchActive ||
    fx.severity === "idle" ||
    fx.severity === "nominal"
  ) {
    return { severity: fx.severity, intensity: fx.intensity, targetLevel: 0 };
  }

  if (phase === "panicking") {
    return { severity: "triggered", intensity: 1, targetLevel: 1.28 };
  }

  if (phase === "calming") {
    const progress = clamp(calmingProgress, 0, 1);
    const eased = 1 - Math.pow(1 - progress, 2.2);
    const level = 1.28 + (0.18 - 1.28) * eased;
    return { severity: fx.severity, intensity: fx.intensity, targetLevel: level };
  }

  if (fx.severity === "triggered") {
    return { severity: fx.severity, intensity: fx.intensity, targetLevel: 0.18 };
  }

  const scaled =
    fx.severity === "critical"
      ? 0.94
      : clamp(0.28 + fx.ratio * 0.66, 0.28, 0.88);
  return { severity: fx.severity, intensity: fx.intensity, targetLevel: scaled };
}

export function computePhysicalAtmosphereFrame(
  input: PhysicalAtmosphereFrameInput,
): PhysicalAtmosphereFrame {
  const level = Math.max(0, input.effectiveLevel);
  const impulse = clamp(input.impulse, 0, 1);
  const time = input.timeSec;
  const presetId = input.presetId;

  const combined = clamp(level + impulse * 0.55, 0, 1.55);
  if (combined <= 0.004) {
    return {
      active: false,
      presetId,
      level: 0,
      lighting: {
        exposureScale: 1,
        keyIntensityScale: 1,
        ambientIntensityScale: 1,
        fillIntensityScale: 1,
        envIntensityScale: 1,
        bloomAdd: 0,
        keyTint: "#ffffff",
        keyTintMix: 0,
        ambientTint: "#ffffff",
        ambientTintMix: 0,
        keyOrbitX: 0,
        keyOrbitZ: 0,
        lightningFlash: 0,
      },
      gobo: {
        swayAdd: 0,
        speedMult: 1,
        opacityAdd: 0,
        cloudBoost: 0,
        cloudDepth: 0.52,
        cloudSpeedMult: 1,
      },
      dust: {
        forceEnable: false,
        opacityAdd: 0,
        speedMult: 1,
        driftAdd: 0,
        riseTarget: 0.08,
        riseMix: 0,
        sizeMult: 1,
        twinkleAdd: 0,
        colorHex: "#f0e6d8",
        colorMix: 0,
      },
      camera: {
        offsetX: 0,
        offsetY: 0,
        offsetZ: 0,
        lookOffsetX: 0,
        lookOffsetZ: 0,
      },
      clockInkPulse: 0,
    };
  }

  const norm = clamp(level / 1.28, 0, 1);
  const high = clamp((level - 0.55) / 0.73, 0, 1);

  if (presetId === "storm") {
    const lampDipWave =
      Math.sin(time * 21.3) * Math.sin(time * 7.1 + 0.6) * Math.sin(time * 3.2);
    const voltageDip =
      lampDipWave > 0.42
        ? (lampDipWave - 0.42) * (0.34 + norm * 0.52)
        : 0;
    const cycle = time * (0.42 + high * 0.55);
    const beat = Math.sin(cycle * Math.PI * 2) * Math.sin(cycle * 3.7 + 1.1);
    const ambientLightning =
      beat > 0.86 ? ((beat - 0.86) / 0.14) * clamp(norm * 0.95, 0.25, 1) * 0.92 : 0;
    const impulseFlash = impulse > 0.35 ? ((impulse - 0.35) / 0.65) * 0.95 : 0;
    const lightningFlash = clamp(Math.max(ambientLightning, impulseFlash), 0, 1);

    const rumbleAmp = impulse * 0.014 + lightningFlash * 0.012 + high * 0.003;
    const offsetX = Math.sin(time * 31.7) * rumbleAmp;
    const offsetZ = Math.cos(time * 27.3 + 0.5) * rumbleAmp * 0.85;
    const offsetY = Math.sin(time * 19.1) * rumbleAmp * 0.35;

    return {
      active: true,
      presetId,
      level,
      lighting: {
        exposureScale: clamp(
          1 - norm * 0.24 - voltageDip * 0.35 + lightningFlash * 0.46,
          0.56,
          1.42,
        ),
        keyIntensityScale: clamp(
          1 - norm * 0.22 - voltageDip * 0.42 + lightningFlash * 0.82,
          0.45,
          1.95,
        ),
        ambientIntensityScale: clamp(
          1 - norm * 0.34 + lightningFlash * 0.55,
          0.48,
          1.5,
        ),
        fillIntensityScale: clamp(
          1 + norm * 0.28 + lightningFlash * 0.65,
          0.8,
          2.0,
        ),
        envIntensityScale: clamp(
          1 - norm * 0.28 + lightningFlash * 0.32,
          0.55,
          1.3,
        ),
        bloomAdd: norm * 0.45 + lightningFlash * 0.9,
        keyTint: lightningFlash > 0.2 ? "#d6e8ff" : "#8fb3de",
        keyTintMix: clamp(norm * 0.52 + lightningFlash * 0.55, 0, 0.88),
        ambientTint: "#4a648a",
        ambientTintMix: clamp(norm * 0.6, 0, 0.72),
        keyOrbitX: Math.sin(time * 1.8) * norm * 0.22,
        keyOrbitZ: Math.cos(time * 1.3) * norm * 0.16,
        lightningFlash,
      },
      gobo: {
        swayAdd: norm * 0.92 + impulse * 0.65,
        speedMult: 1 + norm * 3.1 + impulse * 2.2,
        opacityAdd: norm * 0.18,
        cloudBoost: clamp(0.32 + norm * 0.68 + impulse * 0.25, 0, 1),
        cloudDepth: clamp(0.56 + norm * 0.24, 0.52, 0.84),
        cloudSpeedMult: 1 + norm * 2.6 + impulse * 1.4,
      },
      dust: {
        forceEnable: true,
        opacityAdd: norm * 0.36 + impulse * 0.26,
        speedMult: 1 + norm * 3.8 + impulse * 3.0,
        driftAdd: norm * 0.24 + impulse * 0.18,
        riseTarget: -0.22 - norm * 0.35,
        riseMix: clamp(0.45 + norm * 0.55, 0, 1),
        sizeMult: 1 + norm * 0.25,
        twinkleAdd: norm * 0.7 + lightningFlash * 1.2,
        colorHex: "#b8d4f4",
        colorMix: clamp(0.45 + norm * 0.5, 0, 0.92),
      },
      camera: {
        offsetX,
        offsetY,
        offsetZ,
        lookOffsetX: offsetX * 0.45,
        lookOffsetZ: offsetZ * 0.45,
      },
      clockInkPulse: clamp(
        norm * 0.55 + lightningFlash * 0.5 + impulse * 0.4,
        0,
        1,
      ),
    };
  }

  if (presetId === "ember") {
    const flame =
      Math.sin(time * 6.4) * 0.45 +
      Math.sin(time * 11.7 + 1.3) * 0.32 +
      Math.sin(time * 19.3 + 2.7) * 0.23;
    const flameMod = flame * (0.12 + norm * 0.24 + impulse * 0.18);
    const flare = impulse * 0.46;
    const swayRadius = 0.36 + norm * 0.92 + impulse * 0.52;
    const keyOrbitX =
      (Math.sin(time * 2.9) * 0.62 + Math.sin(time * 6.7 + 0.8) * 0.38) *
      swayRadius;
    const keyOrbitZ =
      (Math.cos(time * 2.3 + 0.4) * 0.65 + Math.cos(time * 5.3) * 0.35) *
      swayRadius;

    const heatBreath =
      (0.002 + norm * 0.0038 + impulse * 0.005) * Math.sin(time * 4.2);

    return {
      active: true,
      presetId,
      level,
      lighting: {
        exposureScale: clamp(
          1 - norm * 0.14 + flameMod * 0.65 + flare * 0.26,
          0.72,
          1.34,
        ),
        keyIntensityScale: clamp(
          1 + norm * 0.16 + flameMod * 1.15 + flare * 0.55,
          0.65,
          1.75,
        ),
        ambientIntensityScale: clamp(
          1 - norm * 0.36 + flameMod * 0.35,
          0.44,
          1.15,
        ),
        fillIntensityScale: clamp(1 - norm * 0.28, 0.55, 1.1),
        envIntensityScale: clamp(1 - norm * 0.24, 0.6, 1.05),
        bloomAdd: norm * 0.95 + flare * 0.75 + Math.max(0, flameMod) * 0.6,
        keyTint: "#ff742e",
        keyTintMix: clamp(0.32 + norm * 0.56 + flare * 0.2, 0, 0.9),
        ambientTint: "#6e2514",
        ambientTintMix: clamp(0.28 + norm * 0.54, 0, 0.8),
        keyOrbitX,
        keyOrbitZ,
        lightningFlash: clamp(
          flare * 0.7 + Math.max(0, flame - 0.55) * high * 0.35,
          0,
          1,
        ),
      },
      gobo: {
        swayAdd: norm * 0.35 + impulse * 0.28,
        speedMult: 1 + norm * 1.4,
        opacityAdd: norm * 0.14,
        cloudBoost: 0,
        cloudDepth: 0.52,
        cloudSpeedMult: 1,
      },
      dust: {
        forceEnable: true,
        opacityAdd: 0.14 + norm * 0.52 + impulse * 0.28,
        speedMult: 1 + norm * 2.4 + impulse * 1.8,
        driftAdd: norm * 0.12 + impulse * 0.1,
        riseTarget: 0.34 + norm * 0.62 + impulse * 0.35,
        riseMix: clamp(0.65 + norm * 0.35, 0, 1),
        sizeMult: 1.15 + norm * 0.55,
        twinkleAdd: 0.9 + norm * 2.2,
        colorHex: "#ff722b",
        colorMix: clamp(0.68 + norm * 0.32, 0, 1),
      },
      camera: {
        offsetX: Math.sin(time * 7.5) * impulse * 0.004,
        offsetY: heatBreath,
        offsetZ: Math.cos(time * 6.3) * impulse * 0.004,
        lookOffsetX: 0,
        lookOffsetZ: 0,
      },
      clockInkPulse: clamp(
        0.22 + norm * 0.52 + Math.abs(flameMod) * 1.4 + impulse * 0.35,
        0,
        1,
      ),
    };
  }

  if (presetId === "void") {
    const pulse = Math.sin(time * 1.65) * 0.5 + 0.5;
    const gravityPulse = impulse * Math.sin(impulse * Math.PI);
    const swayAmp = norm * 0.012 + impulse * 0.008;

    return {
      active: true,
      presetId,
      level,
      lighting: {
        exposureScale: clamp(
          1 - norm * 0.26 - pulse * norm * 0.08 + gravityPulse * 0.16,
          0.58,
          1.18,
        ),
        keyIntensityScale: clamp(
          1 - norm * 0.22 + gravityPulse * 0.28,
          0.62,
          1.32,
        ),
        ambientIntensityScale: clamp(
          1 - norm * 0.4 + pulse * norm * 0.08,
          0.42,
          1.05,
        ),
        fillIntensityScale: clamp(1 + norm * 0.36, 1.0, 1.5),
        envIntensityScale: clamp(1 - norm * 0.34, 0.5, 1.0),
        bloomAdd: norm * 0.72 + gravityPulse * 0.65,
        keyTint: "#8cc2ff",
        keyTintMix: clamp(0.35 + norm * 0.55, 0, 0.88),
        ambientTint: "#283d6e",
        ambientTintMix: clamp(0.35 + norm * 0.55, 0, 0.85),
        keyOrbitX: Math.sin(time * 0.42) * norm * 0.38,
        keyOrbitZ: Math.cos(time * 0.37) * norm * 0.38,
        lightningFlash: clamp(gravityPulse * 0.68, 0, 1),
      },
      gobo: {
        swayAdd: 0,
        speedMult: Math.max(0.2, 1 - norm * 0.72),
        opacityAdd: norm * 0.16,
        cloudBoost: clamp(norm * 0.38, 0, 0.45),
        cloudDepth: clamp(0.58 + norm * 0.2, 0.52, 0.8),
        cloudSpeedMult: Math.max(0.35, 1 - norm * 0.55),
      },
      dust: {
        forceEnable: true,
        opacityAdd: 0.16 + norm * 0.44 + impulse * 0.24,
        speedMult: 1 + norm * 1.45 + impulse * 1.2,
        driftAdd: -0.02,
        riseTarget: 0.28 + norm * 0.55 + impulse * 0.3,
        riseMix: clamp(0.7 + norm * 0.3, 0, 1),
        sizeMult: 1.12 + norm * 0.48,
        twinkleAdd: 0.6 + norm * 1.4,
        colorHex: "#a8dcff",
        colorMix: clamp(0.65 + norm * 0.35, 0, 1),
      },
      camera: {
        offsetX: Math.sin(time * 0.72) * swayAmp,
        offsetY: Math.cos(time * 0.58) * swayAmp * 0.9 + gravityPulse * 0.018,
        offsetZ: Math.cos(time * 0.64 + 0.9) * swayAmp * 0.75,
        lookOffsetX: Math.sin(time * 0.52) * swayAmp * 0.35,
        lookOffsetZ: Math.cos(time * 0.49) * swayAmp * 0.35,
      },
      clockInkPulse: clamp(
        0.2 + norm * 0.48 + pulse * norm * 0.28 + impulse * 0.35,
        0,
        1,
      ),
    };
  }

  const swingAngle =
    Math.sin(time * (2.5 + norm * 1.1)) * (0.72 + norm * 1.65 + impulse * 1.05);
  const periodicRumble =
    Math.pow(Math.max(0, Math.sin(time * (1.05 + norm * 0.95))), 5) *
    (0.32 + norm * 0.72);
  const shakeEnergy = clamp(
    impulse * 1.18 + norm * 0.38 + periodicRumble * 0.85,
    0,
    1.55,
  );
  const quakeAmp = shakeEnergy * 0.028;
  const quakeX =
    (Math.sin(time * 37.3) * 0.6 + Math.sin(time * 53.1 + 1.1) * 0.4) *
    quakeAmp;
  const quakeZ =
    (Math.cos(time * 41.7 + 0.4) * 0.6 + Math.cos(time * 29.9) * 0.4) *
    quakeAmp;
  const quakeY = Math.sin(time * 47.2) * quakeAmp * 0.42;

  return {
    active: true,
    presetId,
    level,
    lighting: {
      exposureScale: clamp(1 - norm * 0.16 - shakeEnergy * 0.08, 0.68, 1.1),
      keyIntensityScale: clamp(
        1 - norm * 0.1 + Math.sin(time * 14.2) * shakeEnergy * 0.1,
        0.72,
        1.2,
      ),
      ambientIntensityScale: clamp(1 - norm * 0.22, 0.62, 1.05),
      fillIntensityScale: clamp(1 - norm * 0.15, 0.75, 1.05),
      envIntensityScale: clamp(1 - norm * 0.2, 0.65, 1.0),
      bloomAdd: norm * 0.24 + impulse * 0.22,
      keyTint: "#e2c394",
      keyTintMix: clamp(0.22 + norm * 0.4, 0, 0.68),
      ambientTint: "#5a4b39",
      ambientTintMix: clamp(0.22 + norm * 0.44, 0, 0.68),
      keyOrbitX: swingAngle,
      keyOrbitZ: Math.cos(time * 1.7) * norm * 0.28,
      lightningFlash: clamp(impulse * 0.32, 0, 0.5),
    },
    gobo: {
      swayAdd: norm * 0.42 + shakeEnergy * 0.45,
      speedMult: 1 + norm * 1.8 + shakeEnergy * 2.0,
      opacityAdd: norm * 0.1,
      cloudBoost: 0,
      cloudDepth: 0.52,
      cloudSpeedMult: 1,
    },
    dust: {
      forceEnable: true,
      opacityAdd: 0.14 + norm * 0.46 + impulse * 0.34,
      speedMult: 1 + norm * 2.6 + shakeEnergy * 2.4,
      driftAdd: norm * 0.14 + shakeEnergy * 0.16,
      riseTarget: -0.38 - norm * 0.55 - impulse * 0.35,
      riseMix: clamp(0.7 + norm * 0.3, 0, 1),
      sizeMult: 1.05 + norm * 0.38,
      twinkleAdd: 0.25 + norm * 0.55,
      colorHex: "#dfd3be",
      colorMix: clamp(0.55 + norm * 0.4, 0, 0.95),
    },
    camera: {
      offsetX: quakeX,
      offsetY: quakeY,
      offsetZ: quakeZ,
      lookOffsetX: quakeX * 0.6,
      lookOffsetZ: quakeZ * 0.6,
    },
    clockInkPulse: clamp(0.18 + norm * 0.45 + shakeEnergy * 0.42, 0, 1),
  };
}

export function computeCardPhysicalMotion(
  presetId: PhysicalClockPresetId,
  effectiveLevel: number,
  impulse: number,
  timeSec: number,
  cardSeed: number,
  out: CardPhysicalMotion = {
    active: false,
    dx: 0,
    dy: 0,
    dz: 0,
    tiltX: 0,
    tiltZ: 0,
    dyaw: 0,
  },
): CardPhysicalMotion {
  const combined = clamp(effectiveLevel + impulse * 0.55, 0, 1.55);
  if (combined <= 0.005) {
    out.active = false;
    out.dx = 0;
    out.dy = 0;
    out.dz = 0;
    out.tiltX = 0;
    out.tiltZ = 0;
    out.dyaw = 0;
    return out;
  }

  const norm = clamp(effectiveLevel / 1.28, 0, 1);
  const phaseA = hashUnit(cardSeed + 1.3) * Math.PI * 2;
  const phaseB = hashUnit(cardSeed + 7.9) * Math.PI * 2;
  const variant = hashUnit(cardSeed + 19.1);
  const time = timeSec;

  if (presetId === "storm") {
    const gustWave = Math.pow(
      Math.max(0, Math.sin(time * (1.35 + norm * 1.1) + phaseA * 0.45)),
      2,
    );
    const windStrength = norm * (0.42 + gustWave * 0.95) + impulse * 1.15;
    const flutter = Math.sin(time * (9.2 + variant * 5.2) + phaseB);
    out.active = true;
    out.dx = (0.35 + Math.sin(time * 2.8 + phaseA) * 0.65) * windStrength * 0.014;
    out.dz = Math.cos(time * 2.4 + phaseB) * windStrength * 0.009;
    out.dy = Math.max(
      0,
      windStrength * (0.008 + (flutter * 0.5 + 0.5) * 0.018),
    );
    out.tiltX = flutter * windStrength * 0.078;
    out.tiltZ = Math.cos(time * 6.8 + phaseA) * windStrength * 0.068;
    out.dyaw = Math.sin(time * 4.2 + phaseB) * windStrength * 0.045;
    return out;
  }

  if (presetId === "ember") {
    const updraft = norm * 0.42 + impulse * 0.55;
    const wave = Math.sin(time * (3.2 + variant * 1.8) + phaseA);
    out.active = true;
    out.dx = Math.sin(time * 1.4 + phaseB) * updraft * 0.0018;
    out.dz = Math.cos(time * 1.3 + phaseA) * updraft * 0.0018;
    out.dy = Math.max(
      0,
      updraft * (0.0012 + (wave * 0.5 + 0.5) * 0.0028),
    );
    out.tiltX = wave * updraft * 0.014;
    out.tiltZ = Math.sin(time * 2.8 + phaseB) * updraft * 0.012;
    out.dyaw = Math.cos(time * 1.9 + phaseA) * updraft * 0.006;
    return out;
  }

  if (presetId === "void") {
    const levitation = clamp(norm * 1.2 + impulse * 0.52, 0, 1.45);
    const bob = Math.sin(time * (1.15 + variant * 0.6) + phaseA);
    const roll = Math.cos(time * (0.85 + variant * 0.45) + phaseB);
    const baseHeight = (0.032 + variant * 0.034) * levitation;
    out.active = true;
    out.dx = Math.sin(time * 0.62 + phaseB) * levitation * 0.016;
    out.dz = Math.cos(time * 0.56 + phaseA) * levitation * 0.016;
    out.dy = Math.max(
      0.006,
      baseHeight + (bob * 0.5 + 0.5) * 0.034 * levitation,
    );
    out.tiltX = bob * levitation * 0.095;
    out.tiltZ = roll * levitation * 0.088;
    out.dyaw = Math.sin(time * 0.48 + phaseA) * levitation * 0.092;
    return out;
  }

  const pulseBurst =
    Math.pow(Math.max(0, Math.sin(time * 1.25 + variant * 0.5)), 5) *
    (0.35 + norm * 0.75);
  const energy = clamp(
    impulse * 1.25 + norm * 0.52 + pulseBurst * 0.85,
    0,
    1.55,
  );
  out.active = true;
  out.dx = Math.sin(time * (38 + variant * 14) + phaseA) * energy * 0.015;
  out.dz = Math.cos(time * (34 + variant * 11) + phaseB) * energy * 0.015;
  out.dy = Math.max(0, Math.abs(Math.sin(time * 30 + phaseA)) * energy * 0.012);
  out.tiltX = Math.sin(time * 28 + phaseB) * energy * 0.036;
  out.tiltZ = Math.cos(time * 31 + phaseA) * energy * 0.036;
  out.dyaw = Math.sin(time * 22 + phaseB) * energy * 0.038;
  return out;
}
