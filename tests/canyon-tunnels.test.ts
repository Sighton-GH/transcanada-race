import { readFileSync } from 'node:fs';
import { expect,it } from 'vitest';
// @ts-expect-error Offline compiler.
import { compile,output } from '../scripts/canyon-tunnels.mjs';
import { portals } from '../src/world/generated/canyon-tunnels';
import { tunnelSpans } from '../src/world/tunnel-lining';
import { raceWorld } from './support/ground-tiles';

it('puts the seven Fraser Canyon portal pairs on the nearest road stations',async()=>{
  expect(readFileSync(output,'utf8')).toBe(compile());
  const route=(await raceWorld()).sections[1]!.world.route;
  expect(tunnelSpans(route)).toEqual(portals.map(p=>[p.from,p.to]));
  expect(portals).toHaveLength(7);
  const china=portals.find(p=>p.name==='CHINA BAR TUN')!;
  expect(Math.abs(china.to-china.from-china.length)).toBeLessThan(12);
});
