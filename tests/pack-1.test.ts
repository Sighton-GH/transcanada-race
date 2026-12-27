import {it, expect} from 'vitest'
import {selectTrials} from '../src/trials/pack-1'
it('ignores unknown experiments and invalid choices',()=>{
 expect(selectTrials('?try=__proto__:a,garbage:d').garbage).toBe('now')
})
it('allows independent overrides and rollback',()=>{
 expect(selectTrials('?try=grass:b,garbage:a,garbage:now')).toMatchObject({grass:'b',garbage:'now'})
})
import {surfacePieces} from '../src/app/surface-pieces'
for(const size of [640,900]) it('keeps triangle counts in '+size+' chunks',()=>{
 const parts=Array.from(surfacePieces({positions:new Float32Array(9),indices:new Uint32Array(3003)},size))
 expect(parts.map(p=>p.indices.length)).toEqual([size*3,(1001-size)*3])
})
