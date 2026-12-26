"""Step 6: where one section ends and the next begins, always on a knot of the planned line: straight road, no structure
near, not where the line moves between carriageways, and at a provincial border where there is one."""
from __future__ import annotations

import numpy as np

from .common import RAD, START_M

#: id, from, to, wanted end in km of the planned line.
PLAN = [
    ('banff-kananaskis', 'Banff', 'Scott Lake', 1017.5), ('kananaskis-strathmore', 'Scott Lake', 'Strathmore', 1118),
    ('strathmore-brooks', 'Strathmore', 'Brooks', 1256), ('brooks-saskatchewan', 'Brooks', 'the Saskatchewan border', 1409.0),
    ('saskatchewan-swift-current', 'the Saskatchewan border', 'Swift Current', 1581), ('swift-current-moose-jaw', 'Swift Current', 'Moose Jaw', 1742),
    ('moose-jaw-indian-head', 'Moose Jaw', 'Indian Head', 1896), ('indian-head-manitoba', 'Indian Head', 'the Manitoba border', 2064.3),
    ('manitoba-brandon', 'the Manitoba border', 'Brandon', 2194), ('brandon-portage', 'Brandon', 'Portage la Prairie', 2316),
    ('portage-ste-anne', 'Portage la Prairie', 'Ste. Anne', 2442), ('ste-anne-ontario', 'Ste. Anne', 'the Ontario border', 2550.8),
    ('ontario-kenora', 'the Ontario border', 'Kenora', 2612), ('kenora-dryden', 'Kenora', 'Dryden', 2752), ('dryden-ignace', 'Dryden', 'Ignace', 2850),
    ('ignace-upsala', 'Ignace', 'Upsala', 2958), ('upsala-thunder-bay', 'Upsala', 'Thunder Bay', 3080.9), ('thunder-bay-nipigon', 'Thunder Bay', 'Nipigon', 3204.5),
    ('nipigon-geraldton', 'Nipigon', 'Geraldton', 3374), ('geraldton-hearst-west', 'Geraldton', 'Pagwa River', 3490), ('pagwa-hearst', 'Pagwa River', 'Hearst', 3608),
    ('hearst-kapuskasing', 'Hearst', 'Kapuskasing', 3706), ('kapuskasing-cochrane', 'Kapuskasing', 'Cochrane', 3826),
    ('cochrane-kirkland-lake', 'Cochrane', 'Kenogami Lake', 3950), ('kirkland-lake-temagami', 'Kenogami Lake', 'Temagami', 4096),
    ('temagami-north-bay', 'Temagami', 'North Bay', 4196), ('north-bay-deep-river', 'North Bay', 'Deep River', 4346), ('deep-river-arnprior', 'Deep River', 'Arnprior', 4485.1),
    ('arnprior-casselman', 'Arnprior', 'Casselman', 4602), ('casselman-quebec', 'Casselman', 'the Quebec border', 4666.5),
    ('quebec-montreal', 'the Quebec border', 'Boucherville', 4762), ('montreal-drummondville', 'Boucherville', 'Drummondville', 4850),
    ('drummondville-levis', 'Drummondville', 'Lévis', 4992), ('levis-la-pocatiere', 'Lévis', 'La Pocatière', 5108),
    ('la-pocatiere-new-brunswick', 'La Pocatière', 'the New Brunswick border', 5264.4), ('new-brunswick-perth-andover', 'the New Brunswick border', 'Perth-Andover', 5386),
    ('perth-andover-fredericton', 'Perth-Andover', 'Fredericton', 5542), ('fredericton-petitcodiac', 'Fredericton', 'Petitcodiac', 5684),
    ('petitcodiac-aulac', 'Petitcodiac', 'Aulac', 5777.6), ('aulac-borden-carleton', 'Aulac', 'Borden-Carleton', 5844.048)]
#: A border section ends on the first good knot past the border.
BORDERS = {1409.0: 1409.02, 2064.3: 2064.30, 2550.8: 2550.80, 4666.5: 4666.5, 5264.4: 5264.42}


def plan_sections(line, spans, divided):
    m = line.m
    structures = [(x['startChainage'], x['endChainage']) for x in line.sections if x.get('structure') in ('Bridge', 'Tunnel', 'Snowshed')]
    first, last = np.array(structures).T

    def heading(at):
        lon, lat = line.at([at - 1, at + 1])
        return np.arctan2((lon[1] - lon[0]) * np.cos(lat[0] * RAD), lat[1] - lat[0])

    def bend(at, reach=300):
        h = np.unwrap([heading(x) for x in np.arange(at - reach, at + reach + 1, 25)])
        return np.degrees(h.max() - h.min())

    def to_structure(at):
        return 0 if ((first <= at) & (last >= at)).any() else min(np.abs(first - at).min(), np.abs(last - at).min())

    out, start = [], START_M
    for i, (name, came_from, to, km) in enumerate(PLAN):
        final, best = i == len(PLAN) - 1, None
        knots = np.flatnonzero((m >= BORDERS[km] * 1000) & (m < km * 1000 + 4000) if km in BORDERS else np.abs(m - km * 1000) < (60 if final else 2500))
        for at in m[knots]:
            score = abs(at - km * 1000) / 1000 + 4 * max(0, (0 if final else bend(at)) - 1.5) + (20 if to_structure(at) < 450 else 0)
            score += 20 if min(abs(at - x) for s in spans for x in (s['fromM'], s['toM'])) < 400 else 0
            if best is None or score < best[0]:
                best = (score, at)
        end = best[1]
        share = sum(min(b, end) - max(a, start) for a, b, d in divided if d and b > start and a < end) / (end - start)
        out.append({'id': name, 'from': came_from, 'to': to, 'startM': float(start), 'endM': float(end), 'dividedShare': round(share, 3)})
        start = end
    return out
