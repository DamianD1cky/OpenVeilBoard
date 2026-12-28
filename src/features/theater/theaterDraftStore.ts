import { validateTheaterScript, type TheaterScript } from "./ir.ts";
import type { BundleAsset } from "./zipBundle.ts";

export interface StoredTheaterDraft {
  script: TheaterScript;
  assets: Map<string, BundleAsset>;
  savedAt: number;
}

interface PersistedDraftRecord {
  key: string;
  script: TheaterScript;
  assets: Array<[string, { mime: string; bytes: Uint8Array }]>;
  savedAt: number;
}

const DB_NAME = "veilboard-theater-drafts";
const DB_VERSION = 1;
const STORE_NAME = "drafts";
const LS_PREFIX = "veilboard:theater:draft:v1:";

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function hydrateAssets(
  entries?: Array<[string, { mime: string; bytes: Uint8Array | ArrayBuffer }]>,
): Map<string, BundleAsset> {
  const map = new Map<string, BundleAsset>();
  if (!Array.isArray(entries)) return map;
  for (const [path, entry] of entries) {
    if (!path || !entry?.bytes) continue;
    const bytes =
      entry.bytes instanceof Uint8Array
        ? entry.bytes
        : new Uint8Array(entry.bytes);
    map.set(path, { mime: entry.mime || "image/png", bytes });
  }
  return map;
}

export async function loadTheaterDraft(
  roomKey: string,
): Promise<StoredTheaterDraft | null> {
  const db = await openDraftDb();
  if (db) {
    try {
      const record = await new Promise<PersistedDraftRecord | undefined>(
        (resolve) => {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(roomKey);
          req.onsuccess = () =>
            resolve(req.result as PersistedDraftRecord | undefined);
          req.onerror = () => resolve(undefined);
        },
      );
      db.close();
      if (record?.script) {
        const validated = validateTheaterScript(record.script);
        return {
          script: validated,
          assets: hydrateAssets(record.assets),
          savedAt: record.savedAt ?? Date.now(),
        };
      }
    } catch {
      db.close();
    }
  }

  // Graceful localStorage fallback (script JSON only)
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(`${LS_PREFIX}${roomKey}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          script?: unknown;
          savedAt?: number;
        };
        if (parsed.script) {
          return {
            script: validateTheaterScript(parsed.script),
            assets: new Map(),
            savedAt: parsed.savedAt ?? Date.now(),
          };
        }
      }
    } catch {
      // ignore corrupted localStorage draft
    }
  }
  return null;
}

export async function saveTheaterDraft(
  roomKey: string,
  script: TheaterScript,
  assets: Map<string, BundleAsset>,
): Promise<void> {
  const savedAt = Date.now();
  const serializedAssets: Array<[string, { mime: string; bytes: Uint8Array }]> =
    [];
  for (const [path, asset] of assets.entries()) {
    serializedAssets.push([path, { mime: asset.mime, bytes: asset.bytes }]);
  }

  const db = await openDraftDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const record: PersistedDraftRecord = {
          key: roomKey,
          script,
          assets: serializedAssets,
          savedAt,
        };
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
      return;
    } catch {
      db.close();
    }
  }

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        `${LS_PREFIX}${roomKey}`,
        JSON.stringify({ script, savedAt }),
      );
    } catch {
      // ignore storage quota errors
    }
  }
}

export async function clearTheaterDraft(roomKey: string): Promise<void> {
  const db = await openDraftDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(roomKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    } catch {
      db.close();
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(`${LS_PREFIX}${roomKey}`);
    } catch {
      // ignore
    }
  }
}
