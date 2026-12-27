import { expect,it } from 'vitest';
import { patchGrip } from '../src/vehicles/contact-patch';
import { WaterSheets } from '../src/app/water-contact';

it('reserves standing water loss for fast wheels in very wet patches',()=>{
  const x=Math.PI/2/(.37+.29*.56/.81),z=x*.56/.81;
  const at=(speed:number,wet:number)=>patchGrip(false,false,false,wet,speed,x,z);
  expect(at(45,.5)).toBe(1);
  expect(at(6,1)).toBe(1);
  expect(at(45,1)).toBeLessThan(.8);
  expect(patchGrip(false,false,true,0,30,x,z)).toBe(.9);
  expect(patchGrip(true,false,false,1,30,x,z)).toBeLessThan(patchGrip(false,true,false,1,30,x,z));
});
it('interpolates water current at the contact and retires it with the tile',()=>{
  const water=new WaterSheets();
  const remove=water.add({positions:Float32Array.of(0,1,0, 4,1,0, 0,1,4),indices:Uint32Array.of(0,2,1),
    flow:Float32Array.of(0,0, 4,0, 0,4)},{x:10,y:0,z:20});
  const contact={x:11,y:0,z:22};
  expect(water.depth(contact)).toBe(1);
  expect([water.vx,water.vz]).toEqual([1,2]);
  remove();
  expect(water.depth(contact)).toBe(0);
  expect(water.vx).toBe(0);
});
