# 安全策略 (Security Policy)

## 报告安全漏洞

如果你发现了 OpenVeilBoard 中的安全漏洞（例如权限绕过、RLS 隔离缺陷、保密封条数据泄露、投骰校验绕过或 XSS 等），**请勿直接提交公开 Issue**。

请通过以下任一私密方式联系维护者：

1. **GitHub Security Advisories（推荐）**：在仓库的 **Security → Advisories → Report a vulnerability** 页面提交私密报告。
2. 如无法使用 Advisories，请联系仓库维护者并提供复现步骤、影响范围以及可能的修复建议。

我们会在收到报告后尽快确认、评估并发布修复版本。

## 安全边界说明

- **本机演示模式（`/?demo=1`）**：所有数据仅保存在当前浏览器本地，不包含真实服务端认证与权限隔离，仅用于本地体验与离线预览。
- **联机模式（Supabase）**：
  - 机密便签内容与附件通过私有表与 PostgreSQL RLS 隔离；
  - 多人投骰由 Supabase Edge Function 在服务端校验用户 JWT、房间成员身份并执行加密随机计算。
- **密钥管理**：请勿在前端环境变量中暴露 `SUPABASE_SERVICE_ROLE_KEY` 或任何私有凭据；所有客户端配置仅使用公开的 `VITE_SUPABASE_PUBLISHABLE_KEY`（或 anon key）。
