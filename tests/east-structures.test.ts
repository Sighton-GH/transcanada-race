import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error Offline source compiler.
import { compile, output } from '../scripts/east-structures.mjs';
import { eastDecks } from '../src/world/generated/east-structures';
import { overpassPlans } from '../src/world/highway-structures';
import { raceWorld } from './support/ground-tiles';

it('reprojects BC records and paired Banff ways without missing, moved or repeated decks', () => {
  expect(readFileSync(output, 'utf8')).toBe(compile());
  const all = Object.values(eastDecks).flat();
  expect(new Set(all.map(o => o.id)).size).toBe(all.length);
  expect(all.filter(o => o.id.startsWith('osm-'))).toHaveLength(2);
}, 30000);

it('keeps east deck undersides clear across each crossing', async () => {
  for (const { world: { route } } of (await raceWorld()).sections.slice(1)) {
    const plans = overpassPlans(route);
    for (const p of plans) {
      for (let d = -p.half; d <= p.half; d++) {
        expect(p.undersideY - route.sample(p.spec.chainageM + d/p.sin).y).toBeGreaterThan(5);
      }
    }
  }
});
