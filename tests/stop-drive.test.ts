import { stripHalfWidth } from '../src/world/land-stops';
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import { WorldStreamingPilot } from '../src/app/world-streaming-pilot';
import { createVehicleState } from '../src/vehicles';
import { LANES } from '../src/world/land-sites';
import type { P3 } from '../src/world/road-links';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { pilotSections, raceWorld } from './support/ground-tiles';
import { model, nearest, pursue } from './support/link-driver';

it.each(Object.entries(LANES))(
  'drives the mapped service strip %s, stops and leaves the bay',
  async (id, line) => {
    const race = await raceWorld(),
      { route, manifest } = race;
    const path: P3[] = [];
    let last;
    for (const [lat, lon, height] of line) {
      const p = route.frame.toLocal({ lat: lat!, lon: lon!, height: height! });
      if (last) {
        const n = Math.ceil(Math.hypot(p.x - last.x, p.z - last.z));
        for (let i = 0; i < n; i++) path.push([last.x + ((p.x - last.x) * i) / n, 0, last.z + ((p.z - last.z) * i) / n]);
      }
      last = p;
    }
    const [x, , z] = path[0]!,
      next = path[5]!,
      chainage = route.project(x, z).chainage;
    const vehicle = createVehicleState(model, { x, y: route.sample(chainage).y + 1, z });
    vehicle.heading = Math.atan2(next[0] - x, next[2] - z);
    const physics = await PhysicsWorld.create(null, null, vehicle);
    physics.rebase({ ...vehicle.position });
    let y = -Infinity;
    const pilot = await WorldStreamingPilot.install(
      route,
      manifest.route.sha256,
      manifest.terrain!.sha256,
      physics,
      {
        useStreamedSurfaces() {},
        installStreamedSurface(_id, kind, mesh, _uv, a) {
          if (a && (kind === 'road' || kind === 'terrain')) {
            const h = new SurfaceSampler([mesh]).sampleHeight(x - a.x, z - a.z);
            if (h !== undefined) y = Math.max(y, h + a.y);
          }
          return () => {};
        },
      },
      new AbortController().signal,
      undefined,
      'handoff',
      undefined,
      { waterLevelLocal: race.terrain.waterLevelLocal },
      undefined,
      pilotSections(race),
    );
    try {
      pilot.resetCoverage();
      // Castle Mountain spans two tiles. Request the entire approach before
      // the low-speed drive, including the next tile across the seam.
      const acrossSeam = id === '299532565';
      expect(
        (
          await pilot.prepareCoverage({
            chainage,
            velocityMps: acrossSeam ? 36 : 0,
            latencySeconds: acrossSeam ? 10 : 0,
            brakingDecelerationMps2: 6,
          })
        ).ready,
      ).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      vehicle.position.y = y + model.cogHeightM + 0.05;
      physics.setVehicle(vehicle);
      let at = 0,
        stopped = 0,
        worst = 0;
      for (
        let tick = 0;
        tick < 120 * (id === '1591453340' || id === '1318053109' ? 95 : path.length / 3 + 30) && at < path.length - 5;
        tick++
      ) {
        const stop = at >= path.length * 0.43 && stopped < 120;
        physics.step(stop ? { throttle: 0, brake: 1, steer: 0 } : pursue(vehicle, path, at, 5), { grip: 1, gradeRad: 0 });
        if (stop && Math.abs(vehicle.speedMps) < 0.25) stopped++;
        at = nearest(path, vehicle.position.x, vehicle.position.z, at);
        worst = Math.max(worst, Math.hypot(path[at]![0] - vehicle.position.x, path[at]![2] - vehicle.position.z));
      }
      const summary = JSON.stringify({ id, at, length: path.length, worst, stopped, hits: physics.impactCount });
      expect(at, summary).toBeGreaterThanOrEqual(path.length - 5);
      expect(stopped, summary).toBe(120);
      expect(physics.impactCount, summary).toBe(0);
      expect(worst, summary).toBeLessThan(stripHalfWidth(Number(id)));
    } finally {
      pilot.dispose();
      physics.dispose();
    }
  },
  180000,
);
