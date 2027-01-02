// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- actual game recording / mesh inspection */
import { expect, it, vi } from 'vitest';
import { drawnGame } from './support/drawn-game';
import { placeAt } from './support/real-game';
import { importReplay,sampleReplay,type ReplayData } from '../src/race/replay';
import { encodeReplayFile, decodeReplayFile } from '../src/race/replay-file';

vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} setPlaybackHold() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));

it('records recovery work screens and tow lines in the actual scene, including backward seeking', async () => {
  localStorage.clear();
  vi.spyOn(crypto, 'getRandomValues').mockImplementation(into => { (into as Uint8Array).fill(31); return into; });
  const {game, draw, errors} = await drawnGame({quality:'Minimum'});
  try {
    game.ui.startOptions(game.vehicle);
    document.querySelector<HTMLSelectElement>('#start-mode')!.value='free-drive';
    await game.action('begin');
    await placeAt(game,45000,{speed:0,elapsedS:1125.1,rivalGapM:9000,seed:20261226});
    if(!game.campaign.traffic.agents.length)game.promoteGrid();
    await draw(6);
    const actor=[...game.worldActors.scene.ground.values()].find((a:any)=>a.kind==='civilian'&&!a.incident&&!a.crew&&!a.vehicle.destroyed) as any;
    expect(actor).toBeDefined();
    expect(game.physicalAgents.states.has(actor.id)).toBe(true);
    const scene=game.renderer.scene;
    const meshes=(name:string)=>scene.meshes.filter((m:any)=>m.name===name&&m.isEnabled());
    const update=()=>{
      game.renderer.update(game.vehicle,game.campaign,0,game.physics.body.rotation());
      expect(game.renderer.render(1000/60,60)).toBe(true);
    };
    const state=()=>['portable work screen','tow-line'].map(name=>meshes(name).map((m:any)=>({position:m.position.asArray(),rotation:m.rotation.asArray(),scaling:m.scaling.asArray()})));
    // Seed two consecutive, legal phases of the actual promoted wreck. The
    // incident manager removes its anchor before it works behind a screen.
    // Drawing, recording, codec and replay are never mocked.
    const v=actor.vehicle;
    actor.incident={time:game.campaign.elapsedS-60,station:actor.progressM,sent:15,next:game.campaign.elapsedS+60,anchor:{x:v.position.x+7,y:v.position.y,z:v.position.z+3},recovery:{best:-1,stalled:17,effort:21,work:0}};
    update();
    const before=state();
    expect(before.map(items=>items.length)).toEqual([0,1]);
    game.recorder.clear();
    game.recordReplayFrame({throttle:0,brake:1,steer:0});
    game.campaign.elapsedS+=.2;
    delete actor.incident.anchor;
    actor.incident.recovery.work=1.5;
    update();
    const working=state();
    expect(working.map(items=>items.length)).toEqual([1,0]);
    game.recordReplayFrame({throttle:0,brake:1,steer:0});
    game.campaign.elapsedS+=.2;
    delete actor.incident;
    game.recordReplayFrame({throttle:0,brake:1,steer:0});
    const recorded:ReplayData=game.recorder.snapshot();
    const replay=await decodeReplayFile(await encodeReplayFile(recorded),recorded.datasetId,recorded.routeHash);
    const at=(time:number)=>{game.renderer.setReplayFrame(sampleReplay(replay,time));update();return state();};
    const [first,second,last]=recorded.frames.map(frame=>frame.timeS);
    const compare=(actual:ReturnType<typeof state>,expected:ReturnType<typeof state>)=>{
      expect.soft(actual.map(items=>items.length)).toEqual(expected.map(items=>items.length));
      for(let i=0;i<2;i++)if(actual[i][0]&&expected[i][0])for(const key of ['position','rotation','scaling'] as const)actual[i][0][key].forEach((n:number,j:number)=>expect.soft(n).toBeCloseTo(expected[i][0][key][j],3));
    };
    compare(at(first),before);compare(at(second),working);
    expect(at(last).map(items=>items.length)).toEqual([0,0]);
    compare(at(second),working);compare(at(first),before);
    expect.soft(replay.frames[1].vehicles.find(v=>v.id===actor.id)?.recovery?.screenFraction).toBe(.5);
    // Invalid equipment cannot silently turn into arbitrary or non-finite mesh state.
    for(const bad of [null,{}, {screenFraction:-1},{screenFraction:2},{cones:false},{anchorOffset:{x:1e20,z:0}},{anchorOffset:{x:0}}, {hookedTo:'missing'}, {hookedTo:actor.id},{hookedTo:'player'}]){
      const malformed=structuredClone(recorded);
      Object.assign(malformed.frames[0].vehicles.find(v=>v.id===actor.id)!,{recovery:bad});
      expect.soft(()=>importReplay(JSON.stringify(malformed),malformed.datasetId,malformed.routeHash)).toThrow(/recovery equipment/i);
    }
    const legacy=structuredClone(recorded);for(const frame of legacy.frames)for(const v of frame.vehicles)delete v.recovery;
    const old=importReplay(JSON.stringify(legacy),legacy.datasetId,legacy.routeHash);
    game.renderer.setReplayFrame(sampleReplay(old,first));update();
    expect(state().map(items=>items.length)).toEqual([0,0]);

    // A real, nearby promoted driver leaves a stopped wreck. The crew
    // renderer advances from its actual live pose; recording must collect
    // the completed draw, rather than fabricate a person from outside=true.
    game.renderer.setReplayFrame(null);
    const player=game.vehicle.position;
    const range=(a:any)=>Math.hypot(a.vehicle.position.x-player.x,a.vehicle.position.z-player.z);
    const driver=[...game.worldActors.scene.ground.values()].filter((a:any)=>a.kind==='civilian'&&!a.crew&&!a.vehicle.destroyed&&game.physicalAgents.states.has(a.id)&&range(a)<150).sort((a,b)=>range(a)-range(b))[0] as any;
    expect(driver).toBeDefined();
    const stopped=driver.vehicle;
    stopped.speedMps=0;stopped.crewTime=1.2;stopped.outside=true;
    driver.incident={time:game.campaign.elapsedS-10,station:driver.progressM,sent:0,next:game.campaign.elapsedS+60};
    update();
    game.campaign.elapsedS+=3;stopped.crewTime+=3;
    update();
    const pictures=game.renderer.people.recordedCrews(),picture=pictures.get(driver.id);
    expect(picture?.cue.lead).toBeDefined();
    const walkers=scene.getMeshByName('walkers');
    expect(walkers.isEnabled()).toBe(true);
    const firstMatrices=()=>Array.from(game.renderer.people.matrix.slice(0,4*16) as Float32Array);
    const firstColours=()=>Array.from(game.renderer.people.colour.slice(0,4*4) as Float32Array);
    const liveMatrices=firstMatrices(),liveColours=firstColours();
    game.recorder.clear();
    game.recordReplayFrame({throttle:0,brake:1,steer:0});
    const crewRecording=game.recorder.snapshot() as ReplayData;
    const crewFrame=crewRecording.frames[0]!;
    expect(crewFrame.vehicles.find(v=>v.id===driver.id)?.crewVisual?.lead).toBeDefined();
    const crewReplay=await decodeReplayFile(await encodeReplayFile(crewRecording),crewRecording.datasetId,crewRecording.routeHash);
    delete driver.incident;delete stopped.crewTime;stopped.outside=false;
    const crewAt=sampleReplay(crewReplay,crewFrame.timeS)!;
    game.renderer.setReplayFrame(crewAt);update();
    expect(walkers.isEnabled()).toBe(true);
    expect(game.renderer.people.recordedCrews().size).toBe(0);
    const replayMatrices=firstMatrices();
    expect(firstColours()).toEqual(liveColours);
    expect(Math.max(...replayMatrices.map((n,i)=>Math.abs(n-liveMatrices[i])))).toBeLessThan(.045);
    // An older recording has no such cues even if live actors exist.
    const crewLegacy=structuredClone(crewReplay);
    for(const frame of crewLegacy.frames)for(const vehicle of frame.vehicles)delete vehicle.crewVisual;
    game.renderer.setReplayFrame(sampleReplay(crewLegacy,crewFrame.timeS));update();
    expect(!walkers.isEnabled()||Math.max(...firstMatrices().map((n,i)=>Math.abs(n-liveMatrices[i])))>.1).toBe(true);
    game.renderer.setReplayFrame(crewAt);update();
    expect(Math.max(...firstMatrices().map((n,i)=>Math.abs(n-replayMatrices[i])))).toBeLessThan(.00001);

    expect(errors).toEqual([]);
  } finally {await game.dispose();vi.restoreAllMocks();}
},120_000);
