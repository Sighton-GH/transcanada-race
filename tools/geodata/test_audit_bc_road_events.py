import unittest

from shapely.geometry import LineString, Point

from audit_bc_road_events import audit, events, station_evidence
from package_refined_overlays import ROOT, encode, sha
from road_inventory_evidence import bind_inventory, read_cypress_inventory
from structure_requests import candidate


class BCRoadEventTests(unittest.TestCase):
    def test_pinned_cypress_window_matches_eastbound_inventory_without_promoting_it(self):
        route, digest = candidate('ottawa-v2')
        report = audit(route, digest, 7776.0, 8280.0)
        stations = report['stations']
        self.assertEqual({(s['profile']['anchorId'], s['surface']['objectId']) for s in stations},
                         {(3342198, 28647718), (3342201, 28647719)})
        self.assertTrue(all(s['status'] == 'inventory-match' and s['profile']['laneCount'] == 2
                            and s['surface']['material'] == 'Hot Mix' for s in stations))
        self.assertEqual(report['excludedWestboundSurfaceObjectIds'], [28647589])
        for flag in ('roadSurfaceVerified', 'collisionReady', 'productionReady'):
            self.assertIs(report[flag], False)

        source, recorded = read_cypress_inventory(digest, route['sourceSections'])
        self.assertEqual((ROOT / source['path']).read_bytes(), encode(report))
        self.assertEqual(source['sha256'], sha(encode(report)))
        self.assertEqual(recorded, stations)

    def test_inventory_uses_full_outgoing_source_id_at_an_exact_join(self):
        sections = [
            {'sourceId': 'nrn:shared:1:0', 'province': 'bc', 'startChainage': 0, 'endChainage': 10},
            {'sourceId': 'nrn:shared:2:0', 'province': 'bc', 'startChainage': 10, 'endChainage': 20},
        ]
        report = {
            'kind': 'offline-bc-road-event-audit', 'schemaVersion': 1, 'sourceCRS': 'EPSG:3005',
            'candidateContentSha256': 'route', 'intervalMetres': [9, 10],
            'productionReady': False, 'collisionReady': False, 'roadSurfaceVerified': False,
            'stations': [
                {'chainageMetres': 9, 'sourceId': sections[0]['sourceId'], 'status': 'unmatched-surface'},
                {'chainageMetres': 10, 'sourceId': sections[1]['sourceId'], 'status': 'inventory-match'},
            ],
        }
        self.assertEqual(bind_inventory(report, 'route', sections), report['stations'])
        with self.assertRaisesRegex(ValueError, 'Wrong canonical road'):
            bind_inventory(dict(report, collisionReady=True), 'route', sections)
        with self.assertRaisesRegex(ValueError, 'Wrong canonical road'):
            bind_inventory(report, 'other-route', sections)
        report['stations'][1]['sourceId'] = sections[0]['sourceId']
        with self.assertRaisesRegex(ValueError, 'does not match its canonical road'):
            bind_inventory(report, 'route', sections)

    def test_wrong_carriageway_or_anchor_cannot_fill_a_pavement_gap(self):
        def event(object_id, anchor, points):
            return {'attributes': {'HIGHWAY_NUMBER': '1', 'OBJECTID': object_id,
                                   'CHRIS_ANCHOR_SECTION_ID': anchor, 'START_EVENT_LOCATION': 0,
                                   'END_EVENT_LOCATION': .1, 'HIGHWAY_PROFILE_ID': 12,
                                   'NUMBER_OF_LANES': 2, 'DIVIDED_HIGHWAY_IND': 'Yes'},
                    'geometry': {'paths': [points]}}

        east = [[0, 0, 0], [100, 0, .1]]
        west = [[100, 10, 0], [0, 10, .1]]
        roads = {'H1': LineString([p[:2] for p in east]), 'H1R': LineString([p[:2] for p in west])}
        profiles, _ = events([event(1, 101, east)], roads)
        surfaces, _ = events([event(2, 101, west), event(3, 102, east)], roads)
        station = station_evidence(Point(50, 0), roads, profiles, surfaces)
        self.assertEqual(station['status'], 'unmatched-surface')
        self.assertIsNone(station['surface'])
        self.assertEqual(station['profile']['anchorId'], 101)
        overlaps, _ = events([event(4, 101, east), event(5, 101, east)], roads)
        station = station_evidence(Point(50, 0), roads, profiles, overlaps)
        self.assertEqual(station['status'], 'ambiguous-surface')
        self.assertIsNone(station['surface'])
