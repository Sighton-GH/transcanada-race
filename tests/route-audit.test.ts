/**
 * GEO-08, VIS-21: walks the road as the game draws it and looks for faults that a player would see: lamps, poles, fences,
 * trees, buildings and parked cars where cars drive, and things that float or are buried. Every fault is named with its km.
 *
 * The normal run draws the stretches where most of it went wrong before. The whole road takes a quarter of an hour in
 * four parts side by side; run it after changing ramps, streets, land or ground:
 *
 *   TCR_AUDIT=0-90 npx vitest run tests/route-audit.test.ts     (also 90-300, 300-620, 620-944)
 */
import { describe, expect, it } from 'vitest';
import { auditRoute, type RouteFault } from './support/route-audit';
import { raceWorld } from './support/ground-tiles';
import { linkPavementAt, linkPlans } from '../src/world/road-links';

const said = (faults: readonly RouteFault[]) => faults.map(f => `km ${f.km.toFixed(3)}, ${Math.abs(f.lateral)} m ${f.lateral < 0 ? 'left' : 'right'}: ${f.what}${f.detail && ` (${f.detail})`}`);
/** Exits of North Vancouver, the Brunette and Kensington interchanges, Kamloops. */
const STRETCHES: ReadonlyArray<readonly [string, number, number]> = [['Lonsdale and Lynn Valley', 16_500, 18_500], ['Burnaby', 26_000, 28_000], ['Coquitlam', 36_800, 38_200], ['Kamloops', 436_300, 437_300], ['two sections of the road meeting', 448_100, 448_600]];

describe('the road as it is drawn', () => {
  for (const [name, from, to] of STRETCHES) it(`has nothing in the way of a car: ${name}`, async () => {
    const { things, faults } = await auditRoute(from, to);
    expect(things).toBeGreaterThan(50); expect(said(faults)).toEqual([]);
  }, 180_000);

  it('finds a narrow ramp from as far off as it is asked to look', async () => {
    const { route } = (await raceWorld()).sections[0]!.world; let looked = 0;
    for (const plan of linkPlans(route, 16_000, 20_000)) for (const link of plan.links) for (const row of link.rows) {
      if (row.right - row.left > 9 || row.right - row.left < 1 || row.u < 25 || row.u > link.rows.at(-1)!.u - 25) continue; looked++;
      for (const d of [5, 12, 19]) expect(linkPavementAt(route, row.x + row.nx * (row.right + d), row.z + row.nz * (row.right + d), row.s, 20).some(hit => hit.plan === link), `${link.spec.id} at km ${row.s / 1000}, ${d} m`).toBe(true);
    }
    expect(looked).toBeGreaterThan(300);
  });

  const asked = process.env.TCR_AUDIT?.split('-').map(Number);
  it.skipIf(!asked)('has no faults where asked', async () => {
    const found: string[] = [], STEP_M = 12_000;
    for (let s = asked![0]! * 1000; s < asked![1]! * 1000; s += STEP_M) { const { faults } = await auditRoute(s, Math.min(asked![1]! * 1000, s + STEP_M)); for (const line of said(faults)) { console.log(line); found.push(line); } }
    expect(found).toEqual([]);
  }, 3_600_000);
});
