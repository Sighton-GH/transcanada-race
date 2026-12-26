/** GEO-08. Probe the finished tiles, including their transforms at section joins.
 * TCR_WALKS=0-944 npx vitest run tests/footbridge-landings.test.ts */
import { describe, expect, it } from 'vitest';
import { linkPavementAt, linkPlans } from '../src/world/road-links';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { drawnTiles, raceWorld } from './support/ground-tiles';

describe('footbridges and their approaches', () => {
  it('keeps both approaches of Salton Road and the full set of mapped walks', async () => {
    const race = await raceWorld();
    const paths = race.sections.flatMap(s => linkPlans(s.world.route).flatMap(p => p.links.filter(l => l.spec.kind === 'path')));
    expect(paths.length).toBeGreaterThanOrEqual(66);
    const salton = paths.find(l => l.spec.name === 'Salton Road')!;
    expect(salton.rows.some(r => r.bridge)).toBe(true);
    expect(salton.rows[0]!.bridge).toBe(false);
    expect(salton.rows.at(-1)!.bridge).toBe(false);
    for (const path of paths) {
      expect(path.rows.length).toBeGreaterThan(1);
      for (const a of [path.rows[0]!, path.rows.at(-1)!]) expect(a.right - a.left).toBeGreaterThan(0);
    }
  }, 120_000);

  const range = process.env.TCR_WALKS?.split('-').map(Number);
  it.skipIf(!range)('lands within half a metre of the ground or the street it joins', async () => {
    const race = await raceWorld(), misses: string[] = [];
    let ends = 0;
    const buckets = new Map<number, Array<{ x: number; y: number; z: number; streetGap: number; name: string }>>();
    for (const sec of race.sections) {
      const route = sec.world.route, transform = route.frame.transformTo(race.route.frame);
      for (const plan of linkPlans(route)) for (const path of plan.links) {
        if (path.spec.kind !== 'path') continue;
        for (const a of [path.rows[0]!, path.rows.at(-1)!]) {
          const km = (a.s + sec.offsetM) / 1000;
          if (km < range![0]! || km >= range![1]!) continue;
          const key = Math.floor(km / 5) * 5, points = buckets.get(key) ?? [];
          // A landing on an elevated street is measured against that street's deck.
          const host = a === path.rows[0] ? path.spec.startsOn : path.spec.endsOn;
          const streetGap = Math.min(...linkPavementAt(route, a.x, a.z, a.s, .3)
            .filter(hit => host ? hit.plan.spec.id === host : hit.plan.spec.kind === 'road' || hit.plan.spec.kind === 'ramp').map(hit => Math.abs(hit.y - a.y)));
          points.push({ streetGap, ...transform.point({ x: a.x, y: a.y, z: a.z }), name: path.spec.id + ' at km ' + km.toFixed(3) });
          buckets.set(key, points);
        }
      }
    }
    for (const [key, points] of buckets) {
      const { tiles } = await drawnTiles([[key * 1000, (key + 5) * 1000]]);
      const surfaces = tiles.map(t => ({ t, sampler: new SurfaceSampler(t.surfaces.filter(s => s.kind === 'terrain'), 16) }));
      for (const p of points) {
        ends++;
        let gap = p.streetGap;
        for (const { t, sampler } of surfaces) {
          const y = sampler.sampleHeight(p.x - t.anchor.x, p.z - t.anchor.z);
          if (y !== undefined) gap = Math.min(gap, Math.abs(p.y - t.anchor.y - y));
        }
        if (gap > .5) misses.push(p.name + ' gap ' + gap.toFixed(2));
      }
    }
    expect(ends).toBeGreaterThan(0);
    expect(misses).toEqual([]);
  }, 3_600_000);
});
