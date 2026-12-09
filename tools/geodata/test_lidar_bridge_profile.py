import unittest

import numpy as np

from lidar_bridge_profile import fit_bridge_profile


class LidarBridgeProfileTests(unittest.TestCase):
    def setUp(self):
        self.sections = [dict(startChainage=a, endChainage=b, structure=kind, sourceId=name)
                         for a, b, kind, name in [(0, 60, 'None', 'before'), (60, 100, 'Bridge', 'deck'),
                                                  (100, 160, 'None', 'after')]]
        self.rows = [[-123., 49., s, 50., 100. - .02 * s - (.6 if s == 40 else 0),
                      80. - .02 * s - (.6 if s == 40 else 0),
                      'source-guided-deck-estimate' if 60 <= s < 100 else 'baseline'] for s in range(0, 161, 8)]
        stations = (np.arange(2, 160, 4)[:, None] + np.linspace(-1.5, 1.5, 32)).ravel()
        self.returns = np.column_stack((stations, np.zeros_like(stations), 100. - .02 * stations,
                                       np.where((stations < 60) | (stations >= 100), 2, 1),
                                       np.ones_like(stations), np.ones_like(stations), np.zeros_like(stations)))

    def test_repairs_approach_without_changing_native_samples_or_seam_anchors(self):
        result, report = fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)
        self.assertEqual([r[:4] for r in result], [r[:4] for r in self.rows])
        self.assertEqual(result[:2], self.rows[:2])
        self.assertEqual(result[-2:], self.rows[-2:])
        self.assertAlmostEqual(result[5][4], 99.2)
        self.assertAlmostEqual(result[5][5], 79.2)
        self.assertEqual(result[5][6], 'lidar-return-guided-estimate')
        self.assertEqual(report['bridgeSourceId'], 'deck')
        self.assertFalse(report['roadSurfaceVerified'])

    def test_rejects_lidar_matching_a_non_deck_baseline(self):
        self.rows[9][6] = 'ground-guided-estimate'
        with self.assertRaisesRegex(ValueError, 'lacks an independent baseline deck profile'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)

    def test_rejects_a_mixed_deck_layer_and_a_covered_road(self):
        altered = self.returns.copy()
        deck = (60 <= altered[:, 0]) & (altered[:, 0] < 100)
        altered[deck & (np.arange(len(altered)) % 2 == 0), 2] += 1
        with self.assertRaisesRegex(ValueError, 'Ambiguous LiDAR height layer'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), altered)
        self.sections[1]['structure'] = 'Tunnel'
        with self.assertRaisesRegex(ValueError, 'exactly one exposed mapped bridge'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)
