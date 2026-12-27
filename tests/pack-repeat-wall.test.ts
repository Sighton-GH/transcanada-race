import {expect,it} from 'vitest';
import {canCutAgain} from '../src/world/roadside-damage';
import {cutWall} from '../src/world/wall-cut';
it('allows a second hit to punch through a dent only once',()=>{
 expect(canCutAgain(.06,true)).toBe(true);
 expect(canCutAgain(0,true)).toBe(false);
 expect(canCutAgain(.06,false)).toBe(false);
 const zero={x:0,y:0,z:0},dent={...zero,width:.3,height:.3,depth:.06,nx:0,nz:1};
 const first=cutWall([-2,-2,0,2,-2,0,2,2,0,-2,2,0],[0,1,2,0,2,3],zero,dent)!;
 const next=cutWall(first.points,first.faces,zero,{...dent,width:1,height:1,depth:0})!;
 for(const j of next.faces)expect(Math.max(Math.abs(next.points[3*j]),Math.abs(next.points[3*j+1]))).toBeGreaterThanOrEqual(.999);
});
