import {expect,it,vi} from 'vitest';
import {nearBuilding,type PlacedBuilding} from '../src/world/roadside-buildings';

it('does not query an empty building grid for thousands of scenery points',()=>{
  const empty:PlacedBuilding[]=[];
  nearBuilding(empty,0,0,4); // warm the cache in the old implementation
  const get=vi.spyOn(Map.prototype,'get');
  let inside=0,calls:number;
  try{
    for(let i=0;i<1000;i++)if(nearBuilding(empty,100+i*9,-100+i*17,4))inside++;
    calls=get.mock.calls.length;
  }finally{get.mockRestore();}
  expect(inside).toBe(0);expect(calls).toBe(0);
});
it('still detects buildings and margins on either side of grid boundaries',()=>{
  const ring=[{x:-4,z:-4},{x:34,z:-4},{x:34,z:34},{x:-4,z:34}];
  const b:PlacedBuilding={id:'grid-building',ring,bbox:[-4,-4,34,34],baseY:0,topY:6};
  for(const p of [{x:-3,z:0},{x:0,z:32},{x:32,z:32},{x:33,z:33}])expect(nearBuilding([b],p.x,p.z,0)).toBe(true);
  expect(nearBuilding([b],36,32,3)).toBe(true);
  expect(nearBuilding([b],38,32,3)).toBe(false);
});
