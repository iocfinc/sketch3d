# SKETCH3D — Stage 1–5 Workflows & Geometry Contracts

> Canonical operational rules for the 5-stage parametric pipeline (`Sketch -> 3D Form -> Adjust -> Texture -> Print`), geometry caching, slicer profile derivation, and bed-adhesion checks.

---

## 1. 4-Stage Geometry Pipeline Cache (`src/geometry/pipelineCache.js`)

- **Hierarchical Stages:** `profile` (Stage 1 2D curve/fillet/plane) -> `baseGeo` (Stage 2 Extrude / Revolve / Loft + `extrudeHeight` + `baseZ`) -> `solidGeo` (Stage 3 Shell + Bevel + Twist) -> `texGeo` (Stage 4 Surface Texture + Band Subdivision + Open-Weave).
- **Strict Isolation Rule:** `defaultBuildProfile` caches only Stage 1 2D curve geometry (`profileType`, `points`, `bezierNodes`). Downstream Stage 2–4 properties (`extrudeHeight`, `baseZ`, `shellEnabled`, `bevelSize`, `twistDeg`, `texturePattern`) must never be overwritten by cached Stage 1 snapshots.
- **Stage 2 `Height Z` Dispatch:** `#extrudeInput` binds `input`, `change`, and `blur` (and `#extrudeSlider` binds `input` and `change`) directly to `rebuild3DMesh()` + `updateCameraTarget()` with zero debounce gating.

---

## 2. Revolve 360° Controls & Plane Sync

- **Sketch Plane Synchronization:** Revolve half-profiles (`R >= 0` vs vertical height) reside on `Front (XZ)`. Loading a Revolve preset (`vase`, `flute`, `gyroid`, `coral`, `strata`, `bauble`, `tree`) or switching a part from `XY` to `Revolve 360°` syncs `#planeSelect` to `XZ` (`Front (XZ)`). Lathe generation stays upright around the vertical Y-axis (`Z-up` in slicer export) and skips `transformGeometryToPlane`.
- **Revolve `Height Z` Proportional Z-Span Scaling:** In `Revolve 360°` mode, `#extrudeInput` and `#extrudeSlider` remain enabled (`"Scales revolved profile Z-span"`) and proportionally scale the revolved profile's vertical coordinates (and linked offset clones) around the base anchor, keeping `Size Z` and mass live-synced.
- **True Radial Offset on Revolved Linked Clones (`src/geometry/offsetClone.js`):** Revolved half-profile (`R >= 0`) offsets expand outer wall radii strictly by `+offsetMm` (`>= +2 * offsetMm` OD) without shelf folding or self-intersections, while pointed apexes (`R <= 1.5`) extend vertically by `+offsetMm`.
- **Stage 1 Numeric Vertex Inputs, Multi-Loop & Full Undo:** `#vertexCoordWrap` exposes live `(R, Z)` / `(X, Y)` numeric inputs, concentric circle diameter insertion, automatic concentric inner/outer loop detection (`src/canvas/multiLoopHelper.js`), and a deep snapshot `undoStack` restoring replaced primitives and deleted contours completely.

---

## 3. Stage 3 Modifier Composition & Inward Bevel (`src/geometry/meshBuilder.js`)

- **Deterministic Order:** `Corner Round` -> `Edge Bevel` -> `Shell` -> `Twist` -> `Surface Texture`.
- **Per-Part Target Scoping (`ISSUE-010`):** Stage 3 (`#stage3TargetSelect`/`#stage3TargetPills`) and Stage 4 (`#stage4TargetSelect`/`#stage4TargetPills`) target a specific part (`Inner` / `Outer`) or intentionally apply across `All` parts, ensuring smooth inner diffusers and textured outer shells stay isolated.
- **Independent Floor, Open Bottom, Top Vent & Coaster Wells (`src/geometry/extrudeMods.js`):** `floorThickness`, `openBottom`, and `topVentMm` operate independently from wall `shellThickness`. Multi-loop concentric extrusions with `floorThickness > 0` build solid floors under recessed wells (coasters).
- **Split Lip Tolerance & Snap-Fit Catch (`src/geometry/splitBody.js`, `src/geometry/splitGeometry.js`):** Stage 3 `6. Split Lip / Groove` exposes `Lip Tolerance (mm)` (`0.15–0.30 mm`, default `0.20 mm`) and `Snap-Fit Nub / Catch`, emitting watertight stepped Base/Lid parts with toast + part-count confirmation.
- **Lighting & Base Cutouts (`src/config/hardwarePresets.js`, `src/geometry/stralaLampMount.js`):** Provides `Tealight Ø42`, `Bambu Kit 001 Ø60`, `E14 Collar Ø29`, `Cord Slot 6×6`, `STRALA_E14_LAMP_SPEC` (`28.5 mm` E14 bore, `44 mm` collar-nut open well, `56 mm` socket + `Ø45×75 mm` E14 LED `>= 8.0 mm` radial/vertical air gap, `6.8 mm` bottom cord channel + `5.9 mm` strain nibs), single-contour 3-lobe shade bayonet cams (`computeBayonetCollarDisplacement`, masked `coral` texture at `<= bayonetCollar.zTopMm + 1.0`), `strala_base` support-free CSG tripod base, and the compact 2-pocket C-arc `strala_fit_coupon` (`~11 g`).
- **Wide-Shade Blower Stall Guard (`src/export/taperCoolingAudit.js`):** When a tall/wide Spiral Vase shade (`tree_v7_strala`, `158×98 mm`) has Tier 2 perimeter layer times `> 9.0 s` (`~13 s`), `auditTaperCooling` keeps `0%` baseline fan for the lower `~25%` (`closeFanFirstXLayers <= 200`, zero streak on bayonet collar & flare) and jumps cleanly to `16–40%` fan above Tier 2 (`fanStartLayerTimeSec >= 25 s`), preventing blower stall chattering while leaving narrow `v6` trees (`<= 9.0 s`) unchanged (`0–40%`, `12 s`).
- **Nominal Bounds Preservation:**
  - `Edge Bevel` defaults to `0.0 mm`.
  - When `bevelSize > 0` on closed extrusions, `Corner Round` is sampled into explicit polygon points first, then inset inward by `effBevel` (`computeShellInner`) and extruded with `depth = height - 2 * effBevel` + `bevelSize = bevelThickness = effBevel` translated `+effBevel` along Y so nominal `XY × Z` bounds remain exact (e.g. `50.0 × 50.0 × 35.0 mm` with `Corner Round = 3 mm` and `Edge Bevel = 0.5 mm`).
  - Hollow extrusions (`Shell: On`, `hollow`) apply `Corner Round` fillets cleanly before inward shell offsetting.

---

## 4. Volumetric Filament Mass & Bed Contact (`src/export/stlExporter.js`)

- **Signed-Volume Estimation:** `estimateFilamentMass(parts, meshes, { material })` computes exact signed triangle mesh volume (using triangle indices without double-counting) so `Shell: On` (`hollow`) accurately evaluates `outer_volume - inner_cavity_volume`, strictly less than the equivalent `Shell: Off` solid volume using consistent filament density (`PLA = 1.24 g/cm³`, `PETG = 1.27 g/cm³`, `ABS = 1.04 g/cm³`).
- **`Z = 0` Flat-Base Contact & Overhang `<= 45°` Checks (`ISSUE-009`, `ISSUE-019`):** `analyzeBedContact(meshes)` sums XZ-projected area of triangles resting within `0.25 mm` of `minY` (`Z = 0`) and flags low-contact models in `#bedContactWarning`. Alongside it, `analyzeMeshOverhangs(meshes)` measures the peak downward normal angle from vertical across all non-bottom (`z > zMin + 0.25 mm`) triangles and updates `#overhangWarning` (`✓ Support-Free (<= 45°)` vs `⚠ Overhang > 45° (Supports Needed)` with peak angle).
- **Support-Free Christmas Tree, Solid Apex Cap & Scale-Safe Proofing (`ISSUE-018`):** `PRESETS.tree` enforces `<= 45°` (`|ΔR / ΔZ| <= 1.0`) tier undersides and a blunt `R >= 2.5–3.5 mm` finial apex; `buildHollowLathePoints` (`src/geometry/revolveTool.js`) caps tapered closed-apex cavities `12–15 mm` below the apex with a `<= 42°` conical internal roof and safe `R >= 2.5 mm` finial tip guard; and `createScaledProofPart` / `buildScaledPartGeometry` (`src/geometry/testScale.js`) re-shell `40% Mini` and `50% Proof` exports with `>= 1.2 mm` minimum wall thickness.

---

## 5. Stage 4/5 Readouts, Slicer Auto-Profile & WebGL Diagnostics

- **Stage 4 Pitch Readout:** `#texturePitchVal` displays `Height / Waves` (`mm`) next to the `Waves` slider.
- **Stage 5 Slicer Auto-Derivation (`src/export/threemfExporter.js`):**
  - `open-weave` / `perforated-weave` -> `basket_weave_arachne` (`spiral_mode: "0"`, `wall_generator: "arachne"`)
  - `lfam-rib` -> `lfam` (`spiral_mode: "0"`)
  - `Shell: On` + `vase_proxy` (or single-wall `<= 1.0 mm`) -> `vase` (`spiral_mode: "1"`)
  - `Shell: On` + `hollow` (`> 1.0 mm` or `lampshade` intent) -> `multi_perimeter` (`spiral_mode: "0"`)
  - `Shell: Off` -> `standard` (`spiral_mode: "0"`)
  - Manual selection in `#slicerProfileSelect` persists (`state.slicerProfileManual = true`) until a new preset or board clear resets auto-derivation.
  - **`clear_pla_vase` (`Clear Glass Vase (Translucent PLA - 20mm/s Validated)`):** Single-wall continuous spiral vase (`spiral_mode: "1"`, `wall_generator: "classic"`, `0.60 mm` width, `0.20 mm` base layer), `20 mm/s` wall/overhang/bridge speeds (`15 mm/s` initial layer/small perimeters), `500–1,000 mm/s²` bed-slinger accelerations, `225 °C` nozzle, `60 °C` textured bed (`65 °C` initial layer), `1.02` flow, and **0% zero fan** baseline (`fan_min_speed: ["0"]`, `fan_max_speed: ["0"]`, `overhang_fan_speed: ["0"]`, `additional_cooling_fan_speed: ["0"]`). Keeps `clear_glass` untouched for solid `245 °C` PETG/PLA prints, and defaults to `bottom_shell_layers: "4"` unless `openBottom` overrides to `"0"` (`bottom_shell_thickness: "0"`).
  - **Pre-Slice Taper / Layer-Time Diagnostic & Top-Taper Coral Attenuation (`src/export/taperCoolingAudit.js`, `src/geometry/textures.js`):** Estimates per-Z perimeter and layer time (`perimeterMm / wallSpeedMmS`) before slicing, while `applySurfaceTexture` smoothly attenuates `coral` amplitude above `Z = 55 mm` down to `~28%` near narrow crowns (`topMeanR <= 16 mm`) and clamps local slopes `<= 44.5°`. Whenever upper-Z layer time drops `< 6.0 s` (`#taperCoolingWarning` in Stage 5 and `taperCoolingReport` in MCP), `clear_pla_vase` `.3MF` exports auto-enable smooth `225 °C (Z<=38) → 214 °C (Z=55) → 202 °C (Z>=95)` `layer_change_gcode` ramp, progressive `0%` (`>= 12 s`) → `40%` (`<= 3 s`) cooling fan (`>= 15%` above A1 blower dead-zone), `35%` overhang fan (`25%`, `0.5 s` pre-start), `1.5 mm` fast apex wipe/retract, and `Metadata/layer_config_ranges.xml` stepping down to `0.12 mm` layers above Tier 2 (`Z >= 64%` height, e.g., `64–100 mm`) to prevent Tier 2 streaks, apex tails, and crown step-over slits.
- **Dynamic Material Unit, Clear/Polymer Decoupling & Toast Filenames:** `#partPolymerSelect` (`PLA`/`PETG`/`ABS`) is decoupled from optical finish (`Opaque`/`Clear`), so `Clear PLA` preserves `PLA` (`1.24 g/cm³`) density and readouts. `#estimateOverlay` switches accurately by polymer (`clear_glass` defaults to `PETG` and `clear_pla_vase` defaults to `PLA` unless overridden, both emitting `DRYING_NOTIFICATION`).
- **Stage 5 AMS Slot Mapping, Open-Bottom Overrides, Un-nest Shells & Outer Brim (`src/export/threemfLayout.js`):** Each part maps to an AMS extruder slot (`1..4`) and per-object `bottom_shell_layers`/`bottom_shell_thickness` XML overrides in `Metadata/model_settings.config` (plus JSON summary in `Metadata/sketch3d_model.config`), `Metadata/project_settings.config` populates `print_settings_id`, `filament_settings_id`, and `different_settings_to_system` so Bambu Studio preserves custom overrides on load, `Un-nest Concentric Shells` computes non-overlapping `.3MF` `<item transform="..."/>` placements, and `Outer Brim (mm)` embeds `brim_type: 'outer_only'` + `brim_width` in `Metadata/project_settings.config`.
- **WebGL Safeguards & Canvas2D Wireframe Fallback (`src/view/viewport3d.js`, `src/view/canvas2dFallback.js`):** Initializes `preserveDrawingBuffer: true`, `setClearColor(0x020203, 1)`, `ResizeObserver`, `webglcontextlost`/`webglcontextrestored`, and activates a Canvas2D projected wireframe fallback whenever WebGL context creation fails so `Wire`, `Spin`, and `Reset` remain interactive.

---

## 6. Unified Printer Profiles & Local Stdio `sketch3d-mcp` Parity (`Phase C`)

- **Canonical Printer Registry (`src/export/printerProfile.js`):** Defines `bambu_a1` (`256×256×256`, `M83`, `[10, 246]` safe XY), `bambu_a1_mini` (`180×180×180`, `M83`, `[10, 170]` safe XY), and `orca_generic` (`250×250×250`, `M83`, `[10, 240]` safe XY) with unified nozzle/bed/cooling/flow settings across `Bambu Studio` and `OrcaSlicer`.
- **Stage 5 Synchronization:** Changing `#printerProfileSelect` or `#slicerTargetSelect` dynamically updates `#fitBadge`, `#autoArrangeBtn` plate dimensions, `#printerBadgeLabel`, `viewport3D.setBedDimensions()`, `.3MF` metadata/centering, and `gcodeSafetyGate.js` safe envelopes without adding any top-header controls.
- **Transport-Agnostic `sketch3d-mcp` (`mcp/toolHandlers.mjs`, `mcp/sketch3d-mcp.mjs`):** Exposes 6 strict-schema JSON-RPC tools (`sketch_2d`, `generate_form`, `apply_modifier`, `apply_texture_bands`, `inspect_and_render`, `export_print_bundle`) running directly over `src/geometry/**` and Schema V2 `.json` (`migrateProjectV1ToV2` / `serializeProjectV2`) for 1:1 human/agent round-trip parity.
- **OrcaSlicer-First Headless Verification & Phase D Backlog (`scripts/verify_slicer.py`, `docs/PHASE_D_NON_PLANAR_LAB_BACKLOG.md`):** Headless `.3mf` slicing defaults to OrcaSlicer CLI (`--slicer orca`, isolated temporary `--datadir`, pre-slice manifold/normals check), while Bambu Studio (`--slicer bambu`) is reserved for template-validated final handoff `.3MF`s with macOS `savedState` cleanup, `-ApplePersistenceIgnoreState YES`, single-instance locking, and `filament_colour` / `flush_volumes_matrix` parity (`buildSlicerProjectSettings` in `src/export/printerProfile.js`). Forward non-planar toolpath work (including the `FullControlXYZ/fullcontrol` ripple-weave seed) is tracked in [`docs/PHASE_D_NON_PLANAR_LAB_BACKLOG.md`](./PHASE_D_NON_PLANAR_LAB_BACKLOG.md).

---

## 7. Per-File `LOT_REPORT` Traceability & Stream-and-Purge MakerWorld Teardown

- **Deterministic `UUIDv5` Sidecars (`src/export/lotReport.js`, `scripts/lot_report.py`):** Every `.3MF` exported by `sketch3d` (UI `exportThreeMFFile`, MCP `export_print_bundle`) or verified by `scripts/verify_slicer.py` emits deterministic `LOT_REPORT_<slug>_<short_uuid>.json` and `.md` sidecars keyed on `uuid.uuid5(NAMESPACE_URL, f"sketch3d:{source}:{model_id}:{profile_id}")`.
- **Canonical Schema:** `lot_uuid`, `source_uri`, `geometry_dfam` (manifoldness, max overhang, min wall, contours/Z), `thermal_cooling_profile` (M104/M106 curves, layer-time floor), `orcaslicer_gcode_audit` (print time, grams, retracts, support count), and blank `physical_outcome` template (`tier_1_lux_transmittance`, `tier_2_lux_transmittance`, `capture_4shot_id`, `vision_judge_score_0_10`).
- **Stream-and-Purge Seed-Bank Teardown (`scripts/teardown_seed_bank.py`, `.env.example`):**
  - Stages incoming MakerWorld `.3MF` / `.gcode.3mf` archives in `/tmp/sketch3d_seed_stage/` to protect local SSD space, assigns `makerworld:<model_id>:<profile_id>` `UUIDv5`, extracts `Metadata/project_settings.config` + `Metadata/plate_1.gcode` telemetry (layer heights, speeds, fan/temp curves, bridging, fuzzy skin, walls/infill), runs `audit_mesh.py`, emits `lot_report.json` + `teardown_card.md` + Venn correlation (`corpus_venn_summary.json`), and optionally streams artifacts to Google Drive (`--upload-drive` using `gdrive` CLI + `.env` `SEED_BANK_DRIVE_FOLDER_ID` / `SEED_BANK_SHEET_ID`, falling back cleanly to dry-run when unsigned).
  - `--purge-local` strictly resolves target paths and symlinks, refusing to delete any file outside `/tmp/sketch3d_seed_stage/` and skipping purge if `--upload-drive` falls back to dry-run.
