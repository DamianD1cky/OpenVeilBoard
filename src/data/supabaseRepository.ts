import { requireSupabase, rpc } from "../lib/supabase/client";
import type {
  BoardRepository,
  BoardSubscribeHooks,
  Member,
  Note,
  RoomSurfaceMode,
  RuleSystemId,
} from "../domain/types";
import type { DiceRoll } from "../features/dice/types";
import { createSignedUrlCache } from "./signedUrlCache";
import { getSharedMediaCache, makeMediaCacheKey } from "./clientMediaCache";
import {
  compressImageFile,
  NOTE_IMAGE_COMPRESS_OPTIONS,
} from "./imageCompress";
import { getSupabaseAppSession } from "../features/access/data/supabaseSession";
import { registerBoardSyncDiagnostics } from "../lib/diagnosticsRegistry";
import {
  normalizeCampaignClock,
  materializeCampaignClock,
} from "../features/campaign/domain/campaignClock";
import {
  normalizeRoomMusic,
  resolveAudioFileMeta,
  serializeRoomMusic,
  type RoomMusicConfig,
} from "../features/audio/roomMusic";
import { validateDiceNotation } from "../features/dice/engine";
import { legacyToNormalized } from "../domain/geometry.js";
import { normalizeNoteScale } from "../scene/noteScalePrefs.js";
export function createSupabaseRepository(campaignId: string): BoardRepository {
  const client = requireSupabase();
  const sharedMediaCache = getSharedMediaCache();
  const secretMediaPaths = new Set<string>();
  const getCurrentUserId = () => getSupabaseAppSession()?.user.authUserId ?? null;
  const mediaUrlCache = createSignedUrlCache(
    client.storage.from("campaign-media"),
    {
      ttlSeconds: 1800,
      chunkSize: 50,
      mediaCache: {
        cache: sharedMediaCache,
        bucketId: "campaign-media",
        campaignId,
        getUserId: getCurrentUserId,
        isSecretPath: (path) => secretMediaPaths.has(path),
      },
    },
  );
  const noteMediaPaths = new Map<string, string[]>();
  const audioUrlCache = createSignedUrlCache(
    client.storage.from("campaign-audio"),
    {
      ttlSeconds: 3600,
      chunkSize: 20,
      mediaCache: {
        cache: sharedMediaCache,
        bucketId: "campaign-audio",
        campaignId,
        getUserId: getCurrentUserId,
      },
    },
  );
  const extKey = `veilboard:note-ext:${campaignId}`;
  const musicFallbackKey = `veilboard:music-local:${campaignId}`;
  let supportsExtendedFields = true;
  let supportsIdCardStyle = true;
  let supportsRoomMusicRpc = true;
  let supportsMoveNoteRpc = true;
  let supportsSingleNoteRpc = true;
  let fullReloadCount = 0;
  let singleNoteUpsertCount = 0;
  let moveRpcCount = 0;
  let lastNotesDelRev = -1;
  let lastLinksDelRev = -1;
  let musicBroadcastChannel: ReturnType<typeof client.channel> | null = null;

  function noteHasSecretSeal(capabilities: unknown): boolean {
    if (!Array.isArray(capabilities)) return false;
    return capabilities.some(
      (cap: any) =>
        cap?.type === "secret" &&
        Boolean(cap?.enabled) &&
        String(cap?.data?.scope ?? "all") !== "all",
    );
  }

  function trackSecretPathsForRawNote(raw: any): boolean {
    const isSecret = noteHasSecretSeal(raw?.capabilities);
    const paths: string[] = [];
    if (typeof raw?.image_path === "string" && raw.image_path) {
      paths.push(raw.image_path);
    }
    if (Array.isArray(raw?.media)) {
      for (const item of raw.media) {
        if (typeof item?.path === "string" && item.path) {
          paths.push(item.path);
        }
      }
    }
    if (isSecret) {
      for (const path of paths) {
        secretMediaPaths.add(path);
        mediaUrlCache.evict(path);
      }
    } else {
      for (const path of paths) {
        secretMediaPaths.delete(path);
      }
    }
    return isSecret;
  }

  function isPureMovePatch(patch: Record<string, any>): boolean {
    const keys = Object.keys(patch);
    if (!keys.length) return false;
    if (!("x" in patch) || !("y" in patch)) return false;
    return keys.every((key) => key === "x" || key === "y" || key === "rotation");
  }

  function isMissingRpcError(cause: any, rpcName: string): boolean {
    const msg = String(cause?.message ?? cause ?? "");
    return (
      cause?.code === "PGRST202" ||
      msg.includes("PGRST202") ||
      (msg.includes(rpcName) && /does not exist|not found|could not find/i.test(msg))
    );
  }

  function readLocalMusicFallback(): RoomMusicConfig | null {
    try {
      const raw = localStorage.getItem(musicFallbackKey);
      return raw ? normalizeRoomMusic(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }
  function writeLocalMusicFallback(config: RoomMusicConfig) {
    try {
      localStorage.setItem(musicFallbackKey, JSON.stringify(serializeRoomMusic(config)));
    } catch {}
  }

  function readLocalExt(): Record<string, { burn?: any; media?: any[]; cardStyle?: string }> {
    try {
      const raw = localStorage.getItem(extKey);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }
  function writeLocalExt(noteId: string, patch: Record<string, any>) {
    if (!("burn" in patch) && !("media" in patch) && !("cardStyle" in patch)) return;
    try {
      const all = readLocalExt();
      const prev = all[noteId] ?? {};
      const next: { burn?: any; media?: any[]; cardStyle?: string } = {
        ...prev,
        ...("burn" in patch ? { burn: patch.burn ?? null } : {}),
        ...("media" in patch ? { media: patch.media ?? [] } : {}),
      };
      if ("cardStyle" in patch) {
        if (patch.cardStyle === "id_card") {
          next.cardStyle = "id_card";
        } else {
          delete next.cardStyle;
        }
      }
      if (Object.keys(next).length === 0) {
        delete all[noteId];
      } else {
        all[noteId] = next;
      }
      localStorage.setItem(extKey, JSON.stringify(all));
    } catch {}
  }
  function deleteLocalExt(noteId: string) {
    try {
      const all = readLocalExt();
      if (noteId in all) {
        delete all[noteId];
        localStorage.setItem(extKey, JSON.stringify(all));
      }
    } catch {}
  }

  async function saveNoteRpc(
    noteId: string,
    patch: Record<string, any>,
    expected: Record<string, any> | null,
  ) {
    const hadLocalIdCard = readLocalExt()[noteId]?.cardStyle === "id_card";
    for (let attempt = 0; attempt < 3; attempt++) {
      const pPatch = toPatch(patch, supportsExtendedFields, supportsIdCardStyle);
      const pExpected = expected
        ? toPatch(
            expected,
            supportsExtendedFields,
            supportsIdCardStyle && !hadLocalIdCard,
          )
        : null;
      if (!Object.keys(pPatch).length && expected !== null) {
        const board = await rpc<any>("get_veilboard", {
          p_campaign_id: campaignId,
        });
        const existing = (board.notes ?? []).find((n: any) => n.id === noteId);
        if (existing) return existing;
      }
      try {
        const saved = await rpc("save_veilboard_note", {
          p_campaign_id: campaignId,
          p_id: noteId,
          p_patch: pPatch,
          p_expected: pExpected,
        });
        if ("cardStyle" in patch) {
          if (patch.cardStyle !== "id_card" || supportsIdCardStyle) {
            writeLocalExt(noteId, { cardStyle: "note" });
          }
        }
        return saved;
      } catch (cause: any) {
        const msg = String(cause?.message ?? cause ?? "");
        const hasExt =
          "media" in pPatch ||
          "burn_config" in pPatch ||
          Boolean(pExpected && ("media" in pExpected || "burn_config" in pExpected));
        if (supportsExtendedFields && msg.includes("INVALID_NOTE_PATCH") && hasExt) {
          supportsExtendedFields = false;
          writeLocalExt(noteId, {
            ...("burn" in patch ? { burn: patch.burn } : {}),
            ...("media" in patch ? { media: patch.media } : {}),
          });
          continue;
        }
        const isIdCardConstraintError =
          msg.includes("notes_card_style_check") ||
          (cause?.code === "23514" && /card_style/i.test(msg));
        if (supportsIdCardStyle && pPatch.card_style === "id_card" && isIdCardConstraintError) {
          supportsIdCardStyle = false;
          writeLocalExt(noteId, { cardStyle: "id_card" });
          continue;
        }
        throw cause;
      }
    }
    throw new Error("保存便签失败，请稍后重试。");
  }
  function saveMusicFallback(payload: ReturnType<typeof serializeRoomMusic>): RoomMusicConfig {
    if (payload.tracks.length > 0) {
      throw new Error(
        "远端数据库尚未执行房间音乐迁移（20261209000000_room_music.sql），暂无法全房同步自定义曲目。",
      );
    }
    const local = normalizeRoomMusic({
      ...payload,
      updatedAt: new Date().toISOString(),
    });
    writeLocalMusicFallback(local);
    if (musicBroadcastChannel) {
      void musicBroadcastChannel
        .send({
          type: "broadcast",
          event: "room_music",
          payload: serializeRoomMusic(local),
        })
        .catch(() => {});
    }
    return local;
  }
  async function imageUrl(path: string) {
    return mediaUrlCache.get(path);
  }
  async function audioUrl(path: string): Promise<string | null> {
    if (!path) return null;
    try {
      return await audioUrlCache.get(path);
    } catch {
      return null;
    }
  }
  async function hydrateMusic(raw: any): Promise<RoomMusicConfig> {
    const normalized = normalizeRoomMusic(raw);
    if (!normalized.tracks.length) return normalized;
    const tracks = await Promise.all(
      normalized.tracks.map(async (track) => {
        if (track.sourceKind === "external_url") {
          return { ...track, url: track.externalUrl ?? track.url ?? null };
        }
        if (track.sourceKind === "builtin") {
          return { ...track, url: track.url ?? null };
        }
        return {
          ...track,
          url: track.url || (await audioUrl(track.path)),
        };
      }),
    );
    return { ...normalized, tracks };
  }
  async function mapNote(
    r: any,
    localExtMap?: Record<string, { burn?: any; media?: any[]; cardStyle?: string }>,
  ): Promise<Note> {
    trackSecretPathsForRawNote(r);
    const point =
      r.surface_x == null || r.surface_y == null
        ? legacyToNormalized(r.x, r.y)
        : { x: r.surface_x, y: r.surface_y };
    const hasServerExt = "media" in r || "burn_config" in r;
    if (!hasServerExt) supportsExtendedFields = false;
    const storedExt = (localExtMap ?? readLocalExt())[r.id] ?? null;
    const localExt = hasServerExt ? null : storedExt;
    const serverMedia = Array.isArray(r.media) && r.media.length > 0 ? r.media : null;
    const localMedia =
      !serverMedia && Array.isArray(localExt?.media) && localExt.media.length > 0
        ? localExt.media
        : null;
    const rawMedia: Array<{ id?: string; path: string; caption?: string; aspect?: number }> =
      serverMedia ??
      localMedia ??
      (r.image_path ? [{ id: "cover", path: r.image_path }] : []);
    const media = await Promise.all(
      rawMedia.map(async (item, idx) => ({
        id: item.id || `media-${idx}`,
        path: item.path,
        url: item.path ? await imageUrl(item.path) : null,
        caption: item.caption ?? "",
        aspect: typeof item.aspect === "number" ? item.aspect : undefined,
      })),
    );
    const coverPath = r.image_path ?? media[0]?.path ?? null;
    const coverUrl =
      coverPath && media[0]?.path === coverPath
        ? (media[0].url ?? null)
        : coverPath
          ? await imageUrl(coverPath)
          : null;
    const rawCardStyle = r.card_style ?? "note";
    const cardStyle =
      rawCardStyle === "dossier" && storedExt?.cardStyle === "id_card"
        ? "id_card"
        : rawCardStyle;
    const trackedPaths = [
      ...new Set(
        [coverPath, ...media.map((item) => item.path)].filter(
          (path): path is string => Boolean(path),
        ),
      ),
    ];
    if (trackedPaths.length) noteMediaPaths.set(r.id, trackedPaths);
    else noteMediaPaths.delete(r.id);
    return {
      id: r.id,
      campaignId,
      title: r.title,
      body: r.body,
      ...point,
      rotation: Number(r.rotation),
      layer: r.layer,
      color: r.color,
      pinColor: r.pin_color,
      cardStyle,
      capabilities: r.capabilities ?? [],
      archivedAt: r.archived_at,
      authorId: r.author_id,
      authorName: r.author_name ?? "",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      imagePath: coverPath,
      imageUrl: coverUrl,
      media,
      burn: hasServerExt ? (r.burn_config ?? null) : (localExt?.burn ?? null),
      version: r.surface_version ?? 0,
    };
  }
  return {
    async load() {
      fullReloadCount += 1;
      const data = await rpc<any>("get_veilboard", {
        p_campaign_id: campaignId,
      });
      supportsRoomMusicRpc = Boolean(
        data && typeof data === "object" && "music" in data,
      );
      const rawNotes = Array.isArray(data.notes) ? data.notes : [];
      secretMediaPaths.clear();
      const prefetchPaths: string[] = [];
      const allowedNonSecretKeys = new Set<string>();
      const userId = getCurrentUserId();
      for (const item of rawNotes) {
        const isSecret = trackSecretPathsForRawNote(item);
        if (item?.image_path) {
          prefetchPaths.push(item.image_path);
          if (!isSecret && userId) {
            allowedNonSecretKeys.add(
              makeMediaCacheKey(userId, "campaign-media", item.image_path),
            );
          }
        }
        if (Array.isArray(item?.media)) {
          for (const mediaItem of item.media) {
            if (mediaItem?.path) {
              prefetchPaths.push(mediaItem.path);
              if (!isSecret && userId) {
                allowedNonSecretKeys.add(
                  makeMediaCacheKey(userId, "campaign-media", mediaItem.path),
                );
              }
            }
          }
        }
      }
      if (prefetchPaths.length) {
        await mediaUrlCache.getMany(prefetchPaths).catch(() => {});
      }
      noteMediaPaths.clear();
      const localExtSnapshot = readLocalExt();
      const hydratedMusic = await hydrateMusic(
        supportsRoomMusicRpc ? data.music : readLocalMusicFallback(),
      );
      if (userId) {
        for (const track of hydratedMusic.tracks) {
          if ((!track.sourceKind || track.sourceKind === "uploaded") && track.path) {
            allowedNonSecretKeys.add(
              makeMediaCacheKey(userId, "campaign-audio", track.path),
            );
          }
        }
        void sharedMediaCache.reconcileCampaignWhitelist(
          userId,
          campaignId,
          allowedNonSecretKeys,
        );
      }
      return {
        notes: await Promise.all(
          rawNotes.map((raw: any) => mapNote(raw, localExtSnapshot)),
        ),
        edges: (data.edges ?? []).map((e: any) => ({
          id: e.id,
          fromNoteId: e.from_note_id,
          toNoteId: e.to_note_id,
          label: e.label ?? "",
          color: e.color,
          style: e.style,
        })),
        clock: normalizeCampaignClock(data.clock),
        music: hydratedMusic,
        surfaceMode:
          data.surfaceMode === "terminal" ? "terminal" : "physical",
        noteScale: normalizeNoteScale(data.noteScale),
        members: (data.members ?? []).map((m: any) => ({
          userId: m.user_id,
          name: m.character_name,
          role: m.role,
        })),
      };
    },
    async setSurfaceMode(mode: RoomSurfaceMode) {
      const saved = await rpc<string>("set_campaign_surface_mode", {
        p_campaign_id: campaignId,
        p_surface_mode: mode,
      });
      return saved === "terminal" ? "terminal" : "physical";
    },
    async setNoteScale(scale: number) {
      const normalized = normalizeNoteScale(scale);
      const saved = await rpc<number | string>("set_campaign_note_scale", {
        p_campaign_id: campaignId,
        p_note_scale: normalized,
      });
      return normalizeNoteScale(saved);
    },
    async create(note) {
      if (!supportsExtendedFields) {
        writeLocalExt(note.id, { burn: note.burn, media: note.media });
      }
      if (!supportsIdCardStyle && note.cardStyle === "id_card") {
        writeLocalExt(note.id, { cardStyle: "id_card" });
      }
      return mapNote(await saveNoteRpc(note.id, note, null));
    },
    async save(note, patch, expected) {
      if (!supportsExtendedFields) {
        writeLocalExt(note.id, {
          ...("burn" in patch ? { burn: patch.burn } : {}),
          ...("media" in patch ? { media: patch.media } : {}),
        });
      }
      if (!supportsIdCardStyle && "cardStyle" in patch) {
        writeLocalExt(note.id, { cardStyle: patch.cardStyle });
      }
      if (supportsMoveNoteRpc && isPureMovePatch(patch)) {
        try {
          moveRpcCount += 1;
          const moved = await rpc<any>("move_veilboard_note", {
            p_campaign_id: campaignId,
            p_id: note.id,
            p_surface_x: patch.x,
            p_surface_y: patch.y,
            p_rotation: "rotation" in patch ? patch.rotation : null,
            p_expected_x: typeof expected.x === "number" ? expected.x : null,
            p_expected_y: typeof expected.y === "number" ? expected.y : null,
            p_expected_rotation:
              typeof expected.rotation === "number" ? expected.rotation : null,
          });
          return mapNote(moved);
        } catch (cause: any) {
          if (isMissingRpcError(cause, "move_veilboard_note")) {
            supportsMoveNoteRpc = false;
          } else {
            throw cause;
          }
        }
      }
      return mapNote(await saveNoteRpc(note.id, patch, expected));
    },
    async remove(id) {
      await rpc("delete_veilboard_note", {
        p_campaign_id: campaignId,
        p_id: id,
      });
      deleteLocalExt(id);
      const paths = noteMediaPaths.get(id);
      if (paths?.length) {
        mediaUrlCache.evictMany(paths);
      }
      noteMediaPaths.delete(id);
    },
    async saveEdge(edge) {
      const r = await rpc<any>("save_veilboard_edge", {
        p_campaign_id: campaignId,
        p_id: edge.id,
        p_from: edge.fromNoteId,
        p_to: edge.toNoteId,
        p_label: edge.label,
        p_color: edge.color,
        p_style: edge.style,
      });
      return { ...edge, id: r.id };
    },
    async removeEdge(id) {
      await rpc("delete_note_link", { p_campaign_id: campaignId, p_id: id });
    },
    async saveClock(clock) {
      return normalizeCampaignClock(
        await rpc("update_campaign_clock", {
          p_campaign_id: campaignId,
          p_config: materializeCampaignClock(clock),
        }),
      );
    },
    async saveMusic(music) {
      const payload = serializeRoomMusic(music);
      if (!supportsRoomMusicRpc) {
        return saveMusicFallback(payload);
      }
      try {
        const saved = await rpc<any>("update_campaign_music", {
          p_campaign_id: campaignId,
          p_config: payload,
        });
        writeLocalMusicFallback(normalizeRoomMusic(saved));
        return hydrateMusic(saved);
      } catch (cause: any) {
        const msg = String(cause?.message ?? cause ?? "");
        const isMissingRpc =
          cause?.code === "PGRST202" ||
          /PGRST202|update_campaign_music|does not exist|服务器尚未部署/i.test(
            msg,
          );
        if (isMissingRpc) {
          supportsRoomMusicRpc = false;
          return saveMusicFallback(payload);
        }
        throw cause;
      }
    },
    async uploadAudio(file) {
      const { extension, mimeType } = resolveAudioFileMeta(file);
      const path = `${campaignId}/audio-${crypto.randomUUID()}.${extension}`;
      const { error } = await client.storage
        .from("campaign-audio")
        .upload(path, file, { upsert: false, contentType: mimeType });
      if (error) {
        const msg = String(error.message ?? error);
        if (/bucket|not found/i.test(msg)) {
          throw new Error(
            "远端存储桶 campaign-audio 尚未创建，请先执行 20261209000000_room_music.sql 迁移。",
          );
        }
        throw error;
      }
      const signed = await audioUrl(path);
      if (!signed) {
        throw new Error("音频已上传，但生成播放链接失败。");
      }
      return {
        path,
        url: signed,
        mimeType,
        sizeBytes: file.size,
      };
    },
    async removeAudio(path) {
      if (!path) return;
      audioUrlCache.evict(path);
      const { error } = await client.storage
        .from("campaign-audio")
        .remove([path]);
      if (error) {
        console.warn("Failed to remove audio object", error);
      }
    },
    async roll(notation, label) {
      const body = {
        campaignId,
        requestId: crypto.randomUUID(),
        notation: validateDiceNotation(notation),
        label,
        visibility: "public",
      };
      if (
        import.meta.env.DEV ||
        ["localhost", "127.0.0.1"].includes(location.hostname)
      ) {
        const { data: auth, error: authError } = await client.auth.getSession();
        if (authError || !auth.session) throw new Error("请先登录。");
        const response = await fetch("/api/veilboard/dice", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${auth.session.access_token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify(body),
        });
        const data = await response.json();
        if (!response.ok || data?.error)
          throw new Error(data?.error ?? "投骰失败。");
        return data as DiceRoll;
      }
      const { data, error } = await client.functions.invoke("roll-dice", {
        body,
      });
      if (error || data?.error)
        throw new Error(data?.error ?? error?.message ?? "投骰失败。");
      return data as DiceRoll;
    },
    subscribe(onChange, onRoll, hooks?: BoardSubscribeHooks) {
      const channel = client.channel(
        `veilboard:${campaignId}:${crypto.randomUUID()}`,
      );
      const handleDeleteSignal = (payload: any) => {
        const row = (payload?.new ?? null) as Record<string, unknown> | null;
        const notesRev = Number(row?.notes_del_rev ?? 0);
        const linksRev = Number(row?.links_del_rev ?? 0);
        const notesChanged = notesRev > lastNotesDelRev && notesRev > 0;
        const linksChanged = linksRev > lastLinksDelRev && linksRev > 0;
        if (notesRev > lastNotesDelRev) lastNotesDelRev = notesRev;
        if (linksRev > lastLinksDelRev) lastLinksDelRev = linksRev;
        if (notesChanged || linksChanged) {
          onChange();
        }
      };
      for (const event of ["INSERT", "UPDATE"] as const) {
        channel.on(
          "postgres_changes",
          {
            event,
            schema: "public",
            table: "notes",
            filter: `campaign_id=eq.${campaignId}`,
          },
          (payload) => {
            const noteId = String((payload.new as any)?.id ?? "");
            if (!noteId || !hooks?.onNoteUpsert || !supportsSingleNoteRpc) {
              onChange();
              return;
            }
            void rpc<any>("get_veilboard_note", {
              p_campaign_id: campaignId,
              p_note_id: noteId,
            })
              .then(async (raw) => {
                if (!raw) {
                  onChange();
                  return;
                }
                singleNoteUpsertCount += 1;
                hooks.onNoteUpsert?.(await mapNote(raw));
              })
              .catch((cause) => {
                if (isMissingRpcError(cause, "get_veilboard_note")) {
                  supportsSingleNoteRpc = false;
                }
                onChange();
              });
          },
        );
        channel.on(
          "postgres_changes",
          {
            event,
            schema: "public",
            table: "note_links",
            filter: `campaign_id=eq.${campaignId}`,
          },
          onChange,
        );
        channel.on(
          "postgres_changes",
          {
            event,
            schema: "public",
            table: "room_delete_signals",
            filter: `campaign_id=eq.${campaignId}`,
          },
          handleDeleteSignal,
        );
      }
      channel.on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "campaign_settings",
          filter: `campaign_id=eq.${campaignId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          const rawRule = row?.rule_system;
          if (rawRule === "generic" || rawRule === "city_of_mist") {
            hooks?.onRuleSystemChange?.(rawRule as RuleSystemId);
          }
          const rawSurface = row?.surface_mode;
          if (rawSurface === "physical" || rawSurface === "terminal") {
            hooks?.onSurfaceModeChange?.(rawSurface);
          }
          const rawNoteScale = row?.note_scale;
          if (rawNoteScale != null && Number.isFinite(Number(rawNoteScale))) {
            hooks?.onNoteScaleChange?.(normalizeNoteScale(rawNoteScale));
          }
          onChange();
        },
      );
      channel.on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "campaign_settings",
          filter: `campaign_id=eq.${campaignId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          const rawRule = row?.rule_system;
          if (rawRule === "generic" || rawRule === "city_of_mist") {
            hooks?.onRuleSystemChange?.(rawRule as RuleSystemId);
          }
          const rawSurface = row?.surface_mode;
          if (rawSurface === "physical" || rawSurface === "terminal") {
            hooks?.onSurfaceModeChange?.(rawSurface);
          }
          const rawNoteScale = row?.note_scale;
          if (rawNoteScale != null && Number.isFinite(Number(rawNoteScale))) {
            hooks?.onNoteScaleChange?.(normalizeNoteScale(rawNoteScale));
          }
          onChange();
        },
      );
      channel.on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "campaign_settings",
          filter: `campaign_id=eq.${campaignId}`,
        },
        onChange,
      );
      channel.on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "campaign_members",
          filter: `campaign_id=eq.${campaignId}`,
        },
        onChange,
      );
      channel.on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "campaign_members",
          filter: `campaign_id=eq.${campaignId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | null;
          if (
            hooks?.onMemberEvent &&
            row &&
            typeof row.user_id === "string" &&
            typeof row.character_name === "string" &&
            (row.role === "gm" ||
              row.role === "player" ||
              row.role === "observer") &&
            typeof row.active === "boolean"
          ) {
            hooks.onMemberEvent({
              userId: row.user_id,
              name: row.character_name,
              role: row.role as Member["role"],
              active: row.active,
            });
            return;
          }
          onChange();
        },
      );
      channel.on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "campaign_members",
          filter: `campaign_id=eq.${campaignId}`,
        },
        onChange,
      );
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "dice_rolls",
          filter: `campaign_id=eq.${campaignId}`,
        },
        (payload) => {
          // Read the authoritative result through its existing permission RPC.
          const id = (payload.new as any)?.id;
          if (id)
            void rpc<DiceRoll>("get_dice_roll", { p_id: id })
              .then((r) => {
                if (r.status === "complete" && r.result) onRoll(r);
              })
              .catch(() => {});
        },
      );
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") onChange();
      });
      const musicChannel = client.channel(`veilboard-music:${campaignId}`, {
        config: { broadcast: { self: false } },
      });
      musicChannel
        .on("broadcast", { event: "room_music" }, (packet) => {
          if (!packet?.payload) return;
          writeLocalMusicFallback(normalizeRoomMusic(packet.payload));
          onChange();
        })
        .subscribe();
      musicBroadcastChannel = musicChannel;
      const onStorage = (event: StorageEvent) => {
        if (event.key === musicFallbackKey && !supportsRoomMusicRpc) {
          onChange();
        }
      };
      if (typeof window !== "undefined") {
        window.addEventListener("storage", onStorage);
      }
      const unregisterDiagnostics = registerBoardSyncDiagnostics(() => ({
        campaignId,
        fullReloadCount,
        singleNoteUpsertCount,
        deleteSignalRev: {
          notes: Math.max(0, lastNotesDelRev),
          links: Math.max(0, lastLinksDelRev),
        },
        moveRpcCount,
        moveRpcFallbackActive: !supportsMoveNoteRpc,
        signedUrlCache: mediaUrlCache.getStats() as unknown as Record<string, unknown>,
        mediaCache: sharedMediaCache.getStats() as unknown as Record<string, unknown>,
      }));
      return () => {
        unregisterDiagnostics();
        if (musicBroadcastChannel === musicChannel) {
          musicBroadcastChannel = null;
        }
        if (typeof window !== "undefined") {
          window.removeEventListener("storage", onStorage);
        }
        void client.removeChannel(musicChannel);
        void client.removeChannel(channel);
        mediaUrlCache.clear();
        noteMediaPaths.clear();
        audioUrlCache.clear();
        secretMediaPaths.clear();
      };
    },
    imageUrl,
    async comment(noteId, capabilityId, body, deleteId) {
      return mapNote(
        await rpc("comment_veilboard_note", {
          p_campaign_id: campaignId,
          p_id: noteId,
          p_capability_id: capabilityId,
          p_body: body,
          p_delete_id: deleteId ?? null,
        }),
      );
    },
    async upload(file) {
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 10 * 1024 * 1024
      )
        throw new Error("请选择 10 MB 以内的 JPG、PNG 或 WebP 图片。");
      let uploadBlob: Blob = file;
      let contentType = file.type;
      let extension =
        {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
        }[file.type] ?? "webp";
      try {
        const compressed = await compressImageFile(file, NOTE_IMAGE_COMPRESS_OPTIONS);
        uploadBlob = compressed.blob;
        contentType = compressed.mimeType;
        extension = compressed.extension;
      } catch (cause) {
        if (file.size > 4 * 1024 * 1024) {
          throw cause;
        }
      }
      const path = `${campaignId}/note-${crypto.randomUUID()}.${extension}`;
      const { error } = await client.storage
        .from("campaign-media")
        .upload(path, uploadBlob, { upsert: false, contentType });
      if (error) throw error;
      return path;
    },
  };
}
function toPatch(
  patch: Record<string, any>,
  includeExtended = true,
  allowIdCard = true,
) {
  const names: Record<string, string> = {
    x: "surface_x",
    y: "surface_y",
    cardStyle: "card_style",
    pinColor: "pin_color",
    imagePath: "image_path",
    archivedAt: "archived_at",
    burn: "burn_config",
  };
  const allowed = new Set([
    "title",
    "body",
    "surface_x",
    "surface_y",
    "rotation",
    "card_style",
    "pin_color",
    "image_path",
    "archived_at",
    "color",
    "capabilities",
    ...(includeExtended ? ["media", "burn_config"] : []),
  ]);
  const entries = Object.entries(patch)
    .map(([key, value]) => {
      const mapped = names[key] ?? key;
      if (mapped === "media" && Array.isArray(value)) {
        return [
          mapped,
          value.map((m: any) => ({
            id: m.id,
            path: m.path,
            ...(m.caption ? { caption: m.caption } : {}),
            ...(typeof m.aspect === "number" ? { aspect: m.aspect } : {}),
          })),
        ];
      }
      if (mapped === "card_style" && !allowIdCard && value === "id_card") {
        return [mapped, "dossier"];
      }
      return [mapped, value];
    })
    .filter(([key, value]) => {
      if (!allowed.has(key as string)) return false;
      if (key === "burn_config" && value === undefined) return false;
      if (key === "media" && value === undefined) return false;
      return true;
    });
  return Object.fromEntries(entries);
}
