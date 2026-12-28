import {it,expect} from 'vitest'
import {limbs,limbBudget} from '../src/render/look/limbs'
for(const clustered of [false,true])it('bounds branch indices '+clustered,()=>{
 for(const n of limbBudget){const m=limbs(n,20,4,clustered)
 expect(m.indices.length).toBe(18*n);expect(m.indices.every(i=>i<n*6)).toBe(true)}
})
it('keeps fallen wood close to the root plane',()=>{
 const mesh=limbs(18,20,4,true)
 expect(Math.abs(mesh.position[1])).toBeLessThan(.2)
})
