import {expect,it} from 'vitest';
import {pack4} from '../src/trials/pack-4';
import {appendRailRun} from '../src/world/median-rails';
for(const kind of ['cable','w-beam'] as const)it('caps both ends of '+kind,()=>{
 const old=pack4.protection;
 function count(mode:string){
   pack4.protection=mode;
   const p:number[]=[],uv:number[]=[],f:number[]=[];
   appendRailRun(kind,[0,7].map(s=>({base:[0,0,s],chainage:s,across:[1,0]})),p,uv,f);
   expect(p.length*2).toBe(uv.length*3);
   return f.length;
 }
 try{expect(count('a')).toBeGreaterThan(count('now'));}finally{pack4.protection=old;}
});
import {damHeight} from '../src/world/highway-walls';
it('tapers the dam into both banks',()=>{
 expect(damHeight(-6)).toEqual(damHeight(6));
 expect(damHeight(5)).toBeLessThan(damHeight(4));
});
