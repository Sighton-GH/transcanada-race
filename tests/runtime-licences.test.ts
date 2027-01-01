import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Notice { path: string; sha256: string }
interface Entry { name: string; version?: string; license: string; repository?: string; noticeFiles: Notice[] }

const entries = JSON.parse(readFileSync('public/licenses/runtime-dependencies.json', 'utf8')) as Entry[];
const dependencies = JSON.parse(readFileSync('package.json', 'utf8')).dependencies as Record<string, string>;

describe('the licences the site ships', () => {
  it('lists every runtime dependency at the version that is installed', () => {
    for (const [name, version] of Object.entries(dependencies)) {
      const entry = entries.find(candidate => candidate.name === name);
      expect(entry, `${name} is missing from runtime-dependencies.json`).toBeDefined();
      expect(entry!.version, `${name} version`).toBe(version);
      expect(entry!.license, `${name} licence`).toBeTruthy();
    }
  });
  it('ships every notice file it names, unchanged', () => {
    for (const entry of entries) {
      expect(entry.noticeFiles.length, `${entry.name} notice files`).toBeGreaterThan(0);
      for (const notice of entry.noticeFiles) {
        const text = readFileSync(`public/${notice.path}`);
        expect(createHash('sha256').update(text).digest('hex'), `${notice.path}`).toBe(notice.sha256);
      }
    }
  });
  it('names every licence text that is shipped, so none is orphaned', () => {
    const named = new Set(entries.flatMap(entry => entry.noticeFiles.map(notice => notice.path)));
    for (const file of readdirSync('public/licenses')) {
      if (file === 'runtime-dependencies.json') continue;
      expect(named.has(`licenses/${file}`), `${file} is shipped but named by no entry`).toBe(true);
    }
  });
});
