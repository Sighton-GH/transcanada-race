"""G02/G03/G19/G22/G24 offline Hope alignment and endpoint checks."""

import gzip
import json
import unittest

from pyproj import CRS, Transformer

from audit_first_release import read_checked
from hope_chapter_route import (DOUGLAS_SOURCE_ID, FINISH_SOURCE_ID, RUNOUT_SOURCE_ID, audit_scale,
                                chapter_finish, chapter_points)
from package_refined_overlays import DATA, sha
from plan_hope_release import HOPE_ROADS, HOPE_ROADS_SHA
from structure_requests import GEO, candidate


class HopeChapterTests(unittest.TestCase):
    def test_offline_archive_preserves_the_canonical_route_and_finish(self):
        folder = DATA / "hope-chapter"
        report = json.loads((folder / "report.json").read_bytes())
        packed = (folder / "route.json.gz").read_bytes()
        raw = gzip.decompress(packed)
        for key, payload in (("archive", packed), ("route", raw)):
            self.assertEqual(report[key]["sha256"], sha(payload))
            self.assertEqual(report[key]["bytes"], len(payload))
        route = json.loads(raw)
        for data in (route, report):
            for flag in ("productionReady", "collisionReady", "roadSurfaceVerified"):
                self.assertIs(data[flag], False)
        self.assertIs(route["fullRouteComplete"], False)
        source, digest = candidate("ottawa-v2")
        self.assertEqual(report["canonicalRouteSha256"], digest)
        roads = read_checked(DATA, HOPE_ROADS, HOPE_ROADS_SHA, compressed=True)
        finish = chapter_finish(source, roads)
        self.assertEqual(report["scoringLine"], finish)
        scoring = finish["chainageMetres"]
        self.assertEqual(route["chapterFinish"]["scoringChainageM"], scoring)
        points = route["points"]
        cap = points[-1]["chainage"]
        self.assertEqual(cap, scoring + 90)
        self.assertAlmostEqual(audit_scale(points)["geodesicMetres"], cap, delta=.02)
        stations = {p["chainage"]: p for p in points}
        self.assertTrue(set(range(25000, 150001, 25000)) <= stations.keys())
        self.assertEqual({p["sourceId"] for p in points if p["chainage"] >= scoring}, {RUNOUT_SOURCE_ID})
        # Compare each original vertex in its own datum, independently of the profile decoder.
        inverse = Transformer.from_crs(4979, CRS.from_epsg(4617).to_3d(), always_xy=True)
        for lon, lat, station in source["points"]:
            if station > cap:
                break
            p = stations[station]
            x, y, _ = inverse.transform(p["lon"], p["lat"], p["height"], errcheck=True)
            self.assertLess(GEO.inv(lon, lat, x, y)[2], .02)
        street = next(f for f in roads["features"] if f["properties"]["sourceId"] == DOUGLAS_SOURCE_ID)
        street["geometry"]["coordinates"][0][0] += .001
        with self.assertRaisesRegex(ValueError, "Douglas Street"):
            chapter_finish(source, roads)

    def test_cap_interpolation_keeps_scoring_station_and_source_ownership(self):
        # Synthetic profile, deliberately straddling the cap by five metres.
        rows = [[0, 0, s, 0, 0, s / 10, "test"] for s in (0, 10, 95, 105)]
        sections = [dict(sourceId=source, startChainage=lo, endChainage=hi, structure="None")
                    for source, lo, hi in [(FINISH_SOURCE_ID, 0, 10), (RUNOUT_SOURCE_ID, 10, 105)]]
        points = chapter_points(rows, sections, 10, 100)
        self.assertEqual([p["chainage"] for p in points], [0, 10, 95, 100])
        self.assertEqual(points[-1]["height"], 10)
        with self.assertRaisesRegex(ValueError, "runout"):
            chapter_points(rows[:-1], sections, 10, 100)
        with self.assertRaisesRegex(ValueError, "scoring knot"):
            chapter_points(rows, sections, 11, 100)
        sections[-1]["structure"] = "Bridge"
        with self.assertRaisesRegex(ValueError, "runout"):
            chapter_points(rows, sections, 10, 100)

    def test_local_distance_errors_cannot_cancel_out(self):
        points = [dict(lon=0, lat=i * .001, chainage=c) for i, c in enumerate([0, 100, 221.15])]
        with self.assertRaisesRegex(ValueError, "scale"):
            audit_scale(points)
