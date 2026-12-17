# OpenVeilBoard 手机端（PL 优先）适配、物理战术地图云端联机与实时同步治理设计文档

*   **Author:** DamianD1cky
*   **Status:** Approved
*   **Date:** 2026-12-17

--------------------------------------------------------------------------------

## Overview

本设计文档规划 OpenVeilBoard 面向线上跑团的三项联动改造，聚焦三款目标手机浏览器（iOS Safari、Android Chrome、夸克）中的 PL 查阅与高频配合体验，同时守住桌面端核心工作流与既有自动化验收基线：

1.  **全站 Realtime 单频道复用、弱网会话与步进写合并（Phase 1）**：通过窄删除信号表与单条复用频道 `room:${campaignId}` 消除跨房 `DELETE` 事件与冗余频道；拆分 `boardStore` 防抖刷新；消除 `useAuthSession` 30 秒轮询与瞬时网络异常登出；为 `sheetStore` 建立 200ms 可合并串行写队列。
2.  **PL 优先的手机端双模式适配与 3D 低耗渲染（Phase 2）**：在 `physical` 房间保留 WebGPU 3D 台面（移动端不回退 `FallbackBoard2D`，不支持 WebGPU 仅在进入 `physical` 房时提示换浏览器）；适配 320–390px 矮横屏与安全区、保留竖屏登录/选房/纯文本查阅；提供 DOM 拉环单击直开全屏 2D 战术地图、自适应触控栏、共享双指缩放与默认防误触锁定态（直放投骰、改自己角色卡、拖己方棋子，收起低频编辑与 DOS 写命令）。
3.  **物理战术地图云端联机、权限隔离与旧图迁移（Phase 3）**：以独立私有桶 `campaign-maps`（单档 ≤2560px / ≤4 MiB）、四层表、`SECURITY DEFINER` 服务端脱敏、单棋子行级 `FOR UPDATE` 并发移动及 GM 专属旧图幂等导入，补齐 `physical` 模式地图多人联机能力。

跨平台同步升级项（明确影响桌面端行为的 4 项主动升级）：桌面端 3D 卷轴 9 张贴图改为按需懒加载；物理战术地图接入云端持久化并废弃不可同步的本机 `memoryTiles`；GM 地图 Undo 栈收窄为场景体以隔离 PL 棋子位移；全站 Realtime 频道与弱网会话治理统一生效。其余桌面端布局、快捷键、默认 3D 画质、桌面 `FallbackBoard2D` 及 `scripts/verify-browser.mjs` 行为保持不变。

## The Problem

OpenVeilBoard 当前为桌面端优先架构，手机浏览器接入时存在五类结构性障碍：

1.  **视口与安全区假设失效**：全站 17,825 行 CSS 仅有 `max-width: 600–1020px` 断点，缺少短横屏 `max-height` 与 `(pointer: coarse)` 规则；`index.html` 缺少 `viewport-fit=cover`。主流手机横屏（667–932px × 320–390px）会绕过窄屏断点；上游 `indentRect`（3D 木质托盘内框投影矩形）与固定像素留白导致多处浮层裁切或压缩画布净高；登录页禁滚、弹窗自动 `.focus()` 唤起软键盘、14px 输入框触发 iOS 自动缩放均影响可用性。
2.  **WebGPU 生命周期与移动端 GPU 预算冲突**：`src/main.tsx` 在登录前无条件启动 `CounterScene`，并以单一 `!scene` 混淆加载中、桌面 2D 回退、无 WebGPU 与上下文丢失；叠加 `RoomLobby` 自动进房后，无 WebGPU 手机登录后会被直接导向报错页。桌面默认 4× MSAA（`samples: 4`）会禁用 `src/scene/post.js` 的静态缓存（`canCache`）、局部脏绘（`canLocal`）与 4 帧静态抗锯齿（`static-aa`）；`dust`、`gobo.cloudsEnabled`（`rainy_skylight`）、`SurfaceClock3D` 1Hz 计时、`clockAtmosphere` 动画与临满危机钟脉冲会导致持续重绘；`MapProjection3D` 进房即加载 9 张 1K PBR 贴图（约 48 MiB VRAM）；`device.lost` 缺少前台重建路径。
3.  **单指针交互与触屏防误触冲突**：3D 台面、物理 2D 战术地图、CRT 桌面与 CAD 蓝图 4 个活跃画布均缺少双指捏合缩放，且存在遗漏 `touch-action: none` 或将 `pointercancel` 误接 `onPointerUp` 的缺陷。`SurfaceMenu3D` 触控区过小且入口不全；3D 投影态地图隐藏返回按钮且下拉/上滑拉环与系统边缘手势冲突；锁定便签拖拽后仅在未命中卡片时允许平移的条件会导致满屏便签区域无法平移；角色卡步进按钮仅 22px 且紧邻删除键。
4.  **物理战术地图缺少云端同步与棋子归属权**：`mapStore.ts` 仅写本机 `localStorage` 且 `TokenItem` 无 `ownerUserId`，PC GM 的底图、迷雾与单位变更无法同步给手机 PL，PL 也无法同步移动己方棋子；现有整库快照式 Undo 在多人协同下会覆盖并发棋子位移；签名 URL 缺少 `crossOrigin = "anonymous"` 会导致桌面 WebGPU 纹理拷贝抛 `SecurityError`。
5.  **实时同步与弱网会话缺陷**：`notes`/`note_links`/`campaign_sheets` 的 `DELETE` 监听缺少 `campaign_id` 过滤，导致跨房事件广播；`physical` 房间多余订阅 `veilboard-chat:*` 与独立音乐频道；`useAuthSession` 每 30 秒轮询并在捕获任意异常或 JWT 轮换时清空 `sessionStore` 缓存，切回前台遇瞬时网络抖动即登出；`RoomLobby` 15 秒轮询在后台未暂停；`sheetStore` 连点 `±` 并发触发 RPC 且乐观递增 `item.v`，引发数值回跳与结构变更 409 冲突。

## Goals

*   **目标 1（手机端双模式可参团）**：在三款目标手机浏览器（iOS Safari、Android Chrome、夸克）的横屏视口（667×320 至 932×430，含安全区）中，PL 可完成 `physical` 与 `terminal` 房间的线索、地图/蓝图、角色卡/归档与事件钟查阅，以及投骰、改自己 PVC/CAIN 角色卡数值、拖己方棋子三类写操作；主画布净可视高度 ≥70%，紧凑栏按钮 ≥40×40px，主关闭与步进按钮 ≥44×44px，零横向溢出。
*   **目标 2（竖屏与 WebGPU 边界明确）**：竖屏展示可会话级关闭的横屏建议横幅，且登录、选房与纯文本查阅在 375–430px 竖屏可完整滚动、输入框字号 ≥16px 不触发 iOS 自动缩放。无 WebGPU 手机浏览器可正常登录、浏览大厅并进入 `terminal` 房间（取消大厅自动进入 `physical` 房）；仅主动进入 `physical` 房时展示换浏览器引导页，DOM 不挂载 `.fallback-board`。
*   **目标 3（移动端 3D 低耗渲染与上下文自愈）**：移动端仅进入 `physical` 房按需启动 `CounterScene`，采用 `samples: 1` 与空转动画抑制（交互停止 ≤1.0s 后停帧，无头验收容差 ≤1.5s）；拉环常驻 0 MiB 贴图，9 张卷轴贴图按需加载；全屏 2D 地图或阅读器覆盖时经 `setRenderPaused(true)` 暂停 3D 渲染；`device.lost` 返回前台最多自动重建 2 次并提供手动重建入口。
*   **目标 4（统一多指缩放与防误触锁定）**：4 个活跃画布（3D 台面、物理战术地图、CRT 桌面、CAD 蓝图）统一通过共享 `PinchZoomTracker` 支持双指锚点缩放，并在各画布落实 `pointercancel` 回滚与锁定态平移降级；低频编辑、红线、GM 地图编辑栏与 DOS 写命令默认收起，保留 `VEIL-COMMS` 未读预览与「临时解锁编辑」兜底。
*   **目标 5（物理战术地图云端联机与服务端脱敏）**：实现 Supabase 持久化、独立私有桶 `campaign-maps`（仅 `authenticated`，`%/gm-%` 限 GM、`%/player-%` 限 GM 或已解锁场景成员）、服务端剔除 `gm_image_path`/`hidden` 及未揭示 `rect` 迷雾内的 Token/Pin/Drawings、`move_tactical_token` 行级并发归属权校验及 GM 旧本地地图幂等导入。
*   **目标 6（实时同步与弱网会话治理）**：进房后每在线客户端 `activeChannelCount` 目标恒为 1（`room:${campaignId}`）；通过 `room_delete_signals` 消除跨房 `DELETE` 广播；清理 `physical` 冗余频道；消除 `useAuthSession` 30s 轮询与瞬时网络异常登出；`boardStore` 拆分即时刷新与防抖调度；`sheetStore` 落地 200ms 步进写合并与切后台 best-effort flush。
*   **目标 7（桌面零回归与可观测门禁）**：以多维度环境判定、`html[data-device-ui="mobile"]` 样式隔离与 `?ui=desktop` 逃生舱守住 PC 桌面布局、快捷键、默认 3D 画质、桌面 `FallbackBoard2D` 与 `scripts/verify-browser.mjs` 回归；补齐 4 块脱敏诊断切片及三层验收门禁。

## Non-Goals

*   **不兼容微信内置浏览器**（X5 / 裁剪 WKWebView 环境明确不在支持范围）。
*   **移动端 `physical` 模式不提供 `FallbackBoard2D` 2D 桌面兜底**（无 WebGPU 直接走换浏览器引导页）。
*   **不在手机端复刻完整 GM 桌面创作流**（复杂便签排版、红线编排、自由地图绘制与迷雾校准仍以 PC 端为主，手机端仅保留内存态「临时解锁编辑」应急入口）。
*   **物理战术地图 v1 范围边界**：不做服务端像素级底图迷雾裁切（服务端脱敏 `gm_image_path`、隐藏实体及未揭示 `rect` 迷雾内的 Token/Pin/Drawings，`playerSrc` 底图位图仍由客户端叠加迷雾遮罩）；不做云端超大图瓦片金字塔（放弃不可同步的本机 `memoryTiles`）；不迁移当前无运行入口的 `Diorama` 2.5D 沙盘引擎。
*   **不做原生 App、PWA 离线同步或跨项目架构重写**。
*   **不更改既有 PC 桌面端布局、快捷键、默认 3D 渲染画质、桌面 `FallbackBoard2D` 及既有 `localStorage` 键语义**（Overview 所列 4 项跨平台升级除外）。

## Open Questions

当前无未决开放问题。Realtime 拓扑采用单条复用频道 `room:${campaignId}`（`RoomSyncHub`）配合窄删除信号表；物理战术地图底图采用单档 `<= 2560px` / `<= 4 MiB` 全端共用转码，相关细则均已纳入下文架构设计。

## Critical User Journeys (CUJs)

### CUJ 1: 手机 PL（支持 WebGPU）进入 `physical` 房间横屏查阅线索与一键开图

*   **Given**: PL 使用支持 WebGPU 的 iOS Safari / Android Chrome，横屏（如 844×390）进入一个 `physical` 模式活跃房间，台面贴有多张线索便签且顶部停靠 3D 黄铜拉环。
*   **When**:
    1.  PL 使用单指在贴满便签的区域滑动并双指捏合缩放台面；
    2.  PL 轻点一张线索便签阅读内容，再点击其中关联线索跳转后返回上一条并关闭阅读器；
    3.  PL 轻点顶部居中露出的 3D 黄铜拉环（无下拉动作）打开战术地图，使用双指缩放查看，随后点击顶栏「返回台面」。
*   **Then**:
    1.  台面响应双指锚点缩放与单指平移，不触发便签拖动、归档或红线连线；交互停止 ≤1.0s 后 3D 引擎按需停帧（无头验收容差 ≤1.5s）；
    2.  中空双岛 DOM 触控栏避开安全区与中央拉环，阅读器全屏可滚动且不自动弹出软键盘；
    3.  单击 DOM 拉环按钮后直接打开真全屏 2D 战术地图（底层 3D 经 `setRenderPaused(true)` 暂停，无 3D 卷轴展开残影）；点击「返回台面」后 3D 台面恢复交互。

### CUJ 2: 手机 PL（不支持 WebGPU）登录、选房进入 `terminal` 房间与误点 `physical` 房间

*   **Given**: PL 使用不支持 WebGPU（含无 `navigator.gpu` 或 `requestAdapter()` 返回 `null`）的手机浏览器访问站点，账号此前在 PC 上最后访问的是一个 `physical` 房间，同时名下另有一个 `terminal` 房间。
*   **When**:
    1.  PL 在竖屏完成登录进入房间大厅；
    2.  PL 先尝试点击 `physical` 房间卡片，看到提示后返回大厅（或复制链接）；
    3.  PL 点击进入 `terminal` 房间，在横屏查看线索、点击底部未读聊天徽标查看 GM 播报，并打开 `CAD-MAP` 蓝图缩放浏览。
*   **Then**:
    1.  登录页与大厅完整可滚动，大厅通过轻量无状态 `probeWebGpuAdapter()` 检测到不支持 WebGPU 后取消自动进入 `physical` 房间，并在 3D 房间卡片展示兼容性标记；
    2.  点击 `physical` 房间时渲染 `MobileWebGpuUnsupportedView`（含推荐浏览器、一键复制当前链接、「复制脱敏诊断 JSON」与「返回房间大厅」主按钮），DOM 不挂载 `.fallback-board`；
    3.  进入 `terminal` 房间全程零 WebGPU 初始化，以满屏 `standalone-2d` 运行，DOS 写命令默认收起但聊天未读徽标可见，打开 `CAD-MAP` 后画布净可视高度 ≥70%。

### CUJ 3: 手机 PL 执行三类核心写操作（投骰、改自己角色卡、拖己方棋子）

*   **Given**: PL 以 `player` 角色处于房间中（分别覆盖 `physical` 与 `terminal` 模式），名下拥有一张 PVC/CAIN 角色卡，且 GM 已在当前战术地图 / `CAD-MAP` 上为其分配一枚 `ownerUserId === PL` 的棋子（地图上另有敌方棋子与队友棋子）。
*   **When**:
    1.  PL 点开触控栏「投骰」，点击常用预设一键掷骰并查看结果；
    2.  PL 点开触控栏「我的角色卡」，在 1.5 秒内连续点击 5 次某属性的 `−` 步进按钮，随后立刻切后台 30 秒再返回前台；
    3.  PL 在地图上尝试拖动敌方棋子，再轻点选中自己的棋子拖动至新格子（中途模拟一次系统手势中断 `pointercancel` 与一次正常松手）。
*   **Then**:
    1.  投骰一次完成、无需先填再滚动点主按钮，结果实时同步全房；
    2.  角色卡数值每次点击在本地乐观更新且全程无回跳，200ms 窗口合并后的原子增量正常落库（切后台时立即 best-effort flush，回到前台后经 Realtime/刷新核对权威值）；切回前台若遇瞬时网络错误保持内存会话并提示恢复中；3D 上下文丢失时在前台自动重建；
    3.  滑动敌方棋子降级为平移地图并提示归属；`pointercancel` 回滚至起拖坐标；正常松手提交 `move_tactical_token` 后，同房在线 PC GM 与其他 PL 经 `tactical_map_sync` 收到增量同步。

### CUJ 4: 手机竖屏进房与纯文本查阅 + 应急解锁编辑

*   **Given**: PL（或临时用手机救急的 GM）在 390×844 竖屏下打开房间链接。
*   **When**:
    1.  用户看到顶部轻量横屏建议横幅后点击关闭，在竖屏直接点开线索阅读器、角色卡、事件钟总览与投骰记录；
    2.  临时救急的 GM 点击「更多 → 临时解锁编辑」并随后刷新页面。
*   **Then**:
    1.  横幅在当前会话不再弹出；阅读器、角色卡与事件钟抽屉均可纵向滚动、无按钮裁切，输入框字号 ≥16px 不触发 iOS 页面缩放；
    2.  GM 临时解锁后可访问地图与便签编辑工具，刷新页面后自动恢复默认锁定态。

### CUJ 5: PC GM 云端管理物理战术地图、迁移旧图与桌面零回归

*   **Given**: GM 在 PC 桌面端（支持 WebGPU 与桌面 `?fallback=1` 窄窗两种环境）管理一个 `physical` 房间，本地 `localStorage` 存有历史地图（含 `PinItem.targetMapId` 跨图跳转）。
*   **When**:
    1.  GM 点击非阻塞导入提示，将旧本地地图导入房间云端，再上传一张新的自定义玩家底图与 GM 秘图、放置隐藏棋子、分配一枚棋子给 PL、绘制迷雾；
    2.  PL 在手机拖动己方棋子的同时，GM 在 PC 绘制迷雾并执行一次 Undo；
    3.  研发运行桌面既有 Playwright 回归测试（含 1440×900 3D 模式与 390×844 桌面 `?fallback=1` 模式）。
*   **Then**:
    1.  旧本地地图幂等导入且 SQL 内原子重写后的跨图跳转 Pin 生效；PC 3D 卷轴白幕正常渲染跨域 Storage 底图（无 Canvas 污染 `SecurityError`）；PL 端网络响应与 Storage 均不包含 `gm_image_path`、隐藏实体及未揭示 `rect` 迷雾内的 Token/Pin/Drawings；
    2.  GM 绘制迷雾与 `bodyUndoStack` 撤销均不会覆盖或回滚 PL 的棋子坐标；
    3.  PC 端桌面布局、默认 3D 渲染画质、桌面 `FallbackBoard2D` 及 `scripts/verify-browser.mjs` 全部用例通过。

## Technical Plan (Architecture)

本架构在「桌面既有工作流零回归、单频道确定性同步、移动端防误触且保留 WebGPU 3D 台面」约束下，划分为三层架构与六大模块域：

```mermaid
flowchart TB
  subgraph LayerA["Layer A. 环境与视口底座层"]
    DC["deviceEnvironment.ts<br/>(多维度设备判定 + URL 逃生舱)"]
    VS["ViewportStageProvider<br/>(safe-area / 100dvh / visualViewport)"]
    CSS["根属性样式隔离<br/>(桌面 CSS 无层 + mobile.css 末位导入)"]
  end

  subgraph LayerB["Layer B. 渲染、手势与交互策略层"]
    GPU["WebGPUController (5 态) + probeWebGpuAdapter<br/>(idle / loading / ready / unsupported / lost)"]
    SP["Mobile SceneProfile (webgpuLifecycle.ts)<br/>(samples=1 / setRenderPaused / 停空转)"]
    PR["MapProjection3D 分段 + DOM 拉环按钮<br/>(0贴图拉环 + 懒加载9贴图 + 规范锚点对齐)"]
    VG["PinchZoomTracker + 本地 pointercancel 回滚<br/>(4 活跃画布双指锚点缩放 / 锁定平移降级)"]
    IP["InteractionPolicy 单一策略源<br/>(effectiveRole × deviceClass × temporaryUnlock)"]
    UI["移动端壳层<br/>(中空双岛顶栏 / 竖屏底栏 / 全屏2D地图 / standalone-2d CRT)"]
  end

  subgraph LayerC["Layer C. 云端同步、持久化与可观测层"]
    HUB["RoomSyncHub<br/>(单条复用频道 room:{campaignId})"]
    SIG["窄信号表族<br/>(room_delete_signals / tactical_map_sync / blueprint_sync)"]
    TMDB["物理战术地图 4 层表 + RPC 脱敏<br/>+ campaign-maps 私有桶 (≤2560px 单档)"]
    ST["状态与会话治理<br/>(boardStore 防抖 / sessionStore+useAuthSession / sheetStore 200ms 队列)"]
    DIAG["DiagnosticsRegistry<br/>(+gpu / +mobile / +tacticalMap / +boardRealtime)"]
  end

  DC --> VS --> CSS
  DC --> GPU --> SP --> PR
  DC --> IP --> UI
  VG --> UI
  PR --> UI
  HUB <--> SIG
  HUB <--> TMDB
  HUB <--> ST
  ST --> UI
  GPU --> DIAG
  VS --> DIAG
  TMDB --> DIAG
  HUB --> DIAG
```

### 1. 多维度设备与视口环境判定、根属性 CSS 隔离与视口舞台

为避免宽度媒体查询误伤 PC 分屏窗口与 `scripts/verify-browser.mjs` 中的桌面无触控 `390×844` 用例，引入纯模块 `src/lib/mobile/deviceEnvironment.ts` 输出区分输入与派生字段的环境快照：

```ts
export interface DeviceEnvironment {
  // 输入与判定源
  deviceClass: "desktop" | "mobile";
  deviceClassSource: "query" | "heuristic";
  inputProfile: "mouse" | "touch" | "hybrid";
  // 视口派生字段
  orientation: "landscape" | "portrait";
  viewportTier: "landscape-compact" | "portrait-compact" | "regular";
}
```

*   **判定规则**：
    1.  **URL 逃生舱最高优先级**：读取 `?ui=desktop` 或 `?ui=mobile`（会话内内存保留并同步写入 `sessionStorage["veilboard:ui-override"]` 以在同标签页刷新后保持），同时透传 `?debug=1` 与 `?demo=1&role=pl&surface=terminal` 供测试与排障复现。
    2.  **默认启发式**：仅当满足 `(pointer: coarse)` 且 `(hover: none)`，且 `Math.min(window.screen.width, window.screen.height) <= 520`（或 `navigator.userAgentData?.mobile === true` 且具备粗指针）时判定为 `deviceClass = "mobile"`；桌面窄窗（`pointer: fine`）恒定为 `"desktop"`。
    3.  **`inputProfile`**：`(any-pointer: coarse)` 且无 `(any-pointer: fine)` → `"touch"`；同时具备 `coarse` 与 `fine` → `"hybrid"`；其余 → `"mouse"`。
    4.  **`viewportTier`**：横屏且 `innerHeight <= 500` → `"landscape-compact"`；竖屏且 `innerWidth <= 520` → `"portrait-compact"`；其余 → `"regular"`。
*   **`ViewportStageProvider` 与安全区**：
    *   `index.html` 的 viewport meta 补齐 `viewport-fit=cover`。
    *   `ViewportStageProvider`（导出 `useViewportStage()`，并向 `diagnosticsRegistry` 注册 `mobile` 诊断切片）监听 `resize`、`orientationchange` 与 `window.visualViewport`（`resize`/`scroll`），向 `<html>` 写入 `data-device-ui`、`data-orientation`、`data-input`、`data-viewport-tier`，并同步 CSS 变量 `--stage-w`、`--stage-h`、`--vv-height`、`--vv-offset-top` 及 `--safe-top/right/bottom/left`（兜底 `env(safe-area-inset-*)`）。
*   **根属性 CSS 隔离与上游 `indentRect` 归零**：
    *   **不采用 `@layer`**：现有 4 份桌面样式表（`styles.css`、`physicalSheets.css`、`idCards.css`、`cainIdCard.css` 共 17,825 行，含 74 条 `!important` 规则）均保持无层状态，仅将 `src/ui/styles.css` 中 `@media (max-width: 760px) .tray-overlay-panel` 与 `.tray-clock-preset-chip` 两条会干扰移动端浮层的规则限定为 `html:not([data-device-ui="mobile"])`。在 `src/main.tsx` 末位（位于 `./ui/styles.css` 与各组件表之后）导入 `src/ui/mobile.css`，全部移动端选择器以 `html[data-device-ui="mobile"]` 为根前缀，实现桌面 0% 命中且避免 CSS Cascade Level 5 下 `!important` 层级反转。
    *   **竖屏轻提示**：`deviceClass === "mobile" && orientation === "portrait"` 时在顶部渲染可关闭细横幅（写入 `sessionStorage["veilboard:portrait-hint-dismissed"] = "1"`），不阻塞登录、选房与纯文本查阅。
    *   **上游 `indentRect` 归零**：`indentRect` 是 `CounterScene` 投影给 React 的 3D 木质托盘内框矩形（仅由 `src/main.tsx` 与 `src/ui/Board.tsx` 两处产生并透传至 21 处下游浮层）。在 `deviceClass === "mobile"` 时于这两处上游直接令 `effectiveIndentRect = null`，一次性让 `AuthSplash`、`RoomLobby`、`TrayOverlay`、`PaperDialog`、`ArchiveDrawer`、`HoverDeck`、`Inspector` 及 `TerminalDesktop`（自动切换至无 3D 边框的满屏 `standalone-2d`）全部脱离桌面缩框定位；`PhysicalClockFxOverlay` 仅在全屏警报 `Boolean(alert)` 为真时向 `Board.tsx` 维护的 `dismissStack` 注册关闭回调（避免常驻环境暗角劫持 `Escape`）。
    *   **表单与输入法保护**：移动端下 `.tray-auth-stage` 设为 `overflow-y: auto`；所有 `input`/`textarea`/`select` 字号强制 `>= 16px` 避免 iOS Safari 自动缩放；`PaperDialog`、`ClueSearchOverlay`、`AccessGate` 与 `TerminalDesktop` 在移动端禁用挂载自动 `.focus()`。

### 2. WebGPU 5 态生命周期、移动端低耗渲染档位与 `device.lost` 自愈

拆除 `src/main.tsx` 登录前无条件启动 3D 引擎的耦合，将无状态探测与房间内 3D 生命周期分离：
*   **无状态探测 `probeWebGpuAdapter()`**（声明于 `src/scene/webgpuLifecycle.ts`）：仅在 `RoomLobby` 发现账号列表存在 `physical` 房间且 `deviceClass === "mobile"` 时按需调用 1 次（带 1500ms 超时的 `navigator.gpu?.requestAdapter()`，不创建 `GPUDevice` 或 `<canvas>`），用于在进入大厅前判断兼容性与取消自动进入 `physical` 房。
*   **5 态控制器 `WebGPUController`**（由 `src/main.tsx` 持有并向 `Board.tsx` 传递状态与重建动作）：状态集合严格收口为 `idle | loading | ready | unsupported | lost`（附带 `recoveryExhausted: boolean` 区分自动重试中与达到 2 次上限后的终态）：

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> loading: 进入 physical 房(移动端) / 启动(桌面)
  loading --> unsupported: 无 navigator.gpu 或 adapter 为 null
  loading --> ready: CounterScene 初始化完成
  loading --> lost: 初始化异常 (recoveryExhausted=true)
  ready --> lost: device.lost 触发
  lost --> loading: 前台可见且 attempts < 2 (500ms/1500ms) 或用户点击重建
  ready --> idle: 离房 / 切 terminal 模式释放资源
  loading --> idle: 离房 / 切 terminal 模式取消初始化
  unsupported --> idle: 返回大厅 / 切 terminal 模式
  lost --> idle: 返回大厅 / 切 terminal 模式
```

*   **无 WebGPU 路由边界与大厅保护**：
    *   `deviceClass === "mobile"` 时，登录页与 `terminal` 房间停留在 `idle`（零 `CounterScene` 创建）；`RoomLobby` 仅当列表包含 `physical` 房间时惰性运行 `probeWebGpuAdapter()`，探测为不支持时取消自动进入上次 `physical` 房间，并在 3D 房间卡片展示「需支持 WebGPU 的浏览器」标记。
    *   当手机用户进入 `physical` 房间且 `WebGPUController` 处于 `unsupported` 或 `lost && recoveryExhausted` 时，`Board.tsx` 分别渲染 `MobileWebGpuUnsupportedView` 的换浏览器引导态或手动重建恢复态（含「复制脱敏诊断 JSON」与「返回房间大厅」），**DOM 绝不挂载 `.fallback-board`（`FallbackBoard2D`）**。
    *   `deviceClass === "desktop"` 完整保留既有预热、无 WebGPU 或 `?fallback=1` 回退 `FallbackBoard2D` 行为。
*   **正交渲染暂停 `CounterScene.setRenderPaused(boolean)`**：
    *   既有 `CounterScene.setSuspended(boolean)` 负责 `physical <-> terminal2d` 壳层切换，保持原语义不变。
    *   新增正交的 `setRenderPaused(paused: boolean)`，并在 `CounterScene` 的 `visibilitychange`、`setShellKind` 与 `app.setFrameloop` 入口均检查 `renderPaused`（当为 `true` 时锁定 `"never"`，防止切回前台或切壳层意外重启 3D 渲染循环）；移动端打开全屏 2D 战术地图、阅读器或角色卡抽屉时置为 `true`，关闭时置为 `false`。
*   **移动端低耗渲染档位（`SceneProfile`，声明于 `src/scene/webgpuLifecycle.ts`）**：

| 配置项 | 桌面端 (`desktop`) | 移动端 (`mobile`) | 工程收益与依据 |
| --- | --- | --- | --- |
| `beauty.samples` | `4` | **`1`** | 渲染目标与 MSAA 显存开销降为 1/4，并解锁 `src/scene/post.js` 的 `canLocal` + `canCache` + 4 帧 `static-aa` |
| `maxDpr` | `min(dpr, 2)` | **`min(dpr, 1.5)`**（短边 ≤375px 时 `1.25`） | 1.5× 相对 2× 减少 44% 后处理像素量，1.25× 减少 61% |
| `shadowMapSize` | `2048×2048` | **`1024×1024`** | 阴影贴图显存与深度写入像素降为 1/4 |
| 持续空转源抑制 | 开启 | **关闭 `dust`、`gobo.cloudsEnabled`、`SurfaceClock3D` 1Hz 计时、`clockAtmosphere` 闲置动画与临满危机钟脉冲** | 交互停止 ≤1.0s 后 `needsNextFrame()` 归 `false`，实现静止场景 0 持续重绘 |
| `requestAdapter` 选项 | `high-performance` | **`low-power` 优先**，失败回退默认并钳制 `maxTextureDimension2D` | 避免移动驱动拒绝 `high-performance` 提示或超限纹理分配失败 |
| Swapchain `COPY_SRC` 与读回 | 开启 | **移动档位省略 `COPY_SRC` 用途位，跳过移动端 GPU 读回截屏** | 兼容不支持 `COPY_SRC` 的移动驱动，消除同步读回阻塞 |
| 全屏浮层覆盖暂停 | 不暂停 | **`scene.setRenderPaused(true)`** | 全屏查看 2D 地图/角色卡/阅读器时 3D 渲染 0 GPU 帧消耗 |

*   **`device.lost` 前台自愈**：
    *   `WebGPUController` 监听 `device.lost` 并记录 `reason`/`message` 至 `gpu` 诊断切片；在后台挂起，待 `document.visibilityState === "visible"` 后按 500ms / 1500ms 退避最多自动重建 2 次，成功后重放 `boardStore` 快照与上次 `viewCam` 坐标；超过 2 次置 `recoveryExhausted = true` 并展示手动重建恢复视图。
    *   `src/engine/renderer.js` 在 `copyExternalImageToTexture` 捕获 `SecurityError` 时通过诊断回调递增 `tacticalMap.textureCopySecurityErrorCount`，方便定位跨域图片回归。

### 3. DOM 主导拉环单击开图、自适应触控栏与多指防误触交互

#### 3.1 `MapProjection3D` 懒加载与 DOM 主导单击开图

*   **0 贴图常驻拉环**：将 `MapProjection3D` 拆分为「程序化几何黄铜拉环（0 贴图，构造即就绪）」与「9 张 1K 卷轴 PBR 贴图（`cloth`/`darkMetal`/`brass`，约 48 MiB VRAM）」。构造函数不再立即下载贴图，保持 `getClothPlaceholders()` 原签名与占位行为（兼容 `tests/mapProjection.test.mjs`）；桌面端首次悬停拉环或开始下拉展幕时调用幂等 `ensureScrollTexturesLoaded()` 按需加载，移动端全程不加载这 9 张贴图。
*   **DOM 唯一事件源 + 3D 视觉锚点对齐（消除双触发与冷启动阻塞）**：
    *   移动端顶部居中固定规范锚点 `(x = 50%, y = safeTop + 24px)`，由 `MobileTopBar` 渲染一枚透明 `48×48px` `<button aria-label="打开战术地图">` 作为**唯一点击与无障碍事件源**，点击直接调用 `onPullRingTap()`（即 `setMapMounted(true); setMapOpen(true)`），即使 3D 台面仍在加载或上下文恢复中也能立即打开 2D 战术地图。
    *   `CounterScene` 在移动端关闭画布侧拉环下拉/命中逻辑（绝不置 `mapProjectionState.active = true`），仅提供 `setPullRingAnchorCss(anchor)` 将 3D 黄铜拉环视觉位置对齐到该规范锚点下方，不再需要双向屏幕矩形同步循环。
*   **移动端真全屏 2D 战术地图**：
    *   为 `TacticalMapView` 新增显式 `presentationMode: "projected3d" | "desktopFallback2d" | "mobileFullscreen2d"`，替换硬编码 `const framed = true`。
    *   `"mobileFullscreen2d"` 下：`framed = false`、不透明纸底（`opacity: 1`）、隐藏投影亮度滑块与底部拉环、以 `100dvw × 100dvh` 贴合安全区展示，顶栏右侧常驻 ≥44×44px 「返回台面」按钮，打开时置 `scene.setRenderPaused(true)`、关闭时置 `false`。

#### 3.2 顶栏互斥宿主（`topBarHost`）与自适应触控栏几何

*   **`SurfaceMenu3D` 与 `SurfaceClock3D` 压制**：新增 `surfaceMenu.setSuppressed(boolean)`，在 `topBarHost === "dom"`（移动端）置为 `true`（`setRouteHidden(false)` 不得复活、`itemAt()` 返回 `null`、`getWorldHitCenters()` 返回 `[]`、`diagnostics().surfaceMenu` 返回 `[]`）；移动端 `SceneProfile` 同步压制顶中 `SurfaceClock3D`，避免与拉环几何重叠并消除 1Hz 重绘。
*   **横屏中空双岛布局（`landscape-compact`）**：采用 `pointer-events: none` 全宽顶栏容器（贴合 `safe-area-inset-top/left/right`）：
    *   **左岛**（`pointer-events: auto`）：紧凑房间胶囊（截断房间名 + Realtime 连接状态点）。
    *   **中央中空区**（宽度 ≥72px）：完整露出 3D 黄铜拉环并承载上述 `48×48px` DOM 拉环按钮。
    *   **右岛**（`pointer-events: auto`）：高频 PL 触控按钮（`角色卡`、`投骰`、`事件钟`、`检索`、`更多` 抽屉——内含「临时解锁编辑」「重置视角」「账号与诊断」「切换房间」），每枚按钮 ≥40×40px。当扣除安全区后的可用宽度 `<= 700px`（如 `667×320` 窄横屏）时，自动将 `检索` 收折进 `更多`，保证右岛不超过 4 枚按钮、零水平溢出。
*   **竖屏上下分流布局（`portrait-compact`，如 `390×844`）**：顶部仅保留左岛房间胶囊、中央无遮挡拉环按钮与右侧 `更多` 按钮；将 `角色卡`、`投骰`、`事件钟`、`检索` 移至贴合 `safe-area-inset-bottom` 的底部拇指栏（每键 ≥44×44px），彻底消除 390px 窄屏顶栏溢出。

#### 3.3 `PinchZoomTracker` 与单一 `InteractionPolicy` 策略源

*   **轻量双指跟踪器（`src/lib/input/pinchZoomTracker.ts`）**：
    *   采用约 80 行的纯函数/类 `PinchZoomTracker`（基于 `Map<pointerId, PointerSample>`），在 4 个活跃画布（`CounterScene`/`NoteField`、`MapCanvasEngine`、`CadMapCanvas`、`TerminalDesktop`）上共享双指中点锚定缩放与中点位移计算；第二指按下时触发 `onPinchStart` 回调由各画布中止并回滚进行中的单指元素拖拽，3 指及以上安全忽略新指针不破坏双指基线。
    *   4 个活跃画布容器统一施加 CSS `touch-action: none`，并在各自本地指针管线中将 `pointercancel` 严格路由至回滚清理（不再走 `onPointerUp` 提交坐标）。
*   **单一交互策略源（`src/domain/interactionPolicy.ts`）**：
    *   `effectiveRole`（`"gm" | "player" | "observer"`）优先由 `boardStore` 实时成员列表解析，回退至大厅房间快照。
    *   `resolveInteractionPolicy({ effectiveRole, deviceClass, temporaryUnlock })` 完整真值表：

| 场景 | `canDragNotes` | `canCreateNotes` / `canLinkRedString` | `canAuthorMap` | `canRunDosWrite` | `canRollDice` / `canEditOwnSheet` | `canMoveOwnToken` / `canMoveAnyToken` | `topBarHost` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `desktop` × `gm` | `true` | `true` | `true` | `true` | `true` | `true` / `true` | `"3d"` |
| `desktop` × `player` | `true` | `true` | `false` | `false` | `true` | `true` / `false` | `"3d"` |
| `desktop` × `observer` | `false` | `false` | `false` | `false` | `false` | `false` / `false` | `"3d"` |
| `mobile` 锁定 × `gm` | `false` | `false` | `false` | `false` | `true` | `true` / `true` | `"dom"` |
| `mobile` 锁定 × `player` | `false` | `false` | `false` | `false` | `true` | `true` / `false` | `"dom"` |
| `mobile` 锁定 × `observer` | `false` | `false` | `false` | `false` | `false` | `false` / `false` | `"dom"` |
| `mobile` 临时解锁 × `gm` | `true` | `true` | `true` | `true` | `true` | `true` / `true` | `"dom"` |
| `mobile` 临时解锁 × `player` | `true` | `true` | `false` | `false` | `true` | `true` / `false` | `"dom"` |
| `mobile` 临时解锁 × `observer` | `false` | `false` | `false` | `false` | `false` | `false` / `false` | `"dom"` |

    *   **防误触与平移降级规则**：
        *   当 `canDragNotes === false` 时，`NoteField` 与 `TerminalDesktop` 解除「仅在未命中卡片时允许平移」的限制：按在便签卡片上的单指滑动直接降级为画布平移，轻点（位移 `< 8px`）打开阅读器。
        *   在战术地图与 `CAD-MAP` 中，按在他人棋子或未归属棋子上的拖动降级为地图平移，并展示一次性非阻塞提示「该棋子未分配给你」。
        *   拖拽己方棋子需先轻点选中（高亮边框）或按住 `>= 180ms` 起拖（`< 180ms` 立即滑动视为平移地图），触控拖起时棋子渲染向上偏移 `24px` 避开手指遮挡；`pointercancel` 弹回起拖坐标。
        *   `temporaryUnlock` 仅存 React 内存状态，刷新或切房自动回锁；`observer` 永不可解锁。
*   **`terminal` 模式与核心 PL 面板适配**：
    *   移动端 `TerminalDesktop` 因上游 `indentRect === null` 自动以 `standalone-2d`（满屏无 3D 边框的 CRT 壳层）运行，禁用移动端高开销 SVG `feDisplacementMap` 滤镜；将 PC 端多层顶/底栏合并为 1 条紧凑顶栏（与 `MobileTopBar` 对齐角色卡、投骰、事件钟、检索、更多/临时解锁与切换房间入口）+ 底部折叠条；打开 `CAD-MAP` 时自动收起外层桌面顶栏，确保蓝图画布净可视高度 ≥70%。
    *   `.term-os-console` 拆为三态覆层：`collapsed`（默认吸底窄条，保留 `VEIL-COMMS` 未读红点与最新 1 条消息摘要）/ `comms-open`（查看消息流、发送普通聊天与只读状态查询，隐藏 DOS 写命令输入）/ `dos-open`（仅当 `canRunDosWrite === true` 时显示）。
    *   `Board.tsx` 内联房间投骰抽屉置顶「常用预设一键即投」并吸底主投骰钮、弱化「贴成便签」；`ClockDialog.tsx` 移动端首屏展示只读活跃事件钟总览并收起锁定态编辑；PVC 与 CAIN 角色卡均在 `PhysicalSheetDetailPanel.tsx` 内将属性/资源 `delta_value` 步进委托给 `genericPlugin.tsx`，移动端步进钮扩大至 ≥44×44px 并远离删除钮，同时将 `PhysicalSheetDetailPanel.tsx` 中的 CAIN 分段控件扩大至 ≥40×40px；`NoteReaderOverlay.tsx` 增加栈式「← 返回上一条」并将删除/归档移入溢出菜单。

### 4. 物理战术地图（`TacticalMapView`）云端持久化、权限隔离与棋子归属权

#### 4.1 独立私有存储桶 `campaign-maps` 与单档转码

*   **存储桶规格**：新建私有桶 `campaign-maps`（`public = false`，`file_size_limit = 4194304` 即 4 MiB，MIME 白名单严格限定为 `image/webp`、`image/jpeg`，与后缀 `.webp`/`.jpg` 保持一致）。
*   **对象键路径与 RLS（仅限 `authenticated`，绝不开放 `anon`）**：
    *   玩家底图：`{campaignId}/map-{sceneId}/player-{assetUuid}.{webp|jpg}`
    *   GM 秘图：`{campaignId}/map-{sceneId}/gm-{assetUuid}.{webp|jpg}`
    *   锚定路径正则：`^[0-9a-f-]{36}/map-[0-9a-f-]{36}/(player|gm)-[0-9a-f-]{36}\.(webp|jpg)$`。
    *   辅助函数：`private.storage_map_scene_id(object_name text)` 解析 `sceneId`；`private.map_storage_quota_available(campaign_id uuid)` 校验对应房间 `campaigns.status = 'active'` 且 `campaign-maps` 下对象总数 `< 30`。
    *   显式分命令策略（对齐 `campaign-portraits` 范式）：
        *   `SELECT`：`%/gm-%` 仅 `private.has_role(private.storage_campaign_id(name), 'gm')`；`%/player-%` 允许 GM 或房间成员且 `private.storage_map_scene_id(name)` 对应场景 `is_unlocked = true`。
        *   `INSERT`：路径匹配锚定正则、`private.has_role(..., 'gm')` 且 `private.map_storage_quota_available(...)`。
        *   `UPDATE` / `DELETE`：仅 `private.has_role(private.storage_campaign_id(name), 'gm')`。
*   **共享前端图片转码器（`src/lib/imageTranscoder.ts`）**：
    *   将现有 `src/features/sheets/data/portraitImage.ts` 的解码/缩放/WebP+JPEG 降质管线参数化提取为 `src/lib/imageTranscoder.ts`（`{ maxEdge, maxBytes, qualityLadder, edgeLadder }`），`portraitImage.ts` 退化为预设包装层；战术地图以 `{ maxEdge: 2560, maxBytes: 4 * 1024 * 1024 }` 全端共用单档资产，单张 2560×2560 RGBA8 解码位图内存 ≤25 MiB。
    *   云端模式彻底剥离不可同步的本机 `memoryTiles` 瓦片切片；单房间硬上限 15 场景 / 30 个存储对象。上传顺序严格遵循**先建场景获取规范 `sceneId` → 再上传 `{campaignId}/map-{sceneId}/...` → 最后通过 `update_tactical_map_scene` / `save_tactical_map_body` 绑定路径**；替换或删除返回 `superseded_paths text[]`（上传失败或替换后由 GM 客户端调用 `storage.remove` 清理）。
*   **跨域 Canvas 防污染、长效签名缓存与自适应 LRU**：
    *   `MapCanvasEngine` 所有 `new Image()` 赋值 `img.src` 前强制设置 `img.crossOrigin = "anonymous"`，避免签名 URL 污染 `<canvas>` 触发桌面 WebGPU `copyExternalImageToTexture` 的 `SecurityError`。
    *   业务对象持久化 Storage `path` 而非短期签名 URL，为 `campaign-maps` 以 `{ ttlSeconds: 3600 }` 初始化 `createSignedUrlCache` 以提高 HTTP 缓存命中；`MapCanvasEngine.imageCache` 按稳定 `storagePath` 建键，采用自适应 LRU 容量（移动端 `2` 张 ≤50 MiB、桌面端 `4` 张 ≤100 MiB），关闭 `mobileFullscreen2d` 时主动释放已解码位图；图片 `onerror` 时驱逐对应 URL 缓存并最多自动重签重试 1 次（每路径上限 1 次，避免死循环）。

#### 4.2 四层数据库表设计与按房间信号表

对齐 `terminal_blueprint_maps`（`public.blueprint_sync` 以 `campaign_id` 为主键）范式，新增 2 张 `public` 窄表 + 2 张 `private` 核心表（v1 不含无运行入口的 `Diorama` 渲染列）：

```sql
-- 1. 场景头表（显式 authenticated SELECT RLS: is_gm OR is_unlocked；写仅经 RPC）
create table public.tactical_map_scenes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  sort_order int not null default 0,
  folder text not null default '',
  title text not null check (char_length(btrim(title)) between 1 and 80),
  subtitle text not null default '',
  system_tag text not null default '',
  width int not null check (width between 64 and 16384),
  height int not null check (height between 64 and 16384),
  player_image_path text not null default '',
  grid jsonb not null,
  is_unlocked boolean not null default true,
  body_revision int not null default 1,
  legacy_client_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, legacy_client_id)
);
create index tactical_map_scenes_campaign_sort_idx
  on public.tactical_map_scenes (campaign_id, sort_order, created_at);

-- 2. 场景体私有表（GM 独占写，含机密 gm_image_path / v1 rect 迷雾 / 绘图 / 图钉）
--    单场景体 JSONB 上限: fog_shapes <= 200 项，body 总负载 <= 128 KiB
create table private.tactical_map_scene_bodies (
  scene_id uuid primary key references public.tactical_map_scenes(id) on delete cascade,
  gm_image_path text null,
  fog_enabled boolean not null default false,
  fog_shapes jsonb not null default '[]'::jsonb,
  drawings jsonb not null default '[]'::jsonb,
  pins jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. 棋子行级私有表（单场景上限 <= 200；支持单行 FOR UPDATE 并发拖棋，与迷雾/Undo 解耦）
create table private.tactical_map_tokens (
  id uuid primary key default gen_random_uuid(),
  scene_id uuid not null references public.tactical_map_scenes(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_user_id uuid null references public.profiles(id) on delete set null,
  label text not null check (char_length(btrim(label)) between 1 and 60),
  subtitle text not null default '',
  faction text not null check (faction in ('player', 'enemy', 'neutral', 'objective')),
  color text not null,
  size real not null default 1 check (size > 0 and size <= 12),
  x real not null,
  y real not null,
  rotation real not null default 0,
  hp int null,
  max_hp int null,
  ac int null,
  heat int null,
  conditions jsonb not null default '[]'::jsonb,
  hidden boolean not null default false,
  locked boolean not null default false,
  note_id uuid null,
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tactical_map_tokens_scene_idx on private.tactical_map_tokens (scene_id);
create index tactical_map_tokens_campaign_owner_idx on private.tactical_map_tokens (campaign_id, owner_user_id);

-- 4. 按房间建行的同步信号表（对齐 blueprint_sync：campaign_id PK 保证删除最后一张地图仍保留行并触发 UPDATE）
--    显式 authenticated SELECT RLS: private.is_member(campaign_id)
--    body_revision(场景表，起始 1) 为乐观锁版本；tactical_map_sync.*_rev(起始 0) 为房间单调 Realtime 通知计数器
create table public.tactical_map_sync (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  catalog_rev int not null default 0,
  updated_scene_id uuid null,
  body_rev int not null default 0,
  tokens_rev int not null default 0,
  updated_at timestamptz not null default now()
);
```

*   **可见性门控信号递增（`private.bump_tactical_map_sync`）**：对齐 `blueprint_sync` 规范，仅当场景 `is_unlocked = true` 且变更对玩家可见时才递增 `body_rev` / `tokens_rev`（未解锁场景编辑、仅改 `gm_image_path`、或增删改 `hidden = true` / 未揭示迷雾下棋子时跳过玩家可见信号递增，杜绝侧信道泄露）；场景增删或解锁态切换递增 `catalog_rev`。

#### 4.3 `SECURITY DEFINER` RPC、服务端脱敏与并发边界

| RPC 签名与返回形态 | 权限校验与错误码 | 核心行为与锁粒度 |
| --- | --- | --- |
| `list_tactical_map_scenes(p_campaign_id uuid, p_as_player boolean default false) -> jsonb` | `private.is_member` | 返回场景头数组；非 GM（或 `p_as_player = true`）仅返回 `is_unlocked = true` |
| `get_tactical_map_scene(p_scene_id uuid, p_as_player boolean default false) -> jsonb` | `private.is_member`（非 GM 未解锁抛 `SCENE_LOCKED`） | 返回 `{ scene, body, tokens }`；非 GM（或 `p_as_player = true`）强制置 `gm_image_path = null`，过滤 `hidden = true` 实体，并在 `fog_enabled = true` 时按 SQL 几何函数 `private.tactical_point_is_revealed(x, y, fog_shapes)`（v1 仅支持 `rect` 的顺序 `reveal`/`cover`）剔除未揭示区域内全部 Token、Pin 以及锚点/包围盒落在未揭示区域内的 Drawings |
| `list_tactical_map_tokens(p_scene_id uuid, p_as_player boolean default false) -> jsonb` | `private.is_member`（非 GM 未解锁抛 `SCENE_LOCKED`） | 仅拉取该场景脱敏后的棋子列表（响应 `tokens_rev` 变更，不重拉底图与迷雾体） |
| `create_tactical_map_scene(p_campaign_id uuid, p_meta jsonb) -> jsonb` | `private.lock_campaign(p_campaign_id, 'gm')`；超 15 场景抛 `MAP_LIMIT_REACHED` | 创建场景头与空场景体，返回 `{ scene }`（含规范 `sceneId` 供随后上传底图），递增 `catalog_rev` |
| `update_tactical_map_scene(p_scene_id uuid, p_patch jsonb) -> jsonb` | `private.has_role(..., 'gm')` + 场景行 `FOR UPDATE` | 负责头字段（`title`/`subtitle`/`folder`/`sort_order`/`grid`/`is_unlocked`）与 `player_image_path` 绑定，替换旧图返回 `superseded_paths text[]`，按需递增 `catalog_rev` |
| `delete_tactical_map_scene(p_scene_id uuid) -> jsonb` | `private.lock_campaign(v_campaign_id, 'gm')` | 删除场景并收集 `player_image_path`/`gm_image_path` 返回 `{ supersededPaths }`，递增 `catalog_rev` |
| `save_tactical_map_body(p_scene_id uuid, p_expected_body_rev int, p_body jsonb) -> jsonb` | `private.has_role(..., 'gm')` + 场景行 `FOR UPDATE`；冲突抛 `MAP_BODY_CONFLICT`，超限抛 `TOO_LARGE` | 校验 `fog_shapes <= 200`（仅 `rect`）与总负载 `<= 128 KiB`、更新 `gm_image_path`/迷雾/绘图/图钉并递增 `body_revision`，返回 `{ bodyRevision, supersededPaths }`，可见性门控递增 `body_rev`；**绝不修改 `tactical_map_tokens`** |
| `upsert_tactical_token(p_scene_id uuid, p_token jsonb) -> jsonb` / `delete_tactical_token(p_token_id uuid) -> jsonb` | `private.has_role(..., 'gm')`；超 200 棋子抛 `TOO_LARGE` | GM 增删改棋子（含 `owner_user_id`、`hidden`、`locked`、`note_id`），可见性门控递增 `tokens_rev` |
| `move_tactical_token(p_token_id uuid, p_x real, p_y real, p_expected_revision int) -> jsonb` | `private.require_active_campaign_write` + **单棋子行 `FOR UPDATE`**（绝不锁 `campaigns`）；越界抛 `OUT_OF_BOUNDS`、冲突抛 `TOKEN_CONFLICT`、无权抛 `TOKEN_NOT_OWNED`、未解锁抛 `SCENE_LOCKED`、迷雾阻断抛 `FOG_BLOCKED` | 校验坐标界 `[0..width, 0..height]`；校验 `is_gm OR (role = 'player' AND owner_user_id = v_actor AND NOT hidden AND NOT locked AND scene.is_unlocked)`，且非 GM 起点与终点均须经 `private.tactical_point_is_revealed` 校验通过；乐观锁递增 `revision`，可见性门控递增 `tokens_rev` |
| `import_legacy_tactical_maps(p_campaign_id uuid, p_payload jsonb) -> jsonb` | `private.lock_campaign(p_campaign_id, 'gm')`；超 15 场景抛 `MAP_LIMIT_REACHED` | 按 `UNIQUE (campaign_id, legacy_client_id)` 幂等创建场景、在单 SQL 事务内原子重写全部 `PinItem.targetMapId` 并将非 UUID 格式 `noteId` 清洗为 `null`，返回 `{ idMap: { legacyId -> sceneId } }` 供后续上传并绑定底图 |

*   **前端协同与 Undo 边界**：
    *   新增 `TacticalMapRepository` 接口，线上实现为 `supabaseTacticalMapRepository`，`?demo=1` 继续走 `localTacticalMapRepository`（内置带己方棋子与敌方棋子的演示场景，用于离线验收）。
    *   `TacticalMapStore` 归属权提升至 `Board.tsx`（与 `blueprintStore` 并列，随房间生命周期创建并复用同一个 `RoomSyncHub`、立即注册 `tacticalMap` 诊断切片；场景体与底图仍延迟至打开地图时按需拉取）。
    *   `TokenItem` 扩展 `ownerUserId?: string | null`、`revision?: number`，所有前端新建实体 ID 改用 `crypto.randomUUID()`。
    *   GM 的 `bodyUndoStack` / Redo 栈仅快照场景体（`fogEnabled`、`fogShapes`、`drawings`、`pins`），不包含 `tokens`，避免 GM 撤销迷雾时覆盖 PL 棋子位移。
    *   拖拽棋子过程中经 `RoomSyncHub` 发送节流 Broadcast（`tactical_token_drag`，`<= 12 Hz`，**严禁广播 `hidden = true` 或位于未揭示迷雾内的棋子**），松手提交 1 次 `move_tactical_token`；`pings` 改走 `tactical_ping` Broadcast 并仅在存在活跃 ping 时挂载清理定时器。
    *   `MapCanvasEngine`、框选删除与 `TacticalMapView` 属性面板统一接入 `InteractionPolicy` + `ownerUserId` + `locked` 校验；`Board.tsx` 透传 `demo`、`members`、`currentUserId`、`effectiveRole` 与 `tacticalMapStore`。
*   **旧 `localStorage` 地图幂等导入**：
    *   仅 GM 身份检测到 `veilboard:tactical-maps:v2:${campaignId}` 存在未迁移数据且无迁移标记 `veilboard:tactical-maps:migrated:${campaignId}` 时，在地图顶栏展示非阻塞手动导入条（PL 仅见「等待 GM 导入历史地图」只读提示，不调用任何写 RPC）。
    *   导入按正确先后顺序执行：**① 过滤坏图/失效 `blob:` 并按 15 场景上限校验 → ② 先调用 `import_legacy_tactical_maps` 在 SQL 事务内幂等建图、原子重写 `PinItem.targetMapId` 并清洗非 UUID `noteId` → ③ 依据返回的 `{ legacyId -> sceneId }` 单档转码上传底图至 `{campaignId}/map-{sceneId}/...` → ④ 调用 `update_tactical_map_scene` / `save_tactical_map_body` 绑定路径 → ⑤ 写入迁移完成标记**（原 `localStorage` 键只读保留作兜底，任一步骤失败可幂等重入）。

### 5. 全站 Supabase Realtime（`RoomSyncHub` 单频道复用）、弱网会话与步进器写合并

#### 5.1 `RoomSyncHub` 单条复用频道拓扑与删除信号触发器

每个房间、每个在线客户端进房后维持唯一 **1 条** 确定性 Realtime 频道 `room:${campaignId}`（`config: { broadcast: { self: false } }`）。`src/data/roomSyncHub.ts` 作为**领域无关的传输复用器**，仅提供 `onPostgresChange`、`onBroadcast`、`sendBroadcast`、`onStatusChange`、`onReconnect`、`getDiagnostics`、`dispose`，不持有业务表逻辑或回声水印：

```mermaid
sequenceDiagram
  participant Client as 手机/PC 客户端
  participant Hub as RoomSyncHub (room:{cid})
  participant PG as Postgres Write RPCs
  participant Trig as AFTER DELETE 触发器 + room_delete_signals

  Client->>PG: 既有写操作 RPC (零签名改动)
  PG-->>Hub: 既有 filtered INSERT/UPDATE 流 (notes/links/settings/members/dice_rolls/campaign_sheets)
  PG->>Trig: DELETE notes / note_links / campaign_sheets (非 gm_only)
  Trig-->>Hub: room_delete_signals UPDATE (filter: campaign_id=eq.{cid})
  Hub-->>Client: 按域分发回调 (boardStore.scheduleRefresh / sheetStore 补拉 / mapStore 增量拉取)
```

*   **零旧 RPC 改写、彻底消除跨房 `DELETE` 广播**：
    *   保留既有全部带 `filter: campaign_id=eq.${campaignId}` 的 `INSERT`/`UPDATE` 订阅（`notes`、`note_links`、`campaign_settings`、`campaign_members`、`dice_rolls` 维持 `payload.new.id -> get_dice_roll` 推送、`campaign_sheets` 维持单行 `hydrateOne` 增量更新），同时为 PK 含 `campaign_id` 的 `campaign_settings` 与 `campaign_members` 的 `DELETE` 直接补齐 `filter: campaign_id=eq.${campaignId}`。既有写 RPC 返回类型与签名 100% 保持不变。
    *   针对非主键 `campaign_id` 的 3 张表（`notes`、`note_links`、`campaign_sheets`），新增极窄表 `public.room_delete_signals(campaign_id uuid primary key references public.campaigns(id) on delete cascade, notes_del_rev int default 0, links_del_rev int default 0, sheets_del_rev int default 0, updated_at timestamptz default now())`（启用成员 `SELECT` RLS 并条件加入 `supabase_realtime` publication，兼容离线 PGlite）及 3 个轻量 `SECURITY DEFINER` `AFTER DELETE` 触发器：
        *   触发器首行检查 `IF NOT EXISTS (SELECT 1 FROM public.campaigns WHERE id = old.campaign_id) THEN RETURN OLD; END IF;`，确保删除整个房间触发级联删除时不产生外键冲突；
        *   `campaign_sheets` 触发器额外检查 `IF old.visibility = 'gm_only' THEN RETURN OLD; END IF;`，避免向 PL 泄露 GM 私有角色卡的删除信号。
    *   `public.blueprint_sync` 已在 `20261214020000_terminal_blueprint_maps.sql` 加入 `supabase_realtime`；Phase 3 新增的 `public.tactical_map_sync` 同样条件加入 publication。
*   **静态模式无关监听与 Broadcast 复用**：
    *   所有 `postgres_changes` 监听在 `RoomSyncHub` 单频道内静态绑定，客户端回调按当前 `effectiveSurfaceMode` 自行过滤，使房内实时切换 `physical <-> terminal` 无需拆建频道。
    *   同一频道下按命名空间分组复用全部 Broadcast 事件：
        *   公共事件：`sheet_hidden`；以及当服务端房间音乐 RPC 不可用时用于旧房兼容的 `room_music`（对应 `supabaseRepository.ts` 内的 `supportsRoomMusicRpc` 降级开关）。
        *   `physical` 模式事件：`tactical_token_drag`、`tactical_ping`。
        *   `terminal` 模式事件：`token_drag`、`radar_ping`、`terminal_chat`（仅在 `surfaceMode === "terminal"` 时挂载与收发）。
    *   彻底移除独立 `veilboard:${campaignId}:${uuid}`、`veilboard-music:${campaignId}`、`veilboard-chat:${campaignId}`、`sheets:${campaignId}`、`veilboard-blueprint:${campaignId}` 频道。
*   **统一唤醒重连协调**：
    *   监听 `visibilitychange` 与 `online`，切回前台或断网恢复时施加 `200–1200ms` 随机抖动防惊群重连，通过 `onReconnect` 通知各订阅域按需补拉。

#### 5.2 `boardStore` 刷新拆分、`useAuthSession` 弱网容错与 `sheetStore` 200ms 步进写合并

*   **`boardStore` 拆分即时刷新与防抖调度**：
    *   保持 `await store.refresh()` 的即时执行与单飞 + 尾部脏标记重跑语义（保障写回滚与 `tests/domain.test.mjs` 行为不变）。
    *   新增 `scheduleRefresh(delayMs = 200)` 专供 `RoomSyncHub` 回调调用，合流高频并发事件并在 `dispose()` 时清理 timer，同时统计 `refreshCoalescedCount`。
*   **`sessionStore`、`useAuthSession` 与 `RoomLobby` 弱网治理**：
    *   `sessionStore.ts` 默认 `maxAge` 延长至 `300_000`（5 分钟），新增 `identityKey`（`authUserId`）与 `shouldClearOnError?: (error: unknown) => boolean`：同一用户的 JWT 轮换或非致命网络异常均保留已缓存会话，仅在用户切换或鉴权致命错误时清空缓存。
    *   `supabaseSession.ts` 导出 `classifyAuthSessionError(error)`（区分 `"auth_fatal"` 如 `ACCOUNT_DISABLED` / `AUTH_REQUIRED` / HTTP `401` / `403` / `invalid_grant`，与 `"transient_network"` 如离线 / `Failed to fetch` / 超时 / `5xx`）。
    *   `useAuthSession.ts` 移除 30s `setInterval` 与 `window.focus` 监听，改为仅在 `onAuthStateChange`、带 60s 冷却的 `visibilitychange`（恢复可见）及 `window.online` 复核；遇到 `"transient_network"` 保留当前内存会话、置 `networkDegraded = true` 并递增 `authTransientNetworkErrors`；遇到 `"auth_fatal"` 清空会话退回登录页。
    *   `RoomLobby.tsx` 的 15s 房间列表刷新定时器增加 `document.visibilityState === "visible"` 守卫，后台零轮询。
*   **`sheetStore` 200ms 步进器可合并串行队列**：
    *   按 `(sheetId, moduleKey)` 建立单飞串行写队列与 `200ms` 合并窗：
        *   **不再对 `delta_value` 乐观递增本地 `item.v`**（消除合并 RPC 仅 +1 次版本与本地 +N 次版本失配导致的 409 冲突）；乐观显示值按条目 `min`/`max` 边界钳制。
        *   对同一 `itemId` 连续 `delta_value` 做代数折叠（净增量为 `0` 时取消待发请求并立即返回 `{ ok: true, sheet }`）；每次调用均返回解析为最终落库结果的 Promise，保持既有 `tests/sheets.test.mjs` 契约兼容。
        *   维护 `inFlightDeltaByItem` 与 `queuedDeltaByItem`，以服务端权威值叠加本地未落库增量重基展示，在 RPC 返回时清空 `inFlightDelta` 并按服务端 `item.v` 单调性防止 Realtime 早于 HTTP 响应到达时的二次叠加。
        *   结构性变更（`upsert_item` / `remove_item`）设写屏障：先 `flush` 先前积压的 `delta_value`；若本地先前合并的 `delta_value` 推高了服务端 `item.v`，仅按自身已落库偏移校准 `expectedItemVersion`（不掩盖远端并发修改导致的真实 409 冲突）。
        *   若在途 RPC 失败，仅回滚 `inFlightDelta` 而不静默丢弃 `queuedDelta`，并向调用方返回错误。
        *   注册 `visibilitychange`（转 `hidden`）、`pagehide`、关闭角色卡抽屉与 `dispose()` 触发 best-effort `flushPendingWrites()`（立即取消 200ms 计时器并派发请求），切回前台经 Realtime/刷新核对权威值。
    *   `saveCore` 按 `sheetId` 串行排队，严格保留 `expectedVersion` 乐观锁冲突检测与 `newlyUploadedPortraitPath` 失败回滚清理。

### 6. 四块脱敏真机诊断切片与三层验收护栏

在 `src/lib/diagnosticsRegistry.ts` 中新增 4 个切片注册器，通过各域注册的 getter 回调按需汇总状态，所有输出经脱敏过滤器剥离 JWT、签名 URL query token、邮箱与隐藏 GM 实体名/坐标；staging 构建启用 `vite.config.js` 的 `sourcemap: "hidden"` 供排查压缩堆栈但不向公网暴露源码映射：

*   **`gpu`**（由 `WebGPUController` 注册）：`webgpuState`、`recoveryExhausted`、`adapterInfo`（vendor/arch/description）、`maxTextureDimension2D`、`samples`、`dpr`、`lostCount`、`lastLostReason`、`uncapturedErrorCount`、`renderPaused`。
*   **`mobile`**（由 `ViewportStageProvider` 注册）：`deviceClass`、`deviceClassSource`、`inputProfile`、`orientation`、`viewportTier`、`stageSize`、`visualViewportHeight`、`safeAreaInsets`。
*   **`tacticalMap`**（由 `supabaseTacticalMapRepository` / `mapStore` 注册）：`activeSceneId`、`repositoryMode`（`supabase|local`）、`bodyRev`、`tokensRev`、`pendingMoveCount`、`imageCacheSize`、`imageErrorCount`、`textureCopySecurityErrorCount`、`authDeniedCount`。
*   **`boardRealtime`**（由 `RoomSyncHub` 注册并读取 `boardStore`/`sheetStore`/`useAuthSession` 计数器）：`hubStatus`、`activeChannelCount`（进房后目标恒为 `1`）、`reconnectCount`、`refreshCoalescedCount`、`sheetDeltaCoalescedRatio`、`authTransientNetworkErrors`。

验收遵循三层门禁（详述见下方 `Verification Plan`）：**L1** 静态检查 + 单元测试 + 离线 PGlite 全量迁移回放；**L2** PC 既有 `verify-browser.mjs` 回归红线 + `verify-mobile.mjs` 移动端 Playwright 矩阵；**L3** 三款目标手机浏览器（iOS Safari、Android Chrome、夸克）真机联机核验。

--------------------------------------------------------------------------------

## Alternatives Considered

### Alternative 1: 移动端 `physical` 房间回退至 `FallbackBoard2D` 或新建纯 2D 列表版移动壳层

*   **Pros**: 彻底避开手机端 WebGPU 兼容性、UMA 显存预算与 `device.lost` 恢复复杂度；首屏开销最低。
*   **Cons**: 丧失 `physical` 模式核心的 3D 侦探桌与黄铜拉环氛围；需要长期并行维护两套交互与呈现语义不一致的物理桌壳层。
*   **Reason for Rejection**: `physical` 模式的核心体验依赖 3D 台面空间布局与黄铜拉环交互；维护独立的移动端 2D 物理壳层会带来长期双轨同步与交互语义分叉，且不支持 WebGPU 的旧环境可通过引导切换主流商业浏览器解决。

### Alternative 2: 兼容微信内置浏览器（X5 / 裁剪 WKWebView）

*   **Pros**: 玩家可在微信聊天内直接点开链接，少一次「复制链接到外部浏览器」动作。
*   **Cons**: 微信内置内核普遍缺少稳定 WebGPU 支持、视口安全区与手势行为碎片化严重，维护成本与收益不成比例。
*   **Reason for Rejection**: 目标运行环境限定为支持标准 Web 能力的主流商业手机浏览器（iOS Safari、Android Chrome、夸克），不为受限内置 WebView 引入脆弱补丁与兼容分支。

### Alternative 3: 竖屏强制全屏旋转遮罩（阻断一切操作直至横屏）

*   **Pros**: 可彻底放弃竖屏排版，仅维护横屏一种布局形态。
*   **Cons**: 手机端首次点开链接、输入账号登录、在大厅选房及跑团间隙快速查阅线索/角色卡均以单手竖屏为主，强制遮罩会直接阻断高频入口。
*   **Reason for Rejection**: 阻断登录、选房与单手文本阅读会损害首屏转化与跑团间隙查阅体验；可关闭竖屏轻提示叠加底栏分流方案可在较低成本下兼顾两种朝向。

### Alternative 4: 保留 PC 完整按钮，仅靠 `max-width` 媒体查询缩小字号与间距

*   **Pros**: 无需拆分交互策略层、设备判定层与 DOM 触控栏，初期样式改动量小。
*   **Cons**: 横屏手机宽 667–932px 会完全绕过现有 `<=760px` 窄屏断点；按宽度硬切换会破坏 PC 窄分屏与 `scripts/verify-browser.mjs` 的桌面 `390×844` 非触控回归用例；无法解决 4× MSAA 热耗、21 处 `indentRect` 内联裁切、单指针无双指缩放与误触问题。
*   **Reason for Rejection**: 单纯按宽度缩放既无法命中 667–932px 手机横屏，又会误伤桌面窄分屏与非触控回归用例，且无法从根源解决 3D 性能预算与误触问题。

### Alternative 5: 移动端继续要求下拉顶部 3D 黄铜拉环并保留 3D 卷轴投影展开战术地图

*   **Pros**: 与桌面端 3D 卷轴展开动效完全一致，无需区分移动端全屏 2D 呈现态。
*   **Cons**: 手机屏幕上边缘下拉与系统通知栏/控制中心手势冲突，底部上滑与全面屏回桌面手势冲突；3D 卷轴贴图额外占用约 48 MiB VRAM，且卷轴投影边框在 320–390px 矮屏下压缩可视地图高度。
*   **Reason for Rejection**: 改为 DOM 主导的顶部拉环单击入口并直接展开真全屏 2D 战术地图，可同时消除系统手势冲突、省去 48 MiB 贴图开销并释放全屏可视空间。

### Alternative 6: 将物理战术地图云端化延后至二期，或复用 `campaign-media` 桶与整文档 JSON 存库

*   **Pros**: 一期可减少数据库迁移与存储桶配置，或看似减少建表数量。
*   **Cons**: 延后则 `physical` 房间手机 PL 无法看到 GM 底图/迷雾也无法同步拖自己棋子，直接破坏核心目标；现有 `campaign-media` 桶对非 `note-*` 路径向全员乃至 `anon` 开放读权限，存放 `gmSrc` 会构成严重越权泄密；整文档 JSON 存库会导致 GM 画迷雾/Undo 与 PL 移棋互相覆盖且无法在服务端按实体脱敏。
*   **Reason for Rejection**: 物理模式跨端参团依赖云端地图与棋子归属同步，复用开放读策略的 `campaign-media` 或整文档 JSON 存库无法满足秘图权限隔离与行级并发安全要求。

### Alternative 7: 对 `notes`/`note_links`/`campaign_sheets` 启用 `REPLICA IDENTITY FULL` 或直接为 `DELETE` 添加 `campaign_id` filter

*   **Pros**: 表面上无需新建 `room_delete_signals` 表及删除触发器。
*   **Cons**: 未启用 `REPLICA IDENTITY FULL` 时对非主键 `campaign_id` 加 `DELETE` filter 会导致 WAL 不含旧行 `campaign_id` 而丢弃删除事件；在含宽 JSONB 的表上启用 `REPLICA IDENTITY FULL` 会获取 `ACCESS EXCLUSIVE` 表锁并在每次更新/删除时向 WAL 写入整行旧 JSONB 负载。
*   **Reason for Rejection**: 采用极窄 `public.room_delete_signals` 与 3 个轻量 `AFTER DELETE` 触发器即可在不锁表、不放大宽表 WAL 且不改写既有 RPC 的前提下消除跨房 `DELETE` 事件。

### Alternative 8: 移动端 `terminal` 模式彻底隐藏整个 `.term-os-console` 控制台

*   **Pros**: 界面更简洁，少维护一层覆层展开状态。
*   **Cons**: `.term-os-console` 同时承载 `VEIL-COMMS` 房间聊天与投骰文字播报，彻底隐藏会导致手机 PL 遗漏 GM 文本播报与队友沟通。
*   **Reason for Rejection**: 默认折叠为吸底窄条（保留未读红点与最新 1 条预览）并在 `comms-open` 隐藏 DOS 写命令，可在不遮挡画布的前提下保障房间通信完整。

### Alternative 9: 按域拆分的 ≤3 条独立 Realtime 频道（`board` / `sheets` / 按模式地图频道）

*   **Pros**: 改动半径小，可直接沿用现有角色卡与蓝图的独立订阅重连逻辑，且具备子域级频道故障隔离。
*   **Cons**: 每名在线玩家占用 2–3 条频道，Supabase 频道连接与并发 join 配额消耗是单频道方案的 2–3 倍；手机锁屏唤醒时多条频道独立重连容易产生多波并发请求与短暂跨模块半同步状态，仍需额外协调层汇总诊断。
*   **Reason for Rejection**: 优先控制每客户端 Supabase 频道配额（恒为 1 条）、统一移动后台唤醒重连抖动协调与单入口诊断统计；通过领域无关的 `RoomSyncHub` 设计保持各域模块解耦。

### Alternative 10: 物理战术地图底图双档转码（`display` ≤2048px + `hires` ≤4096px 按需升级）

*   **Pros**: 手机端单张解码位图进一步降至 ≤16 MiB，PC 端高倍缩放保留 4K 锐度。
*   **Cons**: 增加 GM 上传端二次编码开销与 Storage 双对象存储占用，同时引入双路径字段、双对象清理及 `display -> hires` 切换期的瞬时双位图内存峰值。
*   **Reason for Rejection**: 采用全端共用单档 `<= 2560px` / `<= 4 MiB`（单张 RGBA8 解码 ≤25 MiB）配合移动端 LRU=2，在画质、内存上限与上传清理复杂度之间取得更优平衡。

--------------------------------------------------------------------------------

## Risks & Limits

*   **单条 Realtime 频道相关性故障半径**：全房共用 `room:${campaignId}` 意味着任一订阅参数配置错误或网络断连会同时暂停台面、角色卡与地图实时推送。**缓解**：`RoomSyncHub` 保持严格静态有效过滤器（迁移先于前端部署），内置指数退避重连、`visibilitychange`/`online` 抖动唤醒与重连后全可见域补拉，并在 `boardRealtime` 切片暴露状态与重连计数。
*   **iOS Safari 统一内存（UMA）与解码峰值风险**：WebGPU 渲染目标、主线程转码与 2D 地图位图共享设备内存，大图解码可能触发 Safari 进程回收。**缓解**：移动端 `samples: 1`、关闭 9 张 48 MiB 卷轴贴图、打开全屏 2D 地图时 `setRenderPaused(true)`、移动端 `MapCanvasEngine` LRU 上限设为 2（≤50 MiB）并在关闭地图时主动释放位图。
*   **移动端 `device.lost` 终态无 2D 桌面兜底**：达到 2 次前台自动重建上限后，移动端 `physical` 房间不会降级到 `FallbackBoard2D`。**缓解**：提供带「重建 3D 台面」「复制脱敏诊断 JSON」「返回房间大厅」的非阻塞恢复视图，且 DOM 拉环按钮仍支持在 3D 恢复期间直接查阅 2D 战术地图。
*   **桌面端 3D 卷轴贴图懒加载失败**：9 张 PBR 贴图延迟至首次悬停/下拉时加载，若此时网络中断可能短暂影响卷轴材质细节。**缓解**：保留 `getClothPlaceholders()` 程序化材质兜底，`ensureScrollTexturesLoaded()` 失败后清除在途 Promise 并在下次交互重试。
*   **`playerSrc` 底图客户端迷雾安全边界**：v1 仅在服务端脱敏 `gm_image_path`、隐藏实体及未揭示 `rect` 迷雾内的 Token/Pin/Drawings，不按迷雾裁剪 `playerSrc` 位图本身；具备抓包能力的玩家可获取玩家底图原图。**缓解**：在产品与 GM 提示中明确要求机密标注与剧透区域使用 `gmSrc` 或隐藏实体。

--------------------------------------------------------------------------------

## Non-Functional Requirements

### Security & Privacy

*   **存储桶强隔离与配额边界**：`campaign-maps` 桶设为私有（`public = false`），MIME 白名单仅限 `image/webp`、`image/jpeg`，RLS 仅授予 `authenticated` 且显式拒绝 `anon`；`%/gm-%` 仅限 `private.has_role(..., 'gm')`，`%/player-%` 校验 `private.storage_map_scene_id(name)` 对应场景 `is_unlocked = true`；`INSERT` 校验锚定路径正则与 `private.map_storage_quota_available`（`< 30` 对象且房间 `active`）。
*   **服务端迷雾与隐藏实体脱敏**：`get_tactical_map_scene` 与 `list_tactical_map_tokens` 在数据库层对非 GM（或 `p_as_player = true`）完成 `gm_image_path` 置空、`hidden = true` 实体剔除及 `fog_enabled = true` 时未揭示 `rect` 区域内 Token/Pin/Drawings 过滤；`tactical_token_drag` 严格禁止广播 `hidden = true` 或位于未揭示迷雾内的棋子；`room_delete_signals` 触发器跳过 `gm_only` 角色卡删除；`bump_tactical_map_sync` 对锁定场景或隐藏变更静默。
*   **行级写权限防越权**：`move_tactical_token` 在服务端验证 `owner_user_id = v_actor`（由 `private.require_active_campaign_write(v_campaign_id)` 解析的 `public.profiles.id`）、`role = 'player'`、`NOT hidden`、`NOT locked`、`scene.is_unlocked` 以及起点/终点迷雾可见性；前端画布与属性面板校验仅作交互守卫。
*   **诊断零敏感泄露**：脱敏诊断导出与 staging `sourcemap: "hidden"` 均不暴露 JWT、签名 URL query token、邮箱或未向当前角色公开的地图实体信息。

### Performance & Latency

*   **移动端 3D 渲染与能耗预算**：`physical` 房移动端交互停止 `<= 1.0s` 后引擎 `needsNextFrame()` 归 `false` 进入 0 持续重绘（无头验收容差 `<= 1.5s`；`samples = 1` 将 MSAA 目标显存降为 1/4 并解锁 `canCache`/`canLocal`/`static-aa`，`1.5x` DPR 较 `2x` 减少 44% 后处理像素量，`1024×1024` 阴影降为 1/4，关闭全部空转动画源）；全屏 2D 地图或阅读器打开时经 `setRenderPaused(true)` 占用 0 GPU 帧；9 张卷轴 PBR 贴图（约 48 MiB VRAM）在移动端零加载。
*   **底图流量与内存预算**：单档转码上限长边 `<= 2560px`、单文件 `<= 4 MiB`（单张 RGBA8 解码位图 ≤25 MiB），单房上限 15 场景 / 30 对象；`MapCanvasEngine` 按稳定 `storagePath` 建键，采用自适应 LRU（移动端 2 张 ≤50 MiB、桌面端 4 张 ≤100 MiB）与 `ttlSeconds: 3600` 签名缓存，关闭全屏地图主动释放位图。
*   **实时同步与写延迟**：进房后每在线客户端 `activeChannelCount` 目标恒为 1（`room:${campaignId}`）；跨房无过滤 `DELETE` 事件降为 0；棋子拖拽预览广播节流 `<= 12 Hz`、松手仅 1 次单行 `FOR UPDATE` RPC；角色卡步进连点按 `200ms` 窗口合并为单次 RPC，本地点击采用乐观 UI 即时更新、无数值回跳。

### Rollout & Rollback

*   **分阶段向后兼容发布**：
    1.  Phase 1 SQL 迁移（`20261217000000_realtime_delete_signals.sql`）先于 Phase 1 前端上线，仅新增 `public.room_delete_signals` 与 3 个删除触发器，不改变任何既有表结构或 RPC 签名；
    2.  Phase 2 仅含前端移动壳层、WebGPU 生命周期与手势改造，无数据库变更，可独立灰度发布；
    3.  Phase 3 SQL 迁移（`20261217010000_physical_tactical_maps.sql`）先于 Phase 3 前端上线，新增 `campaign-maps` 桶与物理战术地图 4 层表及 RPC，不影响既有 `terminal` 蓝图与桌面功能。
*   **运行时快速回退**：
    *   任意用户均可通过 URL 参数 `?ui=desktop` 切换回桌面布局逃生舱；PC 桌面端布局、快捷键、默认 3D 画质、桌面 `FallbackBoard2D` 与 `scripts/verify-browser.mjs` 保持原样通过。
    *   旧本地 `veilboard:tactical-maps:v2:${campaignId}` 键在迁移后保留作只读备份，支持幂等重入；`?demo=1` 继续全本地运行不受云端迁移影响。

--------------------------------------------------------------------------------

## Additional Resources

*   前期多视角头脑风暴简报：[concepts_brief.md](../../concepts_brief.md)
*   既有渲染性能基线文档：[docs/render-performance-20261208.md](../render-performance-20261208.md)
*   既有数据库与 `CAD-MAP` 蓝图迁移范式：[supabase/migrations/20261214020000_terminal_blueprint_maps.sql](../../supabase/migrations/20261214020000_terminal_blueprint_maps.sql)
*   既有桌面浏览器回归验收脚本：[scripts/verify-browser.mjs](../../scripts/verify-browser.mjs)

## Future Improvements

*   **云端超大图多级瓦片金字塔（Tile Pyramid）**：若后续 GM 普遍需要 8K+ 巨幅城市地图，可在服务端或 Edge Function 异步切分标准瓦片存入 `campaign-maps`，替代单张 ≤2560px 位图。
*   **服务端动态迷雾位图遮罩**：若未来需要防范高阶玩家在客户端直接下载 `playerSrc` 原图查看未探索区域地形，可评估在受控代理层对玩家底图做按迷雾掩码裁剪输出。
*   **平板横屏专属混合档位（`tablet`）**：当前将大屏平板归入桌面或触控混合档位，后续可针对 iPad / Android 平板横屏细化双栏工作区与手写笔支持。
*   **`Diorama` 2.5D 沙盘云端同步**：若后续重新启用 2.5D 沙盘地图入口，可在 `tactical_map_scenes` 扩展渲染模式与预设引用列并同步适配触屏手势。

--------------------------------------------------------------------------------

## Detailed Implementation Plan

本计划拆分为 **3 个可独立合入、各自带可执行验收门禁的交付阶段**。跨阶段共享文件（`diagnosticsRegistry.ts`、`Board.tsx`、`main.tsx`、`RoomLobby.tsx`、`tests/database.test.mjs`）均在所属阶段显式列出该阶段增量。

**TypeScript / Node 测试约定**：项目通过 `node --experimental-strip-types --test tests/*.test.mjs` 执行单元测试，所有会被 `tests/*.test.mjs` 直接或间接导入的 `.ts` 模块内部相对导入必须带显式 `.ts` 后缀；新增由 `src/main.tsx` 静态导入的 `.ts` 模块自动纳入 `tsconfig.json` 编译范围。

### Phase 1: Realtime 单频道复用、弱网会话与步进写合并（15 文件）

#### P1-1. `supabase/migrations/20261217000000_realtime_delete_signals.sql` (Create)
*   新增 `public.room_delete_signals(campaign_id uuid primary key references public.campaigns(id) on delete cascade, notes_del_rev, links_del_rev, sheets_del_rev, updated_at)`，启用 `authenticated` 成员 `SELECT` RLS，条件加入 `supabase_realtime` publication（存在 `pg_publication` 时才执行，兼容 PGlite）。
*   新增 3 个 `SECURITY DEFINER` `AFTER DELETE` 触发器（`notes`、`note_links`、`campaign_sheets`）：均先检查父 `campaigns` 仍存在以避免级联删房触发外键异常；`campaign_sheets` 额外跳过 `old.visibility = 'gm_only'`。

#### P1-2. `src/lib/diagnosticsRegistry.ts` (Modify — Phase 1 Delta)
*   新增脱敏过滤器（剥离 JWT、签名 URL query token、邮箱与隐藏 GM 实体信息）、`exportSanitizedDiagnosticsJson()`，以及 `boardRealtime` / `gpu` / `mobile` / `tacticalMap` 四个切片注册与读取接口。

#### P1-3. `src/data/roomSyncHub.ts` (Create)
*   实现领域无关单频道复用器 `createRoomSyncHub(campaignId, options?)`，托管唯一 `room:${campaignId}` 频道（`onPostgresChange`、`onBroadcast`、`sendBroadcast`、`onStatusChange`、`onReconnect`、`getStatus`、`getDiagnostics`、`dispose`），支持测试注入自定义 channel 工厂。
*   实现指数退避重连、`visibilitychange` + `online` 前台恢复 `200–1200ms` 抖动协调，并向 `diagnosticsRegistry` 注册 `boardRealtime` 切片（进房后 `activeChannelCount` 目标恒为 1）。

#### P1-4. `src/domain/types.ts` (Optional / Unchanged when compatible)
*   保持既有 `BoardRepository` / `BoardSubscribeHooks` 签名向后兼容（若既有类型已兼容则无需修改，hub 参数由各仓储构造器选项独立声明）。

#### P1-5. `src/data/supabaseRepository.ts` (Modify)
*   `createSupabaseRepository(campaignId, options?: { hub?: RoomSyncHub })` 复用 `RoomSyncHub`，移除独立 `veilboard:${campaignId}:${uuid}` 与 `veilboard-music:${campaignId}` 频道；保留全部既有 filtered `INSERT`/`UPDATE` 流（含 `dice_rolls` 与 `campaign_settings` `rule_system`）；为 `campaign_settings`/`campaign_members` `DELETE` 增加 `filter: campaign_id=eq.${campaignId}`；监听 `room_delete_signals` 递增 `notes_del_rev`/`links_del_rev` 触发刷新；`room_music` Broadcast 仅在 `!supportsRoomMusicRpc` 降级分支复用 `hub`。

#### P1-6. `src/domain/boardStore.ts` (Modify)
*   保持 `await refresh()` 即时单飞 + 尾部脏标记重跑语义（守住 `tests/domain.test.mjs`）；新增防抖 `scheduleRefresh(delayMs = 200)` 专供 Realtime 回调合流、统计 `refreshCoalescedCount` 并在 `dispose()` 清理 timer。

#### P1-7. `src/features/access/domain/sessionStore.ts` (Modify)
*   将默认 `maxAge` 延长至 `300_000`；扩展 `load(key, resolve, options?: { identityKey?: string; shouldClearOnError?: (error: unknown) => boolean })`，在相同 `identityKey`（`authUserId`）的 JWT 轮换或瞬时网络异常时保留已缓存会话。

#### P1-8. `src/features/access/data/supabaseSession.ts` (Modify)
*   导出 `classifyAuthSessionError(error)`（区分 `"auth_fatal"` 与 `"transient_network"`），并在 `prepareSupabaseSession` 调用 `sessionStore.load` 时传入 `identityKey: session.user.id` 与 `shouldClearOnError`。

#### P1-9. `src/features/access/hooks/useAuthSession.ts` (Modify)
*   移除 30s `setInterval` 与 `window.focus` 监听；新增带 60s 冷却的 `visibilitychange`（visible）与 `window.online` 复核；遇 `"transient_network"` 保留当前内存会话、置 `networkDegraded = true` 并递增 `authTransientNetworkErrors`；遇 `"auth_fatal"` 清空会话退回登录页。

#### P1-10. `src/features/sheets/data/supabaseSheetRepository.ts` (Modify)
*   `createSupabaseSheetRepository(campaignId, options?: { hub?: RoomSyncHub })` 复用 `RoomSyncHub`，移除独立 `sheets:${campaignId}` 频道；保留 `campaign_sheets` `INSERT`/`UPDATE` 单行 `hydrateOne`，改用 `room_delete_signals.sheets_del_rev` 触发补拉，通过 `hub` 收发 `sheet_hidden` Broadcast。

#### P1-11. `src/features/sheets/domain/sheetStore.ts` (Modify)
*   实现按 `(sheetId, moduleKey)` 的单飞串行写队列与 `200ms` 合并窗：停止对 `delta_value` 乐观递增本地 `item.v`；按 `min`/`max` 钳制显示值；同 `itemId` 代数折叠与净零即时取消；维护 `inFlightDeltaByItem`/`queuedDeltaByItem` 并以服务端 `item.v` 单调性防 Realtime 早于 HTTP 响应二次叠加；结构性写屏障仅校准自身已落库 `delta_value` 偏移（保留远端 409 冲突检测，守住 `tests/sheets.test.mjs`）；在途失败仅回滚 `inFlightDelta`；新增 best-effort `flushPendingWrites()` 挂载于 `visibilitychange`/`pagehide`/`dispose()`；按 `sheetId` 串行化 `saveCore`；统计 `sheetDeltaCoalescedRatio`。

#### P1-12. `src/features/terminal-blueprint/blueprintChannel.ts` (Modify)
*   保留 `createSupabaseBlueprintChannel` 签名向后兼容；新增并导出 `createHubBlueprintChannel(hub: RoomSyncHub)` 作为 `BlueprintChannelFactory`（供 `Board.tsx` 经 `createBlueprintStore({ channelFactory })` 复用 `room:${campaignId}`，零改动 `blueprintStore.ts`）。

#### P1-13. `src/features/terminal-os/terminalChatChannel.ts` (Modify)
*   支持接收 `{ hub?: RoomSyncHub; enabled?: boolean }`，仅当 `enabled`（即 `surfaceMode === "terminal"`）时在 `hub` 上收发 `terminal_chat` Broadcast，彻底消除 `physical` 模式多余 `veilboard-chat:*` 频道。

#### P1-14. `src/ui/RoomLobby.tsx` (Modify — Phase 1 Delta) & `src/ui/Board.tsx` (Modify — Phase 1 Delta) & `src/main.tsx` (Modify — Phase 1 Delta)
*   `RoomLobby.tsx`：15s 刷新定时器增加 `document.visibilityState === "visible"` 守卫。
*   `Board.tsx`：为每个线上房间实例化唯一 `RoomSyncHub` 并注入 `supabaseRepository`、`supabaseSheetRepository`、`createHubBlueprintChannel(hub)` 与 `createTerminalChatChannel({ hub, enabled: effectiveSurfaceMode === "terminal" })`；展示非阻塞 `networkDegraded` 轻提示；卸载或切房时释放 `hub`。
*   `main.tsx`：透传 `useAuthSession()` 的 `networkDegraded` 至 `Board`，并在 `window.__veilboardDiagnostics()` 暴露 `boardRealtime`/`gpu`/`mobile`/`tacticalMap` 切片。

#### P1-15. `tests/database.test.mjs` (Modify — Phase 1 Delta) & `tests/realtimeGovernance.test.mjs` (Create)
*   `tests/database.test.mjs`：验证 `notes`/`note_links`/`campaign_sheets` 删除触发 `room_delete_signals` 自增、`gm_only` 角色卡删除不触发自增、整房级联删除无外键错误、非成员不可 `SELECT` `room_delete_signals`。
*   `tests/realtimeGovernance.test.mjs`：验证 `RoomSyncHub` 单频道复用与抖动重连、`boardStore` `refresh()` 与 `scheduleRefresh()`、`sessionStore` + `classifyAuthSessionError` 瞬时网络保留 vs 鉴权失败登出、`sheetStore` 200ms 合并/净零取消/写屏障保留远端 409/Realtime-before-HTTP 防重算/局部回滚/`flushPendingWrites()`/`saveCore` 串行化。

*   **Checkpoint 1**: `npm run check`、`npm run build`、`npm test` 全部通过（含 23 个既有测试 + 新增测试）。

---

### Phase 2: 移动端 PL 壳层、WebGPU 5 态档位、双指手势与自动化矩阵（25 文件）

#### P2-1. `index.html` (Modify) & `vite.config.js` (Modify) & `package.json` (Modify)
*   `index.html`：`<meta name="viewport">` 补全 `viewport-fit=cover`。
*   `vite.config.js`：`build.sourcemap` 设为 `isStaging ? "hidden" : false`。
*   `package.json`：新增脚本 `"check:mobile": "node scripts/verify-mobile.mjs"`。

#### P2-2. `src/lib/mobile/deviceEnvironment.ts` (Create) & `src/ui/ViewportStageProvider.tsx` (Create)
*   `deviceEnvironment.ts`：实现 `detectDeviceEnvironment()` 与 URL 参数逃生舱（`?ui=desktop`/`?ui=mobile`/`?debug=1`/`?demo=1&role=pl&surface=terminal`），确保桌面无触控 `390×844` 恒定维持 `"desktop"`。
*   `ViewportStageProvider.tsx`：导出 `ViewportStageProvider` 与 `useViewportStage()`，同步 `data-device-ui`/`data-orientation`/`data-input`/`data-viewport-tier` 与安全区/视口 CSS 变量，管理竖屏可关闭轻提示，并向 `diagnosticsRegistry` 注册 `mobile` 切片。

#### P2-3. `src/domain/interactionPolicy.ts` (Create) & `src/lib/input/pinchZoomTracker.ts` (Create)
*   `interactionPolicy.ts`：实现 `resolveInteractionPolicy({ effectiveRole, deviceClass, temporaryUnlock })` 全真值表。
*   `pinchZoomTracker.ts`：实现约 80 行共享 `PinchZoomTracker`（双指锚点缩放 + 中点平移 + `onPinchStart` 中止拖拽 + 3 指忽略保护）。

#### P2-4. `src/data/localRepository.ts` (Modify)
*   支持读取 URL 演示参数 `?demo=1&role=pl&surface=terminal`（默认保持现有 `gm`/`physical` 不变），支撑自动化矩阵免后端验证 PL 与 `terminal` 场景。

#### P2-5. `src/engine/renderer.js` (Modify) & `src/scene/runtime/app.js` (Modify) & `src/scene/webgpuLifecycle.ts` (Create)
*   `renderer.js`：接收移动端渲染档位（`low-power` 优先回退默认、钳制 `maxTextureDimension2D`、移动端省略 `COPY_SRC`）；上报 `adapterInfo`/`uncapturederror`/`device.lost`；在 `copyExternalImageToTexture` 捕获 `SecurityError` 时通知诊断回调。
*   `src/scene/runtime/app.js`：透传 `CounterScene` 提供的渲染档位参数至 `Renderer.create`。
*   `webgpuLifecycle.ts`：声明 `SceneProfile`、无状态 `probeWebGpuAdapter()` 与 5 态 `WebGPUController`（`idle | loading | ready | unsupported | lost` + `recoveryExhausted`，前台最多 2 次退避重建并重放快照与 `viewCam`，注册 `gpu` 切片）。

#### P2-6. `src/scene/CounterScene.js` (Modify) & `src/scene/MapProjection3D.js` (Modify) & `src/scene/SurfaceMenu3D.js` (Modify) & `src/scene/SurfaceClock3D.js` (Modify) & `src/scene/NoteField.js` (Modify) & `src/ui/FallbackBoard2D.tsx` (Modify)
*   `CounterScene.js`：接入 `SceneProfile`（移动端 `samples: 1`、DPR `1.5`/`1.25`、阴影 `1024×1024`、停用 `dust`/`gobo.cloudsEnabled`/`SurfaceClock3D`/`clockAtmosphere` 空转与临满危机钟脉冲、跳过 GPU 读回截屏）；保留 `setSuspended` 原义并新增正交 `setRenderPaused(paused)`（在 `visibilitychange`、`setShellKind` 与 `app.setFrameloop` 生效）；新增视觉对齐方法 `setPullRingAnchorCss` 并关闭移动端画布侧拉环下拉；接入 `PinchZoomTracker` 与 `pointercancel` 回滚；透传 `surfaceMenu.setSuppressed`。
*   `MapProjection3D.js`：构造时不下载 9 张 1K 卷轴 PBR 贴图，提供幂等 `ensureScrollTexturesLoaded()`（失败清除在途 Promise 可重试），保持 `getClothPlaceholders()` 兼容。
*   `SurfaceMenu3D.js`：新增持久 `setSuppressed(boolean)`，压制态阻止 `setRouteHidden(false)` 复活并清空命中与诊断输出。
*   `SurfaceClock3D.js`：新增持久 `setSuppressed(boolean)`，压制态停止 1Hz 计时器并隐藏表盘与命中。
*   `NoteField.js`：接入 `InteractionPolicy.canDragNotes`，锁定态解除「仅在未命中卡片时允许平移」的限制。
*   `FallbackBoard2D.tsx`：在 `BoardCallbacks` 中补充可选 `canDragNotes?: () => boolean` 类型声明以对齐 `Board.tsx` 桥接签名。

#### P2-7. `src/ui/styles.css` (Modify) & `src/ui/mobile.css` (Create) & `src/ui/MobileTopBar.tsx` (Create) & `src/ui/MobileWebGpuUnsupportedView.tsx` (Create)
*   `styles.css`：保持无层，仅将 `@media (max-width: 760px) .tray-overlay-panel` 与 `.tray-clock-preset-chip` 限定为 `html:not([data-device-ui="mobile"])`。
*   `mobile.css`：由 `src/main.tsx` 末位导入，所有选择器前缀 `html[data-device-ui="mobile"]`，覆盖矮横屏/竖屏安全区、`>=16px` 表单控件、`.tray-auth-stage` 滚动、`touch-action: none`、双岛顶栏与竖屏底栏、核心热区尺寸。
*   `MobileTopBar.tsx`：实现横屏中空双岛（`<= 700px` 折收 `检索` 至 `更多`）、竖屏上下分流底栏及规范锚点 `(50%, safeTop + 24px)` 的唯一 `48×48px` DOM 拉环 `<button aria-label="打开战术地图">`。
*   `MobileWebGpuUnsupportedView.tsx`：渲染移动端 `physical` 无 WebGPU 换浏览器引导页与 `device.lost` 超限手动重建恢复视图（均含「复制脱敏诊断 JSON」与「返回房间大厅」）。

#### P2-8. `src/main.tsx` (Modify — Phase 2 Delta) & `src/ui/Board.tsx` (Modify — Phase 2 Delta) & `src/ui/RoomLobby.tsx` (Modify — Phase 2 Delta)
*   `main.tsx`：包裹 `ViewportStageProvider`、末位导入 `./ui/mobile.css`、持有 5 态 `WebGPUController`（移动端仅进 `physical` 房启动），并在上游移动端令 `effectiveIndentRect = null`。
*   `Board.tsx`：解析 `effectiveRole` 与 `InteractionPolicy`；上游移动端令 `effectiveIndentRect = null`；无 WebGPU 或 `lost && recoveryExhausted` 时渲染 `MobileWebGpuUnsupportedView`（绝不挂载 `.fallback-board`）；挂载 `MobileTopBar` 并绑定 `onPullRingTap -> setMapMounted(true); setMapOpen(true)`；全屏地图/阅读器/角色卡打开时调用 `setRenderPaused(true)`；适配内联房间投骰抽屉（常用预设一键即投 + 吸底主按钮）。
*   `RoomLobby.tsx`：当移动端且列表含 `physical` 房间时惰性运行 `probeWebGpuAdapter()`，不支持则取消自动入 `physical` 房并在 3D 房间卡片加兼容性标记。

#### P2-9. 公共浮层、阅读/时钟/角色卡与 Terminal 适配
*   `src/ui/TrayOverlay.tsx`、`src/ui/PaperDialog.tsx`、`src/ui/ArchiveDrawer.tsx`、`src/ui/ClueSearchOverlay.tsx`、`src/ui/AccessGate.tsx`：移动端安全区尺寸与滚动、移除底部 `168–186px` 留白与挂载自动 `.focus()`。
*   `src/ui/PhysicalClockFxOverlay.tsx`：仅当 `Boolean(alert)` 时注册至 `Board.tsx` 的 `dismissStack`，支持矮屏滚动与 ≥44×44px 关闭钮。
*   `src/ui/ClockDialog.tsx`：移动端首屏展示只读活跃事件钟总览，锁定态收起编辑操作。
*   `src/ui/NoteReaderOverlay.tsx`：新增栈式「← 返回上一条」，删除/归档移入溢出菜单。
*   `src/ui/AccountDialog.tsx`：增加「复制脱敏诊断 JSON」与「切换桌面视图（`?ui=desktop`）」入口。
*   `src/features/sheets/ui/SheetDetailPanel.tsx`、`src/features/sheets/ui/PhysicalSheetDetailPanel.tsx`（配合 `src/ui/mobile.css` 中对 `genericPlugin` 渲染出的 `.sheet-step-btn` / `.phys-ledger-step-btn` 热区样式覆盖）：移动端折叠装饰大图与静态表单、`delta_value` 步进钮扩大至 ≥44×44px 并隔离删除钮、CAIN 分段控件扩大至 ≥40×40px、关闭时调用 `sheetStore.flushPendingWrites()`。
*   `src/features/terminal-os/TerminalDesktop.tsx`、`src/features/terminal-blueprint/CadMapCanvas.tsx`、`src/features/terminal-blueprint/CadMapWindow.tsx`：移动端 `standalone-2d` 禁用 `feDisplacementMap`、单条紧凑顶栏 + 三态 `.term-os-console` 覆层（默认 `collapsed` 保留 `VEIL-COMMS` 预览）、接入 `PinchZoomTracker` + `pointercancel` 回滚 + 锁定平移降级与己方棋子按住 `>= 180ms` / 选中起拖（向上偏移 `24px`）、蓝图画布净高 ≥70%。
*   `src/ui/TacticalMapView.tsx` (Phase 2 Delta)：新增 `presentationMode: "projected3d" | "desktopFallback2d" | "mobileFullscreen2d"`，移除硬编码 `const framed = true`，移动端全屏展示并带 ≥44×44px「返回台面」钮且联动 `setRenderPaused`。

#### P2-10. `tests/mapProjection.test.mjs` (Modify) & `tests/mobileCore.test.mjs` (Create) & `scripts/verify-mobile.mjs` (Create)
*   `tests/mapProjection.test.mjs`：验证构造阶段 0 卷轴贴图下载、`getClothPlaceholders()` 兼容、`ensureScrollTexturesLoaded()` 懒加载与失败重试。
*   `tests/mobileCore.test.mjs`：覆盖多维度设备判定（含桌面无触控 `390×844` → `"desktop"` 与 `?ui=` 覆盖）、`InteractionPolicy` 9 格真值表、`PinchZoomTracker`（含 3 指忽略与 `item-drag -> pinch` 取消回滚）、`WebGPUController` 5 态与 2 次有界自愈。
*   `scripts/verify-mobile.mjs`：自动化运行 L2 移动端 Playwright 矩阵（详见 `Verification Plan`）。

*   **Checkpoint 2**: `npm run check`、`npm run build`、`VITE_APP_ENV=staging npm run build`、`npm test`、`npm run check:browser`、`npm run check:mobile` 全部通过。

---

### Phase 3: 物理战术地图云端联机、服务端脱敏与旧图迁移（13 文件）

#### P3-1. `supabase/migrations/20261217010000_physical_tactical_maps.sql` (Create)
*   创建私有桶 `campaign-maps`（`public = false`、`4194304` 字节、MIME 仅限 `image/webp` & `image/jpeg`）、`private.storage_map_scene_id`、锚定路径正则、`private.map_storage_quota_available`（`< 30` 对象且房间 `active`）与分命令 `storage.objects` RLS。
*   创建 `public.tactical_map_scenes`（含显式 `SELECT` RLS 与排序索引）、`private.tactical_map_scene_bodies`、`private.tactical_map_tokens`（含场景/归属索引）、`public.tactical_map_sync`（`campaign_id PK`，显式 `SELECT` RLS，条件加入 `supabase_realtime` publication）。
*   实现 `private.tactical_point_is_revealed`（v1 `rect` 顺序 `reveal`/`cover`）、`private.bump_tactical_map_sync`（可见性门控）与 4.3 节全部 `SECURITY DEFINER` RPC（含 `p_as_player`、全部错误码、Payload 体积/数量上限、`owner_user_id = v_actor` + 迷雾校验、单行 `FOR UPDATE`、SQL 原子 `PinItem.targetMapId` 重写与非 UUID `noteId` 清洗）。

#### P3-2. `src/lib/imageTranscoder.ts` (Create) & `src/features/sheets/data/portraitImage.ts` (Modify)
*   抽取参数化前端图片转码器（`{ maxEdge, maxBytes, qualityLadder, edgeLadder }`），`portraitImage.ts` 改为预设包装，物理战术地图使用 `{ maxEdge: 2560, maxBytes: 4 MiB }` 单档转码。

#### P3-3. `src/features/map/types.ts` (Modify) & `src/features/map/fogMath.ts` (Create) & `src/features/map/supabaseTacticalMapRepository.ts` (Create) & `src/features/map/localTacticalMapRepository.ts` (Create)
*   `types.ts`：为 `TokenItem` 增 `ownerUserId`/`revision`，为 `MapScene` 增 `playerImagePath`/`gmImagePath`/`isUnlocked`/`bodyRevision`/`legacyClientId`，定义 `TacticalMapRepository`。
*   `fogMath.ts`：提供与数据库 `private.tactical_point_is_revealed` 同源的前端 `rect` 迷雾点可见性判定函数，供 `mapStore.ts` 过滤隐藏/迷雾下棋子广播。
*   `supabaseTacticalMapRepository.ts`：实现先建图后上传、Storage 清理、`createSignedUrlCache({ ttlSeconds: 3600 })`、全套 RPC 调用，并经由 `RoomSyncHub` 订阅 `tactical_map_sync` 与 `tactical_token_drag`/`tactical_ping`。
*   `localTacticalMapRepository.ts`：封装 `?demo=1` 本地仓储（内置含己方棋子与敌方棋子的演示场景）及旧 `veilboard:tactical-maps:v2:${campaignId}` 只读读取器与迁移标记键。

#### P3-4. `src/features/map/mapStore.ts` (Modify) & `src/features/map/MapCanvasEngine.ts` (Modify)
*   `mapStore.ts`：基于 `TacticalMapRepository` 重构并向 `diagnosticsRegistry` 注册 `tacticalMap` 诊断切片；`bodyUndoStack` 仅快照场景体不含 `tokens`；新建实体用 `crypto.randomUUID()`；拖拽广播 `<= 12 Hz` 且禁止广播 `hidden` 或未揭示迷雾下棋子；松手提交 `move_tactical_token`；实现「先 `import_legacy_tactical_maps` → 再上传绑定底图」的 GM 专属幂等旧图导入。
*   `MapCanvasEngine.ts`：全部 `new Image()` 置 `crossOrigin = "anonymous"`；稳定 `storagePath` 自适应 LRU（移动端 `2` / 桌面端 `4`，关闭 `mobileFullscreen2d` 释放位图）；`onerror` 驱逐 URL 缓存并每路径最多自动重签重试 1 次；接入 `PinchZoomTracker`、`pointercancel` 回滚、`InteractionPolicy` + `ownerUserId` + `locked` 校验及按住 `>= 180ms` / 选中拖棋（向上偏移 `24px`）。

#### P3-5. `src/ui/Board.tsx` (Modify — Phase 3 Delta) & `src/ui/TacticalMapView.tsx` (Modify — Phase 3 Delta)
*   `Board.tsx`：将 `TacticalMapStore` 归属权提升至 `Board.tsx`（随房间创建并复用 `RoomSyncHub`，场景体打开时懒拉取），透传 `tacticalMapStore`、`demo`、`members`、`currentUserId`、`effectiveRole` 至 `TacticalMapView`。
*   `TacticalMapView.tsx`：接入云端 `tacticalMapStore`、属性面板与工具栏角色/归属守卫（GM 端支持为棋子分配 `ownerUserId`），以及 GM 专属旧本地地图非阻塞手动导入条（PL 仅见只读提示）。

#### P3-6. `tests/database.test.mjs` (Modify — Phase 3 Delta) & `tests/tacticalMapSync.test.mjs` (Create)
*   `tests/database.test.mjs`：验证 `campaign-maps` 桶策略（`anon` 全拒、非规范路径/MIME/配额超限拒、`%/gm-%` 限 GM、`%/player-%` 校验场景解锁）、`get_tactical_map_scene` 对 `gm_image_path`/`hidden`/未揭示 `rect` 迷雾内 Token/Pin/Drawings 的服务端脱敏、`move_tactical_token` 归属权/迷雾阻断/`TOKEN_CONFLICT` 且不调用 `lock_campaign`、删除最后一张地图仍触发 `catalog_rev` 更新、锁定/隐藏变更不泄漏信号，以及 `import_legacy_tactical_maps` 幂等性与 SQL 内 `PinItem.targetMapId` 重写。
*   `tests/tacticalMapSync.test.mjs`：验证共享转码器尺寸/体积上限、`bodyUndoStack` 隔离 `tokens`、`MapCanvasEngine` `crossOrigin` + 自适应 LRU（`2`/`4`）与 `onerror` 单次重签重试、先建图后上传旧图迁移顺序及隐藏/迷雾棋子禁播。

*   **Checkpoint 3**: 完整执行下方 L1 + L2 + L3 全部门禁。

### Verification Plan

*   **Static Type Check & Build**:
    *   `npm run check`（`tsc --noEmit`，零类型错误）
    *   `npm run build`（生产构建不生成 sourcemap）
    *   `VITE_APP_ENV=staging npm run build`（验证 staging 产出 `dist/assets/*.map` 且 JS 末尾不含 `sourceMappingURL` 注释）
*   **L1 Unit & PGlite Database Integration Tests**:
    *   `npm test`（在离线 PGlite 中完整顺序回放所有 SQL 迁移并运行既有 23 个测试 + `mobileCore.test.mjs`、`realtimeGovernance.test.mjs`、`tacticalMapSync.test.mjs`、`database.test.mjs`、`mapProjection.test.mjs`）
    *   `node --experimental-strip-types --experimental-test-coverage --test tests/mobileCore.test.mjs tests/realtimeGovernance.test.mjs tests/tacticalMapSync.test.mjs`（核查 `deviceEnvironment.ts`、`interactionPolicy.ts`、`pinchZoomTracker.ts`、`roomSyncHub.ts`、`sheetStore.ts`、`imageTranscoder.ts` 关键分支均被覆盖）
    *   `npm run supabase:push:staging:dry`（需配置 staging 凭据；用于预演校验远程迁移顺序与待应用清单，SQL 语法正确性由离线 PGlite 完整回放验证）
*   **L2 Automated Browser Regression & Mobile Matrix (Playwright)**:
    *   **PC 零回归红线**：`npm run check:browser`（`node scripts/verify-browser.mjs`，包括桌面 `1440×900` 3D 模式与桌面非触控 `390×844` `?demo=1&fallback=1` 用例 100% 原样通过，不放宽断言）。
    *   **移动端自动化矩阵**：`npm run check:mobile`（`node scripts/verify-mobile.mjs`），在有头/无头 Chromium 下区分 WebGPU 开启（Linux SwiftShader/Vulkan 启动参数，沿用 `verify-browser.mjs` 静态服务与 Supabase 路由 mock）与关闭（`--disable-webgpu`）两类上下文，覆盖 10 个核心矩阵单元：
        1.  `844×390` 触控 + WebGPU + PL + `physical`（中空双岛不遮挡拉环、点击 DOM 拉环打开全屏 2D 地图且 `renderPaused === true`、地图净高 ≥70%、静止 ≤1.5s 后停帧、`activeChannelCount` 诊断结构正常）；
        2.  `667×320` 窄横屏触控 + WebGPU + PL + `physical`（右岛自动折收 `检索` 至 `更多`、零横向溢出、按钮 ≥40×40px）；
        3.  `390×844` 竖屏触控 + WebGPU + PL + `physical`（竖屏轻提示可关闭持久化、底部拇指栏无溢出、登录/大厅/阅读器/角色卡可滚动、输入框 `font-size >= 16px`）；
        4.  `844×390` 触控 + `--disable-webgpu` + Mock 认证大厅（含 `physical` + `terminal` 房：取消自动进入 `physical`、3D 房显示兼容标记、点击 `physical` 渲染 `MobileWebGpuUnsupportedView` 且 DOM 无 `.fallback-board`、返回大厅可进入 `terminal` 房）；
        5.  `844×390` 触控 + PL + `terminal`（满屏 `standalone-2d`、`.term-os-console` 默认折叠、打开 `CAD-MAP` 净高 ≥70%）；
        6.  `844×390` 触控 + GM + `physical`（默认锁定编辑、点「临时解锁编辑」可打开编辑工具、刷新后自动回锁）；
        7.  `844×390` 触控 + `?ui=desktop`（验证逃生舱切回桌面布局）；
        8.  `844×390` 触控 + `physical` 战术地图（拖动己方棋子成功、`pointercancel` 回滚、拖动敌方棋子降级平移）；
        9.  `844×390` 触控 + 角色卡步进连点（无数值回跳、步进按钮 ≥44×44px）；
        10. 桌面非触控 `390×844` 交叉抽检（确认 `data-device-ui="desktop"`）。
*   **L3 Real-Device Manual Gate（上线前必过，三款目标手机浏览器实测）**:
    *   在 **iOS Safari**、**Android Chrome**、**夸克浏览器** 真机上执行可复现验收项：
        1.  **安全区与顶栏**：刘海/灵动岛与底部手势条不遮挡中空双岛顶栏、竖屏底栏与顶部 3D 黄铜拉环；
        2.  **拉环开图与双指缩放**：横屏轻点拉环直接展开全屏 2D 战术地图、双指缩放与单指平移正常，点击「返回台面」后 3D 台面恢复响应且无卷轴白幕残影；
        3.  **跨端物理地图联机**：PC GM 上传自定义玩家底图 + GM 秘图、绘 `rect` 迷雾并分配棋子 → PC 3D 白幕渲染正常（`textureCopySecurityErrorCount === 0`）、手机 PL 抓包与界面均无 `gm_image_path`/隐藏实体/迷雾下实体、PL 拖动己方棋子后 PC GM 收到更新且 GM 执行 `bodyUndoStack` 撤销不回滚 PL 棋子；
        4.  **步进写合并 + 弱网 + 上下文丢失**：手机 PL 1.5s 内连点 5 次步进钮并立即切换飞行模式/切后台 30s 后恢复网络返回前台 → 数值无回跳且与服务端一致、仅展示非阻塞恢复提示而不踢出登录；通过 `?debug=1` 调试按钮主动触发 `device.lost` → 返回前台自动重建 3D 台面（连续超 2 次后展示手动重建视图）；
        5.  **无 WebGPU 浏览器路径**：在禁用 WebGPU 的移动浏览器环境（如关闭 Safari Feature Flag 的 iOS Safari 或未启用 WebGPU 的 Android 夸克）完成登录、选房进入 `terminal` 房间，点击 `physical` 房触发换浏览器引导页并点击「复制脱敏诊断 JSON」验证剪贴板输出无敏感令牌。

--------------------------------------------------------------------------------

*Drafted with EGM*
