import { expect,it } from 'vitest';
import { advanceVehicle,createVehicleState,stepVehicle,VEHICLES,getVehicleDefinition,requestService,WHEEL_IDS } from '../src/vehicles';
import type {VehicleEnvironment,VehicleInput} from '../src/vehicles/types';
it('state-only fixed ticks are exactly the same state as telemetry-producing ticks, for every player car',()=>{
 for(const def of VEHICLES){
  const a=createVehicleState(def.id),b=structuredClone(a);
  for(let i=0;i<480;i++){
   // Cover full power/boost, braking, steering, reversing, slick pavement and a standing service request.
   if(i===180){for(const v of [a,b]){v.damage.powertrain=.3;v.damage.suspension=.2;v.damage.wheels.frontLeft=.3;}}
   if(i===360){for(const v of [a,b]){v.speedMps=0;v.lateralSpeedMps=0;requestService(v,'stationary');}}
   const inputs:VehicleInput[]=[{throttle:1,brake:0,steer:.1,nitro:true},{throttle:0,brake:.8,steer:-.3},{throttle:.6,brake:0,steer:0,reverse:true},{throttle:0,brake:1,steer:0}];
   const input=inputs[Math.floor(i/120)]!;
   const environment:VehicleEnvironment={grip:i<240?1:.4,gradeRad:i<120?.08:0,ambientTemperatureC:i<240?30:-7,rough:i%2===0, ...(i>=360&&{service:{partnerPresent:true,resource:getVehicleDefinition(def.id).propulsion==='electric'?'electric':'fuel',relativeSpeedMps:0,distanceM:0,atStation:true}})};
   const measured=stepVehicle(a,input,environment);
   expect(measured.wheelForces.map(w=>w.id)).toEqual(WHEEL_IDS);
   advanceVehicle(b,input,environment);
   if(i%60===59)expect(b,`${def.id} tick ${i+1}`).toEqual(a);
  }
  expect(b,def.id).toEqual(a);
 }
});
it('state-only simulation preserves the same rejection of invalid timesteps',()=>{
 const state=createVehicleState(VEHICLES[0]!.id);
 expect(()=>advanceVehicle(state,{throttle:0,brake:0,steer:0},{},1)).toThrow(/step/);
});
