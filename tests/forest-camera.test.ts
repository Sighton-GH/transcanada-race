import { expect, it } from 'vitest';
import { GameRenderer, type CameraMode } from '../src/render/renderer';

it('G15/G16 culls the driving view between camera changes and keeps the whole forest for rehearsal', () => {
  const forest = { singleView: false }, seen: boolean[] = [];
  // Observe the choice at submission, including draws with no intervening visual update.
  const renderer = Object.create(GameRenderer.prototype) as { mode: CameraMode; warming: boolean; drawFrame(): void };
  Object.assign(renderer, {
    world: { forest }, scene: { render() { seen.push(forest.singleView); } },
    engine: { _drawCalls: { fetchNewFrame() {} }, beginFrame() {}, endFrame() {} },
    drawTrace: [], warming: false,
  });
  for (const mode of ['watch', 'cockpit', 'photo', 'chase', 'menu', 'replay', 'cockpit'] as const) {
    renderer.mode = mode;
    renderer.drawFrame();
  }
  renderer.warming = true;
  renderer.drawFrame();
  expect(seen).toEqual([true, true, false, true, false, false, true, false]);
});
