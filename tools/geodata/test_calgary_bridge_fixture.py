import unittest
from unittest.mock import patch

import numpy as np

from compile_calgary_bridge_fixture import native_ground_grid
from fit_approach_ground import regular_triangles


class NativeGroundGridTests(unittest.TestCase):
    @staticmethod
    def terrain(row, column, up=0):
        east, north = np.meshgrid(np.arange(3.) + column * 2, np.arange(3.) - row * 2)
        positions = np.stack((east, np.full_like(east, up), north), axis=-1)
        return dict(row=row, column=column, origin={}, surface=dict(kind='terrain',
                    positions=positions.ravel().tolist(), indices=regular_triangles(3, 3).ravel().tolist()))

    @patch('compile_calgary_bridge_fixture.PATCH', 2)
    @patch('compile_calgary_bridge_fixture.transform', side_effect=lambda source, target, points: points)
    def test_shared_vertices_match_in_both_directions(self, _):
        patches = [self.terrain(r, c) for r in (1, 0) for c in (1, 0)]
        grid, gap = native_ground_grid(patches, {})
        self.assertEqual(gap, 0)
        np.testing.assert_array_equal(grid[0, :, 0], [0, 1, 2, 3, 4])
        np.testing.assert_array_equal(grid[:, 0, 2], [-2, -1, 0, 1, 2])
        with self.assertRaisesRegex(ValueError, 'filled rectangle'):
            native_ground_grid(patches[:-1], {})

    @patch('compile_calgary_bridge_fixture.PATCH', 2)
    @patch('compile_calgary_bridge_fixture.transform', side_effect=lambda source, target, points: points)
    def test_native_height_seam_mismatch_is_rejected(self, _):
        with self.assertRaisesRegex(ValueError, 'grid seam does not match'):
            native_ground_grid([self.terrain(0, 0), self.terrain(0, 1, up=.01)], {})
