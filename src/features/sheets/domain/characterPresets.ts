import {
  mergeCainIdCardIntoCoreData,
  type CainBlasphemyId,
  type CainCardVariant,
  type CainCategory,
} from "./cainIdCard.ts";
import type {
  CreateSheetInput,
  DossierSystemId,
  GenericAttributesModule,
  SheetCoreData,
  SheetEnvelope,
} from "./types.ts";

export const VAN_HELSING_PRESET_KEY = "van-helsing-cain-v1";
export const VAN_HELSING_PORTRAIT_URL = "/portraits/van-helsing.webp";
export const THESEUS_PRESET_ID = "theseus-cain-v1";
export const THESEUS_PORTRAIT_URL = "/portraits/theseus.webp";
export const JIM_PRESET_ID = "jim-cain-v1";
export const JIM_PORTRAIT_URL = "/portraits/jim.webp";
export const LAKELONG_PRESET_ID = "lakelong-cain-v1";

export interface CharacterCardPresetOption {
  id: string;
  label: string;
  buildInput: () => CreateSheetInput;
}

export interface CharacterDossierPresetOption {
  id: string;
  label: string;
  system: DossierSystemId;
  summary: string;
  buildInput: () => CreateSheetInput;
}

interface CainExorcistPresetSpec {
  slug: string;
  presetKey: string;
  name: string;
  latinName: string;
  xid: string;
  portraitUrl: string | null;
  intro: string;
  category: CainCategory;
  blasphemy: CainBlasphemyId;
  agenda: string;
  stressMax: number;
}

const VAN_HELSING_SPEC: CainExorcistPresetSpec = {
  slug: "van-helsing",
  presetKey: VAN_HELSING_PRESET_KEY,
  name: "范海辛",
  latinName: "VAN HELSING",
  xid: "X-6767",
  portraitUrl: VAN_HELSING_PORTRAIT_URL,
  intro:
    "【往日不再】驱魔人档案｜性别：男 · 身高：187cm · 体重：79kg · 发色：black · 眼睛：blue · 目光炯炯。",
  category: "I",
  blasphemy: "tension",
  agenda: "独行者 LONER",
  stressMax: 6,
};

const THESEUS_SPEC: CainExorcistPresetSpec = {
  slug: "theseus",
  presetKey: THESEUS_PRESET_ID,
  name: "忒修斯",
  latinName: "THESEUS",
  xid: "X-1754",
  portraitUrl: THESEUS_PORTRAIT_URL,
  intro:
    "【往日不再】驱魔人档案｜性别：男 · 身高：182cm · 体重：75kg · 发色：黑色 · 眼睛：绿色。",
  category: "III",
  blasphemy: "vector",
  agenda: "",
  stressMax: 6,
};

const JIM_SPEC: CainExorcistPresetSpec = {
  slug: "jim",
  presetKey: JIM_PRESET_ID,
  name: "吉姆",
  latinName: "JIM",
  xid: "X-0916",
  portraitUrl: JIM_PORTRAIT_URL,
  intro:
    "【往日不再】驱魔人档案｜性别：女 · 身高：173cm · 体重：59kg · 发色：黑色 · 眼睛：浅红色。",
  category: "III",
  blasphemy: "whisper",
  agenda: "",
  stressMax: 7,
};

const LAKELONG_SPEC: CainExorcistPresetSpec = {
  slug: "lakelong",
  presetKey: LAKELONG_PRESET_ID,
  name: "拉克隆",
  latinName: "",
  xid: "X-7777",
  portraitUrl: null,
  intro:
    "【往日不再】驱魔人档案｜性别：男 · 身高：186cm · 体重：102kg · 发色：黑夹灰 · 眼睛：琥珀色。",
  category: "III",
  blasphemy: "gate",
  agenda: "",
  stressMax: 6,
};

function buildCainExorcistModules(stressMax: number): {
  generic_attributes: GenericAttributesModule;
} {
  return {
    generic_attributes: {
      items: {
        stress: {
          id: "stress",
          name: "压力",
          value: 0,
          max: stressMax,
          sortOrder: 0,
          v: 1,
        },
        harm: {
          id: "harm",
          name: "损伤",
          value: 0,
          sortOrder: 1,
          v: 1,
        },
        affliction_1: {
          id: "affliction_1",
          name: "困境 I",
          value: 0,
          max: 3,
          sortOrder: 2,
          v: 1,
        },
        affliction_2: {
          id: "affliction_2",
          name: "困境 II",
          value: 0,
          max: 3,
          sortOrder: 3,
          v: 1,
        },
        affliction_3: {
          id: "affliction_3",
          name: "困境 III",
          value: 0,
          max: 3,
          sortOrder: 4,
          v: 1,
        },
      },
    },
  };
}

function buildCainExorcistCoreData(
  spec: CainExorcistPresetSpec,
  variant: CainCardVariant,
  issuedStyles: readonly ("cain-classic" | "cain-obsidian")[] = [
    variant === "obsidian" ? "cain-obsidian" : "cain-classic",
  ],
  now = new Date().toISOString(),
): SheetCoreData {
  const base: SheetCoreData = {
    subtitle: "驱魔人 · 城堡部认证",
    intro: spec.intro,
    xid: spec.xid,
    dossierSystem: "cain",
    issuedCards: issuedStyles.map((style) => ({
      cardId: style,
      style,
      issuedAt: now,
    })),
    ...(spec.portraitUrl ? { builtinPortraitUrl: spec.portraitUrl } : {}),
  };
  return mergeCainIdCardIntoCoreData(base, "pc", {
    enabled: true,
    variant,
    category: spec.category,
    blasphemy: spec.blasphemy,
    agenda: spec.agenda,
    latinName: spec.latinName,
  });
}

function buildCainExorcistDossierInput(
  spec: CainExorcistPresetSpec,
  now = new Date().toISOString(),
): CreateSheetInput {
  return {
    kind: "pc",
    name: spec.name,
    visibility: "revealed",
    coreData: buildCainExorcistCoreData(
      spec,
      "classic",
      ["cain-classic", "cain-obsidian"],
      now,
    ),
    modules: buildCainExorcistModules(spec.stressMax),
  };
}

function buildCainExorcistCreateInput(
  spec: CainExorcistPresetSpec,
  variant: CainCardVariant,
): CreateSheetInput {
  return {
    kind: "pc",
    name: spec.name,
    visibility: "revealed",
    coreData: buildCainExorcistCoreData(spec, variant),
    modules: buildCainExorcistModules(spec.stressMax),
  };
}

function buildCainExorcistDemoSheets(
  spec: CainExorcistPresetSpec,
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return [
    {
      id: `demo-pc-${spec.slug}-${campaignId}`,
      campaignId,
      kind: "pc",
      ownerUserId: null,
      visibility: "revealed",
      schemaVersion: 1,
      name: spec.name,
      portraitPath: null,
      portraitUrl: null,
      coreData: buildCainExorcistCoreData(
        spec,
        "classic",
        ["cain-classic", "cain-obsidian"],
        now,
      ),
      modules: buildCainExorcistModules(spec.stressMax),
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildVanHelsingCreateInput(
  variant: CainCardVariant,
): CreateSheetInput {
  return buildCainExorcistCreateInput(VAN_HELSING_SPEC, variant);
}

export function buildVanHelsingDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(VAN_HELSING_SPEC, campaignId, now);
}

export function buildTheseusCreateInput(
  variant: CainCardVariant,
): CreateSheetInput {
  return buildCainExorcistCreateInput(THESEUS_SPEC, variant);
}

export function buildTheseusDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(THESEUS_SPEC, campaignId, now);
}

export function buildJimCreateInput(variant: CainCardVariant): CreateSheetInput {
  return buildCainExorcistCreateInput(JIM_SPEC, variant);
}

export function buildJimDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(JIM_SPEC, campaignId, now);
}

export function buildLakelongCreateInput(
  variant: CainCardVariant,
): CreateSheetInput {
  return buildCainExorcistCreateInput(LAKELONG_SPEC, variant);
}

export function buildLakelongDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  return buildCainExorcistDemoSheets(LAKELONG_SPEC, campaignId, now);
}

export const DEMO_PRESET_SEEDS = [
  {
    key: VAN_HELSING_PRESET_KEY,
    slug: VAN_HELSING_SPEC.slug,
    buildSheets: buildVanHelsingDemoSheets,
  },
  {
    key: THESEUS_PRESET_ID,
    slug: THESEUS_SPEC.slug,
    buildSheets: buildTheseusDemoSheets,
  },
  {
    key: JIM_PRESET_ID,
    slug: JIM_SPEC.slug,
    buildSheets: buildJimDemoSheets,
  },
  {
    key: LAKELONG_PRESET_ID,
    slug: LAKELONG_SPEC.slug,
    buildSheets: buildLakelongDemoSheets,
  },
] as const;

export const CHARACTER_DOSSIER_PRESETS: readonly CharacterDossierPresetOption[] = [
  {
    id: "van-helsing-dossier",
    label: "范海辛",
    system: "cain",
    summary: "CAT I · 张力 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(VAN_HELSING_SPEC),
  },
  {
    id: "theseus-dossier",
    label: "忒修斯",
    system: "cain",
    summary: "CAT III · 矢量 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(THESEUS_SPEC),
  },
  {
    id: "jim-dossier",
    label: "吉姆",
    system: "cain",
    summary: "CAT III · 低语 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(JIM_SPEC),
  },
  {
    id: "lakelong-dossier",
    label: "拉克隆",
    system: "cain",
    summary: "CAT III · 门 · 白/黑双卡",
    buildInput: () => buildCainExorcistDossierInput(LAKELONG_SPEC),
  },
];

export const CHARACTER_CARD_PRESETS: readonly CharacterCardPresetOption[] = [
  {
    id: "van-helsing-classic",
    label: "范海辛 · CAIN 白卡",
    buildInput: () => buildVanHelsingCreateInput("classic"),
  },
  {
    id: "van-helsing-obsidian",
    label: "范海辛 · CAIN 黑卡",
    buildInput: () => buildVanHelsingCreateInput("obsidian"),
  },
  {
    id: "theseus-classic",
    label: "忒修斯 · CAIN 白卡",
    buildInput: () => buildTheseusCreateInput("classic"),
  },
  {
    id: "theseus-obsidian",
    label: "忒修斯 · CAIN 黑卡",
    buildInput: () => buildTheseusCreateInput("obsidian"),
  },
  {
    id: "jim-classic",
    label: "吉姆 · CAIN 白卡",
    buildInput: () => buildJimCreateInput("classic"),
  },
  {
    id: "jim-obsidian",
    label: "吉姆 · CAIN 黑卡",
    buildInput: () => buildJimCreateInput("obsidian"),
  },
  {
    id: "lakelong-classic",
    label: "拉克隆 · CAIN 白卡",
    buildInput: () => buildLakelongCreateInput("classic"),
  },
  {
    id: "lakelong-obsidian",
    label: "拉克隆 · CAIN 黑卡",
    buildInput: () => buildLakelongCreateInput("obsidian"),
  },
];
