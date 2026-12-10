import unittest

import numpy as np

from compile_cypress_opening_handoff import clip_terrain, connect_terrain
from fit_approach_ground import regular_triangles


class OpeningHandoffTerrainTests(unittest.TestCase):
    def test_seam_connects_clipped_terrains_with_different_sampling_and_preserves_edges(self):
        base = np.array([[0, 0, 0], [2, 0, 0], [0, 0, 2], [2, 0, 2]], dtype=float)
        dense = np.array([[x, .5, z] for z in (0, 1, 2) for x in (0, 2)], dtype=float)
        center, direction = np.array([0, 0]), np.array([1, 0])
        west = clip_terrain(base, regular_triangles(2, 2), center, direction, .5, -1)
        east = clip_terrain(dense, regular_triangles(3, 2), center, direction, 1.5, 1)
        vertices, faces, transition_faces = connect_terrain(west, east)
        np.testing.assert_array_equal(vertices, np.vstack((west[0], east[0])))
        self.assertEqual(transition_faces, len(west[2]) + len(east[2]) - 2)
        triangles = vertices[faces][:, :, [0, 2]]
        signed = np.linalg.det(triangles[:, 1:] - triangles[:, :1])
        self.assertTrue(np.all(signed < 0))
        self.assertAlmostEqual(float(-signed.sum() / 2), 4.)

    def test_plane_through_vertices_drops_zero_area_fragments(self):
        xyz = np.array([[x, 0, z] for z in (0, 1, 2) for x in (0, 1, 2)], dtype=float)
        vertices, faces, edge = clip_terrain(xyz, regular_triangles(3, 3), np.zeros(2), np.array([1, 0]), 1, -1)
        self.assertEqual(len(faces), 4)
        self.assertEqual(len(edge), 3)
        self.assertTrue(np.all(vertices[edge, 0] == 1))
