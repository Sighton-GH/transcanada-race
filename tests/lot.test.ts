import {expect,it} from 'vitest';
import {isPavedLot} from '../src/app/tile-land';
it('extends a store terrace',()=>expect(isPavedLot({use:'retail'})).toBe(true));
it('retains rural banks',()=>expect(isPavedLot({land:'farmland'})).toBe(false));
