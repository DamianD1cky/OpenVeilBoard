# OpenVeilBoard

English · [简体中文](./README.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12-339933.svg)](https://nodejs.org/)
[![WebGPU](https://img.shields.io/badge/Renderer-Custom%20WebGPU-orange.svg)](#architecture)
[![React 19](https://img.shields.io/badge/UI-React%2019-61dafb.svg)](https://react.dev/)
[![Supabase](https://img.shields.io/badge/Backend-Supabase-3ecf8e.svg)](https://supabase.com/)

**One room. One tactile tabletop.**

OpenVeilBoard is a multiplayer 3D physical clue board designed for tabletop RPGs (TRPGs), mystery investigations, and collaborative storytelling. Powered by a **custom WebGPU engine with zero Three.js dependency**, it renders a tactile recessed table, spring-rigged paper cards, physical clue strings, 3D polyhedral dice, and dynamic lighting — with automatic fallback to a feature-equivalent 2D board on browsers without WebGPU.

---

## Showcase Video

[![Watch OpenVeilBoard Full-Feature Showcase](./promo/promo-cover.jpg)](https://github.com/DamianD1cky/OpenVeilBoard/blob/main/promo/open-veilboard-full-promo.mp4)

[Watch on GitHub](https://github.com/DamianD1cky/OpenVeilBoard/blob/main/promo/open-veilboard-full-promo.mp4) · [Download 1080p MP4 (30fps · 01:39)](https://raw.githubusercontent.com/DamianD1cky/OpenVeilBoard/main/promo/open-veilboard-full-promo.mp4)

---

## Highlights

### Tactile Tabletop & Dynamic Lighting (Custom WebGPU Engine)
- **Customizable Surface Materials**: 5 curated theme presets (*Victorian Club*, *Darkroom Plaster*, *Aged Brass & Leather*, *Forensic Lab*, *Obsidian Castle*) and 10 procedural PBR materials freely mixable between the **outer frame** and **recessed tray**, with automatic ink-contrast adaptation for stamped UI overlays.
- **Real-Time Lighting & Gobo Projections**: 6 lighting presets (*Afternoon Flora*, *Desk Lamp*, *Moonlit Mist*, *Rainy Skylight*, *Golden Hour Blinds*, *Forensic*), interactive azimuth/elevation dome compass, color temperature (2700K–8200K), brightness/contrast controls, 5 switchable gobo patterns (*flora*, *blinds*, *window*, *lamp*, *none*), plus drifting dust motes and cloud shadows.
- **Automatic 2D Fallback**: Seamlessly falls back to a 2D board backed by the exact same store when WebGPU is unavailable (or force it via `/?fallback=1`).

### Paper Cards, Rich Editing & Clue Network
- **Four Physical Card Styles**: `polaroid`, `note`, `dossier`, and `urgent`, featuring frame-rate-independent spring-bone wiggle physics, hover lift, print-drop entrance animations, and multi-image media attachments.
- **WYSIWYG Editor & Focus Reader**: Notion-style Tiptap Markdown editor with live rich-text rendering directly on 3D card surfaces, plus an in-place camera-focus reader overlay and bounded tabletop pan/zoom.
- **WGSL Paper Burn Shader**: Scorched and active-burning paper effects with physical ember recoil on attached strings.
- **Physical Clue Strings**: Click-pin linking with 8 semantic relationship presets and 4 cord styles (`rope`, `twine`, `gold`, `muted`), directional indicators, and automatic sleep optimization when idle.
- **3D Physical Archive**: Archived notes automatically detach connected strings and rest as neatly arranged 3D cards on the tabletop, searchable and restorable to open space.

### TRPG Tools: Physical Dice, Event Clocks & Secret Seals
- **3D Physics Dice with Server Authority**: Powered by `cannon-es` with procedural geometry for 7 polyhedral dice (`d4`, `d6`, `d8`, `d10`, `d12`, `d20`, `d100`) plus Fate dice (`dF`) and full RPG Dice Roller notation (keep high/low, reroll, exploding, etc.). In multiplayer rooms, outcomes are computed server-side via a Supabase Edge Function using cryptographic randomness so every player sees the exact same final die faces. Pin any roll directly onto the board as a macro close-up Polaroid card.
- **Modular Card Capabilities**:
  - **Event Clocks**: Attach multiple progress clocks per note, step them directly with `- / +` controls on the card, or project them onto the 3D tabletop floor.
  - **Dice Actions**: Bind a roll formula directly to a note and roll from the 3D card surface in one click.
  - **Secret Seals**: Restrict visibility to all members, GM only, or selected players; sensitive fields and media are isolated in private database tables with RLS while unauthorized viewers only see a sealed placeholder.
- **Tabletop Campaign Clock**: Stamped campaign calendar, stopwatch, and countdown timer directly on the table surface.

### Multiplayer & Access Control
- Built on Supabase Auth, PostgreSQL RPCs, and Realtime subscriptions with **GM / Player / Observer** roles, invite codes, GM approval workflow, and object-level optimistic concurrency conflict detection.

---

## Quick Start

### Prerequisites
- **Node.js** `>= 22.12` (see `.nvmrc`)
- A modern browser (Chrome / Edge with WebGPU recommended for the full 3D tabletop; other browsers automatically use the 2D fallback)

### 1. Run Locally in Demo Mode (Zero Backend)

Try the full 3D tabletop, lighting/surface editor, rich cards, physical strings, and dice without setting up any backend or account:

```bash
git clone https://github.com/DamianD1cky/OpenVeilBoard.git
cd OpenVeilBoard
npm ci
npm run dev
```

Open one of the following URLs:

| Mode | URL | Description |
|---|---|---|
| Local Demo (Recommended) | `http://127.0.0.1:5188/?demo=1` | No Supabase required; data persists in browser `localStorage` |
| Forced 2D Fallback Demo | `http://127.0.0.1:5188/?demo=1&fallback=1` | Preview the 2D fallback tabletop |
| Full Multiplayer | `http://127.0.0.1:5188/` | Uses Supabase settings from `.env.local` for auth & realtime sync |

> Demo mode never creates cloud accounts and does not bypass server-side authentication or room permissions.

### 2. Connect a Supabase Backend (Multiplayer)

1. Copy the environment template and configure your Supabase project:

```bash
cp .env.example .env.local
```

```dotenv
VITE_BACKEND=supabase
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<your-supabase-anon-or-publishable-key>
VITE_GM_ACCOUNT_DOMAIN=gm.local
```

2. Apply SQL migrations from `supabase/migrations/`:
   - For a fresh project, run `npx supabase db push`.
   - For incremental upgrades on an existing schema, use the guarded migration helper:
     ```bash
     npm run supabase:push:dry
     npm run supabase:push
     ```
3. Deploy the Edge Functions (`supabase/functions/roll-dice`, etc.) and configure `DICE_ALLOWED_ORIGINS` as needed.
4. During local development, Vite proxies `/api/veilboard/dice` to `/functions/v1/roll-dice` on your Supabase project while forwarding the signed-in user's JWT.

---

## Architecture

| Layer | Entry / Path | Responsibility |
|---|---|---|
| Custom WebGPU Engine | `src/engine/` | Renderer, scene graph, math, geometry, PMREM environment maps, WGSL pipelines, post-processing |
| Physical Tabletop Scene | `src/scene/CounterScene.js` | PBR surface & lighting presets, gobos, bone-rigged paper cards, clue strings, 3D archive, surface clocks, Cannon dice |
| Domain Core | `src/domain/boardStore.ts` | Optimistic writes, sequential saves, conflict detection, capability registry, edge relation presets, archive logic |
| Data Adapters | `src/data/` | Supabase RPC/Realtime repository and drop-in `localRepository.ts` for demo mode |
| Feature Modules | `src/features/` | Auth & room access, dice notation & procedural hulls, card textures/burn/wiggle, rope solver, campaign clock, audio |
| React UI Overlay | `src/ui/` | Stamped login & lobby, Tiptap inspector editor, focus reader overlay, surface/lighting drawer, archive & 2D fallback |
| Backend & Migrations | `supabase/` | PostgreSQL schema, Row Level Security (RLS), RPCs, and Deno Edge Functions |

---

## Scripts & Verification

```bash
npm run dev            # Start local dev server (127.0.0.1:5188)
npm run check          # TypeScript type check (tsc --noEmit)
npm test               # Run domain, lighting preset, and database security unit tests
npm run build          # Type check + production build
npm run preview        # Preview production build
npm run check:browser  # Run headless Chrome end-to-end verification
```

`npm run check:browser` supports `CHROME_PATH`, `BASE_URL`, and `OUTPUT_DIR` (defaults to the OS temp directory).

---

## Deployment

A `vercel.json` configuration is included for deploying the SPA on **Vercel** or any static host:
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Environment Variables**: Configure the `VITE_*` variables from `.env.example`, and ensure production `/api/veilboard/dice` requests route to your deployed Supabase `roll-dice` Edge Function.

---

## Security & Privacy

- **Secret Note Isolation**: Restricted notes store sensitive content and media references in private database tables protected by RLS; public tables and Realtime events expose only sealed placeholders.
- **Server-Authoritative Dice**: Notation validation, cryptographic RNG (`crypto.getRandomValues`), rate limiting, and blind-roll redaction are enforced inside the Supabase Edge Function and database RPCs.
- **Secret Scanning**: Automated Gitleaks scans run via `.github/workflows/secret-scan.yml` and local `.githooks/`.

See [SECURITY.md](./SECURITY.md) for vulnerability reporting instructions.

---

## Contributing

Issues and Pull Requests are welcome! Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before submitting changes and make sure `npm run check`, `npm test`, and `npm run build` pass locally.

---

## License & Attribution

- First-party source code is licensed under the [MIT License](./LICENSE).
- Please see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for third-party libraries, vendored runtimes (GSAP, Howler.js), and upstream visual/audio attributions. This project's MIT license does not replace the original licenses of upstream third-party assets or libraries.
