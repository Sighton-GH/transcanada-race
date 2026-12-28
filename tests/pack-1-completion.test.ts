import {expect,it} from 'vitest'

import {recoverFacadeNormals} from '../src/render/facades'
it('recovers a vertical wall instead of substituting roof lighting',()=>{
 const normals=new Int8Array(12)
 recoverFacadeNormals({normals,positions:Float32Array.of(0,0,0,1,0,0,1,1,0),indices:Uint32Array.of(0,1,2)})
 expect(normals[2]).toBe(-127)
 expect(normals[10]).toBe(-127)
})


import {wrapDrop} from '../src/render/drop-motion'
it('preserves weather coordinates across a 1024 metre origin wrap',()=>{
 for(const span of [8,16,32,64])expect(wrapDrop(-1025.25,span)).toBeCloseTo(wrapDrop(-1.25,span))
})


import {SkyGrid} from '../src/render/openness'
it('fills the sky grid inside a large roof away from all vertices',()=>{
 const grid=new SkyGrid()
 grid.surface([0,10,0,96,10,0,0,10,96],[0,1,2],{x:0,y:0,z:0})
 expect(grid.blockage(28,0,28)).toBe(1)
 expect(grid.blockage(28,10,28)).toBe(0)
})
