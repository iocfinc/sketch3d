# SKETCH3D — Phase D & Non-Planar Lab Backlog

> Forward engineering backlog for Phase D runtime features and deterministic non-planar toolpath synthesis (`sketch3d` + `CodexSkills` fabrication skills).

---

## 1. Non-Planar Lab Research Seed: FullControl Ripple-Weave (`FullControlXYZ/fullcontrol`)

- **Upstream Reference:** `FullControlXYZ/fullcontrol` — `models/colab/ripple_texture_colab.ipynb`
- **Core Parametric & Overhang Mechanics to Port:**
  - `Inner_rad` / `Height` / `Bulge` overhang weave ratio governing alternating radial outward/inward wave amplitude vs. inter-layer vertical support.
  - `ripples_per_layer` equilateral-triangle tuning (`ripple_depth` + azimuthal half-phase shift between adjacent Z passes so bead bridges settle cleanly onto staggered lower wave crests without sagging).
- **Direct G-Code Injection Pipeline:**
  - Emit deterministic non-planar waypoints directly into `Metadata/plate_1.gcode` inside `.gcode.3mf` bundles (`src/export/gcodeExporter.js` + `src/geometry/toolpathKernel.js`), bypassing planar mesh triangulation when `Toolpath-Only` / non-planar weave modes are active.
  - Gate every generated toolpath through the 5-Layer G-Code Safety Firewall (`src/export/gcodeSafetyGate.js` / `scripts/gcode_validator.py`) and `gcode-3mf-forensic-verifier` (`scripts/verify_gcode.py verify`) before hardware printing.
- **Next Deliverable:**
  - Build a dedicated deterministic Python non-planar G-code generator skill in `CodexSkills/.agents/skills/` paired with `sketch3d` Stage 4 (`Toolpath-Only`) and `verify_gcode.py`.

---

## 2. Phase D Transport & Slicer Automation Backlog

- **Streamable HTTP Transport (`sketch3d-mcp`):** Extend `mcp/toolHandlers.mjs` beyond local stdio (`mcp/sketch3d-mcp.mjs`) for remote/session-backed MCP clients.
- **OrcaSlicer-First Headless Verification:** Keep `scripts/verify_slicer.py` and `verify_gcode.py --slicer orca` as the default pre-print verification path (isolated `--datadir`, `audit_mesh` preflight, direct `plate_1.gcode` + `plate_1.statistics.json` assertions), reserving Bambu Studio strictly for template-cloned final user handoff `.3MF`s.
