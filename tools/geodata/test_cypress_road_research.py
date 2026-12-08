import gzip
import json
import unittest

import numpy as np

from cypress_road_research import DATA, fit_station, source_stations


class CypressRoadResearchTests(unittest.TestCase):
    def test_fit_uses_ground_and_preserves_right_crossfall_sign(self):
        station = 8000
        rows = []
        for x in np.linspace(-1.9, 1.9, 10):
            for left in (-2.9, -2, -.5, .5, 2, 2.9):
                rows.append([station + x, left, 150 + x * .051 + left * .02, 2])
                rows.append([station + x, left, 170, 1])
        fit = fit_station(np.asarray(rows), station)
        self.assertEqual(fit["centreCGVD2013Metres"], 150)
        self.assertEqual(fit["forwardGrade"], .051)
        self.assertEqual(fit["rightCrossfall"], -.02)
        self.assertEqual(fit["groundCountsByBand"], [20, 20, 20])
        with self.assertRaisesRegex(ValueError, "Insufficient ground-class support"):
            fit_station(np.asarray(rows)[1::2], station)

    def test_canonical_stations_end_before_covered_section(self):
        route = json.loads(gzip.decompress((DATA / "national-route-candidate-ottawa-v2.json.gz").read_bytes()))
        stations, seam, end, sections = source_stations(route)
        chainages = np.asarray(stations)[:, 2]
        self.assertEqual(sum(chainages == seam), 1)
        self.assertLessEqual(max(np.diff(chainages)), 4)
        self.assertEqual(chainages[-1], end)
        next_section = route["sourceSections"][route["sourceSections"].index(sections[-1]) + 1]
        self.assertEqual(end, next_section["startChainage"])
        sections[-1]["structure"] = "Unknown"
        with self.assertRaisesRegex(ValueError, "unsupported Cypress structure"):
            source_stations(route)
