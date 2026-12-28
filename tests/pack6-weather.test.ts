import {it,expect} from 'vitest'
import {airSeason,wakeScale} from '../src/render/weather'
it('increases truck spray',()=>expect(wakeScale(1)).toBeGreaterThan(wakeScale(.69)))
it('reserves insects for dark summers',()=>{expect(airSeason('winter',1)).toBe(0);expect(airSeason('summer',1)).toBe(2)})
