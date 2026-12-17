import type { SheetCoreData, SheetEnvelope } from "./types.ts";
import {
  areCainIdCardDraftsEqual,
  extractSavedCainIdCard,
  mergeCainIdCardIntoCoreData,
  mergeCainIdCardIntoCoreRecord,
  type CainIdCardDraft,
} from "./cainIdCard.ts";

export interface CoreDraftFields {
  name: string;
  subtitle: string;
  threatTag: string;
  intro: string;
  cainIdCard?: CainIdCardDraft;
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function extractSavedCoreFields(sheet: SheetEnvelope): CoreDraftFields {
  const cainIdCard =
    sheet.kind === "pc" ? extractSavedCainIdCard(sheet) : undefined;
  if (sheet.visibility === "gm_only") {
    const secretCore = sheet.secretOverlay?.secretCore ?? {};
    return {
      name: readString(secretCore.name) || sheet.name,
      subtitle: readString(secretCore.subtitle),
      threatTag: readString(secretCore.threatTag),
      intro: readString(secretCore.intro),
      ...(cainIdCard ? { cainIdCard } : {}),
    };
  }
  return {
    name: sheet.name,
    subtitle: readString(sheet.coreData.subtitle),
    threatTag: readString(sheet.coreData.threatTag),
    intro: readString(sheet.coreData.intro),
    ...(cainIdCard ? { cainIdCard } : {}),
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
    const nextSecretCore = mergeCainIdCardIntoCoreRecord(
      {
        ...prevSecretCore,
        name: trimmedName || fallbackName,
        subtitle: trimmedSubtitle,
        intro: draft.intro,
      },
      sheet.kind,
      draft.cainIdCard,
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

  const nextCoreData: SheetCoreData = mergeCainIdCardIntoCoreData(
    {
      ...sheet.coreData,
      subtitle: trimmedSubtitle,
      intro: draft.intro,
    },
    sheet.kind,
    draft.cainIdCard,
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
