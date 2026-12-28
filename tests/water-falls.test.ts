import { expect, it } from 'vitest';
import { hangingWater } from '../scripts/audit-surfaces';
import { drawnTiles } from './support/ground-tiles';

/**
 * A creek that came to a cliff ended there in the air, up to 16 m over the ground below it, and a river a few metres wide
 * stood as high as a table over its own valley where its course and the ground disagreed. A creek falls down the face now,
 * and only a wide river may stand far over the coarse ground in its outline.
 */
const places = [[733.53, 'a creek over the wall of the river'], [834.07, 'a creek down a steep side'], [159.82, 'a ditch six metres wide'], [517.56, 'a river on a flat valley floor']] as const;
for (const [km, where] of places) it(`has no water that ends in the air at km ${km}, ${where}`, async () => {
  const { tiles } = await drawnTiles([[km * 1000 - 20, km * 1000 + 20]]);
  const tile = tiles.find(t => t.interval[0] <= km * 1000 && t.interval[1] > km * 1000)!, ground = tile.ground!, sheet = (ground as unknown as { inland: { positions: Float32Array; indices: Uint32Array } }).inland;
  expect(sheet.indices.length).toBeGreaterThan(0);
  const hanging = hangingWater(ground, sheet);
  expect(hanging, `${hanging.count} edges, the worst ${hanging.worst.toFixed(1)} m over the ground`).toMatchObject({ count: 0 });
}, 120_000);
