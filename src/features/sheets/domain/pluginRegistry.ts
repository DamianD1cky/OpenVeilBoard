import type {
  ModulePatchOp,
  SheetDiagnosticsEvent,
  SheetEnvelope,
  SheetKind,
  SheetRuleSystemId,
} from "./types.ts";
import {
  genericPluginCore,
  type GenericNormalizeResult,
  type SheetRollPayload,
  type SheetRollSelection,
} from "../plugins/genericPluginCore.ts";

export type NormalizedModuleResult = GenericNormalizeResult;
export type { SheetRollPayload, SheetRollSelection };

export interface SheetRulePluginCore {
  id: SheetRuleSystemId;
  label: string;
  createDefaultModules(kind: SheetKind): Record<string, unknown>;
  normalizeModules(
    raw: unknown,
    kind: SheetKind,
    schemaVersion?: number,
    onCoercion?: (event: SheetDiagnosticsEvent) => void,
  ): NormalizedModuleResult;
  composeRoll(
    sheet: SheetEnvelope,
    selection: SheetRollSelection,
  ): SheetRollPayload;
}

export interface SheetPluginViewProps {
  sheet: SheetEnvelope;
  normalized: NormalizedModuleResult;
  canEdit: boolean;
  isSecretMode?: boolean;
  onPatchModule: (moduleKey: string, ops: ModulePatchOp[]) => Promise<void> | void;
  onSaveSecretModules?: (secretModules: Record<string, unknown>) => Promise<void> | void;
  onRoll: (payload: SheetRollPayload) => void;
}

export interface SheetPluginViews {
  CompactView: (props: SheetPluginViewProps) => unknown;
  FullView: (props: SheetPluginViewProps) => unknown;
}

export interface SheetRulePlugin extends SheetRulePluginCore, SheetPluginViews {}

const coreRegistry = new Map<SheetRuleSystemId, SheetRulePluginCore>();
const viewRegistry = new Map<SheetRuleSystemId, SheetPluginViews>();

coreRegistry.set("generic", genericPluginCore);

export function registerSheetPluginCore(plugin: SheetRulePluginCore): void {
  coreRegistry.set(plugin.id, plugin);
}

export function registerSheetPluginView(
  id: SheetRuleSystemId,
  views: SheetPluginViews,
): void {
  viewRegistry.set(id, views);
}

export function getSheetPluginCore(
  ruleSystem: SheetRuleSystemId | string | undefined,
): SheetRulePluginCore {
  if (ruleSystem === "generic" || ruleSystem === "city_of_mist") {
    const matched = coreRegistry.get(ruleSystem);
    if (matched) return matched;
  }
  return coreRegistry.get("generic") ?? genericPluginCore;
}

export function getSheetPlugin(
  ruleSystem: SheetRuleSystemId | string | undefined,
): SheetRulePlugin | null {
  const core = getSheetPluginCore(ruleSystem);
  const views = viewRegistry.get(core.id) ?? viewRegistry.get("generic");
  if (!views) return null;
  return { ...core, ...views };
}

export function listSheetPluginCores(): SheetRulePluginCore[] {
  return [...coreRegistry.values()];
}
