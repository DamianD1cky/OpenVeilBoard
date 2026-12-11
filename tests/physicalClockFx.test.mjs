import test from "node:test";
import assert from "node:assert/strict";
import {
  PHYSICAL_CLOCK_PRESETS,
  computeCardPhysicalMotion,
  computePhysicalAtmosphereFrame,
  normalizePhysicalOverridePreset,
  normalizePhysicalPreset,
  resolveEffectivePhysicalPreset,
  resolvePhysicalTargetLevel,
} from "../src/scene/physicalClockFx.ts";

const baseClock = {
  key: "n1:c1",
  noteId: "n1",
  capId: "c1",
  noteTitle: "港口迷雾",
  name: "风暴逼近",
  segments: 6,
  value: 0,
  consequence: "码头断电，通讯中断",
  primary: true,
  glitch: true,
  atmosphere: "storm",
};

test("physical clock presets expose 4 distinct selectable themes with normalization", () => {
  assert.equal(PHYSICAL_CLOCK_PRESETS.length, 4);
  assert.deepEqual(
    PHYSICAL_CLOCK_PRESETS.map((p) => p.id),
    ["storm", "ember", "void", "quake"],
  );
  assert.equal(normalizePhysicalPreset("ember"), "ember");
  assert.equal(normalizePhysicalPreset("invalid"), "storm");
  assert.equal(normalizePhysicalOverridePreset("auto"), "auto");
  assert.equal(normalizePhysicalOverridePreset("void"), "void");
  assert.equal(normalizePhysicalOverridePreset("unknown"), "auto");
});

test("resolveEffectivePhysicalPreset honors local override over per-clock atmosphere", () => {
  assert.equal(resolveEffectivePhysicalPreset("ember", "auto"), "ember");
  assert.equal(resolveEffectivePhysicalPreset("ember", "void"), "void");
  assert.equal(resolveEffectivePhysicalPreset(undefined, "auto"), "storm");
  assert.equal(resolveEffectivePhysicalPreset("quake", "invalid"), "quake");
});

test("resolvePhysicalTargetLevel starts perceptibly on segment 1, sustains climax, and calms smoothly", () => {
  const zero = resolvePhysicalTargetLevel({ ...baseClock, value: 0 }, "active");
  const one = resolvePhysicalTargetLevel({ ...baseClock, value: 1 }, "active");
  const mid = resolvePhysicalTargetLevel({ ...baseClock, value: 3 }, "active");
  const crit = resolvePhysicalTargetLevel({ ...baseClock, value: 5 }, "active");
  const panic = resolvePhysicalTargetLevel({ ...baseClock, value: 6 }, "panicking");
  const calmStart = resolvePhysicalTargetLevel({ ...baseClock, value: 6 }, "calming", 0);
  const calmMid = resolvePhysicalTargetLevel({ ...baseClock, value: 6 }, "calming", 0.5);
  const calmEnd = resolvePhysicalTargetLevel({ ...baseClock, value: 6 }, "calming", 1);
  const silent = resolvePhysicalTargetLevel({ ...baseClock, value: 5, glitch: false }, "active");
  const disabled = resolvePhysicalTargetLevel({ ...baseClock, value: 5 }, "active", 0, false);

  assert.equal(zero.targetLevel, 0);
  assert.ok(one.targetLevel >= 0.35, `expected segment 1 targetLevel >= 0.35, got ${one.targetLevel}`);
  assert.ok(mid.targetLevel > one.targetLevel);
  assert.ok(crit.targetLevel > mid.targetLevel);
  assert.ok(panic.targetLevel > crit.targetLevel);
  assert.equal(calmStart.targetLevel, panic.targetLevel);
  assert.ok(calmMid.targetLevel < calmStart.targetLevel && calmMid.targetLevel > calmEnd.targetLevel);
  assert.ok(calmEnd.targetLevel > 0 && calmEnd.targetLevel < 0.25);
  assert.equal(silent.targetLevel, 0);
  assert.equal(disabled.targetLevel, 0);
});

test("all 4 presets produce distinct medium-native 3D atmosphere and card physics", () => {
  const storm = computePhysicalAtmosphereFrame({
    presetId: "storm",
    severity: "critical",
    intensity: 0.88,
    effectiveLevel: 0.94,
    impulse: 0.8,
    timeSec: 1.7,
  });
  const ember = computePhysicalAtmosphereFrame({
    presetId: "ember",
    severity: "critical",
    intensity: 0.88,
    effectiveLevel: 0.94,
    impulse: 0.8,
    timeSec: 1.7,
  });
  const voidFx = computePhysicalAtmosphereFrame({
    presetId: "void",
    severity: "critical",
    intensity: 0.88,
    effectiveLevel: 0.94,
    impulse: 0.8,
    timeSec: 1.7,
  });
  const quake = computePhysicalAtmosphereFrame({
    presetId: "quake",
    severity: "critical",
    intensity: 0.88,
    effectiveLevel: 0.94,
    impulse: 0.8,
    timeSec: 1.7,
  });

  assert.equal(storm.active, true);
  assert.ok(storm.gobo.cloudBoost > 0.6);
  assert.ok(storm.gobo.swayAdd > 0.5);
  assert.ok(storm.dust.riseTarget < 0);

  assert.equal(ember.active, true);
  assert.ok(ember.dust.riseTarget > 0.5);
  assert.ok(ember.lighting.bloomAdd > storm.lighting.bloomAdd * 0.5);
  assert.equal(ember.lighting.keyTint, "#ff742e");

  assert.equal(voidFx.active, true);
  assert.ok(voidFx.dust.riseTarget > 0.4);
  assert.ok(voidFx.gobo.speedMult < 1);
  assert.equal(voidFx.lighting.keyTint, "#8cc2ff");

  assert.equal(quake.active, true);
  assert.ok(quake.dust.riseTarget < -0.5);
  assert.ok(Math.abs(quake.lighting.keyOrbitX) > 0.1);

  const voidCard = computeCardPhysicalMotion("void", 0.94, 0.2, 2.3, 13.7);
  const stormCard = computeCardPhysicalMotion("storm", 0.94, 0.7, 2.3, 13.7);
  const idleCard = computeCardPhysicalMotion("storm", 0, 0, 2.3, 13.7);

  assert.equal(voidCard.active, true);
  assert.ok(voidCard.dy > 0.018, `expected zero-G card levitation, got dy=${voidCard.dy}`);
  assert.equal(stormCard.active, true);
  assert.ok(Math.abs(stormCard.tiltX) + Math.abs(stormCard.tiltZ) > 0.01);
  assert.equal(idleCard.active, false);
  assert.equal(idleCard.dy, 0);
});
