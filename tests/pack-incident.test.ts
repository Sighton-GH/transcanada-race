import {expect,it} from 'vitest';
import {arrivalDelay,responseSpeed} from '../src/ai/incident';
it('sends patrol first',()=>expect(arrivalDelay(0,.3)).toBeLessThan(arrivalDelay(1,.3)));
it('releases the scene',()=>{expect(responseSpeed(1,90)).toBe(0);expect(responseSpeed(1,110)).toBeGreaterThan(0)});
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
