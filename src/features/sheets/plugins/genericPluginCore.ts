import { validateDiceNotation } from "../../dice/engine.ts";
import type {
  GenericAttributeItem,
  GenericAttributesModule,
  SheetDiagnosticsEvent,
  SheetEnvelope,
  SheetKind,
} from "../domain/types.ts";

export const GENERIC_MODULE_KEY = "generic_attributes";
export const CURRENT_GENERIC_SCHEMA_VERSION = 1;

export interface GenericNormalizedModules {
  generic_attributes: GenericAttributesModule;
  [extraKey: string]: unknown;
}

export interface GenericNormalizeResult {
  modules: GenericNormalizedModules;
  rawModules: Record<string, unknown>;
  coerced: boolean;
  quarantinedModules: string[];
  coercionReasons: string[];
}

export interface SheetRollSelection {
  itemId?: string;
  attributeId?: string;
  customLabel?: string;
}

export interface SheetRollPayload {
  notation: string;
  label: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function createDefaultGenericModules(
  kind: SheetKind,
): GenericNormalizedModules {
  if (kind === "crew") {
    return {
      generic_attributes: {
        items: {
          crew_clues: {
            id: "crew_clues",
            name: "团队线索",
            value: 0,
            sortOrder: 0,
            v: 1,
          },
          crew_supply: {
            id: "crew_supply",
            name: "共享资源",
            value: 1,
            sortOrder: 1,
            v: 1,
          },
        },
      },
    };
  }
  if (kind === "npc" || kind === "danger") {
    return {
      generic_attributes: {
        items: {
          threat: {
            id: "threat",
            name: "威胁等级",
            value: 2,
            sortOrder: 0,
            v: 1,
          },
          guard: {
            id: "guard",
            name: "防备",
            value: 1,
            sortOrder: 1,
            v: 1,
          },
        },
      },
    };
  }
  return {
    generic_attributes: {
      items: {
        physique: {
          id: "physique",
          name: "体格",
          value: 1,
          sortOrder: 0,
          v: 1,
        },
        insight: {
          id: "insight",
          name: "敏锐",
          value: 1,
          sortOrder: 1,
          v: 1,
        },
        resolve: {
          id: "resolve",
          name: "意志",
          value: 0,
          sortOrder: 2,
          v: 1,
        },
      },
    },
  };
}

export function normalizeGenericModules(
  raw: unknown,
  _kind: SheetKind,
  schemaVersion = 1,
  onCoercion?: (event: SheetDiagnosticsEvent) => void,
): GenericNormalizeResult {
  const reasons: string[] = [];
  const quarantined: string[] = [];
  const rawObj: Record<string, unknown> = isPlainObject(raw) ? { ...raw } : {};

  if (!isPlainObject(raw)) {
    reasons.push("modules_not_object");
    quarantined.push(GENERIC_MODULE_KEY);
  }

  if (
    typeof schemaVersion !== "number" ||
    !Number.isInteger(schemaVersion) ||
    schemaVersion > CURRENT_GENERIC_SCHEMA_VERSION
  ) {
    reasons.push(`unsupported_schema_version:${String(schemaVersion)}`);
    if (!quarantined.includes(GENERIC_MODULE_KEY)) {
      quarantined.push(GENERIC_MODULE_KEY);
    }
  }

  const normalizedItems: Record<string, GenericAttributeItem> = {};
  const rawGeneric = rawObj[GENERIC_MODULE_KEY];

  if (rawGeneric !== undefined) {
    if (!isPlainObject(rawGeneric)) {
      reasons.push("generic_attributes_not_object");
      if (!quarantined.includes(GENERIC_MODULE_KEY)) {
        quarantined.push(GENERIC_MODULE_KEY);
      }
    } else if (rawGeneric.items !== undefined) {
      if (!isPlainObject(rawGeneric.items)) {
        reasons.push("generic_attributes_items_not_object");
        if (!quarantined.includes(GENERIC_MODULE_KEY)) {
          quarantined.push(GENERIC_MODULE_KEY);
        }
      } else {
        let idx = 0;
        for (const [itemId, entry] of Object.entries(rawGeneric.items)) {
          if (!isPlainObject(entry)) {
            reasons.push(`invalid_item:${itemId}`);
            if (!quarantined.includes(GENERIC_MODULE_KEY)) {
              quarantined.push(GENERIC_MODULE_KEY);
            }
            continue;
          }
          const rawName =
            typeof entry.name === "string"
              ? entry.name
              : typeof entry.label === "string"
                ? entry.label
                : null;
          const rawValue = entry.value;
          if (
            !rawName ||
            !rawName.trim() ||
            typeof rawValue !== "number" ||
            !Number.isFinite(rawValue)
          ) {
            reasons.push(`malformed_item:${itemId}`);
            if (!quarantined.includes(GENERIC_MODULE_KEY)) {
              quarantined.push(GENERIC_MODULE_KEY);
            }
            continue;
          }
          const parsed: GenericAttributeItem = {
            id: typeof entry.id === "string" && entry.id.trim() ? entry.id : itemId,
            name: rawName.trim(),
            value: rawValue,
            sortOrder:
              typeof entry.sortOrder === "number" && Number.isFinite(entry.sortOrder)
                ? entry.sortOrder
                : idx,
            v:
              typeof entry.v === "number" && Number.isInteger(entry.v) && entry.v >= 1
                ? entry.v
                : 1,
          };
          if (typeof entry.max === "number" && Number.isFinite(entry.max)) {
            parsed.max = entry.max;
          }
          if (typeof entry.diceFormula === "string" && entry.diceFormula.trim()) {
            parsed.diceFormula = entry.diceFormula.trim();
          }
          normalizedItems[itemId] = parsed;
          idx++;
        }
      }
    }
  }

  const coerced = reasons.length > 0;
  if (coerced && onCoercion) {
    onCoercion({
      at: new Date().toISOString(),
      type: "sheet_schema_coercion",
      detail: {
        schemaVersion,
        quarantinedModules: [...quarantined],
        reasons: [...reasons],
      },
    });
  }

  const preservedExtras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawObj)) {
    if (key !== GENERIC_MODULE_KEY) {
      preservedExtras[key] = value;
    }
  }

  return {
    modules: {
      ...preservedExtras,
      generic_attributes: { items: normalizedItems },
    },
    rawModules: rawObj,
    coerced,
    quarantinedModules: quarantined,
    coercionReasons: reasons,
  };
}

export function composeGenericRoll(
  sheet: SheetEnvelope,
  selection: SheetRollSelection,
): SheetRollPayload {
  const itemId = selection.itemId ?? selection.attributeId;
  if (!itemId) {
    throw new Error("未指定要投掷的属性项。");
  }
  const normalized = normalizeGenericModules(
    sheet.modules,
    sheet.kind,
    sheet.schemaVersion,
  );
  const item = normalized.modules.generic_attributes.items[itemId];
  if (!item) {
    throw new Error("找不到对应的属性项。");
  }
  let notation: string;
  if (item.diceFormula && item.diceFormula.trim()) {
    notation = validateDiceNotation(item.diceFormula);
  } else {
    const signed = item.value >= 0 ? `+${item.value}` : `${item.value}`;
    notation = validateDiceNotation(`2d6${signed}`);
  }
  const rawLabel = selection.customLabel?.trim() || `${sheet.name} · ${item.name}`;
  const label = rawLabel.length > 80 ? rawLabel.slice(0, 80) : rawLabel;
  return { notation, label };
}

export function validateAttributeFormula(formula: string): string {
  const trimmed = formula.trim();
  if (!trimmed) return "";
  return validateDiceNotation(trimmed);
}

export const genericPluginCore = {
  id: "generic" as const,
  label: "通用角色卡",
  createDefaultModules: createDefaultGenericModules,
  normalizeModules: normalizeGenericModules,
  composeRoll: composeGenericRoll,
};
