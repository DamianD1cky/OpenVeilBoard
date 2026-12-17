import {
  getRedeemErrorMessage,
  redeemStagingAccessCode,
} from "../features/access/data/stagingAccessCodes";
import { useState } from "react";
import { useViewportStage } from "./ViewportStageProvider";

export function AccessGate({
  checking = false,
  onUnlocked,
}: {
  checking?: boolean;
  onUnlocked: () => void;
}) {
  const { isMobileUi } = useViewportStage();
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (busy || checking) return;
    setBusy(true);
    setError("");
    const result = await redeemStagingAccessCode(passcode);
    setBusy(false);
    if (!result.valid) {
      setError(getRedeemErrorMessage(result.reason));
      return;
    }
    onUnlocked();
  }

  return (
    <section className="access-gate-overlay" aria-label="内部测试访问验证">
      <div className="access-gate-card">
        <header className="tray-brand">
          <h1 className="tray-brand-title">VEILBOARD</h1>
          <p className="tray-brand-sub">内部测试环境 · ACCESS GATE</p>
        </header>
        {checking ? (
          <div className="tray-loading" role="status">
            正在校验内测访问权限…
          </div>
        ) : (
          <form
            className="tray-auth-form"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSubmit();
            }}
          >
            <label className="tray-field">
              <span>内测访问码</span>
              <input
                name="passcode"
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus={!isMobileUi}
                required
                value={passcode}
                onChange={(event) => {
                  setPasscode(event.target.value);
                  if (error) setError("");
                }}
                placeholder="输入访问码，如 VB-XXXX-XXXX"
              />
            </label>
            {error && (
              <p className="tray-auth-error" role="alert">
                {error}
              </p>
            )}
            <div className="tray-auth-actions">
              <button
                className="tray-submit-btn"
                type="submit"
                disabled={busy}
              >
                {busy ? "验证中…" : "验证并进入"}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
