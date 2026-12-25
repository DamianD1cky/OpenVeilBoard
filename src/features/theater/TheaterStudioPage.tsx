import { useEffect, useMemo, useRef, useState } from "react";
import {
  BACKDROP_IDS,
  buildMemorySeed,
  CURTAIN_STATES,
  defaultAtmosphereForBackdrop,
  PUPPET_POSES,
  STICKER_KINDS,
  type BackdropId,
  type CurtainState,
  type GoboPatternId,
  type LightingPresetId,
  type PuppetPose,
  type StageAction,
  type StageImpulseKind,
  type StickerKind,
  type TheaterMemorySeed,
  type TheaterScript,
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
import { TheaterStagePlayer } from "./TheaterStagePlayer.tsx";
import { BACKDROP_LABELS } from "./StageArtwork.tsx";
import {
  THEATER_GOBO_META,
  THEATER_LIGHTING_META,
  THEATER_WEATHER_META,
} from "./StageAtmosphereLayer.tsx";
import "./theaterStudio.css";

const POSE_LABELS: Record<PuppetPose, string> = {
  idle: "待机",
  talk: "说话轻晃",
  bounce: "开心弹跳",
  shake: "慌张抖动",
  flip: "180°翻面",
  lean: "前倾凑近",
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
  open: "拉开红幕",
  closed: "合拢幕布",
  slam: "哐当急落",
  peek: "微留缝隙",
};

const TABLE_MATS = [
  { id: "baize", label: "绿呢台面" },
  { id: "walnut", label: "胡桃木台" },
  { id: "slate", label: "石板暗台" },
] as const;
type TableMatId = (typeof TABLE_MATS)[number]["id"];

const SAMPLE_LOG_SNIPPET = `/灯光 阴雨天窗
/天气 下雨
[21:30:02] 林雾 [闪光]：放心，这次我用开锁器，绝对不踹门！
[21:30:14] 苏澄 [流汗]：你手里拿的明明是撬棍……
/天气 暴雨惊雷
[21:30:26] 林雾：看好了！「开锁」1d100 = 98 大失败！
[21:30:35] 林雾 [翻面]：（场外吐槽：撬棍怎么也断了啊！！）
/说书人：看来灰雾港的铁门与林侦探之间，存在某种不可调和的因果律。
/落幕 哐当`;

type StudioTab = "beats" | "atmosphere" | "cast" | "import";

export interface TheaterStudioPageProps {
  initialMode?: "studio" | "player";
}

export default function TheaterStudioPage({
  initialMode = "studio",
}: TheaterStudioPageProps) {
  const [script, setScript] = useState<TheaterScript>(() =>
    createDemoTheaterScript(),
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
  const [viewMode, setViewMode] = useState<"studio" | "player">(initialMode);
  const [activeTab, setActiveTab] = useState<StudioTab>("beats");
  const [tableMat, setTableMat] = useState<TableMatId>("baize");
  const [atmosphereScope, setAtmosphereScope] = useState<"skit" | "beat">(
    "beat",
  );
  const [liveImpulse, setLiveImpulse] = useState<StageImpulseKind | undefined>(
    undefined,
  );
  const [liveImpulseNonce, setLiveImpulseNonce] = useState(0);
  const [rawLogText, setRawLogText] = useState(SAMPLE_LOG_SNIPPET);
  const [importTitle, setImportTitle] = useState("撬棍的悲歌 · 幕间番外");
  const [statusMessage, setStatusMessage] = useState<string>(
    "已载入示例剧场 · 支持与 OpenVeilBoard 光影风雨同步并导出 .veilplay.zip",
  );
  const [busyZip, setBusyZip] = useState(false);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const prev = document.title;
    document.title =
      viewMode === "player"
        ? "VeilPlay · 纸偶剧场放映厅"
        : "VeilPlay · 纸偶幕间剧场引擎";
    return () => {
      document.title = prev;
    };
  }, [viewMode]);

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

  const applyAtmospherePatch = (patch: {
    lightingPreset?: LightingPresetId;
    goboPattern?: GoboPatternId;
    weather?: WeatherEffectId;
    intensity?: number;
  }) => {
    const applyToBeat = atmosphereScope === "beat" && beatIndex >= 0;
    if (applyToBeat) {
      updateCurrentBeat((beat) => {
        const existing = beat.actions.find(
          (a): a is Extract<StageAction, { type: "atmosphere" }> =>
            a.type === "atmosphere",
        );
        const filtered: StageAction[] = beat.actions.filter(
          (a) => a.type !== "atmosphere",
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
        });
        return { ...beat, actions: filtered };
      });
      setStatusMessage(`已更新第 ${beatIndex + 1} 拍的光影与天气指令`);
      return;
    }

    updateCurrentSkit((skit) => {
      const base =
        skit.atmosphere ?? defaultAtmosphereForBackdrop(skit.backdropId);
      return {
        ...skit,
        atmosphere: {
          lightingPreset: patch.lightingPreset ?? base.lightingPreset,
          goboPattern: patch.goboPattern ?? base.goboPattern,
          weather: patch.weather ?? base.weather,
          intensity: patch.intensity ?? base.intensity,
        },
      };
    });
    setStatusMessage(`已更新本幕《${currentSkit.title}》的基础光影与天气`);
  };

  const triggerStageImpulse = (kind: StageImpulseKind, saveToBeat: boolean) => {
    setLiveImpulse(kind);
    setLiveImpulseNonce((n) => n + 1);
    if (saveToBeat && beatIndex >= 0) {
      setBeatActionByType((action) => action.type === "impulse", {
        type: "impulse",
        kind,
      });
      setStatusMessage(`已将突发物理效果写入第 ${beatIndex + 1} 拍`);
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
        `已导出 ${link.download}（${kb} KB，含光影天气脚本 + memory_seed.json + ${assets.size} 份立绘素材）`,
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
        `已导入剧场包《${loaded.manifest.title}》（${loaded.manifest.skitCount} 支短剧 / ${loaded.manifest.beatCount} 拍 / ${loaded.assets.size} 份素材）`,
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
      setScript((prev) => ({
        ...prev,
        cast: prev.cast.map((member) =>
          member.id === castId
            ? { ...member, portraitAsset: assetPath }
            : member,
        ),
      }));
      setStatusMessage(`已烘焙白边剪纸立绘并装入剧场包：${assetPath}`);
    } catch (error) {
      setStatusMessage(
        `上传立绘失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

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
      `已从 Log 生成《${generated.title}》（${generated.skits[0].beats.length} 拍），可即时试演或导出 .veilplay.zip`,
    );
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
        speakerId: firstPc.id,
        text: "在这里输入新的角色原话或舞台吐槽……",
        layer: "ic",
        autoAdvanceMs: 3600,
        actions: [{ type: "pose", castId: firstPc.id, pose: "talk" }],
      });
      return { ...skit, beats: nextBeats };
    });
    setBeatIndex(insertIdx);
  };

  const activeSpeakerId = currentBeat?.speakerId;
  const activeCurtainAction = currentBeat?.actions.find(
    (a): a is Extract<StageAction, { type: "curtain" }> => a.type === "curtain",
  );
  const activePoseAction = activeSpeakerId
    ? currentBeat?.actions.find(
        (a): a is Extract<StageAction, { type: "pose" }> =>
          a.type === "pose" && a.castId === activeSpeakerId,
      )
    : undefined;
  const activeStickerAction = activeSpeakerId
    ? currentBeat?.actions.find(
        (a): a is Extract<StageAction, { type: "sticker" }> =>
          a.type === "sticker" && a.castId === activeSpeakerId,
      )
    : undefined;

  return (
    <div className={`vts-page vts-mat-${tableMat}`}>
      {/* Ambient tabletop gobo shadow & desk lamp falloff matching OpenVeilBoard */}
      <div className="vts-tabletop-gobo" aria-hidden="true" />
      <div className="vts-tabletop-vignette" aria-hidden="true" />

      <header className="vts-topbar">
        <div className="vts-brand">
          <span className="vts-brand-seal">VEILPLAY</span>
          <div className="vts-brand-copy">
            <h1 className="vts-brand-title">纸偶幕间剧场引擎</h1>
            <p className="vts-brand-sub">
              OPENVEILBOARD // 实体光影风雨联动 · 导出 .veilplay.zip 即可入盒放映
            </p>
          </div>
        </div>

        <div className="vts-toolbar-actions">
          <div className="vts-segmented" role="group" aria-label="台面材质">
            {TABLE_MATS.map((mat) => (
              <button
                key={mat.id}
                type="button"
                className={tableMat === mat.id ? "is-active" : ""}
                onClick={() => setTableMat(mat.id)}
              >
                {mat.label}
              </button>
            ))}
          </div>

          <div className="vts-segmented" role="group" aria-label="视图模式">
            <button
              type="button"
              className={viewMode === "studio" ? "is-active" : ""}
              onClick={() => setViewMode("studio")}
            >
              导演台
            </button>
            <button
              type="button"
              className={viewMode === "player" ? "is-active" : ""}
              onClick={() => setViewMode("player")}
            >
              纯放映
            </button>
          </div>

          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,.veilplay.zip,application/zip"
            className="vts-hidden-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleImportZipFile(file);
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="vts-btn"
            disabled={busyZip}
            onClick={() => zipInputRef.current?.click()}
          >
            导入 .zip
          </button>
          <button
            type="button"
            className="vts-btn vts-btn-primary"
            disabled={busyZip}
            onClick={() => void handleExportZip()}
          >
            导出 .veilplay.zip
          </button>
          <button
            type="button"
            className="vts-btn"
            onClick={() => {
              setAutoPlay(false);
              setScript(createDemoTheaterScript());
              setAssets(new Map());
              setMemorySeed(undefined);
              setSkitIndex(0);
              setBeatIndex(-1);
              setStatusMessage(
                "已重置回内置示例剧场《灰雾港档案 · 幕间番外剧场》",
              );
            }}
          >
            重置示例
          </button>
          <a className="vts-btn vts-btn-link" href="/">
            ← 返回线索板
          </a>
        </div>
      </header>

      <div className="vts-status-strip">
        <span className="vts-status-dot" />
        <span className="vts-status-msg">{statusMessage}</span>
        <span className="vts-status-hint">
          快捷键：← / → 切换节拍 · Space 自动放映
        </span>
      </div>

      <main
        className={`vts-workspace ${viewMode === "player" ? "is-player-only" : ""}`}
      >
        <section className="vts-stage-column">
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
            liveImpulse={liveImpulse}
            liveImpulseNonce={liveImpulseNonce}
          />
        </section>

        {viewMode === "studio" && (
          <aside className="vts-director-desk" aria-label="导演档案夹">
            <div className="vts-desk-header">
              <span className="vts-desk-code">DOSSIER // DIRECTOR FOLIO</span>
              <span className="vts-desk-stamp">可实时改拍</span>
            </div>

            <div className="vts-desk-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "beats"}
                className={activeTab === "beats" ? "is-active" : ""}
                onClick={() => setActiveTab("beats")}
              >
                节拍调度
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "atmosphere"}
                className={activeTab === "atmosphere" ? "is-active" : ""}
                onClick={() => setActiveTab("atmosphere")}
              >
                光影风雨
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "cast"}
                className={activeTab === "cast" ? "is-active" : ""}
                onClick={() => setActiveTab("cast")}
              >
                卡司剪纸
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "import"}
                className={activeTab === "import" ? "is-active" : ""}
                onClick={() => setActiveTab("import")}
              >
                导入 Log
              </button>
            </div>

            {activeTab === "beats" && (
              <div className="vts-desk-panel">
                <div className="vts-field-row">
                  <label htmlFor="vts-backdrop-select">纸板景片</label>
                  <select
                    id="vts-backdrop-select"
                    value={currentSkit.backdropId}
                    onChange={(event) => {
                      const nextBackdrop = event.target.value as BackdropId;
                      updateCurrentSkit((skit) => ({
                        ...skit,
                        backdropId: nextBackdrop,
                      }));
                    }}
                  >
                    {BACKDROP_IDS.map((id) => (
                      <option key={id} value={id}>
                        {BACKDROP_LABELS[id]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="vts-beat-list-head">
                  <span>剧本节拍流（点击跳拍）</span>
                  <button
                    type="button"
                    className="vts-mini-btn"
                    onClick={handleAddBeat}
                  >
                    + 加一拍
                  </button>
                </div>

                <div className="vts-beat-list">
                  <button
                    type="button"
                    className={`vts-beat-item ${beatIndex === -1 ? "is-selected" : ""}`}
                    onClick={() => {
                      setAutoPlay(false);
                      setBeatIndex(-1);
                    }}
                  >
                    <span className="vts-beat-num">标题卡</span>
                    <span className="vts-beat-preview">
                      {currentSkit.chapterTag} · {currentSkit.title}
                    </span>
                  </button>
                  {currentSkit.beats.map((beat, idx) => {
                    const speaker = script.cast.find(
                      (item) => item.id === beat.speakerId,
                    );
                    const hasFx = beat.actions.some(
                      (a) => a.type === "atmosphere" || a.type === "impulse",
                    );
                    return (
                      <button
                        key={beat.id}
                        type="button"
                        className={`vts-beat-item ${idx === beatIndex ? "is-selected" : ""}`}
                        onClick={() => {
                          setAutoPlay(false);
                          setBeatIndex(idx);
                        }}
                      >
                        <span className="vts-beat-num">#{idx + 1}</span>
                        <span
                          className="vts-beat-speaker"
                          style={{
                            color: speaker?.accentColor ?? "#47534a",
                          }}
                        >
                          {speaker?.name ?? "旁白"}
                        </span>
                        <span className="vts-beat-preview">
                          {beat.text || "（纯舞台动作）"}
                        </span>
                        {hasFx && <span className="vts-fx-dot" title="含光影/天气变化" />}
                      </button>
                    );
                  })}
                </div>

                {currentBeat ? (
                  <div className="vts-beat-inspector">
                    <div className="vts-inspector-title">
                      编辑第 {beatIndex + 1} 拍台词与动作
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

                    <div className="vts-chip-section">
                      <span className="vts-chip-label">红天鹅绒幕布</span>
                      <div className="vts-chip-grid">
                        {CURTAIN_STATES.map((state) => (
                          <button
                            key={state}
                            type="button"
                            className={`vts-action-chip ${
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

                    {activeSpeakerId && (
                      <>
                        <div className="vts-chip-section">
                          <span className="vts-chip-label">
                            发言人木棍动作
                          </span>
                          <div className="vts-chip-grid">
                            {PUPPET_POSES.map((pose) => (
                              <button
                                key={pose}
                                type="button"
                                className={`vts-action-chip ${
                                  activePoseAction?.pose === pose
                                    ? "is-active"
                                    : ""
                                }`}
                                onClick={() =>
                                  setBeatActionByType(
                                    (action) =>
                                      action.type === "pose" &&
                                      action.castId === activeSpeakerId,
                                    {
                                      type: "pose",
                                      castId: activeSpeakerId,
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

                        <div className="vts-chip-section">
                          <span className="vts-chip-label">
                            白边漫画贴纸
                          </span>
                          <div className="vts-chip-grid">
                            {STICKER_KINDS.map((sticker) => (
                              <button
                                key={sticker}
                                type="button"
                                className={`vts-action-chip ${
                                  activeStickerAction?.sticker === sticker
                                    ? "is-active"
                                    : ""
                                }`}
                                onClick={() =>
                                  setBeatActionByType(
                                    (action) =>
                                      action.type === "sticker" &&
                                      action.castId === activeSpeakerId,
                                    {
                                      type: "sticker",
                                      castId: activeSpeakerId,
                                      sticker,
                                    },
                                  )
                                }
                              >
                                {STICKER_LABELS[sticker]}
                              </button>
                            ))}
                            <button
                              type="button"
                              className="vts-action-chip vts-chip-clear"
                              onClick={() =>
                                setBeatActionByType(
                                  (action) =>
                                    action.type === "sticker" &&
                                    action.castId === activeSpeakerId,
                                  null,
                                )
                              }
                            >
                              清除
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="vts-empty-hint">
                    当前停留在标题卡。点击上方任意一拍（#1～#{currentSkit.beats.length}）即可实时调度台词、木棍动作、贴纸与红幕布，或切到「光影风雨」调整整幕气候。
                  </div>
                )}
              </div>
            )}

            {activeTab === "atmosphere" && (
              <div className="vts-desk-panel vts-atmo-panel">
                <div className="vts-scope-bar">
                  <button
                    type="button"
                    className={
                      atmosphereScope === "beat" && beatIndex >= 0
                        ? "is-active"
                        : ""
                    }
                    disabled={beatIndex < 0}
                    onClick={() => setAtmosphereScope("beat")}
                  >
                    {beatIndex >= 0
                      ? `写入第 ${beatIndex + 1} 拍`
                      : "请先选定节拍"}
                  </button>
                  <button
                    type="button"
                    className={
                      atmosphereScope === "skit" || beatIndex < 0
                        ? "is-active"
                        : ""
                    }
                    onClick={() => setAtmosphereScope("skit")}
                  >
                    整幕基础气候
                  </button>
                </div>

                <div className="vts-section-block">
                  <div className="vts-section-title">
                    OpenVeilBoard 台面主光
                  </div>
                  <div className="vts-swatch-grid">
                    {THEATER_LIGHTING_META.map((preset) => {
                      const active =
                        currentSnapshot.atmosphere.lightingPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`vts-swatch-card ${active ? "is-active" : ""}`}
                          onClick={() =>
                            applyAtmospherePatch({
                              lightingPreset: preset.id,
                              goboPattern: preset.state.goboPattern,
                            })
                          }
                        >
                          <span className="vts-swatches" aria-hidden="true">
                            <i style={{ background: preset.swatches[0] }} />
                            <i style={{ background: preset.swatches[1] }} />
                          </span>
                          <span className="vts-swatch-meta">
                            <strong>{preset.label}</strong>
                            <small>{preset.subtitle}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="vts-section-block">
                  <div className="vts-section-title">光影投影 (Gobo)</div>
                  <div className="vts-chip-grid">
                    {THEATER_GOBO_META.map((gobo) => (
                      <button
                        key={gobo.id}
                        type="button"
                        className={`vts-action-chip ${
                          currentSnapshot.atmosphere.goboPattern === gobo.id
                            ? "is-active"
                            : ""
                        }`}
                        title={gobo.hint}
                        onClick={() =>
                          applyAtmospherePatch({ goboPattern: gobo.id })
                        }
                      >
                        {gobo.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="vts-section-block">
                  <div className="vts-section-title">
                    风雨与桌面物理动效
                  </div>
                  <div className="vts-swatch-grid">
                    {THEATER_WEATHER_META.map((fx) => {
                      const active =
                        currentSnapshot.atmosphere.weather === fx.id;
                      return (
                        <button
                          key={fx.id}
                          type="button"
                          className={`vts-swatch-card ${active ? "is-active" : ""}`}
                          onClick={() =>
                            applyAtmospherePatch({ weather: fx.id })
                          }
                        >
                          <span className="vts-swatches" aria-hidden="true">
                            <i style={{ background: fx.swatches[0] }} />
                            <i style={{ background: fx.swatches[1] }} />
                          </span>
                          <span className="vts-swatch-meta">
                            <strong>{fx.label}</strong>
                            <small>{fx.subtitle}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="vts-field-row">
                  <label htmlFor="vts-fx-intensity">
                    动效强度 ({Math.round(currentSnapshot.atmosphere.intensity * 100)}%)
                  </label>
                  <input
                    id="vts-fx-intensity"
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={currentSnapshot.atmosphere.intensity}
                    onChange={(event) =>
                      applyAtmospherePatch({
                        intensity: Number(event.target.value),
                      })
                    }
                  />
                </div>

                <div className="vts-section-block">
                  <div className="vts-section-title">
                    即时触发突发效果（支持写入当前拍）
                  </div>
                  <div className="vts-impulse-row">
                    <button
                      type="button"
                      className="vts-mini-btn"
                      onClick={() =>
                        triggerStageImpulse("thunder", beatIndex >= 0)
                      }
                    >
                      惊雷闪光
                    </button>
                    <button
                      type="button"
                      className="vts-mini-btn"
                      onClick={() =>
                        triggerStageImpulse("gust", beatIndex >= 0)
                      }
                    >
                      穿堂一阵风
                    </button>
                    <button
                      type="button"
                      className="vts-mini-btn"
                      onClick={() =>
                        triggerStageImpulse("tremor", beatIndex >= 0)
                      }
                    >
                      桌面顿震
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "cast" && (
              <div className="vts-desk-panel">
                <p className="vts-panel-desc">
                  上传角色立绘或头像，引擎会实时烘焙<strong>手剪白边纸偶</strong>或<strong>撕边拍立得</strong>，并打入导出的 <code>.veilplay.zip</code>。
                </p>
                <div className="vts-cast-list">
                  {script.cast.map((member) => (
                    <div key={member.id} className="vts-cast-card">
                      <div className="vts-cast-head">
                        <span
                          className="vts-cast-dot"
                          style={{ backgroundColor: member.accentColor }}
                        />
                        <strong>{member.name}</strong>
                        <span className="vts-cast-role">{member.role}</span>
                      </div>
                      <div className="vts-cast-controls">
                        <button
                          type="button"
                          className={`vts-mini-btn ${
                            member.portraitStyle === "cutout" ? "is-active" : ""
                          }`}
                          onClick={() =>
                            setScript((prev) => ({
                              ...prev,
                              cast: prev.cast.map((item) =>
                                item.id === member.id
                                  ? { ...item, portraitStyle: "cutout" }
                                  : item,
                              ),
                            }))
                          }
                        >
                          轮廓白边剪纸
                        </button>
                        <button
                          type="button"
                          className={`vts-mini-btn ${
                            member.portraitStyle === "polaroid"
                              ? "is-active"
                              : ""
                          }`}
                          onClick={() =>
                            setScript((prev) => ({
                              ...prev,
                              cast: prev.cast.map((item) =>
                                item.id === member.id
                                  ? { ...item, portraitStyle: "polaroid" }
                                  : item,
                              ),
                            }))
                          }
                        >
                          撕边写真贴纸
                        </button>
                        <label className="vts-upload-label">
                          上传立绘
                          <input
                            type="file"
                            accept="image/png,image/webp,image/jpeg"
                            className="vts-hidden-input"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file)
                                void handleUploadPortrait(member.id, file);
                              event.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "import" && (
              <div className="vts-desk-panel">
                <p className="vts-panel-desc">
                  粘贴跑团聊天 Log 或简易剧本。支持 <code>/灯光 月夜</code>、<code>/天气 暴雨</code>、<code>[时间] 角色 [动作/贴纸]：台词</code>、<code>1d100=99 大失败</code>、<code>/说书人：…</code>、<code>/落幕 哐当</code>。
                </p>
                <div className="vts-field-row">
                  <label htmlFor="vts-import-title">短剧标题</label>
                  <input
                    id="vts-import-title"
                    type="text"
                    value={importTitle}
                    onChange={(event) => setImportTitle(event.target.value)}
                  />
                </div>
                <textarea
                  className="vts-log-textarea"
                  rows={10}
                  value={rawLogText}
                  onChange={(event) => setRawLogText(event.target.value)}
                />
                <button
                  type="button"
                  className="vts-btn vts-btn-primary vts-full-btn"
                  onClick={handleImportRawLog}
                >
                  解析并排演上台
                </button>
              </div>
            )}
          </aside>
        )}
      </main>
    </div>
  );
}
