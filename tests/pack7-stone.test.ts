import {it,expect} from 'vitest';
import {stoneAtlas} from '../src/world/rock-rings';
it('has three bounded costs',()=>{for(const lods of stoneAtlas)expect(lods.map(r=>8*r.length-6)).toEqual([10,18,34]);});
it('keeps crowns above feet',()=>{for(const lods of stoneAtlas)for(const rings of lods)for(let i=1;i<12;i+=3)expect(rings.at(-1)![i]).toBeGreaterThan(0);});
import {restingChip} from '../src/world/rock-rings';
it('supports all three bottom points on the same sloping facet',()=>{
 const points=restingChip([0,0,0],[1,1,0],[0,0,1],.5);
 for(const [x,y] of points.slice(0,3))expect(x).toBeCloseTo(y);
 for(const [x,y] of points.slice(3))expect(y).toBeGreaterThan(x);
});
