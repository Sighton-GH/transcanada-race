import {it,expect} from 'vitest';
import {townAt,towns} from '../src/world/town-look';
it('selects each town independently',()=>{for(const [name,y,x] of towns)expect(townAt(y,x)?.name).toBe(name);});
it('leaves rural sites alone',()=>expect(townAt(51,-123)).toBeUndefined());
it('spaces lamps and front yards by block character',()=>{
 const city=townAt(49.28,-123.1)!,valley=townAt(49.05,-122.30)!;
 expect(city.walk).toBeGreaterThan(valley.walk);
 expect(city.lamp).toBeLessThan(valley.lamp);
 expect(city.yard).toBeLessThan(valley.yard);
});
it('widens sidewalks toward the centre and narrows first-row bays',()=>{
 const core=townAt(50.67,-120.34,'b',15)!,outer=townAt(50.75,-120.34,'b',120)!;
 expect(core.walk).toBeGreaterThan(outer.walk);
 expect(core.bay).toBeLessThan(townAt(50.67,-120.34,'b',120)!.bay);
 expect(townAt(50.67,-120.34,'now')).toBeUndefined();
});
