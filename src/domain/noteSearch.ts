import type { Note, NoteEdge } from "./types";
import { canReadNote } from "./capabilityRegistry.ts";
import { parseEdgeLabel, type EdgeDirection } from "./edgeRelations.ts";

export type SearchScope = "all" | "active" | "archived";
export type SearchMatchReason = "title" | "body" | "edge" | "id";

export interface NoteRelationItem {
  edge: NoteEdge;
  otherId: string;
  otherTitle: string;
  otherReadable: boolean;
  otherArchived: boolean;
  labelText: string;
  direction: EdgeDirection;
  relationArrow: "→" | "←" | "↔" | "—";
}

export interface NoteSearchResult {
  note: Note;
  shortId: string;
  archived: boolean;
  reasons: SearchMatchReason[];
  snippet: string;
  matchedEdgeLabels: string[];
  relationCount: number;
  score: number;
}

export function formatShortNoteId(id: string): string {
  const clean = String(id || "").trim();
  if (clean.length <= 8) return clean;
  return clean.slice(0, 6);
}

export function stripNotePreview(raw: string): string {
  return String(raw || "")
    .replace(/```[\s\S]*?```/g, "[CODE]")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "[IMG]")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>*\-\s]+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractMatchSnippet(body: string, query: string, maxLen = 84): string {
  const clean = stripNotePreview(body);
  if (!clean) return "";
  const q = query.trim().toLowerCase();
  if (!q) {
    return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
  }
  const idx = clean.toLowerCase().indexOf(q);
  if (idx < 0) {
    return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
  }
  const start = Math.max(0, idx - 22);
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

export function listNoteRelations(
  noteId: string,
  allNotes: Note[],
  edges: NoteEdge[],
  userId: string,
  role: string,
): NoteRelationItem[] {
  const noteMap = new Map(allNotes.map((item) => [item.id, item]));
  const result: NoteRelationItem[] = [];
  for (const edge of edges) {
    if (edge.fromNoteId !== noteId && edge.toNoteId !== noteId) continue;
    const isOutgoing = edge.fromNoteId === noteId;
    const otherId = isOutgoing ? edge.toNoteId : edge.fromNoteId;
    const other = noteMap.get(otherId);
    const otherReadable = other ? canReadNote(other, userId, role) : false;
    const parsed = parseEdgeLabel(edge.label);
    let relationArrow: "→" | "←" | "↔" | "—" = "—";
    if (parsed.direction === "both") {
      relationArrow = "↔";
    } else if (parsed.direction === "forward") {
      relationArrow = isOutgoing ? "→" : "←";
    }
    result.push({
      edge,
      otherId,
      otherTitle: other
        ? otherReadable
          ? other.title || "(无标题)"
          : "机密档案"
        : "已移除档案",
      otherReadable,
      otherArchived: Boolean(other?.archivedAt),
      labelText: parsed.text || "关联线索",
      direction: parsed.direction,
      relationArrow,
    });
  }
  return result;
}

export function searchNotes(
  notes: Note[],
  edges: NoteEdge[],
  query: string,
  auth: { userId: string; role: string },
  scope: SearchScope = "all",
): NoteSearchResult[] {
  const q = query.trim().toLowerCase();
  const idQuery = q.startsWith("id:") ? q.slice(3).trim() : q;
  const edgesByNote = new Map<string, NoteEdge[]>();
  for (const edge of edges) {
    const fromList = edgesByNote.get(edge.fromNoteId);
    if (fromList) fromList.push(edge);
    else edgesByNote.set(edge.fromNoteId, [edge]);
    const toList = edgesByNote.get(edge.toNoteId);
    if (toList) toList.push(edge);
    else edgesByNote.set(edge.toNoteId, [edge]);
  }

  const results: NoteSearchResult[] = [];
  for (const note of notes) {
    const archived = Boolean(note.archivedAt);
    if (scope === "active" && archived) continue;
    if (scope === "archived" && !archived) continue;
    if (!canReadNote(note, auth.userId, auth.role)) continue;

    const connectedEdges = edgesByNote.get(note.id) ?? [];
    const titleLower = (note.title || "").toLowerCase();
    const bodyPlain = stripNotePreview(note.body || "");
    const bodyLower = bodyPlain.toLowerCase();
    const idLower = note.id.toLowerCase();

    const matchedEdgeLabels: string[] = [];
    for (const edge of connectedEdges) {
      const parsed = parseEdgeLabel(edge.label);
      if (parsed.text && q && parsed.text.toLowerCase().includes(q)) {
        if (!matchedEdgeLabels.includes(parsed.text)) {
          matchedEdgeLabels.push(parsed.text);
        }
      }
    }

    const reasons: SearchMatchReason[] = [];
    let score = archived ? 0 : 10;

    if (!q) {
      results.push({
        note,
        shortId: formatShortNoteId(note.id),
        archived,
        reasons,
        snippet: extractMatchSnippet(note.body, ""),
        matchedEdgeLabels,
        relationCount: connectedEdges.length,
        score,
      });
      continue;
    }

    if (idQuery && (idLower === idQuery || idLower.startsWith(idQuery))) {
      reasons.push("id");
      score += idLower === idQuery ? 120 : 75;
    }
    if (titleLower === q) {
      reasons.push("title");
      score += 100;
    } else if (titleLower.includes(q)) {
      reasons.push("title");
      score += titleLower.startsWith(q) ? 80 : 60;
    }
    if (matchedEdgeLabels.length > 0) {
      reasons.push("edge");
      score += 45;
    }
    if (bodyLower.includes(q)) {
      reasons.push("body");
      score += 30;
    }

    if (reasons.length > 0) {
      results.push({
        note,
        shortId: formatShortNoteId(note.id),
        archived,
        reasons,
        snippet: extractMatchSnippet(note.body, query),
        matchedEdgeLabels,
        relationCount: connectedEdges.length,
        score,
      });
    }
  }

  return results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    return a.note.layer - b.note.layer || a.note.createdAt.localeCompare(b.note.createdAt);
  });
}
