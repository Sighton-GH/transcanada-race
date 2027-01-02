import {expect,it} from 'vitest';
import {historicalIr17Origin,historicalIr17Policy,IR17_HISTORICAL_GROUPS,isHistoricalIr17Version} from '../src/world/generated/ir17-historical-sources';
const before='8ac93fa20abf7581e8505d66d57407831c361b9d',after='4b501f2f67da232afaca15c321a5a3e2442be284';
const v3='1a85de78da20bb52b7a2c6b5aa89f08572898a0b',v14='4b5d5d2f96f23532facba5743cef14cac050e5d6';
it('lists every exact clean own v3–14 source identity once',()=>{
 const all=IR17_HISTORICAL_GROUPS.flatMap(g=>g.revisions.map(revision=>({version:g.version,revision})));
 expect(all).toHaveLength(58);expect(new Set(all.map(a=>a.revision)).size).toBe(58);
 expect(all.every(a=>/^[0-9a-f]{40}$/.test(a.revision))).toBe(true);
 expect(Array.from({length:12},(_,i)=>all.filter(a=>a.version===i+3).length)).toEqual([11,3,1,2,1,2,13,3,8,2,10,2]);
 expect(historicalIr17Origin(3,v3)).toBe('early');expect(historicalIr17Origin(14,v14)).toBe('own');
});
it('distinguishes exact v12 sources whose local geometry changed within the integer version',()=>{
 expect(historicalIr17Origin(12,before)).toBe('early');expect(historicalIr17Origin(12,after)).toBe('own');
 expect(historicalIr17Origin(12,undefined)).toBeUndefined();expect(historicalIr17Origin(13,before)).toBeUndefined();
 expect(historicalIr17Origin(undefined,'f'.repeat(40))).toBeUndefined();
 expect(historicalIr17Origin(12,before.toUpperCase())).toBeUndefined();
 expect(isHistoricalIr17Version(2)).toBe(false);expect(isHistoricalIr17Version(15)).toBe(false);
});
it('rejects affected unknown/mismatched historical source or unusable verified support, never guesses from version',()=>{
 for(const revision of [undefined,'f'.repeat(40),before])expect(historicalIr17Policy(3,revision,true,true)).toBe('unresolved');
 expect(historicalIr17Policy(3,v3,true,false)).toBe('unresolved');
 expect(historicalIr17Policy(3,v3,true,true)).toBe('migrate');
 expect(historicalIr17Policy(12,undefined,false,false)).toBe('unaffected');
 expect(historicalIr17Policy(2,undefined,true,false)).toBe('ignore');
 expect(historicalIr17Policy(17,v3,true,false)).toBe('ignore');
});
