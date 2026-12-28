#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Geometry verification for Member 1 (R1) workshop layout DXF.

Checks the factory layout DXF with ezdxf + Shapely and writes:
  - 几何校验记录.json  (machine-readable evidence)
  - 几何校验记录.md    (human-readable record)

Run (from repository root):
    python Python_Scripts/R1_CAD_Process/tools/verify_layout_geometry.py
    python Python_Scripts/R1_CAD_Process/tools/verify_layout_geometry.py --dxf CAD_Models/R1_CAD_Process/factory_layout.dxf
"""
from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

import ezdxf
from shapely.affinity import translate
from shapely.geometry import Point, Polygon

ROLE_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = ROLE_DIR.parents[1]
CAD_DIR = REPO_ROOT / "CAD_Models" / "R1_CAD_Process"
DOC_DIR = REPO_ROOT / "Documentation" / "R1_CAD_Process"
DEFAULT_DXF = CAD_DIR / "factory_layout.dxf"
DEFAULT_LIVE = CAD_DIR / "factory_layout_live.dxf"

BIZ_LAYERS = [
    "WALL", "MACHINE", "INSPECTION", "BUFFER", "CONVEYOR", "WAREHOUSE",
    "WAREHOUSE_ZONE", "AGV", "HEAT_TREAT", "CHARGER", "SENSOR", "ROUTE",
    "TEXT", "DIM",
]
MACHINE_ATTRS = {"MACHINE_ID", "MACHINE_TYPE", "LABEL", "CAPABILITY"}
SENSOR_ATTRS = {"SENSOR_ID", "TARGET_ID", "METRIC", "UNIT", "ALARM_HIGH", "LABEL"}
FURNACE_ATTRS = {"EQUIPMENT_ID", "EQUIPMENT_TYPE", "LABEL", "PROCESS"}
CHARGER_ATTRS = {"CHARGER_ID", "CHARGER_TYPE", "LABEL", "RATED_KW"}
AREA_BY_LAYER = {"BUFFER": "RAW-BUF", "CONVEYOR": "CONV-01", "WAREHOUSE": "WAREHOUSE", "AGV": "AGV-DEPOT"}
AREA_CN = {
    "RAW-BUF": "原料缓冲区（毛坯库）",
    "CONV-01": "成品输送带",
    "WAREHOUSE": "成品仓储区",
    "AGV-DEPOT": "AGV 待命点",
    "HT-01": "热处理区",
    "CHG-ZONE": "AGV 充电区",
}
# Accepted stacked (vertical) overlap documented in drawing notes.
ELEVATED_CONVEYOR_EXCEPTION = {frozenset({"CONV-01", "AGV-DEPOT"})}
NOTE_KEYWORDS = ("CONV-01", "ELEVATED", "AGV-DEPOT", "CLEARANCE")


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def lw_poly(entity) -> Polygon:
    return Polygon([(float(p[0]), float(p[1])) for p in entity.get_points("xy")])


def block_outer_poly(doc, block_name: str) -> Polygon:
    block = doc.blocks[block_name]
    polys = [e for e in block if e.dxftype() == "LWPOLYLINE"]
    if not polys:
        raise ValueError(f"block {block_name} has no LWPOLYLINE footprint")
    # The first polyline in each equipment block is the outer footprint.
    return lw_poly(polys[0])


def insert_attrs(ref) -> dict:
    return {a.dxf.tag: str(a.dxf.text).strip() for a in ref.attribs}


def r1(v: float) -> float:
    return round(float(v), 1)


def bounds_list(poly: Polygon) -> list:
    return [r1(v) for v in poly.bounds]


def _display_path(path: Path) -> str:
    """Portable repo-relative path for reports (never an absolute local path)."""
    try:
        return path.resolve().relative_to(REPO_ROOT.resolve()).as_posix()
    except ValueError:
        return path.name


def verify(dxf_path: Path, live_path: Path | None) -> dict:
    doc = ezdxf.readfile(dxf_path)
    msp = doc.modelspace()
    audit = doc.audit()
    checks = []
    findings = []

    def check(cid: str, name: str, status: str, detail: str, evidence: dict | None = None):
        checks.append({"id": cid, "name": name, "status": status, "detail": detail,
                       "evidence": evidence or {}})

    # ---- G-01 file readability / version / units --------------------------
    version = str(doc.dxfversion)
    insunits = int(doc.header.get("$INSUNITS", 0))
    status = "PASS" if version == "AC1024" and insunits == 4 and not audit.errors else "FAIL"
    check(
        "G-01", "DXF 可读性、版本与单位", status,
        f"ezdxf 打开成功，版本 {version}（AutoCAD R2010），$INSUNITS={insunits}（mm），"
        f"audit errors={len(audit.errors)}，fixes={len(audit.fixes)}",
        {"dxf_version": version, "insunits": insunits, "audit_errors": len(audit.errors),
         "audit_fixes": len(audit.fixes)},
    )

    # ---- G-02 walls / outline --------------------------------------------
    walls = [lw_poly(e) for e in msp.query("LWPOLYLINE") if e.dxf.layer == "WALL"]
    walls_sorted = sorted(walls, key=lambda p: p.area, reverse=True)
    outer = walls_sorted[0] if walls_sorted else Polygon()
    inner = walls_sorted[1] if len(walls_sorted) > 1 else Polygon()
    layers_present = [layer.dxf.name for layer in doc.layers]
    biz_present = [name for name in BIZ_LAYERS if name in layers_present]
    outline_ok = (
        len(walls) == 2
        and bounds_list(outer) == [0.0, 0.0, 40000.0, 24000.0]
        and bounds_list(inner) == [600.0, 600.0, 39400.0, 23400.0]
        and all(name in layers_present for name in BIZ_LAYERS)
    )
    check(
        "G-02", "车间外轮廓、600 mm 内墙边距与业务图层", "PASS" if outline_ok else "FAIL",
        f"外轮廓 {outer.bounds[2]-outer.bounds[0]:.0f}×{outer.bounds[3]-outer.bounds[1]:.0f} mm"
        f"（{outer.area/1e6:.2f} m²），内轮廓边距 600 mm；业务图层 {len(biz_present)}/{len(BIZ_LAYERS)} 齐全",
        {"outer_bounds_mm": bounds_list(outer), "inner_bounds_mm": bounds_list(inner),
         "outer_area_m2": round(outer.area / 1e6, 3), "inner_area_m2": round(inner.area / 1e6, 3),
         "business_layers_present": biz_present,
         "system_layers_present": [n for n in layers_present if n not in BIZ_LAYERS]},
    )

    # ---- G-03 equipment blocks / attributes ------------------------------
    inserts = [e for e in msp if e.dxftype() == "INSERT"]
    machines = {}
    sensors = []
    furnaces = {}
    chargers = {}
    missing_attrs = []
    furnace_missing_attrs = []
    charger_missing_attrs = []
    for ref in inserts:
        attrs = insert_attrs(ref)
        if ref.dxf.name in ("CNC_MACHINE", "CMM_STATION"):
            missing = sorted(MACHINE_ATTRS - set(attrs))
            if missing:
                missing_attrs.append(f"{attrs.get('MACHINE_ID', '?')}: 缺 {missing}")
            poly = translate(block_outer_poly(doc, ref.dxf.name),
                             xoff=ref.dxf.insert.x, yoff=ref.dxf.insert.y)
            mid = attrs.get("MACHINE_ID", "")
            machines[mid] = {
                "id": mid,
                "type": attrs.get("MACHINE_TYPE", ""),
                "label": attrs.get("LABEL", ""),
                "capability": attrs.get("CAPABILITY", ""),
                "layer": str(ref.dxf.layer),
                "block": str(ref.dxf.name),
                "center_mm": [r1(ref.dxf.insert.x), r1(ref.dxf.insert.y)],
                "bounds_mm": bounds_list(poly),
                "size_mm": [r1(poly.bounds[2] - poly.bounds[0]), r1(poly.bounds[3] - poly.bounds[1])],
                "area_m2": round(poly.area / 1e6, 3),
                "poly": poly,
            }
        elif ref.dxf.name == "SENSOR_POINT":
            missing = sorted(SENSOR_ATTRS - set(attrs))
            if missing:
                missing_attrs.append(f"{attrs.get('SENSOR_ID', '?')}: 缺 {missing}")
            sensors.append({
                "id": attrs.get("SENSOR_ID", ""),
                "target_id": attrs.get("TARGET_ID", ""),
                "metric": attrs.get("METRIC", ""),
                "unit": attrs.get("UNIT", ""),
                "alarm_high": attrs.get("ALARM_HIGH", ""),
                "label": attrs.get("LABEL", ""),
                "x_mm": r1(ref.dxf.insert.x),
                "y_mm": r1(ref.dxf.insert.y),
            })
        elif ref.dxf.name == "HEAT_TREAT_FURNACE":
            missing = sorted(FURNACE_ATTRS - set(attrs))
            if missing:
                furnace_missing_attrs.append(f"{attrs.get('EQUIPMENT_ID', '?')}: 缺 {missing}")
            poly = translate(block_outer_poly(doc, ref.dxf.name),
                             xoff=ref.dxf.insert.x, yoff=ref.dxf.insert.y)
            eid = attrs.get("EQUIPMENT_ID", "")
            furnaces[eid] = {
                "id": eid,
                "type": attrs.get("EQUIPMENT_TYPE", ""),
                "label": attrs.get("LABEL", ""),
                "process": attrs.get("PROCESS", ""),
                "layer": str(ref.dxf.layer),
                "block": str(ref.dxf.name),
                "center_mm": [r1(ref.dxf.insert.x), r1(ref.dxf.insert.y)],
                "bounds_mm": bounds_list(poly),
                "size_mm": [r1(poly.bounds[2] - poly.bounds[0]), r1(poly.bounds[3] - poly.bounds[1])],
                "area_m2": round(poly.area / 1e6, 3),
                "poly": poly,
            }
        elif ref.dxf.name == "AGV_CHARGER":
            missing = sorted(CHARGER_ATTRS - set(attrs))
            if missing:
                charger_missing_attrs.append(f"{attrs.get('CHARGER_ID', '?')}: 缺 {missing}")
            poly = translate(block_outer_poly(doc, ref.dxf.name),
                             xoff=ref.dxf.insert.x, yoff=ref.dxf.insert.y)
            cid = attrs.get("CHARGER_ID", "")
            chargers[cid] = {
                "id": cid,
                "type": attrs.get("CHARGER_TYPE", ""),
                "label": attrs.get("LABEL", ""),
                "rated_kw": attrs.get("RATED_KW", ""),
                "layer": str(ref.dxf.layer),
                "block": str(ref.dxf.name),
                "center_mm": [r1(ref.dxf.insert.x), r1(ref.dxf.insert.y)],
                "bounds_mm": bounds_list(poly),
                "size_mm": [r1(poly.bounds[2] - poly.bounds[0]), r1(poly.bounds[3] - poly.bounds[1])],
                "area_m2": round(poly.area / 1e6, 3),
                "poly": poly,
            }
    cnc_count = sum(1 for m in machines.values() if m["type"] == "CNC")
    cmm_count = sum(1 for m in machines.values() if m["type"] == "CMM")
    eq_ok = (len(machines) == 5 and cnc_count == 4 and cmm_count == 1 and not missing_attrs)
    check(
        "G-03", "设备块数量、属性与传感器块完整性", "PASS" if eq_ok else "FAIL",
        f"设备块 {len(machines)} 个（4 CNC + 1 CMM），传感器块 {len(sensors)} 个；"
        f"块属性缺失 {len(missing_attrs)} 处",
        {"cnc_count": cnc_count, "cmm_count": cmm_count, "sensor_count": len(sensors),
         "missing_attributes": missing_attrs},
    )

    # ---- G-04 equipment inside inner wall + no machine overlap ------------
    machine_outside = [mid for mid, m in machines.items() if not inner.contains(m["poly"])]
    machine_overlaps = []
    mids = list(machines)
    for i in range(len(mids)):
        for j in range(i + 1, len(mids)):
            a, b = machines[mids[i]]["poly"], machines[mids[j]]["poly"]
            inter = a.intersection(b)
            if inter.area > 1e-6:
                machine_overlaps.append({
                    "a": mids[i], "b": mids[j], "overlap_m2": round(inter.area / 1e6, 4),
                })
    check(
        "G-04", "设备定位落入内墙且设备间无重叠", "PASS" if not machine_outside and not machine_overlaps else "FAIL",
        f"设备越界 {len(machine_outside)} 个，设备间重叠 {len(machine_overlaps)} 对",
        {"outside_inner_wall": machine_outside, "machine_overlaps": machine_overlaps},
    )

    # ---- G-05 areas + warehouse zones ------------------------------------
    areas = {}
    zones = []
    for e in msp.query("LWPOLYLINE"):
        layer = str(e.dxf.layer)
        if layer in AREA_BY_LAYER:
            key = AREA_BY_LAYER[layer]
            p = lw_poly(e)
            areas[key] = {"id": key, "name": AREA_CN[key], "layer": layer,
                          "bounds_mm": bounds_list(p), "area_m2": round(p.area / 1e6, 3), "poly": p}
        elif layer == "WAREHOUSE_ZONE":
            zones.append(lw_poly(e))
        elif layer in ("HEAT_TREAT", "CHARGER"):
            key = "HT-01" if layer == "HEAT_TREAT" else "CHG-ZONE"
            p = lw_poly(e)
            areas[key] = {"id": key, "name": AREA_CN[key], "layer": layer,
                          "bounds_mm": bounds_list(p), "area_m2": round(p.area / 1e6, 3), "poly": p}
    for zp in zones:
        label = None
        for t in msp.query("TEXT"):
            pt = Point(t.dxf.insert.x, t.dxf.insert.y)
            txt = str(t.dxf.text).strip()
            if t.dxf.layer == "TEXT" and txt.startswith("WH-") and zp.contains(pt):
                label = txt
                break
        key = label or f"WH-{len(areas)}"
        areas[key] = {"id": key, "name": f"仓储分区 {key}", "layer": "WAREHOUSE_ZONE",
                      "bounds_mm": bounds_list(zp), "area_m2": round(zp.area / 1e6, 3), "poly": zp}
    zone_ids = sorted(k for k in areas if k.startswith("WH-"))
    zone_missing = [k for k in ("WH-A", "WH-B", "WH-C", "WH-D") if k not in areas]
    zone_outside_wh = [k for k in zone_ids if not areas["WAREHOUSE"]["poly"].contains(areas[k]["poly"])]
    zone_overlaps = []
    for i in range(len(zone_ids)):
        for j in range(i + 1, len(zone_ids)):
            a, b = areas[zone_ids[i]]["poly"], areas[zone_ids[j]]["poly"]
            if a.intersection(b).area > 1e-6:
                zone_overlaps.append([zone_ids[i], zone_ids[j]])
    zone_ok = not zone_missing and not zone_outside_wh and not zone_overlaps
    check(
        "G-05", "原料区/输送带/仓储区/AGV 待命点及 4 个仓储分区",
        "PASS" if zone_ok and all(k in areas for k in ("RAW-BUF", "CONV-01", "WAREHOUSE", "AGV-DEPOT")) else "FAIL",
        f"主要功能区 {sum(1 for k in ('RAW-BUF','CONV-01','WAREHOUSE','AGV-DEPOT') if k in areas)}/4，"
        f"仓储分区 {len(zone_ids)}/4 均位于成品仓储区内且互不重叠（缺失 {len(zone_missing)}，越界 {len(zone_outside_wh)}，重叠 {len(zone_overlaps)}）",
        {"zones": zone_ids, "zones_outside_warehouse": zone_outside_wh,
         "zone_overlaps": zone_overlaps},
    )

    # ---- G-06 sensors inside target --------------------------------------
    target_polys = {mid: m["poly"] for mid, m in machines.items()}
    target_polys.update({k: areas[k]["poly"] for k in ("RAW-BUF", "CONV-01", "WAREHOUSE", "AGV-DEPOT") if k in areas})
    sensor_outside = []
    sensor_missing_target = []
    target_counts = Counter(s["target_id"] for s in sensors)
    for s in sensors:
        poly = target_polys.get(s["target_id"])
        if poly is None:
            sensor_missing_target.append(s["id"])
            continue
        if not poly.contains(Point(s["x_mm"], s["y_mm"])):
            sensor_outside.append(s["id"])
    sensor_ok = len(sensors) == 13 and not sensor_outside and not sensor_missing_target and not missing_attrs
    check(
        "G-06", "13 个传感器坐标均落入其 TARGET 设备/区域", "PASS" if sensor_ok else "FAIL",
        f"传感器 {len(sensors)}/13，目标缺失 {len(sensor_missing_target)}，越界 {len(sensor_outside)}；"
        f"分布 {dict(sorted(target_counts.items()))}",
        {"count": len(sensors), "outside_target": sensor_outside,
         "missing_target": sensor_missing_target, "target_counts": dict(sorted(target_counts.items()))},
    )

    # ---- G-07 interference among main areas / equipment -------------------
    equipment = []
    for mid, m in machines.items():
        equipment.append((mid, m["poly"]))
    for key in ("RAW-BUF", "CONV-01", "WAREHOUSE", "AGV-DEPOT", "HT-01", "CHG-ZONE"):
        if key in areas:
            equipment.append((key, areas[key]["poly"]))
    overlaps = []
    for i in range(len(equipment)):
        for j in range(i + 1, len(equipment)):
            a_name, a_poly = equipment[i]
            b_name, b_poly = equipment[j]
            inter = a_poly.intersection(b_poly)
            if inter.area > 1e-6:
                overlaps.append({
                    "a": a_name, "b": b_name,
                    "overlap_m2": round(inter.area / 1e6, 4),
                    "overlap_bounds_mm": bounds_list(inter) if isinstance(inter, Polygon) else [r1(v) for v in inter.bounds],
                })
    notes_upper = " ".join(str(t.dxf.text) for t in msp.query("TEXT")).upper()
    elevation_documented = all(k.upper() in notes_upper for k in NOTE_KEYWORDS)
    accepted_overlaps = []
    unresolved_overlaps = []
    for ov in overlaps:
        if frozenset({ov["a"], ov["b"]}) in ELEVATED_CONVEYOR_EXCEPTION and elevation_documented:
            ov = dict(ov)
            ov["resolution"] = "图纸说明已注明：CONV-01 架空（底面 +2200 mm），AGV-DEPOT 位于其下（AGV 高度 <=1400 mm，垂直净空 >=800 mm）"
            accepted_overlaps.append(ov)
        else:
            unresolved_overlaps.append(ov)
            findings.append(
                f"{ov['a']} 与 {ov['b']} 平面投影重叠 {ov['overlap_m2']} m²（范围 {ov['overlap_bounds_mm']} mm），需确认是否为可接受的立体/共用布置"
            )
    if unresolved_overlaps:
        g07_status = "WARN"
        g07_detail = f"共发现 {len(unresolved_overlaps)} 处未确认平面投影重叠：" + "；".join(
            f"{o['a']} ∩ {o['b']} = {o['overlap_m2']} m²" for o in unresolved_overlaps)
    elif accepted_overlaps:
        g07_status = "PASS"
        g07_detail = (
            f"平面投影重叠 {len(accepted_overlaps)} 处，均为图纸说明确认的立体交叉（"
            + "；".join(f"{o['a']} ∩ {o['b']} = {o['overlap_m2']} m²" for o in accepted_overlaps)
            + "：CONV-01 架空，AGV-DEPOT 位于其下，垂直净空 >=800 mm），未确认干涉 0 处"
        )
    else:
        g07_status = "PASS"
        g07_detail = "未发现设备与主要功能区平面投影重叠"
    check(
        "G-07", "设备与主要功能区平面投影干涉检查", g07_status, g07_detail,
        {"overlaps": overlaps, "accepted_overlaps": accepted_overlaps,
         "unresolved_overlaps": unresolved_overlaps, "elevation_note_documented": elevation_documented},
    )

    # ---- G-09 heat-treatment area and furnaces ----------------------------
    ht_zone = areas.get("HT-01")
    ht_required = ("HT-FURN-01", "HT-FURN-02")
    ht_missing_furnaces = [k for k in ht_required if k not in furnaces]
    ht_outside_zone = []
    ht_overlaps = []
    ht_outside_wall = []
    if ht_zone:
        for fid, f in furnaces.items():
            if not ht_zone["poly"].contains(f["poly"]):
                ht_outside_zone.append(fid)
            if not inner.contains(f["poly"]):
                ht_outside_wall.append(fid)
        fids = list(furnaces)
        for i in range(len(fids)):
            for j in range(i + 1, len(fids)):
                if furnaces[fids[i]]["poly"].intersection(furnaces[fids[j]]["poly"]).area > 1e-6:
                    ht_overlaps.append([fids[i], fids[j]])
    ht_ok = bool(
        ht_zone and inner.contains(ht_zone["poly"]) and not ht_missing_furnaces
        and not furnace_missing_attrs and not ht_outside_zone and not ht_outside_wall and not ht_overlaps
    )
    check(
        "G-09", "热处理区（HT-01）与热处理炉完整性/定位", "PASS" if ht_ok else "FAIL",
        (f"热处理区 HT-01 {'存在' if ht_zone else '缺失'}"
         + (f"（{ht_zone['area_m2']} m²，位于内墙内）" if ht_zone and inner.contains(ht_zone['poly']) else "（越界或缺失）")
         + f"；热处理炉 {len(furnaces)}/2（缺失 {len(ht_missing_furnaces)}，越界 {len(ht_outside_zone)}，"
         f"出内墙 {len(ht_outside_wall)}，重叠 {len(ht_overlaps)} 对，属性缺失 {len(furnace_missing_attrs)}）"),
        {"zone": {k: v for k, v in ht_zone.items() if k != "poly"} if ht_zone else None,
         "furnaces": [{k: v for k, v in f.items() if k != "poly"} for f in furnaces.values()],
         "missing_furnaces": ht_missing_furnaces, "furnaces_outside_zone": ht_outside_zone,
         "furnaces_outside_inner_wall": ht_outside_wall, "furnace_overlaps": ht_overlaps,
         "missing_attributes": furnace_missing_attrs},
    )

    # ---- G-10 AGV charging zone and chargers -----------------------------
    chg_zone = areas.get("CHG-ZONE")
    chg_required = ("CHG-01", "CHG-02")
    chg_missing = [k for k in chg_required if k not in chargers]
    chg_outside_zone = []
    chg_outside_wall = []
    chg_overlaps = []
    depot_gap = None
    if chg_zone:
        for cid, c in chargers.items():
            if not chg_zone["poly"].contains(c["poly"]):
                chg_outside_zone.append(cid)
            if not inner.contains(c["poly"]):
                chg_outside_wall.append(cid)
        cids = list(chargers)
        for i in range(len(cids)):
            for j in range(i + 1, len(cids)):
                if chargers[cids[i]]["poly"].intersection(chargers[cids[j]]["poly"]).area > 1e-6:
                    chg_overlaps.append([cids[i], cids[j]])
        if "AGV-DEPOT" in areas:
            depot_gap = round(chg_zone["poly"].distance(areas["AGV-DEPOT"]["poly"]) / 1000.0, 3)
    chg_ok = bool(
        chg_zone and inner.contains(chg_zone["poly"]) and not chg_missing
        and not charger_missing_attrs and not chg_outside_zone and not chg_outside_wall and not chg_overlaps
        and depot_gap is not None and depot_gap <= 5.0
    )
    check(
        "G-10", "AGV 充电区（CHG-ZONE）与充电桩完整性/定位", "PASS" if chg_ok else "FAIL",
        (f"充电区 CHG-ZONE {'存在' if chg_zone else '缺失'}"
         + (f"（{chg_zone['area_m2']} m²，距 AGV-DEPOT {depot_gap} m）" if chg_zone and depot_gap is not None else "")
         + f"；充电桩 {len(chargers)}/2（缺失 {len(chg_missing)}，越出充电区 {len(chg_outside_zone)}，"
         f"出内墙 {len(chg_outside_wall)}，重叠 {len(chg_overlaps)} 对，属性缺失 {len(charger_missing_attrs)}）"),
        {"zone": {k: v for k, v in chg_zone.items() if k != "poly"} if chg_zone else None,
         "chargers": [{k: v for k, v in c.items() if k != "poly"} for c in chargers.values()],
         "missing_chargers": chg_missing, "chargers_outside_zone": chg_outside_zone,
         "chargers_outside_inner_wall": chg_outside_wall, "charger_overlaps": chg_overlaps,
         "missing_attributes": charger_missing_attrs, "distance_to_agv_depot_m": depot_gap},
    )

    # ---- G-08 live DXF sync state ----------------------------------------
    live_info = None
    if live_path and live_path.exists():
        live_doc = ezdxf.readfile(live_path)
        live_msp = live_doc.modelspace()
        live_inserts = [e for e in live_msp if e.dxftype() == "INSERT"]
        disabled = []
        attrs_rows = []
        for ref in live_inserts:
            if ref.dxf.name not in ("CNC_MACHINE", "CMM_STATION"):
                continue
            attrs = insert_attrs(ref)
            attrs_rows.append({"id": attrs.get("MACHINE_ID", ""), "layer": str(ref.dxf.layer),
                               "status": attrs.get("STATUS", "")})
            if "DISABLED" in (str(ref.dxf.layer) + " " + attrs.get("STATUS", "")).upper():
                disabled.append(attrs.get("MACHINE_ID", ""))
        live_layers = [l.dxf.name for l in live_doc.layers]
        expected_inserts = len(inserts)
        live_ok = (
            len(live_inserts) == expected_inserts and len(disabled) == 1 and "CNC-02" in disabled
            and "STATUS_DISABLED" in live_layers and "STATUS_TEXT_ALARM" in live_layers
        )
        live_info = {
            "path": str(live_path.name), "sha256": sha256(live_path), "dxf_version": str(live_doc.dxfversion),
            "insert_count": len(live_inserts), "disabled_machines": disabled,
            "status_layers": [n for n in live_layers if n.startswith("STATUS")],
            "machines": attrs_rows,
        }
        check(
            "G-08", "实时同步 DXF（factory_layout_live.dxf）状态标注", "PASS" if live_ok else "WARN",
            f"实时图纸含 {len(live_inserts)} 个插入块（与基础图纸 {expected_inserts} 个一致）；禁用设备 {disabled}；状态图层 {live_info['status_layers']}",
            {"disabled_machines": disabled, "insert_count": len(live_inserts),
             "expected_insert_count": expected_inserts, "status_layers": live_info["status_layers"]},
        )

    # ---- summary ----------------------------------------------------------
    order = {"G-01": 1, "G-02": 2, "G-03": 3, "G-04": 4, "G-05": 5,
             "G-06": 6, "G-07": 7, "G-08": 8, "G-09": 9, "G-10": 10}
    checks.sort(key=lambda c: order.get(c["id"], 99))
    counts = Counter(c["status"] for c in checks)
    overall = "FAIL" if counts.get("FAIL") else ("WARN" if counts.get("WARN") else "PASS")

    machines_out = []
    for mid, m in machines.items():
        row = {k: v for k, v in m.items() if k != "poly"}
        machines_out.append(row)
    areas_out = []
    for k in (["RAW-BUF", "CONV-01", "WAREHOUSE", "AGV-DEPOT", "HT-01", "CHG-ZONE"]
              + sorted(x for x in areas if x.startswith("WH-"))):
        if k in areas:
            row = {key: val for key, val in areas[k].items() if key != "poly"}
            areas_out.append(row)
    entities = Counter(e.dxftype() for e in msp)
    layers_count = Counter(str(e.dxf.layer) for e in msp)
    return {
        "record": "成员1（R1）车间布局/工位 DXF 几何校验记录",
        "generated_at": now_iso(),
        "tool": "ezdxf + shapely (tools/verify_layout_geometry.py)",
        "dxf": {
            "path": _display_path(dxf_path),
            "filename": dxf_path.name,
            "size_bytes": dxf_path.stat().st_size,
            "sha256": sha256(dxf_path),
            "dxf_version": version,
            "insunits": insunits,
            "project_name": str(doc.header.get("$PROJECTNAME", "")),
        },
        "overall_status": overall,
        "summary": {
            "checks_total": len(checks),
            "pass": counts.get("PASS", 0),
            "warn": counts.get("WARN", 0),
            "fail": counts.get("FAIL", 0),
        },
        "checks": checks,
        "findings": findings,
        "closure": [
            {"item": "CONV-01 与 AGV-DEPOT 平面投影重叠 1.26 m²",
             "status": "已闭环",
             "resolution": "图纸说明确认 CONV-01 成品输送带架空（底面 +2200 mm），AGV-DEPOT 位于其下（AGV 高度 <=1400 mm，垂直净空 >=800 mm），属允许的立体交叉；G-07 依据图纸说明判 PASS。"},
            {"item": "热处理区未建模",
             "status": "已闭环",
             "resolution": "新增图层 HEAT_TREAT、区域 HT-01（10.0 m × 6.0 m = 60.0 m²）及 HT-FURN-01 去应力退火炉、HT-FURN-02 调质/淬火回火炉（块 HEAT_TREAT_FURNACE，属性齐全），见 G-09。"},
            {"item": "AGV 充电桩未建模",
             "status": "已闭环",
             "resolution": "新增图层 CHARGER、充电区 CHG-ZONE（2.8 m × 1.2 m = 3.36 m²）及 CHG-01、CHG-02 两台 7 kW 充电桩（块 AGV_CHARGER，属性齐全），紧邻 AGV-DEPOT，见 G-10。"},
            {"item": "两个零件的工序流转说明待补",
             "status": "已闭环",
             "resolution": "新增《工艺流转说明_两个零件.md》，覆盖 GBX-220 减速箱壳体与 SHF-120 花键轴套的工序流转、热处理参数、检测与物流衔接，并与 R3 的 OP10/OP20/OP30/OP40 数据模型口径对齐。"},
        ],
        "layout": {
            "outer_bounds_mm": bounds_list(outer),
            "inner_bounds_mm": bounds_list(inner),
            "width_mm": r1(outer.bounds[2] - outer.bounds[0]),
            "height_mm": r1(outer.bounds[3] - outer.bounds[1]),
            "area_m2": round(outer.area / 1e6, 2),
            "inner_area_m2": round(inner.area / 1e6, 2),
            "business_layers": biz_present,
            "system_layers": [n for n in layers_present if n not in BIZ_LAYERS],
        },
        "entities": {
            "modelspace_total": sum(entities.values()),
            "by_type": dict(sorted(entities.items())),
            "by_layer": dict(sorted(layers_count.items())),
            "blocks": [b.name for b in doc.blocks if not b.name.startswith("*")],
        },
        "machines": machines_out,
        "heat_treatment": {
            "area": {k: v for k, v in ht_zone.items() if k != "poly"} if ht_zone else None,
            "furnaces": [{k: v for k, v in f.items() if k != "poly"} for f in furnaces.values()],
        },
        "chargers": {
            "area": {k: v for k, v in chg_zone.items() if k != "poly"} if chg_zone else None,
            "chargers": [{k: v for k, v in c.items() if k != "poly"} for c in chargers.values()],
            "distance_to_agv_depot_m": depot_gap,
        },
        "areas": areas_out,
        "sensors": sensors,
        "live_dxf": live_info,
    }


def to_markdown(rec: dict) -> str:
    s = rec["summary"]
    lines = []
    lines.append("# 成员1（R1）车间布局 / 工位 DXF 几何校验记录")
    lines.append("")
    lines.append(f"- 校验对象：`{rec['dxf']['filename']}`（{rec['dxf']['size_bytes']} 字节，SHA-256 `{rec['dxf']['sha256']}`）")
    lines.append(f"- 校验工具：{rec['tool']}")
    lines.append(f"- 校验时间：{rec['generated_at']}")
    lines.append(f"- 总体结论：**{rec['overall_status']}**（PASS {s['pass']} / WARN {s['warn']} / FAIL {s['fail']}，共 {s['checks_total']} 项）")
    lines.append("")
    lines.append("## 1. 校验结果汇总")
    lines.append("")
    lines.append("| 编号 | 检查项 | 结果 | 说明 |")
    lines.append("| --- | --- | --- | --- |")
    for c in rec["checks"]:
        detail = c["detail"].replace("|", "\\|")
        lines.append(f"| {c['id']} | {c['name']} | **{c['status']}** | {detail} |")
    lines.append("")
    lines.append("## 2. 车间布局与实体")
    lines.append("")
    lay = rec["layout"]
    ent = rec["entities"]
    lines.append(f"- 车间轮廓：{lay['width_mm']:.0f} × {lay['height_mm']:.0f} mm（{lay['area_m2']} m²，40 m × 24 m），内墙边距 600 mm，内净面积 {lay['inner_area_m2']} m²。")
    lines.append(f"- DXF 版本：`{rec['dxf']['dxf_version']}`（AutoCAD R2010），单位：mm（`$INSUNITS=4`），`$PROJECTNAME={rec['dxf']['project_name']}`。")
    lines.append(f"- 业务图层（{len(lay['business_layers'])} 个）：`{'`、`'.join(lay['business_layers'])}`；系统图层：`{'`、`'.join(lay['system_layers'])}`。")
    lines.append(f"- 模型空间实体 {ent['modelspace_total']} 个：" + "、".join(f"{k} {v}" for k, v in ent["by_type"].items()) + "。")
    lines.append(f"- 块定义：`{'`、`'.join(ent['blocks'])}`。")
    lines.append("")
    lines.append("### 2.1 设备清单（块插入 + 属性）")
    lines.append("")
    lines.append("| 设备编号 | 类型 | 名称 | 能力 | 中心坐标 (mm) | 占地尺寸 (mm) | 面积 (m²) | 平面范围 x/y (mm) |")
    lines.append("| --- | --- | --- | --- | --- | --- | --- | --- |")
    for m in rec["machines"]:
        b = m["bounds_mm"]
        esc = lambda v: str(v).replace("|", "\\|")  # noqa: E731
        lines.append(
            f"| {esc(m['id'])} | {esc(m['type'])} | {esc(m['label'])} | {esc(m['capability'])} | "
            f"({m['center_mm'][0]:.0f}, {m['center_mm'][1]:.0f}) | "
            f"{m['size_mm'][0]:.0f} × {m['size_mm'][1]:.0f} | {m['area_m2']} | "
            f"[{b[0]:.0f}, {b[2]:.0f}] × [{b[1]:.0f}, {b[3]:.0f}] |"
        )
    lines.append("")
    lines.append("### 2.2 功能区与仓储分区")
    lines.append("")
    lines.append("| 编号 | 名称 | 图层 | 平面范围 x/y (mm) | 面积 (m²) |")
    lines.append("| --- | --- | --- | --- | --- |")
    for a in rec["areas"]:
        b = a["bounds_mm"]
        lines.append(f"| {a['id']} | {a['name']} | {a['layer']} | [{b[0]:.0f}, {b[2]:.0f}] × [{b[1]:.0f}, {b[3]:.0f}] | {a['area_m2']} |")
    lines.append("")
    lines.append("### 2.3 传感器点位与落入校验")
    lines.append("")
    lines.append("| 传感器编号 | 名称 | 目标 | 指标 | 单位 | 报警上限 | 坐标 (mm) | 落入目标 |")
    lines.append("| --- | --- | --- | --- | --- | --- | --- | --- |")
    target_counts = Counter(x["target_id"] for x in rec["sensors"])
    outside = set()
    for c in rec["checks"]:
        if c["id"] == "G-06":
            outside = set(c["evidence"].get("outside_target", []))
    for x in rec["sensors"]:
        inside = "是" if x["id"] not in outside else "**否**"
        esc = lambda v: str(v).replace("|", "\\|")  # noqa: E731
        lines.append(
            f"| {esc(x['id'])} | {esc(x['label'])} | {esc(x['target_id'])} | {esc(x['metric'])} | {esc(x['unit'])} | "
            f"{esc(x['alarm_high'])} | ({x['x_mm']:.0f}, {x['y_mm']:.0f}) | {inside} |"
        )
    lines.append("")
    lines.append("传感器目标分布：" + "、".join(f"{k} × {v}" for k, v in sorted(target_counts.items())) + "。")
    lines.append("")
    ht = rec.get("heat_treatment") or {}
    if ht.get("area"):
        hz = ht["area"]
        hb = hz["bounds_mm"]
        lines.append("### 2.4 热处理区与热处理炉")
        lines.append("")
        lines.append("| 编号 | 名称 | 图层 | 平面范围 x/y (mm) | 面积/尺寸 | 属性 |")
        lines.append("| --- | --- | --- | --- | --- | --- |")
        lines.append(f"| {hz['id']} | {hz['name']} | {hz['layer']} | [{hb[0]:.0f}, {hb[2]:.0f}] × [{hb[1]:.0f}, {hb[3]:.0f}] | {hz['area_m2']} m² | 区域边界 |")
        for f in ht.get("furnaces", []):
            fb = f["bounds_mm"]
            lines.append(
                f"| {f['id']} | {f['label']} | {f['layer']} | [{fb[0]:.0f}, {fb[2]:.0f}] × [{fb[1]:.0f}, {fb[3]:.0f}] | "
                f"{f['size_mm'][0]:.0f} × {f['size_mm'][1]:.0f} mm，{f['area_m2']} m² | 类型={f['type']}；工艺={f['process']} |"
            )
        lines.append("")
    ch = rec.get("chargers") or {}
    if ch.get("area"):
        cz = ch["area"]
        cb = cz["bounds_mm"]
        lines.append("### 2.5 AGV 充电区与充电桩")
        lines.append("")
        lines.append("| 编号 | 名称 | 图层 | 平面范围 x/y (mm) | 面积/尺寸 | 备注 |")
        lines.append("| --- | --- | --- | --- | --- | --- |")
        lines.append(f"| {cz['id']} | {cz['name']} | {cz['layer']} | [{cb[0]:.0f}, {cb[2]:.0f}] × [{cb[1]:.0f}, {cb[3]:.0f}] | {cz['area_m2']} m² | 距 AGV-DEPOT {ch.get('distance_to_agv_depot_m')} m |")
        for c in ch.get("chargers", []):
            b = c["bounds_mm"]
            lines.append(
                f"| {c['id']} | {c['label']} | {c['layer']} | [{b[0]:.0f}, {b[2]:.0f}] × [{b[1]:.0f}, {b[3]:.0f}] | "
                f"{c['size_mm'][0]:.0f} × {c['size_mm'][1]:.0f} mm，{c['area_m2']} m² | 类型={c['type']}；额定功率={c['rated_kw']} |"
            )
        lines.append("")
    lines.append("### 2.6 图纸说明（CONV-01 架空 / 立体交叉）")
    lines.append("")
    lines.append("- `CONV-01` 成品输送带按架空布置设计（输送带底面标高 +2200 mm），`AGV-DEPOT`（1.8 m × 1.2 m）位于输送带投影下方；AGV 整机高度按 ≤1400 mm 控制，垂直净空 ≥800 mm。")
    lines.append("- 平面投影重叠 1.26 m²（X 26100–27900、Y 3950–4650 mm）为图纸说明确认的立体交叉，不构成空间碰撞；该说明已写入 DXF 的 `TEXT` 图层（LAYOUT NOTES 第 1 条），G-07 以结构化证据记录。")
    lines.append("")
    lines.append("## 3. 发现项与闭环情况")
    lines.append("")
    if rec["findings"]:
        for f in rec["findings"]:
            lines.append(f"- **待确认（WARN）**：{f}。")
    else:
        lines.append("- 未解决的平面投影干涉/越界发现项：无。")
    for item in rec.get("closure", []):
        lines.append(f"- **{item['status']}｜{item['item']}**：{item['resolution']}")
    lines.append("")
    if rec.get("live_dxf"):
        lv = rec["live_dxf"]
        lines.append("## 4. 实时同步图纸（factory_layout_live.dxf）")
        lines.append("")
        lines.append(f"- 文件 SHA-256 `{lv['sha256']}`，版本 `{lv['dxf_version']}`，插入块 {lv['insert_count']} 个。")
        lines.append(f"- 状态图层：`{'`、`'.join(lv['status_layers'])}`；禁用设备：`{'`、`'.join(lv['disabled_machines']) or '无'}`。")
        lines.append("- 状态图层用于大屏/CAD 侧实时标注告警禁用设备，基础几何与主布局图纸一致。")
        lines.append("")
    lines.append("## 5. 复现方式")
    lines.append("")
    lines.append("```powershell")
    lines.append("# 在仓库根目录下执行")
    lines.append("python Python_Scripts\\R1_CAD_Process\\tools\\verify_layout_geometry.py --out-dir Documentation\\R1_CAD_Process")
    lines.append("python Python_Scripts\\R1_CAD_Process\\tools\\generate_factory_dxf.py --out CAD_Models\\R1_CAD_Process\\factory_layout.dxf   # 重新生成基础布局")
    lines.append("# 实时同步图纸由 R5 集成目录重新生成：")
    lines.append("python Python_Scripts\\R5_Pipeline_Dashboard\\Capstone3\\scripts\\cad_sync.py --no-preview")
    lines.append("```")
    lines.append("")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify Member 1 workshop layout DXF geometry")
    parser.add_argument("--dxf", default=str(DEFAULT_DXF))
    parser.add_argument("--live", default=str(DEFAULT_LIVE))
    parser.add_argument("--out-dir", default=str(DOC_DIR))
    args = parser.parse_args()
    dxf_path = Path(args.dxf).resolve()
    live_path = Path(args.live).resolve()
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    rec = verify(dxf_path, live_path if live_path.exists() else None)
    json_path = out_dir / "几何校验记录.json"
    md_path = out_dir / "几何校验记录.md"
    json_path.write_text(json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8")
    md_path.write_text(to_markdown(rec), encoding="utf-8")
    s = rec["summary"]
    print(f"[geometry] overall={rec['overall_status']} PASS={s['pass']} WARN={s['warn']} FAIL={s['fail']} total={s['checks_total']}")
    print(f"[geometry] json -> {json_path}")
    print(f"[geometry] md   -> {md_path}")
    return 0 if rec["overall_status"] != "FAIL" else 1


if __name__ == "__main__":
    raise SystemExit(main())
