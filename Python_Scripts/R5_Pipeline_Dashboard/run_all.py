#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R5 one-command entry: end-to-end digital-twin pipeline + system validation.

Runs inside the R5 site root:
    1. Capstone3/scripts/run_digital_twin.py  (DXF -> data -> 3x A* -> MQTT
       broker/dashboard/processor/CAD sync/simulator -> CNC-02 alarm -> A* replan)
    2. Capstone3/scripts/validate_system.py --require-docs  (automated acceptance)

Both child processes are launched with cwd = R5_Pipeline_Dashboard/Capstone3 so
their relative ROOT assumptions stay identical to the original Capstone 3 project.

Usage (from R5_Pipeline_Dashboard/):
    python run_all.py
    python run_all.py --ticks 12 --interval 0.3 --mqtt-port 18830 --dash-port 15055
    python run_all.py --runtime-only          # validation without --require-docs
    python run_all.py --skip-validate
    python run_all.py --dry-run
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CAPSTONE3 = ROOT / "Capstone3"
PIPELINE_SCRIPT = CAPSTONE3 / "scripts" / "run_digital_twin.py"
VALIDATE_SCRIPT = CAPSTONE3 / "scripts" / "validate_system.py"


def build_pipeline_command(
    *,
    host: str = "127.0.0.1",
    mqtt_port: int = 1883,
    dash_port: int = 5055,
    ticks: int = 24,
    interval: float = 0.5,
    seed: int = 42,
    fault_device: str = "CNC-02",
    fault_start: int = 4,
    fault_cycles: int = 9,
    autocad: bool = False,
    python: str | None = None,
) -> list[str]:
    """Pure builder for the run_digital_twin.py subprocess command line."""
    cmd = [
        python or sys.executable, str(PIPELINE_SCRIPT),
        "--host", str(host),
        "--mqtt-port", str(int(mqtt_port)),
        "--dash-port", str(int(dash_port)),
        "--ticks", str(int(ticks)),
        "--interval", str(float(interval)),
        "--seed", str(int(seed)),
        "--fault-device", str(fault_device),
        "--fault-start", str(int(fault_start)),
        "--fault-cycles", str(int(fault_cycles)),
    ]
    if autocad:
        cmd.append("--autocad")
    return cmd


def build_validation_command(*, require_docs: bool = True, python: str | None = None) -> list[str]:
    """Pure builder for the validate_system.py subprocess command line."""
    cmd = [python or sys.executable, str(VALIDATE_SCRIPT)]
    if require_docs:
        cmd.append("--require-docs")
    return cmd


def run_command(cmd: list[str], cwd: Path) -> int:
    """Run a child command in *cwd* and return its exit code (0 on success)."""
    print("$", subprocess.list2cmdline(cmd), f"(cwd={cwd})", flush=True)
    proc = subprocess.run(cmd, cwd=str(cwd))
    return int(proc.returncode)


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(
        description="R5 end-to-end pipeline: run_digital_twin.py + validate_system.py",
    )
    ap.add_argument("--host", default="127.0.0.1", help="bind/connect host (default 127.0.0.1)")
    ap.add_argument("--mqtt-port", type=int, default=1883, help="MQTT broker port (default 1883)")
    ap.add_argument("--dash-port", type=int, default=5055, help="dashboard HTTP port (default 5055)")
    ap.add_argument("--ticks", type=int, default=24, help="simulator ticks (default 24)")
    ap.add_argument("--interval", type=float, default=0.5, help="seconds per tick (default 0.5)")
    ap.add_argument("--seed", type=int, default=42, help="simulator random seed (default 42)")
    ap.add_argument("--fault-device", default="CNC-02", help="device that receives the fault (default CNC-02)")
    ap.add_argument("--fault-start", type=int, default=4, help="fault start tick (default 4)")
    ap.add_argument("--fault-cycles", type=int, default=9, help="fault duration in ticks (default 9)")
    ap.add_argument("--autocad", action="store_true", help="also attempt pyautocad COM sync")
    ap.add_argument("--skip-validate", action="store_true", help="stop after the pipeline, do not validate")
    ap.add_argument("--runtime-only", action="store_true",
                    help="validate without --require-docs (PDF/MP4/peer-review become warnings)")
    ap.add_argument("--dry-run", action="store_true", help="print commands without running them")
    return ap.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = _parse_args(argv)
    pipeline_cmd = build_pipeline_command(
        host=args.host, mqtt_port=args.mqtt_port, dash_port=args.dash_port,
        ticks=args.ticks, interval=args.interval, seed=args.seed,
        fault_device=args.fault_device, fault_start=args.fault_start,
        fault_cycles=args.fault_cycles, autocad=args.autocad,
    )
    validation_cmd = build_validation_command(require_docs=not args.runtime_only)

    if args.dry_run:
        print("[dry-run] pipeline  :", subprocess.list2cmdline(pipeline_cmd))
        if not args.skip_validate:
            print("[dry-run] validation:", subprocess.list2cmdline(validation_cmd))
        return 0

    for required in (PIPELINE_SCRIPT, VALIDATE_SCRIPT):
        if not required.exists():
            print(f"[FAIL] missing script: {required}", flush=True)
            return 1

    print("\n=== 1/2 End-to-end digital-twin pipeline ===", flush=True)
    pipe_rc = run_command(pipeline_cmd, CAPSTONE3)
    if pipe_rc != 0:
        print(f"\n[FAIL] pipeline exited with code {pipe_rc}; validation skipped.", flush=True)
        return pipe_rc if pipe_rc > 0 else 1

    if args.skip_validate:
        print("\n[OK] pipeline finished (validation skipped).", flush=True)
        return 0

    print("\n=== 2/2 System acceptance validation ===", flush=True)
    val_rc = run_command(validation_cmd, CAPSTONE3)
    if val_rc != 0:
        print(f"\n[FAIL] validation exited with code {val_rc}.", flush=True)
        return val_rc if val_rc > 0 else 1
    print("\n[OK] R5 pipeline + validation passed.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
