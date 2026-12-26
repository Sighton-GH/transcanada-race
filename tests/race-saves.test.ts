/** Saves made before the race road went on past Banff (src/race/older-routes.ts, src/app/race-route.ts). */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { forgottenRoad, INDEX_MODULE, OLDER_ROUTES } from '../scripts/race-bake.mjs';
import { adoptRouteHash, migrateHopeSave } from '../src/app/race-route';
import { HopePreviewFinish } from '../src/app/hope-preview-finish';
import { createCampaign } from '../src/race';
import { RACE_INDEX } from '../src/race/generated/race-index';
import { RACE_SECTIONS } from '../src/race/legs';
import { openRaceWorld, type OpenRaceWorld } from '../src/race/open-race-world';
import { OLDER_ROUTE_HASHES } from '../src/race/older-routes';
import type { GameSnapshot } from '../src/storage';
import { decodeSave, encodeSave } from '../src/storage/save';
import { createVehicleState, getVehicleDefinition, type VehicleState } from '../src/vehicles';
import { rigidFrame } from '../src/world/drive-frame';
import { LocalFrame } from '../src/world/geodesy';
import { joinedRouteHash } from '../src/world/race-world';
import { ROAD_SURFACE_RISE_M } from '../src/world/road-surface';
import { raceWorldFetch } from './support/race-world-fetch';

const BANFF = 'c90498795fb40f5c1e07217ebcf7716f4751850f4e7c842ce19c9de42271aa2e', FRAME = { lat: 50.3, lon: -119.45, height: 0 };
type Save = GameSnapshot<VehicleState>;
let race: OpenRaceWorld;
beforeAll(async () => { race = await openRaceWorld(raceWorldFetch()); }, 60_000);

/** A race save in the release whose road had the identity `hash`, the car standing at `atM`. */
function saved(hash: string, atM: number, routeId = race.route.id): Save {
  const p = race.route.sample(atM), def = getVehicleDefinition('atlas-v16'), vehicle = createVehicleState(def, { x: p.x, y: p.y + ROAD_SURFACE_RISE_M + def.cogHeightM, z: p.z });
  vehicle.heading = p.heading;
  const campaign = createCampaign({ carId: def.id, vehicleIds: ['atlas-v16', 'atlas-v16'], seed: 3 });
  Object.assign(campaign, { datasetId: routeId, routeHash: hash, progressM: atM, validatedProgressM: atM, elapsedS: 30_000, worldUtcMs: campaign.startUtcMs + 30_000_000 });
  return { schemaVersion: 1, releaseId: 'older', datasetId: routeId, routeHash: hash, campaign, vehicle, globalPosition: race.route.frame.toGlobal(vehicle.position), settingsRef: 'settings:v1' } as Save;
}
function finishedAt(item: Save, status: 'finished' | 'finale'): Save {
  Object.assign(item.campaign, { status, finishTimeS: 29_990, finishRank: status === 'finished' ? 2 : null });
  item.campaign.rivals.forEach((rival, i) => { if (i % 2 === 0) { rival.status = 'finished'; rival.finishTimeS = 29_000 + i; } });
  return item;
}

describe('saves of a shorter race road', () => {
  it('are known by identities that are written down, not worked out', async () => {
    expect(OLDER_ROUTE_HASHES).toContain(BANFF); expect(new Set(OLDER_ROUTE_HASHES).size).toBe(OLDER_ROUTE_HASHES.length);
    expect(OLDER_ROUTE_HASHES).not.toContain(RACE_INDEX.routeHash);
    // What a release of the first n sections wrote: its last section counted with its whole length. These legs are fixed, so
    // a change here means that a package or its place on the road changed, and with it what older saves stand on.
    const release = (n: number) => joinedRouteHash(RACE_SECTIONS.slice(0, n).map((s, i) => ({ routeId: s.leg.routeId, routeSha256: RACE_INDEX.sections[i]!.route.sha256, startM: s.startM, offsetM: s.offsetM, endM: i === n - 1 ? s.startM + s.leg.lengthM : s.endM })), FRAME);
    expect(await Promise.all([1, 2, 3, 4, 5, 6, 7].map(release))).toEqual(OLDER_ROUTE_HASHES.slice(0, 7));
    expect(await release(RACE_SECTIONS.length)).toBe(RACE_INDEX.routeHash);
    expect(race.manifest.route.sha256).toBe(RACE_INDEX.routeHash);
  });

  it('are not forgotten: the bake replaces the road only once its identity is written down', () => {
    const index = readFileSync(INDEX_MODULE, 'utf8'), older = readFileSync(OLDER_ROUTES, 'utf8'), next = '1'.repeat(64);
    expect(forgottenRoad(index, older, RACE_INDEX.routeHash)).toBeNull();
    expect(forgottenRoad(index, older, next)).toBe(RACE_INDEX.routeHash);
    expect(forgottenRoad(index, older.replace('];', `  '${RACE_INDEX.routeHash}',\n];`), next)).toBeNull();
    expect(forgottenRoad(index.replace(RACE_INDEX.routeHash, BANFF), older, next)).toBeNull();
  });

  it('load as they are, and nothing else does', async () => {
    const own = saved(BANFF, 640_000), copy = structuredClone(own), out = adoptRouteHash(await decodeSave<VehicleState>(await encodeSave(own)), RACE_INDEX.routeHash);
    expect(own).toEqual(copy);
    expect(out).toEqual({ ...own, routeHash: RACE_INDEX.routeHash, campaign: { ...own.campaign, routeHash: RACE_INDEX.routeHash } });
    expect(() => adoptRouteHash(saved('0'.repeat(64), 1000), RACE_INDEX.routeHash)).toThrow('another version');
    const mixed = { ...own, recovery: saved('0'.repeat(64), 1000) };
    expect(() => adoptRouteHash(mixed, RACE_INDEX.routeHash)).toThrow('another version');
    // The car stands where it stood: the frame of the road to Banff is the same.
    expect(race.route.data.origin).toEqual(FRAME);
    const p = race.route.project(out.vehicle.position.x, out.vehicle.position.z, 640_000, 100);
    expect(Math.abs(p.chainage - 640_000)).toBeLessThan(.01); expect(p.distance).toBeLessThan(.01);
  });

  it('carry on from Banff when the run was over there, rivals and recovery checkpoint included', () => {
    const line = RACE_SECTIONS[7]!.startM, finish = HopePreviewFinish.forRace(race.route)!;
    for (const status of ['finished', 'finale'] as const) {
      const save = finishedAt(saved(BANFF, line + 40), status), out = adoptRouteHash({ ...save, recovery: finishedAt(saved(BANFF, line + 1), 'finale') }, RACE_INDEX.routeHash);
      for (const item of [out, out.recovery!]) {
        expect(item.routeHash).toBe(RACE_INDEX.routeHash); expect(item.campaign).toMatchObject({ status: 'racing', finishTimeS: null, finishRank: null, routeHash: RACE_INDEX.routeHash });
        expect(item.campaign.rivals.length).toBeGreaterThan(1);
        for (const rival of item.campaign.rivals) { expect(rival.status).not.toBe('finished'); expect(rival.finishTimeS).toBeNull(); }
        expect(() => { finish.validateRestore(item.campaign, item.vehicle); }).not.toThrow();
      }
      expect(save.campaign.status).toBe(status);
    }
    const free = saved(BANFF, line + 50); Object.assign(free.campaign, { status: 'coverage-end', paused: true });
    expect(adoptRouteHash(free, RACE_INDEX.routeHash).campaign).toMatchObject({ status: 'racing', paused: false });
    // A run that is over on today's road stays over.
    expect(adoptRouteHash(finishedAt(saved(RACE_INDEX.routeHash, 5_800_000), 'finished'), RACE_INDEX.routeHash).campaign).toMatchObject({ status: 'finished', finishRank: 2 });
  });

  it('stand on the new road where they stopped beyond the old finish line', async () => {
    const banff = await race.store.section(6), leg = RACE_SECTIONS[6]!, line = (leg.leg.finish as { chainageM: number }).chainageM, move = banff.route.packageFrame.transformTo(rigidFrame(race.route.frame));
    for (const past of [1, 20, 62, 72]) {
      const p = move.point(banff.route.sample(line + past)), q = race.route.project(p.x, p.z, leg.offsetM + line + past, 100);
      expect(Math.abs(q.chainage - (leg.offsetM + line + past)), `${past} m past the line`).toBeLessThan(3);
      expect(q.distance).toBeLessThan(3); expect(Math.abs(q.sample.y - p.y)).toBeLessThan(.6);
    }
  });

  it('of the separate drive to Hope carry over too', () => {
    const hopeFrame = new LocalFrame(race.hope.origin), item = finishedAt(saved(race.hope.routeHash, 171_330, race.hope.id), 'finished'), at = item.globalPosition;
    const back = race.route.frame.toLocal(at); expect(Math.hypot(back.x - item.vehicle.position.x, back.z - item.vehicle.position.z)).toBeLessThan(1e-3);
    item.vehicle.position = hopeFrame.toLocal(at);
    const out = migrateHopeSave(item, race.hope, { route: race.route, routeHash: RACE_INDEX.routeHash });
    expect(out).toMatchObject({ datasetId: race.route.id, routeHash: RACE_INDEX.routeHash, campaign: { status: 'racing', finishRank: null } });
    expect(Math.abs(race.route.project(out.vehicle.position.x, out.vehicle.position.z, 171_330, 100).chainage - 171_330)).toBeLessThan(.01);
    expect(() => migrateHopeSave({ ...item, datasetId: 'other' }, race.hope, { route: race.route, routeHash: 'x' })).toThrow('Not a save');
  });
});
