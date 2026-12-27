import { expect, it } from 'vitest';
import { VEHICLES, createVehicleState, stepVehicle, WHEEL_IDS } from '../src/vehicles';

it('keeps spring support but pulls toward the better braking surface',()=>{
 const def=VEHICLES[0]!,s=createVehicleState(def);s.speedMps=25;
 const wheelContacts=Object.fromEntries(WHEEL_IDS.map(id=>[id,{grounded:true,compressionM:.07,compressionVelocityMps:0,gripScale:id==='frontLeft'?.55:1}]));
 const [left,right]=stepVehicle(s,{throttle:0,brake:1,steer:0},{wheelContacts,integrateMotion:false}).wheelForces;
 expect(left!.forceLocalN.y).toBeCloseTo(right!.forceLocalN.y);
 expect(left!.forceLocalN.z).toBeCloseTo(right!.forceLocalN.z*.55);
 expect(right!.forceLocalN.z).toBeLessThan(0);
});
