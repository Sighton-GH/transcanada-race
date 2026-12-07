// Orchestration/state-restoration tests only. NullEngine and a stub WebGL fence
// cannot establish browser rendering costs, pixels, frame rate or acceptance.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { profileRendering, type RenderingProfileOptions } from '../src/render/profile-rendering';

let engine: NullEngine;
let scene: Scene;
let now: number;
beforeEach(() => {
  engine = new NullEngine({ renderWidth: 320, renderHeight: 180, textureSize: 128, deterministicLockstep: true, lockstepMaxSteps: 4 });
  scene = new Scene(engine); now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queueMicrotask(() => { now += 16; callback(now); }); return 1;
  });
});
afterEach(() => { scene.dispose(); engine.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function fixture() {
  const water = new TransformNode('actual-water', scene), terrain = new TransformNode('actual-terrain', scene);
  const vegetation = new TransformNode('actual-vegetation', scene), car = new TransformNode('actual-car', scene);
  const nodes = [water, terrain, vegetation, car];
  const warmupStates: boolean[][] = [];
  const finish = vi.fn(() => { now += 3; });
  const gl = { finish, isContextLost: vi.fn(() => false), getExtension: () => null, getParameter: () => 'stub context; no GPU measurement', VENDOR: 1, RENDERER: 2, VERSION: 3,
    SYNC_GPU_COMMANDS_COMPLETE: 4, ALREADY_SIGNALED: 5, CONDITION_SATISFIED: 6, TIMEOUT_EXPIRED: 7, WAIT_FAILED: 8,
    fenceSync: vi.fn(() => ({})), flush: vi.fn(), deleteSync: vi.fn(), clientWaitSync: vi.fn(() => { now += 5; return 5; }),
  };
  const options: RenderingProfileOptions = {
    scene, engine, canvas: { getContext: () => gl } as unknown as HTMLCanvasElement,
    api: 'WebGL 2', quality: { name: 'Minimum', scale: .6 },
    layers: { water: [water], terrain: [terrain], vegetation: [vegetation], car: [car] },
    assertPaused: vi.fn(),
    warmup: vi.fn(async () => { warmupStates.push(nodes.map(node => node.isEnabled(false))); }),
    draw: vi.fn(() => { now += 2; engine._drawCalls.addCount(9, false); }),
  };
  return { options, nodes, water, terrain, vegetation, car, gl, finish, warmupStates };
}

describe('paused rendering diagnostic isolation', () => {
  it('measures three raw completed draws per actual layer and restores each independent variant', async () => {
    const h = fixture(); engine._drawCalls.addCount(5179, false);
    const report = await profileRendering(h.options);
    expect(report.variants.map(v => v.disabledLayer)).toEqual([null, 'water', 'terrain', 'vegetation', 'car']);
    expect(h.warmupStates).toEqual([[true, true, true, true], [false, true, true, true], [true, false, true, true], [true, true, false, true], [true, true, true, false]]);
    expect(report.variants.flatMap(v => v.frames)).toHaveLength(15);
    for (const sample of report.variants.flatMap(v => v.frames)) {
      expect(sample.submitMs).toBe(2); expect(sample.finishCallMs).toBe(3); expect(sample.fenceWaitMs).toBe(5); expect(sample.completedMs).toBe(10);
      expect(sample.fencePolls).toBe(1); expect(sample.fenceSignal).toBe('already-signaled');
      expect(sample.drawCounterBefore).toBe(0); expect(sample.drawCounterDelta).toBe(9);
    }
    expect(h.finish).toHaveBeenCalledTimes(15); expect(h.gl.fenceSync).toHaveBeenCalledTimes(20); expect(h.gl.deleteSync).toHaveBeenCalledTimes(20);
    expect(h.nodes.every(node => node.isEnabled(false))).toBe(true); expect(report.restored).toBe(true);
    expect(report.scope.quality).toEqual({ name: 'Minimum', scale: .6 });
  });

  it('accepts road and sky variants and counts a renderer that resets again at frame start', async () => {
    const h = fixture(), road = new TransformNode('actual-road', scene), sky = new TransformNode('actual-sky', scene);
    h.options.layers = { ...h.options.layers, road: [road], sky: [sky] };
    h.options.draw = () => { engine._drawCalls.fetchNewFrame(); engine._drawCalls.addCount(7, false); };
    const report = await profileRendering(h.options);
    expect(report.variants).toHaveLength(7);
    expect(report.variants.flatMap(v => v.frames).every(frame => frame.drawCounterDelta === 7 && frame.drawCounterResets === 1)).toBe(true);
    expect(road.isEnabled(false)).toBe(true); expect(sky.isEnabled(false)).toBe(true);
  });

  it('preserves locally enabled children beneath disabled parents and originally disabled nodes', async () => {
    const h = fixture(), parent = new TransformNode('disabled-parent', scene);
    h.vegetation.parent = parent; parent.setEnabled(false); h.car.setEnabled(false);
    await profileRendering(h.options);
    expect(h.vegetation.isEnabled()).toBe(false); expect(h.vegetation.isEnabled(false)).toBe(true);
    expect(parent.isEnabled(false)).toBe(false); expect(h.car.isEnabled(false)).toBe(false);
  });

  for (const phase of ['warmup', 'draw', 'fence'] as const) it(`restores nodes and releases its scene lock after a ${phase} failure`, async () => {
    const h = fixture();
    const failure = new Error(`injected ${phase} failure`);
    if (phase === 'warmup') h.options.warmup = async () => { if (!h.water.isEnabled(false)) throw failure; };
    if (phase === 'draw') h.options.draw = () => { if (!h.water.isEnabled(false)) throw failure; };
    if (phase === 'fence') h.gl.clientWaitSync.mockImplementation(() => { if (!h.water.isEnabled(false)) throw failure; return h.gl.ALREADY_SIGNALED; });
    await expect(profileRendering(h.options)).rejects.toThrow(failure);
    expect(h.nodes.every(node => node.isEnabled(false))).toBe(true);
    h.options.warmup = async () => {}; h.options.draw = () => {}; h.gl.clientWaitSync.mockImplementation(() => h.gl.ALREADY_SIGNALED);
    await expect(profileRendering(h.options)).resolves.toMatchObject({ restored: true });
  });

  it('refuses simultaneous profiles of the same scene while allowing the first to finish', async () => {
    const h = fixture(); let unblock: (() => void) | undefined;
    const pending = new Promise<void>(resolve => { unblock = resolve; });
    h.options.warmup = () => pending;
    const first = profileRendering(h.options);
    await expect(profileRendering(h.options)).rejects.toThrow(/already owns/);
    unblock!(); await expect(first).resolves.toMatchObject({ restored: true });
  });

  it('restores a disabled layer when the caller loses its exclusive paused lock during an await', async () => {
    const h = fixture(); let locked = true;
    h.options.assertPaused = () => { if (!locked) throw new Error('pause lock lost'); };
    h.options.warmup = async () => { if (!h.terrain.isEnabled(false)) locked = false; };
    await expect(profileRendering(h.options)).rejects.toThrow(/pause lock lost/);
    expect(h.nodes.every(node => node.isEnabled(false))).toBe(true);
  });

  it('rejects unsupported, missing-layer and disposed-node probes before any drawing', async () => {
    const h = fixture();
    await expect(profileRendering({ ...h.options, api: 'WebGPU' })).rejects.toThrow(/WebGL 2/);
    await expect(profileRendering({ ...h.options, layers: { water: [] } })).rejects.toThrow(/empty/);
    h.car.dispose();
    await expect(profileRendering(h.options)).rejects.toThrow(/unavailable/);
    expect(h.options.draw).not.toHaveBeenCalled(); expect(h.options.warmup).not.toHaveBeenCalled();
  });
});
