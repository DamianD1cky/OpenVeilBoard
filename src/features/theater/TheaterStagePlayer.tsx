import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildMemorySeed,
  type CastMember,
  type DiceCardSpec,
  type PuppetSlot,
  type StageImpulseKind,
  type StagePropAsset,
  type TheaterMemoryEntry,
  type TheaterMemorySeed,
  type TheaterScript,
} from "./ir.ts";
import { computeStageState, type PuppetOnStage } from "./stageReducer.ts";
import {
  bakePaperCutoutDataUrl,
  getPresetPuppetSvgDataUrl,
} from "./cutoutBaker.ts";
import { ComicPaperSticker, getPresetPropSvgDataUrl } from "./StageArtwork.tsx";
import {
  StageAtmosphereLayer,
  THEATER_LIGHTING_META,
  THEATER_WEATHER_META,
  type OpenVeilBoardSceneBridge,
} from "./StageAtmosphereLayer.tsx";
import { playTheaterSfx } from "./theaterAudio.ts";
import type { BundleAsset } from "./zipBundle.ts";
import { TabletopCardLightLayer } from "../sheets/ui/TabletopCardLightLayer";
import { darkPaper, paperColor } from "../../domain/paperColors.js";
import "./theater.css";

export interface StageViewportLayout {
  originX: number;
  originY: number;
  fullW: number;
  fullH: number;
  viewLeft: number;
  viewTop: number;
  viewW: number;
  viewH: number;
  scale: number;
  directorActive: boolean;
}

export interface TheaterStagePlayerProps {
  script: TheaterScript;
  assets?: Map<string, BundleAsset>;
  memorySeed?: TheaterMemorySeed;
  skitIndex: number;
  beatIndex: number;
  onSeek: (skitIndex: number, beatIndex: number) => void;
  autoPlay?: boolean;
  onAutoPlayChange?: (playing: boolean) => void;
  onClose?: () => void;
  directorOpen?: boolean;
  onToggleDirector?: () => void;
  onEnterDirector?: () => void;
  qaOpen?: boolean;
  onQaOpenChange?: (open: boolean) => void;
  liveImpulse?: StageImpulseKind;
  liveImpulseNonce?: number;
  curtainFabricId?: string;
  sceneBridge?: OpenVeilBoardSceneBridge;
  hasLive3dTabletop?: boolean;
  exiting?: boolean;
  onStageReadyChange?: (ready: boolean) => void;
  stageLayout?: StageViewportLayout;
  selectedActorId?: string;
  onSelectActor?: (castId: string) => void;
  onMoveActorSlot?: (slot: PuppetSlot) => void;
  selectedPropId?: string;
  onSelectProp?: (propId: string) => void;
  onUpdatePropTransform?: (
    propId: string,
    patch: { xPct?: number; yPct?: number; scale?: number; rotation?: number },
  ) => void;
  onUpdateStickerTransform?: (
    castId: string,
    patch: {
      offsetX?: number;
      offsetY?: number;
      scale?: number;
      rotation?: number;
    },
  ) => void;
  selectedOocIndex?: number | null;
  onSelectOocNote?: (oocIndex: number) => void;
  onUpdateOocTransform?: (
    oocIndex: number,
    patch: { xPct?: number; yPct?: number; scale?: number; rotation?: number },
  ) => void;
  onImportZip?: () => void;
  onExportZip?: () => void;
  busyZip?: boolean;
}

const CURTAIN_CUE_LABELS: Record<"open" | "closed" | "slam" | "peek", string> = {
  open: "拉开幕布",
  closed: "合拢幕布",
  slam: "哐当急落",
  peek: "微留缝隙",
};

const SLOT_LEFT_PCT: Record<PuppetSlot, number> = {
  "far-left": 18,
  left: 31,
  center: 50,
  right: 69,
  "far-right": 82,
};

const BADGE_TEXT: Record<DiceCardSpec["badge"], string> = {
  crit: "大成功",
  success: "成功",
  fail: "失败",
  fumble: "大失败",
  neutral: "检定",
};

function searchMemoryEntries(
  seed: TheaterMemorySeed,
  query: string,
): TheaterMemoryEntry[] {
  const clean = query.trim().toLowerCase();
  if (!clean) {
    return seed.entries.slice(0, 4);
  }
  const tokens = clean.split(/[\s,，。？！?!]+/).filter(Boolean);
  const scored = seed.entries
    .map((entry) => {
      const haystack =
        `${entry.speakerName} ${entry.text} ${entry.skitTitle} ${entry.tags.join(" ")}`.toLowerCase();
      let score = 0;
      if (haystack.includes(clean)) score += 6;
      for (const token of tokens) {
        if (haystack.includes(token)) score += 2;
      }
      if (clean.includes("大失败") && entry.tags.includes("dice:fumble")) {
        score += 5;
      }
      if (clean.includes("大成功") && entry.tags.includes("dice:crit")) {
        score += 5;
      }
      if (clean.includes("暗骰") && entry.tags.includes("secret:gm_reveal")) {
        score += 5;
      }
      if (
        (clean.includes("场外") ||
          clean.includes("ooc") ||
          clean.includes("吐槽")) &&
        entry.layer === "ooc"
      ) {
        score += 4;
      }
      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 4).map((item) => item.entry);
}

function buildStorytellerReply(
  query: string,
  matches: TheaterMemoryEntry[],
): string {
  if (matches.length === 0) {
    return `“${query}”？翻遍了我这本发黄的剧场档案也没见着这茬——兴许是下一期才要踩的新坑吧。`;
  }
  const top = matches[0];
  if (top.tags.includes("dice:fumble")) {
    return `嘿，这事我记得门儿清！在《${top.skitTitle}》里，${top.speakerName} 可是实打实留了案底：“${top.text}”。点下面锚点我直接给你倒带！`;
  }
  if (top.tags.includes("secret:gm_reveal")) {
    return `嘘——这可是守秘人夹在剧本缝里的幕后彩蛋：“${top.text}”。要不要回放那一拍再瞧仔细点？`;
  }
  if (top.layer === "ooc") {
    return `哈哈，你是说那句场外名言吧？${top.speakerName} 当时拍着桌子喊：“${top.text}”。点下方卡片就能瞬间跳回去。`;
  }
  return `档案里记着呢——在《${top.skitTitle}》第 ${top.beatIndex + 1} 拍，${top.speakerName} 原话是：“${top.text}”。`;
}

function PuppetFigure({
  puppet,
  member,
  imageUrl,
  curtainSlammed,
  beatKey,
  directorInteractive = false,
  isSelected = false,
  stageScale = 1,
  onSelectActor,
  onUpdateStickerTransform,
}: {
  puppet: PuppetOnStage;
  member: CastMember;
  imageUrl: string;
  curtainSlammed: boolean;
  beatKey: string;
  directorInteractive?: boolean;
  isSelected?: boolean;
  stageScale?: number;
  onSelectActor?: (castId: string) => void;
  onUpdateStickerTransform?: (
    castId: string,
    patch: {
      offsetX?: number;
      offsetY?: number;
      scale?: number;
      rotation?: number;
    },
  ) => void;
}) {
  const leftPct = SLOT_LEFT_PCT[puppet.slot] ?? 50;
  const isFlipped = puppet.pose === "flip";
  const isPeekingOverCurtain = curtainSlammed && puppet.pose === "peek";

  const stickerOffsetX = puppet.stickerOffsetX ?? 0;
  const stickerOffsetY = puppet.stickerOffsetY ?? 0;
  const stickerScale = puppet.stickerScale ?? 1;
  const stickerRotation = puppet.stickerRotation ?? 0;

  const handleStickerPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!directorInteractive || !onUpdateStickerTransform) return;
    if ((event.target as HTMLElement).closest(".vt-resize-handle")) return;
    event.stopPropagation();
    event.preventDefault();
    onSelectActor?.(member.id);
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startX = stickerOffsetX;
    const startY = stickerOffsetY;
    const invScale = 1 / Math.max(0.15, stageScale);

    const onMove = (moveEvent: PointerEvent) => {
      const nextX = Math.round(
        Math.max(
          -220,
          Math.min(220, startX + (moveEvent.clientX - startClientX) * invScale),
        ),
      );
      const nextY = Math.round(
        Math.max(
          -180,
          Math.min(220, startY + (moveEvent.clientY - startClientY) * invScale),
        ),
      );
      onUpdateStickerTransform(member.id, { offsetX: nextX, offsetY: nextY });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleStickerResizeDown = (
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (!directorInteractive || !onUpdateStickerTransform) return;
    event.stopPropagation();
    event.preventDefault();
    onSelectActor?.(member.id);
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startScale = stickerScale;
    const invScale = 1 / Math.max(0.15, stageScale);

    const onMove = (moveEvent: PointerEvent) => {
      const delta =
        ((moveEvent.clientX - startClientX) +
          (moveEvent.clientY - startClientY)) *
        invScale *
        0.008;
      const nextScale = Number(
        Math.max(0.45, Math.min(2.2, startScale + delta)).toFixed(2),
      );
      onUpdateStickerTransform(member.id, { scale: nextScale });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const classes = [
    "vt-puppet-rig",
    `vt-enter-${puppet.enterStyle}`,
    `vt-pose-${puppet.pose}`,
    puppet.speaking ? "is-speaking" : "",
    puppet.dimmed ? "is-dimmed" : "",
    isPeekingOverCurtain ? "is-over-curtain" : "",
    directorInteractive ? "is-selectable" : "",
    isSelected ? "is-director-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      style={{
        left: `${leftPct}%`,
        ["--puppet-accent" as string]: member.accentColor,
      }}
      data-cast-id={member.id}
      data-pose={puppet.pose}
      onClick={
        directorInteractive && onSelectActor
          ? (event) => {
              event.stopPropagation();
              onSelectActor(member.id);
            }
          : undefined
      }
      title={directorInteractive ? `点击选中「${member.name}」进行调度` : undefined}
    >
      {puppet.sticker && (
        <div
          className={`vt-puppet-sticker-anchor ${
            directorInteractive ? "is-selectable" : ""
          } ${directorInteractive && isSelected ? "is-director-selected" : ""}`}
          key={`${beatKey}-${puppet.sticker}`}
          style={{
            transform: `translate(${stickerOffsetX}px, ${stickerOffsetY}px) scale(${stickerScale}) rotate(${stickerRotation}deg)`,
          }}
          onPointerDown={handleStickerPointerDown}
          onClick={(e) => {
            if (directorInteractive) e.stopPropagation();
          }}
          title={
            directorInteractive
              ? "按住拖拽自由调整贴纸位置，拖角可缩放"
              : undefined
          }
        >
          <ComicPaperSticker
            kind={puppet.sticker}
            label={puppet.stickerLabel}
          />
          {directorInteractive && isSelected && onUpdateStickerTransform && (
            <button
              type="button"
              className="vt-resize-handle vt-resize-handle-sm"
              aria-label="拖拽缩放贴纸"
              onPointerDown={handleStickerResizeDown}
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      )}

      <div className="vt-puppet-pivot">
        <div
          className={`vt-puppet-card-3d ${isFlipped ? "is-flipped" : ""} ${
            puppet.facing === "left" ? "face-left" : "face-right"
          }`}
        >
          <div className="vt-puppet-face vt-puppet-front">
            <img
              src={imageUrl}
              alt={member.name}
              className="vt-puppet-img"
              draggable={false}
            />
          </div>
          <div className="vt-puppet-face vt-puppet-back" aria-hidden="true">
            <div className="vt-cardboard-back">
              <div className="vt-back-dowel" />
              <div className="vt-masking-tape vt-tape-top" />
              <div className="vt-masking-tape vt-tape-bottom" />
              <span className="vt-back-stamp">{member.name} · NO.01</span>
            </div>
          </div>
        </div>
        <div className="vt-puppet-name-tag">{member.name}</div>
      </div>
    </div>
  );
}

export function TheaterStagePlayer({
  script,
  assets,
  memorySeed,
  skitIndex,
  beatIndex,
  onSeek,
  autoPlay: controlledAutoPlay,
  onAutoPlayChange,
  onClose,
  directorOpen = false,
  onToggleDirector,
  onEnterDirector,
  qaOpen: controlledQaOpen,
  onQaOpenChange,
  liveImpulse,
  liveImpulseNonce = 0,
  curtainFabricId = "velour_velvet",
  sceneBridge,
  hasLive3dTabletop = true,
  exiting = false,
  onStageReadyChange,
  stageLayout,
  selectedActorId,
  onSelectActor,
  onMoveActorSlot,
  selectedPropId,
  onSelectProp,
  onUpdatePropTransform,
  onUpdateStickerTransform,
  selectedOocIndex = null,
  onSelectOocNote,
  onUpdateOocTransform,
  onImportZip,
  onExportZip,
  busyZip = false,
}: TheaterStagePlayerProps) {
  const [internalAutoPlay, setInternalAutoPlay] = useState(false);
  const [internalQaOpen, setInternalQaOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [bakedUrls, setBakedUrls] = useState<Record<string, string>>({});
  const [bakedPropUrls, setBakedPropUrls] = useState<Record<string, string>>(
    {},
  );
  const [bakedStickerUrls, setBakedStickerUrls] = useState<
    Record<string, string>
  >({});
  const [qaQuery, setQaQuery] = useState("");
  const [qaSubmitted, setQaSubmitted] = useState<string>("");
  const lastPerformedBeatKeyRef = useRef<string>("");
  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const stageCanvasRef = useRef<HTMLDivElement | null>(null);
  const [beatImpulseNonce, setBeatImpulseNonce] = useState(0);
  const [activeImpulse, setActiveImpulse] = useState<
    StageImpulseKind | undefined
  >(undefined);

  const autoPlay = controlledAutoPlay ?? internalAutoPlay;
  const setAutoPlay = (next: boolean) => {
    if (onAutoPlayChange) onAutoPlayChange(next);
    else setInternalAutoPlay(next);
  };

  const qaOpen = controlledQaOpen ?? internalQaOpen;
  const setQaOpen = (next: boolean) => {
    if (onQaOpenChange) onQaOpenChange(next);
    else setInternalQaOpen(next);
  };

  const castMap = useMemo(
    () => new Map(script.cast.map((member) => [member.id, member])),
    [script.cast],
  );
  const propMap = useMemo(
    () =>
      new Map<string, StagePropAsset>(
        (script.props ?? []).map((prop) => [prop.id, prop]),
      ),
    [script.props],
  );
  const effectiveMemory = useMemo(
    () => memorySeed ?? buildMemorySeed(script),
    [memorySeed, script],
  );
  const snapshot = useMemo(
    () => computeStageState(script, skitIndex, beatIndex),
    [script, skitIndex, beatIndex],
  );

  // In Director Mode preview, NEVER close/slam the 3D curtains over the editing workspace!
  const isDirectorPreview = Boolean(directorOpen || stageLayout?.directorActive);
  const effectiveCurtain = isDirectorPreview ? "open" : snapshot.curtain;

  // Strict curtain-reveal gate: actors, dice, OOC notes, beat dialogue, beat SFX,
  // and auto-play countdown NEVER start until the 3D curtains have 100% finished opening!
  const curtainClosed =
    !isDirectorPreview &&
    (snapshot.curtain === "closed" || snapshot.curtain === "slam");
  const [curtainRevealed, setCurtainRevealed] = useState<boolean>(
    () => !curtainClosed,
  );
  const prevCurtainClosedRef = useRef<boolean>(curtainClosed);

  useEffect(() => {
    if (curtainClosed) {
      prevCurtainClosedRef.current = true;
      setCurtainRevealed(false);
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      prevCurtainClosedRef.current = false;
      setCurtainRevealed(true);
      return;
    }
    if (prevCurtainClosedRef.current || !curtainRevealed) {
      prevCurtainClosedRef.current = false;
      setCurtainRevealed(false);
      // Matches TheaterCurtains3D's 880ms horizontal draw-open duration + settle margin
      const timer = window.setTimeout(() => {
        setCurtainRevealed(true);
      }, 920);
      return () => window.clearTimeout(timer);
    }
  }, [curtainClosed, curtainRevealed]);

  const stageReady = !curtainClosed && curtainRevealed && !exiting;
  const curtainOpening = !curtainClosed && !curtainRevealed && !exiting;

  useEffect(() => {
    onStageReadyChange?.(stageReady);
  }, [stageReady, onStageReadyChange]);

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];

    const bakeAll = async () => {
      const resolved: Record<string, string> = {};
      for (const member of script.cast) {
        const asset =
          member.portraitAsset && assets
            ? assets.get(member.portraitAsset)
            : undefined;
        if (asset) {
          const blob = new Blob([asset.bytes as unknown as BlobPart], {
            type: asset.mime,
          });
          const rawUrl = URL.createObjectURL(blob);
          objectUrls.push(rawUrl);
          try {
            resolved[member.id] = await bakePaperCutoutDataUrl(
              rawUrl,
              member.portraitStyle,
            );
          } catch {
            resolved[member.id] = rawUrl;
          }
        } else {
          resolved[member.id] = getPresetPuppetSvgDataUrl(member);
        }
      }
      if (!cancelled) {
        setBakedUrls(resolved);
      }
    };

    void bakeAll();
    return () => {
      cancelled = true;
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [script.cast, assets]);

  // Bake user-imported & preset prop artwork (supports raw transparent PNG, white cutout, or polaroid)
  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];

    const bakeProps = async () => {
      const resolved: Record<string, string> = {};
      for (const prop of script.props ?? []) {
        const asset =
          prop.imageAsset && assets ? assets.get(prop.imageAsset) : undefined;
        if (asset) {
          const blob = new Blob([asset.bytes as unknown as BlobPart], {
            type: asset.mime,
          });
          const rawUrl = URL.createObjectURL(blob);
          objectUrls.push(rawUrl);
          if (prop.style === "raw") {
            resolved[prop.id] = rawUrl;
          } else {
            try {
              resolved[prop.id] = await bakePaperCutoutDataUrl(
                rawUrl,
                prop.style,
              );
            } catch {
              resolved[prop.id] = rawUrl;
            }
          }
        } else {
          resolved[prop.id] = getPresetPropSvgDataUrl(
            prop.presetIcon ?? "key",
            prop.name,
          );
        }
      }
      if (!cancelled) {
        setBakedPropUrls(resolved);
      }
    };

    void bakeProps();
    return () => {
      cancelled = true;
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [script.props, assets]);

  // Bake user-uploaded custom sticker avatars attached to OOC tabletop notes
  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];

    const stickerPaths = new Set<string>();
    for (const skit of script.skits) {
      for (const beat of skit.beats) {
        for (const action of beat.actions) {
          if (action.type === "ooc" && action.avatarAsset) {
            stickerPaths.add(action.avatarAsset);
          }
        }
      }
    }

    if (stickerPaths.size === 0 || !assets) {
      setBakedStickerUrls({});
      return;
    }

    const bakeStickers = async () => {
      const resolved: Record<string, string> = {};
      for (const path of stickerPaths) {
        const asset = assets.get(path);
        if (!asset) continue;
        const blob = new Blob([asset.bytes as unknown as BlobPart], {
          type: asset.mime,
        });
        const rawUrl = URL.createObjectURL(blob);
        objectUrls.push(rawUrl);
        try {
          resolved[path] = await bakePaperCutoutDataUrl(rawUrl, "cutout");
        } catch {
          resolved[path] = rawUrl;
        }
      }
      if (!cancelled) {
        setBakedStickerUrls(resolved);
      }
    };

    void bakeStickers();
    return () => {
      cancelled = true;
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [script.skits, assets]);

  const beatKey = `${snapshot.skitIndex}:${snapshot.beatIndex}`;
  useEffect(() => {
    if (!stageReady) return;
    if (lastPerformedBeatKeyRef.current === beatKey) return;
    lastPerformedBeatKeyRef.current = beatKey;
    for (const sfx of snapshot.pendingSfx) {
      if (sfx === "curtain") continue;
      playTheaterSfx(sfx, muted);
    }
    if (snapshot.impulse) {
      setActiveImpulse(snapshot.impulse);
      setBeatImpulseNonce((prev) => prev + 1);
    }
  }, [stageReady, beatKey, snapshot.pendingSfx, snapshot.impulse, muted]);

  useEffect(() => {
    if (snapshot.curtain === "slam" && !isDirectorPreview) {
      playTheaterSfx("slam", muted);
    }
  }, [snapshot.curtain, beatKey, muted, isDirectorPreview]);

  useEffect(() => {
    if (!liveImpulse || liveImpulseNonce <= 0) return;
    setActiveImpulse(liveImpulse);
    setBeatImpulseNonce((prev) => prev + 1);
    if (liveImpulse === "thunder") playTheaterSfx("thunder", muted);
    else playTheaterSfx("slam", muted);
  }, [liveImpulse, liveImpulseNonce, muted]);

  const isAtFinalEnd =
    snapshot.skitIndex >= script.skits.length - 1 &&
    snapshot.beatIndex >= snapshot.totalBeats - 1;

  const goNext = (fromAutoPlay = false) => {
    if (curtainOpening || exiting) return;
    if (snapshot.beatIndex < snapshot.totalBeats - 1) {
      if (curtainClosed) {
        playTheaterSfx("curtain", muted);
      }
      onSeek(snapshot.skitIndex, snapshot.beatIndex + 1);
      return;
    }
    if (snapshot.skitIndex < script.skits.length - 1) {
      if (isDirectorPreview || (curtainClosed && !fromAutoPlay)) {
        // In Director preview (or when clicking a closed curtain at skit end),
        // jump straight into Beat 0 of the next skit without closing curtains!
        if (!isDirectorPreview) {
          playTheaterSfx("curtain", muted);
        }
        onSeek(snapshot.skitIndex + 1, 0);
      } else {
        onSeek(snapshot.skitIndex + 1, -1);
      }
      return;
    }
    setAutoPlay(false);
    if (!fromAutoPlay) {
      if (onClose) {
        onClose();
      } else if (curtainClosed) {
        playTheaterSfx("curtain", muted);
        onSeek(0, 0);
      }
    }
  };

  const goPrev = () => {
    if (curtainOpening || exiting) return;
    if (snapshot.beatIndex > -1) {
      onSeek(snapshot.skitIndex, snapshot.beatIndex - 1);
      return;
    }
    if (snapshot.skitIndex > 0) {
      const prevSkit = script.skits[snapshot.skitIndex - 1];
      onSeek(snapshot.skitIndex - 1, prevSkit.beats.length - 1);
    }
  };

  useEffect(() => {
    if (!autoPlay) return;
    // Pause auto-play countdown strictly while the curtains are still opening
    if (curtainOpening || exiting) return;
    const delay =
      snapshot.beatIndex < 0
        ? 2400
        : (snapshot.currentBeat?.autoAdvanceMs ?? 3600);
    const timer = window.setTimeout(() => {
      goNext(true);
    }, delay);
    return () => window.clearTimeout(timer);
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "Enter" && curtainClosed && !exiting) {
        event.preventDefault();
        goNext();
      } else if (event.key === "Escape" && curtainClosed && !exiting && onClose) {
        event.preventDefault();
        onClose();
      } else if (event.key === " ") {
        event.preventDefault();
        if (curtainClosed && !exiting) {
          goNext();
        } else {
          setAutoPlay(!autoPlay);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const speaker = snapshot.currentBeat?.speakerId
    ? castMap.get(snapshot.currentBeat.speakerId)
    : undefined;
  const storytellerMember =
    castMap.get(script.storytellerId) ??
    script.cast.find((member) => member.role === "storyteller") ??
    script.cast[0];
  const storytellerImg =
    bakedUrls[storytellerMember.id] ??
    getPresetPuppetSvgDataUrl(storytellerMember);

  const qaMatches = useMemo(
    () => searchMemoryEntries(effectiveMemory, qaSubmitted || qaQuery),
    [effectiveMemory, qaSubmitted, qaQuery],
  );
  const qaReply = useMemo(
    () =>
      qaSubmitted
        ? buildStorytellerReply(qaSubmitted, qaMatches)
        : "想翻哪段团史名场面？问我「踹门」「大失败」「理智」或「暗骰」，我直接帮你倒带。",
    [qaSubmitted, qaMatches],
  );

  const useNative3dCurtains = Boolean(
    hasLive3dTabletop && sceneBridge?.setTheaterCurtains,
  );
  // Real 3D WebGPU engraved tabletop dialogue stamp (identical PAINT_WEAR_WGSL craft
  // as SurfaceEventClock3D) is active during full screening mode; in Director Mode,
  // the scaled viewfinder renders a matching engraved silkscreen preview instead!
  const useNative3dDialogue = Boolean(
    hasLive3dTabletop &&
      sceneBridge?.setTheaterDialogue &&
      !stageLayout?.directorActive,
  );
  // Subtle natural velvet breath only (no exaggerated fake wind flapping)
  const curtainWind =
    snapshot.atmosphere.weather === "storm"
      ? 0.24 * snapshot.atmosphere.intensity
      : 0.06;

  useEffect(() => {
    if (!useNative3dCurtains) return;
    sceneBridge?.setTheaterCurtains?.({
      active: true,
      curtain: effectiveCurtain,
      wind: curtainWind,
      fabricId: curtainFabricId,
    });
  }, [
    useNative3dCurtains,
    sceneBridge,
    effectiveCurtain,
    curtainWind,
    curtainFabricId,
  ]);

  const speakingPuppet = snapshot.currentBeat?.speakerId
    ? snapshot.puppets.find(
        (puppet) => puppet.castId === snapshot.currentBeat?.speakerId,
      )
    : undefined;
  const speakerSlotPct = speakingPuppet
    ? (SLOT_LEFT_PCT[speakingPuppet.slot] ?? 50)
    : undefined;

  useEffect(() => {
    if (!sceneBridge?.setTheaterDialogue) return;
    if (!stageReady || !useNative3dDialogue) {
      sceneBridge.setTheaterDialogue(null);
      return;
    }
    sceneBridge.setTheaterDialogue({
      visible: true,
      speaker: speaker?.name,
      title: speaker?.title,
      text: snapshot.currentBeat?.text || "（舞台演出中）",
      timestamp: snapshot.currentBeat?.sourceRef?.timestamp,
      layer: snapshot.currentBeat?.layer,
      beatNum: Math.max(1, snapshot.beatIndex + 1),
      totalBeats: snapshot.totalBeats,
      speakerSlotPct,
    });
  }, [
    sceneBridge,
    stageReady,
    useNative3dDialogue,
    speaker?.name,
    speaker?.title,
    snapshot.currentBeat?.text,
    snapshot.currentBeat?.sourceRef?.timestamp,
    snapshot.currentBeat?.layer,
    snapshot.beatIndex,
    snapshot.totalBeats,
    speakerSlotPct,
  ]);

  const curtainClass = `vt-curtains vt-curtain-${effectiveCurtain}`;
  const lightingLabel =
    THEATER_LIGHTING_META.find(
      (item) => item.id === snapshot.atmosphere.lightingPreset,
    )?.label ?? snapshot.atmosphere.lightingPreset;
  const weatherMeta = THEATER_WEATHER_META.find(
    (item) => item.id === snapshot.atmosphere.weather,
  );
  const weatherLabel = weatherMeta && weatherMeta.id !== "none" ? weatherMeta.label : "";

  return (
    <div
      ref={stageViewportRef}
      className={`vt-tabletop-viewport vt-weather-${snapshot.atmosphere.weather} vt-light-${snapshot.atmosphere.lightingPreset} ${
        directorOpen && stageReady ? "has-director" : ""
      } ${curtainClosed ? "is-curtain-closed" : ""} ${
        hasLive3dTabletop ? "is-live-3d" : "is-fallback-2d"
      }`}
      aria-label={
        curtainClosed
          ? isAtFinalEnd
            ? "点击红幕返回台面"
            : "点击红幕进入剧场"
          : undefined
      }
      onClick={(event) => {
        if (exiting || curtainOpening) return;
        if (
          (event.target as HTMLElement).closest(
            "button, input, textarea, select, form, .vt-storyteller-popover, .vt-bottom-dock, .vt-topbar, .vt-puppet-rig.is-selectable, .vt-prop-item.is-selectable, .vt-ooc-note.is-selectable, .vt-puppet-sticker-anchor.is-selectable, .vt-resize-handle, .vt-slot-guides",
          )
        ) {
          return;
        }
        if (stageLayout?.directorActive) {
          return;
        }
        goNext();
      }}
    >
      {/* Top Silkscreen Bar — strictly embedded inside tabletop felt, NEVER shown on closed/moving curtains */}
      {stageReady && (
        <header className="vt-topbar" aria-label="台面剧场控制条">
          <div className="vt-topbar-left">
            {onClose && (
              <button
                type="button"
                className="vt-silk-btn vt-silk-back"
                onClick={onClose}
              >
                ← 返回台面
              </button>
            )}
            <span className="vt-topbar-divider" aria-hidden="true" />
            <div className="vt-skit-tabs" role="tablist" aria-label="幕间短剧列表">
              {script.skits.map((skit, idx) => (
                <button
                  key={skit.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === snapshot.skitIndex}
                  className={`vt-skit-tab ${idx === snapshot.skitIndex ? "is-active" : ""}`}
                  onClick={() => {
                    setAutoPlay(false);
                    onSeek(idx, isDirectorPreview ? 0 : -1);
                  }}
                >
                  <span className="vt-skit-tab-tag">{skit.chapterTag}</span>
                  <span className="vt-skit-tab-title">{skit.title}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="vt-topbar-right">
            <span className="vt-atmosphere-tag">
              {weatherLabel ? `${lightingLabel} · ${weatherLabel}` : lightingLabel}
            </span>
            <button
              type="button"
              className={`vt-silk-btn ${muted ? "is-muted" : ""}`}
              onClick={() => setMuted((prev) => !prev)}
              title={muted ? "开启剧场音效" : "静音剧场音效"}
            >
              {muted ? "静音" : "声效"}
            </button>
            <button
              type="button"
              className={`vt-silk-btn ${qaOpen ? "is-active" : ""}`}
              aria-expanded={qaOpen}
              onClick={() => {
                setAutoPlay(false);
                setQaOpen(!qaOpen);
              }}
              title="向幕边说书人检索名场面并跳拍"
            >
              说书人
            </button>
            {onImportZip && (
              <button
                type="button"
                className="vt-silk-btn"
                disabled={busyZip}
                onClick={onImportZip}
                title="导入 .veilplay.zip 剧场包"
              >
                导入
              </button>
            )}
            {onExportZip && (
              <button
                type="button"
                className="vt-silk-btn"
                disabled={busyZip}
                onClick={onExportZip}
                title="导出完整 .veilplay.zip 剧场包"
              >
                {busyZip ? "打包中…" : "导出"}
              </button>
            )}
            {onToggleDirector && (
              <button
                type="button"
                className={`vt-silk-btn vt-silk-director ${directorOpen ? "is-active" : ""}`}
                aria-expanded={directorOpen}
                onClick={onToggleDirector}
                title="打开或收起轻量化导演编排抽屉"
              >
                {directorOpen ? "收起导演台" : "导演台"}
              </button>
            )}
          </div>
        </header>
      )}

      {/* Native 3D tabletop lighting & atmosphere bridge (always mounted, renders null) */}
      <StageAtmosphereLayer
        atmosphere={snapshot.atmosphere}
        impulse={activeImpulse}
        impulseNonce={beatImpulseNonce}
        stageRef={stageViewportRef}
        sceneBridge={sceneBridge}
        live3dTabletop={hasLive3dTabletop}
      />

      {/* Aspect-Locked Proportional Stage Area + Silkscreen Director Viewfinder Frame */}
      {stageReady && (
        <div
          className={`vt-stage-frame-box ${
            stageLayout?.directorActive ? "is-director-framed" : ""
          }`}
          style={
            stageLayout
              ? {
                  left: `${stageLayout.viewLeft}px`,
                  top: `${stageLayout.viewTop}px`,
                  width: `${stageLayout.viewW}px`,
                  height: `${stageLayout.viewH}px`,
                }
              : undefined
          }
        >
          {/* Silkscreen Viewfinder Crop Frame shown around actual performance area when Director is open */}
          {stageLayout?.directorActive && (
            <div className="vt-viewfinder-overlay" aria-hidden="true">
              <span className="vt-vf-corner vt-vf-tl" />
              <span className="vt-vf-corner vt-vf-tr" />
              <span className="vt-vf-corner vt-vf-bl" />
              <span className="vt-vf-corner vt-vf-br" />
              <span className="vt-vf-label">
                演出安全区 · {stageLayout.fullW}×{stageLayout.fullH} ·{" "}
                {Math.round(stageLayout.scale * 100)}%
              </span>
              {snapshot.curtain !== "open" && (
                <span className="vt-vf-curtain-cue">
                  ▣ 幕布指令：{CURTAIN_CUE_LABELS[snapshot.curtain]}（试映已免遮挡）
                </span>
              )}
            </div>
          )}

          {/* Interactive 5-Slot Stage Floor Guides in Director Mode (click a slot to move selected actor!) */}
          {stageLayout?.directorActive && onMoveActorSlot && (
            <div className="vt-slot-guides" aria-label="舞台五站位快捷定位">
              {(
                [
                  ["far-left", "极左"],
                  ["left", "左"],
                  ["center", "中"],
                  ["right", "右"],
                  ["far-right", "极右"],
                ] as const
              ).map(([slot, label]) => (
                <button
                  key={slot}
                  type="button"
                  className="vt-slot-guide-dot"
                  style={{ left: `${SLOT_LEFT_PCT[slot]}%` }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onMoveActorSlot(slot);
                  }}
                  title={`将当前选中角色移至「${label}」站位`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* WYSIWYG 1:1 Aspect-Ratio-Locked Stage Canvas scaled uniformly by stageLayout.scale */}
          <div
            ref={stageCanvasRef}
            className="vt-stage-canvas"
            style={
              stageLayout
                ? {
                    width: `${stageLayout.fullW}px`,
                    height: `${stageLayout.fullH}px`,
                    transform:
                      stageLayout.scale < 0.999
                        ? `scale(${stageLayout.scale})`
                        : "none",
                  }
                : undefined
            }
          >
            <div className="vt-stage-camera">
              <div className="vt-puppets-layer">
                {snapshot.puppets.map((puppet) => {
                  const member = castMap.get(puppet.castId);
                  if (!member) return null;
                  const imageUrl =
                    bakedUrls[member.id] ?? getPresetPuppetSvgDataUrl(member);
                  return (
                    <PuppetFigure
                      key={member.id}
                      puppet={puppet}
                      member={member}
                      imageUrl={imageUrl}
                      curtainSlammed={false}
                      beatKey={beatKey}
                      directorInteractive={Boolean(stageLayout?.directorActive)}
                      isSelected={
                        Boolean(stageLayout?.directorActive) &&
                        selectedActorId === member.id
                      }
                      stageScale={stageLayout?.scale ?? 1}
                      onSelectActor={onSelectActor}
                      onUpdateStickerTransform={onUpdateStickerTransform}
                    />
                  );
                })}
              </div>

              {/* Custom & Preset Tabletop Props placed on stage (free drag & corner resize in Director Mode!) */}
              {snapshot.propsOnStage.length > 0 && (
                <div className="vt-props-layer">
                  {snapshot.propsOnStage.map((placed) => {
                    const propAsset = propMap.get(placed.propId);
                    if (!propAsset) return null;
                    const propImg =
                      bakedPropUrls[propAsset.id] ??
                      getPresetPropSvgDataUrl(
                        propAsset.presetIcon ?? "key",
                        propAsset.name,
                      );
                    const leftPct =
                      placed.xPct ?? (SLOT_LEFT_PCT[placed.slot] ?? 50);
                    const hasFreeY = placed.yPct != null;
                    const isPropSelected =
                      Boolean(stageLayout?.directorActive) &&
                      selectedPropId === propAsset.id;

                    const handlePropPointerDown = (
                      event: React.PointerEvent<HTMLDivElement>,
                    ) => {
                      if (
                        !stageLayout?.directorActive ||
                        !onUpdatePropTransform
                      ) {
                        return;
                      }
                      if (
                        (event.target as HTMLElement).closest(
                          ".vt-resize-handle",
                        )
                      ) {
                        return;
                      }
                      event.stopPropagation();
                      event.preventDefault();
                      onSelectProp?.(propAsset.id);

                      const startClientX = event.clientX;
                      const startClientY = event.clientY;
                      const startXPct = leftPct;
                      let startYPct = placed.yPct ?? 56;
                      if (placed.yPct == null && stageCanvasRef.current) {
                        const canvasRect =
                          stageCanvasRef.current.getBoundingClientRect();
                        const itemRect =
                          event.currentTarget.getBoundingClientRect();
                        const centerY = itemRect.top + itemRect.height * 0.5;
                        startYPct = Number(
                          Math.max(
                            6,
                            Math.min(
                              88,
                              ((centerY - canvasRect.top) /
                                Math.max(1, canvasRect.height)) *
                                100,
                            ),
                          ).toFixed(1),
                        );
                      }
                      const invScale = 1 / Math.max(0.15, stageLayout.scale);
                      const fullW = Math.max(200, stageLayout.fullW);
                      const fullH = Math.max(160, stageLayout.fullH);

                      const onMove = (moveEvent: PointerEvent) => {
                        const dxPct =
                          (((moveEvent.clientX - startClientX) * invScale) /
                            fullW) *
                          100;
                        const dyPct =
                          (((moveEvent.clientY - startClientY) * invScale) /
                            fullH) *
                          100;
                        onUpdatePropTransform(propAsset.id, {
                          xPct: Number(
                            Math.max(
                              3,
                              Math.min(97, startXPct + dxPct),
                            ).toFixed(1),
                          ),
                          yPct: Number(
                            Math.max(
                              4,
                              Math.min(90, startYPct + dyPct),
                            ).toFixed(1),
                          ),
                        });
                      };
                      const onUp = () => {
                        window.removeEventListener("pointermove", onMove);
                        window.removeEventListener("pointerup", onUp);
                      };
                      window.addEventListener("pointermove", onMove);
                      window.addEventListener("pointerup", onUp);
                    };

                    const handlePropResizeDown = (
                      event: React.PointerEvent<HTMLButtonElement>,
                    ) => {
                      if (
                        !stageLayout?.directorActive ||
                        !onUpdatePropTransform
                      ) {
                        return;
                      }
                      event.stopPropagation();
                      event.preventDefault();
                      onSelectProp?.(propAsset.id);
                      const startClientX = event.clientX;
                      const startClientY = event.clientY;
                      const startScale = placed.scale;
                      const invScale = 1 / Math.max(0.15, stageLayout.scale);

                      const onMove = (moveEvent: PointerEvent) => {
                        const delta =
                          ((moveEvent.clientX - startClientX) +
                            (moveEvent.clientY - startClientY)) *
                          invScale *
                          0.007;
                        onUpdatePropTransform(propAsset.id, {
                          scale: Number(
                            Math.max(
                              0.4,
                              Math.min(2.4, startScale + delta),
                            ).toFixed(2),
                          ),
                        });
                      };
                      const onUp = () => {
                        window.removeEventListener("pointermove", onMove);
                        window.removeEventListener("pointerup", onUp);
                      };
                      window.addEventListener("pointermove", onMove);
                      window.addEventListener("pointerup", onUp);
                    };

                    return (
                      <div
                        key={propAsset.id}
                        className={`vt-prop-item vt-prop-layer-${placed.layer} ${
                          hasFreeY ? "has-free-pos" : ""
                        } ${
                          stageLayout?.directorActive ? "is-selectable" : ""
                        } ${isPropSelected ? "is-director-selected" : ""}`}
                        style={{
                          left: `${leftPct}%`,
                          ...(hasFreeY
                            ? {
                                top: `${placed.yPct}%`,
                                bottom: "auto",
                                transform: `translate(-50%, -50%) scale(${placed.scale}) rotate(${placed.rotation}deg)`,
                              }
                            : {
                                transform: `translateX(-50%) scale(${placed.scale}) rotate(${placed.rotation}deg)`,
                              }),
                        }}
                        onPointerDown={handlePropPointerDown}
                        onClick={
                          stageLayout?.directorActive && onSelectProp
                            ? (event) => {
                                event.stopPropagation();
                                onSelectProp(propAsset.id);
                              }
                            : undefined
                        }
                        title={
                          stageLayout?.directorActive
                            ? `按住拖拽移动道具「${propAsset.name}」，拖角可缩放`
                            : propAsset.name
                        }
                      >
                        <img
                          src={propImg}
                          alt={propAsset.name}
                          className={`vt-prop-img ${propAsset.style === "raw" ? "is-raw" : ""}`}
                          draggable={false}
                        />
                        {isPropSelected && onUpdatePropTransform && (
                          <button
                            type="button"
                            className="vt-resize-handle"
                            aria-label="拖拽缩放道具"
                            onPointerDown={handlePropResizeDown}
                            onClick={(e) => e.stopPropagation()}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Foreground Dice Cards — strictly shown after curtain reveals, no sticks */}
            {snapshot.activeDiceCards.length > 0 && (
              <div className="vt-dice-pit" key={`dice-${beatKey}`}>
                {snapshot.groupCheckTitle && (
                  <div className="vt-group-check-banner">
                    {snapshot.groupCheckTitle}
                  </div>
                )}
                <div className="vt-dice-cards-row">
                  {snapshot.activeDiceCards.map((card, idx) => {
                    const actor = castMap.get(card.actorId);
                    return (
                      <div
                        key={`${card.actorId}-${idx}`}
                        className={`vt-dice-stick-card vt-dice-${card.badge}`}
                        style={{ animationDelay: `${idx * 90}ms` }}
                      >
                        <div className="vt-dice-paper">
                          <TabletopCardLightLayer />
                          {card.hiddenSpoiler && (
                            <span className="vt-spoiler-ribbon">幕后暗骰彩蛋</span>
                          )}
                          <div className="vt-dice-meta">
                            <span>{actor?.name ?? card.actorId}</span>
                            <span>{card.notation}</span>
                          </div>
                          <div className="vt-dice-skill">{card.skill}</div>
                          <div className="vt-dice-total">{card.total}</div>
                          <div className={`vt-dice-seal vt-seal-${card.badge}`}>
                            {BADGE_TEXT[card.badge]}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* OOC Tabletop Sticky Notes — Authentic OpenVeilBoard cardstock paper,
                brass pin, live skylight sheen, free drag/resize, & custom user sticker avatar */}
            {snapshot.oocNotes.length > 0 && (
              <div className="vt-ooc-layer" aria-label="场外吐槽便签">
                {snapshot.oocNotes.map((note, idx) => {
                  const noteLeftPct = note.xPct ?? 3.5 + idx * 3.5;
                  const noteTopPct = note.yPct ?? 5 + idx * 17;
                  const resolvedHex = paperColor(note.paperColor);
                  const isDarkNote = darkPaper(note.paperColor);
                  const isNoteSelected =
                    Boolean(stageLayout?.directorActive) &&
                    selectedOocIndex === note.oocIndex;
                  const avatarMember = note.avatarCastId
                    ? castMap.get(note.avatarCastId)
                    : undefined;
                  const avatarUrl = note.avatarAsset
                    ? bakedStickerUrls[note.avatarAsset]
                    : avatarMember
                      ? (bakedUrls[avatarMember.id] ??
                        getPresetPuppetSvgDataUrl(avatarMember))
                      : undefined;

                  const handleNotePointerDown = (
                    event: React.PointerEvent<HTMLDivElement>,
                  ) => {
                    if (
                      !stageLayout?.directorActive ||
                      !onUpdateOocTransform
                    ) {
                      return;
                    }
                    if (
                      (event.target as HTMLElement).closest(".vt-resize-handle")
                    ) {
                      return;
                    }
                    event.stopPropagation();
                    event.preventDefault();
                    onSelectOocNote?.(note.oocIndex);

                    const startClientX = event.clientX;
                    const startClientY = event.clientY;
                    const startX = noteLeftPct;
                    const startY = noteTopPct;
                    const invScale = 1 / Math.max(0.15, stageLayout.scale);
                    const fullW = Math.max(200, stageLayout.fullW);
                    const fullH = Math.max(160, stageLayout.fullH);

                    const onMove = (moveEvent: PointerEvent) => {
                      const dxPct =
                        (((moveEvent.clientX - startClientX) * invScale) /
                          fullW) *
                        100;
                      const dyPct =
                        (((moveEvent.clientY - startClientY) * invScale) /
                          fullH) *
                        100;
                      onUpdateOocTransform(note.oocIndex, {
                        xPct: Number(
                          Math.max(2, Math.min(92, startX + dxPct)).toFixed(1),
                        ),
                        yPct: Number(
                          Math.max(2, Math.min(82, startY + dyPct)).toFixed(1),
                        ),
                      });
                    };
                    const onUp = () => {
                      window.removeEventListener("pointermove", onMove);
                      window.removeEventListener("pointerup", onUp);
                    };
                    window.addEventListener("pointermove", onMove);
                    window.addEventListener("pointerup", onUp);
                  };

                  const handleNoteResizeDown = (
                    event: React.PointerEvent<HTMLButtonElement>,
                  ) => {
                    if (
                      !stageLayout?.directorActive ||
                      !onUpdateOocTransform
                    ) {
                      return;
                    }
                    event.stopPropagation();
                    event.preventDefault();
                    onSelectOocNote?.(note.oocIndex);

                    const startClientX = event.clientX;
                    const startClientY = event.clientY;
                    const startScale = note.scale;
                    const invScale = 1 / Math.max(0.15, stageLayout.scale);

                    const onMove = (moveEvent: PointerEvent) => {
                      const delta =
                        ((moveEvent.clientX - startClientX) +
                          (moveEvent.clientY - startClientY)) *
                        invScale *
                        0.006;
                      onUpdateOocTransform(note.oocIndex, {
                        scale: Number(
                          Math.max(
                            0.55,
                            Math.min(2.2, startScale + delta),
                          ).toFixed(2),
                        ),
                      });
                    };
                    const onUp = () => {
                      window.removeEventListener("pointermove", onMove);
                      window.removeEventListener("pointerup", onUp);
                    };
                    window.addEventListener("pointermove", onMove);
                    window.addEventListener("pointerup", onUp);
                  };

                  return (
                    <div
                      key={note.id}
                      className={`vt-ooc-note ${
                        isDarkNote ? "is-dark-paper" : ""
                      } ${avatarUrl ? "has-avatar" : ""} ${
                        stageLayout?.directorActive ? "is-selectable" : ""
                      } ${isNoteSelected ? "is-director-selected" : ""}`}
                      style={
                        {
                          left: `${noteLeftPct}%`,
                          top: `${noteTopPct}%`,
                          transform: `scale(${note.scale}) rotate(${note.rotation}deg)`,
                          ["--ooc-paper" as string]: resolvedHex,
                        } as React.CSSProperties
                      }
                      onPointerDown={handleNotePointerDown}
                      onClick={(event) => {
                        if (!stageLayout?.directorActive) return;
                        event.stopPropagation();
                        onSelectOocNote?.(note.oocIndex);
                      }}
                      title={
                        stageLayout?.directorActive
                          ? "按住拖拽自由摆放便签，拖右下角可自由缩放"
                          : undefined
                      }
                    >
                      <TabletopCardLightLayer />
                      <span className="vt-ooc-pin" aria-hidden="true" />
                      {avatarUrl && (
                        <img
                          src={avatarUrl}
                          alt={note.author}
                          className="vt-ooc-avatar-sticker"
                          draggable={false}
                        />
                      )}
                      <div className="vt-ooc-header">
                        <strong className="vt-ooc-author">{note.author}</strong>
                        <span className="vt-ooc-badge">OOC</span>
                      </div>
                      <p className="vt-ooc-body">{note.text}</p>
                      {isNoteSelected && onUpdateOocTransform && (
                        <button
                          type="button"
                          className="vt-resize-handle"
                          aria-label="拖拽缩放便签"
                          onPointerDown={handleNoteResizeDown}
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Lightweight Silkscreen Storyteller Aside when speaking */}
            {snapshot.storyteller.active && !snapshot.titleCardVisible && !qaOpen && (
              <button
                type="button"
                className="vt-storyteller-aside"
                onClick={() => {
                  setAutoPlay(false);
                  setQaOpen(true);
                }}
                title="点击向说书人检索往期名场面"
              >
                <img
                  src={storytellerImg}
                  alt={storytellerMember.name}
                  className="vt-storyteller-mini-avatar"
                  draggable={false}
                />
                <div className="vt-storyteller-aside-body">
                  <span className="vt-storyteller-aside-name">
                    幕边说书人 · {storytellerMember.name}
                  </span>
                  <p className="vt-storyteller-aside-text">
                    {snapshot.storyteller.text}
                  </p>
                </div>
              </button>
            )}

            {/* Engraved Event-Clock-Style Dialogue Preview (shown inside Director Viewfinder or 2D fallback;
                in live 3D screening mode, TheaterDialogueStamp3D engraves this directly into the 3D felt!) */}
            <footer
              className={`vt-bottom-dock ${
                stageLayout?.directorActive ? "is-preview-only" : ""
              } ${useNative3dDialogue ? "is-transport-only" : "is-engraved-stamp"}`}
              aria-label="台词与放映控制"
            >
              {!useNative3dDialogue && (
                <div
                  className={`vt-engraved-block ${
                    speakerSlotPct != null ? "has-speaker-pointer" : ""
                  }`}
                  style={
                    speakerSlotPct != null
                      ? ({
                          ["--vt-pointer-left" as string]: `${Math.max(8, Math.min(92, speakerSlotPct))}%`,
                        } as React.CSSProperties)
                      : undefined
                  }
                >
                  {speakerSlotPct != null && (
                    <span
                      className="vt-engraved-pointer"
                      aria-hidden="true"
                    />
                  )}
                  <div className="vt-dialogue-head">
                    {speaker ? (
                      <span className="vt-speaker-badge">
                        <span className="vt-speaker-mark" aria-hidden="true">◆</span>
                        {speaker.name}
                        {speaker.title ? ` · ${speaker.title}` : ""}
                      </span>
                    ) : (
                      <span className="vt-speaker-badge vt-badge-narration">
                        ◆ 舞台旁白
                      </span>
                    )}

                    {snapshot.currentBeat?.layer === "ooc" && (
                      <span className="vt-layer-chip vt-chip-ooc">场外 OOC</span>
                    )}
                    {snapshot.currentBeat?.sourceRef?.timestamp && (
                      <span className="vt-source-chip">
                        {snapshot.currentBeat.sourceRef.timestamp}
                      </span>
                    )}
                    <span className="vt-beat-counter">
                      {String(Math.max(1, snapshot.beatIndex + 1)).padStart(2, "0")} /{" "}
                      {String(snapshot.totalBeats).padStart(2, "0")}
                    </span>
                  </div>

                  <p className="vt-dialogue-text">
                    {snapshot.currentBeat?.text || "（舞台演出中）"}
                  </p>
                </div>
              )}

              {!stageLayout?.directorActive && (
                <div className="vt-transport-row">
                  <div className="vt-transport-buttons">
                    <button
                      type="button"
                      className="vt-ctrl-btn"
                      onClick={() => {
                        setAutoPlay(false);
                        goPrev();
                      }}
                      disabled={snapshot.skitIndex === 0 && snapshot.beatIndex <= -1}
                    >
                      ‹ 上一拍
                    </button>
                    <button
                      type="button"
                      className={`vt-ctrl-btn vt-ctrl-primary ${autoPlay ? "is-playing" : ""}`}
                      onClick={() => setAutoPlay(!autoPlay)}
                    >
                      {autoPlay ? "暂停放映" : "自动放映"}
                    </button>
                    <button
                      type="button"
                      className="vt-ctrl-btn"
                      onClick={() => {
                        setAutoPlay(false);
                        goNext();
                      }}
                    >
                      下一拍 ›
                    </button>
                  </div>

                  <div className="vt-beat-dots" role="group" aria-label="节拍进度">
                    <button
                      type="button"
                      className={`vt-beat-dot vt-dot-title ${
                        snapshot.beatIndex === -1 ? "is-current" : ""
                      }`}
                      title="闭幕"
                      onClick={() => {
                        setAutoPlay(false);
                        onSeek(snapshot.skitIndex, -1);
                      }}
                    />
                    {snapshot.skit.beats.map((beat, idx) => (
                      <button
                        key={beat.id}
                        type="button"
                        className={`vt-beat-dot ${
                          idx === snapshot.beatIndex
                            ? "is-current"
                            : idx < snapshot.beatIndex
                              ? "is-past"
                              : ""
                        }`}
                        title={`第 ${idx + 1} 拍：${beat.text?.slice(0, 20) ?? "舞台动作"}`}
                        onClick={() => {
                          setAutoPlay(false);
                          onSeek(snapshot.skitIndex, idx);
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </footer>
          </div>
        </div>
      )}

      {/* Embedded Silkscreen Storyteller Memory Panel — strictly when stage is open */}
      {stageReady && qaOpen && (
        <aside
          className="vt-storyteller-popover"
          aria-label="说书人围炉记忆检索"
        >
          <div className="vt-qa-head">
            <div className="vt-qa-head-left">
              <img
                src={storytellerImg}
                alt={storytellerMember.name}
                className="vt-qa-avatar"
                draggable={false}
              />
              <div>
                <strong>{storytellerMember.name}</strong>
                <span>围炉记忆检索</span>
              </div>

              {/* Custom & Preset Tabletop Props placed on stage */}
              {snapshot.propsOnStage.length > 0 && (
                <div className="vt-props-layer">
                  {snapshot.propsOnStage.map((placed) => {
                    const propAsset = propMap.get(placed.propId);
                    if (!propAsset) return null;
                    const propImg =
                      bakedPropUrls[propAsset.id] ??
                      getPresetPropSvgDataUrl(
                        propAsset.presetIcon ?? "key",
                        propAsset.name,
                      );
                    const leftPct = SLOT_LEFT_PCT[placed.slot] ?? 50;
                    const isPropSelected =
                      Boolean(stageLayout?.directorActive) &&
                      selectedPropId === propAsset.id;
                    return (
                      <div
                        key={propAsset.id}
                        className={`vt-prop-item vt-prop-layer-${placed.layer} ${
                          stageLayout?.directorActive ? "is-selectable" : ""
                        } ${isPropSelected ? "is-director-selected" : ""}`}
                        style={{
                          left: `${leftPct}%`,
                          transform: `translateX(-50%) scale(${placed.scale}) rotate(${placed.rotation}deg)`,
                        }}
                        onClick={
                          stageLayout?.directorActive && onSelectProp
                            ? (event) => {
                                event.stopPropagation();
                                onSelectProp(propAsset.id);
                              }
                            : undefined
                        }
                        title={
                          stageLayout?.directorActive
                            ? `点击选中道具「${propAsset.name}」`
                            : propAsset.name
                        }
                      >
                        <img
                          src={propImg}
                          alt={propAsset.name}
                          className={`vt-prop-img ${propAsset.style === "raw" ? "is-raw" : ""}`}
                          draggable={false}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              type="button"
              className="vt-qa-close"
              aria-label="收起说书人"
              onClick={() => setQaOpen(false)}
            >
              ×
            </button>
          </div>
          <p className="vt-qa-reply">{qaReply}</p>
          <div className="vt-qa-chips">
            {["踹门", "大失败", "理智", "暗骰", "场外"].map((chip) => (
              <button
                key={chip}
                type="button"
                className="vt-qa-chip"
                onClick={() => {
                  setQaQuery(chip);
                  setQaSubmitted(chip);
                }}
              >
                {chip}
              </button>
            ))}
          </div>
          <form
            className="vt-qa-form"
            onSubmit={(event) => {
              event.preventDefault();
              setQaSubmitted(qaQuery.trim());
            }}
          >
            <input
              type="text"
              value={qaQuery}
              onChange={(event) => setQaQuery(event.target.value)}
              placeholder="问一句：上次谁踹门大失败？"
            />
            <button type="submit">打听</button>
          </form>
          <div className="vt-qa-anchors">
            {qaMatches.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="vt-qa-anchor-btn"
                onClick={() => {
                  setAutoPlay(false);
                  onSeek(entry.skitIndex, entry.beatIndex);
                  setQaOpen(false);
                }}
              >
                <span className="vt-anchor-meta">
                  {entry.skitTitle} · 第 {entry.beatIndex + 1} 拍 ·{" "}
                  {entry.speakerName}
                </span>
                <span className="vt-anchor-snippet">{entry.text}</span>
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* 2D CSS fallback velvet curtains only when WebGPU 3D curtains are unavailable */}
      {!useNative3dCurtains && (
        <div className={curtainClass} aria-hidden="true">
          <div className="vt-curtain-panel vt-curtain-left">
            <div className="vt-curtain-velvet-weave" />
            <div className="vt-curtain-pleats" />
            <div className="vt-curtain-sheen" />
            <div className="vt-curtain-gold-trim" />
            <div className="vt-curtain-tieback" />
          </div>
          <div className="vt-curtain-panel vt-curtain-right">
            <div className="vt-curtain-velvet-weave" />
            <div className="vt-curtain-pleats" />
            <div className="vt-curtain-sheen" />
            <div className="vt-curtain-gold-trim" />
            <div className="vt-curtain-tieback" />
          </div>
          <div className="vt-curtain-brass-rod" />
        </div>
      )}
    </div>
  );
}
