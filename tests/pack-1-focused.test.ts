import {it,expect} from 'vitest'
import {fallShare} from '../src/render/weather'
it('overwrites both fall factors in caller storage',()=>{
 const scratch=fallShare(true,90)
 expect(fallShare(false,0,scratch)).toBe(scratch)
 expect(scratch).toEqual({count:1,strength:1})
})

import {absentLayout} from '../src/render/prepare-passes'
it('seeds the packed card layout separately from paint and signs',()=>{
 expect(absentLayout('land-cards')).toBe('cards')
 expect(absentLayout('carriageway-white-lines')).toBe('paint')
 expect(absentLayout('road-sign-faces-0')).toBe('paint')
})

import {SkyGrid} from '../src/render/openness'
it('borrows adjacent roof cells only during the current bake',()=>{
 const left=new SkyGrid(),right=new SkyGrid()
 right.include([9,10,0],{x:0,y:0,z:0})
 left.join(right)
 expect(left.smoothBlockage(7,0,4)).toBeGreaterThan(0)
 left.detach()
 expect(left.smoothBlockage(7,0,4)).toBe(0)
})

import {guardFacade} from '../src/render/facades'
it('normalizes truncated normals without changing the spare component',()=>{
 const n=Int8Array.of(3,4,0,11)
 guardFacade(n,new Uint8Array(4))
 expect(Array.from(n)).toEqual([76,102,0,11])
})
import {BundleGroups} from '../src/render/grouped-bundles'
import type {Mesh} from '@babylonjs/core/Meshes/mesh'
it('retains alternate pass variants until explicit invalidation',()=>{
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

import {encodeArt} from '../src/render/texture-worker'
it('does not start work for an aborted texture',async()=>{
 const controller=new AbortController()
 controller.abort()
 expect(await encodeArt('/art/trees/unused.png',false,controller.signal)).toBeNull()
})
