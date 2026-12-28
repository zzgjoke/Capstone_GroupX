#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Generic A* search core shared by the three Capstone 3 optimizers.

The three optimization tasks (process routing, production scheduling and
warehouse/AGV sequencing) all reduce to shortest-path search in an implicit
state graph, so they share this priority-queue A* engine:

    f(n) = g(n) + h(n)
    g(n): exact cost accumulated from the start state
    h(n): admissible lower bound to the goal (never over-estimates)

Run a tiny self-test (from repository root):
    python Python_Scripts/R2_DataExtract_PathPlanning/scripts/astar_core.py
"""
from __future__ import annotations

import heapq
import itertools
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple


@dataclass
class SearchStats:
    expanded: int = 0
    generated: int = 0
    pushed: int = 0
    reopened: int = 0
    max_frontier: int = 0
    elapsed_ms: float = 0.0
    optimal: bool = True


@dataclass
class SearchResult:
    path: List[Any] = field(default_factory=list)
    cost: float = float("inf")
    found: bool = False
    stats: SearchStats = field(default_factory=SearchStats)


def astar_search(
    start: Any,
    successors: Callable[[Any], Iterable[Tuple[Any, float, Any]]],
    heuristic: Callable[[Any], float],
    goal_test: Callable[[Any], bool],
    *,
    upper_bound: float = float("inf"),
    key_fn: Callable[[Any], Any] = None,
    max_expansions: int = 2_000_000,
) -> SearchResult:
    """Best-first A* graph search for non-negative step costs.

    Parameters
    ----------
    start : hashable state
    successors(state) -> iterable of (next_state, step_cost, action)
    heuristic(state) -> admissible estimate of remaining cost
    goal_test(state) -> bool
    upper_bound : prune states whose f >= upper_bound (use a known feasible cost;
                  set to +inf if you need an unpruned optimality proof).
    key_fn : optional canonical state key (defaults to the state itself).
    """
    import time

    t0 = time.perf_counter()
    stats = SearchStats()
    kf = key_fn or (lambda s: s)
    counter = itertools.count()

    start_key = kf(start)
    h0 = max(0.0, float(heuristic(start)))
    if h0 >= upper_bound:
        return SearchResult(found=False, cost=float("inf"), stats=stats)

    frontier: List[Tuple[float, float, int, Any, float, Any]] = []
    # (f, -g, counter, state, g, path_tuple)
    heapq.heappush(frontier, (h0, 0.0, next(counter), start, 0.0, (start,)))
    stats.pushed = 1
    best_g: Dict[Any, float] = {start_key: 0.0}
    parent: Dict[Any, Tuple[Any, Any]] = {}

    goal_state = None
    goal_cost = float("inf")

    while frontier:
        f, neg_g, _, state, g, path = heapq.heappop(frontier)
        if f >= upper_bound - 1e-9:
            break
        key = kf(state)
        if g > best_g.get(key, float("inf")) + 1e-9:
            continue
        stats.expanded += 1
        if stats.expanded > max_expansions:
            stats.optimal = False
            break

        if goal_test(state):
            goal_state, goal_cost = state, g
            parent_key = key
            # reconstruct actions by walking stored parent links
            actions = []
            cur = key
            while cur in parent:
                prev, action = parent[cur]
                actions.append(action)
                cur = prev
            actions.reverse()
            return SearchResult(path=actions, cost=g, found=True, stats=SearchStats(
                expanded=stats.expanded, generated=stats.generated, pushed=stats.pushed,
                reopened=stats.reopened, max_frontier=stats.max_frontier,
                elapsed_ms=round((time.perf_counter() - t0) * 1000.0, 2), optimal=stats.optimal,
            ))

        cur_path = path
        for nxt, step, action in successors(state):
            if step < -1e-9:
                raise ValueError("A* requires non-negative step costs")
            ng = g + float(step)
            nkey = kf(nxt)
            old = best_g.get(nkey)
            if old is not None and ng >= old - 1e-9:
                continue
            stats.generated += 1
            nh = max(0.0, float(heuristic(nxt)))
            nf = ng + nh
            if nf >= upper_bound - 1e-9:
                continue
            if old is not None:
                stats.reopened += 1
            best_g[nkey] = ng
            parent[nkey] = (key, action)
            heapq.heappush(frontier, (nf, -ng, next(counter), nxt, ng, cur_path + (nxt,)))
            stats.pushed += 1
            if len(frontier) > stats.max_frontier:
                stats.max_frontier = len(frontier)

    stats.elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    if goal_state is not None:
        return SearchResult(found=True, cost=goal_cost, stats=stats)
    return SearchResult(found=False, cost=float("inf"), stats=stats)


def _demo():
    """8-puzzle-style weighted graph sanity check: find shortest A->F path."""
    graph = {
        "A": [("B", 1.0), ("C", 4.0)],
        "B": [("C", 1.5), ("D", 5.0)],
        "C": [("D", 1.0), ("E", 6.0)],
        "D": [("F", 2.0)],
        "E": [("F", 1.0)],
        "F": [],
    }
    h = {"A": 3.0, "B": 2.0, "C": 1.0, "D": 1.0, "E": 0.5, "F": 0.0}
    res = astar_search(
        "A",
        lambda s: [(n, c, n) for n, c in graph[s]],
        lambda s: h[s],
        lambda s: s == "F",
    )
    assert res.found and abs(res.cost - 5.5) < 1e-9, res
    assert res.path == ["B", "C", "D", "F"], res.path
    print(f"[OK] astar_core self-test: path={res.path} cost={res.cost} expanded={res.stats.expanded}")


if __name__ == "__main__":
    _demo()
