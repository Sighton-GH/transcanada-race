import {it,expect} from 'vitest'
import {selectTrials} from '../src/trials/pack-6'
import {photoOptions} from '../src/ui/photo-options'
it('leaves the drive clock alone by default',()=>expect(photoOptions.hours).toBe(0))
it('allows independent camera and HUD trials',()=>expect(selectTrials('?try=hud:b,studio:a')).toMatchObject({hud:'b',studio:'a'}))
it('starts without an extra focus pass',()=>expect(photoOptions.focus).toBe(0))
import {hillLight} from '../src/ui/map-relief'
import {garageCamera} from '../src/ui/photo-options'
it('lights opposite aspects differently and keeps flat land neutral',()=>{
 expect(hillLight(.2,0)).toBeCloseTo(-hillLight(0,.2))
 expect(hillLight(0,0)).toBe(0)
})
it('opens with the whole vehicle visible',()=>expect(garageCamera.view).toBe('whole'))
import {photoValue} from '../src/ui/photo-options'
it('distinguishes disabled focus from a zero time offset',()=>{
 expect(photoValue('focus',0)).toBe('Off')
 expect(photoValue('hours',0)).toBe('0.0 h')
 expect(photoValue('lens',85)).toBe('85 mm')
})
