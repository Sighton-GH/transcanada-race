import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
// Usage: node scripts/nrn-interchanges.mjs --nrn <NRN BC roads near Highway 1 .geojson.gz> [--write]
// Proposes interchanges for tools/corridor/hope-highway-1.json from NRN BC 14.0 ramps (Open Government
// Licence - Canada) and the BC MoTI road-structure inventory; keeps only those the corridor rules accept.
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const { routeProjector, validateInterchanges } = await import(repo + '/scripts/corridor-sections.mjs');
const { buildStructures, SOURCE, ROUTE } = await import(repo + '/scripts/highway-structures.mjs');
const route = JSON.parse(readFileSync(repo + '/' + ROUTE, 'utf8'));
const spec = JSON.parse(readFileSync(repo + '/tools/corridor/hope-highway-1.json', 'utf8'));
const st = buildStructures(JSON.parse(gunzipSync(readFileSync(repo + '/' + SOURCE))), route);
const nrn = JSON.parse(gunzipSync(readFileSync(arg('--nrn') ?? 'nrn-bc-14-roads-near-hwy1-800m.geojson.gz')));
const project = routeProjector(route, 200), len = route.points.at(-1).chainage;
const lines = g => g.type === 'LineString' ? [g.coordinates] : g.coordinates;
const key = ([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`;
const near = [];
for (const f of nrn.features) { const ls = lines(f.geometry), mid = ls[0][Math.floor(ls[0].length / 2)], p = project({ lon: mid[0], lat: mid[1] }); if (p && p.distance < 450 && p.chainage > 0 && p.chainage < len) near.push({ f, ls, p }); }
const isHwy = x => ['Freeway', 'Expressway / Highway'].includes(x.f.properties.ROADCLASS) && [x.f.properties.RTNUMBER1, x.f.properties.RTNUMBER2].includes('1');
const hwyNodes = new Set(), use = new Map();
for (const x of near) for (const l of x.ls) for (const pt of [l[0], l.at(-1)]) { if (isHwy(x)) hwyNodes.add(key(pt)); use.set(key(pt), [...(use.get(key(pt)) ?? []), x]); }
const ramps = near.filter(x => x.f.properties.ROADCLASS === 'Ramp');
const parent = ramps.map((_, i) => i), find = a => { while (parent[a] !== a) a = parent[a]; return a; }, at = new Map();
ramps.forEach((r, i) => { for (const l of r.ls) for (const pt of [l[0], l.at(-1)]) { const k = key(pt); if (at.has(k)) parent[find(i)] = find(at.get(k)); else at.set(k, i); } });
const comps = new Map(); ramps.forEach((r, i) => comps.set(find(i), [...(comps.get(find(i)) ?? []), r]));
const simple = [];
for (const segs of comps.values()) {
  const deg = new Map();
  for (const s of segs) for (const l of s.ls) for (const pt of [l[0], l.at(-1)]) deg.set(key(pt), (deg.get(key(pt)) ?? 0) + 1);
  const ends = [...deg].filter(([, n]) => n === 1).map(([k]) => { const [lon, lat] = k.split(',').map(Number); return { hw: hwyNodes.has(k), p: project({ lon, lat }), names: (use.get(k) ?? []).filter(x => x.f.properties.ROADCLASS !== 'Ramp').map(x => x.f.properties.L_STNAME_C) }; }).filter(e => e.p);
  const hw = ends.filter(e => e.hw), xr = ends.filter(e => !e.hw);
  const side = segs.reduce((a, s) => a + s.p.lateral, 0) > 0 ? 1 : -1;
  const exit = [...new Set(segs.map(s => s.f.properties.EXITNBR).filter(e => e && e !== 'None'))].join('/');
  // A ramp between the highway and a crossroad: each highway end is a gore.
  for (const h of hw) for (const x of xr.slice(0, 1)) simple.push({ side, gore: h.p.chainage, xs: x.p.chainage, xd: x.p.lateral, exit, names: x.names });
}
const roadOver = st.overpasses.filter(o => o.kind === 'road');
const cands = [];
for (const o of roadOver) {
  const mine = simple.filter(r => Math.abs(r.xs - o.chainageM) < 380);
  const pick = {};
  for (const r of mine) {
    const carriageway = r.side > 0 ? 'with' : 'against';
    // Traffic on 'with' runs +s: off-ramps leave before the crossroad; 'against' runs -s.
    const before = r.gore < o.chainageM;
    const kind = carriageway === 'with' ? (before ? 'off' : 'on') : (before ? 'on' : 'off');
    const k = `${carriageway}-${kind}`;
    if (!pick[k] || Math.abs(r.gore - o.chainageM) < Math.abs(pick[k].gore - o.chainageM)) pick[k] = { carriageway, kind, gore: r.gore, exit: r.exit, names: r.names };
  }
  const list = Object.values(pick);
  if (list.length) cands.push({ o, list });
}
console.log('road overpasses', roadOver.length, 'with ramps', cands.length);
for (const c of cands) console.log(Math.round(c.o.chainageM), c.o.name, c.list.map(r => `${r.carriageway}-${r.kind}@${Math.round(r.gore)}(${Math.round(r.gore - c.o.chainageM)}) x${r.exit}`).join(' '));

// ---- choose one crossroad per interchange and validate against the corridor rules
const existing = spec.interchanges;
const good = cands.filter(c => !/RAMP|F\/O|FLYOVER|HOV|LHH|PMBCD|GVH/i.test(c.o.name) && c.list.length >= 2);
// twin decks of one crossroad: keep the one with more ramps
const chosen = [];
for (const c of good.sort((a, b) => b.list.length - a.list.length)) {
  if (chosen.some(x => Math.abs(x.o.chainageM - c.o.chainageM) < 700)) continue;
  if (existing.some(i => Math.abs(i.chainageM - c.o.chainageM) < 1200)) continue;
  chosen.push(c);
}
chosen.sort((a, b) => a.o.chainageM - b.o.chainageM);
const clean = s => s.replace(/\s*\b(I\/C|WB|EB|NB|SB)\b/gi, '');
const slug = s => clean(s).toLowerCase().replace(/\bu\/p\b|\bo\/p\b|\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const title = s => clean(s).replace(/\s*(U\/P|O\/P).*$/i, '').replace(/\b(\w)(\w*)/g, (m, a, b) => a + b.toLowerCase()).replace(/\bSt\b/, 'Street').replace(/\bAve\b/, 'Avenue').replace(/\bRd\b/, 'Road').replace(/\bDr\b/, 'Drive');
const toSpec = (c, ramps) => {
  const x = Math.round(c.o.chainageM);
  let exits = [...new Set(ramps.map(r => r.exit).filter(Boolean).flatMap(e => e.split('/')))];
  if (!exits.length) exits = [...new Set(simple.filter(r => Math.abs(r.xs - c.o.chainageM) < 700 && r.exit).flatMap(r => r.exit.split('/')))];
  const clamped = ramps.some(r => r.clamped);
  return {
    id: `exit-${(exits[0] ?? 'x').toLowerCase()}-${slug(c.o.name)}`.replace(/--+/g, '-'), exit: exits.join('/'), name: title(c.o.name),
    chainageM: x, type: ramps.length === 4 ? 'diamond' : 'half-diamond', crossing: 'over',
    ramps: ramps.map(r => ({ carriageway: r.carriageway, kind: r.kind, goreM: r.goreM })),
    status: 'modelled',
    evidence: `Crossroad: BC MoTI road structure ${c.o.id} (${c.o.name}). Ramps: NRN BC 14.0 Ramp segments meeting Highway 1 (gores where the ramp centreline joins the highway centreline${clamped ? '; gores closer than 230 m to the crossroad moved out to 230 m' : ''}). Loops, collector lanes and the true crossroad skew are not drawn.`,
  };
};
const added = [];
const tryAll = list => validateInterchanges({ ...spec, interchanges: [...existing, ...list].sort((a, b) => a.chainageM - b.chainageM) }, route);
for (const c of chosen) {
  let ramps = c.list.map(r => {
    let reach = Math.abs(r.gore - c.o.chainageM), clamped = false;
    if (reach < 230) { reach = 230; clamped = true; }
    if (reach > 1000) return null;
    return { ...r, goreM: Math.round(c.o.chainageM + Math.sign(r.gore - c.o.chainageM) * reach), clamped };
  }).filter(Boolean);
  for (let attempt = 0; attempt < 5 && ramps.length; attempt++) {
    const s = toSpec(c, ramps), errs = tryAll([...added, s]);
    const idx = [...existing, ...added, s].sort((a, b) => a.chainageM - b.chainageM).indexOf(s);
    const mine = errs.filter(e => e.startsWith(`interchanges[${idx}]`) || e.includes(`${s.id}`));
    if (!errs.length) { added.push(s); console.log('OK', s.chainageM, s.id, s.type, s.ramps.length); break; }
    const bad = new Set(mine.map(e => e.match(/ramps\[(\d+)\]/)?.[1]).filter(Boolean).map(Number));
    if (!bad.size) { console.log('DROP', s.chainageM, s.id, errs.slice(0, 3).join(' | ')); break; }
    ramps = ramps.filter((_, j) => !bad.has(j));
  }
}
const DROP = new Set(['exit-83-fraser-highway-west', 'exit-168-silverhope']); // their ramps cross median-section tapers
const keep = added.filter(i => !DROP.has(i.id));
if (process.argv.includes('--write')) {
  const text = readFileSync(repo + '/tools/corridor/hope-highway-1.json', 'utf8');
  const all = [...existing, ...keep].sort((a, b) => a.chainageM - b.chainageM);
  const j = v => JSON.stringify(v).replace(/":/g, '": ').replace(/,"/g, ', "');
  const item = i => `    {\n      ${j({ id: i.id, exit: i.exit, name: i.name, chainageM: i.chainageM, type: i.type, crossing: i.crossing }).slice(1, -1)},\n      "ramps": [\n${i.ramps.map(r => '        ' + j(r)).join(',\n')}\n      ],\n      "status": ${JSON.stringify(i.status)},\n      "evidence": ${JSON.stringify(i.evidence)}\n    }`;
  writeFileSync(repo + '/tools/corridor/hope-highway-1.json', text.slice(0, text.indexOf('  "interchanges": [')) + '  "interchanges": [\n' + all.map(item).join(',\n') + '\n  ]\n}\n');
}
console.log('accepted', keep.length);
