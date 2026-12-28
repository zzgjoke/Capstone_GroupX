#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Capstone 3 data model: enrich DXF-extracted factory data with orders,
process definitions, transport distances/times and AGV warehouse tasks.

Input : Output_Data/R3_DataOrg_Dispatch/factory_data.json  (from extract_factory.py)
Output: Output_Data/R3_DataOrg_Dispatch/factory_data.json  (enriched, schema capstone3.factory.v2)

Run (from repository root):
    python Python_Scripts/R3_DataOrg_Dispatch/scripts/data_model.py
"""
from __future__ import annotations

import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R3_DataOrg_Dispatch"
DEFAULT_FACTORY = OUT_DIR / "factory_data.json"

AGV_SPEED_M_PER_MIN = 45.0
SETUP_MIN_PER_MACHINE_FAMILY = 6.0
CONVEYOR_HANDLING_MIN = 2.0
CMM_INSPECTION_FACTOR = 1.0

# Product families (one setup family per product)
FAMILIES = {
    "F-A": {
        "product": "GBX-220 减速箱壳体",
        "description": "大批量箱体，基准面与轴承孔加工量大",
        "op10_per_piece_min": 2.2,
        "op20_per_piece_min": 3.0,
        "cmm_per_piece_min": 0.82,
        "setup_family": "A",
    },
    "F-B": {
        "product": "GBX-180 减速箱端盖",
        "description": "端盖类薄壁件，钻孔与精铣节拍较短",
        "op10_per_piece_min": 2.8,
        "op20_per_piece_min": 2.4,
        "cmm_per_piece_min": 0.95,
        "setup_family": "B",
    },
    "F-C": {
        "product": "FLG-260 输出法兰",
        "description": "法兰盘类零件，精加工与检测占比较高",
        "op10_per_piece_min": 2.0,
        "op20_per_piece_min": 3.2,
        "cmm_per_piece_min": 0.80,
        "setup_family": "C",
    },
    "F-D": {
        "product": "SHF-120 花键轴套",
        "description": "轴套类零件，基准铣削时间长、检测项目多",
        "op10_per_piece_min": 3.0,
        "op20_per_piece_min": 2.6,
        "cmm_per_piece_min": 1.10,
        "setup_family": "D",
    },
}

# Machine-specific time multipliers and eligibility (4 CNC + 1 CMM + conveyor)
CNC_FACTORS = {
    "OP10": {"CNC-01": 1.00, "CNC-02": 1.08, "CNC-03": 1.05, "CNC-04": 1.12},
    "OP20": {"CNC-01": 1.10, "CNC-02": 0.98, "CNC-03": 1.00, "CNC-04": 1.03},
}
OP_ELIGIBLE = {
    "OP10": ["CNC-01", "CNC-02", "CNC-03"],
    "OP20": ["CNC-02", "CNC-03", "CNC-04"],
    "OP30": ["CMM-01"],
    "OP40": ["CONV-01"],
}

OPERATIONS = [
    {"seq": 10, "code": "OP10", "name": "基准面粗铣", "resource_type": "CNC", "eligible": OP_ELIGIBLE["OP10"]},
    {"seq": 20, "code": "OP20", "name": "型腔/孔系精加工", "resource_type": "CNC", "eligible": OP_ELIGIBLE["OP20"]},
    {"seq": 30, "code": "OP30", "name": "三坐标尺寸检测", "resource_type": "CMM", "eligible": OP_ELIGIBLE["OP30"]},
    {"seq": 40, "code": "OP40", "name": "成品输送与入库交接", "resource_type": "CONVEYOR", "eligible": OP_ELIGIBLE["OP40"]},
]

# 8 work orders, 2 per family.  due_slot = minute offset from 08:00.
ORDERS = [
    {"order_id": "WO-1001", "family": "F-A", "qty": 6, "priority": "HIGH", "due_slot": 155, "customer": "华东重工"},
    {"order_id": "WO-1002", "family": "F-A", "qty": 4, "priority": "NORMAL", "due_slot": 310, "customer": "中原矿机"},
    {"order_id": "WO-1003", "family": "F-B", "qty": 5, "priority": "NORMAL", "due_slot": 205, "customer": "江南传动"},
    {"order_id": "WO-1004", "family": "F-B", "qty": 4, "priority": "HIGH", "due_slot": 120, "customer": "东方风电"},
    {"order_id": "WO-1005", "family": "F-C", "qty": 6, "priority": "NORMAL", "due_slot": 360, "customer": "海港机械"},
    {"order_id": "WO-1006", "family": "F-C", "qty": 5, "priority": "HIGH", "due_slot": 260, "customer": "北方重装"},
    {"order_id": "WO-1007", "family": "F-D", "qty": 4, "priority": "NORMAL", "due_slot": 420, "customer": "西南冶金"},
    {"order_id": "WO-1008", "family": "F-D", "qty": 5, "priority": "HIGH", "due_slot": 300, "customer": "长江船机"},
]

# 12 warehouse / AGV transfer tasks (6 inbound, 6 outbound).
# pickup / dropoff names refer to LOCATIONS built from the DXF factory data.
WAREHOUSE_TASKS = [
    {"task_id": "WH-T01", "type": "OUTBOUND", "order_id": "WO-1001", "item": "GBX-220 成品", "qty": 6, "pickup": "WH-A", "dropoff": "CONV-OUT", "urgent": True, "deadline_slot": 2},
    {"task_id": "WH-T02", "type": "INBOUND", "order_id": "WO-1002", "item": "GBX-220 半成品", "qty": 4, "pickup": "CONV-IN", "dropoff": "WH-B", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T03", "type": "INBOUND", "order_id": "WO-1003", "item": "GBX-180 半成品", "qty": 5, "pickup": "CONV-IN", "dropoff": "WH-C", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T04", "type": "OUTBOUND", "order_id": "WO-1004", "item": "GBX-180 成品", "qty": 4, "pickup": "WH-D", "dropoff": "CONV-OUT", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T05", "type": "OUTBOUND", "order_id": "WO-1006", "item": "FLG-260 成品", "qty": 5, "pickup": "WH-C", "dropoff": "CONV-OUT", "urgent": True, "deadline_slot": 4},
    {"task_id": "WH-T06", "type": "INBOUND", "order_id": "WO-1005", "item": "FLG-260 半成品", "qty": 6, "pickup": "CONV-IN", "dropoff": "WH-D", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T07", "type": "INBOUND", "order_id": "WO-1007", "item": "SHF-120 半成品", "qty": 4, "pickup": "CONV-IN", "dropoff": "WH-A", "urgent": True, "deadline_slot": 6},
    {"task_id": "WH-T08", "type": "OUTBOUND", "order_id": "WO-1002", "item": "GBX-220 成品", "qty": 4, "pickup": "WH-B", "dropoff": "CONV-OUT", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T09", "type": "OUTBOUND", "order_id": "WO-1006", "item": "FLG-260 成品", "qty": 5, "pickup": "WH-A", "dropoff": "CONV-OUT", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T10", "type": "INBOUND", "order_id": "WO-1008", "item": "SHF-120 半成品", "qty": 5, "pickup": "CONV-IN", "dropoff": "WH-C", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T11", "type": "OUTBOUND", "order_id": "WO-1008", "item": "SHF-120 成品", "qty": 5, "pickup": "WH-D", "dropoff": "CONV-OUT", "urgent": False, "deadline_slot": 99},
    {"task_id": "WH-T12", "type": "INBOUND", "order_id": "WO-1004", "item": "GBX-180 半成品", "qty": 4, "pickup": "CONV-IN", "dropoff": "WH-B", "urgent": False, "deadline_slot": 99},
]

# Locations for AGV routing (metres, DXF-derived where possible; conveyor has two service points)
LOCATION_OVERRIDES = {
    "CONV-IN": {"x_m": 16.0, "y_m": 4.3, "label": "成品输送带进料交接点"},
    "CONV-OUT": {"x_m": 27.5, "y_m": 3.4, "label": "成品输送带出库装车点"},
}


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def manhattan(a: dict, b: dict) -> float:
    return round(abs(a["x_m"] - b["x_m"]) + abs(a["y_m"] - b["y_m"]), 3)


def build_locations(factory: dict) -> dict:
    locs: dict[str, dict] = {
        "AGV-DEPOT": {
            "x_m": round(factory["areas"]["agv_depot"]["center_m"][0], 3),
            "y_m": round(factory["areas"]["agv_depot"]["center_m"][1], 3),
            "label": "AGV 待命点",
        },
        "CONV-01": {
            "x_m": round(factory["areas"]["conveyor"]["center_m"][0], 3),
            "y_m": round(factory["areas"]["conveyor"]["center_m"][1], 3),
            "label": "成品输送带中心",
        },
    }
    for z in factory["areas"]["warehouse_zones"]:
        locs[z["id"]] = {
            "x_m": round(z["center_m"][0], 3),
            "y_m": round(z["center_m"][1], 3),
            "label": f"仓库库区 {z['id']}",
        }
    for name, ov in LOCATION_OVERRIDES.items():
        locs[name] = dict(ov)
    return locs


def build_transport_matrix(factory: dict) -> dict:
    """Rectilinear AGV/transfer times between all key resources (metres + minutes)."""
    locs = build_locations(factory)
    for m in factory["machines"] + factory["inspection"]:
        locs[m["id"]] = {"x_m": round(m["center_m"][0], 3), "y_m": round(m["center_m"][1], 3), "label": m["name"]}
    # raw-material buffer from DXF
    locs["RAW-BUF"] = {
        "x_m": round(factory["areas"]["raw_buffer"]["center_m"][0], 3),
        "y_m": round(factory["areas"]["raw_buffer"]["center_m"][1], 3),
        "label": "原料缓冲区",
    }
    matrix = {}
    for a, pa in locs.items():
        matrix[a] = {}
        for b, pb in locs.items():
            d = manhattan(pa, pb)
            matrix[a][b] = {"distance_m": d, "travel_min": round(d / AGV_SPEED_M_PER_MIN, 3)}
    return {"speed_m_per_min": AGV_SPEED_M_PER_MIN, "locations": locs, "matrix": matrix}


def order_operations(order: dict) -> list[dict]:
    fam = FAMILIES[order["family"]]
    qty = float(order["qty"])
    ops = []
    for op in OPERATIONS:
        if op["code"] == "OP10":
            times = {m: round(qty * fam["op10_per_piece_min"] * CNC_FACTORS["OP10"][m], 2)
                     for m in op["eligible"]}
        elif op["code"] == "OP20":
            times = {m: round(qty * fam["op20_per_piece_min"] * CNC_FACTORS["OP20"][m], 2)
                     for m in op["eligible"]}
        elif op["code"] == "OP30":
            times = {"CMM-01": round(qty * fam["cmm_per_piece_min"] * CMM_INSPECTION_FACTOR, 2)}
        else:
            times = {"CONV-01": CONVEYOR_HANDLING_MIN}
        ops.append({
            "seq": op["seq"],
            "code": op["code"],
            "name": op["name"],
            "resource_type": op["resource_type"],
            "eligible": list(op["eligible"]),
            "times_min": times,
        })
    return ops


def enrich(factory_path: Path) -> dict:
    factory = json.loads(factory_path.read_text(encoding="utf-8"))
    transport = build_transport_matrix(factory)
    locs = transport["locations"]
    if "AGV-DEPOT" not in locs:
        raise ValueError("factory layout missing AGV depot")
    for m in factory["machines"] + factory["inspection"]:
        if m["id"] not in locs:
            locs[m["id"]] = {"x_m": m["center_m"][0], "y_m": m["center_m"][1], "label": m["name"]}

    orders = []
    for o in ORDERS:
        rec = dict(o)
        fam = FAMILIES[o["family"]]
        rec["product"] = fam["product"]
        rec["description"] = fam["description"]
        rec["setup_family"] = fam["setup_family"]
        rec["operations"] = order_operations(o)
        rec["due_min"] = o["due_slot"]
        orders.append(rec)

    tasks = []
    for t in WAREHOUSE_TASKS:
        rec = dict(t)
        p, d = locs[t["pickup"]], locs[t["dropoff"]]
        rec["pickup_xy_m"] = [p["x_m"], p["y_m"]]
        rec["dropoff_xy_m"] = [d["x_m"], d["y_m"]]
        rec["service_min"] = round(1.2 + 0.08 * t["qty"], 2)
        rec["distance_m"] = manhattan(p, d)
        tasks.append(rec)

    factory["schema_version"] = "capstone3.factory.v2"
    factory["enriched_at"] = now_iso()
    factory["process_model"] = {
        "families": FAMILIES,
        "operations": OPERATIONS,
        "setup_min_per_machine_family": SETUP_MIN_PER_MACHINE_FAMILY,
        "conveyor_handling_min": CONVEYOR_HANDLING_MIN,
        "cnc_factors": CNC_FACTORS,
        "agv_speed_m_per_min": AGV_SPEED_M_PER_MIN,
    }
    factory["work_orders"] = orders
    factory["warehouse_tasks"] = tasks
    factory["transport"] = transport
    factory["kpi_baseline"] = {
        "planned_orders": len(orders),
        "planned_pieces": sum(o["qty"] for o in orders),
        "warehouse_tasks": len(tasks),
        "cnc_count": len(factory["machines"]),
        "sensor_count": len(factory["sensors"]),
    }

    factory_path.write_text(json.dumps(factory, ensure_ascii=False, indent=2), encoding="utf-8")
    return factory


def main():
    ap = argparse.ArgumentParser(description="Build Capstone 3 process/order/warehouse data model")
    ap.add_argument("--factory", default=str(DEFAULT_FACTORY))
    args = ap.parse_args()
    f = enrich(Path(args.factory))
    print(f"[OK] data model enriched -> {args.factory}")
    print(f"     orders={len(f['work_orders'])} pieces={f['kpi_baseline']['planned_pieces']} "
          f"families={len(FAMILIES)} warehouse_tasks={len(f['warehouse_tasks'])} "
          f"locations={len(f['transport']['locations'])}")


if __name__ == "__main__":
    main()
