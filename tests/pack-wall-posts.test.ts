import {it,expect} from 'vitest';
import {cutWall} from '../src/world/wall-cut';
const point={x:0,y:0,z:0},cut={...point,nx:0,nz:1,width:1,height:1,depth:0};
const triangle=[-.5,0,0,.5,0,0,0,.5,0];
it('keeps post triangles and leaves an open collider behind a rendered recess',()=>{
 const p=[...triangle,...triangle],faces=[0,1,2,3,4,5];
 const physical=cutWall(p,faces,point,cut,[],i=>i<3)!;
 expect(Array.from(physical.faces)).toEqual([0,1,2]);
 const visible=cutWall(p,faces,point,cut,[new Float32Array(24)],i=>i<3)!;
 expect(visible.points[20]).toBeLessThan(-2);
 expect(Array.from(visible.points.slice(0,9))).toEqual(triangle);
});
