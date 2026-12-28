import {it,expect} from 'vitest'
import {canopyHz,roofPulse} from '../src/audio/place'
it('separates wet and dry stands',()=>expect(canopyHz('cedar-hemlock')).toBeLessThan(canopyHz('pine')))
it('keeps roof impacts bounded',()=>{for(let i=0;i<100;i++)expect(roofPulse(i*.1)).toBeLessThanOrEqual(1)})
it('keeps sparse desert free of canopy noise',()=>expect(canopyHz('grassland')).toBe(0))
