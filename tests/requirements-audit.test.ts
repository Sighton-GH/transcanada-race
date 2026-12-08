import { afterEach, describe, expect, it } from 'vitest';
import { readFile, mkdtemp, writeFile, rm, symlink, mkdir } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
// @ts-expect-error Executable JavaScript audit module has no declaration file.
import { validateRegister, inspectBuild, digest, EVIDENCE_ONLY_PATHS, aggregateStatus, safeRelativePath } from '../scripts/check-requirements.mjs';

// This is an adversarial policy fixture, not passing game/release evidence.
const register = JSON.parse(await readFile(new URL('../docs/requirements.json', import.meta.url), 'utf8'));
const issueRegister = JSON.parse(await readFile(new URL('../docs/issues.json', import.meta.url), 'utf8'));
const candidateSha = '1'.repeat(40), evidenceSha = '2'.repeat(40), buildHash = '3'.repeat(64), sourceTree = '4'.repeat(40), lockHash = '5'.repeat(64);
const temporaryDirectories:string[] = [];
type RecordValue = Record<string, unknown>;
function fixture() {
  const r = structuredClone(register);
  r.candidate = { sourceSha: candidateSha, sourceTree, buildHash, packageLockSha256: lockHash };
  r.releaseVerdict = 'CANDIDATE'; r.checks = []; r.transitions = [];
  const kinds = new Set<string>();
  for (const row of r.criteria) {
    row.status = 'PASS'; row.lastVerifiedSha = candidateSha; row.issueIds = [];
    row.evidence = row.requiredEvidenceKinds.map((kind:string) => `fixture-${kind}`);
    for (const kind of row.requiredEvidenceKinds) kinds.add(kind);
  }
  for (const row of r.requirements) { row.status = 'PASS'; row.lastVerifiedSha = candidateSha; }
  for (const kind of kinds) r.checks.push({ id: `fixture-${kind}`, kind, status: 'PASS', candidateSha, buildHash, worktreeClean: true,
    criterionIds: r.criteria.filter((row:{requiredEvidenceKinds:string[]}) => row.requiredEvidenceKinds.includes(kind)).map((row:{id:string}) => row.id),
    artifacts: [{ path: 'evidence/release/logs.txt', sha256: '6'.repeat(64) }], command: 'Synthetic validator fixture only', expected: 'Reject deliberately broken records', observed: 'Policy fixture, no game acceptance', environment: 'Vitest policy fixture', reviewer: 'Test fixture', executedAt: '2026-12-07T00:00:00Z', inspection: 'Synthetic policy inspection record, not actual visuals' });
  const issues = { schemaVersion: 2, issues: [] as RecordValue[] };
  const context = { release: true, headSha: evidenceSha, candidateExists: true, candidateAncestor: true, candidateTree: sourceTree, packageLockSha256: lockHash, dirty: false, changedPaths: [] as string[], buildManifest: { sourceSha: candidateSha, dirty: false, buildHash } };
  return { r, issues, context };
}
const errors = (f:ReturnType<typeof fixture>, extra = {}) => validateRegister(f.r, f.issues, { ...f.context, ...extra }).errors as string[];
afterEach(async () => { for (const directory of temporaryDirectories.splice(0)) await rm(directory, { recursive: true, force: true }); });

describe('atomic and exact-candidate release policy, adversarial fixtures only', () => {
  it('accepts a structurally honest prerelease while refusing release', () => {
    expect(validateRegister(register, issueRegister).errors).toEqual([]);
    expect(validateRegister(register, issueRegister, { release: true }).errors).toContain('No frozen clean release candidate');
  });
  it('binds clean candidate C while preserving evidence in later commit E without a self-referential SHA', () => {
    const f = fixture();
    f.context.changedPaths = ['docs/requirements.json', 'docs/REQUIREMENTS.md', 'evidence/release/logs.txt'];
    expect(errors(f)).toEqual([]); expect(candidateSha).not.toBe(evidenceSha);
  });
  it('never grants a compound gate PASS from a subset', () => {
    const f = fixture(); f.r.criteria.find((row:{id:string}) => row.id === 'G15.09').status = 'FAIL';
    expect(errors(f).some(error => error.includes('Parent G15 must aggregate to FAIL'))).toBe(true);
    expect(aggregateStatus(['PASS', 'NOT RUN'])).toBe('NOT RUN');
  });
  it('rejects deleting an entire decision', () => {
    const f = fixture(); f.r.requirements = f.r.requirements.filter((row:{id:string}) => row.id !== 'D44');
    expect(errors(f)).toContain('Missing D44');
  });
  it('rejects dropping an atomic clause even when its parent references are also edited', () => {
    const f = fixture(); f.r.criteria = f.r.criteria.filter((row:{id:string}) => row.id !== 'G32.11');
    f.r.requirements.find((row:{id:string}) => row.id === 'G32').criterionIds.pop();
    expect(errors(f)).toContain('Missing or changed atomic scope G32');
  });
  it('rejects duplicate criteria and shared decision/gate disagreement', () => {
    const f = fixture(); f.r.criteria.push(structuredClone(f.r.criteria[0]));
    expect(errors(f)).toContain('Duplicate criterion IDs');
    const g = fixture(); g.r.criteria.find((row:{id:string}) => row.id === 'D36.01').status = 'NOT RUN';
    expect(errors(g)).toContain('Shared decision/gate acceptance disagrees D36.01');
  });
  it('requires each declared evidence kind, including actual visual/motion proof', () => {
    const f = fixture(); const row = f.r.criteria.find((row:{id:string}) => row.id === 'G23.01'); row.evidence = ['fixture-integration'];
    expect(errors(f)).toContain('Missing visual PASS proof G23.01');
    expect(errors(f)).toContain('Missing motion PASS proof G23.01');
  });
  it('rejects reusing an unrelated passing check for an atomic claim', () => {
    const f = fixture(); f.r.checks.find((check:{id:string}) => check.id === 'fixture-browser').criterionIds = ['G01.04'];
    expect(errors(f)).toContain('Missing browser PASS proof G01.05');
  });
  it('rejects stale source SHA, build hash and dirty proof', () => {
    const f = fixture(); f.r.checks[0].candidateSha = evidenceSha; f.r.checks[0].buildHash = 'f'.repeat(64); f.r.checks[0].worktreeClean = false;
    const result = errors(f); expect(result.some(error => error.startsWith('Stale check candidate'))).toBe(true); expect(result.some(error => error.startsWith('Stale check build'))).toBe(true); expect(result.some(error => error.includes('unclean candidate'))).toBe(true);
  });
  it('rejects changed source/config/test/assets and canonical prompt-pack even under docs', () => {
    for (const path of ['src/main.ts', 'package-lock.json', 'wrangler.jsonc', 'tests/browser/game.spec.ts', 'public/world/route-manifest.json', 'docs/prompt-pack/24-OWNER-FINAL-DECISIONS.md', 'docs/pretend-evidence.md']) {
      const f = fixture(); f.context.changedPaths = [path]; expect(errors(f)).toContain(`Code differs from frozen candidate: ${path}`); expect(EVIDENCE_ONLY_PATHS.has(path)).toBe(false);
    }
  });
  it('rejects changing acceptance words through an evidence-only filename', () => {
    const f = fixture(), frozen = structuredClone(f.r); f.r.criteria[0].requirement = 'A smaller substitute';
    expect(errors(f, { candidateRegister: frozen })).toContain('Evidence commit altered the frozen acceptance contract');
  });
  it('rejects removed or downgraded candidate issues', () => {
    const f = fixture(); expect(errors(f, { candidateIssues: { issues: [issueRegister.issues[0]] } })).toContain(`Evidence commit removed or weakened issue ${issueRegister.issues[0].id}`);
  });
  it('rejects a truthy boolean waiver and does not let it bypass release', () => {
    const f = fixture(); f.issues.issues.push({ ...structuredClone(issueRegister.issues[0]), ownerWaiver: true });
    expect(errors(f)).toContain(`Invalid owner waiver ${issueRegister.issues[0].id}`);
  });
  it('rejects an unrelated check as defect closure', () => {
    const f = fixture(); f.issues.issues.push({ ...structuredClone(issueRegister.issues[0]), status: 'CLOSED', closureChecks: [f.r.checks[0].id] });
    expect(errors(f)).toContain(`Issue lacks executed passing closure evidence ${issueRegister.issues[0].id}`);
  });
  it('rejects dirty evidence checkouts, mismatched build metadata and nonexistent candidate', () => {
    const f = fixture(); expect(errors(f, { dirty: true })).toContain('Evidence checkout must be clean');
    expect(errors(f, { buildManifest: { sourceSha: evidenceSha, dirty: false, buildHash } })).toContain('Build is not the clean frozen candidate');
    expect(errors(f, { candidateExists: false })).toContain('Candidate commit unavailable');
    expect(errors(f, { candidateAncestor: false })).toContain('Candidate is not an ancestor of evidence commit');
  });
  it('requires recorded transitions and actual inspection details', () => {
    const f = fixture(), previous = structuredClone(f.r); previous.criteria[0].status = 'NOT RUN';
    expect(errors(f, { previousRegister: previous }).some(error => error.startsWith('Unrecorded status transition'))).toBe(true);
    delete f.r.checks.find((check:{kind:string}) => check.kind === 'visual').inspection;
    expect(errors(f)).toContain('Missing observed inspection details fixture-visual');
  });
  it('rejects traversal, absolute paths and evidence imported as runtime data', () => {
    for (const path of ['../secret', '/etc/passwd', 'evidence/../src/main.ts', 'evidence\\file', './docs/audit.md']) expect(safeRelativePath(path)).toBe(false);
    expect(errors(fixture(), { evidenceDependencies: ['src/main.ts'] })).toContain('Runtime/build source imports evidence-only path: src/main.ts');
  });
});

describe('actual built artifact integrity with deliberately broken local fixtures', () => {
  async function buildFixture() {
    const directory = await mkdtemp(join(tmpdir(), 'tcr-audit-test-')); temporaryDirectories.push(directory);
    const content = 'fixture();\n'; await writeFile(join(directory, 'app.js'), content);
    const assets = [{ path: 'app.js', bytes: Buffer.byteLength(content), sha256: digest(content) }];
    await writeFile(join(directory, 'build-manifest.json'), JSON.stringify({ schemaVersion: 1, sourceSha: candidateSha, dirty: false, buildHash: digest(JSON.stringify(assets)), assets }));
    return directory;
  }
  it('accepts only bytes matching all declared hashes', async () => { expect((await inspectBuild(await buildFixture())).errors).toEqual([]); });
  it('rejects asset tampering without trusting the declared manifest hash', async () => {
    const directory = await buildFixture(); await writeFile(join(directory, 'app.js'), 'changed!!!\n');
    expect((await inspectBuild(directory)).errors).toContain('Build asset changed: app.js');
  });
  it('rejects extra files omitted from the asset manifest', async () => {
    const directory = await buildFixture(); await writeFile(join(directory, 'unrecorded.js'), 'unreviewed();');
    expect((await inspectBuild(directory)).errors).toContain('Build contains missing or unmanifested files');
  });
  it('rejects symlink artifacts', async () => {
    const directory = await buildFixture(); await symlink('app.js', join(directory, 'alias.js'));
    expect((await inspectBuild(directory)).errors.some((error:string) => error.includes('Symlink'))).toBe(true);
  });
});

describe('real Git candidate/evidence plumbing in a disposable synthetic repository', () => {
  it('checks the explicitly selected build against its frozen candidate and rejects subsequent source drift', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'tcr-git-audit-fixture-')); temporaryDirectories.push(directory);
    const f = fixture(), frozen = structuredClone(f.r);
    frozen.candidate = null; frozen.releaseVerdict = 'PRE-RELEASE'; frozen.checks = [];
    for (const row of [...frozen.requirements, ...frozen.criteria]) { row.status = 'NOT RUN'; row.lastVerifiedSha = null; row.evidence = []; }
    const paths = new Set<string>(f.r.criteria.flatMap((row:{implementation:string[];tests:{path:string|null}[]}) => [...row.implementation, ...row.tests.map(test => test.path).filter((path):path is string => path !== null)]));
    for (const path of paths) { await mkdir(dirname(join(directory, path)), { recursive: true }); await writeFile(join(directory, path), 'Synthetic policy fixture, not a game build.\n'); }
    await writeFile(join(directory, 'scripts/check-requirements.mjs'), await readFile(new URL('../scripts/check-requirements.mjs', import.meta.url)));
    await writeFile(join(directory, '.gitignore'), 'dist/\n/artifacts/\n');
    await writeFile(join(directory, 'package-lock.json'), '{}\n');
    await writeFile(join(directory, 'docs/requirements.json'), JSON.stringify(frozen));
    await writeFile(join(directory, 'docs/issues.json'), JSON.stringify(f.issues));
    const git = (args:string[]) => execFileSync('git', args, { cwd: directory, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git(['init', '--initial-branch=main']); git(['config', 'user.name', 'Disposable test fixture']); git(['config', 'user.email', 'fixture@example.invalid']); git(['add', '.']); git(['commit', '-m', 'Synthetic policy candidate C']);
    const c = git(['rev-parse', 'HEAD']), tree = git(['rev-parse', 'HEAD^{tree}']);
    const appBytes = 'synthetic_policy_fixture();\n', assets = [{ path: 'app.js', bytes: Buffer.byteLength(appBytes), sha256: digest(appBytes) }], hash = digest(JSON.stringify(assets));
    const build = join(directory, 'artifacts', 'isolated build');
    await mkdir(build, { recursive: true }); await writeFile(join(build, 'app.js'), appBytes);
    await writeFile(join(build, 'build-manifest.json'), JSON.stringify({ schemaVersion: 1, sourceSha: c, dirty: false, buildHash: hash, assets }));
    const proof = 'Synthetic validator test only. No software feature or release is certified.\n';
    await mkdir(join(directory, 'evidence/release'), { recursive: true }); await writeFile(join(directory, 'evidence/release/logs.txt'), proof);
    f.r.candidate = { sourceSha: c, sourceTree: tree, buildHash: hash, packageLockSha256: digest('{}\n') };
    for (const row of [...f.r.requirements, ...f.r.criteria]) row.lastVerifiedSha = c;
    for (const row of f.r.criteria) f.r.transitions.push({ criterionId: row.id, from: 'NOT RUN', to: 'PASS', reason: 'Synthetic plumbing fixture only', recordedAt: '2026-12-07T00:00:00Z' });
    for (const check of f.r.checks) { check.candidateSha = c; check.buildHash = hash; check.artifacts[0].sha256 = digest(proof); }
    await writeFile(join(directory, 'docs/requirements.json'), JSON.stringify(f.r)); git(['add', 'docs/requirements.json', 'evidence/release/logs.txt']); git(['commit', '-m', 'Synthetic evidence E for unchanged C']);
    const run = () => spawnSync(process.execPath, ['scripts/check-requirements.mjs', '--release'], {
      cwd: directory, encoding: 'utf8', env: { ...process.env, TCR_BROWSER_DIST: build },
    });
    const accepted = run(); expect(accepted.stderr).toBe(''); expect(accepted.status, accepted.stdout).toBe(0);
    const report = JSON.parse(accepted.stdout); expect(report.candidateSha).toBe(c); expect(report.evidenceCommitSha).not.toBe(c);
    await writeFile(join(build, 'app.js'), 'deliberate_isolated_asset_change();\n');
    const tampered = run(); expect(tampered.status, tampered.stdout).toBe(1);
    expect(JSON.parse(tampered.stdout).errors).toContain('Build asset changed: app.js');
    await writeFile(join(build, 'app.js'), appBytes);
    await writeFile(join(directory, 'src/main.ts'), 'deliberate_unreviewed_source_change();\n');
    const rejected = run(); expect(rejected.status).toBe(1); expect(JSON.parse(rejected.stdout).errors).toContain('Code differs from frozen candidate: src/main.ts');
  });
});
