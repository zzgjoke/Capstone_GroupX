# -*- coding: utf-8 -*-
"""Unit tests for the shared A* engine (pure graph search, no project IO)."""
import unittest

from support import SCRIPTS  # noqa: F401  (adds scripts/ to sys.path)
import astar_core


def _graph_search(graph, heur, *, upper_bound=float("inf")):
    return astar_core.astar_search(
        "A",
        lambda s: [(n, c, n) for n, c in graph.get(s, [])],
        lambda s: heur.get(s, 0.0),
        lambda s: s == "F",
        upper_bound=upper_bound,
    )


class AstarCoreTests(unittest.TestCase):
    def test_shortest_path_on_weighted_graph(self):
        graph = {
            "A": [("B", 1.0), ("C", 4.0)],
            "B": [("C", 1.5), ("D", 5.0)],
            "C": [("D", 1.0), ("E", 6.0)],
            "D": [("F", 2.0)],
            "E": [("F", 1.0)],
        }
        h = {"A": 3.0, "B": 2.0, "C": 1.0, "D": 1.0, "E": 0.5, "F": 0.0}
        res = _graph_search(graph, h)
        self.assertTrue(res.found)
        self.assertAlmostEqual(res.cost, 5.5, places=9)
        self.assertEqual(res.path, ["B", "C", "D", "F"])
        self.assertGreater(res.stats.expanded, 0)
        self.assertEqual(res.stats.generated, res.stats.pushed - 1)

    def test_unreachable_goal_returns_not_found(self):
        res = _graph_search({"A": [("B", 1.0)], "B": []}, {"A": 0.0, "B": 0.0})
        self.assertFalse(res.found)
        self.assertEqual(res.path, [])

    def test_upper_bound_prunes_known_worse_paths(self):
        graph = {"A": [("B", 1.0)], "B": [("F", 2.0)]}
        res = _graph_search(graph, {"A": 0.0, "B": 0.0, "F": 0.0}, upper_bound=3.0)
        self.assertFalse(res.found)
        res_ok = _graph_search(graph, {"A": 0.0, "B": 0.0, "F": 0.0}, upper_bound=3.01)
        self.assertTrue(res_ok.found)

    def test_negative_step_cost_is_rejected(self):
        with self.assertRaises(ValueError):
            astar_core.astar_search(
                "A", lambda s: [("F", -1.0, "bad")] if s == "A" else [],
                lambda s: 0.0, lambda s: s == "F",
            )


if __name__ == "__main__":
    unittest.main()
