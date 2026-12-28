import {it,expect} from 'vitest'
import {waterAt,withoutPictures,WATER_FINISH} from '../src/render/look/water'
it('keeps Fraser browner than Bow',()=>expect(waterAt(49.38,-121.45).body[0]).toBeGreaterThan(waterAt(51.42,-116.18).body[0]))
it('keeps cheap water independent of wave atlas',()=>expect(withoutPictures(WATER_FINISH)).not.toContain('wtWaves'))
it('keeps signed current separate from the optional bed field',()=>{
 for(const y of [-6,0,6])for(const depth of [0,.5,3,64]){
  const packed=y+16*(1+Math.round(16*depth)),bed=Math.floor((packed+8)/16)
  expect(packed-bed*16).toBe(y);expect((bed-1)/16).toBe(depth)
 }
})
