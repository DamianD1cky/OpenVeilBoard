import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMemorySeed,
  validateTheaterScript,
} from "../src/features/theater/ir.ts";
import { computeStageState } from "../src/features/theater/stageReducer.ts";
import {
  applyTimelineSpanTrim,
  removeBackdropSpan,
  removeLightingSpan,
} from "../src/features/theater/spanTrim.ts";
import {
  buildPhysicalDiceForCard,
  buildTheaterDiceRollPayload,
} from "../src/features/theater/theaterDiceRoll.ts";
import {
  createBlankTheaterScript,
  createDemoTheaterScript,
  isBlankTheaterScript,
} from "../src/features/theater/demoScript.ts";
import {
  packTheaterBundle,
  unpackTheaterBundle,
} from "../src/features/theater/zipBundle.ts";
import { parseRawLogToScript } from "../src/features/theater/logImporter.ts";

test("demo script passes strict IR validation and generates memory seed", () => {
  const demo = createDemoTheaterScript();
  const validated = validateTheaterScript(demo);
  assert.equal(validated.skits.length, 2);
  assert.equal(validated.cast.length, 4);

  const seed = buildMemorySeed(validated);
  assert.ok(seed.entries.length >= 12);
  assert.ok(seed.entries.some((entry) => entry.tags.includes("dice:fumble")));
  assert.ok(
    seed.entries.some((entry) => entry.tags.includes("secret:gm_reveal")),
  );
  assert.ok(seed.entries.some((entry) => entry.layer === "ooc"));
});

test("IR validator rejects unknown speaker and unsafe asset paths", () => {
  const badSpeaker = createDemoTheaterScript();
  badSpeaker.skits[0].beats[0].speakerId = "ghost-not-in-cast";
  assert.throws(() => validateTheaterScript(badSpeaker), /Unknown speakerId/);

  const badAsset = createDemoTheaterScript();
  badAsset.cast[0].portraitAsset = "../../etc/passwd";
  assert.throws(() => validateTheaterScript(badAsset), /Invalid portraitAsset/);
});

test("stageReducer deterministically computes title card, poses, dice and curtain slam", () => {
  const script = createDemoTheaterScript();

  const titleSnap = computeStageState(script, 0, -1);
  assert.equal(titleSnap.titleCardVisible, true);
  assert.equal(titleSnap.curtain, "closed");
  assert.equal(titleSnap.puppets.length, 0);
  assert.equal(titleSnap.storyteller.active, true);

  const diceSnap = computeStageState(script, 0, 2);
  assert.equal(diceSnap.curtain, "open");
  assert.equal(diceSnap.atmosphere.lightingPreset, "moonlit");
  assert.equal(diceSnap.atmosphere.weather, "storm");
  assert.equal(diceSnap.impulse, "thunder");
  assert.equal(diceSnap.activeDiceCards.length, 1);
  assert.equal(diceSnap.activeDiceCards[0].total, 99);
  assert.equal(diceSnap.activeDiceCards[0].badge, "fumble");
  assert.equal(diceSnap.puppets.length, 2);

  const flipSnap = computeStageState(script, 0, 3);
  const linFlip = flipSnap.puppets.find((p) => p.castId === "lin");
  assert.equal(linFlip?.pose, "flip");
  assert.equal(flipSnap.oocNotes.length, 1);

  const slamSnap = computeStageState(script, 0, 5);
  assert.equal(slamSnap.curtain, "slam");
  const linPeek = slamSnap.puppets.find((p) => p.castId === "lin");
  assert.equal(linPeek?.pose, "peek");
  assert.equal(slamSnap.storyteller.active, true);

  const groupCheckSnap = computeStageState(script, 1, 1);
  assert.equal(groupCheckSnap.activeDiceCards.length, 3);
  assert.equal(groupCheckSnap.atmosphere.weather, "void");
  assert.equal(groupCheckSnap.impulse, "tremor");
  assert.match(groupCheckSnap.groupCheckTitle ?? "", /理智检定/);
});

test("zipBundle packs and unpacks script, memory seed and binary portrait asset losslessly", async () => {
  const script = createDemoTheaterScript();
  script.cast[0].portraitAsset = "assets/puppets/lin.png";
  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const assets = new Map([
    ["assets/puppets/lin.png", { mime: "image/png", bytes: fakePng }],
  ]);

  const zipBytes = await packTheaterBundle(script, assets);
  assert.equal(zipBytes[0], 0x50); // 'P'
  assert.equal(zipBytes[1], 0x4b); // 'K'

  const loaded = await unpackTheaterBundle(zipBytes);
  assert.equal(loaded.manifest.scriptId, script.id);
  assert.equal(loaded.script.skits.length, 2);
  assert.ok(loaded.memorySeed.entries.length >= 12);
  const restoredAsset = loaded.assets.get("assets/puppets/lin.png");
  assert.ok(restoredAsset);
  assert.deepEqual(restoredAsset.bytes, fakePng);
});

test("zipBundle rejects disallowed file paths on pack", async () => {
  const script = createDemoTheaterScript();
  const evilAssets = new Map([
    [
      "assets/puppets/../../evil.html",
      { mime: "text/html", bytes: new Uint8Array([60, 115, 99, 114, 105, 112, 116, 62]) },
    ],
  ]);
  await assert.rejects(
    () => packTheaterBundle(script, evilAssets),
    /Unsafe zip entry path/,
  );
});

test("logImporter parses timestamps, pose/sticker tags, dice rolls, OOC and storyteller cues", () => {
  const raw = `/灯光 月夜薄雾
/天气 暴雨惊雷
[21:30:02] 林雾 [闪光]：这次我不踹门了！
[21:30:10] 苏澄 [流汗]：你拿着撬棍干嘛？
[21:30:22] 林雾：「开锁」1d100 = 98 大失败
[21:30:30] 林雾：（场外：撬棍也断了）
/说书人：铁门再次获得胜利。
/落幕 哐当`;
  const script = parseRawLogToScript(raw, { title: "撬棍番外" });
  const validated = validateTheaterScript(script);
  const beats = validated.skits[0].beats;
  assert.equal(beats.length, 8);
  assert.equal(
    beats[0].actions.some((a) => a.type === "atmosphere" && a.lightingPreset === "moonlit"),
    true,
  );
  assert.equal(
    beats[1].actions.some((a) => a.type === "atmosphere" && a.weather === "storm"),
    true,
  );
  assert.equal(beats[4].actions.some((a) => a.type === "dice" && a.card.badge === "fumble"), true);
  assert.equal(beats[5].layer, "ooc");
  assert.equal(beats[6].actions.some((a) => a.type === "storyteller"), true);
  assert.equal(beats[7].actions.some((a) => a.type === "curtain" && a.state === "slam"), true);
});

test("customLighting, props, prop_enter/prop_exit, and assets/props zip bundling work end-to-end", async () => {
  const script = createDemoTheaterScript();
  script.props = [
    {
      id: "prop-lantern",
      name: "煤油提灯",
      imageAsset: "assets/props/lantern.png",
      style: "cutout",
    },
  ];
  script.skits[0].atmosphere = {
    lightingPreset: "desk_lamp",
    goboPattern: "window",
    weather: "breeze",
    intensity: 0.65,
    customLighting: {
      azimuth: 112,
      elevation: 36,
      warmth: 3100,
      brightness: 1.15,
      contrast: 1.08,
      goboOpacity: 0.44,
      dustEnabled: true,
    },
  };
  script.skits[0].beats[0].actions.push({
    type: "prop_enter",
    propId: "prop-lantern",
    slot: "right",
    layer: "front",
    scale: 1.2,
    rotation: -8,
  });
  script.skits[0].beats[1].actions.push({
    type: "prop_exit",
    propId: "prop-lantern",
  });

  const validated = validateTheaterScript(script);
  const beat0 = computeStageState(validated, 0, 0);
  assert.equal(beat0.propsOnStage.length, 1);
  assert.equal(beat0.propsOnStage[0].propId, "prop-lantern");
  assert.equal(beat0.propsOnStage[0].slot, "right");
  assert.equal(beat0.propsOnStage[0].scale, 1.2);
  assert.equal(beat0.atmosphere.customLighting?.warmth, 3100);
  assert.equal(beat0.atmosphere.customLighting?.azimuth, 112);

  const beat1 = computeStageState(validated, 0, 1);
  assert.equal(beat1.propsOnStage.length, 0);

  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 8, 7, 6]);
  const assets = new Map([
    ["assets/props/lantern.png", { mime: "image/png", bytes: fakePng }],
  ]);
  const zipBytes = await packTheaterBundle(validated, assets);
  const loaded = await unpackTheaterBundle(zipBytes);
  assert.equal(loaded.script.props?.length, 1);
  assert.equal(loaded.script.props?.[0].id, "prop-lantern");
  assert.equal(loaded.script.skits[0].atmosphere?.customLighting?.warmth, 3100);
  assert.deepEqual(loaded.assets.get("assets/props/lantern.png")?.bytes, fakePng);
});

test("free prop/sticker/OOC transforms, tabletop paperColor, and assets/stickers zip bundling round-trip cleanly", async () => {
  const script = createDemoTheaterScript();
  script.props = [
    {
      id: "prop-key",
      name: "旧铜钥匙",
      presetIcon: "key",
      style: "cutout",
    },
  ];
  script.skits[0].beats[0].actions.push(
    {
      type: "prop_enter",
      propId: "prop-key",
      slot: "center",
      layer: "front",
      xPct: 62.5,
      yPct: 44.2,
      scale: 1.45,
      rotation: -12,
    },
    {
      type: "sticker",
      castId: "lin",
      sticker: "sparkle",
      offsetX: -38,
      offsetY: 24,
      scale: 1.35,
      rotation: 15,
    },
    {
      type: "ooc",
      author: "林雾 PL",
      text: "快贴张我的表情包！",
      xPct: 12.5,
      yPct: 18.0,
      scale: 1.25,
      rotation: 3.5,
      paperColor: "green",
      avatarAsset: "assets/stickers/ooc-custom.png",
    },
  );

  const validated = validateTheaterScript(script);
  const snap = computeStageState(validated, 0, 0);
  assert.equal(snap.propsOnStage[0].xPct, 62.5);
  assert.equal(snap.propsOnStage[0].yPct, 44.2);
  const lin = snap.puppets.find((p) => p.castId === "lin");
  assert.equal(lin?.stickerOffsetX, -38);
  assert.equal(lin?.stickerOffsetY, 24);
  assert.equal(lin?.stickerScale, 1.35);
  assert.equal(lin?.stickerRotation, 15);
  assert.equal(snap.oocNotes.length, 1);
  assert.equal(snap.oocNotes[0].xPct, 12.5);
  assert.equal(snap.oocNotes[0].yPct, 18.0);
  assert.equal(snap.oocNotes[0].scale, 1.25);
  assert.equal(snap.oocNotes[0].paperColor, "green");
  assert.equal(snap.oocNotes[0].avatarAsset, "assets/stickers/ooc-custom.png");

  const fakeSticker = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 5, 4, 3, 2]);
  const zipBytes = await packTheaterBundle(
    validated,
    new Map([["assets/stickers/ooc-custom.png", { mime: "image/png", bytes: fakeSticker }]]),
  );
  const loaded = await unpackTheaterBundle(zipBytes);
  assert.deepEqual(
    loaded.assets.get("assets/stickers/ooc-custom.png")?.bytes,
    fakeSticker,
  );
  const loadedOoc = loaded.script.skits[0].beats[0].actions.find(
    (a) => a.type === "ooc",
  );
  assert.equal(loadedOoc?.type, "ooc");
  if (loadedOoc?.type === "ooc") {
    assert.equal(loadedOoc.paperColor, "green");
    assert.equal(loadedOoc.avatarAsset, "assets/stickers/ooc-custom.png");
    assert.equal(loadedOoc.scale, 1.25);
  }
});

test("applyTimelineSpanTrim trims In/Out points and shifts actor, prop, and lighting spans losslessly", () => {
  const base = createDemoTheaterScript();
  // Demo skit 0 has 6 beats: lin is 0..5, su is 1..5, lighting is overcast(0..1), moonlit+storm(2..3), overcast(4..5)
  const withSkit = (script, nextSkit) => ({
    ...script,
    skits: script.skits.map((s, idx) => (idx === 0 ? nextSkit : s)),
  });

  // 1. Actor right-edge trim (lin: 0..5 -> 0..3)
  let s1 = withSkit(
    base,
    applyTimelineSpanTrim(base, 0, {
      kind: "actor",
      castId: "lin",
      origStartIdx: 0,
      origEndIdx: 5,
      nextStartIdx: 0,
      nextEndIdx: 3,
    }),
  );
  const linPresence1 = s1.skits[0].beats.map((_, i) =>
    computeStageState(s1, 0, i).puppets.some((p) => p.castId === "lin"),
  );
  assert.deepEqual(linPresence1, [true, true, true, true, false, false]);

  // 2. Actor left-edge trim (lin: 0..3 -> 1..3)
  let s2 = withSkit(
    s1,
    applyTimelineSpanTrim(s1, 0, {
      kind: "actor",
      castId: "lin",
      origStartIdx: 0,
      origEndIdx: 3,
      nextStartIdx: 1,
      nextEndIdx: 3,
    }),
  );
  const linPresence2 = s2.skits[0].beats.map((_, i) =>
    computeStageState(s2, 0, i).puppets.some((p) => p.castId === "lin"),
  );
  assert.deepEqual(linPresence2, [false, true, true, true, false, false]);

  // 3. Actor whole-span shift (lin: 1..3 -> 2..4)
  let s3 = withSkit(
    s2,
    applyTimelineSpanTrim(s2, 0, {
      kind: "actor",
      castId: "lin",
      origStartIdx: 1,
      origEndIdx: 3,
      nextStartIdx: 2,
      nextEndIdx: 4,
    }),
  );
  const linPresence3 = s3.skits[0].beats.map((_, i) =>
    computeStageState(s3, 0, i).puppets.some((p) => p.castId === "lin"),
  );
  assert.deepEqual(linPresence3, [false, false, true, true, true, false]);

  // 4. Prop trim preserves custom coordinates & scale
  const propBase = structuredClone(base);
  propBase.skits[0].beats[0].actions.push({
    type: "prop_enter",
    propId: "prop-lantern",
    slot: "center",
    layer: "front",
    xPct: 33,
    yPct: 62,
    scale: 1.2,
    rotation: -6,
  });
  const sProp = withSkit(
    propBase,
    applyTimelineSpanTrim(propBase, 0, {
      kind: "prop",
      propId: "prop-lantern",
      origStartIdx: 0,
      origEndIdx: 5,
      nextStartIdx: 1,
      nextEndIdx: 4,
    }),
  );
  const propPresence = sProp.skits[0].beats.map((_, i) =>
    computeStageState(sProp, 0, i).propsOnStage.some(
      (p) => p.propId === "prop-lantern",
    ),
  );
  assert.deepEqual(propPresence, [false, true, true, true, true, false]);
  const propAtBeat1 = computeStageState(sProp, 0, 1).propsOnStage.find(
    (p) => p.propId === "prop-lantern",
  );
  assert.equal(propAtBeat1?.xPct, 33);
  assert.equal(propAtBeat1?.scale, 1.2);

  // 5. Lighting span trim (moonlit 2..3 -> 1..4)
  const sLight = withSkit(
    base,
    applyTimelineSpanTrim(base, 0, {
      kind: "lighting",
      origStartIdx: 2,
      origEndIdx: 3,
      nextStartIdx: 1,
      nextEndIdx: 4,
    }),
  );
  const lightingPresets = sLight.skits[0].beats.map(
    (_, i) => computeStageState(sLight, 0, i).atmosphere.lightingPreset,
  );
  assert.deepEqual(lightingPresets, [
    "rainy_skylight",
    "moonlit",
    "moonlit",
    "moonlit",
    "moonlit",
    "rainy_skylight",
  ]);
  validateTheaterScript(sLight);
});

test("free character placement (xPct, yPct, scale) on enter and move validates and reduces cleanly", () => {
  const script = createDemoTheaterScript();
  script.skits[0].beats[0].actions.push({
    type: "enter",
    castId: "chen",
    slot: "right",
    style: "pop",
    xPct: 74.5,
    yPct: 42.0,
    scale: 1.15,
  });
  script.skits[0].beats[1].actions.push({
    type: "move",
    castId: "chen",
    slot: "center",
    xPct: 58.2,
    yPct: 63.4,
    scale: 0.85,
  });
  const validated = validateTheaterScript(script);
  const snap0 = computeStageState(validated, 0, 0);
  const chen0 = snap0.puppets.find((p) => p.castId === "chen");
  assert.equal(chen0?.xPct, 74.5);
  assert.equal(chen0?.yPct, 42.0);
  assert.equal(chen0?.scale, 1.15);

  const snap1 = computeStageState(validated, 0, 1);
  const chen1 = snap1.puppets.find((p) => p.castId === "chen");
  assert.equal(chen1?.xPct, 58.2);
  assert.equal(chen1?.yPct, 63.4);
  assert.equal(chen1?.scale, 0.85);
});

test("free dice/storyteller transforms and base lighting removal guard work cleanly", () => {
  const script = createDemoTheaterScript();
  script.skits[0].beats[0].actions.push(
    {
      type: "dice",
      card: {
        actorId: "lin",
        skill: "侦查",
        notation: "1d100",
        total: 8,
        badge: "crit",
      },
      xPct: 68.5,
      yPct: 32.0,
      scale: 1.25,
    },
    {
      type: "storyteller",
      text: "说书人轻敲折扇。",
      mood: "wry",
      xPct: 24.0,
      yPct: 18.5,
      scale: 0.9,
    },
  );
  const validated = validateTheaterScript(script);
  const snap = computeStageState(validated, 0, 0);
  assert.equal(snap.diceTransform?.xPct, 68.5);
  assert.equal(snap.diceTransform?.yPct, 32.0);
  assert.equal(snap.diceTransform?.scale, 1.25);
  assert.equal(snap.storyteller.xPct, 24.0);
  assert.equal(snap.storyteller.yPct, 18.5);
  assert.equal(snap.storyteller.scale, 0.9);

  // Removing middle lighting span (beats 2..3) merges cleanly into preceding rainy_skylight
  const merged = removeLightingSpan(validated, 0, 2, 3);
  assert.equal(merged.removed, true);
  const afterMerge = {
    ...validated,
    skits: validated.skits.map((s, idx) => (idx === 0 ? merged.skit : s)),
  };
  const presets = afterMerge.skits[0].beats.map(
    (_, i) => computeStageState(afterMerge, 0, i).atmosphere.lightingPreset,
  );
  assert.deepEqual(presets, [
    "rainy_skylight",
    "rainy_skylight",
    "rainy_skylight",
    "rainy_skylight",
    "rainy_skylight",
    "rainy_skylight",
  ]);

  // Refuses to remove the sole remaining base lighting span (beats 0..5)
  const blocked = removeLightingSpan(afterMerge, 0, 0, 5);
  assert.equal(blocked.removed, false);
});

test("single beat supports multiple independent stickers per actor", () => {
  const script = createDemoTheaterScript();
  script.skits[0].beats[0].actions.push(
    {
      type: "sticker",
      castId: "lin",
      sticker: "sweat",
      offsetX: -48,
      offsetY: 10,
      scale: 0.9,
      rotation: -8,
    },
    {
      type: "sticker",
      castId: "lin",
      sticker: "fumble",
      label: "门没开",
      offsetX: 52,
      offsetY: -12,
      scale: 1.15,
      rotation: 6,
    },
  );
  const validated = validateTheaterScript(script);
  const snap = computeStageState(validated, 0, 0);
  const lin = snap.puppets.find((p) => p.castId === "lin");
  // Demo beat 0 already has 1 sparkle sticker on lin, plus 2 added = 3 independent stickers
  assert.equal(lin?.stickers.length, 3);
  assert.equal(lin?.stickers[1].sticker, "sweat");
  assert.equal(lin?.stickers[1].offsetX, -48);
  assert.equal(lin?.stickers[2].sticker, "fumble");
  assert.equal(lin?.stickers[2].label, "门没开");
  assert.equal(lin?.stickers[2].scale, 1.15);
});

test("buildTheaterDiceRollPayload produces deterministic physical dice matching notation and total", () => {
  const d100Payload = buildTheaterDiceRollPayload("beat-2", [
    {
      actorId: "lin",
      skill: "力量 · 踹门",
      notation: "1d100",
      total: 99,
      badge: "fumble",
    },
  ]);
  assert.ok(d100Payload);
  assert.equal(d100Payload.preset, "ivory");
  assert.deepEqual(d100Payload.result.dice, [{ sides: 100, value: 99 }]);

  const multiDice = buildPhysicalDiceForCard(
    {
      actorId: "su",
      skill: "火球术",
      notation: "3d6+2",
      total: 15,
      badge: "success",
    },
    "seed-1",
  );
  assert.equal(multiDice.length, 3);
  assert.equal(
    multiDice.reduce((acc, d) => acc + d.value, 0),
    13,
  );
  for (const d of multiDice) {
    assert.equal(d.sides, 6);
    assert.ok(d.value >= 1 && d.value <= 6);
  }
});

test("createBlankTheaterScript builds a valid clean empty creation template", () => {
  const blank = createBlankTheaterScript("阿卡姆调查社");
  const validated = validateTheaterScript(blank);
  assert.equal(validated.title, "阿卡姆调查社 · 跑团小剧场");
  assert.equal(validated.skits.length, 1);
  assert.equal(validated.skits[0].beats.length, 1);
  assert.equal(isBlankTheaterScript(validated), true);

  const snap = computeStageState(validated, 0, 0);
  assert.equal(snap.curtain, "open");
  assert.equal(snap.puppets.length, 0);
  assert.equal(snap.propsOnStage.length, 0);
  assert.equal(snap.atmosphere.lightingPreset, "afternoon");

  validated.skits[0].beats[0].text = "调查员推开了档案室的门。";
  assert.equal(isBlankTheaterScript(validated), false);
});

test("custom paper-cutout backdrops validate, reduce, trim on timeline, and round-trip in zipBundle", async () => {
  const script = createDemoTheaterScript();
  script.customBackdrops = [
    {
      id: "bg-alley",
      name: "雨夜街角剪纸",
      imageAsset: "assets/backdrops/bg-alley.png",
      style: "cutout",
    },
    {
      id: "bg-tavern",
      name: "酒馆吧台剪纸",
      imageAsset: "assets/backdrops/bg-tavern.png",
      style: "cutout",
    },
  ];
  script.skits[0].beats[0].actions.push({
    type: "backdrop_enter",
    backdropId: "bg-alley",
    xPct: 50,
    yPct: 45,
    scale: 1.05,
    rotation: -2,
    opacity: 0.95,
  });
  script.skits[0].beats[3].actions.push({
    type: "backdrop_enter",
    backdropId: "bg-tavern",
    xPct: 52,
    yPct: 48,
    scale: 1,
    rotation: 0,
    opacity: 1,
  });
  script.skits[0].beats[5].actions.push({ type: "backdrop_exit" });

  const validated = validateTheaterScript(script);
  const bgIds = validated.skits[0].beats.map(
    (_, i) => computeStageState(validated, 0, i).customBackdrop?.backdropId ?? null,
  );
  assert.deepEqual(bgIds, [
    "bg-alley",
    "bg-alley",
    "bg-alley",
    "bg-tavern",
    "bg-tavern",
    null,
  ]);
  const snap0 = computeStageState(validated, 0, 0);
  assert.equal(snap0.customBackdrop?.scale, 1.05);
  assert.equal(snap0.customBackdrop?.rotation, -2);
  assert.equal(snap0.customBackdrop?.opacity, 0.95);

  // Trim bg-alley span from 0..2 -> 1..2
  const trimmedSkit = applyTimelineSpanTrim(validated, 0, {
    kind: "backdrop",
    backdropId: "bg-alley",
    origStartIdx: 0,
    origEndIdx: 2,
    nextStartIdx: 1,
    nextEndIdx: 2,
  });
  const afterTrim = {
    ...validated,
    skits: validated.skits.map((s, idx) => (idx === 0 ? trimmedSkit : s)),
  };
  const trimmedIds = afterTrim.skits[0].beats.map(
    (_, i) => computeStageState(afterTrim, 0, i).customBackdrop?.backdropId ?? null,
  );
  assert.deepEqual(trimmedIds, [
    null,
    "bg-alley",
    "bg-alley",
    "bg-tavern",
    "bg-tavern",
    null,
  ]);

  // Remove bg-tavern span (3..4)
  const removedSkit = removeBackdropSpan(afterTrim, 0, 3, 4);
  const afterRemove = {
    ...afterTrim,
    skits: afterTrim.skits.map((s, idx) => (idx === 0 ? removedSkit : s)),
  };
  const removedIds = afterRemove.skits[0].beats.map(
    (_, i) => computeStageState(afterRemove, 0, i).customBackdrop?.backdropId ?? null,
  );
  assert.deepEqual(removedIds, [
    null,
    "bg-alley",
    "bg-alley",
    null,
    null,
    null,
  ]);

  // ZIP bundle round-trip with assets/backdrops/
  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7, 7]);
  const zipBytes = await packTheaterBundle(
    afterRemove,
    new Map([["assets/backdrops/bg-alley.png", { mime: "image/png", bytes: fakePng }]]),
  );
  const loaded = await unpackTheaterBundle(zipBytes);
  assert.equal(loaded.script.customBackdrops?.length, 2);
  assert.equal(loaded.script.customBackdrops?.[0].style, "cutout");
  assert.deepEqual(
    loaded.assets.get("assets/backdrops/bg-alley.png")?.bytes,
    fakePng,
  );

  // Reject unsafe customBackdrop imageAsset path
  const badBg = structuredClone(validated);
  badBg.customBackdrops[0].imageAsset = "assets/props/not-backdrop.png";
  assert.throws(
    () => validateTheaterScript(badBg),
    /Invalid customBackdrop imageAsset/,
  );
});
