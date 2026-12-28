#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R4 AGV MQTT bridge: task dispatch + status/position reporting.

Topics (root namespace shared with the Capstone 3 sensor simulator):
    twin/shop/agv/<AGV_ID>/task       dispatcher -> AGV   QoS 1  transport task JSON
    twin/shop/agv/<AGV_ID>/status     AGV -> dispatcher   QoS 1  state transition JSON
    twin/shop/agv/<AGV_ID>/position   AGV -> dispatcher   QoS 0  pose / progress JSON

The module is split into:
  * pure payload builders + validators (no broker, no paho required);
  * ``AgvDispatcher`` / ``AgvAgent`` paho-mqtt clients;
  * ``run_demo`` / CLI which starts an in-process broker on 127.0.0.1:0 with
    ``--demo`` or connects to an existing broker with ``--host/--port``.

Standalone examples (from repository root):
    python Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py --demo
    python Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py --host 127.0.0.1 --port 1883 --max-tasks 4
"""
from __future__ import annotations

import argparse
import json
import math
import os
import queue
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R4_MQTT"
FACTORY_PATH = OUT_DIR / "factory_data.json"
RUNTIME_DIR = OUT_DIR / "runtime"
DEFAULT_OUT = RUNTIME_DIR / "mqtt_agv_demo_result.json"

TOPIC_PREFIX = "twin/shop/agv"
TOPIC_TASK = TOPIC_PREFIX + "/{agv_id}/task"
TOPIC_STATUS = TOPIC_PREFIX + "/{agv_id}/status"
TOPIC_POSITION = TOPIC_PREFIX + "/{agv_id}/position"

TASK_SCHEMA = "twin.agv.task.v1"
STATUS_SCHEMA = "twin.agv.status.v1"
POSITION_SCHEMA = "twin.agv.position.v1"

VALID_AGV_STATES = (
    "IDLE", "TO_PICKUP", "LOADING", "TO_DROPOFF", "UNLOADING", "RETURNING", "CHARGING", "ERROR",
)
TOPIC_KINDS = {"task": "task", "status": "status", "position": "position"}

try:  # keep pure builders importable in environments without paho-mqtt
    import paho.mqtt.client as mqtt  # type: ignore
    HAS_PAHO = True
except Exception:  # pragma: no cover - exercised only without dependency
    mqtt = None  # type: ignore
    HAS_PAHO = False


# ---------------------------------------------------------------------------
# Pure helpers: timestamps, topics, builders, validators
# ---------------------------------------------------------------------------
def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds")


def _finite(value: Any, name: str) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be numeric") from exc
    if not math.isfinite(num):
        raise ValueError(f"{name} must be finite")
    return num


def _require_agv_id(agv_id: Any) -> str:
    text = str(agv_id or "").strip()
    if not text or "/" in text or "+" in text or "#" in text:
        raise ValueError(f"invalid agv_id: {agv_id!r}")
    return text


def topic_for(agv_id: str, kind: str) -> str:
    agv = _require_agv_id(agv_id)
    if kind not in TOPIC_KINDS:
        raise ValueError(f"invalid topic kind: {kind!r}")
    return f"{TOPIC_PREFIX}/{agv}/{kind}"


def topics_for(agv_id: str) -> dict[str, str]:
    return {kind: topic_for(agv_id, kind) for kind in TOPIC_KINDS}


def parse_topic(topic: str) -> dict[str, str] | None:
    """Return {agv_id, kind} for a concrete AGV topic, else None."""
    if not isinstance(topic, str):
        return None
    parts = topic.split("/")
    if len(parts) != 5 or parts[:3] != ["twin", "shop", "agv"]:
        return None
    agv_id, kind = parts[3], parts[4]
    if not agv_id or any(ch in agv_id for ch in "+#") or "/" in agv_id:
        return None
    if kind not in TOPIC_KINDS:
        return None
    return {"agv_id": agv_id, "kind": kind}


def _xy(point: Any, name: str) -> tuple[float, float]:
    if not isinstance(point, (list, tuple)) or len(point) != 2:
        raise ValueError(f"{name} must be [x_m, y_m]")
    return _finite(point[0], f"{name}[0]"), _finite(point[1], f"{name}[1]")


def build_task_payload(task: dict[str, Any], agv_id: str, *, dispatch_seq: int = 1,
                       assigned_at: str | None = None) -> dict[str, Any]:
    """Build the QoS 1 task dispatch payload from a task record (tasks.json shape)."""
    agv = _require_agv_id(agv_id)
    for field in ("task_id", "pickup", "dropoff"):
        if not task.get(field):
            raise ValueError(f"task missing required field: {field}")
    pickup_xy = _xy(task.get("pickup_xy_m"), "pickup_xy_m")
    dropoff_xy = _xy(task.get("dropoff_xy_m"), "dropoff_xy_m")
    service_s = _finite(task.get("service_s", task.get("service_min", 0.0) * 60.0
                                  if "service_min" in task else 0.0), "service_s")
    if service_s < 0:
        raise ValueError("service_s must be >= 0")
    deadline = task.get("deadline_slot", 99)
    try:
        deadline_int = int(deadline)
    except (TypeError, ValueError) as exc:
        raise ValueError("deadline_slot must be an integer") from exc
    return {
        "schema": TASK_SCHEMA,
        "message_type": "task_dispatch",
        "agv_id": agv,
        "dispatch_seq": int(dispatch_seq),
        "assigned_at": assigned_at or now_iso(),
        "task_id": str(task["task_id"]),
        "type": str(task.get("type", "")),
        "order_id": str(task.get("order_id", "")),
        "item": str(task.get("item", "")),
        "qty": int(task.get("qty", 0)),
        "priority": str(task.get("priority", "HIGH" if task.get("urgent") else "NORMAL")),
        "urgent": bool(task.get("urgent", False)),
        "deadline_slot": deadline_int,
        "pickup": {
            "id": str(task["pickup"]), "x_m": round(pickup_xy[0], 3), "y_m": round(pickup_xy[1], 3),
        },
        "dropoff": {
            "id": str(task["dropoff"]), "x_m": round(dropoff_xy[0], 3),
            "y_m": round(dropoff_xy[1], 3),
        },
        "service_s": round(service_s, 3),
    }


def build_status_payload(agv_id: str, state: str, *, current_node: str | None = None,
                         task_id: str | None = None, progress: float = 0.0,
                         battery_pct: float | None = None, detail: str = "",
                         timestamp: str | None = None) -> dict[str, Any]:
    """Build the QoS 1 AGV state payload."""
    agv = _require_agv_id(agv_id)
    if state not in VALID_AGV_STATES:
        raise ValueError(f"invalid AGV state: {state!r}")
    progress_f = _finite(progress, "progress")
    if not 0.0 <= progress_f <= 1.0:
        raise ValueError("progress must be in [0, 1]")
    battery = None if battery_pct is None else round(_finite(battery_pct, "battery_pct"), 2)
    if battery is not None and not 0.0 <= battery <= 100.0:
        raise ValueError("battery_pct must be in [0, 100]")
    return {
        "schema": STATUS_SCHEMA,
        "message_type": "agv_status",
        "agv_id": agv,
        "state": state,
        "task_id": str(task_id) if task_id else None,
        "current_node": str(current_node) if current_node else None,
        "progress": round(progress_f, 4),
        "battery_pct": battery,
        "detail": str(detail),
        "timestamp": timestamp or now_iso(),
    }


def build_position_payload(agv_id: str, x_m: float, y_m: float, *, node_id: str | None = None,
                           task_id: str | None = None, leg: str | None = None,
                           seq: int = 0, heading_deg: float | None = None,
                           speed_mps: float | None = None,
                           timestamp: str | None = None) -> dict[str, Any]:
    """Build the QoS 0 AGV pose payload (metres, heading 0 deg = +X, counter-clockwise)."""
    agv = _require_agv_id(agv_id)
    x = _finite(x_m, "x_m")
    y = _finite(y_m, "y_m")
    heading = None if heading_deg is None else round(_finite(heading_deg, "heading_deg") % 360.0, 2)
    speed = None if speed_mps is None else round(_finite(speed_mps, "speed_mps"), 3)
    if speed is not None and speed < 0:
        raise ValueError("speed_mps must be >= 0")
    return {
        "schema": POSITION_SCHEMA,
        "message_type": "agv_position",
        "agv_id": agv,
        "x_m": round(x, 3),
        "y_m": round(y, 3),
        "node_id": str(node_id) if node_id else None,
        "task_id": str(task_id) if task_id else None,
        "leg": str(leg) if leg else None,
        "seq": int(seq),
        "heading_deg": heading,
        "speed_mps": speed,
        "timestamp": timestamp or now_iso(),
    }


def _validate_task_payload(payload: dict[str, Any], agv_id: str) -> list[str]:
    errors: list[str] = []
    if payload.get("schema") != TASK_SCHEMA:
        errors.append(f"schema must be {TASK_SCHEMA}")
    if payload.get("message_type") != "task_dispatch":
        errors.append("message_type must be task_dispatch")
    if payload.get("agv_id") != agv_id:
        errors.append("payload agv_id does not match topic")
    if not payload.get("task_id"):
        errors.append("task_id is required")
    for key in ("pickup", "dropoff"):
        loc = payload.get(key)
        if not isinstance(loc, dict) or not loc.get("id"):
            errors.append(f"{key}.id is required")
            continue
        try:
            _finite(loc.get("x_m"), f"{key}.x_m")
            _finite(loc.get("y_m"), f"{key}.y_m")
        except ValueError as exc:
            errors.append(str(exc))
    try:
        if _finite(payload.get("service_s", 0.0), "service_s") < 0:
            errors.append("service_s must be >= 0")
    except ValueError as exc:
        errors.append(str(exc))
    return errors


def _validate_status_payload(payload: dict[str, Any], agv_id: str) -> list[str]:
    errors: list[str] = []
    if payload.get("schema") != STATUS_SCHEMA:
        errors.append(f"schema must be {STATUS_SCHEMA}")
    if payload.get("message_type") != "agv_status":
        errors.append("message_type must be agv_status")
    if payload.get("agv_id") != agv_id:
        errors.append("payload agv_id does not match topic")
    if payload.get("state") not in VALID_AGV_STATES:
        errors.append(f"state must be one of {VALID_AGV_STATES}")
    try:
        progress = _finite(payload.get("progress", 0.0), "progress")
        if not 0.0 <= progress <= 1.0:
            errors.append("progress must be in [0, 1]")
    except ValueError as exc:
        errors.append(str(exc))
    if not payload.get("timestamp"):
        errors.append("timestamp is required")
    return errors


def _validate_position_payload(payload: dict[str, Any], agv_id: str) -> list[str]:
    errors: list[str] = []
    if payload.get("schema") != POSITION_SCHEMA:
        errors.append(f"schema must be {POSITION_SCHEMA}")
    if payload.get("message_type") != "agv_position":
        errors.append("message_type must be agv_position")
    if payload.get("agv_id") != agv_id:
        errors.append("payload agv_id does not match topic")
    for key in ("x_m", "y_m"):
        try:
            _finite(payload.get(key), key)
        except ValueError as exc:
            errors.append(str(exc))
    if not payload.get("timestamp"):
        errors.append("timestamp is required")
    return errors


def validate_message(topic: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Validate a decoded MQTT message against its topic; never raises."""
    meta = parse_topic(topic)
    if meta is None:
        return {"valid": False, "topic": topic, "agv_id": None, "kind": None,
                "errors": ["topic does not match twin/shop/agv/<agv_id>/(task|status|position)"]}
    if not isinstance(payload, dict):
        return {"valid": False, **meta, "topic": topic, "errors": ["payload must be a JSON object"]}
    if meta["kind"] == "task":
        errors = _validate_task_payload(payload, meta["agv_id"])
    elif meta["kind"] == "status":
        errors = _validate_status_payload(payload, meta["agv_id"])
    else:
        errors = _validate_position_payload(payload, meta["agv_id"])
    return {"valid": not errors, "topic": topic, **meta, "errors": errors}


def load_demo_tasks(factory_path: Path, limit: int | None = None) -> list[dict[str, Any]]:
    """Build task-dispatch records from factory_data.warehouse_tasks (urgent first)."""
    factory = json.loads(Path(factory_path).read_text(encoding="utf-8"))
    locs = factory.get("transport", {}).get("locations", {})
    tasks: list[dict[str, Any]] = []
    for task in factory.get("warehouse_tasks", []):
        pickup, dropoff = task["pickup"], task["dropoff"]
        if pickup not in locs or dropoff not in locs:
            continue
        service_min = float(task.get("service_min", 0.0))
        tasks.append({
            "task_id": task["task_id"], "type": task.get("type", ""),
            "order_id": task.get("order_id", ""), "item": task.get("item", ""),
            "qty": int(task.get("qty", 0)), "urgent": bool(task.get("urgent", False)),
            "priority": "HIGH" if task.get("urgent") else "NORMAL",
            "deadline_slot": int(task.get("deadline_slot", 99)),
            "pickup": pickup, "dropoff": dropoff,
            "pickup_xy_m": [float(locs[pickup]["x_m"]), float(locs[pickup]["y_m"])],
            "dropoff_xy_m": [float(locs[dropoff]["x_m"]), float(locs[dropoff]["y_m"])],
            "service_min": service_min, "service_s": round(service_min * 60.0, 3),
        })
    tasks.sort(key=lambda t: (0 if t["urgent"] else 1, t["deadline_slot"], t["task_id"]))
    return tasks[:limit] if limit is not None else tasks


def _require_paho() -> None:
    if not HAS_PAHO:
        raise RuntimeError("paho-mqtt is required for live MQTT communication: pip install paho-mqtt")


def _short_client_id(prefix: str, index: int = 0) -> str:
    return f"{prefix}{os.getpid() % 100000}{index}"[:23]


class _MqttClientBase:
    """Small paho-mqtt v2 wrapper with connect / subscribe readiness events."""

    def __init__(self, client_id: str, host: str, port: int):
        _require_paho()
        self.client_id = client_id
        self.host = host
        self.port = int(port)
        self.client = None
        self.connected_event = threading.Event()
        self.subscribed_event = threading.Event()
        self.connect_error: str = ""

    def _make_client(self):
        return mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=self.client_id, protocol=mqtt.MQTTv311,
        )

    def start(self) -> None:
        self.client = self._make_client()
        self.client.on_connect = self._on_connect
        self.client.on_subscribe = self._on_subscribe
        self.client.on_disconnect = self._on_disconnect
        self.client.on_message = self._on_message
        self.client.connect(self.host, self.port, keepalive=30)
        self.client.loop_start()
        if not self.connected_event.wait(timeout=8.0):
            self.stop()
            raise TimeoutError(
                f"{self.client_id} could not connect to MQTT broker {self.host}:{self.port}"
                + (f" ({self.connect_error})" if self.connect_error else "")
            )

    def stop(self) -> None:
        if self.client is None:
            return
        try:
            self.client.disconnect()
        except Exception:
            pass
        try:
            self.client.loop_stop()
        except Exception:
            pass
        self.client = None

    # paho v2 callback signatures ------------------------------------------------
    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        if getattr(reason_code, "is_failure", False):
            self.connect_error = str(reason_code)
            return
        self.connected_event.set()
        self._after_connect(client)

    def _on_subscribe(self, client, userdata, mid, reason_code_list, properties=None):
        self.subscribed_event.set()

    def _on_disconnect(self, client, userdata, flags, reason_code, properties=None):
        pass

    def _on_message(self, client, userdata, message):
        pass

    def _after_connect(self, client):
        pass


class AgvDispatcher(_MqttClientBase):
    """Publishes task dispatches and aggregates AGV status/position reports."""

    def __init__(self, host: str, port: int, client_id: str = "r4-dispatcher"):
        super().__init__(client_id, host, port)
        self.lock = threading.Lock()
        self.statuses: list[dict[str, Any]] = []
        self.positions: list[dict[str, Any]] = []
        self.invalid: list[dict[str, Any]] = []
        self.completed: set[str] = set()
        self.published: list[dict[str, Any]] = []
        self._connected_once = threading.Event()

    def _after_connect(self, client):
        client.subscribe(f"{TOPIC_PREFIX}/+/status", qos=1)
        client.subscribe(f"{TOPIC_PREFIX}/+/position", qos=0)

    def start(self) -> None:
        super().start()
        if not self.subscribed_event.wait(timeout=5.0):
            self.stop()
            raise TimeoutError("dispatcher could not confirm MQTT subscriptions")

    def _on_message(self, client, userdata, message):
        topic = message.topic
        try:
            payload = json.loads(message.payload.decode("utf-8"))
        except Exception as exc:
            with self.lock:
                self.invalid.append({"topic": topic, "errors": [f"invalid JSON: {exc}"]})
            return
        result = validate_message(topic, payload)
        if not result["valid"]:
            with self.lock:
                self.invalid.append({"topic": topic, "errors": result["errors"]})
            return
        record = {"topic": topic, "received_at": now_iso(), "payload": payload}
        with self.lock:
            if result["kind"] == "status":
                self.statuses.append(record)
                if payload.get("state") == "IDLE" and payload.get("task_id"):
                    self.completed.add(str(payload["task_id"]))
            elif result["kind"] == "position":
                self.positions.append(record)

    def publish_task(self, task: dict[str, Any], agv_id: str, dispatch_seq: int) -> str:
        if self.client is None:
            raise RuntimeError("dispatcher is not started")
        payload = build_task_payload(task, agv_id, dispatch_seq=dispatch_seq)
        topic = topic_for(agv_id, "task")
        info = self.client.publish(topic, json.dumps(payload, ensure_ascii=False), qos=1)
        info.wait_for_publish(timeout=5.0)
        if info.rc != mqtt.MQTT_ERR_SUCCESS:
            raise RuntimeError(f"publish failed on {topic}: rc={info.rc}")
        record = {"topic": topic, "agv_id": agv_id, "task_id": payload["task_id"],
                  "dispatch_seq": dispatch_seq, "published_at": now_iso()}
        with self.lock:
            self.published.append(record)
        return topic

    def snapshot(self) -> dict[str, Any]:
        with self.lock:
            return {
                "published": list(self.published),
                "statuses": list(self.statuses),
                "positions": list(self.positions),
                "invalid": list(self.invalid),
                "completed": set(self.completed),
            }


class AgvAgent(_MqttClientBase):
    """Subscribes to its own task topic and reports status + position while executing."""

    def __init__(self, agv_id: str, host: str, port: int, *, start_node: str,
                 start_xy: tuple[float, float], steps: int = 4, step_delay: float = 0.01,
                 service_scale: float = 0.01, client_id: str | None = None):
        super().__init__(client_id or _short_client_id("r4agv"), host, port)
        self.agv_id = _require_agv_id(agv_id)
        self.start_node = start_node
        self.start_xy = (float(start_xy[0]), float(start_xy[1]))
        self.steps = max(1, int(steps))
        self.step_delay = max(0.0, float(step_delay))
        self.service_scale = max(0.0, float(service_scale))
        self._queue: "queue.Queue[dict[str, Any] | None]" = queue.Queue()
        self._worker: threading.Thread | None = None
        self._stop_worker = threading.Event()
        self._state_lock = threading.Lock()
        self.current_xy = self.start_xy
        self.current_node = self.start_node
        self.battery_pct = 92.0
        self.last_state = "IDLE"
        self.error: str | None = None
        self.processed_tasks: list[str] = []
        self.published_status = 0
        self.published_positions = 0

    def _after_connect(self, client):
        client.subscribe(topic_for(self.agv_id, "task"), qos=1)

    def start(self) -> None:
        super().start()
        if not self.subscribed_event.wait(timeout=5.0):
            self.stop()
            raise TimeoutError(f"{self.agv_id} could not confirm task subscription")
        self._worker = threading.Thread(target=self._work, name=f"worker-{self.agv_id}", daemon=True)
        self._worker.start()
        self._publish_status("IDLE", detail="online")

    def stop(self) -> None:
        self._stop_worker.set()
        try:
            self._queue.put_nowait(None)
        except Exception:
            pass
        if self._worker is not None:
            self._worker.join(timeout=5.0)
            self._worker = None
        super().stop()

    def _on_message(self, client, userdata, message):
        if message.topic != topic_for(self.agv_id, "task"):
            return
        try:
            payload = json.loads(message.payload.decode("utf-8"))
        except Exception:
            return
        result = validate_message(message.topic, payload)
        if not result["valid"]:
            return
        # task_dispatch is processed asynchronously so the network loop keeps running
        self._queue.put(payload)

    def _publish_status(self, state: str, *, current_node: str | None = None,
                        task_id: str | None = None, progress: float = 0.0, detail: str = "") -> None:
        if self.client is None:
            return
        payload = build_status_payload(
            self.agv_id, state, current_node=current_node or self.current_node,
            task_id=task_id, progress=progress, battery_pct=round(self.battery_pct, 2),
            detail=detail,
        )
        self.client.publish(topic_for(self.agv_id, "status"),
                            json.dumps(payload, ensure_ascii=False), qos=1)
        with self._state_lock:
            self.last_state = state
            self.published_status += 1

    def _publish_position(self, x: float, y: float, *, node_id: str | None, task_id: str,
                          leg: str, seq: int, heading: float | None, speed: float | None) -> None:
        if self.client is None:
            return
        payload = build_position_payload(
            self.agv_id, x, y, node_id=node_id, task_id=task_id, leg=leg, seq=seq,
            heading_deg=heading, speed_mps=speed,
        )
        self.client.publish(topic_for(self.agv_id, "position"),
                            json.dumps(payload, ensure_ascii=False), qos=0)
        with self._state_lock:
            self.published_positions += 1

    def _move(self, task_id: str, leg: str, start: tuple[float, float], end: tuple[float, float],
              end_node: str) -> None:
        dx, dy = end[0] - start[0], end[1] - start[1]
        dist = math.hypot(dx, dy)
        heading = None if dist <= 1e-9 else (math.degrees(math.atan2(dy, dx)) % 360.0)
        speed = None if dist <= 1e-9 else round(dist / max(1e-9, self.steps * max(self.step_delay, 0.2)), 2)
        speed = min(speed, 1.2) if speed is not None else None
        for seq in range(self.steps + 1):
            frac = seq / self.steps
            x = start[0] + dx * frac
            y = start[1] + dy * frac
            self.current_xy = (x, y)
            self._publish_position(x, y, node_id=(end_node if seq == self.steps else None),
                                   task_id=task_id, leg=leg, seq=seq, heading=heading, speed=speed)
            if self.step_delay > 0 and seq < self.steps:
                time.sleep(self.step_delay)
        self.current_xy = (end[0], end[1])
        self.current_node = end_node

    def _execute(self, task: dict[str, Any]) -> None:
        task_id = str(task["task_id"])
        pickup, dropoff = task["pickup"], task["dropoff"]
        pickup_xy = (float(pickup["x_m"]), float(pickup["y_m"]))
        dropoff_xy = (float(dropoff["x_m"]), float(dropoff["y_m"]))

        self._publish_status("TO_PICKUP", current_node=self.current_node, task_id=task_id,
                             progress=0.0, detail=f"heading to {pickup['id']}")
        self._move(task_id, "to_pickup", self.current_xy, pickup_xy, str(pickup["id"]))

        self._publish_status("LOADING", current_node=str(pickup["id"]), task_id=task_id,
                             progress=0.0, detail="loading")
        load_delay = min(0.5, abs(float(task.get("service_s", 0.0))) * self.service_scale * 0.5)
        if load_delay > 0:
            time.sleep(load_delay)
        self._publish_status("LOADING", current_node=str(pickup["id"]), task_id=task_id,
                             progress=1.0, detail="loaded")

        self._publish_status("TO_DROPOFF", current_node=str(pickup["id"]), task_id=task_id,
                             progress=0.0, detail=f"heading to {dropoff['id']}")
        self._move(task_id, "to_dropoff", pickup_xy, dropoff_xy, str(dropoff["id"]))

        self._publish_status("UNLOADING", current_node=str(dropoff["id"]), task_id=task_id,
                             progress=0.0, detail="unloading")
        unload_delay = min(0.5, abs(float(task.get("service_s", 0.0))) * self.service_scale * 0.5)
        if unload_delay > 0:
            time.sleep(unload_delay)
        self._publish_status("UNLOADING", current_node=str(dropoff["id"]), task_id=task_id,
                             progress=1.0, detail="unloaded")

        with self._state_lock:
            self.battery_pct = max(20.0, self.battery_pct - 2.0)
            self.processed_tasks.append(task_id)
        self._publish_status("IDLE", current_node=str(dropoff["id"]), task_id=task_id,
                             progress=1.0, detail="task complete")

    def _work(self) -> None:
        while not self._stop_worker.is_set():
            try:
                task = self._queue.get(timeout=0.2)
            except queue.Empty:
                continue
            if task is None:
                return
            try:
                self._execute(task)
            except Exception as exc:  # keep the worker alive; report ERROR over MQTT
                self.error = f"{type(exc).__name__}: {exc}"
                try:
                    self._publish_status("ERROR", task_id=str(task.get("task_id", "")),
                                         detail=self.error)
                except Exception:
                    pass


def run_demo(factory_path: Path = FACTORY_PATH, host: str = "127.0.0.1", port: int = 1883, *,
             embedded: bool = False, agv_count: int = 2, max_tasks: int = 4, steps: int = 4,
             step_delay: float = 0.01, service_scale: float = 0.01, timeout: float = 30.0,
             starts: list[str] | None = None, out_path: Path | None = None,
             result_out: bool = True) -> dict[str, Any]:
    """Run the dispatcher + AGV agents against a broker and return a result summary."""
    _require_paho()
    factory_path = Path(factory_path).resolve()
    factory = json.loads(factory_path.read_text(encoding="utf-8"))
    locs = factory.get("transport", {}).get("locations", {})
    tasks = load_demo_tasks(factory_path, limit=max(1, int(max_tasks)))
    if not tasks:
        raise RuntimeError(f"no warehouse tasks found in {factory_path}")
    agv_count = max(1, min(int(agv_count), len(tasks)))
    if starts is None:
        defaults = ["AGV-DEPOT", "CONV-01", "WH-A"]
        starts = [defaults[i % len(defaults)] for i in range(agv_count)]
    if len(starts) < agv_count:
        raise ValueError("not enough --start-nodes for --agvs")
    starts = starts[:agv_count]
    for node in starts:
        if node not in locs:
            raise ValueError(f"start node missing from factory_data.transport.locations: {node}")

    broker = None
    if embedded:
        from mqtt_broker import MQTTBroker
        broker = MQTTBroker("127.0.0.1", 0).start()
        host, port = broker.address
    port = int(port)

    prefix = f"r4{os.getpid() % 100000}"
    dispatcher = AgvDispatcher(host, port, client_id=_short_client_id(prefix + "d"))
    agents: list[AgvAgent] = []
    started = time.time()
    try:
        dispatcher.start()
        for i in range(agv_count):
            agv_id = f"AGV-{i + 1:02d}"
            node = starts[i]
            agent = AgvAgent(
                agv_id, host, port, start_node=node,
                start_xy=(float(locs[node]["x_m"]), float(locs[node]["y_m"])),
                steps=steps, step_delay=step_delay, service_scale=service_scale,
                client_id=_short_client_id(prefix + "a", i),
            )
            agent.start()
            agents.append(agent)

        # Round-robin assignment with urgent tasks already sorted first.
        for seq, task in enumerate(tasks, start=1):
            agent = agents[(seq - 1) % agv_count]
            dispatcher.publish_task(task, agent.agv_id, seq)

        expected = {t["task_id"] for t in tasks}
        deadline = time.time() + max(1.0, float(timeout))
        while time.time() < deadline:
            snap = dispatcher.snapshot()
            if expected.issubset(snap["completed"]):
                break
            time.sleep(0.05)
        # Let the final QoS 1 status/position packets drain before disconnecting clients.
        time.sleep(0.15)
        snap = dispatcher.snapshot()
        all_completed = expected.issubset(snap["completed"])
        per_agv: dict[str, Any] = {}
        for agent in agents:
            statuses = [s["payload"]["state"] for s in snap["statuses"]
                        if s["payload"]["agv_id"] == agent.agv_id]
            positions = [p["payload"] for p in snap["positions"]
                         if p["payload"]["agv_id"] == agent.agv_id]
            per_agv[agent.agv_id] = {
                "start_node": agent.start_node,
                "tasks_processed": list(agent.processed_tasks),
                "status_count": len(statuses),
                "position_count": len(positions),
                "states_seen": sorted(set(statuses)),
                "final_state": agent.last_state,
                "battery_pct": round(agent.battery_pct, 2),
                "last_position": positions[-1] if positions else None,
                "error": agent.error,
            }
        result = {
            "schema": "capstone3.mqtt_agv_bridge.result.v1",
            "generated_at": now_iso(),
            "mode": "embedded-in-process" if embedded else "external-broker",
            "broker": {"host": host, "port": port},
            "duration_s": round(time.time() - started, 3),
            "agv_count": agv_count,
            "tasks_published": len(snap["published"]),
            "tasks_completed": len(snap["completed"]),
            "expected_task_ids": sorted(expected),
            "completed_task_ids": sorted(snap["completed"]),
            "all_completed": all_completed,
            "statuses_received": len(snap["statuses"]),
            "positions_received": len(snap["positions"]),
            "invalid_messages": snap["invalid"],
            "publish_log": snap["published"],
            "agvs": per_agv,
        }
    finally:
        for agent in reversed(agents):
            agent.stop()
        dispatcher.stop()
        if broker is not None:
            broker.stop()

    if result_out and out_path is not None:
        out_path = Path(out_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        result["result_path"] = str(out_path)
    return result


def main() -> int:
    ap = argparse.ArgumentParser(description="R4: AGV MQTT task dispatch + status/position bridge demo")
    ap.add_argument("--host", default="127.0.0.1", help="external broker host (ignored with --demo)")
    ap.add_argument("--port", type=int, default=1883, help="external broker port (ignored with --demo)")
    ap.add_argument("--demo", action="store_true",
                    help="start an in-process broker on 127.0.0.1 with an ephemeral port")
    ap.add_argument("--factory", default=str(FACTORY_PATH))
    ap.add_argument("--agvs", type=int, default=2)
    ap.add_argument("--max-tasks", type=int, default=4)
    ap.add_argument("--steps", type=int, default=4, help="position reports per travel leg")
    ap.add_argument("--step-delay", type=float, default=0.01)
    ap.add_argument("--service-scale", type=float, default=0.01)
    ap.add_argument("--timeout", type=float, default=30.0)
    ap.add_argument("--start-nodes", default="", help="comma-separated, default AGV-DEPOT,CONV-01")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    args = ap.parse_args()
    starts = [s.strip() for s in args.start_nodes.split(",") if s.strip()] or None
    result = run_demo(
        Path(args.factory).resolve(), args.host, args.port, embedded=args.demo,
        agv_count=args.agvs, max_tasks=args.max_tasks, steps=args.steps,
        step_delay=args.step_delay, service_scale=args.service_scale, timeout=args.timeout,
        starts=starts, out_path=Path(args.out).resolve(),
    )
    print(f"[{'OK' if result['all_completed'] else 'FAIL'}] mqtt_agv_bridge ({result['mode']}) "
          f"{result['broker']['host']}:{result['broker']['port']} - "
          f"{result['tasks_published']} tasks published, {result['tasks_completed']} completed, "
          f"{result['statuses_received']} status / {result['positions_received']} position reports")
    for agv_id, info in result["agvs"].items():
        print(f"     {agv_id}: tasks={info['tasks_processed']} final={info['final_state']} "
              f"battery={info['battery_pct']}% status={info['status_count']} "
              f"position={info['position_count']}")
    print(f"     -> {result.get('result_path', args.out)}")
    return 0 if result["all_completed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
