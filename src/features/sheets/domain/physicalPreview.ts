import type { SheetCoreData, SheetEnvelope } from "./types.ts";
import {
  areCainIdCardDraftsEqual,
  extractSavedCainIdCard,
  mergeCainIdCardIntoCoreData,
  mergeCainIdCardIntoCoreRecord,
  type CainIdCardDraft,
} from "./cainIdCard.ts";
import {
  areCocIdCardDraftsEqual,
  extractSavedCocIdCard,
  mergeCocIdCardIntoCoreData,
  mergeCocIdCardIntoCoreRecord,
  type CocIdCardDraft,
} from "./cocIdCard.ts";
import {
  areDndIdCardDraftsEqual,
  extractSavedDndIdCard,
  mergeDndIdCardIntoCoreData,
  mergeDndIdCardIntoCoreRecord,
  type DndIdCardDraft,
} from "./dndIdCard.ts";

export interface CoreDraftFields {
  name: string;
  subtitle: string;
  threatTag: string;
  intro: string;
  cainIdCard?: CainIdCardDraft;
  cocIdCard?: CocIdCardDraft;
  dndIdCard?: DndIdCardDraft;
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function extractSavedCoreFields(sheet: SheetEnvelope): CoreDraftFields {
  const cainIdCard =
    sheet.kind === "pc" ? extractSavedCainIdCard(sheet) : undefined;
  const cocIdCard =
    sheet.kind === "pc" ? extractSavedCocIdCard(sheet) : undefined;
  const dndIdCard =
    sheet.kind === "pc" ? extractSavedDndIdCard(sheet) : undefined;
  if (sheet.visibility === "gm_only") {
    const secretCore = sheet.secretOverlay?.secretCore ?? {};
    return {
      name: readString(secretCore.name) || sheet.name,
      subtitle: readString(secretCore.subtitle),
      threatTag: readString(secretCore.threatTag),
      intro: readString(secretCore.intro),
      ...(cainIdCard ? { cainIdCard } : {}),
      ...(cocIdCard ? { cocIdCard } : {}),
      ...(dndIdCard ? { dndIdCard } : {}),
    };
  }
  return {
    name: sheet.name,
    subtitle: readString(sheet.coreData.subtitle),
    threatTag: readString(sheet.coreData.threatTag),
    intro: readString(sheet.coreData.intro),
    ...(cainIdCard ? { cainIdCard } : {}),
    ...(cocIdCard ? { cocIdCard } : {}),
    ...(dndIdCard ? { dndIdCard } : {}),
  };
}

export function hasCoreDraftChanges(
  sheet: SheetEnvelope,
  draft: CoreDraftFields,
): boolean {
  const saved = extractSavedCoreFields(sheet);
  if (draft.name.trim() !== saved.name.trim()) return true;
  if (draft.subtitle.trim() !== saved.subtitle.trim()) return true;
  if (draft.intro !== saved.intro) return true;
  if (
    (sheet.kind === "danger" ||
      saved.threatTag.trim() ||
      draft.threatTag.trim()) &&
    draft.threatTag.trim() !== saved.threatTag.trim()
  ) {
    return true;
  }
  if (sheet.kind === "pc" && draft.cainIdCard) {
    const savedCain = saved.cainIdCard ?? extractSavedCainIdCard(sheet);
    if (!areCainIdCardDraftsEqual(draft.cainIdCard, savedCain)) {
      return true;
    }
  }
  if (sheet.kind === "pc" && draft.cocIdCard) {
    const savedCoc = saved.cocIdCard ?? extractSavedCocIdCard(sheet);
    if (!areCocIdCardDraftsEqual(draft.cocIdCard, savedCoc)) {
      return true;
    }
  }
  if (sheet.kind === "pc" && draft.dndIdCard) {
    const savedDnd = saved.dndIdCard ?? extractSavedDndIdCard(sheet);
    if (!areDndIdCardDraftsEqual(draft.dndIdCard, savedDnd)) {
      return true;
    }
  }
  return false;
}

export function buildPhysicalPreviewSheet(
  sheet: SheetEnvelope,
  draft: CoreDraftFields,
): SheetEnvelope {
  const trimmedName = draft.name.trim();
  const trimmedSubtitle = draft.subtitle.trim();
  const trimmedThreatTag = draft.threatTag.trim();

  if (sheet.visibility === "gm_only") {
    const prevSecretCore = sheet.secretOverlay?.secretCore ?? {};
    const fallbackName = readString(prevSecretCore.name).trim() || sheet.name;
    const withCain = mergeCainIdCardIntoCoreRecord(
      {
        ...prevSecretCore,
        name: trimmedName || fallbackName,
        subtitle: trimmedSubtitle,
        intro: draft.intro,
      },
      sheet.kind,
      draft.cainIdCard,
    );
    const withCoc = mergeCocIdCardIntoCoreRecord(
      withCain,
      sheet.kind,
      draft.cocIdCard,
    );
    const nextSecretCore = mergeDndIdCardIntoCoreRecord(
      withCoc,
      sheet.kind,
      draft.dndIdCard,
    );
    if (
      sheet.kind === "danger" ||
      trimmedThreatTag ||
      readString(prevSecretCore.threatTag)
    ) {
      nextSecretCore.threatTag = trimmedThreatTag;
    }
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

  const coreWithCain: SheetCoreData = mergeCainIdCardIntoCoreData(
    {
      ...sheet.coreData,
      subtitle: trimmedSubtitle,
      intro: draft.intro,
    },
    sheet.kind,
    draft.cainIdCard,
  );
  const coreWithCoc: SheetCoreData = mergeCocIdCardIntoCoreData(
    coreWithCain,
    sheet.kind,
    draft.cocIdCard,
  );
  const nextCoreData: SheetCoreData = mergeDndIdCardIntoCoreData(
    coreWithCoc,
    sheet.kind,
    draft.dndIdCard,
  );
  if (
    sheet.kind === "danger" ||
    trimmedThreatTag ||
    readString(sheet.coreData.threatTag)
  ) {
    nextCoreData.threatTag = trimmedThreatTag;
  }

  return {
    ...sheet,
    name: trimmedName || sheet.name,
    coreData: nextCoreData,
  };
}
