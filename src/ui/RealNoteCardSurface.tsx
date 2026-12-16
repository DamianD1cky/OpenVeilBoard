import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
} from "react";
import type { Note } from "../domain/types";
import {
  cardAspect,
  drawNoteToCanvas,
} from "../features/polaroids/noteTexture.js";
import { ensureWenKaiLoaded } from "../shared/fonts.js";
import {
  collectNoteFontSample,
  maskNoteForArchivePreview,
  resolvePinColor,
  shouldShowNotePin,
} from "./archiveNoteSurface";

export {
  REAL_PIN_COLORS,
  cardWidthFactorForNote,
  collectNoteFontSample,
  maskNoteForArchivePreview,
  realNoteCardSizeStyle,
  resolvePinColor,
  shouldShowNotePin,
} from "./archiveNoteSurface";

export function RealNoteCardSurface({
  note,
  readable = true,
  terminalMode = null,
  terminalPalette = null,
  className = "",
}: {
  note: Note;
  readable?: boolean;
  terminalMode?: "green" | "amber" | "ice" | null;
  terminalPalette?: Record<string, string> | null;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const displayNote = useMemo(
    () => maskNoteForArchivePreview(note, readable),
    [note, readable],
  );
  const accessibleLabel = readable
    ? note.title || "未命名便签"
    : "机密便签";
  const showPin = shouldShowNotePin(displayNote, terminalMode);
  const isIdCard = displayNote.cardStyle === "id_card";

  const renderCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const aspect = cardAspect(displayNote);
    const width = isIdCard ? 1024 : 768;
    const height = Math.max(1, Math.round(width / aspect));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    drawNoteToCanvas(canvas, displayNote, loadedImageRef.current, {
      terminalMode: terminalMode ?? null,
      terminalPalette: terminalPalette ?? null,
    });
  };

  useLayoutEffect(() => {
    loadedImageRef.current = null;
    ensureWenKaiLoaded(collectNoteFontSample(displayNote));
    renderCanvas();
  }, [displayNote, terminalMode, terminalPalette]);

  useEffect(() => {
    const imageUrl = displayNote.imageUrl;
    if (!imageUrl) {
      loadedImageRef.current = null;
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (cancelled) return;
      loadedImageRef.current = image;
      renderCanvas();
    };
    image.onerror = () => {
      if (cancelled) return;
      loadedImageRef.current = null;
    };
    image.src = imageUrl;
    return () => {
      cancelled = true;
    };
  }, [displayNote, terminalMode, terminalPalette]);

  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    let active = true;
    const onFontsDone = () => {
      if (!active) return;
      renderCanvas();
    };
    document.fonts.addEventListener?.("loadingdone", onFontsDone);
    void document.fonts.ready.then(onFontsDone);
    return () => {
      active = false;
      document.fonts.removeEventListener?.("loadingdone", onFontsDone);
    };
  }, [displayNote, terminalMode, terminalPalette]);

  return (
    <div
      className={`real-note-card-surface ${isIdCard ? "is-id-card" : ""} ${terminalMode ? "is-terminal" : ""} ${className}`.trim()}
    >
      <canvas
        ref={canvasRef}
        className="real-note-card-canvas"
        aria-hidden="true"
      />
      {showPin && (
        <span
          className="real-note-card-pin"
          style={
            {
              "--pin-color": resolvePinColor(displayNote.pinColor),
            } as CSSProperties
          }
          aria-hidden="true"
        />
      )}
      <span className="real-note-card-sr">{accessibleLabel}</span>
    </div>
  );
}
