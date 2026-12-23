import { useCallback, useEffect, useState } from "react";
import {
  createStagingAccessCode,
  listStagingAccessCodes,
  revokeStagingAccessCode,
  type StagingAccessCodeRecord,
} from "../features/access/data/stagingAccessCodes";
import { STAGING_SITE_URL } from "../lib/appEnv";
import { PaperDialog, type IndentRect } from "./PaperDialog";

function resolveCodeStatus(item: StagingAccessCodeRecord): {
  label: string;
  active: boolean;
  tone: "active" | "inactive";
} {
  if (item.revoked_at) {
    return { label: "已作废", active: false, tone: "inactive" };
  }
  if (item.expires_at && new Date(item.expires_at).getTime() <= Date.now()) {
    return { label: "已过期", active: false, tone: "inactive" };
  }
  if (item.max_uses !== null && item.used_count >= item.max_uses) {
    return { label: "已用完", active: false, tone: "inactive" };
  }
  return { label: "可用", active: true, tone: "active" };
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "永不过期";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function StagingAccessCodeDialog({
  onClose,
  indentRect = null,
}: {
  onClose: () => void;
  indentRect?: IndentRect | null;
}) {
  const [codes, setCodes] = useState<StagingAccessCodeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [maxUsesValue, setMaxUsesValue] = useState("1");
  const [expiresHoursValue, setExpiresHoursValue] = useState("168");
  const [latestCode, setLatestCode] = useState<StagingAccessCodeRecord | null>(
    null,
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadCodes = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await listStagingAccessCodes(30);
      setCodes(rows);
    } catch {
      setError("无法读取内测访问码列表，请确认权限或网络状态。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCodes();
  }, [loadCodes]);

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => setCopiedKey(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
    } catch {
      setError(`复制失败，请手动复制：${text}`);
    }
  }

  function buildInviteMessage(code: string) {
    return `VeilBoard 内测地址：${STAGING_SITE_URL}\n内测访问码：${code}`;
  }

  async function handleCreate() {
    setCreating(true);
    setError("");
    try {
      const maxUses = maxUsesValue === "unlimited" ? null : Number(maxUsesValue);
      const expiresHours =
        expiresHoursValue === "never" ? null : Number(expiresHoursValue);
      const created = await createStagingAccessCode({
        note,
        maxUses,
        expiresHours,
      });
      setLatestCode(created);
      setCodes((prev) => [created, ...prev]);
      setNote("");
    } catch {
      setError("生成访问码失败，请稍后重试。");
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(id: string) {
    setRevokingId(id);
    setError("");
    try {
      const updated = await revokeStagingAccessCode(id);
      setCodes((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (latestCode?.id === updated.id) {
        setLatestCode(updated);
      }
    } catch {
      setError("作废访问码失败，请稍后重试。");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <PaperDialog
      title="内测访问码"
      onClose={onClose}
      wide
      page
      indentRect={indentRect}
    >
      <div className="staging-code-panel">
        <p className="staging-code-hint">
          生成后的访问码立即对内测站 <code>{STAGING_SITE_URL}</code> 生效，作废后对方刷新即失效。
        </p>

        <form
          className="staging-code-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handleCreate();
          }}
        >
          <label className="staging-code-field staging-code-field-note">
            <span>备注（可选）</span>
            <input
              type="text"
              maxLength={120}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="例如：给小明 / 第一批内测"
            />
          </label>
          <label className="staging-code-field">
            <span>可用次数</span>
            <select
              value={maxUsesValue}
              onChange={(event) => setMaxUsesValue(event.target.value)}
            >
              <option value="1">1 次（单人专用）</option>
              <option value="3">3 次</option>
              <option value="5">5 次</option>
              <option value="10">10 次</option>
              <option value="unlimited">不限次数</option>
            </select>
          </label>
          <label className="staging-code-field">
            <span>有效期</span>
            <select
              value={expiresHoursValue}
              onChange={(event) => setExpiresHoursValue(event.target.value)}
            >
              <option value="24">24 小时</option>
              <option value="72">3 天</option>
              <option value="168">7 天</option>
              <option value="720">30 天</option>
              <option value="never">永不过期</option>
            </select>
          </label>
          <div className="staging-code-submit-wrap">
            <button
              type="submit"
              className="staging-code-primary-btn"
              disabled={creating}
            >
              {creating ? "生成中…" : "生成访问码"}
            </button>
          </div>
        </form>

        {latestCode && (
          <div className="staging-code-latest" role="status">
            <div className="staging-code-latest-main">
              <span className="staging-code-latest-label">最新生成</span>
              <strong className="staging-code-value">{latestCode.code}</strong>
            </div>
            <div className="staging-code-latest-actions">
              <button
                type="button"
                onClick={() =>
                  void copyText(`latest-code-${latestCode.id}`, latestCode.code)
                }
              >
                {copiedKey === `latest-code-${latestCode.id}`
                  ? "已复制码"
                  : "复制访问码"}
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    `latest-msg-${latestCode.id}`,
                    buildInviteMessage(latestCode.code),
                  )
                }
              >
                {copiedKey === `latest-msg-${latestCode.id}`
                  ? "已复制文案"
                  : "复制邀请文案"}
              </button>
            </div>
          </div>
        )}

        {error && (
          <p className="staging-code-error" role="alert">
            {error}
          </p>
        )}

        <div className="staging-code-list-head">
          <span>最近访问码</span>
          <button
            type="button"
            className="staging-code-refresh-btn"
            onClick={() => void loadCodes()}
            disabled={loading}
          >
            {loading ? "加载中…" : "刷新"}
          </button>
        </div>

        {loading && codes.length === 0 ? (
          <p className="staging-code-empty">正在读取访问码记录…</p>
        ) : codes.length === 0 ? (
          <p className="staging-code-empty">还没有生成过内测访问码。</p>
        ) : (
          <ul className="staging-code-list">
            {codes.map((item) => {
              const status = resolveCodeStatus(item);
              return (
                <li
                  key={item.id}
                  className={`staging-code-item ${status.tone}`}
                >
                  <div className="staging-code-item-top">
                    <code className="staging-code-value">{item.code}</code>
                    <span className={`staging-code-status ${status.tone}`}>
                      {status.label}
                    </span>
                  </div>
                  <div className="staging-code-item-meta">
                    <span>
                      已用 {item.used_count}
                      {item.max_uses !== null ? ` / ${item.max_uses} 次` : " 次（不限）"}
                    </span>
                    <span>
                      {item.expires_at
                        ? `有效期至 ${formatTimestamp(item.expires_at)}`
                        : "永不过期"}
                    </span>
                    {item.note && <span>备注：{item.note}</span>}
                  </div>
                  {status.active && (
                    <div className="staging-code-item-actions">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(`row-code-${item.id}`, item.code)
                        }
                      >
                        {copiedKey === `row-code-${item.id}` ? "已复制" : "复制"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            `row-msg-${item.id}`,
                            buildInviteMessage(item.code),
                          )
                        }
                      >
                        {copiedKey === `row-msg-${item.id}`
                          ? "已复制文案"
                          : "复制文案"}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={revokingId === item.id}
                        onClick={() => void handleRevoke(item.id)}
                      >
                        {revokingId === item.id ? "作废中…" : "作废"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PaperDialog>
  );
}
