import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

from compile_calgary_exposed_fixture import FLAGS, compile_batch, compile_exposed_fixture
from package_refined_overlays import encode, sha


def batch_window(index, lo, hi, *, structures=()):
    label = f"window-{index:04d}"
    return {"id": label, "intervalMetres": [lo, hi], "meshStatus": "GENERATED",
            "reportPath": f"{label}/manifest.json", "reportSha256": "c" * 64,
            "foldedTriangles": [], "structureIntervals": list(structures), "crossingContacts": [],
            "gradeReviewWindows": [], "terrainComparison": {"missingGround": 0, "missingRoad": 0,
                "highestGroundRelativeToRoad": {"terrainMinusRoadMetres": .3}}}


class CalgaryExposedFixtureTests(unittest.TestCase):
    def test_cuts_native_terrain_without_moving_pavement_or_opening_a_seam(self):
        origin = dict(lat=49, lon=-123, height=0)
        axis = [35000., 35036., 35072.]
        x, z = np.meshgrid(np.arange(-240., 241., 30.), np.arange(-270., 271., 30.))
        grid = np.stack((x, np.zeros_like(x), z), axis=-1)
        pavement = np.asarray([[[-4, -.3, s], [4, -.3, s]] for s in (-36., 0., 36.)])
        window = {**FLAGS, "kind": "offline-estimated-road-mesh-window", "canonicalRouteSha256": "a" * 64,
                  "gradeManifestSha256": "b" * 64, "terrainManifestSha256": "c" * 64, "crossingContacts": [],
                  "gradeReviewWindows": [], "reversedOrDegenerateRoadTriangles": [],
                  "sourceSections": [dict(sourceId="same-source", structure="None", startChainage=34900, endChainage=35100)],
                  "seamChainageMetres": axis[1], "attribution": []}
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            with (patch("compile_calgary_exposed_fixture.read_checked", return_value=window),
                  patch("compile_calgary_exposed_fixture.read_road_window_strips", return_value=(origin, axis, pavement, 0)),
                  patch("compile_calgary_exposed_fixture.read_native_ground_grid", return_value=(grid, 0))):
                result = compile_exposed_fixture(root / "world", root / "window", "d" * 64, root / "out")
            report_raw = (root / "out/manifest.json").read_bytes()
            self.assertEqual(result["manifestSha256"], sha(report_raw))
            report = json.loads(report_raw)
            self.assertFalse(report["collisionReady"])
            self.assertEqual(report["intervalMetres"], [axis[0], axis[-1]])
            self.assertAlmostEqual(report["terrainAudit"]["maximumCutMetres"], .5)
            self.assertGreater(report["sharedTerrainEdges"], 0)
            tiles = []
            for tile in report["tiles"]:
                raw = (root / "out" / tile["path"]).read_bytes()
                self.assertEqual((sha(raw), len(raw)), (tile["sha256"], tile["bytes"]))
                tiles.append({layer["kind"]: layer for layer in json.loads(raw)["surfaces"]})
            self.assertEqual(tiles[0]["road"]["positions"] + tiles[1]["road"]["positions"][6:],
                             pavement.ravel().tolist())
            self.assertEqual(tiles[0]["shoulder"]["positions"][-6:], tiles[1]["shoulder"]["positions"][:6])
            self.assertTrue(np.all(grid[:, :, 1] == 0))

    def test_batch_keeps_checkpoint_and_blocks_structure_before_mesh_generation(self):
        start, split, end = 23000, 25000, 27000
        batch = {**FLAGS, "kind": "offline-calgary-road-mesh-batch-audit",
                 "candidateContentSha256": "a" * 64, "gradeManifestSha256": "b" * 64,
                 "sourceLengthMetres": end, "intervalMetres": [start, end],
                 "checkpointsInIntervalMetres": [split],
                 "windows": [batch_window(0, start, split),
                             {**batch_window(1, split, end, structures=({"structure": "Bridge"},)),
                              "meshStatus": "BLOCKED", "blockReason": "mapped-structure"}]}
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / "batch"
            folder.mkdir()
            raw = encode(batch)
            (folder / "manifest.json").write_bytes(raw)
            with patch("compile_calgary_exposed_fixture.compile_exposed_fixture",
                       return_value={"manifestSha256": "d" * 64, "intervalMetres": [start, split]}) as materialize:
                output = root / "out"
                result = compile_batch(root / "world", folder, sha(raw), output, jobs=1)
                materialize.assert_called_once_with(root / "world", folder / "window-0000", "c" * 64,
                                                    output / "window-0000",
                                                    expected_window=([start, split], "a" * 64, "b" * 64))
                self.assertEqual(result["builtWindowMetres"], split - start)
                report = json.loads((output / "manifest.json").read_bytes())
                self.assertEqual(report["checkpointsInIntervalMetres"], [split])
                self.assertEqual(report["windows"][1]["reason"], "mapped-structure")
            batch["windows"][0]["intervalMetres"][1] += 1
            raw = encode(batch)
            (folder / "manifest.json").write_bytes(raw)
            with self.assertRaisesRegex(ValueError, "checkpoint"):
                compile_batch(root / "world", folder, sha(raw), root / "invalid")
            self.assertFalse((root / "invalid").exists())
