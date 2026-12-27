import {it,expect} from 'vitest';
import {ditch,budget} from '../src/world/close-ground';
it('grades both banks to a flat invert',()=>{
  expect(ditch(3)).toBe(ditch(3.6));
  expect(ditch(3)).toBeLessThan(ditch(1));
  expect(ditch(6)).toBe(0);
});
it('orders all six budgets',()=>{for(const a of Object.values(budget))expect(a).toEqual([...a].sort((x,y)=>x-y));});
