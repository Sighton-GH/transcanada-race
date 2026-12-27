import { expect, it } from 'vitest';
import { shaderGuard } from '../scripts/speed-drive/shader-guard.mjs';

it.each(['shader', 'pipeline', 'pipelineAsync'])('fails a drive that creates a %s after resume', kind => {
  const guard = shaderGuard();
  guard.record('texture', 'next square');
  guard.verify(5, 1, 1);
  guard.record(kind, 'mirror');
  expect(() => guard.verify(6, 1, 1)).toThrow('mirror');
});

it('does not certify empty or interrupted drives', () => {
  const guard = shaderGuard();
  expect(() => guard.verify(0, 1, 1)).toThrow();
  expect(() => guard.verify(5, 1, 2)).toThrow();
});
