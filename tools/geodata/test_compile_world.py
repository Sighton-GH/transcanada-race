import tempfile
import unittest
from pathlib import Path

from compile_world import build_worklist, cached, junction_evidence, pilot_samples, seam_status, source_window


def tile(start, end, source_id, structure="None", road=None):
    return {
        "id": source_id, "startChainage": start, "endChainage": end,
        "sourceSections": [{"sourceId": source_id, "structure": structure, "structureId": "bridge-1",
                            "startChainage": start, "endChainage": end, "sourceLaneCount": 2}],
        "samples": [[-120, 53, start, 20, 0, road], [-120, 53, end, 20, 0, road]],
    }


class WorldCompilerTests(unittest.TestCase):
    def test_ground_is_not_promoted_to_a_missing_bridge_deck(self):
        before = tile(0, 5, "approach", road=22)
        bridge = tile(5, 10, "span", structure="Bridge")
        result = build_worklist(bridge, before, None)
        self.assertFalse(result["collisionReady"])
        self.assertEqual([(row["code"], row["sourceId"], row["startChainage"])
                          for row in result["blockers"]],
                         [("missing-deck-or-covered-road-height", "span", 5),
                          ("permitted-turns-unverified", "span", 5),
                          ("unverified-road-seam", "approach", 5)])
        self.assertEqual(bridge["samples"][0][5], None)

    def test_changed_interior_does_not_invalidate_neighbor_but_changed_edge_does(self):
        before = tile(0, 50, "approach", road=11)
        bridge = tile(50, 70, "span", road=11)
        key = source_window(bridge, False)
        bridge["samples"].insert(1, [-120, 53, 60, 20, 0, 900])
        self.assertEqual(key, source_window(bridge, False))
        self.assertEqual(seam_status(before, bridge), [])
        bridge["samples"][0] = [-120, 53, 50, 20, 0, 11.023]
        self.assertNotEqual(key, source_window(bridge, False))
        self.assertEqual(seam_status(before, bridge)[0]["code"], "road-seam-mismatch")

    def test_cache_reuses_content_and_rebuilds_corruption(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp)
            calls = []

            def build():
                calls.append(True)
                return b"compiled"

            self.assertEqual(cached(cache, ["roads", "one"], build), (b"compiled", False))
            self.assertEqual(cached(cache, ["roads", "one"], build), (b"compiled", True))
            next(cache.glob("*.blob")).write_bytes(b"corrupt")
            self.assertEqual(cached(cache, ["roads", "one"], build), (b"compiled", False))
            self.assertEqual(len(calls), 2)

    def test_preview_keeps_road_and_ground_values_separate(self):
        example = {"points": [{"lon": -120, "lat": 53, "height": 52, "chainage": 0},
                              {"lon": -120, "lat": 53.0005, "height": 54, "chainage": 55}]}
        route_source = tile(0, 55, "demo")
        route_source["samples"][-1][1] = 53.0005
        rows = pilot_samples(example, route_source)
        self.assertEqual([p[2] for p in rows], [0, 32, 55])
        self.assertEqual([p[4] for p in rows], [0, 0, 0])
        self.assertEqual((rows[0][5], rows[-1][5]), (32, 34))
        route_source["samples"][-1][0] = -119.99
        with self.assertRaisesRegex(ValueError, "Preview route differs from Ottawa-v2"):
            pilot_samples(example, route_source)

    def test_positional_junctions_cannot_bind_to_a_reordered_town(self):
        source = {"id": "test-town", "sourceBoundaryId": 4, "sourceSha256": "source-a"}
        nodes = [{"xy": [0, 0]}, {"xy": [1, 1]}]
        roads = [{"sourceId": "source-road"}]
        incidence = {"townId": "test-town", "municipalSourceSha256": "source-a",
                     "boundarySourceId": 4, "nodes": nodes}
        binding = {
            "kind": "offline-nrn-junction-bindings", "townId": "test-town", "sourceCRS": "EPSG:4617",
            "license": "fixture", "nodeBindings": [{"node": 0, "junctions": [{"nid": "source-position"}]},
                                                   {"node": 1, "junctions": []}],
            "blockedPassages": [{"nid": "source-barrier", "sourceRoads": ["source-road"]}],
        }
        evidence = junction_evidence(nodes, roads, source, binding, incidence)
        self.assertEqual(evidence["nodeBindings"][0]["junctions"], [{"nid": "source-position"}])
        self.assertEqual(evidence["blockedPassages"][0]["sourceRoads"], ["source-road"])
        with self.assertRaisesRegex(ValueError, "ordered road endpoints"):
            junction_evidence(nodes[::-1], roads, source, binding, incidence)
        with self.assertRaisesRegex(ValueError, "missing source roads"):
            junction_evidence(nodes, [], source, binding, incidence)
