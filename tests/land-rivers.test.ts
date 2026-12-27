import assert from 'node:assert/strict';
import { expect, it } from 'vitest';
import { LAND_REACH_M } from '../src/app/tile-land';
import { LandCells } from '../src/world/land-cells';
import { LAND } from '../src/world/land-classes';
import { CARD_MODE, TREES_BY_LOOK_M } from '../src/world/land-scatter';
import { LandUseMap } from '../src/world/land-use';
import { TREE_STRIDE } from '../src/world/solid-land';
import { planeCoordinates, waterCrossingsFor, waterPlane } from '../src/world/water-crossings';
import { drawnTiles } from './support/ground-tiles';

const CROSSINGS: ReadonlyArray<readonly [string, number]> = [['the Fraser at the Port Mann Bridge', 45_200], ['the Vedder Canal', 108_430], ['the Fraser at Hope', 172_150], ['the Thompson at Savona', 399_600], ['the Shuswap River at Sicamous', 583_990], ['the Columbia at Revelstoke', 655_600],
  ['the Fraser by the causeway at km 196.5', 196_500], ['the South Thompson beside the corn at km 478.5', 478_550]];

// The bridge and shore checks read the same installed tiles without changing them.
let bridge: ReturnType<typeof drawnTiles> | undefined;
const portMann = () => bridge ??= drawnTiles([[45_100, 45_300]]);

it.each(CROSSINGS)('no tree, bush or crop stands in %s', async (_name, at) => {
  const { race, tiles } = await drawnTiles([[at - 50, at + 50]]), section = [...race.sections].reverse().find(s => s.startM <= at)!, own = race.route.frame.transformTo(section.world.route.frame), map = new LandUseMap(new LandCells(section.world.route.id, section.fetch));
  let trees = 0, clumps = 0, wet = 0;
  for (const tile of tiles.filter(t => t.interval[1] > at - 900 && t.interval[0] < at + 900)) {
    const { ground, anchor } = tile, o = own.point(anchor), use = await map.read(o.x - 2200, o.z - 2200, o.x + 2200, o.z + 2200);
    const water = (x: number, z: number, y = anchor.y) => { const p = own.point({ x, y, z }); return use.at(p.x, p.z) === LAND.water; };
    for (let x = -LAND_REACH_M; x <= LAND_REACH_M; x += 40) for (let z = -LAND_REACH_M; z <= LAND_REACH_M; z += 40) if (water(anchor.x + x, anchor.z + z)) wet++;
    for (const tree of ground?.trees ?? []) { trees++; expect(water(tree.x, tree.z, tree.y), `tree at ${tree.station.toFixed(0)} m, ${tree.offsetM.toFixed(0)} m out`).toBe(false); }
    for (const list of [ground?.forest, ground?.solidLand?.close]) for (let i = 0; list && i < list.length; i += TREE_STRIDE) { trees++; expect(water(list[i]!, list[i + 2]!, list[i + 1]!), `forest tree at ${list[i]!.toFixed(0)}, ${list[i + 2]!.toFixed(0)}`).toBe(false); }
    for (const part of ground?.cards ?? []) for (let c = 0; c * 16 < part.shape.length; c++) {
      const x = anchor.x + part.positions[c * 12]!, z = anchor.z + part.positions[c * 12 + 2]!, y = anchor.y + part.positions[c * 12 + 1]!, row = part.kind[c * 16 + 1] === CARD_MODE.row, half = row ? 0 : Math.abs(part.shape[c * 16]!); clumps++;
      expect(water(x, z, y), `${row ? 'row' : 'card'} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBe(false);
      // Clumps of several trees keep their outer trees out of it too.
      if (half > 12) for (let k = 0; k < 8; k++) if (water(x + Math.cos(k * Math.PI / 4) * half * .6, z + Math.sin(k * Math.PI / 4) * half * .6, y)) assert.fail(`clump in water at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
  }
  expect(wet).toBeGreaterThan(10); expect(trees).toBeGreaterThan(20); expect(clumps).toBeGreaterThan(200);
}, 60_000);

it('keeps the woods below the deck of the Port Mann Bridge', async () => {
  const { race, tiles } = await portMann(); let beside = 0;
  for (const tile of tiles) for (const tree of tile.ground?.trees ?? []) {
    if (!('grown' in tree) || tree.offsetM > 60 || tree.station < 45_000 || tree.station > 46_300) continue;
    // The race's own up leans two degrees from the up of this place, 240 km from its middle.
    beside++; expect(tree.y + tree.heightM).toBeLessThan(race.route.sample(tree.station).y + tree.offsetM * .05);
  }
  // Where another planter fills the near woods, none of these stand here.
  if (!TREES_BY_LOOK_M) expect(beside).toBeGreaterThan(5);
}, 60_000);

it('leaves the shores of the Fraser dry and the sea at the Second Narrows without trees', async () => {
  const fraser = await portMann();
  for (const tile of fraser.tiles) expect(tile.surfaces.map(s => s.kind).filter(kind => kind.startsWith('water-'))).toEqual([]);
  const { race, tiles } = await drawnTiles([[23_500, 23_600]]), sheets = tiles.flatMap(t => t.surfaces.filter(s => s.kind === 'water-sea').map(s => ({ s, t })));
  expect(sheets.length).toBeGreaterThan(0);
  const { route } = race.sections[0]!.world, own = race.route.frame.transformTo(route.frame), plane = waterPlane(waterCrossingsFor(route.id).find(c => c.tone === 'sea')!, route, route.frame); let looked = 0;
  const dry = (x: number, y: number, z: number, what: string) => { const p = own.point({ x, y, z }); looked++; assert(p.y > planeCoordinates(plane, p.x, p.z).y - 1.5, what); };
  for (const { ground, anchor } of tiles) {
    for (const tree of ground?.trees ?? []) dry(tree.x, tree.y, tree.z, `tree at ${tree.station.toFixed(0)}`);
    for (const part of ground?.cards ?? []) for (let c = 0; c * 16 < part.shape.length; c++) if (part.kind[c * 16 + 1] !== CARD_MODE.row && part.shape[c * 16 + 9]! < 9) dry(anchor.x + part.positions[c * 12]!, anchor.y + part.positions[c * 12 + 1]!, anchor.z + part.positions[c * 12 + 2]!, 'card');
  }
  expect(looked).toBeGreaterThan(100);
}, 60_000);
