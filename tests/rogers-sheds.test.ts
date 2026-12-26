import { expect, it } from 'vitest';
import { linedPortalBoxes } from '../src/world/corridor-ground';
import { oppositeAt } from '../src/world/medians';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { raceWorld } from './support/ground-tiles';

it('G03 keeps all five divided Rogers Pass sheds lined over both roads', async () => {
  const race = await raceWorld();
  const { world: { route } } = race.sections.find(s => s.leg.id === 'revelstoke-golden')!;
  const spans = tunnelSpans(route).filter(([s]) => s >= 70_000 && s < 74_000);
  expect(spans).toHaveLength(5);
  const boxes = linedPortalBoxes(route);
  for (const [from, to] of spans) {
    expect(route.hasOppositeCarriageway((from + to) / 2)).toBe(true);
    for (const s of [from, to]) {
      expect(route.stationStructure(route.stationFrom(s))).toBe('snowshed');
      const box = boxes.find(b => b.chainage === s)!;
      const width = route.sample(s).width;
      expect(box.right).toBeGreaterThan(width / 2);
      if (route.hasOppositeCarriageway(s)) {
        expect(box.left).toBeLessThan(oppositeAt(route, s, width).pavedOuterM);
      }
    }
  }
}, 120_000);
