# -*- coding: utf-8 -*-
"""R2 pipeline contract: DXF -> workstation/road CSVs -> A* route + smoothing."""
import csv
import json
import subprocess
import sys
import tempfile
import unittest
from collections import defaultdict, deque
from pathlib import Path

from support import CAD_MODELS, OUTPUT_DATA, ROOT, SCRIPTS
import dxf_to_csv
import extract_factory
import road_astar

TRANSPORT_LOCATIONS = [
    "AGV-DEPOT", "CONV-01", "WH-A", "WH-B", "WH-C", "WH-D", "CONV-IN", "CONV-OUT",
    "CNC-01", "CNC-02", "CNC-03", "CNC-04", "CMM-01", "RAW-BUF",
]


def _read_csv(path: Path) -> list[dict[str, str]]:
    with Path(path).open(encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def _polyline_len(nodes: dict, path: list[str]) -> float:
    total = 0.0
    for a, b in zip(path, path[1:]):
        total += ((nodes[a]["x"] - nodes[b]["x"]) ** 2 + (nodes[a]["y"] - nodes[b]["y"]) ** 2) ** 0.5
    return total


class DxfToCsvTests(unittest.TestCase):
    def test_extracts_14_transport_locations_and_connected_road_network(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            stats = dxf_to_csv.run(CAD_MODELS / "factory_layout.dxf", out)
            stations = _read_csv(out / "workstations.csv")
            nodes = _read_csv(out / "agv_nodes.csv")
            edges = _read_csv(out / "agv_edges.csv")
            self.assertEqual(stats["stations"], 20)
            self.assertEqual(stats["nodes"], 38)
            self.assertEqual(stats["edges"], 37)
            self.assertEqual(len(stations), 20)
            station_ids = {r["location_id"] for r in stations}
            self.assertTrue(set(TRANSPORT_LOCATIONS).issubset(station_ids))
            # AGV road network is fully connected (single component, no orphan station).
            adj = defaultdict(list)
            node_ids = {r["node_id"] for r in nodes}
            self.assertEqual(len(node_ids), len(nodes))
            for e in edges:
                self.assertIn(e["from_node"], node_ids)
                self.assertIn(e["to_node"], node_ids)
                self.assertNotEqual(e["from_node"], e["to_node"])
                adj[e["from_node"]].append(e["to_node"])
                adj[e["to_node"]].append(e["from_node"])
            seen = {"AGV-DEPOT"}
            q = deque(["AGV-DEPOT"])
            while q:
                u = q.popleft()
                for v in adj[u]:
                    if v not in seen:
                        seen.add(v)
                        q.append(v)
            self.assertEqual(seen, node_ids)
            # route edge count + spur count matches the DXF structure
            self.assertEqual(sum(1 for e in edges if e["kind"] == "route"), 21)
            self.assertEqual(sum(1 for e in edges if e["kind"] == "spur"), 16)
            self.assertTrue(all(float(e["length_m"]) > 0 for e in edges))

    def test_derived_handoff_points_anchor_on_dxf_geometry(self):
        stations = {s["location_id"]: s for s in dxf_to_csv.extract_stations(
            CAD_MODELS / "factory_layout.dxf")}
        self.assertEqual((stations["CONV-IN"]["x_m"], stations["CONV-IN"]["y_m"]), (16.0, 4.3))
        self.assertEqual((stations["CONV-OUT"]["x_m"], stations["CONV-OUT"]["y_m"]), (27.5, 3.4))
        self.assertEqual(stations["CONV-IN"]["source_layer"], "CONVEYOR")
        self.assertEqual(stations["CONV-OUT"]["source_layer"], "AGV")


class RoadAstarTests(unittest.TestCase):
    @staticmethod
    def _near_segment(nodes, a, b, p, tol=0.03):
        ax, ay = nodes[a]["x"], nodes[a]["y"]
        bx, by = nodes[b]["x"], nodes[b]["y"]
        px, py = nodes[p]["x"], nodes[p]["y"]
        dx, dy = bx - ax, by - ay
        seg_len = (dx * dx + dy * dy) ** 0.5
        if seg_len <= 1e-9:
            return False
        cross = abs((px - ax) * dy - (py - ay) * dx) / seg_len
        dot = (px - ax) * dx + (py - ay) * dy
        return cross <= tol and -1e-9 <= dot <= seg_len * seg_len + 1e-9

    def test_astar_route_is_optimal_and_smoothed_path_is_traversable(self):
        nodes, adj, edges = road_astar.load_network(
            OUTPUT_DATA / "agv_nodes.csv", OUTPUT_DATA / "agv_edges.csv")
        for start, goal in (("AGV-DEPOT", "WH-D"), ("CONV-IN", "WH-B"), ("CHG-02", "WH-C")):
            raw = road_astar.shortest_path(nodes, adj, edges, start, goal)
            self.assertTrue(raw["found"], (start, goal))
            self.assertEqual(raw["path"][0], start)
            self.assertEqual(raw["path"][-1], goal)
            smoothed = road_astar.smooth_path(nodes, edges, raw["path"])
            spath = smoothed["path"]
            self.assertEqual(spath[0], start)
            self.assertEqual(spath[-1], goal)
            self.assertLessEqual(len(spath), len(raw["path"]))
            # smoothed path is an ordered subsequence of the raw path
            it = iter(raw["path"])
            self.assertTrue(all(node in it for node in spath))
            # Every smoothed hop is either a real edge shortcut or a bounded collinear merge:
            # all skipped raw nodes must lie within the 0.02 m corner tolerance of the hop.
            raw_idx = {node: i for i, node in enumerate(raw["path"])}
            for u, v in zip(spath, spath[1:]):
                i, j = raw_idx[u], raw_idx[v]
                self.assertLess(i, j)
                if (u, v) in edges:
                    continue
                for p in raw["path"][i + 1:j]:
                    self.assertTrue(self._near_segment(nodes, u, v, p, tol=0.021), (u, v, p))
            # smoothing never makes the geometric path longer than the A* polyline
            # (raw length is rounded to mm in the JSON contract)
            self.assertLessEqual(_polyline_len(nodes, spath), raw["length_m"] + 0.002)

    def test_specific_demo_routes(self):
        nodes, adj, edges = road_astar.load_network(
            OUTPUT_DATA / "agv_nodes.csv", OUTPUT_DATA / "agv_edges.csv")
        raw = road_astar.shortest_path(nodes, adj, edges, "AGV-DEPOT", "WH-D")
        self.assertEqual(raw["path"], ["AGV-DEPOT", "J05", "J08", "J04", "R10", "WH-A", "WH-B", "WH-D"])
        self.assertAlmostEqual(raw["cost_s"], 16.548, places=3)
        smoothed = road_astar.smooth_path(nodes, edges, raw["path"])
        self.assertEqual(smoothed["path"], ["AGV-DEPOT", "J05", "R10", "WH-B", "WH-D"])
        self.assertEqual(smoothed["collinear_removed"], 3)
        raw2 = road_astar.shortest_path(nodes, adj, edges, "CONV-IN", "WH-B")
        self.assertAlmostEqual(raw2["cost_s"], 26.667, places=3)
        smoothed2 = road_astar.smooth_path(nodes, edges, raw2["path"])
        self.assertEqual(smoothed2["path"], ["CONV-IN", "J07", "R10", "WH-B"])
        self.assertEqual(smoothed2["collinear_removed"], 7)
        self.assertEqual(smoothed2["shortcuts_applied"], 0)

    def test_plan_route_json_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "route.json"
            res = road_astar.plan_route(OUTPUT_DATA / "agv_nodes.csv", OUTPUT_DATA / "agv_edges.csv",
                                        "AGV-DEPOT", "WH-D")
            out.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
            saved = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual(saved["schema"], "capstone3.road_astar.v1")
            self.assertTrue(saved["found"])
            self.assertEqual(saved["start"], "AGV-DEPOT")
            self.assertEqual(saved["goal"], "WH-D")
            self.assertEqual(saved["raw_path"][:2], ["AGV-DEPOT", "J05"])
            self.assertLess(len(saved["smoothed_path"]), len(saved["raw_path"]))
            self.assertEqual(saved["smoothed_path"], ["AGV-DEPOT", "J05", "R10", "WH-B", "WH-D"])
            self.assertEqual(saved["smoothing"]["collinear_removed"], 3)
            self.assertEqual(saved["smoothing"]["raw_waypoints"], 8)
            self.assertEqual(saved["smoothing"]["smoothed_waypoints"], 5)

    def test_smoothing_merges_collinear_and_safe_shortcut(self):
        nodes = {
            "A": {"x": 0.0, "y": 0.0}, "B": {"x": 1.0, "y": 0.0},
            "C": {"x": 2.0, "y": 0.0}, "D": {"x": 2.0, "y": 1.0},
        }
        edge_lookup = {}
        for a, b, travel, length in (
            ("A", "B", 1.0, 1.0), ("B", "C", 1.0, 1.0), ("C", "D", 1.0, 1.0),
            ("A", "C", 2.0, 2.0), ("A", "D", 3.0, 3.0),
        ):
            edge_lookup[(a, b)] = edge_lookup[(b, a)] = {
                "travel_s": travel, "length_m": length, "edge_id": f"{a}{b}",
            }
        plain = road_astar.smooth_path(nodes, edge_lookup, ["A", "B", "C", "D"])
        self.assertEqual(plain["path"], ["A", "D"])
        self.assertEqual(plain["collinear_removed"], 1)
        self.assertEqual(plain["shortcuts_applied"], 1)

    def test_unknown_goal_raises_and_disconnected_goal_returns_not_found(self):
        with self.assertRaises(ValueError):
            road_astar.plan_route(OUTPUT_DATA / "agv_nodes.csv", OUTPUT_DATA / "agv_edges.csv",
                                  "AGV-DEPOT", "NO-SUCH-NODE")
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / "nodes.csv").write_text(
                "node_id,node_kind,x_m,y_m,entity_ref\n"
                "A,station,0,0,test\nB,station,1,0,test\nC,station,5,0,test\n",
                encoding="utf-8",
            )
            (tmp / "edges.csv").write_text(
                "edge_id,from_node,to_node,length_m,speed_mps,travel_s,kind,source\n"
                "E1,A,B,1.0,1.0,1.0,route,test\n",
                encoding="utf-8",
            )
            res = road_astar.plan_route(tmp / "nodes.csv", tmp / "edges.csv", "A", "C")
            self.assertFalse(res["found"])
            self.assertEqual(res["raw_path"], [])


class CliContractTests(unittest.TestCase):
    def test_cli_dxf_to_csv_and_road_astar(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            p1 = subprocess.run(
                [sys.executable, str(SCRIPTS / "dxf_to_csv.py"),
                 "--dxf", str(CAD_MODELS / "factory_layout.dxf"), "--out-dir", str(tmp)],
                capture_output=True, text=True, timeout=60,
            )
            self.assertEqual(p1.returncode, 0, p1.stdout + p1.stderr)
            self.assertTrue((tmp / "workstations.csv").exists())
            route = tmp / "route.json"
            p2 = subprocess.run(
                [sys.executable, str(SCRIPTS / "road_astar.py"),
                 "--nodes", str(tmp / "agv_nodes.csv"), "--edges", str(tmp / "agv_edges.csv"),
                 "--start", "CONV-IN", "--goal", "WH-B", "--out", str(route)],
                capture_output=True, text=True, timeout=60,
            )
            self.assertEqual(p2.returncode, 0, p2.stdout + p2.stderr)
            data = json.loads(route.read_text(encoding="utf-8"))
            self.assertTrue(data["found"])
            self.assertEqual(data["smoothed_path"][0], "CONV-IN")
            self.assertEqual(data["smoothed_path"][-1], "WH-B")

    def test_extract_factory_cli_writes_raw_snapshot(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "extracted.json"
            res = extract_factory.extract(CAD_MODELS / "factory_layout.dxf", out)
            self.assertEqual(res["schema_version"], "capstone3.factory.v1")
            self.assertEqual(res["spatial_summary"]["cnc_count"], 4)
            self.assertEqual(res["spatial_summary"]["inspection_count"], 1)
            self.assertEqual(res["spatial_summary"]["sensor_count"], 13)
            self.assertTrue(res["spatial_summary"]["all_sensors_inside_target"])
            self.assertTrue(out.exists())
        # standalone default never overwrites the enriched factory_data.json
        self.assertEqual(extract_factory.DEFAULT_OUT.name, "factory_data.extracted.json")


if __name__ == "__main__":
    unittest.main()
