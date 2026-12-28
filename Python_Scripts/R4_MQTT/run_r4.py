#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R4 one-command entry: AGV MQTT embedded-broker demo + R4 unit tests.

Usage (from repository root or Python_Scripts/R4_MQTT/):
    python Python_Scripts/R4_MQTT/run_r4.py
    python Python_Scripts/R4_MQTT/run_r4.py --no-tests
    python Python_Scripts/R4_MQTT/run_r4.py --no-demo
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def run_step(title: str, cmd: list[str]) -> int:
    print(f"\n=== {title} ===", flush=True)
    print("$", " ".join(cmd), flush=True)
    proc = subprocess.run(cmd, cwd=str(ROOT))
    print(f"--- exit={proc.returncode} ---", flush=True)
    return proc.returncode


def main() -> int:
    ap = argparse.ArgumentParser(description="R4 standalone demo + tests")
    ap.add_argument("--no-demo", action="store_true", help="skip the embedded-broker AGV demo")
    ap.add_argument("--no-tests", action="store_true", help="skip unittest discovery")
    ap.add_argument("--max-tasks", type=int, default=4)
    args = ap.parse_args()

    failed: list[str] = []
    if not args.no_demo:
        rc = run_step("AGV MQTT bridge demo (embedded broker, 127.0.0.1:0)", [
            sys.executable, str(ROOT / "scripts" / "mqtt_agv_bridge.py"),
            "--demo", "--max-tasks", str(args.max_tasks),
        ])
        if rc != 0:
            failed.append("mqtt_agv_bridge demo")
    if not args.no_tests:
        rc = run_step("R4 unit tests", [
            sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py",
        ])
        if rc != 0:
            failed.append("R4 unit tests")
    if failed:
        print("\n[FAIL] " + ", ".join(failed))
        return 1
    if args.no_demo and args.no_tests:
        print("Nothing to do (both --no-demo and --no-tests).")
        return 0
    print("\n[OK] R4 checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
