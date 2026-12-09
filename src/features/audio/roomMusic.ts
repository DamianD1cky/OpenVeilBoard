export interface BuiltinMusicTrack {
  id: string;
  name: string;
  subtitle: string;
  builtin: true;
}

export interface CustomMusicTrack {
  id: string;
  name: string;
  path: string;
  url?: string | null;
  mimeType?: string;
  sizeBytes?: number;
  uploadedBy?: string;
  uploadedAt?: string;
}

export interface RoomMusicConfig {
  activeTrackId: string;
  playing: boolean;
  loop: boolean;
  tracks: CustomMusicTrack[];
  updatedAt?: string;
}

export const BUILTIN_MUSIC_TRACKS: readonly BuiltinMusicTrack[] = [
  {
    id: "ambient.home",
    name: "静谧书房",
    subtitle: "温暖低语的室内氛围",
    builtin: true,
  },
  {
    id: "ambient.work",
    name: "暗室档案",
    subtitle: "沉稳专注的调查节奏",
    builtin: true,
  },
  {
    id: "ambient.lab",
    name: "幽微回响",
    subtitle: "空灵悬疑的深处底噪",
    builtin: true,
  },
] as const;

export const MAX_CUSTOM_MUSIC_TRACKS = 12;
export const MAX_MUSIC_UPLOAD_BYTES = 20 * 1024 * 1024;

export const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
};

const EXT_TO_AUDIO_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  webm: "audio/webm",
  ogg: "audio/ogg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
};

export function resolveAudioFileMeta(file: { name: string; type?: string; size?: number }) {
  const rawMime = (file.type ?? "").toLowerCase().split(";")[0].trim();
  const extMatch = file.name.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  const extFromName = extMatch?.[1] ?? "";
  let mimeType = ALLOWED_AUDIO_MIME_TO_EXT[rawMime] ? rawMime : "";
  let extension = ALLOWED_AUDIO_MIME_TO_EXT[rawMime] ?? "";
  if (!extension && EXT_TO_AUDIO_MIME[extFromName]) {
    extension = extFromName;
    mimeType = EXT_TO_AUDIO_MIME[extFromName];
  }
  if (!extension || !mimeType) {
    throw new Error("仅支持 MP3、OGG、WebM、WAV、M4A 或 AAC 音频文件。");
  }
  if (typeof file.size === "number" && file.size > MAX_MUSIC_UPLOAD_BYTES) {
    throw new Error("音频文件不能超过 20 MB。");
  }
  return { extension, mimeType };
}

export function cleanTrackTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^./\\]+$/, "").trim();
  const collapsed = withoutExt.replace(/\s+/g, " ");
  return (collapsed || "自定义曲目").slice(0, 64);
}

export function defaultRoomMusic(): RoomMusicConfig {
  return {
    activeTrackId: "ambient.home",
    playing: true,
    loop: true,
    tracks: [],
  };
}

export function normalizeRoomMusic(raw: any): RoomMusicConfig {
  if (!raw || typeof raw !== "object") return defaultRoomMusic();
  const rawTracks = Array.isArray(raw.tracks) ? raw.tracks : [];
  const seen = new Set<string>();
  const tracks: CustomMusicTrack[] = [];
  for (const item of rawTracks) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id ?? "").trim();
    const name = String(item.name ?? "").trim();
    const path = String(item.path ?? "").trim();
    if (!id || !name || !path || seen.has(id)) continue;
    seen.add(id);
    tracks.push({
      id: id.slice(0, 80),
      name: name.slice(0, 80),
      path,
      url: typeof item.url === "string" ? item.url : null,
      mimeType: typeof item.mimeType === "string" ? item.mimeType : undefined,
      sizeBytes: typeof item.sizeBytes === "number" ? item.sizeBytes : undefined,
      uploadedBy: typeof item.uploadedBy === "string" ? item.uploadedBy : undefined,
      uploadedAt: typeof item.uploadedAt === "string" ? item.uploadedAt : undefined,
    });
    if (tracks.length >= MAX_CUSTOM_MUSIC_TRACKS) break;
  }

  const builtinIds = new Set(BUILTIN_MUSIC_TRACKS.map((t) => t.id));
  const rawActive = typeof raw.activeTrackId === "string" ? raw.activeTrackId.trim() : "ambient.home";
  const activeTrackId =
    rawActive === "" || builtinIds.has(rawActive) || tracks.some((t) => t.id === rawActive)
      ? rawActive
      : "ambient.home";

  return {
    activeTrackId,
    playing: typeof raw.playing === "boolean" ? raw.playing : true,
    loop: typeof raw.loop === "boolean" ? raw.loop : true,
    tracks,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

export function serializeRoomMusic(config: RoomMusicConfig): Omit<RoomMusicConfig, "updatedAt"> {
  const normalized = normalizeRoomMusic(config);
  return {
    activeTrackId: normalized.activeTrackId,
    playing: normalized.playing,
    loop: normalized.loop,
    tracks: normalized.tracks.map((t) => ({
      id: t.id,
      name: t.name,
      path: t.path,
      ...(t.mimeType ? { mimeType: t.mimeType } : {}),
      ...(typeof t.sizeBytes === "number" ? { sizeBytes: t.sizeBytes } : {}),
      ...(t.uploadedBy ? { uploadedBy: t.uploadedBy } : {}),
      ...(t.uploadedAt ? { uploadedAt: t.uploadedAt } : {}),
    })),
  };
}

export function resolveActiveTrackLabel(music: RoomMusicConfig): string {
  if (!music.activeTrackId) return "无曲目";
  const builtin = BUILTIN_MUSIC_TRACKS.find((t) => t.id === music.activeTrackId);
  if (builtin) return builtin.name;
  const custom = music.tracks.find((t) => t.id === music.activeTrackId);
  return custom?.name ?? "静谧书房";
}

export function formatAudioSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
