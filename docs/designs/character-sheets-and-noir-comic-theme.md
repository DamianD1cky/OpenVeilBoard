# All-Room Character Sheet System & City of Mist Noir-Comic Theme

*   **Author**: DamianD1cky
*   **Status**: Proposed
*   **Date**: 2026-12-14

--------------------------------------------------------------------------------

## Overview

This design adds two independently shippable and reversible tracks to OpenVeilBoard:

1.  **Track 1 — All-Room Persistent Right-Side Character Sheet Drawer (Phase 1 Generic Pilot -> Phase 2 City of Mist Plugin)**: A non-modal 3-detent slide-out drawer anchored to the right edge of every room, visual theme, and tactical map view. Phase 1 ships a rule-agnostic sheet (portrait, bio, attribute points, and one-click roll triggers) with role-scoped views (`gm`, `player`, `observer`), backed by `public.campaign_sheets`, `private.campaign_sheet_secrets`, a dedicated `campaign-portraits` Storage bucket, and IndexedDB Demo storage. Freezing the sheet envelope and plugin contract in Phase 1 lets Phase 2 add *City of Mist* without altering `campaign_sheets`: Mythos/Logos Theme Cards (supernatural vs. mundane identities), burnable Power/Weakness tags (roll modifiers that can be burned for a guaranteed result), 1–6 tier Spectrum Statuses (stacking condition tracks), Clues and Juice (investigative questions and narrative effect points), and Danger profiles with revealable Spectrums (GM adversary stat blocks).
2.  **Track 2 — City of Mist Noir-Comic Dedicated Theme (Stylized 3D `CounterScene`)**: A graphic-novel visual theme (ink borders, Ben-Day halftone shading, comic panel chrome, noir duotone card photos, and City of Mist accent colors) built on the existing 3D tabletop runtime (`CounterScene`) and tray/frame controller (`Counter`). It replaces binary terminal branching (`isTerminalMode`, `isTerminalTray`, `setTerminalOsMode`) with declarative descriptors in `src/scene/surfacePresets.js`, adds comic card textures in `src/features/polaroids/noteTexture.js`, runs one shared WGSL cel/halftone/depth-ink module through specialized passes in `src/scene/post.js` and `src/scene/ambientPresent.js`, reuses `"golden_hour"` venetian-blind (`"blinds"`) gobo lighting, and adds CSS halftone/ink styling in `src/ui/FallbackBoard2D.tsx`.

Visual Theme selection stays a **per-user local preference**, separate from the **campaign-level Rule System**, so switching skins never alters shared sheet data.

## The Problem

OpenVeilBoard combines an investigation clue board (`CounterScene` / `TerminalDesktop`) and a pull-down tactical map (`MapProjection3D` / `TacticalMapView`), but lacks a live-synced surface for player characters (PCs), party resources, and GM cast/threats:

*   **No persistent character sheet surface**: Users currently repurpose clue `Note` cards or external spreadsheets for stats and NPCs. Storing sheets in `public.notes` fails because `save_veilboard_note` caps bodies at 1,000 characters, takes campaign-wide locks (`private.lock_campaign`), triggers full `get_veilboard` Realtime reloads, and cannot isolate per-field GM secrets or merge concurrent edits on a shared Crew Card.
*   **Hardcoded binary theme architecture**: The surface system hardcodes a 2-way `"physical" | "terminal"` split (64 `isTerminalMode` references across 4 UI files plus `isTerminalTray`, `terminalMode`, `setTerminalOsMode`, and 90 CSS override blocks). Cloning `src/features/terminal-os/` (6,275 lines; `TerminalDesktop.tsx` is 1,907 lines) would add a third UI shell and drop 3D dice, tabletop burn FX (the dissolve animation used when deleting cards), and noir gobo shadows; adding only a dark PBR texture still looks photorealistic under ACES filmic tone mapping.
*   **Unsafe portrait storage & Demo quotas**: Existing `campaign-media` Storage policies reject non-GM uploads outside `%/note-%`, permit `observer` uploads, expose non-`note-` objects to campaign members and public `anon` visitors, lack per-campaign object caps, and restrict deletes to GMs. Demo mode serializes images as base64 in one `localStorage` JSON key (~5 MB cap), failing after 1–2 portraits.

This design resolves these gaps with (1) a dedicated `public.campaign_sheets` + `private.campaign_sheet_secrets` schema and `campaign-portraits` bucket behind a 3-detent right-side drawer with a `SheetRulePlugin` contract, and (2) declarative `shellKind` / `renderStyle` descriptors in `src/scene/surfacePresets.js` driving a Noir-Comic pass on `CounterScene`.

## Goals

*   **All-Room Persistent Sheet Drawer**: Ship a non-modal 3-detent right-side drawer (`parked`, `compact`, `full`) across Physical 3D, Terminal, Noir-Comic, `FallbackBoard2D`, and `TacticalMapView` with right-edge layout arbitration and one centralized `Escape` Dismiss Stack.
*   **Role & Secret Isolation**: Enforce server-side RLS and Storage policies for `gm`, `player`, `observer`, and `anon` (isolating `private.campaign_sheet_secrets` and `gm_only` portraits from non-GM roles, and removing `observer` uploads from `campaign-media`).
*   **Item-Scoped Concurrency**: Isolate sheet sync from `get_veilboard`, lock per sheet row, and support concurrent item-keyed Crew Card edits via per-item version `v` and commuting `delta_value` updates.
*   **Deployable Storage & Payload Quotas**: Normalize portraits to `<= 250 KB` WebP/JPEG (`<= 1024px`), enforce `<= 1.5 MB`/file and `<= 80` objects/campaign in `campaign-portraits` (nominal `<= 20 MB`), cap JSONB payloads at `<= 32 KB` and rooms at `<= 60` sheets, request immediate Storage deletion on replaced portraits under aligned RLS, and store Demo portraits in a dedicated `"veilboard-local-portraits"` IndexedDB database.
*   **No `campaign_sheets` Schema Changes in Phase 2**: Freeze `SheetEnvelope` and `SheetRulePlugin` in Phase 1 while preserving unknown `modules` keys across saves, staging Phase 2 *City of Mist* modules (plus `dice_rolls.metadata` and server-atomic `commit_sheet_roll`) without altering `campaign_sheets`.
*   **Noir-Comic 3D Theme & Surface Descriptors**: Replace binary terminal checks with declarative `worldId` / `shellKind` / `renderStyle` descriptors in `src/scene/surfacePresets.js`, shipping Noir-Comic card textures (with 2D-canvas noir duotone card photos), a shared WGSL cel/halftone/depth-ink module across specialized `compositeFragment` and `AmbientPresent` pipelines, `"golden_hour"` venetian-blind gobos, and `FallbackBoard2D` CSS halftone styling.
*   **Operational Diagnostics**: Log structured sheet RPC, Storage, Realtime lifecycle, and quota/coercion events through a backward-compatible top-level `window.__veilboardDiagnostics` aggregator (active in WebGPU and `FallbackBoard2D`) and visible drawer status banners.

## Non-Goals

*   Cloning `TerminalDesktop` or building a third standalone 2D board interaction shell for Noir-Comic.
*   Building a 3D cloth/mesh pull curtain (like `MapProjection3D`) for the text-heavy Character Sheet Drawer.
*   Storing Character Sheets inside `public.notes`, `campaign_settings`, or `localStorage`-only stores (like `src/features/map/mapStore.ts`).
*   Shipping City of Mist's automated character-creation questionnaire wizard, move-result rule adjudication engine, or a Case Iceberg (City of Mist's layered GM mystery outline) node-graph editor inside the right-side drawer.
*   Implementing bidirectional Markdown-to-JSON sync between tabletop `Note` cards and Character Sheets.
*   Implementing Call of Cthulhu (CoC), Dungeons & Dragons (D&D), or other third-party TTRPG rule plugins in Phase 1 (only `"generic"` ships in Phase 1; `"city_of_mist"` is staged for Phase 2).
*   Implementing Phase 2 `public.dice_rolls.metadata` breakdowns, server-atomic tag-burn transactions, or `set_field(path, value)` scalar module patching in Phase 1.
*   Coupling per-user Visual Theme switching to room-wide Rule System changes.

## Open Questions

None — all Feature-Spec questions are resolved (tabletop card photos use 2D-canvas noir duotone grading in `noteTexture.js` while fullscreen `NoteProjection` preserves full-color inspection; `public.dice_rolls.metadata` and server-atomic Phase 2 tag-burn commits are deferred to the Phase 2 migration).

## Critical User Journeys (CUJs)

### CUJ 1: Player Edits Own PC Sheet and Collaborates on the Shared Crew Card

*   **Given**: A logged-in `player` is in an active room (Physical 3D, Terminal, or Noir-Comic, with or without `TacticalMapView` open).
*   **When**: The player opens the right-side drawer, uploads a 3.5 MB PNG portrait, edits bio and attributes (e.g., `体魄 +2` ["Physique +2"]), rolls an attribute from the drawer, and edits one Crew Card attribute while a second player edits a different Crew Card attribute concurrently.
*   **Then**: The client normalizes the portrait to `<= 250 KB` WebP/JPEG (`<= 1024px`) and uploads to `campaign-portraits`. The PC name (1–40 chars) syncs with `campaign_members.character_name` without calling `get_veilboard`, and the roll runs through 3D dice (or Terminal ASCII dice) without closing the drawer. Disjoint Crew Card item edits merge without conflict via per-item version `v`, and overlapping tabletop cards part to the left.

### CUJ 2: GM Manages Hidden NPCs/Dangers and Toggles Visibility Mid-Session

*   **Given**: A `gm`, `player`, and `observer` are connected to the same room.
*   **When**: The GM inspects all PCs, creates two `gm_only` NPC/archive entries with portraits and private notes, reveals one (`gm_only -> revealed`), and later hides it again (`revealed -> gm_only`).
*   **Then**: While `gm_only`, `player`, `observer`, and `anon` receive zero rows, zero Realtime payloads, and HTTP 403 on portrait requests. On reveal, selected public fields promote atomically to `public.campaign_sheets` while private notes stay in `private.campaign_sheet_secrets`. On re-hide, public edits copy back to `private.campaign_sheet_secrets`, the public row redacts, and connected non-GM clients evict the cached sheet and portrait URL upon receiving the `sheet_hidden` broadcast.

### CUJ 3: User Switches to the City of Mist Noir-Comic Theme Without Losing 3D Features or Rule State

*   **Given**: A user is in a room with active clue notes, links, event clocks, and Character Sheets.
*   **When**: The user switches their local visual theme in `SurfaceThemeDrawer` to `迷雾黑漫` ("Noir-Comic"), drags a card, links two clues, rolls 3D dice, and opens the drawer (including on a non-WebGPU fallback browser).
*   **Then**: Room `rule_system` and sheet data stay unchanged. WebGPU renders inked/halftone cards with noir duotone card photos, matte surfaces, `"golden_hour"` venetian-blind gobos, and the shared WGSL present pass across idle, local-interaction, and composite frames while keeping 3D dice, burn FX, and `MapProjection3D`. `NoteCard` and `RopeLinkLayer` caches invalidate on switch, shared overlays and the drawer restyle via CSS tokens, and `FallbackBoard2D` applies matching CSS halftone/ink styles.

### CUJ 4: Offline Demo User Tests Sheets, Role Views, and Portraits Across Reloads

*   **Given**: A user opens Demo mode (`?demo=1`), including with a legacy `veilboard:demo:*` `localStorage` snapshot.
*   **When**: The user opens the drawer, switches the Demo role-preview toggle (`GM / 玩家 / 旁观者` ["GM / Player / Observer"]), uploads 10 high-resolution portraits (`> 15 MB` raw total), edits attributes, and reloads.
*   **Then**: Legacy snapshots lazily seed default Demo sheets without data loss, and normalized portraits persist in the `"veilboard-local-portraits"` IndexedDB store (never base64 in `localStorage`). If IndexedDB or `localStorage` fails, the drawer displays a persistence warning banner and logs structured diagnostics.

## Technical Plan (Architecture)

### 1. System Topology & Decoupled Domains

The architecture separates three domain boundaries—declarative surface descriptors in `src/scene/surfacePresets.js` (client-local theme), `SheetStore` (multiplayer/Demo sheet persistence), and `SheetRulePlugin` (campaign-level rule modules)—so Track 1 and Track 2 ship and roll back independently:

```text
+----------------------------------------------------------------------------+
|                             src/ui/Board.tsx                               |
| +----------------------+ +--------------------+ +------------------------+ |
| | surfacePresets.js &  | | Right-Edge Layout  | | BoardStore             | |
| | Ink Tokens (local)   | | & Dismiss Stack    | | notes/edges/dice;      | |
| | shell: counter3d |   | | --right-rail-inset | | incremental name patch;| |
| |   terminal2d         | | multi-zone avoid   | | rule_system live sync  | |
| | style: default |     | | centralized Escape | +-----------+------------+ |
| |   noir_comic         | +---------+----------+             ^              |
| +----------+-----------+           |                        |              |
|            v                       v                        | roll(...,    |
| +----------------------+ +--------------------+             |  {close:     |
| | Active Surface Shell | | SheetDrawerShell   |-------------+   false})    |
| | - CounterScene (3D)  | | (3-detent non-     |                            |
| | - FallbackBoard2D    | |  modal DOM rail)   |                            |
| | - TerminalDesktop    | |         |          |                            |
| | - TacticalMapView    | |  SheetRulePlugin   |                            |
| +----------------------+ |  - generic (P1)    |                            |
|                          |  - city_of_mist(P2)|                            |
|                          +---------+----------+                            |
+------------------------------------|---------------------------------------+
                                     | (isolated sync; never get_veilboard)
                                     v
+----------------------------------------------------------------------------+
|                        SheetStore + SheetRepository                        |
| +------------------------------------+ +---------------------------------+ |
| | SupabaseSheetRepository            | | LocalSheetRepository (Demo)     | |
| | - 9 SECURITY DEFINER RPCs          | | - localStorage sheet envelopes  | |
| | - Isolated Realtime + sheet_hidden | | - localBlobStore (IDB portraits)| |
| | - campaign-portraits bucket + RLS  | | - Demo role-preview filter      | |
| +------------------------------------+ +---------------------------------+ |
+----------------------------------------------------------------------------+
```

### 2. Data Model, Secret Isolation & Concurrency (Supabase + Demo)

#### 2.1 Dual-Layer Database Schema

Character sheets live in two dedicated tables, mirroring `public.notes` + `private.veilboard_secrets` so GM-only data is stored in a separate private table and excluded from public rows and Realtime WAL payloads:

```sql
-- Single authoritative campaign-level rule system (decoupled from per-user visual theme)
alter table public.campaign_settings
  add column if not exists rule_system text not null default 'generic'
    check (rule_system in ('generic', 'city_of_mist'));

-- Public sheet envelope (added to supabase_realtime with default REPLICA IDENTITY)
create table public.campaign_sheets (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind text not null check (kind in ('pc', 'crew', 'npc', 'danger')),
  owner_user_id uuid references public.profiles(id) on delete set null,
  visibility text not null check (visibility in ('gm_only', 'revealed')),
  schema_version int not null default 1,
  name text not null check (char_length(name) between 1 and 80),
  portrait_path text,
  core_data jsonb not null default '{}'::jsonb, -- { intro, subtitle?, threatTag? }
  modules jsonb not null default '{}'::jsonb,   -- { generic_attributes: { items: { [id]: {..., v} } }, com_themes?: {...} }
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind not in ('pc', 'crew') or visibility = 'revealed'),
  check (kind <> 'pc' or char_length(name) between 1 and 40),
  check (octet_length(core_data::text) + octet_length(modules::text) <= 32768)
);

-- Cardinality guards
create unique index campaign_sheets_one_crew_idx
  on public.campaign_sheets (campaign_id) where kind = 'crew';
create unique index campaign_sheets_one_pc_per_owner_idx
  on public.campaign_sheets (campaign_id, owner_user_id)
  where kind = 'pc' and owner_user_id is not null;

-- GM-only secret overlay (excluded from supabase_realtime publication)
create table private.campaign_sheet_secrets (
  sheet_id uuid primary key references public.campaign_sheets(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  secret_portrait_path text,
  secret_core jsonb not null default '{}'::jsonb,    -- private GM notes, unrevealed name/subtitle/threatTag
  secret_modules jsonb not null default '{}'::jsonb, -- Phase 2 hidden Danger spectrums & moves
  updated_at timestamptz not null default now(),
  check (octet_length(secret_core::text) + octet_length(secret_modules::text) <= 32768)
);
```

*   **Identity, Membership, Archived Rooms & Realtime Publication**: Read policies authenticate actors via `private.current_actor_id()` and `private.is_member(campaign_id)` (`supabase/migrations/20261028000000_iteration_p0_p2.sql:80`, which allows `(m.active or c.status = 'archived')` so former members retain read-only access to archived rooms). All write RPCs additionally enforce `private.require_actor()`, `private.require_writes()` (maintenance kill switch), `campaigns.status = 'active'`, and `private.has_role(campaign_id, ...)` (`m.active = true`). `public.campaign_sheets` joins `supabase_realtime` with default `REPLICA IDENTITY` (avoiding `REPLICA IDENTITY FULL` on 32 KB JSONB rows); the `ALTER PUBLICATION` statement is guarded by `EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')` so PGlite runs the migration without errors. `private.campaign_sheet_secrets` is never added to `supabase_realtime`.
*   **Authoritative `rule_system`**: `public.campaign_settings.rule_system` is the sole campaign-level rule system source of truth. `get_campaign_sheets(p_campaign_id)` returns `{ ruleSystem: "generic" | "city_of_mist", sheets: SheetEnvelopeRow[] }`, and `BoardStore`'s existing `campaign_settings` Realtime subscription propagates live `rule_system` changes to `SheetStore` when the GM calls `set_campaign_rule_system`.
*   **Visibility Semantics**: `pc` and `crew` sheets always have `visibility = 'revealed'` (teammate PCs are read-only for teammates and observers, with no private PC-only fields in Phase 1). Only `npc` and `danger` rows toggle between `'gm_only'` and `'revealed'`. In Phase 1 generic rooms, the GM UI renders one `NPC / 档案` ("NPCs & Dossiers") list with an optional `threatTag`, while SQL pre-allows `'danger'` for Phase 2 City of Mist.
*   **Hidden GM Entities & Reversible Reveal**: Creating a `gm_only` NPC/Danger writes a redacted placeholder to `public.campaign_sheets` (`visibility = 'gm_only'`, `name = '未公开档案'` ["Hidden Dossier"], `portrait_path = null`, empty `core_data`/`modules`) and stores real fields in `private.campaign_sheet_secrets`. RLS denies `SELECT` on `gm_only` rows to non-GM roles. On `gm_only -> revealed`, `reveal_campaign_sheet` promotes the requested fields from `private.campaign_sheet_secrets` to `public.campaign_sheets` while keeping private GM notes (and Phase 2 hidden Danger spectrums) in `private.campaign_sheet_secrets`. On `revealed -> gm_only`, `reveal_campaign_sheet` first copies current public fields (`name`, `portrait_path`, `core_data`, public `modules`) back into `private.campaign_sheet_secrets` so edits made while revealed are preserved, then restores the redacted placeholder on `public.campaign_sheets`.
*   **Room Quotas**: Server RPCs enforce max `60` sheets per campaign (`kind in ('pc','crew','npc','danger')`), max `24` items per attribute/tag collection, and the `<= 32 KB` JSONB row constraint.
*   **Migration Backfill, Trigger Seeding & Incremental Identity Sync**:
    *   `get_campaign_sheets(p_campaign_id)` is **read-only (`STABLE`)**.
    *   The migration executes a one-time idempotent backfill (`ON CONFLICT DO NOTHING`) creating missing `crew` rows for existing campaigns and missing `pc` rows for existing active `player` members (seeded from `campaign_members.character_name` / `profile_text`). Ongoing seeding runs via an `AFTER INSERT` trigger on `public.campaigns` (creating `crew`) and an `AFTER INSERT OR UPDATE OF role, active` trigger on `public.campaign_members` (creating a `pc` sheet when an active `player` has none).
    *   `upsert_campaign_sheet_core` enforces the 1–40 character PC name limit (matching `campaign_members.character_name`) and updates `campaign_members.character_name` when `kind = 'pc'` and `p_name IS DISTINCT FROM character_name`; `public.update_member_profile` mirrors `character_name` back to `campaign_sheets.name` when `IS DISTINCT FROM`. Because `campaign_members` uses default `REPLICA IDENTITY` (omitting `payload.old.active` and `payload.old.role`), `src/data/supabaseRepository.ts:451` forwards `payload.new` (`{ userId, name, role, active }`) to `BoardStore`, which compares against its in-memory `state.members` snapshot: when the member exists with `active === true` and matching `role`, `BoardStore` patches `member.name` in place; otherwise it triggers `refresh()` (`get_veilboard()`).

#### 2.2 Role × Entity Permission Matrix (Server-Enforced via `SECURITY DEFINER` RPCs + RLS)

| Role | Own PC (`kind='pc'`) | Teammate PC (`kind='pc'`) | Shared Crew (`kind='crew'`) | Revealed NPC/Danger | `gm_only` NPC/Danger |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`gm`** | Read / Write (+ reassign `owner_user_id`) | Read / Write (+ reassign `owner_user_id`) | Read / Write | Read / Write + Secrets | Read / Write + Secrets |
| **`player`** | Read / Write | Read-Only (public PC row) | Read / Write (item-scoped patch) | Read-Only (no GM secrets) | **Denied (0 rows, 403 media)** |
| **`observer`** | N/A | Read-Only (public PC row) | Read-Only | Read-Only (no GM secrets) | **Denied (0 rows, 403 media)** |
| **`anon`** | **Denied** | **Denied** | **Denied** | **Denied** | **Denied** |

#### 2.3 Item-Scoped Concurrency, Write RPCs & Isolated Realtime Sync

*   **Per-Sheet Row Locking & Write Safety Guards**: All 8 sheet write RPCs invoke `private.require_actor()`, `private.require_writes()` (maintenance kill switch), and a non-locking active-campaign check (`campaigns.status = 'active'`), never `private.lock_campaign`. The 6 existing-sheet mutation RPCs (`assign_campaign_sheet_owner`, `upsert_campaign_sheet_core`, `patch_campaign_sheet_module`, `upsert_campaign_sheet_secret`, `reveal_campaign_sheet`, `delete_campaign_sheet`) lock only the target sheet row (`SELECT ... FROM public.campaign_sheets WHERE id = p_sheet_id FOR UPDATE`); `create_campaign_sheet` inserts a new row and `set_campaign_rule_system` updates `public.campaign_settings`.
*   **Complete RPC Contract & Wire Format** (all `SECURITY DEFINER`, `set search_path = ''`, returning JSONB; because `src/lib/supabase/client.ts:21` `rpc<T>()` strips structured error details when throwing, optimistic conflicts return HTTP 200 JSON envelopes with `{ ok: false, status: 409, ... }` instead of raising Postgres exceptions):
    *   `get_campaign_sheets(p_campaign_id uuid) -> jsonb`: Read-only (`STABLE`), gated by `private.is_member(p_campaign_id)`. Returns `{ ruleSystem: "generic" | "city_of_mist", sheets: SheetEnvelopeRow[] }`, merging `private.campaign_sheet_secrets` only when `private.is_campaign_gm(p_campaign_id)` (preserving GM read access in archived rooms).
    *   `create_campaign_sheet(p_campaign_id uuid, p_kind text, p_visibility text, p_name text, p_core_data jsonb, p_modules jsonb, p_secret_core jsonb, p_secret_modules jsonb) -> jsonb`: GM-only for `npc`, `danger`, or unassigned `pc`. Enforces the `60`-sheet room quota, writes a redacted public row + secret overlay when `p_visibility = 'gm_only'`, and returns `{ ok: true, sheet }`.
    *   `assign_campaign_sheet_owner(p_sheet_id uuid, p_owner_user_id uuid) -> jsonb`: GM-only for `kind = 'pc'`. Accepts `null` (unassign) or an active `player` member in the same campaign; if that player already owns another PC sheet, atomically clears `owner_user_id` on the prior PC sheet in the same transaction to satisfy `campaign_sheets_one_pc_per_owner_idx`. Returns `{ ok: true, sheet, clearedSheetId }`.
    *   `upsert_campaign_sheet_core(p_sheet_id uuid, p_name text, p_portrait_path text, p_core_data jsonb, p_expected_version int) -> jsonb`: Updates public core fields on `visibility = 'revealed'` rows (`gm` on any sheet; `player` on own PC or `crew`) with optimistic `version` check; rejects `visibility = 'gm_only'` rows with exception `SHEET_IS_GM_ONLY` so unrevealed fields never enter `public.campaign_sheets` or Realtime WAL (GM edits on `gm_only` rows route exclusively to `upsert_campaign_sheet_secret`). Returns `{ ok: true, sheet, supersededPortraitPath }` or `{ ok: false, status: 409, latestSheet }`.
    *   `patch_campaign_sheet_module(p_sheet_id uuid, p_module_key text, p_ops jsonb) -> jsonb`: Applies item-scoped delta ops on `visibility = 'revealed'` rows inside `FOR UPDATE` with **no sheet-level `p_expected_version`** (rejecting `visibility = 'gm_only'` rows with `SHEET_IS_GM_ONLY`; GM edits on `gm_only` rows route to `upsert_campaign_sheet_secret`). Every entry inside collection modules (`modules.generic_attributes.items[itemId]`) carries a monotonic per-item version `v: int`:
        *   `upsert_item(itemId, fields, expectedItemVersion)`: Inserts when `expectedItemVersion` is `null` and `itemId` is absent, or updates and increments `v` when `item.v === expectedItemVersion`; mismatches return `{ ok: false, status: 409, conflictItemId, latestItem, latestSheet }`.
        *   `remove_item(itemId, expectedItemVersion)`: Deletes when `item.v === expectedItemVersion`; mismatches return `{ ok: false, status: 409, conflictItemId, latestItem, latestSheet }`.
        *   `delta_value(itemId, delta)`: Commutes numerically (`value = value + delta`, `v = v + 1`) inside the row lock without requiring an exact prior `v`, preserving every committed increment from simultaneous stepper clicks on the shared Crew Card without client-side lost updates. Success returns `{ ok: true, sheet }`.
        *   `set_field(path, value)` is deferred to Phase 2 (when non-collection scalar module fields exist). Unknown top-level `modules` keys preserve their JSON structure and values across every Phase 1 round-trip.
    *   `upsert_campaign_sheet_secret(p_sheet_id uuid, p_secret_portrait_path text, p_secret_core jsonb, p_secret_modules jsonb) -> jsonb`: GM-only write to `private.campaign_sheet_secrets`. Returns `{ ok: true, secretOverlay, supersededSecretPortraitPath }` and never bumps `public.campaign_sheets.updated_at` on `revealed` rows.
    *   `reveal_campaign_sheet(p_sheet_id uuid, p_visibility text, p_promote_fields text[]) -> jsonb`: GM-only for `npc`/`danger`. For `gm_only -> revealed`, promotes whitelisted keys from `p_promote_fields` (`'name'`, `'portrait'`, `'intro'`, `'subtitle'`, `'threatTag'`, `'modules'`) into `public.campaign_sheets`; for `revealed -> gm_only`, copies current public fields back into `private.campaign_sheet_secrets` before redacting `public.campaign_sheets`. Returns `{ ok: true, sheet, secretOverlay }`.
    *   `delete_campaign_sheet(p_sheet_id uuid) -> jsonb`: GM-only for `npc`, `danger`, or unassigned `pc` (blocks deletion of `crew` or active-member PCs). Returns `{ ok: true, deletedSheetId, deletedPortraitPaths: text[] }` (public and secret portrait paths) for client Storage cleanup.
    *   `set_campaign_rule_system(p_campaign_id uuid, p_rule_system text) -> jsonb`: GM-only update to `public.campaign_settings.rule_system`. Returns `{ ok: true, ruleSystem }`.
*   **Isolated Realtime Channel, Hide Eviction & Autonomous Recovery**:
    *   `SupabaseSheetRepository` subscribes to `sheets:${campaignId}` listening to `public.campaign_sheets` (`INSERT`/`UPDATE` filtered by `campaign_id=eq.${campaignId}`, plus `DELETE` checked against the local `sheetsById` map since default `REPLICA IDENTITY` only emits primary key `id`). Sheet events never call `BoardStore.refresh()` or `get_veilboard()`.
    *   When a GM hides a previously revealed sheet (`revealed -> gm_only`), PostgreSQL RLS filters the redacted `UPDATE` from non-GM Postgres Changes streams; therefore the GM client emits a minimal room-scoped broadcast `{ event: "sheet_hidden", sheetId }` on `sheets:${campaignId}` after `reveal_campaign_sheet` commits so connected players and observers evict the cached sheet and signed portrait URL upon receipt.
    *   On `CHANNEL_ERROR`, `TIMED_OUT`, or `CLOSED`, `SheetStore` runs jittered-backoff resubscription and triggers a debounced `get_campaign_sheets` catch-up on `SUBSCRIBED`, browser `online`, and `visibilitychange` (with a manual retry button in the drawer header).
    *   Phase 1 does not open an unauthenticated GM-only broadcast channel (avoiding timing leaks without Private Channel RLS); multi-tab GM secret edits synchronize on drawer open, `visibilitychange`, or manual refresh.

#### 2.4 Dedicated `campaign-portraits` Bucket, Server Quotas & Cleanup

*   **Dedicated Private Bucket**: Create `campaign-portraits` (`public = false`, `file_size_limit = 1572864` [1.5 MB], `allowed_mime_types = ['image/webp', 'image/jpeg']`). Isolating portraits enforces the 1.5 MB file cap and MIME whitelist at the Storage API boundary without altering `campaign-media` `note-` / archive / background paths. In the same migration, tighten existing `campaign_media_insert` on `campaign-media` for `%/note-%` to require `private.has_role(..., 'gm') OR private.has_role(..., 'player')`, closing `observer` uploads.
*   **Path Format & Deployable Server-Side Campaign Quota**:
    *   Object path must match `^[0-9a-f-]{36}/sheet-[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$`, and the `INSERT` check verifies `sheet_id` belongs to `campaign_id` in `public.campaign_sheets`.
    *   Because hosted Supabase forbids `CREATE TRIGGER ON storage.objects` for `postgres`, the per-campaign quota is enforced inside `storage.objects` `INSERT` RLS `WITH CHECK` via a `SECURITY DEFINER` helper `private.portrait_quota_available(p_campaign_id uuid)` capping each campaign at `80` objects in `campaign-portraits` (`<= 80 × 1.5 MB` hard upper bound; nominal `<= 20 MB` at `<= 250 KB` normalized size).
*   **Aligned Bucket RLS**:
    *   `INSERT`: Allowed for `gm` on any campaign sheet, or active `player` (excluding `observer`) on their own PC sheet or the room's `crew` sheet, gated by `private.portrait_quota_available(campaign_id)`.
    *   `SELECT`: Returns `false` for `anon`; returns `true` for `private.is_campaign_gm(private.storage_campaign_id(name))` on all campaign portraits; for other members matching `private.is_member(private.storage_campaign_id(name))` (covering active `player`/`observer` and archived-room read-only access), returns `true` only when `name` matches a revealed `public.campaign_sheets.portrait_path` OR `owner_id = auth.uid()::text` during the pre-commit upload window (never `private.campaign_sheet_secrets.secret_portrait_path`).
    *   `DELETE`: Aligned with `INSERT` — allowed for `gm` on any campaign portrait, owning `player` on their own PC portrait, and any active `player` on replaced `crew` portraits.
*   **Client Normalization, Batched URL Cache & Immediate Cleanup**:
    *   `normalizePortraitImage(file)` scales the longest edge to `<= 1024px` and encodes WebP targeting `<= 250 KB` via `OffscreenCanvas` (quality ladder `0.86 -> 0.76 -> 0.66 -> 0.56`, then downscale `768px -> 512px` if still `> 250 KB`), falling back to `HTMLCanvasElement` + JPEG when needed (animated GIFs flatten to frame 1), and rejects with `portrait_too_large` if the encoded output still exceeds `1,572,864` bytes (1.5 MB).
    *   Extract shared `src/data/signedUrlCache.ts` used by `src/data/supabaseRepository.ts` (replacing `urlCache.clear()` at `src/data/supabaseRepository.ts:325`, backed by an internal `noteId -> mediaPaths[]` map) and `SupabaseSheetRepository`. It batches cold fetches with `createSignedUrls` (chunk size `50`, `TTL = 900–1800s`) so loading 60 sheets issues 1–2 Storage calls instead of 60, and supports single-key `evict(path)`.
    *   When `upsert_campaign_sheet_core`, `upsert_campaign_sheet_secret`, or `delete_campaign_sheet` returns superseded or deleted portrait paths, the client requests Storage deletion via `storage.from("campaign-portraits").remove(paths)` under aligned `DELETE` RLS; if a core/secret commit returns `409` or fails after upload, the client deletes the newly uploaded object before surfacing the error. (Phase 1 relies on this client-side cleanup plus the 80-object cap rather than adding scheduled server jobs; server-side orphan sweep for mid-upload crashes is listed under Future Improvements.)
*   **Demo / Offline Parity (`LocalSheetRepository`)**:
    *   Extract shared `src/data/localBlobStore.ts` from `src/data/localRepository.ts:13` (`IndexedDB` + `objectURL` cache/revocation) opening two separate databases: existing `"veilboard-local-audio"` (unchanged schema v1) for audio and a dedicated `"veilboard-local-portraits"` database for Demo portraits.
    *   Stores sheet envelopes and Demo `ruleSystem` under `veilboard:demo:sheets:${campaignId}` with lazy seeding of deterministic Demo fixtures (1 Crew, 1 PC, 1 revealed NPC, 1 `gm_only` Danger) and a Demo-only (`?demo=1`) `GM / 玩家 / 旁观者` ("GM / Player / Observer") role-preview switcher.

### 3. Character Sheet Plugin Contract & Roll Integration

The sheet UI mounts rule-specific views through a frozen `SheetEnvelope` and `SheetRulePlugin` contract:

*   **`SheetEnvelope` Contract**: Contains `id`, `campaignId`, `kind` (`"pc" | "crew" | "npc" | "danger"`), `ownerUserId`, `visibility` (`"gm_only" | "revealed"`), `schemaVersion`, `name`, `portraitPath`, `portraitUrl`, `coreData` (`{ intro: string; subtitle?: string; threatTag?: string }`), `modules: Record<string, unknown>`, optional GM-only `secretOverlay` (`{ secretPortraitPath?, secretCore?, secretModules? }`), and `version`.
*   **`SheetRulePlugin` Contract**: Each registered plugin (`"generic"` in Phase 1; `"city_of_mist"` in Phase 2) implements `id`, `label`, `createDefaultModules(kind)`, `normalizeModules(raw, kind)`, full/compact view components, and `composeRoll(sheet, selection)` returning `{ notation: string; label: string }`.
*   **Phase 1 (`"generic"` plugin)**: Renders `modules.generic_attributes` as an `itemId`-keyed map (`{ id, name, value, max?, diceFormula?, sortOrder, v }`) with stepper controls and a one-click roll button. When `diceFormula` is omitted, default notation is `2d6+{value}` (or `2d6{value}` for negatives); custom `diceFormula` strings are validated through `validateDiceNotation` (`src/features/dice/engine.ts:22`, which requires at least one `NdM` dice term). Clicking roll invokes `Board`'s extended `roll(notation, label, undefined, false, { closeOverlay: false })` through existing 3D dice or Terminal ASCII dice. Remote clients receive standard `dice_rolls` entries (`notation` + `label <= 80` chars).
*   **Phase 2 (`"city_of_mist"` plugin — staged on the same sheet schema)**: Registers `modules.com_themes` (4 Mythos/Logos Theme Cards with Power/Weakness tags + burn flag, Mystery/Identity, and 3-pip Attention & Fade/Crack tracks), `modules.com_statuses` (1–6 tier spectrum-stacking table), `modules.com_resources` (Clues + Juice), and `modules.com_danger` (public + `secretOverlay.secretModules` hidden Danger spectrums & moves). Phase 2 adds `public.dice_rolls.metadata jsonb` and a server-atomic `commit_sheet_roll` RPC so `2d6+Power` breakdowns, burned-tag auto-10 rolls, and tag-burn / Attention updates commit in one transaction.
*   **Schema Coercion & Non-Destructive Rule Switching**: Switching `campaign_settings.rule_system` from `"generic"` to `"city_of_mist"` preserves `coreData` and `modules.generic_attributes` untouched while lazily initializing City of Mist modules on read. If incoming `modules` JSON fails runtime validation or carries an unsupported `schema_version`, `normalizeModules` emits `sheet_schema_coercion`, renders that module in a safe read-only fallback state without overwriting the raw JSONB, and surfaces a visible banner in the drawer.

### 4. Right-Side Persistent Drawer, Layout Arbiter & Dismiss Stack

*   **Non-Modal 3-Detent State Machine** (`drawerDetent: "parked" | "compact" | "full"`):
    1.  `parked`: Slim vertical right-edge spine tab anchored vertically centered along the right viewport edge, clear of the top-right `SurfaceMenu3D` (3D tabletop theme/settings trigger) and bottom-right `ArchiveWell` (archived notes tray), displaying the user's role badge and an unread-update dot (cleared when the drawer opens).
    2.  `compact` (~280px): Default detent when `TacticalMapView` is open or on narrow laptop viewports; collapses portrait/intro into a compact header strip and prioritizes live attributes and roll triggers (Phase 2: clickable tags, statuses, Danger spectrum steppers). Users may still manually expand to `full` (which collapses competing right-dock map panels on narrow viewports).
    3.  `full` (~420px, capped relative to viewport width): Full portrait upload, bio/intro editor, attribute management, and role-scoped navigation tabs.
*   **Role-Scoped Navigation**:
    *   `player`: `我的角色` ("My PC", own PC, read/write) | `团队卡` ("Crew Card", read/write) | `同伴与档案` ("Teammates & Dossiers", teammate PCs & revealed NPCs, read-only).
    *   `gm`: `全队 PC` ("All PCs", read/write + `owner_user_id` assignment) | `团队卡` ("Crew Card", read/write) | `NPC / 档案` ("NPCs & Dossiers", all revealed and `gm_only` entries + reveal toggle and private GM notes).
    *   `observer`: `团队卡` ("Crew Card") | `角色与档案` ("Characters & Dossiers", all read-only, zero edit/upload controls).
*   **Budget-Driven Right-Edge Layout Arbiter (`src/ui/Board.tsx`)**:
    *   Publishes `--right-rail-inset` on the board root.
    *   **Multi-Zone 3D & 2D Tabletop Avoidance**: Project the open drawer's DOM bounding rect through `indentRect` into **tray-normalized `[-0.5..+0.5]`** coordinates (`src/domain/avoidance.ts:96`, `preferDir: "left"`) matching `TRAY_MENU_ZONES`. When `indentRect` is `null` (`FallbackBoard2D`), project `[viewportWidth - drawerWidth, viewportWidth]` directly across viewport width (`x0 = 0.5 - drawerWidth / viewportWidth`, `x1 = 0.5`, `y0 = -0.5`, `y1 = 0.5`, `preferDir: "left"`). Extend `computeAvoidanceOffsets` (`src/domain/avoidance.ts:56`), `NoteField.setAvoidanceZone` (`src/scene/NoteField.js:366`), and `FallbackBoard2D` to accept `NormalizedRect[]` so the non-modal drawer composes alongside any open floating menu (`dice`, `surface`, `clock`, `search`, `reader`) without overwriting it. Recompute avoidance only on discrete detent transitions and debounced viewport resize to preserve `AmbientPresent` (cached idle-frame presenter) static frame caching.
    *   **Budget-Driven Right-Dock Arbitration (`TacticalMapView`, `Inspector`, `FallbackBoard2D`)**: Compute available canvas width (`viewportWidth - drawerWidth - mapRightPanelsWidth >= 760px`), where `TacticalMapView` reports `mapRightPanelsWidth` (`.tmap-inspector = 276px`, `.tmap-clue-rail = 268px`, combined `556px` when both are open). When space permits, shift `.tmap-inspector`, `.tmap-clue-rail`, `.tmap-compass`, `.tmap-zoom-pill`, and `FallbackBoard2D` right padding by `var(--right-rail-inset)`. When opening a right-edge panel would squeeze the canvas below `760px`, **most recently opened/focused right-dock panel wins**: expanding the Sheet Drawer increments a monotonic `collapseMapRightPanelsToken` prop passed to `TacticalMapView`, while focusing a map inspector or clue rail triggers `onFocusRightPanel()` to park the Sheet Drawer. On viewports `< 1040px` where no competing panel is open, the drawer overlays the canvas at `compact` (`280px`) or `min(420px, 85vw)` in `full`.
    *   **`TerminalDesktop`**: Reduces desktop workspace right padding by `var(--right-rail-inset)` and inherits terminal CSS tokens.
*   **Input Hygiene & Centralized `Escape` Dismiss Stack**:
    *   The drawer stays outside `activeModal` (`src/ui/Board.tsx:993`) so users can drag 3D notes, watch 3D dice land, or move map tokens while sheets remain open; pointer/wheel events on `[data-sheet-drawer]` stop propagation so canvas pan/zoom never fires underneath.
    *   Update keyboard shortcut guards in `src/ui/TacticalMapView.tsx:580` (`Space`, `` ` ``, `Escape`, `Ctrl/Cmd+Z`, `Shift+Ctrl/Cmd+Z`, `Delete`/`Backspace`, tool hotkeys) and `src/features/map/MapCanvasEngine.ts:963` (`Space`, `R`) to inspect both `e.target` and `document.activeElement`, ignoring `/INPUT|TEXTAREA|SELECT/`, `isContentEditable`, and events inside `[data-sheet-drawer]`.
    *   Extend `src/ui/Board.tsx:462` `roll(notation, label = "", noteId?, fromCorner = false, options?: { closeOverlay?: boolean })` so legacy callers default to `closeOverlay: true` while drawer rolls pass `{ closeOverlay: false }`.
    *   Replace competing `window`/`document` `Escape` listeners with one dedicated **Dismiss Stack Coordinator** (`src/ui/dismissStack.tsx`: `DismissStackProvider` mounted in `Board.tsx` + `useDismissStackEntry(id, priority, enabled, onDismiss)`). `PaperDialog` retains its standalone `window` `Escape` fallback whenever rendered outside `DismissStackProvider` (such as `src/ui/StagingAccessCodeDialog.tsx:137`). Because `Inspector` renders inside `<PaperDialog>` (`src/ui/Inspector.tsx:486`) and mounts `<NotionNoteEditor>`, while `NoteReaderOverlay` renders inside `<TrayOverlay menu="reader" onClose={handleOverlayClose}>` (`src/ui/NoteReaderOverlay.tsx:343`), inner popovers and lightboxes outrank their host containers in descending numeric priority:
        1. `1100` `Inspector` image lightbox (`Inspector.tsx:257`) > `1050` `NotionNoteEditor` inline slash/link popover (`NotionNoteEditor.tsx:337`) > `1020` `Inspector` expanded editor (`Inspector.tsx:243`).
        2. `1000` `TrayOverlay` when `menu === "reader"` (`NoteReaderOverlay`'s `handleOverlayClose` unwinds reader lightbox before closing) > `900` `PaperDialog` (closing `Inspector` or modal dialogs) > `800` `TrayOverlay` (non-reader menus) > `700` `ArchiveDrawer` (`ArchiveDrawer.tsx:128`).
        3. `500` Active board link/quick-edge mode (`Board.tsx:1022`), Terminal clock popover (`TerminalDesktop.tsx:380`), and focused Terminal DOS console input (`TerminalDesktop.tsx:976`, clearing and blurring the input).
        4. `400` Open inline popover or focused input blur inside `[data-sheet-drawer]`.
        5. `300` Collapse Character Sheet Drawer (`full -> compact -> parked`).
        6. `200` `TacticalMapView` sub-states (`TacticalMapView.tsx:596-615`: while `projectionPeek` is active, `Escape` calls `onClose()` matching existing behavior; otherwise `libraryOpen`/`addingToken`/`importing` -> non-`select` tool -> `selectedIds` -> `onClose()`).

### 5. Surface Descriptor Refactor & Noir-Comic 3D Rendering Pipeline

#### 5.1 Extending `src/scene/surfacePresets.js` Instead of Binary `isTerminalMode`

Rather than introducing a duplicate registry or a third CSS token system, extend `src/scene/surfacePresets.js` (`resolveTrayInk()` / `applyTrayInkTokens()` at `src/scene/surfacePresets.js:1219`) and `src/scene/Counter.js:88,142` directly:

*   **Minimal Surface Descriptor Fields**: Each preset group declares `worldId: "physical" | "terminal" | "noir_comic"`, `shellKind: "counter3d" | "terminal2d"`, `renderStyle: "default" | "noir_comic"`, `defaultLightingPresetId` (`"golden_hour"` for Noir-Comic, which defines `goboPattern: "blinds"` at `src/scene/lightingPresets.js:94`), and UI copy (`noteNoun`, `edgeNoun`, `surfaceMenuTitle`). 3D capabilities (lighting, 3D dice, tabletop burn FX) derive directly from `shellKind === "counter3d"`.
*   **Eliminating Binary Terminal Checks**: Replace the 64 `isTerminalMode` occurrences across 4 UI files (`src/ui/Board.tsx` [45], `src/ui/ClueSearchOverlay.tsx` [9], `src/ui/EdgeDialog.tsx` [6], `src/ui/ArchiveDrawer.tsx` [4]) plus binary world checks (`isTerminalTray` in `SurfaceThemeDrawer.tsx`, `terminalMode` in `surfacePresets.js`, `setTerminalOsMode` in `CounterScene.js`) with `worldId`, `shellKind === "terminal2d"`, `renderStyle`, and `copy.*` lookups. Migrate `localStorage` persistence to `veilboard:surface:world:<worldId>:<campaignId>` (reading legacy `physical:*` / `terminal:*` keys as fallback) while retaining backward-compatible export shims (`isTerminalSurfaceTheme`, `loadSavedPhysicalTheme`, `loadSavedTerminalTheme`, `loadSavedViewMode`) so `tests/terminalOs.test.mjs` stays green.
*   **Unified CSS Token Surface & Scene Sync**: `resolveTrayInk()` returns `worldId`, `shellKind`, and `renderStyle` on both its normal and dim-lighting early-return (`src/scene/surfacePresets.js:1179`) paths. `applyTrayInkTokens()` sets `root.dataset.surfaceStyle = renderStyle` (retaining `data-terminal-mode` strictly for existing Terminal OS CSS blocks) and writes four semantic accent tokens (`--sheet-accent-mythos`, `--sheet-accent-logos`, `--sheet-accent-status`, `--sheet-accent-danger`):
    *   Physical Light: `#6b3fa0` / `#a86416` / `#2c6e78` / `#982b1d`
    *   Physical Dark: `#b68df0` / `#e6a94c` / `#66b8c4` / `#ff8f7a`
    *   Terminal: `var(--term-bright)` / `var(--term-ink)` / `var(--term-dim)` / `#ff6b57`
    *   Noir-Comic: `#c084fc` / `#f5b942` / `#38bdf8` / `#f43f5e`
    `SheetDrawerShell` consumes only shared tokens so it restyles across Physical, Terminal, and Noir-Comic with zero theme-specific JSX branches. Include `renderStyle` in `Counter.js:144,303,312` (`nextKey`/`appliedThemeKey`), `Counter.js:104` (`setLightingState` `surfaceInk` diffing), and `CounterScene.js:648,651` (`this.ctx.post?.setRenderStyle?.(resolved.renderStyle)` and matching `nextKey`).

#### 5.2 Three-Seam Noir-Comic 3D Pipeline on `CounterScene`

1.  **Surface, Card Texture & Photo Duotone Seam (`src/scene/surfacePresets.js`, `src/features/polaroids/noteTexture.js`, `src/scene/NoteCard.js`, `src/scene/RopeLinkLayer.js`)**:
    *   Add Noir-Comic `SURFACE_MATERIALS` entries (`noir_ink_frame`, `noir_neon_frame`, `mist_ink_paper`, `neon_rain_slate`) with procedural generators in `renderProceduralCanvases()`, plus `NOIR_COMIC_THEME_PRESETS` (`mist_alley_ink`: slate ink-wash tray `#242830` with faint Ben-Day halftone grid and matte obsidian comic gutter border; `neon_rain_noir`: midnight indigo tray `#181d2c` with rain-streak grain and dark gunmetal gutter border), and wire `NOIR_FRAME_MATERIAL_IDS` / `NOIR_TRAY_MATERIAL_IDS` into `SurfaceThemeDrawer`.
    *   Extend `createNoteTexture(note, image, options)` (`src/features/polaroids/noteTexture.js:1835`) and `renderNotePreviewDataUrl(note, image = null, options = {})` (`src/features/polaroids/noteTexture.js:1854`, forwarding `options` to `drawNoteToCanvas`) to dispatch on `options.renderStyle === "noir_comic"`: draws black ink panel borders, hard offset graphic shadows, halftone header bands, and comic spot colors across all 5 `CardStyle` values (`note` -> amber tag accent, `polaroid` -> comic photo panel, `dossier` -> mythos violet, `urgent` -> crimson danger, `id_card` -> inked press badge) and 2 `CapabilityType` overlays (`secret` -> redacted black-ink bar strip, `event_clock` -> inked wedge dial).
    *   **Uploaded Photo Duotone Grading vs. Fullscreen Inspection**: Apply noir duotone grading strictly to the card's photo sub-rect inside `noteTexture.js` (avoiding `mediaMask.x`, which forces Bloom): compute Rec. 709 luma `L = 0.2126*R + 0.7152*G + 0.0722*B`, apply S-curve contrast `c = clamp((L - 0.5) * 1.25 + 0.5, 0, 1)`, and linearly mix from ink-shadow `#161a24` to cool newsprint `#e8e4d8`. Fullscreen `NoteProjection` (`src/scene/NoteProjection.js:422`) continues displaying uploaded images in full color.
    *   In `src/scene/NoteCard.js:136-159` and the async `image.onload` handler (`src/scene/NoteCard.js:170-176`), branch on `renderStyle === "noir_comic"` to apply matte paper PBR parameters (`roughness = 0.92`, `clearcoat = 0.0`, `roughnessMap = null`, `envMapIntensity = 0.7`) so photo cards do not revert to glossy PBR after image load. Include `renderStyle` in both `NoteCard` `textureKey` and `RopeLinkLayer` `tagKey` (`src/scene/RopeLinkLayer.js:327,443,970`), and restyle `ClueLineTag.draw()` (`src/scene/RopeLinkLayer.js:161`) with inked borders under `noir_comic`.
2.  **Unified WebGPU WGSL Present Seam (`src/engine/renderer.js`, `src/scene/comicPostWgsl.js`, `src/scene/post.js`, `src/scene/ambientPresent.js`)**:
    *   Extract a shared WGSL module (`src/scene/comicPostWgsl.js`) invoked by specialized `"noir_comic"` shader variants in **both** `compositeFragment` (`src/scene/post.js:47`) and `AmbientPresent` (`src/scene/ambientPresent.js:31,38`). Both `COMPOSITE_LAYOUT` (`src/scene/post.js:33`) and `AmbientPresent` `LAYOUT` (`src/scene/ambientPresent.js:6`) add `comicParams: vec4f` (defaults `[celSteps = 4.0, halftoneScale = 5.0, inkThreshold = 0.035, inkStrength = 0.85]`) and `cameraPlanes: vec2f` (`[camera.near, camera.far]`) for linearizing hyperbolic WebGPU `depth24plus` (`linearDepth = (near * far) / (far - depth * (far - near))`). Sharing one module keeps idle cached frames, local-damage interaction frames, and full composite frames on the same cel, halftone, and depth-ink grading pass.
    *   **Full-Resolution MSAA Depth Binding & Specialized Lazy Pipelines**: `CounterScene` constructs `ScenePost` with `samples: 4` (`src/scene/CounterScene.js:180`), while `src/engine/renderer.js:816` currently omits `GPUTextureUsage.TEXTURE_BINDING` whenever `target.samples > 1`. Enable `GPUTextureUsage.TEXTURE_BINDING` on multisampled depth targets in `renderer.js:816`. Specialize shader program keys by `renderStyle`: `"default"` keeps unchanged keys (`composite:...`, `ambient-present`, `ambient-dust`) and never binds `beauty.depthTexture`; `"noir_comic"` compiles lazily on first switch using keys `composite:${glow}${mask}${blur}:noir_comic:ms${samples > 1 ? 1 : 0}` (binding `beauty.depthTexture` at the next dynamic binding slot as `texture_depth_multisampled_2d` sample 0 when `samples > 1`, or `texture_depth_2d` when `samples === 1`) and `ambient-present:noir_comic` / `ambient-dust:noir_comic` (reusing existing `@binding(5) sceneDepth: texture_depth_2d`). Physical-mode startup therefore compiles zero Noir-Comic pipelines.
    *   **Stepped Cel Luminance, Ben-Day Halftone, Roberts Ink & `DUST` Delta**: Apply filmic compression before quantizing mid-to-shadow luminance into `comicParams.x` bands, overlay a 45°-rotated screen-space Ben-Day dot pattern in shadow zones (`comicParams.y`), and evaluate a 4-tap Roberts cross gradient over clamped pixel offsets `[(0,0), (1,0), (0,1), (1,1)]` in linearized depth (`comicParams.z` threshold, `comicParams.w` ink strength) to ink card, pin, dice, and tray silhouettes. In `AmbientPresent` `DUST` (`ambient-dust:noir_comic`), evaluate `max(toneAmbientNoir(background + dust, pixel) - toneAmbientNoir(background, pixel), vec3f(0.0))` (applying cel + halftone without depth-ink) so drifting dust motes blend additively without acquiring dark outlines.
    *   **Plumbing & Cache Invalidation**: `ScenePost.setRenderStyle(style)` stores `this.renderStyle` (`"default" | "noir_comic"`), `staticDrawInputs(scene, camera, lights, target, renderStyle)` (`src/scene/post.js:128`) appends `renderStyle` so `AmbientPresent` invalidates on theme switch, and `AmbientPresent.render(..., renderStyle)` uploads `cameraPlanes` and `comicParams` and selects the matching program keys.
3.  **Non-WebGPU Fallback Parity (`src/ui/FallbackBoard2D.tsx`)**:
    *   Thread `renderStyle` prop into `FallbackBoard2D` (forwarding it to `renderNotePreviewDataUrl`) and key CSS halftone background patterns, inked card borders, hard offset drop shadows, and City of Mist accent badges off `:root[data-surface-style="noir_comic"]`.

### 6. Observability & Operational Diagnostics

*   **Structured Client Telemetry**: Wrap `SheetRepository` RPCs and portrait Storage calls with structured diagnostic events (`{ op, campaignId, sheetId, kind, role, status, pgCode, durationMs, requestId }`) stored in a bounded in-memory ring buffer.
*   **Realtime Lifecycle & Recovery**: Track `SUBSCRIBED`, `CHANNEL_ERROR`, `TIMED_OUT`, and `CLOSED` transitions on the sheet Realtime channel, display a drawer header status indicator with manual retry while degraded, and run automatic jittered-backoff resubscription plus catch-up `get_campaign_sheets` on recovery.
*   **Explicit Storage & Coercion Failure Surfacing**: Remove silent `catch {}` swallowing on Demo sheet/IndexedDB writes; emit categorized errors (`storage_quota_exceeded`, `idb_unavailable`, `sheet_schema_coercion`) and render a visible banner in the drawer.
*   **Backward-Compatible Diagnostics Aggregator (`window.__veilboardDiagnostics`)**: Hoist `window.__veilboardDiagnostics` out of the WebGPU-only `start()` init block (`src/main.tsx:104-128`) into a top-level aggregator returning `{ ...(sceneDiag ?? {}), scene: sceneDiag ?? null, sheets, theme }`. Spreading `sceneDiag` at top level preserves flat `.cards`, `.ropes`, `.surface.presetId`, and `.render.blur` reads used by `scripts/verify-browser.mjs` and `scripts/profile-renderer.mjs`, while exposing `sheets` (channel status, last sync timestamp, optimistic conflict count, portrait URL cache hits/errors, schema coercion count) and `theme` (active `worldId`, `renderStyle`, texture cache generation, `ScenePost` composite mode) in both WebGPU 3D and `FallbackBoard2D` modes.

## Alternatives Considered

### Alternative A: Cloning `TerminalDesktop.tsx` as a Third Standalone 2D Board Shell for Noir-Comic

*   **Pros**: Full CSS/SVG freedom for comic gutter layouts without writing WGSL shaders or touching `CounterScene` PBR materials.
*   **Cons**: `src/features/terminal-os/` is 6,275 lines (`TerminalDesktop.tsx` is 1,907 lines) and leaks 64 `isTerminalMode` checks across 4 UI files (plus `isTerminalTray`, `terminalMode`, `setTerminalOsMode`, and 90 CSS override blocks). Cloning a third desktop shell duplicates every board feature (notes, links, clocks, dice, map, overlays, sheets) across another shell while dropping 3D dice physics, burn shaders, and `"blinds"` gobo shadows.
*   **Reason for Rejection**: High duplicated maintenance across shells and loss of 3D tabletop capabilities; extending `CounterScene` with `renderStyle: "noir_comic"` achieves graphic-novel styling on a single maintained 3D shell.

### Alternative B: Shared-Core 2D Comic-Panel Shell

*   **Pros**: Extracts a reusable 2D pan/zoom/card/link canvas shared across `TerminalDesktop`, `FallbackBoard2D`, and Noir-Comic, delivering pure vector/CSS comic frames and halftone backgrounds with zero WebGPU shader work.
*   **Cons**: Requires upfront refactoring across `TerminalDesktop` and `FallbackBoard2D` while dropping 3D dice physics, 3D burn animations, `WiggleRig` card motion, `MapProjection3D`, and dynamic `"blinds"` venetian-blind noir gobo lighting in the Noir-Comic theme.
*   **Reason for Rejection**: Retaining the 3D `CounterScene` engine with comic card textures and a unified WGSL present pass preserves 3D dice, dynamic gobo lighting, and physical card motion while avoiding a third interaction shell or upfront 2D shell rewrite.

### Alternative C: Storing Character Sheets Inside `public.notes` (Reusing `id_card` / `secret` / `event_clock` Capabilities)

*   **Pros**: Avoids adding new database tables, RPCs, and a Realtime subscription in Phase 1; reuses existing note persistence and `id_card` visual styling.
*   **Cons**: `save_veilboard_note` enforces a 1,000-character body limit, whitelists 7 note capability types, serializes every write behind campaign-wide `private.lock_campaign`, and triggers full `get_veilboard` board reloads on every Realtime change. Every row also renders as a 3D `NoteCard` unless filtered across multiple views, and the schema cannot isolate per-field GM Danger secrets or merge concurrent multi-player edits on the shared Crew Card.
*   **Reason for Rejection**: Hard security, concurrency, and schema-limit incompatibilities with multi-player Crew Card editing and Phase 2 City of Mist Danger/Theme Card modules.

### Alternative D: Storing Character Sheets in `campaign_settings` JSONB or Client-Only `localStorage`

*   **Pros**: Minimal initial backend work; zero new migrations if piggybacking on `campaign_settings` or mirroring `src/features/map/mapStore.ts`.
*   **Cons**: `campaign_settings` uses a room-wide `SELECT` RLS policy, which exposes GM-only NPCs and hidden Danger spectrums to players and observers over SQL and Supabase Realtime. Client-only `localStorage` breaks multiplayer synchronization and hits the ~5 MB browser quota after 1–2 base64 portraits.
*   **Reason for Rejection**: Violates server-side GM secret isolation and multiplayer persistence requirements.

### Alternative E: 3D Cloth/Mesh Pull-Out Curtain for the Right-Side Sheet Drawer (Mirroring `MapProjection3D`)

*   **Pros**: Mirrors the visual metaphor of the top pull-down `MapProjection3D` screen inside the 3D scene.
*   **Cons**: `MapProjection3D.js` is 1,397 lines of custom 3D mesh/raycast geometry that does not run in `TerminalDesktop` or `FallbackBoard2D`, and text-heavy character sheets with form inputs, attribute steppers, and portrait uploads require native DOM typography, accessibility, IME input, and scrollable layouts.
*   **Reason for Rejection**: High engineering cost with degraded text/form UX and broken parity across Terminal and 2D fallback modes; a single DOM 3-detent slide-over driven by shared CSS tokens works uniformly across all shells.

### Alternative F: Coupling Room Rule System Selection to Visual Theme Switching

*   **Pros**: Switching to the Noir-Comic theme would automatically activate City of Mist sheet widgets in one click.
*   **Cons**: Visual themes are per-user `localStorage` preferences, whereas sheet schemas and roll mechanics are shared campaign state. Coupling them causes schema swaps or perceived data loss whenever one player prefers Physical or Retro Terminal visuals inside a City of Mist campaign (or uses Noir-Comic for another ruleset).
*   **Reason for Rejection**: Violates the separation between per-user presentation and shared room rules; keeping Visual Theme local and Rule System room-scoped lets both evolve independently.

## Risks & Mitigations

*   **Security & DB-First Rollout / Rollback (`campaign_sheets`, `campaign-portraits`, `SECURITY DEFINER` RPCs)**:
    *   *Risk*: Deploying frontend sheet calls before migrations breaks rooms, while misconfigured Storage RLS or `SECURITY DEFINER` functions could leak `gm_only` entities or break existing `campaign-media` uploads.
    *   *Mitigation*: Deploy Track 1 DB-migration-first and gate frontend release on automated 4-role (`gm`, `player`, `observer`, `anon`) SQL + Storage RLS smoke tests. Keep Track 1 and Track 2 independently reversible without runtime schema-drift fallback flags.
*   **Signed-URL TTL Window After `revealed -> gm_only`**:
    *   *Risk*: When a GM re-hides a previously revealed NPC/Danger, honest clients evict the cached sheet and signed portrait URL upon receiving `sheet_hidden`, but an adversarial client that manually copied the signed URL before re-hiding could still fetch that image until the URL expires.
    *   *Mitigation*: Keep `campaign-portraits` signed-URL TTL bounded to `900–1800s` (15–30 minutes) and never sign `private.campaign_sheet_secrets.secret_portrait_path` for non-GM clients.
*   **Storage Quotas, Residual Orphans & Browser Encoding Limits**:
    *   *Risk*: Direct Storage calls could bypass client compression; mid-upload tab crashes or `ON DELETE CASCADE` room deletions can leave unreferenced objects without a Phase 1 cron sweeper; older Safari/iOS WebViews may lack `OffscreenCanvas` or WebP `toBlob`; animated GIFs flatten to frame 1.
    *   *Mitigation*: Enforce `1.5 MB`/file and MIME whitelist at the bucket boundary plus `<= 80` objects/campaign via `private.portrait_quota_available` in `INSERT` RLS; request immediate client-side deletion of superseded/deleted/rolled-back portrait paths under aligned `DELETE` RLS; fall back from `OffscreenCanvas`/WebP to `HTMLCanvasElement`/JPEG; stage server-side orphan reconciliation under Future Improvements.
*   **WebGPU Pipeline Complexity, Depth Sampling & Fallback Parity**:
    *   *Risk*: Divergent shaders between `AmbientPresent` and `compositeFragment` cause popping between idle and interactive frames; multisampled depth binding requires `GPUTextureUsage.TEXTURE_BINDING` on `beauty.depthTexture`; non-WebGPU browsers lack WGSL passes.
    *   *Mitigation*: Share `comicPostWgsl.js` across specialized `AmbientPresent` and `compositeFragment` variants, enable `TEXTURE_BINDING` on multisampled depth targets in `src/engine/renderer.js:816` with sample-0 4-tap Roberts cross, compile `:noir_comic` keys lazily on first theme switch, and ship CSS halftone/ink styling in `FallbackBoard2D.tsx`.
*   **JSONB Payload Validation, Concurrency Collisions & Schema Coercion**:
    *   *Risk*: Moving module structure into JSONB shifts validation to RPC/runtime checks; two players editing the exact same Crew attribute `itemId` metadata still collide.
    *   *Mitigation*: Enforce `<= 32 KB` JSONB checks, `<= 24` item caps, per-item version `v`, and commuting `delta_value` inside `patch_campaign_sheet_module`; return `409` conflict snapshots on same-`itemId` races; quarantine malformed or future-version modules into read-only `sheet_schema_coercion` fallback without overwriting raw JSONB.
*   **Realtime Disconnects & Reconnect Thundering Herd**:
    *   *Risk*: Laptop sleep or Wi-Fi drops cause stale local state; simultaneous reconnects across a full room could burst `get_campaign_sheets` calls.
    *   *Mitigation*: Use jittered exponential backoff on channel resubscription and debounced catch-up fetches on `SUBSCRIBED` / `online` / `visibilitychange`, while keeping `private.campaign_sheet_secrets` off `public.campaign_sheets` updates.
*   **Phase 2 Roll-and-Spend Atomicity**:
    *   *Risk*: Executing Phase 2 City of Mist tag burns via a client callback after `roll-dice` can drop the burn if the browser disconnects mid-flight.
    *   *Mitigation*: Keep Phase 1 rolls read-only (`roll(notation, label, undefined, false, { closeOverlay: false })`) and stage Phase 2's `dice_rolls.metadata` + tag-burn mutation in a single server-transactional `commit_sheet_roll` RPC.
*   **Viewport Density & Discrete Detent Trade-Off**:
    *   *Risk*: Discrete detents (`parked / compact / full`) omit free pixel resizing, and simultaneous right-edge panels on 1280px–1440px screens can crowd the tactical map.
    *   *Mitigation*: Keep discrete detents so `AmbientPresent` frame caching stays effective, enforce the `>= 760px` canvas budget with recency-based right-dock collapse, and cap narrow (`< 1040px`) drawer overlays at `min(420px, 85vw)`.

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Security & Privacy**:
    *   Every sheet read checks `private.current_actor_id()` and `private.is_member(...)` (preserving archived-room read-only access); every sheet write RPC (`SECURITY DEFINER`, `set search_path = ''`) enforces `private.require_actor()`, `private.require_writes()`, `campaigns.status = 'active'`, and `private.has_role(...)` (`m.active = true`).
    *   `private.campaign_sheet_secrets` is never exposed via PostgREST, never added to `supabase_realtime`, and never returned to non-GM roles.
    *   `campaign-portraits` is a private bucket (`public = false`, `1.5 MB` cap, `image/webp` and `image/jpeg` only) with `owner_id = auth.uid()::text` pre-commit read scoping and `private.portrait_quota_available` (`<= 80` objects/campaign). `anon` is denied on all sheets and portrait objects; `observer` is denied all sheet writes and all uploads to both `campaign-portraits` and `campaign-media`.
    *   Signed portrait URLs use `TTL = 900–1800s`; `revealed -> gm_only` emits `sheet_hidden` so connected non-GM clients evict cached rows and URLs on receipt.
*   **Resource & Call-Count Budgets**:
    *   Sheet row size `<= 32 KB` JSONB; room cap `<= 60` sheets; collection cap `<= 24` items.
    *   Client portrait normalization targets `<= 250 KB` WebP/JPEG (`<= 1024px` longest edge); nominal 80-portrait room footprint stays `<= 20 MB`.
    *   `signedUrlCache` batches cold fetches with `createSignedUrls` (chunk size `50`; `<= 2` Storage calls per 60-sheet load) and uses single-path `evict(path)` instead of full-cache clears.
    *   Sheet mutations acquire row-level locks (`FOR UPDATE` on the target sheet only) and never trigger `get_veilboard` reloads; PC display-name sync patches `BoardStore` members incrementally when `active` and `role` match the in-memory `BoardStore` member entry.
    *   Tabletop avoidance recomputes only on discrete detent transitions and debounced resizes to preserve `AmbientPresent` static frame caching; Physical-mode boot compiles zero Noir-Comic pipelines (specialized `:noir_comic` keys); Noir-Comic depth ink uses a 4-tap Roberts cross on sample 0 of `beauty.depthTexture`.
*   **Rollout, Backward Compatibility & Rollback**:
    *   Track 1 deploys DB-migration-first (`supabase:push:staging:dry` -> staging push -> 4-role SQL/Storage smoke tests -> frontend release). Track 1 and Track 2 remain independently deployable and reversible.
    *   The migration backfills `crew` and active-player `pc` rows idempotently (`ON CONFLICT DO NOTHING`) for existing rooms; Demo mode lazily seeds `veilboard:demo:sheets:${campaignId}` alongside existing `veilboard:demo:*` snapshots and uses a separate `"veilboard-local-portraits"` IndexedDB store so `"veilboard-local-audio"` v1 is untouched.
    *   Surface theme storage migrates to `veilboard:surface:world:<worldId>:<campaignId>` while reading legacy `veilboard:surface:physical:*` and `terminal:*` keys as fallback.
    *   Phase 1 RPCs and UI preserve unknown `modules` keys (deep-equal JSON structure and values) so rolling back a future Phase 2 client never strips City of Mist payloads.

--------------------------------------------------------------------------------

## Future Improvements

*   **Phase 2 City of Mist Rule Plugin (`"city_of_mist"`)**: Mount `com_themes` (4 Mythos/Logos Theme Cards, Power/Weakness tags, Attention & Fade/Crack tracks), `com_statuses` (1–6 tier spectrum stacking), `com_resources` (Clues & Juice), `com_danger` (public + secret Danger spectrums/moves), `public.dice_rolls.metadata jsonb`, and server-atomic `commit_sheet_roll` RPC.
*   **Board & Map Cross-Linking**: Optional `linkedSheetId` references on board notes and tactical map tokens, plus one-way "Spawn Board Note" from sheet Clues.
*   **Server-Side Orphan Portrait Sweeper**: Periodic `service_role` reconciliation job (once scheduled edge-function infrastructure exists) to prune objects orphaned by mid-upload browser crashes or `ON DELETE CASCADE` room deletions past a 15-minute grace TTL.
*   **Additional Rule Plugins & Co-GM Secret Push**: Add CoC / D&D plugins on the same `SheetRulePlugin` contract, and optionally adopt Supabase Private Channel RLS (`realtime.messages`) for live co-GM secret broadcasts without timing leaks.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

The 52 target files execute in 5 sequential implementation steps (`Step 1`..`Step 5`, distinct from product milestones `Phase 1` Generic Pilot and `Phase 2` City of Mist Plugin). Each step builds and passes its local verification checkpoint before starting the next; **Step 3** is the independently shippable milestone for Track 1, and **Step 5** is the independently shippable milestone for Track 2.

### Step 1: Database Schema, Storage Bucket, RLS & PGlite Tests

#### 1. `supabase/migrations/20261214000000_character_sheets.sql` (Create)

*   **Type / Scope**: PostgreSQL Schema, Triggers, RLS, `SECURITY DEFINER` RPCs, Storage Bucket & Policies
*   **Proposed Changes**:
    *   Add `rule_system text not null default 'generic' check (rule_system in ('generic', 'city_of_mist'))` to `public.campaign_settings`.
    *   Create `public.campaign_sheets` (`owner_user_id references public.profiles(id) on delete set null`, `check (kind <> 'pc' or char_length(name) between 1 and 40)`, 32 KB JSONB check, unique Crew and unique PC-per-owner partial indexes) and `private.campaign_sheet_secrets` (32 KB check). Guard Realtime publication for PGlite compatibility: `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.campaign_sheets; END IF; END $$;`.
    *   Set explicit table/function privileges: `REVOKE ALL ON public.campaign_sheets FROM PUBLIC, anon, authenticated; GRANT SELECT ON public.campaign_sheets TO authenticated;`, `REVOKE ALL ON private.campaign_sheet_secrets FROM PUBLIC, anon, authenticated;`, and `REVOKE ALL ON FUNCTION private.portrait_quota_available(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION private.portrait_quota_available(uuid) TO authenticated;` (with `private.is_member(p_campaign_id)` checked inside `portrait_quota_available`). Enable RLS on `public.campaign_sheets` (`SELECT` allowed for `authenticated` when `private.is_member(campaign_id)` and `(visibility = 'revealed' OR private.is_campaign_gm(campaign_id))`).
    *   Run one-time idempotent backfill (`ON CONFLICT DO NOTHING`) seeding `crew` for existing campaigns and `pc` for existing active `player` members; attach `AFTER INSERT` trigger on `public.campaigns` (`crew`) and `AFTER INSERT OR UPDATE OF role, active` trigger on `public.campaign_members` (`pc`). Update `public.update_member_profile` to mirror `character_name` to `campaign_sheets.name` when `IS DISTINCT FROM`.
    *   Implement all 9 `SECURITY DEFINER` (`set search_path = ''`) RPCs (`REVOKE ALL FROM PUBLIC, anon; GRANT EXECUTE TO authenticated`): `get_campaign_sheets` (`STABLE`), `create_campaign_sheet`, `assign_campaign_sheet_owner`, `upsert_campaign_sheet_core`, `patch_campaign_sheet_module`, `upsert_campaign_sheet_secret`, `reveal_campaign_sheet`, `delete_campaign_sheet`, and `set_campaign_rule_system`. Every write RPC executes `private.require_actor()`, `private.require_writes()`, and a non-locking `campaigns.status = 'active'` check; the 6 existing-sheet mutation RPCs acquire `FOR UPDATE` on the target sheet row, while `upsert_campaign_sheet_core` and `patch_campaign_sheet_module` reject `visibility = 'gm_only'` rows with `SHEET_IS_GM_ONLY`. All RPCs return the HTTP 200 JSONB envelopes defined in Section 2.3 (including `{ ok: false, status: 409, ... }` on version conflicts).
    *   Create private bucket `campaign-portraits` (`public = false`, `1572864` bytes, `['image/webp', 'image/jpeg']`), helper `private.portrait_quota_available(uuid)` (`< 80` objects/campaign, gated by `private.is_member(p_campaign_id)`), and `storage.objects` `INSERT` / `SELECT` (`private.is_campaign_gm(...)` for GM; `private.is_member(...)` + revealed `portrait_path` or `owner_id = auth.uid()::text` for other members) / `DELETE` RLS policies. Tighten `campaign_media_insert` on `campaign-media` to exclude `observer`.

#### 2. `supabase/tests/character_sheets_smoke.sql` (Create)

*   **Type / Scope**: Staging/Cloud SQL & Storage RLS Smoke Test
*   **Proposed Changes**: Verify 4-role (`gm`, `player`, `observer`, `anon`) isolation on `campaign_sheets`, `campaign_sheet_secrets`, `campaign-portraits`, and `campaign-media` observer denial; verify `gm_only -> revealed -> gm_only` copy-back, unique PC owner swap, per-item `v` conflict & `delta_value` commutativity, 60-sheet cap, and 80-object Storage quota.

#### 3. `tests/database.test.mjs` (Modify)

*   **Type / Scope**: PGlite Migration & RLS Integration Tests
*   **Proposed Changes**:
    *   Update PGlite bootstrap (`tests/database.test.mjs:26-35`) to grant `USAGE ON SCHEMA public, auth, storage` to `anon`, add an `anon(fn)` transaction helper (`set local role anon` with cleared JWT claims), grant `SELECT, INSERT, UPDATE, DELETE ON storage.objects` to `authenticated` (and `SELECT` to `anon` so RLS evaluates), and pass explicit `owner_id = auth.uid()::text` in Storage test inserts.
    *   Add assertions covering 4-role RLS (`campaign_sheets`, `campaign_sheet_secrets`, `campaign-portraits`, `campaign-media` observer denial), `private.require_writes()` maintenance block, and archived-room read-only vs. write denial.
    *   Add assertions covering `SHEET_IS_GM_ONLY` rejection on public write RPCs, PC 40-char constraint, `assign_campaign_sheet_owner` swap/unassign, `gm_only -> revealed -> gm_only` copy-back, `409` conflict envelopes, 6-actor interleaved `delta_value` + disjoint `upsert_item`, 60-sheet cap, and 80-object Storage quota.

#### Step 1 Checkpoint

*   `node --experimental-strip-types --test tests/database.test.mjs` passes. (Remote staging dry-run `npm run supabase:push:staging:dry` runs during staging verification in `## Verification Plan`.)

### Step 2: Shared Utilities, Board Types, Sheet Domain, Plugins & Unit Tests

#### 4. `tsconfig.json` (Modify)

*   **Type / Scope**: TypeScript Project Configuration
*   **Proposed Changes**: Append `"src/features/sheets"` to `include` (`tsconfig.json:16-26`) so `npm run check` typechecks all Step 2 sheet modules immediately.

#### 5. `src/domain/types.ts` (Modify)

*   **Type / Scope**: TypeScript Shared Board Domain Types
*   **Proposed Changes**: Add `ruleSystem?: "generic" | "city_of_mist"` to `BoardSnapshot` (`src/domain/types.ts:89`), and add an optional third `hooks?: { onMemberEvent?: (member: { userId: string; name: string; role: Member["role"]; active: boolean }) => void; onRuleSystemChange?: (ruleSystem: "generic" | "city_of_mist") => void }` parameter to `BoardRepository.subscribe` (`src/domain/types.ts:129`) keeping `localRepository.ts` source-compatible.

#### 6. `src/lib/diagnosticsRegistry.ts` (Create)

*   **Type / Scope**: TypeScript Diagnostics Provider Registry
*   **Proposed Changes**: Export lightweight registration helpers (`registerSheetsDiagnostics`, `registerThemeDiagnostics`, `readRegisteredDiagnostics`) so `Board.tsx` publishes its `sheets` and `theme` (`worldId`, `renderStyle`) slices to `window.__veilboardDiagnostics` in `src/main.tsx` without coupling `main.tsx` to `SheetStore`.

#### 7. `src/data/signedUrlCache.ts` (Create)

*   **Type / Scope**: TypeScript Shared Data Utility
*   **Proposed Changes**: Extract TTL-aware (`900–1800s`) signed-URL cache supporting chunked `createSignedUrls(paths)` resolution (chunk size `50`), single-path `evict(path)` / `evictMany(paths)` invalidation, and cache hit/miss/error counters for diagnostics.

#### 8. `src/data/localBlobStore.ts` (Create)

*   **Type / Scope**: TypeScript Shared Browser Storage Utility
*   **Proposed Changes**: Extract IndexedDB blob store + `objectURL` cache/revocation helper parameterized by `(dbName, storeName)` so Demo audio keeps `"veilboard-local-audio"` v1 untouched while Demo portraits use `"veilboard-local-portraits"`. Replace silent `catch {}` blocks with typed errors (`storage_quota_exceeded`, `idb_unavailable`).

#### 9. `src/data/supabaseRepository.ts` (Modify)

*   **Type / Scope**: TypeScript Board Data Repository
*   **Proposed Changes**:
    *   Switch note media URL signing to `src/data/signedUrlCache.ts` and maintain an internal `noteMediaPaths = new Map<string, string[]>()` (populated on `load()`, `create()`, `save()`) so `remove(id)` (`src/data/supabaseRepository.ts:319`) calls `evictMany(...)` instead of `urlCache.clear()` (line 325).
    *   Update `subscribe()` (line 451) so `campaign_members` `UPDATE` calls `hooks?.onMemberEvent(payload.new)` instead of `onChange` (avoiding `get_veilboard()`), while `campaign_settings` `UPDATE` calls `hooks?.onRuleSystemChange` in addition to `onChange` (preserving `clock_config` and `music_config` sync).

#### 10. `src/data/localRepository.ts` (Modify)

*   **Type / Scope**: TypeScript Demo Board Repository
*   **Proposed Changes**: Delegate `"veilboard-local-audio"` IndexedDB reads/writes and `objectURL` lifecycle to `src/data/localBlobStore.ts` without changing the `"tracks"` object store schema, and return `ruleSystem: "generic"` in `load()`.

#### 11. `src/domain/boardStore.ts` (Modify)

*   **Type / Scope**: TypeScript Board State Store
*   **Proposed Changes**: Handle `onMemberEvent` by comparing `payload.new.active` and `payload.new.role` against `state.members`: patch `member.name` in place when the member exists with `active === true` and matching `role`; otherwise trigger `refresh()`. Store `ruleSystem` in `BoardSnapshot` and update it from `onRuleSystemChange`.

#### 12. `src/features/sheets/domain/types.ts` (Create)

*   **Type / Scope**: TypeScript Domain Contracts
*   **Proposed Changes**: Define frozen `SheetEnvelope`, `SheetKind`, `SheetVisibility`, `SheetRuleSystemId`, `SheetSecretOverlay`, `GenericAttributeItem` (with monotonic `v: number`), `ModulePatchOp` (`upsert_item`, `remove_item`, `delta_value`), RPC JSON envelope union types (`SheetRpcResult`), `SheetConflictSnapshot`, `SheetDiagnosticsEvent`, and `SheetRepository` interfaces.

#### 13. `src/features/sheets/domain/pluginRegistry.ts` (Create)

*   **Type / Scope**: TypeScript Plugin Registry
*   **Proposed Changes**: Define `SheetRulePluginCore` (`id`, `label`, `createDefaultModules`, `normalizeModules`, `composeRoll`) and `SheetRulePlugin` (extending core with React `CompactView`, `FullView`) using `.ts`-only imports so Node tests import `pluginRegistry.ts` directly. Implement plugin lookup, unknown-module passthrough, and `sheet_schema_coercion` read-only quarantine handling.

#### 14. `src/features/sheets/plugins/genericPluginCore.ts` (Create)

*   **Type / Scope**: TypeScript Pure Rule Logic (Generic Pilot)
*   **Proposed Changes**: Implement pure `"generic"` rule logic (`createDefaultModules`, `normalizeModules`, `composeRoll`, default `2d6+{value}` roll composition, `validateDiceNotation` check for custom formulas, and `sheet_schema_coercion` validation) using explicit `.ts` relative value imports so `node --experimental-strip-types --test` executes it directly.

#### 15. `src/features/sheets/plugins/genericPlugin.tsx` (Create)

*   **Type / Scope**: React / TypeScript Phase 1 Rule Plugin
*   **Proposed Changes**: Wrap `genericPluginCore.ts` with React `CompactView` and `FullView` components rendering `modules.generic_attributes` (`itemId`-keyed rows with `+`/`-` steppers emitting `delta_value`, inline name/value/formula editing emitting `upsert_item`/`remove_item`, and one-click roll triggers).

#### 16. `src/features/sheets/data/portraitImage.ts` (Create)

*   **Type / Scope**: TypeScript Client Media Utility
*   **Proposed Changes**:
    *   Implement `normalizePortraitImage(file)` scaling the longest edge to `<= 1024px` and encoding WebP via `OffscreenCanvas` across quality steps `0.86 -> 0.76 -> 0.66 -> 0.56`, then downscaling `768px -> 512px` if still `> 250 KB`.
    *   Fall back to `HTMLCanvasElement` + JPEG when `OffscreenCanvas` or WebP is unavailable (flattening animated GIFs to frame 1), and reject with `portrait_too_large` if the output still exceeds `1,572,864` bytes (1.5 MB).

#### 17. `src/features/sheets/data/supabaseSheetRepository.ts` (Create)

*   **Type / Scope**: TypeScript Multiplayer Sheet Repository
*   **Proposed Changes**:
    *   Implement `SheetRepository` over the 9 Supabase RPCs, handling `{ ok: false, status: 409, ... }` envelopes and routing all GM edits on `visibility = 'gm_only'` rows exclusively to `upsert_campaign_sheet_secret`.
    *   Manage `campaign-portraits` uploads, Storage `remove(paths)` cleanup for superseded/deleted/failed-commit objects, and `signedUrlCache` (`chunkSize = 50`).
    *   Subscribe to `sheets:${campaignId}` (`INSERT`/`UPDATE` filtered by `campaign_id`, `DELETE` matched against local `sheetsById`, `sheet_hidden` broadcast emit/eviction), with jittered exponential backoff (`1s * 2^attempt`, capped at `30s`, `±25%`), `300ms` debounced catch-up on `SUBSCRIBED`/`online`/`visibilitychange`, and a 100-entry diagnostic ring buffer.

#### 18. `src/features/sheets/data/localSheetRepository.ts` (Create)

*   **Type / Scope**: TypeScript Demo Sheet Repository
*   **Proposed Changes**: Implement offline Demo persistence under `veilboard:demo:sheets:${campaignId}` storing `{ schemaVersion: 1, ruleSystem, sheets }` with lazy seeding of deterministic fixture IDs (`demo-crew-${campaignId}`, `demo-pc-${campaignId}`, `demo-npc-${campaignId}`, `demo-danger-${campaignId}`), portrait blobs in `"veilboard-local-portraits"` via `localBlobStore.ts`, Demo role-preview filtering (`gm` / `player` / `observer`), and typed quota/IDB error propagation.

#### 19. `src/features/sheets/domain/sheetStore.ts` (Create)

*   **Type / Scope**: TypeScript Sheet Client Store
*   **Proposed Changes**: Coordinate active repository, sheet snapshot state, optimistic item-scoped mutations, unread-update dot, live `ruleSystem` updates from `BoardStore`, Realtime status/retry actions, and `getDiagnostics()`. On `409` conflict envelopes, rebase state to `latestSheet`/`latestItem`, hold the unsaved draft in a per-sheet conflict state (`Overwrite` / `Discard`), and increment the conflict counter.

#### 20. `src/domain/avoidance.ts` (Modify)

*   **Type / Scope**: TypeScript Tabletop Layout Solver
*   **Proposed Changes**: Generalize `computeAvoidanceOffsets(cards, zones, well)` (`src/domain/avoidance.ts:56`) to accept `NormalizedRect | readonly NormalizedRect[] | null` in tray-normalized `[-0.5..+0.5]` coordinates so the open drawer zone composes alongside any active floating menu zone.

#### 21. `tests/sheets.test.mjs` (Create)

*   **Type / Scope**: Node Unit Tests
*   **Proposed Changes**:
    *   Verify `pluginRegistry.ts` and `genericPluginCore.ts` roll composition (`2d6+N`, negative modifiers, invalid `diceFormula` rejection via `validateDiceNotation`), unknown `modules.city_of_mist` deep-equal JSON preservation across saves, and `sheet_schema_coercion` quarantine on malformed JSON or future `schema_version`.
    *   Verify `signedUrlCache` batch chunking (`50`/batch) and single-key `evict(path)`, `localBlobStore` typed `storage_quota_exceeded` / `idb_unavailable` errors, `LocalSheetRepository` lazy migration and role-preview filtering (`gm`/`player`/`observer`), `SheetStore` `409` rebase/overwrite/discard state, and multi-zone `computeAvoidanceOffsets` in `[-0.5..+0.5]`.

#### Step 2 Checkpoint

*   `npm run check && node --experimental-strip-types --test tests/sheets.test.mjs` passes.

### Step 3: Right-Side Drawer UI, Layout Arbiter & Dismiss Stack

#### 22. `src/ui/dismissStack.tsx` (Create)

*   **Type / Scope**: React / TypeScript Centralized `Escape` Coordinator
*   **Proposed Changes**: Implement `DismissStackProvider`, `useDismissStackEntry(id, priority, enabled, onDismiss)`, and `useHasDismissStackProvider()` with one bubble-phase `window` `keydown` listener dispatching `Escape` only to the highest-priority active entry (`1100..200` per Section 4).

#### 23. `src/features/sheets/ui/SheetDrawerShell.tsx` (Create)

*   **Type / Scope**: React UI Component
*   **Proposed Changes**:
    *   Implement the non-modal 3-detent right-edge drawer (`z-index: 135`; `parked` spine tab / `compact` ~280px / `full` ~420px capped at `min(420px, 85vw)` on `< 1040px`) with pointer/wheel propagation guards on `[data-sheet-drawer]` and `DismissStack` registrations at priorities `400` (inline popover / input blur) and `300` (detent collapse).
    *   Render role-scoped tabs (`player`, `gm`, `observer`), portrait upload/replace UI, bio/intro editor, GM `gm_only`/`revealed` toggle and PC owner reassignment, a GM-only room rule-system selector in the drawer header settings popover (`set_campaign_rule_system`), conflict/Realtime/storage/coercion banners, and the Demo role-preview switcher.

#### 24. `src/scene/NoteField.js` (Modify)

*   **Type / Scope**: JavaScript 3D Note Field Controller
*   **Proposed Changes**: Update `setAvoidanceZone(zones)` (line 366) to accept `NormalizedRect | NormalizedRect[] | null`, shallow-compare zone arrays before recomputing offsets, and preserve idle frame caching when zones are unchanged.

#### 25. `src/scene/CounterScene.js` (Modify)

*   **Type / Scope**: JavaScript 3D Scene Runtime
*   **Proposed Changes**: Forward `NormalizedRect | NormalizedRect[] | null` through `setAvoidanceZone(zones)` (line 833). (Step 4/5 theme and `this.ctx.post` updates are listed under Step 4 and Step 5 Cross-Step Updates.)

#### 26. `src/ui/TacticalMapView.tsx` (Modify)

*   **Type / Scope**: React Tactical Map View
*   **Proposed Changes**: Guard keyboard handlers (line 580) by inspecting both `e.target` and `document.activeElement` for `/INPUT|TEXTAREA|SELECT/`, `isContentEditable`, and `.closest("[data-sheet-drawer]")`; accept right-dock arbiter props (`onRightPanelsWidthChange`, `onFocusRightPanel`, `collapseMapRightPanelsToken`) reporting `.tmap-inspector` (`276px`) / `.tmap-clue-rail` (`268px`) widths for `>= 760px` canvas arbitration; register `TacticalMapView` `Escape` unwind (priority `200`, preserving `projectionPeek -> onClose()`) with `dismissStack.tsx`.

#### 27. `src/features/map/MapCanvasEngine.ts` (Modify)

*   **Type / Scope**: TypeScript Tactical Map 2D Canvas Engine
*   **Proposed Changes**: Update `onKeyDown` (`src/features/map/MapCanvasEngine.ts:963`) to inspect both `e.target` and `document.activeElement` for `/INPUT|TEXTAREA|SELECT/`, `isContentEditable`, and `.closest("[data-sheet-drawer]")` so `Space` pan and `R` `fitToScreen` do not fire while typing inside the Sheet Drawer.

#### 28. `src/ui/Inspector.tsx` (Modify)

*   **Type / Scope**: React Note Inspector
*   **Proposed Changes**: Register `Inspector` lightbox `Escape` (line 257) at priority `1100` and expanded-editor `Escape` (line 243) at priority `1020` in `dismissStack.tsx` (outranking its host `<PaperDialog>` at `900`), and notify the Right-Edge Layout Arbiter when open.

#### 29. `src/ui/PaperDialog.tsx` (Modify)

*   **Type / Scope**: React Modal Dialog Wrapper
*   **Proposed Changes**: Route `Escape` dismissal (line 72) at priority `900` through `dismissStack.tsx` when inside `DismissStackProvider`, while preserving its standalone `window` `Escape` listener fallback when mounted outside `Board` (e.g., `src/ui/StagingAccessCodeDialog.tsx:137`).

#### 30. `src/ui/TrayOverlay.tsx` (Modify)

*   **Type / Scope**: React Floating Tray Menu Wrapper
*   **Proposed Changes**: Route `Escape` dismissal (line 104) through `dismissStack.tsx` using optional `dismissPriority` defaulting to `menu === "reader" ? 1000 : 800`, so `NoteReaderOverlay`'s `handleOverlayClose` unwinds reader lightboxes before closing without a duplicate `Board.tsx` registration.

#### 31. `src/ui/ArchiveDrawer.tsx` (Modify)

*   **Type / Scope**: React Archive Drawer
*   **Proposed Changes**: Route `Escape` dismissal (line 128) at priority `700` through `dismissStack.tsx`. (Step 4 `isTerminalMode` replacement is listed under Step 4 Cross-Step Updates.)

#### 32. `src/ui/NotionNoteEditor.tsx` (Modify)

*   **Type / Scope**: React Rich Note Editor
*   **Proposed Changes**: Register inline slash/link popover `Escape` handling (line 337) at priority `1050` in `dismissStack.tsx` (outranking its host `<PaperDialog>` at `900` and `Inspector` expanded editor at `1020`).

#### 33. `src/features/terminal-os/TerminalDesktop.tsx` (Modify)

*   **Type / Scope**: React Retro Terminal 2D Shell
*   **Proposed Changes**: Reserve right workspace padding via `var(--right-rail-inset)` when the Character Sheet Drawer is expanded; register both the clock menu `Escape` handler (line 380) and focused DOS console `Escape` (line 976) at priority `500` in `dismissStack.tsx` so clearing the command input does not collapse the Sheet Drawer.

#### 34. `src/ui/FallbackBoard2D.tsx` (Modify)

*   **Type / Scope**: React Non-WebGPU 2D Fallback Board
*   **Proposed Changes**: Widen `avoidZone` (`src/ui/FallbackBoard2D.tsx:70`) to `NormalizedRect | readonly NormalizedRect[] | null`, respect `--right-rail-inset` workspace padding, and add optional `renderStyle?: "default" | "noir_comic"` prop. (Step 5 forwards `{ renderStyle }` into `renderNotePreviewDataUrl`.)

#### 35. `src/ui/styles.css` (Modify)

*   **Type / Scope**: Global Stylesheet
*   **Proposed Changes**: Add `SheetDrawerShell` (`z-index: 135`) detent/responsive layout rules (`--right-rail-inset`, `< 1040px` overlay cap) and `.tmap-*` right-edge offset shifts. (Step 5 adds `:root[data-surface-style="noir_comic"]` styles.)

#### 36. `src/ui/Board.tsx` (Modify)

*   **Type / Scope**: React Top-Level Room Shell
*   **Proposed Changes**:
    *   Wrap the room shell in `DismissStackProvider`, register `linkStart`/`quickEdge` (`500`, line 1022), mount `SheetStore` + `SheetDrawerShell` outside `activeModal` (line 993), register `sheets` / `theme` slices in `diagnosticsRegistry.ts`, push `BoardStore`'s `state.ruleSystem` to `SheetStore` only when `state.ruleSystem !== undefined`, and publish `--right-rail-inset`.
    *   Project open drawer DOM bounds through `indentRect` (or viewport width when `indentRect === null`) into `[-0.5..+0.5]` tray coordinates and pass composed `NormalizedRect[]` to `scene.setAvoidanceZone` and `FallbackBoard2D`.
    *   Implement the `>= 760px` Right-Edge Layout Arbiter (`collapseMapRightPanelsToken` monotonic counter; `< 1040px` overlay cap).
    *   Extend `roll(notation, label = "", noteId?, fromCorner = false, options?: { closeOverlay?: boolean })` (line 462).

#### Step 3 Checkpoint

*   `npm run check && npm test && npm run build` passes (Track 1 is independently shippable here).

### Step 4: Surface Descriptor Refactor & Theme Unit Tests

*   **Cross-Step Updates (existing files from Step 3)**:
    *   `src/ui/Board.tsx` (#36): replace all 45 `isTerminalMode` branches with surface descriptor `shellKind === "terminal2d"` and `copy.*` lookups, and pass `renderStyle` into `FallbackBoard2D`.
    *   `src/ui/ArchiveDrawer.tsx` (#31): replace all 4 `isTerminalMode` branches with `shellKind` / `copy` lookups.
    *   `src/scene/CounterScene.js` (#25): replace `setTerminalOsMode` binary checks with `shellKind` / `renderStyle` descriptors.

#### 37. `src/scene/surfacePresets.js` (Modify)

*   **Type / Scope**: JavaScript Surface Presets & CSS Token Resolver
*   **Proposed Changes**:
    *   Add declarative descriptor fields (`worldId`, `shellKind`, `renderStyle`, `defaultLightingPresetId`, `copy`) to preset groups.
    *   Add `SURFACE_MATERIALS` entries (`noir_ink_frame`, `noir_neon_frame`, `mist_ink_paper`, `neon_rain_slate`), procedural cases in `renderProceduralCanvases()`, `NOIR_COMIC_THEME_PRESETS` (`mist_alley_ink`, `neon_rain_noir`, defaulting to `"golden_hour"`), and `NOIR_FRAME_MATERIAL_IDS` / `NOIR_TRAY_MATERIAL_IDS`.
    *   Migrate persistence to `veilboard:surface:world:<worldId>:<campaignId>` with legacy fallback while keeping backward-compatible export shims (`isTerminalSurfaceTheme`, `loadSavedPhysicalTheme`, `loadSavedTerminalTheme`, `loadSavedViewMode`) required by `tests/terminalOs.test.mjs:188,626`.
    *   Return `worldId`, `shellKind`, and `renderStyle` from both `resolveTrayInk()` branches (including dim-lighting early return at line 1179), and update `applyTrayInkTokens()` (line 1219) to write `root.dataset.surfaceStyle` and the four `--sheet-accent-*` tokens.

#### 38. `src/ui/SurfaceThemeDrawer.tsx` (Modify)

*   **Type / Scope**: React Theme & Lighting Picker
*   **Proposed Changes**: Upgrade the 2-way world switcher (line 231) to 3 worlds (`物理桌面` ["Physical Tabletop"] / `复古终端` ["Retro Terminal"] / `迷雾黑漫` ["Noir-Comic"]) backed by `surfacePresets.js` descriptors (`NOIR_FRAME_MATERIAL_IDS` / `NOIR_TRAY_MATERIAL_IDS` for Noir-Comic `frameOptions`/`trayOptions`); auto-apply `"golden_hour"` lighting when entering Noir-Comic unless the user set custom lighting.

#### 39. `src/ui/EdgeDialog.tsx` (Modify)

*   **Type / Scope**: React Edge Label Dialog
*   **Proposed Changes**: Replace all 6 `isTerminalMode` conditionals with surface descriptor `shellKind` and `copy.edgeNoun` lookups.

#### 40. `src/ui/ClueSearchOverlay.tsx` (Modify)

*   **Type / Scope**: React Clue Search Overlay
*   **Proposed Changes**: Replace all 9 `isTerminalMode` conditionals with surface descriptor `shellKind` and `copy` lookups.

#### 41. `tests/noirTheme.test.mjs` (Create)

*   **Type / Scope**: Node Unit Tests
*   **Proposed Changes**:
    *   Verify 3-world `surfacePresets.js` descriptors (`worldId`, `shellKind`, `renderStyle`, `"golden_hour"` default lighting, dim-lighting `resolveTrayInk()` early return) and legacy `localStorage` fallback migration + compatibility export shims.
    *   Verify `applyTrayInkTokens` writes `data-surface-style` and exact `--sheet-accent-*` values across Physical Light/Dark, Terminal, and Noir-Comic. (Step 5 appends `NoteCard`/`RopeLinkLayer` cache invalidation and `comicPostWgsl.js` WGSL assertions.)

#### Step 4 Checkpoint

*   `npm run check && node --experimental-strip-types --test tests/noirTheme.test.mjs tests/terminalOs.test.mjs` passes.

### Step 5: Noir-Comic 3D/2D Pipeline, Diagnostics & Browser E2E

*   **Cross-Step Updates (existing files from Steps 3–4)**:
    *   `src/scene/CounterScene.js` (#25): call `this.ctx.post?.setRenderStyle?.(resolved.renderStyle)` in `setSurfaceTheme` (line 648), include `resolved.renderStyle` in `nextKey` (line 651), and expose `surfaceVersion` + `compositeMode` inside `diagnostics()`.
    *   `src/ui/FallbackBoard2D.tsx` (#34): forward `{ renderStyle }` into `renderNotePreviewDataUrl`.
    *   `src/ui/styles.css` (#35): add `:root[data-surface-style="noir_comic"]` CSS halftone background, inked borders, hard offset drop shadows, and `--sheet-accent-*` defaults.
    *   `tests/noirTheme.test.mjs` (#41): append `NoteCard`/`RopeLinkLayer` `renderStyle` cache key invalidation and `comicPostWgsl.js` WGSL output (`samples === 1` vs. `samples === 4`) assertions.

#### 42. `src/scene/Counter.js` (Modify)

*   **Type / Scope**: JavaScript 3D Tabletop Controller
*   **Proposed Changes**: Include `resolved.renderStyle` consistently in `setSurfaceTheme` `nextKey`/`desiredKey` (lines 144–145) and `this.appliedThemeKey` (lines 303, 312), and include `surfaceInk.renderStyle` in `setLightingState` diffing (line 104) so switching between Physical and Noir-Comic rebuilds tray materials and refreshes `NoteField` / `RopeLinkLayer`.

#### 43. `src/features/polaroids/noteTexture.js` (Modify)

*   **Type / Scope**: JavaScript 2D Canvas Card Texture Renderer
*   **Proposed Changes**:
    *   Update `createNoteTexture` (line 1835) and `renderNotePreviewDataUrl(note, image = null, options = {})` (line 1854, forwarding `options`) to dispatch on `options.renderStyle === "noir_comic"`.
    *   Render black ink panel borders, hard offset graphic shadows, halftone header bands, comic spot accents for all 5 `CardStyle` values + 2 `CapabilityType` overlays (`secret`, `event_clock`), and Rec. 709 S-curve `#161a24 -> #e8e4d8` duotone grading on the card's photo sub-rect.

#### 44. `src/scene/NoteCard.js` (Modify)

*   **Type / Scope**: JavaScript 3D Note Card Mesh
*   **Proposed Changes**: Switch to matte paper PBR (`roughness = 0.92`, `clearcoat = 0.0`, `roughnessMap = null`, `envMapIntensity = 0.7`) under `renderStyle === "noir_comic"` in both initial material setup (lines 136–159) and async `image.onload` (lines 170–176), and include `renderStyle` in `this.textureKey` so cards re-render on theme switch.

#### 45. `src/scene/RopeLinkLayer.js` (Modify)

*   **Type / Scope**: JavaScript 3D Red-String / Link Layer
*   **Proposed Changes**: Include `this.ctx.surfaceInk?.renderStyle` in `tagKey` (lines 327, 443, 970) and restyle `ClueLineTag.draw()` (line 206) with black ink borders and newsprint/amber pill styling when `renderStyle === "noir_comic"`.

#### 46. `src/engine/renderer.js` (Modify)

*   **Type / Scope**: JavaScript WebGPU Core Renderer
*   **Proposed Changes**: Enable `GPUTextureUsage.TEXTURE_BINDING` alongside `RENDER_ATTACHMENT` on multisampled depth targets (`target.samples > 1`) in `ensureTarget` (line 816) so `beauty.depthTexture` can be bound for depth-ink edge detection.

#### 47. `src/scene/comicPostWgsl.js` (Create)

*   **Type / Scope**: JavaScript / WGSL Shared Post-Processing Module
*   **Proposed Changes**: Export shared WGSL functions for hyperbolic depth linearization (`cameraPlanes: vec2f`), cel-luminance banding (`comicParams.x = 4.0`), 45°-rotated screen-space Ben-Day halftone (`comicParams.y = 5.0`), 4-tap Roberts cross clamped depth-ink outlines (`comicParams.z = 0.035`, `comicParams.w = 0.85`), and a no-outline cel+halftone helper for `DUST`, generating valid depth reads for `texture_depth_2d` (`samples === 1`) and `texture_depth_multisampled_2d` (`samples > 1`, sample 0).

#### 48. `src/scene/post.js` (Modify)

*   **Type / Scope**: JavaScript WebGPU Scene Post-Processor
*   **Proposed Changes**:
    *   Extend `COMPOSITE_LAYOUT` (line 33) with `comicParams: vec4f` and `cameraPlanes: vec2f`, and append `renderStyle` to `staticDrawInputs` (line 128).
    *   Specialize `compositeFragment(glow, mask, blur, renderStyle, samples)` (line 47) so `"default"` keys never bind `beauty.depthTexture`, while `:noir_comic:ms0|1` keys bind `beauty.depthTexture` and invoke `comicPostWgsl.js`.
    *   Expose `setRenderStyle(style)`, pass `renderStyle` into `AmbientPresent.render(...)`, and expose `getDiagnostics()` returning `{ compositeMode: this.renderStyle }`.

#### 49. `src/scene/ambientPresent.js` (Modify)

*   **Type / Scope**: JavaScript WebGPU Idle/Dust Frame Presenter
*   **Proposed Changes**: Extend `LAYOUT` (line 6) with `comicParams: vec4f` and `cameraPlanes: vec2f`; specialize program keys (`ambient-present:noir_comic`, `ambient-dust:noir_comic`) using existing `@binding(5) sceneDepth: texture_depth_2d`; apply full cel + halftone + Roberts depth-ink in `FULLSCREEN` and cel + halftone delta (no depth-ink) in `DUST`; accept `renderStyle` in `render(...)`.

#### 50. `src/main.tsx` (Modify)

*   **Type / Scope**: Application Entrypoint
*   **Proposed Changes**: Hoist `window.__veilboardDiagnostics` out of the WebGPU `start()` init block (lines 104–128) into a top-level aggregator combining `live?.diagnostics()` with `readRegisteredDiagnostics()` (`src/lib/diagnosticsRegistry.ts`), returning `{ ...(sceneDiag ?? {}), scene: sceneDiag ?? null, sheets, theme }` in both WebGPU 3D and `FallbackBoard2D`.

#### 51. `scripts/profile-renderer.mjs` (Modify)

*   **Type / Scope**: Renderer Benchmark Script
*   **Proposed Changes**: Guard line 153 against pre-init `scene: null` (`(window.__veilboardDiagnostics?.()?.scene?.cards?.length ?? 0) >= 4`).

#### 52. `scripts/verify-browser.mjs` (Modify)

*   **Type / Scope**: Playwright End-to-End Browser Verification
*   **Proposed Changes**:
    *   Update lines 154 and 162 to wait for and assert WebGPU scene readiness via `Boolean(window.__veilboardDiagnostics?.()?.scene)` (since `window.__veilboardDiagnostics` is defined in fallback mode).
    *   Add headless checks for 1280×720 and 1440×900 right-drawer detents, Physical/Terminal/Noir-Comic switching (`data-surface-style="noir_comic"` and `theme` diagnostics), and `?fallback=1` `FallbackBoard2D` CSS halftone parity.
    *   Add headless checks for `TacticalMapView` `>= 760px` right-dock arbitration, `Space`/`R`/`contentEditable` hotkey safety inside `[data-sheet-drawer]`, nested `Escape` unwind order (`Inspector` lightbox -> slash popover -> expanded editor -> `PaperDialog` -> Terminal DOS input -> drawer popover -> drawer detent -> map), and Demo 10-portrait IndexedDB reload persistence.

#### Step 5 Checkpoint

*   `npm run check && npm test && npm run build && npm run check:browser` passes (Track 2 is independently shippable here).

--------------------------------------------------------------------------------

## Verification Plan

*   **Typecheck & Production Build**: `npm run check` (`tsc --noEmit`) and `npm run build` (`npm run check && node scripts/build.mjs`) pass with zero TypeScript or bundler errors.
*   **Unit & PGlite Database Suite**: `npm test` (`node --experimental-strip-types --test tests/*.test.mjs`) passes all existing tests plus new `tests/database.test.mjs`, `tests/sheets.test.mjs`, and `tests/noirTheme.test.mjs` cases.
*   **Staging Migration Dry-Run & Cloud RLS Smoke Test** *(requires staging credentials)*: `npm run supabase:push:staging:dry` succeeds, followed by staging push and executing `supabase/tests/character_sheets_smoke.sql` before enabling the Track 1 frontend.
*   **Browser E2E Verification**: `npm run check:browser` (`node scripts/verify-browser.mjs`) passes on WebGPU and `?fallback=1` modes at both 1280×720 and 1440×900.
*   **Phase 1 -> Phase 2 Exit Criteria (Release Gates)**:
    1.  **4-Role Security & Secret Isolation**: `player`, `observer`, and `anon` receive zero `gm_only` rows, zero `gm_only` Realtime payloads, and HTTP 403 on `gm_only` portrait paths; `observer` receives HTTP 403 on both `campaign-portraits` and `campaign-media` uploads; `revealed -> gm_only` evicts cached non-GM state via `sheet_hidden`.
    2.  **6-Client Concurrent Crew Card Stress Test**: Verified in two layers — (a) CI deterministic 6-actor interleaved transaction test in `tests/database.test.mjs` (PGlite) and (b) pre-release staging stress run executing 6 concurrent authenticated `Promise.all` Supabase client sessions editing disjoint Crew Card attributes and clicking `delta_value` steppers — confirming zero lost updates and zero `get_veilboard` full-board reloads.
    3.  **Demo 10-Portrait Reload Durability**: Uploading 10 high-resolution portraits (`> 15 MB` raw total) in `?demo=1` completes without `QuotaExceededError`, persists across page reload via `"veilboard-local-portraits"`, and surfaces a visible warning banner when storage is forcibly unavailable.
    4.  **Multi-Theme Layout & Input Hygiene**: Right-side drawer passes 1280×720 and 1440×900 overlap, `contentEditable` hotkey, and deterministic `Escape` Dismiss Stack checks across Physical 3D, Terminal, Noir-Comic (WebGPU + `FallbackBoard2D`), and `TacticalMapView`.
    5.  **Phase 2 Schema Round-Trip Preservation**: Saving a Phase 1 sheet carrying synthetic `modules.city_of_mist` JSON preserves the unknown module structure and values (deep-equal JSON) across read/write round-trips.

--------------------------------------------------------------------------------

*Drafted with EGM*
    *   In `src/scene/NoteCard.js:136-159` and the async `image.onload` handler (`src/scene/NoteCard.js:170-176`), branch on `renderStyle === "noir_comic"` to apply matte paper PBR parameters (`roughness = 0.92`, `clearcoat = 0.0`, `roughnessMap = null`, `envMapIntensity = 0.7`) so photo cards do not revert to glossy PBR after image load. Include `renderStyle` in both `NoteCard` `textureKey` and `RopeLinkLayer` `tagKey` (`src/scene/RopeLinkLayer.js:327,443,970`), and restyle `ClueLineTag.draw()` (`src/scene/RopeLinkLayer.js:206`) with inked borders under `noir_comic`.
*   **Backward-Compatible Diagnostics Aggregator (`window.__veilboardDiagnostics`)**: Add a shared `src/lib/diagnosticsRegistry.ts` module where `Board.tsx` registers its `sheets` and `theme` slice providers (`worldId`, `renderStyle`) and `src/main.tsx` hoists `window.__veilboardDiagnostics` out of the WebGPU `start()` init block (`src/main.tsx:104-128`) to return `{ ...(sceneDiag ?? {}), scene: sceneDiag ?? null, sheets, theme }`. Spreading `sceneDiag` at top level preserves flat `.cards`, `.ropes`, `.surface.presetId`, and `.render.blur` reads (with pre-init null guards added to `scripts/verify-browser.mjs:154,162` and `scripts/profile-renderer.mjs:153`), while exposing `sheets` (channel status, last sync timestamp, conflict count, portrait URL cache hits/errors, schema coercion count) and `theme` (`worldId`, `renderStyle`, `surfaceVersion`, `compositeMode`) in both WebGPU 3D and `FallbackBoard2D` modes.
