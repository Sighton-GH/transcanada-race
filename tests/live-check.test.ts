import { expect, it } from 'vitest';
import { compareLive, GRACE_MINUTES, sampleAssets } from '../scripts/live-check.mjs';

// G18: the check that the live site serves what main holds (scripts/live-check.mjs, .github/workflows/live.yml).
const main = 'a'.repeat(40), older = 'b'.repeat(40), assets = [{ path: 'assets/index.js', bytes: 9, sha256: '1' }, { path: 'index.html', bytes: 9, sha256: '0' }, { path: '_headers', bytes: 9, sha256: '2' }, { path: 'world/road.json', bytes: 9, sha256: '3' }, { path: 'world/large.bin', bytes: 9e6, sha256: '4' }];
it('passes the same commit, and an older one only while the host may still be building', () => {
  expect(compareLive({ sourceSha: main, dirty: false, assets }, main, 9999)).toEqual([]);
  expect(compareLive({ sourceSha: older, dirty: false, assets }, main, GRACE_MINUTES - 1)).toEqual([]);
  expect(compareLive({ sourceSha: older, dirty: false, assets }, main, GRACE_MINUTES + 30)).toEqual(['the live site was built from bbbbbbb, but main has held aaaaaaa for 90 minutes']);
});
it('fails a build from files in no commit, and an answer that is no manifest', () => {
  expect(compareLive({ sourceSha: main, dirty: true, assets }, main, 0)).toHaveLength(1);
  for (const broken of [null, undefined, { sourceSha: 'main', dirty: false, assets }, { sourceSha: main, dirty: false, assets: [] }]) expect(compareLive(broken, main, 0)).toEqual(['the live build-manifest.json is missing or unreadable']);
});
it('compares files that the host sends as they are', () => { expect(sampleAssets(assets).map(a => a.path)).toEqual(['assets/index.js', 'world/road.json']); });
