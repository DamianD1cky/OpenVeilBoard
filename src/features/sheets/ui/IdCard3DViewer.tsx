import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import type { SheetEnvelope } from "../domain/types";
import {
  ID_CARD_3D_DRAG_SENSITIVITY_X,
  ID_CARD_3D_DRAG_SENSITIVITY_Y,
  ID_CARD_3D_HOVER_PITCH,
  ID_CARD_3D_HOVER_YAW,
  clampPitch,
  computeCard3dOpticalState,
  computeEyeGazeVector,
  computeFlipTargetYaw,
  isCardShowingBack,
  nearestFrontYaw,
} from "./idCard3dPhysics";
import {
  PhysicalPvcIdCard,
  type PhysicalPvcIdCardHandle,
} from "./PhysicalPvcIdCard";
import {
  PhysicalIdCardBack,
  resolveCardBackTheme,
} from "./PhysicalIdCardBack";
import { useTabletopLighting } from "./tabletopLightingContext";
import { getIdCardIdentity } from "../domain/idCard";

const CORE_SLICE_OFFSETS = [-1.15, -0.55, 0, 0.55, 1.15] as const;
const DRAG_TAP_THRESHOLD_PX = 6;
const SPRING_STIFFNESS = 0.16;
const INERTIA_FRICTION = 0.91;
const GAZE_LERP = 0.18;
const LIGHT_LERP = 0.2;
const DEFAULT_LIGHT_X = 36;
const DEFAULT_LIGHT_Y = 44;
const OBSIDIAN_PUPIL_RATIO_X = 0.6821;
const OBSIDIAN_PUPIL_RATIO_Y = 0.4765;
const CLASSIC_CICADA_RATIO_X = 0.5;
const CLASSIC_CICADA_RATIO_Y = 0.42;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function IdCard3DViewer({
  sheet,
  previewDraft = false,
  exportRef,
  backExportRef,
  large = false,
  scanning = false,
  onScanDossier,
  onSideChange,
  onRequestFlipRef,
  onRequestResetRef,
}: {
  sheet: SheetEnvelope;
  previewDraft?: boolean;
  exportRef?: RefObject<HTMLDivElement | null>;
  backExportRef?: RefObject<HTMLDivElement | null>;
  large?: boolean;
  scanning?: boolean;
  onScanDossier?: () => void;
  onSideChange?: (showingBack: boolean) => void;
  onRequestFlipRef?: RefObject<(() => void) | null>;
  onRequestResetRef?: RefObject<(() => void) | null>;
}) {
  const { scene } = useTabletopLighting();
  const stageRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const frontCardRef = useRef<PhysicalPvcIdCardHandle>(null);
  const rafRef = useRef<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showingBack, setShowingBack] = useState(false);
  const showingBackRef = useRef(false);
  const backTheme = resolveCardBackTheme(sheet);
  const cardSerial = getIdCardIdentity(sheet).serial;

  const stateRef = useRef({
    rx: 0,
    ry: 0,
    vx: 0,
    vy: 0,
    hoverRx: 0,
    hoverRy: 0,
    targetRx: null as number | null,
    targetRy: null as number | null,
    gazeX: 0,
    gazeY: 0,
    targetGazeX: 0,
    targetGazeY: 0,
    lightX: DEFAULT_LIGHT_X,
    lightY: DEFAULT_LIGHT_Y,
    targetLightX: DEFAULT_LIGHT_X,
    targetLightY: DEFAULT_LIGHT_Y,
    lightActive: 0,
    targetLightActive: 0,
    dragging: false,
    pointerInside: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    travel: 0,
    tapOnScanZone: false,
  });

  const applyDom = useCallback(() => {
    const s = stateRef.current;
    const rig = rigRef.current;
    if (!rig) return;
    const totalRx = clampPitch(s.rx + (s.dragging ? 0 : s.hoverRx));
    const totalRy = s.ry + (s.dragging ? 0 : s.hoverRy);
    const lift = s.dragging ? -10 : s.pointerInside ? -5 : 0;
    const optical = computeCard3dOpticalState(totalRx, totalRy);
    const tiltMag = Math.min(1, Math.hypot(optical.nx, optical.ny));
    // Blend 3D tilt specular with live mouse light focus so highlights flow smoothly with the cursor
    const lm = s.lightActive;
    const lightNormX = (s.lightX - 50) / 50;
    const lightNormY = (s.lightY - 50) / 50;
    const blendedGlareX = Math.max(
      0,
      Math.min(100, optical.glarePos * (1 - lm * 0.68) + s.lightX * (lm * 0.68)),
    );
    const blendedGlareY = Math.max(
      0,
      Math.min(100, optical.glareY * (1 - lm * 0.68) + s.lightY * (lm * 0.68)),
    );
    const blendedFoil = Math.max(
      0,
      Math.min(100, optical.foilShift * (1 - lm * 0.52) + s.lightX * (lm * 0.52)),
    );
    const blendedFoilHue = optical.foilHue + lightNormX * 26 * lm - lightNormY * 14 * lm;
    const blendedUvSweep = Math.max(
      0,
      Math.min(100, optical.uvSweepPos * (1 - lm * 0.45) + s.lightX * (lm * 0.45)),
    );

    rig.style.setProperty("--id3d-rx", `${totalRx.toFixed(2)}deg`);
    rig.style.setProperty("--id3d-ry", `${totalRy.toFixed(2)}deg`);
    rig.style.setProperty("--id3d-lift", `${lift}px`);
    rig.style.setProperty("--id3d-nx", optical.nx.toFixed(3));
    rig.style.setProperty("--id3d-ny", optical.ny.toFixed(3));
    rig.style.setProperty("--id3d-foil", `${blendedFoil.toFixed(1)}%`);
    rig.style.setProperty("--id3d-foil-hue", `${blendedFoilHue.toFixed(1)}deg`);
    rig.style.setProperty("--id3d-tilt-mag", tiltMag.toFixed(3));
    rig.style.setProperty("--id3d-uv-seal", optical.uvSealOpacity.toFixed(3));
    rig.style.setProperty("--id3d-uv-sweep", `${blendedUvSweep.toFixed(1)}%`);
    rig.style.setProperty("--id3d-eye-gx", s.gazeX.toFixed(3));
    rig.style.setProperty("--id3d-eye-gy", s.gazeY.toFixed(3));
    rig.style.setProperty("--id3d-light-x", `${s.lightX.toFixed(1)}%`);
    rig.style.setProperty("--id3d-light-y", `${s.lightY.toFixed(1)}%`);
    rig.style.setProperty("--id3d-light-mix", lm.toFixed(3));
    rig.style.setProperty("--id3d-back-glare", `${blendedGlareX.toFixed(1)}%`);
    rig.style.setProperty("--id3d-back-glare-y", `${blendedGlareY.toFixed(1)}%`);
    rig.style.setProperty(
      "--id3d-back-glare-opacity",
      s.dragging ||
        s.pointerInside ||
        lm > 0.15 ||
        Math.abs(totalRx) > 1.5 ||
        Math.abs(totalRy % 180) > 2
        ? "1"
        : "0.25",
    );

    const shadow = shadowRef.current;
    if (shadow) {
      const scaleX = (0.35 + optical.edgeFactor * 0.65).toFixed(3);
      const shiftX = (-Math.sin((totalRy * Math.PI) / 180) * 14).toFixed(1);
      const opacity = (
        (s.dragging ? 0.24 : 0.34) *
        (0.55 + optical.edgeFactor * 0.45)
      ).toFixed(3);
      shadow.style.transform = `translate3d(${shiftX}px, ${s.dragging ? 12 : 4}px, 0) scaleX(${scaleX})`;
      shadow.style.opacity = opacity;
    }

    const opticalActive =
      s.dragging ||
      s.pointerInside ||
      Math.abs(totalRx) > 1 ||
      Math.abs(totalRy % 360) > 1;
    frontCardRef.current?.setExternalTilt(
      optical.nx,
      optical.ny,
      opticalActive && !optical.showingBack,
    );
    scene?.tabletopLighting?.repaintCards?.();

    if (showingBackRef.current !== optical.showingBack) {
      showingBackRef.current = optical.showingBack;
      setShowingBack(optical.showingBack);
      onSideChange?.(optical.showingBack);
    }
  }, [onSideChange, scene]);

  const scheduleLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    const step = () => {
      rafRef.current = null;
      const s = stateRef.current;
      let keepRunning = false;

      if (s.dragging) {
        applyDom();
        return;
      }

      if (s.targetRx !== null && s.targetRy !== null) {
        const dx = s.targetRx - s.rx;
        const dy = s.targetRy - s.ry;
        if (prefersReducedMotion() || (Math.abs(dx) < 0.12 && Math.abs(dy) < 0.12)) {
          s.rx = s.targetRx;
          s.ry = s.targetRy;
          s.targetRx = null;
          s.targetRy = null;
          s.vx = 0;
          s.vy = 0;
        } else {
          s.rx += dx * SPRING_STIFFNESS;
          s.ry += dy * SPRING_STIFFNESS;
          keepRunning = true;
        }
      } else if (Math.abs(s.vx) > 0.04 || Math.abs(s.vy) > 0.04) {
        s.rx = clampPitch(s.rx + s.vx);
        s.ry += s.vy;
        s.vx *= INERTIA_FRICTION;
        s.vy *= INERTIA_FRICTION;
        if (Math.abs(s.rx) >= 55.8) s.vx *= 0.4;
        keepRunning = true;
      } else {
        s.vx = 0;
        s.vy = 0;
      }

      if (!s.pointerInside && (Math.abs(s.hoverRx) > 0.05 || Math.abs(s.hoverRy) > 0.05)) {
        s.hoverRx *= 0.8;
        s.hoverRy *= 0.8;
        if (Math.abs(s.hoverRx) < 0.06) s.hoverRx = 0;
        if (Math.abs(s.hoverRy) < 0.06) s.hoverRy = 0;
        keepRunning = true;
      }

      const dgx = s.targetGazeX - s.gazeX;
      const dgy = s.targetGazeY - s.gazeY;
      if (prefersReducedMotion() || (Math.abs(dgx) < 0.004 && Math.abs(dgy) < 0.004)) {
        s.gazeX = s.targetGazeX;
        s.gazeY = s.targetGazeY;
      } else {
        s.gazeX += dgx * GAZE_LERP;
        s.gazeY += dgy * GAZE_LERP;
        keepRunning = true;
      }

      const dlx = s.targetLightX - s.lightX;
      const dly = s.targetLightY - s.lightY;
      const dla = s.targetLightActive - s.lightActive;
      if (
        prefersReducedMotion() ||
        (Math.abs(dlx) < 0.12 && Math.abs(dly) < 0.12 && Math.abs(dla) < 0.006)
      ) {
        s.lightX = s.targetLightX;
        s.lightY = s.targetLightY;
        s.lightActive = s.targetLightActive;
      } else {
        s.lightX += dlx * LIGHT_LERP;
        s.lightY += dly * LIGHT_LERP;
        s.lightActive += dla * LIGHT_LERP;
        keepRunning = true;
      }

      applyDom();
      if (keepRunning) {
        rafRef.current = window.requestAnimationFrame(step);
      }
    };
    rafRef.current = window.requestAnimationFrame(step);
  }, [applyDom]);

  const flipCard = useCallback(() => {
    const s = stateRef.current;
    s.vx = 0;
    s.vy = 0;
    s.hoverRx = 0;
    s.hoverRy = 0;
    s.targetRx = 0;
    s.targetRy = computeFlipTargetYaw(s.ry);
    scheduleLoop();
  }, [scheduleLoop]);

  const resetCard = useCallback(() => {
    const s = stateRef.current;
    s.vx = 0;
    s.vy = 0;
    s.hoverRx = 0;
    s.hoverRy = 0;
    s.targetRx = 0;
    s.targetRy = nearestFrontYaw(s.ry);
    scheduleLoop();
  }, [scheduleLoop]);

  useEffect(() => {
    if (onRequestFlipRef) onRequestFlipRef.current = flipCard;
    if (onRequestResetRef) onRequestResetRef.current = resetCard;
    return () => {
      if (onRequestFlipRef) onRequestFlipRef.current = null;
      if (onRequestResetRef) onRequestResetRef.current = null;
    };
  }, [flipCard, resetCard, onRequestFlipRef, onRequestResetRef]);

  useEffect(() => {
    const s = stateRef.current;
    s.rx = 0;
    s.ry = 0;
    s.vx = 0;
    s.vy = 0;
    s.hoverRx = 0;
    s.hoverRy = 0;
    s.targetRx = null;
    s.targetRy = null;
    s.gazeX = 0;
    s.gazeY = 0;
    s.targetGazeX = 0;
    s.targetGazeY = 0;
    s.lightX = DEFAULT_LIGHT_X;
    s.lightY = DEFAULT_LIGHT_Y;
    s.targetLightX = DEFAULT_LIGHT_X;
    s.targetLightY = DEFAULT_LIGHT_Y;
    s.lightActive = 0;
    s.targetLightActive = 0;
    s.dragging = false;
    setIsDragging(false);
    applyDom();
  }, [sheet.id, applyDom]);

  useEffect(() => {
    const tracksInteractiveBack =
      backTheme === "cain-obsidian" || backTheme === "cain-classic";
    if (!tracksInteractiveBack || !showingBack) {
      const s = stateRef.current;
      if (
        s.targetGazeX !== 0 ||
        s.targetGazeY !== 0 ||
        s.gazeX !== 0 ||
        s.gazeY !== 0 ||
        s.targetLightActive !== 0 ||
        s.lightActive !== 0
      ) {
        s.targetGazeX = 0;
        s.targetGazeY = 0;
        s.targetLightX = DEFAULT_LIGHT_X;
        s.targetLightY = DEFAULT_LIGHT_Y;
        s.targetLightActive = 0;
        scheduleLoop();
      }
      return;
    }
    if (typeof window === "undefined" || prefersReducedMotion()) return;

    const handleWindowPointerMove = (event: globalThis.PointerEvent) => {
      const rig = rigRef.current;
      if (!rig) return;
      const rect = rig.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const anchorRatioX =
        backTheme === "cain-obsidian"
          ? OBSIDIAN_PUPIL_RATIO_X
          : CLASSIC_CICADA_RATIO_X;
      const anchorRatioY =
        backTheme === "cain-obsidian"
          ? OBSIDIAN_PUPIL_RATIO_Y
          : CLASSIC_CICADA_RATIO_Y;
      const eyeScreenX = rect.left + rect.width * anchorRatioX;
      const eyeScreenY = rect.top + rect.height * anchorRatioY;
      const gaze = computeEyeGazeVector(
        event.clientX - eyeScreenX,
        event.clientY - eyeScreenY,
        Math.max(170, rect.width * 0.48),
        Math.max(140, rect.height * 0.56),
      );
      const rawLx = ((event.clientX - rect.left) / rect.width) * 100;
      const rawLy = ((event.clientY - rect.top) / rect.height) * 100;
      const clampedLx = Math.max(-10, Math.min(110, rawLx));
      const clampedLy = Math.max(-10, Math.min(110, rawLy));
      const s = stateRef.current;
      s.targetGazeX = gaze.gx;
      s.targetGazeY = gaze.gy;
      s.targetLightX = Math.max(0, Math.min(100, clampedLx));
      s.targetLightY = Math.max(0, Math.min(100, clampedLy));
      s.targetLightActive = 1;
      if (s.dragging) {
        s.gazeX += (gaze.gx - s.gazeX) * GAZE_LERP;
        s.gazeY += (gaze.gy - s.gazeY) * GAZE_LERP;
        s.lightX += (s.targetLightX - s.lightX) * LIGHT_LERP;
        s.lightY += (s.targetLightY - s.lightY) * LIGHT_LERP;
        s.lightActive += (1 - s.lightActive) * LIGHT_LERP;
        applyDom();
      } else {
        scheduleLoop();
      }
    };

    const handleWindowPointerLeave = () => {
      const s = stateRef.current;
      s.targetGazeX = 0;
      s.targetGazeY = 0;
      s.targetLightX = DEFAULT_LIGHT_X;
      s.targetLightY = DEFAULT_LIGHT_Y;
      s.targetLightActive = 0;
      scheduleLoop();
    };

    window.addEventListener("pointermove", handleWindowPointerMove, { passive: true });
    window.addEventListener("pointerleave", handleWindowPointerLeave, { passive: true });
    window.addEventListener("blur", handleWindowPointerLeave);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerleave", handleWindowPointerLeave);
      window.removeEventListener("blur", handleWindowPointerLeave);
    };
  }, [backTheme, showingBack, applyDom, scheduleLoop]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    const s = stateRef.current;
    s.dragging = true;
    s.pointerId = event.pointerId;
    s.lastX = event.clientX;
    s.lastY = event.clientY;
    s.travel = 0;
    const targetEl = event.target instanceof Element ? event.target : null;
    s.tapOnScanZone = Boolean(targetEl?.closest("[data-card-scan-zone='true']"));
    s.vx = 0;
    s.vy = 0;
    s.targetRx = null;
    s.targetRy = null;
    s.rx = clampPitch(s.rx + s.hoverRx);
    s.ry += s.hoverRy;
    s.hoverRx = 0;
    s.hoverRy = 0;
    setIsDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
    applyDom();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (s.dragging && event.pointerId === s.pointerId) {
      const dx = event.clientX - s.lastX;
      const dy = event.clientY - s.lastY;
      s.lastX = event.clientX;
      s.lastY = event.clientY;
      s.travel += Math.hypot(dx, dy);
      const deltaRy = dx * ID_CARD_3D_DRAG_SENSITIVITY_Y;
      const deltaRx = -dy * ID_CARD_3D_DRAG_SENSITIVITY_X;
      s.ry += deltaRy;
      s.rx = clampPitch(s.rx + deltaRx);
      s.vy = s.vy * 0.55 + deltaRy * 0.45;
      s.vx = s.vx * 0.55 + deltaRx * 0.45;
      applyDom();
      return;
    }

    if (
      event.pointerType !== "mouse" &&
      event.pointerType !== "pen"
    ) {
      return;
    }
    if (prefersReducedMotion()) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(
      -1,
      Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1),
    );
    const ny = Math.max(
      -1,
      Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
    s.pointerInside = true;
    s.hoverRy = nx * ID_CARD_3D_HOVER_YAW;
    s.hoverRx = -ny * ID_CARD_3D_HOVER_PITCH;
    applyDom();
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const s = stateRef.current;
    if (!s.dragging || event.pointerId !== s.pointerId) return;
    const wasTap = !cancelled && s.travel < DRAG_TAP_THRESHOLD_PX;
    const hitScanZone = s.tapOnScanZone;
    s.dragging = false;
    s.pointerId = -1;
    s.tapOnScanZone = false;
    setIsDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {}

    if (wasTap) {
      s.vx = 0;
      s.vy = 0;
      if (isCardShowingBack(s.ry)) {
        if (hitScanZone && onScanDossier) {
          onScanDossier();
        }
      } else {
        frontCardRef.current?.triggerManual();
      }
      applyDom();
      return;
    }

    if (prefersReducedMotion()) {
      s.vx = 0;
      s.vy = 0;
      applyDom();
      return;
    }
    scheduleLoop();
  };

  const handlePointerEnter = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
    stateRef.current.pointerInside = true;
    frontCardRef.current?.triggerHover();
  };

  const handlePointerLeave = () => {
    const s = stateRef.current;
    s.pointerInside = false;
    frontCardRef.current?.stopHover();
    if (!s.dragging) {
      scheduleLoop();
    }
  };

  return (
    <div
      ref={stageRef}
      className={`id3d-viewport${large ? " id3d-viewport--large" : ""}${isDragging ? " is-dragging" : ""}${scanning ? " is-scanning" : ""}`}
      data-card-side={showingBack ? "back" : "front"}
      data-scanning={scanning ? "true" : undefined}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onDoubleClick={(event) => {
        event.preventDefault();
        resetCard();
      }}
      role="region"
      aria-label="3D 证件预览（按住拖拽可 360° 旋转查看正反面，双击归位）"
    >
      <div className="id3d-shadow" ref={shadowRef} aria-hidden="true" />
      <div
        ref={rigRef}
        className={`id3d-rig id3d-rig--${backTheme}`}
        data-dragging={isDragging ? "true" : undefined}
      >
        {CORE_SLICE_OFFSETS.map((z) => (
          <span
            key={z}
            className="id3d-core-slice"
            style={{ transform: `translateZ(${z}px)` }}
            aria-hidden="true"
          />
        ))}

        <div className="id3d-face id3d-face--front">
          <div ref={exportRef} className="phys-card-export-target">
            <PhysicalPvcIdCard
              ref={frontCardRef}
              sheet={sheet}
              interactive
              previewDraft={previewDraft}
              detailTrigger
              managed3d
            />
          </div>
          {scanning && (
            <div className="id3d-scan-overlay" aria-hidden="true">
              <span className="id3d-scan-beam" />
              <span className="id3d-scan-readout">
                SCANNING // {cardSerial}
              </span>
            </div>
          )}
        </div>

        <div className="id3d-face id3d-face--back">
          <div ref={backExportRef} className="phys-card-export-target">
            <PhysicalIdCardBack
              sheet={sheet}
              scanEnabled={Boolean(onScanDossier)}
            />
          </div>
          {scanning && (
            <div className="id3d-scan-overlay" aria-hidden="true">
              <span className="id3d-scan-beam" />
              <span className="id3d-scan-readout">
                SCANNING // {cardSerial}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
