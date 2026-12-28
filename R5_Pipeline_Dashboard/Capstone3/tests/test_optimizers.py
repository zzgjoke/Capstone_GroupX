# -*- coding: utf-8 -*-
"""Each optimizer is exercised on tiny JSON/CSV fixtures through its public
CLI/function contract - no DXF, AutoCAD, network or shared runtime files."""
import csv
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from support import (
    ROOT, SCRIPTS, make_process_factory, make_schedule_factory, make_warehouse_factory,
    make_transport, make_operations, write_json, write_process_plan,
)
import process_optimizer
import schedule_optimizer
import warehouse_optimizer


def _run_cli(script, *args):
    return subprocess.run([sys.executable, str(SCRIPTS / script), *args],
                          capture_output=True, text=True, timeout=120)


class ProcessOptimizerTests(unittest.TestCase):
    def test_disabled_machine_is_excluded_from_all_routes(self):
        factory = make_process_factory()
        result = process_optimizer.optimize_process(factory, {"CNC-02"})
        self.assertEqual(result["summary"]["disabled_machines"], ["CNC-02"])
        for row in result["rows"]:
            self.assertNotEqual(row["machine_id"], "CNC-02")
            self.assertNotIn("CNC-02", row["eligible_machines"].split("|"))
        for fam, route in result["summary"]["astar_routes"].items():
            self.assertNotIn("CNC-02", route.split("->"), fam)

    def test_astar_never_worse_than_greedy_baseline(self):
        factory = make_process_factory()
        result = process_optimizer.optimize_process(factory)
        s = result["summary"]
        self.assertLessEqual(s["astar_cost"], s["baseline_cost"] + 1e-9)
        self.assertGreaterEqual(s["improvement_pct"], 0.0)
        self.assertEqual(len(result["astar_picks"]), 2)

    def test_cli_writes_csv_and_result_json_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            factory = write_json(tmp / "factory.json", make_process_factory())
            out_csv, out_json = tmp / "plan.csv", tmp / "result.json"
            proc = _run_cli("process_optimizer.py", "--factory", str(factory), "--disabled", "CNC-02",
                            "--out", str(out_csv), "--result-json", str(out_json), "--no-summary")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            contract = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertEqual(contract["module"], "process_optimizer")
            self.assertEqual(contract["summary"]["disabled_machines"], ["CNC-02"])
            with out_csv.open(encoding="utf-8-sig", newline="") as fh:
                rows = list(csv.DictReader(fh))
            self.assertEqual(len(rows), contract["summary"]["rows"])
            self.assertEqual(set(rows[0].keys()), set(process_optimizer.FIELDS))


class ScheduleOptimizerTests(unittest.TestCase):
    def test_astar_beats_edd_on_adversarial_permutation(self):
        factory = make_schedule_factory()
        routes = {
            "WO-A": {"OP10": "CNC-01", "OP20": "CNC-02", "OP30": "CMM-01", "OP40": "CONV-01"},
            "WO-B": {"OP10": "CNC-01", "OP20": "CNC-02", "OP30": "CMM-01", "OP40": "CONV-01"},
        }
        result = schedule_optimizer.optimize_schedule(factory, routes)
        s = result["summary"]
        self.assertEqual(s["baseline_sequence"], ["WO-A", "WO-B"])
        self.assertEqual(s["astar_sequence"], ["WO-B", "WO-A"])
        self.assertLess(s["astar_makespan_min"], s["baseline_makespan_min"])
        self.assertAlmostEqual(s["saving_min"], s["baseline_makespan_min"] - s["astar_makespan_min"], places=3)

    def test_route_using_disabled_machine_is_rejected(self):
        factory = make_schedule_factory()
        routes = {
            "WO-A": {"OP10": "CNC-02", "OP20": "CNC-02", "OP30": "CMM-01", "OP40": "CONV-01"},
            "WO-B": {"OP10": "CNC-01", "OP20": "CNC-02", "OP30": "CMM-01", "OP40": "CONV-01"},
        }
        with self.assertRaises(ValueError):
            schedule_optimizer.optimize_schedule(factory, routes, {"CNC-02"})

    def test_cli_reads_process_plan_csv(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            factory = write_json(tmp / "factory.json", make_schedule_factory())
            plan = write_process_plan(tmp / "plan.csv", {
                "WO-A": ("CNC-01", "CNC-02"), "WO-B": ("CNC-01", "CNC-02"),
            })
            out_csv, out_json = tmp / "schedule.csv", tmp / "result.json"
            proc = _run_cli("schedule_optimizer.py", "--factory", str(factory),
                            "--process-plan", str(plan), "--out", str(out_csv),
                            "--result-json", str(out_json), "--no-summary")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            contract = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertEqual(contract["module"], "schedule_optimizer")
            self.assertEqual(contract["astar_sequence"], ["WO-B", "WO-A"])
            self.assertTrue(out_csv.exists() and out_csv.stat().st_size > 50)


class WarehouseOptimizerTests(unittest.TestCase):
    def test_astar_urgent_deadline_beats_nearest_greedy(self):
        result = warehouse_optimizer.optimize_warehouse(make_warehouse_factory())
        s = result["summary"]
        self.assertEqual(s["astar_sequence"][0], "WH-T1")
        self.assertEqual(s["astar_penalty_m"], 0.0)
        self.assertGreater(s["baseline_penalty_m"], 0.0)
        self.assertLess(s["astar_total_cost_m"], s["baseline_total_cost_m"])

    def test_cli_result_json_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            factory = write_json(tmp / "factory.json", make_warehouse_factory())
            out_csv, out_json = tmp / "wh.csv", tmp / "result.json"
            proc = _run_cli("warehouse_optimizer.py", "--factory", str(factory), "--out", str(out_csv),
                            "--result-json", str(out_json), "--no-summary")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            contract = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertEqual(contract["module"], "warehouse_optimizer")
            self.assertEqual(contract["summary"]["num_tasks"], 3)
            self.assertTrue(out_csv.exists())


if __name__ == "__main__":
    unittest.main()
