// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { GameRenderer } from '../src/render/renderer';
import { defaultSettings } from '../src/app/settings';

// G22: a canvas keeps the kind of context it first gave out. Bug hunt of 25 December 2026.
vi.mock('@babylonjs/core/Engines/webgpuEngine', () => ({ WebGPUEngine: class { static IsSupportedAsync = Promise.resolve(true); initAsync = async () => { throw new Error('The device went away'); }; dispose() {} } }));
it('takes a new canvas for WebGL 2 after WebGPU got as far as the first one', async () => {
  Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true });
  const first = document.createElement('canvas'), fresh = vi.fn(() => document.createElement('canvas')), used: unknown[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) { used.push(this); return null; });
  await expect(GameRenderer.create(first, null as never, null as never, { ...defaultSettings(), api: 'webgpu' }, null as never, () => undefined, 'streamed', fresh)).rejects.toThrow();
  expect(fresh).toHaveBeenCalledTimes(1); expect(used.length).toBeGreaterThan(0); expect(used).not.toContain(first);
});
