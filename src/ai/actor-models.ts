import { models, type Variant } from '../vehicles/traffic-rigs';

/**
 * Every kind of vehicle that traffic, police and rescue can be, and the definition it drives with. Saves and replays check
 * against this one list, so a kind added here can be driven, saved, recorded and played back at once.
 */
export type WorldActorModel = Variant | 'aid-ambulance' | 'aid-fire' | 'aid-tow' | 'police-van' | 'police-swat' | 'police-armoured'
  | 'sedan' | 'estate' | 'van' | 'truck' | 'police-sedan' | 'police-electric' | 'police-interceptor' | 'police-motorcycle';
export const MODEL_IDS: Readonly<Record<WorldActorModel, string>> = {
  ...models,
  sedan: 'traffic-sedan', estate: 'traffic-estate', van: 'traffic-van', truck: 'traffic-truck',
  'police-sedan': 'police-sedan', 'police-electric': 'police-electric', 'police-interceptor': 'police-interceptor', 'police-motorcycle': 'police-motorcycle',
  'police-van': 'police-van', 'police-swat': 'police-swat', 'police-armoured': 'police-armoured',
  'aid-ambulance': 'aid-ambulance', 'aid-fire': 'aid-fire', 'aid-tow': 'aid-tow',
};
export function isActorModel(value: unknown): value is WorldActorModel { return typeof value === 'string' && Object.hasOwn(MODEL_IDS, value); }
