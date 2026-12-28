#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R2 DXF -> CSV extractor: station coordinates + AGV road network nodes/edges.

This is the role-oriented CSV bridge required by the R2 task landing plan.
It reads the factory layout DXF with ezdxf (no AutoCAD / COM needed) and emits:

    Output_Data/R2_DataExtract_PathPlanning/workstations.csv   # 工位 / 功能区坐标（m）
    Output_Data/R2_DataExtract_PathPlanning/agv_nodes.csv      # AGV 路网节点（ROUTE 折线 + 工位接入点）
    Output_Data/R2_DataExtract_PathPlanning/agv_edges.csv      # AGV 路网边（长度、限速、通行时间）

The ROUTE layer polyline is the AGV main aisle.  Every station is connected to
the nearest point of that aisle by a short spur; the projection point becomes a
junction node so the road network is planar and routable by A*.

Run (from repository root):
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/dxf_to_csv.py
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/dxf_to_csv.py --dxf CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf --out-dir Output_Data/R2_DataExtract_PathPlanning
"""
from __future__ import annotations

import argparse
import csv
import math
import re
from pathlib import Path
from typing import Any

import ezdxf

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
DEFAULT_DXF = REPO_ROOT / "CAD_Models" / "R2_DataExtract_PathPlanning" / "factory_layout.dxf"
DEFAULT_OUT_DIR = REPO_ROOT / "Output_Data" / "R2_DataExtract_PathPlanning"

STATION_FIELDS = ["location_id", "location_type", "x_m", "y_m", "x_mm", "y_mm",
                  "source_entity", "source_layer", "label"]
NODE_FIELDS = ["node_id", "node_kind", "x_m", "y_m", "entity_ref"]
EDGE_FIELDS = ["edge_id", "from_node", "to_node", "length_m", "speed_mps", "travel_s",
               "kind", "source"]

ROUTE_SPEED_MPS = 0.75   # 45 m/min, aligned with Capstone 3 AGV speed
SPUR_SPEED_MPS = 0.50

# Display labels for DXF areas that are only labelled by separate TEXT entities.
AREA_LABELS = {
    "RAW-BUF": "原料缓冲区",
    "CONV-01": "成品输送带中心",
    "CONV-IN": "成品输送带进料交接点",
    "CONV-OUT": "成品输送带出库装车点",
    "AGV-DEPOT": "AGV 待命点",
    "HT-01": "热处理区 HT-01",
    "CHG-ZONE": "AGV 充电区",
    "WH-A": "仓库库区 WH-A",
    "WH-B": "仓库库区 WH-B",
    "WH-C": "仓库库区 WH-C",
    "WH-D": "仓库库区 WH-D",
}
AREA_TYPES = {
    "RAW-BUF": "buffer", "CONV-01": "conveyor", "CONV-IN": "handoff",
    "CONV-OUT": "handoff", "AGV-DEPOT": "agv_depot", "HT-01": "heat_treat",
    "CHG-ZONE": "charger_zone", "WH-A": "warehouse_zone", "WH-B": "warehouse_zone",
    "WH-C": "warehouse_zone", "WH-D": "warehouse_zone",
}
STATION_ORDER = [
    "CNC-01", "CNC-02", "CNC-03", "CNC-04", "CMM-01",
    "RAW-BUF", "CONV-01", "CONV-IN", "CONV-OUT",
    "WH-A", "WH-B", "WH-C", "WH-D", "AGV-DEPOT",
    "HT-01", "HT-FURN-01", "HT-FURN-02", "CHG-ZONE", "CHG-01", "CHG-02",
]


def _r(value: float, ndigits: int = 3) -> float:
    return round(float(value), ndigits)


def _centroid(points: list[tuple[float, float]]) -> tuple[float, float]:
    """Area centroid of a closed polygon (falls back to vertex mean)."""
    pts = list(points)
    if len(pts) >= 2 and pts[0] == pts[-1]:
        pts = pts[:-1]
    area2 = 0.0
    cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
        cross = x1 * y2 - x2 * y1
        area2 += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    if abs(area2) < 1e-9:
        return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    return (cx / (3.0 * area2), cy / (3.0 * area2))


def _inside(point: tuple[float, float], polygon: list[tuple[float, float]]) -> bool:
    x, y = point
    inside = False
    n = len(polygon)
    for i in range(n):
        x1, y1 = polygon[i]
        x2, y2 = polygon[(i + 1) % n]
        if ((y1 > y) != (y2 > y)) and (x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-15) + x1):
            inside = not inside
    return inside


def _polyline_points(entity) -> list[tuple[float, float]]:
    """Return LWPOLYLINE/POLYLINE vertices in metres."""
    return [(float(p[0]) / 1000.0, float(p[1]) / 1000.0) for p in entity.get_points("xy")]


def extract_stations(dxf_path: Path) -> list[dict[str, Any]]:
    """Extract physical stations and functional areas from the layout DXF."""
    doc = ezdxf.readfile(str(dxf_path))
    msp = doc.modelspace()
    rows: dict[str, dict[str, Any]] = {}

    # 1) block inserts with attributes: CNC, CMM, furnaces, chargers
    for ent in msp.query("INSERT"):
        block = ent.dxf.name
        attrs = {a.dxf.tag: a.dxf.text for a in ent.attribs}
        layer = ent.dxf.layer
        if block == "CNC_MACHINE":
            loc_id, kind = attrs["MACHINE_ID"], "cnc"
            label = attrs.get("LABEL", loc_id)
        elif block == "CMM_STATION":
            loc_id, kind = attrs["MACHINE_ID"], "cmm"
            label = attrs.get("LABEL", loc_id)
        elif block == "HEAT_TREAT_FURNACE":
            loc_id, kind = attrs["EQUIPMENT_ID"], "furnace"
            label = attrs.get("LABEL", loc_id)
        elif block == "AGV_CHARGER":
            loc_id, kind = attrs["CHARGER_ID"], "charger"
            label = attrs.get("LABEL", loc_id)
        else:
            continue
        x_m, y_m = float(ent.dxf.insert.x) / 1000.0, float(ent.dxf.insert.y) / 1000.0
        rows[loc_id] = {
            "location_id": loc_id, "location_type": kind,
            "x_m": _r(x_m), "y_m": _r(y_m), "x_mm": _r(x_m * 1000, 1), "y_mm": _r(y_m * 1000, 1),
            "source_entity": f"INSERT:{block}", "source_layer": layer, "label": label,
        }

    # 2) area polylines: buffer, conveyor, AGV depot, heat-treat zone, charger zone, warehouse zones
    warehouse_zone_polys: list[list[tuple[float, float]]] = []
    for ent in msp.query("LWPOLYLINE"):
        layer = ent.dxf.layer
        pts = _polyline_points(ent)
        if not pts:
            continue
        cx, cy = _centroid(pts)
        if layer == "WAREHOUSE_ZONE":
            warehouse_zone_polys.append(pts)
            continue
        area_by_layer = {
            "BUFFER": ("RAW-BUF", "buffer"),
            "CONVEYOR": ("CONV-01", "conveyor"),
            "AGV": ("AGV-DEPOT", "agv_depot"),
            "HEAT_TREAT": ("HT-01", "heat_treat"),
            "CHARGER": ("CHG-ZONE", "charger_zone"),
        }
        if layer not in area_by_layer:
            continue
        loc_id, kind = area_by_layer[layer]
        rows[loc_id] = {
            "location_id": loc_id, "location_type": kind,
            "x_m": _r(cx), "y_m": _r(cy), "x_mm": _r(cx * 1000, 1), "y_mm": _r(cy * 1000, 1),
            "source_entity": "LWPOLYLINE", "source_layer": layer,
            "label": AREA_LABELS.get(loc_id, loc_id),
        }

    # warehouse zone texts WH-A..WH-D: match TEXT insert point inside each polygon
    zone_points: dict[str, tuple[float, float]] = {}
    for ent in msp.query("TEXT"):
        txt = (ent.dxf.text or "").strip()
        if re.fullmatch(r"WH-[A-D]", txt):
            zone_points[txt] = (float(ent.dxf.insert.x) / 1000.0, float(ent.dxf.insert.y) / 1000.0)
    for zone_id, (zx, zy) in sorted(zone_points.items()):
        matched = next((poly for poly in warehouse_zone_polys if _inside((zx, zy), poly)), None)
        if matched is None:
            continue
        cx, cy = _centroid(matched)
        rows[zone_id] = {
            "location_id": zone_id, "location_type": "warehouse_zone",
            "x_m": _r(cx), "y_m": _r(cy), "x_mm": _r(cx * 1000, 1), "y_mm": _r(cy * 1000, 1),
            "source_entity": "LWPOLYLINE+TEXT", "source_layer": "WAREHOUSE_ZONE",
            "label": AREA_LABELS.get(zone_id, zone_id),
        }

    # 3) derived handoff points anchored on DXF geometry (no magic coordinates):
    #    CONV-IN  = 2.0 m from the conveyor west edge on its centre line
    #    CONV-OUT = 0.4 m inside the AGV depot east edge, 0.2 m below its south edge
    conv = next((e for e in msp.query('LWPOLYLINE[layer=="CONVEYOR"]')), None)
    depot = next((e for e in msp.query('LWPOLYLINE[layer=="AGV"]')), None)
    if conv is not None:
        pts = _polyline_points(conv)
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        cx, cy = (min(xs) + max(xs)) / 2.0, (min(ys) + max(ys)) / 2.0
        x_m = min(xs) + 2.0
        rows["CONV-IN"] = {
            "location_id": "CONV-IN", "location_type": "handoff",
            "x_m": _r(x_m), "y_m": _r(cy), "x_mm": _r(x_m * 1000, 1), "y_mm": _r(cy * 1000, 1),
            "source_entity": "DERIVED:CONVEYOR_WEST+2m", "source_layer": "CONVEYOR",
            "label": AREA_LABELS["CONV-IN"],
        }
    if depot is not None:
        pts = _polyline_points(depot)
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        x_m, y_m = max(xs) - 0.4, min(ys) - 0.2
        rows["CONV-OUT"] = {
            "location_id": "CONV-OUT", "location_type": "handoff",
            "x_m": _r(x_m), "y_m": _r(y_m), "x_mm": _r(x_m * 1000, 1), "y_mm": _r(y_m * 1000, 1),
            "source_entity": "DERIVED:AGV_EAST-0.4m,SOUTH-0.2m", "source_layer": "AGV",
            "label": AREA_LABELS["CONV-OUT"],
        }

    ordered = [rows[k] for k in STATION_ORDER if k in rows]
    extras = sorted(k for k in rows if k not in STATION_ORDER)
    ordered.extend(rows[k] for k in extras)
    return ordered


def _route_segments(dxf_path: Path) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    doc = ezdxf.readfile(str(dxf_path))
    msp = doc.modelspace()
    route = next((e for e in msp.query('LWPOLYLINE[layer=="ROUTE"]')), None)
    if route is None:
        raise ValueError(f"DXF has no ROUTE polyline: {dxf_path}")
    pts = _polyline_points(route)
    if len(pts) < 2:
        raise ValueError("ROUTE polyline has fewer than 2 vertices")
    return [(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]


def _project_on_segment(point: tuple[float, float], a: tuple[float, float], b: tuple[float, float]):
    px, py = point
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    denom = dx * dx + dy * dy
    if denom < 1e-12:
        return 0.0, a, math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
    qx, qy = ax + t * dx, ay + t * dy
    return t, (qx, qy), math.hypot(px - qx, py - qy)


def _same_xy(a: tuple[float, float], b: tuple[float, float], tol: float = 0.002) -> bool:
    return abs(a[0] - b[0]) <= tol and abs(a[1] - b[1]) <= tol


def build_road_network(stations: list[dict[str, Any]],
                       segments: list[tuple[tuple[float, float], tuple[float, float]]]):
    """Build a planar road graph: ROUTE vertices + projected junctions + station spurs."""
    nodes: dict[str, dict[str, Any]] = {}
    spurs: list[dict[str, Any]] = []

    stations = [s for s in stations if not str(s["location_id"]).startswith("S-")]
    station_xy = {str(s["location_id"]): (float(s["x_m"]), float(s["y_m"])) for s in stations}

    # Station nodes
    for s in stations:
        loc = str(s["location_id"])
        nodes[loc] = {"node_id": loc, "node_kind": "station", "x_m": _r(s["x_m"]), "y_m": _r(s["y_m"]),
                      "entity_ref": str(s["source_entity"])}

    # ROUTE vertices.  A vertex coincident with a station reuses the station node id, so there is
    # exactly one graph node per physical point (e.g. WH-B sits on the east end of the aisle).
    vertices: list[tuple[float, float]] = [segments[0][0]] + [b for _a, b in segments]
    vertex_node: list[str] = []
    for i, pt in enumerate(vertices):
        matched = next((loc for loc, xy in station_xy.items() if _same_xy(pt, xy)), None)
        if matched is not None:
            vertex_node.append(matched)
            continue
        rid = f"R{i + 1:02d}"
        vertex_node.append(rid)
        nodes[rid] = {"node_id": rid, "node_kind": "route", "x_m": _r(pt[0]), "y_m": _r(pt[1]),
                      "entity_ref": f"ROUTE:vertex{i}"}

    # Each route segment starts with its two endpoints; stations and junctions are inserted by t.
    seg_points: list[list[tuple[float, str]]] = [
        [(0.0, vertex_node[i]), (1.0, vertex_node[i + 1])]
        for i in range(len(segments))
    ]
    route_station_ids = {nid for nid in vertex_node if nid in station_xy}
    projections: dict[str, tuple[int, float, float, tuple[float, float]]] = {}
    for s in stations:
        loc = str(s["location_id"])
        if loc in route_station_ids:
            continue
        pt = station_xy[loc]
        best = None
        for i, (a, b) in enumerate(segments):
            t, q, dist = _project_on_segment(pt, a, b)
            if best is None or dist < best[2] - 1e-9:
                best = (i, t, dist, q)
        if best is not None:
            projections[loc] = best

    # Pass 1: stations lying exactly on the aisle become route split points themselves,
    # before non-exact stations create junctions that could coincide with them.
    for loc, (seg_i, t, dist, _q) in projections.items():
        if dist <= 1e-6:
            seg_points[seg_i].append((t, loc))

    # Pass 2: attach every other station to a junction (or an endpoint) via a spur.
    junction_seq = 0
    for loc, (seg_i, t, dist, q) in projections.items():
        if dist <= 1e-6:
            continue
        if t <= 1e-9:
            attach = vertex_node[seg_i]
        elif t >= 1.0 - 1e-9:
            attach = vertex_node[seg_i + 1]
        else:
            existing = None
            for _t, nid in seg_points[seg_i]:
                if _same_xy((nodes[nid]["x_m"], nodes[nid]["y_m"]), (_r(q[0]), _r(q[1]))):
                    existing = nid
                    break
            if existing is None:
                junction_seq += 1
                existing = f"J{junction_seq:02d}"
                nodes[existing] = {"node_id": existing, "node_kind": "junction",
                                   "x_m": _r(q[0]), "y_m": _r(q[1]),
                                   "entity_ref": f"ROUTE:segment{seg_i}"}
                seg_points[seg_i].append((t, existing))
            attach = existing
        spurs.append({"from_node": loc, "to_node": attach,
                      "length_m": _r(dist), "speed_mps": SPUR_SPEED_MPS,
                      "travel_s": _r(dist / SPUR_SPEED_MPS), "kind": "spur",
                      "source": f"station:{loc}"})

    # Build route edges between consecutive unique split points (dedupe by node id keeping smallest t).
    route_edges = []
    seen_edges = set()
    for i, pts in enumerate(seg_points):
        unique: dict[str, float] = {}
        for t, nid in sorted(pts, key=lambda x: (x[0], x[1])):
            if nid not in unique:
                unique[nid] = t
        ordered = sorted(unique.items(), key=lambda kv: kv[1])
        for (n1, _t1), (n2, _t2) in zip(ordered, ordered[1:]):
            if n1 == n2:
                continue
            key = tuple(sorted((n1, n2)))
            if key in seen_edges:
                continue
            a, b = nodes[n1], nodes[n2]
            length = math.hypot(b["x_m"] - a["x_m"], b["y_m"] - a["y_m"])
            if length <= 1e-9:
                continue
            seen_edges.add(key)
            route_edges.append({"from_node": n1, "to_node": n2,
                                "length_m": _r(length), "speed_mps": ROUTE_SPEED_MPS,
                                "travel_s": _r(length / ROUTE_SPEED_MPS), "kind": "route",
                                "source": f"ROUTE:segment{i}"})
    edges = route_edges + spurs
    for idx, e in enumerate(edges, start=1):
        e["edge_id"] = f"E{idx:03d}"
    edges = [{k: e[k] for k in EDGE_FIELDS} for e in edges]
    node_rows = [nodes[k] for k in sorted(nodes)]
    return node_rows, edges


def write_csv(path: Path, fields: list[str], rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k, "") for k in fields})


def run(dxf_path: Path, out_dir: Path) -> dict[str, Any]:
    stations = extract_stations(dxf_path)
    segments = _route_segments(dxf_path)
    nodes, edges = build_road_network(stations, segments)
    out_dir.mkdir(parents=True, exist_ok=True)
    write_csv(out_dir / "workstations.csv", STATION_FIELDS, stations)
    write_csv(out_dir / "agv_nodes.csv", NODE_FIELDS, nodes)
    write_csv(out_dir / "agv_edges.csv", EDGE_FIELDS, edges)
    route_length = sum(float(e["length_m"]) for e in edges if e["kind"] == "route")
    return {"stations": len(stations), "nodes": len(nodes), "edges": len(edges),
            "route_edges": sum(1 for e in edges if e["kind"] == "route"),
            "spur_edges": sum(1 for e in edges if e["kind"] == "spur"),
            "route_length_m": round(route_length, 3)}


def main() -> int:
    parser = argparse.ArgumentParser(description="R2: extract workstation + AGV road-network CSV from DXF")
    parser.add_argument("--dxf", default=str(DEFAULT_DXF))
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR))
    args = parser.parse_args()
    result = run(Path(args.dxf).resolve(), Path(args.out_dir).resolve())
    print(f"[OK] dxf_to_csv: {result['stations']} workstations, {result['nodes']} nodes, "
          f"{result['edges']} edges ({result['route_edges']} route + {result['spur_edges']} spur)")
    print(f"     -> {Path(args.out_dir).resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
