import test from "node:test";
import assert from "node:assert/strict";
import {
  parseDosTokens,
  resolveNoteRef,
  completeDosInput,
  executeDosCommand,
  renderAsciiBar,
} from "../src/features/terminal-os/dosCommands.ts";

const sampleNotes = [
  {
    id: "n-1",
    campaignId: "c-1",
    title: "停泊舱日志",
    body: "22:15 气闸异常开启",
    x: -0.2,
    y: -0.1,
    rotation: 0,
    layer: 1,
    cardStyle: "dossier",
    color: "#f5efe1",
    pinColor: "red",
    imagePath: null,
    imageUrl: null,
    capabilities: [
      {
        id: "clk-1",
        type: "event_clock",
        enabled: true,
        data: { name: "船体失压", segments: 6, value: 2 },
      },
    ],
    archivedAt: null,
    authorId: "u-1",
    authorName: "GM",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    version: 1,
  },
  {
    id: "n-2",
    campaignId: "c-1",
    title: "反应堆警报",
    body: "冷却液泄漏",
    x: 0.2,
    y: 0.1,
    rotation: 0,
    layer: 2,
    cardStyle: "urgent",
    color: "#f5efe1",
    pinColor: "red",
    imagePath: null,
    imageUrl: null,
    capabilities: [],
    archivedAt: null,
    authorId: "u-1",
    authorName: "GM",
    createdAt: "2026-01-01T00:01:00Z",
    updatedAt: "2026-01-01T00:01:00Z",
    version: 1,
  },
];

test("parseDosTokens handles quoted arguments and whitespace", () => {
  assert.deepEqual(parseDosTokens('link 01 02 "可疑 线索"'), [
    "link",
    "01",
    "02",
    "可疑 线索",
  ]);
  assert.deepEqual(parseDosTokens("r 2d6+1 侦查检定"), ["r", "2d6+1", "侦查检定"]);
});

test("resolveNoteRef resolves 1-based index, partial title, and id", () => {
  assert.equal(resolveNoteRef(sampleNotes, "01")?.id, "n-1");
  assert.equal(resolveNoteRef(sampleNotes, "2")?.id, "n-2");
  assert.equal(resolveNoteRef(sampleNotes, "反应堆")?.id, "n-2");
  assert.equal(resolveNoteRef(sampleNotes, "n-1")?.id, "n-1");
});

test("completeDosInput completes commands, note indices, and themes", () => {
  assert.equal(completeDosInput("arc", sampleNotes), "archive ");
  assert.equal(completeDosInput("open 0", sampleNotes), "open 01");
  assert.equal(completeDosInput("theme am", sampleNotes), "theme amber");
});

test("executeDosCommand routes roll, link, clock, rm confirmation, and theme", async () => {
  const calls = [];
  const ctx = {
    notes: sampleNotes,
    edges: [],
    roomName: "诺斯特罗莫号",
    joinCode: "NOST-01",
    role: "gm",
    userId: "u-1",
    userName: "GM",
    clockText: "AD 2122 · 04:12",
    musicPlaying: true,
    canEditNote: () => true,
    onOpenNote: (id) => calls.push(["open", id]),
    onEditNote: (id) => calls.push(["edit", id]),
    onOpenNewNote: () => calls.push(["new-modal"]),
    onQuickCreateNote: async (title, body) => {
      calls.push(["create", title, body]);
      return { ...sampleNotes[0], id: "n-3", title, body };
    },
    onRoll: async (notation, label) => {
      calls.push(["roll", notation, label]);
      return {
        id: "roll-1",
        notation,
        label,
        result: { total: 14, output: "1d20: [14]" },
      };
    },
    onLinkNotes: async (a, b, label) => {
      calls.push(["link", a, b, label]);
      return true;
    },
    onUnlinkNotes: async (a, b) => {
      calls.push(["unlink", a, b]);
      return true;
    },
    onStepClock: (noteId, capId, delta) =>
      calls.push(["clock", noteId, capId, delta]),
    onArchiveNote: (id, archive) => calls.push(["archive", id, archive]),
    onDeleteNote: (id) => calls.push(["delete", id]),
    onSwitchTerminalPreset: (mode) => calls.push(["theme", mode]),
    onExitTerminal: () => calls.push(["exit"]),
    onOpenOverlay: (target) => calls.push(["overlay", target]),
  };

  const rollRes = await executeDosCommand("r 1d20 侦查", ctx);
  assert.equal(rollRes.lines[0].tone, "dice");
  assert.match(rollRes.lines[0].text, /14/);

  const linkRes = await executeDosCommand('link 01 02 "疑似同源"', ctx);
  assert.equal(linkRes.lines[0].tone, "ok");

  const clockRes = await executeDosCommand("clock 船体 +1", ctx);
  assert.match(clockRes.lines[0].text, /3\/6/);

  const rmWarn = await executeDosCommand("rm 01", ctx);
  assert.equal(rmWarn.lines[0].tone, "warn");
  assert.equal(calls.some((c) => c[0] === "delete"), false);

  await executeDosCommand("rm 01 -y", ctx);
  assert.equal(calls.some((c) => c[0] === "delete" && c[1] === "n-1"), true);

  await executeDosCommand("theme ice", ctx);
  await executeDosCommand("exit", ctx);

  assert.deepEqual(calls, [
    ["roll", "1d20", "侦查"],
    ["link", "n-1", "n-2", "疑似同源"],
    ["clock", "n-1", "clk-1", 1],
    ["delete", "n-1"],
    ["theme", "ice"],
    ["exit"],
  ]);
  assert.equal(renderAsciiBar(3, 6), "[███░░░] 3/6");
});

import {
  meshForSides,
  spawnAsciiDiceBodies,
  stepAsciiDiceBodies,
} from "../src/features/terminal-os/asciiDiceEngine.ts";

test("asciiDiceEngine builds 3D polyhedron meshes and settles thrown dice within bounds", () => {
  assert.equal(meshForSides(4).faces.length, 4);
  assert.equal(meshForSides(6).faces.length, 6);
  assert.equal(meshForSides(8).faces.length, 8);
  assert.equal(meshForSides(10).faces.length, 10);
  assert.equal(meshForSides(12).faces.length, 12);
  assert.equal(meshForSides(20).faces.length, 20);

  const bodies = spawnAsciiDiceBodies(
    [
      { value: 18, sides: 20, kept: true, flags: "" },
      { value: 5, sides: 6, kept: true, flags: "" },
      { value: 1, sides: 20, kept: true, flags: "" },
    ],
    1200,
    620,
    "roll-test",
  );
  assert.equal(bodies.length, 3);
  assert.equal(bodies[2].tone, "fumble");

  let settled = false;
  for (let i = 0; i < 240; i += 1) {
    const res = stepAsciiDiceBodies(bodies, 0.025, 1200, 620);
    if (res.allSettled) {
      settled = true;
      break;
    }
  }
  assert.equal(settled, true);
  for (const b of bodies) {
    assert.equal(b.settled, true);
    assert.ok(b.x >= b.radius && b.x <= 1200 - b.radius);
    assert.ok(b.y >= b.radius && b.y <= 620 - b.radius);
  }
});
