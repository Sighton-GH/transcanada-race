"""Select NRCan automatically extracted building footprints along each Highway 1 route.

Reads a local copy of NRCan's optimized national GeoParquet (auto_building_opti_2.parquet,
https://ftp.maps.canada.ca/pub/nrcan_rncan/extraction/auto_building/auto_building_opti_2/,
Open Government Licence - Canada) and writes, for every route given, the whole source footprints
whose centroid lies within --reach metres of the route line, as NRCan GeoJSON in NAD83(CSRS)
(EPSG:4617), the format scripts/osm/build-roadside.mjs reads as config.extraBuildings
(format "nrcan-auto-building-geojson-4617"). Coordinates are kept to 7 decimals; the original
WKB is not copied. Footprints already in another committed source (--exclude, matched by
feature_id) are left out, so a footprint is never drawn twice.

Row-group and per-feature bounding boxes are used only as candidate filters; the final test is
the footprint centroid against the route buffered in BC Albers (EPSG:3005). A MultiPolygon
keeps its largest part. An inventory (source version, hash, counts per route) is written beside
the outputs.

  python tools/geodata/acquire_corridor_buildings.py --parquet /path/auto_building_opti_2.parquet \
      --out assets/geodata/town-buildings --reach 300 \
      --exclude assets/geodata/town-buildings/west-vancouver-source.geojson.gz \
      --route hwy1-hope=assets/geodata/hope-drive/world/route-b49a78331277f987.json ...

Offline build tool only (tools/geodata/requirements.txt); never loaded by the browser.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np
import pyarrow.compute as pc
import pyarrow.parquet as pq
import pyproj
from shapely import STRtree, LineString, wkb
from shapely import transform as shapely_transform

def transform(fn, geom):
    """Applies a pyproj transformer's transform (x, y arrays) to every coordinate of a geometry."""
    return shapely_transform(geom, lambda c: np.column_stack(fn(c[:, 0], c[:, 1])))


KEEP = ['feature_id', 'md_id_src', 'acqtech_en', 'datemin', 'datemax', 'heightmin', 'heightmax', 'bldgarea', 'qltylvl_en']
SOURCE_URL = 'https://ftp.maps.canada.ca/pub/nrcan_rncan/extraction/auto_building/auto_building_opti_2/auto_building_opti_2.parquet'
CATALOGUE = 'https://open.canada.ca/data/en/dataset/7a5cda52-c7df-427f-9ced-26f19a8a64d6'
ATTRIBUTION = 'Contains information licensed under the Open Government Licence \u2013 Canada.'


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--parquet', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    ap.add_argument('--reach', type=float, default=300.0)
    ap.add_argument('--exclude', action='append', default=[], type=Path)
    ap.add_argument('--route', action='append', required=True, help='name=route JSON (points with lon, lat)')
    args = ap.parse_args()

    to_albers = pyproj.Transformer.from_crs(4326, 3005, always_xy=True).transform
    routes: dict[str, LineString] = {}
    for spec in args.route:
        name, path = spec.split('=', 1)
        points = json.loads(Path(path).read_text())['points']
        routes[name] = transform(to_albers, LineString([(p['lon'], p['lat']) for p in points]))

    excluded: set[str] = set()
    for path in args.exclude:
        excluded.update(str(f['properties'].get('feature_id', f.get('id'))) for f in json.loads(gzip.decompress(path.read_bytes()))['features'])

    # Corridor pieces (about 20 route points each, buffered) for a fast centroid test.
    pieces, owner = [], []
    for name, line in routes.items():
        coords = list(line.coords)
        for i in range(0, len(coords) - 1, 20):
            pieces.append(LineString(coords[i:i + 21]).buffer(args.reach))
            owner.append(name)
    tree = STRtree(pieces)
    to_ll = pyproj.Transformer.from_crs(3005, 4326, always_xy=True).transform
    w, s, e, n = transform(to_ll, LineString([(min(p.bounds[0] for p in pieces), min(p.bounds[1] for p in pieces)), (max(p.bounds[2] for p in pieces), max(p.bounds[3] for p in pieces))])).bounds
    w, s, e, n = w - .05, s - .05, e + .05, n + .05

    source = pq.ParquetFile(args.parquet)
    selected: dict[str, list] = {name: [] for name in routes}
    groups_read = candidates = skipped_excluded = 0
    for rg in range(source.num_row_groups):
        meta = source.metadata.row_group(rg)
        stats = {}
        for c in range(meta.num_columns):
            col = meta.column(c)
            if col.path_in_schema.startswith('geometry_bbox.') and col.statistics is not None and col.statistics.has_min_max:
                stats[col.path_in_schema.split('.')[1]] = (col.statistics.min, col.statistics.max)
        if len(stats) == 4 and (stats['xmax'][1] < w or stats['xmin'][0] > e or stats['ymax'][1] < s or stats['ymin'][0] > n):
            continue
        groups_read += 1
        table = source.read_row_group(rg, columns=KEEP + ['geometry', 'geometry_bbox'])
        box = table.column('geometry_bbox')
        keep = pc.and_(pc.and_(pc.greater_equal(pc.struct_field(box, 'xmax'), w), pc.less_equal(pc.struct_field(box, 'xmin'), e)),
                       pc.and_(pc.greater_equal(pc.struct_field(box, 'ymax'), s), pc.less_equal(pc.struct_field(box, 'ymin'), n)))
        table = table.filter(keep)
        candidates += table.num_rows
        for row in table.to_pylist():
            geom = wkb.loads(row['geometry'])
            if geom.geom_type == 'MultiPolygon':
                geom = max(geom.geoms, key=lambda g: g.area)
            centre = transform(to_albers, geom.centroid)
            names = {owner[i] for i in tree.query(centre) if pieces[i].contains(centre)}
            if not names:
                continue
            if row['feature_id'] in excluded:
                skipped_excluded += 1
                continue
            feature = {
                'type': 'Feature', 'id': row['feature_id'],
                'properties': {k: row[k] for k in KEEP},
                'geometry': {'type': 'Polygon', 'coordinates': [[[round(x, 7), round(y, 7)] for x, y in geom.exterior.coords]]},
            }
            for name in names:
                selected[name].append(feature)

    args.out.mkdir(parents=True, exist_ok=True)
    outputs = {}
    for name, features in selected.items():
        if not features:
            outputs[name] = {'features': 0, 'file': None}
            continue
        features.sort(key=lambda f: f['id'])
        collection = {'type': 'FeatureCollection', 'name': f'{name}-nrcan-corridor-source',
                      'crs': {'type': 'name', 'properties': {'name': 'EPSG:4617'}}, 'features': features}
        path = args.out / f'{name}-nrcan-corridor-source.geojson.gz'
        path.write_bytes(gzip.compress(json.dumps(collection, separators=(',', ':')).encode(), mtime=0))
        sources = sorted({f['properties']['md_id_src'] for f in features})
        outputs[name] = {'features': len(features), 'file': path.as_posix(), 'sha256': sha256(path), 'acquisitions': sources}
    inventory = {
        'schemaVersion': 1,
        'sourceUrl': SOURCE_URL, 'sourceCatalogue': CATALOGUE,
        'sourceBytes': args.parquet.stat().st_size, 'sourceSha256': sha256(args.parquet),
        'sourceRows': source.metadata.num_rows, 'sourceRowGroups': source.num_row_groups,
        'sourceCRS': 'EPSG:4617', 'license': 'https://open.canada.ca/en/open-government-licence-canada', 'attribution': ATTRIBUTION,
        'selection': f'Whole source footprints whose centroid is within {args.reach:g} m of the route line (BC Albers); largest part of a MultiPolygon; footprints already in --exclude sources left out.',
        'excludedSources': [p.as_posix() for p in args.exclude], 'excludedFootprints': skipped_excluded,
        'rowGroupsRead': groups_read, 'candidates': candidates, 'routes': outputs,
    }
    (args.out / 'corridor-buildings-inventory.json').write_text(json.dumps(inventory, indent=2) + '\n')
    print(json.dumps({k: v['features'] for k, v in outputs.items()}))


if __name__ == '__main__':
    main()
