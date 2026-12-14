import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
} from "react";
import type { Member } from "../../domain/types";
import {
  BLUEPRINT_PALETTES,
  deriveBlueprintPalette,
} from "./blueprintPalette.ts";
import {
  exportBlueprintToPngDataUrl,
  type BlueprintViewport,
} from "./blueprintRenderer.ts";
import type { BlueprintStore } from "./blueprintStore.ts";
import { CadMapCanvas } from "./CadMapCanvas.tsx";
import { CadMapFloorBar } from "./CadMapFloorBar.tsx";
import { CadMapInspector } from "./CadMapInspector.tsx";
import { CadMapToolbar } from "./CadMapToolbar.tsx";
import type {
  BlueprintRotation,
  BlueprintSelection,
  BlueprintStampKind,
  BlueprintTool,
} from "./types.ts";

export interface CadMapWindowProps {
  store: BlueprintStore;
  role: Member["role"];
  userId: string;
  members: Member[];
  terminalMode: "green" | "amber" | "ice";
  viewportRef: MutableRefObject<BlueprintViewport | null>;
  onCollapse: () => void;
}

function isTextInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function CadMapWindow({
  store,
  role,
  userId,
  members,
  terminalMode,
  viewportRef,
  onCollapse,
}: CadMapWindowProps) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [tool, setTool] = useState<BlueprintTool>("select");
  const [stampKind, setStampKind] = useState<BlueprintStampKind>("elevator");
  const [stampRotation, setStampRotation] = useState<BlueprintRotation>(0);
  const [symX, setSymX] = useState(false);
  const [symY, setSymY] = useState(false);
  const [selection, setSelection] = useState<BlueprintSelection>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [localToast, setLocalToast] = useState("");
  const [zoomSignal, setZoomSignal] = useState(0);
  const [fitSignal, setFitSignal] = useState(0);
  const toastTimerRef = useRef<number | null>(null);

  const isGm = role === "gm";
  const isGmEditor = isGm && !state.previewAsPlayer && !state.migrationMissing;
  const palette = useMemo(
    () => deriveBlueprintPalette(terminalMode),
    [terminalMode],
  );
  const activeMap = useMemo(
    () => state.maps.find((m) => m.id === state.activeMapId) ?? null,
    [state.maps, state.activeMapId],
  );

  const showToast = (msg: string) => {
    setLocalToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setLocalToast("");
    }, 3200);
  };

  useEffect(() => {
    void store.open();
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [store]);

  // Reset GM-only tool when switching to PL/observer or enabling PL preview
  useEffect(() => {
    if (!isGmEditor && tool !== "select" && tool !== "ping") {
      setTool("select");
    }
    if (role === "observer" && tool !== "select") {
      setTool("select");
    }
  }, [isGmEditor, role, tool]);

  // Clear selection when floor changes
  useEffect(() => {
    setSelection(null);
  }, [state.activeFloorId]);

  // CAD single-key hotkeys (suppressed when typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInputFocused(e.target)) return;
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === "z") {
        if (!isGmEditor) return;
        e.preventDefault();
        if (e.shiftKey) void store.redo();
        else void store.undo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "Escape") {
        e.preventDefault();
        if (exportMenuOpen) {
          setExportMenuOpen(false);
        } else if (selection) {
          setSelection(null);
        } else if (tool !== "select") {
          setTool("select");
        } else {
          onCollapse();
        }
        return;
      }

      if (key === "v") {
        e.preventDefault();
        setTool("select");
        return;
      }
      if (key === "p" && role !== "observer") {
        e.preventDefault();
        setTool("ping");
        return;
      }
      if (!isGmEditor) return;

      const gmKeyMap: Record<string, BlueprintTool> = {
        b: "brush",
        r: "rect",
        c: "corridor",
        e: "erase",
        d: "door",
        s: "stamp",
        t: "label",
        f: "fog_reveal",
      };
      if (key in gmKeyMap) {
        e.preventDefault();
        setTool(gmKeyMap[key]);
        return;
      }
      if (key === "x") {
        e.preventDefault();
        setSymX((v) => !v);
        return;
      }
      if (key === "y") {
        e.preventDefault();
        setSymY((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isGmEditor, role, selection, tool, exportMenuOpen, onCollapse, store]);

  const handleExportPng = (mode: "phosphor" | "print", scale: 2 | 3) => {
    if (!isGm || !state.floor) return;
    try {
      const pal = mode === "print" ? BLUEPRINT_PALETTES.print : palette;
      const url = exportBlueprintToPngDataUrl(state.floor, pal, {
        scale,
        mapTitle: activeMap?.title ?? "CAD-MAP",
        includeHidden: false,
      });
      const link = document.createElement("a");
      const safeMap = (activeMap?.title || "blueprint").replace(
        /[^\w\u4e00-\u9fa5-]+/g,
        "_",
      );
      link.download = `${safeMap}_${state.floor.header.code}_${mode}_${scale}x.png`;
      link.href = url;
      link.click();
      setExportMenuOpen(false);
      showToast(`已导出 ${mode === "print" ? "白底墨线" : "磷光黑底"} ${scale}× PNG`);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const syncBadge =
    state.channelStatus === "ERROR" || state.migrationMissing
      ? "SYNC: ERROR"
      : state.channelStatus === "RECONNECTING" ||
          state.channelStatus === "CONNECTING"
        ? "SYNC: RECONNECTING"
        : `SYNC: OK · REV ${state.floor?.header.revision ?? 0}`;

  return (
    <section
      className="cad-map-window"
      aria-label="CAD-MAP 终端工程蓝图工作区"
    >
      <header className="cad-map-header">
        <div className="cad-map-header-left">
          <strong className="cad-map-title">
            CAD-MAP // {activeMap?.title ?? "未选择蓝图"}
            {state.floor ? ` [${state.floor.header.code}]` : ""}
          </strong>
          <span
            className={`cad-map-sync-badge status-${state.channelStatus.toLowerCase()}`}
          >
            {syncBadge}
            {state.saving ? " · SAVING" : ""}
          </span>
        </div>

        <div className="cad-map-header-actions">
          {isGm && (
            <button
              type="button"
              className={`cad-map-btn ${state.previewAsPlayer ? "active" : ""}`}
              aria-pressed={state.previewAsPlayer}
              disabled={state.migrationMissing || !state.floor}
              onClick={() => void store.setPreviewAsPlayer(!state.previewAsPlayer)}
            >
              {state.previewAsPlayer ? "退出 PL 视角预览" : "PL 视角预览"}
            </button>
          )}
          {isGm && (
            <div className="cad-map-export-wrap">
              <button
                type="button"
                className="cad-map-btn"
                disabled={!state.floor}
                onClick={() => setExportMenuOpen((v) => !v)}
              >
                导出 PNG ▾
              </button>
              {exportMenuOpen && (
                <div className="cad-map-export-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExportPng("phosphor", 2)}
                  >
                    当前磷光黑底 (2×)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExportPng("print", 2)}
                  >
                    打印白底墨线 (2×)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => handleExportPng("print", 3)}
                  >
                    高清白底墨线 (3×)
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            className="cad-map-btn"
            onClick={onCollapse}
            title="收起蓝图返回线索板 (ESC)"
          >
            收起 [ESC]
          </button>
        </div>
      </header>

      <CadMapToolbar
        role={role}
        previewAsPlayer={state.previewAsPlayer}
        disabled={state.migrationMissing || !state.floor}
        tool={tool}
        onSelectTool={setTool}
        stampKind={stampKind}
        onSelectStampKind={setStampKind}
        stampRotation={stampRotation}
        onRotateStamp={() =>
          setStampRotation(((stampRotation + 90) % 360) as BlueprintRotation)
        }
        symX={symX}
        symY={symY}
        onToggleSymX={() => setSymX((v) => !v)}
        onToggleSymY={() => setSymY((v) => !v)}
        canUndo={state.canUndo}
        canRedo={state.canRedo}
        onUndo={() => void store.undo()}
        onRedo={() => void store.redo()}
        onZoomIn={() => setZoomSignal((n) => (n >= 0 ? n + 1 : 1))}
        onZoomOut={() => setZoomSignal((n) => (n <= 0 ? n - 1 : -1))}
        onFit={() => setFitSignal((n) => n + 1)}
      />

      {(state.migrationMissing || state.error || state.notice || localToast) && (
        <div
          className={`cad-map-banner ${state.migrationMissing || state.error ? "error" : "info"}`}
          role="status"
        >
          <span>
            {state.migrationMissing
              ? "远端数据库尚未部署工程蓝图迁移（20261214020000_terminal_blueprint_maps.sql），已禁用写入以防数据不同步。"
              : state.error || state.notice || localToast}
          </span>
          {!state.migrationMissing && (
            <button
              type="button"
              className="cad-map-btn"
              onClick={() => {
                store.clearMessages();
                setLocalToast("");
              }}
            >
              ×
            </button>
          )}
        </div>
      )}

      <div className="cad-map-stage">
        {state.floor ? (
          <>
            <CadMapCanvas
              store={store}
              floor={state.floor}
              palette={palette}
              role={role}
              userId={userId}
              previewAsPlayer={state.previewAsPlayer}
              disabled={state.migrationMissing}
              tool={tool}
              stampKind={stampKind}
              stampRotation={stampRotation}
              symX={symX}
              symY={symY}
              selection={selection}
              onSelect={setSelection}
              dragPreviews={state.dragPreviews}
              pings={state.pings}
              viewportRef={viewportRef}
              zoomSignal={zoomSignal}
              fitSignal={fitSignal}
              onStatusMessage={showToast}
            />
            <CadMapInspector
              floor={state.floor}
              selection={selection}
              isGmEditor={isGmEditor}
              members={members}
              onClose={() => setSelection(null)}
              onUpdateDoorState={(doorId, nextState) => {
                void store.commitFloorBodyEdit((body) => ({
                  ...body,
                  doors: body.doors.map((d) =>
                    d.id === doorId ? { ...d, state: nextState } : d,
                  ),
                }));
              }}
              onDeleteDoor={(doorId) => {
                setSelection(null);
                void store.commitFloorBodyEdit((body) => ({
                  ...body,
                  doors: body.doors.filter((d) => d.id !== doorId),
                }));
              }}
              onUpdateStamp={(stampId, patch) => {
                void store.commitFloorBodyEdit((body) => ({
                  ...body,
                  stamps: body.stamps.map((s) =>
                    s.id === stampId ? { ...s, ...patch } : s,
                  ),
                }));
              }}
              onDeleteStamp={(stampId) => {
                setSelection(null);
                void store.commitFloorBodyEdit((body) => ({
                  ...body,
                  stamps: body.stamps.filter((s) => s.id !== stampId),
                }));
              }}
              onUpdateLabel={(labelId, patch) => {
                void store.commitFloorBodyEdit((body) => ({
                  ...body,
                  labels: body.labels.map((l) =>
                    l.id === labelId ? { ...l, ...patch } : l,
                  ),
                }));
              }}
              onDeleteLabel={(labelId) => {
                setSelection(null);
                void store.commitFloorBodyEdit((body) => ({
                  ...body,
                  labels: body.labels.filter((l) => l.id !== labelId),
                }));
              }}
              onUpdateToken={(tokenId, patch) => {
                const tok = state.floor?.tokens.find((t) => t.id === tokenId);
                if (!tok) return;
                void store.saveToken({
                  floorId: tok.floorId,
                  tokenId: tok.id,
                  ownerUserId:
                    "ownerUserId" in patch
                      ? (patch.ownerUserId ?? null)
                      : tok.ownerUserId,
                  kind: patch.kind ?? tok.kind,
                  label: patch.label ?? tok.label,
                  glyph: patch.glyph ?? tok.glyph,
                  isHidden: patch.isHidden ?? tok.isHidden,
                  x: tok.x,
                  y: tok.y,
                });
              }}
              onDeleteToken={(tokenId) => {
                setSelection(null);
                void store.deleteToken(tokenId);
              }}
            />
          </>
        ) : (
          <div className="cad-map-empty">
            {state.loadingCatalog || state.loadingFloor ? (
              <p>MOUNTING CAD-MAP BLUEPRINT SECTOR…</p>
            ) : isGm ? (
              <>
                <p>当前房间尚无工程蓝图楼层。</p>
                <p>请点击底部栏「+ 蓝图」与「+ 楼层」新建地下工程图。</p>
              </>
            ) : (
              <p>当前暂无已向调查员解锁的工程蓝图楼层，请等待 GM 解锁。</p>
            )}
          </div>
        )}
      </div>

      <CadMapFloorBar
        isGm={isGm}
        disabled={state.migrationMissing}
        maps={state.maps}
        floorHeaders={state.floorHeaders}
        activeMapId={state.activeMapId}
        activeFloorId={state.activeFloorId}
        onSelectMap={(id) => void store.selectMap(id)}
        onSelectFloor={(id) => void store.selectFloor(id)}
        onCreateMap={async (title) => {
          const created = await store.saveMap({ title, isUnlocked: false });
          await store.saveFloorMeta({
            mapId: created.id,
            code: "B1",
            title: "地下一层",
            gridW: 64,
            gridH: 48,
            isUnlocked: false,
          });
        }}
        onToggleMapUnlock={async (map) => {
          await store.saveMap({
            mapId: map.id,
            title: map.title,
            sortOrder: map.sortOrder,
            isUnlocked: !map.isUnlocked,
          });
        }}
        onDeleteMap={async (map) => {
          await store.deleteMap(map.id);
        }}
        onCreateFloor={async (input) => {
          await store.saveFloorMeta({ ...input, isUnlocked: false });
        }}
        onToggleFloorUnlock={async (floor) => {
          await store.saveFloorMeta({
            mapId: floor.mapId,
            floorId: floor.id,
            code: floor.code,
            title: floor.title,
            sortOrder: floor.sortOrder,
            isUnlocked: !floor.isUnlocked,
          });
        }}
        onDeleteFloor={async (floor) => {
          await store.deleteFloor(floor.id);
        }}
      />
    </section>
  );
}
