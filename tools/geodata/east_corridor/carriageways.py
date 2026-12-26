"""Steps 1 to 4: the map's ways along the planned line, the other carriageway, and the eastbound line."""
from __future__ import annotations

import math

import numpy as np

from .common import M_LAT, M_LON, RAD, TAGS, decode, encode, network_segments

STEP_M = 50.
#: Stretches where the planned line runs on the westbound carriageway for part of the way (looked up by hand from step 2).
MOVED = [(2105500, 2309500), (2374500, 2405800), (2403500, 2556500), (4666000, 4738500), (4774000, 4844000), (4865000, 4897500),
         (4941000, 4956000), (4966500, 4978200), (4981500, 4990500), (5000500, 5011500), (5018000, 5069000)]
#: The same stretches as they are asked for once the line is moved.
RETRACED = [(2105500, 2309500), (2374500, 2556500), (4666000, 4738500), (4774000, 4844000), (4865000, 4897500), (4941000, 5069000)]
#: Holes in the national source's eastbound carriageway, km: the offset there comes from the map's eastbound road.
HOLES = [(2135.4, 2136.5), (2302.9, 2304.3), (2374.9, 2375.8), (2402.9, 2404.2), (2409.8, 2411.4), (2474.2, 2487.0), (2507.2, 2515.3), (2519.8, 2526.0),
         (2552.0, 2556.0), (4687.6, 4689.4), (4704.0, 4712.0), (4668.5, 4670.2), (4727.9, 4734.2), (4808.7, 4810.8), (4955.0, 4956.5), (5024.9, 5026.8)]
#: In the Whiteshell the carriageways part by more than an offset can say: the map's own eastbound line is taken.
WHITESHELL = (2506800., 2526600.)
MAIN_ROADS = ('motorway', 'trunk', 'primary')


def map_ways(line, answers):
    """Step 1. OpenStreetMap ways along the planned line: [{a, b, sl, rc, lanes, tr, st}] by candidate chainage."""
    q = []
    p = line.points.tolist()
    for a, b in zip(p, p[1:]):
        if b[2] < 940000:
            continue
        n = max(1, math.ceil((b[2] - a[2]) / 90))
        q += [[a[i] + (b[i] - a[i]) * k / n for i in range(3)] for k in range(n)]
    q.append(p[-1])
    out, i = [], 0
    while i < len(q) - 1:
        j = i
        while j < len(q) - 1 and q[j][2] - q[i][2] < 60000:
            j += 1
        part = q[i:j + 1]
        answer = answers.get(f'line/{int(q[i][2])}', 'trace_attributes', lambda: {
            'encoded_polyline': encode([x[:2] for x in part]), 'costing': 'auto', 'shape_match': 'map_snap',
            'trace_options': {'search_radius': 45, 'gps_accuracy': 12, 'breakage_distance': 3000}, 'filters': {'attributes': TAGS, 'action': 'include'},
            'costing_options': {'auto': {'ignore_closures': True, 'ignore_construction': True, 'ignore_oneways': False}}}, {'ch': [round(x[2], 1) for x in part]})
        edges, admins, last = answer.get('edges', []), answer.get('admins', []), None
        for m, point in zip(answer['ch'], answer.get('matched_points', [])):
            e = point.get('edge_index')
            if e is None or e >= len(edges):
                continue
            if last == e:
                out[-1]['b'] = m
                continue
            edge, last = edges[e], e
            at = edge.get('end_node', {}).get('admin_index')
            out.append(dict(a=m, b=m, sl=edge.get('speed_limit'), rc=edge.get('road_class'), lanes=edge.get('lane_count'), tr=edge.get('traversability'),
                            st=admins[at].get('state_code') if admins and at is not None else None))
        i = j
    for x, y in zip(out, out[1:]):
        x['b'] = y['a']
    return out


def _crossings(x0, y0, dx, dy, px, py, rx, ry):
    """Where the line across the road at each point p (unit vector r to the right) meets each piece: metres to the right, and place on the piece."""
    den = rx[:, None] * dy - ry[:, None] * dx
    with np.errstate(all='ignore'):
        d = ((x0 - px[:, None]) * dy - (y0 - py[:, None]) * dx) / den
        u = ((x0 - px[:, None]) * ry[:, None] - (y0 - py[:, None]) * rx[:, None]) / den
    return d, u, den


def other_carriageway(line):
    """Step 2. Every 50 m: distance to the nearest parallel piece of the national source on the right and on the left (6 to 160 m)."""
    s = np.arange(943000, line.m[-1], STEP_M)
    lon, lat = line.at(s)
    seg = network_segments()
    mid = (seg[:, 0] + seg[:, 2]) / 2
    order = np.argsort(mid)
    seg, mid = seg[order], mid[order]
    right, left, pad = np.full(len(s), np.nan), np.full(len(s), np.nan), .03
    for i0 in range(0, len(s), 400):
        i = np.arange(i0, min(len(s), i0 + 400))
        la, lo = lat[i].mean(), lon[i].mean()
        kx, ky = M_LON * np.cos(la * RAD), M_LAT
        q = seg[np.searchsorted(mid, lon[i].min() - pad):np.searchsorted(mid, lon[i].max() + pad)]
        q = q[(np.minimum(q[:, 1], q[:, 3]) < lat[i].max() + pad) & (np.maximum(q[:, 1], q[:, 3]) > lat[i].min() - pad)]
        if not len(q):
            continue
        x0, y0, x1, y1 = (q[:, 0] - lo) * kx, (q[:, 1] - la) * ky, (q[:, 2] - lo) * kx, (q[:, 3] - la) * ky
        dx, dy = x1 - x0, y1 - y0
        ln = np.hypot(dx, dy)
        ok = ln > 1
        x0, y0, dx, dy, ln = x0[ok], y0[ok], dx[ok], dy[ok], ln[ok]
        j0, j1 = np.maximum(i - 1, 0), np.minimum(i + 1, len(s) - 1)
        hx, hy = (lon[j1] - lon[j0]) * kx, (lat[j1] - lat[j0]) * ky
        h = np.hypot(hx, hy)
        hx, hy = hx / h, hy / h
        d, u, den = _crossings(x0, y0, dx, dy, (lon[i] - lo) * kx, (lat[i] - la) * ky, hy, -hx)
        parallel = np.abs((dx * hx[:, None] + dy * hy[:, None]) / ln) > np.cos(25 * RAD)
        d = np.where(parallel & (u >= -1e-6) & (u <= 1 + 1e-6) & (np.abs(den) > 1e-9), d, np.nan)
        right[i] = np.nanmin(np.where((d > 6) & (d < 160), d, np.inf), 1, initial=np.inf)
        left[i] = np.nanmin(np.where((d < -6) & (d > -160), -d, np.inf), 1, initial=np.inf)
    right[np.isinf(right)] = left[np.isinf(left)] = np.nan
    return s, right, left


def already_eastbound(s, ways, answers):
    """Where the planned line lies within 12 m of a main road that the map drives eastbound."""
    d = sorted((m, p.get('distance_from_trace_point', 99) if p.get('type') != 'unmatched' else 99, p.get('edge_index', -1))
               for key, a in answers.kept.items() if key.startswith('line/') for m, p in zip(a['ch'], a['matched_points']))
    d, good = np.array(d), np.zeros(len(s), bool)
    for w in ways:
        a, b = np.searchsorted(s, [w['a'], w['b']])
        good[a:b] = w['rc'] in MAIN_ROADS
    return (np.interp(s, d[:, 0], d[:, 1]) < 12) & good


def _smooth(v, w):
    k = np.hanning(w + 2)[1:-1]
    k /= k.sum()
    return np.convolve(np.pad(v, w // 2, mode='edge'), k, 'valid')[:len(v)]


def offsets_to_eastbound(line, s50, eastbound):
    """Step 3. Table (chainage, metres to the right) that puts the planned line on the national source's eastbound carriageway."""
    seg = network_segments(('mb', 'on', 'qc', 'ab', 'sk'))
    lo_x, hi_x = np.minimum(seg[:, 0], seg[:, 2]), np.maximum(seg[:, 0], seg[:, 2])
    lo_y, hi_y = np.minimum(seg[:, 1], seg[:, 3]), np.maximum(seg[:, 1], seg[:, 3])
    tables, pad = [], .02
    for a, b in MOVED:
        s = np.arange(a, b, 25.)
        lon, lat = line.at(s)
        r = np.full(len(s), np.nan)
        for i0 in range(0, len(s), 300):
            i = np.arange(i0, min(len(s), i0 + 300))
            la, lo = lat[i].mean(), lon[i].mean()
            kx, ky = M_LON * np.cos(la * RAD), M_LAT
            q = seg[(lo_x < lon[i].max() + pad) & (hi_x > lon[i].min() - pad) & (lo_y < lat[i].max() + pad) & (hi_y > lat[i].min() - pad)]
            x0, y0, dx, dy = (q[:, 0] - lo) * kx, (q[:, 1] - la) * ky, (q[:, 2] - q[:, 0]) * kx, (q[:, 3] - q[:, 1]) * ky
            ln = np.hypot(dx, dy)
            k = ln > 1
            x0, y0, dx, dy, ln = x0[k], y0[k], dx[k], dy[k], ln[k]
            (px, py), (ax, ay), (bx, by) = [((x - lo) * kx, (y - la) * ky) for x, y in (line.at(s[i]), line.at(s[i] - 60), line.at(s[i] + 60))]
            hx, hy = bx - ax, by - ay
            h = np.hypot(hx, hy)
            hx, hy = hx / h, hy / h
            d, u, _ = _crossings(x0, y0, dx, dy, px, py, hy, -hx)
            ok = (np.abs((dx * hx[:, None] + dy * hy[:, None]) / ln) > np.cos(25 * RAD)) & (u >= -1e-6) & (u <= 1 + 1e-6) & (d > 2.5) & (d < 330)
            r[i] = np.nanmin(np.where(ok, d, np.inf), 1, initial=np.inf)
        r[np.isinf(r)] = np.nan
        on = np.interp(s, s50, eastbound.astype(float)) > .5
        with np.errstate(all='ignore'):
            v = np.where(on, np.where(r < 14, r, 0), r)         # on the eastbound road: only a small residual
        v = np.where(on & np.isnan(v), 0, v)
        near = [v[max(0, i - 6):i + 7] for i in range(len(v))]   # against ramps and links of cross roads
        median = np.array([np.nanmedian(w) if np.isfinite(w).any() else np.nan for w in near])
        v[np.isfinite(v) & np.isfinite(median) & (np.abs(v - median) > 12)] = np.nan
        k = np.isfinite(v)
        tables.append((s, _smooth(np.interp(s, s[k], v[k]), 13)))
    return np.concatenate([t[0] for t in tables]), np.concatenate([t[1] for t in tables])


def _route_request(line, offsets, a, b):
    """Asks for the drive from a to b, both on the moved line and in its direction."""
    lon, lat = line.moved(np.array([a - 150, a, b, b + 150]), offsets)
    heading = lambda i, j: round(float(np.degrees(np.arctan2((lon[j] - lon[i]) * np.cos(lat[i] * RAD), lat[j] - lat[i])) % 360))
    return {'locations': [{'lon': lon[1], 'lat': lat[1], 'heading': heading(0, 1), 'heading_tolerance': 35, 'radius': 15},
                          {'lon': lon[2], 'lat': lat[2], 'heading': heading(2, 3), 'heading_tolerance': 35, 'radius': 15}], 'costing': 'auto'}


def fill_holes(line, offsets, answers):
    """Holes of the national source take their offset from the map's eastbound road. Returns the table and where the map was used."""
    ts, tv = offsets[0].copy(), offsets[1].copy()
    from_map = np.zeros(len(ts), int)
    for a, b in HOLES:
        a, b = a * 1000, b * 1000
        answer = answers.get(f'hole/{int(a)}', 'route', lambda: {**_route_request(line, offsets, a, b),
                             'costing_options': {'auto': {'ignore_closures': True, 'ignore_construction': True, 'use_highways': 1}}})
        if 'trip' not in answer:
            continue
        shape, length = np.array(decode(answer['trip']['legs'][0]['shape'])), answer['trip']['summary']['length'] * 1000
        i = np.flatnonzero((ts >= a) & (ts <= b))
        s = ts[i]
        lon, lat = line.at(s)
        la, lo = lat.mean(), lon.mean()
        kx, ky = M_LON * np.cos(la * RAD), M_LAT
        sx, sy = (shape[:, 0] - lo) * kx, (shape[:, 1] - la) * ky
        (lon1, lat1), (lon0, lat0) = line.at(s + 60), line.at(s - 60)
        hx, hy = (lon1 - lon0) * kx, (lat1 - lat0) * ky
        h = np.hypot(hx, hy)
        d, u, _ = _crossings(sx[:-1], sy[:-1], np.diff(sx), np.diff(sy), (lon - lo) * kx, (lat - la) * ky, hy / h, -hx / h)
        with np.errstate(all='ignore'):
            d = np.where((u >= -1e-6) & (u <= 1 + 1e-6) & (np.abs(d) < 700), d, np.nan)
        v = d[np.arange(len(s)), np.nanargmin(np.where(np.isnan(d), 1e9, np.abs(d)), 1)]
        k = np.isfinite(v)
        if length > 1.06 * (b - a) or k.mean() < .9:       # a detour, or a drive that is not beside the line
            continue
        v, w = np.interp(s, s[k], v[k]), np.clip(np.minimum(s - a, b - s) / 200, 0, 1)
        w = w * w * (3 - 2 * w)
        tv[i], from_map[i] = tv[i] * (1 - w) + v * w, 1
    for part in np.split(np.arange(len(ts)), np.flatnonzero(np.diff(ts) > 30) + 1):
        tv[part] = np.where(from_map[part] == 1, _smooth(tv[part], 9), tv[part])
    return (ts, tv), from_map


def _great_circle(coords):
    """Metres along lon, lat points."""
    out = [0.0]
    for a, b in zip(coords, coords[1:]):
        x1, y1, x2, y2 = map(math.radians, (a[0], a[1], b[0], b[1]))
        h = math.sin((y2 - y1) / 2) ** 2 + math.cos(y1) * math.cos(y2) * math.sin((x2 - x1) / 2) ** 2
        out.append(out[-1] + 2 * 6371008.8 * math.asin(math.sqrt(h)))
    return out


def eastbound_spans(line, offsets, from_map, answers):
    """Step 4. The stretches of the eastbound line, as assets/geodata/national-eastbound-line-v1.json.gz holds them."""
    ts, tv = offsets
    a, b = WHITESHELL
    answer = answers.get('whiteshell', 'route', lambda: _route_request(line, offsets, a, b))
    shape = np.array(decode(answer['trip']['legs'][0]['shape']))
    c = np.array(_great_circle([list(p) for p in shape]))
    groups = []
    for i in np.flatnonzero(tv > .4):
        if groups and ts[i] - ts[groups[-1][1]] < 400 and np.diff(ts[groups[-1][1]:i + 1]).max() < 30:
            groups[-1][1] = i
        else:
            groups.append([i, i])
    row = lambda lon, lat, m: [round(float(lon), 7), round(float(lat), 7), round(float(m), 2)]
    out = []
    for i, j in groups:
        i = i - 4 if i >= 4 and ts[i] - ts[i - 4] < 101 else i
        j = j + 4 if j + 4 < len(ts) and ts[j + 4] - ts[j] < 101 else j
        s, v = ts[i:j + 1], tv[i:j + 1]
        if s[-1] - s[0] < 300 or v.max() < 9:
            continue
        lon, lat = line.moved(s, offsets)
        span = dict(fromM=float(s[0]), toM=float(s[-1]), source='nrn-other-carriageway' + ('+osm-fill' if from_map[i:j + 1].any() else ''),
                    maxOffsetM=round(float(v.max()), 1), points=[row(x, y, m) for x, y, m in zip(lon, lat, s)])
        if span['fromM'] < a and span['toM'] > b:
            m, own = a + (b - a) * c / c[-1], []
            for k in range(len(shape) - 1):
                n = max(1, int(np.ceil((c[k + 1] - c[k]) / 25)))
                own += [row(shape[k, 0] + (shape[k + 1, 0] - shape[k, 0]) * q / n, shape[k, 1] + (shape[k + 1, 1] - shape[k, 1]) * q / n,
                            m[k] + (m[k + 1] - m[k]) * q / n) for q in range(n)]
            span['points'] = [x for x in span['points'] if x[2] < a - 20] + own + [x for x in span['points'] if x[2] > b + 20]
            span['source'], span['osmM'] = 'nrn-other-carriageway+osm-fill', [a, b]
        out.append(span)
    return out


def ways_on_moved_line(line, offsets, answers):
    """The map's ways along the moved line: what step 1 read there belongs to the westbound carriageway."""
    out = []
    for a, b in RETRACED:
        for start in np.arange(a, b, 70000):
            s = np.arange(start, min(b, start + 70000) + 1, 70.)

            def request():
                lon, lat = line.moved(s, offsets)
                return {'encoded_polyline': encode(list(zip(lon, lat))), 'costing': 'auto', 'shape_match': 'map_snap',
                        'trace_options': {'search_radius': 60, 'gps_accuracy': 10, 'breakage_distance': 3000}, 'filters': {'attributes': TAGS, 'action': 'include'},
                        'costing_options': {'auto': {'ignore_closures': True, 'ignore_construction': True}}}
            out.append(answers.get(f'moved/{int(start)}', 'trace_attributes', request, {'ch': s.round(1).tolist()}))
    return out
