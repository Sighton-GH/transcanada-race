import unittest

import numpy as np

from audit_cypress_bridge_join import edge_in_ecef, gap_report, strip_edge_at


class CypressBridgeJoinTests(unittest.TestCase):
    def test_interpolates_both_edges_at_the_shared_chainage(self):
        positions = [-4, 3, 0, 4, 3, 0, -5, 1, 8, 5, 1, 8]
        np.testing.assert_array_equal(strip_edge_at([10236, 10244], positions, 10240), [[-4.5, 2, 4], [4.5, 2, 4]])
        with self.assertRaisesRegex(ValueError, "does not bind"):
            strip_edge_at([10245, 10244], positions, 10240)

    def test_datum_alignment_does_not_claim_a_join_when_there_is_a_surface_step(self):
        origin = {"lat": 49.3, "lon": -123.2, "height": 100}
        lower = {**origin, "height": 82}
        edge = [[-4.5, .12, 0], [4.5, .12, 0]]
        right = edge_in_ecef(lower, [[-4.5, 0, 0], [4.5, 0, 0]])
        raw = gap_report(edge_in_ecef(origin, edge), right)
        aligned = gap_report(edge_in_ecef(origin, edge, -18), right)
        self.assertEqual(raw["status"], "FAIL")
        self.assertAlmostEqual(raw["maximumEdgeGapMetres"], 18.12, places=6)
        self.assertEqual(aligned["status"], "FAIL")
        self.assertAlmostEqual(aligned["maximumEdgeGapMetres"], .12, places=6)
        self.assertEqual(gap_report(right, right)["status"], "PASS")
