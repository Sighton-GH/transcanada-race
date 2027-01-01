import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('G02/G03 checks the streamed roads against directed OSM ways every 50 m', () => {
  const result = execFileSync(process.execPath, ['scripts/audit-highway.mjs', '--check', '--no-output'], {
    encoding: 'utf8',
  });
  expect(result).toContain('Directional placement candidates');
  expect(result).toContain('Checked 18885 highway samples and 7874 westbound samples');
}, 120_000);
