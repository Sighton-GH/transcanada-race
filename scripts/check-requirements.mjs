import { readFile, readdir, lstat, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const STATUSES = ['PASS', 'FAIL', 'BLOCKED', 'NOT RUN'];
export const MANDATORY_IDS = [...Array.from({ length: 44 }, (_, i) => `D${String(i + 1).padStart(2, '0')}`), ...Array.from({ length: 32 }, (_, i) => `G${String(i + 1).padStart(2, '0')}`)];
// This reviewed decomposition is part of executable acceptance policy. Removing
// an atomic clause from an unfrozen register must not silently shrink the scope.
export const ATOMIC_COUNTS = Object.fromEntries(MANDATORY_IDS.map((id, i) => [id, [3,4,2,3,3,1,5,3,1,5,2,3,3,4,4,3,4,6,3,1,3,2,3,4,1,5,5,6,3,2,5,6,6,5,7,3,6,3,8,6,4,5,8,6,5,6,8,5,10,10,11,9,8,8,10,10,7,7,9,12,9,9,6,5,8,7,10,9,10,6,7,10,12,8,11,11][i]]));
// Exact filenames, never directory/glob exemptions. Adding one changes executable
// validation code and therefore requires a new clean candidate.
export const EVIDENCE_ONLY_PATHS = new Set([
  'docs/requirements.json', 'docs/REQUIREMENTS.md', 'docs/issues.json',
  'docs/KNOWN-ISSUES.md', 'docs/RELEASE-EVIDENCE.md', 'docs/STATUS.md',
  'docs/AUDIT-2026-12-07.md', 'docs/AUDIT-EVIDENCE-PROTOCOL.md',
  'evidence/release/checks.json', 'evidence/release/build-manifest.json',
  'evidence/release/logs.txt', 'evidence/release/media.zip',
]);
const SHA = /^[a-f0-9]{40}$/, DIGEST = /^[a-f0-9]{64}$/;
const KINDS = ['source-review', 'unit', 'integration', 'browser', 'visual', 'motion', 'audio', 'performance', 'host'];
const array = Array.isArray, nonempty = value => typeof value === 'string' && value.trim().length > 0;
const unique = values => new Set(values).size === values.length;
export const digest = value => createHash('sha256').update(value).digest('hex');
export function safeRelativePath(value) {
  return nonempty(value) && !value.includes('\\') && !value.includes('\0') && !value.startsWith('/') && value.split('/').every(part => part && part !== '.' && part !== '..');
}
export function aggregateStatus(statuses) {
  if (!statuses.length) return 'NOT RUN';
  if (statuses.includes('FAIL')) return 'FAIL';
  if (statuses.includes('BLOCKED')) return 'BLOCKED';
  return statuses.every(status => status === 'PASS') ? 'PASS' : 'NOT RUN';
}
/** Evidence commits may change observations, never the frozen acceptance contract. */
export function contractProjection(registry) {
  return JSON.stringify({ specVersion: registry.specVersion,
    requirements: registry.requirements.map(row => ({ id: row.id, requirement: row.requirement, acceptance: row.acceptance ?? '', criterionIds: row.criterionIds })),
    criteria: registry.criteria.map(row => ({ id: row.id, parentId: row.parentId, requirement: row.requirement, verification: row.verification, requiredEvidenceKinds: row.requiredEvidenceKinds, sharedAcceptanceWith: row.sharedAcceptanceWith ?? null })),
  });
}
export function validateRegister(registry, issueRegister, context = {}) {
  const errors = [];
  if (registry?.schemaVersion !== 2 || registry.specVersion !== '3.0' || !array(registry.requirements) || !array(registry.criteria) || !array(registry.checks) || !array(registry.transitions)) return { errors: ['Malformed v2 requirement register'], openRequirements: 76, openCriteria: null };
  if (issueRegister?.schemaVersion !== 2 || !array(issueRegister.issues)) errors.push('Malformed v2 issue register');
  const rows = registry.requirements, criteria = registry.criteria, checks = registry.checks;
  const rowsById = new Map(rows.map(row => [row.id, row])), criteriaById = new Map(criteria.map(row => [row.id, row])), checksById = new Map(checks.map(check => [check.id, check]));
  if (!unique(rows.map(row => row.id))) errors.push('Duplicate requirement IDs');
  if (!unique(criteria.map(row => row.id))) errors.push('Duplicate criterion IDs');
  if (!unique(checks.map(check => check.id))) errors.push('Duplicate check IDs');
  for (const id of MANDATORY_IDS) if (!rowsById.has(id)) errors.push(`Missing ${id}`);
  for (const row of rows) if (!MANDATORY_IDS.includes(row.id)) errors.push(`Unknown mandatory requirement ${row.id}`);
  const mapped = new Set();
  for (const row of rows) {
    if (!nonempty(row.requirement) || !nonempty(row.owner) || !STATUSES.includes(row.status) || !array(row.criterionIds) || !row.criterionIds.length || !unique(row.criterionIds)) { errors.push(`Malformed parent ${row.id}`); continue; }
    if (row.criterionIds.length !== ATOMIC_COUNTS[row.id]) errors.push(`Missing or changed atomic scope ${row.id}`);
    for (const key of ['implementation', 'tests', 'evidence']) if (!array(row[key])) errors.push(`Missing ${key} mapping ${row.id}`);
    const children = row.criterionIds.map(id => criteriaById.get(id));
    for (let index = 0; index < row.criterionIds.length; index++) {
      const id = row.criterionIds[index];
      if (id !== `${row.id}.${String(index + 1).padStart(2, '0')}`) errors.push(`Noncanonical atomic sequence ${id}`);
      if (mapped.has(id)) errors.push(`Criterion mapped twice ${id}`);
      mapped.add(id);
      if (!children[index] || children[index].parentId !== row.id) errors.push(`Missing or mismatched criterion ${id}`);
    }
    const expected = aggregateStatus(children.map(child => child?.status ?? 'NOT RUN'));
    if (row.status !== expected) errors.push(`Parent ${row.id} must aggregate to ${expected}, not ${row.status}`);
    if (row.status === 'PASS' && row.lastVerifiedSha !== registry.candidate?.sourceSha) errors.push(`Unbound parent PASS ${row.id}`);
  }
  for (const row of criteria) {
    if (!mapped.has(row.id) || !rowsById.has(row.parentId)) errors.push(`Orphan criterion ${row.id}`);
    if (!nonempty(row.requirement) || !nonempty(row.verification) || !nonempty(row.owner) || !nonempty(row.observation) || !STATUSES.includes(row.status)) errors.push(`Malformed criterion ${row.id}`);
    for (const key of ['implementation', 'tests', 'evidence', 'issueIds', 'requiredEvidenceKinds']) if (!array(row[key])) errors.push(`Missing ${key} ${row.id}`);
    if (!array(row.requiredEvidenceKinds) || !row.requiredEvidenceKinds.length || row.requiredEvidenceKinds.some(kind => !KINDS.includes(kind))) errors.push(`Invalid evidence kinds ${row.id}`);
    for (const path of row.implementation ?? []) if (!safeRelativePath(path)) errors.push(`Unsafe implementation path ${row.id}`);
    for (const test of row.tests ?? []) if (!nonempty(test.id) || (test.path !== null && !safeRelativePath(test.path)) || !nonempty(test.scope)) errors.push(`Malformed test mapping ${row.id}`);
    for (const id of row.evidence ?? []) if (!checksById.has(id)) errors.push(`Unknown check ${id} for ${row.id}`);
    if (row.sharedAcceptanceWith) {
      const shared = criteriaById.get(row.sharedAcceptanceWith);
      if (!shared || shared.requirement !== row.requirement || shared.status !== row.status || JSON.stringify(shared.requiredEvidenceKinds) !== JSON.stringify(row.requiredEvidenceKinds)) errors.push(`Shared decision/gate acceptance disagrees ${row.id}`);
    }
    if (row.status === 'PASS') {
      if (!registry.candidate || row.lastVerifiedSha !== registry.candidate.sourceSha) errors.push(`Stale/unbound atomic PASS ${row.id}`);
      const proof = (row.evidence ?? []).map(id => checksById.get(id)).filter(check => check?.status === 'PASS' && check.criterionIds?.includes(row.id));
      for (const kind of row.requiredEvidenceKinds ?? []) if (!proof.some(check => check.kind === kind)) errors.push(`Missing ${kind} PASS proof ${row.id}`);
      if (!(row.implementation ?? []).length || !(row.tests ?? []).length) errors.push(`Missing implementation/test mapping for PASS ${row.id}`);
    }
  }
  for (const check of checks) {
    if (!nonempty(check.id) || !STATUSES.includes(check.status) || !KINDS.includes(check.kind) || !array(check.criterionIds) || !check.criterionIds.length || check.criterionIds.some(id => !criteriaById.has(id))) errors.push(`Malformed check ${check.id}`);
    for (const key of ['command', 'expected', 'observed', 'environment', 'reviewer', 'executedAt']) if (!nonempty(check[key])) errors.push(`Missing check ${key}: ${check.id}`);
    if (!array(check.artifacts) || !check.artifacts.length) errors.push(`Missing check artifacts ${check.id}`);
    for (const artifact of check.artifacts ?? []) if (!safeRelativePath(artifact.path) || !DIGEST.test(artifact.sha256 ?? '')) errors.push(`Invalid artifact binding ${check.id}`);
    if (check.status === 'PASS') {
      if (check.candidateSha !== registry.candidate?.sourceSha || !SHA.test(check.candidateSha ?? '')) errors.push(`Stale check candidate ${check.id}`);
      if (check.buildHash !== registry.candidate?.buildHash || !DIGEST.test(check.buildHash ?? '')) errors.push(`Stale check build ${check.id}`);
      if (check.worktreeClean !== true) errors.push(`PASS check used an unclean candidate ${check.id}`);
      if (['visual', 'motion', 'audio', 'performance', 'browser', 'host'].includes(check.kind) && !nonempty(check.inspection)) errors.push(`Missing observed inspection details ${check.id}`);
    }
  }
  const issues = issueRegister?.issues ?? [], issueIds = new Set(issues.map(issue => issue.id));
  if (issueIds.size !== issues.length) errors.push('Duplicate issue IDs');
  for (const row of criteria) for (const id of row.issueIds ?? []) if (!issueIds.has(id)) errors.push(`Unknown issue ${id} on ${row.id}`);
  for (const issue of issues) {
    if (!nonempty(issue.id) || !['P0', 'P1', 'P2', 'P3'].includes(issue.severity) || !['OPEN', 'BLOCKED', 'CLOSED'].includes(issue.status) || !array(issue.requirements) || issue.requirements.some(id => !rowsById.has(id)) || !nonempty(issue.reproduction) || !nonempty(issue.expected) || !nonempty(issue.actual) || !nonempty(issue.nextAction)) errors.push(`Malformed issue ${issue.id}`);
    if (issue.ownerWaiver !== null && issue.ownerWaiver !== undefined) {
      const w = issue.ownerWaiver;
      if (!w || typeof w !== 'object' || w.issueId !== issue.id || w.nonMaterial !== true || w.lockedRequirementsUnaffected !== true || !nonempty(w.exactAuthorization) || !nonempty(w.authorizedBy) || !nonempty(w.authorizedAt) || !safeRelativePath(w.evidencePath) || !DIGEST.test(w.evidenceSha256 ?? '') || issue.severity === 'P0' || issue.severity === 'P1') errors.push(`Invalid owner waiver ${issue.id}`);
    }
    if (issue.status === 'CLOSED' && (!array(issue.closureChecks) || !issue.closureChecks.length || issue.closureChecks.some(id => checksById.get(id)?.status !== 'PASS' || !checksById.get(id)?.resolvedIssueIds?.includes(issue.id)))) errors.push(`Issue lacks executed passing closure evidence ${issue.id}`);
    if (issue.status !== 'CLOSED' && !issue.ownerWaiver && criteria.some(row => row.status === 'PASS' && row.issueIds?.includes(issue.id))) errors.push(`PASS criterion still has open defect ${issue.id}`);
  }
  const previousCriteria = new Map((context.previousRegister?.criteria ?? []).map(row => [row.id, row]));
  for (const row of criteria) {
    const old = previousCriteria.get(row.id);
    if (old && old.status !== row.status && !registry.transitions.some(event => event.criterionId === row.id && event.from === old.status && event.to === row.status && nonempty(event.reason) && nonempty(event.recordedAt))) errors.push(`Unrecorded status transition ${row.id}: ${old.status} -> ${row.status}`);
  }
  for (const event of registry.transitions) if (!criteriaById.has(event.criterionId) || !STATUSES.includes(event.from) || !STATUSES.includes(event.to) || event.from === event.to || !nonempty(event.reason) || !nonempty(event.recordedAt)) errors.push('Malformed status transition');
  if (registry.candidate) {
    const c = registry.candidate;
    if (!SHA.test(c.sourceSha ?? '') || !SHA.test(c.sourceTree ?? '') || !DIGEST.test(c.buildHash ?? '') || !DIGEST.test(c.packageLockSha256 ?? '')) errors.push('Malformed exact candidate binding');
    if (context.candidateExists === false) errors.push('Candidate commit unavailable');
    if (context.candidateAncestor === false) errors.push('Candidate is not an ancestor of evidence commit');
    if (context.candidateTree && c.sourceTree !== context.candidateTree) errors.push('Candidate source tree mismatch');
    if (context.packageLockSha256 && c.packageLockSha256 !== context.packageLockSha256) errors.push('Candidate lockfile mismatch');
    if (context.candidateRegister && contractProjection(context.candidateRegister) !== contractProjection(registry)) errors.push('Evidence commit altered the frozen acceptance contract');
    for (const old of context.candidateIssues?.issues ?? []) {
      const current = issues.find(issue => issue.id === old.id);
      if (!current || ['severity', 'requirements', 'reproduction', 'expected'].some(key => JSON.stringify(current[key]) !== JSON.stringify(old[key]))) errors.push(`Evidence commit removed or weakened issue ${old.id}`);
    }
    for (const path of context.changedPaths ?? []) if (!EVIDENCE_ONLY_PATHS.has(path)) errors.push(`Code differs from frozen candidate: ${path}`);
    for (const path of context.evidenceDependencies ?? []) errors.push(`Runtime/build source imports evidence-only path: ${path}`);
  }
  const openRequirements = rows.filter(row => row.status !== 'PASS').length, openCriteria = criteria.filter(row => row.status !== 'PASS').length;
  if (registry.releaseVerdict !== (openRequirements ? 'PRE-RELEASE' : 'CANDIDATE')) errors.push('Release verdict disagrees with mandatory requirements');
  if (context.release) {
    if (!registry.candidate) errors.push('No frozen clean release candidate');
    if (openRequirements || openCriteria) errors.push(`${openRequirements} mandatory requirements and ${openCriteria} atomic criteria remain open`);
    if (issues.some(issue => issue.status !== 'CLOSED' && !issue.ownerWaiver)) errors.push('Unresolved defects');
    if (context.dirty) errors.push('Evidence checkout must be clean');
    const m = context.buildManifest;
    if (!m || m.sourceSha !== registry.candidate?.sourceSha || m.dirty !== false || m.buildHash !== registry.candidate?.buildHash) errors.push('Build is not the clean frozen candidate');
    if (context.artifactErrors?.length) errors.push(...context.artifactErrors);
    if (context.evidenceErrors?.length) errors.push(...context.evidenceErrors);
  }
  return { errors, openRequirements, openCriteria };
}
function git(args) { return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
async function walk(directory) {
  const files = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = `${directory}/${item.name}`;
    if (item.isSymbolicLink()) throw new Error(`Symlink is not release evidence: ${path}`);
    if (item.isDirectory()) files.push(...await walk(path)); else files.push(path);
  }
  return files;
}
async function readBoundArtifact(path, hash) {
  if (!safeRelativePath(path)) return `Unsafe artifact path ${path}`;
  try {
    const absolute = await realpath(path), root = await realpath('.');
    if (relative(root, absolute).startsWith(`..${sep}`) || !(await lstat(path)).isFile()) return `Artifact escapes checkout or is not a file: ${path}`;
    if (digest(await readFile(path)) !== hash) return `Artifact digest mismatch: ${path}`;
  } catch { return `Artifact unavailable: ${path}`; }
  return null;
}
export async function inspectBuild(root = 'dist') {
  const errors = []; let manifest;
  try {
    manifest = JSON.parse(await readFile(`${root}/build-manifest.json`, 'utf8'));
    if (manifest.schemaVersion !== 1 || !array(manifest.assets) || !manifest.assets.length) throw new Error('Malformed build manifest');
    if (digest(JSON.stringify(manifest.assets)) !== manifest.buildHash) errors.push('Build asset-list hash mismatch');
    const names = manifest.assets.map(asset => asset.path);
    if (!unique(names)) errors.push('Duplicate build asset paths');
    const actual = (await walk(root)).filter(path => path !== `${root}/build-manifest.json`).map(path => path.slice(root.length + 1)).sort();
    if (JSON.stringify([...names].sort()) !== JSON.stringify(actual)) errors.push('Build contains missing or unmanifested files');
    for (const asset of manifest.assets) {
      if (!safeRelativePath(asset.path) || !DIGEST.test(asset.sha256 ?? '') || !Number.isSafeInteger(asset.bytes) || asset.bytes < 0) { errors.push('Unsafe/malformed build asset'); continue; }
      const bytes = await readFile(`${root}/${asset.path}`);
      if (bytes.byteLength !== asset.bytes || digest(bytes) !== asset.sha256) errors.push(`Build asset changed: ${asset.path}`);
    }
  } catch (error) { errors.push(`Build verification unavailable: ${error.message}`); }
  return { manifest, errors };
}
export async function main() {
  const registry = JSON.parse(await readFile('docs/requirements.json', 'utf8')), issues = JSON.parse(await readFile('docs/issues.json', 'utf8'));
  const headSha = git(['rev-parse', 'HEAD']);
  const context = { release: process.argv.includes('--release'), headSha, dirty: Boolean(git(['status', '--porcelain'])), evidenceErrors: [], artifactErrors: [] };
  try { const old = JSON.parse(git(['show', 'HEAD:docs/requirements.json'])); if (old.schemaVersion === 2) context.previousRegister = old; } catch { /* First migration has no v2 predecessor. */ }
  if (registry.candidate && SHA.test(registry.candidate.sourceSha ?? '')) {
    const sha = registry.candidate.sourceSha;
    try {
      context.candidateTree = git(['rev-parse', `${sha}^{tree}`]); context.candidateExists = true;
      context.packageLockSha256 = digest(execFileSync('git', ['show', `${sha}:package-lock.json`], { stdio: ['ignore', 'pipe', 'pipe'] }));
      context.candidateRegister = JSON.parse(git(['show', `${sha}:docs/requirements.json`]));
      context.candidateIssues = JSON.parse(git(['show', `${sha}:docs/issues.json`]));
      context.previousRegister = context.candidateRegister;
      context.changedPaths = git(['diff', '--name-only', sha, '--']).split('\n').filter(Boolean);
      try { git(['merge-base', '--is-ancestor', sha, headSha]); context.candidateAncestor = true; } catch { context.candidateAncestor = false; }
      context.evidenceDependencies = [];
      for (const directory of ['src', 'scripts']) for (const path of await walk(directory)) {
        if (path === 'scripts/check-requirements.mjs' || !/\.(m?js|ts|json)$/.test(path)) continue;
        const source = await readFile(path, 'utf8');
        if (/\b(?:import|require|fetch)\s*(?:\(|[^;\n]*?from\s*)["'][^"']*(?:docs\/|evidence\/)/.test(source)) context.evidenceDependencies.push(path);
      }
    } catch { context.candidateExists = false; }
  }
  for (const check of registry.checks ?? []) for (const artifact of check.artifacts ?? []) {
    const error = await readBoundArtifact(artifact.path, artifact.sha256); if (error) context.evidenceErrors.push(error);
    if (context.release) {
      try { if (digest(execFileSync('git', ['show', `${headSha}:${artifact.path}`], { stdio: ['ignore', 'pipe', 'pipe'] })) !== artifact.sha256) context.evidenceErrors.push(`Evidence differs from committed bytes: ${artifact.path}`); }
      catch { context.evidenceErrors.push(`Evidence is not preserved in evidence commit: ${artifact.path}`); }
    }
  }
  for (const issue of issues.issues ?? []) if (issue.ownerWaiver && typeof issue.ownerWaiver === 'object') {
    const error = await readBoundArtifact(issue.ownerWaiver.evidencePath, issue.ownerWaiver.evidenceSha256); if (error) context.evidenceErrors.push(error);
  }
  const missingMappings = [];
  for (const row of registry.criteria ?? []) for (const path of [...row.implementation ?? [], ...(row.tests ?? []).map(test => test.path).filter(Boolean)]) {
    try { if (!(await lstat(path)).isFile()) missingMappings.push(`Mapped file missing: ${row.id} ${path}`); } catch { missingMappings.push(`Mapped file missing: ${row.id} ${path}`); }
  }
  if (context.release) { const build = await inspectBuild(process.env.TCR_BROWSER_DIST); context.buildManifest = build.manifest; context.artifactErrors = build.errors; }
  const result = validateRegister(registry, issues, context); result.errors.push(...missingMappings, ...context.evidenceErrors);
  console.log(JSON.stringify({ status: result.errors.length ? 'FAIL' : 'PASS', scope: context.release ? 'mandatory exact-candidate release decision' : 'register structure and evidence integrity only; no gameplay certification', candidateSha: registry.candidate?.sourceSha ?? null, evidenceCommitSha: headSha, evidenceWorktreeClean: !context.dirty, openRequirements: result.openRequirements, openCriteria: result.openCriteria, verdict: result.openRequirements ? 'PRE-RELEASE' : 'CANDIDATE', errors: [...new Set(result.errors)] }, null, 2));
  if (result.errors.length) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
