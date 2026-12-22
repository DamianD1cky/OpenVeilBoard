import { canReadNote } from "../../domain/capabilityRegistry.ts";
import type { Member, Note } from "../../domain/types";
import type { BlueprintLabel } from "./types.ts";

export type NotePinStatus = "public" | "secret" | "archived" | "missing";

export interface ResolvedNotePin {
  label: BlueprintLabel;
  noteId: string;
  note: Note | null;
  title: string;
  snippet: string;
  status: NotePinStatus;
  isSecret: boolean;
  isArchived: boolean;
  imageUrl: string | null;
}

export interface HoveredNotePinState {
  labelId: string;
  noteId: string;
  clientX: number;
  clientY: number;
}

export function isNotePinLabel(label: BlueprintLabel): boolean {
  return Boolean(label.noteId && label.noteId.trim().length > 0);
}

export function isNoteSecretForPlayers(note: Note): boolean {
  return note.capabilities.some(
    (cap) =>
      cap.enabled && cap.type === "secret" && cap.data?.scope !== "all",
  );
}

export function canViewerSeeNotePin(
  label: BlueprintLabel,
  noteMap: ReadonlyMap<string, Note>,
  userId: string,
  role: Member["role"],
  previewAsPlayer: boolean,
): boolean {
  if (!isNotePinLabel(label)) return true;
  const effectiveRole: Member["role"] =
    role === "gm" && previewAsPlayer ? "player" : role;
  if (effectiveRole === "gm") return true;

  const note = noteMap.get(label.noteId!);
  if (!note) return false;
  if (previewAsPlayer) {
    return !isNoteSecretForPlayers(note);
  }
  return canReadNote(note, userId, role);
}

export function extractNotePreviewSnippet(
  body: string,
  maxChars = 220,
): string {
  const raw = String(body ?? "").trim();
  if (!raw) return "";

  const cleaned = raw
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/^```[^\n]*\n?/, "").replace(/\n?```$/, ""),
    )
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) =>
      alt ? `[图:${alt}]` : "[附件图片]",
    )
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*[-*+]\s+\[[xX]\]\s+/gm, "☑ ")
    .replace(/^\s*[-*+]\s+\[\s\]\s+/gm, "☐ ")
    .replace(/^\s*#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/==([^=\n]+)==/g, "$1")
    .replace(/(\*\*|__|\*|_|~~|`)/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export function resolveNotePin(
  label: BlueprintLabel,
  noteMap: ReadonlyMap<string, Note>,
): ResolvedNotePin | null {
  if (!isNotePinLabel(label)) return null;
  const noteId = label.noteId!;
  const note = noteMap.get(noteId) ?? null;
  if (!note) {
    return {
      label,
      noteId,
      note: null,
      title: label.text || "已失效档案",
      snippet: "关联便签已被删除或不可访问，GM 可在属性面板中重绑或移除此图钉。",
      status: "missing",
      isSecret: false,
      isArchived: false,
      imageUrl: null,
    };
  }
  const isSecret = isNoteSecretForPlayers(note);
  const isArchived = Boolean(note.archivedAt);
  const status: NotePinStatus = isSecret
    ? "secret"
    : isArchived
      ? "archived"
      : "public";
  const firstMediaUrl =
    note.media?.find((item) => Boolean(item.url))?.url ?? null;
  return {
    label,
    noteId,
    note,
    title: note.title.trim() || label.text || "未命名便签",
    snippet: extractNotePreviewSnippet(note.body),
    status,
    isSecret,
    isArchived,
    imageUrl: note.imageUrl || firstMediaUrl,
  };
}

export function buildVisibleNotePinMap(
  labels: BlueprintLabel[],
  noteMap: ReadonlyMap<string, Note>,
  userId: string,
  role: Member["role"],
  previewAsPlayer: boolean,
): Map<string, ResolvedNotePin> {
  const out = new Map<string, ResolvedNotePin>();
  for (const label of labels) {
    if (!isNotePinLabel(label)) continue;
    if (!canViewerSeeNotePin(label, noteMap, userId, role, previewAsPlayer)) {
      continue;
    }
    const resolved = resolveNotePin(label, noteMap);
    if (resolved) {
      out.set(label.id, resolved);
    }
  }
  return out;
}
