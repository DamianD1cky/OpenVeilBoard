# 第三方来源与授权声明 (Third-Party Notices)

本项目的自有代码以仓库根目录的 [MIT License](./LICENSE) 发布。下述第三方库、内置运行时源码及上游渲染/音频素材保留其原始版权与授权条款；本项目的 MIT 声明不替代这些上游内容的授权。

## 上游视觉与音频来源

- **WebGPU 场景渲染参考与部分音频/贴图素材**：本项目的自研 WebGPU 场景图架构、基础石膏台面光影思路、纸张骨骼摆动、物理绳索算法及部分音效/环境贴图素材，基于对 Thomas Gertenbach 公开作品集视觉与交互表现的学习与复现实现，保留其原始来源说明。
- **字体资源**：`public/fonts/` 包含 Archivo 与 Unbounded 字体（SIL Open Font License 1.1）。
- **环境贴图**：`public/textures/environment/` 包含 Dikhololo Night 环境贴图（Poly Haven，CC0 1.0）。

## 内置第三方运行时 (`vendor/`)

| 组件 | 版本 | 授权说明 |
|---|---|---|
| GSAP | 3.15.0 | 保留 `vendor/gsap/` 中的上游版权与 GSAP 原始授权注释（使用与再分发请遵循 GSAP 许可条款） |
| Howler.js | 2.2.4 | MIT License，James Simpson / GoldFire Studios（详见 `vendor/howler/`） |

## 运行时 npm 依赖

| 依赖 | 授权 |
|---|---|
| `react` / `react-dom` | MIT（Meta 与 React 贡献者） |
| `@supabase/supabase-js` | MIT（Supabase 贡献者） |
| `@tiptap/react` / `@tiptap/starter-kit` / `@tiptap/pm` / `@tiptap/extensions` / `@tiptap/extension-highlight` / `@tiptap/extension-list` | MIT（Tiptap / ProseMirror 贡献者） |
| `cannon-es` | MIT（cannon.js Authors / pmndrs） |
| `@dice-roller/rpg-dice-roller`（含间接依赖 `mathjs`、`random-js`） | MIT / Apache-2.0（GreenImp 与贡献者） |
| `dompurify` | Apache-2.0 或 MPL-2.0 |
| `marked` | MIT |

## 开发与测试依赖

| 依赖 | 授权 |
|---|---|
| `vite` | MIT |
| `typescript` | Apache-2.0 |
| `prettier` | MIT |
| `@electric-sql/pglite` | Apache-2.0 |
| `playwright-core` | Apache-2.0 |
| `supabase` (CLI) | MIT |

## 说明

本工程无 Three.js 运行时依赖。3D 骰子采用程序化几何体与 Canvas 动态贴图生成，不依赖外部 3D 骰体模型或 Draco 解码器。
