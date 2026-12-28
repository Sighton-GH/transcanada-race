import {it,expect} from 'vitest'
import {billow} from '../src/render/look/cloud-cache'
it('anchors mass to the same position',()=>expect(billow(2,4,.4)).toBe(billow(2,4,.4)))
it('breaks vertical symmetry',()=>expect(billow(2,4,.2)).not.toBe(billow(2,4,.9)))
it('keeps nearby samples continuous',()=>expect(Math.abs(billow(1,1,.5)-billow(1.001,1,.5))).toBeLessThan(.01))
import {deckHeight} from '../src/render/look/cloud-field'
it('projects lower decks in winter rain',()=>expect(deckHeight(1,true)).toBeLessThan(deckHeight(0,false)))
import {deckThickness} from '../src/render/look/cloud-cache'
it('thins winter layers and raises storm tops',()=>{
 expect(deckThickness('winter',1)).toBeLessThan(deckThickness('summer',0))
 expect(deckThickness('summer',1)).toBeGreaterThan(deckThickness('summer',0))
})
