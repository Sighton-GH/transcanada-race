import unittest

import numpy as np

from audit_calgary_approach_ground import road_verge
from compile_hope_bridge import align_approach_caps


class HopeBridgeCapTests(unittest.TestCase):
    def setUp(self):
        self.axis = np.array([0., 12., 26., 52., 76., 88., 100.])
        self.deck = [26., 76.]
        self.baseline = np.array([[[-4., 0., s], [4., 0., s]] for s in self.axis])
        self.road = self.baseline + [0., .12, 0.]
        self.verge = road_verge(self.road)

    def test_transition_restores_both_caps_and_leaves_deck_intact(self):
        pavement, shoulder = align_approach_caps(self.axis, self.deck, self.baseline, self.road, self.verge)
        np.testing.assert_array_equal(pavement[[0, -1]], self.baseline[[0, -1]])
        np.testing.assert_array_equal(shoulder[[0, -1]], road_verge(self.baseline)[[0, -1]])
        np.testing.assert_array_equal(pavement[2:5], self.road[2:5])
        np.testing.assert_array_equal(shoulder[2:5], self.verge[2:5])
        np.testing.assert_allclose(pavement[[1, -2], :, 1], .06)

    def test_rejects_short_approaches_shifted_alignment_and_unbound_cap_height(self):
        with self.assertRaisesRegex(ValueError, "enough approach"):
            align_approach_caps(self.axis, [12., 76.], self.baseline, self.road, self.verge)
        with self.assertRaisesRegex(ValueError, "moves the baseline alignment"):
            align_approach_caps(self.axis, self.deck, self.baseline, self.road + [.01, 0., 0.], self.verge)
        with self.assertRaisesRegex(ValueError, "differs too far"):
            align_approach_caps(self.axis, self.deck, self.baseline, self.road + [0., 1.5, 0.], self.verge)
