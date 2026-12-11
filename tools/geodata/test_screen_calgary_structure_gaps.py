from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from package_refined_overlays import encode, sha
from screen_calgary_structure_gaps import SCREEN_MARGIN_M, screen_batch


class CalgaryStructureGapsTests(unittest.TestCase):
    def test_screens_across_window_boundaries_and_unions_overlapping_exclusions(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            grade_dir = root / "estimated-grade"
            grade_dir.mkdir()
            grade = {
                "kind": "offline-first-release-estimated-road-profile", "schemaVersion": 1,
                "productionReady": False, "roadSurfaceVerified": False,
                "candidateContentSha256": "route", "sourceLengthMetres": 600, "checkpoints": [],
                "gradeChangesForReview": [{"startChainage": 500, "endChainage": 510}],
            }
            screens = [
                {"meshStatus": "GENERATED", "structureIntervals": [],
                 "crossingContacts": [{"startChainage": 185, "endChainage": 185}]},
                *({"meshStatus": "BLOCKED", "blockReason": "mapped-structure", "crossingContacts": [],
                   "structureIntervals": [{"structure": "Bridge", "sourceId": "one-bridge", "intervalMetres": span}]}
                  for span in ([390, 400], [400, 425])),
            ]
            grade_raw = encode(grade)
            (grade_dir / "manifest.json").write_bytes(grade_raw)
            batch = {
                "kind": "offline-calgary-road-mesh-batch-audit", "schemaVersion": 1,
                "productionReady": False, "roadSurfaceVerified": False, "collisionReady": False,
                "candidateContentSha256": "route", "sourceLengthMetres": 600, "intervalMetres": [0, 600],
                "gradeManifestSha256": sha(grade_raw), "checkpointsInIntervalMetres": [],
                "windows": [{**row, "id": f"window-{i:04d}", "intervalMetres": [200 * i, 200 * (i + 1)]}
                            for i, row in enumerate(screens)],
            }
            raw = encode(batch)
            (root / "manifest.json").write_bytes(raw)
            result = screen_batch(root, sha(raw), grade_dir)
            margin = SCREEN_MARGIN_M
            self.assertEqual(result["distinctMappedSectionsByType"], {"Bridge": 1})
            self.assertEqual(result["candidateSubwindows"], [
                {"windowId": "window-0001", "intervalMetres": [185 + margin, 390 - margin]},
                {"windowId": "window-0002", "intervalMetres": [510 + margin, 600]},
            ])
            self.assertEqual(result["continuouslyPlayableMetres"], 0)
            self.assertAlmostEqual(result["remainingMetresWithinBlockedWindows"], 295 - 3 * margin)

            batch["windows"][0]["meshStatus"] = "FAILED"
            failed = encode(batch)
            (root / "manifest.json").write_bytes(failed)
            with self.assertRaisesRegex(ValueError, "failed or unclassified"):
                screen_batch(root, sha(failed), grade_dir)

            (grade_dir / "manifest.json").write_bytes(encode({**grade, "gradeChangesForReview": []}))
            with self.assertRaisesRegex(ValueError, "Bad source artifact"):
                screen_batch(root, sha(failed), grade_dir)

    def test_opt_in_binds_crossing_contacts_to_the_generated_report(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            grade_dir = root / "estimated-grade"
            grade_dir.mkdir()
            flags = dict(schemaVersion=1, productionReady=False, roadSurfaceVerified=False, collisionReady=False)
            grade = encode(dict(**flags, kind="offline-first-release-estimated-road-profile", candidateContentSha256="route",
                                sourceLengthMetres=600, checkpoints=[], gradeChangesForReview=[]))
            (grade_dir / "manifest.json").write_bytes(grade)
            contacts = [dict(code="structure-overlap-height-unverified", sourceId="road", structureSourceId="bridge",
                             startChainage=188, endChainage=212)]
            report = encode(dict(**flags, kind="offline-estimated-road-mesh-window", canonicalRouteSha256="route",
                                 gradeManifestSha256=sha(grade), startChainageMetres=0, endChainageMetres=300,
                                 reversedOrDegenerateRoadTriangles=0, crossingContacts=contacts))
            first = root / "window-0000"
            first.mkdir()
            (first / "manifest.json").write_bytes(report)
            rows = [dict(id=first.name, intervalMetres=[0, 300], meshStatus="GENERATED", structureIntervals=[],
                         reportPath="window-0000/manifest.json", reportSha256=sha(report), foldedTriangles=0,
                         crossingContacts=contacts),
                    dict(id="window-0001", intervalMetres=[300, 600], meshStatus="GENERATED", crossingContacts=[],
                         structureIntervals=[dict(structure="Bridge", sourceId="other", intervalMetres=[400, 420])])]
            batch = dict(**flags, kind="offline-calgary-road-mesh-batch-audit", candidateContentSha256="route",
                         sourceLengthMetres=600, intervalMetres=[0, 600], gradeManifestSha256=sha(grade),
                         checkpointsInIntervalMetres=[], windows=rows)
            raw = encode(batch)
            (root / "manifest.json").write_bytes(raw)
            result = screen_batch(root, sha(raw), grade_dir, include_unresolved_crossings=True)
            margin = SCREEN_MARGIN_M
            self.assertEqual(result["candidateSubwindows"], [
                {"windowId": "window-0000", "intervalMetres": [0, 188 - margin]},
                {"windowId": "window-0000", "intervalMetres": [212 + margin, 300]},
                {"windowId": "window-0001", "intervalMetres": [300, 400 - margin]},
                {"windowId": "window-0001", "intervalMetres": [420 + margin, 600]},
            ])
            self.assertEqual(result["crossingWindows"][0]["contacts"], contacts)
            rows[0]["crossingContacts"] = [{**contacts[0], "startChainage": 152}]
            altered = encode(batch)
            (root / "manifest.json").write_bytes(altered)
            with self.assertRaisesRegex(ValueError, "do not match the road report"):
                screen_batch(root, sha(altered), grade_dir, include_unresolved_crossings=True)
