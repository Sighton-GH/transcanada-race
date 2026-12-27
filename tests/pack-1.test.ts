import {it, expect} from 'vitest'
import {selectTrials} from '../src/trials/pack-1'
it('ignores unknown experiments and invalid choices',()=>{
 expect(selectTrials('?try=__proto__:a,garbage:d').garbage).toBe('now')
})
it('allows independent overrides and rollback',()=>{
 expect(selectTrials('?try=grass:b,garbage:a,garbage:now')).toMatchObject({grass:'b',garbage:'now'})
})
