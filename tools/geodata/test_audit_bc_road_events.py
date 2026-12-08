import unittest

from shapely.geometry import LineString, Point

from audit_bc_road_events import audit, events, station_evidence
from structure_requests import candidate


class BCRoadEventTests(unittest.TestCase):
    def test_pinned_cypress_window_matches_eastbound_inventory_without_promoting_it(self):
        route, digest = candidate('ottawa-v2')
        report = audit(route, digest, 7776, 8280)
        stations = report['stations']
        self.assertEqual({(s['profile']['anchorId'], s['surface']['objectId']) for s in stations},
                         {(3342198, 28647718), (3342201, 28647719)})
        self.assertTrue(all(s['status'] == 'inventory-match' and s['profile']['laneCount'] == 2
                            and s['surface']['material'] == 'Hot Mix' for s in stations))
        self.assertEqual(report['excludedWestboundSurfaceObjectIds'], [28647589])
        for flag in ('roadSurfaceVerified', 'collisionReady', 'productionReady'):
            self.assertIs(report[flag], False)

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
