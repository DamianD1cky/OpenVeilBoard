import type { SheetCoreData, SheetEnvelope, SheetKind } from "./types.ts";

export type CityOfMistThemeCategory = "mythos" | "logos";

export type CityOfMistMythosType =
  | "adaptation"
  | "bastion"
  | "divination"
  | "expression"
  | "mobility"
  | "relic"
  | "subversion";

export type CityOfMistLogosType =
  | "defining_event"
  | "defining_relationship"
  | "mission"
  | "personality"
  | "possessions"
  | "routine"
  | "training";

export type CityOfMistThemeType = CityOfMistMythosType | CityOfMistLogosType;

export type CityOfMistAwakeningId =
  | "sleeper"
  | "touched"
  | "borderliner"
  | "legendary"
  | "avatar";

export type CityOfMistCoreMoveId =
  | "change_the_game"
  | "convince"
  | "face_danger"
  | "go_toe_to_toe"
  | "hit_with_all_youve_got"
  | "investigate"
  | "sneak_around"
  | "take_the_risk"
  | "see_through_the_mist"
  | "stop_holding_back";

export interface CityOfMistPowerTag {
  id: string;
  text: string;
  burned: boolean;
  broad: boolean;
}

export interface CityOfMistWeaknessTag {
  id: string;
  text: string;
  invoked: boolean;
}

export interface CityOfMistThemeCard {
  id: string;
  category: CityOfMistThemeCategory;
  type: CityOfMistThemeType;
  title: string;
  statement: string;
  attention: number;
  decay: number;
  powerTags: CityOfMistPowerTag[];
  weaknessTags: CityOfMistWeaknessTag[];
  improvements: string[];
  flipside: string;
}

export interface CityOfMistStatusEntry {
  id: string;
  name: string;
  spectrum: string;
  tier: number;
  polarity: "positive" | "negative" | "neutral";
  temporary: boolean;
}

export interface CityOfMistStoryTag {
  id: string;
  text: string;
  ongoing: boolean;
  burned: boolean;
}

export interface CityOfMistClueEntry {
  id: string;
  count: number;
  method: string;
  source: string;
}

export interface CityOfMistJuiceEntry {
  id: string;
  count: number;
  method: string;
}

export interface CityOfMistCrewBond {
  id: string;
  character: string;
  help: number;
  hurt: number;
}

export interface CityOfMistCasePin {
  id: string;
  code: string;
  title: string;
  memo: string;
  redacted: string;
}

export interface CityOfMistDossierData {
  archiveNo: string;
  alias: string;
  mythosConcept: string;
  logosConcept: string;
  crewName: string;
  quote: string;
  favs: string;
  dislikes: string;
  others: string;
  buildUp: number;
  evolutionMoments: string[];
  nemeses: string[];
  themes: CityOfMistThemeCard[];
  statuses: CityOfMistStatusEntry[];
  storyTags: CityOfMistStoryTag[];
  clues: CityOfMistClueEntry[];
  juice: CityOfMistJuiceEntry[];
  crewBonds: CityOfMistCrewBond[];
  casePins: CityOfMistCasePin[];
}

export interface CityOfMistThemeTypeOption {
  id: CityOfMistThemeType;
  category: CityOfMistThemeCategory;
  zh: string;
  en: string;
  hint: string;
}

export interface CityOfMistCoreMoveSpec {
  id: CityOfMistCoreMoveId;
  zh: string;
  en: string;
  summary: string;
  rollKind: "power" | "mythos_count" | "opposing_count";
}

export interface CityOfMistEvolutionMomentOption {
  id: string;
  label: string;
  detail: string;
}

export interface CityOfMistAwakeningSummary {
  id: CityOfMistAwakeningId;
  zh: string;
  en: string;
  mythosCount: number;
  logosCount: number;
  ratioLabel: string;
  description: string;
}

export interface CityOfMistRollPowerInput {
  positiveTags: number;
  negativeTags: number;
  positiveStatusTiers: readonly number[];
  negativeStatusTiers: readonly number[];
  hardMode?: boolean;
  burnTag?: boolean;
}

export interface CityOfMistRollPowerResult {
  rawPower: number;
  effectivePower: number;
  highestPositiveStatus: number;
  highestNegativeStatus: number;
  burnTag: boolean;
  burnTotal: number | null;
  notation: string;
  outcomeRule: string;
}

export const CITY_OF_MIST_SHORT_TEXT_MAX = 80;
export const CITY_OF_MIST_LONG_TEXT_MAX = 600;
export const CITY_OF_MIST_MAX_THEMES = 4;
export const CITY_OF_MIST_MAX_TAGS_PER_THEME = 8;
export const CITY_OF_MIST_MAX_WEAKNESSES_PER_THEME = 4;
export const CITY_OF_MIST_MAX_STATUSES = 12;
export const CITY_OF_MIST_MAX_STORY_TAGS = 16;
export const CITY_OF_MIST_MAX_CLUES = 12;
export const CITY_OF_MIST_MAX_JUICE = 12;
export const CITY_OF_MIST_MAX_BONDS = 10;
export const CITY_OF_MIST_MAX_CASE_PINS = 8;
export const CITY_OF_MIST_MAX_NEMESES = 8;

export const CITY_OF_MIST_MYTHOS_TYPES: readonly CityOfMistThemeTypeOption[] = [
  {
    id: "adaptation",
    category: "mythos",
    zh: "万变",
    en: "ADAPTATION",
    hint: "多面、临机应变或可塑性极强的神法技艺",
  },
  {
    id: "bastion",
    category: "mythos",
    zh: "坚壁",
    en: "BASTION",
    hint: "防护、不屈、守护他人或抵御伤害的壁垒",
  },
  {
    id: "divination",
    category: "mythos",
    zh: "感知",
    en: "DIVINATION",
    hint: "预见、洞察真相、追踪痕迹或超常感官",
  },
  {
    id: "expression",
    category: "mythos",
    zh: "外显",
    en: "EXPRESSION",
    hint: "将传奇力量化为攻势、威压或改变现实的显形",
  },
  {
    id: "mobility",
    category: "mythos",
    zh: "机动",
    en: "MOBILITY",
    hint: "飞行、穿梭阴影、瞬移或惊人的敏捷身法",
  },
  {
    id: "relic",
    category: "mythos",
    zh: "遗物",
    en: "RELIC",
    hint: "寄宿神法力量的奇异器物、武装或传世物件",
  },
  {
    id: "subversion",
    category: "mythos",
    zh: "诡秘",
    en: "SUBVERSION",
    hint: "伪装、欺瞒、操弄心智或悄无声息的潜伏",
  },
];

export const CITY_OF_MIST_LOGOS_TYPES: readonly CityOfMistThemeTypeOption[] = [
  {
    id: "defining_event",
    category: "logos",
    zh: "事件",
    en: "DEFINING EVENT",
    hint: "彻底改写角色人生的创伤、转折或荣耀时刻",
  },
  {
    id: "defining_relationship",
    category: "logos",
    zh: "关系",
    en: "DEFINING RELATIONSHIP",
    hint: "搭档、亲人、线人或牵动角色抉择的重要纽带",
  },
  {
    id: "mission",
    category: "logos",
    zh: "使命",
    en: "MISSION",
    hint: "矢志不渝追查的真相、复仇或守护誓言",
  },
  {
    id: "personality",
    category: "logos",
    zh: "个性",
    en: "PERSONALITY",
    hint: "鲜明脾性、行事准则与为人处世的魅力",
  },
  {
    id: "possessions",
    category: "logos",
    zh: "财产",
    en: "POSSESSIONS",
    hint: "爱车、安全屋、老旧装备或赖以谋生的器物",
  },
  {
    id: "routine",
    category: "logos",
    zh: "例程",
    en: "ROUTINE",
    hint: "日常职业、巡逻街区与周而复始的生活轨迹",
  },
  {
    id: "training",
    category: "logos",
    zh: "训练",
    en: "TRAINING",
    hint: "经年累月习得的格斗、鉴证、医学或专业技艺",
  },
];

const MYTHOS_TYPE_SET = new Set<string>(
  CITY_OF_MIST_MYTHOS_TYPES.map((item) => item.id),
);
const LOGOS_TYPE_SET = new Set<string>(
  CITY_OF_MIST_LOGOS_TYPES.map((item) => item.id),
);

export function getCityOfMistThemeTypeOption(
  type: CityOfMistThemeType,
): CityOfMistThemeTypeOption {
  const found =
    CITY_OF_MIST_MYTHOS_TYPES.find((item) => item.id === type) ??
    CITY_OF_MIST_LOGOS_TYPES.find((item) => item.id === type);
  return found ?? CITY_OF_MIST_LOGOS_TYPES[5]!;
}

export const CITY_OF_MIST_CORE_MOVES: readonly CityOfMistCoreMoveSpec[] = [
  {
    id: "investigate",
    zh: "调查",
    en: "INVESTIGATE",
    summary: "按效力获得线索；7–9 伴随危险、不完整信息或反问",
    rollKind: "power",
  },
  {
    id: "change_the_game",
    zh: "改变局势",
    en: "CHANGE THE GAME",
    summary: "获得活力以创造/燃尽标签或施加/降低状态；10+ 至少 2 点",
    rollKind: "power",
  },
  {
    id: "convince",
    zh: "说服",
    en: "CONVINCE",
    summary: "令对方承受对应负担或让步；10+ 至少暂时照办",
    rollKind: "power",
  },
  {
    id: "face_danger",
    zh: "直面危险",
    en: "FACE DANGER",
    summary: "10+ 完全挡下状态；7–9 降 1 级；6- 完整承受",
    rollKind: "power",
  },
  {
    id: "go_toe_to_toe",
    zh: "针锋相对",
    en: "GO TOE TO TOE",
    summary: "争夺控制权：在达成目标、挫败对手、防反击中选 1（10+ 选 2）",
    rollKind: "power",
  },
  {
    id: "hit_with_all_youve_got",
    zh: "全力一击",
    en: "HIT WITH ALL YOU'VE GOT",
    summary: "趁机造成最大打击并施加持续状态；10+ 选 2 项附带控制",
    rollKind: "power",
  },
  {
    id: "sneak_around",
    zh: "隐秘行事",
    en: "SNEAK AROUND",
    summary: "潜伏或欺瞒；7–9 留下破绽、被察觉或迫近麻烦",
    rollKind: "power",
  },
  {
    id: "take_the_risk",
    zh: "承担风险",
    en: "TAKE THE RISK",
    summary: "完成危险壮举；7–9 仍成功但须接受吃亏交易或不利选择",
    rollKind: "power",
  },
  {
    id: "see_through_the_mist",
    zh: "看穿迷雾",
    en: "SEE THROUGH THE MIST",
    summary: "特殊动作：2d6 + 神法主题数（不计标签与状态）穿透迷雾",
    rollKind: "mythos_count",
  },
  {
    id: "stop_holding_back",
    zh: "超限解放",
    en: "STOP HOLDING BACK",
    summary: "特殊动作：2d6 + 对立类别主主题数（不计效力），承受对应代价",
    rollKind: "opposing_count",
  },
];

export const CITY_OF_MIST_EVOLUTION_MOMENTS: readonly CityOfMistEvolutionMomentOption[] = [
  {
    id: "broad_power_tag",
    label: "另选一个宽泛力量标签",
    detail: "可额外拥有至多 2 个宽泛力量标签（p.192）",
  },
  {
    id: "extra_theme_ally",
    label: "获得附加主题：盟友",
    detail: "在四大主主题之外获得盟友附加主题",
  },
  {
    id: "extra_theme_base",
    label: "获得附加主题：行动基地",
    detail: "获得安全屋、事务所或隐秘据点附加主题",
  },
  {
    id: "extra_theme_ride",
    label: "获得附加主题：载具",
    detail: "获得专属改装座驾或特殊载具附加主题",
  },
  {
    id: "get_rid_of_nemesis",
    label: "摆脱报应",
    detail: "获得永久解决当前及未来报应的契机（p.193）",
  },
  {
    id: "metamorphosis",
    label: "经历蜕变",
    detail: "彻底重塑概念、主题、标签与身份/谜题一次（p.193）",
  },
  {
    id: "leave_the_city",
    label: "离开迷雾之城",
    detail: "能够穿越城市边界离开并返回（p.194）",
  },
  {
    id: "dynamite_move_1",
    label: "一个核心动作永久成为非同凡响！ #1",
    detail: "该核心动作投出 12+ 触发非凡成功（可分别选 3 次）",
  },
  {
    id: "dynamite_move_2",
    label: "一个核心动作永久成为非同凡响！ #2",
    detail: "指定第二项核心动作永久成为非同凡响！",
  },
  {
    id: "dynamite_move_3",
    label: "一个核心动作永久成为非同凡响！ #3",
    detail: "指定第三项核心动作永久成为非同凡响！",
  },
  {
    id: "see_through_mist_permanent",
    label: "看穿迷雾",
    detail: "重大发现或永久看穿特定类型的迷雾遮蔽（p.194）",
  },
];

const VALID_EVOLUTION_IDS = new Set<string>(
  CITY_OF_MIST_EVOLUTION_MOMENTS.map((item) => item.id),
);

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number.parseInt(value, 10)
        : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function cleanText(value: unknown, maxLen = CITY_OF_MIST_SHORT_TEXT_MAX): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function cleanMultiline(value: unknown, maxLen = CITY_OF_MIST_LONG_TEXT_MAX): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, maxLen);
}

export function createStarterThemeCard(
  category: CityOfMistThemeCategory,
  index: number,
): CityOfMistThemeCard {
  const defaultType: CityOfMistThemeType =
    category === "mythos" ? "expression" : "routine";
  return {
    id: `theme-${category}-${index + 1}`,
    category,
    type: defaultType,
    title: "",
    statement: "",
    attention: 0,
    decay: 0,
    powerTags: [
      { id: `pt-${index + 1}-1`, text: "", burned: false, broad: false },
      { id: `pt-${index + 1}-2`, text: "", burned: false, broad: false },
      { id: `pt-${index + 1}-3`, text: "", burned: false, broad: false },
    ],
    weaknessTags: [{ id: `wt-${index + 1}-1`, text: "", invoked: false }],
    improvements: [],
    flipside: "",
  };
}

export const DEFAULT_CITY_OF_MIST_DOSSIER: CityOfMistDossierData = {
  archiveNo: "MIST-2026-001",
  alias: "",
  mythosConcept: "",
  logosConcept: "",
  crewName: "",
  quote: "",
  favs: "",
  dislikes: "",
  others: "",
  buildUp: 0,
  evolutionMoments: [],
  nemeses: [],
  themes: [
    createStarterThemeCard("mythos", 0),
    createStarterThemeCard("mythos", 1),
    createStarterThemeCard("logos", 2),
    createStarterThemeCard("logos", 3),
  ],
  statuses: [],
  storyTags: [],
  clues: [],
  juice: [],
  crewBonds: [],
  casePins: [],
};

export function computeCityOfMistAwakening(
  themes: readonly CityOfMistThemeCard[],
): CityOfMistAwakeningSummary {
  const mythosCount = themes.filter((theme) => theme.category === "mythos").length;
  const logosCount = themes.filter((theme) => theme.category === "logos").length;
  const ratioLabel = `${mythosCount}M : ${logosCount}L`;

  if (mythosCount === 0) {
    return {
      id: "sleeper",
      zh: "沉睡者",
      en: "SLEEPER",
      mythosCount,
      logosCount,
      ratioLabel,
      description: "完全受迷雾笼罩（-5），仅余秘密谜题可能重燃觉醒",
    };
  }
  if (logosCount === 0) {
    return {
      id: "avatar",
      zh: "化身",
      en: "AVATAR",
      mythosCount,
      logosCount,
      ratioLabel,
      description: "彻底拥抱传奇，仅凭神法唯一目标行动并留存秘密身份",
    };
  }
  if (mythosCount === 1) {
    return {
      id: "touched",
      zh: "接触者",
      en: "TOUCHED",
      mythosCount,
      logosCount,
      ratioLabel,
      description: "凡人生活仍占主导，神法初现端倪（1 神法 / 3 理法）",
    };
  }
  if (mythosCount >= 3) {
    return {
      id: "legendary",
      zh: "传颂者",
      en: "LEGENDARY",
      mythosCount,
      logosCount,
      ratioLabel,
      description: "身负强大传奇之力，仅靠最后一点凡人锚点维系自我",
    };
  }
  return {
    id: "borderliner",
    zh: "临界者",
    en: "BORDERLINER",
    mythosCount,
    logosCount,
    ratioLabel,
    description: "游走于传奇与日常的刀锋之上（2 神法 / 2 理法）",
  };
}

export function convertHardModePower(rawPower: number): number {
  const sign = rawPower < 0 ? -1 : 1;
  const mag = Math.abs(Math.trunc(rawPower));
  if (mag === 0) return 0;
  if (mag === 1) return sign * 1;
  if (mag === 2 || mag === 3) return sign * 2;
  if (mag >= 4 && mag <= 6) return sign * 3;
  return sign * 4;
}

export function formatSignedPower(power: number): string {
  if (power > 0) return `+${power}`;
  return String(power);
}

export function computeCityOfMistRollPower(
  input: CityOfMistRollPowerInput,
): CityOfMistRollPowerResult {
  const posTags = Math.max(0, Math.trunc(input.positiveTags));
  const negTags = Math.max(0, Math.trunc(input.negativeTags));
  const highestPositiveStatus = input.positiveStatusTiers.reduce(
    (max, tier) => Math.max(max, clampInt(tier, 0, 6, 0)),
    0,
  );
  const highestNegativeStatus = input.negativeStatusTiers.reduce(
    (max, tier) => Math.max(max, clampInt(tier, 0, 6, 0)),
    0,
  );

  if (input.burnTag) {
    const netStatus = highestPositiveStatus - highestNegativeStatus;
    const rawPower = 3 + netStatus;
    const effectivePower = input.hardMode
      ? convertHardModePower(rawPower)
      : rawPower;
    const burnTotal = 7 + effectivePower;
    return {
      rawPower,
      effectivePower,
      highestPositiveStatus,
      highestNegativeStatus,
      burnTag: true,
      burnTotal,
      notation: `2d6${effectivePower >= 0 ? `+${effectivePower}` : `${effectivePower}`}`,
      outcomeRule: `燃尽标签保底（视为 7 + 效力 ${formatSignedPower(effectivePower)} = ${burnTotal}）`,
    };
  }

  const rawPower =
    posTags - negTags + highestPositiveStatus - highestNegativeStatus;
  const effectivePower = input.hardMode
    ? convertHardModePower(rawPower)
    : rawPower;
  const notation =
    effectivePower === 0
      ? "2d6"
      : `2d6${effectivePower > 0 ? `+${effectivePower}` : `${effectivePower}`}`;

  return {
    rawPower,
    effectivePower,
    highestPositiveStatus,
    highestNegativeStatus,
    burnTag: false,
    burnTotal: null,
    notation,
    outcomeRule: "6- 失败 / 7–9 普通成功 / 10+ 巨大成功（12+ 非同凡响！）",
  };
}

function normalizeThemeType(
  category: CityOfMistThemeCategory,
  rawType: unknown,
): CityOfMistThemeType {
  if (typeof rawType === "string") {
    if (category === "mythos" && MYTHOS_TYPE_SET.has(rawType)) {
      return rawType as CityOfMistMythosType;
    }
    if (category === "logos" && LOGOS_TYPE_SET.has(rawType)) {
      return rawType as CityOfMistLogosType;
    }
  }
  return category === "mythos" ? "expression" : "routine";
}

function normalizeThemeCard(
  raw: unknown,
  index: number,
): CityOfMistThemeCard {
  const record =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const category: CityOfMistThemeCategory =
    record.category === "mythos" || record.category === "logos"
      ? record.category
      : index < 2
        ? "mythos"
        : "logos";
  const type = normalizeThemeType(category, record.type);
  const id = cleanText(record.id, 48) || `theme-${category}-${index + 1}`;

  const rawPowerTags = Array.isArray(record.powerTags) ? record.powerTags : [];
  const powerTags: CityOfMistPowerTag[] = rawPowerTags
    .slice(0, CITY_OF_MIST_MAX_TAGS_PER_THEME)
    .map((entry, tagIndex) => {
      const item =
        entry && typeof entry === "object"
          ? (entry as Record<string, unknown>)
          : {};
      return {
        id: cleanText(item.id, 48) || `${id}-pt-${tagIndex + 1}`,
        text: cleanText(item.text, CITY_OF_MIST_SHORT_TEXT_MAX),
        burned: Boolean(item.burned),
        broad: Boolean(item.broad),
      };
    });

  const rawWeaknessTags = Array.isArray(record.weaknessTags)
    ? record.weaknessTags
    : [];
  const weaknessTags: CityOfMistWeaknessTag[] = rawWeaknessTags
    .slice(0, CITY_OF_MIST_MAX_WEAKNESSES_PER_THEME)
    .map((entry, tagIndex) => {
      const item =
        entry && typeof entry === "object"
          ? (entry as Record<string, unknown>)
          : {};
      return {
        id: cleanText(item.id, 48) || `${id}-wt-${tagIndex + 1}`,
        text: cleanText(item.text, CITY_OF_MIST_SHORT_TEXT_MAX),
        invoked: Boolean(item.invoked),
      };
    });

  const improvements = Array.isArray(record.improvements)
    ? record.improvements
        .map((item) => cleanText(item, 120))
        .filter(Boolean)
        .slice(0, 8)
    : [];

  return {
    id,
    category,
    type,
    title: cleanText(record.title, CITY_OF_MIST_SHORT_TEXT_MAX),
    statement: cleanText(record.statement, 160),
    attention: clampInt(record.attention, 0, 3, 0),
    decay: clampInt(record.decay, 0, 3, 0),
    powerTags:
      powerTags.length > 0
        ? powerTags
        : [{ id: `${id}-pt-1`, text: "", burned: false, broad: false }],
    weaknessTags:
      weaknessTags.length > 0
        ? weaknessTags
        : [{ id: `${id}-wt-1`, text: "", invoked: false }],
    improvements,
    flipside: cleanText(record.flipside, CITY_OF_MIST_SHORT_TEXT_MAX),
  };
}

export function normalizeCityOfMistDossier(raw: unknown): CityOfMistDossierData {
  if (!raw || typeof raw !== "object") {
    return cloneCityOfMistDossier(DEFAULT_CITY_OF_MIST_DOSSIER);
  }
  const record = raw as Record<string, unknown>;

  const rawThemes = Array.isArray(record.themes) ? record.themes : [];
  const themes =
    rawThemes.length > 0
      ? rawThemes
          .slice(0, CITY_OF_MIST_MAX_THEMES)
          .map((item, idx) => normalizeThemeCard(item, idx))
      : DEFAULT_CITY_OF_MIST_DOSSIER.themes.map((item, idx) =>
          normalizeThemeCard(item, idx),
        );

  const statuses: CityOfMistStatusEntry[] = Array.isArray(record.statuses)
    ? record.statuses
        .slice(0, CITY_OF_MIST_MAX_STATUSES)
        .map((entry, idx) => {
          const item =
            entry && typeof entry === "object"
              ? (entry as Record<string, unknown>)
              : {};
          const polarity: CityOfMistStatusEntry["polarity"] =
            item.polarity === "positive" ||
            item.polarity === "negative" ||
            item.polarity === "neutral"
              ? item.polarity
              : "negative";
          return {
            id: cleanText(item.id, 48) || `status-${idx + 1}`,
            name: cleanText(item.name, 48),
            spectrum: cleanText(item.spectrum, 36),
            tier: clampInt(item.tier, 1, 6, 1),
            polarity,
            temporary: Boolean(item.temporary),
          };
        })
        .filter((item) => item.name.length > 0 || item.spectrum.length > 0)
    : [];

  const storyTags: CityOfMistStoryTag[] = Array.isArray(record.storyTags)
    ? record.storyTags
        .slice(0, CITY_OF_MIST_MAX_STORY_TAGS)
        .map((entry, idx) => {
          const item =
            entry && typeof entry === "object"
              ? (entry as Record<string, unknown>)
              : {};
          return {
            id: cleanText(item.id, 48) || `story-${idx + 1}`,
            text: cleanText(item.text, CITY_OF_MIST_SHORT_TEXT_MAX),
            ongoing: item.ongoing !== false,
            burned: Boolean(item.burned),
          };
        })
        .filter((item) => item.text.length > 0)
    : [];

  const clues: CityOfMistClueEntry[] = Array.isArray(record.clues)
    ? record.clues
        .slice(0, CITY_OF_MIST_MAX_CLUES)
        .map((entry, idx) => {
          const item =
            entry && typeof entry === "object"
              ? (entry as Record<string, unknown>)
              : {};
          return {
            id: cleanText(item.id, 48) || `clue-${idx + 1}`,
            count: clampInt(item.count, 0, 20, 1),
            method: cleanText(item.method, 64),
            source: cleanText(item.source, 64),
          };
        })
        .filter((item) => item.method.length > 0 || item.source.length > 0)
    : [];

  const juice: CityOfMistJuiceEntry[] = Array.isArray(record.juice)
    ? record.juice
        .slice(0, CITY_OF_MIST_MAX_JUICE)
        .map((entry, idx) => {
          const item =
            entry && typeof entry === "object"
              ? (entry as Record<string, unknown>)
              : {};
          return {
            id: cleanText(item.id, 48) || `juice-${idx + 1}`,
            count: clampInt(item.count, 0, 20, 1),
            method: cleanText(item.method, 64),
          };
        })
        .filter((item) => item.method.length > 0)
    : [];

  const crewBonds: CityOfMistCrewBond[] = Array.isArray(record.crewBonds)
    ? record.crewBonds
        .slice(0, CITY_OF_MIST_MAX_BONDS)
        .map((entry, idx) => {
          const item =
            entry && typeof entry === "object"
              ? (entry as Record<string, unknown>)
              : {};
          return {
            id: cleanText(item.id, 48) || `bond-${idx + 1}`,
            character: cleanText(item.character, 48),
            help: clampInt(item.help, 0, 9, 0),
            hurt: clampInt(item.hurt, 0, 9, 0),
          };
        })
        .filter((item) => item.character.length > 0)
    : [];

  const casePins: CityOfMistCasePin[] = Array.isArray(record.casePins)
    ? record.casePins
        .slice(0, CITY_OF_MIST_MAX_CASE_PINS)
        .map((entry, idx) => {
          const item =
            entry && typeof entry === "object"
              ? (entry as Record<string, unknown>)
              : {};
          return {
            id: cleanText(item.id, 48) || `pin-${idx + 1}`,
            code:
              cleanText(item.code, 12) ||
              String(idx + 1).padStart(2, "0"),
            title: cleanText(item.title, 48),
            memo: cleanText(item.memo, 160),
            redacted: cleanText(item.redacted, 48),
          };
        })
        .filter((item) => item.title.length > 0 || item.memo.length > 0)
    : [];

  const evolutionMoments: string[] = [];
  if (Array.isArray(record.evolutionMoments)) {
    const seen = new Set<string>();
    for (const item of record.evolutionMoments) {
      if (
        typeof item === "string" &&
        VALID_EVOLUTION_IDS.has(item) &&
        !seen.has(item)
      ) {
        seen.add(item);
        evolutionMoments.push(item);
      }
    }
  }

  const nemeses = Array.isArray(record.nemeses)
    ? record.nemeses
        .map((item) => cleanText(item, 64))
        .filter(Boolean)
        .slice(0, CITY_OF_MIST_MAX_NEMESES)
    : [];

  return {
    archiveNo:
      cleanText(record.archiveNo, 32) || DEFAULT_CITY_OF_MIST_DOSSIER.archiveNo,
    alias: cleanText(record.alias, 48),
    mythosConcept: cleanText(record.mythosConcept, CITY_OF_MIST_SHORT_TEXT_MAX),
    logosConcept: cleanText(record.logosConcept, CITY_OF_MIST_SHORT_TEXT_MAX),
    crewName: cleanText(record.crewName, 64),
    quote: cleanText(record.quote, 140),
    favs: cleanMultiline(record.favs, 240),
    dislikes: cleanMultiline(record.dislikes, 240),
    others: cleanMultiline(record.others, 320),
    buildUp: clampInt(record.buildUp, 0, 5, 0),
    evolutionMoments,
    nemeses,
    themes,
    statuses,
    storyTags,
    clues,
    juice,
    crewBonds,
    casePins,
  };
}

export function cloneCityOfMistDossier(
  dossier: CityOfMistDossierData,
): CityOfMistDossierData {
  return {
    ...dossier,
    evolutionMoments: [...dossier.evolutionMoments],
    nemeses: [...dossier.nemeses],
    themes: dossier.themes.map((theme) => ({
      ...theme,
      powerTags: theme.powerTags.map((tag) => ({ ...tag })),
      weaknessTags: theme.weaknessTags.map((tag) => ({ ...tag })),
      improvements: [...theme.improvements],
    })),
    statuses: dossier.statuses.map((status) => ({ ...status })),
    storyTags: dossier.storyTags.map((tag) => ({ ...tag })),
    clues: dossier.clues.map((clue) => ({ ...clue })),
    juice: dossier.juice.map((item) => ({ ...item })),
    crewBonds: dossier.crewBonds.map((bond) => ({ ...bond })),
    casePins: dossier.casePins.map((pin) => ({ ...pin })),
  };
}

export function areCityOfMistDossiersEqual(
  left: CityOfMistDossierData | undefined,
  right: CityOfMistDossierData | undefined,
): boolean {
  const normLeft = normalizeCityOfMistDossier(left);
  const normRight = normalizeCityOfMistDossier(right);
  return JSON.stringify(normLeft) === JSON.stringify(normRight);
}

function readActiveCoreRecord(sheet: SheetEnvelope): Record<string, unknown> {
  if (sheet.visibility === "gm_only") {
    return sheet.secretOverlay?.secretCore ?? {};
  }
  return sheet.coreData;
}

export function resolveCityOfMistDossier(
  sheet: SheetEnvelope,
): CityOfMistDossierData | null {
  if (sheet.kind !== "pc") return null;
  const activeCore = readActiveCoreRecord(sheet);
  if (
    activeCore.dossierSystem !== "city_of_mist" &&
    !activeCore.cityOfMistDossier
  ) {
    return null;
  }
  return normalizeCityOfMistDossier(activeCore.cityOfMistDossier);
}

export function extractSavedCityOfMistDossier(
  sheet: SheetEnvelope,
): CityOfMistDossierData {
  if (sheet.kind !== "pc") {
    return cloneCityOfMistDossier(DEFAULT_CITY_OF_MIST_DOSSIER);
  }
  const activeCore = readActiveCoreRecord(sheet);
  return normalizeCityOfMistDossier(activeCore.cityOfMistDossier);
}

export function mergeCityOfMistDossierIntoCoreRecord(
  record: Record<string, unknown>,
  kind: SheetKind,
  draft?: CityOfMistDossierData,
): Record<string, unknown> {
  if (kind !== "pc" || !draft) return record;
  const isCityOfMist =
    record.dossierSystem === "city_of_mist" ||
    Boolean(record.cityOfMistDossier) ||
    !areCityOfMistDossiersEqual(draft, DEFAULT_CITY_OF_MIST_DOSSIER);
  if (!isCityOfMist) {
    return record;
  }
  return {
    ...record,
    cityOfMistDossier: normalizeCityOfMistDossier(draft) as unknown as Record<
      string,
      unknown
    >,
  };
}

export function mergeCityOfMistDossierIntoCoreData(
  coreData: SheetCoreData,
  kind: SheetKind,
  draft?: CityOfMistDossierData,
): SheetCoreData {
  const merged = mergeCityOfMistDossierIntoCoreRecord(
    { ...coreData },
    kind,
    draft,
  );
  return {
    ...coreData,
    ...merged,
    intro: typeof merged.intro === "string" ? merged.intro : coreData.intro,
  };
}
