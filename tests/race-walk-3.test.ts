import {it} from 'vitest'
import {walkRace} from './support/race-walk'

it('G02 G03 inspects render inputs across the joined race, part 3 of 4',()=>walkRace(2,4),1800000)
