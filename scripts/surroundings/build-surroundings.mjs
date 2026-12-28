#!/usr/bin/env node
/**
 * Compiles what OpenStreetMap shows beside the highway into land cells the game streams
 * (docs/SURROUNDINGS.md): land cover, water, streets, railways, power lines, buildings beyond the
 * first row and single objects.
 *
 *   node scripts/surroundings/build-surroundings.mjs --extract tcr-surroundings.bin --roadside tcr-roadside.bin
 *
 * Without an extract it reads the Overpass answers already in the repository (450 m, no railways or streets).
 * Data (c) OpenStreetMap contributors, ODbL 1.0. The land cells are a derived database under the same licence.
 */
import {civicKind,enrich} from './civic.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT } from '../osm/roadside-common.mjs';
import { BARRIERS, LAND, STREETS, STREET_HALF_WIDTH_M, THINGS, regionAt } from '../../src/world/land-classes.ts';
import { SHORTEST_LINE_M, railLines } from './rail-lines.mjs';
import { SECTIONS, SectionRoad, CELL_M, STEP_M, areaOf, clampOutline, clipLine, packPoints, readExtract, readRoadsideAnswers, thin } from './land-common.mjs';

export const ATTRIBUTION = 'Land, water, streets, railways and buildings beyond the road: © OpenStreetMap contributors, available under the Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright';
/** How far from the road each kind is kept, metres. */
const REACH = { land: 1500, building: 1000, street: 1300, minorStreet: 1000, rail: 1800, power: 1500, minorLine: 700, barrier: 220, thing: 1500 };
/** The mountain sections draw their ground out to the valley walls. */
import {config,offsets} from '../route-input.mjs';
const WIDE=new Set(config.wide??[]);
/** What the signs call the highway itself. */
const MAIN_REFS=new Set(config.mainRefs);
const START_M=offsets();
if (SECTIONS.some(section => START_M[section.id] === undefined)) throw new Error('A road section has no place in the race');

/** Land worked in fields: its record also says the crop, the bearing of its sides (hundredths of a radian), a number of its own and its size in hectares. */
const FARMED = new Set([LAND.pasture, LAND.field, LAND.orchard, LAND.vineyard, LAND.nursery, LAND.greenhouses]);
const hashId = id => { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h & 65535; };
/** The bearing (0 to a right angle) most of an area's outline runs along or square to. */
function mainBearing(lines) {
  const share = new Float64Array(90);
  for (const l of lines) for (let i = 1; i < l.length; i++) { const dx = l[i][0] - l[i - 1][0], dz = l[i][1] - l[i - 1][1], d = Math.hypot(dx, dz), a = ((Math.atan2(dz, dx) * 180 / Math.PI) % 90 + 90) % 90; for (let k = -2; k <= 2; k++) share[(Math.floor(a) + k + 90) % 90] += d * (3 - Math.abs(k)); }
  return (share.indexOf(Math.max(...share)) + .5) * Math.PI / 180;
}
const number = value => { const m = /^\s*(\d+(?:\.\d+)?)/.exec(value ?? ''); return m ? Number(m[1]) : undefined; };

/** The land class of an area's tags, or 0. */
export function landClass(t) {
  const use = t.landuse, nature = t.natural, play = t.leisure, crop = `${t.crop ?? ''} ${t.produce ?? ''} ${t.trees ?? ''}`;
  if (nature === 'water' || t.waterway === 'riverbank' || use === 'reservoir' || (use === 'basin' && t.basin !== 'infiltration')) return LAND.water;
  if (nature === 'wetland') return LAND.wetland;
  if (nature === 'wood' || use === 'forest') return t.leaf_type === 'broadleaved' ? LAND.broadleafWood : t.leaf_type === 'needleleaved' ? LAND.coniferWood : LAND.wood;
  if (use === 'logging') return LAND.scrub;
  if (nature === 'scrub' || nature === 'heath') return LAND.scrub;
  if (nature === 'grassland' || nature === 'fell' || nature === 'tundra') return LAND.grassland;
  if (use === 'meadow' || use === 'animal_keeping') return LAND.pasture;
  if (use === 'orchard') return LAND.orchard;
  if (use === 'vineyard') return LAND.vineyard;
  if (use === 'plant_nursery') return LAND.nursery;
  if (use === 'greenhouse_horticulture') return LAND.greenhouses;
  if (use === 'farmland' || use === 'allotments') return /grass|hay|pasture/.test(crop) ? LAND.pasture : LAND.field;
  if (use === 'farmyard') return LAND.farmyard;
  if (t.amenity==='school'||t.amenity==='college')return LAND.civic;
  if (play==='playground')return LAND.lawn;
  if (t.industrial==='sawmill'||t.industrial==='port'||t.power==='plant'||t.power==='substation')return LAND.industrial;
  if (play === 'pitch' || play === 'track') return LAND.pitch;
  if (play === 'park' || play === 'golf_course' || play === 'garden' || play === 'stadium' || use === 'grass' || use === 'village_green' || use === 'recreation_ground' || use === 'cemetery') return LAND.lawn;
  if (t.amenity === 'parking') return t.parking === 'underground' || t.parking === 'multi-storey' ? 0 : LAND.parking;
  if (use === 'residential') return LAND.residential;
  if (use === 'commercial' || use === 'retail') return LAND.commercial;
  if (use === 'railway') return LAND.railyard;
  if (use === 'industrial' || use === 'depot' || use === 'port' || use === 'military') return LAND.industrial;
  if (use === 'education' || use === 'institutional' || use === 'religious') return LAND.civic;
  if (use === 'quarry' || use === 'landfill' || use === 'construction' || use === 'brownfield') return LAND.bare;
  if (use === 'greenfield') return LAND.grassland;
  if (nature === 'sand' || nature === 'beach' || nature === 'shingle' || nature === 'mud') return LAND.sand;
  if (nature === 'bare_rock' || nature === 'scree' || nature === 'rock') return LAND.rock;
  if (nature === 'glacier') return LAND.glacier;
  if (t.aeroway === 'aerodrome') return LAND.airfield;
  if (t.aeroway === 'runway' || t.aeroway === 'taxiway' || t.aeroway === 'apron') return LAND.parking;
  return 0;
}
/** Which crop the map names, as the game's own words, or ''. */
export function namedCrop(t) {
  const c = `${t.crop ?? ''} ${t.produce ?? ''}`.toLowerCase();
  return /blueberr/.test(c) ? 'blueberry' : /raspberr/.test(c) ? 'raspberry' : /cranberr/.test(c) ? 'cranberry' : /corn|maize/.test(c) ? 'corn' : /alfalfa|lucerne/.test(c) ? 'alfalfa' : /hay|grass/.test(c) ? 'hay' : /wheat|barley|oat|grain|cereal/.test(c) ? 'grain' : /vegetable|potato|cabbage|lettuce/.test(c) ? 'vegetables' : '';
}
/** Which of the game's barriers one of the map's is (BARRIERS), or -1 for what the highway's own barriers already stand for. */
export function barrierOf(t) {
  const b = t.barrier;
  if (t.wall === 'noise_barrier' || b === 'noise_barrier') return BARRIERS.noiseWall;
  if (b === 'retaining_wall') return BARRIERS.retainingWall;
  if (b === 'wall' || b === 'city_wall') return BARRIERS.wall;
  if (b === 'hedge') return BARRIERS.hedge;
  if (b === 'fence') return /wood|board|panel|concrete/.test(`${t.fence_type ?? ''} ${t.material ?? ''}`) ? BARRIERS.boardFence : /rail|wire|barbed|pole/.test(t.fence_type ?? '') && t.fence_type !== 'railing' ? BARRIERS.railFence : BARRIERS.chainLink;
  return -1;
}
/** The parts of a line of poles that reach into a box: whole spans, no new points at its edge. */
function clipToPoints(points, x0, z0, x1, z1) {
  const out = []; let now = null;
  for (let k = 0; k < points.length; k++) { const inside = p => p && p[0] >= x0 && p[0] < x1 && p[1] >= z0 && p[1] < z1; if (inside(points[k]) || inside(points[k + 1]) || inside(points[k - 1])) { if (!now) out.push(now = []); now.push(points[k]); } else now = null; }
  return out.filter(p => p.length > 1);
}
/** [kind, half width] of a street, or null for what the game does not draw on the ground. */
export function streetOf(t) {
  const h = t.highway;
  if (!h || /_link$/.test(h) || h === 'motorway' || t.tunnel === 'yes' || t.tunnel === 'building_passage' || t.covered === 'yes' || t.bridge === 'yes' || /^-/.test(t.layer ?? '')) return null;
  const kind = /^(trunk|primary|secondary|tertiary)$/.test(h) ? STREETS.major : /^(residential|unclassified|living_street|road)$/.test(h) ? STREETS.minor : h === 'service' ? STREETS.service : h === 'track' ? STREETS.track : -1;
  if (kind < 0) return null;
  const lanes = number(t.lanes), width = number(t.width), gravel = kind === STREETS.track || /gravel|dirt|unpaved|ground|compacted|earth|fine_gravel/.test(t.surface ?? '');
  const half = width ? width / 2 : lanes && lanes > 2 ? lanes * 1.75 : STREET_HALF_WIDTH_M[kind];
  return [kind, Math.min(14, Math.max(1.3, half)), gravel ? 1 : 0];
}

/** Compiles one section; returns its cells as text by name. */
function compileSection(section, extract, trains) {
  const road = new SectionRoad(section), [a0, a1, b0, b1] = road.degrees, startM = START_M[section.id] ?? 0, wide = WIDE.has(section.id), cells = new Map(), counts = {};
  const landReach = wide ? 5200 : REACH.land;
  const cellAt = (i, j) => { const k = `${i},${j}`; let c = cells.get(k); if (!c) { const n = road.nearest((i + .5) * CELL_M, (j + .5) * CELL_M, CELL_M * 1.5); if (!n) return null; cells.set(k, c = { i, j, region: regionAt(startM + n.station.s), land: [], streets: [], rails: [], rivers: [], power: [], buildings: [], things: [] }); } return c; };
  const inBox = item => item.outlines.some(o => o.some(([a, b]) => a > a0 && a < a1 && b > b0 && b < b1));
  /** Outlines on the section's plan, or null when nothing of them is within reach. */
  const placed = (item, reach) => {
    if (!inBox(item)) return null;
    const lines = item.outlines.map(o => o.map(([a, b]) => road.place(a, b)));
    let near = false;
    for (const l of lines) { for (let k = 0; k < l.length && !near; k++) { const [x, z] = l[k], p = l[Math.min(l.length - 1, k + 1)], n = Math.min(60, Math.max(1, Math.ceil(Math.hypot(p[0] - x, p[1] - z) / 300))); for (let t = 0; t < n && !near; t++) near = !!road.nearest(x + (p[0] - x) * t / n, z + (p[1] - z) * t / n, reach); } if (near) break; }
    return near ? lines : null;
  };
  const boxOf = lines => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const l of lines) for (const [x, z] of l) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0, x1, z0, z1]; };
  const eachCell = (lines, pad, f) => { const [x0, x1, z0, z1] = boxOf(lines); for (let i = Math.floor((x0 - pad) / CELL_M); i <= Math.floor((x1 + pad) / CELL_M); i++) for (let j = Math.floor((z0 - pad) / CELL_M); j <= Math.floor((z1 + pad) / CELL_M); j++) f(i, j, i * CELL_M, j * CELL_M); };
  const count = (k, n = 1) => { counts[k] = (counts[k] ?? 0) + n; };

  // ---- Areas -----------------------------------------------------------------------------------
  const land = [];
  for (const item of extract.groups.land) {
    const t=item.tags;
    const event=t.natural==='avalanche_path'||t.hazard==='avalanche'?'slide':
      ['burnt','burned'].includes(t.natural)||t.fire==='yes'||t.burn_date?'burn':
      ['clearcut','logging'].includes(t.landuse)||t.harvest==='clearcut'||t.harvest_date?'cut':'';
    const year=String(t.burn_date??t.harvest_date??t.start_date??'').match(/^\d{4}/)?.[0];
    const epoch=Number(String(extract.made).slice(0,4));
    if(event&&year&&Number(year)>epoch)continue;
    const age=year?Math.max(0,epoch-Number(year)):0;
    const kind = event?LAND.wood:landClass(t); if (!kind) continue;
    const lines = placed(item, landReach); if (!lines) continue;
    const size = Math.abs(lines.reduce((sum, l, k) => sum + (item.roles[k] === 'i' ? -1 : 1) * Math.abs(areaOf(l)), 0));
    if (size < 60) continue;
    land.push({ eventYear:event?Number(year??1):0, kind, size: item.roles ? Math.max(size, (b => (b[1] - b[0]) * (b[3] - b[2]) * .3)(boxOf(lines))) : size, lines: lines.map(l => thin(l, kind === LAND.water ? .8 : 1.2)), ...(event?{farm:[event,0,hashId(item.id),age||0]}:FARMED.has(kind) ? { farm: [namedCrop(item.tags), Math.round(mainBearing(lines) * 100), hashId(item.id), Math.round(size / 1000) / 10, ...boxOf(lines).map(Math.round)] } : {}), id: item.id });
  }
  // Large areas first, what lies on them after; water last of all.
  land.sort((a, b) => Number(a.kind === LAND.water) - Number(b.kind === LAND.water) || a.eventYear-b.eventYear || b.size - a.size || (a.id < b.id ? -1 : 1));
  for (const area of land) eachCell(area.lines, 0, (i, j, x, z) => {
    // Areas are cut half a map square past the cell, so that a cell's edge texels see what lies beyond.
    const cut = area.lines.map(l => clampOutline(l, x - 32, z - 32, x + CELL_M + 32, z + CELL_M + 32)).filter(l => l.length > 1 && !(l.every(p => p[0] === x + CELL_M + 32) || l.every(p => p[1] === z - 32) || l.every(p => p[1] === z + CELL_M + 32)));
    if (!cut.length) return;
    // What only touches the edge leaves nothing inside.
    if (Math.abs(cut.reduce((s, l) => s + Math.abs(areaOf([...l, l[0]])), 0)) < 30) return;
    const cell = cellAt(i, j); if (!cell) return;
    cell.land.push([area.kind, cut.map(l => packPoints(l, x, z)), ...(area.farm ?? [])]); count('areas');
  });

  // ---- Lines -----------------------------------------------------------------------------------
  const lines = (points, pad, tolerance, add) => { const l = thin(points, tolerance); eachCell([l], pad, (i, j, x, z) => { const parts = clipLine(l, x - pad, z - pad, x + CELL_M + pad, z + CELL_M + pad); if (!parts.length) return; const cell = cellAt(i, j); if (cell) for (const part of parts) { const packed = packPoints(part, x, z); if (packed.length > 2) add(cell, packed); } }); };
  for (const item of extract.groups.streets) {
    const s = streetOf(item.tags); if (!s) continue;
    const at = placed(item, s[0] === STREETS.major ? REACH.street : REACH.minorStreet); if (!at) continue;
    // The highway itself is drawn from the game's own road: leave out ways that run along it.
    if (s[0] === STREETS.major && (item.tags.ref ?? '').split(';').some(ref => MAIN_REFS.has(ref.trim()))) continue;
    const beside = at[0].filter(p => road.nearest(p[0], p[1], 16)).length;
    if (beside > 2 && beside > at[0].length * .5) continue;
    for (const line of offHighway(at[0], road)) lines(line, 24, .5, (cell, packed) => { cell.streets.push([s[0], Math.round(s[1] * 10), s[2], packed, ...(item.tags.lit === 'yes' ? [1] : [])]); count('streets'); });
  }
  for (const item of extract.groups.water) {
    // Rivers are drawn from their areas; the lines give the brooks, ditches and canals that have none.
    const t = item.tags, half = t.waterway === 'canal' ? (number(t.width) ?? 6) / 2 : t.waterway === 'stream' ? Math.min(4, (number(t.width) ?? 2.4) / 2) : t.waterway === 'ditch' || t.waterway === 'drain' ? .9 : 0;
    if (!half || t.tunnel || t.intermittent === 'yes') continue;
    const at = placed(item, REACH.minorStreet); if (!at) continue;
    for (const l of at) lines(l, 24, .6, (cell, packed) => { cell.rivers.push([Math.round(half * 10), packed]); count('brooks'); });
  }
  for (const item of extract.groups.rail) {
    const t = item.tags; if (t.railway === 'platform' || t.railway === 'subway' || t.tunnel === 'yes') continue;
    const at = placed(item, REACH.rail); if (!at) continue;
    const track = trains.of.get(item.id), runs = track && trains.lines[track.line] >= SHORTEST_LINE_M;
    for (const l of at) {
      const line = thin(l, .3), along = [0]; for (let k = 1; k < line.length; k++) along.push(along[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
      /** Metres along the whole line of a point on this track. */
      const placeOf = ([x, z]) => { let best = Infinity, s = 0; for (let k = 1; k < line.length; k++) { const [ax, az] = line[k - 1], dx = line[k][0] - ax, dz = line[k][1] - az, n = dx * dx + dz * dz || 1, u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / n)), d = Math.hypot(ax + dx * u - x, az + dz * u - z); if (d < best) { best = d; s = along[k - 1] + (along[k] - along[k - 1]) * u; } } return Math.round((track.from + (track.to - track.from) * s / along.at(-1)) * 10) / 10; };
      eachCell([line], 24, (i, j, x, z) => { for (const part of clipLine(line, x - 24, z - 24, x + CELL_M + 24, z + CELL_M + 24)) { const packed = packPoints(part, x, z), cell = packed.length > 2 && cellAt(i, j); if (!cell) continue; cell.rails.push([t.service ? 1 : 0, t.bridge ? 1 : 0, packed, ...(runs ? [track.line, placeOf(part[0]), placeOf(part.at(-1))] : [])]); count('rails'); } });
    }
  }
  for (const item of extract.groups.power) {
    const t = item.tags, small = t.power === 'minor_line', phone = t.power !== 'line' && !small; if (t.power === 'substation' || t.power === 'cable') continue;
    const at = placed(item, small || phone ? REACH.minorLine : REACH.power); if (!at) continue;
    // Pylons stand at the line's own points: none may be left out.
    for (const l of at) eachCell([l], 24, (i, j, x, z) => { for (const part of clipLine(l, x - 24, z - 24, x + CELL_M + 24, z + CELL_M + 24)) { const cell = cellAt(i, j); if (cell) { cell.power.push([Math.round(small ? 25 : phone ? 0 : Math.max(41, (number(t.voltage) ?? 60000) / 1000)), packPoints(part, x, z)]); count('power'); } } });
  }

  // ---- Wooden poles with their wires, fences and walls beside the road (the roadside extract) --------
  for (const item of extract.groups.wires ?? []) {
    const t = item.tags; if (t.power === 'line') continue;
    const at = placed(item, REACH.minorLine); if (!at) continue;
    const marks = item.digits, sure = marks && [...marks].filter(d => d === '1').length >= Math.max(2, marks.length * .5);
    // Where the map gives the poles they stand there; where it gives only the way of the line, one every 45 m.
    const line = at[0], poles = sure ? line.filter((_, k) => marks[k] === '1' || k === 0 || k === line.length - 1) : line.flatMap((p, k) => { if (!k) return [p]; const q = line[k - 1], n = Math.max(1, Math.round(Math.hypot(p[0] - q[0], p[1] - q[1]) / 45)); return Array.from({ length: n }, (_, i) => [q[0] + (p[0] - q[0]) * (i + 1) / n, q[1] + (p[1] - q[1]) * (i + 1) / n]); });
    if (poles.length < 2) continue;
    eachCell([poles], 60, (i, j, x, z) => { for (const part of clipToPoints(poles, x - 60, z - 60, x + CELL_M + 60, z + CELL_M + 60)) { const cell = cellAt(i, j); if (cell) { cell.power.push([t.power === 'minor_line' ? 25 : 0, packPoints(part, x, z)]); count('poleLines'); } } });
  }
  for (const item of extract.groups.barriers ?? []) {
    const kind = barrierOf(item.tags); if (kind < 0) continue;
    const at = placed(item, REACH.barrier); if (!at) continue;
    const high = number(item.tags.height) ?? 0;
    lines(at[0], 0, .25, (cell, packed) => { (cell.barriers ??= []).push([kind, Math.round(high * 10), packed]); count('barriers'); });
  }

  // ---- Buildings and single things -------------------------------------------------------------
  for (const item of extract.groups.buildings) {
    const at = placed(item, REACH.building); if (!at) continue;
    const ring = thin(at[0], .4), [x0, x1, z0, z1] = boxOf([ring]), x = (x0 + x1) / 2, z = (z0 + z1) / 2, near = road.nearest(x, z, REACH.building);
    // Buildings within 240 m stand in the roadside file already (docs/OSM-ROADSIDE.md).
    if (!near || near.distance < (config.buildingCutoffM??12)) continue;
    const size = Math.abs(areaOf(ring)); if (size < 24 || size > 60000) continue;
    const cell = cellAt(Math.floor(x / CELL_M), Math.floor(z / CELL_M)); if (!cell) continue;
    const r = rectangle(ring), t = item.tags, b = t.building, levels = number(t['building:levels']), height = number(t.height) ?? (levels ? levels * 3.1 + 1.2 : 0);
    const kind = /^(house|detached|semidetached_house|bungalow|cabin|static_caravan|farm|terrace|residential)$/.test(b) ? 1 : /^(barn|farm_auxiliary|cowshed|stable|sty|poultry_house)$/.test(b) ? 2 : b === 'greenhouse' ? 3 : b === 'silo' || b === 'storage_tank' ? 4 : /^(apartments|office|hotel|hospital|dormitory)$/.test(b) ? 5 : /^(industrial|warehouse|commercial|retail|supermarket|manufacture|hangar)$/.test(b) ? 6 : 0;
    cell.buildings.push([Math.round((r.x - cell.i * CELL_M) / STEP_M), Math.round((r.z - cell.j * CELL_M) / STEP_M), Math.round(r.half * 2 / STEP_M), Math.round(r.wide * 2 / STEP_M), Math.round(r.angle * 100), Math.round(height * 10), kind]); count('buildings');
  }
  for (const item of extract.groups.points) {
    const t = item.tags, m = t.man_made, kind = m === 'silo' || m === 'bunker_silo' ? THINGS.silo : m === 'storage_tank' ? THINGS.tank : m === 'water_tower' ? THINGS.waterTower : m === 'chimney' ? THINGS.chimney : m === 'mast' || m === 'communications_tower' || (m === 'tower' && t['tower:type'] !== 'observation') ? THINGS.mast : t.power === 'tower' || t.power === 'portal' ? THINGS.pylon : t.natural === 'tree' ? THINGS.tree : t.highway === 'street_lamp' ? THINGS.lamp : t.railway === 'station' ? THINGS.station : t.emergency==='fire_hydrant'?THINGS.hydrant:['waste_basket','waste_disposal'].includes(t.amenity)?THINGS.bin:t.highway==='bus_stop'||t.public_transport==='platform'&&t.bus==='yes'?THINGS.bus:t.highway==='stop'?THINGS.stop:t.highway==='traffic_signals'||t.crossing==='traffic_signals'?THINGS.signal:t.highway==='crossing'?THINGS.crossing:civicKind(t);
    if (kind < 0 || !inBox(item)) continue;
    const all = item.outlines[0].map(([a, b]) => road.place(a, b)), [x0, x1, z0, z1] = boxOf([all]), x = (x0 + x1) / 2, z = (z0 + z1) / 2, near = road.nearest(x, z, REACH.thing);
    // Lamps of the highway itself stand just behind its shoulder.
    if (!near || kind<THINGS.hydrant&&near.distance < (kind === THINGS.lamp ? near.station.w / 2 + 1 : 14)) continue;
    const cell = cellAt(Math.floor(x / CELL_M), Math.floor(z / CELL_M)); if (!cell) continue;
    const timed=kind===THINGS.signal;
    const period=number(t['traffic_signals:cycle_time']??t.cycle_time);
    const shift=Number.parseFloat(t['traffic_signals:offset']);
    const green=number(t['traffic_signals:green_time']);
    const amber=number(t['traffic_signals:yellow_time'])??3;
    cell.things.push([kind, Math.round((x - cell.i * CELL_M) / STEP_M), Math.round((z - cell.j * CELL_M) / STEP_M), timed?Math.round(period??0):Math.round((number(t.height) ?? 0) * 10), timed?Math.round(Number.isFinite(shift)?shift:0):Math.round(Math.max(x1 - x0, z1 - z0) * 10),...(timed&&green?[green,amber]:[])]); count('things');
  }
  const files = {};
  for (const cell of [...cells.values()].sort((a, b) => a.i - b.i || a.j - b.j)) {
    if (!cell.land.length && !cell.streets.length && !cell.rails.length && !cell.buildings.length && !cell.things.length) continue;
    const { i, j, ...rest } = cell; files[`${i},${j}`] = JSON.stringify({ schema: 'tcr-land-cell/1', i, j, ...rest });
  }
  return { routeId: road.routeId, files, counts, lit: litStretches(extract, road, startM, inBox), poles: poleStretches(section, extract, road, inBox) };
}

/** A street without the stretch where it crosses the highway; one that ends at the highway keeps its end. */
function offHighway(line, road) {
  const dense = [line[0]]; for (let i = 1; i < line.length; i++) { const [ax, az] = line[i - 1], [bx, bz] = line[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 12)); for (let k = 1; k <= n; k++) dense.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); }
  if (!dense.some(p => road.nearest(p[0], p[1], 60))) return [line];
  const clear = dense.map(p => { const n = road.nearest(p[0], p[1], 60); return !n || n.distance > n.station.w / 2 + 14 + road.otherSide(n.station, p); }), first = clear.indexOf(true), last = clear.lastIndexOf(true), out = [];
  if (first < 0) return [];
  let now = [];
  dense.forEach((p, i) => { const crossing = i > first && i < last && !clear[i]; if (crossing) { if (now.length > 1) out.push(now); now = []; } else { const n = road.nearest(p[0], p[1], 60); if (!n || n.distance > n.station.w / 2 + 1 + road.otherSide(n.station, p)) now.push(p); } });
  if (now.length > 1) out.push(now);
  return out;
}
/**
 * Stretches of the highway with street lamps: where the map marks it lit, and through the interchanges of
 * the towns and cities (docs/SURROUNDINGS.md), where the map says nothing either way.
 */
const LIT_AT_INTERCHANGES = new Set(config.litRegions??[]);
function litStretches(extract, road, startM, inBox) {
  const marks = [], add = (a, b) => marks.push([Math.max(0, Math.round(a)), Math.min(Math.round(road.length), Math.round(b))]);
  for (const item of extract.groups.streets) {
    const t = item.tags, link = t.highway === 'motorway_link' || t.highway === 'trunk_link', main = t.highway === 'motorway' || t.highway === 'trunk';
    if ((!link && !(main && t.lit === 'yes')) || t.lit === 'no' || !inBox(item)) continue;
    const at = item.outlines[0].map(([a, b]) => road.place(a, b)).map(p => road.nearest(p[0], p[1], link ? 90 : 45)).filter(Boolean).map(n => n.station.s); if (!at.length) continue;
    const from = Math.min(...at), to = Math.max(...at);
    if (main) { if (at.length > 1) add(from, to); } else if (LIT_AT_INTERCHANGES.has(regionAt(startM + from)) || (config.litIntervalsM??[]).some(([a,b])=>startM+from>a&&startM+from<b)) add(from - 120, to + 120);
  }
  const out = []; for (const [a, b] of marks.sort((p, q) => p[0] - q[0])) { const last = out.at(-1); if (last && a <= last[1] + 150) last[1] = Math.max(last[1], b); else out.push([a, b]); }
  return out.filter(([a, b]) => b - a > 60);
}
/** Stretches where a line of wooden poles was seen beside the road on 23 December 2026 (docs/SURROUNDINGS.md): race km from, to, and side (1 right). They win over the rule. */
const SEEN_POLES = [[190.4, 192.2, -1], [234.6, 236.9, 1], [309, 311, 1], [313.4, 316.9, 1]];
/**
 * Stretches of the undivided highway that a line of wooden poles follows (docs/SURROUNDINGS.md): from
 * building to building where they stand within 260 m of the road and no more than 1.8 km apart, on the
 * side with more of them. The map gives too few of these poles to place them from it. [from, to, side]
 */
function poleStretches(section, extract, road, inBox) {
  if (config.skipPoleLegs?.includes(section.id)) return [];
  const homes = [];
  for (const item of extract.groups.buildings) {
    if (!inBox(item)) continue; const [lat, lon] = item.outlines[0][0], [x, z] = road.place(lat, lon), near = road.nearest(x, z, 260); if (!near) continue;
    const i = road.stations.indexOf(near.station), a = road.stations[Math.max(0, i - 1)], b = road.stations[Math.min(road.stations.length - 1, i + 1)]; homes.push([near.station.s, (x - near.station.x) * (b.z - a.z) - (z - near.station.z) * (b.x - a.x) > 0 ? 1 : -1]);
  }
  homes.sort((a, b) => a[0] - b[0]); const out = [];
  for (const [s, side] of homes) { const last = out.at(-1); if (last && s - last[1] <= 1800) { last[1] = s; last[2] += side; last[3]++; } else out.push([s, s, side, 1]); }
  const made = out.filter(([a, b, , n]) => n > 3 && b - a > 250).map(([a, b, side]) => [Math.max(0, Math.round(a - 80)), Math.round(Math.min(road.length, b + 80)), side >= 0 ? 1 : -1]);
  const seen = SEEN_POLES.map(([from, to, side]) => [Math.round(from * 1000 - START_M[section.id]), Math.round(to * 1000 - START_M[section.id]), side]).filter(([from, to]) => from >= 0 && to <= road.length);
  return [...made.flatMap(run => { let parts = [run]; for (const [from, to] of seen) parts = parts.flatMap(([a, b, side]) => to <= a || from >= b ? [[a, b, side]] : [[a, from, side], [to, b, side]]).filter(([a, b]) => b - a > 60); return parts; }), ...seen].sort((a, b) => a[0] - b[0]);
}
/** The tightest rectangle round a footprint. */
function rectangle(ring) {
  let best = null;
  for (let i = 1; i < ring.length; i++) {
    const dx = ring[i][0] - ring[i - 1][0], dz = ring[i][1] - ring[i - 1][1], size = Math.hypot(dx, dz); if (size < 1.2) continue;
    const ux = dx / size, uz = dz / size; let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const [x, z] of ring) { const l = x * ux + z * uz, w = z * ux - x * uz; l0 = Math.min(l0, l); l1 = Math.max(l1, l); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
    const area = (l1 - l0) * (w1 - w0); if (best && best.area <= area) continue;
    const l = (l0 + l1) / 2, w = (w0 + w1) / 2, turned = w1 - w0 > l1 - l0, angle = Math.atan2(uz, ux) + (turned ? Math.PI / 2 : 0);
    best = { area, x: l * ux - w * uz, z: l * uz + w * ux, half: Math.max(l1 - l0, w1 - w0) / 2, wide: Math.min(l1 - l0, w1 - w0) / 2, angle: ((angle % Math.PI) + Math.PI) % Math.PI };
  }
  return best ?? { x: ring[0][0], z: ring[0][1], half: 3, wide: 3, angle: 0 };
}

export function main(args = process.argv.slice(2)) {
  const at = args.indexOf('--extract'), path = at >= 0 ? args[at + 1] : existsSync(resolve(ROOT, 'assets/geodata/surroundings/tcr-surroundings.bin')) ? 'assets/geodata/surroundings/tcr-surroundings.bin' : null;
  const extract = path ? readExtract(path) : readRoadsideAnswers(), index = {}, lamps = {}, poles = {}, only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  if(config.forestExtract){
    const mapped=readExtract(config.forestExtract).groups;
    for(const key of ['land','water','streets']){
      const present=new Map(extract.groups[key].map(item=>[item.id,item]));
      for(const item of mapped[key]??[]){
        const existing=present.get(item.id);
        if(existing)existing.tags={...existing.tags,...item.tags};
        else {extract.groups[key].push(item);present.set(item.id,item);}
      }
    }
  }
  if (path&&(config.includeRoadsideAnswers||config.furniture||args.includes('--furniture'))&&existsSync(resolve(ROOT,'assets/geodata/osm-roadside'))) for (const item of readRoadsideAnswers().groups.points) extract.groups.points.push(item);
  const beside = args.indexOf('--roadside'); if (beside >= 0) { const more = readExtract(args[beside + 1]); Object.assign(extract.groups, { wires: more.groups.wires, barriers: more.groups.barriers }); const had = new Set(extract.groups.points.map(p => p.id)); for (const lamp of more.groups.lamps) if (!had.has(lamp.id)) extract.groups.points.push(lamp); }
  enrich(extract,args.includes('--furniture')?args[args.indexOf('--furniture')+1]:config.furniture);
  const trains = railLines(extract.groups.rail ?? []);
  for (const section of SECTIONS) {
    if (only && section.id !== only) continue;
    const { routeId, files, counts, lit, poles: lines } = compileSection(section, extract, trains), folder = join(section.world, 'land'), cells = {}; let bytes = 0;
    mkdirSync(resolve(ROOT, folder), { recursive: true });
    const wanted = new Set();
    for (const [key, text] of Object.entries(files)) {
      const sha256 = createHash('sha256').update(text).digest('hex'), name = `cell-${key.replace(',', '_').replaceAll('-', 'm')}-${sha256.slice(0, 12)}.json`; wanted.add(name);
      writeFileSync(resolve(ROOT, folder, name), text); cells[key] = [sha256, Buffer.byteLength(text)]; bytes += Buffer.byteLength(text);
    }
    for (const old of readdirSync(resolve(ROOT, folder))) if (!wanted.has(old)) unlinkSync(resolve(ROOT, folder, old));
    index[routeId] = cells; lamps[routeId] = lit; poles[routeId] = lines;
    console.log(section.id.padEnd(24), `${Object.keys(cells).length} cells, ${(bytes / 1e6).toFixed(1)} MB`, JSON.stringify(counts));
  }
  if (only) return;
  const module = `// Generated by scripts/surroundings/build-surroundings.mjs from OpenStreetMap (ODbL 1.0; ${extract.source.join(', ')}, ${extract.made}). Do not edit; see docs/SURROUNDINGS.md.\n`
    + `export const LAND_ATTRIBUTION = ${JSON.stringify(ATTRIBUTION)};\n/** Land cells of each section by \`i,j\`: SHA-256 and size of the file. */\nexport const LAND_CELLS: Readonly<Record<string, Readonly<Record<string, readonly [string, number]>>>> = ${JSON.stringify(index).replaceAll('},"', '},\n "')};\n`
    + `/** Stretches of the highway with street lamps, by section (its own chainage, metres). */\nexport const HIGHWAY_LAMPS: Readonly<Record<string, readonly (readonly [number, number])[]>> = ${JSON.stringify(lamps)};\n`
    + `/** Stretches of the undivided highway that a line of wooden poles follows: from, to (metres), and its side (1 right, -1 left). */\nexport const HIGHWAY_POLES: Readonly<Record<string, readonly (readonly [number, number, 1 | -1])[]>> = ${JSON.stringify(poles)};\n`
    + `/** Length in metres of each railway line that carries trains, by its number in the land cells. */\nexport const RAIL_LINES: Readonly<Record<number, number>> = ${JSON.stringify(Object.fromEntries(trains.lines.map((l, k) => [k, Math.round(l)]).filter(([, l]) => l >= SHORTEST_LINE_M)))};\n`;
  writeFileSync(resolve(ROOT, 'src/world/generated/land-cells.ts'), module);
}
if (process.argv[1] && process.argv[1].endsWith('build-surroundings.mjs')) main();
