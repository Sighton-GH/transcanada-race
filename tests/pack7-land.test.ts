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
