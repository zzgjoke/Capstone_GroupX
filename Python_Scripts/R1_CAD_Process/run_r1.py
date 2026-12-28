#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R1 one-command entry: layout DXF generation (optional) + geometry verification + tests.

Usage (from repository root or Python_Scripts/R1_CAD_Process/):
    python Python_Scripts/R1_CAD_Process/run_r1.py
    python Python_Scripts/R1_CAD_Process/run_r1.py --regenerate
    python Python_Scripts/R1_CAD_Process/run_r1.py --no-tests
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO_ROOT = ROOT.parents[1]
CAD_DIR = REPO_ROOT / "CAD_Models" / "R1_CAD_Process"
DOC_DIR = REPO_ROOT / "Documentation" / "R1_CAD_Process"
PY = sys.executable


def run_step(title: str, args: list[str]) -> int:
    print(f"\n=== {title} ===", flush=True)
    print("$", " ".join(args), flush=True)
    proc = subprocess.run(args, cwd=str(ROOT))
    print(f"--- exit={proc.returncode} ---", flush=True)
    return proc.returncode


def main() -> int:
    ap = argparse.ArgumentParser(description="R1 standalone geometry workflow")
    ap.add_argument("--regenerate", action="store_true",
                    help="regenerate CAD_Models/R1_CAD_Process/factory_layout.dxf from generate_factory_dxf.py first")
    ap.add_argument("--no-tests", action="store_true", help="skip unittest discovery")
    args = ap.parse_args()

    failed: list[str] = []
    if args.regenerate:
        rc = run_step("Regenerate factory layout DXF", [
            PY, str(ROOT / "tools" / "generate_factory_dxf.py"),
            "--out", str(CAD_DIR / "factory_layout.dxf"),
        ])
        if rc != 0:
            failed.append("generate_factory_dxf")
    rc = run_step("Verify layout geometry -> Documentation/R1_CAD_Process/", [
        PY, str(ROOT / "tools" / "verify_layout_geometry.py"),
        "--out-dir", str(DOC_DIR),
    ])
    if rc != 0:
        failed.append("verify_layout_geometry")
    else:
        rec_path = DOC_DIR / "几何校验记录.json"
        try:
            rec = json.loads(rec_path.read_text(encoding="utf-8"))
            s = rec["summary"]
            print(f"     {rec['overall_status']}: {s['pass']} PASS / {s['warn']} WARN / "
                  f"{s['fail']} FAIL, total={s['checks_total']}")
        except Exception as exc:  # pragma: no cover - defensive print only
            print(f"     (could not read summary: {exc})")
    if not args.no_tests:
        if run_step("R1 unit tests", [
            PY, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py",
        ]) != 0:
            failed.append("R1 unit tests")
    if failed:
        print("\n[FAIL] " + "; ".join(failed))
        return 1
    print("\n[OK] R1 checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
