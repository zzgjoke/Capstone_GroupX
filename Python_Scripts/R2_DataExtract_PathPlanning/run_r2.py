#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R2 one-command entry: DXF extraction + CSV export + A* road routing + tests.

Usage (from repository root or Python_Scripts/R2_DataExtract_PathPlanning/):
    python Python_Scripts/R2_DataExtract_PathPlanning/run_r2.py
    python Python_Scripts/R2_DataExtract_PathPlanning/run_r2.py --skip-extract
    python Python_Scripts/R2_DataExtract_PathPlanning/run_r2.py --no-tests
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO_ROOT = ROOT.parents[1]
CAD_DIR = REPO_ROOT / "CAD_Models" / "R2_DataExtract_PathPlanning"
OUT_DIR = REPO_ROOT / "Output_Data" / "R2_DataExtract_PathPlanning"
PY = sys.executable


def run_step(title: str, args: list[str]) -> int:
    print(f"\n=== {title} ===", flush=True)
    print("$", " ".join(args), flush=True)
    proc = subprocess.run(args, cwd=str(ROOT))
    print(f"--- exit={proc.returncode} ---", flush=True)
    return proc.returncode


def main() -> int:
    ap = argparse.ArgumentParser(description="R2 standalone pipeline + tests")
    ap.add_argument("--skip-extract", action="store_true",
                    help="reuse Output_Data/R2_DataExtract_PathPlanning/factory_data.extracted.json")
    ap.add_argument("--no-tests", action="store_true", help="skip unittest discovery")
    args = ap.parse_args()

    steps: list[tuple[str, list[str]]] = []
    if not args.skip_extract:
        steps.append(("1/4 Extract factory layout from DXF (raw snapshot)", [
            PY, str(ROOT / "scripts" / "extract_factory.py"),
            "--dxf", str(CAD_DIR / "factory_layout.dxf"),
            "--out", str(OUT_DIR / "factory_data.extracted.json"),
        ]))
    steps.extend([
        ("2/4 Export workstations + AGV road-network CSV", [
            PY, str(ROOT / "scripts" / "dxf_to_csv.py"),
            "--dxf", str(CAD_DIR / "factory_layout.dxf"),
            "--out-dir", str(OUT_DIR),
        ]),
        ("3/4 A* route + smoothing demo: AGV-DEPOT -> WH-D", [
            PY, str(ROOT / "scripts" / "road_astar.py"),
            "--start", "AGV-DEPOT", "--goal", "WH-D",
            "--out", str(OUT_DIR / "road_route_demo.json"),
        ]),
        ("4/4 A* route + smoothing demo: CONV-IN -> WH-B", [
            PY, str(ROOT / "scripts" / "road_astar.py"),
            "--start", "CONV-IN", "--goal", "WH-B",
            "--out", str(OUT_DIR / "road_route_conv_to_whb.json"),
        ]),
    ])
    if not args.no_tests:
        steps.append(("R2 unit tests", [
            PY, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py",
        ]))

    failed: list[str] = []
    for title, cmd in steps:
        if run_step(title, cmd) != 0:
            failed.append(title)
    if failed:
        print("\n[FAIL] " + "; ".join(failed))
        return 1
    print("\n[OK] R2 checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
