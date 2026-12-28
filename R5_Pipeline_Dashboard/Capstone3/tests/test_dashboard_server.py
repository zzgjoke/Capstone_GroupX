# -*- coding: utf-8 -*-
"""dashboard_server Flask app tested with Flask's test client on a temporary
root (no open port, no SSE connection)."""
import json
import tempfile
import unittest
from pathlib import Path

from support import make_processor_factory, make_summary_fixture, write_json
import dashboard_server


class DashboardAppTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / "Output_Data").mkdir(parents=True)
        (self.root / "runtime").mkdir(parents=True)
        self.app = dashboard_server.create_app(self.root)
        self.client = self.app.test_client()

    def tearDown(self):
        self._tmp.cleanup()

    def test_health(self):
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        body = resp.get_json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["service"], "capstone3-dashboard")

    def test_state_waits_when_no_runtime_file_then_serves_state(self):
        body = self.client.get("/api/state").get_json()
        self.assertEqual(body["phase"], "WAITING")
        self.assertTrue(body["online"])

        write_json(self.root / "runtime" / "state.json", {
            "sequence": 7, "phase": "RUNNING", "updated_at": "2026-01-01T00:00:07+00:00",
            "machines": [], "alarms": [], "replan": {"count": 0, "last": None},
        })
        body = self.client.get("/api/state").get_json()
        self.assertEqual(body["sequence"], 7)
        self.assertEqual(body["phase"], "RUNNING")
        self.assertTrue(body["online"])
        self.assertIn("cad_sync", body)

    def test_config_and_csv_endpoints(self):
        write_json(self.root / "Output_Data" / "factory_data.json", make_processor_factory())
        write_json(self.root / "runtime" / "optimization_summary.json", make_summary_fixture())
        (self.root / "Output_Data" / "process_plan.csv").write_text(
            "\ufefforder_id,operation,machine_id\nWO-1,OP10,CNC-01\nWO-1,OP20,CNC-02\n", encoding="utf-8")
        (self.root / "Output_Data" / "sensor_log.csv").write_text(
            "\ufefftick,sensor_id,value\n" + "\n".join(f"{i},S1,{i}.00" for i in range(12)) + "\n",
            encoding="utf-8")
        (self.root / "Output_Data" / "replan_log.csv").write_text(
            "\ufeffevent_id,timestamp\nREPLAN-001,2026-01-01T00:00:00+00:00\n", encoding="utf-8")

        factory = self.client.get("/api/factory").get_json()
        self.assertEqual(factory["machines"][0]["id"], "CNC-02")
        opt = self.client.get("/api/optimization").get_json()
        self.assertEqual(opt["process_route"]["astar_cost"], 10.0)
        proc = self.client.get("/api/process").get_json()
        self.assertEqual(proc["total"], 2)
        sensors = self.client.get("/api/sensors").get_json()
        self.assertEqual(sensors["total"], 12)
        replan = self.client.get("/api/replan").get_json()
        self.assertEqual(replan["rows"][0]["event_id"], "REPLAN-001")

    def test_stream_emits_first_state_event(self):
        resp = self.client.get("/api/stream", buffered=False)
        self.assertEqual(resp.status_code, 200)
        self.assertIn("text/event-stream", resp.content_type)
        chunk = next(resp.response)
        if isinstance(chunk, bytes):
            chunk = chunk.decode("utf-8")
        self.assertIn("event: state", chunk)
        self.assertIn("WAITING", chunk)
        resp.close()


if __name__ == "__main__":
    unittest.main()
