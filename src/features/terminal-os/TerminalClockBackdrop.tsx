import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { loadCrtPrefs, subscribeCrtPrefs } from "../../scene/crtPrefs.js";
import { prefersReducedMotion } from "../../shared/motion.js";
import {
  generateGlitchSlices,
  resolveClockSeverity,
  scrambleGlitchText,
  type GlitchSliceSpec,
  type TerminalClockInput,
} from "./terminalClockFx";

export interface TerminalScreenGlitchState {
  phase: "calm" | "pulse" | "panic" | "calming";
  intensity: number;
  shakeX: number;
  shakeY: number;
  skewDeg: number;
  calmingPct: number;
}

export interface TerminalInterruptPayload {
  key: string;
  noteId: string;
  title: string;
  consequence: string;
  value: number;
  segments: number;
}

export const CALM_SCREEN_FX: TerminalScreenGlitchState = Object.freeze({
  phase: "calm",
  intensity: 0,
  shakeX: 0,
  shakeY: 0,
  skewDeg: 0,
  calmingPct: 0,
});

interface TerminalClockBackdropProps {
  clock: TerminalClockInput | null;
  terminalMode: "green" | "amber" | "ice";
  activeModal: boolean;
  onScreenFxChange?: (fx: TerminalScreenGlitchState) => void;
  onInterruptChange?: (
    payload: TerminalInterruptPayload | null,
    resolveInterrupt: () => void,
  ) => void;
}

interface ActivePulse {
  seed: number;
  burst: boolean;
  intensity: number;
  slices: GlitchSliceSpec[];
}

type PanicPhase = "none" | "panicking" | "calming";

function pickRange(min: number, max: number): number {
  return Math.round(min + Math.random() * Math.max(0, max - min));
}

function computeShake(
  intensity: number,
  seed: number,
  panic = false,
): { shakeX: number; shakeY: number; skewDeg: number } {
  if (intensity <= 0.02) return { shakeX: 0, shakeY: 0, skewDeg: 0 };
  const s1 = Math.sin(seed * 12.9898) * 43758.5453;
  const s2 = Math.sin(seed * 78.233 + 1.7) * 24634.6345;
  const s3 = Math.sin(seed * 37.719 + 4.1) * 19513.3127;
  const r1 = (s1 - Math.floor(s1)) * 2 - 1;
  const r2 = (s2 - Math.floor(s2)) * 2 - 1;
  const r3 = (s3 - Math.floor(s3)) * 2 - 1;
  const maxX = panic ? 10 : 1.8 + intensity * 6.8;
  const maxY = panic ? 4.8 : 0.8 + intensity * 3.1;
  const maxSkew = panic ? 1.9 : 0.25 + intensity * 1.15;
  return {
    shakeX: Number((r1 * maxX * intensity).toFixed(2)),
    shakeY: Number((r2 * maxY * intensity).toFixed(2)),
    skewDeg: Number((r3 * maxSkew * intensity).toFixed(2)),
  };
}

const MODE_PALETTE: Record<
  "green" | "amber" | "ice",
  { ink: [number, number, number]; alert: [number, number, number] }
> = {
  green: { ink: [61, 255, 127], alert: [255, 92, 84] },
  amber: { ink: [255, 181, 59], alert: [255, 232, 184] },
  ice: { ink: [98, 216, 255], alert: [255, 98, 120] },
};

function TvStaticCanvas({
  active,
  intensity,
  panic,
  terminalMode,
}: {
  active: boolean;
  intensity: number;
  panic: boolean;
  terminalMode: "green" | "amber" | "ice";
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rollYRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = 240;
    const height = 135;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    if (!active || intensity <= 0.02) {
      ctx.clearRect(0, 0, width, height);
      return;
    }

    const palette = MODE_PALETTE[terminalMode] ?? MODE_PALETTE.green;
    const imageData = ctx.createImageData(width, height);
    const data = imageData.data;

    const drawFrame = () => {
      const grainChance = Math.min(0.68, 0.09 + intensity * (panic ? 0.56 : 0.36));
      const baseAlpha = Math.min(190, Math.round(34 + intensity * (panic ? 140 : 98)));

      for (let i = 0; i < data.length; i += 4) {
        const roll = Math.random();
        if (roll < grainChance) {
          const bright = Math.random();
          const isAlertSpeck = bright > 0.88 && intensity > 0.52;
          const isWhiteSpeck = bright > 0.7;
          const rgb = isAlertSpeck
            ? palette.alert
            : isWhiteSpeck
              ? [235, 245, 238]
              : palette.ink;
          const lum = 0.45 + bright * 0.55;
          data[i] = Math.round(rgb[0] * lum);
          data[i + 1] = Math.round(rgb[1] * lum);
          data[i + 2] = Math.round(rgb[2] * lum);
          data[i + 3] = Math.round(baseAlpha * (0.35 + bright * 0.65));
        } else {
          data[i + 3] = 0;
        }
      }
      ctx.putImageData(imageData, 0, 0);

      const streakCount = Math.max(
        2,
        Math.round((panic ? 11 : 5) * intensity + Math.random() * 4),
      );
      for (let s = 0; s < streakCount; s++) {
        const y = Math.floor(Math.random() * height);
        const h = panic
          ? 1 + Math.floor(Math.random() * 3)
          : 1 + (Math.random() > 0.68 ? 1 : 0);
        const x = Math.floor(Math.random() * width * 0.35);
        const w = Math.floor(width * (0.38 + Math.random() * 0.62));
        const useAlert = Math.random() > 0.5 && intensity > 0.42;
        const c = useAlert ? palette.alert : palette.ink;
        const a = Math.min(0.78, 0.16 + intensity * (panic ? 0.54 : 0.36));
        ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(2)})`;
        ctx.fillRect(x, y, w, h);
      }

      const speed = panic ? 7.8 : 2.8 + intensity * 4.6;
      rollYRef.current = (rollYRef.current + speed) % (height + 34);
      const barY = rollYRef.current - 17;
      const barH = panic ? 18 : Math.round(8 + intensity * 10);
      const grad = ctx.createLinearGradient(0, barY, 0, barY + barH);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(
        0.26,
        `rgba(${palette.ink[0]},${palette.ink[1]},${palette.ink[2]},${(0.16 + intensity * 0.26).toFixed(2)})`,
      );
      grad.addColorStop(
        0.52,
        `rgba(0,0,0,${(0.34 + intensity * 0.38).toFixed(2)})`,
      );
      grad.addColorStop(
        0.8,
        `rgba(${palette.alert[0]},${palette.alert[1]},${palette.alert[2]},${(0.14 + intensity * 0.28).toFixed(2)})`,
      );
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, barY, width, barH);
    };

    drawFrame();
    const intervalMs = panic ? 46 : Math.max(52, Math.round(90 - intensity * 35));
    const timer = window.setInterval(drawFrame, intervalMs);
    return () => {
      window.clearInterval(timer);
      ctx.clearRect(0, 0, width, height);
    };
  }, [active, intensity, panic, terminalMode]);

  return <canvas ref={canvasRef} className="term-tv-static-canvas" aria-hidden="true" />;
}

export function TerminalClockBackdrop({
  clock,
  terminalMode,
  activeModal,
  onScreenFxChange,
  onInterruptChange,
}: TerminalClockBackdropProps) {
  const crtPrefs = useSyncExternalStore(
    subscribeCrtPrefs,
    loadCrtPrefs,
    loadCrtPrefs,
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    prefersReducedMotion(),
  );
  const [pulse, setPulse] = useState<ActivePulse | null>(null);
  const [panicPhase, setPanicPhase] = useState<PanicPhase>("none");
  const [calmLevel, setCalmLevel] = useState(0);
  const [interruptAlert, setInterruptAlert] =
    useState<TerminalInterruptPayload | null>(null);

  const prevClockRef = useRef<{
    key: string;
    value: number;
    segments: number;
  } | null>(null);
  const pulseSeedRef = useRef(1);
  const impulseTimerRef = useRef<number | null>(null);
  const calmTimersRef = useRef<number[]>([]);
  const panicPhaseRef = useRef<PanicPhase>("none");
  panicPhaseRef.current = panicPhase;
  const onScreenFxChangeRef = useRef(onScreenFxChange);
  const onInterruptChangeRef = useRef(onInterruptChange);
  onScreenFxChangeRef.current = onScreenFxChange;
  onInterruptChangeRef.current = onInterruptChange;

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReducedMotion(media.matches);
    onChange();
    if (media.addEventListener) {
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, []);

  const fx = useMemo(() => resolveClockSeverity(clock), [clock]);
  const motionAllowed = Boolean(crtPrefs.glitch && !reducedMotion);
  const pulseEnabled = Boolean(
    clock &&
      fx.glitchActive &&
      motionAllowed &&
      !activeModal &&
      panicPhase === "none",
  );

  const displayTitle = useMemo(() => {
    if (!clock) return "";
    if (
      clock.noteTitle &&
      clock.noteTitle !== clock.name &&
      !clock.noteTitle.includes(clock.name)
    ) {
      return `${clock.name} · ${clock.noteTitle}`;
    }
    return clock.noteTitle || clock.name || "事件钟";
  }, [clock]);

  const clearCalmTimers = () => {
    for (const id of calmTimersRef.current) {
      window.clearTimeout(id);
    }
    calmTimersRef.current = [];
  };

  const beginCalmingSequence = () => {
    clearCalmTimers();
    if (!motionAllowed || !fx.glitchEnabled) {
      setPanicPhase("none");
      setCalmLevel(0);
      setPulse(null);
      return;
    }
    setPanicPhase("calming");
    const steps = [
      { delay: 0, level: 0.9 },
      { delay: 340, level: 0.74 },
      { delay: 720, level: 0.58 },
      { delay: 1120, level: 0.42 },
      { delay: 1560, level: 0.28 },
      { delay: 2020, level: 0.15 },
      { delay: 2460, level: 0.06 },
      { delay: 2860, level: 0 },
    ];
    for (const step of steps) {
      const timer = window.setTimeout(() => {
        if (step.level <= 0) {
          setPanicPhase("none");
          setCalmLevel(0);
          setPulse(null);
        } else {
          const seed = ++pulseSeedRef.current;
          setCalmLevel(step.level);
          setPulse({
            seed,
            burst: step.level >= 0.55,
            intensity: step.level,
            slices: generateGlitchSlices(
              step.level >= 0.55 ? "critical" : "drift",
              seed,
              step.level >= 0.7,
              step.level,
            ),
          });
        }
      }, step.delay);
      calmTimersRef.current.push(timer);
    }
  };

  useEffect(() => {
    onInterruptChangeRef.current?.(interruptAlert, () => {
      setInterruptAlert(null);
      if (panicPhaseRef.current === "panicking") {
        beginCalmingSequence();
      }
    });
  }, [interruptAlert, motionAllowed, fx.glitchEnabled]);

  useEffect(() => {
    if (!clock) {
      prevClockRef.current = null;
      setInterruptAlert(null);
      setPanicPhase("none");
      setCalmLevel(0);
      setPulse(null);
      clearCalmTimers();
      return;
    }
    const prev = prevClockRef.current;
    const nextSnapshot = {
      key: clock.key,
      value: fx.value,
      segments: fx.segments,
    };
    prevClockRef.current = nextSnapshot;

    if (!prev || prev.key !== clock.key) {
      return;
    }

    const crossedToTriggered = Boolean(
      prev.value < prev.segments && fx.value >= fx.segments,
    );
    const advancedNonFull = Boolean(
      fx.value > prev.value && fx.value < fx.segments,
    );

    if (crossedToTriggered) {
      clearCalmTimers();
      if (impulseTimerRef.current) {
        window.clearTimeout(impulseTimerRef.current);
        impulseTimerRef.current = null;
      }
      setInterruptAlert({
        key: `${clock.key}:${fx.value}:${Date.now()}`,
        noteId: clock.noteId,
        title: displayTitle,
        consequence: clock.consequence,
        value: fx.value,
        segments: fx.segments,
      });
      if (fx.glitchEnabled && motionAllowed) {
        setPanicPhase("panicking");
        setCalmLevel(1);
        const seed = ++pulseSeedRef.current;
        setPulse({
          seed,
          burst: true,
          intensity: 1,
          slices: generateGlitchSlices("triggered", seed, true, 1),
        });
      }
    } else if (advancedNonFull && fx.glitchActive && motionAllowed) {
      const seed = ++pulseSeedRef.current;
      const kickIntensity = Math.min(1, fx.intensity + 0.14);
      setPulse({
        seed,
        burst: fx.severity === "critical",
        intensity: kickIntensity,
        slices: generateGlitchSlices(
          fx.severity,
          seed,
          fx.severity === "critical",
          kickIntensity,
        ),
      });
      if (impulseTimerRef.current) window.clearTimeout(impulseTimerRef.current);
      impulseTimerRef.current = window.setTimeout(() => {
        impulseTimerRef.current = null;
        if (panicPhaseRef.current === "none") {
          setPulse(null);
        }
      }, fx.stepImpulseMs || 280);
    } else if (fx.value < fx.segments) {
      setInterruptAlert((cur) =>
        cur && cur.noteId === clock.noteId ? null : cur,
      );
      if (panicPhaseRef.current === "panicking") {
        beginCalmingSequence();
      }
    }
  }, [
    clock,
    fx.value,
    fx.segments,
    fx.severity,
    fx.intensity,
    fx.stepImpulseMs,
    fx.glitchEnabled,
    fx.glitchActive,
    motionAllowed,
    displayTitle,
  ]);

  useEffect(() => {
    if (panicPhase !== "panicking" || !motionAllowed || !fx.glitchEnabled) {
      return;
    }
    const timer = window.setInterval(() => {
      const seed = ++pulseSeedRef.current;
      setPulse({
        seed,
        burst: true,
        intensity: 1,
        slices: generateGlitchSlices("triggered", seed, true, 1),
      });
    }, 175);
    return () => window.clearInterval(timer);
  }, [panicPhase, motionAllowed, fx.glitchEnabled]);

  useEffect(() => {
    return () => {
      if (impulseTimerRef.current) window.clearTimeout(impulseTimerRef.current);
      clearCalmTimers();
      onScreenFxChangeRef.current?.(CALM_SCREEN_FX);
    };
  }, []);

  useEffect(() => {
    if (!pulseEnabled || !fx.pulseIntervalRangeMs || !fx.pulseDurationRangeMs) {
      if (!impulseTimerRef.current && panicPhase === "none") setPulse(null);
      return;
    }
    let waitTimer: number | null = null;
    let endTimer: number | null = null;
    let cancelled = false;

    const [minWait, maxWait] = fx.pulseIntervalRangeMs;
    const [minDur, maxDur] = fx.pulseDurationRangeMs;

    const scheduleNext = (initial = false) => {
      if (cancelled) return;
      const delay = initial
        ? pickRange(Math.round(minWait * 0.3), Math.round(maxWait * 0.5))
        : pickRange(minWait, maxWait);
      waitTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (!impulseTimerRef.current) {
          const seed = ++pulseSeedRef.current;
          const isHeavy = fx.severity === "critical" && Math.random() > 0.55;
          setPulse({
            seed,
            burst: isHeavy,
            intensity: fx.intensity,
            slices: generateGlitchSlices(fx.severity, seed, isHeavy, fx.intensity),
          });
          const duration = pickRange(minDur, maxDur);
          endTimer = window.setTimeout(() => {
            if (!cancelled && !impulseTimerRef.current) {
              setPulse(null);
            }
            scheduleNext(false);
          }, duration);
        } else {
          scheduleNext(false);
        }
      }, delay);
    };

    scheduleNext(true);
    return () => {
      cancelled = true;
      if (waitTimer) window.clearTimeout(waitTimer);
      if (endTimer) window.clearTimeout(endTimer);
    };
  }, [
    pulseEnabled,
    panicPhase,
    fx.severity,
    fx.intensity,
    fx.pulseIntervalRangeMs,
    fx.pulseDurationRangeMs,
  ]);

  const activeIntensity =
    panicPhase === "panicking"
      ? 1
      : panicPhase === "calming"
        ? calmLevel
        : pulse
          ? pulse.intensity
          : 0;

  useEffect(() => {
    if (
      !clock ||
      !fx.glitchActive ||
      !motionAllowed ||
      (activeModal && panicPhase === "none")
    ) {
      onScreenFxChangeRef.current?.(CALM_SCREEN_FX);
      return;
    }
    if (panicPhase === "panicking") {
      const shake = computeShake(1, pulse?.seed ?? 1, true);
      onScreenFxChangeRef.current?.({
        phase: "panic",
        intensity: 1,
        ...shake,
        calmingPct: 0,
      });
      return;
    }
    if (panicPhase === "calming") {
      const shake = computeShake(calmLevel, pulse?.seed ?? 1, calmLevel > 0.5);
      onScreenFxChangeRef.current?.({
        phase: "calming",
        intensity: calmLevel,
        ...shake,
        calmingPct: Math.round((1 - calmLevel) * 100),
      });
      return;
    }
    if (pulse) {
      const shake = computeShake(pulse.intensity, pulse.seed, pulse.burst);
      onScreenFxChangeRef.current?.({
        phase: "pulse",
        intensity: pulse.intensity,
        ...shake,
        calmingPct: 0,
      });
      return;
    }
    onScreenFxChangeRef.current?.(CALM_SCREEN_FX);
  }, [
    clock,
    fx.glitchActive,
    motionAllowed,
    activeModal,
    panicPhase,
    calmLevel,
    pulse,
  ]);

  const renderedTitle = useMemo(() => {
    if (!displayTitle) return "";
    if (!pulse || !fx.glitchActive) return displayTitle;
    const intensity =
      panicPhase === "panicking"
        ? 0.48
        : pulse.burst
          ? 0.38
          : Number((0.1 + pulse.intensity * 0.26).toFixed(2));
    return scrambleGlitchText(displayTitle, pulse.seed, intensity);
  }, [displayTitle, pulse, fx.glitchActive, panicPhase]);

  if (!clock) return null;

  const valStr = String(fx.value).padStart(2, "0");
  const segStr = String(fx.segments).padStart(2, "0");
  const pulseClass =
    panicPhase === "panicking"
      ? "is-burst is-panicking"
      : panicPhase === "calming"
        ? "is-pulsing is-calming"
        : pulse
          ? pulse.burst
            ? "is-burst"
            : "is-pulsing"
          : "";

  const ambientNoiseIntensity =
    panicPhase === "panicking"
      ? 1
      : panicPhase === "calming"
        ? calmLevel
        : pulse
          ? pulse.intensity
          : fx.severity === "critical" &&
              fx.glitchActive &&
              motionAllowed &&
              !activeModal
            ? 0.24
            : fx.severity === "drift" &&
                fx.glitchActive &&
                motionAllowed &&
                !activeModal
              ? 0.09
              : 0;

  return (
    <>
      <div
        className={`term-clock-backdrop severity-${fx.severity} ${fx.glitchEnabled ? "fx-on" : "fx-calm"} ${pulseClass}`}
        style={
          {
            "--fx-intensity": activeIntensity || fx.intensity,
          } as CSSProperties
        }
        aria-hidden="true"
      >
        <div className="term-clock-backdrop-frame">
          <span className="term-clock-crosshair tl">+</span>
          <span className="term-clock-crosshair tr">+</span>
          <span className="term-clock-crosshair bl">+</span>
          <span className="term-clock-crosshair br">+</span>

          <div className="term-clock-title-wrap">
            <div className="term-clock-title" data-text={renderedTitle}>
              {renderedTitle}
            </div>
          </div>

          <div
            className={`term-clock-track ${fx.segments > 12 ? "dense" : ""}`}
            style={
              {
                "--seg-count": fx.segments,
              } as CSSProperties
            }
          >
            {Array.from({ length: fx.segments }, (_, idx) => {
              const filled = idx < fx.value;
              return (
                <span
                  key={idx}
                  className={`term-clock-seg ${filled ? "filled" : ""}`}
                >
                  {fx.segments <= 12 && (
                    <em>{String(idx + 1).padStart(2, "0")}</em>
                  )}
                </span>
              );
            })}
          </div>

          <div className="term-clock-footer">
            <span className="term-clock-consequence">
              {clock.consequence ? `CONSEQUENCE // ${clock.consequence}` : ""}
            </span>
            <span className="term-clock-fraction">
              {valStr} / {segStr}
            </span>
          </div>

          {fx.severity === "triggered" && (
            <div className="term-clock-stamp">
              <span>TRIGGERED</span>
              <strong>已 触 发</strong>
            </div>
          )}
        </div>
      </div>

      {fx.glitchActive && (
        <div
          className={`term-glitch-overlay severity-${fx.severity} ${pulseClass} ${activeModal && panicPhase === "none" ? "muted-by-modal" : ""}`}
          style={
            {
              "--fx-intensity": activeIntensity || fx.intensity,
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <TvStaticCanvas
            active={Boolean(motionAllowed && ambientNoiseIntensity > 0.02)}
            intensity={ambientNoiseIntensity}
            panic={panicPhase === "panicking"}
            terminalMode={terminalMode}
          />
          <div className="term-glitch-vignette" />
          <div className="term-glitch-scan-sweep" />
          <div className="term-glitch-vhold-bar" />
          {pulse && (
            <>
              <div className="term-glitch-noise" />
              {pulse.slices.map((slice) => (
                <div
                  key={slice.id}
                  className={`term-glitch-slice tone-${slice.tone}`}
                  style={
                    {
                      top: `${slice.topPct}%`,
                      height: `${slice.heightPct}%`,
                      opacity: slice.opacity,
                      "--slice-shift": `${slice.shiftPx}px`,
                    } as CSSProperties
                  }
                />
              ))}
            </>
          )}
          {panicPhase === "calming" && (
            <div className="term-glitch-resync-banner">
              RE-SYNCING V-HOLD // 终端信号正在恢复同步 (
              {Math.round((1 - calmLevel) * 100)}%)
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function TerminalClockInterruptModal({
  alert,
  onDismiss,
  onOpenNote,
}: {
  alert: TerminalInterruptPayload | null;
  onDismiss: () => void;
  onOpenNote?: (noteId: string) => void;
}) {
  if (!alert) return null;
  return (
    <div
      className="term-clock-interrupt"
      role="alertdialog"
      aria-live="assertive"
      aria-label="事件钟已触发"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="term-clock-interrupt-bar">
        <span>
          !! SYSTEM INTERRUPT // CLOCKD OVERFLOW ({alert.value}/{alert.segments})
        </span>
        <button type="button" aria-label="关闭告警" onClick={onDismiss}>
          [X]
        </button>
      </div>
      <div className="term-clock-interrupt-body">
        <strong>{alert.title}</strong>
        <p>
          {alert.consequence
            ? `触发后果：${alert.consequence}`
            : "该事件钟已推进至满格，危机节点现已触发。"}
        </p>
        <div className="term-clock-interrupt-hint">
          SIGNAL LOST // 请确认事件或查阅关联档案以重新同步终端信号
        </div>
        <div className="term-clock-interrupt-actions">
          {onOpenNote && (
            <button
              type="button"
              onClick={() => {
                const noteId = alert.noteId;
                onDismiss();
                onOpenNote(noteId);
              }}
            >
              [ 打开关联档案 ]
            </button>
          )}
          <button type="button" className="primary" onClick={onDismiss}>
            [ 确认并恢复终端 ]
          </button>
        </div>
      </div>
    </div>
  );
}
