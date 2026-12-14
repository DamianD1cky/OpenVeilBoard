import { useState } from "react";
import {
  BLUEPRINT_GRID_PRESETS,
  type BlueprintFloorHeader,
  type BlueprintMap,
} from "./types.ts";

export interface CadMapFloorBarProps {
  isGm: boolean;
  disabled: boolean;
  maps: BlueprintMap[];
  floorHeaders: BlueprintFloorHeader[];
  activeMapId: string | null;
  activeFloorId: string | null;
  onSelectMap: (mapId: string) => void;
  onSelectFloor: (floorId: string) => void;
  onCreateMap: (title: string) => Promise<void>;
  onToggleMapUnlock: (map: BlueprintMap) => Promise<void>;
  onDeleteMap: (map: BlueprintMap) => Promise<void>;
  onCreateFloor: (input: {
    mapId: string;
    code: string;
    title: string;
    gridW: number;
    gridH: number;
  }) => Promise<void>;
  onToggleFloorUnlock: (floor: BlueprintFloorHeader) => Promise<void>;
  onDeleteFloor: (floor: BlueprintFloorHeader) => Promise<void>;
}

export function CadMapFloorBar({
  isGm,
  disabled,
  maps,
  floorHeaders,
  activeMapId,
  activeFloorId,
  onSelectMap,
  onSelectFloor,
  onCreateMap,
  onToggleMapUnlock,
  onDeleteMap,
  onCreateFloor,
  onToggleFloorUnlock,
  onDeleteFloor,
}: CadMapFloorBarProps) {
  const [creatingMap, setCreatingMap] = useState(false);
  const [newMapTitle, setNewMapTitle] = useState("");
  const [creatingFloor, setCreatingFloor] = useState(false);
  const [newFloorCode, setNewFloorCode] = useState("B1");
  const [newFloorTitle, setNewFloorTitle] = useState("地下一层");
  const [presetIdx, setPresetIdx] = useState(1);
  const [busy, setBusy] = useState(false);

  const activeMap = maps.find((m) => m.id === activeMapId) ?? null;
  const mapFloors = floorHeaders.filter((f) => f.mapId === activeMapId);
  const activeFloor = mapFloors.find((f) => f.id === activeFloorId) ?? null;

  return (
    <footer className="cad-map-floorbar" aria-label="蓝图与楼层切换栏">
      <div className="cad-map-floorbar-section">
        <span className="cad-map-bar-label">蓝图</span>
        <select
          className="cad-map-select"
          aria-label="切换蓝图"
          value={activeMapId ?? ""}
          disabled={maps.length === 0}
          onChange={(e) => onSelectMap(e.target.value)}
        >
          {maps.length === 0 ? (
            <option value="">暂无蓝图</option>
          ) : (
            maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.isUnlocked ? "[公开] " : "[锁定] "}
                {m.title}
              </option>
            ))
          )}
        </select>
        {isGm && (
          <>
            <button
              type="button"
              className="cad-map-btn"
              disabled={disabled || busy}
              onClick={() => {
                setCreatingFloor(false);
                setCreatingMap((v) => !v);
              }}
            >
              + 蓝图
            </button>
            {activeMap && (
              <button
                type="button"
                className={`cad-map-btn ${activeMap.isUnlocked ? "active" : ""}`}
                disabled={disabled || busy}
                onClick={() => void onToggleMapUnlock(activeMap)}
              >
                {activeMap.isUnlocked ? "蓝图已公开" : "蓝图已锁定"}
              </button>
            )}
            {activeMap && (
              <button
                type="button"
                className="cad-map-btn danger"
                disabled={disabled || busy}
                onClick={() => {
                  if (
                    typeof window === "undefined" ||
                    window.confirm(`确定永久删除蓝图「${activeMap.title}」及其全部楼层吗？`)
                  ) {
                    void onDeleteMap(activeMap);
                  }
                }}
              >
                删图
              </button>
            )}
          </>
        )}
      </div>

      <div className="cad-map-floorbar-section cad-map-floor-tabs">
        <span className="cad-map-bar-label">楼层</span>
        {mapFloors.map((floor) => (
          <button
            key={floor.id}
            type="button"
            className={`cad-map-btn cad-map-floor-tab ${floor.id === activeFloorId ? "active" : ""}`}
            aria-pressed={floor.id === activeFloorId}
            onClick={() => onSelectFloor(floor.id)}
          >
            <strong>{floor.code}</strong>
            <small>{floor.title}</small>
            {isGm && (
              <em className={floor.isUnlocked ? "unlocked" : "locked"}>
                {floor.isUnlocked ? "开" : "锁"}
              </em>
            )}
          </button>
        ))}
        {isGm && activeMap && (
          <>
            <button
              type="button"
              className="cad-map-btn"
              disabled={disabled || busy}
              onClick={() => {
                setCreatingMap(false);
                setNewFloorCode(`B${mapFloors.length + 1}`);
                setNewFloorTitle(`地下 ${mapFloors.length + 1} 层`);
                setCreatingFloor((v) => !v);
              }}
            >
              + 楼层
            </button>
            {activeFloor && (
              <>
                <button
                  type="button"
                  className={`cad-map-btn ${activeFloor.isUnlocked ? "active" : ""}`}
                  disabled={disabled || busy}
                  onClick={() => void onToggleFloorUnlock(activeFloor)}
                >
                  {activeFloor.isUnlocked ? "本层已解锁" : "本层已锁定"}
                </button>
                <button
                  type="button"
                  className="cad-map-btn danger"
                  disabled={disabled || busy}
                  onClick={() => {
                    if (
                      typeof window === "undefined" ||
                      window.confirm(`确定删除楼层 [${activeFloor.code}] ${activeFloor.title} 吗？`)
                    ) {
                      void onDeleteFloor(activeFloor);
                    }
                  }}
                >
                  删层
                </button>
              </>
            )}
          </>
        )}
      </div>

      {creatingMap && isGm && (
        <form
          className="cad-map-inline-popover"
          onSubmit={async (e) => {
            e.preventDefault();
            const title = newMapTitle.trim();
            if (!title) return;
            setBusy(true);
            try {
              await onCreateMap(title);
              setNewMapTitle("");
              setCreatingMap(false);
            } finally {
              setBusy(false);
            }
          }}
        >
          <input
            className="cad-map-input"
            placeholder="新蓝图名称（如 3 号地铁站）"
            maxLength={60}
            value={newMapTitle}
            onChange={(e) => setNewMapTitle(e.target.value)}
            autoFocus
          />
          <button type="submit" className="cad-map-btn active" disabled={busy}>
            创建
          </button>
          <button
            type="button"
            className="cad-map-btn"
            onClick={() => setCreatingMap(false)}
          >
            取消
          </button>
        </form>
      )}

      {creatingFloor && isGm && activeMap && (
        <form
          className="cad-map-inline-popover"
          onSubmit={async (e) => {
            e.preventDefault();
            const code = newFloorCode.trim().toUpperCase();
            const title = newFloorTitle.trim();
            if (!code || !title) return;
            const preset = BLUEPRINT_GRID_PRESETS[presetIdx] ?? BLUEPRINT_GRID_PRESETS[1];
            setBusy(true);
            try {
              await onCreateFloor({
                mapId: activeMap.id,
                code,
                title,
                gridW: preset.gridW,
                gridH: preset.gridH,
              });
              setCreatingFloor(false);
            } finally {
              setBusy(false);
            }
          }}
        >
          <input
            className="cad-map-input cad-map-input-sm"
            placeholder="编号 B1"
            maxLength={12}
            value={newFloorCode}
            onChange={(e) => setNewFloorCode(e.target.value)}
            autoFocus
          />
          <input
            className="cad-map-input"
            placeholder="楼层名称"
            maxLength={60}
            value={newFloorTitle}
            onChange={(e) => setNewFloorTitle(e.target.value)}
          />
          <select
            className="cad-map-select"
            aria-label="选择网格尺寸预设"
            value={presetIdx}
            onChange={(e) => setPresetIdx(Number(e.target.value))}
          >
            {BLUEPRINT_GRID_PRESETS.map((preset, idx) => (
              <option key={preset.id} value={idx}>
                {preset.label} ({preset.gridW}×{preset.gridH})
              </option>
            ))}
          </select>
          <button type="submit" className="cad-map-btn active" disabled={busy}>
            新建楼层
          </button>
          <button
            type="button"
            className="cad-map-btn"
            onClick={() => setCreatingFloor(false)}
          >
            取消
          </button>
        </form>
      )}
    </footer>
  );
}
