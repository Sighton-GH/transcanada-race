import { describe, expect, it } from 'vitest';
import { drawnTiles, raceWorld } from './support/ground-tiles';
import { lineStretches } from './support/line-tiles';
import { WireAuditor, type WireEnd } from './support/wire-audit';

const places = (loose: readonly WireEnd[]) => loose.slice(0, 12).map(e => `${e.tile}: ${e.x.toFixed(0)}, ${e.z.toFixed(0)}, ${e.over?.toFixed(1) ?? '?'} m over the ground`);

describe('power lines end on poles, never in the air (G29)', () => {
  it('on every section that the route lists', async () => {
    const race = await raceWorld();
    for (const section of race.sections) {
      const audit = new WireAuditor(); let stretches = 0;
      for await (const { id, parts, anchor, ground } of lineStretches(race, [section])) { stretches++; audit.look(id, parts, anchor, ground); }
      const { loose, wires } = audit.finish(); expect(stretches).toBeGreaterThan(0); expect(places(loose), section.world.route.id).toEqual([]); expect(wires, section.world.route.id).toBeGreaterThan(0);
    }
  }, 300_000);
  // TCR_WIRES=0:959000 looks at the real tiles of the whole route; every run looks at the start of each section, where two plans meet.
  it('on the real tiles', async () => {
    const race = await raceWorld(), asked = process.env.TCR_WIRES?.split(':').map(Number), ranges = asked ? Array.from({ length: Math.ceil((asked[1]! - asked[0]!) / 20_000) }, (_, k) => [asked[0]! + k * 20_000, Math.min(race.route.length, asked[1]!, asked[0]! + (k + 1) * 20_000)] as const).filter(([a, b]) => b > a) : race.sections.map(s => [Math.max(0, s.startM - 100), s.startM + 100] as const);
    const audit = new WireAuditor(), seen = new Set<string>();
    for (const range of ranges) for (const tile of (await drawnTiles([range])).tiles) if (!seen.has(tile.id)) { seen.add(tile.id); audit.add(tile); }
    const { loose, wires } = audit.finish(); expect(places(loose)).toEqual([]); expect(wires).toBeGreaterThan(0);
  }, 3_600_000);
});
