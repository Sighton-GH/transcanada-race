/** Medians, openings, bridges and the tunnel of the sections beyond Banff (src/world/section-corridor.ts, carriageway-opening.ts, long-bridges.ts, tunnel-lining.ts). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { joinGaps, legRoute, moduleText } from '../scripts/section-joins.mjs';
import { BARRIER_MEDIAN_GAP_M, openingSection, oppositeCarriageway, undividedSection } from '../src/world/carriageway';
import { MAX_OPENING_M, MIN_OPENING_M, openingLengthM, openingOpposite, openingOtherLanes, openingOtherLines, openingOwnLanes } from '../src/world/carriageway-opening';
import { coveredSpans } from '../src/world/highway-structures';
import { bridgeLook, bridgeSpans, girderDepthM, pierStations } from '../src/world/long-bridges';
import { maximumMedianGap, medianAt, naturalAt, oppositeAt, outsideOpenAt } from '../src/world/medians';
import { WorldRoute } from '../src/world/route';
import { corridorGapM, NATURAL_MEDIAN_KEEP_M, NATURAL_MEDIAN_M, naturalMedians } from '../src/world/section-corridor';
import { registerSection } from '../src/world/section-registry';
import { tunnelSpans, twinTunnelSpans } from '../src/world/tunnel-lining';
import { sectionRoute } from './support/section-route';

type RouteData = ConstructorParameters<typeof WorldRoute>[0];
const LEGS = (JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: Array<{ id: string; world: string }> }).legs, EAST = LEGS.slice(7);
const load = (id: string) => new WorldRoute(legRoute(LEGS.find(l => l.id === id)) as RouteData);

describe('medians beyond Banff', () => {
  it('follow the surveyed gap, with a barrier only where there is no room for grass', () => {
    const route = sectionRoute({ id: 'test-medians', spans: [[0, 5990]], gaps: [[0, 1.1], [1000, 1.1], [2000, 31.1], [6000, 31.1]] });
    expect(medianAt(route.id, 500)).toMatchObject({ gapM: 1.1, barrier: 'concrete' }); expect(medianAt(route.id, 1500)).toMatchObject({ gapM: 16.1, kind: 'grass', barrier: 'none' });
    expect(medianAt(route.id, 5000)).toMatchObject({ gapM: 31.1, natural: true }); expect(medianAt(route.id, 500).natural).toBeUndefined();
    expect(maximumMedianGap(route.id)).toBe(31.1); expect(oppositeAt(route, 5000, 9).pavedInnerM).toBeCloseTo(oppositeCarriageway(9, 31.1).pavedInnerM, 9);
    expect(naturalAt(route, 5000)).toBe(true); expect(naturalAt(route, 500)).toBe(false);
    registerSection(route.id, { corridor: { ...route.data.corridor!, roadsideSections: [{ fromM: 100, toM: 200, outside: 'open', place: 'test', evidence: 'test', status: 'modelled' }] } });
    expect(outsideOpenAt(route.id, 150)).toBe(true); expect(outsideOpenAt(route.id, 250)).toBe(false);
  });
  it('are natural ground in whole stretches, not in patches', () => {
    const corridor = { schema: 'tcr-section-corridor/1' as const, source: 'test', roadsideSections: [], dividedTraffic: true, groundReachM: 820, medianGaps: [[0, 10], [100, 22], [200, 17], [300, 25], [400, 12], [500, 18], [600, 10]] as Array<[number, number]> };
    const runs = naturalMedians(corridor);
    expect(runs).toHaveLength(1); expect(runs[0]![0]).toBeCloseTo(50, 6); expect(runs[0]![1]).toBeCloseTo(300 + 100 * 9 / 13, 6);
  });
  it('stay as they are up to Banff', () => {
    for (const leg of LEGS.slice(1, 7)) expect(medianAt(`hwy1-${leg.id}-dev-v1`, 1000), leg.id).toMatchObject({ gapM: BARRIER_MEDIAN_GAP_M, barrier: 'concrete' });
    const route = sectionRoute({ id: 'test-old', spans: [[0, 5990]], gaps: [] }), old = new WorldRoute({ ...route.data, id: 'test-old-package', corridor: undefined } as RouteData);
    expect(old.twoWayAt(3000)).toBe(true); expect(old.hasOppositeCarriageway(3000)).toBe(true); expect(pierStations(old, 0, 6000)).toBeNull(); expect(bridgeSpans(old)).toEqual([]);
  });
  it('of every package are usable, meet at the joins and give the divided road its own traffic', { timeout: 120_000 }, () => {
    const gaps = joinGaps(LEGS);
    expect(readFileSync('src/world/generated/section-joins.ts', 'utf8').replace(/\r\n/g, '\n')).toBe(moduleText(gaps));
    let widest = 0;
    for (const leg of EAST) {
      const route = load(leg.id), corridor = route.data.corridor!;
      expect(corridor.dividedTraffic, leg.id).toBe(true);
      if (gaps[route.id] !== undefined) expect(corridorGapM(corridor, 0, route.id), leg.id).toBeCloseTo(gaps[route.id]!, 6);
      for (const [from, to] of naturalMedians(corridor)) for (let s = Math.max(0, from); s < Math.min(to, route.length); s += 100) expect(corridorGapM(corridor, s), `${leg.id} ${s}`).toBeGreaterThanOrEqual(NATURAL_MEDIAN_KEEP_M - .01);
      let before: number | null = null;
      for (let s = 0; s <= route.length; s += 25) {
        const gap = medianAt(route.id, s).gapM, divided = !route.undividedAt(s), where = `${leg.id} ${s}`; widest = Math.max(widest, gap);
        expect(gap, where).toBeGreaterThanOrEqual(BARRIER_MEDIAN_GAP_M - 1e-9); expect(gap, where).toBeLessThanOrEqual(70.5);
        expect(route.twoWayAt(s), where).toBe(!divided); expect(route.hasOppositeCarriageway(s), where).toBe(divided);
        // The other carriageway never swings out faster than traffic can follow: a metre in ten.
        const centre = divided ? oppositeAt(route, s, route.sample(s).width).centreM : null;
        if (centre !== null && before !== null) expect(Math.abs(centre - before), where).toBeLessThan(5);
        before = centre;
      }
    }
    expect(widest).toBeGreaterThan(NATURAL_MEDIAN_M);
  });
});

describe('where a two-way road opens', () => {
  for (const [widthM, gapM] of [[9, 1.1], [9, 12], [9, 70], [12.6, 4], [16.2, 30]] as const) it(`parts one pavement into two without a jump: ${widthM} m wide, ${gapM} m median`, () => {
    const length = openingLengthM(widthM, gapM), full = oppositeCarriageway(widthM, gapM), two = undividedSection(widthM); let before = openingOpposite(widthM, gapM, 0), parted = 0;
    expect(length).toBeGreaterThanOrEqual(MIN_OPENING_M); expect(length).toBeLessThanOrEqual(MAX_OPENING_M);
    expect(before).toMatchObject({ joined: true }); expect(before.pavedOuterM).toBeCloseTo(two.pavedLeftM, 9); expect(before.vergeOuterM).toBeCloseTo(two.vergeLeftM, 9);
    for (let n = 1; n <= 200; n++) {
      const share = n / 200, o = openingOpposite(widthM, gapM, share), own = openingSection(widthM, share);
      // Its pavement ends where ours begins, or leaves a real gap; once parted it stays so.
      if (o.joined) { expect(o.pavedInnerM).toBe(own.pavedLeftM); expect(parted).toBe(0); } else { parted ||= n; expect(own.pavedLeftM - o.pavedInnerM).toBeGreaterThanOrEqual(Math.min(.9, gapM - .05) - 1e-9); }
      expect(Math.abs(o.pavedOuterM - before.pavedOuterM)).toBeLessThan((full.pavedInnerM - full.pavedOuterM + gapM + widthM) / 100); expect(o.pavedOuterM).toBeLessThan(o.pavedInnerM);
      const theirs = openingOtherLanes(widthM, gapM, share), ours = openingOwnLanes(widthM, share), lines = openingOtherLines(widthM, gapM, share);
      expect(Math.max(...theirs)).toBeLessThan(lines.median); expect(Math.min(...theirs)).toBeGreaterThan(lines.edge); expect(Math.min(...ours)).toBeGreaterThan(own.pavedLeftM + 1.3);
      before = o;
    }
    expect(parted).toBeGreaterThan(1); expect(openingOpposite(widthM, gapM, 1)).toEqual({ ...full, joined: false });
  });
});

describe('long bridges and the tunnel', () => {
  it('place the piers of a bridge from its own ends, whichever tile asks', () => {
    const route = sectionRoute({ id: 'test-bridge', spans: [], structure: s => s >= 1000 && s <= 3000 ? 'bridge' : 'road' }), [bridge] = bridgeSpans(route), all = pierStations(route, 0, 6000)!;
    expect(bridge!.fromM).toBeCloseTo(1000, -2); expect(all).toEqual(bridge!.piers); expect(all.length).toBe(Math.round((bridge!.toM - bridge!.fromM) / 64) - 1);
    expect([[0, 1500], [1500, 1777], [1777, 6000]].flatMap(([a, b]) => pierStations(route, a!, b!)!)).toEqual(all); expect(bridgeLook(route)).toBeNull();
  });
  it('build the Confederation Bridge with its real spans, girder and walls', () => {
    const route = load('aulac-borden-carleton'), bridge = bridgeSpans(route).find(b => b.look)!, stops = [bridge.fromM, ...bridge.piers, bridge.toM], spans = stops.slice(1).map((s, i) => s - stops[i]!);
    expect(bridge.toM - bridge.fromM).toBeGreaterThan(12_700); expect(bridge.toM - bridge.fromM).toBeLessThan(13_100);
    expect(spans.filter(m => Math.abs(m - 250) < .01)).toHaveLength(43); expect(spans.filter(m => Math.abs(m - 165) < .01)).toHaveLength(2); expect(Math.max(...spans)).toBeCloseTo(250, 6); expect(Math.min(...spans)).toBeGreaterThan(60);
    expect(bridge.look!.parapetM).toBe(1.1); expect(bridgeLook(route)!((bridge.fromM + bridge.toM) / 2)).toBe(bridge.look); expect(bridgeLook(route)!(1000)).toBeUndefined();
    const pier = bridge.piers[30]!; expect(girderDepthM(bridge, pier)).toBeCloseTo(14, 6); expect(girderDepthM(bridge, pier + 125)).toBeCloseTo(4.5, 6);
    // A box girder stands on piers of its own; the plain ones are not drawn as well.
    expect(pierStations(route, bridge.fromM + 1, bridge.toM - 1)).toEqual([]);
  });
  it('put both carriageways into the La Fontaine Tunnel, and one lined bore into every two-way one', () => {
    const route = load('quebec-montreal'), [tunnel, ...more] = twinTunnelSpans(route);
    expect(more).toEqual([]); expect(tunnel![1] - tunnel![0]).toBeGreaterThan(1300); expect(tunnel![1] - tunnel![0]).toBeLessThan(1700); expect(tunnelSpans(route)).toEqual([]); expect(coveredSpans(route)).toHaveLength(1);
    const middle = (tunnel![0] + tunnel![1]) / 2; expect(route.hasOppositeCarriageway(middle)).toBe(true); expect(route.twoWayAt(middle)).toBe(false);
    const canyon = load('hope-cache-creek'); expect(tunnelSpans(canyon)).toHaveLength(7); expect(twinTunnelSpans(canyon)).toEqual([]);
  });
});
