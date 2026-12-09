import type { BoardRepository, Note } from "../domain/types";
import { defaultCampaignClock } from "../features/campaign/domain/campaignClock";
import {
  defaultRoomMusic,
  normalizeRoomMusic,
  resolveAudioFileMeta,
  serializeRoomMusic,
  type RoomMusicConfig,
} from "../features/audio/roomMusic";
import { evaluateDice } from "../features/dice/engine";
import { errorText } from "../domain/boardStore";

const LOCAL_AUDIO_DB = "veilboard-local-audio";
const LOCAL_AUDIO_STORE = "tracks";
const blobUrlCache = new Map<string, string>();

function openLocalAudioDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(LOCAL_AUDIO_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LOCAL_AUDIO_STORE)) {
          db.createObjectStore(LOCAL_AUDIO_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putLocalAudioBlob(path: string, blob: Blob): Promise<void> {
  const db = await openLocalAudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LOCAL_AUDIO_STORE, "readwrite");
      tx.objectStore(LOCAL_AUDIO_STORE).put(blob, path);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getLocalAudioUrl(path: string): Promise<string | null> {
  if (!path) return null;
  if (blobUrlCache.has(path)) return blobUrlCache.get(path)!;
  if (/^(blob:|data:|https?:\/\/|\/)/i.test(path)) return path;
  const db = await openLocalAudioDb();
  if (!db) return null;
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(LOCAL_AUDIO_STORE, "readonly");
      const req = tx.objectStore(LOCAL_AUDIO_STORE).get(path);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(path, url);
  return url;
}

async function deleteLocalAudioBlob(path: string): Promise<void> {
  const cached = blobUrlCache.get(path);
  if (cached) {
    URL.revokeObjectURL(cached);
    blobUrlCache.delete(path);
  }
  const db = await openLocalAudioDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LOCAL_AUDIO_STORE, "readwrite");
      tx.objectStore(LOCAL_AUDIO_STORE).delete(path);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
export function createLocalRepository(campaignId: string): BoardRepository {
  const key = `veilboard:demo:${campaignId}`;
  const listeners = new Set<() => void>();
  const read = () => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed &&
          Array.isArray(parsed.notes) &&
          !parsed.seededIdCard &&
          !parsed.notes.some((n: any) => n.id === "demo-note-4")
        ) {
          const idCard = demoNotes(campaignId).find(
            (n) => n.id === "demo-note-4",
          );
          if (idCard) parsed.notes.push(idCard);
          parsed.seededIdCard = true;
          localStorage.setItem(key, JSON.stringify(parsed));
        }
        return parsed;
      }
    } catch {}
      return {
        notes: demoNotes(campaignId),
        edges: [
          {
            id: "demo-edge-0",
            fromNoteId: "demo-note-0",
            toNoteId: "demo-note-1",
            label: "22:15 怀表线索",
            color: "#b83227",
            style: "rope",
          },
          {
            id: "demo-edge-1",
            fromNoteId: "demo-note-1",
            toNoteId: "demo-note-3",
            label: "铜扣",
            color: "#b83227",
            style: "rope",
          },
        ],
        clock: {
          ...defaultCampaignClock(new Date("1893-11-24T22:15:00")),
          running: false,
        },
        music: defaultRoomMusic(),
        members: [{ userId: "demo", name: "守秘人", role: "gm" }],
      };
  };
  const write = (state: any) => {
    localStorage.setItem(key, JSON.stringify(state));
    listeners.forEach((fn) => fn());
  };
  const notify = (event: StorageEvent) => {
    if (event.key === key) listeners.forEach((fn) => fn());
  };
  return {
    async load() {
      const state = read();
      const music: RoomMusicConfig = normalizeRoomMusic(state.music);
      if (music.tracks.length) {
        music.tracks = await Promise.all(
          music.tracks.map(async (track) => ({
            ...track,
            url: track.url || (await getLocalAudioUrl(track.path)),
          })),
        );
      }
      return { ...state, music };
    },
    async create(note) {
      const state = read();
      const media = (note.media ?? []).map((m) => ({
        ...m,
        url: m.url ?? m.path,
      }));
      const firstPath = note.imagePath ?? media[0]?.path ?? null;
      const saved = {
        ...note,
        media,
        imagePath: firstPath,
        imageUrl: firstPath,
      };
      state.notes.push(saved);
      write(state);
      return saved;
    },
    async save(note, patch, expected) {
      const state = read(),
        current = state.notes.find((n: Note) => n.id === note.id);
      if (!current) throw new Error("便签已不存在。");
      if (
        Object.entries(expected).some(
          ([k, v]) => JSON.stringify(current[k]) !== JSON.stringify(v),
        )
      )
        throw new Error("NOTE_CONFLICT");
      const nextMedia =
        "media" in patch
          ? (patch.media ?? []).map((m) => ({ ...m, url: m.url ?? m.path }))
          : current.media ?? [];
      const nextImagePath =
        "imagePath" in patch
          ? patch.imagePath
          : "media" in patch
            ? (nextMedia[0]?.path ?? null)
            : current.imagePath;
      const saved = {
        ...current,
        ...patch,
        media: nextMedia,
        imagePath: nextImagePath,
        imageUrl: nextImagePath,
        version: current.version + 1,
        updatedAt: new Date().toISOString(),
      };
      state.notes = state.notes.map((n: Note) =>
        n.id === note.id ? saved : n,
      );
      write(state);
      return saved;
    },
    async remove(id) {
      const s = read();
      s.notes = s.notes.filter((n: Note) => n.id !== id);
      s.edges = s.edges.filter(
        (e: any) => e.fromNoteId !== id && e.toNoteId !== id,
      );
      write(s);
    },
    async saveEdge(edge) {
      const s = read();
      s.edges = [...s.edges.filter((e: any) => e.id !== edge.id), edge];
      write(s);
      return edge;
    },
    async removeEdge(id) {
      const s = read();
      s.edges = s.edges.filter((e: any) => e.id !== id);
      write(s);
    },
    async saveClock(clock) {
      const s = read();
      s.clock = clock;
      write(s);
      return clock;
    },
    async saveMusic(music) {
      const s = read();
      const normalized = normalizeRoomMusic(music);
      s.music = {
        ...serializeRoomMusic(normalized),
        updatedAt: new Date().toISOString(),
      };
      write(s);
      const tracks = await Promise.all(
        normalized.tracks.map(async (track) => ({
          ...track,
          url: track.url || (await getLocalAudioUrl(track.path)),
        })),
      );
      return { ...normalized, tracks, updatedAt: s.music.updatedAt };
    },
    async uploadAudio(file) {
      const { extension, mimeType } = resolveAudioFileMeta(file);
      const path = `${campaignId}/audio-${crypto.randomUUID()}.${extension}`;
      await putLocalAudioBlob(path, file);
      const url = URL.createObjectURL(file);
      blobUrlCache.set(path, url);
      return {
        path,
        url,
        mimeType,
        sizeBytes: file.size,
      };
    },
    async removeAudio(path) {
      await deleteLocalAudioBlob(path);
    },
    async roll(notation, label) {
      const library = await import("@dice-roller/rpg-dice-roller");
      return {
        id: crypto.randomUUID(),
        campaign_id: campaignId,
        actor_id: "demo",
        actor_name: "守秘人",
        notation,
        label,
        result: evaluateDice(notation, library as any),
        visibility: "public",
        status: "complete",
        parent_id: null,
        check_id: null,
        revealed_at: null,
        created_at: new Date().toISOString(),
      };
    },
    subscribe(onChange) {
      listeners.add(onChange);
      window.addEventListener("storage", notify);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener("storage", notify);
      };
    },
    async imageUrl(path) {
      return path;
    },
    async comment(noteId, capabilityId, body, deleteId) {
      const state = read(),
        note = state.notes.find((n: Note) => n.id === noteId);
      if (!note) throw new Error("便签已不存在。");
      note.capabilities = note.capabilities.map((c: any) => {
        if (c.id !== capabilityId) return c;
        const entries = c.data.entries ?? [];
        return {
          ...c,
          data: {
            ...c.data,
            entries: deleteId
              ? entries.filter(
                  (e: any) => e.id !== deleteId || e.authorId !== "demo",
                )
              : [
                  ...entries,
                  {
                    id: crypto.randomUUID(),
                    authorId: "demo",
                    authorName: "守秘人",
                    body,
                    createdAt: new Date().toISOString(),
                  },
                ],
          },
        };
      });
      note.updatedAt = new Date().toISOString();
      note.version++;
      write(state);
      return note;
    },
    async upload(file) {
      if (file.size > 4 * 1024 * 1024) throw new Error("图片不能超过 4 MB。");
      return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error(errorText(r.error)));
        r.readAsDataURL(file);
      });
    },
  };
}
function demoNotes(campaignId: string) {
  const contents = [
    [
      "灰雾港 · 第七夜",
      "雨停之前，所有线索都留在这张桌上。\n- [x] 核对灯塔值班记录\n- [ ] 找到码头的第二把钥匙\n- [ ] 问询钟表匠",
      -0.29,
      -0.02,
      "dossier",
      "yellow",
      [
        {
          type: "event_clock",
          data: {
            name: "午夜钟声",
            segments: 4,
            value: 1,
            mode: "progress",
            consequence: "旧码头铁门彻底落锁",
            pinned: true,
            primary: false,
          },
        },
      ],
    ],
    [
      "失踪的钟表匠",
      "最后目击：**黑鸦巷 17 号**。\n\n> 随身带着一只停止在 `22:15` 的怀表。\n\n- 邻居说那晚听见了海浪声\n- 柜台后残留潮湿的盐霜",
      0.01,
      0.06,
      "note",
      "blue",
      [],
    ],
    [
      "潮水正在上涨",
      "码头仓库的窗口已经没入水中。\n当第六格填满，通往地下室的路将被淹没。",
      0.29,
      0.06,
      "urgent",
      "pink",
      [
        {
          type: "event_clock",
          data: {
            name: "涨潮",
            segments: 6,
            value: 4,
            mode: "progress",
            consequence: "地下室入口被彻底淹没",
            pinned: true,
            primary: true,
          },
        },
      ],
    ],
    [
      "一封未寄出的信",
      "「若你看见灯塔闪烁两次，\n请带上那枚铜扣。」\n落款处只有一个字母：V。",
      -0.25,
      0.27,
      "note",
      "yellow",
      [
        {
          type: "dice_action",
          data: { notation: "1d20+3", label: "解读密信", last: null },
        },
      ],
    ],
    [
      "鄧〇予",
      "机构: 國立臺灣科技大學\n英文: NATIONAL TAIWAN UNIVERSITY OF SCIENCE AND TECHNOLOGY\n编号: B1123036\n学制: 大學部四年制\n院系: 管理學士班\n入学时间: 2023.09\n类别: 學生證 STUDENT ID",
      0.13,
      0.24,
      "id_card",
      "blue",
      [],
    ],
  ];
  const now = new Date().toISOString();
  return contents.map(
    ([title, body, x, y, cardStyle, color, capabilities], i) => ({
      id: `demo-note-${i}`,
      campaignId,
      title,
      body,
      x,
      y,
      cardStyle,
      color,
      rotation: [-5, 4, -3, 6, -2.5][i],
      layer: i + 1,
      pinColor: i === 1 ? "blue" : "red",
      imagePath: null,
      imageUrl: null,
      media: [],
      burn:
        i === 3
          ? {
              mode: "scorched",
              topology: "corner",
              progress: 0.24,
              origin: [0.9, 0.14],
              glowIntensity: 2.2,
              seed: 11.4,
            }
          : null,
      capabilities: (capabilities as any[]).map((c, j) => ({
        ...c,
        enabled: true,
        id: `demo-cap-${i}-${j}`,
      })),
      archivedAt: null,
      authorId: "demo",
      authorName: "守秘人",
      createdAt: now,
      updatedAt: now,
      version: 0,
    }),
  );
}
