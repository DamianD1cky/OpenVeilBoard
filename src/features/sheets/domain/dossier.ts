import {
  DEFAULT_CAIN_ID_CARD,
  extractSavedCainIdCard,
  mergeCainIdCardIntoCoreData,
  mergeCainIdCardIntoCoreRecord,
  resolveCainIdCard,
} from "./cainIdCard.ts";
import {
  getPcCardStyleLabel,
  type PcCardStyleKey,
} from "./cardStyle.ts";
import {
  DEFAULT_COC_ID_CARD,
  extractSavedCocIdCard,
  mergeCocIdCardIntoCoreData,
  mergeCocIdCardIntoCoreRecord,
  resolveCocIdCard,
} from "./cocIdCard.ts";
import {
  DEFAULT_CITY_OF_MIST_DOSSIER,
  mergeCityOfMistDossierIntoCoreData,
  resolveCityOfMistDossier,
} from "./cityOfMistDossier.ts";
import {
  DEFAULT_DND_ID_CARD,
  extractSavedDndIdCard,
  mergeDndIdCardIntoCoreData,
  mergeDndIdCardIntoCoreRecord,
  resolveDndIdCard,
} from "./dndIdCard.ts";
import { visibleIdCards } from "./idCard.ts";
import type {
  DossierSystemId,
  SheetCoreData,
  SheetEnvelope,
  SheetKind,
  SheetRole,
} from "./types.ts";

export interface DossierSystemMeta {
  id: DossierSystemId;
  label: string;
  shortLabel: string;
  stampCode: string;
  tagline: string;
  allowedCardStyles: readonly PcCardStyleKey[];
}

export const DOSSIER_SYSTEMS: Record<DossierSystemId, DossierSystemMeta> = {
  generic: {
    id: "generic",
    label: "通用卷宗",
    shortLabel: "通用",
    stampCode: "GEN // DOSSIER",
    tagline: "自由属性条、通用骰子公式与公开/机密履历",
    allowedCardStyles: ["generic"],
  },
  cain: {
    id: "cain",
    label: "CAIN 驱魔人",
    shortLabel: "CAIN",
    stampCode: "CASTLE // CAIN",
    tagline: "CAT I–VII 能级、主显亵渎、议程与白/黑双卡签发",
    allowedCardStyles: ["cain-classic", "cain-obsidian"],
  },
  coc: {
    id: "coc",
    label: "CoC 7e 调查员",
    shortLabel: "CoC 7e",
    stampCode: "ARKHAM // 7E",
    tagline: "八维属性与半值/五分之一、技能成长、武器、信用资产与背景六要素",
    allowedCardStyles: ["coc-1920s", "coc-modern"],
  },
  dnd: {
    id: "dnd",
    label: "D&D 2024 冒险者",
    shortLabel: "D&D 2024",
    stampCode: "GUILD // 2024",
    tagline: "六维属性、职业/种族/武器精通与经典/黑金卡签发",
    allowedCardStyles: ["dnd-parchment", "dnd-obsidian"],
  },
  city_of_mist: {
    id: "city_of_mist",
    label: "迷雾之城 断层者",
    shortLabel: "迷雾之城",
    stampCode: "MIST // TARGET",
    tagline: "神法×理法四主题、标签与频谱状态、2d6+效力核心动作与红蓝线案件墙",
    allowedCardStyles: ["generic"],
  },
};

export const DOSSIER_SYSTEM_LIST: readonly DossierSystemMeta[] = [
  DOSSIER_SYSTEMS.generic,
  DOSSIER_SYSTEMS.cain,
  DOSSIER_SYSTEMS.coc,
  DOSSIER_SYSTEMS.dnd,
  DOSSIER_SYSTEMS.city_of_mist,
];

export interface IssuedIdCardRecord {
  cardId: string;
  style: PcCardStyleKey;
  issuedAt: string;
  label?: string;
}

export interface IssuedIdCardInstance {
  instanceKey: string;
  sheetId: string;
  cardId: string;
  style: PcCardStyleKey;
  system: DossierSystemId;
  issuedAt: string;
  card: IssuedIdCardRecord;
  dossier: SheetEnvelope;
  projectedSheet: SheetEnvelope;
}

const VALID_CARD_STYLES: ReadonlySet<string> = new Set<PcCardStyleKey>([
  "generic",
  "cain-classic",
  "cain-obsidian",
  "coc-1920s",
  "coc-modern",
  "dnd-parchment",
  "dnd-obsidian",
]);

export function isDossierSystemId(value: unknown): value is DossierSystemId {
  return (
    value === "generic" ||
    value === "cain" ||
    value === "coc" ||
    value === "dnd" ||
    value === "city_of_mist"
  );
}

export function isPcCardStyleKey(value: unknown): value is PcCardStyleKey {
  return typeof value === "string" && VALID_CARD_STYLES.has(value);
}

export function getDossierSystemMeta(system: DossierSystemId): DossierSystemMeta {
  return DOSSIER_SYSTEMS[system];
}

export function getDossierSystemForCardStyle(
  style: PcCardStyleKey,
): DossierSystemId {
  if (style === "cain-classic" || style === "cain-obsidian") return "cain";
  if (style === "coc-1920s" || style === "coc-modern") return "coc";
  if (style === "dnd-parchment" || style === "dnd-obsidian") return "dnd";
  return "generic";
}

export function getAllowedCardStylesForDossier(
  system: DossierSystemId,
  kind: SheetKind,
): readonly PcCardStyleKey[] {
  if (kind !== "pc") return ["generic"];
  return DOSSIER_SYSTEMS[system].allowedCardStyles;
}

export function isCardStyleAllowedForDossier(
  system: DossierSystemId,
  kind: SheetKind,
  style: PcCardStyleKey,
): boolean {
  return getAllowedCardStylesForDossier(system, kind).includes(style);
}

export function makeIssuedCardInstanceKey(
  sheetId: string,
  cardId: string,
): string {
  return `${sheetId}::${cardId}`;
}

export function parseIssuedCardInstanceKey(key: string): {
  sheetId: string;
  cardId: string | null;
} {
  const separator = key.indexOf("::");
  if (separator < 0) {
    return { sheetId: key, cardId: null };
  }
  return {
    sheetId: key.slice(0, separator),
    cardId: key.slice(separator + 2) || null,
  };
}

function readActiveCoreRecord(sheet: SheetEnvelope): Record<string, unknown> {
  if (sheet.visibility === "gm_only") {
    return sheet.secretOverlay?.secretCore ?? {};
  }
  return sheet.coreData;
}

export function resolveDossierSystem(sheet: SheetEnvelope): DossierSystemId {
  if (sheet.kind !== "pc") return "generic";
  const activeCore = readActiveCoreRecord(sheet);
  if (isDossierSystemId(activeCore.dossierSystem)) {
    return activeCore.dossierSystem;
  }
  if (resolveCityOfMistDossier(sheet)) return "city_of_mist";
  if (resolveCainIdCard(sheet)) return "cain";
  if (resolveCocIdCard(sheet)) return "coc";
  if (resolveDndIdCard(sheet)) return "dnd";
  return "generic";
}

function resolveLegacyPrimaryCardStyle(sheet: SheetEnvelope): PcCardStyleKey {
  if (sheet.kind !== "pc") return "generic";
  const cain = resolveCainIdCard(sheet);
  if (cain) {
    return cain.variant === "obsidian" ? "cain-obsidian" : "cain-classic";
  }
  const coc = resolveCocIdCard(sheet);
  if (coc) {
    return coc.era === "modern" ? "coc-modern" : "coc-1920s";
  }
  const dnd = resolveDndIdCard(sheet);
  if (dnd) {
    return dnd.variant === "obsidian" ? "dnd-obsidian" : "dnd-parchment";
  }
  return "generic";
}

export function resolveIssuedCards(sheet: SheetEnvelope): IssuedIdCardRecord[] {
  const system = resolveDossierSystem(sheet);
  const allowed = getAllowedCardStylesForDossier(system, sheet.kind);
  const activeCore = readActiveCoreRecord(sheet);
  const rawIssued = activeCore.issuedCards;

  if (Array.isArray(rawIssued)) {
    const seenIds = new Set<string>();
    const seenStyles = new Set<PcCardStyleKey>();
    const result: IssuedIdCardRecord[] = [];
    for (const entry of rawIssued) {
      if (!entry || typeof entry !== "object") continue;
      const record = entry as Record<string, unknown>;
      if (!isPcCardStyleKey(record.style)) continue;
      if (!allowed.includes(record.style)) continue;
      if (seenStyles.has(record.style)) continue;
      const rawCardId =
        typeof record.cardId === "string" && record.cardId.trim()
          ? record.cardId.trim()
          : record.style;
      if (seenIds.has(rawCardId)) continue;
      seenIds.add(rawCardId);
      seenStyles.add(record.style);
      result.push({
        cardId: rawCardId,
        style: record.style,
        issuedAt:
          typeof record.issuedAt === "string" && record.issuedAt.trim()
            ? record.issuedAt
            : sheet.createdAt,
        ...(typeof record.label === "string" && record.label.trim()
          ? { label: record.label.trim() }
          : {}),
      });
    }
    return result;
  }

  const legacyStyle = resolveLegacyPrimaryCardStyle(sheet);
  const safeStyle = allowed.includes(legacyStyle) ? legacyStyle : allowed[0]!;
  return [
    {
      cardId: "legacy-primary",
      style: safeStyle,
      issuedAt: sheet.createdAt,
    },
  ];
}

function serializeIssuedCards(
  cards: readonly IssuedIdCardRecord[],
): Array<Record<string, unknown>> {
  return cards.map((card) => ({
    cardId: card.cardId,
    style: card.style,
    issuedAt: card.issuedAt,
    ...(card.label ? { label: card.label } : {}),
  }));
}

function applyCardStyleToCoreRecord(
  record: Record<string, unknown>,
  sheet: SheetEnvelope,
  style: PcCardStyleKey,
): Record<string, unknown> {
  if (sheet.kind !== "pc") return record;
  const savedCain = extractSavedCainIdCard(sheet);
  const savedCoc = extractSavedCocIdCard(sheet);
  const savedDnd = extractSavedDndIdCard(sheet);

  const nextCain = {
    ...savedCain,
    enabled: style === "cain-classic" || style === "cain-obsidian",
    variant:
      style === "cain-obsidian"
        ? ("obsidian" as const)
        : style === "cain-classic"
          ? ("classic" as const)
          : savedCain.variant,
  };
  const nextCoc = {
    ...savedCoc,
    enabled: style === "coc-1920s" || style === "coc-modern",
    era:
      style === "coc-modern"
        ? ("modern" as const)
        : style === "coc-1920s"
          ? ("1920s" as const)
          : savedCoc.era,
  };
  const nextDnd = {
    ...savedDnd,
    enabled: style === "dnd-parchment" || style === "dnd-obsidian",
    variant:
      style === "dnd-obsidian"
        ? ("obsidian" as const)
        : style === "dnd-parchment"
          ? ("parchment" as const)
          : savedDnd.variant,
  };

  const withCain = mergeCainIdCardIntoCoreRecord(record, sheet.kind, nextCain);
  const withCoc = mergeCocIdCardIntoCoreRecord(withCain, sheet.kind, nextCoc);
  return mergeDndIdCardIntoCoreRecord(withCoc, sheet.kind, nextDnd);
}

export function projectIssuedCardSheet(
  sheet: SheetEnvelope,
  cardOrStyle: IssuedIdCardRecord | PcCardStyleKey,
): SheetEnvelope {
  const style =
    typeof cardOrStyle === "string" ? cardOrStyle : cardOrStyle.style;
  if (sheet.kind !== "pc") return sheet;

  if (sheet.visibility === "gm_only") {
    const prevSecretCore = sheet.secretOverlay?.secretCore ?? {};
    const nextSecretCore = applyCardStyleToCoreRecord(
      { ...prevSecretCore },
      sheet,
      style,
    );
    return {
      ...sheet,
      secretOverlay: {
        secretPortraitPath: sheet.secretOverlay?.secretPortraitPath ?? null,
        secretPortraitUrl: sheet.secretOverlay?.secretPortraitUrl ?? null,
        secretCore: nextSecretCore,
        secretModules: sheet.secretOverlay?.secretModules ?? {},
        updatedAt: sheet.secretOverlay?.updatedAt ?? sheet.updatedAt,
      },
    };
  }

  const nextCoreRecord = applyCardStyleToCoreRecord(
    { ...sheet.coreData },
    sheet,
    style,
  );
  return {
    ...sheet,
    coreData: {
      ...sheet.coreData,
      ...nextCoreRecord,
      intro:
        typeof nextCoreRecord.intro === "string"
          ? nextCoreRecord.intro
          : sheet.coreData.intro,
    },
  };
}

export function flattenIssuedCards(
  sheets: readonly SheetEnvelope[],
  role: SheetRole,
): IssuedIdCardInstance[] {
  const visible = visibleIdCards(sheets, role);
  const instances: IssuedIdCardInstance[] = [];
  for (const dossier of visible) {
    const system = resolveDossierSystem(dossier);
    const issued = resolveIssuedCards(dossier);
    for (const card of issued) {
      instances.push({
        instanceKey: makeIssuedCardInstanceKey(dossier.id, card.cardId),
        sheetId: dossier.id,
        cardId: card.cardId,
        style: card.style,
        system,
        issuedAt: card.issuedAt,
        card,
        dossier,
        projectedSheet: projectIssuedCardSheet(dossier, card),
      });
    }
  }
  return instances;
}

export function buildCoreDataForDossier(
  kind: Exclude<SheetKind, "crew">,
  system: DossierSystemId,
  options: {
    initialCardStyles?: readonly PcCardStyleKey[];
    now?: string;
  } = {},
): SheetCoreData {
  const now = options.now ?? new Date().toISOString();
  const effectiveSystem: DossierSystemId = kind === "pc" ? system : "generic";
  const allowed = getAllowedCardStylesForDossier(effectiveSystem, kind);
  const requestedStyles = options.initialCardStyles ?? [];
  const validStyles: PcCardStyleKey[] = [];
  for (const style of requestedStyles) {
    if (allowed.includes(style) && !validStyles.includes(style)) {
      validStyles.push(style);
    }
  }

  const issuedCards: IssuedIdCardRecord[] = validStyles.map((style) => ({
    cardId: style,
    style,
    issuedAt: now,
  }));

  const base: SheetCoreData = {
    intro: "",
    dossierSystem: effectiveSystem,
    issuedCards: serializeIssuedCards(issuedCards),
  };

  if (kind !== "pc" || effectiveSystem === "generic") {
    return base;
  }

  if (effectiveSystem === "cain") {
    const firstStyle = validStyles[0] ?? "cain-classic";
    return mergeCainIdCardIntoCoreData(base, "pc", {
      ...DEFAULT_CAIN_ID_CARD,
      enabled: true,
      variant: firstStyle === "cain-obsidian" ? "obsidian" : "classic",
    });
  }

  if (effectiveSystem === "coc") {
    const firstStyle = validStyles[0] ?? "coc-1920s";
    return mergeCocIdCardIntoCoreData(base, "pc", {
      ...DEFAULT_COC_ID_CARD,
      enabled: true,
      era: firstStyle === "coc-modern" ? "modern" : "1920s",
      stats: { ...DEFAULT_COC_ID_CARD.stats },
      stamps: { ...DEFAULT_COC_ID_CARD.stamps },
    });
  }

  if (effectiveSystem === "city_of_mist") {
    return mergeCityOfMistDossierIntoCoreData(
      base,
      "pc",
      DEFAULT_CITY_OF_MIST_DOSSIER,
    );
  }

  const firstStyle = validStyles[0] ?? "dnd-parchment";
  return mergeDndIdCardIntoCoreData(base, "pc", {
    ...DEFAULT_DND_ID_CARD,
    enabled: true,
    variant: firstStyle === "dnd-obsidian" ? "obsidian" : "parchment",
    stats: { ...DEFAULT_DND_ID_CARD.stats },
    masteries: [...DEFAULT_DND_ID_CARD.masteries],
  });
}

export function issueCardIntoCoreData(
  sheet: SheetEnvelope,
  style: PcCardStyleKey,
  now = new Date().toISOString(),
): {
  coreData: SheetCoreData;
  card: IssuedIdCardRecord;
  alreadyIssued: boolean;
} {
  const system = resolveDossierSystem(sheet);
  if (!isCardStyleAllowedForDossier(system, sheet.kind, style)) {
    throw new Error(
      `档案所属「${getDossierSystemMeta(system).label}」不可签发「${getPcCardStyleLabel(style)}」。`,
    );
  }

  const existing = resolveIssuedCards(sheet);
  const found = existing.find((item) => item.style === style);
  const sourceCore = {
    ...(sheet.visibility === "gm_only"
      ? (sheet.secretOverlay?.secretCore ?? {})
      : sheet.coreData),
  } as SheetCoreData;

  if (found) {
    return {
      coreData: {
        ...sourceCore,
        intro: typeof sourceCore.intro === "string" ? sourceCore.intro : "",
        dossierSystem: system,
        issuedCards: serializeIssuedCards(existing),
      },
      card: found,
      alreadyIssued: true,
    };
  }

  const nextCard: IssuedIdCardRecord = {
    cardId: style,
    style,
    issuedAt: now,
  };
  const nextCards = [...existing, nextCard];
  let nextCore: SheetCoreData = {
    ...sourceCore,
    intro: typeof sourceCore.intro === "string" ? sourceCore.intro : "",
    dossierSystem: system,
    issuedCards: serializeIssuedCards(nextCards),
  };

  if (sheet.kind === "pc" && system === "cain") {
    const saved = extractSavedCainIdCard(sheet);
    nextCore = mergeCainIdCardIntoCoreData(nextCore, "pc", {
      ...saved,
      enabled: true,
    });
  } else if (sheet.kind === "pc" && system === "coc") {
    const saved = extractSavedCocIdCard(sheet);
    nextCore = mergeCocIdCardIntoCoreData(nextCore, "pc", {
      ...saved,
      enabled: true,
    });
  } else if (sheet.kind === "pc" && system === "dnd") {
    const saved = extractSavedDndIdCard(sheet);
    nextCore = mergeDndIdCardIntoCoreData(nextCore, "pc", {
      ...saved,
      enabled: true,
    });
  }

  return {
    coreData: nextCore,
    card: nextCard,
    alreadyIssued: false,
  };
}

export function revokeCardFromCoreData(
  sheet: SheetEnvelope,
  cardId: string,
): SheetCoreData {
  const system = resolveDossierSystem(sheet);
  const existing = resolveIssuedCards(sheet);
  const nextCards = existing.filter((item) => item.cardId !== cardId);
  const sourceCore = {
    ...(sheet.visibility === "gm_only"
      ? (sheet.secretOverlay?.secretCore ?? {})
      : sheet.coreData),
  } as SheetCoreData;
  return {
    ...sourceCore,
    intro: typeof sourceCore.intro === "string" ? sourceCore.intro : "",
    dossierSystem: system,
    issuedCards: serializeIssuedCards(nextCards),
  };
}
