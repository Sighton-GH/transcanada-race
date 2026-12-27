import {it,expect} from 'vitest';
import {wallDepth} from '../src/world/roadside-damage';
it('limits concrete chips',()=>expect(wallDepth('concrete',15)).toBeLessThan(wallDepth('wood',15)));
it('bounds glass damage',()=>expect(wallDepth('glass',100)).toBe(1));
import {cutWall} from '../src/world/wall-cut';
it('removes the middle of a struck wall and preserves an unrelated plane',()=>{
 const origin={x:0,y:0,z:0},hole={...origin,nx:0,nz:1,width:1,height:1,depth:0};
 const p=[-3,-3,0,3,-3,0,3,3,0,-3,3,0],idx=[0,1,2,0,2,3];
 const cut=cutWall(p,idx,origin,hole)!;
 expect(cut.faces.length).toBeGreaterThan(6);
 expect(cutWall(p,idx,origin,{...hole,z:10})).toBeUndefined();
});
import {facing} from '../src/world/roadside-damage';
import {CLAD,OPENING} from '../src/world/facade-layers';
it('uses the facade data for solid and glazed bays',()=>{
 expect(facing(CLAD.brick,0)).toBe('brick');
 expect(facing(CLAD.brick,OPENING.curtain)).toBe('glass');
 expect(facing(CLAD.metal,OPENING.barnDoor)).toBe('shed');
});
import {shell} from '../src/world/wall-cut';
it('cuts the front of a shed without losing the other walls',()=>{
 const s=shell(3,2,2);
 const c=cutWall(s.points,s.faces,{x:0,y:0,z:0},{x:0,y:0,z:2,nx:0,nz:1,width:1.3,height:1.5,depth:0})!;
 expect(c.faces.length).toBeGreaterThan(24);
});
