#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""A* process-route optimization for Capstone 3.

Decision: for each product family (setup family), choose the CNC machine for
OP10 and OP20 from the eligible machine sets.  The objective combines

    * machine-dependent processing time,
    * family setup time on every machine used by the route,
    * rectilinear transfer time RAW-BUF -> OP10 -> OP20 -> CMM,
    * convex CNC congestion cost beyond a soft load threshold (minutes).

A* explores the 9^4 family decision tree with an admissible lower bound
(remaining families' cheapest base route cost, ignoring non-negative congestion)
and is compared against the greedy baseline that picks the fastest eligible
machine for each operation separately (which overloads CNC-01 / CNC-02).

Output: Output_Data/R2_DataExtract_PathPlanning/process_plan.csv (+ Output_Data/R2_DataExtract_PathPlanning/runtime/optimization_summary.json)

Run (from repository root):
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/process_optimizer.py
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/process_optimizer.py --disabled CNC-02 --out Output_Data/R2_DataExtract_PathPlanning/process_plan_replanned.csv
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R2_DataExtract_PathPlanning"
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
from astar_core import astar_search  # noqa: E402

FACTORY_PATH = OUT_DIR / "factory_data.json"
OUT_PATH = OUT_DIR / "process_plan.csv"
SUMMARY_PATH = OUT_DIR / "runtime" / "optimization_summary.json"

OP_NAME = {"OP10": "基准面粗铣", "OP20": "型腔/孔系精加工", "OP30": "三坐标尺寸检测", "OP40": "成品输送与入库交接"}
CNC_IDS = ["CNC-01", "CNC-02", "CNC-03", "CNC-04"]
CONGESTION_THRESHOLD_MIN = 48.0
CONGESTION_RATE = 0.9  # equivalent minutes per minute above threshold


def load_factory(path: Path = FACTORY_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def transport_min(factory: dict, a: str, b: str) -> float:
    return float(factory["transport"]["matrix"][a][b]["travel_min"])


def allowed_machines(factory: dict, op_code: str, disabled: set[str]) -> list[str]:
    op = next(o for o in factory["process_model"]["operations"] if o["code"] == op_code)
    return [m for m in op["eligible"] if m not in disabled]


def op_times(order: dict) -> dict:
    return {op["code"]: op["times_min"] for op in order["operations"]}


def congestion(load: float) -> float:
    return CONGESTION_RATE * max(0.0, load - CONGESTION_THRESHOLD_MIN)


def family_choices(factory: dict, orders: list[dict], disabled: set[str]):
    """Return per-family {pair: {'base':..., 'loads':{m: minutes}}} and greedy choice."""
    families = sorted({o["family"] for o in orders})
    setup = float(factory["process_model"]["setup_min_per_machine_family"])
    choices: dict[str, dict[tuple[str, str], dict]] = {}
    baseline: dict[str, tuple[str, str]] = {}
    e10 = allowed_machines(factory, "OP10", disabled)
    e20 = allowed_machines(factory, "OP20", disabled)

    for fam in families:
        fam_orders = [o for o in orders if o["family"] == fam]
        choices[fam] = {}
        for m10 in e10:
            for m20 in e20:
                processing = 0.0
                travel = 0.0
                loads = {"CNC-01": 0.0, "CNC-02": 0.0, "CNC-03": 0.0, "CNC-04": 0.0}
                for o in fam_orders:
                    t = op_times(o)
                    d10, d20 = float(t["OP10"][m10]), float(t["OP20"][m20])
                    processing += d10 + d20
                    loads[m10] += d10
                    loads[m20] += d20
                    travel += (transport_min(factory, "RAW-BUF", m10)
                               + transport_min(factory, m10, m20)
                               + transport_min(factory, m20, "CMM-01"))
                setup_cost = setup * (1 if m10 == m20 else 2)
                base = processing + setup_cost + travel
                choices[fam][(m10, m20)] = {
                    "base": round(base, 4),
                    "processing": round(processing, 3),
                    "setup": round(setup_cost, 3),
                    "travel": round(travel, 3),
                    "loads": loads,
                }
        if not choices[fam]:
            raise RuntimeError(f"no eligible machine for family {fam} with disabled={sorted(disabled)}")
        # Greedy baseline: fastest eligible machine for each operation separately.
        sample = fam_orders[0]
        t = op_times(sample)
        m10 = min(e10, key=lambda m: (t["OP10"][m], m))
        m20 = min(e20, key=lambda m: (t["OP20"][m], m))
        baseline[fam] = (m10, m20)
    return choices, baseline


def optimize_process(factory: dict, disabled: set[str] | None = None) -> dict:
    disabled = set(disabled or [])
    orders = factory["work_orders"]
    families = sorted({o["family"] for o in orders})
    choices, baseline = family_choices(factory, orders, disabled)
    n = len(families)
    min_remaining = [0.0] * (n + 1)
    for i in range(n - 1, -1, -1):
        min_remaining[i] = min_remaining[i + 1] + min(c["base"] for c in choices[families[i]].values())

    start = (0, (), (0.0, 0.0, 0.0, 0.0))

    def heuristic(state):
        # admissible: remaining base costs + 0 congestion lower bound
        return min_remaining[state[0]]

    def successors(state):
        idx, picks, loads = state
        if idx >= n:
            return []
        fam = families[idx]
        out = []
        for pair in sorted(choices[fam]):
            c = choices[fam][pair]
            new_loads = list(loads)
            delta = 0.0
            for ci, cnc in enumerate(CNC_IDS):
                nl = new_loads[ci] + c["loads"][cnc]
                delta += congestion(nl) - congestion(new_loads[ci])
                new_loads[ci] = nl
            step = c["base"] + delta
            out.append(((idx + 1, picks + (pair,), tuple(round(x, 6) for x in new_loads)), round(step, 6), pair))
        return out

    res = astar_search(start, successors, heuristic, lambda s: s[0] == n)
    if not res.found:
        raise RuntimeError("process A* failed to find a feasible route")

    def evaluate(picks: dict):
        loads = {m: 0.0 for m in CNC_IDS}
        base = 0.0
        for fam in families:
            c = choices[fam][picks[fam]]
            base += c["base"]
            for m in CNC_IDS:
                loads[m] += c["loads"][m]
        cong = sum(congestion(v) for v in loads.values())
        return round(base + cong, 4), round(base, 4), round(cong, 4), {m: round(v, 2) for m, v in loads.items()}

    astar_picks = dict(zip(families, res.path))
    base_picks = {f: baseline[f] for f in families}
    astar_total, astar_base, astar_cong, astar_loads = evaluate(astar_picks)
    base_total, base_base, base_cong, base_loads = evaluate(base_picks)

    rows = []
    for fam in families:
        m10, m20 = astar_picks[fam]
        fam_orders = [o for o in orders if o["family"] == fam]
        setup_alloc = float(factory["process_model"]["setup_min_per_machine_family"]) / max(1, len(fam_orders))
        for o in fam_orders:
            t = op_times(o)
            ops = [
                ("OP10", "10", m10, t["OP10"][m10]),
                ("OP20", "20", m20, t["OP20"][m20]),
                ("OP30", "30", "CMM-01", t["OP30"]["CMM-01"]),
                ("OP40", "40", "CONV-01", t["OP40"]["CONV-01"]),
            ]
            prev = "RAW-BUF"
            for code, seq, machine, dur in ops:
                tr = transport_min(factory, prev, machine)
                b_m10, b_m20 = base_picks[fam]
                b_machine = {"OP10": b_m10, "OP20": b_m20, "OP30": "CMM-01", "OP40": "CONV-01"}[code]
                rows.append({
                    "order_id": o["order_id"],
                    "family": fam,
                    "product": o["product"],
                    "qty": o["qty"],
                    "op_seq": seq,
                    "operation": code,
                    "operation_name": OP_NAME[code],
                    "machine_id": machine,
                    "eligible_machines": "|".join(allowed_machines(factory, code, disabled) or ["CMM-01" if code == "OP30" else "CONV-01"]),
                    "processing_min": f"{dur:.2f}",
                    "setup_alloc_min": f"{setup_alloc if code in ('OP10', 'OP20') else 0.0:.2f}",
                    "transfer_from_prev_min": f"{tr:.3f}",
                    "baseline_machine": b_machine,
                    "family_astar_route": f"{m10}->{m20}",
                    "family_baseline_route": f"{b_m10}->{b_m20}",
                    "astar_total_min": f"{astar_total:.2f}",
                    "baseline_total_min": f"{base_total:.2f}",
                    "improvement_pct": f"{(base_total - astar_total) / base_total * 100.0:.2f}" if base_total else "0.00",
                })
                prev = machine

    summary = {
        "task": "process_route",
        "objective": "processing + family setup + inter-op transfer + convex CNC congestion cost (equivalent minutes)",
        "algorithm": "A* over family CNC route choices",
        "disabled_machines": sorted(disabled),
        "families": families,
        "astar_routes": {f: f"{astar_picks[f][0]}->{astar_picks[f][1]}" for f in families},
        "baseline_routes": {f: f"{base_picks[f][0]}->{base_picks[f][1]}" for f in families},
        "astar_cost": astar_total,
        "baseline_cost": base_total,
        "astar_base_cost": astar_base,
        "astar_congestion_cost": astar_cong,
        "baseline_congestion_cost": base_cong,
        "cnc_loads_min": astar_loads,
        "baseline_cnc_loads_min": base_loads,
        "congestion_threshold_min": CONGESTION_THRESHOLD_MIN,
        "congestion_rate": CONGESTION_RATE,
        "saving": round(base_total - astar_total, 3),
        "improvement_pct": round((base_total - astar_total) / base_total * 100.0, 2) if base_total else 0.0,
        "astar_stats": res.stats.__dict__,
        "rows": len(rows),
    }
    return {"rows": rows, "summary": summary, "astar_picks": astar_picks}


FIELDS = [
    "order_id", "family", "product", "qty", "op_seq", "operation", "operation_name",
    "machine_id", "eligible_machines", "processing_min", "setup_alloc_min",
    "transfer_from_prev_min", "baseline_machine", "family_astar_route",
    "family_baseline_route", "astar_total_min", "baseline_total_min", "improvement_pct",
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
        all_sum["process_route"] = result["summary"]
        SUMMARY_PATH.write_text(json.dumps(all_sum, ensure_ascii=False, indent=2), encoding="utf-8")


def write_result_json(result: dict, path: Path) -> None:
    """Write the machine-readable module contract (summary + chosen routes)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "module": "process_optimizer",
        "summary": result["summary"],
        "astar_picks": {fam: list(pair) for fam, pair in result["astar_picks"].items()},
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="A* process route optimizer")
    ap.add_argument("--factory", default=str(FACTORY_PATH))
    ap.add_argument("--out", default=str(OUT_PATH))
    ap.add_argument("--disabled", default="", help="comma-separated disabled machine ids")
    ap.add_argument("--no-summary", action="store_true")
    ap.add_argument("--result-json", default="", help="optional JSON contract for downstream modules")
    args = ap.parse_args()
    disabled = {x.strip() for x in args.disabled.split(",") if x.strip()}
    factory = load_factory(Path(args.factory))
    result = optimize_process(factory, disabled)
    save_result(result, Path(args.out), update_summary=not args.no_summary)
    if args.result_json:
        write_result_json(result, Path(args.result_json))
    s = result["summary"]
    print(f"[OK] process_plan -> {args.out}")
    print(f"     A*={s['astar_cost']} {s['astar_routes']} loads={s['cnc_loads_min']}")
    print(f"     greedy={s['baseline_cost']} {s['baseline_routes']} loads={s['baseline_cnc_loads_min']}")
    print(f"     saving={s['saving']} ({s['improvement_pct']}%) | expanded={s['astar_stats']['expanded']} rows={s['rows']}")


if __name__ == "__main__":
    main()
