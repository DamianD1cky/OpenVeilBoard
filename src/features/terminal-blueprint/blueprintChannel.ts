import { requireSupabase } from "../../lib/supabase/client.ts";
import type { BlueprintChannelStatus } from "../../lib/diagnosticsRegistry.ts";

export interface BlueprintSyncSignal {
  catalogRev: number;
  updatedFloorId: string | null;
  floorRev: number;
}

export interface BlueprintTokenDragPacket {
  type: "token_drag";
  tokenId: string;
  floorId: string;
  x: number;
  y: number;
  senderId: string;
  seq: number;
}

export interface BlueprintRadarPingPacket {
  type: "radar_ping";
  floorId: string;
  x: number;
  y: number;
  senderId: string;
  senderName: string;
  createdAt: number;
}

export interface BlueprintChannelCallbacks {
  onSyncSignal: (signal: BlueprintSyncSignal) => void;
  onTokenDrag: (packet: BlueprintTokenDragPacket) => void;
  onRadarPing: (packet: BlueprintRadarPingPacket) => void;
  onStatusChange: (status: BlueprintChannelStatus) => void;
  onReconnect: () => void;
}

export interface BlueprintChannelHandle {
  sendTokenDrag(packet: Omit<BlueprintTokenDragPacket, "type" | "seq">): void;
  sendRadarPing(packet: Omit<BlueprintRadarPingPacket, "type">): boolean;
  dispose(): void;
}

const DRAG_MIN_INTERVAL_MS = 84; // ~12 Hz
const DRAG_MIN_DELTA_CELLS = 0.08;
const PING_MIN_INTERVAL_MS = 1000; // 1 / sec

export function createSupabaseBlueprintChannel(
  campaignId: string,
  callbacks: BlueprintChannelCallbacks,
): BlueprintChannelHandle {
  const client = requireSupabase();
  const channel = client.channel(`veilboard-blueprint:${campaignId}`, {
    config: { broadcast: { self: false } },
  });
  let disposed = false;
  let hasSubscribedOnce = false;
  let dragSeq = 0;
  let lastDragAt = 0;
  let lastDragPos: { tokenId: string; x: number; y: number } | null = null;
  let lastPingAt = 0;

  callbacks.onStatusChange("CONNECTING");

  channel.on(
    "postgres_changes",
    {
      event: "*",
      schema: "public",
      table: "blueprint_sync",
      filter: `campaign_id=eq.${campaignId}`,
    },
    (payload) => {
      if (disposed) return;
      const row = payload.new as Record<string, unknown> | null;
      if (!row) return;
      callbacks.onSyncSignal({
        catalogRev: Number(row.catalog_rev ?? 0),
        updatedFloorId:
          typeof row.updated_floor_id === "string"
            ? row.updated_floor_id
            : null,
        floorRev: Number(row.floor_rev ?? 0),
      });
    },
  );

  channel.on("broadcast", { event: "token_drag" }, (packet) => {
    if (disposed) return;
    const p = packet?.payload as Partial<BlueprintTokenDragPacket> | undefined;
    if (
      !p ||
      typeof p.tokenId !== "string" ||
      typeof p.floorId !== "string" ||
      typeof p.x !== "number" ||
      typeof p.y !== "number" ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      typeof p.senderId !== "string"
    ) {
      return;
    }
    callbacks.onTokenDrag({
      type: "token_drag",
      tokenId: p.tokenId,
      floorId: p.floorId,
      x: p.x,
      y: p.y,
      senderId: p.senderId,
      seq: Number(p.seq ?? 0),
    });
  });

  channel.on("broadcast", { event: "radar_ping" }, (packet) => {
    if (disposed) return;
    const p = packet?.payload as Partial<BlueprintRadarPingPacket> | undefined;
    if (
      !p ||
      typeof p.floorId !== "string" ||
      typeof p.x !== "number" ||
      typeof p.y !== "number" ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      typeof p.senderId !== "string"
    ) {
      return;
    }
    callbacks.onRadarPing({
      type: "radar_ping",
      floorId: p.floorId,
      x: p.x,
      y: p.y,
      senderId: p.senderId,
      senderName:
        typeof p.senderName === "string" ? p.senderName.slice(0, 24) : "OP",
      createdAt: Number(p.createdAt) || Date.now(),
    });
  });

  channel.subscribe((status) => {
    if (disposed) return;
    if (status === "SUBSCRIBED") {
      callbacks.onStatusChange("SUBSCRIBED");
      if (hasSubscribedOnce) {
        callbacks.onReconnect();
      } else {
        hasSubscribedOnce = true;
      }
    } else if (status === "TIMED_OUT" || status === "CLOSED") {
      callbacks.onStatusChange("RECONNECTING");
    } else if (status === "CHANNEL_ERROR") {
      callbacks.onStatusChange("ERROR");
    }
  });

  return {
    sendTokenDrag(packet) {
      if (disposed) return;
      const now = Date.now();
      if (now - lastDragAt < DRAG_MIN_INTERVAL_MS) return;
      if (
        lastDragPos &&
        lastDragPos.tokenId === packet.tokenId &&
        Math.hypot(packet.x - lastDragPos.x, packet.y - lastDragPos.y) <
          DRAG_MIN_DELTA_CELLS
      ) {
        return;
      }
      lastDragAt = now;
      lastDragPos = { tokenId: packet.tokenId, x: packet.x, y: packet.y };
      dragSeq += 1;
      void channel
        .send({
          type: "broadcast",
          event: "token_drag",
          payload: {
            type: "token_drag",
            ...packet,
            seq: dragSeq,
          },
        })
        .catch(() => {});
    },

    sendRadarPing(packet) {
      if (disposed) return false;
      const now = Date.now();
      if (now - lastPingAt < PING_MIN_INTERVAL_MS) return false;
      lastPingAt = now;
      void channel
        .send({
          type: "broadcast",
          event: "radar_ping",
          payload: {
            type: "radar_ping",
            ...packet,
          },
        })
        .catch(() => {});
      return true;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      void client.removeChannel(channel);
    },
  };
}
