import { describe, expect, it } from 'vitest';
import { MAP_EDGE_BAND_M, MAP_EDGE_M, MapEdge, outwardSpeedAtEdge } from '../src/app/map-edge';
import { VEHICLE_FIXED_DT as dt } from '../src/vehicles';
import { STATION_FORECOURT_DEPTH_M } from '../src/world/fuel-stations';
import { overpassPlans } from '../src/world/highway-structures';
import { linkPlans } from '../src/world/road-links';
import { interchangePlans } from '../src/world/interchanges';
import { raceWorld } from './support/ground-tiles';

/** Drives straight at the edge and returns how far the car gets past it and the hardest braking on the way. */
function run(speed: number, push = 0) {
  let room = 200, v = speed, over = 0, hardest = 0;
  for (let t = 0; t < 60 / dt; t++) {
    v += push * dt;
    const next = room > MAP_EDGE_BAND_M ? v : outwardSpeedAtEdge(v, room, dt);
    if (room > 1) hardest = Math.max(hardest, (v - next) / dt); v = next; room -= v * dt; over = Math.max(over, -room);
  }
  return { over, hardest, room };
}
describe('the edge of the map', () => {
  it('stops a car at any speed before the edge, evenly, and leaves a slow one alone until it is there', () => {
    for (const speed of [5, 30, 60, 111, 140]) for (const push of [0, 4, 8]) {
      const { over, hardest } = run(speed, push);
      expect(over, `${speed} m/s, ${push} m/s²`).toBeLessThan(.5);
      // No worse than braking evenly over the whole band; the last metre is a crawl.
      expect(hardest).toBeLessThan(speed ** 2 / (2 * MAP_EDGE_BAND_M) * 1.35 + 45);
    }
    expect(outwardSpeedAtEdge(10, 40, dt)).toBe(10);
    // Going back is never held up.
    expect(outwardSpeedAtEdge(-20, 5, dt)).toBe(-20); expect(outwardSpeedAtEdge(-20, -5, dt)).toBe(-20);
    // Beyond it, by an old save or a crash, the car is brought back gently.
    expect(outwardSpeedAtEdge(30, -100, dt)).toBe(-4);
  });
  it('never reaches a road, ramp, crossroad, overpass or forecourt, on the whole route', async () => {
    const race = await raceWorld(), edge = new MapEdge(race.route, race.sections), { route } = race;
    // The other carriageway, shoulders and forecourts lie within 60 m; the edge is never nearer than 175 m.
    expect(STATION_FORECOURT_DEPTH_M).toBeLessThan(60);
    for (let s = 0; s < route.length; s += 250) {
      expect(edge.edgeM(s) - MAP_EDGE_BAND_M).toBeGreaterThanOrEqual(125);
      const p = route.sample(s), side = (d: number) => ({ x: p.x + Math.cos(p.heading) * d, z: p.z - Math.sin(p.heading) * d });
      for (const d of [-60, 0, 60]) expect(edge.at(side(d), 1000)).toBeNull();
    }
    let ends = 0;
    for (const { world, offsetM } of race.sections) {
      const own = world.route, inside = (x: number, z: number, nearM?: number) => { const near = nearM === undefined ? own.project(x, z) : own.project(x, z, nearM, 1500); return edge.edgeM(near.chainage + offsetM) - near.distance; };
      for (const { crossroad: x } of interchangePlans(own)) for (const r of [x.endLeft, x.endRight]) { ends++; expect(inside(x.ox + x.nx * r, x.oz + x.nz * r)).toBeGreaterThan(MAP_EDGE_BAND_M + 5); }
      for (const plan of linkPlans(own)) for (const link of plan.links) if (link.spec.kind === 'ramp' || link.spec.kind === 'road') { ends++; for (const r of link.rows.filter((_, i) => i % 4 === 0 || i === link.rows.length - 1)) expect(inside(r.x, r.z, r.s), link.spec.id).toBeGreaterThan(MAP_EDGE_BAND_M); }
      for (const o of overpassPlans(own)) for (const r of [o.r0 - 150, o.r1 + 150]) expect(inside(o.ox + o.ux * r, o.oz + o.uz * r)).toBeGreaterThan(MAP_EDGE_BAND_M);
    }
    expect(ends).toBeGreaterThan(600);
    // This is a whole-route correctness traversal of hundreds of mapped links,
    // not a 20-second gameplay performance budget. Keep all checks and allow
    // the same wall-clock headroom as other full-route geometry tests.
  },120_000);
  it('holds round the ends of the road, and goes by the nearest bend', async () => {
    const race = await raceWorld(), edge = new MapEdge(race.route, race.sections), { route } = race;
    for (const [s, back] of [[0, -1], [route.length, 1]] as const) {
      const edgeM = edge.edgeM(s); expect(edgeM).toBeGreaterThanOrEqual(MAP_EDGE_M);
      const p = route.sample(s), at = (d: number) => ({ x: p.x + Math.sin(p.heading) * d * back, z: p.z + Math.cos(p.heading) * d * back });
      expect(edge.at(at(edgeM - MAP_EDGE_BAND_M - 5), 1000)).toBeNull();
      const near = edge.at(at(edgeM - 10), 1000)!;
      expect(near.roomM).toBeCloseTo(10, 0); expect(near.toward.x * Math.sin(p.heading) * back + near.toward.z * Math.cos(p.heading) * back).toBeCloseTo(-1, 3);
    }
    // Every place on the road is inside, however far it is along the road from the car's own progress.
    let crossings = 0;
    for (let s = 0; s < route.length; s += 500) {
      for (const d of [-900, -700, -500, 500, 700, 900]) {
        const p = route.sample(s), far = { x: p.x + Math.cos(p.heading) * d, z: p.z - Math.sin(p.heading) * d }, near = route.project(far.x, far.z);
        if (near.distance > 100) continue;
        crossings++; expect(edge.at(far, Math.abs(d))).toBeNull();
      }
    }
    expect(crossings).toBeGreaterThan(0);
  });
});
