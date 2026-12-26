import type { CampaignStatus, DirectorEvent, DirectorState, PlayerTelemetry, PursuitState, RivalState, WeatherState } from './types';
import { assertFinite, assertStep, clamp, nextRandom } from './random';
import { addRivalHistory } from '../ai/rivals';
export interface DirectorContext {
  availableLengthM: number;
  region?: string;
  chapterId?: string;
  roadSpeedMps?: number;
  gameplayStatus?: CampaignStatus;
  pursuitStage?: PursuitState['stage'];
  storyVisible?: boolean;
}
interface EventTemplate {
  id: string; type: DirectorEvent['type']; title: string; description: string; distanceM: number;
  regions?: RegExp; chapters?: readonly string[];
}
const EVENTS: readonly EventTemplate[] = [
  { id: 'clear-line', type: 'clean-sector', title: 'A clear line', description: 'Complete the next sector without a collision. A clean run is its own reward.', distanceM: 1600 },
  { id: 'reserve', type: 'reserve-run', title: 'Something in reserve', description: 'Reach the next sector marker with at least a quarter of your energy remaining.', distanceM: 2200 },
  { id: 'friendly-sector', type: 'rival-duel', title: 'Across the horizon', description: 'A nearby rival offers a friendly sector challenge. Reach the marker first and keep the driving clean.', distanceM: 1800 },
  { id: 'steady-rhythm', type: 'rhythm', title: 'Find your rhythm', description: 'Complete the sector with no collisions and less than thirty-five percent structural damage.', distanceM: 2400 },
  { id: 'changing-light', type: 'weather-window', title: 'Changing light', description: 'Complete a clean sector while the weather changes. There is time to choose a controlled pace.', distanceM: 1000 },
  { id: 'pacific-care', type: 'clean-sector', title: 'First impressions', description: 'Begin the coastal journey with a clean sector. Leave a record of care in the opening pages.', distanceM: 1200, regions: /coastal british columbia/i, chapters: ['pacific-launch'] },
  { id: 'mountain-reserve', type: 'reserve-run', title: 'Beyond the next ridge', description: 'Finish this mountain sector with a quarter of your energy in reserve and no collisions.', distanceM: 1600, regions: /mountain|interior british columbia|foothill/i, chapters: ['canyon-run', 'continental-divide', 'out-of-mountains'] },
  { id: 'prairie-rhythm', type: 'rhythm', title: 'A longer view', description: 'Keep the car in sound condition through an uninterrupted open-country sector.', distanceM: 2800, regions: /prairie|saskatchewan|manitoba/i, chapters: ['out-of-mountains', 'redline', 'prairie-pursuit'] },
  { id: 'shield-care', type: 'clean-sector', title: 'Between the lakes', description: 'Complete a clean sector through the Shield and leave the archive a quiet, measured passage.', distanceM: 1400, regions: /shield/i, chapters: ['canadian-shield'] },
  { id: 'ontario-reserve', type: 'reserve-run', title: 'For the hours ahead', description: 'Keep at least a quarter of your energy through the next clean sector.', distanceM: 1800, regions: /ontario/i, chapters: ['into-night', 'capital-run'] },
  { id: 'quebec-rhythm', type: 'rhythm', title: 'La bonne mesure', description: 'Carry a steady rhythm into the next regional sector. Keep the car sound and the line clean.', distanceM: 1900, regions: /qu[eé]bec/i, chapters: ['autoroute'] },
  { id: 'atlantic-reserve', type: 'reserve-run', title: 'A finish with something left', description: 'Prepare for the coast: complete the next sector cleanly with a quarter of your energy remaining.', distanceM: 1600, regions: /new brunswick|atlantic|prince edward/i, chapters: ['atlantic-pursuit', 'final-escape'] },
];
/** Whether a challenge belongs to the region and chapter the player is in; one that names neither belongs everywhere. */
const belongs = (template: EventTemplate, region = '', chapterId = '') => (!template.regions || template.regions.test(region)) && (!template.chapters || template.chapters.includes(chapterId));
/** The challenges written for a region and chapter (tests check that no part of the route is without one). */
export function regionalEvents(region: string, chapterId: string): string[] {
  return EVENTS.filter(template => template.regions && belongs(template, region, chapterId)).map(template => template.id);
}
export function createDirector(seed: number): DirectorState {
  return { rng: (seed ^ 0x517cc1b7) >>> 0, nextEventS: 20, nextEventM: 0, serial: 0, active: null, history: [], lastTypes: [], lastTemplateIds: [] };
}
const draw = (state: DirectorState): number => { let value: number; [state.rng, value] = nextRandom(state.rng); return value; };
function archive(state: DirectorState, event: DirectorEvent, elapsedS: number, progressM: number, rivals: readonly RivalState[]): void {
  state.history.push(structuredClone(event));
  if (state.history.length > 64) state.history.shift();
  const rival = rivals.find(candidate => candidate.id === event.targetRivalId);
  if (rival) addRivalHistory(rival, 'objective-result', `${event.id}: ${event.outcomeReason ?? (event.completed ? 'completed' : 'failed')}.`);
  state.active = null; state.nextEventS = elapsedS + 150; state.nextEventM = progressM + 500;
}
function crossingFraction(previous: number, current: number, target: number): number {
  return current >= target ? clamp((target - previous) / Math.max(.000001, current - previous), 0, 1) : Infinity;
}
/** Deterministic, bounded fictional challenges; this never alters a vehicle or makes a harmful act an objective. */
export function stepDirector(state: DirectorState, dt: number, elapsedS: number, player: PlayerTelemetry, incidentCount: number, rivals: readonly RivalState[], weather: WeatherState, route: number | DirectorContext): boolean {
  assertStep(dt); assertFinite(elapsedS, 'director elapsed time');
  const context: DirectorContext = typeof route === 'number' ? { availableLengthM: route } : route;
  assertFinite(context.availableLengthM, 'director available route');
  if (dt === 0) return false;
  let completedNow = false;
  if (state.active) {
    const event = state.active;
    const rival = rivals.find(candidate => candidate.id === event.targetRivalId);
    let failure: DirectorEvent['outcomeReason'];
    if (player.totalled === true) failure = 'vehicle-unavailable';
    else if (context.gameplayStatus && context.gameplayStatus !== 'racing') failure = 'interrupted';
    else if (elapsedS > event.deadlineS) failure = 'deadline';
    else if (incidentCount !== event.incidentCountAtStart) failure = 'collision';
    else if (event.type === 'rival-duel' && (!rival || !['racing', 'finished'].includes(rival.status))) failure = 'rival-unavailable';
    if (!failure && event.type === 'rival-duel' && rival) {
      const playerCrossing = player.onRoad === false ? Infinity : crossingFraction(event.lastPlayerM ?? event.startM, player.progressM, event.targetM);
      const rivalCrossing = crossingFraction(event.lastRivalM ?? rival.progressM - rival.speedMps * dt, rival.progressM, event.targetM);
      if (rivalCrossing < playerCrossing) failure = 'rival-finished-first';
    }
    if (failure) { event.failed = true; event.outcomeReason = failure; }
    else if (player.onRoad !== false && player.progressM >= event.targetM) {
      const resourceMet = event.type !== 'reserve-run' || (player.energyFraction ?? 1) >= .25;
      const conditionMet = event.type !== 'rhythm' || (player.damage ?? 0) < .35;
      event.completed = resourceMet && conditionMet; event.failed = !event.completed;
      event.outcomeReason = !resourceMet ? 'resource-target' : !conditionMet ? 'condition-target' : 'completed';
      completedNow = event.completed;
    }
    event.lastSampleS = elapsedS; event.lastPlayerM = player.progressM;
    if (rival) event.lastRivalM = rival.progressM;
    if (event.completed || event.failed) archive(state, event, elapsedS, player.progressM, rivals);
  }
  const busy = context.storyVisible || player.serviceActive || (context.gameplayStatus !== undefined && context.gameplayStatus !== 'racing') || ['active', 'escalated', 'intense', 'caught'].includes(context.pursuitStage ?? 'calm');
  if (state.active || busy || elapsedS < state.nextEventS || player.progressM < (state.nextEventM ?? 0) || player.onRoad === false || Math.abs(player.speedMps) < 1 || (player.damage ?? 0) >= .65 || (player.energyFraction ?? 1) < .12) return completedNow;
  const closeRivals = rivals.filter(rival => rival.status === 'racing' && Math.abs(rival.progressM - player.progressM) < 150 && Math.abs(rival.speedMps - player.speedMps) < 12 && rival.damage < .35 && rival.energy > .3).sort((a, b) => a.id.localeCompare(b.id));
  const candidates = EVENTS.filter(template =>
    !state.lastTypes.includes(template.type)
    && !(state.lastTemplateIds ?? []).includes(template.id)
    && context.availableLengthM - player.progressM >= template.distanceM + 50
    && belongs(template, context.region, context.chapterId)
    && (template.type !== 'weather-window' || weather.kind !== 'clear')
    && (template.type !== 'reserve-run' || (player.energyFraction ?? 1) >= .4)
    && (template.type !== 'rhythm' || (player.damage ?? 0) < .25)
    && (template.type !== 'rival-duel' || (closeRivals.length > 0 && elapsedS >= 90 && player.progressM >= 500 && weather.fog < .45 && weather.kind !== 'snow')));
  if (!candidates.length) {
    // Constrained contexts may have only one fair type. Age repetition after the normal cooldown rather than deadlocking it forever.
    if (state.lastTypes.length) state.lastTypes.shift();
    if (state.lastTemplateIds?.length) state.lastTemplateIds.shift();
    state.nextEventS = elapsedS + 30; return completedNow;
  }
  const regional = candidates.filter(template => template.regions);
  const pool = [...candidates, ...regional]; // Regional flavor has weight but never displaces eligibility constraints.
  const template = pool[Math.floor(draw(state) * pool.length)]!;
  const rival = template.type === 'rival-duel' ? closeRivals[Math.floor(draw(state) * closeRivals.length)]! : null;
  const expectedSpeed = clamp(Math.min(context.roadSpeedMps ?? 27.8, Math.max(4, Math.abs(player.speedMps))), 4, 35);
  const durationS = Math.max(240, Math.min(900, template.distanceM / expectedSpeed * 2 + 90));
  state.serial++;
  const active: DirectorEvent = {
    id: `event-${state.serial}`, type: template.type, templateId: template.id, title: template.title, description: template.description,
    startS: elapsedS, startM: player.progressM, deadlineS: elapsedS + durationS, targetM: player.progressM + template.distanceM,
    targetRivalId: rival?.id ?? null, incidentCountAtStart: incidentCount, completed: false, failed: false,
    lastSampleS: elapsedS, lastPlayerM: player.progressM,
    ...(context.region ? { region: context.region } : {}), ...(context.chapterId ? { chapterId: context.chapterId } : {}),
    ...(rival ? { lastRivalM: rival.progressM } : {}),
  };
  state.active = active;
  if (rival) addRivalHistory(rival, 'objective-start', `${active.id}: a friendly clean sector challenge.`);
  state.lastTypes.push(template.type); if (state.lastTypes.length > 2) state.lastTypes.shift();
  state.lastTemplateIds ??= []; state.lastTemplateIds.push(template.id); if (state.lastTemplateIds.length > 8) state.lastTemplateIds.shift();
  return completedNow;
}
