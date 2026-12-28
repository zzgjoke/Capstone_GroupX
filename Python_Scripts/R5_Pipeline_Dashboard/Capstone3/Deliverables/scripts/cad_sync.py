#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Synchronize runtime machine states to CAD (DXF snapshot + optional AutoCAD COM).

The runtime state runtime/state.json (written by mqtt_processor) is reflected
into a live DXF snapshot using ezdxf: disabled machines are recolored red,
status labels are overlaid and a timestamp/title block is refreshed.
If --autocad is passed, pyautocad also tries to update an already-running
AutoCAD session through COM (gracefully falls back to DXF-only on any error).

Outputs:
    CAD_Models/factory_layout_live.dxf
    Output_Data/cad_live_preview.png
    runtime/cad_sync.json

Standalone once:
    python scripts/cad_sync.py
Watch mode:
    python scripts/cad_sync.py --watch --interval 0.5
"""
from __future__ import annotations

import argparse
import json
import os
import threading
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import ezdxf
from ezdxf.enums import TextEntityAlignment

ROOT = Path(__file__).resolve().parents[1]
CAD_DIR = ROOT / "CAD_Models"
BASE_DXF = CAD_DIR / "factory_layout.dxf"
LIVE_DXF = CAD_DIR / "factory_layout_live.dxf"
FACTORY_PATH = ROOT / "Output_Data" / "factory_data.json"
STATE_PATH = ROOT / "runtime" / "state.json"
STATUS_PATH = ROOT / "runtime" / "cad_sync.json"
PREVIEW_PATH = ROOT / "Output_Data" / "cad_live_preview.png"


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def atomic_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + f".{threading.get_ident()}.tmp")
    data = json.dumps(payload, ensure_ascii=False, indent=2)
    tmp.write_text(data, encoding="utf-8")
    for _ in range(40):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(0.02)
    try:
        path.write_text(data, encoding="utf-8")
    finally:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass


def _rel(path: Path, root: Path = ROOT) -> str:
    try:
        return Path(path).resolve().relative_to(Path(root).resolve()).as_posix()
    except Exception:
        return str(path)


def _load_state(state_path: Path = STATE_PATH) -> dict:
    state_path = Path(state_path)
    if state_path.exists():
        try:
            return json.loads(state_path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"machines": [], "disabled_machines": [], "phase": "NO_STATE", "updated_at": now_iso()}


def _ensure_layer(doc, name: str, color: int) -> None:
    if name not in doc.layers:
        layer = doc.layers.add(name)
        layer.dxf.color = color
    else:
        doc.layers.get(name).dxf.color = color


def _set_attrib(insert, tag: str, value: str, x: float, y: float) -> None:
    for att in insert.attribs:
        if att.dxf.tag == tag:
            att.dxf.text = str(value)
            return
    try:
        insert.add_attrib(tag, str(value), insert=(x, y),
                          dxfattribs={"height": 140, "layer": "STATUS_TEXT", "style": "Standard"})
    except Exception:
        pass


def _render_preview(factory: dict, machine_states: dict, phase: str, out_path: Path) -> bool:
    """Render a clean 16:9 PNG summary from factory_data + live machine states."""
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        from matplotlib.patches import Polygon as MplPolygon
    except Exception:
        return False
    try:
        fig, ax = plt.subplots(figsize=(16, 9), dpi=130)
        fig.patch.set_facecolor("#07111f")
        ax.set_facecolor("#07111f")
        layout = factory["layout"]
        ax.add_patch(plt.Rectangle((layout["x_min"] / 1000, layout["y_min"] / 1000),
                                   layout["width_m"], layout["height_m"],
                                   fill=False, edgecolor="#38bdf8", linewidth=2.0))
        area_colors = {"raw_buffer": "#f59e0b", "conveyor": "#22d3ee", "warehouse": "#a78bfa",
                       "warehouse_zone": "#7c3aed", "agv_depot": "#94a3b8"}
        areas = factory["areas"]
        for key, rec in areas.items():
            if key == "warehouse_zones":
                for z in rec:
                    pts = [(x / 1000, y / 1000) for x, y in z["polygon_mm"]]
                    ax.add_patch(MplPolygon(pts, closed=True, facecolor="#4c1d95", alpha=0.35,
                                            edgecolor="#a78bfa", linewidth=1.1))
                    ax.text(z["center_m"][0], z["center_m"][1], z["id"], color="#ddd6fe",
                            fontsize=9, ha="center", va="center", weight="bold")
            elif key in area_colors:
                pts = [(x / 1000, y / 1000) for x, y in rec["polygon_mm"]]
                ax.add_patch(MplPolygon(pts, closed=True, facecolor=area_colors[key], alpha=0.18,
                                        edgecolor=area_colors[key], linewidth=1.5))
                ax.text(rec["center_m"][0], rec["center_m"][1], rec["id"], color=area_colors[key],
                        fontsize=9, ha="center", va="center", weight="bold")
        for m in factory["machines"] + factory["inspection"]:
            st = machine_states.get(m["id"], {})
            disabled = st.get("status") in ("DISABLED", "OFFLINE") or st.get("enabled") is False
            color = "#ef4444" if disabled else ("#38bdf8" if m["type"] == "CMM" else "#22c55e")
            pts = [(x / 1000, y / 1000) for x, y in m["polygon_mm"]]
            ax.add_patch(MplPolygon(pts, closed=True, facecolor=color, alpha=0.32,
                                    edgecolor=color, linewidth=2.0))
            ax.text(m["center_m"][0], m["center_m"][1] + 0.35, m["id"], color="white",
                    fontsize=10.5, ha="center", va="center", weight="bold")
            status_txt = "DISABLED / ALARM" if disabled else "RUNNING"
            ax.text(m["center_m"][0], m["center_m"][1] - 0.35, status_txt, color=color,
                    fontsize=8.5, ha="center", va="center")
        for s in factory["sensors"]:
            x, y = s["center_mm"][0] / 1000, s["center_mm"][1] / 1000
            ax.plot(x, y, marker="o", markersize=4.5, color="#fde047", markeredgecolor="#0f172a")
        ax.scatter([], [], color="#fde047", label="IoT sensor points")
        ax.scatter([], [], color="#22c55e", label="Machine RUNNING")
        ax.scatter([], [], color="#ef4444", label="Machine DISABLED")
        title = "NEXUS GEARWORKS · CAPSTONE 3 DIGITAL TWIN · LIVE CAD SNAPSHOT"
        ax.set_title(title, color="#e2e8f0", fontsize=15, weight="bold", pad=14)
        ax.text(0.5, 1.005, f"phase={phase} · 4 CNC + 1 CMM · 13 sensors · units: metres · sync {now_iso()}",
                transform=ax.transAxes, color="#7dd3fc", fontsize=9, ha="center", va="bottom")
        ax.set_xlim(layout["x_min"] / 1000 - 1.5, layout["x_max"] / 1000 + 1.5)
        ax.set_ylim(layout["y_min"] / 1000 - 1.5, layout["y_max"] / 1000 + 1.5)
        ax.set_aspect("equal")
        ax.tick_params(colors="#64748b", labelsize=8)
        for spine in ax.spines.values():
            spine.set_color("#1e3a5f")
        ax.grid(True, color="#1e293b", linewidth=0.5, alpha=0.6)
        ax.set_xlabel("X (m)", color="#94a3b8")
        ax.set_ylabel("Y (m)", color="#94a3b8")
        leg = ax.legend(loc="upper right", facecolor="#0f172a", edgecolor="#334155", fontsize=8)
        for txt in leg.get_texts():
            txt.set_color("#cbd5e1")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        fig.tight_layout()
        fig.savefig(out_path, facecolor=fig.get_facecolor())
        plt.close(fig)
        return True
    except Exception:
        try:
            plt.close("all")
        except Exception:
            pass
        return False


def _sync_autocad(factory: dict, disabled: set[str]) -> str:
    """Optional pyautocad COM sync against a running AutoCAD session."""
    try:
        from pyautocad import APoint, Autocad  # type: ignore
    except Exception as exc:  # noqa: BLE001
        return f"unavailable: {exc}"
    try:
        acad = Autocad(create_if_not_exists=False)
        updated = 0
        for obj in acad.iter_objects("BlockReference"):
            try:
                bname = obj.EffectiveName
            except Exception:
                try:
                    bname = obj.Name
                except Exception:
                    continue
            if bname not in ("CNC_MACHINE", "CMM_STATION"):
                continue
            mid = ""
            try:
                attrs = obj.GetAttributes()
                for a in attrs:
                    try:
                        if str(a.TagString).upper() == "MACHINE_ID":
                            mid = str(a.TextString)
                    except Exception:
                        pass
            except Exception:
                pass
            if not mid:
                continue
            try:
                obj.ColorIndex = 1 if mid in disabled else 3
                updated += 1
            except Exception:
                pass
        acad.prompt(f"[Capstone3] CAD sync {now_iso()} disabled={sorted(disabled)} updated={updated}")
        return f"connected: updated {updated} block references"
    except Exception as exc:  # noqa: BLE001
        return f"fallback (AutoCAD COM not available: {exc})"


def sync_once(
    use_autocad: bool = False,
    render_preview: bool = True,
    *,
    base_dxf: Path = BASE_DXF,
    live_dxf: Path = LIVE_DXF,
    factory_path: Path = FACTORY_PATH,
    state_path: Path = STATE_PATH,
    status_path: Path = STATUS_PATH,
    preview_path: Path = PREVIEW_PATH,
) -> dict:
    """Write live DXF snapshot from runtime/state.json and return sync metadata.

    All inputs/outputs are injectable paths so the DXF writer can be unit-tested
    with a tiny fixture and without AutoCAD or matplotlib.
    """
    base_dxf, live_dxf = Path(base_dxf), Path(live_dxf)
    factory_path, state_path = Path(factory_path), Path(state_path)
    status_path, preview_path = Path(status_path), Path(preview_path)
    factory = json.loads(factory_path.read_text(encoding="utf-8"))
    state = _load_state(state_path)
    disabled = set(state.get("disabled_machines", []))
    machine_states = {m["id"]: m for m in state.get("machines", []) if isinstance(m, dict) and "id" in m}
    for m in state.get("machines", []):
        if isinstance(m, dict) and m.get("status") == "DISABLED":
            disabled.add(m["id"])
    phase = state.get("phase", "UNKNOWN")

    doc = ezdxf.readfile(base_dxf)
    _ensure_layer(doc, "STATUS_DISABLED", 1)
    _ensure_layer(doc, "STATUS_RUNNING", 3)
    _ensure_layer(doc, "STATUS_TEXT_ALARM", 1)
    _ensure_layer(doc, "STATUS_TEXT", 2)
    msp = doc.modelspace()

    machine_centers = {}
    for m in factory["machines"] + factory["inspection"]:
        machine_centers[m["id"]] = (m["center_mm"][0], m["center_mm"][1])

    changed_blocks = 0
    for ent in list(msp.query("INSERT")):
        if ent.dxf.name not in ("CNC_MACHINE", "CMM_STATION"):
            continue
        mid = ""
        for att in ent.attribs:
            if att.dxf.tag == "MACHINE_ID":
                mid = str(att.dxf.text).strip()
                break
        if mid not in machine_centers:
            continue
        cx, cy = machine_centers[mid]
        is_off = mid in disabled
        if is_off:
            ent.dxf.layer = "STATUS_DISABLED"
            _set_attrib(ent, "STATUS", "DISABLED / ALARM", cx - 1700, cy - 900)
        else:
            _set_attrib(ent, "STATUS", "RUNNING", cx - 1700, cy - 900)
        changed_blocks += 1

    # Overlay text markers (status per machine + title banner)
    for mid, (cx, cy) in machine_centers.items():
        is_off = mid in disabled
        layer = "STATUS_TEXT_ALARM" if is_off else "STATUS_TEXT"
        txt = "DISABLED / ALARM" if is_off else "RUNNING"
        if is_off:
            msp.add_circle((cx, cy), 2050, dxfattribs={"layer": "STATUS_DISABLED"})
            msp.add_line((cx - 2300, cy - 2300), (cx + 2300, cy + 2300), dxfattribs={"layer": "STATUS_DISABLED"})
        t = msp.add_text(f"{mid}: {txt}", dxfattribs={"height": 190, "layer": layer, "style": "Standard"})
        t.set_placement((cx, cy - 1950), align=TextEntityAlignment.MIDDLE_CENTER)

    banner = msp.add_text(
        f"LIVE SYNC {now_iso()} | PHASE={phase} | DISABLED={','.join(sorted(disabled)) or 'NONE'}",
        dxfattribs={"height": 190, "layer": "STATUS_TEXT", "style": "Standard"},
    )
    banner.set_placement((20000, 22350), align=TextEntityAlignment.MIDDLE_CENTER)

    doc.header["$PROJECTNAME"] = "CAPSTONE3_DIGITAL_TWIN_SHOP_FLOOR_LIVE"
    live_dxf.parent.mkdir(parents=True, exist_ok=True)
    tmp = live_dxf.with_suffix(".tmp.dxf")
    doc.saveas(tmp)
    os.replace(tmp, live_dxf)
    preview_ok = _render_preview(factory, machine_states, phase, preview_path) if render_preview else False
    acad_status = _sync_autocad(factory, disabled) if use_autocad else "disabled (DXF snapshot only)"
    meta = {
        "synced_at": now_iso(),
        "state_updated_at": state.get("updated_at"),
        "state_sequence": state.get("sequence", 0),
        "phase": phase,
        "disabled_machines": sorted(disabled),
        "status_by_machine": {mid: ("DISABLED" if mid in disabled else "RUNNING") for mid in machine_centers},
        "live_dxf": _rel(live_dxf),
        "preview_png": _rel(preview_path) if preview_ok else None,
        "blocks_synced": changed_blocks,
        "autocad": acad_status,
        "engine": "ezdxf + shapely-derived factory_data" + ("; pyautocad" if use_autocad else ""),
    }
    atomic_json(status_path, meta)
    return meta


class CadSyncThread(threading.Thread):
    """Background CAD snapshot worker; polls state.json and syncs on change."""

    def __init__(
        self,
        interval: float = 0.5,
        use_autocad: bool = False,
        *,
        render_preview: bool = True,
        state_path: Path = STATE_PATH,
        sync_kwargs: dict | None = None,
    ):
        super().__init__(name="cad-sync", daemon=True)
        self.interval = float(interval)
        self.use_autocad = use_autocad
        self.render_preview = render_preview
        self.state_path = Path(state_path)
        self.sync_kwargs = dict(sync_kwargs or {})
        self.stop_event = threading.Event()
        self.last_sig = None
        self.sync_count = 0
        self.last_meta: dict = {}
        self.error: str | None = None

    def _sync(self) -> dict:
        return sync_once(self.use_autocad, render_preview=self.render_preview,
                         state_path=self.state_path, **self.sync_kwargs)

    def run(self):
        try:
            while not self.stop_event.is_set():
                state = _load_state(self.state_path)
                sig = (state.get("sequence"), tuple(state.get("disabled_machines", [])), state.get("phase"))
                if sig != self.last_sig:
                    self.last_meta = self._sync()
                    self.last_sig = sig
                    self.sync_count += 1
                self.stop_event.wait(self.interval)
            # final snapshot
            self.last_meta = self._sync()
            self.sync_count += 1
        except Exception as exc:  # noqa: BLE001
            self.error = str(exc)

    def stop(self):
        self.stop_event.set()
        self.join(timeout=10.0)


def main():
    ap = argparse.ArgumentParser(description="Sync runtime state into live DXF / preview")
    ap.add_argument("--watch", action="store_true")
    ap.add_argument("--interval", type=float, default=0.5)
    ap.add_argument("--autocad", action="store_true", help="also try pyautocad COM sync")
    ap.add_argument("--no-preview", action="store_true", help="skip matplotlib PNG preview")
    ap.add_argument("--stop-file", default="", help="watch mode: stop cleanly when this marker file exists")
    args = ap.parse_args()
    if args.watch:
        th = CadSyncThread(interval=args.interval, use_autocad=args.autocad,
                           render_preview=not args.no_preview)
        th.start()
        stop_file = Path(args.stop_file) if args.stop_file else None
        try:
            while th.is_alive() and (stop_file is None or not stop_file.exists()):
                time.sleep(0.2)
        except KeyboardInterrupt:
            pass
        th.stop()
        meta = th.last_meta
        if th.error:
            raise RuntimeError(f"cad_sync watch failed: {th.error}")
    else:
        meta = sync_once(args.autocad, render_preview=not args.no_preview)
    print(f"[OK] CAD live snapshot -> {meta.get('live_dxf')} | preview={meta.get('preview_png')}")
    print(f"     phase={meta.get('phase')} blocks={meta.get('blocks_synced')} "
          f"disabled={meta.get('disabled_machines')} autocad={meta.get('autocad')}")


if __name__ == "__main__":
    main()
