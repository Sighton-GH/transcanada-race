import {it,expect} from 'vitest'
import {penumbra} from '../src/render/look/sun-shadows'
it('softens elongated dusk shadows',()=>expect(penumbra(.08)).toBeGreaterThan(penumbra(.9)))
