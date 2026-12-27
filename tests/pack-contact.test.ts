import {it,expect} from 'vitest';
import {ContactLoad,incidence,crushImpulse} from '../src/vehicles/contact';
it('separates scrapes from head-on',()=>{expect(incidence(1,20)).toBe(0);expect(incidence(20,1)).toBe(1)});
it('integrates split hits',()=>{
 const c=new ContactLoad();
 expect(c.add(0,2,10,0,1,false)+c.add(.01,3,8,0,1,false)).toBeCloseTo(25/1150);
});
it('does not kick separating cars',()=>expect(crushImpulse(.1,-2,1000,.01)).toBe(0));
