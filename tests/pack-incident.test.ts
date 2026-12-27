import {expect,it} from 'vitest';
import {arrivalDelay,responseSpeed} from '../src/ai/incident';
it('sends patrol first',()=>expect(arrivalDelay(0,.3)).toBeLessThan(arrivalDelay(1,.3)));
it('releases the scene',()=>{expect(responseSpeed(1,90)).toBe(0);expect(responseSpeed(1,110)).toBeGreaterThan(0)});
import {driverSight} from '../src/ai/physical-agents';
it('shortens the sight line in fog',()=>expect(driverSight('fog',1,1)).toBeLessThan(driverSight('rain',1,1)));
