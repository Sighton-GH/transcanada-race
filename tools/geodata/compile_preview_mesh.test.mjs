import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('./compile_preview_mesh.mjs', import.meta.url));

function meshWindow(ground) {
  // Longitude metres at the equator; a straight 40 m synthetic road.
  const points = [0, 10, 20, 30, 40].map(chainage => ({
    lon: chainage / 111319.49079327357, lat: 0, height: 24, chainage, width: 8,
    structure: 'road', sourceId: 'synthetic-estimate',
  }));
  const route = {
    schemaVersion: 1, id: 'synthetic-estimate', title: 'Straight test road', fullRouteComplete: false,
    elevationStatus: 'synthetic', sourceIds: ['synthetic-estimate'], origin: {lon: 0, lat: 0, height: 24}, points,
  };
  const child = spawnSync(process.execPath, [tool, '--road-window'], {
    input: JSON.stringify({route, seam: 20, ground}), encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

test('compares joined road meshes with independently framed native terrain, including both end caps', () => {
  const result = meshWindow([{origin: {lon: 0, lat: 0, height: 20}, surface: {
    positions: [-10, 2, -10, 60, 2, -10, -10, 2, 10, 60, 2, 10],
    indices: [0, 2, 1, 1, 2, 3],
  }}]);
  assert.deepEqual(result.tiles.map(tile => [tile.startChainage, tile.endChainage]), [[0, 20], [20, 40]]);
  assert.notEqual(result.tiles[0].origin.lon, result.tiles[1].origin.lon);
  assert.ok(result.roadSeamGapMetres < .002);
  assert.deepEqual(result.reversedTriangles, []);
  assert.equal(result.probes.length, 15);
  for (const probe of result.probes) {
    assert.equal(probe.sourceId, 'synthetic-estimate');
    assert.ok(Math.abs(probe.terrainMinusRoadMetres + 2) < .001, JSON.stringify(probe));
  }
});

test('reports missing terrain rather than substituting the estimated road for it', () => {
  const result = meshWindow([]);
  assert.ok(result.probes.every(probe => probe.terrainUpMetres === null
    && probe.terrainMinusRoadMetres === null && probe.roadUpMetres !== null));
});
