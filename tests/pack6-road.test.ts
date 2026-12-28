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
