import {
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { canReadNote } from "../domain/capabilityRegistry";
import { parseEdgeLabel } from "../domain/edgeRelations";
import type { CardStyle, Note, NoteEdge, NoteMediaItem } from "../domain/types";
import type { IndentRect } from "./PaperDialog";
import { TrayOverlay } from "./TrayOverlay";
import { useViewportStage } from "./ViewportStageProvider";

const STYLE_LABELS: Record<CardStyle, string> = {
  note: "纸笺",
  polaroid: "拍立得",
  dossier: "案卷索引",
  urgent: "紧急封条",
  id_card: "证件卡",
};

function noteMediaList(note: Note): NoteMediaItem[] {
  if (Array.isArray(note.media) && note.media.length > 0) {
    return note.media
      .map((m, i) => ({
        id: m.id || `media-${i}`,
        path: m.path,
        url: m.url ?? (m.path === note.imagePath ? note.imageUrl : null),
        caption: m.caption ?? "",
        aspect: m.aspect,
      }))
      .filter((m) => Boolean(m.url || m.path));
  }
  if (note.imageUrl || note.imagePath) {
    return [
      {
        id: "cover",
        path: note.imagePath ?? note.imageUrl ?? "",
        url: note.imageUrl ?? note.imagePath ?? "",
        caption: "",
      },
    ];
  }
  return [];
}

function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let i = 0;
  let plain = "";
  let token = 0;
  const flush = () => {
    if (plain) {
      nodes.push(plain);
      plain = "";
    }
  };
  const rules = [
    { open: "`", close: "`", tag: "code", recurse: false },
    { open: "==", close: "==", tag: "mark", recurse: true },
    { open: "~~", close: "~~", tag: "del", recurse: true },
    { open: "**", close: "**", tag: "strong", recurse: true },
    { open: "*", close: "*", tag: "em", recurse: true },
  ] as const;

  while (i < text.length) {
    let matched = false;
    for (const rule of rules) {
      if (!text.startsWith(rule.open, i)) continue;
      if (rule.open === "*" && text.startsWith("**", i)) continue;
      const start = i + rule.open.length;
      const end = text.indexOf(rule.close, start);
      if (end > start) {
        flush();
        const inner = text.slice(start, end);
        const k = `${keyPrefix}-${token++}`;
        const children = rule.recurse
          ? renderInlineMarkdown(inner, k)
          : inner;
        if (rule.tag === "code") nodes.push(<code key={k}>{children}</code>);
        else if (rule.tag === "mark")
          nodes.push(<mark key={k}>{children}</mark>);
        else if (rule.tag === "del") nodes.push(<del key={k}>{children}</del>);
        else if (rule.tag === "strong")
          nodes.push(<strong key={k}>{children}</strong>);
        else nodes.push(<em key={k}>{children}</em>);
        i = end + rule.close.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      plain += text[i];
      i++;
    }
  }
  flush();
  return nodes;
}

function renderMarkdownBlocks(
  body: string,
  canToggleTasks: boolean,
  onToggleTaskLine: (lineIndex: number) => void,
) {
  const rawLines = String(body ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n");
  const blocks: ReactNode[] = [];

  rawLines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (idx > 0 && rawLines[idx - 1].trim()) {
        blocks.push(<div key={`sp-${idx}`} className="reader-md-spacer" />);
      }
      return;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${idx}`} className="reader-md-hr" />);
      return;
    }
    const hMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      blocks.push(
        <p key={`h-${idx}`} className={`reader-md-heading level-${level}`}>
          {renderInlineMarkdown(hMatch[2], `h-${idx}`)}
        </p>,
      );
      return;
    }
    const taskMatch = /^[-*+]\s+\[([ xX])\]\s*(.*)$/.exec(trimmed);
    if (taskMatch) {
      const checked = taskMatch[1].toLowerCase() === "x";
      blocks.push(
        <label
          key={`t-${idx}`}
          className={`reader-md-task ${checked ? "checked" : ""} ${canToggleTasks ? "interactive" : ""}`}
        >
          <input
            type="checkbox"
            checked={checked}
            disabled={!canToggleTasks}
            onChange={() => onToggleTaskLine(idx)}
          />
          <span>{renderInlineMarkdown(taskMatch[2], `t-${idx}`)}</span>
        </label>,
      );
      return;
    }
    const quoteMatch = /^>\s*(.*)$/.exec(trimmed);
    if (quoteMatch) {
      blocks.push(
        <blockquote key={`q-${idx}`} className="reader-md-quote">
          {renderInlineMarkdown(quoteMatch[1], `q-${idx}`)}
        </blockquote>,
      );
      return;
    }
    const bulletMatch = /^[-*+]\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      blocks.push(
        <p key={`b-${idx}`} className="reader-md-list">
          <span className="reader-md-bullet" aria-hidden="true">
            •
          </span>
          <span>{renderInlineMarkdown(bulletMatch[1], `b-${idx}`)}</span>
        </p>,
      );
      return;
    }
    const orderedMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
    if (orderedMatch) {
      blocks.push(
        <p key={`o-${idx}`} className="reader-md-list">
          <span className="reader-md-bullet">{orderedMatch[1]}</span>
          <span>{renderInlineMarkdown(orderedMatch[2], `o-${idx}`)}</span>
        </p>,
      );
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="reader-md-p">
        {renderInlineMarkdown(trimmed, `p-${idx}`)}
      </p>,
    );
  });

  return blocks;
}

export function NoteReaderOverlay({
  note,
  allNotes,
  edges,
  userId,
  role,
  activeFloorClockKey = null,
  indentRect = null,
  exiting = false,
  onClose,
  onEdit,
  onStepClock,
  onToggleClockBackdrop,
  onRoll,
  onSelectLinkedNote,
  onEditEdge,
  onToggleTask,
  onArchiveToggle,
  onDelete,
}: {
  note: Note;
  allNotes: Note[];
  edges: NoteEdge[];
  userId: string;
  role: string;
  activeFloorClockKey?: string | null;
  indentRect?: IndentRect | null;
  exiting?: boolean;
  onClose: () => void;
  onEdit: (openTools?: boolean) => void;
  onStepClock: (noteId: string, capId: string, delta: number) => void;
  onToggleClockBackdrop: (noteId: string, capId: string) => void;
  onRoll: (notation: string, label: string, noteId?: string) => void;
  onSelectLinkedNote: (noteId: string) => void;
  onEditEdge: (edge: NoteEdge) => void;
  onToggleTask?: (noteId: string, nextBody: string) => void;
  onArchiveToggle?: (noteId: string, archive: boolean) => void;
  onDelete?: (noteId: string) => void;
}) {
  const { isMobileUi } = useViewportStage();
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [confirmBurn, setConfirmBurn] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [historyStack, setHistoryStack] = useState<string[]>([]);

  const sealed = !canReadNote(note, userId, role);
  const canEdit =
    role !== "observer" && (role === "gm" || note.authorId === userId);
  const canRoll = role !== "observer";

  const media = useMemo(() => (sealed ? [] : noteMediaList(note)), [note, sealed]);
  const clocks = useMemo(
    () =>
      sealed
        ? []
        : note.capabilities.filter((c) => c.enabled && c.type === "event_clock"),
    [note.capabilities, sealed],
  );
  const diceCaps = useMemo(
    () =>
      sealed
        ? []
        : note.capabilities.filter((c) => c.enabled && c.type === "dice_action"),
    [note.capabilities, sealed],
  );
  const relatedEdges = useMemo(
    () =>
      edges
        .filter((e) => e.fromNoteId === note.id || e.toNoteId === note.id)
        .map((edge) => {
          const otherId =
            edge.fromNoteId === note.id ? edge.toNoteId : edge.fromNoteId;
          const other = allNotes.find((n) => n.id === otherId);
          const parsed = parseEdgeLabel(edge.label);
          return {
            edge,
            otherId,
            otherTitle: other
              ? canReadNote(other, userId, role)
                ? other.title
                : "机密便签"
              : "已移除便签",
            otherArchived: Boolean(other?.archivedAt),
            labelText: parsed.text || "关联线索",
          };
        }),
    [edges, note.id, allNotes, userId, role],
  );

  // Reset transient states when switching to another note
  useEffect(() => {
    setLightboxIdx(null);
    setConfirmBurn(false);
    setConfirmArchive(false);
    setOverflowOpen(false);
  }, [note.id]);

  // Keyboard shortcut: E opens Edit Mode for editors (Esc is handled via TrayOverlay / handleOverlayClose)
  useEffect(() => {
    if (exiting) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable),
      );
      if (
        !inEditable &&
        lightboxIdx === null &&
        canEdit &&
        !sealed &&
        (e.key === "e" || e.key === "E") &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        onEdit(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exiting, lightboxIdx, canEdit, sealed, onEdit]);

  const handleToggleTaskLine = (lineIndex: number) => {
    if (!canEdit || !onToggleTask) return;
    const lines = String(note.body ?? "").replace(/\r\n/g, "\n").split("\n");
    const line = lines[lineIndex];
    if (!line) return;
    const nextLine = line.replace(
      /^(\s*[-*+]\s+\[)([ xX])(\])/,
      (_m, pre, mark, post) => `${pre}${mark.toLowerCase() === "x" ? " " : "x"}${post}`,
    );
    if (nextLine === line) return;
    lines[lineIndex] = nextLine;
    onToggleTask(note.id, lines.join("\n"));
  };

  const handleOverlayClose = () => {
    if (lightboxIdx !== null) {
      setLightboxIdx(null);
      return;
    }
    if (overflowOpen) {
      setOverflowOpen(false);
      return;
    }
    onClose();
  };

  const handleJumpLinkedNote = (targetId: string) => {
    if (!targetId || targetId === note.id) return;
    setHistoryStack((prev) => [...prev.slice(-19), note.id]);
    onSelectLinkedNote(targetId);
  };

  const handleBackPreviousNote = () => {
    if (historyStack.length === 0) return;
    const prevId = historyStack[historyStack.length - 1];
    setHistoryStack((prev) => prev.slice(0, -1));
    onSelectLinkedNote(prevId);
  };

  const activeLightbox =
    lightboxIdx !== null ? (media[lightboxIdx] ?? null) : null;

  return (
    <>
      <TrayOverlay
        menu="reader"
        title={sealed ? "机密封条" : `${note.title || "未命名便签"} · 阅读详情`}
        onClose={handleOverlayClose}
        indentRect={indentRect}
        exiting={exiting}
        hideHeader
      >
        <header className="tray-overlay-head note-reader-head">
          <div className="note-reader-kicker">
            {historyStack.length > 0 && (
              <button
                type="button"
                className="note-reader-back-btn"
                onClick={handleBackPreviousNote}
              >
                ← 返回上一条
              </button>
            )}
            <span>{STYLE_LABELS[note.cardStyle] ?? "纸笺"}</span>
            {note.authorName && <span>· {note.authorName}</span>}
            {note.archivedAt && <span>· 归档盒</span>}
          </div>
          <div className="note-reader-head-actions">
            {!isMobileUi && canEdit && !sealed && onArchiveToggle && (
              !note.archivedAt && relatedEdges.length > 0 && confirmArchive ? (
                <>
                  <button
                    type="button"
                    className="note-reader-action-btn danger"
                    title="归档会清除该线索当前所有关联连线，放回台面时不会恢复旧连线"
                    onClick={() => {
                      setConfirmArchive(false);
                      onArchiveToggle(note.id, true);
                    }}
                  >
                    归档（清 {relatedEdges.length} 连线）
                  </button>
                  <button
                    type="button"
                    className="note-reader-action-btn"
                    onClick={() => setConfirmArchive(false)}
                  >
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="note-reader-action-btn"
                  title={
                    note.archivedAt
                      ? "放回台面（归档时清除的旧连线不会自动恢复）"
                      : relatedEdges.length > 0
                        ? `归档会清除 ${relatedEdges.length} 条关联连线，且恢复时不还原`
                        : "归档到归档盒"
                  }
                  onClick={() => {
                    if (!note.archivedAt && relatedEdges.length > 0) {
                      setConfirmBurn(false);
                      setConfirmArchive(true);
                    } else {
                      onArchiveToggle(note.id, !note.archivedAt);
                    }
                  }}
                >
                  {note.archivedAt ? "放回台面" : "归档"}
                </button>
              )
            )}
            {!isMobileUi && canEdit && !sealed && onDelete && (
              confirmBurn ? (
                <>
                  <button
                    type="button"
                    className="note-reader-action-btn danger"
                    title={`永久删除「${note.title || "(无标题)"}」，此操作不可撤销`}
                    onClick={() => onDelete(note.id)}
                  >
                    确认焚毁
                  </button>
                  <button
                    type="button"
                    className="note-reader-action-btn"
                    onClick={() => setConfirmBurn(false)}
                  >
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="note-reader-action-btn"
                  onClick={() => {
                    setConfirmArchive(false);
                    setConfirmBurn(true);
                  }}
                >
                  焚毁
                </button>
              )
            )}
            {isMobileUi && canEdit && !sealed && (onArchiveToggle || onDelete) && (
              <div className="note-reader-overflow-wrap">
                <button
                  type="button"
                  className="note-reader-action-btn"
                  aria-expanded={overflowOpen}
                  aria-label="更多档案操作"
                  onClick={() => setOverflowOpen((prev) => !prev)}
                >
                  ···
                </button>
                {overflowOpen && (
                  <div className="note-reader-overflow-menu" role="menu">
                    {onArchiveToggle && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOverflowOpen(false);
                          onArchiveToggle(note.id, !note.archivedAt);
                        }}
                      >
                        {note.archivedAt ? "放回台面" : "归档便签"}
                      </button>
                    )}
                    {onDelete && (
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        onClick={() => {
                          setOverflowOpen(false);
                          if (
                            typeof window === "undefined" ||
                            window.confirm(
                              `确定永久焚毁「${note.title || "(无标题)"}」吗？此操作不可撤销。`,
                            )
                          ) {
                            onDelete(note.id);
                          }
                        }}
                      >
                        永久焚毁
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {canEdit && !sealed && (
              <button
                type="button"
                className="note-reader-edit-btn"
                title="进入完整编辑页 (E)"
                onClick={() => onEdit(false)}
              >
                编辑
              </button>
            )}
            <button
              type="button"
              className="tray-overlay-close"
              aria-label="关闭阅读界面"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>

        <div className="note-reader-scroll">
            {sealed ? (
              <div className="note-reader-sealed">
                <h2>机密封条</h2>
                <p>这张便签仅对授权成员开放。</p>
              </div>
            ) : (
              <>
                <h1
                  className="note-reader-title"
                  onDoubleClick={() => {
                    if (canEdit) onEdit(false);
                  }}
                >
                  {note.title || "未命名便签"}
                </h1>

                {media.length > 0 && (
                  <div
                    className={`note-reader-gallery ${media.length === 1 ? "single" : ""}`}
                  >
                    {media.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        className="note-reader-photo"
                        onClick={() => setLightboxIdx(idx)}
                        title="点击放大查看影像"
                      >
                        <img
                          src={item.url || item.path}
                          alt={item.caption || note.title}
                        />
                        {item.caption && <span>{item.caption}</span>}
                      </button>
                    ))}
                  </div>
                )}

                {note.body?.trim() ? (
                  <div
                    className="note-reader-body"
                    onDoubleClick={() => {
                      if (canEdit) onEdit(false);
                    }}
                  >
                    {renderMarkdownBlocks(
                      note.body,
                      canEdit && Boolean(onToggleTask),
                      handleToggleTaskLine,
                    )}
                  </div>
                ) : (
                  <p className="note-reader-empty-body">
                    暂无正文记录{canEdit ? "，点击右上角「编辑」补充内容。" : "。"}
                  </p>
                )}

                {/* All Progress Clocks — full detail + direct step & floor projection */}
                {(clocks.length > 0 || canEdit) && (
                  <section className="note-reader-section">
                    <div className="note-reader-section-head">
                      <h3>
                        进度钟
                        {clocks.length > 0 && <small> · {clocks.length}</small>}
                      </h3>
                      {canEdit && (
                        <button
                          type="button"
                          className="note-reader-subtle-btn"
                          onClick={() => onEdit(true)}
                        >
                          {clocks.length > 0 ? "管理 / ＋新增" : "＋ 添加进度钟"}
                        </button>
                      )}
                    </div>
                    {clocks.length > 0 && (
                      <div className="note-reader-clocks">
                        {clocks.map((cap) => {
                          const segs = Math.max(
                            2,
                            Math.min(24, Number(cap.data?.segments) || 6),
                          );
                          const val = Math.max(
                            0,
                            Math.min(segs, Number(cap.data?.value) || 0),
                          );
                          const name = String(
                            cap.data?.name || "事件钟",
                          ).trim();
                          const consequence = String(
                            cap.data?.consequence || "",
                          ).trim();
                          const clockKey = `${note.id}:${cap.id}`;
                          const isProjected = activeFloorClockKey === clockKey;
                          const isFull = val >= segs;
                          const isCritical = !isFull && segs - val === 1;
                          return (
                            <div
                              key={cap.id}
                              className={`note-reader-clock-item ${isProjected ? "is-projected" : ""} ${isFull ? "is-full" : isCritical ? "is-critical" : ""}`}
                            >
                              <div className="note-reader-clock-top">
                                <button
                                  type="button"
                                  className="note-reader-clock-name"
                                  title={
                                    isProjected
                                      ? "点击取消台面底纹投影"
                                      : "点击投射为台面巨型底纹"
                                  }
                                  disabled={Boolean(note.archivedAt)}
                                  onClick={() =>
                                    onToggleClockBackdrop(note.id, cap.id)
                                  }
                                >
                                  {isProjected && (
                                    <i
                                      className="clock-live-dot"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>{name}</span>
                                </button>
                                <div className="note-reader-clock-controls">
                                  <span className="note-reader-clock-val">
                                    {val}
                                    <small>/{segs}</small>
                                  </span>
                                  {canEdit && (
                                    <span className="note-reader-clock-steps">
                                      <button
                                        type="button"
                                        aria-label={`回退 ${name}`}
                                        disabled={val <= 0}
                                        onClick={() =>
                                          onStepClock(note.id, cap.id, -1)
                                        }
                                      >
                                        −
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`推进 ${name}`}
                                        disabled={val >= segs}
                                        onClick={() =>
                                          onStepClock(note.id, cap.id, 1)
                                        }
                                      >
                                        ＋
                                      </button>
                                    </span>
                                  )}
                                  {!note.archivedAt && (
                                    <button
                                      type="button"
                                      className={`note-reader-pin-btn ${isProjected ? "active" : ""}`}
                                      onClick={() =>
                                        onToggleClockBackdrop(note.id, cap.id)
                                      }
                                    >
                                      {isProjected ? "底纹中" : "投射"}
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div
                                className="note-reader-clock-track"
                                aria-hidden="true"
                              >
                                {Array.from({ length: segs }, (_, idx) => (
                                  <i
                                    key={idx}
                                    className={idx < val ? "filled" : ""}
                                  />
                                ))}
                              </div>
                              {consequence && (
                                <p className="note-reader-clock-consequence">
                                  满格后果：{consequence}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                )}

                {/* Direct Dice Action Buttons */}
                {diceCaps.length > 0 && (
                  <section className="note-reader-section">
                    <div className="note-reader-section-head">
                      <h3>桌面检定</h3>
                    </div>
                    <div className="note-reader-dice-list">
                      {diceCaps.map((cap) => {
                        const notation = String(
                          cap.data?.notation || "1d20",
                        ).trim();
                        const label = String(cap.data?.label || "").trim();
                        const last = cap.data?.last;
                        return (
                          <button
                            key={cap.id}
                            type="button"
                            className="note-reader-dice-btn"
                            disabled={!canRoll}
                            onClick={() =>
                              onRoll(
                                notation,
                                label || note.title || "",
                                note.id,
                              )
                            }
                          >
                            <span aria-hidden="true">⚄</span>
                            <strong>
                              {label ? `${label} · ${notation}` : notation}
                            </strong>
                            {last != null && <small>上次 {last}</small>}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Connected Clue Links */}
                {relatedEdges.length > 0 && (
                  <section className="note-reader-section">
                    <div className="note-reader-section-head">
                      <h3>
                        关联线索
                        <small> · {relatedEdges.length}</small>
                      </h3>
                    </div>
                    <div className="note-reader-links">
                      {relatedEdges.map((item) => (
                        <div key={item.edge.id} className="note-reader-link-row">
                          <button
                            type="button"
                            className="note-reader-link-jump"
                            disabled={item.otherArchived}
                            onClick={() => handleJumpLinkedNote(item.otherId)}
                            title={
                              item.otherArchived
                                ? "对方已收纳在归档盒中"
                                : `聚焦查看「${item.otherTitle}」`
                            }
                          >
                            <span className="note-reader-link-tag">
                              {item.labelText}
                            </span>
                            <strong>{item.otherTitle}</strong>
                            <small>→</small>
                          </button>
                          {role !== "observer" && (
                            <button
                              type="button"
                              className="note-reader-link-edit"
                              title="编辑关系纸签"
                              onClick={() => onEditEdge(item.edge)}
                            >
                              改签
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
      </TrayOverlay>

      {/* Lightbox for reader photos */}
      {activeLightbox && (
        <div
          className="note-lightbox-overlay dom-driven"
          role="dialog"
          aria-modal="true"
          aria-label="影像全屏预览"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxIdx(null);
          }}
        >
          <button
            type="button"
            className="note-lightbox-close"
            aria-label="退出全屏预览"
            onClick={() => setLightboxIdx(null)}
          >
            X
          </button>
          <img
            className="note-lightbox-img"
            src={activeLightbox.url || activeLightbox.path}
            alt={activeLightbox.caption || note.title}
          />
          {media.length > 1 && (
            <div className="note-lightbox-nav">
              <button
                type="button"
                aria-label="上一张"
                onClick={() =>
                  setLightboxIdx(
                    (idx) =>
                      ((idx ?? 0) - 1 + media.length) % media.length,
                  )
                }
              >
                ←
              </button>
              <span>
                {String((lightboxIdx ?? 0) + 1).padStart(2, "0")} /{" "}
                {String(media.length).padStart(2, "0")}
              </span>
              <button
                type="button"
                aria-label="下一张"
                onClick={() =>
                  setLightboxIdx((idx) => ((idx ?? 0) + 1) % media.length)
                }
              >
                →
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
