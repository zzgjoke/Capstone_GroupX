# -*- coding: utf-8 -*-
"""cad_sync DXF snapshot writer on temporary files (no AutoCAD/COM)."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import ezdxf

from support import TOOLS, write_json
import cad_sync


class CadSyncTests(unittest.TestCase):
    def test_sync_once_disables_machine_and_writes_contract_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            base = tmp / "base.dxf"
            proc = subprocess.run(
                [sys.executable, str(TOOLS / "generate_factory_dxf.py"), "--out", str(base)],
                capture_output=True, text=True, timeout=120,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            factory = write_json(tmp / "factory.json", {
                "machines": [
                    {"id": f"CNC-0{i}", "type": "CNC", "name": f"CNC-0{i}",
                     "center_mm": [10500 + i * 1000, 18500], "center_m": [10.5 + i, 18.5]}
                    for i in range(1, 5)
                ],
                "inspection": [
                    {"id": "CMM-01", "type": "CMM", "name": "CMM-01",
                     "center_mm": [10500, 5000], "center_m": [10.5, 5.0]},
                ],
                "areas": {}, "sensors": [],
            })
            state = write_json(tmp / "state.json", {
                "sequence": 9, "phase": "ALARM_REPLAN", "updated_at": "2026-01-01T00:00:09+00:00",
                "disabled_machines": ["CNC-02"],
                "machines": [{"id": "CNC-02", "status": "DISABLED"}],
            })
            meta = cad_sync.sync_once(
                use_autocad=False, render_preview=False,
                base_dxf=base, live_dxf=tmp / "live.dxf", factory_path=factory,
                state_path=state, status_path=tmp / "cad_sync.json",
                preview_path=tmp / "preview.png",
            )
            self.assertEqual(meta["phase"], "ALARM_REPLAN")
            self.assertEqual(meta["state_sequence"], 9)
            self.assertEqual(meta["disabled_machines"], ["CNC-02"])
            self.assertEqual(meta["status_by_machine"]["CNC-02"], "DISABLED")
            self.assertEqual(meta["status_by_machine"]["CNC-01"], "RUNNING")
            self.assertEqual(meta["blocks_synced"], 5)
            self.assertIsNone(meta["preview_png"])
            self.assertIn("disabled", meta["autocad"])
            live = tmp / "live.dxf"
            self.assertTrue(live.exists())
            doc = ezdxf.readfile(live)
            self.assertEqual(doc.header["$PROJECTNAME"], "CAPSTONE3_DIGITAL_TWIN_SHOP_FLOOR_LIVE")
            texts = [e.dxf.text for e in doc.modelspace().query("TEXT")]
            self.assertTrue(any("PHASE=ALARM_REPLAN" in t and "CNC-02" in t for t in texts), texts)
            status = json.loads((tmp / "cad_sync.json").read_text(encoding="utf-8"))
            self.assertEqual(status["disabled_machines"], ["CNC-02"])

    def test_missing_state_falls_back_to_no_state(self):
        state = cad_sync._load_state(Path("definitely-not-there") / "state.json")
        self.assertEqual(state["phase"], "NO_STATE")
        self.assertEqual(state["disabled_machines"], [])


if __name__ == "__main__":
    unittest.main()
