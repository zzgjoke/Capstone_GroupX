#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""paho-mqtt telemetry processor, sensor logger, alarm detector -> auto replan.

Single responsibility: turn MQTT telemetry into CSV/JSON contracts.
  * subscribes to twin/shop/sensors/+ (and simulator status),
  * appends every message to Output_Data/R4_MQTT/sensor_log.csv,
  * classifies threshold violations into Output_Data/R4_MQTT/runtime/state.json alarms,
  * when a CNC alarm fires, disables the machine and requests a replan by
    invoking alarm_replan.py as a subprocess (CLI + JSON file contract).
    This module never imports alarm_replan or optimizer internals.

Runtime state is atomically written to Output_Data/R4_MQTT/runtime/state.json for the Flask/SSE
dashboard and CAD sync.  Pure helpers (classify_telemetry, sensor_log_row,
make_initial_state, build_replan_command) are unit-testable without a broker.

Standalone (from repository root):
    python Python_Scripts/R4_MQTT/scripts/mqtt_processor.py --host 127.0.0.1 --port 1883
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

import paho.mqtt.client as mqtt

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
SCRIPTS = ROOT / "scripts"
OUT_DIR = REPO_ROOT / "Output_Data" / "R4_MQTT"
RUNTIME_DIR = OUT_DIR / "runtime"
STATE_PATH = RUNTIME_DIR / "state.json"
SENSOR_LOG = OUT_DIR / "sensor_log.csv"
SUMMARY_PATH = RUNTIME_DIR / "optimization_summary.json"
FACTORY_PATH = OUT_DIR / "factory_data.json"

SENSOR_FIELDS = [
    "timestamp", "tick", "sensor_id", "target_id", "metric", "value", "unit",
    "alarm_high", "threshold_exceeded", "alarm_state", "fault_injected", "topic",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds")


def atomic_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + f".{threading.get_ident()}.tmp")
    data = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp.write_text(data, encoding="utf-8")
    # Windows can briefly deny os.replace while another thread reads state.json.
    for _ in range(40):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(0.02)
    # Last-resort direct write (readers may see one partially written response).
    try:
        path.write_text(data, encoding="utf-8")
    finally:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass


# ---------------------------------------------------------------------------
# Pure helpers (no MQTT client, no disk IO) -> unit-testable in isolation
# ---------------------------------------------------------------------------
def classify_telemetry(msg: dict, sensor: dict | None = None) -> dict:
    """Normalize one telemetry JSON message against its DXF sensor record."""
    sensor = sensor or {}
    sid = msg.get("sensor_id", sensor.get("id", ""))
    target = msg.get("target_id", sensor.get("target_id", ""))
    metric = msg.get("metric", sensor.get("metric", ""))
    value = float(msg.get("value", 0.0))
    threshold = float(msg.get("alarm_high", sensor.get("alarm_high", 0.0) or 0.0))
    unit = msg.get("unit", sensor.get("unit", ""))
    tick = int(msg.get("tick", 0))
    return {
        "timestamp": msg.get("timestamp") or now_iso(),
        "tick": tick,
        "sensor_id": sid,
        "target_id": target,
        "metric": metric,
        "value": value,
        "unit": unit,
        "alarm_high": threshold,
        "exceeded": value > threshold,
        "fault_injected": bool(msg.get("fault_injected", False)),
        "label": msg.get("label", sensor.get("label", sid)),
    }


def sensor_log_row(rec: dict, topic: str) -> dict:
    """Format a normalized telemetry record as one sensor_log.csv row."""
    return {
        "timestamp": rec["timestamp"],
        "tick": rec["tick"],
        "sensor_id": rec["sensor_id"],
        "target_id": rec["target_id"],
        "metric": rec["metric"],
        "value": f"{rec['value']:.2f}",
        "unit": rec["unit"],
        "alarm_high": f"{rec['alarm_high']:.2f}",
        "threshold_exceeded": str(rec["exceeded"]).upper(),
        "alarm_state": "ALARM" if rec["exceeded"] else "OK",
        "fault_injected": str(rec["fault_injected"]).upper(),
        "topic": topic,
    }


def make_initial_state(factory: dict, summary: dict) -> dict:
    loads = summary.get("process_route", {}).get("cnc_loads_min", {})
    machines = []
    for m in factory["machines"] + factory["inspection"]:
        machines.append({
            "id": m["id"],
            "type": m["type"],
            "name": m["name"],
            "layer": m.get("layer", ""),
            "center_m": m["center_m"],
            "sensors": m.get("sensors", []),
            "status": "RUNNING",
            "enabled": True,
            "color": "#22c55e" if m["type"] == "CNC" else "#38bdf8",
            "load_min": round(float(loads.get(m["id"], 0.0)), 2),
            "alarm_reason": "",
        })
    sched = summary.get("schedule", {})
    proc = summary.get("process_route", {})
    wh = summary.get("warehouse_sequence", {})
    return {
        "schema_version": "capstone3.runtime.v1",
        "sequence": 0,
        "updated_at": now_iso(),
        "phase": "STARTING",
        "last_event": "runtime initialized, waiting for MQTT telemetry",
        "mqtt": {"host": "", "port": 0, "connected": False, "messages": 0, "errors": []},
        "factory": {
            "layout": factory.get("layout", {}),
            "areas": factory.get("areas", {}),
            "sensor_count": len(factory.get("sensors", [])),
            "cnc_count": sum(1 for m in factory.get("machines", []) if m.get("type") == "CNC"),
        },
        "machines": machines,
        "sensors": {},
        "alarms": [],
        "disabled_machines": [],
        "replan": {"count": 0, "last": None},
        "optimization": {
            "process_cost_min": proc.get("astar_cost"),
            "process_baseline_cost_min": proc.get("baseline_cost"),
            "baseline_routes": proc.get("astar_routes", {}),
            "schedule_makespan_min": sched.get("astar_makespan_min"),
            "schedule_baseline_makespan_min": sched.get("baseline_makespan_min"),
            "astar_sequence": sched.get("astar_sequence", []),
            "warehouse_cost_m": wh.get("astar_total_cost_m"),
            "warehouse_baseline_cost_m": wh.get("baseline_total_cost_m"),
        },
        "kpis": {
            "orders": len(factory.get("work_orders", [])),
            "pieces": sum(int(o.get("qty", 0)) for o in factory.get("work_orders", [])),
            "sensors_online": 0,
            "alarms_total": 0,
            "alarms_active": 0,
            "telemetry_rows": 0,
            "disabled_machines": 0,
            "schedule_makespan_min": sched.get("astar_makespan_min"),
            "replanned_makespan_min": None,
            "planned_pieces": sum(int(o.get("qty", 0)) for o in factory.get("work_orders", [])),
        },
        "replan_log": [],
    }


def build_replan_command(
    *,
    target_device: str,
    trigger: dict,
    extra_disabled: set[str] | None = None,
    out_dir: Path = OUT_DIR,
    result_json: Path,
    summary_path: Path | None = None,
    python: str = sys.executable,
    scripts_dir: Path = SCRIPTS,
) -> list[str]:
    """CLI contract for alarm_replan.py (pure command builder, no execution)."""
    trigger = trigger or {}
    cmd = [
        python, str(Path(scripts_dir) / "alarm_replan.py"),
        "--device", target_device,
        "--sensor", str(trigger.get("sensor_id", target_device)),
        "--metric", str(trigger.get("metric", "auto")),
        "--value", str(trigger.get("value", "")),
        "--threshold", str(trigger.get("threshold", "")),
        "--extra-disabled", ",".join(sorted(extra_disabled or set())),
        "--out-dir", str(out_dir),
        "--result-json", str(result_json),
    ]
    if summary_path is not None:
        cmd += ["--summary", str(summary_path)]
    return cmd


def default_replan_runner(cmd: list[str]) -> None:
    """Run alarm_replan CLI in a child process; raise with diagnostics on failure."""
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()[-600:]
        raise RuntimeError(f"alarm_replan failed ({proc.returncode}): {detail}")


def initialize_runtime(
    reset_replan: bool = True,
    *,
    factory_path: Path = FACTORY_PATH,
    summary_path: Path = SUMMARY_PATH,
    state_path: Path = STATE_PATH,
    out_dir: Path = OUT_DIR,
) -> dict:
    factory_path = Path(factory_path)
    summary_path = Path(summary_path)
    state_path = Path(state_path)
    out_dir = Path(out_dir)
    factory = json.loads(factory_path.read_text(encoding="utf-8"))
    summary = json.loads(summary_path.read_text(encoding="utf-8")) if summary_path.exists() else {}
    state = make_initial_state(factory, summary)
    atomic_json(state_path, state)
    out_dir.mkdir(parents=True, exist_ok=True)
    with (out_dir / "sensor_log.csv").open("w", newline="", encoding="utf-8-sig") as fh:
        csv.DictWriter(fh, fieldnames=SENSOR_FIELDS).writeheader()
    if reset_replan:
        log = out_dir / "replan_log.csv"
        if log.exists():
            log.unlink()
    return state


class MQTTTelemetryProcessor:
    def __init__(
        self,
        host: str = "127.0.0.1",
        port: int = 1883,
        auto_replan: bool = True,
        reset_outputs: bool = True,
        state_path: Path | None = None,
        *,
        out_dir: Path = OUT_DIR,
        runtime_dir: Path = RUNTIME_DIR,
        factory_path: Path | None = None,
        summary_path: Path | None = None,
        replan_runner: Callable[[list[str]], None] | None = None,
        replan_scripts_dir: Path = SCRIPTS,
    ):
        self.host = host
        self.port = int(port)
        self.auto_replan = auto_replan
        self.out_dir = Path(out_dir)
        self.runtime_dir = Path(runtime_dir)
        self.state_path = Path(state_path) if state_path is not None else self.runtime_dir / "state.json"
        self.factory_path = Path(factory_path) if factory_path is not None else self.out_dir / "factory_data.json"
        self.summary_path = Path(summary_path) if summary_path is not None else self.runtime_dir / "optimization_summary.json"
        self.sensor_log = self.out_dir / "sensor_log.csv"
        self.replan_result_path = self.runtime_dir / "replan_result.json"
        self.replan_scripts_dir = Path(replan_scripts_dir)
        self.replan_runner = replan_runner or default_replan_runner
        self.factory = json.loads(self.factory_path.read_text(encoding="utf-8"))
        self.summary = json.loads(self.summary_path.read_text(encoding="utf-8")) if self.summary_path.exists() else {}
        if reset_outputs:
            self.state = initialize_runtime(
                reset_replan=True, factory_path=self.factory_path, summary_path=self.summary_path,
                state_path=self.state_path, out_dir=self.out_dir,
            )
        else:
            self.state = self._load_state()
        self.state["mqtt"]["host"] = host
        self.state["mqtt"]["port"] = self.port
        self.client: mqtt.Client | None = None
        self._connected = threading.Event()
        self._subscribed = threading.Event()
        self._lock = threading.RLock()
        self.running = False
        self.sensor_by_id = {s["id"]: s for s in self.factory["sensors"]}
        self._alarm_active: dict[str, bool] = {}
        self._alarm_by_sensor: dict[str, dict] = {}
        self._seq = int(self.state.get("sequence", 0))
        self._rows = 0
        self.sim_complete = threading.Event()
        self._write_state()

    def _load_state(self) -> dict:
        if self.state_path.exists():
            try:
                return json.loads(self.state_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        return make_initial_state(self.factory, self.summary)

    # ---- paho callbacks -------------------------------------------------
    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        if not reason_code.is_failure:
            client.subscribe("twin/shop/sensors/+", qos=0)
            client.subscribe("twin/shop/sim/status", qos=0)
            self._connected.set()
            with self._lock:
                self.state["mqtt"]["connected"] = True
                self.state["phase"] = "RUNNING"
                self.state["last_event"] = "MQTT subscriber connected; listening twin/shop/sensors/+"
                self._write_state()

    def _on_subscribe(self, client, userdata, mid, reason_code_list, properties=None):
        # paho 2.x callback signature: fired when SUBACK is received
        self._subscribed.set()

    def _on_disconnect(self, client, userdata, flags, reason_code, properties=None):
        self._connected.clear()
        with self._lock:
            self.state["mqtt"]["connected"] = False
            if self.state.get("phase") != "COMPLETE":
                self.state["last_event"] = "MQTT subscriber disconnected"

    def _on_message(self, client, userdata, msg):
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            with self._lock:
                self.state["mqtt"]["errors"].append(f"bad payload on {msg.topic}: {exc}")
            return
        with self._lock:
            if msg.topic == "twin/shop/sim/status":
                self._handle_sim_status(payload)
                return
            self._handle_telemetry(msg.topic, payload)
            self.state["mqtt"]["messages"] += 1
            self._write_state()

    # ---- processing -----------------------------------------------------
    def _handle_sim_status(self, payload: dict) -> None:
        status = payload.get("state")
        if status == "STARTED":
            self.state["phase"] = "RUNNING"
            self.state["last_event"] = f"simulator started: {payload.get('ticks')} ticks × {payload.get('interval_s')} s"
        elif status == "COMPLETE":
            if self.state["phase"] != "ALARM_REPLAN":
                self.state["phase"] = "COMPLETE"
            self.state["last_event"] = "simulation complete; telemetry stream closed"
            self.sim_complete.set()
            self._write_state()

    def _handle_telemetry(self, topic: str, msg: dict) -> None:
        sensor = self.sensor_by_id.get(msg.get("sensor_id", ""), {})
        rec = classify_telemetry(msg, sensor)
        sid, target, metric = rec["sensor_id"], rec["target_id"], rec["metric"]
        value, threshold, unit, ts = rec["value"], rec["alarm_high"], rec["unit"], rec["timestamp"]

        self._rows += 1
        with self.sensor_log.open("a", newline="", encoding="utf-8-sig") as fh:
            csv.DictWriter(fh, fieldnames=SENSOR_FIELDS).writerow(sensor_log_row(rec, topic))

        self.state["sensors"][sid] = {
            "sensor_id": sid, "target_id": target, "metric": metric, "value": value,
            "unit": unit, "alarm_high": threshold, "exceeded": rec["exceeded"],
            "fault_injected": rec["fault_injected"], "tick": rec["tick"], "timestamp": ts,
            "label": rec["label"],
        }
        self.state["kpis"]["sensors_online"] = len(self.state["sensors"])
        self.state["kpis"]["telemetry_rows"] = self._rows

        was_active = self._alarm_active.get(sid, False)
        if rec["exceeded"]:
            if not was_active:
                self._raise_alarm(sensor, rec)
            else:
                alarm = self._alarm_by_sensor.get(sid)
                if alarm is not None:
                    alarm["last_value"] = value
                    alarm["last_seen"] = ts
        else:
            if was_active:
                alarm = self._alarm_by_sensor.get(sid)
                if alarm is not None and alarm.get("active"):
                    alarm["active"] = False
                    alarm["resolved_at"] = ts
                self._alarm_active[sid] = False
                if target not in self.state["disabled_machines"]:
                    self.state["last_event"] = f"{sid} recovered to {value:.2f} {unit} (threshold {threshold})"
        self.state["kpis"]["alarms_active"] = sum(1 for a in self.state["alarms"] if a.get("active"))

    def _raise_alarm(self, sensor: dict, rec: dict) -> None:
        sid, target, metric = rec["sensor_id"], rec["target_id"], rec["metric"]
        value, threshold, unit, ts = rec["value"], rec["alarm_high"], rec["unit"], rec["timestamp"]
        alarm = {
            "alarm_id": f"ALM-{len(self.state['alarms']) + 1:03d}",
            "timestamp": ts,
            "sensor_id": sid,
            "target_id": target,
            "metric": metric,
            "value": value,
            "last_value": value,
            "threshold": threshold,
            "unit": unit,
            "label": rec.get("label", sid),
            "message": f"{target} {metric} {value:.2f} {unit} > threshold {threshold} {unit}",
            "fault_injected": rec["fault_injected"],
            "active": True,
            "resolved_at": None,
            "action": "ALARM_ONLY",
            "replan_event_id": None,
        }
        self._alarm_active[sid] = True
        self.state["alarms"].append(alarm)
        self._alarm_by_sensor[sid] = alarm
        self.state["kpis"]["alarms_total"] = len(self.state["alarms"])
        self.state["kpis"]["alarms_active"] = sum(1 for a in self.state["alarms"] if a.get("active"))
        self.state["last_event"] = f"ALARM {sid}: {alarm['message']}"

        target_machine = next((m for m in self.state["machines"] if m["id"] == target), None)
        if (self.auto_replan and target_machine is not None
                and target_machine["type"] in ("CNC",) and target not in self.state["disabled_machines"]):
            # 1) disable device immediately
            target_machine.update({
                "status": "DISABLED", "enabled": False, "color": "#ef4444",
                "alarm_reason": f"{metric} {value:.2f} {unit} > {threshold}",
            })
            if target not in self.state["disabled_machines"]:
                self.state["disabled_machines"].append(target)
            self.state["kpis"]["disabled_machines"] = len(self.state["disabled_machines"])
            self.state["phase"] = "ALARM_REPLAN"
            alarm["action"] = "DISABLE_DEVICE_AND_REOPTIMIZE"
            try:
                # 2) request replan through alarm_replan.py CLI + JSON result file
                cmd = build_replan_command(
                    target_device=target,
                    trigger={"sensor_id": sid, "metric": metric,
                             "value": round(value, 2), "threshold": threshold},
                    extra_disabled=set(self.state["disabled_machines"]) - {target},
                    out_dir=self.out_dir,
                    result_json=self.replan_result_path,
                    summary_path=self.summary_path,
                    scripts_dir=self.replan_scripts_dir,
                )
                if self.replan_result_path.exists():
                    self.replan_result_path.unlink()
                self.replan_runner(cmd)
                res = json.loads(self.replan_result_path.read_text(encoding="utf-8"))
                ev = res["event"]
                alarm["replan_event_id"] = ev["event_id"]
                self.state["replan"] = {
                    "count": int(self.state["replan"].get("count", 0)) + 1,
                    "last": ev,
                    "routes": {oid: {"OP10": r["OP10"], "OP20": r["OP20"]} for oid, r in res["routes"].items()},
                    "new_process_summary": res["process"]["summary"],
                    "new_schedule_summary": res["schedule"]["summary"],
                }
                self.state["replan_log"].append(ev)
                self.state["optimization"]["replanned_process_cost_min"] = ev["replanned_process_cost"]
                self.state["optimization"]["replanned_makespan_min"] = ev["replanned_makespan_min"]
                self.state["kpis"]["replanned_makespan_min"] = ev["replanned_makespan_min"]
                # refresh loads from new process plan
                new_loads = res["process"]["summary"].get("cnc_loads_min", {})
                for m in self.state["machines"]:
                    if m["id"] in new_loads:
                        m["load_min"] = new_loads[m["id"]]
                self.state["last_event"] = (
                    f"{ev['event_id']}: {target} disabled -> routes & schedule re-optimized by A*, "
                    f"makespan {ev['replanned_makespan_min']} min"
                )
                self.state["phase"] = "RUNNING"
            except Exception as exc:  # noqa: BLE001
                alarm["action"] = "DISABLE_DEVICE_REPLAN_FAILED"
                self.state["mqtt"]["errors"].append(f"replan failed: {exc}")
                self.state["last_event"] = f"replan FAILED after {target} alarm: {exc}"
                self.state["phase"] = "DEGRADED"
        elif target_machine is not None and target_machine["type"] == "CNC" and target in self.state["disabled_machines"]:
            alarm["action"] = "ALREADY_DISABLED"

    def _write_state(self) -> None:
        self._seq += 1
        self.state["sequence"] = self._seq
        self.state["updated_at"] = now_iso()
        atomic_json(self.state_path, self.state)

    # ---- lifecycle ------------------------------------------------------
    def start(self) -> None:
        self.client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"capstone3-processor-{int(time.time() * 1000) % 1000000}",
            protocol=mqtt.MQTTv311,
        )
        self.client.on_connect = self._on_connect
        self.client.on_subscribe = self._on_subscribe
        self.client.on_disconnect = self._on_disconnect
        self.client.on_message = self._on_message
        self.client.connect(self.host, self.port, keepalive=30)
        self.client.loop_start()
        if not self._connected.wait(timeout=5.0):
            self.client.loop_stop()
            raise TimeoutError(f"processor could not connect at {self.host}:{self.port}")
        # Wait for SUBACK so the broker already stores our topic filters before the simulator starts.
        if not self._subscribed.wait(timeout=5.0):
            self.client.loop_stop()
            raise TimeoutError("processor SUBSCRIBE was not acknowledged by the MQTT broker")
        self.running = True
        print(f"[MQTT] processor subscribed twin/shop/sensors/+ on {self.host}:{self.port}", flush=True)

    def stop(self) -> None:
        if self.client is not None:
            self.client.loop_stop()
            try:
                self.client.disconnect()
            except Exception:
                pass
            self.client = None
        self.running = False
        with self._lock:
            self.state["mqtt"]["connected"] = False
            self._write_state()

    def wait_for_sim_complete(self, timeout: float = 60.0) -> bool:
        return self.sim_complete.wait(timeout=timeout)


def main():
    ap = argparse.ArgumentParser(description="MQTT telemetry processor + alarm replan")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=1883)
    ap.add_argument("--no-replan", action="store_true")
    ap.add_argument("--no-reset", action="store_true")
    ap.add_argument("--stop-file", default="", help="gracefully stop when this marker file exists")
    args = ap.parse_args()
    proc = MQTTTelemetryProcessor(
        host=args.host, port=args.port, auto_replan=not args.no_replan,
        reset_outputs=not args.no_reset,
    )
    stop_file = Path(args.stop_file) if args.stop_file else None
    proc.start()
    print("[MQTT] processor running (Ctrl+C to stop)", flush=True)
    try:
        while stop_file is None or not stop_file.exists():
            time.sleep(0.2)
    except KeyboardInterrupt:
        pass
    finally:
        proc.stop()
        print(f"[MQTT] processor stopped; state -> {proc.state_path}", flush=True)


if __name__ == "__main__":
    main()
