import {it,expect} from 'vitest';
import {summitArches} from '../src/world/land-notices';
import {SITES} from '../src/world/land-sites';
it('retains a minor opening',()=>expect(summitArches[1][2]).toBeLessThan(summitArches[0][2]));
it('has a finite apron at every stop',()=>{for(const s of SITES){expect(s.ring.length).toBeGreaterThan(2);expect(s.ring.flat().every(Number.isFinite)).toBe(true);}});
