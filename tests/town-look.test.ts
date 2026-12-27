import {it,expect} from 'vitest';
import {townAt,towns} from '../src/world/town-look';
it('selects each town independently',()=>{for(const [name,y,x] of towns)expect(townAt(y,x)?.name).toBe(name);});
it('leaves rural sites alone',()=>expect(townAt(51,-123)).toBeUndefined());
