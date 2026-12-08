#!/usr/bin/env python3
"""Acquire complete municipal building-footprint selections from NRCan.

Use the official adopted municipality polygon, preserve whole intersecting
footprints and source attributes, and never replace it with a corridor radius.
The output remains a source inventory, not a certified playable town package.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import gzip
import hashlib
import json
import math
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
from shapely import from_wkb, make_valid
from shapely.geometry import mapping, shape

from http_ranges import RangeArchive

ROOT = Path(__file__).resolve().parents[2]
SOURCE = 'https://ftp.maps.canada.ca/pub/nrcan_rncan/extraction/auto_building/auto_building_opti_2/auto_building_opti_2.parquet'
CATALOGUE = 'https://open.canada.ca/data/en/dataset/7a5cda52-c7df-427f-9ced-26f19a8a64d6'
LICENCE = 'https://open.canada.ca/en/open-government-licence-canada'


def digest(data: bytes) -> str: return hashlib.sha256(data).hexdigest()


def read_json(path: Path):
    raw = path.read_bytes()
    return json.loads(gzip.decompress(raw) if path.suffix == '.gz' else raw)


def bbox_intersects(a, b, padding=0.0):
    # Missing or malformed lookup metadata must not exclude source geometry.
    if len(a) != 4 or any(not isinstance(value, (int, float)) or not math.isfinite(value) for value in a):
        return True
    return a[0] <= b[2] + padding and a[2] >= b[0] - padding and a[1] <= b[3] + padding and a[3] >= b[1] - padding


def select_whole_footprints(rows: list[dict], boundary):
    selected, repaired_predicates, invalid = [], [], []
    for row in rows:
        geometry = from_wkb(row['geometry']) if row.get('geometry') else None
        identifier = row.get('feature_id')
        if geometry is None or geometry.is_empty or geometry.geom_type not in ('Polygon', 'MultiPolygon'):
            invalid.append(identifier)
            continue
        predicate_geometry = geometry if geometry.is_valid else make_valid(geometry)
        if predicate_geometry.intersects(boundary):
            selected.append(row)
            if not geometry.is_valid:
                repaired_predicates.append(identifier)
    return selected, repaired_predicates, invalid


def column_span(group, indices):
    spans = []
    for index in indices:
        column = group.column(index)
        start = min(column.data_page_offset, column.dictionary_page_offset) if column.dictionary_page_offset else column.data_page_offset
        spans.append((start, start + column.total_compressed_size))
    return min(a for a, _ in spans), max(b for _, b in spans)


def row_group_bounds(group, columns):
    stats = {key: group.column(columns['geometry_bbox.' + key]).statistics for key in ('xmin', 'ymin', 'xmax', 'ymax')}
    if any(value is None or not value.has_min_max or not all(isinstance(bound, (int, float)) and math.isfinite(bound) for bound in (value.min, value.max)) for value in stats.values()):
        return None  # Unknown coverage must be read, never silently excluded.
    return (stats['xmin'].min, stats['ymin'].min, stats['xmax'].max, stats['ymax'].max)


def clean_json(value, conversions):
    if isinstance(value, float) and not math.isfinite(value):
        conversions['nonfinitePropertyToNull'] += 1
        return None
    if isinstance(value, dict): return {key: clean_json(item, conversions) for key, item in value.items()}
    if isinstance(value, (list, tuple)): return [clean_json(item, conversions) for item in value]
    return value


def acquire(boundary_path: Path, boundary_property: str, boundary_id: str, town_id: str,
            output_root: Path, cache_root: Path, budget_bytes=256 * 1024**2):
    document = read_json(boundary_path)
    if document.get('crs', {}).get('properties', {}).get('name') not in ('EPSG:4617', 'urn:ogc:def:crs:EPSG::4617'):
        raise ValueError('Adopted boundary must explicitly use the source EPSG:4617 coordinates')
    matches = [feature for feature in document['features'] if str(feature['properties'].get(boundary_property)) == boundary_id]
    if len(matches) != 1: raise ValueError('Municipality boundary selection must be unique')
    feature = matches[0]
    boundary = shape(feature['geometry'])
    if not boundary.is_valid or boundary.is_empty or boundary.geom_type not in ('Polygon', 'MultiPolygon'):
        raise ValueError('Adopted municipality boundary needs explicit repair/review')
    source = RangeArchive(SOURCE, cache_root, budget_bytes=budget_bytes)
    parquet = pq.ParquetFile(source)
    geo = json.loads(parquet.metadata.metadata[b'geo'])
    if geo['columns']['geometry']['crs']['id'] != {'authority': 'EPSG', 'code': 4617}:
        raise ValueError('Review a changed source coordinate reference before acquisition')
    columns = {parquet.metadata.row_group(0).column(i).path_in_schema: i for i in range(parquet.metadata.row_group(0).num_columns)}
    bbox_indices = [columns['geometry_bbox.' + name] for name in ('xmin', 'ymin', 'xmax', 'ymax')]
    selected, considered, populated, repaired, invalid = [], [], [], [], []
    # The source bbox columns are float32. Expand only candidate lookup by11m
    # (0.0001 degrees); the final predicate uses full-precision source geometry.
    for number in range(parquet.metadata.num_row_groups):
        group = parquet.metadata.row_group(number)
        bounds = row_group_bounds(group, columns)
        if bounds is not None and not bbox_intersects(bounds, boundary.bounds, .0001): continue
        considered.append(number)
        start, end = column_span(group, bbox_indices)
        source.acquire(start, end - start)
        boxes = parquet.read_row_group(number, columns=['geometry_bbox'], use_threads=False).column(0).to_pylist()
        candidates = [i for i, box in enumerate(boxes) if box is None or bbox_intersects((box['xmin'], box['ymin'], box['xmax'], box['ymax']), boundary.bounds, .0001)]
        if not candidates: continue
        start, end = column_span(group, range(group.num_columns))
        source.acquire(start, end - start)
        table = parquet.read_row_group(number, use_threads=False).take(pa.array(candidates, type=pa.int64()))
        rows, repaired_ids, invalid_ids = select_whole_footprints(table.to_pylist(), boundary)
        selected.extend(rows); repaired.extend(repaired_ids); invalid.extend(invalid_ids)
        populated.append({'rowGroup': number, 'bboxCandidates': len(candidates), 'polygonMatches': len(rows)})
        print(json.dumps({'town': town_id, 'rowGroup': number, 'acquiredBytes': source.acquired_bytes, 'selectedBuildings': len(selected)}), flush=True)
    if not selected: raise ValueError('No source building coverage found; do not generate an empty finished town')
    ids = [row['feature_id'] for row in selected]
    if len(ids) != len(set(ids)): raise ValueError('Duplicate footprint identities need reconciliation')
    selected.sort(key=lambda row: row['feature_id'])
    output_root.mkdir(parents=True, exist_ok=True)
    raw_path = output_root / (town_id + '-source.parquet')
    pq.write_table(pa.Table.from_pylist(selected, schema=parquet.schema_arrow), raw_path, compression='zstd', version='2.6')
    conversions = Counter()
    features = [{'type': 'Feature', 'id': row['feature_id'],
                 'properties': clean_json({key: value for key, value in row.items() if key not in ('geometry', 'geometry_bbox')}, conversions),
                 'geometry': mapping(from_wkb(row['geometry']))} for row in selected]
    export = {'type': 'FeatureCollection', 'name': town_id + '-nrcan-source',
              'crs': {'type': 'name', 'properties': {'name': 'EPSG:4617'}}, 'features': features}
    text = json.dumps(export, separators=(',', ':'), allow_nan=False).encode()
    geo_path = output_root / (town_id + '-source.geojson.gz')
    geo_path.write_bytes(gzip.compress(text, compresslevel=9, mtime=0))
    def ranged(key):
        values = [row[key] for row in selected if isinstance(row.get(key), (int, float)) and math.isfinite(row[key])]
        return {'minimum': min(values) if values else None, 'maximum': max(values) if values else None,
                'missing': len(selected) - len(values), 'negative': sum(value < 0 for value in values)}
    report = {'schemaVersion': 1, 'townId': town_id, 'acquiredUtc': datetime.now(timezone.utc).isoformat(),
              'sourceUrl': SOURCE, 'sourceCatalogue': CATALOGUE, 'sourceEtag': source.etag,
              'sourceBytes': source.size, 'sourceLastModified': source.last_modified,
              'sourceRows': parquet.metadata.num_rows, 'sourceRowGroups': parquet.metadata.num_row_groups,
              'sourceCRS': 'EPSG:4617', 'license': LICENCE,
              'attribution': 'Contains information licensed under the Open Government Licence – Canada.',
              'boundary': {'path': str(boundary_path.relative_to(ROOT)), 'sha256': digest(boundary_path.read_bytes()),
                           'idProperty': boundary_property, 'id': boundary_id, 'properties': feature['properties'], 'bbox': list(boundary.bounds)},
              'selection': 'All whole source footprints intersecting the complete adopted municipality polygon; no corridor radius or geometry clipping.',
              'rowGroupsConsidered': considered, 'rowGroupsWithCandidates': populated,
              'featureCount': len(selected), 'fullGeometryPreserved': True,
              'invalidGeometryPredicateRepairs': repaired, 'invalidOrEmptyCandidateIds': invalid,
              'fields': {key: ranged(key) for key in ('heightmin', 'heightmax', 'elevmin', 'elevmax', 'bldgarea')},
              'qualityLevels': dict(Counter(str(row.get('qltylvl')) for row in selected)),
              'providerCodes': dict(Counter(str(row.get('provider')) for row in selected)),
              'sourceDateRanges': sorted(set((str(row.get('datemin')), str(row.get('datemax'))) for row in selected)),
              'jsonConversions': dict(conversions), 'acquiredBytesThisRun': source.acquired_bytes,
              'transientAcquisitionFailures': source.transient_failures,
              'rangeArchiveIndex': str((source.cache / 'index.json').relative_to(ROOT)),
              'outputs': [{'path': str(path.relative_to(ROOT)), 'bytes': path.stat().st_size, 'sha256': digest(path.read_bytes())} for path in (raw_path, geo_path)],
              'uncompressedGeojsonSha256': digest(text),
              'renderedBuildings': False, 'fullTownPlayable': False, 'releaseAcceptance': False,
              'remaining': ['Independent completeness/source-quality review', 'Vertical datum reconciliation',
                            'Credible region-specific exterior reconstruction', 'Public street/terrain/collision integration', 'Actual browser visual/drive acceptance']}
    (output_root / (town_id + '-inventory.json')).write_text(json.dumps(report, indent=2) + '\n')
    source.close()
    print(json.dumps({'town': town_id, 'featureCount': len(selected), 'rawBytes': raw_path.stat().st_size, 'geojsonGzipBytes': geo_path.stat().st_size, 'acquiredBytes': report['acquiredBytesThisRun']}), flush=True)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--boundary-file', default='assets/geodata/bc-municipal-boundaries-source.geojson.gz')
    parser.add_argument('--boundary-property', default='LGL_ADMIN_AREA_ID')
    parser.add_argument('--boundary-id', required=True)
    parser.add_argument('--town-id', required=True)
    parser.add_argument('--budget-mib', type=int, default=256)
    args = parser.parse_args()
    if not args.town_id or any(character not in 'abcdefghijklmnopqrstuvwxyz0123456789-' for character in args.town_id): raise ValueError('Invalid town identifier')
    acquire(ROOT / args.boundary_file, args.boundary_property, args.boundary_id, args.town_id,
            ROOT / 'assets/geodata/town-buildings', ROOT / 'assets/geodata/building-sources/nrcan-range-archive', args.budget_mib * 1024**2)
