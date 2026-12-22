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
import {
  PROCEDURAL_TEMPLATES,
  generateProceduralFloors,
} from "../src/features/terminal-blueprint/proceduralGenerator.ts";
import {
  computeCameraMatrices,
  createDefaultHoloCamera,
  decodeHoloFloor,
  projectPoint3D,
  screenToHorizontalPlane,
} from "../src/features/terminal-blueprint/holo3dEngine.ts";
import {
  SOLID_FLOOR_SPACING,
  buildSolidFloorLayout,
  computeVerticalShaftLinks,
  greedyMeshGrid,
} from "../src/features/terminal-blueprint/solid3dMeshBuilder.ts";
import {
  buildVisibleNotePinMap,
  canViewerSeeNotePin,
  extractNotePreviewSnippet,
} from "../src/features/terminal-blueprint/notePinUtils.ts";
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

test("proceduralGenerator produces deterministic, valid doors/stamps/labels for all 4 templates", () => {
  assert.equal(PROCEDURAL_TEMPLATES.length, 4);

  for (const tpl of PROCEDURAL_TEMPLATES) {
    const opts = {
      template: tpl.id,
      gridW: 48,
      gridH: 32,
      seed: `SEED-${tpl.code}-42`,
      density: "medium",
      symmetric: tpl.defaultSymmetric,
      includeDoors: true,
      includeStamps: true,
      includeLabels: true,
      revealMode: "all",
    };
    const runA = generateProceduralFloors(opts);
    const runB = generateProceduralFloors(opts);
    assert.equal(runA.length, tpl.multiFloor ? 3 : 1);
    assert.deepEqual(runA, runB, `template ${tpl.id} must be deterministic`);

    for (const floor of runA) {
      const walk = decodeBitsetBase64(
        floor.body.walkableBitsB64,
        floor.gridW,
        floor.gridH,
      );
      const rev = decodeBitsetBase64(
        floor.body.revealedBitsB64,
        floor.gridW,
        floor.gridH,
      );
      let walkCount = 0;
      for (let y = 0; y < floor.gridH; y += 1) {
        for (let x = 0; x < floor.gridW; x += 1) {
          walkCount += getGridBit(walk, floor.gridW, floor.gridH, x, y);
        }
      }
      assert.ok(walkCount > 40, `${tpl.id} should carve substantial walkable space`);
      assert.equal(getGridBit(rev, floor.gridW, floor.gridH, 0, 0), 1);

      for (const door of floor.body.doors) {
        assert.equal(
          isValidDoorSlot(floor.gridW, floor.gridH, walk, door.x, door.y),
          door.orientation,
          `${tpl.id} door (${door.x},${door.y}) must sit in a valid 1-cell wall slot`,
        );
      }
      for (const stamp of floor.body.stamps) {
        assert.equal(
          getGridBit(walk, floor.gridW, floor.gridH, stamp.x, stamp.y),
          1,
          `${tpl.id} stamp (${stamp.x},${stamp.y}) must sit on walkable cell`,
        );
      }
      for (const label of floor.body.labels) {
        assert.equal(
          getGridBit(walk, floor.gridW, floor.gridH, label.x, label.y),
          1,
          `${tpl.id} label (${label.x},${label.y}) must sit on walkable cell`,
        );
      }
    }

    if (tpl.id === "complex") {
      const shafts = runA[0].shaftCells;
      assert.ok(shafts.length >= 2);
      for (const shaft of shafts) {
        for (const floor of runA) {
          const walk = decodeBitsetBase64(
            floor.body.walkableBitsB64,
            floor.gridW,
            floor.gridH,
          );
          assert.equal(
            getGridBit(walk, floor.gridW, floor.gridH, shaft.x, shaft.y),
            1,
          );
          assert.ok(
            floor.body.stamps.some(
              (s) =>
                s.kind === shaft.kind && s.x === shaft.x && s.y === shaft.y,
            ),
            `complex floor ${floor.code} must align ${shaft.kind} shaft at (${shaft.x},${shaft.y})`,
          );
        }
      }
    }
  }
});

test("holo3dEngine round-trips 3D projection to floor plane and enforces PL fog secrecy", () => {
  const cam = createDefaultHoloCamera(48, 32);
  const m = computeCameraMatrices(cam, 1200, 720);
  const p = projectPoint3D({ x: 19.5, y: 0, z: 12.5 }, m);
  assert.equal(p.visible, true);
  const unproj = screenToHorizontalPlane(p.x, p.y, 0, m);
  assert.ok(unproj);
  assert.ok(Math.abs(unproj.x - 19.5) < 1e-4);
  assert.ok(Math.abs(unproj.z - 12.5) < 1e-4);

  // Build a floor with a revealed room on the left and a hidden room on the right
  const snap = makeFloorSnapshot({ gridW: 20, gridH: 12 });
  const walk = createEmptyBitset(20, 12);
  const rev = createEmptyBitset(20, 12);
  fillRectBits(walk, 20, 12, 2, 2, 8, 9, 1);
  fillRectBits(walk, 20, 12, 12, 2, 17, 9, 1);
  fillRectBits(rev, 20, 12, 1, 1, 7, 10, 1);
  snap.walkableBitsB64 = encodeBitsetBase64(walk, 20, 12);
  snap.revealedBitsB64 = encodeBitsetBase64(rev, 20, 12);

  const plDecoded = decodeHoloFloor(snap, true);
  // Unrevealed cell (8, 5) and hidden room (14, 5) must emit zero walkable or wall geometry
  assert.equal(plDecoded.cellKind[5 * 20 + 8], 0);
  assert.equal(plDecoded.cellKind[5 * 20 + 14], 0);
  assert.ok(
    plDecoded.fogEdges.some((e) => e.x1 === 8 && e.x2 === 8),
    "must emit dashed fog cutoff edge at x=8 boundary",
  );
});

test("solid3dMeshBuilder greedy-meshes rectangles without overlap and enforces PL fog secrecy", () => {
  // 6x4 L-shaped block of targetKind=1
  const gridW = 6;
  const gridH = 4;
  const grid = new Uint8Array(gridW * gridH);
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 3; x += 1) grid[y * gridW + x] = 1;
  }
  for (let y = 2; y < 4; y += 1) {
    for (let x = 3; x < 6; x += 1) grid[y * gridW + x] = 1;
  }
  const rects = greedyMeshGrid(gridW, gridH, grid, 1);
  assert.ok(rects.length <= 3, `expected <= 3 merged rects, got ${rects.length}`);

  // Exact coverage & zero overlap check
  const covered = new Uint8Array(gridW * gridH);
  for (const r of rects) {
    for (let dy = 0; dy < r.h; dy += 1) {
      for (let dx = 0; dx < r.w; dx += 1) {
        const idx = (r.y + dy) * gridW + (r.x + dx);
        assert.equal(grid[idx], 1, "merged rect must only cover targetKind cells");
        assert.equal(covered[idx], 0, "merged rects must not overlap");
        covered[idx] = 1;
      }
    }
  }
  for (let i = 0; i < grid.length; i += 1) {
    assert.equal(covered[i], grid[i], "merged rects must cover all targetKind cells");
  }

  // Strict PL fog secrecy on buildSolidFloorLayout
  const snap = makeFloorSnapshot({ gridW: 20, gridH: 12 });
  const walk = createEmptyBitset(20, 12);
  const rev = createEmptyBitset(20, 12);
  fillRectBits(walk, 20, 12, 2, 2, 7, 9, 1);
  fillRectBits(walk, 20, 12, 12, 2, 17, 9, 1);
  fillRectBits(rev, 20, 12, 1, 1, 8, 10, 1);
  snap.walkableBitsB64 = encodeBitsetBase64(walk, 20, 12);
  snap.revealedBitsB64 = encodeBitsetBase64(rev, 20, 12);
  snap.stamps = [
    { id: "st-vis", kind: "generator", x: 4, y: 4, rotation: 0 },
    { id: "st-hid", kind: "alarm", x: 14, y: 4, rotation: 0 },
  ];
  snap.labels = [
    { id: "lb-vis", text: "大厅", x: 4, y: 6, size: "md" },
    { id: "lb-hid", text: "密室", x: 14, y: 6, size: "md" },
  ];
  snap.tokens = [
    { id: "tk-vis", floorId: snap.header.id, ownerUserId: "u1", kind: "pc", label: "P1", glyph: "A", isHidden: false, x: 4.5, y: 5.5, revision: 1 },
    { id: "tk-gm-hid", floorId: snap.header.id, ownerUserId: null, kind: "threat", label: "暗怪", glyph: "X", isHidden: true, x: 5.5, y: 5.5, revision: 1 },
    { id: "tk-fog", floorId: snap.header.id, ownerUserId: null, kind: "npc", label: "暗室NPC", glyph: "N", isHidden: false, x: 14.5, y: 5.5, revision: 1 },
  ];

  const plLayout = buildSolidFloorLayout(snap, true);
  assert.equal(plLayout.walkableDim.length, 0);
  assert.equal(plLayout.wallsDim.length, 0);
  assert.deepEqual(plLayout.stamps.map((s) => s.id), ["st-vis"]);
  assert.deepEqual(plLayout.labels.map((l) => l.id), ["lb-vis"]);
  assert.deepEqual(plLayout.tokens.map((t) => t.id), ["tk-vis"]);

  const gmLayout = buildSolidFloorLayout(snap, false);
  assert.ok(gmLayout.walkableDim.length > 0, "GM view must show unrevealed floor geometry");
  assert.equal(gmLayout.tokens.length, 3, "GM view must show all tokens including hidden ones");

  // Multi-floor vertical shaft linking
  const complexFloors = generateProceduralFloors({
    template: "complex",
    seed: "1984",
    gridW: 48,
    gridH: 32,
    density: "medium",
    symmetric: false,
    includeDoors: true,
    includeStamps: true,
    includeLabels: true,
    revealMode: "all",
  });
  const floorsWithY = complexFloors.map((f, idx) => {
    const fs = makeFloorSnapshot({ id: `f-${idx}`, code: f.code, title: f.title, gridW: f.gridW, gridH: f.gridH });
    fs.walkableBitsB64 = f.body.walkableBitsB64;
    fs.revealedBitsB64 = f.body.revealedBitsB64;
    fs.doors = f.body.doors;
    fs.stamps = f.body.stamps;
    fs.labels = f.body.labels;
    return {
      layout: buildSolidFloorLayout(fs, false),
      baseY: -idx * SOLID_FLOOR_SPACING,
    };
  });
  const links = computeVerticalShaftLinks(floorsWithY);
  assert.ok(links.length >= 2, `expected aligned vertical shaft links across complex floors, got ${links.length}`);
  for (const link of links) {
    assert.ok(link.upperY > link.lowerY, "shaft link upperY must be strictly above lowerY");
  }
});

test("note pin utils enforce secret/preview permissions, extract clean snippets, and split 3D pins under fog", () => {
  const publicNote = {
    id: "n-pub",
    title: "气闸室日志",
    body: "## 凌晨三点\n- [x] **门锁被撬**\n- [ ] 检查 ==备用电源== [记录](https://example.com)",
    capabilities: [],
    archivedAt: null,
    imageUrl: null,
  };
  const secretNote = {
    id: "n-sec",
    title: "内鬼名单",
    body: "仅守秘人可见的暗线情报",
    capabilities: [{ id: "c1", type: "secret", enabled: true, data: { scope: "gm" } }],
    archivedAt: null,
    imageUrl: null,
  };
  const noteMap = new Map([
    [publicNote.id, publicNote],
    [secretNote.id, secretNote],
  ]);

  const pubPin = { id: "p1", text: "气闸室日志", x: 5.5, y: 5.5, size: "sm", noteId: "n-pub" };
  const secPin = { id: "p2", text: "内鬼名单", x: 6.5, y: 5.5, size: "sm", noteId: "n-sec" };
  const deadPin = { id: "p3", text: "已删档案", x: 7.5, y: 5.5, size: "sm", noteId: "n-missing" };

  // GM sees all pins including secret & missing; PL & GM previewAsPlayer see only public
  assert.equal(canViewerSeeNotePin(secPin, noteMap, "u-gm", "gm", false), true);
  assert.equal(canViewerSeeNotePin(deadPin, noteMap, "u-gm", "gm", false), true);
  assert.equal(canViewerSeeNotePin(secPin, noteMap, "u-gm", "gm", true), false);
  assert.equal(canViewerSeeNotePin(secPin, noteMap, "u-pl", "player", false), false);
  assert.equal(canViewerSeeNotePin(deadPin, noteMap, "u-pl", "player", false), false);
  assert.equal(canViewerSeeNotePin(pubPin, noteMap, "u-pl", "player", false), true);

  const gmPins = buildVisibleNotePinMap([pubPin, secPin, deadPin], noteMap, "u-gm", "gm", false);
  assert.equal(gmPins.size, 3);
  assert.equal(gmPins.get("p2")?.status, "secret");
  assert.equal(gmPins.get("p3")?.status, "missing");

  const plPins = buildVisibleNotePinMap([pubPin, secPin, deadPin], noteMap, "u-pl", "player", false);
  assert.deepEqual(Array.from(plPins.keys()), ["p1"]);

  const snippet = extractNotePreviewSnippet(publicNote.body, 80);
  assert.ok(snippet.includes("☑ 门锁被撬"));
  assert.ok(snippet.includes("☐ 检查 备用电源 记录"));
  assert.ok(!snippet.includes("**") && !snippet.includes("=="));

  // solid3dMeshBuilder separates notePins from plain labels and respects fog on fractional coordinates
  const snap = makeFloorSnapshot({ gridW: 20, gridH: 14 });
  const walk = createEmptyBitset(20, 14);
  const rev = createEmptyBitset(20, 14);
  fillRectBits(walk, 20, 14, 2, 2, 16, 10, 1);
  fillRectBits(rev, 20, 14, 2, 2, 9, 10, 1);
  snap.walkableBitsB64 = encodeBitsetBase64(walk, 20, 14);
  snap.revealedBitsB64 = encodeBitsetBase64(rev, 20, 14);
  snap.labels = [
    { id: "lb-room", text: "大厅", x: 5, y: 5, size: "sm" },
    pubPin,
    { id: "p-fog", text: "暗区线索", x: 13.5, y: 5.5, size: "sm", noteId: "n-pub" },
  ];

  const plLayout = buildSolidFloorLayout(snap, true);
  assert.deepEqual(plLayout.labels.map((l) => l.id), ["lb-room"]);
  assert.deepEqual(plLayout.notePins.map((p) => p.id), ["p1"]);

  const gmLayout = buildSolidFloorLayout(snap, false);
  assert.deepEqual(gmLayout.notePins.map((p) => p.id), ["p1", "p-fog"]);
});
