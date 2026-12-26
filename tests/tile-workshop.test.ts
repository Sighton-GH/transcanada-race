/** The tile worker's code (src/app/tile-workshop*.ts), joined to the page's side without a real worker. */
import { afterEach, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { GAME_UPDATED } from '../src/app/section-error';
import { surfacePieces } from '../src/app/surface-pieces';
import { TileWorkshop, type WorkshopPort, type WorkshopReply, type WorkshopRequest } from '../src/app/tile-workshop';
import { TileWorkshopHost } from '../src/app/tile-workshop-host';
import { WorldStreamingPilot, roadMemory, type PilotSection } from '../src/app/world-streaming-pilot';
import { partitionStreamedSurface } from '../src/render/mesh-geometry';
import type { SurfaceMesh } from '../src/render/world';
import { createVehicleState } from '../src/vehicles';
import type { Vec3 } from '../src/world/geodesy';
import { loadRaceWorld, type RaceWorld } from '../src/world/race-world';
import { RACE_SECTIONS } from '../src/race/legs';
import { openRaceRoad } from '../src/race/open-race-road';
import { raceWorldFetch } from './support/race-world-fetch';

afterEach(() => { vi.unstubAllGlobals(); });

/** A worker that lives in this thread; messages are copied as a real one copies them. */
function localWorker(): WorkshopPort & { host: TileWorkshopHost; transferred: number } {
  const port = { onmessage: null, onerror: null, transferred: 0, terminate() { port.onmessage = null; } } as unknown as WorkshopPort & { host: TileWorkshopHost; transferred: number };
  port.host = new TileWorkshopHost((reply: WorkshopReply, transfer) => {
    port.transferred += transfer.reduce<number>((sum, item) => sum + (item instanceof ArrayBuffer ? item.byteLength : 0), 0);
    const data = structuredClone(reply, { transfer });
    setTimeout(() => port.onmessage?.({ data } as MessageEvent<WorkshopReply>), 0);
  }, raceWorldFetch());
  port.postMessage = (message: WorkshopRequest) => { port.host.receive(structuredClone(message)); };
  return port;
}
interface Drawn { kind: string; mesh: SurfaceMesh; uvs: readonly number[]; anchor: Vec3 }
async function install(race: RaceWorld, startWorkshop?: () => TileWorkshop | null) {
  const drawn = new Map<string, Drawn>(), solid = new Set<SurfaceMesh>(), trunks = new Map<string, unknown>();
  const physics = { addSurface: (mesh: SurfaceMesh) => { solid.add(mesh); return {}; }, removeSurface: () => {}, trees: { addTile: (id: string, list: unknown) => { trunks.set(id, list); }, removeTile: (id: string) => { trunks.delete(id); } } } as unknown as PhysicsWorld;
  const renderer = { useStreamedSurfaces() {}, installStreamedSurface(id: string, kind: string, mesh: SurfaceMesh, uvs: readonly number[], anchor?: Readonly<Vec3>) {
    drawn.set(id + '/' + kind, { kind, mesh, uvs, anchor: { ...anchor! } });
    return () => { drawn.delete(id + '/' + kind); };
  } };
  const sections: PilotSection[] = race.sections.map(section => ({ route: section.world.route, startM: section.startM, endM: section.endM, offsetM: section.offsetM,
    routeSha256: section.world.manifest.route.sha256, terrainSha256: section.world.manifest.terrain!.sha256, fetch: section.fetch, servedAt: section.leg.servedAt,
    grading: { waterLevelLocal: section.world.terrain.waterLevelLocal, ground: (x: number, z: number) => section.world.terrain.sampleHeight(x, z) } }));
  const pilot = await WorldStreamingPilot.install(race.route, race.manifest.route.sha256, race.manifest.terrain!.sha256, physics, renderer, new AbortController().signal, undefined, 'handoff', undefined, { waterLevelLocal: race.terrain.waterLevelLocal }, raceWorldFetch(), sections, startWorkshop);
  return { pilot, drawn, solid, trunks };
}
const at = (chainage: number, ahead = 0) => ({ chainage, velocityMps: 0, latencySeconds: 0, brakingDecelerationMps2: 6, actorSpans: [{ startChainage: chainage, endChainage: chainage + ahead }] });

it('makes every surface, tree and render buffer of a tile exactly as the page does, across a section join', { timeout: 120_000 }, async () => {
  vi.stubGlobal('fetch', raceWorldFetch());
  const race = await loadRaceWorld(raceWorldFetch()), join = race.sections[1]!.startM;
  const page = await install(race), port = localWorker(), workshop = new TileWorkshop(port), worker = await install(race, () => workshop);
  try {
    await vi.waitFor(() => { expect(workshop.ready).toBe(true); }, 60_000);
    // Two tiles before the join and the first one after it: ground joins, the bend, the apron and the shifted overlays.
    for (const side of [page, worker]) for (const chainage of [join - 2600, join - 900, join + 60]) expect((await side.pilot.prepareCoverage(at(chainage, 300))).ready).toBe(true);
    expect(workshop.counts).toMatchObject({ here: 0 }); expect(workshop.counts.prepared).toBeGreaterThanOrEqual(3);
    expect([...worker.drawn.keys()].sort()).toEqual([...page.drawn.keys()].sort());
    expect(page.drawn.size).toBeGreaterThanOrEqual(6);
    let parts = 0;
    for (const [key, made] of worker.drawn) {
      const own = page.drawn.get(key)!, { prepared, groundCover, ...rest } = made.mesh, { groundCover: ownCover, ...ownRest } = own.mesh;
      expect(rest, key).toEqual(ownRest);
      expect({ anchor: made.anchor, solid: worker.solid.has(made.mesh) }, key).toEqual({ anchor: own.anchor, solid: page.solid.has(own.mesh) });
      expect(Array.from(made.uvs), key).toEqual(Array.from(own.uvs));
      expect(Object.keys(groundCover ?? {}), key).toEqual(Object.keys(ownCover ?? {}));
      if (made.kind === 'sign') { expect(prepared).toBeUndefined(); continue; }
      if (!prepared) continue; // buildings drawn from their own buffers
      const expected = ownCover && Object.keys(ownCover).length ? Object.values(ownCover).flatMap(indices => partitionStreamedSurface(made.kind, own.mesh.positions, indices, own.uvs)) : partitionStreamedSurface(made.kind, own.mesh.positions, own.mesh.indices, own.uvs);
      const got = prepared.surface ?? Object.values(prepared.cover!).flat();
      expect(got.length, key).toBe(expected.length);
      got.forEach((part, i) => {
        parts++;
        expect(Array.from(part.indices), key).toEqual(expected[i]!.indices);
        expect(part.positions, key).toEqual(Float32Array.from(expected[i]!.positions)); expect(part.normals, key).toEqual(Float32Array.from(expected[i]!.normals)); expect(part.uvs, key).toEqual(Float32Array.from(expected[i]!.uvs));
      });
    }
    expect(parts).toBeGreaterThan(5);
    expect([...worker.trunks]).toEqual([...page.trunks]);
    expect(port.transferred).toBeGreaterThan(1e6);
    // A worker that breaks is not the end: the page prepares the next tile.
    port.onerror?.({ message: 'test' } as ErrorEvent);
    expect((await worker.pilot.prepareCoverage(at(join + 3000, 300))).ready).toBe(true);
    expect(worker.pilot.diagnostics(join).workshop).toMatchObject({ state: 'broken', waiting: 0 });
  } finally { page.pilot.dispose(); worker.pilot.dispose(); }
});

it('stops waiting for a tile nobody needs, passes a lost connection on, and does the work here while the worker is silent', async () => {
  const sent: WorkshopRequest[] = [], port = { postMessage: (m: WorkshopRequest) => { sent.push(m); }, terminate: vi.fn(), onmessage: null, onerror: null } as unknown as WorkshopPort;
  const workshop = new TileWorkshop(port), say = (data: WorkshopReply) => port.onmessage!({ data } as MessageEvent<WorkshopReply>);
  expect(await workshop.read('a', new AbortController().signal)).toBeNull();
  say({ type: 'ready' });
  const stop = new AbortController(), cancelled = workshop.prepare('a', stop.signal);
  stop.abort(); await expect(cancelled).rejects.toThrow(/cancelled/);
  expect(sent.slice(-2)).toEqual([{ type: 'prepare', id: 1, tileId: 'a' }, { type: 'release', id: 1 }]);
  const reading = workshop.read('a', new AbortController().signal);
  say({ type: 'failed', id: 2, name: 'TypeError', message: 'Failed to fetch' });
  await expect(reading).rejects.toBeInstanceOf(TypeError);
  vi.useFakeTimers();
  try {
    const silent = workshop.prepare('b', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await silent).toBeNull(); expect(port.terminate).toHaveBeenCalledOnce(); expect(workshop.ready).toBe(false);
  } finally { vi.useRealTimers(); }
});

it('goes on waiting while the worker says that a section is on its way, and passes on that the game was updated', async () => {
  const port = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null } as unknown as WorkshopPort;
  vi.useFakeTimers();
  try {
    const workshop = new TileWorkshop(port), say = (data: WorkshopReply) => port.onmessage!({ data } as MessageEvent<WorkshopReply>);
    say({ type: 'ready' });
    let done = false;
    const loading = workshop.load('b', new AbortController().signal).then(result => { done = true; return result; });
    expect(workshop.arriving).toBe(false);
    for (let i = 0; i < 8; i++) { await vi.advanceTimersByTimeAsync(20_000); say({ type: 'busy' }); expect(workshop.arriving).toBe(true); expect(done).toBe(false); }
    say({ type: 'done', id: 1, tile: null });
    expect(await loading).toBe(true); expect(port.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(11_000); expect(workshop.arriving).toBe(false);
    const gone = workshop.load('c', new AbortController().signal);
    say({ type: 'failed', id: 2, name: 'SectionUnavailableError', message: GAME_UPDATED });
    await expect(gone).rejects.toMatchObject({ name: 'SectionUnavailableError', message: GAME_UPDATED });
  } finally { vi.useRealTimers(); }
});

it('waits for a worker whose section stands still, but does not call that arriving', async () => {
  const port = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null } as unknown as WorkshopPort;
  vi.useFakeTimers();
  try {
    const workshop = new TileWorkshop(port), say = (data: WorkshopReply) => port.onmessage!({ data } as MessageEvent<WorkshopReply>);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    say({ type: 'ready' });
    const loading = workshop.load('b', new AbortController().signal);
    for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(20_000); say({ type: 'alive' }); expect(workshop.arriving).toBe(false); }
    expect(port.terminate).not.toHaveBeenCalled();
    // One that says nothing at all is still given up.
    await vi.advanceTimersByTimeAsync(31_000); expect(await loading).toBe(false); expect(port.terminate).toHaveBeenCalled();
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); }
});

it.each([['stands still for 12 s and then comes slowly', 12_000, 60], ['is given up once and comes with the next try', 100_000, 40]] as const)('keeps its worker while a section %s', { timeout: 60_000 }, async (_what, stillMs, seconds) => {
  const read = raceWorldFetch(), section = RACE_SECTIONS.length - 1, folder = RACE_SECTIONS[section]!.leg.servedAt, realTimeout = globalThis.setTimeout;
  const tileId = [...(await openRaceRoad(read)).tiles].filter(([, at]) => at.index === section)[3]![0];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  try {
    let tries = 0;
    // The route file of the section comes in as many pieces as seconds; the first try stops after the third of them.
    const slow: typeof fetch = async (input, init) => {
      const response = await read(input, init), url = String(input);
      if (!url.startsWith(folder) || !url.includes('/route-')) return response;
      const bytes = new Uint8Array(await response.arrayBuffer()), size = Math.ceil(bytes.length / seconds), first = ++tries === 1;
      let sent = 0, stopped = false;
      init!.signal!.addEventListener('abort', () => { stopped = true; });
      return new Response(new ReadableStream({ start(controller) {
        const push = () => {
          if (stopped) return;
          if (sent * size >= bytes.length) { controller.close(); return; }
          controller.enqueue(bytes.slice(sent * size, ++sent * size));
          setTimeout(push, first && sent === 3 ? stillMs : 1000);
        };
        push();
      } }));
    };
    const terminate = vi.fn(), said: string[] = [], port = { onmessage: null, onerror: null, terminate } as unknown as WorkshopPort;
    const host = new TileWorkshopHost(reply => { said.push(reply.type); setTimeout(() => port.onmessage?.({ data: reply } as MessageEvent<WorkshopReply>), 0); }, slow);
    port.postMessage = message => { host.receive(message); };
    // The clock is the test's, but unpacking and checking what was read takes real time.
    const pass = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await new Promise<void>(resolve => { realTimeout(resolve, 10); }); };
    const workshop = new TileWorkshop(port);
    for (let i = 0; i < 1000 && !workshop.ready; i++) await pass(1);
    let loaded: boolean | null = null;
    void workshop.load(tileId, new AbortController().signal).then(done => { loaded = done; });
    for (let s = 0; s < 200 && loaded === null; s++) await pass(1000);
    expect(loaded).toBe(true); expect(terminate).not.toHaveBeenCalled(); expect(workshop.diagnostics.state).toBe('ready');
    expect(tries).toBe(stillMs > 15_000 ? 2 : 1); expect(said).toContain('busy'); expect(said).toContain('alive');
  } finally { vi.useRealTimers(); }
});

it('builds collision ahead in pieces that nothing touches until it is switched on, and then drives exactly as on one piece', async () => {
  // A rolling field of 60 x 60 cells.
  const positions: number[] = [], indices: number[] = [], n = 61;
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) positions.push((x - 30) * 2, Math.sin(x / 5) * .3 + Math.cos(z / 7) * .3, (z - 10) * 2);
  for (let z = 0; z < n - 1; z++) for (let x = 0; x < n - 1; x++) { const a = z * n + x; indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
  const surface: SurfaceMesh = { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }, pieces = [...surfacePieces(surface, 1000)];
  expect(pieces.length).toBe(8);
  const corners = (m: SurfaceMesh) => Array.from(m.indices, i => [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]]);
  expect(pieces.flatMap(corners)).toEqual(corners(surface));
  const drive = async (staged: boolean) => {
    const state = createVehicleState('atlas-v16', { x: .3, y: 1.4, z: 0 }), physics = await PhysicsWorld.create(null, null, state), anchor = { x: 0, y: 0, z: 0 }, path: number[] = [];
    try {
      if (staged) {
        const colliders = pieces.map(part => physics.stageSurface(part, anchor, true));
        expect(physics.lowestStaticCollisionY).toBeNull();
        const before = physics.state.position.y; for (let i = 0; i < 6; i++) physics.step({ throttle: 0, brake: 0, steer: 0 });
        expect(physics.state.position.y).toBeLessThan(before);
        // An origin shift while they wait moves them too.
        physics.rebase({ x: 256, y: 0, z: 0 }); physics.rebase({ x: -256, y: 0, z: 0 });
        physics.removeSurface(physics.stageSurface(pieces[0]!, anchor));
        physics.setVehicle(createVehicleState('atlas-v16', { x: .3, y: 1.4, z: 0 }));
        for (const collider of colliders) physics.enableSurface(collider);
        expect(() => physics.enableSurface(colliders[0]!)).toThrow(/staged/);
      } else physics.addSurface(surface, anchor, true);
      for (let i = 0; i < 480; i++) physics.step({ throttle: .6, brake: 0, steer: .05 });
      const p = physics.state.position; path.push(p.x, p.y, p.z, physics.state.speedMps);
      return path;
    } finally { physics.dispose(); }
  };
  const whole = await drive(false), split = await drive(true);
  expect(whole[2]).toBeGreaterThan(15);
  split.forEach((value, i) => { expect(value).toBeCloseTo(whole[i]!, 3); });
});

it('keeps less road in memory on phones and small devices', () => {
  const small = { tiles: 4, installedBytes: 160 * 1024 ** 2 }, large = { tiles: 6, installedBytes: 256 * 1024 ** 2 };
  expect(roadMemory({ maxTouchPoints: 5 }, true)).toEqual(small);
  expect(roadMemory({ deviceMemory: 4, maxTouchPoints: 0 }, false)).toEqual(small);
  expect(roadMemory({ deviceMemory: 8, maxTouchPoints: 10 }, false)).toEqual(large);
  expect(roadMemory(undefined, false)).toEqual(large);
});
