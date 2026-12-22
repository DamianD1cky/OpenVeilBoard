import { useMemo, useState } from "react";
import type { Note } from "../../domain/types";
import {
  extractNotePreviewSnippet,
  isNoteSecretForPlayers,
} from "./notePinUtils.ts";

export interface CadMapNotePinPickerProps {
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  stageWidth: number;
  stageHeight: number;
  notes: Note[];
  pinnedNoteIds: ReadonlySet<string>;
  onPinNote: (note: Note) => void;
  onCreateAndPin?: (title: string, body: string) => Promise<void>;
  onClose: () => void;
}

export function CadMapNotePinPicker({
  x,
  y,
  anchorX,
  anchorY,
  stageWidth,
  stageHeight,
  notes,
  pinnedNoteIds,
  onPinNote,
  onCreateAndPin,
  onClose,
}: CadMapNotePinPickerProps) {
  const [mode, setMode] = useState<"pick" | "create">("pick");
  const [query, setQuery] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [creating, setCreating] = useState(false);

  const filteredNotes = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const sorted = [...notes].sort((a, b) => {
      if (Boolean(a.archivedAt) !== Boolean(b.archivedAt)) {
        return a.archivedAt ? 1 : -1;
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    if (!needle) return sorted;
    return sorted.filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        item.body.toLowerCase().includes(needle),
    );
  }, [notes, query]);

  const panelW = 320;
  const panelH = 340;
  const margin = 12;
  const left = Math.max(
    margin,
    Math.min(stageWidth - panelW - margin, anchorX + 14),
  );
  const top = Math.max(
    margin,
    Math.min(stageHeight - panelH - margin, anchorY - 24),
  );

  const handleCreateSubmit = async () => {
    if (!onCreateAndPin || creating) return;
    const title = newTitle.trim();
    if (!title) return;
    setCreating(true);
    try {
      await onCreateAndPin(title, newBody.trim());
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="cad-map-pin-picker"
      role="dialog"
      aria-label="在地图上钉便签"
      style={{ left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="cad-map-pin-picker-head">
        <strong>
          ◈ 钉线索便签 ({Math.floor(x)}, {Math.floor(y)})
        </strong>
        <button
          type="button"
          className="cad-map-btn"
          aria-label="关闭钉便签面板"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="cad-map-pin-picker-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "pick"}
          className={`cad-map-btn ${mode === "pick" ? "active" : ""}`}
          onClick={() => setMode("pick")}
        >
          选择已有便签 ({notes.length})
        </button>
        {onCreateAndPin && (
          <button
            type="button"
            role="tab"
            aria-selected={mode === "create"}
            className={`cad-map-btn ${mode === "create" ? "active" : ""}`}
            onClick={() => setMode("create")}
          >
            + 新建并钉入
          </button>
        )}
      </div>

      {mode === "pick" ? (
        <>
          <input
            type="text"
            className="cad-map-input"
            placeholder="搜索便签标题或正文…"
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="cad-map-pin-picker-list">
            {filteredNotes.length === 0 ? (
              <p className="cad-map-inspector-meta">
                {notes.length === 0
                  ? "当前房间还没有便签，可点上方「+ 新建并钉入」。"
                  : "没有匹配的便签。"}
              </p>
            ) : (
              filteredNotes.map((note) => {
                const secret = isNoteSecretForPlayers(note);
                const archived = Boolean(note.archivedAt);
                const pinned = pinnedNoteIds.has(note.id);
                const snippet = extractNotePreviewSnippet(note.body, 58);
                return (
                  <button
                    key={note.id}
                    type="button"
                    className="cad-map-pin-picker-item"
                    onClick={() => onPinNote(note)}
                  >
                    <div className="cad-map-pin-picker-item-row">
                      <span className="cad-map-pin-picker-item-title">
                        {note.title || "未命名便签"}
                      </span>
                      <span className="cad-map-pin-picker-tags">
                        {secret && (
                          <em className="cad-map-pin-badge tone-alert">密</em>
                        )}
                        {archived && (
                          <em className="cad-map-pin-badge tone-muted">档</em>
                        )}
                        {pinned && (
                          <em className="cad-map-pin-badge tone-normal">已钉</em>
                        )}
                      </span>
                    </div>
                    {snippet && (
                      <span className="cad-map-pin-picker-item-snippet">
                        {snippet}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </>
      ) : (
        <div className="cad-map-pin-picker-create">
          <label className="cad-map-field">
            <span>线索标题</span>
            <input
              type="text"
              className="cad-map-input"
              maxLength={48}
              placeholder="例如：气闸室血迹报告"
              value={newTitle}
              autoFocus
              disabled={creating}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </label>
          <label className="cad-map-field">
            <span>线索正文（Hover 时直接展示）</span>
            <textarea
              className="cad-map-input cad-map-textarea"
              rows={4}
              placeholder="输入鼠标悬停时想提醒玩家的线索详情…"
              value={newBody}
              disabled={creating}
              onChange={(e) => setNewBody(e.target.value)}
            />
          </label>
          <div className="cad-map-inspector-row">
            <button
              type="button"
              className="cad-map-btn active"
              disabled={creating || !newTitle.trim()}
              onClick={() => void handleCreateSubmit()}
            >
              {creating ? "创建中…" : "创建并钉在此处"}
            </button>
            <button
              type="button"
              className="cad-map-btn"
              disabled={creating}
              onClick={onClose}
            >
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
