import {ROAD_GEOMETRY_VERSION,type RoadGeometryVersion} from '../src/storage/save';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createCampaign, stepCampaign } from '../src/race/campaign';
import { decodeSave, encodeSave, validateSnapshot, SaveError, assertJsonValue } from '../src/storage/save';
import type { GameSnapshot } from '../src/storage/save';
import { VEHICLES, createVehicleState } from '../src/vehicles';
const carId = VEHICLES[0]!.id;
function snapshot(): GameSnapshot {
  return { schemaVersion: 1, releaseId: 'unit-fixture-build', datasetId: 'synthetic-world', routeHash: 'synthetic-hash', campaign: createCampaign({ carId, vehicleIds: VEHICLES.map(v => v.id), seed: 42 }), vehicle: createVehicleState(carId), globalPosition: { lat: 49.37, lon: -123.27, height: 5 }, settingsRef: 'settings-v1' };
}
describe('save integrity, schema and compatibility', () => {
  it('round trips all state including 15 rival physics/resource histories', async () => {
    const source = snapshot();
    const result = await decodeSave(await encodeSave(source));
    expect(result).toEqual(source); expect(result).not.toBe(source);
    result.campaign.rivals[0]!.history.push({ elapsedS: 0, progressM: 0, kind: 'test', detail: 'Detached' });
    expect(source.campaign.rivals[0]!.history).toHaveLength(0);
  });
  it('detaches before an asynchronous checksum permits live state changes', async () => {
    const source = snapshot(); const pending = encodeSave(source);
    source.campaign.stats.collisions = 7;
    expect((await decodeSave(await pending)).campaign.stats.collisions).toBe(0);
  });
  it('rejects changed valid numeric data against the original checksum', async () => {
    const envelope = JSON.parse(await encodeSave(snapshot())); envelope.snapshot.campaign.stats.retries = 12;
    await expect(decodeSave(JSON.stringify(envelope))).rejects.toMatchObject({ code: 'checksum' });
  });
  it('rejects malformed, nonfinite, missing and duplicate rival data', async () => {
    const source = snapshot(); source.campaign.rivals[0]!.energy = NaN;
    await expect(encodeSave(source)).rejects.toBeInstanceOf(SaveError);
    const missing = snapshot(); missing.campaign.rivals.pop();
    expect(() => validateSnapshot(missing)).toThrow(/complete rival/);
    const duplicate = snapshot(); duplicate.campaign.rivals[0]!.id = duplicate.campaign.rivals[1]!.id;
    expect(() => validateSnapshot(duplicate)).toThrow(/Duplicate/);
    const broken = snapshot(); (broken.campaign.rivals[0]!.vehicle as unknown as { gear: number }).gear = 900;
    expect(() => validateSnapshot(broken)).toThrow(/physics/);
  });
  it('rejects structurally malformed subsystem records before computing a checksum', async () => {
    const objective = snapshot();
    (objective.campaign.director as unknown as { active: object }).active = {};
    await expect(encodeSave(objective)).rejects.toThrow(/event/);
    const checkpoint = snapshot();
    (checkpoint.campaign.checkpointEvents as unknown[]).push(null);
    await expect(encodeSave(checkpoint)).rejects.toThrow(/checkpoint/);
    const history = snapshot();
    (history.campaign.rivals[0]!.history as unknown[]).push({ kind: 'checkpoint' });
    await expect(encodeSave(history)).rejects.toThrow(/history/);
    const player = snapshot();
    (player.vehicle as { speedMps: unknown }).speedMps = null;
    await expect(encodeSave(player)).rejects.toThrow(/Vehicle state/);
  });
  it.each([null, { at: 0, walls: [], trees: [], land: [] }, { at: 0, walls: [], trees: [], land: [], props: [["broken", { at: {x: 0, y: 0, z: 0}, crush: 0 }]] }, { at: 0, walls: [], trees: [], land: [], props: [], cargo: [{kind: 0,x:0,y:0,z:0,q:{x:0,y:0,z:0,w:0}}] }])('rejects malformed saved surroundings, including checksum-valid imports', async surroundings => {
    const source=snapshot();Object.assign(source.campaign,{surroundings});
    // Independently produce a checksum-valid envelope, without the production encoder.
    const canonical=(v:unknown):string=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>JSON.stringify(k)+':'+canonical(x)).join(',')+'}';
    const checksum=createHash('sha256').update(canonical(source)).digest('hex');
    const raw=JSON.stringify({format:'transcanada-race-save',version:1,checksum,snapshot:source});
    const outcomes=await Promise.allSettled([encodeSave(source),decodeSave(raw)]);
    expect(outcomes.map(r=>r.status==='fulfilled'?'accepted':String(r.reason))).toEqual([expect.stringMatching(/surroundings/i),expect.stringMatching(/surroundings/i)]);
    const recovery=snapshot();recovery.recovery=source;
    expect(()=>validateSnapshot(recovery)).toThrow(/surroundings/i);
  });
  it('preserves valid saved roadside damage and legacy omission', async () => {
    const source=snapshot();
    source.campaign.surroundings={at:0,walls:[{x:0,y:0,z:0,nx:1,nz:0,dv:8}],trees:[],land:[],props:[]};
    expect(await decodeSave(await encodeSave(source))).toEqual(source);
    delete source.campaign.surroundings;
    expect(await decodeSave(await encodeSave(source))).toEqual(source);
  });
  it('saves and reloads a rival rolling backwards after a shunt', async () => {
    const source = snapshot(); const route = { id: source.datasetId, hash: source.routeHash, lengthM: 100_000, availableLengthM: 100_000, complete: false };
    const step = (state: GameSnapshot) => stepCampaign(state.campaign, 1 / 120, { progressM: state.campaign.progressM + .2, speedMps: 24 }, route);
    for (let i = 0; i < 480; i++) step(source);
    const rival = source.campaign.rivals.find(r => r.status === 'racing');
    expect(rival).toBeDefined();
    rival!.vehicle.speedMps = -6; step(source);
    expect(rival!.speedMps).toBeLessThan(0);
    const loaded = await decodeSave(await encodeSave(source));
    // JSON drops the sign of -0 slip angles, so compare with the JSON form of the source.
    expect(loaded).toEqual(JSON.parse(JSON.stringify(source)));
    for (let i = 0; i < 120; i++) { step(source); step(loaded); }
    // Stepping writes -0 slip angles into both copies again, so compare both in JSON form.
    expect(JSON.parse(JSON.stringify(loaded))).toEqual(JSON.parse(JSON.stringify(source)));
  });
  it('still rejects nonfinite or impossible rival speeds', async () => {
    for (const speed of [-301, 301]) {
      const source = snapshot(); source.campaign.rivals[0]!.speedMps = speed;
      expect(() => validateSnapshot(source)).toThrow(/rival speedMps/);
    }
    for (const speed of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const source = snapshot(); source.campaign.rivals[0]!.speedMps = speed;
      expect(() => validateSnapshot(source)).toThrow(SaveError);
    }
    const nan = snapshot(); nan.campaign.rivals[0]!.speedMps = NaN;
    await expect(encodeSave(nan)).rejects.toBeInstanceOf(SaveError);
  });
  it('rejects incompatible versions/worlds and inconsistent active clocks', async () => {
    const text = await encodeSave(snapshot());
    await expect(decodeSave(text, { routeHash: 'other' })).rejects.toMatchObject({ code: 'world' });
    const version = JSON.parse(text); version.version = 99;
    await expect(decodeSave(JSON.stringify(version))).rejects.toMatchObject({ code: 'version' });
    const clock = snapshot(); clock.campaign.worldUtcMs += 1000;
    expect(() => validateSnapshot(clock)).toThrow(/clock/);
  });
  it.each([0,-1,ROAD_GEOMETRY_VERSION+1,ROAD_GEOMETRY_VERSION+.5,ROAD_GEOMETRY_VERSION+100,'2',null])('rejects an unsupported road geometry version %s in a save or recovery before migration',async version=>{
    const source=snapshot();Object.assign(source,{canyonVersion:version});
    expect(()=>validateSnapshot(source)).toThrow(/road geometry version/i);
    await expect(encodeSave(source)).rejects.toMatchObject({code:'version'});
    const normal=snapshot();normal.recovery=Object.assign(snapshot(),{canyonVersion:version});
    expect(()=>validateSnapshot(normal)).toThrow(/road geometry version/i);
    const raw=JSON.parse(await encodeSave(snapshot()));raw.snapshot.canyonVersion=version;
    await expect(decodeSave(JSON.stringify(raw))).rejects.toMatchObject({code:'version'});
  });
  it.each(Array.from({length:ROAD_GEOMETRY_VERSION},(_,i)=>(i+1) as RoadGeometryVersion))('round-trips supported road geometry version %s',async canyonVersion=>{
    const source:GameSnapshot={...snapshot(),canyonVersion};source.recovery={...snapshot(),canyonVersion};
    expect(await decodeSave(await encodeSave(source))).toEqual(source);
  });
  it('can decode a save at the exact same structural node limit accepted by the encoder',async()=>{
    const source=snapshot(),budget={nodes:0};assertJsonValue(source,0,budget);
    let remaining=100_000-budget.nodes-1;const futureData:unknown[][]=[];
    while(remaining>0){const count=Math.min(9999,remaining-1);futureData.push(Array(count).fill(0));remaining-=count+1;}
    Object.assign(source,{futureData});
    const full={nodes:0};assertJsonValue(source,0,full);expect(full.nodes).toBe(100_000);
    const encoded=await encodeSave(source);
    expect(await decodeSave(encoded)).toEqual(source);
  });
  it('rejects unsafe object keys, giant saves and JSON coercion of unsupported data', async () => {
    await expect(decodeSave('{"__proto__":{"polluted":true}}')).rejects.toThrow(/forbidden/);
    await expect(decodeSave(' '.repeat(4 * 1024 * 1024 + 2048))).rejects.toThrow(/large/);
    const source = snapshot(); (source.vehicle as Record<string, unknown>).unsupported = undefined;
    await expect(encodeSave(source)).rejects.toThrow(/unsupported/);
  });
  it('resumes campaign deterministically from a verified save', async () => {
    const source = snapshot(); const route = { id: source.datasetId, hash: source.routeHash, lengthM: 100_000, availableLengthM: 100_000, complete: false };
    for (let i = 0; i < 480; i++) stepCampaign(source.campaign, 1 / 120, { progressM: source.campaign.progressM + .2, speedMps: 24 }, route);
    const loaded = await decodeSave(await encodeSave(source));
    for (let i = 0; i < 120; i++) {
      stepCampaign(source.campaign, 1 / 120, { progressM: source.campaign.progressM + .2, speedMps: 24 }, route);
      stepCampaign(loaded.campaign, 1 / 120, { progressM: loaded.campaign.progressM + .2, speedMps: 24 }, route);
    }
    expect(loaded.campaign).toEqual(source.campaign);
  });
});

describe('save source revision provenance',()=>{
  it('preserves the exact source revision and legacy absence in the integrity envelope',async()=>{
    const source={...snapshot(),sourceRevision:'a'.repeat(40)};
    expect(await decodeSave(await encodeSave(source))).toEqual(source);
    expect(await decodeSave(await encodeSave(snapshot()))).not.toHaveProperty('sourceRevision');
  });
  it.each(['', 'development-v0.1', 'x'.repeat(40), 'a'.repeat(39), null, 42])('rejects malformed source revision %s',async sourceRevision=>{
    await expect(encodeSave(Object.assign(snapshot(),{sourceRevision}))).rejects.toThrow(/source revision/i);
  });
  it('rejects a malformed source revision within recovery before saving',async()=>{
    const source=snapshot();
    await expect(encodeSave({...source,recovery:{...structuredClone(source),sourceRevision:'invalid'}} as GameSnapshot)).rejects.toThrow(/source revision/i);
  });
});
