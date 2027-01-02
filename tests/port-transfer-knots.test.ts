import {expect,it} from 'vitest';
import {sourceLaneTransferStations} from '../src/world/lane-survey';
import {HOPE_ROUTE_ID} from '../src/world/highway-lanes';
import type {RouteCoordinate} from '../src/world/route';

it('adds precise width knots without moving original eased stations or source transitions',()=>{
 const points:RouteCoordinate[]=[0,48330,48340,48380,51000].map((chainage,i)=>({chainage,width:16.2,lat:49.2+i*.001,lon:-122.8+i*.001,height:40+i*2,sourceId:'way-'+i}));
 const before=structuredClone(points),out=sourceLaneTransferStations(HOPE_ROUTE_ID,points);
 expect(points).toEqual(before);
 expect(out.length).toBeGreaterThan(points.length);
 for(const p of before){
  const sample=out.find(q=>q.chainage===p.chainage)!;
  expect({...sample,width:p.width}).toEqual(p);
 }
 const apex=out.find(p=>p.chainage===48334.11)!;
 expect(apex.sourceId).toBe('way-1');
 expect(apex.lat).toBeCloseTo(before[1]!.lat+(before[2]!.lat-before[1]!.lat)*.411,10);
 expect(apex.height).toBeCloseTo(42+2*.411,8);
 expect(apex.width).toBeCloseTo(19.8,8);
 expect(out.find(p=>p.chainage===48372.99)!.width).toBeCloseTo(16.2,8);
 expect(sourceLaneTransferStations(HOPE_ROUTE_ID,out)).toEqual(out);
 expect(sourceLaneTransferStations('unmapped-scenario',points)).toBe(points);
});
