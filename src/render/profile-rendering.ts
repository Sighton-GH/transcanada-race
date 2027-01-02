import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import { waitForWebGLCompletion } from './webgl-completion';

export interface RenderingProfileOptions {
  scene: Scene;
  engine: AbstractEngine;
  canvas: HTMLCanvasElement;
  api: string;
  quality: Readonly<Record<string, string | number | boolean | null>>;
  /** Actual nodes, not names or substitute geometry. Descendants inherit disabling. */
  layers: Readonly<Record<string, readonly Node[]>>;
  /** Must throw unless the caller owns a paused, exclusive render/update lock. */
  assertPaused: () => void;
  warmup: () => Promise<void>;
  /** Exactly one synchronous engine beginFrame / scene.render / endFrame. */
  draw: () => void;
}
export interface RenderingProfileFrame {
  frame: number;
  atMs: number;
  submitMs: number;
  finishCallMs: number;
  fenceWaitMs: number;
  fencePolls: number;
  fenceSignal: 'already-signaled' | 'condition-satisfied' | 'timed-out';
  completedMs: number;
  activeIndices: number;
  activeMeshes: number;
  drawCounterBefore: number;
  drawCounterAfter: number;
  drawCounterResets: number;
  drawCounterDelta: number;
}
export interface RenderingProfile {
  schemaVersion: 2;
  scope: {
    startedAt: string;
    api: string;
    engine: string;
    renderer: { vendor: string; renderer: string; version: string };
    quality: Record<string, string | number | boolean | null>;
    width: number;
    height: number;
    camera: string | null;
    samplesPerVariant: 3;
    method: string;
    limitations: string[];
  };
  variants: {
    disabledLayer: string | null;
    nodes: { name: string; uniqueId: number; locallyEnabledBefore: boolean }[];
    frames: RenderingProfileFrame[];
  }[];
  restored: boolean;
}

const activeProfiles = new WeakSet<Scene>();

/**
 * A bounded diagnostic, never a quality preset or driving-loop measurement.
 * The caller must prevent simulation, normal rendering, camera updates, quality
 * changes and disposal until this promise settles. This helper has no clock
 * access and never resumes play. A signaled command-stream fence establishes
 * completion; its wait includes event-loop scheduling and polling. This does
 * not time compositor presentation or steady-state GPU throughput.
 */
export async function profileRendering(options: RenderingProfileOptions): Promise<RenderingProfile> {
  const { scene, engine, canvas, api, layers, assertPaused, warmup, draw } = options;
  assertPaused();
  if (activeProfiles.has(scene)) throw new Error('A rendering profile already owns this scene.');
  if (api !== 'WebGL 2') throw new Error('Rendering completion profiling requires the active WebGL 2 backend.');
  const gl = canvas.getContext('webgl2');
  if (!gl || gl.isContextLost()) throw new Error('Rendering completion profiling requires a live WebGL 2 context.');
  if (scene.getEngine() !== engine) throw new Error('Rendering profile scene and engine do not match.');
  const layerNames = Object.keys(layers);
  if (!layerNames.length) throw new Error('Rendering profiling requires actual scene layers.');
  for (const layer of layerNames) {
    if (!layers[layer].length) throw new Error(`Rendering profile layer is empty: ${layer}.`);
  }
  const nodes = [...new Set(layerNames.flatMap(layer => [...layers[layer]]))];
  for (const node of nodes) {
    if (node.isDisposed() || node.getScene() !== scene) throw new Error(`Rendering profile node is unavailable: ${node.name}.`);
  }
  // Local state matters: using isEnabled() with ancestors would accidentally
  // disable an originally enabled child of a disabled parent on restoration.
  const enabled = new Map(nodes.map(node => [node, node.isEnabled(false)]));
  const camera = scene.activeCamera;
  const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const report: RenderingProfile = {
    schemaVersion: 2,
    scope: {
      startedAt: new Date().toISOString(), api, engine: engine.getClassName(),
      renderer: {
        vendor: String(gl.getParameter(rendererInfo?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR)),
        renderer: String(gl.getParameter(rendererInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)),
        version: String(gl.getParameter(gl.VERSION)),
      },
      quality: { ...options.quality }, width: engine.getRenderWidth(), height: engine.getRenderHeight(),
      camera: scene.activeCamera?.name ?? null, samplesPerVariant: 3,
      method: 'Paused exclusive scene; warmup and signaled WebGL fence per variant; three requestAnimationFrame-separated draws, each followed by finish (call duration only), fenceSync, flush and asynchronous zero-timeout clientWaitSync polling. One layer disabled at a time.',
      limitations: [
        'Small controlled diagnostic; no hardware benchmark, gameplay frame rate, visual acceptance or release acceptance.',
        'finishCallMs is only the API call duration: Chromium implements finish as flush. It is not evidence of GPU completion.',
        'fenceWaitMs and completedMs include driver work, 4 ms polling and browser event-loop scheduling; they are not isolated GPU shader timings or presentation frame rates.',
        'One-layer removal can change occlusion, overdraw and lighting; variant differences are not additive layer costs.',
        'The diagnostic resets the draw counter before each draw; the single-frame callback may also reset it at frame start. Counters are diagnostic state, not simulation state.',
      ],
    },
    variants: [], restored: false,
  };
  const check = () => {
    assertPaused();
    if (gl.isContextLost()) throw new Error('WebGL context was lost during rendering profiling.');
    if (scene.activeCamera !== camera || engine.getRenderWidth() !== report.scope.width || engine.getRenderHeight() !== report.scope.height) {
      throw new Error('Rendering profile camera or dimensions changed during measurement.');
    }
    if (nodes.some(node => node.isDisposed())) throw new Error('Scene nodes were disposed during rendering profiling.');
  };
  const restore = () => {
    // Attempt every restoration even if a callback disposed a node or a setter
    // failed; throw afterward so a partial restoration cannot look successful.
    const failures: unknown[] = [];
    for (const [node, value] of enabled) {
      try {
        if (node.isDisposed()) throw new Error(`Cannot restore disposed rendering profile node: ${node.name}.`);
        node.setEnabled(value);
      } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, 'Rendering profile could not restore every node.');
  };
  activeProfiles.add(scene);
  let failure: unknown;
  let failed = false;
  try {
    for (const disabledLayer of [null, ...layerNames]) {
      check();
      const selected = disabledLayer !== null ? [...new Set(layers[disabledLayer])] : [];
      try {
        for (const node of selected) node.setEnabled(false);
        await warmup();
        check();
        await waitForWebGLCompletion(gl, check, 10000, { nudge: true });
        const variant: RenderingProfile['variants'][number] = {
          disabledLayer,
          nodes: selected.map(node => ({ name: node.name, uniqueId: node.uniqueId, locallyEnabledBefore: enabled.get(node)! })),
          frames: [],
        };
        for (let frame = 0; frame < 3; frame++) {
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          check();
          const counter = engine._drawCalls;
          counter.fetchNewFrame();
          const before = counter.current, resetBefore = counter.count;
          const start = performance.now();
          draw();
          const submitted = performance.now(), after = counter.current, resets = counter.count - resetBefore;
          gl.finish();
          const finishedCall = performance.now();
          const fence = await waitForWebGLCompletion(gl, check, 10000, { nudge: true });
          const completed = performance.now();
          variant.frames.push({
            frame, atMs: start, submitMs: submitted - start, finishCallMs: finishedCall - submitted, fenceWaitMs: fence.waitMs, fencePolls: fence.polls, fenceSignal: fence.signal, completedMs: completed - start,
            activeIndices: scene.getActiveIndices(), activeMeshes: scene.getActiveMeshes().length,
            drawCounterBefore: before, drawCounterAfter: after, drawCounterResets: resets,
            drawCounterDelta: after - before,
          });
        }
        check();
        report.variants.push(variant);
      } finally { restore(); }
    }
  } catch (error) { failure = error; failed = true; }
  finally {
    try { restore(); report.restored = true; }
    catch (error) { failure = failed ? new AggregateError([failure, error], 'Rendering profile failed and restoration failed.') : error; failed = true; }
    activeProfiles.delete(scene);
  }
  if (failed) throw failure;
  return report;
}
