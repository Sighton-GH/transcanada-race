import {expect,it} from 'vitest';
import {uphillWater} from '../scripts/map-mesh';
import {LocalFrame} from '../src/world/geodesy';
import {RACE_FRAME_ORIGIN} from '../src/race/legs';

const frame=new LocalFrame(RACE_FRAME_ORIGIN);
// Reconstructed real main-river edge: the game was descending by 4.8 cm
// ellipsoid height, even though the joined race's tangent-frame Y rises.
const a={lat:49.83620782587036,lon:-121.43752903046524,height:79.25894943159074};
const b={lat:49.83620686746113,lon:-121.43663939838454,height:79.21073074452579};
const anchor=frame.toLocal(a);
function sheet(height:number,shore=[1,1,0]){
  const p=frame.toLocal({...b,height}),q={x:p.x-anchor.x,y:p.y-anchor.y,z:p.z-anchor.z},d=Math.hypot(q.x,q.z);
  return {positions:[0,0,0,q.x,q.y,q.z,q.x,q.y,q.z+1],indices:[0,1,2],shore,flow:[q.x/d,q.z/d,0,0,0,0]};
}
it('does not report geodetically downhill or level river water rising in the remote tangent frame',()=>{
  const w=sheet(b.height);expect(w.positions[4]).toBeGreaterThan(.3);
  expect(uphillWater(w,anchor,frame).max).toBe(0);
  expect(uphillWater(sheet(a.height),anchor,frame).max).toBeLessThan(1e-5);
});
it('still detects real uphill flow and excludes the hidden water beyond the bank',()=>{
  expect(uphillWater(sheet(a.height+.7),anchor,frame).max).toBeCloseTo(.7,5);
  expect(uphillWater(sheet(a.height+.7,[1,65,0]),anchor,frame).max).toBe(0);
});
