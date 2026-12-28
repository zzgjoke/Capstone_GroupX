# -*- coding: utf-8 -*-
"""Shared, dependency-free fixtures for the Capstone 3 unit tests.

Every fixture is a small JSON/CSV-ready dict.  Tests exercise modules through
their public CLI / file contracts (subprocess + temp files), so no test needs
AutoCAD, a network connection, an MQTT broker or Flask port.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
SCRIPTS = ROOT / "scripts"
TOOLS = ROOT / "tools"
OUTPUT_DATA = REPO_ROOT / "Output_Data" / "R4_MQTT"

if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))


def write_json(path: Path, payload) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def make_transport(nodes, travel=0.5):
    return {
        "speed_m_per_min": 45.0,
        "locations": {n: {"x_m": float(i), "y_m": 0.0, "label": n} for i, n in enumerate(nodes)},
        "matrix": {
            a: {b: {"distance_m": 10.0, "travel_min": travel} for b in nodes}
            for a in nodes
        },
    }


def make_operations(op10: dict, op20: dict, op30=None, op40=None):
    return [
        {"seq": 10, "code": "OP10", "name": "OP10", "resource_type": "CNC",
         "eligible": list(op10), "times_min": dict(op10)},
        {"seq": 20, "code": "OP20", "name": "OP20", "resource_type": "CNC",
         "eligible": list(op20), "times_min": dict(op20)},
        {"seq": 30, "code": "OP30", "name": "OP30", "resource_type": "CMM",
         "eligible": ["CMM-01"], "times_min": dict(op30 or {"CMM-01": 5.0})},
        {"seq": 40, "code": "OP40", "name": "OP40", "resource_type": "CONVEYOR",
         "eligible": ["CONV-01"], "times_min": dict(op40 or {"CONV-01": 2.0})},
    ]


def make_process_factory() -> dict:
    """2 orders / 2 families whose greedy route overloads CNC-01/CNC-02."""
    nodes = ["RAW-BUF", "CNC-01", "CNC-02", "CNC-03", "CNC-04", "CMM-01", "CONV-01"]
    orders = [
        {
            "order_id": "WO-1001", "family": "F-A", "product": "P-A", "qty": 10,
            "priority": "HIGH", "due_slot": 155,
            "operations": make_operations(
                {"CNC-01": 30.0, "CNC-02": 32.0, "CNC-03": 33.0},
                {"CNC-02": 25.0, "CNC-03": 26.0, "CNC-04": 27.0},
            ),
        },
        {
            "order_id": "WO-1002", "family": "F-B", "product": "P-B", "qty": 10,
            "priority": "NORMAL", "due_slot": 310,
            "operations": make_operations(
                {"CNC-01": 28.0, "CNC-02": 31.0, "CNC-03": 34.0},
                {"CNC-02": 24.0, "CNC-03": 27.0, "CNC-04": 26.0},
            ),
        },
    ]
    return {
        "process_model": {
            "operations": [
                {"code": "OP10", "eligible": ["CNC-01", "CNC-02", "CNC-03"]},
                {"code": "OP20", "eligible": ["CNC-02", "CNC-03", "CNC-04"]},
                {"code": "OP30", "eligible": ["CMM-01"]},
                {"code": "OP40", "eligible": ["CONV-01"]},
            ],
            "setup_min_per_machine_family": 2.0,
        },
        "transport": make_transport(nodes, travel=0.5),
        "work_orders": orders,
    }


def make_schedule_factory() -> dict:
    """2 orders where EDD is far worse than the reverse permutation (203 vs 104)."""
    orders = [
        {
            "order_id": "WO-A", "family": "F-A", "product": "P-A", "qty": 1,
            "priority": "HIGH", "due_slot": 10,
            "operations": make_operations(
                {"CNC-01": 100.0}, {"CNC-02": 1.0},
                op30={"CMM-01": 1.0}, op40={"CONV-01": 1.0},
            ),
        },
        {
            "order_id": "WO-B", "family": "F-B", "product": "P-B", "qty": 1,
            "priority": "NORMAL", "due_slot": 100,
            "operations": make_operations(
                {"CNC-01": 1.0}, {"CNC-02": 100.0},
                op30={"CMM-01": 1.0}, op40={"CONV-01": 1.0},
            ),
        },
    ]
    return {"work_orders": orders}


def write_process_plan(path: Path, routes: dict[str, tuple[str, str]]) -> Path:
    """Minimal process_plan.csv (OP10/OP20 machine routes per order)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = ["order_id,operation,machine_id"]
    for oid, (m10, m20) in routes.items():
        lines.append(f"{oid},OP10,{m10}")
        lines.append(f"{oid},OP20,{m20}")
    path.write_text("\ufeff" + "\n".join(lines) + "\n", encoding="utf-8")
    return path


def make_warehouse_factory() -> dict:
    """Urgent T1 is far while two non-urgent tasks sit next to the depot."""
    tasks = [
        {"task_id": "WH-T1", "type": "OUTBOUND", "order_id": "WO-1", "item": "A", "qty": 2,
         "pickup": "WH-A", "dropoff": "CONV-OUT", "pickup_xy_m": [5.0, 0.0],
         "dropoff_xy_m": [6.0, 0.0], "urgent": True, "deadline_slot": 1, "service_min": 1.5},
        {"task_id": "WH-T2", "type": "INBOUND", "order_id": "WO-2", "item": "B", "qty": 2,
         "pickup": "CONV-IN", "dropoff": "WH-B", "pickup_xy_m": [1.0, 0.0],
         "dropoff_xy_m": [2.0, 0.0], "urgent": False, "deadline_slot": 99, "service_min": 1.5},
        {"task_id": "WH-T3", "type": "INBOUND", "order_id": "WO-3", "item": "C", "qty": 2,
         "pickup": "CONV-IN", "dropoff": "WH-C", "pickup_xy_m": [2.0, 0.0],
         "dropoff_xy_m": [3.0, 0.0], "urgent": False, "deadline_slot": 99, "service_min": 1.5},
    ]
    return {
        "warehouse_tasks": tasks,
        "transport": {"locations": {"AGV-DEPOT": {"x_m": 0.0, "y_m": 0.0}}, "speed_m_per_min": 45.0},
    }


def make_processor_factory() -> dict:
    return {
        "layout": {},
        "areas": {},
        "machines": [{
            "id": "CNC-02", "type": "CNC", "name": "CNC-02", "layer": "MACHINE",
            "center_m": [1.0, 1.0], "sensors": ["S-CNC-02-V"],
        }],
        "inspection": [{
            "id": "CMM-01", "type": "CMM", "name": "CMM-01", "layer": "INSPECTION",
            "center_m": [2.0, 2.0], "sensors": [],
        }],
        "sensors": [{
            "id": "S-CNC-02-V", "target_id": "CNC-02", "metric": "vibration",
            "unit": "mm/s", "alarm_high": 4.5, "label": "CNC-02 振动",
        }],
        "work_orders": [],
    }


def make_summary_fixture() -> dict:
    return {
        "process_route": {
            "astar_cost": 10.0, "baseline_cost": 12.0, "astar_routes": {},
            "cnc_loads_min": {"CNC-02": 5.0},
        },
        "schedule": {"astar_makespan_min": 20.0, "baseline_makespan_min": 25.0, "astar_sequence": []},
        "warehouse_sequence": {"astar_total_cost_m": 100.0, "baseline_total_cost_m": 120.0},
    }
