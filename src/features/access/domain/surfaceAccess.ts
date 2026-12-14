import type { RoomSurfaceMode } from "../../../domain/types";

export function normalizeRoomSurfaceMode(value: unknown): RoomSurfaceMode {
  return value === "terminal" ? "terminal" : "physical";
}

export function extractCampaignSurfaceMode(campaign: unknown): RoomSurfaceMode {
  if (!campaign || typeof campaign !== "object") return "physical";
  const settings = (campaign as Record<string, unknown>).campaign_settings;
  if (Array.isArray(settings)) {
    return normalizeRoomSurfaceMode(
      (settings[0] as Record<string, unknown> | undefined)?.surface_mode,
    );
  }
  if (settings && typeof settings === "object") {
    return normalizeRoomSurfaceMode(
      (settings as Record<string, unknown>).surface_mode,
    );
  }
  return "physical";
}

export function isMissingSurfaceModeColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; message?: unknown; details?: unknown };
  if (err.code === "42703") return true;
  const text = `${String(err.message ?? "")} ${String(err.details ?? "")}`;
  return /surface_mode/i.test(text) && /does not exist|column|schema cache/i.test(text);
}

export async function queryWithSurfaceModeFallback<T>(
  primaryQuery: () => Promise<{ data: T | null; error: unknown }>,
  legacyQuery: () => Promise<{ data: T | null; error: unknown }>,
  onFallback?: (error: unknown) => void,
): Promise<{ data: T; usedFallback: boolean }> {
  const primary = await primaryQuery();
  if (!primary.error) {
    return { data: primary.data as T, usedFallback: false };
  }
  if (!isMissingSurfaceModeColumnError(primary.error)) {
    throw primary.error;
  }
  onFallback?.(primary.error);
  const legacy = await legacyQuery();
  if (legacy.error) throw legacy.error;
  return { data: legacy.data as T, usedFallback: true };
}
