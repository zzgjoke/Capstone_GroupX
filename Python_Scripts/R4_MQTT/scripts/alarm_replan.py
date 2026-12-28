#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Alarm-driven device disable + automatic re-optimization (Capstone 3).

Single responsibility: turn one alarm event into an auditable replan record.
This module NEVER imports the optimizer internals.  It talks to them through
their public CLI + file contracts (JSON in / CSV+JSON out):

    process_optimizer.py --disabled ... --out process_plan_replanned.csv --result-json ...
    schedule_optimizer.py --process-plan ... --disabled ... --out schedule_replanned.csv --result-json ...

Steps:
  1. the alarmed machine is disabled (excluded from all eligible machine sets),
  2. A* process routing is re-run for all order families (subprocess + CSV/JSON),
  3. A* production scheduling is re-run on the new routes (subprocess + CSV/JSON),
  4. the new plan is written to Output_Data/R4_MQTT/*_replanned.csv,
  5. an auditable event is appended to Output_Data/R4_MQTT/replan_log.csv.

Standalone (from repository root):
    python Python_Scripts/R4_MQTT/scripts/alarm_replan.py --device CNC-02 --metric vibration --value 5.9 --threshold 4.5
"""
from __future__ import annotations

import argparse
import csv
import json
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
SCRIPTS = ROOT / "scripts"

OUT_DIR = REPO_ROOT / "Output_Data" / "R4_MQTT"
SUMMARY_PATH = OUT_DIR / "runtime" / "optimization_summary.json"
REPLAN_LOG_PATH = OUT_DIR / "replan_log.csv"

REPLAN_FIELDS = [
    "event_id", "timestamp", "trigger_sensor", "trigger_metric", "trigger_value",
    "threshold", "target_device", "action", "disabled_machines", "affected_orders",
    "old_process_cost", "replanned_process_cost", "old_makespan_min",
    "replanned_makespan_min", "replan_baseline_greedy_makespan_min",
    "improvement_vs_replan_greedy_pct", "schedule_file", "process_file", "details",
]

EMPTY_TRIGGER = {"sensor_id": "", "metric": "auto", "value": "", "threshold": ""}


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _display_path(path: Path, root: Path = REPO_ROOT) -> str:
    try:
        return path.resolve().relative_to(root.resolve()).as_posix()
    except Exception:
        return str(path)


def _old_routes_from_plan(path: Path) -> dict[str, tuple[str, str]]:
    routes: dict[str, tuple[str, str]] = {}
    if not path.exists():
        return routes
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        m: dict[str, dict[str, str]] = {}
        for row in csv.DictReader(fh):
            if row.get("operation") in ("OP10", "OP20"):
                m.setdefault(row["order_id"], {})[row["operation"]] = row["machine_id"]
    for oid, r in m.items():
        if "OP10" in r and "OP20" in r:
            routes[oid] = (r["OP10"], r["OP20"])
    return routes


def _next_event_id(log_path: Path) -> str:
    n = 0
    if log_path.exists():
        try:
            with log_path.open("r", encoding="utf-8-sig", newline="") as fh:
                n = sum(1 for _ in csv.DictReader(fh))
        except Exception:
            n = 0
    return f"REPLAN-{n + 1:03d}"


def _run_cli(cmd: list[str], cwd: Path, timeout: float) -> None:
    """Default subprocess runner: fail loudly with captured stderr/stdout."""
    proc = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True, timeout=timeout)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()[-600:]
        raise RuntimeError(f"subprocess failed ({proc.returncode}): {' '.join(cmd)} :: {detail}")


def build_process_command(
    *,
    python: str,
    scripts_dir: Path,
    factory_path: Path,
    disabled: set[str],
    out_csv: Path,
    result_json: Path,
) -> list[str]:
    """CLI contract for the process route optimizer (pure command builder)."""
    return [
        python, str(Path(scripts_dir) / "process_optimizer.py"),
        "--factory", str(factory_path),
        "--disabled", ",".join(sorted(disabled)),
        "--out", str(out_csv),
        "--no-summary",
        "--result-json", str(result_json),
    ]


def build_schedule_command(
    *,
    python: str,
    scripts_dir: Path,
    factory_path: Path,
    disabled: set[str],
    process_plan: Path,
    out_csv: Path,
    result_json: Path,
) -> list[str]:
    """CLI contract for the production scheduler (pure command builder)."""
    return [
        python, str(Path(scripts_dir) / "schedule_optimizer.py"),
        "--factory", str(factory_path),
        "--process-plan", str(process_plan),
        "--disabled", ",".join(sorted(disabled)),
        "--out", str(out_csv),
        "--no-summary",
        "--result-json", str(result_json),
    ]


def _build_routes(factory: dict, picks: dict) -> dict[str, dict[str, str]]:
    routes: dict[str, dict[str, str]] = {}
    for order in factory["work_orders"]:
        pair = picks[order["family"]]
        routes[order["order_id"]] = {
            "OP10": pair[0], "OP20": pair[1], "OP30": "CMM-01", "OP40": "CONV-01",
        }
    return routes


def build_replan_event(
    *,
    target_device: str,
    trigger: dict,
    disabled: set[str],
    old_routes: dict[str, tuple[str, str]],
    new_routes: dict[str, dict[str, str]],
    old_process_cost,
    old_makespan,
    process_summary: dict,
    schedule_summary: dict,
    process_file: Path,
    schedule_file: Path,
    event_id: str,
    timestamp: str | None = None,
    root: Path = REPO_ROOT,
) -> dict:
    """Pure event builder: every input is plain data, output is one CSV row."""
    new_routes_simple = {oid: (r["OP10"], r["OP20"]) for oid, r in new_routes.items()}
    affected = sorted(oid for oid in new_routes_simple if old_routes.get(oid) != new_routes_simple[oid])
    if not affected:
        affected = sorted(new_routes)
    return {
        "event_id": event_id,
        "timestamp": timestamp or now_iso(),
        "trigger_sensor": trigger.get("sensor_id", target_device),
        "trigger_metric": trigger.get("metric", "auto"),
        "trigger_value": trigger.get("value", ""),
        "threshold": trigger.get("threshold", ""),
        "target_device": target_device,
        "action": "DISABLE_DEVICE_AND_REOPTIMIZE",
        "disabled_machines": "|".join(sorted(disabled)),
        "affected_orders": "|".join(affected),
        "old_process_cost": old_process_cost,
        "replanned_process_cost": process_summary["astar_cost"],
        "old_makespan_min": old_makespan,
        "replanned_makespan_min": schedule_summary["astar_makespan_min"],
        "replan_baseline_greedy_makespan_min": schedule_summary["baseline_makespan_min"],
        "improvement_vs_replan_greedy_pct": schedule_summary["improvement_pct"],
        "schedule_file": _display_path(schedule_file, root),
        "process_file": _display_path(process_file, root),
        "details": json.dumps({
            "astar_routes": process_summary["astar_routes"],
            "replanned_sequence": schedule_summary["astar_sequence"],
            "replan_makespan_saving_min": schedule_summary["saving_min"],
            "schedule_replanned_rows": schedule_summary["rows"],
        }, ensure_ascii=False),
    }


def append_replan_log(log_path: Path, event: dict) -> None:
    log_path.parent.mkdir(parents=True, exist_ok=True)
    exists = log_path.exists() and log_path.stat().st_size > 0
    with log_path.open("a", newline="", encoding="utf-8-sig") as fh:
        writer = csv.DictWriter(fh, fieldnames=REPLAN_FIELDS)
        if not exists:
            writer.writeheader()
        writer.writerow(event)


def execute_replan(
    target_device: str,
    trigger: dict | None = None,
    *,
    extra_disabled: set[str] | None = None,
    out_dir: Path = OUT_DIR,
    summary_path: Path = SUMMARY_PATH,
    factory_path: Path | None = None,
    scripts_dir: Path = SCRIPTS,
    root: Path = REPO_ROOT,
    result_json: Path | None = None,
    runner: Callable[[list[str]], None] | None = None,
    timeout: float = 240.0,
) -> dict:
    """Disable target_device, re-optimize via CLI contracts, append replan log."""
    trigger = dict(trigger or {})
    out_dir = Path(out_dir)
    factory_path = Path(factory_path) if factory_path is not None else out_dir / "factory_data.json"
    factory = json.loads(factory_path.read_text(encoding="utf-8"))
    disabled = {target_device} | set(extra_disabled or [])
    run = runner or (lambda cmd: _run_cli(cmd, root, timeout))

    old_summary = {}
    summary_path = Path(summary_path)
    if summary_path.exists():
        try:
            old_summary = json.loads(summary_path.read_text(encoding="utf-8"))
        except Exception:
            old_summary = {}
    old_routes = _old_routes_from_plan(out_dir / "process_plan.csv")
    old_makespan = old_summary.get("schedule", {}).get("astar_makespan_min", "")
    old_process_cost = old_summary.get("process_route", {}).get("astar_cost", "")

    proc_file = out_dir / "process_plan_replanned.csv"
    sched_file = out_dir / "schedule_replanned.csv"
    with tempfile.TemporaryDirectory(prefix="capstone3_replan_") as tmp:
        tmp_dir = Path(tmp)
        proc_result_path = tmp_dir / "process_result.json"
        sched_result_path = tmp_dir / "schedule_result.json"

        # 1) route re-optimization with disabled CNC (CLI + JSON/CSV contract)
        run(build_process_command(
            python=sys.executable, scripts_dir=scripts_dir, factory_path=factory_path,
            disabled=disabled, out_csv=proc_file, result_json=proc_result_path,
        ))
        proc_contract = json.loads(proc_result_path.read_text(encoding="utf-8"))
        proc_summary = proc_contract["summary"]
        routes = _build_routes(factory, proc_contract["astar_picks"])

        # 2) schedule re-optimization on the new CSV route plan (CLI + JSON/CSV contract)
        run(build_schedule_command(
            python=sys.executable, scripts_dir=scripts_dir, factory_path=factory_path,
            disabled=disabled, process_plan=proc_file, out_csv=sched_file,
            result_json=sched_result_path,
        ))
        sched_contract = json.loads(sched_result_path.read_text(encoding="utf-8"))
        sched_summary = sched_contract["summary"]

    log_path = out_dir / "replan_log.csv"
    event = build_replan_event(
        target_device=target_device, trigger=trigger, disabled=disabled,
        old_routes=old_routes, new_routes=routes,
        old_process_cost=old_process_cost, old_makespan=old_makespan,
        process_summary=proc_summary, schedule_summary=sched_summary,
        process_file=proc_file, schedule_file=sched_file,
        event_id=_next_event_id(log_path), root=root,
    )
    append_replan_log(log_path, event)

    result = {
        "event": event,
        "routes": routes,
        "process": {"summary": proc_summary},
        "schedule": {"summary": sched_summary},
        "disabled": sorted(disabled),
    }
    if result_json is not None:
        result_path = Path(result_json)
        result_path.parent.mkdir(parents=True, exist_ok=True)
        result_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def main():
    ap = argparse.ArgumentParser(description="Disable alarmed CNC and re-optimize (A*)")
    ap.add_argument("--device", default="CNC-02")
    ap.add_argument("--sensor", default="")
    ap.add_argument("--metric", default="vibration")
    ap.add_argument("--value", type=float, default=5.8)
    ap.add_argument("--threshold", type=float, default=4.5)
    ap.add_argument("--extra-disabled", default="")
    ap.add_argument("--out-dir", default=str(OUT_DIR))
    ap.add_argument("--summary", default=str(SUMMARY_PATH))
    ap.add_argument("--result-json", default="", help="optional JSON contract for the caller")
    ap.add_argument("--timeout", type=float, default=240.0)
    args = ap.parse_args()
    extra = {x.strip() for x in args.extra_disabled.split(",") if x.strip()}
    out_dir = Path(args.out_dir)
    res = execute_replan(
        args.device,
        {"sensor_id": args.sensor or f"S-{args.device}-V", "metric": args.metric,
         "value": args.value, "threshold": args.threshold},
        extra_disabled=extra,
        out_dir=out_dir,
        summary_path=Path(args.summary),
        result_json=Path(args.result_json) if args.result_json else None,
        timeout=args.timeout,
    )
    ev = res["event"]
    print(f"[OK] {ev['event_id']}: disabled {ev['disabled_machines']} -> replan")
    print(f"     affected orders: {ev['affected_orders']}")
    print(f"     process cost {ev['old_process_cost']} -> {ev['replanned_process_cost']}")
    print(f"     makespan {ev['old_makespan_min']} -> {ev['replanned_makespan_min']} min "
          f"(replan greedy {ev['replan_baseline_greedy_makespan_min']} min, "
          f"A* saving {ev['improvement_vs_replan_greedy_pct']}%)")
    print(f"     log -> {out_dir / 'replan_log.csv'}")


if __name__ == "__main__":
    main()
