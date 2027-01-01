import {execFileSync} from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { carriagewayLayout, twoWayLaneCentres, twoWayLayout } from '../src/world/carriageway';
import { applyLaneSurvey, eastHasExtra, westWidth } from '../src/world/lane-survey';
import { registerJoinedRoute } from '../src/world/route-sections';
import { WorldRoute, type RoutePackage } from '../src/world/route';

function surveyed(section: string) {
  const root = 'assets/geodata/hwy1-' + section + '/world/';
  const file = JSON.parse(readFileSync(root + 'route-manifest.json', 'utf8')).route.url.split('/').pop();
  const data: RoutePackage = JSON.parse(readFileSync(root + file, 'utf8'));
  const positions = data.points.map(({width: _width, ...point}) => point);
  applyLaneSurvey(data);
  expect(data.points.map(({width: _width, ...point}) => point)).toEqual(positions);
  return new WorldRoute(data);
}

it('assigns the third lane and the yellow centre to the mapped direction on the joined road', () => {
  const route = surveyed('golden-banff');
  const id = 'survey-joined-test';
  registerJoinedRoute(id, [{routeId: route.id, startM: 806000, endM: 806000 + route.length, offsetM: 806000}]);
  const s = 26500;
  expect(route.twoWayAt(s)).toBe(true);
  const width = route.sample(s).width;
  expect(width).toBeCloseTo(12.6);
  expect(eastHasExtra(route, s)).toBe(false);
  const east = eastHasExtra({id}, s + 806000);
  expect(east).toBe(false);
  const lanes = twoWayLaneCentres(width, east);
  expect(lanes.ours).toHaveLength(1);
  expect(lanes.theirs).toHaveLength(2);
  expect(lanes.centreLineM).toBeGreaterThan(0);
  expect(twoWayLayout(width, east).dividersM[0]).toBeLessThan(0);
  expect(eastHasExtra(route, 30000)).toBe(true);
  expect(westWidth(route, 121800, 9)).toBeCloseTo(12.6);
});

it('allows a single lane per carriageway at a split, with room for both directions at each end', () => {
  const route = surveyed('cache-creek-kamloops');
  expect(route.twoWayAt(50500)).toBe(false);
  expect(carriagewayLayout(route.sample(50500).width).lanes).toBe(1);
  for (const s of [50100,50900]) {
    expect(route.twoWayAt(s)).toBe(true);
    expect(route.sample(s).width).toBeGreaterThanOrEqual(9);
  }
});


it('regenerates lane counts from the corrected route and places the North Vancouver westbound taper at its surveyed transition',()=>{
  execFileSync(process.execPath,['--experimental-strip-types','scripts/hwy1/lane-survey.mjs','--check'],{encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
  const road={id:'nrn-bc-hope-offline-v1'};
  expect(westWidth(road,20945,9)).toBeCloseTo(12.6);
  expect(westWidth(road,20955,9)).toBeCloseTo(12.4);
  expect(westWidth(road,21125,9)).toBeCloseTo(9);
  for(let s=20945;s<21125;s+=5)expect(Math.abs(westWidth(road,s+5,9)-westWidth(road,s,9))).toBeLessThanOrEqual(.100001);
},70000);
