#!/usr/bin/env python3
"""SKETCH3D — Stream-and-Purge MakerWorld .3MF Seed-Bank Teardown Runner.

Extends extract_3mf_corpus.py into a deterministic CLI pipeline processing .3MF
files from /tmp/sketch3d_seed_stage/ without exhausting MacBook SSD space:
1. Assigns deterministic UUIDv5 keyed on makerworld:<model_id>:<profile_id>.
2. Unzips Metadata/project_settings.config & Metadata/plate_1.gcode (layer
   heights, speeds, fan/temp curves, bridging, fuzzy skin, walls/infill) and
   runs audit_mesh.py on extracted/archive meshes.
3. Emits compact lot_report.json + LOT_REPORT_<slug>_<short_uuid>.json/.md +
   structured teardown_card.md ready for LLM reasoning.
4. Supports optional --upload-drive (gdrive CLI + .env SEED_BANK_DRIVE_FOLDER_ID)
   and strictly-guarded --purge-local (never deletes outside /tmp/sketch3d_seed_stage/).
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lot_3mf_parser import (
    extract_3mf_package_info,
    first_val,
    parse_gcode_metrics,
)
from lot_report import (
    build_lot_report_from_3mf,
    write_lot_report_sidecars,
)

DEFAULT_STAGE_DIR = Path("/tmp/sketch3d_seed_stage")
DEFAULT_OUT_DIR = Path("/tmp/sketch3d_seed_out")


def allowed_stage_root() -> Path:
    return DEFAULT_STAGE_DIR.resolve()


def load_dotenv_file(env_path: Path | None = None) -> dict[str, str]:
    target = env_path or (REPO_ROOT / ".env")
    values: dict[str, str] = {}
    if not target.is_file():
        return values
    for raw in target.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        key = k.strip()
        val = v.strip().strip('"').strip("'")
        if key:
            values[key] = val
    return values


def _load_corpus_extractor():
    env_cli = os.environ.get("SKETCH3D_EXTRACT_CORPUS_CLI")
    cli = Path(env_cli).expanduser() if env_cli else (Path.home() / ".agents" / "skills" / "gcode-3mf-forensic-verifier" / "scripts" / "extract_3mf_corpus.py")
    if cli.is_file():
        spec = importlib.util.spec_from_file_location("extract_3mf_corpus", cli)
        if spec and spec.loader:
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            return mod
    return None


def _builtin_venn_correlation(records: list[dict[str, Any]]) -> dict[str, Any]:
    if not records:
        return {"file_count": 0, "core_shared_count": 0, "partial_overlap_count": 0, "divergent_count": 0, "core_shared": {}, "partial_overlap": {}, "divergent": {}}
    all_keys = sorted({k for r in records for k in (r.get("project_settings") or {})})
    core, partial, divergent = {}, {}, {}
    n_files = len(records)
    for k in all_keys:
        by_val: dict[str, list[str]] = {}
        raw_map: dict[str, Any] = {}
        for r in records:
            ps = r.get("project_settings") or {}
            if k not in ps:
                continue
            nv = json.dumps(ps[k], sort_keys=True)
            raw_map[nv] = ps[k]
            by_val.setdefault(nv, []).append(r["file"])
        if len(by_val) == 1 and sum(len(fs) for fs in by_val.values()) == n_files:
            core[k] = raw_map[next(iter(by_val))]
        elif len(by_val) == 1:
            nv = next(iter(by_val))
            partial[k] = {"value": raw_map[nv], "files": by_val[nv]}
        else:
            divergent[k] = {"distinct_values": len(by_val), "by_file": {r["file"]: (r.get("project_settings") or {}).get(k, "<absent>") for r in records}}
    return {
        "file_count": n_files, "core_shared_count": len(core), "partial_overlap_count": len(partial),
        "divergent_count": len(divergent), "core_shared": core, "partial_overlap": partial, "divergent": divergent,
    }


def extract_teardown_stats(pkg: dict[str, Any]) -> dict[str, Any]:
    ps = pkg.get("project_settings") or {}
    gm = parse_gcode_metrics(pkg.get("gcode_text", ""), slice_info=pkg.get("slice_info"))
    return {
        "layer_heights": {
            "base_mm": first_val(ps.get("layer_height")),
            "initial_layer_mm": first_val(ps.get("initial_layer_print_height") or ps.get("initial_layer_height")),
            "layer_config_ranges": pkg.get("layer_config_ranges", []),
            "gcode_transitions": gm.get("layer_height_transitions", []),
        },
        "speeds": {
            "outer_wall_mm_s": first_val(ps.get("outer_wall_speed")),
            "inner_wall_mm_s": first_val(ps.get("inner_wall_speed")),
            "initial_layer_mm_s": first_val(ps.get("initial_layer_speed")),
            "sparse_infill_mm_s": first_val(ps.get("sparse_infill_speed")),
            "travel_mm_s": first_val(ps.get("travel_speed")),
            "slow_down_min_speed_mm_s": first_val(ps.get("slow_down_min_speed")),
            "gcode_speed_range_mm_s": gm.get("speed_mm_s"),
        },
        "fan_temp_curves": {
            "nozzle_temp_c": first_val(ps.get("nozzle_temperature")),
            "nozzle_temp_initial_layer_c": first_val(ps.get("nozzle_temperature_initial_layer")),
            "bed_temp_c": first_val(ps.get("textured_plate_temp") or ps.get("bed_temperature")),
            "fan_min_speed_pct": first_val(ps.get("fan_min_speed")),
            "fan_max_speed_pct": first_val(ps.get("fan_max_speed")),
            "fan_cooling_layer_time_s": first_val(ps.get("fan_cooling_layer_time")),
            "close_fan_first_x_layers": first_val(ps.get("close_fan_the_first_x_layers")),
            "overhang_fan_speed_pct": first_val(ps.get("overhang_fan_speed")),
            "overhang_fan_threshold": first_val(ps.get("overhang_fan_threshold")),
            "has_layer_change_gcode": bool(ps.get("layer_change_gcode")),
            "gcode_m104": gm.get("m104"),
            "gcode_m106": gm.get("m106"),
        },
        "bridging": {
            "bridge_speed_mm_s": first_val(ps.get("bridge_speed")),
            "bridge_flow": first_val(ps.get("bridge_flow")),
            "thick_bridges": ps.get("thick_bridges"),
            "bridge_no_support": ps.get("bridge_no_support"),
            "gcode_bridge_sections": gm.get("bridge_sections", 0),
        },
        "fuzzy_skin": {
            "mode": ps.get("fuzzy_skin", "none"),
            "thickness_mm": ps.get("fuzzy_skin_thickness"),
            "point_distance_mm": ps.get("fuzzy_skin_point_distance"),
            "first_layer": ps.get("fuzzy_skin_first_layer"),
        },
        "walls_infill": {
            "spiral_mode": ps.get("spiral_mode"),
            "wall_loops": ps.get("wall_loops"),
            "wall_generator": ps.get("wall_generator"),
            "line_width_mm": first_val(ps.get("line_width")),
            "outer_wall_line_width_mm": first_val(ps.get("outer_wall_line_width")),
            "sparse_infill_density": ps.get("sparse_infill_density"),
            "sparse_infill_pattern": ps.get("sparse_infill_pattern"),
            "bottom_shell_layers": ps.get("bottom_shell_layers"),
            "top_shell_layers": ps.get("top_shell_layers"),
            "brim_type": ps.get("brim_type"),
            "brim_width_mm": ps.get("brim_width"),
            "enable_support": ps.get("enable_support"),
        },
    }


def render_teardown_card_markdown(
    report: dict[str, Any],
    stats: dict[str, Any],
    seed_sheet_configured: bool = False,
) -> str:
    g = report["geometry_dfam"]
    m = g["manifold"]
    o = report["orcaslicer_gcode_audit"]
    lh = stats["layer_heights"]
    sp = stats["speeds"]
    ft = stats["fan_temp_curves"]
    br = stats["bridging"]
    fz = stats["fuzzy_skin"]
    wi = stats["walls_infill"]
    return "\n".join([
        f"# MakerWorld Seed-Bank Teardown Card — `{report['slug']}` (`{report['short_uuid']}`)",
        "",
        "> **Doctrine:** Python is the microscope; the LLM is the engineer.",
        "",
        "## 1. Deterministic Identity",
        f"- **Lot UUID (UUIDv5):** `{report['lot_uuid']}`",
        f"- **UUIDv5 Key:** `{report['uuid_key']}`",
        f"- **Source URI:** `{report['source_uri']}`",
        f"- **Companion Sheet Linked:** `{'configured via SEED_BANK_SHEET_ID' if seed_sheet_configured else 'unconfigured (.env SEED_BANK_SHEET_ID)'}`",
        "",
        "## 2. Geometry & DFAM Microscope (`audit_mesh.py`)",
        f"- **DFAM Verdict:** `{g['verdict']}` (`{g['audit_source']}`)",
        f"- **Manifold:** watertight=`{m.get('is_watertight')}`, open=`{m.get('open_edges')}`, non_manifold=`{m.get('non_manifold_edges')}`, tris=`{m.get('triangle_count')}`",
        f"- **Max Overhang:** `{g.get('max_overhang_deg')}°` (support_free=`{g.get('support_free')}`)",
        f"- **Min Wall:** `{g.get('min_wall_mm')} mm` | **Max Contours/Z:** `{(g.get('contours_per_z') or {}).get('max_contours_per_z')}`",
        "",
        "## 3. Extracted Slicer & G-Code Telemetry",
        f"- **Layer Heights:** base=`{lh['base_mm']}` mm, init=`{lh['initial_layer_mm']}` mm, ranges=`{len(lh['layer_config_ranges'])}`, gcode_transitions=`{len(lh['gcode_transitions'])}`",
        f"- **Speeds:** outer_wall=`{sp['outer_wall_mm_s']}` mm/s, inner_wall=`{sp['inner_wall_mm_s']}` mm/s, min_floor=`{sp['slow_down_min_speed_mm_s']}` mm/s, gcode=`{sp['gcode_speed_range_mm_s']}`",
        f"- **Fan / Temp Curves:** nozzle=`{ft['nozzle_temp_c']}` C, bed=`{ft['bed_temp_c']}` C, fan=`{ft['fan_min_speed_pct']}..{ft['fan_max_speed_pct']}%`, m104=`{ft['gcode_m104']}`, m106=`{ft['gcode_m106']}`",
        f"- **Bridging:** speed=`{br['bridge_speed_mm_s']}` mm/s, flow=`{br['bridge_flow']}`, thick_bridges=`{br['thick_bridges']}`, gcode_bridge_sections=`{br['gcode_bridge_sections']}`",
        f"- **Fuzzy Skin:** mode=`{fz['mode']}`, thickness=`{fz['thickness_mm']}`, point_distance=`{fz['point_distance_mm']}`",
        f"- **Walls / Infill:** spiral=`{wi['spiral_mode']}`, loops=`{wi['wall_loops']}`, gen=`{wi['wall_generator']}`, width=`{wi['outer_wall_line_width_mm']}`, infill=`{wi['sparse_infill_density']}` (`{wi['sparse_infill_pattern']}`), brim=`{wi['brim_type']}` (`{wi['brim_width_mm']}` mm)",
        f"- **G-Code Print Metrics:** time=`{o.get('print_time_s')}` s, grams=`{o.get('grams')}` g, retracts=`{o.get('retracts')}`, support_count=`{o.get('support_count')}`",
        "",
        "## 4. LLM Engineering Reasoning (Fill Before Seed-Bank Commit)",
        "- **Primary Design Pattern / Hypothesis:** _TBD_",
        "- **Why Cooling / Speed / Wall Choices Work (or Fail):** _TBD_",
        "- **Transferable SKETCH3D Preset / Rule Candidate:** _TBD_",
        "- **Physical Outcome Template:** tier1_lux=`null`, tier2_lux=`null`, capture_4shot_id=`null`, vision_score_0_10=`null`",
        "",
    ])


def _is_within_root(candidate: Path, root: Path) -> bool:
    try:
        candidate.relative_to(root)
        return candidate != root
    except ValueError:
        return False


def safe_purge_staged_3mf(threemf_path: Path) -> dict[str, Any]:
    root = allowed_stage_root()
    if not os.path.lexists(threemf_path):
        return {"purged": False, "status": "missing", "path": str(threemf_path)}
    if threemf_path.is_symlink():
        parent_res = threemf_path.parent.resolve()
        if not (parent_res == root or _is_within_root(parent_res, root)):
            return {"purged": False, "status": "refused_outside_stage_root", "path": str(threemf_path)}
        if not threemf_path.name.lower().endswith(".3mf"):
            return {"purged": False, "status": "refused_non_3mf", "path": str(threemf_path)}
        threemf_path.unlink()
        return {"purged": True, "status": "purged_symlink_only", "path": str(threemf_path)}
    resolved = threemf_path.resolve()
    if not _is_within_root(resolved, root):
        return {"purged": False, "status": "refused_outside_stage_root", "path": str(threemf_path)}
    if not resolved.name.lower().endswith(".3mf"):
        return {"purged": False, "status": "refused_non_3mf", "path": str(threemf_path)}
    resolved.unlink()
    return {"purged": True, "status": "purged", "path": str(threemf_path)}


def _check_gdrive_auth() -> tuple[bool, str]:
    gdrive_bin = shutil.which("gdrive")
    if not gdrive_bin:
        return False, "gdrive CLI not installed on PATH"
    for cmd in (["gdrive", "--version"], ["gdrive", "readonly", "quota", "--json"]):
        proc = subprocess.run(cmd, check=False, capture_output=True, text=True)
        combined = f"{proc.stdout}\n{proc.stderr}".lower()
        if proc.returncode != 0 or "needs authentication" in combined or "not signed in" in combined or "no credentials" in combined:
            return False, "gdrive not signed in"
    return True, gdrive_bin


def upload_lot_to_drive(
    files_to_upload: list[Path],
    lot_folder_name: str,
    drive_folder_id: str | None,
    dry_run: bool = False,
) -> dict[str, Any]:
    planned = [f"gdrive mutate upload {p} --parent {drive_folder_id or '<SEED_BANK_DRIVE_FOLDER_ID>'}" for p in files_to_upload]
    if dry_run:
        return {"status": "dry_run_fallback", "reason": "explicit --dry-run", "uploaded_files": [], "planned_commands": planned}
    if not drive_folder_id:
        return {"status": "dry_run_fallback", "reason": "SEED_BANK_DRIVE_FOLDER_ID not configured", "uploaded_files": [], "planned_commands": planned}
    ok_auth, auth_msg = _check_gdrive_auth()
    if not ok_auth:
        return {"status": "dry_run_fallback", "reason": auth_msg, "uploaded_files": [], "planned_commands": planned}

    mk = subprocess.run(["gdrive", "mutate", "mkdir", lot_folder_name, "--parent", drive_folder_id], check=False, capture_output=True, text=True)
    if mk.returncode != 0:
        err_txt = mk.stderr.strip() or mk.stdout.strip()
        if "needs authentication" in err_txt.lower() or "not signed in" in err_txt.lower():
            return {"status": "dry_run_fallback", "reason": "gdrive not signed in", "uploaded_files": [], "planned_commands": planned}
        return {"status": "upload_error", "reason": err_txt, "uploaded_files": [], "planned_commands": planned}
    target_parent = drive_folder_id
    m = re.search(r"\b([1-9A-Za-z_-]{20,})\b", mk.stdout)
    if m:
        target_parent = m.group(1)
    uploaded: list[dict[str, str]] = []
    for fp in files_to_upload:
        up = subprocess.run(["gdrive", "mutate", "upload", str(fp), "--parent", target_parent], check=False, capture_output=True, text=True)
        if up.returncode != 0:
            return {"status": "upload_error", "reason": up.stderr.strip() or up.stdout.strip(), "uploaded_files": uploaded, "planned_commands": planned}
        uploaded.append({"file": fp.name, "parent_id": target_parent, "output": up.stdout.strip()})
    return {"status": "uploaded", "reason": "ok", "uploaded_files": uploaded, "planned_commands": planned}


def process_single_3mf(
    threemf_path: Path,
    out_dir: Path,
    args: argparse.Namespace,
    env_map: dict[str, str],
    corpus_mod: Any,
) -> tuple[dict[str, Any], dict[str, Any]]:
    pkg = extract_3mf_package_info(threemf_path)
    report = build_lot_report_from_3mf(
        threemf_path,
        source=args.source,
        model_id=args.model_id,
        profile_id=args.profile_id,
        source_uri=args.source_uri,
        printer=args.printer,
        run_orca=args.run_orca,
    )
    stats = extract_teardown_stats(pkg)
    report["teardown_summary"] = stats
    sidecar_json, sidecar_md = write_lot_report_sidecars(report, out_dir)

    lot_dir = out_dir / f"{report['slug']}_{report['short_uuid']}"
    lot_dir.mkdir(parents=True, exist_ok=True)
    lot_json = lot_dir / "lot_report.json"
    teardown_card = lot_dir / "teardown_card.md"
    lot_json.write_text(json.dumps(report, indent=2), encoding="utf-8")
    sheet_id = args.sheet_id or os.environ.get("SEED_BANK_SHEET_ID") or env_map.get("SEED_BANK_SHEET_ID") or ""
    teardown_card.write_text(render_teardown_card_markdown(report, stats, seed_sheet_configured=bool(sheet_id)), encoding="utf-8")

    corpus_rec = corpus_mod.extract_single_3mf(threemf_path) if corpus_mod else {
        "file": threemf_path.name, "path": str(threemf_path), "project_settings": pkg.get("project_settings", {}),
        "model_objects": [], "layer_config_ranges": pkg.get("layer_config_ranges", []), "has_embedded_gcode": bool(pkg.get("gcode_text")),
    }

    drive_res: dict[str, Any] = {"status": "not_requested", "uploaded_files": []}
    if args.upload_drive:
        folder_id = args.drive_folder_id or os.environ.get("SEED_BANK_DRIVE_FOLDER_ID") or env_map.get("SEED_BANK_DRIVE_FOLDER_ID") or ""
        drive_res = upload_lot_to_drive([threemf_path, lot_json, teardown_card], lot_dir.name, folder_id, dry_run=args.dry_run)

    purge_res: dict[str, Any] = {"purged": False, "status": "not_requested", "path": str(threemf_path)}
    if args.purge_local:
        if args.dry_run:
            purge_res = {"purged": False, "status": "skipped_dry_run", "path": str(threemf_path)}
        elif args.upload_drive and drive_res.get("status") != "uploaded":
            purge_res = {"purged": False, "status": "skipped_upload_not_completed", "path": str(threemf_path)}
        else:
            purge_res = safe_purge_staged_3mf(threemf_path)

    entry = {
        "lot_uuid": report["lot_uuid"], "short_uuid": report["short_uuid"], "slug": report["slug"],
        "source_uri": report["source_uri"], "sidecar_json": str(sidecar_json), "sidecar_md": str(sidecar_md),
        "lot_json": str(lot_json), "teardown_card": str(teardown_card), "drive_upload": drive_res, "purge": purge_res,
    }
    return entry, corpus_rec


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Stream-and-Purge MakerWorld .3MF Seed-Bank Teardown Runner")
    p.add_argument("--stage-dir", default=str(DEFAULT_STAGE_DIR), help="Scratch stage dir (default /tmp/sketch3d_seed_stage)")
    p.add_argument("--input", action="append", default=[], help="Explicit .3mf file(s) to process")
    p.add_argument("--output-dir", default=str(DEFAULT_OUT_DIR), help="Output directory for JSON + teardown cards")
    p.add_argument("--source", default="makerworld", help="Provenance source prefix (default: makerworld)")
    p.add_argument("--model-id", default=None, help="Override MakerWorld model ID")
    p.add_argument("--profile-id", default=None, help="Override MakerWorld profile ID")
    p.add_argument("--source-uri", default=None, help="Override source URI")
    p.add_argument("--printer", default="bambu_a1", choices=["bambu_a1", "bambu_a1_mini", "orca_generic"])
    p.add_argument("--run-orca", action="store_true", help="Invoke verify_gcode.py --slicer orca")
    p.add_argument("--upload-drive", action="store_true", help="Stream .3MF + JSON + teardown card to Google Drive")
    p.add_argument("--drive-folder-id", default=None, help="Drive folder ID (overrides .env SEED_BANK_DRIVE_FOLDER_ID)")
    p.add_argument("--sheet-id", default=None, help="Companion Seed Bank Sheet ID (overrides .env SEED_BANK_SHEET_ID)")
    p.add_argument("--env-file", default=None, help="Optional .env file path")
    p.add_argument("--dry-run", action="store_true", help="Run Drive upload planning without mutating remote Drive")
    p.add_argument("--purge-local", action="store_true", help="Purge processed .3MF strictly inside /tmp/sketch3d_seed_stage/")
    p.add_argument("--recursive", action="store_true", help="Recursively scan stage-dir for .3mf files")
    return p


def main() -> int:
    args = build_parser().parse_args()
    env_map = load_dotenv_file(Path(args.env_file).expanduser() if args.env_file else None)
    stage_dir = Path(args.stage_dir).expanduser()
    out_dir = Path(args.output_dir).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)

    targets: list[Path] = []
    if args.input:
        for item in args.input:
            fp = Path(item).expanduser()
            if not fp.is_file():
                raise FileNotFoundError(f"Input .3mf not found: {fp}")
            targets.append(fp)
    else:
        stage_dir.mkdir(parents=True, exist_ok=True)
        pat = "**/*.3mf" if args.recursive else "*.3mf"
        targets = sorted(p for p in stage_dir.glob(pat) if p.is_file() or p.is_symlink())

    corpus_mod = _load_corpus_extractor()
    entries: list[dict[str, Any]] = []
    records: list[dict[str, Any]] = []
    for target in targets:
        entry, rec = process_single_3mf(target, out_dir, args, env_map, corpus_mod)
        entries.append(entry)
        records.append(rec)

    venn = corpus_mod.build_venn_correlation(records) if corpus_mod else _builtin_venn_correlation(records)
    venn_path = out_dir / "corpus_venn_summary.json"
    venn_path.write_text(json.dumps({"schema_version": "1.0.0", "file_count": len(records), "venn_correlation": venn}, indent=2), encoding="utf-8")
    manifest = {"schema_version": "1.0.0", "stage_dir": str(stage_dir), "processed_count": len(entries), "lots": entries, "corpus_venn_summary": str(venn_path)}
    manifest_path = out_dir / "teardown_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[TEARDOWN] processed={len(entries)} shared_keys={venn['core_shared_count']} divergent={venn['divergent_count']} -> {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
