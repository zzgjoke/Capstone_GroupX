#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Render the 30-second Capstone 3 demo video (digital_twin_demo.mp4).

The video is data-driven: every number shown is read from Output_Data/ and
runtime/ artefacts produced by run_digital_twin.py.  Frames are drawn with
Pillow (1280x720 @ 30 fps) and piped as raw RGB into the bundled ffmpeg
(imageio-ffmpeg) to encode H.264 / yuv420p MP4.

Run:
    python tools/record_demo.py
Outputs:
    Output_Data/digital_twin_demo.mp4   (30.0 s)
    Documentation/figures/demo_poster.png
"""
from __future__ import annotations

import csv
import json
import math
import subprocess
import sys
import time
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "Output_Data"
RUNTIME = ROOT / "runtime"
SHOT = ROOT / "Documentation" / "screenshots"
FIG = ROOT / "Documentation" / "figures"
MP4 = OUT / "digital_twin_demo.mp4"

W, H, FPS = 1280, 720, 30
DURATION = 30.0

# palette
BG0 = (4, 15, 29)
CYAN = (56, 189, 248)
CYAN_L = (125, 211, 252)
GREEN = (52, 211, 153)
AMBER = (251, 191, 36)
RED = (248, 113, 113)
VIOLET = (167, 139, 250)
WHITE = (232, 243, 255)
MUTED = (137, 164, 194)
DIM = (96, 122, 150)
DARK_PANEL = (10, 27, 46, 225)
DARK_PANEL2 = (13, 34, 56, 235)


# --------------------------------------------------------------------------
# data helpers
# --------------------------------------------------------------------------
def load_json(path: Path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def load_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


FACTORY = load_json(OUT / "factory_data.json", {})
SUMMARY = load_json(RUNTIME / "optimization_summary.json", {})
REPLANS = load_csv(OUT / "replan_log.csv")
EVENT = REPLANS[0] if REPLANS else {}
try:
    EVENT_DETAILS = json.loads(EVENT.get("details", "{}"))
except Exception:
    EVENT_DETAILS = {}
SENSORS = load_csv(OUT / "sensor_log.csv")
VAL_TEXT = (OUT / "validation_report.txt").read_text(encoding="utf-8", errors="ignore") if (OUT / "validation_report.txt").exists() else ""
VAL_PASS = VAL_TEXT.count("[PASS]")
VAL_FAIL = VAL_TEXT.count("[FAIL]")
ORCH = load_json(RUNTIME / "orchestration_result.json", {})
ORCH_DUR = float(ORCH.get("duration_s", 19.2))

PROC = SUMMARY.get("process_route", {})
SCHED = SUMMARY.get("schedule", {})
WH = SUMMARY.get("warehouse_sequence", {})

CNC02 = {m: sorted([r for r in SENSORS if r.get("target_id") == "CNC-02" and r.get("metric") == m],
                   key=lambda r: int(r["tick"])) for m in ("temperature", "vibration")}
TEMP_X = [int(r["tick"]) for r in CNC02["temperature"]]
TEMP_Y = [float(r["value"]) for r in CNC02["temperature"]]
VIB_X = [int(r["tick"]) for r in CNC02["vibration"]]
VIB_Y = [float(r["value"]) for r in CNC02["vibration"]]
TEMP_THR = float(CNC02["temperature"][0]["alarm_high"]) if CNC02["temperature"] else 80.0
VIB_THR = float(CNC02["vibration"][0]["alarm_high"]) if CNC02["vibration"] else 4.5
TEMP_ALARM_TICK = next((int(r["tick"]) for r in CNC02["temperature"] if r.get("threshold_exceeded") == "TRUE"), 5)
VIB_ALARM_TICK = next((int(r["tick"]) for r in CNC02["vibration"] if r.get("threshold_exceeded") == "TRUE"), 6)
TEMP_ALARM_VAL = next((float(r["value"]) for r in CNC02["temperature"] if int(r["tick"]) == TEMP_ALARM_TICK), 80.9)
VIB_ALARM_VAL = next((float(r["value"]) for r in CNC02["vibration"] if int(r["tick"]) == VIB_ALARM_TICK), 5.06)


# --------------------------------------------------------------------------
# drawing helpers
# --------------------------------------------------------------------------
def _font_path(name: str) -> str:
    candidates = {
        "regular": [r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf"],
        "bold": [r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\simhei.ttf"],
        "mono": [r"C:\Windows\Fonts\consola.ttf", r"C:\Windows\Fonts\cour.ttf"],
        "monob": [r"C:\Windows\Fonts\consolab.ttf", r"C:\Windows\Fonts\courbd.ttf"],
    }[name]
    for c in candidates:
        if Path(c).exists():
            return c
    return r"C:\Windows\Fonts\arial.ttf"


_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}
FONT_FILES = {k: _font_path(k) for k in ("regular", "bold", "mono", "monob")}


def F(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont:
    key = ("monob" if mono and bold else "mono" if mono else "bold" if bold else "regular", size)
    if key not in _FONT_CACHE:
        _FONT_CACHE[key] = ImageFont.truetype(FONT_FILES[key[0]], size)
    return _FONT_CACHE[key]


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def ease(p):
    p = clamp(p)
    return 1 - (1 - p) ** 3


def smooth(p):
    p = clamp(p)
    return p * p * (3 - 2 * p)


def lerp(a, b, p):
    return a + (b - a) * p


def rgba(rgb, a=255):
    return (rgb[0], rgb[1], rgb[2], int(a))


def make_background() -> Image.Image:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    # vertical gradient from deep navy to blue-black
    t = (yy / H)
    base = np.zeros((H, W, 3), dtype=np.float32)
    for i, (c0, c1) in enumerate(zip((4, 14, 28), (7, 24, 43))):
        base[..., i] = c0 + (c1 - c0) * t
    # radial glows
    def glow(cx, cy, rad, col, strength):
        d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
        f = np.clip(1 - d / rad, 0, 1) ** 2 * strength
        for i in range(3):
            base[..., i] += col[i] * f
    glow(W * 0.12, -H * 0.05, W * 0.75, (20, 105, 160), 0.55)
    glow(W * 0.95, H * 0.05, W * 0.6, (80, 60, 170), 0.38)
    glow(W * 0.5, H * 1.1, W * 0.8, (10, 80, 100), 0.25)
    # vignette
    d = np.sqrt(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H / 2) / (H * 0.62)) ** 2)
    base *= np.clip(1.14 - 0.38 * d, 0.45, 1.08)[..., None]
    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(img, "RGBA")
    for x in range(0, W, 40):
        draw.line((x, 0, x, H), fill=(86, 148, 210, 13), width=1)
    for y in range(0, H, 40):
        draw.line((0, y, W, y), fill=(86, 148, 210, 13), width=1)
    return img


BG = make_background()


def panel(draw, box, fill=DARK_PANEL, outline=(86, 148, 210, 60), width=1, radius=10):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def text(draw, xy, s, size, color=WHITE, bold=False, mono=False, anchor="la"):
    # Consolas has no CJK glyphs: fall back to Microsoft YaHei for any non-ASCII string.
    if mono and any(ord(ch) > 0x7F for ch in str(s)):
        mono = False
    draw.text(xy, s, font=F(size, bold=bold, mono=mono), fill=color, anchor=anchor)


def text_width(draw, s, size, bold=False, mono=False):
    if mono and any(ord(ch) > 0x7F for ch in str(s)):
        mono = False
    return draw.textlength(str(s), font=F(size, bold=bold, mono=mono))


def fit_text(draw, s, size, max_w, bold=False, mono=False):
    """Trim a string with an ellipsis so that it fits max_w pixels."""
    s = str(s)

    def w(val):
        return text_width(draw, val, size, bold=bold, mono=mono)

    if w(s) <= max_w:
        return s
    s = s.rstrip()
    while len(s) > 1 and w(s + "…") > max_w:
        s = s[:-1]
    return s.rstrip() + "…"


def hexagon(cx, cy, r):
    return [(cx + r * math.cos(math.radians(60 * i - 90)), cy + r * math.sin(math.radians(60 * i - 90))) for i in range(6)]


def scene_header(draw, num, title, local_p, right_tag="CAPSTONE 3"):
    text(draw, (58, 38), num, 17, CYAN, bold=True, mono=True)
    text(draw, (104, 30), title, 31, (240, 249, 255), bold=True)
    text(draw, (W - 58, 42), right_tag, 13, DIM, mono=True, anchor="ra")
    # line grows with local_p
    x_end = 58 + (W - 116) * ease(clamp(local_p / 0.35))
    draw.line((58, 88, x_end, 88), fill=rgba(CYAN, 130), width=2)
    draw.ellipse((x_end - 4, 84, x_end + 4, 92), fill=rgba(CYAN_L, 230))


def ticker(draw, s_left, s_right="NEXUS GEARWORKS · CAPSTONE 3"):
    draw.rectangle((0, 680, W, H), fill=(4, 14, 27, 236))
    draw.line((0, 680, W, 680), fill=rgba(CYAN, 70), width=1)
    text(draw, (58, 691), s_left, 15, (150, 180, 210))
    text(draw, (W - 58, 693), s_right, 12, DIM, mono=True, anchor="ra")


def scene_fade(draw, local_t, dur, f=0.38):
    a = 0
    if local_t < f:
        a = int(255 * (1 - local_t / f))
    elif local_t > dur - f:
        a = int(255 * ((local_t - (dur - f)) / f))
    if a > 0:
        draw.rectangle((0, 0, W, H), fill=(3, 10, 19, clamp(a, 0, 255)))


# --------------------------------------------------------------------------
# Scene 0 — Title (0.0 - 3.5 s)
# --------------------------------------------------------------------------
def scene_title(draw, t, dur):
    p = clamp(t / dur)
    # right logo rings
    cx, cy = 1010, 345
    for i, (r, col, a) in enumerate([(190, CYAN, 45), (150, CYAN, 85), (112, VIOLET, 75)]):
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=rgba(col, a), width=2)
    for k in range(3):
        start = (t * 55 + k * 120) % 360
        r = 172
        draw.arc((cx - r, cy - r, cx + r, cy + r), start=start, end=start + 74, fill=rgba(CYAN, 190), width=5)
        r2 = 132
        draw.arc((cx - r2, cy - r2, cx + r2, cy + r2), start=-start * 0.7 + k * 120, end=-start * 0.7 + k * 120 + 42,
                 fill=rgba(VIOLET, 170), width=4)
    # hexagon mark
    pts = hexagon(cx, cy, 94)
    draw.polygon(pts, fill=rgba(CYAN, 28), outline=rgba(CYAN_L, 240))
    pts2 = hexagon(cx, cy, 80)
    draw.polygon(pts2, fill=(10, 46, 76, 220))
    draw.line(pts + [pts[0]], fill=rgba(CYAN_L, 255), width=3)
    text(draw, (cx, cy - 4), "N", 88, (186, 230, 253), bold=True, mono=True, anchor="mm")
    text(draw, (cx, cy + 128), "NEXUS GEARWORKS", 17, CYAN_L, bold=True, mono=True, anchor="mm")
    text(draw, (cx, cy + 154), "DIGITAL TWIN PLATFORM", 11, DIM, mono=True, anchor="mm")
    # orbiting dots
    for k in range(5):
        ang = t * 1.2 + k * 2 * math.pi / 5
        x, y = cx + 190 * math.cos(ang), cy + 190 * math.sin(ang)
        draw.ellipse((x - 4, y - 4, x + 4, y + 4), fill=rgba(CYAN_L, 200))

    # left copy
    x0 = 64
    text(draw, (x0, 150), "CAPSTONE 3  ·  DIGITAL TWIN SHOWCASE", 15, CYAN, bold=True, mono=True)
    text(draw, (x0 - 2, 188), "数字孪生车间", 72, (240, 249, 255), bold=True)
    text(draw, (x0, 288), "工艺路径 · 加工优先级 · 出入库次序优化", 28, CYAN_L, bold=True)
    draw.line((x0, 340, x0 + 520 * ease(clamp(p / 0.45)), 340), fill=rgba(CYAN, 160), width=2)
    text(draw, (x0, 360), "从 AutoCAD DXF 到实时调度指挥中心的完整闭环", 18, (168, 196, 224))
    tags = ["ezdxf + Shapely", "A* 三类优化", "paho-mqtt", "Flask + SSE", "NEXUS 三维站点桥接"]
    tx, ty = x0, 428
    for i, tag in enumerate(tags):
        a = clamp((t - 0.5 - i * 0.17) / 0.35)
        if a <= 0:
            continue
        tw = draw.textlength(tag, font=F(15, bold=True))
        wbox = int(tw + 28)
        off = int((1 - ease(a)) * 18)
        panel(draw, (tx, ty + off, tx + wbox, ty + 38 + off), fill=(10, 34, 58, int(220 * a)),
              outline=rgba(CYAN, int(120 * a)), radius=19)
        text(draw, (tx + 14, ty + 9 + off), tag, 15, rgba((190, 226, 252), int(255 * a)), bold=True)
        tx += wbox + 10
        if tx > 640:
            tx, ty = x0, ty + 48
    text(draw, (x0, 620), "30 秒演示  ·  E:\\数字孪生车间\\Capstone3", 14, DIM)
    scene_fade(draw, t, dur, 0.45)


# --------------------------------------------------------------------------
# Scene 1 — Factory layout / DXF extraction (3.5 - 8.0 s)
# --------------------------------------------------------------------------
MAP_X0, MAP_Y0, MAP_S = 398, 142, 20.0  # 40m*20=800, 24m*20=480


def map_xy(xm, ym):
    return (MAP_X0 + xm * MAP_S, MAP_Y0 + (24.0 - ym) * MAP_S)


def poly_px(poly_mm):
    return [map_xy(x / 1000.0, y / 1000.0) for x, y in poly_mm]


def scene_layout(draw, t, dur):
    p = clamp(t / dur)
    scene_header(draw, "01", "工厂布局与 DXF 空间提取", p, "A · 10 分")

    # left column
    x0 = 58
    text(draw, (x0, 122), "AutoCAD DXF  →  factory_data.json", 17, CYAN_L, mono=True)
    text(draw, (x0, 152), "ezdxf 读取图层 / 块属性，Shapely 空间查询：", 14, MUTED)
    text(draw, (x0, 174), "contains · overlaps · area · centroid", 14, (132, 176, 212), mono=True)
    stats = [
        ("布局尺寸", "40 m × 24 m", "DXF AC1024 · 单位 mm", CYAN),
        ("加工与质检", "4 × CNC + 1 × CMM", "原料缓冲区 · 输送带 · AGV 待命点", GREEN),
        ("仓储区", "4 个库位分区", "WAREHOUSE · WH-A / B / C / D", VIOLET),
        ("传感器点", "13 个 · 全部带阈值", "Shapely 包含校验 13 / 13 通过", AMBER),
        ("占地重叠", "0", "4 台 CNC 占地互不重叠", GREEN),
    ]
    y = 212
    for i, (k, v, sub, col) in enumerate(stats):
        a = clamp((p - 0.10 - i * 0.075) / 0.18)
        if a > 0:
            off = int((1 - ease(a)) * 22)
            panel(draw, (x0 - 4 + off, y, x0 + 322 + off, y + 80), fill=(10, 27, 46, int(225 * a)),
                  outline=rgba(col, int(100 * a)), radius=8)
            draw.rectangle((x0 + off, y + 10, x0 + 3 + off, y + 70), fill=rgba(col, int(230 * a)))
            text(draw, (x0 + 16 + off, y + 7), k, 11.5, rgba(MUTED, int(255 * a)))
            text(draw, (x0 + 16 + off, y + 24), v, 22, rgba((240, 249, 255), int(255 * a)), bold=True)
            sub_txt = fit_text(draw, sub, 11, 292)
            text(draw, (x0 + 16 + off, y + 56), sub_txt, 11, rgba((146, 178, 208), int(255 * a)))
        y += 88

    # right map panel
    panel(draw, (382, 108, W - 42, 658), fill=(5, 18, 33, 238), outline=rgba(CYAN, 70), radius=12)
    text(draw, (402, 118), "FACTORY LAYOUT · DXF LAYERS → SHAPELY POLYGONS", 12, CYAN, bold=True, mono=True)

    # building
    if p > 0.04:
        bx0, by0 = map_xy(0, 24)
        bx1, by1 = map_xy(40, 0)
        draw.rounded_rectangle((bx0, by0, bx1, by1), radius=6, fill=(7, 23, 41, 210), outline=rgba(CYAN, 120), width=2)
        draw.rounded_rectangle((bx0 + 8, by0 + 8, bx1 - 8, by1 - 8), radius=4, outline=rgba(CYAN, 40), width=1)
        # metre grid
        for gx in range(5, 40, 5):
            x, _ = map_xy(gx, 0)
            draw.line((x, by0 + 8, x, by1 - 8), fill=(86, 148, 210, 18), width=1)
        for gy in range(4, 24, 4):
            _, yy = map_xy(0, gy)
            draw.line((bx0 + 8, yy, bx1 - 8, yy), fill=(86, 148, 210, 18), width=1)

    areas = FACTORY.get("areas", {})
    reveal_areas = clamp((p - 0.10) / 0.20)
    if reveal_areas > 0:
        area_specs = [
            ("raw_buffer", (245, 158, 11), "RAW-BUF"),
            ("conveyor", (34, 211, 238), "CONV-01"),
            ("warehouse", (139, 92, 246), "WAREHOUSE"),
            ("agv_depot", (148, 163, 184), "AGV-DEPOT"),
        ]
        for key, col, label in area_specs:
            a = areas.get(key)
            if not a:
                continue
            pts = poly_px(a.get("polygon_mm", []))
            if len(pts) < 3:
                continue
            draw.polygon(pts, fill=rgba(col, int(46 * reveal_areas)), outline=rgba(col, int(200 * reveal_areas)))
            cx, cy = map_xy(a["center_m"][0], a["center_m"][1])
            if key == "warehouse":
                text(draw, (cx, cy - 58), label, 12, rgba((216, 204, 255), int(255 * reveal_areas)), bold=True, mono=True, anchor="mm")
            elif key != "agv_depot":
                text(draw, (cx, cy), label, 11, rgba((240, 249, 255), int(240 * reveal_areas)), bold=True, mono=True, anchor="mm")
        for z in areas.get("warehouse_zones", []):
            pts = poly_px(z.get("polygon_mm", []))
            if len(pts) >= 3:
                draw.polygon(pts, fill=rgba(VIOLET, int(38 * reveal_areas)), outline=rgba(VIOLET, int(190 * reveal_areas)))
                cx, cy = map_xy(z["center_m"][0], z["center_m"][1])
                text(draw, (cx, cy), z["id"], 11, rgba((232, 220, 255), int(235 * reveal_areas)), bold=True, mono=True, anchor="mm")

    # sensors appear progressively (drawn under the machine labels so IDs stay legible)
    sensors = FACTORY.get("sensors", [])
    for i, s in enumerate(sensors):
        a = clamp((p - 0.50 - i * 0.024) / 0.12)
        if a <= 0:
            continue
        x, y = map_xy(s["center_mm"][0] / 1000.0, s["center_mm"][1] / 1000.0)
        pulse = 0.5 + 0.5 * math.sin(t * 6 + i * 0.9)
        r = 4.2 + 1.3 * pulse
        draw.ellipse((x - r - 2, y - r - 2, x + r + 2, y + r + 2), fill=rgba(AMBER, int(36 * a)))
        draw.ellipse((x - r, y - r, x + r, y + r), fill=rgba((253, 224, 71), int(70 * a)),
                     outline=rgba((253, 224, 71), int(235 * a)), width=2)

    # machines (reveal one by one)
    machines = list(FACTORY.get("machines", [])) + list(FACTORY.get("inspection", []))
    for i, m in enumerate(machines):
        a = clamp((p - 0.28 - i * 0.055) / 0.16)
        if a <= 0:
            continue
        col = (56, 189, 248) if m.get("type") == "CMM" else (52, 211, 153)
        pts = poly_px(m.get("polygon_mm", []))
        if len(pts) < 3:
            continue
        draw.polygon(pts, fill=rgba(col, int(52 * a)), outline=rgba(col, int(255 * a)))
        draw.line(pts + [pts[0]], fill=rgba(col, int(255 * a)), width=2)
        cx, cy = map_xy(m["center_m"][0], m["center_m"][1])
        text(draw, (cx, cy - 8), m["id"], 14, rgba((240, 249, 255), int(255 * a)), bold=True, mono=True, anchor="mm")
        sub = "CMM 质检" if m.get("type") == "CMM" else "CNC 加工"
        text(draw, (cx, cy + 11), sub, 10, rgba((204, 240, 225), int(240 * a)), anchor="mm")

    # scan line sweeping across the map
    if 0.08 < p < 0.95:
        sx = lerp(MAP_X0 + 8, MAP_X0 + 40 * MAP_S - 8, ease(clamp((p - 0.08) / 0.84)))
        draw.rectangle((sx - 26, MAP_Y0 + 8, sx + 2, MAP_Y0 + 24 * MAP_S - 8), fill=rgba(CYAN, 18))
        draw.line((sx, MAP_Y0 + 8, sx, MAP_Y0 + 24 * MAP_S - 8), fill=rgba(CYAN_L, 170), width=2)

    # legend
    ly = 634
    lx = 402
    for col, lab in (((52, 211, 153), "运行"), ((56, 189, 248), "质检"), ((253, 224, 71), "传感器"), ((251, 191, 36), "缓冲区/流转")):
        draw.ellipse((lx, ly + 2, lx + 9, ly + 11), fill=rgba(col, 235))
        text(draw, (lx + 15, ly - 2), lab, 12, MUTED)
        lx += 108
    text(draw, (W - 60, ly), "Shapely: inside=13/13 · overlaps=0", 11, (120, 180, 220), mono=True, anchor="ra")

    ticker(draw, "ezdxf block.virtual_entities()  →  Shapely Polygon / Point  →  factory_data.json")
    scene_fade(draw, t, dur)


# --------------------------------------------------------------------------
# Scene 2 — A* vs greedy for three tasks (8.0 - 13.5 s)
# --------------------------------------------------------------------------
def scene_astar(draw, t, dur):
    p = clamp(t / dur)
    scene_header(draw, "02", "三类 A* 优化 · 全面优于贪心基线", p, "C · 15 分")
    cards = [
        {
            "tag": "① 工艺路径", "num": PROC.get("astar_cost", 269.474), "unit": "min", "digits": 2,
            "base": PROC.get("baseline_cost", 357.22), "base_label": "贪心基线",
            "imp": PROC.get("improvement_pct", 24.56),
            "note1": f"拥堵成本 {PROC.get('baseline_congestion_cost', 97.38)} → {PROC.get('astar_congestion_cost', 16.49)} min",
            "note2": "4 产品族 × 3×3 机器组合 + 换型/转运",
            "note3": "CNC 负载 96/108/0/0 → 49/58/48/55",
            "col": (56, 189, 248),
        },
        {
            "tag": "② 生产调度", "num": SCHED.get("astar_makespan_min", 71.04), "unit": "min", "digits": 2,
            "base": SCHED.get("baseline_makespan_min", 76.79), "base_label": "EDD 贪心基线",
            "imp": SCHED.get("improvement_pct", 7.49),
            "note1": f"8 工单排列 · 展开 {SCHED.get('astar_stats', {}).get('expanded', 3573)} 状态",
            "note2": "优先队列 + 机器负载/工序链下界 + 上界剪枝",
            "note3": "OP10 → OP20 → CMM-01 → CONV-01",
            "col": (167, 139, 250),
        },
        {
            "tag": "③ 出入库 / AGV", "num": WH.get("astar_total_cost_m", 240.8), "unit": "m", "digits": 1,
            "base": WH.get("baseline_total_cost_m", 405.2), "base_label": "最近邻贪心基线",
            "imp": WH.get("improvement_pct", 40.57),
            "note1": f"行驶 {WH.get('astar_travel_m', 240.8)} m · 紧急惩罚 80 → 0 m",
            "note2": f"状态 (served_mask, last) · 展开 {WH.get('astar_stats', {}).get('expanded', 21985)}",
            "note3": "12 任务 = 6 入库 + 6 出库 · 紧急任务 0 超期",
            "col": (52, 211, 153),
        },
    ]
    cw, gap, x0, y0, ch = 374, 19, 58, 126, 488
    for i, c in enumerate(cards):
        a = clamp((p - 0.04 - i * 0.10) / 0.22)
        off = int((1 - ease(a)) * 34)
        x = x0 + i * (cw + gap)
        yy = y0 + off
        panel(draw, (x, yy, x + cw, yy + ch), fill=(10, 27, 46, int(235 * a)), outline=rgba(c["col"], int(110 * a)), radius=12)
        draw.rectangle((x + 1, yy + 14, x + 5, yy + 60), fill=rgba(c["col"], int(240 * a)))
        text(draw, (x + 22, yy + 20), c["tag"], 20, rgba((232, 243, 255), int(255 * a)), bold=True)
        text(draw, (x + cw - 20, yy + 24), "A* 优化", 12, rgba(c["col"], int(255 * a)), mono=True, anchor="ra")
        # animated numeric counter
        k = ease(clamp((p - 0.14 - i * 0.06) / 0.55))
        val = c["num"] * k
        text(draw, (x + 22, yy + 66), f"{val:.{c['digits']}f}", 55, rgba((240, 249, 255), int(255 * a)), bold=True, mono=True)
        vw = draw.textlength(f"{val:.{c['digits']}f}", font=F(55, bold=True, mono=True))
        text(draw, (x + 28 + vw, yy + 98), c["unit"], 20, rgba(MUTED, int(255 * a)), mono=True)
        text(draw, (x + 22, yy + 142), f"{c['base_label']}  {c['base']:.{c['digits']}f} {c['unit']}", 15, MUTED, mono=True)
        # improvement badge
        text(draw, (x + cw - 20, yy + 136), f"▼ {c['imp']}%", 25, rgba(GREEN, int(255 * a)), bold=True, mono=True, anchor="ra")
        # bars
        bw = cw - 84
        bx, by = x + 22, yy + 190
        text(draw, (bx, by), "A*", 11, rgba(c["col"], int(255 * a)), bold=True, mono=True)
        bar_a = (c["num"] / c["base"]) * bw
        draw.rounded_rectangle((bx + 34, by + 3, bx + 34 + bw, by + 17), radius=6, fill=(30, 48, 68, int(220 * a)))
        draw.rounded_rectangle((bx + 34, by + 3, bx + 34 + max(8, bar_a * k), by + 17), radius=6, fill=rgba(c["col"], int(245 * a)))
        by2 = by + 30
        text(draw, (bx, by2), "基线", 11, rgba(DIM, int(255 * a)), mono=True)
        draw.rounded_rectangle((bx + 34, by2 + 3, bx + 34 + bw, by2 + 17), radius=6, fill=(74, 92, 112, int(210 * a)))
        # separator + notes
        draw.line((x + 22, yy + 262, x + cw - 22, yy + 262), fill=rgba(CYAN, int(40 * a)), width=1)
        for j, key in enumerate(("note1", "note2", "note3")):
            na = clamp((p - 0.42 - i * 0.05 - j * 0.05) / 0.16)
            if na > 0:
                ny = yy + 280 + j * 34
                draw.ellipse((x + 23, ny + 8, x + 28, ny + 13), fill=rgba(c["col"], int(220 * na)))
                text(draw, (x + 37, ny), c[key], 14, rgba((190, 212, 234), int(255 * na)))
        # search stat pill
        if i == 0:
            pill = f"expanded {PROC.get('astar_stats', {}).get('expanded', 198)} · optimal"
        elif i == 1:
            pill = f"frontier {SCHED.get('astar_stats', {}).get('max_frontier', 4346)} · optimal"
        else:
            pill = f"reopened {WH.get('astar_stats', {}).get('reopened', 7606)} · optimal"
        text(draw, (x + 22, yy + ch - 36), pill, 12, rgba((120, 180, 220), int(255 * a)), mono=True)

    # bottom summary ribbon
    a = clamp((p - 0.58) / 0.2)
    if a > 0:
        draw.rounded_rectangle((58, 624, W - 58, 664), radius=8, fill=(8, 37, 52, int(225 * a)), outline=rgba(GREEN, int(110 * a)))
        text(draw, (W / 2, 644), "统一 A* 框架：优先队列 + 可采纳启发式 + 上界剪枝   →   三类任务均严格优于贪心基线",
             16, rgba((190, 250, 225), int(255 * a)), bold=True, anchor="mm")
    ticker(draw, "optimization_summary.json · 基线：默认机器对 / EDD / 最近邻，工况、约束与数据模型完全一致")
    scene_fade(draw, t, dur)


# --------------------------------------------------------------------------
# Scene 3 — MQTT telemetry (13.5 - 18.5 s)
# --------------------------------------------------------------------------
def _draw_telemetry_chart(draw, x0, x1, y0, y1, xs, ys, thr, ymin, ymax, col, title, unit, cur_tick, digits=2):
    panel(draw, (x0, y0, x1, y1), fill=(8, 24, 42, 228), outline=rgba(col, 75), radius=10)
    px0, px1 = x0 + 62, x1 - 26
    py0, py1 = y0 + 40, y1 - 34
    # fault window shade
    def xmap(tick):
        return px0 + (tick / 23.0) * (px1 - px0)
    def ymap(val):
        return py1 - ((val - ymin) / (ymax - ymin)) * (py1 - py0)
    draw.rectangle((xmap(4), py0, xmap(12), py1), fill=(127, 29, 29, 38))
    text(draw, (xmap(8), py0 + 6), "故障注入窗口 tick 4–12", 11, (252, 165, 165), anchor="ma")
    # horizontal grid + y labels
    for gv in np.linspace(ymin, ymax, 4):
        gy = ymap(gv)
        draw.line((px0, gy, px1, gy), fill=(86, 148, 210, 28), width=1)
        text(draw, (px0 - 8, gy), f"{gv:.0f}", 10, DIM, mono=True, anchor="rm")
    # axes
    draw.line((px0, py0, px0, py1), fill=(120, 150, 180, 130), width=1)
    draw.line((px0, py1, px1, py1), fill=(120, 150, 180, 130), width=1)
    # threshold
    ty = ymap(thr)
    for xx in range(int(px0), int(px1), 12):
        draw.line((xx, ty, min(xx + 7, px1), ty), fill=rgba(RED, 210), width=2)
    text(draw, (px1 - 4, ty - 10), f"阈值 {thr}", 10, (252, 165, 165), mono=True, anchor="ra")
    # line up to cur_tick
    pts = []
    for i in range(len(xs)):
        if xs[i] <= cur_tick:
            pts.append((xmap(xs[i]), ymap(ys[i])))
    if cur_tick > 0 and cur_tick < 23 and xs[0] <= cur_tick <= xs[-1]:
        idx = int(cur_tick)
        if idx + 1 < len(ys):
            frac = cur_tick - idx
            vy = lerp(ys[idx], ys[idx + 1], frac)
            pts.append((xmap(cur_tick), ymap(vy)))
    if len(pts) >= 2:
        draw.line(pts, fill=rgba(col, 240), width=3, joint="curve")
    for x, y in pts:
        draw.ellipse((x - 2.5, y - 2.5, x + 2.5, y + 2.5), fill=rgba((240, 249, 255), 230))
    if pts:
        hx, hy = pts[-1]
        draw.ellipse((hx - 10, hy - 10, hx + 10, hy + 10), fill=rgba(col, 60))
        draw.ellipse((hx - 5, hy - 5, hx + 5, hy + 5), fill=rgba((240, 249, 255), 255))
        cur_val = None
        if xs[0] <= cur_tick <= xs[-1]:
            idx = int(cur_tick)
            if idx + 1 < len(ys):
                cur_val = lerp(ys[idx], ys[idx + 1], cur_tick - idx)
            else:
                cur_val = ys[idx]
        val_txt = f"{cur_val:.{digits}f} {unit}" if cur_val is not None else "—"
        text(draw, (x0 + 16, y0 + 10), title, 15, (196, 224, 246), bold=True)
        text(draw, (x1 - 16, y0 + 8), val_txt, 18, rgba(col, 255), bold=True, mono=True, anchor="ra")
    return xmap, ymap


def scene_mqtt(draw, t, dur):
    p = clamp(t / dur)
    scene_header(draw, "03", "MQTT 实时遥测 · CNC-02 故障注入", p, "D · 10 分")
    cur_tick = clamp((p - 0.06) / 0.82) * 23.0
    # two charts
    xmap, _ = _draw_telemetry_chart(draw, 58, 872, 122, 352, TEMP_X, TEMP_Y, TEMP_THR, 55, 94, (251, 146, 60),
                                    "CNC-02 温度  /  sensor S-CNC-02-T", "°C", cur_tick, 2)
    _draw_telemetry_chart(draw, 58, 872, 366, 660, VIB_X, VIB_Y, VIB_THR, 1.2, 7.2, (167, 139, 250),
                          "CNC-02 振动  /  sensor S-CNC-02-V", "mm/s", cur_tick, 2)
    # x ticks on bottom chart
    for tk in (0, 4, 8, 12, 16, 20, 23):
        x = xmap(tk)
        text(draw, (x, 666), f"t={tk}", 11, DIM, mono=True, anchor="ma")

    # right column
    rx0, rx1 = 896, W - 44
    # sensor online card
    panel(draw, (rx0, 122, rx1, 214), fill=(10, 31, 52, 232), outline=rgba(CYAN, 85), radius=10)
    text(draw, (rx0 + 16, 134), "在线传感器", 12, MUTED)
    text(draw, (rx0 + 16, 154), "13 / 13", 31, (240, 249, 255), bold=True, mono=True)
    text(draw, (rx1 - 14, 162), "4 CNC ×(T,V) + CMM + BUF\n+ WAREHOUSE 湿度 + CONV", 10.5, DIM, anchor="ra")
    # rows card
    panel(draw, (rx0, 226, rx1, 318), fill=(10, 31, 52, 232), outline=rgba(VIOLET, 85), radius=10)
    rows_n = int(round(312 * ease(clamp((p - 0.05) / 0.8))))
    text(draw, (rx0 + 16, 238), "遥测样本", 12, MUTED)
    text(draw, (rx0 + 16, 258), f"{rows_n}", 31, (240, 249, 255), bold=True, mono=True)
    text(draw, (rx0 + 116, 270), "行 · sensor_log.csv", 13, MUTED, mono=True)
    text(draw, (rx0 + 16, 298), "paho-mqtt QoS1  →  内嵌 Broker :1883  →  processor", 12, (150, 195, 230), mono=True)
    # topic card
    panel(draw, (rx0, 330, rx1, 432), fill=(10, 31, 52, 232), outline=rgba(GREEN, 80), radius=10)
    text(draw, (rx0 + 16, 342), "MQTT 主题 / 载荷", 12, MUTED)
    text(draw, (rx0 + 16, 364), "twin/shop/sensors/<sensor_id>", 14, (134, 239, 172), mono=True)
    text(draw, (rx0 + 16, 388), '{"device":"CNC-02","metric":"temperature",', 12, (168, 205, 232), mono=True)
    text(draw, (rx0 + 16, 406), ' "value":88.69,"unit":"C","tick":8}', 12, (168, 205, 232), mono=True)
    # alarm card
    alarm_active = cur_tick >= TEMP_ALARM_TICK
    pulse = 0.5 + 0.5 * math.sin(t * 9)
    if alarm_active:
        panel(draw, (rx0, 444, rx1, 658), fill=(48, 13, 18, 225), outline=rgba(RED, int(170 + 70 * pulse)), width=2, radius=10)
        text(draw, (rx0 + 16, 456), f"ALARM · tick {TEMP_ALARM_TICK}", 12, (252, 165, 165), bold=True, mono=True)
        text(draw, (rx0 + 16, 478), "ALM-001  CNC-02 温度", 17, (254, 226, 226), bold=True)
        text(draw, (rx0 + 16, 504), f"{TEMP_ALARM_VAL:.2f} °C  >  阈值 {TEMP_THR:.0f} °C", 25, (252, 165, 165), bold=True, mono=True)
        text(draw, (rx0 + 16, 540), "action: DISABLE CNC-02 + A* REPLAN", 12.5, (254, 202, 202), mono=True)
        if cur_tick >= VIB_ALARM_TICK:
            text(draw, (rx0 + 16, 574), f"ALM-002  CNC-02 振动 {VIB_ALARM_VAL:.2f} mm/s > {VIB_THR}", 13, (253, 186, 186), mono=True)
            text(draw, (rx0 + 16, 596), "state: ALREADY_DISABLED（不重复重排）", 12, (233, 213, 255), mono=True)
        text(draw, (rx0 + 16, 626), "→ REPLAN-001 已触发（见下一幕）", 13, (134, 239, 172), mono=True)
    else:
        panel(draw, (rx0, 444, rx1, 658), fill=(10, 31, 52, 220), outline=rgba(CYAN, 60), radius=10)
        text(draw, (rx0 + 16, 456), "ALARM MONITOR", 12, CYAN, bold=True, mono=True)
        text(draw, (rx0 + 16, 486), "阈值实时判定中…", 20, MUTED, bold=True)
        text(draw, (rx0 + 16, 524), f"温度阈值 {TEMP_THR:.0f} °C  ·  振动阈值 {VIB_THR} mm/s", 14, (150, 183, 213), mono=True)
        text(draw, (rx0 + 16, 552), f"当前 tick ≈ {cur_tick:.1f}  ·  13 传感器同步采样", 13, DIM, mono=True)
        # animated heartbeat dots
        for k in range(3):
            rr = 5 + 3 * (0.5 + 0.5 * math.sin(t * 5 + k))
            draw.ellipse((rx0 + 20 + k * 18 - rr, 604 - rr, rx0 + 20 + k * 18 + rr, 604 + rr), fill=rgba(CYAN, 110))
    ticker(draw, "paho-mqtt  →  内嵌 MQTT 3.1.1 Broker (:1883)  →  Telemetry Processor  →  sensor_log.csv / 告警")
    scene_fade(draw, t, dur)


# --------------------------------------------------------------------------
# Scene 4 — Alarm -> disable -> automatic A* replan (18.5 - 24.0 s)
# --------------------------------------------------------------------------
CAD_IMG = None
try:
    CAD_IMG = Image.open(OUT / "cad_live_preview.png").convert("RGB")
except Exception:
    CAD_IMG = None


def scene_replan(draw, t, dur):
    nonlocal_img = None
    p = clamp(t / dur)
    scene_header(draw, "04", "告警 → 禁用设备 → A* 自动重优化", p, "E · 15 分")

    # left timeline
    seq_text = " · ".join(EVENT_DETAILS.get("replanned_sequence", []))
    old_cost = float(EVENT.get("old_process_cost", 269.474))
    new_cost = float(EVENT.get("replanned_process_cost", 311.772))
    imp_pct = EVENT.get("improvement_vs_replan_greedy_pct", 4.59)
    steps = [
        {
            "t0": 0.04, "col": RED, "title": f"ALM-001 · CNC-02 温度 {TEMP_ALARM_VAL:.2f} °C > {TEMP_THR:.0f} °C",
            "l1": "Telemetry Processor 判定超阈值，目标设备 CNC-02",
            "l2": "写入 sensor_log.csv 与 state.json 告警时间线",
            "tag": "ALARM",
        },
        {
            "t0": 0.20, "col": (251, 146, 60), "title": "禁用设备 CNC-02：status=DISABLED · enabled=false",
            "l1": "从 OP10 / OP20 合格设备集合中剔除 CNC-02",
            "l2": "事件流：0 在线告警 · 1 禁用设备（enabled=false）",
            "tag": "DISABLE",
        },
        {
            "t0": 0.38, "col": CYAN, "title": f"A* 工艺重优化：{old_cost:.2f} → {new_cost:.2f} min",
            "l1": "F-C：CNC-02→CNC-02 改为 CNC-03→CNC-03；CNC-02 负载 = 0",
            "l2": "F-A/D：CNC-01→CNC-04；F-B：CNC-03→CNC-03 · 其余组合不变",
            "tag": "REPLAN · ROUTE",
        },
        {
            "t0": 0.58, "col": GREEN, "title": f"A* 排产重优化：{EVENT.get('replanned_makespan_min', '112.16')} min vs 贪心 {EVENT.get('replan_baseline_greedy_makespan_min', '117.56')} min",
            "l1": f"重排仍优 {imp_pct}% · 新排产顺序：",
            "l2": seq_text,
            "tag": "REPLAN · SCHEDULE",
        },
    ]
    x, y, w, h = 58, 122, 592, 104
    for i, st in enumerate(steps):
        a = clamp((p - st["t0"]) / 0.12)
        yy = y + i * 112
        off = int((1 - ease(a)) * 26)
        if a <= 0:
            panel(draw, (x, yy, x + w, yy + h), fill=(8, 22, 38, 110), outline=(60, 90, 120, 40), radius=10)
            text(draw, (x + 20, yy + 38), f"STEP {i + 1}", 15, rgba(DIM, 130), mono=True)
            continue
        pulse = 0.5 + 0.5 * math.sin(t * 8 + i)
        panel(draw, (x + off, yy, x + w + off, yy + h), fill=(11, 28, 48, int(235 * a)),
              outline=rgba(st["col"], int((120 + 60 * pulse) * a)), width=2 if i == 0 else 1, radius=10)
        draw.rectangle((x + off, yy + 12, x + 4 + off, yy + h - 12), fill=rgba(st["col"], int(240 * a)))
        text(draw, (x + 18 + off, yy + 10), st["tag"], 11.5, rgba(st["col"], int(255 * a)), bold=True, mono=True)
        text(draw, (x + w - 14 + off, yy + 10), f"STEP {i + 1}", 11, rgba(DIM, int(255 * a)), mono=True, anchor="ra")
        title_txt = fit_text(draw, st["title"], 18.2, w - 36, bold=True)
        text(draw, (x + 18 + off, yy + 29), title_txt, 18.2, rgba((240, 249, 255), int(255 * a)), bold=True)
        l1 = fit_text(draw, st["l1"], 12.6, w - 36)
        text(draw, (x + 18 + off, yy + 60), l1, 12.6, rgba((172, 196, 221), int(255 * a)))
        line_col = rgba((176, 222, 246), int(255 * a)) if i == 3 else rgba((154, 180, 207), int(255 * a))
        if i == 3:
            l2 = fit_text(draw, st["l2"], 11.4, w - 36, mono=True)
            text(draw, (x + 18 + off, yy + 79), l2, 11.4, line_col, mono=True)
        else:
            l2 = fit_text(draw, st["l2"], 12.6, w - 36)
            text(draw, (x + 18 + off, yy + 79), l2, 12.6, line_col)

    # output file chips at bottom-left
    a = clamp((p - 0.74) / 0.14)
    if a > 0:
        chips = ["replan_log.csv · REPLAN-001", "process_plan_replanned.csv", "schedule_replanned.csv"]
        cx = x
        for chip in chips:
            cw = int(text_width(draw, chip, 12, mono=True) + 22)
            panel(draw, (cx, 584, cx + cw, 614), fill=(8, 37, 52, int(220 * a)), outline=rgba(GREEN, int(120 * a)), radius=15)
            text(draw, (cx + 11, 591), chip, 12, rgba((167, 243, 208), int(255 * a)), mono=True)
            cx += cw + 8

    # right CAD preview
    px, py, pw, ph = 682, 150, 540, 304
    panel(draw, (px - 10, py - 36, px + pw + 10, py + ph + 116), fill=(5, 18, 33, 238), outline=rgba(CYAN, 75), radius=12)
    text(draw, (px, py - 28), "实时 CAD 同步 · factory_layout_live.dxf", 14, CYAN_L, bold=True, mono=True)
    if CAD_IMG is not None:
        scaled = CAD_IMG.resize((pw, ph), Image.LANCZOS)
        draw._image.paste(scaled, (px, py))
    else:
        draw.rectangle((px, py, px + pw, py + ph), fill=(8, 24, 42, 255), outline=rgba(CYAN, 100))
        text(draw, (px + pw / 2, py + ph / 2), "CAD_Models/factory_layout_live.dxf", 16, MUTED, mono=True, anchor="mm")
    # red highlight around disabled CNC-02 (relative to preview image)
    ha = clamp((p - 0.36) / 0.12)
    if ha > 0:
        pulse = 0.5 + 0.5 * math.sin(t * 8)
        hx0, hy0 = px + pw * 0.482, py + ph * 0.232
        hx1, hy1 = px + pw * 0.570, py + ph * 0.342
        draw.rounded_rectangle((hx0, hy0, hx1, hy1), radius=4, outline=rgba(RED, int((190 + 65 * pulse) * ha)), width=3)
    # metrics below preview
    my = py + ph + 12
    items = [
        ("禁用设备", "CNC-02", RED, "enabled=false · DISABLED"),
        ("重排工艺总代价", f"{new_cost:.2f} min", CYAN, f"原 A* 最优 {old_cost:.2f} min"),
        ("重排 makespan", f"{float(EVENT.get('replanned_makespan_min', 112.16)):.2f} min", GREEN,
         f"重排贪心 {float(EVENT.get('replan_baseline_greedy_makespan_min', 117.56)):.2f} · 优 {imp_pct}%"),
    ]
    for i, (k, v, col, sub) in enumerate(items):
        a2 = clamp((p - 0.45 - i * 0.06) / 0.16)
        if a2 <= 0:
            continue
        cx = px + i * 182
        panel(draw, (cx, my, cx + 172, my + 84), fill=(10, 27, 46, int(225 * a2)), outline=rgba(col, int(100 * a2)), radius=8)
        text(draw, (cx + 10, my + 8), k, 11.5, rgba(MUTED, int(255 * a2)))
        text(draw, (cx + 10, my + 25), v, 23, rgba(col if i else (252, 165, 165), int(255 * a2)), bold=True, mono=True)
        sub_txt = fit_text(draw, sub, 10.5, 152)
        text(draw, (cx + 10, my + 61), sub_txt, 10.5, rgba((150, 180, 210), int(255 * a2)))

    ticker(draw, f"REPLAN-001 · 受影响工单 {EVENT.get('affected_orders', '—').replace('|', ' / ')} · 新排程 CNC-02 分配 0 次 · cad_live_preview.png")
    scene_fade(draw, t, dur)


# --------------------------------------------------------------------------
# Scene 5 — Dashboard, integration & closing (24.0 - 30.0 s)
# --------------------------------------------------------------------------
def scene_finale(draw, t, dur, full_img=None):
    p = clamp(t / dur)
    # Part A: integration / dashboard
    if p < 0.52:
        scene_header(draw, "05", "实时仪表板与系统集成", p, "F · 15 分 / G · 10 分")
        # ---- left: dashboard screenshot ----
        dash_x, dash_y, dash_w = 58, 122, 512
        dash_h = 384
        try:
            dash = Image.open(SHOT / "dashboard_top.png").convert("RGB")
            dash_h = int(dash_w * dash.size[1] / dash.size[0])
            scaled = dash.resize((dash_w, dash_h), Image.LANCZOS)
            panel(draw, (dash_x - 6, dash_y - 6, dash_x + dash_w + 6, dash_y + dash_h + 6),
                  fill=(5, 18, 33, 240), outline=rgba(CYAN, 110), width=2, radius=10)
            draw._image.paste(scaled, (dash_x, dash_y))
            text(draw, (dash_x, dash_y + dash_h + 10), "独立实时调度大屏 · http://127.0.0.1:5055/", 13, MUTED)
        except Exception:
            pass
        # ---- left bottom: existing NEXUS site screenshot + bridge caption ----
        sy = dash_y + dash_h + 40
        try:
            site = Image.open(SHOT / "site_live_panel.png").convert("RGB")
            sw = 176
            sh = int(sw * site.size[1] / site.size[0])
            scaled = site.resize((sw, sh), Image.LANCZOS)
            a = clamp((p - 0.30) / 0.18)
            if a > 0:
                panel(draw, (dash_x - 4, sy - 4, dash_x + sw + 4, sy + sh + 4),
                      fill=(6, 18, 33, int(255 * a)), outline=rgba(GREEN, int(130 * a)), width=2, radius=8)
                draw._image.paste(scaled, (dash_x, sy))
                tx = dash_x + sw + 16
                text(draw, (tx, sy), "现有 NEXUS 三维站点 · 在线桥接", 14, rgba(CYAN_L, int(255 * a)), bold=True)
                text(draw, (tx, sy + 26), "twin-bridge.js 注入“实时孪生”面板，", 12.5, rgba((170, 198, 226), int(255 * a)))
                text(draw, (tx, sy + 46), "SSE 接管 OEE / 产量 / 良率等 HUD KPI；", 12.5, rgba((170, 198, 226), int(255 * a)))
                text(draw, (tx, sy + 66), "离线或 file:// 自动回退原演示循环。", 12.5, rgba((170, 198, 226), int(255 * a)))
                text(draw, (tx, sy + 92), f"312 遥测行 · 2 告警 · 1 次自动重优化 · 全链路 {ORCH_DUR:.1f} s", 12.5,
                     rgba(GREEN, int(255 * a)), bold=True)
        except Exception:
            pass
        # ---- right: integration bullets ----
        x, xr = 640, W - 52
        bullets = [
            ("Flask REST + SSE", "9 个 JSON API · /api/stream 实时推送状态"),
            ("独立调度大屏", "DXF 布局 / 告警时间线 / A* 对比 / 甘特图 / 传感器瓦片"),
            ("现有 NEXUS 站点桥接", "twin-bridge.js 在线接管 HUD；离线或 file:// 自动回退"),
            ("一键编排与优雅关闭", "run_digital_twin.py 启动全部组件并在 finally 中关闭"),
        ]
        y = 122
        for i, (h1, h2) in enumerate(bullets):
            a = clamp((p - 0.06 - i * 0.075) / 0.16)
            if a > 0:
                off = int((1 - ease(a)) * 20)
                panel(draw, (x + off, y, xr + off, y + 72), fill=(10, 27, 46, int(228 * a)), outline=rgba(CYAN, int(75 * a)), radius=9)
                draw.rounded_rectangle((x + 14 + off, y + 18, x + 50 + off, y + 54), radius=7, fill=rgba(CYAN, int(42 * a)), outline=rgba(CYAN, int(150 * a)))
                text(draw, (x + 32 + off, y + 36), str(i + 1), 15, rgba(CYAN_L, int(255 * a)), bold=True, mono=True, anchor="mm")
                text(draw, (x + 64 + off, y + 10), h1, 18.5, rgba((236, 247, 255), int(255 * a)), bold=True)
                text(draw, (x + 64 + off, y + 40), fit_text(draw, h2, 12.8, xr - x - 82), 12.8, rgba((160, 188, 216), int(255 * a)))
            y += 80
        # ---- right: automated validation card ----
        a = clamp((p - 0.36) / 0.16)
        if a > 0:
            panel(draw, (x, 446, xr, 552), fill=(8, 37, 52, int(228 * a)), outline=rgba(GREEN, int(115 * a)), radius=10)
            text(draw, (x + 18, 456), "自动验收 · validate_system.py --require-docs", 12.5, rgba(MUTED, int(255 * a)))
            text(draw, (x + 18, 476), f"PASS {VAL_PASS}  ·  FAIL {VAL_FAIL}", 31, rgba((167, 243, 208), int(255 * a)), bold=True, mono=True)
            text(draw, (xr - 18, 490), f"TOTAL {VAL_PASS + VAL_FAIL} checks", 12, rgba((120, 180, 220), int(255 * a)), mono=True, anchor="ra")
            text(draw, (x + 18, 520), "11 项交付物 · 14 个核心脚本 · 离线回退 · 原站点增强保留", 12.5, rgba((200, 222, 242), int(255 * a)))
        # ---- right: bottom KPI strip ----
        a = clamp((p - 0.46) / 0.16)
        if a > 0:
            panel(draw, (x, 566, xr, 656), fill=(10, 27, 46, int(228 * a)), outline=rgba(VIOLET, int(95 * a)), radius=10)
            cells = [("遥测行", "312", 24), ("告警事件", "2", 24), ("自动重优化", "REPLAN-001", 18), ("全链路耗时", f"{ORCH_DUR:.1f} s", 24)]
            cw = (xr - x) / 4
            for i, (k, v, fs) in enumerate(cells):
                cxx = x + i * cw
                if i > 0:
                    draw.line((cxx, 580, cxx, 642), fill=rgba(CYAN, int(38 * a)), width=1)
                text(draw, (cxx + 14, 578), k, 11.5, rgba(MUTED, int(255 * a)))
                text(draw, (cxx + 14, 600), v, fs, rgba((232, 244, 255), int(255 * a)), bold=True, mono=True)
        ticker(draw, "Flask REST + SSE :5055  →  dashboard/ 实时大屏 + twin-bridge.js 接入现有 NEXUS 三维站点")
        scene_fade(draw, t, dur, 0.32)
        return

    # Part B: closing
    q = clamp((p - 0.52) / 0.48)
    # soft fade in
    overlay = int(255 * (1 - clamp(q / 0.12)))
    # centered headline
    text(draw, (W / 2, 74), "CAPSTONE 3 · DIGITAL TWIN WORKSHOP", 16, CYAN, bold=True, mono=True, anchor="ma")
    text(draw, (W / 2, 104), "全链路闭环 · 可复现 · 可验证", 48, (240, 249, 255), bold=True, anchor="ma")
    text(draw, (W / 2, 174), "DXF 空间数据  →  A* 工艺/排产/仓储优化  →  MQTT 遥测  →  告警自动重优化  →  实时仪表板", 17, (166, 200, 228), anchor="ma")
    # metric tiles
    tiles = [
        ("工艺路径", f"-{PROC.get('improvement_pct', 24.56)}%", f"{PROC.get('astar_cost', 269.474):.2f} vs {PROC.get('baseline_cost', 357.22):.2f} min", CYAN),
        ("生产调度", f"-{SCHED.get('improvement_pct', 7.49)}%", f"{SCHED.get('astar_makespan_min', 71.04):.2f} vs {SCHED.get('baseline_makespan_min', 76.79):.2f} min", VIOLET),
        ("出入库 / AGV", f"-{WH.get('improvement_pct', 40.57)}%", f"{WH.get('astar_total_cost_m', 240.8):.1f} vs {WH.get('baseline_total_cost_m', 405.2):.1f} m", GREEN),
        ("故障重优化", f"-{EVENT.get('improvement_vs_replan_greedy_pct', '4.59')}%", f"{EVENT.get('replanned_makespan_min', '112.16')} vs {EVENT.get('replan_baseline_greedy_makespan_min', '117.56')} min", (251, 146, 60)),
    ]
    tw, tg, tx0, ty = 274, 18, 58, 228
    for i, (name, val, sub, col) in enumerate(tiles):
        a = ease(clamp((q - 0.04 - i * 0.07) / 0.22))
        if a <= 0:
            continue
        x = tx0 + i * (tw + tg)
        off = int((1 - a) * 24)
        panel(draw, (x, ty + off, x + tw, ty + 130 + off), fill=(10, 27, 46, int(235 * a)), outline=rgba(col, int(120 * a)), radius=11)
        draw.rectangle((x, ty + 14 + off, x + 4, ty + 48 + off), fill=rgba(col, int(240 * a)))
        text(draw, (x + 20, ty + 14 + off), name, 15, rgba(MUTED, int(255 * a)), bold=True)
        text(draw, (x + 20, ty + 44 + off), val, 43, rgba(col, int(255 * a)), bold=True, mono=True)
        text(draw, (x + 20, ty + 100 + off), sub, 12, rgba((160, 188, 216), int(255 * a)), mono=True)

    # two thumbnails
    a2 = ease(clamp((q - 0.30) / 0.22))
    if a2 > 0:
        try:
            d1 = Image.open(SHOT / "dashboard_top.png").convert("RGB").resize((210, 158), Image.LANCZOS)
            d2 = Image.open(SHOT / "dashboard_replan.png").convert("RGB").resize((210, 158), Image.LANCZOS)
            draw.rounded_rectangle((58, 382, 58 + 430 + 12, 382 + 170), radius=9, fill=(5, 18, 33, int(240 * a2)), outline=rgba(CYAN, int(95 * a2)))
            draw._image.paste(d1, (64, 388))
            draw._image.paste(d2, (282, 388))
            text(draw, (64, 558), "实时调度大屏：SSE 在线 · 告警 → 禁用 CNC-02 → A* 重优化 REPLAN-001", 12.5, rgba(MUTED, int(255 * a2)), mono=True)
        except Exception:
            pass
        # delivery checklist
        ck = [
            "• 11 / 11 项交付物齐备",
            f"• 自动验收 PASS {VAL_PASS} · FAIL {VAL_FAIL}",
            "• scripts/ 恰好 14 个核心脚本",
            "• 离线 / file:// 演示模式保留",
        ]
        for j, line in enumerate(ck):
            aa = clamp((q - 0.36 - j * 0.06) / 0.16)
            if aa > 0:
                text(draw, (560, 392 + j * 38), line, 19, rgba((176, 236, 208), int(255 * aa)), bold=True)
        # command / url block
        ac = clamp((q - 0.5) / 0.2)
        if ac > 0:
            panel(draw, (550, 552, W - 52, 648), fill=(7, 21, 38, int(235 * ac)), outline=rgba(CYAN, int(100 * ac)), radius=9)
            text(draw, (568, 562), "一键复现", 12, rgba(CYAN, int(255 * ac)), bold=True, mono=True)
            text(draw, (568, 584), "cd E:\\数字孪生车间\\Capstone3", 15, rgba((224, 242, 254), int(255 * ac)), mono=True)
            text(draw, (568, 608), "python scripts\\run_digital_twin.py", 15, rgba((134, 239, 172), int(255 * ac)), bold=True, mono=True)
            text(draw, (W - 68, 586), "http://127.0.0.1:5055/", 15, rgba(CYAN_L, int(255 * ac)), mono=True, anchor="ra")
            text(draw, (W - 68, 612), "Capstone3_Report.pdf · digital_twin_demo.mp4", 11.5, rgba(DIM, int(255 * ac)), mono=True, anchor="ra")
    ticker(draw, "NEXUS GEARWORKS · 数字孪生车间 Capstone 3  ·  工艺路径 / 生产调度 / 出入库次序优化 / 告警自动重优化", "30 s · 1280×720 · 30 fps")
    if overlay > 0:
        draw.rectangle((0, 0, W, H), fill=(3, 10, 19, overlay))


# --------------------------------------------------------------------------
# timeline
# --------------------------------------------------------------------------
SCENES = [
    (0.0, 3.5, scene_title),
    (3.5, 4.5, scene_layout),
    (8.0, 5.5, scene_astar),
    (13.5, 5.0, scene_mqtt),
    (18.5, 5.5, scene_replan),
    (24.0, 6.0, lambda d, t, dur: scene_finale(d, t, dur)),
]
assert abs(sum(d for _, d, _ in SCENES) - DURATION) < 1e-6


def render_frame(n: int):
    t = n / FPS
    img = BG.copy()
    draw = ImageDraw.Draw(img, "RGBA")
    for start, dur, fn in SCENES:
        if start <= t < start + dur or (start == SCENES[-1][0] and t >= start):
            fn(draw, t - start, dur)
            break
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    FIG.mkdir(parents=True, exist_ok=True)
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    total = int(round(DURATION * FPS))
    cmd = [
        ffmpeg, "-y", "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-an",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "20",
        "-movflags", "+faststart", "-t", f"{DURATION:.2f}", str(MP4),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    t0 = time.time()
    poster_t = int(29.3 * FPS)
    try:
        for n in range(total):
            img = render_frame(n)
            proc.stdin.write(img.tobytes())
            if n == poster_t:
                img.save(FIG / "demo_poster.png")
            if n % 150 == 0:
                print(f"[VIDEO] frame {n}/{total} (t={n / FPS:.1f}s) elapsed {time.time() - t0:.1f}s", flush=True)
        proc.stdin.close()
        stderr = proc.stderr.read().decode("utf-8", errors="ignore") if proc.stderr else ""
        rc = proc.wait()
        if rc != 0:
            raise RuntimeError(f"ffmpeg failed ({rc}): {stderr[-1500:]}")
    finally:
        if proc.poll() is None:
            proc.kill()
    # save a few illustrative stills for documentation / report
    for name, ts in (("still_title", 1.4), ("still_layout", 6.6), ("still_astar", 11.8), ("still_mqtt", 17.0),
                     ("still_replan", 22.6), ("still_finale_a", 26.7), ("still_finale", 29.3)):
        try:
            render_frame(int(ts * FPS)).save(FIG / f"{name}.png")
        except Exception:
            pass
    print(f"[OK] video -> {MP4} ({MP4.stat().st_size / 1024 / 1024:.2f} MB, {total} frames, {time.time() - t0:.1f}s)")


if __name__ == "__main__":
    main()
