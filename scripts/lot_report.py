#!/usr/bin/env python3
"""SKETCH3D — Per-File Manufacturing Traceability (LOT_REPORT) Engine.

Generates deterministic UUIDv5-keyed LOT_REPORT_<slug>_<short_uuid>.json and .md
sidecars from .3MF / .gcode.3MF archives.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import uuid
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lot_3mf_parser import (
    extract_3mf_package_info,
    first_val,
    num_or_none,
    parse_gcode_metrics,
    run_dfam_audit,
    run_orcaslicer_verify,
)

REQUIRED_SCHEMA_KEYS = (
    "lot_uuid",
    "source_uri",
    "geometry_dfam",
    "thermal_cooling_profile",
    "orcaslicer_gcode_audit",
    "physical_outcome",
)

PHYSICAL_OUTCOME_KEYS = (
    "tier_1_lux_transmittance",
    "tier_2_lux_transmittance",
    "capture_4shot_id",
    "vision_judge_score_0_10",
)


def slugify_lot_name(raw: str | None, max_len: int = 48) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "_", str(raw or "sketch3d_model").lower()).strip("_")
    cleaned = cleaned[:max_len].strip("_")
    return cleaned or "sketch3d_model"


def compute_lot_identity(
    source: str = "sketch3d",
    model_id: str = "sketch3d_model",
    profile_id: str = "standard",
    source_uri: str | None = None,
    slug: str | None = None,
) -> dict[str, str]:
    src = str(source or "sketch3d").strip() or "sketch3d"
    m_id = str(model_id or "sketch3d_model").strip() or "sketch3d_model"
    p_id = str(profile_id or "standard").strip() or "standard"
    uuid_key = f"sketch3d:{src}:{m_id}:{p_id}"
    lot_uuid = str(uuid.uuid5(uuid.NAMESPACE_URL, uuid_key))
    return {
        "lot_uuid": lot_uuid,
        "short_uuid": lot_uuid[:8],
        "slug": slugify_lot_name(slug or m_id),
        "uuid_key": uuid_key,
        "source": src,
        "model_id": m_id,
        "profile_id": p_id,
        "source_uri": str(source_uri or f"{src}:{m_id}:{p_id}"),
    }


def lot_report_filenames(slug: str, lot_uuid: str) -> tuple[str, str]:
    safe_slug = slugify_lot_name(slug)
    short_id = str(lot_uuid)[:8]
    return (f"LOT_REPORT_{safe_slug}_{short_id}.json", f"LOT_REPORT_{safe_slug}_{short_id}.md")


def resolve_identity_from_3mf(
    threemf_path: Path,
    pkg: dict[str, Any],
    source: str | None = None,
    model_id: str | None = None,
    profile_id: str | None = None,
    source_uri: str | None = None,
) -> dict[str, str]:
    embedded = pkg.get("embedded_lot_report") or {}
    prov = embedded.get("provenance") or {}
    meta = pkg.get("model_metadata") or {}
    ps = pkg.get("project_settings") or {}
    stem = threemf_path.name[:-9] if threemf_path.name.endswith(".gcode.3mf") else threemf_path.stem

    resolved_source = source or prov.get("source")
    resolved_model = model_id or prov.get("model_id") or meta.get("DesignModelId") or meta.get("ModelId")
    resolved_profile = profile_id or prov.get("profile_id") or meta.get("DesignProfileId") or meta.get("ProfileId")

    mw_match = re.search(r"(?:mw|makerworld)[-_](\d+)[-_](\d+)", stem, re.IGNORECASE)
    if not mw_match:
        mw_match = re.match(r"^(\d{4,})[-_](\d{4,})\b", stem)
    if mw_match:
        resolved_source = resolved_source or "makerworld"
        resolved_model = resolved_model or mw_match.group(1)
        resolved_profile = resolved_profile or mw_match.group(2)

    if not resolved_source:
        resolved_source = "sketch3d" if embedded or "SKETCH3D" in meta.get("Application", "") else "local"
    if not resolved_model:
        resolved_model = slugify_lot_name(meta.get("Title") or stem)
    if not resolved_profile:
        if ps:
            resolved_profile = hashlib.sha256(json.dumps(ps, sort_keys=True).encode("utf-8")).hexdigest()[:12]
        else:
            resolved_profile = "default"
    slug_hint = meta.get("Title") or stem
    return compute_lot_identity(
        resolved_source,
        resolved_model,
        resolved_profile,
        source_uri=source_uri or embedded.get("source_uri"),
        slug=slug_hint,
    )


def build_lot_report_from_3mf(
    threemf_path: Path,
    source: str | None = None,
    model_id: str | None = None,
    profile_id: str | None = None,
    source_uri: str | None = None,
    printer: str = "bambu_a1",
    stats_json: dict[str, Any] | None = None,
    run_orca: bool = False,
) -> dict[str, Any]:
    pkg = extract_3mf_package_info(threemf_path)
    ident = resolve_identity_from_3mf(
        threemf_path, pkg, source=source, model_id=model_id, profile_id=profile_id, source_uri=source_uri
    )
    ps = pkg["project_settings"]
    spiral = str(first_val(ps.get("spiral_mode", "0"))) == "1"
    line_w = num_or_none(first_val(ps.get("outer_wall_line_width") or ps.get("line_width")))
    raw_loops = num_or_none(first_val(ps.get("wall_loops", 1)))
    wall_loops = max(1, int(raw_loops)) if raw_loops is not None else 1
    min_wall = round(line_w * wall_loops, 3) if line_w else None

    dfam = run_dfam_audit(threemf_path, spiral_mode=spiral, printer=printer, wall_width_mm=line_w)
    effective_stats = stats_json if stats_json is not None else pkg.get("statistics_json")
    gcode_metrics = parse_gcode_metrics(pkg.get("gcode_text", ""), slice_info=pkg.get("slice_info"), stats_json=effective_stats)
    orca_verify = run_orcaslicer_verify(threemf_path, slice_if_3mf=not gcode_metrics.get("present")) if run_orca else None

    zp = dfam.get("z_profile") or {}
    m104 = gcode_metrics.get("m104") or {}
    m106 = gcode_metrics.get("m106") or {}
    emb_thermal = (pkg.get("embedded_lot_report") or {}).get("thermal_cooling_profile") or {}
    orca_audit = {
        "status": "orca_verified" if orca_verify else ("embedded_gcode" if gcode_metrics.get("present") else "not_sliced"),
        "slicer": "orca" if orca_verify else ("embedded" if gcode_metrics.get("present") else None),
        "verdict": (orca_verify or {}).get("verdict")
        or ("PASS" if gcode_metrics.get("present") and not pkg["slice_info"].get("slicer_warnings") else "PENDING"),
        "print_time_s": gcode_metrics.get("print_time_s"),
        "grams": gcode_metrics.get("grams"),
        "retracts": gcode_metrics.get("retracts"),
        "support_count": gcode_metrics.get("support_count"),
        "total_layers": gcode_metrics.get("total_layers"),
        "failures": (orca_verify or {}).get("failures", []),
    }

    return {
        "schema_version": "1.0.0",
        "lot_uuid": ident["lot_uuid"],
        "short_uuid": ident["short_uuid"],
        "slug": ident["slug"],
        "uuid_key": ident["uuid_key"],
        "source_uri": ident["source_uri"],
        "provenance": {
            "source": ident["source"],
            "model_id": ident["model_id"],
            "profile_id": ident["profile_id"],
            "slicer_target": ps.get("slicer_target", "orcaslicer" if printer == "orca_generic" else "bambu_studio"),
            "printer_profile": ps.get("printer_profile", printer),
            "slicer_profile": ps.get("profile_name", "unknown"),
        },
        "geometry_dfam": {
            "verdict": dfam.get("verdict", "UNKNOWN"),
            "audit_source": dfam.get("audit_source", "unknown"),
            "manifold": dfam.get("manifold", {}),
            "max_overhang_deg": (dfam.get("overhangs") or {}).get("max_outward_overhang_deg"),
            "support_free": (dfam.get("overhangs") or {}).get("support_free"),
            "min_wall_mm": min_wall,
            "contours_per_z": {
                "max_contours_per_z": zp.get("max_contours_per_z"),
                "is_spiral_valid": zp.get("is_spiral_valid"),
                "sample_count": zp.get("sample_count", 0),
                "min_perimeter_mm": zp.get("min_perimeter_mm"),
                "max_perimeter_mm": zp.get("max_perimeter_mm"),
            },
            "bounds": dfam.get("bounds"),
            "bed_contact": dfam.get("bed_contact"),
        },
        "thermal_cooling_profile": {
            "nozzle_temp_c": num_or_none(first_val(ps.get("nozzle_temperature"))),
            "nozzle_temp_initial_layer_c": num_or_none(first_val(ps.get("nozzle_temperature_initial_layer"))),
            "bed_temp_c": num_or_none(first_val(ps.get("textured_plate_temp") or ps.get("bed_temperature"))),
            "m104_curve": m104 if m104 else (emb_thermal.get("m104_curve") or {"has_layer_change_gcode": bool(ps.get("layer_change_gcode"))}),
            "m106_curve": {
                "config_min_pct": num_or_none(first_val(ps.get("fan_min_speed"))),
                "config_max_pct": num_or_none(first_val(ps.get("fan_max_speed"))),
                "fan_cooling_layer_time_s": num_or_none(first_val(ps.get("fan_cooling_layer_time"))),
                "close_fan_first_x_layers": num_or_none(first_val(ps.get("close_fan_the_first_x_layers"))),
                **(m106 if m106 else {}),
            },
            "layer_time_floor_s": emb_thermal.get("layer_time_floor_s") or num_or_none(first_val(ps.get("slow_down_layer_time"))),
            "slow_down_min_speed_mm_s": num_or_none(first_val(ps.get("slow_down_min_speed"))),
        },
        "orcaslicer_gcode_audit": orca_audit,
        "physical_outcome": {
            "tier_1_lux_transmittance": None,
            "tier_2_lux_transmittance": None,
            "capture_4shot_id": None,
            "vision_judge_score_0_10": None,
            "print_status": "pending",
            "notes": "",
        },
    }


def validate_lot_report_schema(report: dict[str, Any]) -> list[str]:
    errs: list[str] = []
    for k in REQUIRED_SCHEMA_KEYS:
        if k not in report:
            errs.append(f"Missing required key: {k}")
    try:
        u = uuid.UUID(str(report.get("lot_uuid", "")))
        if u.version != 5:
            errs.append(f"lot_uuid must be UUIDv5, got v{u.version}")
    except (ValueError, TypeError, AttributeError):
        errs.append("Invalid lot_uuid")
    po = report.get("physical_outcome")
    if not isinstance(po, dict):
        errs.append("physical_outcome must be an object")
    else:
        for pk in PHYSICAL_OUTCOME_KEYS:
            if pk not in po:
                errs.append(f"physical_outcome missing template field: {pk}")
    return errs


def render_lot_report_markdown(report: dict[str, Any]) -> str:
    g = report.get("geometry_dfam") or {}
    m = g.get("manifold") or {}
    t = report.get("thermal_cooling_profile") or {}
    o = report.get("orcaslicer_gcode_audit") or {}
    p = report.get("physical_outcome") or {}
    m104 = t.get("m104_curve") or {}
    m106 = t.get("m106_curve") or {}
    return "\n".join([
        f"# LOT REPORT — `{report.get('slug')}` (`{report.get('short_uuid')}`)",
        "",
        f"- **Lot UUID:** `{report.get('lot_uuid')}`",
        f"- **UUIDv5 Key:** `{report.get('uuid_key')}`",
        f"- **Source URI:** `{report.get('source_uri')}`",
        "",
        "## 1. Geometry & DFAM",
        f"- **Verdict:** `{g.get('verdict')}` (`{g.get('audit_source')}`)",
        f"- **Manifold:** watertight=`{m.get('is_watertight')}`, open=`{m.get('open_edges')}`, non_manifold=`{m.get('non_manifold_edges')}`, tris=`{m.get('triangle_count')}`",
        f"- **Max Overhang:** `{g.get('max_overhang_deg')}°` (support_free=`{g.get('support_free')}`)",
        f"- **Min Wall:** `{g.get('min_wall_mm')} mm` | **Max Contours/Z:** `{(g.get('contours_per_z') or {}).get('max_contours_per_z')}`",
        "",
        "## 2. Thermal & Cooling Profile",
        f"- **M104 Curve:** `{m104.get('min_c')}..{m104.get('max_c')} °C` | **Layer-Time Floor:** `{t.get('layer_time_floor_s')} s`",
        f"- **M106 Curve:** `{m106.get('min_pct', m106.get('config_min_pct'))}..{m106.get('max_pct', m106.get('config_max_pct'))}%`",
        "",
        "## 3. OrcaSlicer G-Code Audit",
        f"- **Status / Verdict:** `{o.get('status')}` / `{o.get('verdict')}`",
        f"- **Print Time (s):** `{o.get('print_time_s')}` | **Grams:** `{o.get('grams')}` | **Retracts:** `{o.get('retracts')}` | **Support Count:** `{o.get('support_count')}`",
        "",
        "## 4. Physical Outcome Template",
        f"- **Tier 1 Lux Transmittance:** `{p.get('tier_1_lux_transmittance')}`",
        f"- **Tier 2 Lux Transmittance:** `{p.get('tier_2_lux_transmittance')}`",
        f"- **4-Shot Capture ID:** `{p.get('capture_4shot_id')}`",
        f"- **Vision Judge Score (0-10):** `{p.get('vision_judge_score_0_10')}`",
        "",
    ])


def write_lot_report_sidecars(report: dict[str, Any], output_dir: Path) -> tuple[Path, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    json_name, md_name = lot_report_filenames(report["slug"], report["lot_uuid"])
    json_path = output_dir / json_name
    md_path = output_dir / md_name
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(render_lot_report_markdown(report), encoding="utf-8")
    return json_path, md_path


def main() -> int:
    p = argparse.ArgumentParser(description="Emit LOT_REPORT_<slug>_<short_uuid>.json and .md for a .3MF")
    p.add_argument("--threemf", required=True, help="Path to .3mf or .gcode.3mf")
    p.add_argument("--output-dir", default=None, help="Sidecar output directory (defaults to input parent)")
    p.add_argument("--source", default=None, help="Provenance source (sketch3d, makerworld, local)")
    p.add_argument("--model-id", default=None, help="Explicit model ID")
    p.add_argument("--profile-id", default=None, help="Explicit profile ID")
    p.add_argument("--source-uri", default=None, help="Explicit source URI")
    p.add_argument("--printer", default="bambu_a1", choices=["bambu_a1", "bambu_a1_mini", "orca_generic"])
    p.add_argument("--run-orca", action="store_true", help="Invoke verify_gcode.py --slicer orca")
    args = p.parse_args()
    in_path = Path(args.threemf).expanduser().resolve()
    report = build_lot_report_from_3mf(
        in_path, source=args.source, model_id=args.model_id, profile_id=args.profile_id,
        source_uri=args.source_uri, printer=args.printer, run_orca=args.run_orca,
    )
    out_dir = Path(args.output_dir).expanduser().resolve() if args.output_dir else in_path.parent
    jp, mp = write_lot_report_sidecars(report, out_dir)
    print(f"[LOT_REPORT] uuid={report['lot_uuid']} -> {jp.name}, {mp.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
