# SKETCH3D — Canonical 5-Layer Product Map & Shared Contracts

> **Governance Rule:** Every UI control, parameter, geometry kernel, and export pipeline in SKETCH3D belongs to exactly one of the 5 progressive workflow stages below. No new top-level header buttons or unmapped toolbar rows are permitted.

---

## 1. The 5-Layer Product Map

| Stage | Layer Name | Viewport Mode | Parent Tools (`data-tool`) | Owned Sub-Parameters & DOM IDs | Future `sketch3d-mcp` Tool |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Sketch** | **1. 2D Primitives** | Full-Screen 2D (`#panel2D`) + Collapsible 3D Mini-Preview | `draw-freehand`, `draw-poly`, `draw-bezier`, `draw-edit`, `primitive-rect`, `primitive-circle`, `primitive-hex`, `sketch-plane`, `snap-grid`, `revolve-guide`, `sketch-vertex-coords`, `sketch-coord-x`, `sketch-coord-y`, `sketch-multi-loop`, `sketch-circle-dia`, `sketch-undo`, `sketch-close`, `sketch-clear` | `modeFreehandBtn`, `modePolyBtn`, `modeBezierBtn`, `modeEditBtn`, `shapeRectBtn`, `shapeCircleBtn`, `shapeHexBtn`, `planeSelect` (`XY`/`XZ`/`YZ`), `snapToggleBtn` (`1`/`5`/`10`/`Off`), `revolveGuideBtn`, `vertexCoordWrap`, `coordXInput`, `coordYInput`, `multiLoopToggleBtn`, `primitiveDiaInput`, `addCircleDiaBtn`, `undoBtn`, `closeShapeBtn`, `clearBtn`, `sketchCanvas`, `pointCountBadge` | `sketch_2d` |
| **2. 3D Form** | **2. 3D Generators** | Full-Screen 3D (`#panel3D`) + Floating Camera Pill | `gen-extrude`, `gen-revolve`, `loft`, `height-z`, `base-z`, `offset-clone`, `part-new`, `part-stack`, `part-delete`, `part-material`, `part-polymer` | `typeExtrudeBtn`, `typeRevolveBtn`, `typeLoftBtn` (`loftTopShapeSelect`, `loftTopScaleSlider`, `loftTwistSlider`), `extrudeSlider`, `extrudeInput`, `baseZInput`, `offsetCloneBtn`, `offsetCloneInput`, `partsList`, `newPartBtn`, `stackPartBtn`, `deletePartBtn`, `partPolymerSelect`, `materialOpaqueBtn`, `materialClearBtn` | `generate_form` |
| **3. Adjust** | **3. Solid Modifiers** | Full-Screen 3D (`#panel3D`) + Ordered Toggleable Modifier Cards | `mod-part-target`, `mod-shell`, `mod-floor-thickness`, `mod-open-bottom`, `mod-top-vent`, `mod-round`, `mod-bevel`, `mod-twist`, `mod-hole`, `mod-standoff`, `mod-cutout`, `mod-cutout-grid`, `mod-nut-m3`, `mod-nut-m4`, `mod-csk-m3`, `mod-csk-m4`, `mod-lighting-presets`, `mod-lighting-tealight`, `mod-lighting-bambu001`, `mod-lighting-e14`, `mod-lighting-cord`, `mod-thermal-guide`, `mod-lip-tolerance`, `mod-snap-fit`, `mod-split-joint`, `mod-color` | `stage3TargetSelect`/`stage3TargetPills`, ordered cards (`data-modifier`): `shell` (`shellToggleBtn`, `intentVesselBtn`, `intentLampshadeBtn`, `partIntentSelect`, `shellModeSelect`, `shellInput`, `floorThicknessInput`, `openBottomBtn`, `topVentInput`), `round` (`roundSlider`, `roundVal`), `bevel` (`bevelSlider`, `bevelVal`), `twist` (`twistSlider`, `twistVal`), `fasteners` (`modeHoleBtn`, `modeStandoffBtn`, `modeCutoutBtn`, `gridArrayBtn`, `modeNutM3Btn`, `modeNutM4Btn`, `modeCskM3Btn`, `modeCskM4Btn`, `lightingPresetsWrap`, `presetTealightBtn`, `presetBambuKitBtn`, `presetE14Btn`, `presetCordSlotBtn`, `thermalGuideBtn`), `split` (`lipToleranceSlider`, `snapFitCatchChk`, `splitJointBtn`, `splitConfirmText`), `color` (`.color-swatch`) | `apply_modifier` |
| **4. Texture** | **4. Surface & Toolpath Modifiers** | Full-Screen 3D (`#panel3D`) + Unified Texture Studio | `tex-part-target`, `tex-pattern`, `tex-depth`, `tex-freq`, `tex-open-weave`, `tex-bands`, `tex-band-mode`, `tex-bead-preview` | `stage4TargetSelect`/`stage4TargetPills`, `texturePatternSelect` (`none`, `ripple`, `weave`, `wave`, `spiral`, `flute`, `gyroid`, `coral`, `strata`, `open-weave`, `perforated-weave`, `lfam-rib`), `textureDepthSlider`, `textureFreqSlider`, `texturePitchVal`, `weaveBandsSlider`, `weaveGapSlider`, `weavePillarsSlider`, `weaveTwistSlider`, `textureExecBadge` (`Mesh + Toolpath` / `Toolpath-Only`), `bandEnabledBtn`, `bandCountInput`, `bandModeSelect`, `bandFreqInput`, `bandPhaseSelect`, `bandDepthInput`, `toolpathPreviewBtn` | `apply_texture_bands` |
| **5. Print** | **5. Print & Safety Services** | Full-Screen 3D (`#panel3D`) + Print Readiness Panel | `print-slicer-target`, `print-printer-profile`, `print-auto-arrange`, `print-proof-scale`, `print-slicer-profile`, `print-bed-contact`, `print-overhang-check`, `print-taper-cooling`, `print-brim`, `print-unnest`, `print-ams-mapping`, `export-3mf`, `export-stl`, `prosumer-unlock`, `export-gcode`, `export-gcode-3mf` | `slicerTargetSelect` (`bambu_studio` / `orcaslicer`), `printerProfileSelect` (`bambu_a1` / `bambu_a1_mini` / `orca_generic`), `printerBadgeLabel`, `autoArrangeBtn`, `scaleFullBtn`, `scaleMiniBtn`, `scaleHalfBtn`, `scaleSwatchBtn`, `proofScaleSelect`, `slicerProfileSelect` (`standard`, `multi_perimeter`, `vase`, `clear_pla_vase`, `basket_weave_arachne`, `clear_glass`, `lfam`), `slicerProfileSummary`, `bedContactWarning`, `overhangWarning`, `taperCoolingWarning`, `brimToggleBtn`, `brimWidthInput`, `unnestShellsBtn`, `amsMappingWrap`, `amsMappingList`, `export3mfBtn`, `exportStlBtn`, `prosumerToolpathBtn`, `prosumerToolpathPanel`, `toolpathNozzleSelect`, `toolpathPrimitiveSelect`, `toolpathScale50Chk`, `toolpathUseDonorChk`, `donorGcodeInput`, `exportGcodeBtn`, `exportGcode3mfBtn`, `toolpathStatusText` | `export_print_bundle` |

---

## 2. Minimal Top Header Contract (`<= 6` Visible Controls)

Top header (`<header id="appHeader">`) must never exceed **6 visible top-level control groups** on desktop (`1280×800`) and iPad (`768×1024`):
1. **Brand Lockup**: `SKETCH3D A1 STUDIO`
2. **Templates Popover** (`#templatesMenuBtn`, `data-tool="templates-menu"`): Consolidates quick presets (`EDC Frame`, `Truss`, `Lamp Fin`, `Vase Shade`) and all 7 Studio Presets (`flute`, `gyroid`, `coral`, `strata`, `bauble`, `tree`, `cube`).
3. **5-Stage Progress Rail** (`#stageRail`): `#stageTab1`..`#stageTab5` with `data-stage="1..5"`.
4. **Project Popover** (`#projectMenuBtn`, `data-tool="project-menu"`): Save `.json` (`#saveProjectBtn`) and Load `.json` (`#loadProjectBtn` / `#loadProjectInput` routed through `migrateProjectV1ToV2()`).
5. **Bed Fit Status Pill** (`#fitBadge`, `data-tool="bed-status"`).
6. *(Mobile `< lg` only)* View Switcher (`#mobileViewToggle` with `#viewSplitBtn`, `#view2DBtn`, `#view3DBtn`).

---

## 3. Shared Module Contracts

### 3.1 `src/ui/stageRouter.js` (`<= 350` lines)
- **Exports:** `STAGES`, `initStageRouter({ state, sketch2D, viewport3D, onStageChange })`
- **Returned API:** `{ setStage(stageNum), getStage(), toggleMiniPreview(force?), syncModifierCards(part), syncPrintTargets(state), syncStageUI() }`
- **DOM Hooks:**
  - Stage tabs: `[data-stage="1..5"]` (`aria-selected="true|false"`)
  - Stage inspector panels: `[data-stage-panel="1..5"]`
  - Modifier cards: `[data-modifier="..."]` with `[data-modifier-toggle]` and `[data-modifier-body]`
  - Body attribute: `document.body.dataset.activeStage = "1".."5"`
- **Event:** Dispatches `CustomEvent('sketch3d:stagechange', { detail: { stage, prevStage, viewportMode } })` on `window`.

### 3.2 `src/utils/projectMigration.js` (`<= 200` lines)
- **Exports:** `PROJECT_SCHEMA_VERSION = 2`, `migrateProjectV1ToV2(rawJson)`, `serializeProjectV2(state)`
- **Schema v2 Envelope:**
  - `schemaVersion: 2`, `app: 'SKETCH3D'`, `activeStage` (`1..5`), `activePartIndex`, `scaleMode` (`'full'|'mini'|'half'|'swatch'`), `slicerTarget` (`'bambu_studio'|'orcaslicer'`), `printerProfile` (`'bambu_a1'|'bambu_a1_mini'|'orca_generic'`), `slicerProfile`, `revolveGuide`, `snapEnabled`, `snapStep`, `wireframe`, `parts[]`.
  - Upgrades v1 single-part preset objects or v1 `{ parts: [...] }` saves cleanly, preserving all geometry points, `bezierNodes`, `holes`, `standoffs`, `cutouts`, `texturePattern`/`textureDepth`/`textureFreq`, `bandEnabled`/`bandCount`/`bandMode`/`bandFreq`/`bandPhaseDeg`/`bandDepth`, `linkedParentId`, `offsetMm`, and `materialTag` (`'opaque'|'clear'`).

### 3.3 `src/export/printerProfile.js` (`<= 250` lines) & `threemfExporter.js`
- Unified `Bambu Studio` & `OrcaSlicer` profile metadata via `buildSlicerProjectSettings(profile, slicerTarget, printerId)` and `getSlicerProfileSettings(profile, slicerTarget, printerId)`.
- Canonical hardware targets: `bambu_a1` (`256³`, `M83`, `[10, 246]`), `bambu_a1_mini` (`180³`, `M83`, `[10, 170]`), `orca_generic` (`250³`, `M83`, `[10, 240]`).
- Verified **Basket-Weave Arachne** preset (`basket_weave_arachne`):
  - `wall_generator: 'arachne'`
  - `wall_loops: '2'`
  - `layer_height: '0.2'`
  - `line_width: '0.42'`
  - `detect_overhang_wall: '1'`
  - `bridge_speed: '50'`
  - `overhang_4_4_speed: '10'`
  - `enable_support: '0'`
- Validated **Clear Glass Vase (Translucent PLA - 20mm/s)** preset (`clear_pla_vase`):
  - `spiral_mode: '1'`, `wall_loops: '1'`, `bottom_shell_layers: '4'` (`'0'` + `bottom_shell_thickness: '0'` when `openBottom` is active), `top_shell_layers: '0'`
  - `line_width: '0.72'`, `outer_wall_line_width: '0.72'`, `layer_height: '0.20'`, `initial_layer_print_height: '0.20'`
  - `outer_wall_speed: ['20']`, `overhang_2_4_speed: ['20']`, `bridge_speed: ['20']`, `outer_wall_acceleration: ['1000']`, `default_acceleration: ['1000']`
  - `nozzle_temperature: ['225']`, `textured_plate_temp: ['60']`, `textured_plate_temp_initial_layer: ['65']`
  - `filament_flow_ratio: ['1.02']`, `fan_min_speed: ['0']`, `fan_max_speed: ['0']`, `overhang_fan_speed: ['0']`, `slow_down_min_speed: ['12']`, `different_settings_to_system` populated
  - **Pre-Slice Taper / Layer-Time Diagnostic (`src/export/taperCoolingAudit.js`):** Estimates per-Z perimeter and layer time across horizontal Z bands; when upper-Z layer time drops `< 6.0 s`, `#taperCoolingWarning` flags heat-soak risk and `.3MF` export (`clear_pla_vase`) auto-enables smooth `225 °C → 202 °C` `layer_change_gcode` ramp + progressive `0% → 40%` fan (`8 s → 3 s`) + `30%` overhang fan (`> 25%`, `0.5 s` pre-start).
