import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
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
  type StageBackdropAsset,
  type StageImpulseKind,
  type StagePropAsset,
  type StickerKind,
  type TheaterMemorySeed,
  type TheaterScript,
  type TheaterSfxKind,
  type WeatherEffectId,
} from "./ir.ts";
import { computeStageState } from "./stageReducer.ts";
import {
  applyTimelineSpanTrim,
  removeBackdropSpan,
  removeLightingSpan,
} from "./spanTrim.ts";
import {
  createBlankTheaterScript,
  createDemoTheaterScript,
  isBlankTheaterScript,
} from "./demoScript.ts";
import {
  clearTheaterDraft,
  loadTheaterDraft,
  saveTheaterDraft,
} from "./theaterDraftStore.ts";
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
import { paperColor, paperOptions } from "../../domain/paperColors.js";
import {
  loadCurtainFabricId,
  subscribeCurtainFabric,
} from "../../scene/TheaterCurtains3D.js";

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
type AssetBinTab = "cast" | "props" | "backdrop" | "lighting";

const BACKDROP_STYLE_LABELS: Record<StageBackdropAsset["style"], string> = {
  cutout: "剪纸白边",
  raw: "原图透底",
};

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
  roomId?: string;
  roomName?: string;
  isDemoRoom?: boolean;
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
  roomId,
  roomName,
  isDemoRoom = false,
  onClose,
}: TabletopTheaterOverlayProps) {
  const dismissId = useId();
  const hasDismissStack = useHasDismissStackProvider();
  const draftKey = `room:${roomId || roomName || "local"}`;
  const draftHydratedRef = useRef(isDemoRoom);
  const [pendingTemplateAction, setPendingTemplateAction] = useState<
    "blank" | "demo" | null
  >(null);

  const [script, setScript] = useState<TheaterScript>(() =>
    seedScriptWithDefaultProps(
      isDemoRoom
        ? createDemoTheaterScript()
        : createBlankTheaterScript(roomName),
    ),
  );
  const [assets, setAssets] = useState<Map<string, BundleAsset>>(
    () => new Map(),
  );
  const [memorySeed, setMemorySeed] = useState<TheaterMemorySeed | undefined>(
    undefined,
  );
  const [skitIndex, setSkitIndex] = useState(0);
  const [beatIndex, setBeatIndex] = useState(() => (isDemoRoom ? -1 : 0));
  const [autoPlay, setAutoPlay] = useState(false);
  const [directorOpen, setDirectorOpen] = useState(
    () => initialDirectorOpen || !isDemoRoom,
  );
  const [stageReady, setStageReady] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("beats");
  const [assetBinTab, setAssetBinTab] = useState<AssetBinTab>("cast");
  const [leftBinOpen, setLeftBinOpen] = useState(true);
  const [skitMetaOpen, setSkitMetaOpen] = useState(false);
  const [selectedActorId, setSelectedActorId] = useState<string>("");
  const [renamingCastId, setRenamingCastId] = useState<string | null>(null);
  const [castRenameDraft, setCastRenameDraft] = useState<string>("");
  const [selectedPropId, setSelectedPropId] = useState<string>("");
  const [selectedBackdropId, setSelectedBackdropId] = useState<string>("");
  const [backdropThumbUrls, setBackdropThumbUrls] = useState<
    Record<string, string>
  >({});
  const [selectedOocIndex, setSelectedOocIndex] = useState<number>(0);
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [layoutRatios, setLayoutRatios] = useState<{
    leftFrac: number;
    rightFrac: number;
    bottomFrac: number;
  }>(() => {
    const fallback = { leftFrac: 0.21, rightFrac: 0.26, bottomFrac: 0.34 };
    if (typeof window === "undefined") return fallback;
    try {
      const raw = window.localStorage.getItem("veilboard:theater:nle-layout:v1");
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<typeof fallback>;
      return {
        leftFrac:
          typeof parsed.leftFrac === "number" && Number.isFinite(parsed.leftFrac)
            ? Math.max(0.14, Math.min(0.35, parsed.leftFrac))
            : fallback.leftFrac,
        rightFrac:
          typeof parsed.rightFrac === "number" && Number.isFinite(parsed.rightFrac)
            ? Math.max(0.17, Math.min(0.42, parsed.rightFrac))
            : fallback.rightFrac,
        bottomFrac:
          typeof parsed.bottomFrac === "number" && Number.isFinite(parsed.bottomFrac)
            ? Math.max(0.16, Math.min(0.62, parsed.bottomFrac))
            : fallback.bottomFrac,
      };
    } catch {
      return fallback;
    }
  });
  const [isResizingLayout, setIsResizingLayout] = useState(false);

  const persistLayoutRatios = (next: {
    leftFrac: number;
    rightFrac: number;
    bottomFrac: number;
  }) => {
    try {
      window.localStorage.setItem(
        "veilboard:theater:nle-layout:v1",
        JSON.stringify(next),
      );
    } catch {
      // ignore storage quota errors
    }
  };

  type TimelineTrackKind = "actor" | "prop" | "note" | "lighting" | "curtain";
  type TimelineDragPayload =
    | {
        kind: "action";
        track: TimelineTrackKind;
        fromBeatIdx: number;
        actionIndex: number;
        label: string;
      }
    | {
        kind: "beat";
        fromBeatIdx: number;
        label: string;
      }
    | {
        kind: "asset-cast";
        castId: string;
        label: string;
      }
    | {
        kind: "asset-prop";
        propId: string;
        label: string;
      }
    | {
        kind: "asset-backdrop";
        backdropId: string;
        label: string;
      }
    | {
        kind: "asset-component";
        component: "dice" | "ooc" | "storyteller";
        label: string;
      }
    | {
        kind: "asset-lighting";
        lightingPreset: LightingPresetId;
        label: string;
      };

  const [showActionKeyframes, setShowActionKeyframes] = useState(false);
  const [selectedStickerIndex, setSelectedStickerIndex] = useState(0);

  const [timelineDrag, setTimelineDrag] =
    useState<TimelineDragPayload | null>(null);
  const [timelineDropCell, setTimelineDropCell] = useState<{
    track: string;
    beatIdx: number;
    copy?: boolean;
  } | null>(null);
  const [timelineContextMenu, setTimelineContextMenu] = useState<{
    x: number;
    y: number;
    fromBeatIdx: number;
    actionIndex: number;
    label: string;
  } | null>(null);
  const [spanTrimPreview, setSpanTrimPreview] = useState<{
    kind: "actor" | "prop" | "lighting" | "backdrop";
    spanId: string;
    edge: "start" | "end" | "move";
    origStartIdx: number;
    origEndIdx: number;
    nextStartIdx: number;
    nextEndIdx: number;
    label: string;
  } | null>(null);
  const spanDragSuppressClickRef = useRef(false);

  useEffect(() => {
    if (!timelineContextMenu) return;
    const closeMenu = () => setTimelineContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTimelineContextMenu(null);
    };
    window.addEventListener("pointerdown", closeMenu);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", closeMenu);
      window.removeEventListener("keydown", onKey);
    };
  }, [timelineContextMenu]);

  useEffect(() => {
    if (!pendingTemplateAction) return;
    const timer = window.setTimeout(() => setPendingTemplateAction(null), 4000);
    return () => window.clearTimeout(timer);
  }, [pendingTemplateAction]);

  // Hydrate per-room saved theater draft in real player rooms (Demo mode always opens showcase cleanly)
  useEffect(() => {
    if (isDemoRoom) {
      draftHydratedRef.current = true;
      return;
    }
    let cancelled = false;
    draftHydratedRef.current = false;
    void loadTheaterDraft(draftKey).then((stored) => {
      if (cancelled) return;
      if (stored?.script) {
        const seeded = seedScriptWithDefaultProps(stored.script);
        setScript(seeded);
        setAssets(stored.assets);
        setMemorySeed(undefined);
        setSkitIndex(0);
        setBeatIndex(isBlankTheaterScript(seeded) ? 0 : -1);
        if (!isBlankTheaterScript(seeded) && !initialDirectorOpen) {
          setDirectorOpen(false);
        }
        setStatusMessage("已自动恢复本房间的剧场草稿");
      }
      draftHydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [isDemoRoom, draftKey, initialDirectorOpen]);

  // Debounced auto-save for real player rooms (includes binary portraits/props/stickers via IndexedDB)
  useEffect(() => {
    if (isDemoRoom || !draftHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void saveTheaterDraft(draftKey, script, assets);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isDemoRoom, draftKey, script, assets]);

  const handleStartBlankTheater = (skipConfirm = false) => {
    if (!skipConfirm && !isBlankTheaterScript(script) && pendingTemplateAction !== "blank") {
      setPendingTemplateAction("blank");
      return;
    }
    setPendingTemplateAction(null);
    setAutoPlay(false);
    const blank = seedScriptWithDefaultProps(createBlankTheaterScript(roomName));
    setScript(blank);
    setAssets(new Map());
    setMemorySeed(undefined);
    setSkitIndex(0);
    setBeatIndex(0);
    setDirectorOpen(true);
    setLeftBinOpen(true);
    setAssetBinTab("cast");
    setActiveTab("beats");
    setSelectedActorId(blank.cast[0]?.id ?? "");
    setSelectedPropId("");
    setSelectedOocIndex(0);
    setSelectedStickerIndex(0);
    if (!isDemoRoom) {
      void clearTheaterDraft(draftKey);
    }
    setStatusMessage("已新建空白剧场，拖入左侧卡司/道具或粘贴跑团记录即可创作");
  };

  const handleLoadDemoTheater = (skipConfirm = false) => {
    const isCustomWork =
      !isBlankTheaterScript(script) && script.id !== "graymist-harbor-ep01";
    if (!skipConfirm && isCustomWork && pendingTemplateAction !== "demo") {
      setPendingTemplateAction("demo");
      return;
    }
    setPendingTemplateAction(null);
    setAutoPlay(false);
    setScript(seedScriptWithDefaultProps(createDemoTheaterScript()));
    setAssets(new Map());
    setMemorySeed(undefined);
    setSkitIndex(0);
    setBeatIndex(0);
    setSelectedActorId("");
    setSelectedPropId("");
    setSelectedOocIndex(0);
    setSelectedStickerIndex(0);
    setStatusMessage("已载入官方示例剧场");
  };

  const [highlightedSection, setHighlightedSection] = useState<string | null>(
    null,
  );
  const highlightTimerRef = useRef<number | null>(null);
  const studioRootRef = useRef<HTMLElement | null>(null);

  const jumpToSettingSection = (sectionId: string) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    setHighlightedSection(sectionId);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const el = studioRootRef.current?.querySelector<HTMLElement>(
          `[data-inspector-section="${sectionId}"]`,
        );
        el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedSection((prev) => (prev === sectionId ? null : prev));
      highlightTimerRef.current = null;
    }, 1150);
  };

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);
  const curtainFabricId = useSyncExternalStore(
    subscribeCurtainFabric,
    loadCurtainFabricId,
    () => "velour_velvet",
  );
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

  const slotFromXPct = (xPct: number): PuppetSlot => {
    if (xPct < 24) return "far-left";
    if (xPct < 41) return "left";
    if (xPct < 59) return "center";
    if (xPct < 76) return "right";
    return "far-right";
  };

  const handleUpdateActorTransform = (
    castId: string,
    patch: Partial<{
      xPct: number | null;
      yPct: number | null;
      scale: number | null;
    }>,
  ) => {
    if (beatIndex < 0) return;
    const base = currentSnapshot.puppets.find((p) => p.castId === castId);
    const existingEnter = currentBeat?.actions.find(
      (a): a is Extract<StageAction, { type: "enter" }> =>
        a.type === "enter" && a.castId === castId,
    );
    const nextXPct =
      patch.xPct === null ? undefined : (patch.xPct ?? base?.xPct);
    const nextYPct =
      patch.yPct === null ? undefined : (patch.yPct ?? base?.yPct);
    const nextScale =
      patch.scale === null ? 1 : (patch.scale ?? base?.scale ?? 1);
    const nextSlot =
      nextXPct !== undefined
        ? slotFromXPct(nextXPct)
        : (base?.slot ?? "center");

    if (existingEnter) {
      updateCurrentBeat((beat) => ({
        ...beat,
        actions: beat.actions.map((a) =>
          a.type === "enter" && a.castId === castId
            ? {
                ...a,
                slot: nextSlot,
                ...(nextXPct !== undefined
                  ? { xPct: nextXPct }
                  : { xPct: undefined }),
                ...(nextYPct !== undefined
                  ? { yPct: nextYPct }
                  : { yPct: undefined }),
                scale: nextScale,
              }
            : a,
        ),
      }));
    } else {
      setBeatActionByType(
        (a) => a.type === "move" && a.castId === castId,
        {
          type: "move",
          castId,
          slot: nextSlot,
          ...(nextXPct !== undefined ? { xPct: nextXPct } : {}),
          ...(nextYPct !== undefined ? { yPct: nextYPct } : {}),
          scale: nextScale,
        },
      );
    }
  };

  const handleUpdatePropPlacement = (
    propId: string,
    patch: Partial<{
      slot: PuppetSlot;
      layer: PropStageLayer;
      xPct: number | null;
      yPct: number | null;
      scale: number;
      rotation: number;
    }>,
  ) => {
    if (beatIndex < 0) return;
    const base = currentSnapshot.propsOnStage.find((p) => p.propId === propId);
    const nextXPct =
      patch.xPct === null ? undefined : (patch.xPct ?? base?.xPct);
    const nextYPct =
      patch.yPct === null ? undefined : (patch.yPct ?? base?.yPct);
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
          ...(nextXPct !== undefined ? { xPct: nextXPct } : {}),
          ...(nextYPct !== undefined ? { yPct: nextYPct } : {}),
          scale: patch.scale ?? base?.scale ?? 1,
          rotation: patch.rotation ?? base?.rotation ?? 0,
        },
      ],
    }));
  };

  const handleAddStickerToActor = (castId: string, sticker: StickerKind) => {
    if (beatIndex < 0) return;
    const existingCount =
      currentBeat?.actions.filter(
        (a) => a.type === "sticker" && a.castId === castId,
      ).length ?? 0;
    if (existingCount >= 6) {
      setStatusMessage("单个角色每拍最多贴 6 枚贴纸");
      return;
    }
    const ring = existingCount === 0 ? 0 : Math.ceil(existingCount / 2);
    const sign = existingCount % 2 === 1 ? -1 : 1;
    const defaultOffsetX = existingCount === 0 ? undefined : sign * ring * 54;
    const defaultOffsetY = existingCount === 0 ? undefined : ring * 14;
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: [
        ...beat.actions,
        {
          type: "sticker",
          castId,
          sticker,
          ...(defaultOffsetX !== undefined ? { offsetX: defaultOffsetX } : {}),
          ...(defaultOffsetY !== undefined ? { offsetY: defaultOffsetY } : {}),
        },
      ],
    }));
    setSelectedStickerIndex(existingCount);
    setStatusMessage(
      `已为角色贴上「${STICKER_LABELS[sticker]}」（第 ${existingCount + 1} 枚）`,
    );
  };

  const handleRemoveStickerAtIndex = (castId: string, stickerIndex: number) => {
    if (beatIndex < 0) return;
    let seen = -1;
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: beat.actions.filter((a) => {
        if (a.type !== "sticker" || a.castId !== castId) return true;
        seen += 1;
        return seen !== stickerIndex;
      }),
    }));
    setSelectedStickerIndex((prev) => Math.max(0, prev - 1));
    setStatusMessage("已移除贴纸");
  };

  const handleUpdateStickerTransform = (
    castId: string,
    stickerIndex: number,
    patch: Partial<{
      label: string | null;
      offsetX: number | null;
      offsetY: number | null;
      scale: number | null;
      rotation: number | null;
    }>,
  ) => {
    if (beatIndex < 0) return;
    let seen = -1;
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: beat.actions.map((a) => {
        if (a.type !== "sticker" || a.castId !== castId) return a;
        seen += 1;
        if (seen !== stickerIndex) return a;
        const nextLabel =
          patch.label === null ? undefined : (patch.label ?? a.label);
        const nextOffsetX =
          patch.offsetX === null ? undefined : (patch.offsetX ?? a.offsetX);
        const nextOffsetY =
          patch.offsetY === null ? undefined : (patch.offsetY ?? a.offsetY);
        const nextScale =
          patch.scale === null ? undefined : (patch.scale ?? a.scale);
        const nextRotation =
          patch.rotation === null ? undefined : (patch.rotation ?? a.rotation);
        return {
          ...a,
          ...(nextLabel ? { label: nextLabel } : { label: undefined }),
          ...(nextOffsetX !== undefined
            ? { offsetX: nextOffsetX }
            : { offsetX: undefined }),
          ...(nextOffsetY !== undefined
            ? { offsetY: nextOffsetY }
            : { offsetY: undefined }),
          ...(nextScale !== undefined
            ? { scale: nextScale }
            : { scale: undefined }),
          ...(nextRotation !== undefined
            ? { rotation: nextRotation }
            : { rotation: undefined }),
        };
      }),
    }));
  };

  const handleUpdateOocAction = (
    oocIndex: number,
    patch: Partial<{
      author: string;
      text: string;
      xPct: number | null;
      yPct: number | null;
      scale: number;
      rotation: number;
      paperColor: string;
      avatarCastId: string | null;
      avatarAsset: string | null;
    }>,
  ) => {
    if (beatIndex < 0) return;
    updateCurrentBeat((beat) => {
      let seen = 0;
      const nextActions = beat.actions.map((action) => {
        if (action.type !== "ooc") return action;
        const currentIdx = seen;
        seen += 1;
        if (currentIdx !== oocIndex) return action;
        const nextXPct =
          patch.xPct === null ? undefined : (patch.xPct ?? action.xPct);
        const nextYPct =
          patch.yPct === null ? undefined : (patch.yPct ?? action.yPct);
        const nextAvatarCastId =
          patch.avatarCastId === null
            ? undefined
            : (patch.avatarCastId ?? action.avatarCastId);
        const nextAvatarAsset =
          patch.avatarAsset === null
            ? undefined
            : (patch.avatarAsset ?? action.avatarAsset);
        return {
          ...action,
          author: patch.author ?? action.author,
          text: patch.text ?? action.text,
          ...(nextXPct !== undefined ? { xPct: nextXPct } : { xPct: undefined }),
          ...(nextYPct !== undefined ? { yPct: nextYPct } : { yPct: undefined }),
          scale: patch.scale ?? action.scale,
          rotation: patch.rotation ?? action.rotation,
          paperColor: patch.paperColor ?? action.paperColor,
          avatarCastId: nextAvatarCastId,
          avatarAsset: nextAvatarAsset,
        };
      });
      return { ...beat, actions: nextActions };
    });
  };

  const handleRemoveOocAction = (oocIndex: number) => {
    if (beatIndex < 0) return;
    updateCurrentBeat((beat) => {
      let seen = 0;
      const nextActions = beat.actions.filter((action) => {
        if (action.type !== "ooc") return true;
        const keep = seen !== oocIndex;
        seen += 1;
        return keep;
      });
      return { ...beat, actions: nextActions };
    });
    setSelectedOocIndex((prev) => Math.max(0, prev - 1));
  };

  const handleUploadOocSticker = async (oocIndex: number, file: File) => {
    try {
      const ext = file.name.toLowerCase().endsWith(".webp")
        ? ".webp"
        : file.name.toLowerCase().endsWith(".jpg") ||
            file.name.toLowerCase().endsWith(".jpeg")
          ? ".jpg"
          : file.name.toLowerCase().endsWith(".svg")
            ? ".svg"
            : ".png";
      const path = `assets/stickers/ooc-${Date.now().toString(36)}${ext}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      setAssets((prev) => {
        const next = new Map(prev);
        next.set(path, { mime: file.type || "image/png", bytes });
        return next;
      });
      handleUpdateOocAction(oocIndex, {
        avatarAsset: path,
        avatarCastId: null,
      });
      setStatusMessage(`已为场外便签贴上自定义贴纸「${file.name}」`);
    } catch (error) {
      setStatusMessage(
        `读取贴纸失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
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

  const backdropCatalog = script.customBackdrops ?? [];
  const activeStageBackdrop = currentSnapshot.customBackdrop;
  const effectiveBackdropId =
    selectedBackdropId &&
    backdropCatalog.some((b) => b.id === selectedBackdropId)
      ? selectedBackdropId
      : (activeStageBackdrop?.backdropId ?? backdropCatalog[0]?.id ?? "");
  const activeStageBackdropAsset = activeStageBackdrop
    ? backdropCatalog.find((b) => b.id === activeStageBackdrop.backdropId)
    : undefined;

  useEffect(() => {
    const objectUrls: string[] = [];
    const nextThumbs: Record<string, string> = {};
    for (const bg of script.customBackdrops ?? []) {
      const asset = assets.get(bg.imageAsset);
      if (!asset) continue;
      const url = URL.createObjectURL(
        new Blob([asset.bytes as unknown as BlobPart], { type: asset.mime }),
      );
      objectUrls.push(url);
      nextThumbs[bg.id] = url;
    }
    setBackdropThumbUrls(nextThumbs);
    return () => {
      for (const u of objectUrls) URL.revokeObjectURL(u);
    };
  }, [script.customBackdrops, assets]);

  const handleImportBackdropFiles = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    const createdBackdrops: StageBackdropAsset[] = [];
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
            : ext === ".webp"
              ? "image/webp"
              : "image/jpeg");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const id = `bg-${Date.now().toString(36)}-${i}`;
      const assetPath = `assets/backdrops/${id}${ext}`;
      const cleanName =
        file.name.replace(/\.[^.]+$/, "").trim().slice(0, 24) ||
        `背景 ${i + 1}`;
      addedAssets.push([assetPath, { mime, bytes }]);
      createdBackdrops.push({
        id,
        name: cleanName,
        imageAsset: assetPath,
        style: "cutout",
      });
    }
    setAssets((prev) => {
      const next = new Map(prev);
      for (const [k, v] of addedAssets) next.set(k, v);
      return next;
    });
    setScript((prev) => ({
      ...prev,
      customBackdrops: [...(prev.customBackdrops ?? []), ...createdBackdrops],
    }));
    const first = createdBackdrops[0];
    if (first) {
      setSelectedBackdropId(first.id);
      const targetBeat = beatIndex >= 0 ? beatIndex : 0;
      if (beatIndex < 0) setBeatIndex(0);
      updateCurrentSkit((skit) => ({
        ...skit,
        beats: skit.beats.map((b, idx) =>
          idx !== targetBeat
            ? b
            : {
                ...b,
                actions: [
                  ...b.actions.filter(
                    (a) =>
                      a.type !== "backdrop_enter" && a.type !== "backdrop_exit",
                  ),
                  {
                    type: "backdrop_enter",
                    backdropId: first.id,
                    xPct: 50,
                    yPct: 38,
                    scale: 1,
                    rotation: 0,
                    opacity: 1,
                  },
                ],
              },
        ),
      }));
      setActiveTab("staging");
      jumpToSettingSection("backdrop");
      setStatusMessage(
        `已导入 ${createdBackdrops.length} 张剪纸白边背景（${first.name} 已摆上舞台）`,
      );
    }
  };

  const handleApplyBackdropToBeat = (
    backdropId: string,
    targetBeatIdx?: number,
    coords?: { xPct?: number; yPct?: number },
  ) => {
    const safeBeatIdx =
      targetBeatIdx !== undefined
        ? Math.max(0, Math.min(currentSkit.beats.length - 1, targetBeatIdx))
        : beatIndex >= 0
          ? beatIndex
          : 0;
    if (beatIndex < 0) setBeatIndex(0);
    setSelectedBackdropId(backdropId);
    const snapAtBeat = computeStageState(script, skitIndex, safeBeatIdx);
    const existing = snapAtBeat.customBackdrop;
    updateCurrentSkit((skit) => ({
      ...skit,
      beats: skit.beats.map((b, idx) =>
        idx !== safeBeatIdx
          ? b
          : {
              ...b,
              actions: [
                ...b.actions.filter(
                  (a) =>
                    a.type !== "backdrop_enter" && a.type !== "backdrop_exit",
                ),
                {
                  type: "backdrop_enter",
                  backdropId,
                  xPct: coords?.xPct ?? existing?.xPct ?? 50,
                  yPct: coords?.yPct ?? existing?.yPct ?? 38,
                  scale: existing?.scale ?? 1,
                  rotation: existing?.rotation ?? 0,
                  opacity: existing?.opacity ?? 1,
                },
              ],
            },
      ),
    }));
    setActiveTab("staging");
    jumpToSettingSection("backdrop");
  };

  const handleClearBackdropOnBeat = () => {
    if (beatIndex < 0) return;
    const prevHadBackdrop =
      beatIndex > 0 &&
      Boolean(
        computeStageState(script, skitIndex, beatIndex - 1).customBackdrop,
      );
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: [
        ...beat.actions.filter(
          (a) => a.type !== "backdrop_enter" && a.type !== "backdrop_exit",
        ),
        ...(prevHadBackdrop ? [{ type: "backdrop_exit" as const }] : []),
      ],
    }));
    setStatusMessage("已撤下本拍背景，恢复纯台面");
  };

  const handleUpdateBackdropPlacement = (patch: {
    xPct?: number;
    yPct?: number;
    scale?: number;
    rotation?: number;
    opacity?: number;
  }) => {
    if (beatIndex < 0) return;
    const base = currentSnapshot.customBackdrop;
    if (!base) return;
    updateCurrentBeat((beat) => {
      const latest = beat.actions.find(
        (a): a is Extract<StageAction, { type: "backdrop_enter" }> =>
          a.type === "backdrop_enter",
      );
      return {
        ...beat,
        actions: [
          ...beat.actions.filter(
            (a) => a.type !== "backdrop_enter" && a.type !== "backdrop_exit",
          ),
          {
            type: "backdrop_enter",
            backdropId: latest?.backdropId ?? base.backdropId,
            xPct: patch.xPct ?? latest?.xPct ?? base.xPct,
            yPct: patch.yPct ?? latest?.yPct ?? base.yPct,
            scale: patch.scale ?? latest?.scale ?? base.scale,
            rotation: patch.rotation ?? latest?.rotation ?? base.rotation,
            opacity: patch.opacity ?? latest?.opacity ?? base.opacity,
          },
        ],
      };
    });
  };

  const handleUpdateBackdropAsset = (
    backdropId: string,
    patch: Partial<StageBackdropAsset>,
  ) => {
    setScript((prev) => ({
      ...prev,
      customBackdrops: (prev.customBackdrops ?? []).map((b) =>
        b.id === backdropId ? { ...b, ...patch } : b,
      ),
    }));
  };

  const handleDeleteBackdropAsset = (backdropId: string) => {
    setScript((prev) => ({
      ...prev,
      customBackdrops: (prev.customBackdrops ?? []).filter(
        (b) => b.id !== backdropId,
      ),
      skits: prev.skits.map((s) => ({
        ...s,
        beats: s.beats.map((b) => ({
          ...b,
          actions: b.actions.filter(
            (a) =>
              !(a.type === "backdrop_enter" && a.backdropId === backdropId),
          ),
        })),
      })),
    }));
    setStatusMessage("已删除背景素材");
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
  const activeOocActions = (currentBeat?.actions ?? []).filter(
    (a): a is Extract<StageAction, { type: "ooc" }> => a.type === "ooc",
  );
  const effectiveOocIndex =
    activeOocActions.length > 0
      ? Math.min(selectedOocIndex, activeOocActions.length - 1)
      : 0;
  const activeOocAction = activeOocActions[effectiveOocIndex];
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
  const selectedActorStickers = (currentBeat?.actions ?? [])
    .filter(
      (a): a is Extract<StageAction, { type: "sticker" }> =>
        a.type === "sticker" && a.castId === effectiveActorId,
    )
    .map((action, stickerIndex) => ({ action, stickerIndex }));
  const effectiveStickerIndex = Math.min(
    selectedStickerIndex,
    Math.max(0, selectedActorStickers.length - 1),
  );
  const selectedActorSticker =
    selectedActorStickers[effectiveStickerIndex]?.action;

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
  const minBottomH = 116;
  const maxBottomH = Math.max(minBottomH, fullH - 168);
  const bottomDockH = Math.round(
    Math.max(minBottomH, Math.min(maxBottomH, fullH * layoutRatios.bottomFrac)),
  );
  const topRowH = Math.max(156, fullH - bottomDockH - dockGap);

  const rawLeftW = leftBinOpen
    ? Math.round(Math.max(156, Math.min(380, fullW * layoutRatios.leftFrac)))
    : 0;
  const rawRightW = Math.round(
    Math.max(204, Math.min(440, fullW * layoutRatios.rightFrac)),
  );
  const minCenterW = 190;
  const sideBudget = Math.max(
    180,
    fullW - minCenterW - dockGap * (leftBinOpen ? 2 : 1),
  );
  const sideTotal = rawLeftW + rawRightW;
  const sideFit = sideTotal > sideBudget ? sideBudget / sideTotal : 1;
  const leftDockW = leftBinOpen ? Math.round(rawLeftW * sideFit) : 0;
  const rightDockW = Math.round(rawRightW * sideFit);

  const monitorHeaderH = 20;
  const monitorTransportH = 28;
  const centerX = originX + (leftDockW > 0 ? leftDockW + dockGap : 0);
  const centerSlotW = Math.max(
    minCenterW,
    fullW - rightDockW - dockGap - (leftDockW > 0 ? leftDockW + dockGap : 0),
  );
  const centerSlotH = Math.max(
    96,
    topRowH - monitorHeaderH - monitorTransportH - 10,
  );
  const monitorCompact = centerSlotW < 500;
  const monitorTight = centerSlotW < 340;

  const startSplitterDrag = (
    axis: "left" | "right" | "bottom",
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setIsResizingLayout(true);
    const startX = event.clientX;
    const startY = event.clientY;
    const startRatios = { ...layoutRatios };
    let latest = startRatios;

    const onMove = (moveEvent: PointerEvent) => {
      if (axis === "left") {
        const nextLeft = Number(
          Math.max(
            0.14,
            Math.min(0.35, startRatios.leftFrac + (moveEvent.clientX - startX) / fullW),
          ).toFixed(4),
        );
        latest = { ...startRatios, leftFrac: nextLeft };
      } else if (axis === "right") {
        const nextRight = Number(
          Math.max(
            0.17,
            Math.min(0.42, startRatios.rightFrac - (moveEvent.clientX - startX) / fullW),
          ).toFixed(4),
        );
        latest = { ...startRatios, rightFrac: nextRight };
      } else {
        const nextBottom = Number(
          Math.max(
            0.16,
            Math.min(0.62, startRatios.bottomFrac - (moveEvent.clientY - startY) / fullH),
          ).toFixed(4),
        );
        latest = { ...startRatios, bottomFrac: nextBottom };
      }
      setLayoutRatios(latest);
    };

    const onUp = () => {
      setIsResizingLayout(false);
      persistLayoutRatios(latest);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const applyWorkspacePreset = (preset: "stage" | "balanced" | "timeline") => {
    let next = { leftFrac: 0.21, rightFrac: 0.26, bottomFrac: 0.34 };
    if (preset === "stage") {
      setLeftBinOpen(false);
      next = { leftFrac: 0.18, rightFrac: 0.22, bottomFrac: 0.2 };
    } else if (preset === "timeline") {
      setLeftBinOpen(true);
      next = { leftFrac: 0.19, rightFrac: 0.24, bottomFrac: 0.52 };
    } else {
      setLeftBinOpen(true);
    }
    setLayoutRatios(next);
    persistLayoutRatios(next);
  };

  const parseTimelineDragData = (
    event: React.DragEvent,
  ): TimelineDragPayload | null => {
    if (timelineDrag) return timelineDrag;
    try {
      const raw = event.dataTransfer.getData("text/plain");
      if (!raw) return null;
      return JSON.parse(raw) as TimelineDragPayload;
    } catch {
      return null;
    }
  };

  const beginTimelineDrag = (
    event: React.DragEvent,
    payload: TimelineDragPayload,
  ) => {
    event.stopPropagation();
    setTimelineDrag(payload);
    event.dataTransfer.effectAllowed =
      payload.kind.startsWith("asset-") ? "copy" : "copyMove";
    try {
      event.dataTransfer.setData("text/plain", JSON.stringify(payload));
    } catch {
      // ignore
    }
  };

  const endTimelineDrag = () => {
    setTimelineDrag(null);
    setTimelineDropCell(null);
  };

  const handleDropAssetIntoBeat = (
    asset: {
      kind:
        | "asset-cast"
        | "asset-prop"
        | "asset-backdrop"
        | "asset-component"
        | "asset-lighting";
      castId?: string;
      propId?: string;
      backdropId?: string;
      component?: "dice" | "ooc" | "storyteller";
      lightingPreset?: LightingPresetId;
      label: string;
    },
    target: {
      beatIdx: number;
      slot?: PuppetSlot;
      xPct?: number;
      yPct?: number;
    },
  ) => {
    const safeBeatIdx = Math.max(
      0,
      Math.min(currentSkit.beats.length - 1, target.beatIdx),
    );
    if (safeBeatIdx < 0) return;
    setAutoPlay(false);
    setBeatIndex(safeBeatIdx);

    if (asset.kind === "asset-cast" && asset.castId) {
      const castId = asset.castId;
      const member = script.cast.find((c) => c.id === castId);
      const slot = target.slot ?? member?.defaultSlot ?? "center";
      const snapAtTarget = computeStageState(script, skitIndex, safeBeatIdx);
      const alreadyOnStage = snapAtTarget.puppets.some(
        (p) => p.castId === castId,
      );
      const enteredThisBeat = currentSkit.beats[safeBeatIdx]?.actions.some(
        (a) => a.type === "enter" && a.castId === castId,
      );

      updateCurrentSkit((skit) => ({
        ...skit,
        beats: skit.beats.map((b, idx) => {
          if (idx !== safeBeatIdx) return b;
          const freeCoords =
            target.xPct != null && target.yPct != null
              ? { xPct: target.xPct, yPct: target.yPct }
              : {};
          if (alreadyOnStage && !enteredThisBeat) {
            return {
              ...b,
              actions: [
                ...b.actions.filter(
                  (a) =>
                    !((a.type === "move" || a.type === "exit") && a.castId === castId),
                ),
                { type: "move", castId, slot, ...freeCoords },
              ],
            };
          }
          const prevEnter = b.actions.find(
            (a): a is Extract<StageAction, { type: "enter" }> =>
              a.type === "enter" && a.castId === castId,
          );
          return {
            ...b,
            actions: [
              ...b.actions.filter(
                (a) =>
                  !((a.type === "enter" || a.type === "exit") && a.castId === castId),
              ),
              {
                type: "enter",
                castId,
                slot,
                style: prevEnter?.style ?? "pop",
                ...(prevEnter?.scale != null ? { scale: prevEnter.scale } : {}),
                ...freeCoords,
              },
            ],
          };
        }),
      }));
      setSelectedActorId(castId);
      setActiveTab("staging");
      jumpToSettingSection("actor");
      setStatusMessage(
        target.xPct != null && target.yPct != null
          ? `已将「${asset.label}」摆放至第 ${safeBeatIdx + 1} 拍（${Math.round(target.xPct)}%, ${Math.round(target.yPct)}%）`
          : `已拖入「${asset.label}」→ 第 ${safeBeatIdx + 1} 拍 · ${SLOT_LABELS[slot]}位`,
      );
      return;
    }

    if (asset.kind === "asset-prop" && asset.propId) {
      const propId = asset.propId;
      const slot = target.slot ?? "center";
      updateCurrentSkit((skit) => ({
        ...skit,
        beats: skit.beats.map((b, idx) => {
          if (idx !== safeBeatIdx) return b;
          const prevProp = b.actions.find(
            (a): a is Extract<StageAction, { type: "prop_enter" }> =>
              a.type === "prop_enter" && a.propId === propId,
          );
          return {
            ...b,
            actions: [
              ...b.actions.filter(
                (a) =>
                  !(
                    (a.type === "prop_enter" || a.type === "prop_exit") &&
                    a.propId === propId
                  ),
              ),
              {
                type: "prop_enter",
                propId,
                slot,
                layer: prevProp?.layer ?? "front",
                ...(target.xPct != null && target.yPct != null
                  ? { xPct: target.xPct, yPct: target.yPct }
                  : prevProp?.xPct != null && prevProp?.yPct != null
                    ? { xPct: prevProp.xPct, yPct: prevProp.yPct }
                    : {}),
                scale: prevProp?.scale ?? 1,
                rotation: prevProp?.rotation ?? 0,
              },
            ],
          };
        }),
      }));
      setSelectedPropId(propId);
      setActiveTab("staging");
      jumpToSettingSection("prop");
      setStatusMessage(`已将道具「${asset.label}」摆放到第 ${safeBeatIdx + 1} 拍`);
      return;
    }

    if (asset.kind === "asset-backdrop" && asset.backdropId) {
      handleApplyBackdropToBeat(
        asset.backdropId,
        safeBeatIdx,
        target.xPct != null && target.yPct != null
          ? { xPct: target.xPct, yPct: target.yPct }
          : undefined,
      );
      setStatusMessage(
        target.xPct != null && target.yPct != null
          ? `已将剪纸背景「${asset.label}」摆放至第 ${safeBeatIdx + 1} 拍（${Math.round(target.xPct)}%, ${Math.round(target.yPct)}%）`
          : `已将剪纸背景「${asset.label}」应用于第 ${safeBeatIdx + 1} 拍`,
      );
      return;
    }

    if (asset.kind === "asset-lighting" && asset.lightingPreset) {
      const presetId = asset.lightingPreset;
      updateCurrentSkit((skit) => ({
        ...skit,
        beats: skit.beats.map((b, idx) => {
          if (idx !== safeBeatIdx) return b;
          const prevAtmo = b.actions.find(
            (a): a is Extract<StageAction, { type: "atmosphere" }> =>
              a.type === "atmosphere",
          );
          return {
            ...b,
            actions: [
              ...b.actions.filter((a) => a.type !== "atmosphere"),
              {
                type: "atmosphere",
                lightingPreset: presetId,
                weather: prevAtmo?.weather ?? "none",
                intensity: prevAtmo?.intensity ?? 0.72,
              },
            ],
          };
        }),
      }));
      setLeftBinOpen(true);
      setAssetBinTab("lighting");
      setAtmosphereScope("beat");
      jumpToSettingSection("lighting");
      setStatusMessage(`已将光影「${asset.label}」应用于第 ${safeBeatIdx + 1} 拍`);
      return;
    }

    if (asset.kind === "asset-component" && asset.component) {
      if (asset.component === "dice") {
        const actorId =
          effectiveActorId || script.cast[0]?.id || script.storytellerId;
        const freePos =
          target.xPct != null && target.yPct != null
            ? { xPct: target.xPct, yPct: target.yPct }
            : {};
        updateCurrentSkit((skit) => ({
          ...skit,
          beats: skit.beats.map((b, idx) => {
            if (idx !== safeBeatIdx) return b;
            const existingDice = b.actions.find((a) => a.type === "dice");
            if (existingDice && existingDice.type === "dice") {
              return {
                ...b,
                actions: b.actions.map((a) =>
                  a.type === "dice" ? { ...a, ...freePos } : a,
                ),
              };
            }
            return {
              ...b,
              actions: [
                ...b.actions,
                {
                  type: "dice",
                  card: {
                    actorId,
                    skill: "侦查",
                    notation: "1d100",
                    total: 12,
                    target: 65,
                    badge: "success",
                    hiddenSpoiler: false,
                  },
                  ...freePos,
                },
              ],
            };
          }),
        }));
        setActiveTab("staging");
        jumpToSettingSection("dice");
        setStatusMessage(`已在第 ${safeBeatIdx + 1} 拍放入检定骰签`);
      } else if (asset.component === "ooc") {
        const beatOocCount =
          currentSkit.beats[safeBeatIdx]?.actions.filter(
            (a) => a.type === "ooc",
          ).length ?? 0;
        if (beatOocCount >= 4) {
          setStatusMessage("单拍最多可贴 4 张场外便签");
          return;
        }
        const xPct =
          target.xPct != null
            ? Number(Math.max(2, Math.min(82, target.xPct - 8)).toFixed(1))
            : 5 + beatOocCount * 8;
        const yPct =
          target.yPct != null
            ? Number(Math.max(4, Math.min(76, target.yPct - 6)).toFixed(1))
            : 8 + beatOocCount * 14;
        updateCurrentSkit((skit) => ({
          ...skit,
          beats: skit.beats.map((b, idx) =>
            idx === safeBeatIdx
              ? {
                  ...b,
                  actions: [
                    ...b.actions,
                    {
                      type: "ooc",
                      author:
                        script.cast.find((m) => m.id === effectiveActorId)
                          ?.name ?? "场外(PL)",
                      text: "这一骰绝对有问题！",
                      xPct,
                      yPct,
                      scale: 1,
                      paperColor: "yellow",
                      avatarCastId: effectiveActorId || undefined,
                    },
                  ],
                }
              : b,
          ),
        }));
        setSelectedOocIndex(beatOocCount);
        setActiveTab("staging");
        jumpToSettingSection("ooc");
        setStatusMessage(`已在第 ${safeBeatIdx + 1} 拍贴上场外便签`);
      } else if (asset.component === "storyteller") {
        const freePos =
          target.xPct != null && target.yPct != null
            ? { xPct: target.xPct, yPct: target.yPct }
            : {};
        updateCurrentSkit((skit) => ({
          ...skit,
          beats: skit.beats.map((b, idx) => {
            if (idx !== safeBeatIdx) return b;
            const prevSt = b.actions.find(
              (a): a is Extract<StageAction, { type: "storyteller" }> =>
                a.type === "storyteller",
            );
            return {
              ...b,
              actions: [
                ...b.actions.filter((a) => a.type !== "storyteller"),
                {
                  type: "storyteller",
                  text: prevSt?.text ?? "说书人轻摇折扇，卖了个关子。",
                  mood: prevSt?.mood ?? "wry",
                  ...(prevSt?.scale != null ? { scale: prevSt.scale } : {}),
                  ...freePos,
                },
              ],
            };
          }),
        }));
        setActiveTab("staging");
        jumpToSettingSection("storyteller");
        setStatusMessage(`已在第 ${safeBeatIdx + 1} 拍加入说书人旁白`);
      }
    }
  };

  const handleUpdateDiceTransform = (
    patch: Partial<{ xPct: number | null; yPct: number | null; scale: number | null }>,
  ) => {
    if (beatIndex < 0) return;
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: beat.actions.map((a) => {
        if (a.type !== "dice" && a.type !== "group_check") return a;
        const nextX = patch.xPct === null ? undefined : (patch.xPct ?? a.xPct);
        const nextY = patch.yPct === null ? undefined : (patch.yPct ?? a.yPct);
        const nextScale =
          patch.scale === null ? undefined : (patch.scale ?? a.scale);
        return {
          ...a,
          xPct: nextX,
          yPct: nextY,
          scale: nextScale,
        };
      }),
    }));
  };

  const handleUpdateStorytellerTransform = (
    patch: Partial<{ xPct: number | null; yPct: number | null; scale: number | null }>,
  ) => {
    if (beatIndex < 0) return;
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: beat.actions.map((a) => {
        if (a.type !== "storyteller") return a;
        const nextX = patch.xPct === null ? undefined : (patch.xPct ?? a.xPct);
        const nextY = patch.yPct === null ? undefined : (patch.yPct ?? a.yPct);
        const nextScale =
          patch.scale === null ? undefined : (patch.scale ?? a.scale);
        return {
          ...a,
          xPct: nextX,
          yPct: nextY,
          scale: nextScale,
        };
      }),
    }));
  };

  const handleRemoveActorSpan = (
    castId: string,
    startIdx: number,
    endIdx: number,
    name: string,
  ) => {
    setAutoPlay(false);
    updateCurrentSkit((skit) => ({
      ...skit,
      beats: skit.beats.map((b, idx) => {
        if (idx < startIdx || idx > endIdx + 1) return b;
        return {
          ...b,
          actions: b.actions.filter(
            (a) =>
              !(
                (a.type === "enter" || a.type === "exit") &&
                a.castId === castId
              ),
          ),
        };
      }),
    }));
    setStatusMessage(`已移除「${name}」第 ${startIdx + 1}–${endIdx + 1} 拍在场段`);
  };

  const handleRemovePropSpan = (
    propId: string,
    startIdx: number,
    endIdx: number,
    name: string,
  ) => {
    setAutoPlay(false);
    updateCurrentSkit((skit) => ({
      ...skit,
      beats: skit.beats.map((b, idx) => {
        if (idx < startIdx || idx > endIdx + 1) return b;
        return {
          ...b,
          actions: b.actions.filter(
            (a) =>
              !(
                (a.type === "prop_enter" || a.type === "prop_exit") &&
                a.propId === propId
              ),
          ),
        };
      }),
    }));
    setStatusMessage(`已移除道具「${name}」第 ${startIdx + 1}–${endIdx + 1} 拍`);
  };

  const handleRemoveLightingSpan = (
    startIdx: number,
    endIdx: number,
    label: string,
  ) => {
    setAutoPlay(false);
    const result = removeLightingSpan(script, skitIndex, startIdx, endIdx);
    if (!result.removed) {
      setStatusMessage("台面必须保留基础光影，不能全部清空");
      return;
    }
    setScript((prev) => ({
      ...prev,
      skits: prev.skits.map((s, idx) =>
        idx === skitIndex ? result.skit : s,
      ),
    }));
    setStatusMessage(
      `已移除「${label}」（第 ${startIdx + 1}–${endIdx + 1} 拍）并合并回相邻光影`,
    );
  };

  const handlePropExit = (propId: string) => {
    if (beatIndex < 0) return;
    const propName = propCatalog.find((p) => p.id === propId)?.name ?? "道具";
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
        { type: "prop_exit", propId },
      ],
    }));
    setStatusMessage(`已从本拍撤离道具「${propName}」`);
  };

  const handleRemoveOocByIndex = (oocIndex: number) => {
    if (beatIndex < 0) return;
    let seen = -1;
    updateCurrentBeat((beat) => ({
      ...beat,
      actions: beat.actions.filter((a) => {
        if (a.type !== "ooc") return true;
        seen += 1;
        return seen !== oocIndex;
      }),
    }));
    setSelectedOocIndex(0);
    setStatusMessage("已移除场外便签");
  };

  const cloneStageAction = (action: StageAction): StageAction =>
    JSON.parse(JSON.stringify(action)) as StageAction;

  const mergeActionIntoBeatList = (
    existingList: StageAction[],
    incoming: StageAction,
  ): StageAction[] => {
    const filtered = existingList.filter((existing) => {
      if (
        incoming.type === "atmosphere" ||
        incoming.type === "curtain" ||
        incoming.type === "sfx" ||
        incoming.type === "dice" ||
        incoming.type === "storyteller" ||
        incoming.type === "impulse"
      ) {
        return existing.type !== incoming.type;
      }
      if (
        (incoming.type === "pose" ||
          incoming.type === "facing" ||
          incoming.type === "enter" ||
          incoming.type === "move" ||
          incoming.type === "exit") &&
        existing.type === incoming.type &&
        "castId" in existing &&
        existing.castId === incoming.castId
      ) {
        return false;
      }
      if (
        incoming.type === "prop_enter" &&
        existing.type === "prop_enter" &&
        existing.propId === incoming.propId
      ) {
        return false;
      }
      return true;
    });
    return [...filtered, incoming];
  };

  const handleMoveOrCopyActionBetweenBeats = (
    fromBeatIdx: number,
    actionIndex: number,
    toBeatIdx: number,
    label: string,
    copyMode = false,
  ) => {
    if (fromBeatIdx === toBeatIdx) return;
    setAutoPlay(false);
    updateCurrentSkit((skit) => {
      const srcBeat = skit.beats[fromBeatIdx];
      const dstBeat = skit.beats[toBeatIdx];
      if (!srcBeat || !dstBeat) return skit;
      const source = srcBeat.actions[actionIndex];
      if (!source) return skit;
      const cloned = cloneStageAction(source);

      const nextBeats = skit.beats.map((b, idx) => {
        if (!copyMode && idx === fromBeatIdx) {
          return {
            ...b,
            actions: b.actions.filter((_, ai) => ai !== actionIndex),
          };
        }
        if (idx === toBeatIdx) {
          return {
            ...b,
            actions: mergeActionIntoBeatList(b.actions, cloned),
          };
        }
        return b;
      });
      return { ...skit, beats: nextBeats };
    });
    setBeatIndex(toBeatIdx);
    setStatusMessage(
      copyMode
        ? `已复制「${label}」至第 ${toBeatIdx + 1} 拍`
        : `已将「${label}」拖至第 ${toBeatIdx + 1} 拍`,
    );
  };

  const handleCopyActionToFollowingBeats = (
    fromBeatIdx: number,
    actionIndex: number,
    label: string,
  ) => {
    const count = Math.max(0, currentSkit.beats.length - 1 - fromBeatIdx);
    if (count <= 0) {
      setStatusMessage("当前已是本幕最后一拍，无可延续复制的后续拍");
      return;
    }
    setAutoPlay(false);
    updateCurrentSkit((skit) => {
      const source = skit.beats[fromBeatIdx]?.actions[actionIndex];
      if (!source) return skit;
      return {
        ...skit,
        beats: skit.beats.map((b, idx) =>
          idx > fromBeatIdx
            ? {
                ...b,
                actions: mergeActionIntoBeatList(
                  b.actions,
                  cloneStageAction(source),
                ),
              }
            : b,
        ),
      };
    });
    setStatusMessage(`已将「${label}」延续复制到后续 ${count} 拍`);
  };

  const handleDeleteActionAtBeat = (
    targetBeatIdx: number,
    actionIndex: number,
    label: string,
  ) => {
    setAutoPlay(false);
    updateCurrentSkit((skit) => ({
      ...skit,
      beats: skit.beats.map((b, idx) =>
        idx === targetBeatIdx
          ? {
              ...b,
              actions: b.actions.filter((_, ai) => ai !== actionIndex),
            }
          : b,
      ),
    }));
    setStatusMessage(`已从第 ${targetBeatIdx + 1} 拍移除「${label}」`);
  };

  const handleReorderOrDuplicateBeatTo = (
    fromBeatIdx: number,
    toBeatIdx: number,
    copyMode = false,
  ) => {
    if (!copyMode && fromBeatIdx === toBeatIdx) return;
    setAutoPlay(false);
    updateCurrentSkit((skit) => {
      if (
        fromBeatIdx < 0 ||
        toBeatIdx < 0 ||
        fromBeatIdx >= skit.beats.length ||
        toBeatIdx >= skit.beats.length
      ) {
        return skit;
      }
      const nextBeats = skit.beats.slice();
      if (copyMode) {
        const clonedBeat = JSON.parse(
          JSON.stringify(nextBeats[fromBeatIdx]),
        ) as TheaterScript["skits"][number]["beats"][number];
        clonedBeat.id = `beat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        nextBeats.splice(toBeatIdx + (toBeatIdx >= fromBeatIdx ? 1 : 0), 0, clonedBeat);
      } else {
        const [movedBeat] = nextBeats.splice(fromBeatIdx, 1);
        nextBeats.splice(toBeatIdx, 0, movedBeat);
      }
      return { ...skit, beats: nextBeats };
    });
    setBeatIndex(copyMode && toBeatIdx >= fromBeatIdx ? toBeatIdx + 1 : toBeatIdx);
    setStatusMessage(
      copyMode
        ? `已复制第 ${fromBeatIdx + 1} 拍至第 ${toBeatIdx + (toBeatIdx >= fromBeatIdx ? 2 : 1)} 拍`
        : `已将第 ${fromBeatIdx + 1} 拍调换至第 ${toBeatIdx + 1} 拍`,
    );
  };

  const openSubclipContextMenu = (
    event: React.MouseEvent,
    fromBeatIdx: number,
    actionIndex: number,
    label: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const menuW = 168;
    const menuH = 108;
    const x = Math.max(8, Math.min(vw - menuW - 8, event.clientX));
    const y = Math.max(8, Math.min(vh - menuH - 8, event.clientY));
    setTimelineContextMenu({ x, y, fromBeatIdx, actionIndex, label });
  };

  const renderSubclipQuickActions = (
    fromBeatIdx: number,
    actionIndex: number,
    label: string,
  ) => {
    const hasNextBeat = fromBeatIdx < currentSkit.beats.length - 1;
    return (
      <span
        className="vt-subclip-actions"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {hasNextBeat && (
          <span
            role="button"
            tabIndex={-1}
            className="vt-subclip-act-btn"
            aria-label={`复制「${label}」到下一拍`}
            title="复制到下一拍（也可按住 Alt/Option 拖到任意拍）"
            onClick={(e) => {
              e.stopPropagation();
              handleMoveOrCopyActionBetweenBeats(
                fromBeatIdx,
                actionIndex,
                fromBeatIdx + 1,
                label,
                true,
              );
            }}
          >
            ⧉
          </span>
        )}
        <span
          role="button"
          tabIndex={-1}
          className="vt-subclip-act-btn is-danger"
          aria-label={`移除「${label}」`}
          title="从本拍移除"
          onClick={(e) => {
            e.stopPropagation();
            handleDeleteActionAtBeat(fromBeatIdx, actionIndex, label);
          }}
        >
          ×
        </span>
      </span>
    );
  };

  const startBeatDurationTrim = (
    targetBeatIdx: number,
    initialDurMs: number,
    event: React.PointerEvent<HTMLSpanElement>,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const pxPerSec = 42 * timelineZoom;
    const onMove = (moveEvent: PointerEvent) => {
      const deltaMs = ((moveEvent.clientX - startX) / Math.max(12, pxPerSec)) * 1000;
      const snapped = Math.round((initialDurMs + deltaMs) / 100) * 100;
      const clamped = Math.max(1200, Math.min(9000, snapped));
      updateCurrentSkit((skit) => ({
        ...skit,
        beats: skit.beats.map((b, idx) =>
          idx === targetBeatIdx ? { ...b, autoAdvanceMs: clamped } : b,
        ),
      }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const directorScale = Math.min(1, centerSlotW / fullW, centerSlotH / fullH);
  const viewW = directorActive ? Math.round(fullW * directorScale) : fullW;
  const viewH = directorActive ? Math.round(fullH * directorScale) : fullH;
  const viewLeft = directorActive
    ? centerX + Math.round((centerSlotW - viewW) * 0.5)
    : originX;
  const viewTop = directorActive
    ? originY +
      monitorHeaderH +
      4 +
      Math.round((centerSlotH - viewH) * 0.5)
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
    width: `${Math.max(140, leftDockW)}px`,
    height: `${topRowH}px`,
  };

  const monitorHeaderStyle: CSSProperties = {
    left: `${centerX}px`,
    top: `${originY}px`,
    width: `${centerSlotW}px`,
    height: `${monitorHeaderH}px`,
  };

  const monitorTransportStyle: CSSProperties = {
    left: `${centerX}px`,
    top: `${originY + topRowH - monitorTransportH}px`,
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

  const timelineDetail: "compact" | "standard" | "rich" =
    timelineZoom >= 1.35
      ? "rich"
      : timelineZoom < 0.85
        ? "compact"
        : "standard";

  // Cumulative timecodes & pixel coordinates for the multi-track timeline ruler + spanning clip bars
  const beatTimelineMetrics = useMemo(() => {
    let cursorMs = 0;
    let cursorPx = 0;
    const entries = currentSkit.beats.map((beat, idx) => {
      const durMs = Math.max(1200, beat.autoAdvanceMs ?? 3600);
      const startMs = cursorMs;
      cursorMs += durMs;
      // Duration-proportional pixel width scaled smoothly by timelineZoom (0.6x..2.4x)
      const baseWidth = Math.min(230, Math.max(120, (durMs / 1000) * 42));
      const widthPx = Math.round(baseWidth * timelineZoom);
      const startPx = cursorPx;
      cursorPx += widthPx;
      return { beat, idx, startMs, durMs, widthPx, startPx };
    });
    const currentStartMs =
      beatIndex >= 0 && beatIndex < entries.length
        ? entries[beatIndex].startMs
        : 0;
    return {
      entries,
      totalMs: cursorMs,
      totalWidthPx: cursorPx,
      currentStartMs,
    };
  }, [currentSkit.beats, beatIndex, timelineZoom]);

  // Multi-beat continuous presence & regime span bars (Characters on stage, Props on stage, Lighting spans)
  const timelineSpans = useMemo(() => {
    const entries = beatTimelineMetrics.entries;
    const snapshots = entries.map((_, idx) =>
      computeStageState(script, skitIndex, idx),
    );
    const spanPx = (startIdx: number, endIdx: number) => {
      const first = entries[startIdx];
      const last = entries[endIdx];
      if (!first || !last) return { startPx: 0, widthPx: 0 };
      return {
        startPx: first.startPx,
        widthPx: last.startPx + last.widthPx - first.startPx,
      };
    };

    const packLanes = <T extends { startIdx: number; endIdx: number }>(
      items: T[],
    ): T[][] => {
      const sorted = items
        .slice()
        .sort((a, b) => a.startIdx - b.startIdx || b.endIdx - a.endIdx);
      const lanes: T[][] = [];
      for (const item of sorted) {
        let placed = false;
        for (const lane of lanes) {
          if (lane[lane.length - 1].endIdx < item.startIdx) {
            lane.push(item);
            placed = true;
            break;
          }
        }
        if (!placed) lanes.push([item]);
      }
      return lanes;
    };

    // 1. Actor on-stage spans across consecutive beats
    interface ActorSpan {
      id: string;
      castId: string;
      name: string;
      accentColor: string;
      slotLabel: string;
      startIdx: number;
      endIdx: number;
      startPx: number;
      widthPx: number;
    }
    const actorSpans: ActorSpan[] = [];
    for (const member of script.cast) {
      let runStart = -1;
      let lastSlot: PuppetSlot = "center";
      for (let i = 0; i <= snapshots.length; i++) {
        const puppet =
          i < snapshots.length
            ? snapshots[i].puppets.find((p) => p.castId === member.id)
            : undefined;
        if (puppet) {
          if (runStart < 0) runStart = i;
          lastSlot = puppet.slot;
        } else if (runStart >= 0) {
          const endIdx = i - 1;
          const geom = spanPx(runStart, endIdx);
          actorSpans.push({
            id: `${member.id}-${runStart}-${endIdx}`,
            castId: member.id,
            name: member.name,
            accentColor: member.accentColor,
            slotLabel: SLOT_LABELS[lastSlot],
            startIdx: runStart,
            endIdx,
            ...geom,
          });
          runStart = -1;
        }
      }
    }

    // 2. Prop on-stage spans across consecutive beats
    interface PropSpan {
      id: string;
      propId: string;
      name: string;
      startIdx: number;
      endIdx: number;
      startPx: number;
      widthPx: number;
    }
    const propSpans: PropSpan[] = [];
    const seenPropIds = new Set<string>();
    for (const snap of snapshots) {
      for (const p of snap.propsOnStage) seenPropIds.add(p.propId);
    }
    for (const propId of seenPropIds) {
      const propAsset = propCatalog.find((p) => p.id === propId);
      const name = propAsset?.name ?? "道具";
      let runStart = -1;
      for (let i = 0; i <= snapshots.length; i++) {
        const present =
          i < snapshots.length &&
          snapshots[i].propsOnStage.some((p) => p.propId === propId);
        if (present) {
          if (runStart < 0) runStart = i;
        } else if (runStart >= 0) {
          const endIdx = i - 1;
          const geom = spanPx(runStart, endIdx);
          propSpans.push({
            id: `${propId}-${runStart}-${endIdx}`,
            propId,
            name,
            startIdx: runStart,
            endIdx,
            ...geom,
          });
          runStart = -1;
        }
      }
    }

    // 3. Lighting & atmosphere continuous spans across consecutive beats
    interface LightingSpan {
      id: string;
      label: string;
      weatherLabel: string;
      swatch: string;
      hasCustom: boolean;
      startIdx: number;
      endIdx: number;
      startPx: number;
      widthPx: number;
    }
    const lightingSpans: LightingSpan[] = [];
    let lightRunStart = 0;
    const atmoSig = (idx: number) => {
      const a = snapshots[idx]?.atmosphere;
      if (!a) return "";
      return `${a.lightingPreset}|${a.weather}|${a.goboPattern}|${JSON.stringify(a.customLighting ?? {})}`;
    };
    for (let i = 1; i <= snapshots.length; i++) {
      if (i === snapshots.length || atmoSig(i) !== atmoSig(lightRunStart)) {
        const endIdx = i - 1;
        const a = snapshots[lightRunStart]?.atmosphere;
        if (a) {
          const lMeta = THEATER_LIGHTING_META.find(
            (m) => m.id === a.lightingPreset,
          );
          const wMeta =
            a.weather !== "none"
              ? THEATER_WEATHER_META.find((m) => m.id === a.weather)
              : undefined;
          const geom = spanPx(lightRunStart, endIdx);
          lightingSpans.push({
            id: `light-${lightRunStart}-${endIdx}`,
            label: lMeta?.label ?? a.lightingPreset,
            weatherLabel: wMeta?.label ?? "",
            swatch: lMeta?.swatches[0] ?? "#e8d5a8",
            hasCustom: Boolean(
              a.customLighting && Object.keys(a.customLighting).length > 0,
            ),
            startIdx: lightRunStart,
            endIdx,
            ...geom,
          });
        }
        lightRunStart = i;
      }
    }

    // 4. Custom paper-cutout backdrop continuous spans across consecutive beats
    interface BackdropSpan {
      id: string;
      backdropId: string;
      name: string;
      startIdx: number;
      endIdx: number;
      startPx: number;
      widthPx: number;
    }
    const backdropSpans: BackdropSpan[] = [];
    let bgRunStart = -1;
    let bgRunId = "";
    for (let i = 0; i <= snapshots.length; i++) {
      const curBgId =
        i < snapshots.length
          ? (snapshots[i].customBackdrop?.backdropId ?? "")
          : "";
      if (curBgId && curBgId === bgRunId) {
        continue;
      }
      if (bgRunStart >= 0 && bgRunId) {
        const endIdx = i - 1;
        const bgAsset = backdropCatalog.find((b) => b.id === bgRunId);
        const geom = spanPx(bgRunStart, endIdx);
        backdropSpans.push({
          id: `bg-${bgRunId}-${bgRunStart}-${endIdx}`,
          backdropId: bgRunId,
          name: bgAsset?.name ?? "自定义背景",
          startIdx: bgRunStart,
          endIdx,
          ...geom,
        });
      }
      if (curBgId) {
        bgRunStart = i;
        bgRunId = curBgId;
      } else {
        bgRunStart = -1;
        bgRunId = "";
      }
    }

    return {
      actorSpanLanes: packLanes(actorSpans),
      propSpanLanes: packLanes(propSpans),
      backdropSpanLanes: packLanes(backdropSpans),
      lightingSpanLanes: packLanes(lightingSpans),
    };
  }, [
    script,
    skitIndex,
    beatTimelineMetrics.entries,
    propCatalog,
    backdropCatalog,
  ]);

  const resolveSpanDisplayGeom = (
    kind: "actor" | "prop" | "lighting" | "backdrop",
    spanId: string,
    startIdx: number,
    endIdx: number,
    startPx: number,
    widthPx: number,
  ) => {
    const active =
      spanTrimPreview &&
      spanTrimPreview.kind === kind &&
      spanTrimPreview.spanId === spanId
        ? spanTrimPreview
        : null;
    if (!active) {
      return {
        displayStartIdx: startIdx,
        displayEndIdx: endIdx,
        displayStartPx: startPx,
        displayWidthPx: widthPx,
        isTrimming: false,
      };
    }
    const entries = beatTimelineMetrics.entries;
    const first = entries[active.nextStartIdx];
    const last = entries[active.nextEndIdx];
    return {
      displayStartIdx: active.nextStartIdx,
      displayEndIdx: active.nextEndIdx,
      displayStartPx: first ? first.startPx : startPx,
      displayWidthPx:
        first && last ? last.startPx + last.widthPx - first.startPx : widthPx,
      isTrimming: true,
    };
  };

  const startSpanTrim = (
    params: {
      kind: "actor" | "prop" | "lighting" | "backdrop";
      spanId: string;
      edge: "start" | "end" | "move";
      origStartIdx: number;
      origEndIdx: number;
      label: string;
      castId?: string;
      propId?: string;
      backdropId?: string;
      defaultSlot?: PuppetSlot;
    },
    event: React.PointerEvent<HTMLElement>,
  ) => {
    if (event.button !== 0) return;
    if (params.edge !== "move") {
      event.preventDefault();
      event.stopPropagation();
    }
    const lanesEl = event.currentTarget.closest(
      ".vt-nle-span-lanes",
    ) as HTMLElement | null;
    const entries = beatTimelineMetrics.entries;
    if (!lanesEl || entries.length === 0) return;

    const totalBeats = entries.length;
    const beatIdxAtClientX = (clientX: number) => {
      const rect = lanesEl.getBoundingClientRect();
      const relX = clientX - rect.left;
      if (relX <= 0) return 0;
      for (let i = 0; i < entries.length; i++) {
        if (relX < entries[i].startPx + entries[i].widthPx) {
          return i;
        }
      }
      return totalBeats - 1;
    };

    const startClientX = event.clientX;
    const startPointerBeat = beatIdxAtClientX(startClientX);
    let active = params.edge !== "move";
    let latestStart = params.origStartIdx;
    let latestEnd = params.origEndIdx;

    if (active) {
      setSpanTrimPreview({
        kind: params.kind,
        spanId: params.spanId,
        edge: params.edge,
        origStartIdx: params.origStartIdx,
        origEndIdx: params.origEndIdx,
        nextStartIdx: latestStart,
        nextEndIdx: latestEnd,
        label: params.label,
      });
    }

    const onMove = (moveEvent: PointerEvent) => {
      if (!active) {
        if (Math.abs(moveEvent.clientX - startClientX) < 6) return;
        active = true;
      }
      const curBeat = beatIdxAtClientX(moveEvent.clientX);
      if (params.edge === "start") {
        latestStart = Math.max(0, Math.min(params.origEndIdx, curBeat));
        latestEnd = params.origEndIdx;
      } else if (params.edge === "end") {
        latestStart = params.origStartIdx;
        latestEnd = Math.max(
          params.origStartIdx,
          Math.min(totalBeats - 1, curBeat),
        );
      } else {
        const spanLen = params.origEndIdx - params.origStartIdx;
        const delta = curBeat - startPointerBeat;
        latestStart = Math.max(
          0,
          Math.min(totalBeats - 1 - spanLen, params.origStartIdx + delta),
        );
        latestEnd = latestStart + spanLen;
      }
      setSpanTrimPreview({
        kind: params.kind,
        spanId: params.spanId,
        edge: params.edge,
        origStartIdx: params.origStartIdx,
        origEndIdx: params.origEndIdx,
        nextStartIdx: latestStart,
        nextEndIdx: latestEnd,
        label: params.label,
      });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setSpanTrimPreview(null);
      if (active) {
        spanDragSuppressClickRef.current = true;
        window.requestAnimationFrame(() => {
          spanDragSuppressClickRef.current = false;
        });
        if (
          latestStart !== params.origStartIdx ||
          latestEnd !== params.origEndIdx
        ) {
          setAutoPlay(false);
          setScript((prev) => ({
            ...prev,
            skits: prev.skits.map((s, idx) =>
              idx === skitIndex
                ? applyTimelineSpanTrim(prev, skitIndex, {
                    kind: params.kind,
                    origStartIdx: params.origStartIdx,
                    origEndIdx: params.origEndIdx,
                    nextStartIdx: latestStart,
                    nextEndIdx: latestEnd,
                    castId: params.castId,
                    propId: params.propId,
                    backdropId: params.backdropId,
                    defaultSlot: params.defaultSlot,
                  })
                : s,
            ),
          }));
          setStatusMessage(
            latestStart === latestEnd
              ? `已调整「${params.label}」排期：仅第 ${latestStart + 1} 拍`
              : `已调整「${params.label}」排期：第 ${latestStart + 1}–${latestEnd + 1} 拍`,
          );
        }
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const renderSpanBeatDividers = (trackName?: string) => {
    const dropEntry =
      trackName && timelineDropCell?.track === trackName
        ? beatTimelineMetrics.entries[timelineDropCell.beatIdx]
        : undefined;
    return (
      <>
        {dropEntry && (
          <span
            className="vt-nle-span-drop-col"
            style={{
              left: `${dropEntry.startPx}px`,
              width: `${dropEntry.widthPx}px`,
            }}
            aria-hidden="true"
          />
        )}
        {beatTimelineMetrics.entries.slice(1).map((entry) => (
          <span
            key={`span-div-${entry.beat.id}`}
            className="vt-nle-span-beat-divider"
            style={{ left: `${entry.startPx}px` }}
            aria-hidden="true"
          />
        ))}
      </>
    );
  };

  const resolveBeatIdxAtSpanLanesX = (
    clientX: number,
    containerEl: HTMLElement,
  ) => {
    const entries = beatTimelineMetrics.entries;
    if (entries.length === 0) return 0;
    const rect = containerEl.getBoundingClientRect();
    const relX = clientX - rect.left;
    if (relX <= 0) return 0;
    for (let i = 0; i < entries.length; i++) {
      if (relX < entries[i].startPx + entries[i].widthPx) return i;
    }
    return entries.length - 1;
  };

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
        ref={studioRootRef}
        role="region"
        aria-label={roomName ? `${roomName} · 台面小剧场` : "台面小剧场"}
        className={`vt-tabletop-stage ${indentRect ? "projected" : ""} ${
          exiting ? "exiting" : ""
        } ${isResizingLayout ? "is-resizing-layout" : ""}`}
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
          onUpdatePropTransform={(propId, patch) => {
            handleUpdatePropPlacement(propId, patch);
          }}
          selectedBackdropId={effectiveBackdropId}
          onSelectBackdrop={(backdropId) => {
            setSelectedBackdropId(backdropId);
            setActiveTab("staging");
            jumpToSettingSection("backdrop");
          }}
          onUpdateBackdropTransform={(patch) => {
            handleUpdateBackdropPlacement(patch);
          }}
          onRemoveBackdropFromStage={() => handleClearBackdropOnBeat()}
          selectedStickerIndex={effectiveStickerIndex}
          onSelectSticker={(castId, stickerIndex) => {
            setSelectedActorId(castId);
            setSelectedStickerIndex(stickerIndex);
            setActiveTab("staging");
            jumpToSettingSection("sticker");
          }}
          onUpdateStickerTransform={(castId, stickerIndex, patch) => {
            setSelectedActorId(castId);
            setSelectedStickerIndex(stickerIndex);
            handleUpdateStickerTransform(castId, stickerIndex, patch);
          }}
          onRemoveStickerFromStage={(castId, stickerIndex) => {
            setSelectedActorId(castId);
            handleRemoveStickerAtIndex(castId, stickerIndex);
          }}
          selectedOocIndex={activeOocAction ? effectiveOocIndex : null}
          onSelectOocNote={(oocIdx) => {
            setSelectedOocIndex(oocIdx);
            setActiveTab("staging");
          }}
          onUpdateOocTransform={(oocIdx, patch) => {
            handleUpdateOocAction(oocIdx, patch);
          }}
          onImportZip={() => zipInputRef.current?.click()}
          onExportZip={() => void handleExportZip()}
          busyZip={busyZip}
          onOpenLogImport={() => {
            setDirectorOpen(true);
            setActiveTab("import");
          }}
          onLoadDemoScript={() => handleLoadDemoTheater(true)}
          activeAssetDrag={
            timelineDrag &&
            (timelineDrag.kind === "asset-cast" ||
              timelineDrag.kind === "asset-prop" ||
              timelineDrag.kind === "asset-backdrop" ||
              timelineDrag.kind === "asset-component" ||
              timelineDrag.kind === "asset-lighting")
              ? timelineDrag
              : null
          }
          onDropAssetOnStage={(drop) => {
            handleDropAssetIntoBeat(drop, {
              beatIdx: beatIndex >= 0 ? beatIndex : 0,
              slot: drop.slot,
              xPct: drop.xPct,
              yPct: drop.yPct,
            });
            endTimelineDrag();
          }}
          onRemoveActorFromStage={(castId) => handleActorExit(castId)}
          onRemovePropFromStage={(propId) => handlePropExit(propId)}
          onRemoveOocFromStage={(oocIndex) => handleRemoveOocByIndex(oocIndex)}
          onSelectDiceOnStage={() => {
            setActiveTab("staging");
            jumpToSettingSection("dice");
          }}
          onUpdateDiceTransform={(patch) => handleUpdateDiceTransform(patch)}
          onRemoveDiceFromStage={() => {
            setBeatActionByType(
              (a) => a.type === "dice" || a.type === "group_check",
              null,
            );
            setStatusMessage("已移除本拍检定骰签");
          }}
          onSelectStorytellerOnStage={() => {
            setActiveTab("staging");
            jumpToSettingSection("storyteller");
          }}
          onUpdateStorytellerTransform={(patch) =>
            handleUpdateStorytellerTransform(patch)
          }
          onRemoveStorytellerFromStage={() => {
            setBeatActionByType((a) => a.type === "storyteller", null);
            setStatusMessage("已移除本拍说书人旁白");
          }}
          onUpdateActorTransform={(castId, patch) =>
            handleUpdateActorTransform(castId, patch)
          }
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
                ["backdrop", "背景"],
                ["lighting", "光影"],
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

                <div className="vt-asset-drag-hint">
                  按住角色拖入舞台或下方时间线即可上台
                </div>

                <div className="vt-asset-cast-list">
                  {script.cast.map((member) => {
                    const isOnStage = currentSnapshot.puppets.some(
                      (p) => p.castId === member.id,
                    );
                    const isSelected = effectiveActorId === member.id;
                    const isRenaming = renamingCastId === member.id;
                    const startRename = () => {
                      setSelectedActorId(member.id);
                      setRenamingCastId(member.id);
                      setCastRenameDraft(member.name);
                    };
                    const commitRename = () => {
                      const trimmed = castRenameDraft.trim().slice(0, 48);
                      if (trimmed && trimmed !== member.name) {
                        handleUpdateCastMember(member.id, { name: trimmed });
                        setStatusMessage(`已将角色重命名为「${trimmed}」`);
                      }
                      setRenamingCastId(null);
                    };
                    return (
                      <div
                        key={member.id}
                        className={`vt-asset-cast-item vt-cast-row-compact is-draggable ${isSelected ? "is-selected" : ""}`}
                        data-asset-drag="cast"
                        data-cast-id={member.id}
                        draggable={!isRenaming}
                        onDragStart={(event) => {
                          if (
                            isRenaming ||
                            (event.target as HTMLElement).closest(
                              "input, label, .vt-cast-inline-actions",
                            )
                          ) {
                            event.preventDefault();
                            return;
                          }
                          beginTimelineDrag(event, {
                            kind: "asset-cast",
                            castId: member.id,
                            label: member.name,
                          });
                        }}
                        onDragEnd={endTimelineDrag}
                        title={`按住将「${member.name}」拖入中间演出安全区或底部时间线即可上台`}
                      >
                        <div className="vt-asset-cast-top">
                          <span className="vt-asset-grip" aria-hidden="true">
                            ⋮⋮
                          </span>
                          {isRenaming ? (
                            <div
                              className="vt-rename-row vt-rename-row-inline"
                              draggable={false}
                              onDragStart={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onPointerDown={(e) => e.stopPropagation()}
                            >
                              <input
                                type="text"
                                className="vt-compact-input"
                                value={castRenameDraft}
                                placeholder="输入角色名称"
                                aria-label="角色名"
                                autoFocus
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setCastRenameDraft(nextVal);
                                  if (nextVal.trim()) {
                                    handleUpdateCastMember(member.id, {
                                      name: nextVal.slice(0, 48),
                                    });
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    commitRename();
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    setRenamingCastId(null);
                                  }
                                }}
                                onBlur={commitRename}
                              />
                              <button
                                type="button"
                                className="vt-drawer-mini vt-drawer-mini-accent"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={commitRename}
                              >
                                确定
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="vt-asset-cast-select"
                                onClick={() => {
                                  setSelectedActorId(member.id);
                                  setActiveTab("staging");
                                }}
                              >
                                <span
                                  className={`vt-cast-stage-dot ${isOnStage ? "is-on-stage" : ""}`}
                                  title={isOnStage ? "当前在台上" : "未上台"}
                                />
                                <span className="vt-asset-cast-name">
                                  {member.name}
                                </span>
                              </button>
                              <div
                                className="vt-cast-inline-actions"
                                onPointerDown={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  className="vt-drawer-mini vt-cast-action-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    startRename();
                                  }}
                                  title={`重命名角色「${member.name}」`}
                                >
                                  改名
                                </button>
                                <label
                                  className="vt-upload-chip vt-cast-action-btn"
                                  title={`更换「${member.name}」立绘`}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  立绘
                                  <input
                                    type="file"
                                    accept="image/png,image/webp,image/jpeg,image/svg+xml"
                                    className="vt-hidden-input"
                                    onChange={(event) => {
                                      const file = event.target.files?.[0];
                                      if (file)
                                        void handleUploadPortrait(
                                          member.id,
                                          file,
                                        );
                                      event.target.value = "";
                                    }}
                                  />
                                </label>
                                {member.id !== script.storytellerId &&
                                  script.cast.length > 1 && (
                                    <button
                                      type="button"
                                      className="vt-drawer-mini vt-drawer-mini-danger vt-cast-action-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteCastMember(member.id);
                                      }}
                                      title={`删除角色「${member.name}」`}
                                    >
                                      删
                                    </button>
                                  )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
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

                <div className="vt-asset-drag-hint">
                  按住道具或组件拖入舞台任意位置或时间线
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
                        className={`vt-asset-cast-item is-draggable ${isSelected ? "is-selected" : ""}`}
                        data-asset-drag="prop"
                        data-prop-id={prop.id}
                        draggable
                        onDragStart={(event) => {
                          if (
                            (event.target as HTMLElement).closest(
                              "input, textarea, label",
                            )
                          ) {
                            event.preventDefault();
                            return;
                          }
                          beginTimelineDrag(event, {
                            kind: "asset-prop",
                            propId: prop.id,
                            label: prop.name,
                          });
                        }}
                        onDragEnd={endTimelineDrag}
                        title={`按住将「${prop.name}」拖入中间演出安全区或底部时间线即可摆放`}
                      >
                        <div className="vt-asset-cast-top">
                          <span className="vt-asset-grip" aria-hidden="true">
                            ⋮⋮
                          </span>
                          <button
                            type="button"
                            className="vt-asset-cast-select"
                            onClick={() => {
                              setSelectedPropId(prop.id);
                              if (isPlaced) setActiveTab("staging");
                            }}
                          >
                            {thumb ? (
                              <img
                                src={thumb}
                                alt=""
                                className="vt-prop-mini-thumb"
                                draggable={false}
                              />
                            ) : (
                              <span className="vt-mini-badge">图</span>
                            )}
                            <span className="vt-asset-cast-name">
                              {prop.name}
                            </span>
                          </button>
                          {isPlaced && (
                            <span className="vt-asset-stage-tag">在台</span>
                          )}
                        </div>

                        {isSelected && (
                          <div className="vt-asset-cast-edit">
                            <input
                              type="text"
                              className="vt-compact-input"
                              value={prop.name}
                              aria-label="道具名称"
                              onChange={(e) =>
                                handleUpdatePropAsset(prop.id, {
                                  name: e.target.value,
                                })
                              }
                            />
                            <div className="vt-cast-controls">
                              {(["cutout", "polaroid", "raw"] as const).map(
                                (style) => (
                                  <button
                                    key={style}
                                    type="button"
                                    className={`vt-drawer-mini ${
                                      prop.style === style
                                        ? "is-active-mini"
                                        : ""
                                    }`}
                                    onClick={() =>
                                      handleUpdatePropAsset(prop.id, { style })
                                    }
                                  >
                                    {PROP_STYLE_LABELS[style]}
                                  </button>
                                ),
                              )}
                              <button
                                type="button"
                                className="vt-drawer-mini vt-drawer-mini-danger"
                                onClick={() => handleDeletePropAsset(prop.id)}
                              >
                                删
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="vt-chip-group">
                  <span className="vt-chip-label">台面组件（拖入舞台或时间线）</span>
                  <div className="vt-chip-grid">
                    {(
                      [
                        {
                          id: "ooc" as const,
                          label: "场外便签",
                          active: activeOocActions.length > 0,
                          badge:
                            activeOocActions.length > 0
                              ? `${activeOocActions.length}`
                              : "",
                        },
                        {
                          id: "dice" as const,
                          label: "检定骰签",
                          active: Boolean(activeDiceAction),
                          badge: activeDiceAction ? "在台" : "",
                        },
                        {
                          id: "storyteller" as const,
                          label: "说书人",
                          active: Boolean(activeStorytellerAction),
                          badge: activeStorytellerAction ? "在台" : "",
                        },
                      ] as const
                    ).map((comp) => (
                      <div
                        key={comp.id}
                        role="button"
                        tabIndex={0}
                        className={`vt-chip-btn vt-asset-comp-chip ${comp.active ? "is-active" : ""}`}
                        data-asset-drag="component"
                        data-component={comp.id}
                        draggable
                        onDragStart={(event) =>
                          beginTimelineDrag(event, {
                            kind: "asset-component",
                            component: comp.id,
                            label: comp.label,
                          })
                        }
                        onDragEnd={endTimelineDrag}
                        title={`按住将「${comp.label}」拖入舞台安全区或下方时间线`}
                      >
                        <span className="vt-asset-grip" aria-hidden="true">
                          ⋮⋮
                        </span>
                        <span>{comp.label}</span>
                        {comp.badge && (
                          <span className="vt-asset-stage-tag">
                            {comp.badge}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {assetBinTab === "backdrop" && (
              <div className="vt-drawer-panel">
                <div className="vt-section-head">
                  <span>背景库（{backdropCatalog.length}）</span>
                  <label className="vt-drawer-mini vt-drawer-mini-accent">
                    + 导入背景图
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/webp,image/jpeg,image/svg+xml"
                      className="vt-hidden-input"
                      onChange={(event) => {
                        if (event.target.files?.length) {
                          void handleImportBackdropFiles(event.target.files);
                        }
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>

                <div className="vt-asset-drag-hint">
                  导入自动生成剪纸白边；点击或拖入舞台 / 时间线切换背景
                </div>

                <button
                  type="button"
                  className={`vt-chip-btn ${
                    !activeStageBackdrop ? "is-active" : ""
                  }`}
                  onClick={handleClearBackdropOnBeat}
                >
                  无背景（纯台面）
                </button>

                {backdropCatalog.length === 0 ? (
                  <p className="vt-drawer-hint">
                    尚未导入自定义背景。支持透底剪纸图或普通场景插画，导入后自动烘焙为带手剪白边的纸板立景，位于角色后方。
                  </p>
                ) : (
                  <div className="vt-asset-cast-list">
                    {backdropCatalog.map((bg) => {
                      const isOnStage =
                        activeStageBackdrop?.backdropId === bg.id;
                      const isSelected = effectiveBackdropId === bg.id;
                      const thumbUrl = backdropThumbUrls[bg.id];
                      return (
                        <div
                          key={bg.id}
                          className={`vt-asset-cast-item is-draggable ${
                            isSelected ? "is-selected" : ""
                          }`}
                          data-asset-drag="backdrop"
                          data-backdrop-id={bg.id}
                          draggable
                          onDragStart={(event) => {
                            if (
                              (event.target as HTMLElement).closest(
                                "input, textarea, label",
                              )
                            ) {
                              event.preventDefault();
                              return;
                            }
                            beginTimelineDrag(event, {
                              kind: "asset-backdrop",
                              backdropId: bg.id,
                              label: bg.name,
                            });
                          }}
                          onDragEnd={endTimelineDrag}
                          title={`点击切换或按住将背景「${bg.name}」拖入舞台 / 时间线`}
                        >
                          <div className="vt-asset-cast-top">
                            <span className="vt-asset-grip" aria-hidden="true">
                              ⋮⋮
                            </span>
                            <button
                              type="button"
                              className="vt-asset-cast-select"
                              onClick={() => handleApplyBackdropToBeat(bg.id)}
                            >
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt=""
                                  className="vt-backdrop-mini-thumb"
                                  draggable={false}
                                />
                              ) : (
                                <span className="vt-mini-badge">景</span>
                              )}
                              <span className="vt-asset-cast-name">
                                {bg.name}
                              </span>
                            </button>
                            {isOnStage && (
                              <span className="vt-asset-stage-tag">在台</span>
                            )}
                          </div>

                          {isSelected && (
                            <div className="vt-asset-cast-edit">
                              <input
                                type="text"
                                className="vt-compact-input"
                                value={bg.name}
                                aria-label="背景名称"
                                onChange={(e) =>
                                  handleUpdateBackdropAsset(bg.id, {
                                    name: e.target.value,
                                  })
                                }
                              />
                              <div className="vt-cast-controls">
                                {(["cutout", "raw"] as const).map((style) => (
                                  <button
                                    key={style}
                                    type="button"
                                    className={`vt-drawer-mini ${
                                      bg.style === style ? "is-active-mini" : ""
                                    }`}
                                    onClick={() =>
                                      handleUpdateBackdropAsset(bg.id, {
                                        style,
                                      })
                                    }
                                  >
                                    {BACKDROP_STYLE_LABELS[style]}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  className="vt-drawer-mini vt-drawer-mini-danger"
                                  onClick={() =>
                                    handleDeleteBackdropAsset(bg.id)
                                  }
                                >
                                  删
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {assetBinTab === "lighting" && (
              <div
                className={`vt-drawer-panel ${
                  highlightedSection === "lighting" ? "is-jump-flash" : ""
                }`}
                data-inspector-section="lighting"
              >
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
                  <span className="vt-chip-label">
                    台面主光（点击切换，也可拖入光影轨）
                  </span>
                  <div className="vt-preset-grid-1">
                    {THEATER_LIGHTING_META.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        draggable
                        data-asset-drag="lighting"
                        data-lighting-preset={preset.id}
                        className={`vt-preset-card is-draggable ${
                          currentSnapshot.atmosphere.lightingPreset === preset.id
                            ? "is-active"
                            : ""
                        }`}
                        onDragStart={(event) =>
                          beginTimelineDrag(event, {
                            kind: "asset-lighting",
                            lightingPreset: preset.id,
                            label: preset.label,
                          })
                        }
                        onDragEnd={endTimelineDrag}
                        onClick={() =>
                          applyAtmospherePatch({ lightingPreset: preset.id })
                        }
                        title={`点击切换「${preset.label}」，或拖入底部时间线光影轨`}
                      >
                        <span className="vt-asset-grip" aria-hidden="true">
                          ⋮⋮
                        </span>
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
          </div>
        </aside>

        {/* ZONE 2A: Dedicated Non-Overlapping Program Monitor Header Strip (Safe Area Readout + Non-Blocking Curtain Cue) */}
        {directorActive && (
          <div
            className="vt-monitor-header"
            style={monitorHeaderStyle}
            aria-label="演出安全区状态栏"
          >
            <span className="vt-monitor-header-label">
              {monitorTight
                ? `安全区 ${Math.round(stageViewportLayout.scale * 100)}%`
                : `演出安全区 · ${stageViewportLayout.fullW}×${stageViewportLayout.fullH} · ${Math.round(stageViewportLayout.scale * 100)}%`}
            </span>
            {currentSnapshot.curtain !== "open" && (
              <span
                className="vt-monitor-curtain-cue"
                title={`本拍幕布指令：${CURTAIN_LABELS[currentSnapshot.curtain]}（导演台试映已免遮挡）`}
              >
                {monitorCompact
                  ? `▣ ${CURTAIN_LABELS[currentSnapshot.curtain]}`
                  : `▣ 幕布指令：${CURTAIN_LABELS[currentSnapshot.curtain]}（试映已免遮挡）`}
              </span>
            )}
          </div>
        )}

        {/* ZONE 2B: Center Program Monitor Transport & Timecode Strip (Responsive — zero overlap at any width!) */}
        {directorActive && (
          <div
            className={`vt-monitor-transport ${monitorCompact ? "is-compact" : ""} ${
              monitorTight ? "is-tight" : ""
            }`}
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
                  {monitorTight ? "库" : "素材库"}
                </button>
              )}
              {!monitorTight && (
                <span className="vt-timecode">
                  {monitorCompact
                    ? formatTimecode(beatTimelineMetrics.currentStartMs)
                    : `${formatTimecode(beatTimelineMetrics.currentStartMs)} / ${formatTimecode(beatTimelineMetrics.totalMs)}`}
                </span>
              )}
            </div>

            <div className="vt-monitor-btns">
              {!monitorCompact && (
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
              )}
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
                {autoPlay
                  ? monitorTight
                    ? "❚❚"
                    : "❚❚ 暂停"
                  : monitorTight
                    ? "▶"
                    : "▶ 试映"}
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
              {!monitorCompact && (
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
              )}
            </div>

            <div
              className="vt-monitor-layout-presets"
              role="group"
              aria-label="演出安全区布局预设"
            >
              <button
                type="button"
                className={`vt-drawer-mini ${
                  !leftBinOpen && layoutRatios.bottomFrac <= 0.23
                    ? "is-active-mini"
                    : ""
                }`}
                onClick={() => applyWorkspacePreset("stage")}
                title="放大演出安全区，收窄周边面板"
              >
                {monitorCompact ? "画面" : "大画面"}
              </button>
              <button
                type="button"
                className={`vt-drawer-mini ${
                  leftBinOpen &&
                  layoutRatios.bottomFrac > 0.23 &&
                  layoutRatios.bottomFrac < 0.44
                    ? "is-active-mini"
                    : ""
                }`}
                onClick={() => applyWorkspacePreset("balanced")}
                title="恢复均衡四区布局"
              >
                {monitorTight ? "均" : "均衡"}
              </button>
              <button
                type="button"
                className={`vt-drawer-mini ${
                  layoutRatios.bottomFrac >= 0.44 ? "is-active-mini" : ""
                }`}
                onClick={() => applyWorkspacePreset("timeline")}
                title="加高底部多轨时间线，方便编排叠放轨道"
              >
                {monitorCompact ? "时间线" : "大时间线"}
              </button>
            </div>
          </div>
        )}

        {/* Interactive Silkscreen NLE Resizable Splitters (Drag to freely resize Stage Safe Area vs Left/Right/Bottom Panels!) */}
        {directorActive && leftBinOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖拽调整素材库与演出安全区宽度"
            className="vt-nle-splitter vt-splitter-v"
            style={{
              left: `${originX + leftDockW}px`,
              top: `${originY}px`,
              width: `${dockGap}px`,
              height: `${topRowH}px`,
            }}
            onPointerDown={(e) => startSplitterDrag("left", e)}
            title="左右拖拽调整素材库与演出安全区宽度"
          />
        )}
        {directorActive && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖拽调整演出安全区与属性检视器宽度"
            className="vt-nle-splitter vt-splitter-v"
            style={{
              left: `${originX + fullW - rightDockW - dockGap}px`,
              top: `${originY}px`,
              width: `${dockGap}px`,
              height: `${topRowH}px`,
            }}
            onPointerDown={(e) => startSplitterDrag("right", e)}
            title="左右拖拽调整演出安全区与属性检视器宽度"
          />
        )}
        {directorActive && (
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="拖拽调整演出安全区与多轨时间线高度"
            className="vt-nle-splitter vt-splitter-h"
            style={{
              left: `${originX}px`,
              top: `${originY + topRowH}px`,
              width: `${fullW}px`,
              height: `${dockGap}px`,
            }}
            onPointerDown={(e) => startSplitterDrag("bottom", e)}
            title="上下拖拽调整演出安全区与底部时间线高度"
          />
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
                className={`vt-drawer-mini ${
                  pendingTemplateAction === "blank"
                    ? "vt-drawer-mini-danger"
                    : "vt-drawer-mini-accent"
                }`}
                onClick={() => handleStartBlankTheater()}
                title="新建空白剧场模版，从零自主编排"
              >
                {pendingTemplateAction === "blank" ? "确认清空?" : "新建空白"}
              </button>
              <button
                type="button"
                className={`vt-drawer-mini ${
                  pendingTemplateAction === "demo" ? "vt-drawer-mini-danger" : ""
                }`}
                onClick={() => handleLoadDemoTheater()}
                title="载入官方示例剧场作为参考"
              >
                {pendingTemplateAction === "demo" ? "确认覆盖?" : "加载示例"}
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
                    <div
                      className={`vt-subcard ${
                        highlightedSection === "dialogue" ? "is-jump-flash" : ""
                      }`}
                      data-inspector-section="dialogue"
                    >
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
                    </div>

                    <div
                      className={`vt-subcard ${
                        highlightedSection === "curtain_sfx"
                          ? "is-jump-flash"
                          : ""
                      }`}
                      data-inspector-section="curtain_sfx"
                    >
                      <div className="vt-chip-group">
                        <span className="vt-chip-label">
                          3D 丝绒幕布调度（正式放映生效，导演台试映免遮挡）
                        </span>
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

                    {/* On-stage actor blocking inspector (enter/exit lives solely in Left Asset Bin -> 卡司) */}
                    {effectiveActorId && (
                      <div
                        className={`vt-subcard ${
                          highlightedSection === "actor" ? "is-jump-flash" : ""
                        }`}
                        data-inspector-section="actor"
                      >
                        <div className="vt-section-head">
                          <span>
                            在台角色 ·{" "}
                            {script.cast.find((m) => m.id === effectiveActorId)
                              ?.name ?? effectiveActorId}
                          </span>
                          <button
                            type="button"
                            className="vt-drawer-mini"
                            onClick={() => {
                              const target = script.cast.find(
                                (m) => m.id === effectiveActorId,
                              );
                              if (!target) return;
                              setLeftBinOpen(true);
                              setAssetBinTab("cast");
                              setRenamingCastId(target.id);
                              setCastRenameDraft(target.name);
                            }}
                          >
                            改名
                          </button>
                        </div>
                        {selectedActorPuppet ? (
                          <>
                            <div className="vt-slot-strip">
                              {PUPPET_SLOTS.map((slot) => (
                                <button
                                  key={slot}
                                  type="button"
                                  className={`vt-slot-btn ${
                                    selectedActorPuppet.xPct == null &&
                                    selectedActorPuppet.slot === slot
                                      ? "is-active"
                                      : ""
                                  }`}
                                  onClick={() =>
                                    handleStageActorAtSlot(
                                      effectiveActorId,
                                      slot,
                                    )
                                  }
                                  title={`快速对齐至「${SLOT_LABELS[slot]}」站位`}
                                >
                                  {SLOT_LABELS[slot]}
                                </button>
                              ))}
                            </div>

                            <div className="vt-grid-2">
                              <label className="vt-field-stack">
                                <span>
                                  横向 X{" "}
                                  {Math.round(
                                    selectedActorPuppet.xPct ??
                                      (selectedActorPuppet.slot === "far-left"
                                        ? 18
                                        : selectedActorPuppet.slot === "left"
                                          ? 31
                                          : selectedActorPuppet.slot === "right"
                                            ? 69
                                            : selectedActorPuppet.slot === "far-right"
                                              ? 82
                                              : 50),
                                  )}
                                  %
                                </span>
                                <input
                                  type="range"
                                  min={4}
                                  max={96}
                                  step={1}
                                  value={Math.round(
                                    selectedActorPuppet.xPct ??
                                      (selectedActorPuppet.slot === "far-left"
                                        ? 18
                                        : selectedActorPuppet.slot === "left"
                                          ? 31
                                          : selectedActorPuppet.slot === "right"
                                            ? 69
                                            : selectedActorPuppet.slot === "far-right"
                                              ? 82
                                              : 50),
                                  )}
                                  onChange={(e) =>
                                    handleUpdateActorTransform(
                                      effectiveActorId,
                                      { xPct: Number(e.target.value) },
                                    )
                                  }
                                />
                              </label>
                              <label className="vt-field-stack">
                                <span>
                                  纵向 Y{" "}
                                  {selectedActorPuppet.yPct != null
                                    ? `${Math.round(selectedActorPuppet.yPct)}%`
                                    : "默认"}
                                </span>
                                <input
                                  type="range"
                                  min={10}
                                  max={92}
                                  step={1}
                                  value={Math.round(
                                    selectedActorPuppet.yPct ?? 56,
                                  )}
                                  onChange={(e) =>
                                    handleUpdateActorTransform(
                                      effectiveActorId,
                                      { yPct: Number(e.target.value) },
                                    )
                                  }
                                />
                              </label>
                            </div>

                            <div className="vt-grid-2">
                              <label className="vt-field-stack">
                                <span>
                                  缩放{" "}
                                  {Math.round(
                                    (selectedActorPuppet.scale ?? 1) * 100,
                                  )}
                                  %
                                </span>
                                <input
                                  type="range"
                                  min={45}
                                  max={220}
                                  step={5}
                                  value={Math.round(
                                    (selectedActorPuppet.scale ?? 1) * 100,
                                  )}
                                  onChange={(e) =>
                                    handleUpdateActorTransform(
                                      effectiveActorId,
                                      { scale: Number(e.target.value) / 100 },
                                    )
                                  }
                                />
                              </label>
                              <div className="vt-field-stack">
                                <span>站位重置</span>
                                <button
                                  type="button"
                                  className="vt-drawer-mini"
                                  onClick={() =>
                                    handleUpdateActorTransform(
                                      effectiveActorId,
                                      { xPct: null, yPct: null, scale: 1 },
                                    )
                                  }
                                >
                                  归位默认
                                </button>
                              </div>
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

                        <div
                          className={`vt-chip-group ${
                            highlightedSection === "sticker"
                              ? "is-jump-flash"
                              : ""
                          }`}
                          data-inspector-section="sticker"
                        >
                          <div className="vt-section-head">
                            <span className="vt-chip-label">
                              漫画白边贴纸（可叠加多枚）
                            </span>
                            {selectedActorStickers.length > 0 && (
                              <button
                                type="button"
                                className="vt-drawer-mini vt-drawer-mini-danger"
                                onClick={() => {
                                  updateCurrentBeat((beat) => ({
                                    ...beat,
                                    actions: beat.actions.filter(
                                      (a) =>
                                        !(
                                          a.type === "sticker" &&
                                          a.castId === effectiveActorId
                                        ),
                                    ),
                                  }));
                                  setSelectedStickerIndex(0);
                                }}
                              >
                                清空 ({selectedActorStickers.length})
                              </button>
                            )}
                          </div>
                          {selectedActorStickers.length > 0 && (
                            <div className="vt-chip-grid">
                              {selectedActorStickers.map(
                                ({ action: st, stickerIndex }) => (
                                  <div
                                    key={`placed-st-${stickerIndex}`}
                                    className={`vt-placed-sticker-pill ${
                                      effectiveStickerIndex === stickerIndex
                                        ? "is-active"
                                        : ""
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      className="vt-placed-sticker-select"
                                      onClick={() =>
                                        setSelectedStickerIndex(stickerIndex)
                                      }
                                    >
                                      ✦ {STICKER_LABELS[st.sticker]}
                                      {st.label ? `「${st.label}」` : ""}
                                    </button>
                                    <button
                                      type="button"
                                      className="vt-placed-sticker-del"
                                      aria-label={`移除贴纸 ${STICKER_LABELS[st.sticker]}`}
                                      onClick={() =>
                                        handleRemoveStickerAtIndex(
                                          effectiveActorId,
                                          stickerIndex,
                                        )
                                      }
                                    >
                                      ×
                                    </button>
                                  </div>
                                ),
                              )}
                            </div>
                          )}
                          <div className="vt-chip-grid">
                            {STICKER_KINDS.map((sticker) => (
                              <button
                                key={sticker}
                                type="button"
                                className="vt-chip-btn"
                                onClick={() =>
                                  handleAddStickerToActor(
                                    effectiveActorId,
                                    sticker,
                                  )
                                }
                                title={`点击为本拍叠加一枚「${STICKER_LABELS[sticker]}」贴纸`}
                              >
                                + {STICKER_LABELS[sticker]}
                              </button>
                            ))}
                          </div>
                          {selectedActorSticker && (
                            <>
                              <input
                                type="text"
                                className="vt-compact-input"
                                placeholder="可选自定义印章文字（如：力量大失败）"
                                value={selectedActorSticker.label ?? ""}
                                onChange={(e) =>
                                  handleUpdateStickerTransform(
                                    effectiveActorId,
                                    effectiveStickerIndex,
                                    { label: e.target.value || null },
                                  )
                                }
                              />
                              <div className="vt-section-head">
                                <span className="vt-drawer-hint">
                                  正在调第 {effectiveStickerIndex + 1} 枚贴纸，可直接在画面拖动/拖角缩放
                                </span>
                                <button
                                  type="button"
                                  className="vt-drawer-mini"
                                  onClick={() =>
                                    handleUpdateStickerTransform(
                                      effectiveActorId,
                                      effectiveStickerIndex,
                                      {
                                        offsetX: null,
                                        offsetY: null,
                                        scale: null,
                                        rotation: null,
                                      },
                                    )
                                  }
                                >
                                  归位
                                </button>
                              </div>
                              <div className="vt-grid-2">
                                <div className="vt-slider-row">
                                  <span>
                                    贴纸 X{" "}
                                    <strong>
                                      {selectedActorSticker.offsetX ?? 0}px
                                    </strong>
                                  </span>
                                  <input
                                    type="range"
                                    min={-220}
                                    max={220}
                                    value={selectedActorSticker.offsetX ?? 0}
                                    onChange={(e) =>
                                      handleUpdateStickerTransform(
                                        effectiveActorId,
                                        effectiveStickerIndex,
                                        { offsetX: Number(e.target.value) },
                                      )
                                    }
                                  />
                                </div>
                                <div className="vt-slider-row">
                                  <span>
                                    贴纸 Y{" "}
                                    <strong>
                                      {selectedActorSticker.offsetY ?? 0}px
                                    </strong>
                                  </span>
                                  <input
                                    type="range"
                                    min={-180}
                                    max={220}
                                    value={selectedActorSticker.offsetY ?? 0}
                                    onChange={(e) =>
                                      handleUpdateStickerTransform(
                                        effectiveActorId,
                                        effectiveStickerIndex,
                                        { offsetY: Number(e.target.value) },
                                      )
                                    }
                                  />
                                </div>
                              </div>
                              <div className="vt-grid-2">
                                <div className="vt-slider-row">
                                  <span>
                                    缩放{" "}
                                    <strong>
                                      {Math.round(
                                        (selectedActorSticker.scale ?? 1) * 100,
                                      )}
                                      %
                                    </strong>
                                  </span>
                                  <input
                                    type="range"
                                    min={45}
                                    max={220}
                                    value={Math.round(
                                      (selectedActorSticker.scale ?? 1) * 100,
                                    )}
                                    onChange={(e) =>
                                      handleUpdateStickerTransform(
                                        effectiveActorId,
                                        effectiveStickerIndex,
                                        { scale: Number(e.target.value) / 100 },
                                      )
                                    }
                                  />
                                </div>
                                <div className="vt-slider-row">
                                  <span>
                                    旋转{" "}
                                    <strong>
                                      {selectedActorSticker.rotation ?? 0}°
                                    </strong>
                                  </span>
                                  <input
                                    type="range"
                                    min={-45}
                                    max={45}
                                    value={selectedActorSticker.rotation ?? 0}
                                    onChange={(e) =>
                                      handleUpdateStickerTransform(
                                        effectiveActorId,
                                        effectiveStickerIndex,
                                        { rotation: Number(e.target.value) },
                                      )
                                    }
                                  />
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                          </>
                        ) : (
                          <p className="vt-drawer-hint">
                            该角色当前未在本拍上台，请从左侧「卡司」直接拖入舞台或下方时间线。
                          </p>
                        )}
                      </div>
                    )}

                    {/* Active Dice Card Inspector (adding/removing lives in Left Asset Bin -> 道具 · 台面组件) */}
                    {activeDiceAction && (
                      <div
                        className={`vt-subcard ${
                          highlightedSection === "dice" ? "is-jump-flash" : ""
                        }`}
                        data-inspector-section="dice"
                      >
                        <div className="vt-section-head">
                          <span>木棍投骰检定签</span>
                        </div>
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
                      </div>
                    )}

                    {/* On-Stage Prop Transform Inspector (asset rename/style/delete & on/off stage live solely in Left Asset Bin -> 道具) */}
                    {selectedPropAsset && selectedPropOnStage && (
                      <div
                        className={`vt-subcard ${
                          highlightedSection === "prop" ? "is-jump-flash" : ""
                        }`}
                        data-inspector-section="prop"
                      >
                        <div className="vt-section-head">
                          <span>在台道具 · {selectedPropAsset.name}</span>
                        </div>

                        <div className="vt-slot-strip">
                          {PUPPET_SLOTS.map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              className={`vt-slot-btn ${
                                selectedPropOnStage.xPct == null &&
                                selectedPropOnStage.slot === slot
                                  ? "is-active"
                                  : ""
                              }`}
                              onClick={() =>
                                handleUpdatePropPlacement(
                                  selectedPropAsset.id,
                                  { slot, xPct: null, yPct: null },
                                )
                              }
                            >
                              {SLOT_LABELS[slot]}
                            </button>
                          ))}
                        </div>

                        <div className="vt-section-head">
                          <span className="vt-drawer-hint">
                            可在画面直接拖放与拖角缩放
                          </span>
                          {(selectedPropOnStage.xPct != null ||
                            selectedPropOnStage.yPct != null) && (
                            <button
                              type="button"
                              className="vt-drawer-mini"
                              onClick={() =>
                                handleUpdatePropPlacement(
                                  selectedPropAsset.id,
                                  { xPct: null, yPct: null },
                                )
                              }
                            >
                              归位槽位
                            </button>
                          )}
                        </div>

                        <div className="vt-grid-2">
                          <div className="vt-slider-row">
                            <span>
                              横向 X{" "}
                              <strong>
                                {Math.round(selectedPropOnStage.xPct ?? 50)}%
                              </strong>
                            </span>
                            <input
                              type="range"
                              min={4}
                              max={96}
                              value={Math.round(selectedPropOnStage.xPct ?? 50)}
                              onChange={(e) =>
                                handleUpdatePropPlacement(
                                  selectedPropAsset.id,
                                  { xPct: Number(e.target.value) },
                                )
                              }
                            />
                          </div>
                          <div className="vt-slider-row">
                            <span>
                              纵向 Y{" "}
                              <strong>
                                {Math.round(selectedPropOnStage.yPct ?? 58)}%
                              </strong>
                            </span>
                            <input
                              type="range"
                              min={6}
                              max={88}
                              value={Math.round(selectedPropOnStage.yPct ?? 58)}
                              onChange={(e) =>
                                handleUpdatePropPlacement(
                                  selectedPropAsset.id,
                                  { yPct: Number(e.target.value) },
                                )
                              }
                            />
                          </div>
                        </div>

                        <div className="vt-chip-grid">
                          {(["front", "mid", "top"] as const).map((layer) => (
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
                          ))}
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
                              min={40}
                              max={240}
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
                              <strong>{selectedPropOnStage.rotation}°</strong>
                            </span>
                            <input
                              type="range"
                              min={-45}
                              max={45}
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
                      </div>
                    )}

                    {/* Active Custom Paper-Cutout Backdrop Inspector */}
                    {activeStageBackdrop && activeStageBackdropAsset && (
                      <div
                        className={`vt-subcard ${
                          highlightedSection === "backdrop"
                            ? "is-jump-flash"
                            : ""
                        }`}
                        data-inspector-section="backdrop"
                      >
                        <div className="vt-section-head">
                          <span>舞台背景 · {activeStageBackdropAsset.name}</span>
                          <div className="vt-inline-actions">
                            <button
                              type="button"
                              className="vt-drawer-mini"
                              onClick={() =>
                                handleUpdateBackdropPlacement({
                                  xPct: 50,
                                  yPct: 38,
                                  scale: 1,
                                  rotation: 0,
                                })
                              }
                            >
                              归中
                            </button>
                            <button
                              type="button"
                              className="vt-drawer-mini vt-drawer-mini-danger"
                              onClick={handleClearBackdropOnBeat}
                            >
                              撤下
                            </button>
                          </div>
                        </div>

                        <div className="vt-section-head">
                          <span className="vt-drawer-hint">
                            可在画面直接拖拽移动位置与拖角缩放
                          </span>
                        </div>

                        <div className="vt-grid-2">
                          <div className="vt-slider-row">
                            <span>
                              横向 X{" "}
                              <strong>
                                {Math.round(activeStageBackdrop.xPct)}%
                              </strong>
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={Math.round(activeStageBackdrop.xPct)}
                              onChange={(e) =>
                                handleUpdateBackdropPlacement({
                                  xPct: Number(e.target.value),
                                })
                              }
                            />
                          </div>
                          <div className="vt-slider-row">
                            <span>
                              纵向 Y{" "}
                              <strong>
                                {Math.round(activeStageBackdrop.yPct)}%
                              </strong>
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={Math.round(activeStageBackdrop.yPct)}
                              onChange={(e) =>
                                handleUpdateBackdropPlacement({
                                  yPct: Number(e.target.value),
                                })
                              }
                            />
                          </div>
                        </div>

                        <div className="vt-chip-grid">
                          {(["cutout", "raw"] as const).map((style) => (
                            <button
                              key={style}
                              type="button"
                              className={`vt-chip-btn ${
                                activeStageBackdropAsset.style === style
                                  ? "is-active"
                                  : ""
                              }`}
                              onClick={() =>
                                handleUpdateBackdropAsset(
                                  activeStageBackdropAsset.id,
                                  { style },
                                )
                              }
                            >
                              {BACKDROP_STYLE_LABELS[style]}
                            </button>
                          ))}
                        </div>

                        <div className="vt-grid-2">
                          <div className="vt-slider-row">
                            <span>
                              缩放{" "}
                              <strong>
                                {Math.round(activeStageBackdrop.scale * 100)}%
                              </strong>
                            </span>
                            <input
                              type="range"
                              min={30}
                              max={220}
                              value={Math.round(
                                activeStageBackdrop.scale * 100,
                              )}
                              onChange={(e) =>
                                handleUpdateBackdropPlacement({
                                  scale: Number(e.target.value) / 100,
                                })
                              }
                            />
                          </div>
                          <div className="vt-slider-row">
                            <span>
                              旋转{" "}
                              <strong>{activeStageBackdrop.rotation}°</strong>
                            </span>
                            <input
                              type="range"
                              min={-30}
                              max={30}
                              value={activeStageBackdrop.rotation}
                              onChange={(e) =>
                                handleUpdateBackdropPlacement({
                                  rotation: Number(e.target.value),
                                })
                              }
                            />
                          </div>
                        </div>

                        <div className="vt-slider-row">
                          <span>
                            不透明度{" "}
                            <strong>
                              {Math.round(activeStageBackdrop.opacity * 100)}%
                            </strong>
                          </span>
                          <input
                            type="range"
                            min={20}
                            max={100}
                            value={Math.round(
                              activeStageBackdrop.opacity * 100,
                            )}
                            onChange={(e) =>
                              handleUpdateBackdropPlacement({
                                opacity: Number(e.target.value) / 100,
                              })
                            }
                          />
                        </div>
                      </div>
                    )}

                    {/* Active Tabletop OOC Sticky Note Inspector (adding lives in Left Asset Bin -> 道具 · 台面组件) */}
                    {activeOocAction && (
                      <div
                        className={`vt-subcard ${
                          highlightedSection === "ooc" ? "is-jump-flash" : ""
                        }`}
                        data-inspector-section="ooc"
                      >
                        <div className="vt-section-head">
                          <span>
                            台面场外便签（{activeOocActions.length}）
                          </span>
                          <button
                            type="button"
                            className="vt-drawer-mini vt-drawer-mini-danger"
                            onClick={() =>
                              handleRemoveOocAction(effectiveOocIndex)
                            }
                          >
                            撕掉此张
                          </button>
                        </div>

                      {activeOocActions.length > 1 && (
                        <div className="vt-chip-grid">
                          {activeOocActions.map((note, idx) => (
                            <button
                              key={`ooc-sel-${idx}`}
                              type="button"
                              className={`vt-chip-btn ${
                                idx === effectiveOocIndex ? "is-active" : ""
                              }`}
                              onClick={() => setSelectedOocIndex(idx)}
                            >
                              便签 #{idx + 1} · {note.author.slice(0, 6)}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="vt-grid-ooc">
                            <input
                              type="text"
                              className="vt-compact-input"
                              placeholder="吐槽人"
                              value={activeOocAction.author}
                              onChange={(e) =>
                                handleUpdateOocAction(effectiveOocIndex, {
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
                                handleUpdateOocAction(effectiveOocIndex, {
                                  text: e.target.value,
                                })
                              }
                            />
                          </div>

                          {/* OpenVeilBoard authentic tabletop paper tones */}
                          <div className="vt-chip-group">
                            <span className="vt-chip-label">台面便签纸色</span>
                            <div className="vt-swatch-row">
                              {paperOptions.map(([toneId, toneLabel]) => {
                                const hex = paperColor(toneId);
                                const isCurrentTone =
                                  (activeOocAction.paperColor ?? "yellow") ===
                                  toneId;
                                return (
                                  <button
                                    key={toneId}
                                    type="button"
                                    className={`vt-color-dot vt-paper-dot ${
                                      isCurrentTone ? "is-active" : ""
                                    }`}
                                    style={{ backgroundColor: hex }}
                                    title={toneLabel}
                                    aria-label={`便签纸色：${toneLabel}`}
                                    onClick={() =>
                                      handleUpdateOocAction(effectiveOocIndex, {
                                        paperColor: toneId,
                                      })
                                    }
                                  />
                                );
                              })}
                            </div>
                          </div>

                          {/* User sticker avatar on OOC note: cast portrait OR custom image upload */}
                          <div className="vt-chip-group">
                            <div className="vt-section-head">
                              <span className="vt-chip-label">
                                场外贴纸形象
                              </span>
                              <label className="vt-drawer-mini vt-drawer-mini-accent">
                                + 上传贴纸
                                <input
                                  type="file"
                                  accept="image/png,image/webp,image/jpeg,image/svg+xml"
                                  className="vt-hidden-input"
                                  onChange={(event) => {
                                    const f = event.target.files?.[0];
                                    if (f) {
                                      void handleUploadOocSticker(
                                        effectiveOocIndex,
                                        f,
                                      );
                                    }
                                    event.target.value = "";
                                  }}
                                />
                              </label>
                            </div>
                            <div className="vt-chip-grid">
                              <button
                                type="button"
                                className={`vt-chip-btn ${
                                  !activeOocAction.avatarCastId &&
                                  !activeOocAction.avatarAsset
                                    ? "is-active"
                                    : ""
                                }`}
                                onClick={() =>
                                  handleUpdateOocAction(effectiveOocIndex, {
                                    avatarCastId: null,
                                    avatarAsset: null,
                                  })
                                }
                              >
                                无形象
                              </button>
                              {script.cast.map((member) => (
                                <button
                                  key={`ooc-av-${member.id}`}
                                  type="button"
                                  className={`vt-chip-btn ${
                                    activeOocAction.avatarCastId === member.id &&
                                    !activeOocAction.avatarAsset
                                      ? "is-active"
                                      : ""
                                  }`}
                                  onClick={() =>
                                    handleUpdateOocAction(effectiveOocIndex, {
                                      avatarCastId: member.id,
                                      avatarAsset: null,
                                    })
                                  }
                                >
                                  {member.name}
                                </button>
                              ))}
                              {activeOocAction.avatarAsset && (
                                <span className="vt-mini-badge">
                                  已贴自定义图
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="vt-section-head">
                            <span className="vt-drawer-hint">
                              可在画面直接拖放便签与拖角缩放
                            </span>
                            <button
                              type="button"
                              className="vt-drawer-mini"
                              onClick={() =>
                                handleUpdateOocAction(effectiveOocIndex, {
                                  xPct: null,
                                  yPct: null,
                                  scale: 1,
                                  rotation: -2.2,
                                })
                              }
                            >
                              归位
                            </button>
                          </div>

                          <div className="vt-grid-2">
                            <div className="vt-slider-row">
                              <span>
                                便签缩放{" "}
                                <strong>
                                  {Math.round(
                                    (activeOocAction.scale ?? 1) * 100,
                                  )}
                                  %
                                </strong>
                              </span>
                              <input
                                type="range"
                                min={55}
                                max={220}
                                value={Math.round(
                                  (activeOocAction.scale ?? 1) * 100,
                                )}
                                onChange={(e) =>
                                  handleUpdateOocAction(effectiveOocIndex, {
                                    scale: Number(e.target.value) / 100,
                                  })
                                }
                              />
                            </div>
                            <div className="vt-slider-row">
                              <span>
                                倾角{" "}
                                <strong>
                                  {Math.round(
                                    activeOocAction.rotation ?? -2,
                                  )}
                                  °
                                </strong>
                              </span>
                              <input
                                type="range"
                                min={-24}
                                max={24}
                                value={Math.round(
                                  activeOocAction.rotation ?? -2,
                                )}
                                onChange={(e) =>
                                  handleUpdateOocAction(effectiveOocIndex, {
                                    rotation: Number(e.target.value),
                                  })
                                }
                              />
                            </div>
                          </div>
                      </div>
                    )}

                    {/* Active Storyteller Aside Inspector (adding/removing lives in Left Asset Bin -> 道具 · 台面组件) */}
                    {activeStorytellerAction && (
                      <div
                        className={`vt-subcard ${
                          highlightedSection === "storyteller"
                            ? "is-jump-flash"
                            : ""
                        }`}
                        data-inspector-section="storyteller"
                      >
                        <div className="vt-section-head">
                          <span>幕边说书人插话</span>
                        </div>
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
                      </div>
                    )}

                    <p className="vt-drawer-hint">
                      提示：角色上下场、道具投放与新增骰签/便签/说书人统一在左侧「素材与预设」中操作；右侧专注精调当前拍已有项的属性。
                    </p>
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
              <div
                className="vt-nle-zoom-group"
                role="group"
                aria-label="时间尺缩放（放大可查看更多细节）"
                title="拖动或按住 Ctrl/⌘ + 滚轮缩放时间尺，放大至 135% 以上可展开详细参数"
              >
                <button
                  type="button"
                  className="vt-drawer-mini"
                  aria-label="缩小时间尺"
                  onClick={() =>
                    setTimelineZoom((z) =>
                      Number(Math.max(0.6, z - 0.2).toFixed(2)),
                    )
                  }
                >
                  −
                </button>
                <input
                  type="range"
                  className="vt-nle-zoom-slider"
                  aria-label="时间尺缩放比例"
                  min={60}
                  max={240}
                  step={10}
                  value={Math.round(timelineZoom * 100)}
                  onChange={(e) =>
                    setTimelineZoom(Number(e.target.value) / 100)
                  }
                />
                <button
                  type="button"
                  className="vt-drawer-mini"
                  aria-label="放大时间尺"
                  onClick={() =>
                    setTimelineZoom((z) =>
                      Number(Math.min(2.4, z + 0.2).toFixed(2)),
                    )
                  }
                >
                  +
                </button>
                <span className="vt-nle-zoom-readout">
                  {Math.round(timelineZoom * 100)}%
                  {timelineDetail === "rich" ? " · 详" : ""}
                </span>
              </div>
              <span className="vt-timeline-meta">
                共 {currentSkit.beats.length} 拍 ·{" "}
                {formatTimecode(beatTimelineMetrics.totalMs)}
              </span>
              <button
                type="button"
                className={`vt-drawer-mini ${
                  showActionKeyframes || timelineDetail === "rich"
                    ? "is-active-mini"
                    : ""
                }`}
                onClick={() => setShowActionKeyframes((v) => !v)}
                title="展开或收起轨道下方的逐拍动作/贴纸子块"
              >
                动作帧
              </button>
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

          {/* Synchronized 6-Track NLE Timeline with Sticky Headers, Vertical Stacking & Progressive Zoom Detail */}
          <div
            className={`vt-nle-timeline vt-nle-detail-${timelineDetail}`}
            role="grid"
            aria-label="多轨道节拍时间线"
            onWheel={(event) => {
              if (!event.ctrlKey && !event.metaKey) return;
              event.preventDefault();
              const step = event.deltaY > 0 ? -0.15 : 0.15;
              setTimelineZoom((z) =>
                Number(Math.max(0.6, Math.min(2.4, z + step)).toFixed(2)),
              );
            }}
          >
            <div className="vt-nle-lanes-inner">
              {/* Row 0: Sticky Graduated Timecode Ruler (Drag beat to reorder, drag right edge to trim duration!) */}
              <div className="vt-nle-row vt-nle-row-ruler">
                <div className="vt-nle-track-hdr vt-nle-hdr-ruler">时间尺</div>
                {beatTimelineMetrics.entries.map((entry) => {
                  const isCurrent = entry.idx === beatIndex;
                  const isBeatDrop =
                    timelineDropCell?.track === "beat" &&
                    timelineDropCell.beatIdx === entry.idx;
                  const subSecMarks =
                    timelineDetail === "rich"
                      ? Array.from(
                          {
                            length: Math.max(
                              0,
                              Math.floor(entry.durMs / 1000) - 1,
                            ),
                          },
                          (_, sIdx) => ({
                            sec: sIdx + 1,
                            pct: (((sIdx + 1) * 1000) / entry.durMs) * 100,
                          }),
                        )
                      : [];
                  return (
                    <div
                      key={`ruler-${entry.beat.id}`}
                      className={`vt-nle-ruler-cell ${isCurrent ? "is-playhead" : ""} ${
                        isBeatDrop ? "is-drop-target" : ""
                      } ${isBeatDrop && timelineDropCell?.copy ? "is-drop-copy" : ""}`}
                      style={{ width: `${entry.widthPx}px` }}
                      draggable
                      onDragStart={(e) =>
                        beginTimelineDrag(e, {
                          kind: "beat",
                          fromBeatIdx: entry.idx,
                          label: `第 ${entry.idx + 1} 拍`,
                        })
                      }
                      onDragEnd={endTimelineDrag}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "beat") {
                          e.preventDefault();
                          const copy = e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setTimelineDropCell({
                            track: "beat",
                            beatIdx: entry.idx,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "beat") {
                          e.preventDefault();
                          handleReorderOrDuplicateBeatTo(
                            p.fromBeatIdx,
                            entry.idx,
                            e.altKey,
                          );
                        }
                        endTimelineDrag();
                      }}
                      onClick={() => {
                        setAutoPlay(false);
                        setBeatIndex(entry.idx);
                      }}
                      title={`点击跳转至第 ${entry.idx + 1} 拍；拖放可调序（按住 Alt/Option 拖放可复制整拍）；拖右边缘可调时长`}
                    >
                      <span className="vt-nle-tc">
                        #{String(entry.idx + 1).padStart(2, "0")}{" "}
                        {formatTimecode(entry.startMs)}
                      </span>
                      {timelineDetail !== "compact" && (
                        <span className="vt-nle-dur">
                          {(entry.durMs / 1000).toFixed(1)}s
                        </span>
                      )}
                      {subSecMarks.map((mark) => (
                        <span
                          key={mark.sec}
                          className="vt-nle-subtick"
                          style={{ left: `${mark.pct}%` }}
                          aria-hidden="true"
                        >
                          +{mark.sec}s
                        </span>
                      ))}
                      {isCurrent && (
                        <span className="vt-nle-playhead-cap" aria-hidden="true">
                          ▼
                        </span>
                      )}
                      <span
                        className="vt-nle-dur-handle"
                        aria-label={`拖拽调整第 ${entry.idx + 1} 拍时长`}
                        onPointerDown={(e) =>
                          startBeatDurationTrim(entry.idx, entry.durMs, e)
                        }
                        onClick={(e) => e.stopPropagation()}
                        title="左右拖拽调整本拍自动放映时长"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Row 1: Dialogue & Speaker Track (Draggable to reorder beats, click jumps to [本拍 · 台词与节奏]) */}
              <div className="vt-nle-row">
                <div className="vt-nle-track-hdr">台词</div>
                {beatTimelineMetrics.entries.map((entry) => {
                  const speaker = script.cast.find(
                    (c) => c.id === entry.beat.speakerId,
                  );
                  const isCurrent = entry.idx === beatIndex;
                  const isBeatDrop =
                    timelineDropCell?.track === "beat" &&
                    timelineDropCell.beatIdx === entry.idx;
                  return (
                    <div
                      key={`script-${entry.beat.id}`}
                      className={`vt-nle-cell ${isCurrent ? "is-playhead" : ""} ${
                        isBeatDrop ? "is-drop-target" : ""
                      } ${isBeatDrop && timelineDropCell?.copy ? "is-drop-copy" : ""}`}
                      style={{ width: `${entry.widthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "beat") {
                          e.preventDefault();
                          const copy = e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setTimelineDropCell({
                            track: "beat",
                            beatIdx: entry.idx,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "beat") {
                          e.preventDefault();
                          handleReorderOrDuplicateBeatTo(
                            p.fromBeatIdx,
                            entry.idx,
                            e.altKey,
                          );
                        }
                        endTimelineDrag();
                      }}
                    >
                      <button
                        type="button"
                        className="vt-nle-subclip vt-subclip-dialogue"
                        draggable
                        onDragStart={(e) =>
                          beginTimelineDrag(e, {
                            kind: "beat",
                            fromBeatIdx: entry.idx,
                            label: `第 ${entry.idx + 1} 拍`,
                          })
                        }
                        onDragEnd={endTimelineDrag}
                        onClick={() => {
                          setAutoPlay(false);
                          setBeatIndex(entry.idx);
                          if (speaker) setSelectedActorId(speaker.id);
                          setActiveTab("beats");
                          jumpToSettingSection("dialogue");
                        }}
                        title="点击跳转到「台词与节奏」设置；按住拖拽可整拍调换顺序"
                      >
                        <span className="vt-subclip-head">
                          {speaker && (
                            <span
                              className="vt-clip-swatch-dot"
                              style={{ backgroundColor: speaker.accentColor }}
                            />
                          )}
                          <span className="vt-nle-clip-tag">
                            {speaker?.name ?? "旁白"}
                          </span>
                          {entry.beat.layer === "ooc" && (
                            <span className="vt-clip-micro">OOC</span>
                          )}
                          {timelineDetail === "rich" &&
                            entry.beat.sourceRef?.timestamp && (
                              <span className="vt-subclip-meta">
                                {entry.beat.sourceRef.timestamp}
                              </span>
                            )}
                        </span>
                        <span
                          className={`vt-nle-clip-body ${
                            timelineDetail === "rich" ? "is-multiline" : ""
                          }`}
                        >
                          {entry.beat.text || "（舞台动作）"}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Row 2: Actors / Blocking / Stickers Track — Multi-Beat On-Stage Spans + Per-Beat Draggable Actions */}
              <div className="vt-nle-row">
                <div className="vt-nle-track-hdr">角色</div>
                <div className="vt-nle-track-body">
                  {timelineSpans.actorSpanLanes.length > 0 && (
                    <div
                      className="vt-nle-span-lanes"
                      data-span-drop-track="actor"
                      style={{ width: `${beatTimelineMetrics.totalWidthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (
                          (p?.kind === "action" && p.track === "actor") ||
                          p?.kind === "asset-cast"
                        ) {
                          e.preventDefault();
                          const copy = p.kind === "asset-cast" ? true : e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          const targetBeat = resolveBeatIdxAtSpanLanesX(
                            e.clientX,
                            e.currentTarget,
                          );
                          setTimelineDropCell({
                            track: "actor",
                            beatIdx: targetBeat,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        const targetBeat = resolveBeatIdxAtSpanLanesX(
                          e.clientX,
                          e.currentTarget,
                        );
                        if (p?.kind === "action" && p.track === "actor") {
                          e.preventDefault();
                          handleMoveOrCopyActionBetweenBeats(
                            p.fromBeatIdx,
                            p.actionIndex,
                            targetBeat,
                            p.label,
                            e.altKey,
                          );
                        } else if (p?.kind === "asset-cast") {
                          e.preventDefault();
                          handleDropAssetIntoBeat(p, { beatIdx: targetBeat });
                        }
                        endTimelineDrag();
                      }}
                    >
                      {renderSpanBeatDividers("actor")}
                      {beatIndex >= 0 &&
                        beatIndex < beatTimelineMetrics.entries.length && (
                          <span
                            className="vt-nle-span-playhead"
                            style={{
                              left: `${beatTimelineMetrics.entries[beatIndex].startPx}px`,
                            }}
                            aria-hidden="true"
                          />
                        )}
                      {timelineSpans.actorSpanLanes.map((lane, laneIdx) => (
                        <div
                          key={`actor-lane-${laneIdx}`}
                          className="vt-nle-span-lane"
                        >
                          {lane.map((span) => {
                            const {
                              displayStartIdx,
                              displayEndIdx,
                              displayStartPx,
                              displayWidthPx,
                              isTrimming,
                            } = resolveSpanDisplayGeom(
                              "actor",
                              span.id,
                              span.startIdx,
                              span.endIdx,
                              span.startPx,
                              span.widthPx,
                            );
                            const isActiveSpan =
                              beatIndex >= displayStartIdx &&
                              beatIndex <= displayEndIdx;
                            const isMulti = displayEndIdx > displayStartIdx;
                            const rangeText = isMulti
                              ? `${displayStartIdx + 1}–${displayEndIdx + 1}拍`
                              : `#${displayStartIdx + 1}`;
                            const member = script.cast.find(
                              (c) => c.id === span.castId,
                            );
                            const inlineKeyframes = beatTimelineMetrics.entries
                              .slice(displayStartIdx, displayEndIdx + 1)
                              .map((entry) => {
                                const stickerAct = entry.beat.actions.find(
                                  (a) =>
                                    a.type === "sticker" &&
                                    a.castId === span.castId,
                                );
                                const poseAct = entry.beat.actions.find(
                                  (a) =>
                                    a.type === "pose" &&
                                    a.castId === span.castId,
                                );
                                if (!stickerAct && !poseAct) return null;
                                const isSticker = Boolean(stickerAct);
                                const tipParts: string[] = [];
                                if (poseAct && poseAct.type === "pose") {
                                  tipParts.push(POSE_LABELS[poseAct.pose]);
                                }
                                if (
                                  stickerAct &&
                                  stickerAct.type === "sticker"
                                ) {
                                  tipParts.push(
                                    `✦ ${STICKER_LABELS[stickerAct.sticker]}`,
                                  );
                                }
                                const offsetPx =
                                  entry.startPx -
                                  displayStartPx +
                                  Math.round(entry.widthPx * 0.52);
                                return {
                                  beatIdx: entry.idx,
                                  isSticker,
                                  offsetPx,
                                  tip: `第 ${entry.idx + 1} 拍 · ${tipParts.join(" / ")}`,
                                };
                              })
                              .filter(
                                (
                                  kf,
                                ): kf is {
                                  beatIdx: number;
                                  isSticker: boolean;
                                  offsetPx: number;
                                  tip: string;
                                } => kf !== null,
                              );
                            const activateActorSpan = () => {
                              setAutoPlay(false);
                              if (
                                beatIndex < span.startIdx ||
                                beatIndex > span.endIdx
                              ) {
                                setBeatIndex(span.startIdx);
                              }
                              setSelectedActorId(span.castId);
                              setLeftBinOpen(true);
                              setAssetBinTab("cast");
                              setActiveTab("staging");
                              jumpToSettingSection("actor");
                            };
                            return (
                              <div
                                key={span.id}
                                role="button"
                                tabIndex={0}
                                data-span-kind="actor"
                                data-span-id={span.id}
                                data-span-range={`${displayStartIdx + 1}-${displayEndIdx + 1}`}
                                className={`vt-nle-span-bar ${
                                  isActiveSpan ? "is-active-span" : ""
                                } ${isMulti ? "is-multi-beat" : ""} ${
                                  isTrimming ? "is-trimming" : ""
                                }`}
                                style={{
                                  left: `${displayStartPx + 2}px`,
                                  width: `${Math.max(28, displayWidthPx - 4)}px`,
                                  borderLeftColor: span.accentColor,
                                }}
                                onPointerDown={(e) =>
                                  startSpanTrim(
                                    {
                                      kind: "actor",
                                      spanId: span.id,
                                      edge: "move",
                                      origStartIdx: span.startIdx,
                                      origEndIdx: span.endIdx,
                                      label: span.name,
                                      castId: span.castId,
                                      defaultSlot: member?.defaultSlot,
                                    },
                                    e,
                                  )
                                }
                                onClick={() => {
                                  if (spanDragSuppressClickRef.current) return;
                                  activateActorSpan();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    activateActorSpan();
                                  }
                                }}
                                title={`${span.name}（第 ${displayStartIdx + 1}–${displayEndIdx + 1} 拍）；拖拽左右两端调整入/退场拍，拖动主体整体平移，点击跳转调度`}
                              >
                                <span
                                  className="vt-nle-span-handle is-left"
                                  aria-label={`拖拽调整「${span.name}」入场起点`}
                                  title="左右拖拽调整入场拍（In-Point）"
                                  onPointerDown={(e) =>
                                    startSpanTrim(
                                      {
                                        kind: "actor",
                                        spanId: span.id,
                                        edge: "start",
                                        origStartIdx: span.startIdx,
                                        origEndIdx: span.endIdx,
                                        label: span.name,
                                        castId: span.castId,
                                        defaultSlot: member?.defaultSlot,
                                      },
                                      e,
                                    )
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                />
                                <span
                                  className="vt-clip-swatch-dot"
                                  style={{ backgroundColor: span.accentColor }}
                                />
                                <span className="vt-nle-span-label">
                                  {span.name}
                                </span>
                                {inlineKeyframes.map((kf) => (
                                  <span
                                    key={`kf-${span.id}-${kf.beatIdx}`}
                                    role="button"
                                    tabIndex={-1}
                                    className="vt-nle-span-kf"
                                    style={{ left: `${kf.offsetPx}px` }}
                                    title={kf.tip}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAutoPlay(false);
                                      setBeatIndex(kf.beatIdx);
                                      setSelectedActorId(span.castId);
                                      setActiveTab("staging");
                                      jumpToSettingSection(
                                        kf.isSticker ? "sticker" : "actor",
                                      );
                                    }}
                                  >
                                    {kf.isSticker ? "✦" : "◆"}
                                  </span>
                                ))}
                                <span className="vt-nle-span-range">
                                  {rangeText}
                                </span>
                                <span
                                  role="button"
                                  tabIndex={-1}
                                  className="vt-span-remove-btn"
                                  aria-label={`移除「${span.name}」此段在场`}
                                  title="移除此段在场"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveActorSpan(
                                      span.castId,
                                      span.startIdx,
                                      span.endIdx,
                                      span.name,
                                    );
                                  }}
                                >
                                  ×
                                </span>
                                <span
                                  className="vt-nle-span-handle is-right"
                                  aria-label={`拖拽调整「${span.name}」退场终点`}
                                  title="左右拖拽调整退场拍（Out-Point）"
                                  onPointerDown={(e) =>
                                    startSpanTrim(
                                      {
                                        kind: "actor",
                                        spanId: span.id,
                                        edge: "end",
                                        origStartIdx: span.startIdx,
                                        origEndIdx: span.endIdx,
                                        label: span.name,
                                        castId: span.castId,
                                        defaultSlot: member?.defaultSlot,
                                      },
                                      e,
                                    )
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                />
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                  {(showActionKeyframes ||
                    timelineDetail === "rich" ||
                    timelineSpans.actorSpanLanes.length === 0) && (
                    <div className="vt-nle-beat-cells">
                      {beatTimelineMetrics.entries.map((entry) => {
                        const isCurrent = entry.idx === beatIndex;
                        const isDropTarget =
                          timelineDropCell?.track === "actor" &&
                          timelineDropCell.beatIdx === entry.idx;
                        const indexedActorActs = entry.beat.actions
                          .map((action, actionIndex) => ({ action, actionIndex }))
                          .filter(
                            (
                              item,
                            ): item is {
                              action: Extract<
                                StageAction,
                                {
                                  type: "move" | "pose" | "facing" | "sticker";
                                }
                              >;
                              actionIndex: number;
                            } =>
                              item.action.type === "move" ||
                              item.action.type === "pose" ||
                              item.action.type === "facing" ||
                              item.action.type === "sticker",
                          );
                  return (
                    <div
                      key={`actor-${entry.beat.id}`}
                      className={`vt-nle-cell ${indexedActorActs.length ? "has-data" : "is-empty"} ${
                        isCurrent ? "is-playhead" : ""
                      } ${isDropTarget ? "is-drop-target" : ""} ${
                        isDropTarget && timelineDropCell?.copy
                          ? "is-drop-copy"
                          : ""
                      }`}
                      style={{ width: `${entry.widthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (
                          (p?.kind === "action" && p.track === "actor") ||
                          p?.kind === "asset-cast"
                        ) {
                          e.preventDefault();
                          const copy = p.kind === "asset-cast" ? true : e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setTimelineDropCell({
                            track: "actor",
                            beatIdx: entry.idx,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "action" && p.track === "actor") {
                          e.preventDefault();
                          handleMoveOrCopyActionBetweenBeats(
                            p.fromBeatIdx,
                            p.actionIndex,
                            entry.idx,
                            p.label,
                            e.altKey,
                          );
                        } else if (p?.kind === "asset-cast") {
                          e.preventDefault();
                          handleDropAssetIntoBeat(p, { beatIdx: entry.idx });
                        }
                        endTimelineDrag();
                      }}
                    >
                      {indexedActorActs.length > 0 ? (
                        indexedActorActs.map(({ action: act, actionIndex }) => {
                          const member = script.cast.find(
                            (c) => c.id === act.castId,
                          );
                          const actorName = member?.name ?? act.castId;
                          let title = "";
                          let detail = "";
                          let isSticker = false;
                          if (act.type === "move") {
                            title = `${actorName} 移位`;
                          } else if (act.type === "pose") {
                            title = `${actorName} · ${POSE_LABELS[act.pose]}`;
                          } else if (act.type === "facing") {
                            title = `${actorName} ${act.facing === "left" ? "朝左" : "朝右"}`;
                          } else if (act.type === "sticker") {
                            isSticker = true;
                            title = `✦ ${actorName} · ${STICKER_LABELS[act.sticker]}`;
                            if (timelineDetail === "rich") {
                              const parts: string[] = [];
                              if (act.label) parts.push(`「${act.label}」`);
                              if (
                                act.offsetX ||
                                act.offsetY ||
                                (act.scale && act.scale !== 1)
                              ) {
                                parts.push(
                                  `(${act.offsetX ?? 0},${act.offsetY ?? 0}) ${Math.round((act.scale ?? 1) * 100)}%`,
                                );
                              }
                              detail = parts.join(" ");
                            }
                          }
                          return (
                            <button
                              key={`act-${actionIndex}`}
                              type="button"
                              className={`vt-nle-subclip ${isSticker ? "is-accent" : ""}`}
                              draggable
                              onDragStart={(e) =>
                                beginTimelineDrag(e, {
                                  kind: "action",
                                  track: "actor",
                                  fromBeatIdx: entry.idx,
                                  actionIndex,
                                  label: title,
                                })
                              }
                              onDragEnd={endTimelineDrag}
                              onContextMenu={(e) =>
                                openSubclipContextMenu(
                                  e,
                                  entry.idx,
                                  actionIndex,
                                  title,
                                )
                              }
                              onClick={() => {
                                setAutoPlay(false);
                                setBeatIndex(entry.idx);
                                setSelectedActorId(act.castId);
                                setLeftBinOpen(true);
                                setAssetBinTab("cast");
                                setActiveTab("staging");
                                jumpToSettingSection(
                                  isSticker ? "sticker" : "actor",
                                );
                              }}
                              title="点击跳转设置；拖拽移动（按住 Alt/Option 拖拽复制）；右键更多操作"
                            >
                              <span className="vt-subclip-row">
                                {member && (
                                  <span
                                    className="vt-clip-swatch-dot"
                                    style={{
                                      backgroundColor: member.accentColor,
                                    }}
                                  />
                                )}
                                <span className="vt-nle-clip-body">
                                  {title}
                                </span>
                              </span>
                              {detail && (
                                <span className="vt-subclip-detail">
                                  {detail}
                                </span>
                              )}
                              {renderSubclipQuickActions(
                                entry.idx,
                                actionIndex,
                                title,
                              )}
                            </button>
                          );
                        })
                      ) : (
                        <button
                          type="button"
                          className="vt-nle-empty-slot"
                          onClick={() => {
                            setAutoPlay(false);
                            setBeatIndex(entry.idx);
                            if (entry.beat.speakerId) {
                              setSelectedActorId(entry.beat.speakerId);
                            }
                            setLeftBinOpen(true);
                            setAssetBinTab("cast");
                            setActiveTab("staging");
                            jumpToSettingSection("actor");
                          }}
                          title="点击为本拍安排角色走位，或将其他拍的角色动作拖到此处"
                        >
                          —
                        </button>
                      )}
                    </div>
                  );
                })}
                    </div>
                  )}
                </div>
              </div>

              {/* Row 3: Props & Dice Check Track — Multi-Beat On-Stage Spans + Per-Beat Draggable Events */}
              <div className="vt-nle-row">
                <div className="vt-nle-track-hdr">道具</div>
                <div className="vt-nle-track-body">
                  {timelineSpans.propSpanLanes.length > 0 && (
                    <div
                      className="vt-nle-span-lanes"
                      data-span-drop-track="prop"
                      style={{ width: `${beatTimelineMetrics.totalWidthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (
                          (p?.kind === "action" && p.track === "prop") ||
                          p?.kind === "asset-prop" ||
                          (p?.kind === "asset-component" &&
                            p.component === "dice")
                        ) {
                          e.preventDefault();
                          const copy = p.kind !== "action" ? true : e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          const targetBeat = resolveBeatIdxAtSpanLanesX(
                            e.clientX,
                            e.currentTarget,
                          );
                          setTimelineDropCell({
                            track: "prop",
                            beatIdx: targetBeat,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        const targetBeat = resolveBeatIdxAtSpanLanesX(
                          e.clientX,
                          e.currentTarget,
                        );
                        if (p?.kind === "action" && p.track === "prop") {
                          e.preventDefault();
                          handleMoveOrCopyActionBetweenBeats(
                            p.fromBeatIdx,
                            p.actionIndex,
                            targetBeat,
                            p.label,
                            e.altKey,
                          );
                        } else if (
                          p?.kind === "asset-prop" ||
                          (p?.kind === "asset-component" &&
                            p.component === "dice")
                        ) {
                          e.preventDefault();
                          handleDropAssetIntoBeat(p, { beatIdx: targetBeat });
                        }
                        endTimelineDrag();
                      }}
                    >
                      {renderSpanBeatDividers("prop")}
                      {beatIndex >= 0 &&
                        beatIndex < beatTimelineMetrics.entries.length && (
                          <span
                            className="vt-nle-span-playhead"
                            style={{
                              left: `${beatTimelineMetrics.entries[beatIndex].startPx}px`,
                            }}
                            aria-hidden="true"
                          />
                        )}
                      {timelineSpans.propSpanLanes.map((lane, laneIdx) => (
                        <div
                          key={`prop-lane-${laneIdx}`}
                          className="vt-nle-span-lane"
                        >
                          {lane.map((span) => {
                            const {
                              displayStartIdx,
                              displayEndIdx,
                              displayStartPx,
                              displayWidthPx,
                              isTrimming,
                            } = resolveSpanDisplayGeom(
                              "prop",
                              span.id,
                              span.startIdx,
                              span.endIdx,
                              span.startPx,
                              span.widthPx,
                            );
                            const isActiveSpan =
                              beatIndex >= displayStartIdx &&
                              beatIndex <= displayEndIdx;
                            const isMulti = displayEndIdx > displayStartIdx;
                            const rangeText = isMulti
                              ? `${displayStartIdx + 1}–${displayEndIdx + 1}拍`
                              : `#${displayStartIdx + 1}`;
                            const activatePropSpan = () => {
                              setAutoPlay(false);
                              if (
                                beatIndex < span.startIdx ||
                                beatIndex > span.endIdx
                              ) {
                                setBeatIndex(span.startIdx);
                              }
                              setSelectedPropId(span.propId);
                              setLeftBinOpen(true);
                              setAssetBinTab("props");
                              setActiveTab("staging");
                              jumpToSettingSection("prop");
                            };
                            return (
                              <div
                                key={span.id}
                                role="button"
                                tabIndex={0}
                                data-span-kind="prop"
                                data-span-id={span.id}
                                data-span-range={`${displayStartIdx + 1}-${displayEndIdx + 1}`}
                                className={`vt-nle-span-bar vt-nle-span-prop ${
                                  isActiveSpan ? "is-active-span" : ""
                                } ${isMulti ? "is-multi-beat" : ""} ${
                                  isTrimming ? "is-trimming" : ""
                                }`}
                                style={{
                                  left: `${displayStartPx + 2}px`,
                                  width: `${Math.max(28, displayWidthPx - 4)}px`,
                                }}
                                onPointerDown={(e) =>
                                  startSpanTrim(
                                    {
                                      kind: "prop",
                                      spanId: span.id,
                                      edge: "move",
                                      origStartIdx: span.startIdx,
                                      origEndIdx: span.endIdx,
                                      label: span.name,
                                      propId: span.propId,
                                    },
                                    e,
                                  )
                                }
                                onClick={() => {
                                  if (spanDragSuppressClickRef.current) return;
                                  activatePropSpan();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    activatePropSpan();
                                  }
                                }}
                                title={`道具「${span.name}」（第 ${displayStartIdx + 1}–${displayEndIdx + 1} 拍）；拖拽左右两端调整摆放/撤离拍，拖动主体整体平移，点击跳转设置`}
                              >
                                <span
                                  className="vt-nle-span-handle is-left"
                                  aria-label={`拖拽调整道具「${span.name}」摆放起点`}
                                  title="左右拖拽调整摆放拍（In-Point）"
                                  onPointerDown={(e) =>
                                    startSpanTrim(
                                      {
                                        kind: "prop",
                                        spanId: span.id,
                                        edge: "start",
                                        origStartIdx: span.startIdx,
                                        origEndIdx: span.endIdx,
                                        label: span.name,
                                        propId: span.propId,
                                      },
                                      e,
                                    )
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                />
                                <span className="vt-nle-span-label">
                                  ◈ {span.name}
                                </span>
                                <span className="vt-nle-span-range">
                                  {rangeText}
                                </span>
                                <span
                                  role="button"
                                  tabIndex={-1}
                                  className="vt-span-remove-btn"
                                  aria-label={`移除道具「${span.name}」此段`}
                                  title="移除此段道具"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemovePropSpan(
                                      span.propId,
                                      span.startIdx,
                                      span.endIdx,
                                      span.name,
                                    );
                                  }}
                                >
                                  ×
                                </span>
                                <span
                                  className="vt-nle-span-handle is-right"
                                  aria-label={`拖拽调整道具「${span.name}」撤离终点`}
                                  title="左右拖拽调整撤离拍（Out-Point）"
                                  onPointerDown={(e) =>
                                    startSpanTrim(
                                      {
                                        kind: "prop",
                                        spanId: span.id,
                                        edge: "end",
                                        origStartIdx: span.startIdx,
                                        origEndIdx: span.endIdx,
                                        label: span.name,
                                        propId: span.propId,
                                      },
                                      e,
                                    )
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                />
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                  {(() => {
                    const hasAnyDice = currentSkit.beats.some((b) =>
                      b.actions.some(
                        (a) => a.type === "dice" || a.type === "group_check",
                      ),
                    );
                    const showPropCells =
                      hasAnyDice ||
                      timelineSpans.propSpanLanes.length === 0 ||
                      showActionKeyframes ||
                      timelineDetail === "rich";
                    if (!showPropCells) return null;
                    return (
                  <div className="vt-nle-beat-cells">
                    {beatTimelineMetrics.entries.map((entry) => {
                  const isCurrent = entry.idx === beatIndex;
                  const isDropTarget =
                    timelineDropCell?.track === "prop" &&
                    timelineDropCell.beatIdx === entry.idx;
                  const indexedProps =
                    showActionKeyframes || timelineDetail === "rich"
                      ? entry.beat.actions
                          .map((action, actionIndex) => ({
                            action,
                            actionIndex,
                          }))
                          .filter(
                            (
                              item,
                            ): item is {
                              action: Extract<
                                StageAction,
                                { type: "prop_enter" }
                              >;
                              actionIndex: number;
                            } => item.action.type === "prop_enter",
                          )
                      : [];
                  const indexedDice = entry.beat.actions
                    .map((action, actionIndex) => ({ action, actionIndex }))
                    .filter(
                      (
                        item,
                      ): item is {
                        action: Extract<StageAction, { type: "dice" }>;
                        actionIndex: number;
                      } => item.action.type === "dice",
                    );
                  const indexedGrp = entry.beat.actions
                    .map((action, actionIndex) => ({ action, actionIndex }))
                    .filter(
                      (
                        item,
                      ): item is {
                        action: Extract<StageAction, { type: "group_check" }>;
                        actionIndex: number;
                      } => item.action.type === "group_check",
                    );
                  const hasData =
                    indexedProps.length > 0 ||
                    indexedDice.length > 0 ||
                    indexedGrp.length > 0;
                  return (
                    <div
                      key={`prop-${entry.beat.id}`}
                      className={`vt-nle-cell ${hasData ? "has-data" : "is-empty"} ${
                        isCurrent ? "is-playhead" : ""
                      } ${isDropTarget ? "is-drop-target" : ""} ${
                        isDropTarget && timelineDropCell?.copy
                          ? "is-drop-copy"
                          : ""
                      }`}
                      style={{ width: `${entry.widthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (
                          (p?.kind === "action" && p.track === "prop") ||
                          p?.kind === "asset-prop" ||
                          (p?.kind === "asset-component" &&
                            p.component === "dice")
                        ) {
                          e.preventDefault();
                          const copy =
                            p.kind !== "action" ? true : e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setTimelineDropCell({
                            track: "prop",
                            beatIdx: entry.idx,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "action" && p.track === "prop") {
                          e.preventDefault();
                          handleMoveOrCopyActionBetweenBeats(
                            p.fromBeatIdx,
                            p.actionIndex,
                            entry.idx,
                            p.label,
                            e.altKey,
                          );
                        } else if (
                          p?.kind === "asset-prop" ||
                          (p?.kind === "asset-component" &&
                            p.component === "dice")
                        ) {
                          e.preventDefault();
                          handleDropAssetIntoBeat(p, { beatIdx: entry.idx });
                        }
                        endTimelineDrag();
                      }}
                    >
                      {hasData ? (
                        <>
                          {indexedProps.map(({ action: pa, actionIndex }) => {
                            const pName =
                              propCatalog.find((p) => p.id === pa.propId)
                                ?.name ?? "道具";
                            const posText =
                              pa.xPct != null && pa.yPct != null
                                ? `(${Math.round(pa.xPct)}%,${Math.round(pa.yPct)}%)`
                                : SLOT_LABELS[pa.slot];
                            return (
                              <button
                                key={`pa-${actionIndex}`}
                                type="button"
                                className="vt-nle-subclip is-accent"
                                draggable
                                onDragStart={(e) =>
                                  beginTimelineDrag(e, {
                                    kind: "action",
                                    track: "prop",
                                    fromBeatIdx: entry.idx,
                                    actionIndex,
                                    label: `◈ ${pName}`,
                                  })
                                }
                                onDragEnd={endTimelineDrag}
                                onContextMenu={(e) =>
                                  openSubclipContextMenu(
                                    e,
                                    entry.idx,
                                    actionIndex,
                                    `◈ ${pName}`,
                                  )
                                }
                                onClick={() => {
                                  setAutoPlay(false);
                                  setBeatIndex(entry.idx);
                                  setSelectedPropId(pa.propId);
                                  setLeftBinOpen(true);
                                  setAssetBinTab("props");
                                  setActiveTab("staging");
                                  jumpToSettingSection("prop");
                                }}
                                title={`点击跳转道具「${pName}」设置；拖拽移动（Alt/Option 拖拽复制）；右键更多操作`}
                              >
                                <span className="vt-nle-clip-body">
                                  ◈ {pName}
                                </span>
                                {timelineDetail === "rich" && (
                                  <span className="vt-subclip-detail">
                                    {PROP_LAYER_LABELS[pa.layer ?? "front"]} ·{" "}
                                    {posText} ·{" "}
                                    {Math.round((pa.scale ?? 1) * 100)}%
                                  </span>
                                )}
                                {renderSubclipQuickActions(
                                  entry.idx,
                                  actionIndex,
                                  `◈ ${pName}`,
                                )}
                              </button>
                            );
                          })}
                          {indexedDice.map(({ action: da, actionIndex }) => {
                            const dLabel = `⬡ ${da.card.total} ${DICE_BADGE_LABELS[da.card.badge]}`;
                            return (
                              <button
                                key={`da-${actionIndex}`}
                                type="button"
                                className="vt-nle-subclip"
                                draggable
                                onDragStart={(e) =>
                                  beginTimelineDrag(e, {
                                    kind: "action",
                                    track: "prop",
                                    fromBeatIdx: entry.idx,
                                    actionIndex,
                                    label: dLabel,
                                  })
                                }
                                onDragEnd={endTimelineDrag}
                                onContextMenu={(e) =>
                                  openSubclipContextMenu(
                                    e,
                                    entry.idx,
                                    actionIndex,
                                    dLabel,
                                  )
                                }
                                onClick={() => {
                                  setAutoPlay(false);
                                  setBeatIndex(entry.idx);
                                  setActiveTab("staging");
                                  jumpToSettingSection("dice");
                                }}
                                title="点击跳转检定签；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                              >
                                <span className="vt-nle-clip-body">
                                  {dLabel}
                                </span>
                                {timelineDetail === "rich" && (
                                  <span className="vt-subclip-detail">
                                    {da.card.skill} · {da.card.notation}
                                  </span>
                                )}
                                {renderSubclipQuickActions(
                                  entry.idx,
                                  actionIndex,
                                  dLabel,
                                )}
                              </button>
                            );
                          })}
                          {indexedGrp.map(({ action: ga, actionIndex }) => {
                            const gLabel = `⬡ 群检 ×${ga.cards.length}`;
                            return (
                              <button
                                key={`ga-${actionIndex}`}
                                type="button"
                                className="vt-nle-subclip"
                                draggable
                                onDragStart={(e) =>
                                  beginTimelineDrag(e, {
                                    kind: "action",
                                    track: "prop",
                                    fromBeatIdx: entry.idx,
                                    actionIndex,
                                    label: gLabel,
                                  })
                                }
                                onDragEnd={endTimelineDrag}
                                onContextMenu={(e) =>
                                  openSubclipContextMenu(
                                    e,
                                    entry.idx,
                                    actionIndex,
                                    gLabel,
                                  )
                                }
                                onClick={() => {
                                  setAutoPlay(false);
                                  setBeatIndex(entry.idx);
                                  setActiveTab("staging");
                                  jumpToSettingSection("dice");
                                }}
                                title="点击查看群体检定；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                              >
                                <span className="vt-nle-clip-body">
                                  {gLabel}
                                </span>
                                {timelineDetail === "rich" && (
                                  <span className="vt-subclip-detail">
                                    {ga.title}
                                  </span>
                                )}
                                {renderSubclipQuickActions(
                                  entry.idx,
                                  actionIndex,
                                  gLabel,
                                )}
                              </button>
                            );
                          })}
                        </>
                      ) : (
                        <button
                          type="button"
                          className="vt-nle-empty-slot"
                          onClick={() => {
                            setAutoPlay(false);
                            setBeatIndex(entry.idx);
                            setLeftBinOpen(true);
                            setAssetBinTab("props");
                            setActiveTab("staging");
                            jumpToSettingSection("prop");
                          }}
                          title="点击打开道具素材库，或将其他拍的道具/骰签拖到此处"
                        >
                          —
                        </button>
                      )}
                    </div>
                  );
                })}
                  </div>
                    );
                  })()}
                </div>
              </div>

              {/* Row 4: Tabletop OOC Notes & Storyteller Track — Stacked Vertically & Draggable Across Beats! */}
              <div className="vt-nle-row">
                <div className="vt-nle-track-hdr">便签</div>
                {beatTimelineMetrics.entries.map((entry) => {
                  const isCurrent = entry.idx === beatIndex;
                  const isDropTarget =
                    timelineDropCell?.track === "note" &&
                    timelineDropCell.beatIdx === entry.idx;
                  const indexedOoc = entry.beat.actions
                    .map((action, actionIndex) => ({ action, actionIndex }))
                    .filter(
                      (
                        item,
                      ): item is {
                        action: Extract<StageAction, { type: "ooc" }>;
                        actionIndex: number;
                      } => item.action.type === "ooc",
                    );
                  const indexedSt = entry.beat.actions
                    .map((action, actionIndex) => ({ action, actionIndex }))
                    .filter(
                      (
                        item,
                      ): item is {
                        action: Extract<StageAction, { type: "storyteller" }>;
                        actionIndex: number;
                      } => item.action.type === "storyteller",
                    );
                  const hasData =
                    indexedOoc.length > 0 || indexedSt.length > 0;
                  return (
                    <div
                      key={`note-${entry.beat.id}`}
                      className={`vt-nle-cell ${hasData ? "has-data" : "is-empty"} ${
                        isCurrent ? "is-playhead" : ""
                      } ${isDropTarget ? "is-drop-target" : ""} ${
                        isDropTarget && timelineDropCell?.copy
                          ? "is-drop-copy"
                          : ""
                      }`}
                      style={{ width: `${entry.widthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (
                          (p?.kind === "action" && p.track === "note") ||
                          (p?.kind === "asset-component" &&
                            (p.component === "ooc" ||
                              p.component === "storyteller"))
                        ) {
                          e.preventDefault();
                          const copy = p.kind !== "action" ? true : e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setTimelineDropCell({
                            track: "note",
                            beatIdx: entry.idx,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "action" && p.track === "note") {
                          e.preventDefault();
                          handleMoveOrCopyActionBetweenBeats(
                            p.fromBeatIdx,
                            p.actionIndex,
                            entry.idx,
                            p.label,
                            e.altKey,
                          );
                        } else if (
                          p?.kind === "asset-component" &&
                          (p.component === "ooc" ||
                            p.component === "storyteller")
                        ) {
                          e.preventDefault();
                          handleDropAssetIntoBeat(p, { beatIdx: entry.idx });
                        }
                        endTimelineDrag();
                      }}
                    >
                      {hasData ? (
                        <>
                          {indexedOoc.map(({ action: ooc, actionIndex }, oi) => {
                            const nLabel = `✎ ${ooc.author}`;
                            return (
                              <button
                                key={`ooc-${actionIndex}`}
                                type="button"
                                className="vt-nle-subclip is-accent"
                                draggable
                                onDragStart={(e) =>
                                  beginTimelineDrag(e, {
                                    kind: "action",
                                    track: "note",
                                    fromBeatIdx: entry.idx,
                                    actionIndex,
                                    label: nLabel,
                                  })
                                }
                                onDragEnd={endTimelineDrag}
                                onContextMenu={(e) =>
                                  openSubclipContextMenu(
                                    e,
                                    entry.idx,
                                    actionIndex,
                                    nLabel,
                                  )
                                }
                                onClick={() => {
                                  setAutoPlay(false);
                                  setBeatIndex(entry.idx);
                                  setSelectedOocIndex(oi);
                                  setActiveTab("staging");
                                  jumpToSettingSection("ooc");
                                }}
                                title="点击跳转便签；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                              >
                                <span className="vt-subclip-row">
                                  <span
                                    className="vt-clip-paper-dot"
                                    style={{
                                      backgroundColor: paperColor(
                                        ooc.paperColor ?? "yellow",
                                      ),
                                    }}
                                  />
                                  <span className="vt-nle-clip-body">
                                    {nLabel}
                                  </span>
                                </span>
                                {timelineDetail === "rich" && (
                                  <span className="vt-subclip-detail">
                                    {ooc.text}
                                  </span>
                                )}
                                {renderSubclipQuickActions(
                                  entry.idx,
                                  actionIndex,
                                  nLabel,
                                )}
                              </button>
                            );
                          })}
                          {indexedSt.map(({ action: st, actionIndex }) => (
                            <button
                              key={`st-${actionIndex}`}
                              type="button"
                              className="vt-nle-subclip"
                              draggable
                              onDragStart={(e) =>
                                beginTimelineDrag(e, {
                                  kind: "action",
                                  track: "note",
                                  fromBeatIdx: entry.idx,
                                  actionIndex,
                                  label: "❝ 说书人",
                                })
                              }
                              onDragEnd={endTimelineDrag}
                              onContextMenu={(e) =>
                                openSubclipContextMenu(
                                  e,
                                  entry.idx,
                                  actionIndex,
                                  "❝ 说书人",
                                )
                              }
                              onClick={() => {
                                setAutoPlay(false);
                                setBeatIndex(entry.idx);
                                setActiveTab("staging");
                                jumpToSettingSection("storyteller");
                              }}
                              title="点击跳转说书人；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                            >
                              <span className="vt-nle-clip-body">
                                ❝ 说书人
                              </span>
                              {timelineDetail === "rich" && (
                                <span className="vt-subclip-detail">
                                  {st.text}
                                </span>
                              )}
                              {renderSubclipQuickActions(
                                entry.idx,
                                actionIndex,
                                "❝ 说书人",
                              )}
                            </button>
                          ))}
                        </>
                      ) : (
                        <button
                          type="button"
                          className="vt-nle-empty-slot"
                          onClick={() => {
                            setAutoPlay(false);
                            setBeatIndex(entry.idx);
                            setLeftBinOpen(true);
                            setAssetBinTab("props");
                          }}
                          title="点击在左侧「道具 · 台面组件」贴便签，或将其他拍的便签拖到此处"
                        >
                          —
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Row 4.5: Custom Paper-Cutout Backdrop Track — Multi-Beat Continuous Spans + Drag & Trim */}
              <div className="vt-nle-row">
                <div className="vt-nle-track-hdr">背景</div>
                <div className="vt-nle-track-body">
                  {timelineSpans.backdropSpanLanes.length > 0 ? (
                    <div
                      className="vt-nle-span-lanes"
                      data-span-drop-track="backdrop"
                      style={{
                        width: `${beatTimelineMetrics.totalWidthPx}px`,
                      }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "asset-backdrop") {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "copy";
                          const targetBeat = resolveBeatIdxAtSpanLanesX(
                            e.clientX,
                            e.currentTarget,
                          );
                          setTimelineDropCell({
                            track: "backdrop",
                            beatIdx: targetBeat,
                            copy: true,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "asset-backdrop") {
                          e.preventDefault();
                          const targetBeat = resolveBeatIdxAtSpanLanesX(
                            e.clientX,
                            e.currentTarget,
                          );
                          handleDropAssetIntoBeat(p, { beatIdx: targetBeat });
                        }
                        endTimelineDrag();
                      }}
                    >
                      {renderSpanBeatDividers("backdrop")}
                      {beatIndex >= 0 &&
                        beatIndex < beatTimelineMetrics.entries.length && (
                          <span
                            className="vt-nle-span-playhead"
                            style={{
                              left: `${beatTimelineMetrics.entries[beatIndex].startPx}px`,
                            }}
                            aria-hidden="true"
                          />
                        )}
                      {timelineSpans.backdropSpanLanes.map((lane, laneIdx) => (
                        <div
                          key={`bg-lane-${laneIdx}`}
                          className="vt-nle-span-lane"
                        >
                          {lane.map((span) => {
                            const {
                              displayStartIdx,
                              displayEndIdx,
                              displayStartPx,
                              displayWidthPx,
                              isTrimming,
                            } = resolveSpanDisplayGeom(
                              "backdrop",
                              span.id,
                              span.startIdx,
                              span.endIdx,
                              span.startPx,
                              span.widthPx,
                            );
                            const isActiveSpan =
                              beatIndex >= displayStartIdx &&
                              beatIndex <= displayEndIdx;
                            const isMulti = displayEndIdx > displayStartIdx;
                            const rangeText = isMulti
                              ? `${displayStartIdx + 1}–${displayEndIdx + 1}拍`
                              : `#${displayStartIdx + 1}`;
                            const activateBgSpan = () => {
                              setAutoPlay(false);
                              if (
                                beatIndex < span.startIdx ||
                                beatIndex > span.endIdx
                              ) {
                                setBeatIndex(span.startIdx);
                              }
                              setSelectedBackdropId(span.backdropId);
                              setLeftBinOpen(true);
                              setAssetBinTab("backdrop");
                              setActiveTab("staging");
                              jumpToSettingSection("backdrop");
                            };
                            return (
                              <div
                                key={span.id}
                                role="button"
                                tabIndex={0}
                                data-span-kind="backdrop"
                                data-span-id={span.id}
                                data-span-range={`${displayStartIdx + 1}-${displayEndIdx + 1}`}
                                className={`vt-nle-span-bar vt-nle-span-backdrop ${
                                  isActiveSpan ? "is-active-span" : ""
                                } ${isMulti ? "is-multi-beat" : ""} ${
                                  isTrimming ? "is-trimming" : ""
                                }`}
                                style={{
                                  left: `${displayStartPx + 2}px`,
                                  width: `${Math.max(28, displayWidthPx - 4)}px`,
                                }}
                                onPointerDown={(e) =>
                                  startSpanTrim(
                                    {
                                      kind: "backdrop",
                                      spanId: span.id,
                                      edge: "move",
                                      origStartIdx: span.startIdx,
                                      origEndIdx: span.endIdx,
                                      backdropId: span.backdropId,
                                      label: span.name,
                                    },
                                    e,
                                  )
                                }
                                onClick={() => {
                                  if (spanDragSuppressClickRef.current) return;
                                  activateBgSpan();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    activateBgSpan();
                                  }
                                }}
                                title={`剪纸背景「${span.name}」（第 ${displayStartIdx + 1}–${displayEndIdx + 1} 拍）；拖拽左右两端调整起止拍，点 × 撤下`}
                              >
                                <span
                                  className="vt-nle-span-handle is-left"
                                  aria-label={`拖拽调整背景「${span.name}」开始拍`}
                                  title="左右拖拽调整背景开始拍（In-Point）"
                                  onPointerDown={(e) =>
                                    startSpanTrim(
                                      {
                                        kind: "backdrop",
                                        spanId: span.id,
                                        edge: "start",
                                        origStartIdx: span.startIdx,
                                        origEndIdx: span.endIdx,
                                        backdropId: span.backdropId,
                                        label: span.name,
                                      },
                                      e,
                                    )
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                />
                                <span className="vt-nle-span-label">
                                  ▣ {span.name}
                                </span>
                                <span className="vt-nle-span-range">
                                  {rangeText}
                                </span>
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className="vt-span-del-btn"
                                  aria-label={`撤下背景「${span.name}」`}
                                  title="撤下此段背景"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setAutoPlay(false);
                                    setScript((prev) => ({
                                      ...prev,
                                      skits: prev.skits.map((s, idx) =>
                                        idx === skitIndex
                                          ? removeBackdropSpan(
                                              prev,
                                              skitIndex,
                                              span.startIdx,
                                              span.endIdx,
                                            )
                                          : s,
                                      ),
                                    }));
                                    setStatusMessage(
                                      `已撤下背景「${span.name}」`,
                                    );
                                  }}
                                >
                                  ×
                                </span>
                                <span
                                  className="vt-nle-span-handle is-right"
                                  aria-label={`拖拽调整背景「${span.name}」结束拍`}
                                  title="左右拖拽调整背景结束拍（Out-Point）"
                                  onPointerDown={(e) =>
                                    startSpanTrim(
                                      {
                                        kind: "backdrop",
                                        spanId: span.id,
                                        edge: "end",
                                        origStartIdx: span.startIdx,
                                        origEndIdx: span.endIdx,
                                        backdropId: span.backdropId,
                                        label: span.name,
                                      },
                                      e,
                                    )
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                />
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="vt-nle-beat-cells">
                      {beatTimelineMetrics.entries.map((entry) => {
                        const isCurrent = entry.idx === beatIndex;
                        const isDropTarget =
                          timelineDropCell?.track === "backdrop" &&
                          timelineDropCell.beatIdx === entry.idx;
                        return (
                          <div
                            key={`bg-empty-${entry.beat.id}`}
                            className={`vt-nle-cell is-empty ${
                              isCurrent ? "is-playhead" : ""
                            } ${isDropTarget ? "is-drop-target is-drop-copy" : ""}`}
                            style={{ width: `${entry.widthPx}px` }}
                            onDragOver={(e) => {
                              const p = parseTimelineDragData(e);
                              if (p?.kind === "asset-backdrop") {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = "copy";
                                setTimelineDropCell({
                                  track: "backdrop",
                                  beatIdx: entry.idx,
                                  copy: true,
                                });
                              }
                            }}
                            onDrop={(e) => {
                              const p = parseTimelineDragData(e);
                              if (p?.kind === "asset-backdrop") {
                                e.preventDefault();
                                handleDropAssetIntoBeat(p, {
                                  beatIdx: entry.idx,
                                });
                              }
                              endTimelineDrag();
                            }}
                          >
                            <button
                              type="button"
                              className="vt-nle-empty-slot"
                              onClick={() => {
                                setAutoPlay(false);
                                setBeatIndex(entry.idx);
                                setLeftBinOpen(true);
                                setAssetBinTab("backdrop");
                              }}
                              title="点击打开左侧「背景」导入剪纸白边背景图，或直接拖入此处"
                            >
                              —
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Row 5: Native 3D Lighting / Weather / Impulse Track — Continuous Base Lighting Guard + Draggable Presets */}
              <div className="vt-nle-row">
                <div className="vt-nle-track-hdr">光影</div>
                <div className="vt-nle-track-body">
                  {(() => {
                    const totalLightingSpans =
                      timelineSpans.lightingSpanLanes.reduce(
                        (sum, lane) => sum + lane.length,
                        0,
                      );
                    const hasAnyImpulse = currentSkit.beats.some((b) =>
                      b.actions.some((a) => a.type === "impulse"),
                    );
                    const showLightCells =
                      hasAnyImpulse ||
                      showActionKeyframes ||
                      timelineDetail === "rich";
                    return (
                      <>
                        {timelineSpans.lightingSpanLanes.length > 0 && (
                          <div
                            className="vt-nle-span-lanes"
                            data-span-drop-track="lighting"
                            style={{
                              width: `${beatTimelineMetrics.totalWidthPx}px`,
                            }}
                            onDragOver={(e) => {
                              const p = parseTimelineDragData(e);
                              if (
                                (p?.kind === "action" &&
                                  p.track === "lighting") ||
                                p?.kind === "asset-lighting"
                              ) {
                                e.preventDefault();
                                const copy =
                                  p.kind === "asset-lighting"
                                    ? true
                                    : e.altKey;
                                e.dataTransfer.dropEffect = copy
                                  ? "copy"
                                  : "move";
                                const targetBeat = resolveBeatIdxAtSpanLanesX(
                                  e.clientX,
                                  e.currentTarget,
                                );
                                setTimelineDropCell({
                                  track: "lighting",
                                  beatIdx: targetBeat,
                                  copy,
                                });
                              }
                            }}
                            onDrop={(e) => {
                              const p = parseTimelineDragData(e);
                              const targetBeat = resolveBeatIdxAtSpanLanesX(
                                e.clientX,
                                e.currentTarget,
                              );
                              if (
                                p?.kind === "action" &&
                                p.track === "lighting"
                              ) {
                                e.preventDefault();
                                handleMoveOrCopyActionBetweenBeats(
                                  p.fromBeatIdx,
                                  p.actionIndex,
                                  targetBeat,
                                  p.label,
                                  e.altKey,
                                );
                              } else if (p?.kind === "asset-lighting") {
                                e.preventDefault();
                                handleDropAssetIntoBeat(p, {
                                  beatIdx: targetBeat,
                                });
                              }
                              endTimelineDrag();
                            }}
                          >
                            {renderSpanBeatDividers("lighting")}
                            {beatIndex >= 0 &&
                              beatIndex <
                                beatTimelineMetrics.entries.length && (
                                <span
                                  className="vt-nle-span-playhead"
                                  style={{
                                    left: `${beatTimelineMetrics.entries[beatIndex].startPx}px`,
                                  }}
                                  aria-hidden="true"
                                />
                              )}
                            {timelineSpans.lightingSpanLanes.map(
                              (lane, laneIdx) => (
                                <div
                                  key={`light-lane-${laneIdx}`}
                                  className="vt-nle-span-lane"
                                >
                                  {lane.map((span) => {
                                    const {
                                      displayStartIdx,
                                      displayEndIdx,
                                      displayStartPx,
                                      displayWidthPx,
                                      isTrimming,
                                    } = resolveSpanDisplayGeom(
                                      "lighting",
                                      span.id,
                                      span.startIdx,
                                      span.endIdx,
                                      span.startPx,
                                      span.widthPx,
                                    );
                                    const isActiveSpan =
                                      beatIndex >= displayStartIdx &&
                                      beatIndex <= displayEndIdx;
                                    const isMulti =
                                      displayEndIdx > displayStartIdx;
                                    const isSoleBaseLighting =
                                      totalLightingSpans <= 1;
                                    const rangeText = isMulti
                                      ? `${displayStartIdx + 1}–${displayEndIdx + 1}拍`
                                      : `#${displayStartIdx + 1}`;
                                    const spanText = [
                                      span.label,
                                      span.weatherLabel
                                        ? `☁ ${span.weatherLabel}`
                                        : "",
                                      span.hasCustom ? "✦" : "",
                                    ]
                                      .filter(Boolean)
                                      .join(" · ");
                                    const activateLightSpan = () => {
                                      setAutoPlay(false);
                                      if (
                                        beatIndex < span.startIdx ||
                                        beatIndex > span.endIdx
                                      ) {
                                        setBeatIndex(span.startIdx);
                                      }
                                      setLeftBinOpen(true);
                                      setAssetBinTab("lighting");
                                      setAtmosphereScope("beat");
                                      jumpToSettingSection("lighting");
                                    };
                                    return (
                                      <div
                                        key={span.id}
                                        role="button"
                                        tabIndex={0}
                                        data-span-kind="lighting"
                                        data-span-id={span.id}
                                        data-span-range={`${displayStartIdx + 1}-${displayEndIdx + 1}`}
                                        data-sole-lighting={
                                          isSoleBaseLighting ? "true" : "false"
                                        }
                                        className={`vt-nle-span-bar vt-nle-span-light ${
                                          isActiveSpan ? "is-active-span" : ""
                                        } ${isMulti ? "is-multi-beat" : ""} ${
                                          isTrimming ? "is-trimming" : ""
                                        }`}
                                        style={{
                                          left: `${displayStartPx + 2}px`,
                                          width: `${Math.max(28, displayWidthPx - 4)}px`,
                                          borderLeftColor: span.swatch,
                                        }}
                                        onPointerDown={(e) =>
                                          startSpanTrim(
                                            {
                                              kind: "lighting",
                                              spanId: span.id,
                                              edge: "move",
                                              origStartIdx: span.startIdx,
                                              origEndIdx: span.endIdx,
                                              label: spanText,
                                            },
                                            e,
                                          )
                                        }
                                        onClick={() => {
                                          if (spanDragSuppressClickRef.current)
                                            return;
                                          activateLightSpan();
                                        }}
                                        onKeyDown={(e) => {
                                          if (
                                            e.key === "Enter" ||
                                            e.key === " "
                                          ) {
                                            e.preventDefault();
                                            activateLightSpan();
                                          }
                                        }}
                                        title={
                                          isSoleBaseLighting
                                            ? `台面基础光影「${spanText}」（必须保留至少一段光影，可拖入或切换其他预设）`
                                            : `光影氛围「${spanText}」（第 ${displayStartIdx + 1}–${displayEndIdx + 1} 拍）；拖拽左右两端调整生效起止拍，点 × 可移除此段切换`
                                        }
                                      >
                                        <span
                                          className="vt-nle-span-handle is-left"
                                          aria-label={`拖拽调整光影「${spanText}」开始拍`}
                                          title="左右拖拽调整光影开始拍（In-Point）"
                                          onPointerDown={(e) =>
                                            startSpanTrim(
                                              {
                                                kind: "lighting",
                                                spanId: span.id,
                                                edge: "start",
                                                origStartIdx: span.startIdx,
                                                origEndIdx: span.endIdx,
                                                label: spanText,
                                              },
                                              e,
                                            )
                                          }
                                          onClick={(e) => e.stopPropagation()}
                                        />
                                        <span
                                          className="vt-clip-swatch-dot"
                                          style={{
                                            backgroundColor: span.swatch,
                                          }}
                                        />
                                        <span className="vt-nle-span-label">
                                          {spanText}
                                        </span>
                                        <span className="vt-nle-span-range">
                                          {rangeText}
                                        </span>
                                        {isSoleBaseLighting ? (
                                          <span className="vt-span-base-tag">
                                            底光
                                          </span>
                                        ) : (
                                          <span
                                            role="button"
                                            tabIndex={-1}
                                            className="vt-span-remove-btn"
                                            aria-label={`移除光影段「${spanText}」`}
                                            title="移除此段光影切换，合并回相邻光影"
                                            onPointerDown={(e) =>
                                              e.stopPropagation()
                                            }
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleRemoveLightingSpan(
                                                span.startIdx,
                                                span.endIdx,
                                                spanText,
                                              );
                                            }}
                                          >
                                            ×
                                          </span>
                                        )}
                                        <span
                                          className="vt-nle-span-handle is-right"
                                          aria-label={`拖拽调整光影「${spanText}」结束拍`}
                                          title="左右拖拽调整光影结束拍（Out-Point）"
                                          onPointerDown={(e) =>
                                            startSpanTrim(
                                              {
                                                kind: "lighting",
                                                spanId: span.id,
                                                edge: "end",
                                                origStartIdx: span.startIdx,
                                                origEndIdx: span.endIdx,
                                                label: spanText,
                                              },
                                              e,
                                            )
                                          }
                                          onClick={(e) => e.stopPropagation()}
                                        />
                                      </div>
                                    );
                                  })}
                                </div>
                              ),
                            )}
                          </div>
                        )}
                        {showLightCells && (
                          <div className="vt-nle-beat-cells">
                            {beatTimelineMetrics.entries.map((entry) => {
                              const isCurrent = entry.idx === beatIndex;
                              const isDropTarget =
                                timelineDropCell?.track === "lighting" &&
                                timelineDropCell.beatIdx === entry.idx;
                              const indexedAtmo =
                                showActionKeyframes || timelineDetail === "rich"
                                  ? entry.beat.actions
                                      .map((action, actionIndex) => ({
                                        action,
                                        actionIndex,
                                      }))
                                      .find(
                                        (
                                          item,
                                        ): item is {
                                          action: Extract<
                                            StageAction,
                                            { type: "atmosphere" }
                                          >;
                                          actionIndex: number;
                                        } => item.action.type === "atmosphere",
                                      )
                                  : undefined;
                  const indexedImp = entry.beat.actions
                    .map((action, actionIndex) => ({ action, actionIndex }))
                    .find(
                      (
                        item,
                      ): item is {
                        action: Extract<StageAction, { type: "impulse" }>;
                        actionIndex: number;
                      } => item.action.type === "impulse",
                    );
                  const atmo = indexedAtmo?.action;
                  const imp = indexedImp?.action;
                  const lMeta = atmo?.lightingPreset
                    ? THEATER_LIGHTING_META.find(
                        (m) => m.id === atmo.lightingPreset,
                      )
                    : undefined;
                  const wMeta =
                    atmo?.weather && atmo.weather !== "none"
                      ? THEATER_WEATHER_META.find((m) => m.id === atmo.weather)
                      : undefined;
                  const customL = atmo?.customLighting;
                  const hasCustomLight = Boolean(
                    customL && Object.keys(customL).length > 0,
                  );
                  const hasData = Boolean(
                    lMeta || wMeta || hasCustomLight || imp,
                  );
                  const openLighting = () => {
                    setAutoPlay(false);
                    setBeatIndex(entry.idx);
                    setLeftBinOpen(true);
                    setAssetBinTab("lighting");
                    setAtmosphereScope("beat");
                    jumpToSettingSection("lighting");
                  };
                  return (
                    <div
                      key={`light-${entry.beat.id}`}
                      className={`vt-nle-cell ${hasData ? "has-data" : "is-empty"} ${
                        isCurrent ? "is-playhead" : ""
                      } ${isDropTarget ? "is-drop-target" : ""} ${
                        isDropTarget && timelineDropCell?.copy
                          ? "is-drop-copy"
                          : ""
                      }`}
                      style={{ width: `${entry.widthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (
                          (p?.kind === "action" && p.track === "lighting") ||
                          p?.kind === "asset-lighting"
                        ) {
                          e.preventDefault();
                          const copy =
                            p.kind === "asset-lighting" ? true : e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setTimelineDropCell({
                            track: "lighting",
                            beatIdx: entry.idx,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "action" && p.track === "lighting") {
                          e.preventDefault();
                          handleMoveOrCopyActionBetweenBeats(
                            p.fromBeatIdx,
                            p.actionIndex,
                            entry.idx,
                            p.label,
                            e.altKey,
                          );
                        } else if (p?.kind === "asset-lighting") {
                          e.preventDefault();
                          handleDropAssetIntoBeat(p, { beatIdx: entry.idx });
                        }
                        endTimelineDrag();
                      }}
                    >
                      {hasData ? (
                        <>
                          {indexedAtmo && (lMeta || wMeta || hasCustomLight) && (
                            <button
                              type="button"
                              className="vt-nle-subclip is-accent"
                              draggable
                              onDragStart={(e) =>
                                beginTimelineDrag(e, {
                                  kind: "action",
                                  track: "lighting",
                                  fromBeatIdx: entry.idx,
                                  actionIndex: indexedAtmo.actionIndex,
                                  label: lMeta?.label ?? wMeta?.label ?? "光影",
                                })
                              }
                              onDragEnd={endTimelineDrag}
                              onContextMenu={(e) =>
                                openSubclipContextMenu(
                                  e,
                                  entry.idx,
                                  indexedAtmo.actionIndex,
                                  lMeta?.label ?? wMeta?.label ?? "光影",
                                )
                              }
                              onClick={openLighting}
                              title="点击调整 3D 光影与氛围；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                            >
                              <span className="vt-subclip-row">
                                {lMeta && (
                                  <span
                                    className="vt-clip-swatch-dot"
                                    style={{
                                      backgroundColor: lMeta.swatches[0],
                                    }}
                                  />
                                )}
                                <span className="vt-nle-clip-body">
                                  {[
                                    lMeta?.label,
                                    wMeta ? `☁ ${wMeta.label}` : "",
                                    hasCustomLight ? "✦" : "",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ") || "自定义光影"}
                                </span>
                              </span>
                              {timelineDetail === "rich" && (
                                <span className="vt-subclip-detail">
                                  {[
                                    atmo?.intensity != null
                                      ? `强度${Math.round(atmo.intensity * 100)}%`
                                      : "",
                                    customL?.warmth != null
                                      ? `${Math.round(customL.warmth)}K`
                                      : "",
                                    customL?.azimuth != null
                                      ? `${Math.round(customL.azimuth)}°`
                                      : "",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ") || "预设光影"}
                                </span>
                              )}
                              {renderSubclipQuickActions(
                                entry.idx,
                                indexedAtmo.actionIndex,
                                lMeta?.label ?? wMeta?.label ?? "光影",
                              )}
                            </button>
                          )}
                          {indexedImp && imp && (
                            <button
                              type="button"
                              className="vt-nle-subclip"
                              draggable
                              onDragStart={(e) =>
                                beginTimelineDrag(e, {
                                  kind: "action",
                                  track: "lighting",
                                  fromBeatIdx: entry.idx,
                                  actionIndex: indexedImp.actionIndex,
                                  label:
                                    imp.kind === "thunder"
                                      ? "⚡ 雷光"
                                      : "⚡ 震台",
                                })
                              }
                              onDragEnd={endTimelineDrag}
                              onContextMenu={(e) =>
                                openSubclipContextMenu(
                                  e,
                                  entry.idx,
                                  indexedImp.actionIndex,
                                  imp.kind === "thunder"
                                    ? "⚡ 雷光"
                                    : "⚡ 震台",
                                )
                              }
                              onClick={openLighting}
                              title="点击查看瞬时冲击；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                            >
                              <span className="vt-nle-clip-body">
                                {imp.kind === "thunder" ? "⚡ 雷光" : "⚡ 震台"}
                              </span>
                              {renderSubclipQuickActions(
                                entry.idx,
                                indexedImp.actionIndex,
                                imp.kind === "thunder" ? "⚡ 雷光" : "⚡ 震台",
                              )}
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          className="vt-nle-empty-slot"
                          onClick={openLighting}
                          title="点击设定 3D 光影，或将其他拍的光影/雷光拖到此处"
                        >
                          —
                        </button>
                      )}
                    </div>
                  );
                })}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Row 6: Curtain Cues & Theater SFX Track — Stacked & Draggable Across Beats! */}
              <div className="vt-nle-row">
                <div className="vt-nle-track-hdr">幕/音</div>
                {beatTimelineMetrics.entries.map((entry) => {
                  const isCurrent = entry.idx === beatIndex;
                  const isDropTarget =
                    timelineDropCell?.track === "curtain" &&
                    timelineDropCell.beatIdx === entry.idx;
                  const indexedCurt = entry.beat.actions
                    .map((action, actionIndex) => ({ action, actionIndex }))
                    .find(
                      (
                        item,
                      ): item is {
                        action: Extract<StageAction, { type: "curtain" }>;
                        actionIndex: number;
                      } => item.action.type === "curtain",
                    );
                  const indexedSfx = entry.beat.actions
                    .map((action, actionIndex) => ({ action, actionIndex }))
                    .find(
                      (
                        item,
                      ): item is {
                        action: Extract<StageAction, { type: "sfx" }>;
                        actionIndex: number;
                      } => item.action.type === "sfx",
                    );
                  const curt = indexedCurt?.action;
                  const sfx = indexedSfx?.action;
                  const hasData = Boolean(curt || sfx);
                  return (
                    <div
                      key={`curt-${entry.beat.id}`}
                      className={`vt-nle-cell ${hasData ? "has-data" : "is-empty"} ${
                        isCurrent ? "is-playhead" : ""
                      } ${isDropTarget ? "is-drop-target" : ""} ${
                        isDropTarget && timelineDropCell?.copy
                          ? "is-drop-copy"
                          : ""
                      }`}
                      style={{ width: `${entry.widthPx}px` }}
                      onDragOver={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "action" && p.track === "curtain") {
                          e.preventDefault();
                          const copy = e.altKey;
                          e.dataTransfer.dropEffect = copy ? "copy" : "move";
                          setTimelineDropCell({
                            track: "curtain",
                            beatIdx: entry.idx,
                            copy,
                          });
                        }
                      }}
                      onDrop={(e) => {
                        const p = parseTimelineDragData(e);
                        if (p?.kind === "action" && p.track === "curtain") {
                          e.preventDefault();
                          handleMoveOrCopyActionBetweenBeats(
                            p.fromBeatIdx,
                            p.actionIndex,
                            entry.idx,
                            p.label,
                            e.altKey,
                          );
                        }
                        endTimelineDrag();
                      }}
                    >
                      {hasData ? (
                        <>
                          {indexedCurt && curt && (
                            <button
                              type="button"
                              className="vt-nle-subclip is-accent"
                              draggable
                              onDragStart={(e) =>
                                beginTimelineDrag(e, {
                                  kind: "action",
                                  track: "curtain",
                                  fromBeatIdx: entry.idx,
                                  actionIndex: indexedCurt.actionIndex,
                                  label: `▣ ${CURTAIN_LABELS[curt.state]}`,
                                })
                              }
                              onDragEnd={endTimelineDrag}
                              onContextMenu={(e) =>
                                openSubclipContextMenu(
                                  e,
                                  entry.idx,
                                  indexedCurt.actionIndex,
                                  `▣ ${CURTAIN_LABELS[curt.state]}`,
                                )
                              }
                              onClick={() => {
                                setAutoPlay(false);
                                setBeatIndex(entry.idx);
                                setActiveTab("beats");
                                jumpToSettingSection("curtain_sfx");
                              }}
                              title="点击跳转幕布调度；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                            >
                              <span className="vt-nle-clip-body">
                                ▣ {CURTAIN_LABELS[curt.state]}
                              </span>
                              {renderSubclipQuickActions(
                                entry.idx,
                                indexedCurt.actionIndex,
                                `▣ ${CURTAIN_LABELS[curt.state]}`,
                              )}
                            </button>
                          )}
                          {indexedSfx && sfx && (
                            <button
                              type="button"
                              className="vt-nle-subclip"
                              draggable
                              onDragStart={(e) =>
                                beginTimelineDrag(e, {
                                  kind: "action",
                                  track: "curtain",
                                  fromBeatIdx: entry.idx,
                                  actionIndex: indexedSfx.actionIndex,
                                  label: `♪ ${SFX_LABELS[sfx.sound]}`,
                                })
                              }
                              onDragEnd={endTimelineDrag}
                              onContextMenu={(e) =>
                                openSubclipContextMenu(
                                  e,
                                  entry.idx,
                                  indexedSfx.actionIndex,
                                  `♪ ${SFX_LABELS[sfx.sound]}`,
                                )
                              }
                              onClick={() => {
                                setAutoPlay(false);
                                setBeatIndex(entry.idx);
                                setActiveTab("beats");
                                jumpToSettingSection("curtain_sfx");
                              }}
                              title="点击跳转剧场音效；拖拽移动（Alt/Option 拖拽复制）；右键更多操作"
                            >
                              <span className="vt-nle-clip-body">
                                ♪ {SFX_LABELS[sfx.sound]}
                              </span>
                              {renderSubclipQuickActions(
                                entry.idx,
                                indexedSfx.actionIndex,
                                `♪ ${SFX_LABELS[sfx.sound]}`,
                              )}
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          className="vt-nle-empty-slot"
                          onClick={() => {
                            setAutoPlay(false);
                            setBeatIndex(entry.idx);
                            setActiveTab("beats");
                            jumpToSettingSection("curtain_sfx");
                          }}
                          title="点击添加幕布指令/音效，或从其他拍拖到此处"
                        >
                          —
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Silkscreen Context Menu for Timeline Sub-Clips (Copy Next / Copy All Following / Delete) */}
        {timelineContextMenu && (
          <div
            role="menu"
            aria-label="时间尺元素快捷菜单"
            className="vt-nle-context-menu"
            style={{
              left: `${timelineContextMenu.x}px`,
              top: `${timelineContextMenu.y}px`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="vt-nle-ctx-title">{timelineContextMenu.label}</div>
            <button
              type="button"
              role="menuitem"
              disabled={
                timelineContextMenu.fromBeatIdx >= currentSkit.beats.length - 1
              }
              onClick={() => {
                handleMoveOrCopyActionBetweenBeats(
                  timelineContextMenu.fromBeatIdx,
                  timelineContextMenu.actionIndex,
                  timelineContextMenu.fromBeatIdx + 1,
                  timelineContextMenu.label,
                  true,
                );
                setTimelineContextMenu(null);
              }}
            >
              ⧉ 复制到下一拍
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={
                timelineContextMenu.fromBeatIdx >= currentSkit.beats.length - 1
              }
              onClick={() => {
                handleCopyActionToFollowingBeats(
                  timelineContextMenu.fromBeatIdx,
                  timelineContextMenu.actionIndex,
                  timelineContextMenu.label,
                );
                setTimelineContextMenu(null);
              }}
            >
              » 延续复制到所有后续拍
            </button>
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                handleDeleteActionAtBeat(
                  timelineContextMenu.fromBeatIdx,
                  timelineContextMenu.actionIndex,
                  timelineContextMenu.label,
                );
                setTimelineContextMenu(null);
              }}
            >
              × 从本拍移除
            </button>
          </div>
        )}
      </section>
    </TabletopLightingProvider>
  );
}
