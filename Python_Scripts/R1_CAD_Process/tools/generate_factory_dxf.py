#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Generate the Capstone 3 factory layout DXF.

The layout is a 40 m x 24 m machining workshop containing:
  - 4 CNC machining centres (CNC-01 .. CNC-04)
  - 1 CMM inspection station (CMM-01)
  - 1 raw-material buffer (RAW-BUF)
  - 1 heat-treatment area (HT-01) with 2 furnaces (HT-FURN-01 / HT-FURN-02)
  - 1 finished-goods conveyor (CONV-01, elevated; AGV-DEPOT sits underneath)
  - 1 warehouse with 4 storage zones (WH-A .. WH-D)
  - 1 AGV depot (AGV-DEPOT) + 1 charging zone (CHG-ZONE) with 2 chargers
  - 13 IoT sensor points attached to machines / areas

The generated file is deliberately rich in layers, blocks and attributes so
that `extract_factory.py` can demonstrate real ezdxf + shapely spatial queries.
Run:
    python Python_Scripts/R1_CAD_Process/tools/generate_factory_dxf.py
"""
from __future__ import annotations

import argparse
from pathlib import Path

import ezdxf
from ezdxf.enums import TextEntityAlignment

ROLE_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = ROLE_DIR.parents[1]
DEFAULT_OUT = REPO_ROOT / "CAD_Models" / "R1_CAD_Process" / "factory_layout.dxf"

LAYOUT_W = 40000.0
LAYOUT_H = 24000.0

# name, center x, center y, width, height
CNCS = [
    ("CNC-01", 10500.0, 18500.0, 3600.0, 2600.0),
    ("CNC-02", 21500.0, 18500.0, 3600.0, 2600.0),
    ("CNC-03", 10500.0, 10500.0, 3600.0, 2600.0),
    ("CNC-04", 21500.0, 10500.0, 3600.0, 2600.0),
]

RAW_BUF = ("RAW-BUF", 4000.0, 19500.0, 5000.0, 5000.0)
CMM = ("CMM-01", 10500.0, 5000.0, 2600.0, 2200.0)
CONVEYOR = ("CONV-01", 21500.0, 4300.0, 15000.0, 700.0)
WAREHOUSE = ("WAREHOUSE", 34000.0, 5250.0, 9000.0, 5500.0)
WH_ZONES = [
    ("WH-A", 31500.0, 4200.0, 2400.0, 1800.0),
    ("WH-B", 36000.0, 4200.0, 2400.0, 1800.0),
    ("WH-C", 31500.0, 6400.0, 2400.0, 1800.0),
    ("WH-D", 36000.0, 6400.0, 2400.0, 1800.0),
]
# AGV-DEPOT stays under the elevated CONV-01 (belt underside +2200 mm,
# AGV height <= 1400 mm -> >= 800 mm vertical clearance, documented in NOTES).
AGV_DEPOT = ("AGV-DEPOT", 27000.0, 4200.0, 1800.0, 1200.0)

# Heat-treatment area HT-01: 10.0 m x 6.0 m = 60.0 m2
HEAT_TREAT = ("HT-01", 32000.0, 19000.0, 10000.0, 6000.0)
# id, center x, center y, width, height, type, label, process
HEAT_FURNACES = [
    ("HT-FURN-01", 29600.0, 19100.0, 2800.0, 2000.0,
     "热处理炉", "HT-FURN-01 去应力退火炉", "STRESS RELIEF ANNEAL 550C"),
    ("HT-FURN-02", 34400.0, 19100.0, 2800.0, 2000.0,
     "热处理炉", "HT-FURN-02 调质/淬火回火炉", "QUENCH 840C + TEMPER 560C"),
]

# AGV charging zone CHG-ZONE: 2.8 m x 1.2 m = 3.36 m2, next to AGV-DEPOT
CHG_ZONE = ("CHG-ZONE", 26800.0, 1500.0, 2800.0, 1200.0)
# id, center x, center y, width, height, type, label, rated power
AGV_CHARGERS = [
    ("CHG-01", 26250.0, 1400.0, 900.0, 700.0, "AGV充电桩", "AGV 充电桩 CHG-01", "7 kW"),
    ("CHG-02", 27350.0, 1400.0, 900.0, 700.0, "AGV充电桩", "AGV 充电桩 CHG-02", "7 kW"),
]

# Layout notes written into the DXF (also checked by verify_layout_geometry.py)
LAYOUT_NOTES = [
    "LAYOUT NOTES / 图纸说明:",
    "1. CONV-01 ELEVATED CONVEYOR: 成品输送带架空布置，底面标高 +2200 mm；AGV-DEPOT 位于输送带投影下方。",
    "   AGV 整机高度 <= 1400 mm，垂直净空 VERTICAL CLEARANCE >= 800 mm；平面投影重叠 1.26 m2 属已确认的立体交叉，不构成碰撞。",
    "2. HT-01 热处理区（10.0 m x 6.0 m = 60.0 m2）：HT-FURN-01 去应力退火炉、HT-FURN-02 调质/淬火回火炉。",
    "3. CHG-ZONE 充电区（2.8 m x 1.2 m = 3.36 m2）：CHG-01 / CHG-02 两台 AGV 充电桩（单台 7 kW），紧邻 AGV-DEPOT。",
    "4. 零件工序流转见《工艺流转说明_两个零件.md》；几何校验见《几何校验记录.md》。",
]


def add_layers(doc):
    specs = [
        ("WALL", 8, "Continuous"),
        ("MACHINE", 5, "Continuous"),
        ("INSPECTION", 3, "Continuous"),
        ("BUFFER", 2, "Continuous"),
        ("CONVEYOR", 4, "Continuous"),
        ("WAREHOUSE", 6, "Continuous"),
        ("WAREHOUSE_ZONE", 40, "DASHED"),
        ("AGV", 30, "Continuous"),
        ("HEAT_TREAT", 24, "Continuous"),
        ("CHARGER", 132, "Continuous"),
        ("SENSOR", 1, "Continuous"),
        ("ROUTE", 140, "CENTER"),
        ("TEXT", 7, "Continuous"),
        ("DIM", 9, "Continuous"),
    ]
    for name, color, linetype in specs:
        if name not in doc.layers:
            layer = doc.layers.add(name)
            layer.dxf.color = color
            if linetype in doc.linetypes:
                layer.dxf.linetype = linetype


def add_rect(space, x0, y0, x1, y1, layer, closed=True):
    return space.add_lwpolyline(
        [(x0, y0), (x1, y0), (x1, y1), (x0, y1)],
        close=closed,
        dxfattribs={"layer": layer},
    )


def add_centered_rect(space, cx, cy, w, h, layer):
    return add_rect(space, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, layer)


def add_text(space, text, x, y, height=260, layer="TEXT", align=TextEntityAlignment.MIDDLE_CENTER):
    t = space.add_text(text, dxfattribs={"height": height, "layer": layer, "style": "Standard"})
    t.set_placement((x, y), align=align)
    return t


def add_attr(ref, tag, value, x, y, height=170):
    ref.add_attrib(
        tag,
        str(value),
        insert=(x, y),
        dxfattribs={"height": height, "layer": "TEXT", "style": "Standard"},
    )


def build_blocks(doc):
    # --- CNC machine block: 3600 x 2600 mm, origin at centre ---
    w, h = 3600.0, 2600.0
    blk = doc.blocks.new(name="CNC_MACHINE")
    add_rect(blk, -w / 2, -h / 2, w / 2, h / 2, "0")
    add_rect(blk, -w / 2 + 220, -h / 2 + 220, w / 2 - 220, h / 2 - 220, "0")
    # spindle / work-table symbolic circles
    blk.add_circle((0, 0), 520, dxfattribs={"layer": "0"})
    blk.add_circle((0, 0), 230, dxfattribs={"layer": "0"})
    blk.add_line((-w / 2, -h / 2), (w / 2, h / 2), dxfattribs={"layer": "0"})
    blk.add_line((-w / 2, h / 2), (w / 2, -h / 2), dxfattribs={"layer": "0"})
    for tag, label in [
        ("MACHINE_ID", "MACHINE_ID"),
        ("MACHINE_TYPE", "MACHINE_ID"),
        ("LABEL", "MACHINE_ID"),
        ("CAPABILITY", "MACHINE_ID"),
    ]:
        ad = blk.add_attdef(tag, (0, 0), dxfattribs={"height": 160, "layer": "0"})
        ad.dxf.prompt = label

    # --- CMM block: 2600 x 2200 mm ---
    w, h = 2600.0, 2200.0
    blk = doc.blocks.new(name="CMM_STATION")
    add_rect(blk, -w / 2, -h / 2, w / 2, h / 2, "0")
    add_rect(blk, -w / 2 + 180, -h / 2 + 180, w / 2 - 180, h / 2 - 180, "0")
    blk.add_circle((0, 0), 420, dxfattribs={"layer": "0"})
    blk.add_line((-w / 2 + 180, 0), (w / 2 - 180, 0), dxfattribs={"layer": "0"})
    blk.add_line((0, -h / 2 + 180), (0, h / 2 - 180), dxfattribs={"layer": "0"})
    for tag in ("MACHINE_ID", "MACHINE_TYPE", "LABEL", "CAPABILITY"):
        blk.add_attdef(tag, (0, 0), dxfattribs={"height": 160, "layer": "0"})

    # --- Heat-treatment furnace block: 2800 x 2000 mm, origin at centre ---
    w, h = 2800.0, 2000.0
    blk = doc.blocks.new(name="HEAT_TREAT_FURNACE")
    add_rect(blk, -w / 2, -h / 2, w / 2, h / 2, "0")
    add_rect(blk, -w / 2 + 220, -h / 2 + 220, w / 2 - 220, h / 2 - 220, "0")
    blk.add_circle((0, 0), 560, dxfattribs={"layer": "0"})
    blk.add_circle((0, 0), 260, dxfattribs={"layer": "0"})
    # heating elements / chamber cross
    blk.add_line((-w / 2 + 220, 0), (w / 2 - 220, 0), dxfattribs={"layer": "0"})
    blk.add_line((0, -h / 2 + 220), (0, h / 2 - 220), dxfattribs={"layer": "0"})
    for tag in ("EQUIPMENT_ID", "EQUIPMENT_TYPE", "LABEL", "PROCESS"):
        ad = blk.add_attdef(tag, (0, 0), dxfattribs={"height": 140, "layer": "0"})
        ad.dxf.prompt = tag

    # --- AGV charger block: 900 x 700 mm, origin at centre ---
    w, h = 900.0, 700.0
    blk = doc.blocks.new(name="AGV_CHARGER")
    add_rect(blk, -w / 2, -h / 2, w / 2, h / 2, "0")
    add_rect(blk, -w / 2 + 80, -h / 2 + 80, w / 2 - 80, h / 2 - 80, "0")
    blk.add_circle((0, 0), 150, dxfattribs={"layer": "0"})
    blk.add_line((-90, 220), (90, 220), dxfattribs={"layer": "0"})
    for tag in ("CHARGER_ID", "CHARGER_TYPE", "LABEL", "RATED_KW"):
        ad = blk.add_attdef(tag, (0, 0), dxfattribs={"height": 90, "layer": "0"})
        ad.dxf.prompt = tag

    # --- Sensor point block: 320 mm circle + cross ---
    blk = doc.blocks.new(name="SENSOR_POINT")
    blk.add_circle((0, 0), 160, dxfattribs={"layer": "0"})
    blk.add_line((-260, 0), (260, 0), dxfattribs={"layer": "0"})
    blk.add_line((0, -260), (0, 260), dxfattribs={"layer": "0"})
    for tag in ("SENSOR_ID", "TARGET_ID", "METRIC", "UNIT", "ALARM_HIGH", "LABEL"):
        blk.add_attdef(tag, (0, 0), dxfattribs={"height": 120, "layer": "0"})


def insert_machine(msp, block, machine_id, machine_type, label, capability, cx, cy, w, h):
    ref = msp.add_blockref(block, (cx, cy), dxfattribs={"layer": "INSPECTION" if block == "CMM_STATION" else "MACHINE"})
    add_attr(ref, "MACHINE_ID", machine_id, cx - w / 2 + 220, cy + h / 2 - 320)
    add_attr(ref, "MACHINE_TYPE", machine_type, cx - w / 2 + 220, cy + h / 2 - 560)
    add_attr(ref, "LABEL", label, cx - w / 2 + 220, cy + h / 2 - 800)
    add_attr(ref, "CAPABILITY", capability, cx - w / 2 + 220, cy + h / 2 - 1040)
    return ref


def insert_furnace(msp, eid, etype, label, process, cx, cy, w, h):
    ref = msp.add_blockref("HEAT_TREAT_FURNACE", (cx, cy), dxfattribs={"layer": "HEAT_TREAT"})
    x0, y0 = cx - w / 2, cy - h / 2
    add_attr(ref, "EQUIPMENT_ID", eid, x0 + 180, y0 + 1520, height=130)
    add_attr(ref, "EQUIPMENT_TYPE", etype, x0 + 180, y0 + 1280, height=130)
    add_attr(ref, "LABEL", label, x0 + 180, y0 + 1040, height=130)
    add_attr(ref, "PROCESS", process, x0 + 180, y0 + 800, height=130)
    return ref


def insert_charger(msp, cid, ctype, label, rated_kw, cx, cy, w, h):
    ref = msp.add_blockref("AGV_CHARGER", (cx, cy), dxfattribs={"layer": "CHARGER"})
    x0, y0 = cx - w / 2, cy - h / 2
    add_attr(ref, "CHARGER_ID", cid, x0 + 90, y0 + 520, height=80)
    add_attr(ref, "CHARGER_TYPE", ctype, x0 + 90, y0 + 390, height=80)
    add_attr(ref, "LABEL", label, x0 + 90, y0 + 260, height=80)
    add_attr(ref, "RATED_KW", rated_kw, x0 + 90, y0 + 130, height=80)
    return ref


def insert_sensor(msp, sensor_id, target_id, metric, unit, alarm_high, label, cx, cy, offset=(0, 0)):
    x, y = cx + offset[0], cy + offset[1]
    ref = msp.add_blockref("SENSOR_POINT", (x, y), dxfattribs={"layer": "SENSOR"})
    add_attr(ref, "SENSOR_ID", sensor_id, x + 220, y + 180, height=110)
    add_attr(ref, "TARGET_ID", target_id, x + 220, y + 20, height=110)
    add_attr(ref, "METRIC", metric, x + 220, y - 140, height=110)
    add_attr(ref, "UNIT", unit, x + 220, y - 300, height=110)
    add_attr(ref, "ALARM_HIGH", alarm_high, x + 220, y - 460, height=110)
    add_attr(ref, "LABEL", label, x + 220, y - 620, height=110)
    return ref


def generate(out_path: Path):
    out_path.parent.mkdir(parents=True, exist_ok=True)
    doc = ezdxf.new("R2010", setup=True)
    doc.units = ezdxf.units.MM
    doc.header["$INSUNITS"] = 4
    doc.header["$MEASUREMENT"] = 1
    doc.header["$EXTMIN"] = (0.0, 0.0, 0.0)
    doc.header["$EXTMAX"] = (LAYOUT_W, LAYOUT_H, 0.0)
    add_layers(doc)
    build_blocks(doc)
    msp = doc.modelspace()

    # Outer building walls + column grid
    add_rect(msp, 0, 0, LAYOUT_W, LAYOUT_H, "WALL")
    add_rect(msp, 600, 600, LAYOUT_W - 600, LAYOUT_H - 600, "WALL")
    for x in range(4000, int(LAYOUT_W), 4000):
        msp.add_line((x, 600), (x, LAYOUT_H - 600), dxfattribs={"layer": "DIM", "linetype": "DASHED"})
    for y in range(4000, int(LAYOUT_H), 4000):
        msp.add_line((600, y), (LAYOUT_W - 600, y), dxfattribs={"layer": "DIM", "linetype": "DASHED"})

    # Raw-material buffer
    name, cx, cy, w, h = RAW_BUF
    add_centered_rect(msp, cx, cy, w, h, "BUFFER")
    add_text(msp, "RAW MATERIAL BUFFER / 原料缓冲区", cx, cy + 220, 240)
    add_text(msp, "RAW-BUF", cx, cy - 160, 200)

    # Machines
    for mid, cx, cy, w, h in CNCS:
        insert_machine(msp, "CNC_MACHINE", mid, "CNC", f"{mid} CNC 加工中心", "OP10|OP20", cx, cy, w, h)
        add_text(msp, f"{mid} · CNC", cx, cy - h / 2 - 260, 180)
    mid, cx, cy, w, h = CMM
    insert_machine(msp, "CMM_STATION", mid, "CMM", f"{mid} 三坐标质检站", "OP30", cx, cy, w, h)
    add_text(msp, "CMM-01 · 质检站", cx, cy - h / 2 - 260, 180)

    # Finished-goods conveyor
    name, cx, cy, w, h = CONVEYOR
    add_centered_rect(msp, cx, cy, w, h, "CONVEYOR")
    for x in range(int(cx - w / 2) + 350, int(cx + w / 2), 700):
        msp.add_line((x, cy - h / 2 + 80), (x, cy + h / 2 - 80), dxfattribs={"layer": "CONVEYOR"})
    add_text(msp, "CONV-01 · 成品输送带", cx, cy + h / 2 + 280, 210)

    # Warehouse + storage zones
    name, cx, cy, w, h = WAREHOUSE
    add_centered_rect(msp, cx, cy, w, h, "WAREHOUSE")
    add_text(msp, "WAREHOUSE / 成品仓储区", cx, cy + h / 2 - 330, 230)
    for zid, zx, zy, zw, zh in WH_ZONES:
        add_centered_rect(msp, zx, zy, zw, zh, "WAREHOUSE_ZONE")
        add_text(msp, zid, zx, zy, 210)

    # AGV depot (under the elevated CONV-01)
    name, cx, cy, w, h = AGV_DEPOT
    add_centered_rect(msp, cx, cy, w, h, "AGV")
    add_text(msp, "AGV-DEPOT", cx, cy, 180)

    # Heat-treatment area HT-01 + 2 furnaces
    name, cx, cy, w, h = HEAT_TREAT
    add_centered_rect(msp, cx, cy, w, h, "HEAT_TREAT")
    add_text(msp, "HT-01 · 热处理区 / HEAT TREATMENT", cx, cy + h / 2 - 420, 250)
    for eid, fx, fy, fw, fh, etype, label, process in HEAT_FURNACES:
        insert_furnace(msp, eid, etype, label, process, fx, fy, fw, fh)
        short = label.split(" ", 1)[1] if " " in label else label
        add_text(msp, f"{eid} · {short}", fx, fy - fh / 2 - 260, 160)
    add_text(msp, "工艺：550±10°C 去应力退火 | 840±10°C 淬火 + 560±10°C 回火",
             cx, cy - h / 2 + 620, 140)

    # AGV charging zone CHG-ZONE + 2 chargers
    name, cx, cy, w, h = CHG_ZONE
    add_centered_rect(msp, cx, cy, w, h, "CHARGER")
    add_text(msp, "CHG-ZONE · AGV 充电区", cx, cy + h / 2 - 170, 140)
    for cid, ccx, ccy, cw, ch, ctype, label, rated_kw in AGV_CHARGERS:
        insert_charger(msp, cid, ctype, label, rated_kw, ccx, ccy, cw, ch)
        add_text(msp, cid, ccx, cy - h / 2 + 75, 100)

    # Defined process route polyline (for CAD display only)
    route = [
        (4000, 17000), (10500, 16000), (16000, 14000), (21500, 16000),
        (21500, 12500), (17000, 8000), (12000, 6000), (14000, 4300),
        (26000, 4300), (30000, 4200), (36000, 4200),
    ]
    msp.add_lwpolyline(route, dxfattribs={"layer": "ROUTE"})

    # Sensor points
    sensor_specs = []
    for mid, cx, cy, w, h in CNCS:
        sensor_specs.append((f"S-{mid}-T", mid, "temperature", "C", 80.0, f"{mid} 温度", cx, cy, (900, 620)))
        sensor_specs.append((f"S-{mid}-V", mid, "vibration", "mm/s", 4.5, f"{mid} 振动", cx, cy, (-900, 620)))
    sensor_specs.append(("S-CMM-01-T", "CMM-01", "temperature", "C", 35.0, "CMM 温度", CMM[1], CMM[2], (700, 600)))
    sensor_specs.append(("S-CMM-01-V", "CMM-01", "vibration", "mm/s", 2.5, "CMM 振动", CMM[1], CMM[2], (-700, 600)))
    sensor_specs.append(("S-RAW-BUF-T", "RAW-BUF", "temperature", "C", 38.0, "原料区温度", RAW_BUF[1], RAW_BUF[2], (-1600, 1700)))
    sensor_specs.append(("S-WH-01-T", "WAREHOUSE", "temperature", "C", 35.0, "仓储区温度", WAREHOUSE[1], WAREHOUSE[2], (-3000, 1500)))
    sensor_specs.append(("S-WH-01-H", "WAREHOUSE", "humidity", "%RH", 70.0, "仓储区湿度", WAREHOUSE[1], WAREHOUSE[2], (-3000, 700)))
    for spec in sensor_specs:
        insert_sensor(msp, *spec)

    # Layout notes (elevated conveyor / heat treatment / charging)
    for i, line in enumerate(LAYOUT_NOTES):
        add_text(msp, line, 900, 2300 - i * 260, 190 if i == 0 else 150, "TEXT",
                 TextEntityAlignment.LEFT)

    # Title / legend text
    add_text(msp, "NEXUS GEARWORKS · DIGITAL TWIN SHOP FLOOR · CAPSTONE 3 · UNITS: mm",
             20000, 23300, 260, "TEXT")
    add_text(msp, "4 x CNC | 1 x CMM | RAW BUFFER | HEAT TREAT HT-01 | FINISHED CONVEYOR | WAREHOUSE | AGV CHARGING | 13 IoT SENSORS",
             20000, 22850, 170, "TEXT")

    # Explicit unit / header metadata
    doc.header["$PROJECTNAME"] = "CAPSTONE3_DIGITAL_TWIN_SHOP_FLOOR"
    doc.saveas(out_path)
    return out_path


def main():
    parser = argparse.ArgumentParser(description="Generate factory layout DXF for Capstone 3")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    args = parser.parse_args()
    path = generate(Path(args.out))
    print(f"[OK] generated factory layout DXF: {path}")
    print("     layers: WALL, MACHINE, INSPECTION, BUFFER, CONVEYOR, WAREHOUSE, WAREHOUSE_ZONE, AGV, SENSOR, ROUTE")


if __name__ == "__main__":
    main()
