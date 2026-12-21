// @vitest-environment happy-dom
import {it,expect} from 'vitest';
import {tap} from './support/steering-harness';
import {getVehicleDefinition} from '../src/vehicles';

it('G06/G08 keeps short corrections precise and sustained turns responsive at maximum speed',async()=>{
  Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[]});
  for(const id of ['atlas-v16','northstar-rs']){
    const car=getVehicleDefinition(id);
    for(const speed of [car.stockTopSpeedMps,car.boostedEnvelopeMps]){
      const short=await tap(id,speed*3.6,.2),held=await tap(id,speed*3.6,1);
      expect(short.headingDeg).toBeGreaterThan(.12);
      expect(short.headingDeg).toBeLessThan(.7);
      expect(held.peakYawDegS).toBeGreaterThan(3);
      // A held key asks for the front tyres' peak grip; the stability assist keeps the slip small.
      expect(held.peakBetaDeg).toBeLessThan(8);
    }
  }
});
