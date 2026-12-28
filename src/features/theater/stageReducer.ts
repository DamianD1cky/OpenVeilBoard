import {
  defaultAtmosphereForBackdrop,
  type BackdropId,
  type CurtainState,
  type CustomLightingOverrides,
  type DiceCardSpec,
  type GoboPatternId,
  type LightingPresetId,
  type PropStageLayer,
  type PuppetEnterStyle,
  type PuppetPose,
  type PuppetSlot,
  type StageImpulseKind,
  type StickerKind,
  type TheaterBeat,
  type TheaterScript,
  type TheaterSfxKind,
  type TheaterSkit,
  type WeatherEffectId,
} from "./ir.ts";

export interface PropOnStage {
  propId: string;
  slot: PuppetSlot;
  layer: PropStageLayer;
  xPct?: number;
  yPct?: number;
  scale: number;
  rotation: number;
}

export interface CustomBackdropOnStage {
  backdropId: string;
  xPct: number;
  yPct: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export interface PuppetStickerState {
  index: number;
  sticker: StickerKind;
  label?: string;
  offsetX?: number;
  offsetY?: number;
  scale?: number;
  rotation?: number;
}

export interface PuppetOnStage {
  castId: string;
  slot: PuppetSlot;
  xPct?: number;
  yPct?: number;
  scale: number;
  facing: "left" | "right";
  pose: PuppetPose;
  enterStyle: PuppetEnterStyle;
  enteredAtBeat: number;
  stickers: PuppetStickerState[];
  sticker?: StickerKind;
  stickerLabel?: string;
  stickerOffsetX?: number;
  stickerOffsetY?: number;
  stickerScale?: number;
  stickerRotation?: number;
  speaking: boolean;
  dimmed: boolean;
}

export interface OocStickyNote {
  id: string;
  oocIndex: number;
  author: string;
  text: string;
  xPct?: number;
  yPct?: number;
  scale: number;
  rotation: number;
  paperColor: string;
  avatarCastId?: string;
  avatarAsset?: string;
}

export interface StorytellerBoxState {
  active: boolean;
  text: string;
  mood: "wry" | "dramatic" | "warm";
  xPct?: number;
  yPct?: number;
  scale: number;
}

export interface DicePitTransform {
  xPct?: number;
  yPct?: number;
  scale: number;
}

export interface ResolvedStageAtmosphere {
  lightingPreset: LightingPresetId;
  goboPattern: GoboPatternId;
  weather: WeatherEffectId;
  intensity: number;
  customLighting?: CustomLightingOverrides;
}

export interface StageSnapshot {
  skit: TheaterSkit;
  skitIndex: number;
  beatIndex: number;
  totalBeats: number;
  titleCardVisible: boolean;
  curtain: CurtainState;
  backdropId: BackdropId;
  customBackdrop?: CustomBackdropOnStage;
  atmosphere: ResolvedStageAtmosphere;
  impulse?: StageImpulseKind;
  puppets: PuppetOnStage[];
  propsOnStage: PropOnStage[];
  activeDiceCards: DiceCardSpec[];
  diceTransform?: DicePitTransform;
  groupCheckTitle?: string;
  oocNotes: OocStickyNote[];
  storyteller: StorytellerBoxState;
  currentBeat?: TheaterBeat;
  pendingSfx: TheaterSfxKind[];
}

function resolveInitialAtmosphere(skit: TheaterSkit): ResolvedStageAtmosphere {
  const defaults = defaultAtmosphereForBackdrop(skit.backdropId);
  return {
    lightingPreset: skit.atmosphere?.lightingPreset ?? defaults.lightingPreset,
    goboPattern: skit.atmosphere?.goboPattern ?? defaults.goboPattern,
    weather: skit.atmosphere?.weather ?? defaults.weather,
    intensity: skit.atmosphere?.intensity ?? defaults.intensity,
    customLighting: skit.atmosphere?.customLighting
      ? { ...skit.atmosphere.customLighting }
      : undefined,
  };
}

export function defaultFacingForSlot(slot: PuppetSlot): "left" | "right" {
  return slot === "right" || slot === "far-right" ? "left" : "right";
}

export function computeStageState(
  script: TheaterScript,
  skitIndex: number,
  beatIndex: number,
): StageSnapshot {
  const safeSkitIndex = Math.max(
    0,
    Math.min(script.skits.length - 1, skitIndex),
  );
  const skit = script.skits[safeSkitIndex];
  const totalBeats = skit.beats.length;
  const clampedBeatIndex = Math.max(-1, Math.min(totalBeats - 1, beatIndex));

  if (clampedBeatIndex < 0) {
    return {
      skit,
      skitIndex: safeSkitIndex,
      beatIndex: -1,
      totalBeats,
      titleCardVisible: true,
      curtain: "closed",
      backdropId: skit.backdropId,
      atmosphere: resolveInitialAtmosphere(skit),
      puppets: [],
      propsOnStage: [],
      activeDiceCards: [],
      oocNotes: [],
      storyteller: {
        active: Boolean(skit.introAside),
        text: skit.introAside ?? "",
        mood: "wry",
        scale: 1,
      },
      pendingSfx: ["clack"],
    };
  }

  let curtain: CurtainState = "open";
  let backdropId: BackdropId = skit.backdropId;
  let customBackdrop: CustomBackdropOnStage | undefined;
  let atmosphere: ResolvedStageAtmosphere = resolveInitialAtmosphere(skit);
  let impulse: StageImpulseKind | undefined;
  const puppetMap = new Map<string, PuppetOnStage>();
  const propMap = new Map<string, PropOnStage>();
  let activeDiceCards: DiceCardSpec[] = [];
  let diceTransform: DicePitTransform | undefined;
  let groupCheckTitle: string | undefined;
  const oocNotes: OocStickyNote[] = [];
  let storyteller: StorytellerBoxState = {
    active: false,
    text: "",
    mood: "wry",
    scale: 1,
  };
  let pendingSfx: TheaterSfxKind[] = [];

  for (let idx = 0; idx <= clampedBeatIndex; idx += 1) {
    const beat = skit.beats[idx];
    const isFinalBeat = idx === clampedBeatIndex;

    activeDiceCards = [];
    diceTransform = undefined;
    groupCheckTitle = undefined;
    oocNotes.length = 0;
    storyteller = { active: false, text: "", mood: "wry", scale: 1 };
    if (isFinalBeat) {
      pendingSfx = [];
      impulse = undefined;
    }

    for (const puppet of puppetMap.values()) {
      if (
        puppet.pose === "talk" ||
        puppet.pose === "bounce" ||
        puppet.pose === "shake"
      ) {
        puppet.pose = "idle";
      }
      if (puppet.stickers.length > 0 || puppet.sticker) {
        puppet.stickers = [];
        puppet.sticker = undefined;
        puppet.stickerLabel = undefined;
        puppet.stickerOffsetX = undefined;
        puppet.stickerOffsetY = undefined;
        puppet.stickerScale = undefined;
        puppet.stickerRotation = undefined;
      }
    }

    for (const action of beat.actions) {
      switch (action.type) {
        case "curtain":
          curtain = action.state;
          if (isFinalBeat) {
            pendingSfx.push(action.state === "slam" ? "slam" : "curtain");
          }
          break;
        case "backdrop":
          backdropId = action.backdropId;
          break;
        case "atmosphere": {
          const presetChanged =
            Boolean(action.lightingPreset) &&
            action.lightingPreset !== atmosphere.lightingPreset;
          const baseCustom = presetChanged
            ? undefined
            : atmosphere.customLighting;
          const mergedCustom = action.customLighting
            ? { ...(baseCustom ?? {}), ...action.customLighting }
            : baseCustom;
          atmosphere = {
            lightingPreset: action.lightingPreset ?? atmosphere.lightingPreset,
            goboPattern: action.goboPattern ?? atmosphere.goboPattern,
            weather: action.weather ?? atmosphere.weather,
            intensity: action.intensity ?? atmosphere.intensity,
            customLighting: mergedCustom,
          };
          if (isFinalBeat) {
            if (action.weather === "storm") pendingSfx.push("thunder");
          }
          break;
        }
        case "prop_enter":
          propMap.set(action.propId, {
            propId: action.propId,
            slot: action.slot,
            layer: action.layer ?? "front",
            xPct: action.xPct,
            yPct: action.yPct,
            scale: action.scale ?? 1,
            rotation: action.rotation ?? 0,
          });
          if (isFinalBeat) pendingSfx.push("clack");
          break;
        case "prop_exit":
          propMap.delete(action.propId);
          break;
        case "backdrop_enter":
          customBackdrop = {
            backdropId: action.backdropId,
            xPct: action.xPct ?? 50,
            yPct: action.yPct ?? 46,
            scale: action.scale ?? 1,
            rotation: action.rotation ?? 0,
            opacity: action.opacity ?? 1,
          };
          if (isFinalBeat) pendingSfx.push("clack");
          break;
        case "backdrop_exit":
          customBackdrop = undefined;
          break;
        case "impulse":
          if (isFinalBeat) {
            impulse = action.kind;
            if (action.kind === "thunder") pendingSfx.push("thunder");
            else if (action.kind === "gust") pendingSfx.push("wind");
            else pendingSfx.push("slam");
          }
          break;
        case "enter": {
          const facing = action.facing ?? defaultFacingForSlot(action.slot);
          puppetMap.set(action.castId, {
            castId: action.castId,
            slot: action.slot,
            xPct: action.xPct,
            yPct: action.yPct,
            scale: action.scale ?? 1,
            facing,
            pose: "bounce",
            enterStyle: action.style ?? "pop",
            enteredAtBeat: idx,
            stickers: [],
            speaking: false,
            dimmed: false,
          });
          if (isFinalBeat) {
            pendingSfx.push("boing");
          }
          break;
        }
        case "exit":
          puppetMap.delete(action.castId);
          break;
        case "move": {
          const existing = puppetMap.get(action.castId);
          if (existing) {
            existing.slot = action.slot;
            if (
              action.xPct === undefined &&
              action.yPct === undefined &&
              action.scale === undefined
            ) {
              existing.xPct = undefined;
              existing.yPct = undefined;
            } else {
              if (action.xPct !== undefined) existing.xPct = action.xPct;
              if (action.yPct !== undefined) existing.yPct = action.yPct;
              if (action.scale !== undefined) existing.scale = action.scale;
            }
          }
          break;
        }
        case "pose": {
          const existing = puppetMap.get(action.castId);
          if (existing) {
            existing.pose = action.pose;
            if (isFinalBeat && action.pose === "flip") {
              pendingSfx.push("flip");
            }
          }
          break;
        }
        case "facing": {
          const existing = puppetMap.get(action.castId);
          if (existing) {
            existing.facing = action.facing;
          }
          break;
        }
        case "sticker": {
          const existing = puppetMap.get(action.castId);
          if (existing) {
            const nextEntry: PuppetStickerState = {
              index: existing.stickers.length,
              sticker: action.sticker,
              label: action.label,
              offsetX: action.offsetX,
              offsetY: action.offsetY,
              scale: action.scale,
              rotation: action.rotation,
            };
            existing.stickers = [...existing.stickers, nextEntry];
            existing.sticker = action.sticker;
            existing.stickerLabel = action.label;
            existing.stickerOffsetX = action.offsetX;
            existing.stickerOffsetY = action.offsetY;
            existing.stickerScale = action.scale;
            existing.stickerRotation = action.rotation;
            if (
              isFinalBeat &&
              (action.sticker === "fumble" || action.sticker === "crit")
            ) {
              pendingSfx.push(action.sticker === "crit" ? "sparkle" : "stamp");
            }
          }
          break;
        }
        case "clear_sticker": {
          const existing = puppetMap.get(action.castId);
          if (existing) {
            existing.stickers = [];
            existing.sticker = undefined;
            existing.stickerLabel = undefined;
            existing.stickerOffsetX = undefined;
            existing.stickerOffsetY = undefined;
            existing.stickerScale = undefined;
            existing.stickerRotation = undefined;
          }
          break;
        }
        case "dice":
          activeDiceCards = [action.card];
          diceTransform = {
            xPct: action.xPct,
            yPct: action.yPct,
            scale: action.scale ?? 1,
          };
          if (isFinalBeat) {
            pendingSfx.push(
              action.card.badge === "crit" ? "sparkle" : "stamp",
            );
          }
          break;
        case "group_check":
          groupCheckTitle = action.title;
          activeDiceCards = action.cards.slice();
          diceTransform = {
            xPct: action.xPct,
            yPct: action.yPct,
            scale: action.scale ?? 1,
          };
          if (isFinalBeat) {
            pendingSfx.push("stamp");
          }
          break;
        case "ooc": {
          const oocIdx = oocNotes.length;
          oocNotes.push({
            id: `${beat.id}-ooc-${oocIdx}`,
            oocIndex: oocIdx,
            author: action.author,
            text: action.text,
            xPct: action.xPct,
            yPct: action.yPct,
            scale: action.scale ?? 1,
            rotation:
              action.rotation ?? (oocIdx % 2 === 0 ? -2.2 : 1.8),
            paperColor: action.paperColor ?? "yellow",
            avatarCastId: action.avatarCastId,
            avatarAsset: action.avatarAsset,
          });
          if (oocNotes.length > 4) {
            oocNotes.shift();
          }
          break;
        }
        case "storyteller":
          storyteller = {
            active: true,
            text: action.text,
            mood: action.mood ?? "wry",
            xPct: action.xPct,
            yPct: action.yPct,
            scale: action.scale ?? 1,
          };
          break;
        case "sfx":
          if (isFinalBeat) {
            pendingSfx.push(action.sound);
          }
          break;
      }
    }

    if (beat.speakerId) {
      const speakerPuppet = puppetMap.get(beat.speakerId);
      if (speakerPuppet && speakerPuppet.pose === "idle") {
        speakerPuppet.pose = "talk";
      }
    }
  }

  const currentBeat = skit.beats[clampedBeatIndex];
  const hasActiveSpeaker = Boolean(
    currentBeat.speakerId && puppetMap.has(currentBeat.speakerId),
  );

  const puppets: PuppetOnStage[] = Array.from(puppetMap.values()).map(
    (puppet) => {
      const speaking = Boolean(
        currentBeat.speakerId && puppet.castId === currentBeat.speakerId,
      );
      return {
        ...puppet,
        speaking,
        dimmed: hasActiveSpeaker && !speaking && puppet.pose !== "peek",
      };
    },
  );

  return {
    skit,
    skitIndex: safeSkitIndex,
    beatIndex: clampedBeatIndex,
    totalBeats,
    titleCardVisible: false,
    curtain,
    backdropId,
    customBackdrop,
    atmosphere,
    impulse,
    puppets,
    propsOnStage: Array.from(propMap.values()),
    activeDiceCards,
    diceTransform,
    groupCheckTitle,
    oocNotes,
    storyteller,
    currentBeat,
    pendingSfx: Array.from(new Set(pendingSfx)),
  };
}
