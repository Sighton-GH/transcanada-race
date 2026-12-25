/**
 * How the player left each car in the garage (G27.03): paint, wheels, stripe and tuning, kept per car in this browser,
 * so looking at another car or reloading the page does not put the last one back to stock.
 */
import { createVehicleState, getVehicleDefinition, sanitizeTuning, VEHICLES, type VehicleState } from '../vehicles';

type Setup = Pick<VehicleState, 'tuning' | 'cosmetics'>;
export const GARAGE_KEY = 'transcanada-race-garage-v1';

/** A stored setup with anything missing or out of range put back to this car's own stock. */
function readSetup(id: string, value: unknown): Setup {
  const stock = createVehicleState(getVehicleDefinition(id)), item = (value && typeof value === 'object' ? value : {}) as { tuning?: unknown; cosmetics?: unknown };
  const tuning = item.tuning && typeof item.tuning === 'object' ? sanitizeTuning(item.tuning) : { ...stock.tuning };
  const look = (item.cosmetics && typeof item.cosmetics === 'object' ? item.cosmetics : {}) as Partial<VehicleState['cosmetics']>, colour = (text: unknown, other: string) => typeof text === 'string' && /^#[0-9a-fA-F]{6}$/.test(text) ? text : other;
  return { tuning, cosmetics: { ...stock.cosmetics, paint: colour(look.paint, stock.cosmetics.paint), wheelColor: colour(look.wheelColor, stock.cosmetics.wheelColor),
    metallic: typeof look.metallic === 'number' && look.metallic >= 0 && look.metallic <= 1 ? look.metallic : stock.cosmetics.metallic, stripe: look.stripe === true } };
}

export class GarageSetups {
  private readonly setups = new Map<string, Setup>();
  constructor() {
    try {
      const stored = JSON.parse(localStorage.getItem(GARAGE_KEY) ?? '{}') as Record<string, unknown> | null;
      for (const def of VEHICLES) if (stored && Object.hasOwn(stored, def.id)) this.setups.set(def.id, readSetup(def.id, stored[def.id]));
    } catch { /* No storage, or not ours: every car starts stock. */ }
  }
  /** Keeps the car as it is now. Without browser storage it lasts as long as the page. */
  keep(vehicle: Readonly<VehicleState>): void {
    this.setups.set(vehicle.definitionId, readSetup(vehicle.definitionId, structuredClone({ tuning: vehicle.tuning, cosmetics: vehicle.cosmetics })));
    try { localStorage.setItem(GARAGE_KEY, JSON.stringify(Object.fromEntries(this.setups))); } catch { /* Kept for this page only. */ }
  }
  /** Gives the car the setup it was left with, if there is one. */
  apply(vehicle: VehicleState): void {
    const kept = this.setups.get(vehicle.definitionId);
    if (kept) { vehicle.tuning = { ...kept.tuning }; vehicle.cosmetics = { ...kept.cosmetics }; }
  }
}
