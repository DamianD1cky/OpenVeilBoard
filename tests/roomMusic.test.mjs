import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_CUSTOM_MUSIC_TRACKS,
  cleanTrackTitle,
  defaultRoomMusic,
  normalizeRoomMusic,
  resolveActiveTrackLabel,
  resolveAudioFileMeta,
  serializeRoomMusic,
} from "../src/features/audio/roomMusic.ts";
import { resolveTrayInk } from "../src/scene/surfacePresets.js";
import { AUDIO_TRACKS } from "../src/features/audio/audioCatalog.js";

test("room music normalizes defaults, tracks, and active fallback safely", () => {
  const def = defaultRoomMusic();
  assert.equal(def.activeTrackId, "");
  assert.equal(def.playing, false);
  assert.equal(def.loop, true);
  assert.deepEqual(def.tracks, []);

  const normalized = normalizeRoomMusic({
    activeTrackId: "non-existent-id",
    playing: false,
    loop: false,
    tracks: [
      { id: "c1", name: "酒馆弦乐", path: "camp/audio-1.mp3", url: "https://signed.example/1" },
      { id: "c1", name: "重复应忽略", path: "camp/audio-dup.mp3" },
      { id: "", name: "无效", path: "camp/audio-bad.mp3" },
    ],
  });
  assert.equal(normalized.activeTrackId, "");
  assert.equal(normalized.playing, false);
  assert.equal(normalized.loop, false);
  assert.equal(normalized.tracks.length, 1);

  const serialized = serializeRoomMusic({
    ...normalized,
    activeTrackId: "c1",
  });
  assert.equal(serialized.activeTrackId, "c1");
  assert.equal("url" in serialized.tracks[0], false);
  assert.equal(
    resolveActiveTrackLabel({ ...normalized, activeTrackId: "c1" }),
    "酒馆弦乐",
  );
  assert.equal(MAX_CUSTOM_MUSIC_TRACKS, 12);
});

test("removed ambient tracks normalize old rooms to silence without losing uploads", () => {
  for (const activeTrackId of [
    "ambient.home",
    "ambient.work",
    "ambient.lab",
    "unknown",
    "",
  ]) {
    const music = normalizeRoomMusic({
      activeTrackId,
      playing: true,
      loop: false,
      tracks: [{ id: "custom-1", name: "雨夜", path: "camp/rain.mp3" }],
    });
    assert.equal(music.activeTrackId, "");
    assert.equal(music.playing, false);
    assert.equal(music.loop, false);
    assert.equal(music.tracks.length, 1);
    assert.equal(resolveActiveTrackLabel(music), "无曲目");
    assert.equal(serializeRoomMusic(music).activeTrackId, "");
  }
  assert.equal(
    Object.values(AUDIO_TRACKS).some((track) => track.kind === "ambient"),
    false,
  );
  assert.ok(AUDIO_TRACKS["ui.select"]);
  assert.ok(AUDIO_TRACKS["camera.shutter"]);
});

test("custom music keeps selection, playback, and loop settings", () => {
  for (const playing of [true, false]) {
    const music = normalizeRoomMusic({
      activeTrackId: "custom-1",
      playing,
      loop: false,
      tracks: [{ id: "custom-1", name: "雨夜", path: "camp/rain.mp3" }],
    });
    assert.equal(music.activeTrackId, "custom-1");
    assert.equal(music.playing, playing);
    assert.equal(music.loop, false);
    assert.equal(resolveActiveTrackLabel(music), "雨夜");
    assert.deepEqual(normalizeRoomMusic(serializeRoomMusic(music)), music);
  }
  assert.equal(normalizeRoomMusic({ playing: true }).playing, false);
  assert.deepEqual(normalizeRoomMusic(null), defaultRoomMusic());
});

test("audio file validator accepts supported formats and rejects oversized or invalid files", () => {
  assert.deepEqual(
    resolveAudioFileMeta({ name: "rain.mp3", type: "audio/mpeg", size: 1024 * 500 }),
    { extension: "mp3", mimeType: "audio/mpeg" },
  );
  assert.deepEqual(
    resolveAudioFileMeta({ name: "tavern.M4A", type: "", size: 1024 }),
    { extension: "m4a", mimeType: "audio/mp4" },
  );
  assert.equal(cleanTrackTitle("  01_雨夜酒馆.mp3 "), "01_雨夜酒馆");
  assert.throws(
    () => resolveAudioFileMeta({ name: "note.pdf", type: "application/pdf", size: 100 }),
    /MP3/,
  );
  assert.throws(
    () => resolveAudioFileMeta({ name: "huge.mp3", type: "audio/mpeg", size: 25 * 1024 * 1024 }),
    /20 MB/,
  );
});

test("resolveTrayInk adapts burlap, slate linen, and crimson velvet contrast", () => {
  const hessian = resolveTrayInk({ trayPreset: "hessian_380" });
  assert.equal(hessian.isDark, true);
  assert.equal(hessian.stampInk, "#fff8e8");
  assert.ok(hessian.stampShadow.includes("rgba("));

  const velvet = resolveTrayInk({ trayPreset: "velour_velvet" });
  assert.equal(velvet.dangerInk, "#ffd88a");

  const linen = resolveTrayInk({ trayPreset: "rough_linen" });
  assert.equal(linen.stampInk, "#f7fbff");

  const crtGreen = resolveTrayInk({ presetId: "nostromo_crt" });
  assert.equal(crtGreen.terminalMode, "green");
  assert.equal(crtGreen.stampInk, "#3dff7f");
  assert.equal(crtGreen.terminalPalette.bg, "#030a05");

  const crtAmber = resolveTrayInk({ presetId: "amber_terminal" });
  assert.equal(crtAmber.terminalMode, "amber");
  assert.equal(crtAmber.stampInk, "#ffb53b");

  const crtIce = resolveTrayInk({ presetId: "orbital_ice_crt" });
  assert.equal(crtIce.terminalMode, "ice");
  assert.equal(crtIce.stampInk, "#62d8ff");
});
