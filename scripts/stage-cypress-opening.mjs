import {createHash} from 'node:crypto';
import {mkdir, readFile, realpath, stat, writeFile} from 'node:fs/promises';
import {join, resolve, sep} from 'node:path';

function require(check, message) {
 if (!check) throw new Error(message);
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const id = 'horseshoe-cypress-native-opening-v1';
const digest = /^[a-f0-9]{64}$/;
const [sourceArg, outputArg] = process.argv.slice(2);
require(sourceArg && outputArg && process.argv.length === 4, 'Usage: node scripts/stage-cypress-opening.mjs FIXTURE_WORLD ISOLATED_DIST');
const source = await realpath(sourceArg), output = await realpath(outputArg);
const temp = await realpath('artifacts/temp');
require(output.startsWith(temp + sep) && !source.startsWith(output + sep) && source !== output,
 'Use a fresh isolated build under artifacts/temp; source world and output must be separate');
require(await realpath(join(output, 'world')) === join(output, 'world'), 'Isolated build world folder must not be a symlink');

async function input(path, maxBytes) {
 const name = resolve(source, path);
 require(await realpath(name) === name, `Unexpected linked opening file: ${path}`);
 const file = await stat(name);
 require(file.isFile() && file.size > 0 && file.size <= maxBytes, `Opening file exceeds its byte bound: ${path}`);
 return readFile(name);
}
const pending = new Map();
async function manifest(path) {
 const bytes = await input(path, 64 * 1024);
 pending.set(path, bytes);
 return JSON.parse(bytes);
}
async function payload(path, bytes, sha) {
 require(digest.test(sha) && Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 24 * 1024 ** 2, `Invalid opening descriptor: ${path}`);
 const data = await input(path, bytes);
 require(sha256(data) === sha && data.length === bytes, `Opening package integrity error: ${path}`);
 pending.set(path, data);
}

const world = await manifest('route-manifest.json');
require(world.schemaVersion === 1 && world.id === id && world.route?.id === id &&
 world.fullRouteComplete === false && world.totalLength === 10960 &&
 world.route.startChainage === 0 && world.route.endChainage === 10960, 'Not the full 10.960 km development opening');
for (const [kind, descriptor] of [['route', world.route], ['terrain', world.terrain]]) {
 const path = `${kind}-${descriptor?.sha256?.slice(0, 16)}.json`;
 require(descriptor?.url === `/world/${path}` && digest.test(descriptor.sha256), `Wrong opening ${kind} URL`);
 await payload(path, descriptor.bytes, descriptor.sha256);
}
const pilot = await manifest('stream-pilot/manifest.json');
require(pilot.schemaVersion === 1 && pilot.kind === 'development-national-world-manifest' &&
 pilot.pilotMeshSchema === 2 && pilot.fullRouteComplete === false && pilot.productionReady === false &&
 pilot.publicRuntimeManifest === false && pilot.pilotRouteSha256 === world.route.sha256 &&
 pilot.pilotTerrainSha256 === world.terrain.sha256 && pilot.canonicalLengthMetres === 10960 &&
 pilot.tileCount === 2 && Array.isArray(pilot.tiles) && pilot.tiles.length === 2, 'Opening pilot must match both world package hashes');
for (const [i, tile] of pilot.tiles.entries()) {
 const path = `stream-pilot/tile-${tile.sha256}.bin`;
 require(digest.test(tile.sha256) && tile.path === `world/${path}` &&
  tile.startChainage === (i ? 10240 : 0) && tile.endChainage === (i ? 10960 : 10240), 'Wrong opening tile path or interval');
 await payload(path, tile.bytes, tile.sha256);
}
await mkdir(join(output, 'world/stream-pilot'));
for (const [path, bytes] of pending) await writeFile(join(output, 'world', path), bytes);
