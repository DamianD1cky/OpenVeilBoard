export type TerminalChatRole = "gm" | "player" | "observer";

export interface TerminalChatMessage {
  id: string;
  campaignId: string;
  senderId: string;
  senderName: string;
  role: TerminalChatRole;
  text: string;
  createdAt: string;
  ts: string;
}

export type TerminalInputMode = "cmd" | "chat";

export type ParsedTerminalInput =
  | { kind: "empty" }
  | { kind: "chat"; text: string }
  | { kind: "command"; command: string }
  | { kind: "toggle_mode"; mode: TerminalInputMode };

const MAX_CHAT_LENGTH = 500;

export function formatChatTimestamp(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function roleChatTag(role: TerminalChatRole): "GM" | "PL" | "OBS" {
  if (role === "gm") return "GM";
  if (role === "player") return "PL";
  return "OBS";
}

export function roleChatTone(
  role: TerminalChatRole,
): "chat_gm" | "chat_pl" | "chat_obs" {
  if (role === "gm") return "chat_gm";
  if (role === "player") return "chat_pl";
  return "chat_obs";
}

export function roleChatSeparator(role: TerminalChatRole): string {
  if (role === "gm") return "»";
  if (role === "player") return ">";
  return "·";
}

export function formatChatBadge(
  role: TerminalChatRole,
  senderName: string,
): string {
  const cleanName =
    (senderName || "").trim() ||
    (role === "gm" ? "守秘人" : role === "player" ? "调查员" : "旁观者");
  return `${roleChatTag(role)} // ${cleanName}`;
}

export function formatChatPromptLabel(
  role: TerminalChatRole,
  mode: TerminalInputMode,
): string {
  if (mode === "cmd") return "C:\\VEILBOARD>";
  if (role === "gm") return "[GM::COMMS]»";
  if (role === "player") return "[PL::COMMS]>";
  return "[OBS::COMMS]·";
}

export function formatTerminalChatLine(message: TerminalChatMessage): {
  tone: "chat_gm" | "chat_pl" | "chat_obs";
  badge: string;
  text: string;
  plainText: string;
} {
  const badge = formatChatBadge(message.role, message.senderName);
  const sep = roleChatSeparator(message.role);
  return {
    tone: roleChatTone(message.role),
    badge,
    text: `${sep} ${message.text}`,
    plainText: `[${badge}] ${sep} ${message.text}`,
  };
}

export function createTerminalChatMessage(params: {
  campaignId: string;
  senderId: string;
  senderName: string;
  role: TerminalChatRole;
  text: string;
  id?: string;
  now?: Date;
}): TerminalChatMessage {
  const now = params.now ?? new Date();
  const cleanText = params.text.trim().slice(0, MAX_CHAT_LENGTH);
  return {
    id:
      params.id ??
      (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `chat-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`),
    campaignId: params.campaignId,
    senderId: params.senderId,
    senderName: params.senderName.trim() || "成员",
    role: params.role,
    text: cleanText,
    createdAt: now.toISOString(),
    ts: formatChatTimestamp(now),
  };
}

export function sanitizeTerminalChatMessage(
  raw: unknown,
  expectedCampaignId?: string,
): TerminalChatMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const id = typeof candidate.id === "string" ? candidate.id.trim() : "";
  const campaignId =
    typeof candidate.campaignId === "string" ? candidate.campaignId.trim() : "";
  const senderId =
    typeof candidate.senderId === "string" ? candidate.senderId.trim() : "";
  const senderName =
    typeof candidate.senderName === "string" ? candidate.senderName.trim() : "";
  const role =
    candidate.role === "gm" ||
    candidate.role === "player" ||
    candidate.role === "observer"
      ? candidate.role
      : null;
  const text =
    typeof candidate.text === "string"
      ? candidate.text.trim().slice(0, MAX_CHAT_LENGTH)
      : "";
  if (!id || !campaignId || !role || !text) return null;
  if (expectedCampaignId && campaignId !== expectedCampaignId) return null;
  const createdAt =
    typeof candidate.createdAt === "string" && candidate.createdAt
      ? candidate.createdAt
      : new Date().toISOString();
  const ts =
    typeof candidate.ts === "string" && /^\d{2}:\d{2}:\d{2}$/.test(candidate.ts)
      ? candidate.ts
      : formatChatTimestamp(new Date(createdAt));
  return {
    id,
    campaignId,
    senderId: senderId || "unknown",
    senderName: senderName || "成员",
    role,
    text,
    createdAt,
    ts,
  };
}

export function parseTerminalChatInput(
  raw: string,
  inputMode: TerminalInputMode,
): ParsedTerminalInput {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "empty" };

  if (inputMode === "chat") {
    if (trimmed.startsWith("/")) {
      const rest = trimmed.slice(1).trim();
      const head = rest.split(/\s+/)[0]?.toLowerCase() ?? "";
      if (!rest || head === "cmd" || head === "dos") {
        return { kind: "toggle_mode", mode: "cmd" };
      }
      if (head === "chat" && rest.split(/\s+/).length === 1) {
        return { kind: "toggle_mode", mode: "chat" };
      }
      return { kind: "command", command: rest };
    }
    return { kind: "chat", text: trimmed };
  }

  const lower = trimmed.toLowerCase();
  if (lower === "chat" || lower === "say") {
    return { kind: "toggle_mode", mode: "chat" };
  }
  if (lower === "cmd" || lower === "dos") {
    return { kind: "toggle_mode", mode: "cmd" };
  }

  const explicitPrefixMatch = trimmed.match(/^(?:say|chat|msg|s)\s+([\s\S]+)$/i);
  if (explicitPrefixMatch) {
    const body = explicitPrefixMatch[1].trim();
    return body ? { kind: "chat", text: body } : { kind: "empty" };
  }

  const symbolPrefixMatch = trimmed.match(/^[:：']\s*([\s\S]+)$/);
  if (symbolPrefixMatch) {
    const body = symbolPrefixMatch[1].trim();
    return body ? { kind: "chat", text: body } : { kind: "empty" };
  }

  if (/^[^\x00-\x7F]/.test(trimmed)) {
    return { kind: "chat", text: trimmed };
  }

  return { kind: "command", command: trimmed };
}
