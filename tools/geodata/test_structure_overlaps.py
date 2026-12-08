"""Synthetic exact-overlap regressions for test_structure_overlaps.py; no production fixture is used."""

import unittest

from structure_crossings import crossing_blockers


def route_sections():
    return {
        "points": [[0, 0, 0], [1, 0, 100], [2, 0, 200], [3, 0, 300]],
        "sourceSections": [
            {"sourceId": "highway", "startVertex": 0, "endVertex": 2, "structureId": "shared"},
            {"sourceId": "approach", "startVertex": 2, "endVertex": 3, "structureId": "shared"},
        ],
    }


def branching_line():
    return {
        "type": "LineString",
        "coordinates": [(2.5, 0), (1, 0), (.5, 0), (.5, 1), (.25, 0), (.25, 1)],
    }


def summary(rows):
    kinds = {
        "structure-crossing-height-unverified": "point",
        "structure-overlap-height-unverified": "overlap",
    }
    return [(kinds[row["code"]], row["sourceId"], row["startChainage"], row["endChainage"]) for row in rows]


class StructureOverlapTests(unittest.TestCase):
    def test_point_only_default_and_opt_in_owner_intervals(self):
        route = route_sections()
        structures = {"other-deck": (("shared", "Bridge", branching_line()), {"town"})}

        point_only = crossing_blockers(route, structures, exclude_shared_structure_id=False)
        self.assertEqual(summary(point_only), [("point", "highway", 25, 25)])
        self.assertEqual(point_only[0]["structureSourceId"], "other-deck")
        self.assertEqual(point_only[0]["structureId"], "shared")

        rows = crossing_blockers(route, structures, exclude_shared_structure_id=False, include_overlaps=True)
        self.assertEqual(summary(rows), [
            ("point", "highway", 25, 25),
            ("overlap", "highway", 50, 200),
            ("overlap", "approach", 200, 250),
        ])
        self.assertEqual([row["structureSourceId"] for row in rows], ["other-deck"] * 3)
        self.assertNotIn("chainageMetres", rows[1])

    def test_shared_structure_and_exact_canonical_source_suppression(self):
        route = route_sections()
        structures = {"other-deck": (("shared", "Bridge", branching_line()), set())}
        rows = crossing_blockers(route, structures, include_overlaps=True)
        self.assertEqual(rows, [])

        canonical_line = {"type": "LineString", "coordinates": [(1.25, 0), (1.75, 0)]}
        canonical = {"highway": (("other-structure", "Bridge", canonical_line), set())}
        rows = crossing_blockers(route, canonical, exclude_shared_structure_id=False, include_overlaps=True)
        self.assertEqual(rows, [])

    def test_provincial_scan_keeps_distinct_source_rows_with_shared_nid(self):
        canonical = "NRN_BC_14_0_ROADSEG:shared:1:0"
        sibling = "NRN_BC_14_0_ROADSEG:shared:2:0"
        route = route_sections()
        route["sourceSections"][0].update(sourceId=canonical, structureId=None)
        line = {"type": "LineString", "coordinates": [(0.5, 0), (1.5, 0)]}
        structures = {sid: ((None, "Bridge", line), set()) for sid in (canonical, sibling)}
        rows = crossing_blockers(route, structures, exclude_shared_structure_id=False, include_overlaps=True)
        self.assertEqual(summary(rows), [("overlap", canonical, 50, 150)])
        self.assertEqual(rows[0]["structureSourceId"], sibling)

    def test_geometry_collection_preserves_disjoint_spans_and_isolated_point(self):
        route = {
            "points": [[0, 0, 0], [1, 0, 100]],
            "sourceSections": [
                {"sourceId": "highway", "startVertex": 0, "endVertex": 1, "structureId": "shared"},
            ],
        }
        line = {
            "type": "LineString",
            "coordinates": [
                (-.1, 1), (.125, 0), (.25, 0), (.25, 1), (.5, 0),
                (.625, 0), (.625, 1), (.875, 0), (.875, 1),
            ],
        }
        structures = {"other-deck": (("other-structure", "Bridge", line), set())}

        rows = crossing_blockers(route, structures, exclude_shared_structure_id=False, include_overlaps=True)
        self.assertEqual(summary(rows), [
            ("overlap", "highway", 12.5, 25),
            ("overlap", "highway", 50, 62.5),
            ("point", "highway", 87.5, 87.5),
        ])
        self.assertEqual(rows[-1]["longitude"], .875)
        self.assertEqual(rows[-1]["latitude"], 0)


if __name__ == "__main__":
    unittest.main()
