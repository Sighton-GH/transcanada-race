from collections import Counter
import unittest

import numpy as np

from compile_calgary_roadbed import RoadbedGeometryError, roadbed_geometry
from fit_approach_ground import GROUND_MARGIN_M, regular_triangles


class CalgaryRoadbedTests(unittest.TestCase):
    def geometry(self):
        x, z = np.meshgrid(np.arange(-4., 5.), np.arange(-3., 4.))
        ground = np.stack((x, np.zeros_like(x), z), axis=-1)
        ground[3, 4, 1] = -1.25  # A hole at the middle, not at a road or verge vertex.
        ground_faces = regular_triangles(*x.shape)
        road = np.array([[-2., 1., -2.], [2., 1., -2.], [-2., 1.2, 2.], [2., 1.2, 2.]])
        verge = road + [[-.75, -.15, 0], [.75, -.15, 0]] * 2
        return road, verge, ground.reshape(-1, 3), ground_faces

    def test_exact_footprint_and_closed_fill_reach_ground_even_inside_a_face(self):
        road, verge, ground, faces = self.geometry()
        original = [a.copy() for a in (road, verge, ground, faces)]
        mesh, audit = roadbed_geometry(road, verge, ground, faces)
        self.assertAlmostEqual(audit['maximumTopAboveRepairedGroundMetres'], 2.35)
        self.assertGreaterEqual(audit['minimumBaseBelowRepairedGroundMetres'], GROUND_MARGIN_M)
        vertices = np.array(mesh['positions']).reshape(-1, 3)
        np.testing.assert_array_equal(vertices[:8], np.vstack((verge[0], road[:2], verge[1], verge[2], road[2:], verge[3])))
        np.testing.assert_array_equal(vertices[:8, (0, 2)], vertices[8:, (0, 2)])
        directed = Counter((a, b) for face in np.array(mesh['indices']).reshape(-1, 3)
                           for a, b in zip(face, np.roll(face, -1), strict=True))
        self.assertTrue(all(count == directed[b, a] == 1 for (a, b), count in directed.items()))
        for supplied, snapshot in zip((road, verge, ground, faces), original, strict=True):
            np.testing.assert_array_equal(supplied, snapshot)

    def test_refuses_overdepth_missing_coverage_and_intersecting_ground(self):
        road, verge, ground, faces = self.geometry()
        with self.assertRaisesRegex(RoadbedGeometryError, 'method limit'):
            roadbed_geometry(road + [0, 1, 0], verge + [0, 1, 0], ground, faces)
        with self.assertRaisesRegex(RoadbedGeometryError, 'does not cover'):
            roadbed_geometry(road + [4, 0, 0], verge + [4, 0, 0], ground, faces)
        buried = ground.copy()
        buried[3 * 9 + 4, 1] = 1.4
        with self.assertRaisesRegex(RoadbedGeometryError, 'still intersects'):
            roadbed_geometry(road, verge, buried, faces)
