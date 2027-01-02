// Release gates must not report success after a failed browser or play/snow/diagnostics check.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

function run(fail = '') {
  const root = mkdtempSync(join(tmpdir(), 'tcr-release-runner-'));
  try {
    const bin = join(root, 'bin'), scripts = join(root, 'scripts', 'release-check'), out = join(root, 'logs');
    mkdirSync(bin); mkdirSync(scripts, { recursive: true });
    const executable = (name: string, body: string) => {
      const path = join(bin, name); writeFileSync(path, '#!/bin/sh\n' + body + '\n'); chmodSync(path, 0o755);
    };
    executable('git', 'if [ "$1" = rev-parse ]; then echo fixture-commit; elif [ "$TCR_FAIL" = dirty ] || [ -f .changed ]; then echo " M src/fixture.ts"; fi');
    executable('npm', 'test "$TCR_FAIL" != verify');
    executable('npx', 'test "$TCR_FAIL" != browser');
    executable('sleep', 'exec /bin/sleep .05');
    // A live preview process plus deterministic fake browser checks; deliberately print "errors []" even on failure.
    executable('node', 'if [ "$1" = node_modules/vite/bin/vite.js ]; then [ "$TCR_FAIL" != preview ] || exit 1; exec /bin/sleep 30; fi\necho "errors []"\nif [ "$TCR_FAIL" = changed ] && [ "$2" = diag ]; then touch .changed; fi\ntest "$TCR_FAIL" != "$2"');
    const script = join(scripts, 'run.sh');
    writeFileSync(script, readFileSync(resolve('scripts/release-check/run.sh')));
    const result = spawnSync('bash', [script, out, '4204'], { encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH, TCR_FAIL: fail }, timeout: 10_000 });
    return { status: result.status, stdout: result.stdout, logs: Object.fromEntries(['verify', 'browser', 'play', 'snow', 'diag'].flatMap(name=>{
      try { return [[name,readFileSync(join(out, name + '.log'), 'utf8')]]; } catch { return []; }
    })) as Record<string,string> };
  } finally { rmSync(root, { recursive: true, force: true }); }
}
it('succeeds only after every release step succeeds', () => {
  const result=run();expect(result.status).toBe(0);
  for (const name of ['verify', 'browser', 'play', 'snow', 'diag']) expect(result.logs[name]).toMatch(/exit 0/);
});
it.each(['browser', 'play', 'snow', 'diag'])('reports failed %s even when later steps produce clean logs', fail => {
  const result=run(fail);expect(result.logs[fail]).toMatch(/exit 1/);
  expect(result.status).not.toBe(0);
  expect(result.logs.diag).toBeDefined(); // Retain diagnostics/evidence even when an earlier browser check fails.
});
it('stops if the source/build verification fails', () => {
  const result=run('verify');expect(result.status).not.toBe(0);expect(result.logs.browser).toBeUndefined();
});

it('rejects a dirty candidate even before verifying', () => {
  const result=run('dirty');expect(result.status).not.toBe(0);expect(result.logs.verify).toBeUndefined();
});
it('rejects a candidate that changes during otherwise successful checks', () => {
  const result=run('changed');expect(result.status).not.toBe(0);
  for(const name of ['verify','browser','play','snow','diag'])expect(result.logs[name]).toMatch(/exit 0/);
});
it('does not run checks against a stray preview server when its own server failed', () => {
  const result=run('preview');expect(result.status).not.toBe(0);expect(result.logs.play).toBeUndefined();
});

