import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildMemorySeed,
  type CastMember,
  type DiceCardSpec,
  type PuppetSlot,
  type StageImpulseKind,
  type TheaterMemoryEntry,
  type TheaterMemorySeed,
  type TheaterScript,
} from "./ir.ts";
import { computeStageState, type PuppetOnStage } from "./stageReducer.ts";
import {
  bakePaperCutoutDataUrl,
  getPresetPuppetSvgDataUrl,
} from "./cutoutBaker.ts";
import {
  BACKDROP_LABELS,
  ComicPaperSticker,
  LayeredCardboardBackdrop,
} from "./StageArtwork.tsx";
import {
  StageAtmosphereLayer,
  THEATER_LIGHTING_META,
  THEATER_WEATHER_META,
  type OpenVeilBoardSceneBridge,
} from "./StageAtmosphereLayer.tsx";
import { playTheaterSfx } from "./theaterAudio.ts";
import type { BundleAsset } from "./zipBundle.ts";
import "./theater.css";

export interface TheaterStagePlayerProps {
  script: TheaterScript;
  assets?: Map<string, BundleAsset>;
  memorySeed?: TheaterMemorySeed;
  skitIndex: number;
  beatIndex: number;
  onSeek: (skitIndex: number, beatIndex: number) => void;
  autoPlay?: boolean;
  onAutoPlayChange?: (playing: boolean) => void;
  compact?: boolean;
  onClose?: () => void;
  liveImpulse?: StageImpulseKind;
  liveImpulseNonce?: number;
  sceneBridge?: OpenVeilBoardSceneBridge;
}

const SLOT_LEFT_PCT: Record<PuppetSlot, number> = {
  "far-left": 17,
  left: 30,
  center: 50,
  right: 70,
  "far-right": 83,
};

const BADGE_TEXT: Record<DiceCardSpec["badge"], string> = {
  crit: "大成功",
  success: "成功",
  fail: "失败",
  fumble: "大失败",
  neutral: "检定",
};

function searchMemoryEntries(
  seed: TheaterMemorySeed,
  query: string,
): TheaterMemoryEntry[] {
  const clean = query.trim().toLowerCase();
  if (!clean) {
    return seed.entries.slice(0, 4);
  }
  const tokens = clean.split(/[\s,，。？！?!]+/).filter(Boolean);
  const scored = seed.entries
    .map((entry) => {
      const haystack =
        `${entry.speakerName} ${entry.text} ${entry.skitTitle} ${entry.tags.join(" ")}`.toLowerCase();
      let score = 0;
      if (haystack.includes(clean)) score += 6;
      for (const token of tokens) {
        if (haystack.includes(token)) score += 2;
      }
      if (clean.includes("大失败") && entry.tags.includes("dice:fumble")) {
        score += 5;
      }
      if (clean.includes("大成功") && entry.tags.includes("dice:crit")) {
        score += 5;
      }
      if (clean.includes("暗骰") && entry.tags.includes("secret:gm_reveal")) {
        score += 5;
      }
      if (
        (clean.includes("场外") ||
          clean.includes("ooc") ||
          clean.includes("吐槽")) &&
        entry.layer === "ooc"
      ) {
        score += 4;
      }
      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 4).map((item) => item.entry);
}

function buildStorytellerReply(
  query: string,
  matches: TheaterMemoryEntry[],
): string {
  if (matches.length === 0) {
    return `“${query}”？翻遍了我这本发黄的剧场档案也没见着这茬——兴许是下一期才要踩的新坑吧。`;
  }
  const top = matches[0];
  if (top.tags.includes("dice:fumble")) {
    return `嘿，这事我记得门儿清！在《${top.skitTitle}》里，${top.speakerName} 可是实打实留了案底：“${top.text}”。点下面锚点我直接给你倒带！`;
  }
  if (top.tags.includes("secret:gm_reveal")) {
    return `嘘——这可是守秘人夹在剧本缝里的幕后彩蛋：“${top.text}”。要不要回放那一拍再瞧仔细点？`;
  }
  if (top.layer === "ooc") {
    return `哈哈，你是说那句场外名言吧？${top.speakerName} 当时拍着桌子喊：“${top.text}”。点下方卡片就能瞬间跳回去。`;
  }
  return `档案里记着呢——在《${top.skitTitle}》第 ${top.beatIndex + 1} 拍，${top.speakerName} 原话是：“${top.text}”。`;
}

function PuppetFigure({
  puppet,
  member,
  imageUrl,
  curtainSlammed,
  beatKey,
}: {
  puppet: PuppetOnStage;
  member: CastMember;
  imageUrl: string;
  curtainSlammed: boolean;
  beatKey: string;
}) {
  const leftPct = SLOT_LEFT_PCT[puppet.slot] ?? 50;
  const isFlipped = puppet.pose === "flip";
  const isPeekingOverCurtain = curtainSlammed && puppet.pose === "peek";

  const classes = [
    "vt-puppet-rig",
    `vt-enter-${puppet.enterStyle}`,
    `vt-pose-${puppet.pose}`,
    puppet.speaking ? "is-speaking" : "",
    puppet.dimmed ? "is-dimmed" : "",
    isPeekingOverCurtain ? "is-over-curtain" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={classes}
      style={{
        left: `${leftPct}%`,
        ["--puppet-accent" as string]: member.accentColor,
      }}
      data-cast-id={member.id}
      data-pose={puppet.pose}
    >
      {puppet.sticker && (
        <div
          className="vt-puppet-sticker-anchor"
          key={`${beatKey}-${puppet.sticker}`}
        >
          <ComicPaperSticker
            kind={puppet.sticker}
            label={puppet.stickerLabel}
          />
        </div>
      )}

      <div className="vt-puppet-pivot">
        <div
          className="vt-wooden-stick"
          style={
            member.stickTint
              ? { backgroundColor: member.stickTint }
              : undefined
          }
          aria-hidden="true"
        />
        <div
          className={`vt-puppet-card-3d ${isFlipped ? "is-flipped" : ""} ${
            puppet.facing === "left" ? "face-left" : "face-right"
          }`}
        >
          <div className="vt-puppet-face vt-puppet-front">
            <img
              src={imageUrl}
              alt={member.name}
              className="vt-puppet-img"
              draggable={false}
            />
          </div>
          <div className="vt-puppet-face vt-puppet-back" aria-hidden="true">
            <div className="vt-cardboard-back">
              <div className="vt-back-dowel" />
              <div className="vt-masking-tape vt-tape-top" />
              <div className="vt-masking-tape vt-tape-bottom" />
              <span className="vt-back-stamp">{member.name} · NO.01</span>
            </div>
          </div>
        </div>
        <div className="vt-puppet-name-tag">{member.name}</div>
      </div>
    </div>
  );
}

export function TheaterStagePlayer({
  script,
  assets,
  memorySeed,
  skitIndex,
  beatIndex,
  onSeek,
  autoPlay: controlledAutoPlay,
  onAutoPlayChange,
  compact = false,
  onClose,
  liveImpulse,
  liveImpulseNonce = 0,
  sceneBridge,
}: TheaterStagePlayerProps) {
  const [internalAutoPlay, setInternalAutoPlay] = useState(false);
  const [muted, setMuted] = useState(false);
  const [bakedUrls, setBakedUrls] = useState<Record<string, string>>({});
  const [qaOpen, setQaOpen] = useState(false);
  const [qaQuery, setQaQuery] = useState("");
  const [qaSubmitted, setQaSubmitted] = useState<string>("");
  const lastBeatKeyRef = useRef<string>("");
  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const [beatImpulseNonce, setBeatImpulseNonce] = useState(0);
  const [activeImpulse, setActiveImpulse] = useState<StageImpulseKind | undefined>(
    undefined,
  );

  const autoPlay = controlledAutoPlay ?? internalAutoPlay;
  const setAutoPlay = (next: boolean) => {
    if (onAutoPlayChange) onAutoPlayChange(next);
    else setInternalAutoPlay(next);
  };

  const castMap = useMemo(
    () => new Map(script.cast.map((member) => [member.id, member])),
    [script.cast],
  );
  const effectiveMemory = useMemo(
    () => memorySeed ?? buildMemorySeed(script),
    [memorySeed, script],
  );
  const snapshot = useMemo(
    () => computeStageState(script, skitIndex, beatIndex),
    [script, skitIndex, beatIndex],
  );

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];

    const bakeAll = async () => {
      const resolved: Record<string, string> = {};
      for (const member of script.cast) {
        const asset =
          member.portraitAsset && assets
            ? assets.get(member.portraitAsset)
            : undefined;
        if (asset) {
          const blob = new Blob([asset.bytes as unknown as BlobPart], {
            type: asset.mime,
          });
          const rawUrl = URL.createObjectURL(blob);
          objectUrls.push(rawUrl);
          try {
            resolved[member.id] = await bakePaperCutoutDataUrl(
              rawUrl,
              member.portraitStyle,
            );
          } catch {
            resolved[member.id] = rawUrl;
          }
        } else {
          resolved[member.id] = getPresetPuppetSvgDataUrl(member);
        }
      }
      if (!cancelled) {
        setBakedUrls(resolved);
      }
    };

    void bakeAll();
    return () => {
      cancelled = true;
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [script.cast, assets]);

  const beatKey = `${snapshot.skitIndex}:${snapshot.beatIndex}`;
  useEffect(() => {
    if (lastBeatKeyRef.current === beatKey) return;
    const isFirstMount = lastBeatKeyRef.current === "";
    lastBeatKeyRef.current = beatKey;
    if (isFirstMount) return;
    for (const sfx of snapshot.pendingSfx) {
      playTheaterSfx(sfx, muted);
    }
    if (snapshot.impulse) {
      setActiveImpulse(snapshot.impulse);
      setBeatImpulseNonce((prev) => prev + 1);
    }
  }, [beatKey, snapshot.pendingSfx, snapshot.impulse, muted]);

  useEffect(() => {
    if (!liveImpulse || liveImpulseNonce <= 0) return;
    setActiveImpulse(liveImpulse);
    setBeatImpulseNonce((prev) => prev + 1);
    if (liveImpulse === "thunder") playTheaterSfx("thunder", muted);
    else if (liveImpulse === "gust") playTheaterSfx("wind", muted);
    else playTheaterSfx("slam", muted);
  }, [liveImpulse, liveImpulseNonce, muted]);

  const goNext = () => {
    if (snapshot.beatIndex < snapshot.totalBeats - 1) {
      onSeek(snapshot.skitIndex, snapshot.beatIndex + 1);
      return;
    }
    if (snapshot.skitIndex < script.skits.length - 1) {
      onSeek(snapshot.skitIndex + 1, -1);
      return;
    }
    setAutoPlay(false);
  };

  const goPrev = () => {
    if (snapshot.beatIndex > -1) {
      onSeek(snapshot.skitIndex, snapshot.beatIndex - 1);
      return;
    }
    if (snapshot.skitIndex > 0) {
      const prevSkit = script.skits[snapshot.skitIndex - 1];
      onSeek(snapshot.skitIndex - 1, prevSkit.beats.length - 1);
    }
  };

  useEffect(() => {
    if (!autoPlay) return;
    const delay =
      snapshot.beatIndex < 0
        ? 2400
        : (snapshot.currentBeat?.autoAdvanceMs ?? 3600);
    const timer = window.setTimeout(() => {
      goNext();
    }, delay);
    return () => window.clearTimeout(timer);
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (event.key === " ") {
        event.preventDefault();
        setAutoPlay(!autoPlay);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const speaker = snapshot.currentBeat?.speakerId
    ? castMap.get(snapshot.currentBeat.speakerId)
    : undefined;
  const storytellerMember =
    castMap.get(script.storytellerId) ??
    script.cast.find((member) => member.role === "storyteller") ??
    script.cast[0];
  const storytellerImg =
    bakedUrls[storytellerMember.id] ??
    getPresetPuppetSvgDataUrl(storytellerMember);

  const qaMatches = useMemo(
    () => searchMemoryEntries(effectiveMemory, qaSubmitted || qaQuery),
    [effectiveMemory, qaSubmitted, qaQuery],
  );
  const qaReply = useMemo(
    () =>
      qaSubmitted
        ? buildStorytellerReply(qaSubmitted, qaMatches)
        : "想翻哪段团史名场面？问我「踹门」「大失败」「理智」或「暗骰」，我直接帮你倒带。",
    [qaSubmitted, qaMatches],
  );

  const curtainClass = `vt-curtains vt-curtain-${snapshot.curtain}`;
  const lightingLabel =
    THEATER_LIGHTING_META.find(
      (item) => item.id === snapshot.atmosphere.lightingPreset,
    )?.label ?? snapshot.atmosphere.lightingPreset;
  const weatherLabel =
    THEATER_WEATHER_META.find((item) => item.id === snapshot.atmosphere.weather)
      ?.label ?? snapshot.atmosphere.weather;

  return (
    <div className={`vt-player-shell ${compact ? "is-compact" : ""}`}>
      <div className="vt-player-header">
        <div className="vt-skit-tabs" role="tablist" aria-label="幕间短剧列表">
          {script.skits.map((skit, idx) => (
            <button
              key={skit.id}
              type="button"
              role="tab"
              aria-selected={idx === snapshot.skitIndex}
              className={`vt-skit-tab ${idx === snapshot.skitIndex ? "is-active" : ""}`}
              onClick={() => {
                setAutoPlay(false);
                onSeek(idx, -1);
              }}
            >
              <span className="vt-skit-tab-tag">{skit.chapterTag}</span>
              <span className="vt-skit-tab-title">{skit.title}</span>
            </button>
          ))}
        </div>
        <div className="vt-header-actions">
          <span className="vt-backdrop-pill">
            {BACKDROP_LABELS[snapshot.backdropId]} · {lightingLabel} · {weatherLabel}
          </span>
          <button
            type="button"
            className="vt-icon-btn"
            onClick={() => setMuted((prev) => !prev)}
            title={muted ? "开启剧场音效" : "静音剧场音效"}
          >
            {muted ? "静音" : "声效开"}
          </button>
          {onClose && (
            <button
              type="button"
              className="vt-icon-btn vt-close-btn"
              onClick={onClose}
            >
              收起剧场
            </button>
          )}
        </div>
      </div>

      <div className="vt-theater-stage-row">
        <div className="vt-proscenium-box">
          <div className="vt-proscenium-top">
            <div className="vt-brass-plaque">
              <span className="vt-plaque-dot" />
              <span className="vt-plaque-text">{script.title}</span>
              <span className="vt-plaque-dot" />
            </div>
          </div>

          <div
            ref={stageViewportRef}
            className={`vt-stage-viewport vt-weather-${snapshot.atmosphere.weather} vt-light-${snapshot.atmosphere.lightingPreset}`}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("button")) return;
              goNext();
            }}
          >
            <div className="vt-stage-camera">
              <LayeredCardboardBackdrop backdropId={snapshot.backdropId} />
              <div className="vt-paper-grain-veil" aria-hidden="true" />

              <div className="vt-puppets-layer">
                {snapshot.puppets.map((puppet) => {
                  const member = castMap.get(puppet.castId);
                  if (!member) return null;
                  const imageUrl =
                    bakedUrls[member.id] ?? getPresetPuppetSvgDataUrl(member);
                  return (
                    <PuppetFigure
                      key={member.id}
                      puppet={puppet}
                      member={member}
                      imageUrl={imageUrl}
                      curtainSlammed={snapshot.curtain === "slam"}
                      beatKey={beatKey}
                    />
                  );
                })}
              </div>

              <StageAtmosphereLayer
                atmosphere={snapshot.atmosphere}
                impulse={activeImpulse}
                impulseNonce={beatImpulseNonce}
                stageRef={stageViewportRef}
                sceneBridge={sceneBridge}
              />
            </div>

            {snapshot.activeDiceCards.length > 0 && (
              <div className="vt-dice-pit" key={`dice-${beatKey}`}>
                {snapshot.groupCheckTitle && (
                  <div className="vt-group-check-banner">
                    {snapshot.groupCheckTitle}
                  </div>
                )}
                <div className="vt-dice-cards-row">
                  {snapshot.activeDiceCards.map((card, idx) => {
                    const actor = castMap.get(card.actorId);
                    return (
                      <div
                        key={`${card.actorId}-${idx}`}
                        className={`vt-dice-stick-card vt-dice-${card.badge}`}
                        style={{ animationDelay: `${idx * 90}ms` }}
                      >
                        <div
                          className="vt-dice-mini-stick"
                          aria-hidden="true"
                        />
                        <div className="vt-dice-paper">
                          {card.hiddenSpoiler && (
                            <span className="vt-spoiler-ribbon">
                              幕后暗骰彩蛋
                            </span>
                          )}
                          <div className="vt-dice-meta">
                            <span>{actor?.name ?? card.actorId}</span>
                            <span>{card.notation}</span>
                          </div>
                          <div className="vt-dice-skill">{card.skill}</div>
                          <div className="vt-dice-total">{card.total}</div>
                          <div className={`vt-dice-seal vt-seal-${card.badge}`}>
                            {BADGE_TEXT[card.badge]}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {snapshot.oocNotes.length > 0 && (
              <div className="vt-ooc-rail" aria-label="场外吐槽便利贴">
                {snapshot.oocNotes.map((note, idx) => (
                  <div
                    key={note.id}
                    className="vt-ooc-note"
                    style={{
                      transform: `rotate(${idx % 2 === 0 ? -2.2 : 1.8}deg)`,
                    }}
                  >
                    <span className="vt-ooc-tape" aria-hidden="true" />
                    <strong>{note.author}</strong>
                    <span>{note.text}</span>
                  </div>
                ))}
              </div>
            )}

            <div className={curtainClass} aria-hidden="true">
              <div className="vt-curtain-panel vt-curtain-left">
                <div className="vt-curtain-velvet-weave" />
                <div className="vt-curtain-pleats" />
                <div className="vt-curtain-gold-trim" />
              </div>
              <div className="vt-curtain-panel vt-curtain-right">
                <div className="vt-curtain-velvet-weave" />
                <div className="vt-curtain-pleats" />
                <div className="vt-curtain-gold-trim" />
              </div>
              <div className="vt-curtain-brass-rod" />
              <div className="vt-curtain-valance" />
            </div>

            {snapshot.titleCardVisible && (
              <div className="vt-title-card-overlay">
                <div className="vt-title-card-paper">
                  <div className="vt-title-chapter-stamp">
                    {snapshot.skit.chapterTag}
                  </div>
                  <h2 className="vt-title-heading">{snapshot.skit.title}</h2>
                  {snapshot.skit.subtitle && (
                    <p className="vt-title-sub">{snapshot.skit.subtitle}</p>
                  )}
                  {snapshot.skit.campaignDate && (
                    <div className="vt-title-date">
                      档案日期 · {snapshot.skit.campaignDate}
                    </div>
                  )}
                  <button
                    type="button"
                    className="vt-pull-curtain-btn"
                    onClick={() => {
                      playTheaterSfx("curtain", muted);
                      onSeek(snapshot.skitIndex, 0);
                    }}
                  >
                    拉开红幕布 · 启幕
                  </button>
                </div>
              </div>
            )}

            <div className="vt-stage-apron" aria-hidden="true">
              <div className="vt-footlight" />
              <div className="vt-footlight" />
              <div className="vt-footlight" />
              <div className="vt-footlight" />
              <div className="vt-footlight" />
            </div>
          </div>

          <div className="vt-dialogue-plaque">
            <div className="vt-dialogue-head">
              {snapshot.titleCardVisible ? (
                <span className="vt-speaker-badge vt-badge-narration">
                  幕间标题卡
                </span>
              ) : speaker ? (
                <span
                  className="vt-speaker-badge"
                  style={{ backgroundColor: speaker.accentColor }}
                >
                  {speaker.name}
                  {speaker.title ? ` · ${speaker.title}` : ""}
                </span>
              ) : (
                <span className="vt-speaker-badge vt-badge-narration">
                  舞台旁白
                </span>
              )}

              {snapshot.currentBeat?.layer === "ooc" && (
                <span className="vt-layer-chip vt-chip-ooc">场外吐槽 OOC</span>
              )}
              {snapshot.currentBeat?.sourceRef?.timestamp && (
                <span className="vt-source-chip">
                  原话时间 {snapshot.currentBeat.sourceRef.timestamp}
                </span>
              )}
              <span className="vt-beat-counter">
                {snapshot.beatIndex < 0
                  ? "标题卡"
                  : `第 ${snapshot.beatIndex + 1} / ${snapshot.totalBeats} 拍`}
              </span>
            </div>
            <p className="vt-dialogue-text">
              {snapshot.titleCardVisible
                ? snapshot.skit.introAside || "点击舞台或按右方向键拉开红幕布。"
                : snapshot.currentBeat?.text || "（舞台演出中）"}
            </p>
          </div>

          <div className="vt-transport-bar">
            <div className="vt-transport-buttons">
              <button
                type="button"
                className="vt-ctrl-btn"
                onClick={() => {
                  setAutoPlay(false);
                  goPrev();
                }}
                disabled={snapshot.skitIndex === 0 && snapshot.beatIndex <= -1}
              >
                ← 上一拍
              </button>
              <button
                type="button"
                className={`vt-ctrl-btn vt-ctrl-primary ${autoPlay ? "is-playing" : ""}`}
                onClick={() => setAutoPlay(!autoPlay)}
              >
                {autoPlay ? "暂停自动演" : "自动放映"}
              </button>
              <button
                type="button"
                className="vt-ctrl-btn"
                onClick={() => {
                  setAutoPlay(false);
                  goNext();
                }}
              >
                下一拍 →
              </button>
            </div>

            <div className="vt-beat-dots" role="group" aria-label="节拍进度">
              <button
                type="button"
                className={`vt-beat-dot vt-dot-title ${
                  snapshot.beatIndex === -1 ? "is-current" : ""
                }`}
                title="标题卡"
                onClick={() => {
                  setAutoPlay(false);
                  onSeek(snapshot.skitIndex, -1);
                }}
              />
              {snapshot.skit.beats.map((beat, idx) => (
                <button
                  key={beat.id}
                  type="button"
                  className={`vt-beat-dot ${
                    idx === snapshot.beatIndex
                      ? "is-current"
                      : idx < snapshot.beatIndex
                        ? "is-past"
                        : ""
                  }`}
                  title={`第 ${idx + 1} 拍：${beat.text?.slice(0, 20) ?? "舞台动作"}`}
                  onClick={() => {
                    setAutoPlay(false);
                    onSeek(snapshot.skitIndex, idx);
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        <aside
          className={`vt-storyteller-booth ${snapshot.storyteller.active ? "is-speaking" : ""}`}
          aria-label="幕边说书人包厢"
        >
          <div className="vt-booth-lamp" aria-hidden="true" />
          <div className="vt-booth-label">
            幕边说书人 · {storytellerMember.name}
          </div>

          {snapshot.storyteller.active && !qaOpen && (
            <div className="vt-storyteller-bubble">
              {snapshot.storyteller.text}
            </div>
          )}

          <button
            type="button"
            className="vt-storyteller-puppet-btn"
            onClick={() => {
              setAutoPlay(false);
              setQaOpen((prev) => !prev);
            }}
            title="点击暂停，向说书人打听往期名场面"
          >
            <div className="vt-storyteller-stick" aria-hidden="true" />
            <img
              src={storytellerImg}
              alt={storytellerMember.name}
              className="vt-storyteller-img"
              draggable={false}
            />
            <span className="vt-booth-cta">
              {qaOpen ? "收起围炉" : "点我围炉问答"}
            </span>
          </button>

          {qaOpen && (
            <div className="vt-storyteller-qa">
              <div className="vt-qa-head">
                <span>围炉记忆检索</span>
                <span className="vt-qa-badge">Hindsight Seed 就绪</span>
              </div>
              <p className="vt-qa-reply">{qaReply}</p>
              <div className="vt-qa-chips">
                {["踹门", "大失败", "理智", "暗骰", "场外"].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className="vt-qa-chip"
                    onClick={() => {
                      setQaQuery(chip);
                      setQaSubmitted(chip);
                    }}
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <form
                className="vt-qa-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  setQaSubmitted(qaQuery.trim());
                }}
              >
                <input
                  type="text"
                  value={qaQuery}
                  onChange={(event) => setQaQuery(event.target.value)}
                  placeholder="问一句：上次谁踹门大失败？"
                />
                <button type="submit">打听</button>
              </form>
              <div className="vt-qa-anchors">
                {qaMatches.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="vt-qa-anchor-btn"
                    onClick={() => {
                      setAutoPlay(false);
                      onSeek(entry.skitIndex, entry.beatIndex);
                    }}
                  >
                    <span className="vt-anchor-meta">
                      {entry.skitTitle} · 第 {entry.beatIndex + 1} 拍 ·{" "}
                      {entry.speakerName}
                    </span>
                    <span className="vt-anchor-snippet">{entry.text}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
