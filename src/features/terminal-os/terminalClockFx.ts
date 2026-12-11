export type TerminalClockSeverity =
  | "idle"
  | "nominal"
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
  glitchEnabled: boolean;
  glitchActive: boolean;
  statusCode: string;
  statusLabel: string;
  pulseIntervalRangeMs: [number, number] | null;
  pulseDurationRangeMs: [number, number] | null;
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
      glitchEnabled: false,
      glitchActive: false,
      statusCode: "STANDBY",
      statusLabel: "待机",
      pulseIntervalRangeMs: null,
      pulseDurationRangeMs: null,
    };
  }

  const segments = Math.max(2, Math.min(24, Math.floor(Number(clock.segments) || 6)));
  const value = Math.max(0, Math.min(segments, Math.floor(Number(clock.value) || 0)));
  const remaining = Math.max(0, segments - value);
  const ratio = value / segments;
  const glitchEnabled = isClockGlitchEnabled(clock);

  if (value >= segments) {
    return {
      severity: "triggered",
      value,
      segments,
      remaining: 0,
      ratio: 1,
      glitchEnabled,
      glitchActive: glitchEnabled,
      statusCode: "KERNEL_PANIC // TRIGGERED",
      statusLabel: "已触发",
      pulseIntervalRangeMs: glitchEnabled ? [5600, 9600] : null,
      pulseDurationRangeMs: glitchEnabled ? [130, 210] : null,
    };
  }

  if (remaining === 1) {
    return {
      severity: "critical",
      value,
      segments,
      remaining,
      ratio,
      glitchEnabled,
      glitchActive: glitchEnabled,
      statusCode: "UNSTABLE // T-1 SEG",
      statusLabel: "仅余一格",
      pulseIntervalRangeMs: glitchEnabled ? [2400, 4800] : null,
      pulseDurationRangeMs: glitchEnabled ? [160, 280] : null,
    };
  }

  if (ratio >= 0.5) {
    return {
      severity: "drift",
      value,
      segments,
      remaining,
      ratio,
      glitchEnabled,
      glitchActive: glitchEnabled,
      statusCode: "SIGNAL_DRIFT // ESCALATING",
      statusLabel: "事态逼近",
      pulseIntervalRangeMs: glitchEnabled ? [7800, 13200] : null,
      pulseDurationRangeMs: glitchEnabled ? [100, 170] : null,
    };
  }

  return {
    severity: "nominal",
    value,
    segments,
    remaining,
    ratio,
    glitchEnabled,
    glitchActive: false,
    statusCode: "CLOCKD // ACTIVE",
    statusLabel: "进行中",
    pulseIntervalRangeMs: null,
    pulseDurationRangeMs: null,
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
): GlitchSliceSpec[] {
  if (severity === "idle" || severity === "nominal") return [];
  const count = burst
    ? 5
    : severity === "critical"
      ? 3
      : severity === "triggered"
        ? 2
        : 1;
  const maxShift = burst
    ? 26
    : severity === "critical"
      ? 14
      : severity === "triggered"
        ? 10
        : 5;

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
      ? Number((2.2 + rHeight * 7.5).toFixed(1))
      : severity === "critical"
        ? Number((1.4 + rHeight * 4.8).toFixed(1))
        : Number((0.7 + rHeight * 2.2).toFixed(1));
    const direction = rShift >= 0.5 ? 1 : -1;
    const shiftPx = Math.round(
      direction * (2 + Math.abs(rShift * 2 - 1) * maxShift),
    );
    const tone: GlitchSliceSpec["tone"] =
      burst && rTone > 0.62
        ? "invert"
        : rTone > 0.45
          ? "alert"
          : "primary";
    const opacity = burst
      ? Number((0.42 + rHeight * 0.36).toFixed(2))
      : severity === "critical"
        ? Number((0.26 + rHeight * 0.28).toFixed(2))
        : Number((0.16 + rHeight * 0.16).toFixed(2));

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
