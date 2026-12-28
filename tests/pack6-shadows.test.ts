import {it,expect} from 'vitest'
import {cell} from '../src/render/look/stand-shade'
it('tracks origin shifts',()=>expect(cell(-5,12)).toBe(cell(4091,12)))
it('keeps neighbouring cells separate',()=>expect(cell(0,8)).not.toBe(cell(8,0)))
import {penumbra} from '../src/render/look/sun-shadows'
it('softens elongated dusk shadows',()=>expect(penumbra(.08)).toBeGreaterThan(penumbra(.9)))
import {stableProjection,updateSlice} from '../src/render/look/cascade-retention'
it('never skips the near maps and alternates distant layers',()=>{
 expect([0,1,2,3].map(i=>updateSlice(i,4,1))).toEqual([true,true,false,true])
 expect(updateSlice(2,4,2)).toBe(true)
 expect(updateSlice(1,2,0)).toBe(true)
})
it('forces a full refresh after a cut or bad projection',()=>{
 const a=new Float32Array(16),b=a.slice()
 expect(stableProjection(a,b)).toBe(true)
 b[12]=.2
 expect(stableProjection(a,b)).toBe(false)
 b[12]=NaN
 expect(stableProjection(a,b)).toBe(false)
})
import {SHADOW_LEVELS} from '../src/render/look/sun-shadows'
it('leaves room for the stand handover in each enabled cascade set',()=>{
 for(const level of SHADOW_LEVELS)if(level)expect(level.reachM*.68).toBeLessThan(level.reachM+12)
})
