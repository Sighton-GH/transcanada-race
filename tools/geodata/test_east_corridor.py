"""The surveys beyond Banff follow from the inputs kept in the repository, and a change in either is noticed."""
import hashlib
from pathlib import Path
import re
import unittest
from unittest import mock

import numpy as np

import build_east_corridor as build
from east_corridor import common, places, surveys


class EastCorridor(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with mock.patch('urllib.request.urlopen', side_effect=AssertionError('the network was asked')):
            cls.files, cls.entries = build.survey()

    def test_everything_committed_is_what_the_data_says(self):
        self.assertEqual(len(self.files), 81)       # 40 surveys, 40 stages, the eastbound line
        self.assertEqual(build.differences(self.files), [])
        self.assertEqual(build.legs.leg_differences(self.entries), [])

    def test_another_speed_limit_or_place_is_noticed(self):
        name = 'tools/corridor/hwy1-dryden-ignace.json'
        self.assertEqual(build.differences({name: self.files[name].replace(b'"kmh": 90', b'"kmh": 80')}), [name])
        entry = {**self.entries[3], 'places': self.entries[3]['places'][1:]}
        self.assertEqual(build.legs.leg_differences([entry]), [f"{build.legs.LIST}: {entry['id']}.places"])

    def test_the_kept_answers_are_the_recorded_ones(self):
        text = (common.ROOT / 'docs/DATA-PROVENANCE.md').read_text(encoding='utf-8')
        for path in (common.Answers.FILE, places.FILE, common.ROOT / common.CANDIDATE, common.ROOT / common.NETWORK):
            recorded = re.search(re.escape(Path(path).name) + r'` \|[^|]*\| `([0-9a-f]{64})`', text)
            self.assertIsNotNone(recorded, path)
            self.assertEqual(hashlib.sha256(Path(path).read_bytes()).hexdigest(), recorded[1])

    def test_a_missing_answer_is_never_guessed(self):
        with self.assertRaises(SystemExit):
            common.Answers().get('line/1', 'trace_attributes', lambda: self.fail('asked without --fetch'))

    def test_short_runs_go_to_the_longer_neighbour(self):
        self.assertEqual(surveys.fold(np.array([1] * 9 + [2] * 2 + [3] * 5), 4).tolist(), [1] * 11 + [3] * 5)

    def test_polylines_survive_the_service_format(self):
        line = [(-115.570001, 51.178412), (-115.569, 51.18), (-63.7, 46.25)]
        np.testing.assert_allclose(common.decode(common.encode(line)), line, atol=1e-6)


if __name__ == '__main__':
    unittest.main()
