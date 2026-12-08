import struct
import unittest

from bind_town_junctions import bind, point


def encoded(x, y, crs=4617):
    return b"GP\x00\x01" + struct.pack("<iBIdd", crs, 1, 1, x, y)


class TownJunctionTests(unittest.TestCase):
    def test_preserves_ambiguous_exact_matches_and_never_snaps_nearby_points(self):
        road = "NRN_BC_14_0_ROADSEG:abc:7:0"
        incidence = {"nodes": [{"xy": [0, 0]}, {"xy": [0, 1]}], "sourceRoads": [{"sourceId": road}]}
        rows = [(1, "a", "Intersection", None, 10, 2014, encoded(0, 0)),
                (2, "b", "Ferry", None, 2, 2015, encoded(0, 0)),
                (3, "c", "Dead End", None, 5, 2014, encoded(0.0000001, 1))]
        blocked = [(5, "d", "abc", "Unknown", 10, 2014, encoded(2, 1)),
                   (6, "e", "other", "Unknown", 10, 2014, encoded(0, 0))]
        nodes, barriers = bind(incidence, rows, blocked)
        self.assertEqual([[j["nid"] for j in n["junctions"]] for n in nodes], [["a", "b"], []])
        self.assertEqual([b["sourceRoads"] for b in barriers], [[road]])
        self.assertEqual(barriers[0]["xy"], (2, 1))

    def test_wrong_crs_and_nonfinite_source_geometry_are_rejected(self):
        for blob in [encoded(0, 0, 4326), encoded(float("nan"), 0), encoded(1, 91), b""]:
            with self.assertRaises(ValueError):
                point(blob)
