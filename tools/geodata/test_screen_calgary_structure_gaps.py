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
