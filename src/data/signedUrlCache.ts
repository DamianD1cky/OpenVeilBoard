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

export interface SignedUrlCacheOptions {
  ttlSeconds?: number;
  chunkSize?: number;
  now?: () => number;
}

export interface SignedUrlCacheStats {
  size: number;
  hits: number;
  misses: number;
  batchCalls: number;
  errors: number;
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
  const inflight = new Map<string, Promise<string>>();
  let hits = 0;
  let misses = 0;
  let batchCalls = 0;
  let errors = 0;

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
  }

  function evictMany(paths: readonly string[]) {
    for (const path of paths) {
      if (path) entries.delete(path);
    }
  }

  function clear() {
    entries.clear();
  }

  function getStats(): SignedUrlCacheStats {
    return {
      size: entries.size,
      hits,
      misses,
      batchCalls,
      errors,
    };
  }

  return { get, getMany, evict, evictMany, clear, getStats };
}
