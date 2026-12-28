import {it,expect} from 'vitest'
import {lampCell} from '../src/render/look/night-lights'
it('distinguishes adjacent blocks',()=>expect(lampCell(-1,0)).not.toBe(lampCell(1,0)))
it('shares a block',()=>expect(lampCell(1,5)).toBe(lampCell(28,8)))
