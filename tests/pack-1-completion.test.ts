import {expect,it} from 'vitest'
import {packTransform} from '../src/app/drive-presentation'
it('packs an absolute heading-only pose into caller storage',()=>{
 const out=new Float64Array(7)
 expect(packTransform(out,{position:{x:650001,y:3,z:-20},heading:Math.PI})).toBe(out)
 expect(out[0]).toBe(650001)
 expect(out[4]).toBeCloseTo(1)
 expect(out[6]).toBeCloseTo(0)
})
