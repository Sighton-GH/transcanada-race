import unittest

import numpy as np

from compile_cypress_opening_handoff import transition_strip
from compile_hope_extension import join_terrain_meshes, route_seams
from fit_approach_ground import regular_triangles


class HopeExtensionTests(unittest.TestCase):
    def test_transition_audits_enough_rows_for_dense_measured_road(self):
        west = np.array([(x, 0., z) for z in range(-12, 1, 2) for x in (-2., 2.)])
        east = west + [0., 0., 12.]
        strip = transition_strip(west, east, np.array([0., 0.]), np.array([0., 1.]), 8., 'road')
        np.testing.assert_array_equal(strip[::2, 2], np.arange(-8., 9., 2.))
        with self.assertRaisesRegex(ValueError, 'strip does not cover'):
            transition_strip(west[-8:], east, np.array([0., 0.]), np.array([0., 1.]), 8., 'road')

    def test_converts_the_existing_tile_caps_to_canonical_stations(self):
        tiles = [(dict(startChainage=0, endChainage=100), {}), (dict(startChainage=100, endChainage=250), {})]
        self.assertEqual(route_seams(tiles, 1000, 1250), [1100])
        with self.assertRaisesRegex(ValueError, 'do not reach the declared route cap'):
            route_seams(tiles, 1000, 1300)
        for bad_start in (99, 101):
            tiles[1][0]['startChainage'] = bad_start
            with self.assertRaisesRegex(ValueError, 'gap or overlap'):
                route_seams(tiles, 1000, 1250)

    def test_coalesces_the_checked_boundary_without_overlapping_triangles(self):
        west = np.array([[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], dtype=float)
        east = west + [1, 0, 0]
        east[[0, 2], 1] += 2e-7
        faces = regular_triangles(2, 2)
        vertices, triangles, shared = join_terrain_meshes(west, faces, east, faces)
        self.assertEqual(shared, 1)
        self.assertEqual(len(vertices), 6)
        self.assertEqual(len(triangles), 4)
        np.testing.assert_array_equal(vertices[:4], west)
        self.assertEqual(len(np.intersect1d(triangles[:2], triangles[2:])), 2)

    def test_rejects_terrain_with_a_vertical_step_at_the_internal_seam(self):
        west = np.array([[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]], dtype=float)
        east = west + [1, .004, 0]
        faces = regular_triangles(2, 2)
        with self.assertRaisesRegex(ValueError, 'matching terrain boundary edges'):
            join_terrain_meshes(west, faces, east, faces)
