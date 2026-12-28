#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R3 one-command entry: MES JSON -> multi-AGV dispatch -> optimizers -> tests.

Usage (from repository root or Python_Scripts/R3_DataOrg_Dispatch/):
    python Python_Scripts/R3_DataOrg_Dispatch/run_r3.py
    python Python_Scripts/R3_DataOrg_Dispatch/run_r3.py --skip-optimizers --no-tests
    python Python_Scripts/R3_DataOrg_Dispatch/run_r3.py --rebuild-data
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO_ROOT = ROOT.parents[1]
PY = sys.executable


def run_step(title: str, args: list[str]) -> int:
    print(f"\n=== {title} ===", flush=True)
    print("$", " ".join(args), flush=True)
    proc = subprocess.run(args, cwd=str(ROOT))
    print(f"--- exit={proc.returncode} ---", flush=True)
    return proc.returncode


def main() -> int:
    ap = argparse.ArgumentParser(description="R3 standalone pipeline + tests")
    ap.add_argument("--rebuild-data", action="store_true",
                    help="re-run data_model.enrich on Output_Data/R3_DataOrg_Dispatch/factory_data.json first")
    ap.add_argument("--skip-optimizers", action="store_true",
                    help="only build map.json/tasks.json + run multi-AGV dispatch")
    ap.add_argument("--no-tests", action="store_true", help="skip unittest discovery")
    args = ap.parse_args()

    scripts = ROOT / "scripts"
    out = REPO_ROOT / "Output_Data" / "R3_DataOrg_Dispatch"
    runtime = out / "runtime"
    steps: list[tuple[str, list[str]]] = []
    if args.rebuild_data:
        steps.append(("0/4 Rebuild data model (idempotent on enriched sample)", [
            PY, str(scripts / "data_model.py"), "--factory", str(out / "factory_data.json"),
        ]))
    steps.append(("1/4 CSV -> MES map.json + tasks.json", [
        PY, str(scripts / "csv_to_mes_json.py"),
        "--stations", str(out / "workstations.csv"),
        "--nodes", str(out / "agv_nodes.csv"),
        "--edges", str(out / "agv_edges.csv"),
        "--factory", str(out / "factory_data.json"),
        "--out-dir", str(out),
    ]))
    steps.append(("2/4 Multi-AGV task assignment + conflict/wait dispatch (2 AGVs)", [
        PY, str(scripts / "multi_agv_dispatch.py"),
        "--map", str(out / "map.json"), "--tasks", str(out / "tasks.json"),
        "--out-dir", str(out), "--agvs", "2", "--starts", "AGV-DEPOT,CHG-02",
    ]))
    if not args.skip_optimizers:
        steps.append(("3/4 A* production scheduling (8 orders / 32 operations)", [
            PY, str(scripts / "schedule_optimizer.py"),
            "--factory", str(out / "factory_data.json"),
            "--process-plan", str(out / "process_plan.csv"),
            "--out", str(out / "schedule.csv"), "--no-summary",
            "--result-json", str(runtime / "schedule_result.json"),
        ]))
        steps.append(("4/4 A* warehouse / AGV sequencing (12 tasks)", [
            PY, str(scripts / "warehouse_optimizer.py"),
            "--factory", str(out / "factory_data.json"),
            "--out", str(out / "warehouse_sequence.csv"), "--no-summary",
            "--result-json", str(runtime / "warehouse_result.json"),
        ]))
    if not args.no_tests:
        steps.append(("R3 unit tests", [
            PY, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py",
        ]))

    failed: list[str] = []
    for title, cmd in steps:
        if run_step(title, cmd) != 0:
            failed.append(title)
    if failed:
        print("\n[FAIL] " + "; ".join(failed))
        return 1
    print("\n[OK] R3 checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
