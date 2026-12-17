import { supabase } from "../../lib/supabase/client";
import type { RoomSyncHub } from "../../data/roomSyncHub";
import {
  sanitizeTerminalChatMessage,
  type TerminalChatMessage,
} from "./terminalChat";

const MAX_CACHED_MESSAGES = 60;

function storageKey(campaignId: string): string {
  return `veilboard:terminal-chat:${campaignId}`;
}

export function loadCachedTerminalChat(
  campaignId: string,
): TerminalChatMessage[] {
  try {
    const raw = window.localStorage.getItem(storageKey(campaignId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => sanitizeTerminalChatMessage(item, campaignId))
      .filter((item): item is TerminalChatMessage => Boolean(item))
      .slice(-MAX_CACHED_MESSAGES);
  } catch {
    return [];
  }
}

function appendCachedTerminalChat(
  campaignId: string,
  message: TerminalChatMessage,
): TerminalChatMessage[] {
  const existing = loadCachedTerminalChat(campaignId);
  if (existing.some((item) => item.id === message.id)) {
    return existing;
  }
  const next = [...existing, message].slice(-MAX_CACHED_MESSAGES);
  try {
    window.localStorage.setItem(storageKey(campaignId), JSON.stringify(next));
  } catch {}
  return next;
}

export interface TerminalChatChannelHandle {
  send: (message: TerminalChatMessage) => Promise<{ ok: boolean; error?: string }>;
  dispose: () => void;
}

export function createTerminalChatChannel(options: {
  campaignId: string;
  demo: boolean;
  hub?: RoomSyncHub | null;
  enabled?: boolean;
  onMessage: (message: TerminalChatMessage) => void;
}): TerminalChatChannelHandle {
  const { campaignId, demo, hub = null, enabled = true, onMessage } = options;
  if (!enabled) {
    return {
      async send() {
        return { ok: false, error: "当前台面模式未启用终端聊天频道。" };
      },
      dispose() {},
    };
  }
  const seenIds = new Set<string>(
    loadCachedTerminalChat(campaignId).map((item) => item.id),
  );
  let disposed = false;

  const deliver = (raw: unknown) => {
    if (disposed) return;
    const msg = sanitizeTerminalChatMessage(raw, campaignId);
    if (!msg || seenIds.has(msg.id)) return;
    seenIds.add(msg.id);
    appendCachedTerminalChat(campaignId, msg);
    onMessage(msg);
  };

  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(`veilboard-chat:${campaignId}`);
      bc.onmessage = (event) => deliver(event.data);
    } catch {
      bc = null;
    }
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== storageKey(campaignId) || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue);
      if (Array.isArray(parsed)) {
        for (const item of parsed) deliver(item);
      }
    } catch {}
  };
  window.addEventListener("storage", onStorage);

  let realtimeChannel: ReturnType<NonNullable<typeof supabase>["channel"]> | null =
    null;
  let realtimeReady = false;
  let unsubscribeHub: (() => void) | null = null;
  if (!demo && hub) {
    unsubscribeHub = hub.onBroadcast("terminal_chat", (payload) => {
      deliver(payload);
    });
  } else if (!demo && supabase) {
    realtimeChannel = supabase.channel(`veilboard-chat:${campaignId}`, {
      config: { broadcast: { self: false } },
    });
    realtimeChannel
      .on("broadcast", { event: "terminal_chat" }, (packet) => {
        deliver(packet?.payload);
      })
      .subscribe((status) => {
        realtimeReady = status === "SUBSCRIBED";
      });
  }

  return {
    async send(message) {
      const sanitized = sanitizeTerminalChatMessage(message, campaignId);
      if (!sanitized) return { ok: false, error: "消息内容为空或格式无效。" };
      if (!seenIds.has(sanitized.id)) {
        seenIds.add(sanitized.id);
        appendCachedTerminalChat(campaignId, sanitized);
        onMessage(sanitized);
      }
      try {
        bc?.postMessage(sanitized);
      } catch {}
      if (!demo && hub) {
        try {
          const status = await hub.sendBroadcast("terminal_chat", sanitized);
          if (status !== "ok" && hub.getStatus() === "subscribed") {
            return { ok: false, error: "实时广播发送失败，请检查网络连接。" };
          }
        } catch (cause) {
          return {
            ok: false,
            error:
              cause instanceof Error ? cause.message : "实时广播发送失败。",
          };
        }
      } else if (!demo && realtimeChannel) {
        try {
          const status = await realtimeChannel.send({
            type: "broadcast",
            event: "terminal_chat",
            payload: sanitized,
          });
          if (status !== "ok" && realtimeReady) {
            return { ok: false, error: "实时广播发送失败，请检查网络连接。" };
          }
        } catch (cause) {
          return {
            ok: false,
            error:
              cause instanceof Error ? cause.message : "实时广播发送失败。",
          };
        }
      }
      return { ok: true };
    },
    dispose() {
      disposed = true;
      window.removeEventListener("storage", onStorage);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
      if (unsubscribeHub) {
        unsubscribeHub();
        unsubscribeHub = null;
      }
      if (realtimeChannel && supabase) {
        void supabase.removeChannel(realtimeChannel);
      }
    },
  };
}
