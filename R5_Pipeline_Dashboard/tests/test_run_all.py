# -*- coding: utf-8 -*-
"""R5 run_all.py contract tests (command builders + orchestration logic, no live pipeline)."""
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import run_all  # noqa: E402


class BuilderTests(unittest.TestCase):
    def test_default_pipeline_command(self):
        cmd = run_all.build_pipeline_command()
        self.assertEqual(cmd[0], sys.executable)
        self.assertEqual(Path(cmd[1]), ROOT / "Capstone3" / "scripts" / "run_digital_twin.py")
        self.assertTrue(Path(cmd[1]).is_file())
        pairs = dict(zip(cmd[2::2], cmd[3::2]))
        self.assertEqual(pairs, {
            "--host": "127.0.0.1",
            "--mqtt-port": "1883",
            "--dash-port": "5055",
            "--ticks": "24",
            "--interval": "0.5",
            "--seed": "42",
            "--fault-device": "CNC-02",
            "--fault-start": "4",
            "--fault-cycles": "9",
        })
        self.assertNotIn("--autocad", cmd)
        self.assertEqual(len(cmd), 2 + 2 * 9)

    def test_pipeline_command_overrides_and_autocad(self):
        cmd = run_all.build_pipeline_command(
            host="127.0.0.1", mqtt_port=18830, dash_port=15055, ticks=8,
            interval=0.25, seed=7, fault_device="CNC-04", fault_start=2,
            fault_cycles=3, autocad=True, python="PY",
        )
        self.assertEqual(cmd[0], "PY")
        pairs = dict(zip(cmd[2::2], cmd[3::2]))
        self.assertEqual(pairs["--mqtt-port"], "18830")
        self.assertEqual(pairs["--dash-port"], "15055")
        self.assertEqual(pairs["--ticks"], "8")
        self.assertEqual(pairs["--interval"], "0.25")
        self.assertEqual(pairs["--seed"], "7")
        self.assertEqual(pairs["--fault-device"], "CNC-04")
        self.assertEqual(pairs["--fault-start"], "2")
        self.assertEqual(pairs["--fault-cycles"], "3")
        self.assertEqual(cmd[-1], "--autocad")

    def test_validation_command(self):
        cmd = run_all.build_validation_command(require_docs=True)
        self.assertEqual(Path(cmd[1]), ROOT / "Capstone3" / "scripts" / "validate_system.py")
        self.assertTrue(Path(cmd[1]).is_file())
        self.assertEqual(cmd[2:], ["--require-docs"])
        cmd2 = run_all.build_validation_command(require_docs=False, python="PY")
        self.assertEqual(cmd2[0], "PY")
        self.assertEqual(cmd2[2:], [])

    def test_layout_that_validation_depends_on_exists(self):
        # validate_system.py resolves ROOT=Capstone3 and expects the NEXUS site at ROOT.parent.
        self.assertEqual(run_all.CAPSTONE3, run_all.ROOT / "Capstone3")
        for rel in ("index.html", "app.js", "styles.css", "twin-bridge.js",
                    "Capstone3/requirements.txt", "Capstone3/README.md"):
            self.assertTrue((ROOT / rel).is_file(), rel)


class CliTests(unittest.TestCase):
    def test_dry_run_prints_both_commands_and_exits_zero(self):
        proc = subprocess.run(
            [sys.executable, str(ROOT / "run_all.py"), "--dry-run", "--ticks", "6",
             "--mqtt-port", "18999", "--runtime-only"],
            cwd=str(ROOT), capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("run_digital_twin.py", proc.stdout)
        self.assertIn("validate_system.py", proc.stdout)
        self.assertIn("--ticks 6", proc.stdout)
        self.assertIn("--mqtt-port 18999", proc.stdout)
        self.assertNotIn("--require-docs", proc.stdout)  # --runtime-only drops strict docs check

    def test_dry_run_skip_validate_omits_validation(self):
        proc = subprocess.run(
            [sys.executable, str(ROOT / "run_all.py"), "--dry-run", "--skip-validate"],
            cwd=str(ROOT), capture_output=True, text=True, timeout=60,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("run_digital_twin.py", proc.stdout)
        self.assertNotIn("validate_system.py", proc.stdout)

    def test_main_pipeline_failure_short_circuits_validation(self):
        with mock.patch.object(run_all, "run_command", return_value=3) as run_cmd, \
                mock.patch.object(run_all, "build_pipeline_command", return_value=["P"]), \
                mock.patch.object(run_all, "build_validation_command", return_value=["V"]):
            self.assertEqual(run_all.main([]), 3)
            run_cmd.assert_called_once()

    def test_main_runtime_only_runs_validation_without_require_docs(self):
        calls = []

        def fake(cmd, cwd):
            calls.append((cmd, cwd))
            return 0

        with mock.patch.object(run_all, "run_command", side_effect=fake), \
                mock.patch.object(run_all, "build_pipeline_command", return_value=["P"]), \
                mock.patch.object(run_all, "build_validation_command",
                                  return_value=["V", "--require-docs"]):
            self.assertEqual(run_all.main(["--runtime-only"]), 0)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0], (["P"], run_all.CAPSTONE3))
        self.assertEqual(calls[1], (["V", "--require-docs"], run_all.CAPSTONE3))

    def test_main_skip_validate_runs_only_pipeline(self):
        with mock.patch.object(run_all, "run_command", return_value=0) as run_cmd, \
                mock.patch.object(run_all, "build_pipeline_command", return_value=["P"]), \
                mock.patch.object(run_all, "build_validation_command", return_value=["V"]):
            self.assertEqual(run_all.main(["--skip-validate"]), 0)
            run_cmd.assert_called_once()


if __name__ == "__main__":
    unittest.main()
