import {expect,it} from 'vitest';
import {frontage} from '../src/world/frontage';
import {LAND} from '../src/world/land-classes';
const b={id:'x',ring:[{x:0,z:0},{x:10,z:0},{x:10,z:8},{x:0,z:8}],baseY:0,topY:5,bbox:[0,0,10,8] as const};
it('faces a street',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.none)?.dx).toBe(1));
it('never crosses a river',()=>expect(frontage(b,x=>x>=16?LAND.street:LAND.water)).toBeUndefined());
import {facadeSteps} from '../src/world/building-shapes';
import {setGroundTier} from '../src/world/ground-tier';
import {CLAD} from '../src/world/facade-layers';
import {facadeTriangles} from '../scripts/map-mesh';
import {fightingFaces} from './support/fighting-faces';
it('keeps the walls and the roof of a far house, and leaves its small parts out',()=>{
 setGroundTier(3);
 const draw=(roadM:number)=>{const steps=facadeSteps([{...b,roadM} as never],{x:0,y:0,z:0});let r=steps.next();while(!r.done)r=steps.next();return r.value;};
 const height=(mesh:{positions:Float32Array})=>{let y=-Infinity;for(let i=1;i<mesh.positions.length;i+=3)y=Math.max(y,mesh.positions[i]!);return y;};
 const near=draw(40),far=draw(400);
 expect(near.some(m=>m.detail)).toBe(true);expect(far.some(m=>m.detail)).toBe(false);
 expect(far[0]!.indices.length).toBeGreaterThanOrEqual(near[0]!.indices.length);
 expect(height(far[0]!)).toBeGreaterThanOrEqual(height(near[0]!)-.01);
});
/** Each step's back lay in the wall with the backs of the others: 1,800 pairs of faces in one place on the first 120 km of the map. */
it('puts steps before a close house that share no face with each other',()=>{
 setGroundTier(3);
 const steps=facadeSteps([{...b,floorY:.8,kind:'house',roadM:20,frontage:{i:0,x:5,z:0,dx:0,dz:-1,length:10}} as never],{x:0,y:0,z:0});let r=steps.next();while(!r.done)r=steps.next();
 const concrete=[...facadeTriangles({facades:r.value})].filter(f=>f.name.endsWith('layer '+CLAD.concrete)),lowest=(from:number)=>Math.min(...concrete.flatMap(f=>f.corners).filter(c=>c[2]<from).map(c=>c[1]));
 expect(concrete.length).toBeGreaterThan(20);
 expect(fightingFaces(concrete,{nearM:.002,leastM2:.02,cellM:2})).toEqual([]);
 // And the lowest one stands on the ground.
 expect(lowest(-1.4)).toBeLessThanOrEqual(b.baseY);
});
