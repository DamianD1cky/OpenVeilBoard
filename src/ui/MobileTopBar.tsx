import { useEffect, useState } from "react";
import type { InteractionPolicy } from "../domain/interactionPolicy";
import type { ViewportOrientation } from "../lib/mobile/deviceEnvironment";
import type { SafeAreaInsets } from "./ViewportStageProvider";
import { exportSanitizedDiagnosticsJson } from "../lib/diagnosticsRegistry";
import { useDismissStackEntry } from "./dismissStack";

export type MobileRealtimeIndicator =
  | "connected"
  | "reconnecting"
  | "degraded"
  | "demo";

export interface MobileTopBarProps {
  roomName: string;
  orientation: ViewportOrientation;
  stageWidth: number;
  safeAreaInsets: SafeAreaInsets;
  policy: InteractionPolicy;
  realtimeStatus: MobileRealtimeIndicator;
  activeOverlay: "clock" | "music" | "dice" | "surface" | "search" | null;
  archiveActive: boolean;
  sceneReady: boolean;
  demo: boolean;
  debugMode: boolean;
  onPullRingTap: () => void;
  onRoomMenu: () => void;
  onOpenSheets: () => void;
  onOpenDice: () => void;
  onOpenClock: () => void;
  onOpenSearch: () => void;
  onCreateNote: () => void;
  onToggleTemporaryUnlock: () => void;
  onResetView: () => void;
  onOpenAccount: () => void;
  onSwitchRoom: () => void;
  onSwitchToDesktopUi: () => void;
  onTriggerDebugDeviceLost?: () => void;
}

async function copyDiagnosticsText(): Promise<boolean> {
  const text = exportSanitizedDiagnosticsJson();
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  return false;
}

export function MobileTopBar({
  roomName,
  orientation,
  stageWidth,
  safeAreaInsets,
  policy,
  realtimeStatus,
  activeOverlay,
  archiveActive,
  sceneReady,
  demo,
  debugMode,
  onPullRingTap,
  onRoomMenu,
  onOpenSheets,
  onOpenDice,
  onOpenClock,
  onOpenSearch,
  onCreateNote,
  onToggleTemporaryUnlock,
  onResetView,
  onOpenAccount,
  onSwitchRoom,
  onSwitchToDesktopUi,
  onTriggerDebugDeviceLost,
}: MobileTopBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [diagCopied, setDiagCopied] = useState(false);

  const availableWidth = Math.max(
    280,
    stageWidth - safeAreaInsets.left - safeAreaInsets.right,
  );
  const isPortrait = orientation === "portrait";
  const foldSearchIntoMore = !isPortrait && availableWidth <= 700;

  useDismissStackEntry("mobile-more-drawer", 740, moreOpen, () => {
    setMoreOpen(false);
  });

  useEffect(() => {
    if (activeOverlay || archiveActive) {
      setMoreOpen(false);
    }
  }, [activeOverlay, archiveActive]);

  const statusLabel =
    realtimeStatus === "connected"
      ? "同步正常"
      : realtimeStatus === "reconnecting"
        ? "正在重连"
        : realtimeStatus === "degraded"
          ? "弱网恢复中"
          : "本地演示";

  const handleCopyDiag = async () => {
    const ok = await copyDiagnosticsText();
    if (ok) {
      setDiagCopied(true);
      window.setTimeout(() => setDiagCopied(false), 1800);
    }
  };

  return (
    <>
      <header
        className={`mobile-topbar ${isPortrait ? "is-portrait" : "is-landscape"} ${foldSearchIntoMore ? "is-narrow" : ""}`}
        data-mobile-topbar="true"
      >
        <div className="mobile-topbar-island mobile-topbar-left">
          <button
            type="button"
            className="mobile-room-pill"
            onClick={onRoomMenu}
            aria-label={`房间菜单：${roomName}`}
          >
            <i
              className={`mobile-rt-dot is-${realtimeStatus}`}
              title={statusLabel}
              aria-label={statusLabel}
            />
            <span className="mobile-room-name">{roomName}</span>
          </button>
        </div>

        <div className="mobile-topbar-hollow" aria-hidden="false">
          <button
            type="button"
            className={`mobile-pull-ring-btn ${sceneReady ? "is-3d-backed" : "is-fallback-visual"}`}
            aria-label="打开战术地图"
            data-mobile-pull-ring="true"
            onClick={() => {
              setMoreOpen(false);
              onPullRingTap();
            }}
          >
            <span className="mobile-pull-ring-halo" aria-hidden="true" />
          </button>
        </div>

        <div className="mobile-topbar-island mobile-topbar-right">
          {!isPortrait && (
            <>
              <button
                type="button"
                className={`mobile-action-btn ${archiveActive ? "is-active" : ""}`}
                onClick={onOpenSheets}
              >
                角色卡
              </button>
              <button
                type="button"
                className={`mobile-action-btn ${activeOverlay === "dice" ? "is-active" : ""}`}
                onClick={onOpenDice}
              >
                {policy.canRollDice ? "投骰" : "骰录"}
              </button>
              <button
                type="button"
                className={`mobile-action-btn ${activeOverlay === "clock" ? "is-active" : ""}`}
                onClick={onOpenClock}
              >
                事件钟
              </button>
              {!foldSearchIntoMore && (
                <button
                  type="button"
                  className={`mobile-action-btn ${activeOverlay === "search" ? "is-active" : ""}`}
                  onClick={onOpenSearch}
                >
                  检索
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className={`mobile-action-btn mobile-more-btn ${moreOpen ? "is-active" : ""} ${policy.temporaryUnlock ? "is-unlocked" : ""}`}
            aria-expanded={moreOpen}
            aria-label="更多操作"
            data-mobile-more-btn="true"
            onClick={() => setMoreOpen((prev) => !prev)}
          >
            更多
          </button>
        </div>
      </header>

      {isPortrait && (
        <nav
          className="mobile-bottom-bar"
          aria-label="移动端快捷操作栏"
          data-mobile-bottom-bar="true"
        >
          <button
            type="button"
            className={`mobile-thumb-btn ${archiveActive ? "is-active" : ""}`}
            onClick={onOpenSheets}
          >
            角色卡
          </button>
          <button
            type="button"
            className={`mobile-thumb-btn ${activeOverlay === "dice" ? "is-active" : ""}`}
            onClick={onOpenDice}
          >
            {policy.canRollDice ? "投骰" : "骰录"}
          </button>
          <button
            type="button"
            className={`mobile-thumb-btn ${activeOverlay === "clock" ? "is-active" : ""}`}
            onClick={onOpenClock}
          >
            事件钟
          </button>
          <button
            type="button"
            className={`mobile-thumb-btn ${activeOverlay === "search" ? "is-active" : ""}`}
            onClick={onOpenSearch}
          >
            检索
          </button>
        </nav>
      )}

      {moreOpen && (
        <div
          className="mobile-more-backdrop"
          onPointerDown={() => setMoreOpen(false)}
        >
          <div
            className="mobile-more-sheet"
            role="menu"
            aria-label="更多移动端操作"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="mobile-more-head">
              <span>{roomName}</span>
              <span className="mobile-more-role">
                {policy.effectiveRole === "gm"
                  ? "GM"
                  : policy.effectiveRole === "observer"
                    ? "观察者"
                    : "PL"}
                {policy.temporaryUnlock ? " · 已解锁编辑" : " · 防误触只读"}
              </span>
            </div>

            {foldSearchIntoMore && (
              <button
                type="button"
                role="menuitem"
                className="mobile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenSearch();
                }}
              >
                检索线索
              </button>
            )}

            {policy.canTemporaryUnlock && (
              <button
                type="button"
                role="menuitem"
                className={`mobile-more-item ${policy.temporaryUnlock ? "is-warn" : ""}`}
                data-mobile-unlock-toggle="true"
                onClick={() => {
                  onToggleTemporaryUnlock();
                  setMoreOpen(false);
                }}
              >
                {policy.temporaryUnlock
                  ? "锁定编辑（恢复防误触）"
                  : "临时解锁编辑"}
              </button>
            )}

            {policy.canCreateNotes && (
              <button
                type="button"
                role="menuitem"
                className="mobile-more-item"
                data-mobile-create-note="true"
                onClick={() => {
                  setMoreOpen(false);
                  onCreateNote();
                }}
              >
                ＋ 新建便签
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              className="mobile-more-item"
              onClick={() => {
                setMoreOpen(false);
                onResetView();
              }}
            >
              重置视角
            </button>

            {!demo && (
              <button
                type="button"
                role="menuitem"
                className="mobile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenAccount();
                }}
              >
                账号与诊断
              </button>
            )}

            {demo && (
              <button
                type="button"
                role="menuitem"
                className="mobile-more-item"
                onClick={() => void handleCopyDiag()}
              >
                {diagCopied ? "已复制脱敏诊断 JSON" : "复制脱敏诊断 JSON"}
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              className="mobile-more-item"
              onClick={() => {
                setMoreOpen(false);
                onSwitchToDesktopUi();
              }}
            >
              切换桌面视图
            </button>

            {!demo && (
              <button
                type="button"
                role="menuitem"
                className="mobile-more-item"
                onClick={() => {
                  setMoreOpen(false);
                  onSwitchRoom();
                }}
              >
                切换房间
              </button>
            )}

            {debugMode && onTriggerDebugDeviceLost && (
              <button
                type="button"
                role="menuitem"
                className="mobile-more-item is-danger"
                data-debug-device-lost="true"
                onClick={() => {
                  setMoreOpen(false);
                  onTriggerDebugDeviceLost();
                }}
              >
                模拟 WebGPU 上下文丢失
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
