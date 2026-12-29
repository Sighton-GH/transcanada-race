import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { climateAt } from '../src/race/regional-weather';
import { regionAt, REGION_CROPS } from '../src/world/land-classes';
import * as land from './fixtures/map8/land';
import * as weather from './fixtures/map8/weather';
it('preserves the original climate and crop tables', () => {
  expect(REGION_CROPS).toEqual(land.REGION_CROPS);
  for (let s = 0; s < 950000; s += 279) {
    expect(regionAt(s)).toBe(land.regionAt(s));
    expect(climateAt(s, 'winter')).toEqual(weather.climateAt(s, 'winter'));
  }
});
it('keeps region keys out of the extracted consumers', () => {
  for (const name of [
    'world/land-map', 'world/land-scatter', 'world/land-species', 'world/land-seasons', 'world/field-layout', 'world/forest-work', 'world/habitat', 'world/land-homes', 'world/building-shapes', 'world/land-things', 'world/close-ground', 'world/wildlife', 'app/tile-land', 'world/land-classes', 'race/regional-weather'
  ]) {
    const code = readFileSync('src/' + name + '.ts', 'utf8');
    for (const id of land.REGIONS)
      expect(code).not.toContain("'" + id + "'");
  }
});
import { madeUp } from '../scripts/map-maker/made-up.ts';
import { plain } from '../scripts/map-maker/ground/plain.ts';
import { design } from '../scripts/map-maker/design/road.ts';
import { choices } from '../scripts/map-maker/trials.ts';
import { legs } from '../scripts/map-maker/write-leg.ts';
import { active } from '../scripts/map-maker/styles.ts';
it('uses a mapped place and its own climate band', () => {
  const m = madeUp('town'), d = design(m, plain(m), choices('now')), plan = legs(m, d, 'test');
  m.styles = [{ id: 'elm', climate: { rain: 350 } }];
  expect(plan.spec.legs[0].places[0].name).toBe('Elm');
  expect(active(m, d, plan)).toContain('"rain":350');
});
import { homeStyle } from '../src/world/land-homes';
import { habitat } from '../src/world/habitat';
import { forestMix } from '../src/world/forest-mix';
import { homeStyle as oldHome } from './fixtures/map8/land-homes';
import { habitat as oldHabitat } from './fixtures/map8/habitat';
import { forestMix as oldMix } from './fixtures/map8/forest-mix';
it('keeps habitat, roof palettes and forest weights through all districts', () => {
  for (let i = 0; i < 3000; i++) {
    const region = land.REGIONS[i % 12], u = (i % 127) / 127, p = { lon: -124 + i / 300, lat: 49 + u, heightM: i, wet: u };
    expect(homeStyle(region, u, 1 - u)).toEqual(oldHome(region, u, 1 - u));
    expect(habitat(region, u, i, u > .5)).toEqual(oldHabitat(region, u, i, u > .5));
    expect(forestMix(p)).toEqual(oldMix(p));
  }
});
