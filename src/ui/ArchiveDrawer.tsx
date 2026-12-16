import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { SheetStore } from "../features/sheets/domain/sheetStore";
import type { SheetRole } from "../features/sheets/domain/types";
import type { SheetRollPayload } from "../features/sheets/domain/pluginRegistry";
import { visibleIdCards } from "../features/sheets/domain/idCard";
import { ArchiveIdCards } from "../features/sheets/ui/ArchiveIdCards";
import { PvcIdCard } from "../features/sheets/ui/PvcIdCard";
import {
  SHEET_ROLE_BADGE,
  SheetCreatePopover,
  SheetDetailPanel,
  SheetSettingsPopover,
  type SheetMemberOption,
} from "../features/sheets/ui/SheetDetailPanel";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "./dismissStack";
import type { IndentRect } from "./PaperDialog";
import type { Note } from "../domain/types";
import { errorText, type BoardStore } from "../domain/boardStore";
import { canReadNote, capabilityRegistry } from "../domain/capabilityRegistry";
import { darkPaper } from "../domain/paperColors.js";
import { renderNotePreviewDataUrl } from "../features/polaroids/noteTexture.js";
import {
  noteStyleExt,
  renderAsciiBar,
  sortArchivedNotes,
} from "../features/terminal-os/dosCommands";

const PAGE_SIZE = 8;
const TERMINAL_PAGE_SIZE = 12;

type ArchiveView = "piles" | "notes" | "ids";

interface PilePose {
  x: number;
  y: number;
  rot: number;
  hoverX: number;
  hoverY: number;
  hoverRot: number;
}

const NOTE_PILE_POSES: readonly PilePose[] = [
  { x: -44, y: 22, rot: -14.2, hoverX: -56, hoverY: 29, hoverRot: -17.0 },
  { x: 42, y: -18, rot: 11.6, hoverX: 54, hoverY: -25, hoverRot: 14.2 },
  { x: -24, y: -25, rot: 5.3, hoverX: -33, hoverY: -33, hoverRot: 7.4 },
  { x: 29, y: 19, rot: -8.1, hoverX: 39, hoverY: 27, hoverRot: -10.5 },
  { x: -6, y: -4, rot: 2.6, hoverX: -7, hoverY: -11, hoverRot: 1.0 },
];

const ID_PILE_POSES: readonly PilePose[] = [
  { x: 30, y: 23, rot: 11.2, hoverX: 42, hoverY: 31, hoverRot: 14.1 },
  { x: -32, y: -15, rot: -9.5, hoverX: -44, hoverY: -22, hoverRot: -12.1 },
  { x: 21, y: -22, rot: -4.6, hoverX: 30, hoverY: -31, hoverRot: -6.4 },
  { x: -19, y: 18, rot: 6.8, hoverX: -28, hoverY: 25, hoverRot: 8.9 },
  { x: 4, y: -4, rot: -2.4, hoverX: 5, hoverY: -11, hoverRot: -0.9 },
];

const BLANK_NOTE_SLIPS = [
  { id: "blank-slip-1", tone: "#eae3d0", pin: "brass", stamp: "A-04" },
  { id: "blank-slip-2", tone: "#f5ebd6", pin: "teal", stamp: "A-03" },
  { id: "blank-slip-3", tone: "#efe2c6", pin: "red", stamp: "A-02" },
  { id: "blank-slip-4", tone: "#f7f1e3", pin: "ivory", stamp: "A-01" },
] as const;

function pileStyleFromPose(pose: PilePose, depthIndex: number): CSSProperties {
  return {
    "--pile-x": `${pose.x}px`,
    "--pile-y": `${pose.y}px`,
    "--pile-rot": `${pose.rot}deg`,
    "--pile-hx": `${pose.hoverX}px`,
    "--pile-hy": `${pose.hoverY}px`,
    "--pile-hrot": `${pose.hoverRot}deg`,
    zIndex: depthIndex + 1,
  } as CSSProperties;
}

function stripArchivePreview(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>*\-\s]+/gm, "")
    .replace(/[*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function formatArchiveTime(iso: string | null | undefined): string {
  if (!iso) return "--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--";
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function ArchiveDrawer({
  store,
  sheetStore,
  notes,
  scene = null,
  shellKind = "counter3d",
  noteNoun = "便签",
  onClose,
  onInspect,
  userId,
  role,
  members = [],
  demo = false,
  readOnly = false,
  onRoll,
  indentRect = null,
  exiting = false,
}: {
  store: BoardStore;
  sheetStore: SheetStore;
  notes: Note[];
  scene?: any;
  shellKind?: "counter3d" | "terminal2d";
  noteNoun?: string;
  onClose: () => void;
  onInspect: (id: string) => void;
  userId: string;
  role: string;
  members?: readonly SheetMemberOption[];
  demo?: boolean;
  readOnly?: boolean;
  onRoll: (payload: SheetRollPayload) => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
}) {
  const isTerminalShell = shellKind === "terminal2d";
  const sheetSnapshot = useSyncExternalStore(
    sheetStore.subscribe,
    sheetStore.getSnapshot,
  );
  const effectiveSheetRole: SheetRole =
    demo && sheetSnapshot.previewRole
      ? sheetSnapshot.previewRole
      : (role as SheetRole);
  const idCards = useMemo(
    () => visibleIdCards(sheetSnapshot.sheets, effectiveSheetRole),
    [sheetSnapshot.sheets, effectiveSheetRole],
  );
  const [view, setView] = useState<ArchiveView>("piles");
  const [selectedSheetId, setSelectedSheetId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [hasFocusedInput, setHasFocusedInput] = useState(false);
  void noteNoun;
  const hasDismissStack = useHasDismissStackProvider();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [error, setError] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const activeSheet = useMemo(
    () =>
      selectedSheetId
        ? (idCards.find((sheet) => sheet.id === selectedSheetId) ?? null)
        : null,
    [idCards, selectedSheetId],
  );

  useEffect(() => {
    if (selectedSheetId && !activeSheet) {
      setSelectedSheetId(null);
    }
  }, [selectedSheetId, activeSheet]);

  useEffect(() => {
    sheetStore.setDrawerOpen(!exiting && view === "ids");
    return () => {
      sheetStore.setDrawerOpen(false);
    };
  }, [sheetStore, exiting, view]);

  const realtimeDegraded =
    !demo &&
    (sheetSnapshot.realtimeStatus === "reconnecting" ||
      sheetSnapshot.realtimeStatus === "offline" ||
      sheetSnapshot.realtimeStatus === "error");

  const allArchived = useMemo(() => sortArchivedNotes(notes), [notes]);
  const totalArchived = allArchived.length;
  const archiveIndexMap = useMemo(
    () => new Map(allArchived.map((note, idx) => [note.id, idx + 1])),
    [allArchived],
  );

  const archived = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allArchived.filter((n) => {
      const readable = canReadNote(n, userId, role);
      if (
        filter &&
        (!readable || !n.capabilities.some((c) => c.enabled && c.type === filter))
      )
        return false;
      if (!q) return true;
      if (!readable) return false;
      const code = `a${String(archiveIndexMap.get(n.id) ?? 0).padStart(2, "0")}`;
      const text = `${code} ${n.title} ${n.body}`.toLowerCase();
      return text.includes(q);
    });
  }, [allArchived, archiveIndexMap, query, filter, userId, role]);

  const pageSize = isTerminalShell ? TERMINAL_PAGE_SIZE : PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(archived.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = useMemo(
    () => archived.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [archived, safePage, pageSize],
  );
  const visibleIdsKey = pageItems.map((n) => n.id).join(",");

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  // Sync visible archived note IDs directly to the 3D WebGPU tabletop grid
  useEffect(() => {
    if (!scene?.setArchiveView) return;
    if (exiting) {
      scene.setArchiveView(false);
      return;
    }
    scene.setArchiveView(
      true,
      view === "notes" ? pageItems.map((note) => note.id) : [],
    );
  }, [scene, visibleIdsKey, exiting, view]);

  useEffect(() => {
    return () => {
      scene?.setArchiveView?.(false);
    };
  }, [scene]);

  useDismissStackEntry(
    "archive-sheet-popover-or-input",
    850,
    hasDismissStack &&
      !exiting &&
      view === "ids" &&
      (settingsOpen || createOpen || hasFocusedInput),
    () => {
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (createOpen) {
        setCreateOpen(false);
        return;
      }
      if (
        document.activeElement instanceof HTMLElement &&
        document.activeElement.closest(".archive-catalog-stage")
      ) {
        document.activeElement.blur();
      }
      setHasFocusedInput(false);
    },
  );

  useDismissStackEntry(
    "archive-sheet-detail",
    800,
    hasDismissStack && !exiting && view === "ids" && Boolean(activeSheet),
    () => {
      setSettingsOpen(false);
      setCreateOpen(false);
      setSelectedSheetId(null);
    },
  );

  useDismissStackEntry(
    "archive-subview",
    750,
    hasDismissStack && !exiting && view !== "piles",
    () => {
      setSettingsOpen(false);
      setCreateOpen(false);
      setSelectedSheetId(null);
      setView("piles");
    },
  );

  useDismissStackEntry(
    "archive-drawer",
    700,
    hasDismissStack && !exiting,
    onClose,
  );
  useEffect(() => {
    if (exiting || hasDismissStack) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (createOpen) {
        setCreateOpen(false);
        return;
      }
      if (view === "ids" && activeSheet) {
        setSelectedSheetId(null);
        return;
      }
      if (view !== "piles") {
        setView("piles");
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    onClose,
    exiting,
    hasDismissStack,
    settingsOpen,
    createOpen,
    view,
    activeSheet,
  ]);

  const restore = async (id: string) => {
    if (restoringId) return;
    setRestoringId(id);
    setError("");
    try {
      await store.patch(id, { archivedAt: null });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setRestoringId(null);
    }
  };

  const catalogStyle: CSSProperties | undefined = indentRect
    ? {
        left: indentRect.left + 20,
        top: indentRect.top + 20,
        width: Math.max(240, indentRect.width - 40),
        height: Math.max(240, indentRect.height - 40),
        right: "auto",
        bottom: "auto",
      }
    : undefined;

  const notePileItems = useMemo(() => {
    const realNotes = allArchived.slice(0, NOTE_PILE_POSES.length).reverse();
    const padCount = Math.max(0, 4 - realNotes.length);
    const pads = BLANK_NOTE_SLIPS.slice(0, padCount).map((slip) => ({
      kind: "blank" as const,
      ...slip,
    }));
    const cards = realNotes.map((note) => ({
      kind: "note" as const,
      note,
    }));
    return [...pads, ...cards];
  }, [allArchived]);

  const idPileItems = useMemo(() => {
    if (!idCards.length) return [];
    return idCards.slice(0, ID_PILE_POSES.length).reverse();
  }, [idCards]);

  if (view === "piles") {
    return (
      <div
        className={`archive-catalog-stage archive-piles-shell ${isTerminalShell ? "is-terminal" : ""} ${exiting ? "exiting" : ""}`}
        style={catalogStyle}
        role="region"
        aria-label="归档盒"
        onPointerDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
      >
        <header className="archive-catalog-head">
          <button type="button" onClick={onClose}>
            {isTerminalShell ? "[ ← DESKTOP ]" : "← 返回台面"}
          </button>
          <strong>
            {isTerminalShell ? "[::] ARCHIVE.DIR · 归档盒" : "归档盒"}
          </strong>
          <button type="button" aria-label="关闭归档盒" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="archive-piles-stage">
          <button
            type="button"
            className="archive-pile-zone archive-pile-zone--notes"
            aria-label={`查看归档便签（${totalArchived} 枚）`}
            onClick={() => setView("notes")}
          >
            <div className="archive-pile-stack archive-pile-stack--notes" aria-hidden="true">
              {notePileItems.map((item, idx) => {
                const poseIndex =
                  NOTE_PILE_POSES.length - notePileItems.length + idx;
                const pose =
                  NOTE_PILE_POSES[Math.max(0, poseIndex)] ?? NOTE_PILE_POSES[0];
                if (item.kind === "blank") {
                  return (
                    <div
                      key={item.id}
                      className="archive-pile-card archive-pile-note archive-pile-note--blank"
                      style={{
                        ...pileStyleFromPose(pose, idx),
                        backgroundColor: isTerminalShell ? undefined : item.tone,
                      }}
                    >
                      <span className={`archive-pile-pin pin-${item.pin}`} />
                      <span className="archive-pile-note-stamp">{item.stamp}</span>
                      <span className="archive-pile-note-lines" />
                    </div>
                  );
                }
                const readable = canReadNote(item.note, userId, role);
                const preview = readable
                  ? stripArchivePreview(item.note.body)
                  : "该档案已加封，需持有权限方可阅读";
                const customColor = /^#[\da-f]{6}$/i.test(item.note.color)
                  ? item.note.color
                  : undefined;
                const isDark =
                  !isTerminalShell &&
                  darkPaper(item.note.color) &&
                  item.note.cardStyle !== "polaroid";
                return (
                  <div
                    key={item.note.id}
                    className={`archive-pile-card archive-pile-note ${item.note.cardStyle} ${item.note.color} ${isDark ? "dark-paper" : ""}`}
                    style={{
                      ...pileStyleFromPose(pose, idx),
                      backgroundColor: isTerminalShell ? undefined : customColor,
                    }}
                  >
                    <span className={`archive-pile-pin pin-${item.note.pinColor}`} />
                    <h4>{readable ? item.note.title || "未命名便签" : "机密便签"}</h4>
                    <p>{preview || "已收纳的线索便签"}</p>
                  </div>
                );
              })}
            </div>
            <div className="archive-pile-meta">
              <strong>便签</strong>
              <span>{totalArchived} 枚</span>
            </div>
          </button>

          <button
            type="button"
            className="archive-pile-zone archive-pile-zone--ids"
            aria-label={`查看角色证件（${idCards.length} 张）`}
            onClick={() => setView("ids")}
          >
            <div className="archive-pile-stack archive-pile-stack--ids" aria-hidden="true">
              {idPileItems.length > 0
                ? idPileItems.map((sheet, idx) => {
                    const poseIndex =
                      ID_PILE_POSES.length - idPileItems.length + idx;
                    const pose =
                      ID_PILE_POSES[Math.max(0, poseIndex)] ?? ID_PILE_POSES[0];
                    return (
                      <div
                        key={sheet.id}
                        className="archive-pile-card archive-pile-id"
                        style={pileStyleFromPose(pose, idx)}
                      >
                        <PvcIdCard sheet={sheet} />
                      </div>
                    );
                  })
                : [0, 1, 2].map((blankIndex) => {
                    const pose =
                      ID_PILE_POSES[blankIndex + 2] ?? ID_PILE_POSES[0];
                    return (
                      <div
                        key={`blank-id-${blankIndex}`}
                        className="archive-pile-card archive-pile-id archive-pile-id--blank"
                        style={pileStyleFromPose(pose, blankIndex)}
                      >
                        <span>VEILBOARD / IDENTITY</span>
                      </div>
                    );
                  })}
            </div>
            <div className="archive-pile-meta">
              <strong>证件</strong>
              <span>{idCards.length} 张</span>
            </div>
          </button>
        </div>
      </div>
    );
  }

  if (view === "ids") {
    return (
      <div
        className={`archive-catalog-stage ${isTerminalShell ? "is-terminal" : ""} ${exiting ? "exiting" : ""}`}
        style={catalogStyle}
        role="region"
        aria-label={activeSheet ? "归档盒证件档案" : "归档盒证件"}
        onPointerDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
        onFocusCapture={(event) => {
          const target = event.target;
          if (
            target instanceof HTMLElement &&
            /INPUT|TEXTAREA|SELECT/.test(target.tagName)
          ) {
            setHasFocusedInput(true);
          }
        }}
        onBlurCapture={() => {
          window.requestAnimationFrame(() => {
            const activeEl = document.activeElement;
            const stillFocused = Boolean(
              activeEl instanceof HTMLElement &&
                activeEl.closest(".archive-catalog-stage") &&
                /INPUT|TEXTAREA|SELECT/.test(activeEl.tagName),
            );
            setHasFocusedInput(stillFocused);
          });
        }}
      >
        <header className="archive-catalog-head">
          {activeSheet ? (
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setCreateOpen(false);
                setSelectedSheetId(null);
              }}
            >
              ← 返回证件
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setCreateOpen(false);
                setView("piles");
              }}
            >
              ← 返回归档盒
            </button>
          )}
          <div className="archive-catalog-title-wrap">
            <span className="sheet-role-pill">
              {SHEET_ROLE_BADGE[effectiveSheetRole]}
            </span>
            <strong>{activeSheet ? "证件档案" : "归档盒 · 证件"}</strong>
            {!demo && (
              <span
                className={`sheet-rt-dot sheet-rt-dot--${realtimeDegraded ? "warn" : "ok"}`}
                title={`实时状态：${sheetSnapshot.realtimeStatus}`}
              />
            )}
          </div>
          <div className="sheet-detail-actions">
            {realtimeDegraded && (
              <button
                type="button"
                className="sheet-head-btn sheet-head-btn--warn"
                onClick={() => sheetStore.retryRealtime()}
              >
                重连
              </button>
            )}
            {!activeSheet && effectiveSheetRole === "gm" && !readOnly && (
              <button
                type="button"
                className="sheet-head-btn"
                aria-expanded={createOpen}
                onClick={() => {
                  setSettingsOpen(false);
                  setCreateOpen((prev) => !prev);
                }}
              >
                + 新建
              </button>
            )}
            {(effectiveSheetRole === "gm" || demo) && (
              <button
                type="button"
                className="sheet-head-btn"
                aria-label="角色卡设置"
                aria-expanded={settingsOpen}
                onClick={() => {
                  setCreateOpen(false);
                  setSettingsOpen((prev) => !prev);
                }}
              >
                设置
              </button>
            )}
            <button
              type="button"
              className="archive-catalog-close"
              aria-label="关闭归档盒"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>

        {settingsOpen && (
          <SheetSettingsPopover
            store={sheetStore}
            effectiveRole={effectiveSheetRole}
            demo={demo}
            readOnly={readOnly}
          />
        )}

        {createOpen && effectiveSheetRole === "gm" && !readOnly && (
          <SheetCreatePopover
            store={sheetStore}
            onCreated={(createdId) => {
              setCreateOpen(false);
              setSelectedSheetId(createdId);
            }}
          />
        )}

        <div id="archive-ids-panel" className="archive-id-panel">
          {activeSheet ? (
            <SheetDetailPanel
              store={sheetStore}
              sheet={activeSheet}
              effectiveRole={effectiveSheetRole}
              userId={userId}
              members={members}
              demo={demo}
              readOnly={readOnly}
              onRoll={onRoll}
              onDeleted={() => setSelectedSheetId(null)}
            />
          ) : (
            <ArchiveIdCards
              sheets={idCards}
              loading={sheetSnapshot.loading}
              error={sheetSnapshot.error}
              onOpen={(sheetId) => {
                setSettingsOpen(false);
                setCreateOpen(false);
                sheetStore.selectSheet(sheetId);
                setSelectedSheetId(sheetId);
              }}
            />
          )}
        </div>
      </div>
    );
  }

  if (isTerminalShell) {
    const stageStyle: CSSProperties | undefined = indentRect
      ? {
          left: `${indentRect.left}px`,
          top: `${indentRect.top}px`,
          width: `${indentRect.width}px`,
          height: `${indentRect.height}px`,
          right: "auto",
          bottom: "auto",
        }
      : undefined;

    return (
      <div
        className={`term-archive-stage ${exiting ? "exiting" : ""}`}
        data-state={exiting ? "exiting" : "open"}
        style={stageStyle}
        role="region"
        aria-label={`归档盒 ARCHIVE.DIR，共 ${totalArchived} 份便签`}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <section
          className="term-archive-window"
          id="archive-notes-panel"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <header className="term-archive-titlebar">
            <div className="term-archive-title-left">
              <span className="term-archive-dir-tag">[::] C:\VEILBOARD\ARCHIVE.DIR</span>
              <span className="term-archive-count">
                {String(totalArchived).padStart(2, "0")} FILES
              </span>
            </div>
            <div className="term-archive-title-right">
              <span
                className="term-archive-hint"
                title="归档时会清除关联连线；恢复后档案回到桌面，旧连线需按需重建"
              >
                恢复不还原旧连线
              </span>
              <button
                type="button"
                className="term-archive-close-btn"
                aria-label="关闭归档目录"
                onClick={onClose}
              >
                [ × ESC ]
              </button>
            </div>
          </header>

          <div className="term-archive-toolbar">
            <button
              type="button"
              className="term-archive-back-btn"
              onClick={() => setView("piles")}
            >
              [ &larr; 归档盒 ]
            </button>
            <div className="term-archive-filters">
              <label className="term-archive-search">
                <span className="term-archive-prompt">FIND&gt;</span>
                <input
                  aria-label="搜索归档档案"
                  placeholder="A01 / 标题 / 正文…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                  }}
                />
                {query && (
                  <button
                    type="button"
                    className="term-archive-clear-btn"
                    aria-label="清空搜索"
                    onClick={() => {
                      setQuery("");
                      setPage(0);
                    }}
                  >
                    CLR
                  </button>
                )}
              </label>
              <select
                className="term-archive-select"
                aria-label="按能力筛选"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">[ ALL CAPS ]</option>
                {capabilityRegistry.all().map((p) => (
                  <option key={p.type} value={p.type}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="term-archive-nav-right">
              {pageCount > 1 && (
                <div className="term-archive-pager">
                  <button
                    type="button"
                    disabled={safePage <= 0}
                    aria-label="上一页"
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    &lt; PREV
                  </button>
                  <span>
                    P{safePage + 1}/{pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= pageCount - 1}
                    aria-label="下一页"
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  >
                    NEXT &gt;
                  </button>
                </div>
              )}
              <button
                type="button"
                className="term-archive-back-btn"
                onClick={onClose}
              >
                [ &larr; DESKTOP ]
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="term-archive-error">
              [ERR] {error}
            </p>
          )}

          <div className="term-archive-body">
            {!archived.length ? (
              <div className="term-archive-empty">
                <div className="term-archive-empty-box">
                  {totalArchived === 0 ? "[ DIR EMPTY ]" : "[ NO MATCH ]"}
                </div>
                <strong>
                  {totalArchived === 0
                    ? "ARCHIVE.DIR 暂无归档档案"
                    : "没有匹配的归档档案"}
                </strong>
                <span>
                  {totalArchived === 0
                    ? "将桌面电子档案拖入右下角 ARCHIVE.DIR，或在底部终端执行 archive <编号>"
                    : "清空检索词或切换能力筛选，或按 ESC 返回桌面"}
                </span>
              </div>
            ) : (
              <div className="term-archive-grid">
                {pageItems.map((note) => {
                  const archiveIndex = archiveIndexMap.get(note.id) ?? 0;
                  const archiveCode = `A${String(archiveIndex).padStart(2, "0")}`;
                  const canRestore =
                    role !== "observer" && (note.authorId === userId || role === "gm");
                  const readable = canReadNote(note, userId, role);
                  const { code } = noteStyleExt(note);
                  const clocks = readable
                    ? note.capabilities
                        .filter((c) => c.enabled && c.type === "event_clock")
                        .slice(0, 2)
                    : [];
                  const previewText = readable
                    ? stripArchivePreview(note.body)
                    : "CLEARANCE REQUIRED // 加密档案，需持有权限解锁";
                  const isRestoring = restoringId === note.id;

                  return (
                    <article
                      key={note.id}
                      role="button"
                      tabIndex={0}
                      className={`term-archive-card style-${note.cardStyle} ${!readable ? "locked" : ""}`}
                      onClick={() => onInspect(note.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onInspect(note.id);
                        }
                      }}
                    >
                      <div className="term-archive-card-head">
                        <span className="term-archive-card-id">
                          [{archiveCode}] {!readable ? "LOCKED" : code}
                        </span>
                        <span className="term-archive-card-time">
                          {formatArchiveTime(note.archivedAt)}
                        </span>
                      </div>

                      <div className="term-archive-card-body">
                        <h3 className="term-file-heading">
                          {readable ? note.title || "(UNTITLED)" : "机密档案 [SEALED]"}
                        </h3>
                        {readable && note.imageUrl && (
                          <div className="term-file-thumb">
                            <img
                              src={note.imageUrl}
                              alt={note.title}
                              draggable={false}
                            />
                          </div>
                        )}
                        {previewText && (
                          <p className="term-file-snippet">{previewText}</p>
                        )}
                        {clocks.length > 0 && (
                          <div className="term-file-clocks">
                            {clocks.map((c) => {
                              const segs = Math.max(
                                2,
                                Math.min(24, Number(c.data?.segments) || 6),
                              );
                              const val = Math.max(
                                0,
                                Math.min(segs, Number(c.data?.value) || 0),
                              );
                              return (
                                <div key={c.id} className="term-file-clock-row">
                                  <span className="term-file-clock-name">
                                    {String(c.data?.name || "进度钟")}
                                  </span>
                                  <code className="term-file-clock-bar">
                                    {renderAsciiBar(val, segs)}
                                  </code>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="term-archive-card-actions">
                        <button
                          type="button"
                          className="term-archive-act-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspect(note.id);
                          }}
                        >
                          [ OPEN ]
                        </button>
                        {canRestore && (
                          <button
                            type="button"
                            className="term-archive-act-btn primary"
                            disabled={Boolean(restoringId)}
                            onClick={(e) => {
                              e.stopPropagation();
                              void restore(note.id);
                            }}
                          >
                            {isRestoring ? "[ ... ]" : "[ RESTORE ]"}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <footer className="term-archive-footer">
            <span>
              SHOWN {pageItems.length}/{archived.length} · TOTAL {totalArchived}
            </span>
            <span>CLICK=OPEN · [RESTORE]=返回桌面 · DOS: restore A01</span>
          </footer>
        </section>
      </div>
    );
  }

  const barStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left + 28}px`,
        top: `${indentRect.top + 22}px`,
        width: `${Math.max(220, indentRect.width - 56)}px`,
        right: "auto",
      }
    : undefined;

  const emptyStyle: CSSProperties | undefined = indentRect
    ? {
        left: `${indentRect.left}px`,
        top: `${indentRect.top + 96}px`,
        width: `${indentRect.width}px`,
        height: `${Math.max(160, indentRect.height - 160)}px`,
      }
    : undefined;

  return (
    <div
      className={`archive-tray-layer ${scene ? "mode-3d" : "mode-2d"} ${exiting ? "exiting" : ""}`}
      id="archive-notes-panel"
      data-state={exiting ? "exiting" : "open"}
      role="region"
      aria-label={`归档盒，共 ${totalArchived} 枚已归档便签`}
    >
      <header className="archive-tray-bar" style={barStyle}>
        <button
          type="button"
          className="archive-back-btn"
          onClick={() => setView("piles")}
        >
          ← 返回归档盒
        </button>

        <div className="archive-bar-center">
          <span className="archive-bar-title">
            归档盒 · 便签
          </span>
          <span
            className="archive-bar-hint"
            title="归档时会清除关联连线；恢复后便签回到台面，旧连线需按需重建"
          >
            恢复不还原旧连线
          </span>
          {totalArchived > 0 && (
            <div className="archive-bar-filters">
              <input
                aria-label="搜索归档便签"
                placeholder="搜索归档…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
              <select
                aria-label="按能力筛选"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="">全部能力</option>
                {capabilityRegistry.all().map((p) => (
                  <option key={p.type} value={p.type}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="archive-bar-right">
          {pageCount > 1 && (
            <div className="archive-pager">
              <button
                type="button"
                disabled={safePage <= 0}
                aria-label="上一页"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                ‹
              </button>
              <span>
                {safePage + 1} / {pageCount}
              </span>
              <button
                type="button"
                disabled={safePage >= pageCount - 1}
                aria-label="下一页"
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              >
                ›
              </button>
            </div>
          )}
          <button
            type="button"
            className="archive-close-btn"
            aria-label="关闭归档盒"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="archive-tray-error">
          {error}
        </p>
      )}

      {!archived.length && (
        <div className="archive-empty-whisper" style={emptyStyle}>
          <strong>
            {totalArchived === 0
              ? "归档盒里还没有收纳的便签"
              : "没有匹配的归档便签"}
          </strong>
          <span>
            {totalArchived === 0
              ? "将便签拖入右下角归档盒即可收纳至此"
              : "试试清空搜索词或切换能力筛选"}
          </span>
        </div>
      )}

      {/* 2D fallback: render real physical note cards neatly arranged on the tray */}
      {!scene && pageItems.length > 0 && (
        <div className="archive-table-grid-2d">
          {pageItems.map((note, idx) => {
            const canRestore =
              role !== "observer" && (note.authorId === userId || role === "gm");
            const readable = canReadNote(note, userId, role);
            const clockCap = readable
              ? note.capabilities.find(
                  (c) => c.enabled && c.type === "event_clock",
                )
              : null;
            const rot = (idx % 2 === 0 ? 1 : -1) * (0.6 + (idx % 3) * 0.35);
            return (
              <article
                key={note.id}
                role="button"
                tabIndex={0}
                className={`fallback-card archive-physical-card ${note.cardStyle} ${note.color} ${darkPaper(note.color) && note.cardStyle !== "polaroid" ? "dark-paper" : ""}`}
                style={{
                  transform: `rotate(${rot}deg)`,
                  backgroundColor: /^#[\da-f]{6}$/i.test(note.color)
                    ? note.color
                    : undefined,
                }}
                onClick={() => onInspect(note.id)}
                onContextMenu={(e) => {
                  if (!canRestore) return;
                  e.preventDefault();
                  void restore(note.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onInspect(note.id);
                  }
                }}
              >
                {note.cardStyle === "id_card" && readable ? (
                  <img
                    className="id-card-surface"
                    src={renderNotePreviewDataUrl(note)}
                    alt={note.title}
                    draggable={false}
                  />
                ) : (
                  <>
                    <span className={`physical-pin ${note.pinColor}`} />
                    {note.cardStyle === "dossier" && (
                      <small className="dossier-stamp">
                        档案 / {note.id.slice(-6).toUpperCase()}
                      </small>
                    )}
                    {readable && note.imageUrl && (
                      <img src={note.imageUrl} alt="" draggable={false} />
                    )}
                    <h3>{readable ? note.title : "机密便签"}</h3>
                    <p>
                      {readable
                        ? note.body.replace(/[#*`>]/g, "")
                        : "该档案已加封，需持有权限方可阅读"}
                    </p>
                  </>
                )}
                {clockCap && (
                  <div className="paper-badges">
                    <span>
                      ◴ {clockCap.data.name || "事件钟"} {clockCap.data.value ?? 0}/{clockCap.data.segments ?? 6}
                    </span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Screen-reader / keyboard access for 3D archive cards */}
      {scene && pageItems.length > 0 && (
        <div className="scene-accessibility">
          {pageItems.map((note) => (
            <button key={note.id} onClick={() => onInspect(note.id)}>
              {note.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
