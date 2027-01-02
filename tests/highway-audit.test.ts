import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('G02/G03 checks the streamed roads against directed OSM ways every 50 m', () => {
  const result = execFileSync(process.execPath, ['scripts/audit-highway.mjs', '--check', '--no-output'], {
    encoding: 'utf8',
  });
  expect(result).toContain('Checked 18885 highway samples and 7906 westbound samples');
  // China Bar is modelled to its MOT record but the terrain roof needs a leg rebuild, which needs MRDEM access. The audit
  // says so by name rather than passing quietly, and this line goes when the rebuild lands.
  expect(result).toContain('Tunnel structure flags pending the rebuilt leg: km 227.703-228.338');
}, 120_000);
