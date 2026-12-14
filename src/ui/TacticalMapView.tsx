import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { Note } from "../domain/types";
import { canReadNote } from "../domain/capabilityRegistry";
import { formatShortNoteId, stripNotePreview } from "../domain/noteSearch";
import type { IndentRect } from "./PaperDialog";
import {
  useDismissStackEntry,
  useHasDismissStackProvider,
} from "./dismissStack";
import { MapCanvasEngine } from "../features/map/MapCanvasEngine";
import {
  DioramaCanvasEngine,
  type DioramaTelemetry,
} from "../features/map/DioramaCanvasEngine";
import { createTacticalMapStore } from "../features/map/mapStore";
import { isHexGrid } from "../features/map/gridMath";
import {
  LIVING_ATMOSPHERES,
  LIVING_STYLES,
  createDefaultLivingLayer,
  exportLivingLayerJson,
  parseLivingLayerJson,
} from "../features/map/livingLayer";
import type {
  DioramaSeasonId,
  DrawingItem,
  GridMeasurement,
  MapGridType,
  MapItem,
  MapLivingAtmosphere,
  MapLivingStyle,
  MapTool,
  PinItem,
  TokenFaction,
  TokenItem,
} from "../features/map/types";

const PALETTE = [
  "#e6a838",
  "#e04f44",
  "#2e9c74",
  "#3585c4",
  "#8e5fd1",
  "#f4efe4",
];

const QUICK_CONDITIONS = ["高地", "掩体", "倒地", "过热", "锁定", "隐身"];

function isTypingOrDrawerElement(node: EventTarget | Element | null): boolean {
  if (!(node instanceof Element)) return false;
  if (/INPUT|TEXTAREA|SELECT/.test(node.tagName)) return true;
  if ((node as HTMLElement).isContentEditable) return true;
  return Boolean(node.closest("[data-sheet-drawer]"));
}

export function TacticalMapView({
  campaignId,
  role,
  userId,
  userName,
  notes,
  indentRect,
  open = true,
  modalBlocked = false,
  scene3d = null,
  collapseMapRightPanelsToken = 0,
  onRightPanelsWidthChange,
  onFocusRightPanel,
  onClose,
  onOpenNote,
  onOpenDice,
  onCreateNote,
}: {
  campaignId: string;
  role: "gm" | "player" | "observer";
  userId: string;
  userName: string;
  notes: Note[];
  indentRect: IndentRect | null;
  open?: boolean;
  modalBlocked?: boolean;
  scene3d?: any;
  collapseMapRightPanelsToken?: number;
  onRightPanelsWidthChange?: (widthPx: number) => void;
  onFocusRightPanel?: () => void;
  onClose: () => void;
  onOpenNote: (noteId: string) => void;
  onOpenDice: () => void;
  onCreateNote?: (title: string, body: string) => Promise<Note | null>;
}) {
  const isGm = role === "gm";
  const canInteract = role !== "observer";
  const hasDismissStack = useHasDismissStackProvider();

  const store = useMemo(
    () => createTacticalMapStore(campaignId),
    [campaignId],
  );
  useEffect(() => () => store.dispose(), [store]);
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const scene =
    snap.scenes.find((s) => s.id === snap.activeSceneId) ?? snap.scenes[0];

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<MapCanvasEngine | null>(null);
  const dioramaCanvasRef = useRef<HTMLCanvasElement>(null);
  const dioramaEngineRef = useRef<DioramaCanvasEngine | null>(null);

  const isDiorama = scene.renderMode === "diorama" && Boolean(scene.diorama);
  const dioramaData = isDiorama ? scene.diorama! : null;

  const [tool, setTool] = useState<MapTool>("select");
  const [drawColor, setDrawColor] = useState(PALETTE[0]);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [gmOpacity, setGmOpacity] = useState(0);
  const [playerPreview, setPlayerPreview] = useState(false);
  const [framed, setFramed] = useState(true);
  const [projectionOpacity, setProjectionOpacity] = useState(0.92);
  const [projectionPeek, setProjectionPeek] = useState(false);
  const [screenDeploying, setScreenDeploying] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rulerText, setRulerText] = useState<string | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [dioramaSeason, setDioramaSeason] = useState<DioramaSeasonId>(
    dioramaData?.defaultSeason ?? "spring",
  );
  const [dioramaPlaying, setDioramaPlaying] = useState(true);
  const [dioramaShowGrid, setDioramaShowGrid] = useState(false);
  const [dioramaInkWobble, setDioramaInkWobble] = useState(0.35);
  const [dioramaCameraId, setDioramaCameraId] = useState("iso");
  const [dioramaRailOpen, setDioramaRailOpen] = useState(true);
  const [dioramaLegendOpen, setDioramaLegendOpen] = useState(true);
  const [dioramaTelemetry, setDioramaTelemetry] = useState<DioramaTelemetry>({
    zoomPercent: 100,
    compassDeg: 0,
    scaleBarPx: 54,
    scaleBarMeters: 20,
    yawDeg: 44,
    pitchDeg: 36,
  });

  // Panels & popovers
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [addingToken, setAddingToken] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingPlayerFile, setPendingPlayerFile] = useState<File | null>(null);
  const [pendingGmFile, setPendingGmFile] = useState<File | null>(null);
  const [importAutoLiving, setImportAutoLiving] = useState(true);
  const [livingRailOpen, setLivingRailOpen] = useState(false);
  const [livingJsonNotice, setLivingJsonNotice] = useState<string | null>(null);
  const livingJsonInputRef = useRef<HTMLInputElement>(null);

  // Add token form state
  const [newTokName, setNewTokName] = useState("先锋");
  const [newTokFaction, setNewTokFaction] = useState<TokenFaction>("player");
  const [newTokSize, setNewTokSize] = useState(1);
  const [newTokColor, setNewTokColor] = useState("#2b7a9b");
  const [newTokHp, setNewTokHp] = useState(16);
  const [newTokHidden, setNewTokHidden] = useState(false);
  const [cluePanelOpen, setCluePanelOpen] = useState(false);
  const [clueQuery, setClueQuery] = useState("");
  const [creatingClue, setCreatingClue] = useState(false);
  const [newClueTitle, setNewClueTitle] = useState("");
  const [newClueBody, setNewClueBody] = useState("");
  const [newCluePinHidden, setNewCluePinHidden] = useState(false);
  const [savingClue, setSavingClue] = useState(false);
  const [clueNotice, setClueNotice] = useState<string | null>(null);
  const [dragOverCanvas, setDragOverCanvas] = useState(false);

  const activeNotes = useMemo(
    () =>
      notes.filter(
        (n) => !n.archivedAt && canReadNote(n, userId, role),
      ),
    [notes, userId, role],
  );
  const activeNoteMap = useMemo(
    () => new Map(activeNotes.map((n) => [n.id, n])),
    [activeNotes],
  );
  const visibleScenePinsByNote = useMemo(() => {
    const map = new Map<string, PinItem[]>();
    const hideGmOnly = !isGm || playerPreview;
    for (const item of scene.items) {
      if (item.kind !== "pin" || !item.noteId) continue;
      if (hideGmOnly && item.hidden) continue;
      const list = map.get(item.noteId);
      if (list) list.push(item);
      else map.set(item.noteId, [item]);
    }
    return map;
  }, [scene.items, isGm, playerPreview]);
  const filteredClues = useMemo(() => {
    const q = clueQuery.trim().toLowerCase();
    if (!q) return activeNotes;
    return activeNotes.filter((n) => {
      const hay = `${n.title} ${stripNotePreview(n.body)} ${n.id}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activeNotes, clueQuery]);

  // Group scenes by campaign folder
  const groupedScenes = useMemo(() => {
    const map = new Map<string, typeof snap.scenes>();
    for (const s of snap.scenes) {
      const list = map.get(s.folder) ?? [];
      list.push(s);
      map.set(s.folder, list);
    }
    return [...map.entries()];
  }, [snap.scenes]);

  const use3dProjection = Boolean(
    open && framed && indentRect && scene3d?.setMapProjection,
  );

  // Keep fresh refs for engine callbacks
  const cbRef = useRef({
    onOpenNote,
    userName,
    drawColor,
    store,
    activeNoteMap,
    scene3d,
    use3dProjection,
  });
  cbRef.current = {
    onOpenNote,
    userName,
    drawColor,
    store,
    activeNoteMap,
    scene3d,
    use3dProjection,
  };

  useEffect(() => {
    if (isDiorama) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new MapCanvasEngine(canvas, {
      onSelectIds: (ids) => setSelectedIds(ids),
      onMoveItems: (updates) =>
        cbRef.current.store.updateItems(
          updates.map((u) => ({ id: u.id, patch: { x: u.x, y: u.y } })),
          true,
        ),
      onAddDrawing: (item: DrawingItem) => {
        cbRef.current.store.addItem(item);
      },
      onAddPin: (x, y) => {
        const pin: PinItem = {
          id: `pin-${Date.now()}`,
          kind: "pin",
          layer: "NOTE",
          label: "新地标",
          color: cbRef.current.drawColor,
          x,
          y,
        };
        cbRef.current.store.addItem(pin);
        setSelectedIds([pin.id]);
        setTool("select");
      },
      onAddLight: (x, y) => {
        const active = cbRef.current.store.getActiveScene();
        const minSpan = Math.min(active.width, active.height);
        const count = (active.living?.lights.length ?? 0) + 1;
        cbRef.current.store.addLight({
          id: `lt-${Date.now()}`,
          x: Math.round(x),
          y: Math.round(y),
          radius: Math.round(minSpan * 0.15),
          color: "#ffbe6b",
          intensity: 0.88,
          flicker: true,
          label: `灯火 #${count}`,
        });
      },
      onAddFog: (mode, a, b) => {
        cbRef.current.store.addFogShape({
          id: `fog-${Date.now()}`,
          mode,
          shape: "rect",
          points: [a, b],
        });
      },
      onPing: (x, y) => {
        cbRef.current.store.pushPing(
          x,
          y,
          cbRef.current.drawColor,
          cbRef.current.userName,
        );
      },
      onGridCalibrate: (patch) => {
        cbRef.current.store.updateGrid(patch);
      },
      onActivatePin: (pin) => {
        if (pin.targetMapId) {
          cbRef.current.store.setActiveScene(pin.targetMapId);
          setSelectedIds([]);
        } else if (pin.noteId && cbRef.current.activeNoteMap.has(pin.noteId)) {
          cbRef.current.onOpenNote(pin.noteId);
        }
      },
      onRulerReadout: (text) => setRulerText(text),
      onZoomChange: (pct) => setZoomPct(pct),
      onFrameRendered: () => {
        if (cbRef.current.use3dProjection) {
          cbRef.current.scene3d?.markMapProjectionDirty?.();
        }
      },
    });
    engineRef.current = engine;
    engine.setScene(scene);
    engine.setPings(snap.pings);
    engine.setExternalInput(cbRef.current.use3dProjection);
    engine.setPaused(!open);
    if (
      cbRef.current.use3dProjection &&
      cbRef.current.scene3d?.setMapProjectionSource
    ) {
      cbRef.current.scene3d.setMapProjectionSource(canvas);
    }
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [isDiorama]);

  useEffect(() => {
    if (!isDiorama) return;
    const canvas = dioramaCanvasRef.current;
    if (!canvas) return;
    const engine = new DioramaCanvasEngine(canvas, {
      onSelectIds: (ids) => setSelectedIds(ids),
      onMoveItems: (updates) =>
        cbRef.current.store.updateItems(
          updates.map((u) => ({ id: u.id, patch: { x: u.x, y: u.y } })),
          true,
        ),
      onAddPin: (x, y) => {
        const pin: PinItem = {
          id: `pin-${Date.now()}`,
          kind: "pin",
          layer: "NOTE",
          label: "新地标",
          color: cbRef.current.drawColor,
          x,
          y,
        };
        cbRef.current.store.addItem(pin);
        setSelectedIds([pin.id]);
        setTool("select");
      },
      onPing: (x, y) => {
        cbRef.current.store.pushPing(
          x,
          y,
          cbRef.current.drawColor,
          cbRef.current.userName,
        );
      },
      onActivatePin: (pin) => {
        if (pin.targetMapId) {
          cbRef.current.store.setActiveScene(pin.targetMapId);
          setSelectedIds([]);
        } else if (pin.noteId && cbRef.current.activeNoteMap.has(pin.noteId)) {
          cbRef.current.onOpenNote(pin.noteId);
        }
      },
      onRulerReadout: (text) => setRulerText(text),
      onTelemetry: (telemetry) => {
        setDioramaTelemetry(telemetry);
        setZoomPct(telemetry.zoomPercent);
      },
      onFrameRendered: () => {
        if (cbRef.current.use3dProjection) {
          cbRef.current.scene3d?.markMapProjectionDirty?.();
        }
      },
    });
    dioramaEngineRef.current = engine;
    engine.setScene(scene);
    engine.setPings(snap.pings);
    engine.setExternalInput(cbRef.current.use3dProjection);
    engine.setPaused(!open);
    if (
      cbRef.current.use3dProjection &&
      cbRef.current.scene3d?.setMapProjectionSource
    ) {
      cbRef.current.scene3d.setMapProjectionSource(canvas);
    }
    return () => {
      engine.dispose();
      dioramaEngineRef.current = null;
    };
  }, [isDiorama]);

  useEffect(() => {
    engineRef.current?.setPaused(!open);
    dioramaEngineRef.current?.setPaused(!open);
    if (!open) {
      setProjectionPeek(false);
      setLibraryOpen(false);
      setAddingToken(false);
      setImporting(false);
    }
  }, [open]);

  useEffect(() => {
    if (!scene3d?.setMapProjectionSource) return;
    if (!use3dProjection) {
      scene3d.setMapProjectionSource(null);
      return;
    }
    const activeCanvas = isDiorama
      ? dioramaCanvasRef.current
      : canvasRef.current;
    scene3d.setMapProjectionSource(activeCanvas);
    if (activeCanvas) {
      scene3d.markMapProjectionDirty?.();
    }
  }, [scene3d, isDiorama, use3dProjection]);

  useEffect(() => {
    engineRef.current?.setExternalInput(use3dProjection);
    dioramaEngineRef.current?.setExternalInput(use3dProjection);
  }, [use3dProjection, isDiorama]);

  useEffect(() => {
    if (!scene3d?.setMapInputHandler) return;
    if (!use3dProjection) {
      scene3d.setMapInputHandler(null);
      scene3d.setMapPeekHandler?.(null);
      return;
    }
    scene3d.setMapInputHandler(
      (payload: {
        type:
          | "pointerdown"
          | "pointermove"
          | "pointerup"
          | "pointercancel"
          | "wheel"
          | "dblclick"
          | "contextmenu";
        event: Event;
        uv: { u: number; v: number; inside: boolean };
      }) => {
        const activeEngine = isDiorama
          ? dioramaEngineRef.current
          : engineRef.current;
        activeEngine?.handleProjectedInput(
          payload.type,
          payload.event,
          payload.uv,
        );
      },
    );
    scene3d.setMapPeekHandler?.((peeking: boolean) => {
      setProjectionPeek(Boolean(peeking));
    });
    return () => {
      scene3d.setMapInputHandler(null);
      scene3d.setMapPeekHandler?.(null);
    };
  }, [scene3d, use3dProjection, isDiorama]);

  useEffect(() => {
    if (!use3dProjection) {
      setScreenDeploying(false);
      return;
    }
    const initialPeek = Boolean(
      scene3d?.getMapProjectionState?.()?.peek || scene3d?.isPullBarDragging?.(),
    );
    setProjectionPeek(initialPeek);
    setScreenDeploying(false);
  }, [scene3d, use3dProjection]);

  useEffect(() => {
    if (!scene3d?.setMapProjection) return;
    scene3d.setMapProjection({
      active: use3dProjection,
      opacity: projectionOpacity,
      peek: projectionPeek,
    });
  }, [
    scene3d,
    use3dProjection,
    projectionOpacity,
    projectionPeek,
  ]);

  useEffect(() => {
    return () => {
      scene3d?.setMapInputHandler?.(null);
      scene3d?.setMapPeekHandler?.(null);
      scene3d?.setMapProjection?.({ active: false, immediate: true });
      scene3d?.setMapProjectionSource?.(null);
    };
  }, [scene3d]);

  // Push scene & pings into engine
  useEffect(() => {
    engineRef.current?.setScene(scene);
    dioramaEngineRef.current?.setScene(scene);
  }, [scene]);

  useEffect(() => {
    engineRef.current?.setPings(snap.pings);
    dioramaEngineRef.current?.setPings(snap.pings);
  }, [snap.pings]);

  // Reset GM layer opacity when switching to a map without GM layer
  useEffect(() => {
    setSelectedIds([]);
    if (!scene.gmSrc) setGmOpacity(0);
    if (scene.diorama) {
      setDioramaSeason(scene.diorama.defaultSeason);
      setDioramaCameraId(scene.diorama.cameras[0]?.id ?? "iso");
      if (
        tool.startsWith("draw-") ||
        tool.startsWith("aoe-") ||
        tool.startsWith("fog-") ||
        tool === "grid-calibrate"
      ) {
        setTool("select");
      }
    } else if (tool === "orbit") {
      setTool("select");
    }
  }, [scene.id, scene.gmSrc, scene.diorama]);

  // Sync engine options
  useEffect(() => {
    engineRef.current?.setOptions({
      isGm,
      playerPreview,
      gmOpacity,
      snapToGrid,
      tool: canInteract ? tool : tool === "ruler" || tool === "ping" ? tool : "pan",
      drawColor,
      selectedIds,
      senderName: userName,
    });
    dioramaEngineRef.current?.setOptions({
      isGm,
      playerPreview,
      tool: canInteract
        ? tool
        : tool === "ruler" || tool === "ping" || tool === "orbit"
          ? tool
          : "pan",
      drawColor,
      selectedIds,
      seasonId: dioramaSeason,
      playing: dioramaPlaying,
      inkWobble: dioramaInkWobble,
      showGrid: dioramaShowGrid,
    });
  }, [
    isGm,
    playerPreview,
    gmOpacity,
    snapToGrid,
    tool,
    canInteract,
    drawColor,
    selectedIds,
    userName,
    dioramaSeason,
    dioramaPlaying,
    dioramaInkWobble,
    dioramaShowGrid,
  ]);

  // Keyboard shortcuts (Owlbear muscle memory)
  useDismissStackEntry(
    "tactical-map-view",
    200,
    hasDismissStack && open && !modalBlocked,
    () => {
      if (projectionPeek) {
        onClose();
        return;
      }
      if (libraryOpen) setLibraryOpen(false);
      else if (addingToken) setAddingToken(false);
      else if (importing) setImporting(false);
      else if (tool !== "select") setTool("select");
      else if (selectedIds.length) setSelectedIds([]);
      else onClose();
    },
  );

  useEffect(() => {
    if (!open) {
      setProjectionPeek(false);
      return;
    }
    if (modalBlocked) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (
        isTypingOrDrawerElement(e.target) ||
        isTypingOrDrawerElement(document.activeElement)
      ) {
        return;
      }
      const isSpacePeek =
        e.code === "Space" &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !/BUTTON|A/.test(document.activeElement?.tagName ?? "");
      if (e.code === "Backquote" || isSpacePeek) {
        if (!framed || !indentRect || e.repeat) return;
        e.preventDefault();
        setProjectionPeek((prev) => !prev);
        return;
      }
      if (projectionPeek) {
        if (e.key === "Escape" && !hasDismissStack) {
          onClose();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (e.key === "Escape" && !hasDismissStack) {
        if (libraryOpen) setLibraryOpen(false);
        else if (addingToken) setAddingToken(false);
        else if (importing) setImporting(false);
        else if (tool !== "select") setTool("select");
        else if (selectedIds.length) setSelectedIds([]);
        else onClose();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length && canInteract) {
        e.preventDefault();
        store.removeItems(selectedIds);
        setSelectedIds([]);
        return;
      }
      if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "o" && isDiorama) setTool("orbit");
      else if (k === "h") setTool("pan");
      else if (k === "m") setTool("ruler");
      else if (k === "p") setTool("ping");
      else if (k === "d" && canInteract && !isDiorama) setTool("draw-freehand");
      else if (k === "a" && canInteract && !isDiorama) setTool("aoe-blast");
      else if (k === "f" && isGm && !isDiorama) setTool("fog-reveal");
      else if (k === "n" && canInteract) setTool("pin");
      else if (k === "g" && isGm && !isDiorama)
        setTool((prev) => (prev === "grid-calibrate" ? "select" : "grid-calibrate"));
      else if (k === "r") {
        if (isDiorama) dioramaEngineRef.current?.resetCamera();
        else engineRef.current?.fitToScreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [
    open,
    modalBlocked,
    framed,
    indentRect,
    projectionPeek,
    store,
    libraryOpen,
    addingToken,
    importing,
    tool,
    selectedIds,
    canInteract,
    isGm,
    isDiorama,
    onClose,
    hasDismissStack,
  ]);

  const selectedItem: MapItem | null =
    selectedIds.length === 1
      ? (scene.items.find((it) => it.id === selectedIds[0]) ?? null)
      : null;

  const isDrawGroup = tool.startsWith("draw-");
  const isAoeGroup = tool.startsWith("aoe-");
  const isFogGroup = tool.startsWith("fog-");

  const handleAddToken = () => {
    const center = isDiorama
      ? (dioramaEngineRef.current?.getViewportCenterItemCoords() ?? {
          x: scene.width * 0.5,
          y: scene.height * 0.5,
        })
      : (engineRef.current?.getViewportCenterWorld() ?? {
          x: scene.width * 0.5,
          y: scene.height * 0.5,
        });
    const tok: TokenItem = {
      id: `tok-${Date.now()}`,
      kind: "token",
      layer: "CHARACTER",
      label: newTokName.trim() || "棋子",
      faction: newTokFaction,
      color: newTokColor,
      size: newTokSize,
      x: Math.max(40, Math.min(scene.width - 40, center.x)),
      y: Math.max(40, Math.min(scene.height - 40, center.y)),
      rotation: 0,
      hp: newTokHp > 0 ? newTokHp : undefined,
      maxHp: newTokHp > 0 ? newTokHp : undefined,
      hidden: isGm ? newTokHidden : false,
    };
    store.addItem(tok);
    setSelectedIds([tok.id]);
    setAddingToken(false);
    setTool("select");
  };

  const placeNotePinAt = (
    note: Note,
    worldPos?: { x: number; y: number },
    hidden = false,
  ) => {
    if (!canInteract) return;
    const pos =
      worldPos ??
      engineRef.current?.getViewportCenterWorld() ?? {
        x: scene.width * 0.5,
        y: scene.height * 0.5,
      };
    const pin: PinItem = {
      id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: "pin",
      layer: "NOTE",
      label: note.title || "线索图钉",
      color: drawColor,
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      noteId: note.id,
      hidden: isGm ? hidden : false,
    };
    store.addItem(pin);
    setSelectedIds([pin.id]);
    engineRef.current?.focusWorldPoint(pin.x, pin.y, 0.8);
    setClueNotice(`已插钉「${note.title || "线索"}」`);
  };

  const placeNotePinRef = useRef(placeNotePinAt);
  placeNotePinRef.current = placeNotePinAt;

  useEffect(() => {
    if (!use3dProjection || !canInteract) return;
    const sceneCanvas: HTMLCanvasElement | null = scene3d?.getCanvas?.() ?? null;
    if (!sceneCanvas) return;
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("application/x-veilboard-note")) return;
      const uv = scene3d.projectClientToMapUv?.(e.clientX, e.clientY);
      if (!uv?.inside) {
        setDragOverCanvas(false);
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDragOverCanvas(true);
    };
    const onDragLeave = () => {
      setDragOverCanvas(false);
    };
    const onDrop = (e: DragEvent) => {
      setDragOverCanvas(false);
      const noteId = e.dataTransfer?.getData("application/x-veilboard-note");
      if (!noteId) return;
      const uv = scene3d.projectClientToMapUv?.(e.clientX, e.clientY);
      if (!uv?.inside) return;
      e.preventDefault();
      const note = cbRef.current.activeNoteMap.get(noteId);
      if (!note) return;
      const pos = isDiorama
        ? dioramaEngineRef.current?.screenToMapFromUv(uv.u, uv.v) ?? undefined
        : engineRef.current?.screenToMapFromUv(uv.u, uv.v);
      placeNotePinRef.current(note, pos);
    };
    sceneCanvas.addEventListener("dragover", onDragOver);
    sceneCanvas.addEventListener("dragleave", onDragLeave);
    sceneCanvas.addEventListener("drop", onDrop);
    return () => {
      sceneCanvas.removeEventListener("dragover", onDragOver);
      sceneCanvas.removeEventListener("dragleave", onDragLeave);
      sceneCanvas.removeEventListener("drop", onDrop);
    };
  }, [scene3d, use3dProjection, canInteract, isDiorama]);

  const focusPinnedNote = (noteId: string) => {
    const pins = visibleScenePinsByNote.get(noteId);
    if (!pins || !pins.length) return;
    const first = pins[0];
    setSelectedIds([first.id]);
    engineRef.current?.focusWorldPoint(first.x, first.y, 0.9);
  };

  const handleCreateClueAndPin = async () => {
    const title = newClueTitle.trim();
    if (!title || !onCreateNote || savingClue || !canInteract) return;
    setSavingClue(true);
    setClueNotice(null);
    try {
      const created = await onCreateNote(title, newClueBody.trim());
      if (!created) {
        setClueNotice("新建线索失败，请重试");
        return;
      }
      placeNotePinAt(created, undefined, newCluePinHidden);
      setNewClueTitle("");
      setNewClueBody("");
      setNewCluePinHidden(false);
      setCreatingClue(false);
      setClueNotice(`已写入线索板并插钉「${created.title}」`);
    } finally {
      setSavingClue(false);
    }
  };

  const handleImportSubmit = async () => {
    if (!pendingPlayerFile) return;
    const created = await store.importLocalMap(
      pendingPlayerFile,
      pendingGmFile,
      "自定义导入",
      importAutoLiving,
    );
    setPendingPlayerFile(null);
    setPendingGmFile(null);
    setImporting(false);
    setLibraryOpen(false);
    if (created.living?.enabled) {
      setLivingRailOpen(true);
    }
  };

  const handleAutoCraftLiving = () => {
    const generated = engineRef.current?.analyzeCurrentImage();
    if (generated) {
      store.setLiving(generated);
      setLivingJsonNotice("已完成像素分析与水域/光源布设");
    } else {
      store.setLiving(
        createDefaultLivingLayer(scene.title, scene.width, scene.height),
      );
      setLivingJsonNotice("已生成默认手绘纸模活地图配置");
    }
    setLivingRailOpen(true);
  };

  const handleExportLivingJson = () => {
    const activeLiving =
      scene.living ??
      createDefaultLivingLayer(scene.title, scene.width, scene.height);
    const content = exportLivingLayerJson(activeLiving);
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${scene.id}.ovb-living.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setLivingJsonNotice("已导出 .ovb-living.json 改造方案");
  };

  const handleImportLivingFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseLivingLayerJson(text);
    if (!parsed) {
      setLivingJsonNotice("JSON 格式无效，请检查字段");
      return;
    }
    store.setLiving(parsed);
    setLivingJsonNotice(`已应用改造包：${file.name}`);
  };

  const activeScreenRect = useMemo(() => {
    if (!framed) return null;
    if (use3dProjection) {
      return scene3d?.getMapScreenRect?.() ?? indentRect;
    }
    return indentRect;
  }, [framed, use3dProjection, scene3d, indentRect, open]);

  const stageStyle: CSSProperties | undefined =
    framed && activeScreenRect
      ? {
          left: `${activeScreenRect.left}px`,
          top: `${activeScreenRect.top}px`,
          width: `${activeScreenRect.width}px`,
          height: `${activeScreenRect.height}px`,
          right: "auto",
          bottom: "auto",
          borderRadius: `${activeScreenRect.radius}px`,
        }
      : undefined;

  const fallbackProjected2d = Boolean(
    open && framed && indentRect && !use3dProjection,
  );
  const isProjectedHud = Boolean(use3dProjection || fallbackProjected2d);
  const canvasFallbackStyle: CSSProperties | undefined = fallbackProjected2d
    ? {
        opacity: projectionPeek ? 0.14 : projectionOpacity,
        transition: "opacity 180ms ease",
      }
    : undefined;

  const estimatedCols = Math.max(
    1,
    Math.round(scene.width / Math.max(8, scene.grid.sizePx)),
  );

  const activeSeasonConfig =
    dioramaData?.seasons.find((s) => s.id === dioramaSeason) ??
    dioramaData?.seasons[0] ??
    null;
  const isDioramaNight = Boolean(isDiorama && activeSeasonConfig?.nightMode);

  const activeLiving = !isDiorama && scene.living?.enabled ? scene.living : null;
  const livingStyleMeta = activeLiving
    ? LIVING_STYLES[activeLiving.style]
    : null;
  const livingAtmoMeta = activeLiving
    ? LIVING_ATMOSPHERES[activeLiving.atmosphere]
    : null;
  const usePaperChrome = Boolean(
    isDiorama || (activeLiving && activeLiving.style !== "none"),
  );
  const useNightChrome = Boolean(
    isDioramaNight ||
      (activeLiving &&
        activeLiving.style !== "none" &&
        (livingStyleMeta?.isNightUi || livingAtmoMeta?.nightLike)),
  );
  const activeLeftPanel: "library" | "diorama" | "living" | null = libraryOpen
    ? "library"
    : isDiorama && dioramaData && dioramaRailOpen
      ? "diorama"
      : !isDiorama && livingRailOpen
        ? "living"
        : null;
  // Right drawer is strictly single-column mutually exclusive:
  // Grid Calibration > Selection Inspector > Clue Rail.
  const activeRightPanel: "grid" | "inspector" | "clues" | null =
    !isDiorama && tool === "grid-calibrate" && isGm
      ? "grid"
      : selectedItem && tool !== "grid-calibrate"
        ? "inspector"
        : cluePanelOpen
          ? "clues"
          : null;

  const reportedRightPanelWidth =
    !open || !activeRightPanel
      ? 0
      : activeRightPanel === "clues"
        ? 268
        : 276;

  useEffect(() => {
    onRightPanelsWidthChange?.(reportedRightPanelWidth);
    return () => {
      onRightPanelsWidthChange?.(0);
    };
  }, [reportedRightPanelWidth, onRightPanelsWidthChange]);

  const prevActiveRightPanelRef = useRef<typeof activeRightPanel>(null);
  useEffect(() => {
    if (open && activeRightPanel && !prevActiveRightPanelRef.current) {
      onFocusRightPanel?.();
    }
    prevActiveRightPanelRef.current = open ? activeRightPanel : null;
  }, [open, activeRightPanel, onFocusRightPanel]);

  const prevCollapseTokenRef = useRef(collapseMapRightPanelsToken);
  useEffect(() => {
    if (collapseMapRightPanelsToken === prevCollapseTokenRef.current) return;
    prevCollapseTokenRef.current = collapseMapRightPanelsToken;
    if (collapseMapRightPanelsToken > 0) {
      if (tool === "grid-calibrate") setTool("select");
      setSelectedIds([]);
      setCluePanelOpen(false);
    }
  }, [collapseMapRightPanelsToken, tool]);

  return (
    <div
      className={`tmap-stage ${open ? "tmap-open" : "tmap-hidden"} ${framed && indentRect ? "framed" : ""} ${isProjectedHud ? "tmap-projected" : ""} ${use3dProjection ? "tmap-projected-3d" : ""} ${fallbackProjected2d ? "tmap-projected-2d" : ""} ${projectionPeek ? "tmap-peeking" : ""} ${screenDeploying ? "tmap-deploying" : ""} ${usePaperChrome ? "tmap-diorama" : ""} ${useNightChrome ? "tmap-diorama-night" : ""}`}
      style={stageStyle}
      role="region"
      aria-label="战术地图桌面"
      aria-hidden={!open}
    >
      {fallbackProjected2d && <div className="tmap-proj-optics" aria-hidden="true" />}
      {isDiorama ? (
        <canvas
          ref={dioramaCanvasRef}
          className="tmap-canvas"
          style={canvasFallbackStyle}
        />
      ) : (
        <canvas
          ref={canvasRef}
          className={`tmap-canvas ${dragOverCanvas ? "drop-hot" : ""}`}
          style={canvasFallbackStyle}
          onDragOver={(e) => {
            if (!canInteract) return;
            if (e.dataTransfer.types.includes("application/x-veilboard-note")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              setDragOverCanvas(true);
            }
          }}
          onDragLeave={() => setDragOverCanvas(false)}
          onDrop={(e) => {
            setDragOverCanvas(false);
            if (!canInteract) return;
            const noteId = e.dataTransfer.getData("application/x-veilboard-note");
            if (!noteId) return;
            e.preventDefault();
            const note = activeNoteMap.get(noteId);
            if (!note) return;
            const pos = engineRef.current?.clientToWorld(e.clientX, e.clientY);
            placeNotePinAt(note, pos);
          }}
        />
      )}

      {((isDiorama && dioramaData) ||
        (!isDiorama && activeLiving && activeLiving.style !== "none")) && (
        <>
          <i className="tmap-reg-mark m1" aria-hidden="true" />
          <i className="tmap-reg-mark m2" aria-hidden="true" />
          <i className="tmap-reg-mark m3" aria-hidden="true" />
          <i className="tmap-reg-mark m4" aria-hidden="true" />
        </>
      )}

      <div className="tmap-hud-shell">
      <div className="tmap-hud-top">
      {/* Top Bar */}
      <div className="tmap-top-bar">
        <div className="tmap-cluster">
          {!use3dProjection && (
            <button
              type="button"
              className="tmap-pill tmap-proj-power"
              onClick={onClose}
              title="关闭地图返回线索板 (Esc / Shift+M)"
            >
              <i className="tmap-lamp-dot" aria-hidden="true" />
              返回台面
            </button>
          )}
          <button
            type="button"
            className={`tmap-pill tmap-scene-btn ${libraryOpen ? "active" : ""}`}
            onClick={() => {
              setLibraryOpen((v) => !v);
              setImporting(false);
            }}
          >
            <span className="tmap-scene-tag">{scene.systemTag}</span>
            <strong>{scene.title}</strong>
            <span className="tmap-caret">▾</span>
          </button>
          {isDiorama && (
            <button
              type="button"
              className={`tmap-pill ${activeLeftPanel === "diorama" ? "active" : ""}`}
              onClick={() => {
                if (activeLeftPanel === "diorama") {
                  setDioramaRailOpen(false);
                } else {
                  setLibraryOpen(false);
                  setDioramaRailOpen(true);
                }
              }}
              title="展开或收起沙盘手账与季节面板"
            >
              {activeLeftPanel === "diorama" ? "收起手账" : "沙盘手账"}
            </button>
          )}
          {!isDiorama && (
            <button
              type="button"
              className={`tmap-pill ${activeLeftPanel === "living" || activeLiving ? "active" : ""}`}
              onClick={() => {
                if (activeLeftPanel === "living") {
                  setLivingRailOpen(false);
                } else {
                  setLibraryOpen(false);
                  setLivingRailOpen(true);
                }
              }}
              title="用纸模手账、昼夜光源、水域涟漪与天气粒子无损改造任意 2D 跑团地图"
            >
              {activeLeftPanel === "living"
                ? "收起活地图"
                : activeLiving
                  ? "活地图工坊 · 已启"
                  : "✦ 活地图改造"}
            </button>
          )}
          {scene.tiles && !isDiorama && (
            <span
              className="tmap-badge"
              title="视口按需加载 1024px 瓦片金字塔，放大无损"
            >
              瓦片流式 · {scene.width}×{scene.height}
            </span>
          )}
        </div>

        <div className="tmap-cluster">
          {framed && indentRect && !use3dProjection && (
            <div className="tmap-proj-controls">
              <input
                type="range"
                aria-label="投影显影强度"
                min={0.35}
                max={1}
                step={0.03}
                value={projectionOpacity}
                onChange={(e) => setProjectionOpacity(Number(e.target.value))}
                title="调节投影灯泡亮度"
              />
            </div>
          )}
          {!isDiorama && isGm && scene.gmSrc && !playerPreview && (
            <div className="tmap-gm-switch">
              <button
                type="button"
                className={`tmap-pill ${gmOpacity > 0.5 ? "active" : ""}`}
                onClick={() => setGmOpacity((v) => (v > 0.5 ? 0 : 1))}
                title="一键切换玩家无剧透底图与 GM 编号底图"
              >
                {gmOpacity > 0.5 ? "GM 编号图" : "玩家底图"}
              </button>
              <input
                type="range"
                aria-label="GM底图透明度"
                min={0}
                max={1}
                step={0.05}
                value={gmOpacity}
                onChange={(e) => setGmOpacity(Number(e.target.value))}
                title="拖动平滑叠加 GM 编号标注层"
              />
            </div>
          )}

          {isGm && (
            <button
              type="button"
              className={`tmap-pill ${playerPreview ? "warn" : ""}`}
              onClick={() => setPlayerPreview((v) => !v)}
              title="模拟玩家视角：隐藏 GM 标注与隐藏棋子，战争迷雾变为纯黑"
            >
              {playerPreview ? "退出玩家视角" : "玩家视角"}
            </button>
          )}

          {!isDiorama && isGm && (
            <button
              type="button"
              className={`tmap-pill ${tool === "grid-calibrate" ? "active" : ""}`}
              onClick={() =>
                setTool((prev) =>
                  prev === "grid-calibrate" ? "select" : "grid-calibrate",
                )
              }
              title="网格对齐与比例尺校准 (G)"
            >
              网格对齐
            </button>
          )}

          <button type="button" className="tmap-pill" onClick={onOpenDice}>
            投骰
          </button>
          <button
            type="button"
            className={`tmap-pill ${activeRightPanel === "clues" ? "active" : ""}`}
            onClick={() => {
              if (activeRightPanel === "clues") {
                setCluePanelOpen(false);
              } else {
                if (tool === "grid-calibrate") setTool("select");
                if (selectedIds.length) setSelectedIds([]);
                setCluePanelOpen(true);
              }
            }}
            title="显示或收起线索板关联列表"
          >
            线索 ({activeNotes.length})
          </button>

          {indentRect && (
            <button
              type="button"
              className="tmap-pill"
              onClick={() => setFramed((v) => !v)}
              title="切换全屏战术视图与 3D 台面光学投影"
            >
              {framed ? "全屏" : "投台面"}
            </button>
          )}
        </div>
      </div>
      </div>

      <div className="tmap-hud-workspace">
      <div className="tmap-hud-left">

      {/* Left Pocket-Diorama Cartographic Field Rail */}
      {activeLeftPanel === "diorama" && dioramaData && (
        <aside className="tmap-diorama-rail" aria-label="微缩沙盘手账与季相">
          <section className="tmap-paper-card">
            <div className="tmap-stamp-line">
              <span>{dioramaData.region}</span>
              <span>{dioramaData.plotSize}×{dioramaData.plotSize} m</span>
            </div>
            <h2 className="tmap-diorama-title">{scene.title.split("·")[0].trim()}</h2>
            <p className="tmap-diorama-place">{dioramaData.place}</p>
            <div className="tmap-diorama-coords">{dioramaData.coordinates}</div>

            <div className="tmap-season-section">
              <div className="tmap-subhead">
                <span>季相与光候</span>
                <span>{dioramaPlaying ? "动态模拟" : "已定格"}</span>
              </div>
              <div className="tmap-season-chips">
                {dioramaData.seasons.map((season) => (
                  <button
                    key={season.id}
                    type="button"
                    className={`tmap-season-chip ${dioramaSeason === season.id ? "active" : ""}`}
                    onClick={() => setDioramaSeason(season.id)}
                  >
                    {season.label}
                  </button>
                ))}
              </div>
              {activeSeasonConfig && (
                <p className="tmap-season-note">{activeSeasonConfig.note}</p>
              )}
            </div>

            <div className="tmap-diorama-toggles">
              <label className="tmap-mini-toggle">
                <span>测绘格线 (20m)</span>
                <input
                  type="checkbox"
                  checked={dioramaShowGrid}
                  onChange={(e) => setDioramaShowGrid(e.target.checked)}
                />
              </label>
              <label className="tmap-mini-slider">
                <span>手绘抖动</span>
                <input
                  type="range"
                  min={0}
                  max={1.1}
                  step={0.05}
                  value={dioramaInkWobble}
                  onChange={(e) => setDioramaInkWobble(Number(e.target.value))}
                />
              </label>
            </div>
          </section>

          <section className="tmap-paper-card tmap-legend-card">
            <button
              type="button"
              className="tmap-legend-head"
              onClick={() => setDioramaLegendOpen((v) => !v)}
              aria-expanded={dioramaLegendOpen}
            >
              <span>图例与镜头导览</span>
              <span>{dioramaLegendOpen ? "▾" : "▸"}</span>
            </button>
            {dioramaLegendOpen && (
              <div className="tmap-legend-list">
                {dioramaData.legend.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="tmap-legend-row"
                    onClick={() => {
                      if (entry.cameraId) {
                        setDioramaCameraId(entry.cameraId);
                        dioramaEngineRef.current?.applyCameraPreset(entry.cameraId);
                      }
                    }}
                  >
                    <i
                      className="tmap-legend-swatch"
                      style={{ background: entry.swatch }}
                    />
                    <div className="tmap-legend-text">
                      <strong>{entry.label}</strong>
                      <small>{entry.detail}</small>
                    </div>
                    <span className="tmap-legend-count">{entry.count} ↗</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </aside>
      )}

      {/* Left 2D Living-Map Craft Rail */}
      {activeLeftPanel === "living" && (
        <aside className="tmap-diorama-rail" aria-label="2D 活地图改造工坊">
          <section className="tmap-paper-card">
            <div className="tmap-stamp-line">
              <span>{scene.living?.region ?? "2D 活地图改造"}</span>
              <span>
                {scene.width}×{scene.height}
              </span>
            </div>
            <h2 className="tmap-diorama-title">{scene.title}</h2>
            <p className="tmap-diorama-place">
              {scene.living?.place ?? "无损叠层 · 保留原有格线、迷雾与双底图"}
            </p>

            <div className="tmap-living-actions">
              <button
                type="button"
                className={`tmap-season-chip ${activeLiving ? "active" : ""}`}
                onClick={() => {
                  if (scene.living) {
                    store.updateLiving({ enabled: !scene.living.enabled });
                  } else {
                    handleAutoCraftLiving();
                  }
                }}
              >
                {activeLiving ? "已开启改造" : "开启改造"}
              </button>
              <button
                type="button"
                className="tmap-season-chip"
                onClick={handleAutoCraftLiving}
                title="扫描当前底图色彩，自动生成水域涟漪、光源与纸模风格"
              >
                ✦ 智能识别底图
              </button>
            </div>

            <div className="tmap-season-section">
              <div className="tmap-subhead">
                <span>纸模装帧与桌垫</span>
                <span>{livingStyleMeta?.label ?? "纯净暗底"}</span>
              </div>
              <div className="tmap-season-chips">
                {(Object.keys(LIVING_STYLES) as MapLivingStyle[]).map((sid) => {
                  const item = LIVING_STYLES[sid];
                  const selected = (scene.living?.style ?? "none") === sid;
                  return (
                    <button
                      key={sid}
                      type="button"
                      className={`tmap-season-chip ${selected && activeLiving ? "active" : ""}`}
                      onClick={() =>
                        store.updateLiving({
                          enabled: sid !== "none" ? true : Boolean(scene.living?.enabled),
                          style: sid,
                        })
                      }
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="tmap-season-section">
              <div className="tmap-subhead">
                <span>光候与天气</span>
                <button
                  type="button"
                  className="tmap-inline-link"
                  onClick={() =>
                    store.updateLiving({
                      enabled: true,
                      playing: !(scene.living?.playing ?? true),
                    })
                  }
                >
                  {(scene.living?.playing ?? true) ? "动态中 · 暂停" : "已定格 · 播放"}
                </button>
              </div>
              <div className="tmap-season-chips">
                {(Object.keys(LIVING_ATMOSPHERES) as MapLivingAtmosphere[]).map(
                  (aid) => {
                    const item = LIVING_ATMOSPHERES[aid];
                    const selected =
                      activeLiving && scene.living?.atmosphere === aid;
                    return (
                      <button
                        key={aid}
                        type="button"
                        className={`tmap-season-chip ${selected ? "active" : ""}`}
                        onClick={() =>
                          store.updateLiving({ enabled: true, atmosphere: aid })
                        }
                      >
                        {item.label}
                      </button>
                    );
                  },
                )}
              </div>
              <p className="tmap-season-note">
                {scene.living?.note ??
                  livingAtmoMeta?.note ??
                  "开启改造后即可给任意 2D 跑团地图叠加上手绘纸模质感与动态昼夜灯火。"}
              </p>
            </div>
          </section>

          <section className="tmap-paper-card">
            <div className="tmap-subhead">
              <span>火把与街灯光源 ({scene.living?.lights.length ?? 0})</span>
              <button
                type="button"
                className={`tmap-inline-link ${tool === "light-place" ? "active" : ""}`}
                onClick={() => {
                  if (!activeLiving) {
                    store.updateLiving({ enabled: true });
                  }
                  setTool((prev) =>
                    prev === "light-place" ? "select" : "light-place",
                  );
                }}
              >
                {tool === "light-place" ? "✓ 点击地图放灯中" : "＋ 点图放灯"}
              </button>
            </div>
            <div className="tmap-light-list">
              {(scene.living?.lights ?? []).slice(0, 8).map((lt) => (
                <div key={lt.id} className="tmap-light-row">
                  <i
                    className="tmap-legend-swatch"
                    style={{ background: lt.color }}
                  />
                  <span>{lt.label ?? `光源 (${lt.x}, ${lt.y})`}</span>
                  <button
                    type="button"
                    className="tmap-inline-del"
                    title="删除此光源"
                    onClick={() => store.removeLight(lt.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
              {(scene.living?.lights.length ?? 0) === 0 && (
                <small className="tmap-season-note">
                  暂无光源，点击「＋ 点图放灯」并在地图上点击即可安放火把或街灯。
                </small>
              )}
            </div>

            <div className="tmap-living-io">
              <button
                type="button"
                className="tmap-season-chip"
                onClick={handleExportLivingJson}
              >
                导出改造 JSON
              </button>
              <button
                type="button"
                className="tmap-season-chip"
                onClick={() => livingJsonInputRef.current?.click()}
              >
                导入改造 JSON
              </button>
              <input
                ref={livingJsonInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: "none" }}
                onChange={(e) => {
                  void handleImportLivingFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </div>
            {livingJsonNotice && (
              <p className="tmap-season-note">{livingJsonNotice}</p>
            )}
          </section>
        </aside>
      )}

      {/* Left Map Library Drawer (Grouped by Campaign Folder) */}
      {activeLeftPanel === "library" && (
        <aside className="tmap-library" aria-label="战役地图集">
          <div className="tmap-library-head">
            <strong>战役地图集</strong>
            <div className="tmap-library-actions">
              {canInteract && (
                <button
                  type="button"
                  className="tmap-mini-btn primary"
                  onClick={() => setImporting((v) => !v)}
                >
                  ＋ 导入地图
                </button>
              )}
              <button
                type="button"
                className="tmap-mini-btn"
                onClick={() => setLibraryOpen(false)}
              >
                ×
              </button>
            </div>
          </div>

          {importing && (
            <div className="tmap-import-box">
              <label className="tmap-file-row">
                <span>玩家底图（必选，支持超大图自动切片）</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    setPendingPlayerFile(e.target.files?.[0] ?? null)
                  }
                />
              </label>
              <label className="tmap-file-row">
                <span>GM 编号底图（可选，与玩家图同尺寸）</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    setPendingGmFile(e.target.files?.[0] ?? null)
                  }
                />
              </label>
              <label className="tmap-mini-toggle">
                <span>导入后自动进行「活地图」识别改造</span>
                <input
                  type="checkbox"
                  checked={importAutoLiving}
                  onChange={(e) => setImportAutoLiving(e.target.checked)}
                />
              </label>
              <button
                type="button"
                className="tmap-mini-btn primary"
                disabled={!pendingPlayerFile}
                onClick={() => void handleImportSubmit()}
              >
                确认导入并打开
              </button>
            </div>
          )}

          <div className="tmap-folder-list">
            {groupedScenes.map(([folder, list]) => (
              <div key={folder} className="tmap-folder">
                <h4>{folder}</h4>
                {list.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`tmap-scene-item ${s.id === scene.id ? "active" : ""}`}
                    onClick={() => {
                      store.setActiveScene(s.id);
                      setLibraryOpen(false);
                    }}
                  >
                    <div className="tmap-scene-item-top">
                      <strong>{s.title}</strong>
                      <span>{s.systemTag}</span>
                    </div>
                    <small>{s.subtitle}</small>
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="tmap-library-foot">
            <button
              type="button"
              className="tmap-mini-btn"
              onClick={() => store.resetActiveScene()}
            >
              重置当前地图默认状态
            </button>
          </div>
        </aside>
      )}
      </div>

      <div className="tmap-hud-center" aria-hidden="true">
        {isDiorama && dioramaData && (
          <>
            <div className="tmap-sheet-code">
              {dioramaData.code} · {dioramaTelemetry.yawDeg}° / {dioramaTelemetry.pitchDeg}°
            </div>
            <div
              className="tmap-compass"
              title="沙盘指北针（随视角旋转）"
            >
              <svg viewBox="0 0 64 64">
                <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeOpacity="0.32" strokeWidth="1" />
                <g transform={`rotate(${dioramaTelemetry.compassDeg} 32 32)`}>
                  <polygon points="32,8 37,32 32,27 27,32" fill="#b44c37" />
                  <polygon points="32,56 37,32 32,37 27,32" fill="currentColor" fillOpacity="0.45" />
                </g>
                <text x="32" y="12" textAnchor="middle" fontSize="7" fontFamily="ui-monospace,monospace" fill="#b44c37" fontWeight="700">
                  N
                </text>
              </svg>
            </div>
            <div className="tmap-scale-bar">
              <span>{dioramaTelemetry.scaleBarMeters} m</span>
              <i style={{ width: `${dioramaTelemetry.scaleBarPx}px` }} />
            </div>
          </>
        )}
        {!isDiorama && activeLiving && activeLiving.style !== "none" && (
          <div className="tmap-sheet-code">
            {activeLiving.sheetCode ?? "SHEET · LIVING 2D"} ·{" "}
            {livingAtmoMeta?.label ?? "明昼"}
          </div>
        )}
      </div>

      <div className="tmap-hud-right">

      {/* Contextual Grid Calibration Popover (G) */}
      {activeRightPanel === "grid" && (
        <aside
          className="tmap-inspector"
          aria-label="网格对齐设置"
          onPointerDown={() => onFocusRightPanel?.()}
        >
          <div className="tmap-inspector-head">
            <strong>网格对齐与比例尺</strong>
            <button
              type="button"
              className="tmap-mini-btn"
              onClick={() => setTool("select")}
            >
              完成
            </button>
          </div>
          <p className="tmap-note-tip">
            可直接拖动地图中央的金色 4×4 校准框平移偏移，拖动右下角手柄缩放格宽。
          </p>
          <label className="tmap-field">
            <span>网格类型</span>
            <select
              value={scene.grid.type}
              onChange={(e) => {
                const nextType = e.target.value as MapGridType;
                store.updateGrid({
                  type: nextType,
                  measurement: isHexGrid(nextType) ? "hex" : "chebyshev",
                });
              }}
            >
              <option value="none">无网格（大地图自由测距）</option>
              <option value="square">方格 (Square)</option>
              <option value="hex-even-r">六边形 · 偶行错位 (Hex Even-R / Lancer)</option>
              <option value="hex-odd-r">六边形 · 奇行错位 (Hex Odd-R)</option>
            </select>
          </label>
          {scene.grid.type !== "none" && (
            <>
              <div className="tmap-field-row">
                <label className="tmap-field">
                  <span>按横格数反算</span>
                  <input
                    type="number"
                    min={4}
                    max={120}
                    value={estimatedCols}
                    onChange={(e) => {
                      const cols = Math.max(4, Number(e.target.value) || 15);
                      store.updateGrid({
                        sizePx: Math.round((scene.width / cols) * 100) / 100,
                      });
                    }}
                  />
                </label>
                <label className="tmap-field">
                  <span>单格像素 (px)</span>
                  <input
                    type="number"
                    step={0.5}
                    min={12}
                    max={400}
                    value={Math.round(scene.grid.sizePx * 100) / 100}
                    onChange={(e) =>
                      store.updateGrid({
                        sizePx: Math.max(12, Number(e.target.value) || 60),
                      })
                    }
                  />
                </label>
              </div>
              <div className="tmap-field-row">
                <label className="tmap-field">
                  <span>X 偏移</span>
                  <input
                    type="number"
                    step={1}
                    value={scene.grid.offsetX}
                    onChange={(e) =>
                      store.updateGrid({ offsetX: Number(e.target.value) || 0 })
                    }
                  />
                </label>
                <label className="tmap-field">
                  <span>Y 偏移</span>
                  <input
                    type="number"
                    step={1}
                    value={scene.grid.offsetY}
                    onChange={(e) =>
                      store.updateGrid({ offsetY: Number(e.target.value) || 0 })
                    }
                  />
                </label>
              </div>
            </>
          )}
          <div className="tmap-field-row">
            <label className="tmap-field">
              <span>单格数值</span>
              <input
                type="number"
                step={1}
                min={0.5}
                value={scene.grid.unitPerCell}
                onChange={(e) =>
                  store.updateGrid({
                    unitPerCell: Math.max(0.1, Number(e.target.value) || 1),
                  })
                }
              />
            </label>
            <label className="tmap-field">
              <span>单位</span>
              <input
                value={scene.grid.unitLabel}
                onChange={(e) => store.updateGrid({ unitLabel: e.target.value })}
              />
            </label>
          </div>
          {scene.grid.type === "square" && (
            <label className="tmap-field">
              <span>方格对角线测距规则</span>
              <select
                value={scene.grid.measurement}
                onChange={(e) =>
                  store.updateGrid({
                    measurement: e.target.value as GridMeasurement,
                  })
                }
              >
                <option value="chebyshev">D&D 5e 默认 (1-1-1)</option>
                <option value="alternating">PF / 5e 可选 (1-2-1-2 交替)</option>
                <option value="euclidean">直线欧氏距离</option>
              </select>
            </label>
          )}
          <label className="tmap-field">
            <span>叠加网格透明度 ({Math.round(scene.grid.opacity * 100)}%)</span>
            <input
              type="range"
              min={0}
              max={0.75}
              step={0.02}
              value={scene.grid.opacity}
              onChange={(e) =>
                store.updateGrid({ opacity: Number(e.target.value) })
              }
            />
          </label>
        </aside>
      )}

      {/* Right Persistent Clue-Board Bridge Drawer */}
      {activeRightPanel === "clues" && (
        <aside
          className="tmap-clue-rail"
          aria-label="可见线索与地图图钉"
          onPointerDown={() => onFocusRightPanel?.()}
        >
          <div className="tmap-clue-head">
            <div>
              <strong>房间线索 ({activeNotes.length})</strong>
              <small>
                {canInteract && !isDiorama
                  ? "拖拽到地图插钉 · 点击已插钉项定位"
                  : "点击定位图钉或跳回档案阅读"}
              </small>
            </div>
            {canInteract && onCreateNote && (
              <button
                type="button"
                className={`tmap-mini-btn ${creatingClue ? "active" : "primary"}`}
                onClick={() => {
                  setCreatingClue((v) => !v);
                  setClueNotice(null);
                }}
              >
                {creatingClue ? "取消" : "+ 新线索"}
              </button>
            )}
          </div>

          {creatingClue && canInteract && onCreateNote && (
            <form
              className="tmap-clue-create"
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateClueAndPin();
              }}
            >
              <input
                value={newClueTitle}
                onChange={(e) => setNewClueTitle(e.target.value)}
                placeholder="新线索标题（写入线索板并插钉）"
                maxLength={80}
                required
              />
              <textarea
                value={newClueBody}
                onChange={(e) => setNewClueBody(e.target.value)}
                placeholder="补充正文说明（可选）…"
                rows={2}
                maxLength={600}
              />
              {isGm && (
                <label className="tmap-check">
                  <input
                    type="checkbox"
                    checked={newCluePinHidden}
                    onChange={(e) => setNewCluePinHidden(e.target.checked)}
                  />
                  <span>图钉仅 GM 可见（私有伏笔）</span>
                </label>
              )}
              <button
                type="submit"
                className="tmap-mini-btn primary"
                disabled={savingClue || !newClueTitle.trim()}
              >
                {savingClue ? "写入中…" : "新建并插到地图中心"}
              </button>
            </form>
          )}

          <input
            type="search"
            className="tmap-clue-search"
            value={clueQuery}
            onChange={(e) => setClueQuery(e.target.value)}
            placeholder="筛选可见线索…"
            aria-label="筛选可见线索"
          />

          {clueNotice && (
            <p className="tmap-clue-notice" role="status">
              {clueNotice}
            </p>
          )}

          <div className="tmap-clue-list">
            {filteredClues.length === 0 ? (
              <p className="tmap-clue-empty">
                {clueQuery.trim() ? "无匹配线索" : "暂无活跃线索"}
              </p>
            ) : (
              filteredClues.map((note) => {
                const pins = visibleScenePinsByNote.get(note.id) ?? [];
                const hasPin = pins.length > 0;
                const isSelectedPin = pins.some((p) => selectedIds.includes(p.id));
                return (
                  <div
                    key={note.id}
                    className={`tmap-clue-item ${hasPin ? "pinned" : ""} ${isSelectedPin ? "selected" : ""}`}
                    draggable={canInteract && !isDiorama}
                    onDragStart={(e) => {
                      if (!canInteract || isDiorama) return;
                      e.dataTransfer.setData("application/x-veilboard-note", note.id);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                  >
                    <button
                      type="button"
                      className="tmap-clue-main"
                      onClick={() => {
                        if (hasPin) focusPinnedNote(note.id);
                        else onOpenNote(note.id);
                      }}
                      title={
                        hasPin
                          ? `定位到地图图钉（共 ${pins.length} 枚）`
                          : "打开阅读这份线索"
                      }
                    >
                      <span className="tmap-clue-title-row">
                        <strong>{note.title || "(无标题)"}</strong>
                        <code className="tmap-clue-id">
                          #{formatShortNoteId(note.id)}
                        </code>
                      </span>
                      <span className="tmap-clue-meta">
                        {hasPin ? `📍 已标 ${pins.length} 处` : "未在本地图标注"}
                      </span>
                    </button>
                    <div className="tmap-clue-btns">
                      {canInteract && (
                        <button
                          type="button"
                          className="tmap-mini-btn"
                          title="在当前视口中心为该线索放置图钉"
                          onClick={() => placeNotePinAt(note)}
                        >
                          +钉
                        </button>
                      )}
                      <button
                        type="button"
                        className="tmap-mini-btn"
                        title="跳回线索板阅读该档案"
                        onClick={() => onOpenNote(note.id)}
                      >
                        ↗
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Contextual Selection Inspector (Token / Pin / Drawing) */}
      {activeRightPanel === "inspector" && selectedItem && (
        <aside
          className="tmap-inspector"
          aria-label="选中对象属性"
          onPointerDown={() => onFocusRightPanel?.()}
        >
          {selectedItem.kind === "token" && (
            <>
              <div className="tmap-inspector-head">
                <i
                  className="tmap-dot"
                  style={{ background: selectedItem.color }}
                />
                <input
                  className="tmap-inline-title"
                  value={selectedItem.label}
                  onChange={(e) =>
                    store.updateItem(
                      selectedItem.id,
                      { label: e.target.value },
                      false,
                    )
                  }
                />
                <button
                  type="button"
                  className="tmap-mini-btn danger"
                  onClick={() => {
                    store.removeItems([selectedItem.id]);
                    setSelectedIds([]);
                  }}
                >
                  删除
                </button>
              </div>

              <div className="tmap-field-row">
                <label className="tmap-field">
                  <span>体型 (Size)</span>
                  <select
                    value={selectedItem.size}
                    onChange={(e) =>
                      store.updateItem(selectedItem.id, {
                        size: Number(e.target.value),
                      })
                    }
                  >
                    <option value={0.5}>Size 1/2</option>
                    <option value={1}>Size 1</option>
                    <option value={2}>Size 2 (多格)</option>
                    <option value={3}>Size 3 (巨型)</option>
                  </select>
                </label>
                <label className="tmap-field">
                  <span>生命值 (HP)</span>
                  <div className="tmap-hp-row">
                    <button
                      type="button"
                      className="tmap-mini-btn"
                      onClick={() =>
                        store.updateItem(selectedItem.id, {
                          hp: Math.max(0, (selectedItem.hp ?? 10) - 2),
                          maxHp: selectedItem.maxHp ?? 10,
                        })
                      }
                    >
                      -2
                    </button>
                    <span>
                      {selectedItem.hp ?? "-"} / {selectedItem.maxHp ?? "-"}
                    </span>
                    <button
                      type="button"
                      className="tmap-mini-btn"
                      onClick={() =>
                        store.updateItem(selectedItem.id, {
                          hp: Math.min(
                            selectedItem.maxHp ?? 20,
                            (selectedItem.hp ?? 10) + 2,
                          ),
                          maxHp: selectedItem.maxHp ?? 20,
                        })
                      }
                    >
                      +2
                    </button>
                  </div>
                </label>
              </div>

              <div className="tmap-chip-row">
                {QUICK_CONDITIONS.map((cond) => {
                  const has = selectedItem.conditions?.includes(cond);
                  return (
                    <button
                      key={cond}
                      type="button"
                      className={`tmap-chip ${has ? "active" : ""}`}
                      onClick={() => {
                        const prev = selectedItem.conditions ?? [];
                        const next = has
                          ? prev.filter((c) => c !== cond)
                          : [...prev, cond];
                        store.updateItem(selectedItem.id, { conditions: next });
                      }}
                    >
                      {cond}
                    </button>
                  );
                })}
              </div>

              <label className="tmap-field">
                <span>关联线索板便签</span>
                <div className="tmap-link-row">
                  <select
                    value={selectedItem.noteId ?? ""}
                    onChange={(e) =>
                      store.updateItem(selectedItem.id, {
                        noteId: e.target.value || undefined,
                      })
                    }
                  >
                    <option value="">未关联</option>
                    {activeNotes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                  </select>
                  {selectedItem.noteId && (
                    <button
                      type="button"
                      className="tmap-mini-btn primary"
                      onClick={() => onOpenNote(selectedItem.noteId!)}
                    >
                      查看 ↗
                    </button>
                  )}
                </div>
              </label>

              {isGm && (
                <label className="tmap-check">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedItem.hidden)}
                    onChange={(e) =>
                      store.updateItem(selectedItem.id, {
                        hidden: e.target.checked,
                      })
                    }
                  />
                  <span>仅 GM 可见（隐藏伏兵）</span>
                </label>
              )}
            </>
          )}

          {selectedItem.kind === "pin" && (
            <>
              <div className="tmap-inspector-head">
                <i
                  className="tmap-dot"
                  style={{ background: selectedItem.color }}
                />
                <input
                  className="tmap-inline-title"
                  value={selectedItem.label}
                  onChange={(e) =>
                    store.updateItem(
                      selectedItem.id,
                      { label: e.target.value },
                      false,
                    )
                  }
                />
                <button
                  type="button"
                  className="tmap-mini-btn danger"
                  onClick={() => {
                    store.removeItems([selectedItem.id]);
                    setSelectedIds([]);
                  }}
                >
                  删除
                </button>
              </div>
              <label className="tmap-field">
                <span>跳转子地图（双击图钉直达）</span>
                <div className="tmap-link-row">
                  <select
                    value={selectedItem.targetMapId ?? ""}
                    onChange={(e) =>
                      store.updateItem(selectedItem.id, {
                        targetMapId: e.target.value || undefined,
                      })
                    }
                  >
                    <option value="">无跳转</option>
                    {snap.scenes
                      .filter((s) => s.id !== scene.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                  </select>
                  {selectedItem.targetMapId && (
                    <button
                      type="button"
                      className="tmap-mini-btn primary"
                      onClick={() => {
                        store.setActiveScene(selectedItem.targetMapId!);
                        setSelectedIds([]);
                      }}
                    >
                      进入 ↗
                    </button>
                  )}
                </div>
              </label>
              <label className="tmap-field">
                <span>关联线索板便签</span>
                <div className="tmap-link-row">
                  <select
                    value={selectedItem.noteId ?? ""}
                    onChange={(e) =>
                      store.updateItem(selectedItem.id, {
                        noteId: e.target.value || undefined,
                      })
                    }
                  >
                    <option value="">未关联</option>
                    {activeNotes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                  </select>
                  {selectedItem.noteId && activeNoteMap.has(selectedItem.noteId) && (
                    <button
                      type="button"
                      className="tmap-mini-btn primary"
                      onClick={() => onOpenNote(selectedItem.noteId!)}
                    >
                      查看 ↗
                    </button>
                  )}
                </div>
              </label>
              {isGm && (
                <label className="tmap-check">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedItem.hidden)}
                    onChange={(e) =>
                      store.updateItem(selectedItem.id, {
                        hidden: e.target.checked,
                      })
                    }
                  />
                  <span>仅 GM 可见（私有伏笔）</span>
                </label>
              )}
            </>
          )}

          {selectedItem.kind === "drawing" && (
            <div className="tmap-inspector-head">
              <strong>{selectedItem.label || "地图标注 / 范围模板"}</strong>
              <button
                type="button"
                className="tmap-mini-btn danger"
                onClick={() => {
                  store.removeItems([selectedItem.id]);
                  setSelectedIds([]);
                }}
              >
                删除
              </button>
            </div>
          )}
        </aside>
      )}
      </div>
      </div>

      <div className="tmap-hud-bottom">
      {/* Bottom Left Status / Live Ruler */}
      <div className={`tmap-status ${rulerText ? "has-ruler" : ""}`}>
        {rulerText ? (
          <strong>{rulerText}</strong>
        ) : isDiorama ? (
          <span>拖动旋转 · 右键平移 · 双击图钉跳转</span>
        ) : (
          <span>
            滚轮缩放 · 空格/右键平移 · Shift+右键信号 · 双击图钉跳转
          </span>
        )}
      </div>

      <div className="tmap-hud-bottom-center">

      {/* Contextual Sub-toolbar above Bottom Dock (Draw / AoE / Fog / Add Token) */}
      {!isDiorama && (isDrawGroup || isAoeGroup || isFogGroup) && (
        <div className="tmap-subbar">
          {isDrawGroup && (
            <>
              <button
                type="button"
                className={`tmap-tool ${tool === "draw-freehand" ? "active" : ""}`}
                onClick={() => setTool("draw-freehand")}
              >
                自由笔
              </button>
              <button
                type="button"
                className={`tmap-tool ${tool === "draw-rect" ? "active" : ""}`}
                onClick={() => setTool("draw-rect")}
              >
                矩形
              </button>
              <button
                type="button"
                className={`tmap-tool ${tool === "draw-circle" ? "active" : ""}`}
                onClick={() => setTool("draw-circle")}
              >
                圆形
              </button>
              <i className="tmap-sep" />
              <div className="tmap-palette">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={drawColor === c ? "active" : ""}
                    style={{ background: c }}
                    onClick={() => setDrawColor(c)}
                    aria-label={c}
                  />
                ))}
              </div>
            </>
          )}

          {isAoeGroup && (
            <>
              <button
                type="button"
                className={`tmap-tool ${tool === "aoe-blast" ? "active" : ""}`}
                onClick={() => setTool("aoe-blast")}
              >
                爆炸 Blast
              </button>
              <button
                type="button"
                className={`tmap-tool ${tool === "aoe-burst" ? "active" : ""}`}
                onClick={() => setTool("aoe-burst")}
              >
                爆发 Burst
              </button>
              <button
                type="button"
                className={`tmap-tool ${tool === "aoe-cone" ? "active" : ""}`}
                onClick={() => setTool("aoe-cone")}
              >
                锥形 Cone
              </button>
              <button
                type="button"
                className={`tmap-tool ${tool === "aoe-line" ? "active" : ""}`}
                onClick={() => setTool("aoe-line")}
              >
                直线 Line
              </button>
              <i className="tmap-sep" />
              <div className="tmap-palette">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={drawColor === c ? "active" : ""}
                    style={{ background: c }}
                    onClick={() => setDrawColor(c)}
                    aria-label={c}
                  />
                ))}
              </div>
            </>
          )}

          {isFogGroup && isGm && (
            <>
              <button
                type="button"
                className={`tmap-tool ${scene.fogEnabled ? "active" : ""}`}
                onClick={() => store.setFogEnabled(!scene.fogEnabled)}
              >
                {scene.fogEnabled ? "迷雾：已开启" : "迷雾：已关闭"}
              </button>
              <button
                type="button"
                className={`tmap-tool ${tool === "fog-reveal" ? "active" : ""}`}
                onClick={() => setTool("fog-reveal")}
              >
                框选揭开
              </button>
              <button
                type="button"
                className={`tmap-tool ${tool === "fog-cover" ? "active" : ""}`}
                onClick={() => setTool("fog-cover")}
              >
                框选遮盖
              </button>
              <button
                type="button"
                className="tmap-tool"
                onClick={() => store.clearFog()}
              >
                全部重置遮黑
              </button>
            </>
          )}
        </div>
      )}

      {addingToken && (
        <div className="tmap-subbar tmap-add-tok">
          <input
            value={newTokName}
            onChange={(e) => setNewTokName(e.target.value)}
            placeholder="棋子名"
            maxLength={14}
          />
          <select
            value={newTokFaction}
            onChange={(e) => setNewTokFaction(e.target.value as TokenFaction)}
          >
            <option value="player">友方</option>
            <option value="enemy">敌方</option>
            <option value="neutral">中立</option>
            <option value="objective">目标</option>
          </select>
          <select
            value={newTokSize}
            onChange={(e) => setNewTokSize(Number(e.target.value))}
          >
            <option value={0.5}>Size 1/2</option>
            <option value={1}>Size 1</option>
            <option value={2}>Size 2</option>
            <option value={3}>Size 3</option>
          </select>
          <input
            type="number"
            min={0}
            max={999}
            value={newTokHp}
            onChange={(e) => setNewTokHp(Number(e.target.value) || 0)}
            title="生命值 HP"
            style={{ width: 62 }}
          />
          <div className="tmap-palette">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                className={newTokColor === c ? "active" : ""}
                style={{ background: c }}
                onClick={() => setNewTokColor(c)}
                aria-label={c}
              />
            ))}
          </div>
          {isGm && (
            <label className="tmap-check inline">
              <input
                type="checkbox"
                checked={newTokHidden}
                onChange={(e) => setNewTokHidden(e.target.checked)}
              />
              <span>隐藏</span>
            </label>
          )}
          <button
            type="button"
            className="tmap-mini-btn primary"
            onClick={handleAddToken}
          >
            放置
          </button>
        </div>
      )}

      {/* Bottom Center Owlbear-Style Dock */}
      <div className="tmap-dock" role="toolbar" aria-label="战术地图工具栏">
        <button
          type="button"
          className={`tmap-tool ${tool === "select" ? "active" : ""}`}
          onClick={() => setTool("select")}
          title={
            isDiorama
              ? "选择棋子/图钉拖拽，空地拖动可旋转沙盘 (V)"
              : "选择与拖拽移动 (V) · 按住 Alt 临时关闭吸附"
          }
        >
          移动
        </button>
        {isDiorama && (
          <button
            type="button"
            className={`tmap-tool ${tool === "orbit" ? "active" : ""}`}
            onClick={() => setTool("orbit")}
            title="自由旋转微缩沙盘视角 (O)"
          >
            旋转
          </button>
        )}
        <button
          type="button"
          className={`tmap-tool ${tool === "pan" ? "active" : ""}`}
          onClick={() => setTool("pan")}
          title="抓手平移 (H 或按住空格)"
        >
          抓手
        </button>
        <button
          type="button"
          className={`tmap-tool ${tool === "ruler" ? "active" : ""}`}
          onClick={() => setTool("ruler")}
          title="测距尺 (M) · 拖动时右键可加拐点"
        >
          测距
        </button>
        <button
          type="button"
          className={`tmap-tool ${tool === "ping" ? "active" : ""}`}
          onClick={() => setTool("ping")}
          title="标点信号 (P 或 Shift+右键)"
        >
          信号
        </button>

        {canInteract && (
          <>
            <i className="tmap-sep" />
            {!isDiorama && (
              <>
                <button
                  type="button"
                  className={`tmap-tool ${isDrawGroup ? "active" : ""}`}
                  onClick={() => setTool(isDrawGroup ? "select" : "draw-freehand")}
                  title="绘图标记 (D)"
                >
                  绘图
                </button>
                <button
                  type="button"
                  className={`tmap-tool ${isAoeGroup ? "active" : ""}`}
                  onClick={() => setTool(isAoeGroup ? "select" : "aoe-blast")}
                  title="Lancer / D&D 范围模板 (A)"
                >
                  范围
                </button>
                {isGm && (
                  <button
                    type="button"
                    className={`tmap-tool ${isFogGroup ? "active" : ""}`}
                    onClick={() => setTool(isFogGroup ? "select" : "fog-reveal")}
                    title="战争迷雾 (F)"
                  >
                    迷雾
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              className={`tmap-tool ${tool === "pin" ? "active" : ""}`}
              onClick={() => setTool(tool === "pin" ? "select" : "pin")}
              title="放置地标 / 跳转 / 线索关联图钉 (N)"
            >
              图钉
            </button>
            <i className="tmap-sep" />
            <button
              type="button"
              className={`tmap-tool ${addingToken ? "active" : ""}`}
              onClick={() => setAddingToken((v) => !v)}
            >
              ＋ 棋子
            </button>
            <button
              type="button"
              className="tmap-tool"
              disabled={!snap.canUndo}
              onClick={() => store.undo()}
              title="撤销 (Cmd/Ctrl+Z)"
            >
              ↩
            </button>
            <button
              type="button"
              className="tmap-tool"
              disabled={!snap.canRedo}
              onClick={() => store.redo()}
              title="重做 (Cmd/Ctrl+Shift+Z)"
            >
              ↪
            </button>
          </>
        )}

        {isDiorama && dioramaData && (
          <>
            <i className="tmap-sep" />
            <select
              className="tmap-view-select"
              aria-label="微缩沙盘预设镜头"
              value={dioramaCameraId}
              onChange={(e) => {
                setDioramaCameraId(e.target.value);
                dioramaEngineRef.current?.applyCameraPreset(e.target.value);
              }}
            >
              {dioramaData.cameras.map((cam) => (
                <option key={cam.id} value={cam.id}>
                  {cam.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="tmap-tool"
              onClick={() => dioramaEngineRef.current?.rotateBy(-90)}
              title="逆时针旋转 90°"
            >
              ⟲
            </button>
            <button
              type="button"
              className="tmap-tool"
              onClick={() => dioramaEngineRef.current?.rotateBy(90)}
              title="顺时针旋转 90°"
            >
              ⟳
            </button>
            <button
              type="button"
              className={`tmap-tool ${dioramaPlaying ? "active" : ""}`}
              onClick={() => setDioramaPlaying((v) => !v)}
              title={dioramaPlaying ? "暂停水波/行人与天气模拟" : "继续动态模拟"}
            >
              {dioramaPlaying ? "❚❚" : "▶"}
            </button>
          </>
        )}
      </div>
      </div>

      {/* Bottom Right Zoom & Snap Controls */}
      <div className="tmap-zoom-pill">
        {!isDiorama && (
          <button
            type="button"
            className={`tmap-mini-btn ${snapToGrid ? "primary" : ""}`}
            onClick={() => setSnapToGrid((v) => !v)}
            title="拖拽棋子与测距时自动吸附网格（按住 Alt 临时关闭）"
          >
            吸附
          </button>
        )}
        <i className="tmap-sep" />
        <button
          type="button"
          className="tmap-mini-btn"
          onClick={() =>
            isDiorama
              ? dioramaEngineRef.current?.zoomBy(1 / 1.22)
              : engineRef.current?.zoomBy(1 / 1.25)
          }
          aria-label="缩小"
        >
          −
        </button>
        <button
          type="button"
          className="tmap-mini-btn"
          onClick={() =>
            isDiorama
              ? dioramaEngineRef.current?.resetCamera()
              : engineRef.current?.fitToScreen()
          }
          title="适应全图 (R)"
        >
          {zoomPct}%
        </button>
        <button
          type="button"
          className="tmap-mini-btn"
          onClick={() =>
            isDiorama
              ? dioramaEngineRef.current?.zoomBy(1.22)
              : engineRef.current?.zoomBy(1.25)
          }
          aria-label="放大"
        >
          ＋
        </button>
      </div>
      </div>
      </div>
    </div>
  );
}
