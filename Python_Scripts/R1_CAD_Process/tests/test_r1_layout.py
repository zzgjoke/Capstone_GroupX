# -*- coding: utf-8 -*-
"""R1 contract: layout DXF generation + independent geometry verification."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
TOOLS = ROOT / "tools"
CAD = REPO_ROOT / "CAD_Models" / "R1_CAD_Process"


def _run(script: str, *args: str, timeout: int = 120) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(TOOLS / script), *args],
        cwd=str(ROOT), capture_output=True, text=True, timeout=timeout,
    )


class R1GeometryTests(unittest.TestCase):
    def test_canonical_layout_passes_all_ten_geometry_checks(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            proc = _run("verify_layout_geometry.py", "--out-dir", str(out))
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            rec = json.loads((out / "几何校验记录.json").read_text(encoding="utf-8"))
            self.assertEqual(rec["overall_status"], "PASS")
            self.assertEqual(rec["summary"], {"checks_total": 10, "pass": 10, "warn": 0, "fail": 0})
            self.assertEqual([c["id"] for c in rec["checks"]],
                             ["G-01", "G-02", "G-03", "G-04", "G-05",
                              "G-06", "G-07", "G-08", "G-09", "G-10"])
            self.assertTrue(all(c["status"] == "PASS" for c in rec["checks"]))
            self.assertEqual(rec["dxf"]["path"], "CAD_Models/R1_CAD_Process/factory_layout.dxf")
            self.assertEqual(rec["dxf"]["filename"], "factory_layout.dxf")
            self.assertEqual(rec["dxf"]["size_bytes"], 95167)
            self.assertEqual(rec["dxf"]["sha256"],
                             "e6dd8ccb04cda748496804de6eda154429448309d298512e25b2f42d1b20819f")
            md = (out / "几何校验记录.md").read_text(encoding="utf-8")
            self.assertIn("总体结论：**PASS**", md)
            self.assertIn("python Python_Scripts\\R1_CAD_Process\\tools\\verify_layout_geometry.py --out-dir Documentation\\R1_CAD_Process", md)
            self.assertNotIn("D:\\分工1", md)
            self.assertNotIn("E:\\数字孪生车间", md)

    def test_verifier_detects_machine_moved_outside_wall(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            bad_dxf = tmp / "factory_layout_bad.dxf"
            shutil.copy2(CAD / "factory_layout.dxf", bad_dxf)
            doc = ezdxf.readfile(str(bad_dxf))
            msp = doc.modelspace()
            cnc = next(it for it in msp.query("INSERT")
                       if it.dxf.name == "CNC_MACHINE" and it.dxf.insert.x > 0)
            cnc.dxf.insert = (100.0, 100.0, 0.0)  # outside the 40 m x 24 m building
            doc.saveas(str(bad_dxf))
            out = tmp / "report"
            proc = _run("verify_layout_geometry.py", "--dxf", str(bad_dxf),
                        "--live", str(CAD / "factory_layout_live.dxf"), "--out-dir", str(out))
            self.assertNotEqual(proc.returncode, 0, proc.stdout)
            rec = json.loads((out / "几何校验记录.json").read_text(encoding="utf-8"))
            self.assertEqual(rec["overall_status"], "FAIL")
            self.assertGreater(rec["summary"]["fail"], 0)
            self.assertEqual(rec["dxf"]["path"], "factory_layout_bad.dxf")  # no absolute path leak
            failed = {c["id"] for c in rec["checks"] if c["status"] == "FAIL"}
            self.assertIn("G-04", failed)  # machine outside inner wall must be caught

    def test_generate_factory_dxf_reproduces_valid_layout(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            generated = tmp / "factory_layout.dxf"
            proc = _run("generate_factory_dxf.py", "--out", str(generated))
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertTrue(generated.exists())
            self.assertGreater(generated.stat().st_size, 50000)
            out = tmp / "report"
            proc2 = _run("verify_layout_geometry.py", "--dxf", str(generated),
                         "--live", str(CAD / "factory_layout_live.dxf"), "--out-dir", str(out))
            rec = json.loads((out / "几何校验记录.json").read_text(encoding="utf-8"))
            self.assertNotEqual(rec["overall_status"], "FAIL", proc2.stdout + proc2.stderr)
            self.assertEqual(rec["summary"]["fail"], 0)
            self.assertEqual(rec["summary"]["pass"], 10)
            # Layer/entity structure of the generated DXF matches the committed layout
            gen_doc = ezdxf.readfile(str(generated))
            base_doc = ezdxf.readfile(str(CAD / "factory_layout.dxf"))
            self.assertEqual(sorted(l.dxf.name for l in gen_doc.layers),
                             sorted(l.dxf.name for l in base_doc.layers))
            self.assertEqual(len(gen_doc.modelspace()), len(base_doc.modelspace()))


if __name__ == "__main__":
    unittest.main()
