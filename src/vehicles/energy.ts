import type {VehicleState} from './types';
/** Gross propulsion energy consumed. Petrol lower heating value: model constant34.2 MJ/L; electricity3.6 MJ/kWh. */
export function consumedEnergyMj(state:Pick<VehicleState,'fuelUsedL'|'energyUsedKwh'>):number{
 if(!Number.isFinite(state.fuelUsedL)||state.fuelUsedL<0||!Number.isFinite(state.energyUsedKwh)||state.energyUsedKwh<0)throw new Error('Invalid consumed energy counters');
 return state.fuelUsedL*34.2+state.energyUsedKwh*3.6;
}
