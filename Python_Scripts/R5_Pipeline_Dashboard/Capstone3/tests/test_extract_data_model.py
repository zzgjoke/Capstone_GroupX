# -*- coding: utf-8 -*-
"""extract_factory (ezdxf + shapely) and data_model on a freshly generated
temporary DXF - no AutoCAD, no dependency on repository Output_Data."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from support import ROOT, TOOLS
import data_model
import extract_factory


def _generate_dxf(out_path: Path) -> Path:
    proc = subprocess.run(
        [sys.executable, str(TOOLS / "generate_factory_dxf.py"), "--out", str(out_path)],
        capture_output=True, text=True, timeout=120,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr or proc.stdout)
    return out_path


class ExtractAndDataModelTests(unittest.TestCase):
    def test_generate_extract_enrich_pipeline(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            dxf = _generate_dxf(tmp / "layout.dxf")
            out = tmp / "factory_data.json"
            factory = extract_factory.extract(dxf, out)
            self.assertEqual(factory["schema_version"], "capstone3.factory.v1")
            ss = factory["spatial_summary"]
            self.assertEqual(ss["cnc_count"], 4)
            self.assertEqual(ss["inspection_count"], 1)
            self.assertEqual(ss["sensor_count"], 13)
            self.assertEqual(len(ss["machine_overlaps"]), 0)
            self.assertTrue(ss["all_sensors_inside_target"])
            self.assertEqual(len(factory["machines"]), 4)
            self.assertEqual(len(factory["sensors"]), 13)

            enriched = data_model.enrich(out)
            self.assertEqual(enriched["schema_version"], "capstone3.factory.v2")
            self.assertEqual(len(enriched["work_orders"]), 8)
            self.assertEqual(len(enriched["warehouse_tasks"]), 12)
            self.assertIn("AGV-DEPOT", enriched["transport"]["locations"])
            self.assertEqual(enriched["kpi_baseline"]["planned_orders"], 8)
            for order in enriched["work_orders"]:
                self.assertEqual([op["code"] for op in order["operations"]],
                                 ["OP10", "OP20", "OP30", "OP40"])
            # persisted on disk as JSON
            on_disk = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual(on_disk["schema_version"], "capstone3.factory.v2")
            self.assertEqual(len(on_disk["work_orders"]), 8)

    def test_missing_dxf_reports_clear_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(FileNotFoundError):
                extract_factory.extract(Path(tmp) / "missing.dxf", Path(tmp) / "out.json")


if __name__ == "__main__":
    unittest.main()
