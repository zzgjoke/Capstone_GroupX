#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Flask REST + Server-Sent Events dashboard backend for Capstone 3.

Serves the real-time digital-twin dashboard (dashboard/index.html) and exposes:
    GET /api/state         runtime state + CAD sync metadata
    GET /api/stream        SSE stream (state pushed on change / heartbeat)
    GET /api/factory       DXF-extracted factory data
    GET /api/optimization  A* vs greedy optimization summary
    GET /api/process       process_plan.csv rows
    GET /api/schedule      schedule.csv rows
    GET /api/warehouse     warehouse_sequence.csv rows
    GET /api/replan        replan_log.csv rows
    GET /api/cad           CAD sync metadata
    GET /api/health        liveness

Standalone:
    python scripts/dashboard_server.py --host 127.0.0.1 --port 5055
Embedded:
    srv = DashboardServer(port=5055).start(); ...; srv.stop()
"""
from __future__ import annotations

import argparse
import csv
import json
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from flask import Flask, Response, jsonify, send_from_directory, stream_with_context

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "Output_Data"
RUNTIME_DIR = ROOT / "runtime"
DASHBOARD_DIR = ROOT / "dashboard"
DEFAULT_STATE = RUNTIME_DIR / "state.json"


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _read_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def _read_csv(path: Path, limit: int | None = None) -> list[dict]:
    if not path.exists():
        return []
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as fh:
            rows = list(csv.DictReader(fh))
        return rows[:limit] if limit else rows
    except Exception:
        return []


def create_app(root: Path = ROOT) -> Flask:
    root = Path(root)
    out_dir = root / "Output_Data"
    runtime_dir = root / "runtime"
    dashboard_dir = root / "dashboard"
    state_path = runtime_dir / "state.json"

    app = Flask(__name__, static_folder=str(dashboard_dir), static_url_path="/static")
    app.config["JSON_AS_ASCII"] = False
    app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0

    @app.after_request
    def _cors(resp):
        resp.headers["Access-Control-Allow-Origin"] = "*"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Accept"
        resp.headers["Access-Control-Allow-Methods"] = "GET, OPTIONS"
        # Allows an HTTPS-hosted static copy (e.g. GitHub Pages site + twin-bridge) to reach the local
        # loopback backend after Chromium's Private Network Access preflight grants permission.
        resp.headers["Access-Control-Allow-Private-Network"] = "true"
        resp.headers["Cache-Control"] = "no-store"
        return resp

    def state_payload() -> dict:
        state = _read_json(state_path, None)
        cad = _read_json(runtime_dir / "cad_sync.json", {})
        if state is None:
            return {
                "schema_version": "capstone3.runtime.v1", "online": True, "phase": "WAITING",
                "sequence": 0, "updated_at": now_iso(), "last_event": "等待数字孪生运行时启动",
                "machines": [], "sensors": {}, "alarms": [], "replan": {"count": 0, "last": None},
                "kpis": {}, "optimization": {}, "replan_log": [], "cad_sync": cad,
                "server_time": now_iso(),
            }
        state = dict(state)
        state["online"] = True
        state["cad_sync"] = cad
        state["server_time"] = now_iso()
        return state

    @app.get("/")
    def index():
        # The same dashboard/index.html is also copied to the static GitHub Pages site. Only when Flask
        # serves it do we inject the backend flag, so the static copy can skip /api calls and show a notice.
        html = (dashboard_dir / "index.html").read_text(encoding="utf-8")
        if "window.__CAPSTONE3_BACKEND__" not in html:
            html = html.replace("<head>", "<head>\n  <script>window.__CAPSTONE3_BACKEND__=true;</script>", 1)
        return Response(html, mimetype="text/html")

    @app.get("/api/health")
    def health():
        return jsonify({"ok": True, "service": "capstone3-dashboard", "time": now_iso(),
                        "root": str(root)})

    @app.get("/api/state")
    def api_state():
        return jsonify(state_payload())

    @app.get("/api/factory")
    def api_factory():
        return jsonify(_read_json(out_dir / "factory_data.json", {}))

    @app.get("/api/optimization")
    def api_optimization():
        return jsonify(_read_json(runtime_dir / "optimization_summary.json", {}))

    @app.get("/api/process")
    def api_process():
        rows = _read_csv(out_dir / "process_plan.csv")
        return jsonify({"rows": rows, "total": len(rows), "file": "process_plan.csv"})

    @app.get("/api/schedule")
    def api_schedule():
        rows = _read_csv(out_dir / "schedule.csv")
        replanned = _read_csv(out_dir / "schedule_replanned.csv")
        return jsonify({"rows": rows, "total": len(rows),
                        "replanned_rows": replanned, "replanned_total": len(replanned),
                        "file": "schedule.csv"})

    @app.get("/api/warehouse")
    def api_warehouse():
        rows = _read_csv(out_dir / "warehouse_sequence.csv")
        return jsonify({"rows": rows, "total": len(rows), "file": "warehouse_sequence.csv"})

    @app.get("/api/replan")
    def api_replan():
        rows = _read_csv(out_dir / "replan_log.csv")
        return jsonify({"rows": rows, "total": len(rows), "file": "replan_log.csv"})

    @app.get("/api/cad")
    def api_cad():
        return jsonify(_read_json(runtime_dir / "cad_sync.json", {}))

    @app.get("/api/sensors")
    def api_sensors():
        # Full telemetry history for dashboard sparklines/trend inspection.
        # Keep rows sorted by file order (chronological) and expose the total.
        rows = _read_csv(out_dir / "sensor_log.csv", limit=5000)
        return jsonify({"rows": rows, "total": len(rows), "window": len(rows)})

    @app.get("/api/stream")
    def api_stream():
        def gen():
            last_sig = None
            last_beat = 0.0
            while True:
                payload = state_payload()
                sig = (payload.get("sequence"), payload.get("updated_at"), payload.get("phase"),
                       payload.get("replan", {}).get("count"), payload.get("cad_sync", {}).get("synced_at"))
                now = time.time()
                if sig != last_sig or now - last_beat > 2.0:
                    last_sig = sig
                    last_beat = now
                    yield "event: state\ndata: " + json.dumps(payload, ensure_ascii=False) + "\n\n"
                time.sleep(0.4)
        headers = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"}
        return Response(stream_with_context(gen()), mimetype="text/event-stream", headers=headers)

    # Convenience: serve the existing NEXUS site via the same origin for API integration tests.
    # `root` is the Capstone3 folder; the existing NEXUS site lives one level above it.
    site_root = root.parent if (root.parent / "index.html").exists() else root

    @app.get("/site/")
    def site_index():
        return send_from_directory(site_root, "index.html")

    @app.get("/site/<path:filename>")
    def site_files(filename: str):
        return send_from_directory(site_root, filename)

    return app


class DashboardServer:
    """Threaded Flask server with clean shutdown for run_digital_twin.py."""

    def __init__(self, host: str = "127.0.0.1", port: int = 5055, root: Path = ROOT):
        self.host = host
        self.port = int(port)
        self.root = Path(root)
        self.app = create_app(self.root)
        self._server = None
        self._thread: threading.Thread | None = None

    def start(self) -> "DashboardServer":
        from werkzeug.serving import make_server
        self._server = make_server(self.host, self.port, self.app, threaded=True)
        # Port 0 asks the OS for a free port; record the real one for callers/tests.
        self.port = int(getattr(self._server, "server_port", self.port))
        self._thread = threading.Thread(target=self._server.serve_forever, kwargs={"poll_interval": 0.2},
                                        name="dashboard-server", daemon=True)
        self._thread.start()
        return self

    def serve_forever(self, stop_file: Path | str | None = None) -> None:
        if self._server is None:
            self.start()
        assert self._thread is not None
        marker = Path(stop_file) if stop_file else None
        try:
            while self._thread.is_alive():
                if marker is not None and marker.exists():
                    break
                self._thread.join(timeout=0.3)
        except KeyboardInterrupt:
            pass
        finally:
            self.stop()

    def stop(self) -> None:
        if self._server is not None:
            try:
                self._server.shutdown()
            except Exception:
                pass
            try:
                self._server.server_close()
            except Exception:
                pass
            self._server = None
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=2.5)
        self._thread = None


def main():
    ap = argparse.ArgumentParser(description="Capstone 3 Flask/SSE dashboard server")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=5055)
    ap.add_argument("--stop-file", default="", help="gracefully stop when this marker file exists")
    args = ap.parse_args()
    srv = DashboardServer(args.host, args.port)
    srv.start()
    print(f"[DASH] dashboard server running at http://{args.host}:{args.port}/ (Ctrl+C to stop)", flush=True)
    try:
        srv.serve_forever(stop_file=args.stop_file or None)
    finally:
        srv.stop()
        print("[DASH] dashboard server stopped", flush=True)


if __name__ == "__main__":
    main()
