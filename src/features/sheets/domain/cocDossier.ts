import type { CocCardEra, CocStats } from "./cocIdCard.ts";

export interface CocSkillEntry {
  id: string;
  name: string;
  base: number;
  value: number;
  checked: boolean;
}

export interface CocWeaponEntry {
  id: string;
  name: string;
  skillName: string;
  skillValue: number;
  damage: string;
  range: string;
  attacks: string;
  ammo: string;
  malfunction: string;
}

export type CocBackgroundPillarKey =
  | "personalDescription"
  | "ideology"
  | "significantPeople"
  | "meaningfulLocations"
  | "treasuredPossessions"
  | "traits";

export type CocKeyConnectionKey =
  | ""
  | "ideology"
  | "significantPeople"
  | "meaningfulLocations"
  | "treasuredPossessions";

export interface CocBackgroundLedger {
  personalDescription: string;
  ideology: string;
  significantPeople: string;
  meaningfulLocations: string;
  treasuredPossessions: string;
  traits: string;
  keyConnection: CocKeyConnectionKey;
}

export interface CocDossierData {
  birthplace: string;
  creditRating: number;
  assetsNotes: string;
  skills: CocSkillEntry[];
  weapons: CocWeaponEntry[];
  background: CocBackgroundLedger;
  injuriesScars: string;
  phobiasManias: string;
  mythosTomesSpells: string;
  encounters: string;
  gear: string;
  fellowInvestigators: string;
}

export interface CocWealthSummary {
  tierZh: string;
  tierEn: string;
  spendingLevel: string;
  cash: string;
  assets: string;
  housingNote: string;
}

export interface CocStandardSkillSpec {
  id: string;
  name: string;
  base: number;
  modernOnly?: boolean;
}

export interface CocWeaponPresetSpec {
  id: string;
  label: string;
  era: "both" | CocCardEra;
  weapon: Omit<CocWeaponEntry, "id">;
}

export const COC_DOSSIER_SHORT_TEXT_MAX = 64;
export const COC_DOSSIER_LONG_TEXT_MAX = 600;
export const COC_MAX_SKILLS = 48;
export const COC_MAX_WEAPONS = 12;

export const COC_BACKGROUND_PILLARS: readonly {
  key: CocBackgroundPillarKey;
  zh: string;
  en: string;
  placeholder: string;
  canBeKeyConnection: boolean;
}[] = [
  {
    key: "personalDescription",
    zh: "形象描述",
    en: "PERSONAL DESCRIPTION",
    placeholder: "外貌特征、衣着气质与第一印象…",
    canBeKeyConnection: false,
  },
  {
    key: "ideology",
    zh: "思想与信念",
    en: "IDEOLOGY & BELIEFS",
    placeholder: "宗教信仰、科学观、宿命论或社会信条…",
    canBeKeyConnection: true,
  },
  {
    key: "significantPeople",
    zh: "重要之人",
    en: "SIGNIFICANT PEOPLE",
    placeholder: "亲友、导师、挚爱或宿敌，以及他们为何重要…",
    canBeKeyConnection: true,
  },
  {
    key: "meaningfulLocations",
    zh: "意义非凡之地",
    en: "MEANINGFUL LOCATIONS",
    placeholder: "故乡、母校、书房、秘密据点或难忘之地…",
    canBeKeyConnection: true,
  },
  {
    key: "treasuredPossessions",
    zh: "宝贵之物",
    en: "TREASURED POSSESSIONS",
    placeholder: "遗物、幸运币、神秘器物或职业象征…",
    canBeKeyConnection: true,
  },
  {
    key: "traits",
    zh: "特质",
    en: "TRAITS",
    placeholder: "性格癖好、待人接物习惯或鲜明个性…",
    canBeKeyConnection: false,
  },
] as const;

export const COC_STANDARD_SKILLS: readonly CocStandardSkillSpec[] = [
  { id: "spot_hidden", name: "侦查", base: 25 },
  { id: "listen", name: "聆听", base: 20 },
  { id: "library_use", name: "图书馆使用", base: 20 },
  { id: "psychology", name: "心理学", base: 10 },
  { id: "persuade", name: "说服", base: 10 },
  { id: "fast_talk", name: "话术", base: 5 },
  { id: "charm", name: "取悦", base: 15 },
  { id: "intimidate", name: "恐吓", base: 15 },
  { id: "first_aid", name: "急救", base: 30 },
  { id: "medicine", name: "医学", base: 1 },
  { id: "psychoanalysis", name: "精神分析", base: 1 },
  { id: "occult", name: "神秘学", base: 5 },
  { id: "history", name: "历史", base: 5 },
  { id: "archaeology", name: "考古学", base: 1 },
  { id: "anthropology", name: "人类学", base: 1 },
  { id: "law", name: "法律", base: 5 },
  { id: "accounting", name: "会计", base: 5 },
  { id: "appraise", name: "估价", base: 5 },
  { id: "stealth", name: "潜行", base: 20 },
  { id: "sleight_of_hand", name: "妙手", base: 10 },
  { id: "locksmith", name: "锁匠", base: 1 },
  { id: "disguise", name: "乔装", base: 5 },
  { id: "track", name: "追踪", base: 10 },
  { id: "climb", name: "攀爬", base: 20 },
  { id: "jump", name: "跳跃", base: 20 },
  { id: "swim", name: "游泳", base: 20 },
  { id: "throw", name: "投掷", base: 20 },
  { id: "drive_auto", name: "汽车驾驶", base: 20 },
  { id: "navigate", name: "导航", base: 10 },
  { id: "natural_world", name: "博物学", base: 10 },
  { id: "survival", name: "生存", base: 10 },
  { id: "mech_repair", name: "机械维修", base: 10 },
  { id: "elec_repair", name: "电气维修", base: 10 },
  { id: "fighting_brawl", name: "格斗（斗殴）", base: 25 },
  { id: "firearms_handgun", name: "射击（手枪）", base: 20 },
  { id: "firearms_rifle", name: "射击（步枪/霰弹枪）", base: 25 },
  { id: "art_craft", name: "艺术与手艺", base: 5 },
  { id: "science", name: "科学", base: 1 },
  { id: "language_other", name: "语言（其他）", base: 1 },
  { id: "computer_use", name: "计算机使用", base: 5, modernOnly: true },
  { id: "electronics", name: "电子学", base: 1, modernOnly: true },
] as const;

export const COC_WEAPON_PRESETS: readonly CocWeaponPresetSpec[] = [
  {
    id: "brawl",
    label: "徒手斗殴",
    era: "both",
    weapon: {
      name: "徒手格斗（斗殴）",
      skillName: "格斗（斗殴）",
      skillValue: 25,
      damage: "1D3+DB",
      range: "接触",
      attacks: "1",
      ammo: "—",
      malfunction: "—",
    },
  },
  {
    id: "revolver38",
    label: ".38 左轮手枪",
    era: "1920s",
    weapon: {
      name: ".38 左轮手枪",
      skillName: "射击（手枪）",
      skillValue: 20,
      damage: "1D10",
      range: "15码",
      attacks: "1（3）",
      ammo: "6",
      malfunction: "100",
    },
  },
  {
    id: "shotgun12",
    label: "12号双管霰弹枪",
    era: "both",
    weapon: {
      name: "12号双管霰弹枪",
      skillName: "射击（步枪/霰弹枪）",
      skillValue: 25,
      damage: "4D6/2D6/1D6",
      range: "10/20/50码",
      attacks: "1或2",
      ammo: "2",
      malfunction: "100",
    },
  },
  {
    id: "auto9mm",
    label: "9mm 半自动手枪",
    era: "modern",
    weapon: {
      name: "9mm 半自动手枪",
      skillName: "射击（手枪）",
      skillValue: 20,
      damage: "1D10",
      range: "15码",
      attacks: "1（3）",
      ammo: "15",
      malfunction: "98",
    },
  },
  {
    id: "knife",
    label: "小型匕首 / 折刀",
    era: "both",
    weapon: {
      name: "小型匕首",
      skillName: "格斗（斗殴）",
      skillValue: 25,
      damage: "1D4+DB",
      range: "接触",
      attacks: "1",
      ammo: "—",
      malfunction: "—",
    },
  },
] as const;

export const DEFAULT_COC_BACKGROUND: Readonly<CocBackgroundLedger> = {
  personalDescription: "",
  ideology: "",
  significantPeople: "",
  meaningfulLocations: "",
  treasuredPossessions: "",
  traits: "",
  keyConnection: "",
} as const;

export const DEFAULT_COC_DOSSIER: CocDossierData = {
  birthplace: "",
  creditRating: 25,
  assetsNotes: "",
  skills: [],
  weapons: [],
  background: { ...DEFAULT_COC_BACKGROUND },
  injuriesScars: "",
  phobiasManias: "",
  mythosTomesSpells: "",
  encounters: "",
  gear: "",
  fellowInvestigators: "",
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function formatUsd(amount: number): string {
  if (Number.isInteger(amount)) {
    return `$${amount.toLocaleString("en-US")}`;
  }
  return `$${amount}`;
}

export function computeCocThresholds(value: number): {
  regular: number;
  hard: number;
  extreme: number;
} {
  const regular = clampInt(value, 0, 99, 0);
  return {
    regular,
    hard: Math.floor(regular / 2),
    extreme: Math.floor(regular / 5),
  };
}

export function computeCocWealth(
  creditRatingInput: number,
  era: CocCardEra,
): CocWealthSummary {
  const cr = clampInt(creditRatingInput, 0, 99, 0);
  if (era === "modern") {
    if (cr <= 0) {
      return {
        tierZh: "身无分文",
        tierEn: "PENNILESS",
        spendingLevel: "$10",
        cash: "$10",
        assets: "无",
        housingNote: "露宿街头或勉强寄居，步行或逃票出行",
      };
    }
    if (cr <= 9) {
      return {
        tierZh: "贫穷",
        tierEn: "POOR",
        spendingLevel: "$40",
        cash: formatUsd(cr * 20),
        assets: formatUsd(cr * 200),
        housingNote: "廉价合租或汽车旅馆，依赖最便宜的公共交通",
      };
    }
    if (cr <= 49) {
      return {
        tierZh: "标准",
        tierEn: "AVERAGE",
        spendingLevel: "$200",
        cash: formatUsd(cr * 40),
        assets: formatUsd(cr * 1000),
        housingNote: "普通公寓或住宅，日常三餐稳定，常备普通代步车",
      };
    }
    if (cr <= 89) {
      return {
        tierZh: "小康",
        tierEn: "WEALTHY",
        spendingLevel: "$1,000",
        cash: formatUsd(cr * 100),
        assets: formatUsd(cr * 10000),
        housingNote: "宽敞住宅与度假物业，可享商务/头等舱与高档座驾",
      };
    }
    if (cr <= 98) {
      return {
        tierZh: "富裕",
        tierEn: "RICH",
        spendingLevel: "$5,000",
        cash: formatUsd(cr * 400),
        assets: formatUsd(cr * 40000),
        housingNote: "多处豪宅与私人团队，出行头等舱及豪车",
      };
    }
    return {
      tierZh: "豪富",
      tierEn: "SUPER RICH",
      spendingLevel: "$100,000",
      cash: "$1,000,000",
      assets: "$100,000,000+",
      housingNote: "金钱已只是数字，跻身全球顶级富豪之列",
    };
  }

  if (cr <= 0) {
    return {
      tierZh: "身无分文",
      tierEn: "PENNILESS",
      spendingLevel: "$0.5",
      cash: "$0.5",
      assets: "无",
      housingNote: "露宿街头，步行、扒车或逃票出行",
    };
  }
  if (cr <= 9) {
    return {
      tierZh: "贫穷",
      tierEn: "POOR",
      spendingLevel: "$2",
      cash: formatUsd(cr),
      assets: formatUsd(cr * 10),
      housingNote: "最廉价出租屋或通铺旅馆，依赖最便宜的公共交通",
    };
  }
  if (cr <= 49) {
    return {
      tierZh: "标准",
      tierEn: "AVERAGE",
      spendingLevel: "$10",
      cash: formatUsd(cr * 2),
      assets: formatUsd(cr * 50),
      housingNote: "中等价位住宅或公寓，偶尔下馆子与乘出租车",
    };
  }
  if (cr <= 89) {
    return {
      tierZh: "小康",
      tierEn: "WEALTHY",
      spendingLevel: "$50",
      cash: formatUsd(cr * 5),
      assets: formatUsd(cr * 500),
      housingNote: "体面宅邸与仆从，乡间别墅、头等舱及高档汽车",
    };
  }
  if (cr <= 98) {
    return {
      tierZh: "富裕",
      tierEn: "RICH",
      spendingLevel: "$250",
      cash: formatUsd(cr * 20),
      assets: formatUsd(cr * 2000),
      housingNote: "豪华庄园与成群仆役，总统套房与头等舱常客",
    };
  }
  return {
    tierZh: "豪富",
    tierEn: "SUPER RICH",
    spendingLevel: "$5,000",
    cash: "$50,000",
    assets: "$5,000,000+",
    housingNote: "名列当世极富阶层，几乎不受常规开销制约",
  };
}

export function getCocAgeAdjustmentNote(age: number): string {
  const clamped = clampInt(age, 15, 99, 30);
  if (clamped <= 19) {
    return "15–19岁：STR/SIZ 合计 -5，EDU -5，幸运掷两次取高";
  }
  if (clamped <= 39) {
    return "20–39岁：EDU 进行 1 次增强检定，无年龄 MOV 惩罚";
  }
  if (clamped <= 49) {
    return "40–49岁：STR/CON/DEX 合计 -5，APP -5，EDU 2 次增强，MOV -1";
  }
  if (clamped <= 59) {
    return "50–59岁：STR/CON/DEX 合计 -10，APP -10，EDU 3 次增强，MOV -2";
  }
  if (clamped <= 69) {
    return "60–69岁：STR/CON/DEX 合计 -20，APP -15，EDU 4 次增强，MOV -3";
  }
  if (clamped <= 79) {
    return "70–79岁：STR/CON/DEX 合计 -40，APP -20，EDU 4 次增强，MOV -4";
  }
  return "80岁+：STR/CON/DEX 合计 -80，APP -25，EDU 4 次增强，MOV -5";
}

export function computeCocSkillPointBudget(stats: CocStats): {
  interestPoints: number;
  eduX4Points: number;
  eduX2PlusMaxPoints: number;
} {
  const maxOther = Math.max(stats.str, stats.dex, stats.app, stats.pow);
  return {
    interestPoints: stats.int * 2,
    eduX4Points: stats.edu * 4,
    eduX2PlusMaxPoints: stats.edu * 2 + maxOther * 2,
  };
}

function normalizeKeyConnection(value: unknown): CocKeyConnectionKey {
  if (
    value === "ideology" ||
    value === "significantPeople" ||
    value === "meaningfulLocations" ||
    value === "treasuredPossessions"
  ) {
    return value;
  }
  return "";
}

export function normalizeCocSkills(raw: unknown): CocSkillEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: CocSkillEntry[] = [];
  for (
    let index = 0;
    index < raw.length && result.length < COC_MAX_SKILLS;
    index += 1
  ) {
    const entry = raw[index];
    if (!isPlainRecord(entry)) continue;
    const name = clampText(entry.name, 32);
    if (!name) continue;
    const rawId = clampText(entry.id, 36) || `skill_${index + 1}`;
    const id = seen.has(rawId) ? `${rawId}_${index + 1}` : rawId;
    seen.add(id);
    const base = clampInt(entry.base, 0, 99, 1);
    const value = clampInt(entry.value, 0, 99, base);
    result.push({
      id,
      name,
      base,
      value,
      checked: entry.checked === true,
    });
  }
  return result;
}

export function normalizeCocWeapons(raw: unknown): CocWeaponEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: CocWeaponEntry[] = [];
  for (
    let index = 0;
    index < raw.length && result.length < COC_MAX_WEAPONS;
    index += 1
  ) {
    const entry = raw[index];
    if (!isPlainRecord(entry)) continue;
    const name = clampText(entry.name, 36);
    if (!name) continue;
    const rawId = clampText(entry.id, 36) || `weapon_${index + 1}`;
    const id = seen.has(rawId) ? `${rawId}_${index + 1}` : rawId;
    seen.add(id);
    result.push({
      id,
      name,
      skillName: clampText(entry.skillName, 28) || "格斗（斗殴）",
      skillValue: clampInt(entry.skillValue, 0, 99, 25),
      damage: clampText(entry.damage, 24) || "1D3+DB",
      range: clampText(entry.range, 20) || "接触",
      attacks: clampText(entry.attacks, 12) || "1",
      ammo: clampText(entry.ammo, 12) || "—",
      malfunction: clampText(entry.malfunction, 12) || "—",
    });
  }
  return result;
}

export function normalizeCocBackground(raw: unknown): CocBackgroundLedger {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_COC_BACKGROUND };
  }
  return {
    personalDescription: clampText(
      raw.personalDescription,
      COC_DOSSIER_LONG_TEXT_MAX,
    ),
    ideology: clampText(raw.ideology, COC_DOSSIER_LONG_TEXT_MAX),
    significantPeople: clampText(
      raw.significantPeople,
      COC_DOSSIER_LONG_TEXT_MAX,
    ),
    meaningfulLocations: clampText(
      raw.meaningfulLocations,
      COC_DOSSIER_LONG_TEXT_MAX,
    ),
    treasuredPossessions: clampText(
      raw.treasuredPossessions,
      COC_DOSSIER_LONG_TEXT_MAX,
    ),
    traits: clampText(raw.traits, COC_DOSSIER_LONG_TEXT_MAX),
    keyConnection: normalizeKeyConnection(raw.keyConnection),
  };
}

export function normalizeCocDossier(raw: unknown): CocDossierData {
  if (!isPlainRecord(raw)) {
    return {
      ...DEFAULT_COC_DOSSIER,
      skills: [],
      weapons: [],
      background: { ...DEFAULT_COC_BACKGROUND },
    };
  }
  return {
    birthplace: clampText(raw.birthplace, COC_DOSSIER_SHORT_TEXT_MAX),
    creditRating: clampInt(
      raw.creditRating,
      0,
      99,
      DEFAULT_COC_DOSSIER.creditRating,
    ),
    assetsNotes: clampText(raw.assetsNotes, COC_DOSSIER_LONG_TEXT_MAX),
    skills: normalizeCocSkills(raw.skills),
    weapons: normalizeCocWeapons(raw.weapons),
    background: normalizeCocBackground(raw.background),
    injuriesScars: clampText(raw.injuriesScars, COC_DOSSIER_LONG_TEXT_MAX),
    phobiasManias: clampText(raw.phobiasManias, COC_DOSSIER_LONG_TEXT_MAX),
    mythosTomesSpells: clampText(
      raw.mythosTomesSpells,
      COC_DOSSIER_LONG_TEXT_MAX,
    ),
    encounters: clampText(raw.encounters, COC_DOSSIER_LONG_TEXT_MAX),
    gear: clampText(raw.gear, COC_DOSSIER_LONG_TEXT_MAX),
    fellowInvestigators: clampText(
      raw.fellowInvestigators,
      COC_DOSSIER_LONG_TEXT_MAX,
    ),
  };
}

export function cloneCocDossier(dossier: CocDossierData): CocDossierData {
  const norm = normalizeCocDossier(dossier);
  return {
    ...norm,
    skills: norm.skills.map((skill) => ({ ...skill })),
    weapons: norm.weapons.map((weapon) => ({ ...weapon })),
    background: { ...norm.background },
  };
}

export function areCocDossiersEqual(
  left: CocDossierData | undefined,
  right: CocDossierData | undefined,
): boolean {
  const normLeft = normalizeCocDossier(left);
  const normRight = normalizeCocDossier(right);
  if (
    normLeft.birthplace !== normRight.birthplace ||
    normLeft.creditRating !== normRight.creditRating ||
    normLeft.assetsNotes !== normRight.assetsNotes ||
    normLeft.injuriesScars !== normRight.injuriesScars ||
    normLeft.phobiasManias !== normRight.phobiasManias ||
    normLeft.mythosTomesSpells !== normRight.mythosTomesSpells ||
    normLeft.encounters !== normRight.encounters ||
    normLeft.gear !== normRight.gear ||
    normLeft.fellowInvestigators !== normRight.fellowInvestigators
  ) {
    return false;
  }
  if (
    normLeft.background.personalDescription !==
      normRight.background.personalDescription ||
    normLeft.background.ideology !== normRight.background.ideology ||
    normLeft.background.significantPeople !==
      normRight.background.significantPeople ||
    normLeft.background.meaningfulLocations !==
      normRight.background.meaningfulLocations ||
    normLeft.background.treasuredPossessions !==
      normRight.background.treasuredPossessions ||
    normLeft.background.traits !== normRight.background.traits ||
    normLeft.background.keyConnection !== normRight.background.keyConnection
  ) {
    return false;
  }
  if (normLeft.skills.length !== normRight.skills.length) return false;
  for (let i = 0; i < normLeft.skills.length; i += 1) {
    const leftSkill = normLeft.skills[i]!;
    const rightSkill = normRight.skills[i]!;
    if (
      leftSkill.id !== rightSkill.id ||
      leftSkill.name !== rightSkill.name ||
      leftSkill.base !== rightSkill.base ||
      leftSkill.value !== rightSkill.value ||
      leftSkill.checked !== rightSkill.checked
    ) {
      return false;
    }
  }
  if (normLeft.weapons.length !== normRight.weapons.length) return false;
  for (let i = 0; i < normLeft.weapons.length; i += 1) {
    const leftWeapon = normLeft.weapons[i]!;
    const rightWeapon = normRight.weapons[i]!;
    if (
      leftWeapon.id !== rightWeapon.id ||
      leftWeapon.name !== rightWeapon.name ||
      leftWeapon.skillName !== rightWeapon.skillName ||
      leftWeapon.skillValue !== rightWeapon.skillValue ||
      leftWeapon.damage !== rightWeapon.damage ||
      leftWeapon.range !== rightWeapon.range ||
      leftWeapon.attacks !== rightWeapon.attacks ||
      leftWeapon.ammo !== rightWeapon.ammo ||
      leftWeapon.malfunction !== rightWeapon.malfunction
    ) {
      return false;
    }
  }
  return true;
}

export function extractDiceNotationFromCocDamage(
  damage: string,
  db: string,
): string | null {
  const firstSegment = damage.split("/")[0]?.trim() ?? "";
  if (!firstSegment) return null;
  let resolved = firstSegment.replace(/\bDB\b/gi, db === "0" ? "" : db);
  resolved = resolved.replace(/\s+/g, "");
  resolved = resolved.replace(/\+\+/g, "+").replace(/\+-/g, "-");
  resolved = resolved.replace(/\+$/, "");
  if (!/\d*d\d+/i.test(resolved)) return null;
  if (!/^[0-9dD+\-]+$/.test(resolved)) return null;
  return resolved.toLowerCase();
}
