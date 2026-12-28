import {expect,it} from 'vitest'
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


import {fitsVelocityPalette} from '../src/render/history-weight'
it('reserves space for previous wheel transforms and the identity bone',()=>{
 expect(fitsVelocityPalette(15,256)).toBe(true)
 expect(fitsVelocityPalette(16,256)).toBe(false)
 expect(fitsVelocityPalette(500,16384)).toBe(false)
})
