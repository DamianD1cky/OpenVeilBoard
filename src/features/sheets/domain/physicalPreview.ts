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
  areCityOfMistDossiersEqual,
  extractSavedCityOfMistDossier,
  mergeCityOfMistDossierIntoCoreData,
  mergeCityOfMistDossierIntoCoreRecord,
  type CityOfMistDossierData,
} from "./cityOfMistDossier.ts";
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
  cardTitle?: string;
  cardIssuer?: string;
  cardBadgeCode?: string;
  cardBadgeCaption?: string;
  cainIdCard?: CainIdCardDraft;
  cocIdCard?: CocIdCardDraft;
  dndIdCard?: DndIdCardDraft;
  cityOfMistDossier?: CityOfMistDossierData;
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
  const cityOfMistDossier =
    sheet.kind === "pc" ? extractSavedCityOfMistDossier(sheet) : undefined;
  if (sheet.visibility === "gm_only") {
    const secretCore = sheet.secretOverlay?.secretCore ?? {};
    return {
      name: readString(secretCore.name) || sheet.name,
      subtitle: readString(secretCore.subtitle),
      threatTag: readString(secretCore.threatTag),
      intro: readString(secretCore.intro),
      cardTitle: readString(secretCore.cardTitle),
      cardIssuer: readString(secretCore.cardIssuer),
      cardBadgeCode: readString(secretCore.cardBadgeCode),
      cardBadgeCaption: readString(secretCore.cardBadgeCaption),
      ...(cainIdCard ? { cainIdCard } : {}),
      ...(cocIdCard ? { cocIdCard } : {}),
      ...(dndIdCard ? { dndIdCard } : {}),
      ...(cityOfMistDossier ? { cityOfMistDossier } : {}),
    };
  }
  return {
    name: sheet.name,
    subtitle: readString(sheet.coreData.subtitle),
    threatTag: readString(sheet.coreData.threatTag),
    intro: readString(sheet.coreData.intro),
    cardTitle: readString(sheet.coreData.cardTitle),
    cardIssuer: readString(sheet.coreData.cardIssuer),
    cardBadgeCode: readString(sheet.coreData.cardBadgeCode),
    cardBadgeCaption: readString(sheet.coreData.cardBadgeCaption),
    ...(cainIdCard ? { cainIdCard } : {}),
    ...(cocIdCard ? { cocIdCard } : {}),
    ...(dndIdCard ? { dndIdCard } : {}),
    ...(cityOfMistDossier ? { cityOfMistDossier } : {}),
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
  if (
    draft.cardTitle !== undefined &&
    draft.cardTitle.trim() !== (saved.cardTitle ?? "").trim()
  ) {
    return true;
  }
  if (
    draft.cardIssuer !== undefined &&
    draft.cardIssuer.trim() !== (saved.cardIssuer ?? "").trim()
  ) {
    return true;
  }
  if (
    draft.cardBadgeCode !== undefined &&
    draft.cardBadgeCode.trim() !== (saved.cardBadgeCode ?? "").trim()
  ) {
    return true;
  }
  if (
    draft.cardBadgeCaption !== undefined &&
    draft.cardBadgeCaption.trim() !== (saved.cardBadgeCaption ?? "").trim()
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
  if (sheet.kind === "pc" && draft.cityOfMistDossier) {
    const savedMist =
      saved.cityOfMistDossier ?? extractSavedCityOfMistDossier(sheet);
    if (!areCityOfMistDossiersEqual(draft.cityOfMistDossier, savedMist)) {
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
  const genericFacePatch: Record<string, string> = {};
  if (draft.cardTitle !== undefined) {
    genericFacePatch.cardTitle = draft.cardTitle.trim();
  }
  if (draft.cardIssuer !== undefined) {
    genericFacePatch.cardIssuer = draft.cardIssuer.trim();
  }
  if (draft.cardBadgeCode !== undefined) {
    genericFacePatch.cardBadgeCode = draft.cardBadgeCode.trim();
  }
  if (draft.cardBadgeCaption !== undefined) {
    genericFacePatch.cardBadgeCaption = draft.cardBadgeCaption.trim();
  }

  if (sheet.visibility === "gm_only") {
    const prevSecretCore = sheet.secretOverlay?.secretCore ?? {};
    const fallbackName = readString(prevSecretCore.name).trim() || sheet.name;
    const withCain = mergeCainIdCardIntoCoreRecord(
      {
        ...prevSecretCore,
        name: trimmedName || fallbackName,
        subtitle: trimmedSubtitle,
        intro: draft.intro,
        ...genericFacePatch,
      },
      sheet.kind,
      draft.cainIdCard,
    );
    const withCoc = mergeCocIdCardIntoCoreRecord(
      withCain,
      sheet.kind,
      draft.cocIdCard,
    );
    const withDnd = mergeDndIdCardIntoCoreRecord(
      withCoc,
      sheet.kind,
      draft.dndIdCard,
    );
    const nextSecretCore = mergeCityOfMistDossierIntoCoreRecord(
      withDnd,
      sheet.kind,
      draft.cityOfMistDossier,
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
      ...genericFacePatch,
    },
    sheet.kind,
    draft.cainIdCard,
  );
  const coreWithCoc: SheetCoreData = mergeCocIdCardIntoCoreData(
    coreWithCain,
    sheet.kind,
    draft.cocIdCard,
  );
  const coreWithDnd: SheetCoreData = mergeDndIdCardIntoCoreData(
    coreWithCoc,
    sheet.kind,
    draft.dndIdCard,
  );
  const nextCoreData: SheetCoreData = mergeCityOfMistDossierIntoCoreData(
    coreWithDnd,
    sheet.kind,
    draft.cityOfMistDossier,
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
