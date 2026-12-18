import type { SheetCoreData, SheetEnvelope } from "./types.ts";

export type CocCardEra = "1920s" | "modern";

export type CocCharacteristicKey =
  | "str"
  | "con"
  | "dex"
  | "int"
  | "siz"
  | "pow"
  | "app"
  | "edu";

export type CocStatusStampId =
  | "tempInsanity"
  | "indefInsanity"
  | "majorWound"
  | "unconscious"
  | "dying";

export type CocStatusStampTone = "crimson" | "blood" | "ink" | "hazard";

export type CocStats = Record<CocCharacteristicKey, number>;
export type CocStamps = Record<CocStatusStampId, boolean>;

export interface CocCharacteristicSpec {
  key: CocCharacteristicKey;
  label: string;
  zh: string;
}

export interface CocStatusStampSpec {
  id: CocStatusStampId;
  zh: string;
  en: string;
  tone: CocStatusStampTone;
  x: number;
  y: number;
  rot: number;
}

export interface CocIdCardDraft {
  enabled: boolean;
  era: CocCardEra;
  latinName: string;
  occupation: string;
  age: number;
  genderOrPronoun: string;
  residence: string;
  stats: CocStats;
  mythos: number;
  luck: number;
  hpCurrent: number;
  mpCurrent: number;
  sanCurrent: number;
  stamps: CocStamps;
}

export interface CocDerivedStats {
  hpMax: number;
  mpMax: number;
  sanStart: number;
  sanMax: number;
  hpCurrent: number;
  mpCurrent: number;
  sanCurrent: number;
  dailyInsaneThreshold: number;
  mov: number;
  agePenalty: number;
  build: number;
  db: string;
  dodge: number;
  majorWoundThreshold: number;
}

export interface ResolvedCocIdCard {
  era: CocCardEra;
  latinName: string;
  occupation: string;
  age: number;
  genderOrPronoun: string;
  residence: string;
  stats: CocStats;
  mythos: number;
  luck: number;
  stamps: CocStamps;
  derived: CocDerivedStats;
}

export interface CocPresetTemplate {
  id: string;
  label: string;
  draft: Omit<CocIdCardDraft, "enabled">;
}

export const COC_TEXT_MAX_LENGTH = 48;
export const COC_SHORT_TEXT_MAX_LENGTH = 28;

export const COC_CHARACTERISTICS: readonly CocCharacteristicSpec[] = [
  { key: "str", label: "STR", zh: "力量" },
  { key: "con", label: "CON", zh: "体质" },
  { key: "dex", label: "DEX", zh: "敏捷" },
  { key: "int", label: "INT", zh: "智力" },
  { key: "siz", label: "SIZ", zh: "体型" },
  { key: "pow", label: "POW", zh: "意志" },
  { key: "app", label: "APP", zh: "外貌" },
  { key: "edu", label: "EDU", zh: "教育" },
] as const;

export const COC_STATUS_STAMPS: readonly CocStatusStampSpec[] = [
  {
    id: "tempInsanity",
    zh: "临时疯狂",
    en: "TEMP INSANITY",
    tone: "crimson",
    x: 54,
    y: 11,
    rot: -10,
  },
  {
    id: "indefInsanity",
    zh: "不定性疯狂",
    en: "INDEF. INSANITY",
    tone: "blood",
    x: 34,
    y: 51,
    rot: 7,
  },
  {
    id: "majorWound",
    zh: "重伤",
    en: "MAJOR WOUND",
    tone: "blood",
    x: 70,
    y: 72,
    rot: -9,
  },
  {
    id: "unconscious",
    zh: "昏迷",
    en: "UNCONSCIOUS",
    tone: "ink",
    x: 39,
    y: 29,
    rot: -6,
  },
  {
    id: "dying",
    zh: "濒死",
    en: "DYING // CRITICAL",
    tone: "hazard",
    x: 57,
    y: 39,
    rot: 12,
  },
] as const;

export const DEFAULT_COC_STATS: Readonly<CocStats> = {
  str: 55,
  con: 60,
  dex: 60,
  int: 70,
  siz: 65,
  pow: 65,
  app: 55,
  edu: 75,
} as const;

export const DEFAULT_COC_STAMPS: Readonly<CocStamps> = {
  tempInsanity: false,
  indefInsanity: false,
  majorWound: false,
  unconscious: false,
  dying: false,
} as const;

export const DEFAULT_COC_ID_CARD: CocIdCardDraft = {
  enabled: false,
  era: "1920s",
  latinName: "",
  occupation: "",
  age: 30,
  genderOrPronoun: "",
  residence: "",
  stats: { ...DEFAULT_COC_STATS },
  mythos: 0,
  luck: 55,
  hpCurrent: 12,
  mpCurrent: 13,
  sanCurrent: 65,
  stamps: { ...DEFAULT_COC_STAMPS },
};

export const COC_PRESETS: readonly CocPresetTemplate[] = [
  {
    id: "arch1920",
    label: "1920s 考古学家",
    draft: {
      era: "1920s",
      latinName: "ARTHUR CHEN",
      occupation: "考古学家 · ARCHAEOLOGIST",
      age: 34,
      genderOrPronoun: "男 / MALE",
      residence: "阿卡姆 · ARKHAM, MA",
      stats: { str: 55, con: 60, dex: 60, int: 75, siz: 65, pow: 65, app: 50, edu: 80 },
      mythos: 6,
      luck: 55,
      hpCurrent: 12,
      mpCurrent: 13,
      sanCurrent: 59,
      stamps: { ...DEFAULT_COC_STAMPS },
    },
  },
  {
    id: "detective1920",
    label: "1920s 负伤侦探",
    draft: {
      era: "1920s",
      latinName: "JACK LU",
      occupation: "私家侦探 · PRIVATE EYE",
      age: 44,
      genderOrPronoun: "男 / MALE",
      residence: "纽约 · NEW YORK",
      stats: { str: 70, con: 65, dex: 75, int: 70, siz: 70, pow: 55, app: 45, edu: 65 },
      mythos: 12,
      luck: 40,
      hpCurrent: 6,
      mpCurrent: 11,
      sanCurrent: 41,
      stamps: {
        tempInsanity: true,
        indefInsanity: false,
        majorWound: true,
        unconscious: false,
        dying: false,
      },
    },
  },
  {
    id: "forensicModern",
    label: "现代法医顾问",
    draft: {
      era: "modern",
      latinName: "DR. CLARA LIN",
      occupation: "法医顾问 · FORENSIC PATHOLOGIST",
      age: 29,
      genderOrPronoun: "SHE / HER",
      residence: "西雅图 · SEATTLE, WA",
      stats: { str: 45, con: 55, dex: 65, int: 85, siz: 55, pow: 70, app: 65, edu: 85 },
      mythos: 4,
      luck: 60,
      hpCurrent: 11,
      mpCurrent: 14,
      sanCurrent: 66,
      stamps: { ...DEFAULT_COC_STAMPS },
    },
  },
] as const;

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

export function normalizeCocEra(value: unknown): CocCardEra {
  if (typeof value === "string" && value.trim().toLowerCase() === "modern") {
    return "modern";
  }
  return "1920s";
}

export function computeCocDerived(
  input: Pick<
    CocIdCardDraft,
    "stats" | "age" | "mythos" | "hpCurrent" | "mpCurrent" | "sanCurrent"
  >,
): CocDerivedStats {
  const stats = input.stats;
  const hpMax = Math.max(1, Math.floor((stats.siz + stats.con) / 10));
  const mpMax = Math.max(1, Math.floor(stats.pow / 5));
  const sanStart = stats.pow;
  const mythos = clampInt(input.mythos, 0, 99, 0);
  const sanMax = Math.max(0, 99 - mythos);
  const hpCurrent = clampInt(input.hpCurrent, 0, hpMax, hpMax);
  const mpCurrent = clampInt(input.mpCurrent, 0, mpMax, mpMax);
  const sanCurrent = clampInt(input.sanCurrent, 0, sanMax, Math.min(sanStart, sanMax));
  const dailyInsaneThreshold = Math.floor(sanCurrent / 5);

  let mov = 8;
  if (stats.str < stats.siz && stats.dex < stats.siz) {
    mov = 7;
  } else if (stats.str > stats.siz && stats.dex > stats.siz) {
    mov = 9;
  }

  const age = clampInt(input.age, 15, 99, 30);
  let agePenalty = 0;
  if (age >= 80) agePenalty = 5;
  else if (age >= 70) agePenalty = 4;
  else if (age >= 60) agePenalty = 3;
  else if (age >= 50) agePenalty = 2;
  else if (age >= 40) agePenalty = 1;
  mov = Math.max(1, mov - agePenalty);

  const sum = stats.str + stats.siz;
  let build = 0;
  let db = "0";
  if (sum <= 64) {
    build = -2;
    db = "-2";
  } else if (sum <= 84) {
    build = -1;
    db = "-1";
  } else if (sum <= 124) {
    build = 0;
    db = "0";
  } else if (sum <= 164) {
    build = 1;
    db = "+1D4";
  } else if (sum <= 204) {
    build = 2;
    db = "+1D6";
  } else {
    build = 3;
    db = "+2D6";
  }

  const dodge = Math.floor(stats.dex / 2);
  const majorWoundThreshold = Math.ceil(hpMax / 2);

  return {
    hpMax,
    mpMax,
    sanStart,
    sanMax,
    hpCurrent,
    mpCurrent,
    sanCurrent,
    dailyInsaneThreshold,
    mov,
    agePenalty,
    build,
    db,
    dodge,
    majorWoundThreshold,
  };
}

export function normalizeCocIdCard(raw: unknown): CocIdCardDraft {
  if (!isPlainRecord(raw)) {
    return {
      ...DEFAULT_COC_ID_CARD,
      stats: { ...DEFAULT_COC_STATS },
      stamps: { ...DEFAULT_COC_STAMPS },
    };
  }
  const rawStats = isPlainRecord(raw.stats) ? raw.stats : {};
  const stats: CocStats = {
    str: clampInt(rawStats.str, 5, 99, DEFAULT_COC_STATS.str),
    con: clampInt(rawStats.con, 5, 99, DEFAULT_COC_STATS.con),
    dex: clampInt(rawStats.dex, 5, 99, DEFAULT_COC_STATS.dex),
    int: clampInt(rawStats.int, 5, 99, DEFAULT_COC_STATS.int),
    siz: clampInt(rawStats.siz, 5, 99, DEFAULT_COC_STATS.siz),
    pow: clampInt(rawStats.pow, 5, 99, DEFAULT_COC_STATS.pow),
    app: clampInt(rawStats.app, 5, 99, DEFAULT_COC_STATS.app),
    edu: clampInt(rawStats.edu, 5, 99, DEFAULT_COC_STATS.edu),
  };
  const rawStamps = isPlainRecord(raw.stamps) ? raw.stamps : {};
  const stamps: CocStamps = {
    tempInsanity: rawStamps.tempInsanity === true,
    indefInsanity: rawStamps.indefInsanity === true,
    majorWound: rawStamps.majorWound === true,
    unconscious: rawStamps.unconscious === true,
    dying: rawStamps.dying === true,
  };
  const mythos = clampInt(raw.mythos, 0, 99, DEFAULT_COC_ID_CARD.mythos);
  const hpMax = Math.max(1, Math.floor((stats.siz + stats.con) / 10));
  const mpMax = Math.max(1, Math.floor(stats.pow / 5));
  const sanMax = Math.max(0, 99 - mythos);
  return {
    enabled: raw.enabled === true,
    era: normalizeCocEra(raw.era),
    latinName: clampText(raw.latinName, COC_TEXT_MAX_LENGTH),
    occupation: clampText(raw.occupation, COC_TEXT_MAX_LENGTH),
    age: clampInt(raw.age, 15, 99, DEFAULT_COC_ID_CARD.age),
    genderOrPronoun: clampText(raw.genderOrPronoun, COC_SHORT_TEXT_MAX_LENGTH),
    residence: clampText(raw.residence, COC_TEXT_MAX_LENGTH),
    stats,
    mythos,
    luck: clampInt(raw.luck, 0, 99, DEFAULT_COC_ID_CARD.luck),
    hpCurrent: clampInt(raw.hpCurrent, 0, hpMax, hpMax),
    mpCurrent: clampInt(raw.mpCurrent, 0, mpMax, mpMax),
    sanCurrent: clampInt(
      raw.sanCurrent,
      0,
      sanMax,
      Math.min(stats.pow, sanMax),
    ),
    stamps,
  };
}

function readRawCocRecord(sheet: SheetEnvelope): unknown {
  if (sheet.kind !== "pc") return undefined;
  if (sheet.visibility === "gm_only") {
    return sheet.secretOverlay?.secretCore?.cocIdCard;
  }
  return sheet.coreData?.cocIdCard;
}

export function extractSavedCocIdCard(sheet: SheetEnvelope): CocIdCardDraft {
  if (sheet.kind !== "pc") {
    return normalizeCocIdCard(undefined);
  }
  return normalizeCocIdCard(readRawCocRecord(sheet));
}

export function resolveCocIdCard(
  sheet: SheetEnvelope,
): ResolvedCocIdCard | null {
  if (sheet.kind !== "pc") return null;
  const normalized = normalizeCocIdCard(readRawCocRecord(sheet));
  if (!normalized.enabled) return null;
  return {
    era: normalized.era,
    latinName: normalized.latinName,
    occupation: normalized.occupation,
    age: normalized.age,
    genderOrPronoun: normalized.genderOrPronoun,
    residence: normalized.residence,
    stats: normalized.stats,
    mythos: normalized.mythos,
    luck: normalized.luck,
    stamps: normalized.stamps,
    derived: computeCocDerived(normalized),
  };
}

export function areCocIdCardDraftsEqual(
  left: CocIdCardDraft,
  right: CocIdCardDraft,
): boolean {
  const normLeft = normalizeCocIdCard(left);
  const normRight = normalizeCocIdCard(right);
  if (
    normLeft.enabled !== normRight.enabled ||
    normLeft.era !== normRight.era ||
    normLeft.latinName !== normRight.latinName ||
    normLeft.occupation !== normRight.occupation ||
    normLeft.age !== normRight.age ||
    normLeft.genderOrPronoun !== normRight.genderOrPronoun ||
    normLeft.residence !== normRight.residence ||
    normLeft.mythos !== normRight.mythos ||
    normLeft.luck !== normRight.luck ||
    normLeft.hpCurrent !== normRight.hpCurrent ||
    normLeft.mpCurrent !== normRight.mpCurrent ||
    normLeft.sanCurrent !== normRight.sanCurrent
  ) {
    return false;
  }
  for (const ch of COC_CHARACTERISTICS) {
    if (normLeft.stats[ch.key] !== normRight.stats[ch.key]) return false;
  }
  for (const stamp of COC_STATUS_STAMPS) {
    if (normLeft.stamps[stamp.id] !== normRight.stamps[stamp.id]) return false;
  }
  return true;
}

export function hasCocIdCardDraftValues(draft: CocIdCardDraft): boolean {
  return !areCocIdCardDraftsEqual(draft, DEFAULT_COC_ID_CARD);
}

export function mergeCocIdCardIntoCoreRecord(
  existingRecord: Record<string, unknown>,
  sheetKind: SheetEnvelope["kind"],
  draft?: CocIdCardDraft,
): Record<string, unknown> {
  if (sheetKind !== "pc" || !draft) {
    return existingRecord;
  }
  const existingRaw = existingRecord.cocIdCard;
  const hadExisting = isPlainRecord(existingRaw);
  const normalized = normalizeCocIdCard(draft);

  if (!hadExisting && !hasCocIdCardDraftValues(normalized)) {
    return existingRecord;
  }

  const nextCocRecord: Record<string, unknown> = {
    ...(hadExisting ? existingRaw : {}),
    enabled: normalized.enabled,
    era: normalized.era,
    latinName: normalized.latinName,
    occupation: normalized.occupation,
    age: normalized.age,
    genderOrPronoun: normalized.genderOrPronoun,
    residence: normalized.residence,
    stats: { ...normalized.stats },
    mythos: normalized.mythos,
    luck: normalized.luck,
    hpCurrent: normalized.hpCurrent,
    mpCurrent: normalized.mpCurrent,
    sanCurrent: normalized.sanCurrent,
    stamps: { ...normalized.stamps },
  };

  return {
    ...existingRecord,
    cocIdCard: nextCocRecord,
  };
}

export function mergeCocIdCardIntoCoreData(
  existingCoreData: SheetCoreData,
  sheetKind: SheetEnvelope["kind"],
  draft?: CocIdCardDraft,
): SheetCoreData {
  return mergeCocIdCardIntoCoreRecord(
    existingCoreData,
    sheetKind,
    draft,
  ) as SheetCoreData;
}
