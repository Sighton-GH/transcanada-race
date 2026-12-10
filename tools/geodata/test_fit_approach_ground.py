import unittest

import numpy as np

from fit_approach_ground import ApproachCutLimitError, GROUND_MARGIN_M, MAX_FRAME_ROUNDOFF_M, reconcile_ground, refine_grid


class ApproachGroundTests(unittest.TestCase):
    def setUp(self):
        x, z = np.meshgrid(np.arange(9.), np.arange(4.))
        self.grid = np.stack((x, np.zeros_like(x), z), axis=-1)
        self.positions, self.indices = refine_grid(self.grid, 2)
        self.faces = np.array([[0, 2, 1], [1, 2, 3]])

    def box(self, x, y, protect):
        vertices = np.array([[x, y, 1.25], [x + 1, y, 1.25], [x, y, 1.75], [x + 1, y, 1.75]])
        return vertices, self.faces, [protect, protect]

    def test_reconciles_only_the_exposed_approach(self):
        surfaces = [self.box(1.25, -.25, False), self.box(5.25, 1, True)]
        result, report = reconcile_ground(self.positions, self.indices, surfaces)
        np.testing.assert_array_equal(result[:, (0, 2)], self.positions[:, (0, 2)])
        np.testing.assert_array_equal(result[result[:, 0] >= 4], self.positions[self.positions[:, 0] >= 4])
        self.assertGreater(report['loweredVertices'], 0)
        self.assertAlmostEqual(report['nativeMaximumTerrainMinusSurfaceMetres'], .25)
        self.assertLessEqual(report['reconstructedMaximumTerrainMinusSurfaceMetres'], -GROUND_MARGIN_M + 1e-7)

    def test_refuses_to_lower_ground_under_a_protected_deck(self):
        surfaces = [self.box(1.25, -.25, False), self.box(1.25, 1, True)]
        with self.assertRaisesRegex(ValueError, 'alter native terrain beneath'):
            reconcile_ground(self.positions, self.indices, surfaces)
        with self.assertRaisesRegex(ValueError, 'still intersects'):
            reconcile_ground(self.positions, self.indices, [self.box(5.25, -.25, True)])

    def test_reports_surface_above_native_ground_even_when_the_cut_check_passes(self):
        _, report = reconcile_ground(self.positions, self.indices,
                                     [self.box(1.25, -.25, False), self.box(5.25, 4, False)],
                                     audit_support=True)
        self.assertAlmostEqual(report["maximumCutMetres"], .25 + GROUND_MARGIN_M)
        self.assertAlmostEqual(report["maximumSurfaceAboveNative"][0]["gapMetres"], -.25)
        self.assertAlmostEqual(report["maximumSurfaceAboveNative"][1]["gapMetres"], 4.)
        with self.assertRaises(ApproachCutLimitError) as found:
            reconcile_ground(self.positions, self.indices, [self.box(1.25, -2, False), self.box(5.25, 4, False)],
                             audit_support=True)
        self.assertAlmostEqual(found.exception.required_m, 2 + GROUND_MARGIN_M)
        self.assertAlmostEqual(found.exception.maximum_surface_above_native[1]["gapMetres"], 4.)

    def test_rejects_missing_ground_and_excessive_depth(self):
        with self.assertRaisesRegex(ValueError, 'does not cover'):
            reconcile_ground(self.positions, self.indices, [self.box(7.25, .25, False)])
        with self.assertRaisesRegex(ApproachCutLimitError, r'2\.050000 m \(limit 1\.5 m\)') as found:
            reconcile_ground(self.positions, self.indices, [self.box(5.25, .3, False), self.box(1.25, -2, False)])
        self.assertEqual(found.exception.surface_index, 1)
        self.assertIn(found.exception.face_index, (0, 1))
        self.assertEqual(found.exception.over_limit_faces, ((1, 0), (1, 1)))

    def test_reports_excessive_faces_on_both_sides_of_a_clear_run(self):
        with self.assertRaises(ApproachCutLimitError) as found:
            reconcile_ground(self.positions, self.indices, [self.box(1.25, -2, False),
                             self.box(3.25, .5, False), self.box(5.25, -3, False)])
        self.assertEqual(found.exception.over_limit_faces, ((0, 0), (0, 1), (2, 0), (2, 1)))

    def test_reframing_preserves_fixed_vertices_without_allowing_a_real_cut(self):
        fixed = np.arange(len(self.positions))
        roundoff = MAX_FRAME_ROUNDOFF_M / 2
        surface = self.box(2.25, GROUND_MARGIN_M - roundoff, False)
        with self.assertRaisesRegex(ValueError, 'alter the fixed terrain'):
            reconcile_ground(self.positions, self.indices, [surface], fixed_vertices=fixed)
        positions, report = reconcile_ground(self.positions, self.indices, [surface], fixed_vertices=fixed,
                                             fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M)
        np.testing.assert_array_equal(positions, self.positions)
        self.assertAlmostEqual(report['fixedVertexFrameRoundoffMetres'], roundoff)
        with self.assertRaisesRegex(ValueError, 'alter the fixed terrain'):
            reconcile_ground(self.positions, self.indices, [self.box(2.25, GROUND_MARGIN_M - .001, False)],
                             fixed_vertices=fixed, fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M)
        with self.assertRaisesRegex(ValueError, 'protected structure'):
            reconcile_ground(self.positions, self.indices, [surface, self.box(2.25, 1, True)],
                             fixed_vertices=fixed, fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M)

    def test_refinement_keeps_the_native_triangle_diagonal(self):
        grid = np.array([[[0, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 1, 1]]], dtype=float)
        positions, indices = refine_grid(grid, 2)
        self.assertEqual(len(indices), 8)
        np.testing.assert_array_equal(positions[4], [.5, 0, .5])
