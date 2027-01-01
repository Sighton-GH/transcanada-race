#!/usr/bin/env node
import {outline,duplicates} from "../../src/world/outline.mjs";
/**
 * Compiles saved OpenStreetMap Overpass responses (scripts/osm/fetch-roadside.mjs) into what the
 * game reads beside the Hope drive, or beside any route with its own config (tools/osm/*.json,
 * with vegetationFile and assetPrefix for routes other than the Hope drive):
 *
 * - planting overrides per 100 m and side, from the land use mapped beside the road
 *   (forest, farmland, residential, parks, water...), written into a generated module;
 * - a roadside file under the world folder with the mapped water beside the road (as lateral
 *   intervals every 10 m of chainage) and the building footprints near the road;
 * - a report with counts and the mapped fuel stations and motorway junctions, for review.
 *
 *   node scripts/osm/build-roadside.mjs build [tools/osm/hope-highway-1-roadside.json]
 *   node scripts/osm/build-roadside.mjs check [tools/osm/hope-highway-1-roadside.json]
 *
 * With no saved responses it writes a module that says so, and the game keeps the modelled
 * planting (tools/vegetation/hope-highway-1.json). See docs/OSM-ROADSIDE.md.
 * Data © OpenStreetMap contributors, ODbL 1.0.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_SCHEMA, CONFIG_SCHEMA, DEFAULT_CONFIG, RAW_SCHEMA, ROOT, RouteLine, RouteProjector, loadJson, metresPerDegree, nad83csrsToWgs84 } from './roadside-common.mjs';
import { correctedRoute } from '../hwy1/corrected-route.mjs';

const DATUM_OPERATION = 'NAD83(CSRS) to WGS 84 (2), EPSG:1946, 1 m stated accuracy (scripts/osm/roadside-common.mjs)';

const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

export function validateConfig(config, route, vegetation) {
  const errors = [], fail = m => errors.push(m);
  if (!isObject(config)) return ['config is not an object'];
  if (config.schema !== CONFIG_SCHEMA) fail(`schema must be ${CONFIG_SCHEMA}`);
  if (route?.id !== config.routeId) fail(`routeId ${config.routeId} does not match the route file (${route?.id})`);
  if (config.assetPrefix !== undefined && !/^[a-z0-9-]+$/.test(config.assetPrefix)) fail('assetPrefix must be lower-case words');
  if (config.vegetationFile !== undefined && typeof config.vegetationFile !== 'string') fail('vegetationFile must name the route\'s tools/vegetation file');
  if (!Array.isArray(config.priority) || !config.priority.length) fail('priority must list the classes');
  for (const name of config.priority ?? []) if (!isObject(config.classes?.[name])) fail(`priority names unknown class ${name}`);
  for (const name of Object.keys(config.classes ?? {})) if (!(config.priority ?? []).includes(name)) fail(`class ${name} is missing from priority`);
  let previous = 0;
  for (const [i, region] of (config.regions ?? []).entries()) {
    if (region.fromM !== previous) fail(`regions[${i}].fromM must be ${previous}`);
    if (!(region.toM > region.fromM)) fail(`regions[${i}].toM must be after fromM`);
    previous = region.toM;
    for (const name of config.priority ?? []) {
      const profile = region.profiles?.[name];
      if (!profile) fail(`regions[${i}] has no profile for ${name}`);
      else if (vegetation && !Object.hasOwn(vegetation.profiles, profile)) fail(`regions[${i}].profiles.${name} names ${profile}, which tools/vegetation does not define`);
    }
  }
  const length = route?.points?.at(-1)?.chainage ?? 0;
  if (previous < length) fail(`regions must reach the route end (${length.toFixed(1)} m)`);
  if (typeof config.attribution !== 'string' || !/OpenStreetMap contributors/.test(config.attribution) || !/ODbL|Open Database License/.test(config.attribution)) fail('attribution must credit OpenStreetMap contributors and name the ODbL');
  return errors;
}

/** Every saved raw chunk, in order. Throws on a file that is not a raw response for this route. */
export function readRaw(config) {
  const dir = resolve(ROOT, config.rawDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(n => /^chunk-\d{3}\.json\.gz$/.test(n)).sort().map(name => {
    const record = JSON.parse(gunzipSync(readFileSync(join(dir, name))).toString('utf8'));
    if (record.schema !== RAW_SCHEMA || record.routeId !== config.routeId || !Array.isArray(record.elements)) throw new Error(`${name} is not a raw OSM response for ${config.routeId}`);
    return { name, ...record };
  });
}

/**
 * Building footprints from other open sources (config.extraBuildings), read from the committed
 * source file and converted to WGS 84 here, so the pit of the pipeline needs only Node.
 * Supported: NRCan automatically extracted building footprints as GeoJSON in NAD83(CSRS),
 * EPSG:4617 (docs/TOWN-BUILDINGS.md), converted by PROJ's "NAD83(CSRS) to WGS 84 (2)".
 */
export function readExtraBuildings(config) {
  return (config.extraBuildings ?? []).map(source => {
    const path = resolve(ROOT, source.file);
    if (!existsSync(path)) throw new Error(`${source.file} is missing (config.extraBuildings)`);
    if (source.format !== 'nrcan-auto-building-geojson-4617') throw new Error(`${source.file}: unknown format ${source.format}`);
    const packed = readFileSync(path), data = JSON.parse(gunzipSync(packed).toString('utf8'));
    if (data.type !== 'FeatureCollection' || data.crs?.properties?.name !== 'EPSG:4617') throw new Error(`${source.file} is not NRCan GeoJSON in EPSG:4617`);
    const buildings = data.features.filter(f => f.geometry?.type === 'Polygon').map(f => ({
      id: f.id, heightmax: f.properties.heightmax,
      ring: f.geometry.coordinates[0].flatMap(([lon, lat]) => { const p = nad83csrsToWgs84(lon, lat); return [p.lon, p.lat]; }),
    }));
    return { ...source, sha256: createHash('sha256').update(packed).digest('hex'), operation: DATUM_OPERATION, buildings };
  });
}

function classOf(tags, config) {
  if (!tags) return null;
  for (const name of config.priority) {
    for (const [key, values] of Object.entries(config.classes[name])) if (values.includes(tags[key])) return name;
  }
  return null;
}

function ringOf(geometry) {
  const ring = (geometry ?? []).filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon));
  return ring.length >= 4 && ring[0].lat === ring.at(-1).lat && ring[0].lon === ring.at(-1).lon ? ring : null;
}

const STRIP = 0.0005;
/** An area for point-in-polygon tests: its segments, bounding box and latitude strips. */
function makeArea(id, cls, lines) {
  const seg = [];
  for (const line of lines) for (let i = 1; i < line.length; i++) seg.push(line[i - 1].lon, line[i - 1].lat, line[i].lon, line[i].lat);
  if (!seg.length) return null;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const strips = new Map();
  for (let i = 0; i < seg.length; i += 4) {
    w = Math.min(w, seg[i], seg[i + 2]); e = Math.max(e, seg[i], seg[i + 2]);
    s = Math.min(s, seg[i + 1], seg[i + 3]); n = Math.max(n, seg[i + 1], seg[i + 3]);
    const a = Math.floor(Math.min(seg[i + 1], seg[i + 3]) / STRIP), b = Math.floor(Math.max(seg[i + 1], seg[i + 3]) / STRIP);
    for (let k = a; k <= b; k++) { let list = strips.get(k); if (!list) strips.set(k, list = []); list.push(i); }
  }
  return { id, cls, seg, strips, bbox: [w, s, e, n] };
}

function insideArea(area, lon, lat) {
  const [w, s, e, n] = area.bbox;
  if (lon < w || lon > e || lat < s || lat > n) return false;
  const list = area.strips.get(Math.floor(lat / STRIP));
  if (!list) return false;
  let inside = false;
  const seg = area.seg;
  for (const i of list) {
    const x1 = seg[i], y1 = seg[i + 1], x2 = seg[i + 2], y2 = seg[i + 3];
    if ((y1 > lat) !== (y2 > lat) && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

class AreaIndex {
  constructor(areas, priority) {
    this.cell = 0.005; this.grid = new Map(); this.rank = new Map(priority.map((p, i) => [p, i]));
    for (const area of areas) {
      const [w, s, e, n] = area.bbox;
      for (let x = Math.floor(w / this.cell); x <= Math.floor(e / this.cell); x++) for (let y = Math.floor(s / this.cell); y <= Math.floor(n / this.cell); y++) {
        const key = `${x},${y}`; let list = this.grid.get(key); if (!list) this.grid.set(key, list = []); list.push(area);
      }
    }
  }
  /** The highest-priority class mapped at a point, or null. */
  classAt(lon, lat) {
    let best = null, rank = Infinity;
    for (const area of this.grid.get(`${Math.floor(lon / this.cell)},${Math.floor(lat / this.cell)}`) ?? []) {
      const r = this.rank.get(area.cls);
      if (r < rank && insideArea(area, lon, lat)) { best = area.cls; rank = r; }
    }
    return best;
  }
}

/** Unique elements of all chunks (an element can appear in two neighbouring chunks). */
export function uniqueElements(raw) {
  const seen = new Map();
  for (const chunk of raw) for (const el of chunk.elements) seen.set(`${el.type}/${el.id}`, el);
  return [...seen.values()].sort((a, b) => a.type.localeCompare(b.type) || a.id - b.id);
}

export function landAreas(elements, config) {
  const areas = [];
  for (const el of elements) {
    if (el.tags?.building) continue;
    const cls = classOf(el.tags, config);
    if (!cls) continue;
    if (el.type === 'way') { const ring = ringOf(el.geometry); if (ring) { const a = makeArea(`way/${el.id}`, cls, [ring]); if (a) areas.push(a); } }
    else if (el.type === 'relation') {
      const lines = (el.members ?? []).filter(m => m.type === 'way' && Array.isArray(m.geometry) && (m.role === 'outer' || m.role === 'inner' || m.role === '')).map(m => m.geometry.filter(p => p && Number.isFinite(p.lat)));
      const a = makeArea(`relation/${el.id}`, cls, lines); if (a) areas.push(a);
    }
  }
  return areas;
}

function regionAt(config, chainage) { return config.regions.find(r => chainage >= r.fromM && chainage < r.toM) ?? config.regions.at(-1); }

/** Dominant mapped class per cell and side, or null where too little is mapped. */
export function classifyCells(config, line, index) {
  const smp = config.sampling, cells = Math.ceil(line.length / smp.cellM), out = { left: [], right: [] };
  for (const [sideName, side] of [['left', -1], ['right', 1]]) {
    const near = side < 0 ? smp.nearLeftM : smp.nearRightM;
    for (let c = 0; c < cells; c++) {
      const votes = new Map(); let total = 0;
      for (let s = c * smp.cellM + smp.rowStepM / 2; s < (c + 1) * smp.cellM && s <= line.length; s += smp.rowStepM) {
        const half = line.at(s).width / 2;
        for (let d = 0; d <= smp.bandM; d += smp.lateralStepM) {
          const p = line.offset(s, side * (half + near + d)), cls = index.classAt(p.lon, p.lat);
          total++;
          if (cls) votes.set(cls, (votes.get(cls) ?? 0) + 1);
        }
      }
      const mapped = [...votes.values()].reduce((a, b) => a + b, 0);
      let cls = null;
      if (total && mapped / total >= smp.minMappedShare) {
        const water = votes.get('water') ?? 0;
        const entries = [...votes.entries()].filter(([k]) => k !== 'water' || water / total >= 0.5);
        entries.sort((a, b) => b[1] - a[1] || config.priority.indexOf(a[0]) - config.priority.indexOf(b[0]));
        cls = entries[0]?.[0] ?? null;
      }
      out[sideName].push(cls);
    }
  }
  return out;
}

/** Removes single-cell flickers: a cell between two equal neighbours takes their class. */
export function smoothCells(list, passes = 2) {
  const out = [...list];
  for (let pass = 0; pass < passes; pass++) for (let i = 1; i < out.length - 1; i++) if (out[i - 1] === out[i + 1] && out[i] !== out[i - 1]) out[i] = out[i - 1];
  return out;
}

/** Runs of equal profile per side, as vegetation overrides (null class: keep the modelled stretch). */
export function overridesFrom(config, line, classes) {
  const cellM = config.sampling.cellM, out = [];
  for (const sideName of ['left', 'right']) {
    const list = smoothCells(classes[sideName]);
    let start = 0;
    for (let i = 1; i <= list.length; i++) {
      const profileAt = k => list[k] ? regionAt(config, (k + .5) * cellM).profiles[list[k]] : null;
      if (i < list.length && list[i] === list[start] && profileAt(i) === profileAt(start)) continue;
      if (list[start]) out.push({ fromM: start * cellM, toM: Math.min(i * cellM, Math.ceil(line.length)), side: sideName === 'left' ? -1 : 1, profile: profileAt(start), osmClass: list[start] });
      start = i;
    }
  }
  return out.sort((a, b) => a.side - b.side || a.fromM - b.fromM);
}

/** Mapped water beside the road: per row of chainage, lateral intervals [from, to] metres (right positive). */
export function waterRows(config, line, index) {
  const smp = config.sampling, rows = [];
  for (let r = 0; r * smp.waterRowStepM <= line.length; r++) {
    const s = r * smp.waterRowStepM, intervals = [];
    let open = null;
    for (let l = -smp.waterReachM; l <= smp.waterReachM; l += smp.waterLateralStepM) {
      const p = line.offset(s, l), wet = index.classAt(p.lon, p.lat) === 'water';
      if (wet && open === null) open = l - smp.waterLateralStepM / 2;
      if (!wet && open !== null) { intervals.push(open, l - smp.waterLateralStepM / 2); open = null; }
    }
    if (open !== null) intervals.push(open, smp.waterReachM + smp.waterLateralStepM / 2);
    if (intervals.length) rows.push([r, ...intervals]);
  }
  return rows;
}

function heightOf(tags, areaM2, cfg) {
  const metres = v => { const n = Number.parseFloat(String(v ?? '').replace(/\s*m$/, '')); return Number.isFinite(n) && n > 0 ? n : undefined; };
  const h = metres(tags.height);
  if (h !== undefined) return { heightM: Math.min(120, h), source: 'height' };
  const levels = metres(tags['building:levels']);
  if (levels !== undefined) return { heightM: Math.min(120, levels * cfg.levelHeightM + cfg.roofAllowanceM), source: 'levels' };
  const byType = cfg.heightByType[tags.building];
  if (byType !== undefined) return { heightM: byType, source: 'type' };
  return { heightM: areaM2 < cfg.smallAreaM2 ? cfg.smallHeightM : cfg.defaultHeightM, source: 'default' };
}

/**
 * What an OpenStreetMap building is used for, as one of the runtime's words (BUILDING_USES in
 * src/world/building-kinds.ts), or '' when its tags do not say. Only the look depends on it.
 */
export function buildingUse(tags) {
  if (!tags) return '';
  const { building: b, amenity, shop, tourism, man_made: made } = tags;
  if (b === 'motel' || tourism === 'motel') return 'motel';
  if (b === 'hotel' || tourism === 'hotel') return 'hotel';
  if (b === 'church' || b === 'chapel' || b === 'temple' || amenity === 'place_of_worship') return 'church';
  if (b === 'storage_tank' || b === 'silo' || made === 'storage_tank' || made === 'silo') return 'tank';
  if (b === 'roof' || b === 'carport' || amenity === 'shelter') return 'canopy';
  if (['house', 'detached', 'bungalow', 'farm', 'cabin', 'residential'].includes(b)) return 'house';
  if (b === 'semidetached_house' || b === 'terrace') return 'terrace';
  if (b === 'static_caravan' || b === 'mobile_home') return 'mobile';
  if (b === 'apartments' || b === 'dormitory') return 'apartments';
  if (b === 'garage' || b === 'garages') return 'garage';
  if (['shed', 'hut', 'kiosk', 'container', 'toilets'].includes(b)) return 'shed';
  if (b === 'barn' || b === 'stable') return 'barn';
  if (b === 'farm_auxiliary' || b === 'cowshed') return 'farm';
  if (b === 'greenhouse') return 'greenhouse';
  if (['industrial', 'warehouse', 'manufacture', 'storage', 'hangar'].includes(b) || tags.industrial || shop === 'storage_rental') return 'industrial';
  if (b === 'office' || tags.office) return 'office';
  if (['school', 'university', 'college', 'hospital', 'public', 'civic', 'fire_station', 'train_station', 'museum', 'government', 'courthouse'].includes(b)
    || ['school', 'townhall', 'library', 'hospital', 'clinic', 'fire_station', 'police', 'community_centre', 'courthouse'].includes(amenity)) return 'civic';
  if (['retail', 'supermarket'].includes(b) || shop || ['fast_food', 'restaurant', 'cafe', 'pub', 'bar', 'bank', 'fuel', 'car_wash', 'pharmacy', 'post_office'].includes(amenity)) return 'retail';
  if (b === 'commercial') return 'commercial';
  return '';
}

/** Area (m², signed: positive counter-clockwise) and centroid of a lon/lat ring without its closing point. */
function footprint(pts) {
  const lat0 = pts[0].lat, lon0 = pts[0].lon, k = metresPerDegree(lat0);
  let area2 = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ax = (a.lon - lon0) * k.lon, ay = (a.lat - lat0) * k.lat, bx = (b.lon - lon0) * k.lon, by = (b.lat - lat0) * k.lat, cross = ax * by - bx * ay;
    area2 += cross; cx += (ax + bx) * cross; cy += (ay + by) * cross;
  }
  return { area2, areaM2: Math.abs(area2) / 2, centre: area2 ? { lon: lon0 + cx / (3 * area2) / k.lon, lat: lat0 + cy / (3 * area2) / k.lat } : pts[0] };
}

function pointInRing(pts, lon, lat) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.lat > lat) !== (b.lat > lat) && lon < (b.lon - a.lon) * (lat - a.lat) / (b.lat - a.lat) + a.lon) inside = !inside;
  }
  return inside;
}

/** A building record if the footprint is near the road and of a plausible size, else null. */
function buildingRecord(cfg, projector, id, pts, heightOfArea, kind) {
  if (pts.length < 3) return null;
  const { area2, areaM2, centre } = footprint(pts);
  if (!(areaM2 >= cfg.minAreaM2 && areaM2 <= cfg.maxAreaM2)) return null;
  const at = projector.project(centre.lon, centre.lat);
  if (!at || at.distance > cfg.reachM || at.distance < cfg.minCentroidM) return null;
  // Counter-clockwise seen from above (east-north), so walls face outward the same way everywhere.
  const ordered = area2 > 0 ? pts : [...pts].reverse();
  const { heightM, source } = heightOfArea(areaM2);
  return { id, chainage: round(at.chainage, 1), lateral: round(at.lateral, 1), heightM: round(heightM, 1), heightSource: source, kind, centre, pts: ordered, ring: ordered.flatMap(p => [round(p.lon, 7), round(p.lat, 7)]) };
}

/**
 * Building footprints near the road: id, chainage of the centroid, height and the ring (lon/lat,
 * 7 decimals). OpenStreetMap buildings, plus footprints of other open sources; where a source
 * is preferred, an OSM building whose centroid lies inside one of its footprints is the same
 * building and is left out, but lends that footprint its use (house, retail...). `landAt` gives
 * the mapped land use at a point.
 */
export function roadsideBuildings(config, elements, projector, extras = [], landAt = () => null) {
  const cfg = config.buildings, preferred = [], others = [];
  for (const source of extras) for (const b of source.buildings) {
    const flat = b.ring, pts = [];
    for (let i = 0; i < flat.length; i += 2) pts.push({ lon: flat[i], lat: flat[i + 1] });
    if (pts.length > 3 && pts[0].lon === pts.at(-1).lon && pts[0].lat === pts.at(-1).lat) pts.pop();
    const height = Math.min(source.maxHeightM, Math.max(source.minHeightM, Number(b.heightmax) || cfg.defaultHeightM));
    const record = buildingRecord(cfg, projector, `n${String(b.id).replace(/-/g, '').slice(0, 12)}`, pts, () => ({ heightM: height, source: 'lidar' }), 'nrcan');
    if (record) (source.preferOverOsm ? preferred : others).push(record);
  }
  const grid = new Map(), cell = 0.002;
  for (const r of preferred) {
    const key = `${Math.floor(r.centre.lon / cell)},${Math.floor(r.centre.lat / cell)}`; let list = grid.get(key); if (!list) grid.set(key, list = []); list.push(r);
  }
  /** The preferred footprint a point lies in, or null. */
  const covering = c => {
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (const r of grid.get(`${Math.floor(c.lon / cell) + x},${Math.floor(c.lat / cell) + y}`) ?? []) if (pointInRing(r.pts, c.lon, c.lat)) return r;
    return null;
  };
  const osm = [];
  for (const el of elements) {
    if (!el.tags?.building || el.tags.building === 'no') continue;
    let ring = null;
    if (el.type === 'way') ring = ringOf(el.geometry);
    else if (el.type === 'relation') ring = (el.members ?? []).filter(m => m.role === 'outer').map(m => ringOf(m.geometry)).find(Boolean) ?? null;
    if (!ring) continue;
    const record = buildingRecord(cfg, projector, `${el.type[0]}${el.id}`, ring.slice(0, -1), area => heightOf(el.tags, area, cfg), el.tags.building);
    if (!record) continue;
    const same = covering(record.centre), use = buildingUse(el.tags);
    const fabric=String(el.tags['building:material']??el.tags.material??'').toLowerCase().split(/[;,|/]/).map(v=>v.replace(/[^a-z]/g,'')).filter(Boolean).slice(0,4).join(';');
    const service=['school','college','university'].includes(el.tags.amenity??el.tags.building)?'school':
      el.tags.amenity==='fuel'||el.tags.railway==='station'||el.tags.building==='train_station'?'station':'';
    if (!same) osm.push({ ...record, use,fabric,service });
    // Outbuildings stand apart from the house on the ground but can be one footprint from the air: the larger building names it.
    else {
      const area=footprint(record.pts).areaM2;
      if(use&&area>=(same.useAreaM2??0)){same.use=use;same.useAreaM2=area;}
      if(fabric&&area>=(same.fabricArea??0)){same.fabric=fabric;same.fabricArea=area;}
      if(service&&area>=(same.serviceArea??0)){same.service=service;same.serviceArea=area;}
    }
  }
  const strip = r => ({ fabric: r.fabric, service: r.service, use: r.use ?? '', land: landAt(r.centre.lon, r.centre.lat) ?? '', id: r.id, chainage: r.chainage, lateral: r.lateral, heightM: r.heightM, heightSource: r.heightSource, kind: r.kind, ring: r.ring });
  // One building per place. Where two outlines cover each other, the better source stays, then the larger outline.
  const near = new Map(), kept = [], byArea = list => list.map(r => ({ r, areaM2: footprint(r.pts).areaM2 })).sort((a, b) => b.areaM2 - a.areaM2 || a.r.id.localeCompare(b.r.id)).map(q => q.r);
  for (const r of [preferred, osm, others].flatMap(byArea)) {
    const shape = outline(r.pts.map(p => ({ x: p.lon, z: p.lat }))), slot = Math.floor(r.chainage / 250);
    if ([slot - 1, slot, slot + 1].some(k => (near.get(k) ?? []).some(q => duplicates(q, shape)))) continue;
    let list = near.get(slot); if (!list) near.set(slot, list = []); list.push(shape); kept.push(r);
  }
  return kept.sort((a, b) => a.chainage - b.chainage || a.id.localeCompare(b.id)).map(strip);
}

function pointsOf(elements, test, projector, radius) {
  const out = [];
  for (const el of elements) {
    if (!test(el.tags ?? {})) continue;
    const p = el.type === 'node' ? el : el.geometry?.length ? { lat: el.geometry.reduce((s, q) => s + q.lat, 0) / el.geometry.length, lon: el.geometry.reduce((s, q) => s + q.lon, 0) / el.geometry.length } : (el.center ?? null);
    if (!p) continue;
    const at = projector.project(p.lon, p.lat);
    if (!at || at.distance > radius) continue;
    out.push({ osm: `${el.type}/${el.id}`, chainageM: Math.round(at.chainage), lateralM: Math.round(at.lateral), ...(el.tags.ref ? { ref: el.tags.ref } : {}), ...(el.tags.name ? { name: el.tags.name } : {}), ...(el.tags.brand ? { brand: el.tags.brand } : {}) });
  }
  return out.sort((a, b) => a.chainageM - b.chainageM);
}

/** File name prefix of a route's roadside file (config.assetPrefix; the Hope drive's by default). */
const assetPrefix = config => config.assetPrefix ?? 'hope-highway-1';
const constant = path => path.replace(/^.*\//, '').replace(/\.ts$/, '').replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();

/** 'use/land use/m': the hints the runtime picks a building's look from; the last part marks a modelled (not measured or mapped) height. */
const buildingHint = b => `${b.use}/${b.land}/${b.heightSource === 'type' || b.heightSource === 'default' ? 'm' : ''}`+(b.fabric||b.service?'/'+(b.fabric??'')+'/'+(b.service??''):'');

/** Everything the build writes, computed in memory. */
export function compile(config, route, raw, extras = []) {
  const line = new RouteLine(route), projector = new RouteProjector(line);
  const elements = uniqueElements(raw), areas = landAreas(elements, config), index = new AreaIndex(areas, config.priority);
  const osmBase = raw.map(r => r.osmBase).filter(Boolean).sort();
  const hasOsm = raw.length > 0, available = hasOsm || extras.some(e => e.buildings.length);
  const classes = hasOsm ? classifyCells(config, line, index) : { left: [], right: [] };
  const overrides = hasOsm ? overridesFrom(config, line, classes) : [];
  const water = hasOsm ? waterRows(config, line, index) : [];
  const buildings = available ? roadsideBuildings(config, elements, projector, extras, (lon, lat) => index.classAt(lon, lat)) : [];
  const sources = [
    ...(hasOsm ? [{ name: 'OpenStreetMap (Overpass API)', attribution: config.attribution, licence: 'ODbL-1.0', osmBase: osmBase.length ? [osmBase[0], osmBase.at(-1)] : null }] : []),
    ...extras.map(e => ({ name: e.name, attribution: e.attribution, licence: 'OGL-Canada-2.0', file: e.file, sha256: e.sha256, datumOperation: e.operation })),
  ];
  const attribution = sources.map(s => s.attribution).join(' ');
  // What a player reads in Credits: a source that ends in a URL would swallow the next source's first word,
  // and the licence names take an en dash. The roadside asset keeps the sources' own words.
  const credit = sources.map(s => `${s.attribution.trim().replace(/\.$/, '')}.`).join(' ').replace(/Licence - /g, 'Licence – ');
  const asset = available ? {
    schema: ASSET_SCHEMA, routeId: config.routeId, attribution, licence: hasOsm ? config.licence : 'See sources.', sources,
    osmBase: osmBase.length ? [osmBase[0], osmBase.at(-1)] : null,
    water: { rowStepM: config.sampling.waterRowStepM, lateralStepM: config.sampling.waterLateralStepM, rows: water },
    buildings: buildings.map(b => [b.id, b.chainage, b.heightM, b.ring, buildingHint(b)]),
  } : null;
  const assetText = asset ? JSON.stringify(asset) : null;
  const assetSha = assetText ? createHash('sha256').update(assetText).digest('hex') : null;
  const assetName = assetSha ? `${assetPrefix(config)}-${assetSha.slice(0, 16)}.json` : null;
  const counted = Object.fromEntries(config.priority.map(c => [c, 0]));
  for (const side of ['left', 'right']) for (const c of classes[side]) if (c) counted[c]++;
  const cells = classes.left.length * 2;
  const summary = {
    available, osm: hasOsm, extraBuildingSources: extras.length, chunks: raw.length, osmBase: asset?.osmBase ?? null, elements: elements.length, landAreas: areas.length,
    cellsClassified: cells ? Object.values(counted).reduce((a, b) => a + b, 0) : 0, cells, cellsByClass: counted,
    overrides: overrides.length, waterRows: water.length, buildings: buildings.length,
    buildingUses: Object.fromEntries([...new Set(buildings.map(b => b.use || 'unknown'))].sort().map(k => [k, buildings.filter(b => (b.use || 'unknown') === k).length])),
    buildingHeights: Object.fromEntries(['lidar', 'height', 'levels', 'type', 'default'].map(k => [k, buildings.filter(b => b.heightSource === k).length])),
  };
  const report = {
    schema: 'tcr-osm-roadside-report/1', routeId: config.routeId, attribution: available ? credit : config.attribution, sources, summary,
    rawChunks: raw.map(r => ({ file: r.name, fromM: r.fromM, toM: r.toM, requestedAt: r.requestedAt, osmBase: r.osmBase, responseSha256: r.responseSha256, elements: r.elements.length })),
    fuelStations: hasOsm ? pointsOf(elements, t => t.amenity === 'fuel', projector, config.fetch.corridorRadiusM) : [],
    motorwayJunctions: hasOsm ? pointsOf(elements, t => t.highway === 'motorway_junction', projector, 60) : [],
    note: 'Fuel stations and motorway junctions are listed for review against tools/fuel and tools/corridor; this build does not move them.',
  };
  const name = constant(config.generatedModule);
  const moduleBody = {
    routeId: config.routeId, available, osm: hasOsm, attribution: available ? credit : config.attribution,
    osmBase: asset?.osmBase ?? null,
    asset: assetName ? { url: `${config.assetUrlPrefix}${assetName}`, sha256: assetSha, bytes: Buffer.byteLength(assetText) } : null,
    counts: { overrides: overrides.length, waterRows: water.length, buildings: buildings.length },
    overrides: overrides.map(o => ({ fromM: o.fromM, toM: o.toM, side: o.side, profile: o.profile, osmClass: o.osmClass })),
  };
  const moduleText = [
    `// Generated by scripts/osm/build-roadside.mjs from ${config.rawDir} (OpenStreetMap, ODbL 1.0)${extras.length ? ' and config.extraBuildings' : ''}. Do not edit;`,
    '// fetch with `npm run osm:fetch`, then run `npm run osm:build`. See docs/OSM-ROADSIDE.md.',
    "import type { OsmRoadsideIndex } from '../osm-roadside';",
    '',
    `export const ${name}: OsmRoadsideIndex = ${JSON.stringify(moduleBody, null, 1)};`,
    '',
  ].join('\n');
  return { moduleText, assetText, assetName, report, summary };
}

function run(configPath, write) {
  const config = loadJson(configPath), route = correctedRoute(loadJson(config.routeFile)), vegetation = loadJson(config.vegetationFile ?? 'tools/vegetation/hope-highway-1.json');
  const errors = validateConfig(config, route, vegetation);
  if (errors.length) throw new Error(`${configPath} is not valid:\n- ${errors.join('\n- ')}`);
  const out = compile(config, route, readRaw(config), readExtraBuildings(config));
  const modulePath = resolve(ROOT, config.generatedModule), assetDir = resolve(ROOT, config.assetDir);
  const current = existsSync(modulePath) ? readFileSync(modulePath, 'utf8') : null;
  const stale = existsSync(assetDir) ? readdirSync(assetDir).filter(n => n.startsWith(`${assetPrefix(config)}-`) && n !== out.assetName) : [];
  if (!write) {
    const problems = [];
    if (current !== out.moduleText) problems.push(`${config.generatedModule} is out of date`);
    if (out.assetName && !existsSync(join(assetDir, out.assetName))) problems.push(`${config.assetDir}/${out.assetName} is missing`);
    if (stale.length) problems.push(`stale roadside files: ${stale.join(', ')}`);
    if (problems.length) throw new Error(`${problems.join('; ')}; run npm run osm:build`);
    console.log(`${config.generatedModule} matches ${config.rawDir} (${out.summary.chunks} chunks)`);
    return out;
  }
  mkdirSync(dirname(modulePath), { recursive: true });
  if (current !== out.moduleText) writeFileSync(modulePath, out.moduleText);
  for (const name of stale) unlinkSync(join(assetDir, name));
  if (out.assetName) { mkdirSync(assetDir, { recursive: true }); writeFileSync(join(assetDir, out.assetName), out.assetText); }
  mkdirSync(dirname(resolve(ROOT, config.reportFile)), { recursive: true });
  writeFileSync(resolve(ROOT, config.reportFile), `${JSON.stringify(out.report, null, 2)}\n`);
  console.log(JSON.stringify(out.summary, null, 2));
  return out;
}

/** True when the generated module and roadside file match the saved responses. Used by the tests. */
export function roadsideIsCurrent(configPath = DEFAULT_CONFIG) {
  try { run(configPath, false); return { ok: true, errors: [] }; } catch (error) { return { ok: false, errors: [String(error instanceof Error ? error.message : error)] }; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'build' || command === 'check') run(args.find(a => a.endsWith('.json')) ?? DEFAULT_CONFIG, command === 'build');
    else { console.error('usage: build-roadside.mjs build|check [config.json]'); process.exitCode = 2; }
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
