import {it,expect} from 'vitest';
import {consumedEnergyMj} from '../src/vehicles/energy';
it('aggregates hybrid fuel/electric consumption in a common energy unit',()=>{
 expect(consumedEnergyMj({fuelUsedL:1,energyUsedKwh:1})).toBeCloseTo(37.8);
 expect(consumedEnergyMj({fuelUsedL:0,energyUsedKwh:10})).toBe(36);
 expect(()=>consumedEnergyMj({fuelUsedL:-1,energyUsedKwh:0})).toThrow();
});
