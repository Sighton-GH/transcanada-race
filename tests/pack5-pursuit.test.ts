import {it,expect} from 'vitest';
import {warningDistance} from '../src/ai/police-tactics';
it.each([40,110,200,330,439])('warns with braking room at %d',v=>{
 expect(warningDistance(v/3.6,.25)).toBeGreaterThan(warningDistance(v/3.6,1));
 expect(warningDistance(v/3.6,1)).toBeGreaterThan((v/3.6)**2/10);
});
import {assignParts} from '../src/ai/police-tactics';
it('keeps riders out of a rolling block',()=>{
 const roles=assignParts([{id:'rider',gapM:-23,rider:true},{id:'lead',gapM:-26,rider:false}],1,true);
 expect(roles.get('lead')?.role).toBe('pace');
 expect(roles.get('rider')?.role).not.toBe('pace');
});
import {fieldSpeed} from '../src/ai/police-tactics';
it('opens the field together',()=>{
 expect(fieldSpeed(20,.4,true)).toBe(0);
 expect(fieldSpeed(10,.4,false)).toBe(14);
});
import {stoppedBy} from '../src/ai/dispatch';
it('tells what a stop comes to by the whole record',()=>{expect(stoppedBy(2)).not.toBe(stoppedBy(10));expect(stoppedBy(10)).toMatch(/arrested/);});
