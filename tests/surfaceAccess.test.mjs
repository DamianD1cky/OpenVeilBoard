import test from "node:test";
import assert from "node:assert/strict";
import {
  extractCampaignSurfaceMode,
  isMissingSurfaceModeColumnError,
  queryWithSurfaceModeFallback,
} from "../src/features/access/domain/surfaceAccess.ts";
import {
  MAX_ACTIVE_GM_ROOMS,
  buildExitDemoUrl,
  buildLocalDemoUrl,
  getAccessErrorMessage,
} from "../src/features/access/domain/account.ts";
import { createBoardStore } from "../src/domain/boardStore.ts";
import { defaultCampaignClock } from "../src/features/campaign/domain/campaignClock.ts";
import { defaultRoomMusic } from "../src/features/audio/roomMusic.ts";
import {
  DEFAULT_SURFACE_THEME,
  DEFAULT_TERMINAL_THEME,
  loadThemeForRoomSurfaceMode,
  resolveSurfaceTheme,
  saveScopedSurfaceTheme,
} from "../src/scene/surfacePresets.js";

function installMemoryStorage() {
  const map = new Map();
  const storage = {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
  globalThis.localStorage = storage;
  return map;
}

test("extractCampaignSurfaceMode parses object, array, null, and unknown values", () => {
  assert.equal(
    extractCampaignSurfaceMode({ campaign_settings: { surface_mode: "terminal" } }),
    "terminal",
  );
  assert.equal(
    extractCampaignSurfaceMode({ campaign_settings: [{ surface_mode: "terminal" }] }),
    "terminal",
  );
  assert.equal(
    extractCampaignSurfaceMode({ campaign_settings: { surface_mode: "physical" } }),
    "physical",
  );
  assert.equal(extractCampaignSurfaceMode({ campaign_settings: null }), "physical");
  assert.equal(extractCampaignSurfaceMode({}), "physical");
  assert.equal(
    extractCampaignSurfaceMode({ campaign_settings: { surface_mode: "bogus" } }),
    "physical",
  );
});

test("queryWithSurfaceModeFallback falls back only on missing surface_mode column (42703)", async () => {
  let fallbackWarned = false;
  const res = await queryWithSurfaceModeFallback(
    async () => ({
      data: null,
      error: { code: "42703", message: 'column campaign_settings.surface_mode does not exist' },
    }),
    async () => ({
      data: [{ campaign_id: "c-1", campaign: { name: "Legacy Room" } }],
      error: null,
    }),
    () => {
      fallbackWarned = true;
    },
  );
  assert.equal(res.usedFallback, true);
  assert.equal(fallbackWarned, true);
  assert.equal(res.data.length, 1);

  assert.equal(
    isMissingSurfaceModeColumnError({ code: "42501", message: "permission denied" }),
    false,
  );
  await assert.rejects(
    queryWithSurfaceModeFallback(
      async () => ({
        data: null,
        error: { code: "42501", message: "permission denied" },
      }),
      async () => ({ data: [], error: null }),
    ),
    (err) => err?.code === "42501",
  );
});

test("boardStore.setSurfaceMode enforces GM role and applies realtime onSurfaceModeChange", async () => {
  let subscribedHooks = null;
  const savedModes = [];
  const repo = {
    async load() {
      return {
        notes: [],
        edges: [],
        clock: defaultCampaignClock(),
        music: defaultRoomMusic(),
        surfaceMode: "physical",
        members: [
          { userId: "gm-1", name: "GM", role: "gm" },
          { userId: "pl-1", name: "PL", role: "player" },
        ],
      };
    },
    async create(note) {
      return note;
    },
    async save(note) {
      return note;
    },
    async remove() {},
    async saveEdge(edge) {
      return edge;
    },
    async removeEdge() {},
    async saveClock(clock) {
      return clock;
    },
    async setSurfaceMode(mode) {
      savedModes.push(mode);
      return mode;
    },
    async roll() {
      throw new Error("unused");
    },
    subscribe(_onChange, _onRoll, hooks) {
      subscribedHooks = hooks;
      return () => {};
    },
    async imageUrl(path) {
      return path;
    },
    async comment() {
      throw new Error("unused");
    },
    async upload() {
      return "";
    },
  };

  const playerStore = createBoardStore(repo, "room-1", {
    id: "pl-1",
    name: "PL",
    role: "player",
  });
  await playerStore.refresh();
  await assert.rejects(
    playerStore.setSurfaceMode("terminal"),
    /CAMPAIGN_ROLE_REQUIRED/,
  );
  assert.deepEqual(savedModes, []);

  subscribedHooks?.onSurfaceModeChange?.("terminal");
  assert.equal(playerStore.getSnapshot().surfaceMode, "terminal");
  playerStore.dispose();

  const gmStore = createBoardStore(repo, "room-1", {
    id: "gm-1",
    name: "GM",
    role: "gm",
  });
  await gmStore.refresh();
  const next = await gmStore.setSurfaceMode("terminal");
  assert.equal(next, "terminal");
  assert.equal(gmStore.getSnapshot().surfaceMode, "terminal");
  assert.deepEqual(savedModes, ["terminal"]);
  gmStore.dispose();
});

test("saveScopedSurfaceTheme isolates per-room preferences without polluting LAST_SURFACE_KEY", () => {
  const map = installMemoryStorage();
  map.set("veilboard:surface:last", JSON.stringify(DEFAULT_SURFACE_THEME));
  map.set("veilboard:view-mode:last", "physical");

  const amberTerminal = {
    presetId: "amber_terminal",
    framePreset: "blue_metal_plate",
    trayPreset: "crt_phosphor_amber",
  };
  saveScopedSurfaceTheme("room-term", "terminal", amberTerminal);

  assert.equal(
    map.get("veilboard:surface:last"),
    JSON.stringify(DEFAULT_SURFACE_THEME),
    "LAST_SURFACE_KEY must remain untouched",
  );
  assert.equal(
    map.get("veilboard:view-mode:last"),
    "physical",
    "LAST_VIEW_MODE_KEY must remain untouched",
  );

  const loadedTerm = loadThemeForRoomSurfaceMode("room-term", "terminal");
  assert.equal(loadedTerm.trayPreset, "crt_phosphor_amber");
  assert.equal(resolveSurfaceTheme(loadedTerm).shellKind, "terminal2d");

  const loadedPhys = loadThemeForRoomSurfaceMode("room-phys", "physical");
  assert.equal(resolveSurfaceTheme(loadedPhys).shellKind, "counter3d");

  // Mismatched theme writes are ignored
  saveScopedSurfaceTheme("room-phys", "physical", DEFAULT_TERMINAL_THEME);
  assert.equal(
    resolveSurfaceTheme(loadThemeForRoomSurfaceMode("room-phys", "physical")).shellKind,
    "counter3d",
  );

  // Terminal rooms reject physical saves
  saveScopedSurfaceTheme("room-term", "terminal", DEFAULT_SURFACE_THEME);
  assert.equal(
    loadThemeForRoomSurfaceMode("room-term", "terminal").trayPreset,
    "crt_phosphor_amber",
  );
});

test("boardStore.setNoteScale enforces GM role, rolls back on error, and applies realtime onNoteScaleChange", async () => {
  let subscribedHooks = null;
  const savedScales = [];
  let failNext = false;
  const repo = {
    async load() {
      return {
        notes: [],
        edges: [],
        clock: defaultCampaignClock(),
        music: defaultRoomMusic(),
        surfaceMode: "physical",
        noteScale: 1,
        members: [
          { userId: "gm-1", name: "GM", role: "gm" },
          { userId: "pl-1", name: "PL", role: "player" },
        ],
      };
    },
    async create(note) {
      return note;
    },
    async save(note) {
      return note;
    },
    async remove() {},
    async saveEdge(edge) {
      return edge;
    },
    async removeEdge() {},
    async saveClock(clock) {
      return clock;
    },
    async setNoteScale(scale) {
      if (failNext) {
        failNext = false;
        throw new Error("INVALID_NOTE_SCALE");
      }
      savedScales.push(scale);
      return scale;
    },
    async roll() {
      throw new Error("unused");
    },
    subscribe(_onChange, _onRoll, hooks) {
      subscribedHooks = hooks;
      return () => {};
    },
    async imageUrl(path) {
      return path;
    },
    async comment() {
      throw new Error("unused");
    },
    async upload() {
      return "";
    },
  };

  const playerStore = createBoardStore(repo, "room-1", {
    id: "pl-1",
    name: "PL",
    role: "player",
  });
  await playerStore.refresh();
  assert.equal(playerStore.getSnapshot().noteScale, 1);
  await assert.rejects(
    playerStore.setNoteScale(0.62),
    /CAMPAIGN_ROLE_REQUIRED/,
  );
  assert.deepEqual(savedScales, []);
  assert.equal(playerStore.getSnapshot().noteScale, 1);

  subscribedHooks?.onNoteScaleChange?.(0.78);
  assert.equal(playerStore.getSnapshot().noteScale, 0.78);
  playerStore.dispose();

  const gmStore = createBoardStore(repo, "room-1", {
    id: "gm-1",
    name: "GM",
    role: "gm",
  });
  await gmStore.refresh();
  const next = await gmStore.setNoteScale(0.62);
  assert.equal(next, 0.62);
  assert.equal(gmStore.getSnapshot().noteScale, 0.62);
  assert.deepEqual(savedScales, [0.62]);

  failNext = true;
  await assert.rejects(gmStore.setNoteScale(1.15), /INVALID_NOTE_SCALE/);
  assert.equal(gmStore.getSnapshot().noteScale, 0.62);
  assert.match(gmStore.getSnapshot().error, /无效的台面便签缩放比例/);
  gmStore.dispose();
});

test("room quota error mapping and local demo URL helpers", () => {
  assert.equal(MAX_ACTIVE_GM_ROOMS, 3);
  assert.match(
    getAccessErrorMessage(new Error("CAMPAIGN_LIMIT_REACHED")),
    /最多同时持有 3 个进行中的房间/,
  );
  assert.match(
    getAccessErrorMessage(new Error("GM_ACCESS_REVOKED")),
    /建房权限已被管理员停用/,
  );
  assert.equal(
    buildLocalDemoUrl("https://veilboard.damiandicky.site/archive?foo=1#hash"),
    "/?foo=1&demo=1",
  );
  assert.equal(
    buildExitDemoUrl("https://veilboard.damiandicky.site/?foo=1&demo=1"),
    "/?foo=1",
  );
  assert.equal(
    buildExitDemoUrl("https://veilboard.damiandicky.site/?demo=1"),
    "/",
  );
});
