#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""paho-mqtt shop-floor sensor simulator for Capstone 3.

Publishes 13 sensor points (4 CNC + CMM + raw buffer + warehouse) to:
    twin/shop/sensors/<SENSOR_ID>        QoS 1 JSON telemetry
    twin/shop/sim/status                 simulator lifecycle JSON

A deterministic fault is injected into CNC-02 (temperature + vibration) so the
processor can demonstrate threshold alarm -> device disable -> A* replan.

Standalone (from repository root):
    python Python_Scripts/R4_MQTT/scripts/mqtt_simulator.py --host 127.0.0.1 --port 1883 --ticks 24 --interval 0.5
"""
from __future__ import annotations

import argparse
import json
import math
import random
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

import paho.mqtt.client as mqtt

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R4_MQTT"
FACTORY_PATH = OUT_DIR / "factory_data.json"
TOPIC_SENSOR = "twin/shop/sensors/{sensor_id}"
TOPIC_STATUS = "twin/shop/sim/status"


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds")


def _baseline(sensor: dict) -> tuple[float, float]:
    """(mean, std) realistic normal value by metric/target_type."""
    metric = sensor["metric"]
    tid = sensor["target_id"]
    if metric == "temperature":
        if tid.startswith("CNC"):
            return 61.0, 1.6
        if tid == "CMM-01":
            return 22.2, 0.5
        if tid == "RAW-BUF":
            return 25.0, 0.8
        return 24.0, 0.9
    if metric == "vibration":
        if tid.startswith("CNC"):
            return 2.15, 0.28
        return 0.65, 0.10  # CMM
    if metric == "humidity":
        return 52.0, 2.5
    return 25.0, 1.0


def sample_sensor(sensor: dict, tick: int, rng: random.Random, fault: dict) -> tuple[float, bool]:
    mean, std = _baseline(sensor)
    # slow periodic drift + noise
    drift = math.sin((tick + len(sensor["id"])) * 0.35) * std * 0.35
    value = rng.gauss(mean, std) + drift
    fault_injected = False
    if (sensor["target_id"] == fault["device"] and sensor["metric"] in fault["metrics"]
            and fault["start"] <= tick < fault["start"] + fault["cycles"]):
        fault_injected = True
        age = tick - fault["start"]
        if sensor["metric"] == "temperature":
            # 78 -> 88 C ramp, first breach often on the second fault cycle
            value = 78.0 + min(age, 4) * 2.4 + rng.gauss(0, 0.8)
        elif sensor["metric"] == "vibration":
            value = 3.8 + min(age, 4) * 0.62 + rng.gauss(0, 0.12)
    value = max(0.0, round(value, 2))
    return value, fault_injected


class SensorSimulator:
    def __init__(
        self,
        host: str = "127.0.0.1",
        port: int = 1883,
        ticks: int = 24,
        interval: float = 0.5,
        seed: int = 42,
        fault_device: str = "CNC-02",
        fault_start: int = 4,
        fault_cycles: int = 9,
        fault_metrics: tuple[str, ...] = ("temperature", "vibration"),
        factory_path: Path = FACTORY_PATH,
    ):
        self.host = host
        self.port = port
        self.ticks = int(ticks)
        self.interval = float(interval)
        self.seed = int(seed)
        self.fault = {
            "device": fault_device,
            "start": int(fault_start),
            "cycles": int(fault_cycles),
            "metrics": set(fault_metrics),
        }
        self.factory = json.loads(Path(factory_path).read_text(encoding="utf-8"))
        self.sensors = sorted(self.factory["sensors"], key=lambda s: s["id"])
        self.client: mqtt.Client | None = None
        self._connected = threading.Event()
        self.connected = False
        self.published = 0
        self.alarms_injected = 0

    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        if not reason_code.is_failure:
            self._connected.set()
            self.connected = True

    def _on_disconnect(self, client, userdata, flags, reason_code, properties=None):
        if reason_code is not None and not getattr(reason_code, "is_failure", False):
            self.connected = False

    def connect(self) -> None:
        self.client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"capstone3-sim-{int(time.time() * 1000) % 1000000}",
            protocol=mqtt.MQTTv311,
        )
        self.client.on_connect = self._on_connect
        self.client.on_disconnect = self._on_disconnect
        self.client.connect(self.host, self.port, keepalive=30)
        self.client.loop_start()
        if not self._connected.wait(timeout=5.0):
            self.client.loop_stop()
            raise TimeoutError(f"simulator could not connect to MQTT broker {self.host}:{self.port}")

    def publish_status(self, state: str, **extra) -> None:
        if self.client is None:
            return
        payload = {"state": state, "timestamp": now_iso(), "ticks": self.ticks,
                   "interval_s": self.interval, "fault_device": self.fault["device"], **extra}
        self.client.publish(TOPIC_STATUS, json.dumps(payload, ensure_ascii=False), qos=1)

    def run(self) -> dict:
        rng = random.Random(self.seed)
        self.connect()
        assert self.client is not None
        self.publish_status("STARTED")
        print(f"[SIM] publishing {len(self.sensors)} sensors x {self.ticks} ticks @ {self.interval}s "
              f"({self.ticks * self.interval:.1f}s) -> mqtt://{self.host}:{self.port} "
              f"fault={self.fault['device']}@{self.fault['start']}+{self.fault['cycles']}", flush=True)
        t_start = time.time()
        try:
            for tick in range(self.ticks):
                # 1) periodic fault pre-cursor at fault_start-2 (temperature rising)
                for sensor in self.sensors:
                    value, injected = sample_sensor(sensor, tick, rng, self.fault)
                    msg = {
                        "timestamp": now_iso(),
                        "tick": tick,
                        "sim_time_s": round(time.time() - t_start, 3),
                        "sensor_id": sensor["id"],
                        "target_id": sensor["target_id"],
                        "metric": sensor["metric"],
                        "value": value,
                        "unit": sensor["unit"],
                        "alarm_high": sensor["alarm_high"],
                        "label": sensor.get("label", ""),
                        "fault_injected": injected,
                    }
                    info = self.client.publish(
                        TOPIC_SENSOR.format(sensor_id=sensor["id"]),
                        json.dumps(msg, ensure_ascii=False), qos=1,
                    )
                    self.published += 1
                    if injected and value > sensor["alarm_high"]:
                        self.alarms_injected += 1
                if tick < self.ticks - 1:
                    time.sleep(self.interval)
            self.publish_status("COMPLETE", published=self.published, alarms_injected=self.alarms_injected)
            time.sleep(0.25)
        finally:
            self.client.loop_stop()
            try:
                self.client.disconnect()
            except Exception:
                pass
        return {"published": self.published, "alarms_injected": self.alarms_injected,
                "ticks": self.ticks, "duration_s": round(time.time() - t_start, 2)}


class SimulatorThread(threading.Thread):
    """Run a SensorSimulator in the background for the orchestrator/dashboard."""

    def __init__(self, **kwargs):
        super().__init__(name="mqtt-simulator", daemon=True)
        self.sim = SensorSimulator(**kwargs)
        self.result: dict = {}
        self.error: BaseException | None = None

    def run(self):
        try:
            self.result = self.sim.run()
        except BaseException as exc:  # noqa: BLE001
            self.error = exc


def main():
    ap = argparse.ArgumentParser(description="MQTT shop-floor sensor simulator")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=1883)
    ap.add_argument("--ticks", type=int, default=24)
    ap.add_argument("--interval", type=float, default=0.5)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--fault-device", default="CNC-02")
    ap.add_argument("--fault-start", type=int, default=4)
    ap.add_argument("--fault-cycles", type=int, default=9)
    ap.add_argument("--fault-metrics", default="temperature,vibration")
    ap.add_argument("--factory", default=str(FACTORY_PATH))
    ap.add_argument("--result-json", default="", help="write simulator result JSON for the orchestrator")
    args = ap.parse_args()
    sim = SensorSimulator(
        host=args.host, port=args.port, ticks=args.ticks, interval=args.interval,
        seed=args.seed, fault_device=args.fault_device, fault_start=args.fault_start,
        fault_cycles=args.fault_cycles,
        fault_metrics=tuple(x.strip() for x in args.fault_metrics.split(",") if x.strip()),
        factory_path=Path(args.factory),
    )
    res = sim.run()
    if args.result_json:
        out = Path(args.result_json)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[SIM] done: {res}")


if __name__ == "__main__":
    main()
