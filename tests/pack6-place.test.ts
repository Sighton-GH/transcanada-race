import {it,expect} from 'vitest'
import {canopyHz,roofPulse} from '../src/audio/place'
it('separates wet and dry stands',()=>expect(canopyHz('cedar-hemlock')).toBeLessThan(canopyHz('pine')))
it('keeps roof impacts bounded',()=>{for(let i=0;i<100;i++)expect(roofPulse(i*.1)).toBeLessThanOrEqual(1)})
it('keeps sparse desert free of canopy noise',()=>expect(canopyHz('grassland')).toBe(0))
import {RailApproach,waterDrop} from '../src/audio/place'
it('signals a new train approach only once and observes a cooldown',()=>{
 const rail=new RailApproach()
 expect([600,210,200,500,210].map((d,t)=>rail.step(d,t,false))).toEqual([false,true,false,false,false])
 rail.step(500,70,false)
 expect(rail.step(205,71,false)).toBe(true)
 rail.reset()
 expect(rail.step(205,150,false)).toBe(false)
})
it('works on river stretches flowing in either direction',()=>{
 expect(waterDrop(-3,60)).toBe(waterDrop(3,60))
 expect(waterDrop(0,60)).toBe(0)
})
import {bankPan} from '../src/audio/place'
it('narrows river direction in the cabin and bounds distant banks',()=>{
 expect(bankPan(-1,false)).toBeLessThan(bankPan(-1,true))
 expect(bankPan(3,false)).toEqual(bankPan(1,false))
 expect(bankPan(0,false)).toBe(0)
})
