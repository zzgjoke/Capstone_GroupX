# -*- coding: utf-8 -*-
"""mqtt_processor pure helpers + alarm->disable->replan flow with a stub runner
(no MQTT broker and no subprocess: the module only talks CLI/JSON contracts)."""
import csv
import json
import tempfile
import unittest
from pathlib import Path

from support import ROOT, make_processor_factory, make_summary_fixture, write_json
import mqtt_processor


class MqttProcessorPureTests(unittest.TestCase):
    def test_classify_telemetry_flags_threshold_breach(self):
        sensor = {"id": "S-CNC-02-V", "target_id": "CNC-02", "metric": "vibration",
                  "unit": "mm/s", "alarm_high": 4.5, "label": "CNC-02 振动"}
        ok = mqtt_processor.classify_telemetry({"value": 2.4, "tick": 1}, sensor)
        bad = mqtt_processor.classify_telemetry({"value": 5.9, "tick": 5, "fault_injected": True}, sensor)
        self.assertFalse(ok["exceeded"])
        self.assertTrue(bad["exceeded"])
        self.assertEqual(bad["sensor_id"], "S-CNC-02-V")
        self.assertEqual(bad["target_id"], "CNC-02")

    def test_sensor_log_row_schema(self):
        rec = mqtt_processor.classify_telemetry(
            {"value": 5.912, "tick": 5, "fault_injected": True, "timestamp": "2026-01-01T00:00:00+00:00"},
            {"id": "S1", "target_id": "CNC-02", "metric": "vibration", "unit": "mm/s", "alarm_high": 4.5},
        )
        row = mqtt_processor.sensor_log_row(rec, "twin/shop/sensors/S1")
        self.assertEqual(list(row.keys()), mqtt_processor.SENSOR_FIELDS)
        self.assertEqual(row["value"], "5.91")
        self.assertEqual(row["threshold_exceeded"], "TRUE")
        self.assertEqual(row["alarm_state"], "ALARM")
        self.assertEqual(row["fault_injected"], "TRUE")

    def test_initial_state_contains_contract_fields(self):
        state = mqtt_processor.make_initial_state(make_processor_factory(), make_summary_fixture())
        self.assertEqual(state["phase"], "STARTING")
        self.assertEqual([m["id"] for m in state["machines"]], ["CNC-02", "CMM-01"])
        self.assertEqual(state["kpis"]["orders"], 0)
        self.assertEqual(state["machines"][0]["load_min"], 5.0)
        self.assertEqual(state["optimization"]["process_cost_min"], 10.0)
        json.dumps(state)  # must stay JSON serialisable

    def test_replan_command_uses_cli_contract(self):
        cmd = mqtt_processor.build_replan_command(
            target_device="CNC-02",
            trigger={"sensor_id": "S-CNC-02-V", "metric": "vibration", "value": 5.9, "threshold": 4.5},
            extra_disabled={"CNC-01"},
            out_dir=Path("out"), result_json=Path("res.json"), summary_path=Path("sum.json"),
        )
        self.assertTrue(cmd[1].endswith("alarm_replan.py"))
        for flag in ("--device", "--sensor", "--metric", "--value", "--threshold",
                     "--extra-disabled", "--out-dir", "--result-json", "--summary"):
            self.assertIn(flag, cmd)
        self.assertEqual(cmd[cmd.index("--device") + 1], "CNC-02")


class _ProcHarness(unittest.TestCase):
    def _processor(self, tmp: Path, runner):
        factory = write_json(tmp / "Output_Data" / "factory_data.json", make_processor_factory())
        summary = write_json(tmp / "runtime" / "optimization_summary.json", make_summary_fixture())
        return mqtt_processor.MQTTTelemetryProcessor(
            out_dir=tmp / "Output_Data", runtime_dir=tmp / "runtime",
            factory_path=factory, summary_path=summary, replan_runner=runner,
        )

    def test_alarm_disables_cnc_and_merges_replan_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            calls = []

            def fake_runner(cmd):
                calls.append(cmd)
                result_path = Path(cmd[cmd.index("--result-json") + 1])
                result_path.write_text(json.dumps({
                    "event": {
                        "event_id": "REPLAN-001", "replanned_process_cost": 9.5,
                        "replanned_makespan_min": 42.0,
                    },
                    "routes": {"WO-1": {"OP10": "CNC-01", "OP20": "CNC-03",
                                         "OP30": "CMM-01", "OP40": "CONV-01"}},
                    "process": {"summary": {"astar_cost": 9.5, "cnc_loads_min": {"CNC-02": 0.0}}},
                    "schedule": {"summary": {"astar_makespan_min": 42.0}},
                }), encoding="utf-8")

            proc = self._processor(tmp, fake_runner)
            proc._handle_telemetry("twin/shop/sensors/S-CNC-02-V", {
                "sensor_id": "S-CNC-02-V", "target_id": "CNC-02", "metric": "vibration",
                "value": 5.9, "tick": 5, "fault_injected": True,
                "timestamp": "2026-01-01T00:00:05+00:00",
            })
            proc._write_state()  # same flush _on_message performs after handling telemetry
            self.assertEqual(len(calls), 1)
            st = json.loads(proc.state_path.read_text(encoding="utf-8"))
            self.assertEqual(st["phase"], "RUNNING")
            self.assertEqual(st["disabled_machines"], ["CNC-02"])
            self.assertEqual(st["alarms"][0]["action"], "DISABLE_DEVICE_AND_REOPTIMIZE")
            self.assertEqual(st["alarms"][0]["replan_event_id"], "REPLAN-001")
            self.assertEqual(st["replan"]["count"], 1)
            self.assertEqual(st["replan"]["last"]["event_id"], "REPLAN-001")
            self.assertEqual(st["optimization"]["replanned_makespan_min"], 42.0)
            self.assertEqual(st["kpis"]["replanned_makespan_min"], 42.0)
            self.assertEqual(st["machines"][0]["status"], "DISABLED")
            self.assertIn("WO-1", st["replan"]["routes"])
            with (tmp / "Output_Data" / "sensor_log.csv").open(encoding="utf-8-sig", newline="") as fh:
                rows = list(csv.DictReader(fh))
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["alarm_state"], "ALARM")

    def test_replan_failure_degrades_gracefully(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)

            def failing_runner(cmd):
                raise RuntimeError("optimizer offline")

            proc = self._processor(tmp, failing_runner)
            proc._handle_telemetry("twin/shop/sensors/S-CNC-02-V", {
                "sensor_id": "S-CNC-02-V", "target_id": "CNC-02", "metric": "vibration",
                "value": 6.0, "tick": 6, "fault_injected": True,
            })
            st = proc.state
            self.assertEqual(st["phase"], "DEGRADED")
            self.assertEqual(st["alarms"][0]["action"], "DISABLE_DEVICE_REPLAN_FAILED")
            self.assertTrue(any("replan failed" in e for e in st["mqtt"]["errors"]))

    def test_normal_reading_does_not_disable_machine(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            proc = self._processor(tmp, lambda cmd: self.fail("replan must not run"))
            proc._handle_telemetry("twin/shop/sensors/S-CNC-02-V", {
                "sensor_id": "S-CNC-02-V", "target_id": "CNC-02", "metric": "vibration",
                "value": 2.1, "tick": 2,
            })
            self.assertEqual(proc.state["disabled_machines"], [])
            self.assertEqual(proc.state["alarms"], [])
            self.assertFalse(proc.state["sensors"]["S-CNC-02-V"]["exceeded"])


if __name__ == "__main__":
    unittest.main()
