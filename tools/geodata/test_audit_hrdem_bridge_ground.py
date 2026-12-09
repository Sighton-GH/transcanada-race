import unittest

import numpy as np

from audit_hrdem_bridge_ground import crossfall_fit, extent_probe
from fit_approach_ground import regular_triangles


class HrdemBridgeGroundTests(unittest.TestCase):
    def test_crossfall_is_right_signed_and_rejects_one_sided_returns(self):
        along, left = np.meshgrid(np.linspace(98.1, 101.9, 8), np.linspace(-2.5, 2.5, 12))
        heights = 42 + .03 * (along - 100) + .045 * left
        points = np.column_stack((along.ravel(), left.ravel(), heights.ravel()))
        slope, residual = crossfall_fit(points, 100)
        self.assertAlmostEqual(slope, -.045)
        self.assertLess(residual, 1e-10)
        with self.assertRaisesRegex(ValueError, 'Unresolved lateral return layer'):
            crossfall_fit(points[points[:, 1] >= 0], 100)

    def test_above_ground_peak_at_verge_can_fail_a_clear_pavement(self):
        x, z = np.meshgrid(np.arange(-2., 3.), np.arange(-1., 5.))
        y = np.zeros_like(x)
        y[(x == 2) & (z >= 1) & (z <= 2)] = .8
        ground = np.stack((x, y, z), axis=-1).reshape(-1, 3)
        road = np.array([[[-1., .4, s], [1., .4, s]] for s in range(4)])
        faces = regular_triangles(*x.shape)
        result = extent_probe(ground, faces, list(range(4)), [1, 2], road)
        self.assertAlmostEqual(result['minimumPavementDeckGapMetres'], .4)
        self.assertAlmostEqual(result['minimumVergeDeckGapMetres'], -.35)
        self.assertEqual(result['deckClearanceCheck'], 'FAIL')
        self.assertEqual(result['extents']['verge']['protectedDeck']['maximumGroundAboveSurface']['intervalMetres'], [1, 2])
        with self.assertRaisesRegex(ValueError, 'does not cover the road and verge'):
            extent_probe(ground, faces[faces.max(axis=1) < 15], list(range(4)), [1, 2], road)
