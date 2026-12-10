import unittest

import numpy as np

from fit_approach_ground import regular_triangles
from retain_hope_opening import clip_strip


class RetainedOpeningTests(unittest.TestCase):
    def setUp(self):
        self.axis = np.array([100., 108., 116.])
        self.xyz = np.array([[[x, .03 * z + .02 * x, z] for x in (-2., 2.)] for z in (0., 8., 16.)])
        self.uvs = np.array([[[0., s], [1., s]] for s in (0., 1., 2.)])

    def layer(self):
        return {"positions": self.xyz.ravel(), "uvs": self.uvs.ravel(), "indices": regular_triangles(3, 2).ravel()}

    def test_inserts_the_exact_linear_surface_row_and_preserves_prior_rows(self):
        xyz, uvs, slope, error = clip_strip(self.axis, self.layer(), 111.)
        np.testing.assert_array_equal(xyz[:-1], self.xyz[:2])
        np.testing.assert_allclose(xyz[-1], [[-2, .29, 11], [2, .37, 11]])
        np.testing.assert_array_equal(uvs[-1], [[0, 1.375], [1, 1.375]])
        np.testing.assert_allclose(slope, [[0, .03, 1], [0, .03, 1]])
        self.assertLess(error, 1e-12)

    def test_retains_an_existing_station_without_duplicating_it(self):
        xyz, uvs, _, error = clip_strip(self.axis, self.layer(), 108.)
        np.testing.assert_array_equal(xyz, self.xyz[:2])
        np.testing.assert_array_equal(uvs, self.uvs[:2])
        self.assertEqual(error, 0)

    def test_rejects_caps_outside_the_strip_and_excessive_surface_changes(self):
        with self.assertRaisesRegex(ValueError, "inside the terminal strip"):
            clip_strip(self.axis, self.layer(), 117.)
        self.xyz[2, 1, 1] += .3
        with self.assertRaisesRegex(ValueError, "changes the previous driving surface"):
            clip_strip(self.axis, self.layer(), 112.)
