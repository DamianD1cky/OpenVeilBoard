# Map-Clue Integrated Workbench (OpenVeilBoard)

* **Author:** DamianD1cky
* **Date:** 2026-12-07

## Overview

This concept addresses session-time context loss when tabletop RPG GMs and players use OpenVeilBoard's tactical map (`/map`) and 3D physical clue board (`/`). Today, viewing a linked clue from a map pin navigates away to `/note/:id`, unmounting `TacticalMapView` and dropping the user's map zoom, camera position, undo history, and locally uploaded maps. Meanwhile, `/map` displays no overview of active clues from the clue board, so players forget uncovered leads and GMs overlook planted foreshadowing.

The proposed direction preserves the 3D physical clue board (`CounterScene`, wooden table surface, lighting, 3D dice, and red-string links) as a core product asset rather than replacing both surfaces with a single infinite canvas. Instead, `/map` acts as a full-viewport workbench equipped with a collapsible **Active Clue Rail**, in-place clue preview and note creation (without unmounting the map), direct clue-to-map pinning, and role-enforced visibility between GMs and players.

## Analysis

All 7 independent Goldfish lenses completed review (`egm-design`, `egm-codebase-details`, `egm-zoom-out`, `egm-comprehension`, `egm-implementation-readiness`, `egm-structural`, `egm-inventive-catalyst`). Deduplicated findings surface four core contradictions, existing security defects, and clear architectural trade-offs.

### 1. Core Contradictions & Inventive Resolutions

* **Contradiction A — Multiplayer Co-Creative Clue Pinning vs. `save_veilboard_note` Author-Only Check & Local-Only Map Storage (`Blocker`)**
  * *The conflict:* Clue notes sync across the campaign via `createBoardStore` and Supabase (`src/data/supabaseRepository.ts`), whereas `createTacticalMapStore` (`src/features/map/mapStore.ts`) stores scenes and `PinItem` entries solely in browser `localStorage` (silently dropping `blob:` uploaded maps and swallowing `QuotaExceededError`). **Crucial follow-up audit finding:** storing `map_anchor` inside `Note.capabilities` fails under Option A1 (players pinning any public/readable note onto `/map`), because `public.save_veilboard_note` (`supabase/migrations/20261123000000_veilboard_surface.sql:128–129` and `20261124000000_veilboard_upgrades.sql:55`) enforces `old.author_id = actor OR has_role('gm')` and `private.veilboard_valid_capability` strictly whitelists 7 capability types (rejecting `map_anchor`). Players would be blocked from pinning GM or teammate notes and risk `NOTE_CONFLICT`.
  * *Inventive Pattern (`Extraction` + `Intermediary`):* Decouple map pin ownership from note authorship. Store map scenes and pins/items in a dedicated `map_scenes` / `map_items` model (`id, scene_id, note_id, x, y, created_by, locked, hidden`), where **pin read visibility & display title** dynamically inherit from `veilboard_can_read(note)` (server-side join / client projection), while **pin write/move/delete** checks `is_gm OR (created_by = actor AND NOT locked)`. For Phase 1 before cloud map tables exist, keep this exact schema shape in `mapStore` (and explicitly mark local-only map items) so cloud migration is a drop-in swap with zero rewrite.
  * *Secondary Trade-offs:* Requires a lightweight Supabase migration for `map_scenes` / `map_items` (and Realtime channel) when graduating to full multiplayer map sync, rather than piggybacking on `notes.capabilities`.
  * *Ideal Final Result:* Any player can pin any readable public clue onto `/map` without editing the host note; sealing or deleting a note immediately hides/removes its map pin across all clients with zero orphan `noteId` references.

* **Contradiction B — Glanceable Clue Discovery vs. Strict Role Visibility Isolation (`Blocker`)**
  * *The conflict:* Surfacing all active clues, unpinned counts, and map pins increases recall, but currently exposes secret GM notes. Code audit found live leaks in the current codebase:
    1. `src/ui/Board.tsx` passes unfiltered `state.notes` (and no `userId`) to `TacticalMapView`; `TacticalMapView.tsx` filters only `!n.archivedAt` and never calls `canReadNote`, exposing `secret` note titles in Pin/Token dropdowns.
    2. `src/features/map/MapCanvasEngine.ts` marquee box-selection (`Shift+drag`) skips hidden tokens (`it.kind === "token" && it.hidden && !gmView`) but omits `it.kind === "pin"`, letting players select GM hidden pins and read or delete them in the Inspector.
    3. `PinItem.hidden` has no toggle in Pin Inspector and no translucent/badge visual distinction for GMs in either `MapCanvasEngine` or `DioramaCanvasEngine`.
    4. If a pin caches `note.title` in `pin.label`, tightening a note's `secret` seal later still leaks the secret title on the map.
    5. `Board.tsx` hides the map button for `observer`, yet direct `/map` access works and Inspector edits / `Cmd+Z` are not gated by `canInteract`.
  * *Inventive Pattern (`Extraction` + `Inversion`):* Extract visibility filtering into one pure projection function `projectVisibleClues(notes, edges, { userId, role, playerPreview })` used by the Clue Rail, counters, selectors, and pin renderer. When `playerPreview` is toggled on by the GM, recompute the entire projection under an unprivileged `"player"` context. Derive linked pin visibility and display titles dynamically from the readable host `Note` instead of trusting a copied `pin.label`.
  * *Secondary Trade-offs:* Client-side filtering prevents UI spoilers and screen-share leaks, while true adversarial protection requires verifying that Supabase RPCs (`get_veilboard` and any future map RPC) strip unauthorized `secret` notes and hidden pins server-side.
  * *Ideal Final Result:* Changing a note's `secret` seal atomically updates its visibility across the 3D board, Clue Rail, unpinned counters, and map pins with zero leaked labels.

* **Contradiction C — Zero-Switch Continuity vs. Exclusive Routing, GPU Budget, and Split-Screen Complexity (`Blocker`)**
  * *The conflict:* All reviewers flagged "optional 3D + 2D split-screen" as the highest-risk scope creep. Today, `src/shared/navigation.ts` uses an exclusive route union (`home | archive | map | new | note`), `Board.tsx` triggers `scene.setRouteView(true)` (sweeping 3D cards away) and `scene.setUI(true, true, false)` (disabling 3D input), yet **never stops the WebGPU/WebGL render loop** (`CounterScene` continues running GTAO + Bloom behind the opaque full-screen map). Running live 3D post-processing alongside 60fps 2D Living Maps or `DioramaCanvasEngine` in a split viewport risks GPU exhaustion, `device.lost` fallback to `FallbackBoard2D`, cramped canvases on 13–14 inch screens, and duplicated viewport/resize engineering.
  * *Inventive Pattern (`Extraction` + `Dynamics`):* Decouple note preview/creation from the top-level exclusive route so opening or creating a note from `/map` mounts as a non-unmounting overlay/drawer over `/map` (matching the existing `dice` overlay pattern and keeping map camera, undo stack, and `blob:` maps intact). Pause `CounterScene` rendering (`setFrameloop("never")`) while full-screen `/map` covers it, freeing GPU budget with zero teardown cost.
  * *Secondary Trade-offs:* Resuming `CounterScene` requires clamping frame `dt` so physics/shadows do not jump; in-place note editing with TipTap (`NotionNoteEditor.tsx`) uses `<div contenteditable="true">`, so `TacticalMapView` and `MapCanvasEngine` keyboard guards (currently checking only `INPUT|TEXTAREA|SELECT`) must also check `isContentEditable` and manage a deterministic `Escape` stack so typing `Backspace`, `Cmd+Z`, `Space`, or `Esc` never mutates or closes the map.
  * *Ideal Final Result:* Full-screen `/map` runs with zero background 3D GPU waste; checking or writing a clue never unmounts `/map`; returning to the 3D clue board is instant.

* **Contradiction D — Spatial Clue Relationships & Panel Density vs. Map Viewport Ergonomics (`Major`)**
  * *The conflict:* `TacticalMapView.tsx` is already 1,979 lines with three left-side panels (`tmap-library`, `tmap-diorama-rail`, `livingRailOpen`) plus right-side `tmap-inspector`. Adding a fourth independent rail and custom cross-DOM-to-Canvas drag-and-drop across two distinct engines (`MapCanvasEngine` 2D and `DioramaCanvasEngine` 2.5D isometric, both with private coordinate unprojection) risks UI overlap, brittle pointer conflicts, and high maintenance cost. Moreover, highlighting every note "not pinned to the current map" becomes noise in multi-map campaigns, and ignoring `state.edges` loses the red-string investigative context that makes OpenVeilBoard distinct.
  * *Inventive Pattern (`Segmentation` + `Intermediary`):*
    1. Replace independent left panel booleans with a single mutually exclusive **Panel Slot Reducer** (`library | clues | craft/diorama | null`) and a unified right slot (`inspector | clue-preview | null`) with one `Escape` priority stack.
    2. Pass `state.edges` into the Clue Rail and segment clues by context: **Pinned on current map** (click to pan/focus, showing 1-hop red-string neighbor alerts such as "2 linked clues unpinned"), **Pinned on other scenes** (with scene jump), and **Unpinned anywhere** (prioritizing `urgent` notes, active `event_clock` notes, and 1-hop neighbors of current-map pins).
    3. Support **Click-to-Pin** first (click "Pin to map" on a clue -> enters armed `pin` placement mode -> click anywhere on 2D or Diorama canvas to drop), which reuses `onAddPin` across both engines; layer pointer-based drag-and-drop on top only after both engines expose a shared `clientToItemCoords(clientX, clientY)` adapter.
  * *Secondary Trade-offs:* Reordering clues by scene relevance may shift list positions across scenes; provide a stable sort toggle (`Relevant first` vs. `Recently updated`).
  * *Ideal Final Result:* Collapsed Clue Rail takes minimal edge space (showing an unpinned/linked-lead badge), expands cleanly without colliding with other panels, and surfaces overlooked red-string connections directly inside map exploration.

### 2. Additional Codebase & Operational Hazards Found

* **Cross-View Note Placement Bug:** Creating a note from `/map` via `boardPlacement` reads `scene.field.freePosition` while 3D cards are swept aside (`setRouteView(true)`). Placement must compute non-overlapping normalized coordinates from persisted `state.notes` data instead of swept 3D visual transforms.
* **Observability & Silent Storage Failures:** `mapStore.ts` swallows JSON parse failures and `localStorage` `QuotaExceededError` in empty `catch` blocks. Persistence errors must surface visibly in the UI and log structured diagnostics (`campaignId`, `sceneId`, `payloadBytes`, `storageMode`).
* **Testing Blind Spot:** Demo mode (`src/data/localRepository.ts`) hardcodes role `"gm"`, so browser checks alone miss player/observer leaks. Verification must include unit tests for visibility projection and multi-role PGlite/Supabase tests if map anchors sync to the database.
* **Component Modularity:** New clue rail, preview drawer, and link selectors must be extracted into dedicated modules (`MapClueRail`, `MapCluePreview`, `clueMapProjection`) rather than appended to the 1,979-line `TacticalMapView.tsx`.

### 3. Role Operations Deep-Dive (GM / Player / Observer — All Option A)

A second 6-lens EGM review (`egm-design`, `egm-codebase-details`, `egm-zoom-out`, `egm-inventive-catalyst`, `egm-implementation-readiness`, `egm-comprehension`) evaluated the author's **all Option A** choices: co-creative player clue pinning & in-place note creation, GM private prep + active scene push + player-unlocked revisit maps, and read-only `observer` `/map` access.

#### Additional Contradictions & Codebase Defects Uncovered

* **Contradiction E — GM Private Prep, Dual Maps & Unlocked Review vs. Zero-Spoiler Isolation (`Blocker`)**
  * *Codebase defects:* `MapCanvasEngine.ts:246` unconditionally calls `ensureImage(scene.gmSrc)` for all roles (leaking GM numbered maps in browser Network tab); `presets.ts` exposes static `/maps/wildemount/*-gm.jpg` URLs; Supabase Storage `veilboard_image_allowed` permits non-`note-` paths without checking `gm/` role restriction; `onActivatePin` jumps to `pin.targetMapId` without checking unlock state.
  * *Resolution (`Extraction` + `Director's Monitor` UX):* Split authoritative room state (`publishedSceneId`, per-scene `visibility: "gm_only" | "unlocked"`) from local `viewingSceneId`. Never preload or serve `gmSrc` unless `effectiveRole === "gm"` (and guard uploaded GM maps under a `gm/` Storage prefix checked by `is_gm`). In the UI, show a persistent director banner so GMs never confuse prep with live play (`🔴 直播主战场` vs `🔒 私密备团 [推为主战场]`), and show `🗺 个人回看旧图 [回主战场]` when a player visits an unlocked map.
* **Contradiction F — Co-Creative Player Agency vs. Anti-Griefing, Canvas Clutter & YAGNI (`Major`)**
  * *Codebase defects:* `TokenItem`/`DrawingItem`/`PinItem` lack `createdBy`; `DioramaCanvasEngine.ts:3555–3586` ignores `hit.locked` on drag and skips `drawing` rendering (L3018); `mapStore.ts` whole-scene Undo snapshots allow a player's `Cmd+Z` to roll back GM fog or another user's edits; `onGridCalibrate` mutates store on every pointermove frame.
  * *Resolution (`YAGNI Minimalism` + `Segmentation`):* Avoid a heavy per-token ACL assignment UI in Phase 1. Use two minimal fields—`createdBy` + existing `locked`—with clear default rules: GM enemies, landmarks, and portal pins default to `locked: true`; player-created pins/drawings/AoEs and `faction: "player"` tokens default to `locked: false` and editable by `is_gm || (!locked && (createdBy === userId || faction === "player"))`. Make `playerPreview` compute `effectiveRole = "player"` as a strictly read-only amber-banner preview (`👁 玩家预览（只读）[退出]`). Keep linked clue pin visibility bound strictly to the host `Note` (`权限随线索`, no duplicate hidden switch). Scope Undo to per-user object-level inverse patches and commit drags/calibration on `pointerup`. Hovering a locked item displays the reason (`🔒 GM 锁定`).
* **Contradiction G — GM "Summon Viewport" vs. Player Autonomy & Dual-Engine Camera Parity (`Major`)**
  * *Codebase defects:* `MapCanvasEngine.ts` lacks an external camera setter; `DioramaCanvasEngine.ts` only exposes camera presets.
  * *Resolution (`Beforehand Cushioning` + `Deferral`):* Defer Broadcast "Summon Viewport" until multiplayer map Realtime lands (rely on `Ping` in local/Phase 1). When implemented, send ephemeral Broadcast `map:summon` (never persisted): cache the user's previous viewport, smoothly pan only if idle (with a `[回原处]` undo toast), and degrade to a non-blocking `[📍 召回视野 · 点击跟随]` toast if the user is editing a note or browsing an unlocked map.
* **Observer Strict Read-Only Enforcement (`Blocker`)**
  * *Codebase defects:* `Board.tsx:845,869–879` hides the Map entry from `observer`, yet direct `/map` access leaves `Cmd+Z` (L379), Living Map Workshop (L850–1035), Reset Map (L1132), Inspector edits/deletes (L1291–1556), Dice roll, and `Shift+RightClick` Ping unblocked.
  * *Resolution:* Expose the `/map` entry to `observer`, hide all mutating bars/buttons entirely (no confusing disabled gray tools), display a clean `👀 旁观模式（只读）` badge, allow local `pan / orbit / ruler` only, and guard every store/RPC mutation and broadcast at the boundary.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * Keep the 3D physical clue board intact as the dedicated investigative/deduction tabletop surface.
  * Eliminate context-breaking switches when checking, linking, or creating clues during `/map` sessions by keeping `/map` mounted and opening clue preview/creation in-place.
  * Fix existing role-visibility gaps (`canReadNote` filtering, marquee box-select leak on hidden pins, Pin Inspector `hidden` toggle, GM visual distinction for hidden pins, and `observer` read-only enforcement).
  * Embed a collapsible, single-slot Active Clue Rail inside `/map` that distinguishes current-map pins, other-map pins, and unpinned clues, with 1-hop red-string (`state.edges`) lead indicators.
  * Support low-friction clue-to-map pinning across both 2D and Diorama engines (Click-to-Pin baseline, optional drag-and-drop via unified `clientToItemCoords` adapter) and direct note creation back to `BoardStore` with safe data-driven board coordinates.
  * Pause background `CounterScene` WebGPU/WebGL rendering while full-screen `/map` is active.
* **Out-of-Scope Non-Goals:**
  * Replacing the 3D clue board and 2D tactical map with a single infinite canvas.
  * Live 3D + 2D split-screen mode in the first iteration (rejected for GPU, viewport, and routing complexity; revisit only if the Active Clue Rail proves insufficient).
  * Building a second standalone rich-text note editor duplicating `Inspector.tsx` and `NotionNoteEditor.tsx`.
  * Full cloud synchronization of custom uploaded raster maps, tile pyramids, or fog-of-war shapes in this iteration (only clue-to-map anchor sync is in scope for decision).

## Alternatives Weighed

* **Option 1 — Single Infinite Canvas Combining Clues and Tactical Maps**
  * *Rejected by author and Goldfish lenses:* Breaks the 3D physical tabletop aesthetic (`CounterScene`, 3D dice, lighting, red-string physics) and hardcoded `[-0.5, 0.5]` note coordinate model (`src/domain/geometry.js`). Moreover, zooming into a tactical battlemap pushes surrounding clues off-screen, failing the core goal of glancing at overlooked clues during map navigation.
* **Option 2 — Live 3D Clue Board + 2D Map Split-Screen Workbench**
  * *Rejected by Goldfish lenses (pending author confirmation):* Running WebGPU 3D post-processing (GTAO + Bloom) concurrently with 60fps 2D Living Map / Diorama rendering risks GPU exhaustion and `device.lost` fallback on laptops, cramps both spatial canvases on 13–14 inch screens, conflicts with the exclusive `BoardRoute` + `setRouteView` lifecycle, and overlaps functionally with the embedded Active Clue Rail.
* **Option 3 — Separate Browser Tab / Standalone Map App**
  * *Rejected by author:* Forces two-window management on single-screen setups and fractures campaign context between clue investigation and map exploration.
* **Option 4 — Full Custom Note Preview/Editor Re-implemented Inside `TacticalMapView`**
  * *Rejected by Goldfish lenses:* Duplicates `Inspector.tsx` (1,224 lines), `NotionNoteEditor.tsx`, media attachments, and capability plugins (`event_clock`, `dice_action`, `secret`). Reusing `Inspector` as a non-unmounting overlay (or a thin read-only preview card with one-click full `Inspector` overlay) avoids code drift.
* **Option 5 — Keeping Clue Pins Strictly Inside `localStorage` `PinItem` While Promising Multiplayer GM/Player Collaboration**
  * *Rejected by Goldfish lenses:* Creates split-brain behavior where newly created notes sync via Supabase while their map pins stay trapped on one browser. Either invert clue anchors onto `Note.capabilities` (`map_anchor`) for real multiplayer sync, or explicitly label map pins as local-only until map persistence moves to Supabase.

## Key Decisions & Staging for Next Steps

Confirmed direction (author chose **Option A** across all role boundaries, refined by 6-lens EGM):

1. **Layout:** Full-screen `/map` + collapsible Active Clue Rail (no 3D+2D split-screen; pause `CounterScene` while `/map` is active).
2. **Role & Ownership Model (Minimal Option A):** Three-tier gating (`gm` / `player` / `observer`) powered by `effectiveRole`, `createdBy`, and `locked` (no heavy per-token ACL matrix). Scene visibility uses `{ publishedSceneId, visibility: "gm_only" | "unlocked" }` + local `viewingSceneId` with "Director's Monitor" top-bar cues. `observer` gets a clean read-only `/map` entry (`pan / orbit / ruler` + public clue preview).
3. **Clue Pin Ownership & Sync:** Decouple clue pins from `Note.capabilities` (avoids `save_veilboard_note` author-only block) by using a dedicated `map_items` / `map_pins` model (`noteId + createdBy + locked`) whose read visibility & title dynamically project from `canReadNote` / `veilboard_can_read`.
4. **Pinning & In-Place Clue View:** Ship **Click-to-Pin** across both 2D and Diorama engines first (drag-and-drop in Phase 2 via `clientToItemCoords`), paired with a lightweight right-side read-only preview card + one-click non-unmounting `Inspector` overlay for full edit/create.

### Revised Incremental Staging

* **Phase 0 (Security, Role Gating & Lifecycle Hygiene):** Pass `userId` to `/map`; enforce `projectVisibleClues` (`canReadNote`); stop `MapCanvasEngine` preloading `gmSrc` for non-GMs; fix marquee box-select leak on `pin.hidden` and `DioramaCanvasEngine` ignoring `hit.locked`; open strictly read-only `/map` for `observer` (hide edit UI + block `Cmd+Z`/Workshop/Reset/Inspector/Ping writes); make `playerPreview` strictly read-only (`effectiveRole = "player"`); pause `CounterScene` during full-screen `/map`; fix `contentEditable` keyboard guards.
* **Phase 1 (Zero-Switch Clue Rail, Director's Monitor & Minimal Option A):** Refactor `/map` left/right panels to a single-slot reducer + `Escape` stack; ship modular `MapClueRail`, `MapCluePreview`, and non-unmounting `Inspector` overlay (with data-driven board placement); add `createdBy` + default `locked` + lock hover tooltips + Click-to-Pin + Director's Monitor (`🔴 直播主战场` / `🔒 私密备团` / `🗺 个人回看旧图`) + per-user object-level Undo + `pointerup` commit.
* **Phase 2 (Cloud Map Sync, Broadcast Summon & Drag-and-Drop):** Add Supabase `map_scenes` / `map_items` tables + RLS/RPC (joining `veilboard_can_read` for clue pins and `gm/` Storage prefix protection for GM dual maps), Realtime Broadcast for Ping & non-disruptive GM "Summon Viewport" (`[回原处]`), and unified `clientToItemCoords` drag-and-drop across 2D and Diorama engines.
