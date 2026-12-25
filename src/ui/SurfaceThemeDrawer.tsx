import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import {
  DEFAULT_SURFACE_THEME,
  PHYSICAL_MATERIAL_IDS,
  PHYSICAL_THEME_PRESETS,
  SURFACE_MATERIALS,
  TERMINAL_FRAME_MATERIAL_IDS,
  TERMINAL_THEME_PRESETS,
  TERMINAL_TRAY_MATERIAL_IDS,
  loadSavedWorldTheme,
  resolveSurfaceTheme,
} from "../scene/surfacePresets.js";
import {
  DEFAULT_CRT_PREFS,
  loadCrtPrefs,
  saveCrtPrefs,
  subscribeCrtPrefs,
} from "../scene/crtPrefs.js";
import {
  DEFAULT_LIGHTING_STATE,
  GOBO_PATTERNS,
  LIGHTING_PRESETS,
  kelvinToKeyHex,
  normalizeAzimuth,
} from "../scene/lightingPresets.js";
import {
  PHYSICAL_CLOCK_PRESETS,
  normalizePhysicalOverridePreset,
} from "../scene/physicalClockFx";
import {
  DEFAULT_NOTE_SCALE,
  NOTE_SCALE_PRESETS,
  matchNoteScalePreset,
  normalizeNoteScale,
} from "../scene/noteScalePrefs.js";
import {
  CURTAIN_FABRIC_PRESETS,
  loadCurtainFabricId,
  saveCurtainFabricId,
  subscribeCurtainFabric,
} from "../scene/TheaterCurtains3D.js";
import type {
  GoboPattern,
  LightingState,
  Member,
  RoomSurfaceMode,
  SurfaceTheme,
} from "../domain/types";
import type { IndentRect } from "./PaperDialog";
import { TrayOverlay } from "./TrayOverlay";

const PHYSICAL_MATERIAL_OPTIONS = PHYSICAL_MATERIAL_IDS.map(
  (id) => (SURFACE_MATERIALS as Record<string, any>)[id],
).filter(Boolean);
const TERMINAL_FRAME_OPTIONS = TERMINAL_FRAME_MATERIAL_IDS.map(
  (id) => (SURFACE_MATERIALS as Record<string, any>)[id],
).filter(Boolean);
const TERMINAL_TRAY_OPTIONS = TERMINAL_TRAY_MATERIAL_IDS.map(
  (id) => (SURFACE_MATERIALS as Record<string, any>)[id],
).filter(Boolean);
const CURTAIN_FABRIC_OPTIONS = Object.values(CURTAIN_FABRIC_PRESETS) as Array<{
  id: string;
  label: string;
  swatches: readonly string[];
}>;

export type SurfaceDrawerTab = "surface" | "lighting";

const MIN_ELEVATION = 24;
const MAX_ELEVATION = 78;

function LightDomeCompass({
  azimuth,
  elevation,
  warmth,
  onChange,
}: {
  azimuth: number;
  elevation: number;
  warmth: number;
  onChange: (azimuth: number, elevation: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  const cx = 64;
  const cy = 64;
  const outerR = 52;

  // Map elevation (MAX -> center, MIN -> outer ring) and azimuth (0=top, +90=right)
  const normR =
    (MAX_ELEVATION - Math.max(MIN_ELEVATION, Math.min(MAX_ELEVATION, elevation))) /
    (MAX_ELEVATION - MIN_ELEVATION);
  const azRad = (azimuth * Math.PI) / 180;
  const handleX = cx + Math.sin(azRad) * normR * outerR;
  const handleY = cy - Math.cos(azRad) * normR * outerR;
  // Shadow points opposite the light source through the center
  const shadowX = cx - Math.sin(azRad) * Math.min(1, normR * 0.72 + 0.14) * outerR;
  const shadowY = cy + Math.cos(azRad) * Math.min(1, normR * 0.72 + 0.14) * outerR;
  const keyHex = kelvinToKeyHex(warmth);

  const updateFromClient = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = ((clientX - rect.left) / Math.max(rect.width, 1)) * 128 - cx;
    const py = ((clientY - rect.top) / Math.max(rect.height, 1)) * 128 - cy;
    const dist = Math.hypot(px, py);
    const clampedR = Math.min(outerR, dist) / outerR;
    const nextEl = Math.round(
      MAX_ELEVATION - clampedR * (MAX_ELEVATION - MIN_ELEVATION),
    );
    const nextAz =
      dist > 2.5 ? normalizeAzimuth((Math.atan2(px, -py) * 180) / Math.PI) : azimuth;
    onChange(nextAz, nextEl);
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    e.preventDefault();
    e.stopPropagation();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClient(e.clientX, e.clientY);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    e.preventDefault();
    updateFromClient(e.clientX, e.clientY);
  };

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  return (
    <div className="lighting-compass-wrap">
      <svg
        ref={svgRef}
        className="lighting-compass"
        viewBox="0 0 128 128"
        role="slider"
        aria-label="主光方位与仰角罗盘"
        aria-valuetext={`方位 ${azimuth}度，仰角 ${elevation}度`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {/* Concentric elevation rings */}
        <circle cx={cx} cy={cy} r={outerR} className="compass-ring outer" />
        <circle cx={cx} cy={cy} r={outerR * 0.66} className="compass-ring" />
        <circle cx={cx} cy={cy} r={outerR * 0.33} className="compass-ring" />
        {/* Hairline crosshairs */}
        <line x1={cx} y1={cy - outerR} x2={cx} y2={cy + outerR} className="compass-axis" />
        <line x1={cx - outerR} y1={cy} x2={cx + outerR} y2={cy} className="compass-axis" />
        {/* Cast shadow direction ray */}
        <line
          x1={handleX}
          y1={handleY}
          x2={shadowX}
          y2={shadowY}
          className="compass-ray"
        />
        {/* Tabletop center marker */}
        <circle cx={cx} cy={cy} r={2.2} className="compass-center" />
        {/* Key light handle */}
        <circle
          cx={handleX}
          cy={handleY}
          r={10}
          fill={keyHex}
          opacity={0.28}
          pointerEvents="none"
        />
        <circle
          cx={handleX}
          cy={handleY}
          r={5.5}
          fill={keyHex}
          className="compass-handle"
        />
      </svg>
      <div className="lighting-compass-readout">
        <span>方位 {azimuth}°</span>
        <span>仰角 {elevation}°</span>
      </div>
    </div>
  );
}

export function SurfaceThemeDrawer({
  campaignId,
  theme,
  lighting,
  noteScale = DEFAULT_NOTE_SCALE,
  initialTab = "surface",
  onTabChange,
  onChange,
  onChangeLighting,
  onChangeNoteScale,
  onClose,
  indentRect = null,
  exiting = false,
  role,
  roomSurfaceMode,
  onChangeRoomSurfaceMode,
}: {
  campaignId?: string;
  theme: SurfaceTheme;
  lighting: LightingState;
  noteScale?: number;
  initialTab?: SurfaceDrawerTab;
  onTabChange?: (next: SurfaceDrawerTab) => void;
  onChange: (next: SurfaceTheme) => void;
  onChangeLighting: (next: LightingState, immediate?: boolean) => void;
  onChangeNoteScale?: (next: number) => Promise<void> | void;
  onClose: () => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
  role?: Member["role"];
  roomSurfaceMode?: RoomSurfaceMode;
  onChangeRoomSurfaceMode?: (
    mode: RoomSurfaceMode,
    preferredTheme?: SurfaceTheme,
  ) => Promise<void> | void;
}) {
  const [tab, setTab] = useState<SurfaceDrawerTab>(initialTab);
  const [pendingRoomMode, setPendingRoomMode] = useState<{
    targetWorld: "physical" | "terminal";
    targetRoomMode: RoomSurfaceMode;
  } | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [savingNoteScale, setSavingNoteScale] = useState(false);
  const [noteScaleError, setNoteScaleError] = useState("");
  const crtPrefs = useSyncExternalStore(
    subscribeCrtPrefs,
    loadCrtPrefs,
    () => DEFAULT_CRT_PREFS,
  );
  const curtainFabricId = useSyncExternalStore(
    subscribeCurtainFabric,
    loadCurtainFabricId,
    () => "velour_velvet",
  );
  const resolvedTheme = resolveSurfaceTheme(theme);
  const worldId = resolvedTheme.worldId as "physical" | "terminal";
  const isTerminalShell = resolvedTheme.shellKind === "terminal2d";
  const canSwitchRoomSurfaceMode = !roomSurfaceMode || role === "gm";
  const canChangeNoteScale = role === "gm" && Boolean(onChangeNoteScale);
  const visibleWorlds: Array<"physical" | "terminal"> =
    !roomSurfaceMode || canSwitchRoomSurfaceMode
      ? ["physical", "terminal"]
      : roomSurfaceMode === "terminal"
        ? ["terminal"]
        : ["physical"];
  const lastWorldThemeRef = useRef<Record<"physical" | "terminal", SurfaceTheme>>({
    physical: loadSavedWorldTheme("physical", campaignId) ?? { ...DEFAULT_SURFACE_THEME },
    terminal: loadSavedWorldTheme("terminal", campaignId),
  });
  useEffect(() => {
    lastWorldThemeRef.current = {
      physical: loadSavedWorldTheme("physical", campaignId) ?? { ...DEFAULT_SURFACE_THEME },
      terminal: loadSavedWorldTheme("terminal", campaignId),
    };
  }, [campaignId]);
  useEffect(() => {
    lastWorldThemeRef.current[worldId] = {
      presetId: resolvedTheme.presetId,
      framePreset: resolvedTheme.frameId,
      trayPreset: resolvedTheme.trayId,
    };
  }, [worldId, resolvedTheme.presetId, resolvedTheme.frameId, resolvedTheme.trayId]);
  const switchThemeWorld = (targetWorld: "physical" | "terminal") => {
    if (targetWorld === worldId) return;
    const targetRoomMode: RoomSurfaceMode =
      targetWorld === "terminal" ? "terminal" : "physical";
    if (roomSurfaceMode && targetRoomMode !== roomSurfaceMode) {
      if (!canSwitchRoomSurfaceMode) return;
      setSwitchError("");
      setPendingRoomMode({ targetWorld, targetRoomMode });
      return;
    }
    setPendingRoomMode(null);
    setSwitchError("");
    const nextTheme = { ...loadSavedWorldTheme(targetWorld, campaignId) };
    onChange(nextTheme);
  };
  const confirmRoomSurfaceModeSwitch = async () => {
    if (!pendingRoomMode || switchingMode) return;
    const { targetWorld, targetRoomMode } = pendingRoomMode;
    const nextTheme = { ...loadSavedWorldTheme(targetWorld, campaignId) };
    setSwitchingMode(true);
    setSwitchError("");
    try {
      if (onChangeRoomSurfaceMode) {
        await onChangeRoomSurfaceMode(targetRoomMode, nextTheme);
      } else {
        onChange(nextTheme);
      }
      setPendingRoomMode(null);
    } catch (cause) {
      setSwitchError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSwitchingMode(false);
    }
  };
  const visiblePresets =
    worldId === "terminal"
      ? TERMINAL_THEME_PRESETS
      : PHYSICAL_THEME_PRESETS;
  const frameOptions =
    worldId === "terminal"
      ? TERMINAL_FRAME_OPTIONS
      : PHYSICAL_MATERIAL_OPTIONS;
  const trayOptions =
    worldId === "terminal"
      ? TERMINAL_TRAY_OPTIONS
      : PHYSICAL_MATERIAL_OPTIONS;
  useEffect(() => {
    setTab(isTerminalShell ? "surface" : initialTab);
  }, [initialTab, isTerminalShell]);
  const selectTab = (next: SurfaceDrawerTab) => {
    if (isTerminalShell && next === "lighting") return;
    setTab(next);
    onTabChange?.(next);
  };
  const effectiveTab: SurfaceDrawerTab = isTerminalShell ? "surface" : tab;

  const patchLighting = (
    patch: Partial<LightingState>,
    immediate = true,
  ) => {
    onChangeLighting(
      {
        ...lighting,
        presetId: "custom",
        ...patch,
      },
      immediate,
    );
  };

  const selectPattern = (pattern: GoboPattern) => {
    const nextPatch: Partial<LightingState> = { goboPattern: pattern };
    if (pattern === "none") {
      nextPatch.goboOpacity = 0;
    } else {
      if (lighting.goboOpacity < 0.08) {
        nextPatch.goboOpacity = pattern === "lamp" ? 0.82 : 0.74;
      }
      if (pattern === "flora" && lighting.goboSway < 0.05) {
        nextPatch.goboSway = 0.43;
      }
      if (pattern !== "flora") {
        nextPatch.goboSway = 0;
      }
    }
    patchLighting(nextPatch, false);
  };

  const isFlora = lighting.goboPattern === "flora";
  const hasGobo = lighting.goboPattern !== "none";
  const activePhysicalCrisisPreset = normalizePhysicalOverridePreset(
    crtPrefs.physicalPreset,
  );
  const normalizedNoteScale = normalizeNoteScale(noteScale);
  const activeNoteScalePreset = matchNoteScalePreset(normalizedNoteScale);
  const handleSelectNoteScale = async (nextScale: number) => {
    if (!canChangeNoteScale || !onChangeNoteScale || savingNoteScale) return;
    const normalized = normalizeNoteScale(nextScale);
    if (Math.abs(normalized - normalizedNoteScale) < 0.005) return;
    setSavingNoteScale(true);
    setNoteScaleError("");
    try {
      await onChangeNoteScale(normalized);
    } catch (cause) {
      setNoteScaleError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSavingNoteScale(false);
    }
  };

  const headerTabs = isTerminalShell ? undefined : (
    <div className="tray-tabs" role="tablist" aria-label="台面与光影">
      <button
        type="button"
        role="tab"
        aria-selected={effectiveTab === "surface"}
        className={`tray-tab ${effectiveTab === "surface" ? "active" : ""}`}
        onClick={() => selectTab("surface")}
      >
        台面材质
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={effectiveTab === "lighting"}
        className={`tray-tab ${effectiveTab === "lighting" ? "active" : ""}`}
        onClick={() => selectTab("lighting")}
      >
        光影氛围
      </button>
    </div>
  );

  return (
    <TrayOverlay
      menu="surface"
      title={
        isTerminalShell
          ? resolvedTheme.copy.surfaceMenuTitle
          : effectiveTab === "surface"
            ? resolvedTheme.copy.surfaceMenuTitle
            : "光影氛围"
      }
      headerContent={headerTabs}
      onClose={onClose}
      indentRect={indentRect}
      exiting={exiting}
    >
      {effectiveTab === "surface" ? (
        <>
          <div
            className="surface-world-switch"
            role="group"
            aria-label="主题体系切换"
            style={{
              gridTemplateColumns: `repeat(${visibleWorlds.length}, minmax(0, 1fr))`,
            }}
          >
            {visibleWorlds.includes("physical") && (
              <button
                type="button"
                className={`surface-world-btn ${worldId === "physical" ? "active" : ""}`}
                aria-pressed={worldId === "physical"}
                disabled={switchingMode}
                onClick={() => switchThemeWorld("physical")}
              >
                <strong>物理桌面</strong>
                <small>木 / 布 / 皮 / 实体纸卡</small>
              </button>
            )}
            {visibleWorlds.includes("terminal") && (
              <button
                type="button"
                className={`surface-world-btn ${worldId === "terminal" ? "active" : ""}`}
                aria-pressed={worldId === "terminal"}
                disabled={switchingMode}
                onClick={() => switchThemeWorld("terminal")}
              >
                <strong>复古终端</strong>
                <small>复古 OS 桌面 / DOS 命令行</small>
              </button>
            )}
          </div>

          {roomSurfaceMode && !canSwitchRoomSurfaceMode && (
            <p className="surface-world-lock-note">
              {roomSurfaceMode === "terminal"
                ? "当前房间已锁定为复古 2D 终端模式（仅 GM 可切换台面体系）；你可自由调节个人荧光屏配色与机箱外框。"
                : "当前房间已锁定为真实 3D 台面模式（仅 GM 可切换至终端）；你可自由调节个人物理桌面材质与光影氛围。"}
            </p>
          )}

          {pendingRoomMode && (
            <div className="surface-mode-confirm" role="alertdialog" aria-label="确认切换全房台面模式">
              <p>
                即将把全房台面模式切换为
                {pendingRoomMode.targetRoomMode === "terminal"
                  ? "「复古 2D 终端」"
                  : "「真实 3D 台面」"}
                ，所有在线成员将立即同步切换。3D 幕布地图与 2D 工程蓝图相互独立存储，不会互相转换。
              </p>
              {switchError && <p className="tray-auth-error">{switchError}</p>}
              <div className="surface-mode-confirm-actions">
                <button
                  type="button"
                  className="tray-ghost-btn"
                  disabled={switchingMode}
                  onClick={() => {
                    setPendingRoomMode(null);
                    setSwitchError("");
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="tray-chip"
                  aria-pressed="true"
                  disabled={switchingMode}
                  onClick={() => void confirmRoomSurfaceModeSwitch()}
                >
                  {switchingMode ? "切换中…" : "确认全房切换"}
                </button>
              </div>
            </div>
          )}

          <div className="surface-floating-list">
            {visiblePresets.map((preset) => {
              const active =
                resolvedTheme.frameId === preset.frameId &&
                resolvedTheme.trayId === preset.trayId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`surface-floating-row ${active ? "active" : ""}`}
                  aria-pressed={active}
                  onClick={() =>
                    onChange({
                      presetId: preset.id,
                      framePreset: preset.frameId,
                      trayPreset: preset.trayId,
                    })
                  }
                >
                  <span className="surface-swatches" aria-hidden="true">
                    <i style={{ background: preset.swatches[0] }} />
                    <i style={{ background: preset.swatches[1] }} />
                  </span>
                  <span className="surface-floating-meta">
                    <strong>{preset.label}</strong>
                    <small>{preset.subtitle}</small>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="surface-floating-mix">
            <label>
              <span>{isTerminalShell ? "机箱外框" : "外框材质"}</span>
              <select
                value={resolvedTheme.frameId}
                onChange={(e) =>
                  onChange({
                    ...theme,
                    presetId: "custom",
                    framePreset: e.target.value,
                    trayPreset: resolvedTheme.trayId,
                  })
                }
              >
                {frameOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{isTerminalShell ? "荧光屏幕" : "内槽材质"}</span>
              <select
                value={resolvedTheme.trayId}
                onChange={(e) =>
                  onChange({
                    ...theme,
                    presetId: "custom",
                    framePreset: resolvedTheme.frameId,
                    trayPreset: e.target.value,
                  })
                }
              >
                {trayOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!isTerminalShell && (
            <div className="surface-note-scale-row">
              <div className="surface-note-scale-head">
                <span>小剧场 3D 幕布织物</span>
                <em>
                  {CURTAIN_FABRIC_OPTIONS.find((f) => f.id === curtainFabricId)
                    ?.label ?? "酒红丝绒"}
                </em>
              </div>
              <div
                className="surface-note-scale-presets"
                role="group"
                aria-label="小剧场 3D 幕布织物材质"
              >
                {CURTAIN_FABRIC_OPTIONS.map((fabric) => (
                  <button
                    key={fabric.id}
                    type="button"
                    className="tray-chip"
                    aria-pressed={curtainFabricId === fabric.id}
                    onClick={() => saveCurtainFabricId(fabric.id)}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        display: "inline-block",
                        width: 9,
                        height: 9,
                        marginRight: 6,
                        verticalAlign: "-1px",
                        borderRadius: "50%",
                        background: `linear-gradient(135deg, ${fabric.swatches[0]}, ${fabric.swatches[1]})`,
                        border: "1px solid rgba(255,255,255,0.3)",
                      }}
                    />
                    {fabric.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {onChangeNoteScale && (
            <div className="surface-note-scale-row">
              <div className="surface-note-scale-head">
                <span>全房便签缩放</span>
                <em>
                  {Math.round(normalizedNoteScale * 100)}%
                  {activeNoteScalePreset ? ` · ${activeNoteScalePreset.hint}` : ""}
                </em>
              </div>
              <div
                className="surface-note-scale-presets"
                role="group"
                aria-label="全房台面便签缩放"
              >
                {NOTE_SCALE_PRESETS.map((preset) => {
                  const active = activeNoteScalePreset?.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className="tray-chip"
                      aria-pressed={active}
                      disabled={!canChangeNoteScale || savingNoteScale}
                      title={
                        canChangeNoteScale
                          ? preset.hint
                          : "仅 GM 可统一调整全房便签缩放"
                      }
                      onClick={() => void handleSelectNoteScale(preset.scale)}
                    >
                      {preset.label} {Math.round(preset.scale * 100)}%
                    </button>
                  );
                })}
              </div>
              {!canChangeNoteScale && (
                <p className="surface-note-scale-note">
                  仅 GM 可统一调整，调整后全房成员同步生效。
                </p>
              )}
              {noteScaleError && (
                <p className="tray-auth-error">{noteScaleError}</p>
              )}
            </div>
          )}

          {isTerminalShell && (
            <div className="crt-prefs-row" role="group" aria-label="终端界面显示">
              <span className="crt-prefs-label">终端视效</span>
              <div className="crt-prefs-actions">
                <button
                  type="button"
                  className="tray-chip"
                  aria-pressed={crtPrefs.glow}
                  onClick={() => saveCrtPrefs({ glow: !crtPrefs.glow })}
                >
                  荧光辉光 · {crtPrefs.glow ? "开" : "关"}
                </button>
                <button
                  type="button"
                  className="tray-chip"
                  aria-pressed={crtPrefs.glitch}
                  title="事件钟逼近满格或触发时的终端脉冲故障艺术效果"
                  onClick={() => saveCrtPrefs({ glitch: !crtPrefs.glitch })}
                >
                  危机故障 · {crtPrefs.glitch ? "开" : "关"}
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="lighting-tab-body">
          {/* 6 Atmosphere Presets */}
          <div className="lighting-preset-grid" role="group" aria-label="氛围预设">
            {LIGHTING_PRESETS.map((preset) => {
              const active = lighting.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`lighting-preset-card ${active ? "active" : ""}`}
                  aria-pressed={active}
                  onClick={() =>
                    onChangeLighting({ ...(preset.state as LightingState) }, false)
                  }
                >
                  <span className="surface-swatches" aria-hidden="true">
                    <i style={{ background: preset.swatches[0] }} />
                    <i style={{ background: preset.swatches[1] }} />
                  </span>
                  <span className="lighting-preset-meta">
                    <strong>{preset.label}</strong>
                    <small>{preset.subtitle}</small>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Dome Light Compass + Tone Sliders */}
          <div className="lighting-stage-row">
            <LightDomeCompass
              azimuth={lighting.azimuth}
              elevation={lighting.elevation}
              warmth={lighting.warmth}
              onChange={(azimuth, elevation) =>
                patchLighting({ azimuth, elevation }, true)
              }
            />
            <div className="lighting-sliders-col">
              <label className="lighting-slider-field">
                <div className="lighting-slider-head">
                  <span>色温</span>
                  <em>{lighting.warmth}K</em>
                </div>
                <input
                  type="range"
                  className="lighting-range warmth"
                  min={2700}
                  max={8200}
                  step={50}
                  value={lighting.warmth}
                  onChange={(e) =>
                    patchLighting({ warmth: Number(e.target.value) }, true)
                  }
                />
              </label>

              <label className="lighting-slider-field">
                <div className="lighting-slider-head">
                  <span>亮度</span>
                  <em>{Math.round(lighting.brightness * 100)}%</em>
                </div>
                <input
                  type="range"
                  className="lighting-range"
                  min={0.55}
                  max={1.45}
                  step={0.01}
                  value={lighting.brightness}
                  onChange={(e) =>
                    patchLighting({ brightness: Number(e.target.value) }, true)
                  }
                />
              </label>

              <label className="lighting-slider-field">
                <div className="lighting-slider-head">
                  <span>明暗反差</span>
                  <em>{Math.round(lighting.contrast * 100)}%</em>
                </div>
                <input
                  type="range"
                  className="lighting-range"
                  min={0.55}
                  max={1.6}
                  step={0.01}
                  value={lighting.contrast}
                  onChange={(e) =>
                    patchLighting({ contrast: Number(e.target.value) }, true)
                  }
                />
              </label>
            </div>
          </div>

          {/* Gobo Projection Pattern & Controls */}
          <div className="lighting-section">
            <div className="lighting-section-head">
              <span>窗影投影</span>
              <small>
                {GOBO_PATTERNS.find((p) => p.id === lighting.goboPattern)?.hint}
              </small>
            </div>
            <div className="lighting-pattern-row" role="group" aria-label="投影图案">
              {GOBO_PATTERNS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="tray-chip"
                  aria-pressed={lighting.goboPattern === item.id}
                  onClick={() => selectPattern(item.id as GoboPattern)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {hasGobo && (
              <div className={`lighting-gobo-sliders ${isFlora ? "cols-3" : "cols-2"}`}>
                <label className="lighting-slider-field">
                  <div className="lighting-slider-head">
                    <span>浓度</span>
                    <em>{Math.round(lighting.goboOpacity * 100)}%</em>
                  </div>
                  <input
                    type="range"
                    className="lighting-range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={lighting.goboOpacity}
                    onChange={(e) =>
                      patchLighting({ goboOpacity: Number(e.target.value) }, true)
                    }
                  />
                </label>

                <label className="lighting-slider-field">
                  <div className="lighting-slider-head">
                    <span>柔化</span>
                    <em>{lighting.goboSoft.toFixed(1)}</em>
                  </div>
                  <input
                    type="range"
                    className="lighting-range"
                    min={0}
                    max={3.6}
                    step={0.05}
                    value={lighting.goboSoft}
                    onChange={(e) =>
                      patchLighting({ goboSoft: Number(e.target.value) }, true)
                    }
                  />
                </label>

                {isFlora && (
                  <label className="lighting-slider-field">
                    <div className="lighting-slider-head">
                      <span>微风</span>
                      <em>{Math.round((lighting.goboSway / 1.2) * 100)}%</em>
                    </div>
                    <input
                      type="range"
                      className="lighting-range"
                      min={0}
                      max={1.2}
                      step={0.02}
                      value={lighting.goboSway}
                      onChange={(e) =>
                        patchLighting({ goboSway: Number(e.target.value) }, true)
                      }
                    />
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Atmosphere Toggles + Reset */}
          <div className="lighting-footer-row">
            <div className="lighting-toggle-group">
              <button
                type="button"
                className="tray-chip"
                aria-pressed={lighting.dustEnabled}
                onClick={() =>
                  patchLighting({ dustEnabled: !lighting.dustEnabled }, true)
                }
              >
                浮尘粒子
              </button>
              <button
                type="button"
                className="tray-chip"
                aria-pressed={lighting.clouds}
                onClick={() => patchLighting({ clouds: !lighting.clouds }, true)}
              >
                云影掠过
              </button>
              <button
                type="button"
                className="tray-chip"
                aria-pressed={crtPrefs.glitch}
                title="控制事件钟逼近满格或触发时的物理与终端危机氛围视效"
                onClick={() => saveCrtPrefs({ glitch: !crtPrefs.glitch })}
              >
                危机视效 · {crtPrefs.glitch ? "开" : "关"}
              </button>
            </div>
            <button
              type="button"
              className="tray-ghost-btn"
              onClick={() =>
                onChangeLighting(
                  { ...(DEFAULT_LIGHTING_STATE as LightingState) },
                  false,
                )
              }
            >
              恢复默认
            </button>
          </div>

          <div className="lighting-section lighting-crisis-section">
            <div className="lighting-section-head">
              <span>事件钟危机氛围</span>
              <small>
                {activePhysicalCrisisPreset === "auto"
                  ? "自动跟随当前重点事件钟预设"
                  : PHYSICAL_CLOCK_PRESETS.find(
                      (p) => p.id === activePhysicalCrisisPreset,
                    )?.subtitle}
              </small>
            </div>
            <div
              className="lighting-crisis-row"
              role="group"
              aria-label="物理事件钟危机氛围预设"
            >
              <button
                type="button"
                className="tray-chip"
                aria-pressed={activePhysicalCrisisPreset === "auto"}
                disabled={!crtPrefs.glitch}
                onClick={() => saveCrtPrefs({ physicalPreset: "auto" })}
              >
                跟随事件钟
              </button>
              {PHYSICAL_CLOCK_PRESETS.map((preset) => {
                const selected = activePhysicalCrisisPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className="tray-chip crisis-preset-chip"
                    aria-pressed={selected}
                    disabled={!crtPrefs.glitch}
                    title={preset.subtitle}
                    onClick={() => saveCrtPrefs({ physicalPreset: preset.id })}
                  >
                    <span className="crisis-preset-dot" aria-hidden="true">
                      <i style={{ background: preset.swatches[0] }} />
                      <i style={{ background: preset.swatches[1] }} />
                    </span>
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </TrayOverlay>
  );
}
