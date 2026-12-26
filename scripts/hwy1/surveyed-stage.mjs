// Extra steps of scripts/hwy1/build-leg.mjs for the stages east of Banff ("surveyedCorridor": true in
// tools/hwy1/<stage>.json). Those stages are described by their own corridor survey
// (tools/corridor/hwy1-<stage>.json), whose spans are metres along the national candidate from the
// stage's start knot, and differ from the mountain stages in a few ways:
//   - where the candidate runs on the westbound carriageway, the line is moved onto the eastbound one
//     (assets/geodata/national-eastbound-line-v1.json.gz);
//   - long structures may carry their own height profile (Confederation Bridge, La Fontaine tunnel);
//   - an NRN structure code known to be wrong may be cleared;
//   - terrain pixels missing in MRDEM (sea, the United States) take the nearest ground instead of failing;
//   - the route package carries the corridor data its road is drawn from (median widths, open roadsides).
// Nothing here runs for a stage without "surveyedCorridor".
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { geodesicDistance } from './geo.mjs';

const lerp = (a, b, t) => a + (b - a) * t;
const require = (ok, message) => { if (!ok) throw new Error(message); };
const round = (x, k) => Math.round(x * k) / k;

/** Index of the last entry of a sorted table whose key is not beyond `m`. */
function below(count, keyAt, m) {
  let lo = 0, hi = count - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keyAt(mid) <= m) lo = mid; else hi = mid; }
  return lo;
}

/** Problems with the extra fields of a surveyed stage; empty when they are valid. */
export function surveyedStageErrors(stage) {
  const errors = [];
  if (stage.surveyedCorridor !== undefined && stage.surveyedCorridor !== true) errors.push('surveyedCorridor must be true when given');
  const extra = ['eastboundLine', 'verticalSigmaM', 'structureProfiles', 'clearStructures'].filter(key => stage[key] !== undefined);
  if (extra.length && !stage.surveyedCorridor) errors.push(`${extra.join(', ')} need surveyedCorridor`);
  if (stage.verticalSigmaM !== undefined && !(stage.verticalSigmaM >= 10 && stage.verticalSigmaM <= 60)) errors.push('verticalSigmaM must be 10 to 60');
  for (const c of stage.clearStructures ?? []) if (!(c.toM > c.fromM && typeof c.reason === 'string' && c.reason)) errors.push('clearStructures need fromM, toM and a reason');
  for (const s of stage.structureProfiles ?? []) {
    if (!(typeof s.name === 'string' && typeof s.evidence === 'string' && s.heightDatum === 'CGVD2013')) errors.push('structureProfiles need name, evidence and heightDatum CGVD2013');
    if (!(Array.isArray(s.points) && s.points.length > 1 && s.points.every((p, i) => p.length === 2 && p.every(Number.isFinite) && (!i || p[0] > s.points[i - 1][0])))) errors.push(`${s.name}: points must be [candidate chainage, height] in order`);
  }
  if (stage.surveyedCorridor && stage.dividedCarriageway && !(stage.dividedCarriageway.mode === 'on-line' && stage.dividedCarriageway.taperM > 0)) errors.push('dividedCarriageway of a surveyed stage needs mode on-line and taperM');
  return errors;
}

/** Problems with a stage's survey file; empty when it is valid. */
export function surveyErrors(survey, stage) {
  const errors = [], L = survey?.frame?.lengthM;
  if (survey?.schema !== 'tcr-corridor/1' || survey.routeId !== `national-candidate:${stage.id}`) errors.push('schema or routeId is wrong');
  if (!(L > 1000) || Math.abs(survey.frame.startM - stage.candidate.startM) > 1e-3) errors.push('frame does not match the stage');
  const spans = (name, cover) => {
    let last = 0;
    for (const s of survey[name] ?? []) {
      if (!(s.fromM >= last - 1e-6 && s.toM > s.fromM && s.toM <= L + .11)) errors.push(`${name}: ${s.fromM}-${s.toM} is out of order or range`);
      if (cover && Math.abs(s.fromM - last) > 1e-6) errors.push(`${name}: gap at ${last}`);
      if (!s.evidence || !['checked', 'modelled'].includes(s.status)) errors.push(`${name}: ${s.fromM} needs evidence and a status`);
      last = s.toM;
    }
    if (cover && Math.abs(last - L) > .11) errors.push(`${name} stops at ${last}`);
  };
  spans('carriageways', true); spans('speedLimits', true); spans('structures'); spans('auxiliaryLanes');
  let previous = -1;
  for (const [m, gap] of survey.medianGaps ?? []) {
    if (!(m > previous && gap >= 1.1 && gap <= 70)) errors.push(`medianGaps: ${m}, ${gap}`);
    previous = m;
  }
  return errors;
}

export function loadSurvey(stage) {
  const survey = JSON.parse(readFileSync(stage.corridor, 'utf8')), errors = surveyErrors(survey, stage);
  require(!errors.length, `${stage.corridor}: ${errors.slice(0, 5).join('; ')}`);
  return survey;
}

/** Moves the stations that lie on a surveyed eastbound stretch onto it, and measures the line again.
 * `points` carry chainage and sourceM (candidate chainage less `startM`), and keep sourceM. */
export function moveToEastbound(points, path, startM, stationM) {
  const { spans } = JSON.parse(gunzipSync(readFileSync(path)));
  const before = points.map(p => ({ lon: p.lon, lat: p.lat, chainage: p.chainage }));
  let stations = 0, maxM = 0;
  for (const span of spans) {
    if (span.toM < startM + points[0].sourceM || span.fromM > startM + points.at(-1).sourceM) continue;
    const line = span.points;
    for (const p of points) {
      const m = p.sourceM + startM;
      if (m < span.fromM || m > span.toM) continue;
      const i = below(line.length, k => line[k][2], m), a = line[i], b = line[i + 1], t = Math.max(0, Math.min(1, (m - a[2]) / (b[2] - a[2])));
      const lon = lerp(a[0], b[0], t), lat = lerp(a[1], b[1], t);
      p.movedM = geodesicDistance(p.lon, p.lat, lon, lat) || 0;
      p.lon = lon; p.lat = lat; stations++; maxM = Math.max(maxM, p.movedM);
    }
  }
  if (!stations) return { stations, maxM };
  remeasure(points, before, i => points[i].movedM !== undefined, stationM);
  return { stations, maxM };
}

/** Measures the line again after its stations moved: each step keeps its candidate length times how
 * much its geodesic length changed. */
function remeasure(points, before, moved, stationM) {
  for (let i = 1; i < points.length; i++) {
    const d = before[i].chainage - before[i - 1].chainage;
    if (!moved(i) && !moved(i - 1)) { points[i].chainage = points[i - 1].chainage + d; continue; }
    const g0 = geodesicDistance(before[i - 1].lon, before[i - 1].lat, before[i].lon, before[i].lat);
    const g1 = geodesicDistance(points[i - 1].lon, points[i - 1].lat, points[i].lon, points[i].lat);
    points[i].chainage = points[i - 1].chainage + d * g1 / g0;
  }
  restation(points, stationM);
}

const RAD = Math.PI / 180, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const headingOf = (points, i) => Math.atan2((points[i + 1].lon - points[i].lon) * Math.cos(points[i].lat * RAD), points[i + 1].lat - points[i].lat);

/** Replaces the stations strictly between i0 and i1 by a curve that leaves i0 and reaches i1 along the
 * road's own directions there (cubic with the handles of a circular arc). Returns the new places in
 * metres, how far they lie from the old line, and a function that applies them. */
function curveBetween(points, i0, i1, stationM) {
  const mx = 111319.49 * Math.cos(points[i0].lat * RAD), my = 111132.95, px = i => (points[i].lon - points[i0].lon) * mx, py = i => (points[i].lat - points[i0].lat) * my;
  const X = px(i1), Y = py(i1), chord = Math.hypot(X, Y);
  const dirOf = (p, q) => { const dx = px(q) - px(p), dy = py(q) - py(p), l = Math.hypot(dx, dy); return [dx / l, dy / l]; };
  const d0 = i0 > 0 ? dirOf(i0 - 1, i0) : [X / chord, Y / chord], d1 = i1 < points.length - 1 ? dirOf(i1, i1 + 1) : [X / chord, Y / chord];
  const turn = Math.abs(wrap(Math.atan2(d1[0], d1[1]) - Math.atan2(d0[0], d0[1]))), handle = turn > .02 ? 4 / 3 * Math.tan(turn / 4) / (2 * Math.sin(turn / 2)) * chord : chord / 3;
  const at = t => { const u = 1 - t, b = 3 * u * u * t, c = 3 * u * t * t, d = t ** 3; return [b * handle * d0[0] + c * (X - handle * d1[0]) + d * X, b * handle * d0[1] + c * (Y - handle * d1[1]) + d * Y]; };
  // Even steps along the curve, by its own length.
  const table = [0]; let last = [0, 0];
  for (let k = 1; k <= 200; k++) { const q = at(k / 200); table.push(table[k - 1] + Math.hypot(q[0] - last[0], q[1] - last[1])); last = q; }
  const s0 = points[i0].chainage, span = points[i1].chainage - s0, places = [];
  for (let i = i0 + 1; i < i1; i++) {
    const want = (points[i].chainage - s0) / span * table[200], k = below(201, j => table[j], want), f = (want - table[k]) / Math.max(1e-9, table[k + 1] - table[k]);
    places.push(at((k + f) / 200));
  }
  const off = ([qx, qy]) => { let best = Infinity; for (let j = i0; j < i1; j++) { const ax = px(j), ay = py(j), ex = px(j + 1) - ax, ey = py(j + 1) - ay, l2 = ex * ex + ey * ey || 1, u = Math.max(0, Math.min(1, ((qx - ax) * ex + (qy - ay) * ey) / l2)); best = Math.min(best, Math.hypot(qx - ax - ex * u, qy - ay - ey * u)); } return best; };
  return { turnDeg: turn / RAD, shiftM: Math.max(0, ...places.map(off)), apply() {
    const before = points.map(p => ({ lon: p.lon, lat: p.lat, chainage: p.chainage }));
    places.forEach(([qx, qy], j) => { const p = points[i0 + 1 + j]; p.lon = points[i0].lon + qx / mx; p.lat = points[i0].lat + qy / my; });
    remeasure(points, before, i => i > i0 && i < i1, stationM);
  } };
}
const stationNear = (points, from, metres) => { let i = from; const step = Math.sign(metres); while (i + step >= 0 && i + step < points.length && Math.abs(points[i].chainage - points[from].chainage) < Math.abs(metres)) i += step; return i; };
/** Corners of at least `minDeg`, as { i, turn } with the turn in degrees (right positive). */
function cornersOf(points, minDeg) {
  const out = [];
  for (let i = 1; i + 1 < points.length; i++) { const turn = wrap(headingOf(points, i) - headingOf(points, i - 1)) / RAD; if (Math.abs(turn) >= minDeg) out.push({ i, turn }); }
  return out;
}

/** Straightens sideways jogs of the source line: opposite corners close together where two digitised
 * pieces of the same road join a few metres apart (or step onto the other carriageway). Real highways
 * have no such shape. The road eases across instead, over a length that suits the shift, and the line
 * is measured again, so no chainage is lost. A real pair of street corners is left alone: the road
 * must go on in about the same direction, and small turns may only move the line a little. */
export function mendJogs(points, stationM, { minTurnDeg = 5, apartM = 70 } = {}) {
  const mended = [], refused = new Map(), done = new Set();
  for (let guard = 0; guard < 400; guard++) {
    const corners = cornersOf(points, minTurnDeg);
    const k = corners.findIndex((c, j) => j && Math.sign(c.turn) !== Math.sign(corners[j - 1].turn) && points[c.i].chainage - points[corners[j - 1].i].chainage <= apartM && !done.has(points[c.i].sourceM.toFixed(1)));
    if (k < 0) break;
    // Every further corner within reach belongs to the same jog.
    let first = k - 1, last = k;
    while (last + 1 < corners.length && points[corners[last + 1].i].chainage - points[corners[last].i].chainage <= apartM) last++;
    const a = corners[first].i, b = corners[last].i, key = points[corners[k].i].sourceM.toFixed(1), atM = Math.round(points[a].sourceM);
    const turn = Math.max(...corners.slice(first, last + 1).map(c => Math.abs(c.turn)));
    done.add(key);
    let best = null;
    for (const lead of [50, 80, 120, 170]) {
      const i0 = stationNear(points, a, -lead), i1 = stationNear(points, b, lead);
      if (i1 - i0 < 4) continue;
      const curve = curveBetween(points, i0, i1, stationM);
      best = curve;
      if (points[i1].chainage - points[i0].chainage >= 55 * Math.sqrt(curve.shiftM)) break;
    }
    const limit = turn >= 45 ? 12 : turn >= 20 ? 8 : 3, item = { sourceM: atM, cornerDeg: round(turn, 10), shiftM: round(best?.shiftM ?? 0, 10), netTurnDeg: round(best?.turnDeg ?? 0, 10) };
    if (!best || best.shiftM > limit || best.turnDeg > (turn >= 45 ? 30 : 20)) { refused.set(atM, item); continue; }
    best.apply(); mended.push(item);
  }
  return { mended, refused: [...refused.values()] };
}

/** Rounds the corners that are left (street corners and junctions where the route changes road, drawn
 * in the source as a single vertex) to an arc a car can follow: about `radiusM`. */
export function roundCorners(points, stationM, { radiusM = 32, minTurnDeg = 14 } = {}) {
  const rounded = [], done = new Set();
  for (let guard = 0; guard < 200; guard++) {
    const corner = cornersOf(points, minTurnDeg).find(c => !done.has(points[c.i].sourceM.toFixed(1)));
    if (!corner) break;
    // Neighbouring corners the same way within the arc's reach are part of the same turn.
    const same = cornersOf(points, 3).filter(c => Math.sign(c.turn) === Math.sign(corner.turn));
    let a = corner.i, b = corner.i, turn = 0;
    for (let grown = true; grown;) { grown = false; for (const c of same) { if (c.i < a && points[a].chainage - points[c.i].chainage < 30) { a = c.i; grown = true; } if (c.i > b && points[c.i].chainage - points[b].chainage < 30) { b = c.i; grown = true; } } }
    for (const c of same) if (c.i >= a && c.i <= b) turn += Math.abs(c.turn);
    for (let i = a; i <= b; i++) done.add(points[i].sourceM.toFixed(1));
    const reach = Math.max(14, Math.min(90, radiusM * Math.tan(Math.min(120, turn) * RAD / 2) - (points[b].chainage - points[a].chainage) / 2));
    const i0 = stationNear(points, a, -reach), i1 = stationNear(points, b, reach);
    if (i1 - i0 < 3) continue;
    const curve = curveBetween(points, i0, i1, stationM);
    if (curve.shiftM > 22) { rounded.push({ sourceM: Math.round(points[corner.i].sourceM), turnDeg: round(turn, 10), shiftM: round(curve.shiftM, 10), kept: true }); continue; }
    rounded.push({ sourceM: Math.round(points[corner.i].sourceM), turnDeg: round(turn, 10), shiftM: round(curve.shiftM, 10) });
    curve.apply();
  }
  return rounded;
}

/** Widest median the inside of a bend leaves room for, at each station: the mirrored carriageway must
 * keep a radius of its own. `gaps` are [chainage, gap]; the result is slope-limited like the survey. */
export function medianInBends(points, gaps, { halfWidthM = 60, slope = .045 } = {}) {
  if (!gaps.length) return gaps;
  const at = m => { const i = below(gaps.length, k => gaps[k][0], m); return lerp(gaps[i][1], gaps[i + 1][1], Math.max(0, Math.min(1, (m - gaps[i][0]) / (gaps[i + 1][0] - gaps[i][0])))); };
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i].chainage; if (p < gaps[0][0] || p > gaps.at(-1)[0]) continue;
    const a = stationNear(points, i, -halfWidthM), b = stationNear(points, i, halfWidthM);
    let turn = 0; if (b - a > 2) turn = Math.abs(wrap(headingOf(points, b - 1) - headingOf(points, a)));
    const radius = turn > 1e-4 ? (points[b].chainage - points[a].chainage) / turn : Infinity;
    out.push([p, Math.max(1.1, Math.min(at(p), .3 * radius - 12))]);
  }
  for (let i = 1; i < out.length; i++) out[i][1] = Math.min(out[i][1], out[i - 1][1] + slope * (out[i][0] - out[i - 1][0]));
  for (let i = out.length - 2; i >= 0; i--) out[i][1] = Math.min(out[i][1], out[i + 1][1] + slope * (out[i + 1][0] - out[i][0]));
  if (out[0][0] > gaps[0][0]) out.unshift([gaps[0][0], out[0][1]]);
  if (out.at(-1)[0] < gaps.at(-1)[0]) out.push([gaps.at(-1)[0], out.at(-1)[1]]);
  return out;
}

/** Drops stations that crowd on the inside of a curve and splits steps longer than a station. */
function restation(points, stationM) {
  // Inside of curves the stations crowd: drop those less than half a station apart (never an end).
  for (let i = points.length - 2; i >= 1; i--) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    if (Math.min(b.chainage - a.chainage, c.chainage - b.chainage) < stationM / 2 && c.chainage - a.chainage <= stationM && a.structure === b.structure) {
      const chord = geodesicDistance(a.lon, a.lat, c.lon, c.lat);
      if (Math.abs(c.chainage - a.chainage - chord) / chord < .003) points.splice(i, 1);
    }
  }
  for (let i = points.length - 1; i >= 1; i--) {
    const a = points[i - 1], b = points[i], d = b.chainage - a.chainage;
    if (d <= stationM) continue;
    if (d < stationM + 1e-4) { for (let k = i; k < points.length; k++) points[k].chainage -= d - stationM; continue; }
    const pieces = Math.ceil(d / stationM - 1e-9), extra = [];
    for (let k = 1; k < pieces; k++) {
      const t = k / pieces;
      extra.push({ ...a, lon: lerp(a.lon, b.lon, t), lat: lerp(a.lat, b.lat, t), chainage: lerp(a.chainage, b.chainage, t), sourceM: lerp(a.sourceM, b.sourceM, t), movedM: Math.max(a.movedM ?? 0, b.movedM ?? 0) });
    }
    points.splice(i, 0, ...extra);
  }
}

/** Puts a structure's own height profile into the fitted road heights. The profile's ends are eased
 * onto the approaches' fitted heights, so the deck starts and ends on the road. */
export function applyStructureProfiles(tables, profiles, interp) {
  return (profiles ?? []).map(s => {
    const axis = s.points.map(p => p[0]), heights = s.points.map(p => p[1] + interp(tables.geoidAxis, tables.geoid, p[0]));
    const from = axis[0], to = axis.at(-1), d0 = interp(tables.axis, tables.road, from) - heights[0], d1 = interp(tables.axis, tables.road, to) - heights.at(-1);
    const ease = Math.min(400, (to - from) / 4), soft = t => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
    tables.axis.forEach((m, i) => {
      if (m < from || m > to) return;
      tables.road[i] = interp(axis, heights, m) + d0 * (1 - soft((m - from) / ease)) + d1 * (1 - soft((to - m) / ease));
    });
    return { name: s.name, fromM: from, toM: to, startStepM: round(d0, 1000), endStepM: round(d1, 1000) };
  });
}

/** MRDEM ground that also answers where the raster has no value: the nearest ground within
 * `reachM` (sea, large lakes and the far side of the border), else sea level. Counted. */
export function openGround(mrdem, reachM = 6000) {
  const NODATA = -32766, cell = 30, stats = { filled: 0, seaLevel: 0 };
  const raw = (r, c) => {
    const tile = mrdem.tiles.get(mrdem.tileOf(r, c));
    const v = tile?.[(r % 512) * 512 + (c % 512)];
    return Number.isFinite(v) && v > NODATA ? v : undefined;
  };
  const near = new Map();
  const nearest = (r, c) => {
    const key = `${Math.round(r / 4)},${Math.round(c / 4)}`;
    if (near.has(key)) return near.get(key);
    let found;
    for (let d = 1; d * cell <= reachM && found === undefined; d += d < 8 ? 1 : 4) {
      let sum = 0, n = 0;
      for (let k = 0; k < 16; k++) { const v = raw(Math.round(r + d * Math.sin(k * Math.PI / 8)), Math.round(c + d * Math.cos(k * Math.PI / 8))); if (v !== undefined) { sum += v; n++; } }
      if (n) found = sum / n;
    }
    if (found === undefined) { stats.seaLevel++; found = 0; }
    near.set(key, found);
    return found;
  };
  const at = (r, c) => { const v = raw(r, c); if (v !== undefined) return v; stats.filled++; return nearest(r, c); };
  const sample = (x, y) => {
    const [r, c] = mrdem.pixelAt(x, y), ri = Math.floor(r), ci = Math.floor(c), v = r - ri, u = c - ci;
    return (1 - v) * ((1 - u) * at(ri, ci) + u * at(ri, ci + 1)) + v * ((1 - u) * at(ri + 1, ci) + u * at(ri + 1, ci + 1));
  };
  /** Source tiles that hold any data at all. */
  const present = keys => keys.filter(key => mrdem.counts[key] > 0);
  return { sample, present, stats };
}

/** Road-line height corrections where the line was moved to the other carriageway: how much
 * higher the ground is under the new line, smoothed and limited, by candidate chainage. */
export async function movedGround(points, original, startM, mrdem, lambert, limitM = 6) {
  if (!points.some(p => p.movedM > 0)) return () => 0;
  const ground = openGround(mrdem), axis = [], delta = [], keys = [];
  const pixels = g => { const [r, c] = mrdem.pixelAt(...lambert(g)); for (const a of [0, 1]) for (const b of [0, 1]) keys.push(mrdem.tileOf(Math.floor(r) + a, Math.floor(c) + b)); };
  const pairs = points.map(p => ({ p, q: p.movedM > 0 ? original(p.sourceM) : null }));
  for (const { p, q } of pairs) if (q) { pixels(p); pixels(q); }
  await mrdem.prefetch(ground.present([...new Set(keys)]));
  for (const { p, q } of pairs) {
    if (axis.length && p.sourceM + startM <= axis.at(-1)) continue;
    axis.push(p.sourceM + startM);
    delta.push(q ? Math.max(-limitM, Math.min(limitM, ground.sample(...lambert(p)) - ground.sample(...lambert(q)))) : 0);
  }
  const W = 10, smooth = delta.map((_, i) => { let s = 0, w = 0; for (let k = Math.max(0, i - W); k <= Math.min(delta.length - 1, i + W); k++) { const g = Math.exp(-.5 * ((k - i) / 4) ** 2); s += g * delta[k]; w += g; } return s / w; });
  return m => {
    if (m <= axis[0] || m >= axis.at(-1)) return 0;
    const i = below(axis.length, k => axis[k], m);
    return lerp(smooth[i], smooth[i + 1], (m - axis[i]) / (axis[i + 1] - axis[i]));
  };
}

/** Fewest points of a [x, y] line that stay within `tolerance` of it. */
export function thin(line, tolerance) {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length), stack = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(); let worst = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = (line[i][0] - line[a][0]) / (line[b][0] - line[a][0]), d = Math.abs(line[i][1] - lerp(line[a][1], line[b][1], t));
      if (d > worst) { worst = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep[i]);
}

/** Where a guardrail stands: the ground beside the road (`drop(i)`, metres below the road at
 * its lowest near the verge) falls away by more than `railDropM`, with a lead-in. The rest is open. */
export function openRoadsides(points, drop, { railDropM = 3, leadM = 30, minOpenM = 150 } = {}) {
  const n = points.length, rail = points.map((p, i) => p.structure !== 'road' || drop(i) > railDropM), out = [];
  let from = null;
  const close = to => { if (from !== null) { const a = from <= 0 ? 0 : from + leadM, b = to >= points[n - 1].chainage ? to : to - leadM; if (b - a >= minOpenM) out.push({ fromM: round(a, 10), toM: round(b, 10), outside: 'open' }); from = null; } };
  for (let i = 0; i < n; i++) {
    if (!rail[i] && from === null) from = i ? points[i].chainage : 0;
    if (rail[i]) close(points[i].chainage);
  }
  close(points[n - 1].chainage);
  return out;
}

const PROVINCES = {
  ab: ['Alberta edition 17.0'], sk: ['Saskatchewan edition 15.0'], mb: ['Manitoba edition 6.0'], on: ['Ontario edition 18.0'],
  qc: ['Quebec edition 9.0'], nb: ['New Brunswick edition 15.0'], pe: ['Prince Edward Island edition 22.1'], bc: ['British Columbia edition 14.0'],
};
/** Credits of a surveyed stage: the NRN editions of the provinces its line runs through. */
export function surveyedAttribution(sections) {
  const provinces = [...new Set(sections.map(s => s.province))];
  for (const p of provinces) require(PROVINCES[p], `No NRN edition recorded for province ${p}`);
  return [
    ...provinces.map(p => `Adapted from Statistics Canada, National Road Network, ${PROVINCES[p][0]}. This does not constitute an endorsement by Statistics Canada of this product.`),
    'Contains information licensed under the Open Government Licence – Canada.',
    'Natural Resources Canada, CanElevation MRDEM 30 m DTM. In part produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.',
    'CGG2013a geoid (Natural Resources Canada) via the ottawa-v2 road profile, under the Open Government Licence – Canada.',
    'Lane counts, speed limits and stretches of the eastbound carriageway: © OpenStreetMap contributors, Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright',
  ];
}
