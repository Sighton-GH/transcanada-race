from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from acquire_terrain_blocks import BLOCK_SIZE
from compile_calgary_road_window import FLAGS
from lidar_bridge_profile import STRUCTURE_CONTACT_SCAN
from package_calgary_exposed_pilot import BOOTSTRAP_KIND, lidar_approach_rows, pilot_source_span, read_span_bootstrap
from package_refined_overlays import encode, sha


class CalgaryPilotSourceTests(unittest.TestCase):
    def test_shared_boundary_is_kept_once_and_both_source_sections_remain(self):
        refs = [dict(startChainage=lo, endChainage=hi) for lo, hi in ((0, 25), (25, 50))]
        tiles = [dict(samples=[[lo], [hi]], sourceSections=[dict(startChainage=lo, endChainage=hi)])
                 for lo, hi in ((0, 25), (25, 50))]
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=tiles):
            sources, merged = pilot_source_span({"tiles": refs}, 12, 30)
        self.assertEqual(sources, refs)
        self.assertEqual(merged["samples"], [[0], [25], [50]])
        self.assertEqual(merged["sourceSections"], [*tiles[0]["sourceSections"], *tiles[1]["sourceSections"]])
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=tiles) as read:
            sources, _ = pilot_source_span({"tiles": refs}, 12, 25)
        self.assertEqual(sources, refs[:1])
        self.assertEqual(read.call_count, 1)
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=[tiles[0], {**tiles[1], "samples": [[26], [50]]}]):
            with self.assertRaisesRegex(ValueError, "disagree at their boundary"):
                pilot_source_span({"tiles": refs}, 12, 30)
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=tiles):
            with self.assertRaisesRegex(ValueError, "not contiguous"):
                pilot_source_span({"tiles": [refs[0], {**refs[1], "startChainage": 26}]}, 12, 30)

    def test_extended_bootstrap_binds_every_intersecting_block_and_its_bytes(self):
        origin = dict(lat=49, lon=-123, height=100)
        route_hash = "a" * 64
        blocks = [dict(row=0, column=c, pixelArraySha256=str(c) * 64) for c in range(3)]
        native = encode(dict(kind="offline-first-release-terrain-manifest", productionReady=False,
                             candidateContentSha256=route_hash, sourceBlocks=blocks))
        binding = dict(canonicalRouteSha256=route_hash, terrainManifestSha256=sha(native),
                       intervalMetres=[342000, 354000])
        positions = [x for pair in ((0, 0, 0), (30, 1, 0), (0, 2, 30), (30, 3, 30)) for x in pair]
        data = encode({**FLAGS, **binding, "kind": BOOTSTRAP_KIND, "origin": origin, "rows": 2,
                       "columns": 2, "positions": positions})
        name = f"bootstrap-{sha(data)}.json"
        ref = dict(path=name, sha256=sha(data), bytes=len(data),
                   sourceBlocks=blocks[:2], pixelWindow=[0, BLOCK_SIZE - 1, 2, BLOCK_SIZE + 1])
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / "first-release/terrain"
            folder.mkdir(parents=True)
            (folder / "manifest.json").write_bytes(native)
            (root / name).write_bytes(data)
            report = {**binding, "nativeTerrainBootstrap": ref}
            grid = read_span_bootstrap(root, root, report, origin)
            self.assertEqual(grid.shape, (2, 2, 3))
            self.assertEqual(grid.ravel().tolist(), positions)
            for wrong_blocks in (blocks[:1], blocks, [{**blocks[0], "pixelArraySha256": "f" * 64}, blocks[1]]):
                with self.subTest(blocks=wrong_blocks):
                    report["nativeTerrainBootstrap"] = {**ref, "sourceBlocks": wrong_blocks}
                    with self.assertRaisesRegex(ValueError, "raster blocks"):
                        read_span_bootstrap(root, root, report, origin)
            report["nativeTerrainBootstrap"] = ref
            (root / name).write_bytes(data.replace(b'"rows":2', b'"rows":3'))
            with self.assertRaisesRegex(ValueError, "Bad source artifact"):
                read_span_bootstrap(root, root, report, origin)

    def test_lidar_fit_is_recomputed_and_must_match_every_window(self):
        grade_dir = Path("/tmp/checked-build/estimated-grade")
        grade = dict(candidateContentSha256="a" * 64, sourceLengthMetres=1000, gradeChangesForReview=[])
        release, fit = {}, {"fittedKnots": [dict(chainageMetres=130, reconstructedCGVD2013Metres=82.)]}
        interval, returns, binding = [100, 300], object(), dict(windowManifestSha256="b" * 64)
        scan = {"status": STRUCTURE_CONTACT_SCAN}
        baseline, revised, sections = object(), object(), object()
        report = {**binding, **fit, "structureContactScan": scan}
        lidar = (Path("/tmp/checked-lidar"), binding["windowManifestSha256"])
        with (patch("package_calgary_exposed_pilot.read_bridge_window", return_value=(interval, returns, binding)) as read,
              patch("package_calgary_exposed_pilot.release_crossings", return_value=([], scan)) as crossings,
              patch("package_calgary_exposed_pilot.profile_rows", return_value=(baseline, sections, [])),
              patch("package_calgary_exposed_pilot.fit_exposed_approach_profile", return_value=(revised, fit)) as reconstruct):
            self.assertEqual(lidar_approach_rows(grade_dir, grade, release, [104, 296], [report, report], lidar),
                             (revised, sections))
            read.assert_called_once_with(*lidar, grade["candidateContentSha256"])
            reconstruct.assert_called_once_with(baseline, sections, interval, returns)
            for wrong in ({**report, "windowManifestSha256": "c" * 64}, {**report, "fittedKnots": []}):
                with self.assertRaisesRegex(ValueError, "do not use the supplied exposed LiDAR fit"):
                    lidar_approach_rows(grade_dir, grade, release, [104, 296], [report, wrong], lidar)
            with self.assertRaisesRegex(ValueError, "observation interval"):
                lidar_approach_rows(grade_dir, grade, release, [96, 296], [report], lidar)
            crossings.return_value = (["covered structure"], scan)
            with self.assertRaisesRegex(ValueError, "without a crossing"):
                lidar_approach_rows(grade_dir, grade, release, [104, 296], [report], lidar)
