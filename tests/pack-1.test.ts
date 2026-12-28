import {it, expect} from 'vitest'
import {selectTrials} from '../src/trials/pack-1'
it('ignores unknown experiments and invalid choices',()=>{
 expect(selectTrials('?try=__proto__:a,sharp:d').sharp).toBe('now')
})
it('allows a choice to be taken back',()=>{
 expect(selectTrials('?try=sharp:a')).toEqual({sharp:'a'})
 expect(selectTrials('?try=sharp:a,sharp:now')).toEqual({sharp:'now'})
})
import {surfacePieces} from '../src/app/surface-pieces'
for(const size of [640,900]) it('keeps triangle counts in '+size+' chunks',()=>{
 const parts=Array.from(surfacePieces({positions:new Float32Array(9),indices:new Uint32Array(3003)},size))
 expect(parts.map(p=>p.indices.length)).toEqual([size*3,(1001-size)*3])
})
import {VERGE_LEVELS,BLADE_LEVELS} from '../src/render/look/verge'
it('covers blades with taller cards',()=>VERGE_LEVELS.forEach((v,i)=>expect(v.reachM).toBeGreaterThanOrEqual(BLADE_LEVELS[i].reachM)))
import {currentShare} from '../src/render/history-weight'
it('rejects origin jumps',()=>expect(currentShare(120,.01,false)).toBe(1))
it('weights fast motion more',()=>expect(currentShare(1,.01,false)).toBeGreaterThan(currentShare(0,.01,false)))
import {smooth} from '../src/render/look/cloud-noise'
import {guardFacade} from '../src/render/facades'
it('wraps an elongated lattice separately in each direction',()=>{
 const data=Float32Array.from({length:256},(_,i)=>i)
 expect(smooth(data,16,-.25,3,2)).toBeCloseTo(smooth(data,16,1.75,19,2))
})
it('repairs blank facade attributes',()=>{
 const n=new Int8Array(4),t=new Uint8Array(4)
 guardFacade(n,t);expect(n[1]).toBe(127);expect(t[3]).toBeGreaterThan(0)
})
import {pinchPixels} from '../src/render/driving-touches'
it('spreading fingers zooms in',()=>expect(pinchPixels(50,80)).toBeLessThan(0))
it('ignores crossing fingers',()=>expect(pinchPixels(2,0)).toBe(0))
import {QUALITY} from '../src/render/quality'
it('limits small mirror policy to the two lightest fixed profiles',()=>{
 for(const profile of Object.values(QUALITY))expect(profile.mirrorSize<=192).toBe(profile.detail<=1)
})
import {DrivePresentation} from '../src/app/drive-presentation'
import {createVehicleState} from '../src/vehicles'
it('keeps presented wheels separate from physics',()=>{
 const state=createVehicleState('atlas-v16'),view=new DrivePresentation()
 state.wheels.frontLeft.angularSpeedRad=10
 view.reset(0,state);view.record(state,1/120)
 const shown=view.sample(8,1/120,state)
 expect(shown.wheels.frontLeft).not.toBe(state.wheels.frontLeft)
 expect(shown.wheels.frontLeft.angleRad).toBeLessThan(state.wheels.frontLeft.angleRad)
})
it('ignores what is no longer on trial',()=>expect(selectTrials('?try=clouds:a,shadows:a')).toEqual({sharp:'now'}))
import {casterCoverage} from '../src/render/look/forest'
it('eases caster coverage independently of slice',()=>{
 expect(casterCoverage(80,80)).toBe(0);expect(casterCoverage(70,80)).toBe(.5)
})
it('rejects camera cuts even without translation',()=>expect(currentShare(0,.016,true)).toBe(1))
it('resets history on stalls',()=>expect(currentShare(0,.4,false)).toBe(1))
