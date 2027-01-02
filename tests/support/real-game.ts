/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
/**
 * The whole game headless for tests: the real race route, streamed collision, Rapier, rivals, traffic and saves;
 * only drawing, sound and the timer are stubs. The test mocks '../src/render/renderer' and '../src/audio/engine'.
 */
import { afterAll, vi } from 'vitest';
import { FixtureScope } from './fixture-lifecycle';
import { TransCanadaGame } from '../../src/app/game';
import { decodeSave, encodeSave } from '../../src/storage/save';
import { raceWorldFetch } from './race-world-fetch';
import { buildRoadGeometry } from '../../src/world/road-surface';
import { buildRoadChainageSampler } from '../../src/world/road-chainage';
import { routeFollowingControl } from '../../src/ai/physical-agents';
import { getVehicleDefinition } from '../../src/vehicles';
import { racePlaces } from '../../src/race/legs';
import { START_HOLD_S } from '../../src/race';
import { createTraffic } from '../../src/ai/traffic';
/** Steering, gas and brake as a driver holding `offset(m)` metres from the middle of the road at `speed`, braking for cars ahead if it `looks`. */
export function driver(game: any, speed: number, offset: (m: number) => number, state = { at: 0 }, looks = false) {
  state.at = game.campaign.progressM;
  game.input.sample = () => { const v = game.vehicle, p = game.route.project(v.position.x, v.position.z, state.at, 200); state.at = p.chainage;
    const c = routeFollowingControl(v, game.route, { progressM: p.chainage, laneOffsetM: offset(p.chainage), laneLimitsM: [-12, 12], targetSpeedMps: speed, endM: game.route.length, lookaheadMaxM: 16, ...(looks ? { headwayS: .8, obstacles: game.physicalAgents.obstacles.filter((o: any) => o.id !== 'player') } : {}) }).input;
    return { throttle: c.throttle, brake: c.brake, steer: c.steer, nitro: false }; };
  return state;
}
export function rendererStub(route?: any) {
  const f = () => vi.fn();
  // The joined road has tens of thousands of stations. Menu-only games
  // never ask for them. Keep the exact renderer lookup for the first query.
  let lookup: ReturnType<typeof stations> | undefined;
  const roadChainageAt = route
    ? (point: Parameters<ReturnType<typeof stations>>[0]) => (lookup ??= stations(route))(point)
    : vi.fn(() => undefined);
  return { profile: f(), warmup: vi.fn(async () => undefined), update: f(), render: f(), setReplayFrame: f(), setReplay: f(), setPhysicalStates: f(), setWorldActors: f(), setOrigin: f(), setVertical: f(), setCamera: f(), setCar: f(), setQuality: f(), setCrash: f(), dispose: f(), capturePhoto: f(), diagnostics: f(), resetWatchCamera: f(), setReplayVehicles: f(),
    useStreamedSurfaces: f(), installStreamedSurface: () => () => undefined, watchView: null, mouseLook: { yaw: 0, pitch: 0 }, viewHeading: 0, endMouseLook: f(), scene: null, fallbackReason: null,
    world: { roadChainageAt, solids: [] }, frameSubmissionDiagnostics: vi.fn(() => ({})), api: 'stub', cameraMode: 'chase' };
}
/** The renderer's own station lookup (src/render/world.ts): the paved strip, and nothing beside it. */
function stations(route: any) { const g = buildRoadGeometry(route); return buildRoadChainageSampler({ positions: new Float32Array(g.positions), indices: new Uint32Array(g.indices) }, g.samples.map((s: any) => s.chainage)); }
/** localStorage-free save store running the real codec, with current and backup as BrowserSaveStore keeps them. */
export class MemoryStore {
  current: string | null = null; backup: string | null = null; saves = 0; error: unknown = null;
  async save(s: any) { const d = structuredClone(s); const e = await encodeSave(d); this.backup = this.current; this.current = e; this.saves++; }
  async load(c: any = {}, accept = (s: any) => s,stillCurrent=()=>true) {
    if(!this.current||!stillCurrent())return null;
    const read=async(raw:string,usedBackup:boolean)=>{const decoded=await decodeSave<any>(raw,c);if(!stillCurrent())return null;const snapshot=await accept(decoded);return stillCurrent()?{snapshot,usedBackup}:null;};
    try{return await read(this.current,false);}
    catch(error){if(!stillCurrent())return null;if(!this.backup)throw error;return await read(this.backup,true);}
  }
  async changedElsewhere() { return false; }
  close() {}
}
// Register at module scope (before tests run), not in individual tests. A
// timed-out road load or failed assertion must not leave an active game behind.
const fixtures=new FixtureScope();
afterAll(()=>fixtures.close());
/** The whole game: real race route, streamed collision, Rapier, rivals, traffic and police; only drawing, sound and the timer are stubs. */
export async function realGame(store = new MemoryStore(), files: typeof fetch = raceWorldFetch(), cleanup?:()=>void) {
  vi.stubEnv('VITE_TCR_ENABLE_WORLD_PILOT', 'handoff'); vi.stubGlobal('fetch', files);
  document.body.innerHTML = '<div id="app"></div>';
  const game = new TransCanadaGame() as any;
  const dispose=game.dispose.bind(game);
  game.dispose=fixtures.track(async()=>{try{await dispose();}finally{cleanup?.();}});
  game.store.close(); game.store = store;
  const errors: string[] = []; const toasts: string[] = [];
  const fail = game.fail.bind(game); game.fail = (e: unknown) => { errors.push(String(e)); fail(e); };
  const toast = game.ui.toast.bind(game.ui); game.ui.toast = (m: string) => { toasts.push(m); toast(m); };
  try { await game.initialize(); }
  catch(error) {
    if(cleanup)try{await game.dispose();}catch(disposeError){throw new AggregateError([error,disposeError],'Drawn game setup and disposal failed');}
    throw error;
  }
  game.running = false; cancelAnimationFrame(game.frame);
  game.startSimulation = () => { game.clock.resume(); }; // the test calls step() itself
  return { game, store, errors, toasts };
}
export { drive } from './simulation-driver';
/** A drive that reached `at` (fixture: only the place and clock are set by hand), loaded through the game's own restore.
 *  Roadworks and crash scenes stand somewhere else in every drive and these drivers know nothing of them: only with `scenes`. */
export async function placeAt(game: any, at: number, o: { speed?: number; lane?: number; elapsedS?: number; rivalGapM?: number; seed?: number; scenes?: boolean } = {}) {
  const s = game.snapshot(), c = s.campaign, v = s.vehicle, lane = o.lane ?? 1.8;
  const put = (veh: any, m: number, off: number) => { const q = game.route.sample(m), d = getVehicleDefinition(veh.definitionId);
    veh.position = { x: q.x + Math.cos(q.heading) * off, y: q.y + .12 + d.cogHeightM, z: q.z - Math.sin(q.heading) * off }; veh.heading = q.heading; veh.rotation = { x: 0, y: Math.sin(q.heading / 2), z: 0, w: Math.cos(q.heading / 2) }; };
  put(v, at, lane); v.speedMps = o.speed ?? 0; 
  c.status = 'racing'; c.finishTimeS = c.finishRank = null; c.pursuit.stage = 'calm'; c.pursuit.heat = 0;
  c.elapsedS = o.elapsedS ?? at / 40; c.worldUtcMs = c.startUtcMs + c.elapsedS * 1000; if (c.start) c.start.heldS = START_HOLD_S;
  c.progressM = c.validatedProgressM = game.route.project(v.position.x, v.position.z, at, 50).chainage; c.nextCheckpointM = (Math.floor(at / 10000) + 1) * 10000;
  c.checkpointM = Math.max(c.nextCheckpointM - 10000, ...racePlaces().filter((q: any) => q.startM <= at).map((q: any) => q.startM), 0); c.checkpointEvents = [];
  if (o.seed) c.traffic = createTraffic(o.seed); c.traffic.agents = []; c.traffic.elapsedS = c.elapsedS; c.traffic.nextSpawnS = c.elapsedS; delete c.worldActors; c.story.visited = [...new Set([...c.story.visited, ...(at > 171300 ? ['canyon-run'] : [])])]; c.story.visible = false;
  if (!o.scenes) delete c.roadScenes;
  c.director.nextEventS = c.elapsedS + 20; c.weather.nextChangeS += c.elapsedS;
  c.rivals.forEach((r: any, i: number) => { const m = Math.max(500 + i * 40, at - (o.rivalGapM ?? 4000) - i * 200); r.status = 'racing'; r.progressM = m; r.elapsedS = c.elapsedS; r.checkpointM = Math.floor(m / 10000) * 10000; put(r.vehicle, m, 1.8); r.vehicle.distanceM = m; });
  v.distanceM = at; s.globalPosition = game.route.frame.toGlobal(v.position);
  await game.restore(s); return s;
}
