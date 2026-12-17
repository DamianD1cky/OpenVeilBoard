import type { SheetCoreData, SheetEnvelope } from "./types.ts";

export type CainCardStyle = "generic" | "cain";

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
  | "jaunt"
  | "palace"
  | "sympathy";

export type CainCategory = "I" | "II" | "III" | "IV" | "V" | "VI" | "VII";

export interface CainBlasphemySpec {
  index: number;
  id: CainBlasphemyId;
  code: string;
  roman: string;
  zh: string;
  en: string;
  page: number;
  spriteX: number;
  spriteY: number;
  accent: string;
  print: string;
  ability: string;
  effectDesc: string;
}

export interface CainIdCardDraft {
  enabled: boolean;
  blasphemy: CainBlasphemyId;
  category: CainCategory;
  agenda: string;
  latinName: string;
}

export interface ResolvedCainIdCard {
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
] as const;

export const CAIN_AGENDA_MAX_LENGTH = 40;
export const CAIN_LATIN_NAME_MAX_LENGTH = 48;

const CAIN_TIER_COLORS: readonly [string, string][] = [
  ["#ff5945", "#aa231c"],
  ["#ffb043", "#985004"],
  ["#6daaff", "#164ca0"],
  ["#ce94ff", "#622581"],
] as const;

const RAW_BLASPHEMIES: readonly {
  id: CainBlasphemyId;
  roman: string;
  zh: string;
  en: string;
  page: number;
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
    spriteX: 118,
    spriteY: 148,
    ability: "投射力场，阻隔、切割或困住目标。",
    effectDesc: "力场在相纸外一层层闭合，冲击沿棱线弹开。",
  },
  {
    id: "ardence",
    roman: "II",
    zh: "炽能",
    en: "ARDENCE",
    page: 56,
    spriteX: 269,
    spriteY: 148,
    ability: "操纵势能，在瞬间引发极热或极寒。",
    effectDesc: "双眼点燃，朱红色的火舌冲出证件上沿。",
  },
  {
    id: "flux",
    roman: "III",
    zh: "流变",
    en: "FLUX",
    page: 58,
    spriteX: 428,
    spriteY: 148,
    ability: "操纵时间，改变事物经历时间的方式。",
    effectDesc: "时针逆转，散落的砂砾重新升回表盘。",
  },
  {
    id: "vector",
    roman: "IV",
    zh: "矢量",
    en: "VECTOR",
    page: 60,
    spriteX: 118,
    spriteY: 379,
    ability: "让接触到的物体或生物瞬间获得速度。",
    effectDesc: "箭线在眼前折向，动能从同一点迸发。",
  },
  {
    id: "gate",
    roman: "V",
    zh: "门扉",
    en: "GATE",
    page: 62,
    spriteX: 268,
    spriteY: 379,
    ability: "重塑空间，让相隔两地的入口相连。",
    effectDesc: "相框向里折叠，每一层都通向下一张脸。",
  },
  {
    id: "smother",
    roman: "VI",
    zh: "抑灭",
    en: "SMOTHER",
    page: 64,
    spriteX: 429,
    spriteY: 379,
    ability: "压制声音、光或摩擦等固有性质。",
    effectDesc: "黑场吞去肖像，跳动的声纹被抹成直线。",
  },
  {
    id: "whisper",
    roman: "VII",
    zh: "低语",
    en: "WHISPER",
    page: 66,
    spriteX: 121,
    spriteY: 613,
    ability: "与自己的影子交谈，窥探它知晓的未来。",
    effectDesc: "蓝带掩住双眼，背后的影子却先睁开了眼。",
  },
  {
    id: "edit",
    roman: "VIII",
    zh: "改写",
    en: "EDIT",
    page: 68,
    spriteX: 269,
    spriteY: 613,
    ability: "借用另一种可能的现实，改写人或事物。",
    effectDesc: "肖像分裂成错位切片，另一种现实短暂显影。",
  },
  {
    id: "bind",
    roman: "IX",
    zh: "束缚",
    en: "BIND",
    page: 70,
    spriteX: 431,
    spriteY: 613,
    ability: "将弱小的原罪缚入符纸，驱使它们效力。",
    effectDesc: "钴蓝咒索从印鉴中抽出，交错缠紧相纸。",
  },
  {
    id: "jaunt",
    roman: "X",
    zh: "神游",
    en: "JAUNT",
    page: 74,
    spriteX: 127,
    spriteY: 854,
    ability: "分离肉身与灵魂，让感知脱离身体。",
    effectDesc: "一张半透明的脸脱离原位，仍有一线相连。",
  },
  {
    id: "palace",
    roman: "XI",
    zh: "宫殿",
    en: "PALACE",
    page: 72,
    spriteX: 274,
    spriteY: 854,
    ability: "将内心具象化为自己可以进入的场所。",
    effectDesc: "紫雾从额头升起，精神宅邸在雾中展开。",
  },
  {
    id: "sympathy",
    roman: "XII",
    zh: "共感",
    en: "SYMPATHY",
    page: 76,
    spriteX: 434,
    spriteY: 854,
    ability: "感应人留在物品上的印记，借用彼此的联系。",
    effectDesc: "指纹浮出覆膜，钥匙被牵引着回应主人。",
  },
];

export const CAIN_BLASPHEMIES: readonly CainBlasphemySpec[] = RAW_BLASPHEMIES.map(
  (entry, index) => {
    const [accent, print] = CAIN_TIER_COLORS[Math.floor(index / 3)] ?? [
      "#ff5945",
      "#aa231c",
    ];
    return {
      ...entry,
      index,
      code: String(index + 1).padStart(2, "0"),
      accent,
      print,
    };
  },
);

const BLASPHEMY_BY_ID = new Map<CainBlasphemyId, CainBlasphemySpec>(
  CAIN_BLASPHEMIES.map((spec) => [spec.id, spec]),
);

const CATEGORY_SET = new Set<string>(CAIN_CATEGORIES);

export const DEFAULT_CAIN_ID_CARD: CainIdCardDraft = {
  enabled: false,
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

export function normalizeCainBlasphemyId(value: unknown): CainBlasphemyId {
  return getCainBlasphemy(value).id;
}

export function normalizeCainIdCard(raw: unknown): CainIdCardDraft {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_CAIN_ID_CARD };
  }
  return {
    enabled: raw.enabled === true,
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
