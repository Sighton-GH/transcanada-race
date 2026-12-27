import {expect,it} from 'vitest';
import {plantedFoot} from '../src/render/people';
import {readFileSync} from 'node:fs';
import manifest from '../tools/legs/highway-1-legs.json';
it('cancels travel during stance',()=>expect(plantedFoot(.4)+.4*1.22).toBeCloseTo(plantedFoot(0)));
it('closes the gait cycle',()=>expect(plantedFoot(1)).toBeCloseTo(plantedFoot(0)));
const script=readFileSync('scripts/people/sites.py','utf8');
for(const leg of manifest.legs)it('packs '+leg.id,()=>expect(script).toContain(leg.routeId));
