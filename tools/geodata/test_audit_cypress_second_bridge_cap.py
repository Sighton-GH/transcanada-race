import unittest

import numpy as np

from audit_cypress_second_bridge_cap import anchored_transition, frozen_ground_clearance, match_lattice
from fit_approach_ground import regular_triangles


class CypressSecondBridgeCapTests(unittest.TestCase):
    def test_transition_keeps_both_endpoints_and_matches_first_mesh_tangent(self):
        axis = np.array([0., 8., 16., 24.])
        east = np.stack([np.array([[-4., -.04 * s, s], [4., -.04 * s, s]]) for s in axis])
        west = np.array([[[-4., .4, -5.], [4., 0., -5.]], [[-4., .2, 0.], [4., -.2, 0.]]])
        original = east.copy()
        trial = anchored_transition(axis, west, 5., east)
        np.testing.assert_array_equal(trial[0], west[-1])
        np.testing.assert_array_equal(trial[-1], east[-1])
        np.testing.assert_allclose((trial[1] - trial[0]) / 8., (west[-1] - west[-2]) / 5.)
        np.testing.assert_array_equal(east, original)
        with self.assertRaisesRegex(ValueError, 'move the road alignment'):
            anchored_transition(axis, west + [.02, 0., 0.], 5., east)

    def test_edge_match_cannot_hide_a_fixed_terrain_obstruction(self):
        axis = np.array([0., 4.])
        road = np.array([[[-2., 1., 0.], [2., 1., 0.]], [[-2., 1., 4.], [2., 1., 4.]]])
        shoulder = np.array([[[-3., .85, 0.], [3., .85, 0.]], [[-3., .85, 4.], [3., .85, 4.]]])
        terrain = np.array([[[-1., .6, 1.], [-1., .6, 3.], [1., .95, 2.]]])
        result = frozen_ground_clearance(terrain, axis, (road, shoulder))
        self.assertEqual(result['status'], 'FAIL')
        self.assertAlmostEqual(result['surfaces']['road']['clearanceDeficitMetres'], 0.)
        self.assertAlmostEqual(result['surfaces']['shoulder']['maximumGroundAboveSurfaceMetres'], .1)
        self.assertAlmostEqual(result['surfaces']['shoulder']['clearanceDeficitMetres'], .15)
        self.assertAlmostEqual(result['surfaces']['shoulder']['chainageMetres'], 2.)

    def test_same_grid_vertices_do_not_prove_a_matching_diagonal(self):
        ground = np.array([[x, 0., z] for z in range(3) for x in range(3)], dtype=float)
        faces = regular_triangles(3, 3)
        centre = np.array([[1., 0.], [1., 2.]])
        lattice, _ = match_lattice(ground, faces, ground, faces[:2], centre)
        self.assertEqual(lattice['matchedExistingFacesInBand'], 2)
        self.assertEqual(lattice['sharedBoundaryEdges'], 2)
        with self.assertRaisesRegex(ValueError, 'pinned 1 m grid diagonal'):
            match_lattice(ground, faces, ground, np.array([[0, 3, 4], [0, 4, 1]]), centre)
