#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""R3 / 兼岗 C: multi-AGV task assignment + conflict-free dispatch on the road network.

Inputs:
    Output_Data/R3_DataOrg_Dispatch/map.json    MES map (stations + road network) produced by csv_to_mes_json.py
    Output_Data/R3_DataOrg_Dispatch/tasks.json  MES transport tasks produced by csv_to_mes_json.py

Outputs:
    Output_Data/R3_DataOrg_Dispatch/dispatch_plan.csv         one row per transport task
    Output_Data/R3_DataOrg_Dispatch/dispatch_trajectory.csv   one row per executed network edge (for animation/audit)
    Output_Data/R3_DataOrg_Dispatch/dispatch_summary.json     per-AGV timeline + independent conflict verification

Algorithm
---------
1. Task assignment: urgent tasks first (then deadline_slot, task_id); each task is assigned
   greedily to the AGV minimizing estimated finish time (deadhead + service + loaded leg).
2. Prioritized planning: AGV timelines are planned one by one on a discrete 1 s time-expanded
   graph with A* (Dijkstra with exact remaining-time heuristic).  Node occupancy (including
   pickup service window) and undirected edge occupancy are reserved; when an edge/node is
   occupied by another AGV the planner inserts a ``wait`` action.  AGV-DEPOT capacity equals
   the number of AGVs starting there.

Run (from repository root):
    python Python_Scripts/R3_DataOrg_Dispatch/scripts/multi_agv_dispatch.py
    python Python_Scripts/R3_DataOrg_Dispatch/scripts/multi_agv_dispatch.py --map Output_Data/R3_DataOrg_Dispatch/map.json --tasks Output_Data/R3_DataOrg_Dispatch/tasks.json
"""
from __future__ import annotations

import argparse
import csv
import heapq
import itertools
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parents[1]
OUT_DIR = REPO_ROOT / "Output_Data" / "R3_DataOrg_Dispatch"
DEFAULT_MAP = OUT_DIR / "map.json"
DEFAULT_TASKS = OUT_DIR / "tasks.json"
DEFAULT_OUT_DIR = OUT_DIR

PLAN_FIELDS = [
    "dispatch_order", "task_id", "agv_id", "type", "order_id", "pickup", "dropoff",
    "priority", "deadhead_ticks", "service_ticks", "loaded_ticks", "wait_ticks",
    "deadhead_m", "loaded_m", "pickup_tick", "finish_tick", "finish_min", "route",
]
TRAJECTORY_FIELDS = [
    "agv_id", "task_id", "leg", "step", "from_node", "to_node", "start_tick", "end_tick",
    "length_m",
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def load_map(path: Path):
    doc = json.loads(Path(path).read_text(encoding="utf-8"))
    net = doc["road_network"]
    nodes = {n["id"]: n for n in net["nodes"]}
    adj: dict[str, list[tuple[str, int, float, tuple[str, str]]]] = {nid: [] for nid in nodes}
    for e in net["edges"]:
        a, b = e["from"], e["to"]
        if a not in nodes or b not in nodes:
            raise ValueError(f"edge references unknown node: {a} -> {b}")
        length = float(e["length_m"])
        travel_s = float(e.get("travel_s") or (length / max(1e-6, float(e.get("speed_mps") or 1.0))))
        ticks = max(1, int(math.ceil(travel_s - 1e-9)))
        ekey = tuple(sorted((a, b)))
        adj[a].append((b, ticks, length, ekey))
        adj[b].append((a, ticks, length, ekey))
    for nid in adj:
        adj[nid].sort(key=lambda item: (item[0], item[3]))
    return doc, nodes, adj


def load_tasks(path: Path) -> list[dict[str, Any]]:
    doc = json.loads(Path(path).read_text(encoding="utf-8"))
    tasks = [dict(t) for t in doc.get("tasks", [])]
    if not tasks:
        raise ValueError("tasks.json contains no tasks")
    return tasks


def task_sort_key(t: dict[str, Any]):
    return (0 if t.get("urgent") else 1, int(t.get("deadline_slot", 99)), str(t["task_id"]))


def dijkstra(adj, start: str, goal: str) -> dict[str, Any]:
    """Minimum-tick route ignoring reservations (used for assignment estimates)."""
    if start == goal:
        return {"found": True, "path": [start], "ticks": 0, "distance_m": 0.0}
    dist = {start: 0}
    prev: dict[str, tuple[str, float]] = {}
    heap = [(0, start)]
    while heap:
        ticks, u = heapq.heappop(heap)
        if ticks != dist.get(u):
            continue
        if u == goal:
            break
        for v, dt, length, _ekey in adj.get(u, []):
            nt = ticks + dt
            if nt < dist.get(v, 10**12):
                dist[v] = nt
                prev[v] = (u, length)
                heapq.heappush(heap, (nt, v))
    if goal not in dist:
        return {"found": False, "path": [], "ticks": None, "distance_m": None}
    path = [goal]
    distance = 0.0
    while path[-1] != start:
        p, length = prev[path[-1]]
        distance += length
        path.append(p)
    path.reverse()
    return {"found": True, "path": path, "ticks": dist[goal], "distance_m": round(distance, 3)}


def min_ticks_to(adj, target: str) -> dict[str, int]:
    """Reverse Dijkstra: exact minimum time from every node to target (admissible A* heuristic)."""
    dist = {target: 0}
    heap = [(0, target)]
    while heap:
        d, u = heapq.heappop(heap)
        if d != dist.get(u):
            continue
        for v, dt, _length, _ekey in adj.get(u, []):
            nd = d + dt
            if nd < dist.get(v, 10**12):
                dist[v] = nd
                heapq.heappush(heap, (nd, v))
    return dist


class Reservations:
    """Discrete-time node/edge reservations with optional node capacity (parking)."""

    def __init__(self, capacity: dict[str, int] | None = None):
        self.capacity = dict(capacity or {})
        self.nodes: dict[str, dict[int, set[str]]] = {}
        self.edges: dict[tuple[str, str], dict[int, set[str]]] = {}

    def node_free(self, agv_id: str, node: str, tick: int) -> bool:
        users = self.nodes.get(node, {}).get(tick, set())
        others = users - {agv_id}
        return len(others) < max(1, self.capacity.get(node, 1))

    def edge_free(self, agv_id: str, ekey: tuple[str, str], tick: int) -> bool:
        users = self.edges.get(ekey, {}).get(tick, set())
        return len(users - {agv_id}) == 0

    def reserve_node(self, agv_id: str, node: str, tick: int) -> None:
        if not self.node_free(agv_id, node, tick):
            raise RuntimeError(f"node conflict at {node} tick={tick} agv={agv_id}")
        self.nodes.setdefault(node, {}).setdefault(tick, set()).add(agv_id)

    def reserve_edge(self, agv_id: str, ekey: tuple[str, str], tick: int) -> None:
        if not self.edge_free(agv_id, ekey, tick):
            raise RuntimeError(f"edge conflict at {ekey} tick={tick} agv={agv_id}")
        self.edges.setdefault(ekey, {}).setdefault(tick, set()).add(agv_id)

    def commit_leg(self, agv_id: str, leg: dict[str, Any]) -> None:
        for node, tick in leg["states"]:
            self.reserve_node(agv_id, node, tick)
        for (node, tick), action in zip(leg["states"], leg["actions"]):
            if action[0] == "move":
                _kind, _u, _v, dur, ekey, _length = action
                for k in range(dur):
                    self.reserve_edge(agv_id, ekey, tick + k)

    def conflicts(self) -> dict[str, int]:
        node_conflicts = 0
        edge_conflicts = 0
        for node, by_tick in self.nodes.items():
            cap = max(1, self.capacity.get(node, 1))
            for users in by_tick.values():
                if len(users) > cap:
                    node_conflicts += 1
        for by_tick in self.edges.values():
            for users in by_tick.values():
                if len(users) > 1:
                    edge_conflicts += 1
        return {"node_conflicts": node_conflicts, "edge_conflicts": edge_conflicts}


def plan_leg(adj, nodes, reservations: Reservations, agv_id: str, start: str, start_tick: int,
             goal: str, *, goal_dwell: int = 0, max_extra: int = 1200) -> dict[str, Any]:
    """Time-expanded A* leg with waiting, respecting node/edge reservations.

    ``goal_dwell`` reserves extra ticks at the goal (e.g. loading at pickup) and requires the
    goal node to be free for that whole window.
    """
    h = min_ticks_to(adj, goal)
    if goal not in h:
        raise RuntimeError(f"goal not reachable: {goal}")

    if start == goal:
        for k in range(1, goal_dwell + 1):
            if not reservations.node_free(agv_id, goal, start_tick + k):
                raise RuntimeError(f"no free dwell window at {goal} from tick {start_tick}")
        states = [(goal, start_tick + k) for k in range(goal_dwell + 1)]
        return {
            "states": states, "actions": [], "path_nodes": [goal], "start_tick": start_tick,
            "arrival_tick": start_tick, "end_tick": start_tick + goal_dwell,
            "wait_ticks": 0, "service_ticks": goal_dwell, "distance_m": 0.0,
        }

    start_state = (start, start_tick)
    counter = itertools.count()
    heap: list[tuple[int, int, int, str]] = [(start_tick + h.get(start, 10**9), next(counter), start_tick, start)]
    best = {start_state: 0}
    parent: dict[tuple[str, int], tuple[tuple[str, int], tuple]] = {}
    goal_state = None
    max_tick = start_tick + max_extra

    while heap:
        _f, _c, tick, u = heapq.heappop(heap)
        if tick - start_tick != best.get((u, tick), 10**12):
            continue
        if tick > max_tick:
            continue
        if u == goal and all(reservations.node_free(agv_id, goal, tick + k)
                             for k in range(1, goal_dwell + 1)):
            goal_state = (u, tick)
            break
        # wait one tick at u
        if tick + 1 <= max_tick and reservations.node_free(agv_id, u, tick + 1):
            ns = (u, tick + 1)
            elapsed_next = tick + 1 - start_tick
            if elapsed_next < best.get(ns, 10**12):
                best[ns] = elapsed_next
                parent[ns] = ((u, tick), ("wait", u))
                heapq.heappush(heap, (elapsed_next + h.get(u, 10**9), next(counter), tick + 1, u))
        # traverse an adjacent edge
        for v, dur, length, ekey in adj.get(u, []):
            arrive = tick + dur
            if arrive > max_tick:
                continue
            if not reservations.node_free(agv_id, v, arrive):
                continue
            if any(not reservations.edge_free(agv_id, ekey, tick + k) for k in range(dur)):
                continue
            ns = (v, arrive)
            elapsed_next = arrive - start_tick
            if elapsed_next < best.get(ns, 10**12):
                best[ns] = elapsed_next
                parent[ns] = ((u, tick), ("move", u, v, dur, ekey, length))
                heapq.heappush(heap, (elapsed_next + h.get(v, 10**9), next(counter), arrive, v))

    if goal_state is None:
        raise RuntimeError(f"no conflict-free leg {start}->{goal} for {agv_id} from tick {start_tick}")

    action_rev: list[tuple] = []
    state_rev: list[tuple[str, int]] = [goal_state]
    cur = goal_state
    while cur != start_state:
        prev, action = parent[cur]
        action_rev.append(action)
        state_rev.append(prev)
        cur = prev
    actions = list(reversed(action_rev))
    states = list(reversed(state_rev))
    arrival_tick = goal_state[1]
    service_states = [(goal, arrival_tick + k) for k in range(1, goal_dwell + 1)]
    states.extend(service_states)
    path_nodes = [states[0][0]]
    for st, _ in states[1:]:
        if st != path_nodes[-1]:
            path_nodes.append(st)
    wait_ticks = sum(1 for a in actions if a[0] == "wait")
    distance_m = sum(a[5] for a in actions if a[0] == "move")
    return {
        "states": states, "actions": actions, "path_nodes": path_nodes,
        "start_tick": start_tick, "arrival_tick": arrival_tick,
        "end_tick": arrival_tick + goal_dwell, "wait_ticks": wait_ticks,
        "service_ticks": goal_dwell, "distance_m": round(distance_m, 3),
    }


def assign_tasks(agvs: list[dict[str, Any]], tasks: list[dict[str, Any]], adj) -> list[dict[str, Any]]:
    """Greedy list assignment: urgent/deadline order, pick AGV with earliest estimated finish."""
    ordered = sorted(tasks, key=task_sort_key)
    for order, task in enumerate(ordered, start=1):
        service_ticks = max(1, int(math.ceil(float(task.get("service_s", 0.0)) - 1e-9)))
        best_choice = None
        for agv in agvs:
            p1 = dijkstra(adj, agv["current"], task["pickup"])
            p2 = dijkstra(adj, task["pickup"], task["dropoff"])
            if not p1["found"] or not p2["found"]:
                continue
            finish = agv["est_finish"] + p1["ticks"] + service_ticks + p2["ticks"]
            score = (finish, p1["ticks"], len(agv["tasks"]), agv["id"])
            if best_choice is None or score < best_choice[0]:
                best_choice = (score, agv, p1, p2, finish, service_ticks)
        if best_choice is None:
            raise RuntimeError(f"no AGV can reach task {task['task_id']}")
        _score, agv, p1, p2, finish, service_ticks = best_choice
        chosen = dict(task)
        chosen["dispatch_order"] = order
        chosen["service_ticks"] = service_ticks
        chosen["est_finish_tick"] = finish
        chosen["est_deadhead_ticks"] = p1["ticks"]
        chosen["est_loaded_ticks"] = p2["ticks"]
        agv["tasks"].append(chosen)
        agv["current"] = task["dropoff"]
        agv["est_finish"] = finish
    return ordered


def dispatch(map_path: Path, tasks_path: Path, out_dir: Path, agv_count: int = 2,
             starts: list[str] | None = None, max_extra: int = 1200) -> dict[str, Any]:
    map_doc, nodes, adj = load_map(map_path)
    tasks = load_tasks(tasks_path)
    if agv_count < 1:
        raise ValueError("agv_count must be >= 1")
    starts = list(starts or [])
    default_starts = ["AGV-DEPOT", "CHG-02", "CHG-01"]
    while len(starts) < agv_count:
        starts.append(default_starts[len(starts) % len(default_starts)])
    starts = starts[:agv_count]
    for s in starts:
        if s not in nodes:
            raise ValueError(f"unknown AGV start node: {s}")

    agvs = [{"id": f"AGV-{i + 1:02d}", "start": starts[i], "current": starts[i],
             "est_finish": 0, "tasks": []} for i in range(agv_count)]
    assign_tasks(agvs, tasks, adj)

    # Parking capacity: multiple AGVs may start at the same depot node.
    cap: dict[str, int] = {}
    for s in starts:
        cap[s] = cap.get(s, 0) + 1
    reservations = Reservations(cap)
    all_rows: list[dict[str, Any]] = []
    trajectory: list[dict[str, Any]] = []
    agv_summaries: list[dict[str, Any]] = []
    legs_debug: list[dict[str, Any]] = []

    for agv in agvs:
        agv_id = agv["id"]
        current = agv["start"]
        now = 0
        reservations.reserve_node(agv_id, current, now)
        agv_done: list[dict[str, Any]] = []
        for task in agv["tasks"]:
            service_ticks = int(task["service_ticks"])
            leg1 = plan_leg(adj, nodes, reservations, agv_id, current, now, task["pickup"],
                            goal_dwell=service_ticks, max_extra=max_extra)
            reservations.commit_leg(agv_id, leg1)
            pickup_tick = leg1["arrival_tick"]
            service_end = leg1["end_tick"]
            leg2 = plan_leg(adj, nodes, reservations, agv_id, task["pickup"], service_end,
                            task["dropoff"], goal_dwell=0, max_extra=max_extra)
            reservations.commit_leg(agv_id, leg2)
            finish_tick = leg2["end_tick"]
            route = list(leg1["path_nodes"]) + list(leg2["path_nodes"][1:])
            wait_total = leg1["wait_ticks"] + leg2["wait_ticks"]
            row = {
                "dispatch_order": task["dispatch_order"],
                "task_id": task["task_id"], "agv_id": agv_id, "type": task.get("type", ""),
                "order_id": task.get("order_id", ""), "pickup": task["pickup"],
                "dropoff": task["dropoff"], "priority": task.get("priority", ""),
                "deadhead_ticks": pickup_tick - now - 0,
                "service_ticks": service_ticks,
                "loaded_ticks": finish_tick - service_end,
                "wait_ticks": wait_total,
                "deadhead_m": leg1["distance_m"], "loaded_m": leg2["distance_m"],
                "pickup_tick": pickup_tick, "finish_tick": finish_tick,
                "finish_min": round(finish_tick / 60.0, 3),
                "route": ">".join(route),
            }
            all_rows.append(row)
            agv_done.append(row)
            # trajectory rows for every move action: exact departure tick and edge duration
            for leg_name, leg in (("deadhead", leg1), ("loaded", leg2)):
                step = 0
                for (node, tick), action in zip(leg["states"], leg["actions"]):
                    if action[0] != "move":
                        continue
                    _kind, u, v, dur, _ekey, length = action
                    step += 1
                    trajectory.append({
                        "agv_id": agv_id, "task_id": task["task_id"], "leg": leg_name,
                        "step": step, "from_node": u, "to_node": v,
                        "start_tick": tick, "end_tick": tick + dur, "length_m": round(length, 3),
                    })
            legs_debug.append({
                "agv_id": agv_id, "task_id": task["task_id"],
                "deadhead": {"start_tick": now, "arrival_tick": pickup_tick,
                             "wait_ticks": leg1["wait_ticks"], "path": leg1["path_nodes"]},
                "service": {"start_tick": pickup_tick, "end_tick": service_end},
                "loaded": {"start_tick": service_end, "end_tick": finish_tick,
                           "wait_ticks": leg2["wait_ticks"], "path": leg2["path_nodes"]},
            })
            current = task["dropoff"]
            now = finish_tick
        agv_summaries.append({
            "agv_id": agv_id, "start_node": agv["start"], "end_node": current,
            "task_ids": [t["task_id"] for t in agv["tasks"]],
            "finish_tick": now, "finish_min": round(now / 60.0, 3),
            "tasks": agv_done,
        })

    conflict = reservations.conflicts()
    makespan = max((r["finish_tick"] for r in all_rows), default=0)
    summary = {
        "schema": "capstone3.multi_agv_dispatch.v1",
        "generated_at": _now_iso(),
        "algorithm": "greedy assignment + prioritized time-expanded A* (node/edge reservation + wait)",
        "map_schema": map_doc.get("schema"),
        "agv_count": agv_count,
        "task_count": len(all_rows),
        "makespan_ticks": makespan,
        "makespan_s": makespan,
        "makespan_min": round(makespan / 60.0, 3),
        "total_distance_m": round(sum(r["deadhead_m"] + r["loaded_m"] for r in all_rows), 3),
        "total_service_ticks": sum(r["service_ticks"] for r in all_rows),
        "total_wait_ticks": sum(r["wait_ticks"] for r in all_rows),
        "conflict_free": conflict["node_conflicts"] == 0 and conflict["edge_conflicts"] == 0,
        "verification": {
            **conflict,
            "assigned_unique_tasks": len({r["task_id"] for r in all_rows}),
            "expected_tasks": len(tasks),
            "all_tasks_assigned_once": len(all_rows) == len(tasks) and
                                       len({r["task_id"] for r in all_rows}) == len(tasks),
            "node_capacity": cap,
            "reserved_edge_ticks": sum(len(v) for v in reservations.edges.values()),
        },
        "agvs": agv_summaries,
        "legs": legs_debug,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    plan_rows = sorted(all_rows, key=lambda r: (r["dispatch_order"]))
    with (out_dir / "dispatch_plan.csv").open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=PLAN_FIELDS)
        writer.writeheader()
        writer.writerows(plan_rows)
    with (out_dir / "dispatch_trajectory.csv").open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=TRAJECTORY_FIELDS)
        writer.writeheader()
        writer.writerows(trajectory)
    (out_dir / "dispatch_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return summary


def main() -> int:
    ap = argparse.ArgumentParser(description="R3/C: multi-AGV task assignment & conflict-wait dispatch")
    ap.add_argument("--map", default=str(DEFAULT_MAP))
    ap.add_argument("--tasks", default=str(DEFAULT_TASKS))
    ap.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR))
    ap.add_argument("--agvs", type=int, default=2)
    ap.add_argument("--starts", default="AGV-DEPOT,CHG-02",
                    help="comma-separated start nodes, one per AGV")
    ap.add_argument("--max-extra", type=int, default=1200)
    args = ap.parse_args()
    starts = [s.strip() for s in args.starts.split(",") if s.strip()]
    summary = dispatch(Path(args.map).resolve(), Path(args.tasks).resolve(),
                       Path(args.out_dir).resolve(), agv_count=args.agvs, starts=starts,
                       max_extra=args.max_extra)
    print(f"[OK] multi_agv_dispatch: {summary['task_count']} tasks / {summary['agv_count']} AGVs, "
          f"makespan={summary['makespan_min']} min, distance={summary['total_distance_m']} m, "
          f"wait={summary['total_wait_ticks']} s, conflict_free={summary['conflict_free']}")
    print(f"     -> {Path(args.out_dir).resolve() / 'dispatch_plan.csv'}")
    if not summary["conflict_free"]:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
