import {expect,it} from 'vitest';
import {treeBounds,withinReach} from '../src/render/look/tree-bounds';

it('skips distant forest batches without losing candidates on either route direction',()=>{
  const tiles=Array.from({length:100},(_,i)=>[{x:i*200-30,z:-10},{x:i*200+120,z:20}]);
  const bounds=tiles.map(treeBounds);
  for(let x=20000;x>=0;x-=43){
    const active=tiles.filter((_,i)=>withinReach(bounds[i],x,0,450));
    const visible=(tree:{x:number;z:number})=>Math.hypot(tree.x-x,tree.z)<=450;
    expect(active.length).toBeLessThan(7);
    expect(active.flat().filter(visible)).toEqual(tiles.flat().filter(visible));
  }
  expect(withinReach(treeBounds([]),0,0,1)).toBe(false);
});
