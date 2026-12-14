import test from "node:test";
import assert from "node:assert/strict";
import {
  parseDosTokens,
  resolveNoteRef,
  completeDosInput,
  executeDosCommand,
  renderAsciiBar,
} from "../src/features/terminal-os/dosCommands.ts";
import {
  computeBeamFilterParams,
  formatClockTransitionLog,
  generateGhostErrorWindows,
  generateGlitchSlices,
  generateOscilloscopePath,
  generateVramCorruptions,
  isClockGlitchEnabled,
  resolveClockSeverity,
  scrambleGlitchText,
} from "../src/features/terminal-os/terminalClockFx.ts";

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
  settleAsciiDiceBodiesNow,
} from "../src/features/terminal-os/asciiDiceEngine.ts";
import {
  searchNotes,
  listNoteRelations,
  formatShortNoteId,
} from "../src/domain/noteSearch.ts";
import {
  saveSurfaceTheme,
  loadSavedSurfaceTheme,
  loadSavedPhysicalTheme,
  loadSavedTerminalTheme,
  loadSavedViewMode,
} from "../src/scene/surfacePresets.js";
import {
  createTerminalChatMessage,
  formatChatPromptLabel,
  formatTerminalChatLine,
  parseTerminalChatInput,
  sanitizeTerminalChatMessage,
} from "../src/features/terminal-os/terminalChat.ts";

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

test("settleAsciiDiceBodiesNow skips rolling immediately with zero velocity", () => {
  const bodies = spawnAsciiDiceBodies(
    [
      { value: 12, sides: 20, kept: true, flags: "" },
      { value: 4, sides: 6, kept: true, flags: "" },
    ],
    900,
    520,
    "skip-test",
  );
  settleAsciiDiceBodiesNow(bodies, 900, 520);
  for (const body of bodies) {
    assert.equal(body.settled, true);
    assert.equal(body.z, 0);
    assert.equal(body.vx, 0);
    assert.equal(body.vy, 0);
    assert.equal(body.wx, 0);
    assert.equal(body.wy, 0);
    assert.equal(body.wz, 0);
    assert.ok(body.x >= body.radius && body.x <= 900 - body.radius);
    assert.ok(body.y >= body.radius && body.y <= 520 - body.radius);
  }
});

function makeRichNotes() {
  return [
    {
      ...sampleNotes[0],
      id: "aaaa1111-0000-0000-0000-000000000001",
      title: "第一线索：码头清单",
      body: "货船在雾夜停靠三号码头",
      capabilities: [
        {
          id: "clk-1",
          type: "event_clock",
          enabled: true,
          data: { name: "船体失压", segments: 6, value: 2 },
        },
      ],
    },
    {
      ...sampleNotes[1],
      id: "bbbb2222-0000-0000-0000-000000000002",
      title: "第一线索：仓库证词",
      body: "守夜人听见铁门异响",
      capabilities: [
        {
          id: "clk-2",
          type: "event_clock",
          enabled: true,
          data: { name: "追兵逼近", segments: 4, value: 1 },
        },
      ],
    },
    {
      ...sampleNotes[1],
      id: "cccc3333-0000-0000-0000-000000000003",
      title: "教会黑账",
      body: "只有 GM 与作者可见的秘密账本",
      capabilities: [
        {
          id: "sec-1",
          type: "secret",
          enabled: true,
          data: { visibleTo: ["u-gm"] },
        },
        {
          id: "clk-secret",
          type: "event_clock",
          enabled: true,
          data: { name: "仪式倒计时", segments: 8, value: 3 },
        },
      ],
      authorId: "u-gm",
      authorName: "GM",
    },
    {
      ...sampleNotes[1],
      id: "dddd4444-0000-0000-0000-000000000004",
      title: "旧港区地图残页",
      body: "已归档的早期草图",
      archivedAt: "2026-01-02T00:00:00Z",
    },
  ];
}

const sampleEdges = [
  {
    id: "e-1",
    campaignId: "c-1",
    fromNoteId: "aaaa1111-0000-0000-0000-000000000001",
    toNoteId: "bbbb2222-0000-0000-0000-000000000002",
    label: "指向同一嫌疑人 ->",
    style: "red_yarn",
    color: "#c83e3b",
  },
  {
    id: "e-2",
    campaignId: "c-1",
    fromNoteId: "aaaa1111-0000-0000-0000-000000000001",
    toNoteId: "cccc3333-0000-0000-0000-000000000003",
    label: "暗线资金",
    style: "red_yarn",
    color: "#c83e3b",
  },
];

function makeCtx(overrides = {}) {
  const calls = [];
  const notes = overrides.notes ?? makeRichNotes();
  const ctx = {
    notes,
    edges: overrides.edges ?? sampleEdges,
    recentRolls: overrides.recentRolls ?? [],
    roomName: "诺斯特罗莫号",
    joinCode: "NOST-01",
    role: "gm",
    userId: "u-gm",
    userName: "GM",
    clockText: "AD 2122 · 04:12",
    musicPlaying: true,
    canEditNote: () => true,
    onOpenNote: (id) => calls.push(["open", id]),
    onEditNote: (id) => calls.push(["edit", id]),
    onOpenNewNote: () => calls.push(["new-modal"]),
    onQuickCreateNote: async (title, body) => {
      calls.push(["create", title, body]);
      return { ...notes[0], id: "new-1", title, body };
    },
    onRoll: async (notation, label) => {
      calls.push(["roll", notation, label]);
      return {
        id: "roll-1",
        campaign_id: "c-1",
        actor_id: "u-gm",
        actor_name: "GM",
        notation,
        label,
        visibility: "public",
        status: "complete",
        result: { total: 14, output: "1d20: [14]", dice: [], detail: [] },
        parent_id: null,
        check_id: null,
        revealed_at: null,
        created_at: "2026-01-01T00:00:00Z",
      };
    },
    onLinkNotes: async (a, b, label) => {
      calls.push(["link", a, b, label]);
      return { ok: true };
    },
    onUnlinkNotes: async (a, b) => {
      calls.push(["unlink", a, b]);
      return { ok: true };
    },
    onStepClock: async (noteId, capId, delta) => {
      calls.push(["clock", noteId, capId, delta]);
      return { ok: true };
    },
    onArchiveNote: async (id, archive) => {
      calls.push(["archive", id, archive]);
      return { ok: true };
    },
    onDeleteNote: async (id) => {
      calls.push(["delete", id]);
      return { ok: true };
    },
    onSwitchTerminalPreset: (mode) => calls.push(["theme", mode]),
    onExitTerminal: () => calls.push(["exit"]),
    onOpenOverlay: (target) => calls.push(["overlay", target]),
    ...overrides,
  };
  return { ctx, calls };
}

test("P0: invalid or ambiguous write targets perform zero writes", async () => {
  const { ctx, calls } = makeCtx();

  const outOfRangeClock = await executeDosCommand("clock C99 +1", ctx);
  assert.equal(outOfRangeClock.lines[0].tone, "error");

  const ambiguousClock = await executeDosCommand("clock +1", ctx);
  assert.equal(ambiguousClock.lines[0].tone, "warn");
  assert.match(ambiguousClock.lines[0].text, /AMBIGUOUS/);

  const ambiguousRm = await executeDosCommand("rm 第一线索 -y", ctx);
  assert.equal(ambiguousRm.lines[0].tone, "warn");
  assert.match(ambiguousRm.lines[0].text, /AMBIGUOUS/);

  const ambiguousArchive = await executeDosCommand("archive 第一线索 -y", ctx);
  assert.equal(ambiguousArchive.lines[0].tone, "warn");
  assert.match(ambiguousArchive.lines[0].text, /AMBIGUOUS/);

  assert.equal(calls.length, 0);

  const shortId = formatShortNoteId("aaaa1111-0000-0000-0000-000000000001");
  const confirmRm = await executeDosCommand(`rm id:${shortId}`, ctx);
  assert.equal(confirmRm.lines[0].tone, "warn");
  assert.match(confirmRm.lines[0].text, /第一线索：码头清单/);
  assert.match(confirmRm.lines[0].text, new RegExp(`rm id:${shortId} -y`));
  assert.equal(calls.length, 0);

  const confirmArchive = await executeDosCommand(`archive id:${shortId}`, ctx);
  assert.equal(confirmArchive.lines[0].tone, "warn");
  assert.match(confirmArchive.lines[0].text, /2 条关联连线/);
  assert.equal(calls.length, 0);

  const execArchive = await executeDosCommand(`archive id:${shortId} -y`, ctx);
  assert.equal(execArchive.lines[0].tone, "ok");
  assert.deepEqual(calls, [["archive", "aaaa1111-0000-0000-0000-000000000001", true]]);
});

test("P0: async write failures, conflicts, and link partial failure never print success", async () => {
  const { ctx } = makeCtx({
    onStepClock: async () => ({
      ok: false,
      conflict: true,
      error: "远端版本已变化",
    }),
    onDeleteNote: async () => ({
      ok: false,
      error: "网络超时",
    }),
    onLinkNotes: async () => ({
      ok: false,
      edgeCreated: true,
      edgeId: "e-new",
      error: "标签保存超时",
    }),
  });

  const clockConflict = await executeDosCommand("clock C1 +1", ctx);
  assert.equal(clockConflict.lines[0].tone, "warn");
  assert.match(clockConflict.lines[0].text, /CONFLICT/);

  const deleteErr = await executeDosCommand("rm id:bbbb22 -y", ctx);
  assert.equal(deleteErr.lines[0].tone, "error");
  assert.match(deleteErr.lines[0].text, /ERR/);

  const linkPartial = await executeDosCommand('link id:aaaa11 id:bbbb22 "同谋"', ctx);
  assert.equal(linkPartial.lines[0].tone, "warn");
  assert.match(linkPartial.lines[0].text, /PARTIAL/);
  assert.match(linkPartial.lines[0].text, /连线已建立/);
});

test("P0: role permissions and canReadNote are enforced across commands and completion", async () => {
  const { ctx: playerCtx, calls: playerCalls } = makeCtx({
    role: "player",
    userId: "u-player",
    userName: "调查员",
    canEditNote: (n) => n.authorId === "u-player",
  });

  const lsRes = await executeDosCommand("ls", playerCtx);
  const lsText = lsRes.lines.map((l) => l.text).join("\n");
  assert.doesNotMatch(lsText, /教会黑账/);
  assert.match(lsText, /机密档案/);

  const openSecret = await executeDosCommand("open id:cccc33", playerCtx);
  assert.equal(openSecret.lines[0].tone, "warn");
  assert.match(openSecret.lines[0].text, /LOCKED/);
  assert.doesNotMatch(openSecret.lines.map((l) => l.text).join("\n"), /教会黑账|秘密账本/);

  const linkSecret = await executeDosCommand("link id:aaaa11 id:cccc33", playerCtx);
  assert.equal(linkSecret.lines[0].tone, "error");
  assert.match(linkSecret.lines[0].text, /DENIED/);
  assert.equal(playerCalls.some((c) => c[0] === "link"), false);

  const findSecret = await executeDosCommand("find 黑账", playerCtx);
  assert.match(findSecret.lines[0].text, /未找到/);

  const clocksRes = await executeDosCommand("clock", playerCtx);
  const clocksText = clocksRes.lines.map((l) => l.text).join("\n");
  assert.doesNotMatch(clocksText, /仪式倒计时/);

  const linksRes = await executeDosCommand("links id:aaaa11", playerCtx);
  const linksText = linksRes.lines.map((l) => l.text).join("\n");
  assert.doesNotMatch(linksText, /教会黑账/);
  assert.match(linksText, /机密档案/);

  const { ctx: obsCtx, calls: obsCalls } = makeCtx({
    role: "observer",
    userId: "u-obs",
    userName: "旁观者",
    canEditNote: () => false,
  });
  assert.equal(
    completeDosInput("arc", obsCtx.notes, { userId: "u-obs", role: "observer" }),
    null,
  );
  const obsRoll = await executeDosCommand("r 1d20", obsCtx);
  assert.equal(obsRoll.lines[0].tone, "error");
  assert.equal(obsCalls.length, 0);
});

test("P1: searchNotes, listNoteRelations, and rolls visibility filter accurately", async () => {
  const notes = makeRichNotes();
  const gmHits = searchNotes(notes, sampleEdges, "嫌疑人", { userId: "u-gm", role: "gm" }, "active");
  assert.equal(gmHits.length, 2);
  assert.ok(gmHits[0].reasons.includes("edge"));

  const archivedHits = searchNotes(notes, sampleEdges, "残页", { userId: "u-player", role: "player" }, "archived");
  assert.equal(archivedHits.length, 1);
  assert.equal(archivedHits[0].note.id, "dddd4444-0000-0000-0000-000000000004");

  const playerSecretHits = searchNotes(notes, sampleEdges, "黑账", { userId: "u-player", role: "player" }, "all");
  assert.equal(playerSecretHits.length, 0);

  const rels = listNoteRelations(
    "aaaa1111-0000-0000-0000-000000000001",
    notes,
    sampleEdges,
    "u-player",
    "player",
  );
  assert.equal(rels.length, 2);
  const sealedRel = rels.find((r) => r.otherId === "cccc3333-0000-0000-0000-000000000003");
  assert.equal(sealedRel?.otherReadable, false);
  assert.equal(sealedRel?.otherTitle, "机密档案");

  const rolls = [
    {
      id: "r-pub",
      campaign_id: "c-1",
      actor_id: "u-player",
      actor_name: "林医生",
      notation: "1d100",
      label: "侦查",
      visibility: "public",
      status: "complete",
      result: { total: 22, output: "1d100: [22]", dice: [], detail: [] },
      parent_id: null,
      check_id: null,
      revealed_at: null,
      created_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "r-blind",
      campaign_id: "c-1",
      actor_id: "u-player",
      actor_name: "林医生",
      notation: "1d20",
      label: "暗骰感知",
      visibility: "blind",
      status: "complete",
      result: { total: 3, output: "1d20: [3]", dice: [], detail: [] },
      parent_id: null,
      check_id: null,
      revealed_at: null,
      created_at: "2026-01-01T00:01:00Z",
    },
  ];

  const { ctx: playerRollCtx } = makeCtx({
    role: "player",
    userId: "u-player",
    recentRolls: rolls,
  });
  const playerRollsOut = await executeDosCommand("rolls", playerRollCtx);
  const playerRollsText = playerRollsOut.lines.map((l) => l.text).join("\n");
  assert.match(playerRollsText, /侦查/);
  assert.doesNotMatch(playerRollsText, /暗骰感知/);

  const { ctx: gmRollCtx } = makeCtx({
    role: "gm",
    userId: "u-gm",
    recentRolls: rolls,
  });
  const gmRollsOut = await executeDosCommand("rolls 暗骰", gmRollCtx);
  assert.match(gmRollsOut.lines.map((l) => l.text).join("\n"), /暗骰感知/);
});

test("P2: independent physical and terminal surface preferences survive reload", () => {
  const store = new Map();
  const prevLocalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => void store.set(k, String(v)),
    removeItem: (k) => void store.delete(k),
  };
  try {
    const campaignId = "camp-p2-test";
    const customPhysical = {
      presetId: "custom",
      framePreset: "aged_brass",
      trayPreset: "rough_linen",
    };
    saveSurfaceTheme(campaignId, customPhysical);
    assert.equal(loadSavedViewMode(campaignId), "physical");

    const terminalAmber = {
      presetId: "amber_terminal",
      framePreset: "blue_metal_plate",
      trayPreset: "crt_phosphor_amber",
    };
    saveSurfaceTheme(campaignId, terminalAmber);

    assert.equal(loadSavedViewMode(campaignId), "terminal");
    assert.deepEqual(loadSavedSurfaceTheme(campaignId), terminalAmber);
    assert.deepEqual(loadSavedTerminalTheme(campaignId), terminalAmber);
    assert.deepEqual(loadSavedPhysicalTheme(campaignId), customPhysical);
  } finally {
    globalThis.localStorage = prevLocalStorage;
  }
});

test("terminal chat formats distinct GM/PL/OBS prefixes and parses CMD/CHAT input", () => {
  assert.equal(formatChatPromptLabel("gm", "cmd"), "C:\\VEILBOARD>");
  assert.equal(formatChatPromptLabel("gm", "chat"), "[GM::COMMS]»");
  assert.equal(formatChatPromptLabel("player", "chat"), "[PL::COMMS]>");
  assert.equal(formatChatPromptLabel("observer", "chat"), "[OBS::COMMS]·");

  const gmMsg = createTerminalChatMessage({
    campaignId: "c-1",
    senderId: "u-gm",
    senderName: "守秘人",
    role: "gm",
    text: "铁门后传来潮水声。",
    id: "m-gm",
    now: new Date("2026-12-10T21:00:05"),
  });
  const plMsg = createTerminalChatMessage({
    campaignId: "c-1",
    senderId: "u-pl",
    senderName: "林医生",
    role: "player",
    text: "我举起手电照向门缝。",
    id: "m-pl",
    now: new Date("2026-12-10T21:00:12"),
  });

  const gmFormatted = formatTerminalChatLine(gmMsg);
  const plFormatted = formatTerminalChatLine(plMsg);
  assert.equal(gmFormatted.tone, "chat_gm");
  assert.equal(gmFormatted.badge, "GM // 守秘人");
  assert.equal(gmFormatted.text, "» 铁门后传来潮水声。");
  assert.equal(plFormatted.tone, "chat_pl");
  assert.equal(plFormatted.badge, "PL // 林医生");
  assert.equal(plFormatted.text, "> 我举起手电照向门缝。");
  assert.notEqual(gmFormatted.badge, plFormatted.badge);

  assert.deepEqual(parseTerminalChatInput("我推开门看看", "cmd"), {
    kind: "chat",
    text: "我推开门看看",
  });
  assert.deepEqual(parseTerminalChatInput("say hello team", "cmd"), {
    kind: "chat",
    text: "hello team",
  });
  assert.deepEqual(parseTerminalChatInput(":check the door", "cmd"), {
    kind: "chat",
    text: "check the door",
  });
  assert.deepEqual(parseTerminalChatInput("chat", "cmd"), {
    kind: "toggle_mode",
    mode: "chat",
  });
  assert.deepEqual(parseTerminalChatInput("r 1d20 侦查", "cmd"), {
    kind: "command",
    command: "r 1d20 侦查",
  });
  assert.deepEqual(parseTerminalChatInput("hello in comms", "chat"), {
    kind: "chat",
    text: "hello in comms",
  });
  assert.deepEqual(parseTerminalChatInput("/ls -a", "chat"), {
    kind: "command",
    command: "ls -a",
  });
  assert.deepEqual(parseTerminalChatInput("/cmd", "chat"), {
    kind: "toggle_mode",
    mode: "cmd",
  });

  assert.equal(sanitizeTerminalChatMessage(gmMsg, "other-room"), null);
  assert.equal(sanitizeTerminalChatMessage(gmMsg, "c-1")?.id, "m-gm");
});

test("terminalClockFx escalates from segment 1 through full trigger and honors per-clock glitch toggle", () => {
  const baseClock = {
    key: "n-1:clk-1",
    noteId: "n-1",
    capId: "clk-1",
    noteTitle: "停泊舱日志",
    name: "船体失压",
    segments: 6,
    value: 0,
    consequence: "舱室全面真空化",
    primary: true,
  };

  assert.equal(resolveClockSeverity(null).severity, "idle");

  const nominal = resolveClockSeverity(baseClock);
  assert.equal(nominal.severity, "nominal");
  assert.equal(nominal.glitchActive, false);
  assert.equal(nominal.intensity, 0);
  assert.equal(nominal.pulseIntervalRangeMs, null);

  const seg1 = resolveClockSeverity({ ...baseClock, value: 1 });
  const seg2 = resolveClockSeverity({ ...baseClock, value: 2 });
  assert.equal(seg1.severity, "ripple");
  assert.equal(seg1.glitchActive, true);
  assert.ok(seg1.stepImpulseMs > 0);
  assert.ok(seg2.intensity > seg1.intensity, "each step increases glitch intensity");

  const drift = resolveClockSeverity({ ...baseClock, value: 3 });
  assert.equal(drift.severity, "drift");
  assert.equal(drift.glitchActive, true);
  assert.ok(drift.intensity > seg2.intensity);
  assert.ok(Array.isArray(drift.pulseIntervalRangeMs));

  const critical = resolveClockSeverity({ ...baseClock, value: 5 });
  assert.equal(critical.severity, "critical");
  assert.equal(critical.remaining, 1);
  assert.equal(critical.glitchActive, true);
  assert.ok(critical.intensity > drift.intensity);
  assert.ok(
    critical.pulseIntervalRangeMs[0] < drift.pulseIntervalRangeMs[0],
    "critical tier pulses more frequently than drift tier",
  );

  const triggered = resolveClockSeverity({ ...baseClock, value: 6 });
  assert.equal(triggered.severity, "triggered");
  assert.equal(triggered.intensity, 1);
  assert.equal(triggered.glitchActive, true);

  const calmClock = resolveClockSeverity({
    ...baseClock,
    value: 5,
    glitch: false,
  });
  assert.equal(isClockGlitchEnabled({ glitch: false }), false);
  assert.equal(calmClock.severity, "critical");
  assert.equal(calmClock.glitchEnabled, false);
  assert.equal(calmClock.glitchActive, false);
  assert.equal(calmClock.pulseIntervalRangeMs, null);
});

test("terminalClockFx generates deterministic glitch slices, scrambled text, and CLOCKD logs", () => {
  assert.deepEqual(generateGlitchSlices("nominal", 1), []);
  const rippleSlices = generateGlitchSlices("ripple", 42, false, 0.35);
  const criticalSlices = generateGlitchSlices("critical", 42, false, 0.88);
  const burstSlices = generateGlitchSlices("triggered", 42, true, 1);
  assert.equal(rippleSlices.length, 2);
  assert.equal(criticalSlices.length, 5);
  assert.equal(burstSlices.length, 7);
  assert.deepEqual(
    criticalSlices,
    generateGlitchSlices("critical", 42, false, 0.88),
  );

  const scrambled = scrambleGlitchText("船体失压 · 停泊舱", 7, 0.5);
  assert.equal(Array.from(scrambled).length, Array.from("船体失压 · 停泊舱").length);
  assert.notEqual(scrambled, "船体失压 · 停泊舱");

  const triggerLog = formatClockTransitionLog(
    {
      key: "n-1:clk-1",
      noteId: "n-1",
      capId: "clk-1",
      noteTitle: "停泊舱日志",
      name: "船体失压",
      segments: 6,
      value: 6,
      consequence: "舱室全面真空化",
      primary: true,
    },
    5,
  );
  assert.equal(triggerLog.tone, "error");
  assert.equal(triggerLog.badge, "CLOCKD");
  assert.match(triggerLog.text, /EVENT TRIGGERED/);
  assert.match(triggerLog.text, /舱室全面真空化/);
});

test("terminalClockFx builds VRAM corruptions, cascading ghost errors, oscilloscope path, and SVG beam filter params", () => {
  assert.deepEqual(generateVramCorruptions("nominal", 1), []);
  const vramCritical = generateVramCorruptions("critical", 11, false, 0.85);
  const vramBurst = generateVramCorruptions("triggered", 11, true, 1);
  assert.equal(vramCritical.length, 5);
  assert.equal(vramBurst.length, 7);
  assert.ok(vramBurst.every((item) => item.text.length > 8));

  assert.deepEqual(generateGhostErrorWindows(1, 0), []);
  const ghosts = generateGhostErrorWindows(3, 6);
  assert.equal(ghosts.length, 6);
  assert.equal(generateGhostErrorWindows(3, 2).length, 2);

  const wave = generateOscilloscopePath(0.8, 5, true, 32);
  assert.equal(wave.split(" ").length, 32);

  const idleBeam = computeBeamFilterParams(0, false, 1);
  assert.equal(idleBeam.active, false);
  assert.equal(idleBeam.displacementScale, 0);

  const panicBeam = computeBeamFilterParams(1, true, 9);
  const driftBeam = computeBeamFilterParams(0.45, false, 9);
  assert.equal(panicBeam.active, true);
  assert.ok(panicBeam.displacementScale > driftBeam.displacementScale);
  assert.ok(panicBeam.chromaticPx > driftBeam.chromaticPx);
});

test("DOS room surface lock blocks non-GM physical/tabletop/exit commands and completion", async () => {
  assert.equal(completeDosInput("phy", sampleNotes), "physical ");
  assert.equal(completeDosInput("exi", sampleNotes), "exit ");
  assert.equal(
    completeDosInput("phy", sampleNotes, { userId: "u-1", role: "gm" }),
    "physical ",
  );
  assert.equal(
    completeDosInput("phy", sampleNotes, { userId: "u-2", role: "player" }),
    null,
  );
  assert.equal(
    completeDosInput("exi", sampleNotes, { userId: "u-2", role: "player" }),
    null,
  );
  assert.equal(
    completeDosInput("phy", sampleNotes, { userId: "u-3", role: "observer" }),
    null,
  );
  assert.equal(
    completeDosInput("exi", sampleNotes, { userId: "u-3", role: "observer" }),
    null,
  );

  const makeCtx = (role, exits) => ({
    notes: sampleNotes,
    edges: [],
    roomName: "地下站控台",
    joinCode: "SUB-01",
    role,
    userId: role === "gm" ? "u-1" : role === "player" ? "u-2" : "u-3",
    userName: role.toUpperCase(),
    clockText: "1983 · 02:10",
    musicPlaying: false,
    canEditNote: () => role !== "observer",
    onOpenNote: () => {},
    onEditNote: () => {},
    onOpenNewNote: () => {},
    onQuickCreateNote: async () => null,
    onRoll: async () => null,
    onLinkNotes: async () => ({ ok: true }),
    onUnlinkNotes: async () => ({ ok: true }),
    onStepClock: async () => ({ ok: true }),
    onArchiveNote: async () => ({ ok: true }),
    onDeleteNote: async () => ({ ok: true }),
    onSwitchTerminalPreset: () => {},
    onExitTerminal: () => exits.push(role),
    onOpenOverlay: () => {},
  });

  for (const role of ["player", "observer"]) {
    const exits = [];
    const ctx = makeCtx(role, exits);
    for (const cmd of ["physical", "tabletop", "exit"]) {
      const res = await executeDosCommand(cmd, ctx);
      assert.equal(exits.length, 0, `${role} must not trigger onExitTerminal via ${cmd}`);
      assert.equal(res.lines[0]?.tone, "error");
      assert.match(res.lines[0]?.text ?? "", /仅 GM/);
    }
    const helpRes = await executeDosCommand("help", ctx);
    assert.equal(
      helpRes.lines.some((line) => /physical \/ exit/.test(line.text)),
      false,
      `${role} help should hide physical / exit`,
    );
  }

  const gmExits = [];
  const gmCtx = makeCtx("gm", gmExits);
  const gmRes = await executeDosCommand("physical", gmCtx);
  assert.deepEqual(gmExits, ["gm"]);
  assert.equal(gmRes.lines[0]?.tone, "ok");
  const gmHelp = await executeDosCommand("help", gmCtx);
  assert.equal(
    gmHelp.lines.some((line) => /physical \/ exit/.test(line.text)),
    true,
  );
});

test("DOS map subcommands handle open, close, floor selection, missing floor, status, and completion", async () => {
  assert.equal(completeDosInput("map c", sampleNotes), "map close");
  assert.equal(completeDosInput("map st", sampleNotes), "map status");

  const opened = [];
  let closedCount = 0;
  const floorSelections = [];

  const ctx = {
    notes: sampleNotes,
    edges: [],
    roomName: "7号掩体",
    joinCode: "SUB-07",
    role: "gm",
    userId: "u-1",
    userName: "GM",
    clockText: "1983 · 02:10",
    musicPlaying: false,
    canEditNote: () => true,
    onOpenNote: () => {},
    onEditNote: () => {},
    onOpenNewNote: () => {},
    onQuickCreateNote: async () => null,
    onRoll: async () => null,
    onLinkNotes: async () => ({ ok: true }),
    onUnlinkNotes: async () => ({ ok: true }),
    onStepClock: async () => ({ ok: true }),
    onArchiveNote: async () => ({ ok: true }),
    onDeleteNote: async () => ({ ok: true }),
    onSwitchTerminalPreset: () => {},
    onExitTerminal: () => {},
    onOpenOverlay: (target) => opened.push(target),
    onCloseMap: () => {
      closedCount += 1;
    },
    onSelectMapFloor: (code) => {
      floorSelections.push(code);
      if (code.toUpperCase() === "B1") {
        return { ok: true, message: "CAD-MAP // 已切换至楼层 [B1] 站台层" };
      }
      return { ok: false, message: `未找到楼层 "${code.toUpperCase()}"（当前可用楼层：B1, B2）` };
    },
    getMapStatus: () => "CAD-MAP // MAP:7 号地铁掩体 · FLOOR:B1 · REV:3 · SYNC:SUBSCRIBED · QUEUE:0",
  };

  const resOpen = await executeDosCommand("map", ctx);
  assert.deepEqual(opened, ["map"]);
  assert.match(resOpen.lines[0]?.text ?? "", /CAD-MAP\.SYS/);

  const resClose = await executeDosCommand("map close", ctx);
  assert.equal(closedCount, 1);
  assert.match(resClose.lines[0]?.text ?? "", /已收起工程蓝图/);

  const resFloorOk = await executeDosCommand("map B1", ctx);
  assert.deepEqual(floorSelections, ["B1"]);
  assert.equal(resFloorOk.lines[0]?.tone, "ok");
  assert.match(resFloorOk.lines[0]?.text ?? "", /\[B1\]/);

  const resFloorMissing = await executeDosCommand("map B9", ctx);
  assert.equal(resFloorMissing.lines[0]?.tone, "warn");
  assert.match(resFloorMissing.lines[0]?.text ?? "", /未找到楼层/);

  const resStatus = await executeDosCommand("map status", ctx);
  assert.equal(resStatus.lines[0]?.tone, "ok");
  assert.match(resStatus.lines[0]?.text ?? "", /FLOOR:B1/);
  assert.ok(resStatus.lines.some((line) => /SURFACE\s+:/.test(line.text)));
  assert.ok(resStatus.lines.some((line) => /BLUEPRINT:/.test(line.text)));
});
