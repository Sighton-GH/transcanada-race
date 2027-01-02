"""Run beside profiles.py with the same dependencies. Audit the distributed
course file against original road and ground samples without starting a game."""
from profiles import legs, load, inverse, cKDTree, np, sh, json, base64, Path
import argparse
import subprocess
import sys
import tempfile


def decode(encoded):
    data = iter(base64.b64decode(encoded))
    def number():
        shift = value = 0
        while True:
            byte = next(data)
            value |= (byte & 127) << shift
            if byte < 128:
                return (value >> 1) ^ -(value & 1)
            shift += 7
    while True:
        try:
            n, kind = divmod(number(), 3)
        except StopIteration:
            return
        values = [[number() for _ in range(4)] for _ in range(n)]
        yield kind, np.cumsum(values, axis=0) * [.5, .5, .01, 1]


def road_elevations(road_dir, route_id, count):
    path = Path(road_dir) / (route_id + '.heights.bin')
    if count <= 0 or path.stat().st_size != count * 8:
        raise ValueError('Pavement elevation count or datum invalid: ' + route_id)
    heights = np.fromfile(path, dtype='<f8')
    if not np.isfinite(heights).all():
        raise ValueError('Pavement elevation count or datum invalid: ' + route_id)
    return heights


def pavement_risk(pavement, road_heights, xy, width, level):
    # A sampled plan-overlap flag, not proof of the final water mesh covering
    # pavement. Both elevations are WGS84 ellipsoid metres.
    d, j = pavement.query(xy)
    return int(sum((d < width) & (road_heights[j] < level + .05))), d


def audit(leg, encoded, road_dir):
    origin, basis, p, road, areas, _ = load(leg, road_dir)
    road_heights = road_elevations(road_dir, leg['routeId'], len(road))
    terrain = cKDTree(p[:, :2])
    pavement = cKDTree(road[:, :2])
    stats = dict(bodies=0, sections=0, falls=0, bankPairs=0, aboveBank=0, pavementRisk=0, unsupported=0)
    issues = []
    for kind, body in decode(encoded):
        stats['bodies'] += 1
        xy, level, width = body[:, :2], body[:, 2], np.maximum(1, body[:, 3])
        diff = np.diff(level)
        assert np.all(diff <= .0001) and (kind or not np.any(diff))
        stats['falls'] += len(diff)
        stats['sections'] += len(xy)
        direction = np.gradient(xy, axis=0)
        normal = direction[:, ::-1] * [-1, 1] / np.maximum(.01, np.linalg.norm(direction, axis=1)[:, None])
        # Ellipsoid height at both shores, with the vertical correction applied
        # to two different tangent-plane positions. Errors are in metres.
        sides = []
        heights = []
        for sign in [-1, 1]:
            shore = xy + normal * ((width + 4) * sign)[:, None]
            distance, idx = terrain.query(shore)
            sides.append(np.where(distance < 15, p[idx, 2], np.nan))
            base = np.column_stack((shore[:, 0], np.zeros(len(shore)), shore[:, 1])) @ basis + origin
            local = level - inverse.transform(*base.T)[2]
            heights.append(inverse.transform(*(base + local[:, None]*basis[1]).T)[2])
        assert np.max(np.abs(heights[0]-heights[1])) <= .05
        valid = np.isfinite(sides[0]+sides[1])
        stats['bankPairs'] += int(sum(valid))
        stats['aboveBank'] += int(sum(valid & (np.minimum(*sides) < level-.05)))
        risk, d = pavement_risk(pavement, road_heights, xy, width, level)
        stats['pavementRisk'] += risk
        dist, idx = terrain.query(xy)
        stats['unsupported'] += int(sum(dist > 15))
        difference = np.where((dist < 15) & (d < 900), p[idx, 2]-level, 0)
        i = np.argmax(np.abs(difference))
        if abs(difference[i]) > 5:
            lon, lat, _ = inverse.transform(*(origin + np.array([xy[i, 0], 0, xy[i, 1]]) @ basis))
            issues.append([round(float(difference[i]), 2), round(lat, 5), round(lon, 5), kind, round(float(d[i]))])
    stats['mismatches'] = sorted(issues, key=lambda r:-abs(r[0]))
    print(leg['id'], {k:v for k,v in stats.items() if k!='mismatches'}, file=sys.stderr, flush=True)
    return stats


if __name__ == '__main__':
    source = Path('src/world/generated/water-courses.ts').read_text()
    courses = json.loads(source.split('>>=', 1)[1].strip().rstrip(';'))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--leg', choices=[leg['id'] for leg in legs['legs']], help='Audit one leg only')
    args = parser.parse_args()
    selected = [leg for leg in legs['legs'] if not args.leg or leg['id'] == args.leg]
    with tempfile.TemporaryDirectory(prefix='water-audit-') as road_dir:
        command = ['node', 'scripts/water/roads.mjs', road_dir, '--heights']
        if args.leg:
            command.append('--route-id=' + selected[0]['routeId'])
        subprocess.run(command, check=True)
        print(json.dumps({leg['id']: audit(leg, courses[leg['routeId']], road_dir) for leg in selected}))
