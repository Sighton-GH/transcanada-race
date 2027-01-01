import {ROAD_GEOMETRY_VERSION,type RoadGeometryVersion} from '../src/storage/save';
import { describe, expect, it } from 'vitest';
import { createCampaign } from '../src/race/campaign';
import { decodeReplayFile, encodeReplayFile, MAX_REPLAY_FILE_BYTES } from '../src/race/replay-file';
import { MAX_REPLAY_BYTES, ReplayRecorder, type ReplayData } from '../src/race/replay';
import { VEHICLES } from '../src/vehicles';
function fixture(): ReplayData {
  const campaign = createCampaign({ carId: VEHICLES[0]!.id, vehicleIds: VEHICLES.map(v => v.id), seed: 15 });
  return { version: 1, datasetId: 'fixture', routeHash: 'fixture-hash', capacity: 1800, sampleHz: 10,
    frames: Array.from({ length: 120 }, (_, i) => ({ timeS: i / 10, worldUtcMs: campaign.worldUtcMs + i * 100, progressM: i,
      weather: structuredClone(campaign.weather), events: [], vehicles: [{ id: 'player', carId: VEHICLES[0]!.id, x: 0, y: .5, z: i, heading: 0, speedMps: 10, steer: 0, damage: 0, wheelAngle: i, paint: '#234567' }] })) };
}
describe('bounded compressed replay transfer', () => {
  it('round-trips real gzip and integrity metadata while preserving the source and reducing repetitive scene size', async () => {
    const source = fixture(), before = structuredClone(source), encoded = await encodeReplayFile(source);
    expect(encoded.byteLength).toBeLessThan(new TextEncoder().encode(JSON.stringify(source)).byteLength / 2);
    expect(await decodeReplayFile(encoded, source.datasetId, source.routeHash)).toEqual(source); expect(source).toEqual(before);
  });
  it.each([0,-1,ROAD_GEOMETRY_VERSION+1,ROAD_GEOMETRY_VERSION+.5,ROAD_GEOMETRY_VERSION+100,'2',null])('rejects unsupported replay road geometry version %s before migration',async canyonVersion=>{
    const source=Object.assign(fixture(),{canyonVersion});
    await expect(decodeReplayFile(new TextEncoder().encode(JSON.stringify(source)),source.datasetId,source.routeHash)).rejects.toThrow(/road geometry version/i);
  });
  it.each(Array.from({length:ROAD_GEOMETRY_VERSION},(_,i)=>(i+1) as RoadGeometryVersion))('round-trips supported replay road geometry version %s',async canyonVersion=>{
    const source={...fixture(),canyonVersion};
    expect(await decodeReplayFile(await encodeReplayFile(source),source.datasetId,source.routeHash)).toEqual(source);
  });
  it('imports existing uncompressed v1 recordings and rejects another world', async () => {
    const source = fixture(); expect(await decodeReplayFile(new TextEncoder().encode(JSON.stringify(source)), 'fixture', 'fixture-hash')).toEqual(source);
    await expect(decodeReplayFile(await encodeReplayFile(source), 'different', 'fixture-hash')).rejects.toThrow(/different world/);
  });
  it.each(['container-version', 'codec', 'length', 'checksum', 'truncated', 'trailing', 'gzip'] as const)('rejects %s corruption with a clear error', async kind => {
    let bytes = await encodeReplayFile(fixture()); const header = new DataView(bytes.buffer);
    if (kind === 'container-version') header.setUint16(4, 99);
    if (kind === 'codec') header.setUint16(6, 99);
    if (kind === 'length') header.setUint32(8, header.getUint32(8) + 10);
    if (kind === 'checksum') bytes[16] = bytes[16]! ^ 255;
    if (kind === 'truncated') bytes = bytes.slice(0, 15);
    if (kind === 'trailing') { const bigger = new Uint8Array(bytes.length + 1); bigger.set(bytes); bytes = bigger; }
    if (kind === 'gzip') bytes[bytes.length - 4] = bytes[bytes.length - 4]! ^ 255;
    await expect(decodeReplayFile(bytes, 'fixture', 'fixture-hash')).rejects.toThrow(/version|format|length|integrity|truncated|trailing|damaged/i);
  });
  it('rejects excessive declared expansion before decompression and stops a dishonest expansion at its limit', async () => {
    const bytes = await encodeReplayFile(fixture()), header = new DataView(bytes.buffer);
    header.setUint32(8, MAX_REPLAY_BYTES + 1); await expect(decodeReplayFile(bytes, 'fixture', 'fixture-hash')).rejects.toThrow(/supported size/);
    header.setUint32(8, 128); await expect(decodeReplayFile(bytes, 'fixture', 'fixture-hash')).rejects.toThrow(/supported size/);
  });
  it('rejects oversized input, invalid data and unsupported JSON versions without touching game state', async () => {
    await expect(decodeReplayFile(new Uint8Array(MAX_REPLAY_FILE_BYTES + 1), 'fixture', 'fixture-hash')).rejects.toThrow(/supported size/);
    await expect(decodeReplayFile(new Uint8Array([255, 254, 0]), 'fixture', 'fixture-hash')).rejects.toThrow(/supported replay/);
    const source = fixture(); Object.assign(source, { version: 9 });
    await expect(decodeReplayFile(new TextEncoder().encode(JSON.stringify(source)), 'fixture', 'fixture-hash')).rejects.toThrow(/Unsupported replay version/);
  });
});

describe('replay source revision provenance',()=>{
  it('records the exact source revision in new replay snapshots',()=>{
    const recorder=new ReplayRecorder('fixture','fixture-hash',10,1800,'b'.repeat(40));
    expect(recorder.snapshot()).toHaveProperty('sourceRevision','b'.repeat(40));
    expect(new ReplayRecorder('fixture','fixture-hash').snapshot()).not.toHaveProperty('sourceRevision');
  });
  it('round-trips provenance in the compressed container',async()=>{
    const source={...fixture(),sourceRevision:'b'.repeat(40)};
    expect(await decodeReplayFile(await encodeReplayFile(source),source.datasetId,source.routeHash)).toEqual(source);
  });
  it.each(['', 'development-v0.1','x'.repeat(40),null,42])('rejects malformed source revision %s',async sourceRevision=>{
    const source=Object.assign(fixture(),{sourceRevision});
    await expect(decodeReplayFile(new TextEncoder().encode(JSON.stringify(source)),source.datasetId,source.routeHash)).rejects.toThrow(/source revision/i);
  });
});
