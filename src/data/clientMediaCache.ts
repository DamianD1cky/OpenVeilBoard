const DB_NAME = "veilboard-media-cache-v1";
const DB_VERSION = 1;
const STORE_NAME = "media";
const DEFAULT_MAX_BYTES = 120 * 1024 * 1024;

export interface MediaCacheRecord {
  key: string;
  userId: string;
  campaignId: string;
  bucketId: string;
  objectPath: string;
  blob: Blob;
  sizeBytes: number;
  lastAccessAt: number;
}

export interface MediaCacheStats {
  hits: number;
  misses: number;
  puts: number;
  evictions: number;
  secretBypasses: number;
  available: boolean;
}

export interface MediaCacheBackend {
  get(key: string): Promise<MediaCacheRecord | null>;
  put(record: MediaCacheRecord): Promise<void>;
  delete(key: string): Promise<void>;
  listAll(): Promise<MediaCacheRecord[]>;
}

export interface ClientMediaCache {
  getCachedBlob(userId: string, bucketId: string, objectPath: string): Promise<Blob | null>;
  putCachedBlob(
    userId: string,
    campaignId: string,
    bucketId: string,
    objectPath: string,
    blob: Blob,
    options: { isSecret?: boolean },
  ): Promise<boolean>;
  deleteCachedBlob(userId: string, bucketId: string, objectPath: string): Promise<void>;
  reconcileCampaignWhitelist(
    userId: string,
    campaignId: string,
    allowedKeys: ReadonlySet<string>,
  ): Promise<number>;
  clearUserPartition(userId: string): Promise<number>;
  getStats(): MediaCacheStats;
}

export function makeMediaCacheKey(
  userId: string,
  bucketId: string,
  objectPath: string,
): string {
  return `${userId}:${bucketId}:${objectPath}`;
}

function createIndexedDbBackend(): MediaCacheBackend | null {
  if (typeof indexedDB === "undefined") {
    return null;
  }
  let dbPromise: Promise<IDBDatabase> | null = null;

  function openDb(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
          store.createIndex("by_user_campaign", ["userId", "campaignId"], {
            unique: false,
          });
          store.createIndex("by_last_access", "lastAccessAt", { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error ?? new Error("IDB_MEDIA_CACHE_OPEN_FAILED"));
      };
    });
    return dbPromise;
  }

  async function runTx<T>(
    mode: IDBTransactionMode,
    fn: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await openDb();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const req = fn(tx.objectStore(STORE_NAME));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IDB_MEDIA_CACHE_TX_FAILED"));
    });
  }

  return {
    async get(key) {
      const rec = await runTx("readonly", (store) => store.get(key));
      return (rec as MediaCacheRecord | undefined) ?? null;
    },
    async put(record) {
      await runTx("readwrite", (store) => store.put(record));
    },
    async delete(key) {
      await runTx("readwrite", (store) => store.delete(key));
    },
    async listAll() {
      const rows = await runTx("readonly", (store) => store.getAll());
      return Array.isArray(rows) ? (rows as MediaCacheRecord[]) : [];
    },
  };
}

export function createClientMediaCache(options?: {
  maxBytes?: number;
  now?: () => number;
  backend?: MediaCacheBackend | null;
}): ClientMediaCache {
  const maxBytes = Math.max(1024 * 1024, options?.maxBytes ?? DEFAULT_MAX_BYTES);
  const now = options?.now ?? (() => Date.now());
  const backend =
    options && "backend" in options ? options.backend : createIndexedDbBackend();

  let hits = 0;
  let misses = 0;
  let puts = 0;
  let evictions = 0;
  let secretBypasses = 0;

  async function enforceQuota(): Promise<void> {
    if (!backend) return;
    const rows = await backend.listAll();
    let total = 0;
    for (const row of rows) {
      total += row.sizeBytes || 0;
    }
    if (total <= maxBytes) return;
    rows.sort((a, b) => a.lastAccessAt - b.lastAccessAt);
    for (const row of rows) {
      if (total <= maxBytes) break;
      await backend.delete(row.key);
      total -= row.sizeBytes || 0;
      evictions += 1;
    }
  }

  return {
    async getCachedBlob(userId, bucketId, objectPath) {
      if (!backend || !userId || !bucketId || !objectPath) {
        misses += 1;
        return null;
      }
      const key = makeMediaCacheKey(userId, bucketId, objectPath);
      try {
        const record = await backend.get(key);
        if (!record?.blob) {
          misses += 1;
          return null;
        }
        hits += 1;
        const ts = now();
        if (ts - record.lastAccessAt > 30_000) {
          void backend.put({ ...record, lastAccessAt: ts }).catch(() => {});
        }
        return record.blob;
      } catch {
        misses += 1;
        return null;
      }
    },

    async putCachedBlob(userId, campaignId, bucketId, objectPath, blob, opts) {
      if (!backend || !userId || !campaignId || !bucketId || !objectPath || !blob) {
        return false;
      }
      const key = makeMediaCacheKey(userId, bucketId, objectPath);
      if (opts?.isSecret) {
        secretBypasses += 1;
        await backend.delete(key).catch(() => {});
        return false;
      }
      if (blob.size > maxBytes) {
        return false;
      }
      try {
        await backend.put({
          key,
          userId,
          campaignId,
          bucketId,
          objectPath,
          blob,
          sizeBytes: blob.size,
          lastAccessAt: now(),
        });
        puts += 1;
        await enforceQuota();
        return true;
      } catch {
        return false;
      }
    },

    async deleteCachedBlob(userId, bucketId, objectPath) {
      if (!backend || !userId || !bucketId || !objectPath) return;
      const key = makeMediaCacheKey(userId, bucketId, objectPath);
      await backend.delete(key).catch(() => {});
    },

    async reconcileCampaignWhitelist(userId, campaignId, allowedKeys) {
      if (!backend || !userId || !campaignId) return 0;
      try {
        const rows = await backend.listAll();
        let removed = 0;
        for (const row of rows) {
          if (row.userId !== userId || row.campaignId !== campaignId) continue;
          if (!allowedKeys.has(row.key)) {
            await backend.delete(row.key);
            removed += 1;
            evictions += 1;
          }
        }
        return removed;
      } catch {
        return 0;
      }
    },

    async clearUserPartition(userId) {
      if (!backend || !userId) return 0;
      try {
        const rows = await backend.listAll();
        let removed = 0;
        for (const row of rows) {
          if (row.userId !== userId) continue;
          await backend.delete(row.key);
          removed += 1;
          evictions += 1;
        }
        return removed;
      } catch {
        return 0;
      }
    },

    getStats(): MediaCacheStats {
      return {
        hits,
        misses,
        puts,
        evictions,
        secretBypasses,
        available: backend !== null,
      };
    },
  };
}

let sharedMediaCache: ClientMediaCache | null = null;

export function getSharedMediaCache(): ClientMediaCache {
  if (!sharedMediaCache) {
    sharedMediaCache = createClientMediaCache();
  }
  return sharedMediaCache;
}
