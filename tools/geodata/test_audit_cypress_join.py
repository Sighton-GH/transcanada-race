from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from audit_cypress_join import checked_returns, plane_support, return_bands
from package_refined_overlays import sha


class CypressJoinAuditTests(unittest.TestCase):
    def test_rejects_a_changed_cloud_even_if_shape_is_unchanged(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "window.npy"
            np.save(path, np.zeros((1, 7)), allow_pickle=False)
            digest = sha(path.read_bytes())
            self.assertEqual(checked_returns(path, 1, digest)[0, 2], 0)
            np.save(path, np.ones((1, 7)), allow_pickle=False)
            with self.assertRaisesRegex(ValueError, "Changed projected returns"):
                checked_returns(path, 1, digest)

    def test_stations_and_lateral_bands_are_disjoint(self):
        points = np.array([[0, -3, 100, 2], [1, 0, 108, 1], [2, 2, 102, 2], [4, 1, 999, 2]])
        a, b = return_bands(points, 0, 4, 2, (-3, 0, 3))
        self.assertEqual(a["bands"][0]["groundHeightRange"], [100, 100])
        self.assertEqual(a["bands"][1]["allHeightRange"], [108, 108])
        self.assertIsNone(a["bands"][1]["groundHeightRange"])
        self.assertEqual(b["bands"][1]["groundHeightRange"], [102, 102])
        self.assertEqual(sum(band["returnCount"] for row in (a, b) for band in row["bands"]), 3)

    def test_plane_support_uses_the_signed_lateral_slope_and_never_counts_deck(self):
        fit = {"chainageMetres": 100, "centreCGVD2013Metres": 150,
               "forwardGrade": .05, "rightCrossfall": -.02}
        points = np.array([[99, 4, 150.03, 2], [101, 4, 150.13, 2], [100, 4, 158, 1],
                           [102.1, 4, 156, 2], [100, -4, 149.92, 2]])
        for lo, hi, count in ((3, 4.6, 2), (-4.6, -3, 1)):
            result = plane_support(points, fit, lo, hi)
            self.assertEqual(result["groundCount"], count)
            self.assertAlmostEqual(result["p95AbsoluteHeightResidualMetres"], 0)
        self.assertEqual(plane_support(points, fit, 4.6, 6),
                         {"groundCount": 0, "p95AbsoluteHeightResidualMetres": None})
