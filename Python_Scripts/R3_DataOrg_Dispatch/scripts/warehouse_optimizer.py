#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""A* warehouse inbound/outbound (AGV) sequence optimization.

12 transfer tasks (6 INBOUND conveyor->zone, 6 OUTBOUND zone->conveyor outbound
point) are served by one AGV starting and ending at AGV-DEPOT.  Travel uses
rectilinear (Manhattan) distances in metres.  Urgent tasks that are executed
after their deadline slot incur a soft penalty (80 equivalent metres) so the
route must trade travel distance against due-slot adherence.

A* state = (served_task_mask, last_task_index); g = travel metres + penalties;
h = admissible lower bound on the path from the current drop-off through the
remaining tasks and back to the depot.  Baseline = nearest-neighbour greedy
(urgency-blind).  Output: Output_Data/R3_DataOrg_Dispatch/warehouse_sequence.csv.
"""
from __future__ import annotations

import argparse
import csv
import heapq
import itertools
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R3_DataOrg_Dispatch"
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
from astar_core import astar_search  # noqa: E402

FACTORY_PATH = OUT_DIR / "factory_data.json"
OUT_PATH = OUT_DIR / "warehouse_sequence.csv"
SUMMARY_PATH = OUT_DIR / "runtime" / "optimization_summary.json"
URGENT_PENALTY_M = 80.0
TIME_SCALE = 4.0  # display minutes = metres / 45 m/min * 4 (allows service + handling time)


def md(a, b) -> float:
    return round(abs(a[0] - b[0]) + abs(a[1] - b[1]), 3)


def build_instance(factory: dict) -> dict:
    tasks = factory["warehouse_tasks"]
    depot_loc = factory["transport"]["locations"]["AGV-DEPOT"]
    depot = (round(depot_loc["x_m"], 3), round(depot_loc["y_m"], 3))
    speed = float(factory["transport"]["speed_m_per_min"])
    n = len(tasks)
    pickup = [(t["pickup_xy_m"][0], t["pickup_xy_m"][1]) for t in tasks]
    dropoff = [(t["dropoff_xy_m"][0], t["dropoff_xy_m"][1]) for t in tasks]
    travel = [[md(pickup[i], dropoff[i]) for i in range(n)] for _ in range(n)]  # placeholder overwritten below
    in_leg = [md(pickup[i], dropoff[i]) for i in range(n)]
    from_depot = [md(depot, pickup[i]) for i in range(n)]
    to_depot = [md(dropoff[i], depot) for i in range(n)]
    between = [[md(dropoff[i], pickup[j]) for j in range(n)] for i in range(n)]
    return {
        "tasks": tasks, "depot": depot, "n": n, "pickup": pickup, "dropoff": dropoff,
        "in_leg": in_leg, "from_depot": from_depot, "to_depot": to_depot, "between": between,
        "speed_m_per_min": speed,
    }


def task_penalty(task: dict, step_no: int) -> float:
    if task.get("urgent") and step_no > int(task.get("deadline_slot", 99)):
        return URGENT_PENALTY_M
    return 0.0


def decode_sequence(seq: list[int], inst: dict, *, baseline_rank: dict | None = None) -> dict:
    tasks = inst["tasks"]
    n = len(seq)
    cur = inst["depot"]
    log = []
    cum_m = 0.0
    cum_min = 0.0
    penalty_total = 0.0
    for step_no, ti in enumerate(seq, 1):
        if ti < 0:
            prev_leg = inst["from_depot"][ti]
            continue
        prev_leg = md(cur, inst["pickup"][ti])
        leg = prev_leg + inst["in_leg"][ti]
        pen = task_penalty(tasks[ti], step_no)
        start_min = cum_min + prev_leg / inst["speed_m_per_min"] * TIME_SCALE
        service = float(tasks[ti].get("service_min", 1.5))
        end_min = start_min + service
        cum_m += leg
        cum_min = end_min + inst["in_leg"][ti] / inst["speed_m_per_min"] * TIME_SCALE * 0.15
        penalty_total += pen
        log.append({
            "task": tasks[ti], "step_no": step_no, "prev_leg_m": prev_leg,
            "in_leg_m": inst["in_leg"][ti], "leg_m": leg, "penalty_m": pen,
            "cumulative_m": cum_m, "start_min": start_min, "end_min": end_min,
        })
        cur = inst["dropoff"][ti]
    return_leg = md(cur, inst["depot"])
    cum_m += return_leg
    cum_min += return_leg / inst["speed_m_per_min"] * TIME_SCALE
    log.append({
        "return": True, "step_no": n + 1, "prev_leg_m": return_leg, "in_leg_m": 0.0,
        "leg_m": return_leg, "penalty_m": 0.0, "cumulative_m": cum_m,
        "start_min": cum_min, "end_min": cum_min,
    })
    return {
        "log": log, "travel_m": round(cum_m, 3), "penalty_m": round(penalty_total, 3),
        "cost_m": round(cum_m + penalty_total, 3), "return_leg_m": round(return_leg, 3),
        "end_min": round(cum_min, 2), "seq": list(seq),
    }


def greedy_nearest(inst: dict) -> list[int]:
    tasks = inst["tasks"]
    n = inst["n"]
    cur = inst["depot"]
    remaining = set(range(n))
    seq = []
    while remaining:
        best = min(
            remaining,
            key=lambda i: (md(cur, inst["pickup"][i]) + inst["in_leg"][i], tasks[i]["task_id"]),
        )
        seq.append(best)
        cur = inst["dropoff"][best]
        remaining.remove(best)
    return seq


def optimize_warehouse(factory: dict) -> dict:
    inst = build_instance(factory)
    tasks = inst["tasks"]
    n = inst["n"]
    full_mask = (1 << n) - 1
    base_seq = greedy_nearest(inst)
    base = decode_sequence(base_seq, inst)

    # --- exact A* on (mask, last) ---
    # State values are encoded as (mask, last_index+1); last=-1 is depot start.
    start = (0, -1)

    def heuristic(state):
        mask, last = state
        remaining = [i for i in range(n) if not (mask >> i) & 1]
        if not remaining:
            return 0.0
        cur = inst["depot"] if last < 0 else inst["dropoff"][last]
        # Any completion route must first serve some r then eventually return to depot.
        return min(
            md(cur, inst["pickup"][r]) + inst["in_leg"][r] + inst["to_depot"][r]
            for r in remaining
        )

    def successors(state):
        mask, last = state
        step_no = mask.bit_count() + 1
        cur = inst["depot"] if last < 0 else inst["dropoff"][last]
        out = []
        for j in range(n):
            if (mask >> j) & 1:
                continue
            nmask = mask | (1 << j)
            step = md(cur, inst["pickup"][j]) + inst["in_leg"][j] + task_penalty(tasks[j], step_no)
            if nmask == full_mask:
                step += inst["to_depot"][j]
            out.append(((nmask, j), round(step, 6), j))
        return out

    res = astar_search(
        start, successors, heuristic,
        lambda s: s[0] == full_mask,
    )
    if not res.found:
        raise RuntimeError("warehouse A* failed")
    astar_seq = list(res.path)
    astar = decode_sequence(astar_seq, inst)
    base_rank = {ti: i + 1 for i, ti in enumerate(base_seq)}
    astar_rank = {ti: i + 1 for i, ti in enumerate(astar_seq)}

    rows = []
    for entry in astar["log"]:
        if entry.get("return"):
            continue
        t = entry["task"]
        ti = tasks.index(t)
        b_entry = next(x for x in base["log"] if not x.get("return") and x["task"]["task_id"] == t["task_id"])
        rows.append({
            "sequence": entry["step_no"],
            "task_id": t["task_id"],
            "type": t["type"],
            "order_id": t["order_id"],
            "item": t["item"],
            "qty": t["qty"],
            "pickup": t["pickup"],
            "dropoff": t["dropoff"],
            "pickup_x_m": f"{t['pickup_xy_m'][0]:.2f}",
            "pickup_y_m": f"{t['pickup_xy_m'][1]:.2f}",
            "dropoff_x_m": f"{t['dropoff_xy_m'][0]:.2f}",
            "dropoff_y_m": f"{t['dropoff_xy_m'][1]:.2f}",
            "urgent": str(bool(t.get("urgent"))).upper(),
            "deadline_slot": t.get("deadline_slot", 99),
            "travel_from_prev_m": f"{entry['prev_leg_m']:.2f}",
            "task_travel_m": f"{entry['in_leg_m']:.2f}",
            "leg_total_m": f"{entry['leg_m']:.2f}",
            "service_min": f"{float(t.get('service_min', 1.5)):.2f}",
            "arrival_min": f"{entry['start_min']:.2f}",
            "finish_min": f"{entry['end_min']:.2f}",
            "urgency_penalty_m": f"{entry['penalty_m']:.1f}",
            "cumulative_m": f"{entry['cumulative_m']:.2f}",
            "baseline_sequence": base_rank[ti],
            "baseline_cumulative_m": f"{b_entry['cumulative_m']:.2f}",
            "baseline_urgency_penalty_m": f"{b_entry['penalty_m']:.1f}",
            "astar_total_cost_m": f"{astar['cost_m']:.2f}",
            "baseline_total_cost_m": f"{base['cost_m']:.2f}",
            "improvement_pct": f"{(base['cost_m'] - astar['cost_m']) / base['cost_m'] * 100.0:.2f}" if base['cost_m'] else "0.00",
        })

    summary = {
        "task": "warehouse_sequence",
        "objective": "AGV rectilinear travel metres + urgent deadline-slot penalty (80 equiv. metres)",
        "algorithm": "A* over (served-mask, last-task) with admissible return-to-depot lower bound",
        "num_tasks": n,
        "urgent_penalty_m": URGENT_PENALTY_M,
        "depot_m": list(inst["depot"]),
        "astar_sequence": [tasks[i]["task_id"] for i in astar_seq],
        "baseline_sequence": [tasks[i]["task_id"] for i in base_seq],
        "astar_total_cost_m": astar["cost_m"],
        "baseline_total_cost_m": base["cost_m"],
        "astar_travel_m": astar["travel_m"],
        "baseline_travel_m": base["travel_m"],
        "astar_penalty_m": astar["penalty_m"],
        "baseline_penalty_m": base["penalty_m"],
        "saving_m": round(base["cost_m"] - astar["cost_m"], 3),
        "improvement_pct": round((base["cost_m"] - astar["cost_m"]) / base["cost_m"] * 100.0, 2) if base["cost_m"] else 0.0,
        "astar_return_leg_m": astar["return_leg_m"],
        "baseline_return_leg_m": base["return_leg_m"],
        "astar_stats": res.stats.__dict__,
        "rows": len(rows),
    }
    return {"rows": rows, "summary": summary, "astar_sequence": astar_seq, "baseline_sequence": base_seq}


FIELDS = [
    "sequence", "task_id", "type", "order_id", "item", "qty", "pickup", "dropoff",
    "pickup_x_m", "pickup_y_m", "dropoff_x_m", "dropoff_y_m", "urgent", "deadline_slot",
    "travel_from_prev_m", "task_travel_m", "leg_total_m", "service_min", "arrival_min",
    "finish_min", "urgency_penalty_m", "cumulative_m", "baseline_sequence",
    "baseline_cumulative_m", "baseline_urgency_penalty_m", "astar_total_cost_m",
    "baseline_total_cost_m", "improvement_pct",
]


def save_result(result: dict, out_path: Path, update_summary: bool = True) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", newline="", encoding="utf-8-sig") as fh:
        writer = csv.DictWriter(fh, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(result["rows"])
    if update_summary:
        SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)
        all_sum = {}
        if SUMMARY_PATH.exists():
            try:
                all_sum = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
            except Exception:
                all_sum = {}
        all_sum["warehouse_sequence"] = result["summary"]
        SUMMARY_PATH.write_text(json.dumps(all_sum, ensure_ascii=False, indent=2), encoding="utf-8")


def write_result_json(result: dict, path: Path) -> None:
    """Write the machine-readable module contract (summary + chosen indices)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "module": "warehouse_optimizer",
        "summary": result["summary"],
        "astar_sequence": result["astar_sequence"],
        "baseline_sequence": result["baseline_sequence"],
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="A* warehouse / AGV sequence optimizer")
    ap.add_argument("--factory", default=str(FACTORY_PATH))
    ap.add_argument("--out", default=str(OUT_PATH))
    ap.add_argument("--no-summary", action="store_true")
    ap.add_argument("--result-json", default="", help="optional JSON contract for downstream modules")
    args = ap.parse_args()
    factory = json.loads(Path(args.factory).read_text(encoding="utf-8"))
    result = optimize_warehouse(factory)
    save_result(result, Path(args.out), update_summary=not args.no_summary)
    if args.result_json:
        write_result_json(result, Path(args.result_json))
    s = result["summary"]
    print(f"[OK] warehouse_sequence -> {args.out}")
    print(f"     A* cost={s['astar_total_cost_m']} m travel={s['astar_travel_m']} penalty={s['astar_penalty_m']}")
    print(f"     seq={s['astar_sequence']}")
    print(f"     greedy cost={s['baseline_total_cost_m']} m travel={s['baseline_travel_m']} penalty={s['baseline_penalty_m']}")
    print(f"     seq={s['baseline_sequence']}")
    print(f"     saving={s['saving_m']} m ({s['improvement_pct']}%) | expanded={s['astar_stats']['expanded']} rows={s['rows']}")


if __name__ == "__main__":
    main()
