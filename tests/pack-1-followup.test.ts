import {expect,it} from 'vitest'
import {LampPose} from '../src/render/lamp-pose'
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector'
it('keeps rolled vehicles and lamps aligned',()=>{
 const pose=new LampPose(),q=Quaternion.FromEulerAngles(.15,1.8,.65)
 pose.orient(q)
 for(const [axis,expected] of [[pose.forward,Vector3.Forward()],[pose.right,Vector3.Right()],[pose.up,Vector3.Up()]] as const){
  const v=expected.applyRotationQuaternion(q)
  expect(Vector3.Distance(v,Vector3.FromArray(axis))).toBeLessThan(.00001)
 }
})
import {NullEngine} from '@babylonjs/core/Engines/nullEngine'
import {Scene} from '@babylonjs/core/scene'
import {stageFacade} from '../src/render/facades'
import {FacadeWriter} from '../src/world/facade-mesh'
it('can cancel in the middle of a facade without orphaning a mesh',async()=>{
 const engine=new NullEngine(),scene=new Scene(engine),data=new FacadeWriter('test',false).finish()
 try{
  let steps=0
  await expect(stageFacade(scene,data,async()=>{if(++steps===2)throw Error('cancel')})).rejects.toThrow('cancel')
  expect(scene.meshes.length).toBe(0)
 }finally{scene.dispose();engine.dispose()}
})
import {BundleGroups} from '../src/render/grouped-bundles'
import type {Mesh} from '@babylonjs/core/Meshes/mesh'
it('groups only adjacent static draws and rebuilds after invalidation',()=>{
 const device={createRenderBundleEncoder(_options:object){return {draw(){},finish(){return {}}}}}
 const list={_listLength:1,_list:[{bundles:[] as object[]}],run(_pass:object){},close(){}}
 const groups=new BundleGroups(device,list,false)
 const make=(tile:string)=>{
  const m={isWorldMatrixFrozen:true,_draw(){const enc=device.createRenderBundleEncoder({colorFormats:['rgba8unorm']});enc.draw();return enc.finish()}}
  groups.track(m as unknown as Mesh,tile);return m._draw()
 }
 const a=make('a'),b=make('a'),c=make('c')
 const run=()=>{list._list[0].bundles=[a,b,c];list.run({});return list._list[0].bundles}
 const initial=run()
 expect(initial.length).toBe(2);expect(run()[0]).toBe(initial[0])
 const d=make("a")
 list._list[0].bundles=[a,d];list.run({})
 expect(run()[0]).toBe(initial[0])
 groups.invalidate();expect(run()[0]).not.toBe(initial[0]);groups.dispose()
})
import {vi} from 'vitest'
it('the sparse path has card coverage at every quality level',async()=>{
 vi.resetModules()
 vi.stubGlobal('location',{search:'?try=grass:c'})
 try{
  const {VERGE_LEVELS}=await import('../src/render/look/verge')
  expect(VERGE_LEVELS.every(t=>t.reachM>0&&t.perM2>0)).toBe(true)
 }finally{vi.unstubAllGlobals();vi.resetModules()}
})

import {particleResponse} from '../src/render/history-weight'
it('increases rejection for spray without changing dry frames',()=>{
 expect(particleResponse(0,0)).toBe(0)
 expect(particleResponse(0,2)).toBeGreaterThan(0)
 expect(particleResponse(.8,4)).toBe(1)
})

import {SkyGrid} from '../src/render/openness'
it('shares a building horizon across partitions with different anchors',()=>{
 const grid=new SkyGrid()
 grid.include([-7,8,0,0,NaN,0],{x:16,y:3,z:0})
 expect(grid.blockage(1,3,0)).toBeCloseTo(1/9)
 expect(grid.blockage(1,11,0)).toBe(0)
 expect(grid.blockage(-9,3,0)).toBe(0)
})

import {guardFacade} from '../src/render/facades'
it('keeps even the last window variant inside the atlas',()=>{
 const codes=Uint8Array.of(254,28,19,2)
 guardFacade(new Int8Array(4),new Uint8Array(4),codes)
 expect([...codes]).toEqual([9,0,19,49])
})

import {selectTrials} from '../src/trials/pack-1'
it('offers the inline gauges on touch while retaining the explicit original layout',()=>{
 expect(selectTrials('',true).phone).toBe('b')
 expect(selectTrials('?try=phone:now',true).phone).toBe('now')
 expect(selectTrials('',false).phone).toBe('now')
})

import {MapMarkers} from '../src/ui/map-markers'
it('drops retired rivals and clears their colour on marker reuse',()=>{
 const cache=new MapMarkers()
 cache.add(1,2,'rival','red')
 cache.add(3,4,'rival','green')
 const first=cache.visible[0]
 cache.reset()
 cache.add(0,0,'police')
 expect(cache.visible[0]).toBe(first)
 expect(cache.visible).toEqual([{lon:0,lat:0,kind:'police'}])
})

import {fitsVelocityPalette} from '../src/render/history-weight'
it('reserves space for previous wheel transforms and the identity bone',()=>{
 expect(fitsVelocityPalette(15,256)).toBe(true)
 expect(fitsVelocityPalette(16,256)).toBe(false)
 expect(fitsVelocityPalette(500,16384)).toBe(false)
})
