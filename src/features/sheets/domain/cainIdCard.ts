import type { SheetCoreData, SheetEnvelope } from "./types.ts";

export type CainCardStyle = "generic" | "cain";

export type CainCardVariant = "classic" | "obsidian";

export type CainBlasphemyId =
  | "tension"
  | "ardence"
  | "flux"
  | "vector"
  | "gate"
  | "smother"
  | "whisper"
  | "edit"
  | "bind"
  | "palace"
  | "jaunt"
  | "sympathy"
  | "tongue"
  | "track"
  | "wire"
  | "mother";

export type CainCategory = "I" | "II" | "III" | "IV" | "V" | "VI" | "VII";

export type CainBlasphemySource = "CAIN 1.3" | "GFF3";

export interface CainObsidianPlateSpec {
  accent: string;
  ar: number;
  h: string;
  top: string;
  bottom: string;
  right: string;
  darkRelief: boolean;
  mirrorX: boolean;
}

export interface CainBlasphemySpec {
  index: number;
  id: CainBlasphemyId;
  code: string;
  roman: string;
  zh: string;
  en: string;
  page: number;
  source: CainBlasphemySource;
  tier: 0 | 1 | 2 | 3;
  spriteX: number;
  spriteY: number;
  accent: string;
  print: string;
  ability: string;
  effectDesc: string;
  obsidian: CainObsidianPlateSpec;
}

export interface CainIdCardDraft {
  enabled: boolean;
  variant: CainCardVariant;
  blasphemy: CainBlasphemyId;
  category: CainCategory;
  agenda: string;
  latinName: string;
}

export interface ResolvedCainIdCard {
  variant: CainCardVariant;
  blasphemy: CainBlasphemySpec;
  category: CainCategory;
  agenda: string;
  latinName: string;
}

export const CAIN_CATEGORIES: readonly CainCategory[] = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
] as const;

export const CAIN_CATEGORY_TITLES: Readonly<Record<CainCategory, string>> = {
  I: "IMP",
  II: "GEIST",
  III: "REVENANT",
  IV: "WRAITH",
  V: "DEMON",
  VI: "GOD",
  VII: "DEMON GOD",
};

export const CAIN_AGENDA_SUGGESTIONS: readonly string[] = [
  "野兽 BEAST",
  "宿命 DOOMED",
  "纵火狂 FIREBUG",
  "守护者 GUARDIAN",
  "独行者 LONER",
  "信徒 FAITHFUL",
  "强硬派 HARDLINE",
  "节制 TEMPERANCE",
  "火炬 TORCH",
  "暗影 SHADOW",
  "术士 SORCERER",
  "鸣禽 SONGBIRD",
  "机械 MACHINE",
  "摇篮 CRADLE",
  "人偶 DOLL",
  "破碎 BROKEN",
] as const;

export const CAIN_AGENDA_MAX_LENGTH = 40;
export const CAIN_LATIN_NAME_MAX_LENGTH = 48;

const CAIN_TIER_COLORS: readonly [string, string][] = [
  ["#ff5945", "#aa231c"],
  ["#ffb043", "#985004"],
  ["#6daaff", "#164ca0"],
  ["#ce94ff", "#622581"],
] as const;

export const CAIN_OBSIDIAN_SUBSTRATE_LAYOUT = {
  frameLeft: 36,
  frameRight: 964,
  frameTop: 36,
  frameBottom: 595,
  dividerX: 462,
  zhCenterX: 500,
  zhY: 480,
  zhFontSize: 540,
  zhLetterSpacing: -20,
  zhScaleY: 1.16,
  wordX: -24,
  wordY: 634,
  wordFontSize: 224,
} as const;

export const CAIN_OBSIDIAN_PLATES: Readonly<
  Record<CainBlasphemyId, CainObsidianPlateSpec>
> = {
  tension: {
    accent: "#ef1f28",
    ar: 818 / 1221,
    h: "79%",
    top: "auto",
    bottom: "-1%",
    right: "4.5%",
    darkRelief: false,
    mirrorX: false,
  },
  ardence: {
    accent: "#ff341f",
    ar: 1104 / 1490,
    h: "101.5%",
    top: "auto",
    bottom: "-1%",
    right: "-3.8%",
    darkRelief: false,
    mirrorX: false,
  },
  flux: {
    accent: "#e61922",
    ar: 588 / 1351,
    h: "80%",
    top: "10%",
    bottom: "auto",
    right: "7.5%",
    darkRelief: false,
    mirrorX: false,
  },
  vector: {
    accent: "#f59b14",
    ar: 1031 / 1514,
    h: "81%",
    top: "auto",
    bottom: "-1%",
    right: "2%",
    darkRelief: false,
    mirrorX: false,
  },
  gate: {
    accent: "#f59b14",
    ar: 881 / 1370,
    h: "76%",
    top: "12%",
    bottom: "auto",
    right: "6.5%",
    darkRelief: false,
    mirrorX: false,
  },
  smother: {
    accent: "#f59b14",
    ar: 654 / 1089,
    h: "80%",
    top: "-1%",
    bottom: "auto",
    right: "7%",
    darkRelief: false,
    mirrorX: false,
  },
  whisper: {
    accent: "#2780ff",
    ar: 783 / 1190,
    h: "82%",
    top: "auto",
    bottom: "-1%",
    right: "2%",
    darkRelief: true,
    mirrorX: true,
  },
  edit: {
    accent: "#2780ff",
    ar: 1050 / 1400,
    h: "80%",
    top: "auto",
    bottom: "-1%",
    right: "2.2%",
    darkRelief: false,
    mirrorX: false,
  },
  bind: {
    accent: "#2780ff",
    ar: 1105 / 1400,
    h: "82%",
    top: "auto",
    bottom: "-1%",
    right: "-1%",
    darkRelief: false,
    mirrorX: false,
  },
  palace: {
    accent: "#a642f5",
    ar: 961 / 1607,
    h: "80%",
    top: "auto",
    bottom: "-1%",
    right: "6.5%",
    darkRelief: false,
    mirrorX: false,
  },
  jaunt: {
    accent: "#a642f5",
    ar: 1024 / 1400,
    h: "86%",
    top: "auto",
    bottom: "-1%",
    right: "2.5%",
    darkRelief: true,
    mirrorX: false,
  },
  sympathy: {
    accent: "#a642f5",
    ar: 803 / 1350,
    h: "81%",
    top: "-1.5%",
    bottom: "auto",
    right: "0%",
    darkRelief: true,
    mirrorX: true,
  },
  tongue: {
    accent: "#ef1f28",
    ar: 820 / 900,
    h: "76%",
    top: "auto",
    bottom: "-1.5%",
    right: "0.5%",
    darkRelief: false,
    mirrorX: false,
  },
  track: {
    accent: "#f59b14",
    ar: 771 / 900,
    h: "78%",
    top: "auto",
    bottom: "-1.5%",
    right: "2%",
    darkRelief: false,
    mirrorX: false,
  },
  wire: {
    accent: "#2780ff",
    ar: 817 / 900,
    h: "77%",
    top: "auto",
    bottom: "-1%",
    right: "1.2%",
    darkRelief: true,
    mirrorX: false,
  },
  mother: {
    accent: "#a642f5",
    ar: 862 / 900,
    h: "75%",
    top: "auto",
    bottom: "-1.5%",
    right: "0.5%",
    darkRelief: false,
    mirrorX: false,
  },
} as const;

const RAW_BLASPHEMIES: readonly {
  id: CainBlasphemyId;
  roman: string;
  zh: string;
  en: string;
  page: number;
  source: CainBlasphemySource;
  tier: 0 | 1 | 2 | 3;
  spriteX: number;
  spriteY: number;
  ability: string;
  effectDesc: string;
}[] = [
  {
    id: "tension",
    roman: "I",
    zh: "张力",
    en: "TENSION",
    page: 54,
    source: "CAIN 1.3",
    tier: 0,
    spriteX: 118,
    spriteY: 148,
    ability: "投射强大的力场以阻挡、切斩或诱困。",
    effectDesc: "力场在相纸外一层层闭合，冲击沿棱线弹开。",
  },
  {
    id: "ardence",
    roman: "II",
    zh: "炽热",
    en: "ARDENCE",
    page: 56,
    source: "CAIN 1.3",
    tier: 0,
    spriteX: 269,
    spriteY: 148,
    ability: "将势能转化为狂暴的破坏力。",
    effectDesc: "双眼点燃，朱红色的火舌冲出证件上沿。",
  },
  {
    id: "flux",
    roman: "III",
    zh: "时流",
    en: "FLUX",
    page: 58,
    source: "CAIN 1.3",
    tier: 0,
    spriteX: 428,
    spriteY: 148,
    ability: "探索时间的涨落。",
    effectDesc: "时针逆转，散落的砂砾重新升回表盘。",
  },
  {
    id: "vector",
    roman: "IV",
    zh: "矢量",
    en: "VECTOR",
    page: 60,
    source: "CAIN 1.3",
    tier: 1,
    spriteX: 118,
    spriteY: 379,
    ability: "为任何你触摸到的东西注入强烈的速度爆发。",
    effectDesc: "箭线在眼前折向，动能从同一点迸发。",
  },
  {
    id: "gate",
    roman: "V",
    zh: "门扉",
    en: "GATE",
    page: 62,
    source: "CAIN 1.3",
    tier: 1,
    spriteX: 268,
    spriteY: 379,
    ability: "像雕塑家塑造黏土一样操控空间。",
    effectDesc: "相框向里折叠，每一层都通向下一张脸。",
  },
  {
    id: "smother",
    roman: "VI",
    zh: "遏制",
    en: "SMOTHER",
    page: 64,
    source: "CAIN 1.3",
    tier: 1,
    spriteX: 429,
    spriteY: 379,
    ability: "抑制事物固有属性，如摩擦、声音或光线。",
    effectDesc: "黑场吞去肖像，跳动的声纹被抹成直线。",
  },
  {
    id: "whisper",
    roman: "VII",
    zh: "低语",
    en: "WHISPER",
    page: 66,
    source: "CAIN 1.3",
    tier: 2,
    spriteX: 121,
    spriteY: 613,
    ability: "你的影子与你对话。它通晓未来。",
    effectDesc: "蓝带掩住双眼，背后的影子却先睁开了眼。",
  },
  {
    id: "edit",
    roman: "VIII",
    zh: "剪切",
    en: "EDIT",
    page: 68,
    source: "CAIN 1.3",
    tier: 2,
    spriteX: 269,
    spriteY: 613,
    ability: "从不同可能现实中抽离来改变自己、世界或他人。",
    effectDesc: "肖像分裂成错位切片，另一种现实短暂显影。",
  },
  {
    id: "bind",
    roman: "IX",
    zh: "束缚",
    en: "BIND",
    page: 70,
    source: "CAIN 1.3",
    tier: 2,
    spriteX: 431,
    spriteY: 613,
    ability: "将弱小的罪孽束缚于你的意愿之下，并将它们作为仆人或武器使用。",
    effectDesc: "钴蓝咒索从印鉴中抽出，交错缠紧相纸。",
  },
  {
    id: "palace",
    roman: "X",
    zh: "心宫",
    en: "PALACE",
    page: 72,
    source: "CAIN 1.3",
    tier: 3,
    spriteX: 274,
    spriteY: 854,
    ability: "你内心之物是你可以访问的有形之地。",
    effectDesc: "紫雾从额头升起，精神宅邸在雾中展开。",
  },
  {
    id: "jaunt",
    roman: "XI",
    zh: "远足",
    en: "JAUNT",
    page: 74,
    source: "CAIN 1.3",
    tier: 3,
    spriteX: 127,
    spriteY: 854,
    ability: "分离身体与灵魂，感知与肉体。",
    effectDesc: "一张半透明的脸脱离原位，仍有一线相连。",
  },
  {
    id: "sympathy",
    roman: "XII",
    zh: "共鸣",
    en: "SYMPATHY",
    page: 76,
    source: "CAIN 1.3",
    tier: 3,
    spriteX: 434,
    spriteY: 854,
    ability: "利用人类工具或物品的内在维系。",
    effectDesc: "指纹浮出覆膜，钥匙被牵引着回应主人。",
  },
  {
    id: "tongue",
    roman: "XIII",
    zh: "言灵",
    en: "TONGUE",
    page: 32,
    source: "GFF3",
    tier: 0,
    spriteX: 118,
    spriteY: 148,
    ability: "以声音敕令现实。同场狩猎中反复施放强制升阶过载；第四次达到 CAT 7 必成但使用者即死。",
    effectDesc: "猩红声浪与言灵断层从喉间炸开，冲击波沿视窗玻璃扩散。",
  },
  {
    id: "track",
    roman: "XIV",
    zh: "音轨",
    en: "TRACK",
    page: 34,
    source: "GFF3",
    tier: 1,
    spriteX: 269,
    spriteY: 379,
    ability: "随身听与磁带机诅咒物。每次狩猎前编排 6 首真实曲目作为磁带轨，切歌驱动异能。",
    effectDesc: "琥珀色同心靶纹随节拍旋转，耳罩与频谱在暗匣中震动。",
  },
  {
    id: "wire",
    roman: "XV",
    zh: "脉络",
    en: "WIRE",
    page: 36,
    source: "GFF3",
    tier: 2,
    spriteX: 431,
    spriteY: 613,
    ability: "灵能手机与电信号感知。将指尖或终端翻出接入线缆与电器，窃听并劫持电子脉络。",
    effectDesc: "悬浮插头光环轻颤，钴蓝电弧与信号扫线穿透线圈头颅。",
  },
  {
    id: "mother",
    roman: "XVI",
    zh: "母体",
    en: "MOTHER",
    page: 38,
    source: "GFF3",
    tier: 3,
    spriteX: 274,
    spriteY: 854,
    ability: "罪孽溢出时可改获不降低上限的母体印记代替变异；一旦失控则被母体彻底吞噬。",
    effectDesc: "深紫触须在暗匣中缓步摇曳，脑褶微光与孢子随倾斜漂浮。",
  },
];

export const CAIN_BLASPHEMIES: readonly CainBlasphemySpec[] = RAW_BLASPHEMIES.map(
  (entry, index) => {
    const [accent, print] = CAIN_TIER_COLORS[entry.tier] ?? [
      "#ff5945",
      "#aa231c",
    ];
    return {
      ...entry,
      index,
      code: String(index + 1).padStart(2, "0"),
      accent,
      print,
      obsidian: CAIN_OBSIDIAN_PLATES[entry.id],
    };
  },
);

const BLASPHEMY_BY_ID = new Map<CainBlasphemyId, CainBlasphemySpec>(
  CAIN_BLASPHEMIES.map((spec) => [spec.id, spec]),
);

const CATEGORY_SET = new Set<string>(CAIN_CATEGORIES);

export const DEFAULT_CAIN_ID_CARD: CainIdCardDraft = {
  enabled: false,
  variant: "classic",
  blasphemy: "tension",
  category: "I",
  agenda: "",
  latinName: "",
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export function getCainBlasphemy(id: unknown): CainBlasphemySpec {
  if (typeof id === "string") {
    const normalized = id.trim().toLowerCase() as CainBlasphemyId;
    const found = BLASPHEMY_BY_ID.get(normalized);
    if (found) return found;
  }
  return CAIN_BLASPHEMIES[0]!;
}

export function getCainMarkBackgroundPosition(spec: CainBlasphemySpec): string {
  const posX = ((spec.spriteX - 68) / 383) * 100;
  const posY = ((spec.spriteY - 106) / 812) * 100;
  return `${posX}% ${posY}%`;
}

export function normalizeCainCategory(value: unknown): CainCategory {
  if (typeof value === "string") {
    const upper = value.trim().toUpperCase();
    if (CATEGORY_SET.has(upper)) {
      return upper as CainCategory;
    }
  }
  return DEFAULT_CAIN_ID_CARD.category;
}

export function getCainCategoryLevel(category: CainCategory): number {
  const index = CAIN_CATEGORIES.indexOf(category);
  return index >= 0 ? index + 1 : 1;
}

export function getCainCategoryTitle(category: CainCategory): string {
  return CAIN_CATEGORY_TITLES[category] ?? CAIN_CATEGORY_TITLES.I;
}

export function normalizeCainBlasphemyId(value: unknown): CainBlasphemyId {
  return getCainBlasphemy(value).id;
}

export function normalizeCainVariant(value: unknown): CainCardVariant {
  if (typeof value === "string" && value.trim().toLowerCase() === "obsidian") {
    return "obsidian";
  }
  return "classic";
}

export function normalizeCainIdCard(raw: unknown): CainIdCardDraft {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_CAIN_ID_CARD };
  }
  return {
    enabled: raw.enabled === true,
    variant: normalizeCainVariant(raw.variant),
    blasphemy: normalizeCainBlasphemyId(raw.blasphemy),
    category: normalizeCainCategory(raw.category),
    agenda: clampText(raw.agenda, CAIN_AGENDA_MAX_LENGTH),
    latinName: clampText(raw.latinName, CAIN_LATIN_NAME_MAX_LENGTH),
  };
}

function readRawCainRecord(sheet: SheetEnvelope): unknown {
  if (sheet.kind !== "pc") return undefined;
  if (sheet.visibility === "gm_only") {
    return sheet.secretOverlay?.secretCore?.cainIdCard;
  }
  return sheet.coreData?.cainIdCard;
}

export function extractSavedCainIdCard(sheet: SheetEnvelope): CainIdCardDraft {
  if (sheet.kind !== "pc") {
    return { ...DEFAULT_CAIN_ID_CARD };
  }
  return normalizeCainIdCard(readRawCainRecord(sheet));
}

export function resolveCainIdCard(
  sheet: SheetEnvelope,
): ResolvedCainIdCard | null {
  if (sheet.kind !== "pc") return null;
  const raw = readRawCainRecord(sheet);
  const normalized = normalizeCainIdCard(raw);
  if (!normalized.enabled) return null;
  return {
    variant: normalized.variant,
    blasphemy: getCainBlasphemy(normalized.blasphemy),
    category: normalized.category,
    agenda: normalized.agenda,
    latinName: normalized.latinName,
  };
}

export function areCainIdCardDraftsEqual(
  left: CainIdCardDraft,
  right: CainIdCardDraft,
): boolean {
  const normLeft = normalizeCainIdCard(left);
  const normRight = normalizeCainIdCard(right);
  return (
    normLeft.enabled === normRight.enabled &&
    normLeft.variant === normRight.variant &&
    normLeft.blasphemy === normRight.blasphemy &&
    normLeft.category === normRight.category &&
    normLeft.agenda === normRight.agenda &&
    normLeft.latinName === normRight.latinName
  );
}

export function hasCainIdCardDraftValues(draft: CainIdCardDraft): boolean {
  const norm = normalizeCainIdCard(draft);
  return (
    norm.enabled ||
    norm.variant !== DEFAULT_CAIN_ID_CARD.variant ||
    norm.blasphemy !== DEFAULT_CAIN_ID_CARD.blasphemy ||
    norm.category !== DEFAULT_CAIN_ID_CARD.category ||
    norm.agenda.length > 0 ||
    norm.latinName.length > 0
  );
}

export function mergeCainIdCardIntoCoreRecord(
  existingRecord: Record<string, unknown>,
  sheetKind: SheetEnvelope["kind"],
  draft?: CainIdCardDraft,
): Record<string, unknown> {
  if (sheetKind !== "pc" || !draft) {
    return existingRecord;
  }
  const existingRaw = existingRecord.cainIdCard;
  const hadExisting = isPlainRecord(existingRaw);
  const normalized = normalizeCainIdCard(draft);

  if (!hadExisting && !hasCainIdCardDraftValues(normalized)) {
    return existingRecord;
  }

  const nextCainRecord: Record<string, unknown> = {
    ...(hadExisting ? existingRaw : {}),
    enabled: normalized.enabled,
    variant: normalized.variant,
    blasphemy: normalized.blasphemy,
    category: normalized.category,
    agenda: normalized.agenda,
    latinName: normalized.latinName,
  };

  return {
    ...existingRecord,
    cainIdCard: nextCainRecord,
  };
}

export function mergeCainIdCardIntoCoreData(
  existingCoreData: SheetCoreData,
  sheetKind: SheetEnvelope["kind"],
  draft?: CainIdCardDraft,
): SheetCoreData {
  return mergeCainIdCardIntoCoreRecord(
    existingCoreData,
    sheetKind,
    draft,
  ) as SheetCoreData;
}
