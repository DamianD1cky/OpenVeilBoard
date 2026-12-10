import type { Note, NoteEdge } from "../../domain/types";
import type { DiceRoll } from "../dice/types";

export type DosLogTone = "sys" | "cmd" | "ok" | "warn" | "error" | "dice" | "dim";

export interface DosLogEntry {
  id: string;
  ts: string;
  tone: DosLogTone;
  text: string;
}

export interface DosCommandContext {
  notes: Note[];
  edges: NoteEdge[];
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
  onLinkNotes: (fromId: string, toId: string, label?: string) => Promise<boolean>;
  onUnlinkNotes: (fromId: string, toId: string) => Promise<boolean>;
  onStepClock: (noteId: string, capId: string, delta: number) => void;
  onArchiveNote: (id: string, archive: boolean) => void;
  onDeleteNote: (id: string) => void;
  onSwitchTerminalPreset: (mode: "green" | "amber" | "ice") => void;
  onExitTerminal: () => void;
  onOpenOverlay: (
    target: "clock" | "music" | "dice" | "surface" | "room" | "account" | "map" | "archive",
  ) => void;
}

export interface DosCommandResult {
  lines: Array<{ tone: DosLogTone; text: string }>;
  clear?: boolean;
}

export const DOS_COMMANDS = [
  "help",
  "ls",
  "dir",
  "open",
  "cat",
  "edit",
  "new",
  "touch",
  "roll",
  "r",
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

export function resolveNoteRef(
  orderedNotes: Note[],
  query: string,
): Note | null {
  const q = query.trim();
  if (!q) return null;
  const idxMatch = /^#?(\d+)$/.exec(q);
  if (idxMatch) {
    const idx = Number.parseInt(idxMatch[1], 10);
    if (idx >= 1 && idx <= orderedNotes.length) {
      return orderedNotes[idx - 1];
    }
  }
  const lower = q.toLowerCase();
  const byId = orderedNotes.find(
    (n) => n.id.toLowerCase() === lower || n.id.toLowerCase().startsWith(lower),
  );
  if (byId) return byId;
  const exactTitle = orderedNotes.find(
    (n) => n.title.trim().toLowerCase() === lower,
  );
  if (exactTitle) return exactTitle;
  const partialTitle = orderedNotes.find((n) =>
    n.title.toLowerCase().includes(lower),
  );
  if (partialTitle) return partialTitle;
  const byFilename = orderedNotes.find((n, i) =>
    formatDosFilename(n, i + 1).toLowerCase().includes(lower),
  );
  return byFilename ?? null;
}

export function completeDosInput(raw: string, notes: Note[]): string | null {
  const trimmedStart = raw.trimStart();
  if (!trimmedStart) return null;
  const activeNotes = sortDesktopNotes(notes);
  const hasTrailingSpace = /\s$/.test(raw);
  const parts = parseDosTokens(trimmedStart);
  if (parts.length === 1 && !hasTrailingSpace) {
    const prefix = parts[0].toLowerCase();
    const hit = DOS_COMMANDS.find((c) => c.startsWith(prefix) && c !== prefix);
    return hit ? `${hit} ` : null;
  }
  const cmd = parts[0].toLowerCase();
  if (
    ["open", "cat", "edit", "archive", "rm", "link", "unlink", "clock"].includes(
      cmd,
    )
  ) {
    const targetPrefix = hasTrailingSpace ? "" : parts[parts.length - 1].toLowerCase();
    const candidates = activeNotes.map((n, i) => ({
      idx: String(i + 1).padStart(2, "0"),
      title: n.title,
    }));
    const match = candidates.find(
      (c) =>
        c.idx.startsWith(targetPrefix) ||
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
  const activeNotes = sortDesktopNotes(ctx.notes);
  const archivedNotes = sortArchivedNotes(ctx.notes);

  if (cmd === "clear" || cmd === "cls") {
    return { clear: true, lines: [] };
  }

  if (cmd === "help" || cmd === "?") {
    return {
      lines: [
        { tone: "ok", text: "=== VEIL-OS DOS COMMAND REFERENCE ===" },
        { tone: "sys", text: "  ls [-a]                  列出桌面电子档案（-a 含归档）" },
        { tone: "sys", text: "  open / cat <编号|标题>    打开阅读指定档案" },
        { tone: "sys", text: "  edit <编号|标题>          进入编辑模式" },
        { tone: "sys", text: "  new <标题> [正文]         在桌面快速新建电子档案" },
        { tone: "sys", text: "  r / roll <公式> [原因]    投掷骰子并同步房间（如 r 1d100 侦查）" },
        { tone: "sys", text: "  link <A> <B> [标签]       连接两份档案；unlink <A> <B> 断开" },
        { tone: "sys", text: "  clock [编号|名称] [+1|-1] 查看或推进事件进度钟" },
        { tone: "sys", text: "  archive <档案> / restore <档案>  归档或恢复档案" },
        { tone: "sys", text: "  rm <档案> -y              永久焚毁档案" },
        { tone: "sys", text: "  theme <green|amber|ice>   切换荧光屏配色" },
        { tone: "sys", text: "  map / music / time / sys  打开地图、音频、时钟或系统设置" },
        { tone: "sys", text: "  physical / exit           切回 3D 真实台面" },
        { tone: "dim", text: "  TIP: 支持 Tab 自动补全 · ↑↓ 历史命令 · clear 清屏" },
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
        const { code } = noteStyleExt(n);
        const clocks = n.capabilities.filter(
          (c) => c.enabled && c.type === "event_clock",
        );
        const dice = n.capabilities.find(
          (c) => c.enabled && c.type === "dice_action",
        );
        const extras: string[] = [];
        if (clocks.length) {
          const c = clocks[0];
          extras.push(renderAsciiBar(Number(c.data?.value) || 0, Number(c.data?.segments) || 6));
        }
        if (dice) {
          extras.push(`DICE:${dice.data?.notation || "1d20"}`);
        }
        lines.push({
          tone: n.cardStyle === "urgent" ? "warn" : "sys",
          text: `  [${idx}] ${code.padEnd(10, " ")} ${n.title || "(无标题)"}${extras.length ? `   ${extras.join(" · ")}` : ""}`,
        });
      });
    }
    if (showAll && archivedNotes.length) {
      lines.push({ tone: "dim", text: "--- ARCHIVE.DIR ---" });
      archivedNotes.forEach((n, i) => {
        lines.push({
          tone: "dim",
          text: `  [A${String(i + 1).padStart(2, "0")}] ${n.title || "(无标题)"}`,
        });
      });
    }
    return { lines };
  }

  if (cmd === "open" || cmd === "cat") {
    if (!args.length) {
      return { lines: [{ tone: "error", text: "ERR: 缺少档案编号或标题，例如 open 01" }] };
    }
    const target = resolveNoteRef(activeNotes, args.join(" "));
    if (!target) {
      return {
        lines: [{ tone: "error", text: `ERR: 未找到匹配档案 "${args.join(" ")}"（先输入 ls 查看编号）` }],
      };
    }
    ctx.onOpenNote(target.id);
    const preview = (target.body || "").replace(/\s+/g, " ").trim().slice(0, 88);
    return {
      lines: [
        { tone: "ok", text: `OPEN // ${target.title || "(无标题)"} :: OK` },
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
    const target = resolveNoteRef(activeNotes, args.join(" "));
    if (!target) {
      return { lines: [{ tone: "error", text: `ERR: 未找到档案 "${args.join(" ")}"` }] };
    }
    if (!ctx.canEditNote(target)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权编辑他人档案「${target.title}」` }] };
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
    const a = resolveNoteRef(activeNotes, args[0]);
    const b = resolveNoteRef(activeNotes, args[1]);
    if (!a || !b) {
      return {
        lines: [{ tone: "error", text: "ERR: 无法识别源或目标档案（请用 ls 查看编号）" }],
      };
    }
    if (a.id === b.id) {
      return { lines: [{ tone: "error", text: "ERR: 不能将同一份档案连接到自身" }] };
    }
    const label = args.slice(2).join(" ");
    const ok = await ctx.onLinkNotes(a.id, b.id, label);
    return {
      lines: [
        ok
          ? {
              tone: "ok",
              text: `LINK // [${a.title}] <-> [${b.title}]${label ? ` :: "${label}"` : ""} :: OK`,
            }
          : { tone: "error", text: "ERR: 建立连线失败" },
      ],
    };
  }

  if (cmd === "unlink") {
    if (ctx.role === "observer") {
      return { lines: [{ tone: "error", text: "ERR: 观察者无法断开连线" }] };
    }
    if (args.length < 2) {
      return { lines: [{ tone: "error", text: "ERR: 用法 unlink <档案A> <档案B>" }] };
    }
    const a = resolveNoteRef(activeNotes, args[0]);
    const b = resolveNoteRef(activeNotes, args[1]);
    if (!a || !b) {
      return { lines: [{ tone: "error", text: "ERR: 未找到匹配档案" }] };
    }
    const ok = await ctx.onUnlinkNotes(a.id, b.id);
    return {
      lines: [
        ok
          ? { tone: "ok", text: `UNLINK // [${a.title}] -X- [${b.title}] :: REMOVED` }
          : { tone: "warn", text: "WARN: 这两份档案之间没有连线" },
      ],
    };
  }

  if (cmd === "clock") {
    const clocks: Array<{
      note: Note;
      capId: string;
      name: string;
      value: number;
      segments: number;
    }> = [];
    for (const n of activeNotes) {
      for (const c of n.capabilities) {
        if (!c.enabled || c.type !== "event_clock") continue;
        clocks.push({
          note: n,
          capId: c.id,
          name: String(c.data?.name || n.title || "事件钟"),
          value: Math.max(0, Number(c.data?.value) || 0),
          segments: Math.max(2, Number(c.data?.segments) || 6),
        });
      }
    }
    if (!args.length) {
      if (!clocks.length) {
        return { lines: [{ tone: "dim", text: "CLOCK // 当前桌面没有启用中的进度钟" }] };
      }
      return {
        lines: [
          { tone: "ok", text: `CLOCKS (${clocks.length} ACTIVE):` },
          ...clocks.map((c, i) => ({
            tone: c.value >= c.segments ? ("warn" as const) : ("sys" as const),
            text: `  [C${i + 1}] ${c.name}  ${renderAsciiBar(c.value, c.segments)}  (${c.note.title})`,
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
      return { lines: [{ tone: "warn", text: "WARN: 当前没有可推进的进度钟" }] };
    }
    let target = clocks[0];
    if (query) {
      const cIdx = /^c?#?(\d+)$/i.exec(query.trim());
      if (cIdx) {
        const i = Number.parseInt(cIdx[1], 10);
        if (i >= 1 && i <= clocks.length) target = clocks[i - 1];
      } else {
        const found = clocks.find(
          (c) =>
            c.name.toLowerCase().includes(query.toLowerCase()) ||
            c.note.title.toLowerCase().includes(query.toLowerCase()),
        );
        if (!found) {
          return { lines: [{ tone: "error", text: `ERR: 未找到进度钟 "${query}"` }] };
        }
        target = found;
      }
    }
    if (!delta) {
      return {
        lines: [
          {
            tone: "sys",
            text: `CLOCK // ${target.name} ${renderAsciiBar(target.value, target.segments)}`,
          },
        ],
      };
    }
    if (!ctx.canEditNote(target.note)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权调整「${target.name}」` }] };
    }
    const nextVal = Math.max(0, Math.min(target.segments, target.value + delta));
    ctx.onStepClock(target.note.id, target.capId, delta);
    return {
      lines: [
        {
          tone: nextVal >= target.segments ? "warn" : "ok",
          text: `CLOCK // ${target.name} ${renderAsciiBar(nextVal, target.segments)}${nextVal >= target.segments ? "  !! FULL !!" : ""}`,
        },
      ],
    };
  }

  if (cmd === "archive") {
    if (!args.length) {
      ctx.onOpenOverlay("archive");
      return { lines: [{ tone: "sys", text: "ARCHIVE // 已打开归档目录" }] };
    }
    const target = resolveNoteRef(activeNotes, args.join(" "));
    if (!target) {
      return { lines: [{ tone: "error", text: `ERR: 未找到桌面档案 "${args.join(" ")}"` }] };
    }
    if (!ctx.canEditNote(target)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权归档「${target.title}」` }] };
    }
    ctx.onArchiveNote(target.id, true);
    return { lines: [{ tone: "ok", text: `ARCHIVE // "${target.title}" -> ARCHIVE.DIR` }] };
  }

  if (cmd === "restore") {
    if (!args.length) {
      ctx.onOpenOverlay("archive");
      return { lines: [{ tone: "sys", text: "ARCHIVE // 请指定要恢复的归档编号或标题" }] };
    }
    const clean = args.join(" ").replace(/^a(?=\d+)/i, "");
    const target = resolveNoteRef(archivedNotes, clean);
    if (!target) {
      return { lines: [{ tone: "error", text: `ERR: 归档目录中未找到 "${args.join(" ")}"（ls -a 查看）` }] };
    }
    if (!ctx.canEditNote(target)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权恢复「${target.title}」` }] };
    }
    ctx.onArchiveNote(target.id, false);
    return { lines: [{ tone: "ok", text: `RESTORE // "${target.title}" -> DESKTOP` }] };
  }

  if (cmd === "rm" || cmd === "del") {
    if (!args.length) {
      return { lines: [{ tone: "error", text: "ERR: 用法 rm <档案编号|标题> -y" }] };
    }
    const confirmed = args.includes("-y") || args.includes("--yes") || args.includes("-f");
    const refParts = args.filter((a) => a !== "-y" && a !== "--yes" && a !== "-f");
    const target = resolveNoteRef(activeNotes, refParts.join(" "));
    if (!target) {
      return { lines: [{ tone: "error", text: `ERR: 未找到档案 "${refParts.join(" ")}"` }] };
    }
    if (!ctx.canEditNote(target)) {
      return { lines: [{ tone: "error", text: `DENIED: 无权删除「${target.title}」` }] };
    }
    if (!confirmed) {
      return {
        lines: [
          {
            tone: "warn",
            text: `CONFIRM // 确认永久删除「${target.title}」？请执行：rm "${target.title}" -y`,
          },
        ],
      };
    }
    ctx.onDeleteNote(target.id);
    return { lines: [{ tone: "warn", text: `PURGE // "${target.title}" :: DELETED` }] };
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
    ctx.onExitTerminal();
    return { lines: [{ tone: "ok", text: "SHUTDOWN // 正在切换回 3D 真实台面…" }] };
  }

  if (cmd === "map") {
    ctx.onOpenOverlay("map");
    return { lines: [{ tone: "sys", text: "EXEC // LAUNCHING TACTICAL_MAP.SYS" }] };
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
