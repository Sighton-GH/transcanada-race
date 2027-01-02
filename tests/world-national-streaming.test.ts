import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import {TileWorkshop,type WorkshopPort,type WorkshopReply} from '../src/app/tile-workshop';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT } from '../src/vehicles';
import { LocalFrame, rebaseKinematics } from '../src/world/geodesy';
import type { Quaternion, Vec3 } from '../src/world/geodesy';
import { assertNationalSeam, NATIONAL_SAMPLE_FIELDS, nationalCollisionBlockers, parseNationalManifest, parseNationalTile, readBoundedBytes, readNationalPackage } from '../src/world/national-data';
import type { NationalManifest, NationalSample, NationalTileData, NationalTileDescriptor } from '../src/world/national-data';
import { NationalStreamingCoordinator } from '../src/world/national-streaming';
import type { NationalDemand, NationalInstaller, NationalStagedTile, NationalStreamingOptions } from '../src/world/national-streaming';
import { WorldRoute } from '../src/world/route';
import { driveCoverage, fullDriveCoverage, keepFittingBodies, keepsHandoffCoverage, limitPrefetchToPlayer, stoppingCollisionSpan, sweptCollisionSpan } from '../src/app/swept-collision-span';

const origin = { lat: 49.373328658994055, lon: -123.27204873215837, height: 50 };
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const owned: NationalStreamingCoordinator[] = [];
afterEach(() => { for (const manager of owned) manager.dispose(); owned.length = 0; });
function fixture(count = 4) {
  const frame = new LocalFrame(origin), payloads = new Map<string, Uint8Array<ArrayBuffer>>(), tiles: NationalTileData[] = [];
  const descriptors: NationalTileDescriptor[] = [];
  for (let index = 0; index < count; index++) {
    const start = index * 1000, end = start + 1000;
    const samples: NationalSample[] = [];
    for (let chainage = start; chainage <= end; chainage += 10) {
      const p = frame.toGlobal({ x: chainage, y: 0, z: 0 });
      samples.push([p.lon, p.lat, chainage, p.height, p.height, p.height]);
    }
    const tile: NationalTileData = { schemaVersion: 1, kind: 'verified-national-world-tile', id: `synthetic-${index}`, fullRouteComplete: false, productionReady: true, collisionReady: true, roadSurfaceReady: true, startChainage: start, endChainage: end, candidateContentSha256: hash('synthetic national streaming test only'), coordinateReferenceSystem: 'EPSG:4979 WGS84 synthetic fixture', heightDatum: 'Synthetic ellipsoidal test geometry; no real road', sampleFields: [...NATIONAL_SAMPLE_FIELDS], samples, sourceSections: [{ sourceId: 'SYNTHETIC_TEST_ONLY', startChainage: start, endChainage: end }], maximumGeometrySpacingMetres: 10, blockers: [] };
    tiles.push(tile);
    const content = Buffer.from(JSON.stringify(tile)), bytes = Uint8Array.from(gzipSync(content)), path = `test-only/${index}.json.gz`;
    descriptors.push({ id: tile.id, startChainage: start, endChainage: end, sampleCount: samples.length, sourceSectionCount: 1, productionReady: true, collisionReady: true, path, sha256: hash(bytes), bytes: bytes.byteLength, contentSha256: hash(content), contentBytes: content.byteLength, encoding: 'gzip' });
    payloads.set('/' + path, bytes);
  }
  const manifest: NationalManifest = { schemaVersion: 1, kind: 'verified-national-world-manifest', fullRouteComplete: false, productionReady: false, publicRuntimeManifest: true, canonicalLengthMetres: count * 1000, candidateContentSha256: tiles[0]!.candidateContentSha256, maximumGeometrySpacingMetres: 10, tileCount: count, totalPackageBytes: descriptors.reduce((s, t) => s + t.bytes, 0), tiles: descriptors };
  const fetcher = (async (url: string | URL | Request) => {
    const bytes = payloads.get(String(url));
    return bytes ? new Response(bytes.slice()) : new Response('missing', { status: 404 });
  }) as typeof fetch;
  return { manifest, tiles, descriptors, payloads, fetcher };
}
function replaceTile(f: ReturnType<typeof fixture>, index: number, tile: NationalTileData): void {
  const content = Buffer.from(JSON.stringify(tile)), compressed = Uint8Array.from(gzipSync(content)), descriptor = f.descriptors[index]!;
  f.manifest.totalPackageBytes += compressed.byteLength - descriptor.bytes;
  Object.assign(descriptor, { sha256: hash(compressed), bytes: compressed.byteLength, contentSha256: hash(content), contentBytes: content.byteLength });
  f.payloads.set('/' + descriptor.path, compressed); f.tiles[index] = tile;
}
function demand(chainage = 0, velocityMps = 0): NationalDemand { return { chainage, velocityMps, latencySeconds: 2, brakingDecelerationMps2: 2 }; }
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function testInstaller(f: ReturnType<typeof fixture>, installed = new Set<string>(), events: string[] = []): NationalInstaller {
  return { prepare: async tile => {
    events.push('prepare:' + tile.id);
    const descriptor = f.descriptors.find(d => d.id === tile.id)!;
    return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128,
      commit: () => { events.push('commit:' + tile.id); installed.add(tile.id); return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128, dispose: () => { events.push('dispose:' + tile.id); installed.delete(tile.id); } }; },
      discard: () => { events.push('discard:' + tile.id); installed.delete(tile.id); },
    };
  } };
}
function coordinator(f: ReturnType<typeof fixture>, options: Partial<NationalStreamingOptions> = {}): NationalStreamingCoordinator {
  const manager = new NationalStreamingCoordinator(f.manifest, { origin, resolveUrl: tile => '/' + tile.path, fetcher: f.fetcher, installer: testInstaller(f), retentionMetres: 100, maximumInstalledBytesPerTile: 1024, installedBudgetBytes: 4096, ...options });
  owned.push(manager); return manager;
}
function distance(a: Vec3, b: Vec3): number { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
function forward(q: Quaternion): Vec3 { return { x: 2 * (q.x * q.z + q.w * q.y), y: 2 * (q.y * q.z - q.w * q.x), z: 1 - 2 * (q.x * q.x + q.y * q.y) }; }

describe('version 2 development pilot mesh frames', () => {
  function framedFixture(count = 2) {
    const f = fixture(count);
    const base = new LocalFrame(origin);
    f.manifest = { ...f.manifest, kind: 'development-national-world-manifest', pilotMeshSchema: 2, publicRuntimeManifest: false };
    const tiles = f.tiles.map((tile, index): NationalTileData => {
      const meshOrigin = base.toGlobal({x: tile.startChainage + 500, y: 0, z: 0});
      const frame = new LocalFrame(meshOrigin);
      const makeSurface = (kind: 'road' | 'terrain' | 'shoulder', halfWidth: number) => {
        const positions = [tile.startChainage, tile.endChainage].flatMap(x =>
          [-halfWidth, halfWidth].flatMap(z => {
            const v = frame.ecefToLocal(base.localToEcef({x, y: 0, z}));
            return [v.x, v.y, v.z];
          }));
        return {kind, positions, indices: [0, 1, 2, 1, 3, 2], uvs: [0, 0, 1, 0, 0, 1, 1, 1]};
      };
      const road = makeSurface('road', 4), terrain = makeSurface('terrain', 30), shoulder = makeSurface('shoulder', 8);
      Object.assign(f.descriptors[index]!, { productionReady: false, collisionReady: false });
      return { ...tile, kind: 'development-national-world-tile', pilotMeshSchema: 2, productionReady: false, collisionReady: false, roadSurfaceReady: false,
        pilotMeshOrigin: meshOrigin, pilotSurfaces: [road, terrain, shoulder],
        pilotRoadEdges: { start: road.positions.slice(0, 6), end: road.positions.slice(-6) },
        pilotShoulderEdges: { start: shoulder.positions.slice(0, 6), end: shoulder.positions.slice(-6) } };
    });
    for (const [index, tile] of tiles.entries()) replaceTile(f, index, tile);
    return f;
  }

  function pilotWorld(f: ReturnType<typeof framedFixture>, frameOrigin = origin) {
    const points = f.tiles.flatMap((tile, index) => index === 0 ? tile.samples : tile.samples.slice(1))
      .map(([lon, lat, chainage, , height]) => ({ lon, lat, height, chainage, width: 8, sourceId: 'synthetic' }));
    const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-pilot', title: 'Synthetic test',
      origin: frameOrigin, points, sourceIds: ['synthetic'], fullRouteComplete: false, elevationStatus: 'Synthetic' });
    const pilotRouteSha256 = hash(JSON.stringify(route.data)), pilotTerrainSha256 = hash('synthetic terrain');
    const tiles = f.descriptors.map(d => ({ ...d, path: `world/stream-pilot/tile-${d.sha256}.bin` }));
    return { route, manifest: { ...f.manifest, pilotRouteSha256, pilotTerrainSha256, tiles } };
  }

  it('G03/G16 yields during grading and before installation and cancels superseded waits', async () => {
    const f = framedFixture(3), { route, manifest } = pilotWorld(f);
    const frames = new Map<number, () => void>(), tasks = new Map<number, () => void>();
    const document = Object.assign(new EventTarget(), { hidden: false });
    let handle = 0;
    const schedule = (queue: Map<number, () => void>, task: () => void) => {
      queue.set(++handle, task);
      return handle;
    };
    const advance = (queue: Map<number, () => void>) => {
      expect(queue.size).toBe(1);
      const [id, task] = queue.entries().next().value!;
      queue.delete(id);
      task();
    };
    const addSurface = vi.fn(() => ({}));
    const removeSurface = vi.fn();
    const physics = { addSurface, removeSurface } as unknown as PhysicsWorld;
    const renderer = { useStreamedSurfaces() {}, installStreamedSurface: vi.fn(() => () => {}) };
    let meshPrepared = deferred<void>();
    const preparationYielded = deferred<void>();
    let now = 0, exhaustPreparationSlice = false;
    const time = vi.spyOn(performance, 'now').mockImplementation(() => now);
    let pilot: WorldStreamingPilot | undefined;
    vi.stubGlobal('window', {
      document, requestAnimationFrame: (task: () => void) => schedule(frames, task),
      cancelAnimationFrame: (id: number) => frames.delete(id),
      setTimeout: (task: () => void) => schedule(tasks, task), clearTimeout: (id: number) => tasks.delete(id),
    });
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/manifest.json')) return Promise.resolve(Response.json(manifest));
      const index = manifest.tiles.findIndex(tile => '/' + tile.path === url);
      return f.fetcher(index < 0 ? '' : '/' + f.descriptors[index]!.path);
    });
    const abort = new AbortController();
    try {
      const installing = WorldStreamingPilot.install(route, manifest.pilotRouteSha256, manifest.pilotTerrainSha256,
        physics, renderer, abort.signal, phase => {
          if (phase.endsWith(':mesh:transform:end') && exhaustPreparationSlice) now += 21;
          if (phase.endsWith(':mesh:yield')) preparationYielded.resolve();
          if (phase.endsWith(':mesh:end')) meshPrepared.resolve();
        },
        'handoff', undefined, {});
      await meshPrepared.promise;
      expect(addSurface).not.toHaveBeenCalled();
      advance(frames);
      expect(tasks.size).toBe(0);
      advance(frames);
      expect(renderer.installStreamedSurface).not.toHaveBeenCalled();
      advance(tasks);
      pilot = await installing;
      expect(addSurface).toHaveBeenCalledTimes(4);
      expect(renderer.installStreamedSurface).toHaveBeenCalledTimes(4);
      const span = {startChainage: 970, endChainage: 985};
      pilot.setOccupiedCollisionSpans([span]);

      exhaustPreparationSlice = true;
      const grading = pilot.prepareCoverage(demand(990, 10));
      const gradingCancellation = expect(grading).rejects.toThrow(/cancelled/);
      await preparationYielded.promise;
      expect(frames.size).toBe(1);
      expect(pilot.hasInstalledCollision(span)).toBe(true);
      await pilot.prepareCoverage(demand());
      await gradingCancellation;
      expect(frames.size).toBe(0);
      expect(addSurface).toHaveBeenCalledTimes(4);
      expect(renderer.installStreamedSurface).toHaveBeenCalledTimes(4);
      exhaustPreparationSlice = false;

      meshPrepared = deferred<void>();
      const adjacent = pilot.prepareCoverage(demand(990, 10));
      const cancellation = expect(adjacent).rejects.toThrow(/cancelled/);
      await meshPrepared.promise;
      expect(pilot.hasInstalledCollision(span)).toBe(true);
      advance(frames);
      advance(frames);
      expect(tasks.size).toBe(1);
      await pilot.prepareCoverage(demand());
      await cancellation;
      expect(tasks.size).toBe(0);
      expect(addSurface).toHaveBeenCalledTimes(4);
      expect(removeSurface).not.toHaveBeenCalled();

      meshPrepared = deferred<void>();
      const background = pilot.prepareCoverage(demand(990, 10));
      await meshPrepared.promise;
      document.hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(frames.size).toBe(0);
      advance(tasks);
      await expect(background).resolves.toMatchObject({ ready: true });
      expect(addSurface).toHaveBeenCalledTimes(8);
      expect(renderer.installStreamedSurface).toHaveBeenCalledTimes(8);
    } finally {
      time.mockRestore();
      abort.abort();
      pilot?.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('accepts distinct local edge numbers at the same ECEF points and blocks a shifted shoulder before prepare', async () => {
    const f = framedFixture();
    const manifest = parseNationalManifest(f.manifest);
    const left = parseNationalTile(structuredClone(f.tiles[0]!), manifest.tiles[0]!, manifest);
    const right = parseNationalTile(structuredClone(f.tiles[1]!), manifest.tiles[1]!, manifest);
    expect(left.pilotRoadEdges!.end).not.toEqual(right.pilotRoadEdges!.start);
    expect(() => assertNationalSeam(left, right)).not.toThrow();
    const altered = f.tiles[1]!;
    const shoulder = altered.pilotSurfaces!.find(surface => surface.kind === 'shoulder')!;
    const shifted = [...shoulder.positions];
    shifted[1]! += .01;
    replaceTile(f, 1, { ...altered, pilotSurfaces: altered.pilotSurfaces!.map(s => s === shoulder ? {...s, positions: shifted} : s),
      pilotShoulderEdges: {start: shifted.slice(0, 6), end: shifted.slice(-6)} });
    const prepare = vi.fn(testInstaller(f).prepare);
    const manager = coordinator(f, { allowDevelopmentPilot: true, installer: { prepare } });
    await expect(manager.prepareCoverage(demand(990, 10))).rejects.toThrow(/seam shoulder edge mismatch/);
    expect(prepare).not.toHaveBeenCalled();
    expect(manager.installedTileCount).toBe(0);
  });

  it('rejects invalid or absent origins and edge metadata not backed by the mesh', () => {
    const f = framedFixture();
    const tile = f.tiles[0]!, d = f.descriptors[0]!;
    expect(() => parseNationalManifest({ ...f.manifest, pilotMeshSchema: 1 })).toThrow(/pilot mesh schema/);
    for (const meshOrigin of [undefined, { ...tile.pilotMeshOrigin!, lon: 181 }, { ...tile.pilotMeshOrigin!, height: 1e6 }]) {
      expect(() => parseNationalTile({ ...tile, pilotMeshOrigin: meshOrigin }, d, f.manifest)).toThrow(/pilot mesh origin|geographic coordinate/);
    }
    expect(() => parseNationalTile({ ...tile, pilotRoadEdges: { ...tile.pilotRoadEdges!, start: [0, 0, 0, 0, 0, 0] } }, d, f.manifest)).toThrow(/road edge does not match/);
    const [road, ...surfaces] = tile.pilotSurfaces!;
    const oversized = { ...road!, positions: [100_001, ...road!.positions.slice(1)] };
    expect(() => parseNationalTile({ ...tile, pilotSurfaces: [oversized, ...surfaces] }, d, f.manifest)).toThrow(/coordinate exceeds/);
  });

  it('installs a far pilot seam in bounded coordinates and preserves actual wheel contact during rebasing', async () => {
    const f = framedFixture();
    const base = new LocalFrame(origin);
    const west = base.toGlobal({ x: -132_905, y: 0, z: 0 });
    const { route, manifest } = pilotWorld(f, west);
    const { pilotRouteSha256, pilotTerrainSha256, tiles } = manifest;
    const def = getVehicleDefinition('atlas-v16'), spawn = route.sample(993);
    const vehicle = createVehicleState(def, { x: spawn.x, y: spawn.y + def.cogHeightM + 0.03, z: spawn.z });
    vehicle.heading = spawn.heading;
    vehicle.speedMps = 8;
    const physics = await PhysicsWorld.create(null, null, vehicle);
    let pilot: WorldStreamingPilot | undefined;
    const add = vi.spyOn(physics, 'addSurface');
    const seamEdges: Vec3[][] = [[], []];
    const visuals = new Set<string>();
    const renderer: Parameters<typeof WorldStreamingPilot.install>[4] = {
      useStreamedSurfaces() {},
      installStreamedSurface(id, kind, mesh, uvs, anchor) {
        expect(add.mock.calls.find(([surface]) => surface === mesh)?.[1]).toBe(anchor);
        const key = `${id}:${kind}`;
        expect(visuals.has(key)).toBe(false);
        visuals.add(key);
        expect(anchor!.x).toBeGreaterThan(100_000);
        expect(Math.max(...Array.from(mesh.positions, Math.abs))).toBeLessThan(1_000);
        const source = f.tiles.find(tile => tile.id === id)!;
        const surface = source.pilotSurfaces!.find(value => value.kind === kind)!;
        expect(uvs).toEqual(surface.uvs);
        const frame = new LocalFrame(source.pilotMeshOrigin!);
        for (let index = 0; index < mesh.positions.length; index += 3) {
          const [x, y, z] = surface.positions.slice(index, index + 3);
          const expected = route.frame.ecefToLocal(frame.localToEcef({ x: x!, y: y!, z: z! }));
          const installed = { x: mesh.positions[index]! + anchor!.x, y: mesh.positions[index + 1]! + anchor!.y, z: mesh.positions[index + 2]! + anchor!.z };
          expect(distance(installed, expected)).toBeLessThan(.001);
          if (kind === 'road' && id === tiles[0]!.id && index >= 6) seamEdges[0]!.push(installed);
          if (kind === 'road' && id === tiles[1]!.id && index < 6) seamEdges[1]!.push(installed);
        }
        return () => { visuals.delete(key); };
      },
    };
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/manifest.json')) return Promise.resolve(Response.json(manifest));
      const index = tiles.findIndex(d => '/' + d.path === url);
      return f.fetcher(index < 0 ? '' : '/' + f.descriptors[index]!.path);
    });
    try {
      physics.rebase({ x: Math.round(spawn.x / 256) * 256, y: 0, z: Math.round(spawn.z / 256) * 256 });
      const invalidRoute = new WorldRoute({ ...route.data, origin: { ...west, height: 1e9 } });
      const invalidRouteHash = hash(JSON.stringify(invalidRoute.data));
      manifest.pilotRouteSha256 = invalidRouteHash;
      await expect(WorldStreamingPilot.install(invalidRoute, invalidRouteHash, pilotTerrainSha256, physics, renderer, new AbortController().signal))
        .rejects.toThrow(/anchor exceeds the installed coordinate bounds/);
      expect(add).not.toHaveBeenCalled();
      manifest.pilotRouteSha256 = pilotRouteSha256;
      pilot = await WorldStreamingPilot.install(route, pilotRouteSha256, pilotTerrainSha256, physics, renderer, new AbortController().signal);
      expect(pilot.diagnostics(993).ids).toEqual(tiles.map(tile => tile.id));
      expect(seamEdges.map(edge => edge.length)).toEqual([2, 2]);
      for (let point = 0; point < 2; point++) expect(distance(seamEdges[0]![point]!, seamEdges[1]![point]!)).toBeLessThan(.002);
      expect(physics.lowestStaticCollisionY).toBeLessThan(spawn.y);
      expect(visuals.size).toBe(6);
      pilot.detachRenderer();
      expect(visuals.size).toBe(0);
      pilot.attachRenderer(renderer);
      expect(visuals.size).toBe(6);
      expect(add).toHaveBeenCalledTimes(6);

      let station = 993, shifted = false;
      for (let i = 0; i < 300 && station < 1007; i++) {
        physics.step({ ...IDLE_INPUT, throttle: .18 });
        station = route.project(vehicle.position.x, vehicle.position.z, station, 40).chainage;
        if (Math.abs(station - 1000) < 3) expect(Object.values(vehicle.wheels).every(wheel => wheel.grounded)).toBe(true);
        if (!shifted && station >= 1000) {
          const before = { ...vehicle.position };
          physics.rebase({ x: 32, y: 0, z: -16 });
          expect(distance(vehicle.position, before)).toBeLessThan(.001);
          shifted = true;
        }
      }
      expect(station).toBeGreaterThanOrEqual(1007);
      expect(shifted).toBe(true);
      expect(physics.impactCount).toBe(0);
    } finally {
      try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
    }
    expect(visuals.size).toBe(0);
  });

  it('hands off across seven descriptors with two installed tiles and keeps collision when the last tile is missing', async () => {
    const f = framedFixture(7);
    const { route, manifest } = pilotWorld(f);
    const { pilotRouteSha256, pilotTerrainSha256, tiles } = manifest;
    const requests: string[] = [], installed = new Set<string>();
    let seventhAvailable = false;
    let manifestBody = JSON.stringify({ ...manifest, knownLimitations: ['x'.repeat(64 * 1024)] });
    const physics = await PhysicsWorld.create(null, null, createVehicleState('atlas-v16'));
    let pilot: WorldStreamingPilot | undefined;
    const renderer: Parameters<typeof WorldStreamingPilot.install>[4] = {
      useStreamedSurfaces() {},
      installStreamedSurface(id, kind) {
        const key = `${id}:${kind}`;
        expect(installed.has(key)).toBe(false);
        installed.add(key);
        expect(installed.size).toBeLessThanOrEqual(6);
        return () => { installed.delete(key); };
      },
    };
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/manifest.json')) return Promise.resolve(new Response(manifestBody));
      requests.push(url);
      const index = tiles.findIndex(d => '/' + d.path === url);
      return f.fetcher(index < 0 || (index === 6 && !seventhAvailable) ? '' : '/' + f.descriptors[index]!.path);
    });
    try {
      const signal = new AbortController().signal;
      await expect(WorldStreamingPilot.install(route, pilotRouteSha256, pilotTerrainSha256, physics, renderer, signal, undefined, 'handoff'))
        .rejects.toThrow(/manifest exceeds its byte bound/);
      manifestBody = JSON.stringify(manifest);
      await expect(WorldStreamingPilot.install(route, pilotRouteSha256, pilotTerrainSha256, physics, renderer, signal))
        .rejects.toThrow(/requires 2 tile descriptors in fixed mode/);
      expect(requests).toEqual([]);

      pilot = await WorldStreamingPilot.install(route, pilotRouteSha256, pilotTerrainSha256, physics, renderer, signal, undefined, 'handoff');
      expect(pilot.diagnostics(0).ids).toEqual([tiles[0]!.id]);
      expect(requests).toEqual(['/' + tiles[0]!.path]);
      for (let index = 1; index < 6; index++) {
        const seam = tiles[index]!.startChainage;
        const crossing = await pilot.prepareCoverage(demand(seam - 8, 6));
        expect(crossing.ready).toBe(true);
        expect(pilot.diagnostics(seam).ids).toEqual([tiles[index - 1]!.id, tiles[index]!.id]);
        const reached = await pilot.prepareCoverage(demand(seam + 50));
        expect(reached.ready).toBe(true);
        expect(pilot.diagnostics(seam + 50).ids).toEqual([tiles[index]!.id]);
      }

      const seam = tiles[6]!.startChainage, ahead = demand(seam - 8, 6);
      await expect(pilot.prepareCoverage(ahead)).rejects.toThrow(/National package unavailable \(404\)/);
      expect(pilot.readiness(ahead).missingCollisionIds).toEqual([tiles[6]!.id]);
      expect(pilot.hasInstalledCollision({ startChainage: seam - 60, endChainage: seam - 40 })).toBe(true);
      expect(pilot.diagnostics(seam - 50).ids).toEqual([tiles[5]!.id]);
      seventhAvailable = true;
      expect((await pilot.prepareCoverage(ahead)).ready).toBe(true);
      expect(pilot.diagnostics(seam).ids).toEqual([tiles[5]!.id, tiles[6]!.id]);
      expect((await pilot.prepareCoverage(demand(seam + 50))).ready).toBe(true);
      expect(pilot.diagnostics(seam + 50)).toMatchObject({ ids: [tiles[6]!.id], peakInstalledTiles: 2 });
      expect(requests).toEqual([...tiles, tiles[6]!].map(tile => '/' + tile.path));
    } finally {
      try { pilot?.dispose(); } finally { physics.dispose(); vi.unstubAllGlobals(); }
    }
    expect(installed.size).toBe(0);
  });

  it.each(['road', 'shoulder'] as const)('requires the %s cap to be a referenced boundary edge', kind => {
    const f = framedFixture(), tile = f.tiles[0]!;
    const surface = tile.pilotSurfaces!.find(s => s.kind === kind)!;
    const check = (indices: readonly number[], error: RegExp) => {
      // Preserve the matching metadata and all declared positions; change only topology.
      const bad = { ...tile, pilotSurfaces: tile.pilotSurfaces!.map(s => s === surface ? { ...s, indices } : s) };
      expect(() => parseNationalTile(bad, f.descriptors[0]!, f.manifest)).toThrow(error);
    };
    check([0, 1, 2], /edge is not a boundary/);
    check([...surface.indices, 0, 2, 1], /edge is not a boundary/);
  });
});

describe('actual Ottawa-v2 source packages, separate from production collision acceptance', () => {
  it('checks actual compressed/content hashes, source rows and seams while retaining all false readiness flags', async () => {
    const manifest = parseNationalManifest(JSON.parse(readFileSync('assets/geodata/national-packages-ottawa-v2/manifest.json', 'utf8')));
    expect(manifest.tileCount).toBe(234); expect(manifest.canonicalLengthMetres).toBe(5844195.535394364);
    expect(manifest.tiles.every(tile => !tile.productionReady && !tile.collisionReady)).toBe(true);
    const fetcher = (async (url: string | URL | Request) => new Response(Uint8Array.from(readFileSync(String(url))))) as typeof fetch;
    let previous: Readonly<NationalTileData> | undefined;
    for (const index of [0, 1, 233]) {
      const descriptor = manifest.tiles[index]!;
      const tile = await readNationalPackage(descriptor, manifest, descriptor.path, { fetcher });
      expect(tile.samples.every(row => row[5] === null)).toBe(true);
      expect(tile.reconstructionCandidates?.roadSurfaceVerified).toBe(false);
      expect(nationalCollisionBlockers(manifest, descriptor, tile).length).toBeGreaterThan(3);
      expect(() => Object.assign(tile, { roadSurfaceReady: true })).toThrow();
      if (index === 1) assertNationalSeam(previous!, tile);
      previous = tile;
    }
  });
  it('never invokes a collision installer for real offline geographic candidates, even when source bytes are resident', async () => {
    const manifest = JSON.parse(readFileSync('assets/geodata/national-packages-ottawa-v2/manifest.json', 'utf8'));
    const prepare = vi.fn(async () => { throw new Error('Unverified source must never reach installation'); });
    const manager = new NationalStreamingCoordinator(manifest, { origin, resolveUrl: tile => tile.path, fetcher: (async (url: string | URL | Request) => new Response(Uint8Array.from(readFileSync(String(url))))) as typeof fetch, installer: { prepare } });
    owned.push(manager);
    const result = await manager.prepareCoverage(demand(24990, 70));
    expect(result.ready).toBe(false); expect(manager.residentTileCount).toBe(2); expect(manager.installedTileCount).toBe(0);
    expect(result.missingCollisionIds).toEqual(['canada-0000', 'canada-0001']); expect(prepare).not.toHaveBeenCalled();
    expect(manager.canAdvance(demand(24990, 70))).toBe(false);
  });
});

describe('national package integrity and bounded allocation', () => {
  it('rejects gaps, duplicate IDs, false candidate promotion, altered sample units and compressed geographic scale', () => {
    const f = fixture();
    const gap = structuredClone(f.manifest); (gap.tiles as NationalTileDescriptor[])[1]!.startChainage += 1;
    expect(() => parseNationalManifest(gap)).toThrow(/coverage gap/);
    const duplicate = structuredClone(f.manifest); (duplicate.tiles as NationalTileDescriptor[])[1]!.id = duplicate.tiles[0]!.id;
    expect(() => parseNationalManifest(duplicate)).toThrow(/duplicate/);
    expect(() => parseNationalManifest({ ...f.manifest, kind: 'unverified-national-geographic-build-manifest' })).toThrow(/cannot assert/);
    const badFields = structuredClone(f.tiles[0]!); badFields.sampleFields = ['x', 'y', 'z'];
    expect(() => parseNationalTile(badFields, f.descriptors[0]!, f.manifest)).toThrow(/schema/);
    const compressed = structuredClone(f.tiles[0]!); compressed.samples = compressed.samples.map(row => [f.tiles[0]!.samples[0]![0] + (row[0] - f.tiles[0]!.samples[0]![0]) / 2, ...row.slice(1)] as unknown as NationalSample);
    expect(() => parseNationalTile(compressed, f.descriptors[0]!, f.manifest)).toThrow(/metric chainage/);
  });
  it('rejects missing, corrupt, truncated, excess and decompressed-hash mismatched data', async () => {
    const f = fixture(), descriptor = f.descriptors[0]!;
    await expect(readNationalPackage(descriptor, f.manifest, '/missing', { fetcher: f.fetcher })).rejects.toThrow(/unavailable/);
    await expect(readNationalPackage({ ...descriptor, sha256: '0'.repeat(64) }, f.manifest, '/' + descriptor.path, { fetcher: f.fetcher })).rejects.toThrow(/compressed checksum/);
    await expect(readNationalPackage({ ...descriptor, contentSha256: '0'.repeat(64) }, f.manifest, '/' + descriptor.path, { fetcher: f.fetcher })).rejects.toThrow(/content checksum/);
    await expect(readNationalPackage({ ...descriptor, bytes: descriptor.bytes + 1 }, f.manifest, '/' + descriptor.path, { fetcher: f.fetcher })).rejects.toThrow(/byte count/);
    await expect(readNationalPackage({ ...descriptor, contentBytes: 10 }, f.manifest, '/' + descriptor.path, { fetcher: f.fetcher })).rejects.toThrow(/byte bound/);
    await expect(readNationalPackage(descriptor, f.manifest, '/' + descriptor.path, { fetcher: f.fetcher, maximumCompressedBytes: 1 })).rejects.toThrow(/safety ceiling/);
    await expect(readNationalPackage(descriptor, f.manifest, 'file:///tmp/package', { fetcher: f.fetcher })).rejects.toThrow(/URL/);
  });
  it('cancels an oversized stream at the declared allocation boundary', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(new Uint8Array(20)); }, cancel() { cancelled = true; } });
    await expect(readBoundedBytes(stream, 10)).rejects.toThrow(/byte bound/);
    expect(cancelled).toBe(true);
  });
});

describe('national collision lifecycle (explicit synthetic fixtures)', () => {
  it('coalesces repeated frame-by-frame demand for the same pending coverage instead of cancelling its own loader', async () => {
    const f = fixture(), gate = deferred<Response>(), fetcher = vi.fn(() => gate.promise) as unknown as typeof fetch;
    const manager = coordinator(f, { fetcher });
    const completed = Promise.allSettled([manager.prepareCoverage(demand(0)), manager.prepareCoverage(demand(1)), manager.prepareCoverage(demand(2))]);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    gate.resolve(new Response(f.payloads.get('/' + f.descriptors[0]!.path)!.slice()));
    const results = await completed;
    expect(fetcher).toHaveBeenCalledOnce(); expect(results.map(result => result.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    expect(manager.canAdvance(demand(2))).toBe(true); expect(manager.pendingOperationCount).toBe(0);
  });
  it('keeps collision unavailable until the asynchronous stage commits successfully', async () => {
    const f = fixture(), gate = deferred<NationalStagedTile>(), installed = new Set<string>();
    const prepare = vi.fn(() => gate.promise), manager = coordinator(f, { installer: { prepare } });
    const loading = manager.prepareCoverage(demand());
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
    expect(manager.residentTileCount).toBe(1); expect(manager.canAdvance(demand())).toBe(false); expect(installed.size).toBe(0);
    const stage = await testInstaller(f, installed).prepare(f.tiles[0]!, { frame: manager.frame, generation: 1, signal: new AbortController().signal, maximumResidentBytes: 1024 });
    gate.resolve(stage);
    expect((await loading).ready).toBe(true); expect(installed.has('synthetic-0')).toBe(true);
    manager.clear(); expect(installed.size).toBe(0); expect(manager.residentTileCount).toBe(0);
  });
  it('discards an obsolete stage and never commits it after clear/rebase generation cancellation', async () => {
    for (const mode of ['clear', 'rebase'] as const) {
      const f = fixture(), gate = deferred<NationalStagedTile>(), events: string[] = [];
      const prepare = vi.fn(() => gate.promise), manager = coordinator(f, { installer: { prepare } });
      const loading = manager.prepareCoverage(demand()); const rejected = expect(loading).rejects.toThrow(/cancelled/);
      await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
      if (mode === 'clear') manager.clear();
      else manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() {}, rollback() {} }) });
      gate.resolve(await testInstaller(f, new Set(), events).prepare(f.tiles[0]!, { frame: manager.frame, generation: 1, signal: new AbortController().signal, maximumResidentBytes: 1024 }));
      await rejected;
      expect(events).toEqual(['prepare:synthetic-0', 'discard:synthetic-0']);
      if (mode === 'clear') expect(manager.accountedSourceBytes).toBe(0);
      else expect(manager.accountedSourceBytes).toBeGreaterThan(0);
      expect(manager.accountedInstalledBytes).toBe(0); expect(manager.pendingOperationCount).toBe(0);
    }
  });
  it('releases a delayed network response after disposal without resurrecting cached data', async () => {
    const f = fixture(), gate = deferred<Response>(), fetcher = vi.fn(() => gate.promise) as unknown as typeof fetch;
    const manager = coordinator(f, { fetcher });
    const loading = manager.prepareCoverage(demand()); const rejected = expect(loading).rejects.toThrow(/cancelled/);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    manager.dispose();
    gate.resolve(new Response(f.payloads.get('/' + f.descriptors[0]!.path)!.slice())); await rejected;
    expect(manager.residentTileCount).toBe(0); expect(manager.pendingOperationCount).toBe(0); expect(manager.accountedSourceBytes).toBe(0);
    await expect(manager.prepareCoverage(demand())).rejects.toThrow(/disposed/);
  });
  it('pins existing near collision if the next coverage union cannot fit; it never evicts beneath the car', async () => {
    const f = fixture(), installed = new Set<string>(), manager = coordinator(f, { maximumResidentTiles: 2, installer: testInstaller(f, installed) });
    expect((await manager.prepareCoverage(demand(990))).ready).toBe(true);
    await expect(manager.prepareCoverage(demand(1990))).rejects.toThrow(/pinned national coverage/i);
    expect(manager.canAdvance(demand(990))).toBe(true); expect([...installed]).toEqual(['synthetic-0', 'synthetic-1']); expect(manager.residentTileCount).toBe(2);
  });
  it('unloads old collision after new near coverage is ready and obeys signed stopping-distance demands', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [], manager = coordinator(f, { maximumResidentTiles: 3, installer: testInstaller(f, installed, events) });
    for (const position of [0, 990, 1490, 1990, 2490, 2990, 3490]) {
      expect((await manager.prepareCoverage(demand(position))).ready).toBe(true);
      expect(manager.residentTileCount).toBeLessThanOrEqual(2); expect(manager.installedTileCount).toBe(installed.size); expect(manager.accountedInstalledBytes).toBeLessThanOrEqual(4096);
    }
    expect([...installed]).toEqual(['synthetic-3']); expect(events).toContain('dispose:synthetic-0');
    expect(manager.required(demand(2000, -70)).map(t => t.id)).toEqual(['synthetic-0', 'synthetic-1', 'synthetic-2']);
    expect(manager.required(demand(1000, 70)).map(t => t.id)).toEqual(['synthetic-0', 'synthetic-1', 'synthetic-2']);
    expect(() => manager.required({ ...demand(), brakingDecelerationMps2: 0 })).toThrow(/demand/);
  });
  it('retains occupied collision when a delayed stage commits and refuses to admit a body over uninstalled collision', async () => {
    const f = fixture(3), installed = new Set<string>(), events: string[] = [], gate = deferred<void>();
    const backing = testInstaller(f, installed, events);
    const prepare = vi.fn<NationalInstaller['prepare']>(async (tile, context) => {
      if (tile.id === 'synthetic-1') await gate.promise;
      return backing.prepare(tile, context);
    });
    const manager = coordinator(f, { maximumResidentTiles: 2, installer: { prepare } });
    await manager.prepareCoverage(demand());
    const pending = manager.prepareCoverage(demand(1490));
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    try {
      expect(manager.hasInstalledCollision({ startChainage: 970, endChainage: 990 })).toBe(true);
      expect(manager.hasInstalledCollision({ startChainage: 998, endChainage: 1002 })).toBe(false);
      manager.setOccupiedCollisionSpans([{ startChainage: 970, endChainage: 990 }]);
      expect(() => manager.setOccupiedCollisionSpans([{ startChainage: 998, endChainage: 1002 }]))
        .toThrow('Occupied national collision is not installed: synthetic-1');
      expect(manager.installedIds).toEqual(['synthetic-0']);
    } finally { gate.resolve(); }
    expect((await pending).requiredTileIds).toEqual(['synthetic-1']);
    expect(manager.hasInstalledCollision({ startChainage: 998, endChainage: 1002 })).toBe(true);
    expect([...installed]).toEqual(['synthetic-0', 'synthetic-1']);
    expect(events).not.toContain('dispose:synthetic-0');
    await expect(manager.prepareCoverage(demand(2490))).rejects.toThrow(/pinned national coverage/i);
    expect(manager.canAdvance(demand(2490))).toBe(false);
    expect([...installed]).toEqual(['synthetic-0', 'synthetic-1']);
    manager.setOccupiedCollisionSpans([]);
    expect((await manager.prepareCoverage(demand(2490))).ready).toBe(true);
    expect([...installed]).toEqual(['synthetic-2']);
    expect(events).toContain('dispose:synthetic-0');
  });
  it('on a live handoff retires unpinned old collision before the next tile commits, so a seam never holds three', async () => {
    for (const live of [false, true]) {
      const f = fixture(3), installed = new Set<string>(), events: string[] = [];
      let most = 0;
      const backing = testInstaller(f, installed, events);
      const manager = coordinator(f, { maximumResidentTiles: 3, installer: { prepare: async (tile, context) => {
        const stage = await backing.prepare(tile, context);
        return { ...stage, commit: () => { const done = stage.commit(); most = Math.max(most, installed.size); return done; } };
      } } });
      expect((await manager.prepareCoverage(demand(990), undefined, live)).ready).toBe(true);
      expect([...installed].sort()).toEqual(['synthetic-0', 'synthetic-1']);
      most = 0;
      // The retained safety window is tile 1 only; nothing occupies tile 0.
      manager.setOccupiedCollisionSpans([{ startChainage: 1480, endChainage: 1500 }]);
      expect((await manager.prepareCoverage(demand(1990), demand(1500), live)).ready).toBe(true);
      expect([...installed].sort()).toEqual(['synthetic-1', 'synthetic-2']);
      const order = events.filter(e => /dispose:synthetic-0|commit:synthetic-2/.test(e));
      if (live) { expect(most).toBe(2); expect(order).toEqual(['dispose:synthetic-0', 'commit:synthetic-2']); }
      else { expect(most).toBe(3); expect(order).toEqual(['commit:synthetic-2', 'dispose:synthetic-0']); }
    }
  });
  it('on a live handoff keeps an occupied old tile installed while the next one commits', async () => {
    const f = fixture(3), installed = new Set<string>(), manager = coordinator(f, { maximumResidentTiles: 3, installer: testInstaller(f, installed) });
    expect((await manager.prepareCoverage(demand(990), undefined, true)).ready).toBe(true);
    manager.setOccupiedCollisionSpans([{ startChainage: 900, endChainage: 920 }, { startChainage: 1480, endChainage: 1500 }]);
    expect((await manager.prepareCoverage(demand(1990), demand(1500), true)).ready).toBe(true);
    expect([...installed].sort()).toEqual(['synthetic-0', 'synthetic-1', 'synthetic-2']);
  });
  it('plans for less road once it knows that a longer stretch does not fit when installed', async () => {
    // Each tile takes 128 bytes: three fit, four do not. Until one is installed they are taken to be the full 200, and then as large as the largest seen.
    const f = fixture(5), manager = coordinator(f, { maximumResidentTiles: 5, maximumInstalledBytesPerTile: 200, installedBudgetBytes: 500 });
    const two = { ...demand(490), actorSpans: [{ startChainage: 480, endChainage: 1500 }] }, three = { ...demand(490), actorSpans: [{ startChainage: 480, endChainage: 2500 }] }, four = { ...demand(490), actorSpans: [{ startChainage: 480, endChainage: 3500 }] };
    expect(manager.fitsOccupied(two)).toBe(true); expect(manager.fitsOccupied(three)).toBe(false);
    expect((await manager.prepareCoverage(two)).ready).toBe(true);
    expect(manager.fitsOccupied(three)).toBe(true); expect(manager.fitsOccupied(four)).toBe(false);
    expect((await manager.prepareCoverage(three)).ready).toBe(true);
    await expect(manager.prepareCoverage(four)).rejects.toThrow(/budget/);
  });
  it('keeps every live actor stopping interval resident while coverage advances', async () => {
    const f = fixture(3), installed = new Set<string>(), manager = coordinator(f, { maximumResidentTiles: 2, installer: testInstaller(f, installed) });
    await manager.prepareCoverage(demand(1490));
    const next = {...demand(1490), actorSpans:[{startChainage:940,endChainage:985},{startChainage:1492,endChainage:1505}]};
    expect(manager.readiness(next).missingCollisionIds).toEqual(['synthetic-0']);
    expect((await manager.prepareCoverage(next)).requiredTileIds).toEqual(['synthetic-0','synthetic-1']);
    manager.setOccupiedCollisionSpans(next.actorSpans);
    const ahead = {...demand(2490), actorSpans: [next.actorSpans[1]!]};
    await expect(manager.prepareCoverage(ahead, next)).rejects.toThrow(/pinned national coverage/i);
    expect(manager.installedIds.sort()).toEqual(['synthetic-0','synthetic-1']);
    manager.setOccupiedCollisionSpans([next.actorSpans[1]!]);
    await expect(manager.prepareCoverage(ahead)).rejects.toThrow(/pinned national coverage/i);
    const onlyMiddle = {...demand(1490), actorSpans: [next.actorSpans[1]!]};
    expect((await manager.prepareCoverage(ahead, onlyMiddle)).ready).toBe(true);
    expect(manager.installedIds.sort()).toEqual(['synthetic-1','synthetic-2']);
  });
  it('rejects a vertical seam before installing any adjoining collision', async () => {
    const f = fixture(), corrupt = structuredClone(f.tiles[1]!);
    corrupt.samples = corrupt.samples.map((row, i) => i ? row : [row[0], row[1], row[2], row[3], row[4] + 1, row[5]! + 1]);
    replaceTile(f, 1, corrupt);
    const events: string[] = [], manager = coordinator(f, { installer: testInstaller(f, new Set(), events) });
    await expect(manager.prepareCoverage(demand(990))).rejects.toThrow(/seam mismatch/);
    expect(manager.installedTileCount).toBe(0); expect(events).toEqual([]); expect(manager.canAdvance(demand(990))).toBe(false);
  });
  it('cleans a partial installation failure and rejects claimed allocations above the configured cap', async () => {
    const f = fixture(), installed = new Set<string>(); let discarded = 0;
    const installer: NationalInstaller = { prepare: async tile => ({ tileId: tile.id, sourceContentSha256: f.descriptors[0]!.contentSha256, residentBytes: 128, commit() { installed.add(tile.id); throw new Error('Actual collider installation failed'); }, discard() { installed.delete(tile.id); discarded++; } }) };
    const manager = coordinator(f, { installer });
    await expect(manager.prepareCoverage(demand())).rejects.toThrow(/collider installation failed/);
    expect(discarded).toBe(1); expect(installed.size).toBe(0); expect(manager.canAdvance(demand())).toBe(false);
    const oversized = coordinator(f, { installer: { prepare: async tile => ({ tileId: tile.id, sourceContentSha256: f.descriptors[0]!.contentSha256, residentBytes: 1025, commit() { throw new Error('Must not commit'); }, discard() { discarded++; } }) } });
    await expect(oversized.prepareCoverage(demand())).rejects.toThrow(/allocation/); expect(discarded).toBe(2);
  });
  it('rolls back failed frame transactions, and fails closed if rollback itself cannot restore the world', async () => {
    const f = fixture(), manager = coordinator(f); await manager.prepareCoverage(demand());
    const previous = manager.frame; let coordinate = 17;
    expect(() => manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() { coordinate = 99; throw new Error('Renderer rebase failed'); }, rollback() { coordinate = 17; } }) })).toThrow(/Renderer rebase/);
    expect(coordinate).toBe(17); expect(manager.frame).toBe(previous); expect(manager.canAdvance(demand())).toBe(true);
    expect(() => manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() { throw new Error('Physics failed'); }, rollback() { throw new Error('Restore failed'); } }) })).toThrow(/rollback failed/);
    expect(manager.readiness(demand()).fatalError).toMatch(/rollback failed/); expect(manager.canAdvance(demand())).toBe(false);
  });
  it('does not erase an unrecoverable mixed-frame error merely by clearing package resources', async () => {
    const f = fixture(), manager = coordinator(f); await manager.prepareCoverage(demand());
    expect(() => manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() { throw new Error('Partial body mutation'); }, rollback() { throw new Error('Body snapshot unavailable'); } }) })).toThrow(/rollback failed/);
    manager.clear();
    await expect(manager.prepareCoverage(demand())).rejects.toThrow(/rollback failed/);
    expect(manager.canAdvance(demand())).toBe(false);
  });
  it('rejects asynchronous frame commits so readiness cannot precede completion of a rigid rebase', async () => {
    const f = fixture(), manager = coordinator(f); await manager.prepareCoverage(demand());
    const rollback = vi.fn(), oldFrame = manager.frame;
    expect(() => manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit: async () => undefined, rollback }) })).toThrow(/Asynchronous/);
    expect(rollback).toHaveBeenCalledOnce(); expect(manager.frame).toBe(oldFrame); expect(manager.canAdvance(demand())).toBe(false);
  });
  it('binds each coverage request to the demand values present at entry', async () => {
    const f = fixture(), manager = coordinator(f), input = demand();
    const loading = manager.prepareCoverage(input);
    input.chainage = 3000; input.velocityMps = 70;
    const result = await loading;
    expect(result.ready).toBe(true); expect(result.requiredTileIds).toEqual(['synthetic-0']); expect(manager.canAdvance(demand())).toBe(true);
  });
  it('rejects derived lookahead overflow instead of expanding to every package', () => {
    const f = fixture(), manager = coordinator(f);
    expect(() => manager.required({ ...demand(), velocityMps: Number.MAX_VALUE })).toThrow(/demand/);
    expect(() => manager.required({ ...demand(0, 2), latencySeconds: Number.MAX_VALUE })).toThrow(/demand/);
  });
  it('withholds every new collision in a two-tile batch when a later stage is delayed and then fails', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [], gate = deferred<NationalStagedTile>(), backing = testInstaller(f, installed, events);
    const installer: NationalInstaller = { prepare: (tile, context) => {
      if (tile.id !== 'synthetic-1') return backing.prepare(tile, context);
      events.push('prepare:' + tile.id); return gate.promise;
    } };
    const manager = coordinator(f, { installer });
    const loading = manager.prepareCoverage(demand(990));
    await vi.waitFor(() => expect(events).toEqual(['prepare:synthetic-0', 'prepare:synthetic-1']));
    expect(events).not.toContain('commit:synthetic-0'); expect(installed.size).toBe(0); expect(manager.installedTileCount).toBe(0); expect(manager.canAdvance(demand(990))).toBe(false);
    gate.reject(new Error('second stage failed'));
    await expect(loading).rejects.toThrow(/second stage failed/);
    expect(events).toEqual(['prepare:synthetic-0', 'prepare:synthetic-1', 'discard:synthetic-0']); expect(installed.size).toBe(0); expect(manager.installedTileCount).toBe(0); expect(manager.accountedInstalledBytes).toBe(0); expect(manager.pendingOperationCount).toBe(0);
  });
  it('retains A until C commits and discards B when its obsolete stage resolves last', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [];
    const backing = testInstaller(f, installed, events);
    type Start = {tile: Readonly<NationalTileData>; context: Parameters<NationalInstaller['prepare']>[1]};
    const b = deferred<NationalStagedTile>(), c = deferred<NationalStagedTile>();
    const startedB = deferred<Start>(), startedC = deferred<Start>();
    const installer: NationalInstaller = { prepare: (tile, context) => {
      if (tile.id === 'synthetic-1') { startedB.resolve({tile, context}); return b.promise; }
      if (tile.id === 'synthetic-2') { startedC.resolve({tile, context}); return c.promise; }
      return backing.prepare(tile, context);
    } };
    const manager = coordinator(f, { installer });
    const near = demand(500), next = demand(1500), winning = demand(2500);
    expect((await manager.prepareCoverage(near)).ready).toBe(true);
    const obsolete = manager.prepareCoverage(next);
    const cancelled = expect(obsolete).rejects.toMatchObject({ name: 'AbortError' });
    const oldStage = await startedB.promise;
    const advancing = manager.prepareCoverage(winning);
    const newStage = await startedC.promise;
    expect(oldStage.context.signal.aborted).toBe(true);
    expect([...installed]).toEqual(['synthetic-0']);
    expect(manager.canAdvance(near)).toBe(true);
    expect(manager.canAdvance(winning)).toBe(false);
    c.resolve(await backing.prepare(newStage.tile, newStage.context));
    expect((await advancing).ready).toBe(true);
    b.resolve(await backing.prepare(oldStage.tile, oldStage.context));
    await cancelled;
    expect(events).toEqual(['prepare:synthetic-0', 'commit:synthetic-0', 'prepare:synthetic-2',
      'commit:synthetic-2', 'dispose:synthetic-0', 'prepare:synthetic-1', 'discard:synthetic-1']);
    expect([...installed]).toEqual(['synthetic-2']);
    expect(manager.installedIds).toEqual(['synthetic-2']);
    expect(manager.pendingOperationCount).toBe(0);
  });
  it('rolls back a partially committed batch once per successful resource in reverse order', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [];
    const installer: NationalInstaller = { prepare: async tile => {
      events.push('prepare:' + tile.id);
      const descriptor = f.descriptors.find(d => d.id === tile.id)!;
      return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128,
        commit: () => {
          events.push('commit:' + tile.id);
          if (tile.id === 'synthetic-1') throw new Error('second commit failed');
          installed.add(tile.id);
          return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128, dispose: () => { events.push('dispose:' + tile.id); installed.delete(tile.id); } };
        },
        discard: () => { events.push('discard:' + tile.id); installed.delete(tile.id); },
      };
    } };
    const manager = coordinator(f, { installer });
    await expect(manager.prepareCoverage(demand(990))).rejects.toThrow(/second commit failed/);
    expect(events).toEqual(['prepare:synthetic-0', 'prepare:synthetic-1', 'commit:synthetic-0', 'commit:synthetic-1', 'discard:synthetic-1', 'dispose:synthetic-0']);
    expect(installed.size).toBe(0); expect(manager.installedTileCount).toBe(0); expect(manager.accountedInstalledBytes).toBe(0); expect(manager.pendingOperationCount).toBe(0);
  });
  it('invalidates superseded pending work before rejecting an over-budget demand', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [], gate = deferred<NationalStagedTile>(), backing = testInstaller(f, installed, events);
    const installer: NationalInstaller = { prepare: (tile, context) => {
      if (tile.id !== 'synthetic-2') return backing.prepare(tile, context);
      events.push('prepare:' + tile.id); return gate.promise;
    } };
    const manager = coordinator(f, { installer, maximumResidentTiles: 3 });
    expect((await manager.prepareCoverage(demand(990))).ready).toBe(true);
    const pending = manager.prepareCoverage(demand(1990));
    await vi.waitFor(() => expect(events).toContain('prepare:synthetic-2'));
    const cancelled = expect(pending).rejects.toThrow(/cancelled/);
    await expect(manager.prepareCoverage(demand(2990))).rejects.toThrow(/configured budget/);
    const descriptor = f.descriptors[2]!;
    gate.resolve({ tileId: 'synthetic-2', sourceContentSha256: descriptor.contentSha256, residentBytes: 128,
      commit: () => { events.push('commit:synthetic-2'); installed.add('synthetic-2'); return { tileId: 'synthetic-2', sourceContentSha256: descriptor.contentSha256, residentBytes: 128, dispose: () => { events.push('dispose:synthetic-2'); installed.delete('synthetic-2'); } }; },
      discard: () => { events.push('discard:synthetic-2'); installed.delete('synthetic-2'); },
    });
    await cancelled;
    expect(events).not.toContain('commit:synthetic-2'); expect(events).toContain('discard:synthetic-2'); expect(installed.has('synthetic-2')).toBe(false);
    expect(manager.canAdvance(demand(990))).toBe(true); expect([...installed]).toEqual(['synthetic-0', 'synthetic-1']);
  });
  it('poisons collision state for an asynchronous rollback and consumes its rejection', async () => {
    const f = fixture(), manager = coordinator(f); await manager.prepareCoverage(demand());
    let rollbackStarted = false;
    const rollback = (async () => { rollbackStarted = true; throw new Error('late rollback rejection'); }) as unknown as () => void;
    expect(() => manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() { throw new Error('commit failed'); }, rollback }) })).toThrow(/Asynchronous|rollback failed/);
    expect(rollbackStarted).toBe(true); expect(manager.readiness(demand()).fatalError).toMatch(/Asynchronous|rollback/); expect(manager.canAdvance(demand())).toBe(false);
    manager.clear(); expect(manager.readiness(demand()).fatalError).toMatch(/Asynchronous|rollback/);
  });
  it('poisons asynchronous disposal, retains the lease, and permits a later synchronous retry', async () => {
    const f = fixture();
    let asynchronous = true, disposed = false;
    const dispose = (() => {
      if (asynchronous) return Promise.resolve();
      disposed = true; return undefined;
    }) as unknown as () => void;
    const installer: NationalInstaller = { prepare: async tile => {
      const descriptor = f.descriptors.find(d => d.id === tile.id)!;
      return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128,
        commit: () => ({ tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128, dispose }),
        discard: () => undefined,
      };
    } };
    const manager = coordinator(f, { installer });
    expect((await manager.prepareCoverage(demand())).ready).toBe(true);
    expect(() => manager.clear()).toThrow(/disposal failed|Asynchronous|cleanup incomplete/);
    expect(manager.residentTileCount).toBe(1); expect(disposed).toBe(false);
    asynchronous = false;
    expect(() => manager.clear()).not.toThrow();
    expect(disposed).toBe(true); expect(manager.residentTileCount).toBe(0); expect(manager.readiness(demand()).fatalError).toBeTruthy(); expect(manager.canAdvance(demand())).toBe(false);
  });
  it('blocks reentrant disposal inside a rebase commit before closed can change', async () => {
    const f = fixture(), manager = coordinator(f); await manager.prepareCoverage(demand());
    let reentrantError: unknown, readinessDuringCommit: boolean | undefined;
    expect(() => manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() {
      try { manager.dispose(); } catch (error) { reentrantError = error; }
      readinessDuringCommit = manager.canAdvance(demand());
    }, rollback() {} }) })).not.toThrow();
    expect(reentrantError).toBeInstanceOf(Error); expect(String((reentrantError as Error).message)).toMatch(/transaction/);
    expect(readinessDuringCommit).toBe(false); expect(manager.canAdvance(demand())).toBe(true);
  });
  it('acquires discard ownership before rejecting a malformed stage missing commit', async () => {
    const f = fixture(), discard = vi.fn();
    const installer: NationalInstaller = { prepare: async tile => {
      const descriptor = f.descriptors.find(d => d.id === tile.id)!;
      return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128, discard } as unknown as NationalStagedTile;
    } };
    const manager = coordinator(f, { installer });
    await expect(manager.prepareCoverage(demand())).rejects.toThrow(/Invalid staged national collision allocation/);
    expect(discard).toHaveBeenCalledOnce(); expect(manager.installedTileCount).toBe(0); expect(manager.accountedInstalledBytes).toBe(0); expect(manager.pendingOperationCount).toBe(0);
  });
  it('fails closed when a malformed stage has no callable discard to certify cleanup', async () => {
    const f = fixture();
    const installer: NationalInstaller = { prepare: async tile => {
      const descriptor = f.descriptors.find(d => d.id === tile.id)!;
      return { tileId: tile.id, sourceContentSha256: descriptor.contentSha256, residentBytes: 128, commit: () => { throw new Error('must not commit'); } } as unknown as NationalStagedTile;
    } };
    const manager = coordinator(f, { installer });
    await expect(manager.prepareCoverage(demand())).rejects.toThrow(/discard|allocation/);
    expect(manager.readiness(demand()).fatalError).toMatch(/discard/); expect(manager.canAdvance(demand())).toBe(false);
  });
  it('prevents abort listeners from nesting rebase or replacement while the winning generation installs', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [], gate = deferred<NationalStagedTile>(), backing = testInstaller(f, installed, events);
    const managerBox: { current?: NationalStreamingCoordinator } = {};
    let nestedRebaseError: unknown, nestedCoverageError: unknown, nestedCoverageFulfilled = false;
    const installer: NationalInstaller = { prepare: (tile, context) => {
      if (tile.id !== 'synthetic-0') return backing.prepare(tile, context);
      events.push('prepare:' + tile.id);
      context.signal.addEventListener('abort', () => {
        try { managerBox.current!.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() {}, rollback() {} }) }); } catch (error) { nestedRebaseError = error; }
        manager.prepareCoverage(demand(2990)).then(() => { nestedCoverageFulfilled = true; }, error => { nestedCoverageError = error; });
      }, { once: true });
      return gate.promise;
    } };
    const manager = coordinator(f, { installer });
    managerBox.current = manager;
    const initial = manager.prepareCoverage(demand());
    await vi.waitFor(() => expect(events).toEqual(['prepare:synthetic-0']));
    const winning = manager.prepareCoverage(demand(1990));
    await vi.waitFor(() => expect(events).toContain('prepare:synthetic-2'));
    const descriptor = f.descriptors[0]!;
    gate.resolve({ tileId: 'synthetic-0', sourceContentSha256: descriptor.contentSha256, residentBytes: 128,
      commit: () => { events.push('commit:synthetic-0'); installed.add('synthetic-0'); return { tileId: 'synthetic-0', sourceContentSha256: descriptor.contentSha256, residentBytes: 128, dispose: () => { events.push('dispose:synthetic-0'); installed.delete('synthetic-0'); } }; },
      discard: () => { events.push('discard:synthetic-0'); installed.delete('synthetic-0'); },
    });
    await expect(initial).rejects.toThrow(/cancelled/);
    expect((await winning).ready).toBe(true);
    await vi.waitFor(() => expect(nestedCoverageError).toBeInstanceOf(Error));
    expect(nestedCoverageFulfilled).toBe(false); expect(nestedRebaseError).toBeInstanceOf(Error); expect(String((nestedRebaseError as Error).message)).toMatch(/transaction/); expect(String((nestedCoverageError as Error).message)).toMatch(/transaction/);
    expect(events).toContain('discard:synthetic-0'); expect(events).not.toContain('commit:synthetic-0'); expect([...installed]).toEqual(['synthetic-1', 'synthetic-2']);
  });
  it('blocks committed lease accessor reentry before the second tile commit', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [], backing = testInstaller(f, installed, events);
    const installer: NationalInstaller = { prepare: async (tile, context) => {
      const stage = await backing.prepare(tile, context);
      if (tile.id !== 'synthetic-0') return stage;
      const descriptor = f.descriptors.find(d => d.id === tile.id)!;
      return { ...stage,
        commit: () => {
          events.push('commit:' + tile.id); installed.add(tile.id);
          return {
            get tileId() { manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() {}, rollback() {} }) }); return tile.id; },
            sourceContentSha256: descriptor.contentSha256,
            residentBytes: 128,
            dispose: () => { events.push('dispose:' + tile.id); installed.delete(tile.id); },
          };
        },
      };
    } };
    const manager = coordinator(f, { installer });
    const frame = manager.frame;
    await expect(manager.prepareCoverage(demand(990))).rejects.toThrow(/transaction/);
    expect(events).toEqual(['prepare:synthetic-0', 'prepare:synthetic-1', 'commit:synthetic-0', 'discard:synthetic-1', 'discard:synthetic-0']);
    expect(installed.size).toBe(0); expect(manager.installedTileCount).toBe(0); expect(manager.accountedInstalledBytes).toBe(0); expect(manager.pendingOperationCount).toBe(0); expect(manager.frame).toBe(frame);
  });
  it('blocks reentrant disposal from a transaction commit getter without latching closed', async () => {
    const f = fixture(), manager = coordinator(f); await manager.prepareCoverage(demand());
    let disposeError: unknown, commits = 0, rollbacks = 0;
    const transaction = {
      get commit() {
        try { manager.dispose(); } catch (error) { disposeError = error; }
        return () => { commits++; };
      },
      rollback() { rollbacks++; },
    };
    expect(() => manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => transaction })).not.toThrow();
    expect(disposeError).toBeInstanceOf(Error); expect(String((disposeError as Error).message)).toMatch(/synchronous national collision transaction/);
    expect(commits).toBe(1); expect(rollbacks).toBe(0); expect(manager.canAdvance(demand())).toBe(true);
  });
  it('discards a real old-frame stage exactly once after a successful rebase while retaining prior collision', async () => {
    const f = fixture(), installed = new Set<string>(), events: string[] = [], backing = testInstaller(f, installed, events);
    const gate = deferred<NationalStagedTile>(), started = deferred<Parameters<NationalInstaller['prepare']>[1]>();
    let reissued = false;
    const installer: NationalInstaller = { prepare: (tile, context) => {
      if (tile.id !== 'synthetic-1') return backing.prepare(tile, context);
      if (reissued) {
        expect(context.frame).toBe(manager.frame);
        expect(context.frame).not.toBe(previousFrame);
        expect(context.signal.aborted).toBe(false);
        return backing.prepare(tile, context);
      }
      started.resolve(context); return gate.promise;
    } };
    const manager = coordinator(f, { installer });
    expect((await manager.prepareCoverage(demand())).ready).toBe(true);
    const previousFrame = manager.frame;
    const pending = manager.prepareCoverage(demand(1490));
    const cancelled = expect(pending).rejects.toThrow(/cancelled/);
    const oldContext = await started.promise;
    manager.rebase({ ...origin, lon: origin.lon + .1 }, { prepare: () => ({ commit() {}, rollback() {} }) });
    expect(manager.frame).not.toBe(previousFrame);
    gate.resolve(await backing.prepare(f.tiles[1]!, oldContext));
    await cancelled;
    expect(events.filter(event => event === 'discard:synthetic-1')).toHaveLength(1);
    expect(events).not.toContain('commit:synthetic-1');
    expect([...installed]).toEqual(['synthetic-0']); expect(manager.installedIds).toEqual(['synthetic-0']); expect(manager.accountedInstalledBytes).toBe(128); expect(manager.pendingOperationCount).toBe(0); expect(manager.canAdvance(demand())).toBe(true);
    reissued = true;
    expect((await manager.prepareCoverage(demand(1490))).ready).toBe(true);
    expect([...installed]).toEqual(['synthetic-1']);
    expect(events.filter(event => event === 'commit:synthetic-1')).toHaveLength(1);
    expect(manager.pendingOperationCount).toBe(0);
  });
  it('re-reads metadata when one stage object is reused after clear', async () => {
    const f = fixture(), descriptor = f.descriptors[0]!;
    const stage: NationalStagedTile = {
      tileId: 'synthetic-0', sourceContentSha256: descriptor.contentSha256, residentBytes: 128,
      commit: () => ({ tileId: stage.tileId, sourceContentSha256: stage.sourceContentSha256, residentBytes: stage.residentBytes, dispose: () => undefined }),
      discard: () => undefined,
    };
    const manager = coordinator(f, { installer: { prepare: async () => stage } });
    expect((await manager.prepareCoverage(demand())).ready).toBe(true); expect(manager.accountedInstalledBytes).toBe(128);
    manager.clear(); expect(manager.accountedInstalledBytes).toBe(0); stage.residentBytes = 256;
    expect((await manager.prepareCoverage(demand())).ready).toBe(true); expect(manager.accountedInstalledBytes).toBe(256);
  });
  it('installs actual Rapier triangles and rebases their rigid bodies with a moving body without altering resources', async () => {
    await RAPIER.init();
    const f = fixture(2), world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const fixedBodies = new Set<number>();
    const installer: NationalInstaller = { prepare: async (tile, context) => {
      const positions: number[] = [], indices: number[] = [];
      for (const row of tile.samples) {
        const p = context.frame.toLocal({ lon: row[0], lat: row[1], height: row[5]! });
        positions.push(p.x, p.y, p.z - 4, p.x, p.y, p.z + 4);
      }
      for (let i = 0; i < tile.samples.length - 1; i++) { const j = i * 2; indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
      const residentBytes = positions.length * 4 + indices.length * 4;
      let body: RAPIER.RigidBody | undefined;
      const dispose = () => { if (body && world.getRigidBody(body.handle)) { fixedBodies.delete(body.handle); world.removeRigidBody(body); body = undefined; } };
      return { tileId: tile.id, sourceContentSha256: f.descriptors.find(d => d.id === tile.id)!.contentSha256, residentBytes,
        commit: () => {
          body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed()); fixedBodies.add(body.handle);
          world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(positions), new Uint32Array(indices)), body);
          return { tileId: tile.id, sourceContentSha256: f.descriptors.find(d => d.id === tile.id)!.contentSha256, residentBytes, dispose };
        }, discard: dispose,
      };
    } };
    const manager = coordinator(f, { installer, maximumInstalledBytesPerTile: 16384, installedBudgetBytes: 32768 });
    try {
      expect(world.colliders.len()).toBe(0); expect((await manager.prepareCoverage(demand())).ready).toBe(true); expect(world.colliders.len()).toBe(1);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(50, 10, 0).setLinvel(22, -.5, 3).setAngvel({ x: .2, y: .3, z: -.1 }));
      world.createCollider(RAPIER.ColliderDesc.cuboid(1, .5, 2), body); world.step();
      expect(world.castRay(new RAPIER.Ray({ x: 100, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }), 10, true)).not.toBeNull();
      const oldFrame = manager.frame, globalPosition = oldFrame.localToEcef(body.translation()), globalVelocity = oldFrame.directionToEcef(body.linvel()), globalAngular = oldFrame.directionToEcef(body.angvel()), globalForward = oldFrame.directionToEcef(forward(body.rotation()));
      const resources = { fuelLitres: 42.123, batteryKWh: 74.51, nitro: .314, damage: .27, time: 1598.77 }, before = JSON.stringify(resources);
      const nextOrigin = oldFrame.toGlobal({ x: 1000, y: 0, z: 500 });
      manager.rebase(nextOrigin, { prepare: transform => {
        const bodies: { body: RAPIER.RigidBody; state: ReturnType<typeof rebaseKinematics> }[] = [];
        world.forEachRigidBody(b => bodies.push({ body: b, state: { position: { ...b.translation() }, rotation: { ...b.rotation() }, linearVelocity: { ...b.linvel() }, angularVelocity: { ...b.angvel() } } }));
        const apply = (rebase: boolean) => { for (const entry of bodies) { const s = rebase ? rebaseKinematics(entry.state, transform) : entry.state; entry.body.setTranslation(s.position, false); entry.body.setRotation(s.rotation, false); entry.body.setLinvel(s.linearVelocity, false); entry.body.setAngvel(s.angularVelocity, false); } };
        return { commit: () => apply(true), rollback: () => apply(false) };
      } });
      expect(distance(manager.frame.localToEcef(body.translation()), globalPosition)).toBeLessThan(.0001);
      expect(distance(manager.frame.directionToEcef(body.linvel()), globalVelocity)).toBeLessThan(2e-6);
      expect(distance(manager.frame.directionToEcef(body.angvel()), globalAngular)).toBeLessThan(1e-7);
      expect(distance(manager.frame.directionToEcef(forward(body.rotation())), globalForward)).toBeLessThan(2e-6);
      expect(JSON.stringify(resources)).toBe(before); expect(manager.canAdvance(demand())).toBe(true); expect(fixedBodies.size).toBe(1);
      world.propagateModifiedBodyPositionsToColliders(); world.step();
      const rayPoint = oldFrame.transformTo(manager.frame).point({ x: 100, y: 5, z: 0 }), rayDirection = oldFrame.transformTo(manager.frame).direction({ x: 0, y: -1, z: 0 });
      expect(world.castRay(new RAPIER.Ray(rayPoint, rayDirection), 10, true)).not.toBeNull();
      manager.clear(); expect(fixedBodies.size).toBe(0); expect(world.colliders.len()).toBe(1);
    } finally { manager.dispose(); world.free(); }
  });
});

describe('road memory on a live drive with the field spread out', () => {
  const MB = 1024 ** 2, REAL = { maximumResidentTiles: 6, maximumInstalledBytesPerTile: 48 * MB, retentionMetres: 32 };
  function straight(count: number, bytes: number) {
    const f = fixture(count), installed = new Set<string>(), gates: Array<() => void> = [];
    const points = f.tiles.flatMap((tile, i) => i ? tile.samples.slice(1) : tile.samples).map(([lon, lat, chainage, , , height]) => ({ lon, lat, height: height!, chainage, width: 8, sourceId: 'synthetic' }));
    const route = new WorldRoute({ schemaVersion: 1, id: 'synthetic-field', title: 'Synthetic field', origin, points, sourceIds: ['synthetic'], fullRouteComplete: false, elevationStatus: 'Synthetic' });
    const installer: NationalInstaller = { prepare: async (tile, { signal }) => {
      await new Promise<void>(resolve => { gates.push(resolve); });
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
      const id = tile.id, sourceContentSha256 = f.descriptors.find(d => d.id === id)!.contentSha256;
      return { tileId: id, sourceContentSha256, residentBytes: bytes, discard: () => undefined,
        commit: () => { installed.add(id); return { tileId: id, sourceContentSha256, residentBytes: bytes, dispose: () => { installed.delete(id); } }; } };
    } };
    const body = (chainage: number, speedMps: number) => {
      const at = route.sample(chainage), state = createVehicleState('atlas-v16', { x: at.x, y: at.y + .5, z: at.z });
      state.heading = at.heading; state.speedMps = speedMps;
      for (const wheel of Object.values(state.wheels)) wheel.grounded = true;
      return { state, projection: route.project(at.x, at.z, chainage, 50) };
    };
    return { f, route, installer, installed, gates, body };
  }
  const settle = async (gates: Array<() => void>) => { for (const open of gates.splice(0)) open(); await new Promise(resolve => setTimeout(resolve, 0)); };

  /** Lets every waiting preparation finish until the request settles. */
  const finish = async <T>(gates: Array<() => void>, request: Promise<T>): Promise<T> => {
    let done = false;
    const settled = request.finally(() => { done = true; });
    settled.catch(() => undefined);
    while (!done) await settle(gates);
    return settled;
  };

  it('reproduces the old failure: two occupied tiles and one more to load exceed 96 MB for ever', async () => {
    const { f, installer, gates } = straight(6, 27 * MB), manager = coordinator(f, { ...REAL, installer, installedBudgetBytes: 96 * MB });
    const go = async (request: NationalDemand, live: boolean) => {
      return finish(gates, manager.prepareCoverage(request, live ? request : undefined, live).then(r => r.ready, (e: Error) => e.message));
    };
    const at = (chainage: number, velocityMps: number): NationalDemand => ({ chainage, velocityMps, latencySeconds: 0, brakingDecelerationMps2: 2 });
    expect(await go(at(990, 0), false)).toBe(true);
    manager.setOccupiedCollisionSpans([{ startChainage: 980, endChainage: 1010 }]);
    // Without the live rule nothing can be evicted and asking again repeats the same failure.
    expect(await go(at(990, 60), false)).toMatch(/configured budget/);
    expect(await go(at(990, 60), false)).toMatch(/configured budget/);
    // A live drive loads it, over the budget for a moment, and says by how much.
    expect(await go(at(990, 60), true)).toBe(true);
    expect(manager.overBudgetBytes).toBe((2 * 27 + 48 - 96) * MB);
  });

  it.each([['desktop', 6, 256], ['phone', 4, 160]] as const)('on a %s, a race over 30 km with the field spread over 3 km never runs out of room and never loses the player\'s road', { timeout: 60_000 }, async (_device, maximumResidentTiles, budget) => {
    const { f, route, installer, gates, body } = straight(34, 27 * MB), manager = coordinator(f, { ...REAL, maximumResidentTiles, installer, installedBudgetBytes: budget * MB });
    const errors: string[] = [];
    let waits = 0, released = 0, peakTiles = 0;
    const first = manager.prepareCoverage({ chainage: 1600, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 2, actorSpans: [{ startChainage: 1100, endChainage: 2900 }] });
    expect((await finish(gates, first)).ready).toBe(true);
    let chainage = 1600, tick = 0;
    while (chainage < 31_000) {
      tick++;
      const speed = 70 + 25 * Math.sin(tick / 40), player = body(chainage, speed);
      // Fifteen rivals, two police cars and eight civilians, from 1.4 km behind to 1.4 km ahead, some much faster.
      const others = Array.from({ length: 25 }, (_, i) => body(Math.max(20, Math.min(route.length - 20, chainage + 1450 * Math.sin(i * 1.7 + tick / 90))), 20 + (i * 13) % 75))
        .filter(b => keepsHandoffCoverage(player, b, () => manager.hasInstalledCollision(stoppingCollisionSpan(route, b.state, b.projection, 1, 1))));
      const all = [player, ...others];
      const kept = keepFittingBodies(all, bodies => {
        const spans = bodies.flatMap((b, i) => {
          const foot = sweptCollisionSpan(route, b.state, b.projection), stop = stoppingCollisionSpan(route, b.state, b.projection, 1, 1);
          return manager.hasInstalledCollision(foot) ? [manager.hasInstalledCollision(stop) ? stop : foot] : i ? [] : [null];
        });
        if (spans.includes(null)) return false;
        manager.setOccupiedCollisionSpans(spans as { startChainage: number; endChainage: number }[]);
        return true;
      }, bodies => manager.fitsOccupied(fullDriveCoverage(route, bodies, 1, 0)))!;
      expect(kept, `the player has road at ${chainage.toFixed(0)} m`).not.toBeNull();
      released += all.length - kept.length;
      const fits = (d: NationalDemand) => manager.fitsOccupied(d), safe = driveCoverage(route, kept, 1, 0, fits);
      // However far the field is spread, the player's own whole stopping distance is part of the request.
      const own = stoppingCollisionSpan(route, player.state, player.projection, 1, 1), asked = new Set(manager.required(safe).map(t => t.id));
      expect(manager.required({ ...safe, velocityMps: 0, actorSpans: [own] }).every(t => asked.has(t.id))).toBe(true);
      if (!manager.readiness(safe).ready) {
        waits++;
        const loading = manager.prepareCoverage(safe, { ...safe, velocityMps: 0, actorSpans: [] }, true).then(r => { if (!r.ready) errors.push('not ready'); }, (e: Error) => { errors.push(e.message); });
        await finish(gates, loading);
        expect(errors).toEqual([]);
        continue;
      }
      const ahead = limitPrefetchToPlayer(route, driveCoverage(route, kept, 1, 4, fits), kept, 1, span => manager.hasInstalledCollision(span));
      if (manager.fitsOccupied(ahead)) manager.prepareCoverage(ahead, safe, true).catch((e: Error) => { if (e.name !== 'AbortError') errors.push(e.message); });
      // Each tile takes about two seconds to prepare.
      if (tick % 8 === 0) await settle(gates); else await new Promise(resolve => setTimeout(resolve, 0));
      peakTiles = Math.max(peakTiles, manager.residentTileCount);
      expect(manager.fitsOccupied(safe) || kept.length > 0).toBe(true);
      chainage += speed * .25;
    }
    expect(errors).toEqual([]);
    if (maximumResidentTiles === 4) expect(released).toBeGreaterThan(0);
    expect(peakTiles).toBeLessThanOrEqual(maximumResidentTiles + 1);
    expect(manager.overBudgetBytes).toBeLessThanOrEqual(48 * MB);
    expect(waits).toBeLessThan(60);
  });
  it('keeps a tile\'s work when the next request still needs it, and repeats a dropped download', async () => {
    const { f, installer, gates } = straight(5, 20 * MB);
    let fetches = 0, prepared = 0, drops = 1;
    const manager = coordinator(f, { ...REAL, installedBudgetBytes: 256 * MB, retryDelaysMs: [1, 1], readTimeoutMs: 1000,
      installer: { prepare: (tile, context) => { prepared++; return installer.prepare(tile, context); } },
      fetcher: async (url, init) => { fetches++; if (drops-- > 0) throw new TypeError('Failed to fetch'); return f.fetcher(url, init); } });
    const live = (chainage: number, to: number): NationalDemand => ({ chainage, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 2, actorSpans: [{ startChainage: chainage, endChainage: to }] });
    const first = manager.prepareCoverage(live(500, 900), undefined, true).catch((e: Error) => e.name);
    await vi.waitFor(() => expect(prepared).toBe(1));
    const second = manager.prepareCoverage(live(500, 1500), undefined, true);
    expect((await finish(gates, second)).ready).toBe(true);
    expect(await first).toBe('AbortError');
    expect({ prepared, fetches }).toEqual({ prepared: 2, fetches: 3 });
  });
  it('installs the road nearest the car first on a live drive, without waiting for the download of what lies beyond', async () => {
    const f = fixture(5), installed = new Set<string>(), slow = deferred<void>(), asked: string[] = [];
    const fetcher = (async (url: string | URL | Request) => { asked.push(String(url)); if (/\/[34]\.json/.test(String(url))) await slow.promise; return f.fetcher(url); }) as typeof fetch;
    const manager = coordinator(f, { fetcher, installer: testInstaller(f, installed), maximumResidentTiles: 5, retentionMetres: 1 });
    await manager.prepareCoverage(demand(500), undefined, true);
    const view = { ...demand(500), actorSpans: [{ startChainage: 500, endChainage: 4900 }] }, loading = manager.prepareCoverage(view, demand(500), true);
    await vi.waitFor(() => { expect([...installed]).toEqual(['synthetic-0', 'synthetic-1', 'synthetic-2']); });
    expect(asked.at(-1)).toContain('/3.json'); expect(asked.join()).not.toContain('/4.json'); // One download ahead, not the whole view at once.
    expect(manager.installedBeyond(demand(500), 2500)).toBe(true); expect(manager.installedBeyond(view, 9000)).toBe(false);
    slow.resolve(); expect((await loading).ready).toBe(true); expect(installed.size).toBe(5);
    expect(manager.installedBeyond(demand(4500),2500,-1)).toBe(true);
    expect(manager.installedBeyond(demand(4500),4200,-1)).toBe(false);
    expect(manager.installedBeyond(view,0,-1)).toBe(false);
  });
  it('gives up a download that stalls instead of waiting for ever', async () => {
    const { f, installer } = straight(4, 20 * MB);
    const manager = coordinator(f, { ...REAL, installedBudgetBytes: 256 * MB, installer, retryDelaysMs: [1], readTimeoutMs: 20, fetcher: () => new Promise<Response>(() => undefined) });
    await expect(manager.prepareCoverage(demand(), undefined, true)).rejects.toThrow(/took too long/);
    expect(manager.pendingOperationCount).toBe(0);
  });
});

it('retries a silent tile-worker read on the page when the national attempt deadline expires first',async()=>{
 const f=fixture(2),port={postMessage:vi.fn(),terminate:vi.fn(),onmessage:null,onerror:null} as unknown as WorkshopPort,workshop=new TileWorkshop(port,2000),fallback=vi.fn(async(id:string)=>f.tiles.find(tile=>tile.id===id)!);
 port.onmessage!({data:{type:'ready'}} as MessageEvent<WorkshopReply>);
 const manager=coordinator(f,{readTimeoutMs:25,retryDelaysMs:[1],readTile:async(descriptor,_manifest,_url,options)=>await workshop.read(descriptor.id,options.signal)??fallback(descriptor.id)});
 try{expect((await manager.prepareCoverage(demand())).ready).toBe(true);expect(fallback).toHaveBeenCalledExactlyOnceWith('synthetic-0');expect(port.terminate).toHaveBeenCalledOnce();expect(workshop.ready).toBe(false);expect(manager.pendingOperationCount).toBe(0);expect(manager.installedIds).toEqual(['synthetic-0']);}
 finally{workshop.dispose();}
});
