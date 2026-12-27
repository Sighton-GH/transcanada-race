import {expect,it} from 'vitest';
import {containSpeed,localRole} from '../src/ai/police-driving';
it('does not pace on a bike',()=>expect(localRole({id:'bike',rider:true,gapM:-10},[],true).role).toBe('hold'));
it('keeps tail behind a stopped player',()=>expect(containSpeed('tail',6,0,5,35)).toBe(0));
it('breaks ties by id',()=>expect(localRole({id:'b',gapM:20},[{id:'a',gapM:20}],false).role).toBe('wing'));
import {reinforcement,stripMask} from '../src/ai/roadblock';
it('leaves adjacent lane clear',()=>{expect(stripMask(3.6,1.8)).toBe(0);expect(stripMask(1,1.8)).toBe(1);expect(stripMask(0,1.8)).toBe(3)});
it('holds heavy units for high heat',()=>{expect(reinforcement(74)).toBeUndefined();expect(reinforcement(96)).toBe('police-armoured')});
import {responseLane,crossStrip} from '../src/ai/roadblock';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';
it('keeps one lane unassigned even with extra responders',()=>{
 for(let count=2;count<6;count++)for(let rank=0;rank<8;rank++)expect(responseLane(rank,count)).toBeLessThan(count-1);
});
it('punctures grounded front wheels before the rear',()=>{
 const def=getVehicleDefinition('atlas-v16'),v=createVehicleState(def);
 v.heading=0;v.wheels.frontLeft.grounded=true;
 crossStrip({station:0,offset:0,x:v.position.x,y:v.position.y,z:v.position.z+def.wheelbaseM*(1-def.frontWeightFraction),heading:0,expires:100},v,1/120);
 expect(v.damage.wheels.frontLeft).toBe(1);expect(v.damage.wheels.rearLeft).toBe(0);
});
