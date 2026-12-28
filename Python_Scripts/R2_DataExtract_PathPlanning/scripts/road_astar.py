#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R2 / 兼岗 B: A* path planning + smoothing on the AGV road-network CSV.

Inputs (produced by dxf_to_csv.py or any conforming CSV set):
    Output_Data/R2_DataExtract_PathPlanning/agv_nodes.csv   node_id,node_kind,x_m,y_m,entity_ref
    Output_Data/R2_DataExtract_PathPlanning/agv_edges.csv   edge_id,from_node,to_node,length_m,speed_mps,travel_s,kind,source

The route cost is travel time (seconds).  A* reuses the shared ``astar_core`` engine.
Smoothing has two bounded, deterministic stages:
  1. redundant-waypoint removal: skip intermediate nodes only while every skipped
     waypoint stays within 0.02 m of the retained straight segment (corner cut
     bounded by tolerance);
  2. safe graph shortcut: jump i -> j only when a real road edge (i, j) exists and
     its travel time is no greater than the sub-path it replaces.

Run (from repository root):
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/road_astar.py --start AGV-DEPOT --goal WH-D
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/road_astar.py --start CONV-IN --goal WH-B --out Output_Data/R2_DataExtract_PathPlanning/road_route_demo.json
"""
from __future__ import annotations

import argparse
import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R2_DataExtract_PathPlanning"
SCRIPTS = ROOT / "scripts"
if str(SCRIPTS) not in __import__("sys").path:
    __import__("sys").path.insert(0, str(SCRIPTS))
from astar_core import astar_search  # noqa: E402

DEFAULT_NODES = OUT_DIR / "agv_nodes.csv"
DEFAULT_EDGES = OUT_DIR / "agv_edges.csv"
DEFAULT_OUT = OUT_DIR / "road_route_demo.json"


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def load_network(nodes_path: Path, edges_path: Path):
    """Load nodes and undirected edges; returns nodes, adjacency and edge lookup."""
    nodes: dict[str, dict[str, Any]] = {}
    with Path(nodes_path).open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            nodes[row["node_id"]] = {
                "id": row["node_id"], "kind": row.get("node_kind", ""),
                "x": float(row["x_m"]), "y": float(row["y_m"]),
            }
    adjacency: dict[str, list[tuple[str, float, float, str]]] = {nid: [] for nid in nodes}
    edge_lookup: dict[tuple[str, str], dict[str, float]] = {}
    with Path(edges_path).open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            a, b = row["from_node"], row["to_node"]
            if a not in nodes or b not in nodes:
                raise ValueError(f"edge references unknown node: {a} -> {b}")
            length = float(row["length_m"])
            speed = max(1e-6, float(row.get("speed_mps") or 1.0))
            travel_s = float(row.get("travel_s") or (length / speed))
            edge_id = row.get("edge_id", "")
            adjacency[a].append((b, travel_s, length, edge_id))
            adjacency[b].append((a, travel_s, length, edge_id))
            edge_lookup[(a, b)] = {"travel_s": travel_s, "length_m": length, "edge_id": edge_id}
            edge_lookup[(b, a)] = {"travel_s": travel_s, "length_m": length, "edge_id": edge_id}
    # deterministic neighbour order
    for nid in adjacency:
        adjacency[nid].sort(key=lambda item: (item[0], item[3]))
    return nodes, adjacency, edge_lookup


def _euclid(nodes: dict[str, dict[str, Any]], a: str, b: str) -> float:
    return math.hypot(nodes[a]["x"] - nodes[b]["x"], nodes[a]["y"] - nodes[b]["y"])


def shortest_path(nodes, adjacency, edge_lookup, start: str, goal: str) -> dict[str, Any]:
    """A* travel-time shortest path; returns full node path, cost and search stats."""
    if start not in nodes:
        raise ValueError(f"unknown start node: {start}")
    if goal not in nodes:
        raise ValueError(f"unknown goal node: {goal}")
    if start == goal:
        return {"found": True, "path": [start], "cost_s": 0.0, "length_m": 0.0,
                "stats": {"expanded": 0, "generated": 0, "pushed": 0, "reopened": 0,
                          "max_frontier": 0, "elapsed_ms": 0.0, "optimal": True}}
    # maximum speed = fastest edge implied speed (0.75 m/s route, 0.5 m/s spur)
    max_speed = 1.0
    for a, items in adjacency.items():
        for b, travel_s, length, _eid in items:
            if travel_s > 1e-12:
                max_speed = max(max_speed, length / travel_s)
    h = lambda nid: _euclid(nodes, nid, goal) / max_speed  # noqa: E731
    result = astar_search(
        start,
        lambda nid: [(nxt, travel_s, nxt) for nxt, travel_s, _length, _eid in adjacency[nid]],
        h,
        lambda nid: nid == goal,
    )
    if not result.found:
        return {"found": False, "path": [], "cost_s": float("inf"), "length_m": float("inf"),
                "stats": vars(result.stats) if hasattr(result.stats, "__dict__") else {}}
    path = [start] + list(result.path)
    length = sum(edge_lookup[(u, v)]["length_m"] for u, v in zip(path, path[1:]))
    return {"found": True, "path": path, "cost_s": result.cost, "length_m": length,
            "stats": vars(result.stats)}


def _is_collinear(nodes, a: str, b: str, c: str, tol_m: float = 0.02) -> bool:
    """True if b lies within tol_m of segment a-c and in the same direction."""
    ax, ay = nodes[a]["x"], nodes[a]["y"]
    bx, by = nodes[b]["x"], nodes[b]["y"]
    cx, cy = nodes[c]["x"], nodes[c]["y"]
    acx, acy = cx - ax, cy - ay
    ac_len = math.hypot(acx, acy)
    if ac_len <= 1e-12:
        return False
    # perpendicular distance from b to the finite segment a-c
    dist = abs((bx - ax) * acy - (by - ay) * acx) / ac_len
    if dist > tol_m:
        return False
    # projection parameter of b on a-c must lie inside the segment
    t = ((bx - ax) * acx + (by - ay) * acy) / (ac_len * ac_len)
    return -1e-9 <= t <= 1.0 + 1e-9


def smooth_path(nodes, edge_lookup, path: list[str], corner_tol_m: float = 0.02) -> dict[str, Any]:
    """Remove redundant collinear points and apply zero-extra-cost graph shortcuts."""
    if len(path) <= 2:
        return {"path": list(path), "collinear_removed": 0, "shortcuts_applied": 0,
                "method": "graph_shortcut+collinear_merge", "corner_tol_m": corner_tol_m}
    # 1) collinear waypoint removal.  From the current anchor, jump to the farthest
    #    path[j] such that EVERY skipped node lies within corner_tol_m of anchor->path[j].
    #    This avoids cumulative drift that a local neighbour-only check would allow.
    merged = [path[0]]
    i = 0
    last = len(path) - 1
    while i < last:
        best = i + 1
        for j in range(i + 2, last + 1):
            if all(_is_collinear(nodes, path[i], path[k], path[j], corner_tol_m)
                   for k in range(i + 1, j)):
                best = j
        merged.append(path[best])
        i = best
    collinear_removed = len(path) - len(merged)

    # 2) safe graph shortcut: jump i -> j if a direct edge exists and is no more expensive
    #    than the sub-path cost (A* already minimises travel time, so this is cost-neutral).
    shortcuts = 0
    out = [merged[0]]
    i = 0
    while i < len(merged) - 1:
        jumped = False
        for j in range(len(merged) - 1, i + 1, -1):
            direct_info = edge_lookup.get((merged[i], merged[j]))
            if direct_info is None:
                continue
            sub_cost = 0.0
            valid = True
            for k in range(i, j):
                info = edge_lookup.get((merged[k], merged[k + 1]))
                if info is None:
                    valid = False
                    break
                sub_cost += info["travel_s"]
            if valid and direct_info["travel_s"] <= sub_cost + 1e-9:
                out.append(merged[j])
                i = j
                shortcuts += 1
                jumped = True
                break
        if not jumped:
            out.append(merged[i + 1])
            i += 1
    return {"path": out, "collinear_removed": collinear_removed,
            "shortcuts_applied": shortcuts, "method": "graph_shortcut+collinear_merge",
            "corner_tol_m": corner_tol_m}


def _polyline_length(nodes, path: list[str]) -> float:
    return sum(_euclid(nodes, a, b) for a, b in zip(path, path[1:]))


def plan_route(nodes_path: Path, edges_path: Path, start: str, goal: str) -> dict[str, Any]:
    nodes, adjacency, edge_lookup = load_network(nodes_path, edges_path)
    raw = shortest_path(nodes, adjacency, edge_lookup, start, goal)
    result: dict[str, Any] = {
        "schema": "capstone3.road_astar.v1",
        "generated_at": _now_iso(),
        "start": start,
        "goal": goal,
        "found": raw["found"],
        "cost_s": round(raw["cost_s"], 3) if raw["found"] else None,
        "length_m": round(raw["length_m"], 3) if raw["found"] else None,
        "raw_path": raw["path"],
        "raw_length_m": round(raw["length_m"], 3) if raw["found"] else None,
        "stats": raw["stats"],
    }
    if raw["found"]:
        smoothed = smooth_path(nodes, edge_lookup, raw["path"])
        spath = smoothed["path"]
        result.update({
            "raw_cost_s": round(raw["cost_s"], 3),
            "smoothed_path": spath,
            "smoothed_points_m": [[round(nodes[n]["x"], 3), round(nodes[n]["y"], 3)] for n in spath],
            "smoothed_length_m": round(_polyline_length(nodes, spath), 3),
            "smoothing": {
                "method": smoothed["method"],
                "collinear_removed": smoothed["collinear_removed"],
                "shortcuts_applied": smoothed["shortcuts_applied"],
                "corner_tol_m": smoothed["corner_tol_m"],
                "raw_waypoints": len(raw["path"]),
                "smoothed_waypoints": len(spath),
            },
        })
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="R2/B: A* route planning on AGV road-network CSV")
    parser.add_argument("--nodes", default=str(DEFAULT_NODES))
    parser.add_argument("--edges", default=str(DEFAULT_EDGES))
    parser.add_argument("--start", default="AGV-DEPOT")
    parser.add_argument("--goal", default="WH-D")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    result = plan_route(Path(args.nodes).resolve(), Path(args.edges).resolve(), args.start, args.goal)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    if not args.quiet:
        if result["found"]:
            s = result["smoothing"]
            print(f"[OK] road_astar {args.start} -> {args.goal}: {result['length_m']} m, "
                  f"{result['cost_s']} s, expanded={result['stats']['expanded']}, "
                  f"waypoints {s['raw_waypoints']} -> {s['smoothed_waypoints']}")
            print(f"     raw:      {' -> '.join(result['raw_path'])}")
            print(f"     smoothed: {' -> '.join(result['smoothed_path'])}")
        else:
            print(f"[FAIL] no route {args.start} -> {args.goal}")
        print(f"     -> {out_path.resolve()}")
    return 0 if result["found"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
