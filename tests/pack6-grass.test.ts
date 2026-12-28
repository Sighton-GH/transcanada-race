import {it,expect} from 'vitest'
import {bladesAt} from '../src/render/look/forest-shaders'
it('preserves full near density',()=>expect(bladesAt(.05)).toBe(1))
it('keeps a far population until lodging',()=>expect(bladesAt(.85)).toBeGreaterThan(.29))
