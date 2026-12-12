import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { hopePreviewPrefetch } from '../src/app/swept-collision-span';
import { loadWorld } from '../src/world/load-world';
import { assertNationalSeam, nationalCollisionBlockers, parseNationalManifest, parseNationalTile, type NationalTileData } from '../src/world/national-data';
import { HOPE_COLLISION_CAP_M, HOPE_SCORING_CHAINAGE_M, validateWorldManifest, type WorldManifest } from '../src/world/route';

const read = (path: string) => readFileSync('assets/geodata/hope-drive/' + path);
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const world: WorldManifest = JSON.parse(read('world/route-manifest.json').toString());

it('G02/G22 keeps the driving reconstruction isolated and checksum-bound', async () => {
  expect(() => validateWorldManifest(world)).toThrow(/streaming index/);
  for (const changed of [
    {...world, totalLength: world.totalLength - .001},
    {...world, route: {...world.route, startChainage: 1}},
    {...world, route: {...world.route, sha256: '0'.repeat(64)}},
    {...world, terrain: {...world.terrain!, sha256: '0'.repeat(64)}},
  ]) expect(() => validateWorldManifest(changed, 'hope-preview')).toThrow(/streaming index/);
  const { route, chapterIndex } = await loadWorld(async url => new Response(Uint8Array.from(read(String(url).slice(1)))), 'hope-preview');
  expect(chapterIndex).toBeUndefined();
  expect(route.data).toMatchObject({productionReady: false, collisionReady: false, roadSurfaceVerified: false});
  expect(route.data.chapterFinish).toBeUndefined();
  expect(route.length).toBe(HOPE_COLLISION_CAP_M);
  const knots = new Set(route.points.map(p => p.chainage));
  expect([0, 25000, 50000, 75000, 100000, 125000, 150000, HOPE_SCORING_CHAINAGE_M].every(m => knots.has(m))).toBe(true);
  const actor = {startChainage: 100, endChainage: 1200};
  const demand = {chainage: 300, velocityMps: 20, latencySeconds: 4, brakingDecelerationMps2: 1, actorSpans: [actor]};
  expect(hopePreviewPrefetch(route, demand).actorSpans).toEqual([actor, {startChainage: 0, endChainage: 700}]);
  expect(hopePreviewPrefetch(route, {...demand, chainage: route.length}).actorSpans?.at(-1)?.endChainage).toBe(route.length);
});

it('G03/G06 checks every Hope pilot tile, including checksum, seam and readiness', () => {
  const report = JSON.parse(read('report.json').toString());
  expect(digest(read('world/route-manifest.json'))).toBe(report.worldSha256);
  const raw = read('world/stream-pilot/manifest.json');
  expect(digest(raw)).toBe(report.streamSha256);
  const index = parseNationalManifest(JSON.parse(raw.toString()));
  expect(index.canonicalLengthMetres).toBe(HOPE_COLLISION_CAP_M);
  expect(index.tileCount).toBe(78);
  let last: Readonly<NationalTileData> | undefined;
  for (const ref of index.tiles) {
    expect(ref.path).toBe('world/stream-pilot/tile-' + ref.sha256 + '.bin');
    const bytes = read(ref.path);
    expect(bytes.length).toBe(ref.bytes);
    expect(digest(bytes)).toBe(ref.sha256);
    const data = gunzipSync(bytes, {maxOutputLength: ref.contentBytes});
    expect(digest(data)).toBe(ref.contentSha256);
    const next = parseNationalTile(JSON.parse(data.toString()), ref, index);
    expect(nationalCollisionBlockers(index, ref, next)).toContain('Development national pilot is disabled');
    expect(nationalCollisionBlockers(index, ref, next, true)).toEqual([]);
    if (last) assertNationalSeam(last, next);
    last = next;
  }
});
