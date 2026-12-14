import type { Note, NoteEdge } from "../../domain/types";
import type { DiceRoll } from "../dice/types";
import { canReadNote } from "../../domain/capabilityRegistry.ts";
import {
  formatShortNoteId,
  listNoteRelations,
  searchNotes,
  type SearchScope,
} from "../../domain/noteSearch.ts";
import { readRegisteredDiagnostics } from "../../lib/diagnosticsRegistry.ts";

export type DosLogTone =
  | "sys"
  | "cmd"
  | "ok"
  | "warn"
  | "error"
  | "dice"
  | "dim"
  | "chat_gm"
  | "chat_pl"
  | "chat_obs";

export interface DosLogEntry {
  id: string;
  ts: string;
  tone: DosLogTone;
  text: string;
  badge?: string;
}

export interface DosWriteOutcome {
  ok: boolean;
  error?: string;
  conflict?: boolean;
  unchanged?: boolean;
  edgeCreated?: boolean;
  edgeId?: string;
  value?: number;
  segments?: number;
}

export interface DosAuthContext {
  userId: string;
  role: "gm" | "player" | "observer";
}

export type NoteRefResolution =
  | { status: "found"; note: Note; index1: number }
  | { status: "ambiguous"; candidates: Array<{ note: Note; index1: number }> }
  | { status: "not_found" };

export interface ClockRefItem {
  note: Note;
  capId: string;
  name: string;
  value: number;
  segments: number;
  index1: number;
}

export type ClockRefResolution =
  | { status: "found"; clock: ClockRefItem }
  | { status: "ambiguous"; candidates: ClockRefItem[] }
  | { status: "not_found" };

export interface DosCommandContext {
  notes: Note[];
  edges: NoteEdge[];
  recentRolls?: DiceRoll[];
  roomName: string;
  joinCode: string;
  role: "gm" | "player" | "observer";
  userId: string;
  userName: string;
  clockText: string;
  musicPlaying: boolean;
  canEditNote: (note: Note) => boolean;
  onOpenNote: (id: string) => void;
  onEditNote: (id: string) => void;
  onOpenNewNote: () => void;
  onQuickCreateNote: (title: string, body: string) => Promise<Note | null>;
  onRoll: (notation: string, label: string) => Promise<DiceRoll | null>;
  onLinkNotes: (
    fromId: string,
    toId: string,
    label?: string,
  ) => Promise<DosWriteOutcome | boolean>;
  onUnlinkNotes: (
    fromId: string,
    toId: string,
  ) => Promise<DosWriteOutcome | boolean>;
  onStepClock: (
    noteId: string,
    capId: string,
    delta: number,
  ) => Promise<DosWriteOutcome | boolean | void> | DosWriteOutcome | boolean | void;
  onArchiveNote: (
    id: string,
    archive: boolean,
  ) => Promise<DosWriteOutcome | boolean | void> | DosWriteOutcome | boolean | void;
  onDeleteNote: (
    id: string,
  ) => Promise<DosWriteOutcome | boolean | void> | DosWriteOutcome | boolean | void;
  onSwitchTerminalPreset: (mode: "green" | "amber" | "ice") => void;
  onExitTerminal: () => void;
  onCloseMap?: () => void;
  onSelectMapFloor?: (
    floorCode: string,
  ) =>
    | Promise<{ ok: boolean; message: string }>
    | { ok: boolean; message: string };
  getMapStatus?: () => string;
  onOpenOverlay: (
    target:
      | "clock"
      | "music"
      | "dice"
      | "surface"
      | "room"
      | "account"
      | "map"
      | "archive"
      | "search",
  ) => void;
}

export interface DosCommandResult {
  lines: Array<{ tone: DosLogTone; text: string }>;
  clear?: boolean;
}

export const DOS_COMMANDS = [
  "help",
  "say",
  "chat",
  "ls",
  "dir",
  "find",
  "search",
  "links",
  "rel",
  "open",
  "cat",
  "edit",
  "new",
  "touch",
  "roll",
  "r",
  "rolls",
  "history",
  "link",
  "unlink",
  "clock",
  "archive",
  "restore",
  "rm",
  "theme",
  "physical",
  "exit",
  "map",
  "music",
  "time",
  "sys",
  "account",
  "status",
  "whoami",
  "clear",
  "cls",
] as const;

const OBSERVER_BLOCKED_COMMANDS = new Set([
  "edit",
  "new",
  "touch",
  "roll",
  "r",
  "link",
  "unlink",
  "archive",
  "restore",
  "rm",
  "del",
]);

const NON_GM_BLOCKED_COMMANDS = new Set([
  "physical",
  "tabletop",
  "exit",
]);

function normalizeWriteOutcome(
  raw: DosWriteOutcome | boolean | void,
): DosWriteOutcome {
  if (raw === false) return { ok: false };
  if (raw && typeof raw === "object" && "ok" in raw) return raw;
  return { ok: true };
}

function formatWriteFailure(actionLabel: string, outcome: DosWriteOutcome): {
  tone: DosLogTone;
  text: string;
} {
  if (outcome.conflict) {
    return {
      tone: "warn",
      text: `CONFLICT // ${actionLabel}冲突：${outcome.error || "房间中该项已被其他成员更新，请核对最新状态后重试"}`,
    };
  }
  return {
    tone: "error",
    text: `ERR // ${actionLabel}失败：${outcome.error || "请检查权限或网络连接后重试"}`,
  };
}

function displayNoteTitle(
  note: Note,
  auth?: DosAuthContext,
): string {
  if (auth && !canReadNote(note, auth.userId, auth.role)) {
    return "机密档案";
  }
  return note.title || "(无标题)";
}

function formatCandidateLines(
  candidates: Array<{ note: Note; index1: number }>,
  prefix: string,
  auth?: DosAuthContext,
): Array<{ tone: DosLogTone; text: string }> {
  return candidates.slice(0, 8).map(({ note, index1 }) => {
    const idx = `${prefix}${String(index1).padStart(2, "0")}`;
    const shortId = formatShortNoteId(note.id);
    return {
      tone: "sys" as const,
      text: `  [${idx}] id:${shortId}  ${displayNoteTitle(note, auth)}`,
    };
  });
}

export function nowStamp(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function sortDesktopNotes(notes: Note[]): Note[] {
  return [...notes]
    .filter((n) => !n.archivedAt)
    .sort((a, b) => a.layer - b.layer || a.createdAt.localeCompare(b.createdAt));
}

export function sortArchivedNotes(notes: Note[]): Note[] {
  return [...notes]
    .filter((n) => Boolean(n.archivedAt))
    .sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? ""));
}

export function noteStyleExt(note: Note): { code: string; ext: string } {
  switch (note.cardStyle) {
    case "dossier":
      return { code: "DOSSIER", ext: "LOG" };
    case "urgent":
      return { code: "ALERT", ext: "ERR" };
    case "polaroid":
      return { code: "CAM_FEED", ext: "RAW" };
    case "id_card":
      return { code: "CREDENTIAL", ext: "KEY" };
    default:
      return { code: "FILE", ext: "DAT" };
  }
}

export function formatDosFilename(note: Note, index1Based: number): string {
  const idx = String(index1Based).padStart(2, "0");
  const { ext } = noteStyleExt(note);
  const ascii = (note.title || "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 10)
    .toUpperCase();
  const base = ascii || `DOC_${idx}`;
  return `${idx}_${base}.${ext}`;
}

export function renderAsciiBar(value: number, segments: number): string {
  const segs = Math.max(2, Math.min(24, Math.round(segments) || 6));
  const val = Math.max(0, Math.min(segs, Math.round(value) || 0));
  const width = Math.min(segs, 12);
  const filled = segs <= 12 ? val : Math.round((val / segs) * width);
  return `[${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}] ${val}/${segs}`;
}

export function parseDosTokens(raw: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === "\\" && i + 1 < raw.length && raw[i + 1] === quote) {
        cur += quote;
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

export function resolveNoteRefDetailed(
  orderedNotes: Note[],
  query: string,
  auth?: DosAuthContext,
): NoteRefResolution {
  const q = query.trim();
  if (!q) return { status: "not_found" };

  const indexed = orderedNotes.map((note, idx) => ({ note, index1: idx + 1 }));
  const lower = q.toLowerCase();

  if (lower.startsWith("id:")) {
    const idToken = lower.slice(3).trim();
    if (!idToken) return { status: "not_found" };
    const exactId = indexed.filter((item) => item.note.id.toLowerCase() === idToken);
    if (exactId.length === 1) return { status: "found", ...exactId[0] };
    const prefixId = indexed.filter((item) =>
      item.note.id.toLowerCase().startsWith(idToken),
    );
    if (prefixId.length === 1) return { status: "found", ...prefixId[0] };
    if (prefixId.length > 1) return { status: "ambiguous", candidates: prefixId };
    return { status: "not_found" };
  }

  const idxMatch = /^#?(\d+)$/.exec(q);
  if (idxMatch) {
    const idx = Number.parseInt(idxMatch[1], 10);
    if (idx >= 1 && idx <= indexed.length) {
      return { status: "found", ...indexed[idx - 1] };
    }
    return { status: "not_found" };
  }

  const exactId = indexed.filter((item) => item.note.id.toLowerCase() === lower);
  if (exactId.length === 1) return { status: "found", ...exactId[0] };

  const prefixId = indexed.filter((item) =>
    item.note.id.toLowerCase().startsWith(lower),
  );
  if (prefixId.length === 1) return { status: "found", ...prefixId[0] };
  if (prefixId.length > 1) return { status: "ambiguous", candidates: prefixId };

  const readableIndexed = auth
    ? indexed.filter((item) => canReadNote(item.note, auth.userId, auth.role))
    : indexed;

  const exactTitle = readableIndexed.filter(
    (item) => item.note.title.trim().toLowerCase() === lower,
  );
  if (exactTitle.length === 1) return { status: "found", ...exactTitle[0] };
  if (exactTitle.length > 1) return { status: "ambiguous", candidates: exactTitle };

  const partialTitle = readableIndexed.filter((item) =>
    item.note.title.toLowerCase().includes(lower),
  );
  if (partialTitle.length === 1) return { status: "found", ...partialTitle[0] };
  if (partialTitle.length > 1) {
    return { status: "ambiguous", candidates: partialTitle };
  }

  const byFilename = readableIndexed.filter((item) =>
    formatDosFilename(item.note, item.index1).toLowerCase().includes(lower),
  );
  if (byFilename.length === 1) return { status: "found", ...byFilename[0] };
  if (byFilename.length > 1) return { status: "ambiguous", candidates: byFilename };

  return { status: "not_found" };
}

export function resolveNoteRef(
  orderedNotes: Note[],
  query: string,
  auth?: DosAuthContext,
): Note | null {
  const res = resolveNoteRefDetailed(orderedNotes, query, auth);
  return res.status === "found" ? res.note : null;
}

export function resolveClockRef(
  clocks: ClockRefItem[],
  query: string,
): ClockRefResolution {
  if (!clocks.length) return { status: "not_found" };
  const q = query.trim();
  if (!q) {
    if (clocks.length === 1) return { status: "found", clock: clocks[0] };
    return { status: "ambiguous", candidates: clocks };
  }
  const lower = q.toLowerCase();
  if (lower.startsWith("id:")) {
    const token = lower.slice(3).trim();
    if (!token) return { status: "not_found" };
    const exact = clocks.filter(
      (item) =>
        item.capId.toLowerCase() === token ||
        `${item.note.id}:${item.capId}`.toLowerCase() === token,
    );
    if (exact.length === 1) return { status: "found", clock: exact[0] };
    const prefix = clocks.filter(
      (item) =>
        item.capId.toLowerCase().startsWith(token) ||
        `${item.note.id}:${item.capId}`.toLowerCase().startsWith(token),
    );
    if (prefix.length === 1) return { status: "found", clock: prefix[0] };
    if (prefix.length > 1) return { status: "ambiguous", candidates: prefix };
    return { status: "not_found" };
  }
  const cIdx = /^c?#?(\d+)$/i.exec(q);
  if (cIdx) {
    const idx = Number.parseInt(cIdx[1], 10);
    if (idx >= 1 && idx <= clocks.length) {
      return { status: "found", clock: clocks[idx - 1] };
    }
    return { status: "not_found" };
  }
  const exact = clocks.filter(
    (item) =>
      item.name.trim().toLowerCase() === lower ||
      item.note.title.trim().toLowerCase() === lower,
  );
  if (exact.length === 1) return { status: "found", clock: exact[0] };
  if (exact.length > 1) return { status: "ambiguous", candidates: exact };

  const partial = clocks.filter(
    (item) =>
      item.name.toLowerCase().includes(lower) ||
      item.note.title.toLowerCase().includes(lower),
  );
  if (partial.length === 1) return { status: "found", clock: partial[0] };
  if (partial.length > 1) return { status: "ambiguous", candidates: partial };

  return { status: "not_found" };
}

export function completeDosInput(
  raw: string,
  notes: Note[],
  auth?: DosAuthContext,
): string | null {
  const trimmedStart = raw.trimStart();
  if (!trimmedStart) return null;
  const activeNotes = sortDesktopNotes(notes);
  const hasTrailingSpace = /\s$/.test(raw);
  const parts = parseDosTokens(trimmedStart);
  const availableCommands = !auth
    ? DOS_COMMANDS
    : auth.role === "observer"
      ? DOS_COMMANDS.filter(
          (c) =>
            !OBSERVER_BLOCKED_COMMANDS.has(c) &&
            !NON_GM_BLOCKED_COMMANDS.has(c),
        )
      : auth.role !== "gm"
        ? DOS_COMMANDS.filter((c) => !NON_GM_BLOCKED_COMMANDS.has(c))
        : DOS_COMMANDS;
  if (parts.length === 1 && !hasTrailingSpace) {
    const prefix = parts[0].toLowerCase();
    const hit = availableCommands.find((c) => c.startsWith(prefix) && c !== prefix);
    return hit ? `${hit} ` : null;
  }
  const cmd = parts[0].toLowerCase();
  if (auth?.role === "observer" && OBSERVER_BLOCKED_COMMANDS.has(cmd)) {
    return null;
  }
  if (auth && auth.role !== "gm" && NON_GM_BLOCKED_COMMANDS.has(cmd)) {
    return null;
  }
  if (cmd === "map") {
    const subPrefix = hasTrailingSpace ? "" : parts[parts.length - 1].toLowerCase();
    const subCandidates = ["close", "status"];
    const subHit = subCandidates.find(
      (candidate) => candidate.startsWith(subPrefix) && candidate !== subPrefix,
    );
    return subHit ? `map ${subHit}` : null;
  }
  if (
    [
      "open",
      "cat",
      "edit",
      "archive",
      "rm",
      "link",
      "unlink",
      "links",
      "rel",
      "clock",
    ].includes(cmd)
  ) {
    const targetPrefix = hasTrailingSpace ? "" : parts[parts.length - 1].toLowerCase();
    const candidates = activeNotes.flatMap((n, i) => {
      const readable = !auth || canReadNote(n, auth.userId, auth.role);
      if (!readable) return [];
      return [
        {
          idx: String(i + 1).padStart(2, "0"),
          title: n.title,
          shortId: `id:${formatShortNoteId(n.id)}`,
        },
      ];
    });
    const match = candidates.find(
      (c) =>
        c.idx.startsWith(targetPrefix) ||
        c.shortId.toLowerCase().startsWith(targetPrefix) ||
        c.title.toLowerCase().startsWith(targetPrefix),
    );
    if (!match) return null;
    const baseParts = hasTrailingSpace ? parts : parts.slice(0, -1);
    const completed = match.title.includes(" ")
      ? `"${match.title}"`
      : match.idx;
    return `${baseParts.join(" ")} ${completed}`;
  }
  if (cmd === "theme") {
    const prefix = hasTrailingSpace ? "" : parts[parts.length - 1].toLowerCase();
    const mode = ["green", "amber", "ice"].find((m) => m.startsWith(prefix));
    return mode ? `theme ${mode}` : null;
  }
  return null;
}

export async function executeDosCommand(
  raw: string,
  ctx: DosCommandContext,
): Promise<DosCommandResult> {
  const tokens = parseDosTokens(raw.trim());
  if (!tokens.length) return { lines: [] };
  const cmd = tokens[0].toLowerCase();
  const args = tokens.slice(1);
  const auth: DosAuthContext = { userId: ctx.userId, role: ctx.role };
  const activeNotes = sortDesktopNotes(ctx.notes);
  const archivedNotes = sortArchivedNotes(ctx.notes);

  if (cmd === "clear" || cmd === "cls") {
    return { clear: true, lines: [] };
  }

  if (cmd === "help" || cmd === "?") {
    return {
      lines: [
        { tone: "ok", text: "=== VEIL-OS DOS COMMAND REFERENCE ===" },
        { tone: "sys", text: "  say <内容> / chat        房间终端发言（GM/PL 自动区分前缀，也可直接输中文）" },
        { tone: "sys", text: "  ls [-a]                  列出桌面电子档案（-a 含归档）" },
        { tone: "sys", text: "  find [关键词] [-a]       检索标题、正文与关系标签（无参打开检索窗）" },
        { tone: "sys", text: "  links [档案]             查看指定档案的关联关系或全桌连线" },
        { tone: "sys", text: "  open / cat <编号|标题|id:> 打开阅读指定档案" },
        { tone: "sys", text: "  edit <档案>              进入编辑模式" },
        { tone: "sys", text: "  new <标题> [正文]        在桌面快速新建电子档案" },
        { tone: "sys", text: "  r / roll <公式> [原因]   投掷骰子并同步房间（如 r 1d100 侦查）" },
        { tone: "sys", text: "  rolls [关键词]           查看本次会话近期投骰记录" },
        { tone: "sys", text: "  link <A> <B> [标签]      连接两份档案；unlink <A> <B> 断开" },
        { tone: "sys", text: "  clock [编号|名称] [+1|-1] 查看或推进事件进度钟" },
        { tone: "sys", text: "  archive <档案> [-y] / restore <档案>  归档或恢复档案" },
        { tone: "sys", text: "  rm <档案> -y             永久删除档案（支持 id: 前缀锁定）" },
        { tone: "sys", text: "  theme <green|amber|ice>  切换荧光屏配色" },
        { tone: "sys", text: "  map [close|status|楼层]  打开/关闭工程蓝图、查看状态或切楼层" },
        { tone: "sys", text: "  music / time / sys       打开音频、时钟或系统设置" },
        ...(ctx.role === "gm"
          ? [{ tone: "sys" as const, text: "  physical / exit          切回 3D 真实台面（仅 GM）" }]
          : []),
        { tone: "dim", text: "  TIP: Ctrl/⌘+K 快捷检索 · Tab 自动补全 · ↑↓ 历史命令 · clear 清屏" },
      ],
    };
  }

  if (cmd === "ls" || cmd === "dir") {
    const showAll = args.includes("-a") || args.includes("--all");
    const lines: Array<{ tone: DosLogTone; text: string }> = [
      {
        tone: "ok",
        text: `DIR C:\\VEILBOARD\\DESKTOP  (${activeNotes.length} ACTIVE / ${archivedNotes.length} ARCHIVED / ${ctx.edges.length} LINKS)`,
      },
    ];
    if (!activeNotes.length) {
      lines.push({ tone: "dim", text: "  <DESKTOP EMPTY>  输入 `new 标题` 创建首份档案" });
    } else {
      activeNotes.forEach((n, i) => {
        const idx = String(i + 1).padStart(2, "0");
        const shortId = formatShortNoteId(n.id);
        const readable = canReadNote(n, ctx.userId, ctx.role);
        const { code } = noteStyleExt(n);
        const clocks = readable
          ? n.capabilities.filter((c) => c.enabled && c.type === "event_clock")
          : [];
        const dice = readable
          ? n.capabilities.find((c) => c.enabled && c.type === "dice_action")
          : null;
        const extras: string[] = [];
        if (clocks.length) {
          const c = clocks[0];
          extras.push(renderAsciiBar(Number(c.data?.value) || 0, Number(c.data?.segments) || 6));
        }
        if (dice) {
          extras.push(`DICE:${dice.data?.notation || "1d20"}`);
        }
        const typeTag = (readable ? code : "LOCKED").padEnd(10, " ");
        const titleText = readable ? n.title || "(无标题)" : "机密档案";
        lines.push({
          tone: !readable ? "dim" : n.cardStyle === "urgent" ? "warn" : "sys",
          text: `  [${idx}] ${typeTag} id:${shortId}  ${titleText}${extras.length ? `   ${extras.join(" · ")}` : ""}`,
        });
      });
    }
    if (showAll && archivedNotes.length) {
      lines.push({ tone: "dim", text: "--- ARCHIVE.DIR ---" });
      archivedNotes.forEach((n, i) => {
        const readable = canReadNote(n, ctx.userId, ctx.role);
        lines.push({
          tone: "dim",
          text: `  [A${String(i + 1).padStart(2, "0")}] id:${formatShortNoteId(n.id)}  ${readable ? n.title || "(无标题)" : "机密档案 [LOCKED]"}`,
        });
      });
    }
    return { lines };
  }

  if (cmd === "find" || cmd === "search" || cmd === "grep") {
    if (!args.length) {
      ctx.onOpenOverlay("search");
      return { lines: [{ tone: "sys", text: "SEARCH // 已打开共享线索检索面板" }] };
    }
    let scope: SearchScope = "all";
    const queryParts: string[] = [];
    for (const arg of args) {
      if (arg === "-a" || arg === "--all") scope = "all";
      else if (arg === "--active") scope = "active";
      else if (arg === "--archived" || arg === "-A") scope = "archived";
      else queryParts.push(arg);
    }
    const query = queryParts.join(" ").trim();
    if (!query) {
      ctx.onOpenOverlay("search");
      return { lines: [{ tone: "sys", text: "SEARCH // 已打开共享线索检索面板" }] };
    }
    const matches = searchNotes(ctx.notes, ctx.edges, query, auth, scope);
    if (!matches.length) {
      return {
        lines: [{ tone: "dim", text: `SEARCH // 未找到与 "${query}" 匹配的可见档案` }],
      };
    }
    const activeIdxMap = new Map(activeNotes.map((n, i) => [n.id, i + 1]));
    const archivedIdxMap = new Map(archivedNotes.map((n, i) => [n.id, i + 1]));
    const reasonLabels: Record<string, string> = {
      id: "ID",
      title: "标题",
      body: "正文",
      edge: "关系",
    };
    const lines: Array<{ tone: DosLogTone; text: string }> = [
      {
        tone: "ok",
        text: `SEARCH "${query}" // ${matches.length} 项匹配（open id:<前缀> 直接打开 · links id:<前缀> 查关联）`,
      },
    ];
    for (const hit of matches.slice(0, 12)) {
      const refCode = hit.archived
        ? `A${String(archivedIdxMap.get(hit.note.id) ?? 0).padStart(2, "0")}`
        : String(activeIdxMap.get(hit.note.id) ?? 0).padStart(2, "0");
      const why = hit.reasons.map((r) => reasonLabels[r] || r).join("/");
      const linkTag = hit.relationCount > 0 ? ` · ${hit.relationCount}连线` : "";
      const stateTag = hit.archived ? " [归档]" : "";
      lines.push({
        tone: hit.archived ? "dim" : "sys",
        text: `  [${refCode}] id:${hit.shortId}  ${hit.note.title || "(无标题)"}${stateTag}  (${why}${linkTag})`,
      });
      if (hit.matchedEdgeLabels.length) {
        lines.push({
          tone: "dim",
          text: `       关系: ${hit.matchedEdgeLabels.join(" / ")}`,
        });
      } else if (hit.snippet) {
        lines.push({
          tone: "dim",
          text: `       > ${hit.snippet}`,
        });
      }
    }
    if (matches.length > 12) {
      lines.push({
        tone: "dim",
        text: `  … 另有 ${matches.length - 12} 条结果，输入 find 打开检索面板查看全部`,
      });
    }
    return { lines };
  }

  if (cmd === "links" || cmd === "rel") {
    if (!args.length) {
      const noteMap = new Map(activeNotes.map((n, i) => [n.id, { note: n, idx: i + 1 }]));
      const visible = ctx.edges.filter(
        (e) => noteMap.has(e.fromNoteId) && noteMap.has(e.toNoteId),
      );
      if (!visible.length) {
        return { lines: [{ tone: "dim", text: "LINKS // 当前桌面暂无关联连线" }] };
      }
      return {
        lines: [
          { tone: "ok", text: `LINKS (${visible.length} ACTIVE):` },
          ...visible.slice(0, 16).map((edge) => {
            const fromItem = noteMap.get(edge.fromNoteId)!;
            const toItem = noteMap.get(edge.toNoteId)!;
            const fromTitle = displayNoteTitle(fromItem.note, auth);
            const toTitle = displayNoteTitle(toItem.note, auth);
            const rels = listNoteRelations(
              fromItem.note.id,
              ctx.notes,
              [edge],
              ctx.userId,
              ctx.role,
            );
            const rel = rels[0];
            return {
              tone: "sys" as const,
              text: `  [${String(fromItem.idx).padStart(2, "0")}] ${fromTitle} ${rel?.relationArrow ?? "—"} [${String(toItem.idx).padStart(2, "0")}] ${toTitle}${rel?.labelText ? `  :: "${rel.labelText}"` : ""}`,
            };
          }),
        ],
      };
    }
    const query = args.join(" ");
    const res = resolveNoteRefDetailed(activeNotes, query, auth);
    if (res.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // "${query}" 匹配到多份档案，请用编号或 id: 精确指定：` },
          ...formatCandidateLines(res.candidates, "", auth),
        ],
      };
    }
    if (res.status === "not_found") {
      return {
        lines: [{ tone: "error", text: `ERR: 未找到匹配档案 "${query}"` }],
      };
    }
    const target = res.note;
    const readable = canReadNote(target, ctx.userId, ctx.role);
    const relations = listNoteRelations(
      target.id,
      ctx.notes,
      ctx.edges,
      ctx.userId,
      ctx.role,
    );
    if (!relations.length) {
      return {
        lines: [
          {
            tone: "dim",
            text: `LINKS // 「${readable ? target.title : "机密档案"}」暂无关联连线`,
          },
        ],
      };
    }
    const activeIdxMap = new Map(activeNotes.map((n, i) => [n.id, i + 1]));
    return {
      lines: [
        {
          tone: "ok",
          text: `LINKS // 「${readable ? target.title : "机密档案"}」(${relations.length} 条关联):`,
        },
        ...relations.map((item) => {
          const idx = activeIdxMap.get(item.otherId);
          const tag = idx ? `[${String(idx).padStart(2, "0")}]` : "[归档]";
          return {
            tone: item.otherReadable ? ("sys" as const) : ("dim" as const),
            text: `  ${item.relationArrow} ${tag} id:${formatShortNoteId(item.otherId)}  ${item.otherTitle}  :: "${item.labelText}"`,
          };
        }),
      ],
    };
  }

  if (cmd === "rolls" || cmd === "history") {
    const rawRolls = ctx.recentRolls ?? [];
    const rolls = rawRolls.filter((item) => {
      if (item.revealed_at || item.visibility === "public") return true;
      if (item.visibility === "blind") return ctx.role === "gm";
      if (item.visibility === "gm") {
        return ctx.role === "gm" || item.actor_id === ctx.userId;
      }
      if (item.visibility === "self") return item.actor_id === ctx.userId;
      return false;
    });
    if (!rolls.length) {
      return {
        lines: [
          {
            tone: "dim",
            text: "ROLLS // 本次会话暂无投骰记录（输入 r 1d20 侦查 开始投骰）",
          },
        ],
      };
    }
    const q = args.join(" ").trim().toLowerCase();
    const filtered = q
      ? rolls.filter((item) => {
          const hay = [
            item.actor_name || "",
            item.label || "",
            item.notation || "",
            item.result?.output || "",
            String(item.result?.total ?? ""),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(q);
        })
      : rolls;
    if (!filtered.length) {
      return {
        lines: [{ tone: "dim", text: `ROLLS // 未找到包含 "${args.join(" ")}" 的近期投骰` }],
      };
    }
    return {
      lines: [
        {
          tone: "ok",
          text: `ROLL_HISTORY // ${filtered.length} 条记录${q ? `（筛选: "${args.join(" ")}"）` : ""}`,
        },
        ...filtered.slice(0, 10).map((item, idx) => {
          const who = item.actor_name ? `${item.actor_name} · ` : "";
          const reason = item.label ? `[${item.label}] ` : "";
          const out = item.result ? `${item.result.output} = ** ${item.result.total} **` : item.notation;
          return {
            tone: "dice" as const,
            text: `  [R${String(idx + 1).padStart(2, "0")}] ${who}${reason}${item.notation} => ${out}`,
          };
        }),
      ],
    };
  }

  if (cmd === "open" || cmd === "cat") {
    if (!args.length) {
      return { lines: [{ tone: "error", text: "ERR: 缺少档案编号或标题，例如 open 01" }] };
    }
    const query = args.join(" ");
    const activeRes = resolveNoteRefDetailed(activeNotes, query, auth);
    if (activeRes.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // "${query}" 匹配到多份档案，请使用编号或 id: 指定：` },
          ...formatCandidateLines(activeRes.candidates, "", auth),
        ],
      };
    }
    let target = activeRes.status === "found" ? activeRes.note : null;
    if (!target) {
      const cleanArch = query.replace(/^a(?=\d+)/i, "");
      const archRes = resolveNoteRefDetailed(archivedNotes, cleanArch, auth);
      if (archRes.status === "ambiguous") {
        return {
          lines: [
            { tone: "warn", text: `AMBIGUOUS // "${query}" 匹配到多份归档档案，请使用 id: 指定：` },
            ...formatCandidateLines(archRes.candidates, "A", auth),
          ],
        };
      }
      if (archRes.status === "found") target = archRes.note;
    }
    if (!target) {
      return {
        lines: [{ tone: "error", text: `ERR: 未找到匹配档案 "${query}"（先输入 ls 或 find 查看）` }],
      };
    }
    const readable = canReadNote(target, ctx.userId, ctx.role);
    ctx.onOpenNote(target.id);
    if (!readable) {
      return {
        lines: [
          {
            tone: "warn",
            text: `LOCKED // 机密档案 [id:${formatShortNoteId(target.id)}] :: CLEARANCE REQUIRED`,
          },
        ],
      };
    }
    const preview = (target.body || "").replace(/\s+/g, " ").trim().slice(0, 88);
    return {
      lines: [
        {
          tone: "ok",
          text: `OPEN // ${target.title || "(无标题)"} [id:${formatShortNoteId(target.id)}] :: OK`,
        },
        ...(preview ? [{ tone: "dim" as const, text: `  > ${preview}${target.body.length > 88 ? "…" : ""}` }] : []),
      ],
    };
  }

  if (cmd === "edit") {
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者权限仅支持只读浏览" }] };
    }
    if (!args.length) {
      return { lines: [{ tone: "error", text: "ERR: 请指定要编辑的档案，例如 edit 01" }] };
    }
    const query = args.join(" ");
    const res = resolveNoteRefDetailed(activeNotes, query, auth);
    if (res.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // "${query}" 匹配多份档案，未打开编辑器，请用 id: 指定：` },
          ...formatCandidateLines(res.candidates, "", auth),
        ],
      };
    }
    if (res.status === "not_found") {
      return { lines: [{ tone: "error", text: `ERR: 未找到档案 "${query}"` }] };
    }
    const target = res.note;
    if (!canReadNote(target, ctx.userId, ctx.role) || !ctx.canEditNote(target)) {
      return {
        lines: [{ tone: "error", text: `DENIED: 无权编辑档案「${displayNoteTitle(target, auth)}」` }],
      };
    }
    ctx.onEditNote(target.id);
    return { lines: [{ tone: "ok", text: `EDIT // ${target.title} :: EDITOR OPENED` }] };
  }

  if (cmd === "new" || cmd === "touch") {
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法新建档案" }] };
    }
    if (!args.length) {
      ctx.onOpenNewNote();
      return { lines: [{ tone: "ok", text: "NEW // 已打开新建电子档案窗口" }] };
    }
    const title = args[0];
    const body = args.slice(1).join(" ");
    const created = await ctx.onQuickCreateNote(title, body);
    if (!created) {
      return { lines: [{ tone: "error", text: "ERR: 创建档案失败" }] };
    }
    return {
      lines: [{ tone: "ok", text: `CREATED // "${created.title}" 已写入桌面` }],
    };
  }

  if (cmd === "r" || cmd === "roll") {
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法投掷骰子" }] };
    }
    if (!args.length) {
      ctx.onOpenOverlay("dice");
      return { lines: [{ tone: "sys", text: "DICE // 已打开投骰子面板（也可直接输入 r 1d20 侦查）" }] };
    }
    const notation = args[0];
    const label = args.slice(1).join(" ");
    const rolled = await ctx.onRoll(notation, label);
    if (!rolled?.result) {
      return { lines: [{ tone: "error", text: `ERR: 投骰公式无效或失败 (${notation})` }] };
    }
    return {
      lines: [
        {
          tone: "dice",
          text: `DICE >> ${label ? `[${label}] ` : ""}${rolled.notation} => ${rolled.result.output} = ** ${rolled.result.total} **`,
        },
      ],
    };
  }

  if (cmd === "link") {
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法建立连线" }] };
    }
    if (args.length < 2) {
      return {
        lines: [{ tone: "error", text: "ERR: 用法 link <档案A> <档案B> [关系标签]" }],
      };
    }
    const resA = resolveNoteRefDetailed(activeNotes, args[0], auth);
    if (resA.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // 源档案 "${args[0]}" 匹配多项，已中止写入：` },
          ...formatCandidateLines(resA.candidates, "", auth),
        ],
      };
    }
    const resB = resolveNoteRefDetailed(activeNotes, args[1], auth);
    if (resB.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // 目标档案 "${args[1]}" 匹配多项，已中止写入：` },
          ...formatCandidateLines(resB.candidates, "", auth),
        ],
      };
    }
    if (resA.status !== "found" || resB.status !== "found") {
      return {
        lines: [{ tone: "error", text: "ERR: 无法识别源或目标档案（请用 ls 查看编号）" }],
      };
    }
    const a = resA.note;
    const b = resB.note;
    if (
      !canReadNote(a, ctx.userId, ctx.role) ||
      !canReadNote(b, ctx.userId, ctx.role)
    ) {
      return {
        lines: [{ tone: "error", text: "DENIED: 无法对无读取权限的机密档案建立连线" }],
      };
    }
    if (a.id === b.id) {
      return { lines: [{ tone: "error", text: "ERR: 不能将同一份档案连接到自身" }] };
    }
    const label = args.slice(2).join(" ");
    const outcome = normalizeWriteOutcome(await ctx.onLinkNotes(a.id, b.id, label));
    if (outcome.ok) {
      return {
        lines: [
          {
            tone: "ok",
            text: `LINK // [${a.title}] <-> [${b.title}]${label ? ` :: "${label}"` : ""} :: SAVED`,
          },
        ],
      };
    }
    if (outcome.edgeCreated) {
      const shortA = formatShortNoteId(a.id);
      const shortB = formatShortNoteId(b.id);
      return {
        lines: [
          {
            tone: "warn",
            text: `PARTIAL // 连线已建立 [${a.title}] <-> [${b.title}]，但标签保存失败：${outcome.error || "请重试"}`,
          },
          {
            tone: "dim",
            text: `  TIP: 可执行 link id:${shortA} id:${shortB} "${label}" 补写标签，或直接点击连线编辑`,
          },
        ],
      };
    }
    return {
      lines: [formatWriteFailure("建立连线", outcome)],
    };
  }

  if (cmd === "unlink") {
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法断开连线" }] };
    }
    if (args.length < 2) {
      return { lines: [{ tone: "error", text: "ERR: 用法 unlink <档案A> <档案B>" }] };
    }
    const resA = resolveNoteRefDetailed(activeNotes, args[0], auth);
    if (resA.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // 源档案 "${args[0]}" 匹配多项，已中止写入：` },
          ...formatCandidateLines(resA.candidates, "", auth),
        ],
      };
    }
    const resB = resolveNoteRefDetailed(activeNotes, args[1], auth);
    if (resB.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // 目标档案 "${args[1]}" 匹配多项，已中止写入：` },
          ...formatCandidateLines(resB.candidates, "", auth),
        ],
      };
    }
    if (resA.status !== "found" || resB.status !== "found") {
      return { lines: [{ tone: "error", text: "ERR: 未找到匹配档案" }] };
    }
    const a = resA.note;
    const b = resB.note;
    if (
      !canReadNote(a, ctx.userId, ctx.role) ||
      !canReadNote(b, ctx.userId, ctx.role)
    ) {
      return {
        lines: [{ tone: "error", text: "DENIED: 无法修改无读取权限的机密档案连线" }],
      };
    }
    const outcome = normalizeWriteOutcome(await ctx.onUnlinkNotes(a.id, b.id));
    return {
      lines: [
        outcome.ok
          ? { tone: "ok", text: `UNLINK // [${a.title}] -X- [${b.title}] :: REMOVED` }
          : outcome.error
            ? formatWriteFailure("断开连线", outcome)
            : { tone: "warn", text: "WARN: 这两份档案之间没有连线" },
      ],
    };
  }

  if (cmd === "clock") {
    const clocks: ClockRefItem[] = [];
    for (const n of activeNotes) {
      if (!canReadNote(n, ctx.userId, ctx.role)) continue;
      for (const c of n.capabilities) {
        if (!c.enabled || c.type !== "event_clock") continue;
        clocks.push({
          note: n,
          capId: c.id,
          name: String(c.data?.name || n.title || "事件钟"),
          value: Math.max(0, Number(c.data?.value) || 0),
          segments: Math.max(2, Number(c.data?.segments) || 6),
          index1: clocks.length + 1,
        });
      }
    }
    if (!args.length) {
      if (!clocks.length) {
        return { lines: [{ tone: "dim", text: "CLOCK // 当前桌面没有可见的启用进度钟" }] };
      }
      return {
        lines: [
          { tone: "ok", text: `CLOCKS (${clocks.length} ACTIVE):` },
          ...clocks.map((c) => ({
            tone: c.value >= c.segments ? ("warn" as const) : ("sys" as const),
            text: `  [C${c.index1}] id:${formatShortNoteId(c.capId)}  ${c.name}  ${renderAsciiBar(c.value, c.segments)}  (${c.note.title})`,
          })),
        ],
      };
    }
    let delta = 0;
    let query = "";
    const lastArg = args[args.length - 1];
    if (/^[+-]\d+$/.test(lastArg) || lastArg === "+" || lastArg === "-") {
      delta = lastArg === "+" ? 1 : lastArg === "-" ? -1 : Number.parseInt(lastArg, 10);
      query = args.slice(0, -1).join(" ");
    } else {
      query = args.join(" ");
    }
    if (!clocks.length) {
      return { lines: [{ tone: "warn", text: "WARN: 当前没有可推进的可见进度钟" }] };
    }
    const resolved = resolveClockRef(clocks, query);
    if (resolved.status === "not_found") {
      return {
        lines: [{ tone: "error", text: `ERR: 未找到进度钟 "${query || "(未指定)"}"（输入 clock 查看列表）` }],
      };
    }
    if (resolved.status === "ambiguous") {
      return {
        lines: [
          {
            tone: "warn",
            text: query
              ? `AMBIGUOUS // "${query}" 匹配多个进度钟，未执行写入，请用 [C编号] 或 id: 指定：`
              : "AMBIGUOUS // 当前有多个进度钟，请指定编号或名称（如 clock C1 +1）：",
          },
          ...resolved.candidates.map((c) => ({
            tone: "sys" as const,
            text: `  [C${c.index1}] id:${formatShortNoteId(c.capId)}  ${c.name}  ${renderAsciiBar(c.value, c.segments)}  (${c.note.title})`,
          })),
        ],
      };
    }
    const target = resolved.clock;
    if (!delta) {
      return {
        lines: [
          {
            tone: "sys",
            text: `CLOCK // [C${target.index1}] ${target.name} ${renderAsciiBar(target.value, target.segments)} (${target.note.title})`,
          },
        ],
      };
    }
    if (ctx.role === "observer" || !ctx.canEditNote(target.note)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权调整「${target.name}」` }] };
    }
    const nextVal = Math.max(0, Math.min(target.segments, target.value + delta));
    const outcome = normalizeWriteOutcome(
      await ctx.onStepClock(target.note.id, target.capId, delta),
    );
    if (!outcome.ok) {
      return { lines: [formatWriteFailure(`调整进度钟「${target.name}」`, outcome)] };
    }
    if (outcome.unchanged) {
      return {
        lines: [
          {
            tone: "dim",
            text: `CLOCK // ${target.name} 已在边界值 ${renderAsciiBar(outcome.value ?? target.value, outcome.segments ?? target.segments)}`,
          },
        ],
      };
    }
    const finalVal = outcome.value ?? nextVal;
    const finalSegs = outcome.segments ?? target.segments;
    return {
      lines: [
        {
          tone: finalVal >= finalSegs ? "warn" : "ok",
          text: `CLOCK // ${target.name} ${renderAsciiBar(finalVal, finalSegs)} :: SAVED${finalVal >= finalSegs ? "  !! FULL !!" : ""}`,
        },
      ],
    };
  }

  if (cmd === "archive") {
    if (!args.length) {
      ctx.onOpenOverlay("archive");
      return { lines: [{ tone: "sys", text: "ARCHIVE // 已打开归档目录" }] };
    }
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法归档档案" }] };
    }
    const confirmed = args.includes("-y") || args.includes("--yes") || args.includes("-f");
    const refParts = args.filter((a) => a !== "-y" && a !== "--yes" && a !== "-f");
    const query = refParts.join(" ");
    const res = resolveNoteRefDetailed(activeNotes, query, auth);
    if (res.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // "${query}" 匹配多份档案，未归档，请用 id: 指定：` },
          ...formatCandidateLines(res.candidates, "", auth),
        ],
      };
    }
    if (res.status === "not_found") {
      return { lines: [{ tone: "error", text: `ERR: 未找到桌面档案 "${query}"` }] };
    }
    const target = res.note;
    if (!ctx.canEditNote(target)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权归档「${displayNoteTitle(target, auth)}」` }] };
    }
    const linkedEdges = ctx.edges.filter(
      (e) => e.fromNoteId === target.id || e.toNoteId === target.id,
    );
    const shortId = formatShortNoteId(target.id);
    if (linkedEdges.length > 0 && !confirmed) {
      return {
        lines: [
          {
            tone: "warn",
            text: `CONFIRM // 「${target.title || "(无标题)"}」[id:${shortId}] 当前有 ${linkedEdges.length} 条关联连线，归档会清除这些连线且恢复时不会还原。`,
          },
          {
            tone: "sys",
            text: `  确认归档请执行：archive id:${shortId} -y`,
          },
        ],
      };
    }
    const outcome = normalizeWriteOutcome(await ctx.onArchiveNote(target.id, true));
    if (!outcome.ok) {
      return { lines: [formatWriteFailure(`归档「${target.title}」`, outcome)] };
    }
    return {
      lines: [
        {
          tone: "ok",
          text: `ARCHIVE // "${target.title}" -> ARCHIVE.DIR :: SAVED${linkedEdges.length ? `（已清除 ${linkedEdges.length} 条旧连线）` : ""}`,
        },
      ],
    };
  }

  if (cmd === "restore") {
    if (!args.length) {
      ctx.onOpenOverlay("archive");
      return { lines: [{ tone: "sys", text: "ARCHIVE // 请指定要恢复的归档编号或标题" }] };
    }
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法恢复归档档案" }] };
    }
    const rawQuery = args.join(" ");
    const clean = rawQuery.replace(/^a(?=\d+)/i, "");
    const res = resolveNoteRefDetailed(archivedNotes, clean, auth);
    if (res.status === "ambiguous") {
      return {
        lines: [
          { tone: "warn", text: `AMBIGUOUS // "${rawQuery}" 匹配多份归档档案，未执行恢复，请用 id: 指定：` },
          ...formatCandidateLines(res.candidates, "A", auth),
        ],
      };
    }
    if (res.status === "not_found") {
      return { lines: [{ tone: "error", text: `ERR: 归档目录中未找到 "${rawQuery}"（ls -a 查看）` }] };
    }
    const target = res.note;
    if (!ctx.canEditNote(target)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权恢复「${displayNoteTitle(target, auth)}」` }] };
    }
    const outcome = normalizeWriteOutcome(await ctx.onArchiveNote(target.id, false));
    if (!outcome.ok) {
      return { lines: [formatWriteFailure(`恢复「${target.title}」`, outcome)] };
    }
    return {
      lines: [
        {
          tone: "ok",
          text: `RESTORE // "${target.title}" -> DESKTOP :: SAVED（归档前清除的旧连线不会自动恢复）`,
        },
      ],
    };
  }

  if (cmd === "rm" || cmd === "del") {
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法删除档案" }] };
    }
    if (!args.length) {
      return { lines: [{ tone: "error", text: "ERR: 用法 rm <档案编号|标题|id:> -y" }] };
    }
    const confirmed = args.includes("-y") || args.includes("--yes") || args.includes("-f");
    const refParts = args.filter((a) => a !== "-y" && a !== "--yes" && a !== "-f");
    const query = refParts.join(" ");
    const res = resolveNoteRefDetailed(activeNotes, query, auth);
    if (res.status === "ambiguous") {
      return {
        lines: [
          {
            tone: "warn",
            text: `AMBIGUOUS // "${query}" 匹配到多份档案，已拒绝删除（请用稳定 id: 指定）：`,
          },
          ...formatCandidateLines(res.candidates, "", auth),
        ],
      };
    }
    if (res.status === "not_found") {
      return { lines: [{ tone: "error", text: `ERR: 未找到档案 "${query}"` }] };
    }
    const target = res.note;
    if (!ctx.canEditNote(target)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权删除「${displayNoteTitle(target, auth)}」` }] };
    }
    const shortId = formatShortNoteId(target.id);
    if (!confirmed) {
      return {
        lines: [
          {
            tone: "warn",
            text: `CONFIRM // 确认永久删除「${target.title || "(无标题)"}」[id:${shortId}]？请执行：rm id:${shortId} -y`,
          },
        ],
      };
    }
    const outcome = normalizeWriteOutcome(await ctx.onDeleteNote(target.id));
    if (!outcome.ok) {
      return { lines: [formatWriteFailure(`删除「${target.title}」`, outcome)] };
    }
    return {
      lines: [
        {
          tone: "warn",
          text: `PURGE // "${target.title}" [id:${shortId}] :: DELETED`,
        },
      ],
    };
  }

  if (cmd === "theme") {
    const mode = (args[0] || "").toLowerCase();
    if (mode === "green" || mode === "amber" || mode === "ice") {
      ctx.onSwitchTerminalPreset(mode);
      const label =
        mode === "green"
          ? "P31 荧光绿"
          : mode === "amber"
            ? "P3 琥珀金"
            : "轨道雷达冰蓝";
      return { lines: [{ tone: "ok", text: `CRT_PHOSPHOR // 已切换至 ${label}` }] };
    }
    return {
      lines: [{ tone: "error", text: "ERR: 可选配色为 theme green | theme amber | theme ice" }],
    };
  }

  if (cmd === "physical" || cmd === "tabletop" || cmd === "exit") {
    if (ctx.role !== "gm") {
      return {
        lines: [
          {
            tone: "error",
            text: "ERR: 房间台面模式已锁定，仅 GM 可切换台面模式。",
          },
        ],
      };
    }
    ctx.onExitTerminal();
    return { lines: [{ tone: "ok", text: "SHUTDOWN // 正在切换回 3D 真实台面…" }] };
  }

  if (cmd === "map") {
    const sub = (args[0] || "").trim();
    const subLower = sub.toLowerCase();
    if (!sub) {
      ctx.onOpenOverlay("map");
      return { lines: [{ tone: "sys", text: "EXEC // LAUNCHING CAD-MAP.SYS" }] };
    }
    if (subLower === "close" || subLower === "exit") {
      ctx.onCloseMap?.();
      return {
        lines: [{ tone: "sys", text: "CLOSE // 已收起工程蓝图，返回线索板" }],
      };
    }
    if (subLower === "status") {
      const diag = readRegisteredDiagnostics();
      const summary = ctx.getMapStatus?.();
      const bp = diag.blueprint;
      const err = diag.lastRpcError;
      const lines: Array<{ tone: DosLogTone; text: string }> = [
        {
          tone: "ok",
          text: summary || "CAD-MAP.SYS // DIAGNOSTICS SNAPSHOT",
        },
        {
          tone: "sys",
          text: `  SURFACE  : mode=${diag.surfaceMode ?? "unknown"} · source=${diag.surfaceModeSource ?? "unknown"}`,
        },
        {
          tone: "sys",
          text: bp
            ? `  BLUEPRINT: map=${bp.mapId ?? "-"} · floor=${bp.floorId ?? "-"} · rev=${bp.revision ?? 0} · sync=${bp.channelStatus} · pending=${bp.pendingWriteCount}`
            : "  BLUEPRINT: NOT_INITIALIZED",
        },
        {
          tone: err ? "warn" : "dim",
          text: err
            ? `  LAST_ERR : [${err.code}] ${err.rpcName} — ${err.message}`
            : "  LAST_ERR : NONE",
        },
      ];
      return { lines };
    }
    ctx.onOpenOverlay("map");
    if (ctx.onSelectMapFloor) {
      const switched = await ctx.onSelectMapFloor(sub);
      return {
        lines: [
          {
            tone: switched.ok ? "ok" : "warn",
            text: switched.message,
          },
        ],
      };
    }
    return { lines: [{ tone: "sys", text: "EXEC // LAUNCHING CAD-MAP.SYS" }] };
  }
  if (cmd === "music") {
    ctx.onOpenOverlay("music");
    return { lines: [{ tone: "sys", text: "EXEC // AUDIO_DECK.SYS OPENED" }] };
  }
  if (cmd === "time") {
    ctx.onOpenOverlay("clock");
    return { lines: [{ tone: "sys", text: `SYS_CLOCK // ${ctx.clockText}` }] };
  }
  if (cmd === "sys" || cmd === "surface") {
    ctx.onOpenOverlay("surface");
    return { lines: [{ tone: "sys", text: "EXEC // SURFACE_CONFIG.SYS OPENED" }] };
  }
  if (cmd === "account") {
    ctx.onOpenOverlay("account");
    return { lines: [{ tone: "sys", text: "EXEC // OPERATOR_AUTH.SYS OPENED" }] };
  }

  if (cmd === "whoami" || cmd === "status") {
    return {
      lines: [
        { tone: "ok", text: `VEIL-OS STATUS // ROOM: ${ctx.roomName} (${ctx.joinCode})` },
        {
          tone: "sys",
          text: `  OPERATOR : ${ctx.userName} [${ctx.role.toUpperCase()}]`,
        },
        {
          tone: "sys",
          text: `  DESKTOP  : ${activeNotes.length} FILES · ${archivedNotes.length} ARCHIVED · ${ctx.edges.length} DATA LINKS`,
        },
        {
          tone: "sys",
          text: `  CLOCK    : ${ctx.clockText}   AUDIO: ${ctx.musicPlaying ? "ACTIVE" : "STANDBY"}`,
        },
      ],
    };
  }

  return {
    lines: [
      {
        tone: "error",
        text: `BAD COMMAND OR FILE NAME: "${cmd}"（输入 help 查看可用命令）`,
      },
    ],
  };
}
