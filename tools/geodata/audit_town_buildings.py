#!/usr/bin/env python3
"""Independent full-row-group audit of the municipal source extraction.

Reads every geometry in intersecting source row groups. It deliberately does
not reuse the acquisition's per-feature bbox selection or geometry predicate.
The audit verifies source selection, not present-day completeness of LiDAR.
"""
from __future__ import annotations

import argparse
from collections import Counter
import gzip
import hashlib
import json
import math
from pathlib import Path

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
import pyarrow.parquet as pq
from pyproj import Transformer
from shapely import STRtree, from_wkb, make_valid
from shapely.geometry import shape
from shapely.ops import transform

from http_ranges import RangeArchive

ROOT = Path(__file__).resolve().parents[2]


def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()


def run(town_id):
    directory = ROOT / 'assets/geodata/town-buildings'
    inventory_path = directory / (town_id + '-inventory.json')
    inventory = json.loads(inventory_path.read_text())
    boundary_path = ROOT / inventory['boundary']['path']
    assert sha(boundary_path) == inventory['boundary']['sha256'], 'Boundary changed'
    boundary_document = json.loads(gzip.decompress(boundary_path.read_bytes()))
    boundary = next(shape(f['geometry']) for f in boundary_document['features']
                    if str(f['properties'][inventory['boundary']['idProperty']]) == inventory['boundary']['id'])
    assert boundary.is_valid and not boundary.is_empty
    source = RangeArchive(inventory['sourceUrl'], ROOT / 'assets/geodata/building-sources/nrcan-range-archive')
    assert source.etag == inventory['sourceEtag'] and source.size == inventory['sourceBytes'], 'Source version changed'
    parquet = pq.ParquetFile(source)
    expected = {}
    inspected_rows = 0
    groups = []
    null_or_invalid = []
    minx, miny, maxx, maxy = boundary.bounds
    for number in range(parquet.num_row_groups):
        metadata = parquet.metadata.row_group(number)
        columns = {metadata.column(i).path_in_schema: metadata.column(i) for i in range(metadata.num_columns)}
        statistics = [columns['geometry_bbox.' + field].statistics for field in ('xmin', 'ymin', 'xmax', 'ymax')]
        known = all(s is not None and s.has_min_max and all(isinstance(v, (int, float)) and math.isfinite(v)
                    for v in (s.min, s.max)) for s in statistics)
        if known and (statistics[0].min > maxx + .0001 or statistics[2].max < minx - .0001
                      or statistics[1].min > maxy + .0001 or statistics[3].max < miny - .0001):
            continue
        # Read complete row groups, including every feature the acquisition
        # rejected with its float32 per-feature bounding-box prefilter.
        offsets = [(min(c.data_page_offset, c.dictionary_page_offset) if c.dictionary_page_offset else c.data_page_offset,
                    c.total_compressed_size) for c in columns.values()]
        start = min(offset for offset, _ in offsets)
        end = max(offset + length for offset, length in offsets)
        source.acquire(start, end - start)
        rows = parquet.read_row_group(number, use_threads=False).to_pylist()
        inspected_rows += len(rows)
        matches = 0
        for row in rows:
            geometry = from_wkb(row['geometry']) if row.get('geometry') else None
            if geometry is None or geometry.is_empty or geometry.geom_type not in ('Polygon', 'MultiPolygon'):
                null_or_invalid.append(row.get('feature_id')); continue
            predicate = geometry if geometry.is_valid else make_valid(geometry)
            if not predicate.intersects(boundary): continue
            identity = row['feature_id']
            assert identity not in expected, 'Repeated original feature identity'
            expected[identity] = row
            matches += 1
        groups.append({'rowGroup': number, 'originalRowsInspected': len(rows), 'wholeGeometryMatches': matches})
        print(json.dumps({'rowGroup': number, 'inspectedRows': inspected_rows, 'matched': len(expected)}), flush=True)
    actual_path = directory / (town_id + '-source.parquet')
    actual_rows = pq.read_table(actual_path).to_pylist()
    actual = {row['feature_id']: row for row in actual_rows}
    assert len(actual) == len(actual_rows), 'Duplicate exported identity'
    missing, extra = sorted(set(expected) - set(actual)), sorted(set(actual) - set(expected))
    assert not missing and not extra, f'Source selection differs: {len(missing)} missing, {len(extra)} extra'
    changed = [key for key in expected if expected[key] != actual[key]]
    assert not changed, f'Original WKB/attribute bytes differ for {len(changed)} records'
    geo_path = directory / (town_id + '-source.geojson.gz')
    geojson = json.loads(gzip.decompress(geo_path.read_bytes()))
    assert len(geojson['features']) == len(expected)
    for feature in geojson['features']:
        source_row = expected[feature['id']]
        assert from_wkb(source_row['geometry']).equals_exact(shape(feature['geometry']), 0), 'GeoJSON rewrote geometry'
        assert feature['properties'] == {k: v for k, v in source_row.items() if k not in ('geometry', 'geometry_bbox')}
    project = Transformer.from_crs(4617, 26910, always_xy=True).transform
    metric_boundary = transform(project, boundary)
    ordered = sorted(actual)
    geometries = [transform(project, from_wkb(actual[key]['geometry'])) for key in ordered]
    tree = STRtree(geometries)
    overlaps = []
    for i, geometry in enumerate(geometries):
        for j_value in tree.query(geometry, predicate='intersects'):
            j = int(j_value)
            if j <= i: continue
            area = geometry.intersection(geometries[j]).area
            if area > .01:
                overlaps.append({'a': ordered[i], 'b': ordered[j], 'areaSquareMetres': area,
                                 'smallerFootprintFraction': area / min(geometry.area, geometries[j].area)})
    ranges = []
    for key, geometry in zip(ordered, geometries):
        row = actual[key]
        assert all(math.isfinite(row[field]) for field in ('heightmin', 'heightmax', 'elevmin', 'elevmax', 'bldgarea'))
        assert 0 <= row['heightmin'] <= row['heightmax'] and row['elevmin'] <= row['elevmax']
        ranges.append({'id': key, 'areaSquareMetres': geometry.area, 'heightMaxMetres': row['heightmax'],
                       'groundRangeMetres': row['elevmax'] - row['elevmin'], 'sourceAreaSquareMetres': row['bldgarea']})
    quality = Counter(actual[key]['qltylvl_en'] for key in ordered)
    report = {'schemaVersion': 1, 'scope': 'Independent source-selection and geometry preservation audit; not finished-town acceptance',
              'townId': town_id, 'sourceETag': source.etag, 'sourceCRS': 'EPSG:4617',
              'sourceRowsInspected': inspected_rows, 'rowGroups': groups, 'selectedCount': len(expected),
              'missingIds': missing, 'extraIds': extra, 'changedSourceRecords': changed,
              'unusableSourceRecordsInCandidateGroups': null_or_invalid, 'exactGeojsonGeometryAndAttributes': True,
              'qualityLevels': dict(quality), 'metricAnalysisCRS': 'EPSG:26910',
              'multiPolygonFeatures': sum(g.geom_type == 'MultiPolygon' for g in geometries),
              'crossBoundaryFeatures': sum(not boundary.covers(from_wkb(actual[key]['geometry'])) for key in ordered),
              'overlapPairs': len(overlaps), 'substantialOverlapPairs': sum(p['smallerFootprintFraction'] > .5 for p in overlaps),
              'largestOverlapPairs': sorted(overlaps, key=lambda x: x['areaSquareMetres'], reverse=True)[:30],
              'largestFootprints': sorted(ranges, key=lambda x: x['areaSquareMetres'], reverse=True)[:20],
              'largestGroundRanges': sorted(ranges, key=lambda x: x['groundRangeMetres'], reverse=True)[:20],
              'inputHashes': {str(p.relative_to(ROOT)): sha(p) for p in (inventory_path, boundary_path, actual_path, geo_path)},
              'acquiredBytesThisAudit': source.acquired_bytes,
              'transientAcquisitionFailures': source.transient_failures,
              'limitations': ['This checks complete selection from the versioned official source, not present-day completeness of the source itself.',
                             'Row-group rejection relies on official source metadata extents with a float32 safety allowance.',
                             'Source observations are from 2016 and 2018–2019; later construction/demolition is not inferred.',
                             'NRCan height extrema are classified-point observations; they do not necessarily identify walls or roof surfaces.',
                             'The optimized source may retain overlapping footprints, missing courtyards and imperfect LiDAR classification.',
                             'Vertical datum conversion, reconstructed exteriors, public roads, collision and browser quality need separate evidence.'],
              'releaseAcceptance': False}
    evidence = ROOT / 'evidence/buildings'
    evidence.mkdir(parents=True, exist_ok=True)
    (evidence / (town_id + '-source-audit.json')).write_text(json.dumps(report, indent=2) + '\n')
    fig, axes = plt.subplots(1, 3, figsize=(18, 8.5), dpi=120)
    panels = [('Complete municipal boundary', None), ('Horseshoe Bay source footprints', (-123.29, 49.369, -123.267, 49.385)),
              ('Eastern municipal buildings', (-123.151, 49.316, -123.12, 49.335))]
    polygons = [list(p.exterior.coords) for g in geometries for p in (list(g.geoms) if g.geom_type == 'MultiPolygon' else [g])]
    for axis, (title, box) in zip(axes, panels):
        axis.add_collection(PolyCollection(polygons, facecolor='#236a72', edgecolor='#123c43', linewidth=.12))
        boundaries = list(metric_boundary.geoms) if metric_boundary.geom_type == 'MultiPolygon' else [metric_boundary]
        for b in boundaries:
            x, y = b.exterior.xy; axis.plot(x, y, color='#bc6e2c', linewidth=1)
        bounds = metric_boundary.bounds if box is None else transform(project, shape({'type': 'Polygon', 'coordinates': [[
            [box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]], [box[0], box[1]]]]})).bounds
        axis.set_xlim(bounds[0], bounds[2]); axis.set_ylim(bounds[1], bounds[3]); axis.set_aspect('equal')
        axis.set_title(title, fontsize=11); axis.set_xlabel('NAD83 UTM zone 10N easting (m)'); axis.ticklabel_format(style='plain')
        axis.tick_params(labelsize=7); axis.set_facecolor('#edf1ee'); axis.grid(alpha=.16)
    axes[0].set_ylabel('Northing (m)')
    fig.suptitle(f'West Vancouver • {len(expected):,} preserved NRCan source footprints', fontsize=16)
    fig.text(.5, .02, 'Source selection audit only. Footprint age, classification and heights require reconstruction review. No public basemap or invented buildings.',
             ha='center', fontsize=9)
    fig.tight_layout(rect=(0, .1, 1, .93))
    fig.savefig(evidence / (town_id + '-source-map.png'))
    plt.close(fig)
    source.close()
    print(json.dumps({'inspectedRows': inspected_rows, 'selected': len(expected), 'overlapPairs': len(overlaps),
                      'substantialOverlaps': report['substantialOverlapPairs'], 'sourceSelectionMatches': True}), flush=True)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--town-id', required=True)
    args = parser.parse_args()
    run(args.town_id)
