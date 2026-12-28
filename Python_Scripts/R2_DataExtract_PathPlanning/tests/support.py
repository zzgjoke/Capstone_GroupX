# -*- coding: utf-8 -*-
"""Shared path fixture for the standalone R2 test-suite."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
SCRIPTS = ROOT / "scripts"
OUTPUT_DATA = REPO_ROOT / "Output_Data" / "R2_DataExtract_PathPlanning"
CAD_MODELS = REPO_ROOT / "CAD_Models" / "R2_DataExtract_PathPlanning"

if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))


def write_json(path: Path, payload) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return path
