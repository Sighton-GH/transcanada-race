import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('./compile_preview_mesh.mjs', import.meta.url));

function runWindow(route, seam, ground, interval) {
  const child = spawnSync(process.execPath, [tool, '--road-window'], {
    input: JSON.stringify({route, seam, ground, interval}), encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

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
  return runWindow(route, 20, ground);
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

test('clips joined road edges next to an exact source bend without folding a short strip', () => {
  const turn = Math.PI / 4;
  const points = [[0, 0, 0], [10, 0, 10], [20, 10 * Math.sin(turn), 10 + 10 * Math.cos(turn)],
    [30, 20 * Math.sin(turn), 10 + 20 * Math.cos(turn)]].map(([chainage, x, z]) => ({
    lon: x / 111319.49079327357, lat: z / 110574.27582159436, height: 24,
    chainage, width: chainage < 10 ? 8 : 10, structure: 'road', sourceId: chainage < 10 ? 'approach' : 'exit',
  }));
  const route = {
    schemaVersion: 1, id: 'bend', title: 'Synthetic bend', fullRouteComplete: false, elevationStatus: 'synthetic',
    sourceIds: ['approach', 'exit'], origin: {lon: 0, lat: 0, height: 24}, points,
  };
  const result = runWindow(route, 9.9, [], [3, 28]);
  assert.deepEqual(result.tiles.map(tile => [tile.startChainage, tile.endChainage]), [[3, 9.9], [9.9, 28]]);
  assert.ok(result.roadSeamGapMetres < 2e-6);
  assert.deepEqual(result.reversedTriangles, []);
  assert.equal(result.probes.filter(row => row.chainageMetres === 10 && row.sourceId === 'exit').length, 3);
  assert.ok(result.probes.every(row => row.roadUpMetres !== null));
});
