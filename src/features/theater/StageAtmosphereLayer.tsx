import { useEffect, useMemo, useRef } from "react";
import {
  computeLightingRig,
  GOBO_PATTERNS,
  LIGHTING_PRESETS,
} from "../../scene/lightingPresets.js";
import {
  computePhysicalAtmosphereFrame,
  type PhysicalClockPresetId,
} from "../../scene/physicalClockFx.ts";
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

export const THEATER_WEATHER_META: readonly WeatherMeta[] = [
  {
    id: "none",
    label: "静谧台面",
    subtitle: "仅保留台面主光与自然影调",
    swatches: ["#e9dec8", "#3b352c"],
  },
  {
    id: "breeze",
    label: "穿堂微风",
    subtitle: "树影轻晃 · 纸偶随风微摆 · 浮尘流转",
    swatches: ["#dbe8df", "#3f5b4a"],
  },
  {
    id: "rain",
    label: "细雨打窗",
    subtitle: "斜雨落光 · 窗棂水影 · 湿冷微风",
    swatches: ["#b9cfe3", "#2b3b4c"],
  },
  {
    id: "storm",
    label: "暴雨惊雷",
    subtitle: "狂风掀偶 · 倾盆暴雨 · 闪雷强光震台",
    swatches: ["#8bb2dc", "#182334"],
  },
  {
    id: "ember",
    label: "烛火余烬",
    subtitle: "近烛跳影 · 暖金火星缓升 · 暗角沉静",
    swatches: ["#ff9d52", "#3a1b12"],
  },
  {
    id: "quake",
    label: "地脉震颤",
    subtitle: "顶灯扫影 · 细灰簌落 · 间歇顿震",
    swatches: ["#d6ba8b", "#30271d"],
  },
  {
    id: "void",
    label: "失重异象",
    subtitle: "纸偶微浮 · 投影分离 · 冷蓝微光",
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
 * Optional live bridge when TheaterStagePlayer is mounted inside
 * OpenVeilBoard's 3D WebGPU CounterScene, allowing beats to drive
 * tabletop lighting & clock weather natively.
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
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  depth: number;
}

interface DustParticle {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
}

interface WindRibbon {
  x: number;
  y: number;
  length: number;
  speed: number;
  amp: number;
  phase: number;
  alpha: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const value = parseInt(clean.length === 3 ? clean.replace(/(.)/g, "$1$1") : clean, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mapWeatherToPhysicalPreset(
  weather: WeatherEffectId,
): PhysicalClockPresetId | null {
  if (weather === "storm" || weather === "rain") return "storm";
  if (weather === "ember") return "ember";
  if (weather === "quake") return "quake";
  if (weather === "void") return "void";
  return null;
}

export function resolveStageLightingRig(atmosphere: ResolvedStageAtmosphere) {
  const preset =
    THEATER_LIGHTING_META.find((item) => item.id === atmosphere.lightingPreset) ??
    THEATER_LIGHTING_META[0];
  return computeLightingRig({
    ...preset.state,
    goboPattern: atmosphere.goboPattern,
    goboOpacity:
      atmosphere.goboPattern === "none"
        ? 0
        : Math.max(0.58, preset.state.goboOpacity),
    goboSway:
      atmosphere.weather === "storm"
        ? 1.15
        : atmosphere.weather === "breeze" || atmosphere.weather === "rain"
          ? Math.max(0.65, preset.state.goboSway)
          : preset.state.goboSway,
    clouds:
      preset.state.clouds ||
      atmosphere.weather === "rain" ||
      atmosphere.weather === "storm",
    dustEnabled:
      preset.state.dustEnabled ||
      atmosphere.weather === "breeze" ||
      atmosphere.weather === "ember" ||
      atmosphere.weather === "quake" ||
      atmosphere.weather === "void",
  });
}

export function StageAtmosphereLayer({
  atmosphere,
  impulse,
  impulseNonce,
  stageRef,
  sceneBridge,
}: {
  atmosphere: ResolvedStageAtmosphere;
  impulse?: StageImpulseKind;
  impulseNonce: number;
  stageRef: React.RefObject<HTMLDivElement | null>;
  sceneBridge?: OpenVeilBoardSceneBridge;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const goboRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const impulseEnergyRef = useRef(0);
  const impulseKindRef = useRef<StageImpulseKind | undefined>(impulse);
  const lastImpulseNonceRef = useRef(impulseNonce);

  const rig = useMemo(() => resolveStageLightingRig(atmosphere), [atmosphere]);

  useEffect(() => {
    if (impulseNonce !== lastImpulseNonceRef.current) {
      lastImpulseNonceRef.current = impulseNonce;
      impulseKindRef.current = impulse;
      impulseEnergyRef.current = 1;
    }
  }, [impulse, impulseNonce]);

  // Drive native OpenVeilBoard 3D tabletop scene if mounted inside Board.tsx
  useEffect(() => {
    if (!sceneBridge) return;
    sceneBridge.setLightingState?.(rig.state);
    const physPreset = mapWeatherToPhysicalPreset(atmosphere.weather);
    if (sceneBridge.setClockAtmosphere) {
      if (physPreset) {
        const levelSegs = 6;
        const value = Math.max(
          2,
          Math.min(levelSegs, Math.round(atmosphere.intensity * levelSegs)),
        );
        sceneBridge.setClockAtmosphere({
          clock: {
            key: `theater:${physPreset}`,
            value,
            segments: levelSegs,
            atmosphere: physPreset,
          },
          presetId: physPreset,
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
  }, [sceneBridge, rig.state, atmosphere.weather, atmosphere.intensity, impulseNonce]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stageEl = stageRef.current;
    if (!canvas || !stageEl) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const width = 960;
    const height = 540;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const [keyR, keyG, keyB] = hexToRgb(rig.key.color);
    const [dustR, dustG, dustB] = hexToRgb(rig.dust.color);
    const shadowOffsetX = Math.round(Math.sin((rig.state.azimuth * Math.PI) / 180) * -18);
    stageEl.style.setProperty("--vt-light-shadow-x", `${shadowOffsetX}px`);
    stageEl.style.setProperty("--vt-key-color", rig.key.color);
    stageEl.style.setProperty("--vt-ambient-color", rig.ambient.color);
    stageEl.style.setProperty("--vt-gobo-color", rig.gobo.color);

    const intensity = Math.max(0.15, Math.min(1, atmosphere.intensity));
    const rainCount =
      atmosphere.weather === "storm"
        ? Math.round(115 * intensity)
        : atmosphere.weather === "rain"
          ? Math.round(62 * intensity)
          : 0;
    const rainDrops: RainDrop[] = Array.from({ length: rainCount }, (_, i) => {
      const depth = 0.45 + ((i * 37) % 100) / 160;
      return {
        x: ((i * 193) % (width + 240)) - 120,
        y: (i * 97) % height,
        len: (atmosphere.weather === "storm" ? 36 : 22) * depth,
        speed: (atmosphere.weather === "storm" ? 960 : 620) * depth,
        alpha: (atmosphere.weather === "storm" ? 0.42 : 0.28) * depth,
        depth,
      };
    });

    const dustCount =
      atmosphere.weather === "ember"
        ? Math.round(48 * intensity)
        : atmosphere.weather === "void"
          ? Math.round(42 * intensity)
          : atmosphere.weather === "quake"
            ? Math.round(46 * intensity)
            : rig.dust.enabled
              ? 30
              : 0;
    const dustParticles: DustParticle[] = Array.from({ length: dustCount }, (_, i) => ({
      x: (i * 131 + 37) % width,
      y: (i * 83 + 19) % height,
      radius:
        atmosphere.weather === "ember"
          ? 1.3 + (i % 4) * 0.65
          : 1.1 + (i % 3) * 0.55,
      vx: (i % 2 === 0 ? 1 : -1) * (8 + (i % 7) * 2.5),
      vy:
        atmosphere.weather === "ember"
          ? -(34 + (i % 9) * 6)
          : atmosphere.weather === "quake"
            ? 28 + (i % 7) * 6
            : -(5 + (i % 5) * 2.4),
      phase: i * 0.9,
      alpha: 0.22 + ((i * 29) % 50) / 100,
    }));

    const windCount =
      atmosphere.weather === "storm"
        ? 7
        : atmosphere.weather === "breeze"
          ? 5
          : atmosphere.weather === "rain"
            ? 3
            : 0;
    const windRibbons: WindRibbon[] = Array.from({ length: windCount }, (_, i) => ({
      x: (i * 210) % width,
      y: 70 + ((i * 89) % (height - 150)),
      length: 120 + (i % 3) * 65,
      speed: (atmosphere.weather === "storm" ? 420 : 190) + (i % 4) * 38,
      amp: 8 + (i % 3) * 5,
      phase: i * 1.3,
      alpha: atmosphere.weather === "storm" ? 0.16 : 0.11,
    }));

    let rafId = 0;
    let lastTs = performance.now();
    let elapsedSec = 0;

    const needsAnimation =
      !reducedMotion &&
      (atmosphere.weather !== "none" ||
        rig.dust.enabled ||
        rig.gobo.sway > 0.02 ||
        rig.gobo.clouds ||
        impulseEnergyRef.current > 0.01);

    const renderFrame = (dt: number) => {
      elapsedSec += dt;
      if (impulseEnergyRef.current > 0) {
        impulseEnergyRef.current = Math.max(0, impulseEnergyRef.current - dt * 1.45);
      }
      const impulseVal = impulseEnergyRef.current;
      const physPreset = mapWeatherToPhysicalPreset(atmosphere.weather);
      const physFrame = physPreset
        ? computePhysicalAtmosphereFrame({
            presetId: physPreset,
            severity:
              atmosphere.weather === "storm"
                ? "critical"
                : "drift",
            intensity,
            effectiveLevel:
              atmosphere.weather === "storm"
                ? 0.92 * intensity
                : atmosphere.weather === "rain"
                  ? 0.36 * intensity
                  : 0.72 * intensity,
            impulse: impulseVal,
            timeSec: elapsedSec,
          })
        : null;

      // Wind physics pushed into CSS variables for puppets, hanging stickers & velvet curtains
      const baseWind =
        atmosphere.weather === "storm"
          ? 1.0 * intensity
          : atmosphere.weather === "breeze"
            ? 0.62 * intensity
            : atmosphere.weather === "rain"
              ? 0.42 * intensity
              : 0;
      const gustBoost =
        impulseKindRef.current === "gust" ? impulseVal * 0.95 : impulseVal * 0.4;
      const windForce = baseWind + gustBoost;
      const gustWave =
        Math.sin(elapsedSec * 2.1) * 0.55 +
        Math.sin(elapsedSec * 4.7 + 1.2) * 0.3 +
        0.45;
      const windTiltDeg = windForce > 0.02 ? (windForce * (2.4 + gustWave * 3.6)).toFixed(2) : "0";
      const curtainBillowPx = windForce > 0.02 ? (windForce * (4 + gustWave * 9)).toFixed(1) : "0";

      // Lightning & lamp flicker
      const thunderImpulseFlash =
        impulseKindRef.current === "thunder" && impulseVal > 0.2
          ? Math.pow((impulseVal - 0.2) / 0.8, 1.4)
          : 0;
      const lightningFlash = Math.min(
        1,
        Math.max(
          atmosphere.weather === "storm" ? (physFrame?.lighting.lightningFlash ?? 0) : 0,
          thunderImpulseFlash,
        ),
      );
      const emberFlicker =
        atmosphere.weather === "ember"
          ? 0.93 +
            Math.sin(elapsedSec * 11.3) * 0.045 +
            Math.sin(elapsedSec * 23.7 + 0.8) * 0.025
          : atmosphere.weather === "storm" && lightningFlash < 0.1
            ? 0.96 + Math.sin(elapsedSec * 19.2) * 0.03 * intensity
            : 1;

      // Quake / thunder micro-shake
      const quakeActive =
        atmosphere.weather === "quake" ||
        (impulseKindRef.current === "tremor" && impulseVal > 0.02) ||
        lightningFlash > 0.35;
      const shakeAmp =
        atmosphere.weather === "quake"
          ? 3.4 * intensity + impulseVal * 4.5
          : impulseKindRef.current === "tremor"
            ? impulseVal * 5.2
            : lightningFlash * 2.8;
      const shakeX = quakeActive ? (Math.sin(elapsedSec * 36) * shakeAmp).toFixed(2) : "0";
      const shakeY = quakeActive ? (Math.cos(elapsedSec * 29) * shakeAmp * 0.65).toFixed(2) : "0";

      // Void gentle levitation
      const voidFloatPx =
        atmosphere.weather === "void"
          ? (-8 * intensity + Math.sin(elapsedSec * 1.9) * 5.5 * intensity).toFixed(2)
          : "0";

      stageEl.style.setProperty("--vt-wind-tilt", `${windTiltDeg}deg`);
      stageEl.style.setProperty("--vt-curtain-billow", `${curtainBillowPx}px`);
      stageEl.style.setProperty("--vt-lamp-flicker", emberFlicker.toFixed(3));
      stageEl.style.setProperty("--vt-shake-x", `${shakeX}px`);
      stageEl.style.setProperty("--vt-shake-y", `${shakeY}px`);
      stageEl.style.setProperty("--vt-void-float", `${voidFloatPx}px`);

      if (flashRef.current) {
        flashRef.current.style.opacity =
          lightningFlash > 0.01 ? (lightningFlash * 0.72).toFixed(3) : "0";
      }

      // Animate real OpenVeilBoard gobo shadow sway & lamp sweep
      if (goboRef.current) {
        const swaySpeed =
          atmosphere.weather === "storm"
            ? 2.8
            : atmosphere.weather === "breeze" || atmosphere.weather === "rain"
              ? 1.5
              : 0.75;
        const swayAmp =
          atmosphere.weather === "quake"
            ? 18 * intensity
            : (rig.gobo.sway * 14 + windForce * 16);
        const gx = Math.sin(elapsedSec * swaySpeed) * swayAmp;
        const gy = Math.cos(elapsedSec * swaySpeed * 0.72) * (swayAmp * 0.4);
        const gRot = Math.sin(elapsedSec * swaySpeed * 0.65) * (windForce * 2.4);
        goboRef.current.style.transform = `translate3d(${gx.toFixed(1)}px, ${gy.toFixed(1)}px, 0) rotate(${gRot.toFixed(2)}deg) scale(1.12)`;
      }

      // Paint atmospheric particle canvas
      ctx.clearRect(0, 0, width, height);

      // 1. Drifting translucent wind ribbons
      if (windRibbons.length > 0 && windForce > 0.05) {
        ctx.save();
        ctx.lineCap = "round";
        for (const ribbon of windRibbons) {
          ribbon.x += ribbon.speed * (0.65 + windForce * 0.8) * dt;
          if (ribbon.x - ribbon.length > width + 40) {
            ribbon.x = -ribbon.length - 20;
          }
          const grad = ctx.createLinearGradient(
            ribbon.x - ribbon.length,
            ribbon.y,
            ribbon.x,
            ribbon.y,
          );
          grad.addColorStop(0, "rgba(235, 244, 248, 0)");
          grad.addColorStop(0.55, `rgba(235, 244, 248, ${(ribbon.alpha * Math.min(1.3, windForce)).toFixed(3)})`);
          grad.addColorStop(1, "rgba(235, 244, 248, 0)");
          ctx.strokeStyle = grad;
          ctx.lineWidth = atmosphere.weather === "storm" ? 1.8 : 1.3;
          ctx.beginPath();
          const segments = 10;
          for (let s = 0; s <= segments; s += 1) {
            const t = s / segments;
            const px = ribbon.x - ribbon.length * (1 - t);
            const py =
              ribbon.y +
              Math.sin(t * Math.PI * 2 + elapsedSec * 3.4 + ribbon.phase) *
                ribbon.amp;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2. Slanted rain streaks + stage apron splash mist
      if (rainDrops.length > 0) {
        const slant = atmosphere.weather === "storm" ? -0.34 : -0.17;
        ctx.save();
        ctx.lineCap = "round";
        for (const drop of rainDrops) {
          drop.y += drop.speed * dt;
          drop.x += drop.speed * slant * dt;
          if (drop.y > height - 18) {
            // Draw faint apron mist splash
            ctx.fillStyle = `rgba(215, 232, 248, ${(drop.alpha * 0.45).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(drop.x, height - 22, 3.2 * drop.depth, 1.1, 0, 0, Math.PI * 2);
            ctx.fill();
            drop.y = -drop.len - Math.random() * 40;
            drop.x = Math.random() * (width + 240) - 80;
          }
          const brightBoost = 1 + lightningFlash * 0.9;
          ctx.strokeStyle = `rgba(${Math.min(255, Math.round(keyR * 0.55 + 115))}, ${Math.min(255, Math.round(keyG * 0.55 + 125))}, ${Math.min(255, Math.round(keyB * 0.6 + 135))}, ${Math.min(0.85, drop.alpha * brightBoost).toFixed(3)})`;
          ctx.lineWidth = atmosphere.weather === "storm" ? 1.35 * drop.depth : 1.0 * drop.depth;
          ctx.beginPath();
          ctx.moveTo(drop.x, drop.y);
          ctx.lineTo(drop.x - drop.len * slant, drop.y - drop.len);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3. Lit dust motes / rising embers / void particles / quake plaster dust
      if (dustParticles.length > 0) {
        ctx.save();
        for (const p of dustParticles) {
          const windDrift = windForce * 62;
          p.x += (p.vx + windDrift + Math.sin(elapsedSec * 1.4 + p.phase) * 9) * dt;
          p.y += p.vy * dt;
          if (p.x > width + 16) p.x = -16;
          if (p.x < -16) p.x = width + 16;
          if (p.y < -16) p.y = height + 12;
          if (p.y > height + 16) p.y = -12;

          const twinkle = 0.62 + 0.38 * Math.sin(elapsedSec * 2.8 + p.phase);
          const a = p.alpha * twinkle;
          if (atmosphere.weather === "ember") {
            ctx.fillStyle = `rgba(255, 168, 84, ${Math.min(0.95, a * 1.45).toFixed(3)})`;
            ctx.shadowColor = "rgba(255, 118, 42, 0.8)";
            ctx.shadowBlur = 7;
          } else if (atmosphere.weather === "void") {
            ctx.fillStyle = `rgba(154, 212, 255, ${Math.min(0.85, a * 1.25).toFixed(3)})`;
            ctx.shadowColor = "rgba(116, 184, 255, 0.7)";
            ctx.shadowBlur = 6;
          } else {
            ctx.fillStyle = `rgba(${dustR}, ${dustG}, ${dustB}, ${(a * 0.68).toFixed(3)})`;
            ctx.shadowBlur = 0;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    };

    renderFrame(0.016);
    if (!needsAnimation) {
      return () => {};
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      renderFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [atmosphere, rig, stageRef]);

  const [keyR, keyG, keyB] = hexToRgb(rig.key.color);
  const [ambR, ambG, ambB] = hexToRgb(rig.ambient.color);
  const spotCenterX = Math.max(18, Math.min(82, 50 + rig.state.azimuth * 0.42));
  const spotCenterY = Math.max(8, Math.min(44, 62 - rig.state.elevation * 0.65));
  const goboOpacity = rig.gobo.enabled
    ? Math.min(0.72, rig.gobo.opacity * 0.68)
    : 0;

  return (
    <>
      {/* Directional Kelvin key-light & ambient wash (OpenVeilBoard lightingPresets) */}
      <div
        className="vt-lighting-wash"
        style={{
          background: `radial-gradient(ellipse 74% 78% at ${spotCenterX}% ${spotCenterY}%, rgba(${keyR}, ${keyG}, ${keyB}, ${(0.24 * rig.state.brightness).toFixed(3)}) 0%, rgba(${ambR}, ${ambG}, ${ambB}, 0.08) 48%, rgba(11, 14, 15, ${(0.44 + (rig.state.contrast - 0.8) * 0.24).toFixed(3)}) 100%)`,
        }}
        aria-hidden="true"
      />

      {/* Real OpenVeilBoard Gobo shadow projection (flora texture / blinds / window / lamp) */}
      {rig.gobo.enabled && (
        <div
          ref={goboRef}
          className={`vt-gobo-layer vt-gobo-${rig.gobo.pattern}`}
          style={{
            opacity: goboOpacity,
            filter:
              rig.gobo.soft > 0.2
                ? `blur(${Math.min(5, rig.gobo.soft * 1.4).toFixed(1)}px)`
                : undefined,
          }}
          aria-hidden="true"
        />
      )}

      {/* Moving cloud shadows when clouds/rain/storm are active */}
      {rig.gobo.clouds && (
        <div className="vt-cloud-veil" aria-hidden="true" />
      )}

      {/* Real-time rain / wind / sunlit dust / ember / void canvas */}
      <canvas
        ref={canvasRef}
        className="vt-fx-canvas"
        aria-hidden="true"
      />

      {/* Lightning specular flash */}
      <div ref={flashRef} className="vt-lightning-flash" aria-hidden="true" />
    </>
  );
}
