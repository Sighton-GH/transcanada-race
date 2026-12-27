import {expect,it} from 'vitest'
import {packTransform} from '../src/app/drive-presentation'
it('packs an absolute heading-only pose into caller storage',()=>{
 const out=new Float64Array(7)
 expect(packTransform(out,{position:{x:650001,y:3,z:-20},heading:Math.PI})).toBe(out)
 expect(out[0]).toBe(650001)
 expect(out[4]).toBeCloseTo(1)
 expect(out[6]).toBeCloseTo(0)
})

import {rehearsalOrder} from '../src/render/level-preparation'
it('warms neighbours first within device limits',()=>{
 const profiles=[2048,4096,1024,512,512,0].map(shadows=>({shadows}))
 expect(rehearsalOrder(3,1,profiles,2048)).toEqual([4,2,5])
})
