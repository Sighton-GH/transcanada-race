import {expect,it} from 'vitest';
import {selectTrials} from '../src/trials/pack-2';
it('isolates experiments',()=>expect(selectTrials('?try=traffic:b,grass:a').traffic).toBe('b'));
it('ignores unknown choices',()=>expect(selectTrials('?try=traffic:d').traffic).toBe('now'));
