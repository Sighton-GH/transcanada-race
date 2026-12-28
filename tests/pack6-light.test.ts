import {it,expect} from 'vitest'
import {ValleyProbes,dawnMist} from '../src/render/look/daylight'
it('leaves flat ground open',()=>expect(new ValleyProbes().sample(49,-121,()=>400)).toBe(1))
it('thins fog above valleys',()=>expect(dawnMist(.06,900)).toBeLessThan(dawnMist(.06,0)))
