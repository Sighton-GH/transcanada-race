import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState, getVehicleDefinition } from '../src/vehicles';
import { loadWorld } from '../src/world/load-world';
import { HOPE_SOURCE_SHA256, NATIONAL_SAMPLE_FIELDS, parseNationalManifest, type NationalManifest } from '../src/world/national-data';
import { HOPE_COLLISION_CAP_M as cap, HOPE_SCORING_CHAINAGE_M as line, MAX_CHAPTER_INDEX_BYTES,
  validateRoute, validateWorldManifest, WorldRoute, type RoutePackage, type WorldManifest } from '../src/world/route';

const digest = (body: string | Uint8Array) => createHash('sha256').update(body).digest('hex');
const bytes = gunzipSync(readFileSync('assets/geodata/hope-chapter/route.json.gz'));
const offline: RoutePackage = JSON.parse(bytes.toString());
const bootstrap: WorldManifest = JSON.parse(readFileSync('public/world/route-manifest.json', 'utf8'));

// Test-only transport descriptors. No collision packages are manufactured or served here.
function fixture(route: RoutePackage = {...offline, id: 'synthetic-contract-only', productionReady: true,
  collisionReady: true, roadSurfaceVerified: true}) {
  const payload = JSON.stringify(route);
  const world: WorldManifest = {...bootstrap, totalLength: cap, route: {...bootstrap.route,
    id: route.id, url: '/world/test-route.json', endChainage: cap, bytes: Buffer.byteLength(payload), sha256: digest(payload)}};
  const tiles = Array.from({length: Math.ceil(cap / 500)}, (_, i) => {
    const sha256 = digest(String(i));
    return {id: 'test-' + i, startChainage: i * 500, endChainage: Math.min(cap, (i + 1) * 500),
      sampleCount: 51, sourceSectionCount: 1, productionReady: true, collisionReady: true,
      path: 'world/packages/hope-tile-' + sha256 + '.bin', sha256, bytes: 100, contentBytes: 200,
      contentSha256: digest('content-' + i), encoding: 'gzip' as const};
  });
  const index: NationalManifest = {schemaVersion: 1, kind: 'verified-national-world-manifest', pilotMeshSchema: 2,
    fullRouteComplete: false, productionReady: true, publicRuntimeManifest: true, canonicalLengthMetres: cap,
    candidateContentSha256: HOPE_SOURCE_SHA256, maximumGeometrySpacingMetres: 10, tileCount: tiles.length,
    totalPackageBytes: 100 * tiles.length, tiles, chapter: {kind: 'hope-water-avenue', scoringChainageM: line,
      routeSha256: world.route.sha256, terrainSha256: world.terrain!.sha256}};
  function serve(corrupt = false) {
    const json = JSON.stringify(index), sha256 = digest(json);
    world.chapterIndex = {url: '/world/packages/hope-index-' + sha256 + '.json', sha256, bytes: Buffer.byteLength(json)};
    return vi.fn<typeof fetch>(async (input, init) => {
      if (input === '/world/route-manifest.json') return Response.json(world);
      if (input === world.route.url) return new Response(payload);
      if (input === world.terrain!.url) return new Response(Uint8Array.from(readFileSync('public' + input)));
      if (input === world.chapterIndex!.url) {
        expect(init).toMatchObject({redirect: 'error', mode: 'same-origin'});
        return new Response(corrupt ? json.replace('test-0', 'test-X') : json);
      }
      throw new Error('Unexpected request');
    });
  }
  return {world, index, tiles, serve};
}

describe('G02/G03/G22/G24 Horseshoe Bay to Hope', () => {
  it('walks the offline route through six checkpoints, Douglas Street and the runout without enabling play', async () => {
    const report = JSON.parse(readFileSync('assets/geodata/hope-chapter/report.json', 'utf8'));
    expect(digest(bytes)).toBe(report.route.sha256);
    expect(report.canonicalRouteSha256).toBe(HOPE_SOURCE_SHA256);
    const route = new WorldRoute(offline);
    expect(route.points).toHaveLength(11494);
    for (let station = 25000; station <= 150000; station += 25000) {
      expect(route.points.some(p => p.chainage === station)).toBe(true);
    }
    expect(route.data.chapterFinish?.scoringChainageM).toBe(line);
    expect(route.length - line).toBe(90);
    expect(route.fullRouteComplete).toBe(false);
    await expect(loadWorld(fixture(offline).serve())).rejects.toThrow(/Offline Hope/);
  });

  it('rejects a shifted finish, altered approach identity, offset or shortened pavement', () => {
    const points = offline.points.slice(), knot = points.findIndex(p => p.chainage === line);
    expect(() => validateRoute({...offline, chapterFinish: {...offline.chapterFinish!, scoringChainageM: cap}})).toThrow(/Hope/);
    expect(() => validateRoute({...offline, nationalChainageOffsetMetres: 1})).toThrow(/Hope/);
    expect(() => validateRoute({...offline, points: points.slice(0, -1)})).toThrow(/Hope/);
    points[knot - 1] = {...points[knot - 1]!, sourceId: 'wrong'};
    expect(() => validateRoute({...offline, points})).toThrow(/Hope/);
  });

  it('loads one immutable index beyond the pilot size limit without preloading tile bodies', async () => {
    const {serve, world} = fixture();
    expect(() => validateWorldManifest(world)).toThrow(/requires a streaming index/);
    const fetcher = serve();
    const result = await loadWorld(fetcher);
    expect(result.chapterIndex?.tiles).toHaveLength(343);
    expect(Object.isFrozen(result.chapterIndex!.tiles[0])).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(world.chapterIndex!.bytes).toBeGreaterThan(65536);
    world.chapterIndex!.bytes = MAX_CHAPTER_INDEX_BYTES + 1;
    expect(() => validateWorldManifest(world)).toThrow(/index descriptor/);
  });

  it('rejects a checksum mismatch and independently rehashed mixed route and terrain indices', async () => {
    const {serve, index} = fixture();
    await expect(loadWorld(serve(true))).rejects.toThrow(/checksum/);
    for (const key of ['routeSha256', 'terrainSha256'] as const) {
      const original = index.chapter![key];
      index.chapter![key] = digest('other');
      await expect(loadWorld(serve())).rejects.toThrow(/does not match/);
      index.chapter![key] = original;
    }
  });

  it('uses installed collision instead of the opening water plane at distant stations', async () => {
    const physics = await PhysicsWorld.create(null, null, createVehicleState('atlas-v16'));
    const route = new WorldRoute(offline);
    try {
      for (const station of [25000, 50000, line]) {
        const {x, y, z} = route.sample(station);
        const surface = physics.addSurface({positions: new Float32Array([0,0,0, 0,0,1, 1,0,0]),
          indices: new Uint32Array([0,1,2])}, {x, y, z});
        expect(physics.belowRecoveryFloor(y, -13, false)).toBe(true);
        expect(physics.belowRecoveryFloor(y, -13, true)).toBe(false);
        expect(physics.belowRecoveryFloor(y - 4, -13, true)).toBe(true);
        physics.removeSurface(surface);
      }
    } finally { physics.dispose(); }
  });

  it('installs only a matching framed tile and holds on a missing neighbour', async () => {
    const {serve, index, tiles, world} = fixture();
    const points = offline.points.slice(0, 7);
    const end = points.at(-1)!.chainage;
    const route = new WorldRoute(offline);
    const midpoint = route.sample(end / 2);
    // Tiny synthetic surfaces exercise the real installer, never used to claim driving.
    const positions = [-4, 0, 0, 4, 0, 0, -4, 0, 8, 4, 0, 8];
    const edges = {start: positions.slice(0, 6), end: positions.slice(6)};
    const tile = {schemaVersion: 1, kind: 'verified-national-world-tile', pilotMeshSchema: 2,
      id: tiles[0]!.id, fullRouteComplete: false, productionReady: true, collisionReady: true,
      roadSurfaceReady: true, blockers: [], startChainage: 0, endChainage: end,
      candidateContentSha256: HOPE_SOURCE_SHA256, coordinateReferenceSystem: 'EPSG:4979', heightDatum: 'WGS84',
      maximumGeometrySpacingMetres: 20, sampleFields: NATIONAL_SAMPLE_FIELDS,
      samples: points.map(p => [p.lon, p.lat, p.chainage, 0, 0, p.height]),
      sourceSections: [{sourceId: points[0]!.sourceId, startChainage: 0, endChainage: end}],
      pilotMeshOrigin: {lat: midpoint.lat, lon: midpoint.lon, height: midpoint.height},
      pilotRoadEdges: edges, pilotShoulderEdges: edges,
      pilotSurfaces: ['road', 'terrain', 'shoulder'].map(kind =>
        ({kind, positions, indices: [0, 1, 2, 1, 3, 2], uvs: [0, 0, 1, 0, 0, 1, 1, 1]}))};
    index.maximumGeometrySpacingMetres = 20;
    tiles[1]!.startChainage = end;
    const physics = await PhysicsWorld.create(null, null, createVehicleState(getVehicleDefinition('atlas-v16')));
    const installStreamedSurface = vi.fn(() => () => {});
    async function install(payload: unknown) {
      const raw = JSON.stringify(payload), compressed = Uint8Array.from(gzipSync(raw)), hash = digest(compressed);
      index.totalPackageBytes += compressed.length - tiles[0]!.bytes;
      Object.assign(tiles[0]!, {path: `world/packages/hope-tile-${hash}.bin`, sha256: hash, bytes: compressed.length,
        contentSha256: digest(raw), contentBytes: Buffer.byteLength(raw), sampleCount: points.length, endChainage: end});
      const loaded = await loadWorld(serve());
      vi.stubGlobal('fetch', async (url: string) => url === '/' + tiles[0]!.path ?
        new Response(compressed.slice()) : new Response(null, {status: 404}));
      return WorldStreamingPilot.install(loaded.route, world.route.sha256, world.terrain!.sha256, physics,
        {useStreamedSurfaces: () => {}, installStreamedSurface}, new AbortController().signal, undefined, 'handoff', loaded.chapterIndex);
    }
    let stream: WorldStreamingPilot | undefined;
    try {
      await expect(install({...tile, pilotSurfaces: []})).rejects.toThrow(/surface/);
      await expect(install({...tile, blockers: ['unresolved']})).rejects.toThrow(/coverage/);
      await expect(install({...tile, samples: tile.samples.map(row => [...row.slice(0, 5), null])})).rejects.toThrow(/height/);
      await expect(install({...tile, sourceSections: [{...tile.sourceSections[0], sourceId: 'other'}]})).rejects.toThrow(/source/);
      expect(installStreamedSurface).not.toHaveBeenCalled();
      stream = await install(tile);
      expect(installStreamedSurface).toHaveBeenCalledTimes(3);
      await expect(stream.prepareCoverage({chainage: end - 1, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6})).rejects.toThrow(/404/);
      expect(stream.diagnostics(0).ids).toEqual([tile.id]);
    } finally {
      stream?.dispose();
      physics.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('rejects mixed variants, small gaps, wrong paths, unsafe tile pairs and a missing runout', () => {
    const {index, tiles} = fixture();
    for (const change of [{kind: 'development-national-world-manifest'}, {productionReady: false},
      {candidateContentSha256: digest('wrong')}, {publicRuntimeManifest: false}, {fullRouteComplete: true},
      {chapter: {...index.chapter, scoringChainageM: cap}}]) {
      expect(() => parseNationalManifest({...index, ...change})).toThrow(/Hope/);
    }
    for (const change of [{startChainage: .00001}, {collisionReady: false}, {path: 'world/other.bin'}]) {
      expect(() => parseNationalManifest({...index, tiles: [{...tiles[0], ...change}, ...tiles.slice(1)]})).toThrow(/Hope/);
    }
    tiles[1]!.endChainage = tiles[2]!.startChainage = 564;
    expect(() => parseNationalManifest(index)).toThrow(/too short/);
    tiles[1]!.endChainage = tiles[2]!.startChainage = 1000;
    tiles.at(-1)!.endChainage -= .00001;
    expect(() => parseNationalManifest(index)).toThrow(/runout/);
    tiles.at(-1)!.endChainage = cap;
    tiles[1]!.contentBytes = tiles[2]!.contentBytes = 16 * 1024 ** 2;
    expect(() => parseNationalManifest(index)).toThrow(/budget/);
  });
});
