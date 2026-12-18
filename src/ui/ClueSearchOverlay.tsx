import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { Note, NoteEdge } from "../domain/types";
import {
  listNoteRelations,
  searchNotes,
  type SearchScope,
} from "../domain/noteSearch";
import type { IndentRect } from "./PaperDialog";
import { TrayOverlay } from "./TrayOverlay";
import { useViewportStage } from "./ViewportStageProvider";

const CARD_STYLE_LABELS: Record<string, string> = {
  note: "便签",
  dossier: "档案",
  urgent: "紧急",
  polaroid: "影像",
  id_card: "证件",
};

const REASON_LABELS: Record<string, string> = {
  id: "ID",
  title: "标题",
  body: "正文",
  edge: "关系标签",
};

export function ClueSearchOverlay({
  notes,
  edges,
  userId,
  role,
  shellKind = "counter3d",
  noteNoun = "便签",
  onClose,
  onFocusNote,
  onOpenNote,
  indentRect = null,
  exiting = false,
}: {
  notes: Note[];
  edges: NoteEdge[];
  userId: string;
  role: "gm" | "player" | "observer";
  shellKind?: "counter3d" | "terminal2d";
  noteNoun?: string;
  onClose: () => void;
  onFocusNote?: (noteId: string) => void;
  onOpenNote: (noteId: string) => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
}) {
  const isTerminalShell = shellKind === "terminal2d";
  const { isMobileUi } = useViewportStage();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!exiting && !isMobileUi) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
  }, [exiting, isMobileUi]);

  const results = useMemo(
    () => searchNotes(notes, edges, query, { userId, role }, scope),
    [notes, edges, query, userId, role, scope],
  );

  useEffect(() => {
    setSelectedIndex((prev) =>
      results.length === 0 ? 0 : Math.min(prev, results.length - 1),
    );
  }, [results.length]);

  const selected = results[selectedIndex] ?? null;
  const selectedRelations = useMemo(
    () =>
      selected
        ? listNoteRelations(selected.note.id, notes, edges, userId, role)
        : [],
    [selected, notes, edges, userId, role],
  );

  const activeCount = useMemo(
    () => notes.filter((n) => !n.archivedAt).length,
    [notes],
  );
  const archivedCount = useMemo(
    () => notes.filter((n) => Boolean(n.archivedAt)).length,
    [notes],
  );

  const triggerPrimaryAction = (note: Note) => {
    if (isTerminalShell || note.archivedAt || !onFocusNote) {
      onOpenNote(note.id);
      return;
    }
    onFocusNote(note.id);
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % results.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + results.length) % results.length);
      }
      return;
    }
    if (e.key === "Enter" && selected) {
      e.preventDefault();
      if (e.shiftKey) {
        onOpenNote(selected.note.id);
      } else {
        triggerPrimaryAction(selected.note);
      }
    }
  };

  return (
    <TrayOverlay
      menu="search"
      title={isTerminalShell ? "SEARCH.SYS // 线索与关系检索" : `${noteNoun}检索`}
      onClose={onClose}
      indentRect={indentRect}
      exiting={exiting}
    >
      <div className="clue-search-controls">
        <input
          ref={inputRef}
          type="search"
          className="clue-search-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="按标题、正文、关系标签或 id: 检索…"
          aria-label="检索线索"
        />
        <div className="clue-search-scopes" role="group" aria-label="检索范围">
          {(
            [
              ["all", `全部 (${activeCount + archivedCount})`],
              ["active", `活跃 (${activeCount})`],
              ["archived", `归档 (${archivedCount})`],
            ] as Array<[SearchScope, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="tray-chip"
              aria-pressed={scope === id}
              onClick={() => {
                setScope(id);
                setSelectedIndex(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="clue-search-list" role="listbox" aria-label="检索结果">
        {results.length === 0 ? (
          <p className="clue-search-empty">
            {query.trim()
              ? `未找到匹配「${query.trim()}」的可见线索`
              : "当前范围内暂无可见线索"}
          </p>
        ) : (
          results.map((item, idx) => {
            const active = idx === selectedIndex;
            const styleLabel =
              CARD_STYLE_LABELS[item.note.cardStyle] ?? "便签";
            return (
              <div
                key={item.note.id}
                role="option"
                aria-selected={active}
                className={`clue-search-row ${active ? "active" : ""} ${item.archived ? "archived" : ""}`}
                onClick={() => setSelectedIndex(idx)}
                onDoubleClick={() => triggerPrimaryAction(item.note)}
              >
                <div className="clue-search-row-head">
                  <strong className="clue-search-title">
                    {item.note.title || "(无标题)"}
                  </strong>
                  <span className="clue-search-badges">
                    <code className="clue-search-id">#{item.shortId}</code>
                    <span className="clue-search-tag">{styleLabel}</span>
                    {item.archived && (
                      <span className="clue-search-tag archived">归档</span>
                    )}
                    {item.relationCount > 0 && (
                      <span className="clue-search-tag">
                        {item.relationCount} 关联
                      </span>
                    )}
                  </span>
                </div>
                {item.reasons.length > 0 && (
                  <div className="clue-search-reasons">
                    命中：
                    {item.reasons
                      .map((r) => REASON_LABELS[r] || r)
                      .join(" · ")}
                    {item.matchedEdgeLabels.length > 0 && (
                      <span>（{item.matchedEdgeLabels.join(" / ")}）</span>
                    )}
                  </div>
                )}
                {item.snippet && (
                  <p className="clue-search-snippet">{item.snippet}</p>
                )}
              </div>
            );
          })
        )}
      </div>

      {selected && (
        <div className="clue-search-detail">
          <div className="clue-search-detail-head">
            <div>
              <strong>{selected.note.title || "(无标题)"}</strong>
              <small>
                id:{selected.shortId}
                {selected.archived ? " · 已归档" : " · 活跃"}
              </small>
            </div>
            <div className="clue-search-detail-actions">
              {!isTerminalShell && !selected.archived && onFocusNote && (
                <button
                  type="button"
                  className="tray-chip"
                  onClick={() => onFocusNote(selected.note.id)}
                >
                  定位台面
                </button>
              )}
              <button
                type="button"
                className="tray-primary-btn"
                onClick={() => onOpenNote(selected.note.id)}
              >
                {isTerminalShell ? `打开${noteNoun}` : `阅读${noteNoun}`}
              </button>
            </div>
          </div>
          <div className="clue-search-relations">
            <span className="clue-search-rel-label">
              关联线索 ({selectedRelations.length})
            </span>
            {selectedRelations.length === 0 ? (
              <p className="clue-search-rel-empty">暂无关联连线</p>
            ) : (
              <div className="clue-search-rel-list">
                {selectedRelations.map((rel) => (
                  <button
                    key={rel.edge.id}
                    type="button"
                    className="clue-search-rel-chip"
                    onClick={() => {
                      if (!isTerminalShell && !rel.otherArchived && onFocusNote) {
                        onFocusNote(rel.otherId);
                      } else {
                        onOpenNote(rel.otherId);
                      }
                    }}
                    title={
                      rel.otherArchived
                        ? `打开已归档线索「${rel.otherTitle}」`
                        : `${isTerminalShell ? "打开" : "聚焦"}「${rel.otherTitle}」`
                    }
                  >
                    <span className="clue-search-rel-arrow">
                      {rel.relationArrow}
                    </span>
                    <strong>{rel.otherTitle}</strong>
                    <em>{rel.labelText}</em>
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="clue-search-kbd-hint">
            ↑↓ 选择 · Enter {isTerminalShell ? `打开${noteNoun}` : "定位卡片"} ·
            Shift+Enter 直接阅读 · Esc 关闭
          </p>
        </div>
      )}
    </TrayOverlay>
  );
}
