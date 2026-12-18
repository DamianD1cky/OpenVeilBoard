import test from "node:test";
import assert from "node:assert/strict";
import {
  ImageCompressError,
  NOTE_IMAGE_COMPRESS_OPTIONS,
  compressImageFile,
  scaleImageDimensions,
} from "../src/data/imageCompress.ts";
import {
  createClientMediaCache,
  makeMediaCacheKey,
} from "../src/data/clientMediaCache.ts";
import { createSignedUrlCache } from "../src/data/signedUrlCache.ts";
import {
  LocalBlobStoreError,
  createLocalBlobStore,
} from "../src/data/localBlobStore.ts";

function createMemoryMediaBackend() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(record) {
      store.set(record.key, record);
    },
    async delete(key) {
      store.delete(key);
    },
    async listAll() {
      return [...store.values()];
    },
  };
}

function createFakeIdbFactory({ failPutWithQuota = false } = {}) {
  let openCalls = 0;
  const dbs = [];
  const records = new Map();

  function makeDb() {
    const db = {
      objectStoreNames: { contains: () => true },
      createObjectStore() {},
      onversionchange: null,
      onclose: null,
      closed: false,
      close() {
        this.closed = true;
      },
      transaction(_storeName, _mode) {
        const tx = {
          error: null,
          oncomplete: null,
          onabort: null,
          onerror: null,
          objectStore() {
            return {
              put(blob, key) {
                const req = { error: null, onerror: null };
                queueMicrotask(() => {
                  if (failPutWithQuota) {
                    const err = Object.assign(new Error("Quota exceeded"), {
                      name: "QuotaExceededError",
                    });
                    req.error = err;
                    tx.error = err;
                    req.onerror?.();
                    tx.onerror?.();
                    return;
                  }
                  records.set(key, blob);
                  tx.oncomplete?.();
                });
                return req;
              },
              get(key) {
                const req = { result: null, error: null, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  req.result = records.get(key) ?? null;
                  req.onsuccess?.();
                });
                return req;
              },
              delete(key) {
                queueMicrotask(() => {
                  records.delete(key);
                  tx.oncomplete?.();
                });
              },
            };
          },
        };
        return tx;
      },
    };
    dbs.push(db);
    return db;
  }

  const factory = {
    open() {
      openCalls += 1;
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        const db = makeDb();
        req.result = db;
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
  return {
    factory,
    records,
    getOpenCalls: () => openCalls,
    getLatestDb: () => dbs[dbs.length - 1],
  };
}

test("imageCompress scales dimensions and outputs single-tier WebP while rejecting oversized files", async () => {
  assert.deepEqual(scaleImageDimensions(2560, 1280, 1280), { width: 1280, height: 640 });
  assert.deepEqual(scaleImageDimensions(640, 480, 1280), { width: 640, height: 480 });

  const source = new Blob([new Uint8Array(1024)], { type: "image/png" });
  const compressed = await compressImageFile(source, NOTE_IMAGE_COMPRESS_OPTIONS, {
    decode: async () => ({ width: 2400, height: 1600, close() {} }),
    encode: async (_source, width, height, mime, quality) => {
      const bytes = Math.max(10_000, Math.round((width * height * quality) / 16));
      return new Blob([new Uint8Array(bytes)], { type: mime });
    },
  });
  assert.equal(compressed.mimeType, "image/webp");
  assert.equal(compressed.extension, "webp");
  assert.equal(compressed.width, 1600);
  assert.equal(compressed.height, 1067);
  assert.ok(compressed.blob.size <= NOTE_IMAGE_COMPRESS_OPTIONS.targetBytes);

  // Encoded image still exceeding hardMaxBytes throws image_too_large
  await assert.rejects(
    () =>
      compressImageFile(source, NOTE_IMAGE_COMPRESS_OPTIONS, {
        decode: async () => ({ width: 2400, height: 1600, close() {} }),
        encode: async (_source, _w, _h, mime) =>
          new Blob([new Uint8Array(NOTE_IMAGE_COMPRESS_OPTIONS.hardMaxBytes + 16)], { type: mime }),
      }),
    (err) => err instanceof ImageCompressError && err.code === "image_too_large",
  );
  // Undecodable input throws invalid_image
  await assert.rejects(
    () => compressImageFile(new Blob([new Uint8Array(4)], { type: "text/plain" }), NOTE_IMAGE_COMPRESS_OPTIONS),
    (err) => err instanceof ImageCompressError && err.code === "invalid_image",
  );
});

test("clientMediaCache isolates users, strictly bypasses secret notes, enforces LRU & whitelist reconciliation", async () => {
  const backend = createMemoryMediaBackend();
  let nowMs = 1_000;
  const cache = createClientMediaCache({
    backend,
    maxBytes: 1024 * 1024,
    now: () => (nowMs += 10),
  });

  const makeBlob = (size) => new Blob([new Uint8Array(size)], { type: "image/webp" });

  // Secret notes are NEVER written to IDB
  const secretStored = await cache.putCachedBlob(
    "user-gm",
    "room-1",
    "campaign-media",
    "room-1/note-secret.webp",
    makeBlob(80),
    { isSecret: true },
  );
  assert.equal(secretStored, false);
  assert.equal(backend.store.size, 0);
  assert.equal(cache.getStats().secretBypasses, 1);

  // Non-secret media is partitioned by userId
  await cache.putCachedBlob("user-a", "room-1", "campaign-media", "room-1/note-1.webp", makeBlob(450_000), { isSecret: false });
  await cache.putCachedBlob("user-b", "room-1", "campaign-media", "room-1/note-1.webp", makeBlob(450_000), { isSecret: false });
  assert.ok(await cache.getCachedBlob("user-a", "campaign-media", "room-1/note-1.webp"));
  assert.equal(await cache.getCachedBlob("user-c", "campaign-media", "room-1/note-1.webp"), null);

  // LRU eviction when exceeding 1 MiB cap (450KB + 450KB + 450KB > 1 MiB)
  await cache.putCachedBlob("user-a", "room-1", "campaign-media", "room-1/note-2.webp", makeBlob(450_000), { isSecret: false });
  assert.ok(cache.getStats().evictions >= 1);

  // Whitelist reconciliation evicts removed/newly-secret paths immediately
  await cache.putCachedBlob("user-a", "room-1", "campaign-media", "room-1/note-extra.webp", makeBlob(10_000), { isSecret: false });
  const allowed = new Set([makeMediaCacheKey("user-a", "campaign-media", "room-1/note-2.webp")]);
  const evicted = await cache.reconcileCampaignWhitelist("user-a", "room-1", allowed);
  assert.ok(evicted >= 1);
  assert.equal(await cache.getCachedBlob("user-a", "campaign-media", "room-1/note-extra.webp"), null);
  assert.ok(await cache.getCachedBlob("user-a", "campaign-media", "room-1/note-2.webp"));

  // Logout clears only that user's partition
  await cache.putCachedBlob("user-b", "room-1", "campaign-media", "room-1/note-b.webp", makeBlob(50), { isSecret: false });
  await cache.clearUserPartition("user-a");
  assert.equal(await cache.getCachedBlob("user-a", "campaign-media", "room-1/note-2.webp"), null);
  assert.ok(await cache.getCachedBlob("user-b", "campaign-media", "room-1/note-b.webp"));
});

test("signedUrlCache integrates L2 clientMediaCache and bypasses L2 for secret paths", async () => {
  const backend = createMemoryMediaBackend();
  const mediaCache = createClientMediaCache({ backend, maxBytes: 1024 * 1024 });
  let signCalls = 0;
  const bucket = {
    async createSignedUrl(path) {
      signCalls += 1;
      return { data: { signedUrl: `https://signed.example/${path}?tok=${signCalls}` }, error: null };
    },
    async createSignedUrls(paths) {
      signCalls += 1;
      return {
        data: paths.map((path) => ({ path, signedUrl: `https://signed.example/${path}?tok=${signCalls}` })),
        error: null,
      };
    },
  };

  const cache1 = createSignedUrlCache(bucket, {
    mediaCache: {
      cache: mediaCache,
      bucketId: "campaign-media",
      campaignId: "room-1",
      getUserId: () => "user-1",
      isSecretPath: (p) => p.includes("secret"),
      fetchBlob: async () => new Blob([new Uint8Array(64)], { type: "image/webp" }),
    },
  });

  const firstUrl = await cache1.get("room-1/note-public.webp");
  assert.ok(firstUrl);
  await new Promise((r) => setTimeout(r, 20));

  // New signedUrlCache instance (simulating page reload) hits L2 IDB with 0 network sign calls
  const signCallsBeforeReload = signCalls;
  const cache2 = createSignedUrlCache(bucket, {
    mediaCache: {
      cache: mediaCache,
      bucketId: "campaign-media",
      campaignId: "room-1",
      getUserId: () => "user-1",
      isSecretPath: (p) => p.includes("secret"),
      fetchBlob: async () => new Blob([new Uint8Array(64)], { type: "image/webp" }),
    },
  });
  const reloadedUrl = await cache2.get("room-1/note-public.webp");
  assert.ok(reloadedUrl);
  assert.equal(signCalls, signCallsBeforeReload);
  assert.equal(cache2.getStats().idbHits, 1);

  // Secret path bypasses L2 completely
  const secretUrl = await cache2.get("room-1/note-secret.webp");
  assert.ok(secretUrl.startsWith("https://signed.example/"));
  assert.ok(cache2.getStats().secretBypassCount >= 1);
  assert.equal(await mediaCache.getCachedBlob("user-1", "campaign-media", "room-1/note-secret.webp"), null);
});

test("localBlobStore reuses singleton IDBDatabase, reconnects on versionchange, and surfaces quota errors", async () => {
  const fake = createFakeIdbFactory();
  const store = createLocalBlobStore("test-db", "blobs", fake.factory);

  const url1 = await store.put("map-1", new Blob(["a"]));
  const url2 = await store.put("map-2", new Blob(["b"]));
  assert.ok(url1 && url2);
  assert.equal(fake.getOpenCalls(), 1, "应复用单例 IDBDatabase 连接");

  // Simulate cross-tab versionchange closing DB
  const firstDb = fake.getLatestDb();
  firstDb.onversionchange();
  assert.equal(firstDb.closed, true);

  // Next operation transparently reopens DB
  await store.put("map-3", new Blob(["c"]));
  assert.equal(fake.getOpenCalls(), 2, "onversionchange 后应自动重建连接");
  store.revokeAll();

  // QuotaExceededError surfaces explicit LocalBlobStoreError
  const quotaFake = createFakeIdbFactory({ failPutWithQuota: true });
  const quotaStore = createLocalBlobStore("quota-db", "blobs", quotaFake.factory);
  await assert.rejects(
    () => quotaStore.put("big-map", new Blob(["x"])),
    (err) => err instanceof LocalBlobStoreError && err.code === "storage_quota_exceeded",
  );
});
