import {expect,it} from 'vitest';
import {backUpInput,routeFollowingControl} from '../src/ai/physical-agents';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';
// G11: a driver who came to a stop close behind something half in the lane gets out past it.
const route={length:9000,twoWayAt:()=>false,dividedShare:()=>1,sample:(z:number)=>({x:0,y:0,z,heading:0,grade:0,width:15.6})} as never;
const at=(x:number,speedMps=0)=>{const v=createVehicleState('traffic-sedan');Object.assign(v.position,{x,y:.5,z:1000});v.heading=0;v.speedMps=speedMps;return v;};
const wreck=(gapM:number,laneOffsetM:number)=>({id:'traffic-2',progressM:1000+gapM+getVehicleDefinition('traffic-sedan').lengthM,laneOffsetM,direction:1 as const,speedMps:0,lengthM:getVehicleDefinition('traffic-sedan').lengthM,widthM:1.9});
const follow=(gapM:number,laneOffsetM:number,x=7.2)=>routeFollowingControl(at(x),route,{progressM:1000,laneOffsetM,targetSpeedMps:15,endM:9000,laneLimitsM:[2,10.8],obstacles:[wreck(gapM,9)]} as never);
it('creeps out with the wheel hard over once it goes for the open lane, and waits while it wants to go straight on',()=>{
 const out=follow(3,3.5);expect(out.targetSpeedMps).toBeGreaterThan(.8);expect(out.targetSpeedMps).toBeLessThan(1.6);expect(out.input.steer).toBeLessThan(-.7);
 expect(follow(3,7.2).targetSpeedMps).toBe(0);expect(follow(.5,3.5).targetSpeedMps).toBe(0);
});
it('backs up with the wheel the other way, so that the nose swings to the open lane',()=>{
 const back=backUpInput(route,at(6),1000,3.5,995,true);expect(back.reverse).toBe(true);expect(back.throttle).toBeGreaterThan(0);expect(back.steer).toBeGreaterThan(.8);
 expect(backUpInput(route,at(6),1000,9,995,true).steer).toBeLessThan(-.7);
 // The police, who back up beside a car they stopped, keep straight.
 expect(Math.abs(backUpInput(route,at(6),1000,3.5,995).steer!)).toBeLessThan(.4);
});
