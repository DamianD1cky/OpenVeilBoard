# OpenVeilBoard

[English](./README_EN.md) · 简体中文

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12-339933.svg)](https://nodejs.org/)
[![WebGPU](https://img.shields.io/badge/Renderer-Custom%20WebGPU-orange.svg)](#技术架构)
[![React 19](https://img.shields.io/badge/UI-React%2019-61dafb.svg)](https://react.dev/)
[![Supabase](https://img.shields.io/badge/Backend-Supabase-3ecf8e.svg)](https://supabase.com/)

**一间房，一张实体台面。**

OpenVeilBoard 是一款面向跑团（TRPG）、调查叙事与推理解谜的多人协作 3D 物理线索台面。它使用**零 Three.js 依赖的自研 WebGPU 引擎**渲染可交互的实体工作台、骨骼纸卡、物理红线、3D 骰子与动态光影，并在不支持 WebGPU 的环境中自动降级为同一数据源的 2D 台面。

---

## 宣传视频

[![观看 OpenVeilBoard 全功能宣传视频](./promo/promo-cover.jpg)](https://github.com/DamianD1cky/OpenVeilBoard/blob/main/promo/open-veilboard-full-promo.mp4)

[在线观看（GitHub）](https://github.com/DamianD1cky/OpenVeilBoard/blob/main/promo/open-veilboard-full-promo.mp4) · [下载高清 MP4（1080p · 30fps · 1分39秒）](https://raw.githubusercontent.com/DamianD1cky/OpenVeilBoard/main/promo/open-veilboard-full-promo.mp4)

---

## 核心特性

### 实体台面与动态光影（自研 WebGPU 引擎）
- **多材质可定制台面**：内置 5 套主题预设（维多利亚调查局、暗房石膏、复古黄铜皮桌、刑侦实验台、黑金古堡），支持 10 种程序化 PBR 材质在**外框**与**内槽**间自由混搭，界面印漆文字随台面明暗自适应对比度。
- **实时灯光与 Gobo 投影**：内置 6 套氛围光预设（午后树影、深夜台灯、月夜薄雾、阴雨天窗、黄昏百叶、刑侦读图），提供可拖拽主光方位/仰角罗盘、色温（2700K–8200K）、明暗对比、5 种 Gobo 投影（树影、百叶窗、格子窗、台灯罩、无投影）以及浮动尘埃与云影。
- **无 WebGPU 自动降级**：未启用 WebGPU 的浏览器自动回退至同数据源 2D 台面，也可通过 `/?fallback=1` 手动切换。

### 骨骼纸卡、富文本与线索网络
- **四种实体纸张形态**：支持拍立得（`polaroid`）、便签（`note`）、档案（`dossier`）与紧急件（`urgent`），带帧率无关的弹簧骨骼晃动（Wiggle）、悬停抬升、打印落桌与多图附件。
- **所见即所得编辑器与聚焦阅读**：内置基于 Tiptap 的类 Notion Markdown 编辑器，纸面实时渲染富文本样式；支持桌面原地镜头推近阅读（Reader Overlay）与有界缩放平移。
- **实时纸张烧灼效果**：基于 WGSL 着色器的焦痕与燃烧（Burn）状态，便签销毁或烧灼时关联绳索会产生物理回弹。
- **物理关系连线**：点击图钉即可拉线连接便签，内置 8 种常见语义关系预设（仇人、情人、盟友、血亲、债务、嫌疑、秘密、雇佣）与 4 种线材（红绳、麻绳、金线、暗线），带方向标注与静止休眠优化。
- **3D 实体归档**：归档便签自动解绑连线，并在归档视图中以整齐排列的 3D 纸卡形式呈现，支持检索与一键取回空位。

### 跑团工具：物理骰子、事件钟与保密封条
- **3D 物理投骰与服务端校验**：基于 `cannon-es` 模拟 7 种多面骰（d4 / d6 / d8 / d10 / d12 / d20 / d100）及 Fate 骰（dF），支持完整 RPG 骰子公式（取高低、重投、爆炸等）。多人房间由 Supabase Edge Function 使用加密随机源计算结果并广播，各端物理动画独立但最终骰面严格一致；支持微距拍立得定格投骰结果直接成签。
- **模块化便签能力**：
  - **事件钟（Event Clock）**：单张便签支持挂载多组进度钟，卡片表面可直接 `- / +` 推进并一键投影为台面 3D 印漆事件钟。
  - **检定（Dice Action）**：为便签绑定常用检定公式，直接在 3D 卡片表面一键投骰。
  - **保密封条（Secret）**：支持全员 / 仅 GM / 指定成员可见；机密标题、正文、附件与能力数据在数据库层存入私有表隔离，未授权成员仅看到封条占位。
- **台面战役时钟**：印漆风格战役历法、正计时与倒计时。

#### 常用取高 / 取低公式

在投骰面板或便签的「检定」能力中展开「取高 / 取低 · 跑团公式示例」，点击示例填入公式，再投掷或保存到便签。

| 公式 | 含义 |
| --- | --- |
| `2d20kh1` | 投两颗 d20，取最高一颗（优势） |
| `2d20kl1` | 投两颗 d20，取最低一颗（劣势） |
| `3d6kh1` / `3d6kl1` | 投三颗 d6，取最高 / 最低一颗 |
| `4d6kh3` | 投四颗 d6，保留最高三颗求和（常见属性生成） |
| `5d10kl2` | 投五颗 d10，保留最低两颗求和 |
| `2d20kh1+5` | 优势检定结果加 5 |
| `4d6dl1` | 去掉最低一颗，其余求和；等价于 `4d6kh3` |

`khX` / `klX` 表示保留最高 / 最低 X 颗，`dhX` / `dlX` 表示去掉最高 / 最低 X 颗；可组合固定修正。投骰记录中数值后的 `d` 表示该颗被舍弃、不计入总和。这些是通用骰池公式；CoC 奖励骰 / 惩罚骰需要单独处理百分骰十位，并不等同于 `2d100kh1` / `2d100kl1`。

### 白幕地图与快捷网格对齐
- 上传地图后按 `G`，点选原有网格同一横线上的两个交点，默认跨 5 格；放大镜与十字准星辅助精确取点，可修改跨格数即时重算。
- 预览对齐效果后按 `Enter` 或点击「确认」保存，按 `Esc` 或点击「取消」保留原配置；「重新取点」可重试。第一版两点定格支持未旋转的正方形网格。
- 「高级微调」保留格宽、偏移、比例尺及六边形设置；没有印刷网格时填写「横向共几格」快速铺格，所有修改均确认后才保存。

### 多人协作与权限模型
- 基于 Supabase Auth、PostgreSQL RPC 与 Realtime 构建，支持 **GM / Player / Observer** 角色权限、邀请码入房、GM 审批与对象级乐观并发冲突检测。

---

## 快速开始

### 环境要求
- **Node.js** `>= 22.12`（项目提供 `.nvmrc`）
- 现代桌面或移动浏览器（推荐使用支持 WebGPU 的 Chrome / Edge 获取完整 3D 体验；其他浏览器自动降级至 2D）

### 1. 安装并体验本机演示模式（零后端）

无需注册账号或配置数据库，即可完整体验 3D 台面、材质灯光、编辑器、红线与投骰：

```bash
git clone https://github.com/DamianD1cky/OpenVeilBoard.git
cd OpenVeilBoard
npm ci
npm run dev
```

启动后在浏览器访问：

| 入口 | 地址 | 说明 |
|---|---|---|
| 本机演示（推荐初体验） | `http://127.0.0.1:5188/?demo=1` | 无需 Supabase，所有数据保存在浏览器 `localStorage` |
| 强制 2D 模式演示 | `http://127.0.0.1:5188/?demo=1&fallback=1` | 预览无 WebGPU 环境下的 2D 降级台面 |
| 正常联机入口 | `http://127.0.0.1:5188/` | 读取 `.env.local` 中的 Supabase 配置进行登录与多人同步 |

> 演示入口不会创建云账号，也不替代服务端的登录与房间权限校验。

### 2. 配置完整多人后端（Supabase）

1. 复制环境变量模板并填入你的 Supabase 项目配置：

```bash
cp .env.example .env.local
```

编辑 `.env.local`：

```dotenv
VITE_BACKEND=supabase
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<your-supabase-anon-or-publishable-key>
VITE_GM_ACCOUNT_DOMAIN=gm.local
```

2. 应用数据库迁移（位于 `supabase/migrations/`）：
   - 全新 Supabase 项目可使用 Supabase CLI 执行 `npx supabase db push`。
   - 从已有旧版表结构增量升级时，可使用内置安全迁移脚本：
     ```bash
     npm run supabase:push:dry   # 预检待执行迁移
     npm run supabase:push       # 带事务与咨询锁执行增量迁移
     ```
3. 部署 Edge Functions（`supabase/functions/roll-dice` 等），并按需配置 `DICE_ALLOWED_ORIGINS` 环境变量。
4. 本地开发时，Vite 会自动将 `/api/veilboard/dice` 代理至目标 Supabase 项目的 `/functions/v1/roll-dice` 并透传用户 JWT。

---

## 技术架构

| 层级 | 目录 / 入口 | 职责 |
|---|---|---|
| 自研 WebGPU 引擎 | `src/engine/` | 渲染器、场景图、数学库、几何体、PMREM 环境贴图、WGSL 管线与后处理 |
| 实体台面场景 | `src/scene/CounterScene.js` | 台面 PBR 材质与灯光预设、Gobo 投影、骨骼纸卡、绳索、3D 归档槽、印漆时钟、Cannon 3D 骰子 |
| 领域内核 | `src/domain/boardStore.ts` | 对象级乐观写入、顺序保存、冲突检测、便签能力注册、关系预设与归档状态管理 |
| 数据适配层 | `src/data/` | Supabase RPC / Realtime 仓库，以及同接口的本机演示仓库（`localRepository.ts`） |
| 功能模块 | `src/features/` | 账号与房间访问控制、RPG 骰子公式与程序化几何、骨骼纸卡与烧灼、物理绳索、战役时钟、空间音效 |
| React 浮层 UI | `src/ui/` | 印漆风登录与房间大厅、Tiptap 检视编辑器、原地阅读器、灯光/材质抽屉、归档视图与 2D 降级台面 |
| 后端与迁移 | `supabase/` | PostgreSQL 表结构、RLS 安全策略、RPC 函数与 Deno Edge Functions |

---

## 常用脚本与验证

```bash
npm run dev            # 启动本地开发服务器 (127.0.0.1:5188)
npm run check          # TypeScript 类型检查 (tsc --noEmit)
npm test               # 运行领域、灯光预设与数据库权限单元测试
npm run build          # 类型检查 + Vite 生产构建
npm run preview        # 预览生产构建产物
npm run check:browser  # 启动本机 Chrome 运行端到端浏览器验证
```

`npm run check:browser` 支持以下环境变量：`CHROME_PATH`、`BASE_URL`、`OUTPUT_DIR`、`CHROME_ARGS`（空格分隔的 Chrome 启动参数）、`VERIFY_SCENARIOS`（逗号分隔的验证场景，如 `auth,sheets,gpu,idcards`）。截图与检查结果默认写入系统临时目录。

Linux 无头环境可用 `CHROME_ARGS='--use-angle=swiftshader --use-vulkan=swiftshader --enable-features=Vulkan --disable-vulkan-surface'` 验证 WebGPU；软件渲染帧率不代表真实设备性能。

---

## 部署

仓库已包含 `vercel.json`，可直接连接至 **Vercel** 或任意静态站点托管平台部署前端：
- **Build Command**：`npm run build`
- **Output Directory**：`dist`
- **Environment Variables**：配置 `.env.example` 中的 `VITE_*` 变量；生产环境投骰请确保 `/api/veilboard/dice` 路由或前端配置已指向已部署的 Supabase Edge Function。

---

## 安全与隐私设计

- **机密隔离**：标记为保密的便签内容与附件受数据库私有表与 RLS 策略保护，公开表与 Realtime 频道仅广播封条占位。
- **服务端权威投骰**：联机模式下的投骰公式校验、加密随机抽取（`crypto.getRandomValues`）、频率限制与盲投（Blind Roll）结果隐藏均在 Supabase Edge Function 与数据库 RPC 内完成。
- **密钥扫描**：仓库内置 GitHub Actions `secret-scan`（Gitleaks）及 `.githooks/` 钩子，防止敏感凭据意外提交。

更多安全漏洞披露方式请参见 [SECURITY.md](./SECURITY.md)。

---

## 参与贡献

欢迎提交 Issue 或 Pull Request！提交前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md)，并确保 `npm run check`、`npm test` 与 `npm run build` 均通过。

---

## 开源协议与致谢

- 本项目自有代码采用 [MIT License](./LICENSE) 开源。
- 第三方依赖、内置运行时源码（GSAP、Howler.js）及上游渲染与素材来源说明请务必查阅 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)（本项目的 MIT 协议不替代上游第三方资产与库的原始授权）。
