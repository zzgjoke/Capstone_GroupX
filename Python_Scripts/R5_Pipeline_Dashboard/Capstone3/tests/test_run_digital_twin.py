# -*- coding: utf-8 -*-
"""Orchestrator contract: the command builder starts components as separate
CLI subprocesses and stops them via marker files; nothing is imported."""
import sys
import unittest
from types import SimpleNamespace

import run_digital_twin
from dashboard_server import DashboardServer


def _args(**overrides):
    base = dict(host="127.0.0.1", mqtt_port=1883, dash_port=5055, ticks=24, interval=0.5,
                seed=42, fault_device="CNC-02", fault_start=4, fault_cycles=9, autocad=False)
    base.update(overrides)
    return SimpleNamespace(**base)


class OrchestratorContractTests(unittest.TestCase):
    def test_build_component_commands_covers_all_five_processes(self):
        cmds = run_digital_twin.build_component_commands(_args())
        self.assertEqual(set(cmds), {"broker", "dashboard", "processor", "cad", "simulator"})
        expected_script = {
            "broker": "mqtt_broker.py", "dashboard": "dashboard_server.py",
            "processor": "mqtt_processor.py", "cad": "cad_sync.py", "simulator": "mqtt_simulator.py",
        }
        for name, cmd in cmds.items():
            self.assertEqual(cmd[0], sys.executable)
            self.assertTrue(cmd[1].endswith(expected_script[name]), name)
            self.assertNotIn("--out", cmd)
        self.assertIn("--stop-file", cmds["broker"])
        self.assertIn("--stop-file", cmds["dashboard"])
        self.assertIn("--stop-file", cmds["processor"])
        self.assertIn("--stop-file", cmds["cad"])
        self.assertIn("--watch", cmds["cad"])
        self.assertIn("--result-json", cmds["simulator"])
        self.assertNotIn("--autocad", cmds["cad"])

    def test_autocad_flag_is_forwarded_optionally(self):
        cmds = run_digital_twin.build_component_commands(_args(autocad=True))
        self.assertIn("--autocad", cmds["cad"])

    def test_ports_and_ticks_are_forwarded(self):
        cmds = run_digital_twin.build_component_commands(
            _args(mqtt_port=1884, dash_port=5056, ticks=10, interval=0.25, seed=7))
        self.assertEqual(cmds["broker"][cmds["broker"].index("--port") + 1], "1884")
        self.assertEqual(cmds["dashboard"][cmds["dashboard"].index("--port") + 1], "5056")
        self.assertEqual(cmds["simulator"][cmds["simulator"].index("--ticks") + 1], "10")
        self.assertEqual(cmds["simulator"][cmds["simulator"].index("--seed") + 1], "7")
        self.assertTrue(cmds["broker"][-1].endswith(".broker.stop"))
        self.assertIn("runtime", cmds["broker"][-1])

    def test_now_iso_is_iso_formatted(self):
        value = run_digital_twin.now_iso()
        self.assertRegex(value, r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}")

    def test_dashboard_health_probe_detects_existing_server(self):
        # Ephemeral port: proves the orchestrator can reuse a desktop/launcher-owned backend.
        srv = DashboardServer(host="127.0.0.1", port=0)
        srv.start()
        try:
            self.assertGreater(srv.port, 0)
            self.assertTrue(run_digital_twin._dashboard_healthy(f"http://127.0.0.1:{srv.port}"))
        finally:
            srv.stop()
        self.assertFalse(run_digital_twin._dashboard_healthy(f"http://127.0.0.1:{srv.port}"))


if __name__ == "__main__":
    unittest.main()
