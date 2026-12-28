import { expect, it } from 'vitest';
import { parcels, unpack, type Parcel } from '../src/app/tile-parcels';
import type { WorkshopSurface } from '../src/app/tile-workshop';
import { TileTimer } from '../src/app/tile-workshop-timing';
import { roadside } from '../src/app/tile-land';
import { geodesicDistance, LocalFrame } from '../src/world/geodesy';
import { WorldRoute, type RouteCoordinate } from '../src/world/route';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { bankGrid, type outline } from '../src/world/water-outline';

it('G16: adds up the steps of a tile that come more than once', () => {
  let t = 0; const timer = new TileTimer(() => t++);
  timer.mark('read'); timer.mark('read'); expect(timer.times.read).toBe(2);
});

const list = (n: number) => Array.from({ length: n }, (_, k) => k / 7);
it('G16: a surface sent part by part is the same surface, plain lists and shared memory included', () => {
  const positions = Float32Array.from(list(900)), surface = (kind: string): WorkshopSurface => ({ kind, solid: true, anchor: { x: 1, y: 2, z: 3 }, uvs: list(600),
    mesh: { positions, indices: Uint32Array.of(0, 1, 2), groundCover: { rock: [0, 1, 2] }, prepared: { surface: [{ key: 'a', positions: positions.subarray(9), normals: [0, 1, 0], indices: [0], colors: [], uvs: [] }] } } });
  const sent = [structuredClone(surface('terrain')), structuredClone(surface('road'))], page: WorkshopSurface[] = []; let messages = 0;
  for (const [index, own] of sent.entries()) for (const [parcel, buffers] of parcels(own, index)) { messages++; unpack(page, structuredClone(parcel, { transfer: [...buffers] }) as Parcel); }
  expect(page).toEqual([surface('terrain'), surface('road')]);
  expect(Array.isArray(page[0]!.uvs)).toBe(true);
  // What moves a point of the ground moves it in what is drawn too.
  expect((page[0]!.mesh.prepared!.surface![0]!.positions as Float32Array).buffer).toBe(page[0]!.mesh.positions.buffer);
  expect(messages).toBeGreaterThan(6);
});
it('G16: no message holds long plain lists', () => {
  const surface: WorkshopSurface = { kind: 'road', solid: true, anchor: { x: 0, y: 0, z: 0 }, uvs: list(50_000), mesh: { positions: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) } };
  for (const [parcel] of parcels(surface, 0)) for (const value of Object.values(parcel.parts ?? {})) expect(Array.isArray(value) && value.length > 511).toBe(false);
});
/** A made-up road that bends back on itself. */
function windingRoute(): WorldRoute {
  const origin = { lat: 49.3, lon: -123.1, height: 0 }, frame = new LocalFrame(origin), points: RouteCoordinate[] = [];
  for (let s = 0, chainage = 0; s <= 3000; s += 10) {
    const geo = frame.toGlobal({ x: 420 * Math.sin(s / 260), y: 0, z: s * .5 });
    if (points.length) chainage += geodesicDistance(points.at(-1)!, geo);
    points.push({ ...geo, chainage, width: 8, sourceId: 'made-up' });
  }
  return new WorldRoute({ schemaVersion: 1, id: 'made-up', title: 'Made up', fullRouteComplete: false, elevationStatus: 'flat', sourceIds: ['made-up'], origin, points });
}
it('G16: the place beside the road found by squares is the one a search of every station finds', () => {
  const route = windingRoute(), near = roadside(route, 0, route.length), n = Math.max(2, Math.ceil(route.length / 20) + 1);
  for (let k = 0; k < 400; k++) {
    const p = route.sample(route.length * ((k * 37) % 400) / 400), x = p.x + ((k * 53) % 700) - 350, z = p.z + ((k * 91) % 700) - 350; let best = Infinity;
    for (let i = 0; i < n; i++) { const s = route.sample(route.length * i / (n - 1)), d = (s.x - x) ** 2 + (s.z - z) ** 2; best = Math.min(best, d); }
    const s = route.sample(near(x, z).chainage);
    expect(Math.hypot(s.x - x, s.z - z)).toBeLessThan(Math.sqrt(best) * 1.02 + 1);
  }
});

it('G16: the size of the squares a surface is searched by changes no answer', () => {
  // Uneven: a fine strip along a slant, and large triangles round it.
  const positions: number[] = [], indices: number[] = [], sheet = (n: number, size: number, x0: number, z0: number, lift: number) => {
    const first = positions.length / 3;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const x = x0 + (i + j * .7) * size, z = z0 + (j - i * .4) * size; positions.push(x, lift + Math.sin(x * .05) * 3 + Math.cos(z * .07) * 2, z); }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = first + i * (n + 1) + j; indices.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  };
  sheet(60, 1.5, -40, 10, 4); sheet(8, 60, -300, -100, 0);
  const surface = { positions: Float32Array.from(positions), indices }, asked = new SurfaceSampler([surface], 128);
  for (let k = 0; k < 3000; k++) {
    const x = -320 + (k * 37 % 997), z = -320 + (k * 61 % 991), p = surface.positions; let top: number | undefined;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t]! * 3, indices[t + 1]! * 3, indices[t + 2]! * 3] as const, d = (p[b + 2]! - p[c + 2]!) * (p[a]! - p[c]!) + (p[c]! - p[b]!) * (p[a + 2]! - p[c + 2]!);
      const u = ((p[b + 2]! - p[c + 2]!) * (x - p[c]!) + (p[c]! - p[b]!) * (z - p[c + 2]!)) / d, v = ((p[c + 2]! - p[a + 2]!) * (x - p[c]!) + (p[a]! - p[c]!) * (z - p[c + 2]!)) / d, w = 1 - u - v;
      if (Math.min(u, v, w) < -1e-7) continue;
      const height = u * p[a + 1]! + v * p[b + 1]! + w * p[c + 1]!; if (top === undefined || height > top) top = height;
    }
    expect(asked.sampleHeight(x, z)).toBe(top);
  }
});
it('G16: a bank is cut into the ground once, and only where it runs', () => {
  const positions: number[] = [], indices: number[] = [], n = 40, size = 10;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) positions.push(i * size, 0, j * size);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; indices.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  // A lake with one straight bank along x = 203.
  const map = { hit: (x: number) => x < 203, bank: (x: number, _z: number, r: number) => Math.abs(x - 203) <= r, nearby: () => true } as unknown as ReturnType<typeof outline>;
  const tile = { mesh: { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }, anchor: { x: 0, y: 0, z: 0 } }, before = positions.length / 3;
  bankGrid(tile, map, () => 10, 'c');
  const p = tile.mesh.positions, added = p.length / 3 - before; let onBank = 0;
  for (let k = before * 3; k < p.length; k += 3) { expect(Math.abs(p[k]! - 203)).toBeLessThan(size * 1.5); if (Math.abs(p[k]! - 203) < .1) onBank++; }
  // 400 m of bank with a point every 3.5 m or so, and a few beside each to get there.
  expect(onBank).toBeGreaterThan(80); expect(added).toBeLessThan(900);
});
it('G16: a piece with too much shore gets a coarser bank everywhere but at the joint, whole triangles and no slivers', () => {
  const n = 120, size = 10, make = () => {
    const positions: number[] = [], indices: number[] = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) positions.push(i * size, 0, j * size);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; indices.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
    return { mesh: { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), groundCover: { grass: indices.filter((_, k) => Math.floor(k / 3) % 2 === 0) } }, anchor: { x: 0, y: 0, z: 0 } };
  };
  // Ditches 80 m apart: `short` leaves only the first few of them.
  const world = (to: number) => ({
    hit: (x: number, z: number) => x < to && ((x + z * .3) % 80 + 80) % 80 < 9, nearby: () => true,
    bank: (x: number, z: number, r: number) => { if (x - r > to) return false; const d = (((x + z * .3) % 80) + 80) % 80; return Math.min(d, Math.abs(d - 9), 80 - d) <= r; },
  }) as unknown as ReturnType<typeof outline>;
  const joint = (_x: number, z: number) => z < .01, along = (tile: ReturnType<typeof make>) => {
    const out: number[] = []; for (let k = 0; k < tile.mesh.positions.length; k += 3) if (tile.mesh.positions[k + 2]! < 1e-6 && tile.mesh.positions[k]! < 200) out.push(tile.mesh.positions[k]!);
    return out.sort((a, b) => a - b);
  };
  const long = make(), short = make(); bankGrid(long, world(1e9), () => 10, 'c', joint); bankGrid(short, world(220), () => 10, 'c', joint);
  expect(long.mesh.positions.length / 3 - 121 * 121).toBeGreaterThan(4_000); expect(long.mesh.indices.length / 3).toBeLessThan(60_000);
  expect(along(long).length).toBeGreaterThan(30); expect(along(long)).toEqual(along(short));
  const p = long.mesh.positions, area = (list: ArrayLike<number>) => {
    let sum = 0, slivers = 0;
    for (let k = 0; k < list.length; k += 3) {
      const [a, b, c] = [list[k]! * 3, list[k + 1]! * 3, list[k + 2]! * 3], twice = (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!) - (p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!);
      const side = Math.max(...[[a, b], [b, c], [c, a]].map(([u, v]) => Math.hypot(p[u!]! - p[v!]!, p[u! + 2]! - p[v! + 2]!)));
      expect(twice).toBeLessThan(0); sum -= twice / 2; if (side > 8 && -twice / side < .05) slivers++;
    }
    return { sum, slivers };
  };
  const all = area(long.mesh.indices); expect(all.sum).toBeCloseTo((n * size) ** 2, -1); expect(all.slivers).toBe(0);
  // Half of every square was grass, and still is.
  expect(area(long.mesh.groundCover!.grass!).sum).toBeCloseTo((n * size) ** 2 / 2, -1);
});
