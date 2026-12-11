export type AppEnvName = "production" | "staging" | "test";

export function normalizeAppEnv(rawValue: string | undefined): AppEnvName {
  const normalized = (rawValue ?? "").trim().toLowerCase();
  if (normalized === "staging") return "staging";
  if (normalized === "test") return "test";
  return "production";
}

export function isStagingEnvironment(rawValue: string | undefined): boolean {
  const envName = normalizeAppEnv(rawValue);
  return envName === "staging" || envName === "test";
}

export function normalizePasscode(rawValue: string | undefined): string {
  return (rawValue ?? "").trim();
}

export function normalizeUrl(rawValue: string | undefined): string {
  return (rawValue ?? "").trim().replace(/\/+$/, "");
}

export function isStagingCodeManagerEmail(
  email: string | null | undefined,
): boolean {
  const normalized = (email ?? "").trim().toLowerCase();
  if (!normalized) return false;
  return normalized.split("@")[0] === "dicky";
}

export function computePasscodeFingerprint(passcode: string): string {
  let hash = 2166136261;
  for (let index = 0; index < passcode.length; index += 1) {
    hash ^= passcode.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function getPasscodeStorageKey(passcode: string): string {
  return `veilboard:access-gate:${computePasscodeFingerprint(passcode)}`;
}

export function isPasscodeValid(
  candidate: string,
  expectedPasscode: string,
): boolean {
  const cleanCandidate = normalizePasscode(candidate);
  const cleanExpected = normalizePasscode(expectedPasscode);
  if (!cleanExpected) return true;
  if (cleanCandidate.length !== cleanExpected.length) return false;
  let diff = 0;
  for (let index = 0; index < cleanExpected.length; index += 1) {
    diff |= cleanCandidate.charCodeAt(index) ^ cleanExpected.charCodeAt(index);
  }
  return diff === 0;
}

const rawEnv =
  typeof import.meta !== "undefined" && import.meta.env
    ? import.meta.env
    : undefined;

export const APP_ENV: AppEnvName = normalizeAppEnv(rawEnv?.VITE_APP_ENV);
export const IS_STAGING_ENV: boolean = isStagingEnvironment(
  rawEnv?.VITE_APP_ENV,
);
export const ACCESS_PASSCODE: string = normalizePasscode(
  rawEnv?.VITE_ACCESS_PASSCODE,
);
export const ACCESS_GATE_SUPABASE_URL: string = normalizeUrl(
  rawEnv?.VITE_ACCESS_GATE_SUPABASE_URL,
);
export const ACCESS_GATE_SUPABASE_KEY: string = normalizePasscode(
  rawEnv?.VITE_ACCESS_GATE_SUPABASE_KEY,
);
export const STAGING_SITE_URL: string =
  normalizeUrl(rawEnv?.VITE_STAGING_SITE_URL) ||
  "https://hamburger.damiandicky.site";
export const IS_REMOTE_ACCESS_GATE_ENABLED: boolean = Boolean(
  IS_STAGING_ENV && ACCESS_GATE_SUPABASE_URL && ACCESS_GATE_SUPABASE_KEY,
);
export const IS_ACCESS_GATE_ENABLED: boolean =
  IS_REMOTE_ACCESS_GATE_ENABLED || ACCESS_PASSCODE.length > 0;

const REMOTE_GRANT_STORAGE_KEY = "veilboard:staging-access-grant";

export interface StoredRemoteAccessGrant {
  grantId: string;
  expiresAt: string | null;
}

export function readStoredRemoteGrant(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null,
): StoredRemoteAccessGrant | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(REMOTE_GRANT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredRemoteAccessGrant>;
    if (typeof parsed?.grantId !== "string" || !parsed.grantId.trim()) {
      return null;
    }
    return {
      grantId: parsed.grantId.trim(),
      expiresAt: typeof parsed.expiresAt === "string" ? parsed.expiresAt : null,
    };
  } catch {
    return null;
  }
}

export function storeRemoteGrant(
  grantId: string,
  expiresAt: string | null,
  storage: Pick<Storage, "setItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null,
): void {
  if (!storage || !grantId.trim()) return;
  try {
    storage.setItem(
      REMOTE_GRANT_STORAGE_KEY,
      JSON.stringify({ grantId: grantId.trim(), expiresAt }),
    );
  } catch {
    // Storage unavailable in restricted browser modes.
  }
}

export function clearStoredRemoteGrant(
  storage: Pick<Storage, "removeItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null,
): void {
  if (!storage) return;
  try {
    storage.removeItem(REMOTE_GRANT_STORAGE_KEY);
  } catch {
    // Storage unavailable in restricted browser modes.
  }
}

export function hasStoredPasscodeGrant(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null,
  expectedPasscode: string = ACCESS_PASSCODE,
): boolean {
  const cleanExpected = normalizePasscode(expectedPasscode);
  if (!cleanExpected) return true;
  if (!storage) return false;
  try {
    return storage.getItem(getPasscodeStorageKey(cleanExpected)) === "granted";
  } catch {
    return false;
  }
}

export function storePasscodeGrant(
  storage: Pick<Storage, "setItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null,
  expectedPasscode: string = ACCESS_PASSCODE,
): void {
  const cleanExpected = normalizePasscode(expectedPasscode);
  if (!cleanExpected || !storage) return;
  try {
    storage.setItem(getPasscodeStorageKey(cleanExpected), "granted");
  } catch {
    // Storage unavailable in restricted browser modes.
  }
}
