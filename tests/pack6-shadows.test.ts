import {it,expect} from 'vitest'
import {cell} from '../src/render/look/stand-shade'
it('tracks origin shifts',()=>expect(cell(-5,12)).toBe(cell(4091,12)))
it('keeps neighbouring cells separate',()=>expect(cell(0,8)).not.toBe(cell(8,0)))
