#!/usr/bin/env python3
"""
SKETCH3D — OrcaSlicer-First Headless Slicer & .3MF Parity Verifier
==================================================================
Primary headless verifier for SKETCH3D `.3mf` exports:
1. Validates mesh manifoldness + outward normals BEFORE calling any slicer.
2. Defaults to `--slicer orca` (`/Applications/OrcaSlicer.app/Contents/MacOS/OrcaSlicer`,
   or install via `brew install --cask orcaslicer`) inside an isolated temp `--datadir`.
3. Enforces macOS crash-state hygiene, `-ApplePersistenceIgnoreState YES`, isolated
   `--datadir`, single-instance lockfile, and `filament_colour`/`flush_volumes_matrix`
   parity when `--slicer bambu` is explicitly requested.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from contextlib import contextmanager
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lot_report import (
    build_lot_report_from_3mf,
    validate_lot_report_schema,
    write_lot_report_sidecars,
)

LOCK_FILE = Path(tempfile.gettempdir()) / "sketch3d_bambu_studio_cli.lock"
IGNORE_DATADIRS = ("plugins", "orca_plugins", "cache", "log", "ota", "hms", "certs", "user_backup*", "*.lock")


def resolve_cli(slicer: str, explicit: str | None = None) -> Path:
    kind = "orca" if slicer in ("orca", "orcaslicer") else "bambu"
    if kind == "orca":
        cands = [explicit, os.environ.get("ORCA_SLICER_CLI"), "/Applications/OrcaSlicer.app/Contents/MacOS/OrcaSlicer", shutil.which("orca-slicer")]
        hint = "install via `brew install --cask orcaslicer` or pass --orca-cli"
    else:
        cands = [explicit, os.environ.get("BAMBU_STUDIO_CLI"), "/Applications/BambuStudio.app/Contents/MacOS/BambuStudio", shutil.which("bambu-studio")]
        hint = "pass --bambu-cli or set BAMBU_STUDIO_CLI"
    for c in cands:
        if c and Path(c).expanduser().is_file():
            return Path(c).expanduser().resolve()
    raise FileNotFoundError(f"{kind} CLI not found; {hint}")


def preflight_3mf_mesh(threemf_path: Path) -> dict[str, Any]:
    """Verify every .model mesh in a .3mf is watertight with positive signed volume before slicing."""
    directed: dict[tuple[str, int, int], int] = defaultdict(int)
    undirected: dict[tuple[str, int, int], int] = defaultdict(int)
    total_tris = 0
    signed_vol_6 = 0.0

    with zipfile.ZipFile(threemf_path, "r") as zf:
        model_names = [n for n in sorted(zf.namelist()) if n.endswith(".model")]
        if not model_names:
            raise ValueError(f"{threemf_path.name}: missing 3D .model mesh")
        for mname in model_names:
            root = ET.fromstring(zf.read(mname).decode("utf-8", errors="replace"))
            for obj in root.iter():
                if obj.tag.split("}")[-1] != "mesh":
                    continue
                verts: list[tuple[float, float, float]] = []
                for el in obj.iter():
                    tag = el.tag.split("}")[-1]
                    if tag == "vertex":
                        verts.append((float(el.attrib["x"]), float(el.attrib["y"]), float(el.attrib["z"])))
                    elif tag == "triangle":
                        i0, i1, i2 = int(el.attrib["v1"]), int(el.attrib["v2"]), int(el.attrib["v3"])
                        a, b, c = verts[i0], verts[i1], verts[i2]
                        total_tris += 1
                        signed_vol_6 += (
                            a[0] * (b[1] * c[2] - b[2] * c[1])
                            + a[1] * (b[2] * c[0] - b[0] * c[2])
                            + a[2] * (b[0] * c[1] - b[1] * c[0])
                        )
                        for u, w in ((i0, i1), (i1, i2), (i2, i0)):
                            directed[(mname, u, w)] += 1
                            ek = (mname, u, w) if u < w else (mname, w, u)
                            undirected[ek] += 1

    open_edges = sum(cnt - directed.get((m, w, u), 0) for (m, u, w), cnt in directed.items() if cnt > directed.get((m, w, u), 0))
    non_manifold = sum(1 for cnt in undirected.values() if cnt > 2)
    signed_vol = signed_vol_6 / 6.0
    if total_tris == 0 or open_edges > 0 or non_manifold > 0 or signed_vol <= 0.0:
        raise ValueError(
            f"Mesh preflight blocked slicing ({threemf_path.name}): tris={total_tris}, "
            f"open_edges={open_edges}, non_manifold={non_manifold}, signed_volume={signed_vol:.2f}"
        )
    return {"triangles": total_tris, "open_edges": open_edges, "non_manifold_edges": non_manifold, "signed_volume_mm3": round(signed_vol, 3)}


def validate_bambu_3mf_parity(threemf_path: Path) -> dict[str, Any]:
    """Validate filament_colour & flush_volumes_matrix parity before invoking Bambu Studio."""
    with zipfile.ZipFile(threemf_path, "r") as zf:
        if "Metadata/project_settings.config" not in zf.namelist():
            raise ValueError(f"{threemf_path.name}: missing Metadata/project_settings.config")
        ps = json.loads(zf.read("Metadata/project_settings.config").decode("utf-8", errors="replace"))
    ftypes = ps.get("filament_type")
    colours = ps.get("filament_colour")
    matrix = ps.get("flush_volumes_matrix")
    if not isinstance(ftypes, list) or not ftypes:
        raise ValueError(f"{threemf_path.name}: filament_type must be a non-empty list")
    n = len(ftypes)
    if not isinstance(colours, list) or len(colours) != n:
        raise ValueError(f"{threemf_path.name}: filament_colour must match filament_type count ({n})")
    if not isinstance(matrix, list) or len(matrix) != n * n:
        raise ValueError(f"{threemf_path.name}: flush_volumes_matrix must have {n * n} entries for {n} slot(s)")
    has_profile = bool(ps.get("inherits")) or all(ps.get(k) for k in ("printer_settings_id", "print_settings_id", "filament_settings_id"))
    if not has_profile:
        raise ValueError(f"{threemf_path.name}: missing inherits or profile IDs; clone from a verified Bambu template")
    return {"slot_count": n, "matrix_len": len(matrix)}


def _prepare_datadir(slicer: str, explicit: str | None, tmp_root: Path) -> Path:
    app = "OrcaSlicer" if slicer == "orca" else "BambuStudio"
    live = (Path.home() / "Library" / "Application Support" / app).resolve()
    src = Path(explicit).expanduser().resolve() if explicit else live
    dst = (tmp_root / f"{slicer}_datadir").resolve()
    if dst == live or dst == src:
        raise RuntimeError(f"Refusing non-isolated datadir: {dst}")
    if src.is_dir():
        shutil.copytree(src, dst, symlinks=True, ignore_dangling_symlinks=True, ignore=shutil.ignore_patterns(*IGNORE_DATADIRS))
        return dst
    if slicer == "orca":
        dst.mkdir(parents=True, exist_ok=True)
        return dst
    raise FileNotFoundError(f"Bambu Studio datadir not found: {src}")


@contextmanager
def _bambu_guardrail(home_dir: Path | None = None):
    LOCK_FILE.parent.mkdir(parents=True, exist_ok=True)
    with LOCK_FILE.open("a+", encoding="utf-8") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            saved_dir = (home_dir or Path.home()) / "Library" / "Saved Application State"
            if saved_dir.is_dir():
                for st in saved_dir.glob("com.bambulab.bambu-studio*.savedState"):
                    if st.is_symlink() or st.is_file():
                        st.unlink()
                    elif st.is_dir():
                        shutil.rmtree(st)
            yield
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def summarize_plate_gcode(gcode_text: str, stats_path: Path | None = None) -> dict[str, Any]:
    temps = [float(m.group(1)) for m in re.finditer(r"^(?:M104|M109)\s+S(\d+(?:\.\d+)?)", gcode_text, re.MULTILINE) if float(m.group(1)) > 0]
    fans = [float(m.group(1)) for m in re.finditer(r"^M106(?:\s+P1)?\s+S(\d+(?:\.\d+)?)", gcode_text, re.MULTILINE)]
    m204 = sorted(set(re.findall(r"^M204\s+\S+", gcode_text, re.MULTILINE)))
    body_t = []
    in_body, z_now = False, 0.0
    for raw in gcode_text.splitlines():
        s = raw.strip()
        if s == "; EXECUTABLE_BLOCK_START":
            in_body = True
        elif s in ("; EXECUTABLE_BLOCK_END", "; MACHINE_END_GCODE_START"):
            in_body = False
        elif s.startswith("; Z_HEIGHT:"):
            z_now = float(s.split(":", 1)[1])
        elif in_body and z_now > 1.0 and re.match(r"^T\d+\b", s) and not re.match(r"^T(?:255|1000)\b", s):
            body_t.append((z_now, s))

    stats = json.loads(stats_path.read_text(encoding="utf-8")) if stats_path and stats_path.is_file() else {}
    summary = stats.get("summary", {})
    return {
        "m104_min_c": min(temps) if temps else None,
        "m104_max_c": max(temps) if temps else None,
        "m106_max_pct": round((max(fans) / 255.0) * 100.0, 1) if fans else 0.0,
        "m204_commands": m204,
        "body_t_swaps": body_t,
        "print_time_s": summary.get("time"),
        "grams": summary.get("weight"),
    }


def slice_and_verify(args: argparse.Namespace) -> dict[str, Any]:
    slicer = "orca" if args.slicer in ("orca", "orcaslicer") else "bambu"
    threemf = Path(args.threemf).expanduser().resolve()
    out_dir = Path(args.outputdir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    preflight = preflight_3mf_mesh(threemf)
    parity = validate_bambu_3mf_parity(threemf) if slicer == "bambu" else None
    cli = resolve_cli(slicer, args.orca_cli if slicer == "orca" else args.bambu_cli)

    with tempfile.TemporaryDirectory() as tmp:
        dd = _prepare_datadir(slicer, args.datadir, Path(tmp))
        cmd = [str(cli)]
        if slicer == "bambu":
            cmd.extend(["-ApplePersistenceIgnoreState", "YES"])
        cmd.extend(["--datadir", str(dd)])
        if slicer == "orca":
            cmd.extend(["--allow-newer-file", "--arrange", str(args.arrange), "--export-statistics"])
        cmd.extend(["--slice", str(args.slice_plate), "--outputdir", str(out_dir)])
        if args.load_settings:
            cmd.extend(["--load-settings", ";".join(args.load_settings)])
        if args.load_filaments:
            cmd.extend(["--load-filaments", ";".join(args.load_filaments)])
        if args.out_3mf:
            cmd.extend(["--export-3mf", Path(args.out_3mf).name])
        cmd.append(str(threemf))

        if slicer == "bambu":
            with _bambu_guardrail():
                proc = subprocess.run(cmd, check=False, capture_output=True, text=True)
        else:
            proc = subprocess.run(cmd, check=False, capture_output=True, text=True)

    gcode_fp = out_dir / "plate_1.gcode"
    stats_fp = out_dir / "plate_1.statistics.json"
    gcode_summary = summarize_plate_gcode(gcode_fp.read_text(encoding="utf-8", errors="replace"), stats_fp) if gcode_fp.is_file() else {}
    lot_meta = None
    if not getattr(args, "no_lot_report", False):
        target_3mf = out_dir / Path(args.out_3mf).name if args.out_3mf and (out_dir / Path(args.out_3mf).name).is_file() else threemf
        stats_json = json.loads(stats_fp.read_text(encoding="utf-8")) if stats_fp.is_file() else None
        report = build_lot_report_from_3mf(target_3mf, stats_json=stats_json)
        if gcode_fp.is_file() and report["orcaslicer_gcode_audit"]["status"] == "not_sliced":
            from lot_3mf_parser import parse_gcode_metrics
            gm = parse_gcode_metrics(gcode_fp.read_text(encoding="utf-8", errors="replace"), stats_json=stats_json)
            report["orcaslicer_gcode_audit"].update({
                "status": "orca_sliced" if slicer == "orca" else "bambu_sliced",
                "slicer": slicer,
                "verdict": "PASS" if proc.returncode == 0 else "FAIL",
                "print_time_s": gm.get("print_time_s"),
                "grams": gm.get("grams"),
                "retracts": gm.get("retracts"),
                "support_count": gm.get("support_count"),
                "total_layers": gm.get("total_layers"),
            })
            if gm.get("m104"):
                report["thermal_cooling_profile"]["m104_curve"] = gm["m104"]
            if gm.get("m106"):
                report["thermal_cooling_profile"]["m106_curve"].update(gm["m106"])
        jp, mp = write_lot_report_sidecars(report, out_dir)
        lot_meta = {"lot_uuid": report["lot_uuid"], "short_uuid": report["short_uuid"], "json_path": str(jp), "md_path": str(mp)}
    return {
        "verdict": "PASS" if proc.returncode == 0 and gcode_fp.is_file() else "FAIL",
        "slicer": slicer,
        "cli_returncode": proc.returncode,
        "preflight": preflight,
        "bambu_parity": parity,
        "gcode_path": str(gcode_fp) if gcode_fp.is_file() else None,
        "gcode_summary": gcode_summary,
        "lot_report": lot_meta,
        "stderr_tail": proc.stderr.splitlines()[-10:],
    }


def _run_self_test() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        bad_3mf = root / "open.3mf"
        with zipfile.ZipFile(bad_3mf, "w") as zf:
            zf.writestr("3D/3dmodel.model", '<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources></model>')
            zf.writestr("Metadata/project_settings.config", json.dumps({"filament_type": ["PLA"]}))
        try:
            preflight_3mf_mesh(bad_3mf)
            raise AssertionError("Expected open mesh preflight failure")
        except ValueError:
            pass
        try:
            validate_bambu_3mf_parity(bad_3mf)
            raise AssertionError("Expected Bambu parity failure")
        except ValueError:
            pass
        rep = build_lot_report_from_3mf(bad_3mf, source="sketch3d", model_id="self_test", profile_id="standard")
        errs = validate_lot_report_schema(rep)
        if errs:
            raise AssertionError(f"LOT_REPORT schema error: {errs}")
        jp, mp = write_lot_report_sidecars(rep, root)
        if not jp.is_file() or not mp.is_file():
            raise AssertionError("LOT_REPORT sidecar emission failed")
    print("[PASS] verify_slicer.py --self-test passed (mesh preflight + Bambu parity + LOT_REPORT sidecar)")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description="SKETCH3D OrcaSlicer-First Headless Verifier")
    p.add_argument("--self-test", action="store_true", help="Run deterministic preflight & parity self-test")
    p.add_argument("--threemf", default=None, help="Input .3mf path")
    p.add_argument("--outputdir", "--output-dir", dest="outputdir", default="out/orca_slice", help="Output directory")
    p.add_argument("--out-3mf", default="sliced.gcode.3mf", help="Exported .gcode.3mf basename")
    p.add_argument("--slicer", default="orca", choices=["orca", "bambu", "orcaslicer", "bambu_studio"])
    p.add_argument("--orca-cli", default=None)
    p.add_argument("--bambu-cli", default=None)
    p.add_argument("--datadir", default=None)
    p.add_argument("--arrange", type=int, default=0)
    p.add_argument("--slice", dest="slice_plate", default="0")
    p.add_argument("--load-settings", action="append", default=[])
    p.add_argument("--load-filaments", action="append", default=[])
    p.add_argument("--no-lot-report", action="store_true", help="Skip LOT_REPORT sidecar generation")
    p.add_argument("--output", default=None, help="Optional JSON report path")
    args = p.parse_args()

    if args.self_test:
        return _run_self_test()
    if not args.threemf:
        p.error("--threemf is required unless --self-test is set")
    rep = slice_and_verify(args)
    if args.output:
        out_p = Path(args.output)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(rep, indent=2), encoding="utf-8")
    print(json.dumps(rep, indent=2))
    return 0 if rep["verdict"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
