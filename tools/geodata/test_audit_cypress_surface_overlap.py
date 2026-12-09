import unittest

import numpy as np

from audit_cypress_surface_overlap import transect_heights


class CypressSurfaceOverlapTests(unittest.TestCase):
    def test_uses_uppermost_triangle_and_does_not_fill_uncovered_terrain(self):
        terrain = np.array([[[0, 1, 0], [0, 3, 2], [2, 3, 0]],
                            [[0, 3, 0], [0, 5, 2], [2, 5, 0]]])
        np.testing.assert_allclose(transect_heights(terrain, np.array([[.5, .5], [1, 1], [1, 2]])),
                                   [4, 5, np.nan], equal_nan=True)
