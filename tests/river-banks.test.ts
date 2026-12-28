import { expect, it } from 'vitest';
import { LandCells } from '../src/world/land-cells';
import { LAND } from '../src/world/land-classes';
import { LandUseMap } from '../src/world/land-use';
import { courseAt } from '../src/world/water-course';
import { outline } from '../src/world/water-outline';
import { drawnTiles } from './support/ground-tiles';

/** The survey of the canyons is too coarse to show the river's bed: its cells beside the water stood metres high, and their edge hung over it like a curtain. */
it.each([['the Fraser at km 214', 214_000], ['the Thompson at km 317', 317_300]])('the land comes down to %s as a bank does', async (_name, at) => {
  const { race, tiles } = await drawnTiles([[at - 50, at + 50]]), section = [...race.sections].reverse().find(s => s.startM <= at)!, own = race.route.frame.transformTo(section.world.route.frame);
  const course = courseAt(section.world.route.id), map = new LandUseMap(new LandCells(section.world.route.id, section.fetch));
  let near = 0, high = 0, worst = 0;
  for (const tile of tiles.filter(t => t.interval[0] <= at && t.interval[1] > at)) {
    const p = tile.ground!.positions, o = own.point(tile.anchor), use = await map.read(o.x - 2200, o.z - 2200, o.x + 2200, o.z + 2200), water = outline(use);
    // A railway's bench, a street and a parking lot keep their ground.
    const kept = (x: number, z: number) => [0, 10, 20, 25].some(r => [0, 1, 2, 3, 4, 5, 6, 7].some(k => {
      const kind = use.at(x + r * Math.cos(k * Math.PI / 4), z + r * Math.sin(k * Math.PI / 4));
      return kind === LAND.rail || kind === LAND.railyard || r <= 15 && (kind === LAND.street || kind === LAND.parking);
    }));
    for (let i = 0; i < p.length; i += 3) {
      const q = own.point({ x: p[i]! + tile.anchor.x, y: p[i + 1]! + tile.anchor.y, z: p[i + 2]! + tile.anchor.z }), away = water.shore(q.x, q.z, 10), river = course(q.x, q.z, undefined, true);
      if (away === undefined || water.river(q.x, q.z) || !river || river.kind === 2) continue;
      if (kept(q.x, q.z)) continue;
      const over = section.world.route.frame.toGlobal(q).height - river.height - 1 - away; near++;
      if (over > 0) { high++; worst = Math.max(worst, over); }
    }
  }
  expect(near).toBeGreaterThan(200);
  // What is left stands beside a building or the highway itself, which keep their ground.
  expect(high / near, `${high} of ${near}, up to ${worst.toFixed(1)} m`).toBeLessThan(.15);
}, 240_000);
