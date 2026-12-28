import { useEffect, useState, type CSSProperties } from "react";
import {
  archiveCampaign,
  getActiveCampaigns,
  getGmAccess,
  getOwnJoinRequest,
  createCampaign,
  joinCampaign,
  cancelCampaignJoin,
  signOut,
} from "../features/access/data/campaignAccess";
import { getSiteAdminAccess } from "../features/access/data/siteAdministration";
import type {
  ActiveCampaignAccess,
  AppSession,
  GmAccess,
  CampaignJoinRequest,
} from "../features/access/domain/types";
import {
  MAX_ACTIVE_GM_ROOMS,
  buildLocalDemoUrl,
  getAccessErrorMessage,
} from "../features/access/domain/account";
import type { RoomSurfaceMode } from "../domain/types";
import { trayTopBarCssVars, type IndentRect } from "./PaperDialog";

export function RoomLobby({
  session,
  onEnter,
  allowAuto,
  onAccount,
  canManageStagingCodes = false,
  onOpenStagingCodes,
  indentRect = null,
  obscured = false,
}: {
  session: AppSession;
  onEnter: (room: ActiveCampaignAccess) => void;
  allowAuto: boolean;
  onAccount: () => void;
  canManageStagingCodes?: boolean;
  onOpenStagingCodes?: () => void;
  indentRect?: IndentRect | null;
  obscured?: boolean;
}) {
  const [rooms, setRooms] = useState<ActiveCampaignAccess[]>([]),
    [gm, setGm] = useState<GmAccess | null>(null),
    [pending, setPending] = useState<CampaignJoinRequest | null>(null);
  const [isSiteAdmin, setIsSiteAdmin] = useState(false),
    [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null),
    [archivingId, setArchivingId] = useState<string | null>(null);
  const [tab, setTab] = useState("create"),
    [surfaceMode, setSurfaceMode] = useState<RoomSurfaceMode>("physical"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false);
  const demoUrl = buildLocalDemoUrl();
  const hostedCount = rooms.filter((room) => room.role === "gm").length;
  const isGmRevoked = gm?.status === "revoked";
  const quotaReached = !isSiteAdmin && hostedCount >= MAX_ACTIVE_GM_ROOMS;

  async function load(auto = false) {
    try {
      const [list, access, request, admin] = await Promise.all([
        getActiveCampaigns(),
        getGmAccess(),
        getOwnJoinRequest(),
        getSiteAdminAccess().catch(() => false),
      ]);
      setRooms(list);
      setGm(access);
      setPending(request);
      setIsSiteAdmin(admin);
      setLoaded(true);
      if (auto && list.length) {
        const recent = localStorage.getItem(
          `veilboard:last-room:${session.user.id}`,
        );
        onEnter(list.find((r) => r.campaignId === recent) ?? list[0]);
      }
    } catch (cause) {
      setError(getAccessErrorMessage(cause));
      setLoaded(true);
    }
  }

  useEffect(() => {
    let alive = true;
    void load(allowAuto);
    const timer = setInterval(() => {
      if (alive) void load(false);
    }, 15_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    setBusy(true);
    setError("");
    try {
      if (tab === "create") {
        const id = await createCampaign({
          name: String(data.get("name")),
          characterName: String(data.get("characterName")),
          jobTitle: "主持人",
          themePack: "veil",
          surfaceMode,
        });
        const list = await getActiveCampaigns();
        const room = list.find((r) => r.campaignId === id);
        if (room) onEnter(room);
      } else {
        await joinCampaign({
          joinCode: String(data.get("joinCode")),
          characterName: String(data.get("characterName")),
          jobTitle: "调查员",
          profileText: "",
        });
        await load();
      }
    } catch (cause) {
      setError(getAccessErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function handleArchiveRoom(campaignId: string) {
    setArchivingId(campaignId);
    setError("");
    try {
      await archiveCampaign(campaignId);
      setConfirmArchiveId(null);
      await load(false);
    } catch (cause) {
      setError(getAccessErrorMessage(cause));
    } finally {
      setArchivingId(null);
    }
  }

  const stageStyle: CSSProperties = indentRect
    ? ({
        left: `${indentRect.left}px`,
        top: `${indentRect.top}px`,
        width: `${indentRect.width}px`,
        height: `${indentRect.height}px`,
        borderRadius: `${indentRect.radius}px`,
        ...trayTopBarCssVars(indentRect),
      } as CSSProperties)
    : trayTopBarCssVars(null);

  return (
    <section
      className={`tray-auth-stage tray-lobby-stage ${indentRect ? "projected" : ""} ${obscured ? "modal-obscured" : ""}`}
      style={stageStyle}
      aria-label="选择房间"
    >
      <div className="tray-lobby-topbar">
        <span className="tray-lobby-user">
          VEILBOARD · {session.user.displayName}
        </span>
        <div className="tray-lobby-top-actions">
          {canManageStagingCodes && onOpenStagingCodes && (
            <button
              type="button"
              aria-label="生成内测访问码"
              onClick={onOpenStagingCodes}
            >
              内测访问码
            </button>
          )}
          <button type="button" aria-label="账号设置" onClick={onAccount}>
            账号
          </button>
          <button
            type="button"
            onClick={() =>
              void signOut().catch((cause) =>
                setError(getAccessErrorMessage(cause)),
              )
            }
          >
            退出
          </button>
        </div>
      </div>

      <div className="tray-lobby-scroll" aria-hidden={obscured || undefined}>
        <div className="tray-auth-inner tray-lobby-inner">
          <header className="tray-brand tray-brand-compact">
            <h1 className="tray-brand-title">选择台面</h1>
            <p className="tray-brand-sub">
              {rooms.length > 0
                ? `已有 ${rooms.length} 间档案室可供入座`
                : "输入邀请码入座，或主持一间新桌"}
            </p>
          </header>

          {rooms.length > 0 && (
            <div className="tray-room-list">
              {rooms.map((room) => (
                <div key={room.campaignId} className="tray-room-row">
                  <button
                    type="button"
                    className="tray-room-enter"
                    onClick={() => onEnter(room)}
                  >
                    <span>{room.name}</span>
                    <small className="tray-room-meta">
                      <span className={`tray-surface-badge mode-${room.surfaceMode}`}>
                        {room.surfaceMode === "terminal" ? "2D 终端" : "3D 台面"}
                      </span>
                      <span>{room.role.toUpperCase()} →</span>
                    </small>
                  </button>
                  {room.role === "gm" && (
                    <div className="tray-room-archive">
                      {confirmArchiveId === room.campaignId ? (
                        <>
                          <button
                            type="button"
                            className="tray-room-archive-btn danger"
                            disabled={archivingId === room.campaignId}
                            onClick={() => void handleArchiveRoom(room.campaignId)}
                          >
                            {archivingId === room.campaignId ? "归档中…" : "确认归档"}
                          </button>
                          <button
                            type="button"
                            className="tray-room-archive-btn"
                            disabled={archivingId === room.campaignId}
                            onClick={() => setConfirmArchiveId(null)}
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="tray-room-archive-btn"
                          disabled={archivingId !== null}
                          onClick={() => setConfirmArchiveId(room.campaignId)}
                        >
                          归档
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {pending && (
            <div className="tray-join-request">
              <p>
                {pending.campaignName} ·{" "}
                {pending.status === "pending" ? "等待 GM 批准" : "申请未通过"}
              </p>
              {pending.reviewNote && <p>{pending.reviewNote}</p>}
              <div className="tray-inline-actions">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await cancelCampaignJoin(pending.id);
                      await load();
                    } catch (cause) {
                      setError(getAccessErrorMessage(cause));
                    }
                  }}
                >
                  撤回申请
                </button>
                <button type="button" onClick={() => void load()}>
                  刷新
                </button>
              </div>
            </div>
          )}

          <div className="tray-tabs">
            <button
              type="button"
              aria-pressed={tab === "create"}
              onClick={() => {
                setTab("create");
                setError("");
              }}
            >
              创建新桌
            </button>
            <button
              type="button"
              aria-pressed={tab === "join"}
              onClick={() => {
                setTab("join");
                setError("");
              }}
            >
              邀请码加入
            </button>
          </div>

          {tab === "create" && isGmRevoked ? (
            <div className="tray-gm-apply">
              <p>当前账号的建房权限已被管理员停用，请联系站长。</p>
            </div>
          ) : (
            <form
              className="tray-auth-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submit(e.currentTarget);
              }}
            >
              {tab === "create" ? (
                <label className="tray-field">
                  <span>房间名</span>
                  <input
                    name="name"
                    required
                    maxLength={80}
                    placeholder="为这间档案室命名"
                  />
                </label>
              ) : (
                <label className="tray-field">
                  <span>邀请码</span>
                  <input
                    name="joinCode"
                    required
                    autoComplete="off"
                    maxLength={20}
                    placeholder="输入房间邀请码"
                  />
                </label>
              )}
              <label className="tray-field">
                <span>角色名</span>
                <input
                  name="characterName"
                  required
                  defaultValue={session.user.displayName}
                  maxLength={80}
                />
              </label>
              {tab === "create" && (
                <p
                  className={`tray-quota-note ${quotaReached ? "is-full" : ""}`}
                  role="status"
                >
                  {isSiteAdmin
                    ? `站长账号 · 当前已主持 ${hostedCount} 间活跃房间（不限额）`
                    : quotaReached
                      ? `已主持 ${hostedCount} / ${MAX_ACTIVE_GM_ROOMS} 间活跃房间 · 已达上限，请先归档旧房间后再创建`
                      : `无需审核，注册即可建房 · 已主持 ${hostedCount} / ${MAX_ACTIVE_GM_ROOMS} 间活跃房间`}
                </p>
              )}
              {tab === "create" && (
                <div className="tray-field">
                  <span>台面模式（全桌锁定）</span>
                  <div
                    className="tray-surface-picker"
                    role="radiogroup"
                    aria-label="选择房间台面模式"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={surfaceMode === "physical"}
                      className={`tray-surface-option ${surfaceMode === "physical" ? "active" : ""}`}
                      onClick={() => setSurfaceMode("physical")}
                    >
                      <strong>真实 3D 台面</strong>
                      <small>实体桌板 / 幕布地图 / 黑漫风格</small>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={surfaceMode === "terminal"}
                      className={`tray-surface-option ${surfaceMode === "terminal" ? "active" : ""}`}
                      onClick={() => setSurfaceMode("terminal")}
                    >
                      <strong>复古 2D 终端</strong>
                      <small>CRT OS / DOS 命令行 / 工程蓝图</small>
                    </button>
                  </div>
                </div>
              )}
              <div className="tray-auth-actions">
                <button
                  className="tray-submit-btn"
                  disabled={busy || !loaded || (tab === "create" && quotaReached)}
                >
                  {busy ? "处理中…" : tab === "create" ? "创建新桌" : "申请加入"}
                </button>
              </div>
            </form>
          )}

          {error && (
            <p className="tray-auth-error" role="alert">
              {error}
            </p>
          )}

          <div className="tray-demo-entry">
            <div className="tray-auth-divider" aria-hidden="true">
              <span>想先独自体验台面</span>
            </div>
            <a
              className="tray-demo-card compact"
              href={demoUrl}
              aria-label="进入单机试玩"
            >
              <span className="tray-demo-card-top">
                <strong className="tray-demo-title">单机试玩 · 本地沙盒</strong>
                <span className="tray-demo-arrow" aria-hidden="true">
                  →
                </span>
              </span>
              <small className="tray-demo-desc">
                不占用房间配额，随时自由体验全部桌面功能
              </small>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
