import {it,expect} from 'vitest';
import {disposition,warningDistance} from '../src/ai/police-tactics';
it.each([40,110,200,330,439])('warns with braking room at %d',v=>{
 expect(warningDistance(v/3.6,.25)).toBeGreaterThan(warningDistance(v/3.6,1));
 expect(warningDistance(v/3.6,1)).toBeGreaterThan((v/3.6)**2/10);
});
it('uses the whole record',()=>expect([1,4,10].map(disposition)).toEqual(['Roadside fine','Traffic ticket','Arrest']));
