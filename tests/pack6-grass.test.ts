import {it,expect} from 'vitest'
import {bladesAt} from '../src/render/look/forest-shaders'
it('preserves full near density',()=>expect(bladesAt(.05)).toBe(1))
it('keeps a far population until lodging',()=>expect(bladesAt(.85)).toBeGreaterThan(.29))
import {stripDistance} from '../src/render/look/verge'
it('keeps rear reach and brings forward the next strips',()=>{
 expect(stripDistance(-40,0,1,0)).toBe(1600)
 expect(stripDistance(40,0,1,0)).toBe(100)
})
import {selectTrials} from '../src/trials/pack-6'
it('allows prefetch and deferred replacement together',()=>{
 expect(selectTrials('?try=grass:d,verge:a')).toMatchObject({grass:'d',verge:'a'})
})
import {bladeBudget} from '../src/render/look/verge'
it('fills three strips when stationary while bounding teleport work',()=>{
 expect(bladeBudget(0,true)).toBe(3)
 expect(bladeBudget(1000,true)).toBe(4)
 expect(bladeBudget(0,false)).toBe(1)
})
