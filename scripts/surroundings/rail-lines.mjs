/**
 * Joins the mapped pieces of the main railway tracks into lines hundreds of kilometres long, so that a
 * train can run through every tile and road section it passes: each piece learns which line it belongs
 * to and how far along that line its two ends lie (docs/SURROUNDINGS.md).
 */
const KX = 111320 * Math.cos(50.3 * Math.PI / 180), KY = 111200;
export const lengthOf = outline => { let sum = 0; for (let i = 1; i < outline.length; i++) sum += Math.hypot((outline[i][0] - outline[i - 1][0]) * KY, (outline[i][1] - outline[i - 1][1]) * KX); return sum; };
const heading = ([a, b], [c, d]) => { const y = (c - a) * KY, x = (d - b) * KX, n = Math.hypot(x, y) || 1; return [x / n, y / n]; };
const key = ([a, b]) => `${a.toFixed(6)},${b.toFixed(6)}`;
/** Tracks that trains run along, rather than sidings, yards and spurs. */
export const isMainTrack = t => t.railway === 'rail' && !t.service && t.usage !== 'industrial' && t.usage !== 'tourism';
/** Shorter lines carry no trains. */
export const SHORTEST_LINE_M = 9000;

/** @returns {{of: Map<string, {line: number, from: number, to: number}>, lines: number[]}} place of each track by its id, and the length of each line. */
export function railLines(items) {
  const tracks = items.filter(item => isMainTrack(item.tags) && item.outlines[0].length > 1).map(item => ({ id: item.id, p: item.outlines[0], length: lengthOf(item.outlines[0]), next: [null, null] })).sort((a, b) => a.id < b.id ? -1 : 1);
  const ends = new Map();
  for (const track of tracks) for (const end of [0, 1]) { const at = key(end ? track.p.at(-1) : track.p[0]), list = ends.get(at); const out = end ? heading(track.p.at(-2), track.p.at(-1)) : heading(track.p[1], track.p[0]); if (list) list.push({ track, end, out }); else ends.set(at, [{ track, end, out }]); }
  // Where tracks meet, the two that go on straightest belong together.
  for (const list of ends.values()) {
    const pairs = []; for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) { const straight = -(list[a].out[0] * list[b].out[0] + list[a].out[1] * list[b].out[1]); if (straight > .93 && list[a].track !== list[b].track) pairs.push([straight, a, b]); }
    const used = new Set(); for (const [, a, b] of pairs.sort((p, q) => q[0] - p[0])) { if (used.has(a) || used.has(b)) continue; used.add(a); used.add(b); list[a].track.next[list[a].end] = list[b]; list[b].track.next[list[b].end] = list[a]; }
  }
  const of = new Map(), lines = [], done = new Set();
  for (const first of tracks) {
    if (done.has(first)) continue;
    // Back to one end of the line (or once round a loop), then along it.
    let at = { track: first, end: 0 }; const seen = new Set([first]); for (;;) { const back = at.track.next[at.end]; if (!back || seen.has(back.track)) break; seen.add(back.track); at = { track: back.track, end: 1 - back.end }; }
    const line = lines.length; let s = 0;
    for (;;) { const { track, end } = at; done.add(track); of.set(track.id, end === 0 ? { line, from: s, to: s + track.length } : { line, from: s + track.length, to: s }); s += track.length; const on = track.next[1 - end]; if (!on || done.has(on.track)) break; at = { track: on.track, end: on.end }; }
    lines.push(s);
  }
  return { of, lines };
}
