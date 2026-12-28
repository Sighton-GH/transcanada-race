import {expect,it} from 'vitest';
import {usableSight} from '../src/ai/chain';
import {cargoKind} from '../src/world/scene-loads';
it.each([40,110,200,330])('loses sight in spray at %d',v=>expect(usableSight(.7,1,v/3.6,1)).toBeLessThan(usableSight(0,0,v/3.6,.3)));
it('spills only haulers',()=>{expect(cargoKind('traffic-logs')).toBe(0);expect(cargoKind('police-sedan')).toBe(-1)});
import {restartLimit} from '../src/ai/chain';
it('clears the restart cap even for a stationary hauler',()=>{
 expect(restartLimit(3,4,0,true)).toBe(0);
 expect(restartLimit(5,4,0,true)).toBeLessThan(restartLimit(5,4,0,false));
 expect(restartLimit(10,4,0,true)).toBe(Infinity);
});
