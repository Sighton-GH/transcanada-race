import {it} from 'vitest'
import {walkRace} from './support/race-walk'

it('G02 G03 inspects render inputs across the joined race, part 4 of 4',()=>walkRace(3,4),1800000)
