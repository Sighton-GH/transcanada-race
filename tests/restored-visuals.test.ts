import {expect,it} from 'vitest';
import {createCampaign} from '../src/race/campaign';
import {createWorldActors} from '../src/ai/world-actors';
import type {WorldGroundActor} from '../src/ai/world-actors';
import {createVehicleState,VEHICLES} from '../src/vehicles';
import {selectRestoredVisuals} from '../src/render/restored-visuals';

it('bounds restored visuals across traffic and rivals without altering the saved roster',()=>{
 const carId=VEHICLES[0]!.id,campaign=createCampaign({carId,startUtcMs:0}),position={x:10,y:20,z:30};
 const [queued,near,servicing,outOfRange,behind]=campaign.rivals;
 queued!.vehicle.position={...position};
 for(const rival of [near!,outOfRange!,behind!])rival.status='racing';
 servicing!.status='servicing';
 near!.vehicle.position={...position,x:15};
 servicing!.vehicle.position={...position,z:35};
 outOfRange!.vehicle.position={...position,z:131};
 behind!.progressM=451;
 behind!.vehicle.position={...position};
 campaign.worldActors=createWorldActors(1,0);
 const traffic=(id:string,x:number,active=true):WorldGroundActor=>({id,active,vehicle:createVehicleState(carId,{...position,x})} as WorldGroundActor);
 campaign.worldActors.ground=[traffic('traffic-far',90),traffic('traffic-near',11),traffic('traffic-inactive',10,false)];
 const before=structuredClone(campaign);
 expect([...selectRestoredVisuals(campaign,position,{promotionRadiusM:100,maxActors:3})]).toEqual(['traffic-near',servicing!.id,near!.id]);
 expect([...selectRestoredVisuals(campaign,position,{promotionRadiusM:100,maxActors:4})]).toEqual(['traffic-near',servicing!.id,near!.id,'traffic-far']);
 expect(campaign).toEqual(before);
});
