import { getVehicleDefinition } from './definitions';
import type { ServiceState, VehicleEnvironment, VehicleState } from './types';

export function createServiceState(): ServiceState {
  return { phase: 'idle', mode: 'mobile', resource: 'fuel', phaseTimeS: 0,
    deliveredL: 0, deliveredKwh: 0, cooldownS: 0, reason: '' };
}
/** Abstract fictional energy transfer only. These parameters are game rules, not operating procedures. */
export function requestService(state: VehicleState, mode: 'mobile' | 'stationary' = 'mobile', resource?: 'fuel' | 'electric'): boolean {
  const def = getVehicleDefinition(state.definitionId);
  const kind = resource ?? (def.propulsion === 'electric' ? 'electric' : 'fuel');
  if (state.destroyed || state.service.cooldownS > 0 || ['requested', 'approaching', 'connecting', 'transferring'].includes(state.service.phase)) return false;
  if (kind === 'electric' && def.batteryCapacityKwh <= 0 || kind === 'fuel' && def.fuelCapacityL <= 0) return false;
  if (kind === 'fuel' && state.fuelL >= def.fuelCapacityL - 0.001 || kind === 'electric' && state.batteryKwh >= def.batteryCapacityKwh - 0.001) return false;
  state.service = { phase: 'requested', mode, resource: kind, phaseTimeS: 0, deliveredL: 0, deliveredKwh: 0, cooldownS: 0, reason: '' };
  state.cruiseActive = false;
  return true;
}
export function cancelService(state: VehicleState, reason = 'Cancelled by driver'): void {
  if (['idle', 'cancelled', 'complete'].includes(state.service.phase)) return;
  state.service.phase = 'cancelled';
  state.service.phaseTimeS = 0;
  state.service.cooldownS = 5;
  state.service.reason = reason;
}
export function stepService(state: VehicleState, environment: VehicleEnvironment, dt: number): void {
  const service = state.service;
  service.cooldownS = Math.max(0, service.cooldownS - dt);
  if (['idle', 'cancelled', 'complete'].includes(service.phase)) return;
  service.phaseTimeS += dt;
  if (state.destroyed) { cancelService(state, 'Vehicle cannot receive service'); return; }
  const partner = environment.service;
  if (service.phase === 'requested') { service.phase = 'approaching'; service.phaseTimeS = 0; }
  if (service.phase === 'approaching') {
    if (service.phaseTimeS > 90) { cancelService(state, 'Support unavailable. Stop at a service station or restore your checkpoint.'); return; }
    if (!partner?.partnerPresent) return;
    if (partner.resource !== service.resource) { cancelService(state, 'Incompatible energy service'); return; }
    if (service.mode === 'stationary' && (!partner.atStation || Math.abs(state.speedMps) > 0.5)) return;
    if (partner.distanceM > 8 || Math.abs(partner.relativeSpeedMps) > 2) return;
    service.phase = 'connecting'; service.phaseTimeS = 0;
  }
  if (service.phase === 'connecting' || service.phase === 'transferring') {
    if (!partner?.partnerPresent || partner.resource !== service.resource || partner.distanceM > 10 || Math.abs(partner.relativeSpeedMps) > 3 || (service.mode === 'stationary' && (!partner.atStation || Math.abs(state.speedMps) > 0.5))) {
      cancelService(state, 'Fictional service link interrupted'); return;
    }
    if (service.phase === 'connecting' && service.phaseTimeS >= 2) { service.phase = 'transferring'; service.phaseTimeS = 0; }
    if (service.phase !== 'transferring') return;
    const def = getVehicleDefinition(state.definitionId);
    if (service.resource === 'fuel') {
      const amount = Math.min(def.fuelCapacityL - state.fuelL, dt * (service.mode === 'mobile' ? 1.6 : 3.2));
      state.fuelL += amount; service.deliveredL += amount;
      if (state.fuelL >= def.fuelCapacityL - 0.001) finish(state);
    } else {
      const amount = Math.min(def.batteryCapacityKwh - state.batteryKwh, dt * (service.mode === 'mobile' ? 1.2 : 2.4));
      state.batteryKwh += amount; service.deliveredKwh += amount;
      if (state.batteryKwh >= def.batteryCapacityKwh - 0.001) finish(state);
    }
  }
}
function finish(state: VehicleState): void {
  state.service.phase = 'complete'; state.service.phaseTimeS = 0;
  state.service.cooldownS = 20; state.service.reason = 'Energy replenished';
}
