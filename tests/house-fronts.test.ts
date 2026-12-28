import {expect,it} from 'vitest';
import {frontage} from '../src/world/frontage';
import {LAND} from '../src/world/land-classes';
const b={id:'x',ring:[{x:0,z:0},{x:10,z:0},{x:10,z:8},{x:0,z:8}],baseY:0,topY:5,bbox:[0,0,10,8] as const};
it('faces a street',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.none)?.dx).toBe(1));
it('never crosses a river',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.water)).toBeUndefined());
import {facadeSteps} from '../src/world/building-shapes';
import {setGroundTier} from '../src/world/ground-tier';
it('keeps the walls and the roof of a far house, and leaves its small parts out',()=>{
 setGroundTier(3);
 const draw=(roadM:number)=>{const steps=facadeSteps([{...b,roadM} as never],{x:0,y:0,z:0});let r=steps.next();while(!r.done)r=steps.next();return r.value;};
 const height=(mesh:{positions:Float32Array})=>{let y=-Infinity;for(let i=1;i<mesh.positions.length;i+=3)y=Math.max(y,mesh.positions[i]!);return y;};
 const near=draw(40),far=draw(400);
 expect(near.some(m=>m.detail)).toBe(true);expect(far.some(m=>m.detail)).toBe(false);
 expect(far[0]!.indices.length).toBeGreaterThanOrEqual(near[0]!.indices.length);
 expect(height(far[0]!)).toBeGreaterThanOrEqual(height(near[0]!)-.01);
});
