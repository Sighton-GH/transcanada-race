import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HOPE_HIGHWAY_1_OSM_ROADSIDE } from '../../src/world/generated/hope-highway-1-osm-roadside';
import type { OsmRoadsideData } from '../../src/world/osm-roadside';

// Test the exact roadside inventory the game currently references, including
// its integrity descriptor. Regeneration intentionally changes the asset name;
// keep all feature IDs and physical/visual assertions in the tests themselves.
export function loadHopeRoadsideFixture(): OsmRoadsideData {
  const { routeId, asset } = HOPE_HIGHWAY_1_OSM_ROADSIDE;
  if (!asset) throw new Error('Hope roadside asset is missing from the generated inventory');
  const bytes = readFileSync('assets/geodata/hope-drive' + asset.url);
  if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256)
    throw new Error('Hope roadside fixture does not match its generated integrity descriptor');
  const data = JSON.parse(bytes.toString('utf8')) as OsmRoadsideData;
  if (data.schema !== 'tcr-osm-roadside/1' || data.routeId !== routeId)
    throw new Error('Hope roadside fixture has an unexpected schema or route');
  return data;
}
