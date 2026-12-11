import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { resolveClockSeverity } from "../features/terminal-os/terminalClockFx";
import type { ActiveFloorClockInfo } from "../features/terminal-os/TerminalDesktop";
import {
  getPhysicalPresetMeta,
  resolveEffectivePhysicalPreset,
  resolvePhysicalTargetLevel,
  type PhysicalClockPhase,
} from "../scene/physicalClockFx";
import { PhysicalClockFxCanvas } from "./PhysicalClockFxCanvas";
import { loadCrtPrefs, subscribeCrtPrefs } from "../scene/crtPrefs.js";
import { playSound } from "../features/audio/audioEngine.js";
import type { IndentRect } from "./PaperDialog";

export interface PhysicalClockTriggerAlert {
  key: string;
  noteId: string;
  title: string;
  consequence: string;
  value: number;
  segments: number;
  presetId: ReturnType<typeof resolveEffectivePhysicalPreset>;
}

const CALMING_DURATION_MS = 3000;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export function PhysicalClockFxOverlay({
  clock,
  scene,
  hidden,
  isDarkTray,
  indentRect,
  onOpenNote,
}: {
  clock: ActiveFloorClockInfo | null;
  scene: any;
  hidden: boolean;
  isDarkTray: boolean;
  indentRect: IndentRect | null;
  onOpenNote?: (noteId: string) => void;
}) {
  const crtPrefs = useSyncExternalStore(
    subscribeCrtPrefs,
    loadCrtPrefs,
    loadCrtPrefs,
  );
  const reducedMotion = usePrefersReducedMotion();
  const fx = useMemo(() => resolveClockSeverity(clock), [clock]);
  const presetId = useMemo(
    () =>
      resolveEffectivePhysicalPreset(
        clock?.atmosphere,
        crtPrefs.physicalPreset,
      ),
    [clock?.atmosphere, crtPrefs.physicalPreset],
  );
  const presetMeta = useMemo(() => getPhysicalPresetMeta(presetId), [presetId]);

  const fxEnabled = Boolean(
    clock && !hidden && crtPrefs.glitch && fx.glitchEnabled && !reducedMotion,
  );

  const [phase, setPhase] = useState<PhysicalClockPhase>("idle");
  const [impulseNonce, setImpulseNonce] = useState(0);
  const [flashTick, setFlashTick] = useState(0);
  const [alert, setAlert] = useState<PhysicalClockTriggerAlert | null>(null);

  const prevClockRef = useRef<{
    key: string;
    value: number;
    segments: number;
  } | null>(null);
  const calmTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const triggerFlash = (durationMs: number) => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    setFlashTick((n) => n + 1);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashTick(0);
      flashTimerRef.current = null;
    }, durationMs);
  };

  const playStepAudio = (isFull: boolean) => {
    if (presetId === "storm") {
      playSound("scene.breeze", {
        volume: isFull ? 0.42 : 0.24,
        rate: isFull ? 0.88 : 1.04,
      });
      return;
    }
    if (presetId === "void") {
      playSound("scene.breeze", {
        volume: isFull ? 0.34 : 0.18,
        rate: 0.72,
      });
      return;
    }
    if (presetId === "ember") {
      playSound("polaroid.shuffle", {
        volume: isFull ? 0.32 : 0.18,
        rate: 0.82,
      });
      return;
    }
    playSound("polaroid.drop", {
      volume: isFull ? 0.42 : 0.26,
      rate: isFull ? 0.62 : 0.74,
    });
  };

  const dismissAlert = () => {
    setAlert(null);
    if (phase === "panicking") {
      setPhase("calming");
      if (calmTimerRef.current !== null) {
        window.clearTimeout(calmTimerRef.current);
      }
      calmTimerRef.current = window.setTimeout(() => {
        setPhase("active");
        calmTimerRef.current = null;
      }, CALMING_DURATION_MS);
    }
  };

  useEffect(() => {
    return () => {
      if (calmTimerRef.current !== null) {
        window.clearTimeout(calmTimerRef.current);
      }
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!clock) {
      prevClockRef.current = null;
      setAlert(null);
      setPhase("idle");
      return;
    }

    const prev = prevClockRef.current;
    const sameClock = prev?.key === clock.key;
    const steppedUp = sameClock && clock.value > prev.value;
    const steppedDown = sameClock && clock.value < prev.value;
    const reachedFull =
      sameClock && prev.value < prev.segments && clock.value >= clock.segments;

    prevClockRef.current = {
      key: clock.key,
      value: clock.value,
      segments: clock.segments,
    };

    if (!sameClock) {
      if (calmTimerRef.current !== null) {
        window.clearTimeout(calmTimerRef.current);
        calmTimerRef.current = null;
      }
      setAlert(null);
      setPhase(clock.value > 0 ? "active" : "idle");
      return;
    }

    if (steppedDown && clock.value < clock.segments) {
      setAlert((curr) => (curr?.key === clock.key ? null : curr));
      if (phase === "panicking" || phase === "calming") {
        if (calmTimerRef.current !== null) {
          window.clearTimeout(calmTimerRef.current);
          calmTimerRef.current = null;
        }
        setPhase(clock.value > 0 ? "active" : "idle");
      } else {
        setPhase(clock.value > 0 ? "active" : "idle");
      }
      return;
    }

    if (reachedFull) {
      if (calmTimerRef.current !== null) {
        window.clearTimeout(calmTimerRef.current);
        calmTimerRef.current = null;
      }
      const displayTitle =
        clock.noteTitle &&
        clock.noteTitle !== clock.name &&
        !clock.noteTitle.includes(clock.name)
          ? `${clock.name} · ${clock.noteTitle}`
          : clock.noteTitle || clock.name || "事件钟";
      setAlert({
        key: clock.key,
        noteId: clock.noteId,
        title: displayTitle,
        consequence: clock.consequence,
        value: clock.value,
        segments: clock.segments,
        presetId,
      });
      if (fxEnabled) {
        setPhase("panicking");
        setImpulseNonce((n) => n + 1);
        triggerFlash(620);
        playStepAudio(true);
      } else {
        setPhase("active");
      }
      return;
    }

    if (steppedUp) {
      setPhase("active");
      if (fxEnabled) {
        setImpulseNonce((n) => n + 1);
        triggerFlash(360);
        playStepAudio(false);
      }
    }
  }, [
    clock?.key,
    clock?.value,
    clock?.segments,
    clock?.name,
    clock?.noteTitle,
    clock?.consequence,
    clock?.noteId,
    fxEnabled,
    presetId,
  ]);

  useEffect(() => {
    if (!fxEnabled && (phase === "panicking" || phase === "calming")) {
      if (calmTimerRef.current !== null) {
        window.clearTimeout(calmTimerRef.current);
        calmTimerRef.current = null;
      }
      setPhase("idle");
    }
  }, [fxEnabled, phase]);

  useEffect(() => {
    if (!scene?.setClockAtmosphere) return;
    scene.setClockAtmosphere({
      clock: hidden ? null : clock,
      presetId,
      enabled: fxEnabled,
      phase: fxEnabled ? phase : "idle",
      impulseNonce,
    });
  }, [scene, clock, hidden, presetId, fxEnabled, phase, impulseNonce]);

  const vignetteOpacity = useMemo(() => {
    if (!fxEnabled) return 0;
    if (phase === "panicking") return 0.92;
    if (phase === "calming") return 0.36;
    if (fx.severity === "idle" || fx.severity === "nominal") return 0;
    if (fx.severity === "triggered") return 0.2;
    if (fx.severity === "critical") return 0.72;
    return Number((0.18 + fx.ratio * 0.44).toFixed(3));
  }, [fxEnabled, phase, fx.severity, fx.ratio]);

  const canvasLevel = useMemo(() => {
    if (!fxEnabled || !clock) return 0;
    return resolvePhysicalTargetLevel(clock, phase, 0, fxEnabled).targetLevel;
  }, [fxEnabled, clock, phase]);

  const boxStyle = useMemo(() => {
    if (!indentRect) return undefined;
    return {
      left: `${indentRect.left}px`,
      top: `${indentRect.top}px`,
      width: `${indentRect.width}px`,
      height: `${indentRect.height}px`,
      borderRadius: `${indentRect.radius}px`,
    };
  }, [indentRect]);

  const showOverlay = fxEnabled && (vignetteOpacity > 0.01 || flashTick > 0 || phase === "calming");

  if (!showOverlay && !alert) return null;

  return (
    <>
      {showOverlay && (
        <div
          className={`phys-clock-overlay preset-${presetId} phase-${phase} severity-${fx.severity}`}
          style={{
            ...boxStyle,
            ["--phys-tint" as any]: presetMeta.overlayTint,
            ["--phys-flash" as any]: presetMeta.flashTint,
            ["--phys-vignette-opacity" as any]: vignetteOpacity,
          }}
          aria-hidden="true"
        >
          <div className="phys-clock-vignette" />
          <PhysicalClockFxCanvas
            presetId={presetId}
            level={canvasLevel}
            phase={phase}
            impulseNonce={impulseNonce}
          />
          {flashTick > 0 && (
            <div key={flashTick} className="phys-clock-flash" />
          )}
          {phase === "calming" && (
            <div className={`phys-clock-calming-pill ${isDarkTray ? "dark" : "light"}`}>
              <span className="phys-clock-calming-dot" />
              <span>{presetMeta.calmingLabel}</span>
            </div>
          )}
        </div>
      )}

      {alert && (
        <div
          className="phys-clock-modal-backdrop"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className={`phys-clock-modal preset-${alert.presetId} ${isDarkTray ? "dark" : "light"}`}
            role="alertdialog"
            aria-live="assertive"
            aria-label="事件钟已触发"
          >
            <div className="phys-clock-modal-head">
              <span className="phys-clock-seal">
                {getPhysicalPresetMeta(alert.presetId).sealText}
              </span>
              <span className="phys-clock-counter">
                {String(alert.value).padStart(2, "0")} /{" "}
                {String(alert.segments).padStart(2, "0")}
              </span>
              <button
                type="button"
                className="phys-clock-close"
                aria-label="关闭通知"
                onClick={dismissAlert}
              >
                ×
              </button>
            </div>
            <div className="phys-clock-modal-body">
              <p className="phys-clock-kicker">事件钟已触顶 · 危机节点触发</p>
              <h3>{alert.title}</h3>
              <p className="phys-clock-consequence">
                {alert.consequence
                  ? `满格后果：${alert.consequence}`
                  : "该事件钟已推进至满格，对应的局势变化现已发生。"}
              </p>
              <p className="phys-clock-hint">
                确认处理或查阅关联线索后，桌面异象将缓缓平息。
              </p>
            </div>
            <div className="phys-clock-modal-actions">
              {onOpenNote && (
                <button
                  type="button"
                  className="phys-clock-btn"
                  onClick={() => {
                    const targetId = alert.noteId;
                    dismissAlert();
                    onOpenNote(targetId);
                  }}
                >
                  查阅关联线索
                </button>
              )}
              <button
                type="button"
                className="phys-clock-btn primary"
                onClick={dismissAlert}
              >
                知悉并平息异象
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
