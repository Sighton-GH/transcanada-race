import {expect,it} from 'vitest';
import {containSpeed,localRole} from '../src/ai/police-driving';
it('does not pace on a bike',()=>expect(localRole({id:'bike',rider:true,gapM:-10},[],true).role).toBe('hold'));
it('keeps tail behind a stopped player',()=>expect(containSpeed('tail',6,0,5,35)).toBe(0));
it('breaks ties by id',()=>expect(localRole({id:'b',gapM:20},[{id:'a',gapM:20}],false).role).toBe('wing'));
import {reinforcement,stripMask} from '../src/ai/roadblock';
it('leaves adjacent lane clear',()=>{expect(stripMask(3.6,1.8)).toBe(0);expect(stripMask(1,1.8)).toBe(1);expect(stripMask(0,1.8)).toBe(3)});
it('holds heavy units for high heat',()=>{expect(reinforcement(74)).toBeUndefined();expect(reinforcement(96)).toBe('police-armoured')});
