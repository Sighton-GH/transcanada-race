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

    def hrdem_observations(self):
        self.sections[1]["structureId"] = "mapped-deck"
        samples = [["obs", s, offset, -123., 49., 51., 100. - .02 * s]
                   for s in range(60, 101, 4) for offset in (-1, 0, 1)]
        return {"structures": [dict(id="obs", sourceIds=["deck"], structureId="mapped-deck", structure="Bridge",
                                    startChainage=60, endChainage=100, requestStart=0, requestEnd=len(samples))],
                "observations": samples}

    def test_uses_dense_independent_dsm_to_resolve_a_biased_baseline(self):
        observations = self.hrdem_observations()
        self.rows[8][4] -= 1.
        self.rows[8][5] -= 1.
        with self.assertRaisesRegex(ValueError, 'differs from the independent deck candidate'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)
        result, report = fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns,
                                            hrdem_observations=observations)
        self.assertAlmostEqual(result[8][4], 100. - .02 * 64)
        self.assertAlmostEqual(result[8][4] - result[8][5], 20.)
        self.assertLess(report["independentDeckReference"]["maximumDifferenceMetres"], .01)
        self.assertFalse(report["roadSurfaceVerified"])

    def test_rejects_wrong_span_missing_dsm_and_disagreement(self):
        obs = self.hrdem_observations()
        obs["structures"][0]["structureId"] = "different-deck"
        with self.assertRaisesRegex(ValueError, "does not match the mapped deck"):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns, hrdem_observations=obs)
        obs = self.hrdem_observations()
        obs["observations"][4][6] = None
        with self.assertRaisesRegex(ValueError, "missing or unordered"):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns, hrdem_observations=obs)
        obs = self.hrdem_observations()
        obs["observations"][4], obs["observations"][7] = obs["observations"][7], obs["observations"][4]
        with self.assertRaisesRegex(ValueError, "missing or unordered"):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns, hrdem_observations=obs)
        obs = self.hrdem_observations()
        obs["observations"] = obs["observations"][:-3]
        obs["structures"][0]["requestEnd"] -= 3
        with self.assertRaisesRegex(ValueError, "missing or unordered"):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns, hrdem_observations=obs)
        obs = self.hrdem_observations()
        for row in obs["observations"]:
            row[6] += 1
        with self.assertRaisesRegex(ValueError, 'differs from the independent deck candidate'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns, hrdem_observations=obs)

    def test_rejects_a_mixed_deck_layer_and_a_covered_road(self):
        altered = self.returns.copy()
        deck = (60 <= altered[:, 0]) & (altered[:, 0] < 100)
        altered[deck & (np.arange(len(altered)) % 2 == 0), 2] += 1
        with self.assertRaisesRegex(ValueError, 'Ambiguous LiDAR height layer'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), altered)
        self.sections[1]['structure'] = 'Tunnel'
        with self.assertRaisesRegex(ValueError, 'exactly one exposed mapped bridge'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)
