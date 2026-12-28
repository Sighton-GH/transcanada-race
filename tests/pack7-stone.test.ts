import {it,expect} from 'vitest';
import {stoneAtlas} from '../src/world/rock-rings';
it('has three bounded costs',()=>{for(const lods of stoneAtlas)expect(lods.map(r=>8*r.length-6)).toEqual([10,18,34]);});
it('keeps crowns above feet',()=>{for(const lods of stoneAtlas)for(const rings of lods)for(let i=1;i<12;i+=3)expect(rings.at(-1)![i]).toBeGreaterThan(0);});
