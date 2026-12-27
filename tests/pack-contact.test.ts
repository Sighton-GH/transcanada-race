import {it,expect} from 'vitest';
import {ContactLoad,incidence,crushImpulse} from '../src/vehicles/contact';
it('separates scrapes from head-on',()=>{expect(incidence(1,20)).toBe(0);expect(incidence(20,1)).toBe(1)});
it('integrates split hits',()=>{
 const c=new ContactLoad();
 expect(c.add(0,2,10,0,1,false)+c.add(.01,3,8,0,1,false)).toBeCloseTo(25/1150);
});
it('does not kick separating cars',()=>expect(crushImpulse(.1,-2,1000,.01)).toBe(0));
import {weldWalls} from '../src/app/barrier-run';
it('shares two vertices across tile anchors',()=>{
 const origin={x:100,y:0,z:0};
 const indices=[0,1,2];
 const m=weldWalls([{anchor:origin,positions:[0,0,0,1,0,0,1,1,0],indices},
 {anchor:{...origin,x:101},positions:[0,0,.0001,1,1,0,0,1,0],indices}],origin);
 expect(m.points.length).toBe(12);
 expect(m.faces.length).toBe(6);
});
