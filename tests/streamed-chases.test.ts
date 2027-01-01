// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drive, driver, placeAt, realGame, rendererStub } from './support/real-game';

// Freeplay's map through the real game class: streamed road, Rapier, traffic and saves (tests/support/real-game.ts).
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../src/render/renderer', () => ({ GameRenderer: { create: mocks.create } }));
vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; setPlaybackHold() {} update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} dispose = async () => undefined; } }));
let made: Awaited<ReturnType<typeof realGame>>, game: any;
beforeEach(async () => {
  mocks.create.mockImplementation(async (_canvas: unknown, route: unknown) => rendererStub(route));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  if (!game) { localStorage.clear(); made = await realGame(); game = made.game; }
}, 240_000);
afterEach(() => { expect(made.errors).toEqual([]); vi.restoreAllMocks(); });
async function begin(mode: string, rivals = 'off') {
  if (game.mode !== 'menu') await game.returnHome(); game.ui.startOptions(game.vehicle);
  const pick = (id: string, value: string) => { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
  pick('#start-mode', mode); if (mode === 'free-drive') pick('#start-rivals', rivals);
  await game.action('begin'); game.settings.cornerAssist = false; expect(game.mode).toBe('driving');
}

import { appendFileSync } from 'node:fs';
import { createPursuit } from '../src/ai/pursuit';
import { createWorldActors } from '../src/ai/world-actors';
import { crossSection, twoWayLaneCentres } from '../src/world/carriageway';

// Controlled pass on streamed roads, with a fresh patrol and the real dispatcher.
// Fixture speeds are initial speeds. Log the actual crossing and censor at the horizon.
const file=process.env.CHASE_RESULTS;
it.skipIf(!file)('measures a pass through the live physics and dispatch loop',async()=>{
 const random=vi.spyOn(crypto,'getRandomValues').mockImplementation((a:any)=>{a.fill(77);return a;});
 await begin('free-drive');random.mockRestore();
 const initial=game.snapshot(),route=game.route;
 // Set density before restore builds the opening traffic and promotes its bodies.
 initial.campaign.traffic.density=0;initial.campaign.police=true;
 const failures=[];
 for(const kmh of [430,150,250,350])for(const at of [30000,800000])for(const level of ['relaxed','balanced','relentless'] as const){
  if(process.env.CHASE_CASES&&!process.env.CHASE_CASES.split(',').includes([at,level,kmh].join('/')))continue;
  const city=at===30000;
  const lane=(m:number)=>city?crossSection(route.sample(m).width).laneCentresM.at(-1)!:twoWayLaneCentres(route.sample(m).width).ours[0]!;
  const snap=vi.spyOn(game,'snapshot').mockImplementationOnce(()=>structuredClone(initial));
  await placeAt(game,at,{speed:kmh/3.6,lane:lane(at)});snap.mockRestore();
  const c=game.campaign;
  c.police=true;c.pursuit=createPursuit(level);c.traffic.density=0;
  const state=c.worldActors??=createWorldActors(77,c.elapsedS);
  state.patrolDueM=at+1500;
  const metadata=game.routeMetadata,roadLane=metadata.trafficLanes.find((l:any)=>l.direction===(city?1:-1));
  const unit=game.worldActors.createGround(state,'police-sedan','police-1',roadLane,at+18,metadata,city?14:18);
  expect(unit).toBeTruthy();state.serial=1;
  driver(game,kmh/3.6,lane);
  const start=c.elapsedS,impacts=game.physics.impactCount;
  const units=new Map<string,number[]>(), cops=new Set<string>();
  let pass=0,noticed=0,tail=0,max=0,finished='',t=0;
  await drive(game,120*90,()=>{
   t=c.elapsedS-start;
   if(c.progressM>=unit.progressM&&!pass)pass=game.vehicle.speedMps*3.6;
   if(unit.chase&&!noticed)noticed=t;
   let n=0;
   for(const a of state.ground)if(a.kind==='police'){
    if(a.damageRecorded>.015)cops.add(a.id);
    if(a.status!=='responding'||a.quarryId)continue;
    n++;const span=units.get(a.id)??[t,t];span[1]=t;units.set(a.id,span);
    if(!tail&&a.direction===1&&a.progressM<c.progressM&&c.progressM-a.progressM<60)tail=t;
   }
   max=Math.max(max,n);
   if(c.pursuit.stage==='caught')finished='caught';
   else if(units.size&&!n&&!c.pursuit.requestedGroundUnits)finished='escaped';
   else if(game.vehicle.destroyed)finished='wreck';
   return !!finished||t>=60;
  });
  if(!pass||!noticed||(!finished&&t<60))failures.push({at,kmh,level,t,pass,noticed,reason:game.pauseReason});
  appendFileSync(file!,JSON.stringify({level,at,kmh,pass,noticed,tail,max,units:Object.fromEntries(units),finished:finished||game.mode,reason:game.mode==='paused'?game.pauseReason:undefined,t,impacts:game.physics.impactCount-impacts,damagedCops:cops.size})+'\n');
  vi.clearAllMocks();
 }
 await game.dispose();expect(failures).toEqual([]);
},3600000);
