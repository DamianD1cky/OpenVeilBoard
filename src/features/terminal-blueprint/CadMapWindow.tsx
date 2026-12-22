import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
} from "react";
import type { Member, Note } from "../../domain/types";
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
import { CadMapGeneratorPanel } from "./CadMapGeneratorPanel.tsx";
import { CadMapHolo3D } from "./CadMapHolo3D.tsx";
import type { Solid3DStackMode } from "./solid3dScene.js";
import { CadMapInspector } from "./CadMapInspector.tsx";
import { CadMapNotePinPicker } from "./CadMapNotePinPicker.tsx";
import { CadMapNotePinTooltip } from "./CadMapNotePinTooltip.tsx";
import { CadMapToolbar } from "./CadMapToolbar.tsx";
import {
  buildVisibleNotePinMap,
  isNotePinLabel,
  type HoveredNotePinState,
} from "./notePinUtils.ts";
import type {
  BlueprintFloorSnapshot,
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
  notes: Note[];
  activeModal?: boolean;
  terminalMode: "green" | "amber" | "ice";
  viewportRef: MutableRefObject<BlueprintViewport | null>;
  onOpenNote: (noteId: string) => void;
  onQuickCreateNote?: (title: string, body: string) => Promise<Note | null>;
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
  notes,
  activeModal = false,
  terminalMode,
  viewportRef,
  onOpenNote,
  onQuickCreateNote,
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
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const [stackMode, setStackMode] = useState<Solid3DStackMode>("below");
  const [stackFloors, setStackFloors] = useState<BlueprintFloorSnapshot[]>([]);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [localToast, setLocalToast] = useState("");
  const [zoomSignal, setZoomSignal] = useState(0);
  const [fitSignal, setFitSignal] = useState(0);
  const [hoveredPin, setHoveredPin] = useState<HoveredNotePinState | null>(null);
  const [pendingPinTarget, setPendingPinTarget] = useState<{
    x: number;
    y: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isGm = role === "gm";
  const isGmEditor = isGm && !state.previewAsPlayer && !state.migrationMissing;
  const palette = useMemo(
    () => deriveBlueprintPalette(terminalMode),
    [terminalMode],
  );
  const noteMap = useMemo(() => {
    const map = new Map<string, Note>();
    for (const item of notes) {
      map.set(item.id, item);
    }
    return map;
  }, [notes]);
  const visibleNotePins = useMemo(
    () =>
      state.floor
        ? buildVisibleNotePinMap(
            state.floor.labels,
            noteMap,
            userId,
            role,
            state.previewAsPlayer,
          )
        : new Map(),
    [state.floor, noteMap, userId, role, state.previewAsPlayer],
  );
  const pinnedNoteIds = useMemo(() => {
    const set = new Set<string>();
    if (!state.floor) return set;
    for (const item of state.floor.labels) {
      if (isNotePinLabel(item) && item.noteId) {
        set.add(item.noteId);
      }
    }
    return set;
  }, [state.floor]);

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
    setHoveredPin(null);
    setPendingPinTarget(null);
  }, [state.activeFloorId]);

  // Close generator panel if leaving GM editor mode
  useEffect(() => {
    if (!isGmEditor && generatorOpen) {
      setGeneratorOpen(false);
    }
    if (!isGmEditor && pendingPinTarget) {
      setPendingPinTarget(null);
    }
  }, [isGmEditor, generatorOpen, pendingPinTarget]);

  useEffect(() => {
    if (activeModal) {
      setHoveredPin(null);
    }
  }, [activeModal]);

  const commitNotePin = (note: Note, x: number, y: number) => {
    const id = crypto.randomUUID().slice(0, 12);
    const safeTitle = (note.title.trim() || "未命名便签").slice(0, 48);
    void store.commitFloorBodyEdit((body) => ({
      ...body,
      labels: [
        ...body.labels,
        {
          id,
          text: safeTitle,
          x: Math.round(x * 4) / 4,
          y: Math.round(y * 4) / 4,
          size: "sm",
          noteId: note.id,
        },
      ],
    }));
    setPendingPinTarget(null);
    setSelection({ kind: "label", id });
    setTool("select");
    showToast(`已将线索「${safeTitle}」钉在 (${Math.floor(x)}, ${Math.floor(y)})`);
  };

  // Load all accessible floors of active map for 3D multi-floor X-ray stacking
  const activeMapFloorCount = useMemo(
    () =>
      state.floorHeaders.filter((h) => h.mapId === state.activeMapId).length,
    [state.floorHeaders, state.activeMapId],
  );

  useEffect(() => {
    if (viewMode !== "3d" || !state.activeMapId) return;
    let cancelled = false;
    void store.loadMapFloorSnapshots(state.activeMapId).then((snaps) => {
      if (!cancelled) setStackFloors(snaps);
    });
    return () => {
      cancelled = true;
    };
  }, [
    viewMode,
    state.activeMapId,
    state.catalogRev,
    state.previewAsPlayer,
    activeMapFloorCount,
    store,
  ]);

  const mergedStackFloors = useMemo(() => {
    if (!state.floor) return stackFloors;
    if (stackFloors.length === 0) return [state.floor];
    const exists = stackFloors.some(
      (f) => f.header.id === state.floor!.header.id,
    );
    if (!exists) return [...stackFloors, state.floor];
    return stackFloors.map((f) =>
      f.header.id === state.floor!.header.id ? state.floor! : f,
    );
  }, [stackFloors, state.floor]);

  // CAD single-key hotkeys (suppressed when typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeModal) return;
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
        if (pendingPinTarget) {
          setPendingPinTarget(null);
        } else if (exportMenuOpen) {
          setExportMenuOpen(false);
        } else if (generatorOpen) {
          setGeneratorOpen(false);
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
      if (key === "3" && state.floor) {
        e.preventDefault();
        setViewMode((m) => (m === "2d" ? "3d" : "2d"));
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
        n: "note_pin",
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
  }, [
    isGmEditor,
    role,
    selection,
    tool,
    exportMenuOpen,
    generatorOpen,
    pendingPinTarget,
    activeModal,
    state.floor,
    onCollapse,
    store,
  ]);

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
          <button
            type="button"
            className={`cad-map-btn ${viewMode === "3d" ? "active" : ""}`}
            aria-pressed={viewMode === "3d"}
            disabled={!state.floor}
            title="切换 2D CAD 平面编辑与 3D 实体模型视图 (快捷键 3)"
            onClick={() => setViewMode((m) => (m === "2d" ? "3d" : "2d"))}
          >
            {viewMode === "3d" ? "3D 实体 · 开" : "3D 实体"}
          </button>
          {isGmEditor && (
            <button
              type="button"
              className={`cad-map-btn ${generatorOpen ? "active" : ""}`}
              aria-pressed={generatorOpen}
              disabled={!state.floor}
              title="按冷战/科幻模板随机生成工程蓝图"
              onClick={() => setGeneratorOpen((v) => !v)}
            >
              随机生成
            </button>
          )}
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

      <div className="cad-map-stage" ref={stageRef}>
        {state.floor ? (
          <>
            {viewMode === "3d" ? (
              <CadMapHolo3D
                store={store}
                floor={state.floor}
                stackFloors={mergedStackFloors}
                stackMode={stackMode}
                onCycleStackMode={() =>
                  setStackMode((m) =>
                    m === "below" ? "all" : m === "all" ? "off" : "below",
                  )
                }
                palette={palette}
                role={role}
                userId={userId}
                previewAsPlayer={state.previewAsPlayer}
                disabled={state.migrationMissing}
                canAuthorMap={isGmEditor}
                canMoveOwnToken={role !== "observer"}
                canMoveAnyToken={role === "gm"}
                tool={tool}
                selection={selection}
                onSelect={setSelection}
                dragPreviews={state.dragPreviews}
                pings={state.pings}
                zoomSignal={zoomSignal}
                fitSignal={fitSignal}
                onStatusMessage={showToast}
                visibleNotePins={visibleNotePins}
                hoveredNotePinId={hoveredPin?.labelId ?? null}
                onHoverNotePin={setHoveredPin}
                onRequestPinNote={(pos) => setPendingPinTarget(pos)}
                onOpenNote={(noteId) => {
                  setHoveredPin(null);
                  onOpenNote(noteId);
                }}
              />
            ) : (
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
                visibleNotePins={visibleNotePins}
                hoveredNotePinId={hoveredPin?.labelId ?? null}
                onHoverNotePin={setHoveredPin}
                onRequestPinNote={(pos) => setPendingPinTarget(pos)}
                onOpenNote={(noteId) => {
                  setHoveredPin(null);
                  onOpenNote(noteId);
                }}
              />
            )}
            {hoveredPin && !pendingPinTarget && !activeModal && (() => {
              const resolved = visibleNotePins.get(hoveredPin.labelId);
              const stageRect = stageRef.current?.getBoundingClientRect();
              if (!resolved || !stageRect) return null;
              return (
                <CadMapNotePinTooltip
                  pin={resolved}
                  anchorX={hoveredPin.clientX - stageRect.left}
                  anchorY={hoveredPin.clientY - stageRect.top}
                  stageWidth={stageRect.width}
                  stageHeight={stageRect.height}
                  isGmEditor={isGmEditor}
                />
              );
            })()}
            {pendingPinTarget && isGmEditor && (() => {
              const stageRect = stageRef.current?.getBoundingClientRect();
              if (!stageRect) return null;
              return (
                <CadMapNotePinPicker
                  x={pendingPinTarget.x}
                  y={pendingPinTarget.y}
                  anchorX={pendingPinTarget.clientX - stageRect.left}
                  anchorY={pendingPinTarget.clientY - stageRect.top}
                  stageWidth={stageRect.width}
                  stageHeight={stageRect.height}
                  notes={notes}
                  pinnedNoteIds={pinnedNoteIds}
                  onPinNote={(note) =>
                    commitNotePin(note, pendingPinTarget.x, pendingPinTarget.y)
                  }
                  onCreateAndPin={
                    onQuickCreateNote
                      ? async (title, body) => {
                          const created = await onQuickCreateNote(title, body);
                          if (created) {
                            commitNotePin(
                              created,
                              pendingPinTarget.x,
                              pendingPinTarget.y,
                            );
                          }
                        }
                      : undefined
                  }
                  onClose={() => setPendingPinTarget(null)}
                />
              );
            })()}
            {generatorOpen && isGmEditor && (
              <CadMapGeneratorPanel
                gridW={state.floor.header.gridW}
                gridH={state.floor.header.gridH}
                busy={generating || state.saving}
                onClose={() => setGeneratorOpen(false)}
                onApplySingleFloor={async (res) => {
                  setGenerating(true);
                  try {
                    await store.commitFloorBodyEdit(() => res.body);
                    showToast(
                      `已生成「${res.title}」（${res.body.doors.length} 扇门 · ${res.body.stamps.length} 设施，可 Ctrl+Z 撤销）`,
                    );
                  } finally {
                    setGenerating(false);
                  }
                }}
                onApplyMultiFloor={async (results) => {
                  setGenerating(true);
                  try {
                    await store.applyMultiFloorBodies(
                      results.map((r) => ({
                        code: r.code,
                        title: r.title,
                        gridW: r.gridW,
                        gridH: r.gridH,
                        body: r.body,
                      })),
                    );
                    setStackMode("below");
                    showToast(
                      `已生成 ${results.length} 层联动设施（电梯/楼梯已垂直对齐），切至 3D 实体可查看多层透视`,
                    );
                  } finally {
                    setGenerating(false);
                  }
                }}
              />
            )}
            <CadMapInspector
              floor={state.floor}
              selection={selection}
              isGmEditor={isGmEditor}
              members={members}
              notes={notes}
              visibleNotePins={visibleNotePins}
              onOpenNote={(noteId) => {
                setHoveredPin(null);
                onOpenNote(noteId);
              }}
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
                  labels: body.labels.map((l) => {
                    if (l.id !== labelId) return l;
                    const { noteId, ...restPatch } = patch;
                    const next = { ...l, ...restPatch };
                    if (noteId === null) {
                      delete next.noteId;
                    } else if (typeof noteId === "string") {
                      next.noteId = noteId;
                    }
                    return next;
                  }),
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
