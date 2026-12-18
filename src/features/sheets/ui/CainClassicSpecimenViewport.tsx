import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { CainBlasphemySpec } from "../domain/cainIdCard";
import {
  CAIN_SPECIMEN_MANUAL_DURATION_MS,
  drawCainClassicSpecimenFrame,
} from "./cainClassicSpecimenEffects";
import {
  getDecodedSheetImage,
  preloadSheetImage,
} from "./cainAssetPreload";

export interface CainSpecimenViewportHandle {
  startHover: () => void;
  stopHover: () => void;
  triggerManual: () => void;
  stopAll: () => void;
  setTilt: (nx: number, ny: number) => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isTerminalModeActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.hasAttribute("data-terminal-mode");
}

export const CainClassicSpecimenViewport = forwardRef<
  CainSpecimenViewportHandle,
  {
    blasphemy: CainBlasphemySpec;
    artUrl: string;
  }
>(function CainClassicSpecimenViewport({ blasphemy, artUrl }, ref) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const rafRef = useRef<number | null>(null);
  const hoveringRef = useRef(false);
  const manualStartRef = useRef<number | null>(null);
  const manualUntilRef = useRef<number>(0);
  const activeSinceRef = useRef<number | null>(null);
  const lastFrameAtRef = useRef<number>(0);

  const activityRef = useRef(0);
  const targetTiltRef = useRef<{ nx: number; ny: number }>({ nx: 0, ny: 0 });
  const currentTiltRef = useRef<{ nx: number; ny: number }>({ nx: 0, ny: 0 });

  const [canvasReady, setCanvasReady] = useState(() =>
    Boolean(getDecodedSheetImage(artUrl)),
  );

  const applyViewportVars = useCallback(
    (nx: number, ny: number, activity: number) => {
      const node = viewportRef.current;
      if (!node) return;
      if (activity > 0.01) {
        node.setAttribute("data-specimen-active", "true");
      } else {
        node.removeAttribute("data-specimen-active");
      }
      const rx = (-ny * 6.5 * activity).toFixed(2);
      const ry = (nx * 7.5 * activity).toFixed(2);
      const scale = (1 + activity * 0.025).toFixed(4);
      const gx = (50 + nx * 38).toFixed(1);
      const gy = (48 - ny * 32).toFixed(1);
      node.style.setProperty("--cain-spec-rx", `${rx}deg`);
      node.style.setProperty("--cain-spec-ry", `${ry}deg`);
      node.style.setProperty("--cain-spec-scale", scale);
      node.style.setProperty("--cain-spec-gx", `${gx}%`);
      node.style.setProperty("--cain-spec-gy", `${gy}%`);
      node.style.setProperty("--cain-spec-active", activity.toFixed(3));
    },
    [],
  );

  const syncCanvasResolution = useCallback((): boolean => {
    const viewport = viewportRef.current;
    const canvas = canvasRef.current;
    if (!viewport || !canvas) return false;
    const rect = viewport.getBoundingClientRect();
    const dpr =
      typeof window !== "undefined"
        ? Math.min(2, window.devicePixelRatio || 1)
        : 1;
    const cssW = rect.width > 8 ? rect.width : 112;
    const cssH = rect.height > 8 ? rect.height : 192;
    const targetW = Math.max(120, Math.round(cssW * dpr));
    const targetH = Math.max(200, Math.round(cssH * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return true;
  }, []);

  const renderCurrentFrame = useCallback(
    (timeSec: number, activity: number, nx: number, ny: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const domImg = imgRef.current;
      const cachedImg = getDecodedSheetImage(artUrl);
      const domMatchesArt =
        Boolean(domImg) &&
        domImg!.getAttribute("src") === artUrl &&
        domImg!.complete &&
        domImg!.naturalWidth > 0;
      const sourceImg = cachedImg ?? (domMatchesArt ? domImg : null);
      const loaded = Boolean(
        sourceImg && sourceImg.complete && sourceImg.naturalWidth > 0,
      );
      if (!loaded) return;
      syncCanvasResolution();
      drawCainClassicSpecimenFrame(canvas, {
        blasphemyId: blasphemy.id,
        timeSec,
        activity,
        tiltX: nx,
        tiltY: ny,
        accent: blasphemy.accent,
        image: sourceImg,
        imageWidth: sourceImg!.naturalWidth,
        imageHeight: sourceImg!.naturalHeight,
      });
      setCanvasReady((prev) => (prev ? prev : true));
    },
    [artUrl, blasphemy.id, blasphemy.accent, syncCanvasResolution],
  );

  const cancelLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const stopAll = useCallback(() => {
    cancelLoop();
    hoveringRef.current = false;
    manualStartRef.current = null;
    manualUntilRef.current = 0;
    activeSinceRef.current = null;
    activityRef.current = 0;
    targetTiltRef.current = { nx: 0, ny: 0 };
    currentTiltRef.current = { nx: 0, ny: 0 };
    applyViewportVars(0, 0, 0);
    renderCurrentFrame(0, 0, 0, 0);
  }, [applyViewportVars, cancelLoop, renderCurrentFrame]);

  const step = useCallback(
    (now: number) => {
      if (isTerminalModeActive() || prefersReducedMotion()) {
        stopAll();
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameAtRef.current) / 1000));
      lastFrameAtRef.current = now;

      const manualActive =
        manualStartRef.current !== null && now < manualUntilRef.current;
      if (!manualActive && manualStartRef.current !== null) {
        manualStartRef.current = null;
        manualUntilRef.current = 0;
      }

      const wantActive = hoveringRef.current || manualActive;
      if (wantActive && activeSinceRef.current === null) {
        activeSinceRef.current = now;
      }

      let goalActivity = wantActive ? 1 : 0;
      let goalX = hoveringRef.current ? targetTiltRef.current.nx : 0;
      let goalY = hoveringRef.current ? targetTiltRef.current.ny : 0;

      if (!hoveringRef.current && manualActive && manualStartRef.current !== null) {
        const progress = Math.min(
          1,
          Math.max(
            0,
            (now - manualStartRef.current) / CAIN_SPECIMEN_MANUAL_DURATION_MS,
          ),
        );
        const fadeIn = Math.min(1, progress / 0.16);
        const fadeOut = Math.min(1, (1 - progress) / 0.22);
        goalActivity = Math.min(fadeIn, fadeOut);
        goalX = Math.sin(progress * Math.PI * 2) * 0.55;
        goalY = Math.cos(progress * Math.PI * 2) * 0.35;
      }

      const actLerp = 1 - Math.exp(-dt * (wantActive ? 10.5 : 14.5));
      const tiltLerp = 1 - Math.exp(-dt * 12);
      activityRef.current += (goalActivity - activityRef.current) * actLerp;
      currentTiltRef.current.nx +=
        (goalX - currentTiltRef.current.nx) * tiltLerp;
      currentTiltRef.current.ny +=
        (goalY - currentTiltRef.current.ny) * tiltLerp;

      const settled =
        !wantActive &&
        activityRef.current < 0.008 &&
        Math.abs(currentTiltRef.current.nx) < 0.008 &&
        Math.abs(currentTiltRef.current.ny) < 0.008;

      if (settled) {
        rafRef.current = null;
        activeSinceRef.current = null;
        activityRef.current = 0;
        currentTiltRef.current = { nx: 0, ny: 0 };
        applyViewportVars(0, 0, 0);
        renderCurrentFrame(0, 0, 0, 0);
        return;
      }

      const timeSec =
        activeSinceRef.current !== null ? (now - activeSinceRef.current) / 1000 : 0;
      applyViewportVars(
        currentTiltRef.current.nx,
        currentTiltRef.current.ny,
        activityRef.current,
      );
      renderCurrentFrame(
        timeSec,
        activityRef.current,
        currentTiltRef.current.nx,
        currentTiltRef.current.ny,
      );
      rafRef.current = window.requestAnimationFrame(step);
    },
    [applyViewportVars, renderCurrentFrame, stopAll],
  );

  const ensureLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    if (isTerminalModeActive() || prefersReducedMotion()) return;
    lastFrameAtRef.current = performance.now();
    rafRef.current = window.requestAnimationFrame(step);
  }, [step]);

  const startHover = useCallback(() => {
    if (isTerminalModeActive() || prefersReducedMotion()) return;
    hoveringRef.current = true;
    ensureLoop();
  }, [ensureLoop]);

  const stopHover = useCallback(() => {
    hoveringRef.current = false;
    targetTiltRef.current = { nx: 0, ny: 0 };
    if (
      rafRef.current === null &&
      (activityRef.current > 0.001 ||
        Math.abs(currentTiltRef.current.nx) > 0.001 ||
        Math.abs(currentTiltRef.current.ny) > 0.001)
    ) {
      ensureLoop();
    }
  }, [ensureLoop]);

  const triggerManual = useCallback(() => {
    if (isTerminalModeActive() || prefersReducedMotion()) return;
    const now = performance.now();
    manualStartRef.current = now;
    manualUntilRef.current = now + CAIN_SPECIMEN_MANUAL_DURATION_MS;
    if (activeSinceRef.current === null) {
      activeSinceRef.current = now;
    }
    ensureLoop();
  }, [ensureLoop]);

  const setTilt = useCallback((nx: number, ny: number) => {
    targetTiltRef.current = {
      nx: Math.max(-1, Math.min(1, nx)),
      ny: Math.max(-1, Math.min(1, ny)),
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      startHover,
      stopHover,
      triggerManual,
      stopAll,
      setTilt,
    }),
    [startHover, stopHover, triggerManual, stopAll, setTilt],
  );

  useEffect(() => {
    const cached = getDecodedSheetImage(artUrl);
    if (!cached) {
      setCanvasReady(false);
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    stopAll();
    if (cached) {
      setCanvasReady(true);
      return;
    }
    let cancelled = false;
    void preloadSheetImage(artUrl).then((decoded) => {
      if (cancelled || !decoded) return;
      if (rafRef.current === null) {
        renderCurrentFrame(
          0,
          activityRef.current,
          currentTiltRef.current.nx,
          currentTiltRef.current.ny,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [blasphemy.id, artUrl, stopAll, renderCurrentFrame]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    renderCurrentFrame(0, 0, 0, 0);
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (rafRef.current === null) {
              renderCurrentFrame(0, 0, 0, 0);
            }
          })
        : null;
    observer?.observe(viewport);
    return () => {
      observer?.disconnect();
      cancelLoop();
    };
  }, [cancelLoop, renderCurrentFrame]);

  return (
    <div
      ref={viewportRef}
      className="cain-specimen-viewport"
      data-specimen-blasphemy={blasphemy.id}
      data-canvas-ready={canvasReady ? "true" : undefined}
      aria-hidden="true"
    >
      <div className="cain-specimen-stage">
        <img
          key={artUrl}
          ref={imgRef}
          className="cain-specimen-fallback"
          src={artUrl}
          alt=""
          decoding="sync"
          fetchPriority="high"
          draggable={false}
          onLoad={() => {
            void preloadSheetImage(artUrl);
            if (rafRef.current === null) {
              renderCurrentFrame(
                0,
                activityRef.current,
                currentTiltRef.current.nx,
                currentTiltRef.current.ny,
              );
            }
          }}
        />
        <canvas ref={canvasRef} className="cain-specimen-canvas" />
        <span className="cain-specimen-glass" />
      </div>
    </div>
  );
});
