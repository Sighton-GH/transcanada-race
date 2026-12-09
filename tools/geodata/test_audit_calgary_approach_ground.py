import unittest

import numpy as np

from audit_calgary_approach_ground import audit_strips, road_verge, section_extents
from fit_approach_ground import regular_triangles


def section(source, lo, hi, structure="None"):
    return {"sourceId": source, "startChainage": lo, "endChainage": hi, "structure": structure}


class CalgaryApproachAuditTests(unittest.TestCase):
    def test_reports_cut_and_gap_separately_by_source_after_a_cut_failure(self):
        x, z = np.meshgrid(np.arange(9.), np.arange(8.))
        ground = np.stack((x, np.zeros_like(x), z), axis=-1).reshape(-1, 3)
        road = np.array([[[3., y, z], [4., y, z]] for y, z in zip((-2., -.4, .75, 3.), (2., 3., 4., 5.), strict=True)])
        report = audit_strips(ground, regular_triangles(8, 9), [0, 8, 16, 24], road, road_verge(road),
                              [section("west", -4, 8), section("east", 8, 29)])
        self.assertEqual(report["cutCheck"], "FAIL")
        self.assertEqual(report["surface"], "verge")
        west, east = report["sectionExtents"]
        self.assertEqual((west["sourceId"], west["intervalMetres"]), ("west", [0, 8]))
        self.assertEqual((east["sourceId"], east["intervalMetres"]), ("east", [8, 24]))
        self.assertAlmostEqual(west["requiredCutMetres"], 2.2)
        self.assertAlmostEqual(east["requiredCutMetres"], .6)
        self.assertAlmostEqual(west["surfaces"]["road"]["maximumSurfaceAboveGround"]["metres"], -.4)
        peak = east["surfaces"]["road"]["maximumSurfaceAboveGround"]
        self.assertEqual(peak["intervalMetres"], [16, 24])
        self.assertAlmostEqual(peak["metres"], 3.)
        self.assertAlmostEqual(east["surfaces"]["verge"]["maximumSurfaceAboveGround"]["metres"], 2.85)

    def test_rejects_a_boundary_inside_a_triangle_or_missing_road(self):
        for sections in ([section("west", 0, 5), section("east", 5, 16)],
                         [section("west", 0, 8)],
                         [section("west", 0, 8), section("east", 8, 16, "Bridge")]):
            with self.subTest(sections=sections), self.assertRaises(ValueError):
                section_extents(sections, [0, 8, 16])
