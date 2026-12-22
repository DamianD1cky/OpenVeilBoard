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

const CORE_SLICE_OFFSETS = [-1.15, -0.55, 0, 0.55, 1.15] as const;
const DRAG_TAP_THRESHOLD_PX = 6;
const SPRING_STIFFNESS = 0.16;
const INERTIA_FRICTION = 0.91;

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
  large = false,
  onSideChange,
  onRequestFlipRef,
  onRequestResetRef,
}: {
  sheet: SheetEnvelope;
  previewDraft?: boolean;
  exportRef?: RefObject<HTMLDivElement | null>;
  large?: boolean;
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

  const stateRef = useRef({
    rx: 0,
    ry: 0,
    vx: 0,
    vy: 0,
    hoverRx: 0,
    hoverRy: 0,
    targetRx: null as number | null,
    targetRy: null as number | null,
    dragging: false,
    pointerInside: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    travel: 0,
  });

  const applyDom = useCallback(() => {
    const s = stateRef.current;
    const rig = rigRef.current;
    if (!rig) return;
    const totalRx = clampPitch(s.rx + (s.dragging ? 0 : s.hoverRx));
    const totalRy = s.ry + (s.dragging ? 0 : s.hoverRy);
    const lift = s.dragging ? -10 : s.pointerInside ? -5 : 0;
    const optical = computeCard3dOpticalState(totalRx, totalRy);

    rig.style.setProperty("--id3d-rx", `${totalRx.toFixed(2)}deg`);
    rig.style.setProperty("--id3d-ry", `${totalRy.toFixed(2)}deg`);
    rig.style.setProperty("--id3d-lift", `${lift}px`);
    rig.style.setProperty("--id3d-back-glare", `${optical.glarePos.toFixed(1)}%`);
    rig.style.setProperty("--id3d-back-glare-y", `${optical.glareY.toFixed(1)}%`);
    rig.style.setProperty(
      "--id3d-back-glare-opacity",
      s.dragging || s.pointerInside || Math.abs(totalRx) > 1.5 || Math.abs(totalRy % 180) > 2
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
    s.dragging = false;
    setIsDragging(false);
    applyDom();
  }, [sheet.id, applyDom]);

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
    s.dragging = false;
    s.pointerId = -1;
    setIsDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {}

    if (wasTap) {
      s.vx = 0;
      s.vy = 0;
      if (!isCardShowingBack(s.ry)) {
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
      className={`id3d-viewport${large ? " id3d-viewport--large" : ""}${isDragging ? " is-dragging" : ""}`}
      data-card-side={showingBack ? "back" : "front"}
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
        </div>

        <div className="id3d-face id3d-face--back">
          <PhysicalIdCardBack sheet={sheet} />
        </div>
      </div>
    </div>
  );
}
