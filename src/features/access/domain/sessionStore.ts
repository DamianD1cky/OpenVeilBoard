export type AuthSessionErrorKind = "auth_fatal" | "transient_network";

const AUTH_FATAL_PATTERNS = [
  /ACCOUNT_DISABLED/i,
  /AUTH_REQUIRED/i,
  /ANONYMOUS_IDENTITY_DISABLED/i,
  /invalid_grant/i,
  /invalid_refresh_token/i,
  /refresh_token_not_found/i,
  /refresh_token_already_used/i,
  /session_not_found/i,
  /user_banned/i,
  /user_not_found/i,
  /bad_jwt/i,
  /jwt expired/i,
  /invalid jwt/i,
  /invalid claim/i,
  /invalid login credentials/i,
];

export function classifyAuthSessionError(error: unknown): AuthSessionErrorKind {
  const record =
    error && typeof error === "object"
      ? (error as { status?: unknown; code?: unknown; message?: unknown; name?: unknown })
      : null;
  const status = typeof record?.status === "number" ? record.status : null;
  if (status === 401 || status === 403) {
    return "auth_fatal";
  }
  const code = typeof record?.code === "string" ? record.code : "";
  const message =
    error instanceof Error
      ? error.message
      : typeof record?.message === "string"
        ? record.message
        : String(error ?? "");
  const combined = `${code} ${message}`;
  if (AUTH_FATAL_PATTERNS.some((pattern) => pattern.test(combined))) {
    return "auth_fatal";
  }
  return "transient_network";
}

export interface SessionStoreLoadOptions {
  identityKey?: string;
  shouldClearOnError?: (error: unknown) => boolean;
}

/** An in-memory profile cache, never a source of authorization decisions. */
export function createSessionStore<T>(now = Date.now, maxAge = 300_000) {
  let version = 0;
  let cached: {
    key: string;
    identityKey: string;
    value: T;
    until: number;
  } | null = null;
  let pending: { key: string; promise: Promise<T> } | null = null;
  return {
    peek: () => cached?.value ?? null,
    clear() {
      version++;
      cached = null;
      pending = null;
    },
    async load(
      key: string,
      resolve: () => Promise<T>,
      options?: SessionStoreLoadOptions,
    ): Promise<T> {
      const identityKey = options?.identityKey ?? key;
      if (cached?.key === key && now() < cached.until) return cached.value;
      if (pending?.key === key) return pending.promise;
      const ticket = ++version;
      // A different identity must never inherit the previous profile.
      if (cached && cached.identityKey !== identityKey) cached = null;
      const promise = Promise.resolve()
        .then(resolve)
        .then((value) => {
          if (ticket !== version) throw new Error("SESSION_CHANGED");
          cached = { key, identityKey, value, until: now() + maxAge };
          return value;
        });
      pending = { key, promise };
      try {
        return await promise;
      } catch (error) {
        const shouldClear = options?.shouldClearOnError
          ? options.shouldClearOnError(error)
          : true;
        if (ticket === version && shouldClear) cached = null;
        throw error;
      } finally {
        if (pending?.promise === promise) pending = null;
      }
    },
  };
}
