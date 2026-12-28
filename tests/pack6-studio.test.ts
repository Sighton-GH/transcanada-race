import {it,expect} from 'vitest'
import {selectTrials} from '../src/trials/pack-6'
import {photoOptions} from '../src/ui/photo-options'
it('leaves the drive clock alone by default',()=>expect(photoOptions.hours).toBe(0))
it('allows independent camera and HUD trials',()=>expect(selectTrials('?try=hud:b,studio:a')).toMatchObject({hud:'b',studio:'a'}))
it('starts without an extra focus pass',()=>expect(photoOptions.focus).toBe(0))
