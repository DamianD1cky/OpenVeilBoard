import type { ClientMediaCache } from "./clientMediaCache";

export interface SignedUrlStorageBucket {
  createSignedUrl(
    path: string,
    expiresIn: number,
  ): Promise<{ data: { signedUrl: string } | null; error: unknown }>;
  createSignedUrls?(
    paths: string[],
    expiresIn: number,
  ): Promise<{
    data: Array<{ path?: string | null; signedUrl?: string | null; error?: string | null }> | null;
    error: unknown;
  }>;
}

export interface SignedUrlMediaCacheContext {
  cache: ClientMediaCache;
  bucketId: string;
  campaignId: string;
  getUserId: () => string | null;
  isSecretPath?: (path: string) => boolean;
  fetchBlob?: (url: string) => Promise<Blob | null>;
}

export interface SignedUrlCacheOptions {
  ttlSeconds?: number;
  chunkSize?: number;
  now?: () => number;
  mediaCache?: SignedUrlMediaCacheContext;
}

export interface SignedUrlCacheStats {
  size: number;
  hits: number;
  misses: number;
  batchCalls: number;
  errors: number;
  idbHits: number;
  idbMisses: number;
  idbEvictions: number;
  secretBypassCount: number;
}

export interface SignedUrlCache {
  get(path: string): Promise<string>;
  getMany(paths: readonly string[]): Promise<Map<string, string>>;
  evict(path: string): void;
  evictMany(paths: readonly string[]): void;
  clear(): void;
  getStats(): SignedUrlCacheStats;
}

export function createSignedUrlCache(
  bucket: SignedUrlStorageBucket,
  options: SignedUrlCacheOptions = {},
): SignedUrlCache {
  const ttlSeconds = Math.max(60, Math.min(3600, options.ttlSeconds ?? 1200));
  const safetyTtlMs = Math.floor(ttlSeconds * 1000 * 0.85);
  const chunkSize = Math.max(1, Math.min(100, options.chunkSize ?? 50));
  const now = options.now ?? (() => Date.now());

  const entries = new Map<string, { url: string; until: number }>();
  const objectUrls = new Map<string, string>();
  const inflight = new Map<string, Promise<string>>();
  const mediaCtx = options.mediaCache;
  const fetchBlob =
    mediaCtx?.fetchBlob ??
    (async (url: string) => {
      if (typeof fetch !== "function") return null;
      const response = await fetch(url);
      if (!response.ok) return null;
      return response.blob();
    });
  let hits = 0;
  let misses = 0;
  let batchCalls = 0;
  let errors = 0;
  let idbHits = 0;
  let idbMisses = 0;
  let idbEvictions = 0;
  let secretBypassCount = 0;

  function revokeObjectUrl(path: string) {
    const existing = objectUrls.get(path);
    if (existing && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(existing);
    }
    objectUrls.delete(path);
  }

  async function tryReadIdb(path: string): Promise<string | null> {
    if (!mediaCtx) return null;
    const userId = mediaCtx.getUserId();
    if (!userId) return null;
    if (mediaCtx.isSecretPath?.(path)) {
      secretBypassCount += 1;
      return null;
    }
    const existingObjectUrl = objectUrls.get(path);
    if (existingObjectUrl) {
      idbHits += 1;
      return existingObjectUrl;
    }
    const blob = await mediaCtx.cache.getCachedBlob(userId, mediaCtx.bucketId, path);
    if (!blob) {
      idbMisses += 1;
      return null;
    }
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      return null;
    }
    const objUrl = URL.createObjectURL(blob);
    objectUrls.set(path, objUrl);
    idbHits += 1;
    return objUrl;
  }

  function backfillIdb(path: string, signedUrl: string) {
    if (!mediaCtx) return;
    const userId = mediaCtx.getUserId();
    if (!userId) return;
    const isSecret = Boolean(mediaCtx.isSecretPath?.(path));
    if (isSecret) {
      secretBypassCount += 1;
      void mediaCtx.cache.deleteCachedBlob(userId, mediaCtx.bucketId, path);
      return;
    }
    void fetchBlob(signedUrl)
      .then((blob) => {
        if (!blob) return;
        const stillSecret = Boolean(mediaCtx.isSecretPath?.(path));
        return mediaCtx.cache.putCachedBlob(
          userId,
          mediaCtx.campaignId,
          mediaCtx.bucketId,
          path,
          blob,
          { isSecret: stillSecret },
        );
      })
      .catch(() => {});
  }

  function readFresh(path: string): string | null {
    const cached = entries.get(path);
    if (!cached) return null;
    if (cached.until <= now()) {
      entries.delete(path);
      return null;
    }
    return cached.url;
  }

  function store(path: string, url: string) {
    entries.set(path, { url, until: now() + safetyTtlMs });
  }

  async function get(path: string): Promise<string> {
    const idbUrl = await tryReadIdb(path);
    if (idbUrl !== null) {
      return idbUrl;
    }
    const fresh = readFresh(path);
    if (fresh !== null) {
      hits++;
      return fresh;
    }
    const existing = inflight.get(path);
    if (existing) return existing;
    misses++;
    const task = (async () => {
      try {
        const { data, error } = await bucket.createSignedUrl(path, ttlSeconds);
        if (error || !data?.signedUrl) {
          errors++;
          throw error ?? new Error("SIGNED_URL_EMPTY");
        }
        store(path, data.signedUrl);
        backfillIdb(path, data.signedUrl);
        return data.signedUrl;
      } finally {
        inflight.delete(path);
      }
    })();
    inflight.set(path, task);
    return task;
  }

  async function getMany(paths: readonly string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const coldSet = new Set<string>();

    for (const rawPath of paths) {
      if (!rawPath) continue;
      const idbUrl = await tryReadIdb(rawPath);
      if (idbUrl !== null) {
        result.set(rawPath, idbUrl);
        continue;
      }
      const fresh = readFresh(rawPath);
      if (fresh !== null) {
        hits++;
        result.set(rawPath, fresh);
      } else {
        coldSet.add(rawPath);
      }
    }

    const coldPaths = [...coldSet];
    if (!coldPaths.length) return result;
    misses += coldPaths.length;

    if (typeof bucket.createSignedUrls === "function") {
      for (let offset = 0; offset < coldPaths.length; offset += chunkSize) {
        const chunk = coldPaths.slice(offset, offset + chunkSize);
        batchCalls++;
        const { data, error } = await bucket.createSignedUrls(chunk, ttlSeconds);
        if (error || !Array.isArray(data)) {
          errors++;
          continue;
        }
        for (let idx = 0; idx < data.length; idx++) {
          const item = data[idx];
          const key = item?.path || chunk[idx];
          if (key && item?.signedUrl && !item.error) {
            store(key, item.signedUrl);
            backfillIdb(key, item.signedUrl);
            result.set(key, item.signedUrl);
          } else {
            errors++;
          }
        }
      }
      return result;
    }

    const resolved = await Promise.all(
      coldPaths.map(async (path) => {
        try {
          const { data, error } = await bucket.createSignedUrl(path, ttlSeconds);
          if (error || !data?.signedUrl) {
            errors++;
            return null;
          }
          store(path, data.signedUrl);
          backfillIdb(path, data.signedUrl);
          return [path, data.signedUrl] as const;
        } catch {
          errors++;
          return null;
        }
      }),
    );
    for (const entry of resolved) {
      if (entry) result.set(entry[0], entry[1]);
    }
    return result;
  }

  function evict(path: string) {
    if (!path) return;
    entries.delete(path);
    if (objectUrls.has(path)) {
      revokeObjectUrl(path);
      idbEvictions += 1;
    }
    if (mediaCtx) {
      const userId = mediaCtx.getUserId();
      if (userId) {
        void mediaCtx.cache.deleteCachedBlob(userId, mediaCtx.bucketId, path);
      }
    }
  }

  function evictMany(paths: readonly string[]) {
    for (const path of paths) {
      if (path) evict(path);
    }
  }

  function clear() {
    entries.clear();
    for (const key of [...objectUrls.keys()]) {
      revokeObjectUrl(key);
    }
  }

  function getStats(): SignedUrlCacheStats {
    return {
      size: entries.size,
      hits,
      misses,
      batchCalls,
      errors,
      idbHits,
      idbMisses,
      idbEvictions,
      secretBypassCount,
    };
  }

  return { get, getMany, evict, evictMany, clear, getStats };
}
