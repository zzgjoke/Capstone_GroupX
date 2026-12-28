#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Minimal embedded MQTT 3.1.1 broker for Capstone 3 (no Mosquitto needed).

Implements enough of the OASIS MQTT 3.1.1 wire protocol for paho-mqtt 2.x:
CONNECT/CONNACK, PUBLISH (QoS 0/1), PUBACK, SUBSCRIBE/SUBACK (QoS 0 delivery),
UNSUBSCRIBE/UNSUBACK, PINGREQ/PINGRESP and DISCONNECT, including '+' / '#'
topic wildcards.

Standalone (from repository root):
    python Python_Scripts/R4_MQTT/scripts/mqtt_broker.py --host 127.0.0.1 --port 1883

Embedded (used by run_digital_twin.py):
    broker = MQTTBroker(port=1883); broker.start(); ...; broker.stop()
"""
from __future__ import annotations

import argparse
import socket
import socketserver
import struct
import threading
import time
from typing import Dict, Set


def _read_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("socket closed")
        buf.extend(chunk)
    return bytes(buf)


def _read_remaining_length(sock: socket.socket) -> int:
    multiplier = 1
    value = 0
    for _ in range(4):
        b = _read_exact(sock, 1)[0]
        value += (b & 127) * multiplier
        if not (b & 128):
            return value
        multiplier *= 128
    raise ValueError("malformed MQTT remaining length")


def _encode_remaining_length(length: int) -> bytes:
    out = bytearray()
    while True:
        digit = length % 128
        length //= 128
        if length > 0:
            digit |= 0x80
        out.append(digit)
        if length == 0:
            break
    return bytes(out)


def _read_utf8(data: bytes, pos: int) -> tuple[str, int]:
    ln = struct.unpack_from("!H", data, pos)[0]
    pos += 2
    s = data[pos:pos + ln].decode("utf-8", errors="replace")
    return s, pos + ln


def topic_matches(topic_filter: str, topic: str) -> bool:
    """MQTT 3.1.1 topic filter matching with '+' and '#' wildcards."""
    if topic_filter == "#":
        return True
    fparts = topic_filter.split("/")
    tparts = topic.split("/")
    for i, fp in enumerate(fparts):
        if fp == "#":
            return True
        if i >= len(tparts):
            return False
        if fp == "+":
            continue
        if fp != tparts[i]:
            return False
    return len(fparts) == len(tparts)


class _Client:
    __slots__ = ("sock", "client_id", "subscriptions", "send_lock", "connected")

    def __init__(self, sock: socket.socket):
        self.sock = sock
        self.client_id = ""
        self.subscriptions: Set[str] = set()
        self.send_lock = threading.Lock()
        self.connected = True

    def send_raw(self, data: bytes) -> None:
        with self.send_lock:
            self.sock.sendall(data)


class _BrokerCore:
    def __init__(self, broker: "MQTTBroker"):
        self.broker = broker
        self.clients: Dict[int, _Client] = {}
        self.lock = threading.RLock()
        self._next_cid = 1

    def add_client(self, client: _Client) -> int:
        with self.lock:
            cid = self._next_cid
            self._next_cid += 1
            self.clients[cid] = client
            return cid

    def remove_client(self, cid: int) -> None:
        with self.lock:
            self.clients.pop(cid, None)

    def publish(self, topic: str, payload: bytes) -> int:
        body = struct.pack("!H", len(topic.encode("utf-8"))) + topic.encode("utf-8") + payload
        packet = bytes([0x30]) + _encode_remaining_length(len(body)) + body
        delivered = 0
        with self.lock:
            targets = []
            for client in self.clients.values():
                if any(topic_matches(f, topic) for f in client.subscriptions):
                    targets.append(client)
        for client in targets:
            try:
                client.send_raw(packet)
                delivered += 1
            except OSError:
                pass
        return delivered


class _Handler(socketserver.BaseRequestHandler):
    def handle(self):
        core: _BrokerCore = self.server.core  # type: ignore[attr-defined]
        client = _Client(self.request)
        cid = core.add_client(client)
        self.request.settimeout(30.0)
        try:
            while client.connected:
                first = self.request.recv(1)
                if not first:
                    break
                fixed = first[0]
                ptype = fixed >> 4
                flags = fixed & 0x0F
                rem_len = _read_remaining_length(self.request)
                payload = _read_exact(self.request, rem_len) if rem_len else b""

                if ptype == 1:  # CONNECT
                    self._handle_connect(client, payload)
                elif ptype == 3:  # PUBLISH
                    self._handle_publish(core, client, payload, flags)
                elif ptype == 8:  # SUBSCRIBE
                    self._handle_subscribe(client, payload)
                elif ptype == 10:  # UNSUBSCRIBE
                    self._handle_unsubscribe(client, payload)
                elif ptype == 12:  # PINGREQ
                    client.send_raw(b"\xD0\x00")
                elif ptype == 14:  # DISCONNECT
                    break
                # PUBACK / PUBREC / PUBREL / PUBCOMP are accepted silently
        except (ConnectionError, OSError, socket.timeout, ValueError, struct.error):
            pass
        finally:
            client.connected = False
            core.remove_client(cid)
            try:
                self.request.close()
            except OSError:
                pass

    @staticmethod
    def _handle_connect(client: _Client, payload: bytes) -> None:
        pos = 0
        _proto, pos = _read_utf8(payload, pos)
        pos += 1  # protocol level
        connect_flags = payload[pos]
        pos += 1
        _keepalive = struct.unpack_from("!H", payload, pos)[0]
        pos += 2
        client_id, pos = _read_utf8(payload, pos)
        if connect_flags & 0x04 and pos + 4 <= len(payload):  # will flag
            _will_topic, pos = _read_utf8(payload, pos)
            wl = struct.unpack_from("!H", payload, pos)[0]
            pos += 2 + wl
        if connect_flags & 0x80 and pos + 2 <= len(payload):  # username
            _u, pos = _read_utf8(payload, pos)
        if connect_flags & 0x40 and pos + 2 <= len(payload):  # password
            _p, pos = _read_utf8(payload, pos)
        client.client_id = client_id
        # Session Present = 0, Return Code = 0 (accepted)
        client.send_raw(b"\x20\x02\x00\x00")

    @staticmethod
    def _handle_publish(core: _BrokerCore, client: _Client, payload: bytes, flags: int) -> None:
        qos = (flags >> 1) & 0x03
        topic, pos = _read_utf8(payload, 0)
        pid = None
        if qos > 0:
            pid = struct.unpack_from("!H", payload, pos)[0]
            pos += 2
        body = payload[pos:]
        core.publish(topic, body)
        if qos == 1 and pid is not None:
            client.send_raw(bytes([0x40, 0x02]) + struct.pack("!H", pid))
        elif qos == 2 and pid is not None:
            # Minimal QoS2 acceptance: PUBREC; most clients downgrade gracefully.
            client.send_raw(bytes([0x50, 0x02]) + struct.pack("!H", pid))

    @staticmethod
    def _handle_subscribe(client: _Client, payload: bytes) -> None:
        pid = struct.unpack_from("!H", payload, 0)[0]
        pos = 2
        granted = []
        while pos < len(payload):
            flt, pos = _read_utf8(payload, pos)
            _req_qos = payload[pos]
            pos += 1
            client.subscriptions.add(flt)
            granted.append(0x00)  # grant QoS 0
        body = struct.pack("!H", pid) + bytes(granted)
        client.send_raw(bytes([0x90]) + _encode_remaining_length(len(body)) + body)

    @staticmethod
    def _handle_unsubscribe(client: _Client, payload: bytes) -> None:
        pid = struct.unpack_from("!H", payload, 0)[0]
        pos = 2
        while pos < len(payload):
            flt, pos = _read_utf8(payload, pos)
            client.subscriptions.discard(flt)
        body = struct.pack("!H", pid)
        client.send_raw(bytes([0xB0, 0x02]) + body)


class MQTTBroker:
    """Threaded embedded MQTT 3.1.1 broker."""

    def __init__(self, host: str = "127.0.0.1", port: int = 1883):
        self.host = host
        self.port = int(port)
        self._server: socketserver.ThreadingTCPServer | None = None
        self._thread: threading.Thread | None = None
        self.core = _BrokerCore(self)
        self._last_publish = None
        self._ack_pid = None

    def start(self) -> "MQTTBroker":
        core = self.core

        class _Server(socketserver.ThreadingTCPServer):
            allow_reuse_address = True
            daemon_threads = True

        self._server = _Server((self.host, self.port), _Handler)
        self._server.core = core  # type: ignore[attr-defined]
        # support port=0 (OS-assigned ephemeral port) for isolated unit tests
        self.port = int(self._server.server_address[1])
        self._thread = threading.Thread(target=self._server.serve_forever, kwargs={"poll_interval": 0.2},
                                        name="mqtt-broker", daemon=True)
        self._thread.start()
        return self

    def serve_forever(self) -> None:
        if self._server is None:
            self.start()
        assert self._thread is not None
        try:
            while self._thread.is_alive():
                self._thread.join(timeout=0.5)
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
            self._thread.join(timeout=2)
        self._thread = None

    @property
    def address(self) -> tuple[str, int]:
        return self.host, self.port


def main():
    from pathlib import Path
    ap = argparse.ArgumentParser(description="Minimal embedded MQTT 3.1.1 broker")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=1883)
    ap.add_argument("--stop-file", default="", help="gracefully stop when this marker file exists")
    args = ap.parse_args()
    broker = MQTTBroker(args.host, args.port)
    broker.start()
    print(f"[MQTT] broker listening on {args.host}:{broker.port} (Ctrl+C to stop)", flush=True)
    stop_file = Path(args.stop_file) if args.stop_file else None
    try:
        if stop_file is None:
            broker.serve_forever()
        else:
            try:
                while broker._thread is not None and broker._thread.is_alive() and not stop_file.exists():
                    broker._thread.join(timeout=0.2)
            except KeyboardInterrupt:
                pass
            finally:
                broker.stop()
    finally:
        broker.stop()
        print("[MQTT] broker stopped", flush=True)


if __name__ == "__main__":
    main()
