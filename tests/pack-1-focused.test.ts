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

