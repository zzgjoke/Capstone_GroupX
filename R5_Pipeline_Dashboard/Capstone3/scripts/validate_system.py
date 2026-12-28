#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Capstone 3 acceptance validator.

Runs 40+ automated checks covering all 7 functions, the 11 deliverables and the
A* / greedy comparisons, then writes a human-readable Chinese report:
    Output_Data/validation_report.txt

Runtime validation:
    python scripts/validate_system.py
Final validation including PDF / MP4 / peer-review:
    python scripts/validate_system.py --require-docs
Exit code 0 only when every required check passes.
"""
from __future__ import annotations

import argparse
import csv
import importlib
import json
import py_compile
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
OUT = ROOT / "Output_Data"
RUNTIME = ROOT / "runtime"
CAD = ROOT / "CAD_Models"
REPORT_PATH = OUT / "validation_report.txt"
EXPECTED_SCRIPTS = [
    "extract_factory.py", "data_model.py", "astar_core.py", "process_optimizer.py",
    "schedule_optimizer.py", "warehouse_optimizer.py", "mqtt_broker.py", "mqtt_simulator.py",
    "mqtt_processor.py", "alarm_replan.py", "cad_sync.py", "dashboard_server.py",
    "validate_system.py", "run_digital_twin.py",
]
DELIVERABLES = [
    ("factory_data.json", "工厂布局空间数据"),
    ("process_plan.csv", "A* 工艺路径计划"),
    ("schedule.csv", "A* 生产调度排程"),
    ("warehouse_sequence.csv", "A* 成品出入库序列"),
    ("sensor_log.csv", "MQTT 传感器日志"),
    ("replan_log.csv", "告警禁用与自动重优化日志"),
    ("validation_report.txt", "系统验证报告"),
    ("scripts/", "14 个 Python 核心脚本"),
    ("digital_twin_demo.mp4", "30 秒数字孪生演示视频"),
    ("Capstone3_Report.pdf", "中文技术报告"),
    ("Peer_Review_Form.md", "同行评审表"),
]


def now() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_csv(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


class Validator:
    def __init__(self, require_docs: bool = False):
        self.require_docs = require_docs
        self.checks: list[dict] = []
        self.metrics: dict[str, str] = {}

    def add(self, cid: str, category: str, desc: str, ok: bool, detail: str = "", *, warn_only: bool = False):
        status = "PASS" if ok else ("WARN" if warn_only else "FAIL")
        self.checks.append({"id": cid, "category": category, "desc": desc,
                            "status": status, "detail": detail})
        return ok

    def warn(self, cid: str, category: str, desc: str, detail: str):
        self.checks.append({"id": cid, "category": category, "desc": desc,
                            "status": "WARN", "detail": detail})

    # ------------------------------------------------------------------
    def run(self) -> int:
        self.check_structure()
        factory = self.check_factory()
        summary = self.check_optimizers(factory)
        self.check_mqtt_and_replan(factory, summary)
        self.check_cad()
        self.check_dashboard()
        self.check_site_modules()
        self.check_orchestration()
        self.check_docs()
        self.write_report()
        return 0 if all(c["status"] != "FAIL" for c in self.checks) else 1

    def check_structure(self):
        actual = sorted(p.name for p in SCRIPTS.glob("*.py"))
        self.add("S-01", "工程结构", f"scripts/ 恰好包含 14 个核心 Python 脚本（实际 {len(actual)} 个）",
                 actual == sorted(EXPECTED_SCRIPTS),
                 ", ".join(actual) if actual != sorted(EXPECTED_SCRIPTS) else "数量=14，与课程交付清单一致")
        bad = []
        for name in actual:
            try:
                py_compile.compile(str(SCRIPTS / name), doraise=True)
            except Exception as exc:  # noqa: BLE001
                bad.append(f"{name}: {exc}")
        self.add("S-02", "工程结构", "全部核心脚本语法编译通过", not bad, "；".join(bad) if bad else f"{len(actual)}/{len(actual)} compiled")

        deps = ["ezdxf", "shapely", "paho.mqtt.client", "numpy", "matplotlib", "flask", "reportlab", "imageio", "imageio_ffmpeg"]
        missing = []
        for name in deps:
            try:
                importlib.import_module(name)
            except Exception as exc:  # noqa: BLE001
                missing.append(f"{name}: {exc}")
        self.add("S-03", "技术栈", "ezdxf / shapely / paho-mqtt / numpy / matplotlib / Flask / reportlab / imageio 均可导入",
                 not missing, "；".join(missing) if missing else "课程要求的技术栈全部可用（另含 pyautocad 可选 COM 同步）")

        missing_files = [f for f, _ in DELIVERABLES if not (OUT / f.replace("scripts/", "") if f.startswith("scripts/") else OUT / f).exists()
                         and not (f == "scripts/" and SCRIPTS.exists())]
        # root-level copies are also accepted for PDF/MP4/peer review
        def exists_deliv(fname: str) -> bool:
            if fname == "scripts/":
                return len(list(SCRIPTS.glob("*.py"))) == 14
            return (OUT / fname).exists() or (ROOT / fname).exists()
        missing_files = [f for f, _ in DELIVERABLES if not exists_deliv(f)]
        if self.require_docs:
            self.add("S-04", "交付物", "11 项课程交付物全部存在", not missing_files,
                     "缺失: " + ", ".join(missing_files) if missing_files else "11/11 项存在（Output_Data 与 Capstone3 根目录）")
            docs_missing = [f for f in ("digital_twin_demo.mp4", "Capstone3_Report.pdf", "Peer_Review_Form.md") if not exists_deliv(f)]
            self.add("S-05", "交付物", "文档类交付物已生成", not docs_missing,
                     "缺失: " + ", ".join(docs_missing) if docs_missing else "MP4 / PDF / Peer_Review_Form.md 均存在")
        else:
            self.add("S-04", "交付物", "运行时 8 项核心数据/脚本交付物存在（文档类待最终生成）",
                     all(exists_deliv(f) for f, _ in DELIVERABLES[:8]),
                     "缺失: " + ", ".join(f for f, _ in DELIVERABLES[:8] if not exists_deliv(f)) or "核心交付物齐备")
            docs_missing = [f for f in ("digital_twin_demo.mp4", "Capstone3_Report.pdf", "Peer_Review_Form.md") if not exists_deliv(f)]
            if docs_missing:
                self.warn("S-05", "交付物", "文档类交付物状态（运行 --require-docs 时为硬性检查）", "尚未生成: " + ", ".join(docs_missing))
            else:
                self.add("S-05", "交付物", "文档类交付物已生成", True, "MP4 / PDF / Peer_Review_Form.md 均存在")

        for name in ("factory_data.json", "process_plan.csv", "schedule.csv", "warehouse_sequence.csv",
                     "sensor_log.csv", "replan_log.csv"):
            p = OUT / name
            self.add(f"S-{6 + len(self.checks) % 90:02d}", "交付物", f"Output_Data/{name} 存在且非空",
                     p.exists() and p.stat().st_size > 100, f"{p.stat().st_size} bytes" if p.exists() else "文件不存在")

        # ---- 模块划分三原则：单一职责 / 松耦合（文件+CLI 契约）/ 可独立单元测试 ----
        forbidden = {
            "mqtt_processor.py": ["import alarm_replan", "from alarm_replan", "alarm_replan.execute_replan"],
            "alarm_replan.py": [
                "import process_optimizer", "from process_optimizer", "process_optimizer.optimize_process",
                "import schedule_optimizer", "from schedule_optimizer", "schedule_optimizer.optimize_schedule",
            ],
            "run_digital_twin.py": [
                "import mqtt_broker", "from mqtt_broker", "import dashboard_server", "from dashboard_server",
                "import mqtt_processor", "from mqtt_processor", "import mqtt_simulator", "from mqtt_simulator",
                "import cad_sync", "from cad_sync", "import alarm_replan", "from alarm_replan",
            ],
        }
        findings = []
        for name, patterns in forbidden.items():
            src = (SCRIPTS / name).read_text(encoding="utf-8")
            for pat in patterns:
                if pat in src:
                    findings.append(f"{name}: {pat}")
        self.add("S-07", "工程结构", "模块间松耦合：业务脚本不直接 import/调用其它模块内部函数，仅通过子进程 CLI + JSON/CSV 文件契约传数据",
                 not findings,
                 "；".join(findings) if findings else
                 "mqtt_processor→alarm_replan、alarm_replan→process/schedule_optimizer、run_digital_twin→组件 均为 CLI 子进程 + JSON/CSV 契约")

        tests_dir = ROOT / "tests"
        test_files = sorted(p.name for p in tests_dir.glob("test_*.py")) if tests_dir.exists() else []
        ut_ok, ut_detail = False, "tests/ 目录缺失"
        if test_files:
            try:
                proc = subprocess.run(
                    [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-q"],
                    cwd=str(ROOT), capture_output=True, text=True, timeout=300,
                )
                tail = (proc.stderr or proc.stdout or "").strip().splitlines()
                summary_line = tail[-1] if tail else ""
                ran_line = next((ln for ln in reversed(tail) if ln.startswith("Ran ")), "")
                ut_ok = proc.returncode == 0
                ut_detail = f"{len(test_files)} 个测试文件；{ran_line}；{summary_line}" if ut_ok else \
                    f"returncode={proc.returncode}; {(proc.stderr or proc.stdout or '')[-400:]}"
            except Exception as exc:  # noqa: BLE001
                ut_detail = f"unittest 执行异常: {exc}"
        self.add("S-08", "工程结构", "每个模块可脱离 AutoCAD/网络独立单元测试（Capstone3/tests，unittest 自动发现）",
                 ut_ok, ut_detail)

    def check_factory(self) -> dict:
        try:
            f = read_json(OUT / "factory_data.json")
        except Exception as exc:  # noqa: BLE001
            self.add("A-00", "A 工厂数据提取", "factory_data.json 可解析", False, str(exc))
            return {}
        self.add("A-00", "A 工厂数据提取", "factory_data.json 可解析且 schema=capstone3.factory.v2",
                 f.get("schema_version") == "capstone3.factory.v2", str(f.get("schema_version")))
        ss = f.get("spatial_summary", {})
        self.add("A-01", "A 工厂数据提取", "从 DXF 提取 4 台 CNC 加工中心", ss.get("cnc_count") == 4 and len(f.get("machines", [])) == 4,
                 f"CNC={ss.get('cnc_count')} ids={[m['id'] for m in f.get('machines', [])]}")
        self.add("A-02", "A 工厂数据提取", "提取 1 个 CMM 三坐标质检站", ss.get("inspection_count") == 1 and f.get("inspection", [{}])[0].get("id") == "CMM-01",
                 str([m["id"] for m in f.get("inspection", [])]))
        areas = f.get("areas", {})
        needed = [k for k in ("raw_buffer", "conveyor", "warehouse", "agv_depot") if k in areas]
        self.add("A-03", "A 工厂数据提取", "提取原料缓冲区 / 成品输送带 / 仓储区 / AGV 待命点",
                 len(needed) == 4, f"areas={needed}, zones={[z['id'] for z in areas.get('warehouse_zones', [])]}")
        self.add("A-04", "A 工厂数据提取", "提取仓储区 4 个库位分区 WH-A..WH-D",
                 len(areas.get("warehouse_zones", [])) == 4, str([z["id"] for z in areas.get("warehouse_zones", [])]))
        self.add("A-05", "A 工厂数据提取", "提取 ≥10 个带阈值/单位的传感器块属性点", ss.get("sensor_count", 0) >= 10 and len(f.get("sensors", [])) == 13,
                 f"sensors={ss.get('sensor_count')}")
        self.add("A-06", "A 工厂数据提取", "Shapely 空间查询：全部传感器位于目标设备/区域占地内",
                 ss.get("all_sensors_inside_target") is True and ss.get("sensors_inside_building") == 13,
                 f"inside_target={ss.get('all_sensors_inside_target')} inside_building={ss.get('sensors_inside_building')}/13")
        self.add("A-07", "A 工厂数据提取", "Shapely 空间查询：4 台 CNC 占地无重叠", ss.get("machine_overlaps") == [],
                 f"overlaps={ss.get('machine_overlaps')}")
        self.add("A-08", "A 工厂数据提取", "DXF 图层/块属性可追溯（MACHINE/INSPECTION/BUFFER/CONVEYOR/WAREHOUSE/SENSOR）",
                 all(k in f.get("layer_entity_counts", {}) for k in ("MACHINE", "INSPECTION", "BUFFER", "CONVEYOR", "WAREHOUSE", "WAREHOUSE_ZONE", "SENSOR")),
                 f"layers={len(f.get('layer_entity_counts', {}))} entities")
        self.add("A-09", "A 工厂数据提取", "数据模型包含 8 工单 / 4 产品族 / 12 仓储任务 / 转运矩阵",
                 len(f.get("work_orders", [])) == 8 and len(f.get("warehouse_tasks", [])) == 12 and len(f.get("process_model", {}).get("families", {})) == 4,
                 f"orders={len(f.get('work_orders', []))} pieces={f.get('kpi_baseline', {}).get('planned_pieces')} tasks={len(f.get('warehouse_tasks', []))}")
        self.metrics["布局尺寸"] = f"{f.get('layout', {}).get('width_m')} m × {f.get('layout', {}).get('height_m')} m"
        self.metrics["设备"] = "4×CNC + 1×CMM + 原料缓冲区 + 成品输送带 + 仓储区(4 库区) + AGV 待命点"
        self.metrics["传感器"] = f"{ss.get('sensor_count')} 点，全部空间包含校验通过"
        return f

    def check_optimizers(self, factory: dict) -> dict:
        try:
            summary = read_json(RUNTIME / "optimization_summary.json")
        except Exception as exc:  # noqa: BLE001
            self.add("B-00", "B/C A* 优化", "optimization_summary.json 可解析", False, str(exc))
            return {}
        # --- process ---
        p = summary.get("process_route", {})
        proc_rows = read_csv(OUT / "process_plan.csv") if (OUT / "process_plan.csv").exists() else []
        ok_proc = p.get("astar_cost", 1e9) < p.get("baseline_cost", -1)
        self.add("B-01", "B 工艺数据模型", "process_plan.csv 覆盖 8 工单 × 4 工序 = 32 行", len(proc_rows) == 32,
                 f"rows={len(proc_rows)}")
        ops_by_order = {}
        bad_m = []
        for r in proc_rows:
            ops_by_order.setdefault(r["order_id"], []).append(r["operation"])
            if r["operation"] in ("OP10", "OP20"):
                elig = next((o["eligible"] for o in factory.get("process_model", {}).get("operations", []) if o["code"] == r["operation"]), [])
                if r["machine_id"] not in elig:
                    bad_m.append(f"{r['order_id']}:{r['operation']}={r['machine_id']}")
        self.add("B-02", "B 工艺数据模型", "工艺路线满足设备能力约束（OP10∈CNC01/02/03，OP20∈CNC02/03/04，OP30=CMM-01，OP40=CONV-01）",
                 not bad_m and len(ops_by_order) == 8 and all(v == ["OP10", "OP20", "OP30", "OP40"] for v in ops_by_order.values()),
                 "；".join(bad_m) or "8 工单全部满足 OP10→OP20→OP30→OP40")
        self.add("C-01", "C A* 工艺路径优化", "A* 工艺总代价严格优于贪心基线",
                 ok_proc, f"A*={p.get('astar_cost')} min < 贪心={p.get('baseline_cost')} min，节省 {p.get('saving')} min（{p.get('improvement_pct')}%）；"
                          f"A* 路线={p.get('astar_routes')}，负载={p.get('cnc_loads_min')}")
        self.metrics["工艺路径优化"] = f"A* {p.get('astar_cost')} min vs 贪心 {p.get('baseline_cost')} min（-{p.get('improvement_pct')}%）"
        # --- schedule ---
        s = summary.get("schedule", {})
        sched_rows = read_csv(OUT / "schedule.csv") if (OUT / "schedule.csv").exists() else []
        ok_sched = s.get("astar_makespan_min", 1e9) < s.get("baseline_makespan_min", -1)
        self.add("C-02", "C A* 生产调度优化", "schedule.csv 覆盖 8 工单 × 4 工序 = 32 行，且时间连续合法",
                 len(sched_rows) == 32 and all(float(r["end_min"]) > float(r["start_min"]) for r in sched_rows),
                 f"rows={len(sched_rows)}")
        max_end = max((float(r["end_min"]) for r in sched_rows), default=-1)
        self.add("C-03", "C A* 生产调度优化", "A* 排产 makespan 严格优于 EDD 贪心基线",
                 ok_sched and abs(max_end - s.get("astar_makespan_min", -2)) < 0.05,
                 f"A*={s.get('astar_makespan_min')} min < 贪心 EDD={s.get('baseline_makespan_min')} min，节省 {s.get('saving_min')} min（{s.get('improvement_pct')}%）；"
                 f"展开 {s.get('astar_stats', {}).get('expanded')} 状态；顺序={s.get('astar_sequence')}")
        self.add("C-04", "C A* 生产调度优化", "A* 调度搜索统计有效（使用优先队列+启发式，展开状态数 > 100）",
                 s.get("astar_stats", {}).get("expanded", 0) > 100,
                 f"expanded={s.get('astar_stats', {}).get('expanded')}, generated={s.get('astar_stats', {}).get('generated')}")
        self.metrics["生产调度优化"] = f"A* {s.get('astar_makespan_min')} min vs EDD 贪心 {s.get('baseline_makespan_min')} min（-{s.get('improvement_pct')}%）"
        # --- warehouse ---
        w = summary.get("warehouse_sequence", {})
        wh_rows = read_csv(OUT / "warehouse_sequence.csv") if (OUT / "warehouse_sequence.csv").exists() else []
        ok_wh = w.get("astar_total_cost_m", 1e9) < w.get("baseline_total_cost_m", -1)
        seq_ids = [r["task_id"] for r in wh_rows]
        self.add("C-05", "C A* 仓储出入库优化", "warehouse_sequence.csv 为 12 个任务的合法全排列（6 入库 + 6 出库）",
                 len(wh_rows) == 12 and len(set(seq_ids)) == 12 and [int(r["sequence"]) for r in wh_rows] == list(range(1, 13))
                 and sum(1 for r in wh_rows if r["type"] == "INBOUND") == 6 and sum(1 for r in wh_rows if r["type"] == "OUTBOUND") == 6,
                 f"rows={len(wh_rows)} unique={len(set(seq_ids))} type=6/6")
        self.add("C-06", "C A* 仓储出入库优化", "A* AGV/出入库总代价严格优于最近邻贪心基线",
                 ok_wh, f"A*={w.get('astar_total_cost_m')} m < 贪心={w.get('baseline_total_cost_m')} m，节省 {w.get('saving_m')} m（{w.get('improvement_pct')}%）；"
                        f"紧急任务惩罚 A*={w.get('astar_penalty_m')} vs 贪心={w.get('baseline_penalty_m')}；展开 {w.get('astar_stats', {}).get('expanded')} 状态")
        self.metrics["出入库/AGV 优化"] = f"A* {w.get('astar_total_cost_m')} m vs 贪心 {w.get('baseline_total_cost_m')} m（-{w.get('improvement_pct')}%），紧急超期惩罚 {w.get('astar_penalty_m')} m"
        # include replan comparison if present
        try:
            rl = read_csv(OUT / "replan_log.csv")
            if rl:
                ev = rl[0]
                self.metrics["告警重优化"] = f"{ev['event_id']} 禁用 {ev['disabled_machines']}：makespan {ev['old_makespan_min']} → {ev['replanned_makespan_min']} min（重排 A* 优于贪心 {ev['improvement_vs_replan_greedy_pct']}%）"
        except Exception:
            pass
        return summary

    def check_mqtt_and_replan(self, factory: dict, summary: dict):
        try:
            rows = read_csv(OUT / "sensor_log.csv")
        except Exception as exc:  # noqa: BLE001
            self.add("D-00", "D MQTT 集成", "sensor_log.csv 可读取", False, str(exc))
            rows = []
        sensors = {r["sensor_id"] for r in rows}
        self.add("D-01", "D MQTT 集成", "paho-mqtt 发布/订阅遥测日志覆盖 13 个传感器点",
                 len(sensors) == 13, f"sensors={len(sensors)} rows={len(rows)}")
        self.add("D-02", "D MQTT 集成", "遥测日志包含完整多轮采样（≥13×20=260 行）", len(rows) >= 260,
                 f"rows={len(rows)}（期望 13×24=312）")
        alarm_rows = [r for r in rows if r.get("threshold_exceeded") == "TRUE" or r.get("alarm_state") == "ALARM"]
        injected = [r for r in rows if r.get("fault_injected") == "TRUE"]
        self.add("D-03", "D MQTT 集成", "遥测中注入并检出 CNC-02 温度/振动超阈值告警",
                 len(alarm_rows) > 0 and any(r["target_id"] == "CNC-02" for r in alarm_rows)
                 and any(r["metric"] == "temperature" for r in alarm_rows) and any(r["metric"] == "vibration" for r in alarm_rows),
                 f"ALARM 行={len(alarm_rows)}（温度 {sum(1 for r in alarm_rows if r['metric']=='temperature')}，振动 {sum(1 for r in alarm_rows if r['metric']=='vibration')}），注入故障行={len(injected)}")
        self.metrics["MQTT 遥测"] = f"{len(rows)} 行 × 13 传感器，CNC-02 注入故障后 {len(alarm_rows)} 条超阈值记录"

        if not (OUT / "replan_log.csv").exists():
            self.add("E-01", "E 告警重优化", "replan_log.csv 存在", False, "缺失")
            return
        replans = read_csv(OUT / "replan_log.csv")
        self.add("E-01", "E 告警重优化", "阈值告警触发自动重优化并写入 replan_log.csv", len(replans) >= 1,
                 f"events={len(replans)}")
        if not replans:
            return
        ev = replans[0]
        self.add("E-02", "E 告警重优化", "告警设备被禁用（CNC-02 ∈ disabled_machines）且动作=禁用+重优化",
                 "CNC-02" in ev.get("disabled_machines", "") and "REOPTIMIZE" in ev.get("action", ""),
                 f"event={ev.get('event_id')} trigger={ev.get('trigger_sensor')} {ev.get('trigger_metric')}={ev.get('trigger_value')}>{ev.get('threshold')} disabled={ev.get('disabled_machines')}")
        replan_rows = read_csv(OUT / "schedule_replanned.csv") if (OUT / "schedule_replanned.csv").exists() else []
        self.add("E-03", "E 告警重优化", "自动重优化后重新生成 process_plan_replanned.csv 与 schedule_replanned.csv，且 CNC-02 不再被分配任何工序",
                 (OUT / "process_plan_replanned.csv").exists() and len(replan_rows) == 32
                 and all(r["machine_id"] != "CNC-02" for r in replan_rows),
                 f"replanned schedule rows={len(replan_rows)}, CNC-02 assignments={sum(1 for r in replan_rows if r['machine_id']=='CNC-02')}")
        try:
            new_astar = float(ev["replanned_makespan_min"]); new_greedy = float(ev["replan_baseline_greedy_makespan_min"])
            ok = new_astar < new_greedy
        except Exception:
            new_astar = new_greedy = -1; ok = False
        self.add("E-04", "E 告警重优化", "重优化同样使用 A* 并严格优于重排贪心基线",
                 ok, f"重排 A*={new_astar} min < 重排贪心={new_greedy} min；影响工单={ev.get('affected_orders')}")
        try:
            state = read_json(RUNTIME / "state.json")
            m = {x["id"]: x for x in state.get("machines", [])}
            ok_state = (m.get("CNC-02", {}).get("status") == "DISABLED" and m["CNC-02"].get("enabled") is False
                        and "CNC-02" in state.get("disabled_machines", []) and state.get("phase") == "COMPLETE"
                        and state.get("replan", {}).get("count", 0) >= 1)
            self.add("E-05", "E 告警重优化", "运行时状态：CNC-02=DISABLED、重优化计数≥1、最终阶段=COMPLETE",
                     ok_state, f"phase={state.get('phase')} disabled={state.get('disabled_machines')} replan.count={state.get('replan', {}).get('count')} alarms={len(state.get('alarms', []))}")
            self.add("D-04", "D MQTT 集成", "MQTT 消息序列/告警/状态已写入 runtime/state.json 供 SSE 广播",
                     state.get("sequence", 0) > 100 and state.get("kpis", {}).get("telemetry_rows", 0) >= 260,
                     f"sequence={state.get('sequence')} telemetry_rows={state.get('kpis', {}).get('telemetry_rows')} sensor_online={state.get('kpis', {}).get('sensors_online')}")
        except Exception as exc:  # noqa: BLE001
            self.add("E-05", "E 告警重优化", "运行时状态可读取", False, str(exc))

    def check_cad(self):
        try:
            meta = read_json(RUNTIME / "cad_sync.json")
            live = CAD / "factory_layout_live.dxf"
            import ezdxf
            doc = ezdxf.readfile(live)
            msp = doc.modelspace()
            off_blocks = 0
            for e in msp.query("INSERT"):
                if e.dxf.layer == "STATUS_DISABLED":
                    off_blocks += 1
            texts = [str(e.dxf.text) for e in msp.query("TEXT") if "DISABLED" in str(e.dxf.text) or "LIVE SYNC" in str(e.dxf.text)]
            ok = (live.exists() and "CNC-02" in meta.get("disabled_machines", []) and off_blocks >= 1
                  and len(texts) >= 1 and (OUT / "cad_live_preview.png").exists())
            self.add("F-01", "F/CAD 同步与仪表板", "告警状态同步到实时 CAD DXF（CNC-02 图层/标注变为 DISABLED，生成预览图）", ok,
                     f"live={live.name} blocks_synced={meta.get('blocks_synced')} disabled_blocks={off_blocks} overlay_texts={len(texts)} preview={meta.get('preview_png')}")
        except Exception as exc:  # noqa: BLE001
            self.add("F-01", "F/CAD 同步与仪表板", "实时 CAD DXF 可读取并反映禁用状态", False, str(exc))

    def check_dashboard(self):
        try:
            sys.path.insert(0, str(SCRIPTS))
            dash = importlib.import_module("dashboard_server")
            app = dash.create_app(ROOT)
            client = app.test_client()
            endpoints = ["/api/health", "/api/state", "/api/factory", "/api/optimization", "/api/process",
                         "/api/schedule", "/api/warehouse", "/api/replan", "/api/cad"]
            bad = []
            for ep in endpoints:
                r = client.get(ep)
                if r.status_code != 200:
                    bad.append(f"{ep}:{r.status_code}")
            self.add("F-02", "F 实时仪表板", "Flask REST API 全部端点返回 200（state/factory/optimization/process/schedule/warehouse/replan/cad）",
                     not bad, "；".join(bad) if bad else f"{len(endpoints)} endpoints OK")
            css = client.get("/static/dashboard.css"); js = client.get("/static/dashboard.js"); idx = client.get("/")
            self.add("F-03", "F 实时仪表板", "实时大屏前端资源可访问（/、dashboard.css、dashboard.js，尺寸 > 1 KB）",
                     all(x.status_code == 200 and len(x.data) > 1024 for x in (css, js, idx)),
                     f"index={len(idx.data)}B css={len(css.data)}B js={len(js.data)}B")
            r_stream = client.get("/api/stream", buffered=False)
            first = b""
            try:
                it = iter(r_stream.response)
                first = next(it)
                if isinstance(first, str):
                    first = first.encode("utf-8")
            finally:
                r_stream.close()
            self.add("F-04", "F 实时仪表板", "SSE /api/stream 返回 text/event-stream 并立即推送 state 事件",
                     r_stream.status_code == 200 and "text/event-stream" in r_stream.content_type and b"event: state" in first and b"data:" in first,
                     f"content-type={r_stream.content_type}, first_chunk={len(first)}B")
            # root site bridge integration (existing NEXUS GEARWORKS front-end lives one level above Capstone3)
            site_root = ROOT.parent
            bridge = site_root / "twin-bridge.js"
            site_idx = (site_root / "index.html").read_text(encoding="utf-8", errors="ignore")
            site_js = (site_root / "app.js").read_text(encoding="utf-8", errors="ignore")
            bridge_js = bridge.read_text(encoding="utf-8", errors="ignore") if bridge.exists() else ""
            prog_path = site_root / "desktop-src" / "Program.cs"
            program_cs = prog_path.read_text(encoding="utf-8", errors="ignore") if prog_path.exists() else ""
            auto_start = (
                "EnsureBackendRunning" in program_cs and "dashboard_server.py" in program_cs
                and "ensure-backend" in program_cs and "ensure-backend" in bridge_js
                and ".desktop-dashboard.stop" in program_cs
            )
            launcher = (site_root / "start-live.ps1").exists() and (site_root / "启动实时大屏.cmd").exists()
            self.add("F-05", "F 现有网站集成",
                     "NEXUS 前端接入 twin-bridge.js/css；桌面版自动启动本地实时后端并在退出时关闭自有后端，网页版提供“启动实时大屏.cmd”一键后端，离线保留演示模式",
                     bridge.exists() and (site_root / "twin-bridge.css").exists() and "twin-bridge.js" in site_idx
                     and "twin-bridge.css" in site_idx and "__twinLive" in site_js and "__twinLive" in bridge_js
                     and auto_start and launcher,
                     "index.html + app.js + twin-bridge.js/css 已接入；桌面版自动拉起 dashboard_server.py(:5055) 并响应 ensure-backend；"
                     "根目录提供 start-live.ps1 / 启动实时大屏.cmd；file:// 离线时原演示模式保留")
        except Exception as exc:  # noqa: BLE001
            self.add("F-02", "F 实时仪表板", "Flask REST/SSE 自检", False, str(exc))

    def check_site_modules(self):
        """模块划分三原则（网站侧）：每个 module.js 单一职责、经 host API 松耦合、可离线自测。"""
        try:
            site_root = ROOT.parent
            expected = [("overview", 1), ("flow", 2), ("equipment", 3), ("quality", 4), ("energy", 5)]
            issues = []
            core = site_root / "core" / "nexus-modules.js"
            if not core.exists():
                issues.append("缺少 core/nexus-modules.js")
            else:
                kernel_src = core.read_text(encoding="utf-8", errors="ignore")
                for token in ("createRegistry", "validate", "mountAll", "invoke", "register"):
                    if token not in kernel_src:
                        issues.append(f"内核缺少 {token}")
            index_html = (site_root / "index.html").read_text(encoding="utf-8", errors="ignore")
            if "core/nexus-modules.js" not in index_html:
                issues.append("index.html 未加载模块内核")
            for mid, order in expected:
                manifest_path = site_root / "modules" / mid / "manifest.json"
                module_path = site_root / "modules" / mid / "module.js"
                module_index = site_root / "modules" / mid / "index.html"
                if not manifest_path.exists() or not module_path.exists() or not module_index.exists():
                    issues.append(f"{mid}: 缺少 manifest/module.js/index.html")
                    continue
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                if manifest.get("id") != mid or manifest.get("order") != order:
                    issues.append(f"{mid}: manifest id/order 不一致")
                for key in ("entry", "script", "style", "kernel"):
                    rel = manifest.get(key, "")
                    if not rel or not (site_root / rel).exists():
                        issues.append(f"{mid}: manifest.{key}={rel} 不存在")
                if manifest.get("standalone") is not True:
                    issues.append(f"{mid}: manifest.standalone 非 true")
                src = module_path.read_text(encoding="utf-8", errors="ignore")
                code = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
                code = re.sub(r"//[^\n]*", "", code)
                if not re.search(r"id:\s*['\"]" + re.escape(mid) + r"['\"]", code):
                    issues.append(f"{mid}: module.js 注册 id 不匹配")
                if not re.search(r"order:\s*" + str(order) + r"\b", code):
                    issues.append(f"{mid}: module.js 注册 order 不匹配")
                kernel_calls = set(re.findall(r"NexusModules\.(\w+)", code))
                if kernel_calls - {"register"}:
                    issues.append(f"{mid}: 直接调用内核 API {sorted(kernel_calls - {'register'})}")
                windows = set(re.findall(r"window\.(\w+)", code))
                if windows - {"NexusModules"}:
                    issues.append(f"{mid}: 访问全局对象 {sorted(windows - {'NexusModules'})}")
                if "modules/" in code:
                    issues.append(f"{mid}: 跨模块引用")
                # 单模块页：只加载自身 module.js 并声明 NEXUS_SINGLE_MODULE
                single = module_index.read_text(encoding="utf-8", errors="ignore")
                if f"window.NEXUS_SINGLE_MODULE = '{mid}'" not in single:
                    issues.append(f"{mid}: 单模块页缺少 NEXUS_SINGLE_MODULE")
                loaded = re.findall(r'src="\.\./\.\./modules/([^/]+)/module\.js"', single)
                if loaded != [mid]:
                    issues.append(f"{mid}: 单模块页加载模块 {loaded}")
                for needle in (f"modules/{mid}/module.js", f"modules/{mid}/module.css"):
                    if needle not in index_html:
                        issues.append(f"根 index.html 未引用 {needle}")
            selftest = site_root / "tests" / "modules-test.html"
            if not selftest.exists():
                issues.append("缺少 tests/modules-test.html 离线自测页")
            else:
                test_src = selftest.read_text(encoding="utf-8", errors="ignore")
                for token in ("../core/nexus-modules.js", "createRegistry", "MANIFESTS"):
                    if token not in test_src:
                        issues.append(f"自测页缺少 {token}")
            self.add("F-06", "F 现有网站集成",
                     "网站模块化三原则：5 个模块 manifest 与注册字段一致、仅经 host API 协作（无跨模块/全局泄漏）、单模块页独立加载、tests/modules-test.html 可离线自测",
                     not issues,
                     "；".join(issues) if issues else "overview→flow→equipment→quality→energy · manifest 一致 · 跨模块引用 0 · 离线自测页存在")
        except Exception as exc:  # noqa: BLE001
            self.add("F-06", "F 现有网站集成", "网站模块化结构自检", False, str(exc))

    def check_orchestration(self):
        try:
            res = read_json(RUNTIME / "orchestration_result.json")
            r = res.get("result", {})
            self.add("G-01", "G 系统集成", "run_digital_twin.py 一键编排完成（broker/dashboard/processor/simulator/CAD 全部启动并优雅关闭）",
                     r.get("phase") == "COMPLETE" and r.get("alarms", 0) >= 1 and "CNC-02" in r.get("disabled_machines", []),
                     f"phase={r.get('phase')}, runtime={res.get('duration_s')} s, telemetry={r.get('telemetry_rows')}, replan={(r.get('replan') or {}).get('event_id')}")
        except Exception as exc:  # noqa: BLE001
            self.add("G-01", "G 系统集成", "编排结果 orchestration_result.json 可读取", False, str(exc))
        try:
            code = (SCRIPTS / "run_digital_twin.py").read_text(encoding="utf-8")
            needed = ["build_component_commands", "mqtt_broker.py", "dashboard_server.py", "mqtt_processor.py",
                      "mqtt_simulator.py", "cad_sync.py", "--stop-file", "finally:"]
            self.add("G-02", "G 系统集成", "编排脚本以子进程 + CLI/文件契约启动全部组件并在 finally 中优雅关闭（不直接 import 组件内部类）",
                     all(k in code for k in needed), "cli_components=mqtt_broker/dashboard_server/mqtt_processor/mqtt_simulator/cad_sync + stop-file + finally shutdown")
        except Exception as exc:  # noqa: BLE001
            self.add("G-02", "G 系统集成", "编排脚本检查", False, str(exc))

    def check_docs(self):
        docs = {
            "digital_twin_demo.mp4": (OUT / "digital_twin_demo.mp4", 100_000),
            "Capstone3_Report.pdf": (OUT / "Capstone3_Report.pdf", 30_000),
            "Peer_Review_Form.md": (OUT / "Peer_Review_Form.md", 500),
        }
        for name, (path, min_size) in docs.items():
            # fall back to Capstone3 root copy
            if not path.exists():
                path = ROOT / name
            ok = path.exists() and path.stat().st_size >= min_size
            detail = f"{path.name}: {path.stat().st_size} bytes (min {min_size})" if path.exists() else "文件不存在"
            if self.require_docs:
                self.add("H-" + name[:4], "H/I 文档与评审", f"{name} 存在且大小合理", ok, detail)
            else:
                if ok:
                    self.add("H-" + name[:4], "H/I 文档与评审", f"{name} 已生成", True, detail)
                else:
                    self.warn("H-" + name[:4], "H/I 文档与评审", f"{name}（待最终生成）", detail)
        for name in ("README.md", "Prompt_Log.md", "requirements.txt"):
            p = OUT / name if (OUT / name).exists() else ROOT / name
            if p.exists():
                self.add("H-" + name[:3], "H/I 文档与评审", f"{name} 已提供", True, f"{p}: {p.stat().st_size} bytes")
            elif self.require_docs:
                self.add("H-" + name[:3], "H/I 文档与评审", f"{name} 已提供", False, "缺失")
            else:
                self.warn("H-" + name[:3], "H/I 文档与评审", f"{name}（待最终生成）", "尚未生成")

    def write_report(self):
        total = len(self.checks)
        passed = sum(1 for c in self.checks if c["status"] == "PASS")
        failed = sum(1 for c in self.checks if c["status"] == "FAIL")
        warned = sum(1 for c in self.checks if c["status"] == "WARN")
        lines = []
        lines.append("=" * 80)
        lines.append("CAPSTONE 3 数字孪生车间 — 系统验证报告 / VALIDATION REPORT")
        lines.append("课程：数字孪生车间 — 工艺路径、加工优先级与出入库次序优化")
        lines.append(f"生成时间：{now()}")
        lines.append(f"验证模式：{'最终交付验证（--require-docs）' if self.require_docs else '运行时验证（不含文档硬性检查）'}")
        lines.append(f"结论：{'PASS — 全部必需检查通过' if failed == 0 else 'FAIL — 存在未通过项'}  "
                     f"(PASS={passed}, WARN={warned}, FAIL={failed}, TOTAL={total})")
        lines.append("=" * 80)
        lines.append("")
        lines.append("一、关键指标")
        for k, v in self.metrics.items():
            lines.append(f"  · {k}: {v}")
        lines.append("")
        lines.append("二、逐项检查")
        last_cat = None
        for c in self.checks:
            if c["category"] != last_cat:
                lines.append("")
                lines.append(f"[{c['category']}]")
                last_cat = c["category"]
            lines.append(f"  [{c['status']}] {c['id']}  {c['desc']}")
            if c["detail"]:
                lines.append(f"          {c['detail']}")
        lines.append("")
        lines.append("三、11 项交付物清单")
        for name, desc in DELIVERABLES:
            if name == "scripts/":
                path = SCRIPTS
                ok = len(list(path.glob("*.py"))) == 14
                size = sum(p.stat().st_size for p in path.glob("*.py"))
            else:
                path = OUT / name
                ok = path.exists() and path.stat().st_size > 0
                size = path.stat().st_size if path.exists() else 0
            lines.append(f"  [{'OK' if ok else '--'}] {name:<28} {desc:<22} {size:>10} bytes")
        lines.append("")
        lines.append("四、评分标准对照（满分 100 + 同行评审 5）")
        rubric = [
            ("A 工厂数据提取", "10", "A-01..A-09：ezdxf 图层/块属性 + shapely 空间查询，4 CNC/1 CMM/仓储/13 传感器"),
            ("B 调度模型", "10", "B-01..B-02：8 工单 × 4 工序、4 产品族、设备能力/时间/换型/转运/阈值数据模型"),
            ("C A* 优化", "15", "C-01..C-06：工艺路径 / 生产调度 / 仓储出入库三类 A* 均严格优于贪心基线"),
            ("D MQTT 集成", "10", "D-01..D-04：paho-mqtt 13 传感器多轮发布/订阅 + sensor_log.csv"),
            ("E 告警重优化", "15", "E-01..E-05：CNC-02 超阈值 → 禁用 → A* 自动重排 → replan_log.csv"),
            ("F 仪表板", "15", "F-01..F-05：Flask REST + SSE 实时大屏 + 现有 NEXUS 站点桥接 + CAD 同步"),
            ("G 集成", "10", "G-01..G-02：run_digital_twin.py 一键启动全部组件并优雅关闭"),
            ("H 报告", "10", "Capstone3_Report.pdf 中文技术报告（架构、算法、实验、结果、复现）"),
            ("I 同行评审", "5", "Peer_Review_Form.md 评审表"),
        ]
        for name, score, note in rubric:
            lines.append(f"  {name:<14} {score:>3} 分  {note}")
        lines.append("")
        lines.append("五、复现命令")
        lines.append("  cd E:\\数字孪生车间\\Capstone3")
        lines.append("  python scripts\\run_digital_twin.py")
        lines.append("  python scripts\\validate_system.py --require-docs")
        lines.append("  python tools\\make_report.py")
        lines.append("  python tools\\record_demo.py")
        lines.append("")
        lines.append("说明：本报告由 scripts/validate_system.py 自动生成；FAIL=0 表示系统当前满足 Capstone 3 运行时验收。")
        REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
        REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"[{'PASS' if failed == 0 else 'FAIL'}] validation: PASS={passed} WARN={warned} FAIL={failed} TOTAL={total}")
        print(f"     report -> {REPORT_PATH}")


def run_validation(require_docs: bool = False) -> int:
    return Validator(require_docs=require_docs).run()


def main():
    ap = argparse.ArgumentParser(description="Capstone 3 acceptance validator")
    ap.add_argument("--require-docs", action="store_true", help="also require PDF, MP4, peer review and docs")
    args = ap.parse_args()
    sys.exit(run_validation(require_docs=args.require_docs))


if __name__ == "__main__":
    main()
