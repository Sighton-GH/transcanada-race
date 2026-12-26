import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { resolveLegs } from '../scripts/race-legs.mjs';
import { raceMetadata } from '../src/app/race-route';
import { createCampaign, drainCheckpointEvents, stepCampaign, type RouteMetadata } from '../src/race';
import { regionalEvents } from '../src/race/director';
import { RACE_LEGS, RACE_SECTIONS, raceFinish, raceHud, racePlaces, raceSectionAt, roadAt, roadNameAt } from '../src/race/legs';
import { CHAPTERS } from '../src/race/story';
import type { Season } from '../src/race/types';
import { regionTemperatureC } from '../src/race/weather';

const lengthM = RACE_SECTIONS.at(-1)!.endM, base: RouteMetadata = { id: 'race', hash: 'h', lengthM, availableLengthM: lengthM, complete: false };
/** Where each chapter begins: the first at the start, the others one metre into their section. */
const chapters = [{ id: CHAPTERS[0]!.id, startM: 0 }, ...raceMetadata(base, 0).chapters!];

describe('the race across the country: story, challenges, weather and names (D11, G12, G14)', () => {
  it('has every chapter on the road once, in the order they are written, spread from coast to coast', () => {
    expect(chapters.map(c => c.id)).toEqual(CHAPTERS.map(c => c.id));
    for (let i = 1; i < chapters.length; i++) expect(chapters[i]!.startM - chapters[i - 1]!.startM, chapters[i]!.id).toBeGreaterThan(50_000);
    // Places on the whole road, to a kilometre (the joins may still move by metres).
    expect(chapters.map(c => Math.round(c.startM / 1000))).toEqual([0, 171, 944, 1017, 1412, 2064, 2553, 3080, 4486, 4669, 5266, 5779]);
  });

  it('opens each chapter as the car passes its place, and saves there', () => {
    const state = createCampaign({ carId: 'atlas-v16', mode: 'campaign', seed: 4 }), entered: string[] = [state.story.chapterId];
    for (const chapter of chapters.slice(1)) {
      Object.assign(state, { status: 'racing', progressM: chapter.startM - 15, validatedProgressM: chapter.startM - 15, nextCheckpointM: (Math.floor((chapter.startM - 15) / 10_000) + 1) * 10_000 });
      let before = -1, after = -1;
      for (let i = 0; i < 120; i++) {
        const was = state.story.chapterId;
        const metadata = raceMetadata(base, state.progressM);
        stepCampaign(state, 1 / 120, { progressM: state.progressM + 30 / 120, speedMps: 30, onRoad: true, energyFraction: .8, damage: 0 }, metadata);
        if (state.story.chapterId !== was) { before = state.progressM - 30 / 120; after = state.progressM; entered.push(state.story.chapterId); }
      }
      expect(before, chapter.id).toBeLessThan(chapter.startM); expect(after, chapter.id).toBeGreaterThanOrEqual(chapter.startM);
      expect(drainCheckpointEvents(state).filter(e => e.kind === 'chapter').map(e => e.id)).toEqual([`chapter-${chapter.id}`]);
      expect(state.story.objective).toBe(CHAPTERS.find(c => c.id === chapter.id)!.objective);
    }
    expect(entered).toEqual(CHAPTERS.map(c => c.id));
  }, 60_000);

  it('comes to the finish from a place or a 10 km mark, long after the last chapter began', () => {
    // The finish accepts the last ordinary checkpoint before it (src/app/hope-preview-finish.ts), never a chapter's.
    const line = raceFinish().chainageM, mark = Math.floor(line / 10_000) * 10_000, place = racePlaces().at(-1)!.startM;
    expect(chapters.at(-1)!.startM).toBeLessThan(Math.max(mark, place));
  });

  it('offers no challenge that would end past the finish line', () => {
    const line = raceFinish().chainageM, offered = (from: number) => {
      const targets: number[] = [];
      for (let seed = 1; seed <= 40; seed++) {
        const state = createCampaign({ carId: 'atlas-v16', mode: 'campaign', seed }), m = line - from;
        Object.assign(state, { status: 'racing', elapsedS: 9000, progressM: m, validatedProgressM: m, nextCheckpointM: (Math.floor(m / 10_000) + 1) * 10_000 }); state.director.nextEventS = 0;
        // Every chapter is behind the car and its card is put away.
        Object.assign(state.story, { visited: chapters.map(c => c.id), chapterId: chapters.at(-1)!.id, visible: false });
        for (let i = 0; i < 5; i++) stepCampaign(state, 1 / 120, { progressM: state.progressM + .3, speedMps: 36, onRoad: true, energyFraction: .8, damage: 0 }, raceMetadata(base, state.progressM));
        if (state.director.active) targets.push(state.director.active.targetM);
      }
      return targets;
    };
    const far = offered(6000); expect(far.length).toBeGreaterThan(10); expect(Math.max(...far)).toBeLessThan(line);
    for (const from of [2600, 1700, 1400, 900]) for (const target of offered(from)) expect(target, `${from} m before the line`).toBeLessThan(line);
  });
  it('has a challenge written for the region and chapter of every section', () => {
    let current = chapters[0]!.id;
    for (const { leg } of RACE_SECTIONS) { current = leg.chapter ?? current; expect(regionalEvents(leg.region, current), `${leg.id} (${leg.region}, ${current})`).not.toEqual([]); }
  });

  it('gives every region its own temperatures and leaves those of British Columbia and the Rockies as they were', () => {
    const seasons: Season[] = ['spring', 'summer', 'autumn', 'winter'], of = (region: string) => seasons.map(season => regionTemperatureC(season, region));
    expect(of('Coastal British Columbia')).toEqual([11, 22, 10, -3]);
    expect(of('Interior British Columbia')).toEqual([11, 22, 10, -3]);
    for (const region of ['Columbia Mountains, British Columbia', 'Rocky Mountains']) expect(of(region)).toEqual([6, 17, 5, -8]);
    for (const region of new Set(RACE_LEGS.slice(8).map(leg => leg.region))) {
      const [spring, summer, autumn, winter] = of(region);
      // None falls back on the coast's figures, and every one has a real summer and a real winter.
      expect(of(region), region).not.toEqual(of('Coastal British Columbia'));
      expect(summer!).toBeGreaterThanOrEqual(20); expect(summer!).toBeGreaterThan(spring!); expect(winter!).toBeLessThan(-4); expect(autumn!).toBeGreaterThan(winter!);
    }
    expect(regionTemperatureC('winter', 'Manitoba prairies')).toBeLessThan(regionTemperatureC('winter', 'New Brunswick'));
  });

  it('names the road the car is on', () => {
    const roads: string[] = [];
    for (let at = 500; at < raceFinish().chainageM; at += 1000) {
      const road = raceHud(at).objective.match(/^Follow (.+) (?:north|south|east|west) · /)?.[1];
      expect(road).toBe(roadNameAt(at));
      if (roads.at(-1) !== road) roads.push(road!);
    }
    expect(roads).toEqual(['Highway 1', 'Highway 17', 'Highway 11', 'Highway 17', 'Highway 417', 'Autoroute 40', 'Autoroute 25', 'Autoroute 20', 'Autoroute 85', 'Route 2', 'Route 16', 'Route 1']);
  });

  it('says which way the road runs, also where it changes inside a section', () => {
    const join = RACE_SECTIONS.find(s => s.leg.id === 'north-bay-deep-river')!.startM, on = (m: number) => raceHud(m).objective.match(/^Follow (.+?) · /)![1];
    // Highway 11 comes south into North Bay; Highway 17 leaves it eastward, 3 km before the next section begins.
    expect(on(join - 3500)).toBe('Highway 11 south'); expect(on(join - 3000)).toBe('Highway 17 east'); expect(on(join + 10)).toBe('Highway 17 east');
    // A road's heading in a change inside a section is one of the four.
    const spec = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: { next?: string; roadChanges?: unknown }[] };
    spec.legs = spec.legs.slice(0, 2); delete spec.legs[1]!.next; spec.legs[1]!.roadChanges = [{ fromM: 9000, name: 'A', heading: 'up' }];
    expect(resolveLegs(spec).errors.join('\n')).toMatch(/roadChanges must name the road/);
  }, 60_000);

  it('says which way a road runs where its name changes inside a section', () => {
    const ways = new Map<string, Set<string>>();
    for (let at = 500; at < raceFinish().chainageM; at += 1000) { const { name, heading } = roadAt(at); ways.set(name, (ways.get(name) ?? new Set()).add(heading)); }
    // Highway 17 leaves North Bay eastward, Autoroutes 25 and 85 are signed south.
    expect([...ways.get('Highway 17')!]).toEqual(['east']); expect([...ways.get('Autoroute 25')!]).toEqual(['south']); expect([...ways.get('Autoroute 85')!]).toEqual(['south']);
  });

  it('gives the road the number it has in the National Road Network', () => {
    interface Segment { properties: Record<string, unknown> & { sourceId: string } }
    const network = JSON.parse(gunzipSync(readFileSync('assets/geodata/national-tch-source.geojson.gz')).toString('utf8')) as { features: Segment[] };
    const segments = new Map(network.features.map(f => [f.properties.sourceId, f.properties]));
    const spec = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: { id: string; world: string }[] }, wrong: string[] = [];
    let numbered = 0;
    for (const { leg, offsetM } of RACE_SECTIONS) {
      const { world } = spec.legs.find(l => l.id === leg.id)!, manifest = JSON.parse(readFileSync(`${world}/route-manifest.json`, 'utf8')) as { route: { url: string } };
      const { points } = JSON.parse(readFileSync(`${world}/${manifest.route.url.replace(/^\/world\//, '')}`, 'utf8')) as { points: { chainage: number; sourceId: string }[] };
      let since: number | null = null, last = 0;
      for (const point of points) {
        if (point.chainage - last < 100 && point !== points.at(-1)) continue;
        last = point.chainage;
        const segment = segments.get(point.sourceId), numbers = segment ? [1, 2, 3, 4, 5].map(i => String(segment[`RTNUMBER${i}`] ?? '')).filter(n => /^\d/.test(n)) : [];
        if (!numbers.length) continue; // Unnumbered in the data (a street in Calgary, a few Ontario segments).
        numbered++;
        const shown = roadNameAt(offsetM + Math.min(point.chainage, leg.lengthM - 1)).match(/\d+/)![0];
        // 1A is the same road through Portage la Prairie; the data still has 185, the number Autoroute 85 replaces.
        if (numbers.some(n => n === shown || n === `${shown}A` || (shown === '85' && n === '185'))) { since = null; continue; }
        since ??= point.chainage;
        // A section may end up to 2 km after the road's name has changed.
        if (point.chainage - since > 2000) { wrong.push(`${leg.id} km ${(since / 1000).toFixed(1)}: ${numbers.join('/')} shown as ${shown}`); since = Infinity; }
      }
    }
    expect(wrong).toEqual([]); expect(numbered).toBeGreaterThan(40_000);
  }, 90_000);

  it('has the cities and the bridge as checkpoints, each with an id of its own', () => {
    const places = racePlaces();
    for (const name of ['Calgary', 'Winnipeg', 'Kenora', 'Thunder Bay', 'Cochrane', 'North Bay', 'Ottawa', 'Rivière-du-Loup', 'Fredericton', 'Moncton', 'Confederation Bridge']) expect(places.filter(p => p.name === name), name).toHaveLength(1);
    // Up to Banff two towns share an id with the line east of them (Salmon Arm, Revelstoke); beyond, no id comes twice.
    const banff = places.findIndex(p => p.name === 'Banff'), beyond = places.slice(banff).map(p => p.id);
    expect(new Set(beyond).size).toBe(beyond.length); expect(beyond).toContain('levis');
    for (const id of beyond) { expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/); expect(places.slice(0, banff).some(p => p.id === id), id).toBe(false); }
    expect(raceFinish()).toMatchObject({ name: 'Borden-Carleton', detail: 'Route 1, past the Confederation Bridge' });
  });

  it('refuses road names out of road order in the leg list', () => {
    const spec = JSON.parse(readFileSync('tools/legs/highway-1-legs.json', 'utf8')) as { legs: { next?: string; roadChanges?: unknown }[] };
    spec.legs = spec.legs.slice(0, 2); delete spec.legs[1]!.next;
    expect(resolveLegs(spec).errors).toEqual([]);
    spec.legs[1]!.roadChanges = [{ fromM: 9000, name: 'A' }, { fromM: 8000, name: 'B' }];
    expect(resolveLegs(spec).errors.join('\n')).toMatch(/roadChanges must name the road/);
    spec.legs[1]!.roadChanges = [{ fromM: 9000, name: 'A', heading: 'up' }];
    expect(resolveLegs(spec).errors.join('\n')).toMatch(/roadChanges must name the road/);
  }, 60_000);

  it('names the province beyond a border once the car has crossed it', () => {
    const borders = racePlaces().filter(place => / border$/.test(place.name));
    expect(borders.map(place => place.name)).toEqual(['Saskatchewan border', 'Manitoba border', 'Ontario border', 'Quebec border', 'New Brunswick border', 'Prince Edward Island border']);
    for (const border of borders) expect(raceHud(border.startM + 500).eyebrow, border.name).toContain(border.name.replace(' border', '').toUpperCase());
    // A place whose area names a province lies in a section of that province (the last section ends on the island).
    for (const place of racePlaces()) {
      const province = place.area.match(/Alberta|Saskatchewan|Manitoba|Ontario|Quebec|New Brunswick/)?.[0];
      if (province && !/ border$/.test(place.name)) expect(raceSectionAt(place.startM - 1).leg.region, place.name).toMatch(province === 'Alberta' ? /Alberta|Rocky Mountains/ : new RegExp(province));
    }
  });
});
