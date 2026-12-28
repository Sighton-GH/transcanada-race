/**
 * What looks solid is solid (G06/G08), and nothing solid stands in the way: every tree and wall that a car can get to, on
 * tiles as the game makes them.
 *
 * Every run looks at a few tiles of different country. The whole route is opt-in, for it takes some minutes:
 *   TCR_SOLID_ROUTE=0:959000 [TCR_SOLID_ROUTE_OUT=artifacts/temp/solid.json] npx vitest run tests/solid-route.test.ts
 * Give stretches of it to several processes at a time to have it sooner.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MapEdge } from '../src/app/map-edge';
import { drawnTiles, raceWorld } from './support/ground-tiles';
import { checkTile, type Fault } from './support/solid-check';

const span = process.env.TCR_SOLID_ROUTE, out = process.env.TCR_SOLID_ROUTE_OUT;
/** The tiles between two places, checked. `withoutSolids` takes the solids away, to see that the check sees it. */
async function check(fromM: number, toM: number, withoutSolids = false) {
  const { race, tiles } = await drawnTiles([[fromM, toM]]), edge = new MapEdge(race.route, race.sections), sum = { tiles: 0, trees: 0, walls: 0, things: 0, passable: [] as Fault[], onPavement: [] as Fault[] };
  tiles.forEach((tile, i) => {
    if (tile.interval[1] <= fromM || tile.interval[0] >= toM) return;
    if (withoutSolids && tile.ground) { const { solidLand: _gone, ...ground } = tile.ground; tile = { ...tile, ground }; }
    const found = checkTile(race.route, tile, [tiles[i - 1], tiles[i + 1]].flatMap(t => t ?? []), chainage => edge.edgeM(chainage));
    sum.tiles++; sum.trees += found.trees; sum.walls += found.walls; sum.things += found.things; sum.passable.push(...found.passable); sum.onPavement.push(...found.onPavement);
  });
  return sum;
}

describe('trees and buildings beside the road', () => {
  it.each([['North Shore', 8_000], ['Vancouver', 30_300], ['Kamloops', 443_000], ['Revelstoke', 640_500], ['a barn door', 86_660], ['trucks at a rest stop', 264_610], ['a hotel by a lake', 636_880]])('stop a car, and none stands on the pavement: %s', { timeout: 60_000 }, async (_name, at) => {
    const found = await check(at, at + 1);
    expect(found.trees).toBeGreaterThan(300); expect(found.passable.slice(0, 10)).toEqual([]); expect(found.onPavement.slice(0, 10)).toEqual([]);
  });
  it('would be missed if they did not', { timeout: 60_000 }, async () => {
    const found = await check(8_000, 8_001, true), kinds = found.passable.map(f => f.what);
    expect(kinds.filter(what => what === 'wall').length).toBeGreaterThan(50); expect(kinds.filter(what => what !== 'wall').length).toBeGreaterThan(1000);
  });
  it.skipIf(!span)('all along the route', { timeout: 3 * 3600_000 }, async () => {
    const [from, to] = span!.split(':').map(Number) as [number, number], { route } = await raceWorld(), last = Math.min(to, route.length), sum = { tiles: 0, trees: 0, walls: 0, things: 0, passable: [] as Fault[], onPavement: [] as Fault[] };
    for (let at = from; at < last; at += 10_000) { const found = await check(at, Math.min(at + 10_000, last)); for (const key of ['tiles', 'trees', 'walls', 'things'] as const) sum[key] += found[key]; sum.passable.push(...found.passable); sum.onPavement.push(...found.onPavement); }
    console.info(JSON.stringify({ ...sum, passable: sum.passable.length, onPavement: sum.onPavement.length }));
    if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(sum, null, 1)); }
    expect(sum.tiles).toBeGreaterThan(0); expect(sum.passable.slice(0, 20)).toEqual([]); expect(sum.onPavement.slice(0, 20)).toEqual([]);
  });
});
