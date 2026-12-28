import type { TheaterScript } from "./ir.ts";

export function createBlankTheaterScript(roomName?: string): TheaterScript {
  const cleanRoom = roomName?.trim() || "";
  const today = new Date().toISOString().slice(0, 10);
  return {
    version: 1,
    id: `custom-theater-${Date.now().toString(36)}`,
    title: cleanRoom ? `${cleanRoom} · 跑团小剧场` : "未命名 · 跑团小剧场",
    campaignName: cleanRoom || "自定义跑团档案",
    recordedAt: today,
    storytellerId: "kp",
    cast: [
      {
        id: "pc-1",
        name: "调查员 A",
        title: "玩家角色",
        role: "pc",
        accentColor: "#c8523b",
        portraitStyle: "cutout",
        avatarPreset: "silhouette",
        defaultSlot: "left",
      },
      {
        id: "kp",
        name: "守秘人",
        title: "KP / 幕边说书人",
        role: "storyteller",
        accentColor: "#d49b42",
        portraitStyle: "cutout",
        avatarPreset: "storyteller",
        defaultSlot: "far-right",
      },
    ],
    skits: [
      {
        id: "skit-1",
        chapterTag: "幕间其一",
        title: "未命名场次",
        subtitle: "拖入角色或导入跑团记录开始创作",
        backdropId: "archive-study",
        atmosphere: {
          lightingPreset: "afternoon",
          goboPattern: "blinds",
          weather: "none",
          intensity: 0.56,
        },
        beats: [
          {
            id: "b1",
            text: "",
            layer: "narration",
            autoAdvanceMs: 3600,
            actions: [{ type: "curtain", state: "open" }],
          },
        ],
      },
    ],
  };
}

export function isBlankTheaterScript(script: TheaterScript): boolean {
  if (script.skits.length !== 1) return false;
  const skit = script.skits[0];
  if (skit.beats.length !== 1) return false;
  const beat = skit.beats[0];
  if ((beat.text ?? "").trim().length > 0) return false;
  const hasStageContent = beat.actions.some(
    (a) =>
      a.type === "enter" ||
      a.type === "prop_enter" ||
      a.type === "backdrop_enter" ||
      a.type === "dice" ||
      a.type === "group_check" ||
      a.type === "ooc" ||
      a.type === "storyteller",
  );
  return !hasStageContent;
}

export function createDemoTheaterScript(): TheaterScript {
  return {
    version: 1,
    id: "graymist-harbor-ep01",
    title: "灰雾港档案 · 幕间番外剧场",
    campaignName: "灰雾港调查档案",
    recordedAt: "2026-12-24",
    storytellerId: "storyteller",
    cast: [
      {
        id: "lin",
        name: "林雾",
        title: "硬派侦探",
        role: "pc",
        accentColor: "#c8523b",
        portraitStyle: "cutout",
        avatarPreset: "detective",
        defaultSlot: "left",
      },
      {
        id: "su",
        name: "苏澄",
        title: "民俗学者",
        role: "pc",
        accentColor: "#3a7ca5",
        portraitStyle: "cutout",
        avatarPreset: "scholar",
        defaultSlot: "right",
      },
      {
        id: "chen",
        name: "老陈",
        title: "铁匠铺老板",
        role: "npc",
        accentColor: "#8c6239",
        portraitStyle: "cutout",
        avatarPreset: "blacksmith",
        defaultSlot: "far-right",
      },
      {
        id: "storyteller",
        name: "阿灰",
        title: "幕边说书人",
        role: "storyteller",
        accentColor: "#d49b42",
        portraitStyle: "cutout",
        avatarPreset: "storyteller",
      },
    ],
    skits: [
      {
        id: "skit-iron-door",
        chapterTag: "幕间其一",
        title: "关于调查员决定硬踹铁门这件事",
        subtitle: "雨夜旧仓库 · 力量 80 的自信瞬间",
        campaignDate: "1927年10月14日 · 23:18",
        backdropId: "rainy-alley",
        atmosphere: {
          lightingPreset: "rainy_skylight",
          goboPattern: "window",
          weather: "none",
          intensity: 0.72,
        },
        introAside:
          "诸位请坐稳——上回书说到林侦探信誓旦旦“绝对不走寻常路”，结果走上了骨科的康庄大道。",
        beats: [
          {
            id: "b1",
            sourceRef: { logLine: 14, timestamp: "21:08:11" },
            speakerId: "lin",
            text: "别翻钥匙串了，这扇铁门锈得连海风都嫌弃，我一脚就能把它踹成两半！",
            layer: "ic",
            autoAdvanceMs: 3600,
            actions: [
              { type: "curtain", state: "open" },
              { type: "enter", castId: "lin", slot: "left", style: "pop" },
              { type: "sticker", castId: "lin", sticker: "sparkle" },
            ],
          },
          {
            id: "b2",
            sourceRef: { logLine: 16, timestamp: "21:08:25" },
            speakerId: "su",
            text: "等等，门框上贴着防潮封条……而且门把手旁边不是写着「向内拉」吗？",
            layer: "ic",
            autoAdvanceMs: 3600,
            actions: [
              { type: "enter", castId: "su", slot: "right", style: "slide" },
              { type: "pose", castId: "su", pose: "lean" },
              { type: "sticker", castId: "su", sticker: "sweat" },
            ],
          },
          {
            id: "b3",
            sourceRef: {
              logLine: 19,
              timestamp: "21:08:40",
              diceRollId: "roll-door-99",
            },
            speakerId: "lin",
            text: "侦探的字典里没有「拉」字！看好了——力量踹门！",
            layer: "ic",
            autoAdvanceMs: 3400,
            actions: [
              { type: "pose", castId: "lin", pose: "bounce" },
              {
                type: "atmosphere",
                lightingPreset: "moonlit",
                goboPattern: "flora",
                weather: "storm",
                intensity: 0.92,
              },
              { type: "impulse", kind: "thunder" },
              {
                type: "dice",
                card: {
                  actorId: "lin",
                  skill: "力量 · 踹门",
                  notation: "1d100",
                  total: 99,
                  badge: "fumble",
                },
              },
              {
                type: "sticker",
                castId: "lin",
                sticker: "fumble",
                label: "大失败",
              },
            ],
          },
          {
            id: "b4",
            sourceRef: { logLine: 21, timestamp: "21:08:52" },
            speakerId: "lin",
            text: "……嘶，铁门纹丝不动，但我鞋跟卡进了排水沟，整个人像块木板一样背对你们转了过去。",
            layer: "ic",
            autoAdvanceMs: 3800,
            actions: [
              { type: "pose", castId: "lin", pose: "flip" },
              { type: "sticker", castId: "su", sticker: "gloom" },
              {
                type: "ooc",
                author: "老林(PL)",
                text: "我人物卡力量足足 80 啊！！这骰子绝对涂了黄油！",
                paperColor: "yellow",
                avatarCastId: "lin",
                xPct: 5,
                yPct: 8,
              },
            ],
          },
          {
            id: "b5",
            sourceRef: { logLine: 24, timestamp: "21:09:10" },
            speakerId: "chen",
            text: "小伙子，那仓库门没锁，你轻轻一拉就行……顺便，门口的排水箅子赔两块钱。",
            layer: "ic",
            autoAdvanceMs: 3800,
            actions: [
              {
                type: "enter",
                castId: "chen",
                slot: "center",
                style: "pop",
                facing: "left",
              },
              {
                type: "atmosphere",
                lightingPreset: "rainy_skylight",
                goboPattern: "window",
                weather: "none",
                intensity: 0.55,
              },
              { type: "pose", castId: "lin", pose: "flop" },
              { type: "sticker", castId: "chen", sticker: "question" },
              {
                type: "storyteller",
                text: "顺带一提，这已经是林侦探连续第二期跟门过不去了。",
                mood: "wry",
              },
            ],
          },
          {
            id: "b6",
            sourceRef: { logLine: 26, timestamp: "21:09:24" },
            speakerId: "lin",
            text: "喂！红幕布怎么先砸下来了——把这段剪掉！算我求你把这段剪掉啊！",
            layer: "ooc",
            autoAdvanceMs: 3600,
            actions: [
              { type: "curtain", state: "slam" },
              { type: "pose", castId: "lin", pose: "peek" },
              { type: "sticker", castId: "lin", sticker: "vein" },
              {
                type: "storyteller",
                text: "放心，档案室从不私删正史。下回请先看门牌。",
                mood: "wry",
              },
            ],
          },
        ],
      },
      {
        id: "skit-tavern-sanity",
        chapterTag: "幕间其二",
        title: "酒馆里的全员理智危机",
        subtitle: "老灯港酒馆 · 群体检定与 GM 暗骰彩蛋",
        campaignDate: "1927年10月15日 · 00:42",
        backdropId: "tavern-night",
        atmosphere: {
          lightingPreset: "desk_lamp",
          goboPattern: "lamp",
          weather: "ember",
          intensity: 0.65,
        },
        introAside:
          "进了暖烘烘的酒馆本该歇口气，可惜某位学者偏要掀开桌上的油布。",
        beats: [
          {
            id: "t1",
            sourceRef: { logLine: 88, timestamp: "22:14:05" },
            speakerId: "su",
            text: "各位，我刚刚把仓库里带回来的铜盒撬开了，里面有一张会自己渗水的海图……",
            layer: "ic",
            autoAdvanceMs: 3500,
            actions: [
              { type: "curtain", state: "open" },
              { type: "enter", castId: "su", slot: "center", style: "pop" },
              { type: "enter", castId: "lin", slot: "left", style: "slide" },
              {
                type: "enter",
                castId: "chen",
                slot: "right",
                style: "slide",
                facing: "left",
              },
              { type: "sticker", castId: "su", sticker: "bang" },
            ],
          },
          {
            id: "t2",
            sourceRef: {
              logLine: 92,
              timestamp: "22:14:33",
              diceRollId: "check-san-all",
            },
            speakerId: "su",
            text: "线索板弹出全员「理智检定」！三位同时伸手抓起骰子——",
            layer: "narration",
            autoAdvanceMs: 4200,
            actions: [
              { type: "pose", castId: "lin", pose: "shake" },
              { type: "pose", castId: "su", pose: "shake" },
              { type: "pose", castId: "chen", pose: "lean" },
              {
                type: "atmosphere",
                lightingPreset: "moonlit",
                goboPattern: "flora",
                weather: "void",
                intensity: 0.85,
              },
              { type: "impulse", kind: "tremor" },
              {
                type: "group_check",
                title: "群体检定 · 理智检定 (SAN)",
                cards: [
                  {
                    actorId: "lin",
                    skill: "理智",
                    notation: "1d100",
                    total: 12,
                    badge: "success",
                  },
                  {
                    actorId: "su",
                    skill: "理智",
                    notation: "1d100",
                    total: 4,
                    badge: "crit",
                  },
                  {
                    actorId: "chen",
                    skill: "理智",
                    notation: "1d100",
                    total: 97,
                    badge: "fumble",
                  },
                ],
              },
            ],
          },
          {
            id: "t3",
            sourceRef: { logLine: 96, timestamp: "22:15:02" },
            speakerId: "su",
            text: "大成功！我不但没发疯，还一眼认出那是百年前沉船的暗礁坐标！",
            layer: "ic",
            autoAdvanceMs: 3600,
            actions: [
              { type: "pose", castId: "su", pose: "bounce" },
              {
                type: "atmosphere",
                lightingPreset: "golden_hour",
                goboPattern: "blinds",
                weather: "ember",
                intensity: 0.6,
              },
              { type: "sticker", castId: "su", sticker: "crit", label: "大成功" },
              { type: "pose", castId: "chen", pose: "flop" },
              { type: "sticker", castId: "chen", sticker: "gloom" },
              {
                type: "ooc",
                author: "苏澄(PL)",
                text: "学者的尊严终于保住了！",
              },
            ],
          },
          {
            id: "t4",
            sourceRef: { logLine: 101, timestamp: "22:15:40" },
            speakerId: "storyteller",
            text: "幕后悄悄话：其实守秘人当时在暗骰里掷出了 01，铜盒底下还藏着半截红蜡印章——咱们下期再揭晓。",
            layer: "narration",
            autoAdvanceMs: 4200,
            actions: [
              {
                type: "dice",
                card: {
                  actorId: "storyteller",
                  skill: "幕后暗骰 · 异象",
                  notation: "1d100",
                  total: 1,
                  badge: "crit",
                  hiddenSpoiler: true,
                },
              },
              {
                type: "storyteller",
                text: "本场纸偶短剧暂告一段落。想翻哪段旧账，随时点我聊。",
                mood: "warm",
              },
            ],
          },
          {
            id: "t5",
            sourceRef: { logLine: 105, timestamp: "22:16:00" },
            text: "—— 灰雾港幕间剧场 · 完 ——",
            layer: "narration",
            autoAdvanceMs: 3200,
            actions: [
              { type: "curtain", state: "closed" },
              { type: "sfx", sound: "clack" },
            ],
          },
        ],
      },
    ],
  };
}
