import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bitsetByteLength,
  createEmptyBitset,
  decodeBitsetBase64,
  encodeBitsetBase64,
  fillRectBits,
  getGridBit,
  setGridBit,
} from "../src/features/terminal-blueprint/bitset.ts";
import {
  computeAutoTileGeometry,
  expandSymmetricCells,
  isValidDoorSlot,
  mirrorStampRotation,
  pruneOrphanDoors,
  redactFloorForPlayer,
} from "../src/features/terminal-blueprint/autoTileKernel.ts";
import { computeExportDimensions } from "../src/features/terminal-blueprint/blueprintRenderer.ts";
import { createBlueprintStore } from "../src/features/terminal-blueprint/blueprintStore.ts";
import { createSupabaseBlueprintRepository } from "../src/features/terminal-blueprint/supabaseBlueprintRepository.ts";
import { createLocalBlueprintRepository } from "../src/features/terminal-blueprint/localBlueprintRepository.ts";
import { BLUEPRINT_ERROR_CODES } from "../src/features/terminal-blueprint/types.ts";
import { readRegisteredDiagnostics } from "../src/lib/diagnosticsRegistry.ts";

function makeFloorSnapshot(overrides = {}) {
  const gridW = overrides.gridW ?? 16;
  const gridH = overrides.gridH ?? 16;
  const walkable = createEmptyBitset(gridW, gridH);
  const revealed = createEmptyBitset(gridW, gridH);
  fillRectBits(walkable, gridW, gridH, 2, 2, 6, 6, true);
  fillRectBits(revealed, gridW, gridH, 2, 2, 6, 6, true);
  return {
    floorRev: 1,
    header: {
      id: overrides.id ?? "floor-1",
      mapId: overrides.mapId ?? "map-1",
      campaignId: "camp-1",
      code: overrides.code ?? "B1",
      title: overrides.title ?? "站台层",
      sortOrder: overrides.sortOrder ?? 0,
      isUnlocked: true,
      gridW,
      gridH,
      revision: overrides.revision ?? 1,
    },
    walkableBitsB64: encodeBitsetBase64(walkable, gridW, gridH),
    revealedBitsB64: encodeBitsetBase64(revealed, gridW, gridH),
    doors: overrides.doors ?? [],
    stamps: overrides.stamps ?? [],
    labels: overrides.labels ?? [],
    tokens: overrides.tokens ?? [],
  };
}

test("bitset MSB-first round-trip clears trailing padding bits and stays ~2KB at 96x64", () => {
  const gridW = 17;
  const gridH = 17;
  const bits = createEmptyBitset(gridW, gridH);
  assert.equal(bits.length, bitsetByteLength(gridW, gridH));
  assert.equal(bits.length, 37);

  setGridBit(bits, gridW, gridH, 0, 0, true);
  setGridBit(bits, gridW, gridH, 16, 16, true);
  setGridBit(bits, gridW, gridH, 5, 9, true);
  // Pollute trailing unused padding bits in the last byte
  bits[bits.length - 1] |= 0x7f;

  const encoded = encodeBitsetBase64(bits, gridW, gridH);
  const decoded = decodeBitsetBase64(encoded, gridW, gridH);
  assert.equal(getGridBit(decoded, gridW, gridH, 0, 0), 1);
  assert.equal(getGridBit(decoded, gridW, gridH, 16, 16), 1);
  assert.equal(getGridBit(decoded, gridW, gridH, 5, 9), 1);
  assert.equal(getGridBit(decoded, gridW, gridH, 1, 0), 0);
  // Trailing padding bits (bits 1..7 of last byte when 289 % 8 === 1) must be 0
  assert.equal(decoded[decoded.length - 1] & 0x7f, 0);

  // 96x64 max grid dual bitset payload stays compact (~2.05 KB)
  const bigWalk = createEmptyBitset(96, 64);
  const bigRev = createEmptyBitset(96, 64);
  const b64Walk = encodeBitsetBase64(bigWalk, 96, 64);
  const b64Rev = encodeBitsetBase64(bigRev, 96, 64);
  assert.equal(b64Walk.length, 1024);
  assert.equal(b64Walk.length + b64Rev.length, 2048);
});

test("computeAutoTileGeometry produces Pac-Man double lines, saddle split arcs, and fog cutoff edges", () => {
  const gridW = 16;
  const gridH = 16;
  const walkable = createEmptyBitset(gridW, gridH);
  const revealed = createEmptyBitset(gridW, gridH);
  // Carve a 4x4 room
  fillRectBits(walkable, gridW, gridH, 3, 3, 6, 6, true);
  // When entire floor is revealed, there are zero fog cutoff edges
  const allRevealed = createEmptyBitset(gridW, gridH);
  fillRectBits(allRevealed, gridW, gridH, 0, 0, gridW - 1, gridH - 1, true);
  const geomFull = computeAutoTileGeometry(gridW, gridH, walkable, allRevealed, [], {
    respectFogBoundary: true,
  });
  assert.ok(geomFull.outerSegments.length > 0);
  assert.ok(geomFull.innerSegments.length > 0);
  assert.ok(geomFull.cornerArcs.length >= 4);
  assert.equal(geomFull.fogCutoffEdges.length, 0);

  // Reveal left half (x 3..4) and leave right half (x 5..6) in dark fog
  fillRectBits(revealed, gridW, gridH, 3, 3, 4, 6, true);

  // Player view masks dark cells and emits dashed fog cutoff edges along x=5 (between x=4 and x=5)
  const geomPlayer = computeAutoTileGeometry(gridW, gridH, walkable, revealed, [], {
    respectFogBoundary: true,
  });
  assert.ok(geomPlayer.outerSegments.length > 0);
  assert.ok(geomPlayer.fogCutoffEdges.length >= 4);

  // Checkerboard saddle (diagonal walkable cells touching at a corner) emits 2 corner arcs
  const saddleWalk = createEmptyBitset(16, 16);
  const saddleRev = createEmptyBitset(16, 16);
  setGridBit(saddleWalk, 16, 16, 4, 4, true);
  setGridBit(saddleWalk, 16, 16, 5, 5, true);
  fillRectBits(saddleRev, 16, 16, 0, 0, 15, 15, true);
  const saddleGeom = computeAutoTileGeometry(16, 16, saddleWalk, saddleRev, [], {
    respectFogBoundary: false,
  });
  assert.ok(saddleGeom.cornerArcs.length >= 8);
});

test("door slot validation, orphan pruning, symmetry mirroring, and PNG export clamp", () => {
  const gridW = 16;
  const gridH = 16;
  const walkable = createEmptyBitset(gridW, gridH);
  // Two rooms separated by a 1-cell solid wall at x=5: wall cell (5,4) separates walkable (4,4) & (6,4)
  fillRectBits(walkable, gridW, gridH, 2, 2, 4, 6, true);
  fillRectBits(walkable, gridW, gridH, 6, 2, 8, 6, true);
  assert.equal(isValidDoorSlot(gridW, gridH, walkable, 5, 4), "v");
  assert.equal(isValidDoorSlot(gridW, gridH, walkable, 3, 4), null);

  const kept = pruneOrphanDoors(gridW, gridH, walkable, [
    { id: "d-ok", x: 5, y: 4, orientation: "v", state: "closed" },
    { id: "d-bad", x: 3, y: 4, orientation: "v", state: "open" },
  ]);
  assert.deepEqual(
    kept.map((d) => d.id),
    ["d-ok"],
  );

  const sym = expandSymmetricCells(2, 3, 16, 16, true, true);
  assert.equal(sym.length, 4);
  assert.equal(mirrorStampRotation(90, true, false), 270);
  assert.equal(mirrorStampRotation(0, false, true), 180);

  const dims = computeExportDimensions(96, 64, 3);
  assert.ok(dims.width <= 4096 && dims.height <= 4096);
  assert.ok(dims.width >= 3800 && dims.cellSize >= 8);
});

test("redactFloorForPlayer masks dark bits and filters dark/hidden entities", () => {
  const snap = makeFloorSnapshot({
    doors: [
      { id: "d1", x: 3, y: 3, orientation: "h", state: "closed" },
      { id: "d2", x: 12, y: 12, orientation: "h", state: "locked" },
    ],
    stamps: [
      { id: "s1", kind: "elevator", x: 4, y: 4, rotation: 0 },
      { id: "s2", kind: "alarm", x: 12, y: 12, rotation: 0 },
    ],
    labels: [
      { id: "l1", x: 4, y: 4, text: "大厅", size: "md" },
      { id: "l2", x: 12, y: 12, text: "机密", size: "sm" },
    ],
    tokens: [
      {
        id: "t1",
        floorId: "floor-1",
        ownerUserId: "u-2",
        kind: "pc",
        label: "A",
        glyph: "A",
        isHidden: false,
        x: 3.5,
        y: 3.5,
        revision: 1,
      },
      {
        id: "t2",
        floorId: "floor-1",
        ownerUserId: null,
        kind: "threat",
        label: "H",
        glyph: "H",
        isHidden: true,
        x: 4.5,
        y: 4.5,
        revision: 1,
      },
      {
        id: "t3",
        floorId: "floor-1",
        ownerUserId: null,
        kind: "npc",
        label: "D",
        glyph: "D",
        isHidden: false,
        x: 12.5,
        y: 12.5,
        revision: 1,
      },
    ],
  });
  const redacted = redactFloorForPlayer(snap);
  assert.deepEqual(redacted.doors.map((d) => d.id), ["d1"]);
  assert.deepEqual(redacted.stamps.map((s) => s.id), ["s1"]);
  assert.deepEqual(redacted.labels.map((l) => l.id), ["l1"]);
  assert.deepEqual(redacted.tokens.map((t) => t.id), ["t1"]);
});

test("blueprintStore coalesces rapid writes, resets undo on conflict/floor-switch, caps undo at 40, and bounds pings", async () => {
  let clockNow = 10_000;
  let serverFloor1 = makeFloorSnapshot({ id: "floor-1", code: "B1", revision: 1 });
  const serverFloor2 = makeFloorSnapshot({
    id: "floor-2",
    code: "B2",
    revision: 1,
    tokens: [
      {
        id: "tok-1",
        floorId: "floor-2",
        ownerUserId: "u-2",
        kind: "pc",
        label: "PL",
        glyph: "P",
        isHidden: false,
        x: 3.5,
        y: 3.5,
        revision: 1,
      },
    ],
  });
  let saveCalls = 0;
  let forceConflictOnce = false;
  let channelCbs = null;

  const repo = {
    async listCatalog() {
      return {
        catalogRev: 1,
        maps: [
          {
            id: "map-1",
            campaignId: "camp-1",
            title: "掩体",
            sortOrder: 0,
            isUnlocked: true,
          },
        ],
        floorHeaders: [serverFloor1.header, serverFloor2.header],
      };
    },
    async getFloor(floorId) {
      return structuredClone(floorId === "floor-2" ? serverFloor2 : serverFloor1);
    },
    async saveMap() {
      throw new Error("unused");
    },
    async deleteMap() {
      throw new Error("unused");
    },
    async saveFloorMeta() {
      throw new Error("unused");
    },
    async deleteFloor() {
      throw new Error("unused");
    },
    async saveFloorBody(floorId, expectedRevision, body) {
      saveCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (forceConflictOnce) {
        forceConflictOnce = false;
        serverFloor1 = {
          ...serverFloor1,
          header: { ...serverFloor1.header, revision: serverFloor1.header.revision + 1 },
        };
        throw new Error(BLUEPRINT_ERROR_CODES.CONFLICT);
      }
      assert.equal(floorId, "floor-1");
      assert.equal(expectedRevision, serverFloor1.header.revision);
      serverFloor1 = {
        ...serverFloor1,
        ...structuredClone(body),
        header: { ...serverFloor1.header, revision: serverFloor1.header.revision + 1 },
      };
      return { revision: serverFloor1.header.revision, floorRev: saveCalls };
    },
    async saveToken() {
      throw new Error("unused");
    },
    async deleteToken() {
      throw new Error("unused");
    },
    async moveToken() {
      throw new Error("unused");
    },
  };

  const store = createBlueprintStore({
    campaignId: "camp-1",
    repository: repo,
    actor: { id: "u-1", name: "GM", role: "gm" },
    registerDiagnostics: false,
    now: () => clockNow,
    channelFactory: (_campaignId, callbacks) => {
      channelCbs = callbacks;
      callbacks.onStatusChange("SUBSCRIBED");
      return {
        sendTokenDrag() {},
        sendRadarPing() {},
        dispose() {},
      };
    },
  });

  await store.open();
  try {
    assert.equal(store.getSnapshot().activeFloorId, "floor-1");

    // Single-flight coalescing: 3 rapid mutations should coalesce into <= 2 serial RPCs with final state persisted
    const p1 = store.commitFloorBodyEdit((draft) => {
      draft.labels.push({ id: "a", x: 2, y: 2, text: "A", size: "sm" });
      return draft;
    });
    const p2 = store.commitFloorBodyEdit((draft) => {
      draft.labels.push({ id: "b", x: 3, y: 3, text: "B", size: "sm" });
      return draft;
    });
    const p3 = store.commitFloorBodyEdit((draft) => {
      draft.labels.push({ id: "c", x: 4, y: 4, text: "C", size: "sm" });
      return draft;
    });
    await Promise.all([p1, p2, p3]);
    assert.ok(saveCalls <= 2, `expected coalesced writes (<=2), got ${saveCalls}`);
    assert.equal(serverFloor1.labels.length, 3);
    assert.equal(store.getSnapshot().canUndo, true);

    // 40-step undo cap
    const burst = [];
    for (let i = 0; i < 45; i += 1) {
      burst.push(
        store.commitFloorBodyEdit((draft) => {
          draft.labels = [{ id: `step-${i}`, x: 2, y: 2, text: `S${i}`, size: "sm" }];
          return draft;
        }),
      );
    }
    let undoCount = 0;
    while (store.getSnapshot().canUndo) {
      burst.push(store.undo());
      undoCount += 1;
    }
    assert.equal(undoCount, 40);
    await Promise.all(burst);

    // Conflict reloads latest server revision and clears undo/redo stack
    forceConflictOnce = true;
    await store.commitFloorBodyEdit((draft) => {
      draft.labels.push({ id: "conflict-item", x: 5, y: 5, text: "X", size: "sm" });
      return draft;
    });
    assert.equal(store.getSnapshot().canUndo, false);
    assert.equal(store.getSnapshot().canRedo, false);
    assert.match(store.getSnapshot().notice, /并发修改/);
    assert.equal(store.getSnapshot().floor?.header.revision, serverFloor1.header.revision);

    // Switching floor clears undo stack
    await store.commitFloorBodyEdit((draft) => {
      draft.labels.push({ id: "before-switch", x: 2, y: 2, text: "Y", size: "sm" });
      return draft;
    });
    assert.equal(store.getSnapshot().canUndo, true);
    await store.loadFloor("floor-2");
    assert.equal(store.getSnapshot().canUndo, false);

    // Radar ping cap (8 max) and 1.5s drag preview grace period
    for (let i = 0; i < 12; i += 1) {
      channelCbs.onRadarPing({
        floorId: "floor-2",
        x: 2 + i * 0.1,
        y: 2,
        senderId: "u-2",
        senderName: "PL",
        createdAt: clockNow + i,
      });
    }
    assert.equal(store.getSnapshot().pings.length, 8);

    channelCbs.onTokenDrag({
      floorId: "floor-2",
      tokenId: "unknown-tok",
      x: 4.5,
      y: 4.5,
      senderId: "u-2",
      seq: 1,
    });
    assert.equal(store.getSnapshot().dragPreviews["unknown-tok"], undefined);

    channelCbs.onTokenDrag({
      floorId: "floor-2",
      tokenId: "tok-1",
      x: 4.5,
      y: 4.5,
      senderId: "u-2",
      seq: 2,
    });
    assert.ok(store.getSnapshot().dragPreviews["tok-1"]);
    assert.equal(store.getSnapshot().dragPreviews["tok-1"].expiresAt, clockNow + 1500);
  } finally {
    store.dispose();
  }
});

test("createSupabaseBlueprintRepository converts PGRST202 into MIGRATION_REQUIRED and records diagnostics", async () => {
  const repo = createSupabaseBlueprintRepository("camp-1", async () => {
    const err = new Error("Could not find the function public.list_blueprint_catalog");
    err.code = "PGRST202";
    throw err;
  });
  await assert.rejects(
    () => repo.listCatalog(),
    (err) => {
      assert.equal(err.code, BLUEPRINT_ERROR_CODES.MIGRATION_REQUIRED);
      assert.equal(err.rpcName, "list_blueprint_catalog");
      return true;
    },
  );
  const diag = readRegisteredDiagnostics();
  assert.equal(diag.lastRpcError?.code, BLUEPRINT_ERROR_CODES.MIGRATION_REQUIRED);
  assert.equal(diag.lastRpcError?.rpcName, "list_blueprint_catalog");
});

test("createLocalBlueprintRepository surfaces STORAGE_QUOTA_EXCEEDED on QuotaExceededError", async () => {
  const backing = new Map();
  let failWrites = false;
  const mockStorage = {
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    key(index) {
      return Array.from(backing.keys())[index] ?? null;
    },
    getItem(k) {
      return backing.has(k) ? backing.get(k) : null;
    },
    removeItem(k) {
      backing.delete(k);
    },
    setItem(k, v) {
      if (failWrites) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      backing.set(k, String(v));
    },
  };

  const repo = createLocalBlueprintRepository("demo-camp", "demo-gm", mockStorage);
  const catalog = await repo.listCatalog();
  assert.ok(catalog.maps.length >= 1);
  assert.ok(catalog.floorHeaders.length >= 2);

  failWrites = true;
  await assert.rejects(
    () =>
      repo.saveMap({
        title: "新蓝图",
        sortOrder: 1,
        isUnlocked: true,
      }),
    /STORAGE_QUOTA_EXCEEDED/,
  );
});
