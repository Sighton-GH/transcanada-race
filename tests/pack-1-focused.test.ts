import {it,expect} from 'vitest'
import {fallShare} from '../src/render/weather'
it('overwrites both fall factors in caller storage',()=>{
 const scratch=fallShare(true,90)
 expect(fallShare(false,0,scratch)).toBe(scratch)
 expect(scratch).toEqual({count:1,strength:1})
})
