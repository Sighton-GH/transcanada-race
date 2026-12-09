import unittest

import numpy as np

from compile_calgary_grade import MAX_GRADE, correction_windows, reconstructed_heights


class CalgaryGradeTests(unittest.TestCase):
    def test_hidden_ground_spike_cannot_influence_either_approach(self):
        axis = np.arange(0, 201, 5, dtype=float)
        clean = axis * .03 + 40
        noisy = clean.copy()
        noisy[(axis >= 70) & (axis <= 130)] += 80
        contacts = [{"startChainage": 100, "endChainage": 100}]
        baseline, methods, _ = reconstructed_heights(axis, clean, [], contacts, axis[-1])
        actual, _, _ = reconstructed_heights(axis, noisy, [], contacts, axis[-1])
        np.testing.assert_array_equal(actual, baseline)
        self.assertEqual(methods[20], "approach-interpolation-estimate")
        self.assertEqual(methods[13], "ground-guided-estimate")
        self.assertAlmostEqual(actual[20], 43)

    def test_missing_bridge_data_uses_both_approaches_but_preserves_supported_deck_inputs(self):
        axis = np.arange(0, 1001, 10, dtype=float)
        ground = np.full(len(axis), 30.)
        bridge = dict(structure="Bridge", startChainage=450, endChainage=550,
                      numericCandidateAvailable=False, numericalSanityPassed=False, blockingReasons=["missing"],
                      samples=[])
        ground[(axis >= 450) & (axis <= 550)] = 0
        missing, methods, _ = reconstructed_heights(axis, ground, [bridge], [], axis[-1])
        self.assertAlmostEqual(missing[50], 30)
        self.assertEqual(methods[50], "approach-interpolation-estimate")
        bridge.update(numericCandidateAvailable=True, numericalSanityPassed=True, blockingReasons=[],
                      samples=[[0, 0, 450, 31, 31], [0, 0, 550, 31, 31]])
        # Test with compatible approach observations; the deck has independent height support.
        supported, methods, _ = reconstructed_heights(axis, np.full(len(axis), 30.), [bridge], [], axis[-1])
        self.assertAlmostEqual(supported[50], 31)
        self.assertEqual(methods[50], "source-guided-deck-estimate")

    def test_grade_sanity_handles_coarse_outlier_and_identifies_affected_source(self):
        axis = np.array([0., 40, 90, 100, 110, 140, 200])
        ground = np.array([15., 15, 15, 115, 15, 15, 15])
        actual, _, correction = reconstructed_heights(axis, ground, [], [], axis[-1])
        self.assertLessEqual(np.max(np.abs(np.diff(actual) / np.diff(axis))), MAX_GRADE + 1e-12)
        sections = [{"startChainage": 0, "sourceId": "north"}, {"startChainage": 95, "sourceId": "south"}]
        windows = list(correction_windows(axis, correction, sections))
        self.assertTrue(windows)
        for row in windows:
            owners = [s["sourceId"] for i, s in enumerate(sections)
                      if s["startChainage"] <= row["endChainage"] and
                      (i == len(sections) - 1 or sections[i + 1]["startChainage"] > row["startChainage"])]
            self.assertEqual(row["sourceIds"], owners)

    def test_highway_profile_intervals_do_not_leak_onto_the_calgary_branch(self):
        axis = np.arange(0., 101., 10.)
        ground = np.full(len(axis), 17.)
        wrong_branch = dict(structure="Tunnel", startChainage=60., endChainage=100.,
                            numericCandidateAvailable=False, numericalSanityPassed=False, blockingReasons=["missing"])
        actual, methods, _ = reconstructed_heights(axis, ground, [wrong_branch], [], 60.)
        np.testing.assert_allclose(actual, ground)
        self.assertTrue(all(method == "ground-guided-estimate" for method in methods))
