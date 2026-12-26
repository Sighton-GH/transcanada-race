"""Files, the planned line, kept map answers and the geometry the steps share.

All lines are measured along the planned line, national-route-candidate-ottawa-v2 (its "candidate
chainage", metres from Horseshoe Bay). Degrees are turned into metres on a sphere-like local grid
(M_LON at the equator, M_LAT), which is within 0.3 % here and only used for offsets of up to 700 m.
"""
from __future__ import annotations

import gzip
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
GEODATA = ROOT / 'assets/geodata'
SOURCES = Path(__file__).resolve().parent / 'sources'
CANDIDATE = 'assets/geodata/national-route-candidate-ottawa-v2.json.gz'
NETWORK = 'assets/geodata/national-tch-source.geojson.gz'
EASTBOUND_LINE = 'assets/geodata/national-eastbound-line-v1.json.gz'
BRIDGE = 'assets/geodata/confederation-bridge-reconstruction-candidate.json.gz'
#: Where Golden to Banff ends and the new sections begin.
START_M = 943958.7016782406
RAD = np.pi / 180
M_LON, M_LAT = 111320, 111200


def read_json(path):
    path = Path(path)
    data = gzip.open(path).read() if path.suffix == '.gz' else path.read_bytes()
    return json.loads(data.decode('utf-8'))


def runs(v):
    """[first, end, value] of every stretch of equal values."""
    b = np.r_[0, np.flatnonzero(v[1:] != v[:-1]) + 1, len(v)]
    return [[int(a), int(e), v[a]] for a, e in zip(b, b[1:])]


class Line:
    """The planned line: lon, lat and candidate chainage of its knots, and its source sections."""

    def __init__(self):
        data = read_json(ROOT / CANDIDATE)
        self.points = np.array([p[:3] for p in data['points']], float)
        self.lon, self.lat, self.m = self.points.T
        self.sections = data['sourceSections']

    def at(self, m):
        return np.interp(m, self.m, self.lon), np.interp(m, self.m, self.lat)

    def moved(self, m, offsets):
        """The line at m, moved to the right by the offset table (chainages, metres)."""
        lon, lat = self.at(m)
        k = np.cos(lat * RAD)
        (lon1, lat1), (lon0, lat0) = self.at(m + 40), self.at(m - 40)
        hx, hy = (lon1 - lon0) * k, lat1 - lat0
        h, v = np.hypot(hx, hy), np.interp(m, *offsets)
        return lon + hy / h * v / (M_LON * k), lat - hx / h * v / M_LAT


def network_segments(provinces=None):
    """Every straight piece of the National Road Network's highway source as lon0, lat0, lon1, lat1."""
    out = []
    for f in read_json(ROOT / NETWORK)['features']:
        if provinces and f['properties']['province'] not in provinces:
            continue
        g = f['geometry']
        for l in [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']:
            a = np.array(l)[:, :2]
            out.append(np.hstack([a[:-1], a[1:]]))
    return np.vstack(out)


def encode(coords, precision=6):
    """Encoded polyline of lon, lat pairs, as Valhalla reads it."""
    out, last = [], [0, 0]
    for lon, lat in coords:
        for i, v in enumerate((lat, lon)):
            v = int(round(v * 10 ** precision))
            d, last[i] = v - last[i], v
            d = ~(d << 1) if d < 0 else d << 1
            while d >= 0x20:
                out.append(chr((0x20 | (d & 0x1f)) + 63))
                d >>= 5
            out.append(chr(d + 63))
    return ''.join(out)


def decode(text, precision=6):
    out, i, p = [], 0, [0, 0]
    while i < len(text):
        for k in (0, 1):
            shift = r = 0
            while True:
                b = ord(text[i]) - 63
                i += 1
                r |= (b & 0x1f) << shift
                shift += 5
                if b < 0x20:
                    break
            p[k] += ~(r >> 1) if r & 1 else r >> 1
        out.append((p[1] / 10 ** precision, p[0] / 10 ** precision))
    return out


#: What is read from each OpenStreetMap way beside the line.
TAGS = ['edge.names', 'edge.length', 'edge.speed_limit', 'edge.road_class', 'edge.way_id', 'edge.surface', 'edge.unpaved',
        'edge.tunnel', 'edge.bridge', 'edge.toll', 'edge.use', 'edge.lane_count', 'edge.traversability', 'edge.sign', 'edge.density',
        'matched.edge_index', 'matched.distance_from_trace_point', 'matched.type', 'edge.end_node', 'node.admin_index', 'admin.state_code']


class Answers:
    """Untouched answers of the public OpenStreetMap routing server, kept so that no step needs the network.

    One request at a time with a pause between them; the server is run by FOSSGIS e.V. for fair use. To read the map
    anew, move the kept file away and run the build with --fetch."""
    FILE = SOURCES / 'osm-valhalla-answers-v1.json.gz'
    SERVICE = 'https://valhalla1.openstreetmap.de/'

    def __init__(self, fetch=False):
        self.fetch, self.kept, self.new = fetch, read_json(self.FILE)['answers'] if self.FILE.exists() else {}, 0

    def get(self, key, endpoint, request, extra=None):
        """The kept answer `key`; with --fetch a missing one is asked for with request()."""
        if key not in self.kept:
            if not self.fetch:
                raise SystemExit(f'{self.FILE.name} has no answer {key}; --fetch asks {self.SERVICE} for it')
            self.kept[key] = {**self._ask(endpoint, request()), **(extra or {})}
            self.new += 1
            time.sleep(1.5)
        return self.kept[key]

    def _ask(self, endpoint, body):
        request = urllib.request.Request(self.SERVICE + endpoint, data=json.dumps(body).encode(),
                                         headers={'User-Agent': 'route-builder/1.0', 'Content-Type': 'application/json'})
        for attempt in range(5):
            try:
                with urllib.request.urlopen(request, timeout=180) as response:
                    return json.load(response)
            except (urllib.error.URLError, TimeoutError) as error:
                if getattr(error, 'code', None) == 400:
                    return {'error': error.read()[:300].decode()}
                print('retry', error, file=sys.stderr)
                time.sleep(6 * (attempt + 1))
        raise SystemExit(f'{self.SERVICE} does not answer')

    def save(self):
        if not self.new:
            return
        data = dict(schema='tcr-osm-valhalla-answers/1', service=self.SERVICE, retrieved=time.strftime('%Y-%m-%d', time.gmtime()),
                    licence='© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)', answers=self.kept)
        write_gzip(self.FILE, data)


def write_gzip(path, data):
    """Compact JSON, compressed to the same bytes every time."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(json.dumps(data, separators=(',', ':'), ensure_ascii=False).encode(), 9, mtime=0))
