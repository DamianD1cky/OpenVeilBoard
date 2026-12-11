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
    subtitle: "窗外狂风树影 · 乌云压顶 · 闪雷强光掀纸",
    shortDesc: "狂风树影 · 闪电掀纸",
    swatches: ["#7ea5cf", "#1b2636"],
    sealText: "风暴警报",
    calmingLabel: "窗外风雨渐息，台灯电压正在恢复稳定…",
    overlayTint: "rgba(12, 20, 34, 0.58)",
    flashTint: "rgba(220, 236, 255, 0.42)",
  },
  {
    id: "ember",
    label: "烛火余烬",
    shortLabel: "烛火",
    subtitle: "室光压暗 · 近烛摇曳长影 · 暖尘缓升",
    shortDesc: "压暗室光 · 近烛长影",
    swatches: ["#ff8d47", "#3a1912"],
    sealText: "炽焰警兆",
    calmingLabel: "火星与热浪逐渐退散，火光正在回归平静…",
    overlayTint: "rgba(28, 11, 5, 0.66)",
    flashTint: "rgba(255, 168, 92, 0.28)",
  },
  {
    id: "void",
    label: "失重异象",
    shortLabel: "失重",
    subtitle: "重力衰竭 · 纸卡离桌悬浮 · 阴影分离",
    shortDesc: "纸卡悬浮 · 阴影分离",
    swatches: ["#8ec6ff", "#151a2e"],
    sealText: "异常收容",
    calmingLabel: "重力场正在重新锚定，悬浮线索缓缓落回台面…",
    overlayTint: "rgba(10, 16, 34, 0.6)",
    flashTint: "rgba(156, 214, 255, 0.26)",
  },
  {
    id: "quake",
    label: "地脉震颤",
    shortLabel: "震颤",
    subtitle: "吊灯大幅扫影 · 间歇顿震 · 落灰震颤",
    shortDesc: "吊灯扫影 · 间歇顿震",
    swatches: ["#d2b486", "#2f271e"],
    sealText: "震感告警",
    calmingLabel: "震颤余波逐步衰减，悬挂顶灯正在恢复静止…",
    overlayTint: "rgba(24, 18, 12, 0.54)",
    flashTint: "rgba(236, 212, 168, 0.22)",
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
    keyOrbitY: number;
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
        keyOrbitY: 0,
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
        ? (lampDipWave - 0.42) * (0.42 + norm * 0.62)
        : 0;
    const cycle = time * (0.46 + high * 0.6);
    const beat = Math.sin(cycle * Math.PI * 2) * Math.sin(cycle * 3.7 + 1.1);
    const ambientLightning =
      beat > 0.84 ? ((beat - 0.84) / 0.16) * clamp(norm * 1.0, 0.32, 1) : 0;
    const impulseFlash = impulse > 0.3 ? ((impulse - 0.3) / 0.7) * 1.0 : 0;
    const lightningFlash = clamp(Math.max(ambientLightning, impulseFlash), 0, 1);

    const rumbleAmp = impulse * 0.016 + lightningFlash * 0.014 + high * 0.0035;
    const offsetX = Math.sin(time * 31.7) * rumbleAmp;
    const offsetZ = Math.cos(time * 27.3 + 0.5) * rumbleAmp * 0.85;
    const offsetY = Math.sin(time * 19.1) * rumbleAmp * 0.35;

    return {
      active: true,
      presetId,
      level,
      lighting: {
        exposureScale: clamp(
          1 - norm * 0.28 - voltageDip * 0.42 + lightningFlash * 0.58,
          0.5,
          1.52,
        ),
        keyIntensityScale: clamp(
          1 - norm * 0.26 - voltageDip * 0.48 + lightningFlash * 1.45,
          0.38,
          2.45,
        ),
        ambientIntensityScale: clamp(
          1 - norm * 0.4 + lightningFlash * 0.65,
          0.42,
          1.6,
        ),
        fillIntensityScale: clamp(
          1 + norm * 0.22 + lightningFlash * 0.75,
          0.75,
          2.1,
        ),
        envIntensityScale: clamp(
          1 - norm * 0.32 + lightningFlash * 0.38,
          0.48,
          1.38,
        ),
        bloomAdd: norm * 0.38 + lightningFlash * 1.15,
        keyTint: lightningFlash > 0.16 ? "#dcecff" : "#8fb3de",
        keyTintMix: clamp(norm * 0.54 + lightningFlash * 0.55, 0, 0.92),
        ambientTint: "#4a648a",
        ambientTintMix: clamp(norm * 0.64, 0, 0.78),
        keyOrbitX: Math.sin(time * 2.1) * norm * 0.38 + lightningFlash * 1.45,
        keyOrbitY: -lightningFlash * 0.75,
        keyOrbitZ: Math.cos(time * 1.5) * norm * 0.24 - lightningFlash * 0.95,
        lightningFlash,
      },
      gobo: {
        swayAdd: norm * 1.45 + impulse * 0.85,
        speedMult: 1 + norm * 4.2 + impulse * 2.6,
        opacityAdd: norm * 0.24,
        cloudBoost: clamp(0.45 + norm * 0.55 + impulse * 0.2, 0, 1),
        cloudDepth: clamp(0.66 + norm * 0.22, 0.6, 0.88),
        cloudSpeedMult: 1.4 + norm * 3.2 + impulse * 1.6,
      },
      dust: {
        forceEnable: true,
        opacityAdd: norm * 0.32 + impulse * 0.22,
        speedMult: 1 + norm * 4.2 + impulse * 3.0,
        driftAdd: norm * 0.28 + impulse * 0.2,
        riseTarget: -0.22 - norm * 0.35,
        riseMix: clamp(0.45 + norm * 0.55, 0, 1),
        sizeMult: 0.95 + norm * 0.2,
        twinkleAdd: norm * 0.65 + lightningFlash * 1.35,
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
    const flameMod = flame * (0.15 + norm * 0.3 + impulse * 0.22);
    const flare = impulse * 0.5;
    const swayRadius = 0.72 + norm * 1.75 + impulse * 0.85;
    const keyOrbitX =
      (Math.sin(time * 2.8) * 0.58 + Math.sin(time * 6.9 + 0.8) * 0.42) *
      swayRadius;
    const keyOrbitZ =
      (Math.cos(time * 2.2 + 0.4) * 0.6 + Math.cos(time * 5.6) * 0.4) *
      swayRadius;
    const keyOrbitY = -(0.85 + norm * 2.15 + impulse * 0.55) + flame * norm * 0.32;

    const heatBreath =
      (0.0015 + norm * 0.003 + impulse * 0.004) * Math.sin(time * 3.8);

    return {
      active: true,
      presetId,
      level,
      lighting: {
        exposureScale: clamp(
          1 - norm * 0.24 + flameMod * 0.75 + flare * 0.28,
          0.62,
          1.32,
        ),
        keyIntensityScale: clamp(
          1 + norm * 0.26 + flameMod * 1.35 + flare * 0.6,
          0.55,
          1.95,
        ),
        ambientIntensityScale: clamp(
          1 - norm * 0.56 + flameMod * 0.32,
          0.32,
          1.05,
        ),
        fillIntensityScale: clamp(1 - norm * 0.46, 0.42, 1.05),
        envIntensityScale: clamp(1 - norm * 0.44, 0.45, 1.0),
        bloomAdd: norm * 1.1 + flare * 0.75 + Math.max(0, flameMod) * 0.7,
        keyTint: "#ff742e",
        keyTintMix: clamp(0.38 + norm * 0.56 + flare * 0.18, 0, 0.94),
        ambientTint: "#6a2210",
        ambientTintMix: clamp(0.34 + norm * 0.56, 0, 0.86),
        keyOrbitX,
        keyOrbitY,
        keyOrbitZ,
        lightningFlash: clamp(
          flare * 0.7 + Math.max(0, flame - 0.55) * high * 0.35,
          0,
          1,
        ),
      },
      gobo: {
        swayAdd: norm * 0.24 + impulse * 0.2,
        speedMult: 1 + norm * 1.1,
        opacityAdd: norm * 0.2,
        cloudBoost: 0,
        cloudDepth: 0.52,
        cloudSpeedMult: 1,
      },
      dust: {
        forceEnable: true,
        opacityAdd: 0.16 + norm * 0.54 + impulse * 0.26,
        speedMult: 1 + norm * 2.2 + impulse * 1.6,
        driftAdd: norm * 0.12 + impulse * 0.1,
        riseTarget: 0.36 + norm * 0.64 + impulse * 0.32,
        riseMix: clamp(0.65 + norm * 0.35, 0, 1),
        sizeMult: 1.1 + norm * 0.48,
        twinkleAdd: 0.9 + norm * 2.1,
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
    const swayAmp = norm * 0.018 + impulse * 0.01;

    return {
      active: true,
      presetId,
      level,
      lighting: {
        exposureScale: clamp(
          1 - norm * 0.22 - pulse * norm * 0.07 + gravityPulse * 0.14,
          0.62,
          1.16,
        ),
        keyIntensityScale: clamp(
          1 - norm * 0.12 + gravityPulse * 0.24,
          0.7,
          1.35,
        ),
        ambientIntensityScale: clamp(
          1 - norm * 0.44 + pulse * norm * 0.08,
          0.38,
          1.02,
        ),
        fillIntensityScale: clamp(1 + norm * 0.42, 1.0, 1.55),
        envIntensityScale: clamp(1 - norm * 0.36, 0.48, 1.0),
        bloomAdd: norm * 0.62 + gravityPulse * 0.55,
        keyTint: "#8cc2ff",
        keyTintMix: clamp(0.38 + norm * 0.54, 0, 0.9),
        ambientTint: "#1f3464",
        ambientTintMix: clamp(0.38 + norm * 0.54, 0, 0.86),
        keyOrbitX: Math.sin(time * 0.36) * norm * 0.65,
        keyOrbitY: norm * 0.55,
        keyOrbitZ: Math.cos(time * 0.31) * norm * 0.65,
        lightningFlash: clamp(gravityPulse * 0.68, 0, 1),
      },
      gobo: {
        swayAdd: 0,
        speedMult: Math.max(0.14, 1 - norm * 0.84),
        opacityAdd: norm * 0.16,
        cloudBoost: clamp(norm * 0.25, 0, 0.32),
        cloudDepth: clamp(0.58 + norm * 0.2, 0.52, 0.8),
        cloudSpeedMult: Math.max(0.25, 1 - norm * 0.68),
      },
      dust: {
        forceEnable: true,
        opacityAdd: 0.18 + norm * 0.46 + impulse * 0.24,
        speedMult: 1 + norm * 1.35 + impulse * 1.1,
        driftAdd: -0.04,
        riseTarget: 0.28 + norm * 0.56 + impulse * 0.28,
        riseMix: clamp(0.75 + norm * 0.25, 0, 1),
        sizeMult: 1.08 + norm * 0.42,
        twinkleAdd: 0.5 + norm * 1.2,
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

  const pendulumPhase = time * (2.35 + norm * 0.95);
  const pendulumAmp = 1.65 + norm * 3.15 + impulse * 1.4;
  const swingAngle = Math.sin(pendulumPhase) * pendulumAmp;
  const swingLift = Math.abs(Math.sin(pendulumPhase)) * (0.18 + norm * 0.35);
  const periodicRumble =
    Math.pow(Math.max(0, Math.sin(time * (0.95 + norm * 0.85))), 6) *
    (0.42 + norm * 0.82);
  const shakeEnergy = clamp(
    impulse * 1.25 + norm * 0.28 + periodicRumble * 0.95,
    0,
    1.55,
  );
  const quakeAmp = shakeEnergy * 0.036;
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
      keyOrbitY: -0.45 * norm + swingLift,
      keyOrbitZ: Math.cos(pendulumPhase * 0.5) * (0.45 + norm * 1.15),
      lightningFlash: clamp(impulse * 0.32, 0, 0.5),
    },
    gobo: {
      swayAdd: norm * 0.28 + shakeEnergy * 0.5,
      speedMult: 1 + norm * 1.4 + shakeEnergy * 2.2,
      opacityAdd: norm * 0.1,
      cloudBoost: 0,
      cloudDepth: 0.52,
      cloudSpeedMult: 1,
    },
    dust: {
      forceEnable: true,
      opacityAdd: 0.18 + norm * 0.5 + impulse * 0.34,
      speedMult: 1 + norm * 2.8 + shakeEnergy * 2.6,
      driftAdd: norm * 0.14 + shakeEnergy * 0.16,
      riseTarget: -0.44 - norm * 0.62 - impulse * 0.35,
      riseMix: clamp(0.76 + norm * 0.24, 0, 1),
      sizeMult: 1.08 + norm * 0.4,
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
      Math.max(0, Math.sin(time * (1.25 + norm * 1.05) + phaseA * 0.32)),
      3,
    );
    const windStrength = norm * (0.22 + gustWave * 1.25) + impulse * 1.25;
    const flutter = Math.sin(time * (10.4 + variant * 5.5) + phaseB);
    out.active = true;
    out.dx = (0.45 + Math.sin(time * 2.9 + phaseA) * 0.55) * windStrength * 0.026;
    out.dz = Math.cos(time * 2.5 + phaseB) * windStrength * 0.016;
    out.dy = Math.max(
      0,
      windStrength * (0.01 + (flutter * 0.5 + 0.5) * 0.032),
    );
    out.tiltX = flutter * windStrength * 0.115;
    out.tiltZ = Math.cos(time * 7.2 + phaseA) * windStrength * 0.098;
    out.dyaw = Math.sin(time * 4.4 + phaseB) * windStrength * 0.064;
    return out;
  }

  if (presetId === "ember") {
    const updraft = norm * 0.24 + impulse * 0.32;
    const wave = Math.sin(time * (2.6 + variant * 1.4) + phaseA);
    out.active = true;
    out.dx = Math.sin(time * 1.2 + phaseB) * updraft * 0.0012;
    out.dz = Math.cos(time * 1.1 + phaseA) * updraft * 0.0012;
    out.dy = Math.max(0, updraft * (0.0008 + (wave * 0.5 + 0.5) * 0.0018));
    out.tiltX = wave * updraft * 0.008;
    out.tiltZ = Math.sin(time * 2.2 + phaseB) * updraft * 0.007;
    out.dyaw = Math.cos(time * 1.5 + phaseA) * updraft * 0.004;
    return out;
  }

  if (presetId === "void") {
    const levitation = clamp(norm * 1.25 + impulse * 0.48, 0, 1.45);
    const bob = Math.sin(time * (1.05 + variant * 0.55) + phaseA);
    const roll = Math.cos(time * (0.78 + variant * 0.42) + phaseB);
    const baseHeight = (0.11 + variant * 0.13) * levitation;
    out.active = true;
    out.dx = Math.sin(time * 0.56 + phaseB) * levitation * 0.024;
    out.dz = Math.cos(time * 0.5 + phaseA) * levitation * 0.024;
    out.dy = Math.max(
      0.022,
      baseHeight + (bob * 0.5 + 0.5) * 0.072 * levitation,
    );
    out.tiltX = bob * levitation * 0.135;
    out.tiltZ = roll * levitation * 0.125;
    out.dyaw = Math.sin(time * 0.44 + phaseA) * levitation * 0.12;
    return out;
  }

  const pulseBurst =
    Math.pow(Math.max(0, Math.sin(time * 0.95 + variant * 0.45)), 6) *
    (0.45 + norm * 0.85);
  const energy = clamp(
    impulse * 1.35 + norm * 0.36 + pulseBurst * 0.98,
    0,
    1.55,
  );
  out.active = true;
  out.dx = Math.sin(time * (42 + variant * 16) + phaseA) * energy * 0.022;
  out.dz = Math.cos(time * (38 + variant * 13) + phaseB) * energy * 0.022;
  out.dy = Math.max(0, Math.abs(Math.sin(time * 34 + phaseA)) * energy * 0.005);
  out.tiltX = Math.sin(time * 30 + phaseB) * energy * 0.018;
  out.tiltZ = Math.cos(time * 33 + phaseA) * energy * 0.018;
  out.dyaw = Math.sin(time * 24 + phaseB) * energy * 0.042;
  return out;
}
