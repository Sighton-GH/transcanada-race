import unittest

import numpy as np

from fit_approach_ground import regular_triangles
from fit_hope_breakline import fit_breakline
from fit_hope_embankment import audit_terrain, fit_terrain
from compile_cypress_terrain_join import terrain_boundary
from compile_hope_measured_extension import check_installed_triangles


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

    def test_breakline_welds_to_source_and_audits_both_strips(self):
        stations = [0., 4., 8., 12., 16.]
        pavement = np.array([(x, 0., z) for z in stations for x in (-2., 2.)])
        verge = np.array([(x, -.03, z) for z in stations for x in (-2.7, 2.7)])
        x, z = np.arange(-6., 7.), np.arange(-3., 20.)
        ground = np.array([(a, -3.9 if a >= 1 and b >= 7 else -.2, b) for b in z for a in x])
        triangles = regular_triangles(len(z), len(x))
        boundary = terrain_boundary(triangles)
        ids = sorted({i for edge in boundary for i in edge})

        fitted, faces, audit = fit_breakline(ground, triangles, pavement, verge, stations, 4.)
        np.testing.assert_array_equal(fitted[ids], ground[ids])
        self.assertEqual(terrain_boundary(faces), boundary)
        self.assertGreater(len(faces), len(triangles))
        self.assertGreater(audit['maximumRiseMetres'], 3.)
        self.assertAlmostEqual(audit['projectedDomainDifferenceM2'], 0.)
        self.assertFalse(any(audit_terrain(fitted, faces, pavement, verge, stations)[1].values()))

        with self.assertRaisesRegex(ValueError, 'does not contain the complete breakline toe'):
            fit_breakline(ground, triangles, pavement + [3, 0, 0], verge + [3, 0, 0], stations, 4.)
        broken = triangles.copy()
        broken[0, 0] = len(ground)
        with self.assertRaisesRegex(ValueError, 'Invalid breakline mesh coordinates or indices'):
            fit_breakline(ground, broken, pavement, verge, stations, 4.)

    def test_installed_triangle_check_rejects_float32_collapse(self):
        origin = {'lat': 49., 'lon': -123., 'height': 10.}
        surface = dict(kind='terrain', positions=[200, 0, 0, 200, 0, 1, 200.000001, 0, 0], indices=[0, 1, 2])
        with self.assertRaisesRegex(ValueError, 'collapses or reverses'):
            check_installed_triangles([dict(origin=origin, surfaces=[surface])], origin)
