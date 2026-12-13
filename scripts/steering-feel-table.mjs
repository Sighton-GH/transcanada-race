// Markdown tables of keyboard steering measurements (tests/steering-measure.test.ts JSON).
// Usage: node scripts/steering-feel-table.mjs "original=a.json" "round 5=b.json" "round 6=c.json"
import { readFileSync } from 'node:fs';

const runs = process.argv.slice(2).map(arg => {
  const at = arg.indexOf('=');
  return { label: arg.slice(0, at), cars: JSON.parse(readFileSync(arg.slice(at + 1), 'utf8')) };
});
const n = (x, d = 1) => x === null || x === undefined ? 'never' : Number(x).toFixed(d);
const rows = [
  ['0.2 s tap: heading change (deg)', m => n(m.tap02.headingDeg, 2)],
  ['0.2 s tap: sideways 1 s after release (m)', m => n(m.tap02.offsetM, 2)],
  ['0.3 s tap: peak yaw rate (deg/s)', m => n(m.tap03.peakYawDegS)],
  ['1 s key: peak yaw rate (deg/s)', m => n(m.tap10.peakYawDegS)],
  ['1 s key: peak sideslip (deg)', m => n(m.tap10.peakBetaDeg)],
  ['1 s key: yaw overshoot after release (%)', m => n(m.tap10.overshootPct, 0)],
  ['1 s key: settle after release (s)', m => n(m.tap10.settleS, 2)],
  ['lane change 3.7 m: time to within 0.3 m (s)', m => n(m.lane.reachS, 2)],
  ['lane change: overshoot (m)', m => n(m.lane.overshootM, 2)],
  ['lane change: weaving crossings after arriving', m => String(m.lane.crossings ?? '')],
  ['lane hold after 6 s: RMS error (m)', m => n(m.lane.rmsM, 2)],
  ['1000 m curve: RMS / max lateral error (m)', m => `${n(m.curve.rmsM, 2)} / ${n(m.curve.maxM, 2)}`],
  ['15 deg slide, no keys: recovered after (s)', m => `${n(m.slideFree.recoverS, 2)}${m.slideFree.spun ? ' SPIN' : ''}`],
  ['15 deg slide, countersteer taps: recovered (s)', m => `${n(m.slideCounter.recoverS, 2)}${m.slideCounter.spun ? ' SPIN' : ''}`],
  ['lift-off in a held turn: sideslip change (deg)', m => n(m.lift.betaChangeDeg, 2)],
];
const cars = runs[0]?.cars.map(car => car.car) ?? [];
for (const car of cars) {
  const per = runs.map(run => ({ label: run.label, feel: run.cars.find(c => c.car === car) }));
  const speeds = Object.keys(per[0].feel.speeds);
  console.log(`\n### ${car}\n`);
  console.log(`| Measure | ${speeds.map(v => per.map(p => `${p.label} ${v}`).join(' | ')).join(' | ')} |`);
  console.log(`|---|${speeds.map(() => per.map(() => '---:').join('|')).join('|')}|`);
  for (const [name, cell] of rows) console.log(`| ${name} | ${speeds.map(v => per.map(p => cell(p.feel.speeds[v])).join(' | ')).join(' | ')} |`);
  console.log(`| Full lock at 10 km/h: turning radius (m) | ${per.map(p => n(p.feel.uTurnM)).join(' / ')} (all speeds) |`);
}
