import type { DirectorEvent, DirectorState, PlayerTelemetry, RivalState, WeatherState } from './types';
import { nextRandom } from './random';
const EVENTS: ReadonlyArray<{ type: DirectorEvent['type']; title: string; description: string; distanceM: number }> = [
  { type: 'clean-sector', title: 'A clear line', description: 'Complete the next sector without a collision. A clean run is its own reward.', distanceM: 1600 },
  { type: 'reserve-run', title: 'Something in reserve', description: 'Reach the next sector marker with at least a quarter of your energy remaining.', distanceM: 2200 },
  { type: 'rival-duel', title: 'Across the horizon', description: 'A nearby rival offers a friendly sector challenge. Keep the driving clean.', distanceM: 1800 },
  { type: 'rhythm', title: 'Find your rhythm', description: 'Build an uninterrupted sector and keep the vehicle in sound condition.', distanceM: 2400 },
  { type: 'weather-window', title: 'Changing light', description: 'Finish a controlled sector as the weather moves across the landscape.', distanceM: 1500 },
];
export function createDirector(seed: number): DirectorState {
  return { rng: (seed ^ 0x517cc1b7) >>> 0, nextEventS: 20, serial: 0, active: null, history: [], lastTypes: [] };
}
export function stepDirector(state: DirectorState, dt: number, elapsedS: number, player: PlayerTelemetry, incidentCount: number, rivals: readonly RivalState[], weather: WeatherState, availableLengthM: number): boolean {
  if (dt === 0) return false;
  let completedNow = false;
  if (state.active) {
    const event = state.active;
    if (player.progressM >= event.targetM) {
      const clean = incidentCount === event.incidentCountAtStart;
      const rival = rivals.find(r => r.id === event.targetRivalId);
      const condition = event.type === 'reserve-run' ? (player.energyFraction ?? 1) >= .25 : event.type === 'rival-duel' ? !rival || player.progressM >= rival.progressM : event.type === 'rhythm' ? (player.damage ?? 0) < .35 : true;
      event.completed = clean && condition; event.failed = !event.completed; completedNow = event.completed;
    } else if (elapsedS > event.deadlineS || incidentCount !== event.incidentCountAtStart || (player.damage ?? 0) >= 1) event.failed = true;
    if (event.completed || event.failed) {
      state.history.push(structuredClone(event));
      if (state.history.length > 64) state.history.shift();
      state.active = null; state.nextEventS = elapsedS + 150;
    }
  }
  if (state.active || elapsedS < state.nextEventS || availableLengthM - player.progressM < 2500) return completedNow;
  const closeRivals = rivals.filter(r => r.status === 'racing' && Math.abs(r.progressM - player.progressM) < 350);
  const candidates = EVENTS.filter(e => !state.lastTypes.includes(e.type) && (e.type !== 'weather-window' || weather.kind !== 'clear') && (e.type !== 'rival-duel' || closeRivals.length > 0));
  if (!candidates.length) { state.lastTypes = []; state.nextEventS = elapsedS + 5; return completedNow; }
  let draw: number;
  [state.rng, draw] = nextRandom(state.rng);
  const template = candidates[Math.floor(draw * candidates.length)]!;
  state.serial++;
  state.active = {
    id: `event-${state.serial}`, type: template.type, title: template.title, description: template.description,
    startS: elapsedS, startM: player.progressM, deadlineS: elapsedS + 240,
    targetM: Math.min(availableLengthM, player.progressM + template.distanceM),
    targetRivalId: template.type === 'rival-duel' ? closeRivals[0]!.id : null,
    incidentCountAtStart: incidentCount, completed: false, failed: false,
  };
  state.lastTypes.push(template.type);
  if (state.lastTypes.length > 2) state.lastTypes.shift();
  return completedNow;
}
