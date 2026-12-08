import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { terrainSurface } from './compile_terrain_mesh.mjs';

const meshPath = fileURLToPath(new URL('./compile_terrain_mesh.mjs', import.meta.url));

const positionsA = [
  0, 10, 0,
  30, 11, 0,
  0, 12, 30,
  30, 13, 30,
];
const positionsB = [
  120, 40, -80,
  150, 41, -80,
  120, 42, -50,
  150, 43, -50,
];

function terrain(positions, overrides = {}) {
  return {
    schemaVersion: 1,
    id: 'synthetic-terrain',
    sourceId: 'synthetic-fixture',
    origin: { lon: -123.1, lat: 49.3, height: 10 },
    columns: 2,
    rows: 2,
    positions,
    waterLevelLocal: -4,
    heightDatum: 'synthetic local east/up/north',
    nativeResolutionMetres: 30,
    renderGridSpacingMetres: [30, 30],
    ...overrides,
  };
}

test('ground-only 2x2 surface preserves positions, winding and row-major UV order', () => {
  const input = terrain(positionsA);
  const surface = terrainSurface(input, [1000, 2000]);
  assert.equal(surface.kind, 'terrain');
  assert.deepEqual(surface.positions, positionsA);
  assert.deepEqual(surface.indices, [0, 2, 1, 1, 2, 3]);
  assert.deepEqual(surface.uvs, [
    1000 / 600, 2000 / 600,
    1030 / 600, 2000 / 600,
    1000 / 600, 2030 / 600,
    1030 / 600, 2030 / 600,
  ]);
  assert.ok(Math.abs(surface.uvs[2] - surface.uvs[0] - 30 / 600) < 1e-12);
  assert.ok(Math.abs(surface.uvs[5] - surface.uvs[1] - 30 / 600) < 1e-12);
});

test('independently anchored adjacent patches share the same projected edge UVs', () => {
  const west = terrainSurface(terrain(positionsA), [1000, 2000]);
  const east = terrainSurface(terrain(positionsB), [1030, 2000]);
  assert.notDeepEqual(east.positions, west.positions);
  for (const [westVertex, eastVertex] of [[1, 0], [3, 2]]) {
    assert.equal(west.uvs[westVertex * 2], east.uvs[eastVertex * 2]);
    assert.equal(west.uvs[westVertex * 2 + 1], east.uvs[eastVertex * 2 + 1]);
  }
});

test('CLI accepts stdin JSON and writes only the surface JSON', () => {
  const input = { terrain: terrain(positionsA), uvOrigin: [1000, 2000] };
  const expected = JSON.stringify(terrainSurface(input.terrain, input.uvOrigin));
  const child = spawnSync(process.execPath, [meshPath], {
    input: JSON.stringify(input), encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  assert.equal(child.stdout, expected);
});

test('invalid dimensions, non-finite heights and projected UV origins reject', () => {
  assert.throws(() => terrainSurface(terrain(positionsA.slice(0, -3)), [1000, 2000]), /Invalid terrain package/);
  const nanPositions = [...positionsA];
  nanPositions[1] = Number.NaN;
  assert.throws(() => terrainSurface(terrain(nanPositions), [1000, 2000]), /Invalid terrain package/);
  assert.throws(() => terrainSurface(terrain(positionsA), [1000]), /Invalid projected terrain UV origin/);
  assert.throws(() => terrainSurface(terrain(positionsA), [1000, Number.POSITIVE_INFINITY]),
    /Invalid projected terrain UV origin/);
  assert.throws(() => terrainSurface(terrain(positionsA, { renderGridSpacingMetres: [0, 30] }), [1000, 2000]),
    /Invalid terrain package/);
});
