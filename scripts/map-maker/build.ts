import { compareTerrain, terrainTable } from './ground/comparison.ts';
import { trials } from './trials.ts';
import { planting } from './planting.ts';
import { alternate, changed, manifest } from './repeat.ts';
import { identity, sceneFaults } from './verification.ts';
import { escapes } from './design/escape.ts';
import { atomic, journal } from './cache.ts';
import { drives } from './drive-cli.ts';
import { selection } from './stages.ts';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import type { Grid } from './types.ts';
import { audit } from './audit.ts';
import { warm } from './warm.ts';
import { signPlan } from './signs.ts';
import { horizon } from './workers.ts';
import { towns } from './towns/index.ts';
import { active, routeStyle } from './styles.ts';
import { junctions } from './cross/index.ts';
import { inventory } from './design/support.ts';
import { mkdirSync, existsSync, symlinkSync, readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Atlas } from './types.ts';
import { checkMap } from './check-map.ts';
import { ground } from './ground/index.ts';
import { design } from './design/now.ts';
import { legs } from './write-leg.ts';
import { writePackage, sha, bytes } from './write-package.ts';
import { writeLand } from './write-land.ts';
function gridHash({ values, ...header }: Grid) {
  const hash = createHash('sha256').update(bytes(header));
  if (ArrayBuffer.isView(values))
    hash.update(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
  else
    hash.update(bytes(values));
  return hash.digest('hex');
}
export async function build(m: Atlas, pick: Record<string, string>, args: string[]) {
  const pass = (options: string[]) => run({ ...m, notes: m.notes.slice() }, pick, options);
  if (!args.includes('--check'))
    return pass(args);
  const first = await pass([...args.filter(v => v !== '--drive'), '--no-drive', '--restart', '--no-audit']);
  const snapshot = () => JSON.parse(readFileSync(first + '/repeat.json', 'utf8'));
  const before = snapshot();
  try {
    return await pass([...alternate(args), '--restart']);
  }
  finally {
    const diff = changed(before, snapshot());
    atomic(first + '/differences.json', bytes(diff));
    if (diff.length)
      throw Error('Rebuild differs at ' + diff.slice(0, 8).join(', '));
  }
}
async function run(m: Atlas, pick: Record<string, string>, args: string[]) {
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8' }).trim();
  const rev = git('rev-parse', 'HEAD');
  const key = sha(bytes([rev, m.meta, m.features, pick, m.styles, m.grids.map(gridHash), m.cover.map(gridHash)])).slice(0, 20);
  const root = 'node_modules/.cache/map-maker/' + key;
  const work = resolve('..', 'roads-' + key);
  if (!existsSync(work))
    git('worktree', 'add', '--detach', work, rev);
  if (git('-C', work, 'rev-parse', 'HEAD') !== rev || !readFileSync(join(work, '.git'), 'utf8').startsWith('gitdir:'))
    throw Error('Unexpected build directory');
  if (!existsSync(join(work, 'node_modules')))
    symlinkSync(resolve('node_modules'), join(work, 'node_modules'), 'dir');
  const selected = selection(args), timings: Record<string, {
    seconds: number;
    rssMB: number;
  }> = {};
  const digest: Record<string, string> = {};
  const checking = args.includes('--check');
  const cache = journal(root, work);
  let written: Record<string, string> = {};
  const summary = root + '/files.json';
  const old: Record<string, string> = existsSync(summary) ? JSON.parse(readFileSync(summary, 'utf8')) : {};
  function put(path: string, data: Buffer) {
    const name = path.startsWith(work) ? path.slice(work.length + 1) : path;
    if (data.length > 24 * 1024 ** 2 && (name.includes('/world/') || name.startsWith('public/')))
      throw Error('Asset over 24 MB ' + name);
    const hash = sha(data);
    digest[name] = written[name] = hash;
    mkdirSync(dirname(path), { recursive: true });
    if (!existsSync(path) || statSync(path).size !== data.length || sha(readFileSync(path)) !== hash)
      atomic(path, data);
  }
  function save(path: string, data: Buffer) {
    if (!path.startsWith(root + '/'))
      throw Error('Outside map cache');
    put(path, data);
  }
  function stage<T>(name: string, run: () => T) {
    const start = performance.now();
    console.error('Starting', name);
    try {
      return run();
    }
    finally {
      timings[name] = { seconds: (performance.now() - start) / 1000, rssMB: Math.round(process.memoryUsage().rss / 1e6) };
      console.error(name, timings[name]);
    }
  }
  console.error('Output', resolve(root), 'copy', work);
  mkdirSync(root, { recursive: true });
  const beforeGround = m.notes.length;
  const check = stage('check', () => checkMap(m, pick.coverage));
  if (check.counts.stop)
    throw Error('Fix the map before building');
  atomic(root + '/check.json', bytes(check));
  if (checking)
    atomic(root + '/repeat.json', bytes({ check: sha(bytes(check)) }));
  if (selected.at(-1) === 'check')
    return root;
  const g = stage('ground', () => ground(m, pick.ground));
  const comparison = args.includes('--compare-ground') || selected.at(-1) === 'ground' ? stage('retention', () => compareTerrain(m, args.includes('--compare-ground') ? Object.keys(trials.ground) : [pick.ground], args.includes('--all-heights'))) : [];
  if (comparison.length) {
    atomic(root + '/ground.json', bytes(comparison));
    atomic(root + '/ground.md', terrainTable(comparison));
    if (checking)
      atomic(root + '/repeat.json', bytes({ ground: sha(bytes(comparison)) }));
  }
  if (selected.at(-1) === 'ground')
    return root;
  const d = stage('design', () => design(m, g, pick)), plan = legs(m, d, root);
  const route = root + '/map.json';
  check.notes.push(...m.notes.slice(beforeGround));
  const mapped = stage('land plan', () => towns(escapes(junctions(towns(m, g, d, pick.town), d, g, pick.cross), d), g, d, pick.town, false));
  const look = routeStyle(mapped, d, plan, g), styles = active(mapped, d, plan, g, look);
  const vegetation = planting(mapped, d, g, plan);
  const steps: Record<string, () => void> = {
    land: () => {
      writeLand(mapped, g, d, plan, save, pick.furniture);
      if (m.styles.length)
        save(root + '/models.json', bytes(warm(m)));
    },
    package: () => writePackage(plan, g, save, pick.section),
    leg: () => {
      put(join(work, 'src/world/styles/active.ts'), Buffer.from(styles));
      save(plan.spec.generator.inventory, bytes({ vegetation, ...inventory(d, plan), ...signPlan(mapped, d, plan) }));
      save(route, bytes(plan.spec));
    }
  };
  const checks = stage('audit', () => audit(m, mapped, d, g));
  checks.faults.push(...identity(mapped, d, plan, look), ...d.notes.filter(n => n.level === 'stop'));
  let driving: Awaited<ReturnType<typeof drives>> = [];
  let status = 'in progress';
  function report() {
    const notes = [...new Set([...checks.faults, ...check.notes, ...d.notes])];
    const sizes = Object.keys(digest).filter(name => name.includes('/stream-pilot/') && name.endsWith('.bin')).map(name => statSync(name).size);
    const tileBytes = sizes.reduce((a, b) => a + b, 0);
    const result = {
      rev, key, work, root, status, tileBytes, tileMBperKm: tileBytes / (d.stations.at(-1)!.s * 1000), timings, driving, checks, comparison, sources: m.meta.licences, choices: {
        menu: false, traffic: null, lanes: 'map', signs: 'neutral', sunLatitude: m.meta.frame.sunLatitude ?? 15, storage: 'cache', ...m.meta.choices
      }, pick, crossings: d.crossings, structures: d.structures, counts: check.counts, moved: d.moved, notes
    };
    atomic(root + '/report.json', bytes(result));
    const md = [
      '# Road report', status, comparison.length ? terrainTable(comparison) : '', '## Findings', ...notes.map(n => '- ' + [n.level, n.where, n.what, n.why].join(' ')), '## Build details', '```json', JSON.stringify({ ...result, notes: undefined }, null, 2), '```'
    ];
    atomic(root + '/report.md', md.join('\n'));
  }
  async function generate() {
    for (const name of selected) {
      if (name !== 'horizon' && !steps[name])
        continue;
      const saved = checking || args.includes('--restart') ? undefined : cache.load(name);
      if (saved) {
        Object.assign(digest, saved.files);
        d.notes.push(...saved.notes);
        console.error('Resuming after', name);
        continue;
      }
      written = {};
      const before = d.notes.length;
      if (name === 'horizon') {
        const start = performance.now(), i = args.indexOf('--workers');
        console.error('Starting horizon');
        await horizon(mapped, m, d, g, plan, (name, data) => put(join(work, name), data), pick.ground, i < 0 ? 1 : Number(args[i + 1]));
        timings.horizon = { seconds: (performance.now() - start) / 1000, rssMB: Math.round(process.memoryUsage().rss / 1e6) };
        console.error(name, timings.horizon);
      }
      else if (steps[name])
        stage(name, steps[name]);
      cache.save(name, written, d.notes.slice(before));
      atomic(summary, bytes({ ...old, ...digest }));
    }
  }
  try {
    await generate();
    function remember() {
      if (checking)
        atomic(root + '/repeat.json', bytes(selected.includes('make-leg') ? manifest(work, plan.spec.legs.map(l => l.world), digest) : { ...digest, design: sha(bytes(d.stations)), terrain: sha(bytes(checks.terrain)) }));
    }
    if (!selected.includes('make-leg'))
      remember();
    atomic(summary, bytes({ ...old, ...digest }));
    if (selected.includes('make-leg')) {
      if (!existsSync(route))
        throw Error('Build the leg stage first');
      stage('make-leg', () => execFileSync('npm', ['run', 'make:leg', '--', '--route', route, '--no-audit', ...args.filter(v => v === '--restart')], { cwd: work, stdio: 'inherit' }));
      remember();
      if (!args.includes('--no-audit')) {
        const file = join(work, 'audit-map.json'), previous = existsSync(file) ? statSync(file).mtimeMs : 0;
        try {
          stage('scene-audit', () => execFileSync('npm', ['run', 'audit:map'], { cwd: work, stdio: 'inherit' }));
        }
        catch (error) {
          if (!existsSync(file) || statSync(file).mtimeMs === previous)
            throw error;
        }
        checks.faults.push(...sceneFaults(work));
      }
    }
    if (args.includes('--drive') || selected.includes('make-leg') && !args.includes('--no-drive') && !args.includes('--no-audit')) {
      const start = performance.now();
      driving = await drives(work, root, plan, mapped, g);
      timings.drive = { seconds: (performance.now() - start) / 1000, rssMB: Math.round(process.memoryUsage().rss / 1e6) };
      checks.autopilot = 'PhysicsWorld with streamed package surfaces and mapped walls';
      for (const row of driving) {
        if (row.reason !== 'finished')
          checks.faults.push({ where: row.leg, level: 'stop', what: row.reason, why: 'Check progress and usable pavement' });
        for (const event of row.events)
          checks.faults.push({
            where: 'km ' + event.km.toFixed(3), level: 'stop', what: event.what, why: row.speed + ' km/h limit ' + (row.reverse ? 'reverse' : 'forward')
          });
      }
    }
    status = selected.includes('make-leg') ? 'Generated' : 'Selected stages complete';
    if (!args.includes('--no-audit') && (selected.includes('audit') || selected.includes('make-leg') || args.includes('--drive')) && checks.faults.length)
      throw Error('Road checks failed. Read ' + root + '/report.md');
  }
  catch (e) {
    status = String(e);
    throw e;
  }
  finally {
    report();
  }
  return root;
}
