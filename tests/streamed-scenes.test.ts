// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drive, placeAt, realGame, rendererStub } from './support/real-game';

import {appendFileSync} from 'node:fs';
import {newScenePlan,roadScenes} from '../src/world/road-scenes';
import {crossSection,twoWayLaneCentres,undividedSection} from '../src/world/carriageway';
import {getVehicleDefinition} from '../src/vehicles';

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
async function begin() {
  game.ui.startOptions(game.vehicle);
  const pick = (id: string, value: string) => { const select = document.querySelector<HTMLSelectElement>(id)!; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
  pick('#start-mode', 'free-drive'); pick('#start-rivals', 'off'); pick('#start-difficulty','off');
  await game.action('begin'); game.settings.cornerAssist = false; expect(game.mode).toBe('driving');
}
it('passes road scenes with streamed collision and live traffic',async()=>{
 const seed=Number(process.env.SCENE_SEED??1);
 const random=vi.spyOn(crypto,'getRandomValues').mockImplementation((a:any)=>{a.fill(seed);return a;});
 await begin();random.mockRestore();
 expect(game.campaign.seed).toBe(seed);
 const {route}=game,plan=newScenePlan(seed),scenes=roadScenes(route,plan);
 game.campaign.roadScenes=plan;
 const initial=game.snapshot(),def=getVehicleDefinition(game.vehicle.definitionId);
 const recover=vi.spyOn(game,'recoverToRoad');
 // One smoke test in verify. SCENE_IDS=all traverses the whole plan.
 const selection=process.env.SCENE_IDS??'0';
 const failures=[];
 let attempts=0;
 for(const [index,scene] of scenes.entries()){
  if(selection!=='all'&&!selection.split(',').includes(String(index)))continue;
  attempts++;
  const start=scene.taperFromM-550,q=route.sample(start);
  const lane=route.undividedAt(start)?twoWayLaneCentres(q.width).ours[0]!:crossSection(q.width).laneCentresM[0]!;
  // Each approach starts from the same undamaged save with a fresh traffic stream.
  const snap=vi.spyOn(game,'snapshot').mockImplementationOnce(()=>structuredClone(initial));
  await placeAt(game,start,{speed:45,lane,seed,scenes:true});snap.mockRestore();
  await game.setAutopilot(true);
  expect(game.autopilotOn).toBe(true);
  expect(game.movingHandoff).toBeTruthy();
  expect(game.laneClosures.scenes[index].closedFromM).toBe(scene.closedFromM);
  recover.mockClear();
  const before=game.physics.impactCount;
  let approach=0,entry=0,peak=0,inside=false,shoulder=false,off=false,nearest=Infinity,m=start;
  const ticks=await drive(game,120*80,()=>{
   const v=game.vehicle,p=route.project(v.position.x,v.position.z,m,70);
   m=p.chainage;
   peak=Math.max(peak,game.physicalAgents.states.size);
   for(const a of game.physicalAgents.states.values())nearest=Math.min(nearest,Math.hypot(v.position.x-a.position.x,v.position.z-a.position.z));
   if(m>=scene.taperFromM-300&&!approach)approach=v.speedMps;
   if(m>=scene.closedFromM&&!entry)entry=v.speedMps;
   inside||=game.laneClosures.occupies(m,p.lateral,def.widthM,def.lengthM);
   if(m>=scene.closedFromM&&m<scene.closedToM){
    const section=route.undividedAt(m)?undividedSection(p.sample.width):crossSection(p.sample.width);
    shoulder||=p.lateral>section.rightEdgeM;
    off||=p.lateral>section.pavedRightM+1;
   }
   return m>=scene.endM+40||v.destroyed||game.physics.impactCount>before||recover.mock.calls.length>0;
  });
  const contacts=game.physics.impactCount-before,resets=recover.mock.calls.length;
  const row={seed,index,km:scene.closedFromM/1000,side:scene.side,shared:scene.shared,approach,entry,peak,nearest,inside,shoulder,off,ticks,contacts,resets,completed:m>=scene.endM+40,m,mode:game.mode,reason:game.mode==='paused'?game.pauseReason:undefined,hit:contacts?game.physics.lastImpact:undefined};
  if(process.env.SCENE_RESULTS)appendFileSync(process.env.SCENE_RESULTS,JSON.stringify(row)+'\n');
  if(!row.completed||inside||contacts||resets||!peak)failures.push(row);
  vi.clearAllMocks();
 }
 await game.dispose();
 expect(attempts).toBe(selection==='all'?scenes.length:selection.split(',').length);
 expect(failures).toEqual([]);
},process.env.SCENE_IDS ? 7_200_000 : 240_000);
