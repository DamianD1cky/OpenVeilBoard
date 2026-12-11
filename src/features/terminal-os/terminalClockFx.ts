export type TerminalClockSeverity =
  | "idle"
  | "nominal"
  | "ripple"
  | "drift"
  | "critical"
  | "triggered";

export interface TerminalClockInput {
  key: string;
  noteId: string;
  capId: string;
  noteTitle: string;
  name: string;
  segments: number;
  value: number;
  consequence: string;
  primary: boolean;
  glitch?: boolean;
}

export interface TerminalClockFxState {
  severity: TerminalClockSeverity;
  value: number;
  segments: number;
  remaining: number;
  ratio: number;
  intensity: number;
  glitchEnabled: boolean;
  glitchActive: boolean;
  statusCode: string;
  statusLabel: string;
  pulseIntervalRangeMs: [number, number] | null;
  pulseDurationRangeMs: [number, number] | null;
  stepImpulseMs: number;
}

export interface GlitchSliceSpec {
  id: number;
  topPct: number;
  heightPct: number;
  shiftPx: number;
  opacity: number;
  tone: "primary" | "alert" | "invert";
}

const GLITCH_GLYPHS = "█▓▒░#@$%&/\\=?*+01X<>";

export function isClockGlitchEnabled(
  clock: Pick<TerminalClockInput, "glitch"> | null | undefined,
): boolean {
  if (!clock) return false;
  return clock.glitch !== false;
}

export function resolveClockSeverity(
  clock: TerminalClockInput | null | undefined,
): TerminalClockFxState {
  if (!clock) {
    return {
      severity: "idle",
      value: 0,
      segments: 0,
      remaining: 0,
      ratio: 0,
      intensity: 0,
      glitchEnabled: false,
      glitchActive: false,
      statusCode: "STANDBY",
      statusLabel: "待机",
      pulseIntervalRangeMs: null,
      pulseDurationRangeMs: null,
      stepImpulseMs: 0,
    };
  }

  const segments = Math.max(2, Math.min(24, Math.floor(Number(clock.segments) || 6)));
  const value = Math.max(0, Math.min(segments, Math.floor(Number(clock.value) || 0)));
  const remaining = Math.max(0, segments - value);
  const ratio = value / segments;
  const intensity =
    value <= 0 ? 0 : Number(Math.min(1, 0.24 + ratio * 0.76).toFixed(3));
  const glitchEnabled = isClockGlitchEnabled(clock);

  if (value >= segments) {
    return {
      severity: "triggered",
      value,
      segments,
      remaining: 0,
      ratio: 1,
      intensity: 1,
      glitchEnabled,
      glitchActive: glitchEnabled,
      statusCode: "KERNEL_PANIC // TRIGGERED",
      statusLabel: "已触发",
      pulseIntervalRangeMs: glitchEnabled ? [3200, 5600] : null,
      pulseDurationRangeMs: glitchEnabled ? [190, 320] : null,
      stepImpulseMs: glitchEnabled ? 520 : 0,
    };
  }

  if (remaining === 1) {
    return {
      severity: "critical",
      value,
      segments,
      remaining,
      ratio,
      intensity: Math.max(0.84, intensity),
      glitchEnabled,
      glitchActive: glitchEnabled,
      statusCode: "UNSTABLE // T-1 SEG",
      statusLabel: "仅余一格",
      pulseIntervalRangeMs: glitchEnabled ? [950, 2100] : null,
      pulseDurationRangeMs: glitchEnabled ? [240, 440] : null,
      stepImpulseMs: glitchEnabled ? 460 : 0,
    };
  }

  if (ratio >= 0.45) {
    const waitScale = Math.max(0.55, 1.15 - ratio * 0.75);
    return {
      severity: "drift",
      value,
      segments,
      remaining,
      ratio,
      intensity,
      glitchEnabled,
      glitchActive: glitchEnabled,
      statusCode: "SIGNAL_DRIFT // ESCALATING",
      statusLabel: "事态逼近",
      pulseIntervalRangeMs: glitchEnabled
        ? [Math.round(2200 * waitScale), Math.round(4100 * waitScale)]
        : null,
      pulseDurationRangeMs: glitchEnabled ? [180, 330] : null,
      stepImpulseMs: glitchEnabled ? Math.round(260 + intensity * 160) : 0,
    };
  }

  if (value >= 1) {
    const waitScale = Math.max(0.72, 1.18 - ratio * 0.9);
    return {
      severity: "ripple",
      value,
      segments,
      remaining,
      ratio,
      intensity,
      glitchEnabled,
      glitchActive: glitchEnabled,
      statusCode: "SIGNAL_NOISE // ACTIVE",
      statusLabel: "信号受扰",
      pulseIntervalRangeMs: glitchEnabled
        ? [Math.round(3600 * waitScale), Math.round(6200 * waitScale)]
        : null,
      pulseDurationRangeMs: glitchEnabled ? [140, 240] : null,
      stepImpulseMs: glitchEnabled ? Math.round(200 + intensity * 140) : 0,
    };
  }

  return {
    severity: "nominal",
    value,
    segments,
    remaining,
    ratio,
    intensity: 0,
    glitchEnabled,
    glitchActive: false,
    statusCode: "CLOCKD // ACTIVE",
    statusLabel: "进行中",
    pulseIntervalRangeMs: null,
    pulseDurationRangeMs: null,
    stepImpulseMs: 0,
  };
}

function nextPseudoRandom(seed: number): number {
  const next = (seed * 1664525 + 1013904223) >>> 0;
  return next / 0xffffffff;
}

export function scrambleGlitchText(
  text: string,
  seed: number,
  intensity = 0.24,
): string {
  if (!text || intensity <= 0) return text;
  const chars = Array.from(text);
  let cursor = (seed * 2654435761) >>> 0;
  const out = chars.map((ch, idx) => {
    if (/\s/.test(ch)) return ch;
    cursor = (cursor * 1664525 + 1013904223 + idx * 31) >>> 0;
    const roll = cursor / 0xffffffff;
    if (roll < intensity) {
      const glyphIdx = (cursor >>> 8) % GLITCH_GLYPHS.length;
      return GLITCH_GLYPHS[glyphIdx];
    }
    return ch;
  });
  return out.join("");
}

export function generateGlitchSlices(
  severity: TerminalClockSeverity,
  seed: number,
  burst = false,
  intensity = 0.5,
): GlitchSliceSpec[] {
  if (severity === "idle" || severity === "nominal") return [];
  const clampedIntensity = Math.max(0.2, Math.min(1, intensity));
  const count = burst
    ? 7
    : severity === "critical"
      ? 5
      : severity === "drift"
        ? Math.max(2, Math.round(2 + clampedIntensity * 2))
        : severity === "triggered"
          ? 3
          : 2;
  const maxShift = burst
    ? 38
    : severity === "critical"
      ? 24
      : severity === "drift"
        ? Math.round(10 + clampedIntensity * 10)
        : severity === "triggered"
          ? 14
          : Math.round(5 + clampedIntensity * 6);

  const slices: GlitchSliceSpec[] = [];
  let state = (seed * 747796405 + 2891336453) >>> 0;
  for (let idx = 0; idx < count; idx++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const rTop = nextPseudoRandom(state);
    state = (state * 1664525 + 1013904223) >>> 0;
    const rHeight = nextPseudoRandom(state);
    state = (state * 1664525 + 1013904223) >>> 0;
    const rShift = nextPseudoRandom(state);
    state = (state * 1664525 + 1013904223) >>> 0;
    const rTone = nextPseudoRandom(state);

    const topPct = Math.round(6 + rTop * 84);
    const heightPct = burst
      ? Number((2.6 + rHeight * 9.5).toFixed(1))
      : severity === "critical"
        ? Number((1.8 + rHeight * 6.4).toFixed(1))
        : severity === "drift"
          ? Number((1.1 + rHeight * 4.2).toFixed(1))
          : Number((0.8 + rHeight * 2.6).toFixed(1));
    const direction = rShift >= 0.5 ? 1 : -1;
    const shiftPx = Math.round(
      direction * (3 + Math.abs(rShift * 2 - 1) * maxShift),
    );
    const tone: GlitchSliceSpec["tone"] =
      burst && rTone > 0.55
        ? "invert"
        : rTone > 0.42
          ? "alert"
          : "primary";
    const opacity = burst
      ? Number((0.52 + rHeight * 0.38).toFixed(2))
      : severity === "critical"
        ? Number((0.36 + rHeight * 0.34).toFixed(2))
        : severity === "drift"
          ? Number((0.24 + clampedIntensity * 0.24 + rHeight * 0.16).toFixed(2))
          : Number((0.18 + clampedIntensity * 0.18 + rHeight * 0.12).toFixed(2));

    slices.push({
      id: idx,
      topPct,
      heightPct,
      shiftPx,
      opacity,
      tone,
    });
  }
  return slices;
}

export function formatClockTransitionLog(
  clock: TerminalClockInput,
  previousValue: number,
): { tone: "sys" | "warn" | "error" | "ok"; badge: string; text: string } {
  const fx = resolveClockSeverity(clock);
  const title = clock.name || clock.noteTitle || "事件钟";
  const step = `${previousValue}/${fx.segments} -> ${fx.value}/${fx.segments}`;

  if (fx.severity === "triggered") {
    const detail = clock.consequence
      ? ` // 满格后果：${clock.consequence}`
      : "";
    return {
      tone: "error",
      badge: "CLOCKD",
      text: `EVENT TRIGGERED · 「${title}」已满格 (${step})${detail}`,
    };
  }

  if (fx.severity === "critical") {
    return {
      tone: "warn",
      badge: "CLOCKD",
      text: `CRITICAL [T-1] · 「${title}」逼近阈值 (${step}) · 信号不稳定`,
    };
  }

  if (fx.severity === "drift" && fx.value > previousValue) {
    return {
      tone: "warn",
      badge: "CLOCKD",
      text: `SIGNAL_DRIFT · 「${title}」进度过半 (${step})`,
    };
  }

  return {
    tone: fx.value < previousValue ? "ok" : "sys",
    badge: "CLOCKD",
    text: `SYNC · 「${title}」${fx.value < previousValue ? "回退" : "推进"} (${step})`,
  };
}
