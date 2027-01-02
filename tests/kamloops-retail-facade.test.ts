import { expect, it } from 'vitest';
import { facadeSteps } from '../src/world/building-shapes';
import type { PlacedBuilding } from '../src/world/roadside-buildings';
import { facadeTriangles } from '../scripts/map-mesh';
import { fightingFaces } from './support/fighting-faces';
import captured from './fixtures/kamloops-retail-facades.json';

// Existing generated placement on the peer integration, not hand-drawn geometry.
// Source OSM ways 125570344 and 136256021, City of Kamloops, ODbL.
const data = captured as unknown as Array<{b: PlacedBuilding; anchor: {x:number;y:number;z:number}}>;
it.each(data)('draws a recessed-corner retail building without overlapping fascia: $b.id', ({b,anchor})=>{
  const draw = facadeSteps([b],anchor);let next=draw.next();while(!next.done)next=draw.next();
  const faces=[...facadeTriangles({facades:next.value})];
  // Do not make the diagnostic pass by deleting the modelled shop fascia.
  // Before repair the captured top areas were 113.96 and 68.47 m².
  const floor = b.floorY! - anchor.y, tall = b.topY - anchor.y - floor, ground = tall > 7 ? 3.6 : Math.min(3.6, tall - .9);
  let area = 0;
  for (const face of faces) {
    const [a, c, e] = face.corners;
    if ([floor + ground + .3, floor + ground + 1.35].some(y => [a, c, e].every(p => Math.abs(p![1] - y) < .001)))
      area += Math.abs((c![0] - a![0]) * (e![2] - a![2]) - (c![2] - a![2]) * (e![0] - a![0])) / 2;
  }
  expect(area).toBeGreaterThan((b.id === 'w125570344' ? 113.96 : 68.47) * .97);
  expect(faces.length).toBeGreaterThan(b.id === 'w125570344' ? 275 : 230);
  const hits=fightingFaces(faces,{nearM:.002,leastM2:.1,cellM:6});
  expect(hits).toEqual([]);
});
