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
import {fernFan} from '../src/render/look/ferns'
it('budgets forked fern geometry under a single index slot',()=>{
 for(let detail=0;detail<=5;detail++){
  const fan=fernFan(7,detail)
  expect(fan.position.length/3).toBeLessThan(535)
  expect(fan.indices.every(i=>i<fan.position.length/3)).toBe(true)
 }
})
import {sapling} from '../src/render/look/ferns'
it('folds five sprays around each sapling tier without breaking the prototype budget',()=>{
 for(const tier of [2,3,4,5]){
  const model=sapling(12,tier)
  expect(model.position.length/3).toBe(8+(tier+1)*20)
  expect(model.indices.every(i=>i<model.position.length/3)).toBe(true)
 }
})
