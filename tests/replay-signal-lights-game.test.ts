// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any -- exercises the actual game and renderer's private recording boundary */
import { expect, it, vi } from 'vitest';
import { drawnGame } from './support/drawn-game';
import { placeAt } from './support/real-game';
import { sampleReplay, importReplay } from '../src/race/replay';
import { encodeReplayFile, decodeReplayFile } from '../src/race/replay-file';

vi.mock('../src/audio/engine', () => ({ GameAudio: class { nodeCount = 0; unlock = async () => undefined; pause = async () => undefined; update() {} playUI() {} playImpact() { return false; } diagnostics() { return {}; } updateSettings() {} async dispose() {} } }));

it('records the actual traffic signal and queued hazard lamps and draws the same lamp state when replayed', async () => {
  localStorage.clear();
  vi.spyOn(crypto, 'getRandomValues').mockImplementation(into => { (into as Uint8Array).fill(31); return into; });
  const {game, draw, errors} = await drawnGame({quality: 'Minimum'});
  try {
    game.ui.startOptions(game.vehicle);
    document.querySelector<HTMLSelectElement>('#start-mode')!.value = 'free-drive';
    await game.action('begin');
    await placeAt(game, 45_000, {speed: 0, elapsedS: 1125.1, rivalGapM: 9000, seed: 20261226});
    // The game's own restore spawns and promotes road traffic. The fixture only sets the
    // three lamp conditions; no mock recorder, actor manager or renderer is involved.
    // With a fresh seeded traffic state restore promotes the grid itself; never reset its
    // serial after it has spawned traffic, which would reuse identities.
    if (!game.campaign.traffic.agents.length) game.promoteGrid();
    await draw(6);
    console.log("traffic fixture", game.campaign.traffic.agents.length, game.worldActors.scene.ground.size, game.renderer.npc.size, game.campaign.elapsedS);
    const agents = game.campaign.traffic.agents.filter((a: any) => {
      const actor = game.worldActors.scene.ground.get(a.id);
      return actor && !actor.queue && !actor.incident && !actor.crew && !actor.vehicle.destroyed && game.renderer.npc.has(a.id);
    });
    expect(agents.length).toBeGreaterThanOrEqual(3);
    expect(new Set(game.campaign.traffic.agents.map((a: any) => a.id)).size).toBe(game.campaign.traffic.agents.length);
    const [left,right,queued] = agents;
    left.indicator = 'left'; right.indicator = 'right'; queued.indicator = 'none';
    const queueActor = game.worldActors.scene.ground.get(queued.id);
    queueActor.queue = true;
    const lamps = [left,right,queued].map((a: any) => vi.spyOn(game.renderer.npc.get(a.id), 'setLights'));
    // Invoke the actual frame update synchronously: a scheduled frame can be skipped during a
    // graphics profile transition. No snapshot/recording/renderer logic is stubbed.
    const update = () => {
      lamps.forEach(spy=>spy.mockClear());
      game.renderer.update(game.vehicle, game.campaign, 0, game.physics.body.rotation());
      // update() moves the CPU camera, but defers mesh/lamp updates until an admitted render.
      expect(game.renderer.render(1000/60, 60)).toBe(true);
      lamps.forEach(spy=>expect(spy).toHaveBeenCalled());
    };
    const expected = [{left:true,right:false},{left:false,right:true},{left:true,right:true}];
    // After the twelve simulation ticks, the 0.9s blinker is in its on half.
    update();
    console.log("live signals", [left,right,queued].map((agent, i) => ({id:agent.id, signal:agent.indicator, lamp:lamps[i].mock.lastCall?.[0]})));
    for (let i=0;i<lamps.length;i++) expect(lamps[i].mock.lastCall?.[0]).toMatchObject(expected[i]);
    game.recorder.clear();
    game.recordReplayFrame({throttle: 0,brake: 0,steer: 0});
    const recording = game.recorder.snapshot();
    const frame = recording.frames[0];
    expect(frame).toBeDefined();
    const replayed = await decodeReplayFile(await encodeReplayFile(recording), recording.datasetId, recording.routeHash);
    const sampled = sampleReplay(replayed, frame.timeS)!;
    // Live traffic state has changed; the past picture must not read the current signals/queue.
    left.indicator='right'; right.indicator='left'; queueActor.queue=false;
    game.renderer.setReplayFrame(sampled);
    update();
    for (let i=0;i<lamps.length;i++) expect.soft(lamps[i].mock.lastCall?.[0]).toMatchObject(expected[i]);
    expect.soft(sampled.vehicles.find(v=>v.id===left.id)?.indicator).toBe('left');
    expect.soft(sampled.vehicles.find(v=>v.id===right.id)?.indicator).toBe('right');
    expect.soft(sampled.vehicles.find(v=>v.id===queued.id)?.hazards).toBe(true);
    // Old recordings omit the added optional indicator; import remains supported.
    const legacy=structuredClone(recording);
    for(const vehicle of legacy.frames[0].vehicles)delete vehicle.indicator;
    const old = importReplay(JSON.stringify(legacy),legacy.datasetId,legacy.routeHash);
    expect(old).toEqual(legacy);
    game.renderer.setReplayFrame(sampleReplay(old, frame.timeS));
    update();
    for (let i=0;i<2;i++) expect(lamps[i].mock.lastCall?.[0]).toMatchObject({left:false,right:false});
    const malformed=structuredClone(recording);
    Object.assign(malformed.frames[0].vehicles.find((v:any)=>v.id===left.id),{indicator:'both'});
    expect.soft(()=>importReplay(JSON.stringify(malformed), malformed.datasetId, malformed.routeHash)).toThrow(/indicator/i);
    expect(errors).toEqual([]);
  } finally {
    await game.dispose();
    vi.restoreAllMocks();
  }
},120_000);
