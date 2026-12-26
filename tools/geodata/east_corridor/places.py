"""Places within 4 km of the planned line, from the Canadian Geographical Names Database."""
from __future__ import annotations

import json
import time
import urllib.request

import numpy as np

from .common import M_LAT, M_LON, RAD, SOURCES, read_json, write_gzip

FILE = SOURCES / 'geographical-names-v1.json.gz'
SERVICE = 'https://geogratis.gc.ca/services/geoname/en/geonames.geojson'
KINDS = 'CITY,TOWN,VILG,HAM,UNP,MUN1,MUN2'


def _ask(box):
    url = SERVICE + '?bbox=%.4f,%.4f,%.4f,%.4f' % box + f'&concise={KINDS}&num=1000'
    time.sleep(.6)
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'route-builder/1.0'}), timeout=60) as response:
        return json.load(response)


def _pairs(c):
    return [v for x in c for v in _pairs(x)] if isinstance(c[0], list) else c[:2]


def select(line, s, ask=_ask):
    """Asks for the names along every 60 km and keeps those near the line. The answers (78 MB, most of it the outlines of
    municipalities) are not kept: a place with an outline stands at the mean of its corners."""
    lon, lat = line.at(s)
    found, out = {}, []
    for a in range(943000, int(s[-1]), 60000):
        m = (s >= a) & (s <= a + 60000)
        for x in ask((lon[m].min() - .06, lat[m].min() - .045, lon[m].max() + .06, lat[m].max() + .045)).get('features', []):
            found[x['properties']['cgndbid']] = x
    for x in found.values():
        p, g = x['properties'], x['geometry']
        at = g['coordinates'][:2] if g['type'] == 'Point' else np.array(_pairs(g['coordinates'])).reshape(-1, 2).mean(0)
        d = np.hypot((lon - at[0]) * M_LON * np.cos(at[1] * RAD), (lat - at[1]) * M_LAT)
        i = d.argmin()
        if d[i] < 4000:
            out.append(dict(name=p['name'], code=p['concise'], km=round(float(s[i]) / 1000, 2), off=int(d[i]), lat=float(at[1]), lon=float(at[0]), id=p['cgndbid']))
    return sorted(out, key=lambda q: q['km'])


def places(line, s, fetch=False):
    if not FILE.exists():
        if not fetch:
            raise SystemExit(f'{FILE.name} is missing; --fetch asks {SERVICE} for it')
        write_gzip(FILE, dict(schema='tcr-geographical-names/1', service=SERVICE, retrieved=time.strftime('%Y-%m-%d', time.gmtime()), kinds=KINDS,
                              licence='Canadian Geographical Names Database, Natural Resources Canada, Open Government Licence - Canada', places=select(line, s)))
    return read_json(FILE)['places']
