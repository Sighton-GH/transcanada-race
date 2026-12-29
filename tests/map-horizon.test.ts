import {expect,it} from 'vitest'
import {forward,pack} from '../scripts/map-maker/horizon.ts'
import {gunzipSync} from 'node:zlib'
it('places the map centre at zero',()=>expect(forward(0,0,{lat:0,lon:0})).toEqual([0,0]))
it('predicts a flat mountain tile',()=>{
 const b=gunzipSync(pack(new Int32Array(257**2).fill(7),new Uint8Array(257**2)))
 expect(b[0]).toBe(14);expect(b.subarray(1).every(x=>!x)).toBe(true)
})
