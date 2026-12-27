import {expect,it} from 'vitest';
import {sweptLane} from '../src/ai/haul';
import type {WorldRoute} from '../src/world/route';
import type {VehicleDefinition,VehicleState} from '../src/vehicles/types';
const def={id:'traffic-btrain',lengthM:25,widthM:2.5,wheelbaseM:6} as VehicleDefinition;
const road={length:100,sample:(s:number)=>({x:0,z:s,heading:0})} as WorldRoute;
it('slows and steers away from a trailing unit crossing the left limit',()=>{
 const state={heading:0,position:{x:2,z:50,y:0},steeringAngleRad:0,hitches:[0,0,0,0,.24,0]} as VehicleState;
 const result=sweptLane(road,50,1,def,state,2,[1.5,2.5]);
 expect(result.outside).toBeGreaterThan(1);
 expect(result.aim).toBeGreaterThan(2);
});
