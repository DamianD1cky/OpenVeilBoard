import { useLayoutEffect, useRef } from "react";
import { computeLitMultiplyFromLightingState } from "../../../scene/tabletopLighting.js";
import { useTabletopLighting } from "./tabletopLightingContext";

const CARD_LIGHT_W = 96;
const CARD_LIGHT_H = 60;

export function TabletopCardLightLayer({
  surface = "light",
}: {
  surface?: "light" | "obsidian";
}) {
  const { scene, lighting } = useTabletopLighting();
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tlRef = useRef<HTMLSpanElement>(null);
  const trRef = useRef<HTMLSpanElement>(null);
  const blRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const controller = scene?.tabletopLighting;
    if (controller?.subscribe && controller?.paintCardCanvas) {
      const paint = () => {
        controller.paintCardCanvas(
          canvasRef.current,
          tlRef.current,
          trRef.current,
          blRef.current,
        );
      };
      const unsubscribe = controller.subscribe(paint);
      const onResize = () => paint();
      window.addEventListener("resize", onResize, { passive: true });
      const scrollHost = layerRef.current?.closest(
        ".phys-id-scroll, .phys-sheet-detail, .phys-dossier-overlay-body",
      );
      scrollHost?.addEventListener("scroll", paint, { passive: true });
      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined" && layerRef.current) {
        resizeObserver = new ResizeObserver(paint);
        resizeObserver.observe(layerRef.current);
      }
      return () => {
        unsubscribe();
        window.removeEventListener("resize", onResize);
        scrollHost?.removeEventListener("scroll", paint);
        resizeObserver?.disconnect();
      };
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const [r, g, b] = computeLitMultiplyFromLightingState(lighting);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, [scene, lighting]);

  return (
    <div
      ref={layerRef}
      className={`phys-card-light-layer${surface === "obsidian" ? " phys-card-light-layer--obsidian" : ""}`}
      aria-hidden="true"
    >
      <span ref={tlRef} className="phys-card-light-pin phys-card-light-pin--tl" />
      <span ref={trRef} className="phys-card-light-pin phys-card-light-pin--tr" />
      <span ref={blRef} className="phys-card-light-pin phys-card-light-pin--bl" />
      <canvas
        ref={canvasRef}
        width={CARD_LIGHT_W}
        height={CARD_LIGHT_H}
        className="phys-card-light-canvas"
      />
      <span className="phys-card-light-sheen" />
    </div>
  );
}
