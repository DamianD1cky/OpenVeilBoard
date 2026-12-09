# 参与贡献 (Contributing to OpenVeilBoard)

感谢你对 **OpenVeilBoard** 的兴趣！无论是修复 Bug、优化 WebGPU 渲染性能、改进交互体验，还是补充文档与测试，我们都非常欢迎。

## 开发环境准备

1. 确保本地已安装 **Node.js >= 22.12**（可使用 `.nvmrc` 切换版本）。
2. Fork 仓库并克隆到本地：
   ```bash
   git clone https://github.com/<your-username>/OpenVeilBoard.git
   cd OpenVeilBoard
   npm ci
   ```
3. （推荐）启用仓库内置的 Gitleaks 密钥防泄漏 Git 钩子：
   ```bash
   git config core.hooksPath .githooks
   ```
   > macOS 可通过 `brew install gitleaks` 安装 Gitleaks。
4. 启动开发服务器并使用零后端演示模式调试：
   ```bash
   npm run dev
   # 打开 http://127.0.0.1:5188/?demo=1
   ```

## 提交规范与检查清单

提交 Pull Request 前，请确认：

- [ ] **类型检查通过**：`npm run check`
- [ ] **单元测试通过**：`npm test`
- [ ] **生产构建通过**：`npm run build`
- [ ] 如涉及 3D 渲染、交互或 UI 改动，建议运行 `npm run check:browser` 并在 PR 中附上变更前后截图或录屏
- [ ] 如涉及数据库表结构、RLS 或 RPC 变更，请在 `supabase/migrations/` 下新增独立的增量迁移文件，不要修改历史迁移，并补充对应权限测试
- [ ] 不要提交任何 `.env.local`、密钥文件或私有配置（CI 会自动执行 Gitleaks 全历史扫描）

## 提交信息风格

建议使用简洁的 [Conventional Commits](https://www.conventionalcommits.org/) 风格，例如：

- `feat(board): add multi-clock toggle on note card`
- `fix(wiggle): stabilize bone simulation on 120Hz displays`
- `docs(readme): update Supabase deployment steps`
- `style(editor): refine silkscreen drawer spacing`

## 反馈问题与功能建议

- 发现 Bug 请使用 [Bug Report](./.github/ISSUE_TEMPLATE/bug_report.md) 模板，附带浏览器版本、是否启用 WebGPU、复现步骤与控制台报错。
- 提出新想法请使用 [Feature Request](./.github/ISSUE_TEMPLATE/feature_request.md) 模板。

## 协议说明

向本仓库提交的代码贡献，默认表示你同意以仓库根目录的 [MIT License](./LICENSE) 许可你的贡献内容。
