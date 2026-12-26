/** The race's frame leans from the level each package is built to: what stands beside the road, and what meets at a join, has to follow the package. */
import { describe, expect, it } from 'vitest';
import { RaceSectionStore } from '../src/app/race-section-store';
import type { PilotSection } from '../src/app/race-section-tiles';
import { forecourtSection } from '../src/render/fuel-stations';
import { RACE_SECTIONS } from '../src/race/legs';
import { openRaceRoad } from '../src/race/open-race-road';
import { raceDriveFrame } from '../src/world/drive-frame';
import { STATION_FORECOURT_HALF_LENGTH_M, stationsForRoute } from '../src/world/fuel-stations';
import { oppositeAt } from '../src/world/medians';
import { loadRaceWorld } from '../src/world/race-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import type { RouteSample } from '../src/world/route';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { driveSections, prepareTiles, type PreparedTile } from './support/drive-tiles';
import { raceWorldFetch } from './support/race-world-fetch';

const loaded = loadRaceWorld(raceWorldFetch()), frame = raceDriveFrame();
const startOf = (id: string) => RACE_SECTIONS.find(s => s.leg.id === id)!.startM;
type Pick = Parameters<typeof prepareTiles>[2];
/** The tiles that hold these places of the race, prepared as the race does. */
async function tilesAt(first: string, last: string, places: readonly number[], order: 1 | -1 = 1): Promise<PreparedTile[]> {
  const sections: PilotSection[] = await driveSections(first, last), from = startOf(first);
  const pick: Pick = tiles => { const held = tiles.filter(t => places.some(at => at - from >= t.startChainage && at - from < t.endChainage)); return order > 0 ? held : held.reverse(); };
  return prepareTiles(sections, frame, pick);
}
/** Heights of one kind of surface, from the topmost triangle. */
function heights(tiles: readonly PreparedTile[], kind: string): (x: number, z: number) => number | undefined {
  const each = tiles.flatMap(t => t.surfaces.filter(s => s.kind === kind)).map(s => ({ s, sampler: new SurfaceSampler([s.mesh], 32) }));
  return (x, z) => { let y: number | undefined; for (const { s, sampler } of each) { const h = sampler.sampleHeight(x - s.anchor.x, z - s.anchor.z); if (h !== undefined) y = Math.max(y ?? -Infinity, h + s.anchor.y); } return y; };
}
const beside = (p: RouteSample, lateral: number, ahead = 0) => [p.x + Math.cos(p.heading) * lateral + Math.sin(p.heading) * ahead, p.z - Math.sin(p.heading) * lateral + Math.cos(p.heading) * ahead] as const;

describe('beside the road', () => {
  it('a car on the other carriageway is placed on its pavement', { timeout: 240_000 }, async () => {
    const { route } = await loaded;
    for (const [first, places] of [[RACE_SECTIONS[0]!.leg.id, [45_200, 75_200, 105_200]], ['golden-banff', [882_000]], ['banff-kananaskis', [953_000, 954_300, 989_600]], ['saskatchewan-swift-current', [1_493_100]]] as const) {
      const road = heights(await tilesAt(first, first, places), 'road');
      for (const at of places) {
        const p = route.sample(at), o = oppositeAt(route, at, p.width), lateral = (o.pavedInnerM + o.pavedOuterM) / 2, y = road(...beside(p, lateral))!;
        // The pavement falls by 2 percent to its outside.
        const fall = .02 * Math.abs(o.pavedOuterM - o.pavedInnerM) / 2;
        expect(Math.abs(p.y + ROAD_SURFACE_RISE_M + route.levelRise(p, lateral) - fall - y), `km ${at / 1000}`).toBeLessThan(.12);
      }
    }
    // Without it the car would be metres up in the air there.
    const p = route.sample(953_000), o = oppositeAt(route, 953_000, p.width);
    expect(Math.abs(route.levelRise(p, o.pavedInnerM))).toBeGreaterThan(1.5);
    // And up to a metre before Hope, where the two carriageways are up to 28 m apart.
    expect(Math.abs(route.levelRise(route.sample(45_200), -22.4))).toBeGreaterThan(.9);
  });
  it('the river beside the join at Banff keeps its water', { timeout: 240_000 }, async () => {
    // The land of the two surveys is eased together over a wide stretch there, but not a bed up out of its water.
    const { route } = await loaded, banff = startOf('banff-kananaskis'), fetcher = raceWorldFetch(), opened = await openRaceRoad(fetcher), store = new RaceSectionStore(opened, fetcher);
    const tiles = await prepareTiles(store, frame, all => all.filter(t => t.endChainage > banff - 100 && t.startChainage < banff + 1000), { length: opened.index.lengthM, sections: opened.index.sections });
    const land = heights(tiles, 'terrain'), kinds = [...new Set(tiles.flatMap(t => t.surfaces.map(s => s.kind)))].filter(kind => kind.startsWith('water')).map(kind => heights(tiles, kind));
    const join = route.sample(banff); let wet = 0;
    for (let ahead = 160; ahead <= 320; ahead += 8) for (let lateral = -330; lateral <= -140; lateral += 8) {
      const place = beside(join, lateral, ahead), ground = land(...place);
      if (kinds.some(water => { const y = water(...place); return y !== undefined && y > (ground ?? -Infinity); })) wet++;
    }
    expect(wet).toBeGreaterThan(230);
  });
  it('the land is cut back for a fuel stop', { timeout: 240_000 }, async () => {
    const { route } = await loaded, stations = stationsForRoute(route.id);
    for (const [section, id] of [['ontario-kenora', 'kenora'], ['north-bay-deep-river', 'stonecliffe']] as const) {
      const stop = stations.find(s => s.id.includes(id))!, half = STATION_FORECOURT_HALF_LENGTH_M;
      const land = heights(await tilesAt(section, section, [stop.chainageM - half, stop.chainageM, stop.chainageM + half]), 'terrain');
      for (let along = -half; along <= half; along += 6) {
        const { inner, outer } = forecourtSection(route, route.twoWayAt(stop.chainageM), stop.chainageM + along);
        for (let t = .1; t <= 1; t += .1) {
          const y = land(inner.x + (outer.x - inner.x) * t, inner.z + (outer.z - inner.z) * t);
          if (y !== undefined) expect(y, `${id} ${along} m along, ${t.toFixed(1)} across`).toBeLessThan(inner.y + (outer.y - inner.y) * t);
        }
      }
    }
  });
});

describe('joins beyond Banff', () => {
  const banff = startOf('banff-kananaskis');
  it.each([['banff-kananaskis', 'golden-banff'], ['ste-anne-ontario', 'portage-ste-anne'], ['fredericton-petitcodiac', 'perth-andover-fredericton']])('both carriageways run on without a slit or a step into %s', { timeout: 240_000 }, async (next, before) => {
    const { route } = await loaded, at = startOf(next), tiles = await tilesAt(before, next, [at - 1, at + 1]), p = route.sample(at), o = oppositeAt(route, at, p.width);
    expect(tiles).toHaveLength(2);
    const both = heights(tiles, 'road'), last = heights([tiles[0]!], 'road'), first = heights([tiles[1]!], 'road');
    for (const [from, to] of [[-p.width / 2 + .3, p.width / 2 - .4], [o.pavedOuterM + .3, o.pavedInnerM - .3]] as const) for (let k = 0; k <= 8; k++) {
      // Off the edges the triangles share, where a sample can miss both.
      const lateral = from + (to - from) * k / 8 + .037;
      for (let u = -.6; u <= .6; u += .02) expect(both(...beside(p, lateral, u)), `${lateral.toFixed(1)} m beside, ${u.toFixed(2)} m on`).toBeDefined();
      const a = last(...beside(p, lateral, -.6))!, b = first(...beside(p, lateral, .6))!, grade = (first(...beside(p, lateral, 6))! - last(...beside(p, lateral, -6))!) / 12;
      expect(Math.abs(b - a - grade * 1.2), `${lateral.toFixed(1)} m beside`).toBeLessThan(.06);
    }
  });
  it.each([1, -1] as const)('the hillside at Banff goes on over the join, whichever tile is made first (%i)', { timeout: 240_000 }, async order => {
    const { route } = await loaded, p = route.sample(banff), tiles = await tilesAt('golden-banff', 'banff-kananaskis', [banff - 1, banff + 1], order);
    const sheets = tiles.map(t => heights([t], 'terrain'));
    for (let lateral = -700; lateral <= 600; lateral += 50) {
      if (Math.abs(lateral) < 60) continue;
      let was: Array<number | undefined> | undefined;
      for (let u = -200; u <= 400; u += 1) {
        const now = sheets.map(h => h(...beside(p, lateral, u))), top = (y: Array<number | undefined>) => Math.max(...y.map(v => v ?? -Infinity));
        expect(top(now), `a hole ${lateral} m beside, ${u} m on`).toBeGreaterThan(-Infinity);
        // Where one sheet takes over from the other.
        if (was && now.indexOf(top(now)) !== was.indexOf(top(was))) expect(Math.abs(top(now) - top(was)), `${lateral} m beside, ${u} m on`).toBeLessThan(3);
        was = now;
      }
    }
  });
});
