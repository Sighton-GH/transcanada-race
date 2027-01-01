import { expect, it } from 'vitest';
import { downhill } from '../src/app/inland-water';
import { drawnTiles } from './support/ground-tiles';
import { SurfaceSampler } from '../src/world/surface-sampler';
import type { Vec3 } from '../src/world/geodesy';

const heightAt = (parts:readonly {anchor:Vec3;land:SurfaceSampler}[],p:Vec3) => {
  let highest=-Infinity;
  for(const {anchor,land} of parts){
    const h=land.sampleHeight(p.x-anchor.x,p.z-anchor.z);
    if(h!==undefined)highest=Math.max(highest,h+anchor.y-p.y);
  }
  return highest===-Infinity?undefined:highest;
};

/** Height over the highway beside a chainage of the race, so far to a side. */
async function across(at: number) {
  const { race, tiles } = await drawnTiles([[at - 40, at + 40]]), section = race.sections.filter(s => s.offsetM <= at).at(-1)!, route = section.world.route, move = route.frame.transformTo(race.route.frame);
  const parts = tiles.map(t => ({ anchor: t.anchor, land: new SurfaceSampler(t.surfaces.filter(s => s.kind === 'terrain' || s.kind === 'shoulder'), 16) }));
  return (s: number, lateral: number) => {
    const c = route.sample(s - section.offsetM), p = move.point({ x: c.x + Math.cos(c.heading) * lateral, y: c.y, z: c.z - Math.sin(c.heading) * lateral });
    return heightAt(parts,p);
  };
}

/** A railway beside the Kicking Horse River kept the coarse land's height, 73 m over the water and six metres from it: the bank was a wall. */
it('has no sheer bank under the railway beside the river at km 809', async () => {
  const at = await across(809_300), heights = Array.from({ length: 21 }, (_, i) => at(809_300, 230 + i * 5)!);
  expect(Math.min(...heights)).toBeLessThan(-110); expect(Math.max(...heights)).toBeGreaterThan(-20);
  // Before, 73 m within ten.
  for (let i = 2; i < heights.length; i++) expect(heights[i]! - heights[i - 2]!, `${230 + i * 5} m out`).toBeLessThan(20);
}, 120_000);

/** Beside a road five metres and more over the land no bank was built any more, and the coarse ground stood in teeth against a wall. */
it('has an even bank beside the high ramp at km 8.1', async () => {
  const at = await across(8110), line = Array.from({ length: 31 }, (_, i) => at(8080 + i * 2, -41.5)!), rise = (line.at(-1)! - line[0]!) / 30;
  // Along the road the bank goes with it. The teeth rose and fell by four metres.
  for (const [i, h] of line.entries()) expect(Math.abs(h - line[0]! - rise * i), `km ${8.08 + i * .002}: ${h.toFixed(1)}`).toBeLessThan(1);
}, 120_000);

it('lets the water of a fall run down it, not along the mapped course', () => {
  // Level for ten metres, then down one for each metre along x; the course goes the other way.
  const p = [0, 10, 0, 0, 10, 9, 10, 10, 0, 10, 10, 9, 20, 0, 0, 20, 0, 9], faces = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4], flow = Array.from({ length: 6 }, () => [-1, 0]).flat();
  downhill(p, faces, flow);
  expect(flow[0]).toBe(-1); expect(flow[8]).toBeGreaterThan(2); expect(flow[10]).toBeGreaterThan(2); expect(Math.abs(flow[9]!)).toBeLessThan(1e-6);
});

it('keeps a ground sample paired with its own anchor after a nearby tile misses',()=>{
 const mesh={positions:[0,4,0,0,4,10,10,4,0],indices:[0,1,2]}, land=new SurfaceSampler([mesh],8);
 const parts=[{anchor:{x:1000,y:500,z:1000},land},{anchor:{x:0,y:100,z:0},land}];
 expect(heightAt(parts,{x:1,y:90,z:1})).toBe(14);
 expect(heightAt(parts,{x:-100,y:90,z:1})).toBeUndefined();
});
