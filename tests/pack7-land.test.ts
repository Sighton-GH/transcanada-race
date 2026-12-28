import {it,expect} from 'vitest';
import {blendHeight} from '../src/world/join-field';
import {RACE_SECTIONS} from '../src/race/legs';
import {select} from '../src/trials/pack-7';
it('is symmetric for every join',()=>{for(const s of RACE_SECTIONS.slice(1)){
 const d=s.startM%256;
 expect(blendHeight(30,63,d)).toBeCloseTo(blendHeight(63,30,-d)!);
}});
it('keeps valid heights',()=>expect(blendHeight(undefined,20,0)).toBe(20));
it('ignores invalid modes',()=>expect(select('?try=land:default').land).toBe('now'));
import {clipSurvey} from '../src/world/join-clip';
import type {JoinField} from '../src/world/join-field';
it('adds common survey knots on a skew boundary',()=>{
 const field=Object.assign((_x:number,_z:number,y:number)=>y,{
   key:'fixture',read:()=>3,project:(x:number,z:number)=>({l:z,d:x}),
   edge:(l:number)=>({x:0,y:3,z:l}),common:(x:number,z:number,y:number)=>({x,y,z})}) as JoinField;
 const mesh={positions:Float32Array.of(5,3,48,-5,3,40,-5,3,80),indices:Uint32Array.of(0,1,2)};
 const cut=clipSurvey(mesh,{x:0,y:0,z:0},field);
 expect(cut.indices.length).toBeGreaterThan(3);
 expect(Array.from(cut.indices).every(v=>cut.positions[3*v]>=0)).toBe(true);
});
