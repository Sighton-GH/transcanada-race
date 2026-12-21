import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HANDOFF_KEEP_M, HANDOFF_NEAR_M, keepsHandoffCoverage, limitPrefetchToPlayer, stoppingCollisionSpan } from '../src/app/swept-collision-span';
import { createVehicleState, VEHICLES } from '../src/vehicles';
import { WorldRoute, type RoutePackage } from '../src/world/route';
import type { NationalDemand, NationalOccupiedSpan } from '../src/world/national-streaming';

const route = new WorldRoute(JSON.parse(readFileSync('assets/geodata/hope-drive/world/route-b49a78331277f987.json', 'utf8')) as RoutePackage);
function body(chainage: number, speedMps: number) {
  const s = route.sample(chainage), state = createVehicleState(VEHICLES[0]!, { x: s.x, y: s.y + 1, z: s.z });
  state.heading = s.heading; state.speedMps = speedMps;
  return { state, projection: route.project(s.x, s.z, chainage, 50) };
}

describe('optional prefetch limited to what the player can reach', () => {
  const bodies = [body(2000, 27), body(2100, 30), body(3400, 62), body(1200, 25)];
  const spans = bodies.map(b => stoppingCollisionSpan(route, b.state, b.projection, 1, 5));
  const demand: NationalDemand = { chainage: 2000, velocityMps: 27, latencySeconds: 4, brakingDecelerationMps2: 2, actorSpans: spans };
  const installedTo = (end: number) => (span: NationalOccupiedSpan) => span.endChainage <= end;

  it('keeps the player and bodies near it, and a far body whose span is already installed', () => {
    const out = limitPrefetchToPlayer(route, demand, bodies, 1, installedTo(1e9));
    expect(out.actorSpans).toEqual(spans);
  });
  it('gives a far body racing ahead onto uninstalled road only its installed one-second stopping span', () => {
    expect(spans[2]!.endChainage).toBeGreaterThan(4400);
    const out = limitPrefetchToPlayer(route, demand, bodies, 1, installedTo(4400));
    expect(out.actorSpans![0]).toEqual(spans[0]);
    expect(out.actorSpans![1]).toEqual(spans[1]);
    expect(out.actorSpans![2]).toEqual(stoppingCollisionSpan(route, bodies[2]!.state, bodies[2]!.projection, 1, 1));
    expect(out.actorSpans![2]!.endChainage).toBeLessThan(spans[2]!.endChainage);
    expect(out.actorSpans![3]).toEqual(spans[3]);
    expect({ ...out, actorSpans: undefined }).toEqual({ ...demand, actorSpans: undefined });
  });
  it('never limits a body within the handoff radius of the player', () => {
    const near = [bodies[0]!, body(2000 + HANDOFF_NEAR_M - 20, 62)];
    const nearSpans = near.map(b => stoppingCollisionSpan(route, b.state, b.projection, 1, 5));
    expect(limitPrefetchToPlayer(route, { ...demand, actorSpans: nearSpans }, near, 1, () => false).actorSpans).toEqual(nearSpans);
  });
  it('leaves a demand whose spans do not match the bodies unchanged', () => {
    const odd = { ...demand, actorSpans: spans.slice(0, 2) };
    expect(limitPrefetchToPlayer(route, odd, bodies, 1, () => false)).toBe(odd);
  });
});

describe('which bodies keep collision coverage near the player', () => {
  const player = body(9000, 27);
  it('keeps a body near the player even over uninstalled road', () => {
    expect(keepsHandoffCoverage(player, body(9000 + HANDOFF_NEAR_M - 30, 20), () => false)).toBe(true);
  });
  it('keeps a farther body only while its stopping span is installed and it is within the keep distance', () => {
    expect(keepsHandoffCoverage(player, body(9000 - 900, 20), () => true)).toBe(true);
    expect(keepsHandoffCoverage(player, body(9000 - 900, 20), () => false)).toBe(false);
    expect(keepsHandoffCoverage(player, body(9000 + HANDOFF_KEEP_M - 50, 60), () => true)).toBe(true);
  });
  it('releases a body kilometres behind even on installed road, so its old tile can retire', () => {
    expect(keepsHandoffCoverage(player, body(9000 - HANDOFF_KEEP_M - 100, 20), () => true)).toBe(false);
    expect(keepsHandoffCoverage(player, body(4500, 0), () => true)).toBe(false);
  });
});
