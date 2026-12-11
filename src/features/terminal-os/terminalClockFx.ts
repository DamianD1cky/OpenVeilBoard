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

export interface VramCorruptionSpec {
  id: number;
  topPct: number;
  leftPct: number;
  widthPct: number;
  mode: "invert" | "hex" | "block";
  text: string;
  opacity: number;
}

export interface GhostErrorWindowSpec {
  id: number;
  offsetX: number;
  offsetY: number;
  code: string;
  title: string;
  detail: string;
}

export interface BeamFilterParams {
  active: boolean;
  seed: number;
  freqX: number;
  freqY: number;
  displacementScale: number;
  chromaticPx: number;
}

const GLITCH_GLYPHS = "█▓▒░#@$%&/\\=?*+01X<>";

const VRAM_SIGNATURES = [
  "SEGFAULT // IRQ_0E",
  "MEM_PARITY_ERR",
  "DMA_BUS_LOCK",
  "VRAM_PAGE_CORRUPT",
  "CLOCKD_OVERFLOW",
  "SYNC_VECTOR_LOST",
  "STACK_SMASH_0xFF",
  "TTY0_FRAME_DROP",
];

const GHOST_ERR_TEMPLATES: Array<{
  code: string;
  title: string;
  detail: string;
}> = [
  {
    code: "ERR_0x0E",
    title: "KERNEL_TRAP // VRAM_DESYNC",
    detail: "0x7FF0:4A1C ▓▒░ FRAMEBUFFER WRITE FAULT",
  },
  {
    code: "ERR_0x1B",
    title: "CLOCKD // THRESHOLD_BREACH",
    detail: "WATCHDOG TIMEOUT · H-SYNC LOST (48.2kHz)",
  },
  {
    code: "ERR_0x3F",
    title: "BUS_PANIC // DMA_OVERRUN",
    detail: "READ PTR 0xDEAD >> CORRUPTED SECTOR [██░░]",
  },
  {
    code: "ERR_0x7A",
    title: "TTY_DAEMON // SIGNAL_INTRUSION",
    detail: "UNEXPECTED INTERRUPT VECTOR AT 0x00F4",
  },
  {
    code: "ERR_0x9C",
    title: "DISPLAY_DRV // BEAM_COLLAPSE",
    detail: "DEFLECTION COIL OVERLOAD · RETRY FAILED",
  },
  {
    code: "ERR_0xFF",
    title: "VEIL-OS // CRITICAL_HALT",
    detail: "AWAITING OPERATOR OVERRIDE TO RE-SYNC",
  },
];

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

export function generateVramCorruptions(
  severity: TerminalClockSeverity,
  seed: number,
  burst = false,
  intensity = 0.5,
): VramCorruptionSpec[] {
  if (severity === "idle" || severity === "nominal") return [];
  const clamped = Math.max(0.2, Math.min(1, intensity));
  const count = burst
    ? 7
    : severity === "critical"
      ? 5
      : severity === "drift"
        ? Math.max(2, Math.round(2 + clamped * 2))
        : severity === "triggered"
          ? 3
          : 2;

  const modes: VramCorruptionSpec["mode"][] = ["hex", "block", "invert"];
  const items: VramCorruptionSpec[] = [];
  let state = (seed * 2246822519 + 3266489917) >>> 0;

  for (let idx = 0; idx < count; idx++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const rTop = nextPseudoRandom(state);
    state = (state * 1664525 + 1013904223) >>> 0;
    const rLeft = nextPseudoRandom(state);
    state = (state * 1664525 + 1013904223) >>> 0;
    const rWidth = nextPseudoRandom(state);
    state = (state * 1664525 + 1013904223) >>> 0;
    const rMode = nextPseudoRandom(state);
    state = (state * 1664525 + 1013904223) >>> 0;
    const rAddr = state >>> 16;
    const addrHex = `0x${rAddr.toString(16).toUpperCase().padStart(4, "0")}`;
    const sig = VRAM_SIGNATURES[(state >>> 4) % VRAM_SIGNATURES.length];

    const mode = burst
      ? modes[(idx + (state & 3)) % modes.length]
      : rMode > 0.72 && clamped > 0.52
        ? "invert"
        : rMode > 0.36
          ? "block"
          : "hex";

    const rawBlock =
      mode === "block"
        ? `${addrHex} ▓▒░╠═╬╣░▒▓ ${sig} ▓▓░`
        : mode === "invert"
          ? `!! ${addrHex} :: ${sig} :: 0x${((rAddr ^ 0x5a5a) & 0xffff).toString(16).toUpperCase().padStart(4, "0")}`
          : `VRAM[${addrHex}] ${((rAddr * 17) & 0xff).toString(16).toUpperCase().padStart(2, "0")} ${((rAddr * 31) & 0xff).toString(16).toUpperCase().padStart(2, "0")} FF 00 :: ${sig}`;

    const widthPct = Math.round(24 + rWidth * (burst ? 52 : 34 + clamped * 16));
    const leftPct = Math.round(rLeft * Math.max(4, 96 - widthPct));
    const topPct = Math.round(5 + rTop * 86);
    const opacity = Number(
      Math.min(
        0.96,
        (burst ? 0.66 : 0.36 + clamped * 0.42) + rMode * 0.14,
      ).toFixed(2),
    );

    items.push({
      id: idx,
      topPct,
      leftPct,
      widthPct,
      mode,
      text: scrambleGlitchText(rawBlock, seed + idx * 13, burst ? 0.18 : 0.08),
      opacity,
    });
  }

  return items;
}

export function generateGhostErrorWindows(
  seed: number,
  visibleCount: number,
): GhostErrorWindowSpec[] {
  const count = Math.max(0, Math.min(GHOST_ERR_TEMPLATES.length, visibleCount));
  if (count === 0) return [];
  const list: GhostErrorWindowSpec[] = [];
  const offsets = [
    { x: -168, y: -112 },
    { x: 162, y: -96 },
    { x: -132, y: 102 },
    { x: 146, y: 94 },
    { x: -64, y: -58 },
    { x: 74, y: 54 },
  ];
  for (let idx = 0; idx < count; idx++) {
    const tpl = GHOST_ERR_TEMPLATES[(idx + seed) % GHOST_ERR_TEMPLATES.length];
    const jitterX = (((seed * 19 + idx * 37) % 15) - 7) * 2;
    const jitterY = (((seed * 29 + idx * 17) % 13) - 6) * 2;
    list.push({
      id: idx,
      offsetX: offsets[idx].x + jitterX,
      offsetY: offsets[idx].y + jitterY,
      code: tpl.code,
      title: tpl.title,
      detail: tpl.detail,
    });
  }
  return list;
}

export function generateOscilloscopePath(
  intensity: number,
  seed: number,
  panic = false,
  samples = 44,
): string {
  const clamped = Math.max(0, Math.min(1, intensity));
  const points: string[] = [];
  let state = (seed * 1103515245 + 12345) >>> 0;
  for (let i = 0; i < samples; i++) {
    const x = Number(((i / Math.max(1, samples - 1)) * 220).toFixed(1));
    state = (state * 1664525 + 1013904223) >>> 0;
    const rand = nextPseudoRandom(state) * 2 - 1;
    const wave = Math.sin(i * 0.55 + seed * 0.9) * (3 + clamped * 5);
    const spikeChance = panic ? 0.34 : 0.1 + clamped * 0.18;
    const isSpike = Math.abs(rand) > 1 - spikeChance;
    const spikeAmp = isSpike
      ? rand * (panic ? 20 : 6 + clamped * 13)
      : rand * (1.2 + clamped * 4.5);
    const y = Math.max(2, Math.min(38, 20 + wave + spikeAmp));
    points.push(`${x},${y.toFixed(1)}`);
  }
  return points.join(" ");
}

export function computeBeamFilterParams(
  intensity: number,
  panic: boolean,
  seed: number,
): BeamFilterParams {
  const clamped = Math.max(0, Math.min(1, intensity));
  if (clamped <= 0.02) {
    return {
      active: false,
      seed: 1,
      freqX: 0.002,
      freqY: 0.12,
      displacementScale: 0,
      chromaticPx: 0,
    };
  }
  const freqY = Number(
    (0.08 + clamped * 0.18 + ((seed % 5) * 0.018)).toFixed(3),
  );
  const displacementScale = panic
    ? Math.round(28 + (seed % 4) * 5)
    : Math.round(6 + clamped * 24);
  const chromaticPx = panic
    ? Number((3.4 + (seed % 3) * 0.8).toFixed(1))
    : Number((0.9 + clamped * 2.6).toFixed(1));
  return {
    active: true,
    seed: (Math.abs(seed) % 97) + 1,
    freqX: 0.002,
    freqY,
    displacementScale,
    chromaticPx,
  };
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
