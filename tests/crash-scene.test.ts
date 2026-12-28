import {expect,it} from 'vitest';
import {arrivalDelay,responseSpeed} from '../src/ai/incident';
it('sends patrol first',()=>expect(arrivalDelay(0,.3)).toBeLessThan(arrivalDelay(1,.3)));
import {PULL_OVER,pullsOver,sceneOver,validWork,NOBODY_CAME_S} from '../src/ai/incident';
it('stops the crews at the scene and keeps them there for their work, longer after a bad crash',()=>{
 expect(responseSpeed(1)).toBe(0);expect(responseSpeed(100)).toBeGreaterThan(20);
 const scene={time:0,station:0,sent:1,next:0,worked:25};
 expect(sceneOver(scene,60,.02)).toBe(true);expect(sceneOver(scene,60,.6)).toBe(false);
 expect(sceneOver({...scene,worked:undefined},60,.02)).toBe(false);expect(sceneOver({...scene,worked:undefined},NOBODY_CAME_S+1,.6)).toBe(true);
});
it('has a car that still drives roll on to the shoulder, and a wreck stay where it is',()=>{
 expect(pullsOver(1,.1,-1)).toBe(true);expect(pullsOver(1,.1,.1)).toBe(false);expect(pullsOver(1,.9,-1)).toBe(false);expect(pullsOver(PULL_OVER.seconds+1,.1,-1)).toBe(false);
 expect(validWork(undefined)).toBe(true);expect(validWork(-1)).toBe(false);expect(validWork('3')).toBe(false);
});
import {driverSight} from '../src/ai/physical-agents';
it('shortens the sight line in fog',()=>expect(driverSight('fog',1,1)).toBeLessThan(driverSight('rain',1,1)));
import {responders} from '../src/ai/incident';
import {getVehicleDefinition} from '../src/vehicles';
it('reserves fire service for serious damage',()=>{
 expect(arrivalDelay(2,.1)).toBe(Infinity);
 expect(arrivalDelay(2,.4)).toBeLessThan(arrivalDelay(3,.4));
});
it('loads aid without assigning police powers',()=>{
 for(const model of responders.slice(1))expect(getVehicleDefinition(model).emergencyRole).toBeUndefined();
});
import {cableForce} from '../src/ai/incident';
it('limits cable tension and releases slack',()=>{
 expect(cableForce(5,7,0,1000)).toBe(0);
 expect(cableForce(20,7,0,22000)).toBe(65000);
});
