import {expect,it} from 'vitest';
import {containSpeed,localRole} from '../src/ai/police-driving';
it('does not pace on a bike',()=>expect(localRole({id:'bike',rider:true,gapM:-10},[],true).role).toBe('hold'));
it('keeps tail behind a stopped player',()=>expect(containSpeed('tail',6,0,5,35)).toBe(0));
it('breaks ties by id',()=>expect(localRole({id:'b',gapM:20},[{id:'a',gapM:20}],false).role).toBe('wing'));
