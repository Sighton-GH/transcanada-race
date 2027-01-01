import {expect,it} from 'vitest';
import {keepNear,keepScars,validSurroundings} from '../src/race/surroundings';
const hit={x:0,y:0,z:0,nx:1,nz:0,dv:3};
it('keeps nearby damage',()=>expect(keepNear([hit,{...hit,x:3000}],hit,h=>h,undefined,1)).toEqual([hit]));
it('keeps deeper repeated impacts',()=>expect(keepScars([hit,{...hit,dv:9}],hit)[0].dv).toBe(9));
it('rejects nonfinite strength',()=>expect(validSurroundings({at:0,trees:[],land:[],props:[],walls:[{...hit,dv:Infinity}]})).toBe(false));
it.each([{x:0,y:0,z:0,w:0},{x:0,y:0,z:0,w:2},{x:.5,y:.5,z:.5,w:.2}])('rejects nonunit damaged-prop orientation %j',turn=>{
 const prop={at:{x:1,y:2,z:3},turn,crush:0};
 expect(validSurroundings({at:0,walls:[],trees:[],land:[],props:[['prop',prop]]})).toBe(false);
});
it('preserves normal and replay-rounded prop orientations',()=>{
 for(const turn of [{x:0,y:0,z:0,w:1},{x:0,y:.7071,z:0,w:.7071}]){
  expect(validSurroundings({at:0,walls:[],trees:[],land:[],props:[['prop',{at:{x:1,y:2,z:3},turn,crush:0}]]})).toBe(true);
 }
});
import {validCollapse} from '../src/vehicles/crumple';
it('accepts legacy vehicles and rejects impossible zones',()=>{
 expect(validCollapse()).toBe(true);
 expect(validCollapse({left:0,right:0,front:-1,rear:0,coolant:1})).toBe(false);
});
import {validCargo} from '../src/world/scene-loads';
import {keepFalls,type Fallen} from '../src/race/surroundings';
it('protects a visible fall from eviction',()=>{
 const falls:Fallen[]=Array.from({length:120},(_,i)=>['tile',i,{dx:1,dz:0,seconds:0,angle:1,atX:i*1200,atZ:0}]);
 expect(keepFalls(falls,{x:0,z:0})[0][1]).toBe(0);
});
it('rejects invalid cargo orientation',()=>expect(validCargo([{x:0,y:0,z:0,kind:1,q:{x:0,y:0,z:0,w:0}}])).toBe(false));
