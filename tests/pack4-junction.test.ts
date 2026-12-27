import {it,expect} from 'vitest';
import {junction} from '../src/world/junction';
const tri=(y=0)=>({positions:new Float32Array([0,y,0,4,y,0,0,y,4]),indices:new Uint32Array([0,1,2]),uvs:[0,0,1,0,0,1]});
for(const mode of ['a','b','c']){
  it(mode+' trims duplicate asphalt',()=>expect(junction(tri(),[tri()],mode).indices.length).toBe(0));
  it(mode+' retains grade separation',()=>expect(junction(tri(6),[tri()],mode).indices.length).toBeGreaterThan(0));
}
