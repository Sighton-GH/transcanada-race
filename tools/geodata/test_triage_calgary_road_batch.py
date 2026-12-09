import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from compile_calgary_road_window import FLAGS
from package_refined_overlays import encode, sha
from triage_calgary_road_batch import screen_probes, triage_batch


def probes_at(station, delta, source="road"):
    return [{"chainageMetres": station, "sourceId": source, "offsetM": offset,
             "terrainMinusRoadMetres": delta, "terrainUpMetres": delta, "roadUpMetres": 0}
            for offset in (-3, 0, 3)]


class CalgaryRoadTriageTests(unittest.TestCase):
    def test_keeps_gaps_and_different_sources_in_separate_work(self):
        stations = [(0, .5, "road"), (4, .7, "road"), (8, -.07, "road"), (12, .5, "road"),
                    (16, .9, "next"), (20, 1.5, "next"), (24, None, "next")]
        rows = [p for args in stations for p in probes_at(*args)]
        work = screen_probes(rows, (0, 24), [], [])
        self.assertEqual([(w["sourceId"], w["reason"], w["sampledChainageMetres"]) for w in work], [
            ("road", "full-width-cut-candidate", [0, 4]), ("road", "full-width-cut-candidate", [12, 12]),
            ("next", "full-width-cut-candidate", [16, 16]), ("next", "exceeds-bounded-cut", [20, 20]),
            ("next", "missing-road-or-ground", [24, 24]),
        ])
        self.assertEqual((work[0]["stations"], work[0]["peakChainageMetres"]), (2, 4))

    def test_prioritizes_structure_and_grade_review_over_cheap_cuts(self):
        rows = [p for station in range(0, 9, 4) for p in probes_at(station, .2)]
        work = screen_probes(rows, (0, 8), [(0, 4)], [(4, 8)])
        self.assertEqual([w["reason"] for w in work], ["mapped-structure-review", "flagged-grade-review"])
        self.assertEqual(work[0]["sampledChainageMetres"], [0, 4])
        self.assertEqual([w["reason"] for w in screen_probes(rows, (0, 8), [], [], mesh_review=True)],
                         ["mesh-or-seam-review"])

    def test_rejects_incomplete_or_mismatched_probes(self):
        rows = probes_at(0, .2) + probes_at(8, .2)
        for malformed in (rows[1:], rows[:-1], probes_at(0, .2) + probes_at(9, .2), [*rows[:-1], {**rows[-1], "roadUpMetres": 1}]):
            with self.subTest(malformed=malformed), self.assertRaises(ValueError):
                screen_probes(malformed, (0, 8), [], [])

    def test_hashes_detail_and_protects_an_adjacent_window_from_a_structure_cut(self):
        with TemporaryDirectory() as temp:
            folder = Path(temp)
            windows = []
            for i, (lo, hi) in enumerate([(0, 8), (8, 16)]):
                label = f"window-{i:04d}"
                (folder / label).mkdir()
                detail = {**FLAGS, "kind": "offline-estimated-road-mesh-window",
                          "startChainageMetres": lo, "endChainageMetres": hi, "canonicalRouteSha256": "route",
                          "gradeManifestSha256": "grades", "crossingContacts": [], "gradeReviewWindows": [],
                          "reversedOrDegenerateRoadTriangles": [], "roadSeamGapMetres": 0,
                          "terrainComparison": {"probes": 6, "lowestGroundRelativeToRoad": None,
                                                "samples": probes_at(lo, .2) + probes_at(hi, .2)}}
                raw = encode(detail)
                path = f"{label}/manifest.json"
                (folder / path).write_bytes(raw)
                windows.append({"id": label, "meshStatus": "GENERATED", "intervalMetres": [lo, hi],
                                "sourceIds": ["road"], "reportPath": path, "reportSha256": sha(raw),
                                "foldedTriangles": [], "crossingContacts": [], "gradeReviewWindows": [],
                                "internalSeamGapMetres": 0, "structureIntervals": [] if i == 0 else [
                                    {"structure": "Bridge", "sourceId": "bridge", "intervalMetres": [12, 16]}]})
            manifest = {**FLAGS, "kind": "offline-calgary-road-mesh-batch-audit", "candidateContentSha256": "route",
                        "gradeManifestSha256": "grades", "intervalMetres": [0, 16], "sourceLengthMetres": 16,
                        "checkpointsInIntervalMetres": [], "attribution": [], "windows": windows, "interWindowSeams": [
                            {"before": windows[0]["id"], "after": windows[1]["id"], "chainageMetres": 8,
                             "status": "PASS", "maximumEdgeGapMetres": 0}]}
            raw = encode(manifest)
            (folder / "manifest.json").write_bytes(raw)
            result = triage_batch(folder, sha(raw))
            self.assertEqual(result["sampledStationsByReason"], {"mapped-structure-review": 4})
            self.assertEqual(result["windows"][0]["terrainWork"][0]["reason"], "mapped-structure-review")
            self.assertEqual(result["continuouslyPlayableMetres"], 0)
            windows[1].update(meshStatus="BLOCKED", blockReason="mapped-structure")
            manifest["interWindowSeams"][0].update(status="NOT RUN", maximumEdgeGapMetres=None)
            blocked = encode(manifest)
            (folder / "manifest.json").write_bytes(blocked)
            classified = triage_batch(folder, sha(blocked))
            self.assertEqual(classified["windows"][1]["terrainWork"], [])
            self.assertEqual(classified["windows"][1]["blockReason"], "mapped-structure")
            self.assertEqual(len(classified["interWindowSeamWork"]), 1)
            (folder / "manifest.json").write_bytes(raw)
            (folder / windows[0]["reportPath"]).write_text(json.dumps(detail), encoding="ascii")
            with self.assertRaisesRegex(ValueError, "Bad source artifact"):
                triage_batch(folder, sha(raw))
