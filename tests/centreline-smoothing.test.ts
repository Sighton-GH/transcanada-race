import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { smoothCentreline, taperWidths } from '../src/world/centreline-smoothing';
import { geodesicDistance, LocalFrame } from '../src/world/geodesy';
import { HOPE_SCORING_CHAINAGE_M, WorldRoute, type RoutePackage } from '../src/world/route';
import { applyHopeLaneSections } from '../src/world/highway-lanes';

const origin = { lat: 49.373323, lon: -123.2720333, height: 20 };

function polyline(vertices: Array<[number, number]>, step = 6) {
  const frame = new LocalFrame(origin), points: Array<{ lat: number; lon: number; height: number; chainage: number; width: number; x: number; z: number }> = [];
  let chainage = 0;
  for (let v = 1; v < vertices.length; v++) {
    const [ax, az] = vertices[v - 1]!, [bx, bz] = vertices[v]!, length = Math.hypot(bx - ax, bz - az), count = Math.ceil(length / step);
    for (let k = v === 1 ? 0 : 1; k <= count; k++) {
      const t = k / count, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      points.push({ ...frame.toGlobal({ x, y: 0, z }), height: 20, chainage: chainage + length * t, width: 9.2, x, z });
    }
    chainage += length;
  }
  return points;
}

describe('centreline smoothing', () => {
  it('rounds a polyline corner without moving stations along the road', () => {
    const points = polyline([[0, 0], [0, 300], [60, 600], [60, 900]]);
    const before = points.map(p => ({ ...p }));
    const report = smoothCentreline(points, origin, { maxShiftM: 1.5 });
    expect(report.maxTurnAfterDegPer10m).toBeLessThan(report.maxTurnBeforeDegPer10m / 2);
    expect(report.maxShiftM).toBeLessThanOrEqual(1.5 + 1e-9);
    expect(points[0]).toMatchObject({ lat: before[0]!.lat, lon: before[0]!.lon });
    expect(points.at(-1)).toMatchObject({ lat: before.at(-1)!.lat, lon: before.at(-1)!.lon });
    for (let i = 1; i < points.length; i++) {
      const measured = geodesicDistance(points[i - 1]!, points[i]!), d = points[i]!.chainage - points[i - 1]!.chainage;
      expect(Math.abs(measured - d) / d).toBeLessThan(.005);
      expect(points[i]!.height).toBe(before[i]!.height);
    }
  });

  it('keeps pinned points exactly where the source puts them', () => {
    const points = polyline([[0, 0], [0, 300], [60, 600], [60, 900]]);
    const pinIndex = points.findIndex(p => p.chainage > 300);
    const pinned = { ...points[pinIndex]! };
    smoothCentreline(points, origin, { pinned: (_p, i) => i === pinIndex });
    expect(points[pinIndex]!.lat).toBe(pinned.lat);
    expect(points[pinIndex]!.lon).toBe(pinned.lon);
  });

  it('tapers width steps instead of narrowing anything', () => {
    const points = Array.from({ length: 101 }, (_, i) => ({ chainage: i * 10, width: i >= 50 && i < 60 ? 16.2 : 9.2 }));
    taperWidths(points);
    for (let i = 1; i < points.length; i++) expect(Math.abs(points[i]!.width - points[i - 1]!.width)).toBeLessThanOrEqual(.2 + 1e-9);
    expect(points[55]!.width).toBe(16.2);
    expect(Math.min(...points.map(p => p.width))).toBe(9.2);
  });
});

const hopeRoute = 'assets/geodata/hope-drive/world/route-b49a78331277f987.json';
describe('Hope corridor preparation', () => {
  it('rounds the Hope curves within 1.5 m of NRN and still validates as a route', async () => {
    const { prepareHopeCorridor } = await import('../src/world/route');
    const data = JSON.parse(readFileSync(hopeRoute, 'utf8')) as RoutePackage;
    const source = structuredClone(data);
    applyHopeLaneSections(source.points);
    // The rounding alone, before the line moves on to the mapped eastbound carriageway.
    const report = prepareHopeCorridor(data, false);
    const route = new WorldRoute(data);
    // The one sideways jog in the NRN line: an 8 m zig-zag between two bridge decks at km 24.7.
    expect(report.jogs).toEqual([{ fromChainage: expect.closeTo(24693.5, 0), toChainage: expect.closeTo(24710, 0) }]);
    // Off the source line by at most 1.5 m; stations may slide along it while the jog's
    // 13 m of extra chainage is spread thinly over the kilometres either side.
    expect(report.maxShiftM).toBeLessThanOrEqual(1.5 + 1e-6);
    data.points.forEach((p, i) => {
      const shift = geodesicDistance(p, source.points[i]!);
      expect(shift).toBeLessThan(p.chainage > 24600 && p.chainage < 24800 ? 16 : 8);
      if (i === 0 || i === data.points.length - 1 || p.chainage === HOPE_SCORING_CHAINAGE_M) expect(shift).toBe(0);
      expect(p.chainage).toBe(source.points[i]!.chainage);
      expect(p.width).toBeGreaterThanOrEqual(source.points[i]!.width);
    });
    // Sharp bends (over 6° in 12 m) on open road: the source has about 470; the ones left are
    // real tight curves (the ferry terminal exit, the Hope off-ramp) that 1.5 m cannot round.
    const sharpBends = (r: WorldRoute) => {
      let sharp = 0;
      for (let c = 50; c < r.length - 50; c += 6) {
        const a = r.sample(c - 6).heading, b = r.sample(c + 6).heading;
        let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d;
        if (r.sample(c).structure === 'road' && d * 180 / Math.PI > 6) sharp++;
      }
      return sharp;
    };
    const before = sharpBends(new WorldRoute(source)), after = sharpBends(route);
    expect(before).toBeGreaterThan(400);
    expect(after).toBeLessThan(before / 8);
  }, 60_000);

  it('moves the stations from Vancouver to Hope on to the eastbound carriageway and keeps their chainage', async () => {
    const { prepareHopeCorridor } = await import('../src/world/route');
    const load = () => JSON.parse(readFileSync(hopeRoute, 'utf8')) as RoutePackage;
    const before = load(), after = load();
    prepareHopeCorridor(before, false); prepareHopeCorridor(after);
    const old = new WorldRoute(before), route = new WorldRoute(after);
    let northVanMoved=0;
    after.points.forEach((p, i) => {
      const q = before.points[i]!, moved = geodesicDistance(p, q);
      expect(p.chainage).toBe(q.chainage);
      // The reviewed North Vancouver correction (19.60–21.75 km) is a
      // deliberate exception to the original fixed approach. All other
      // pre-Cassiar and Water Avenue positions must still match exactly.
      const northVan=p.chainage>=19_600&&p.chainage<=21_750;
      if (northVan){
        expect(moved,String(p.chainage)).toBeLessThan(20);
        if(moved>.01)northVanMoved++;
      }else if (p.chainage < 24_100 || p.chainage > 170_500) expect(moved, String(p.chainage)).toBe(0);
      expect(Math.abs(p.height - q.height), String(p.chainage)).toBeLessThan(20);
    });
    expect(northVanMoved).toBeGreaterThan(50);
    // The other carriageway lies on the left: the road moved right, by a median and more.
    for (let s = 28_000; s < 169_000; s += 1000) {
      const p = route.sample(s), at = old.project(p.x, p.z, s, 400);
      expect(at.lateral, String(s)).toBeGreaterThan(6);
    }
    expect(route.length).toBe(old.length);
  }, 60_000);
});
