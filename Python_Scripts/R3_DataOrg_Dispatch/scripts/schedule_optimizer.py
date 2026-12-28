#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""A* production scheduling for the Capstone 3 flexible job shop.

Each of the 8 work orders follows its A*-optimized process route:
    OP10 (CNC) -> OP20 (CNC) -> OP30 (CMM-01) -> OP40 (CONV-01)

The A* scheduler searches the order-permutation tree using a list-scheduling
decoder: each newly appended order is started on every fixed machine at the
earliest feasible time.  g is the partial makespan; h is an admissible lower
bound built from machine availability + remaining loads and each job's earliest
possible chain completion.  The greedy baseline sequences orders by EDD
(earliest due date, ties by HIGH priority / total work / order id).

Output: Output_Data/R3_DataOrg_Dispatch/schedule.csv (+ Output_Data/R3_DataOrg_Dispatch/runtime/optimization_summary.json)
Run (from repository root):
    python Python_Scripts/R3_DataOrg_Dispatch/scripts/schedule_optimizer.py
    python Python_Scripts/R3_DataOrg_Dispatch/scripts/schedule_optimizer.py --disabled CNC-02 --process-plan Output_Data/R3_DataOrg_Dispatch/process_plan_replanned.csv --out Output_Data/R3_DataOrg_Dispatch/schedule_replanned.csv
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R3_DataOrg_Dispatch"
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
from astar_core import astar_search  # noqa: E402

FACTORY_PATH = OUT_DIR / "factory_data.json"
PROCESS_PATH = OUT_DIR / "process_plan.csv"
OUT_PATH = OUT_DIR / "schedule.csv"
SUMMARY_PATH = OUT_DIR / "runtime" / "optimization_summary.json"
MACHINES = ["CNC-01", "CNC-02", "CNC-03", "CNC-04", "CMM-01", "CONV-01"]
SHIFT_START = "08:00"


def load_factory(path: Path = FACTORY_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def load_process_routes(path: Path, factory: dict) -> dict:
    """Read OP10/OP20 machine choices per order from process_plan.csv."""
    routes: dict[str, dict] = {}
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            oid = row["order_id"]
            routes.setdefault(oid, {})
            if row["operation"] in ("OP10", "OP20"):
                routes[oid][row["operation"]] = row["machine_id"]
    # fill fixed downstream and validate all orders
    for order in factory["work_orders"]:
        oid = order["order_id"]
        if oid not in routes or "OP10" not in routes[oid] or "OP20" not in routes[oid]:
            raise ValueError(f"process plan missing route for {oid}")
        routes[oid]["OP30"] = "CMM-01"
        routes[oid]["OP40"] = "CONV-01"
    return routes


def op_list(order: dict) -> list[tuple[str, str, float]]:
    ops = []
    for op in order["operations"]:
        ops.append((op["code"], op["op_seq"], 0.0))  # durations filled from route map
    return ops


def order_durations(order: dict, route: dict) -> list[tuple[str, str, float]]:
    """[(op_code, machine_id, duration_min)] for one order's fixed route."""
    out = []
    for op in order["operations"]:
        code = op["code"]
        machine = route[code]
        times = op["times_min"]
        if machine not in times:
            raise ValueError(f"{order['order_id']} {code}: machine {machine} has no processing time")
        out.append((code, machine, float(times[machine])))
    return out


def hhmm(minutes_from_shift: float) -> str:
    base = datetime.strptime(SHIFT_START, "%H:%M")
    t = base + timedelta(minutes=float(minutes_from_shift))
    return t.strftime("%H:%M")


def list_schedule(order_ids: list[str], routes: dict, orders: dict, machines: list[str]) -> dict:
    """Deterministic semi-active list schedule for a given order sequence."""
    avail = {m: 0.0 for m in machines}
    records: list[dict] = []
    for seq_rank, oid in enumerate(order_ids, 1):
        order = orders[oid]
        prev_end = 0.0
        for code, machine, dur in order_durations(order, routes[oid]):
            start = max(avail[machine], prev_end)
            end = start + dur
            avail[machine] = end
            prev_end = end
            records.append({
                "order_id": oid, "op_seq": code[2:], "operation": code,
                "machine_id": machine, "duration_min": dur,
                "start_min": start, "end_min": end, "seq_rank": seq_rank,
            })
    makespan = max(avail.values()) if avail else 0.0
    return {"records": records, "makespan": makespan, "avail": avail}


def greedy_edd_sequence(factory: dict, routes: dict) -> list[str]:
    orders = factory["work_orders"]
    work = {}
    for o in orders:
        work[o["order_id"]] = sum(d for _, _, d in order_durations(o, routes[o["order_id"]]))
    prio = {"HIGH": 0, "NORMAL": 1, "LOW": 2}
    seq = sorted(orders, key=lambda o: (o["due_slot"], prio.get(o["priority"], 9), work[o["order_id"]], o["order_id"]))
    return [o["order_id"] for o in seq]


def optimize_schedule(factory: dict, routes: dict, disabled: set[str] | None = None) -> dict:
    disabled = set(disabled or [])
    orders_list = factory["work_orders"]
    orders = {o["order_id"]: o for o in orders_list}
    for oid, r in routes.items():
        for m in r.values():
            if m in disabled:
                raise ValueError(f"route for {oid} uses disabled machine {m}")

    greedy_seq = greedy_edd_sequence(factory, routes)
    greedy = list_schedule(greedy_seq, routes, orders, MACHINES)
    base_makespan = greedy["makespan"]
    n = len(orders_list)
    id_to_idx = {o["order_id"]: i for i, o in enumerate(orders_list)}
    durations = {o["order_id"]: order_durations(o, routes[o["order_id"]]) for o in orders_list}
    route_len = {oid: sum(d for _, _, d in durations[oid]) for oid in durations}

    start_avail = tuple(0.0 for _ in MACHINES)
    start_state = ((), start_avail)
    conv_idx = MACHINES.index("CONV-01")
    cmm_idx = MACHINES.index("CMM-01")
    machine_ops: dict[str, list[str]] = {m: [] for m in MACHINES}
    order_ops: dict[str, list[tuple[str, float]]] = {}
    for oid, ops in durations.items():
        order_ops[oid] = []
        for code, machine, dur in ops:
            machine_ops[machine].append(oid)
            order_ops[oid].append((machine, dur))
    first_machine = {oid: ops[0][0] for oid, ops in order_ops.items()}

    def heuristic(state):
        path, avail = state
        remaining = [o["order_id"] for o in orders_list if id_to_idx[o["order_id"]] not in path]
        if not remaining:
            return 0.0
        rem = set(remaining)
        g = max(avail)
        lb = g
        # every remaining operation on each machine must fit after its availability
        for mi, m in enumerate(MACHINES):
            load = sum(dur for oid in remaining for mach, dur in order_ops[oid] if mach == m)
            if load > 0:
                lb = max(lb, avail[mi] + load)
        # every remaining job needs at least its own chain after its first machine is free
        for oid in remaining:
            fm = first_machine[oid]
            lb = max(lb, avail[MACHINES.index(fm)] + route_len[oid])
        return max(0.0, lb - g)

    def successors(state):
        path, avail = state
        used = set(path)
        out = []
        old_g = max(avail)
        for idx, order in enumerate(orders_list):
            oid = order["order_id"]
            if idx in used:
                continue
            nxt_avail = list(avail)
            prev_end = 0.0
            for code, machine, dur in durations[oid]:
                mi = MACHINES.index(machine)
                st = max(nxt_avail[mi], prev_end)
                en = st + dur
                nxt_avail[mi] = en
                prev_end = en
            ng = max(nxt_avail)
            out.append(((path + (idx,), tuple(nxt_avail)), round(ng - old_g, 6), idx))
        return out

    # prune nodes whose f >= known greedy incumbent; therefore any found path is strictly better
    res = astar_search(
        start_state, successors, heuristic,
        lambda s: len(s[0]) == n,
        upper_bound=base_makespan - 1e-7,
        max_expansions=3_000_000,
    )
    if res.found:
        astar_seq = [orders_list[i]["order_id"] for i in res.path]
        astar = list_schedule(astar_seq, routes, orders, MACHINES)
        astar_makespan = astar["makespan"]
        optimality_note = "strictly better than greedy incumbent (A* optimal under list-schedule decoder)"
    else:
        # No permutation strictly beat EDD; keep greedy as the incumbent result.
        astar_seq = list(greedy_seq)
        astar = greedy
        astar_makespan = base_makespan
        optimality_note = "greedy EDD was already optimal for this instance"

    astar_rec_map = {(r["order_id"], r["operation"]): r for r in astar["records"]}
    greedy_rec_map = {(r["order_id"], r["operation"]): r for r in greedy["records"]}
    rows = []
    for order in orders_list:
        oid = order["order_id"]
        for code, machine, dur in durations[oid]:
            ar = astar_rec_map[(oid, code)]
            br = greedy_rec_map[(oid, code)]
            rows.append({
                "order_id": oid,
                "family": order["family"],
                "product": order["product"],
                "qty": order["qty"],
                "priority": order["priority"],
                "due_time": hhmm(order["due_slot"]),
                "op_seq": code[2:],
                "operation": code,
                "machine_id": machine,
                "duration_min": f"{dur:.2f}",
                "start_min": f"{ar['start_min']:.2f}",
                "end_min": f"{ar['end_min']:.2f}",
                "start_time": hhmm(ar["start_min"]),
                "end_time": hhmm(ar["end_min"]),
                "astar_sequence_rank": ar["seq_rank"],
                "baseline_sequence_rank": br["seq_rank"],
                "baseline_machine_id": machine,
                "baseline_start_min": f"{br['start_min']:.2f}",
                "baseline_end_min": f"{br['end_min']:.2f}",
                "baseline_start_time": hhmm(br["start_min"]),
                "baseline_end_time": hhmm(br["end_min"]),
                "astar_makespan_min": f"{astar_makespan:.2f}",
                "baseline_makespan_min": f"{base_makespan:.2f}",
                "improvement_pct": f"{(base_makespan - astar_makespan) / base_makespan * 100.0:.2f}" if base_makespan else "0.00",
            })

    astar_late = sum(max(0.0, astar_rec_map[(o["order_id"], "OP40")]["end_min"] - o["due_slot"]) for o in orders_list)
    base_late = sum(max(0.0, greedy_rec_map[(o["order_id"], "OP40")]["end_min"] - o["due_slot"]) for o in orders_list)
    summary = {
        "task": "production_schedule",
        "objective": "minimize makespan under fixed A* process routes (list-schedule decoder)",
        "algorithm": "A* over order permutations with admissible machine-load / job-chain lower bound",
        "disabled_machines": sorted(disabled),
        "astar_sequence": astar_seq,
        "baseline_sequence": greedy_seq,
        "astar_makespan_min": round(astar_makespan, 3),
        "baseline_makespan_min": round(base_makespan, 3),
        "saving_min": round(base_makespan - astar_makespan, 3),
        "improvement_pct": round((base_makespan - astar_makespan) / base_makespan * 100.0, 2) if base_makespan else 0.0,
        "astar_total_tardiness_min": round(astar_late, 2),
        "baseline_total_tardiness_min": round(base_late, 2),
        "astar_stats": res.stats.__dict__,
        "optimality_note": optimality_note,
        "rows": len(rows),
    }
    return {"rows": rows, "summary": summary, "astar_sequence": astar_seq, "baseline_sequence": greedy_seq}


FIELDS = [
    "order_id", "family", "product", "qty", "priority", "due_time", "op_seq", "operation",
    "machine_id", "duration_min", "start_min", "end_min", "start_time", "end_time",
    "astar_sequence_rank", "baseline_sequence_rank", "baseline_machine_id",
    "baseline_start_min", "baseline_end_min", "baseline_start_time", "baseline_end_time",
    "astar_makespan_min", "baseline_makespan_min", "improvement_pct",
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
        all_sum["schedule"] = result["summary"]
        SUMMARY_PATH.write_text(json.dumps(all_sum, ensure_ascii=False, indent=2), encoding="utf-8")


def write_result_json(result: dict, path: Path) -> None:
    """Write the machine-readable module contract (summary + chosen sequence)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "module": "schedule_optimizer",
        "summary": result["summary"],
        "astar_sequence": result["astar_sequence"],
        "baseline_sequence": result["baseline_sequence"],
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="A* production scheduler")
    ap.add_argument("--factory", default=str(FACTORY_PATH))
    ap.add_argument("--process-plan", default=str(PROCESS_PATH))
    ap.add_argument("--out", default=str(OUT_PATH))
    ap.add_argument("--disabled", default="", help="comma-separated disabled machines (routes must already avoid them)")
    ap.add_argument("--no-summary", action="store_true")
    ap.add_argument("--result-json", default="", help="optional JSON contract for downstream modules")
    args = ap.parse_args()
    disabled = {x.strip() for x in args.disabled.split(",") if x.strip()}
    factory = load_factory(Path(args.factory))
    routes = load_process_routes(Path(args.process_plan), factory)
    result = optimize_schedule(factory, routes, disabled)
    save_result(result, Path(args.out), update_summary=not args.no_summary)
    if args.result_json:
        write_result_json(result, Path(args.result_json))
    s = result["summary"]
    print(f"[OK] schedule -> {args.out}")
    print(f"     A* makespan={s['astar_makespan_min']} min seq={s['astar_sequence']}")
    print(f"     greedy EDD makespan={s['baseline_makespan_min']} min seq={s['baseline_sequence']}")
    print(f"     saving={s['saving_min']} min ({s['improvement_pct']}%) | expanded={s['astar_stats']['expanded']} "
          f"frontier={s['astar_stats']['max_frontier']} | {s['optimality_note']}")


if __name__ == "__main__":
    main()
