# OpenVeilBoard Step 2: Living Map Craft Skill & Coordinate-Safe Schema (`v1.1`)

## Problem Statement

Step 1 introduced the 2D non-destructive Living Map layer (`src/features/map/livingLayer.ts`, `src/features/map/MapCanvasEngine.ts`, `src/ui/TacticalMapView.tsx`) along with a browser-side pixel heuristic (`analyzeMapImageForLiving`) and `.ovb-living.json` import/export (`openveilboard.living-map.v1`).

Two concrete gaps prevent users from turning arbitrary imported 2D tabletop maps into atmospheric, accurate living scenes:

1. **Pixel heuristics cannot understand tabletop semantics.** `analyzeMapImageForLiving` only thresholds blue pixels into axis-aligned bounding-box water rectangles (`waterZones`) and picks warm-colored spots as lights (`lights`). It cannot distinguish a blue tiled floor from a river, trace an irregular coastline polygon, identify wall torches vs. wooden tables, infer patrol routes along corridors, or read adventure notes.
2. **Absolute pixel coordinates break cross-resolution and AI authoring.** `MapLivingLayer` currently stores `lights`, `waterZones`, and `walkers` in absolute image pixels (`0..width`, `0..height`). Vision models resize input images internally and struggle to output exact pixel coordinates for a 4096×3072 map, and any user who imports a compressed/resized variant of the same map gets misaligned lights and water polygons.

## Goals & Non-Goals

### Goals

- **G1 — Clean-Room MIT Skill (`openveilboard-map-craft`)**: Provide a standalone, MIT-licensed Codex/Agent skill inside this repository (`skills/openveilboard-map-craft/`) that accepts any 2D tabletop map image (plus optional GM adventure notes), inspects it with a coordinate-grid helper, and produces a validated `.ovb-living.json` ready to import into OpenVeilBoard.
- **G2 — Normalized-Coordinate Interop (`openveilboard.living-map.v1` compatible)**: Extend `.ovb-living.json` parsing/exporting in `src/features/map/livingLayer.ts` to accept normalized `[0..1]` coordinates (`coordSpace: "normalized" | "pixel"`) and map them cleanly to the active `MapScene`'s `width` and `height` at import time, while remaining 100% backward-compatible with existing pixel-coordinate `.ovb-living.json` files.
- **G3 — Deterministic Coordinate Calibration & Validation Script**: Bundle a zero-dependency Node script inside the skill that overlays a labeled 10×10 normalized ruler grid (`0.0..1.0`) onto a downscaled working copy of the user's map for accurate visual reading, and validates the generated JSON against OpenVeilBoard's exact schema bounds before delivering it.
- **G4 — Low-Friction Import & Quick-Tune UX in OpenVeilBoard**: Allow pasting JSON directly or uploading `.ovb-living.json` in **「活地图工坊」** (`src/ui/TacticalMapView.tsx`), plus interactive editing of light radius/color and polygon water zones so GMs can fine-tune AI output in seconds.

### Non-Goals

- **No in-browser LLM API keys or backend proxy**: OpenVeilBoard remains a static/local-first VTT client; AI authoring runs via the user's local coding/vision agent skill (or copy-paste prompt), not by bundling paid inference SDKs into the browser app.
- **No 3D mesh reconstruction or image-to-image repainting**: The original 2D map artwork is never destructively modified; all enhancements remain non-destructive `MapLivingLayer` vector/shader overlays.
- **No automatic Fog-of-War wall tracing in Step 2**: Wall/LOS occlusion polygons are deferred to a later iteration to keep the schema and editor focused.
- **Zero code or assets from external noncommercial skills**: All skill instructions, scripts, and presets remain 100% clean-room MIT.

## Proposed Architecture

### 1. Schema Extension (`src/features/map/livingLayer.ts` & `src/features/map/types.ts`)

Keep runtime `MapLivingLayer` in world pixels so `MapCanvasEngine` rendering performance and hit-testing remain unchanged, while adding an explicit interchange field on the serialized JSON envelope:

```ts
export interface LivingLayerJsonEnvelope extends Partial<MapLivingLayer> {
  schema: "openveilboard.living-map.v1";
  coordSpace?: "pixel" | "normalized";
  sourceSize?: { width: number; height: number };
  recommendedPins?: Array<{
    x: number;
    y: number;
    label: string;
    note?: string;
    color?: string;
  }>;
}
```

- `parseLivingLayerJson(raw: string, targetSize?: { width: number; height: number })`:
  - When `coordSpace === "normalized"` (and `targetSize` is provided), multiply every `x` by `targetSize.width`, every `y` by `targetSize.height`, `light.radius` by `Math.min(targetSize.width, targetSize.height)`, and `walker.speed` by `Math.min(targetSize.width, targetSize.height) / 1000` (clamped to sane bounds).
  - When `coordSpace` is omitted or `"pixel"`, preserve existing pixel behavior; if `sourceSize` is present and differs from `targetSize`, rescale proportionally when `sourceSize.width > 0 && sourceSize.height > 0`.
  - Reject NaN/Infinity, out-of-range normalized values (`< -0.05` or `> 1.05`), polygons with `< 3` points, and excessive item counts (cap lights at 48, waterZones at 16, walkers at 16) to guard Canvas2D frame rate.
  - Keep `parseLivingLayerJson` backward-compatible or expose `parseLivingLayerEnvelope` returning `{ living, recommendedPins, warnings } | { error }` for UI consumers.

### 2. Clean-Room Skill Package (`skills/openveilboard-map-craft/`)

Layout:
- `skills/openveilboard-map-craft/SKILL.md`: Step-by-step workflow for an agent receiving a tabletop map image (+ optional adventure notes):
  1. Run `scripts/prepare_grid_preview.mjs <map-image> <out-jpg>` to generate a compressed JPEG (<= 1200 px long edge, < 120 KB) overlaid with a translucent `0.00–1.00` coordinate grid (major lines every `0.1`, ticks every `0.05`).
  2. Visually inspect the single gridded JPEG to classify map theme (`pocket-paper` / `parchment-atlas` / `midnight-table`), default atmosphere (`day` / `golden` / `dusk` / `rain` / `snow` / `dust`), coastline/river polygons (`waterZones`), torches/windows/campfires/braziers (`lights`), road/corridor patrol paths (`walkers`), and cartographic metadata (`sheetCode`, `region`, `place`, `note`).
  3. Write `<map-name>.ovb-living.json` using `coordSpace: "normalized"`.
  4. Run `scripts/validate_living_json.mjs <json-path>` to verify schema conformance, polygon area/vertex bounds, light count, and coordinate bounds.
- `skills/openveilboard-map-craft/scripts/prepare_grid_preview.mjs`: Verifies available local image tooling in priority order (`python3` + Pillow, `sips` + headless browser/Canvas, etc.) and fails with an actionable message if none exists.
- `skills/openveilboard-map-craft/scripts/validate_living_json.mjs`: Pure Node ESM validator sharing validation rules with `src/features/map/livingLayer.ts` so skill output cannot drift from runtime parsing.

### 3. In-App Import & Lightweight Craft Editor (`src/ui/TacticalMapView.tsx`, `src/features/map/MapCanvasEngine.ts`, `src/features/map/mapStore.ts`)

- **JSON Paste + File Import**: In the **「活地图工坊」** panel, keep `.ovb-living.json` file upload and add a compact **"粘贴 JSON"** popover/textarea so users chatting with an agent can paste generated JSON directly without saving a file. Pass `{ width: scene.width, height: scene.height }` into the parser.
- **Optional Pin Import**: If the imported JSON includes `recommendedPins`, offer an opt-in checkbox ("同时导入推荐地标图钉") that adds them as standard `pin` items on the GM layer via `store.addItem`, avoiding unsolicited scene clutter.
- **Light & Water Fine-Tuning**:
  - Clicking an existing light handle while in `light-place` mode selects it for quick inline edits (radius slider, warm/cold/arcane color presets, flicker toggle, delete) instead of only blind deletion.
  - Add a `"water-draw"` `MapTool` allowing GMs to click polygon vertices and double-click/Enter to close a custom `MapWaterZone`, plus a button to delete individual water zones.

### 4. Data Flow

```text
[User Map Image + Optional Notes]
        |
        v (openveilboard-map-craft skill)
  prepare_grid_preview.mjs --> single gridded JPEG (<120 KB)
        |
        v (Agent visual inspection)
  draft .ovb-living.json (coordSpace: "normalized")
        |
        v
  validate_living_json.mjs --> verified .ovb-living.json
        |
        v (Upload or Paste in OpenVeilBoard "活地图工坊")
  parseLivingLayerEnvelope(raw, { width: scene.width, height: scene.height })
        |
        v
  mapStore.setLiving(...) --> MapCanvasEngine Layer 1.5 live render
```

## Alternatives Considered

### Alternative A: Build an In-App Vision AI Endpoint (Browser -> OpenAI/Anthropic API)
- **Description**: Add an API key settings drawer in OpenVeilBoard and send uploaded map images directly from the browser (or via a Supabase Edge Function) to a multimodal model to auto-generate `MapLivingLayer`.
- **Why Rejected**:
  1. Forces key management, CORS/proxy deployment, and per-call billing onto a static local-first MIT web app.
  2. Couples OpenVeilBoard to a single vendor's vision API and prompt format, whereas users already run their preferred coding/vision agents (Codex, Claude, Gemini) locally.
  3. Can be layered on top of the exact same `openveilboard.living-map.v1` schema later without any rework.

### Alternative B: Keep Absolute Pixel Coordinates Only (No `coordSpace: "normalized"`)
- **Description**: Require the skill and JSON files to always emit exact world pixel coordinates matching `scene.width x scene.height`.
- **Why Rejected**:
  1. Vision models downsample images before inference and systematically misestimate large pixel coordinates (e.g., 3840×2160), causing misplaced torches and rivers.
  2. Users frequently swap a low-res preview PNG for a hi-res VTT map of the same scene; normalized coordinates survive resolution changes cleanly.
  3. Supporting both `"normalized"` and `"pixel"` in `livingLayer.ts` adds minimal deterministic scaling logic while preserving 100% backward compatibility.

### Alternative C: Heavy In-App Vector Authoring Studio Instead of an AI Skill
- **Description**: Skip the skill and build a full-featured vector spline editor for water masks, patrol paths, light falloff curves, and ambient sound zones inside `TacticalMapView.tsx`.
- **Why Rejected**:
  1. High UI and engine complexity in a lightweight Owlbear-style VTT whose core value is fast tabletop prep.
  2. Still forces GMs to hand-trace every coastline and torch on every new map.
  3. Pairing an AI skill (80% automatic draft) with minimal in-app fine-tuning (light tweaks + simple water polygon tool) delivers better results at a fraction of the UI surface area.

## Risks & Mitigations

1. **Risk — Image-processing dependency fragility in `prepare_grid_preview.mjs`**: A skill script assuming `sharp` or `Pillow` may fail on clean machines.
   - *Mitigation*: Check runtime availability in priority order and fail with an actionable message rather than silent garbage, and verify what tools exist locally before locking the script implementation.
2. **Risk — Schema drift between skill validator and `livingLayer.ts`**: Duplicating validation logic in `scripts/validate_living_json.mjs` and `src/features/map/livingLayer.ts` could let valid skill output fail in the app or vice versa.
   - *Mitigation*: Extract shared pure-JS validation/normalization logic (or import a shared ESM module tested by `npm test`) so both the browser app and skill CLI run the exact same validator.
3. **Risk — Performance regression from AI-generated dense polygons or too many lights**: An enthusiastic model might emit 60 flickering lights or 200-vertex water polygons, degrading 60fps Canvas2D rendering in `MapCanvasEngine.ts`.
   - *Mitigation*: Enforce hard caps in both the validator and parser (max 48 lights, max 16 waterZones, max 40 vertices per water polygon, max 16 walkers) and emit clear warnings when clamping occurs.
4. **Risk — Breaking existing `light-place` click-to-remove muscle memory or `localStorage` persistence**: Changing `light-place` click behavior or changing `parseLivingLayerJson`'s return type could break existing callers/tests.
   - *Mitigation*: Keep `parseLivingLayerJson` backward-compatible, introduce `parseLivingLayerEnvelope` alongside it, keep `localStorage` storing resolved world-pixel `MapLivingLayer` so `mapStore.ts` persistence stays unchanged, and run `npm run check`, `npm test`, and `npm run build` as verification gates.
5. **Risk — Prompt/image payload bloat during agent inspection**: Passing raw 4K PNG battlemaps into an agent session can trigger request size limits (observed at 16 MiB).
   - *Mitigation*: `prepare_grid_preview.mjs` strictly downscales and JPEG-compresses the inspection image to <= 1200 px and < 120 KB, and `SKILL.md` mandates reading only the single generated preview JPEG.

## Verification & Rollout Plan

- Unit tests in `tests/living-map.test.mjs`:
  - Normalized-to-pixel scaling for `lights`, `waterZones`, `walkers`, and `radius` across non-square aspect ratios (e.g., `2400×1600`, `1200×2000`).
  - Backward compatibility with existing pixel-space `.ovb-living.json` payloads.
  - Hard caps, NaN/out-of-bounds rejection, and warning reporting.
- Skill CLI smoke test:
  - Run `prepare_grid_preview.mjs` on an existing sample map in `public/maps/` and verify output JPEG exists and is `< 150 KB`.
  - Run `validate_living_json.mjs` on valid and malformed fixture JSONs, asserting exit code `0` vs non-zero.
- Full repo gate: `npm run check`, `npm test`, `npm run build`.
