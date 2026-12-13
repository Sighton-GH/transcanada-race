/**
 * The race stage (leg) this page drives, chosen from the leg list (src/race/legs.ts) by the
 * `?leg=` parameter: no parameter is the first stage (Horseshoe Bay to Hope). Finishing a stage
 * writes a carry-over record and opens the next stage, whose world package is served from its
 * own folder; the race clock continues and the finished stages' times are kept.
 */
import { formatRaceTime } from '../race/results';
import { type CampaignOptions, type CampaignState, type RouteMetadata } from '../race';
import type { TrafficLane } from '../ai/traffic';
import {
  FIRST_LEG_ID, RACE_LEGS, cumulativeTimeS, legById, legCheckpoints, legWorldFetch, nextLeg, overallStandings, stageNumber,
  validateLegCarry, type LegCarry, type LegResult, type RaceLeg,
} from '../race/legs';

export const LEG_CARRY_KEY = 'transcanada-race-leg-carry';

/** The two lanes of a two-way leg at its typical posted limit (modelled). */
export function twoWayLanes(leg: RaceLeg): readonly TrafficLane[] {
  const speed = leg.roadSpeedKmh / 3.6;
  return [{ id: 0, direction: 1, speedLimitMps: speed, widthM: 3.6 }, { id: 1, direction: -1, speedLimitMps: speed, widthM: 3.6 }];
}

/** Stage time of every racer at the moment the player finished; a rival still on the road is
 * estimated from its average speed so far over its remaining distance (listed in `estimated`). */
export function stageTimes(state: CampaignState, finishM: number): { times: Record<string, number | null>; estimated: string[] } {
  const times: Record<string, number | null> = { player: state.finishTimeS }, estimated: string[] = [];
  for (const rival of state.rivals) {
    if (rival.finishTimeS !== null) { times[rival.id] = rival.finishTimeS; continue; }
    const racing = rival.status === 'racing' || rival.status === 'servicing';
    const driving = Math.max(0, state.elapsedS - rival.releaseS), average = driving > 60 ? rival.progressM / driving : 0;
    if (!racing || average < 1) { times[rival.id] = null; continue; }
    times[rival.id] = state.elapsedS + Math.max(0, finishM - rival.progressM) / average;
    estimated.push(rival.id);
  }
  return { times, estimated };
}

export class RaceLegSession {
  private constructor(readonly leg: RaceLeg, readonly carry: LegCarry | null, readonly unknownLeg: boolean) {}

  /** Reads `?leg=` and, when it is this stage's, the carry-over the previous stage left. */
  static fromLocation(search: string, storage: Pick<Storage, 'getItem'> | null): RaceLegSession {
    const requested = new URLSearchParams(search).get('leg');
    const leg = legById(requested ?? FIRST_LEG_ID) ?? legById(FIRST_LEG_ID)!;
    let carry: LegCarry | null = null;
    try {
      const raw = storage?.getItem(LEG_CARRY_KEY);
      if (raw) { const parsed = validateLegCarry(JSON.parse(raw)); if (parsed.toLegId === leg.id) carry = parsed; }
    } catch { carry = null; }
    return new RaceLegSession(leg, carry, requested !== null && !legById(requested));
  }

  get isFirst(): boolean { return this.leg.id === FIRST_LEG_ID; }
  get stage(): number { return stageNumber(this.leg); }
  get next(): RaceLeg | undefined { return nextLeg(this.leg); }
  /** Other stages a player may open from the menu. */
  get otherLegs(): readonly RaceLeg[] { return RACE_LEGS.filter(leg => leg !== this.leg); }
  /** Where the player and the field line up on this stage's road. */
  get gridM(): number { return this.leg.gridM; }
  /** Puts a new campaign's player and rivals on this stage's start grid. */
  placeOnGrid(state: CampaignState): void {
    const m = this.leg.gridM;
    if (m <= 0 || state.progressM > 0 || state.validatedProgressM > 0) return;
    state.progressM = state.validatedProgressM = m;
    for (const rival of state.rivals) if (rival.progressM === 0) rival.progressM = m;
  }
  worldFetch(inner?: typeof fetch): typeof fetch { return legWorldFetch(this.leg, inner); }
  /** A stage beyond Hope keeps its own saves. */
  storeName(): string | null { return this.isFirst ? null : `transcanada-race-leg-${this.leg.id}-saves`; }

  /** Route metadata for a stage beyond the first: region, road speed, two-way lanes, place checkpoints, story chapter. */
  routeMetadata(base: RouteMetadata): RouteMetadata {
    if (this.isFirst) return base;
    return { ...base, region: this.leg.region, roadSpeedMps: this.leg.roadSpeedKmh / 3.6, placeCheckpoints: legCheckpoints(this.leg),
      ...(this.leg.chapter ? { chapters: [{ id: this.leg.chapter, startM: 1 }] } : {}),
      ...(this.leg.road === 'two-way' ? { trafficLanes: twoWayLanes(this.leg) } : {}) };
  }

  /** Start options of a stage continued from the previous one: same car, field seed and conditions, clock carried on. */
  carriedOptions(options: CampaignOptions): CampaignOptions {
    const c = this.carry;
    if (!c) return options;
    return { ...options, carId: c.carId, mode: c.mode, seed: c.seed, season: c.season, difficulty: c.difficulty, initialWeather: c.weather, startUtcMs: c.startUtcMs,
      ...(c.credits !== undefined ? { startingCredits: c.credits } : {}) };
  }

  /** Results of the earlier stages (empty when this stage was opened on its own). */
  get results(): readonly LegResult[] { return this.carry?.results ?? []; }

  /** This stage's result, once the player has finished it. */
  result(state: CampaignState, finishM: number): LegResult & { estimated: string[] } | null {
    if (state.status !== 'finished' || state.finishTimeS === null || state.finishRank === null || state.mode !== 'campaign') return null;
    const { times, estimated } = stageTimes(state, finishM);
    return { legId: this.leg.id, timeS: state.finishTimeS, rank: state.finishRank, field: state.rivals.length + 1, times, estimated };
  }

  /** One line for the finish screen: race time and overall place over every finished stage. */
  overallText(state: CampaignState, finishM: number): string | null {
    const result = this.result(state, finishM);
    if (!result || !this.results.length) return null;
    const overall = overallStandings(this.results, result.times), place = overall.findIndex(row => row.id === 'player') + 1;
    const stages = [...this.results, result].map((r, i) => `stage ${i + 1} ${r.rank}/${r.field}`).join(', ');
    return `Race time over ${this.results.length + 1} stages ${formatRaceTime(cumulativeTimeS(this.results, result.timeS))} • Overall ${place}/${overall.length} (${stages})` +
      (result.estimated.length ? ` • ${result.estimated.length} rival times estimated from their pace` : '');
  }

  /** Carry-over for the next stage, or null when there is none or this stage has no result. */
  carryToNext(state: CampaignState, finishM: number, difficulty: LegCarry['difficulty'], weather: LegCarry['weather']): LegCarry | null {
    const next = this.next, result = this.result(state, finishM);
    if (!next || !result) return null;
    const { estimated: _estimated, ...kept } = result;
    return validateLegCarry({ schemaVersion: 1, toLegId: next.id, carId: state.carId, mode: state.mode, seed: state.seed, season: state.season, difficulty, weather,
      startUtcMs: state.worldUtcMs, results: [...this.results, kept] });
  }

  /** Same page, another stage. */
  static urlFor(leg: RaceLeg, href: string): string {
    const url = new URL(href);
    if (leg.id === FIRST_LEG_ID) url.searchParams.delete('leg'); else url.searchParams.set('leg', leg.id);
    url.hash = '';
    return url.pathname + url.search;
  }

}
