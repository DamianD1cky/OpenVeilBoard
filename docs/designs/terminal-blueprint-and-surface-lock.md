# 房间台面模式锁定与 2D 终端工程蓝图模块（CAD-MAP）设计文档

*   **Author**: OpenVeilBoard Engineering
*   **Date**: 2026-12-14
*   **Status**: Revised (Post-EGM Full Review)

---

## Overview

本设计文档规划 OpenVeilBoard 的两层增量能力演进：

1.  **Layer 1 — 房间级台面模式锁定（Room Surface Mode Lock）**：将房间桌面范式（`physical` 3D 真实桌游台面 vs `terminal` 2D 复古 CRT 终端 `VEIL-OS`）从客户端 `localStorage` 升级为单一事实源数据库配置（`public.campaign_settings.surface_mode`）。支持单个 GM 名下不同房间各自锁定不同台面，并经由服务端 RPC 原子建房/切换与全房实时同步；PL（角色字面量 `"player"`）与 Observer（`"observer"`）不可跨模式切换，仅保留当前模式内的本地视觉配色偏好。
2.  **Layer 2 — 2D 终端原生矢量工程蓝图模块（`CAD-MAP`）**：面向冷战、地下掩体与复古地铁题材跑团，在 `terminal` 模式房间内新建独立模块 `src/features/terminal-blueprint/`。用户从 `VEIL-OS` 顶栏菜单或底部 DOS 控制台打开后，蓝图占据完整 CRT 工作区（`.term-os-viewport`），支持多蓝图、多楼层、纯 1 格实体墙挖空自动拼接双线走廊建筑墙（下文简称“双线墙”，视觉类似经典街机迷宫双轮廓线）、X/Y 轴对称镜像、冷战矢量图章、三态防爆门、等宽文字标签、区域迷雾、雷达棋子（含 GM 隐藏威胁）、临时雷达 Ping 与 GM 高对比 PNG 导出；全链路持久化到 Supabase 并通过单张房间级信号表完成多人实时同步与服务端迷雾裁剪。

> **对基线评估文档的取代声明**：本文档正式取代 `docs/designs/terminal-mode-feature-assessment.md` 中“同房 GM 与 PL 各自自由切换 3D/2D 视图”的前提假设，确立全房同台面一致性；原评估文档中的“地图内浏览/关联线索便签图钉”延后至 V2（见 `Future Improvements`）。

---

## The Problem

1.  **台面范式缺乏房间级权威状态，跨房间串台且易被玩家误切**：当前台面模式仅存于浏览器本地存储与全局键 `LAST_SURFACE_KEY`，同一 GM 创建多个房间时无法为每个房间分别固定 3D 台面或 2D 终端；PL 与 Observer 可在主题抽屉、DOS 命令或退出按钮中自行跨模式切换，导致同桌成员看到的桌面介质不一致。
2.  **现有地图模块仅面向 3D 幕布栅格影像，缺乏 2D 终端矢量制图与多人持久化**：现有 `src/features/map/` 与 `TacticalMapView.tsx` 属于拉幕式栅格影像与沙盘投影工具，仅存 `localStorage`，无数据库持久化、无多人同步，也无法在 `VEIL-OS` 工程终端内快速现场绘制冷战/地下多楼层几何蓝图。
3.  **跑团地下探索对保密边界有硬性要求**：若将完整蓝图、未解锁楼层或 GM 隐藏伏击点直接写入玩家可读表或前端遮罩，PL 可通过浏览器抓包提前获知暗区通道与隐藏威胁，破坏跑团探索体验。

---

## Goals

*   **G1 — 单 GM 多房间独立台面模式与全员锁定**：GM 可创建多个房间并分别为每个房间原子设定 `physical` 或 `terminal` 模式；配置落库至 `public.campaign_settings.surface_mode` 并实时同步至全员。非 GM 角色在主题抽屉、DOS 命令、路由与本地存储四条路径均无法跨模式切换，同时仍可自由切换当前模式内的本地视觉偏好（如 CRT 磷光色 `green` / `amber` / `ice`）。
*   **G2 — 终端工作区一体化地图入口与无干扰编辑**：在 `terminal` 房间内，点击 `VEIL-OS` 顶栏 `地图` 按钮或输入 DOS 命令 `map` 即在 CRT 工作区（`.term-os-viewport`）打开占满视口的 `CAD-MAP`，保留顶栏菜单、自动折叠的底部 DOS 控制台（持续可用聊天、掷骰、时钟提示）与临界事件时钟弹窗（`TerminalClockInterruptModal`），并提供收起/关闭返回线索板；打开地图期间关闭祖先屏幕容器的 `#term-crt-beam-glitch` SVG 位移滤镜与屏幕抖动。
*   **G3 — 多蓝图与多楼层矢量制图闭环**：单房间支持创建、切换与管理多张独立蓝图（上限 12 张），每张蓝图支持多楼层（上限 8 层，如 `B1`/`B2`/`B3`）与面向 PL 的独立解锁开关。GM 可使用纯 1 格实体墙挖空模型完成网格笔刷、矩形房间、走廊绘制与 X/Y 中心轴对称镜像，由前端 8 邻域内核确定性生成双线墙；支持 9 类冷战/地下矢量图章、三态防爆门（`open`/`closed`/`locked`，含显式 `orientation` 与前端孤立门清理）、等宽文字标签、迷雾遮罩、雷达棋子（含 GM 隐藏威胁）、GM 高对比 PNG 导出与仅作用于结构层的 GM 撤销/重做。
*   **G4 — 明确的 V1 角色权限边界**：
    *   **GM（`"gm"`）**：拥有房间台面模式控制、蓝图/楼层/结构/门态/迷雾/全部棋子（含隐藏威胁）的读写权限与高对比 PNG 导出权限。
    *   **PL（`"player"`，V1 基础行为）**：仅可查看已解锁的蓝图与楼层、在已揭示可行走区域内拖动归属本人的公开雷达棋子、发送临时雷达 Ping；V1 不提供 PNG 导出。
    *   **Observer（`"observer"`，旁观者）**：仅可只读查看已解锁的蓝图与楼层，不可拖动棋子、不可发送 Ping、不可导出 PNG、不可见隐藏威胁与锁定内容。
*   **G5 — 服务端全链路防泄露**：未解锁蓝图、未解锁楼层、GM 隐藏威胁与未揭示迷雾内的房间/门/图章/标签/棋子在服务端按 schema 隔离、权限回收、RLS 与 `get_blueprint_floor` 按位裁剪过滤，未揭示暗区几何位在响应载荷中恒为 `0`；客户端对已揭示通道与暗区的交界边绘制**断电虚线截断边**，不伪造实心墙。
*   **G6 — 极简高响应多人同步与可观测性**：蓝图通道与现有线索板 `boardStore` 完全解耦；全部表变更通过单张轻量房间级信号表 `public.blueprint_sync` 驱动客户端节流拉取（无跨表 RLS 订阅、无无过滤 `DELETE` 订阅、无客户端伪造删除广播）；结构变更按整笔压缩位集（`64×48` 双位图 Base64 ~1.02 KB，`96×64` 双位图 Base64 ~2.05 KB）以单调整数 `revision` 乐观锁与前端单飞行合并队列提交；棋子落库走单行 `FOR UPDATE`（不锁 `campaigns`）；瞬时拖拽预览与雷达 Ping 仅作非权威 Broadcast；通过独立于 WebGPU 的 `src/lib/diagnosticsRegistry.ts` 提供统一诊断与断线重连快照自愈。
*   **G7 — 增量迁移安全与 Demo 模式可用**：通过两份可独立验证与上线的纯增量 SQL 迁移交付（均晚于 `20261214000000_character_sheets.sql`），兼容 `scripts/supabase-push-management.mjs` 事务包装与 PGlite `tests/database.test.mjs` 回放；`?demo=1`（本地无后端演示模式）具备同接口本地仓库、内置冷战地铁两层示例蓝图及 GM 的“PL 视角预览”开关。

---

## Non-Goals

*   **NG1 — 自由浮动/拖拽/缩放的多窗口桌面管理器**：不做 OS 浮动小窗，坚持单工作区全视口切换。
*   **NG2 — V1 阶段扩展 PL 协作工具与蓝图-线索联动**：PL 自由标注/涂鸦图层、自定义测距/面积测量、动态射线视线计算、PL PNG 导出以及蓝图与线索便签双向图钉联动均不纳入 V1。
*   **NG3 — 改造或合并现有 3D 真实台面地图**：不修改 `TacticalMapView` 的幕布式栅格/沙盘架构，不为 3D 栅格地图新增多人同步，也不提供 3D 栅格图与 2D 矢量蓝图的自动互转。
*   **NG4 — 工业级通用 CAD 功能**：不支持自由贝塞尔曲线、任意角度斜墙、DXF/DWG 导入导出或自动寻路/物理光照模拟。
*   **NG5 — 零厚度独立边墙层**：V1 采用纯 1 格实心墙挖空模型，不引入独立边墙（edge-wall）数据结构。

---

## Resolved Decisions

*   **D1（原 OQ1）— 单层网格硬上限与预设档位**：服务端硬上限锁定为 **`16 <= grid_w <= 96`**、**`16 <= grid_h <= 64`**；新建楼层提供三档预设——紧凑掩体 `48×32`、标准默认 `64×48`、大型地铁枢纽 `96×64`。
*   **D2（原 OQ2）— V1 PNG 导出权限**：V1 高对比 PNG 导出**仅限 GM（`role === "gm"`）**；PL 与 Observer 工具栏隐藏导出入口，PL 脱敏导出延后至 V2。

---

## Critical User Journeys (CUJs)

### CUJ 1: GM 创建多房间锁定不同台面，PL 入房保持同台面并自选磷光色

*   **Given**: GM 已登录并在房间大厅（`RoomLobby`），名下已有 1 个 `physical` 房间；一名 PL 浏览器 `localStorage` 中先前保存过 `physical` 台面偏好。
*   **When**: GM 新建房间 B 并选择台面模式 `terminal`（调用原子建房 RPC）；PL 通过房间 B 的邀请码加入房间，尝试在主题抽屉切换台面或输入 DOS 命令 `physical` / `exit`，再输入 `theme amber` 调整个人 CRT 磷光色。
*   **Then**:
    *   大厅列表分别显示房间 A（3D 台面）与房间 B（2D 终端）标签；
    *   PL 进入房间 B 时首帧即以 `room.surfaceMode` 初始化并加载 `VEIL-OS` 2D 终端，不受其 `localStorage` 历史模式影响；
    *   PL 主题抽屉不显示跨模式切换项，DOS 命令返回权限提示且 `completeDosInput` 过滤 `physical`/`exit`；
    *   PL 的 `theme amber` 仅更改其本人 CRT 配色，不改变同房其他成员视觉偏好。

### CUJ 2: GM 在 2D 终端绘制多楼层冷战地下蓝图并逐步解锁推进

*   **Given**: GM 与 PL 同处于一个 `terminal` 模式房间，桌面正运行事件时钟脉冲效果。
*   **When**: GM 点击顶栏 `地图`（或输入 `map`）打开占满 CRT 工作区的 `CAD-MAP`，新建蓝图“7 号地铁掩体”及 `B1`、`B2` 两层，开启 X 轴对称绘制大厅与走廊、放置冷战图章、在 1 格通道墙槽嵌入锁闭防爆门、部署隐藏伏击棋子，最后仅解锁蓝图与 `B1` 的入口扇区迷雾。
*   **Then**:
    *   打开 `CAD-MAP` 期间，祖先屏幕容器暂停 `#term-crt-beam-glitch` 位移滤镜与抖动，画布细线与点击命中无偏移；
    *   顶部菜单与 3 行紧凑态底部 DOS 控制台保持可用，若时钟触顶，临界中断弹窗（`TerminalClockInterruptModal`）正常覆盖显示；
    *   GM 收起地图（保留当前楼层与视口缩放）或关闭地图（重置临时工具状态）均可立即返回线索板；
    *   PL 端收到信号表更新后仅看到 `B1` 的已揭示扇区（暗区交界显示断电虚线截断边，未揭示区域几何位在服务端响应中恒为 `0`），看不到未解锁的 `B2` 与隐藏伏击棋子；GM 在暗区增删结构时不触发 PL 侧公开楼层版本号跳变。

### CUJ 3: PL 在已解锁楼层拖动个人棋子并发送临时雷达 Ping

*   **Given**: GM 已解锁 `B1` 入口扇区并将一枚 `pc` 棋子的 `owner_user_id` 设为 PL-A。
*   **When**: PL-A 拖动自己的棋子在已揭示可行走走廊内移动并松手，随后点击某扇防爆门发送临时雷达 Ping；同房 PL-B 尝试拖动 PL-A 的棋子。
*   **Then**:
    *   拖动期间，同房成员以 10–15 Hz 节流 Broadcast 看到平滑的瞬时拖拽预览；松手后单行 `move_blueprint_token` 落库并通过信号表对齐权威坐标，不与 GM 正在进行的房间级锁操作冲突；
    *   PL-A 的雷达 Ping 以纯 Broadcast 渲染约 2.6 秒扩散波纹后自动销毁，零写库；
    *   PL-B 拖动 PL-A 棋子被界面阻止，即使直接调用 RPC 也会被服务端以 `TOKEN_NOT_OWNED` 拒绝；PL-A 将棋子拖入暗区或实心墙会被服务端以 `BLUEPRINT_INVALID_MOVE` 拒绝并回滚。

### CUJ 4: 旁观者只读查看与弱网断线重连自愈

*   **Given**: 一名 `observer` 与一名 PL 在 `CAD-MAP` 中查看 `B1`；期间发生 15 秒网络中断，GM 在断网期间删去了一枚公开棋子、将防爆门切换为 `open` 并重新锁定了 `B2`。
*   **When**: `observer` 尝试拖动棋子或发 Ping；随后网络恢复。
*   **Then**:
    *   `observer` 界面仅显示查看/平移/缩放与已解锁楼层切换控件，无导出/编辑/Ping 入口；任何绕过 UI 直接调用写 RPC 的行为均被服务端强拒绝（Broadcast 属非权威瞬时视觉通道，见 `Risks & Mitigations`）；
    *   断网期间状态栏显示 `SYNC: RECONNECTING`；重连进入 `SUBSCRIBED` 后自动重拉目录与当前楼层权威快照，已删棋子消失、门态更新为 `open`、重锁楼层从目录移除，状态栏恢复 `SYNC: OK · REV N`。

### CUJ 5: GM 房内切换房间台面模式时的二次确认与安全清理

*   **Given**: GM 与 PL 正在 `terminal` 房间查看 `CAD-MAP`（处于 `/map` 路由），GM 决定将该房间切回 `physical` 3D 台面。
*   **When**: GM 在主题抽屉或 DOS 控制台触发切换，在二次确认弹窗确认“3D 栅格图与 2D 矢量蓝图独立保存、不会互转”。
*   **Then**:
    *   服务端 `set_campaign_surface_mode` 原子更新 `public.campaign_settings.surface_mode`；
    *   在线全员经 `campaign_settings` Realtime 同步切回 3D 真实台面，并自动执行清理（关闭地图状态、退出 `/map` 路由避免意外弹出 `TacticalMapView`、重置线索连线临时态、销毁蓝图 Realtime 频道并清空 `blueprintStore` 状态）。

---

## Technical Plan (Architecture)

> **关键代码库术语说明**：`CounterScene` 为现有 WebGPU 3D 物理桌游台面渲染器；`private.lock_campaign(campaign_id, role)` 为现有带行锁与角色校验（非目标角色抛 `CAMPAIGN_ROLE_REQUIRED`）的写守卫；`private.require_active_campaign_write(campaign_id)` 为现有无房间行锁的活跃房间写守卫；`linkStart`/`quickEdge` 为线索板拖拽连线的临时交互态；`<TerminalAsciiDiceLayer>` 为 2D 终端上的 ASCII 骰子叠层；`Newt`（Newt Blueprint Builder）为复古单色网格矢量工程蓝图的交互灵感参考。

### 1. 系统整体拓扑与模块边界

`CAD-MAP` 严格独立于 `src/features/map/`（现有 3D 栅格幕布地图）与 `boardStore`（现有线索板 store），由 `Board.tsx` 按房间权威 `surfaceMode` 做薄分发：

```text
                      ┌──────────────────────────────────────────────────┐
                      │         Supabase Postgres + Realtime             │
                      │                                                  │
                      │  [Layer 1 — Single Source of Truth]              │
                      │  public.campaign_settings.surface_mode           │
                      │  RPC: create_campaign_with_surface /             │
                      │       set_campaign_surface_mode / get_veilboard  │
                      │                                                  │
                      │  [Layer 2 — Header/Body Split + Single Signal]   │
                      │  public.blueprint_sync (ONLY Realtime table)     │
                      │  public.blueprint_maps                           │
                      │  public.blueprint_floor_headers                  │
                      │  private.blueprint_floor_bodies (varbit + jsonb) │
                      │  private.blueprint_tokens (public + hidden)      │
                      └───────────────┬──────────────────────┬───────────┘
                                      │                      │
               campaign_settings      │                      │ blueprint_sync (INSERT/UPDATE)
               (existing Realtime)    │                      │ + Ephemeral Broadcast
                                      ▼                      │   (token_drag, radar_ping)
                      ┌──────────────────────────┐           │
                      │ boardStore + Board.tsx   │           │
                      │ (surfaceMode 分发与清理)  │           │
                      └──────┬────────────┬──────┘           │
            physical         │            │ terminal         │
                             ▼            ▼                  ▼
              ┌──────────────────┐  ┌─────────────────────────────────────┐
              │ TacticalMapView  │  │ TerminalDesktop (.term-os-viewport) │
              │ (保持原样不动)    │  │  ├─ 线索板工作区 (默认)              │
              └──────────────────┘  │  └─ CadMapWindow (src/features/     │
                                    │      terminal-blueprint/)           │
                                    │      ├─ blueprintStore (单飞行队列)  │
                                    │      ├─ autoTileKernel (纯函数)      │
                                    │      └─ blueprintRenderer (单Canvas) │
                                    └─────────────────────────────────────┘
```

---

### 2. Layer 1：房间级台面模式锁定

#### 2.1 状态正交拆分

*   **房间权威台面模式（Server-Owned）**：`RoomSurfaceMode = "physical" | "terminal"`，唯一真值为 `public.campaign_settings.surface_mode`。进入房间时首帧优先读取大厅带入的 `room.surfaceMode`，随后由 `get_veilboard()` 与 `campaign_settings` Realtime 持续对齐。
*   **成员本地视觉偏好（Client-Owned）**：
    *   `effectiveSurfaceMode === "terminal"` 时，仅读写 `loadSavedTerminalTheme(campaignId)`（CRT 磷光色 `green` / `amber` / `ice`、机箱边框与扫线）；
    *   `effectiveSurfaceMode === "physical"` 时，仅读写 `loadSavedPhysicalTheme(campaignId)`（物理台面木纹、毡垫与灯光）；
    *   按房间保存主题时不得污染全局 `LAST_SURFACE_KEY`（`veilboard:surface:last`），禁止 `LAST_SURFACE_KEY` 跨房间翻转世界模式。

#### 2.2 单一事实源存储、原子建房与向前兼容策略

*   **增量迁移 1（`supabase/migrations/20261214010000_room_surface_mode.sql`）**：
    *   **单列存储**：仅在 `public.campaign_settings` 新增 `surface_mode text not null default 'physical' check (surface_mode in ('physical', 'terminal'))`（与既有 `clock_config`、`music_config`、`rule_system` 保持一致；`public.campaign_settings` 已对房间成员开放 `SELECT` RLS）。
    *   **原子建房 RPC**：保留既有 3 参 `public.create_campaign(text, text, text)` 不变以保证滚动发布兼容；新增独立命名的 `public.create_campaign_with_surface(p_name text, p_character_name text, p_job_title text, p_surface_mode text default 'physical') returns table(id uuid, join_code text, surface_mode text)`，校验 `p_surface_mode in ('physical', 'terminal')`（否则抛 `INVALID_SURFACE_MODE`），在单事务内完成建房与写入 `campaign_settings.surface_mode`，彻底消除两步建房产生的孤儿房间。若线上遭遇 `PGRST202`（迁移未部署），前端明确报错提示“服务器尚未部署台面锁定迁移”，不在建房流程静默退回错误模式。
    *   **切换模式 RPC**：新增 `public.set_campaign_surface_mode(p_campaign_id uuid, p_surface_mode text) returns text`（`SECURITY DEFINER`，`set search_path = ''`）：校验枚举（非法抛 `INVALID_SURFACE_MODE`），执行 `perform private.lock_campaign(p_campaign_id, 'gm')`（复用既有标准错误码 `CAMPAIGN_ROLE_REQUIRED` 拦截非 GM 与停用房间），通过 `insert into public.campaign_settings (campaign_id, surface_mode) values (...) on conflict (campaign_id) do update set surface_mode = excluded.surface_mode, updated_at = now()` 原子落库；显式声明 `REVOKE ALL ... FROM public, anon, authenticated; GRANT EXECUTE ... TO authenticated;`。
    *   **更新 `public.get_veilboard(p_campaign_id uuid)`**：严格基于 `supabase/migrations/20261209000000_room_music.sql` 现行版本覆写，明确保留 `'notes'`、`'edges'`、`'clock'`、`'music'`、`'members'` 全部既有字段，新增 `'surfaceMode', coalesce((select surface_mode from public.campaign_settings where campaign_id = p_campaign_id), 'physical')`，并重申 `REVOKE ALL` / `GRANT EXECUTE TO authenticated`。
*   **大厅缺列降级**：`getActiveCampaigns()` 通过 1:1 关联查询 `campaigns!inner(name,join_code,status,campaign_settings(surface_mode))`；若捕获 PostgreSQL `42703`（前端早于迁移上线），自动回退为不含 `surface_mode` 的原查询并默认 `'physical'`。

#### 2.3 四处客户端绕过路径封堵与切换清理

1.  **路径 1（主题抽屉 `SurfaceThemeDrawer.tsx`）**：新增 `role: CampaignRole`、`roomSurfaceMode: RoomSurfaceMode` 与 `onChangeRoomSurfaceMode` 属性；非 GM 角色隐藏跨模式切换栏，仅保留当前模式内的外观调色选项；GM 切换模式时弹出二次确认。
2.  **路径 2（DOS 控制台 `dosCommands.ts`）**：当 `ctx.role !== "gm"` 时，拒绝 `physical`、别名 `tabletop` 与 `exit` 并返回权限提示；`completeDosInput()` 在提供 `auth` 且 `auth.role !== "gm"` 时过滤 `physical` 与 `exit`（`tabletop` 仅作执行别名不在补全列表；缺省 `auth` 时保持向后兼容），`help` 输出同步按角色裁剪；GM 执行时经确认回调调用 `set_campaign_surface_mode`。
3.  **路径 3（退出终端按钮与房间分发 `Board.tsx`）**：移除 `handleExitTerminal` 的本地自由切换，改为校验 `role === "gm"` 后走远端 RPC；`<SurfaceThemeDrawer onChange>` 在本地保存视觉配色前强校验不得跨越当前 `effectiveSurfaceMode` 且不写全局 `LAST_SURFACE_KEY`。监听到 `effectiveSurfaceMode` 变更时强制执行清理：关闭地图（`setMapOpen(false)`）、退出 `/map` 路由（导航回房间主视图）、卸载 3D `mapMounted`、重置 `linkStart`/`quickEdge`、关闭模式专属抽屉并清理 `blueprintStore` 状态与频道。
4.  **路径 4（无 WebGPU 降级 `FallbackBoard2D`）**：无 WebGPU 浏览器进入 `physical` 房间时仅渲染 `FallbackBoard2D`，绝不将房间或本地模式改写为 `terminal`。

---

### 3. Layer 2：`CAD-MAP` 数据模型与服务端防泄露架构

#### 3.1 表头/表体安全分级、单一私有棋子表与单一信号表（增量迁移 2：`20261214020000_terminal_blueprint_maps.sql`）

为兼顾服务端防泄露与极简同步架构，采用 **3 张公开表（含 1 张极简 Realtime 信号表）+ 2 张私有表**，并将全部公开与隐藏棋子收口至单一私有表 `private.blueprint_tokens`：

| 表名 | Schema | 核心列与约束 | 直接 `SELECT` RLS | 加入 `supabase_realtime` |
| :--- | :--- | :--- | :--- | :--- |
| `blueprint_sync` | `public` | `campaign_id uuid pk fk`, `catalog_rev int not null default 0`, `updated_floor_id uuid null`, `floor_rev int not null default 0`, `updated_at timestamptz not null default now()` | `private.is_member(campaign_id)`（零保密字段） | **是（唯一加入发布的蓝图表）** |
| `blueprint_maps` | `public` | `id uuid pk`, `campaign_id uuid not null fk`, `title text not null check (1..60)`, `sort_order int not null default 0`, `is_unlocked boolean not null default false`, `created_at`, `updated_at` | `private.is_member(campaign_id) AND (is_unlocked OR private.has_role(campaign_id, 'gm'))` | **否** |
| `blueprint_floor_headers` | `public` | `id uuid pk`, `map_id uuid not null fk`, `campaign_id uuid not null fk`, `code text not null check (1..12)`, `title text not null check (1..60)`, `sort_order int not null default 0`, `is_unlocked boolean not null default false`, `grid_w int not null check (16..96)`, `grid_h int not null check (16..64)`, `revision int not null default 1`, `updated_at`, `unique(map_id, code)` | `private.is_member(campaign_id) AND (private.has_role(campaign_id, 'gm') OR (is_unlocked AND map.is_unlocked))` | **否** |
| `blueprint_floor_bodies` | `private` | `floor_id uuid pk fk on delete cascade`, `walkable_bits varbit not null`, `revealed_bits varbit not null`, `doors jsonb not null default '[]'`, `stamps jsonb not null default '[]'`, `labels jsonb not null default '[]'`, `updated_at` | **禁止**（`authenticated`/`anon`/`public` 无任何表权限） | **否** |
| `blueprint_tokens` | `private` | `id uuid pk`, `floor_id uuid not null fk on delete cascade`, `campaign_id uuid not null fk on delete cascade`, `owner_user_id uuid null fk profiles(id) on delete set null`, `kind text not null check ('pc','npc','threat','objective','vehicle')`, `label text not null check (1..40)`, `glyph text not null check (1..4)`, `is_hidden boolean not null default false`, `x real not null`, `y real not null`, `revision int not null default 1`, `created_at`, `updated_at` | **禁止**（`authenticated`/`anon`/`public` 无任何表权限） | **否** |

*   **索引定义**：`idx_blueprint_maps_campaign_sort (campaign_id, sort_order)`、`idx_blueprint_floors_map_sort (map_id, sort_order)`、`idx_blueprint_floors_campaign (campaign_id)`、`idx_blueprint_tokens_floor (floor_id)`、`idx_blueprint_tokens_campaign (campaign_id)`。
*   **权限收口**：对 `public.blueprint_sync`、`public.blueprint_maps`、`public.blueprint_floor_headers` 执行 `REVOKE ALL ON TABLE ... FROM public, anon, authenticated; GRANT SELECT ON TABLE ... TO authenticated;`；对 `private.*` 回收全部角色权限；全部读写由 `SECURITY DEFINER` RPC（`set search_path = ''`）承担。
*   **PGlite 与推送兼容**：迁移不含顶层 `BEGIN/COMMIT` 与 `CREATE INDEX CONCURRENTLY`；`ALTER PUBLICATION supabase_realtime ADD TABLE public.blueprint_sync` 使用 `pg_publication` 存在性守卫。

#### 3.2 `varbit` 位集编码、位序约定与服务端硬上限

*   **位集表示与跨端位序（MSB-first）**：
    *   数据库列使用 PostgreSQL 原生 `varbit`（`bit varying`），精确长度为 `grid_w * grid_h` 位；格子 `(x, y)` 对应 0-based 索引 `idx = y * grid_w + x`（`0` = 实心墙/暗区，`1` = 可行走/已揭示）。
    *   RPC 传输使用 Base64 编码的压缩字节流，长度严格为 `ceil(grid_w * grid_h / 8)` 字节，每字节按 **MSB-first**（`bit = (bytes[idx >> 3] >> (7 - (idx & 7))) & 1`，末尾不足 1 字节的补齐位恒为 `0`）。
    *   PostgreSQL 端通过单表达式 O(N) 无循环转换：`substring(('x' || encode(decode(b64, 'base64'), 'hex'))::varbit from 1 for grid_w * grid_h)`（写路径）与按字节补零后 `encode(..., 'base64')`（读路径），前后端位序 100% 对齐且完全兼容 PGlite。
*   **体积口径**：
    *   标准默认 `64×48`（3,072 格）：单张位图 384 B，双位图（`walkable_bits` + `revealed_bits`）原始 768 B（Base64 约 **1.02 KB**）；
    *   硬上限 `96×64`（6,144 格）：单张位图 768 B，双位图原始 1,536 B（Base64 约 **2.05 KB**）；连同 JSONB 元素单次 `save_blueprint_floor_body` 整体载荷硬限 `octet_length(p_body::text) <= 65536`（64 KB）。
*   **服务端硬上限与 JSONB 校验（`private.blueprint_valid_body`）**：
    *   单房间蓝图 `<= 12`，单蓝图楼层 `<= 8`，网格 `16 <= grid_w <= 96` 且 `16 <= grid_h <= 64`；
    *   单层元素上限：`doors <= 120`、`stamps <= 240`、`labels <= 160`、`tokens (含隐藏) <= 80`（超限均抛 `BLUEPRINT_TOO_LARGE`）；
    *   `private.blueprint_valid_body(p_grid_w int, p_grid_h int, p_body jsonb)` 逐项校验字段 schema、合法枚举白名单、整数/浮点坐标边界与单字符串长度（不合法抛 `BLUEPRINT_INVALID_BODY`）：
        *   `doors[]`：`{ id: string(1..36), x: int(0..w-1), y: int(0..h-1), orientation: 'h'|'v', state: 'open'|'closed'|'locked' }`；
        *   `stamps[]`：`{ id: string(1..36), kind: StampKind(9 类白名单), x: int(0..w-1), y: int(0..h-1), rotation: 0|90|180|270 }`；
        *   `labels[]`：`{ id: string(1..36), text: string(1..48), x: number(0..w), y: number(0..h), size: 'sm'|'md' }`；
        *   `walkableBitsB64` / `revealedBitsB64`：Base64 解码后 `octet_length = ceil(grid_w * grid_h / 8.0)`。

#### 3.3 服务端迷雾裁剪机制（`private.blueprint_redact_floor_for_player`）

*   **GM 调用（`p_as_player = false`）**：返回完整 `header`、双位图、`doors`、`stamps`、`labels` 与全部 `tokens`（含 `isHidden: true`）。
*   **PL / Observer 调用，或 GM 开启“PL 视角预览”（`p_as_player = true`）**：
    1.  非 GM 调用须校验 `private.is_member(campaign_id)` 且所属蓝图与楼层 `is_unlocked = true`（否则抛 `BLUEPRINT_LOCKED`）。
    2.  直接执行 PostgreSQL `varbit` 原生按位与：`visible_walkable_bits := walkable_bits & revealed_bits`（单次 C 级 O(N) 运算，无 PL/pgSQL 循环拷贝）。未揭示格在响应中恒为 `0`。
    3.  **元素与棋子过滤规则**：
        *   `doors`：仅保留**门槽格自身 `get_bit(revealed_bits, y * grid_w + x) = 1`** 的防爆门（因 `orientation` 已持久化，边界门朝向无歧义且不泄露暗区墙后通道）；
        *   `stamps`：仅保留 `get_bit(revealed_bits, y * grid_w + x) = 1` 的图章；
        *   `labels`：将浮点坐标映射为 `cx = least(grid_w - 1, greatest(0, floor(x)::int))`、`cy = least(grid_h - 1, greatest(0, floor(y)::int))`，仅保留 `get_bit(revealed_bits, cy * grid_w + cx) = 1` 的标签；
        *   `tokens`：仅保留 `is_hidden = false` 且 `get_bit(revealed_bits, cy * grid_w + cx) = 1` 的公开棋子。
    4.  **前端明暗边界渲染**：`autoTileKernel` 对每个 `revealed = 1 && walkable = 1` 格检查 4 邻域：邻格 `revealed = 1` 时按其 `walkable` 拼接双线墙；邻格 `revealed = 0` 时绘制**断电虚线截断边**而非实心墙。线上 GM“PL 视角预览”直接调用 `get_blueprint_floor(floorId, true)`，避免双端裁剪漂移。

#### 3.4 收敛后的 RPC 接口契约（10 个 RPC，全量定死签名与返回 JSON）

所有 RPC 均为 `SECURITY DEFINER`、`set search_path = ''`，仅对 `authenticated` 授予 `EXECUTE`，全部返回 **camelCase** JSON 键名：

1.  `public.list_blueprint_catalog(p_campaign_id uuid) returns jsonb`
    *   校验 `private.is_member(p_campaign_id)`（否则 `CAMPAIGN_ROLE_REQUIRED`）。
    *   返回 `{ catalogRev, maps: [{ id, campaignId, title, sortOrder, isUnlocked, updatedAt }], floorHeaders: [{ id, mapId, campaignId, code, title, sortOrder, isUnlocked, gridW, gridH, revision, updatedAt }] }`（非 GM 仅含已解锁蓝图及其已解锁楼层）。
2.  `public.get_blueprint_floor(p_floor_id uuid, p_as_player boolean default false) returns jsonb`
    *   找不到楼层抛 `BLUEPRINT_NOT_FOUND`；非 GM 且未解锁抛 `BLUEPRINT_LOCKED`。
    *   返回 `{ floorRev, header, walkableBitsB64, revealedBitsB64, doors, stamps, labels, tokens: [{ id, floorId, ownerUserId, kind, label, glyph, isHidden, x, y, revision }] }`（非 GM 或 `p_as_player = true` 经 `blueprint_redact_floor_for_player` 脱敏且不含 `isHidden = true` 行）。
3.  `public.save_blueprint_map(p_campaign_id uuid, p_map_id uuid default null, p_title text, p_sort_order int default 0, p_is_unlocked boolean default false) returns jsonb`
    *   GM 专享（`private.lock_campaign(p_campaign_id, 'gm')`）；新建时校验蓝图数 `< 12`（超限抛 `BLUEPRINT_TOO_LARGE`）；递增 `blueprint_sync.catalog_rev`；返回保存后的 map JSON 与 `catalogRev`。
4.  `public.delete_blueprint_map(p_map_id uuid) returns jsonb`
    *   GM 专享（`lock_campaign`）；级联删除楼层与棋子；递增 `blueprint_sync.catalog_rev`；返回 `{ deletedMapId, catalogRev }`。
5.  `public.save_blueprint_floor_meta(p_map_id uuid, p_floor_id uuid default null, p_code text, p_title text, p_sort_order int default 0, p_is_unlocked boolean default false, p_grid_w int default 64, p_grid_h int default 48) returns jsonb`
    *   GM 专享（`lock_campaign`）；新建时校验该蓝图楼层数 `< 8`、尺寸 `16..96 × 16..64`（超限 `BLUEPRINT_TOO_LARGE`）、初始化 `blueprint_floor_bodies` 为全 `0` `walkable_bits` 与全 `0` `revealed_bits`；编辑已有楼层时不允许改尺寸（尺寸不变）；`code` 重复抛 `BLUEPRINT_DUPLICATE_CODE`；递增 `blueprint_sync.catalog_rev`；返回保存后的 floor header JSON 与 `catalogRev`。
6.  `public.delete_blueprint_floor(p_floor_id uuid) returns jsonb`
    *   GM 专享（`lock_campaign`）；递增 `blueprint_sync.catalog_rev`；返回 `{ deletedFloorId, catalogRev }`。
7.  `public.save_blueprint_floor_body(p_floor_id uuid, p_expected_revision int, p_body jsonb) returns jsonb`
    *   GM 专享（`lock_campaign`）；校验 `revision = p_expected_revision`（不匹配抛 `BLUEPRINT_CONFLICT`）；调用 `private.blueprint_valid_body` 校验体积与 schema（不做 SQL 端孤立门拓扑清理）；递增 `header.revision`；仅当所属 `map.is_unlocked AND floor.is_unlocked` 且本次变更触及对 PL 可见的投影（比对前后脱敏投影是否变化）时递增 `blueprint_sync.floor_rev` 并写入 `updated_floor_id = p_floor_id`（避免暗区编辑侧信道）；返回 `{ floorId, revision, floorRev }`。
8.  `public.save_blueprint_token(p_floor_id uuid, p_token_id uuid default null, p_owner_user_id uuid default null, p_kind text, p_label text, p_glyph text, p_is_hidden boolean default false, p_x real, p_y real) returns jsonb`
    *   GM 专享（`lock_campaign`）；新建校验单层棋子 `< 80`（`BLUEPRINT_TOO_LARGE`）；校验 `(p_x, p_y)` 在 `[0, grid_w] × [0, grid_h]`（`BLUEPRINT_OUT_OF_BOUNDS`）；若 `p_owner_user_id` 非空须为本房活跃成员；支持直接切换 `p_is_hidden`（无需跨表迁行）；若楼层已解锁且棋子变更前后任一状态对 PL 可见，则递增 `blueprint_sync.floor_rev`；返回 `{ token, floorRev }`。
9.  `public.delete_blueprint_token(p_token_id uuid) returns jsonb`
    *   GM 专享（`lock_campaign`）；删除 `private.blueprint_tokens` 行；若所属楼层已解锁且该棋子原为公开可见，则递增 `blueprint_sync.floor_rev`；返回 `{ deletedTokenId, floorRev }`。
10. `public.move_blueprint_token(p_token_id uuid, p_x real, p_y real, p_expected_revision int) returns jsonb`
    *   **严禁调用 `private.lock_campaign()`**；先查询所属 `campaign_id` 并调用 `private.require_active_campaign_write(v_campaign_id)`（校验维护态与房间活跃），再执行 `SELECT ... FROM private.blueprint_tokens WHERE id = p_token_id FOR UPDATE`（不存在抛 `BLUEPRINT_NOT_FOUND`）。
    *   权限校验：须满足 `private.is_member(v_campaign_id)` 且 `(private.has_role(v_campaign_id, 'gm') OR (private.has_role(v_campaign_id, 'player') AND owner_user_id = v_actor))`（否则抛 `TOKEN_NOT_OWNED`；已被踢出或降级为 `observer` 者恒拒）。
    *   边界与保密校验：坐标必须在 `[0, grid_w] × [0, grid_h]`（否则 `BLUEPRINT_OUT_OF_BOUNDS`）；非 GM 须额外满足所属蓝图/楼层 `is_unlocked = true` 且 `is_hidden = false`（否则 `BLUEPRINT_LOCKED`），且目标格 `revealed = 1 AND walkable = 1`（否则 `BLUEPRINT_INVALID_MOVE`）。
    *   乐观锁：`revision = p_expected_revision`（不匹配抛 `TOKEN_CONFLICT`）；更新 `x, y, revision = revision + 1, updated_at = now()`；若楼层已解锁且棋子非隐藏，递增 `blueprint_sync.floor_rev`；返回 `{ token, floorRev }`。

---

### 4. 单信号表实时同步、客户端单飞行写队列与非权威 Broadcast

完全隔离现有 `boardStore` 订阅，由 `blueprintChannel.ts` 为当前房间建立单一专用频道 `veilboard-blueprint:${campaignId}`：

1.  **权威状态同步（仅订阅 `public.blueprint_sync`）**：
    *   仅注册 1 条 `postgres_changes` 订阅：`table: 'blueprint_sync'`, `event: '*'`, `filter: campaign_id=eq.${campaignId}`（仅发生 `INSERT`/`UPDATE`，无无过滤 `DELETE`、无跨表 RLS WAL 开销）。
    *   当 `payload.catalog_rev > localCatalogRev`：调用 `list_blueprint_catalog`，若当前打开的蓝图/楼层已被删除或重新锁定，自动清空本地私有缓存并切至首个可用楼层或空态。
    *   当 `payload.floor_rev > localFloorRev` 且 `payload.updated_floor_id === activeFloorId`：以 **250 ms trailing-edge 节流**调用 `get_blueprint_floor` 刷新权威快照（确保连续绘制的最后一笔永不丢失）。
2.  **GM 单飞行串行/合并写队列（`blueprintStore.ts`）**：
    *   为防 GM 连续快速落笔导致第 2 笔携带旧 `revision` 自冲突，store 内置单飞行（single-flight）写队列：同时至多 1 个 `save_blueprint_floor_body` 在途，在途期间的新 `pointerUp` 覆盖合并为最新 `pendingDirtyBody`（诊断项 `pendingWriteCount` 为 `0` 或 `1`，加上在途态），待前次 RPC 返回新 `revision` 后立即续发。
    *   若遭遇多标签页并发触发 `BLUEPRINT_CONFLICT`（含 Undo/Redo 提交冲突）：自动拉取最新 `get_blueprint_floor` 权威快照覆盖本地、展示非阻塞冲突提示并重置本地撤销基准。切换楼层时清空撤销栈。
3.  **非权威瞬时 Broadcast（零写库、零删状态、零保密字段）**：
    *   **拖拽预览 `token_drag`**：`{ type: 'token_drag', tokenId, floorId, x, y, senderId, seq }`，以 10–15 Hz（建议 12 Hz）节流发送；**严格限定仅 `map.is_unlocked && floor.is_unlocked && !token.isHidden` 时发送**，绝不外泄锁定楼层或隐藏威胁坐标。接收端仅用于 1.5 秒宽限期平滑渲染（丢弃未知 `tokenId` 或跨层包，宽限期到期或收到权威快照立即对齐数据库坐标）。
    *   **临时雷达 Ping `radar_ping`**：`{ type: 'radar_ping', floorId, x, y, senderId, senderName, createdAt }`，客户端按 1 次/秒限频并阻止 `observer` 发起，渲染约 2.6 秒扩散波纹后销毁。
4.  **生命周期、断线自愈与角色降级清理**：
    *   追踪 `CONNECTING` | `SUBSCRIBED` | `RECONNECTING` | `ERROR` 并在状态栏显示 `SYNC: OK · REV N` / `SYNC: RECONNECTING` / `SYNC: ERROR`；每次重连进入 `SUBSCRIBED` 自动重拉目录与当前楼层权威快照。
    *   当 `Board.tsx` 监听到当前用户角色由 `gm` 降级为 `player`/`observer`、被移出房间、切换房间或房间模式切出 `terminal` 时，立即调用 `blueprintStore.reset()` 清空全量 `walkableBits`、隐藏棋子与撤销栈，并销毁旧房间频道。

---

### 5. 前端几何内核、单 Canvas 按需渲染与 VEIL-OS 集成

#### 5.1 纯函数自动拼接、防爆门谓词与对称内核（`autoTileKernel.ts`）

*   **网格极性与双线墙几何输出（`AutoTileGeometry`）**：`walkable = 1` 为可行走空间，`0` 为实心墙，越界一律视为 `0`。`computeAutoTileGeometry(gridW, gridH, walkable, revealed, doors)` 为纯函数（结果按 `revision` 缓存），输出 `{ outerSegments: LineSeg[], innerSegments: LineSeg[], cornerArcs: ArcSeg[], fogCutoffEdges: LineSeg[] }`：
    *   对每个相邻 `walkable = 1` 的实体墙格按 8 邻域生成外/内双轮廓线与圆角弧；对角棋盘格（saddle）拆分为两条独立内角弧防粘连；
    *   对每个 `revealed = 1 && walkable = 1` 且相邻 `revealed = 0` 的边输出 `fogCutoffEdges`（断电虚线截断边）。
*   **有效防爆门 1 格墙槽形式化谓词（前端单一事实源）**：
    *   坐标 `(x, y)` 必须满足 `1 <= x <= gridW - 2`、`1 <= y <= gridH - 2`（禁止最外圈）且 `walkable(x, y) === 0`；
    *   水平门（`orientation = 'h'`，门框沿水平墙走向，通道上下贯通）：`walkable(x, y-1) === 1 && walkable(x, y+1) === 1 && walkable(x-1, y) === 0 && walkable(x+1, y) === 0`；
    *   垂直门（`orientation = 'v'`，门框沿垂直墙走向，通道左右贯通）：`walkable(x-1, y) === 1 && walkable(x+1, y) === 1 && walkable(x, y-1) === 0 && walkable(x, y+1) === 0`；
    *   四邻全通或两方向均不满足时无效。GM 修改网格后、提交 `save_blueprint_floor_body` 前，前端内核执行 `pruneOrphanDoors` 移除不满足上述谓词的孤立门；服务端仅校验 schema 与边界，不重复实现拓扑清理。
*   **封闭矢量图章目录（9 类，全量 `1×1` 格，支持 `0|90|180|270` 旋转）**：
    `elevator`（电梯井）、`generator`（发电机）、`radiation`（辐射区）、`rail`（铁轨）、`vent`（通风口）、`camera`（监控探头）、`crate`（补给箱）、`stairs`（楼梯）、`alarm`（告警灯）。
*   **X/Y 中心轴对称**：`mirrorX = gridW - 1 - x`、`mirrorY = gridH - 1 - y`。镜像笔刷同步镜像网格开挖、防爆门槽位（`orientation` 保持不变）及图章坐标与旋转（水平镜像 `90 <-> 270`，垂直镜像 `0 <-> 180`），不镜像文字标签。
*   **GM 撤销/重做栈**：本地保留最近 40 步楼层结构快照（`walkableBits`、`revealedBits`、`doors`、`stamps`、`labels`），绝不触碰 `tokens`。

#### 5.2 单 Canvas 按需渲染管线、就地派生调色板与 GM 高对比 PNG 导出

*   **调色板就地派生（`blueprintPalette.ts`）**：不修改共享 `src/scene/surfacePresets.js` 的数据结构；在 `src/features/terminal-blueprint/blueprintPalette.ts` 内调用现有 `resolveSurfaceTheme(surfaceTheme).tray.terminalPalette` 并派生 `BlueprintPalette`（含精确十六进制色值）：
    *   `green`：`bg #030a05`、`panel #06150b`、`ink #3dff7f`、`dim #27a457`、`bright #d4ffe2`、`alert #ff6b52`、`gridLine #0d2b18`、`fogHatch #143d22`；
    *   `amber`：`bg #0c0800`、`panel #181004`、`ink #ffb53b`、`dim #b47c22`、`bright #fff0cf`、`alert #ff6b4a`、`gridLine #2a1c06`、`fogHatch #3d280a`；
    *   `ice`：`bg #020a10`、`panel #07151f`、`ink #62d8ff`、`dim #3192b6`、`bright #e2f8ff`、`alert #ff725e`、`gridLine #0b2435`、`fogHatch #11354c`；
    *   `print`（GM 白底墨线导出专用）：`bg #ffffff`、`panel #f2f4f5`、`ink #11161a`、`dim #5c6873`、`bright #000000`、`alert #b91c1c`、`gridLine #d9e0e6`、`fogHatch #cbd5e1`。
*   **单 Canvas + 脏标记按需 `rAF`（`blueprintRenderer.ts`）**：参考仓库既有 `MapCanvasEngine.ts` 模式，使用单 Canvas 配合缓存的 `AutoTileGeometry` 与脏标记按需重绘（空闲时零 `rAF` 功耗；仅在平移缩放、画笔/棋子拖拽或存在未过期雷达 Ping 时驱动 `rAF`，目标 60fps）。
*   **GM 专属高对比 PNG 导出**：仅对 `role === "gm"` 开放，复用 `renderBlueprint(ctx, scene, palette, options)` 渲染至 2×/3× 离屏画布（长边硬限 `<= 4096px`，无 CRT 扫线/畸变），支持“当前磷光黑底”与“打印白底墨线”两套模式。

#### 5.3 `TerminalDesktop` 挂载、故障滤镜隔离与焦点/热键仲裁

*   **统一 `mapOpen` 状态与挂载位置**：复用 `Board.tsx` 现有 `mapOpen` 状态，派生 `cadMapOpen = mapOpen && effectiveSurfaceMode === "terminal"`（切至 `terminal` 时立即卸载 3D `mapMounted`）。`CadMapWindow` 渲染在 `TerminalDesktop.tsx` 的 `.term-os-viewport` 内，保留顶部 OS 菜单栏与 3 行紧凑态底部 DOS 控制台；楼层切换条固定位于 `CadMapWindow` **底侧停靠栏**（`CadMapFloorBar`，展示当前蓝图下拉、楼层标签与 GM 解锁开关）。
*   **祖先滤镜隔离**：由于 `#term-crt-beam-glitch` 与 `fx-pulse`/`fx-panic` 抖动作用于祖先容器 `.term-os-screen-inner`，`TerminalDesktop.tsx` 在 `cadMapOpen === true` 时直接关闭 `.term-os-screen-inner` 上的 `beam-active` 与 `fx-*` class，同时保持 `TerminalClockBackdrop` 与 `TerminalClockInterruptModal` 正常渲染层叠。
*   **独立于 `activeModal` 的焦点与热键仲裁**：
    *   **不将 `cadMapOpen` 并入 `Board.tsx` 的 `activeModal`**（避免误清 `activeDiceRoll` 或冻结时钟弹窗）；
    *   显式修改 `Board.tsx` 的 `onMapHotkey`：在 `cadMapOpen` 时屏蔽 `M` / `Shift+M` 穿透（`Escape` 关闭/退出当前绘制工具），并屏蔽线索板全局 `/` / `` ` `` / `0` 快捷键；
    *   为 `<TerminalAsciiDiceLayer>` 增加 `interactive?: boolean` prop（`cadMapOpen` 时设为 `false`，容器加 `pointer-events: none`），暂停后台骰子拾取而不清空底部 DOS 掷骰展示；
    *   **CAD 单键工具热键表**（焦点在 `<input>`/`<textarea>` 时全部屏蔽）：`V` 选择/移动、`B` 挖空笔刷、`R` 矩形房间、`C` 走廊、`E` 实心墙擦除、`D` 防爆门、`S` 图章、`T` 文字标签、`F` 迷雾刷、`P` 雷达 Ping、`X`/`Y` 切换 X/Y 对称、`Ctrl/Cmd+Z` 撤销、`Ctrl/Cmd+Shift+Z` 重做。
*   **收起 vs 关闭语义**：顶栏“收起”（或 `map close`）设置 `mapOpen = false` 并保留当前选中的 `mapId`/`floorId`/视口平移缩放以便快速切回；关闭房间或切换台面模式则调用 `blueprintStore.reset()` 释放全部状态。

---

### 6. `?demo=1` 本地仓库、迁移降级与统一诊断注册

*   **`LocalBlueprintRepository`（`?demo=1`）**：实现与 `SupabaseBlueprintRepository` 同接口的本地演示仓库，基于 `localStorage` 存储并复用 `src/data/localRepository.ts` 的 `window.addEventListener("storage", ...)` 完成同源多标签同步；写入触发 `QuotaExceededError` 时参考 `localSheetRepository.ts` 显式上报结构化错误提示，不静默吞错。内置“7 号地铁掩体”两层（`B1`/`B2`）示例蓝图，GM 可切换“PL 视角预览”（Demo 端调用 `redactFloorForPlayer`，线上端调用 `get_blueprint_floor(floorId, true)`）。
*   **未部署迁移处理**：线上调用蓝图或模式 RPC 返回 PostgREST `PGRST202` 时，`src/lib/supabase/client.ts` 保留失败的 `rpcName` 并写入诊断状态，界面展示明确迁移缺失提示并禁用写入，**严禁在多人线上模式静默回退 `localStorage`**。
*   **统一诊断注册（扩展既有 `src/lib/diagnosticsRegistry.ts`）**：在 `src/lib/diagnosticsRegistry.ts` 新增 `registerSurfaceDiagnostics`、`registerBlueprintDiagnostics`、`recordLastRpcError`，由 `Board.tsx`、`blueprintStore.ts`、`client.ts` 各自注册采集器；`src/main.tsx` 无论 WebGPU 是否可用（含 `?fallback=1`）均挂载 `window.__veilboardDiagnostics`，合并 3D `live?.diagnostics()`（可用时）与 `readRegisteredDiagnostics()`；DOS 命令 `map status` 读取同一诊断快照。

---

## Alternatives Considered

### Alternative A: 自由浮动、可拖拽与可缩放的 OS 地图小窗

*   **Pros**: 可在同一画面内并排对照线索便签与蓝图小窗，贴近桌面多窗口直觉。
*   **Cons**: 引入窗口层级管理、拖拽边界裁剪、焦点抢占与小尺寸画布缩放操作损耗；在 1080p 以下 CRT 视口内绘制 `64×48` / `96×64` 多楼层工程图视野严重受限，且频繁遮挡线索板交互。
*   **Reason for Rejection**: 多窗口管理复杂度与小画布制图损耗显著高于并排对照收益；采用顶栏/DOS 进入全视口工作区并一键收起返回线索板更契合地下制图核心工作流。

### Alternative B: 复用并改造现有 `src/features/map/mapStore.ts` 与 `TacticalMapView.tsx`

*   **Pros**: 可复用既有 `/map` 路由入口、2D 视口平移缩放手势框架与部分顶部栏容器样式，无需在仓库内维护两套地图代码目录。
*   **Cons**: 现有 `src/features/map/` 与 `TacticalMapView.tsx`（约 13,000 行）深度绑定栅格影像瓦片金字塔、像素分析、3D 沙盘投影与纯 `localStorage` 状态；将 Supabase 同步的 `varbit` 矢量蓝图并入同一 store 会引发跨范式状态膨胀并波及 3D 幕布地图稳定性。
*   **Reason for Rejection**: 跨范式耦合与回归风险过高；改为新建独立 `src/features/terminal-blueprint/` 并在 `Board.tsx` 按 `effectiveSurfaceMode` 薄分发，保持两套地图引擎零相互依赖。

### Alternative C: 不自研矢量引擎，改为给现有 `TacticalMapView` 增加 Supabase 同步 + CRT 滤镜 + 导入外部工具导出 PNG

*   **Pros**: 省去双线墙自动拼接内核、Canvas2D 矢量制图工具与独立蓝图结构表，缩短首版代码开发量。
*   **Cons**: 跑团过程中 GM 无法在终端内即时开挖走廊、切换防爆门三态或按格推进迷雾；每次微调地图都需切出外部网站重绘、导出并重新上传大体积栅格图，破坏现场节奏且增加图片存储带宽开销。
*   **Reason for Rejection**: 静态外部导图无法满足跑团现场动态开挖、门态切换与服务端按格迷雾裁剪的核心交互需求，因此采用原生轻量矢量蓝图引擎。

### Alternative D: 裁剪 V1 范围（扁平单图替代多楼层、延后 X/Y 对称、防爆门与 PNG 导出）

*   **Pros**: 减少首版数据库表结构、前端工具栏状态与测试矩阵，加快首个原型上线速度。
*   **Cons**: 冷战地下掩体与地铁跑团的核心空间结构就是纵向多楼层（`B1`/`B2`/`B3`）、对称设施与封锁防爆门；裁剪后数据模型后续迁移成本高，且无法在首版完整验证目标跑团场景与战报归档流程。
*   **Reason for Rejection**: 多蓝图/多楼层表结构与纯函数对称/门态内核在首版一次定型可避免二期破坏性表重构，工程增量可控且完整覆盖目标用户旅程。

### Alternative E: 单张 `public.*` JSONB 存整层蓝图与棋子，仅在客户端遮挡迷雾/隐藏威胁

*   **Pros**: 表结构最简，无需编写服务端按位裁剪 RPC，客户端可直接订阅整行变更。
*   **Cons**: 违反服务端保密底线（PL 可通过网络抓包读取锁定楼层、暗区几何与隐藏威胁），且 GM 改图与 PL 拖棋子竞争同一行锁与 `revision`，造成高频冲突。
*   **Reason for Rejection**: 存在服务端信息泄露与并发写冲突两类硬阻塞，改为表头/表体安全拆分、单一私有棋子表与 `get_blueprint_floor` 服务端裁剪。

### Alternative F: 订阅 3 张蓝图业务表 `postgres_changes` + 客户端发送 `blueprint_deleted` 补偿 Broadcast

*   **Pros**: 看似省去一张信号表，由业务表直接推送行变更。
*   **Cons**: 放弃 `DELETE` 订阅导致删/隐棋子幽灵残留，重新锁定楼层被 PL `SELECT` RLS 静默吞没，客户端自发 `blueprint_deleted` 可被任意房间成员伪造清空全房蓝图且断网易丢，跨表 RLS 还会放大 Realtime WAL 校验开销。
*   **Reason for Rejection**: 存在同步缺口与伪造删除漏洞；改为单一无保密字段的 `public.blueprint_sync` 信号表，一举闭合删除、重隐、重锁与暗区编辑侧信道。

### Alternative G: 引入零厚度独立边墙层（Edge-Wall Layer）支持相邻房间零格薄隔墙

*   **Pros**: 允许两个相邻房间紧贴排布而不占用中间 1 格墙体宽度，空间利用率略高。
*   **Cons**: 数据模型从单一 `walkable_bits` 膨胀为“格 + 横边 + 纵边”三套位图，显著复杂化双线拐角拼接、对称镜像、防爆门吸附与服务端迷雾裁剪逻辑。
*   **Reason for Rejection**: 引入不成比例的数据与几何复杂度；纯 1 格实心墙挖空模型即可准确还原双线建筑风格并保持单层双位图在 1–2 KB 量级。

---

## Risks & Mitigations

| 风险项 | 触发场景与影响 | 缓解策略 |
| :--- | :--- | :--- |
| **Broadcast 伪造与刷屏** | Supabase 公开 Broadcast 不校验客户端 JSON 负载的 `senderId`，同房成员可伪造拖拽预览或绕过限频发 Ping | Broadcast 严格降级为非权威瞬时 UI 预览（绝不写库、绝不删除权威状态）；拖拽宽限期硬限 1.5 秒并被权威快照覆盖；未解锁楼层禁止发送 `token_drag`；接收端对单房间 Ping 渲染上限做队列截断（最多同时 8 个活跃波纹） |
| **滚动发布期前后端版本错配** | 前端先于 SQL 迁移上线，查询 `campaign_settings.surface_mode` 报 `42703` 或调用新 RPC 报 `PGRST202` | `getActiveCampaigns()` 捕获 `42703` 自动降级 `'physical'`；保留原 3 参 `create_campaign`；蓝图 RPC 遇到 `PGRST202` 明确报错并阻断写入，绝不在多人模式静默回退 `localStorage` |
| **GM 连续快画或双标签并发写冲突** | 后一笔 `pointerUp` 携带过期 `revision` 触发 `BLUEPRINT_CONFLICT`，或撤销栈基准失效 | `blueprintStore` 实现单飞行串行 + 最新脏状态合并队列消除单端自冲突；多端冲突时自动拉取权威快照、提示冲突并重置本地撤销基准 |
| **角色降级/踢房导致残留 GM 私有数据** | GM 打开 `CAD-MAP` 期间被降级为 PL/Observer 或切房，内存中仍留存暗区几何与隐藏威胁 | `Board.tsx` 监听 `effectiveRole`、`room.campaignId` 与 `effectiveSurfaceMode` 变化，即时调用 `blueprintStore.reset()` 清空内存私有数据并退订旧频道 |
| **多 PL 并发拖拽触发 Realtime 配额峰值** | 6 人房 4 名 PL 同时拖拽（`4 × 12 Hz × 6 ≈ 288 msg/s`）逼近基础套餐限额 | 拖拽节流锁定 10–12 Hz、坐标变化小于 0.08 格跳过发送；结构更新经 `blueprint_sync` 单行信号 + 250 ms trailing-edge 节流拉取，避免 WAL 广播放大 |
| **Demo 模式 `localStorage` 配额耗尽** | 与现有 `TacticalMapView` 共享浏览器 5 MB `localStorage` | `LocalBlueprintRepository` 捕获 `QuotaExceededError` 并显式返回可读提示，不吞错、不覆盖既有数据 |

---

## Non-Functional Requirements

### Security & Privacy

*   **服务端保密不变量**：未解锁蓝图/楼层、`private.blueprint_floor_bodies` 原文与 `private.blueprint_tokens` 对 `authenticated`/`anon`/`public` 无直接表查询权限；`public.blueprint_sync` 仅含房间 ID 与递增版本号，零保密字段；PL 与 Observer 响应载荷中所有 `revealed = 0` 的几何位恒为 `0`，且不含隐藏威胁或暗区内元素/棋子。
*   **最小权限写路径**：全部房间模式与蓝图写操作经 `SECURITY DEFINER` RPC（`set search_path = ''`）执行；`move_blueprint_token` 复用 `private.require_active_campaign_write` 并强制校验 `private.is_member` 且 `(has_role('gm') OR (has_role('player') AND owner_user_id = actor))`，禁止被踢出成员或 `observer` 写入。
*   **导出与预览边界**：V1 PNG 导出仅限 GM；线上 GM 的“PL 视角预览”直接拉取服务端 `get_blueprint_floor(floorId, true)` 响应渲染。

### Performance, Latency & Quota Economics

*   **存储与网络定量边界**：
    *   双位图体积：`64×48` 约 768 B 原始（~1.02 KB Base64）；`96×64` 约 1,536 B 原始（~2.05 KB Base64）；单次 `save_blueprint_floor_body` 硬限 64 KB；
    *   单房间数据库最坏容量上限：`12 蓝图 × 8 楼层 × 64 KB ≈ 6 MB`/房（典型 2–4 层房间 `< 150 KB`）；
    *   实时消息峰值：4 名 PL 并发 12 Hz 拖拽 6 人房扇出约 288 msg/s，仅在主动拖拽瞬间产生；空闲与纯浏览零 Broadcast。
*   **渲染与编辑响应**：单 Canvas + 缓存 `AutoTileGeometry` + 按需 `rAF`（空闲 0 fps，拖拽/Ping 期间目标 60fps）；打开 `CAD-MAP` 时关闭 `.term-os-screen-inner` 位移滤镜与抖动。
*   **写放大与连接控制**：结构按整笔 + 单飞行合并队列提交；棋子落库单行 `FOR UPDATE` 不锁 `campaigns`；每房间蓝图仅占用 1 个 Realtime 频道与 1 条 `blueprint_sync` 订阅。

### Rollout, Backward Compatibility & Rollback

*   **两阶段独立增量交付**：迁移 `20261214010000_room_surface_mode.sql`（Stage 1）与 `20261214020000_terminal_blueprint_maps.sql`（Stage 2）均严格晚于仓库现行最新迁移 `supabase/migrations/20261214000000_character_sheets.sql`，禁止顶层 `BEGIN/COMMIT` 与 `CREATE INDEX CONCURRENTLY`，`ALTER PUBLICATION` 使用 `pg_publication` 存在性守卫兼容 PGlite。
*   **回滚策略**：前端可按 Stage 隐藏入口或回退版本立即止损；新增列与新表均为纯增量，存量房间 `surface_mode` 默认 `'physical'`，不影响既有 3D 房间、`TacticalMapView` 与房间音乐功能。

### Observability & SRE Debuggability

*   **同步遥测**：`CAD-MAP` 状态栏实时展示 `SYNC: OK · REV N` / `SYNC: RECONNECTING` / `SYNC: ERROR`；断线重连后强制全量拉取权威目录与当前楼层快照。
*   **统一诊断接口**：经 `src/lib/diagnosticsRegistry.ts` 汇总并在 `window.__veilboardDiagnostics`（无论 WebGPU 是否可用均挂载）与 DOS 命令 `map status` 暴露必检字段：`surfaceMode`、`surfaceModeSource`（`"db" | "fallback" | "demo"`）、`blueprint.mapId`、`blueprint.floorId`、`blueprint.revision`、`blueprint.channelStatus`、`blueprint.pendingWriteCount`、`lastRpcError`（`{ rpcName, code, message, at } | null`）。
*   **统一错误码**：复用既有 `CAMPAIGN_ROLE_REQUIRED`、`CAMPAIGN_NOT_ACTIVE`；新增 `INVALID_SURFACE_MODE`、`BLUEPRINT_NOT_FOUND`、`BLUEPRINT_CONFLICT`、`BLUEPRINT_LOCKED`、`BLUEPRINT_TOO_LARGE`、`BLUEPRINT_INVALID_BODY`、`BLUEPRINT_DUPLICATE_CODE`、`BLUEPRINT_OUT_OF_BOUNDS`、`BLUEPRINT_INVALID_MOVE`、`TOKEN_NOT_OWNED`、`TOKEN_CONFLICT`。

---

## Additional Resources

*   既有终端模式评估（本文档已取代其同房多视图前提）：`docs/designs/terminal-mode-feature-assessment.md`
*   现有房间配置与安全写守卫迁移范式：`supabase/migrations/20261123000000_veilboard_surface.sql`、`supabase/migrations/20261209000000_room_music.sql`、`supabase/migrations/20261214000000_character_sheets.sql`
*   现有自注册诊断聚合模式：`src/lib/diagnosticsRegistry.ts`

---

## Future Improvements

*   **PL 脱敏 PNG 导出与协作标注层**：在后续版本按需开放 PL 基于脱敏数据的 PNG 导出，并新增独立 `blueprint_annotations` 表或临时广播图层支持玩家战术划线与测距。
*   **蓝图与线索便签双向图钉联动**：支持在蓝图房间内关联打开线索板便签，或在便签内跳转定位对应楼层坐标。
*   **`terminal` 房间按需跳过后台 3D `CounterScene` 初始化**：房间锁定 `terminal` 后非 GM 不会切回 3D，可延后评估按需跳过 WebGPU 场景挂载以降低空闲 GPU 占用。
*   **多楼层竖井对齐参考（洋葱皮）与模板克隆**：编辑 `B2` 时以低透明度虚线叠加 `B1` 电梯井/楼梯位置，并支持 GM 跨房间克隆蓝图模板。

---

## Detailed Implementation Plan

实施严格拆分为**两个可独立编译、独立跑通测试与独立上线的垂直增量阶段**：**Stage 1（房间级台面模式锁定）** 与 **Stage 2（独立 2D 终端工程蓝图模块 `CAD-MAP`）**。每个阶段末尾均设独立构建与测试检查点，确保每阶段完成后仓库处于可编译、可验证状态。

---

### Stage 1 — 房间级台面模式锁定（可独立上线与验收）

#### 1. `supabase/migrations/20261214010000_room_surface_mode.sql` [Create]
*   **Scope**: 房间台面模式单列持久化、原子建房 RPC、模式切换 RPC 与 `get_veilboard` 兼容升级。
*   **Proposed Changes**:
    *   `alter table public.campaign_settings add column if not exists surface_mode text not null default 'physical' check (surface_mode in ('physical', 'terminal'));`。
    *   新增 `public.create_campaign_with_surface(p_name text, p_character_name text, p_job_title text, p_surface_mode text default 'physical') returns table(id uuid, join_code text, surface_mode text)`（`SECURITY DEFINER`, `set search_path = ''`）：校验 `p_surface_mode in ('physical', 'terminal')`（否则 `INVALID_SURFACE_MODE`），在单事务内调用既有建房逻辑创建房间并 `upsert` `campaign_settings.surface_mode`；`REVOKE ALL` / `GRANT EXECUTE TO authenticated`。
    *   新增 `public.set_campaign_surface_mode(p_campaign_id uuid, p_surface_mode text) returns text`（`SECURITY DEFINER`, `set search_path = ''`）：校验枚举（`INVALID_SURFACE_MODE`），执行 `perform private.lock_campaign(p_campaign_id, 'gm')`（非 GM 抛 `CAMPAIGN_ROLE_REQUIRED`），`insert ... on conflict (campaign_id) do update` 写入 `public.campaign_settings.surface_mode`；`REVOKE ALL` / `GRANT EXECUTE TO authenticated`。
    *   基于 `supabase/migrations/20261209000000_room_music.sql` 重写 `public.get_veilboard(p_campaign_id uuid)`，保留 `'notes'`、`'edges'`、`'clock'`、`'music'`、`'members'`，新增 `'surfaceMode', coalesce((select surface_mode from public.campaign_settings where campaign_id = p_campaign_id), 'physical')`，重申 `REVOKE ALL` / `GRANT EXECUTE TO authenticated`。

#### 2. `src/lib/diagnosticsRegistry.ts` & `src/lib/supabase/client.ts` & `src/main.tsx` [Modify]
*   **Scope**: 统一诊断注册表扩展、RPC 错误结构化记录、无 WebGPU 诊断挂载与 `demoRoom` 类型对齐。
*   **Proposed Changes**:
    *   `src/lib/diagnosticsRegistry.ts`：新增 `SurfaceDiagnosticsSlice`、`BlueprintDiagnosticsSlice`、`RpcErrorSnapshot` 类型及 `registerSurfaceDiagnostics`、`registerBlueprintDiagnostics`、`recordLastRpcError`，由 `readRegisteredDiagnostics()` 一并输出。
    *   `src/lib/supabase/client.ts`：扩展 `rpc<T>(name, args)`，捕获 `PGRST202` 或业务错误时在抛出错误对象附加 `rpcName` 与 `code`，调用 `recordLastRpcError(...)` 并输出含 `rpcName` 的 `console.warn`。
    *   `src/main.tsx`：为 `demoRoom: ActiveCampaignAccess` 补充 `surfaceMode: "physical"`；将 `window.__veilboardDiagnostics` 注册移至 WebGPU 探测之前（独立于 `CounterScene.create()`），返回 `{ ...(live?.diagnostics() ?? {}), ...readRegisteredDiagnostics() }`，保证 `?fallback=1` 与无 WebGPU 环境可稳定读取。

#### 3. `src/domain/types.ts` & `src/features/access/domain/types.ts` & `src/features/access/domain/account.ts` [Modify]
*   **Scope**: 定义房间台面模式类型与错误码映射，保持测试 Mock 向后兼容。
*   **Proposed Changes**:
    *   `src/domain/types.ts`：导出 `RoomSurfaceMode = "physical" | "terminal"`；在 `BoardSnapshot` 新增可选 `surfaceMode?: RoomSurfaceMode`；在 `BoardSubscribeHooks` 新增可选 `onSurfaceModeChange?: (mode: RoomSurfaceMode) => void`；在 `BoardRepository` 新增可选 `setSurfaceMode?(mode: RoomSurfaceMode): Promise<RoomSurfaceMode>`（与 `saveMusic?` 保持一致，不破坏既有 `tests/domain.test.mjs` 与 `tests/sheets.test.mjs` 的 mock）。
    *   `src/features/access/domain/types.ts`：在 `ActiveCampaignAccess` 新增 `surfaceMode: RoomSurfaceMode`，在 `CreateCampaignInput` 新增可选 `surfaceMode?: RoomSurfaceMode`。
    *   `src/features/access/domain/account.ts`：补充 `INVALID_SURFACE_MODE` 与 `PGRST202` 中文错误文案映射。

#### 4. `src/features/access/data/supabaseCampaignAccess.ts` & `src/features/access/data/campaignAccess.ts` & `src/ui/RoomLobby.tsx` [Modify]
*   **Scope**: 大厅房间模式读取（含 `42703` 降级）、原子建房与多桌模式选择器。
*   **Proposed Changes**:
    *   `src/features/access/data/supabaseCampaignAccess.ts`：`getActiveCampaigns()` 关联查询 `campaigns!inner(name,join_code,status,campaign_settings(surface_mode))`，捕获 `42703` 时回退原查询并默认 `"physical"`；`createCampaign()` 调用 `create_campaign_with_surface` 单次原子落库。
    *   `src/features/access/data/campaignAccess.ts`：透传 `surfaceMode` 参数并在 `local` 演示仓库持久化。
    *   `src/ui/RoomLobby.tsx`：创建新桌表单新增“台面模式”双选项（`真实 3D 台面` / `复古 2D 终端`，默认 `physical`），房间列表卡片展示当前台面模式徽章。

#### 5. `src/data/supabaseRepository.ts` & `src/data/localRepository.ts` & `src/domain/boardStore.ts` [Modify]
*   **Scope**: 权威 `surfaceMode` 读取、Realtime 增量回调、写入与角色前校验。
*   **Proposed Changes**:
    *   `src/data/supabaseRepository.ts`：`load()` 解析 `get_veilboard().surfaceMode`（缺省回退 `"physical"`）；实现 `setSurfaceMode(mode)` 调用 `set_campaign_surface_mode`；`campaign_settings` `UPDATE` 订阅中触发 `hooks?.onSurfaceModeChange?.(nextMode)` 并兼容全量刷新。
    *   `src/data/localRepository.ts`：实现 `?demo=1` 下的 `surfaceMode` 读写与 `storage` 事件同步。
    *   `src/domain/boardStore.ts`：`createBoardStore` 的 `actor` 参数补充可选 `role?: CampaignRole`；在 `BoardSnapshot` / `BoardStore` 中暴露权威 `surfaceMode`（默认 `"physical"`）与 `setSurfaceMode(mode)` action（优先校验 `actor.role` 或已加载 `state.members` 中的当前用户角色，非 `"gm"` 拒绝并抛出 `CAMPAIGN_ROLE_REQUIRED`；`errorText` 补充新错误码映射）。

#### 6. `src/scene/surfacePresets.js` & `src/ui/SurfaceThemeDrawer.tsx` & `src/features/terminal-os/dosCommands.ts` [Modify]
*   **Scope**: 封堵主题抽屉、本地存储与 DOS 命令跨模式绕过路径。
*   **Proposed Changes**:
    *   `src/scene/surfacePresets.js`：拆分 `loadSavedPhysicalTheme(campaignId)` / `savePhysicalTheme(campaignId, theme)` 与 `loadSavedTerminalTheme(campaignId)` / `saveTerminalTheme(campaignId, theme)`；禁止按房间写入时修改全局 `LAST_SURFACE_KEY`，防止跨房间串台。
    *   `src/ui/SurfaceThemeDrawer.tsx`：新增 `role: CampaignRole`、`roomSurfaceMode: RoomSurfaceMode`、`onChangeRoomSurfaceMode: (mode: RoomSurfaceMode) => Promise<void>`；非 GM 隐藏跨模式切换栏，GM 切换时弹出二次确认提示。
    *   `src/features/terminal-os/dosCommands.ts`：当 `ctx.role !== "gm"` 时拦截 `physical`、`tabletop`、`exit`；`completeDosInput(raw, notes, auth?)` 在传入 `auth` 且 `auth.role !== "gm"` 时过滤 `physical` 与 `exit`（`auth` 缺省时维持原行为）；`help` 命令按角色隐藏非 GM 不可用项；GM 执行时调用确认回调。

#### 7. `src/ui/Board.tsx` & `src/features/terminal-os/TerminalDesktop.tsx` [Modify]
*   **Scope**: 首帧防闪烁、统一 `surfaceMode` 驱动、封堵退出终端按钮与切换安全清理。
*   **Proposed Changes**:
    *   `src/ui/Board.tsx`：首帧优先用 `room.surfaceMode` 初始化有效模式，待 `boardStore` 加载后以权威 `state.surfaceMode` 收敛；向 `createBoardStore` 传入 `role: room.role`；移除 `handleExitTerminal` 本地切换改为 GM 确认 + `setSurfaceMode("physical")`；`<SurfaceThemeDrawer onChange>` 仅写入当前模式对应的本地主题键；监听 `effectiveSurfaceMode` 变更时关闭地图（`setMapOpen(false)`）、退出 `/map` 路由、卸载 3D `mapMounted`、重置 `linkStart`/`quickEdge`；向 `registerSurfaceDiagnostics` 注册当前 `surfaceMode` 与 `surfaceModeSource`。
    *   `src/features/terminal-os/TerminalDesktop.tsx`：向 `executeDosCommand` 与 `completeDosInput` 传入当前角色，并对非 GM 隐藏顶栏退出终端按钮。

#### 8. Stage 1 自动化测试与检查点 [Modify]
*   **`tests/database.test.mjs`**：新增 Stage 1 测试——`create_campaign_with_surface` 原子建房、`set_campaign_surface_mode` GM 切换成功、PL/`observer` 抛 `CAMPAIGN_ROLE_REQUIRED`、非法枚举抛 `INVALID_SURFACE_MODE`，以及 `get_veilboard` 同时返回 `'music'` 与 `'surfaceMode'` 的回归断言。
*   **`tests/terminalOs.test.mjs`**：新增 Stage 1 测试——PL/`observer` 执行 `physical`/`tabletop`/`exit` 被拒、`completeDosInput` 传入非 GM `auth` 过滤 `physical`/`exit`（不传 `auth` 兼容既有调用）、`help` 输出按角色裁剪、GM 执行触发确认回调。
*   **`tests/surfaceAccess.test.mjs` [Create]**：测试 `getActiveCampaigns()` 捕获 `42703` 回退 `"physical"` 与 `surfacePresets.js` 双键隔离不污染 `LAST_SURFACE_KEY`。
*   **Stage 1 Checkpoint**：执行 `npm run check && npm run build && npm test`，全部通过后 Stage 1 可独立发布上线。

---

### Stage 2 — 独立 2D 终端工程蓝图模块 `CAD-MAP`（可独立上线与验收）

#### 9. `supabase/migrations/20261214020000_terminal_blueprint_maps.sql` [Create]
*   **Scope**: 建表（3 公开表 + 2 私有表）、索引、RLS、权限回收、服务端裁剪函数与 10 个精确签名 RPC。
*   **Proposed Changes**:
    *   创建 `public.blueprint_sync`、`public.blueprint_maps`、`public.blueprint_floor_headers`、`private.blueprint_floor_bodies`（`walkable_bits varbit`, `revealed_bits varbit`, `doors/stamps/labels jsonb`）、`private.blueprint_tokens`（合并公开与隐藏棋子，含 `owner_user_id` 与 `is_hidden`）及第 3.1 节所列 5 个索引。
    *   配置 RLS 与表级 `REVOKE ALL ...; GRANT SELECT ... TO authenticated;`；使用 `pg_publication` 存在性守卫仅将 `public.blueprint_sync` 加入 `supabase_realtime`。
    *   实现内部函数 `private.blueprint_valid_body(p_grid_w int, p_grid_h int, p_body jsonb)`（校验位图字节数、9 类图章枚举、门朝向/三态、坐标范围与字符串长度上限）与 `private.blueprint_redact_floor_for_player(...)`（`varbit` 原生 `&` 按位与 + 门/图章/标签/棋子服务端过滤）。
    *   按第 3.4 节精确形参名与返回 JSON 结构实现全部 10 个 `SECURITY DEFINER` RPC（`list_blueprint_catalog`、`get_blueprint_floor`、`save_blueprint_map`、`delete_blueprint_map`、`save_blueprint_floor_meta`、`delete_blueprint_floor`、`save_blueprint_floor_body`、`save_blueprint_token`、`delete_blueprint_token`、`move_blueprint_token`），其中 `move_blueprint_token` 调用 `private.require_active_campaign_write` + 单行 `FOR UPDATE`；全部 RPC 显式 `REVOKE ALL` / `GRANT EXECUTE TO authenticated`。

#### 10. `tsconfig.json` [Modify]
*   **Scope**: 将新独立模块纳入 TypeScript 严格类型检查。
*   **Proposed Changes**:
    *   在 `include` 白名单中新增 `"src/features/terminal-blueprint"`。

#### 11. `src/features/terminal-blueprint/types.ts` & `src/features/terminal-blueprint/bitset.ts` & `src/features/terminal-blueprint/blueprintPalette.ts` [Create]
*   **Scope**: 领域类型、MSB-first 位集编解码与就地派生调色板。
*   **Proposed Changes**:
    *   `types.ts`：定义 `BlueprintMap`、`BlueprintFloorHeader`、`BlueprintFloorSnapshot`、`BlueprintDoor`（含必填 `orientation: "h" | "v"`）、封闭的 9 类 `BlueprintStampKind`、`BlueprintStamp`、`BlueprintLabel`、`BlueprintToken`、`BlueprintRepository` 接口、网格预设常量（`48×32` / `64×48` / `96×64`）与全部错误码常量。
    *   `bitset.ts`：实现 MSB-first Base64 位集工具（与 PostgreSQL `varbit` 转换字节位序逐位对齐）及 `ceil(gridW * gridH / 8)` 校验。
    *   `blueprintPalette.ts`：基于 `resolveSurfaceTheme(surfaceTheme).tray.terminalPalette` 实现第 5.2 节精确十六进制色值映射（`green` / `amber` / `ice` / `print`）。

#### 12. `src/features/terminal-blueprint/autoTileKernel.ts` & `src/features/terminal-blueprint/blueprintRenderer.ts` [Create]
*   **Scope**: 纯函数 8 邻域双线墙内核、有效墙槽谓词、对称镜像、Demo 脱敏与单 Canvas 按需渲染/GM PNG 导出。
*   **Proposed Changes**:
    *   `autoTileKernel.ts`：实现 `computeAutoTileGeometry`（输出 `AutoTileGeometry`，含 saddle 内角弧与 `fogCutoffEdges` 断电虚线截断边）、第 5.1 节有效墙槽布尔谓词 `isValidDoorSlot` 与 `pruneOrphanDoors`、X/Y 对称坐标/旋转映射，以及仅供 `?demo=1` 使用的 `redactFloorForPlayer`（与服务端同口径）。
    *   `blueprintRenderer.ts`：实现共享 `renderBlueprint(ctx, scene, palette, options)`、单 Canvas + 缓存几何 + 脏标记按需 `rAF` 调度、纯数学网格/实体命中检测，以及 GM 专属 2×/3× 高对比 PNG 导出（上限 `4096px`，支持当前磷光与打印白底模式）。

#### 13. `src/features/terminal-blueprint/supabaseBlueprintRepository.ts` & `src/features/terminal-blueprint/localBlueprintRepository.ts` & `src/features/terminal-blueprint/demoFixtures.ts` [Create]
*   **Scope**: 线上 Supabase RPC 仓库、Demo 本地同接口仓库与冷战地铁内置示例蓝图。
*   **Proposed Changes**:
    *   `supabaseBlueprintRepository.ts`：对接第 3.4 节 10 个 RPC；遇 `PGRST202` 抛出带 `rpcName` 的 `MIGRATION_REQUIRED` 错误并禁止回退 `localStorage`。
    *   `localBlueprintRepository.ts`：基于 `localStorage` + `storage` 事件实现同接口 Demo 仓库，捕获 `QuotaExceededError` 显式上报错误提示，并预置 `demoFixtures.ts`（“7 号地铁掩体” `B1`/`B2` 两层示例）。

#### 14. `src/features/terminal-blueprint/blueprintChannel.ts` & `src/features/terminal-blueprint/blueprintStore.ts` [Create]
*   **Scope**: 单信号表同步通道、非权威瞬时 Broadcast 与带单飞行合并写队列的独立状态容器。
*   **Proposed Changes**:
    *   `blueprintChannel.ts`：建立房间唯一频道 `veilboard-blueprint:${campaignId}`；仅订阅 `public.blueprint_sync` 的 `INSERT`/`UPDATE`（`filter: campaign_id=eq.${campaignId}`）；收发非权威 `token_drag`（仅限已解锁楼层公开棋子，12 Hz 节流）与 `radar_ping`（1 次/秒限频，阻止 `observer`）；追踪通道状态并在每次重连 `SUBSCRIBED` 时触发快照自愈回调。
    *   `blueprintStore.ts`：管理目录、当前楼层快照、GM 40 步结构撤销/重做栈（切层清空）、单飞行串行 + 最新脏状态合并写队列、`BLUEPRINT_CONFLICT` 自动重载与基准重置、250 ms trailing-edge 节流拉取、1.5 秒拖拽宽限期、在线 GM “PL 视角预览”（调用 `get_blueprint_floor(floorId, true)`）、`reset()` 私有状态清理，以及向 `registerBlueprintDiagnostics` 注册诊断采集器。

#### 15. `src/features/terminal-blueprint/CadMapWindow.tsx` & 子组件（`CadMapCanvas.tsx` / `CadMapToolbar.tsx` / `CadMapFloorBar.tsx` / `CadMapInspector.tsx`） [Create]
*   **Scope**: 全视口 CRT 蓝图工作区 UI、角色裁剪工具栏、底侧楼层停靠条与单键热键。
*   **Proposed Changes**:
    *   `CadMapWindow.tsx`：占满 `.term-os-viewport`，顶部展示蓝图名称、同步状态（`SYNC: OK · REV N` / `RECONNECTING` / `ERROR`）、GM 专属导出 PNG 与 PL 视角预览开关、收起按钮；迁移缺失时展示清晰提示并禁用写控件。
    *   `CadMapToolbar.tsx`：按角色裁剪——GM 显示全部绘图/对称/门/9 类图章/标签/迷雾/棋子/撤销重做工具；PL 显示选择/移动本人棋子/Ping/平移缩放；`observer` 仅显示平移/缩放。绑定第 5.3 节 CAD 单键热键（输入框聚焦时屏蔽）。
    *   `CadMapFloorBar.tsx`：固定位于底部停靠栏，提供蓝图切换、楼层标签切换及 GM 解锁/重锁开关与新建弹窗（含 `48×32`/`64×48`/`96×64` 预设）。
    *   `CadMapInspector.tsx`：轻量属性面板，用于编辑门三态、图章旋转、标签文本及 GM 棋子归属/隐藏切换。

#### 16. `src/ui/Board.tsx` & `src/features/terminal-os/TerminalDesktop.tsx` & `src/features/terminal-os/TerminalAsciiDiceLayer.tsx` & `src/features/terminal-os/dosCommands.ts` & `src/ui/styles.css` [Modify]
*   **Scope**: 终端蓝图挂载、滤镜关闭、热键与骰子拾取仲裁、DOS `map` 子命令与样式。
*   **Proposed Changes**:
    *   `src/ui/Board.tsx`：复用 `mapOpen` 派生 `cadMapOpen = mapOpen && effectiveSurfaceMode === "terminal"`；在 `onMapHotkey` 中针对 `cadMapOpen` 单独拦截 `M` / `Shift+M` 穿透（不将 `cadMapOpen` 并入 `activeModal`）；角色降级、切房或切模式时调用 `blueprintStore.reset()`。
    *   `src/features/terminal-os/TerminalAsciiDiceLayer.tsx`：新增可选 `interactive?: boolean`（默认 `true`），为 `false` 时容器应用 `pointer-events: none` 暂停后台拾取而不影响骰子展示。
    *   `src/features/terminal-os/TerminalDesktop.tsx`：在 `.term-os-viewport` 内挂载 `CadMapWindow`；`cadMapOpen === true` 时关闭 `.term-os-screen-inner` 的 `beam-active` 与 `fx-*` class、底部 DOS 控制台切为 3 行紧凑态、向 `<TerminalAsciiDiceLayer>` 传 `interactive={!cadMapOpen}`，保持 `TerminalClockInterruptModal` 正常层叠。
    *   `src/features/terminal-os/dosCommands.ts`：在 `DosCommandContext` 新增 `onCloseMap?: () => void`、`onSelectMapFloor?: (floorCode: string) => { ok: boolean; message: string }`、`getMapStatus?: () => string`；支持 `map`、`map close`、`map <floorCode>`（未打开蓝图时先打开再切层，代码不存在返回可用楼层列表提示）与 `map status`（输出诊断摘要）。
    *   `src/ui/styles.css`：新增 `.cad-map-*` 样式，复用终端字体与 CRT 配色变量，仅在非蓝图模式激活故障位移滤镜。

#### 17. Stage 2 自动化测试与最终验收 [Modify / Create]
*   **`tests/database.test.mjs` [Modify]**：新增 Stage 2 PGlite 测试——
    *   未解锁蓝图/楼层调用 `get_blueprint_floor` 抛 `BLUEPRINT_LOCKED`；
    *   `authenticated` 直接 `SELECT` `private.*` 与直接 `INSERT`/`UPDATE`/`DELETE` `public.blueprint_*` 均被权限拒绝；
    *   PL 调用 `get_blueprint_floor` 返回的暗区位恒为 `0`，暗区内门/图章/标签/公开棋子及全部隐藏棋子均被过滤，且前端 `redactFloorForPlayer` 与 Postgres 黄金夹具逐字节等价；
    *   `save_blueprint_floor_body` 的 `BLUEPRINT_CONFLICT`、`BLUEPRINT_TOO_LARGE`、`BLUEPRINT_INVALID_BODY`，以及暗区改图不递增 `blueprint_sync.floor_rev`；
    *   `save_blueprint_token` 切换 `is_hidden`、GM 移动隐藏棋子、`move_blueprint_token` 对非归属 PL/被踢出成员/`observer` 抛 `TOKEN_NOT_OWNED`、锁定楼层抛 `BLUEPRINT_LOCKED`、拖入暗区/墙体抛 `BLUEPRINT_INVALID_MOVE`、越界抛 `BLUEPRINT_OUT_OF_BOUNDS`、过期 revision 抛 `TOKEN_CONFLICT`。
*   **`tests/terminalBlueprint.test.mjs` [Create]**：覆盖 MSB-first `bitset` 编解码与 `96×64` 双位图体积校验、`computeAutoTileGeometry` 8 邻域/saddle/断电虚线截断边、`isValidDoorSlot` 与 `pruneOrphanDoors`、X/Y 对称坐标与图章旋转镜像、`redactFloorForPlayer`、`blueprintStore` 单飞行合并写队列/冲突重置/40 步撤销重做/1.5 秒宽限期、`SupabaseBlueprintRepository` `PGRST202` 阻断不降级，以及 `LocalBlueprintRepository` `QuotaExceededError` 上报。
*   **`tests/terminalOs.test.mjs` [Modify]**：补充 `map`、`map close`、`map <floorCode>`（存在/不存在）与 `map status` 子命令单测。

---

### Verification Plan

1.  **类型检查与构建（Stage 1 & Stage 2 检查点）**：
    *   执行 `npm run check`（`tsc --noEmit`），确认零类型错误（覆盖 `src/features/terminal-blueprint` 与 `src/main.tsx` `demoRoom`）。
    *   执行 `npm run build`，确认生产包构建通过。
2.  **全量自动化测试**：
    *   执行 `npm test`，确认既有测试及新增 `tests/database.test.mjs`、`tests/surfaceAccess.test.mjs`、`tests/terminalBlueprint.test.mjs`、`tests/terminalOs.test.mjs` 全部通过。
3.  **迁移推送预演**：
    *   执行 `npm run supabase:push:staging:dry`，确认 `20261214010000_room_surface_mode.sql` 与 `20261214020000_terminal_blueprint_maps.sql` 均排在 `20261214000000_character_sheets.sql` 之后且被识别为 Pending（SQL 语法与约束由 PGlite 回放验证）。
4.  **浏览器回归与端到端手工验收（`?demo=1` + staging 三角色）**：
    *   执行 `npm run check:browser`，确认 3D 真实台面、`FallbackBoard2D`（含 `?fallback=1` 下 `window.__veilboardDiagnostics` 可用）与现有 2D 终端线索板无回归报错；
    *   在 `?demo=1` 验证内置“7 号地铁掩体”绘制、X/Y 对称、三态防爆门、GM 高对比 PNG 导出（黑底与打印白底）、PL 视角预览及打开地图时无位移滤镜与抖动；
    *   在 staging 按 GM / PL / `observer` 三账号端到端验证 CUJ 1–5：网络面板核对 PL 的 `get_blueprint_floor` 响应不含锁定楼层、暗区几何位与隐藏棋子；核对重锁楼层与删/隐棋子通过 `blueprint_sync` 实时同步；核对 `window.__veilboardDiagnostics()` 与 DOS `map status` 包含全部必检字段（`surfaceMode`、`surfaceModeSource`、`blueprint.mapId`、`blueprint.floorId`、`blueprint.revision`、`blueprint.channelStatus`、`blueprint.pendingWriteCount`、`lastRpcError`）。
