import { useRef, useState, useSyncExternalStore } from "react";
import type { BoardStore } from "../domain/boardStore";
import { errorText } from "../domain/boardStore";
import {
  MAX_CUSTOM_MUSIC_TRACKS,
  cleanTrackTitle,
  formatAudioSize,
  resolveActiveTrackLabel,
  validateExternalAudioUrl,
  type CustomMusicTrack,
  type RoomMusicConfig,
} from "../features/audio/roomMusic";
import {
  getAudioPreferences,
  getAudioServerSnapshot,
  setAudioPreferences,
  subscribeAudioPreferences,
} from "../features/audio/audioPreferences.js";
import {
  applyAudioPreferences,
  playSound,
  unlockAudio,
} from "../features/audio/audioEngine.js";
import type { IndentRect } from "./PaperDialog";
import { TrayOverlay } from "./TrayOverlay";

export function MusicDialog({
  store,
  role,
  actorName,
  onClose,
  indentRect = null,
  exiting = false,
}: {
  store: BoardStore;
  role: "gm" | "player" | "observer";
  actorName: string;
  onClose: () => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
}) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const prefs = useSyncExternalStore(
    subscribeAudioPreferences,
    getAudioPreferences,
    getAudioServerSnapshot,
  );
  const music: RoomMusicConfig = snapshot.music;
  const isGm = role === "gm";

  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [statusError, setStatusError] = useState("");
  const [externalUrlInput, setExternalUrlInput] = useState("");
  const [externalTitleInput, setExternalTitleInput] = useState("");
  const [showExternalForm, setShowExternalForm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTitle = resolveActiveTrackLabel(music);
  const localMuted = !prefs.enabled || prefs.musicVolume <= 0.001;

  const updateLocalAudio = (
    patch: Partial<{
      enabled: boolean;
      musicVolume: number;
      sfxVolume: number;
    }>,
  ) => {
    const next = { ...prefs, ...patch };
    setAudioPreferences(next);
    applyAudioPreferences(next);
    if (next.enabled) {
      unlockAudio();
    }
  };

  const commitMusic = async (next: RoomMusicConfig) => {
    setBusy(true);
    setStatusError("");
    try {
      unlockAudio();
      await store.music(next);
      playSound("ui.select", { volume: 0.45 });
    } catch (cause) {
      setStatusError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectTrack = (trackId: string) => {
    if (!isGm || busy) return;
    if (music.activeTrackId === trackId) {
      void commitMusic({ ...music, playing: !music.playing });
      return;
    }
    void commitMusic({
      ...music,
      activeTrackId: trackId,
      playing: true,
    });
  };

  const handleToggleRoomPlay = () => {
    if (!isGm || busy || !music.activeTrackId) return;
    const nextPlaying = !music.playing;
    void commitMusic({
      ...music,
      playing: nextPlaying,
    });
  };

  const handleToggleLoop = () => {
    if (!isGm || busy) return;
    void commitMusic({ ...music, loop: !music.loop });
  };

  const handleUploadFiles = async (files: FileList | File[]) => {
    if (!isGm || uploading || busy) return;
    const list = Array.from(files);
    if (!list.length) return;
    if (!store.repository.uploadAudio) {
      setStatusError("当前环境不支持上传音频。");
      return;
    }
    const remaining = MAX_CUSTOM_MUSIC_TRACKS - music.tracks.length;
    if (remaining <= 0) {
      setStatusError(`每个房间最多保存 ${MAX_CUSTOM_MUSIC_TRACKS} 首自定义曲目，请先删除旧曲目。`);
      return;
    }
    const toUpload = list.slice(0, remaining);
    setUploading(true);
    setStatusError("");
    try {
      unlockAudio();
      const uploadedTracks: CustomMusicTrack[] = [];
      for (const file of toUpload) {
        const uploaded = await store.repository.uploadAudio(file);
        uploadedTracks.push({
          id: `custom-${crypto.randomUUID()}`,
          name: cleanTrackTitle(file.name),
          path: uploaded.path,
          url: uploaded.url,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          uploadedBy: actorName || "GM",
          uploadedAt: new Date().toISOString(),
        });
      }
      const latest = store.getSnapshot().music;
      const nextTracks = [...latest.tracks, ...uploadedTracks].slice(
        0,
        MAX_CUSTOM_MUSIC_TRACKS,
      );
      const newest = uploadedTracks[uploadedTracks.length - 1];
      await store.music({
        ...latest,
        activeTrackId: newest.id,
        playing: true,
        tracks: nextTracks,
      });
      playSound("ui.select", { volume: 0.5 });
    } catch (cause) {
      setStatusError(errorText(cause));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleAddExternalTrack = async () => {
    if (!isGm || busy || uploading) return;
    if (music.tracks.length >= MAX_CUSTOM_MUSIC_TRACKS) {
      setStatusError(`每个房间最多保存 ${MAX_CUSTOM_MUSIC_TRACKS} 首自定义曲目，请先删除旧曲目。`);
      return;
    }
    setBusy(true);
    setStatusError("");
    try {
      const validatedUrl = validateExternalAudioUrl(externalUrlInput);
      const fallbackName =
        externalTitleInput.trim() ||
        cleanTrackTitle(new URL(validatedUrl).pathname.split("/").pop() || "外链音轨");
      const newTrack: CustomMusicTrack = {
        id: `ext-${crypto.randomUUID()}`,
        name: fallbackName.slice(0, 64),
        path: validatedUrl,
        sourceKind: "external_url",
        externalUrl: validatedUrl,
        url: validatedUrl,
        uploadedBy: actorName || "GM",
        uploadedAt: new Date().toISOString(),
      };
      unlockAudio();
      const latest = store.getSnapshot().music;
      await store.music({
        ...latest,
        activeTrackId: newTrack.id,
        playing: true,
        tracks: [...latest.tracks, newTrack].slice(0, MAX_CUSTOM_MUSIC_TRACKS),
      });
      setExternalUrlInput("");
      setExternalTitleInput("");
      setShowExternalForm(false);
      playSound("ui.select", { volume: 0.5 });
    } catch (cause) {
      setStatusError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTrack = async (track: CustomMusicTrack) => {
    if (!isGm || busy || uploading) return;
    setBusy(true);
    setStatusError("");
    try {
      const nextTracks = music.tracks.filter((t) => t.id !== track.id);
      const removingActive = music.activeTrackId === track.id;
      await store.music({
        ...music,
        activeTrackId: removingActive ? "" : music.activeTrackId,
        playing: removingActive ? false : music.playing,
        tracks: nextTracks,
      });
      if (
        store.repository.removeAudio &&
        (!track.sourceKind || track.sourceKind === "uploaded")
      ) {
        void store.repository.removeAudio(track.path);
      }
      playSound("ui.close", { volume: 0.4 });
    } catch (cause) {
      setStatusError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const statusText = !music.activeTrackId
    ? "暂未选择曲目"
    : localMuted
      ? "本机已静音"
      : !music.playing
        ? "房间已暂停"
        : "全房同步播放中";

  return (
    <TrayOverlay
      menu="music"
      title="房间音乐"
      onClose={onClose}
      indentRect={indentRect}
      exiting={exiting}
    >
      <div className="music-overlay-body">
        <div className="music-now-row">
          <div className="music-now-meta">
            <strong>{activeTitle}</strong>
            <small>{statusText}</small>
          </div>
          <div className="music-now-actions">
            {isGm && (
              <button
                type="button"
                className="tray-chip"
                disabled={busy || !music.activeTrackId}
                aria-pressed={music.playing}
                onClick={handleToggleRoomPlay}
              >
                {music.playing ? "暂停全房" : "继续播放"}
              </button>
            )}
            <button
              type="button"
              className="tray-chip"
              aria-pressed={!prefs.enabled}
              onClick={() => updateLocalAudio({ enabled: !prefs.enabled })}
            >
              {prefs.enabled ? "本机静音" : "取消静音"}
            </button>
          </div>
        </div>

        <div className="music-sliders">
          <label className="lighting-slider-field">
            <span className="lighting-slider-head">
              <span>背景音乐（本机）</span>
              <em>{prefs.enabled ? `${Math.round(prefs.musicVolume * 100)}%` : "静音"}</em>
            </span>
            <input
              type="range"
              className="lighting-range"
              min={0}
              max={100}
              value={prefs.enabled ? Math.round(prefs.musicVolume * 100) : 0}
              onChange={(e) => {
                const vol = Number(e.target.value) / 100;
                updateLocalAudio({
                  enabled: vol > 0 ? true : prefs.enabled,
                  musicVolume: vol,
                });
              }}
            />
          </label>
          <label className="lighting-slider-field">
            <span className="lighting-slider-head">
              <span>桌面音效（本机）</span>
              <em>{prefs.enabled ? `${Math.round(prefs.sfxVolume * 100)}%` : "静音"}</em>
            </span>
            <input
              type="range"
              className="lighting-range"
              min={0}
              max={100}
              value={prefs.enabled ? Math.round(prefs.sfxVolume * 100) : 0}
              onChange={(e) => {
                const vol = Number(e.target.value) / 100;
                updateLocalAudio({
                  enabled: vol > 0 ? true : prefs.enabled,
                  sfxVolume: vol,
                });
              }}
            />
          </label>
        </div>

        <div className="music-section">
          <div className="music-section-head">
            <span>
              房间自定义曲目（{music.tracks.length}/{MAX_CUSTOM_MUSIC_TRACKS}）
            </span>
            {isGm && (
              <div className="music-now-actions">
                <button
                  type="button"
                  className="music-loop-toggle"
                  disabled={busy}
                  onClick={handleToggleLoop}
                >
                  {music.loop ? "循环 · 开" : "循环 · 关"}
                </button>
                <button
                  type="button"
                  className="music-upload-trigger"
                  disabled={
                    uploading ||
                    busy ||
                    music.tracks.length >= MAX_CUSTOM_MUSIC_TRACKS
                  }
                  onClick={() => setShowExternalForm((prev) => !prev)}
                >
                  {showExternalForm ? "收起外链" : "＋ HTTPS 外链"}
                </button>
                <button
                  type="button"
                  className="music-upload-trigger"
                  disabled={
                    uploading ||
                    busy ||
                    music.tracks.length >= MAX_CUSTOM_MUSIC_TRACKS
                  }
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? "上传中…" : "＋ 上传音频"}
                </button>
              </div>
            )}
          </div>

          {isGm && showExternalForm && (
            <div
              className="music-external-form"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                marginBottom: 8,
                padding: "8px 10px",
                borderRadius: 6,
                background: "rgba(255,255,255,0.04)",
              }}
            >
              <input
                type="url"
                placeholder="https:// 音频直链（不消耗云端空间与出站流量）"
                value={externalUrlInput}
                onChange={(e) => setExternalUrlInput(e.target.value)}
                disabled={busy}
              />
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  placeholder="曲目名称（可选）"
                  value={externalTitleInput}
                  onChange={(e) => setExternalTitleInput(e.target.value)}
                  disabled={busy}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="tray-chip"
                  disabled={busy || !externalUrlInput.trim()}
                  onClick={() => void handleAddExternalTrack()}
                >
                  添加
                </button>
              </div>
            </div>
          )}

          {music.tracks.length > 0 ? (
            <div className="music-track-list">
              {music.tracks.map((track) => {
                const active = music.activeTrackId === track.id;
                const sizeLabel = formatAudioSize(track.sizeBytes);
                return (
                  <div
                    key={track.id}
                    className={`music-track-item ${active ? "active" : ""}`}
                  >
                    <button
                      type="button"
                      className={`music-track-row ${active ? "active" : ""}`}
                      disabled={!isGm || busy}
                      onClick={() => handleSelectTrack(track.id)}
                    >
                      <span className="music-track-dot" aria-hidden="true">
                        {active ? (music.playing ? "▶" : "❚❚") : "♪"}
                      </span>
                      <span className="music-track-meta">
                        <strong>{track.name}</strong>
                        <small>
                          {[sizeLabel, track.uploadedBy ? `上传者 · ${track.uploadedBy}` : ""]
                            .filter(Boolean)
                            .join(" · ") || "自定义音轨"}
                        </small>
                      </span>
                    </button>
                    {isGm && (
                      <button
                        type="button"
                        className="music-track-delete"
                        disabled={busy || uploading}
                        aria-label={`删除 ${track.name}`}
                        onClick={() => void handleRemoveTrack(track)}
                      >
                        删除
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="music-empty-hint">
              {isGm
                ? "暂未上传自定义音乐，上传后全房成员将自动同步淡入播放。"
                : "GM 暂未上传自定义房间曲目。"}
            </p>
          )}

          {isGm && (
            <div
              className={`music-dropzone ${dragOver ? "drag-over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files?.length) {
                  void handleUploadFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => {
                if (!uploading && !busy) fileInputRef.current?.click();
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && !uploading && !busy) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.ogg,.webm,.wav,.m4a,.aac"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleUploadFiles(e.target.files);
                  }
                }}
              />
              <span>
                {uploading
                  ? "正在上传音频并同步房间…"
                  : "拖入或点击上传 MP3 / OGG / WebM / WAV / M4A（单文件 ≤ 20 MB）"}
              </span>
            </div>
          )}
        </div>

        {statusError && (
          <p className="music-error" role="alert">
            {statusError}
          </p>
        )}
      </div>
    </TrayOverlay>
  );
}
