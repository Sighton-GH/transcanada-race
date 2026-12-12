"""Build a development-only 1:1 driving reconstruction from the pinned Hope route and MRDEM."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from matplotlib.tri import Triangulation
import numpy as np
from pyproj import Transformer
import shapely

from audit_first_release import read_checked
from build_horseshoe import local_frame
from compile_calgary_bridge_fixture import SURFACE_RISE_M, transform
from compile_cypress_preview import point_at
from compile_world import (DATA, NATIONAL, atomic_write, pilot_source_span, pilot_source_span_entries,
                           write_pilot_artifacts)
from fit_approach_ground import regular_triangles
from hope_chapter_route import audit_scale
from hope_preview_terrain import terrain_heights, terrain_provenance
from package_refined_overlays import encode, require, sha
from sample_copc_road_window import require_offline


REPORT_SHA = '7de4309de792f441f74926c99ae1464117b51383ccfab9e9f88e22bd07be9e36'
START_SHA = '19cd6770b8ec576cc9199f8532b46b71a2d6be83d2049c04295f97f0de952345'
OPENING = DATA / 'hope-opening/fixture-hope-opening/world'
TITLE = 'Horseshoe Bay to Hope · development drive'
LIMITS = ['Estimated road profile, lane widths, shoulders and earthworks. Not surveyed pavement.',
          'Bridges use estimated decks. Covered sections use estimated grades and open cuts.',
          'Local measured fits, structural support, scenery and race acceptance are incomplete.']


def vertical_curves(points):
    # Smooth the estimated grade along distance, never the horizontal route.
    # Interpolated portal/deck estimates already exclude roofs and riverbeds.
    # Odd reflection at either end preserves both anchored endpoint heights.
    axis = np.array([p['chainage'] for p in points])
    y = np.array([p['height'] for p in points])
    offsets = np.arange(-54, 55)
    kernel = np.exp(-.5 * (offsets / 18) ** 2)
    kernel /= kernel.sum()
    extended = np.pad(y, len(y) - 1, mode='reflect', reflect_type='odd')
    distance = np.r_[-axis[:0:-1], axis, 2 * axis[-1] - axis[-2::-1]]
    smooth = np.interp((axis[:, None] + offsets).ravel(), distance, extended).reshape(len(y), -1) @ kernel
    smooth[[0, -1]] = y[[0, -1]]
    correction = np.abs(smooth - y)
    slope = np.diff(smooth) / np.diff(axis)
    require(correction.max() <= 2 and np.max(np.abs(slope)) <= .12001, 'Excessive vertical adjustment')
    return [dict(p, height=float(h)) for p, h in zip(points, smooth, strict=True)], dict(
        method='Gaussian on estimated profile at 1 m intervals, 18 m sigma, 54 m radius, reflected endpoints',
        maximumHeightAdjustmentMetres=float(correction.max()), maximumGrade=float(np.max(np.abs(slope))),
        maximumGradeChange=float(np.max(np.abs(np.diff(slope)))))


def route_input():
    report = read_checked(DATA / 'hope-chapter', 'report.json', REPORT_SHA)
    ref = report['archive']
    source = read_checked(DATA / 'hope-chapter', ref['path'], ref['sha256'], ref['bytes'], compressed=True)
    opening = read_checked(OPENING, f'route-{START_SHA[:16]}.json', START_SHA)
    require(all(source['origin'][k] == opening['origin'][k] for k in ('lat', 'lon')) and not source['productionReady']
            and source['chapterFinish']['scoringChainageM'] == report['scoringLine']['chainageMetres'],
            'Wrong Hope route input')
    # Preserve every original knot, including junctions and the six check-in lines.
    points = source['points']
    axis = [p['chainage'] for p in points]
    support = []
    for a, b in zip(axis, axis[1:]):
        support.append(point_at(points, axis, a))
        if b - a > 12:
            support.append(point_at(points, axis, (a + b) / 2))
    support.append(points[-1])
    support, curves = vertical_curves(support)
    reference = {**source, 'points': support}
    bootstrap = [{**p, 'height': p['height'] - SURFACE_RISE_M} for p in support]
    # Carry forward the signed approach behind the start. Shift its datum
    # uniformly to meet this reconstruction at the first source station.
    shift = bootstrap[0]['height'] - opening['startApproach'][-1]['height']
    approach = [{**p, 'height': p['height'] + shift} for p in opening['startApproach']]
    route = {**source, 'origin': opening['origin'], 'points': bootstrap, 'startApproach': approach,
             'meshVertexJoinsFromM': 0, 'meshStationSpacingM': 12, 'title': TITLE}
    del route['chapterFinish']
    return route, reference, report, shift, curves


def strips(route):
    rows = route['startApproach'][:-1] + route['points']
    cols = {k: np.array([p[k] for p in rows]) for k in ('lon', 'lat', 'height', 'width', 'chainage')}
    centres = local_frame(route['origin'])(cols['lon'], cols['lat'], cols['height']).T
    centres[:, 1] += SURFACE_RISE_M
    heading = np.unwrap(np.arctan2(np.diff(centres[:, 0]), np.diff(centres[:, 2])))
    half = np.r_[0, np.diff(heading) / 2, 0]
    half[cols['chainage'] < 0] = 0
    bearing = np.r_[heading, heading[-1]] - half
    right = np.column_stack((np.cos(bearing), np.zeros(len(rows)), -np.sin(bearing))) / np.cos(half[:, None])
    faces = regular_triangles(len(rows), 2)

    def strip(extra, drop):
        displacement = right * (cols['width'] / 2 + extra)[:, None]
        pair = np.stack((centres - displacement, centres + displacement), axis=1)
        pair[:, :, 1] -= drop
        a, b, c = pair.reshape(-1, 3)[faces].transpose(1, 0, 2)
        up = np.cross(b - a, c - a)[:, 1]
        require(np.min(up) > .001, f"Folded strip near {cols['chainage'][np.argmin(up) // 2]} m")
        return pair

    return cols['chainage'], strip(0, 0), strip(1.8, .08)


def aligned_ground(build, origin, x, z):
    # At Hope, "up = 0" in the opening frame misses the ground by 1.3 km
    # vertically and moves the MRDEM query ~28 m horizontally. Intersect
    # each local vertical with the actual ellipsoidal terrain instead.
    inv = Transformer.from_pipeline('+proj=pipeline +step +proj=cart +ellps=WGS84 +step +proj=topocentric '
                                    f"+ellps=WGS84 +lat_0={origin['lat']} +lon_0={origin['lon']} +h_0={origin['height']}")
    frame = local_frame(origin)
    y = np.zeros_like(x)
    for _ in range(7):
        lon, lat, _ = inv.transform(x, z, y, direction='INVERSE', errcheck=True)
        east, up, north = frame(lon, lat, terrain_heights(build, lon, lat))
        if np.max(np.hypot(east - x, north - z)) < .001 and np.max(np.abs(up - y)) < .01:
            return up
        y = up
    raise ValueError('Terrain coordinates failed to converge')


def ground(build, origin, shoulder, axis):
    # Use one triangulation across all seams, with extra vertices under the
    # shoulders. Assign whole faces to tiles only after fitting the roadbed.
    centre = shoulder.mean(axis=1)[:, (0, 2)]
    spacing = 30
    cells = np.unique(np.rint(centre / spacing).astype(int), axis=0)
    around = np.mgrid[-12:13, -12:13].reshape(2, -1).T
    grid = np.unique((cells[:, None] + around).reshape(-1, 2), axis=0) * spacing
    tree = shapely.STRtree(shapely.points(centre))
    nearest = tree.nearest(shapely.points(grid))
    grid = grid[np.linalg.norm(grid - centre[nearest], axis=1) > 13]
    xz = np.vstack((grid, shoulder.reshape(-1, 3)[:, (0, 2)], centre))
    x, z = xz.T
    y = aligned_ground(build, origin, x, z)
    faces = Triangulation(x, z).triangles[:, (0, 2, 1)]
    # Remove the convex hull outside the sampled corridor.
    faces = faces[np.max(np.linalg.norm(xz[faces] - xz[np.roll(faces, 1, axis=1)], axis=2), axis=1) <= 46]
    owner = axis[tree.nearest(shapely.points(xz[faces].mean(axis=1)))]
    edges = shoulder.reshape(-1, 3)[regular_triangles(len(axis), 2)]
    pavement = shapely.polygons(edges[:, :, (0, 2)])
    i, j = shapely.STRtree(pavement).query(shapely.polygons(xz[faces]), predicate='intersects')
    # Require clearance even where cut triangles and pavement use different
    # diagonals. Never lift real terrain into an elevated crossing.
    adjusted = y.copy()
    np.minimum.at(adjusted, faces[i], edges[j, :, 1].min(axis=1)[:, None] - .25)
    return np.column_stack((x, adjusted, z)), faces, owner, float(np.max(y - adjusted))


def compile_preview(build, output):
    build, output = map(require_offline, (build, output))
    require(not output.exists() and output.parent.is_dir() and not output.is_relative_to(build), 'Use fresh output')
    route, reference, report, shift, curves = route_input()
    provenance = terrain_provenance(build)
    national = json.loads(NATIONAL.read_bytes())
    require(provenance['canonicalRouteSha256'] == report['canonicalRouteSha256'] == national['candidateContentSha256'],
            'Source route mismatch')
    axis, road, shoulder = strips(route)
    length = float(axis[-1])
    refs, source = pilot_source_span(national, 0, length)
    ground_points, triangles, owner, cut = ground(build, route['origin'], shoulder, axis)
    stops = np.r_[0, np.searchsorted(axis, np.arange(2200, length - 600, 2200)), len(axis) - 1]
    seams = axis[stops[1:-1]].tolist()
    local_axis = [p['chainage'] for p in route['points']]

    def meshes():
        assignments = np.searchsorted(seams, owner, side='right')
        for tile, (a, b) in enumerate(zip(stops, stops[1:])):
            p = point_at(route['points'], local_axis, (max(axis[a], 0.) + axis[b]) / 2)
            origin = {k: p[k] for k in ('lon', 'lat', 'height')}

            def surface(kind, vertices, indices, uv):
                positions = transform(route['origin'], origin, vertices.reshape(-1, 3))
                return dict(kind=kind, positions=positions.round(6).ravel().tolist(),
                            indices=indices.ravel().tolist(), uvs=uv.round(6).ravel().tolist())

            ids, faces = np.unique(triangles[assignments == tile], return_inverse=True)
            segment = slice(a, b + 1)
            along = axis[segment] / 3
            width = np.linalg.norm(road[segment, 1] - road[segment, 0], axis=1) / 3
            uv = np.column_stack((np.zeros_like(along), along, width, along))
            indices = regular_triangles(b - a + 1, 2)
            yield dict(origin=origin, surfaces=[
                surface('road', road[segment], indices, uv),
                surface('terrain', ground_points[ids], faces, ground_points[ids][:, (0, 2)] / 600),
                surface('shoulder', shoulder[segment], indices, shoulder[segment][:, :, (0, 2)])])

    start = read_checked(OPENING, 'route-manifest.json', 'ce4bafde4ae8575d2b9850ebcb1df17d7bab37b3017ba7b840244e79dfdba095')
    terrain = start['terrain']
    terrain_path = OPENING / Path(terrain['url']).name
    require(sha(terrain_path.read_bytes()) == terrain['sha256'], 'Wrong opening terrain')
    raw = encode(route)
    digest = sha(raw)
    attribution = list(dict.fromkeys(start['attribution'] + report['attribution'] + provenance['attribution']))
    world = dict(schemaVersion=1, id=route['id'], title=TITLE, fullRouteComplete=False, totalLength=length,
                 coverage=TITLE, attribution=attribution, knownLimitations=LIMITS, terrain=terrain,
                 route=dict(id=route['id'], startChainage=0, endChainage=length, bytes=len(raw), sha256=digest,
                            url=f'/world/route-{digest[:16]}.json'))
    with TemporaryDirectory(dir=output.parent) as tmp:
        staged = Path(tmp) / 'preview'
        folder = staged / 'world'
        pilot = folder / 'stream-pilot'
        pilot.mkdir(parents=True)
        route_path = folder / Path(world['route']['url']).name
        atomic_write(route_path, raw)
        atomic_write(folder / terrain_path.name, terrain_path.read_bytes())
        atomic_write(folder / 'route-manifest.json', encode(world))
        write_pilot_artifacts(national, refs[0], source, pilot, None, sha(Path(__file__).read_bytes()),
                              world, reference, route_path, terrain_path, report['profileSha256'], seam_m=seams[0],
                              additional_seams=seams[1:], mesh_arrays=meshes(), ellipsoidal_road=True,
                              source_span=pilot_source_span_entries(refs), estimates=LIMITS,
                              height_datum='WGS84 ellipsoidal estimated road profile, not surveyed')
        result = dict(kind='hope-development-drive', productionReady=False, collisionReady=False,
                      roadSurfaceVerified=False, sourceReportSha256=REPORT_SHA, sourceApproachSha256=START_SHA,
                      approachShiftMetres=shift, verticalCurves=curves, terrain=provenance, maximumTerrainCutMetres=cut,
                      terrainFaces=len(triangles), stations=len(route['points']), tileCount=len(stops)-1,
                      scoringLine=report['scoringLine'], runoutMetres=report['runoutMetres'],
                      checkpointMetres=report['checkpointMetres'], limitations=LIMITS,
                      worldSha256=sha(encode(world)), streamSha256=sha((pilot / 'manifest.json').read_bytes()),
                      **audit_scale(route['points']))
        atomic_write(staged / 'report.json', encode(result))
        staged.rename(output)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    print(encode(compile_preview(args.build, args.output)).decode())
