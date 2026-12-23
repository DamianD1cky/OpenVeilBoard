export type SheetKind = "pc" | "crew" | "npc" | "danger";
export type SheetVisibility = "gm_only" | "revealed";
export type SheetRuleSystemId = "generic" | "city_of_mist";
export type DossierSystemId =
  | "generic"
  | "cain"
  | "coc"
  | "dnd"
  | "city_of_mist";
export type SheetRole = "gm" | "player" | "observer";
export type SheetRealtimeStatus =
  | "idle"
  | "connecting"
  | "subscribed"
  | "reconnecting"
  | "offline"
  | "error";

export interface SheetCoreData {
  intro: string;
  subtitle?: string;
  threatTag?: string;
  dossierSystem?: DossierSystemId;
  issuedCards?: Array<Record<string, unknown>>;
  cainIdCard?: Record<string, unknown>;
  cocIdCard?: Record<string, unknown>;
  dndIdCard?: Record<string, unknown>;
  cityOfMistDossier?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SheetSecretOverlay {
  secretPortraitPath?: string | null;
  secretPortraitUrl?: string | null;
  secretCore?: Record<string, unknown>;
  secretModules?: Record<string, unknown>;
  updatedAt?: string;
}

export interface SheetEnvelope {
  id: string;
  campaignId: string;
  kind: SheetKind;
  ownerUserId: string | null;
  visibility: SheetVisibility;
  schemaVersion: number;
  name: string;
  portraitPath: string | null;
  portraitUrl: string | null;
  coreData: SheetCoreData;
  modules: Record<string, unknown>;
  secretOverlay?: SheetSecretOverlay | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface GenericAttributeItem {
  id: string;
  name: string;
  value: number;
  max?: number;
  diceFormula?: string;
  sortOrder: number;
  v: number;
}

export interface GenericAttributesModule {
  items: Record<string, GenericAttributeItem>;
}

export type ModulePatchOp =
  | {
      op: "upsert_item";
      itemId: string;
      fields: Record<string, unknown>;
      expectedItemVersion: number | null;
    }
  | {
      op: "remove_item";
      itemId: string;
      expectedItemVersion: number;
    }
  | {
      op: "delta_value";
      itemId: string;
      delta: number;
    };

export interface UpsertCoreOk {
  ok: true;
  sheet: SheetEnvelope;
  supersededPortraitPath: string | null;
}

export interface UpsertCoreConflict {
  ok: false;
  status: 409;
  latestSheet: SheetEnvelope;
}

export type UpsertCoreResult = UpsertCoreOk | UpsertCoreConflict;

export interface PatchModuleOk {
  ok: true;
  sheet: SheetEnvelope;
}

export interface PatchModuleConflict {
  ok: false;
  status: 409;
  conflictItemId: string;
  latestItem: Record<string, unknown> | null;
  latestSheet: SheetEnvelope;
}

export type PatchModuleResult = PatchModuleOk | PatchModuleConflict;

export type SheetRpcResult =
  | UpsertCoreResult
  | PatchModuleResult
  | { ok: true; sheet: SheetEnvelope; clearedSheetId?: string | null; secretOverlay?: SheetSecretOverlay | null }
  | { ok: true; secretOverlay: SheetSecretOverlay; supersededSecretPortraitPath?: string | null }
  | { ok: true; deletedSheetId: string; deletedPortraitPaths: string[] }
  | { ok: true; ruleSystem: SheetRuleSystemId };

export interface SheetConflictSnapshot {
  sheetId: string;
  kind: "core" | "module";
  moduleKey?: string;
  conflictItemId?: string;
  draftCore?: {
    name: string;
    portraitPath: string | null;
    coreData: SheetCoreData;
  };
  draftOps?: ModulePatchOp[];
  latestSheet: SheetEnvelope;
  latestItem?: Record<string, unknown> | null;
  detectedAt: string;
}

export interface SheetDiagnosticsEvent {
  at: string;
  type: string;
  detail?: Record<string, unknown>;
}

export interface SheetLoadResult {
  ruleSystem: SheetRuleSystemId;
  sheets: SheetEnvelope[];
}

export interface CreateSheetInput {
  kind: Exclude<SheetKind, "crew">;
  visibility?: SheetVisibility;
  name: string;
  coreData?: Partial<SheetCoreData>;
  modules?: Record<string, unknown>;
  secretCore?: Record<string, unknown>;
  secretModules?: Record<string, unknown>;
}

export interface SheetSubscribeHandlers {
  onSheetUpsert: (sheet: SheetEnvelope) => void;
  onSheetDelete: (sheetId: string) => void;
  onSheetHidden: (sheetId: string) => void;
  onCatchUp: () => void;
  onStatusChange: (status: SheetRealtimeStatus) => void;
  hasLocalSheet: (sheetId: string) => boolean;
}

export interface SheetRepository {
  readonly isDemo?: boolean;
  load(): Promise<SheetLoadResult>;
  createSheet(input: CreateSheetInput): Promise<SheetEnvelope>;
  assignOwner(
    sheetId: string,
    ownerUserId: string | null,
  ): Promise<{ sheet: SheetEnvelope; clearedSheetId: string | null }>;
  saveCore(
    sheetId: string,
    input: {
      name: string;
      portraitPath: string | null;
      coreData: SheetCoreData;
      expectedVersion: number;
    },
  ): Promise<UpsertCoreResult>;
  patchModule(
    sheetId: string,
    moduleKey: string,
    ops: ModulePatchOp[],
  ): Promise<PatchModuleResult>;
  saveSecret(
    sheetId: string,
    input: {
      secretPortraitPath: string | null;
      secretCore: Record<string, unknown>;
      secretModules: Record<string, unknown>;
    },
  ): Promise<{ secretOverlay: SheetSecretOverlay }>;
  revealSheet(
    sheetId: string,
    visibility: SheetVisibility,
    promoteFields?: string[],
  ): Promise<{ sheet: SheetEnvelope; secretOverlay: SheetSecretOverlay | null }>;
  deleteSheet(sheetId: string): Promise<{ deletedSheetId: string }>;
  setRuleSystem(ruleSystem: SheetRuleSystemId): Promise<SheetRuleSystemId>;
  uploadPortrait(
    sheetId: string,
    file: File | Blob,
  ): Promise<{ path: string; url: string }>;
  removePortrait(path: string): Promise<void>;
  subscribe(handlers: SheetSubscribeHandlers): () => void;
  getDiagnostics(): Record<string, unknown>;
  setPreviewRole?(role: SheetRole): void;
  getPreviewRole?(): SheetRole;
}
