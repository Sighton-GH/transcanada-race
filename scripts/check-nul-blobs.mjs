// Fails when a tracked text file contains nothing but NUL bytes. Such a file
// parses as empty, so the damage shows up as thousands of unrelated typecheck
// errors and a stopped build instead of as a corrupted commit.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

const bad = [];
for (const path of tracked) {
  const bytes = readFileSync(path);
  if (bytes.length === 0) continue;
  let nul = 0;
  for (const byte of bytes) if (byte === 0) nul += 1;
  if (nul === bytes.length) bad.push(`${path} (${bytes.length} bytes)`);
}

if (bad.length) {
  console.error('Tracked files that contain only NUL bytes:');
  for (const entry of bad) console.error(`  ${entry}`);
  process.exit(1);
}
console.log(`Blob integrity ok across ${tracked.length} tracked files.`);
