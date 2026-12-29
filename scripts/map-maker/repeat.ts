import { readdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sha } from './write-package.ts';
export function manifest(work: string, worlds: string[], generated: Record<string, string>) {
  const hashes = { ...generated };
  function visit(path: string) {
    const full = join(work, path);
    if (!existsSync(full))
      return;
    if (statSync(full).isDirectory()) {
      for (const file of readdirSync(full, { withFileTypes: true }))
        if (!file.isSymbolicLink())
          visit(join(path, file.name));
    }
    else
      hashes[path] = sha(readFileSync(full));
  }
  for (const path of [...worlds, 'src/race/generated', 'src/world/generated', 'scripts/road-links/active-rules.ts'])
    visit(path);
  return hashes;
}
export function changed(a: Record<string, string>, b: Record<string, string>) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(path => a[path] !== b[path]).sort();
}
export function alternate(args: string[]) {
  const out = args.slice(), i = args.indexOf('--workers');
  if (i < 0)
    out.push('--workers', '8');
  else
    out[i + 1] = args[i + 1] === '1' ? '8' : '1';
  return out;
}
