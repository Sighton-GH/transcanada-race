import json
import tempfile
import unittest
from pathlib import Path

from compile_world import (MAXIMUM_PILOT_MANIFEST_BYTES, NATIONAL, build_worklist, cached, junction_evidence,
                           matches_pilot_source, pilot_samples, pilot_source_span, pilot_source_span_entries, seam_status,
                           source_window, tile_crossings, write_pilot_artifacts)
from road_inventory_evidence import inventory_for_tile
from structure_crossings import collect_structures, crossing_blockers


def tile(start, end, source_id, structure="None", road=None):
    return {
        "id": source_id, "startChainage": start, "endChainage": end,
        "sourceSections": [{"sourceId": source_id, "structure": structure, "structureId": "bridge-1",
                            "startChainage": start, "endChainage": end, "sourceLaneCount": 2}],
        "samples": [[-120, 53, start, 20, 0, road], [-120, 53, end, 20, 0, road]],
    }


class WorldCompilerTests(unittest.TestCase):
    def test_inventory_is_kept_separate_from_road_height_and_turn_blockers(self):
        rows = [{"chainageMetres": 3, "sourceId": "approach", "status": "unmatched-surface", "surface": None},
                {"chainageMetres": 5, "sourceId": "span", "status": "inventory-match", "surface": {"material": "Hot Mix"}}]
        approach = tile(0, 5, "approach")
        span = tile(5, 10, "span", structure="Bridge")
        other = tile(10, 15, "other")
        for left, subject, right, expected in [
            (None, approach, span, rows), (approach, span, other, rows[1:]), (span, other, None, None),
        ]:
            plain = build_worklist(subject, left, right)
            selected = inventory_for_tile(rows, subject["startChainage"], subject["endChainage"])
            output = build_worklist(subject, left, right, inventory=selected)
            if expected is not None:
                evidence = output.pop("roadInventoryEvidence")
                self.assertEqual(evidence["stations"], expected)
                self.assertEqual(evidence["status"], "sampled-inventory-only")
            self.assertEqual(plain, output)
            self.assertFalse(output["collisionReady"])
            self.assertFalse(output["productionReady"])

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

    def test_off_route_bridge_contact_is_flagged_on_both_sides_of_a_tile_seam(self):
        route = {
            "points": [[-123.01, 49, 0], [-123, 49, 730], [-122.99, 49, 1460]],
            "sourceSections": [
                dict(sourceId="incoming", startVertex=0, endVertex=1, structureId="None"),
                dict(sourceId="outgoing", startVertex=1, endVertex=2, structureId="None"),
            ],
        }
        bridge = {
            "properties": {"sourceId": "cross-road", "STRUCTID": "overpass", "STRUCTTYPE": "Bridge"},
            "geometry": {"type": "LineString", "coordinates": [[-123, 48.9999], [-123, 49.0001]]},
        }
        structures = {}
        collect_structures({"features": [bridge]}, "west", structures)
        collect_structures({"features": [bridge]}, "east", structures)
        rows = crossing_blockers(route, structures)
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual((row["sourceId"], row["structureSourceId"], row["structureId"], row["chainageMetres"]),
                         ("outgoing", "cross-road", "overpass", 730))
        self.assertEqual(row["municipalBoundaryIds"], ["east", "west"])
        for start, end in [(0, 730), (730, 1460)]:
            contacts = tile_crossings(rows, [730], start, end)
            work = build_worklist(tile(start, end, "highway", road=42), None, None, contacts)
            self.assertIn(row, work["blockers"])
            self.assertFalse(work["collisionReady"])
        self.assertEqual(tile_crossings(rows, [730], 0, 729), [])
        # A source correction cannot silently pick one of two conflicting lines.
        changed = dict(bridge, geometry=dict(bridge["geometry"], coordinates=[[-123, 49], [-123, 49.0002]]))
        with self.assertRaisesRegex(ValueError, "records disagree: cross-road"):
            collect_structures({"features": [changed]}, "east", structures)

    def test_shared_canonical_structure_is_not_reported_as_a_second_crossing(self):
        route = {"points": [[-123.01, 49, 0], [-122.99, 49, 1460]],
                 "sourceSections": [dict(sourceId="deck-line", startVertex=0, endVertex=1, structureId="deck")]}
        transverse = {"type": "LineString", "coordinates": [[-123, 48.9999], [-123, 49.0001]]}
        included = (("deck", "Bridge", transverse), {"town"})
        separate = (("other", "Tunnel", transverse), {"town"})
        rows = crossing_blockers(route, {"same-structure": included, "separate-structure": separate})
        self.assertEqual([row["structureSourceId"] for row in rows], ["separate-structure"])
        self.assertAlmostEqual(rows[0]["chainageMetres"], 730)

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

    def test_pilot_writer_bounds_the_manifest_for_seven_tiles(self):
        end = 70
        world = {"totalLength": end, "route": {"startChainage": 0, "sha256": "1" * 64},
                 "terrain": {"sha256": "2" * 64}, "attribution": [], "knownLimitations": []}
        route = {"points": [{"lon": -120, "lat": 53, "height": 52, "chainage": station}
                            for station in range(0, end + 1, 10)], "sourceIds": ["demo"]}
        source = tile(0, end, "demo")
        surface = {"positions": [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1],
                   "indices": [0, 2, 1, 1, 2, 3], "uvs": [0, 0, 1, 0, 0, 1, 1, 1]}
        meshes = [{"origin": {"lat": 53, "lon": -120, "height": 52},
                   "surfaces": [dict(surface, kind=kind) for kind in ("road", "terrain", "shoulder")]}] * 7

        def write(path, settings):
            path.mkdir()
            return write_pilot_artifacts({"candidateContentSha256": "3" * 64}, {"contentSha256": "4" * 64},
                                         source, path, None, None, settings, route, None, None, "5" * 64,
                                         seam_m=10, additional_seams=(20, 30, 40, 50, 60), mesh_arrays=meshes)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assertEqual(write(root / "normal", world), (end, 7, False))
            self.assertLess((root / "normal/manifest.json").stat().st_size, MAXIMUM_PILOT_MANIFEST_BYTES)
            with self.assertRaisesRegex(ValueError, "manifest exceeds its byte bound"):
                write(root / "oversize", dict(world, knownLimitations=["x" * MAXIMUM_PILOT_MANIFEST_BYTES]))
            self.assertFalse((root / "oversize/manifest.json").exists())

    def test_hope_crosses_the_exact_national_source_boundary(self):
        national = json.loads(NATIONAL.read_bytes())
        start, seam, end = 24964, 25000, 25044
        refs, merged = pilot_source_span(national, start, end)
        self.assertEqual([ref["id"] for ref in refs], ["canada-0000", "canada-0001"])
        self.assertEqual(refs[0]["endChainage"], seam)
        self.assertEqual(refs[1]["startChainage"], seam)
        self.assertEqual(sum(sample[2] == seam for sample in merged["samples"]), 1)
        first, last = [section for section in merged["sourceSections"]
                       if section["startChainage"] <= seam <= section["endChainage"]]
        self.assertEqual(first["endChainage"], last["startChainage"])
        near = [sample for sample in merged["samples"] if start <= sample[2] <= end]
        points = [dict(lon=lon, lat=lat, chainage=s - near[0][2], height=height)
                  for lon, lat, s, _, height, _ in near]
        seam_local = seam - near[0][2]
        packed_samples = pilot_samples({"points": points}, merged, seam_local, near[0][2], ellipsoidal_road=True)
        self.assertEqual([sample[2] for sample in packed_samples], [point["chainage"] for point in points])
        self.assertIn(seam_local, [sample[2] for sample in packed_samples])
        shifted = [dict(point, lon=point["lon"] + 0.0001) for point in points]
        with self.assertRaisesRegex(ValueError, "differs from Ottawa-v2"):
            pilot_samples({"points": shifted}, merged, seam_local, near[0][2], ellipsoidal_road=True)

        binding = {"candidateContentSha256": national["candidateContentSha256"]}
        span = pilot_source_span_entries(refs)
        modern = dict(binding, pilotOttawaSourceTiles=span)
        legacy = dict(binding, pilotOttawaSourceTiles=[
            {key: ref[key] for key in ("id", "startChainage", "endChainage", "contentSha256")} for ref in refs])
        single = dict(binding, pilotOttawaSourceTileSha256=refs[0]["contentSha256"])
        self.assertTrue(matches_pilot_source(modern, national, start, end))
        self.assertTrue(matches_pilot_source(legacy, national, start, end))
        self.assertTrue(matches_pilot_source(single, national, start, seam))
        self.assertFalse(matches_pilot_source(single, national, start, end))
        self.assertFalse(matches_pilot_source(dict(modern, pilotOttawaSourceTiles=span[::-1]), national, start, end))
        self.assertFalse(matches_pilot_source(dict(modern, pilotOttawaSourceTiles=[span[0], dict(span[1], contentSha256="0" * 64)]),
                                               national, start, end))
        self.assertFalse(matches_pilot_source(dict(modern, pilotOttawaSourceTileSha256=refs[0]["contentSha256"]),
                                               national, start, end))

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
