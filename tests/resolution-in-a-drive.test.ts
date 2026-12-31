import { expect, it, vi } from 'vitest';
import { defaultSettings } from '../src/app/settings';
import { AdaptiveQuality } from '../src/render/quality';
import { GameRenderer } from '../src/render/renderer';

/** The renderer as it stands in a drive on Auto, with what a change of level touches as stubs. */
function driving(resolutionLines: number) {
  const adaptive = new AdaptiveQuality(); if (resolutionLines) adaptive.resolutionChosen(true); else adaptive.scale = .7; adaptive.tier = 4;
  const applyScale = vi.fn(), renderer = Object.create(GameRenderer.prototype) as { setLevelWhileDriving(): void; lastScale: number };
  Object.assign(renderer, { settings: { ...defaultSettings(), quality: 'Auto', resolutionLines }, adaptive, preparedTier: 2, autoTier: 2, lastScale: 1, maxPixelRatio: 1.5, mode: 'chase', carTier: 2,
    world: { setQuality: vi.fn() }, atmosphere: { setQuality: vi.fn() }, camera: {}, orbit: {}, reachOfCars: vi.fn(), fitZoom: vi.fn(), applyScale });
  return { renderer, applyScale };
}

it('G15/G16 keeps a resolution set by hand when Auto changes its step in the middle of a drive', () => {
  vi.stubGlobal('screen', { width: 2560, height: 1440 }); vi.stubGlobal('devicePixelRatio', 1); vi.stubGlobal('window', { devicePixelRatio: 1, outerWidth: 2560, innerWidth: 2560 });
  const held = driving(1080); held.renderer.setLevelWhileDriving();
  expect(held.applyScale.mock.calls).toEqual([[expect.closeTo(.75, 4)]]); expect(held.renderer.lastScale).toBeCloseTo(.75, 4);
  const own = driving(0); own.renderer.setLevelWhileDriving(); expect(own.applyScale.mock.calls).toEqual([[.7]]);
  vi.unstubAllGlobals();
});

it('G16 judges a drive as too slow by pictures at the resolution it has now', () => {
  const q = new AdaptiveQuality(); q.typicalMs = 80; q.resolutionChosen(true); expect(q.typicalMs).toBeNull();
});
