import { describe, expect, it } from 'vitest';
import { forecourtSection } from '../src/render/fuel-stations';
import { STATION_FORECOURT_HALF_LENGTH_M, stationsForRoute } from '../src/world/fuel-stations';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { drawnTiles, raceWorld } from './support/ground-tiles';

/** Fuel stops stand on level ground of their own, upright also in the far east, where the frame of the joined route leans by 2.6 degrees. */
describe('G03/G13 the ground of the fuel stops', () => {
  it.each(['north-vancouver-exit-17', 'spences-bridge', 'kamloops', 'golden', 'lake-louise'])('%s: nothing stands in its yard and the yard lies on the ground', async id => {
    const { route } = await raceWorld(), stop = stationsForRoute(route.id).find(s => s.id === id)!, half = STATION_FORECOURT_HALF_LENGTH_M;
    const { tiles } = await drawnTiles([[stop.chainageM - half - 10, stop.chainageM + half + 10]]);
    const parts = (kinds: readonly string[]) => new SurfaceSampler(tiles.flatMap(tile => tile.surfaces.filter(s => kinds.includes(s.kind)).map(s => {
      const positions = Float64Array.from(s.positions, (v, i) => v + (i % 3 === 0 ? tile.anchor.x : i % 3 === 1 ? tile.anchor.y : tile.anchor.z)); return { positions, indices: s.indices };
    })) as never, 8);
    const ground = parts(['terrain']), solid = parts(['barrier', 'structure', 'building']); let points = 0, covered = 0, hanging = 0, blocked = 0;
    for (let along = -half; along <= half; along += 4) {
      const { inner, outer } = forecourtSection(route, route.twoWayAt(stop.chainageM), stop.chainageM + along, along);
      for (let i = 1; i <= 12; i++) {
        const x = inner.x + (outer.x - inner.x) * i / 12, y = inner.y + (outer.y - inner.y) * i / 12, z = inner.z + (outer.z - inner.z) * i / 12, under = ground.sample(x, z, y - 5, y + 5)?.height; points++;
        if (under !== undefined && under > y + .005) covered++; if (under === undefined || under < y - 1.1) hanging++;
        if (solid.sample(x, z, y + .05, y + 3)) blocked++;
      }
    }
    expect(blocked).toBe(0); expect(covered / points).toBeLessThan(.03); expect(hanging / points).toBeLessThan(.03);
  }, 90_000);
});
