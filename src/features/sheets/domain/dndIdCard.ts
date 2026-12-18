import type { SheetCoreData, SheetEnvelope } from "./types.ts";

export type DndCardVariant = "parchment" | "obsidian";

export type DndAbilityKey = "str" | "dex" | "con" | "int" | "wis" | "cha";

export type DndClassId =
  | "barbarian"
  | "bard"
  | "cleric"
  | "druid"
  | "fighter"
  | "monk"
  | "paladin"
  | "ranger"
  | "rogue"
  | "sorcerer"
  | "warlock"
  | "wizard";

export type DndSpeciesId =
  | "dragonborn"
  | "dwarf"
  | "elf"
  | "gnome"
  | "goliath"
  | "halfling"
  | "human"
  | "orc"
  | "tiefling";

export type DndBackgroundId = "sage" | "soldier" | "criminal" | "acolyte";

export type DndStats = Record<DndAbilityKey, number>;

export interface DndAbilitySpec {
  key: DndAbilityKey;
  label: string;
  zh: string;
}

export interface DndClassSpec {
  id: DndClassId;
  code: string;
  en: string;
  zh: string;
  hitDie: 6 | 8 | 10 | 12;
  primary: string;
  saves: readonly [DndAbilityKey, DndAbilityKey];
  spellAbility: DndAbilityKey | null;
  subclassEn: string;
  subclassZh: string;
  accent: string;
  print: string;
  goldTint: string;
  defaultMasteries: readonly string[];
  defaultStats: Readonly<DndStats>;
  armorNote: string;
}

export interface DndSpeciesSpec {
  id: DndSpeciesId;
  en: string;
  zh: string;
  speed: number;
  size: string;
  trait: string;
}

export interface DndBackgroundSpec {
  id: DndBackgroundId;
  en: string;
  zh: string;
  feat: string;
  featZh: string;
  bonuses: string;
}

export interface DndIdCardDraft {
  enabled: boolean;
  variant: DndCardVariant;
  latinName: string;
  alignment: string;
  classId: DndClassId;
  speciesId: DndSpeciesId;
  backgroundId: DndBackgroundId;
  level: number;
  hasShield: boolean;
  heroicInspiration: boolean;
  stats: DndStats;
  hpCurrent: number;
  deathPass: number;
  deathFail: number;
  masteries: string[];
  perceptionProf: 0 | 1 | 2;
}

export interface DndDerivedStats {
  cls: DndClassSpec;
  species: DndSpeciesSpec;
  background: DndBackgroundSpec;
  level: number;
  pb: number;
  mods: DndStats;
  hpMax: number;
  hpCurrent: number;
  ac: number;
  init: number;
  speed: number;
  passivePerception: number;
  spellDc: number | null;
  spellAtk: number | null;
}

export interface ResolvedDndIdCard {
  variant: DndCardVariant;
  latinName: string;
  alignment: string;
  hasShield: boolean;
  heroicInspiration: boolean;
  stats: DndStats;
  deathPass: number;
  deathFail: number;
  masteries: readonly string[];
  perceptionProf: 0 | 1 | 2;
  derived: DndDerivedStats;
}

export const DND_TEXT_MAX_LENGTH = 48;
export const DND_ALIGNMENT_MAX_LENGTH = 12;

export const DND_ALIGNMENTS: readonly string[] = [
  "LG",
  "NG",
  "CG",
  "LN",
  "N",
  "CN",
  "LE",
  "NE",
  "CE",
] as const;

export const DND_ABILITIES: readonly DndAbilitySpec[] = [
  { key: "str", label: "STR", zh: "力量" },
  { key: "dex", label: "DEX", zh: "敏捷" },
  { key: "con", label: "CON", zh: "体质" },
  { key: "int", label: "INT", zh: "智力" },
  { key: "wis", label: "WIS", zh: "感知" },
  { key: "cha", label: "CHA", zh: "魅力" },
] as const;

export const DND_WEAPON_MASTERIES: readonly { id: string; zh: string }[] = [
  { id: "Cleave", zh: "顺劈" },
  { id: "Graze", zh: "擦伤" },
  { id: "Nick", zh: "轻掠" },
  { id: "Push", zh: "推击" },
  { id: "Sap", zh: "震慑" },
  { id: "Slow", zh: "迟缓" },
  { id: "Topple", zh: "击倒" },
  { id: "Vex", zh: "扰敌" },
] as const;

const VALID_MASTERY_SET = new Set(DND_WEAPON_MASTERIES.map((item) => item.id));

export const DND_CLASSES: readonly DndClassSpec[] = [
  {
    id: "barbarian",
    code: "01",
    en: "BARBARIAN",
    zh: "野蛮人",
    hitDie: 12,
    primary: "STR",
    saves: ["str", "con"],
    spellAbility: null,
    subclassEn: "Path of the Berserker",
    subclassZh: "狂战士道途",
    accent: "#e35b3c",
    print: "#9c2b17",
    goldTint: "#e28a5c",
    defaultMasteries: ["Cleave", "Topple"],
    defaultStats: { str: 17, dex: 14, con: 16, int: 8, wis: 12, cha: 10 },
    armorNote: "无甲防御 10+DEX+CON",
  },
  {
    id: "bard",
    code: "02",
    en: "BARD",
    zh: "吟游诗人",
    hitDie: 8,
    primary: "CHA",
    saves: ["dex", "cha"],
    spellAbility: "cha",
    subclassEn: "College of Lore",
    subclassZh: "逸闻学院",
    accent: "#d1649c",
    print: "#882259",
    goldTint: "#e5a3c4",
    defaultMasteries: [],
    defaultStats: { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 17 },
    armorNote: "轻甲 · 吟游激励",
  },
  {
    id: "cleric",
    code: "03",
    en: "CLERIC",
    zh: "牧师",
    hitDie: 8,
    primary: "WIS",
    saves: ["wis", "cha"],
    spellAbility: "wis",
    subclassEn: "Life Domain",
    subclassZh: "生命领域",
    accent: "#d4a438",
    print: "#8c6511",
    goldTint: "#f2cf72",
    defaultMasteries: [],
    defaultStats: { str: 14, dex: 10, con: 15, int: 10, wis: 17, cha: 12 },
    armorNote: "中/重甲 + 盾牌",
  },
  {
    id: "druid",
    code: "04",
    en: "DRUID",
    zh: "德鲁伊",
    hitDie: 8,
    primary: "WIS",
    saves: ["int", "wis"],
    spellAbility: "wis",
    subclassEn: "Circle of the Land",
    subclassZh: "大地结社",
    accent: "#55a868",
    print: "#266437",
    goldTint: "#9ed698",
    defaultMasteries: [],
    defaultStats: { str: 10, dex: 14, con: 14, int: 12, wis: 17, cha: 8 },
    armorNote: "轻甲 + 盾牌 · 荒野形态",
  },
  {
    id: "fighter",
    code: "05",
    en: "FIGHTER",
    zh: "战士",
    hitDie: 10,
    primary: "STR / DEX",
    saves: ["str", "con"],
    spellAbility: null,
    subclassEn: "Champion",
    subclassZh: "勇士",
    accent: "#b5523b",
    print: "#762719",
    goldTint: "#d99b66",
    defaultMasteries: ["Sap", "Topple", "Vex"],
    defaultStats: { str: 17, dex: 14, con: 16, int: 10, wis: 12, cha: 8 },
    armorNote: "全甲 + 盾牌 · 3 项武器精通",
  },
  {
    id: "monk",
    code: "06",
    en: "MONK",
    zh: "武僧",
    hitDie: 8,
    primary: "DEX / WIS",
    saves: ["str", "dex"],
    spellAbility: null,
    subclassEn: "Warrior of the Open Hand",
    subclassZh: "散打武者",
    accent: "#49a6b8",
    print: "#1c6273",
    goldTint: "#8ad4de",
    defaultMasteries: [],
    defaultStats: { str: 10, dex: 17, con: 14, int: 10, wis: 16, cha: 8 },
    armorNote: "无甲防御 10+DEX+WIS",
  },
  {
    id: "paladin",
    code: "07",
    en: "PALADIN",
    zh: "圣武士",
    hitDie: 10,
    primary: "STR / CHA",
    saves: ["wis", "cha"],
    spellAbility: "cha",
    subclassEn: "Oath of Devotion",
    subclassZh: "奉献之誓",
    accent: "#e2b24b",
    print: "#8f6714",
    goldTint: "#f7d98b",
    defaultMasteries: ["Sap", "Push"],
    defaultStats: { str: 16, dex: 10, con: 14, int: 8, wis: 12, cha: 16 },
    armorNote: "全甲 + 盾牌 · 2 项武器精通",
  },
  {
    id: "ranger",
    code: "08",
    en: "RANGER",
    zh: "游侠",
    hitDie: 10,
    primary: "DEX / WIS",
    saves: ["str", "dex"],
    spellAbility: "wis",
    subclassEn: "Hunter",
    subclassZh: "猎人",
    accent: "#488f5c",
    print: "#1f5932",
    goldTint: "#8dc99a",
    defaultMasteries: ["Slow", "Vex"],
    defaultStats: { str: 12, dex: 17, con: 14, int: 10, wis: 15, cha: 8 },
    armorNote: "轻/中甲 + 盾 · 2 项武器精通",
  },
  {
    id: "rogue",
    code: "09",
    en: "ROGUE",
    zh: "游荡者",
    hitDie: 8,
    primary: "DEX",
    saves: ["dex", "int"],
    spellAbility: null,
    subclassEn: "Thief",
    subclassZh: "盗贼",
    accent: "#708294",
    print: "#334252",
    goldTint: "#aebdc9",
    defaultMasteries: ["Nick", "Vex"],
    defaultStats: { str: 8, dex: 17, con: 14, int: 14, wis: 12, cha: 12 },
    armorNote: "轻甲 · 偷袭 + 2 项武器精通",
  },
  {
    id: "sorcerer",
    code: "10",
    en: "SORCERER",
    zh: "术士",
    hitDie: 6,
    primary: "CHA",
    saves: ["con", "cha"],
    spellAbility: "cha",
    subclassEn: "Draconic Sorcery",
    subclassZh: "龙族血脉",
    accent: "#dc5242",
    print: "#8e1f19",
    goldTint: "#f29479",
    defaultMasteries: [],
    defaultStats: { str: 8, dex: 14, con: 15, int: 10, wis: 12, cha: 17 },
    armorNote: "龙鳞护体 10+DEX+CHA",
  },
  {
    id: "warlock",
    code: "11",
    en: "WARLOCK",
    zh: "邪术师",
    hitDie: 8,
    primary: "CHA",
    saves: ["wis", "cha"],
    spellAbility: "cha",
    subclassEn: "Fiend Patron",
    subclassZh: "邪魔宗主",
    accent: "#9a63de",
    print: "#55238e",
    goldTint: "#cca3ff",
    defaultMasteries: [],
    defaultStats: { str: 8, dex: 14, con: 15, int: 12, wis: 10, cha: 17 },
    armorNote: "轻甲 · 契约魔法（短休恢复）",
  },
  {
    id: "wizard",
    code: "12",
    en: "WIZARD",
    zh: "法师",
    hitDie: 6,
    primary: "INT",
    saves: ["int", "wis"],
    spellAbility: "int",
    subclassEn: "Evoker",
    subclassZh: "塑能学派",
    accent: "#4e8be6",
    print: "#1a4a99",
    goldTint: "#8fbbf7",
    defaultMasteries: [],
    defaultStats: { str: 8, dex: 14, con: 14, int: 17, wis: 13, cha: 10 },
    armorNote: "法术书 · 仪式施法 (C/R/M)",
  },
] as const;

export const DND_SPECIES: readonly DndSpeciesSpec[] = [
  {
    id: "dragonborn",
    en: "Dragonborn",
    zh: "龙裔",
    speed: 30,
    size: "Medium",
    trait: "吐息武器 · 龙裔抗性 · 黑暗视觉 60ft",
  },
  {
    id: "dwarf",
    en: "Dwarf",
    zh: "矮人",
    speed: 30,
    size: "Medium",
    trait: "矮人坚韧 (+1 HP/Lv) · 震颤感知",
  },
  {
    id: "elf",
    en: "Elf",
    zh: "精灵",
    speed: 30,
    size: "Medium",
    trait: "妖精血统 · 精灵血脉法术 · 冥想 4h",
  },
  {
    id: "gnome",
    en: "Gnome",
    zh: "侏儒",
    speed: 30,
    size: "Small",
    trait: "侏儒机敏 (INT/WIS/CHA 豁免优势)",
  },
  {
    id: "goliath",
    en: "Goliath",
    zh: "歌利亚",
    speed: 35,
    size: "Medium",
    trait: "巨人血统 · 移动速度 35ft · 庞大体型",
  },
  {
    id: "halfling",
    en: "Halfling",
    zh: "半身人",
    speed: 30,
    size: "Small",
    trait: "幸运 (重掷自然 1) · 勇敢 · 灵巧",
  },
  {
    id: "human",
    en: "Human",
    zh: "人类",
    speed: 30,
    size: "Medium / Small",
    trait: "足智多谋 (长休获英勇激励) · 额外起源专长",
  },
  {
    id: "orc",
    en: "Orc",
    zh: "兽人",
    speed: 30,
    size: "Medium",
    trait: "肾上腺素冲刺 · 坚韧不屈 (1 HP 留存)",
  },
  {
    id: "tiefling",
    en: "Tiefling",
    zh: "提夫林",
    speed: 30,
    size: "Medium / Small",
    trait: "炼狱遗产法术 · 黑暗视觉 60ft",
  },
] as const;

export const DND_BACKGROUNDS: readonly DndBackgroundSpec[] = [
  {
    id: "sage",
    en: "Sage",
    zh: "智者",
    feat: "Magic Initiate (Wizard)",
    featZh: "魔法学徒（法师）",
    bonuses: "CON / INT / WIS (+2/+1)",
  },
  {
    id: "soldier",
    en: "Soldier",
    zh: "士兵",
    feat: "Savage Attacker",
    featZh: "凶蛮打手",
    bonuses: "STR / DEX / CON (+2/+1)",
  },
  {
    id: "criminal",
    en: "Criminal",
    zh: "罪犯",
    feat: "Alert",
    featZh: "警觉",
    bonuses: "DEX / CON / INT (+2/+1)",
  },
  {
    id: "acolyte",
    en: "Acolyte",
    zh: "侍僧",
    feat: "Magic Initiate (Cleric)",
    featZh: "魔法学徒（牧师）",
    bonuses: "INT / WIS / CHA (+2/+1)",
  },
] as const;

const CLASS_BY_ID = new Map<DndClassId, DndClassSpec>(
  DND_CLASSES.map((item) => [item.id, item]),
);
const SPECIES_BY_ID = new Map<DndSpeciesId, DndSpeciesSpec>(
  DND_SPECIES.map((item) => [item.id, item]),
);
const BACKGROUND_BY_ID = new Map<DndBackgroundId, DndBackgroundSpec>(
  DND_BACKGROUNDS.map((item) => [item.id, item]),
);

export const DEFAULT_DND_STATS: Readonly<DndStats> = {
  str: 8,
  dex: 14,
  con: 14,
  int: 17,
  wis: 13,
  cha: 10,
} as const;

export const DEFAULT_DND_ID_CARD: DndIdCardDraft = {
  enabled: false,
  variant: "parchment",
  latinName: "",
  alignment: "NG",
  classId: "wizard",
  speciesId: "elf",
  backgroundId: "sage",
  level: 5,
  hasShield: false,
  heroicInspiration: false,
  stats: { ...DEFAULT_DND_STATS },
  hpCurrent: 32,
  deathPass: 0,
  deathFail: 0,
  masteries: [],
  perceptionProf: 1,
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

export function dndAbilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function formatSignedMod(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

export function getDndClass(id: unknown): DndClassSpec {
  if (typeof id === "string") {
    const found = CLASS_BY_ID.get(id.trim().toLowerCase() as DndClassId);
    if (found) return found;
  }
  return CLASS_BY_ID.get(DEFAULT_DND_ID_CARD.classId)!;
}

export function getDndSpecies(id: unknown): DndSpeciesSpec {
  if (typeof id === "string") {
    const found = SPECIES_BY_ID.get(id.trim().toLowerCase() as DndSpeciesId);
    if (found) return found;
  }
  return SPECIES_BY_ID.get(DEFAULT_DND_ID_CARD.speciesId)!;
}

export function getDndBackground(id: unknown): DndBackgroundSpec {
  if (typeof id === "string") {
    const found = BACKGROUND_BY_ID.get(
      id.trim().toLowerCase() as DndBackgroundId,
    );
    if (found) return found;
  }
  return BACKGROUND_BY_ID.get(DEFAULT_DND_ID_CARD.backgroundId)!;
}

export function normalizeDndVariant(value: unknown): DndCardVariant {
  if (typeof value === "string" && value.trim().toLowerCase() === "obsidian") {
    return "obsidian";
  }
  return "parchment";
}

export function normalizeDndClassId(value: unknown): DndClassId {
  return getDndClass(value).id;
}

export function normalizeDndSpeciesId(value: unknown): DndSpeciesId {
  return getDndSpecies(value).id;
}

export function normalizeDndBackgroundId(value: unknown): DndBackgroundId {
  return getDndBackground(value).id;
}

export function computeDndDerived(
  input: Pick<
    DndIdCardDraft,
    | "classId"
    | "speciesId"
    | "backgroundId"
    | "level"
    | "hasShield"
    | "stats"
    | "hpCurrent"
    | "perceptionProf"
  >,
): DndDerivedStats {
  const cls = getDndClass(input.classId);
  const species = getDndSpecies(input.speciesId);
  const background = getDndBackground(input.backgroundId);
  const level = clampInt(input.level, 1, 20, 1);
  const pb = Math.ceil(level / 4) + 1;

  const mods: DndStats = {
    str: dndAbilityModifier(input.stats.str),
    dex: dndAbilityModifier(input.stats.dex),
    con: dndAbilityModifier(input.stats.con),
    int: dndAbilityModifier(input.stats.int),
    wis: dndAbilityModifier(input.stats.wis),
    cha: dndAbilityModifier(input.stats.cha),
  };

  const avgGain = Math.floor(cls.hitDie / 2) + 1;
  const dwarfBonus = species.id === "dwarf" ? level : 0;
  const hpMax = Math.max(
    1,
    cls.hitDie + mods.con + (level - 1) * (avgGain + mods.con) + dwarfBonus,
  );
  const hpCurrent = clampInt(input.hpCurrent, 0, hpMax, hpMax);

  let ac = 10 + mods.dex;
  if (cls.id === "barbarian") ac = 10 + mods.dex + mods.con;
  else if (cls.id === "monk") ac = 10 + mods.dex + mods.wis;
  else if (cls.id === "sorcerer") ac = 10 + mods.dex + Math.max(0, mods.cha);
  else if (cls.id === "fighter" || cls.id === "paladin") {
    ac = 16 + (input.hasShield ? 2 : 0);
  } else if (cls.id === "cleric") {
    ac = 14 + Math.min(2, mods.dex) + (input.hasShield ? 2 : 0);
  } else if (cls.id === "ranger" || cls.id === "druid") {
    ac = 13 + Math.min(2, mods.dex) + (input.hasShield ? 2 : 0);
  } else if (cls.id === "rogue" || cls.id === "bard" || cls.id === "warlock") {
    ac = 12 + mods.dex;
  } else if (cls.id === "wizard") {
    ac = 13 + mods.dex;
  }

  const alertBonus = background.id === "criminal" ? pb : 0;
  const init = mods.dex + alertBonus;
  const percLevel = clampInt(input.perceptionProf, 0, 2, 1);
  const passivePerception = 10 + mods.wis + percLevel * pb;

  const spellMod = cls.spellAbility ? mods[cls.spellAbility] : null;
  const spellDc = spellMod !== null ? 8 + spellMod + pb : null;
  const spellAtk = spellMod !== null ? spellMod + pb : null;

  return {
    cls,
    species,
    background,
    level,
    pb,
    mods,
    hpMax,
    hpCurrent,
    ac,
    init,
    speed: species.speed,
    passivePerception,
    spellDc,
    spellAtk,
  };
}

function normalizeMasteries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (VALID_MASTERY_SET.has(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
    if (out.length >= 4) break;
  }
  return out;
}

export function normalizeDndIdCard(raw: unknown): DndIdCardDraft {
  if (!isPlainRecord(raw)) {
    return {
      ...DEFAULT_DND_ID_CARD,
      stats: { ...DEFAULT_DND_STATS },
      masteries: [...DEFAULT_DND_ID_CARD.masteries],
    };
  }
  const classId = normalizeDndClassId(raw.classId);
  const speciesId = normalizeDndSpeciesId(raw.speciesId);
  const backgroundId = normalizeDndBackgroundId(raw.backgroundId);
  const level = clampInt(raw.level, 1, 20, DEFAULT_DND_ID_CARD.level);
  const rawStats = isPlainRecord(raw.stats) ? raw.stats : {};
  const stats: DndStats = {
    str: clampInt(rawStats.str, 3, 20, DEFAULT_DND_STATS.str),
    dex: clampInt(rawStats.dex, 3, 20, DEFAULT_DND_STATS.dex),
    con: clampInt(rawStats.con, 3, 20, DEFAULT_DND_STATS.con),
    int: clampInt(rawStats.int, 3, 20, DEFAULT_DND_STATS.int),
    wis: clampInt(rawStats.wis, 3, 20, DEFAULT_DND_STATS.wis),
    cha: clampInt(rawStats.cha, 3, 20, DEFAULT_DND_STATS.cha),
  };
  const perceptionProf = clampInt(
    raw.perceptionProf,
    0,
    2,
    DEFAULT_DND_ID_CARD.perceptionProf,
  ) as 0 | 1 | 2;
  const previewDerived = computeDndDerived({
    classId,
    speciesId,
    backgroundId,
    level,
    hasShield: raw.hasShield === true,
    stats,
    hpCurrent: typeof raw.hpCurrent === "number" ? raw.hpCurrent : 999,
    perceptionProf,
  });
  const alignment = clampText(raw.alignment, DND_ALIGNMENT_MAX_LENGTH) || DEFAULT_DND_ID_CARD.alignment;

  return {
    enabled: raw.enabled === true,
    variant: normalizeDndVariant(raw.variant),
    latinName: clampText(raw.latinName, DND_TEXT_MAX_LENGTH),
    alignment,
    classId,
    speciesId,
    backgroundId,
    level,
    hasShield: raw.hasShield === true,
    heroicInspiration: raw.heroicInspiration === true,
    stats,
    hpCurrent: clampInt(
      raw.hpCurrent,
      0,
      previewDerived.hpMax,
      previewDerived.hpMax,
    ),
    deathPass: clampInt(raw.deathPass, 0, 3, 0),
    deathFail: clampInt(raw.deathFail, 0, 3, 0),
    masteries: normalizeMasteries(raw.masteries),
    perceptionProf,
  };
}

function readRawDndRecord(sheet: SheetEnvelope): unknown {
  if (sheet.kind !== "pc") return undefined;
  if (sheet.visibility === "gm_only") {
    return sheet.secretOverlay?.secretCore?.dndIdCard;
  }
  return sheet.coreData?.dndIdCard;
}

export function extractSavedDndIdCard(sheet: SheetEnvelope): DndIdCardDraft {
  if (sheet.kind !== "pc") {
    return normalizeDndIdCard(undefined);
  }
  return normalizeDndIdCard(readRawDndRecord(sheet));
}

export function resolveDndIdCard(
  sheet: SheetEnvelope,
): ResolvedDndIdCard | null {
  if (sheet.kind !== "pc") return null;
  const normalized = normalizeDndIdCard(readRawDndRecord(sheet));
  if (!normalized.enabled) return null;
  return {
    variant: normalized.variant,
    latinName: normalized.latinName,
    alignment: normalized.alignment,
    hasShield: normalized.hasShield,
    heroicInspiration: normalized.heroicInspiration,
    stats: normalized.stats,
    deathPass: normalized.deathPass,
    deathFail: normalized.deathFail,
    masteries: normalized.masteries,
    perceptionProf: normalized.perceptionProf,
    derived: computeDndDerived(normalized),
  };
}

export function areDndIdCardDraftsEqual(
  left: DndIdCardDraft,
  right: DndIdCardDraft,
): boolean {
  const normLeft = normalizeDndIdCard(left);
  const normRight = normalizeDndIdCard(right);
  if (
    normLeft.enabled !== normRight.enabled ||
    normLeft.variant !== normRight.variant ||
    normLeft.latinName !== normRight.latinName ||
    normLeft.alignment !== normRight.alignment ||
    normLeft.classId !== normRight.classId ||
    normLeft.speciesId !== normRight.speciesId ||
    normLeft.backgroundId !== normRight.backgroundId ||
    normLeft.level !== normRight.level ||
    normLeft.hasShield !== normRight.hasShield ||
    normLeft.heroicInspiration !== normRight.heroicInspiration ||
    normLeft.hpCurrent !== normRight.hpCurrent ||
    normLeft.deathPass !== normRight.deathPass ||
    normLeft.deathFail !== normRight.deathFail ||
    normLeft.perceptionProf !== normRight.perceptionProf ||
    normLeft.masteries.length !== normRight.masteries.length
  ) {
    return false;
  }
  for (const ab of DND_ABILITIES) {
    if (normLeft.stats[ab.key] !== normRight.stats[ab.key]) return false;
  }
  for (let index = 0; index < normLeft.masteries.length; index++) {
    if (normLeft.masteries[index] !== normRight.masteries[index]) return false;
  }
  return true;
}

export function hasDndIdCardDraftValues(draft: DndIdCardDraft): boolean {
  return !areDndIdCardDraftsEqual(draft, DEFAULT_DND_ID_CARD);
}

export function mergeDndIdCardIntoCoreRecord(
  existingRecord: Record<string, unknown>,
  sheetKind: SheetEnvelope["kind"],
  draft?: DndIdCardDraft,
): Record<string, unknown> {
  if (sheetKind !== "pc" || !draft) {
    return existingRecord;
  }
  const existingRaw = existingRecord.dndIdCard;
  const hadExisting = isPlainRecord(existingRaw);
  const normalized = normalizeDndIdCard(draft);

  if (!hadExisting && !hasDndIdCardDraftValues(normalized)) {
    return existingRecord;
  }

  const nextDndRecord: Record<string, unknown> = {
    ...(hadExisting ? existingRaw : {}),
    enabled: normalized.enabled,
    variant: normalized.variant,
    latinName: normalized.latinName,
    alignment: normalized.alignment,
    classId: normalized.classId,
    speciesId: normalized.speciesId,
    backgroundId: normalized.backgroundId,
    level: normalized.level,
    hasShield: normalized.hasShield,
    heroicInspiration: normalized.heroicInspiration,
    stats: { ...normalized.stats },
    hpCurrent: normalized.hpCurrent,
    deathPass: normalized.deathPass,
    deathFail: normalized.deathFail,
    masteries: [...normalized.masteries],
    perceptionProf: normalized.perceptionProf,
  };

  return {
    ...existingRecord,
    dndIdCard: nextDndRecord,
  };
}

export function mergeDndIdCardIntoCoreData(
  existingCoreData: SheetCoreData,
  sheetKind: SheetEnvelope["kind"],
  draft?: DndIdCardDraft,
): SheetCoreData {
  return mergeDndIdCardIntoCoreRecord(
    existingCoreData,
    sheetKind,
    draft,
  ) as SheetCoreData;
}
