# -*- coding: utf-8 -*-
"""R3 contract: CSV -> map.json/tasks.json, conflict-free multi-AGV dispatch, optimizers."""
import csv
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from collections import defaultdict
from pathlib import Path

from support import OUTPUT_DATA, RUNTIME, SCRIPTS, write_json
import csv_to_mes_json
import data_model
import multi_agv_dispatch


def _read_csv(path: Path) -> list[dict[str, str]]:
    with Path(path).open(encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


class MesJsonTests(unittest.TestCase):
    def test_csv_to_mes_json_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            map_doc, tasks_doc = csv_to_mes_json.run(
                OUTPUT_DATA / "workstations.csv", OUTPUT_DATA / "agv_nodes.csv",
                OUTPUT_DATA / "agv_edges.csv", OUTPUT_DATA / "factory_data.json", out,
            )
            saved_map = json.loads((out / "map.json").read_text(encoding="utf-8"))
            saved_tasks = json.loads((out / "tasks.json").read_text(encoding="utf-8"))
            self.assertEqual(saved_map["schema"], "mes.map.v1")
            self.assertEqual(len(saved_map["stations"]), 20)
            self.assertEqual(len(saved_map["transport_locations"]), 14)
            self.assertEqual(saved_map["road_network"]["node_count"], 38)
            self.assertEqual(saved_map["road_network"]["edge_count"], 37)
            self.assertEqual(saved_map["layout"]["width_m"], 40.0)
            self.assertEqual(saved_tasks["schema"], "mes.transport_tasks.v1")
            self.assertEqual(saved_tasks["task_count"], 12)
            self.assertEqual(saved_tasks["counts"], {"INBOUND": 6, "OUTBOUND": 6, "urgent": 3})
            locs = saved_map["transport_locations"]
            for task in saved_tasks["tasks"]:
                self.assertIn(task["pickup"], locs)
                self.assertIn(task["dropoff"], locs)
                self.assertEqual(task["pickup_xy_m"],
                                 [locs[task["pickup"]]["x_m"], locs[task["pickup"]]["y_m"]])
                self.assertEqual(task["dropoff_xy_m"],
                                 [locs[task["dropoff"]]["x_m"], locs[task["dropoff"]]["y_m"]])
                self.assertGreater(task["service_s"], 0)
                self.assertAlmostEqual(task["service_s"], task["service_min"] * 60.0, places=3)
            self.assertEqual(len({t["task_id"] for t in saved_tasks["tasks"]}), 12)

    def test_data_model_enrich_is_idempotent_on_enriched_model(self):
        orig = json.loads((OUTPUT_DATA / "factory_data.json").read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "factory_data.json"
            shutil.copy2(OUTPUT_DATA / "factory_data.json", path)
            new = data_model.enrich(path)
            self.assertEqual(new["schema_version"], "capstone3.factory.v2")
            for key in ("layout", "machines", "inspection", "areas", "sensors",
                        "process_model", "work_orders", "warehouse_tasks", "transport",
                        "kpi_baseline"):
                self.assertEqual(new[key], orig[key], key)
            self.assertEqual(len(new["work_orders"]), 8)
            self.assertEqual(len(new["warehouse_tasks"]), 12)


class DispatchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls._tmp.name)
        cls.summary = multi_agv_dispatch.dispatch(
            OUTPUT_DATA / "map.json", OUTPUT_DATA / "tasks.json", cls.out,
            agv_count=2, starts=["AGV-DEPOT", "CHG-02"], max_extra=1200,
        )
        cls.plan = _read_csv(cls.out / "dispatch_plan.csv")
        cls.traj = _read_csv(cls.out / "dispatch_trajectory.csv")
        cls.map_doc = json.loads((OUTPUT_DATA / "map.json").read_text(encoding="utf-8"))

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_all_tasks_assigned_once_and_conflict_free(self):
        s = self.summary
        self.assertEqual(s["task_count"], 12)
        self.assertEqual(len(self.plan), 12)
        self.assertEqual({r["task_id"] for r in self.plan},
                         {t["task_id"] for t in json.loads(
                             (OUTPUT_DATA / "tasks.json").read_text(encoding="utf-8"))["tasks"]})
        self.assertEqual(s["agv_count"], 2)
        self.assertTrue(s["conflict_free"])
        self.assertEqual(s["verification"]["node_conflicts"], 0)
        self.assertEqual(s["verification"]["edge_conflicts"], 0)
        self.assertTrue(s["verification"]["all_tasks_assigned_once"])
        self.assertEqual(s["verification"]["assigned_unique_tasks"], 12)
        self.assertGreater(s["total_wait_ticks"], 0)
        self.assertGreater(s["makespan_ticks"], 0)
        self.assertAlmostEqual(s["makespan_min"], round(s["makespan_ticks"] / 60.0, 3), places=3)
        saved = json.loads((self.out / "dispatch_summary.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["verification"], s["verification"])

    def test_plan_rows_dispatch_order_and_agv_starts(self):
        self.assertEqual([int(r["dispatch_order"]) for r in self.plan], list(range(1, 13)))
        first_by_agv = {}
        last_finish = defaultdict(int)
        last_node = {"AGV-01": "AGV-DEPOT", "AGV-02": "CHG-02"}
        for r in self.plan:
            agv, order = r["agv_id"], int(r["dispatch_order"])
            route = r["route"].split(">")
            self.assertEqual(route[0], last_node[agv])
            self.assertEqual(route[-1], r["dropoff"])
            self.assertIn(r["pickup"], route)
            self.assertGreater(int(r["pickup_tick"]), last_finish[agv])
            self.assertGreaterEqual(int(r["finish_tick"]), int(r["pickup_tick"]) + int(r["service_ticks"]))
            self.assertGreaterEqual(int(r["wait_ticks"]), 0)
            last_finish[agv] = int(r["finish_tick"])
            last_node[agv] = r["dropoff"]
            first_by_agv.setdefault(agv, order)
        self.assertEqual(set(first_by_agv), {"AGV-01", "AGV-02"})
        self.assertEqual(first_by_agv["AGV-01"], 1)  # urgent WH-T01 goes to AGV-01 first
        self.assertEqual(first_by_agv["AGV-02"], 2)  # urgent WH-T05 goes to AGV-02 first
        self.assertEqual(len({r["task_id"] for r in self.plan}), 12)

    def test_plan_routes_only_use_real_road_network_edges(self):
        edges = set()
        for e in self.map_doc["road_network"]["edges"]:
            edges.add(frozenset((e["from"], e["to"])))
        for r in self.plan:
            route = r["route"].split(">")
            for a, b in zip(route, route[1:]):
                self.assertIn(frozenset((a, b)), edges, (r["task_id"], a, b))

    def test_trajectory_has_no_same_direction_or_head_on_edge_conflicts(self):
        nodes = {n["id"] for n in self.map_doc["road_network"]["nodes"]}
        edges = {frozenset((e["from"], e["to"])) for e in self.map_doc["road_network"]["edges"]}
        occupied = defaultdict(set)  # (edge_key, tick) -> {agv_id}
        per_agv_task = defaultdict(list)
        for row in self.traj:
            a, b = row["from_node"], row["to_node"]
            self.assertIn(a, nodes)
            self.assertIn(b, nodes)
            self.assertIn(frozenset((a, b)), edges)
            start, end = int(row["start_tick"]), int(row["end_tick"])
            self.assertLess(start, end)
            per_agv_task[(row["agv_id"], row["task_id"])].append((start, end, a, b))
            for tick in range(start, end):
                occupied[(frozenset((a, b)), tick)].add(row["agv_id"])
        for key, users in occupied.items():
            self.assertLessEqual(len(users), 1, key)
        # Within one (agv, task), legs never overlap in time.
        for key, moves in per_agv_task.items():
            moves.sort()
            for (s1, e1, _a1, _b1), (s2, e2, _a2, _b2) in zip(moves, moves[1:]):
                self.assertLessEqual(e1, s2, key)
        self.assertGreater(len(self.traj), 100)

    def test_reservations_reject_double_booked_node(self):
        res = multi_agv_dispatch.Reservations({"AGV-DEPOT": 2})
        res.reserve_node("AGV-01", "AGV-DEPOT", 0)
        res.reserve_node("AGV-02", "AGV-DEPOT", 0)  # capacity 2: allowed
        with self.assertRaises(RuntimeError):
            res.reserve_node("AGV-03", "AGV-DEPOT", 0)
        res.reserve_node("AGV-01", "J05", 5)
        self.assertFalse(res.node_free("AGV-02", "J05", 5))
        self.assertTrue(res.node_free("AGV-01", "J05", 5))


class OptimizerCliTests(unittest.TestCase):
    def test_schedule_optimizer_cli_on_role_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            out_csv, out_json = tmp / "schedule.csv", tmp / "schedule_result.json"
            proc = subprocess.run(
                [sys.executable, str(SCRIPTS / "schedule_optimizer.py"),
                 "--factory", str(OUTPUT_DATA / "factory_data.json"),
                 "--process-plan", str(OUTPUT_DATA / "process_plan.csv"),
                 "--out", str(out_csv), "--result-json", str(out_json), "--no-summary"],
                capture_output=True, text=True, timeout=120,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            contract = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertEqual(contract["module"], "schedule_optimizer")
            summary = contract["summary"]
            self.assertEqual(len(contract["astar_sequence"]), 8)
            self.assertLessEqual(summary["astar_makespan_min"],
                                 summary["baseline_makespan_min"] + 1e-9)
            self.assertEqual(summary["astar_sequence"], contract["astar_sequence"])
            rows = _read_csv(out_csv)
            self.assertEqual(len(rows), 32)
            self.assertEqual({r["order_id"] for r in rows}, {f"WO-100{i}" for i in range(1, 9)})

    def test_warehouse_optimizer_cli_on_role_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            out_csv, out_json = tmp / "warehouse.csv", tmp / "warehouse_result.json"
            proc = subprocess.run(
                [sys.executable, str(SCRIPTS / "warehouse_optimizer.py"),
                 "--factory", str(OUTPUT_DATA / "factory_data.json"),
                 "--out", str(out_csv), "--result-json", str(out_json), "--no-summary"],
                capture_output=True, text=True, timeout=120,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            contract = json.loads(out_json.read_text(encoding="utf-8"))
            self.assertEqual(contract["module"], "warehouse_optimizer")
            summary = contract["summary"]
            self.assertEqual(summary["num_tasks"], 12)
            self.assertLessEqual(summary["astar_total_cost_m"],
                                 summary["baseline_total_cost_m"] + 1e-9)
            self.assertEqual(len(summary["astar_sequence"]), 12)
            # top-level index permutation encodes the same order as summary task ids
            self.assertEqual(sorted(contract["astar_sequence"]), list(range(12)))
            self.assertEqual(len(_read_csv(out_csv)), 12)

    def test_multi_agv_dispatch_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            proc = subprocess.run(
                [sys.executable, str(SCRIPTS / "multi_agv_dispatch.py"),
                 "--map", str(OUTPUT_DATA / "map.json"),
                 "--tasks", str(OUTPUT_DATA / "tasks.json"),
                 "--out-dir", str(tmp), "--agvs", "2", "--starts", "AGV-DEPOT,CHG-02"],
                capture_output=True, text=True, timeout=120,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertIn("conflict_free=True", proc.stdout)
            self.assertTrue((tmp / "dispatch_plan.csv").exists())
            self.assertTrue((tmp / "dispatch_trajectory.csv").exists())
            self.assertTrue((tmp / "dispatch_summary.json").exists())


if __name__ == "__main__":
    unittest.main()
