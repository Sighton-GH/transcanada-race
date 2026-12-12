// Normal build: the Horseshoe Bay to Hope road (the divided Trans-Canada, Highway 1).
// TCR_ROAD=horseshoe builds the earlier Horseshoe Bay opening package instead.
import { build } from 'vite';

if (process.env.TCR_ROAD === 'horseshoe') {
  await build({logLevel: 'warn'});
  await import('./build-manifest.mjs');
} else {
  process.env.TCR_HOPE_OUT ||= 'dist';
  if (!process.argv.includes('--build-only')) process.argv.push('--build-only');
  await import('./preview-hope.mjs');
}
