import {it,expect} from 'vitest';
import {disposition,warningDistance} from '../src/ai/police-tactics';
it.each([40,110,200,330,439])('warns with braking room at %d',v=>{
 expect(warningDistance(v/3.6,.25)).toBeGreaterThan(warningDistance(v/3.6,1));
 expect(warningDistance(v/3.6,1)).toBeGreaterThan((v/3.6)**2/10);
});
it('uses the whole record',()=>expect([1,4,10].map(disposition)).toEqual(['Roadside fine','Traffic ticket','Arrest']));
import {assignParts} from '../src/ai/police-tactics';
it('keeps riders out of a rolling block',()=>{
 const roles=assignParts([{id:'rider',gapM:-23,rider:true},{id:'lead',gapM:-26,rider:false}],1,true);
 expect(roles.get('lead')?.role).toBe('pace');
 expect(roles.get('rider')?.role).not.toBe('pace');
});
import {assessment} from '../src/race/citation';
import {fieldSpeed} from '../src/ai/police-tactics';
it.each(['a','b'] as const)('does not overdraw a citation in %s',mode=>{
 expect(assessment(4,18,mode)).toBe(18);
 expect(assessment(2,0,mode)).toBe(0);
});
it('opens the field together',()=>{
 expect(fieldSpeed(20,.4,true)).toBe(0);
 expect(fieldSpeed(10,.4,false)).toBe(9);
});
