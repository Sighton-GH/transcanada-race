import { expect, it, vi } from 'vitest';
import { defaultSettings } from '../src/app/settings';
import { QUALITY } from '../src/render/quality';
import { GameRenderer } from '../src/render/renderer';

// Exercise the real renderer's settings path, with only the expensive GPU objects replaced.
function fixture() {
  const settings = { ...defaultSettings(), quality: 'Minimum' as const };
  const renderer = Object.create(GameRenderer.prototype) as GameRenderer;
  const setWorldQuality = vi.fn(), resize = vi.fn(), resolutionChosen = vi.fn(), shadowDisposal = vi.fn();
  Object.assign(renderer, {
    settings, adaptive: { tier: 6, scale: .7, resolutionChosen }, activeProfile: () => QUALITY.Minimum, chosenScale: () => null,
    canvas: { clientWidth: 1600, clientHeight: 900 }, camera: {}, orbit: {}, mode: 'menu',
    reshapeCars: vi.fn(), world: { setQuality: setWorldQuality, casters: { use: vi.fn() } }, weather: { setQuality: vi.fn() },
    roadScenes: { setDetail: vi.fn(), resetShadows: vi.fn() }, fitZoom: vi.fn(), atmosphere: { setQuality: vi.fn() }, waterPicture: { setQuality: vi.fn() },
    post: { setLevel: vi.fn() }, applyScale: vi.fn(), reflectionSize: 32, scene: { environmentTexture: {} }, refreshEnvironment: vi.fn(),
    shadow: { dispose: shadowDisposal }, npcDetail: new Map(), engine: { resize },
  });
  return { renderer, settings, setWorldQuality, resize, resolutionChosen, shadowDisposal };
}
it('applies non-layout settings and FOV without rebuilding the world or disposing shadows repeatedly', () => {
  const { renderer, settings, setWorldQuality, resize, shadowDisposal } = fixture();
  renderer.setQuality(settings);
  for (const volume of [.2, .4, .5, .5]) renderer.setQuality({ ...settings, master: volume });
  renderer.setQuality({ ...settings, targetFps: 144, textScale: 1.2, reducedMotion: true, fov: 80 });
  expect(renderer.camera.fov).toBeCloseTo(80 * Math.PI / 180);
  expect(setWorldQuality).toHaveBeenCalledTimes(1);
  expect(resize).toHaveBeenCalledTimes(1);
  expect(shadowDisposal).toHaveBeenCalledTimes(1);
});
it('retains real layout updates, even for an in-place change to the original settings object', () => {
  const { renderer, settings, setWorldQuality, resolutionChosen } = fixture();
  renderer.setQuality(settings);
  settings.renderDistanceM = 2000; renderer.setQuality(settings);
  settings.resolutionLines = 720; renderer.setQuality(settings);
  renderer.setQuality(settings);
  expect(setWorldQuality).toHaveBeenCalledTimes(3);
  expect(resolutionChosen).toHaveBeenCalledExactlyOnceWith(true);
});
it('allows the explicit deferred Auto warmup to rebuild the same chosen layout', () => {
  const { renderer, settings, setWorldQuality } = fixture();
  const auto = { ...settings, quality: 'Auto' as const };
  renderer.setQuality(auto);
  renderer.setQuality(auto, true);
  expect(setWorldQuality).toHaveBeenCalledTimes(2);
});
