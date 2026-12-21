const LAST_NOTE_SCALE_KEY = "veilboard:last-note-scale";
const ROOM_NOTE_SCALE_PREFIX = "veilboard:room-note-scale:";

export const DEFAULT_NOTE_SCALE = 1;
export const MIN_NOTE_SCALE = 0.55;
export const MAX_NOTE_SCALE = 1.2;

export const NOTE_SCALE_PRESETS = Object.freeze([
  Object.freeze({
    id: "dense",
    label: "密集",
    scale: 0.62,
    hint: "大盘总览 · 同屏容量约 2.6×",
  }),
  Object.freeze({
    id: "compact",
    label: "紧凑",
    scale: 0.78,
    hint: "多线索推荐 · 同屏容量约 1.6×",
  }),
  Object.freeze({
    id: "standard",
    label: "标准",
    scale: 1,
    hint: "默认实体便签比例",
  }),
  Object.freeze({
    id: "large",
    label: "大号",
    scale: 1.15,
    hint: "少线索重点展示",
  }),
]);

export function normalizeNoteScale(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_NOTE_SCALE;
  const clamped = Math.max(MIN_NOTE_SCALE, Math.min(MAX_NOTE_SCALE, num));
  return Math.round(clamped * 100) / 100;
}

export function matchNoteScalePreset(scale) {
  const normalized = normalizeNoteScale(scale);
  return (
    NOTE_SCALE_PRESETS.find(
      (preset) => Math.abs(preset.scale - normalized) < 0.015,
    ) ?? null
  );
}

function readStoredScale(key) {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(key);
    if (raw == null || raw === "") return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return normalizeNoteScale(parsed);
  } catch {
    return null;
  }
}

export function loadLastNoteScale() {
  return readStoredScale(LAST_NOTE_SCALE_KEY) ?? DEFAULT_NOTE_SCALE;
}

export function loadSavedNoteScale(campaignId) {
  if (campaignId) {
    const saved = readStoredScale(`${ROOM_NOTE_SCALE_PREFIX}${campaignId}`);
    if (saved != null) return saved;
  }
  return loadLastNoteScale();
}

export function saveNoteScale(campaignId, scale) {
  const normalized = normalizeNoteScale(scale);
  try {
    if (typeof localStorage === "undefined") return normalized;
    const encoded = String(normalized);
    if (campaignId) {
      localStorage.setItem(`${ROOM_NOTE_SCALE_PREFIX}${campaignId}`, encoded);
    }
    localStorage.setItem(LAST_NOTE_SCALE_KEY, encoded);
  } catch {}
  return normalized;
}
