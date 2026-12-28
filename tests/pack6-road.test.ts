import {it,expect} from 'vitest'
import {groundSeason} from '../src/render/look/surface-look'
it('shares winter dressing',()=>expect(groundSeason('christmas')).toBe(groundSeason('winter')))
import {expansionStations} from '../src/render/look/bridge-joints'
it('joins the ends of a short deck without seams at intermediate stations',()=>{
 const ends=expansionStations({stationAt:i=>i*4,stationCount:7,stationFrom:()=>0,
 stationStructure:i=>i>=2&&i<5?'bridge':'road'},18)
 expect(ends).toEqual([20,8])
})
import {BridgeJoints} from '../src/render/look/bridge-joints'
it('sends the joints of a bridge again only when they have another place',()=>{
 const joints=new BridgeJoints(),road={stationAt:(i:number)=>i*4,stationCount:7,stationFrom:()=>0,stationStructure:(i:number)=>i>=2&&i<5?'bridge':'road',
  sample:(s:number)=>({x:0,z:s,heading:0})} as never
 joints.update(road,18,{x:0,z:0});const first=joints.version;expect(first).toBeGreaterThan(0);expect([joints.a[1],joints.b[1]]).toEqual([20,8])
 joints.update(road,18.5,{x:0,z:0});expect(joints.version).toBe(first)
 joints.update(road,18.5,{x:0,z:5});expect(joints.version).toBeGreaterThan(first);expect(joints.a[1]).toBe(15)
})
