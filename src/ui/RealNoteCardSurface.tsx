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
import {
  applyNoteBurnToCanvas,
  hasNoteBurn,
} from "../features/polaroids/noteBurnHooks.js";
import { ensureWenKaiLoaded } from "../shared/fonts.js";
import {
  collectNoteFontSample,
  maskNoteForArchivePreview,
  resolveNoteCoverImageUrl,
  resolvePinColor,
  shouldShowNotePin,
} from "./archiveNoteSurface";

export {
  REAL_PIN_COLORS,
  cardWidthFactorForNote,
  collectNoteFontSample,
  hasNoteBurn,
  maskNoteForArchivePreview,
  realNoteCardSizeStyle,
  resolveNoteCoverImageUrl,
  resolvePinColor,
  shouldShowNotePin,
} from "./archiveNoteSurface";

const COVER_IMAGE_CACHE_LIMIT = 48;
const coverImageCache = new Map<string, HTMLImageElement>();

function readCachedCoverImage(url: string | null): HTMLImageElement | null {
  if (!url) return null;
  const cached = coverImageCache.get(url);
  if (!cached) return null;
  if (!cached.complete || cached.naturalWidth <= 0) {
    coverImageCache.delete(url);
    return null;
  }
  coverImageCache.delete(url);
  coverImageCache.set(url, cached);
  return cached;
}

function storeCachedCoverImage(url: string, image: HTMLImageElement): void {
  if (!url || !image.complete || image.naturalWidth <= 0) return;
  if (coverImageCache.has(url)) {
    coverImageCache.delete(url);
  } else if (coverImageCache.size >= COVER_IMAGE_CACHE_LIMIT) {
    const oldestKey = coverImageCache.keys().next().value;
    if (typeof oldestKey === "string") coverImageCache.delete(oldestKey);
  }
  coverImageCache.set(url, image);
}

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
  const loadedImageUrlRef = useRef<string | null>(null);
  const renderCanvasRef = useRef<() => void>(() => {});
  const displayNote = useMemo(
    () => maskNoteForArchivePreview(note, readable),
    [note, readable],
  );
  const accessibleLabel = readable
    ? note.title || "未命名便签"
    : "机密便签";
  const showPin = shouldShowNotePin(displayNote, terminalMode);
  const isIdCard = displayNote.cardStyle === "id_card";
  const coverImageUrl = resolveNoteCoverImageUrl(displayNote);
  const cachedImage = readCachedCoverImage(coverImageUrl);
  if (coverImageUrl && cachedImage && loadedImageUrlRef.current !== coverImageUrl) {
    loadedImageRef.current = cachedImage;
    loadedImageUrlRef.current = coverImageUrl;
  }
  const aspect = cardAspect(displayNote);
  const isBurned = !terminalMode && hasNoteBurn(displayNote);
  const canvasWidth = isIdCard ? 1024 : 768;
  const canvasHeight = Math.max(1, Math.round(canvasWidth / aspect));

  const renderCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
    if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
    const ctx = canvas.getContext("2d");
    ctx?.clearRect(0, 0, canvasWidth, canvasHeight);
    const activeImage =
      coverImageUrl && loadedImageUrlRef.current === coverImageUrl
        ? loadedImageRef.current
        : null;
    drawNoteToCanvas(canvas, displayNote, activeImage, {
      terminalMode: terminalMode ?? null,
      terminalPalette: terminalPalette ?? null,
    });
    if (isBurned) {
      applyNoteBurnToCanvas(canvas, displayNote, aspect);
    }
  };
  renderCanvasRef.current = renderCanvas;

  useLayoutEffect(() => {
    const hit = readCachedCoverImage(coverImageUrl);
    if (coverImageUrl && hit) {
      loadedImageRef.current = hit;
      loadedImageUrlRef.current = coverImageUrl;
    } else if (!coverImageUrl || loadedImageUrlRef.current !== coverImageUrl) {
      loadedImageRef.current = null;
      loadedImageUrlRef.current = null;
    }
    ensureWenKaiLoaded(collectNoteFontSample(displayNote));
    renderCanvas();
  }, [displayNote, coverImageUrl, terminalMode, terminalPalette]);

  useEffect(() => {
    if (!coverImageUrl) {
      loadedImageRef.current = null;
      loadedImageUrlRef.current = null;
      return;
    }
    if (
      loadedImageUrlRef.current === coverImageUrl &&
      loadedImageRef.current
    ) {
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      if (cancelled) return;
      storeCachedCoverImage(coverImageUrl, image);
      loadedImageRef.current = image;
      loadedImageUrlRef.current = coverImageUrl;
      renderCanvasRef.current();
    };
    image.onerror = () => {
      if (cancelled) return;
      loadedImageRef.current = null;
      loadedImageUrlRef.current = null;
    };
    image.src = coverImageUrl;
    return () => {
      cancelled = true;
    };
  }, [coverImageUrl]);

  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts) return;
    let active = true;
    const onFontsDone = () => {
      if (!active) return;
      renderCanvasRef.current();
    };
    document.fonts.addEventListener?.("loadingdone", onFontsDone);
    void document.fonts.ready.then(onFontsDone);
    return () => {
      active = false;
      document.fonts.removeEventListener?.("loadingdone", onFontsDone);
    };
  }, []);

  return (
    <div
      className={`real-note-card-surface ${isIdCard ? "is-id-card" : ""} ${isBurned ? "is-burned" : ""} ${terminalMode ? "is-terminal" : ""} ${className}`.trim()}
      style={{ "--note-aspect": String(aspect) } as CSSProperties}
    >
      <canvas
        ref={canvasRef}
        width={canvasWidth}
        height={canvasHeight}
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
