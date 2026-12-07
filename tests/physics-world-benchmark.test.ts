import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { availableParallelism, cpus } from 'node:os';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, VEHICLES } from '../src/vehicles';

const surface = { positions: new Float32Array([-200, 0, -100, 200, 0, -100, -200, 0, 10000, 200, 0, 10000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };

describe('bounded physical-actor CPU benchmark (G16 development evidence)', () => {
  it('measures shared-world simulation costs at 1/9/16/32 bodies and verifies cleanup', async () => {
    const measurements = [];
    for (const totalBodies of [1, 9, 16, 32]) {
      const player = createVehicleState('atlas-v16', { x: 0, y: 0.6, z: 0 });
      const world = await PhysicsWorld.create(surface, null, player);
      try {
        for (let i = 0; i < totalBodies - 1; i++) {
          world.addAgent(`bench-${i}`, createVehicleState(VEHICLES[i % VEHICLES.length]!, { x: (i % 4 + 1) * 5, y: 0.6, z: Math.floor(i / 4) * 12 }));
          world.setAgentInput(`bench-${i}`, { throttle: 0.35, brake: 0, steer: 0 });
        }
        for (let i = 0; i < 240; i++) world.step({ throttle: 0.35, brake: 0, steer: 0 });
        const times: number[] = []; const rssBefore = process.memoryUsage().rss;
        for (let i = 0; i < 1200; i++) {
          const start = performance.now(); world.step({ throttle: 0.35, brake: 0, steer: 0 }); times.push(performance.now() - start);
        }
        times.sort((a, b) => a - b);
        measurements.push({ totalBodies, ticks: 1200, simulatedSeconds: 10, medianStepMs: times[600], p95StepMs: times[1140], p99StepMs: times[1188], maxStepMs: times[1199], rssBeforeBytes: rssBefore, rssAfterBytes: process.memoryUsage().rss });
        expect(world.agentCount).toBe(totalBodies - 1);
        expect(Number.isFinite(player.position.z)).toBe(true);
        for (let i = 0; i < totalBodies - 1; i++) expect(world.removeAgent(`bench-${i}`)).not.toBeNull();
        expect(world.agentCount).toBe(0);
      } finally { world.dispose(); }
    }
    if (process.env.TCR_WRITE_PHYSICS_BENCHMARK === '1') {
      const hash = createHash('sha256');
      hash.update(readFileSync('src/app/physics-world.ts'));
      for (const path of readdirSync('src/vehicles').sort()) hash.update(path).update(readFileSync(`src/vehicles/${path}`));
      writeFileSync('assets/vehicle-reference-data/physics-benchmark.json', JSON.stringify({
        schemaVersion: 1, createdAt: new Date().toISOString(), baseCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), sourceSha256: hash.digest('hex'),
        environment: { node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model, availableParallelism: availableParallelism() },
        scope: 'CPU-only actual Rapier 120 Hz simulation in Node, synthetic flat four-triangle fixture; no renderer, no real route mesh, no GPU.',
        verdict: 'DEVELOPMENT BENCHMARK ONLY — does not establish browser FPS, GPU quality, streaming, memory soak or G16 acceptance.', measurements,
      }, null, 2) + '\n');
    }
  });
});
