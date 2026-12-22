import type { ResolvedNotePin } from "./notePinUtils.ts";

export interface CadMapNotePinTooltipProps {
  pin: ResolvedNotePin;
  anchorX: number;
  anchorY: number;
  stageWidth: number;
  stageHeight: number;
  isGmEditor: boolean;
}

const STATUS_BADGE: Record<
  ResolvedNotePin["status"],
  { label: string; tone: "normal" | "alert" | "muted" }
> = {
  public: { label: "CLUE", tone: "normal" },
  secret: { label: "SECRET · GM", tone: "alert" },
  archived: { label: "ARCHIVED", tone: "muted" },
  missing: { label: "LINK LOST", tone: "alert" },
};

export function CadMapNotePinTooltip({
  pin,
  anchorX,
  anchorY,
  stageWidth,
  stageHeight,
  isGmEditor,
}: CadMapNotePinTooltipProps) {
  const cardW = 300;
  const cardH = pin.imageUrl ? 236 : 162;
  const margin = 12;
  const offset = 16;

  let left = anchorX + offset;
  if (left + cardW > stageWidth - margin) {
    left = Math.max(margin, anchorX - cardW - offset);
  }
  let top = anchorY - 22;
  if (top + cardH > stageHeight - margin) {
    top = Math.max(margin, stageHeight - cardH - margin);
  }
  if (top < margin) {
    top = margin;
  }

  const badge = STATUS_BADGE[pin.status];
  const gx = Math.floor(pin.label.x);
  const gy = Math.floor(pin.label.y);

  return (
    <div
      className={`cad-map-pin-tooltip tone-${badge.tone}`}
      role="tooltip"
      style={{ left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }}
    >
      <div className="cad-map-pin-tooltip-head">
        <span className="cad-map-pin-tooltip-title" title={pin.title}>
          ◈ {pin.title}
        </span>
        <span className={`cad-map-pin-badge tone-${badge.tone}`}>
          {badge.label}
        </span>
      </div>
      <div className="cad-map-pin-tooltip-coord">
        GRID ({gx}, {gy})
        {pin.note?.authorName ? ` · ${pin.note.authorName}` : ""}
      </div>
      {pin.imageUrl && (
        <div className="cad-map-pin-tooltip-media">
          <img src={pin.imageUrl} alt={pin.title} />
        </div>
      )}
      <div className="cad-map-pin-tooltip-body">
        {pin.snippet || "（该线索便签暂无文字正文）"}
      </div>
      <div className="cad-map-pin-tooltip-foot">
        {pin.status === "missing"
          ? "点击选中后可在右侧面板重绑或移除"
          : isGmEditor
            ? "单击选中 · 双击/再点打开档案 · 拖拽移位(2D)"
            : "左键单击打开完整线索档案"}
      </div>
    </div>
  );
}
