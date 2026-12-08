"""Synthetic source-topology tests, not evidence of a legal or drivable route."""

import unittest

from audit_route_links import route_links
from build_town_incidence import build
from test_town_incidence import road


def fixture(a, b, reversed_incoming=False):
    points = [[0, 0, 0], [1, 0, 100], [2, 0, 200]]
    sections = [
        {"sourceId": sid, "startVertex": i, "endVertex": i + 1, "reversed": rev,
         "startChainage": points[i][2], "endChainage": points[i + 1][2]}
        for i, (sid, rev) in enumerate((("a", reversed_incoming), ("b", False)))
    ]
    features = [road("a", a), road("b", b), road("other", [[1, -1], [1, 0], [1, 1]])]
    nodes, roads = build(features, {"sourceSections": []})
    middle = next(i for i, node in enumerate(nodes) if node["xy"] == [1, 0])
    town = {"sourceCRS": "EPSG:4617", "sourceRoads": roads, "nodes": nodes, "roadCollection": {"features": features},
            "officialJunctionEvidence": {"sourceCRS": "EPSG:4617",
                                         "nodeBindings": [{"node": middle, "junctions": [{"row": 7}]}],
                                         "blockedPassages": [{"row": 12, "sourceRoads": ["other"]},
                                                             {"row": 15, "sourceRoads": ["b"]}]}}
    return town, points, sections, middle


class RouteLinkAuditTests(unittest.TestCase):
    def test_reversed_end_binds_exact_node_but_not_a_turn(self):
        town, points, sections, middle = fixture([[1, 0], [0, 0]], [[1, 0], [2, 0]], True)
        row, = route_links(town, points, sections, 100, 100)
        self.assertEqual(row["horizontalIncidence"], "exact-shared-source-endpoint")
        self.assertEqual(row["sharedNode"], middle)
        self.assertEqual(row["from"]["sourceVertex"], 0)
        self.assertEqual(row["officialJunctions"], [{"row": 7}])
        self.assertEqual(row["roadLinkedPassageRows"], [15])
        self.assertEqual(row["coincidentInteriorSourceRoads"], ["other"])
        self.assertEqual([row[key] for key in ("sameGrade", "turnLegality", "publicAccess")], ["unknown"] * 3)
        self.assertEqual(route_links(town, points, sections, 101, 200), [])

    def test_interior_coordinate_even_with_official_junction_is_not_an_endpoint(self):
        town, points, sections, _ = fixture([[0, 0], [1, 0], [1, -1]], [[1, 0], [2, 0]])
        row, = route_links(town, points, sections, 0, 200)
        self.assertEqual(row["from"]["status"], "source-interior-vertex")
        self.assertEqual(row["horizontalIncidence"], "unknown")
        self.assertIsNone(row["sharedNode"])
        self.assertEqual(row["officialJunctions"], [])

    def test_near_endpoint_does_not_snap_and_misbound_node_fails_closed(self):
        town, points, sections, _ = fixture([[0, 0], [1, 0]], [[1.000001, 0], [2, 0]])
        row, = route_links(town, points, sections, 0, 200)
        self.assertEqual(row["to"]["status"], "no-unique-exact-source-match")
        self.assertEqual(row["horizontalIncidence"], "unknown")
        town["sourceRoads"][0]["endpoints"][1] = town["sourceRoads"][0]["endpoints"][0]
        with self.assertRaisesRegex(ValueError, "does not bind"):
            route_links(town, points, sections, 0, 200)
