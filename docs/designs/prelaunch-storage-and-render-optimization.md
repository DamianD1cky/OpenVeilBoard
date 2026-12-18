# OpenVeilBoard 上线前存储效率极致挖潜、数据库降载与渲染减负设计文档

*   **Author:** DamianD1cky
*   **Status:** Proposed
*   **Date:** 2026-12-18
*   **Predecessor Context:** `concepts_brief_100x_render_storage.md`（经 7 透镜 Goldfish 评审定稿）
*   **Author Architectural Choice:** 选项 1（全量留在现有单一 Supabase 实例、保留现有全部产品功能、**不在产品行为上限制用户的房间数、历史记录条数或正常上传配额**，纯靠架构层存储密度压缩、冷历史折叠归档、100% 精准孤立回收、RLS 索引化、写放大消除与客户端缓存把有限空间用到极致）。
*   **Sibling Design Alignment:** 与 `docs/designs/mobile-pl-adaptation-and-tactical-map-sync.md` 协同演进，不重复造轮子；本设计补齐全平台桌面渲染减负、Supabase 免费档数据库/对象存储效率极致压缩、Storage RLS 慢查询根治、写放大消除与本地地图防丢数据。

--------------------------------------------------------------------------------

## Overview

OpenVeilBoard 是一套面向桌游跑团（TRPG）的 WebGPU 3D 物理线索板与 2D 战术地图协作系统，支持**本地演示模式**（`/?demo=1`，数据保存在浏览器 `localStorage` 与 `IndexedDB`）和**云端多人模式**（独立托管 Supabase 实例 `eacuvvrejnlaavaaulaf`，`ap-northeast-1`，PostgreSQL `17.12.0`）。该实例运行在 **Supabase Free Tier（Nano 规格）** 下，面对以下硬性资源红线：`500 MB` 数据库磁盘、`1 GB` 对象存储、`5 GB/月` 动态出站流量（Egress）、`200` 并发 Realtime 连接、`200 万条/月` Realtime 消息、`60` 最大数据库连接与 `~512 MB` RAM（`shared_buffers = 224 MB`）。

本设计文档将此前完成第一性原理评估、7 透镜 Goldfish 评审与作者拍板（选项 1）的路线转化为上线前可直接执行的工程规格。设计坚持两条红线：**不增加云硬件/外部云依赖，不在业务行为上强行限制用户可建房间数、历史记录条数或删减现有私有音频上传功能**，而是从架构内部消灭冗余占用与放大效应，围绕两个可独立验证的交付包展开：

1.  **Pre-Launch A（数据库、Storage 存储密度挖潜与 Nano CPU 降载）**：将 `108.32 ms` 的 `storage.objects` 三层 RLS 压回 `< 2 ms`；停用零读取的 `event_log` 高频触发器并消除新建便签双写；将 `dice_rolls` 超过 30 天的冷历史按房按月折叠归档为压缩包（**零删除用户记录**、释放 8×–15× 表与索引空间）；复用现有 `portraitImage.ts` 将便签图片压缩为单档 WebP，并建立事务内登记 + 服务端 24 小时宽限期回收的 100% 孤立对象清理链路（彻底根治 87% 死文件）；保留私有音频上传的同时增加免费静态 CC0 与 `https://` 外链选项，并对已下载媒体与音频实施按用户分区的客户端本地缓存以大幅削减 `5 GB/月` 重复出站；重写 `get_veilboard` 为集合 JOIN 并补齐核心索引与高频拖拽窄列行锁更新；完成 `room_delete_signals` 全量接入（含首次删除 `INSERT`、`campaign_members`/`campaign_settings` 与 `gm_only` 角色卡）并将核心指标接入 `window.__veilboardDiagnostics`。
2.  **Pre-Launch B（低风险桌面渲染减负与本地地图防丢数据）**：全部沿用仓库既有引擎与存储接缝，不做高风险重写——在 `src/scene/post.js` 全平台统一默认 `samples = 1` 以解锁既有的 `tryLocal` 局部重绘、`ambient` 静态缓存与 4-tap `static-aa` 超采样收敛；在 `src/scene/NoteCard.js` 原位复用 `CanvasTexture` 并设置 `maxMipLevels = 4` 与休眠摘除 `onFrame`；将 `MapCanvasEngine` 切换为事件驱动渲染并停用 `mapStore` 400 ms 空转定时器；复用单例长连接 `localBlobStore` 承接本地地图底图 `Blob` 彻底根治 `localStorage` 5 MiB 静默丢数据；清理零引用的 `32 MiB` `public/maps/` 资产并加构建体积门禁。

大 N 规模重构（分页 2D 图集 + 稳定槽位 `InstancedMesh`、`xid8/xmin` 游标同步、`RenderInputs` 脏驱）明确保留为 **Post-Launch C 监控触发项**，避免上线前引入视觉回归与维护债。

--------------------------------------------------------------------------------

## The Problem

基于 2026-12-18 对现网 Supabase 实例 `eacuvvrejnlaavaaulaf`、48 迁移 PGlite 压测与无头 WebGPU 实测，项目在仅 **3 个活跃房间、17 个用户、25 条便签** 的极低负载下，已经出现足以在上线初期直接打爆免费档配额或拖垮主流笔记本的 6 类实证瓶颈：

1.  **Storage RLS 全表扫描拖垮 Nano CPU**：`pg_stat_statements` 显示 `storage.objects` 单次 `SELECT` 均值高达 **`108.32 ms`**（3,194 次调用已消耗 `346 s` CPU）。根因是 `supabase/migrations/20261124000000_veilboard_upgrades.sql:136` 的 `private.veilboard_image_allowed` 不带 `campaign_id` 过滤对全库 `public.notes` 做全表扫描并逐行展开 `media` JSONB，同时两次扫描 `private.veilboard_secrets`。上线后多房间并发加载图片会迅速耗尽 Nano 实例算力。
2.  **对象存储空间严重虚耗（87.0% 孤立垃圾 + 24× 未压缩原图）与重复出站放大**：现网 `campaign-media` 仅 36 个文件就占掉 **`18.83 MiB`**，其中 29 个文件（`16.38 MiB`，**87.0%**）在活跃便签/机密/背景中零引用；全仓库零处调用 `campaign-media.remove()`，且 `campaign_media_delete` RLS（`20261028000000:807`）只放行 `gm`，导致玩家删图必报 403；未转码 PNG 均重 `1.57 MB`，是同桶 WebP（`64.4 KB`）的 **24.4×**；客户端缺少对已下载音频和图片的跨会话缓存，且 `signedUrlCache.ts` 每次旋转 `?token=` 都会穿透浏览器 HTTP 缓存，导致 6 人桌反复切歌/刷新不断重复消耗 `5 GB/月` 出站配额。
3.  **数据库死写放大、单行索引膨胀、锁争用与整房重载风暴**：零前端读取的 `public.event_log` 已占 `992 KiB`（`notes` 主表 `128 KiB` 的 **7.75×**，独占 `public` schema **41.8%**），且 `save_veilboard_note` 新建 1 条便签先 `INSERT` 再 `UPDATE` 写 2 条日志；每次拖拽 8 字节坐标重写 15 列制造 MVCC 死元组并持有全局房间 `FOR UPDATE` 锁；`get_veilboard` 逐行调用 `SECURITY DEFINER` 函数导致 25 条便签就拖出 `641,408` 次 `profiles` 扫描、`8,478` 次 `notes` 全表扫描（均值 `34.21 ms`，PGlite 千签达 `289.75 ms / 1.15 MiB`）；`dice_rolls`（`160 KiB`）以未压缩热行 + 3 条索引持续累积（每行开销远高于有效载荷），且自引用外键 `parent_id` 缺少 `ON DELETE SET NULL` 阻碍冷热分层归档；前端 5 处跨房无过滤 `DELETE` 监听尚未切换至已部署的 `room_delete_signals`。
4.  **主流 `<= 6 MP` 桌面屏显存倒挂与瞬时峰值**：`src/scene/post.js:200` 对 `width * height <= 6_000_000` 强制开启 `4× MSAA`，直接锁死 `tryLocal` 局部重绘、`ambient` 静态缓存与 4-tap `static-aa`，导致 `2880×1800`（5.18 MP）在 30 便签时占 **`343.72 MiB`** 显存，比像素多 2.85× 的 5K 屏（`276.46 MiB`）反而多吃 `67.26 MiB`；`NoteCard` 在字体/封面加载时销毁并重建全分辨率 `CanvasTexture`，在 100 便签下制造 **`487.63 MiB`** 峰值（`~205 MiB` 瞬时双份尖峰）及单次提交 279 个 mipmap blit pass。
5.  **2D 地图主线程空转与本地 5 MiB 静默丢数据缺陷**：`src/features/map/MapCanvasEngine.ts:1048` 空闲时以 60 Hz 持续空转 `requestAnimationFrame`，且逐棋子执行高成本 `ctx.shadowBlur`；`src/features/map/mapStore.ts:250` 每 400 ms 无条件空醒定时器；`mapStore.ts:209` 将数 MB 底图 DataURL 写入 `localStorage`，一张 `2.8 MB` 底图因 UTF-16 膨胀为 `5.74 MiB` 突破浏览器 ~5 MiB 配额，被 `catch {}` 静默吞掉导致用户地图直接丢失。同时 `public/maps/` 下存在 `32 MiB` 零引用静态地图（含 `12 MiB` 畸形瓦片 `0_4.jpg`）。
6.  **线上可观测性缺口**：`supabaseRepository`、`boardStore`、`mapStore`、`localBlobStore` 与 `renderer.info` 均未向现有 `window.__veilboardDiagnostics` 注册纹理字节、pass 数、`tryLocal` 退化原因、签名缓存命中率与同步失败事件，上线后发生空间告急、图片 403 或同步断连时缺乏排障手段。

--------------------------------------------------------------------------------

## Goals

### Pre-Launch A（数据库、Storage 存储密度挖潜与 Nano CPU 降载）

*   **G-A1（Storage RLS 提速 >50×）**：重写 `private.veilboard_image_allowed` 限定单房索引查询并消除重复 `veilboard_secrets` 扫描，保持 `anon` 公开房访问语义完整，实测 `storage.objects` 单次 `SELECT` 耗时 `< 2 ms` 且零 `public.notes` 全表扫描。
*   **G-A2（图片全链路高压缩比，不限房数与数量）**：不设置单 GM 建房数上限，不人为封死正常使用容量；前端上传便签图片强制复用 `portraitImage.ts` 压缩为单档 WebP（长边 `<= 1280 px`、目标 `<= 180 KiB`，较现网 `1.57 MB` PNG 压缩 **~15×–25×**），保留 `${campaignId}/note-${uuid}.webp` 隔离命名；对地图/头像保持高压缩 WebP 管线。
*   **G-A3（100% 精准孤立对象回收与零死文件堆积）**：通过全表只读 Dry-Run 对账清理现网积压的 `16.38 MiB`（87%）孤立文件；建立数据库事务内登记 `private.storage_gc_queue` + 服务端（Edge Function / Service Role）按 `>= 24h` 宽限期调用 Storage API 的自动回收链路，覆盖玩家删卡、GM 删卡、换图、删音乐与**删除整个房间时的四桶对象级联回收**。
*   **G-A4（保留私有音频并实现客户端零重复出站）**：完整保留现有 `campaign-audio` 私有音频上传能力，同时新增免费静态内置环境音与 GM `https://` 外链直链选项引导大流量分流；在客户端建立按 `userId` 分区、由服务端快照授权白名单驱动的本地持久化二进制缓存（缓存非机密图片与私有音频，严格禁缓存 `secret` 便签），大幅压缩 `5 GB/月` 重复出站。
*   **G-A5（消除数据库死写放大、锁争用与冷历史压缩折叠）**：停用 `notes_activity` 等高频 `event_log` 触发器（保留表结构兼容低频管理 RPC）并清理现网 `992 KiB` 死日志；合并 `save_veilboard_note` 新建双写（保持 `surface_version = 1` 与外键顺序）；拆出高频拖拽窄列更新 RPC（保留 `require_writes()`、`campaigns` `FOR KEY SHARE`、乐观浮点容差，大幅压低 MVCC 死元组）；补 `(campaign_id, layer)` 与活跃部分索引，集合 JOIN 重写 `get_veilboard`（保持返回结构 100% 向后兼容）；`dice_rolls` 改 `parent_id` 为 `ON DELETE SET NULL` 并建立**按房按月冷历史压缩归档表 `public.dice_roll_archives`**（折叠 30 天前的热行进单行 TOAST 压缩包，体积降 **8×–15×** 且用户可完整翻阅历史、**零删除任何掷骰记录**）。
*   **G-A6（跨房删除静默与单行增量同步）**：全量接入 `room_delete_signals`（同时订阅 `INSERT` 与 `UPDATE` 覆盖房间首次删除，补齐 `campaign_members`、`campaign_settings` 与 `supabaseSheetRepository` 第 5 处监听及 `gm_only` 角色卡删除通知）；从 `supabase_realtime` publication 移出 0 行遗留表；将 `notes`/`note_links` 常规更新切换为单行 Realtime 增量合并 + 断网兜底重拉；将 `readLocalExt()` 提至批量加载外层消除 `O(N²)`。
*   **G-A7（端到端可观测性与免费档水位预警）**：将 `supabaseRepository`、`boardStore`、`mapStore`、`localBlobStore` 与 `renderer.info`（活跃/峰值纹理字节、pass 数、`tryLocal` 退化码）接入 `src/lib/diagnosticsRegistry.ts`，并提供数据库只读空间水位与孤立对象巡检 SQL（当 500 MB DB / 1 GB Storage 水位逼近 75% 时尽早提示扩容，而非静默打爆）。

### Pre-Launch B（低风险桌面渲染减负与本地地图防丢数据）

*   **G-B1（主流屏显存与局部重绘解封）**：`src/scene/post.js` 全平台统一默认 `samples = 1`，立即解锁现有 `tryLocal` 局部重绘、`ambient` 静态缓存与 4-tap `static-aa` 超采样；`2880×1800` 下 30 便签峰值纹理显存较 `343.72 MiB` 下降 `>= 90 MiB`（目标 `<= 230 MiB`，已计入 `accumulation`），拖拽局部重绘命中率 `> 90%`，真机视觉回归 `SSIM >= 0.985`（且 CAIN 黑卡通过字体就绪 + `getBBox` 实测）。
*   **G-B2（消除贴图重载尖峰与休眠开销）**：`NoteCard` 原位复用同一 `CanvasTexture`（重载峰值增量 `<= 10 MiB`），设置 `maxMipLevels = 4` 砍掉一半以上 mipmap blit pass；利用既有 `simulation.sleeping` 在卡片休眠时摘除 `onFrame` 回调，并将 `createPolaroidRig` 网格细分降至 `4×5`（减 ~80% 三角面且视觉无折角劣化）。
*   **G-B3（2D 地图零空转与本地 5 MiB 防丢数据）**：`MapCanvasEngine` 改为事件驱动渲染（静止 5 秒内 rAF 回调 `== 0`）并以预烘焙阴影精灵图替代 `ctx.shadowBlur`；停用 `mapStore` 无 ping 时的 400 ms 空转定时器；`localBlobStore` 复用单例长连接（含 `onversionchange`/`onclose` 恢复），将本地地图底图二进制以 `idb-blob:<key>` 迁入 `localBlobStore`（含 `hydrating` 门控、`pagehide` 强刷、`BroadcastChannel` 多标签同步、结构共享单场景撤销与显式配额报错），支持单房 `>= 250 MiB` 本地底图无损持久保存。
*   **G-B4（静态包体清理与防退化）**：确认无存量预设引用后清理 `32 MiB` 零引用 `public/maps/` 目录（若需兼容旧本地预设则重切 `12 MiB` 的 `0_4.jpg`），并增加构建期静态瓦片体积门禁（单瓦片 `<= 1.5 MiB`）。

--------------------------------------------------------------------------------

## Non-Goals

*   **上线前不做大 N 渲染重写**：不实现静态 `InstancedMesh` + 分页 2D 货架图集 + 活跃 `SkinnedMesh` 对象池，不实现 `RenderInputs` 全引擎 `renderEpoch` 脏驱、空间网格避让或倒排搜索索引（实测 `N <= 100` 下耗时均 `< 5.3 ms`，留待 Post-Launch C 监控触发后单独立项）。
*   **上线前不做自定义游标同步协议**：不引入 `board_seq`、`board_tombstones` 或 `xid8/xmin` 增量游标（Pre-Launch 复用仓库已验证的单行 Realtime upsert + `room_delete_signals` + 断网兜底重拉）。
*   **不做破坏性引擎与协议替换**：不重写自定义 WebGPU 引擎，不迁移 Three.js/Babylon.js 或 Yjs CRDT，不引入 KTX2 BasisU WASM 解码器，不将 `localRepository`（Demo 房 `N=100` 仅 `56 KiB`）强拆为多表 IndexedDB。
*   **不引入外部云对象存储与产品行为硬限制**：上线前不接入 Cloudflare R2 等第二家云服务（保持开源单 Supabase 一键部署）；不限制单 GM 可建房间数，不自动删除用户的历史掷骰或便签记录，不取消私有音频上传功能。
*   **严禁不安全的去重与缓存捷径**：不采用跨便签 SHA-256 哈希共享命名，不引入无用户分区或缓存 `secret` 便签的跨会话本地图片缓存，不删除 `public.event_log` 表结构，不以关闭阴影/GTAO/纸张物理弯折/燃烧特效或放宽 GM 机密权限换取跑分。
*   **不处理 Supabase Free Tier 7 天无活动休眠的平台保活绕过**：不在设计中编写违背平台条款的假心跳脚本；在非功能需求中明确运维监控与升级 Pro 档触发线。

--------------------------------------------------------------------------------

## Open Questions

经 7 透镜评审与作者确认，核心架构边界已锁定；以下 2 项仅在实施前通过只读脚本核验即可自动收敛，不阻塞本设计起草：

*   **Q1（现网 29 个疑似孤立 `campaign-media` 文件最终对账）**：执行覆盖 `notes`、`veilboard_secrets`、`campaign_settings.background_path`、`style_tokens->'archiveEntries'`、`private.campaign_archive_secrets.entries` 的只读 SQL 核对清单，确认无遗漏引用后再执行物理清理。
*   **Q2（`public/maps/` 旧本地预设兼容性核查）**：确认当前生产测试用户的浏览器中是否已无依赖 `/maps/icewind-dale/...` 等历史预设路径的存量地图；若确认无依赖则整目录移除（省 `32 MiB`），否则仅重切 `0_4.jpg` 为 `1024×1024`（省 `~11.5 MiB`）。

--------------------------------------------------------------------------------

## Critical User Journeys (CUJs)

### CUJ 1: 多人同时进房加载图文线索板并实时协作拖拽

*   **Given**: 一个云端多人房间包含 30–100 张图文便签（含部分 GM 机密便签与普通玩家公开便签），运行在 Supabase Free Tier Nano 实例上；GM 与 4 名玩家同时在线，客户端位于 `2880×1800` 主流笔记本屏幕。
*   **When**: 成员进房加载桌面图片，随后 3 名成员同时拖拽各自负责的不同便签，一名玩家在房间内删除自己创建的图片便签。
*   **Then**:
    *   `get_veilboard` 走 `(campaign_id, layer)` 索引与集合 JOIN 返回完整桌面，`storage.objects` 单次图片签名 RLS 耗时 `< 2 ms` 且 GM 机密图片对普通玩家严格返回 403/不可见；
    *   3 名成员的并行拖拽走窄列行锁更新 RPC（不锁整房、不写 `event_log`、保持浮点容差冲突检测），远端通过单行 Realtime 事件增量更新对应卡片位置而不触发整房重载；
    *   玩家删除便签时，卡片从房间即时消失且仅通过 `room_delete_signals` 通知本房间（不波及其他在线房间），对应图片路径在数据库事务内登记待回收，宽限期后由服务端安全从 Storage 清理，零 403 报错且无孤立堆积；
    *   `2880×1800` 桌面端以 `samples = 1` 运行，拖拽期命中 `tryLocal` 局部重绘、停手后 4-tap `static-aa` 自动收敛为平滑静帧并停泵，峰值纹理 VRAM 较现行降低 `>= 90 MiB`。

### CUJ 2: 玩家或 GM 上传大图/音频、长期跑团翻阅历史与删房回收

*   **Given**: GM 在房间内上传一张 `3.8 MB` PNG 线索图与私有背景音乐，且该房间已持续跑团数月积累上千条掷骰记录；之后某成员删除图片便签，或 GM 归档/删除一个废弃测试房间。
*   **When**: 成员上传大图、切歌与次日重进房间听歌、向上滚动翻阅数月前的历史掷骰，以及删除含图便签或删房。
*   **Then**:
    *   `3.8 MB` PNG 在浏览器端经共享压缩器转为单档 WebP（约 `40–180 KiB`）后以 `${campaignId}/note-${uuid}.webp` 上传，同等 1 GB 存储可多装 **~20×** 图片；
    *   同一成员首次下载的非机密图片与私有房间音频按 `userId` 分区缓存于客户端，刷新页面或切歌命中本地缓存，零重复 Supabase 出站；一旦便签转为机密或成员登出/被移出，对应本地缓存即时清除；
    *   GM 可按需选择内置静态环境音、`https://` 外链或私有上传音乐，均不受房间数限制；
    *   超过 30 天的历史掷骰自动折叠进 `dice_roll_archives` 压缩月包（表与索引占用降 **8×–15×**），玩家向上翻页时直接按月读取完整历史，**一条记录也不丢失**；
    *   删除含图便签、换图或删除整个房间时，数据库事务将失联对象路径写入 `private.storage_gc_queue`，服务端回收任务过宽限期后经 Storage API 彻底物理删除，防止任何孤立文件长期蚕食 1 GB 空间。

### CUJ 3: GM 在本地战术地图导入多张高分辨率底图并刷新恢复

*   **Given**: GM 在本地演示或本地战术地图模式下使用 `TacticalMapView`，现有旧 `localStorage` 中可能已有历史地图场景。
*   **When**: GM 连续导入 5 张 `4 MiB` 本地高分辨率战图、绘制迷雾、执行多次撤销与重做，随后在地图静止状态下停留，最后立刻刷新浏览器页面（或在同源打开第二个标签页查看）。
*   **Then**:
    *   底图二进制经单例 `localBlobStore` 写入 IndexedDB（以 `idb-blob:<key>` 引用），场景轻量 JSON 异步落盘且 `pagehide` 强刷，主线程调度耗时 `< 2 ms`，不再触发 `localStorage` 5 MiB 静默丢失；
    *   刷新后经 `hydrating` 门控完整恢复全部 5 张底图与迷雾，同源多标签页通过 `BroadcastChannel` 保持一致；若浏览器处于无痕模式禁止 IDB 或空间不足，界面显式报错并提供导出备份入口；
    *   地图静止 5 秒内 `MapCanvasEngine` 零 `requestAnimationFrame` 唤醒、`mapStore` 无 400 ms 空转定时器，拖动棋子时采用预烘焙阴影精灵图保持顺滑帧率。

### CUJ 4: 运维/开发者在上线后快速排查同步、显存或空间异常

*   **Given**: 系统已上线运行在 Supabase Free Tier，某房间反馈图片加载慢、配额将满或桌面显存偏高。
*   **When**: 开发者在浏览器控制台读取 `window.__veilboardDiagnostics` 并在数据库执行只读配额巡检 SQL。
*   **Then**:
    *   前端诊断对象完整输出 `signedUrlCache` 命中率、Realtime 频道连接与最近事件、IDB 写入延迟与配额错误计数，以及 `renderer.info` 的活跃/峰值纹理字节、pass 数与 `tryLocal` 退化原因码；
    *   数据库只读巡检 SQL 即时按房间列出 4 个存储桶的对象数、总字节数、超宽限期孤立文件数及 `dice_rolls` 行数，支撑快速定位或判断何时触发 Post-Launch C / Pro 档升级。

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

本方案全部在现有单体前端（Vite + TypeScript + 自定义 WebGPU 引擎）与单一托管 Supabase（PostgreSQL 17 + Storage + Realtime + Edge Function）架构内演进，不新增外部云服务，且所有数据库变更为向后兼容的 Expand-Contract 迁移（旧前端在灰度切换窗口内不会报错）。

### 1. 系统总体数据流与改造切点

```mermaid
flowchart LR
  subgraph Client["浏览器客户端 (PC / 移动 WebGPU)"]
    UI["Board / Inspector / Audio / Map UI"]
    COMP["共享单档 WebP 压缩器\n(复用 portraitImage.ts 管线)"]
    MCACHE["用户分区本地媒体缓存\n(IDB, 白名单驱动, 禁 secret)"]
    MSTORE["mapStore\n(轻量 JSON + 单例 localBlobStore IDB)"]
    SYNC["supabaseRepository & sheetRepository\n(单行 Realtime Upsert + room_delete_signals)"]
    GPU["WebGPU Renderer & ScenePost\n(全平台 samples=1, tryLocal + static-aa,\nNoteCard 原位复用纹理 + maxMipLevels=4)"]
    MAP2D["MapCanvasEngine\n(事件驱动 rAF + 阴影精灵图)"]
    DIAG["window.__veilboardDiagnostics\n(diagnosticsRegistry.ts)"]
  end

  subgraph Supa["现有托管 Supabase (Nano Free Tier)"]
    RPC["PostgreSQL RPCs\n- get_veilboard (集合 JOIN)\n- move_veilboard_note (窄列 FOR KEY SHARE)\n- save_veilboard_note (单次 INSERT)\n- get_dice_state (热表+压缩归档双读)"]
    DB[("PostgreSQL 17\n- notes / note_links (+复合/部分索引)\n- dice_rolls + dice_roll_archives (冷压缩)\n- room_delete_signals (全量删除信令)\n- private.storage_gc_queue (待回收队列)\n- event_log (停高频触发器, 留表结构)")]
    RLS["Storage RLS\n(veilboard_image_allowed 单房索引查询)"]
    STOR[("Supabase Storage\n4 Buckets: media / audio / portraits / maps")]
    GC["Edge Function: storage-gc\n(Service Role, >=24h 宽限期批删)"]
  end

  UI --> COMP -->|UUID 隔离路径 .webp| STOR
  UI --> SYNC <-->|HTTPS RPC / Realtime| RPC
  RPC <--> DB
  DB -->|事务内登记失联路径| GC
  GC -->|Storage API remove| STOR
  SYNC -->|visibleMediaPaths 白名单| MCACHE
  MCACHE -.缓存未命中才签 URL.-> RLS --> STOR
  UI --> MSTORE --> MAP2D
  SYNC --> GPU
  SYNC & MSTORE & GPU --> DIAG
```

---

### 2. Pre-Launch A：数据库、Storage 与同步架构设计

#### 2.1 修复 `108.32 ms` 的 `storage.objects` RLS 慢查询（零新表、保留 `anon` 公开房语义）
*   **现网根因**：`supabase/migrations/20261124000000_veilboard_upgrades.sql:136` 的 `private.veilboard_image_allowed(path, uploader)` 未提取 `campaign_id`，导致每次签名校验都全表扫描 `public.notes` 并逐行展开 `media` JSONB，还两次全扫 `private.veilboard_secrets`。
*   **目标架构**：
    1.  在 `public.notes` 上新增轻量复合索引 `notes_campaign_image_path_idx on public.notes (campaign_id, image_path) where image_path is not null`，以及 `notes_campaign_media_gin_idx on public.notes using gin (media jsonb_path_ops) where jsonb_array_length(media) > 0`（仅对真有附件的行建稀疏部分索引，几乎零磁盘开销）。
    2.  重写 `private.veilboard_image_allowed(path text, uploader text)`：先通过 `v_cid := private.storage_campaign_id(path)` 提取房间 UUID；若 `v_cid is null` 直接返回 `false`；先走 `uploader = auth.uid()::text` 短路，再仅在 `n.campaign_id = v_cid` 范围内执行单次 `LEFT JOIN private.veilboard_secrets s ON s.note_id = n.id`，将原来 3 次全表扫描合并为 **1 次单房索引点查**；显式保留 `private.is_campaign_public(v_cid)` 分支，确保公开房间 `anon` 访客图片访问不回归 403。
    3.  同步在 `private.can_read_archive_media(p_name)` 中将 `public.notes` 子查询收窄到 `n.campaign_id = v_cid`（利用同索引），把 `storage.objects` 单次 `SELECT` 从 `108.32 ms` 压至 `< 2 ms`。

#### 2.2 消除 `event_log` 死写放大、新建双写与全局房间行锁（MVCC 减肥）
*   **停高频触发器但保留表结构**：
    *   通过新迁移对 `public.notes`（`notes_activity`）、`public.quests`、`public.resources`、`public.checklist_items`、`public.event_clocks` 与 `public.campaign_settings` 停用/删除写入 `public.event_log` 的高频变更触发器；
    *   **严禁 `DROP TABLE public.event_log`**，完整保留表结构供 `create_campaign`、`update_member_profile` 等 15+ 处低频管理 RPC 继续无报错运行；在发布窗口执行 `DELETE FROM public.event_log WHERE entity_type IN ('note','quest','resource','checklist','event_clock','campaign_settings')` 并随后 `VACUUM` 回收现网 `992 KiB` 死日志空间。
*   **合并 `save_veilboard_note` 新建双写**：
    *   现行 `20261212000000_fix_note_float_conflict.sql:82,94` 新建便签先 `INSERT`（`surface_version=0`）再 `UPDATE`（`+1`）。重构为：新建分支在单条 `INSERT INTO public.notes(..., surface_version) VALUES (..., 1)` 中直接写入最终字段（机密态直接写 `'机密便签'` 占位，非机密态直接写明文与 `surface_x`/`surface_y`/`media`/`capabilities`），再按需 `INSERT INTO private.veilboard_secrets`（满足外键顺序且返回 `surface_version = 1`，与旧行为 100% 等价），将新建写事务的堆元组生成量减半。
*   **拆出高频拖拽窄列更新 RPC `public.move_veilboard_note`**：
    *   新增 RPC 签名：`move_veilboard_note(p_campaign_id uuid, p_id uuid, p_surface_x double precision, p_surface_y double precision, p_rotation numeric default null, p_expected_x double precision default null, p_expected_y double precision default null, p_expected_rotation numeric default null) returns jsonb`。
    *   锁与校验策略：不调用 `private.lock_campaign`（避免锁整房）；改为调用 `private.require_actor()`、`private.require_writes()`（维持维护模式熔断），对 `public.campaigns` 执行 `SELECT 1 FROM public.campaigns WHERE id = p_campaign_id AND status = 'active' FOR KEY SHARE`（**不阻塞同房并发拖拽，但阻断并发归档/删房**），校验成员权限后仅对目标单行 `public.notes WHERE id = p_id AND campaign_id = p_campaign_id FOR UPDATE` 执行浮点容差（`1e-9`）乐观校验，并仅 `UPDATE` 坐标/旋转/`surface_version`/`updated_at` 窄列（尽量命中 PostgreSQL HOT 更新，大幅降低索引写放大与 MVCC 膨胀）。
    *   前端 `supabaseRepository.save()` 当 `patch` 仅包含 `x`/`y`/`rotation` 子集时优先调用 `move_veilboard_note`，遇到 `PGRST202`（灰度期旧库未部署）自动降级回 `save_veilboard_note`。

#### 2.3 集合 JOIN 重写 `get_veilboard` 与核心索引
*   **补齐缺失索引**：
    *   `notes_campaign_layer_idx on public.notes (campaign_id, layer)`；
    *   `notes_campaign_active_layer_idx on public.notes (campaign_id, layer) where archived_at is null`（为桌面查询提供紧凑部分索引）。
*   **集合 JOIN 重写 `get_veilboard(uuid)`**：
    *   保持返回 JSON 结构、键名与所有字段（含 `media`、`burn_config`、`surfaceMode`、`clock`、`music`、`members`）**100% 向后兼容**，避免未刷新旧客户端触发 `supportsExtendedFields = false` 降级。
    *   内部用单条 CTE + `LEFT JOIN private.veilboard_secrets`（按 `private.veilboard_can_read(n)` 过滤）+ `LEFT JOIN public.profiles` 替代逐行 `SECURITY DEFINER` 函数 `private.veilboard_note(n)`，并将 3 次 `campaign_settings` 子查询合并为 1 次行查找，彻底消除现网 `641,408` 次 `profiles` 重复扫描。

#### 2.4 `dice_rolls` 冷热分层压缩归档（零删除用户记录、8×–15× 空间压缩）
*   **前置外键迁移**：在独立向后兼容迁移中，将 `public.dice_rolls.parent_id` 的外键约束改为 `ON DELETE SET NULL`，消除按时间窗口迁移冷行时的 `23503` 自引用外键冲突（同时保留 `parent_id` 值在归档 JSON 中，业务展示链路零丢失）。
*   **冷归档表 `public.dice_roll_archives`**：
    ```sql
    create table if not exists public.dice_roll_archives (
      campaign_id uuid not null references public.campaigns(id) on delete cascade,
      archive_month text not null, -- 'YYYY-MM'
      roll_count integer not null,
      min_created_at timestamptz not null,
      max_created_at timestamptz not null,
      rolls_payload jsonb not null, -- 列存储设为 EXTENDED（PostgreSQL LZ4/pglz TOAST 自动高压缩）
      updated_at timestamptz not null default now(),
      primary key (campaign_id, archive_month)
    );
    ```
    *   `rolls_payload` 存储该房间该自然月内已完结且 `created_at < now() - interval '30 days'` 的精简掷骰数组（保留 `id`、`actor_id`、`actor_name`、`notation`、`label`、`visibility`、`result`、`parent_id`、`check_id`、`revealed_at`、`created_at`，去除冗余空键）；将原先每条热行携带的 ~280 B 元组头与 3 条 B-Tree 索引项折叠为单行压缩 TOAST，1,000 条掷骰占用从 `~1.8 MiB` 压至 `~120–180 KiB`（**~10×–15×** 空间压缩）。
    *   **权限与读取透明化**：更新 `public.get_dice_state(p_campaign_id, p_before)`——先查热表 `public.dice_rolls`，当分页游标 `p_before` 跨越 30 天边界或热表不足一页时，自动从 `public.dice_roll_archives` 展开对应月份并执行同一套 `private.dice_visible(...)` 盲投/GM 暗投过滤后返回。前端 UI 无需改动即可无限向上翻阅历史记录。
    *   **折叠触发时机**：提供幂等函数 `private.compact_cold_dice_rolls(p_campaign_id uuid default null, p_batch_limit int default 500)`，支持在管理脚本或 `storage-gc` 维护任务中按批原子折叠（同一事务内 `UPSERT` 进归档月包并删除对应已折叠热行，并遵循 `rolls_payload` 单行上限保护，超大月份可按半月分片 `YYYY-MM-1`/`YYYY-MM-2`）。

#### 2.5 100% 精准孤立对象回收 + 单档 WebP 压缩 + 用户分区客户端缓存
*   **单档 WebP 压缩复用**：
    *   从 `src/features/sheets/data/portraitImage.ts` 抽离通用图片归一化模块 `src/data/imageCompress.ts`（保留原 `portraitImage.ts` 导出签名不变，零破坏调用方）。
    *   `src/data/supabaseRepository.ts:667` 的 `upload(file)` 在上传前调用共享压缩器：默认长边 `<= 1280 px`、质量阶梯 `[0.84, 0.74, 0.64]`、目标 `<= 180 KiB` 输出 `image/webp`（对不支持 WebP 编码的旧浏览器自动回退 `image/jpeg`，透明图保留 WebP alpha，动图 GIF 跳过重绘保真或按帧提示），路径严格保持 `${campaignId}/note-${crypto.randomUUID()}.${ext}` 以兼容既有 `campaign_media_insert` RLS。
*   **事务内登记 + 服务端 24 小时宽限期回收（解决 `campaign_media_delete` 仅限 GM 的 403 缺口）**：
    *   新增私有待回收队列表 `private.storage_gc_queue(id bigint generated always as identity primary key, bucket_id text not null, object_path text not null, campaign_id uuid, enqueued_at timestamptz not null default now(), retry_count int not null default 0, last_error text, unique (bucket_id, object_path))`。
    *   在以下数据库事务内自动将失联对象路径入队（`ON CONFLICT DO NOTHING`）：
        1.  `save_veilboard_note` 更新封面/附件时，将旧路径中不再存在于新 `image_path`/`media` 的条目入队；
        2.  `delete_veilboard_note` 删除便签时，将其 `image_path`、`media` 及关联 `veilboard_secrets` 中的媒体路径入队；
        3.  `update_campaign_music` 移除曲目时，将失联的 `campaign-audio` 路径入队；
        4.  新增 `BEFORE DELETE` 触发器于 `public.campaigns`：删房级联删除前，把该房间在 `campaign-media`、`campaign-audio`、`campaign-portraits`、`campaign-maps` 四个桶下的全部对象路径批量登记进 `private.storage_gc_queue`（绕开 PostgreSQL 外键级联无法自动删除 Storage 文件的缺口）。
    *   新增受保护 Edge Function `supabase/functions/storage-gc/index.ts`（仅允许 `service_role` 或站长签名触发，不暴露给普通用户）：扫描 `enqueued_at < now() - interval '24 hours'` 的条目，二次复核全库权威引用源（`notes`、`veilboard_secrets`、`campaign_settings.background_path`、`campaign_settings.style_tokens->'archiveEntries'`、`private.campaign_archive_secrets.entries`、`campaign_settings.music_config`、`campaign_sheets`、`tactical_map_scenes`）确认确实零引用后，分批（每批 `<= 100` 个）调用 `supabase.storage.from(bucket).remove(paths)` 物理删除，成功则移出队列，失败递增 `retry_count` 记录 `last_error`。
    *   **上线前存量孤立清理**：先运行只读对账脚本输出覆盖全部引用源的 Dry-Run 清单，人工确认现网 29 个未引用文件（`16.38 MiB`）无历史归档引用后，通过同一 Storage API 安全清理。
*   **音频多源分流与用户分区本地媒体缓存（削减 `5 GB/月` 重复出站）**：
    *   在现有 `CustomMusicTrack` 模型上扩展可选只读来源 `sourceKind`：`builtin`（免费静态 CDN CC0 环境循环音）、`external_url`（GM 输入 `https://` 直链，前端校验协议并捕获 CORS/加载失败提示）、`uploaded`（默认值，保留现有 `campaign-audio` 私有上传，完全不缩水功能）。
    *   新增客户端缓存模块 `src/data/clientMediaCache.ts`（基于独立 IndexedDB `veilboard-media-cache-v1`，按 `${userId}:${bucketId}:${objectPath}` 分区键存储 `Blob` + `lastAccessedAt`，带客户端总容量 LRU 上限如 `120 MiB`）：
        *   **严格权限边界**：仅对 `get_veilboard` 当前快照中明确返回的**非 `secret` 便签图片**与当前房间曲库中的 `uploaded` 音频启用本地缓存；**所有带 `secret` 能力的便签图片强制跳过持久化缓存**，永远只走短期签名 URL 内存展示；
        *   **即时撤权清除**：每次房间快照同步后，对比本地缓存键与当前房间可见路径白名单，凡已被移出白名单（含便签被 GM 切换为机密）的缓存条目立即 `delete()`；用户登出、切号或失去房间成员身份时清空该 `userId` 分区，彻底避免绕过服务端 RLS 撤权。
        *   命中缓存时直接生成 `URL.createObjectURL(blob)`，完全跳过 `createSignedUrl()` 调用与 Supabase 出站下载。

#### 2.6 全量接入 `room_delete_signals` 与单行 Realtime 增量同步
*   **补齐全部 5 处无过滤 `DELETE` 监听（解决首次删除与漏表陷阱）**：
    *   数据库侧对已部署的 `public.room_delete_signals`（`20261217000000`）做轻量扩展：保留既有 `notes_del_rev`、`links_del_rev`、`sheets_del_rev`，补充确认 PK 含 `campaign_id` 的 `campaign_settings` 与 `campaign_members` 的 `DELETE` 监听统一加上 `filter: campaign_id=eq.${campaignId}`；
    *   前端 `src/data/supabaseRepository.ts` 与 `src/features/sheets/data/supabaseSheetRepository.ts` 同步改造：
        1.  移除全部 5 个无房间过滤的 `DELETE` 订阅；
        2.  按 `filter: campaign_id=eq.${campaignId}` **同时订阅 `room_delete_signals` 的 `INSERT` 与 `UPDATE`**（覆盖房间历史首次删除触发 `INSERT`、后续触发 `UPDATE` 的边界）；
        3.  对 `gm_only` 角色卡删除保留既有 GM 专属 `sheet_hidden` Broadcast 通知，确保多端 GM 同步删除不失步；
        4.  从 `supabase_realtime` publication 移出经实测全为 0 行且零订阅的 `dice_checks`、`dice_presets`、`dice_reactions`（**绝不移出** `notes`、`note_links`、`campaign_sheets` 等旧客户端依赖表）。
*   **单行 Realtime 增量合并替代全房重载**：
    *   `supabaseRepository.ts` 收到 `notes` / `note_links` 的 `INSERT`/`UPDATE` Realtime 事件后，不再无条件触发整房 `get_veilboard()` 重载；改为借鉴 `supabaseSheetRepository.ts:461` 已验证的模式——非机密行直接按单行 RPC（新增轻量 `get_veilboard_note(p_campaign_id, p_id)` 复用权限校验，单次 `< 1 ms`）或安全增量载荷做本地 `boardStore` 精确 upsert，保留 `boardStore.ts:62` 既有的 `pending` 乐观锁保护，仅在 `room_delete_signals` 递增、成员角色变更、或断网重连 `SUBSCRIBED`（去重冷启动首次订阅）时触发全量 `get_veilboard()` 兜底追平。
    *   将 `readLocalExt()` 从 `mapNote()` 循环内（`src/data/supabaseRepository.ts:215`）提到 `load()` 批处理外层每批只读一次，彻底消除 `O(N²)` 局部存储解析，同时保留旧 `dossier -> id_card` 兼容。

---

### 3. Pre-Launch B：低风险桌面渲染减负与本地地图防丢数据设计

#### 3.1 全平台统一 `samples = 1`，零新 Shader 解锁既有三项快路径
*   **改点**：修改 `src/scene/post.js:147` 与 `src/scene/post.js:200`（及 `src/scene/CounterScene.js:184` 初始化传参），移除 `width * height > 6_000_000 ? 1 : this.samples` 的分辨率倒挂分叉，全平台默认 `samples = 1`。
*   **机制收益**：
    *   `2880×1800` 屏幕 `beauty` 显存从 `177.98 MiB`（4× MSAA）降至 **`39.55 MiB`**，计入自动启用的 `this.accumulation`（`19.78 MiB`，无 `rg11b10ufloat-renderable` 时两者合计 `98.88 MiB`），**净省 `~79–118 MiB` 显存**；
    *   自动激活 `src/scene/post.js:245` 的 `tryLocal` 局部损坏区重绘（拖拽单卡时仅重绘卡片与阴影微区，像素着色量降 **10×–35×**）、`ambient` 静态台面缓存与 `src/scene/post.js:331` **已写好的 4-tap 亚像素抖动 `static-aa` 静态超采样**（停手 2 帧后 4 帧收敛为等价 4× 抗锯齿静帧并停泵，文字锐利无 FXAA 糊字）。
    *   为防回归，保留 URL 调试参数（如 `?msaa=4`）供真机画质 A/B 对比，但不作为默认路径。

#### 3.2 `NoteCard` 原位贴图复用、`maxMipLevels = 4`、休眠脱钩与轻量网格
*   **消除 `~205 MiB` 重载双份显存尖峰**：修改 `src/scene/NoteCard.js:132,138,171,172` 与 `src/features/polaroids/noteTexture.js:1841`——新增 `updateNoteTexture(existingTexture, note, image, options)`：当目标 `width`/`height` 与已有 `CanvasTexture` 一致时，直接清空并重绘既有 `canvas` 后置 `existingTexture.needsUpdate = true`（不销毁重建 `CanvasTexture` 实例），直接命中 `src/engine/renderer.js:648` 已实现的 GPU 原位上传分支，零改动渲染器即可消除驱动延后回收造成的双倍纹理尖峰。
*   **减半 Mipmap Pass**：复用 `src/engine/renderer.js:607`（`SurfaceMenu3D.js:28` / `SurfaceClock3D.js:40` 已有先例），在 `createNoteTexture` 中设置 `texture.maxMipLevels = 4`，避开 WebGPU `rgba8unorm-srgb` 禁止 `STORAGE_BINDING` 的 Compute 规范坑，立即砍掉超过一半的 mipmap `beginRenderPass` blit。
*   **卡片休眠摘除 `onFrame` + 几何减面**：
    *   在 `src/scene/NoteCard.js:79,478` 引入受控的 `setActiveLoop(active)`：当卡片位置/缩放/倾角收敛、`burnActive === 0`、`!dragging`、`!printing`、`!crisisActive` 且 `this.simulation.sleeping === true` 时，自动从 `ctx.app.onFrame` 摘除回调；在 `update()`、`setHover()`、`wakeWiggle()`、`startBurn()` 或全局危机钟触发时重新挂载，静止桌面 100 张卡的每帧 JS 回调归零；
    *   将 `src/scene/NoteCard.js:92` 的 `createPolaroidRig` 细分参数从 `segmentsX: 10, segmentsY: 12`（240 tris）降至 `segmentsX: 4, segmentsY: 5`（40 tris，单卡几何减 **83%**），经真机拖拽弯折视觉验证无折角锯齿；
    *   在 `src/engine/renderer.js:1530` 中用预计算的短字符串键替代热路径 `JSON.stringify(blend ?? null)`。

#### 3.3 2D 地图零空转、预烘焙阴影精灵图与 `mapStore` 单例 IDB 防丢数据
*   **事件驱动渲染与去 `shadowBlur`**：
    *   `src/features/map/MapCanvasEngine.ts:1048` 复刻兄弟引擎 `src/features/map/DioramaCanvasEngine.ts:348` 的 `requestRender()` 模式：仅在 `dirty === true` 或 `pings.length > 0`（含活跃过渡动画）时申请下一帧 `requestAnimationFrame`，静止后 `rafId = 0` 彻底停泵；
    *   将 `MapCanvasEngine.ts:1644`（棋子）与 `:1752`（图钉）每帧逐元素 `ctx.shadowBlur` 替换为初始化时在离屏小画布预烘焙的径向渐变阴影精灵图（`drawImage` 替代高斯模糊）；
    *   `src/features/map/mapStore.ts:250` 的 `pingTimer` 改为按需启停：仅当 `pings.length > 0` 时启动 `setInterval`，`pings` 清空后立即 `clearInterval`。
*   **单例 `localBlobStore` 与 `mapStore` 防静默丢数据迁移**：
    *   修改 `src/data/localBlobStore.ts:57`：将 `openDb()` 缓存为模块级单例 `Promise<IDBDatabase>`，注册 `db.onversionchange = () => { db.close(); dbPromise = null; }` 与 `db.onclose = () => { dbPromise = null; }`，防止多标签页 schema 升级死锁与连接泄漏；
    *   在 `src/features/map/mapStore.ts` 中，保持与远端 `physical_tactical_maps` 的清晰分工（本地模式与本地缓存使用独立 IDB，不改既有音频/立绘库结构）：
        1.  底图二进制通过 `createLocalBlobStore("veilboard-local-maps", "blobs")` 落盘，场景 JSON 仅存独立协议前缀 `idb-blob:<key>`（避开 `mapStore.ts:38` 原先过滤 `blob:` URL 的逻辑），体积压至几十 KiB；
        2.  **水合防覆盖门控**：新增 `hydrating: boolean` 状态位，在异步读取 IDB 与一次性迁移旧 `localStorage`（`veilboard:tactical-maps:v2:${campaignId}`）完成前禁止 `persist()` 覆盖空数组；旧 `localStorage` 数据仅在 IDB 校验落盘成功后写入迁移标记并延迟清理（保留回滚安全垫）；
        3.  **关页防丢 + 多标签一致 + 结构共享撤销**：写入采用短微任务合批 + 监听 `pagehide`/`visibilitychange` 强刷待写队列；通过 `BroadcastChannel("veilboard:map:" + campaignId)` 同步同源多标签页；`pushHistory()` 仅深拷贝当前 `activeSceneId` 单个场景，其余未修改场景共享原对象引用；移除 `mapStore.ts:215` 的静默 `catch {}`，在 `storage_quota_exceeded` 或 `idb_unavailable`（无痕模式）时向 UI 暴露可感知错误与 JSON 导出兜底；
        4.  对 `public/maps/`（`32 MiB`）执行脚本核验，确认无引用后整目录清理（或重切 `0_4.jpg`）并在构建脚本增加单瓦片 `<= 1.5 MiB` 体积门禁。

---

### 4. 端到端可观测性与免费档水位监控设计

复用既有的 `src/lib/diagnosticsRegistry.ts`（`window.__veilboardDiagnostics`），补齐 4 块缺失诊断切片与 1 份只读数据库巡检 SQL：

1.  **`boardSync` 切片（由 `supabaseRepository.ts` / `boardStore.ts` 注册）**：`channelStatus`、`mediaUrlCacheStats`（`hits/misses/batchCalls/errors`）、`clientMediaCacheStats`（`hits/misses/evictions/approxBytes`）、`incrementalUpsertCount`、`fullReloadCount`、`deleteSignalRevs` 及最近 30 条脱敏同步事件环形缓冲。
2.  **`render` 切片扩展（`src/engine/renderer.js:286` + `src/scene/post.js` + `CounterScene.js:1392`）**：在 `renderer.info` 增补 `activeTextureBytes`、`peakTextureBytes`、`bufferCount`、`bindGroupCount`、`lastSubmitPasses`；在 `ScenePost` 暴露 `samples`、`localHitCount`、`localFallbackReason`（如 `bloom`/`blur`/`mediaMask`/`damageOverflow`）及 `activeNoteLoopCount`。
3.  **`localStorageHealth` 切片（由 `mapStore.ts` / `localBlobStore.ts` 注册）**：`hydrating`、`openDbCalls`（稳态恒为 `1`）、`lastPersistMs`、`quotaErrorCount`、`blobCount`。
4.  **数据库只读水位巡检脚本（`scripts/supabase-storage-audit.mjs`）**：输出 `pg_database_size` 占 500 MB 比例、前 10 大表体积与死元组、4 个 Storage 桶对象数/字节数占 1 GB 比例、`private.storage_gc_queue` 积压数、疑似孤立文件清单（Dry-Run）与 `dice_rolls`/`dice_roll_archives` 占比，明确当数据库或对象存储水位达到 **75%** 时触发运维预警与 Post-Launch C / Pro 档扩容评估。

--------------------------------------------------------------------------------

## Alternatives Considered

以下备选方案在头脑风暴七透镜评审或本设计文档起草的架构抉择门控中被明确否决，并保留完整技术依据：

### Alternative A: 通过单 GM 建房数上限、单房硬配额与 `dice_rolls` 按窗口删除压缩空间

*   **Pros**: 实施成本最低，可以直接靠硬上限保证单房与全站存储占用绝对封顶，无需编写 `dice_roll_archives` 月度折叠表与双读逻辑。
*   **Cons**: 以牺牲产品自由度与用户数据完整留存为代价，直接限制 GM 创建房间数量并会永久销毁跑团超过 90 天或 500 条的历史掷骰记录。
*   **Reason for Rejection**: Rejected by author: 作者明确要求不从业务行为上限制用户房间数或删除用户历史记录，而是在现有架构内通过消除写放大、冷历史折叠压缩、单档 WebP 与 100% 孤立对象回收提升单位字节利用效率。

### Alternative B: 接入外部零出站对象存储（如 Cloudflare R2）托管 4 个媒体存储桶

*   **Pros**: 在不限制房数与保留私有大文件上传的前提下，可直接获得免费 10 GB 存储与零出站流量费，彻底移出 Supabase Free Tier 的 `1 GB` 存储与 `5 GB/月` 媒体出站上限。
*   **Cons**: 引入第二家云基础设施，需要额外部署预签名 URL Edge Function、配置跨域 CORS 与独立对象生命周期，无法直接复用原生 `storage.objects` RLS，显著抬高临近上线时的联调风险与开源项目“单一 Supabase 一键自部署”门槛。
*   **Reason for Rejection**: Rejected by author: 临近上线阶段优先保持单一 Supabase 后端零外部云依赖，先通过选项 1 榨干现有栈的存储与出站效率；仅在监控水位逼近 75% 后再评估外置对象存储或升级付费档。

### Alternative C: 取消私有房间音频上传托管（仅保留静态内置音轨与 `https://` 外链）

*   **Pros**: 不引入外部云服务即可将单文件 20 MiB、高出站的音频流量从 Supabase Storage 彻底剥离，显著延后 1 GB 存储与 5 GB/月出站触顶时间。
*   **Cons**: 削减了已实现的 GM 上传本地私有背景音乐功能，改变既有产品契约。
*   **Reason for Rejection**: Rejected by author: 违背不削减既有功能的前提；改为保留 `campaign-audio` 私有上传，叠加内置静态音轨/外链引导与客户端本地缓存以降低重复出站。

### Alternative D: 上线前实施静态便签 `InstancedMesh` + `texture_2d_array` + 活跃 `SkinnedMesh` 对象池与 Compute Shader Mipmap

*   **Pros**: 理论上可将 `N=1,000` 静止便签的 Draw Call 压缩至个位数。
*   **Cons**:
    1.  `src/engine/renderer.js:264` 未申请提高 `maxTextureArrayLayers`，WebGPU 保底上限仅 `256` 层且强制同数组各层尺寸一致，无法混装多种比例卡片与多档 LOD，且 `src/engine/wgsl.js:395` 无 `2d-array` 底座；
    2.  `src/engine/renderer.js:538` 为 sRGB 纹理分配 `rgba8unorm-srgb`，WebGPU 规范禁止 sRGB 格式声明 `GPUTextureUsage.STORAGE_BINDING`，且引擎无任何 Compute Pipeline 基础设施；
    3.  `src/engine/renderDamage.js:71` 对 `InstancedMesh` 增删实例键会污染整批包围盒，反杀 `tryLocal` 局部重绘；同时漏算 `RopeLinkLayer.js:408` 扣环与标签 Draw Call；
    4.  真实房间 95% 在 10–80 张便签，上线前重写会引入高视觉回归与维护债。
*   **Reason for Rejection**: Rejected by author after Goldfish review (`egm-design`, `egm-codebase-details`, `egm-zoom-out`, `egm-inventive-catalyst`): 改用引擎已具备的 `samples = 1` + `NoteCard` 原位贴图复用 + `maxMipLevels = 4` + 休眠停帧拿走高确定性收益；若未来真实单房活跃卡持续超过 200 张，再以分页 2D 货架图集（`4096×4096` + `uvRect`）与单槽脏区单独立项。

### Alternative E: 取消 `<= 6 MP` 强开 `4× MSAA` 后自建 FXAA / SMAA 或交互期抖动 TAA

*   **Pros**: 表面上可在移动帧提供全屏平滑抗锯齿。
*   **Cons**: `src/scene/post.js:35,331` 早已内置 `samples === 1` 的 4-tap 抖动 `static-aa` 静态超采样；FXAA 会模糊斜置中文小字与 CAIN 黑卡字框并在局部脏区边缘产生接缝；交互期 TAA 相机抖动会移动全屏像素直接废掉 `tryLocal` 局部重绘。
*   **Reason for Rejection**: Rejected by author after Goldfish review (`egm-zoom-out`, `egm-codebase-details`, `egm-inventive-catalyst`): 直接复用已验证的 `tryLocal` + 4-tap `static-aa`，零新增 Shader 与维护成本。

### Alternative F: 去房间全局锁的同时采用无锁 `board_seq` 驱动 `since_seq` 增量同步

*   **Pros**: 避免在 `campaigns` 表上加单行自增写锁。
*   **Cons**: PostgreSQL MVCC 下无锁 `SEQUENCE` 分配顺序与事务提交可见性顺序不一致，并发提交会导致客户端跳过晚提交事务而静默永久丢更新；若改为房间单行计数更新，又重新引入了房间级全局写锁。
*   **Reason for Rejection**: Rejected by author after Goldfish review (`egm-design`, `egm-zoom-out`, `egm-implementation-readiness`, `egm-inventive-catalyst`): 上线前复用仓库已验证的单行 Realtime upsert + `room_delete_signals` + 断网兜底重拉；未来如需游标同步再使用内核 `xid8` + `pg_snapshot_xmin` 安全水位。

### Alternative G: 媒体上传采用两档 WebP + 内容 SHA-256 跨便签去重 + 无用户隔离的跨会话本地缓存

*   **Pros**: 相同图片跨便签仅存一份，桌面与检视各取所需分辨率。
*   **Cons**: 破坏 `campaign_media_insert` 的 `%/note-%` 路径前缀与 `veilboard_image_allowed` 密级判定；删卡回收会误删共享同一哈希的另一张存活便签，`upsert: false` 冲突暴露 GM 机密图存在性侧信道；两档文件使对象数与回收复杂度翻倍；不按 `userId` 分区且缓存 `secret` 便签会绕过服务端 RLS 撤权。
*   **Reason for Rejection**: Rejected by author after Goldfish review (`egm-design`, `egm-codebase-details`, `egm-zoom-out`, `egm-implementation-readiness`, `egm-inventive-catalyst`): 改为共享单档 WebP 压缩 + UUID 隔离路径 + 严格禁缓存 `secret` 便签的用户分区缓存。

### Alternative H: 上线前将 `localRepository` 拆成多表 IndexedDB，或引入 KTX2 / 第三方 3D 引擎 / Yjs CRDT

*   **Pros**: 理论扩展上限高。
*   **Cons**: `localRepository` 在 `N=100` 下仅 `56 KiB` / `0.61 ms`，强改多表 IDB 徒增迁移复杂度；KTX2 需打包 BasisU WASM 转码器增大首屏体积；更换大引擎与客户端 CRDT 会破坏现有 GM 机密服务端裁剪边界并大幅拉长上线周期。
*   **Reason for Rejection**: Rejected by author after Goldfish review (`egm-zoom-out`, `egm-implementation-readiness`, `egm-inventive-catalyst`): 保持既有引擎与服务端权威模型，仅针对实际溢出点把 `mapStore` 大底图迁入复用连接的 `localBlobStore`。

--------------------------------------------------------------------------------

## Non-Functional Requirements

### 1. Security & Privacy（安全与权限红线）
*   **GM 机密隔离零降级**：
    *   重写后的 `private.veilboard_image_allowed` 与集合 JOIN 版 `get_veilboard` 必须对 `player`/`observer` 严格隐藏 `private.veilboard_secrets` 正文与机密图片路径，并完整保留 `anon` 访客对公开房间（`private.is_campaign_public`）的只读图片权限；
    *   `get_dice_state` 读取 `dice_roll_archives` 冷归档月包时，必须对展开的每条记录执行与热表完全一致的 `private.dice_visible(campaign_id, actor_id, visibility, revealed_at)` 盲投/暗投校验；
    *   `clientMediaCache.ts` 严格按 `userId` 分区，**绝对禁止将带 `secret` 能力的便签图片写入 IndexedDB 持久缓存**；每次房间快照同步后立即驱逐不在当前可见白名单中的键，登出、切号或被移出房间时清空该用户分区；
    *   `supabase/functions/storage-gc` 仅允许 `service_role` 密钥或受保护管理口令调用，并在删除前执行数据库二次引用复核，防止恶意触发误删。

### 2. Performance, Storage & Quota Economics（性能与免费档物理红线）
*   **实测目标门槛**：
    *   `storage.objects` 单次 `SELECT` 耗时 `< 2 ms`（较现网 `108.32 ms` 提速 **>50×**）；
    *   `get_veilboard` 集合 JOIN 提速 `>= 5×`（PGlite 千签 `289.75 ms -> <= 55 ms`），常规单卡位置同步通过单行 Realtime 增量完成（DB CPU 降 **>100×**，含公网 RTT 端到端感知延迟降 **5×–20×**）；
    *   现网 `campaign-media` 经孤立清理 + 单档 WebP 压缩后由 `18.83 MiB` 压至 `~0.45 MiB`（**~42×**）；`dice_roll_archives` 对 30 天前冷掷骰实现 **8×–15×** 空间压缩；高频 `event_log` 新增 `= 0`；
    *   `2880×1800` 下 30 便签峰值纹理显存较 `343.72 MiB` 下降 `>= 90 MiB`（目标 `<= 230 MiB`，已计入 `accumulation`），重载尖峰增量 `<= 10 MiB`，拖拽期 `tryLocal` 命中率 `> 90%`，真机 `SSIM >= 0.985`；`MapCanvasEngine` 静止 5 秒 rAF `== 0`；`mapStore` 本地保存主线程调度 `< 2 ms` 且支持 `>= 250 MiB` 无损恢复。
*   **物理总盘子与升级触发线（显式承压边界）**：
    *   因选项 1 坚持不限制用户房数与历史记录条数且停留在 Supabase Free Tier，全站仍受 `500 MB DB / 1 GB Storage / 5 GB Egress / 200 Realtime 并发 / 7 天无活动自动暂停` 物理天花板约束；
    *   运维水位预警线：通过 `scripts/supabase-storage-audit.mjs` 定期巡检，当 **DB 占用 >= 375 MB（75%）**、**Storage 占用 >= 750 MB（75%）** 或 **月出站 >= 3.75 GB（75%）** 时，作为明确的架构升级信号——优先执行“将 4 桶大文件外置至 R2 零出站存储（Alternative B）”或升级 Supabase Pro 档；对于 7 天休眠限制，上线初期需由运维监控真实活跃度并在需要持续在线 SLA 时升级付费档，不编写违背平台规则的伪心跳脚本。

### 3. Rollout, Backward Compatibility & Rollback（发布、版本交错与回滚）
*   **Expand-Contract 发布顺序**：
    1.  **阶段 1（仅后端向后兼容迁移）**：先推送 PostgreSQL 迁移（索引、`veilboard_image_allowed` 重写、集合 JOIN `get_veilboard` 保持原返回结构、`save_veilboard_note` 单次 `INSERT`、`move_veilboard_note`、`get_veilboard_note`、`dice_rolls` 外键改 `ON DELETE SET NULL` + `dice_roll_archives`、`private.storage_gc_queue`、停高频 `event_log` 触发器）。旧版前端在此期间 100% 正常工作。
    2.  **阶段 2（部署 `storage-gc` Edge Function 与前端发版）**：前端带 `PGRST202` 降级保护调用 `move_veilboard_note` / `get_veilboard_note`，接入 `room_delete_signals`（`INSERT` + `UPDATE`）、单档 WebP 上传、`clientMediaCache`、`samples = 1`、原位贴图复用与 `mapStore` IDB 迁移（旧 `localStorage` 迁移通过后先留安全垫，不立即销毁）。
    3.  **阶段 3（存量清理与发布表瘦身）**：前端全量切流稳定后，执行现网 29 个孤立文件只读 Dry-Run 核验与清理、清理 `event_log` 高频历史死行并 `VACUUM`、从 `supabase_realtime` publication 移出 3 张 0 行遗留表。
*   **快速回滚预案**：
    *   前端任意渲染异常（如某 GPU 驱动 `samples = 1` 兼容问题）可通过 `?msaa=4` 即时定位，前端静态构建可直接回滚至上一版本（因为数据库契约 100% 向下兼容）；
    *   `mapStore` IDB 迁移保留旧 `localStorage` 键回滚缓冲，回退旧前端不会丢历史数据；
    *   数据库侧 `event_log` 表结构保留，如需恢复任何触发器或旧版函数定义，可由单条回滚 SQL 立即重建；`storage-gc` 带 `>= 24h` 宽限期与二次引用校验，未执行物理删除前任何误入队记录可直接从队列移除。

--------------------------------------------------------------------------------

### Additional Resources

*   前序头脑风暴与 7 透镜评审定稿简报：[concepts_brief_100x_render_storage.md](../../concepts_brief_100x_render_storage.md)
*   同仓手机端 PL 适配与物理战术地图同步设计：[mobile-pl-adaptation-and-tactical-map-sync.md](./mobile-pl-adaptation-and-tactical-map-sync.md)
*   Apple Silicon Metal 3 5K 渲染基线报告：[render-performance-20261208.md](../render-performance-20261208.md)
*   Supabase 迁移与运维手册：[supabase/OPERATIONS.md](../../supabase/OPERATIONS.md)

### Future Improvements

*   **Post-Launch C1（大 N 渲染合批，触发线：单房活跃桌面便签持续 > 200 张）**：引入分页 2D 货架图集（`4096×4096` + `uvRect`，绕开 WebGPU 256 层限制）、稳定槽位缩放置零的 `InstancedMesh`（同步改造 `src/engine/renderDamage.js` 单槽脏区与 `src/scene/RopeLinkLayer.js` 扣环/标签合批），并视实测需要引入 `RenderInputs` 受控脏位与空间网格避让。
*   **Post-Launch C2（内核水位增量游标，触发线：高并发房断网追平或重拉压力显现）**：基于 PostgreSQL `updated_xid xid8 DEFAULT pg_current_xact_id()` 与 `pg_snapshot_xmin(pg_current_snapshot())` 实现零房间锁且无 MVCC 漏读的增量追平流，并叠加拖拽期 Realtime Broadcast 剥离。
*   **Post-Launch C3（冷热对象存储分层，触发线：免费档 Storage 或 Egress 逼近 75%）**：将 `campaign-audio` 与高分战术地图外置至免出站费的对象存储（如 Cloudflare R2），由既有 Supabase Edge Function 统一签发短时授权。

--------------------------------------------------------------------------------

## Detailed Implementation Plan

本实施计划按 **Expand-Contract 三阶段** 顺序组织，覆盖所有需要新建、修改或清理的数据库迁移、Edge Function、前端模块、构建/运维脚本、文档与自动化测试。所有改动遵循 100% 向下兼容契约，不限制用户房数或删除历史记录。

### Target Files to Create/Modify

#### 1. `supabase/migrations/20261218010000_storage_rls_and_query_indexes.sql` (Create)

*   **Type / Scope**: PostgreSQL Migration（Storage RLS 提速、查询索引、集合 JOIN `get_veilboard`、单行 `get_veilboard_note`）
*   **Proposed Changes**:
    *   新增 `private.storage_campaign_id(p_name text) returns uuid`（`IMMUTABLE STRICT`），使用正则提取对象路径首段 UUID，无法解析时返回 `NULL`。
    *   新增稀疏局部索引：
        *   `notes_campaign_image_path_idx` ON `public.notes (campaign_id, image_path) WHERE image_path IS NOT NULL`；
        *   `notes_media_gin_idx` ON `public.notes USING gin (media jsonb_path_ops) WHERE media IS NOT NULL`；
        *   `notes_campaign_layer_idx` ON `public.notes (campaign_id, layer)`；
        *   `notes_campaign_active_idx` ON `public.notes (campaign_id, updated_at DESC) WHERE archived_at IS NULL`。
    *   重写 `private.veilboard_image_allowed(path text, uploader text)`（保持 2 参既有签名以兼容现行 Storage RLS 策略）：先提取 `v_campaign_id := private.storage_campaign_id(path)`，再仅扫描该房间内命中 `image_path = path` 或 `media @> jsonb_build_array(jsonb_build_object('path', path))` 的局部索引行；完整保留 `uploader` 本人、成员 `private.is_member(v_campaign_id)`、`private.is_campaign_public(v_campaign_id)`（支持 `anon` 公开房只读）及 `private.can_view_secret(v_campaign_id, note.id)` 机密校验。
    *   重写 `public.get_veilboard(p_campaign_id uuid)`：消除 `notes` / `note_links` / `profiles` / `veilboard_secrets` 的相关子查询与多次重复扫描，改为集合 `LEFT JOIN` 一次性装配 JSON，返回字段结构与既有版本 100% 一致。
    *   新增单行 RPC `public.get_veilboard_note(p_campaign_id uuid, p_note_id uuid) returns jsonb`：与 `get_veilboard` 共用相同的成员权限与 `private.can_view_secret` 裁剪规则，仅返回单张便签的标准化 JSON 对象（无权限或不存在时返回 `NULL`）。

#### 2. `supabase/migrations/20261218020000_write_amp_and_drag_rpc.sql` (Create)

*   **Type / Scope**: PostgreSQL Migration（写放大治理与窄列拖拽 RPC）
*   **Proposed Changes**:
    *   显式 `DROP TRIGGER IF EXISTS` 停用挂在 `notes`、`note_links`、`campaign_clocks`、`campaign_settings`、`dice_rolls` 及对应更新链路上的 6 个高频 `event_log` 触发器；保留 `public.event_log` 表结构与低频安全审计 RPC（如 `create_campaign`、`update_member_profile` 等 15+ 处写入）。
    *   重写 `public.save_veilboard_note(...)`：将“新建便签先 `INSERT` 再立即 `UPDATE`”合并为单次 `INSERT`，保持新卡 `surface_version = 1`，并在写入 `public.notes` 之后再写入 `private.veilboard_secrets` 以满足外键顺序。
    *   新增窄列拖拽 RPC：
        ```sql
        public.move_veilboard_note(
          p_campaign_id uuid,
          p_note_id uuid,
          p_x double precision,
          p_y double precision,
          p_rotation double precision,
          p_z_index integer,
          p_expected_x double precision,
          p_expected_y double precision,
          p_expected_version integer
        ) returns jsonb
        ```
        逻辑顺序：`perform private.require_writes()` -> `select id from public.campaigns where id = p_campaign_id for key share` -> `select ... from public.notes where id = p_note_id and campaign_id = p_campaign_id for update` -> 校验版本或 `abs(x - p_expected_x) <= 1e-9 and abs(y - p_expected_y) <= 1e-9`（延续 `20261212000000_fix_note_float_conflict.sql` 浮点容差）-> 仅更新坐标、旋转、层级、`version = version + 1`、`updated_at = now()` -> 返回 `{ id, x, y, rotation, z_index, version, updated_at }`。

#### 3. `supabase/migrations/20261218030000_dice_roll_archives.sql` (Create)

*   **Type / Scope**: PostgreSQL Migration（冷掷骰月度 TOAST 折叠与透明双读）
*   **Proposed Changes**:
    *   将 `public.dice_rolls(parent_id)` 自引用外键修改为 `ON DELETE SET NULL`，避免将已归档旧行从热表迁出时被子记录拦截。
    *   新建月度折叠表 `public.dice_roll_archives`：
        ```sql
        (
          campaign_id uuid not null references public.campaigns(id) on delete cascade,
          month_bucket date not null,
          roll_count integer not null,
          min_created_at timestamptz not null,
          max_created_at timestamptz not null,
          payload jsonb not null, -- 按月聚合数组，由 PG TOAST 自动压缩
          updated_at timestamptz not null default now(),
          primary key (campaign_id, month_bucket)
        )
        ```
        开启 RLS，仅允许 `private.is_member(campaign_id)` 执行 `SELECT`，写权限仅授予 `service_role`。
    *   新增 `private.archive_old_dice_rolls(p_older_than_days integer default 30, p_batch_limit integer default 5000) returns jsonb`：在单事务内选取超过 `p_older_than_days` 天的冷行，按 `(campaign_id, date_trunc('month', created_at)::date)` 合并进 `dice_roll_archives.payload`（按 `id` 去重保序），确认落盘后再从 `public.dice_rolls` 删除已折叠行，确保零记录丢失。
    *   更新 `public.get_dice_state(...)`：优先读取热表 `public.dice_rolls`；当请求窗口或历史翻页越过热表最早时间戳时，按月倒序展开 `dice_roll_archives.payload`，并对每条展开记录逐行应用 `private.dice_visible(campaign_id, actor_id, visibility, revealed_at)` 校验（盲投/暗投权限零降级）。

#### 4. `supabase/migrations/20261218040000_storage_gc_queue_and_realtime_trim.sql` (Create)

*   **Type / Scope**: PostgreSQL Migration（4 桶事务内 GC 入队队列、二次引用复核与 Realtime Publication 瘦身）
*   **Proposed Changes**:
    *   新建 `private.storage_gc_queue`：
        ```sql
        (
          id bigserial primary key,
          bucket_id text not null,
          object_path text not null,
          campaign_id uuid,
          reason text not null,
          enqueued_at timestamptz not null default now(),
          unique (bucket_id, object_path)
        )
        ```
        撤销 `public`/`anon`/`authenticated` 所有权限，仅授予 `service_role`。
    *   新增事务内入队触发器（覆盖 4 桶 `campaign-media` / `campaign-audio` / `campaign-portraits` / `campaign-maps`）：
        *   `public.notes`（`AFTER UPDATE` 旧图替换 / `AFTER DELETE`）；
        *   `public.campaign_settings`（`AFTER UPDATE` 音乐轨道移除或归档清除）；
        *   `public.campaign_sheets`（`AFTER UPDATE` 立绘替换 / `AFTER DELETE`）；
        *   `public.tactical_map_scenes`（`AFTER UPDATE` 底图替换 / `AFTER DELETE`）；
        *   `public.campaigns`（**`BEFORE DELETE`** 一次性扫描并收集该房在 4 张业务表与 `archiveEntries` 中的全部存储路径写入队列，防止 `ON DELETE CASCADE` 先删子表丢失路径）。
    *   新增 `private.is_storage_object_referenced(p_bucket_id text, p_object_path text) returns boolean`（`SECURITY DEFINER`）：全库复核 `notes.image_path`、`notes.media`、`campaign_settings` 音频配置与 `archiveEntries` 快照、`campaign_sheets` 立绘路径及 `tactical_map_scenes` 路径，供 `storage-gc` 删前二次校验。
    *   安全地从 `supabase_realtime` publication 移出 3 张 0 行遗留表（`public.dice_checks`、`public.dice_presets`、`public.dice_reactions`）。

#### 5. `supabase/functions/storage-gc/index.ts` (Create)

*   **Type / Scope**: Supabase Edge Function（Deno，孤立存储对象安全回收）
*   **Proposed Changes**:
    *   入口强制校验 `Authorization` 为 `service_role` 密钥（或专用管理密钥），拒绝匿名与普通用户调用。
    *   接收参数 `{ dryRun?: boolean, graceHours?: number, batchSize?: number }`，强制 `graceHours = Math.max(24, graceHours ?? 24)`、`batchSize = Math.min(100, batchSize ?? 50)`。
    *   查询 `private.storage_gc_queue` 中 `enqueued_at <= now() - interval 'graceHours'` 的批次 -> 逐条调用 `private.is_storage_object_referenced(bucket_id, object_path)`：
        *   仍被引用：直接移出队列（记录 `skipped_referenced`）；
        *   确认无引用且非 `dryRun`：按 `bucket_id` 分组调用 `supabase.storage.from(bucketId).remove(paths)`（绝不直删 `storage.objects` 行），仅在 API 返回成功后删除对应队列行；
        *   输出 `{ dryRun, scanned, deleted, skippedReferenced, failed }` 审计摘要。

#### 6. `supabase/OPERATIONS.md` (Modify)

*   **Type / Scope**: 运维手册与上线 Runbook
*   **Proposed Changes**:
    *   补充三阶段 Expand-Contract 发布命令与回滚 SQL 模板；
    *   记录 `storage-gc` 部署、Dry-Run 核验现网 29 个历史孤立文件及正式清理步骤；
    *   记录高频 `event_log` 历史死行清理、`VACUUM (ANALYZE)`、`archive_old_dice_rolls` 定时执行与 `npm run supabase:audit` 的 `75%` 水位巡检阈值和升级决策树（外置 R2 或升 Pro 档）。

#### 7. `src/data/imageCompress.ts` (Create)

*   **Type / Scope**: Shared Frontend Media Module（单档 WebP 压缩器）
*   **Proposed Changes**:
    *   抽离自 `src/features/sheets/data/portraitImage.ts` 的画布缩放与多轮质量二分编码管线，导出统一接口：
        ```ts
        export interface ImageCompressOptions {
          maxEdge: number;
          targetBytes: number;
          hardMaxBytes: number;
          preferredMime?: "image/webp" | "image/jpeg";
          preserveAlpha?: boolean;
        }
        export function compressImageFile(file: File | Blob, options: ImageCompressOptions): Promise<CompressedImageResult>
        ```
    *   提供便签默认配置常量 `NOTE_IMAGE_COMPRESS_OPTIONS`（`maxEdge: 1600`、`targetBytes: 256_000`、`hardMaxBytes: 1_572_864`、WebP 优先，浏览器不支持 `canvas.toBlob("image/webp")` 时降级 JPEG）。
    *   绝不引入内容哈希跨便签去重；调用方继续生成独立 UUID 路径 `${campaignId}/note-${uuid}.webp`。

#### 8. `src/features/sheets/data/portraitImage.ts` (Modify)

*   **Type / Scope**: Frontend Media Adapter（角色卡立绘压缩复用）
*   **Proposed Changes**:
    *   移除内部重复的解码/缩放/质量搜索代码，改为委托给 `src/data/imageCompress.ts`，保持既有 `MAX_PORTRAIT_BYTES`、`TARGET_PORTRAIT_BYTES`、`MAX_PORTRAIT_EDGE`、`PortraitImageError` 与 `normalizePortraitImage()` 签名与错误语义完全不变。

#### 9. `src/data/clientMediaCache.ts` (Create)

*   **Type / Scope**: Frontend Storage Cache（按用户分区的 IndexedDB 媒体出站缓存）
*   **Proposed Changes**:
    *   创建专用数据库 `veilboard-media-cache-v1`（单例 `Promise<IDBDatabase>` 连接，带 `onversionchange` / `onclose` 重置），对象仓库主键 `${userId}:${bucketId}:${objectPath}`，索引 `(userId, campaignId)` 与 `lastAccessAt`。
    *   内置总容量配额（默认 `120 MiB`）与按 `lastAccessAt` 的 LRU 淘汰。
    *   导出接口：
        *   `getCachedBlob(userId, bucketId, objectPath)`；
        *   `putCachedBlob(userId, campaignId, bucketId, objectPath, blob, { isSecret })`（`isSecret === true` 时立即丢弃并删除可能存在的旧键，**绝不落盘**）；
        *   `reconcileCampaignWhitelist(userId, campaignId, allowedNonSecretKeys)`（批量删除不在白名单中的所有该房间缓存键）；
        *   `clearUserPartition(userId)`（登出/切号清空该用户全部缓存）。

#### 10. `src/data/signedUrlCache.ts` (Modify)

*   **Type / Scope**: Frontend Media Loader（L1 签名 URL + L2 安全本地缓存协同）
*   **Proposed Changes**:
    *   为 `createSignedUrlCache` 增加可选 `mediaCache` 与 `resolveSecurityContext` 钩子：对已标记非 `secret` 的路径优先命中 `clientMediaCache` 返回 `ObjectURL`，未命中时签发短期签名 URL、拉取后异步回填；对 `secret` 或匿名态严格绕过 L2 持久缓存。
    *   扩展 `SignedUrlCacheStats`，记录 `idbHits`、`idbMisses`、`idbEvictions` 与 `secretBypassCount`。

#### 11. `src/data/supabaseRepository.ts` (Modify)

*   **Type / Scope**: Cloud Repository & Realtime Sync Core
*   **Proposed Changes**:
    *   便签图片上传改为先经 `compressImageFile(file, NOTE_IMAGE_COMPRESS_OPTIONS)` 再上传至 `campaign-media` 的 `${campaignId}/note-${uuid}.webp`。
    *   便签纯位置/旋转/层级保存优先调用 `move_veilboard_note`；若返回 PostgreSQL/PostgREST `PGRST202`（函数未部署），在当前会话标记降级并透明回退至 `save_veilboard_note`。
    *   移除 4 处无 `filter` 的全库 `DELETE` 订阅：
        *   新增对 `public.room_delete_signals` 的订阅（`filter: campaign_id=eq.${campaignId}`，**同时监听 `INSERT` 与 `UPDATE`**，比较 `notes_del_rev` / `links_del_rev` 单调递增触发轻量同步）；
        *   为 `campaign_settings` 与 `campaign_members` 的 `DELETE` 监听补齐 `campaign_id=eq.${campaignId}` 过滤。
    *   将 `notes` / `note_links` 的常规 `INSERT`/`UPDATE` 回调从“无条件全量 `get_veilboard`”改为“调用单行 `get_veilboard_note` 原位 upsert 进本地状态”；仅在首屏加载、断网重连追平或 `room_delete_signals` 递增时执行全量 `get_veilboard`。
    *   在 `get_veilboard` 映射逻辑中将 `readLocalExt()` 提升到 `notes.map(...)` 循环外部单次读取。
    *   每次完整快照同步完成后调用 `clientMediaCache.reconcileCampaignWhitelist(...)`；向 `diagnosticsRegistry` 注册 `boardSync` 切片。

#### 12. `src/features/sheets/data/supabaseSheetRepository.ts` (Modify)

*   **Type / Scope**: Character Sheets Realtime Sync
*   **Proposed Changes**:
    *   替换第 485 行无过滤的 `campaign_sheets` `DELETE` 订阅，改为监听 `public.room_delete_signals`（`filter: campaign_id=eq.${campaignId}`，**同时监听 `INSERT` 与 `UPDATE`**，追踪 `sheets_del_rev`）；完整保留既有 `sheet_hidden` 广播通道以继续覆盖 `gm_only` 角色卡隐藏事件。

#### 13. `src/features/access/data/supabaseCampaignAccess.ts` & `src/features/access/hooks/useAuthSession.ts` (Modify)

*   **Type / Scope**: Auth Lifecycle Cleanup
*   **Proposed Changes**:
    *   在 `signOut()` 以及 `onAuthStateChange` 监听到 `SIGNED_OUT` 或 `session.user.id` 发生变化时，调用 `clearUserPartition(previousUserId)` 立即清理上一用户的 `veilboard-media-cache-v1` 分区并释放关联 `ObjectURL`。

#### 14. `src/features/audio/roomMusic.ts` & `src/ui/MusicDialog.tsx` (Modify)

*   **Type / Scope**: Room Audio Sources & Outbound Traffic Reduction
*   **Proposed Changes**:
    *   保留既有 `campaign-audio` 私有上传功能与 `MAX_MUSIC_UPLOAD_BYTES`（20 MiB）上限；在 `CustomMusicTrack` 中扩展可选 `sourceKind: "uploaded" | "builtin" | "external_url"` 与 `externalUrl?: string`（向后兼容旧记录默认视为 `"uploaded"`）。
    *   新增若干低占用静态内置 CC0 氛围音轨清单及 `https://` 外链协议/格式校验函数。
    *   在 `MusicDialog.tsx` 中提供“内置音轨 / `https://` 外链 / 上传本地音频”三种入口，并在播放 `uploaded` 音轨时通过 `clientMediaCache` 复用本地缓冲，降低成员重复进房产生的 Supabase 出站流量。

#### 15. `src/scene/post.js` & `src/scene/CounterScene.js` (Modify)

*   **Type / Scope**: WebGPU Post-Processing & Scene Lifecycle
*   **Proposed Changes**:
    *   将 `src/scene/post.js:147` 构造默认值与 `src/scene/CounterScene.js:184` 初始化传参统一改为 `samples: 1`，删除 `src/scene/post.js:200` 的 `width * height > 6_000_000 ? 1 : this.samples` 分辨率倒挂分叉。
    *   支持通过 URL 查询参数 `?msaa=4` 临时切回 4× MSAA 用于视觉 A/B 对比与 GPU 驱动排查。
    *   在 `ScenePost` 中统计 `localHitCount`、`localFallbackCount` 与 `lastLocalFallbackReason`（`bloom` / `blur` / `mediaMask` / `damageOverflow` / `msaa`），并汇聚到 `CounterScene.js:1392` 诊断快照（同时上报 `activeNoteLoopCount`）。

#### 16. `src/scene/NoteCard.js` & `src/features/polaroids/noteTexture.js` (Modify)

*   **Type / Scope**: 3D Note Card Texture Lifecycle & Sleep Detach
*   **Proposed Changes**:
    *   改造 `NoteCard` 与 `noteTexture.js` 的纹理刷新路径：首次创建并持久化单个 backing canvas 与 `CanvasTexture` 实例，后续文本/图片/状态更新在原位重绘同一 canvas 并置 `texture.needsUpdate = true`（直接命中 `src/engine/renderer.js:648` 同尺寸原位上传，消除重载新建纹理产生的 `~205 MiB` 峰值尖峰）。
    *   为便签主纹理统一设置 `texture.maxMipLevels = 4`。
    *   重构第 79 行永久 `this.off = ctx.app.onFrame(...)`：当 `simulation.sleeping` 为真且无脉冲动画时立即调用 `this.off()` 注销回调并置 `this.off = null`；在拖拽、风力、冲击、脉冲或外部状态变更将 `simulation.sleeping` 置 `false` 时惰性重新挂载 `onFrame`。
    *   将第 92 行 `createPolaroidRig` 细分参数由 `10×12` 下调至 `4×5`。

#### 17. `src/features/polaroids/polaroidRig.js` (Modify)

*   **Type / Scope**: Polaroid Mesh Rig Calibration
*   **Proposed Changes**:
    *   校验并调整 `4×5` 网格在弯曲、悬垂与边缘高光下的顶点权重插值参数，确保降细分后卡片四角与悬垂弧度无视觉折角或法线跳变。

#### 18. `src/engine/renderer.js` (Modify)

*   **Type / Scope**: WebGPU Renderer Hot Path & Memory Telemetry
*   **Proposed Changes**:
    *   替换第 1530 行热点 `JSON.stringify(blend ?? null)` 为紧凑的确定性混合模式键（固定枚举或拼接短码），消除高频管线查找的临时对象与字符串分配。
    *   在 `renderer.info` 中新增 `activeTextureBytes`、`peakTextureBytes`、`bufferCount`、`bindGroupCount` 与 `lastSubmitPasses`，在纹理创建与销毁路径实时维护字节账本。

#### 19. `src/features/map/MapCanvasEngine.ts` (Modify)

*   **Type / Scope**: 2D Tactical Map Canvas Engine
*   **Proposed Changes**:
    *   将第 1048 行永久 `requestAnimationFrame` 主循环重构为事件驱动 `requestRender()`（对齐 `src/features/map/DioramaCanvasEngine.ts:348`）：仅当存在相机惯性、棋子补间、活跃 Ping 动画或用户输入脏标记时预约下一帧，静止后 rAF 回调频率立即归零。
    *   移除棋子绘制热路径中的每帧 `ctx.shadowBlur`，改为按棋子半径档位缓存的离屏阴影精灵贴图（`drawImage` 复用）。

#### 20. `src/data/localBlobStore.ts` (Modify)

*   **Type / Scope**: Shared IndexedDB Blob Storage Connection Pool
*   **Proposed Changes**:
    *   将第 57 行每次读写重新调用 `indexedDB.open()` 改为单例 `Promise<IDBDatabase>` 复用。
    *   为打开后的 `IDBDatabase` 实例注册 `onversionchange`（关闭连接并清空缓存 Promise）与 `onclose`（清空缓存 Promise），保证跨标签页升级或浏览器回收连接后下一次调用可自动重建。

#### 21. `src/features/map/mapStore.ts` & `src/ui/TacticalMapView.tsx` (Modify)

*   **Type / Scope**: Local Tactical Map Persistence & History Store
*   **Proposed Changes**:
    *   引入 `idb-blob:<key>` 逻辑引用协议（显式避开 `mapStore.ts:38` 对临时 `blob:` URL 的过滤）：导入底图二进制写入 `localBlobStore`，`localStorage` 仅存轻量 JSON 元数据；提供首访自动迁移旧内联 DataURL 至 IDB 的平滑路径，并在迁移验证通过前保留旧键回滚缓冲。
    *   新增异步 `hydrating` 状态门控（水合期间阻止防抖保存覆盖未加载数据）、`pagehide`/`visibilitychange` 立刻 flush、同房间 `BroadcastChannel` 跨页签状态同步。
    *   将 `pushHistory()` 改为结构共享单场景快照（仅克隆当前变更的 `activeScene`），降低内存拷贝与 GC 压力。
    *   移除 `mapStore.ts:211` 静默 `catch {}`，捕获 `LocalBlobStoreError`（`storage_quota_exceeded` / `idb_unavailable`）并透传给 `TacticalMapView.tsx` 呈现明确的用户警告与手动导出/清理动作；向 `diagnosticsRegistry` 注册 `localStorageHealth` 切片。
    *   将第 250 行常驻 400 ms `pingTimer` 改为按需启停：添加 Ping 时启动，所有 Ping 过期后立即 `clearInterval`。

#### 22. `public/maps/` (Delete / Audit) & `scripts/build.mjs` (Modify)

*   **Type / Scope**: Static Assets & Build Size Gate
*   **Proposed Changes**:
    *   经 `rg` 确认 `public/maps/` 下 `32 MiB`（含 `12 MiB` `0_4.jpg`）当前无任何代码引用；在实施阶段二次核对产品是否需要保留离线演示底图，无引用则直接删除，如需保留则切分为每片 `<= 1.5 MiB` 的 WebP 瓦片。
    *   在 `scripts/build.mjs` 打包后加入静态图片资产体积门禁：扫描 `public/` 与构建产物中非白名单图片文件，单文件超过 `1.5 MiB` 时直接报错阻断发布。

#### 23. `src/lib/diagnosticsRegistry.ts` (Modify)

*   **Type / Scope**: Unified Runtime Diagnostics Registry
*   **Proposed Changes**:
    *   新增 `BoardSyncDiagnosticsSlice`（含 `rpcCounts`、`fullReloadCount`、`singleNoteUpsertCount`、`deleteSignalRev`、`fallbackToSaveNote`、`signedUrlCache`、`mediaCache`）与 `LocalStorageHealthDiagnosticsSlice`（含 `idbAvailable`、`quotaExceeded`、`hydrating`、`estimatedMapBytes`、`lastError`）。
    *   新增 `registerBoardSyncDiagnostics` 与 `registerLocalStorageHealthDiagnostics`，统一汇总至 `readRegisteredDiagnostics()` 与 `window.__veilboardDiagnostics`。

#### 24. `scripts/supabase-storage-audit.mjs` (Create) & `package.json` (Modify)

*   **Type / Scope**: Read-Only Production Capacity & Watermark Audit Script
*   **Proposed Changes**:
    *   新建只读巡检脚本 `scripts/supabase-storage-audit.mjs`（支持通过既有 Management API / 只读凭据读取）：输出 DB 总体积、`event_log` / `dice_rolls` / `dice_roll_archives` 表体积、4 桶对象数与总字节、现网孤立文件计数与体积、`pg_stat_statements` Top 慢查询，以及相对免费档 `500 MB DB / 1 GB Storage / 5 GB Egress` 的水位百分比；任一指标 `>= 75%` 时打印升级预警并以非零退出码结束。
    *   在 `package.json` 的 `scripts` 中添加 `"supabase:audit": "node scripts/supabase-storage-audit.mjs"`。

#### 25. `scripts/profile-renderer.mjs` (Modify)

*   **Type / Scope**: Automated WebGPU Profiling Harness
*   **Proposed Changes**:
    *   扩展采样输出字段：捕获 `samples`、`activeTextureBytes`、`peakTextureBytes`、触发 30 便签全量重载前后的显存增量、`tryLocal` 命中率与 `lastLocalFallbackReason`、`activeNoteLoopCount`，支持输出可比对的 JSON 性能快照。

#### 26. `tests/database.test.mjs` (Modify)

*   **Type / Scope**: PGlite Database Integration Tests
*   **Proposed Changes**:
    *   验证 `private.veilboard_image_allowed` 走索引路径，并覆盖 `anon` 公开房只读、普通成员、`secret` 便签隔离、非成员拒绝四类用例；
    *   验证集合 JOIN 版 `get_veilboard` 与单行 `get_veilboard_note` 的返回契约与 GM 机密裁剪，并压测 1,000 便签单次查询耗时 `<= 55 ms`；
    *   验证 `save_veilboard_note` 新建保持 `surface_version = 1` 且 `veilboard_secrets` 外键顺序正确；
    *   验证 `move_veilboard_note` 并发写锁顺序、`1e-9` 浮点容差与版本冲突检测；
    *   验证高频写入不再新增 `event_log`，而 `create_campaign` 等低频审计仍写入 `event_log`；
    *   验证 `dice_roll_archives` 折叠零丢行、`parent_id` `ON DELETE SET NULL` 生效，以及 `get_dice_state` 展开冷月包时强制执行 `private.dice_visible` 权限；
    *   验证 `private.storage_gc_queue` 在换图/删卡/改音乐/`campaigns BEFORE DELETE` 场景完整记录 4 桶路径，以及 `private.is_storage_object_referenced`（含 `archiveEntries`）准确拦截存活引用。

#### 27. `tests/storageAndSync.test.mjs` (Create)

*   **Type / Scope**: Unit & Contract Tests（Media Compression, Cache Isolation, Realtime Signals）
*   **Proposed Changes**:
    *   测试 `imageCompress.ts` 尺寸上限、目标体积收敛、透明通道保留与 WebP 不可用降级；
    *   测试 `clientMediaCache.ts` 按 `userId` 隔离、`isSecret: true` 严禁落盘、白名单驱逐、容量 LRU 淘汰与登出清理；
    *   测试 `supabaseRepository` 对 `room_delete_signals` 首次 `INSERT` 和后续 `UPDATE` 的响应、单行 `get_veilboard_note` upsert，以及 `move_veilboard_note` 遇到 `PGRST202` 自动回退 `save_veilboard_note`。

#### 28. `tests/roomMusic.test.mjs` (Modify)

*   **Type / Scope**: Unit Tests（Audio Source Kinds）
*   **Proposed Changes**:
    *   补充 `uploaded` / `builtin` / `external_url` 三类音轨序列化与反序列化测试、旧版无 `sourceKind` 数据向后兼容测试，以及非法协议外链（如 `javascript:` / `http:`）拒绝测试。

#### 29. `tests/render-performance.test.mjs` (Modify)

*   **Type / Scope**: Rendering & Local Map Storage Regression Tests
*   **Proposed Changes**:
    *   校验 `ScenePost` 默认 `samples = 1` 且 `?msaa=4` 覆盖生效；
    *   校验 `NoteCard` 更新内容复用原 `CanvasTexture` 实例（不触发重新分配）且 `maxMipLevels = 4`、`simulation.sleeping` 后注销 `onFrame`；
    *   校验 `MapCanvasEngine` 静止 5 秒 rAF 回调 `== 0`、无活跃 Ping 时不挂定时器；
    *   校验 `localBlobStore` 复用单例 `IDBDatabase` 且 `onversionchange` 后自动重连、`mapStore` 使用 `idb-blob:` 持久化且 `hydrating` 门控防覆盖、`QuotaExceededError` 显式上报不静默吞错。

### Verification Plan

*   **Compilation / Type Check & Build**:
    *   `npm run check`（`tsc --noEmit` 零报错）；
    *   `npm run build`（验证 Vite 构建成功且 `scripts/build.mjs` 单图 `<= 1.5 MiB` 门禁通过）。
*   **Unit & PGlite Database Integration Tests**:
    *   `npm test`（全量 `tests/*.test.mjs` 通过，重点含 `tests/database.test.mjs`、`tests/storageAndSync.test.mjs`、`tests/roomMusic.test.mjs`、`tests/render-performance.test.mjs`）；
    *   在 PGlite 中对 `veilboard_image_allowed` 与 `get_veilboard` 执行 `EXPLAIN (ANALYZE, BUFFERS)`，验证无全表顺序扫描且 1,000 签 `get_veilboard <= 55 ms`。
*   **Database Migration & Staging Dry-Run**:
    *   `npm run supabase:push:staging:dry` 与 `npm run supabase:push:staging` 推送至 staging 后执行 `npm run supabase:audit`；
    *   对 `storage-gc` 执行 `dryRun=true` 验证现网 29 个历史孤立文件清点结果与 `is_storage_object_referenced` 二次复核零误报，再在维护窗口执行正式回收；
    *   在真实 Supabase 实例复测 `storage.objects` `SELECT` 均值 `< 2 ms`（基线 `108.32 ms`）、单卡拖拽不触发高频 `event_log` 写入、`dice_roll_archives` 压缩比 `8×–15×`。
*   **Browser, WebGPU & Visual Parity Verification**:
    *   `npm run check:browser` 与 `node scripts/profile-renderer.mjs`（Linux 无头使用 SwiftShader/Vulkan 按需停帧验收，并在桌面 GPU 实机做 1 轮画质对比）：
        *   `2880×1800` 30 便签峰值纹理显存 `<= 230 MiB`（较 `343.72 MiB` 下降 `>= 90 MiB`），重载尖峰增量 `<= 10 MiB`；
        *   拖拽期 `tryLocal` 命中率 `> 90%`，静止后 `activeNoteLoopCount == 0`；
        *   与 `?msaa=4` 基线做像素对比，桌面实机 `SSIM >= 0.985` 且斜置中文小字与 CAIN 黑卡 SVG 字框按 `getBBox` 验收无裁切与发糊；
        *   `MapCanvasEngine` 静止 5 秒 rAF `== 0`，`mapStore` 导入 `>= 250 MiB` 多图后刷新页面 100% 恢复且保存主线程耗时 `< 2 ms`。
*   **Security & Multi-User E2E Verification**:
    *   双账号同浏览器实测：GM 上传机密便签图后校验 `veilboard-media-cache-v1` 中无该键；玩家视角加载普通图片命中缓存后由 GM 将卡片改为机密并同步，校验客户端立即驱逐该缓存键；登出切号后校验上一用户分区清零；
    *   双房间隔离实测：房间 A 删除便签/角色卡，房间 B 的 `boardSync` 诊断 `fullReloadCount` 增量为 `0`。

--------------------------------------------------------------------------------

*Drafted with EGM*
