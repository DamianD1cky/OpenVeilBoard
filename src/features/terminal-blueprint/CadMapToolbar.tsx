import type { Member } from "../../domain/types";
import {
  BLUEPRINT_STAMP_KINDS,
  BLUEPRINT_STAMP_LABELS,
  type BlueprintRotation,
  type BlueprintStampKind,
  type BlueprintTool,
} from "./types.ts";

export interface CadMapToolbarProps {
  role: Member["role"];
  previewAsPlayer: boolean;
  disabled: boolean;
  tool: BlueprintTool;
  onSelectTool: (tool: BlueprintTool) => void;
  stampKind: BlueprintStampKind;
  onSelectStampKind: (kind: BlueprintStampKind) => void;
  stampRotation: BlueprintRotation;
  onRotateStamp: () => void;
  symX: boolean;
  symY: boolean;
  onToggleSymX: () => void;
  onToggleSymY: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}

const GM_TOOLS: Array<{ id: BlueprintTool; label: string; keyHint: string }> = [
  { id: "select", label: "选择", keyHint: "V" },
  { id: "brush", label: "挖空", keyHint: "B" },
  { id: "rect", label: "矩形", keyHint: "R" },
  { id: "corridor", label: "走廊", keyHint: "C" },
  { id: "erase", label: "砌墙", keyHint: "E" },
  { id: "door", label: "防爆门", keyHint: "D" },
  { id: "stamp", label: "图章", keyHint: "S" },
  { id: "label", label: "标签", keyHint: "T" },
  { id: "note_pin", label: "钉便签", keyHint: "N" },
  { id: "fog_reveal", label: "开雾", keyHint: "F" },
  { id: "fog_hide", label: "覆雾", keyHint: "" },
  { id: "token", label: "棋子", keyHint: "" },
  { id: "ping", label: "Ping", keyHint: "P" },
];

const PL_TOOLS: Array<{ id: BlueprintTool; label: string; keyHint: string }> = [
  { id: "select", label: "选择/移棋", keyHint: "V" },
  { id: "ping", label: "雷达 Ping", keyHint: "P" },
];

export function CadMapToolbar({
  role,
  previewAsPlayer,
  disabled,
  tool,
  onSelectTool,
  stampKind,
  onSelectStampKind,
  stampRotation,
  onRotateStamp,
  symX,
  symY,
  onToggleSymX,
  onToggleSymY,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onFit,
}: CadMapToolbarProps) {
  const isGmEditor = role === "gm" && !previewAsPlayer;
  const isObserver = role === "observer";
  const tools = isGmEditor ? GM_TOOLS : isObserver ? [] : PL_TOOLS;

  return (
    <div className="cad-map-toolbar" role="toolbar" aria-label="工程蓝图工具栏">
      {isObserver ? (
        <span className="cad-map-readonly-pill">旁观者只读视图 · 拖拽平移 / 滚轮缩放</span>
      ) : (
        <div className="cad-map-tool-group">
          {tools.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`cad-map-btn ${tool === item.id ? "active" : ""}`}
              aria-pressed={tool === item.id}
              disabled={disabled}
              title={item.keyHint ? `${item.label} (${item.keyHint})` : item.label}
              onClick={() => onSelectTool(item.id)}
            >
              <span>{item.label}</span>
              {item.keyHint && <kbd>{item.keyHint}</kbd>}
            </button>
          ))}
        </div>
      )}

      {isGmEditor && tool === "stamp" && (
        <div className="cad-map-tool-group cad-map-stamp-bar">
          <select
            aria-label="选择矢量图章"
            className="cad-map-select"
            value={stampKind}
            disabled={disabled}
            onChange={(e) =>
              onSelectStampKind(e.target.value as BlueprintStampKind)
            }
          >
            {BLUEPRINT_STAMP_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {BLUEPRINT_STAMP_LABELS[kind]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="cad-map-btn"
            disabled={disabled}
            onClick={onRotateStamp}
          >
            旋转 {stampRotation}°
          </button>
        </div>
      )}

      {isGmEditor && (
        <div className="cad-map-tool-group">
          <button
            type="button"
            className={`cad-map-btn ${symX ? "active" : ""}`}
            aria-pressed={symX}
            disabled={disabled}
            title="X 轴左右镜像 (X)"
            onClick={onToggleSymX}
          >
            <span>X对称</span>
            <kbd>X</kbd>
          </button>
          <button
            type="button"
            className={`cad-map-btn ${symY ? "active" : ""}`}
            aria-pressed={symY}
            disabled={disabled}
            title="Y 轴上下镜像 (Y)"
            onClick={onToggleSymY}
          >
            <span>Y对称</span>
            <kbd>Y</kbd>
          </button>
          <button
            type="button"
            className="cad-map-btn"
            disabled={disabled || !canUndo}
            title="撤销结构修改 (Ctrl/⌘+Z)"
            onClick={onUndo}
          >
            撤销
          </button>
          <button
            type="button"
            className="cad-map-btn"
            disabled={disabled || !canRedo}
            title="重做结构修改 (Ctrl/⌘+Shift+Z)"
            onClick={onRedo}
          >
            重做
          </button>
        </div>
      )}

      <div className="cad-map-tool-group cad-map-zoom-group">
        <button type="button" className="cad-map-btn" onClick={onZoomOut} title="缩小">
          -
        </button>
        <button type="button" className="cad-map-btn" onClick={onFit} title="居中适配">
          适配
        </button>
        <button type="button" className="cad-map-btn" onClick={onZoomIn} title="放大">
          +
        </button>
      </div>
    </div>
  );
}
