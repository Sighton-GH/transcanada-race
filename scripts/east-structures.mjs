import {config,legsFile} from './route-input.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { buildStructures } from './highway-structures.mjs';
import { routeProjector } from './corridor-sections.mjs';
import { correctedRoute } from './hwy1/corrected-route.mjs';

const url = 'https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&outputFormat=json&srsName=EPSG:4326&typeName=pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP&count=20000&bbox=49.2,-121.55,51.8,-116.2,urn:ogc:def:crs:EPSG::4326';
const licence = 'Contains information licensed under the Open Government Licence – British Columbia (MOT_ROAD_STRUCTURE_SP).';
const survey=config.structureSurvey??{},source=survey.source;
export const output = 'src/world/generated/east-structures.ts';
const read = path => JSON.parse(readFileSync(path));
/** The legs beyond Hope on the mapped line, which is where the game draws the road. */
export function routes() {
  return read(legsFile).legs.filter(l=>!survey.exclude?.includes(l.id)).map(({ world }) =>
    correctedRoute(read(world + '/' + basename(read(world + '/route-manifest.json').route.url))));
}
export function inventory() { return JSON.parse(gunzipSync(readFileSync(source))); }
export function roads() { return JSON.parse(gunzipSync(readFileSync(config.roads))).ways; }

export function compile() {
  const data = inventory(), ways = roads();
  const decks = {};
  for (const route of routes()) {
    const project = routeProjector(route, 200);
    const { overpasses } = buildStructures(data, route);
    const numbered = new Map();
    for (const o of overpasses) {
      if (survey.railPattern&&new RegExp(survey.railPattern,"i").test(o.name)) o.kind = 'rail';
      // One structure number can hold a bridge for each direction of the road above (Afton, West and East).
      const nth = (numbered.get(o.id) ?? 0) + 1;
      numbered.set(o.id, nth);
      if (nth > 1) o.id += '-' + nth;
    }
    // Paired Highway 1 bores in Banff. Keep the existing twin boxes where
    // the route already supplies tunnel stations, one earth deck elsewhere.
    const wildlife = [];
    for (const w of ways) {
      if (w.tags.tunnel !== 'yes' || !survey.wildlifeRef||!w.tags.ref?.split(';').includes(survey.wildlifeRef) || w.points[0][1] < (survey.wildlifeMinLon??-180)) continue;
      const ends = [w.points[0], w.points.at(-1)].map(([lat, lon]) => project({ lat, lon }));
      if (ends.some(p => !p || p.distance > 130)) continue;
      const [a,b] = ends.map(p => p.chainage).sort((x,y) => x-y);
      const mid = Math.round((a+b)/2);
      if (wildlife.some(s => Math.abs(s-mid)<80)) continue;
      wildlife.push(mid);
      if (route.points.some(p => p.structure === 'tunnel' && Math.abs(p.chainage-mid)<80)) continue;
      overpasses.push({ id: 'osm-'+w.id, name: survey.wildlifeName??'Wildlife crossing', structureNumber: String(w.id),
        kind: 'road', chainageM: mid, skewDeg: 90, lengthM: null, widthM: Math.round(b-a),
        alongFromM: Math.round(a), alongToM: Math.round(b), status: 'modelled' });
    }
    decks[route.id] = overpasses.sort((a,b)=>a.chainageM-b.chainageM);
  }
  return `// scripts/east-structures.mjs • ${licence} © OpenStreetMap contributors, ODbL 1.0
import type { OverpassSpec } from '../highway-structures';
export const eastDecks: Readonly<Record<string, readonly OverpassSpec[]>> = ${JSON.stringify(decks,null,2)};
`;
}
if (import.meta.url === 'file://' + process.argv[1]) {
  if (process.argv[2] === 'fetch') {
    const response = await fetch(url);
    if (!response.ok) throw Error(String(response.status));
    const data = await response.json();
    if (data.numberMatched !== data.features.length) throw Error('Incomplete inventory');
    const projections = routes().map(r => routeProjector(r, 200));
    const features = data.features.filter(f => f.geometry.coordinates.some(([lon,lat]) =>
      projections.some(project => project({lat,lon})?.distance < 180)));
    writeFileSync(source,gzipSync(JSON.stringify({type:'FeatureCollection',url,licence,features})));
  } else writeFileSync(output,compile());
}
