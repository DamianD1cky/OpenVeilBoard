import {
  DEFAULT_CAIN_ID_CARD,
  mergeCainIdCardIntoCoreData,
} from "./cainIdCard.ts";
import {
  DEFAULT_COC_ID_CARD,
  mergeCocIdCardIntoCoreData,
} from "./cocIdCard.ts";
import {
  DEFAULT_DND_ID_CARD,
  mergeDndIdCardIntoCoreData,
} from "./dndIdCard.ts";
import type { SheetCoreData, SheetKind } from "./types.ts";

export type PcCardStyleKey =
  | "generic"
  | "cain-classic"
  | "cain-obsidian"
  | "coc-1920s"
  | "coc-modern"
  | "dnd-parchment"
  | "dnd-obsidian";

export const PC_CARD_STYLE_OPTIONS: ReadonlyArray<{
  value: PcCardStyleKey;
  label: string;
}> = [
  { value: "generic", label: "通用" },
  { value: "cain-classic", label: "CAIN 白卡" },
  { value: "cain-obsidian", label: "CAIN 黑卡" },
  { value: "coc-1920s", label: "CoC 1920s" },
  { value: "coc-modern", label: "CoC 现代" },
  { value: "dnd-parchment", label: "D&D 经典" },
  { value: "dnd-obsidian", label: "D&D 黑金" },
];

export function getPcCardStyleLabel(style: PcCardStyleKey): string {
  return (
    PC_CARD_STYLE_OPTIONS.find((item) => item.value === style)?.label ?? "通用"
  );
}

export function buildCoreDataForCardStyle(
  kind: Exclude<SheetKind, "crew">,
  style: PcCardStyleKey,
): Partial<SheetCoreData> {
  const base: SheetCoreData = { intro: "" };
  if (kind !== "pc" || style === "generic") {
    return base;
  }
  if (style === "cain-classic" || style === "cain-obsidian") {
    return mergeCainIdCardIntoCoreData(base, "pc", {
      ...DEFAULT_CAIN_ID_CARD,
      enabled: true,
      variant: style === "cain-obsidian" ? "obsidian" : "classic",
    });
  }
  if (style === "coc-1920s" || style === "coc-modern") {
    return mergeCocIdCardIntoCoreData(base, "pc", {
      ...DEFAULT_COC_ID_CARD,
      enabled: true,
      era: style === "coc-modern" ? "modern" : "1920s",
      stats: { ...DEFAULT_COC_ID_CARD.stats },
      stamps: { ...DEFAULT_COC_ID_CARD.stamps },
    });
  }
  return mergeDndIdCardIntoCoreData(base, "pc", {
    ...DEFAULT_DND_ID_CARD,
    enabled: true,
    variant: style === "dnd-obsidian" ? "obsidian" : "parchment",
    stats: { ...DEFAULT_DND_ID_CARD.stats },
    masteries: [...DEFAULT_DND_ID_CARD.masteries],
  });
}
