"""SKETCH3D — .3MF Archive, G-Code Metrics & DFAM Audit Parsers.

Extracts Metadata/* configs, plate_1.gcode telemetry (layer heights, speeds,
M104/M106 curves, retracts, bridging, support counts), and invokes audit_mesh.py
/ verify_gcode.py with CI-safe offline fallbacks.
"""

from __future__ import annotations

import json
import math
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any


def first_val(val: Any) -> Any:
    return val[0] if isinstance(val, list) and val else val


def num_or_none(val: Any) -> float | None:
    try:
        if val is None or val == "":
            return None
        f = float(val)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def parse_duration_s(raw: str) -> float | None:
    total = 0.0
    matched = False
    for num, unit in re.findall(r"(\d+(?:\.\d+)?)\s*([dhms])", raw.lower()):
        matched = True
        v = float(num)
        total += v * (86400.0 if unit == "d" else 3600.0 if unit == "h" else 60.0 if unit == "m" else 1.0)
    return round(total, 2) if matched else None


def parse_model_metadata(model_xml: str) -> dict[str, str]:
    if not model_xml:
        return {}
    meta: dict[str, str] = {}
    try:
        root = ET.fromstring(model_xml)
    except ET.ParseError:
        return meta
    for el in root.iter():
        if el.tag.split("}")[-1] == "metadata" and el.attrib.get("name"):
            meta[el.attrib["name"]] = (el.text or el.attrib.get("value") or "").strip()
    return meta


def parse_layer_ranges(xml_text: str) -> list[dict[str, Any]]:
    if not xml_text:
        return []
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    out: list[dict[str, Any]] = []
    for obj in root.findall("object"):
        oid = obj.attrib.get("id", "1")
        for rng in obj.findall("range"):
            opts = {op.attrib.get("opt_key", ""): (op.text or "").strip() for op in rng.findall("option")}
            out.append({"object_id": oid, "min_z": rng.attrib.get("min_z"), "max_z": rng.attrib.get("max_z"), "options": opts})
    return out


def parse_slice_info(slice_info_xml: str) -> dict[str, Any]:
    if not slice_info_xml:
        return {}
    try:
        root = ET.fromstring(slice_info_xml)
    except ET.ParseError:
        return {}
    plate = root.find(".//plate")
    if plate is None:
        return {}
    meta = {m.attrib.get("key", ""): m.attrib.get("value", "") for m in plate.findall("metadata") if m.attrib.get("key")}
    warnings = [w.attrib.get("msg", "") for w in plate.findall("warning") if w.attrib.get("msg") and "timelapse" not in w.attrib.get("msg", "")]
    return {
        "prediction_s": num_or_none(meta.get("prediction")),
        "weight_g": num_or_none(meta.get("weight")),
        "slicer_warnings": warnings,
    }


def extract_3mf_package_info(threemf_path: Path) -> dict[str, Any]:
    with zipfile.ZipFile(threemf_path, "r") as zf:
        names = set(zf.namelist())
        ps = json.loads(zf.read("Metadata/project_settings.config").decode("utf-8", errors="replace")) if "Metadata/project_settings.config" in names else {}
        ms_xml = zf.read("Metadata/model_settings.config").decode("utf-8", errors="replace") if "Metadata/model_settings.config" in names else ""
        ranges_xml = zf.read("Metadata/layer_config_ranges.xml").decode("utf-8", errors="replace") if "Metadata/layer_config_ranges.xml" in names else ""
        slice_xml = zf.read("Metadata/slice_info.config").decode("utf-8", errors="replace") if "Metadata/slice_info.config" in names else ""
        model_xml = zf.read("3D/3dmodel.model").decode("utf-8", errors="replace") if "3D/3dmodel.model" in names else ""
        embedded_lot = json.loads(zf.read("Metadata/sketch3d_lot_report.config").decode("utf-8", errors="replace")) if "Metadata/sketch3d_lot_report.config" in names else None
        stats_json = json.loads(zf.read("Metadata/plate_1.statistics.json").decode("utf-8", errors="replace")) if "Metadata/plate_1.statistics.json" in names else None
        gcode_text = ""
        for cand in ("Metadata/plate_1.gcode", "plate_1.gcode"):
            if cand in names:
                gcode_text = zf.read(cand).decode("utf-8", errors="replace")
                break
        if not gcode_text:
            for name in sorted(names):
                if name.endswith(".gcode"):
                    gcode_text = zf.read(name).decode("utf-8", errors="replace")
                    break
    return {
        "entries": sorted(names),
        "project_settings": ps if isinstance(ps, dict) else {},
        "model_settings_xml": ms_xml,
        "layer_config_ranges": parse_layer_ranges(ranges_xml),
        "slice_info": parse_slice_info(slice_xml),
        "model_metadata": parse_model_metadata(model_xml),
        "embedded_lot_report": embedded_lot,
        "statistics_json": stats_json if isinstance(stats_json, dict) else None,
        "gcode_text": gcode_text,
    }


def _sample_points(pairs: list[tuple[float, float]], limit: int = 12) -> list[dict[str, float]]:
    if not pairs:
        return []
    step = max(1, len(pairs) // limit)
    sampled = pairs[::step][:limit]
    if pairs[-1] != sampled[-1] and len(sampled) < limit:
        sampled.append(pairs[-1])
    return [{"z_mm": round(z, 2), "value": round(v, 2)} for z, v in sampled]


def _scan_gcode_lines(gcode_text: str) -> dict[str, Any]:
    st: dict[str, Any] = {
        "header_time_s": None, "header_weight_g": None, "layers": 0,
        "lh_transitions": [], "m104_pts": [], "m106_pts": [], "speeds": [],
        "retracts": 0, "support_blocks": 0, "support_lines": 0, "bridge_blocks": 0,
    }
    in_body = in_support = False
    z_now, cur_f, last_lh = 0.0, 1200.0, None
    for raw in gcode_text.splitlines():
        s = raw.strip()
        if not s:
            continue
        if s == "; EXECUTABLE_BLOCK_START":
            in_body = True
        elif s in ("; EXECUTABLE_BLOCK_END", "; MACHINE_END_GCODE_START"):
            in_body = False
        elif s == "; CHANGE_LAYER":
            st["layers"] += 1
        elif s.startswith("; Z_HEIGHT:"):
            z_now = num_or_none(s.split(":", 1)[1]) or z_now
        elif s.startswith("; LAYER_HEIGHT:"):
            lh = num_or_none(s.split(":", 1)[1])
            if lh is not None and (last_lh is None or abs(last_lh - lh) > 0.015):
                st["lh_transitions"].append({"layer": max(1, st["layers"]), "z_mm": round(z_now, 2), "layer_height_mm": round(lh, 3)})
                last_lh = lh
        elif "model printing time:" in s:
            st["header_time_s"] = st["header_time_s"] or parse_duration_s(s.split("model printing time:", 1)[1].split(";")[0])
        elif s.startswith("; total estimated time:"):
            st["header_time_s"] = st["header_time_s"] or parse_duration_s(s.split(":", 1)[1])
        elif s.startswith(("; total filament weight [g]", "; total filament used [g]", "; filament used [g]")):
            sep = "=" if "=" in s else ":"
            st["header_weight_g"] = st["header_weight_g"] or num_or_none(s.split(sep, 1)[1].split(",")[0])
        elif s.startswith(("; FEATURE:", "; TYPE:")):
            feat = s.split(":", 1)[1].strip().lower()
            in_support = "support" in feat
            if in_support:
                st["support_blocks"] += 1
            if "bridge" in feat:
                st["bridge_blocks"] += 1
        elif in_body:
            if s.startswith(("M104 S", "M109 S")):
                m = re.search(r"\b(?:M104|M109)\s+S(\d+(?:\.\d+)?)", s)
                val = num_or_none(m.group(1)) if m else None
                if val and val > 0:
                    st["m104_pts"].append((z_now, val))
            elif s.startswith(("M106 S", "M106 P1 S")):
                m = re.search(r"S(\d+(?:\.\d+)?)", s)
                if m:
                    st["m106_pts"].append((z_now, round((float(m.group(1)) / 255.0) * 100.0, 1)))
            elif s == "G10" or (s.startswith("G1 ") and (" E-" in s or " E-." in s)):
                st["retracts"] += 1
            elif s.startswith("G1 "):
                if in_support and " E" in s:
                    st["support_lines"] += 1
                mf = re.search(r"\bF(\d+(?:\.\d+)?)", s)
                if mf:
                    cur_f = float(mf.group(1))
                if (" X" in s or " Y" in s) and " E" in s and " E-" not in s:
                    st["speeds"].append(cur_f / 60.0)
    return st


def parse_gcode_metrics(
    gcode_text: str,
    slice_info: dict[str, Any] | None = None,
    stats_json: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if not gcode_text:
        return {"present": False}
    st = _scan_gcode_lines(gcode_text)
    stat_sum = (stats_json or {}).get("summary", {})
    s_info = slice_info or {}
    print_time = num_or_none(stat_sum.get("time")) or s_info.get("prediction_s") or st["header_time_s"]
    grams = num_or_none(stat_sum.get("weight")) or s_info.get("weight_g") or st["header_weight_g"]
    temps = [v for _, v in st["m104_pts"]]
    max_jump = max((abs(temps[i] - temps[i - 1]) for i in range(1, len(temps))), default=0.0)
    fans = [v for _, v in st["m106_pts"]]
    speeds = st["speeds"]
    return {
        "present": True,
        "total_layers": stat_sum.get("layer_count") or st["layers"],
        "layer_height_transitions": st["lh_transitions"],
        "print_time_s": round(print_time, 2) if print_time is not None else None,
        "grams": round(grams, 3) if grams is not None else None,
        "retracts": st["retracts"],
        "support_count": st["support_blocks"],
        "support_extrusion_lines": st["support_lines"],
        "bridge_sections": st["bridge_blocks"],
        "speed_mm_s": {"min": round(min(speeds), 2), "max": round(max(speeds), 2)} if speeds else {"min": None, "max": None},
        "m104": {
            "count": len(temps), "min_c": min(temps) if temps else None, "max_c": max(temps) if temps else None,
            "first_c": temps[0] if temps else None, "last_c": temps[-1] if temps else None,
            "max_step_jump_c": round(max_jump, 2), "sampled_points": _sample_points(st["m104_pts"]),
        },
        "m106": {
            "count": len(fans), "min_pct": min(fans) if fans else None, "max_pct": max(fans) if fans else None,
            "sampled_points": _sample_points(st["m106_pts"]),
        },
    }


def _fallback_mesh_audit(threemf_path: Path, printer: str = "bambu_a1") -> dict[str, Any]:
    bounds = {"bambu_a1": (256.0, 256.0, 256.0), "bambu_a1_mini": (180.0, 180.0, 180.0), "orca_generic": (250.0, 250.0, 250.0)}.get(printer, (256.0, 256.0, 256.0))
    directed: dict[tuple[str, int, int], int] = defaultdict(int)
    undirected: dict[tuple[str, int, int], int] = defaultdict(int)
    all_pts: list[tuple[float, float, float]] = []
    total_tris, vol6, max_out_deg = 0, 0.0, 0.0
    with zipfile.ZipFile(threemf_path, "r") as zf:
        for mname in sorted(n for n in zf.namelist() if n.endswith(".model")):
            root = ET.fromstring(zf.read(mname).decode("utf-8", errors="replace"))
            for mesh_el in root.iter():
                if mesh_el.tag.split("}")[-1] != "mesh":
                    continue
                verts = [(float(v.attrib["x"]), float(v.attrib["y"]), float(v.attrib["z"])) for v in mesh_el.iter() if v.tag.split("}")[-1] == "vertex"]
                tris = [(int(t.attrib["v1"]), int(t.attrib["v2"]), int(t.attrib["v3"])) for t in mesh_el.iter() if t.tag.split("}")[-1] == "triangle"]
                if not verts:
                    continue
                all_pts.extend(verts)
                mesh_min_z = min(v[2] for v in verts)
                for i0, i1, i2 in tris:
                    a, b, c = verts[i0], verts[i1], verts[i2]
                    total_tris += 1
                    vol6 += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
                    nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
                    ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
                    nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
                    ln = math.sqrt(nx * nx + ny * ny + nz * nz)
                    if ln > 1e-6 and max(a[2], b[2], c[2]) > mesh_min_z + 0.25 and (nz / ln) < -1e-4:
                        max_out_deg = max(max_out_deg, math.degrees(math.atan2(-nz / ln, math.hypot(nx / ln, ny / ln))))
                    for u, w in ((i0, i1), (i1, i2), (i2, i0)):
                        directed[(mname, u, w)] += 1
                        undirected[(mname, min(u, w), max(u, w))] += 1
    open_e = sum(cnt - directed.get((m, w, u), 0) for (m, u, w), cnt in directed.items() if cnt > directed.get((m, w, u), 0))
    non_m = sum(1 for cnt in undirected.values() if cnt > 2)
    xs, ys, zs = [p[0] for p in all_pts], [p[1] for p in all_pts], [p[2] for p in all_pts]
    w, d, h = (max(xs) - min(xs)) if xs else 0.0, (max(ys) - min(ys)) if ys else 0.0, (max(zs) - min(zs)) if zs else 0.0
    fits = w <= bounds[0] + 1e-3 and d <= bounds[1] + 1e-3 and h <= bounds[2] + 1e-3
    watertight = total_tris > 0 and open_e == 0 and non_m == 0
    return {
        "verdict": "PASS" if (watertight and vol6 > 0 and fits and max_out_deg <= 45.05) else "FAIL",
        "manifold": {"is_watertight": watertight, "open_edges": open_e, "non_manifold_edges": non_m, "triangle_count": total_tris, "signed_volume_mm3": round(vol6 / 6.0, 3)},
        "bounds": {"width_mm": round(w, 2), "depth_mm": round(d, 2), "height_mm": round(h, 2), "fits_printer_bed": fits},
        "overhangs": {"max_outward_overhang_deg": round(max_out_deg, 2), "support_free": max_out_deg <= 45.05},
        "z_profile": {"max_contours_per_z": None, "is_spiral_valid": None, "sample_count": 0},
        "audit_source": "builtin_fallback",
    }


def run_dfam_audit(
    threemf_path: Path,
    spiral_mode: bool = False,
    printer: str = "bambu_a1",
    wall_width_mm: float | None = None,
) -> dict[str, Any]:
    env_cli = os.environ.get("SKETCH3D_AUDIT_MESH_CLI")
    cli = Path(env_cli).expanduser() if env_cli else (Path.home() / ".agents" / "skills" / "fdm-geometry-dfam-auditor" / "scripts" / "audit_mesh.py")
    if not cli.is_file():
        return _fallback_mesh_audit(threemf_path, printer=printer)
    with tempfile.TemporaryDirectory() as tmp:
        out_json = Path(tmp) / "dfam_audit.json"
        cmd = [sys.executable, str(cli), "audit", "--mesh", str(threemf_path.resolve()), "--mode", "vase" if spiral_mode else "multiwall", "--printer", printer, "--output", str(out_json)]
        if wall_width_mm is not None and wall_width_mm > 0:
            cmd.extend(["--wall-width-mm", str(round(wall_width_mm, 3))])
        subprocess.run(cmd, check=False, capture_output=True, text=True)
        if out_json.is_file():
            rep = json.loads(out_json.read_text(encoding="utf-8"))
            rep["audit_source"] = "audit_mesh.py"
            return rep
    return _fallback_mesh_audit(threemf_path, printer=printer)


def run_orcaslicer_verify(threemf_path: Path, slice_if_3mf: bool = False) -> dict[str, Any] | None:
    env_cli = os.environ.get("SKETCH3D_VERIFY_GCODE_CLI")
    cli = Path(env_cli).expanduser() if env_cli else (Path.home() / ".agents" / "skills" / "gcode-3mf-forensic-verifier" / "scripts" / "verify_gcode.py")
    if not cli.is_file():
        return None
    with tempfile.TemporaryDirectory() as tmp:
        out_json = Path(tmp) / "verify_gcode.json"
        cmd = [sys.executable, str(cli), "verify", "--slicer", "orca", "--input", str(threemf_path.resolve()), "--output", str(out_json)]
        if slice_if_3mf:
            cmd.append("--slice-if-3mf")
        proc = subprocess.run(cmd, check=False, capture_output=True, text=True)
        if out_json.is_file():
            data = json.loads(out_json.read_text(encoding="utf-8"))
            data["cli_returncode"] = proc.returncode
            return data
    return None
