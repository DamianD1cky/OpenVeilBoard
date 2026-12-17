import {
  registerBoardRealtimeDiagnostics,
  type RoomSyncHubStatus,
} from "../lib/diagnosticsRegistry.ts";
import { requireSupabase } from "../lib/supabase/client.ts";

export type { RoomSyncHubStatus };

export type PostgresChangeEvent = "INSERT" | "UPDATE" | "DELETE" | "*";

export interface PostgresChangeFilter {
  event: PostgresChangeEvent;
  schema: string;
  table: string;
  filter?: string;
}

export interface PostgresChangePayload {
  eventType?: string;
  schema?: string;
  table?: string;
  new?: Record<string, unknown> | null;
  old?: Record<string, unknown> | null;
}

export interface BroadcastPacket {
  event?: string;
  payload?: unknown;
}

export interface RealtimeChannelLike {
  on(
    type: "postgres_changes",
    filter: PostgresChangeFilter,
    callback: (payload: PostgresChangePayload) => void,
  ): RealtimeChannelLike;
  on(
    type: "broadcast",
    filter: { event: string },
    callback: (packet: BroadcastPacket) => void,
  ): RealtimeChannelLike;
  subscribe(callback?: (status: string, err?: Error) => void): RealtimeChannelLike;
  send(args: {
    type: "broadcast";
    event: string;
    payload: unknown;
  }): Promise<string>;
}

export interface RealtimeClientLike {
  channel(
    name: string,
    opts?: { config?: { broadcast?: { self?: boolean } } },
  ): RealtimeChannelLike;
  removeChannel(channel: RealtimeChannelLike): Promise<unknown>;
}

export interface RoomSyncHubOptions {
  client?: RealtimeClientLike;
  random?: () => number;
  maxBackoffMs?: number;
  baseBackoffMs?: number;
  wakeJitterMinMs?: number;
  wakeJitterMaxMs?: number;
  registerDiagnostics?: boolean;
}

export interface RoomSyncHubDiagnostics {
  hubStatus: RoomSyncHubStatus;
  activeChannelCount: number;
  reconnectCount: number;
  topic: string;
}

export interface RoomSyncHub {
  readonly campaignId: string;
  readonly topic: string;
  onPostgresChange(
    filter: PostgresChangeFilter,
    handler: (payload: PostgresChangePayload) => void,
  ): () => void;
  onBroadcast(
    event: string,
    handler: (payload: unknown) => void,
  ): () => void;
  sendBroadcast(event: string, payload: unknown): Promise<string>;
  onStatusChange(handler: (status: RoomSyncHubStatus) => void): () => void;
  onReconnect(handler: () => void): () => void;
  getStatus(): RoomSyncHubStatus;
  getDiagnostics(): RoomSyncHubDiagnostics;
  retry(): void;
  dispose(): void;
}

const DEFAULT_BASE_BACKOFF_MS = 1_000;
const DEFAULT_MAX_BACKOFF_MS = 30_000;
const DEFAULT_WAKE_JITTER_MIN_MS = 200;
const DEFAULT_WAKE_JITTER_MAX_MS = 1_200;

function postgresBindingKey(filter: PostgresChangeFilter): string {
  return `${filter.schema}:${filter.table}:${filter.event}:${filter.filter ?? ""}`;
}

export function createRoomSyncHub(
  campaignId: string,
  options: RoomSyncHubOptions = {},
): RoomSyncHub {
  const client: RealtimeClientLike =
    options.client ?? (requireSupabase() as unknown as RealtimeClientLike);
  const random = options.random ?? Math.random;
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const wakeJitterMinMs = options.wakeJitterMinMs ?? DEFAULT_WAKE_JITTER_MIN_MS;
  const wakeJitterMaxMs = options.wakeJitterMaxMs ?? DEFAULT_WAKE_JITTER_MAX_MS;
  const topic = `room:${campaignId}`;

  const postgresBindings = new Map<
    string,
    {
      filter: PostgresChangeFilter;
      handlers: Set<(payload: PostgresChangePayload) => void>;
    }
  >();
  const broadcastListeners = new Map<string, Set<(payload: unknown) => void>>();
  const statusListeners = new Set<(status: RoomSyncHubStatus) => void>();
  const reconnectListeners = new Set<() => void>();

  let currentChannel: RealtimeChannelLike | null = null;
  let boundPostgresKeys = new Set<string>();
  let status: RoomSyncHubStatus = "idle";
  let disposed = false;
  let hasSubscribedOnce = false;
  let pendingReconnectNotification = false;
  let reconnectAttempts = 0;
  let reconnectCount = 0;
  let mountGeneration = 0;
  let mountScheduled = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let wakeTimer: ReturnType<typeof setTimeout> | null = null;

  function setStatus(next: RoomSyncHubStatus) {
    if (status === next) return;
    status = next;
    for (const listener of statusListeners) {
      listener(next);
    }
  }

  function clearTimers() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (wakeTimer !== null) {
      clearTimeout(wakeTimer);
      wakeTimer = null;
    }
  }

  function computeWakeJitterMs(): number {
    const span = Math.max(0, wakeJitterMaxMs - wakeJitterMinMs);
    return Math.round(wakeJitterMinMs + random() * span);
  }

  function scheduleReconnect() {
    if (disposed || retryTimer !== null) return;
    const base = Math.min(maxBackoffMs, baseBackoffMs * 2 ** reconnectAttempts);
    reconnectAttempts += 1;
    const delayMs = Math.round(base * (0.75 + random() * 0.5));
    pendingReconnectNotification = true;
    setStatus("reconnecting");
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!disposed) {
        void mountChannel();
      }
    }, delayMs);
  }

  function scheduleMount() {
    if (disposed || mountScheduled) return;
    mountScheduled = true;
    queueMicrotask(() => {
      mountScheduled = false;
      if (!disposed) {
        void mountChannel();
      }
    });
  }

  async function teardownCurrentChannel(): Promise<void> {
    if (!currentChannel) return;
    const previous = currentChannel;
    currentChannel = null;
    boundPostgresKeys = new Set<string>();
    try {
      await client.removeChannel(previous);
    } catch {
      // Ignore cleanup errors on already-closed sockets.
    }
  }

  async function mountChannel(): Promise<void> {
    if (disposed) return;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    const generation = ++mountGeneration;
    setStatus(hasSubscribedOnce || reconnectAttempts > 0 ? "reconnecting" : "connecting");

    await teardownCurrentChannel();
    if (disposed || generation !== mountGeneration) return;

    const channel = client.channel(topic, {
      config: { broadcast: { self: false } },
    });
    const nextBoundKeys = new Set<string>();

    for (const [key, entry] of postgresBindings.entries()) {
      if (entry.handlers.size === 0) continue;
      nextBoundKeys.add(key);
      channel.on("postgres_changes", entry.filter, (payload) => {
        if (disposed || currentChannel !== channel) return;
        const activeEntry = postgresBindings.get(key);
        if (!activeEntry) return;
        for (const handler of [...activeEntry.handlers]) {
          handler(payload);
        }
      });
    }

    channel.on("broadcast", { event: "*" }, (packet) => {
      if (disposed || currentChannel !== channel) return;
      const eventName = typeof packet?.event === "string" ? packet.event : "";
      if (!eventName) return;
      const handlers = broadcastListeners.get(eventName);
      if (!handlers || handlers.size === 0) return;
      for (const handler of [...handlers]) {
        handler(packet.payload);
      }
    });

    currentChannel = channel;
    boundPostgresKeys = nextBoundKeys;

    channel.subscribe((channelStatus) => {
      if (disposed || currentChannel !== channel) return;
      if (channelStatus === "SUBSCRIBED") {
        const shouldNotifyReconnect =
          hasSubscribedOnce && pendingReconnectNotification;
        hasSubscribedOnce = true;
        reconnectAttempts = 0;
        pendingReconnectNotification = false;
        setStatus("subscribed");
        if (shouldNotifyReconnect) {
          reconnectCount += 1;
          for (const listener of [...reconnectListeners]) {
            listener();
          }
        }
      } else if (
        channelStatus === "TIMED_OUT" ||
        channelStatus === "CLOSED"
      ) {
        scheduleReconnect();
      } else if (channelStatus === "CHANNEL_ERROR") {
        setStatus("error");
        scheduleReconnect();
      }
    });
  }

  function scheduleWakeCheck() {
    if (disposed || wakeTimer !== null) return;
    const delayMs = computeWakeJitterMs();
    wakeTimer = setTimeout(() => {
      wakeTimer = null;
      if (disposed) return;
      if (status !== "subscribed") {
        reconnectAttempts = 0;
        pendingReconnectNotification = hasSubscribedOnce;
        void mountChannel();
      } else {
        for (const listener of [...reconnectListeners]) {
          listener();
        }
      }
    }, delayMs);
  }

  const onOnline = () => {
    if (disposed) return;
    scheduleWakeCheck();
  };

  const onOffline = () => {
    if (disposed) return;
    pendingReconnectNotification = hasSubscribedOnce;
    setStatus("offline");
  };

  const onVisibilityChange = () => {
    if (
      disposed ||
      typeof document === "undefined" ||
      document.visibilityState !== "visible"
    ) {
      return;
    }
    scheduleWakeCheck();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  const unregisterDiagnostics =
    options.registerDiagnostics === false
      ? () => {}
      : registerBoardRealtimeDiagnostics(() => ({
          hubStatus: status,
          activeChannelCount: currentChannel ? 1 : 0,
          reconnectCount,
        }));

  return {
    campaignId,
    topic,

    onPostgresChange(filter, handler) {
      if (disposed) return () => {};
      const key = postgresBindingKey(filter);
      let entry = postgresBindings.get(key);
      if (!entry) {
        entry = { filter: { ...filter }, handlers: new Set() };
        postgresBindings.set(key, entry);
      }
      entry.handlers.add(handler);
      if (!currentChannel || !boundPostgresKeys.has(key)) {
        scheduleMount();
      }
      return () => {
        const currentEntry = postgresBindings.get(key);
        if (!currentEntry) return;
        currentEntry.handlers.delete(handler);
        if (currentEntry.handlers.size === 0) {
          postgresBindings.delete(key);
        }
      };
    },

    onBroadcast(event, handler) {
      if (disposed) return () => {};
      let handlers = broadcastListeners.get(event);
      if (!handlers) {
        handlers = new Set();
        broadcastListeners.set(event, handlers);
      }
      handlers.add(handler);
      if (!currentChannel) {
        scheduleMount();
      }
      return () => {
        const currentHandlers = broadcastListeners.get(event);
        if (!currentHandlers) return;
        currentHandlers.delete(handler);
        if (currentHandlers.size === 0) {
          broadcastListeners.delete(event);
        }
      };
    },

    async sendBroadcast(event, payload) {
      if (disposed || !currentChannel) return "not_ready";
      return currentChannel.send({
        type: "broadcast",
        event,
        payload,
      });
    },

    onStatusChange(handler) {
      if (disposed) return () => {};
      statusListeners.add(handler);
      handler(status);
      return () => {
        statusListeners.delete(handler);
      };
    },

    onReconnect(handler) {
      if (disposed) return () => {};
      reconnectListeners.add(handler);
      return () => {
        reconnectListeners.delete(handler);
      };
    },

    getStatus() {
      return status;
    },

    getDiagnostics() {
      return {
        hubStatus: status,
        activeChannelCount: currentChannel ? 1 : 0,
        reconnectCount,
        topic,
      };
    },

    retry() {
      if (disposed) return;
      reconnectAttempts = 0;
      pendingReconnectNotification = hasSubscribedOnce;
      void mountChannel();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      mountGeneration += 1;
      clearTimers();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      unregisterDiagnostics();
      postgresBindings.clear();
      broadcastListeners.clear();
      statusListeners.clear();
      reconnectListeners.clear();
      void teardownCurrentChannel();
      status = "idle";
    },
  };
}
