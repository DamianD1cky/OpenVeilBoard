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
  computeBeamFilterParams,
  generateGhostErrorWindows,
  generateGlitchSlices,
  generateOscilloscopePath,
  generateVramCorruptions,
  resolveClockSeverity,
  scrambleGlitchText,
  type BeamFilterParams,
  type GlitchSliceSpec,
  type TerminalClockInput,
  type VramCorruptionSpec,
} from "./terminalClockFx";
import { renderAsciiBar } from "./dosCommands";

export interface TerminalScreenGlitchState {
  phase: "calm" | "pulse" | "panic" | "calming";
  intensity: number;
  shakeX: number;
  shakeY: number;
  skewDeg: number;
  calmingPct: number;
  beam: BeamFilterParams;
  collapseFlash: boolean;
}

export interface TerminalInterruptPayload {
  key: string;
  noteId: string;
  title: string;
  consequence: string;
  value: number;
  segments: number;
}

const IDLE_BEAM: BeamFilterParams = Object.freeze({
  active: false,
  seed: 1,
  freqX: 0.002,
  freqY: 0.12,
  displacementScale: 0,
  chromaticPx: 0,
});

export const CALM_SCREEN_FX: TerminalScreenGlitchState = Object.freeze({
  phase: "calm",
  intensity: 0,
  shakeX: 0,
  shakeY: 0,
  skewDeg: 0,
  calmingPct: 0,
  beam: IDLE_BEAM,
  collapseFlash: false,
});

interface TerminalClockBackdropProps {
  clock: TerminalClockInput | null;
  activeModal: boolean;
  suppressed?: boolean;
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
  vram: VramCorruptionSpec[];
  collapseFlash: boolean;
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
  const maxX = panic ? 8.5 : 1.5 + intensity * 5.6;
  const maxY = panic ? 3.8 : 0.6 + intensity * 2.4;
  const maxSkew = panic ? 1.55 : 0.2 + intensity * 0.95;
  return {
    shakeX: Number((r1 * maxX * intensity).toFixed(2)),
    shakeY: Number((r2 * maxY * intensity).toFixed(2)),
    skewDeg: Number((r3 * maxSkew * intensity).toFixed(2)),
  };
}

export function TerminalClockBackdrop({
  clock,
  activeModal,
  suppressed = false,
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
  const [scopeTick, setScopeTick] = useState(1);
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
      !suppressed &&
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
      { delay: 0, level: 0.92 },
      { delay: 380, level: 0.76 },
      { delay: 780, level: 0.6 },
      { delay: 1200, level: 0.45 },
      { delay: 1640, level: 0.3 },
      { delay: 2100, level: 0.17 },
      { delay: 2560, level: 0.07 },
      { delay: 3000, level: 0 },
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
          const sev = step.level >= 0.55 ? "critical" : "drift";
          const isBurst = step.level >= 0.72;
          setPulse({
            seed,
            burst: isBurst,
            intensity: step.level,
            slices: generateGlitchSlices(sev, seed, isBurst, step.level),
            vram: generateVramCorruptions(sev, seed, isBurst, step.level),
            collapseFlash: false,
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
          vram: generateVramCorruptions("triggered", seed, true, 1),
          collapseFlash: true,
        });
      }
    } else if (advancedNonFull && fx.glitchActive && motionAllowed) {
      const seed = ++pulseSeedRef.current;
      const kickIntensity = Math.min(1, fx.intensity + 0.14);
      const isCrit = fx.severity === "critical";
      setPulse({
        seed,
        burst: isCrit,
        intensity: kickIntensity,
        slices: generateGlitchSlices(fx.severity, seed, isCrit, kickIntensity),
        vram: generateVramCorruptions(fx.severity, seed, isCrit, kickIntensity),
        collapseFlash: isCrit,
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
        vram: generateVramCorruptions("triggered", seed, true, 1),
        collapseFlash: seed % 5 === 0,
      });
    }, 190);
    return () => window.clearInterval(timer);
  }, [panicPhase, motionAllowed, fx.glitchEnabled]);

  // Lightweight oscilloscope waveform ticker (only active from drift tier onward)
  const showOscilloscope = Boolean(
    clock &&
      fx.glitchActive &&
      motionAllowed &&
      !suppressed &&
      (panicPhase !== "none" ||
        fx.severity === "drift" ||
        fx.severity === "critical" ||
        fx.severity === "triggered"),
  );
  useEffect(() => {
    if (!showOscilloscope || (activeModal && panicPhase === "none")) return;
    const intervalMs =
      panicPhase === "panicking"
        ? 95
        : fx.severity === "critical"
          ? 140
          : 220;
    const timer = window.setInterval(() => {
      setScopeTick((t) => (t + 1) % 9999);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [showOscilloscope, activeModal, panicPhase, fx.severity]);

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
            vram: generateVramCorruptions(fx.severity, seed, isHeavy, fx.intensity),
            collapseFlash: isHeavy && Math.random() > 0.5,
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
      const seed = pulse?.seed ?? 1;
      const shake = computeShake(1, seed, true);
      onScreenFxChangeRef.current?.({
        phase: "panic",
        intensity: 1,
        ...shake,
        calmingPct: 0,
        beam: computeBeamFilterParams(1, true, seed),
        collapseFlash: Boolean(pulse?.collapseFlash),
      });
      return;
    }
    if (panicPhase === "calming") {
      const seed = pulse?.seed ?? 1;
      const shake = computeShake(calmLevel, seed, calmLevel > 0.55);
      onScreenFxChangeRef.current?.({
        phase: "calming",
        intensity: calmLevel,
        ...shake,
        calmingPct: Math.round((1 - calmLevel) * 100),
        beam: computeBeamFilterParams(calmLevel, calmLevel > 0.65, seed),
        collapseFlash: false,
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
        beam: computeBeamFilterParams(pulse.intensity, pulse.burst, pulse.seed),
        collapseFlash: pulse.collapseFlash,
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

  const calmingPct = panicPhase === "calming" ? Math.round((1 - calmLevel) * 100) : 0;
  const ghostCount =
    panicPhase === "panicking"
      ? 6
      : panicPhase === "calming"
        ? Math.max(0, Math.ceil(calmLevel * 6))
        : 0;
  const ghostWindows = useMemo(
    () => generateGhostErrorWindows(pulse?.seed ?? 1, ghostCount),
    [pulse?.seed, ghostCount],
  );
  const visibleVram = useMemo(() => {
    if (!pulse?.vram?.length) return [];
    if (panicPhase !== "calming") return pulse.vram;
    return pulse.vram.filter((entry) => entry.topPct >= calmingPct - 4);
  }, [pulse?.vram, panicPhase, calmingPct]);
  const scopePoints = useMemo(() => {
    if (!showOscilloscope) return "";
    const scopeInt =
      panicPhase === "panicking"
        ? 1
        : panicPhase === "calming"
          ? calmLevel
          : pulse
            ? pulse.intensity
            : fx.intensity * 0.55;
    return generateOscilloscopePath(
      scopeInt,
      scopeTick + (pulse?.seed ?? 0),
      panicPhase === "panicking" || Boolean(pulse?.burst),
    );
  }, [
    showOscilloscope,
    panicPhase,
    calmLevel,
    pulse,
    fx.intensity,
    scopeTick,
  ]);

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

      {fx.glitchActive && !suppressed && (
        <div
          className={`term-glitch-overlay severity-${fx.severity} ${pulseClass} ${activeModal && panicPhase === "none" ? "muted-by-modal" : ""}`}
          style={
            {
              "--fx-intensity": activeIntensity || fx.intensity,
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <div className="term-glitch-vignette" />
          <div className="term-glitch-scan-sweep" />
          {pulse?.collapseFlash && <div className="term-beam-collapse-line" />}
          {pulse && (
            <>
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
              {visibleVram.map((entry) => (
                <div
                  key={entry.id}
                  className={`term-vram-corrupt mode-${entry.mode}`}
                  style={{
                    top: `${entry.topPct}%`,
                    left: `${entry.leftPct}%`,
                    width: `${entry.widthPct}%`,
                    opacity: entry.opacity,
                  }}
                >
                  {entry.text}
                </div>
              ))}
            </>
          )}
          {ghostWindows.map((win) => (
            <div
              key={win.id}
              className={`term-ghost-err-win ${panicPhase === "calming" ? "killing" : ""}`}
              style={{
                transform: `translate(calc(-50% + ${win.offsetX}px), calc(-50% + ${win.offsetY}px))`,
              }}
            >
              <div className="term-ghost-err-bar">
                <span>{win.code} // {win.title}</span>
                <span>{panicPhase === "calming" ? "[KILL -9]" : "[!!]"}</span>
              </div>
              <div className="term-ghost-err-body">{win.detail}</div>
            </div>
          ))}
          {showOscilloscope && scopePoints && (
            <div className="term-oscilloscope">
              <div className="term-oscilloscope-meta">
                <span>SIG_WAVE</span>
                <span>
                  {panicPhase === "panicking"
                    ? "SYNC_LOST"
                    : panicPhase === "calming"
                      ? "RE_LOCK"
                      : `${Math.round((activeIntensity || fx.intensity) * 100)}%`}
                </span>
              </div>
              <svg viewBox="0 0 220 40" preserveAspectRatio="none">
                <line x1="0" y1="20" x2="220" y2="20" className="term-oscilloscope-axis" />
                <polyline points={scopePoints} className="term-oscilloscope-line" />
              </svg>
            </div>
          )}
          {panicPhase === "calming" && (
            <>
              <div
                className="term-vram-rebuild-sweep"
                style={{ top: `${calmingPct}%` }}
              />
              <div className="term-glitch-resync-banner">
                REBUILDING VRAM FRAMEBUFFER //{" "}
                {renderAsciiBar(Math.round(calmingPct / 10), 10)} {calmingPct}% ·
                CLEARING FAULTS
              </div>
            </>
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
