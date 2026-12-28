#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Capstone 3 one-command orchestrator: start everything, run the alarm
scenario, re-optimize automatically, and shut every component down cleanly.

Module boundary: the orchestrator NEVER imports component internals.  Every
component is launched as its own Python subprocess and the five processes
cooperate only through documented files / sockets (loose coupling):

    generate DXF (if missing) -> extract_factory -> data_model -> 3 x A*
    -> mqtt_broker.py (CLI, :1883)
    -> dashboard_server.py (CLI, :5055)
    -> mqtt_processor.py (CLI, subscribes / writes runtime/state.json)
    -> cad_sync.py --watch (CLI, reads runtime/state.json)
    -> mqtt_simulator.py (CLI, publishes telemetry; CNC-02 fault)
    -> alarm -> device disabled -> alarm_replan.py CLI -> A* replan
    -> graceful shutdown through per-component .stop marker files

Run:
    python scripts/run_digital_twin.py
    python scripts/run_digital_twin.py --ticks 24 --interval 0.5 --mqtt-port 1883 --dash-port 5055
Open http://127.0.0.1:5055/ while it runs to watch the live dashboard.
"""
from __future__ import annotations

import argparse
import json
import socket
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
TOOLS = ROOT / "tools"
OUT_DIR = ROOT / "Output_Data"
RUNTIME_DIR = ROOT / "runtime"
CAD_DIR = ROOT / "CAD_Models"
STATE_PATH = RUNTIME_DIR / "state.json"
SIM_RESULT_PATH = RUNTIME_DIR / "simulator_result.json"
ORCH_RESULT_PATH = RUNTIME_DIR / "orchestration_result.json"
COMPONENTS = ("broker", "dashboard", "processor", "cad", "simulator")


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds")


def stop_marker(name: str) -> Path:
    return RUNTIME_DIR / f".{name}.stop"


def build_component_commands(args) -> dict[str, list[str]]:
    """Pure CLI-command builder (unit-testable without starting processes)."""
    py = sys.executable
    host, mqtt_port, dash_port = str(args.host), str(args.mqtt_port), str(args.dash_port)
    commands = {
        "broker": [
            py, str(SCRIPTS / "mqtt_broker.py"), "--host", host, "--port", mqtt_port,
            "--stop-file", str(stop_marker("broker")),
        ],
        "dashboard": [
            py, str(SCRIPTS / "dashboard_server.py"), "--host", host, "--port", dash_port,
            "--stop-file", str(stop_marker("dashboard")),
        ],
        "processor": [
            py, str(SCRIPTS / "mqtt_processor.py"), "--host", host, "--port", mqtt_port,
            "--stop-file", str(stop_marker("processor")),
        ],
        "cad": [
            py, str(SCRIPTS / "cad_sync.py"), "--watch", "--interval", "0.5",
            "--stop-file", str(stop_marker("cad")),
        ] + (["--autocad"] if getattr(args, "autocad", False) else []),
        "simulator": [
            py, str(SCRIPTS / "mqtt_simulator.py"), "--host", host, "--port", mqtt_port,
            "--ticks", str(args.ticks), "--interval", str(args.interval),
            "--seed", str(args.seed), "--fault-device", str(args.fault_device),
            "--fault-start", str(args.fault_start), "--fault-cycles", str(args.fault_cycles),
            "--factory", str(OUT_DIR / "factory_data.json"),
            "--result-json", str(SIM_RESULT_PATH),
        ],
    }
    return commands


def run_step(title: str, args: list[str]) -> None:
    print(f"\n[RUN] {title}", flush=True)
    proc = subprocess.run([sys.executable, *args], cwd=str(ROOT), check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"step failed ({proc.returncode}): {' '.join(args)}")


def prepare_data() -> None:
    base_dxf = CAD_DIR / "factory_layout.dxf"
    if not base_dxf.exists() or (TOOLS / "generate_factory_dxf.py").stat().st_mtime > base_dxf.stat().st_mtime:
        run_step("generate factory layout DXF", [str(TOOLS / "generate_factory_dxf.py")])
    summary = RUNTIME_DIR / "optimization_summary.json"
    if summary.exists():
        summary.unlink()
    run_step("extract factory data from DXF (ezdxf + shapely)", [str(SCRIPTS / "extract_factory.py")])
    run_step("build process/order/warehouse data model", [str(SCRIPTS / "data_model.py")])
    run_step("A* process route optimization", [str(SCRIPTS / "process_optimizer.py")])
    run_step("A* production scheduling", [str(SCRIPTS / "schedule_optimizer.py")])
    run_step("A* warehouse / AGV sequencing", [str(SCRIPTS / "warehouse_optimizer.py")])


def _read_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _wait_until(predicate, timeout: float, *, what: str, proc: subprocess.Popen | None = None,
                interval: float = 0.2) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return
        if proc is not None and proc.poll() is not None:
            raise RuntimeError(f"{what}: process exited early with code {proc.returncode}")
        time.sleep(interval)
    raise TimeoutError(f"timed out after {timeout:.1f}s waiting for {what}")


def _port_open(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, int(port)), timeout=0.4):
            return True
    except OSError:
        return False


def _http_ok(url: str) -> bool:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(url, timeout=0.8) as resp:
            return int(resp.status) == 200
    except Exception:
        return False


def _dashboard_healthy(base_url: str) -> bool:
    """True when a Capstone 3 dashboard backend already answers on base_url.

    The desktop app and the standalone launcher keep a read-only dashboard
    server on :5055 so the bridge connects immediately; the orchestrator
    reuses it instead of failing on a busy port and leaves it running.
    """
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(base_url.rstrip("/") + "/api/health", timeout=0.8) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
            return int(resp.status) == 200 and payload.get("service") == "capstone3-dashboard"
    except Exception:
        return False


def _start(name: str, cmd: list[str]) -> subprocess.Popen:
    print(f"[RUN] start {name}: {' '.join(cmd[1:3])} ...", flush=True)
    return subprocess.Popen(cmd, cwd=str(ROOT))


def _stop_process(proc: subprocess.Popen | None, marker: Path, name: str, timeout: float) -> None:
    if proc is None:
        return
    if proc.poll() is None:
        marker.parent.mkdir(parents=True, exist_ok=True)
        marker.write_text("stop\n", encoding="utf-8")
        try:
            proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            proc.terminate()
            try:
                proc.wait(timeout=4.0)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=3.0)
    print(f"[STOP] {name} stopped (rc={proc.returncode})", flush=True)


def _terminate_now(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=3.0)
    except subprocess.TimeoutExpired:
        proc.kill()
        try:
            proc.wait(timeout=2.0)
        except subprocess.TimeoutExpired:
            pass


def run_orchestration(args) -> dict:
    t0 = time.time()
    prepare_data()
    RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name in COMPONENTS:
        stop_marker(name).unlink(missing_ok=True)
    SIM_RESULT_PATH.unlink(missing_ok=True)
    for stale in ("replan_result.json",):
        (RUNTIME_DIR / stale).unlink(missing_ok=True)

    commands = build_component_commands(args)
    broker = dashboard = processor = cad = simulator = None
    result: dict = {}
    try:
        # 1) embedded MQTT broker (subprocess)
        broker = _start("mqtt_broker", commands["broker"])
        _wait_until(lambda: _port_open(args.host, args.mqtt_port), 10.0,
                    what=f"MQTT broker on {args.host}:{args.mqtt_port}", proc=broker)
        print(f"\n[MQTT] embedded broker listening on {args.host}:{args.mqtt_port}", flush=True)

        # 2) Flask + SSE dashboard (subprocess); reuse an existing dashboard
        # started by the desktop app or the standalone launcher if already healthy.
        base_url = f"http://{args.host}:{args.dash_port}"
        if _dashboard_healthy(base_url):
            print(f"[DASH] reusing running dashboard: {base_url}/ (kept alive after orchestration)", flush=True)
        else:
            dashboard = _start("dashboard_server", commands["dashboard"])
            _wait_until(lambda: _dashboard_healthy(base_url), 12.0,
                        what=f"dashboard health {base_url}/api/health", proc=dashboard)
        print(f"[DASH] real-time dashboard: {base_url}/", flush=True)
        print(f"[DASH] JSON API: {base_url}/api/state | SSE: {base_url}/api/stream", flush=True)

        # 3) telemetry processor (subprocess; resets runtime/state.json + logs on start)
        processor = _start("mqtt_processor", commands["processor"])
        _wait_until(
            lambda: (_read_json(STATE_PATH) or {}).get("mqtt", {}).get("connected") is True,
            12.0, what="telemetry processor MQTT subscription", proc=processor,
        )

        # 4) CAD sync watcher (subprocess; reads runtime/state.json, stops on marker file)
        cad = _start("cad_sync", commands["cad"])

        # 5) paho-mqtt sensor simulator with deterministic CNC-02 fault (subprocess)
        print(f"[SIM] starting {args.ticks} ticks x {args.interval}s; fault {args.fault_device} "
              f"from tick {args.fault_start} for {args.fault_cycles} cycles", flush=True)
        simulator = _start("mqtt_simulator", commands["simulator"])
        try:
            sim_rc = simulator.wait(timeout=args.ticks * args.interval + 20.0)
        except subprocess.TimeoutExpired as exc:
            raise TimeoutError("simulator process did not finish in time") from exc
        if sim_rc != 0:
            raise RuntimeError(f"simulator process failed with exit code {sim_rc}")
        sim_result = _read_json(SIM_RESULT_PATH) or {}
        print(f"[SIM] simulator finished: {sim_result}", flush=True)

        # wait until processor observed the simulator COMPLETE status and flushed state.json
        _wait_until(
            lambda: (_read_json(STATE_PATH) or {}).get("phase") == "COMPLETE",
            10.0, what="runtime phase COMPLETE", proc=processor,
        )
        time.sleep(0.6)
        st = _read_json(STATE_PATH) or {}
        result["simulator"] = sim_result
        result["phase"] = st.get("phase")
        result["disabled_machines"] = list(st.get("disabled_machines", []))
        result["alarms"] = len(st.get("alarms", []))
        result["replan"] = (st.get("replan") or {}).get("last")
        result["telemetry_rows"] = (st.get("kpis") or {}).get("telemetry_rows")
        result["runtime_s"] = round(time.time() - t0, 2)
    finally:
        # graceful shutdown order: simulator -> processor -> CAD final snapshot -> dashboard -> broker
        _terminate_now(simulator)
        try:
            _stop_process(processor, stop_marker("processor"), "telemetry processor", 10.0)
        except Exception as exc:  # noqa: BLE001
            print(f"[WARN] processor stop: {exc}", flush=True)
        try:
            _stop_process(cad, stop_marker("cad"), "CAD sync", 15.0)
        except Exception as exc:  # noqa: BLE001
            _terminate_now(cad)
            print(f"[WARN] cad sync stop: {exc}", flush=True)
        try:
            _stop_process(dashboard, stop_marker("dashboard"), "dashboard server", 8.0)
        except Exception as exc:  # noqa: BLE001
            _terminate_now(dashboard)
            print(f"[WARN] dashboard stop: {exc}", flush=True)
        try:
            _stop_process(broker, stop_marker("broker"), "MQTT broker", 8.0)
        except Exception as exc:  # noqa: BLE001
            _terminate_now(broker)
            print(f"[WARN] broker stop: {exc}", flush=True)
        for name in COMPONENTS:
            stop_marker(name).unlink(missing_ok=True)

    # write orchestration result for report/video generators
    payload = {
        "finished_at": now_iso(),
        "duration_s": round(time.time() - t0, 2),
        "result": result,
        "url": f"http://{args.host}:{args.dash_port}/",
    }
    ORCH_RESULT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


def main():
    ap = argparse.ArgumentParser(description="Capstone 3 digital twin one-command orchestrator")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--mqtt-port", type=int, default=1883)
    ap.add_argument("--dash-port", type=int, default=5055)
    ap.add_argument("--ticks", type=int, default=24)
    ap.add_argument("--interval", type=float, default=0.5)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--fault-device", default="CNC-02")
    ap.add_argument("--fault-start", type=int, default=4)
    ap.add_argument("--fault-cycles", type=int, default=9)
    ap.add_argument("--autocad", action="store_true", help="also attempt pyautocad COM sync")
    args = ap.parse_args()

    payload = run_orchestration(args)
    r = payload["result"]
    print("\n" + "=" * 68)
    print("CAPSTONE 3 DIGITAL TWIN ORCHESTRATION COMPLETE")
    print(f"  phase           : {r.get('phase')}")
    print(f"  telemetry rows  : {r.get('telemetry_rows')}")
    print(f"  alarms          : {r.get('alarms')}")
    print(f"  disabled        : {r.get('disabled_machines')}")
    rp = r.get("replan") or {}
    if rp:
        print(f"  replan event    : {rp.get('event_id')} makespan {rp.get('old_makespan_min')} -> "
              f"{rp.get('replanned_makespan_min')} min")
    print(f"  total runtime   : {payload['duration_s']} s")
    print(f"  dashboard       : {payload['url']} (stopped)")
    print("=" * 68)
    print("Next: python scripts/validate_system.py --require-docs")


if __name__ == "__main__":
    main()
