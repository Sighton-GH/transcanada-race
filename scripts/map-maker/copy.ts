import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const MARK = 'node_modules/.map-maker-copy', CODE = ['src', 'scripts', 'tools', 'assets', 'public', 'package.json', 'vite.config.ts', 'tsconfig.json', 'index.html'];
const git = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });

/** Files of the checkout that differ from its commit, with what they hold. A deleted one has an empty answer. */
export function localEdits(root = '.') {
  const list = git(root, 'status', '--porcelain', '-z', '--untracked-files=all', '--no-renames', '--', ...CODE).split('\0').filter(Boolean).map(v => v.slice(3));
  return Object.fromEntries(list.sort().map(path => {
    const full = join(root, path);
    return [path, existsSync(full) ? createHash('sha256').update(readFileSync(full)).digest('hex') : ''];
  }));
}

/**
 * A second checkout beside this one, because make:leg writes over the route that the game uses. It stands at the same
 * commit with the same local edits, and has a cache of its own, so that several roads can be built at the same time.
 */
export function workCopy(name: string, rev: string, edits: string[]) {
  const work = resolve('..', name), mark = join(work, MARK);
  if (!existsSync(work))
    git('.', 'worktree', 'add', '--detach', work, rev);
  else {
    // Only a copy that this tool made is ever put back to a commit.
    if (!existsSync(mark))
      throw Error(work + ' was not made by this tool. Move it away first');
    git(work, 'checkout', '--force', '--detach', rev);
    for (const path of readFileSync(mark, 'utf8').split('\n').filter(Boolean))
      if (!edits.includes(path) && !git('.', 'ls-tree', '--name-only', rev, '--', path).trim())
        rmSync(join(work, path), { force: true });
  }
  const modules = join(work, 'node_modules');
  mkdirSync(join(modules, '.cache'), { recursive: true });
  for (const entry of readdirSync('node_modules'))
    if (!['.cache', '.vite', '.vite-temp', '.vitest-cache'].includes(entry))
      link(resolve('node_modules', entry), join(modules, entry));
  mkdirSync('node_modules/.cache/map-maker', { recursive: true });
  link(resolve('node_modules/.cache/map-maker'), join(modules, '.cache/map-maker'));
  for (const path of edits) {
    const target = join(work, path);
    if (!existsSync(path))
      rmSync(target, { force: true });
    else {
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(path, target);
    }
  }
  writeFileSync(mark, edits.join('\n'));
  return work;
}
function link(from: string, to: string) {
  if (!lstatSync(to, { throwIfNoEntry: false }))
    symlinkSync(from, to, statSync(from).isDirectory() ? 'junction' : 'file');
}
