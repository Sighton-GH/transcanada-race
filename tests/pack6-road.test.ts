import {it,expect} from 'vitest'
import {groundSeason} from '../src/render/look/surface-look'
import {selectTrials} from '../src/trials/pack-6'
it('shares winter dressing',()=>expect(groundSeason('christmas')).toBe(groundSeason('winter')))
it('keeps old pavement selectable',()=>expect(selectTrials('?try=road:a,road:now').road).toBe('now'))
import {TrackFilm} from '../src/render/look/surface-look'
it('resets film across replay cuts',()=>{
 const film=new TrackFilm();film.step(20,0,1,30)
 expect(film.step(21,0,1,30)).toBeLessThan(1)
 expect(film.step(2,0,.73,30)).toBe(.73)
})
import {expansionStations} from '../src/render/look/bridge-joints'
it('joins the ends of a short deck without seams at intermediate stations',()=>{
 const ends=expansionStations({stationAt:i=>i*4,stationCount:7,stationFrom:()=>0,
 stationStructure:i=>i>=2&&i<5?'bridge':'road'},18)
 expect(ends).toEqual([20,8])
})
import {TyreTrail} from '../src/render/look/tyre-trail'
it('reprojects recent tracks and clears them on seek',()=>{
 const trail=new TyreTrail(),data=new Float32Array(96)
 trail.record(10,20,0,1.6,0,true);trail.record(13,20,.1,1.6,0,true)
 trail.pack(data,0,9,18)
 expect([...data.slice(0,5)]).toEqual([1,2,1,0,3])
 trail.record(13,20,0,1.6,0,true);trail.pack(data,0,0,0)
 expect(data[6]).toBe(0)
})
