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
import {cutPavement} from '../src/world/pavement-cut'
it('interpolates a sloping bed through a pavement cut',()=>{
 const depthOut:number[]=[]
 const sheet={positions:new Float32Array([0,0,0,4,0,0,0,0,4]),indices:new Uint32Array([0,1,2]),uvs:[0,0,0,0,0,0]}
 const cut=cutPavement(sheet,[{positions:[0,0,0,2,0,0,0,0,2],indices:[0,1,2]}],.12,
  {input:new Uint8Array(3),output:[],depth:new Float32Array([1,5,1]),depthOut})
 expect(depthOut).toContain(3)
 depthOut.forEach((d,i)=>expect(d).toBeCloseTo(cut.positions[i*3]+1))
})
import {SHOAL_FOAM} from '../src/render/look/water'
import {toWgsl} from '../src/render/look/shader-dialect'
it('keeps shoal foam available on the low path without a sampler',()=>{
 const code=toWgsl(withoutPictures(SHOAL_FOAM),{uniforms:['wtIce']})
 expect(code).toContain('inverseSqrt(')
 expect(code).not.toContain('textureSample')
})
