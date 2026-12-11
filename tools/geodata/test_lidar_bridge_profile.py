import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np

from compile_calgary_road_window import compile_window
from lidar_bridge_profile import STRUCTURE_CONTACT_SCAN, fit_bridge_profile, require_bound_hrdem_deck
from package_refined_overlays import encode, sha


LIDAR_HASH = '1' * 64


class LidarBridgeProfileTests(unittest.TestCase):
    def setUp(self):
        self.sections = [dict(startChainage=a, endChainage=b, structure=kind, sourceId=name,
                              structureId='mapped-deck' if kind == 'Bridge' else 'None')
                         for a, b, kind, name in [(0, 60, 'None', 'before'), (60, 100, 'Bridge', 'deck'),
                                                  (100, 160, 'None', 'after')]]
        self.rows = [[-123., 49., s, 50., 100. - .02 * s - (.6 if s == 40 else 0),
                      80. - .02 * s - (.6 if s == 40 else 0),
                      'source-guided-deck-estimate' if 60 <= s < 100 else 'baseline'] for s in range(0, 161, 8)]
        stations = (np.arange(2, 160, 4)[:, None] + np.linspace(-1.5, 1.5, 32)).ravel()
        self.returns = np.column_stack((stations, np.zeros_like(stations), 100. - .02 * stations,
                                       np.where((stations < 60) | (stations >= 100), 2, 1),
                                       np.ones_like(stations), np.ones_like(stations), np.zeros_like(stations)))

    def test_repairs_approach_without_changing_native_samples_or_seam_anchors(self):
        result, report = fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)
        self.assertEqual([r[:4] for r in result], [r[:4] for r in self.rows])
        self.assertEqual(result[:2], self.rows[:2])
        self.assertEqual(result[-2:], self.rows[-2:])
        self.assertAlmostEqual(result[5][4], 99.2)
        self.assertAlmostEqual(result[5][5], 79.2)
        self.assertEqual(result[5][6], 'lidar-return-guided-estimate')
        self.assertEqual(report['bridgeSourceId'], 'deck')
        self.assertFalse(report['roadSurfaceVerified'])

    def test_rejects_lidar_matching_a_non_deck_baseline(self):
        self.rows[9][6] = 'ground-guided-estimate'
        with self.assertRaisesRegex(ValueError, 'lacks an independent baseline deck profile'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)

    def hrdem_observations(self):
        samples = [["obs", s, offset, -123., 49., 51., 100. - .02 * s]
                   for s in range(60, 101, 4) for offset in (-1, 0, 1)]
        return {"structures": [dict(id="obs", sourceIds=["deck"], structureId="mapped-deck", structure="Bridge",
                                    startChainage=60, endChainage=100, requestStart=0, requestEnd=len(samples))],
                "canonicalLengthMetres": 160,
                "observations": samples}

    def fit_with_hrdem(self, observations):
        return fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns,
                                  hrdem_observations=observations, lidar_window_sha256=LIDAR_HASH)

    def test_uses_dense_independent_dsm_to_resolve_a_biased_baseline(self):
        observations = self.hrdem_observations()
        self.rows[8][4] -= 1.
        self.rows[8][5] -= 1.
        with self.assertRaisesRegex(ValueError, 'differs from the independent deck candidate'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)
        result, report = self.fit_with_hrdem(observations)
        self.assertAlmostEqual(result[8][4], 100. - .02 * 64)
        self.assertAlmostEqual(result[8][4] - result[8][5], 20.)
        self.assertLess(report["independentDeckReference"]["maximumDifferenceMetres"], .01)
        reference = report['independentDeckReference']
        self.assertEqual(reference['structureId'], 'mapped-deck')
        self.assertEqual(reference['observationGroupId'], 'obs')
        self.assertEqual(reference['mappedBridgeMetres'], [60, 100])
        self.assertEqual(reference['lidarWindowManifestSha256'], LIDAR_HASH)
        self.assertEqual(reference['lidarObservationIntervalMetres'], [0, 160])
        self.assertLess(reference['maximumFittedProfileDifferenceMetres'], .01)
        self.assertFalse(report["roadSurfaceVerified"])

    def test_rejects_wrong_span_missing_dsm_and_disagreement(self):
        obs = self.hrdem_observations()
        obs["structures"][0]["structureId"] = "different-deck"
        with self.assertRaisesRegex(ValueError, "does not match the mapped deck"):
            self.fit_with_hrdem(obs)
        obs = self.hrdem_observations()
        obs["observations"][4][6] = None
        with self.assertRaisesRegex(ValueError, "missing or unordered"):
            self.fit_with_hrdem(obs)
        obs = self.hrdem_observations()
        obs["observations"][4], obs["observations"][7] = obs["observations"][7], obs["observations"][4]
        with self.assertRaisesRegex(ValueError, "unordered 1 m structure observation addresses"):
            self.fit_with_hrdem(obs)
        obs = self.hrdem_observations()
        obs["observations"] = obs["observations"][:-3]
        obs["structures"][0]["requestEnd"] -= 3
        with self.assertRaisesRegex(ValueError, "missing or unordered"):
            self.fit_with_hrdem(obs)
        obs = self.hrdem_observations()
        for row in obs["observations"]:
            row[6] += 1
        with self.assertRaisesRegex(ValueError, 'differs from the independent deck candidate'):
            self.fit_with_hrdem(obs)

    def test_rejects_a_mixed_deck_layer_and_a_covered_road(self):
        altered = self.returns.copy()
        deck = (60 <= altered[:, 0]) & (altered[:, 0] < 100)
        altered[deck & (np.arange(len(altered)) % 2 == 0), 2] += 1
        with self.assertRaisesRegex(ValueError, 'Ambiguous LiDAR height layer'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), altered)
        self.sections[1]['structure'] = 'Tunnel'
        with self.assertRaisesRegex(ValueError, 'exactly one exposed mapped bridge'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)

    def test_requires_one_contiguous_bridge_with_consistent_source_ownership(self):
        west, deck, east = self.sections
        for invalid in (
            (dict(deck, endChainage=80), dict(deck, startChainage=80, structureId='other')),
            (dict(deck, endChainage=72), dict(deck, startChainage=72, endChainage=88, sourceId='other'),
             dict(deck, startChainage=88)),
            (dict(deck, endChainage=79), dict(deck, startChainage=80)),
            (dict(deck, endChainage=81), dict(deck, startChainage=80)),
            (dict(deck, startChainage=80), dict(deck, endChainage=80)),
        ):
            with self.subTest(spans=invalid), self.assertRaisesRegex(ValueError, 'ordered, contiguous mapped bridge'):
                fit_bridge_profile(self.rows, [west, *invalid, east], (0, 160), self.returns)
        _, report = fit_bridge_profile(self.rows, [west, dict(deck, endChainage=80),
                                                   dict(deck, startChainage=80), east], (0, 160), self.returns)
        self.assertEqual(report['mappedBridgeMetres'], [60, 100])

    def test_multi_source_deck_requires_exact_archived_group_for_fit_and_packaging(self):
        west, deck, east = self.sections
        # A grade tile can split one NRN source span without creating another source ID.
        bridge = [dict(deck, endChainage=72), dict(deck, startChainage=72, endChainage=80),
                  dict(deck, startChainage=80, sourceId='deck-east')]
        self.sections = [west, *bridge, east]
        with self.assertRaisesRegex(ValueError, 'pinned 1 m deck reference'):
            fit_bridge_profile(self.rows, self.sections, (0, 160), self.returns)

        for wrong_ids in (['deck'], ['deck-east', 'deck'], ['deck', 'unrelated']):
            obs = self.hrdem_observations()
            obs['structures'][0]['sourceIds'] = wrong_ids
            with self.subTest(source_ids=wrong_ids), self.assertRaisesRegex(ValueError, 'ordered source IDs'):
                self.fit_with_hrdem(obs)

        obs = self.hrdem_observations()
        source_ids = ['deck', 'deck-east']
        obs['structures'][0]['sourceIds'] = source_ids
        _, fit = self.fit_with_hrdem(obs)
        ref = fit['independentDeckReference']
        self.assertEqual(fit['bridgeSourceIds'], source_ids)
        self.assertEqual(ref['bridgeSourceIds'], source_ids)
        self.assertNotIn('bridgeSourceId', fit)
        self.assertNotIn('bridgeSourceId', ref)
        fit.update(windowManifestSha256=LIDAR_HASH, structureContactScan=dict(status=STRUCTURE_CONTACT_SCAN,
                   sha256='2' * 64, pointContactsInWindow=0, overlapSpansInWindow=0))
        route_hash = '9' * 64
        with patch('lidar_bridge_profile.read_hrdem_deck_observations', return_value=obs) as read_observations:
            require_bound_hrdem_deck(fit, bridge, route_hash=route_hash)
            read_observations.assert_called_once_with(route_hash)
            with self.assertRaisesRegex(ValueError, 'archived bridge group'):
                require_bound_hrdem_deck(dict(fit, independentDeckReference=dict(ref, observationGroupId='other')),
                                         bridge, route_hash=route_hash)
        with self.assertRaisesRegex(ValueError, 'bound to this mapped bridge'):
            require_bound_hrdem_deck(dict(fit, bridgeSourceIds=list(reversed(source_ids))), bridge, route_hash=route_hash)

    def test_rejects_unowned_duplicated_overlapping_and_out_of_span_requests(self):
        obs = self.hrdem_observations()
        obs['observations'][0][0] = 'mapped-deck'  # archive keys are generated group IDs
        with self.assertRaisesRegex(ValueError, 'structure observation addresses'):
            self.fit_with_hrdem(obs)
        obs = self.hrdem_observations()
        obs['observations'].append(['obs', 147, 0, -123., 49., 51., 99.])
        obs['structures'][0]['requestEnd'] += 1
        with self.assertRaisesRegex(ValueError, 'structure observation addresses'):
            self.fit_with_hrdem(obs)
        for new_id, source_id, pattern in [('obs', 'other', 'ownership'), ('other', 'deck', 'ownership'),
                                            ('other', 'other', 'observation slices')]:
            with self.subTest(group=new_id, source=source_id):
                obs = self.hrdem_observations()
                extra = dict(obs['structures'][0], id=new_id, sourceIds=[source_id], startChainage=110, endChainage=130)
                obs['structures'].append(extra)
                with self.assertRaisesRegex(ValueError, pattern):
                    self.fit_with_hrdem(obs)

    def test_explicit_approach_anchors_do_not_become_deck_samples(self):
        obs = self.hrdem_observations()
        obs['observations'].insert(0, ['obs', 20, 0, -123., 49., 0., 0.])
        obs['structures'][0]['requestEnd'] += 1
        _, report = self.fit_with_hrdem(obs)
        self.assertEqual(report['independentDeckReference']['centreObservations'], 11)

    def test_rejects_stale_deck_reference_in_a_packaging_input(self):
        _, fit = self.fit_with_hrdem(self.hrdem_observations())
        fit.update(windowManifestSha256=LIDAR_HASH, structureContactScan=dict(status=STRUCTURE_CONTACT_SCAN,
                   sha256='2' * 64, pointContactsInWindow=0, overlapSpansInWindow=0))
        require_bound_hrdem_deck(fit, self.sections[1:2])
        for edit in (dict(windowManifestSha256='3' * 64), dict(observationIntervalMetres=[1, 160]),
                     dict(structureContactScan={}), dict(bridgeStructureId='other')):
            with self.subTest(edit=edit), self.assertRaisesRegex(ValueError, 'bound to this mapped bridge'):
                require_bound_hrdem_deck(dict(fit, **edit), self.sections[1:2])

    def test_rejects_a_mismatch_between_lidar_bin_centres(self):
        obs = self.hrdem_observations()
        # The spike is 0.6 m at one source knot but only 0.3 m at adjacent bin centres.
        obs['observations'][4][6] += .6
        with self.assertRaisesRegex(ValueError, 'fitted deck profile differs'):
            self.fit_with_hrdem(obs)

    def test_plain_bridge_compiler_rejects_incomplete_structure_scan(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            build = root / 'build'
            first = build / 'first-release'
            (first / 'estimated-grade').mkdir(parents=True)
            (first / 'terrain').mkdir()
            base = dict(schemaVersion=1, productionReady=False, candidateContentSha256='3' * 64)
            release = encode(dict(base, kind='offline-first-release-source-manifest', approach=dict(sha256='4' * 64),
                                  sourceLengthMetres=160))
            plan = encode(dict(base, kind='offline-mrdem-terrain-plan', approachSha256='4' * 64))
            grade = encode(dict(base, kind='offline-first-release-estimated-road-profile', approachSha256='4' * 64,
                                roadSurfaceVerified=False, releaseManifestSha256=sha(release), sourceLengthMetres=160,
                                groundLedgerSha256='5' * 64, verticalTransformation={}))
            terrain = encode(dict(base, kind='offline-first-release-terrain-manifest', approachSha256='4' * 64,
                                  planSha256=sha(plan), sourceLedgerSha256='5' * 64, verticalTransformation={}))
            for path, raw in [('manifest.json', release), ('estimated-grade/manifest.json', grade),
                              ('terrain/manifest.json', terrain), ('terrain-plan.json', plan)]:
                (first / path).write_bytes(raw)
            for status in ['not-scanned-at-provincial-level', 'offline-point-contacts']:
                with self.subTest(scan=status), patch('compile_calgary_road_window.release_crossings',
                                                       return_value=([], {'status': status})), patch(
                        'compile_calgary_road_window.read_bridge_window', return_value=((0, 160), self.returns, {})):
                    with self.assertRaisesRegex(ValueError, 'complete provincial structure contact scan'):
                        compile_window(build, root / 'out', root / 'cache', 0, 80, 160,
                                       lidar_bridge_window=(str(root / 'returns'), LIDAR_HASH))
