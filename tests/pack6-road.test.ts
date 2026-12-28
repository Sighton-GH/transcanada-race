import {it,expect} from 'vitest'
import {groundSeason} from '../src/render/look/surface-look'
import {selectTrials} from '../src/trials/pack-6'
it('shares winter dressing',()=>expect(groundSeason('christmas')).toBe(groundSeason('winter')))
it('keeps old pavement selectable',()=>expect(selectTrials('?try=road:a,road:now').road).toBe('now'))
