"""Step 7: tools/hwy1/<id>.json (the stage) and tools/corridor/hwy1-<id>.json (its survey) of every section."""
from __future__ import annotations

import gzip
import json

import numpy as np

from .common import BRIDGE, CANDIDATE, EASTBOUND_LINE, ROOT, START_M, read_json, runs

#: Day the map was read; written into every span.
CHECKED = '2026-12-24'
EVIDENCE = 'OpenStreetMap way tags (lanes, oneway, maxspeed) read along the planned line, and NRN road segments (assets/geodata/national-tch-source.geojson.gz)'
LICENCES = ['Road geometry, structures and lane counts: National Road Network, Statistics Canada and provincial partners, Open Government Licence - Canada',
            'Terrain: MRDEM-30, Natural Resources Canada, Open Government Licence - Canada',
            'OpenStreetMap way tags: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)',
            'Place names: Canadian Geographical Names Database, Natural Resources Canada, Open Government Licence - Canada']
#: Half the paved width of one carriageway by its lanes; what lies between two half widths is median.
HALF_WIDTH_M = {2: 10.28, 3: 13.95, 4: 17.62, 5: 21.29}
RANK = {'CITY': 0, 'TOWN': 1, 'VILG': 2, 'HAM': 3, 'MUN1': 3, 'UNP': 4}


def eastbound_file(spans):
    data = dict(schema='tcr-eastbound-line/1', candidate='national-route-candidate-ottawa-v2',
                note='Stretches where the planned line runs on the westbound carriageway. Points are [lon, lat, candidate chainage] on the eastbound carriageway: '
                     'the other NRN carriageway, and OpenStreetMap (ODbL 1.0) where the NRN has a hole.', licences=[LICENCES[0], LICENCES[2]], spans=spans)
    return gzip.compress(json.dumps(data, separators=(',', ':'), ensure_ascii=False).encode(), 9, mtime=0)


def fold(v, shortest):
    """Runs shorter than `shortest` samples take the longer neighbour's value, shortest first."""
    v = v.copy()
    while True:
        r = runs(v)
        s = [(b - a, i) for i, (a, b, _) in enumerate(r) if b - a < shortest]
        if not s or len(r) < 2:
            return v
        for _, i in s[:max(1, len(s) // 3)] if len(s) > 50 else sorted(s)[:1]:
            a, b, _ = r[i]
            before, after = r[i - 1] if i else None, r[i + 1] if i + 1 < len(r) else None
            v[a:b] = (before if after is None or (before is not None and before[1] - before[0] >= after[1] - after[0]) else after)[2]


def cross_section(at):
    """Lanes each way, three-lane road, speed and median width at every sample."""
    s, div, lanes, network = at['s'], at['divided'], at['lanes'], at['networkLanes']
    each_way = np.where(div, np.clip(lanes, 2, 5), 1)
    four = ~div & (network >= 4) & (lanes >= 2)
    for a, b, d in runs(div):
        if d:
            each_way[a:b] = fold(each_way[a:b], 12)
        else:
            four[a:b] = fold(four[a:b].astype(int), 8) > 0
    each_way = np.where(four, 2, each_way)
    three = ~div & ~four & ((lanes == 2) | (network == 3))
    speed = at['speed'].astype(float)
    speed = speed[np.maximum.accumulate(np.where(speed >= 30, np.arange(len(s)), 0))]      # no tag: the value before it
    speed = fold(speed.astype(int), 8)
    base, gap = np.array([HALF_WIDTH_M.get(int(k), HALF_WIDTH_M[2]) for k in each_way]), np.full(len(s), 1.1)
    kernel = np.exp(-.5 * (np.arange(-9, 10) * 50 / 150) ** 2)
    kernel /= kernel.sum()
    for a, b, d in runs(div):
        found = np.isfinite(at['separation'][a:b])
        if not d or found.sum() < 5:
            continue
        w = np.interp(np.arange(b - a), np.flatnonzero(found), at['separation'][a:b][found])
        g = np.array([np.median(w[max(0, i - 5):i + 6]) for i in range(b - a)]) - base[a:b]
        g = np.where(g < 3.2, 1.1, np.clip(g, 4, 70))
        # A span opens from a barrier, and the first one goes on from the barrier of Golden to Banff.
        if a > 0 or s[a] <= START_M:
            g[0] = 1.1
        if b < len(s):
            g[-1] = 1.1
        if s[a] <= START_M:
            g[s[a:b] <= START_M] = 1.1
        slope = .045 * 50
        for i in range(1, b - a):
            g[i] = min(g[i], g[i - 1] + slope)
        for i in range(b - a - 2, -1, -1):
            g[i] = min(g[i], g[i + 1] + slope)
        gap[a:b] = np.maximum(1.1, np.convolve(np.pad(g, 9, mode='edge'), kernel, 'valid'))
    return each_way, three, speed, gap


def structure_profiles():
    """Heights of the two structures whose decks the terrain cannot give."""
    samples = read_json(ROOT / BRIDGE)['samples']
    deck = [(x[0], x[6]) for x in samples][::4] + [(samples[-1][0], samples[-1][6])]
    a, b, low = 4752022., 4753589., -14.5
    x = np.linspace(a - 60, b + 60, 41)
    y = 2.5 + (low - 2.5) * np.sin(np.pi * np.clip((x - a + 60) / (b - a + 120), 0, 1)) ** 1.15
    return {
        'aulac-borden-carleton': [dict(name='Confederation Bridge', heightDatum='CGVD2013', evidence="Deck heights from the project's lidar-backed reconstruction "
                                       '(assets/geodata/confederation-bridge-reconstruction-candidate.json.gz, NRCan 1 m DSM); not a surveyed deck',
                                       points=[[round(m, 2), round(h, 3)] for m, h in deck])],
        'quebec-montreal': [dict(name='Louis-H.-La Fontaine Tunnel', heightDatum='CGVD2013', evidence='Modelled dip under the St. Lawrence (river surface about 5.5 m in '
                                 "MRDEM); the real tunnel's profile is not in open data", points=[[round(float(m), 2), round(float(h), 3)] for m, h in zip(x, y)])]}


def write_surveys(line, at, sections, names):
    """{file: text} of every stage and survey; sections get the mean speed limit their leg entry needs."""
    s, div, out = at['s'], at['divided'], {}
    each_way, three, speed, gap = cross_section(at)
    profiles = structure_profiles()
    known = [p for p in names if p['code'] in RANK]
    known_m, rank = np.array([p['km'] * 1000 for p in known]), np.array([RANK[p['code']] * 1500 for p in known])

    def near(m):
        d = np.abs(known_m - m)
        return known[min(np.argsort(d)[:25], key=lambda i: d[i] + rank[i])]['name']

    key = np.char.add(np.where(div, 'd', 'u'), each_way.astype(str))
    tables = dict(road=runs(key), three=runs(three.astype(int)), speed=runs(speed), structure=runs(at['structure']))
    as_text = lambda data: json.dumps(data, ensure_ascii=False, indent=1)
    for i, x in enumerate(sections):
        a, b, name = x['startM'], x['endM'], x['id']
        ia, ib = np.searchsorted(s, [a, b])
        length = b - a
        own = lambda k: round(float(min(max(s[min(k, len(s) - 1)] - a, 0), length)), 1)
        spans = lambda table: [[max(u, ia), min(v, ib), k] for u, v, k in tables[table] if v > ia and u < ib]
        ends = lambda u, v: (0 if u == ia else own(u), round(length, 1) if v >= ib else own(v))
        roads, extra, limits, structures = [], [], [], []
        for u, v, k in spans('road'):
            start, end = ends(u, v)
            if end <= start:
                continue
            motorway = (at['rc'][u:v] == 'motorway').mean() > .5
            layout = ('freeway' if motorway else 'four-lane-divided') if k[0] == 'd' else 'two-lane' if k[1] == '1' else 'four-lane-undivided'
            median = ('grass' if np.median(gap[u:v]) >= 4 else 'concrete-barrier') if k[0] == 'd' else 'none'
            roads.append(dict(fromM=roads[-1]['toM'] if roads else 0, toM=end, layout=layout, lanesEachWay=int(k[1]), median=median,
                              place='near ' + near(s[(u + v) // 2]), evidence=EVIDENCE, status='modelled', checked=CHECKED))
        roads[-1]['toM'] = round(length, 1)
        for u, v, k in spans('three'):
            if k and 300 <= (v - u) * 50 <= 3500 and own(v) - own(u) >= 250:
                extra.append(dict(fromM=own(u), toM=own(v), totalLanes=3, kind='passing-lane', evidence='OpenStreetMap lanes tag or NRN NBRLANES=3 on one centreline; '
                                  'the side of the extra lane is not always recorded', status='modelled', checked=CHECKED))
        for u, v, k in spans('speed'):
            start, end = ends(u, v)
            if end > start:
                limits.append(dict(fromM=limits[-1]['toM'] if limits else 0, toM=end, kmh=int(k), evidence='OpenStreetMap maxspeed along the line; stretches without a tag '
                                   'take the value before them', status='modelled', checked=CHECKED))
        for u, v, k in spans('structure'):
            if k != 'road' and own(v) - own(u) >= 1:
                structures.append(dict(kind='bridge' if k == 'bridge' else 'tunnel', name=f"{'Bridge' if k == 'bridge' else 'Tunnel'} near {near(s[u])} (name not checked)",
                                       fromM=own(u), toM=own(v), evidence='NRN structure segment', status='modelled', checked=CHECKED))
        two_way = [dict(fromM=c['fromM'], toM=c['toM'], reason='Two-way road') for c in roads if c['median'] == 'none']
        divided = len(two_way) < len(roads)
        gaps = [[own(j), round(float(gap[j]), 2)] for j in range(ia, ib + 1, 2) if j < len(s)] if divided else []
        knot = int(np.argmin(np.abs(line.m - a)))
        survey = f'tools/corridor/hwy1-{name}.json'
        out[survey] = as_text(dict(
            schema='tcr-corridor/1', routeId=f'national-candidate:{name}',
            frame=dict(kind='national-candidate', file=CANDIDATE, eastboundLine=EASTBOUND_LINE, start=dict(lat=float(line.lat[knot]), lon=float(line.lon[knot]),
                       note=f'Knot of the planned line at {a:.1f} m'), startM=a, lengthM=round(length, 1), note='Chainage is metres from the start knot, measured along the planned line.'),
            checked=CHECKED[:7], licences=LICENCES, minLanesEachWay=1, laneTaperM=180, laneSections=[],
            median=dict(kind='concrete-barrier', status='modelled', note='Default where medianGaps gives no wider median.'),
            medianGapsNote="Width between the two carriageways' inside paved edges [chainage, m]: measured distance between the two NRN carriageways less the lanes and shoulders, "
                           'smoothed, at most 70 m.', medianGaps=gaps, waterCrossings=[],
            opposite=dict(status='modelled', note='Westbound carriageway mirrored across the median; not drawn on two-way road.', exclusions=two_way),
            carriageways=roads, auxiliaryLanes=extra, structures=structures, speedLimits=limits))
        stage = dict(schema='tcr-hwy1-stage/1', id=name, order=7 + i, continues=sections[i - 1]['id'] if i else 'golden-banff', title=f"{x['from'][0].upper() + x['from'][1:]} to {x['to']}",
                     place=', '.join(dict.fromkeys(near(m) for m in np.linspace(a + 3000, b - 3000, 7))),
                     candidate=dict(startM=a, endNearM=b, note='Starts on the last knot of the stage before it; both ends are on straight road away from structures.'),
                     corridor=survey, vegetation=f'tools/vegetation/hwy1-{name}.json', eastboundLine=EASTBOUND_LINE, verticalSigmaM=40, surveyedCorridor=True)
        if divided:
            stage['dividedCarriageway'] = dict(note='The stage line already follows the eastbound carriageway; the other direction is mirrored across the median measured in '
                                               'the survey (medianGaps).', mode='on-line', taperM=240)
        if name == 'banff-kananaskis':
            stage['farTerrainM'] = [950, 1250, 1650, 2200, 2900, 3800, 5000]
        if name == 'kananaskis-strathmore':
            stage['clearStructures'] = [dict(fromM=1053300, toM=1053400, reason='The NRN codes this 88 m stretch in Calgary as a tunnel; it is an underpass below a cross street')]
        if name in profiles:
            stage['structureProfiles'] = profiles[name]
        out[f'tools/hwy1/{name}.json'] = as_text(stage)
        x['meanLimitKmh'] = round(sum((c['toM'] - c['fromM']) * c['kmh'] for c in limits) / length)
    return out
