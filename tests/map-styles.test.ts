import {expect,it} from 'vitest'
import {readFileSync} from 'node:fs'
import {climateAt} from '../src/race/regional-weather'
import {regionAt,REGION_CROPS} from '../src/world/land-classes'
import * as land from './fixtures/map8/land'
import * as weather from './fixtures/map8/weather'
it('preserves the original climate and crop tables',()=>{
 expect(REGION_CROPS).toEqual(land.REGION_CROPS)
 for(let s=0;s<950000;s+=279){
 expect(regionAt(s)).toBe(land.regionAt(s))
 expect(climateAt(s,'winter')).toEqual(weather.climateAt(s,'winter'))
 }
})
it('keeps region keys out of the extracted consumers',()=>{
 for(const name of ['world/land-classes','race/regional-weather']){
 const code=readFileSync('src/'+name+'.ts','utf8')
 for(const id of land.REGIONS)expect(code).not.toContain("'"+id+"'")
 }
})
