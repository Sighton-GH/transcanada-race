import {expect,it} from 'vitest'

import {rehearsalOrder} from '../src/render/level-preparation'
it('warms neighbours first within device limits',()=>{
 const profiles=[2048,4096,1024,512,512,0].map(shadows=>({shadows}))
 expect(rehearsalOrder(3,1,profiles,2048)).toEqual([4,2,5])
})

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

import {absentLayout} from '../src/render/prepare-passes'
it('seeds late layouts even when the first road has no buildings or wires',()=>{
 expect(absentLayout('building-facades-minimum-lit-diffuse')).toBe('facade')
 expect(absentLayout('land-wires')).toBe('things')
 expect(absentLayout('hill-forest')).toBe('forest')
 expect(absentLayout('coastal-earth-minimum-lit-diffuse')).toBe('ground')
 expect(absentLayout('unrelated')).toBeNull()
})

import {SkyGrid} from '../src/render/openness'
it('fills the sky grid inside a large roof away from all vertices',()=>{
 const grid=new SkyGrid()
 grid.surface([0,10,0,96,10,0,0,10,96],[0,1,2],{x:0,y:0,z:0})
 expect(grid.blockage(28,0,28)).toBe(1)
 expect(grid.blockage(28,10,28)).toBe(0)
})

import {uploadChunks} from '../src/render/upload-chunks'
it('preserves winding and land coordinates across an upload split',()=>{
 const chunks=uploadChunks({key:'test',positions:[0,0,0,1,0,0,0,0,1,1,0,1],
  indices:[0,1,2,2,1,3],normals:[],uvs:[],colors:[],sourceVertices:[5,6,7,8],
  land:Float32Array.of(0,0,1,1,0,1,0,1,1,1,1,1)},3)
 expect(chunks.map(c=>c.sourceVertices)).toEqual([[5,6,7],[7,6,8]])
 expect(Array.from(chunks[1].land!)).toEqual([0,1,1,1,0,1,1,1,1])
})
