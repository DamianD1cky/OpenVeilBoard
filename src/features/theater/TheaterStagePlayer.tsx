import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildMemorySeed,
  type CastMember,
  type DiceCardSpec,
  type LightingPresetId,
  type PuppetSlot,
  type StageBackdropAsset,
  type StageImpulseKind,
  type StagePropAsset,
  type TheaterMemoryEntry,
  type TheaterMemorySeed,
  type TheaterScript,
} from "./ir.ts";
import { computeStageState, type PuppetOnStage } from "./stageReducer.ts";
import {
  bakeBackdropCutoutDataUrl,
  bakePaperCutoutDataUrl,
  getPresetPuppetSvgDataUrl,
} from "./cutoutBaker.ts";
import { ComicPaperSticker, getPresetPropSvgDataUrl } from "./StageArtwork.tsx";
import {
  resolveStageLightingRig,
  StageAtmosphereLayer,
  THEATER_LIGHTING_META,
  THEATER_WEATHER_META,
  type OpenVeilBoardSceneBridge,
} from "./StageAtmosphereLayer.tsx";
import { playTheaterSfx } from "./theaterAudio.ts";
import {
  buildTheaterDiceRollPayload,
  type TheaterDiceRollPayload,
} from "./theaterDiceRoll.ts";
import { TheaterDiceOverlay3D } from "./TheaterDiceOverlay3D.tsx";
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
  onUpdateActorTransform?: (
    castId: string,
    patch: { xPct?: number; yPct?: number; scale?: number },
  ) => void;
  selectedPropId?: string;
  onSelectProp?: (propId: string) => void;
  onUpdatePropTransform?: (
    propId: string,
    patch: { xPct?: number; yPct?: number; scale?: number; rotation?: number },
  ) => void;
  selectedBackdropId?: string;
  onSelectBackdrop?: (backdropId: string) => void;
  onUpdateBackdropTransform?: (patch: {
    xPct?: number;
    yPct?: number;
    scale?: number;
    rotation?: number;
    opacity?: number;
  }) => void;
  onRemoveBackdropFromStage?: () => void;
  selectedStickerIndex?: number;
  onSelectSticker?: (castId: string, stickerIndex: number) => void;
  onUpdateStickerTransform?: (
    castId: string,
    stickerIndex: number,
    patch: {
      offsetX?: number;
      offsetY?: number;
      scale?: number;
      rotation?: number;
    },
  ) => void;
  onRemoveStickerFromStage?: (castId: string, stickerIndex: number) => void;
  selectedOocIndex?: number | null;
  onSelectOocNote?: (oocIndex: number) => void;
  onUpdateOocTransform?: (
    oocIndex: number,
    patch: { xPct?: number; yPct?: number; scale?: number; rotation?: number },
  ) => void;
  activeAssetDrag?: {
    kind:
      | "asset-cast"
      | "asset-prop"
      | "asset-backdrop"
      | "asset-component"
      | "asset-lighting";
    castId?: string;
    propId?: string;
    backdropId?: string;
    component?: "dice" | "ooc" | "storyteller";
    lightingPreset?: LightingPresetId;
    label: string;
  } | null;
  onDropAssetOnStage?: (drop: {
    kind:
      | "asset-cast"
      | "asset-prop"
      | "asset-backdrop"
      | "asset-component"
      | "asset-lighting";
    castId?: string;
    propId?: string;
    backdropId?: string;
    component?: "dice" | "ooc" | "storyteller";
    lightingPreset?: LightingPresetId;
    label: string;
    slot: PuppetSlot;
    xPct: number;
    yPct: number;
  }) => void;
  onRemoveActorFromStage?: (castId: string) => void;
  onRemovePropFromStage?: (propId: string) => void;
  onRemoveOocFromStage?: (oocIndex: number) => void;
  onSelectDiceOnStage?: () => void;
  onUpdateDiceTransform?: (patch: {
    xPct?: number;
    yPct?: number;
    scale?: number;
  }) => void;
  onRemoveDiceFromStage?: () => void;
  onSelectStorytellerOnStage?: () => void;
  onUpdateStorytellerTransform?: (patch: {
    xPct?: number;
    yPct?: number;
    scale?: number;
  }) => void;
  onRemoveStorytellerFromStage?: () => void;
  onImportZip?: () => void;
  onExportZip?: () => void;
  onOpenLogImport?: () => void;
  onLoadDemoScript?: () => void;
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
  selectedStickerIndex = 0,
  stageScale = 1,
  stageFullW = 1000,
  stageFullH = 620,
  stageCanvasRef,
  onSelectActor,
  onSelectSticker,
  onUpdateActorTransform,
  onRemoveActorFromStage,
  onUpdateStickerTransform,
  onRemoveStickerFromStage,
}: {
  puppet: PuppetOnStage;
  member: CastMember;
  imageUrl: string;
  curtainSlammed: boolean;
  beatKey: string;
  directorInteractive?: boolean;
  isSelected?: boolean;
  selectedStickerIndex?: number;
  stageScale?: number;
  stageFullW?: number;
  stageFullH?: number;
  stageCanvasRef?: React.RefObject<HTMLDivElement | null>;
  onSelectActor?: (castId: string) => void;
  onSelectSticker?: (castId: string, stickerIndex: number) => void;
  onUpdateActorTransform?: (
    castId: string,
    patch: { xPct?: number; yPct?: number; scale?: number },
  ) => void;
  onRemoveActorFromStage?: (castId: string) => void;
  onUpdateStickerTransform?: (
    castId: string,
    stickerIndex: number,
    patch: {
      offsetX?: number;
      offsetY?: number;
      scale?: number;
      rotation?: number;
    },
  ) => void;
  onRemoveStickerFromStage?: (castId: string, stickerIndex: number) => void;
}) {
  const leftPct = puppet.xPct ?? (SLOT_LEFT_PCT[puppet.slot] ?? 50);
  const hasFreeY = puppet.yPct != null;
  const puppetScale = puppet.scale ?? 1;
  const [draggingPuppet, setDraggingPuppet] = useState(false);
  const puppetDraggedRef = useRef(false);
  const isFlipped = puppet.pose === "flip";
  const isPeekingOverCurtain = curtainSlammed && puppet.pose === "peek";

  const defaultStickerOffset = (idx: number) => {
    if (idx === 0) return { x: 0, y: 0 };
    const ring = Math.ceil(idx / 2);
    const sign = idx % 2 === 1 ? -1 : 1;
    return { x: sign * ring * 54, y: ring * 14 };
  };

  const startStickerPointerDown = (
    stickerIndex: number,
    startX: number,
    startY: number,
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!directorInteractive || !onUpdateStickerTransform) return;
    if (
      (event.target as HTMLElement).closest(
        ".vt-resize-handle, .vt-stage-remove-btn",
      )
    ) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    onSelectActor?.(member.id);
    onSelectSticker?.(member.id, stickerIndex);
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const invScale = 1 / Math.max(0.15, stageScale * Math.max(0.4, puppetScale));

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
      onUpdateStickerTransform(member.id, stickerIndex, {
        offsetX: nextX,
        offsetY: nextY,
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startStickerResizeDown = (
    stickerIndex: number,
    startScale: number,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (!directorInteractive || !onUpdateStickerTransform) return;
    event.stopPropagation();
    event.preventDefault();
    onSelectActor?.(member.id);
    onSelectSticker?.(member.id, stickerIndex);
    const startClientX = event.clientX;
    const startClientY = event.clientY;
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
      onUpdateStickerTransform(member.id, stickerIndex, { scale: nextScale });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handlePuppetPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!directorInteractive || !onUpdateActorTransform) return;
    if (
      (event.target as HTMLElement).closest(
        ".vt-puppet-sticker-anchor, .vt-resize-handle, .vt-stage-remove-btn",
      )
    ) {
      return;
    }
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    onSelectActor?.(member.id);

    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startXPct = leftPct;
    let startYPct = puppet.yPct ?? 56;
    if (puppet.yPct == null && stageCanvasRef?.current) {
      const canvasRect = stageCanvasRef.current.getBoundingClientRect();
      const itemRect = event.currentTarget.getBoundingClientRect();
      const centerY = itemRect.top + itemRect.height * 0.5;
      startYPct = Number(
        Math.max(
          10,
          Math.min(
            90,
            ((centerY - canvasRect.top) / Math.max(1, canvasRect.height)) * 100,
          ),
        ).toFixed(1),
      );
    }
    const invScale = 1 / Math.max(0.15, stageScale);
    const fullW = Math.max(200, stageFullW);
    const fullH = Math.max(160, stageFullH);
    let moved = false;

    const onMove = (moveEvent: PointerEvent) => {
      if (
        !moved &&
        Math.hypot(
          moveEvent.clientX - startClientX,
          moveEvent.clientY - startClientY,
        ) < 3
      ) {
        return;
      }
      if (!moved) {
        moved = true;
        setDraggingPuppet(true);
      }
      const dxPct = (((moveEvent.clientX - startClientX) * invScale) / fullW) * 100;
      const dyPct = (((moveEvent.clientY - startClientY) * invScale) / fullH) * 100;
      onUpdateActorTransform(member.id, {
        xPct: Number(Math.max(4, Math.min(96, startXPct + dxPct)).toFixed(1)),
        yPct: Number(Math.max(10, Math.min(92, startYPct + dyPct)).toFixed(1)),
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) {
        setDraggingPuppet(false);
        puppetDraggedRef.current = true;
        window.requestAnimationFrame(() => {
          puppetDraggedRef.current = false;
        });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handlePuppetResizeDown = (
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (!directorInteractive || !onUpdateActorTransform) return;
    event.stopPropagation();
    event.preventDefault();
    onSelectActor?.(member.id);
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const startScale = puppetScale;
    const invScale = 1 / Math.max(0.15, stageScale);

    const onMove = (moveEvent: PointerEvent) => {
      const delta =
        ((moveEvent.clientX - startClientX) +
          (moveEvent.clientY - startClientY)) *
        invScale *
        0.006;
      onUpdateActorTransform(member.id, {
        scale: Number(Math.max(0.45, Math.min(2.2, startScale + delta)).toFixed(2)),
      });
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
    hasFreeY ? "has-free-pos" : "",
    puppet.speaking ? "is-speaking" : "",
    puppet.dimmed ? "is-dimmed" : "",
    isPeekingOverCurtain ? "is-over-curtain" : "",
    directorInteractive ? "is-selectable" : "",
    isSelected ? "is-director-selected" : "",
    draggingPuppet ? "is-dragging" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      style={{
        left: `${leftPct}%`,
        ...(hasFreeY
          ? {
              top: `${puppet.yPct}%`,
              bottom: "auto",
              transform: `translate(-50%, -50%) scale(${puppetScale})`,
            }
          : {
              transform: `translateX(-50%) scale(${puppetScale})`,
            }),
        ["--puppet-accent" as string]: member.accentColor,
      }}
      data-cast-id={member.id}
      data-pose={puppet.pose}
      onPointerDown={handlePuppetPointerDown}
      onClick={
        directorInteractive && onSelectActor
          ? (event) => {
              event.stopPropagation();
              if (puppetDraggedRef.current) return;
              onSelectActor(member.id);
            }
          : undefined
      }
      title={
        directorInteractive
          ? `按住拖拽自由摆放「${member.name}」，拖角可缩放`
          : undefined
      }
    >
      {puppet.stickers.map((st) => {
        const defOff = defaultStickerOffset(st.index);
        const sOffX = st.offsetX ?? defOff.x;
        const sOffY = st.offsetY ?? defOff.y;
        const sScale = st.scale ?? 1;
        const sRot = st.rotation ?? 0;
        const isStickerSelected =
          directorInteractive &&
          isSelected &&
          selectedStickerIndex === st.index;
        return (
          <div
            className={`vt-puppet-sticker-anchor ${
              directorInteractive ? "is-selectable" : ""
            } ${isStickerSelected ? "is-director-selected" : ""}`}
            key={`${beatKey}-${st.index}-${st.sticker}`}
            data-sticker-index={st.index}
            style={{
              transform: `translate(${sOffX}px, ${sOffY}px) scale(${sScale}) rotate(${sRot}deg)`,
            }}
            onPointerDown={(e) =>
              startStickerPointerDown(st.index, sOffX, sOffY, e)
            }
            onClick={(e) => {
              if (!directorInteractive) return;
              e.stopPropagation();
              onSelectActor?.(member.id);
              onSelectSticker?.(member.id, st.index);
            }}
            title={
              directorInteractive
                ? "按住拖拽自由调整贴纸位置，拖角可缩放，点 × 移除"
                : undefined
            }
          >
            <ComicPaperSticker kind={st.sticker} label={st.label} />
            {isStickerSelected && onRemoveStickerFromStage && (
              <button
                type="button"
                className="vt-stage-remove-btn vt-stage-remove-btn-sm"
                aria-label="移除该贴纸"
                title="移除该贴纸"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveStickerFromStage(member.id, st.index);
                }}
              >
                ×
              </button>
            )}
            {isStickerSelected && onUpdateStickerTransform && (
              <button
                type="button"
                className="vt-resize-handle vt-resize-handle-sm"
                aria-label="拖拽缩放贴纸"
                onPointerDown={(e) =>
                  startStickerResizeDown(st.index, sScale, e)
                }
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </div>
        );
      })}

      <div className="vt-puppet-pivot">
        {directorInteractive && isSelected && onRemoveActorFromStage && (
          <button
            type="button"
            className="vt-stage-remove-btn"
            aria-label={`让「${member.name}」本拍离场`}
            title={`让「${member.name}」在本拍离场`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onRemoveActorFromStage(member.id);
            }}
          >
            ×
          </button>
        )}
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
        {directorInteractive && isSelected && onUpdateActorTransform && (
          <button
            type="button"
            className="vt-resize-handle"
            aria-label={`拖拽缩放角色「${member.name}」`}
            title="按住拖拽缩放角色大小"
            onPointerDown={handlePuppetResizeDown}
            onClick={(e) => e.stopPropagation()}
          />
        )}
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
  onUpdateActorTransform,
  selectedPropId,
  onSelectProp,
  onUpdatePropTransform,
  selectedBackdropId,
  onSelectBackdrop,
  onUpdateBackdropTransform,
  onRemoveBackdropFromStage,
  selectedStickerIndex = 0,
  onSelectSticker,
  onUpdateStickerTransform,
  onRemoveStickerFromStage,
  selectedOocIndex = null,
  onSelectOocNote,
  onUpdateOocTransform,
  activeAssetDrag = null,
  onDropAssetOnStage,
  onRemoveActorFromStage,
  onRemovePropFromStage,
  onRemoveOocFromStage,
  onSelectDiceOnStage,
  onUpdateDiceTransform,
  onRemoveDiceFromStage,
  onSelectStorytellerOnStage,
  onUpdateStorytellerTransform,
  onRemoveStorytellerFromStage,
  onImportZip,
  onExportZip,
  onOpenLogImport,
  onLoadDemoScript,
  busyZip = false,
}: TheaterStagePlayerProps) {
  const [internalAutoPlay, setInternalAutoPlay] = useState(false);
  const [internalQaOpen, setInternalQaOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [bakedUrls, setBakedUrls] = useState<Record<string, string>>({});
  const [bakedPropUrls, setBakedPropUrls] = useState<Record<string, string>>(
    {},
  );
  const [bakedBackdropUrls, setBakedBackdropUrls] = useState<
    Record<string, string>
  >({});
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
  const backdropMap = useMemo(
    () =>
      new Map<string, StageBackdropAsset>(
        (script.customBackdrops ?? []).map((bg) => [bg.id, bg]),
      ),
    [script.customBackdrops],
  );
  const effectiveMemory = useMemo(
    () => memorySeed ?? buildMemorySeed(script),
    [memorySeed, script],
  );
  const [stageDropPreview, setStageDropPreview] = useState<{
    xPct: number;
    yPct: number;
    slot: PuppetSlot;
    label: string;
    kind:
      | "asset-cast"
      | "asset-prop"
      | "asset-backdrop"
      | "asset-component"
      | "asset-lighting";
  } | null>(null);
  const [selectedStageWidget, setSelectedStageWidget] = useState<
    "dice" | "storyteller" | null
  >(null);

  const stageSlotFromXPct = (xPct: number): PuppetSlot => {
    if (xPct < 24) return "far-left";
    if (xPct < 41) return "left";
    if (xPct < 59) return "center";
    if (xPct < 76) return "right";
    return "far-right";
  };

  const parseStageAssetDrop = (event: React.DragEvent) => {
    if (activeAssetDrag) return activeAssetDrag;
    try {
      const raw = event.dataTransfer.getData("text/plain");
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        kind?: string;
        castId?: string;
        propId?: string;
        backdropId?: string;
        component?: "dice" | "ooc" | "storyteller";
        lightingPreset?: LightingPresetId;
        label?: string;
      };
      if (
        parsed.kind === "asset-cast" ||
        parsed.kind === "asset-prop" ||
        parsed.kind === "asset-backdrop" ||
        parsed.kind === "asset-component" ||
        parsed.kind === "asset-lighting"
      ) {
        const kind:
          | "asset-cast"
          | "asset-prop"
          | "asset-backdrop"
          | "asset-component"
          | "asset-lighting" = parsed.kind;
        return {
          kind,
          castId: parsed.castId,
          propId: parsed.propId,
          backdropId: parsed.backdropId,
          component: parsed.component,
          lightingPreset: parsed.lightingPreset,
          label: parsed.label ?? "素材",
        };
      }
      return null;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!activeAssetDrag) setStageDropPreview(null);
  }, [activeAssetDrag]);

  const snapshot = useMemo(
    () => computeStageState(script, skitIndex, beatIndex),
    [script, skitIndex, beatIndex],
  );

  // In Director Mode preview, NEVER close/slam the 3D curtains over the editing workspace!
  const isDirectorPreview = Boolean(directorOpen || stageLayout?.directorActive);
  const [curtainCall, setCurtainCall] = useState(false);

  const isAtFinalEnd =
    snapshot.skitIndex >= script.skits.length - 1 &&
    snapshot.beatIndex >= snapshot.totalBeats - 1;

  // Automatically clear Curtain Call if user opens Director Mode or navigates away from the final beat
  useEffect(() => {
    if (curtainCall && (isDirectorPreview || !isAtFinalEnd)) {
      setCurtainCall(false);
    }
  }, [curtainCall, isDirectorPreview, isAtFinalEnd]);

  const effectiveCurtain =
    isDirectorPreview || curtainCall ? "open" : snapshot.curtain;

  // Strict curtain-reveal gate: actors, dice, OOC notes, beat dialogue, beat SFX,
  // and auto-play countdown NEVER start until the 3D curtains have 100% finished opening!
  const curtainClosed =
    !isDirectorPreview &&
    !curtainCall &&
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

  // Bake user-imported stage backgrounds into tactile white-bordered paper-cutout diorama flats
  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];

    const bakeBackdrops = async () => {
      const resolved: Record<string, string> = {};
      for (const bg of script.customBackdrops ?? []) {
        const asset = assets?.get(bg.imageAsset);
        if (!asset) continue;
        const blob = new Blob([asset.bytes as unknown as BlobPart], {
          type: asset.mime,
        });
        const rawUrl = URL.createObjectURL(blob);
        objectUrls.push(rawUrl);
        if (bg.style === "raw") {
          resolved[bg.id] = rawUrl;
        } else {
          try {
            resolved[bg.id] = await bakeBackdropCutoutDataUrl(rawUrl, bg.style);
          } catch {
            resolved[bg.id] = rawUrl;
          }
        }
      }
      if (!cancelled) {
        setBakedBackdropUrls(resolved);
      }
    };

    void bakeBackdrops();
    return () => {
      cancelled = true;
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [script.customBackdrops, assets]);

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
  const hasDiceOnBeat = snapshot.activeDiceCards.length > 0;
  const diceCardsSignature = snapshot.activeDiceCards
    .map((c) => `${c.actorId}:${c.notation}:${c.total}:${c.badge}`)
    .join("|");
  const [diceRollPhase, setDiceRollPhase] = useState<
    "idle" | "rolling" | "settled"
  >("idle");
  const [diceReplayNonce, setDiceReplayNonce] = useState(0);
  const [rollingValues, setRollingValues] = useState<number[]>([]);
  const diceSettledRef = useRef<(() => void) | null>(null);

  const activeDicePayload = useMemo<TheaterDiceRollPayload | null>(() => {
    if (!stageReady || !hasDiceOnBeat) return null;
    const rollId = `theater:${beatKey}:${diceReplayNonce}:${diceCardsSignature}`;
    return buildTheaterDiceRollPayload(rollId, snapshot.activeDiceCards);
  }, [
    stageReady,
    hasDiceOnBeat,
    beatKey,
    diceReplayNonce,
    diceCardsSignature,
    snapshot.activeDiceCards,
  ]);

  const activeLightAzimuth = useMemo(
    () => resolveStageLightingRig(snapshot.atmosphere).state.azimuth,
    [snapshot.atmosphere],
  );

  useEffect(() => {
    if (!stageReady || !hasDiceOnBeat || !activeDicePayload) {
      setDiceRollPhase("idle");
      setRollingValues([]);
      diceSettledRef.current = null;
      sceneBridge?.clearTheaterDice?.({ immediate: true });
      return;
    }

    let cancelled = false;
    const cards = snapshot.activeDiceCards;
    setDiceRollPhase("rolling");

    // Decelerating rolling digit display synced with the top-layer 3D physics dice tumble
    let rafId = 0;
    const startTs = performance.now();
    let lastTick = 0;
    const parseMaxFace = (notation: string) => {
      const m = (notation || "").match(/d(\d+)/i);
      return Math.max(4, Math.min(100, Number(m?.[1] || "100")));
    };
    const tickNumbers = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startTs;
      const interval = elapsed < 450 ? 48 : elapsed < 900 ? 85 : 135;
      if (now - lastTick >= interval) {
        lastTick = now;
        setRollingValues(
          cards.map((c) => {
            const maxF = parseMaxFace(c.notation);
            return 1 + Math.floor(Math.random() * maxF);
          }),
        );
      }
      rafId = window.requestAnimationFrame(tickNumbers);
    };
    rafId = window.requestAnimationFrame(tickNumbers);

    let settled = false;
    const finishRoll = () => {
      if (cancelled || settled) return;
      settled = true;
      window.cancelAnimationFrame(rafId);
      setRollingValues(cards.map((c) => c.total));
      setDiceRollPhase("settled");
      const hasCrit = cards.some((c) => c.badge === "crit");
      playTheaterSfx(hasCrit ? "sparkle" : "stamp", muted);
    };
    diceSettledRef.current = finishRoll;

    const fallbackTimer = window.setTimeout(finishRoll, 3400);

    return () => {
      cancelled = true;
      diceSettledRef.current = null;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(fallbackTimer);
    };
  }, [
    stageReady,
    hasDiceOnBeat,
    activeDicePayload,
    snapshot.activeDiceCards,
    sceneBridge,
    muted,
  ]);

  useEffect(() => {
    return () => {
      sceneBridge?.clearTheaterDice?.({ immediate: true });
    };
  }, [sceneBridge]);

  useEffect(() => {
    if (!stageReady) return;
    if (lastPerformedBeatKeyRef.current === beatKey) return;
    lastPerformedBeatKeyRef.current = beatKey;
    for (const sfx of snapshot.pendingSfx) {
      if (sfx === "curtain") continue;
      // Dice stamp/sparkle SFX is timed strictly to the dice-landing reveal!
      if (hasDiceOnBeat && (sfx === "stamp" || sfx === "sparkle")) continue;
      playTheaterSfx(sfx, muted);
    }
    if (snapshot.impulse) {
      setActiveImpulse(snapshot.impulse);
      setBeatImpulseNonce((prev) => prev + 1);
    }
  }, [stageReady, beatKey, snapshot.pendingSfx, snapshot.impulse, hasDiceOnBeat, muted]);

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

  const goNext = (fromAutoPlay = false) => {
    if (curtainOpening || exiting) return;
    if (curtainCall) {
      // Wait for explicit Curtain Call choice (重映本剧 / 进入导演台 / 落幕回台面)
      return;
    }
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
    if (isDirectorPreview) return;
    if (curtainClosed) {
      playTheaterSfx("curtain", muted);
    } else {
      playTheaterSfx("sparkle", muted);
    }
    setCurtainCall(true);
  };

  const goPrev = () => {
    if (curtainOpening || exiting) return;
    if (curtainCall) {
      setCurtainCall(false);
      return;
    }
    if (snapshot.beatIndex > -1) {
      onSeek(snapshot.skitIndex, snapshot.beatIndex - 1);
      return;
    }
    if (snapshot.skitIndex > 0) {
      const prevSkit = script.skits[snapshot.skitIndex - 1];
      onSeek(snapshot.skitIndex - 1, prevSkit.beats.length - 1);
    }
  };

  // Play warm sparkle chime once curtains finish parting into Curtain Call
  const prevCurtainCallReadyRef = useRef(false);
  useEffect(() => {
    const ready = curtainCall && stageReady;
    if (ready && !prevCurtainCallReadyRef.current) {
      playTheaterSfx("sparkle", muted);
    }
    prevCurtainCallReadyRef.current = ready;
  }, [curtainCall, stageReady, muted]);

  const curtainCallCast = useMemo(() => {
    const appearedOrder: string[] = [];
    const seen = new Set<string>();
    for (const skit of script.skits) {
      for (const beat of skit.beats) {
        for (const action of beat.actions) {
          if (action.type === "enter" && !seen.has(action.castId)) {
            seen.add(action.castId);
            appearedOrder.push(action.castId);
          }
        }
        if (beat.speakerId && !seen.has(beat.speakerId)) {
          seen.add(beat.speakerId);
          appearedOrder.push(beat.speakerId);
        }
      }
    }
    const members = appearedOrder
      .map((id) => castMap.get(id))
      .filter((m): m is CastMember => Boolean(m));
    return (members.length > 0 ? members : script.cast).slice(0, 8);
  }, [script.skits, script.cast, castMap]);

  const effectiveAtmosphere = useMemo(
    () =>
      curtainCall
        ? {
            lightingPreset: "golden_hour" as const,
            goboPattern: "lamp" as const,
            weather: "none" as const,
            intensity: 0.72,
          }
        : snapshot.atmosphere,
    [curtainCall, snapshot.atmosphere],
  );

  useEffect(() => {
    if (!autoPlay) return;
    // Pause auto-play countdown while curtains are opening or physical dice are still rolling
    if (curtainOpening || exiting || diceRollPhase === "rolling") return;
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
      } else if (
        event.key === "Escape" &&
        (curtainClosed || curtainCall) &&
        !exiting &&
        onClose
      ) {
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
  // as SurfaceEventClock3D) is active during bare-tabletop screening mode; in Director Mode
  // or whenever a custom paper-cutout backdrop is on stage, the top-layer HTML engraved dock
  // (z-index 28) renders strictly above the backdrop (z-index 3) so the backdrop never covers it!
  const useNative3dDialogue = Boolean(
    hasLive3dTabletop &&
      sceneBridge?.setTheaterDialogue &&
      !stageLayout?.directorActive &&
      !snapshot.customBackdrop &&
      !curtainCall,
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
    ? (speakingPuppet.xPct ?? SLOT_LEFT_PCT[speakingPuppet.slot] ?? 50)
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
            ? "点击红幕进入谢幕"
            : "点击红幕进入剧场"
          : undefined
      }
      onClick={(event) => {
        if (exiting || curtainOpening || curtainCall) return;
        if (
          (event.target as HTMLElement).closest(
            "button, input, textarea, select, form, .vt-storyteller-popover, .vt-bottom-dock, .vt-topbar, .vt-puppet-rig.is-selectable, .vt-prop-item.is-selectable, .vt-custom-backdrop-item.is-selectable, .vt-ooc-note.is-selectable, .vt-puppet-sticker-anchor.is-selectable, .vt-resize-handle, .vt-slot-guides",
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

      {/* Native 3D tabletop lighting & atmosphere bridge — smoothly crossfades as curtains part */}
      <StageAtmosphereLayer
        atmosphere={effectiveAtmosphere}
        impulse={curtainCall ? undefined : activeImpulse}
        impulseNonce={beatImpulseNonce}
        stageRef={stageViewportRef}
        sceneBridge={sceneBridge}
        live3dTabletop={hasLive3dTabletop}
        stageReady={!curtainClosed && !exiting}
      />

      {/* Aspect-Locked Proportional Stage Area + Silkscreen Director Viewfinder Frame */}
      {stageReady && (
        <div
          className={`vt-stage-frame-box ${
            stageLayout?.directorActive ? "is-director-framed" : ""
          } ${stageDropPreview ? "is-asset-drop-active" : ""}`}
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
          onDragOver={(event) => {
            if (!stageLayout?.directorActive || !onDropAssetOnStage) return;
            const asset = parseStageAssetDrop(event);
            if (!asset) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            const rect = event.currentTarget.getBoundingClientRect();
            const xPct = Number(
              Math.max(
                4,
                Math.min(
                  96,
                  ((event.clientX - rect.left) / Math.max(1, rect.width)) * 100,
                ),
              ).toFixed(1),
            );
            const yPct = Number(
              Math.max(
                6,
                Math.min(
                  90,
                  ((event.clientY - rect.top) / Math.max(1, rect.height)) * 100,
                ),
              ).toFixed(1),
            );
            const slot = stageSlotFromXPct(xPct);
            setStageDropPreview({
              xPct,
              yPct,
              slot,
              label: asset.label,
              kind: asset.kind,
            });
          }}
          onDragLeave={(event) => {
            if (
              !event.currentTarget.contains(
                event.relatedTarget as Node | null,
              )
            ) {
              setStageDropPreview(null);
            }
          }}
          onDrop={(event) => {
            if (!stageLayout?.directorActive || !onDropAssetOnStage) return;
            const asset = parseStageAssetDrop(event);
            setStageDropPreview(null);
            if (!asset) return;
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            const xPct = Number(
              Math.max(
                4,
                Math.min(
                  96,
                  ((event.clientX - rect.left) / Math.max(1, rect.width)) * 100,
                ),
              ).toFixed(1),
            );
            const yPct = Number(
              Math.max(
                6,
                Math.min(
                  90,
                  ((event.clientY - rect.top) / Math.max(1, rect.height)) * 100,
                ),
              ).toFixed(1),
            );
            onDropAssetOnStage({
              ...asset,
              slot: stageSlotFromXPct(xPct),
              xPct,
              yPct,
            });
          }}
        >
          {stageLayout?.directorActive && stageDropPreview && (
            <div className="vt-stage-drop-overlay" aria-hidden="true">
              <span
                className="vt-stage-drop-crosshair"
                style={{
                  left: `${stageDropPreview.xPct}%`,
                  top: `${stageDropPreview.yPct}%`,
                }}
              />
              <span className="vt-stage-drop-badge">
                松手摆放「{stageDropPreview.label}」（
                {Math.round(stageDropPreview.xPct)}%,{" "}
                {Math.round(stageDropPreview.yPct)}%）
              </span>
            </div>
          )}
          {/* Silkscreen Viewfinder Crop Frame shown around actual performance area when Director is open */}
          {stageLayout?.directorActive && (
            <div className="vt-viewfinder-overlay" aria-hidden="true">
              <span className="vt-vf-corner vt-vf-tl" />
              <span className="vt-vf-corner vt-vf-tr" />
              <span className="vt-vf-corner vt-vf-bl" />
              <span className="vt-vf-corner vt-vf-br" />
            </div>
          )}

          {/* Whisper-light Empty-Stage Creation Launcher shown when Director starts on a blank beat */}
          {stageLayout?.directorActive &&
            !stageDropPreview &&
            !snapshot.titleCardVisible &&
            snapshot.puppets.length === 0 &&
            snapshot.propsOnStage.length === 0 &&
            !snapshot.customBackdrop &&
            snapshot.oocNotes.length === 0 &&
            snapshot.activeDiceCards.length === 0 &&
            !snapshot.storyteller.active &&
            !(snapshot.currentBeat?.text?.trim()) && (
              <div
                className={`vt-blank-stage-guide ${
                  stageLayout.viewW < 360 || stageLayout.viewH < 190
                    ? "is-compact"
                    : ""
                }`}
              >
                <span className="vt-blank-guide-kicker">
                  BLANK STAGE · 自主创作
                </span>
                <p className="vt-blank-guide-title">
                  拖入左侧卡司、道具或背景开始编排
                </p>
                <div className="vt-blank-guide-actions">
                  {onOpenLogImport && (
                    <button
                      type="button"
                      className="vt-drawer-mini vt-drawer-mini-accent"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenLogImport();
                      }}
                    >
                      粘贴跑团记录
                    </button>
                  )}
                  {onImportZip && (
                    <button
                      type="button"
                      className="vt-drawer-mini"
                      onClick={(e) => {
                        e.stopPropagation();
                        onImportZip();
                      }}
                    >
                      导入剧场包
                    </button>
                  )}
                  {onLoadDemoScript && (
                    <button
                      type="button"
                      className="vt-drawer-mini"
                      onClick={(e) => {
                        e.stopPropagation();
                        onLoadDemoScript();
                      }}
                    >
                      加载示例参考
                    </button>
                  )}
                </div>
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
              {/* Paper-Puppet Curtain Call Lineup & Silkscreen Plaque */}
              {curtainCall && (
                <div
                  className="vt-curtain-call-stage"
                  role="region"
                  aria-label="剧场谢幕"
                >
                  <div className="vt-curtain-call-lineup">
                    {curtainCallCast.map((member, idx) => {
                      const count = curtainCallCast.length;
                      const leftPct = 14 + ((idx + 0.5) * 72) / Math.max(1, count);
                      const imageUrl =
                        bakedUrls[member.id] ??
                        getPresetPuppetSvgDataUrl(member);
                      return (
                        <div
                          key={member.id}
                          className="vt-cc-puppet"
                          style={
                            {
                              left: `${leftPct}%`,
                              ["--cc-delay" as string]: `${idx * 95}ms`,
                              ["--cc-scale" as string]:
                                count >= 6 ? 0.84 : count >= 5 ? 0.92 : 1,
                            } as React.CSSProperties
                          }
                        >
                          <div className="vt-cc-puppet-bow">
                            <img
                              src={imageUrl}
                              alt={member.name}
                              className="vt-puppet-img"
                              draggable={false}
                            />
                            <span className="vt-puppet-name-tag">
                              {member.name}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="vt-curtain-call-plaque">
                    <span className="vt-cc-kicker">
                      CURTAIN CALL · 剧终谢幕
                    </span>
                    <h2 className="vt-cc-title">{script.title}</h2>
                    {curtainCallCast.length > 0 && (
                      <p className="vt-cc-credits">
                        出演 ·{" "}
                        {curtainCallCast.map((m) => m.name).join(" · ")}
                      </p>
                    )}
                    <div className="vt-cc-actions">
                      <button
                        type="button"
                        className="vt-ctrl-btn"
                        onClick={() => {
                          setCurtainCall(false);
                          setAutoPlay(false);
                          playTheaterSfx("curtain", muted);
                          onSeek(0, 0);
                        }}
                      >
                        重映本剧
                      </button>
                      {onEnterDirector && (
                        <button
                          type="button"
                          className="vt-ctrl-btn"
                          onClick={() => {
                            setCurtainCall(false);
                            setAutoPlay(false);
                            onEnterDirector();
                          }}
                        >
                          进入导演台
                        </button>
                      )}
                      {onClose && (
                        <button
                          type="button"
                          className="vt-ctrl-btn vt-ctrl-primary"
                          onClick={onClose}
                        >
                          落幕回台面
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Custom Paper-Cutout Stage Backdrop Layer — strictly BEHIND puppets, props, OOC notes, and dice */}
              {!curtainCall && snapshot.customBackdrop && (() => {
                const placedBg = snapshot.customBackdrop;
                const bgAsset = backdropMap.get(placedBg.backdropId);
                if (!bgAsset) return null;
                const bgImg = bakedBackdropUrls[bgAsset.id];
                if (!bgImg) return null;
                const isBgSelected =
                  Boolean(stageLayout?.directorActive) &&
                  selectedBackdropId === bgAsset.id;

                const handleBackdropPointerDown = (
                  event: React.PointerEvent<HTMLDivElement>,
                ) => {
                  if (
                    !stageLayout?.directorActive ||
                    !onUpdateBackdropTransform
                  ) {
                    return;
                  }
                  if (
                    (event.target as HTMLElement).closest(
                      ".vt-resize-handle, .vt-stage-remove-btn",
                    )
                  ) {
                    return;
                  }
                  event.stopPropagation();
                  event.preventDefault();
                  onSelectBackdrop?.(bgAsset.id);

                  const startClientX = event.clientX;
                  const startClientY = event.clientY;
                  const startXPct = placedBg.xPct;
                  const startYPct = placedBg.yPct;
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
                    onUpdateBackdropTransform({
                      xPct: Number(
                        Math.max(0, Math.min(100, startXPct + dxPct)).toFixed(
                          1,
                        ),
                      ),
                      yPct: Number(
                        Math.max(0, Math.min(100, startYPct + dyPct)).toFixed(
                          1,
                        ),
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

                const handleBackdropResizeDown = (
                  event: React.PointerEvent<HTMLButtonElement>,
                ) => {
                  if (
                    !stageLayout?.directorActive ||
                    !onUpdateBackdropTransform
                  ) {
                    return;
                  }
                  event.stopPropagation();
                  event.preventDefault();
                  onSelectBackdrop?.(bgAsset.id);
                  const startClientX = event.clientX;
                  const startClientY = event.clientY;
                  const startScale = placedBg.scale;
                  const invScale = 1 / Math.max(0.15, stageLayout.scale);

                  const onMove = (moveEvent: PointerEvent) => {
                    const delta =
                      ((moveEvent.clientX - startClientX) +
                        (moveEvent.clientY - startClientY)) *
                      invScale *
                      0.0045;
                    onUpdateBackdropTransform({
                      scale: Number(
                        Math.max(0.3, Math.min(2.5, startScale + delta)).toFixed(
                          2,
                        ),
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
                  <div className="vt-backdrop-layer">
                    <div
                      key={bgAsset.id}
                      className={`vt-custom-backdrop-item ${
                        stageLayout?.directorActive ? "is-selectable" : ""
                      } ${isBgSelected ? "is-director-selected" : ""}`}
                      style={{
                        left: `${placedBg.xPct}%`,
                        top: `${placedBg.yPct}%`,
                        opacity: placedBg.opacity,
                        transform: `translate(-50%, -50%) scale(${placedBg.scale}) rotate(${placedBg.rotation}deg)`,
                      }}
                      onPointerDown={handleBackdropPointerDown}
                      onClick={
                        stageLayout?.directorActive && onSelectBackdrop
                          ? (event) => {
                              event.stopPropagation();
                              onSelectBackdrop(bgAsset.id);
                            }
                          : undefined
                      }
                      title={
                        stageLayout?.directorActive
                          ? `按住拖拽移动背景「${bgAsset.name}」，拖角可缩放`
                          : bgAsset.name
                      }
                    >
                      <img
                        src={bgImg}
                        alt={bgAsset.name}
                        className={`vt-custom-backdrop-img ${
                          bgAsset.style === "raw" ? "is-raw" : ""
                        }`}
                        draggable={false}
                      />
                      {isBgSelected && onRemoveBackdropFromStage && (
                        <button
                          type="button"
                          className="vt-stage-remove-btn"
                          aria-label={`从本拍撤下背景「${bgAsset.name}」`}
                          title={`从本拍撤下背景「${bgAsset.name}」`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveBackdropFromStage();
                          }}
                        >
                          ×
                        </button>
                      )}
                      {isBgSelected && onUpdateBackdropTransform && (
                        <button
                          type="button"
                          className="vt-resize-handle"
                          aria-label="拖拽缩放背景"
                          onPointerDown={handleBackdropResizeDown}
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                    </div>
                  </div>
                );
              })()}

              {!curtainCall && (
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
                        selectedStickerIndex={selectedStickerIndex}
                        stageScale={stageLayout?.scale ?? 1}
                        stageFullW={stageLayout?.fullW ?? 1000}
                        stageFullH={stageLayout?.fullH ?? 620}
                        stageCanvasRef={stageCanvasRef}
                        onSelectActor={onSelectActor}
                        onSelectSticker={onSelectSticker}
                        onUpdateActorTransform={onUpdateActorTransform}
                        onRemoveActorFromStage={onRemoveActorFromStage}
                        onUpdateStickerTransform={onUpdateStickerTransform}
                        onRemoveStickerFromStage={onRemoveStickerFromStage}
                      />
                    );
                  })}
                </div>
              )}

              {/* Custom & Preset Tabletop Props placed on stage (free drag & corner resize in Director Mode!) */}
              {!curtainCall && snapshot.propsOnStage.length > 0 && (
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
                          ".vt-resize-handle, .vt-stage-remove-btn",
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
                        {isPropSelected && onRemovePropFromStage && (
                          <button
                            type="button"
                            className="vt-stage-remove-btn"
                            aria-label={`从本拍撤离道具「${propAsset.name}」`}
                            title={`从本拍撤离道具「${propAsset.name}」`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemovePropFromStage(propAsset.id);
                            }}
                          >
                            ×
                          </button>
                        )}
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

            {/* Top-Layer 3D Physical Dice Overlay — ALWAYS strictly above characters, props, stickers, and OOC notes */}
            {!curtainCall && activeDicePayload && (
              <TheaterDiceOverlay3D
                payload={activeDicePayload}
                width={stageLayout?.fullW ?? 1097}
                height={stageLayout?.fullH ?? 639}
                lightAzimuthDeg={activeLightAzimuth}
                muted={muted}
                onSettled={() => diceSettledRef.current?.()}
              />
            )}

            {/* Foreground Dice Cards — freely draggable, corner-resizable & removable in Director Mode */}
            {!curtainCall && snapshot.activeDiceCards.length > 0 && (() => {
              const diceLeftPct = snapshot.diceTransform?.xPct ?? 50;
              const hasFreeDiceY = snapshot.diceTransform?.yPct != null;
              const diceScale = snapshot.diceTransform?.scale ?? 1;
              const isDiceSelected =
                Boolean(stageLayout?.directorActive) &&
                selectedStageWidget === "dice";

              const handleDicePointerDown = (
                event: React.PointerEvent<HTMLDivElement>,
              ) => {
                if (!stageLayout?.directorActive || !onUpdateDiceTransform) {
                  return;
                }
                if (
                  (event.target as HTMLElement).closest(
                    ".vt-resize-handle, .vt-stage-remove-btn, .vt-dice-replay-btn",
                  )
                ) {
                  return;
                }
                if (event.button !== 0) return;
                event.stopPropagation();
                event.preventDefault();
                setSelectedStageWidget("dice");
                onSelectDiceOnStage?.();

                const startClientX = event.clientX;
                const startClientY = event.clientY;
                const startX = diceLeftPct;
                let startY = snapshot.diceTransform?.yPct ?? 52;
                if (
                  snapshot.diceTransform?.yPct == null &&
                  stageCanvasRef.current
                ) {
                  const canvasRect =
                    stageCanvasRef.current.getBoundingClientRect();
                  const itemRect = event.currentTarget.getBoundingClientRect();
                  const centerY = itemRect.top + itemRect.height * 0.5;
                  startY = Number(
                    Math.max(
                      8,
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
                    (((moveEvent.clientX - startClientX) * invScale) / fullW) *
                    100;
                  const dyPct =
                    (((moveEvent.clientY - startClientY) * invScale) / fullH) *
                    100;
                  onUpdateDiceTransform({
                    xPct: Number(
                      Math.max(6, Math.min(94, startX + dxPct)).toFixed(1),
                    ),
                    yPct: Number(
                      Math.max(8, Math.min(88, startY + dyPct)).toFixed(1),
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

              const handleDiceResizeDown = (
                event: React.PointerEvent<HTMLButtonElement>,
              ) => {
                if (!stageLayout?.directorActive || !onUpdateDiceTransform) {
                  return;
                }
                event.stopPropagation();
                event.preventDefault();
                setSelectedStageWidget("dice");
                onSelectDiceOnStage?.();
                const startClientX = event.clientX;
                const startClientY = event.clientY;
                const startScale = diceScale;
                const invScale = 1 / Math.max(0.15, stageLayout.scale);

                const onMove = (moveEvent: PointerEvent) => {
                  const delta =
                    ((moveEvent.clientX - startClientX) +
                      (moveEvent.clientY - startClientY)) *
                    invScale *
                    0.006;
                  onUpdateDiceTransform({
                    scale: Number(
                      Math.max(0.55, Math.min(1.8, startScale + delta)).toFixed(
                        2,
                      ),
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
                  className={`vt-dice-pit ${
                    hasFreeDiceY ? "has-free-pos" : ""
                  } ${stageLayout?.directorActive ? "is-selectable" : ""} ${
                    isDiceSelected ? "is-director-selected" : ""
                  } ${
                    diceRollPhase === "rolling"
                      ? "is-dice-rolling"
                      : "is-dice-settled"
                  }`}
                  data-dice-phase={diceRollPhase}
                  key={`dice-${beatKey}`}
                  style={{
                    left: `${diceLeftPct}%`,
                    ...(hasFreeDiceY
                      ? {
                          top: `${snapshot.diceTransform?.yPct}%`,
                          bottom: "auto",
                          transform: `translate(-50%, -50%) scale(${diceScale})`,
                        }
                      : {
                          transform: `translateX(-50%) scale(${diceScale})`,
                        }),
                  }}
                  onPointerDown={handleDicePointerDown}
                  onClick={(event) => {
                    if (!stageLayout?.directorActive) return;
                    event.stopPropagation();
                    setSelectedStageWidget("dice");
                    onSelectDiceOnStage?.();
                  }}
                  title={
                    stageLayout?.directorActive
                      ? "按住拖拽自由摆放检定骰签，拖右下角可自由缩放"
                      : undefined
                  }
                >
                  {isDiceSelected && onRemoveDiceFromStage && (
                    <button
                      type="button"
                      className="vt-stage-remove-btn"
                      aria-label="从本拍移除检定骰签"
                      title="从本拍移除检定骰签"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedStageWidget(null);
                        onRemoveDiceFromStage();
                      }}
                    >
                      ×
                    </button>
                  )}
                  {snapshot.groupCheckTitle && (
                    <div className="vt-group-check-banner">
                      {snapshot.groupCheckTitle}
                    </div>
                  )}
                  <div className="vt-dice-cards-row">
                    {snapshot.activeDiceCards.map((card, idx) => {
                      const actor = castMap.get(card.actorId);
                      const isRolling = diceRollPhase === "rolling";
                      const shownNumber = isRolling
                        ? (rollingValues[idx] ?? "…")
                        : card.total;
                      return (
                        <div
                          key={`${card.actorId}-${idx}`}
                          className={`vt-dice-stick-card vt-dice-${card.badge} ${
                            isRolling ? "is-rolling" : "is-settled"
                          }`}
                          style={{ animationDelay: `${idx * 90}ms` }}
                        >
                          <div className="vt-dice-paper">
                            <TabletopCardLightLayer />
                            {card.hiddenSpoiler && (
                              <span className="vt-spoiler-ribbon">
                                幕后暗骰彩蛋
                              </span>
                            )}
                            <div className="vt-dice-meta">
                              <span>{actor?.name ?? card.actorId}</span>
                              <span>{card.notation}</span>
                            </div>
                            <div className="vt-dice-skill">{card.skill}</div>
                            <div className="vt-dice-roll-stage">
                              {isRolling && (
                                <svg
                                  className="vt-dice-tumble-glyph"
                                  viewBox="0 0 36 36"
                                  aria-hidden="true"
                                >
                                  <polygon
                                    points="18,3 32,12 28,29 8,29 4,12"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.1"
                                    strokeLinejoin="round"
                                  />
                                  <path
                                    d="M18,3 L18,18 L32,12 M18,18 L4,12 M18,18 L28,29 M18,18 L8,29"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.2"
                                    opacity="0.55"
                                  />
                                </svg>
                              )}
                              <div
                                className={`vt-dice-total ${
                                  isRolling ? "is-rolling" : ""
                                }`}
                              >
                                {shownNumber}
                              </div>
                            </div>
                            {isRolling ? (
                              <div className="vt-dice-rolling-status">
                                投骰中…
                              </div>
                            ) : (
                              <div
                                className={`vt-dice-seal vt-seal-${card.badge} is-slam`}
                              >
                                {BADGE_TEXT[card.badge]}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {diceRollPhase === "settled" && (
                    <button
                      type="button"
                      className="vt-dice-replay-btn"
                      aria-label="重放投骰过程"
                      title="重放真实投骰过程"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDiceReplayNonce((n) => n + 1);
                      }}
                    >
                      ↻ 重掷
                    </button>
                  )}
                  {isDiceSelected && onUpdateDiceTransform && (
                    <button
                      type="button"
                      className="vt-resize-handle"
                      aria-label="拖拽缩放检定骰签"
                      onPointerDown={handleDiceResizeDown}
                      onClick={(e) => e.stopPropagation()}
                    />
                  )}
                </div>
              );
            })()}

            {/* OOC Tabletop Sticky Notes — Authentic OpenVeilBoard cardstock paper,
                brass pin, live skylight sheen, free drag/resize, & custom user sticker avatar */}
            {!curtainCall && snapshot.oocNotes.length > 0 && (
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
                      (event.target as HTMLElement).closest(
                        ".vt-resize-handle, .vt-stage-remove-btn",
                      )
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
                      {isNoteSelected && onRemoveOocFromStage && (
                        <button
                          type="button"
                          className="vt-stage-remove-btn"
                          aria-label="移除该场外便签"
                          title="从本拍移除该便签"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveOocFromStage(note.oocIndex);
                          }}
                        >
                          ×
                        </button>
                      )}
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

            {/* Lightweight Silkscreen Storyteller Aside — freely draggable & resizable in Director Mode */}
            {!curtainCall &&
              snapshot.storyteller.active &&
              !snapshot.titleCardVisible &&
              !qaOpen &&
              (() => {
                const hasFreeStPos =
                  snapshot.storyteller.xPct != null ||
                  snapshot.storyteller.yPct != null;
                const stScale = snapshot.storyteller.scale ?? 1;
                const isStSelected =
                  Boolean(stageLayout?.directorActive) &&
                  selectedStageWidget === "storyteller";

                const handleStorytellerPointerDown = (
                  event: React.PointerEvent<HTMLDivElement>,
                ) => {
                  if (
                    !stageLayout?.directorActive ||
                    !onUpdateStorytellerTransform
                  ) {
                    return;
                  }
                  if (
                    (event.target as HTMLElement).closest(
                      ".vt-resize-handle, .vt-stage-remove-btn",
                    )
                  ) {
                    return;
                  }
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  event.preventDefault();
                  setSelectedStageWidget("storyteller");
                  onSelectStorytellerOnStage?.();

                  const startClientX = event.clientX;
                  const startClientY = event.clientY;
                  let startX = snapshot.storyteller.xPct ?? 78;
                  let startY = snapshot.storyteller.yPct ?? 12;
                  if (!hasFreeStPos && stageCanvasRef.current) {
                    const canvasRect =
                      stageCanvasRef.current.getBoundingClientRect();
                    const itemRect =
                      event.currentTarget.getBoundingClientRect();
                    startX = Number(
                      Math.max(
                        6,
                        Math.min(
                          92,
                          ((itemRect.left +
                            itemRect.width * 0.5 -
                            canvasRect.left) /
                            Math.max(1, canvasRect.width)) *
                            100,
                        ),
                      ).toFixed(1),
                    );
                    startY = Number(
                      Math.max(
                        6,
                        Math.min(
                          84,
                          ((itemRect.top +
                            itemRect.height * 0.5 -
                            canvasRect.top) /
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
                    onUpdateStorytellerTransform({
                      xPct: Number(
                        Math.max(6, Math.min(92, startX + dxPct)).toFixed(1),
                      ),
                      yPct: Number(
                        Math.max(6, Math.min(84, startY + dyPct)).toFixed(1),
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

                const handleStorytellerResizeDown = (
                  event: React.PointerEvent<HTMLButtonElement>,
                ) => {
                  if (
                    !stageLayout?.directorActive ||
                    !onUpdateStorytellerTransform
                  ) {
                    return;
                  }
                  event.stopPropagation();
                  event.preventDefault();
                  setSelectedStageWidget("storyteller");
                  onSelectStorytellerOnStage?.();
                  const startClientX = event.clientX;
                  const startClientY = event.clientY;
                  const startScale = stScale;
                  const invScale = 1 / Math.max(0.15, stageLayout.scale);

                  const onMove = (moveEvent: PointerEvent) => {
                    const delta =
                      ((moveEvent.clientX - startClientX) +
                        (moveEvent.clientY - startClientY)) *
                      invScale *
                      0.005;
                    onUpdateStorytellerTransform({
                      scale: Number(
                        Math.max(0.6, Math.min(1.6, startScale + delta)).toFixed(
                          2,
                        ),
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
                    role="button"
                    tabIndex={0}
                    className={`vt-storyteller-aside ${
                      hasFreeStPos ? "has-free-pos" : ""
                    } ${stageLayout?.directorActive ? "is-selectable" : ""} ${
                      isStSelected ? "is-director-selected" : ""
                    }`}
                    style={
                      hasFreeStPos
                        ? {
                            left: `${snapshot.storyteller.xPct ?? 78}%`,
                            top: `${snapshot.storyteller.yPct ?? 12}%`,
                            right: "auto",
                            transform: `translate(-50%, -50%) scale(${stScale})`,
                          }
                        : stScale !== 1
                          ? {
                              transform: `scale(${stScale})`,
                              transformOrigin: "top right",
                            }
                          : undefined
                    }
                    onPointerDown={handleStorytellerPointerDown}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (stageLayout?.directorActive) {
                        setSelectedStageWidget("storyteller");
                        onSelectStorytellerOnStage?.();
                      } else {
                        setAutoPlay(false);
                        setQaOpen(true);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (stageLayout?.directorActive) {
                          setSelectedStageWidget("storyteller");
                          onSelectStorytellerOnStage?.();
                        } else {
                          setAutoPlay(false);
                          setQaOpen(true);
                        }
                      }
                    }}
                    title={
                      stageLayout?.directorActive
                        ? "按住拖拽自由摆放说书人旁白框，拖右下角可自由缩放"
                        : "点击向说书人检索往期名场面"
                    }
                  >
                    {isStSelected && onRemoveStorytellerFromStage && (
                      <button
                        type="button"
                        className="vt-stage-remove-btn"
                        aria-label="从本拍移除说书人旁白"
                        title="从本拍移除说书人旁白"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedStageWidget(null);
                          onRemoveStorytellerFromStage();
                        }}
                      >
                        ×
                      </button>
                    )}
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
                    {isStSelected && onUpdateStorytellerTransform && (
                      <button
                        type="button"
                        className="vt-resize-handle"
                        aria-label="拖拽缩放说书人旁白框"
                        onPointerDown={handleStorytellerResizeDown}
                        onClick={(e) => e.stopPropagation()}
                      />
                    )}
                  </div>
                );
              })()}

            {/* Engraved Event-Clock-Style Dialogue Preview (shown inside Director Viewfinder or 2D fallback;
                in live 3D screening mode, TheaterDialogueStamp3D engraves this directly into the 3D felt!) */}
            {!curtainCall && (
              <footer
                className={`vt-bottom-dock ${
                  stageLayout?.directorActive ? "is-preview-only" : ""
                } ${useNative3dDialogue ? "is-transport-only" : "is-engraved-stamp"} ${
                  snapshot.customBackdrop ? "over-custom-backdrop" : ""
                }`}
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
            )}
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
