export const THEATER_SCRIPT_VERSION = 1 as const;
export const THEATER_BUNDLE_FORMAT = "veilplay-theater-bundle" as const;

export const PUPPET_SLOTS = [
  "far-left",
  "left",
  "center",
  "right",
  "far-right",
] as const;
export type PuppetSlot = (typeof PUPPET_SLOTS)[number];

export const PUPPET_ENTER_STYLES = ["pop", "slide", "drop"] as const;
export type PuppetEnterStyle = (typeof PUPPET_ENTER_STYLES)[number];

export const PUPPET_POSES = [
  "idle",
  "talk",
  "bounce",
  "shake",
  "flip",
  "lean",
  "flop",
  "peek",
] as const;
export type PuppetPose = (typeof PUPPET_POSES)[number];

export const STICKER_KINDS = [
  "sweat",
  "vein",
  "bang",
  "question",
  "sparkle",
  "gloom",
  "heart",
  "crit",
  "fumble",
] as const;
export type StickerKind = (typeof STICKER_KINDS)[number];

export const CURTAIN_STATES = ["open", "closed", "slam", "peek"] as const;
export type CurtainState = (typeof CURTAIN_STATES)[number];

export const BACKDROP_IDS = [
  "rainy-alley",
  "tavern-night",
  "archive-study",
  "fog-dock",
  "crimson-stage",
] as const;
export type BackdropId = (typeof BACKDROP_IDS)[number];

export const DICE_BADGES = [
  "crit",
  "success",
  "fail",
  "fumble",
  "neutral",
] as const;
export type DiceOutcomeBadge = (typeof DICE_BADGES)[number];

export const SFX_KINDS = [
  "curtain",
  "slam",
  "clack",
  "boing",
  "stamp",
  "sparkle",
  "flip",
  "thunder",
  "wind",
] as const;
export type TheaterSfxKind = (typeof SFX_KINDS)[number];

export const LIGHTING_PRESET_IDS = [
  "afternoon",
  "desk_lamp",
  "moonlit",
  "rainy_skylight",
  "golden_hour",
  "forensic",
] as const;
export type LightingPresetId = (typeof LIGHTING_PRESET_IDS)[number];

export const GOBO_PATTERN_IDS = [
  "flora",
  "blinds",
  "window",
  "lamp",
  "none",
] as const;
export type GoboPatternId = (typeof GOBO_PATTERN_IDS)[number];

export const WEATHER_EFFECT_IDS = [
  "none",
  "breeze",
  "rain",
  "storm",
  "ember",
  "quake",
  "void",
] as const;
export type WeatherEffectId = (typeof WEATHER_EFFECT_IDS)[number];

export const IMPULSE_KINDS = ["thunder", "gust", "tremor"] as const;
export type StageImpulseKind = (typeof IMPULSE_KINDS)[number];

export const PROP_PRESET_ICONS = [
  "key",
  "lantern",
  "revolver",
  "letter",
  "watch",
  "tome",
] as const;
export type PropPresetIcon = (typeof PROP_PRESET_ICONS)[number];

export const PROP_LAYERS = ["front", "mid", "top"] as const;
export type PropStageLayer = (typeof PROP_LAYERS)[number];

export interface CustomLightingOverrides {
  azimuth?: number;
  elevation?: number;
  warmth?: number;
  brightness?: number;
  contrast?: number;
  goboOpacity?: number;
  goboSoft?: number;
  goboSway?: number;
  clouds?: boolean;
  dustEnabled?: boolean;
}

export interface StagePropAsset {
  id: string;
  name: string;
  imageAsset?: string;
  presetIcon?: PropPresetIcon;
  style: "cutout" | "polaroid" | "raw";
}

export interface StageBackdropAsset {
  id: string;
  name: string;
  imageAsset: string;
  style: "cutout" | "raw";
}

export interface StageAtmosphereSpec {
  lightingPreset: LightingPresetId;
  goboPattern?: GoboPatternId;
  weather: WeatherEffectId;
  intensity?: number;
  customLighting?: CustomLightingOverrides;
}

export function defaultAtmosphereForBackdrop(
  backdropId: BackdropId,
): Omit<Required<StageAtmosphereSpec>, "customLighting"> & {
  customLighting?: CustomLightingOverrides;
} {
  switch (backdropId) {
    case "rainy-alley":
      return {
        lightingPreset: "rainy_skylight",
        goboPattern: "window",
        weather: "rain",
        intensity: 0.72,
      };
    case "tavern-night":
      return {
        lightingPreset: "desk_lamp",
        goboPattern: "lamp",
        weather: "ember",
        intensity: 0.62,
      };
    case "archive-study":
      return {
        lightingPreset: "afternoon",
        goboPattern: "flora",
        weather: "breeze",
        intensity: 0.56,
      };
    case "fog-dock":
      return {
        lightingPreset: "moonlit",
        goboPattern: "flora",
        weather: "storm",
        intensity: 0.76,
      };
    default:
      return {
        lightingPreset: "golden_hour",
        goboPattern: "blinds",
        weather: "breeze",
        intensity: 0.48,
      };
  }
}

export interface CastMember {
  id: string;
  name: string;
  title?: string;
  role: "pc" | "npc" | "gm" | "storyteller";
  accentColor: string;
  portraitStyle: "cutout" | "polaroid";
  portraitAsset?: string;
  avatarPreset?: "detective" | "scholar" | "blacksmith" | "storyteller" | "silhouette";
  defaultSlot?: PuppetSlot;
  stickTint?: string;
}

export interface DiceCardSpec {
  actorId: string;
  skill: string;
  notation: string;
  total: number;
  badge: DiceOutcomeBadge;
  hiddenSpoiler?: boolean;
}

export type StageAction =
  | { type: "curtain"; state: CurtainState }
  | { type: "backdrop"; backdropId: BackdropId }
  | {
      type: "enter";
      castId: string;
      slot: PuppetSlot;
      style?: PuppetEnterStyle;
      facing?: "left" | "right";
      xPct?: number;
      yPct?: number;
      scale?: number;
    }
  | { type: "exit"; castId: string; style?: "drop" | "slide" }
  | {
      type: "move";
      castId: string;
      slot: PuppetSlot;
      xPct?: number;
      yPct?: number;
      scale?: number;
    }
  | { type: "pose"; castId: string; pose: PuppetPose }
  | { type: "facing"; castId: string; facing: "left" | "right" }
  | {
      type: "sticker";
      castId: string;
      sticker: StickerKind;
      label?: string;
      offsetX?: number;
      offsetY?: number;
      scale?: number;
      rotation?: number;
    }
  | { type: "clear_sticker"; castId: string }
  | {
      type: "dice";
      card: DiceCardSpec;
      xPct?: number;
      yPct?: number;
      scale?: number;
    }
  | {
      type: "group_check";
      title: string;
      cards: DiceCardSpec[];
      xPct?: number;
      yPct?: number;
      scale?: number;
    }
  | {
      type: "ooc";
      author: string;
      text: string;
      xPct?: number;
      yPct?: number;
      scale?: number;
      rotation?: number;
      paperColor?: string;
      avatarCastId?: string;
      avatarAsset?: string;
    }
  | {
      type: "storyteller";
      text: string;
      mood?: "wry" | "dramatic" | "warm";
      xPct?: number;
      yPct?: number;
      scale?: number;
    }
  | {
      type: "atmosphere";
      lightingPreset?: LightingPresetId;
      goboPattern?: GoboPatternId;
      weather?: WeatherEffectId;
      intensity?: number;
      customLighting?: CustomLightingOverrides;
    }
  | {
      type: "prop_enter";
      propId: string;
      slot: PuppetSlot;
      layer?: PropStageLayer;
      xPct?: number;
      yPct?: number;
      scale?: number;
      rotation?: number;
    }
  | { type: "prop_exit"; propId: string }
  | {
      type: "backdrop_enter";
      backdropId: string;
      xPct?: number;
      yPct?: number;
      scale?: number;
      rotation?: number;
      opacity?: number;
    }
  | { type: "backdrop_exit" }
  | {
      type: "impulse";
      kind: StageImpulseKind;
    }
  | { type: "sfx"; sound: TheaterSfxKind };

export interface BeatSourceRef {
  logLine?: number;
  timestamp?: string;
  diceRollId?: string;
}

export interface TheaterBeat {
  id: string;
  sourceRef?: BeatSourceRef;
  speakerId?: string;
  text?: string;
  layer?: "ic" | "ooc" | "narration";
  autoAdvanceMs?: number;
  actions: StageAction[];
}

export interface TheaterSkit {
  id: string;
  chapterTag: string;
  title: string;
  subtitle?: string;
  campaignDate?: string;
  backdropId: BackdropId;
  atmosphere?: StageAtmosphereSpec;
  introAside?: string;
  beats: TheaterBeat[];
}

export interface TheaterScript {
  version: typeof THEATER_SCRIPT_VERSION;
  id: string;
  title: string;
  campaignName?: string;
  recordedAt?: string;
  storytellerId: string;
  cast: CastMember[];
  props?: StagePropAsset[];
  customBackdrops?: StageBackdropAsset[];
  skits: TheaterSkit[];
}

export interface TheaterBundleManifest {
  format: typeof THEATER_BUNDLE_FORMAT;
  version: typeof THEATER_SCRIPT_VERSION;
  scriptId: string;
  title: string;
  campaignName?: string;
  skitCount: number;
  beatCount: number;
  exportedAt: string;
  assetPaths: string[];
}

export interface TheaterMemoryEntry {
  id: string;
  skitId: string;
  skitIndex: number;
  skitTitle: string;
  beatIndex: number;
  layer: "ic" | "ooc" | "narration";
  speakerName: string;
  text: string;
  tags: string[];
  campaignDate?: string;
}

export interface TheaterMemorySeed {
  version: typeof THEATER_SCRIPT_VERSION;
  scriptId: string;
  title: string;
  campaignName?: string;
  entries: TheaterMemoryEntry[];
}

const SLOT_SET = new Set<string>(PUPPET_SLOTS);
const ENTER_SET = new Set<string>(PUPPET_ENTER_STYLES);
const POSE_SET = new Set<string>(PUPPET_POSES);
const STICKER_SET = new Set<string>(STICKER_KINDS);
const CURTAIN_SET = new Set<string>(CURTAIN_STATES);
const BACKDROP_SET = new Set<string>(BACKDROP_IDS);
const DICE_BADGE_SET = new Set<string>(DICE_BADGES);
const SFX_SET = new Set<string>(SFX_KINDS);
const LIGHTING_SET = new Set<string>(LIGHTING_PRESET_IDS);
const GOBO_SET = new Set<string>(GOBO_PATTERN_IDS);
const WEATHER_SET = new Set<string>(WEATHER_EFFECT_IDS);
const IMPULSE_SET = new Set<string>(IMPULSE_KINDS);
const ROLE_SET = new Set(["pc", "npc", "gm", "storyteller"]);
const LAYER_SET = new Set(["ic", "ooc", "narration"]);
const PRESET_SET = new Set([
  "detective",
  "scholar",
  "blacksmith",
  "storyteller",
  "silhouette",
]);

function expectRecord(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid object at ${path}`);
  }
  return value as Record<string, unknown>;
}

function expectString(
  value: unknown,
  path: string,
  maxLength = 600,
): string {
  if (typeof value !== "string") {
    throw new Error(`Expected string at ${path}`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Expected non-empty string at ${path}`);
  }
  return trimmed.slice(0, maxLength);
}

function optionalString(
  value: unknown,
  maxLength = 600,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

function validateCustomLighting(
  raw: unknown,
): CustomLightingOverrides | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: CustomLightingOverrides = {};
  const clampNum = (v: unknown, lo: number, hi: number, digits = 2) =>
    typeof v === "number" && Number.isFinite(v)
      ? Number(Math.max(lo, Math.min(hi, v)).toFixed(digits))
      : undefined;
  const azimuth = clampNum(r.azimuth, -180, 180, 0);
  const elevation = clampNum(r.elevation, 12, 85, 0);
  const warmth = clampNum(r.warmth, 2200, 9000, 0);
  const brightness = clampNum(r.brightness, 0.35, 1.5, 2);
  const contrast = clampNum(r.contrast, 0.4, 1.8, 2);
  const goboOpacity = clampNum(r.goboOpacity, 0, 1, 2);
  const goboSoft = clampNum(r.goboSoft, 0, 2.5, 2);
  const goboSway = clampNum(r.goboSway, 0, 1.4, 2);
  if (azimuth !== undefined) out.azimuth = azimuth;
  if (elevation !== undefined) out.elevation = elevation;
  if (warmth !== undefined) out.warmth = warmth;
  if (brightness !== undefined) out.brightness = brightness;
  if (contrast !== undefined) out.contrast = contrast;
  if (goboOpacity !== undefined) out.goboOpacity = goboOpacity;
  if (goboSoft !== undefined) out.goboSoft = goboSoft;
  if (goboSway !== undefined) out.goboSway = goboSway;
  if (typeof r.clouds === "boolean") out.clouds = r.clouds;
  if (typeof r.dustEnabled === "boolean") out.dustEnabled = r.dustEnabled;
  return Object.keys(out).length > 0 ? out : undefined;
}

function validateAtmosphereSpec(
  raw: unknown,
  path: string,
  fallbackBackdrop: BackdropId,
): StageAtmosphereSpec {
  const record = expectRecord(raw, path);
  const defaults = defaultAtmosphereForBackdrop(fallbackBackdrop);
  const lightingRaw = optionalString(record.lightingPreset, 32) ?? defaults.lightingPreset;
  if (!LIGHTING_SET.has(lightingRaw)) {
    throw new Error(`Invalid lightingPreset "${lightingRaw}" at ${path}`);
  }
  const goboRaw = optionalString(record.goboPattern, 24);
  if (goboRaw && !GOBO_SET.has(goboRaw)) {
    throw new Error(`Invalid goboPattern "${goboRaw}" at ${path}`);
  }
  const weatherRaw = optionalString(record.weather, 24) ?? defaults.weather;
  if (!WEATHER_SET.has(weatherRaw)) {
    throw new Error(`Invalid weather "${weatherRaw}" at ${path}`);
  }
  const intensity =
    typeof record.intensity === "number" && Number.isFinite(record.intensity)
      ? Math.max(0.1, Math.min(1, Number(record.intensity.toFixed(2))))
      : defaults.intensity;
  const customLighting = validateCustomLighting(record.customLighting);
  return {
    lightingPreset: lightingRaw as LightingPresetId,
    goboPattern: (goboRaw as GoboPatternId | undefined) ?? defaults.goboPattern,
    weather: weatherRaw as WeatherEffectId,
    intensity,
    ...(customLighting ? { customLighting } : {}),
  };
}

function validateDiceCard(raw: unknown, path: string): DiceCardSpec {
  const record = expectRecord(raw, path);
  const badgeRaw = typeof record.badge === "string" ? record.badge : "neutral";
  if (!DICE_BADGE_SET.has(badgeRaw)) {
    throw new Error(`Invalid dice badge at ${path}.badge`);
  }
  const total = Number(record.total);
  if (!Number.isFinite(total)) {
    throw new Error(`Invalid dice total at ${path}.total`);
  }
  return {
    actorId: expectString(record.actorId, `${path}.actorId`, 80),
    skill: expectString(record.skill, `${path}.skill`, 80),
    notation: expectString(record.notation, `${path}.notation`, 40),
    total,
    badge: badgeRaw as DiceOutcomeBadge,
    hiddenSpoiler: Boolean(record.hiddenSpoiler),
  };
}

function validateStageAction(raw: unknown, path: string): StageAction {
  const record = expectRecord(raw, path);
  const type = expectString(record.type, `${path}.type`, 40);
  switch (type) {
    case "curtain": {
      const state = expectString(record.state, `${path}.state`, 20);
      if (!CURTAIN_SET.has(state)) {
        throw new Error(`Invalid curtain state "${state}" at ${path}`);
      }
      return { type: "curtain", state: state as CurtainState };
    }
    case "backdrop": {
      const backdropId = expectString(record.backdropId, `${path}.backdropId`, 40);
      if (!BACKDROP_SET.has(backdropId)) {
        throw new Error(`Invalid backdrop "${backdropId}" at ${path}`);
      }
      return { type: "backdrop", backdropId: backdropId as BackdropId };
    }
    case "enter": {
      const slot = expectString(record.slot, `${path}.slot`, 20);
      if (!SLOT_SET.has(slot)) {
        throw new Error(`Invalid puppet slot "${slot}" at ${path}`);
      }
      const style = optionalString(record.style, 20);
      if (style && !ENTER_SET.has(style)) {
        throw new Error(`Invalid enter style "${style}" at ${path}`);
      }
      const facing =
        record.facing === "left" || record.facing === "right"
          ? record.facing
          : undefined;
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(4, Math.min(96, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(10, Math.min(92, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.45, Math.min(2.2, record.scale)).toFixed(2))
          : undefined;
      return {
        type: "enter",
        castId: expectString(record.castId, `${path}.castId`, 80),
        slot: slot as PuppetSlot,
        style: (style as PuppetEnterStyle | undefined) ?? "pop",
        facing,
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        ...(scale !== undefined ? { scale } : {}),
      };
    }
    case "exit": {
      const style =
        record.style === "slide" || record.style === "drop"
          ? record.style
          : "drop";
      return {
        type: "exit",
        castId: expectString(record.castId, `${path}.castId`, 80),
        style,
      };
    }
    case "move": {
      const slot = expectString(record.slot, `${path}.slot`, 20);
      if (!SLOT_SET.has(slot)) {
        throw new Error(`Invalid puppet slot "${slot}" at ${path}`);
      }
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(4, Math.min(96, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(10, Math.min(92, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.45, Math.min(2.2, record.scale)).toFixed(2))
          : undefined;
      return {
        type: "move",
        castId: expectString(record.castId, `${path}.castId`, 80),
        slot: slot as PuppetSlot,
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        ...(scale !== undefined ? { scale } : {}),
      };
    }
    case "pose": {
      const pose = expectString(record.pose, `${path}.pose`, 20);
      if (!POSE_SET.has(pose)) {
        throw new Error(`Invalid pose "${pose}" at ${path}`);
      }
      return {
        type: "pose",
        castId: expectString(record.castId, `${path}.castId`, 80),
        pose: pose as PuppetPose,
      };
    }
    case "facing": {
      if (record.facing !== "left" && record.facing !== "right") {
        throw new Error(`Invalid facing at ${path}`);
      }
      return {
        type: "facing",
        castId: expectString(record.castId, `${path}.castId`, 80),
        facing: record.facing,
      };
    }
    case "sticker": {
      const sticker = expectString(record.sticker, `${path}.sticker`, 20);
      if (!STICKER_SET.has(sticker)) {
        throw new Error(`Invalid sticker "${sticker}" at ${path}`);
      }
      const offsetX =
        typeof record.offsetX === "number" && Number.isFinite(record.offsetX)
          ? Math.round(Math.max(-220, Math.min(220, record.offsetX)))
          : undefined;
      const offsetY =
        typeof record.offsetY === "number" && Number.isFinite(record.offsetY)
          ? Math.round(Math.max(-180, Math.min(220, record.offsetY)))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.45, Math.min(2.2, record.scale)).toFixed(2))
          : undefined;
      const rotation =
        typeof record.rotation === "number" && Number.isFinite(record.rotation)
          ? Math.round(Math.max(-45, Math.min(45, record.rotation)))
          : undefined;
      return {
        type: "sticker",
        castId: expectString(record.castId, `${path}.castId`, 80),
        sticker: sticker as StickerKind,
        label: optionalString(record.label, 32),
        ...(offsetX !== undefined ? { offsetX } : {}),
        ...(offsetY !== undefined ? { offsetY } : {}),
        ...(scale !== undefined ? { scale } : {}),
        ...(rotation !== undefined ? { rotation } : {}),
      };
    }
    case "clear_sticker":
      return {
        type: "clear_sticker",
        castId: expectString(record.castId, `${path}.castId`, 80),
      };
    case "dice": {
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(6, Math.min(94, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(8, Math.min(88, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.55, Math.min(1.8, record.scale)).toFixed(2))
          : undefined;
      return {
        type: "dice",
        card: validateDiceCard(record.card, `${path}.card`),
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        ...(scale !== undefined ? { scale } : {}),
      };
    }
    case "group_check": {
      if (!Array.isArray(record.cards) || record.cards.length === 0) {
        throw new Error(`group_check requires non-empty cards at ${path}`);
      }
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(6, Math.min(94, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(8, Math.min(88, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.55, Math.min(1.8, record.scale)).toFixed(2))
          : undefined;
      return {
        type: "group_check",
        title: expectString(record.title, `${path}.title`, 80),
        cards: record.cards
          .slice(0, 8)
          .map((card, index) =>
            validateDiceCard(card, `${path}.cards[${index}]`),
          ),
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        ...(scale !== undefined ? { scale } : {}),
      };
    }
    case "ooc": {
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(2, Math.min(92, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(2, Math.min(82, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.55, Math.min(2.2, record.scale)).toFixed(2))
          : undefined;
      const rotation =
        typeof record.rotation === "number" && Number.isFinite(record.rotation)
          ? Number(Math.max(-24, Math.min(24, record.rotation)).toFixed(1))
          : undefined;
      const paperColor = optionalString(record.paperColor, 24);
      const avatarCastId = optionalString(record.avatarCastId, 80);
      const avatarAsset = optionalString(record.avatarAsset, 200);
      if (
        avatarAsset &&
        ((!avatarAsset.startsWith("assets/stickers/") &&
          !avatarAsset.startsWith("assets/puppets/") &&
          !avatarAsset.startsWith("assets/props/")) ||
          avatarAsset.includes(".."))
      ) {
        throw new Error(`Invalid OOC avatarAsset "${avatarAsset}" at ${path}`);
      }
      return {
        type: "ooc",
        author: expectString(record.author, `${path}.author`, 40),
        text: expectString(record.text, `${path}.text`, 200),
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        ...(scale !== undefined ? { scale } : {}),
        ...(rotation !== undefined ? { rotation } : {}),
        ...(paperColor ? { paperColor } : {}),
        ...(avatarCastId ? { avatarCastId } : {}),
        ...(avatarAsset ? { avatarAsset } : {}),
      };
    }
    case "storyteller": {
      const mood =
        record.mood === "wry" ||
        record.mood === "dramatic" ||
        record.mood === "warm"
          ? record.mood
          : "wry";
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(6, Math.min(92, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(6, Math.min(84, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.6, Math.min(1.6, record.scale)).toFixed(2))
          : undefined;
      return {
        type: "storyteller",
        text: expectString(record.text, `${path}.text`, 320),
        mood,
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        ...(scale !== undefined ? { scale } : {}),
      };
    }
    case "atmosphere": {
      const lightingRaw = optionalString(record.lightingPreset, 32);
      if (lightingRaw && !LIGHTING_SET.has(lightingRaw)) {
        throw new Error(`Invalid lightingPreset "${lightingRaw}" at ${path}`);
      }
      const goboRaw = optionalString(record.goboPattern, 24);
      if (goboRaw && !GOBO_SET.has(goboRaw)) {
        throw new Error(`Invalid goboPattern "${goboRaw}" at ${path}`);
      }
      const weatherRaw = optionalString(record.weather, 24);
      if (weatherRaw && !WEATHER_SET.has(weatherRaw)) {
        throw new Error(`Invalid weather "${weatherRaw}" at ${path}`);
      }
      const intensity =
        typeof record.intensity === "number" && Number.isFinite(record.intensity)
          ? Math.max(0.1, Math.min(1, Number(record.intensity.toFixed(2))))
          : undefined;
      const customLighting = validateCustomLighting(record.customLighting);
      return {
        type: "atmosphere",
        lightingPreset: lightingRaw as LightingPresetId | undefined,
        goboPattern: goboRaw as GoboPatternId | undefined,
        weather: weatherRaw as WeatherEffectId | undefined,
        intensity,
        ...(customLighting ? { customLighting } : {}),
      };
    }
    case "prop_enter": {
      const slot = expectString(record.slot, `${path}.slot`, 20);
      if (!SLOT_SET.has(slot)) {
        throw new Error(`Invalid prop slot "${slot}" at ${path}`);
      }
      const layer =
        record.layer === "front" ||
        record.layer === "mid" ||
        record.layer === "top"
          ? record.layer
          : "front";
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(3, Math.min(97, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(4, Math.min(90, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.4, Math.min(2.4, record.scale)).toFixed(2))
          : 1;
      const rotation =
        typeof record.rotation === "number" && Number.isFinite(record.rotation)
          ? Math.round(Math.max(-45, Math.min(45, record.rotation)))
          : 0;
      return {
        type: "prop_enter",
        propId: expectString(record.propId, `${path}.propId`, 80),
        slot: slot as PuppetSlot,
        layer,
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        scale,
        rotation,
      };
    }
    case "prop_exit": {
      return {
        type: "prop_exit",
        propId: expectString(record.propId, `${path}.propId`, 80),
      };
    }
    case "backdrop_enter": {
      const xPct =
        typeof record.xPct === "number" && Number.isFinite(record.xPct)
          ? Number(Math.max(0, Math.min(100, record.xPct)).toFixed(1))
          : undefined;
      const yPct =
        typeof record.yPct === "number" && Number.isFinite(record.yPct)
          ? Number(Math.max(0, Math.min(100, record.yPct)).toFixed(1))
          : undefined;
      const scale =
        typeof record.scale === "number" && Number.isFinite(record.scale)
          ? Number(Math.max(0.3, Math.min(2.5, record.scale)).toFixed(2))
          : 1;
      const rotation =
        typeof record.rotation === "number" && Number.isFinite(record.rotation)
          ? Math.round(Math.max(-30, Math.min(30, record.rotation)))
          : 0;
      const opacity =
        typeof record.opacity === "number" && Number.isFinite(record.opacity)
          ? Number(Math.max(0.15, Math.min(1, record.opacity)).toFixed(2))
          : 1;
      return {
        type: "backdrop_enter",
        backdropId: expectString(record.backdropId, `${path}.backdropId`, 80),
        ...(xPct !== undefined ? { xPct } : {}),
        ...(yPct !== undefined ? { yPct } : {}),
        scale,
        rotation,
        opacity,
      };
    }
    case "backdrop_exit": {
      return { type: "backdrop_exit" };
    }
    case "impulse": {
      const kind = expectString(record.kind, `${path}.kind`, 24);
      if (!IMPULSE_SET.has(kind)) {
        throw new Error(`Invalid impulse kind "${kind}" at ${path}`);
      }
      return { type: "impulse", kind: kind as StageImpulseKind };
    }
    case "sfx": {
      const sound = expectString(record.sound, `${path}.sound`, 24);
      if (!SFX_SET.has(sound)) {
        throw new Error(`Invalid sfx "${sound}" at ${path}`);
      }
      return { type: "sfx", sound: sound as TheaterSfxKind };
    }
    default:
      throw new Error(`Unsupported stage action "${type}" at ${path}`);
  }
}

export function validateTheaterScript(raw: unknown): TheaterScript {
  const root = expectRecord(raw, "script");
  if (root.version !== THEATER_SCRIPT_VERSION) {
    throw new Error(
      `Unsupported TheaterScript version: ${String(root.version)}`,
    );
  }
  if (!Array.isArray(root.cast) || root.cast.length === 0) {
    throw new Error("TheaterScript requires at least one cast member");
  }
  if (root.cast.length > 40) {
    throw new Error("TheaterScript cast exceeds maximum of 40 members");
  }
  if (!Array.isArray(root.skits) || root.skits.length === 0) {
    throw new Error("TheaterScript requires at least one skit");
  }
  if (root.skits.length > 40) {
    throw new Error("TheaterScript skits exceed maximum of 40");
  }

  const seenCastIds = new Set<string>();
  const cast: CastMember[] = root.cast.map((item, index) => {
    const path = `script.cast[${index}]`;
    const record = expectRecord(item, path);
    const id = expectString(record.id, `${path}.id`, 80);
    if (seenCastIds.has(id)) {
      throw new Error(`Duplicate cast id "${id}"`);
    }
    seenCastIds.add(id);
    const role = expectString(record.role, `${path}.role`, 24);
    if (!ROLE_SET.has(role)) {
      throw new Error(`Invalid cast role "${role}" at ${path}`);
    }
    const portraitStyle =
      record.portraitStyle === "polaroid" ? "polaroid" : "cutout";
    const defaultSlot = optionalString(record.defaultSlot, 20);
    const avatarPreset = optionalString(record.avatarPreset, 24);
    const portraitAsset = optionalString(record.portraitAsset, 200);
    if (
      portraitAsset &&
      (!portraitAsset.startsWith("assets/puppets/") ||
        portraitAsset.includes(".."))
    ) {
      throw new Error(`Invalid portraitAsset path "${portraitAsset}" at ${path}`);
    }
    return {
      id,
      name: expectString(record.name, `${path}.name`, 48),
      title: optionalString(record.title, 48),
      role: role as CastMember["role"],
      accentColor: optionalString(record.accentColor, 32) ?? "#c24b3a",
      portraitStyle,
      portraitAsset,
      avatarPreset:
        avatarPreset && PRESET_SET.has(avatarPreset)
          ? (avatarPreset as CastMember["avatarPreset"])
          : undefined,
      defaultSlot:
        defaultSlot && SLOT_SET.has(defaultSlot)
          ? (defaultSlot as PuppetSlot)
          : undefined,
      stickTint: optionalString(record.stickTint, 32),
    };
  });

  const storytellerId = expectString(root.storytellerId, "script.storytellerId", 80);
  if (!seenCastIds.has(storytellerId)) {
    throw new Error(`storytellerId "${storytellerId}" is not in cast`);
  }

  let totalBeats = 0;
  const skits: TheaterSkit[] = root.skits.map((rawSkit, skitIndex) => {
    const path = `script.skits[${skitIndex}]`;
    const record = expectRecord(rawSkit, path);
    const backdropId = expectString(record.backdropId, `${path}.backdropId`, 40);
    if (!BACKDROP_SET.has(backdropId)) {
      throw new Error(`Invalid backdrop "${backdropId}" at ${path}`);
    }
    if (!Array.isArray(record.beats) || record.beats.length === 0) {
      throw new Error(`Skit requires at least one beat at ${path}`);
    }
    totalBeats += record.beats.length;
    if (totalBeats > 2000) {
      throw new Error("TheaterScript exceeds maximum of 2000 beats");
    }

    const beats: TheaterBeat[] = record.beats.map((rawBeat, beatIndex) => {
      const beatPath = `${path}.beats[${beatIndex}]`;
      const beatRecord = expectRecord(rawBeat, beatPath);
      const speakerId = optionalString(beatRecord.speakerId, 80);
      if (speakerId && !seenCastIds.has(speakerId)) {
        throw new Error(`Unknown speakerId "${speakerId}" at ${beatPath}`);
      }
      const layerRaw = optionalString(beatRecord.layer, 20);
      const layer =
        layerRaw && LAYER_SET.has(layerRaw)
          ? (layerRaw as TheaterBeat["layer"])
          : "ic";
      const rawActions = Array.isArray(beatRecord.actions)
        ? beatRecord.actions
        : [];
      const actions = rawActions.map((action, actionIndex) =>
        validateStageAction(action, `${beatPath}.actions[${actionIndex}]`),
      );
      let sourceRef: BeatSourceRef | undefined;
      if (beatRecord.sourceRef && typeof beatRecord.sourceRef === "object") {
        const refObj = beatRecord.sourceRef as Record<string, unknown>;
        sourceRef = {
          logLine:
            typeof refObj.logLine === "number" && Number.isInteger(refObj.logLine)
              ? refObj.logLine
              : undefined,
          timestamp: optionalString(refObj.timestamp, 40),
          diceRollId: optionalString(refObj.diceRollId, 80),
        };
      }
      const autoAdvanceMs =
        typeof beatRecord.autoAdvanceMs === "number" &&
        Number.isFinite(beatRecord.autoAdvanceMs)
          ? Math.max(800, Math.min(20000, Math.round(beatRecord.autoAdvanceMs)))
          : undefined;

      return {
        id: expectString(beatRecord.id, `${beatPath}.id`, 80),
        sourceRef,
        speakerId,
        text: optionalString(beatRecord.text, 1000),
        layer,
        autoAdvanceMs,
        actions,
      };
    });

    return {
      id: expectString(record.id, `${path}.id`, 80),
      chapterTag: expectString(record.chapterTag, `${path}.chapterTag`, 40),
      title: expectString(record.title, `${path}.title`, 120),
      subtitle: optionalString(record.subtitle, 160),
      campaignDate: optionalString(record.campaignDate, 64),
      backdropId: backdropId as BackdropId,
      atmosphere: record.atmosphere
        ? validateAtmosphereSpec(
            record.atmosphere,
            `${path}.atmosphere`,
            backdropId as BackdropId,
          )
        : undefined,
      introAside: optionalString(record.introAside, 320),
      beats,
    };
  });

  const rawProps = Array.isArray(root.props) ? root.props : [];
  const props: StagePropAsset[] | undefined =
    rawProps.length > 0
      ? rawProps.slice(0, 80).map((item, idx) => {
          const pPath = `script.props[${idx}]`;
          const rec = expectRecord(item, pPath);
          const imageAsset = optionalString(rec.imageAsset, 200);
          if (
            imageAsset &&
            (!imageAsset.startsWith("assets/props/") ||
              imageAsset.includes(".."))
          ) {
            throw new Error(`Invalid prop imageAsset "${imageAsset}" at ${pPath}`);
          }
          const style =
            rec.style === "polaroid" || rec.style === "raw"
              ? rec.style
              : "cutout";
          const presetRaw = optionalString(rec.presetIcon, 24);
          const presetIcon =
            presetRaw &&
            (PROP_PRESET_ICONS as readonly string[]).includes(presetRaw)
              ? (presetRaw as PropPresetIcon)
              : undefined;
          return {
            id: expectString(rec.id, `${pPath}.id`, 80),
            name: expectString(rec.name, `${pPath}.name`, 48),
            imageAsset,
            presetIcon,
            style,
          };
        })
      : undefined;

  const rawBackdrops = Array.isArray(root.customBackdrops)
    ? root.customBackdrops
    : [];
  const customBackdrops: StageBackdropAsset[] | undefined =
    rawBackdrops.length > 0
      ? rawBackdrops.slice(0, 40).map((item, idx) => {
          const bPath = `script.customBackdrops[${idx}]`;
          const rec = expectRecord(item, bPath);
          const imageAsset = expectString(
            rec.imageAsset,
            `${bPath}.imageAsset`,
            200,
          );
          if (
            !imageAsset.startsWith("assets/backdrops/") ||
            imageAsset.includes("..")
          ) {
            throw new Error(
              `Invalid customBackdrop imageAsset "${imageAsset}" at ${bPath}`,
            );
          }
          const style = rec.style === "raw" ? "raw" : "cutout";
          return {
            id: expectString(rec.id, `${bPath}.id`, 80),
            name: expectString(rec.name, `${bPath}.name`, 48),
            imageAsset,
            style,
          };
        })
      : undefined;

  return {
    version: THEATER_SCRIPT_VERSION,
    id: expectString(root.id, "script.id", 80),
    title: expectString(root.title, "script.title", 120),
    campaignName: optionalString(root.campaignName, 120),
    recordedAt: optionalString(root.recordedAt, 64),
    storytellerId,
    cast,
    ...(props ? { props } : {}),
    ...(customBackdrops ? { customBackdrops } : {}),
    skits,
  };
}

export function buildMemorySeed(script: TheaterScript): TheaterMemorySeed {
  const castById = new Map(script.cast.map((member) => [member.id, member]));
  const entries: TheaterMemoryEntry[] = [];

  script.skits.forEach((skit, skitIndex) => {
    skit.beats.forEach((beat, beatIndex) => {
      const tags = [`skit:${skit.id}`, `layer:${beat.layer ?? "ic"}`];
      if (beat.text) {
        const speaker = beat.speakerId ? castById.get(beat.speakerId) : undefined;
        for (const action of beat.actions) {
          if (action.type === "dice") {
            tags.push(`dice:${action.card.badge}`, `skill:${action.card.skill}`);
          } else if (action.type === "group_check") {
            tags.push("dice:group_check");
          }
        }
        entries.push({
          id: `${skit.id}:${beat.id}`,
          skitId: skit.id,
          skitIndex,
          skitTitle: skit.title,
          beatIndex,
          layer: beat.layer ?? "ic",
          speakerName: speaker?.name ?? "旁白",
          text: beat.text,
          tags: Array.from(new Set(tags)),
          campaignDate: skit.campaignDate,
        });
      }

      for (const action of beat.actions) {
        if (action.type === "ooc") {
          entries.push({
            id: `${skit.id}:${beat.id}:ooc`,
            skitId: skit.id,
            skitIndex,
            skitTitle: skit.title,
            beatIndex,
            layer: "ooc",
            speakerName: action.author,
            text: action.text,
            tags: [`skit:${skit.id}`, "layer:ooc", "banter"],
            campaignDate: skit.campaignDate,
          });
        }
        if (action.type === "dice") {
          const actor = castById.get(action.card.actorId);
          entries.push({
            id: `${skit.id}:${beat.id}:dice`,
            skitId: skit.id,
            skitIndex,
            skitTitle: skit.title,
            beatIndex,
            layer: "ic",
            speakerName: actor?.name ?? action.card.actorId,
            text: `${actor?.name ?? action.card.actorId} 进行「${action.card.skill}」检定（${action.card.notation} = ${action.card.total}，${action.card.badge}）`,
            tags: [
              `skit:${skit.id}`,
              "layer:ic",
              `dice:${action.card.badge}`,
              ...(action.card.hiddenSpoiler ? ["secret:gm_reveal"] : []),
            ],
            campaignDate: skit.campaignDate,
          });
        }
      }
    });
  });

  return {
    version: THEATER_SCRIPT_VERSION,
    scriptId: script.id,
    title: script.title,
    campaignName: script.campaignName,
    entries,
  };
}
