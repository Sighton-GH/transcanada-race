"""Synthetic edge cases for the offline town incidence index, not town acceptance."""
import unittest
from build_town_incidence import build


def road(sid, coords):
    return {"properties": {"sourceId": sid, "ROADCLASS": "Local / Street", "STRUCTTYPE": "None",
                           "TRAFFICDIR": "Unknown", "ROADJURIS": "None", "CLOSING": "Unknown"},
            "geometry": {"type": "LineString", "coordinates": coords}}


class IncidenceTests(unittest.TestCase):
    def test_does_not_snap_or_split_grade_unknown_crossings(self):
        fs = [road("a", [[0, 0], [1, 0], [2, 0]]), road("b", [[1, 0], [1, 1]]),
              road("c", [[1, -1], [1, 0.0000001]])]
        nodes, edges = build(fs, {"sourceSections": []})
        vertex = next(n for n in nodes if n["xy"] == [1, 0])
        self.assertEqual(vertex["incidentEnds"], [[1, "start"]])
        self.assertEqual(vertex["interiorVertexRowsForReview"], [0])
        self.assertEqual(len(edges), 3)
        self.assertEqual(len(nodes), 6)

    def test_matches_only_exact_directed_subsequence(self):
        r = road("a", [[0, 0], [1, 0], [2, 0], [3, 0]])
        route = {"points": [[2, 0, 10], [1, 0, 20]],
                 "sourceSections": [{"sourceId": "a", "startVertex": 0, "endVertex": 1, "reversed": True,
                                     "startChainage": 10, "endChainage": 20}]}
        _, edges = build([r], route)
        match, = edges[0]["nationalSourceMatches"]
        self.assertEqual((match["fromSourceVertex"], match["toSourceVertex"]), (2, 1))
        route["points"][1][0] = 0
        with self.assertRaisesRegex(ValueError, "altered"):
            build([r], route)

    def test_closed_edge_has_two_incident_ends_and_preserves_identity(self):
        ring = road("ring", [[0, 0], [1, 0], [0, 0]])
        nodes, edges = build([ring], {"sourceSections": []})
        self.assertEqual(nodes[0]["incidentEnds"], [[0, "start"], [0, "end"]])
        self.assertEqual(edges[0]["endpoints"], [0, 0])
        with self.assertRaisesRegex(ValueError, "identity"):
            build([ring, ring], {"sourceSections": []})


if __name__ == "__main__":
    unittest.main()
