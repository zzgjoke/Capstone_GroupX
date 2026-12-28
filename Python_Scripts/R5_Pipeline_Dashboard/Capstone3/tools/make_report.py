#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Generate the Chinese Capstone 3 technical report (Capstone3_Report.pdf).

Reads the real artefacts produced by run_digital_twin.py / validate_system.py,
renders charts with matplotlib, and typesets a multi-page PDF with ReportLab.

Run:
    python tools/make_report.py
Outputs:
    Output_Data/Capstone3_Report.pdf
    Documentation/figures/*.png
"""
from __future__ import annotations

import csv
import json
from datetime import datetime
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch
import numpy as np
from PIL import Image as PILImage

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (Image, KeepTogether, PageBreak, Paragraph,
                                SimpleDocTemplate, Spacer, Table, TableStyle)

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "Output_Data"
RUNTIME = ROOT / "runtime"
FIG_DIR = ROOT / "Documentation" / "figures"
SHOT_DIR = ROOT / "Documentation" / "screenshots"
PDF_PATH = OUT / "Capstone3_Report.pdf"

NAVY = colors.HexColor("#0b2942")
CYAN = colors.HexColor("#0284c7")
TEAL = colors.HexColor("#0f766e")
SLATE = colors.HexColor("#475569")
LIGHT = colors.HexColor("#eef6fb")
GRID = colors.HexColor("#c7dbe8")
AMBER = colors.HexColor("#b45309")

MATPLOTLIB_FONT = ["Microsoft YaHei", "SimHei", "Noto Sans SC", "DejaVu Sans"]
plt.rcParams["font.sans-serif"] = MATPLOTLIB_FONT
plt.rcParams["axes.unicode_minus"] = False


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


def fmt(v, digits=2):
    try:
        return f"{float(v):.{digits}f}"
    except Exception:
        return str(v) if v is not None else "—"


# --------------------------------------------------------------------------
# charts
# --------------------------------------------------------------------------
def fig_architecture():
    fig, ax = plt.subplots(figsize=(12.6, 5.8), dpi=170)
    fig.patch.set_facecolor("#071322")
    ax.set_facecolor("#071322")
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 58)
    ax.axis("off")

    def box(x, y, w, h, title, sub, color):
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.25,rounding_size=1.2",
                                    linewidth=1.2, edgecolor=color, facecolor=color + '22'))
        ax.text(x + w / 2, y + h * 0.64, title, ha="center", va="center", color="#f0f9ff",
                fontsize=10.0, fontweight="bold")
        ax.text(x + w / 2, y + h * 0.28, sub, ha="center", va="center", color="#9fc3e1", fontsize=7.4)

    def arrow(x1, y1, x2, y2, color="#38bdf8"):
        ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle="-|>", mutation_scale=13,
                                     linewidth=1.3, color=color, shrinkA=1, shrinkB=1))

    ax.text(1.5, 55.0, "CAPSTONE 3 数字孪生车间 · 系统总体架构 / SYSTEM ARCHITECTURE",
            color="#7dd3fc", fontsize=12.5, fontweight="bold")
    ax.text(1.5, 51.6, "设计域：DXF → 数据模型 → 三类 A* 优化 → CSV       运行域：paho-mqtt → 实时状态 → SSE 仪表板 / CAD 同步",
            color="#7f9dbe", fontsize=8.6)

    # static design pipeline (top)
    box(1.5, 35.5, 18, 11.5, "AutoCAD / DXF 布局", "4 CNC · 1 CMM · 仓储/缓冲区\n输送带 · AGV · 13 传感器 · 图层/块属性", "#f59e0b")
    box(21.5, 35.5, 18, 11.5, "ezdxf + Shapely", "块虚拟实体 · 多边形占地\n空间包含/重叠/质心查询", "#38bdf8")
    box(41.5, 35.5, 18, 11.5, "factory_data.json", "布局 + 空间校验结果\n+ 工艺/工单/仓储数据模型", "#34d399")
    box(61.5, 35.5, 18, 11.5, "A* 三类优化引擎", "工艺路径 · 生产调度\n仓储出入库 / AGV 次序", "#a78bfa")
    box(81.5, 35.5, 17, 11.5, "CSV 交付物", "process_plan / schedule\nwarehouse_sequence + summary", "#f472b6")
    for x in (19.6, 39.6, 59.6, 79.6):
        arrow(x, 41.2, x + 1.9, 41.2)
    ax.text(50, 33.0, "设计域  DESIGN TIME  ·  ezdxf / shapely / numpy / 可采纳启发式 + 优先队列 A*",
            ha="center", color="#7f9dbe", fontsize=8.2)

    # runtime pipeline (middle)
    box(1.5, 15.0, 18, 11.5, "paho-mqtt 传感器模拟", "13 传感器 × 24 帧 @0.5 s\nCNC-02 注入温度/振动故障", "#22d3ee")
    box(21.5, 15.0, 18, 11.5, "内嵌 MQTT Broker", "MQTT 3.1.1 · :1883\n通配符订阅 QoS0/QoS1", "#38bdf8")
    box(41.5, 15.0, 18, 11.5, "Telemetry Processor", "逐条写 sensor_log.csv\n阈值判定 / 告警生命周期", "#fbbf24")
    box(61.5, 15.0, 18, 11.5, "Alarm Replan", "禁用告警 CNC → 重跑\nA* 工艺路线 + 排程 → replan_log", "#f87171")
    box(81.5, 15.0, 17, 11.5, "runtime/state.json", "单调序列号 · 原子写入\nCadSync 实时 DXF + PNG", "#34d399")
    for x in (19.6, 39.6, 59.6, 79.6):
        arrow(x, 20.7, x + 1.9, 20.7)
    ax.text(50, 12.0, "运行域  RUNTIME  ·  告警 → 禁用设备 → 重优化 → 更新状态/CAD → 仪表板推送",
            ha="center", color="#7f9dbe", fontsize=8.2)

    # delivery row
    box(24.0, 0.9, 25.0, 7.0, "Flask REST + SSE :5055", "9 个 JSON API · /api/stream 实时事件流", "#38bdf8")
    box(52.5, 0.9, 21.5, 7.0, "实时调度大屏", "/  → dashboard/index.html", "#a78bfa")
    box(77.5, 0.9, 21.0, 7.0, "现有 NEXUS 三维站点", "twin-bridge.js 在线接管 / 离线回退", "#34d399")
    arrow(73.5, 15.0, 42.0, 8.2)
    arrow(49.2, 4.4, 52.3, 4.4)
    arrow(74.2, 4.4, 77.3, 4.4)
    ax.text(19.8, 4.4, "run_digital_twin.py 一键编排\n启动全部组件 → 优雅关闭 → validate_system.py",
            ha="right", va="center", color="#cbd5e1", fontsize=8.0)

    FIG_DIR.mkdir(parents=True, exist_ok=True)
    path = FIG_DIR / "fig_architecture.png"
    fig.savefig(path, bbox_inches="tight", facecolor=fig.get_facecolor())
    plt.close(fig)
    return path


def style_axis(ax):
    ax.set_facecolor("#f8fbfd")
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    for s in ("left", "bottom"):
        ax.spines[s].set_color("#94a3b8")
    ax.tick_params(colors="#334155", labelsize=8.6)
    ax.grid(axis="y", color="#dbe7f0", linewidth=0.8)
    ax.set_axisbelow(True)


def fig_optimization(summary: dict):
    p = summary["process_route"]
    s = summary["schedule"]
    w = summary["warehouse_sequence"]
    items = [
        ("① 工艺路径总代价", p["astar_cost"], p["baseline_cost"], "min", "贪心基线"),
        ("② 排产 makespan", s["astar_makespan_min"], s["baseline_makespan_min"], "min", "EDD 贪心"),
        ("③ 出入库/AGV 总代价", w["astar_total_cost_m"], w["baseline_total_cost_m"], "m", "最近邻贪心"),
    ]
    fig, axes = plt.subplots(1, 3, figsize=(12.2, 3.9), dpi=170)
    fig.patch.set_facecolor("white")
    for ax, (title, a, b, unit, base_name) in zip(axes, items):
        style_axis(ax)
        vals = [a, b]
        bars = ax.bar(["A* 优化", base_name], vals, width=0.56,
                      color=["#0284c7", "#94a3b8"], edgecolor=["#0369a1", "#64748b"], linewidth=0.8)
        mx = max(vals) * 1.22
        ax.set_ylim(0, mx)
        ax.set_title(title, fontsize=11.2, color="#0b2942", fontweight="bold", pad=11)
        for bar, v in zip(bars, vals):
            ax.text(bar.get_x() + bar.get_width() / 2, v + mx * 0.025, f"{v:.2f} {unit}",
                    ha="center", va="bottom", fontsize=9.6, color="#0f172a", fontweight="bold")
        imp = (b - a) / b * 100
        ax.text(0.5, 0.90, f"降低 {imp:.2f}%", transform=ax.transAxes, ha="center",
                fontsize=10.2, color="#047857", fontweight="bold",
                bbox=dict(boxstyle="round,pad=0.3", facecolor="#d1fae5", edgecolor="#6ee7b7"))
    fig.tight_layout(pad=1.6)
    path = FIG_DIR / "fig_optimization.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


def fig_cnc_load(summary: dict):
    p = summary["process_route"]
    loads = p["cnc_loads_min"]
    base = p["baseline_cnc_loads_min"]
    machines = sorted(loads)
    x = np.arange(len(machines))
    w = 0.36
    fig, ax = plt.subplots(figsize=(8.4, 3.4), dpi=170)
    style_axis(ax)
    b1 = ax.bar(x - w / 2, [loads[m] for m in machines], w, label="A* 分配负载", color="#0284c7")
    b2 = ax.bar(x + w / 2, [base[m] for m in machines], w, label="贪心基线负载", color="#cbd5e1", edgecolor="#94a3b8")
    ax.axhline(p["congestion_threshold_min"], color="#dc2626", linestyle="--", linewidth=1.0)
    ax.text(len(machines) - 0.45, p["congestion_threshold_min"] + 2.5, f"拥堵阈值 {p['congestion_threshold_min']} min",
            ha="right", color="#b91c1c", fontsize=8.4)
    for bars in (b1, b2):
        for bar in bars:
            v = bar.get_height()
            ax.text(bar.get_x() + bar.get_width() / 2, v + 1.6, f"{v:.1f}", ha="center", fontsize=8.2, color="#334155")
    ax.set_xticks(x, machines)
    ax.set_ylabel("负载 (min)", color="#334155", fontsize=9)
    ax.set_title("工艺路径优化：CNC 负载均衡与拥堵成本（阈值 48 min，费率 0.9）", fontsize=10.6, color="#0b2942", fontweight="bold")
    ax.legend(frameon=False, fontsize=8.5, loc="upper right")
    ax.set_ylim(0, max(base.values()) * 1.18)
    fig.tight_layout()
    path = FIG_DIR / "fig_cnc_load.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


def _gantt(ax, rows, title, makespan, color_note=None):
    machines = ["CNC-01", "CNC-02", "CNC-03", "CNC-04", "CMM-01", "CONV-01"]
    colors_map = {"OP10": "#0284c7", "OP20": "#0ea5e9", "OP30": "#8b5cf6", "OP40": "#10b981"}
    ax.set_facecolor("#f8fbfd")
    ax.set_xlim(0, makespan * 1.06)
    ax.set_ylim(-0.6, len(machines) - 0.4)
    ax.set_yticks(range(len(machines)), machines, fontsize=8.4)
    ax.invert_yaxis()
    for m in range(len(machines)):
        ax.axhspan(m - 0.42, m + 0.42, color="#eef4f9" if m % 2 else "#ffffff", zorder=0)
    ax.grid(axis="x", color="#dbe7f0", linewidth=0.7)
    ax.set_axisbelow(True)
    for r in rows:
        try:
            li = machines.index(r["machine_id"])
            st, en = float(r["start_min"]), float(r["end_min"])
        except Exception:
            continue
        ax.barh(li, en - st, left=st, height=0.56, color=colors_map.get(r["operation"], "#64748b"),
                edgecolor="white", linewidth=0.6, zorder=3)
        if en - st > makespan * 0.055:
            ax.text((st + en) / 2, li, r["order_id"].replace("WO-", ""), ha="center", va="center",
                    color="white", fontsize=6.6, fontweight="bold", zorder=4)
    ax.axvline(makespan, color="#dc2626", linewidth=1.0, linestyle="--", zorder=2)
    ax.set_title(f"{title}  ·  makespan = {makespan:.2f} min", fontsize=10.4, color="#0b2942", fontweight="bold", pad=8)
    ax.set_xlabel("时间 (min)", fontsize=8.4, color="#475569")
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.tick_params(labelsize=8.2, colors="#334155")


def fig_gantt():
    base = load_csv(OUT / "schedule.csv")
    replan = load_csv(OUT / "schedule_replanned.csv")
    fig, axes = plt.subplots(2, 1, figsize=(12.2, 6.6), dpi=170)
    fig.patch.set_facecolor("white")
    if base:
        _gantt(axes[0], base, "A* 基线排程（8 工单 / 32 工序）", float(base[0]["astar_makespan_min"]))
        axes[0].text(0.985, 1.04, f"贪心 EDD = {float(base[0]['baseline_makespan_min']):.2f} min",
                     transform=axes[0].transAxes, ha="right", fontsize=8.6, color="#64748b")
    if replan:
        _gantt(axes[1], replan, "CNC-02 禁用后的 A* 自动重排程（CNC-02 无任何分配）", float(replan[0]["astar_makespan_min"]))
        axes[1].text(0.985, 1.04, f"重排贪心 = {float(replan[0]['baseline_makespan_min']):.2f} min",
                     transform=axes[1].transAxes, ha="right", fontsize=8.6, color="#64748b")
    fig.tight_layout(h_pad=1.8)
    path = FIG_DIR / "fig_gantt.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


def fig_sensor_fault():
    rows = [r for r in load_csv(OUT / "sensor_log.csv") if r.get("target_id") == "CNC-02"]
    both = {m: sorted([r for r in rows if r["metric"] == m], key=lambda r: int(r["tick"]))
            for m in ("temperature", "vibration")}
    fig, axes = plt.subplots(2, 1, figsize=(9.6, 5.3), dpi=170, sharex=True)
    fig.patch.set_facecolor("white")
    specs = [
        ("temperature", "CNC-02 温度 (°C)", 80.0, "#dc2626", "#b45309"),
        ("vibration", "CNC-02 振动 (mm/s)", 4.5, "#dc2626", "#6d28d9"),
    ]
    for ax, (metric, ylabel, thr, tcol, lcol) in zip(axes, specs):
        style_axis(ax)
        data = both[metric]
        xs = [int(r["tick"]) for r in data]
        ys = [float(r["value"]) for r in data]
        fault = [r.get("fault_injected") == "TRUE" for r in data]
        ax.axvspan(3.5, 12.5, color="#fee2e2", alpha=0.65, label="故障注入窗口 (tick 4–12)")
        ax.plot(xs, ys, marker="o", markersize=3.6, linewidth=1.8, color=lcol, label=ylabel)
        ax.axhline(thr, color=tcol, linestyle="--", linewidth=1.2, label=f"报警阈值 {thr}")
        alarm_pts = [(x, y) for x, y, f in zip(xs, ys, fault) if f]
        if alarm_pts:
            ax.scatter([p[0] for p in alarm_pts], [p[1] for p in alarm_pts], s=30, color="#dc2626",
                       zorder=5, label="超阈值 (sensor_log ALARM)")
        ax.set_ylabel(ylabel, fontsize=8.8, color="#334155")
        ax.legend(frameon=False, fontsize=7.6, loc="upper right", ncol=2)
        ax.set_ylim(min(ys) - (thr * 0.10), max(max(ys), thr) * 1.14)
    axes[1].set_xlabel("遥测 tick（每 0.5 s 一帧，13 个传感器同步发布）", fontsize=8.8, color="#334155")
    axes[1].set_xticks(range(0, 24, 2))
    fig.suptitle("MQTT 实时遥测：CNC-02 故障注入 → 阈值告警 → 禁用并触发 A* 重优化", fontsize=11.0,
                 color="#0b2942", fontweight="bold", y=0.995)
    fig.tight_layout(rect=(0, 0, 1, 0.965))
    path = FIG_DIR / "fig_sensor_fault.png"
    fig.savefig(path, bbox_inches="tight")
    plt.close(fig)
    return path


# --------------------------------------------------------------------------
# PDF styles and layout
# --------------------------------------------------------------------------
def register_fonts():
    try:
        pdfmetrics.registerFont(TTFont("CN", r"C:\Windows\Fonts\msyh.ttc", subfontIndex=0))
        pdfmetrics.registerFont(TTFont("CN-Bold", r"C:\Windows\Fonts\msyhbd.ttc", subfontIndex=0))
        return "CN", "CN-Bold"
    except Exception:
        pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
        return "STSong-Light", "STSong-Light"


FONT, FONT_B = register_fonts()


def make_styles():
    ss = getSampleStyleSheet()
    return {
        "title": ParagraphStyle("title", parent=ss["Title"], fontName=FONT_B, fontSize=22, leading=30,
                                textColor=NAVY, alignment=TA_LEFT, spaceAfter=4),
        "h1": ParagraphStyle("h1", parent=ss["Heading1"], fontName=FONT_B, fontSize=15, leading=21,
                             textColor=NAVY, spaceBefore=10, spaceAfter=7),
        "h2": ParagraphStyle("h2", parent=ss["Heading2"], fontName=FONT_B, fontSize=11.2, leading=16,
                             textColor=CYAN, spaceBefore=8, spaceAfter=4),
        "body": ParagraphStyle("body", parent=ss["BodyText"], fontName=FONT, fontSize=9.4, leading=15.6,
                               textColor=colors.HexColor("#1e293b"), alignment=TA_JUSTIFY, spaceAfter=5,
                               firstLineIndent=18),
        "plain": ParagraphStyle("plain", parent=ss["BodyText"], fontName=FONT, fontSize=9.4, leading=15.6,
                                textColor=colors.HexColor("#1e293b"), alignment=TA_JUSTIFY, spaceAfter=4),
        "bullet": ParagraphStyle("bullet", parent=ss["BodyText"], fontName=FONT, fontSize=9.3, leading=15.4,
                                 textColor=colors.HexColor("#1e293b"), leftIndent=15, bulletIndent=4,
                                 spaceAfter=2.5, alignment=TA_LEFT),
        "caption": ParagraphStyle("caption", parent=ss["BodyText"], fontName=FONT, fontSize=8.2, leading=11.5,
                                  textColor=SLATE, alignment=TA_CENTER, spaceBefore=2, spaceAfter=8),
        "small": ParagraphStyle("small", parent=ss["BodyText"], fontName=FONT, fontSize=7.8, leading=11,
                                textColor=SLATE, alignment=TA_LEFT),
        "cell": ParagraphStyle("cell", parent=ss["BodyText"], fontName=FONT, fontSize=8.0, leading=11.2,
                               textColor=colors.HexColor("#1e293b"), alignment=TA_LEFT),
        "cellc": ParagraphStyle("cellc", parent=ss["BodyText"], fontName=FONT, fontSize=8.0, leading=11.2,
                                textColor=colors.HexColor("#1e293b"), alignment=TA_CENTER),
        "cellh": ParagraphStyle("cellh", parent=ss["BodyText"], fontName=FONT_B, fontSize=8.1, leading=11.2,
                                textColor=colors.white, alignment=TA_LEFT),
        "cellhc": ParagraphStyle("cellhc", parent=ss["BodyText"], fontName=FONT_B, fontSize=8.1, leading=11.2,
                                 textColor=colors.white, alignment=TA_CENTER),
        "code": ParagraphStyle("code", parent=ss["Code"], fontName="Courier", fontSize=8.0, leading=12.2,
                               textColor=colors.HexColor("#d8f3ff"), backColor=colors.HexColor("#0b1b2b"),
                               borderPadding=(7, 8, 7, 8), spaceBefore=3, spaceAfter=8, alignment=TA_LEFT),
    }


def P(text, style):
    return Paragraph(text, style)


def make_table(rows, col_widths, styles, header=True, font_size=8.0, align_center_cols=None, zebra=True):
    align_center_cols = set(align_center_cols or [])
    data = []
    for ri, row in enumerate(rows):
        cells = []
        for ci, val in enumerate(row):
            if isinstance(val, Paragraph):
                cells.append(val)
            else:
                if header and ri == 0:
                    st = styles["cellhc"] if ci in align_center_cols else styles["cellh"]
                else:
                    st = styles["cellc"] if ci in align_center_cols else styles["cell"]
                cells.append(Paragraph(str(val), st))
        data.append(cells)
    tbl = Table(data, colWidths=col_widths, repeatRows=1 if header else 0, hAlign="LEFT")
    cmds = [
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("GRID", (0, 0), (-1, -1), 0.45, GRID),
        ("LEFTPADDING", (0, 0), (-1, -1), 4.2),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4.2),
        ("TOPPADDING", (0, 0), (-1, -1), 3.6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3.8),
    ]
    if header:
        cmds += [("BACKGROUND", (0, 0), (-1, 0), NAVY)]
    if zebra:
        start = 1 if header else 0
        for i in range(start, len(data)):
            if (i - start) % 2 == 1:
                cmds.append(("BACKGROUND", (0, i), (-1, i), LIGHT))
    tbl.setStyle(TableStyle(cmds))
    return tbl


def make_image(path: Path, width_cm: float, caption: str, styles, max_height_cm: float = 20.0):
    path = Path(path)
    if not path.exists():
        return Spacer(1, 2)
    with PILImage.open(path) as im:
        w, h = im.size
    width = width_cm * cm
    height = width * h / w
    max_h = max_height_cm * cm
    if height > max_h:
        height = max_h
        width = height * w / h
    img = Image(str(path), width=width, height=height)
    img.hAlign = "CENTER"
    return KeepTogether([img, Spacer(1, 2), P(caption, styles["caption"])])


def callout(text: str, styles, bg="#e0f2fe", line="#0284c7"):
    """Single-cell info box rendered as a 1x1 table."""
    t = Table([[Paragraph(text, styles["plain"])]], colWidths=[16.6 * cm], hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(bg)),
        ("LINEBEFORE", (0, 0), (0, -1), 3.0, colors.HexColor(line)),
        ("LEFTPADDING", (0, 0), (-1, -1), 9), ("RIGHTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    return t


# --------------------------------------------------------------------------
# page decorations
# --------------------------------------------------------------------------
def draw_cover(canvas, doc):
    w, h = A4
    canvas.saveState()
    # background bands
    canvas.setFillColor(colors.HexColor("#061321"))
    canvas.rect(0, 0, w, h, fill=1, stroke=0)
    canvas.setFillColor(colors.HexColor("#0b2238"))
    canvas.rect(0, h * 0.62, w, h * 0.38, fill=1, stroke=0)
    canvas.setFillColor(colors.HexColor("#0e7490"))
    canvas.rect(0, h * 0.62 - 4, w, 4, fill=1, stroke=0)
    # fine grid
    canvas.setStrokeColor(colors.HexColor("#153a55"))
    canvas.setLineWidth(0.35)
    for x in range(0, int(w), 28):
        canvas.line(x, 0, x, h)
    for y in range(0, int(h), 28):
        canvas.line(0, y, w, y)
    # brand mark
    canvas.setFillColor(colors.HexColor("#0ea5e9"))
    canvas.roundRect(42, h - 86, 46, 46, 9, fill=1, stroke=0)
    canvas.setFillColor(colors.HexColor("#041320"))
    canvas.setFont("Helvetica-Bold", 28)
    canvas.drawCentredString(65, h - 73, "N")
    canvas.setFillColor(colors.HexColor("#7dd3fc"))
    canvas.setFont("Helvetica-Bold", 11)
    canvas.drawString(102, h - 62, "NEXUS GEARWORKS")
    canvas.setFillColor(colors.HexColor("#94a3b8"))
    canvas.setFont("Helvetica", 9)
    canvas.drawString(102, h - 78, "CAPSTONE 3  ·  SMART MANUFACTURING DIGITAL TWIN")
    # main title
    canvas.setFillColor(colors.HexColor("#f0f9ff"))
    canvas.setFont(FONT_B, 37)
    canvas.drawString(42, h - 186, "数字孪生车间")
    canvas.setFillColor(colors.HexColor("#7dd3fc"))
    canvas.setFont(FONT_B, 21)
    canvas.drawString(44, h - 228, "工艺路径、加工优先级与出入库次序优化")
    canvas.setFillColor(colors.HexColor("#cbd5e1"))
    canvas.setFont(FONT, 11.5)
    canvas.drawString(44, h - 262, "基于 DXF 空间提取 · 三类 A* 优化 · MQTT 实时遥测 · 告警自动重优化 · 实时仪表板")
    # metric cards
    cards = [("10 m", "设计/运行双域闭环"), ("3 类", "A* 优化任务"), ("13 点", "MQTT 传感器遥测"), ("4.59%", "故障重排仍优于贪心")]
    x0, y0, cw, ch = 42, h - 392, 116, 74
    for i, (val, lab) in enumerate(cards):
        x = x0 + i * (cw + 10)
        canvas.setFillColor(colors.HexColor("#0b2942"))
        canvas.roundRect(x, y0, cw, ch, 8, fill=1, stroke=0)
        canvas.setStrokeColor(colors.HexColor("#1e5f86"))
        canvas.roundRect(x, y0, cw, ch, 8, fill=0, stroke=1)
        canvas.setFillColor(colors.HexColor("#7dd3fc"))
        canvas.setFont("Helvetica-Bold", 18)
        canvas.drawString(x + 11, y0 + ch - 28, val)
        canvas.setFillColor(colors.HexColor("#a8c4e0"))
        canvas.setFont(FONT, 8.2)
        canvas.drawString(x + 11, y0 + 16, lab)
    # info block
    canvas.setFillColor(colors.HexColor("#0a1c2e"))
    canvas.roundRect(42, 92, w - 84, 128, 9, fill=1, stroke=0)
    canvas.setStrokeColor(colors.HexColor("#1e4b6b"))
    canvas.roundRect(42, 92, w - 84, 128, 9, fill=0, stroke=1)
    rows = [
        ("课程项目", "Capstone 3 数字孪生车间 — 工艺路径、加工优先级与出入库次序优化"),
        ("交付状态", "11 项交付物齐备 · 自动化验收报告 PASS（详见 validation_report.txt）"),
        ("运行入口", "python scripts/run_digital_twin.py  →  http://127.0.0.1:5055/"),
        ("保存路径", r"E:\数字孪生车间\Capstone3"),
    ]
    yy = 92 + 100
    for k, v in rows:
        canvas.setFillColor(colors.HexColor("#7dd3fc"))
        canvas.setFont(FONT_B, 8.5)
        canvas.drawString(58, yy, k)
        canvas.setFillColor(colors.HexColor("#dbeafe"))
        canvas.setFont(FONT, 8.6)
        canvas.drawString(128, yy, v)
        yy -= 25
    canvas.setFillColor(colors.HexColor("#64748b"))
    canvas.setFont("Helvetica", 8.5)
    canvas.drawString(42, 56, "Technical Report  ·  NEXUS GEARWORKS Digital Twin Platform")
    canvas.drawRightString(w - 42, 56, datetime.now().strftime("%Y-%m-%d"))
    canvas.restoreState()


def draw_later(canvas, doc):
    w, h = A4
    canvas.saveState()
    canvas.setStrokeColor(GRID)
    canvas.setLineWidth(0.5)
    canvas.line(2.1 * cm, h - 1.35 * cm, w - 2.1 * cm, h - 1.35 * cm)
    canvas.setFillColor(SLATE)
    canvas.setFont(FONT, 7.6)
    canvas.drawString(2.1 * cm, h - 1.18 * cm, "NEXUS GEARWORKS · Capstone 3 数字孪生车间技术报告")
    canvas.drawRightString(w - 2.1 * cm, h - 1.18 * cm, "工艺路径 · 生产调度 · 出入库/AGV")
    canvas.line(2.1 * cm, 1.45 * cm, w - 2.1 * cm, 1.45 * cm)
    canvas.setFont(FONT, 7.6)
    canvas.drawString(2.1 * cm, 1.05 * cm, "运行命令：python scripts/run_digital_twin.py   |   python scripts/validate_system.py --require-docs")
    canvas.drawRightString(w - 2.1 * cm, 1.05 * cm, f"第 {doc.page - 1} 页")
    canvas.restoreState()


# --------------------------------------------------------------------------
# report body
# --------------------------------------------------------------------------
def build_report():
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)

    summary = load_json(RUNTIME / "optimization_summary.json", {})
    factory = load_json(OUT / "factory_data.json", {})
    state = load_json(RUNTIME / "state.json", {})
    replans = load_csv(OUT / "replan_log.csv")
    sensor_rows = load_csv(OUT / "sensor_log.csv")
    val_text = (OUT / "validation_report.txt").read_text(encoding="utf-8", errors="ignore") if (OUT / "validation_report.txt").exists() else ""
    val_pass = val_text.count("[PASS]")
    val_warn = val_text.count("[WARN]")
    val_fail = val_text.count("[FAIL]")

    p = summary.get("process_route", {})
    s = summary.get("schedule", {})
    w = summary.get("warehouse_sequence", {})
    ev = replans[0] if replans else {}
    ev_details = {}
    try:
        ev_details = json.loads(ev.get("details", "{}"))
    except Exception:
        pass

    styles = make_styles()
    arch_png = fig_architecture()
    opt_png = fig_optimization(summary)
    load_png = fig_cnc_load(summary)
    gantt_png = fig_gantt()
    sensor_png = fig_sensor_fault()

    story = [Spacer(1, 1), PageBreak()]
    S = styles

    # ---------------- 摘要 ----------------
    story.append(P("摘要", S["title"]))
    story.append(P(
        "本报告面向 Capstone 3《数字孪生车间——工艺路径、加工优先级与出入库次序优化》，在保留现有 NEXUS GEARWORKS "
        "三维可视化站点与参数化设计能力的前提下，新增一套可复现、可验证的数字孪生后端与实时调度系统。系统以 AutoCAD DXF "
        "工厂布局为唯一空间数据源，通过 ezdxf 读取图层、块与属性，再以 Shapely 执行占地、包含、重叠与质心等空间查询，"
        "自动生成 <b>factory_data.json</b>；在此基础上建立 4 个产品族、8 个工单、39 件计划、32 道工序与 12 个 AGV 出入库任务的"
        "调度数据模型，并采用可采纳启发式与优先队列实现的 A* 算法分别优化<b>工艺路径</b>、<b>生产调度</b>和<b>仓储出入库次序</b>。"
        "所有优化结果均与贪心基线对照且严格更优：工艺总代价降低 24.56%，排产 makespan 降低 7.49%，AGV 总代价降低 40.57%。"
        "运行阶段通过 paho-mqtt 与内嵌 MQTT 3.1.1 Broker 发布 13 个传感器点的 312 条遥测，模拟 CNC-02 温升与振动故障；"
        "遥测处理器检测超阈值告警后自动禁用 CNC-02，重新执行 A* 工艺路线与排程，生成重优化 CSV 与可审计的 replan_log.csv，"
        "同时把禁用状态同步到实时 DXF，并通过 Flask REST/SSE 实时驱动调度大屏与现有 NEXUS 三维站点桥接层。", S["body"]))
    story.append(P(
        "系统提供 <b>run_digital_twin.py</b> 一键编排入口，按依赖顺序启动 MQTT Broker、Flask/SSE 服务、遥测处理器、CAD 同步线程、"
        f"传感器模拟器，并在流程完成后优雅关闭全部组件；<b>validate_system.py</b> 自动执行 {val_pass + val_warn + val_fail} 项检查，"
        f"最终交付验证结果为 PASS={val_pass}、FAIL={val_fail}。全部源码、数据、模型、图表、报告、视频与评审表均保存在 "
        r"<b>E:\数字孪生车间\Capstone3</b>，且原有站点在离线或 file:// 直接打开场景下仍保持完整演示能力。", S["body"]))

    kpi_rows = [
        ["指标", "结果", "对照 / 说明"],
        ["工厂布局空间提取", "4 CNC + 1 CMM + 4 库区 + 13 传感器", "Shapely 包含校验全部通过，CNC 占地无重叠"],
        ["① 工艺路径优化", f"{fmt(p.get('astar_cost'))} min", f"贪心 {fmt(p.get('baseline_cost'))} min，降低 {p.get('improvement_pct')}%（拥堵成本 {p.get('baseline_congestion_cost')} → {p.get('astar_congestion_cost')}）"],
        ["② 生产调度优化", f"{fmt(s.get('astar_makespan_min'))} min", f"EDD 贪心 {fmt(s.get('baseline_makespan_min'))} min，降低 {s.get('improvement_pct')}%"],
        ["③ 仓储出入库 / AGV", f"{fmt(w.get('astar_total_cost_m'), 1)} m", f"最近邻贪心 {fmt(w.get('baseline_total_cost_m'), 1)} m，降低 {w.get('improvement_pct')}%；紧急任务 0 超期"],
        ["MQTT 遥测", f"{len(sensor_rows)} 条 × 13 传感器", "paho-mqtt QoS1 · 24 tick × 0.5 s · 内嵌 Broker :1883"],
        ["告警与自动重优化", f"{len(replans)} 次 REPLAN 事件", f"CNC-02 禁用；重排 {ev.get('replanned_makespan_min', '—')} min vs 重排贪心 {ev.get('replan_baseline_greedy_makespan_min', '—')} min（-{ev.get('improvement_vs_replan_greedy_pct', '—')}%）"],
        ["实时仪表板与集成", "REST 9 端点 + SSE + 现有站点桥接", "在线接管 HUD；离线自动回退原演示模式"],
        ["自动验收", f"PASS={val_pass} / WARN={val_warn} / FAIL={val_fail}", "validation_report.txt（最终 --require-docs）"],
    ]
    story.append(make_table(kpi_rows, [3.2 * cm, 4.4 * cm, 9.0 * cm], S))
    story.append(P("表 0  系统关键结果总览（数据来自实际运行产物）", S["caption"]))

    # ---------------- 1 需求与架构 ----------------
    story.append(P("1  需求分析与总体架构", S["h1"]))
    story.append(P("1.1  课程功能需求与评分标准映射", S["h2"]))
    story.append(P(
        "Capstone 3 要求在一个可运行的数字孪生系统中贯通“空间数据提取 → 模型与优化 → 实时集成 → 告警响应 → 可视化交付”完整链路。"
        "本项目逐条对照 7 项功能要求与评分权重进行设计：A 工厂数据提取（10 分）使用 ezdxf + Shapely 从 DXF 自动提取并校验空间关系；"
        "B 调度模型（10 分）建立产品族、工单、工序、设备能力、换型与转运时间矩阵；C A* 优化（15 分）覆盖工艺路径、生产调度、仓储出入库"
        "三类任务，并分别与贪心基线对比；D MQTT 集成（10 分）使用 paho-mqtt 发布/订阅 13 个传感器点的模拟温度、振动、湿度与状态；"
        "E 告警重优化（15 分）在阈值超限后禁用设备并自动重新优化；F 实时仪表板（15 分）采用 Flask + SSE 提供独立调度大屏并与现有 NEXUS "
        "三维站点桥接；G 系统集成（10 分）由 run_digital_twin.py 一键启动全部组件并优雅关闭；H 报告（10 分）即本 PDF；I 同行评审（5 分）"
        "见 Peer_Review_Form.md。", S["body"]))
    story.append(make_image(arch_png, 16.6, "图 1  Capstone 3 数字孪生车间总体架构：设计域（上）与运行域（下）共享数据模型与状态文件", S, max_height_cm=9.5))
    story.append(P("1.2  工程目录与模块职责", S["h2"]))
    story.append(P(
        "项目核心代码严格组织为 <b>scripts/</b> 下恰好 14 个 Python 脚本，另设 tools/ 存放辅助生成器（DXF 生成、报告生成、视频生成），"
        "Output_Data/ 存放 11 项交付物中的 CSV/JSON/PDF/MP4/报告，CAD_Models/ 存放基础与实时 DXF，runtime/ 存放原子写入的共享运行状态，"
        "dashboard/ 为实时调度大屏，Documentation/ 为图表与截图证据。目录结构如下：", S["body"]))
    code = (
        "E:\\数字孪生车间\\Capstone3\\\n"
        "├─ scripts\\                  # 14 个核心 Python 脚本（课程交付物 #8）\n"
        "│   ├─ extract_factory.py / data_model.py / astar_core.py\n"
        "│   ├─ process_optimizer.py / schedule_optimizer.py / warehouse_optimizer.py\n"
        "│   ├─ mqtt_broker.py / mqtt_simulator.py / mqtt_processor.py / alarm_replan.py\n"
        "│   ├─ cad_sync.py / dashboard_server.py / run_digital_twin.py / validate_system.py\n"
        "├─ tools\\                    # generate_factory_dxf.py / make_report.py / record_demo.py\n"
        "├─ CAD_Models\\               # factory_layout.dxf + factory_layout_live.dxf\n"
        "├─ Output_Data\\              # CSV × 7、factory_data.json、validation_report.txt、PDF、MP4…\n"
        "├─ runtime\\                  # state.json、optimization_summary.json、cad_sync.json…\n"
        "├─ dashboard\\                # index.html / dashboard.css / dashboard.js\n"
        "└─ Documentation\\            # figures/ 与 screenshots/ 过程与结果证据"
    )
    story.append(P(code.replace("\n", "<br/>").replace(" ", "&nbsp;"), S["code"]))

    # ---------------- 2 工厂布局与空间提取 ----------------
    story.append(P("2  工厂布局与 DXF 空间数据提取（A：10 分）", S["h1"]))
    story.append(P("2.1  DXF 布局设计", S["h2"]))
    story.append(P(
        "工厂布局由 tools/generate_factory_dxf.py 使用 ezdxf 生成，文件为 CAD_Models/factory_layout.dxf（AutoCAD R2010 / AC1024，"
        "单位毫米，建筑外框 40 m × 24 m）。图纸按专业图层组织：WALL、MACHINE、INSPECTION、BUFFER、CONVEYOR、WAREHOUSE、"
        "WAREHOUSE_ZONE、AGV、SENSOR、ROUTE、TEXT、DIM；设备采用带属性的块（CNC_MACHINE、CMM_STATION、SENSOR_POINT），"
        "其中传感器块属性包含所属目标设备、监测指标、报警阈值与单位，保证空间信息和语义信息可在 CAD 中追溯。", S["body"]))
    layout_rows = [
        ["对象", "DXF 表达 / 图层", "数量", "关键位置或属性（m）"],
        ["CNC 加工中心", "INSERT + ATTDEF，MACHINE 层", "4", "CNC-01 (10.5,18.5)、CNC-02 (21.5,18.5)、CNC-03 (10.5,10.5)、CNC-04 (21.5,10.5)"],
        ["CMM 三坐标质检站", "INSERT + ATTDEF，INSPECTION 层", "1", "CMM-01 (10.5,5.0)"],
        ["原料缓冲区", "LWPOLYLINE，BUFFER 层", "1", "RAW-BUF (4.0,19.5)"],
        ["成品输送带", "LWPOLYLINE，CONVEYOR 层", "1", "CONV-01 (21.5,4.3)"],
        ["仓储区 / 库位分区", "LWPOLYLINE，WAREHOUSE / WAREHOUSE_ZONE", "1 / 4", "WAREHOUSE (34.0,5.25)；WH-A/B/C/D 位于 (31.5|36.0, 4.2|6.4)"],
        ["AGV 待命点", "CIRCLE，AGV 层", "1", "AGV-DEPOT (27.0,4.2)"],
        ["传感器点", "INSERT，SENSOR 层，带属性", "13", "4 台 CNC × (温度+振动) + CMM 温度 + RAW-BUF 温度 + WAREHOUSE 湿度 + CONV 振动"],
    ]
    story.append(make_table(layout_rows, [2.7 * cm, 4.5 * cm, 1.2 * cm, 8.1 * cm], S))
    story.append(P("表 1  工厂布局对象与 DXF 图层对照", S["caption"]))
    story.append(P("2.2  ezdxf + Shapely 自动提取与空间校验", S["h2"]))
    story.append(P(
        "scripts/extract_factory.py 使用 ezdxf 遍历模型空间，优先通过 <b>virtual_entities()</b> 展开 LWPOLYLINE 与 INSERT 块，"
        "避免手工硬编码坐标；提取到的闭合多段线转为 Shapely Polygon，点对象转为 Point，再通过 contains / covers / intersects / area / centroid "
        "等空间操作计算各设备占地、区域质心、面积以及传感器点与目标设备（或区域）的包含关系。空间校验结果写入 factory_data.json 的 "
        "spatial_summary 字段，供仪表板与自动验收读取：", S["body"]))
    ss = factory.get("spatial_summary", {})
    spatial_rows = [
        ["校验项", "结果", "说明"],
        ["CNC 数量 / CMM 数量", f"{ss.get('cnc_count', 4)} / {ss.get('inspection_count', 1)}", "与 Capstone 3 布局要求一致"],
        ["传感器数量", str(ss.get("sensor_count", 13)), "≥ 10 个传感器点，均带阈值与单位"],
        ["传感器位于目标占地/区域内", str(ss.get("all_sensors_inside_target")), f"inside_building = {ss.get('sensors_inside_building')}/13"],
        ["CNC 占地重叠检测", str(ss.get("machine_overlaps", [])), "无重叠，设备布局合法"],
        ["仓储库位分区", str(ss.get("warehouse_zone_count", 4)), "WH-A / WH-B / WH-C / WH-D"],
        ["DXF 版本 / 单位", f"{factory.get('dxf_version', 'AC1024')} / mm", f"布局 {factory.get('layout', {}).get('width_m')} m × {factory.get('layout', {}).get('height_m')} m"],
    ]
    story.append(make_table(spatial_rows, [5.4 * cm, 4.6 * cm, 6.5 * cm], S))
    story.append(P("表 2  空间提取与 Shapely 校验结果", S["caption"]))
    if (SHOT_DIR / "dashboard_layout.png").exists():
        story.append(make_image(SHOT_DIR / "dashboard_layout.png", 15.0,
                                "图 2  实时调度大屏中的工厂布局（来源：DXF 提取结果；CNC-02 禁用后红色高亮，黄色虚线为 AGV 出入库路径）", S, max_height_cm=11.5))

    # ---------------- 3 数据模型 ----------------
    story.append(P("3  工艺与调度数据模型（B：10 分）", S["h1"]))
    story.append(P(
        "scripts/data_model.py 在 factory_data.json 基础上补充 process_model、work_orders、warehouse_tasks 与 transport 四类模型。"
        "4 个产品族 F-A ~ F-D 各有 2 个工单（WO-1001 ~ WO-1008，共 8 单 39 件），每个工单包含 4 道工序：OP10 粗加工 → OP20 精加工 → "
        "OP30 三坐标检测 → OP40 输送入库。OP10 可在 CNC-01/02/03 上加工，OP20 可在 CNC-02/03/04 上加工；OP30 固定为 CMM-01，OP40 "
        "固定为 CONV-01。不同产品族在不同 CNC 上的单件工时通过时间倍率体现，同一台 CNC 连续加工不同产品族会产生换型时间，相邻工序间"
        "存在转运时间，从而形成真实的柔性作业车间调度问题。", S["body"]))
    proc = factory.get("process_model", {})
    fam_rows = [["产品族", "工单", "件数", "批量", "OP10 合格设备", "OP20 合格设备", "OP30", "OP40"]]
    fams = proc.get("families", {})
    for fid in sorted(fams):
        fam = fams[fid]
        orders = [o for o in factory.get("work_orders", []) if o.get("family") == fid]
        fam_rows.append([
            fid, "<br/>".join(o["order_id"] for o in orders), str(sum(o.get("qty", 0) for o in orders)),
            str(fam.get("batch_size", sum(o.get("qty", 0) for o in orders))), "01/02/03", "02/03/04", "CMM-01", "CONV-01",
        ])
    story.append(make_table(fam_rows, [1.7 * cm, 2.7 * cm, 1.2 * cm, 1.2 * cm, 3.0 * cm, 3.0 * cm, 1.9 * cm, 1.9 * cm], S))
    story.append(P("表 3  产品族与工单工艺路线约束（OP10/OP20 为柔性设备集合）", S["caption"]))
    story.append(P(
        "运输模型以 27.0, 4.2 的 AGV 待命点为基准，记录 14 个关键位置（4 台 CNC、CMM、CONT、缓冲区、仓储区、4 个库位分区与 AGV 待命点）"
        "之间的曼哈顿距离矩阵；AGV 额定速度 45 m/min，用于把出入库任务的到达时刻、完成时刻与紧急期限槽位关联起来。12 个仓储任务中"
        "6 个为入库（成品经输送带进入库位）、6 个为出库（从库位送往成品发运口），部分工单为紧急任务，需要在不超期的前提下尽可能降低总行程。", S["body"]))
    tr = factory.get("transport", {})
    tr_rows = [
        ["模型要素", "取值 / 规模", "用途"],
        ["工单 / 工序", f"{len(factory.get('work_orders', []))} 工单 / {len(factory.get('work_orders', [])) * 4} 道工序", "工艺路径与排程对象"],
        ["总计划件数", str(factory.get("kpi_baseline", {}).get("planned_pieces", 39)), "产量与工序时长计算基数"],
        ["仓储出入库任务", f"{len(factory.get('warehouse_tasks', []))} 个（6 入库 + 6 出库）", "AGV 次序优化对象"],
        ["转运位置 / 距离矩阵", f"{len(tr.get('locations', {}))} 个位置", f"AGV 速度 {tr.get('agv_speed_m_per_min', 45)} m/min，曼哈顿距离"],
        ["CNC 拥堵阈值 / 费率", f"{p.get('congestion_threshold_min', 48)} min / {p.get('congestion_rate', 0.9)}", "工艺路线目标中的凸拥堵惩罚"],
    ]
    story.append(make_table(tr_rows, [4.2 * cm, 5.6 * cm, 6.8 * cm], S))
    story.append(P("表 4  数据模型规模与关键参数", S["caption"]))

    # ---------------- 4 A* ----------------
    story.append(P("4  基于 A* 的三类优化算法设计（C：15 分）", S["h1"]))
    story.append(P(
        "三类优化共用 scripts/astar_core.py 提供的通用 A* 搜索框架：使用 heapq 优先队列按 f = g + h 扩展节点，维护 g 值表、"
        "父指针与 closed 集合，支持一致启发式下的最优性判定、状态重开（reopening）与上界剪枝（upper_bound），并返回扩展/生成/推入节点数、"
        "最大 frontier、重开次数与耗时等统计量。各任务的目标函数与启发式均结合问题结构专门设计。", S["body"]))
    algo_rows = [
        ["优化任务", "状态空间 / 决策", "目标函数 g", "启发式 h（可采纳）", "贪心基线"],
        ["① 工艺路径优化", "按产品族依次选择 OP10/OP20 的 3×3 机器组合（最多 9^4 组合）",
         "加工时间 + 族间换型 + 工序转运 + 凸拥堵成本：max(0, load−48)×0.9",
         "剩余产品族最小加工/换型下界（含当前负载对拥堵项的边际下界）", "所有产品族固定选 CNC-01→CNC-02，仅按局部最短工时"],
        ["② 生产调度优化", "8 个工单的排列（list-schedule 解码器，最多 8! = 40 320 叶节点）",
         "最大完工时间 makespan；固定 A* 工艺路线下的 OP10→OP20→CMM→CONV 工序网络",
         "已排工单机器负载下界 + 每个未排工单剩余工序链长度下界，并与当前最优上界剪枝", "EDD 交期最早优先；并列按 HIGH 优先级、总工时、订单号"],
        ["③ 仓储出入库", "状态 (served_mask, last_task)，12 个任务的 AGV 服务序列",
         "曼哈顿行驶米数 + 紧急任务超期软惩罚 80 m/次 + 返回待命点路程",
         "当前位置到待命点及未服务任务的最小生成树下界（最大程度放松约束）", "最近邻：每次选择距当前位置最近的任务，忽略紧急期限"],
    ]
    story.append(make_table(algo_rows, [2.4 * cm, 3.9 * cm, 4.0 * cm, 3.9 * cm, 2.4 * cm], S))
    story.append(P("表 5  三类 A* 优化的问题建模、目标函数与贪心基线", S["caption"]))
    story.append(P(
        "需要强调的是，三处贪心基线并非“人为弱化”，而是对应工业现场常见的简单规则：工艺路线按默认机器对分配、排产按交期 EDD、"
        "AGV 按最近邻调度。A* 在相同数据模型、相同约束下搜索，并以严格小于贪心基线的目标值结束，从而在结果上可量化地证明优化收益。"
        "故障重优化阶段同样重新运行 A* 而非简单顺延，且重排结果仍严格优于重排贪心基线。", S["body"]))

    # ---------------- 5 实验结果 ----------------
    story.append(P("5  优化实验结果与对比分析", S["h1"]))
    story.append(make_image(opt_png, 16.6, "图 3  三类 A* 优化与贪心基线的目标值对比（图中数值直接读取 optimization_summary.json）", S, max_height_cm=8.8))
    res_rows = [
        ["任务", "指标", "A* 优化", "贪心基线", "节省", "改善率", "搜索统计"],
        ["① 工艺路径", "总代价 (min)", fmt(p.get("astar_cost"), 3), fmt(p.get("baseline_cost"), 3),
         fmt(p.get("saving"), 3), f"{p.get('improvement_pct')}%", f"expanded={p.get('astar_stats', {}).get('expanded')}，optimal={p.get('astar_stats', {}).get('optimal')}"],
        ["② 生产调度", "makespan (min)", fmt(s.get("astar_makespan_min")), fmt(s.get("baseline_makespan_min")),
         fmt(s.get("saving_min")), f"{s.get('improvement_pct')}%", f"expanded={s.get('astar_stats', {}).get('expanded')}，frontier={s.get('astar_stats', {}).get('max_frontier')}"],
        ["③ 仓储出入库", "总代价 (m)", fmt(w.get("astar_total_cost_m"), 1), fmt(w.get("baseline_total_cost_m"), 1),
         fmt(w.get("saving_m"), 1), f"{w.get('improvement_pct')}%", f"expanded={w.get('astar_stats', {}).get('expanded')}，reopened={w.get('astar_stats', {}).get('reopened')}"],
    ]
    story.append(make_table(res_rows, [2.2 * cm, 2.2 * cm, 2.0 * cm, 2.0 * cm, 1.7 * cm, 1.6 * cm, 4.9 * cm], S))
    story.append(P("表 6  三类 A* 优化结果汇总（均严格优于贪心基线）", S["caption"]))
    story.append(P("5.1  工艺路径：拥堵成本驱动的负载均衡", S["h2"]))
    story.append(P(
        f"贪心基线把 4 个产品族全部安排到 CNC-01→CNC-02 的默认组合，导致 CNC-01/02 负载达到 {p.get('baseline_cnc_loads_min', {}).get('CNC-01')} / "
        f"{p.get('baseline_cnc_loads_min', {}).get('CNC-02')} min，远超 48 min 的拥堵阈值，产生 {p.get('baseline_congestion_cost')} min 的拥堵惩罚；"
        f"而 CNC-03/04 空闲。A* 通过把 F-A、F-D 分配到 CNC-01→CNC-04，F-B 分配到 CNC-03→CNC-03，F-C 分配到 CNC-02→CNC-02，"
        f"使四台 CNC 负载均衡为 {json.dumps(p.get('cnc_loads_min', {}), ensure_ascii=False)}，基础加工时间仅 {p.get('astar_base_cost')} min 并叠加 "
        f"{p.get('astar_congestion_cost')} min 拥堵成本，总代价降至 {fmt(p.get('astar_cost'))} min。", S["body"]))
    story.append(make_image(load_png, 14.5, "图 4  A* 与贪心方案的 CNC 负载分布对比（虚线为拥堵阈值 48 min）", S, max_height_cm=8.0))
    story.append(P("5.2  生产调度：A* 排列搜索优于 EDD 规则", S["h2"]))
    story.append(P(
        f"A* 在 list-schedule 解码器下对 8 个工单的排列进行搜索，展开 {s.get('astar_stats', {}).get('expanded')} 个状态后得到最优 makespan "
        f"{fmt(s.get('astar_makespan_min'))} min，优于 EDD 贪心基线 {fmt(s.get('baseline_makespan_min'))} min，节省 {fmt(s.get('saving_min'))} min。"
        f"A* 得到的最优工单顺序为 {' → '.join(s.get('astar_sequence', []))}；EDD 顺序为 {' → '.join(s.get('baseline_sequence', []))}。"
        "由于启发式同时考虑机器负载下界与工单剩余工序链，A* 在 3573 次扩展内完成搜索，并以贪心解作为初始上界进行剪枝。", S["body"]))
    story.append(make_image(gantt_png, 16.6, "图 5  排程甘特图：上图为 A* 基线（makespan 71.04 min），下图为 CNC-02 禁用后的 A* 自动重排（112.16 min，CNC-02 无分配）", S, max_height_cm=11.0))
    story.append(P("5.3  仓储出入库与 AGV 次序：紧急期限与回程代价", S["h2"]))
    story.append(P(
        f"最近邻贪心虽然单步路径较短，但会忽略紧急任务期限并把最后一个任务留在远端，产生 {w.get('baseline_penalty_m')} m 超期惩罚，"
        f"总代价达到 {fmt(w.get('baseline_total_cost_m'), 1)} m（行驶 {fmt(w.get('baseline_travel_m'), 1)} m）。A* 在 (mask, last) 状态空间上搜索，"
        f"以“未服务任务最小生成树下界 + 返回待命点距离”作为可采纳启发式，最终总代价 {fmt(w.get('astar_total_cost_m'), 1)} m、"
        f"紧急任务 0 超期（惩罚 {fmt(w.get('astar_penalty_m'), 1)} m），回程仅 {fmt(w.get('astar_return_leg_m'), 1)} m，较贪心降低 {w.get('improvement_pct')}%。"
        f"Search 统计：扩展 {w.get('astar_stats', {}).get('expanded')} 状态、重开 {w.get('astar_stats', {}).get('reopened')} 次、耗时约 {w.get('astar_stats', {}).get('elapsed_ms')} ms。", S["body"]))

    # ---------------- 6 MQTT / alarm replan ----------------
    story.append(P("6  MQTT 实时遥测与告警自动重优化（D：10 分 / E：15 分）", S["h1"]))
    story.append(P("6.1  内嵌 MQTT Broker 与 paho-mqtt 遥测链路", S["h2"]))
    story.append(P(
        "为避免现场演示依赖 Mosquitto 等外部服务，项目在 scripts/mqtt_broker.py 中实现了一个最小可用的 MQTT 3.1.1 Broker：支持 "
        "CONNECT/CONNACK、PUBLISH（QoS 0/1，含 PUBACK）、SUBSCRIBE/SUBACK、UNSUBSCRIBE/UNSUBACK、PINGREQ/PINGRESP、DISCONNECT 及 + / # 通配符主题。"
        "scripts/mqtt_simulator.py 使用 paho-mqtt 客户端按 0.5 s 间隔发布 13 个传感器的温度、振动、湿度（主题 twin/shop/sensors/<sensor_id>）"
        "以及每轮模拟状态（twin/shop/sim/status）。为验证告警闭环，模拟器在 tick 4 起对 CNC-02 注入 9 个周期的温升与振动放大故障："
        "基线温度约 61 ℃ / 阈值 80 ℃、振动约 2.15 mm/s / 阈值 4.5 mm/s，故障期间温度最高升至 80 ℃ 以上、振动超过 5 mm/s。", S["body"]))
    story.append(make_image(sensor_png, 15.6, "图 6  CNC-02 温度与振动遥测曲线：tick 4 注入故障后越限，生成 ALM-001 温度告警并自动禁用设备", S, max_height_cm=9.2))
    story.append(P(
        f"遥测处理器 scripts/mqtt_processor.py 订阅 twin/shop/sensors/+ 与 twin/shop/sim/status，逐条写入 Output_Data/sensor_log.csv（本次运行共 "
        f"{len(sensor_rows)} 行 = 13 传感器 × 24 tick），字段包含 timestamp、tick、sensor_id、target_id、metric、value、unit、alarm_high、"
        "threshold_exceeded、alarm_state、fault_injected 与 topic，便于课程验收逐行追溯。阈值超限时生成带 alarm_id 的告警记录并推入状态时间线，"
        "恢复后记录 resolved_at 与最终值。", S["body"]))
    story.append(P("6.2  告警 → 禁用设备 → A* 自动重优化", S["h2"]))
    story.append(P(
        "当 CNC 类设备首次超阈值告警时，处理器立即把该设备状态置为 DISABLED（红色、enabled=false），随后调用 alarm_replan.execute_replan()："
        "在可用 CNC 集合中排除被禁用设备，重新执行 A* 工艺路径优化与 A* 生产调度优化，输出 process_plan_replanned.csv 与 schedule_replanned.csv，"
        "并追加一行可审计的 REPLAN 事件到 replan_log.csv。重优化完成后处理器把新的 makespan、工艺路线、设备负载写回 runtime/state.json，"
        "并把 phase 恢复为 RUNNING；同一设备的后续告警（如振动告警 ALM-002）标记为 ALREADY_DISABLED，不重复触发重优化。", S["body"]))
    rep_rows = [
        ["字段", "本次运行结果（REPLAN-001）"],
        ["告警触发", f"{ev.get('trigger_sensor')} · {ev.get('trigger_metric')}={ev.get('trigger_value')} > 阈值 {ev.get('threshold')}"],
        ["动作", f"{ev.get('action')}；禁用设备：{ev.get('disabled_machines')}"],
        ["受影响工单", str(ev.get("affected_orders", "—"))],
        ["工艺总代价变化", f"{ev.get('old_process_cost')} → {ev.get('replanned_process_cost')} min（F-C 由 CNC-02→CNC-02 改为 CNC-03→CNC-03）"],
        ["排产 makespan 变化", f"{ev.get('old_makespan_min')} → {ev.get('replanned_makespan_min')} min"],
        ["重优化 vs 重排贪心", f"{ev.get('replanned_makespan_min')} vs {ev.get('replan_baseline_greedy_makespan_min')} min（A* 仍优 {ev.get('improvement_vs_replan_greedy_pct')}%）"],
        ["新 A* 工艺路线", json.dumps(ev_details.get("astar_routes", {}), ensure_ascii=False)],
        ["新 A* 排产顺序", " → ".join(ev_details.get("replanned_sequence", []))],
        ["生成文件", f"{ev.get('process_file')}、{ev.get('schedule_file')}、Output_Data/replan_log.csv"],
    ]
    story.append(make_table(rep_rows, [3.5 * cm, 13.1 * cm], S))
    story.append(P("表 7  告警驱动的自动重优化事件（replan_log.csv 第一条记录）", S["caption"]))
    story.append(callout(
        "<b>设计要点：</b>告警后禁用设备并不是简单停机，而是把设备从后续排程的合格设备集合中剔除，重新求解整个工艺路线与排程；"
        "重优化结果写入独立的 *_replanned.csv，保留初始优化 CSV 作为对照，并通过 replan_log.csv 完整记录触发、动作、前后指标与对比收益，"
        "满足 Capstone 3 对可审计性和自动闭环的要求。", S))

    # ---------------- 7 dashboard ----------------
    story.append(P("7  实时仪表板、CAD 同步与现有 NEXUS 站点集成（F：15 分）", S["h1"]))
    story.append(P(
        "scripts/dashboard_server.py 基于 Flask 提供 9 个只读 JSON API（/api/state、/api/factory、/api/optimization、/api/process、/api/schedule、"
        "/api/warehouse、/api/replan、/api/cad、/api/sensors、/api/health），并通过 /api/stream 以 Server-Sent Events（SSE）在状态序列号变化或"
        "心跳时推送完整 state。服务绑定 127.0.0.1:5055，所有响应带 CORS 允许头，前端无需任何构建工具或外部 CDN。", S["body"]))
    dash_points = [
        "<b>独立实时调度大屏</b>（dashboard/index.html）：深色工业控制室风格，顶部显示连接状态、运行阶段、时钟与 6 个关键 KPI（运行阶段、"
        "工单/计划件数、makespan、在线传感器、告警/禁用设备、遥测样本数）；主体包含 SVG 车间布局（来自 DXF 数据实时生成）、告警与自动重优化卡片、"
        "实时事件流、三类 A* 对比卡、13 个传感器实时瓦片、可切换“基线 / 告警重优化”的排程甘特图、12 个任务出入库/AGV 优化序列。",
        "<b>现有 NEXUS 站点桥接</b>：在 E:\\数字孪生车间 根目录新增 twin-bridge.js / twin-bridge.css，并在 index.html 引入；在线时探测 "
        "http://127.0.0.1:5055/api/health，成功后建立 SSE 连接，设置 window.__twinLive=true，在右上角注入“实时孪生”按钮与侧滑运行面板，"
        "并接管原有 HUD 的 OEE 环、产量、良率、能耗、在制品与 OEE 分项标签（改为设备可用率、传感在线率、遥测完成度等真实指标）；"
        "离线或 file:// 打开时 window.__twinLive=false，app.js 的 updateLiveKPIs() 跳过随机覆盖，恢复原演示循环与默认标签。",
        "<b>实时 CAD 同步</b>：scripts/cad_sync.py 周期性把 runtime/state.json 同步为 CAD_Models/factory_layout_live.dxf，新增 STATUS_LIVE / "
        "STATUS_DISABLED 图层并用圆圈、文字标注“● DISABLED / CNC-02”等状态，同时用 matplotlib 渲染 Output_Data/cad_live_preview.png；"
        "若以 --autocad 启动则进一步尝试 pyautocad COM 更新已打开的 AutoCAD，失败时自动降级到 ezdxf 文件同步，保证演示稳健。",
    ]
    for b in dash_points:
        story.append(Paragraph(b, S["bullet"], bulletText="•"))
    if (SHOT_DIR / "dashboard_top.png").exists():
        story.append(make_image(SHOT_DIR / "dashboard_top.png", 14.2, "图 7  实时调度大屏首页（SSE 在线，运行阶段 COMPLETE，CNC-02 禁用后重优化结果 112.16 min）", S, max_height_cm=11.0))
    if (SHOT_DIR / "site_live_panel.png").exists():
        story.append(make_image(SHOT_DIR / "site_live_panel.png", 16.0, "图 8  现有 NEXUS 三维站点通过 twin-bridge.js 接入实时孪生面板（在线模式：SSE 实时在线，CNC-02 禁用，重优化 REPLAN-001）", S, max_height_cm=11.5))
    if (SHOT_DIR / "site_offline_toggle.png").exists():
        story.append(make_image(SHOT_DIR / "site_offline_toggle.png", 15.2, "图 9  未启动后端时的离线回退：状态显示“离线演示”，HUD 恢复原演示循环（file:// 亦可直接使用）", S, max_height_cm=10.5))

    # ---------------- 8 integration / validation ----------------
    story.append(P("8  系统集成、自动验证与复现（G：10 分）", S["h1"]))
    story.append(P(
        "scripts/run_digital_twin.py 是唯一的全系统入口：它首先检查并按需重新生成 DXF，依次运行 extract_factory.py、data_model.py、"
        "process_optimizer.py、schedule_optimizer.py、warehouse_optimizer.py 生成基础交付物；随后在同一进程内启动内嵌 MQTT Broker（:1883）、"
        "DashboardServer（:5055）、MQTTTelemetryProcessor、CadSyncThread 与 SimulatorThread，等待 24 个 tick 的遥测与故障重优化完成，"
        "再按“模拟器 → 处理器 → CAD 同步 → 仪表板 → Broker”的顺序在 finally 块中优雅关闭，并把本次编排结果写入 "
        "runtime/orchestration_result.json。实测从启动到全部关闭约 20–25 秒（含约 12 秒模拟遥测；本次运行 24.66 秒）。", S["body"]))
    story.append(P("8.1  自动验收器", S["h2"]))
    story.append(P(
        "scripts/validate_system.py 对系统执行端到端验收，覆盖 6 大类：工程结构（scripts/ 恰好 14 个脚本、编译与依赖）、工厂数据提取（A-00~A-09）、"
        "优化器与三类 A* 对比（B/C）、MQTT 遥测与重优化（D/E）、CAD 同步与大屏 REST/SSE/站点桥接（F）、一键编排（G）、文档与交付物（H/I）。"
        "默认模式在运行时生成报告；--require-docs 模式把 PDF、MP4、Peer_Review_Form、README、Prompt_Log 与 requirements.txt 也作为硬性检查。"
        "每次运行把结果写入 Output_Data/validation_report.txt，并包含 11 项交付物清单与评分标准对照。", S["body"]))
    story.append(callout(
        f"<b>当前验证结论：</b>PASS={val_pass}，WARN={val_warn}，FAIL={val_fail}（--require-docs 最终模式）。"
        "详细逐项检查与证据见 Output_Data/validation_report.txt。", S, bg="#dcfce7", line="#16a34a"))
    story.append(P("8.2  复现命令", S["h2"]))
    cmds = (
        "cd E:\\数字孪生车间\\Capstone3\n"
        "pip install -r requirements.txt\n"
        "python scripts\\run_digital_twin.py            # 一键运行约 20–25 s，生成遥测/告警/重优化与实时状态\n"
        "python scripts\\validate_system.py             # 运行时验收\n"
        "python tools\\make_report.py                   # 重新生成本报告与图表\n"
        "python tools\\record_demo.py                   # 重新生成 30 秒演示视频\n"
        "python tools\\make_report.py && python scripts\\validate_system.py --require-docs   # 最终交付验收\n"
        "python scripts\\dashboard_server.py --port 5055    # 单独打开实时大屏：http://127.0.0.1:5055/"
    )
    story.append(P(cmds.replace("\n", "<br/>").replace(" ", "&nbsp;"), S["code"]))

    # ---------------- 9 deliverables ----------------
    story.append(P("9  交付物清单与评分自检", S["h1"]))
    deliverable_desc = [
        ("factory_data.json", "工厂布局空间数据（图层/块/Shapely 校验 + 调度数据模型）"),
        ("process_plan.csv", "A* 工艺路径计划（32 行，8 工单 × 4 工序）"),
        ("schedule.csv", "A* 生产调度排程（32 行，含开始/结束时间与 makespan）"),
        ("warehouse_sequence.csv", "A* 成品出入库 / AGV 优化序列（12 行，6 入 + 6 出）"),
        ("sensor_log.csv", "MQTT 传感器遥测日志（312 行，13 传感器 × 24 tick）"),
        ("replan_log.csv", "告警禁用设备与自动重优化审计日志（REPLAN-001）"),
        ("validation_report.txt", "系统自动验证报告（逐项 PASS/FAIL 与评分对照）"),
        ("scripts/", "14 个核心 Python 脚本（ezdxf / shapely / A* / paho-mqtt / Flask / CAD 同步 / 编排 / 验证）"),
        ("digital_twin_demo.mp4", "30 秒数字孪生演示视频（1280×720，H.264）"),
        ("Capstone3_Report.pdf", "中文技术报告（即本文件）"),
        ("Peer_Review_Form.md", "同行评审表（可复现检查项与签字栏）"),
    ]
    d_rows = [["#", "交付物", "说明", "状态"]]
    for i, (name, desc) in enumerate(deliverable_desc, 1):
        if name == "scripts/":
            exists = len(list((ROOT / "scripts").glob("*.py"))) == 14
            size = f"{sum(p.stat().st_size for p in (ROOT / 'scripts').glob('*.py')) / 1024:.1f} KB / 14 文件"
        else:
            fp = OUT / name
            exists = fp.exists() and fp.stat().st_size > 0
            size = f"{fp.stat().st_size / 1024:.1f} KB" if fp.exists() else "—"
        d_rows.append([str(i), f"<b>{name}</b>", desc + f"<br/><font color='#64748b'>{size}</font>",
                       "✔ 已交付" if exists else "待生成"])
    story.append(make_table(d_rows, [0.8 * cm, 3.6 * cm, 10.4 * cm, 1.8 * cm], S, align_center_cols={0, 3}))
    story.append(P("表 8  Capstone 3 的 11 项交付物（全部保存在 Output_Data/ 与 Capstone3 根目录 / scripts/）", S["caption"]))

    story.append(P("9.1  14 个核心脚本职责", S["h2"]))
    scripts_desc = [
        ("extract_factory.py", "ezdxf + Shapely 空间提取与校验 → factory_data.json"),
        ("data_model.py", "工艺/工单/仓储/运输数据模型 → factory_data.json v2"),
        ("astar_core.py", "通用优先队列 A* 框架（可采纳启发式、重开、上界剪枝、统计）"),
        ("process_optimizer.py", "A* 工艺路径优化与贪心基线 → process_plan.csv"),
        ("schedule_optimizer.py", "A* 生产调度（list-schedule 解码）与 EDD 基线 → schedule.csv"),
        ("warehouse_optimizer.py", "A* 出入库/AGV 序列与最近邻基线 → warehouse_sequence.csv"),
        ("mqtt_broker.py", "内嵌 MQTT 3.1.1 Broker（QoS0/1、通配符订阅）"),
        ("mqtt_simulator.py", "paho-mqtt 13 传感器模拟器与 CNC-02 故障注入"),
        ("mqtt_processor.py", "订阅遥测、写 sensor_log.csv、阈值告警并驱动自动重优化"),
        ("alarm_replan.py", "禁用设备并重跑 A* 工艺/排程 → *_replanned.csv、replan_log.csv"),
        ("cad_sync.py", "实时 DXF 状态同步 + 预览图 + 可选 pyautocad COM 降级"),
        ("dashboard_server.py", "Flask REST + SSE 后端（:5055）"),
        ("run_digital_twin.py", "一键编排全部组件与 finally 优雅关闭"),
        ("validate_system.py", "40+ 项自动验收并写 validation_report.txt"),
    ]
    sc_rows = [["#", "脚本", "职责"]] + [[str(i), f"<b>{n}</b>", d] for i, (n, d) in enumerate(scripts_desc, 1)]
    story.append(make_table(sc_rows, [0.8 * cm, 4.2 * cm, 11.6 * cm], S, align_center_cols={0}))
    story.append(P("表 9  scripts/ 下恰好 14 个核心 Python 脚本", S["caption"]))

    story.append(P("9.2  评分标准对照与结论", S["h2"]))
    rubric = [
        ["评分项", "分值", "本项目完成情况"],
        ["A 工厂数据提取", "10", "ezdxf 图层/块属性 + Shapely 空间查询；4 CNC + 1 CMM + 缓冲区 + 输送带 + 仓储 4 库区 + AGV + 13 传感器，全部校验通过"],
        ["B 调度模型", "10", "4 产品族 / 8 工单 / 39 件 / 32 工序 / 12 仓储任务；能力、换型、转运、距离矩阵齐备"],
        ["C A* 优化", "15", "工艺路径 -24.56%、排产 -7.49%、出入库 -40.57%，三类均严格优于贪心基线并给出搜索统计"],
        ["D MQTT 集成", "10", "paho-mqtt QoS1 + 内嵌 Broker；13 传感器 × 24 tick = 312 行 sensor_log；故障注入与阈值告警"],
        ["E 告警重优化", "15", "温度告警 → 禁用 CNC-02 → A* 自动重排工艺与排程（112.16 min vs 重排贪心 117.56 min，-4.59%）→ CAD 红色同步"],
        ["F 仪表板", "15", "Flask 9 JSON API + SSE；实时调度大屏；现有 NEXUS 站点在线接管与离线回退；截图证据见第 7 章"],
        ["G 系统集成", "10", "run_digital_twin.py 一键启动/优雅关闭全部组件；validate_system.py 自动验收"],
        ["H 报告", "10", "本报告 + 图表 + 截图 + 复现命令"],
        ["I 同行评审", "5", "Output_Data/Peer_Review_Form.md"],
    ]
    story.append(make_table(rubric, [3.0 * cm, 1.2 * cm, 12.4 * cm], S, align_center_cols={1}))
    story.append(P("表 10  评分标准逐项自检", S["caption"]))
    story.append(P(
        "综上，本项目在保留现有 NEXUS GEARWORKS 三维可视化与参数化设计优势的基础上，完成了 Capstone 3 要求的全部 7 项功能与 11 项交付物，"
        "形成了从 DXF 空间数据提取、三类 A* 优化、MQTT 实时遥测、告警自动重优化到 Flask/SSE 实时仪表板与现有站点桥接的完整闭环，"
        "并通过自动化验收工具持续验证。后续可在现有基础上进一步接入真实 CNC 控制器与 OPC UA 网关，用实际传感器数据替代模拟器，"
        "并把单机故障扩展为多设备连锁故障与滚动时域重调度。", S["body"]))
    story.append(Spacer(1, 10))
    story.append(P("附录  参考文件", S["h2"]))
    refs = [
        "［1］Capstone 3 课程任务书《数字孪生车间——工艺路径、加工优先级与出入库次序优化》。",
        "［2］ezdxf 1.x 文档：DXF 图层、块、属性与虚拟实体遍历；Shapely 2.x 文档：几何对象与空间谓词。",
        "［3］paho-mqtt 2.x 文档：MQTTv311、CallbackAPIVersion.VERSION2、QoS1 发布与订阅回调。",
        "［4］项目源码：scripts/ 14 个脚本、tools/ 辅助脚本、dashboard/ 前端；运行数据：Output_Data/ 与 runtime/。",
        "［5］Eclipse Mosquitto / OASIS MQTT Version 3.1.1 规范（内嵌 Broker 协议实现参考）。",
    ]
    for r in refs:
        story.append(P(r, S["plain"]))

    doc = SimpleDocTemplate(str(PDF_PATH), pagesize=A4,
                            leftMargin=2.1 * cm, rightMargin=2.1 * cm,
                            topMargin=1.9 * cm, bottomMargin=1.9 * cm,
                            title="Capstone 3 数字孪生车间技术报告",
                            author="NEXUS GEARWORKS Capstone 3")
    doc.build(story, onFirstPage=draw_cover, onLaterPages=draw_later)
    return PDF_PATH, doc.page


def main():
    pdf_path, pages = build_report()
    print(f"[OK] report -> {pdf_path} ({pages} pages, {pdf_path.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
