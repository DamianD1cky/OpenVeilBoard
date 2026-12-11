import { APP_ENV, IS_STAGING_ENV } from "../lib/appEnv";

export function StagingBadge() {
  if (!IS_STAGING_ENV) return null;
  const label = APP_ENV === "test" ? "TEST · 测试环境" : "STAGING · 内测环境";
  return (
    <div className="staging-env-badge" aria-label={label}>
      <span className="staging-env-dot" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
