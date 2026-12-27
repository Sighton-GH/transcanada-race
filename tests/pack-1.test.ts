import {it, expect} from 'vitest'
import {selectTrials} from '../src/trials/pack-1'
it('ignores unknown experiments and invalid choices',()=>{
 expect(selectTrials('?try=__proto__:a,garbage:d').garbage).toBe('now')
})
it('allows independent overrides and rollback',()=>{
 expect(selectTrials('?try=grass:b,garbage:a,garbage:now')).toMatchObject({grass:'b',garbage:'now'})
})
import {surfacePieces} from '../src/app/surface-pieces'
for(const size of [640,900]) it('keeps triangle counts in '+size+' chunks',()=>{
 const parts=Array.from(surfacePieces({positions:new Float32Array(9),indices:new Uint32Array(3003)},size))
 expect(parts.map(p=>p.indices.length)).toEqual([size*3,(1001-size)*3])
})
import {tileGroup} from '../src/render/static-groups'
it('separates negative cells',()=>expect(tileGroup(-1,0)).not.toBe(tileGroup(0,0)))
it('keeps nearby objects together',()=>expect(tileGroup(0,10)).toBe(tileGroup(511,511)))
import {VERGE_LEVELS,BLADE_LEVELS} from '../src/render/look/verge'
it('covers blades with taller cards',()=>VERGE_LEVELS.forEach((v,i)=>expect(v.reachM).toBeGreaterThanOrEqual(BLADE_LEVELS[i].reachM)))
it('can layer both shade paths with a speed lead',()=>expect(selectTrials('?try=grass:b,shadows:c')).toMatchObject({grass:'b',shadows:'c'}))
import {currentShare} from '../src/render/history-weight'
it('rejects origin jumps',()=>expect(currentShare(120,.01,false)).toBe(1))
it('weights fast motion more',()=>expect(currentShare(1,.01,false)).toBeGreaterThan(currentShare(0,.01,false)))
import {LevelPreparation} from '../src/render/level-preparation'
it('shares pending quality work',async()=>{
 const calls:number[]=[]
 const q=new LevelPreparation(async level=>{calls.push(level)})
 expect(q.request(3)).toBe(false);q.request(3)
 await Promise.resolve()
 expect(q.request(3)).toBe(true);expect(calls).toEqual([3])
})
it('cancels queued tiers on disposal',()=>{
 const calls:number[]=[]
 const q=new LevelPreparation(async level=>{calls.push(level)})
 q.stop();q.request(1);expect(calls).toEqual([])
})
import {bakeSky} from '../src/render/openness'
for(const grid of [true,false])it('leaves exposed high points brighter, grid '+grid,()=>{
 const c=bakeSky({positions:[0,0,0,1,8,0,1,0,1],indices:[0,1,2],normals:[],uvs:[],colors:[],key:''},grid)
 expect(c[0]).toBeLessThan(c[4]);expect(c[3]).toBe(1)
})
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
import {packedUrl} from '../src/render/packed-texture'
it('avoids probing missing art',()=>expect(packedUrl('x.jpg',[])).toBe('x.jpg'))
it('uses a published sidecar',()=>expect(packedUrl('x.jpg',['x.jpg'])).toBe('x.jpg.ktx2'))
import {QUALITY} from '../src/render/quality'
it('limits small mirror policy to the two lightest fixed profiles',()=>{
 for(const profile of Object.values(QUALITY))expect(profile.mirrorSize<=192).toBe(profile.detail<=1)
})
it('allows independent low-tier and upload policies',()=>expect(selectTrials('?try=low:c,upload:a')).toMatchObject({low:'c',upload:'a'}))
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
it('can combine scratch and recovery options',()=>expect(selectTrials('?try=reuse:c,recovery:b')).toMatchObject({reuse:'c',recovery:'b'}))
import {prepareRenderBuffers} from '../src/app/tile-render-buffers'
import type {WorkshopSurface} from '../src/app/tile-workshop'
import {RACE_SECTIONS} from '../src/race/legs'
for(const section of RACE_SECTIONS)it('retains packed sky colours at section origin '+section.leg.routeId,()=>{
 const tile:WorkshopSurface={kind:'terrain',solid:true,anchor:{x:section.startM,y:0,z:0},
 mesh:{positions:new Float32Array([0,0,0,0,3,1,1,0,0]),indices:new Uint32Array([0,1,2])},
 uvs:[0,0,0,1,1,0]}
 prepareRenderBuffers(tile,'a')
 const part=tile.mesh.prepared?.surface?.[0]
 expect(part?.skyBaked).toBe(true)
 expect(part?.colors.length).toBe(12)
})
import {Canopy,casterCoverage} from '../src/render/canopy'
it('shades across negative cell boundaries',()=>{
 const canopy=new Canopy([{x:-1,z:0,heightM:16}])
 expect(canopy.visibility(1,0)).toBeLessThan(1)
 expect(canopy.visibility(32,0)).toBe(1)
})
it('eases caster coverage independently of slice',()=>{
 expect(casterCoverage(80,80)).toBe(0);expect(casterCoverage(70,80)).toBe(.5)
})
it('rejects camera cuts even without translation',()=>expect(currentShare(0,.016,true)).toBe(1))
it('resets history on stalls',()=>expect(currentShare(0,.4,false)).toBe(1))
