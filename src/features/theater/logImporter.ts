import {
  THEATER_SCRIPT_VERSION,
  type BackdropId,
  type CastMember,
  type DiceOutcomeBadge,
  type LightingPresetId,
  type PuppetPose,
  type PuppetSlot,
  type StageAction,
  type StickerKind,
  type TheaterBeat,
  type TheaterScript,
  type WeatherEffectId,
} from "./ir.ts";

const PALETTE = [
  "#c8523b",
  "#3a7ca5",
  "#8c6239",
  "#5a7d52",
  "#7b5ea7",
  "#b86b2a",
];

const SLOTS_ORDER: PuppetSlot[] = ["left", "right", "center", "far-left", "far-right"];

const PRESET_CYCLE: Array<CastMember["avatarPreset"]> = [
  "detective",
  "scholar",
  "blacksmith",
  "silhouette",
];

const POSE_TAGS: Record<string, PuppetPose> = {
  抖动: "shake",
  激动: "shake",
  翻面: "flip",
  转身: "flip",
  拍倒: "flop",
  倒下: "flop",
  偷看: "peek",
  探头: "peek",
  前倾: "lean",
  弹跳: "bounce",
};

const STICKER_TAGS: Record<string, StickerKind> = {
  流汗: "sweat",
  "💧": "sweat",
  青筋: "vein",
  "💢": "vein",
  惊叹: "bang",
  "❗": "bang",
  问号: "question",
  "❓": "question",
  闪光: "sparkle",
  "✨": "sparkle",
  乌云: "gloom",
  黑线: "gloom",
  大成功: "crit",
  大失败: "fumble",
};

const WEATHER_KEYWORDS: Array<[RegExp, WeatherEffectId]> = [
  [/暴雨|惊雷|雷雨|storm/i, "storm"],
  [/下雨|细雨|雨|rain/i, "rain"],
  [/刮风|微风|大风|风|breeze|wind/i, "breeze"],
  [/烛火|余烬|火星|火|ember/i, "ember"],
  [/震颤|地震|震动|quake/i, "quake"],
  [/失重|异象|漂浮|void/i, "void"],
  [/晴朗|停止|无|none/i, "none"],
];

const LIGHTING_KEYWORDS: Array<[RegExp, LightingPresetId]> = [
  [/午后|树影|afternoon/i, "afternoon"],
  [/台灯|深夜|琥珀|desk_lamp/i, "desk_lamp"],
  [/月夜|薄雾|月光|moonlit/i, "moonlit"],
  [/阴雨|天窗|rainy_skylight/i, "rainy_skylight"],
  [/黄昏|百叶|夕阳|golden_hour/i, "golden_hour"],
  [/刑侦|顶光|白光|forensic/i, "forensic"],
];

function slugId(name: string, index: number): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return ascii ? `cast-${ascii}-${index}` : `cast-${index + 1}`;
}

function detectDiceInLine(
  text: string,
  actorId: string,
): StageAction | null {
  const match = text.match(/(\d+d\d+)\s*=\s*(\d+)/i);
  if (!match) return null;
  const notation = match[1].toLowerCase();
  const total = Number(match[2]);
  let badge: DiceOutcomeBadge = "neutral";
  if (/大成功/.test(text) || (notation === "1d100" && total <= 5)) {
    badge = "crit";
  } else if (/大失败/.test(text) || (notation === "1d100" && total >= 96)) {
    badge = "fumble";
  } else if (/成功/.test(text)) {
    badge = "success";
  } else if (/失败/.test(text)) {
    badge = "fail";
  }
  const skillMatch = text.match(/[「【\[]([^」】\]]{1,16})[」】\]]/);
  const skill = skillMatch ? skillMatch[1] : "检定";
  return {
    type: "dice",
    card: {
      actorId,
      skill,
      notation,
      total,
      badge,
    },
  };
}

export interface ImportLogOptions {
  title?: string;
  chapterTag?: string;
  backdropId?: BackdropId;
  existingCast?: CastMember[];
}

export function parseRawLogToScript(
  rawText: string,
  options: ImportLogOptions = {},
): TheaterScript {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const castMap = new Map<string, CastMember>();
  for (const member of options.existingCast ?? []) {
    castMap.set(member.name, { ...member });
  }
  const storyteller: CastMember = castMap.get("阿灰") ?? {
    id: "storyteller",
    name: "阿灰",
    title: "幕边说书人",
    role: "storyteller",
    accentColor: "#d49b42",
    portraitStyle: "cutout",
    avatarPreset: "storyteller",
  };
  castMap.set(storyteller.name, storyteller);

  const enteredIds = new Set<string>();
  const beats: TheaterBeat[] = [];

  const ensureMember = (rawName: string): CastMember => {
    const cleanName = rawName.replace(/\([^)]*\)$/, "").trim() || "调查员";
    const existing = castMap.get(cleanName);
    if (existing) return existing;
    const nonStoryCount = Array.from(castMap.values()).filter(
      (item) => item.role !== "storyteller",
    ).length;
    const member: CastMember = {
      id: slugId(cleanName, nonStoryCount),
      name: cleanName,
      role: "pc",
      accentColor: PALETTE[nonStoryCount % PALETTE.length],
      portraitStyle: "cutout",
      avatarPreset: PRESET_CYCLE[nonStoryCount % PRESET_CYCLE.length],
      defaultSlot: SLOTS_ORDER[nonStoryCount % SLOTS_ORDER.length],
    };
    castMap.set(cleanName, member);
    return member;
  };

  lines.forEach((rawLine, lineIdx) => {
    if (/^\/落幕/.test(rawLine)) {
      const isSlam = /哐当|急落|slam/i.test(rawLine);
      beats.push({
        id: `imp-${lineIdx + 1}`,
        sourceRef: { logLine: lineIdx + 1 },
        text: isSlam ? "（红幕布哐当落下！）" : "—— 幕落 ——",
        layer: "narration",
        actions: [{ type: "curtain", state: isSlam ? "slam" : "closed" }],
      });
      return;
    }

    const weatherMatch = rawLine.match(/^\/(?:天气|氛围|光影|灯光)[：:\s]+(.+)$/);
    if (weatherMatch) {
      const cueText = weatherMatch[1].trim();
      const weatherHit = WEATHER_KEYWORDS.find(([re]) => re.test(cueText))?.[1];
      const lightingHit = LIGHTING_KEYWORDS.find(([re]) => re.test(cueText))?.[1];
      const actions: StageAction[] = [
        {
          type: "atmosphere",
          weather: weatherHit,
          lightingPreset: lightingHit,
        },
      ];
      if (weatherHit === "storm") {
        actions.push({ type: "impulse", kind: "thunder" });
      } else if (weatherHit === "breeze") {
        actions.push({ type: "impulse", kind: "gust" });
      }
      beats.push({
        id: `imp-${lineIdx + 1}`,
        sourceRef: { logLine: lineIdx + 1 },
        text: `（舞台光影切换：${cueText}）`,
        layer: "narration",
        actions,
      });
      return;
    }

    const storytellerMatch = rawLine.match(/^\/(?:说书人|旁白)[：:]\s*(.+)$/);
    if (storytellerMatch) {
      beats.push({
        id: `imp-${lineIdx + 1}`,
        sourceRef: { logLine: lineIdx + 1 },
        speakerId: storyteller.id,
        text: storytellerMatch[1].trim(),
        layer: "narration",
        actions: [
          {
            type: "storyteller",
            text: storytellerMatch[1].trim(),
            mood: "wry",
          },
        ],
      });
      return;
    }

    let timestamp: string | undefined;
    let working = rawLine;
    const tsMatch = working.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s+(.+)$/);
    if (tsMatch) {
      timestamp = tsMatch[1];
      working = tsMatch[2];
    }

    const dslMatch = working.match(
      /^@?([^\s\[：:]{1,24})(?:\s*\[([^\]]+)\])?\s*[：:]\s*(.+)$/,
    );
    if (!dslMatch) {
      beats.push({
        id: `imp-${lineIdx + 1}`,
        sourceRef: { logLine: lineIdx + 1, timestamp },
        text: working,
        layer: "narration",
        actions: beats.length === 0 ? [{ type: "curtain", state: "open" }] : [],
      });
      return;
    }

    const speakerName = dslMatch[1].trim();
    const tagList = (dslMatch[2] ?? "")
      .split(/[\s,，]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const body = dslMatch[3].trim();
    const isOoc = /^[（(].+[）)]$/.test(body);
    const cleanBody = isOoc ? body.slice(1, -1).trim() : body;
    const member = ensureMember(speakerName);
    const actions: StageAction[] = [];

    if (beats.length === 0) {
      actions.push({ type: "curtain", state: "open" });
    }
    if (!enteredIds.has(member.id) && member.role !== "storyteller") {
      enteredIds.add(member.id);
      actions.push({
        type: "enter",
        castId: member.id,
        slot: member.defaultSlot ?? "center",
        style: "pop",
      });
    }

    for (const tag of tagList) {
      if (POSE_TAGS[tag]) {
        actions.push({
          type: "pose",
          castId: member.id,
          pose: POSE_TAGS[tag],
        });
      }
      if (STICKER_TAGS[tag]) {
        actions.push({
          type: "sticker",
          castId: member.id,
          sticker: STICKER_TAGS[tag],
        });
      }
    }

    const diceAction = detectDiceInLine(cleanBody, member.id);
    if (diceAction) {
      actions.push(diceAction);
      if (
        diceAction.type === "dice" &&
        diceAction.card.badge === "fumble"
      ) {
        actions.push({ type: "pose", castId: member.id, pose: "shake" });
        actions.push({
          type: "sticker",
          castId: member.id,
          sticker: "fumble",
          label: "大失败",
        });
      } else if (
        diceAction.type === "dice" &&
        diceAction.card.badge === "crit"
      ) {
        actions.push({ type: "pose", castId: member.id, pose: "bounce" });
        actions.push({
          type: "sticker",
          castId: member.id,
          sticker: "crit",
          label: "大成功",
        });
      }
    }

    if (isOoc) {
      actions.push({
        type: "ooc",
        author: member.name,
        text: cleanBody,
      });
    }

    beats.push({
      id: `imp-${lineIdx + 1}`,
      sourceRef: { logLine: lineIdx + 1, timestamp },
      speakerId: member.id,
      text: cleanBody,
      layer: isOoc ? "ooc" : "ic",
      autoAdvanceMs: 3600,
      actions,
    });
  });

  if (beats.length === 0) {
    beats.push({
      id: "imp-empty",
      text: "（请粘贴跑团对话 Log 或简易剧本）",
      layer: "narration",
      actions: [{ type: "curtain", state: "open" }],
    });
  }

  return {
    version: THEATER_SCRIPT_VERSION,
    id: `custom-replay-${Date.now()}`,
    title: options.title?.trim() || "自定义纸偶幕间剧场",
    campaignName: "手工导入实录",
    recordedAt: new Date().toISOString().slice(0, 10),
    storytellerId: storyteller.id,
    cast: Array.from(castMap.values()),
    skits: [
      {
        id: "skit-imported-1",
        chapterTag: options.chapterTag?.trim() || "幕间番外",
        title: options.title?.trim() || "跑团实录纸偶短剧",
        backdropId: options.backdropId ?? "tavern-night",
        introAside: "新整理好的跑团名场面已经装进纸偶箱，拉幕开演！",
        beats,
      },
    ],
  };
}
