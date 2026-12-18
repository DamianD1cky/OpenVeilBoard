import type { DndClassId } from "../domain/dndIdCard";
import cocArkhamEtching from "../assets/coc-7e/arkham-etching.webp";
import cocElderSign from "../assets/coc-7e/elder-sign.webp";
import cocLogoGold from "../assets/coc-7e/logo-gold.webp";
import dndArtBarbarian from "../assets/dnd-2024/art/barbarian.webp";
import dndArtBard from "../assets/dnd-2024/art/bard.webp";
import dndArtCleric from "../assets/dnd-2024/art/cleric.webp";
import dndArtDruid from "../assets/dnd-2024/art/druid.webp";
import dndArtFighter from "../assets/dnd-2024/art/fighter.webp";
import dndArtMonk from "../assets/dnd-2024/art/monk.webp";
import dndArtPaladin from "../assets/dnd-2024/art/paladin.webp";
import dndArtRanger from "../assets/dnd-2024/art/ranger.webp";
import dndArtRogue from "../assets/dnd-2024/art/rogue.webp";
import dndArtSorcerer from "../assets/dnd-2024/art/sorcerer.webp";
import dndArtWarlock from "../assets/dnd-2024/art/warlock.webp";
import dndArtWizard from "../assets/dnd-2024/art/wizard.webp";
import dndUvBarbarian from "../assets/dnd-2024/uv/barbarian.webp";
import dndUvBard from "../assets/dnd-2024/uv/bard.webp";
import dndUvCleric from "../assets/dnd-2024/uv/cleric.webp";
import dndUvDruid from "../assets/dnd-2024/uv/druid.webp";
import dndUvFighter from "../assets/dnd-2024/uv/fighter.webp";
import dndUvMonk from "../assets/dnd-2024/uv/monk.webp";
import dndUvPaladin from "../assets/dnd-2024/uv/paladin.webp";
import dndUvRanger from "../assets/dnd-2024/uv/ranger.webp";
import dndUvRogue from "../assets/dnd-2024/uv/rogue.webp";
import dndUvSorcerer from "../assets/dnd-2024/uv/sorcerer.webp";
import dndUvWarlock from "../assets/dnd-2024/uv/warlock.webp";
import dndUvWizard from "../assets/dnd-2024/uv/wizard.webp";
import dndIconBarbarian from "../assets/dnd-2024/icons/barbarian.webp";
import dndIconBard from "../assets/dnd-2024/icons/bard.webp";
import dndIconCleric from "../assets/dnd-2024/icons/cleric.webp";
import dndIconDruid from "../assets/dnd-2024/icons/druid.webp";
import dndIconFighter from "../assets/dnd-2024/icons/fighter.webp";
import dndIconMonk from "../assets/dnd-2024/icons/monk.webp";
import dndIconPaladin from "../assets/dnd-2024/icons/paladin.webp";
import dndIconRanger from "../assets/dnd-2024/icons/ranger.webp";
import dndIconRogue from "../assets/dnd-2024/icons/rogue.webp";
import dndIconSorcerer from "../assets/dnd-2024/icons/sorcerer.webp";
import dndIconWarlock from "../assets/dnd-2024/icons/warlock.webp";
import dndIconWizard from "../assets/dnd-2024/icons/wizard.webp";
import dndMaskBarbarian from "../assets/dnd-2024/icon-masks/barbarian.webp";
import dndMaskBard from "../assets/dnd-2024/icon-masks/bard.webp";
import dndMaskCleric from "../assets/dnd-2024/icon-masks/cleric.webp";
import dndMaskDruid from "../assets/dnd-2024/icon-masks/druid.webp";
import dndMaskFighter from "../assets/dnd-2024/icon-masks/fighter.webp";
import dndMaskMonk from "../assets/dnd-2024/icon-masks/monk.webp";
import dndMaskPaladin from "../assets/dnd-2024/icon-masks/paladin.webp";
import dndMaskRanger from "../assets/dnd-2024/icon-masks/ranger.webp";
import dndMaskRogue from "../assets/dnd-2024/icon-masks/rogue.webp";
import dndMaskSorcerer from "../assets/dnd-2024/icon-masks/sorcerer.webp";
import dndMaskWarlock from "../assets/dnd-2024/icon-masks/warlock.webp";
import dndMaskWizard from "../assets/dnd-2024/icon-masks/wizard.webp";

export const COC_7E_ASSETS = {
  arkhamEtching: cocArkhamEtching,
  elderSign: cocElderSign,
  logoGold: cocLogoGold,
} as const;

export interface DndClassAssetSet {
  art: string;
  uvMask: string;
  icon: string;
  iconMask: string;
}

export const DND_2024_ASSETS: Readonly<Record<DndClassId, DndClassAssetSet>> = {
  barbarian: {
    art: dndArtBarbarian,
    uvMask: dndUvBarbarian,
    icon: dndIconBarbarian,
    iconMask: dndMaskBarbarian,
  },
  bard: {
    art: dndArtBard,
    uvMask: dndUvBard,
    icon: dndIconBard,
    iconMask: dndMaskBard,
  },
  cleric: {
    art: dndArtCleric,
    uvMask: dndUvCleric,
    icon: dndIconCleric,
    iconMask: dndMaskCleric,
  },
  druid: {
    art: dndArtDruid,
    uvMask: dndUvDruid,
    icon: dndIconDruid,
    iconMask: dndMaskDruid,
  },
  fighter: {
    art: dndArtFighter,
    uvMask: dndUvFighter,
    icon: dndIconFighter,
    iconMask: dndMaskFighter,
  },
  monk: {
    art: dndArtMonk,
    uvMask: dndUvMonk,
    icon: dndIconMonk,
    iconMask: dndMaskMonk,
  },
  paladin: {
    art: dndArtPaladin,
    uvMask: dndUvPaladin,
    icon: dndIconPaladin,
    iconMask: dndMaskPaladin,
  },
  ranger: {
    art: dndArtRanger,
    uvMask: dndUvRanger,
    icon: dndIconRanger,
    iconMask: dndMaskRanger,
  },
  rogue: {
    art: dndArtRogue,
    uvMask: dndUvRogue,
    icon: dndIconRogue,
    iconMask: dndMaskRogue,
  },
  sorcerer: {
    art: dndArtSorcerer,
    uvMask: dndUvSorcerer,
    icon: dndIconSorcerer,
    iconMask: dndMaskSorcerer,
  },
  warlock: {
    art: dndArtWarlock,
    uvMask: dndUvWarlock,
    icon: dndIconWarlock,
    iconMask: dndMaskWarlock,
  },
  wizard: {
    art: dndArtWizard,
    uvMask: dndUvWizard,
    icon: dndIconWizard,
    iconMask: dndMaskWizard,
  },
} as const;
