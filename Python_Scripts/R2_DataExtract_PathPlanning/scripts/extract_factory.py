#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Extract the digital-twin factory layout from DXF with ezdxf + shapely.

Output: Output_Data/R2_DataExtract_PathPlanning/factory_data.extracted.json (raw extraction snapshot)

R2 standalone note: this role keeps the enriched sample factory_data.json for
optimizers, so the default raw extraction is written to
factory_data.extracted.json instead of overwriting the enriched model.

Spatial queries demonstrated:
  * block-reference footprint polygon / bounding box / centroid / area
  * closed LWPOLYLINE area extraction (buffer, conveyor, warehouse, zones)
  * sensor point containment / distance query against target footprints
  * machine overlap check and layer entity statistics

Run (from repository root):
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/extract_factory.py
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/extract_factory.py --dxf CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf --out Output_Data/R2_DataExtract_PathPlanning/factory_data.extracted.json
"""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import ezdxf
from ezdxf import bbox as ezbbox
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
CAD_DIR = REPO_ROOT / "CAD_Models" / "R2_DataExtract_PathPlanning"
OUT_DIR = REPO_ROOT / "Output_Data" / "R2_DataExtract_PathPlanning"
DEFAULT_DXF = CAD_DIR / "factory_layout.dxf"
DEFAULT_OUT = OUT_DIR / "factory_data.extracted.json"


def portable_source(dxf_path: Path) -> str:
    """Repo-relative POSIX path when possible (keeps the JSON snapshot portable)."""
    try:
        return dxf_path.resolve().relative_to(REPO_ROOT.resolve()).as_posix()
    except ValueError:
        return dxf_path.name

AREA_LAYER_IDS = {
    "BUFFER": "RAW-BUF",
    "CONVEYOR": "CONV-01",
    "WAREHOUSE": "WAREHOUSE",
    "AGV": "AGV-DEPOT",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def attrib_dict(insert) -> dict:
    out = {}
    for att in insert.attribs:
        out[att.dxf.tag] = str(att.dxf.text).strip()
    return out


def insert_polygon(insert) -> Polygon | None:
    """Return the largest closed polyline footprint of a block insert (WCS)."""
    candidates = []
    for ent in insert.virtual_entities():
        if ent.dxftype() == "LWPOLYLINE" and ent.closed:
            pts = [(float(p[0]), float(p[1])) for p in ent.get_points("xy")]
            if len(pts) >= 3:
                candidates.append(pts)
    if not candidates:
        return None
    pts = max(candidates, key=len)
    poly = Polygon(pts)
    if not poly.is_valid:
        poly = poly.buffer(0)
    return poly


def point_of_insert(insert) -> Point:
    p = insert.dxf.insert
    return Point(float(p.x), float(p.y))


def poly_from_lwpolyline(ent) -> Polygon | None:
    pts = [(float(p[0]), float(p[1])) for p in ent.get_points("xy")]
    if len(pts) < 3:
        return None
    poly = Polygon(pts)
    if not poly.is_valid:
        poly = poly.buffer(0)
    return poly


def find_zone_label(msp, poly: Polygon) -> str | None:
    """Find the short WH-x label text located inside a zone polygon."""
    for ent in msp:
        if ent.dxftype() not in ("TEXT", "MTEXT"):
            continue
        try:
            text = ent.dxf.text if ent.dxftype() == "TEXT" else ent.text
        except Exception:
            continue
        text = str(text or "").strip()
        m = re.match(r"^(WH-[A-Z])$", text)
        if not m:
            continue
        try:
            pos = ent.dxf.insert
            pt = Point(float(pos.x), float(pos.y))
        except Exception:
            continue
        if poly.buffer(50).contains(pt):
            return m.group(1)
    return None


def area_record(area_id: str, area_type: str, layer: str, poly: Polygon, label: str | None = None) -> dict:
    c = poly.centroid
    minx, miny, maxx, maxy = poly.bounds
    return {
        "id": area_id,
        "type": area_type,
        "name": label or area_id,
        "layer": layer,
        "center_mm": [round(c.x, 2), round(c.y, 2)],
        "center_m": [round(c.x / 1000.0, 4), round(c.y / 1000.0, 4)],
        "footprint_mm": {
            "x_min": round(minx, 2), "y_min": round(miny, 2),
            "x_max": round(maxx, 2), "y_max": round(maxy, 2),
            "width": round(maxx - minx, 2), "height": round(maxy - miny, 2),
            "area_m2": round(poly.area / 1e6, 4),
        },
        "polygon_mm": [[round(x, 2), round(y, 2)] for x, y in list(poly.exterior.coords)[:-1]],
        "sensors": [],
    }


def machine_record(insert, poly: Polygon, expected_type: str) -> dict:
    attrs = attrib_dict(insert)
    mid = attrs.get("MACHINE_ID") or f"UNKNOWN-{insert.dxf.handle}"
    caps = [c.strip() for c in attrs.get("CAPABILITY", "").split("|") if c.strip()]
    c = poly.centroid
    minx, miny, maxx, maxy = poly.bounds
    return {
        "id": mid,
        "type": attrs.get("MACHINE_TYPE") or expected_type,
        "name": attrs.get("LABEL") or mid,
        "layer": insert.dxf.layer,
        "block": insert.dxf.name,
        "capabilities": caps,
        "center_mm": [round(c.x, 2), round(c.y, 2)],
        "center_m": [round(c.x / 1000.0, 4), round(c.y / 1000.0, 4)],
        "footprint_mm": {
            "x_min": round(minx, 2), "y_min": round(miny, 2),
            "x_max": round(maxx, 2), "y_max": round(maxy, 2),
            "width": round(maxx - minx, 2), "height": round(maxy - miny, 2),
            "area_m2": round(poly.area / 1e6, 4),
        },
        "polygon_mm": [[round(x, 2), round(y, 2)] for x, y in list(poly.exterior.coords)[:-1]],
        "sensors": [],
        "status": "RUNNING",
        "enabled": True,
    }


def extract(dxf_path: Path, out_path: Path) -> dict:
    if not dxf_path.exists():
        raise FileNotFoundError(
            f"DXF not found: {dxf_path}\nRun: python Python_Scripts/R1_CAD_Process/tools/generate_factory_dxf.py --out CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf"
        )
    doc = ezdxf.readfile(dxf_path)
    msp = doc.modelspace()

    machines: list[dict] = []
    inspection: list[dict] = []
    areas: dict[str, dict] = {}
    zones: list[dict] = []
    sensors: list[dict] = []
    layer_counts: Counter = Counter()
    text_entities: list[str] = []

    for ent in msp:
        layer = ent.dxf.layer
        layer_counts[layer] += 1
        etype = ent.dxftype()

        if etype == "INSERT":
            block = ent.dxf.name
            if layer == "MACHINE" or block == "CNC_MACHINE":
                poly = insert_polygon(ent)
                if poly is not None:
                    machines.append(machine_record(ent, poly, "CNC"))
            elif layer == "INSPECTION" or block == "CMM_STATION":
                poly = insert_polygon(ent)
                if poly is not None:
                    rec = machine_record(ent, poly, "CMM")
                    inspection.append(rec)
            elif layer == "SENSOR" or block == "SENSOR_POINT":
                attrs = attrib_dict(ent)
                pt = point_of_insert(ent)
                sensors.append({
                    "id": attrs.get("SENSOR_ID") or f"SENSOR-{ent.dxf.handle}",
                    "target_id": attrs.get("TARGET_ID", ""),
                    "metric": attrs.get("METRIC", ""),
                    "unit": attrs.get("UNIT", ""),
                    "alarm_high": float(attrs.get("ALARM_HIGH", "0") or 0),
                    "label": attrs.get("LABEL", ""),
                    "center_mm": [round(pt.x, 2), round(pt.y, 2)],
                    "center_m": [round(pt.x / 1000.0, 4), round(pt.y / 1000.0, 4)],
                    "layer": layer,
                    "inside_target": None,
                    "distance_to_target_mm": None,
                })
        elif etype == "LWPOLYLINE" and layer in AREA_LAYER_IDS:
            poly = poly_from_lwpolyline(ent)
            if poly is None:
                continue
            area_id = AREA_LAYER_IDS[layer]
            if layer == "BUFFER":
                areas["raw_buffer"] = area_record(area_id, "raw_buffer", layer, poly, "原料缓冲区")
            elif layer == "CONVEYOR":
                areas["conveyor"] = area_record(area_id, "conveyor", layer, poly, "成品输送带")
            elif layer == "WAREHOUSE":
                areas["warehouse"] = area_record(area_id, "warehouse", layer, poly, "成品仓储区")
            elif layer == "AGV":
                areas["agv_depot"] = area_record(area_id, "agv_depot", layer, poly, "AGV待命点")
        elif etype == "LWPOLYLINE" and layer == "WAREHOUSE_ZONE":
            poly = poly_from_lwpolyline(ent)
            if poly is None:
                continue
            zid = find_zone_label(msp, poly) or f"WH-{len(zones) + 1:02d}"
            zones.append(area_record(zid, "warehouse_zone", layer, poly, zid))
        elif etype in ("TEXT", "MTEXT"):
            try:
                text_entities.append(str(ent.dxf.text if etype == "TEXT" else ent.text).strip())
            except Exception:
                pass

    # Keep deterministic order
    machines.sort(key=lambda m: m["id"])
    inspection.sort(key=lambda m: m["id"])
    zones.sort(key=lambda z: z["id"])
    sensors.sort(key=lambda s: s["id"])
    areas["warehouse_zones"] = zones

    # ---- Spatial queries with shapely -------------------------------------
    target_polys: dict[str, Polygon] = {}
    for m in machines + inspection:
        target_polys[m["id"]] = Polygon(m["polygon_mm"])
    for key, rec in areas.items():
        if key == "warehouse_zones":
            for z in rec:
                target_polys[z["id"]] = Polygon(z["polygon_mm"])
        else:
            target_polys[rec["id"]] = Polygon(rec["polygon_mm"])

    # Per-machine sensor association (declared target + spatial containment check)
    target_records: dict[str, dict] = {}
    for m in machines + inspection:
        target_records[m["id"]] = m
    for key, rec in areas.items():
        if key == "warehouse_zones":
            for z in rec:
                target_records[z["id"]] = z
        else:
            target_records[rec["id"]] = rec

    for s in sensors:
        tid = s["target_id"]
        pt = Point(s["center_mm"])
        poly = target_polys.get(tid)
        if poly is not None:
            s["inside_target"] = bool(poly.buffer(1e-6).covers(pt))
            s["distance_to_target_mm"] = round(float(poly.distance(pt)), 2)
        if tid in target_records:
            target_records[tid].setdefault("sensors", []).append(s["id"])

    # Check CNC footprint overlaps (should be 0)
    overlaps = []
    for i in range(len(machines)):
        for j in range(i + 1, len(machines)):
            a = Polygon(machines[i]["polygon_mm"])
            b = Polygon(machines[j]["polygon_mm"])
            if a.intersects(b):
                overlaps.append([machines[i]["id"], machines[j]["id"]])

    # Check that all sensors lie inside the building wall
    wall_polys = []
    for ent in msp:
        if ent.dxftype() == "LWPOLYLINE" and ent.dxf.layer == "WALL":
            p = poly_from_lwpolyline(ent)
            if p is not None:
                wall_polys.append(p)
    building = max(wall_polys, key=lambda p: p.area) if wall_polys else None
    sensors_inside_building = 0
    if building is not None:
        for s in sensors:
            if building.buffer(1e-6).covers(Point(s["center_mm"])):
                sensors_inside_building += 1

    layout_minx = layout_miny = 0.0
    layout_maxx = layout_maxy = 0.0
    if building is not None:
        layout_minx, layout_miny, layout_maxx, layout_maxy = building.bounds
    layout_w = (layout_maxx - layout_minx) or 40000.0
    layout_h = (layout_maxy - layout_miny) or 24000.0

    result = {
        "schema_version": "capstone3.factory.v1",
        "generated_at": utc_now(),
        "source_dxf": portable_source(dxf_path),
        "dxf_version": doc.dxfversion,
        "units": "mm",
        "coordinate_system": "DXF WCS: origin bottom-left, X right, Y up; mm in CAD, m also provided",
        "layout": {
            "x_min": round(layout_minx, 2), "y_min": round(layout_miny, 2),
            "x_max": round(layout_maxx, 2), "y_max": round(layout_maxy, 2),
            "width_mm": round(layout_w, 2), "height_mm": round(layout_h, 2),
            "width_m": round(layout_w / 1000.0, 3), "height_m": round(layout_h / 1000.0, 3),
            "area_m2": round((layout_w * layout_h) / 1e6, 3),
        },
        "machines": machines,
        "inspection": inspection,
        "areas": areas,
        "sensors": sensors,
        "spatial_summary": {
            "machine_count": len(machines),
            "cnc_count": sum(1 for m in machines if m["type"] == "CNC"),
            "inspection_count": len(inspection),
            "sensor_count": len(sensors),
            "warehouse_zone_count": len(zones),
            "all_sensors_inside_target": all(s.get("inside_target") is True for s in sensors),
            "sensors_inside_building": sensors_inside_building,
            "machine_overlaps": overlaps,
            "all_machines_have_sensors": all(len(m.get("sensors", [])) >= 2 for m in machines + inspection),
            "spatial_engine": "shapely",
        },
        "layer_entity_counts": dict(sorted(layer_counts.items())),
        "text_entities": text_entities,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def main():
    ap = argparse.ArgumentParser(description="Extract factory layout from DXF (ezdxf + shapely)")
    ap.add_argument("--dxf", default=str(DEFAULT_DXF))
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    args = ap.parse_args()
    res = extract(Path(args.dxf), Path(args.out))
    ss = res["spatial_summary"]
    print(f"[OK] factory layout extracted -> {args.out}")
    print(f"     CNC={ss['cnc_count']} CMM={ss['inspection_count']} sensors={ss['sensor_count']} "
          f"warehouse_zones={ss['warehouse_zone_count']} overlaps={ss['machine_overlaps']}")
    print(f"     all sensors inside target: {ss['all_sensors_inside_target']}")


if __name__ == "__main__":
    main()
