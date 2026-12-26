import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile, output, phaseFour } from '../scripts/canyon-structures.mjs';
// @ts-expect-error OSM input.
import { roads } from '../scripts/east-structures.mjs';
import { canyon } from '../src/world/generated/canyon-structures';
import { buildStructureTile } from '../src/world/highway-structures';
import { raceWorld } from './support/ground-tiles';

it('keeps the thirteen decks ordered on the packaged and OSM eastbound lines', () => {
  expect(readFileSync(output,'utf8')).toBe(compile());
  const ids = [498383478,498383467,498383469,498383450,1228968356,1228968358,498383456,1228968359,1228968361,1228968363,1228968365,1228968368,498383451,1228968370];
  const ways = roads();
  const points: {lat:number;lon:number;chainage:number}[] = [];
  for (const id of ids) for (const [lat,lon] of ways.find((w:{id:number})=>w.id===id).points) {
    const p=points.at(-1), step=p?Math.hypot((lat-p.lat)*111200,(lon-p.lon)*69600):0;
    if(!p || step>0) points.push({lat,lon,chainage:(p?.chainage??0)+step});
  }
  const proxy: typeof canyon = phaseFour({origin:points[0],points});
  expect(proxy.decks.map(d=>d.name)).toEqual(canyon.decks.map(d=>d.name));
  for(const {decks} of [proxy,canyon]) {
    expect(decks).toHaveLength(13);
    expect(decks.filter(d=>d.span!==23).map(d=>d.to-d.from)).toEqual([108,160,134,110]);
    for(const [i,d] of decks.entries()){
      expect(d.from).toBeGreaterThanOrEqual(decks[i-1]?.to??0);
      expect(d.to).toBeGreaterThan(d.from);
    }
  }
},30000);

it('builds finite girder, catchment and fence meshes', async()=>{
  const route=(await raceWorld()).sections.at(-1)!.world.route;
  const tile=buildStructureTile({route,anchor:route.sample(0),interval:[canyon.decks[0]!.from,canyon.decks.at(-1)!.to]});
  for(const mesh of [tile.steel,tile.structure,tile.ground]){
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
  }
});
