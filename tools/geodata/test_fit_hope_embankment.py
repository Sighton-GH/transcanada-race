import unittest

import numpy as np

from fit_approach_ground import regular_triangles
from fit_hope_embankment import fit_terrain


class HopeEmbankmentTests(unittest.TestCase):
    def test_single_terrain_mesh_preserves_the_driving_strips_and_exterior(self):
        stations = [0., 4., 6., 8., 10.]
        pavement = np.array([(x, 0., z) for z in stations for x in (-2., 2.)])
        verge = np.array([(x, -.03, z) for z in stations for x in (-2.75, 2.75)])
        x, z = np.arange(-5., 5.25, .25), np.arange(-2., 12.25, .25)
        ground = np.array([(a, -1.6 if a > 0 and b >= 6 else -.2, b) for b in z for a in x])
        triangles = regular_triangles(len(z), len(x))
        before = [arr.copy() for arr in (ground, pavement, verge, triangles)]

        fitted, review, audit = fit_terrain(ground, triangles, pavement, verge, stations, 4.)

        self.assertTrue(all(np.array_equal(a, b) for a, b in zip(before, (ground, pavement, verge, triangles), strict=True)))
        beyond_toe = (np.abs(ground[:, 0]) > 3.75) | (ground[:, 2] > 11.) | (ground[:, 2] < 3.)
        np.testing.assert_array_equal(fitted[beyond_toe], ground[beyond_toe])
        np.testing.assert_array_equal(fitted[:, (0, 2)], ground[:, (0, 2)])
        self.assertFalse(any(review.values()))
        self.assertEqual(audit["maximumCutMetres"], 0.)
        self.assertGreater(audit["maximumRiseMetres"], 1.)
        self.assertGreater(audit["raisedVertices"], 0)

        ground[ground[:, 2] >= 6, 1] = -4.
        with self.assertRaisesRegex(ValueError, "leaves open pavement or verge gaps"):
            fit_terrain(ground, triangles, pavement, verge, stations, 4.)
