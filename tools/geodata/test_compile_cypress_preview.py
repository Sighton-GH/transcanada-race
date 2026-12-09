import unittest

from compile_cypress_preview import GRADE_BLEND_M, blend_offset


class CypressPreviewTests(unittest.TestCase):
    def test_grade_blend_matches_both_height_and_slope_at_the_join(self):
        height_error, grade_error = -1.2, .009
        step = .0001
        self.assertAlmostEqual(blend_offset(0, height_error, grade_error), height_error)
        self.assertAlmostEqual(
            (blend_offset(step, height_error, grade_error) - height_error) / step, grade_error, places=6)
        self.assertEqual(blend_offset(GRADE_BLEND_M, height_error, grade_error), 0)
        self.assertAlmostEqual(blend_offset(GRADE_BLEND_M - step, height_error, grade_error) / step, 0, places=6)
        self.assertEqual(blend_offset(2 * GRADE_BLEND_M, height_error, grade_error), 0)
