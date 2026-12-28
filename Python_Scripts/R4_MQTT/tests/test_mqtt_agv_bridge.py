# -*- coding: utf-8 -*-
"""R4 AGV MQTT bridge: pure builders/validators + embedded-broker demo contract."""
import json
import tempfile
import unittest
from pathlib import Path

from support import OUTPUT_DATA, SCRIPTS  # noqa: F401  (adds scripts/ to sys.path)
import mqtt_agv_bridge as bridge


class TopicTests(unittest.TestCase):
    def test_topics_and_parser(self):
        topics = bridge.topics_for("AGV-01")
        self.assertEqual(topics["task"], "twin/shop/agv/AGV-01/task")
        self.assertEqual(topics["status"], "twin/shop/agv/AGV-01/status")
        self.assertEqual(topics["position"], "twin/shop/agv/AGV-01/position")
        self.assertEqual(bridge.parse_topic("twin/shop/agv/AGV-02/status"),
                         {"agv_id": "AGV-02", "kind": "status"})
        self.assertIsNone(bridge.parse_topic("twin/shop/sensors/S-CNC-02-V"))
        self.assertIsNone(bridge.parse_topic("twin/shop/agv/+/status"))
        self.assertIsNone(bridge.parse_topic("twin/shop/agv/AGV-01/unknown"))

    def test_invalid_agv_id_is_rejected(self):
        with self.assertRaises(ValueError):
            bridge.topic_for("AGV/01", "task")
        with self.assertRaises(ValueError):
            bridge.topic_for("AGV-01", "cmd")


class PayloadTests(unittest.TestCase):
    def _task(self):
        return {
            "task_id": "WH-T01", "type": "OUTBOUND", "order_id": "WO-1001", "item": "GBX",
            "qty": 2, "priority": "HIGH", "urgent": True, "deadline_slot": 2,
            "pickup": "WH-A", "dropoff": "CONV-OUT",
            "pickup_xy_m": [31.5, 4.2], "dropoff_xy_m": [27.5, 3.4], "service_s": 100.8,
        }

    def test_task_payload_roundtrip(self):
        payload = bridge.build_task_payload(self._task(), "AGV-01", dispatch_seq=3,
                                            assigned_at="2026-01-01T00:00:00+00:00")
        self.assertEqual(payload["schema"], bridge.TASK_SCHEMA)
        self.assertEqual(payload["agv_id"], "AGV-01")
        self.assertEqual(payload["dispatch_seq"], 3)
        self.assertEqual(payload["pickup"], {"id": "WH-A", "x_m": 31.5, "y_m": 4.2})
        self.assertEqual(payload["service_s"], 100.8)
        res = bridge.validate_message("twin/shop/agv/AGV-01/task", payload)
        self.assertTrue(res["valid"], res["errors"])

    def test_task_payload_rejects_missing_fields(self):
        bad = self._task()
        bad["pickup"] = ""
        with self.assertRaises(ValueError):
            bridge.build_task_payload(bad, "AGV-01")
        payload = bridge.build_task_payload(self._task(), "AGV-01")
        wrong_agv = bridge.validate_message("twin/shop/agv/AGV-02/task", payload)
        self.assertFalse(wrong_agv["valid"])

    def test_status_payload(self):
        payload = bridge.build_status_payload("AGV-01", "TO_PICKUP", current_node="AGV-DEPOT",
                                              task_id="WH-T01", progress=0.25, battery_pct=91.5,
                                              timestamp="2026-01-01T00:00:00+00:00")
        self.assertEqual(payload["state"], "TO_PICKUP")
        self.assertEqual(payload["progress"], 0.25)
        self.assertTrue(bridge.validate_message("twin/shop/agv/AGV-01/status", payload)["valid"])
        with self.assertRaises(ValueError):
            bridge.build_status_payload("AGV-01", "FLYING")
        with self.assertRaises(ValueError):
            bridge.build_status_payload("AGV-01", "IDLE", progress=1.2)
        with self.assertRaises(ValueError):
            bridge.build_status_payload("AGV-01", "IDLE", battery_pct=101)

    def test_position_payload(self):
        payload = bridge.build_position_payload("AGV-01", 27.0, 4.2, node_id="AGV-DEPOT",
                                                task_id="WH-T01", leg="to_pickup", seq=0,
                                                heading_deg=-45, speed_mps=0.75,
                                                timestamp="2026-01-01T00:00:00+00:00")
        self.assertEqual(payload["heading_deg"], 315.0)
        self.assertEqual(payload["x_m"], 27.0)
        self.assertTrue(bridge.validate_message("twin/shop/agv/AGV-01/position", payload)["valid"])
        with self.assertRaises(ValueError):
            bridge.build_position_payload("AGV-01", float("nan"), 0.0)
        with self.assertRaises(ValueError):
            bridge.build_position_payload("AGV-01", 1.0, 2.0, speed_mps=-1)

    def test_validator_never_raises_on_bad_shapes(self):
        res = bridge.validate_message("bad/topic", {})
        self.assertFalse(res["valid"])
        res = bridge.validate_message("twin/shop/agv/AGV-01/status", ["not", "a", "dict"])
        self.assertFalse(res["valid"])


@unittest.skipUnless(bridge.HAS_PAHO, "paho-mqtt not installed")
class EmbeddedBrokerDemoTests(unittest.TestCase):
    def test_demo_dispatches_tasks_and_collects_reports(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "mqtt_demo.json"
            result = bridge.run_demo(
                OUTPUT_DATA / "factory_data.json", embedded=True,
                agv_count=2, max_tasks=3, steps=2, step_delay=0.0, service_scale=0.0,
                timeout=15.0, out_path=out,
            )
            self.assertEqual(result["mode"], "embedded-in-process")
            self.assertEqual(result["broker"]["host"], "127.0.0.1")
            self.assertGreater(result["broker"]["port"], 0)
            self.assertEqual(result["tasks_published"], 3)
            self.assertTrue(result["all_completed"], result)
            self.assertEqual(result["tasks_completed"], 3)
            self.assertEqual(result["invalid_messages"], [])
            self.assertEqual(set(result["agvs"]), {"AGV-01", "AGV-02"})
            for agv_id, info in result["agvs"].items():
                self.assertEqual(info["final_state"], "IDLE")
                self.assertEqual(info["error"], None)
                self.assertGreaterEqual(info["status_count"], 5)
                self.assertGreaterEqual(info["position_count"], 4)
                self.assertIn("TO_PICKUP", info["states_seen"])
                self.assertIn("LOADING", info["states_seen"])
                self.assertIn("TO_DROPOFF", info["states_seen"])
                self.assertIn("UNLOADING", info["states_seen"])
                self.assertEqual(info["last_position"]["agv_id"], agv_id)
            saved = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual(saved["completed_task_ids"], result["completed_task_ids"])


if __name__ == "__main__":
    unittest.main()
