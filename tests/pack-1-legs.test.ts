import {it,expect} from 'vitest'
import {raceWorld} from './support/ground-tiles'
import {RACE_SECTIONS} from '../src/race/legs'
import {roadSignsFor} from '../src/world/road-signs'
import {slotUvRect} from '../src/render/road-sign-atlas'
import {smooth} from '../src/render/look/cloud-noise'

const noise=Float32Array.from({length:64*64},(_,i)=>Math.sin(i))
for(const section of RACE_SECTIONS){
 it('checks sign rectangles and cloud periodicity on '+section.leg.id,async()=>{
  const {sections}=await raceWorld()
  const {route}=sections.find(s=>s.leg.id===section.leg.id)!.world
  for(const sign of roadSignsFor(route)){
   const {u0,u1,v0,v1}=slotUvRect(0,sign.widthM,sign.heightM)
   expect(u0>=0&&u0<u1&&u1<=1&&v0>=0&&v0<v1&&v1<=1,sign.id).toBe(true)
  }
  for(let at=0;at<route.length;at+=5000){
   const {x,z}=route.sample(at)
   for(const width of [2,4,8]){
    const period=width*8,u=x/1000,v=z/1000
    const here=smooth(noise,period,u,v,width)
    expect(smooth(noise,period,u+width,v,width)).toBeCloseTo(here,6)
    expect(smooth(noise,period,u,v+period,width)).toBeCloseTo(here,6)
   }
  }
 },120000)
}
