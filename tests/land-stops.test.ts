import { expect, it } from 'vitest';
import { LocalFrame } from '../src/world/geodesy';
import { SITES } from '../src/world/land-sites';
import { roadsideStops } from '../src/world/land-stops';
import { ThingBuilder } from '../src/world/land-things';
import { LandUse } from '../src/world/land-use';

it('fits the mapped lots on a level test surface, respecting excluded pavement and water', () => {
  const use = new LandUse(new Map());
  for (const site of SITES) {
    const [lat, lon, height] = site.ring[0]!;
    const frame = new LocalFrame({ lat: lat!, lon: lon!, height: height! });
    const run = (wet: boolean, paved: boolean) => {
      const out = new ThingBuilder(),
        lamps: number[] = [];
      use.waterWithin = () => wet;
      roadsideStops(
        { frame },
        {
          anchor: { x: 0, y: 0, z: 0 },
          bounds: { x0: -1, x1: 1, z0: -1, z1: 1 },
          use,
          sampler: { sampleHeight: () => 0, sample: () => undefined },
          built: () => false,
          beyondVerge: () => 30,
          clearing: (x, z) => (paved ? null : { x, z }),
        },
        out,
        lamps,
      );
      expect(out.standing.length).toBe(0);
      return out.finish();
    };
    expect(run(false, false).length, String(site.way)).toBeGreaterThan(0);
    expect(run(true, false)).toEqual([]);
    expect(run(false, true)).toEqual([]);
  }
});
