import {expect,it} from 'vitest';
import {weldWalls} from '../src/app/barrier-run';
it('shares a vertical edge despite different tile origins and rounding',()=>{
 const a={anchor:{x:100,y:0,z:0},positions:[0,0,0,1,0,0,1,1,0],indices:[0,1,2]};
 const b={anchor:{x:101.002,y:0,z:0},positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2]};
 const wall=weldWalls([a,b,a],a.anchor);
 expect(wall.points.length).toBe(12);
 expect(wall.faces.length).toBe(6);
});
