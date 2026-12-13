import { describe, expect, it } from 'vitest';
import { CHAPTERS, createStory, enterChapter, stepStory } from '../src/race/story';
import { createCampaign, skipStory, stepCampaign } from '../src/race/campaign';
import { createDirector, stepDirector } from '../src/race/director';
import type { DirectorContext } from '../src/race/director';
import { createWeather } from '../src/race/weather';
import { createPursuit, stepPursuit } from '../src/ai/pursuit';
import { createVehicleState, VEHICLES } from '../src/vehicles';
import { decodeSave, encodeSave } from '../src/storage/save';
import type { GameSnapshot } from '../src/storage/save';
import type { DirectorEvent, PlayerTelemetry, StoryState } from '../src/race/types';
import type { VehicleState } from '../src/vehicles';
const options = { carId: VEHICLES[0]!.id, vehicleIds: VEHICLES.map(car => car.id), seed: 12 };
const player = (progressM = 5000, overrides: Partial<PlayerTelemetry> = {}): PlayerTelemetry => ({ progressM, speedMps: 25, onRoad: true, energyFraction: .8, damage: .05, ...overrides });
const weather = () => createWeather(12, 'summer', 'rain');
const context: DirectorContext = { availableLengthM: 1_000_000, region: 'Prairies', chapterId: 'redline', gameplayStatus: 'racing', roadSpeedMps: 25 };
function event(overrides: Partial<DirectorEvent> = {}): DirectorEvent {
  return { id: 'event-fixture', type: 'clean-sector', title: 'Test fixture', description: 'Synthetic objective fixture', startS: 20, startM: 0, deadlineS: 300, targetM: 100, targetRivalId: null, incidentCountAtStart: 0, completed: false, failed: false, ...overrides };
}
function save(): GameSnapshot<VehicleState> {
  const campaign = createCampaign(options), vehicle = createVehicleState(options.carId);
  return { schemaVersion: 1, releaseId: 'narrative-unit-fixture', datasetId: 'synthetic-fixture', routeHash: 'fixture', campaign, vehicle, globalPosition: { lat: 0, lon: 0, height: 0 }, settingsRef: 'settings:v1' };
}
describe('chapter-local original presentation', () => {
  it('plays all twelve original chapter sequences and keeps all fifteen rival voices tied to stable identities', () => {
    const state = createStory(), cast = createCampaign(options).rivals;
    expect(CHAPTERS).toHaveLength(12);expect(CHAPTERS.reduce((sum, chapter) => sum + chapter.beats.length, 0)).toBe(48);
    const voices = new Set(CHAPTERS.flatMap(chapter => chapter.beats.map(beat => beat.speaker)));
    expect(voices.size).toBe(15);expect([...voices].every(voice => cast.some(rival => rival.name.split(' ')[0] === voice))).toBe(true);
    for (const chapter of CHAPTERS) {
      if (chapter.id !== state.chapterId) expect(enterChapter(state, chapter.id)).toBe(true);
      const lines = new Set<string>();
      for (let tick = 0; tick < 900 && state.visible; tick++) { lines.add(state.currentText);stepStory(state, .1, cast); }
      expect(lines.size).toBe(chapter.beats.length);expect(state.presentation?.completed).toBe(true);expect(state.visible).toBe(false);
      expect(state.objective).toBe(chapter.objective);
    }
    expect(state.visited).toHaveLength(12);
  });
  it('does not instantly dismiss a later chapter because total campaign time already exceeds twenty-two seconds', () => {
    const campaign = createCampaign(options);campaign.elapsedS = 3600;campaign.worldUtcMs = campaign.startUtcMs + 3_600_000;
    campaign.progressM = 999.9;campaign.validatedProgressM = 999.9;skipStory(campaign);
    stepCampaign(campaign, 1 / 120, player(1000.1), { id: 'synthetic-fixture', hash: 'fixture', lengthM: 100_000, availableLengthM: 100_000, complete: false, chapters: [{ id: 'canyon-run', startM: 1000 }] });
    expect(campaign.story.chapterId).toBe('canyon-run');expect(campaign.story.visible).toBe(true);
    expect(campaign.story.presentation?.beatElapsedS).toBeCloseTo(1 / 120);expect(campaign.story.presentation?.beatIndex).toBe(0);
    expect(campaign.progressM).toBe(1000.1);expect(campaign.elapsedS).toBeCloseTo(3600 + 1 / 120);
  });
  it('restores exact mid-dialogue presentation and skipping changes no objective or race result', async () => {
    const source = save();for (let tick = 0; tick < 150; tick++) stepStory(source.campaign.story, .1, source.campaign.rivals);
    const restored = await decodeSave<VehicleState>(await encodeSave(source));
    expect(restored.campaign.story).toEqual(source.campaign.story);
    stepStory(source.campaign.story, .1, source.campaign.rivals);stepStory(restored.campaign.story, .1, restored.campaign.rivals);
    expect(restored.campaign.story).toEqual(source.campaign.story);
    const objective = restored.campaign.story.objective, time = restored.campaign.elapsedS, director = structuredClone(restored.campaign.director);
    skipStory(restored.campaign);stepStory(restored.campaign.story, .1);
    expect(restored.campaign.story.visible).toBe(false);expect(restored.campaign.story.objective).toBe(objective);
    expect(restored.campaign.elapsedS).toBe(time);expect(restored.campaign.director).toEqual(director);
  });
  it('migrates legacy v1 presentation lazily and labels a retired speaker as an archived voice', () => {
    const state = createStory(), rivals = createCampaign(options).rivals;delete state.presentation;
    rivals.find(rival => rival.id === 'celia-brooks')!.status = 'failed';stepStory(state, .1, rivals);
    expect((state as StoryState).presentation?.beatElapsedS).toBe(.1);expect(state.speaker).toBe('Celia · recorded message');
    expect(createCampaign({ ...options, mode: 'free-drive' }).story.visible).toBe(false);
  });
  it('rejects corrupt narrative indices and unknown chapter identities', async () => {
    const source = save();source.campaign.story.presentation!.beatIndex = 90;
    await expect(encodeSave(source)).rejects.toThrow(/beat index/);
    source.campaign.story.presentation!.beatIndex = 0;source.campaign.story.visited.push('invented-chapter');
    await expect(encodeSave(source)).rejects.toThrow(/Unknown visited/);
  });
});
describe('fair deterministic regional race direction', () => {
  it('rejects late sector completion even when the target was crossed on that tick', () => {
    const director = createDirector(1);director.active = event();
    expect(stepDirector(director, .1, 301, player(101), 0, [], weather(), context)).toBe(false);
    expect(director.history[0]?.outcomeReason).toBe('deadline');expect(director.history[0]?.failed).toBe(true);
  });
  it('never awards a duel whose persistent rival is missing or retired', () => {
    for (const missing of [true, false]) {
      const rival = createCampaign(options).rivals[0]!;rival.status = 'failed';
      const director = createDirector(1);director.active = event({ type: 'rival-duel', targetRivalId: rival.id });
      expect(stepDirector(director, .1, 25, player(101), 0, missing ? [] : [rival], weather(), context)).toBe(false);
      expect(director.history[0]?.outcomeReason).toBe('rival-unavailable');
    }
  });
  it('resolves same-tick duel crossings by crossing order rather than end-of-tick distance', () => {
    const rival = createCampaign(options).rivals[0]!;rival.status = 'racing';rival.progressM = 100.8;rival.speedMps = 25;
    const first = createDirector(1);first.active = event({ type: 'rival-duel', targetRivalId: rival.id, lastPlayerM: 99.99, lastRivalM: 99 });
    expect(stepDirector(first, .1, 25, player(100.2), 0, [rival], weather(), context)).toBe(true);
    const second = createDirector(1);second.active = event({ type: 'rival-duel', targetRivalId: rival.id, lastPlayerM: 98, lastRivalM: 99.99 });rival.progressM = 100.1;
    expect(stepDirector(second, .1, 25, player(100.2), 0, [rival], weather(), context)).toBe(false);
    expect(second.history[0]?.outcomeReason).toBe('rival-finished-first');
    expect(rival.history.some(item => item.kind === 'objective-result')).toBe(true);
  });
  it('defers new objectives during unsafe, unavailable or conflicting gameplay states', () => {
    const cases: Array<[Partial<PlayerTelemetry>, Partial<DirectorContext>]> = [
      [{ onRoad: false }, {}], [{ energyFraction: .05 }, {}], [{ damage: .8 }, {}], [{ serviceActive: true }, {}],
      [{ speedMps: 0 }, {}], [{}, { storyVisible: true }], [{}, { pursuitStage: 'intense' }], [{}, { gameplayStatus: 'finale' }], [{}, { availableLengthM: 5200 }],
    ];
    for (const [telemetry, override] of cases) {
      const director = createDirector(1);stepDirector(director, .1, 100, player(5000, telemetry), 0, [], weather(), { ...context, ...override });
      expect(director.active).toBeNull();
    }
  });
  it('uses source region and chapter together and never selects infeasible resource or damaged-car challenges', () => {
    const selected = new Set<string>();
    for (let seed = 0; seed < 100; seed++) {
      const director = createDirector(seed);stepDirector(director, .1, 100, player(), 0, [], weather(), context);selected.add(director.active!.templateId!);
      const limited = createDirector(seed);stepDirector(limited, .1, 100, player(5000, { energyFraction: .3, damage: .3 }), 0, [], createWeather(2, 'summer', 'clear'), context);
      expect(limited.active?.type).toBe('clean-sector');
    }
    expect(selected.has('prairie-rhythm')).toBe(true);
    expect([...selected].every(id => ['clear-line', 'reserve', 'steady-rhythm', 'changing-light', 'prairie-rhythm'].includes(id))).toBe(true);
  });
  it('has deterministic variety, time/progress cooldowns and bounded history through a long synthetic event fixture', () => {
    const a = createDirector(812), b = structuredClone(a);let elapsed = 100, progress = 5000;const types: string[] = [];
    for (let i = 0; i < 100; i++) {
      elapsed = Math.max(elapsed, a.nextEventS + 1);progress = Math.max(progress, a.nextEventM ?? 0);
      for (const director of [a, b]) stepDirector(director, .1, elapsed, player(progress), 0, [], weather(), { ...context, availableLengthM: 10_000_000 });
      expect(a).toEqual(b);
      if (!a.active) { elapsed += 31;i--;continue; }
      const active = a.active;types.push(active.type);elapsed += 60;progress = active.targetM;
      for (const director of [a, b]) expect(stepDirector(director, .1, elapsed, player(progress), 0, [], weather(), { ...context, availableLengthM: 10_000_000 })).toBe(true);
      expect(a).toEqual(b);expect(a.nextEventS).toBe(elapsed + 150);expect(a.nextEventM).toBe(progress + 500);
      stepDirector(a, .1, elapsed + 151, player(progress), 0, [], weather(), context);
      stepDirector(b, .1, elapsed + 151, player(progress), 0, [], weather(), context);
      expect(a.active).toBeNull();
    }
    expect(new Set(types).size).toBeGreaterThanOrEqual(4);expect(a.history).toHaveLength(64);
    expect(types.every((type, index) => index === 0 || type !== types[index - 1])).toBe(true);
  });
  it('continues a saved active event with the same deterministic result after a verified reload', async () => {
    const source = save();source.campaign.elapsedS = 100;source.campaign.worldUtcMs += 100_000;
    stepDirector(source.campaign.director, .1, 100, player(), 0, [], weather(), context);
    const restored = await decodeSave<VehicleState>(await encodeSave(source));const target = source.campaign.director.active!.targetM;
    for (const snapshot of [source, restored]) stepDirector(snapshot.campaign.director, .1, 160, player(target), 0, [], weather(), context);
    expect(restored.campaign.director).toEqual(source.campaign.director);
  });
  it('does not reward or create an objective on a fatal campaign tick', () => {
    const campaign = createCampaign(options);campaign.director.active = event({ startS: 0, targetM: 0 });
    stepCampaign(campaign, 1 / 120, player(0, { speedMps: 0, damage: 1, totalled: true }), { id: 'synthetic-fixture', hash: 'fixture', lengthM: 100_000, availableLengthM: 100_000, complete: false });
    expect(campaign.stats.objectivesCompleted).toBe(0);expect(campaign.director.active).toBeNull();expect(campaign.director.history[0]?.outcomeReason).toBe('vehicle-unavailable');
  });
});
describe('pursuit stationary capture semantics', () => {
  it('does not count reverse motion as being stationary', () => {
    const pursuit = createPursuit('relentless');pursuit.heat = 100;
    for (let tick = 0; tick < 1200; tick++) stepPursuit(pursuit, 1 / 120, tick / 120, player(0, { speedMps: -15, nearbyPursuers: 1 }), true);
    expect(pursuit.captureS).toBe(0);expect(pursuit.stage).not.toBe('caught');
  });
});
