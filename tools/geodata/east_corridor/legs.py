"""Step 8: the entry of every section in tools/legs/highway-1-legs.json, with real places as checkpoints.

It needs the sections' built packages, and is written to the work folder only: the list itself is kept by hand
since, for the names of the roads (HAND)."""
from __future__ import annotations

import re
import unicodedata

import numpy as np

from .common import ROOT, read_json, runs

LIST = 'tools/legs/highway-1-legs.json'
#: What the list says by hand, after the route numbers of the National Road Network.
HAND = ('roadName', 'roadChanges')
PROVINCES = {'ab': 'Alberta', 'sk': 'Saskatchewan', 'mb': 'Manitoba', 'on': 'Ontario', 'qc': 'Quebec', 'nb': 'New Brunswick', 'pe': 'Prince Edward Island'}
RANK = {'CITY': 0, 'TOWN': 1, 'VILG': 2, 'MUN1': 3, 'HAM': 4, 'UNP': 5}
#: The communities that become checkpoints.
PLACES = {
    'banff-kananaskis': 'Canmore|Lac des Arcs|Seebe|Morley', 'kananaskis-strathmore': 'Jumping Pound|Calgary|Chestermere',
    'strathmore-brooks': 'Gleichen|Cluny|Bassano', 'brooks-saskatchewan': 'Suffield|Redcliff|Medicine Hat|Dunmore|Irvine|Walsh',
    'saskatchewan-swift-current': 'Piapot|Tompkins|Gull Lake|Webb', 'swift-current-moose-jaw': 'Waldeck|Herbert|Morse|Ernfold|Chaplin|Mortlach|Caronport',
    'moose-jaw-indian-head': "Belle Plaine|Pense|White City|Balgonie|McLean|Qu'Appelle",
    'indian-head-manitoba': 'Sintaluta|Wolseley|Grenfell|Broadview|Whitewood|Wapella|Moosomin|Fleming',
    'manitoba-brandon': 'Kirkella|Elkhorn|Virden|Oak Lake|Griswold|Alexander', 'brandon-portage': 'Douglas|Sidney|Austin|MacGregor|Bagot',
    'portage-ste-anne': 'Oakville|Elie|Headingley|Winnipeg|Lorette', 'ste-anne-ontario': 'Richer|Prawda|East Braintree|Falcon Lake|West Hawk Lake',
    'ontario-kenora': 'Granite Lake|Clearwater Bay|Keewatin', 'kenora-dryden': 'Longbow Lake|Hawk Lake|Vermilion Bay|Eagle River|Oxdrift|Dryden',
    'dryden-ignace': 'Wabigoon|Dinorwic|Borups Corners|Raleigh|Osaquan', 'ignace-upsala': 'Bonheur|Martin|English River|Upsala',
    'upsala-thunder-bay': 'Savanne|Raith|Shabaqua Corners|Sistonens Corners|Kakabeka Falls',
    'thunder-bay-nipigon': 'Port Arthur|Amethyst Harbour|Pearl|Ouimet|Dorion|Hurkett', 'nipigon-geraldton': 'Orient Bay|Macdiarmid|Beardmore|Jellicoe|Hardrock',
    'geraldton-hearst-west': 'Longlac|Margo Lake', 'pagwa-hearst': 'Palmquist|Carey Lake|Hearst',
    'hearst-kapuskasing': 'Hallebourg|Mattice|Reesor|Opasatika|Harty|Val Rita', 'kapuskasing-cochrane': 'Moonbeam|Fauquier|Strickland|Smooth Rock Falls|Driftwood|Cochrane',
    'cochrane-kirkland-lake': 'Tunis|Porquis Junction|Val Gagné|Matheson|Ramore|Sesekinika',
    'kirkland-lake-temagami': 'Kenogami Lake|Englehart|Earlton|New Liskeard|Latchford|Temagami North', 'temagami-north-bay': 'Marten River|Tilden Lake|Cooks Mills',
    'north-bay-deep-river': 'Corbeil|Rutherglen|Mattawa|Deux Rivières|Bissett Creek|Stonecliffe|Mackey|Rolphton',
    'deep-river-arnprior': 'Chalk River|Petawawa|Pembroke|Cobden|Haley Station|Renfrew', 'arnprior-casselman': 'Antrim|Kanata|Ottawa|Orleans|Vars|Limoges',
    'casselman-quebec': 'Dunvegan|McCrimmon|Pointe-Fortune', 'quebec-montreal': 'Rigaud|Hudson|Vaudreuil-Dorion|Kirkland|Mont-Royal|Montréal-Est',
    'montreal-drummondville': 'Sainte-Julie|Belœil|Sainte-Madeleine|Saint-Hyacinthe|Sainte-Hélène-de-Bagot|Saint-Germain-de-Grantham',
    'drummondville-levis': 'Notre-Dame-du-Bon-Conseil|Sainte-Eulalie|Saint-Louis-de-Blandford|Villeroy|Laurier-Station|Saint-Apollinaire|Charny',
    'levis-la-pocatiere': "Beaumont|Saint-Michel-de-Bellechasse|Saint-Vallier|Berthier-sur-Mer|Montmagny|Cap-Saint-Ignace|L'Islet|Saint-Jean-Port-Joli",
    'la-pocatiere-new-brunswick': 'Saint-Pascal|Saint-André-de-Kamouraska|Rivière-du-Loup|Saint-Antonin|Saint-Honoré-de-Témiscouata|Saint-Louis-du-Ha! Ha!|Cabano|'
                                  'Notre-Dame-du-Lac|Dégelis',
    'new-brunswick-perth-andover': 'Saint-Jacques|Edmundston|Saint-Basile|St. Leonard|Grand Falls Portage|Grand Falls|Aroostook',
    'perth-andover-fredericton': 'Florenceville|Waterville|Woodstock|Meductic|Nackawic|Kings Landing|Mactaquac',
    'fredericton-petitcodiac': 'Oromocto|Burton|Upper Gagetown|Jemseg|Youngs Cove Road|Canaan Rapids|Kinnear Settlement',
    'petitcodiac-aulac': 'River Glade|Magnetic Hill|Moncton|Memramcook|Sackville', 'aulac-borden-carleton': 'Point de Bute|Baie Verte|Port Elgin|Melrose|Bayfield'}
#: Up to which km of the planned line each region reaches.
REGIONS = [(1017, 'Rocky Mountains'), (1118, 'Alberta foothills'), (1409, 'Alberta prairies'), (2064, 'Saskatchewan prairies'), (2551, 'Manitoba prairies'),
           (3205, 'Canadian Shield, Ontario'), (4196, 'Northern Ontario'), (4667, 'Eastern Ontario'), (5264.5, 'Quebec'), (5835, 'New Brunswick'), (9999, 'Prince Edward Island')]
CHAPTERS = {'banff-kananaskis': 'continental-divide', 'kananaskis-strathmore': 'out-of-mountains', 'saskatchewan-swift-current': 'redline', 'manitoba-brandon': 'prairie-pursuit',
            'ontario-kenora': 'canadian-shield', 'thunder-bay-nipigon': 'into-night', 'arnprior-casselman': 'capital-run', 'quebec-montreal': 'autoroute',
            'new-brunswick-perth-andover': 'atlantic-pursuit', 'aulac-borden-carleton': 'final-escape'}
LANDMARKS = [(5830200., 'Confederation Bridge', 'Northumberland Strait', "National Road Network structure segment and the project's lidar bridge reconstruction"),
             (4751700., 'Louis-H.-La Fontaine Tunnel', 'Montreal', 'National Road Network structure segment')]


def _slug(text):
    return re.sub(r'[^a-z0-9]+', '-', unicodedata.normalize('NFKD', text.replace('œ', 'oe')).encode('ascii', 'ignore').decode().lower()).strip('-')


# The finish line lies this far before the end of a section's road; the race's own, the last one, further back.
FINISH = (205., "Set 205 m before the end of the section's own road")
RACE_FINISH = (1418.75, "Set on the straight 1.4 km before the end of the section's own road: nearer the end the road bends twice (radius about 200 m), "
               'where a car at racing speed would have to brake before the line')


def leg_entries(at, sections, names):
    s, province = at['s'], at['province']
    before = [leg for leg in read_json(ROOT / LIST)['legs'] if leg['id'] not in PLACES]
    used = {p['id'] for leg in before for p in leg['places']} | {_slug(leg['to']) for leg in before}
    taken = {p['name'] for leg in before for p in leg['places']} | {leg['to'] for leg in before}
    borders = {float(s[a]): PROVINCES[v] for a, _, v in runs(province)[1:] if v in PROVINCES}
    out = []
    for i, x in enumerate(sections):
        world = f"assets/geodata/hwy1-{x['id']}/world"
        route = read_json(next((ROOT / world).glob('route-' + '[0-9a-f]' * 16 + '.json')))
        p = np.array([[q['lon'], q['lat'], q['chainage']] for q in route['points']])
        length, start, end = p[-1, 2], x['startM'], x['endM']
        before_end, finish_evidence = RACE_FINISH if x is sections[-1] else FINISH
        finish = length - before_end
        point = lambda m: dict(lat=round(float(np.interp(m, p[:, 2], p[:, 1])), 6), lon=round(float(np.interp(m, p[:, 2], p[:, 0])), 6))
        found, picks = [], []
        for q in names:
            if q['code'] not in RANK or not start - 6000 < q['km'] * 1000 < end + 6000:
                continue
            d = ((p[:, 0] - q['lon']) * 111320 * np.cos(np.radians(q['lat']))) ** 2 + ((p[:, 1] - q['lat']) * 111132) ** 2
            j = int(np.argmin(d))
            m, off = p[j, 2], float(np.sqrt(d[j]))
            if off <= 2900 and 2500 <= m <= finish - 3000 and q['name'] not in taken and q['name'] not in (x['to'], x['from']):
                found.append((RANK[q['code']] + off / 2500, m, off, q))

        def add(m, item, apart):
            if any(abs(m - other) < apart for other, _ in picks) or item['id'] in used:
                return
            picks.append((m, item))
            used.add(item['id'])
            taken.add(item['name'])
        for m, name, area, evidence in LANDMARKS:
            if start + 1500 < m < end - 1500:
                add(m - start, dict(id=_slug(name), name=name, area=area, geo=point(m - start), status='checked', evidence=evidence), 3000)
        for m, name in borders.items():
            if start + 1500 < m < end - 4500:
                add(m - start, dict(id='border-' + _slug(name), name=name + ' border', area=name, geo=point(m - start), status='checked',
                                    evidence='Province of the National Road Network segment changes here'), 2500)
        wanted = PLACES[x['id']].split('|')
        for _, m, off, q in sorted((f for f in found if f[3]['name'] in wanted), key=lambda f: (wanted.index(f[3]['name']), f[0])):
            add(m, dict(id=_slug(q['name']), name=q['name'], area=PROVINCES[province[min(len(s) - 1, np.searchsorted(s, start + m))]],
                        geo=dict(lat=round(q['lat'], 6), lon=round(q['lon'], 6)), maxOffsetM=int(min(3000, np.ceil((off + 150) / 100) * 100)), status='checked',
                        evidence='Canadian Geographical Names Database (community position, projected onto the road)'), 4500)
        turn = np.degrees(np.arctan2((p[-1, 0] - p[0, 0]) * np.cos(np.radians(p[0, 1])), p[-1, 1] - p[0, 1]))
        to, came_from = x['to'].removeprefix('the '), x['from'].removeprefix('the ')
        entry = {'id': x['id'], 'title': f'{came_from} to {to}', 'routeId': route['id'], 'world': world, 'servedAt': f"/world/legs/{x['id']}/", 'from': came_from, 'to': to,
                 'region': next(name for km, name in REGIONS if (start + end) / 2000 < km), 'heading': 'north' if abs(turn) < 45 else 'south' if abs(turn) > 135 else 'east' if turn > 0 else 'west',
                 'road': 'divided' if x['dividedShare'] > .5 else 'two-way', 'roadSpeedKmh': int(min(120, max(50, round(x['meanLimitKmh'] / 5) * 5))), 'gridM': 15,
                 'places': [item for _, item in sorted(picks, key=lambda q: q[0])],
                 'finish': dict(kind='line', name=to, geo=point(finish), maxOffsetM=100, status='modelled', evidence=finish_evidence)}
        if x['id'] in CHAPTERS:
            entry['chapter'] = CHAPTERS[x['id']]
        if i + 1 < len(sections):
            entry['next'] = sections[i + 1]['id']
        out.append(entry)
    return out


def leg_differences(entries):
    """Where the list no longer says what the data says, but for what is set by hand."""
    kept = {leg['id']: leg for leg in read_json(ROOT / LIST)['legs']}
    out = []
    for e in entries:
        own = {k: v for k, v in kept.get(e['id'], {}).items() if k not in HAND}
        own['finish'] = {k: v for k, v in own.get('finish', {}).items() if k != 'detail'}
        out += [f"{LIST}: {e['id']}.{k}" for k in sorted(own.keys() | e.keys()) if own.get(k) != e.get(k)]
    return out
