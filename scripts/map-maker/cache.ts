import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname, sep } from 'node:path';
import { sha, bytes } from './write-package.ts';
import type { Note } from './types.ts';
interface Receipt {
  files: Record<string, string>;
  notes: Note[];
}
export function atomic(path: string, data: Buffer|string) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + '.' + process.pid + '.next';
  writeFileSync(temp, data);
  renameSync(temp, path);
}
export function receiptValid(files: Receipt['files'], hash: (path: string) => string | undefined) {
  const paths = Object.keys(files);
  return paths.length > 0 && paths.every(name => hash(name) === files[name]);
}
export function journal(root: string, work: string) {
  const path = (name: string) => root + '/stages/' + name + '.json';
  function hash(name: string) {
    const base = name.startsWith(root + '/') ? resolve(root) : resolve(work);
    const target = name.startsWith(root + '/') ? resolve(name) : resolve(work, name);
    if (!target.startsWith(base + sep) || !existsSync(target))
      return;
    return sha(readFileSync(target));
  }
  return {
    save(stage: string, files: Receipt['files'], notes: Note[]) { atomic(path(stage), bytes({ files, notes })); },
    load(stage: string): Receipt | undefined {
      try {
        const entry: Receipt = JSON.parse(readFileSync(path(stage), 'utf8'));
        if (receiptValid(entry.files, hash))
          return entry;
      }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
          console.error('Rebuilding unreadable stage', stage);
      }
    }
  };
}
