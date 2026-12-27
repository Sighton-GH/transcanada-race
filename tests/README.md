# Running tests while editing

Use Node 24 and the locked dependencies from `npm ci`. Run one of these from the repository root.

| Command | Use |
| --- | --- |
| `npm test -- tests/scene-look.test.ts` | Always run this file |
| `npm run test:changed` | Check tests affected by uncommitted changes using Vitest's Git and import graph |
| `npm run test:changed -- HEAD~1` | Include the last commit and working tree |
| `npm run test:repeat -- tests/scene-look.test.ts tests/road-scenes-flicker.test.ts` | Record dependencies on first use, then rerun affected or previously failing files within this selection |
| `npm test` | Run the complete configured Vitest suite |
| `npm run verify` | Run type checking, lint, the complete Vitest suite, build and both audits |

The repeat command uses Vitest's experimental modification-time tracking. A cold cache can run every selected file. With no file arguments the selection is the entire suite. If no files are affected, no tests execute. A changed timestamp can trigger a rerun even if the file contents match.

The two selective commands are development aids. Imported modules do not capture every input. For changes to data read from disk, art, environment variables, dependencies or test configuration, run the relevant files explicitly or use the full suite. Run `npm run verify` before integration. Browser testing remains separate via `npx playwright test --project=chromium` after a successful build.

For timing comparisons, use the same Node version, machine, selected files and worker count. Avoid concurrent builds and benchmark drives. For example, run `npm test -- tests/scene-look.test.ts tests/road-scenes-flicker.test.ts --maxWorkers=1` once on each revision.
