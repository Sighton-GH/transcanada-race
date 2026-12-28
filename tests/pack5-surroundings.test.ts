import {expect,it} from 'vitest';
import {bounded,compact,validSurroundings} from '../src/race/surroundings';
const hit={x:0,y:0,z:0,nx:1,nz:0,dv:3};
it('keeps nearby damage',()=>expect(bounded([hit,{...hit,x:3000}],hit,1)).toEqual([hit]));
it('keeps deeper repeated impacts',()=>expect(compact([hit,{...hit,dv:9}])[0].dv).toBe(9));
it('rejects nonfinite strength',()=>expect(validSurroundings({at:0,trees:[],land:[],props:[],walls:[{...hit,dv:Infinity}]})).toBe(false));
import {validCollapse} from '../src/vehicles/crumple';
it('accepts legacy vehicles and rejects impossible zones',()=>{
 expect(validCollapse()).toBe(true);
 expect(validCollapse({left:0,right:0,front:-1,rear:0,coolant:1})).toBe(false);
});
