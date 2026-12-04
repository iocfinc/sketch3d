# Bambu Lab A1 Spiral Vase Mode & Slicer Tuning Guide

> **SKETCH3D Fabrication Specification**  
> Optimal slicer parameters for Bambu Studio & OrcaSlicer when printing procedural surface textures on the Bambu Lab A1 (256 × 256 × 256 mm).

---

## 1. Watertight Solid vs. Hollow Open-Top Rationale

When exporting 3D vessels and lampshades from SKETCH3D for single-wall fabrication, **always export as a solid watertight manifold** (`Shell: Off`) rather than boolean hollow walls (`Shell: On`).

### Why Solid Export is Superior for Spiral Vase
- **Zero Retractions**: Slicing software (Bambu Studio, OrcaSlicer, PrusaSlicer) requires a solid cylinder/form to compute a single continuous spiral perimeter (*Spiral Vase* or *Vase Mode*).
- **Zero Seam Scars**: In continuous spiral mode, the Z-axis rises continuously at a constant helical rate, eliminating the vertical start/stop seam line.
- **50%–75% Material Reduction**: Solid objects printed in vase mode use only 1 perimeter (~30–45 g PLA for a 150mm lamp), compared to 110–160 g for multi-wall hollow prints.
- **Translucent Optics**: Single-perimeter walls allow light from internal E27 bulbs or LED rings to diffuse evenly through translucent or semi-opaque filaments without internal rib shadows.

---

## 2. Bambu Lab A1 / 0.4mm Nozzle Calibration Table

Standard 0.4mm nozzles can comfortably extrude wide, structural single perimeters without nozzle swapping. Use these calibrated settings in **Bambu Studio** or **OrcaSlicer**:

| Slicer Parameter | Standard Profile | Optimized Vase Profile | Rationale |
| :--- | :--- | :--- | :--- |
| **Spiral Vase Mode** | Off | **Enabled** (`Special Mode > Spiral Vase`) | Continuous Z helical climb |
| **Outer Wall Line Width** | 0.42 mm | **0.70 mm** (0.65 – 0.75 mm) | 170% width produces rigid, self-supporting walls |
| **Layer Height** | 0.20 mm | **0.24 – 0.28 mm** | Higher aspect ratio provides structural bond strength |
| **Bottom Shell Layers** | 3 layers | **4 – 5 solid layers** | Ensures a rigid, flat, watertight base plate |
| **Flow Ratio** | 0.98 | **1.04 (104%)** | Guarantees zero layer delamination during steep ripples |
| **Printing Speed (Outer Wall)**| 120 mm/s | **65 – 80 mm/s** | Permits adequate molten cooling on intricate wave peaks |
| **Nozzle Temperature** | 215 °C | **225 °C (PLA) / 245 °C (PETG)** | Higher melt temp ensures inter-layer thermal welding |
| **Cooling Fan** | 100% | **80% – 100%** | Prevents localized curling on overhang crests |

---

## 3. Surface Texture Overhang & Rim Safeguards

SKETCH3D's procedural kernel applies automated manufacturing constraints:
1. **4.0 mm Mounting Rim Mask**: The top and bottom 4.0 mm of every textured model automatically tapers displacement to zero. This ensures E27 threaded lamp collars and bed adhesion bases remain perfectly flat and circular.
2. **55° Local Overhang Guard**: Radial displacement gradients $\Delta r / \Delta z$ are clamped so the steepest tangent angle never exceeds 55° from vertical, eliminating the need for support structures.
3. **2.5 mm Spatial Wavelength Floor**: For intricate labyrinth textures (`coral`), the spatial wavelength is dynamically clamped $\ge 2.5\text{ mm}$ to ensure standard 0.4mm nozzles track every ridge without corner rounding.

---

## 4. 3-Tier Proofing & Tactile Scale Matrix

Before committing to a multi-hour full-scale print, use SKETCH3D's built-in **Proof Scale Mode** toggle:

| Tier | Scale Mode | Dimensions (Typical) | Filament | Print Time | Verification Purpose |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **1** | **35mm Swatch** | Ø 60 × 35 mm | ~4.5 g | ~20 min | Instant tactile check of 1:1 unscaled wave relief and nozzle finish. |
| **2** | **40% Mini Proof** | Ø 42 × 60 mm | ~9.0 g | ~35 min | Proportions, silhouette, and translucent light diffusion check. Decoupled amplitude ($A \ge 0.65\text{ mm}$) preserves tactile ridges. |
| **3** | **100% Full Scale**| Ø 105 × 150 mm | ~36.0 g | ~1h 45m | Production luminaire or vessel ready for E27 socket hardware. |

---

## 5. Step-by-Step Slicing Instructions (Bambu Studio)

1. **Export from SKETCH3D**: Click `⬇ Export .STL`. The file `sketch3d_bambu_a1.stl` (or `-mini-proof.stl` / `-swatch.stl`) will download.
2. **Import into Bambu Studio**: Drag the `.stl` file onto the virtual Bambu Lab A1 build plate.
3. **Enable Spiral Vase**:
   - In the left sidebar, navigate to `Process > Global > Others > Special Mode`.
   - Check the **Spiral Vase** box. A dialog will prompt: *"Spiral vase mode requires only 1 wall and 0% infill"*. Click **Yes**.
4. **Tune Extrusion Width**:
   - Navigate to `Quality > Line width > Outer wall`. Set to `0.70 mm`.
5. **Adjust Bottom Layers**:
   - Navigate to `Strength > Top/bottom shells > Bottom shell layers`. Set to `4`.
6. **Slice & Inspect Preview**:
   - Click **Slice Plate**. Use the vertical layer slider to confirm a continuous single line spirals smoothly from base to rim.
7. **Send to Printer**: Click **Print Plate**.

---

## 6. Open Lampshades & Perforated Weave Light Dispersion

When designing pendant lights or lamp shades, switch **Part Intent** to `Lampshade`. This decouples the solid bottom floor and creates a clean open tubular/conical shade with open top and bottom apertures.

### Perforated Weave Geometry Safeguards
- **Self-Supporting Bridge Angles**: The procedural diamond lattice restricts aperture overhang slopes to $\le 45^\circ$, enabling support-free FDM bridging.
- **$\ge 1.6\text{ mm}$ Minimum Structural Ribs**: Dynamic circumferential wavelength calculations ensure each structural strut maintains at least 1.6mm thickness, providing rigid mechanical stability during illumination.

---

## 7. Optical Clear Glass Translucent `.3MF` Protocol

To achieve glass-like optical clarity with translucent PETG or PLA, use SKETCH3D's **Clear Glass Look** preset exported directly via `📦 Export .3MF`.

### Mandatory Pre-Print Filament Drying
> **Warning**: Ambient moisture creates microscopic internal steam bubbles during extrusion, causing permanent milky frosting.  
> **Always dry filament before printing:**
> - **Translucent PETG**: 65°C for 6–8 hours in a dedicated filament dryer.
> - **Clear PLA**: 55°C for 4–6 hours.

### Embedded .3MF Slicer Overrides (`clear_glass` — Solid Translucent PETG/PLA)
The `clear_glass` `.3mf` preset embeds the following Bambu Studio overrides automatically:
- **0% Part Cooling Fan** (`fan_min_speed: ["0"]`, `fan_max_speed: ["0"]`): Zero forced airflow allows molten filament layers to fuse into a monolithic, bubble-free optical mass.
- **Slow 25 mm/s Extrusion Speed** (`outer_wall_speed: "25"`, `inner_wall_speed: "25"`): Prevents shear-induced micro-voids.
- **105% Flow Ratio** (`filament_flow_ratio: ["1.05"]`): Slight over-extrusion completely fills inter-track gaps.
- **100% Aligned Rectilinear Infill** (`sparse_infill_pattern: "alignedrectilinear"`, `sparse_infill_density: "100%"`): Aligns all internal lines along a single optical axis to maximize light transmission.

### Validated Translucent PLA Spiral Vase Overrides (`clear_pla_vase` — 20 mm/s)
For single-wall optical clarity on Translucent PLA spiral vessels on the Bambu Lab A1, select **Clear Glass Vase (Translucent PLA · 20mm/s)**:
- **Uniform 20 mm/s Speed (`15 mm/s` First Layer & Small Tip Perimeters):** Maximizes nozzle dwell time for void-free inter-layer fusion without post-processing (`overhang_1_4..3_4_speed: ["20"]`, `bridge_speed: ["20"]`, `gap_infill_speed: ["20"]`).
- **500–1,000 mm/s² Bed-Slinger Accelerations:** Eliminates Y-bed ringing on intricate textures (`outer_wall_acceleration: ["1000"]`, `inner_wall_acceleration: ["1000"]`, `default_acceleration: ["1000"]`, `initial_layer_acceleration: ["500"]`).
- **225 °C Nozzle / 1.02 Flow / 0.60 mm Classic Wall / 0.20→0.12 mm Layer Height:** Uses `wall_generator: "classic"` (eliminating Arachne gloss banding) and `0.60 mm` single-wall width for cleaner tight-pleat tracking on a `0.4 mm` nozzle (`4` bottom layers default; `0` bottom layers + `bottom_shell_thickness: "0"` automatically when `openBottom` is active for slip-over dual shells, `0` top layers, `0%` infill).
- **0% Zero Fan Baseline & Taper-Aware Cooling + 0.12 mm Upper Layers (v6 Calibrated):** Wide lower layers (`>= 12 s` layer time) run at `0%` fan for glass clarity while `slow_down_min_speed: ["12"]` protects narrow apexes. When SKETCH3D's Pre-Slice Taper Diagnostic (`src/export/taperCoolingAudit.js`) detects upper-Z layer times `< 6.0 s`, `.3MF` exports automatically enable an earlier smooth piecewise `225 °C (Z <= 38 mm) → 214 °C (Z = 55 mm) → 202 °C (Z >= 95 mm)` `layer_change_gcode` nozzle taper, progressive `0%` (`>= 12 s`) → `40%` (`<= 3 s`) fan ramp (preventing the A1 `0–15%` blower stall dead-zone across `Z = 50–65 mm`), `35%` overhang fan (`25%` Bambu enum, `0.5 s` pre-start), `Metadata/layer_config_ranges.xml` stepping down to `0.12 mm` above the Tier 2 outward flare (`Z = 64–100 mm`) so `0.20 mm` layers keep Tier 2 overhang detection active, and crisp `1.5 mm` retraction + `80%` `retract_before_wipe` + `1.5 mm` fast wipe (`0.8 mm` Z-hop) to eliminate apex tails.
- **Open-Bottom Slip-Over Shells in Bambu Studio UI:** To remove the bottom pad manually on an outer sleeve or open shade, go to `Strength > Top/bottom shells` and set **`Bottom shell layers = 0`** and **`Bottom shell thickness = 0`** (enable `Outer Brim >= 5 mm` for bed adhesion, and check `Process: Objects` so per-object overrides do not keep `Bottom shell layers = 4`).

---

## 8. LFAM (Large Format Additive Manufacturing) Wide-Bead Architecture

For sculptural, heavy-gauge architectural fluting, select **LFAM Wide-Bead (0.8mm)**:
- **1.20 mm Outer Wall Width**: Simulates industrial architectural bead deposition.
- **0.40 mm Layer Height**: Highlights bold, tactile layer relief.
- **35 mm/s Print Speed**: Balances high volumetric flow with crisp bead definition.

---

## 9. OrcaSlicer-First Headless CLI Verification (`scripts/verify_slicer.py`)

For automated CLI pre-print verification on macOS, always run **OrcaSlicer CLI** (`--slicer orca`, default) instead of invoking desktop Bambu Studio directly:
- **Install OrcaSlicer (if missing):** `brew install --cask orcaslicer`
- **Verify a `.3mf` export:** `python3 scripts/verify_slicer.py --threemf model.3mf --outputdir out/orca_check`
- Runs pre-slice manifoldness and outward-normal validation before invoking OrcaSlicer in an isolated temporary `--datadir`, then verifies `M104`, `M106`, `M204`, zero body `T*` swaps, print time, and filament grams directly from `plate_1.gcode` and `plate_1.statistics.json`.
- Reserve Bambu Studio (`--slicer bambu`) strictly for final user handoff `.3MF`s cloned from verified Bambu Studio templates (with stale `savedState` cleanup, `-ApplePersistenceIgnoreState YES`, isolated `--datadir`, single-instance lockfile, and `filament_colour` / `flush_volumes_matrix` parity validation).

