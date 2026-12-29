import {expect,it} from 'vitest'
import {madeUp} from '../scripts/map-maker/made-up.ts'
import {ground} from '../scripts/map-maker/ground/index.ts'
it.each(['a','b','c','d'])('holds samples and repeats %s',mode=>{
 const g=ground(madeUp('pass'),mode),h=g.height(18,55)
 expect(g.height(0,0)).toBeCloseTo(120)
 expect(g.height(18,55)).toBe(h)
})
