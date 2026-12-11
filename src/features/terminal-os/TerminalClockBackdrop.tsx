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

interface TerminalClockBackdropProps {
  clock: TerminalClockInput | null;
  activeModal: boolean;
  onOpenNote?: (noteId: string) => void;
}

interface ActivePulse {
  seed: number;
  burst: boolean;
  slices: GlitchSliceSpec[];
}

function pickRange(min: number, max: number): number {
  return Math.round(min + Math.random() * Math.max(0, max - min));
}

export function TerminalClockBackdrop({
  clock,
  activeModal,
  onOpenNote,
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
  const [interruptAlert, setInterruptAlert] = useState<{
    key: string;
    noteId: string;
    title: string;
    consequence: string;
    value: number;
    segments: number;
  } | null>(null);

  const prevClockRef = useRef<{
    key: string;
    value: number;
    segments: number;
  } | null>(null);
  const pulseSeedRef = useRef(1);
  const burstTimerRef = useRef<number | null>(null);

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
    clock && fx.glitchActive && motionAllowed && !activeModal,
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

  useEffect(() => {
    if (!clock) {
      prevClockRef.current = null;
      setInterruptAlert(null);
      return;
    }
    const prev = prevClockRef.current;
    const nextSnapshot = {
      key: clock.key,
      value: fx.value,
      segments: fx.segments,
    };
    prevClockRef.current = nextSnapshot;

    const crossedToTriggered = Boolean(
      prev &&
        prev.key === clock.key &&
        prev.value < prev.segments &&
        fx.value >= fx.segments,
    );

    if (crossedToTriggered) {
      setInterruptAlert({
        key: `${clock.key}:${fx.value}:${Date.now()}`,
        noteId: clock.noteId,
        title: displayTitle,
        consequence: clock.consequence,
        value: fx.value,
        segments: fx.segments,
      });
      if (fx.glitchEnabled && motionAllowed) {
        const seed = ++pulseSeedRef.current;
        setPulse({
          seed,
          burst: true,
          slices: generateGlitchSlices("triggered", seed, true),
        });
        if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = window.setTimeout(() => {
          setPulse(null);
          burstTimerRef.current = null;
        }, 840);
      }
    } else if (fx.value < fx.segments) {
      setInterruptAlert((cur) =>
        cur && cur.noteId === clock.noteId ? null : cur,
      );
    }
  }, [clock, fx.value, fx.segments, fx.glitchEnabled, motionAllowed, displayTitle]);

  useEffect(() => {
    return () => {
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!pulseEnabled || !fx.pulseIntervalRangeMs || !fx.pulseDurationRangeMs) {
      if (!burstTimerRef.current) setPulse(null);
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
        ? pickRange(Math.round(minWait * 0.45), Math.round(maxWait * 0.65))
        : pickRange(minWait, maxWait);
      waitTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (!burstTimerRef.current) {
          const seed = ++pulseSeedRef.current;
          setPulse({
            seed,
            burst: false,
            slices: generateGlitchSlices(fx.severity, seed, false),
          });
          const duration = pickRange(minDur, maxDur);
          endTimer = window.setTimeout(() => {
            if (!cancelled && !burstTimerRef.current) {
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
  }, [pulseEnabled, fx.severity, fx.pulseIntervalRangeMs, fx.pulseDurationRangeMs]);

  const renderedTitle = useMemo(() => {
    if (!displayTitle) return "";
    if (!pulse || !fx.glitchActive) return displayTitle;
    const intensity = pulse.burst
      ? 0.42
      : fx.severity === "critical"
        ? 0.28
        : fx.severity === "triggered"
          ? 0.2
          : 0.12;
    return scrambleGlitchText(displayTitle, pulse.seed, intensity);
  }, [displayTitle, pulse, fx.glitchActive, fx.severity]);

  if (!clock) return null;

  const valStr = String(fx.value).padStart(2, "0");
  const segStr = String(fx.segments).padStart(2, "0");
  const pulseClass = pulse
    ? pulse.burst
      ? "is-burst"
      : "is-pulsing"
    : "";

  return (
    <>
      <div
        className={`term-clock-backdrop severity-${fx.severity} ${fx.glitchEnabled ? "fx-on" : "fx-calm"} ${pulseClass}`}
        aria-hidden="true"
      >
        <div className="term-clock-backdrop-frame">
          <span className="term-clock-crosshair tl">+</span>
          <span className="term-clock-crosshair tr">+</span>
          <span className="term-clock-crosshair bl">+</span>
          <span className="term-clock-crosshair br">+</span>

          <div className="term-clock-eyebrow">
            <span>
              CLOCKD // {valStr} OF {segStr}
            </span>
            <span className="term-clock-eyebrow-status">
              {fx.statusCode} · {fx.statusLabel}
            </span>
          </div>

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
          className={`term-glitch-overlay severity-${fx.severity} ${pulseClass} ${activeModal ? "muted-by-modal" : ""}`}
          aria-hidden="true"
        >
          <div className="term-glitch-vignette" />
          <div className="term-glitch-scan-sweep" />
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
        </div>
      )}

      {interruptAlert && (
        <div
          className="term-clock-interrupt"
          role="alertdialog"
          aria-live="assertive"
          aria-label="事件钟已触发"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="term-clock-interrupt-bar">
            <span>
              !! SYSTEM INTERRUPT // CLOCKD OVERFLOW ({interruptAlert.value}/
              {interruptAlert.segments})
            </span>
            <button
              type="button"
              aria-label="关闭告警"
              onClick={() => setInterruptAlert(null)}
            >
              [X]
            </button>
          </div>
          <div className="term-clock-interrupt-body">
            <strong>{interruptAlert.title}</strong>
            <p>
              {interruptAlert.consequence
                ? `触发后果：${interruptAlert.consequence}`
                : "该事件钟已推进至满格，危机节点现已触发。"}
            </p>
            <div className="term-clock-interrupt-actions">
              {onOpenNote && (
                <button
                  type="button"
                  onClick={() => {
                    const noteId = interruptAlert.noteId;
                    setInterruptAlert(null);
                    onOpenNote(noteId);
                  }}
                >
                  [ 打开关联档案 ]
                </button>
              )}
              <button
                type="button"
                className="primary"
                onClick={() => setInterruptAlert(null)}
              >
                [ 确认并恢复终端 ]
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
