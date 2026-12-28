#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R3 CSV -> MES JSON: build map.json (stations + AGV road network) and tasks.json.

Inputs:
    Output_Data/R3_DataOrg_Dispatch/workstations.csv   R2 station coordinates (m)
    Output_Data/R3_DataOrg_Dispatch/agv_nodes.csv      R2 road-network nodes
    Output_Data/R3_DataOrg_Dispatch/agv_edges.csv      R2 road-network edges
    Output_Data/R3_DataOrg_Dispatch/factory_data.json  existing Capstone 3 data model (transport + warehouse_tasks)

Outputs:
    Output_Data/R3_DataOrg_Dispatch/map.json    MES map: 20 physical stations + 14 transport locations + road network
    Output_Data/R3_DataOrg_Dispatch/tasks.json  MES transport tasks (12 tasks from the Capstone 3 model)

Run (from repository root):
    python Python_Scripts/R3_DataOrg_Dispatch/scripts/csv_to_mes_json.py
"""
from __future__ import annotations

import argparse
import csv
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R3_DataOrg_Dispatch"
DEFAULT_STATIONS = OUT_DIR / "workstations.csv"
DEFAULT_NODES = OUT_DIR / "agv_nodes.csv"
DEFAULT_EDGES = OUT_DIR / "agv_edges.csv"
DEFAULT_FACTORY = OUT_DIR / "factory_data.json"
DEFAULT_OUT_DIR = OUT_DIR


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _read_csv(path: Path) -> list[dict[str, str]]:
    with Path(path).open(encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def _num(value: str) -> float:
    return round(float(value), 3)


def build_map(stations_path: Path, nodes_path: Path, edges_path: Path,
              factory_path: Path) -> dict[str, Any]:
    stations_raw = _read_csv(stations_path)
    nodes_raw = _read_csv(nodes_path)
    edges_raw = _read_csv(edges_path)
    factory = json.loads(Path(factory_path).read_text(encoding="utf-8"))

    stations = [{
        "id": r["location_id"],
        "type": r["location_type"],
        "x_m": _num(r["x_m"]),
        "y_m": _num(r["y_m"]),
        "label": r.get("label", ""),
        "source": r.get("source_entity", ""),
    } for r in stations_raw]
    station_ids = {s["id"] for s in stations}

    # Canonical 14 transport locations used by tasks.json. Every one must be present in the CSV.
    transport_locations: dict[str, dict[str, Any]] = {}
    transport = factory.get("transport", {})
    for loc_id, loc in sorted(transport.get("locations", {}).items()):
        if loc_id not in station_ids:
            raise ValueError(f"transport location missing from workstations.csv: {loc_id}")
        transport_locations[loc_id] = {
            "x_m": round(float(loc["x_m"]), 3),
            "y_m": round(float(loc["y_m"]), 3),
            "label": loc.get("label", ""),
        }

    nodes = [{
        "id": r["node_id"], "kind": r.get("node_kind", ""),
        "x_m": _num(r["x_m"]), "y_m": _num(r["y_m"]),
    } for r in nodes_raw]
    edges = [{
        "id": r["edge_id"], "from": r["from_node"], "to": r["to_node"],
        "length_m": _num(r["length_m"]), "speed_mps": _num(r["speed_mps"]),
        "travel_s": _num(r["travel_s"]), "kind": r.get("kind", ""),
    } for r in edges_raw]

    layout = factory.get("layout", {})
    return {
        "schema": "mes.map.v1",
        "generated_at": _now_iso(),
        "coordinate_unit": "m",
        "source": {
            "workstations_csv": stations_path.name,
            "agv_nodes_csv": nodes_path.name,
            "agv_edges_csv": edges_path.name,
            "factory_data": factory_path.name,
        },
        "layout": {
            "x_min_m": round(float(layout.get("x_min", 0.0)) / 1000.0, 3),
            "y_min_m": round(float(layout.get("y_min", 0.0)) / 1000.0, 3),
            "x_max_m": round(float(layout.get("x_max", 40000.0)) / 1000.0, 3),
            "y_max_m": round(float(layout.get("y_max", 24000.0)) / 1000.0, 3),
            "width_m": round(float(layout.get("width_m", 40.0)), 3),
            "height_m": round(float(layout.get("height_m", 24.0)), 3),
        },
        "stations": stations,
        "transport_locations": transport_locations,
        "road_network": {
            "node_count": len(nodes),
            "edge_count": len(edges),
            "nodes": nodes,
            "edges": edges,
        },
    }


def build_tasks(factory_path: Path, map_doc: dict[str, Any]) -> dict[str, Any]:
    factory = json.loads(Path(factory_path).read_text(encoding="utf-8"))
    locs = map_doc["transport_locations"]
    tasks = []
    for t in factory.get("warehouse_tasks", []):
        pickup, dropoff = t["pickup"], t["dropoff"]
        for loc_id in (pickup, dropoff):
            if loc_id not in locs:
                raise ValueError(f"task {t.get('task_id')} references unknown location: {loc_id}")
        service_min = float(t.get("service_min", 0.0))
        urgent = bool(t.get("urgent", False))
        tasks.append({
            "task_id": t["task_id"],
            "type": t["type"],
            "order_id": t.get("order_id", ""),
            "item": t.get("item", ""),
            "qty": int(t.get("qty", 0)),
            "priority": "HIGH" if urgent else "NORMAL",
            "urgent": urgent,
            "deadline_slot": int(t.get("deadline_slot", 99)),
            "pickup": pickup,
            "dropoff": dropoff,
            "pickup_xy_m": [locs[pickup]["x_m"], locs[pickup]["y_m"]],
            "dropoff_xy_m": [locs[dropoff]["x_m"], locs[dropoff]["y_m"]],
            "service_min": round(service_min, 3),
            "service_s": round(service_min * 60.0, 3),
        })
    return {
        "schema": "mes.transport_tasks.v1",
        "generated_at": _now_iso(),
        "source": "factory_data.json#warehouse_tasks",
        "agv": {
            "count": 2,
            "depot": "AGV-DEPOT",
            "default_speed_mps": 0.75,
        },
        "task_count": len(tasks),
        "counts": {
            "INBOUND": sum(1 for t in tasks if t["type"] == "INBOUND"),
            "OUTBOUND": sum(1 for t in tasks if t["type"] == "OUTBOUND"),
            "urgent": sum(1 for t in tasks if t["urgent"]),
        },
        "tasks": tasks,
    }


def run(stations_path: Path, nodes_path: Path, edges_path: Path, factory_path: Path,
        out_dir: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    map_doc = build_map(stations_path, nodes_path, edges_path, factory_path)
    tasks_doc = build_tasks(factory_path, map_doc)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "map.json").write_text(json.dumps(map_doc, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "tasks.json").write_text(json.dumps(tasks_doc, ensure_ascii=False, indent=2), encoding="utf-8")
    return map_doc, tasks_doc


def main() -> int:
    ap = argparse.ArgumentParser(description="R3: CSV -> MES map.json + tasks.json")
    ap.add_argument("--stations", default=str(DEFAULT_STATIONS))
    ap.add_argument("--nodes", default=str(DEFAULT_NODES))
    ap.add_argument("--edges", default=str(DEFAULT_EDGES))
    ap.add_argument("--factory", default=str(DEFAULT_FACTORY))
    ap.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR))
    args = ap.parse_args()
    map_doc, tasks_doc = run(Path(args.stations).resolve(), Path(args.nodes).resolve(),
                             Path(args.edges).resolve(), Path(args.factory).resolve(),
                             Path(args.out_dir).resolve())
    out = Path(args.out_dir).resolve()
    print(f"[OK] csv_to_mes_json: map.json ({len(map_doc['stations'])} stations, "
          f"{map_doc['road_network']['node_count']} road nodes, {map_doc['road_network']['edge_count']} edges), "
          f"tasks.json ({tasks_doc['task_count']} tasks)")
    print(f"     -> {out / 'map.json'}")
    print(f"     -> {out / 'tasks.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
