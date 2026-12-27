import assert from 'node:assert/strict';

/** Observe from resume, including camera setup and the untimed settling
 * interval. The ordinary timing counters deliberately exclude those. */
export function shaderGuard() {
  const builds = [];
  return {
    record(kind, detail) {
      if (kind === 'shader' || kind === 'pipeline' || kind === 'pipelineAsync') builds.push([kind, detail]);
    },
    verify(frames, seconds, requested) {
      assert.ok(frames > 0 && seconds === requested, 'drive stopped before completing the shader check');
      assert.deepEqual(builds, [], 'graphics work compiled after resume: ' + JSON.stringify(builds.slice(0, 8)));
    },
  };
}
