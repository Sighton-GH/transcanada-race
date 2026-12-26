#!/usr/bin/env node
/**
 * Downloads the OpenStreetMap features beside a packaged route from the Overpass API and saves
 * the untouched responses, compressed, for scripts/osm/build-roadside.mjs.
 *
 *   node scripts/osm/fetch-roadside.mjs [tools/osm/hope-highway-1-roadside.json] [--from 0] [--to 999] [--force]
 *
 * One query per chunk of route (config fetch.chunkM): areas, buildings, fuel stations and
 * motorway junctions within fetch.corridorRadiusM of the centreline, using Overpass `around`
 * on the route polyline so only the corridor is read. Chunks already saved are skipped unless
 * --force. Requests run one at a time with a pause between them (Overpass fair use). Each
 * file records the query, the endpoint, the time and the data's own OSM timestamp.
 * See docs/OSM-ROADSIDE.md. Data © OpenStreetMap contributors, ODbL 1.0.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { URLSearchParams } from 'node:url';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, RAW_SCHEMA, ROOT, RouteLine, loadJson } from './roadside-common.mjs';
import { roadsideConfig, sectionOfInput } from '../section-inputs.mjs';

/** Overpass QL for one chunk: everything the roadside compiler reads, with full geometry. */
export function chunkQuery(config, polyline) {
  const f = config.fetch, around = `around:${f.corridorRadiusM},${polyline.map(p => `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`).join(',')}`;
  const tagFilters = [];
  for (const rule of Object.values(config.classes)) for (const [key, values] of Object.entries(rule)) {
    tagFilters.push(`["${key}"~"^(${values.join('|')})$"]`);
  }
  const filters = [...new Set(tagFilters)];
  return [
    `[out:json][timeout:${f.timeoutS}];`,
    `way(${around})->.w;`,
    `relation(${around})->.r;`,
    `node(${around})->.n;`,
    '(',
    ...filters.map(filter => `  way.w${filter};`),
    ...filters.map(filter => `  relation.r${filter}["type"="multipolygon"];`),
    '  way.w["building"];',
    '  relation.r["building"]["type"="multipolygon"];',
    '  node.n["amenity"="fuel"];',
    '  way.w["amenity"="fuel"];',
    '  node.n["highway"="motorway_junction"];',
    ');',
    'out geom qt;',
  ].join('\n');
}

export function chunks(config, line) {
  const out = [], step = config.fetch.chunkM;
  for (let from = 0, i = 0; from < line.length; from += step, i++) out.push({ index: i, fromM: from, toM: Math.min(line.length, from + step) });
  return out;
}

export function rawPath(config, index) { return join(config.rawDir, `chunk-${String(index).padStart(3, '0')}.json.gz`); }

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchChunk(config, query) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(config.fetch.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': process.env.OSM_USER_AGENT || 'transcanada-race-roadside/1 (offline build tool)' },
      body: new URLSearchParams({ data: query }),
    });
    if (response.ok) return { text: await response.text(), status: response.status };
    if ([429, 502, 503, 504].includes(response.status) && attempt < 5) {
      const wait = 30 * attempt;
      console.warn(`Overpass answered ${response.status}; waiting ${wait} s (attempt ${attempt})`);
      await sleep(wait * 1000);
      continue;
    }
    throw new Error(`Overpass answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
}

async function main(args) {
  const configPath = args.find(a => a.endsWith('.json')) ?? DEFAULT_CONFIG;
  const flag = name => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : undefined; };
  // The sections beyond Banff share one base file (scripts/section-inputs.mjs).
  const own = loadJson(configPath), section = sectionOfInput(configPath, own), config = section ? roadsideConfig(section) : own, route = loadJson(config.routeFile), line = new RouteLine(route);
  if (route.id !== config.routeId) throw new Error(`Route file is ${route.id}, config names ${config.routeId}`);
  mkdirSync(resolve(ROOT, config.rawDir), { recursive: true });
  const list = chunks(config, line).filter(c => c.index >= (flag('--from') ?? 0) && c.index <= (flag('--to') ?? Infinity));
  for (const chunk of list) {
    const path = rawPath(config, chunk.index);
    if (existsSync(resolve(ROOT, path)) && !args.includes('--force')) { console.log(`have ${path}`); continue; }
    const query = chunkQuery(config, line.polyline(chunk.fromM, chunk.toM, config.fetch.polylineStepM));
    const started = new Date().toISOString();
    const { text } = await fetchChunk(config, query);
    const body = JSON.parse(text);
    if (!Array.isArray(body.elements)) throw new Error(`Chunk ${chunk.index}: no elements in the answer`);
    if (body.remark && /runtime error|timed out|out of memory/i.test(body.remark)) throw new Error(`Chunk ${chunk.index}: Overpass remark: ${body.remark}`);
    const record = {
      schema: RAW_SCHEMA, routeId: config.routeId, chunk: chunk.index, fromM: chunk.fromM, toM: chunk.toM,
      endpoint: config.fetch.endpoint, requestedAt: started, osmBase: body.osm3s?.timestamp_osm_base ?? null,
      query, responseSha256: createHash('sha256').update(text).digest('hex'), responseBytes: Buffer.byteLength(text),
      copyright: body.osm3s?.copyright ?? 'The data included in this document is from www.openstreetmap.org. The data is made available under ODbL.',
      elements: body.elements,
    };
    writeFileSync(resolve(ROOT, path), gzipSync(JSON.stringify(record)));
    console.log(`wrote ${path}: ${body.elements.length} elements, km ${(chunk.fromM / 1000).toFixed(1)}-${(chunk.toM / 1000).toFixed(1)}`);
    await sleep(config.fetch.pauseS * 1000);
  }
  console.log(section ? `Next: npm run companions:build -- ${section}` : 'Next: npm run osm:build');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
