import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  buildMemorySeed,
  CURTAIN_STATES,
  defaultAtmosphereForBackdrop,
  DICE_BADGES,
  PUPPET_ENTER_STYLES,
  PUPPET_POSES,
  PUPPET_SLOTS,
  SFX_KINDS,
  STICKER_KINDS,
  type CastMember,
  type CurtainState,
  type CustomLightingOverrides,
  type DiceCardSpec,
  type DiceOutcomeBadge,
  type GoboPatternId,
  type LightingPresetId,
  type PropStageLayer,
  type PuppetEnterStyle,
  type PuppetPose,
  type PuppetSlot,
  type StageAction,
  type StageImpulseKind,
  type StagePropAsset,
  type StickerKind,
  type TheaterMemorySeed,
  type TheaterScript,
  type TheaterSfxKind,
  type WeatherEffectId,
} from "./ir.ts";
import { computeStageState } from "./stageReducer.ts";
import { createDemoTheaterScript } from "./demoScript.ts";
import { parseRawLogToScript } from "./logImporter.ts";
import {
  packTheaterBundle,
  unpackTheaterBundle,
  type BundleAsset,
} from "./zipBundle.ts";
import {
  TheaterStagePlayer,
  type StageViewportLayout,
} from "./TheaterStagePlayer.tsx";
import {
  resolveStageLightingRig,
  THEATER_GOBO_META,
  THEATER_LIGHTING_META,
  THEATER_WEATHER_META,
  type OpenVeilBoardSceneBridge,
} from "./StageAtmosphereLayer.tsx";
import { getPresetPropSvgDataUrl } from "./StageArtwork.tsx";
import { playTheaterSfx } from "./theaterAudio.ts";
import {
  DEFAULT_TRAY_TOPBAR_INSET_TOP,
  resolveTrayTopBar,
  trayTopBarCssVars,
  type IndentRect,
} from "../../ui/PaperDialog";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "../../ui/dismissStack";
import { TabletopLightingProvider } from "../sheets/ui/tabletopLightingContext";
import type { LightingState } from "../../domain/types";

const POSE_LABELS: Record<PuppetPose, string> = {
  idle: "待机",
  talk: "轻晃",
  bounce: "弹跳",
  shake: "抖动",
  flip: "180°翻面",
  lean: "前倾",
  flop: "啪叽拍倒",
  peek: "幕下偷看",
};

const STICKER_LABELS: Record<StickerKind, string> = {
  sweat: "流汗",
  vein: "青筋",
  bang: "惊叹",
  question: "问号",
  sparkle: "闪光",
  gloom: "乌云",
  heart: "心动",
  crit: "大成功章",
  fumble: "大失败章",
};

const CURTAIN_LABELS: Record<CurtainState, string> = {
  open: "拉开幕布",
  closed: "合拢幕布",
  slam: "哐当急落",
  peek: "微留缝隙",
};

const SLOT_LABELS: Record<PuppetSlot, string> = {
  "far-left": "极左",
  left: "左",
  center: "中",
  right: "右",
  "far-right": "极右",
};

const ENTER_STYLE_LABELS: Record<PuppetEnterStyle, string> = {
  pop: "木棍弹出",
  slide: "侧滑上台",
  drop: "悬绳空降",
};

const DICE_BADGE_LABELS: Record<DiceOutcomeBadge, string> = {
  crit: "大成功",
  success: "成功",
  fail: "失败",
  fumble: "大失败",
  neutral: "检定",
};

const SFX_LABELS: Record<TheaterSfxKind, string> = {
  curtain: "拉幕",
  slam: "急落",
  clack: "木棍咔嗒",
  boing: "弹跳",
  stamp: "重盖印章",
  sparkle: "灵光闪现",
  flip: "翻面",
  thunder: "惊雷",
  wind: "阵风",
};

const AVATAR_PRESET_LABELS: Record<
  NonNullable<CastMember["avatarPreset"]>,
  string
> = {
  detective: "侦探风衣",
  scholar: "学者眼镜",
  blacksmith: "魁梧工匠",
  storyteller: "说书礼帽",
  silhouette: "神秘剪影",
};

const ROLE_LABELS: Record<CastMember["role"], string> = {
  pc: "调查员 PC",
  npc: "配角 NPC",
  gm: "守秘人 GM",
  storyteller: "说书人",
};

const CURTAIN_FABRICS = [
  {
    id: "velour_velvet",
    label: "酒红丝绒",
    swatches: ["#7a1f2b", "#2a080d"] as const,
  },
  {
    id: "scuba_suede",
    label: "孔雀蓝麂皮",
    swatches: ["#275c63", "#0a1c20"] as const,
  },
  {
    id: "baize_felt",
    label: "墨绿台呢",
    swatches: ["#1e5e3c", "#0a1a11"] as const,
  },
  {
    id: "hessian_380",
    label: "亚麻粗布",
    swatches: ["#9f8d72", "#2b241a"] as const,
  },
] as const;

const CAST_ACCENT_SWATCHES = [
  "#b84336",
  "#35688c",
  "#2f7657",
  "#8e5a9e",
  "#b57b2a",
  "#5a626b",
] as const;

const SAMPLE_LOG_SNIPPET = `/灯光 阴雨天窗
/天气 下雨
[21:30:02] 林雾 [闪光]：放心，这次我用开锁器，绝对不踹门！
[21:30:14] 苏澄 [流汗]：你手里拿的明明是撬棍……
/天气 暴雨惊雷
[21:30:26] 林雾：看好了！「开锁」1d100 = 98 大失败！
[21:30:35] 林雾 [翻面]：（场外吐槽：撬棍怎么也断了啊！！）
/说书人：看来灰雾港的铁门与林侦探之间，存在某种不可调和的因果律。
/落幕 哐当`;

type InspectorTab = "beats" | "staging" | "import";
type AssetBinTab = "cast" | "props" | "lighting" | "curtain";

const DEFAULT_BUILT_IN_PROPS: StagePropAsset[] = [
  { id: "prop-key", name: "旧铜钥匙", presetIcon: "key", style: "cutout" },
  { id: "prop-lantern", name: "煤油提灯", presetIcon: "lantern", style: "cutout" },
  { id: "prop-revolver", name: "左轮手枪", presetIcon: "revolver", style: "cutout" },
  { id: "prop-letter", name: "火漆密信", presetIcon: "letter", style: "cutout" },
  { id: "prop-watch", name: "怀表", presetIcon: "watch", style: "cutout" },
];

const PROP_LAYER_LABELS: Record<PropStageLayer, string> = {
  front: "台前",
  mid: "中景",
  top: "高处",
};

const PROP_STYLE_LABELS: Record<StagePropAsset["style"], string> = {
  cutout: "白边剪纸",
  polaroid: "拍立得",
  raw: "原图透底",
};

function seedScriptWithDefaultProps(base: TheaterScript): TheaterScript {
  if (base.props && base.props.length > 0) return base;
  return { ...base, props: DEFAULT_BUILT_IN_PROPS.map((p) => ({ ...p })) };
}

function formatTimecode(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = safe / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
}

export interface TabletopTheaterOverlayProps {
  indentRect: IndentRect | null;
  exiting?: boolean;
  initialDirectorOpen?: boolean;
  scene?: any;
  lighting?: LightingState | null;
  sceneBridge?: OpenVeilBoardSceneBridge;
  hasLive3dTabletop?: boolean;
  roomName?: string;
  onClose: () => void;
}

export default function TabletopTheaterOverlay({
  indentRect,
  exiting = false,
  initialDirectorOpen = false,
  scene = null,
  lighting = null,
  sceneBridge,
  hasLive3dTabletop = true,
  roomName,
  onClose,
}: TabletopTheaterOverlayProps) {
  const dismissId = useId();
  const hasDismissStack = useHasDismissStackProvider();

  const [script, setScript] = useState<TheaterScript>(() =>
    seedScriptWithDefaultProps(createDemoTheaterScript()),
  );
  const [assets, setAssets] = useState<Map<string, BundleAsset>>(
    () => new Map(),
  );
  const [memorySeed, setMemorySeed] = useState<TheaterMemorySeed | undefined>(
    undefined,
  );
  const [skitIndex, setSkitIndex] = useState(0);
  const [beatIndex, setBeatIndex] = useState(-1);
  const [autoPlay, setAutoPlay] = useState(false);
  const [directorOpen, setDirectorOpen] = useState(initialDirectorOpen);
  const [stageReady, setStageReady] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("beats");
  const [assetBinTab, setAssetBinTab] = useState<AssetBinTab>("cast");
  const [leftBinOpen, setLeftBinOpen] = useState(true);
  const [skitMetaOpen, setSkitMetaOpen] = useState(false);
  const [selectedActorId, setSelectedActorId] = useState<string>("");
  const [selectedPropId, setSelectedPropId] = useState<string>("");
  const [curtainFabricId, setCurtainFabricId] = useState<string>("velour_velvet");
  const [atmosphereScope, setAtmosphereScope] = useState<"skit" | "beat">(
    "beat",
  );
  const [liveImpulse, setLiveImpulse] = useState<StageImpulseKind | undefined>(
    undefined,
  );
  const [liveImpulseNonce, setLiveImpulseNonce] = useState(0);
  const [rawLogText, setRawLogText] = useState(SAMPLE_LOG_SNIPPET);
  const [importTitle, setImportTitle] = useState("撬棍的悲歌 · 幕间番外");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [busyZip, setBusyZip] = useState(false);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 800,
  }));

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => {
      setViewportSize({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useDismissStackEntry(
    `tabletop-theater-director-${dismissId}`,
    940,
    hasDismissStack && !exiting && directorOpen,
    () => setDirectorOpen(false),
  );
  useDismissStackEntry(
    `tabletop-theater-qa-${dismissId}`,
    930,
    hasDismissStack && !exiting && qaOpen && !directorOpen,
    () => setQaOpen(false),
  );
  useDismissStackEntry(
    `tabletop-theater-${dismissId}`,
    910,
    hasDismissStack && !exiting && !directorOpen && !qaOpen,
    onClose,
  );

  const currentSkit = script.skits[skitIndex] ?? script.skits[0];
  const currentBeat =
    beatIndex >= 0 ? currentSkit.beats[beatIndex] : undefined;
  const effectiveMemorySeed = useMemo(
    () => memorySeed ?? buildMemorySeed(script),
    [memorySeed, script],
  );
  const currentSnapshot = useMemo(
    () => computeStageState(script, skitIndex, beatIndex),
    [script, skitIndex, beatIndex],
  );

  // Active actor selected in the Staging tab (defaults to current beat's speaker or first PC)
  const effectiveActorId = useMemo(() => {
    if (
      selectedActorId &&
      script.cast.some((member) => member.id === selectedActorId)
    ) {
      return selectedActorId;
    }
    if (
      currentBeat?.speakerId &&
      script.cast.some((member) => member.id === currentBeat.speakerId)
    ) {
      return currentBeat.speakerId;
    }
    return (
      script.cast.find((m) => m.role === "pc")?.id ?? script.cast[0]?.id ?? ""
    );
  }, [selectedActorId, script.cast, currentBeat?.speakerId]);

  const updateCurrentSkit = (
    updater: (
      skit: TheaterScript["skits"][number],
    ) => TheaterScript["skits"][number],
  ) => {
    setMemorySeed(undefined);
    setScript((prev) => ({
      ...prev,
      skits: prev.skits.map((skit, idx) =>
        idx === skitIndex ? updater(skit) : skit,
      ),
    }));
  };

  const updateCurrentBeat = (
    updater: (
      beat: TheaterScript["skits"][number]["beats"][number],
    ) => TheaterScript["skits"][number]["beats"][number],
  ) => {
    if (beatIndex < 0) return;
    updateCurrentSkit((skit) => ({
      ...skit,
      beats: skit.beats.map((beat, idx) =>
        idx === beatIndex ? updater(beat) : beat,
      ),
    }));
  };

  const setBeatActionByType = (
    predicate: (action: StageAction) => boolean,
    nextAction: StageAction | null,
  ) => {
    updateCurrentBeat((beat) => {
      const filtered = beat.actions.filter((action) => !predicate(action));
      if (nextAction) filtered.push(nextAction);
      return { ...beat, actions: filtered };
    });
  };

  const handleAddSkit = () => {
    const firstPc =
      script.cast.find((member) => member.role === "pc") ?? script.cast[0];
    const nextNum = script.skits.length + 1;
    const newSkit: TheaterScript["skits"][number] = {
      id: `skit-${Date.now().toString(36)}`,
      chapterTag: `幕间其${nextNum}`,
      title: `新幕间短剧 #${nextNum}`,
      subtitle: "在导演台中编排台词、走位与光影",
      campaignDate: new Date().toISOString().slice(0, 10),
      backdropId: "rainy-alley",
      atmosphere: {
        lightingPreset: "desk_lamp",
        goboPattern: "window",
        weather: "breeze",
        intensity: 0.55,
      },
      introAside: "点击台面或按右方向键拉开两侧丝绒幕布。",
      beats: [
        {
          id: `beat-${Date.now().toString(36)}`,
          speakerId: firstPc?.id,
          text: "灯光亮起，新的一幕就此展开……",
          layer: "ic",
          autoAdvanceMs: 3600,
          actions: firstPc
            ? [
                { type: "curtain", state: "open" },
                {
                  type: "enter",
                  castId: firstPc.id,
                  slot: "center",
                  style: "pop",
                  facing: "right",
                },
                { type: "pose", castId: firstPc.id, pose: "talk" },
              ]
            : [{ type: "curtain", state: "open" }],
        },
      ],
    };
    setMemorySeed(undefined);
    setScript((prev) => ({ ...prev, skits: [...prev.skits, newSkit] }));
    setSkitIndex(script.skits.length);
    setBeatIndex(0);
    setSkitMetaOpen(true);
    setStatusMessage(`已新建幕次《${newSkit.title}》`);
  };

  const handleDeleteCurrentSkit = () => {
    if (script.skits.length <= 1) return;
    const removeIdx = skitIndex;
    const removedTitle = currentSkit.title;
    setMemorySeed(undefined);
    setScript((prev) => ({
      ...prev,
      skits: prev.skits.filter((_, idx) => idx !== removeIdx),
    }));
    setSkitIndex(Math.max(0, removeIdx - 1));
    setBeatIndex(-1);
    setStatusMessage(`已删除幕次《${removedTitle}》`);
  };

  const handleAddBeat = () => {
    const firstPc =
      script.cast.find((member) => member.role === "pc") ?? script.cast[0];
    const nextId = `beat-${Date.now().toString(36)}`;
    const insertIdx = beatIndex < 0 ? currentSkit.beats.length : beatIndex + 1;
    updateCurrentSkit((skit) => {
      const nextBeats = skit.beats.slice();
      nextBeats.splice(insertIdx, 0, {
        id: nextId,
        speakerId: firstPc?.id,
        text: "在这里输入新的角色台词或舞台旁白……",
        layer: "ic",
        autoAdvanceMs: 3600,
        actions: firstPc ? [{ type: "pose", castId: firstPc.id, pose: "talk" }] : [],
      });
      return { ...skit, beats: nextBeats };
    });
    setBeatIndex(insertIdx);
    setStatusMessage(`已在第 ${insertIdx + 1} 拍插入新节拍`);
  };

  const handleDuplicateCurrentBeat = () => {
    if (!currentBeat || beatIndex < 0) return;
    const clone = {
      ...currentBeat,
      id: `beat-${Date.now().toString(36)}`,
      actions: currentBeat.actions.map((a) => ({ ...a })),
    };
    const insertIdx = beatIndex + 1;
    updateCurrentSkit((skit) => {
      const nextBeats = skit.beats.slice();
      nextBeats.splice(insertIdx, 0, clone);
      return { ...skit, beats: nextBeats };
    });
    setBeatIndex(insertIdx);
    setStatusMessage(`已复制为第 ${insertIdx + 1} 拍`);
  };

  const handleMoveCurrentBeat = (delta: -1 | 1) => {
    if (beatIndex < 0) return;
    const targetIdx = beatIndex + delta;
    if (targetIdx < 0 || targetIdx >= currentSkit.beats.length) return;
    updateCurrentSkit((skit) => {
      const nextBeats = skit.beats.slice();
      const [moved] = nextBeats.splice(beatIndex, 1);
      nextBeats.splice(targetIdx, 0, moved);
      return { ...skit, beats: nextBeats };
    });
    setBeatIndex(targetIdx);
  };

  const handleDeleteCurrentBeat = () => {
    if (beatIndex < 0 || currentSkit.beats.length <= 1) return;
    const removedIdx = beatIndex;
    updateCurrentSkit((skit) => ({
      ...skit,
      beats: skit.beats.filter((_, idx) => idx !== removedIdx),
    }));
    setBeatIndex(Math.max(-1, removedIdx - 1));
    setStatusMessage(`已移除第 ${removedIdx + 1} 拍`);
  };

  const handleStageActorAtSlot = (castId: string, slot: PuppetSlot) => {
    if (beatIndex < 0) return;
    const onStageBefore = currentSnapshot.puppets.some(
      (p) => p.castId === castId,
    );
    const existingEnter = currentBeat?.actions.find(
      (a): a is Extract<StageAction, { type: "enter" }> =>
        a.type === "enter" && a.castId === castId,
    );
    if (!onStageBefore || existingEnter) {
      setBeatActionByType(
        (a) =>
          (a.type === "enter" || a.type === "move" || a.type === "exit") &&
          a.castId === castId,
        {
          type: "enter",
          castId,
          slot,
          style: existingEnter?.style ?? "pop",
          facing: existingEnter?.facing ?? (slot.includes("right") ? "left" : "right"),
        },
      );
      setStatusMessage(`已安排上台至「${SLOT_LABELS[slot]}」位`);
    } else {
      setBeatActionByType(
        (a) => (a.type === "move" || a.type === "exit") && a.castId === castId,
        { type: "move", castId, slot },
      );
      setStatusMessage(`已走位至「${SLOT_LABELS[slot]}」位`);
    }
  };

  const handleActorExit = (castId: string) => {
    if (beatIndex < 0) return;
    setBeatActionByType(
      (a) =>
        (a.type === "enter" || a.type === "move" || a.type === "exit") &&
        a.castId === castId,
      { type: "exit", castId, style: "drop" },
    );
    setStatusMessage("已安排角色本拍退场");
  };

  const handleAddCastMember = () => {
    const idx = script.cast.length;
    const color = CAST_ACCENT_SWATCHES[idx % CAST_ACCENT_SWATCHES.length];
    const newMember: CastMember = {
      id: `cast-${Date.now().toString(36)}`,
      name: `新角色 ${idx + 1}`,
      title: "特邀调查员",
      role: "pc",
      accentColor: color,
      portraitStyle: "cutout",
      avatarPreset: "silhouette",
      defaultSlot: "center",
    };
    setMemorySeed(undefined);
    setScript((prev) => ({ ...prev, cast: [...prev.cast, newMember] }));
    setSelectedActorId(newMember.id);
    setStatusMessage(`已新增角色「${newMember.name}」`);
  };

  const handleUpdateCastMember = (
    castId: string,
    patch: Partial<CastMember>,
  ) => {
    setMemorySeed(undefined);
    setScript((prev) => ({
      ...prev,
      cast: prev.cast.map((member) =>
        member.id === castId ? { ...member, ...patch } : member,
      ),
    }));
  };

  const handleDeleteCastMember = (castId: string) => {
    if (script.cast.length <= 1 || castId === script.storytellerId) return;
    const removed = script.cast.find((m) => m.id === castId);
    setMemorySeed(undefined);
    setScript((prev) => ({
      ...prev,
      cast: prev.cast.filter((m) => m.id !== castId),
      skits: prev.skits.map((skit) => ({
        ...skit,
        beats: skit.beats.map((beat) => ({
          ...beat,
          speakerId: beat.speakerId === castId ? undefined : beat.speakerId,
          actions: beat.actions.filter(
            (a) => !("castId" in a && a.castId === castId),
          ),
        })),
      })),
    }));
    setStatusMessage(`已移除角色「${removed?.name ?? castId}」`);
  };

  const applyAtmospherePatch = (patch: {
    lightingPreset?: LightingPresetId;
    goboPattern?: GoboPatternId;
    weather?: WeatherEffectId;
    intensity?: number;
    customLighting?: CustomLightingOverrides | null;
  }) => {
    const applyToBeat = atmosphereScope === "beat" && beatIndex >= 0;
    const resolveCustom = (
      prevCustom: CustomLightingOverrides | undefined,
    ): CustomLightingOverrides | undefined => {
      if (patch.customLighting === null) return undefined;
      if (patch.lightingPreset && !patch.customLighting) return undefined;
      if (!patch.customLighting) return prevCustom;
      return { ...(prevCustom ?? {}), ...patch.customLighting };
    };

    if (applyToBeat) {
      updateCurrentBeat((beat) => {
        const existing = beat.actions.find(
          (a): a is Extract<StageAction, { type: "atmosphere" }> =>
            a.type === "atmosphere",
        );
        const filtered: StageAction[] = beat.actions.filter(
          (a) => a.type !== "atmosphere",
        );
        const nextCustom = resolveCustom(
          existing?.customLighting ?? currentSnapshot.atmosphere.customLighting,
        );
        filtered.push({
          type: "atmosphere",
          lightingPreset:
            patch.lightingPreset ??
            existing?.lightingPreset ??
            currentSnapshot.atmosphere.lightingPreset,
          goboPattern:
            patch.goboPattern ??
            existing?.goboPattern ??
            currentSnapshot.atmosphere.goboPattern,
          weather:
            patch.weather ??
            existing?.weather ??
            currentSnapshot.atmosphere.weather,
          intensity:
            patch.intensity ??
            existing?.intensity ??
            currentSnapshot.atmosphere.intensity,
          ...(nextCustom ? { customLighting: nextCustom } : {}),
        });
        return { ...beat, actions: filtered };
      });
      setStatusMessage(`已更新第 ${beatIndex + 1} 拍的光影参数`);
      return;
    }

    updateCurrentSkit((skit) => {
      const base =
        skit.atmosphere ?? defaultAtmosphereForBackdrop(skit.backdropId);
      const nextCustom = resolveCustom(base.customLighting);
      return {
        ...skit,
        atmosphere: {
          lightingPreset: patch.lightingPreset ?? base.lightingPreset,
          goboPattern: patch.goboPattern ?? base.goboPattern,
          weather: patch.weather ?? base.weather,
          intensity: patch.intensity ?? base.intensity,
          ...(nextCustom ? { customLighting: nextCustom } : {}),
        },
      };
    });
    setStatusMessage(`已更新本幕《${currentSkit.title}》的自定义光影`);
  };

  const triggerStageImpulse = (kind: StageImpulseKind, saveToBeat: boolean) => {
    setLiveImpulse(kind);
    setLiveImpulseNonce((n) => n + 1);
    if (saveToBeat && beatIndex >= 0) {
      setBeatActionByType((action) => action.type === "impulse", {
        type: "impulse",
        kind,
      });
      setStatusMessage(`已将物理冲击写入第 ${beatIndex + 1} 拍`);
    }
  };

  const handleExportZip = async () => {
    setBusyZip(true);
    try {
      const bytes = await packTheaterBundle(script, assets);
      const blob = new Blob([bytes as unknown as BlobPart], {
        type: "application/zip",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${script.id || "veilplay-theater"}.veilplay.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      const kb = (bytes.byteLength / 1024).toFixed(1);
      setStatusMessage(
        `已导出 ${link.download}（${kb} KB · ${assets.size} 份立绘）`,
      );
    } catch (error) {
      setStatusMessage(
        `导出失败：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setBusyZip(false);
    }
  };

  const handleImportZipFile = async (file: File) => {
    setBusyZip(true);
    try {
      const buffer = await file.arrayBuffer();
      const loaded = await unpackTheaterBundle(new Uint8Array(buffer));
      setAutoPlay(false);
      setScript(loaded.script);
      setAssets(loaded.assets);
      setMemorySeed(loaded.memorySeed);
      setSkitIndex(0);
      setBeatIndex(-1);
      setStatusMessage(
        `已载入《${loaded.manifest.title}》（${loaded.manifest.skitCount} 幕 / ${loaded.manifest.beatCount} 拍）`,
      );
    } catch (error) {
      setStatusMessage(
        `导入失败：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setBusyZip(false);
    }
  };

  const handleUploadPortrait = async (castId: string, file: File) => {
    try {
      const extMatch = file.name.toLowerCase().match(/\.(webp|png|jpe?g)$/);
      const ext = extMatch ? extMatch[0] : ".png";
      const mime = file.type || (ext === ".png" ? "image/png" : "image/jpeg");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const assetPath = `assets/puppets/${castId}${ext}`;
      setAssets((prev) => {
        const next = new Map(prev);
        next.set(assetPath, { mime, bytes });
        return next;
      });
      handleUpdateCastMember(castId, { portraitAsset: assetPath });
      setStatusMessage(`已导入角色立绘：${assetPath}`);
    } catch (error) {
      setStatusMessage(
        `上传立绘失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const handleImportCharacterFiles = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    const createdCast: CastMember[] = [];
    const addedAssets: Array<[string, BundleAsset]> = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const extMatch = file.name.toLowerCase().match(/\.(webp|png|jpe?g|svg)$/);
      const ext = extMatch ? extMatch[0] : ".png";
      const mime =
        file.type ||
        (ext === ".svg"
          ? "image/svg+xml"
          : ext === ".png"
            ? "image/png"
            : "image/jpeg");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const id = `cast-${Date.now().toString(36)}-${i}`;
      const assetPath = `assets/puppets/${id}${ext}`;
      const cleanName =
        file.name.replace(/\.[^.]+$/, "").trim().slice(0, 24) ||
        `角色 ${script.cast.length + i + 1}`;
      const color =
        CAST_ACCENT_SWATCHES[
          (script.cast.length + i) % CAST_ACCENT_SWATCHES.length
        ];
      addedAssets.push([assetPath, { mime, bytes }]);
      createdCast.push({
        id,
        name: cleanName,
        title: "自定义角色",
        role: "pc",
        accentColor: color,
        portraitStyle: "cutout",
        portraitAsset: assetPath,
        defaultSlot: "center",
      });
    }
    setAssets((prev) => {
      const next = new Map(prev);
      for (const [k, v] of addedAssets) next.set(k, v);
      return next;
    });
    setMemorySeed(undefined);
    setScript((prev) => ({ ...prev, cast: [...prev.cast, ...createdCast] }));
    const first = createdCast[0];
    if (first) {
      setSelectedActorId(first.id);
      if (beatIndex >= 0) {
        updateCurrentBeat((beat) => ({
          ...beat,
          actions: [
            ...beat.actions,
            { type: "enter", castId: first.id, slot: "center", style: "pop" },
          ],
        }));
      }
      setStatusMessage(
        `已导入 ${createdCast.length} 位角色素材（${first.name} 已上台）`,
      );
    }
  };

  const handleImportPropFiles = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    const createdProps: StagePropAsset[] = [];
    const addedAssets: Array<[string, BundleAsset]> = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const extMatch = file.name.toLowerCase().match(/\.(webp|png|jpe?g|svg)$/);
      const ext = extMatch ? extMatch[0] : ".png";
      const mime =
        file.type ||
        (ext === ".svg"
          ? "image/svg+xml"
          : ext === ".png"
            ? "image/png"
            : "image/jpeg");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const id = `prop-${Date.now().toString(36)}-${i}`;
      const assetPath = `assets/props/${id}${ext}`;
      const cleanName =
        file.name.replace(/\.[^.]+$/, "").trim().slice(0, 24) ||
        `道具 ${i + 1}`;
      addedAssets.push([assetPath, { mime, bytes }]);
      createdProps.push({
        id,
        name: cleanName,
        imageAsset: assetPath,
        style: ext === ".png" || ext === ".webp" || ext === ".svg" ? "raw" : "cutout",
      });
    }
    setAssets((prev) => {
      const next = new Map(prev);
      for (const [k, v] of addedAssets) next.set(k, v);
      return next;
    });
    setScript((prev) => ({
      ...prev,
      props: [...(prev.props ?? DEFAULT_BUILT_IN_PROPS), ...createdProps],
    }));
    const first = createdProps[0];
    if (first) {
      setSelectedPropId(first.id);
      if (beatIndex >= 0) {
        updateCurrentBeat((beat) => ({
          ...beat,
          actions: [
            ...beat.actions.filter(
              (a) =>
                !(
                  (a.type === "prop_enter" || a.type === "prop_exit") &&
                  a.propId === first.id
                ),
            ),
            {
              type: "prop_enter",
              propId: first.id,
              slot: "center",
              layer: "front",
              scale: 1,
              rotation: 0,
            },
          ],
        }));
        setActiveTab("staging");
      }
      setStatusMessage(`已导入 ${createdProps.length} 件道具素材（${first.name} 已放上台）`);
    }
  };

  const propCatalog = script.props ?? DEFAULT_BUILT_IN_PROPS;
  const effectivePropId =
    selectedPropId && propCatalog.some((p) => p.id === selectedPropId)
      ? selectedPropId
      : (currentSnapshot.propsOnStage[0]?.propId ?? propCatalog[0]?.id ?? "");
  const selectedPropAsset = propCatalog.find((p) => p.id === effectivePropId);
  const selectedPropOnStage = currentSnapshot.propsOnStage.find(
    (p) => p.propId === effectivePropId,
  );

  const handleTogglePropOnStage = (propId: string) => {
    if (beatIndex < 0) return;
    setSelectedPropId(propId);
    const isPlaced = currentSnapshot.propsOnStage.some(
      (p) => p.propId === propId,
    );
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: [
        ...beat.actions.filter(
          (a) =>
            !(
              (a.type === "prop_enter" || a.type === "prop_exit") &&
              a.propId === propId
            ),
        ),
        isPlaced
          ? { type: "prop_exit", propId }
          : {
              type: "prop_enter",
              propId,
              slot: "center",
              layer: "front",
              scale: 1,
              rotation: 0,
            },
      ],
    }));
    if (!isPlaced) setActiveTab("staging");
  };

  const handleUpdatePropPlacement = (
    propId: string,
    patch: Partial<{
      slot: PuppetSlot;
      layer: PropStageLayer;
      scale: number;
      rotation: number;
    }>,
  ) => {
    if (beatIndex < 0) return;
    const base = currentSnapshot.propsOnStage.find((p) => p.propId === propId);
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: [
        ...beat.actions.filter(
          (a) =>
            !(
              (a.type === "prop_enter" || a.type === "prop_exit") &&
              a.propId === propId
            ),
        ),
        {
          type: "prop_enter",
          propId,
          slot: patch.slot ?? base?.slot ?? "center",
          layer: patch.layer ?? base?.layer ?? "front",
          scale: patch.scale ?? base?.scale ?? 1,
          rotation: patch.rotation ?? base?.rotation ?? 0,
        },
      ],
    }));
  };

  const handleUpdatePropAsset = (
    propId: string,
    patch: Partial<StagePropAsset>,
  ) => {
    setScript((prev) => ({
      ...prev,
      props: (prev.props ?? DEFAULT_BUILT_IN_PROPS).map((p) =>
        p.id === propId ? { ...p, ...patch } : p,
      ),
    }));
  };

  const handleDeletePropAsset = (propId: string) => {
    setScript((prev) => ({
      ...prev,
      props: (prev.props ?? DEFAULT_BUILT_IN_PROPS).filter(
        (p) => p.id !== propId,
      ),
      skits: prev.skits.map((s) => ({
        ...s,
        beats: s.beats.map((b) => ({
          ...b,
          actions: b.actions.filter(
            (a) =>
              !(
                (a.type === "prop_enter" || a.type === "prop_exit") &&
                a.propId === propId
              ),
          ),
        })),
      })),
    }));
    setStatusMessage("已删除道具素材");
  };

  // Resolved live 3D lighting values for the Custom Lighting Sliders
  const resolvedLightingRig = useMemo(
    () => resolveStageLightingRig(currentSnapshot.atmosphere),
    [currentSnapshot.atmosphere],
  );
  const liveLight = resolvedLightingRig.state;

  const handleImportRawLog = () => {
    const generated = parseRawLogToScript(rawLogText, {
      title: importTitle,
      backdropId: currentSkit.backdropId,
      existingCast: script.cast,
    });
    setAutoPlay(false);
    setScript(generated);
    setMemorySeed(undefined);
    setSkitIndex(0);
    setBeatIndex(0);
    setActiveTab("beats");
    setStatusMessage(
      `已解析《${generated.title}》（${generated.skits[0].beats.length} 拍）并上台`,
    );
  };

  const activeCurtainAction = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "curtain" }> => a.type === "curtain",
  );
  const activeSfxAction = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "sfx" }> => a.type === "sfx",
  );
  const activeDiceAction = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "dice" }> => a.type === "dice",
  );
  const activeOocAction = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "ooc" }> => a.type === "ooc",
  );
  const activeStorytellerAction = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "storyteller" }> =>
      a.type === "storyteller",
  );

  // Per-selected-actor staging state on the current beat
  const selectedActorPuppet = currentSnapshot.puppets.find(
    (p) => p.castId === effectiveActorId,
  );
  const selectedActorEnter = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "enter" }> =>
      a.type === "enter" && a.castId === effectiveActorId,
  );
  const selectedActorPose = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "pose" }> =>
      a.type === "pose" && a.castId === effectiveActorId,
  );
  const selectedActorSticker = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "sticker" }> =>
      a.type === "sticker" && a.castId === effectiveActorId,
  );

  const upsertDiceCard = (patch: Partial<DiceCardSpec>) => {
    if (beatIndex < 0) return;
    const base: DiceCardSpec = activeDiceAction?.card ?? {
      actorId: currentBeat?.speakerId ?? effectiveActorId,
      skill: "侦查检定",
      notation: "1d100",
      total: 42,
      badge: "success",
      hiddenSpoiler: false,
    };
    setBeatActionByType((a) => a.type === "dice", {
      type: "dice",
      card: { ...base, ...patch },
    });
  };

  const topBar = resolveTrayTopBar(indentRect);
  const vw = viewportSize.width;
  const vh = viewportSize.height;
  const trayLeft = indentRect ? Math.max(0, indentRect.left) : 0;
  const trayTop = indentRect ? Math.max(0, indentRect.top) : 0;
  const trayW = indentRect ? Math.max(320, indentRect.width) : vw;
  const trayH = indentRect ? Math.max(240, indentRect.height) : vh;
  const trayRight = Math.max(0, vw - (trayLeft + trayW));
  const trayBottom = Math.max(0, vh - (trayTop + trayH));

  // Compute exact 4-Zone AE / Premiere / Blender NLE Layout strictly inside recessed tray:
  // [Left Asset Bin] | [Center Aspect-Locked Monitor + Transport] | [Right Properties Inspector]
  // [                     Full-Width Bottom 4-Track Multi-Track Timeline                      ]
  const directorActive = directorOpen && stageReady && !exiting;
  const insetX = topBar?.insetX ?? 28;
  const insetTop = topBar?.insetTop ?? DEFAULT_TRAY_TOPBAR_INSET_TOP;
  const topBarH = topBar?.height ?? 28;
  const originX = Math.round(trayLeft + insetX);
  const originY = Math.round(trayTop + insetTop + topBarH + 10);
  const fullW = Math.max(320, Math.round(trayW - insetX * 2));
  const fullH = Math.max(240, Math.round(trayH - (insetTop + topBarH + 10) - 18));

  const dockGap = 12;
  const bottomDockH = Math.round(Math.min(224, Math.max(186, fullH * 0.3)));
  const topRowH = Math.max(168, fullH - bottomDockH - dockGap);
  const leftDockW = leftBinOpen
    ? Math.round(Math.min(238, Math.max(182, fullW * 0.22)))
    : 0;
  const rightDockW = Math.round(Math.min(308, Math.max(236, fullW * 0.28)));
  const monitorTransportH = 28;
  const centerX = originX + (leftDockW > 0 ? leftDockW + dockGap : 0);
  const centerSlotW = Math.max(
    200,
    fullW - rightDockW - dockGap - (leftDockW > 0 ? leftDockW + dockGap : 0),
  );
  const centerSlotH = Math.max(130, topRowH - monitorTransportH - 6);

  const directorScale = Math.min(1, centerSlotW / fullW, centerSlotH / fullH);
  const viewW = directorActive ? Math.round(fullW * directorScale) : fullW;
  const viewH = directorActive ? Math.round(fullH * directorScale) : fullH;
  const viewLeft = directorActive
    ? centerX + Math.round((centerSlotW - viewW) * 0.5)
    : originX;
  const viewTop = directorActive
    ? originY + Math.round((centerSlotH - viewH) * 0.5)
    : originY;

  const stageViewportLayout: StageViewportLayout = {
    originX,
    originY,
    fullW,
    fullH,
    viewLeft,
    viewTop,
    viewW,
    viewH,
    scale: directorActive ? directorScale : 1,
    directorActive,
  };

  const leftDockStyle: CSSProperties = {
    left: `${originX}px`,
    top: `${originY}px`,
    width: `${Math.max(182, leftDockW)}px`,
    height: `${topRowH}px`,
  };

  const monitorTransportStyle: CSSProperties = {
    left: `${centerX}px`,
    top: `${originY + centerSlotH + 6}px`,
    width: `${centerSlotW}px`,
    height: `${monitorTransportH}px`,
  };

  const rightDockStyle: CSSProperties = {
    left: `${originX + fullW - rightDockW}px`,
    top: `${originY}px`,
    width: `${rightDockW}px`,
    height: `${topRowH}px`,
  };

  const bottomDockStyle: CSSProperties = {
    left: `${originX}px`,
    top: `${originY + topRowH + dockGap}px`,
    width: `${fullW}px`,
    height: `${bottomDockH}px`,
  };

  // Cumulative timecodes for the multi-track timeline ruler & Program Monitor readout
  const beatTimelineMetrics = useMemo(() => {
    let cursorMs = 0;
    const entries = currentSkit.beats.map((beat, idx) => {
      const durMs = Math.max(1200, beat.autoAdvanceMs ?? 3600);
      const startMs = cursorMs;
      cursorMs += durMs;
      // Duration-proportional pixel width (34px per second, clamped [104, 210])
      const widthPx = Math.round(
        Math.min(210, Math.max(104, (durMs / 1000) * 34)),
      );
      return { beat, idx, startMs, durMs, widthPx };
    });
    const currentStartMs =
      beatIndex >= 0 && beatIndex < entries.length
        ? entries[beatIndex].startMs
        : 0;
    return { entries, totalMs: cursorMs, currentStartMs };
  }, [currentSkit.beats, beatIndex]);

  const stageStyle: CSSProperties = {
    inset: "0px",
    "--vt-tray-left": `${trayLeft}px`,
    "--vt-tray-top": `${trayTop}px`,
    "--vt-tray-right": `${trayRight}px`,
    "--vt-tray-bottom": `${trayBottom}px`,
    "--frame-safe-top": `${insetTop}px`,
    ...trayTopBarCssVars(indentRect),
  } as CSSProperties;

  const lightingContextValue = useMemo(
    () => ({ scene, lighting }),
    [scene, lighting],
  );

  return (
    <TabletopLightingProvider value={lightingContextValue}>
      <section
        role="region"
        aria-label={roomName ? `${roomName} · 台面小剧场` : "台面小剧场"}
        className={`vt-tabletop-stage ${indentRect ? "projected" : ""} ${
          exiting ? "exiting" : ""
        }`}
        data-state={exiting ? "exiting" : "open"}
        style={stageStyle}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <TheaterStagePlayer
          script={script}
          assets={assets}
          memorySeed={effectiveMemorySeed}
          skitIndex={skitIndex}
          beatIndex={beatIndex}
          onSeek={(nextSkit, nextBeat) => {
            setSkitIndex(nextSkit);
            setBeatIndex(nextBeat);
          }}
          autoPlay={autoPlay}
          onAutoPlayChange={setAutoPlay}
          onClose={onClose}
          directorOpen={directorOpen}
          onToggleDirector={() => {
            setQaOpen(false);
            setDirectorOpen((prev) => !prev);
          }}
          onEnterDirector={() => {
            setQaOpen(false);
            setDirectorOpen(true);
          }}
          qaOpen={qaOpen}
          onQaOpenChange={(next) => {
            if (next) setDirectorOpen(false);
            setQaOpen(next);
          }}
          liveImpulse={liveImpulse}
          liveImpulseNonce={liveImpulseNonce}
          curtainFabricId={curtainFabricId}
          sceneBridge={sceneBridge}
          hasLive3dTabletop={hasLive3dTabletop}
          exiting={exiting}
          onStageReadyChange={setStageReady}
          stageLayout={stageViewportLayout}
          selectedActorId={effectiveActorId}
          onSelectActor={(castId) => {
            setSelectedActorId(castId);
            setActiveTab("staging");
          }}
          selectedPropId={effectivePropId}
          onSelectProp={(propId) => {
            setSelectedPropId(propId);
            setActiveTab("staging");
          }}
          onMoveActorSlot={(slot) => {
            if (!effectiveActorId || beatIndex < 0) return;
            updateCurrentBeat((beat) => {
              const filtered = beat.actions.filter(
                (a) =>
                  !(
                    (a.type === "enter" || a.type === "exit") &&
                    a.castId === effectiveActorId
                  ),
              );
              return {
                ...beat,
                actions: [
                  ...filtered,
                  {
                    type: "enter",
                    castId: effectiveActorId,
                    slot,
                    style: selectedActorEnter?.style ?? "slide",
                    facing: selectedActorEnter?.facing ?? "right",
                  },
                ],
              };
            });
            setActiveTab("staging");
          }}
        />

        <input
          ref={zipInputRef}
          type="file"
          accept=".zip,.veilplay.zip,application/zip"
          className="vt-hidden-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleImportZipFile(file);
            event.target.value = "";
          }}
        />

        {/* ZONE 1: Left Silkscreen Asset & Preset Bin (AE Project / Pr Media / Blender Asset Browser) */}
        <aside
          className={`vt-director-left-dock ${directorActive && leftBinOpen ? "is-open" : ""}`}
          style={leftDockStyle}
          aria-label="剧场素材与预设库"
          aria-hidden={!(directorActive && leftBinOpen)}
        >
          <div className="vt-left-head">
            <div className="vt-drawer-title-group">
              <span className="vt-drawer-kicker">ASSETS BIN</span>
              <strong>素材与预设</strong>
            </div>
            <button
              type="button"
              className="vt-drawer-mini"
              onClick={() => setLeftBinOpen(false)}
              title="收起左侧素材库以扩大监看画幅"
            >
              收起
            </button>
          </div>

          <div className="vt-drawer-tabs vt-drawer-tabs-4" role="tablist">
            {(
              [
                ["cast", "卡司"],
                ["props", "道具"],
                ["lighting", "光影"],
                ["curtain", "幕布"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={assetBinTab === id}
                className={assetBinTab === id ? "is-active" : ""}
                onClick={() => setAssetBinTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="vt-left-body">
            {assetBinTab === "cast" && (
              <div className="vt-drawer-panel">
                <div className="vt-section-head">
                  <span>角色（{script.cast.length}）</span>
                  <div className="vt-inline-actions">
                    <label className="vt-drawer-mini vt-drawer-mini-accent">
                      + 导入图
                      <input
                        type="file"
                        multiple
                        accept="image/png,image/webp,image/jpeg,image/svg+xml"
                        className="vt-hidden-input"
                        onChange={(event) => {
                          if (event.target.files?.length) {
                            void handleImportCharacterFiles(event.target.files);
                          }
                          event.target.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="vt-drawer-mini"
                      onClick={handleAddCastMember}
                    >
                      + 空白
                    </button>
                  </div>
                </div>

                <div className="vt-asset-cast-list">
                  {script.cast.map((member) => {
                    const isOnStage = currentSnapshot.puppets.some(
                      (p) => p.castId === member.id,
                    );
                    const isSelected = effectiveActorId === member.id;
                    return (
                      <div
                        key={member.id}
                        className={`vt-asset-cast-item ${isSelected ? "is-selected" : ""}`}
                      >
                        <div className="vt-asset-cast-top">
                          <button
                            type="button"
                            className="vt-asset-cast-select"
                            onClick={() => {
                              setSelectedActorId(member.id);
                              setActiveTab("staging");
                            }}
                          >
                            <span
                              className="vt-cast-dot"
                              style={{ backgroundColor: member.accentColor }}
                            />
                            <span className="vt-asset-cast-name">
                              {member.name}
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`vt-drawer-mini ${isOnStage ? "is-active-mini" : ""}`}
                            disabled={beatIndex < 0}
                            onClick={() => {
                              setSelectedActorId(member.id);
                              if (isOnStage) {
                                updateCurrentBeat((beat) => ({
                                  ...beat,
                                  actions: [
                                    ...beat.actions.filter(
                                      (a) =>
                                        !(
                                          (a.type === "enter" || a.type === "exit") &&
                                          a.castId === member.id
                                        ),
                                    ),
                                    { type: "exit", castId: member.id },
                                  ],
                                }));
                              } else {
                                updateCurrentBeat((beat) => ({
                                  ...beat,
                                  actions: [
                                    ...beat.actions.filter(
                                      (a) =>
                                        !(
                                          (a.type === "enter" || a.type === "exit") &&
                                          a.castId === member.id
                                        ),
                                    ),
                                    {
                                      type: "enter",
                                      castId: member.id,
                                      slot: "center",
                                      style: "pop",
                                    },
                                  ],
                                }));
                                setActiveTab("staging");
                              }
                            }}
                          >
                            {isOnStage ? "离场" : "+ 上台"}
                          </button>
                        </div>

                        {isSelected && (
                          <div className="vt-asset-cast-edit">
                            <input
                              type="text"
                              className="vt-compact-input"
                              value={member.name}
                              aria-label="角色名"
                              onChange={(e) =>
                                handleUpdateCastMember(member.id, {
                                  name: e.target.value,
                                })
                              }
                            />
                            <div className="vt-swatch-row">
                              {CAST_ACCENT_SWATCHES.map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  className={`vt-color-dot ${
                                    member.accentColor === hex ? "is-active" : ""
                                  }`}
                                  style={{ backgroundColor: hex }}
                                  aria-label={`主题色 ${hex}`}
                                  onClick={() =>
                                    handleUpdateCastMember(member.id, {
                                      accentColor: hex,
                                    })
                                  }
                                />
                              ))}
                            </div>
                            <div className="vt-cast-controls">
                              <label className="vt-upload-chip">
                                立绘
                                <input
                                  type="file"
                                  accept="image/png,image/webp,image/jpeg"
                                  className="vt-hidden-input"
                                  onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    if (file)
                                      void handleUploadPortrait(member.id, file);
                                    event.target.value = "";
                                  }}
                                />
                              </label>
                              {member.id !== script.storytellerId &&
                                script.cast.length > 1 && (
                                  <button
                                    type="button"
                                    className="vt-drawer-mini vt-drawer-mini-danger"
                                    onClick={() =>
                                      handleDeleteCastMember(member.id)
                                    }
                                  >
                                    删
                                  </button>
                                )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="vt-chip-group">
                  <span className="vt-chip-label">快捷添加道具到本拍</span>
                  <div className="vt-chip-grid">
                    <button
                      type="button"
                      className={`vt-chip-btn ${activeDiceAction ? "is-active" : ""}`}
                      disabled={beatIndex < 0}
                      onClick={() => {
                        if (!activeDiceAction) upsertDiceCard({});
                        setActiveTab("staging");
                      }}
                    >
                      + 检定骰卡
                    </button>
                    <button
                      type="button"
                      className={`vt-chip-btn ${activeOocAction ? "is-active" : ""}`}
                      disabled={beatIndex < 0}
                      onClick={() => {
                        if (!activeOocAction) {
                          setBeatActionByType((a) => a.type === "ooc", {
                            type: "ooc",
                            author: "场外(PL)",
                            text: "这一骰绝对有问题！",
                          });
                        }
                        setActiveTab("staging");
                      }}
                    >
                      + 场外贴
                    </button>
                    <button
                      type="button"
                      className={`vt-chip-btn ${activeStorytellerAction ? "is-active" : ""}`}
                      disabled={beatIndex < 0}
                      onClick={() => {
                        if (!activeStorytellerAction) {
                          setBeatActionByType((a) => a.type === "storyteller", {
                            type: "storyteller",
                            text: "说书人轻摇折扇，卖了个关子。",
                            mood: "wry",
                          });
                        }
                        setActiveTab("staging");
                      }}
                    >
                      + 说书人
                    </button>
                  </div>
                </div>
              </div>
            )}

            {assetBinTab === "props" && (
              <div className="vt-drawer-panel">
                <div className="vt-section-head">
                  <span>道具库（{propCatalog.length}）</span>
                  <label className="vt-drawer-mini vt-drawer-mini-accent">
                    + 导入道具图
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/webp,image/jpeg,image/svg+xml"
                      className="vt-hidden-input"
                      onChange={(event) => {
                        if (event.target.files?.length) {
                          void handleImportPropFiles(event.target.files);
                        }
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>

                <div className="vt-asset-cast-list">
                  {propCatalog.map((prop) => {
                    const isPlaced = currentSnapshot.propsOnStage.some(
                      (p) => p.propId === prop.id,
                    );
                    const isSelected = effectivePropId === prop.id;
                    const thumb = prop.presetIcon
                      ? getPresetPropSvgDataUrl(prop.presetIcon)
                      : undefined;
                    return (
                      <div
                        key={prop.id}
                        className={`vt-asset-cast-item ${isSelected ? "is-selected" : ""}`}
                      >
                        <div className="vt-asset-cast-top">
                          <button
                            type="button"
                            className="vt-asset-cast-select"
                            onClick={() => {
                              setSelectedPropId(prop.id);
                              setActiveTab("staging");
                            }}
                          >
                            {thumb ? (
                              <img
                                src={thumb}
                                alt=""
                                className="vt-prop-mini-thumb"
                              />
                            ) : (
                              <span className="vt-mini-badge">图</span>
                            )}
                            <span className="vt-asset-cast-name">
                              {prop.name}
                            </span>
                          </button>
                          <button
                            type="button"
                            className={`vt-drawer-mini ${isPlaced ? "is-active-mini" : ""}`}
                            disabled={beatIndex < 0}
                            onClick={() => handleTogglePropOnStage(prop.id)}
                          >
                            {isPlaced ? "收起" : "+ 上台"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="vt-chip-group">
                  <span className="vt-chip-label">快捷台面道具卡</span>
                  <div className="vt-chip-grid">
                    <button
                      type="button"
                      className={`vt-chip-btn ${activeDiceAction ? "is-active" : ""}`}
                      disabled={beatIndex < 0}
                      onClick={() => {
                        if (!activeDiceAction) upsertDiceCard({});
                        setActiveTab("staging");
                      }}
                    >
                      + 检定骰卡
                    </button>
                    <button
                      type="button"
                      className={`vt-chip-btn ${activeOocAction ? "is-active" : ""}`}
                      disabled={beatIndex < 0}
                      onClick={() => {
                        if (!activeOocAction) {
                          setBeatActionByType((a) => a.type === "ooc", {
                            type: "ooc",
                            author: "场外(PL)",
                            text: "这一骰绝对有问题！",
                          });
                        }
                        setActiveTab("staging");
                      }}
                    >
                      + 场外贴
                    </button>
                    <button
                      type="button"
                      className={`vt-chip-btn ${activeStorytellerAction ? "is-active" : ""}`}
                      disabled={beatIndex < 0}
                      onClick={() => {
                        if (!activeStorytellerAction) {
                          setBeatActionByType((a) => a.type === "storyteller", {
                            type: "storyteller",
                            text: "说书人轻摇折扇，卖了个关子。",
                            mood: "wry",
                          });
                        }
                        setActiveTab("staging");
                      }}
                    >
                      + 说书人
                    </button>
                  </div>
                </div>
              </div>
            )}

            {assetBinTab === "lighting" && (
              <div className="vt-drawer-panel">
                <div className="vt-scope-row">
                  <span>范围</span>
                  <div className="vt-seg-toggle">
                    <button
                      type="button"
                      className={atmosphereScope === "beat" ? "is-active" : ""}
                      disabled={beatIndex < 0}
                      onClick={() => setAtmosphereScope("beat")}
                    >
                      本拍
                    </button>
                    <button
                      type="button"
                      className={atmosphereScope === "skit" ? "is-active" : ""}
                      onClick={() => setAtmosphereScope("skit")}
                    >
                      整幕
                    </button>
                  </div>
                </div>

                <div className="vt-chip-group">
                  <span className="vt-chip-label">台面主光</span>
                  <div className="vt-preset-grid-1">
                    {THEATER_LIGHTING_META.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`vt-preset-card ${
                          currentSnapshot.atmosphere.lightingPreset === preset.id
                            ? "is-active"
                            : ""
                        }`}
                        onClick={() =>
                          applyAtmospherePatch({ lightingPreset: preset.id })
                        }
                      >
                        <span
                          className="vt-preset-swatch"
                          style={{
                            background: `linear-gradient(135deg, ${preset.swatches[0]}, ${preset.swatches[1]})`,
                          }}
                        />
                        <span className="vt-preset-name">{preset.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vt-chip-group">
                  <span className="vt-chip-label">投影影型（Gobo）</span>
                  <div className="vt-chip-grid">
                    {THEATER_GOBO_META.map((gobo) => (
                      <button
                        key={gobo.id}
                        type="button"
                        className={`vt-chip-btn ${
                          currentSnapshot.atmosphere.goboPattern === gobo.id
                            ? "is-active"
                            : ""
                        }`}
                        onClick={() =>
                          applyAtmospherePatch({ goboPattern: gobo.id })
                        }
                      >
                        {gobo.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vt-chip-group">
                  <div className="vt-section-head">
                    <span className="vt-chip-label">自定义光影精调</span>
                    {currentSnapshot.atmosphere.customLighting && (
                      <button
                        type="button"
                        className="vt-drawer-mini"
                        onClick={() =>
                          applyAtmospherePatch({ customLighting: null })
                        }
                      >
                        重置
                      </button>
                    )}
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      光源方位 <strong>{Math.round(liveLight.azimuth)}°</strong>
                    </span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={Math.round(liveLight.azimuth)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: { azimuth: Number(e.target.value) },
                        })
                      }
                    />
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      光源仰角{" "}
                      <strong>{Math.round(liveLight.elevation)}°</strong>
                    </span>
                    <input
                      type="range"
                      min={15}
                      max={82}
                      value={Math.round(liveLight.elevation)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: { elevation: Number(e.target.value) },
                        })
                      }
                    />
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      色温 <strong>{Math.round(liveLight.warmth)}K</strong>
                    </span>
                    <input
                      type="range"
                      min={2400}
                      max={8500}
                      step={50}
                      value={Math.round(liveLight.warmth)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: { warmth: Number(e.target.value) },
                        })
                      }
                    />
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      主光亮度{" "}
                      <strong>{Math.round(liveLight.brightness * 100)}%</strong>
                    </span>
                    <input
                      type="range"
                      min={45}
                      max={135}
                      value={Math.round(liveLight.brightness * 100)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: {
                            brightness: Number(e.target.value) / 100,
                          },
                        })
                      }
                    />
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      明暗对比{" "}
                      <strong>{Math.round(liveLight.contrast * 100)}%</strong>
                    </span>
                    <input
                      type="range"
                      min={50}
                      max={165}
                      value={Math.round(liveLight.contrast * 100)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: {
                            contrast: Number(e.target.value) / 100,
                          },
                        })
                      }
                    />
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      影型浓度{" "}
                      <strong>{Math.round(liveLight.goboOpacity * 100)}%</strong>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(liveLight.goboOpacity * 100)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: {
                            goboOpacity: Number(e.target.value) / 100,
                          },
                        })
                      }
                    />
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      影型柔焦{" "}
                      <strong>{Number(liveLight.goboSoft).toFixed(1)}</strong>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={25}
                      value={Math.round(Number(liveLight.goboSoft) * 10)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: {
                            goboSoft: Number(e.target.value) / 10,
                          },
                        })
                      }
                    />
                  </div>

                  <div className="vt-slider-row">
                    <span>
                      影型摇曳{" "}
                      <strong>{Math.round(liveLight.goboSway * 100)}%</strong>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={120}
                      value={Math.round(liveLight.goboSway * 100)}
                      onChange={(e) =>
                        applyAtmospherePatch({
                          customLighting: {
                            goboSway: Number(e.target.value) / 100,
                          },
                        })
                      }
                    />
                  </div>

                  <div className="vt-grid-2">
                    <label className="vt-check-row">
                      <input
                        type="checkbox"
                        checked={Boolean(liveLight.clouds)}
                        onChange={(e) =>
                          applyAtmospherePatch({
                            customLighting: { clouds: e.target.checked },
                          })
                        }
                      />
                      <span>云影</span>
                    </label>
                    <label className="vt-check-row">
                      <input
                        type="checkbox"
                        checked={Boolean(liveLight.dustEnabled)}
                        onChange={(e) =>
                          applyAtmospherePatch({
                            customLighting: { dustEnabled: e.target.checked },
                          })
                        }
                      />
                      <span>微尘</span>
                    </label>
                  </div>
                </div>

                <div className="vt-chip-group">
                  <span className="vt-chip-label">台面原生氛围</span>
                  <div className="vt-preset-grid-1">
                    {THEATER_WEATHER_META.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        className={`vt-preset-card ${
                          currentSnapshot.atmosphere.weather === w.id
                            ? "is-active"
                            : ""
                        }`}
                        onClick={() => applyAtmospherePatch({ weather: w.id })}
                      >
                        <span
                          className="vt-preset-swatch"
                          style={{
                            background: `linear-gradient(135deg, ${w.swatches[0]}, ${w.swatches[1]})`,
                          }}
                        />
                        <span className="vt-preset-name">{w.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vt-slider-row">
                  <span>
                    强度{" "}
                    <strong>
                      {Math.round(currentSnapshot.atmosphere.intensity * 100)}%
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={Math.round(currentSnapshot.atmosphere.intensity * 100)}
                    onChange={(event) =>
                      applyAtmospherePatch({
                        intensity: Number(event.target.value) / 100,
                      })
                    }
                  />
                </div>

                <div className="vt-impulse-grid">
                  {(
                    [
                      ["thunder", "雷光"],
                      ["tremor", "震台"],
                    ] as const
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      className="vt-chip-btn"
                      onClick={() =>
                        triggerStageImpulse(
                          kind,
                          atmosphereScope === "beat" && beatIndex >= 0,
                        )
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {assetBinTab === "curtain" && (
              <div className="vt-drawer-panel">
                <div className="vt-chip-group">
                  <span className="vt-chip-label">3D 幕布织物（1K PBR）</span>
                  <div className="vt-preset-grid-1">
                    {CURTAIN_FABRICS.map((fabric) => (
                      <button
                        key={fabric.id}
                        type="button"
                        className={`vt-preset-card ${
                          curtainFabricId === fabric.id ? "is-active" : ""
                        }`}
                        onClick={() => {
                          setCurtainFabricId(fabric.id);
                          setStatusMessage(`已切换幕布织物：${fabric.label}`);
                        }}
                      >
                        <span
                          className="vt-preset-swatch"
                          style={{
                            background: `linear-gradient(135deg, ${fabric.swatches[0]}, ${fabric.swatches[1]})`,
                          }}
                        />
                        <span className="vt-preset-name">{fabric.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {currentBeat && (
                  <div className="vt-chip-group">
                    <span className="vt-chip-label">本拍幕布动作</span>
                    <div className="vt-chip-grid">
                      <button
                        type="button"
                        className={`vt-chip-btn ${!activeCurtainAction ? "is-active" : ""}`}
                        onClick={() =>
                          setBeatActionByType((a) => a.type === "curtain", null)
                        }
                      >
                        保持
                      </button>
                      {CURTAIN_STATES.map((cState) => (
                        <button
                          key={cState}
                          type="button"
                          className={`vt-chip-btn ${
                            activeCurtainAction?.state === cState
                              ? "is-active"
                              : ""
                          }`}
                          onClick={() =>
                            setBeatActionByType((a) => a.type === "curtain", {
                              type: "curtain",
                              state: cState,
                            })
                          }
                        >
                          {CURTAIN_LABELS[cState]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* ZONE 2B: Center Program Monitor Transport & Timecode Strip (Pr / AE Program Monitor) */}
        {directorActive && (
          <div
            className="vt-monitor-transport"
            style={monitorTransportStyle}
            aria-label="监看窗口播控条"
          >
            <div className="vt-monitor-tc">
              {!leftBinOpen && (
                <button
                  type="button"
                  className="vt-drawer-mini"
                  onClick={() => setLeftBinOpen(true)}
                  title="展开左侧素材与预设库"
                >
                  素材库
                </button>
              )}
              <span className="vt-timecode">
                {formatTimecode(beatTimelineMetrics.currentStartMs)} /{" "}
                {formatTimecode(beatTimelineMetrics.totalMs)}
              </span>
            </div>

            <div className="vt-monitor-btns">
              <button
                type="button"
                className="vt-ctrl-btn"
                title="跳至第一拍"
                disabled={beatIndex <= 0}
                onClick={() => {
                  setAutoPlay(false);
                  setBeatIndex(0);
                }}
              >
                |◀
              </button>
              <button
                type="button"
                className="vt-ctrl-btn"
                title="上一拍"
                disabled={skitIndex === 0 && beatIndex <= 0}
                onClick={() => {
                  setAutoPlay(false);
                  if (beatIndex > 0) setBeatIndex(beatIndex - 1);
                  else if (skitIndex > 0) {
                    const prevSkit = script.skits[skitIndex - 1];
                    setSkitIndex(skitIndex - 1);
                    setBeatIndex(Math.max(0, prevSkit.beats.length - 1));
                  }
                }}
              >
                ‹
              </button>
              <button
                type="button"
                className={`vt-ctrl-btn vt-ctrl-primary ${autoPlay ? "is-playing" : ""}`}
                onClick={() => setAutoPlay((prev) => !prev)}
              >
                {autoPlay ? "❚❚ 暂停" : "▶ 试映"}
              </button>
              <button
                type="button"
                className="vt-ctrl-btn"
                title="下一拍"
                disabled={
                  skitIndex >= script.skits.length - 1 &&
                  beatIndex >= currentSkit.beats.length - 1
                }
                onClick={() => {
                  setAutoPlay(false);
                  if (beatIndex < currentSkit.beats.length - 1) {
                    setBeatIndex(beatIndex + 1);
                  } else if (skitIndex < script.skits.length - 1) {
                    setSkitIndex(skitIndex + 1);
                    setBeatIndex(0);
                  }
                }}
              >
                ›
              </button>
              <button
                type="button"
                className="vt-ctrl-btn"
                title="跳至最后一拍"
                disabled={beatIndex >= currentSkit.beats.length - 1}
                onClick={() => {
                  setAutoPlay(false);
                  setBeatIndex(currentSkit.beats.length - 1);
                }}
              >
                ▶|
              </button>
            </div>
          </div>
        )}

        {/* ZONE 3: Right Silkscreen Properties Inspector (AE Effect Controls / Blender Properties) */}
        <aside
          className={`vt-director-drawer ${directorActive ? "is-open" : ""}`}
          style={rightDockStyle}
          aria-label="属性检视器"
          aria-hidden={!directorActive}
        >
          <div className="vt-drawer-head">
            <div className="vt-drawer-title-group">
              <span className="vt-drawer-kicker">INSPECTOR</span>
              <strong>属性检视</strong>
            </div>
            <div className="vt-drawer-head-actions">
              <button
                type="button"
                className="vt-drawer-mini"
                disabled={busyZip}
                onClick={() => zipInputRef.current?.click()}
                title="导入 .veilplay.zip 剧场包"
              >
                导入
              </button>
              <button
                type="button"
                className="vt-drawer-mini vt-drawer-mini-accent"
                disabled={busyZip}
                onClick={() => void handleExportZip()}
                title="导出完整 .veilplay.zip 剧场包"
              >
                {busyZip ? "打包中" : "导出"}
              </button>
              <button
                type="button"
                className="vt-drawer-mini"
                onClick={() => {
                  setAutoPlay(false);
                  setScript(createDemoTheaterScript());
                  setAssets(new Map());
                  setMemorySeed(undefined);
                  setSkitIndex(0);
                  setBeatIndex(0);
                  setStatusMessage("已重置回内置示例剧场");
                }}
                title="重置为内置示例剧场"
              >
                重置
              </button>
            </div>
          </div>

          {statusMessage && (
            <div className="vt-drawer-status" role="status">
              <span className="vt-drawer-status-dot" />
              <span>{statusMessage}</span>
            </div>
          )}

          <div className="vt-drawer-tabs vt-drawer-tabs-3" role="tablist">
            {(
              [
                ["beats", "本拍"],
                ["staging", "调度"],
                ["import", "导入"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={activeTab === id ? "is-active" : ""}
                onClick={() => setActiveTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="vt-drawer-body">
            {/* TAB 1: CURRENT BEAT & SKIT METADATA INSPECTOR (Timeline strip lives in Bottom Dock) */}
            {activeTab === "beats" && (
              <div className="vt-drawer-panel">
                {skitMetaOpen && (
                  <div className="vt-subcard">
                    <div className="vt-grid-2">
                      <label className="vt-field-stack">
                        <span>幕号</span>
                        <input
                          type="text"
                          value={currentSkit.chapterTag}
                          onChange={(e) =>
                            updateCurrentSkit((s) => ({
                              ...s,
                              chapterTag: e.target.value,
                            }))
                          }
                        />
                      </label>
                      <label className="vt-field-stack">
                        <span>档案日期</span>
                        <input
                          type="text"
                          value={currentSkit.campaignDate ?? ""}
                          onChange={(e) =>
                            updateCurrentSkit((s) => ({
                              ...s,
                              campaignDate: e.target.value,
                            }))
                          }
                        />
                      </label>
                    </div>
                    <label className="vt-field-stack">
                      <span>剧目主标题</span>
                      <input
                        type="text"
                        value={currentSkit.title}
                        onChange={(e) =>
                          updateCurrentSkit((s) => ({
                            ...s,
                            title: e.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="vt-field-stack">
                      <span>副标题 / 场次注记</span>
                      <input
                        type="text"
                        value={currentSkit.subtitle ?? ""}
                        onChange={(e) =>
                          updateCurrentSkit((s) => ({
                            ...s,
                            subtitle: e.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="vt-field-stack">
                      <span>启幕导语</span>
                      <input
                        type="text"
                        value={currentSkit.introAside ?? ""}
                        onChange={(e) =>
                          updateCurrentSkit((s) => ({
                            ...s,
                            introAside: e.target.value,
                          }))
                        }
                      />
                    </label>
                  </div>
                )}

                {currentBeat ? (
                  <div className="vt-beat-inspector">
                    <div className="vt-section-head">
                      <span>第 {beatIndex + 1} 拍 · 台词与节奏</span>
                      {currentSkit.beats.length > 1 && (
                        <button
                          type="button"
                          className="vt-drawer-mini vt-drawer-mini-danger"
                          onClick={handleDeleteCurrentBeat}
                        >
                          删除此拍
                        </button>
                      )}
                    </div>

                    <div className="vt-inline-fields">
                      <select
                        aria-label="发言角色"
                        value={currentBeat.speakerId ?? ""}
                        onChange={(event) => {
                          const nextSpeaker = event.target.value || undefined;
                          updateCurrentBeat((beat) => ({
                            ...beat,
                            speakerId: nextSpeaker,
                          }));
                          if (nextSpeaker) setSelectedActorId(nextSpeaker);
                        }}
                      >
                        <option value="">舞台旁白</option>
                        {script.cast.map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.name}
                          </option>
                        ))}
                      </select>

                      <div className="vt-seg-toggle">
                        {(
                          [
                            ["ic", "戏内"],
                            ["ooc", "场外"],
                            ["narration", "旁白"],
                          ] as const
                        ).map(([layer, label]) => (
                          <button
                            key={layer}
                            type="button"
                            className={
                              (currentBeat.layer ?? "ic") === layer
                                ? "is-active"
                                : ""
                            }
                            onClick={() =>
                              updateCurrentBeat((beat) => ({ ...beat, layer }))
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <textarea
                      rows={3}
                      value={currentBeat.text ?? ""}
                      onChange={(event) => {
                        const nextText = event.target.value;
                        updateCurrentBeat((beat) => ({
                          ...beat,
                          text: nextText,
                        }));
                      }}
                    />

                    <div className="vt-grid-2">
                      <label className="vt-field-stack">
                        <span>原话时间标记</span>
                        <input
                          type="text"
                          placeholder="如 21:08:11"
                          value={currentBeat.sourceRef?.timestamp ?? ""}
                          onChange={(e) =>
                            updateCurrentBeat((beat) => ({
                              ...beat,
                              sourceRef: {
                                ...beat.sourceRef,
                                timestamp: e.target.value || undefined,
                              },
                            }))
                          }
                        />
                      </label>
                      <label className="vt-field-stack">
                        <span>
                          自动放映停留{" "}
                          {((currentBeat.autoAdvanceMs ?? 3600) / 1000).toFixed(
                            1,
                          )}
                          s
                        </span>
                        <input
                          type="range"
                          min={1500}
                          max={7500}
                          step={300}
                          value={currentBeat.autoAdvanceMs ?? 3600}
                          onChange={(e) =>
                            updateCurrentBeat((beat) => ({
                              ...beat,
                              autoAdvanceMs: Number(e.target.value),
                            }))
                          }
                        />
                      </label>
                    </div>

                    <div className="vt-chip-group">
                      <span className="vt-chip-label">3D 丝绒幕布调度</span>
                      <div className="vt-chip-grid">
                        <button
                          type="button"
                          className={`vt-chip-btn ${!activeCurtainAction ? "is-active" : ""}`}
                          onClick={() =>
                            setBeatActionByType(
                              (action) => action.type === "curtain",
                              null,
                            )
                          }
                        >
                          保持不变
                        </button>
                        {CURTAIN_STATES.map((state) => (
                          <button
                            key={state}
                            type="button"
                            className={`vt-chip-btn ${
                              activeCurtainAction?.state === state
                                ? "is-active"
                                : ""
                            }`}
                            onClick={() =>
                              setBeatActionByType(
                                (action) => action.type === "curtain",
                                { type: "curtain", state },
                              )
                            }
                          >
                            {CURTAIN_LABELS[state]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="vt-chip-group">
                      <span className="vt-chip-label">
                        本拍剧场音效（点击试听并写入）
                      </span>
                      <div className="vt-chip-grid">
                        <button
                          type="button"
                          className={`vt-chip-btn ${!activeSfxAction ? "is-active" : ""}`}
                          onClick={() =>
                            setBeatActionByType((a) => a.type === "sfx", null)
                          }
                        >
                          无
                        </button>
                        {SFX_KINDS.map((sound) => (
                          <button
                            key={sound}
                            type="button"
                            className={`vt-chip-btn ${
                              activeSfxAction?.sound === sound
                                ? "is-active"
                                : ""
                            }`}
                            onClick={() => {
                              playTheaterSfx(sound, false);
                              setBeatActionByType((a) => a.type === "sfx", {
                                type: "sfx",
                                sound,
                              });
                            }}
                          >
                            {SFX_LABELS[sound]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="vt-drawer-hint">
                    当前停在「启幕节目单」。点击上方「节目单」可编辑封面信息，或选中任意节拍进入编排。
                  </p>
                )}
              </div>
            )}

            {/* TAB 2: FULL STAGING, BLOCKING, DICE, OOC & STORYTELLER */}
            {activeTab === "staging" && (
              <div className="vt-drawer-panel">
                {!currentBeat ? (
                  <p className="vt-drawer-hint">
                    请先在「幕与拍」中选择一个节拍（或点击台面启幕），即可编排角色上下场走位、动作贴纸、木棍骰签、OOC 便利贴与说书人插话。
                  </p>
                ) : (
                  <>
                    {/* Cast blocking selector */}
                    <div className="vt-chip-group">
                      <span className="vt-chip-label">
                        选择要调度的角色（亮金点 = 当前在台上）
                      </span>
                      <div className="vt-chip-grid">
                        {script.cast.map((member) => {
                          const onStage = currentSnapshot.puppets.some(
                            (p) => p.castId === member.id,
                          );
                          return (
                            <button
                              key={member.id}
                              type="button"
                              className={`vt-chip-btn vt-actor-pill ${
                                effectiveActorId === member.id
                                  ? "is-active"
                                  : ""
                              }`}
                              onClick={() => setSelectedActorId(member.id)}
                            >
                              <span
                                className="vt-beat-speaker-dot"
                                style={{ backgroundColor: member.accentColor }}
                              />
                              <span>{member.name}</span>
                              {onStage && <span className="vt-onstage-dot" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {effectiveActorId && (
                      <div className="vt-subcard">
                        <div className="vt-section-head">
                          <span>舞台站位</span>
                          {selectedActorPuppet && (
                            <button
                              type="button"
                              className="vt-drawer-mini vt-drawer-mini-danger"
                              onClick={() => handleActorExit(effectiveActorId)}
                            >
                              安排退场
                            </button>
                          )}
                        </div>
                        <div className="vt-slot-strip">
                          {PUPPET_SLOTS.map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              className={`vt-slot-btn ${
                                selectedActorPuppet?.slot === slot
                                  ? "is-active"
                                  : ""
                              }`}
                              onClick={() =>
                                handleStageActorAtSlot(effectiveActorId, slot)
                              }
                            >
                              {SLOT_LABELS[slot]}
                            </button>
                          ))}
                        </div>

                        <div className="vt-inline-fields">
                          <div className="vt-seg-toggle">
                            {(
                              [
                                ["left", "朝左"],
                                ["right", "朝右"],
                              ] as const
                            ).map(([facing, label]) => (
                              <button
                                key={facing}
                                type="button"
                                className={
                                  selectedActorPuppet?.facing === facing
                                    ? "is-active"
                                    : ""
                                }
                                onClick={() =>
                                  setBeatActionByType(
                                    (a) =>
                                      a.type === "facing" &&
                                      a.castId === effectiveActorId,
                                    {
                                      type: "facing",
                                      castId: effectiveActorId,
                                      facing,
                                    },
                                  )
                                }
                              >
                                {label}
                              </button>
                            ))}
                          </div>

                          {selectedActorEnter && (
                            <select
                              aria-label="入场方式"
                              value={selectedActorEnter.style ?? "pop"}
                              onChange={(e) =>
                                setBeatActionByType(
                                  (a) =>
                                    a.type === "enter" &&
                                    a.castId === effectiveActorId,
                                  {
                                    ...selectedActorEnter,
                                    style: e.target.value as PuppetEnterStyle,
                                  },
                                )
                              }
                            >
                              {PUPPET_ENTER_STYLES.map((st) => (
                                <option key={st} value={st}>
                                  {ENTER_STYLE_LABELS[st]}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div className="vt-chip-group">
                          <span className="vt-chip-label">木棍纸偶动作</span>
                          <div className="vt-chip-grid">
                            {PUPPET_POSES.map((pose) => (
                              <button
                                key={pose}
                                type="button"
                                className={`vt-chip-btn ${
                                  (selectedActorPose?.pose ??
                                    selectedActorPuppet?.pose) === pose
                                    ? "is-active"
                                    : ""
                                }`}
                                onClick={() =>
                                  setBeatActionByType(
                                    (a) =>
                                      a.type === "pose" &&
                                      a.castId === effectiveActorId,
                                    {
                                      type: "pose",
                                      castId: effectiveActorId,
                                      pose,
                                    },
                                  )
                                }
                              >
                                {POSE_LABELS[pose]}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="vt-chip-group">
                          <span className="vt-chip-label">漫画白边贴纸</span>
                          <div className="vt-chip-grid">
                            <button
                              type="button"
                              className={`vt-chip-btn ${!selectedActorSticker ? "is-active" : ""}`}
                              onClick={() =>
                                setBeatActionByType(
                                  (a) =>
                                    a.type === "sticker" &&
                                    a.castId === effectiveActorId,
                                  null,
                                )
                              }
                            >
                              无
                            </button>
                            {STICKER_KINDS.map((sticker) => (
                              <button
                                key={sticker}
                                type="button"
                                className={`vt-chip-btn ${
                                  selectedActorSticker?.sticker === sticker
                                    ? "is-active"
                                    : ""
                                }`}
                                onClick={() =>
                                  setBeatActionByType(
                                    (a) =>
                                      a.type === "sticker" &&
                                      a.castId === effectiveActorId,
                                    {
                                      type: "sticker",
                                      castId: effectiveActorId,
                                      sticker,
                                      label: selectedActorSticker?.label,
                                    },
                                  )
                                }
                              >
                                {STICKER_LABELS[sticker]}
                              </button>
                            ))}
                          </div>
                          {selectedActorSticker && (
                            <input
                              type="text"
                              className="vt-compact-input"
                              placeholder="可选自定义印章文字（如：力量大失败）"
                              value={selectedActorSticker.label ?? ""}
                              onChange={(e) =>
                                setBeatActionByType(
                                  (a) =>
                                    a.type === "sticker" &&
                                    a.castId === effectiveActorId,
                                  {
                                    ...selectedActorSticker,
                                    label: e.target.value || undefined,
                                  },
                                )
                              }
                            />
                          )}
                        </div>
                      </div>
                    )}

                    {/* Wooden-stick Dice Card Authoring */}
                    <div className="vt-subcard">
                      <div className="vt-section-head">
                        <span>木棍投骰检定签</span>
                        {activeDiceAction ? (
                          <button
                            type="button"
                            className="vt-drawer-mini vt-drawer-mini-danger"
                            onClick={() =>
                              setBeatActionByType((a) => a.type === "dice", null)
                            }
                          >
                            移除骰签
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="vt-drawer-mini vt-drawer-mini-accent"
                            onClick={() => upsertDiceCard({})}
                          >
                            + 挂投骰签
                          </button>
                        )}
                      </div>
                      {activeDiceAction && (
                        <>
                          <div className="vt-grid-2">
                            <label className="vt-field-stack">
                              <span>检定技能</span>
                              <input
                                type="text"
                                value={activeDiceAction.card.skill}
                                onChange={(e) =>
                                  upsertDiceCard({ skill: e.target.value })
                                }
                              />
                            </label>
                            <label className="vt-field-stack">
                              <span>骰池公式</span>
                              <input
                                type="text"
                                value={activeDiceAction.card.notation}
                                onChange={(e) =>
                                  upsertDiceCard({ notation: e.target.value })
                                }
                              />
                            </label>
                          </div>
                          <div className="vt-grid-2">
                            <label className="vt-field-stack">
                              <span>出目点数</span>
                              <input
                                type="number"
                                value={activeDiceAction.card.total}
                                onChange={(e) =>
                                  upsertDiceCard({
                                    total: Number(e.target.value) || 0,
                                  })
                                }
                              />
                            </label>
                            <label className="vt-field-stack">
                              <span>检定结果</span>
                              <select
                                value={activeDiceAction.card.badge}
                                onChange={(e) =>
                                  upsertDiceCard({
                                    badge: e.target.value as DiceOutcomeBadge,
                                  })
                                }
                              >
                                {DICE_BADGES.map((b) => (
                                  <option key={b} value={b}>
                                    {DICE_BADGE_LABELS[b]}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <label className="vt-check-row">
                            <input
                              type="checkbox"
                              checked={Boolean(
                                activeDiceAction.card.hiddenSpoiler,
                              )}
                              onChange={(e) =>
                                upsertDiceCard({
                                  hiddenSpoiler: e.target.checked,
                                })
                              }
                            />
                            <span>标记为「幕后暗骰彩蛋」</span>
                          </label>
                        </>
                      )}
                    </div>

                    {/* Custom Prop Placement & Transform Inspector */}
                    {selectedPropAsset && (
                      <div className="vt-subcard">
                        <div className="vt-section-head">
                          <span>道具 · {selectedPropAsset.name}</span>
                          <div className="vt-inline-actions">
                            <button
                              type="button"
                              className={`vt-drawer-mini ${selectedPropOnStage ? "is-active-mini" : ""}`}
                              onClick={() =>
                                handleTogglePropOnStage(selectedPropAsset.id)
                              }
                            >
                              {selectedPropOnStage ? "收起" : "+ 放上台"}
                            </button>
                            <button
                              type="button"
                              className="vt-drawer-mini vt-drawer-mini-danger"
                              onClick={() =>
                                handleDeletePropAsset(selectedPropAsset.id)
                              }
                            >
                              删
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          className="vt-compact-input"
                          value={selectedPropAsset.name}
                          aria-label="道具名称"
                          onChange={(e) =>
                            handleUpdatePropAsset(selectedPropAsset.id, {
                              name: e.target.value,
                            })
                          }
                        />

                        {selectedPropOnStage && (
                          <>
                            <div className="vt-slot-strip">
                              {PUPPET_SLOTS.map((slot) => (
                                <button
                                  key={slot}
                                  type="button"
                                  className={`vt-slot-btn ${
                                    selectedPropOnStage.slot === slot
                                      ? "is-active"
                                      : ""
                                  }`}
                                  onClick={() =>
                                    handleUpdatePropPlacement(
                                      selectedPropAsset.id,
                                      { slot },
                                    )
                                  }
                                >
                                  {SLOT_LABELS[slot]}
                                </button>
                              ))}
                            </div>

                            <div className="vt-chip-grid">
                              {(["front", "mid", "top"] as const).map(
                                (layer) => (
                                  <button
                                    key={layer}
                                    type="button"
                                    className={`vt-chip-btn ${
                                      selectedPropOnStage.layer === layer
                                        ? "is-active"
                                        : ""
                                    }`}
                                    onClick={() =>
                                      handleUpdatePropPlacement(
                                        selectedPropAsset.id,
                                        { layer },
                                      )
                                    }
                                  >
                                    {PROP_LAYER_LABELS[layer]}
                                  </button>
                                ),
                              )}
                              {(["cutout", "polaroid", "raw"] as const).map(
                                (style) => (
                                  <button
                                    key={style}
                                    type="button"
                                    className={`vt-chip-btn ${
                                      selectedPropAsset.style === style
                                        ? "is-active"
                                        : ""
                                    }`}
                                    onClick={() =>
                                      handleUpdatePropAsset(
                                        selectedPropAsset.id,
                                        { style },
                                      )
                                    }
                                  >
                                    {PROP_STYLE_LABELS[style]}
                                  </button>
                                ),
                              )}
                            </div>

                            <div className="vt-grid-2">
                              <div className="vt-slider-row">
                                <span>
                                  缩放{" "}
                                  <strong>
                                    {Math.round(selectedPropOnStage.scale * 100)}%
                                  </strong>
                                </span>
                                <input
                                  type="range"
                                  min={50}
                                  max={180}
                                  value={Math.round(
                                    selectedPropOnStage.scale * 100,
                                  )}
                                  onChange={(e) =>
                                    handleUpdatePropPlacement(
                                      selectedPropAsset.id,
                                      { scale: Number(e.target.value) / 100 },
                                    )
                                  }
                                />
                              </div>
                              <div className="vt-slider-row">
                                <span>
                                  旋转{" "}
                                  <strong>
                                    {selectedPropOnStage.rotation}°
                                  </strong>
                                </span>
                                <input
                                  type="range"
                                  min={-35}
                                  max={35}
                                  value={selectedPropOnStage.rotation}
                                  onChange={(e) =>
                                    handleUpdatePropPlacement(
                                      selectedPropAsset.id,
                                      { rotation: Number(e.target.value) },
                                    )
                                  }
                                />
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* OOC Sticky Note Authoring */}
                    <div className="vt-subcard">
                      <div className="vt-section-head">
                        <span>场外吐槽便利贴</span>
                        {activeOocAction ? (
                          <button
                            type="button"
                            className="vt-drawer-mini vt-drawer-mini-danger"
                            onClick={() =>
                              setBeatActionByType((a) => a.type === "ooc", null)
                            }
                          >
                            撕掉便利贴
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="vt-drawer-mini"
                            onClick={() =>
                              setBeatActionByType((a) => a.type === "ooc", {
                                type: "ooc",
                                author: "PL 场外",
                                text: "这波骰运真没救了！",
                              })
                            }
                          >
                            + 贴便利贴
                          </button>
                        )}
                      </div>
                      {activeOocAction && (
                        <div className="vt-grid-ooc">
                          <input
                            type="text"
                            className="vt-compact-input"
                            placeholder="吐槽人"
                            value={activeOocAction.author}
                            onChange={(e) =>
                              setBeatActionByType((a) => a.type === "ooc", {
                                ...activeOocAction,
                                author: e.target.value,
                              })
                            }
                          />
                          <input
                            type="text"
                            className="vt-compact-input"
                            placeholder="吐槽内容"
                            value={activeOocAction.text}
                            onChange={(e) =>
                              setBeatActionByType((a) => a.type === "ooc", {
                                ...activeOocAction,
                                text: e.target.value,
                              })
                            }
                          />
                        </div>
                      )}
                    </div>

                    {/* Storyteller Aside Authoring */}
                    <div className="vt-subcard">
                      <div className="vt-section-head">
                        <span>幕边说书人插话</span>
                        {activeStorytellerAction ? (
                          <button
                            type="button"
                            className="vt-drawer-mini vt-drawer-mini-danger"
                            onClick={() =>
                              setBeatActionByType(
                                (a) => a.type === "storyteller",
                                null,
                              )
                            }
                          >
                            移除插话
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="vt-drawer-mini"
                            onClick={() =>
                              setBeatActionByType(
                                (a) => a.type === "storyteller",
                                {
                                  type: "storyteller",
                                  text: "看来今晚的骰子女神另有打算。",
                                  mood: "wry",
                                },
                              )
                            }
                          >
                            + 说书人插话
                          </button>
                        )}
                      </div>
                      {activeStorytellerAction && (
                        <textarea
                          rows={2}
                          value={activeStorytellerAction.text}
                          onChange={(e) =>
                            setBeatActionByType(
                              (a) => a.type === "storyteller",
                              {
                                ...activeStorytellerAction,
                                text: e.target.value,
                              },
                            )
                          }
                        />
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 3: LOG IMPORT */}
            {activeTab === "import" && (
              <div className="vt-drawer-panel">
                <p className="vt-drawer-hint">
                  粘贴跑团聊天 Log，支持 <code>/灯光 月夜</code>、
                  <code>/天气 暴雨</code>、<code>[时间] 角色 [动作]：台词</code>
                  、<code>1d100=99 大失败</code>、<code>/说书人：…</code>、
                  <code>/落幕 哐当</code>。
                </p>
                <label className="vt-field-stack">
                  <span>短剧标题</span>
                  <input
                    type="text"
                    value={importTitle}
                    onChange={(event) => setImportTitle(event.target.value)}
                  />
                </label>
                <textarea
                  className="vt-log-textarea"
                  rows={12}
                  value={rawLogText}
                  onChange={(event) => setRawLogText(event.target.value)}
                />
                <button
                  type="button"
                  className="vt-primary-btn"
                  onClick={handleImportRawLog}
                >
                  解析并直接拉幕排演
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* ZONE 4: Bottom Full-Width Silkscreen Multi-Track Timeline (AE / Pr / Blender VSE) */}
        <section
          className={`vt-director-bottom-dock ${directorActive ? "is-open" : ""}`}
          style={bottomDockStyle}
          aria-label="多轨道时间线"
          aria-hidden={!directorActive}
        >
          <div className="vt-timeline-bar">
            <div className="vt-timeline-group">
              <select
                className="vt-timeline-select"
                aria-label="当前幕次"
                value={skitIndex}
                onChange={(event) => {
                  setAutoPlay(false);
                  setSkitIndex(Number(event.target.value));
                  setBeatIndex(0);
                }}
              >
                {script.skits.map((skit, idx) => (
                  <option key={skit.id} value={idx}>
                    {skit.chapterTag} · {skit.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="vt-drawer-mini"
                onClick={handleAddSkit}
              >
                + 新幕
              </button>
              <button
                type="button"
                className={`vt-drawer-mini ${skitMetaOpen ? "is-active-mini" : ""}`}
                onClick={() => {
                  setActiveTab("beats");
                  setSkitMetaOpen((prev) => !prev);
                }}
              >
                幕信息
              </button>
              {script.skits.length > 1 && (
                <button
                  type="button"
                  className="vt-drawer-mini vt-drawer-mini-danger"
                  onClick={handleDeleteCurrentSkit}
                >
                  删幕
                </button>
              )}
            </div>

            <div className="vt-timeline-group">
              <span className="vt-timeline-meta">
                共 {currentSkit.beats.length} 拍 ·{" "}
                {formatTimecode(beatTimelineMetrics.totalMs)}
              </span>
              <button
                type="button"
                className="vt-drawer-mini"
                disabled={beatIndex <= 0}
                onClick={() => handleMoveCurrentBeat(-1)}
                title="前移此拍"
              >
                ←
              </button>
              <button
                type="button"
                className="vt-drawer-mini"
                disabled={
                  beatIndex < 0 || beatIndex >= currentSkit.beats.length - 1
                }
                onClick={() => handleMoveCurrentBeat(1)}
                title="后移此拍"
              >
                →
              </button>
              <button
                type="button"
                className="vt-drawer-mini"
                disabled={beatIndex < 0}
                onClick={handleDuplicateCurrentBeat}
                title="复制当前拍"
              >
                复制
              </button>
              <button
                type="button"
                className="vt-drawer-mini vt-drawer-mini-accent"
                onClick={handleAddBeat}
              >
                + 加一拍
              </button>
            </div>
          </div>

          {/* Synchronized 4-Track Multi-Track NLE Timeline (Time Ruler + Script / Actors / Props / Lighting) */}
          <div className="vt-nle-timeline" role="grid" aria-label="多轨道节拍时间线">
            <div className="vt-nle-headers" aria-hidden="true">
              <div className="vt-nle-track-hdr vt-nle-hdr-ruler">时间尺</div>
              <div className="vt-nle-track-hdr">台词</div>
              <div className="vt-nle-track-hdr">角色</div>
              <div className="vt-nle-track-hdr">道具</div>
              <div className="vt-nle-track-hdr">光影</div>
            </div>

            <div className="vt-nle-lanes-scroll">
              <div className="vt-nle-lanes-inner">
                {/* Row 0: Timecode Ruler */}
                <div className="vt-nle-row vt-nle-row-ruler">
                  {beatTimelineMetrics.entries.map((entry) => {
                    const isCurrent = entry.idx === beatIndex;
                    return (
                      <button
                        key={`ruler-${entry.beat.id}`}
                        type="button"
                        className={`vt-nle-ruler-cell ${isCurrent ? "is-playhead" : ""}`}
                        style={{ width: `${entry.widthPx}px` }}
                        onClick={() => {
                          setAutoPlay(false);
                          setBeatIndex(entry.idx);
                        }}
                      >
                        <span className="vt-nle-tc">
                          {formatTimecode(entry.startMs)}
                        </span>
                        <span className="vt-nle-dur">
                          {(entry.durMs / 1000).toFixed(1)}s
                        </span>
                        {isCurrent && (
                          <span className="vt-nle-playhead-cap" aria-hidden="true">
                            ▼
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Row 1: Script / Dialogue Track */}
                <div className="vt-nle-row">
                  {beatTimelineMetrics.entries.map((entry) => {
                    const speaker = script.cast.find(
                      (c) => c.id === entry.beat.speakerId,
                    );
                    const isCurrent = entry.idx === beatIndex;
                    return (
                      <button
                        key={`script-${entry.beat.id}`}
                        type="button"
                        className={`vt-nle-clip vt-clip-script ${isCurrent ? "is-playhead" : ""}`}
                        style={{ width: `${entry.widthPx}px` }}
                        onClick={() => {
                          setAutoPlay(false);
                          setBeatIndex(entry.idx);
                          setActiveTab("beats");
                        }}
                      >
                        <span className="vt-nle-clip-tag">
                          #{String(entry.idx + 1).padStart(2, "0")}{" "}
                          {speaker?.name ?? "旁白"}
                        </span>
                        <span className="vt-nle-clip-body">
                          {entry.beat.text || "（舞台动作）"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Row 2: Actors / Blocking / Stickers Track */}
                <div className="vt-nle-row">
                  {beatTimelineMetrics.entries.map((entry) => {
                    const isCurrent = entry.idx === beatIndex;
                    const actorActs = entry.beat.actions.filter(
                      (a) =>
                        a.type === "enter" ||
                        a.type === "exit" ||
                        a.type === "pose" ||
                        a.type === "sticker",
                    );
                    const firstCastId =
                      actorActs[0] && "castId" in actorActs[0]
                        ? actorActs[0].castId
                        : undefined;
                    const summary = actorActs
                      .slice(0, 2)
                      .map((a) => {
                        const actorName =
                          "castId" in a
                            ? (script.cast.find((c) => c.id === a.castId)
                                ?.name ?? a.castId)
                            : "";
                        if (a.type === "enter") {
                          return `${actorName}→${SLOT_LABELS[a.slot]}`;
                        }
                        if (a.type === "exit") return `${actorName}离`;
                        if (a.type === "pose") {
                          return `${actorName}·${POSE_LABELS[a.pose]}`;
                        }
                        if (a.type === "sticker") {
                          return `${actorName}[${STICKER_LABELS[a.sticker]}]`;
                        }
                        return "";
                      })
                      .filter(Boolean)
                      .join(" / ");
                    return (
                      <button
                        key={`actor-${entry.beat.id}`}
                        type="button"
                        className={`vt-nle-clip ${summary ? "has-data" : "is-empty"} ${isCurrent ? "is-playhead" : ""}`}
                        style={{ width: `${entry.widthPx}px` }}
                        onClick={() => {
                          setAutoPlay(false);
                          setBeatIndex(entry.idx);
                          if (firstCastId) setSelectedActorId(firstCastId);
                          setActiveTab("staging");
                        }}
                      >
                        <span className="vt-nle-clip-body">
                          {summary || "—"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Row 3: Props / Dice / OOC / Storyteller Track */}
                <div className="vt-nle-row">
                  {beatTimelineMetrics.entries.map((entry) => {
                    const isCurrent = entry.idx === beatIndex;
                    const dice = entry.beat.actions.find(
                      (a): a is Extract<StageAction, { type: "dice" }> =>
                        a.type === "dice",
                    );
                    const grp = entry.beat.actions.find(
                      (a): a is Extract<StageAction, { type: "group_check" }> =>
                        a.type === "group_check",
                    );
                    const ooc = entry.beat.actions.find((a) => a.type === "ooc");
                    const st = entry.beat.actions.find(
                      (a) => a.type === "storyteller",
                    );
                    const propActs = entry.beat.actions.filter(
                      (a): a is Extract<StageAction, { type: "prop_enter" }> =>
                        a.type === "prop_enter",
                    );
                    const labels: string[] = [];
                    if (dice) labels.push(`骰 ${dice.card.total}`);
                    if (grp) labels.push(`群检×${grp.cards.length}`);
                    for (const pa of propActs.slice(0, 2)) {
                      const pName =
                        propCatalog.find((p) => p.id === pa.propId)?.name ??
                        "道具";
                      labels.push(`◈ ${pName}`);
                    }
                    if (ooc) labels.push("场外贴");
                    if (st) labels.push("说书人");
                    const text = labels.join(" · ");
                    return (
                      <button
                        key={`prop-${entry.beat.id}`}
                        type="button"
                        className={`vt-nle-clip ${text ? "has-data" : "is-empty"} ${isCurrent ? "is-playhead" : ""}`}
                        style={{ width: `${entry.widthPx}px` }}
                        onClick={() => {
                          setAutoPlay(false);
                          setBeatIndex(entry.idx);
                          setActiveTab("staging");
                        }}
                      >
                        <span className="vt-nle-clip-body">{text || "—"}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Row 4: Native Lighting / Atmosphere / Curtain Track */}
                <div className="vt-nle-row">
                  {beatTimelineMetrics.entries.map((entry) => {
                    const isCurrent = entry.idx === beatIndex;
                    const atmo = entry.beat.actions.find(
                      (a): a is Extract<StageAction, { type: "atmosphere" }> =>
                        a.type === "atmosphere",
                    );
                    const curt = entry.beat.actions.find(
                      (a): a is Extract<StageAction, { type: "curtain" }> =>
                        a.type === "curtain",
                    );
                    const imp = entry.beat.actions.find(
                      (a): a is Extract<StageAction, { type: "impulse" }> =>
                        a.type === "impulse",
                    );
                    const tags: string[] = [];
                    if (curt) tags.push(CURTAIN_LABELS[curt.state]);
                    if (atmo?.lightingPreset) {
                      const lMeta = THEATER_LIGHTING_META.find(
                        (m) => m.id === atmo.lightingPreset,
                      );
                      tags.push(lMeta?.label ?? atmo.lightingPreset);
                    }
                    if (atmo?.weather && atmo.weather !== "none") {
                      const wMeta = THEATER_WEATHER_META.find(
                        (m) => m.id === atmo.weather,
                      );
                      if (wMeta) tags.push(wMeta.label);
                    }
                    if (imp) tags.push(imp.kind === "thunder" ? "雷光" : "震台");
                    const text = tags.join(" · ");
                    return (
                      <button
                        key={`fx-${entry.beat.id}`}
                        type="button"
                        className={`vt-nle-clip ${text ? "has-data" : "is-empty"} ${isCurrent ? "is-playhead" : ""}`}
                        style={{ width: `${entry.widthPx}px` }}
                        onClick={() => {
                          setAutoPlay(false);
                          setBeatIndex(entry.idx);
                          setLeftBinOpen(true);
                          setAssetBinTab(curt && !atmo ? "curtain" : "lighting");
                        }}
                      >
                        <span className="vt-nle-clip-body">{text || "—"}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>
      </section>
    </TabletopLightingProvider>
  );
}
