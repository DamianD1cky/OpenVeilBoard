export type LocalBlobStoreErrorCode = "storage_quota_exceeded" | "idb_unavailable";

export class LocalBlobStoreError extends Error {
  readonly code: LocalBlobStoreErrorCode;

  constructor(code: LocalBlobStoreErrorCode, message?: string, options?: { cause?: unknown }) {
    super(
      message ??
        (code === "storage_quota_exceeded"
          ? "本地浏览器存储空间不足，无法保存文件。"
          : "当前浏览器环境不可用 IndexedDB 本地存储。"),
      options,
    );
    this.name = "LocalBlobStoreError";
    this.code = code;
  }
}

function isQuotaError(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  const name = String((cause as { name?: unknown }).name ?? "");
  const message = String((cause as { message?: unknown }).message ?? "");
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    /quota/i.test(message)
  );
}

export interface LocalBlobStore {
  put(path: string, blob: Blob): Promise<string>;
  getUrl(path: string): Promise<string | null>;
  remove(path: string): Promise<void>;
  revokeAll(): void;
}

export function createLocalBlobStore(
  dbName: string,
  storeName: string,
  idbFactory?: IDBFactory | null,
): LocalBlobStore {
  const urlCache = new Map<string, string>();
  let dbPromise: Promise<IDBDatabase> | null = null;

  function resolveIdb(): IDBFactory {
    const factory =
      idbFactory !== undefined
        ? idbFactory
        : typeof indexedDB !== "undefined"
          ? indexedDB
          : null;
    if (!factory) {
      throw new LocalBlobStoreError("idb_unavailable");
    }
    return factory;
  }

  function openDb(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise;
    const factory = resolveIdb();
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const req = factory.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName);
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
          reject(
            new LocalBlobStoreError(
              isQuotaError(req.error) ? "storage_quota_exceeded" : "idb_unavailable",
              undefined,
              { cause: req.error },
            ),
          );
        };
      } catch (cause) {
        dbPromise = null;
        reject(
          new LocalBlobStoreError(
            isQuotaError(cause) ? "storage_quota_exceeded" : "idb_unavailable",
            undefined,
            { cause },
          ),
        );
      }
    });
    return dbPromise;
  }

  function revokeCached(path: string) {
    const existing = urlCache.get(path);
    if (existing) {
      if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(existing);
      }
      urlCache.delete(path);
    }
  }

  function cacheBlobUrl(path: string, blob: Blob): string {
    revokeCached(path);
    const url =
      typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(blob)
        : `blob:local/${encodeURIComponent(path)}`;
    urlCache.set(path, url);
    return url;
  }

  async function put(path: string, blob: Blob): Promise<string> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const req = tx.objectStore(storeName).put(blob, path);
        req.onerror = () => {
          const cause = req.error ?? tx.error;
          reject(
            new LocalBlobStoreError(
              isQuotaError(cause) ? "storage_quota_exceeded" : "idb_unavailable",
              undefined,
              { cause },
            ),
          );
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => {
          const cause = tx.error ?? req.error;
          reject(
            new LocalBlobStoreError(
              isQuotaError(cause) ? "storage_quota_exceeded" : "idb_unavailable",
              undefined,
              { cause },
            ),
          );
        };
        tx.onerror = () => {
          const cause = tx.error ?? req.error;
          reject(
            new LocalBlobStoreError(
              isQuotaError(cause) ? "storage_quota_exceeded" : "idb_unavailable",
              undefined,
              { cause },
            ),
          );
        };
      } catch (cause) {
        reject(
          new LocalBlobStoreError(
            isQuotaError(cause) ? "storage_quota_exceeded" : "idb_unavailable",
            undefined,
            { cause },
          ),
        );
      }
    });
    return cacheBlobUrl(path, blob);
  }

  async function getUrl(path: string): Promise<string | null> {
    if (!path) return null;
    if (urlCache.has(path)) return urlCache.get(path)!;
    if (/^(blob:|data:|https?:\/\/|\/)/i.test(path)) return path;
    const db = await openDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(path);
        req.onsuccess = () => resolve((req.result as Blob) ?? null);
        req.onerror = () =>
          reject(
            new LocalBlobStoreError("idb_unavailable", undefined, {
              cause: req.error,
            }),
          );
      } catch (cause) {
        reject(new LocalBlobStoreError("idb_unavailable", undefined, { cause }));
      }
    });
    if (!blob) return null;
    return cacheBlobUrl(path, blob);
  }

  async function remove(path: string): Promise<void> {
    if (!path) return;
    revokeCached(path);
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).delete(path);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(
            new LocalBlobStoreError("idb_unavailable", undefined, {
              cause: tx.error,
            }),
          );
      } catch (cause) {
        reject(new LocalBlobStoreError("idb_unavailable", undefined, { cause }));
      }
    });
  }

  function revokeAll() {
    for (const path of [...urlCache.keys()]) {
      revokeCached(path);
    }
  }

  return { put, getUrl, remove, revokeAll };
}
