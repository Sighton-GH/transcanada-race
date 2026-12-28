import {it,expect} from 'vitest'
import {groundSeason} from '../src/render/look/surface-look'
it('shares winter dressing',()=>expect(groundSeason('christmas')).toBe(groundSeason('winter')))
import {expansionStations} from '../src/render/look/bridge-joints'
it('joins the ends of a short deck without seams at intermediate stations',()=>{
 const ends=expansionStations({stationAt:i=>i*4,stationCount:7,stationFrom:()=>0,
 stationStructure:i=>i>=2&&i<5?'bridge':'road'},18)
 expect(ends).toEqual([20,8])
})
