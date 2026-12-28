import {it,expect} from 'vitest'
import {aheadCost} from '../src/render/land-ground'
import {prepareCandidate} from '../src/render/idle-materials'
it('protects the near road in reverse',()=>expect(aheadCost(15,100,0,-40,0)).toBe(15))
it('favours incoming pages',()=>expect(aheadCost(500,500,0,30,0)).toBeLessThan(aheadCost(500,-500,0,30,0)))
it('limits idle compilation',()=>{expect(prepareCandidate('land-wires')).toBe(true);expect(prepareCandidate('sky-gradient')).toBe(false)})
