import { useState } from "react";
import { exportSanitizedDiagnosticsJson } from "../lib/diagnosticsRegistry";

export interface MobileWebGpuUnsupportedViewProps {
  mode: "unsupported" | "lost";
  roomName?: string;
  lastLostReason?: string | null;
  recovering?: boolean;
  canBackToLobby?: boolean;
  onManualRecover?: () => void;
  onOpenTacticalMap?: () => void;
  onBackToLobby?: () => void;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function MobileWebGpuUnsupportedView({
  mode,
  roomName,
  lastLostReason,
  recovering = false,
  canBackToLobby = true,
  onManualRecover,
  onOpenTacticalMap,
  onBackToLobby,
}: MobileWebGpuUnsupportedViewProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedDiag, setCopiedDiag] = useState(false);

  const handleCopyUrl = async () => {
    const ok = await copyText(window.location.href);
    if (ok) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const handleCopyDiagnostics = async () => {
    const payload = exportSanitizedDiagnosticsJson();
    const ok = await copyText(payload);
    if (ok) {
      setCopiedDiag(true);
      window.setTimeout(() => setCopiedDiag(false), 2000);
    }
  };

  return (
    <section
      className="mobile-webgpu-gate"
      role="region"
      aria-label={mode === "unsupported" ? "需要支持 WebGPU 的浏览器" : "3D 渲染上下文已断开"}
      data-webgpu-gate-mode={mode}
    >
      {mode === "lost" && onOpenTacticalMap && (
        <button
          type="button"
          className="mobile-pull-ring-btn is-fallback-visual mobile-webgpu-pull-ring"
          aria-label="打开战术地图"
          title="点击打开 2D 战术地图"
          onClick={onOpenTacticalMap}
        >
          <span className="mobile-pull-ring-halo" aria-hidden="true" />
        </button>
      )}
      <div className="mobile-webgpu-card">
        <div className="mobile-webgpu-badge">
          {mode === "unsupported" ? "WebGPU 不可用" : "3D 渲染上下文中断"}
        </div>
        {roomName && <p className="mobile-webgpu-room">{roomName}</p>}
        <h1 className="mobile-webgpu-title">
          {mode === "unsupported"
            ? "当前浏览器不支持 3D 真实台面"
            : "3D 台面渲染未能自动恢复"}
        </h1>
        <p className="mobile-webgpu-desc">
          {mode === "unsupported"
            ? "真实 3D 台面需要浏览器支持 WebGPU。建议使用系统自带 Safari（iOS 26+）、Android Chrome 或最新版夸克浏览器打开当前链接；你也可以返回大厅进入 2D 终端房间。"
            : "设备在后台切换或显存紧张时多次回收了 3D 上下文。请点击下方按钮重新建立 3D 台面，或返回房间大厅稍后再试。"}
        </p>
        {mode === "lost" && lastLostReason && (
          <p className="mobile-webgpu-reason">原因：{lastLostReason}</p>
        )}
        {mode === "unsupported" && (
          <ul className="mobile-webgpu-browsers">
            <li>iOS：系统自带 Safari 浏览器</li>
            <li>Android：Chrome 浏览器 / 夸克浏览器</li>
            <li>不建议在微信内置浏览器直接打开</li>
          </ul>
        )}
        <div className="mobile-webgpu-actions">
          {mode === "lost" && onManualRecover && (
            <button
              type="button"
              className="mobile-webgpu-btn primary"
              disabled={recovering}
              onClick={onManualRecover}
            >
              {recovering ? "正在重建 3D 台面…" : "重建 3D 台面"}
            </button>
          )}
          {mode === "lost" && onOpenTacticalMap && (
            <button
              type="button"
              className="mobile-webgpu-btn"
              onClick={onOpenTacticalMap}
            >
              查阅 2D 战术地图
            </button>
          )}
          {mode === "unsupported" && (
            <button
              type="button"
              className="mobile-webgpu-btn primary"
              onClick={() => void handleCopyUrl()}
            >
              {copiedUrl ? "已复制当前链接" : "复制当前链接"}
            </button>
          )}
          <button
            type="button"
            className="mobile-webgpu-btn"
            onClick={() => void handleCopyDiagnostics()}
          >
            {copiedDiag ? "已复制脱敏诊断 JSON" : "复制脱敏诊断 JSON"}
          </button>
          {canBackToLobby && onBackToLobby && (
            <button
              type="button"
              className="mobile-webgpu-btn ghost"
              onClick={onBackToLobby}
            >
              返回房间大厅
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
