"""Step 5: what the road is like, every 50 m from km 943: divided or not, lanes, speed, class, structure, province, distance to the other carriageway."""
from __future__ import annotations

import numpy as np

from .carriageways import MAIN_ROADS
from .common import runs


def _divided(s, pair, moved, one_way):
    """Stretches of divided road; a stretch under 1.5 km goes to its neighbours, shortest first."""
    v = pair | moved | one_way
    while True:
        r = runs(v)
        short = [(b - a, i) for i, (a, b, _) in enumerate(r) if (b - a) * .05 < 1.5]
        if not short or len(r) < 2:
            break
        a, b, was = r[min(short)[1]]
        v = v.copy()
        v[a:b] = not was
    return [(s[a], s[min(b, len(s) - 1)], bool(d)) for a, b, d in r]


def road_attributes(line, s, right, left, ways, spans, offsets, moved_answers):
    n = len(s)
    lanes, speed, one = np.zeros(n, int), np.zeros(n, int), np.zeros(n, bool)
    rc, province, structure, network_lanes = np.full(n, '', object), np.full(n, '', object), np.full(n, 'road', object), np.zeros(n, int)
    for w in ways:
        a, b = np.searchsorted(s, [w['a'], w['b']])
        lanes[a:b], speed[a:b], rc[a:b], one[a:b] = w['lanes'] or 0, w['sl'] or 0, w['rc'], w['tr'] == 'forward'
    moved = np.zeros(n, bool)
    for x in spans:
        moved |= (s >= x['fromM']) & (s <= x['toM'])
    divided = _divided(s, np.isfinite(right) | np.isfinite(left), moved, one)
    # On the moved line the ways of the other carriageway are replaced by those of its own.
    lanes[moved], speed[moved], rc[moved] = 2, 0, ''
    for d in moved_answers:
        ch, edges = np.array(d['ch']), d['edges']
        index = np.array([m.get('edge_index', -1) if m.get('type') != 'unmatched' and m.get('distance_from_trace_point', 99) < 25 else -1 for m in d['matched_points']])
        for k, e in enumerate(edges):
            at = np.flatnonzero(index == k)
            if not len(at) or e.get('road_class') not in MAIN_ROADS:
                continue
            a, b = np.searchsorted(s, [ch[at[0]] - 35, ch[at[-1]] + 35])
            m = np.zeros(n, bool)
            m[a:b] = True
            m &= moved
            limit = e.get('speed_limit')
            lanes[m], rc[m], speed[m] = e.get('lane_count') or 2, e.get('road_class'), limit if isinstance(limit, (int, float)) else 0
    for x in line.sections:
        a, b = np.searchsorted(s, [x['startChainage'], x['endChainage']])
        network_lanes[a:b], province[a:b] = x.get('sourceLaneCount') or 0, x['province']
        if x['structure'] in ('Bridge', 'Tunnel', 'Snowshed'):
            structure[max(0, a - 1):b] = x['structure'].lower()
    off = np.interp(s, *offsets, left=0, right=0)
    div = np.zeros(n, bool)
    for a, b, d in divided:
        div[(s >= a) & (s < b)] = d
    return dict(s=s, lanes=lanes, speed=speed, rc=rc.astype(str), province=province.astype(str), networkLanes=network_lanes, structure=structure.astype(str),
                separation=np.where(moved & (off > 4), off, left), divided=div), divided
