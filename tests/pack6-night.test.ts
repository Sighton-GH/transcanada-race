import {it,expect} from 'vitest'
import {lampCell} from '../src/render/look/night-lights'
it('distinguishes adjacent blocks',()=>expect(lampCell(-1,0)).not.toBe(lampCell(1,0)))
it('shares a block',()=>expect(lampCell(1,5)).toBe(lampCell(28,8)))
import {buildAnimal,POSES} from '../src/world/wildlife'
for(const pose of POSES)it('adds two reflective deer eyes in '+pose,()=>{
 expect(buildAnimal('deer',pose,true).indices.length-buildAnimal('deer',pose).indices.length).toBe(12)
})
import {poolIntensity} from '../src/render/look/stand-shade'
import {lampGain} from '../src/render/look/night-lights'
it('fades smoothly as lamps trade places at the live limit',()=>{
 expect(lampGain(100,100)).toBe(0)
 expect(lampGain(88,100)).toBeCloseTo(.5)
 expect(lampGain(100,Infinity)).toBe(1)
})
it('preserves the streetlight peak and tapers both axes equally',()=>{
 expect(poolIntensity(0,0)).toBe(255)
 expect(poolIntensity(8,0)).toBe(poolIntensity(0,-8))
})
import {selectTrials} from '../src/trials/pack-6'
it('allows nearby pool and canopy windows to share the lamp texture',()=>{
 expect(selectTrials('?try=night:d,bounce:a,road:c')).toMatchObject({night:'d',bounce:'a',road:'c'})
})
