import { expect, it } from 'vitest';
import { tunnelPieces } from '../src/render/look/tunnels';
import { sheds } from '../src/world/generated/pass-structures';
import { buildStructureTile, coveredSpans, insideTunnel } from '../src/world/highway-structures';
import { frameAt } from '../src/world/interchanges';
import { oppositeAt } from '../src/world/medians';
import { raceWorld } from './support/ground-tiles';

it('G03 keeps all five divided Rogers Pass sheds roofed over both roads', async () => {
  const race = await raceWorld(), pass = race.sections.find(s => s.leg.id === 'revelstoke-golden')!;
  const { world: { route } } = pass, five = sheds.filter(d => d.from >= 70_000 && d.from < 74_000);
  expect(five).toHaveLength(5);
  const pieces = tunnelPieces(race.route);
  for (const { from, to } of five) {
    const s = (from + to) / 2, width = route.sample(s).width, far = oppositeAt(route, s, width).pavedOuterM;
    expect(route.hasOppositeCarriageway(s)).toBe(true);
    // A snow shed, not the twin arch of a wildlife crossing.
    expect(coveredSpans(route).some(([a, b]) => a < to && b > from)).toBe(false);
    const f = frameAt(route, s), anchor = route.sample(s), roof: number[] = [];
    const { structure: { positions: p } } = buildStructureTile({ route, anchor, interval: [from, to] });
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]! + anchor.x - f.x, z = p[i + 2]! + anchor.z - f.z;
      if (Math.abs(x * f.tx + z * f.tz) < 8 && p[i + 1]! > 6) roof.push(x * f.nx + z * f.nz);
    }
    expect(Math.min(...roof)).toBeLessThan(far);
    expect(Math.max(...roof)).toBeGreaterThan(width / 2);
    // Both directions are inside it, and it is lit as one shed.
    expect(insideTunnel(race.route, s + pass.offsetM, -far - 2, 3, race.route.sample(s + pass.offsetM).y)).toBe(true);
    const lit = pieces.filter(q => q.length === to - from && q.lining === 'shed' && q.openSide);
    expect(lit.length).toBeGreaterThan(0);
    for (const q of lit) expect(q.halfWidthM).toBeGreaterThan((width / 2 - far) / 2);
  }
}, 120_000);
