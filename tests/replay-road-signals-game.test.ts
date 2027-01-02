// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- real game/renderer test crosses private frame boundaries */
import { expect, it, vi } from 'vitest';
import { drawnGame } from './support/drawn-game';
import { placeAt } from './support/real-game';
import { roadScenes, newScenePlan } from '../src/world/road-scenes';
import { CLOSURE_DRIVING } from '../src/ai/lane-closures';
import { importReplay } from '../src/race/replay';
import { encodeReplayFile, decodeReplayFile } from '../src/race/replay-file';

vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount=0; unlock=async()=>undefined; pause=async()=>undefined; setPlaybackHold(){} update(){} playUI(){} playImpact(){return false;} diagnostics(){return {};} updateSettings(){} async dispose(){} } }));

it('replays both directions of portable signals, including all-red clearance, when seeking forwards and backwards', async () => {
  localStorage.clear();
  vi.spyOn(crypto,'getRandomValues').mockImplementation(into=>{(into as Uint8Array).fill(31);return into;});
  const {game, draw, errors} = await drawnGame({quality:'Minimum'});
  try {
    game.ui.startOptions(game.vehicle);
    document.querySelector<HTMLSelectElement>('#start-mode')!.value='free-drive';
    await game.action('begin');
    game.campaign.roadScenes=newScenePlan(85860390);
    const scene=roadScenes(game.route,game.campaign.roadScenes).find(s=>s.shared&&s.closedFromM>60_000)!;
    expect(scene).toBeDefined();
    await placeAt(game, scene.taperFromM-45, {scenes:true,speed:0,rivalGapM:9000,seed:20261226});
    await draw(6);
    const closures=game.laneClosures;
    expect(closures.scenes.find((s:any)=>s.id===scene.id)).toEqual(scene);
    const rendered=()=>{
      const visual=game.renderer.roadScenes.shown.get(scene.id);
      expect(visual?.ready).toBe(true);
      const lit=visual.lit as {lamp:{pattern:string}}[];
      const lamps=lit.map(({lamp},i)=>({pattern:lamp.pattern,on:visual.glowColors[i*4+3]>.01})).filter(l=>l.pattern.startsWith('signal-'));
      expect(new Set(lamps.map(l=>l.pattern)).size).toBe(4);
      return Object.fromEntries(lamps.map(l=>[l.pattern,l.on]));
    };
    const expected=(go:{ours:boolean;theirs:boolean})=>({'signal-ours-go':go.ours,'signal-ours-stop':!go.ours,'signal-theirs-go':go.theirs,'signal-theirs-stop':!go.theirs});
    const live=()=>{game.renderer.update(game.vehicle,game.campaign,0,game.physics.body.rotation());expect(game.renderer.render(1000/60,60)).toBe(true);return rendered();};
    const time=game.campaign.elapsedS, D=CLOSURE_DRIVING;
    const oppositeWaiting={progressM:scene.endM+D.oncomingWaitM+20,direction:-1,speedMps:0,laneOffsetM:scene.openLaneM,racing:false};
    const oppositeInside={...oppositeWaiting,progressM:scene.closedFromM+5,speedMps:10};
    const oursRacer={progressM:scene.taperFromM-D.ownWaitM-30,direction:1,speedMps:20,laneOffsetM:scene.openLaneM,racing:true};
    game.recorder.clear();
    const waitingRacer={...oursRacer,speedMps:0};
    const states=[{users:[oursRacer],go:{ours:true,theirs:false}},{users:[oppositeWaiting],go:{ours:false,theirs:true}},{users:[waitingRacer,oppositeInside],go:{ours:false,theirs:false}}];
    for(const [i,state] of states.entries()){
      game.campaign.elapsedS=time+i*.2;
      closures.updateTurns(state.users,game.campaign.progressM,game.campaign.elapsedS);
      expect(closures.signals(scene)).toEqual(state.go);
      expect(live()).toEqual(expected(state.go));
      game.recordReplayFrame({throttle:0,brake:0,steer:0});
    }
    const recording=game.recorder.snapshot();
    expect(recording.frames).toHaveLength(3);
    const decoded=await decodeReplayFile(await encodeReplayFile(recording),recording.datasetId,recording.routeHash);
    // Live traffic changes after recording. Past signal lamps must not follow it.
    closures.updateTurns([oursRacer],game.campaign.progressM,time+1);
    expect(closures.signals(scene)).toEqual(states[0].go);
    game.replay=decoded;
    const replayAt=(t:number)=>{game.replayTime=t;game.renderReplay(0);expect(game.renderer.render(1000/60,60)).toBe(true);return rendered();};
    for(const i of [0,1,2,1,0])expect.soft(replayAt(decoded.frames[i].timeS)).toEqual(expected(states[i].go));
    expect.soft(replayAt((decoded.frames[1].timeS+decoded.frames[2].timeS)/2)).toEqual(expected(states[1].go));
    const old=structuredClone(recording);
    for(const frame of old.frames)delete (frame as unknown as {roadSignals?:unknown}).roadSignals;
    game.replay=importReplay(JSON.stringify(old),old.datasetId,old.routeHash);
    expect(replayAt(old.frames[2].timeS)).toEqual(expected(states[0].go));
    // The optional field is bounded and strict; keep old recordings accepted.
    const snapshotState=(frame:any)=>frame.roadSignals?.find((s:any)=>s.id===scene.id);
    expect.soft(snapshotState(decoded.frames[1])).toEqual({id:scene.id,...states[1].go});
    expect.soft(snapshotState(decoded.frames[2])).toEqual({id:scene.id,...states[2].go});
    for(const bad of [
      [{id:scene.id,ours:"false",theirs:true}],
      [{id:scene.id,ours:true,theirs:true}],
      [{id:scene.id,ours:false,theirs:true},{id:scene.id,ours:false,theirs:false}],
      [{id:"",ours:false,theirs:false}],
      Array.from({length:129},(_,i)=>({id:String(i),ours:false,theirs:false})),
      {id:scene.id,ours:false,theirs:true},
    ]){
      const invalid=structuredClone(recording);
      Object.assign(invalid.frames[1],{roadSignals:bad});
      expect.soft(()=>importReplay(JSON.stringify(invalid),invalid.datasetId,invalid.routeHash)).toThrow(/road signals/i);
    }
    const noPlan=structuredClone(recording);
    delete noPlan.frames[1].roadScenes;
    Object.assign(noPlan.frames[1],{roadSignals:[{id:scene.id,ours:false,theirs:false}]});
    expect.soft(()=>importReplay(JSON.stringify(noPlan),noPlan.datasetId,noPlan.routeHash)).toThrow(/road signals/i);
    expect(errors).toEqual([]);
  }finally{await game.dispose();vi.restoreAllMocks();}
},120_000);
