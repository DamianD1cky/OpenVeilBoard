import type { Member, Note } from "../../domain/types";
import { isNotePinLabel, type ResolvedNotePin } from "./notePinUtils.ts";
import {
  BLUEPRINT_STAMP_KINDS,
  BLUEPRINT_STAMP_LABELS,
  BLUEPRINT_TOKEN_LABELS,
  type BlueprintDoorState,
  type BlueprintFloorSnapshot,
  type BlueprintLabelSize,
  type BlueprintRotation,
  type BlueprintSelection,
  type BlueprintStampKind,
  type BlueprintTokenKind,
} from "./types.ts";

export interface CadMapInspectorProps {
  floor: BlueprintFloorSnapshot;
  selection: BlueprintSelection;
  isGmEditor: boolean;
  members: Member[];
  notes: Note[];
  visibleNotePins: ReadonlyMap<string, ResolvedNotePin>;
  onOpenNote: (noteId: string) => void;
  onClose: () => void;
  onUpdateDoorState: (doorId: string, state: BlueprintDoorState) => void;
  onDeleteDoor: (doorId: string) => void;
  onUpdateStamp: (
    stampId: string,
    patch: { kind?: BlueprintStampKind; rotation?: BlueprintRotation },
  ) => void;
  onDeleteStamp: (stampId: string) => void;
  onUpdateLabel: (
    labelId: string,
    patch: { text?: string; size?: BlueprintLabelSize; noteId?: string | null },
  ) => void;
  onDeleteLabel: (labelId: string) => void;
  onUpdateToken: (
    tokenId: string,
    patch: {
      label?: string;
      glyph?: string;
      kind?: BlueprintTokenKind;
      ownerUserId?: string | null;
      isHidden?: boolean;
    },
  ) => void;
  onDeleteToken: (tokenId: string) => void;
}

const DOOR_STATES: Array<{ id: BlueprintDoorState; label: string }> = [
  { id: "open", label: "开启 OPEN" },
  { id: "closed", label: "关闭 CLOSED" },
  { id: "locked", label: "锁闭 LOCKED" },
];

const ROTATIONS: BlueprintRotation[] = [0, 90, 180, 270];

export function CadMapInspector({
  floor,
  selection,
  isGmEditor,
  members,
  notes,
  visibleNotePins,
  onOpenNote,
  onClose,
  onUpdateDoorState,
  onDeleteDoor,
  onUpdateStamp,
  onDeleteStamp,
  onUpdateLabel,
  onDeleteLabel,
  onUpdateToken,
  onDeleteToken,
}: CadMapInspectorProps) {
  if (!selection) return null;

  if (selection.kind === "door") {
    const door = floor.doors.find((d) => d.id === selection.id);
    if (!door) return null;
    return (
      <aside className="cad-map-inspector" aria-label="防爆门属性">
        <div className="cad-map-inspector-head">
          <strong>防爆门 ({door.x}, {door.y})</strong>
          <button type="button" className="cad-map-btn" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="cad-map-inspector-meta">
          朝向：{door.orientation === "h" ? "水平墙槽（南北通行）" : "垂直墙槽（东西通行）"}
        </p>
        {isGmEditor ? (
          <>
            <div className="cad-map-inspector-row">
              {DOOR_STATES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`cad-map-btn ${door.state === item.id ? "active" : ""}`}
                  onClick={() => onUpdateDoorState(door.id, item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="cad-map-btn danger"
              onClick={() => onDeleteDoor(door.id)}
            >
              拆除防爆门
            </button>
          </>
        ) : (
          <p className="cad-map-inspector-meta">
            状态：{DOOR_STATES.find((s) => s.id === door.state)?.label ?? door.state}
          </p>
        )}
      </aside>
    );
  }

  if (selection.kind === "stamp") {
    const stamp = floor.stamps.find((s) => s.id === selection.id);
    if (!stamp) return null;
    return (
      <aside className="cad-map-inspector" aria-label="矢量图章属性">
        <div className="cad-map-inspector-head">
          <strong>图章 · {BLUEPRINT_STAMP_LABELS[stamp.kind]}</strong>
          <button type="button" className="cad-map-btn" onClick={onClose}>
            ×
          </button>
        </div>
        {isGmEditor ? (
          <>
            <label className="cad-map-field">
              <span>类型</span>
              <select
                className="cad-map-select"
                value={stamp.kind}
                onChange={(e) =>
                  onUpdateStamp(stamp.id, {
                    kind: e.target.value as BlueprintStampKind,
                  })
                }
              >
                {BLUEPRINT_STAMP_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {BLUEPRINT_STAMP_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <div className="cad-map-inspector-row">
              {ROTATIONS.map((rot) => (
                <button
                  key={rot}
                  type="button"
                  className={`cad-map-btn ${stamp.rotation === rot ? "active" : ""}`}
                  onClick={() => onUpdateStamp(stamp.id, { rotation: rot })}
                >
                  {rot}°
                </button>
              ))}
            </div>
            <button
              type="button"
              className="cad-map-btn danger"
              onClick={() => onDeleteStamp(stamp.id)}
            >
              删除图章
            </button>
          </>
        ) : (
          <p className="cad-map-inspector-meta">
            坐标：({stamp.x}, {stamp.y}) · {stamp.rotation}°
          </p>
        )}
      </aside>
    );
  }

  if (selection.kind === "label") {
    const label = floor.labels.find((l) => l.id === selection.id);
    if (!label) return null;
    if (isNotePinLabel(label)) {
      const resolved = visibleNotePins.get(label.id);
      if (!resolved) return null;
      return (
        <aside className="cad-map-inspector" aria-label="线索便签图钉属性">
          <div className="cad-map-inspector-head">
            <strong>◈ 线索便签图钉</strong>
            <button type="button" className="cad-map-btn" onClick={onClose}>
              ×
            </button>
          </div>
          <p className="cad-map-inspector-meta">
            坐标：({Math.floor(label.x)}, {Math.floor(label.y)}) ·{" "}
            {resolved.status === "secret"
              ? "仅 GM 可见（公开后 PL 自动可见）"
              : resolved.status === "archived"
                ? "已归档档案"
                : resolved.status === "missing"
                  ? "关联便签已失效"
                  : "全员可见线索"}
          </p>
          <div className="cad-map-pin-inspector-preview">
            <strong>{resolved.title}</strong>
            <p>{resolved.snippet || "（该线索便签暂无文字正文）"}</p>
          </div>
          {resolved.note && (
            <button
              type="button"
              className="cad-map-btn active"
              onClick={() => onOpenNote(resolved.noteId)}
            >
              打开完整档案
            </button>
          )}
          {isGmEditor && (
            <>
              <label className="cad-map-field">
                <span>更换关联便签</span>
                <select
                  className="cad-map-select"
                  value={resolved.note ? resolved.noteId : ""}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (!nextId) return;
                    const picked = notes.find((n) => n.id === nextId);
                    if (!picked) return;
                    onUpdateLabel(label.id, {
                      noteId: picked.id,
                      text: (picked.title.trim() || "未命名便签").slice(0, 48),
                    });
                  }}
                >
                  {!resolved.note && (
                    <option value="">（当前绑定已失效，请重选）</option>
                  )}
                  {notes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title || "未命名便签"}
                      {n.archivedAt ? " [归档]" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cad-map-btn danger"
                onClick={() => onDeleteLabel(label.id)}
              >
                移除图钉（保留原便签）
              </button>
            </>
          )}
        </aside>
      );
    }
    return (
      <aside className="cad-map-inspector" aria-label="文字标签属性">
        <div className="cad-map-inspector-head">
          <strong>文字标签</strong>
          <button type="button" className="cad-map-btn" onClick={onClose}>
            ×
          </button>
        </div>
        {isGmEditor ? (
          <>
            <label className="cad-map-field">
              <span>内容（1–48 字）</span>
              <input
                className="cad-map-input"
                maxLength={48}
                defaultValue={label.text}
                key={label.id}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next && next !== label.text) {
                    onUpdateLabel(label.id, { text: next });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
            </label>
            <div className="cad-map-inspector-row">
              <button
                type="button"
                className={`cad-map-btn ${label.size === "sm" ? "active" : ""}`}
                onClick={() => onUpdateLabel(label.id, { size: "sm" })}
              >
                小字 SM
              </button>
              <button
                type="button"
                className={`cad-map-btn ${label.size === "md" ? "active" : ""}`}
                onClick={() => onUpdateLabel(label.id, { size: "md" })}
              >
                大字 MD
              </button>
            </div>
            {notes.length > 0 && (
              <label className="cad-map-field">
                <span>转为线索便签图钉</span>
                <select
                  className="cad-map-select"
                  value=""
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (!nextId) return;
                    const picked = notes.find((n) => n.id === nextId);
                    if (!picked) return;
                    onUpdateLabel(label.id, {
                      noteId: picked.id,
                      text: (picked.title.trim() || label.text).slice(0, 48),
                    });
                  }}
                >
                  <option value="">选择便签绑定到此处…</option>
                  {notes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title || "未命名便签"}
                      {n.archivedAt ? " [归档]" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              className="cad-map-btn danger"
              onClick={() => onDeleteLabel(label.id)}
            >
              删除标签
            </button>
          </>
        ) : (
          <p className="cad-map-inspector-meta">{label.text}</p>
        )}
      </aside>
    );
  }

  const token = floor.tokens.find((t) => t.id === selection.id);
  if (!token) return null;
  const ownerMember = members.find((m) => m.userId === token.ownerUserId);
  return (
    <aside className="cad-map-inspector" aria-label="雷达棋子属性">
      <div className="cad-map-inspector-head">
        <strong>棋子 · {token.label}</strong>
        <button type="button" className="cad-map-btn" onClick={onClose}>
          ×
        </button>
      </div>
      {isGmEditor ? (
        <>
          <label className="cad-map-field">
            <span>名称</span>
            <input
              className="cad-map-input"
              maxLength={40}
              defaultValue={token.label}
              key={`${token.id}-label`}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== token.label) {
                  onUpdateToken(token.id, { label: next });
                }
              }}
            />
          </label>
          <label className="cad-map-field">
            <span>代号（1–4 字符）</span>
            <input
              className="cad-map-input"
              maxLength={4}
              defaultValue={token.glyph}
              key={`${token.id}-glyph`}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next && next !== token.glyph) {
                  onUpdateToken(token.id, { glyph: next });
                }
              }}
            />
          </label>
          <label className="cad-map-field">
            <span>类型</span>
            <select
              className="cad-map-select"
              value={token.kind}
              onChange={(e) =>
                onUpdateToken(token.id, {
                  kind: e.target.value as BlueprintTokenKind,
                })
              }
            >
              {(
                Object.keys(BLUEPRINT_TOKEN_LABELS) as BlueprintTokenKind[]
              ).map((k) => (
                <option key={k} value={k}>
                  {BLUEPRINT_TOKEN_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="cad-map-field">
            <span>控制成员（PL 仅可拖动本人棋子）</span>
            <select
              className="cad-map-select"
              value={token.ownerUserId ?? ""}
              onChange={(e) =>
                onUpdateToken(token.id, {
                  ownerUserId: e.target.value || null,
                })
              }
            >
              <option value="">无归属（仅 GM）</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name} ({m.role.toUpperCase()})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={`cad-map-btn ${token.isHidden ? "active" : ""}`}
            aria-pressed={token.isHidden}
            onClick={() =>
              onUpdateToken(token.id, { isHidden: !token.isHidden })
            }
          >
            {token.isHidden ? "GM 隐藏威胁：开（PL 不可见）" : "公开可见：开"}
          </button>
          <button
            type="button"
            className="cad-map-btn danger"
            onClick={() => onDeleteToken(token.id)}
          >
            删除棋子
          </button>
        </>
      ) : (
        <div className="cad-map-inspector-meta">
          <div>类型：{BLUEPRINT_TOKEN_LABELS[token.kind]}</div>
          <div>归属：{ownerMember ? ownerMember.name : "GM"}</div>
          <div>
            坐标：({token.x.toFixed(1)}, {token.y.toFixed(1)})
          </div>
        </div>
      )}
    </aside>
  );
}
