import {it,expect} from 'vitest'
import {selection} from '../scripts/map-maker/stages.ts'
it('selects ordered stages',()=>{
 expect(selection(['--only','horizon'])).toEqual(['horizon'])
 expect(selection(['--from','leg','--to','audit'])).toEqual(['leg','audit'])
 expect(()=>selection(['--from','audit','--to','ground'])).toThrow()
})
