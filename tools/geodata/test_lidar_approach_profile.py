import unittest

import numpy as np

from lidar_approach_profile import fit_exposed_approach_profile


class ExposedApproachProfileTests(unittest.TestCase):
    def setUp(self):
        self.interval = (0, 200)
        self.sections = [dict(startChainage=0, endChainage=200, structure="None")]
        self.rows = [[-123., 49., s, 98. - .02*s, 100. - .02*s, 81. - .02*s, "ground-guided-estimate"]
                     for s in range(0, 201, 4)]
        along = (np.arange(2, 200, 4)[:, None] + np.linspace(-1.5, 1.5, 32)).ravel()
        obs = np.ones_like(along)
        ground = np.column_stack((along, np.zeros_like(along), 101. - .02*along, 2*obs, obs, obs, obs))
        upper = ground.copy()
        upper[:, 2] += 6
        upper[:, 3] = 1  # Do not let a tightly clustered unclassified layer move this estimate.
        self.returns = np.vstack((ground, upper, upper))

    def test_exposed_fit_keeps_alignment_end_knots_and_vertical_offset(self):
        result, report = fit_exposed_approach_profile(self.rows, self.sections, self.interval, self.returns)
        self.assertEqual([x[:4] for x in result], [x[:4] for x in self.rows])
        self.assertEqual(result[:2], self.rows[:2])
        self.assertEqual(result[-2:], self.rows[-2:])
        self.assertAlmostEqual(result[25][4], 99.)
        self.assertAlmostEqual(result[25][5], 80.)
        self.assertEqual(report["returnAnchors"][24]["returnCount"], 32)
        self.assertFalse(report["roadSurfaceVerified"])

    def test_rejects_missing_bins_and_a_mapped_structure(self):
        missing = self.returns[(self.returns[:, 0] >= 4) | (self.returns[:, 3] != 2)]
        with self.assertRaisesRegex(ValueError, "Insufficient exposed ground returns at 2 m"):
            fit_exposed_approach_profile(self.rows, self.sections, self.interval, missing)
        with self.assertRaisesRegex(ValueError, "without structures"):
            fit_exposed_approach_profile(self.rows, [{**self.sections[0], "structure": "Bridge"}],
                                         self.interval, self.returns)

    def test_rejects_two_ground_layers_and_large_unblended_disagreement(self):
        altered = self.returns.copy()
        altered[:16, 2] += 2
        with self.assertRaisesRegex(ValueError, "Ambiguous exposed ground layer"):
            fit_exposed_approach_profile(self.rows, self.sections, self.interval, altered)
        self.rows[2][4] -= 3
        with self.assertRaisesRegex(ValueError, "differs from baseline at 8 m"):
            fit_exposed_approach_profile(self.rows, self.sections, self.interval, self.returns)
