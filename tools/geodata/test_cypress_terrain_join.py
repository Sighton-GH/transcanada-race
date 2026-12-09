import unittest

import numpy as np

from compile_cypress_terrain_join import blend_ground, terrain_boundary


class CypressTerrainJoinTests(unittest.TestCase):
    def test_blend_is_continuous_and_preserves_the_native_side(self):
        native = np.array([[0., 10., 0.], [1., 10., 0.], [2., 10., 0.]])
        legacy = np.array([[[-1., 6., 0.], [1.5, 6., 1.], [1.5, 6., -1.]]])
        start, end = np.array([0., 0.]), np.array([2., 0.])
        blended, vertices, delta = blend_ground(native, legacy, start, end, [2])
        np.testing.assert_array_equal(blended[:, (0, 2)], native[:, (0, 2)])
        np.testing.assert_array_equal(blended[:, 1], [6., 8., 10.])
        np.testing.assert_array_equal(native[:, 1], [10., 10., 10.])
        self.assertEqual((vertices, delta), (2, 4.))
        with self.assertRaisesRegex(ValueError, "mapped deck"):
            blend_ground(native, legacy, start, end, [1])
        with self.assertRaisesRegex(ValueError, "does not cover"):
            blend_ground(native, legacy, start, np.array([3., 0.]), [])

    def test_terrain_interface_comes_from_oppositely_directed_boundary_edges(self):
        west = terrain_boundary(np.array([[0, 2, 1], [1, 2, 3]]))
        east = terrain_boundary(np.array([[1, 3, 4], [4, 3, 5]]))
        self.assertEqual(west & {(b, a) for a, b in east}, {(3, 1)})
        self.assertNotIn((1, 2), west)
        with self.assertRaisesRegex(ValueError, "Nonmanifold"):
            terrain_boundary(np.array([[0, 2, 1], [1, 2, 3], [1, 2, 4]]))
