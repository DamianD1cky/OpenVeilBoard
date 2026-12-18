import {
  mergeCainIdCardIntoCoreData,
  type CainCardVariant,
} from "./cainIdCard.ts";
import type {
  CreateSheetInput,
  GenericAttributesModule,
  SheetCoreData,
  SheetEnvelope,
} from "./types.ts";

export const VAN_HELSING_PRESET_KEY = "van-helsing-cain-v1";
export const VAN_HELSING_PORTRAIT_URL = "/portraits/van-helsing.webp";

export interface CharacterCardPresetOption {
  id: string;
  label: string;
  buildInput: () => CreateSheetInput;
}

function buildVanHelsingModules(): {
  generic_attributes: GenericAttributesModule;
} {
  return {
    generic_attributes: {
      items: {
        stress: {
          id: "stress",
          name: "压力",
          value: 0,
          max: 6,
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

function buildVanHelsingCoreData(variant: CainCardVariant): SheetCoreData {
  const base: SheetCoreData = {
    subtitle: "驱魔人 · 城堡部认证",
    intro:
      "【往日不再】驱魔人档案｜性别：男 · 身高：187cm · 体重：79kg · 发色：black · 眼睛：blue · 目光炯炯。",
    xid: "X-6767",
    builtinPortraitUrl: VAN_HELSING_PORTRAIT_URL,
  };
  return mergeCainIdCardIntoCoreData(base, "pc", {
    enabled: true,
    variant,
    category: "I",
    blasphemy: "tension",
    agenda: "独行者 LONER",
    latinName: "VAN HELSING",
  });
}

export function buildVanHelsingCreateInput(
  variant: CainCardVariant,
): CreateSheetInput {
  return {
    kind: "pc",
    name: "范海辛",
    visibility: "revealed",
    coreData: buildVanHelsingCoreData(variant),
    modules: buildVanHelsingModules(),
  };
}

export function buildVanHelsingDemoSheets(
  campaignId: string,
  now = new Date().toISOString(),
): SheetEnvelope[] {
  const variants: readonly CainCardVariant[] = ["classic", "obsidian"];
  return variants.map((variant) => ({
    id: `demo-pc-van-helsing-${variant}-${campaignId}`,
    campaignId,
    kind: "pc",
    ownerUserId: null,
    visibility: "revealed",
    schemaVersion: 1,
    name: "范海辛",
    portraitPath: null,
    portraitUrl: null,
    coreData: buildVanHelsingCoreData(variant),
    modules: buildVanHelsingModules(),
    version: 1,
    createdAt: now,
    updatedAt: now,
  }));
}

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
];
