import { useState } from "react";
import type { IndentRect } from "./PaperDialog";
import { TrayOverlay } from "./TrayOverlay";
import { useViewportStage } from "./ViewportStageProvider";
import {
  configureCampaignClockValue,
  materializeCampaignClock,
  CAMPAIGN_CLOCK_MIN_MS,
  CAMPAIGN_CLOCK_MAX_MS,
} from "../features/campaign/domain/campaignClock";
import { useClockText } from "./useClockText";
import { errorText, type BoardStore } from "../domain/boardStore";
import {
  PHYSICAL_CLOCK_PRESETS,
  getPhysicalPresetMeta,
  normalizePhysicalPreset,
  type PhysicalClockPresetId,
} from "../scene/physicalClockFx";

import type { ActiveFloorClockInfo } from "../features/terminal-os/TerminalDesktop";

export function ClockDialog({
  store,
  role,
  editingLocked = false,
  eventClocks = [],
  activeFloorClockKey = null,
  canEditNoteId,
  onStepEventClock,
  onChangeEventClockAtmosphere,
  onToggleEventClockBackdrop,
  onOpenClockNote,
  onClose,
  indentRect = null,
  exiting = false,
}: {
  store: BoardStore;
  role: string;
  editingLocked?: boolean;
  eventClocks?: ActiveFloorClockInfo[];
  activeFloorClockKey?: string | null;
  canEditNoteId?: (noteId: string) => boolean;
  onStepEventClock?: (noteId: string, capId: string, delta: number) => void;
  onChangeEventClockAtmosphere?: (
    noteId: string,
    capId: string,
    atmosphere: PhysicalClockPresetId,
  ) => void;
  onToggleEventClockBackdrop?: (noteId: string, capId: string) => void;
  onOpenClockNote?: (noteId: string) => void;
  onClose: () => void;
  indentRect?: IndentRect | null;
  exiting?: boolean;
}) {
  const { isMobileUi } = useViewportStage();
  const [clock, setClock] = useState(
      materializeCampaignClock(store.getSnapshot().clock),
    ),
    [error, setError] = useState("");
  const text = useClockText(clock);
  const canEditCampaignClock = role === "gm" && !editingLocked;
  const canEditEventClock = (noteId: string) =>
    !editingLocked && (canEditNoteId ? canEditNoteId(noteId) : false);

  const eventClocksSection = (
    <div className="tray-event-clocks">
      <div className="tray-event-clocks-head">
        <span>活跃事件钟 ({eventClocks.length})</span>
      </div>
      {eventClocks.length === 0 ? (
        <p className="tray-inline-status">当前桌面暂无活跃事件钟。</p>
      ) : (
        <div className="tray-event-clocks-list">
          {eventClocks.map((item) => {
            const editable = canEditEventClock(item.noteId);
            const isActive = activeFloorClockKey === item.key;
            const pct = Math.round((item.value / Math.max(1, item.segments)) * 100);
            const presetId = normalizePhysicalPreset(item.atmosphere);
            const presetMeta = getPhysicalPresetMeta(presetId);
            const nextPreset =
              PHYSICAL_CLOCK_PRESETS[
                (PHYSICAL_CLOCK_PRESETS.findIndex((p) => p.id === presetId) + 1) %
                  PHYSICAL_CLOCK_PRESETS.length
              ];
            return (
              <div
                key={item.key}
                className={`tray-event-clock-row ${isActive ? "primary" : ""} ${item.value >= item.segments ? "full" : ""}`}
              >
                <div className="tray-event-clock-main">
                  <button
                    type="button"
                    className="tray-event-clock-title"
                    onClick={() => onOpenClockNote?.(item.noteId)}
                    title={`打开来源档案「${item.noteTitle}」`}
                  >
                    <strong>{item.name}</strong>
                    <small>{item.noteTitle}</small>
                  </button>
                  <div className="tray-event-clock-progress" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  {item.consequence && (
                    <p className="tray-event-clock-note">{item.consequence}</p>
                  )}
                </div>
                <div className="tray-event-clock-actions">
                  <code className="tray-event-clock-val">
                    {item.value}/{item.segments}
                  </code>
                  {!isMobileUi && item.glitch !== false && (
                    <button
                      type="button"
                      className="tray-chip tray-clock-preset-chip"
                      disabled={!editable || !onChangeEventClockAtmosphere}
                      title={
                        editable
                          ? `物理氛围：${presetMeta.label}（点击切换为「${nextPreset.label}」）`
                          : `物理氛围：${presetMeta.label}`
                      }
                      onClick={() =>
                        onChangeEventClockAtmosphere?.(
                          item.noteId,
                          item.capId,
                          nextPreset.id,
                        )
                      }
                    >
                      {presetMeta.shortLabel}
                    </button>
                  )}
                  {editable && onStepEventClock && (
                    <span className="tray-event-clock-steppers">
                      <button
                        type="button"
                        className="tray-chip"
                        aria-label={`回退 ${item.name}`}
                        disabled={item.value <= 0}
                        onClick={() =>
                          onStepEventClock(item.noteId, item.capId, -1)
                        }
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="tray-chip"
                        aria-label={`推进 ${item.name}`}
                        disabled={item.value >= item.segments}
                        onClick={() =>
                          onStepEventClock(item.noteId, item.capId, 1)
                        }
                      >
                        ＋
                      </button>
                    </span>
                  )}
                  {!editingLocked && onToggleEventClockBackdrop && (
                    <button
                      type="button"
                      className="tray-chip"
                      aria-pressed={isActive}
                      title={isActive ? "取消设为重点事件钟" : "设为重点事件钟"}
                      onClick={() =>
                        onToggleEventClockBackdrop(item.noteId, item.capId)
                      }
                    >
                      {isActive ? "重点" : "置顶"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <TrayOverlay
      menu="clock"
      title={isMobileUi ? "事件钟与战役时间" : "战役时钟"}
      onClose={onClose}
      indentRect={indentRect}
      exiting={exiting}
    >
      <p className="tray-clock-display">{text}</p>
      {isMobileUi && eventClocksSection}
      {(!isMobileUi || canEditCampaignClock) && (
        <>
      <div className="tray-pill-row">
        <button
          type="button"
          className="tray-chip"
          disabled={!canEditCampaignClock}
          onClick={() =>
            setClock({
              ...materializeCampaignClock(clock),
              running: !clock.running,
            })
          }
        >
          {clock.running ? "暂停" : "播放"}
        </button>
        {[
          ["15m", 900000],
          ["1h", 3600000],
          ["1d", 86400000],
        ].map(([name, ms]) => (
          <button
            type="button"
            className="tray-chip"
            key={name}
            disabled={!canEditCampaignClock}
            onClick={() =>
              setClock(
                configureCampaignClockValue(
                  clock,
                  Math.min(
                    CAMPAIGN_CLOCK_MAX_MS,
                    Math.max(
                      clock.mode === "clock" ? CAMPAIGN_CLOCK_MIN_MS : 0,
                      materializeCampaignClock(clock).valueMs +
                        Number(ms) * (clock.mode === "countdown" ? -1 : 1),
                    ),
                  ),
                ),
              )
            }
          >
            {clock.mode === "countdown" ? "−" : "＋"}
            {name}
          </button>
        ))}
      </div>
      <label className="tray-form-field">
        <span>模式</span>
        <select
          aria-label="模式"
          disabled={!canEditCampaignClock}
          value={clock.mode}
          onChange={(e) =>
            setClock({
              ...clock,
              mode: e.target.value as any,
              valueMs: e.target.value === "clock" ? Date.now() : 0,
              initialValueMs: 0,
              referenceAt: new Date().toISOString(),
            })
          }
        >
          <option value="clock">战役历法</option>
          <option value="countdown">倒计时</option>
          <option value="stopwatch">正计时</option>
        </select>
      </label>
      {clock.mode === "clock" ? (
        <div className="tray-form-pair">
          <label className="tray-form-field">
            <span>纪元</span>
            <input
              value={clock.era}
              maxLength={2}
              readOnly={!canEditCampaignClock}
              onChange={(e) =>
                setClock({ ...clock, era: e.target.value.toUpperCase() })
              }
            />
          </label>
          <label className="tray-form-field">
            <span>日期时间</span>
            <input
              type="datetime-local"
              readOnly={!canEditCampaignClock}
              value={localDate(clock.valueMs)}
              onChange={(e) => {
                const value = new Date(e.target.value).getTime();
                if (Number.isFinite(value))
                  setClock(configureCampaignClockValue(clock, value));
              }}
            />
          </label>
        </div>
      ) : (
        <label className="tray-form-field">
          <span>时长（分钟）</span>
          <input
            type="number"
            min={0}
            readOnly={!canEditCampaignClock}
            value={clock.valueMs / 60_000}
            onChange={(e) =>
              setClock(
                configureCampaignClockValue(
                  clock,
                  Math.max(0, Number(e.target.value)) * 60_000,
                ),
              )
            }
          />
        </label>
      )}
      {error && (
        <p role="alert" className="tray-inline-error">
          {error}
        </p>
      )}
      {canEditCampaignClock && (
        <div className="tray-overlay-footer">
          <button
            type="button"
            className="tray-primary-btn"
            onClick={async () => {
              try {
                await store.clock(clock);
                onClose();
              } catch (cause) {
                setError(errorText(cause));
              }
            }}
          >
            保存时钟
          </button>
        </div>
      )}
        </>
      )}
      {!isMobileUi && eventClocks.length > 0 && eventClocksSection}
    </TrayOverlay>
  );
}

function localDate(ms: number) {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}
