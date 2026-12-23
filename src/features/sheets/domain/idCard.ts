import type { SheetEnvelope, SheetKind, SheetRole } from "./types.ts";
import { resolveCainIdCard } from "./cainIdCard.ts";
import { resolveCocIdCard } from "./cocIdCard.ts";
import { resolveDndIdCard } from "./dndIdCard.ts";

export const ID_CARD_KINDS: Record<
  SheetKind,
  { title: string; label: string; code: string }
> = {
  pc: { title: "角色登记证", label: "角色", code: "PC" },
  crew: { title: "团队登记证", label: "团队", code: "TEAM" },
  npc: { title: "人物登记证", label: "NPC", code: "NPC" },
  danger: { title: "风险登记证", label: "危险因素", code: "RISK" },
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const BUILTIN_PORTRAIT_PATTERN =
  /^\/portraits\/[a-z0-9][a-z0-9._-]*\.(?:jpg|jpeg|png|webp)$/i;
const LEGACY_BUILTIN_PORTRAIT_ALIASES: Record<string, string> = {
  "/portraits/van-helsing.jpg": "/portraits/van-helsing.webp",
};
const CUSTOM_SERIAL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/;
export const GENERIC_CARD_DEFAULT_ISSUER = "VEILBOARD / IDENTITY";
export const GENERIC_CARD_TITLE_MAX_LENGTH = 16;
export const GENERIC_CARD_ISSUER_MAX_LENGTH = 28;
export const GENERIC_CARD_BADGE_CODE_MAX_LENGTH = 8;
export const GENERIC_CARD_BADGE_CAPTION_MAX_LENGTH = 12;

function trimmedText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function safeBuiltinPortraitUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("..")) return null;
  const normalized = LEGACY_BUILTIN_PORTRAIT_ALIASES[trimmed] ?? trimmed;
  return BUILTIN_PORTRAIT_PATTERN.test(normalized) ? normalized : null;
}

function customSerial(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || !CUSTOM_SERIAL_PATTERN.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

function registrationNumber(id: string): string {
  let hash = 2166136261;
  for (const character of id) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").toUpperCase();
}

export function getIdCardIdentity(sheet: SheetEnvelope) {
  const privateCard = sheet.visibility === "gm_only";
  const core = privateCard
    ? (sheet.secretOverlay?.secretCore ?? {})
    : sheet.coreData;
  const modules = privateCard
    ? (sheet.secretOverlay?.secretModules ?? {})
    : sheet.modules;
  const generic = modules.generic_attributes;
  const rawItems =
    generic && typeof generic === "object" && "items" in generic
      ? generic.items
      : null;
  const attributes =
    rawItems && typeof rawItems === "object" && !Array.isArray(rawItems)
      ? Object.entries(rawItems)
          .flatMap(([id, value]) => {
            if (!value || typeof value !== "object") return [];
            const item = value as Record<string, unknown>;
            if (
              !text(item.name) ||
              typeof item.value !== "number" ||
              !Number.isFinite(item.value)
            )
              return [];
            return [
              {
                id,
                name: text(item.name),
                value: item.value,
                max:
                  typeof item.max === "number" && Number.isFinite(item.max)
                    ? item.max
                    : null,
                sortOrder:
                  typeof item.sortOrder === "number" ? item.sortOrder : 0,
              },
            ];
          })
          .sort(
            (left, right) =>
              left.sortOrder - right.sortOrder ||
              left.id.localeCompare(right.id),
          )
      : [];
  const cainCard = resolveCainIdCard(sheet);
  const cocCard = cainCard ? null : resolveCocIdCard(sheet);
  const dndCard = cainCard || cocCard ? null : resolveDndIdCard(sheet);
  const uploadedPortraitUrl = privateCard
    ? (sheet.secretOverlay?.secretPortraitUrl ?? sheet.portraitUrl)
    : sheet.portraitUrl;
  const kindMeta = ID_CARD_KINDS[sheet.kind];
  const customTitle = trimmedText(core.cardTitle, GENERIC_CARD_TITLE_MAX_LENGTH);
  const customIssuer = trimmedText(
    core.cardIssuer,
    GENERIC_CARD_ISSUER_MAX_LENGTH,
  );
  const customBadgeCode = trimmedText(
    core.cardBadgeCode,
    GENERIC_CARD_BADGE_CODE_MAX_LENGTH,
  );
  const customBadgeCaption = trimmedText(
    core.cardBadgeCaption,
    GENERIC_CARD_BADGE_CAPTION_MAX_LENGTH,
  );
  return {
    name: privateCard ? text(core.name).trim() || sheet.name : sheet.name,
    portraitUrl:
      uploadedPortraitUrl ?? safeBuiltinPortraitUrl(core.builtinPortraitUrl),
    subtitle: text(core.subtitle),
    intro: text(core.intro),
    threatTag: text(core.threatTag),
    serial: customSerial(core.xid) ?? registrationNumber(sheet.id),
    attributes,
    privateCard,
    cainCard,
    cocCard,
    dndCard,
    ...kindMeta,
    title: customTitle || kindMeta.title,
    issuer: customIssuer || GENERIC_CARD_DEFAULT_ISSUER,
    code: customBadgeCode || kindMeta.code,
    badgeCaption: customBadgeCaption || `${kindMeta.label}档案`,
  };
}

export function visibleIdCards(
  sheets: readonly SheetEnvelope[],
  role: SheetRole,
): SheetEnvelope[] {
  return sheets.filter(
    (sheet) => role === "gm" || sheet.visibility === "revealed",
  );
}
