# -*- coding: utf-8 -*-
"""alarm_replan is re-optimizing through the real optimizer CLIs on tiny
fixtures, proving the JSON/CSV module contract works end to end."""
import csv
import json
import tempfile
import unittest
from pathlib import Path

from support import SCRIPTS, make_process_factory, write_json
import alarm_replan


class AlarmReplanPureTests(unittest.TestCase):
    def test_command_builders(self):
        p = alarm_replan.build_process_command(
            python="py", scripts_dir=SCRIPTS, factory_path=Path("f.json"),
            disabled={"CNC-02", "CNC-01"}, out_csv=Path("p.csv"), result_json=Path("p.json"),
        )
        self.assertEqual(p[1], str(SCRIPTS / "process_optimizer.py"))
        self.assertEqual(p[p.index("--disabled") + 1], "CNC-01,CNC-02")
        self.assertIn("--no-summary", p)
        self.assertEqual(p[p.index("--result-json") + 1], "p.json")
        s = alarm_replan.build_schedule_command(
            python="py", scripts_dir=SCRIPTS, factory_path=Path("f.json"),
            disabled={"CNC-02"}, process_plan=Path("p.csv"), out_csv=Path("s.csv"),
            result_json=Path("s.json"),
        )
        self.assertEqual(s[1], str(SCRIPTS / "schedule_optimizer.py"))
        self.assertEqual(s[s.index("--process-plan") + 1], "p.csv")

    def test_event_builder_is_pure(self):
        factory = make_process_factory()
        routes_new = {
            "WO-1001": {"OP10": "CNC-03", "OP20": "CNC-02", "OP30": "CMM-01", "OP40": "CONV-01"},
            "WO-1002": {"OP10": "CNC-03", "OP20": "CNC-04", "OP30": "CMM-01", "OP40": "CONV-01"},
        }
        event = alarm_replan.build_replan_event(
            target_device="CNC-02",
            trigger={"sensor_id": "S-CNC-02-V", "metric": "vibration", "value": 5.9, "threshold": 4.5},
            disabled={"CNC-02"},
            old_routes={"WO-1001": ("CNC-01", "CNC-02"), "WO-1002": ("CNC-01", "CNC-02")},
            new_routes=routes_new,
            old_process_cost=10.0, old_makespan=20.0,
            process_summary={"astar_cost": 11.0, "astar_routes": {"F-A": "CNC-03->CNC-02"}},
            schedule_summary={"astar_makespan_min": 21.0, "baseline_makespan_min": 25.0,
                              "improvement_pct": 16.0, "astar_sequence": ["WO-1001", "WO-1002"],
                              "saving_min": 4.0, "rows": 8},
            process_file=Path("p.csv"), schedule_file=Path("s.csv"),
            event_id="REPLAN-001", timestamp="2026-01-01T00:00:00+00:00",
        )
        self.assertEqual(set(event.keys()), set(alarm_replan.REPLAN_FIELDS))
        self.assertEqual(event["affected_orders"], "WO-1001|WO-1002")
        self.assertEqual(event["disabled_machines"], "CNC-02")
        self.assertEqual(json.loads(event["details"])["replanned_sequence"], ["WO-1001", "WO-1002"])
        self.assertEqual(factory["work_orders"][0]["order_id"], "WO-1001")


class AlarmReplanIntegrationTests(unittest.TestCase):
    def test_cli_contract_replans_without_disabled_cnc(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            out_dir = tmp / "Output_Data"
            write_json(out_dir / "factory_data.json", make_process_factory())
            summary = write_json(tmp / "runtime" / "optimization_summary.json", {
                "process_route": {"astar_cost": 10.0},
                "schedule": {"astar_makespan_min": 20.0},
            })
            res = alarm_replan.execute_replan(
                "CNC-02",
                {"sensor_id": "S-CNC-02-V", "metric": "vibration", "value": 5.9, "threshold": 4.5},
                out_dir=out_dir, summary_path=summary, factory_path=out_dir / "factory_data.json",
                result_json=tmp / "replan_result.json", timeout=120,
            )
            ev = res["event"]
            self.assertEqual(ev["event_id"], "REPLAN-001")
            self.assertEqual(ev["disabled_machines"], "CNC-02")
            self.assertEqual(ev["old_process_cost"], 10.0)
            self.assertEqual(ev["replanned_process_cost"], res["process"]["summary"]["astar_cost"])
            self.assertEqual(ev["replanned_makespan_min"], res["schedule"]["summary"]["astar_makespan_min"])
            for oid, r in res["routes"].items():
                self.assertNotIn("CNC-02", (r["OP10"], r["OP20"]), oid)
            # files written by the contract
            self.assertTrue((out_dir / "process_plan_replanned.csv").exists())
            self.assertTrue((out_dir / "schedule_replanned.csv").exists())
            self.assertTrue((out_dir / "replan_log.csv").exists())
            contract = json.loads((tmp / "replan_result.json").read_text(encoding="utf-8"))
            self.assertEqual(contract["event"]["event_id"], "REPLAN-001")
            with (out_dir / "replan_log.csv").open(encoding="utf-8-sig", newline="") as fh:
                rows = list(csv.DictReader(fh))
            self.assertEqual(len(rows), 1)
            self.assertEqual(set(rows[0].keys()), set(alarm_replan.REPLAN_FIELDS))
            self.assertEqual(rows[0]["event_id"], "REPLAN-001")
            # summary file is not mutated when running in --no-summary contract mode
            self.assertEqual(json.loads(summary.read_text(encoding="utf-8")), {
                "process_route": {"astar_cost": 10.0},
                "schedule": {"astar_makespan_min": 20.0},
            })

    def test_second_replan_increments_event_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            out_dir = tmp / "Output_Data"
            write_json(out_dir / "factory_data.json", make_process_factory())
            summary = write_json(tmp / "runtime" / "optimization_summary.json", {})
            alarm_replan.execute_replan("CNC-01", {}, out_dir=out_dir, summary_path=summary, timeout=120)
            alarm_replan.execute_replan("CNC-03", {}, out_dir=out_dir, summary_path=summary, timeout=120)
            with (out_dir / "replan_log.csv").open(encoding="utf-8-sig", newline="") as fh:
                rows = list(csv.DictReader(fh))
            self.assertEqual([r["event_id"] for r in rows], ["REPLAN-001", "REPLAN-002"])


if __name__ == "__main__":
    unittest.main()
